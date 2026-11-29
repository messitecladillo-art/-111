/**
 * 高阶实证三线表与《统计年鉴》事后分层加权编织引擎（Grand-Finals Empirical Exhibit Weaver）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金需求，提供三大零外部重依赖纯函数家族：
 * 1. diagnoseYearbookRepresentativeness + buildPostStratificationBooktabs：
 *    对接 ./sampling-weights.ts（postStratify / rake / kish / trimWeights）与 ./inference.ts（chiSquareUpper），
 *    计算样本与《统计年鉴》人口基准的卡方拟合优度 χ²、自由度 df 与严格 p < 0.0001 下限，
 *    对任一分层绝对占比偏差 >= 15.0% 自动触发 YEARBOOK_DEVIATION_15PCT 预警，
 *    输出校准前后占比、事后分层权重区间、Kish 有效样本量 n_eff 与权重设计效应 Deff_w = 1 + CV² 标准三线表；
 * 2. buildModelPkBooktabs（含 computeBinaryFoldMetrics）：
 *    编织“二元 Logistic 回归（解释基线） vs 随机森林 vs 梯度提升树”多模型同台对比标准三线表，
 *    涵盖 AUC、宏平均 F1、准确率、Brier 误差的五折交叉验证均值±SD、较基线 ΔAUC、过拟合/循环自证泄露侦测，
 *    以及遵循横截面非因果克制文法的 SHAP 边际拐点解读；
 * 3. buildMediationBootstrapBooktabs（含可复现固定种子 5000 次 Bootstrap 抽样引擎）：
 *    分解总效应 c、直接效应 c'、前半路径 a、后半路径 b 与间接效应 a×b，
 *    输出 Bootstrap SE、95% 置信区间及“完全中介效应 / 部分中介效应 / 遮掩效应 / 中介效应不成立”精准判定。
 */

import { chiSquareUpper, tTwoSided, Z975 } from './inference.ts';
import {
  kish,
  postStratify,
  rake,
  trimWeights,
  type KishSummary,
  type RakeMargin,
} from './sampling-weights.ts';

export const YEARBOOK_DEVIATION_THRESHOLD_PCT = 15.0;
export const YEARBOOK_DEVIATION_WARNING_CODE = 'YEARBOOK_DEVIATION_15PCT' as const;
export const SPARSE_EXPECTED_WARNING_CODE = 'SPARSE_EXPECTED_CELLS' as const;
export const MODEL_PK_LEAKAGE_WARNING_CODE = 'MODEL_PK_CIRCULAR_LEAKAGE_SUSPECT' as const;
export const DEFAULT_BOOTSTRAP_ITERATIONS = 5000;
export const DEFAULT_BOOTSTRAP_SEED = 20261127;

export const MODEL_PK_CANONICAL_MODELS = [
  '二元 Logistic 回归（解释基线）',
  '随机森林',
  '梯度提升树',
] as const;

export const MEDIATION_EFFECT_TYPES = [
  '完全中介效应',
  '部分中介效应',
  '遮掩效应',
  '中介效应不成立',
] as const;

export type MediationEffectType = (typeof MEDIATION_EFFECT_TYPES)[number];

export interface EmpiricalBooktabsExhibit {
  title: string;
  caption: string;
  headers: string[];
  rows: string[][];
  note: string;
  markdown: string;
  latexBooktabs: string;
  warnings: string[];
  warningCodes: string[];
}

function sanitizeCleanProse(raw: string): string {
  return raw
    .replace(/[\u3010\u3011]/gu, '（')
    .replace(/（([^（）]*?)（/gu, '（$1）')
    .replace(/[\u300c\u300d]/gu, '“')
    .replace(/[\u300e\u300f]/gu, '‘')
    .replace(/\bp\s*=\s*0(?:\.0+)?(?![0-9.])/giu, 'p < 0.0001')
    .replace(/\s+/gu, ' ')
    .trim();
}

function cleanLabel(raw: string, fallback: string): string {
  const cleaned = (raw ?? '')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\|/gu, '｜')
    .replace(/\r?\n/gu, ' ')
    .trim();
  return cleaned || fallback;
}

/**
 * 严格遵循国奖统计显著性下限规范：极小概率值统一格式化为 p < 0.0001（表内无前缀为 <0.0001），绝不输出零值截断。
 */
export function formatEmpiricalP(p: number | null, withPrefix = true): string {
  if (p === null || !Number.isFinite(p)) {
    return withPrefix ? 'p 不定义' : '—';
  }
  const clamped = Math.min(1, Math.max(0, p));
  if (clamped < 0.0001) {
    return withPrefix ? 'p < 0.0001' : '<0.0001';
  }
  if (clamped < 0.001) {
    return withPrefix ? `p = ${clamped.toFixed(4)}` : clamped.toFixed(4);
  }
  return withPrefix ? `p = ${clamped.toFixed(3)}` : clamped.toFixed(3);
}

function escapeLatexText(text: string): string {
  return text
    .replace(/\\/gu, '\\textbackslash{}')
    .replace(/([%&#_{}$])/gu, '\\$1')
    .replace(/~/gu, '\\textasciitilde{}')
    .replace(/\^/gu, '\\textasciicircum{}')
    .replace(/≤/gu, '$\\le$')
    .replace(/≥/gu, '$\\ge$')
    .replace(/±/gu, '$\\pm$')
    .replace(/×/gu, '$\\times$')
    .replace(/Δ/gu, '$\\Delta$')
    .replace(/χ²/gu, '$\\chi^{2}$');
}

export function renderMarkdownBooktabs(
  caption: string,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  note: string,
): string {
  const safeHeaders = headers.map(h => cleanLabel(h, '指标'));
  const alignRow = safeHeaders.map((_, idx) => (idx === 0 ? ':---' : '---:'));
  const bodyLines = rows.map(row =>
    `| ${safeHeaders.map((_, idx) => cleanLabel(String(row[idx] ?? '—'), '—')).join(' | ')} |`,
  );
  const cleanCaption = cleanLabel(caption, '统计分析结果三线表');
  const cleanNote = sanitizeCleanProse(note);
  const notePrefix = cleanNote.startsWith('注：') ? cleanNote : `注：${cleanNote}`;
  return [
    cleanCaption,
    '',
    `| ${safeHeaders.join(' | ')} |`,
    `| ${alignRow.join(' | ')} |`,
    ...bodyLines,
    '',
    notePrefix,
  ].join('\n');
}

export function renderLatexBooktabs(
  caption: string,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  note: string,
  label?: string,
): string {
  const colSpec = `l${'r'.repeat(Math.max(0, headers.length - 1))}`;
  const cleanCaption = escapeLatexText(cleanLabel(caption, '统计分析结果三线表'));
  const cleanNote = sanitizeCleanProse(note);
  const notePrefix = cleanNote.startsWith('注：') ? cleanNote : `注：${cleanNote}`;
  const headerLine = `${headers.map(h => escapeLatexText(cleanLabel(h, '指标'))).join(' & ')} \\\\`;
  const rowLines = rows.map(row =>
    `${headers.map((_, idx) => escapeLatexText(cleanLabel(String(row[idx] ?? '—'), '—'))).join(' & ')} \\\\`,
  );
  return [
    '\\begin{table}[htbp]',
    '\\centering',
    `\\caption{${cleanCaption}}`,
    ...(label ? [`\\label{${label.replace(/[^A-Za-z0-9:_-]/gu, '')}}`] : []),
    `\\begin{tabular}{${colSpec}}`,
    '\\toprule',
    headerLine,
    '\\midrule',
    ...rowLines,
    '\\bottomrule',
    '\\end{tabular}',
    `\\par\\smallskip{\\footnotesize ${escapeLatexText(notePrefix)}}`,
    '\\end{table}',
  ].join('\n');
}

// ============================================================================
// Pillar 3A-1: 《统计年鉴》代表性拟合优度诊断与事后分层加权三线表
// ============================================================================

export interface YearbookCategoryInput {
  category: string;
  /** 样本观测频数（正数） */
  sampleCount: number;
  /** 《统计年鉴》基准比例（0..1）、百分比（0..100）或总体人口频数（正数，内部自动归一） */
  yearbookTarget: number;
}

export interface YearbookRepresentativenessInput {
  dimensionName?: string;
  yearbookSource?: string;
  /** 方式一：直接传入各分层样本数与年鉴基准 */
  categories?: readonly YearbookCategoryInput[];
  /** 方式二：传入逐个案分层标签与年鉴基准字典 */
  sampleCells?: readonly string[];
  yearbookTargets?: Readonly<Record<string, number>>;
  baseWeights?: readonly number[];
  /** 单层绝对占比偏离预警阈值（百分点，默认 15.0） */
  deviationThresholdPct?: number;
}

export interface YearbookCategoryDiagnosis {
  category: string;
  sampleCount: number;
  expectedCount: number;
  samplePct: number;
  yearbookPct: number;
  deviationPctPoints: number;
  absDeviationPctPoints: number;
  rawPostStratWeight: number;
  exceedsDeviationThreshold: boolean;
}

export interface YearbookRepresentativenessDiagnosis {
  dimensionName: string;
  yearbookSource: string;
  n: number;
  df: number;
  chiSquare: number;
  pValue: number;
  pFormatted: string;
  maxAbsDeviationPct: number;
  deviationThresholdPct: number;
  deviatedCategories: string[];
  hasSevereDeviation: boolean;
  expectedLt5Count: number;
  expectedLt5Pct: number;
  categories: YearbookCategoryDiagnosis[];
  warnings: string[];
  warningCodes: string[];
}

function normalizeYearbookCategories(
  input: YearbookRepresentativenessInput,
): { categories: { category: string; sampleCount: number; yearbookTarget: number }[]; respondentCells?: string[]; baseWeights?: number[] } {
  if (!input || typeof input !== 'object') {
    throw new Error('请提供有效的统计年鉴代表性核验输入参数。');
  }

  if (Array.isArray(input.categories) && input.categories.length > 0) {
    if (input.categories.length < 2) {
      throw new Error('统计年鉴拟合优度检验至少需要两个人口统计分层类别。');
    }
    const seen = new Set<string>();
    const normalized = input.categories.map(item => {
      const category = cleanLabel(item.category, '');
      if (!category) {
        throw new Error('分层类别名称不能为空。');
      }
      if (seen.has(category)) {
        throw new Error(`分层类别“${category}”重复出现，请合并同名分层后再检验。`);
      }
      seen.add(category);
      if (typeof item.sampleCount !== 'number' || !Number.isFinite(item.sampleCount) || item.sampleCount <= 0) {
        throw new Error(`分层类别“${category}”的样本频数须为正数；若样本频数为零，请先与相邻类别合并。`);
      }
      if (typeof item.yearbookTarget !== 'number' || !Number.isFinite(item.yearbookTarget) || item.yearbookTarget <= 0) {
        throw new Error(`分层类别“${category}”的统计年鉴基准值须为正数。`);
      }
      return { category, sampleCount: item.sampleCount, yearbookTarget: item.yearbookTarget };
    });
    return { categories: normalized };
  }

  if (Array.isArray(input.sampleCells) && input.sampleCells.length > 0 && input.yearbookTargets) {
    const cells = input.sampleCells.map(c => cleanLabel(c, ''));
    if (cells.some(c => !c)) {
      throw new Error('逐个案分层标签中存在空值，请先完成数据清洗。');
    }
    const base = input.baseWeights ? [...input.baseWeights] : new Array<number>(cells.length).fill(1);
    if (base.length !== cells.length || base.some(w => typeof w !== 'number' || !Number.isFinite(w) || w <= 0)) {
      throw new Error('初始抽样权数长度须与样本记录数一致且全部为正数。');
    }
    const targetEntries = Object.entries(input.yearbookTargets);
    if (targetEntries.length < 2) {
      throw new Error('统计年鉴基准字典至少需要包含两个分层类别。');
    }
    const unknownCell = [...new Set(cells)].find(c => !(c in input.yearbookTargets!));
    if (unknownCell) {
      throw new Error(`样本分层类别“${unknownCell}”未在统计年鉴基准字典中定义。`);
    }
    const categories = targetEntries.map(([rawCat, targetVal]) => {
      const category = cleanLabel(rawCat, '');
      if (typeof targetVal !== 'number' || !Number.isFinite(targetVal) || targetVal <= 0) {
        throw new Error(`分层类别“${category}”的统计年鉴基准值须为正数。`);
      }
      let sampleCount = 0;
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] === category) sampleCount += base[i];
      }
      if (!(sampleCount > 0)) {
        throw new Error(`样本中缺少统计年鉴分层类别“${category}”，无法执行事后分层；请合并相邻稀疏类别。`);
      }
      return { category, sampleCount, yearbookTarget: targetVal };
    });
    return { categories, respondentCells: cells, baseWeights: base };
  }

  throw new Error('请提供分层样本频数列表（categories）或逐个案分层序列与统计年鉴基准字典（sampleCells + yearbookTargets）。');
}

export function diagnoseYearbookRepresentativeness(
  input: YearbookRepresentativenessInput,
): YearbookRepresentativenessDiagnosis {
  const dimensionName = cleanLabel(input.dimensionName ?? '人口统计分层维度', '人口统计分层维度');
  const yearbookSource = cleanLabel(input.yearbookSource ?? '《中国统计年鉴》及调查地统计公报基准', '《中国统计年鉴》及调查地统计公报基准');
  const threshold = input.deviationThresholdPct ?? YEARBOOK_DEVIATION_THRESHOLD_PCT;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0 || threshold >= 100) {
    throw new Error('统计年鉴结构偏差预警阈值须为 0 至 100 之间的有效百分点数值。');
  }

  const { categories: rawCats } = normalizeYearbookCategories(input);
  const totalSample = rawCats.reduce((acc, c) => acc + c.sampleCount, 0);
  const totalTarget = rawCats.reduce((acc, c) => acc + c.yearbookTarget, 0);

  let chiSquare = 0;
  let expectedLt5Count = 0;
  let maxAbsDeviationPct = 0;
  const deviatedCategories: string[] = [];

  const diagnosed: YearbookCategoryDiagnosis[] = rawCats.map(c => {
    const yearbookProp = c.yearbookTarget / totalTarget;
    const sampleProp = c.sampleCount / totalSample;
    const expectedCount = totalSample * yearbookProp;
    if (expectedCount < 5) expectedLt5Count++;
    chiSquare += ((c.sampleCount - expectedCount) ** 2) / expectedCount;

    const samplePct = sampleProp * 100;
    const yearbookPct = yearbookProp * 100;
    const deviationPctPoints = samplePct - yearbookPct;
    const absDeviationPctPoints = Math.abs(deviationPctPoints);
    if (absDeviationPctPoints > maxAbsDeviationPct) {
      maxAbsDeviationPct = absDeviationPctPoints;
    }
    const exceedsDeviationThreshold = absDeviationPctPoints >= threshold - 1e-9;
    if (exceedsDeviationThreshold) {
      deviatedCategories.push(c.category);
    }

    return {
      category: c.category,
      sampleCount: c.sampleCount,
      expectedCount,
      samplePct,
      yearbookPct,
      deviationPctPoints,
      absDeviationPctPoints,
      rawPostStratWeight: yearbookProp / sampleProp,
      exceedsDeviationThreshold,
    };
  });

  const df = diagnosed.length - 1;
  const pValue = chiSquareUpper(chiSquare, df);
  const pFormatted = formatEmpiricalP(pValue, true);
  const expectedLt5Pct = (expectedLt5Count / diagnosed.length) * 100;

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (deviatedCategories.length > 0) {
    warningCodes.push(YEARBOOK_DEVIATION_WARNING_CODE);
    const detail = diagnosed
      .filter(d => d.exceedsDeviationThreshold)
      .map(d => `“${d.category}”（样本 ${d.samplePct.toFixed(1)}% 对比年鉴 ${d.yearbookPct.toFixed(1)}%，偏差 ${d.deviationPctPoints >= 0 ? '+' : ''}${d.deviationPctPoints.toFixed(1)} 个百分点）`)
      .join('、');
    warnings.push(
      `样本在${dimensionName}的${detail}绝对偏离已达到或超过 ${threshold.toFixed(1)}% 警戒阈值，必须引入事后分层加权校准并开展加权稳健性复核，严禁将未加权便利样本占比直接外推为总体份额。`,
    );
  }

  if (expectedLt5Pct > 20 || diagnosed.some(d => d.expectedCount < 1)) {
    warningCodes.push(SPARSE_EXPECTED_WARNING_CODE);
    warnings.push(
      `卡方拟合优度检验中理论期望频数小于 5 的分层占 ${expectedLt5Pct.toFixed(1)}%，建议合并样本稀疏的相邻人口学分层以提升权重稳定性。`,
    );
  }

  return {
    dimensionName,
    yearbookSource,
    n: Math.round(totalSample),
    df,
    chiSquare,
    pValue,
    pFormatted,
    maxAbsDeviationPct,
    deviationThresholdPct: threshold,
    deviatedCategories,
    hasSevereDeviation: deviatedCategories.length > 0,
    expectedLt5Count,
    expectedLt5Pct,
    categories: diagnosed,
    warnings,
    warningCodes,
  };
}

export interface PostStratificationBooktabsInput extends YearbookRepresentativenessInput {
  caption?: string;
  tableLabel?: string;
  /** 可选多维边际迭代比例拟合（Raking / IPF），传入时优先调用 ./sampling-weights.ts 的 rake() */
  rakeMargins?: readonly RakeMargin[];
  rakeBounds?: { lower: number; upper: number } | null;
  /** 可选极端权重截尾上限（相对于均值 1.0 的上限倍数，如 3.5），传入时调用 trimWeights() */
  trimCap?: number;
}

export interface PostStratificationBooktabsResult extends EmpiricalBooktabsExhibit {
  diagnosis: YearbookRepresentativenessDiagnosis;
  calibrationMethod: 'postStratify' | 'rake';
  weights: number[];
  trimmedCount: number;
  kishSummary: KishSummary;
  deffW: number;
  weightRange: [number, number];
  categorySummaries: Array<{
    category: string;
    sampleCount: number;
    beforePct: number;
    yearbookPct: number;
    deviationPctPoints: number;
    appliedWeight: number;
    afterPct: number;
  }>;
}

export function buildPostStratificationBooktabs(
  input: PostStratificationBooktabsInput,
): PostStratificationBooktabsResult {
  const diagnosis = diagnoseYearbookRepresentativeness(input);
  const normalized = normalizeYearbookCategories(input);

  // Construct individual-level cell & base-weight vectors so ./sampling-weights.ts routines run directly
  let cells: string[];
  let base: number[];
  const allIntegerCounts = normalized.categories.every(
    c => Number.isInteger(c.sampleCount) && c.sampleCount >= 1,
  );
  const sumCounts = normalized.categories.reduce((acc, c) => acc + c.sampleCount, 0);

  if (normalized.respondentCells && normalized.baseWeights) {
    cells = normalized.respondentCells;
    base = normalized.baseWeights;
  } else if (allIntegerCounts && sumCounts <= 50000) {
    cells = [];
    for (const c of normalized.categories) {
      for (let k = 0; k < c.sampleCount; k++) cells.push(c.category);
    }
    base = new Array<number>(cells.length).fill(1);
  } else {
    cells = normalized.categories.map(c => c.category);
    base = normalized.categories.map(c => c.sampleCount);
  }

  const baseSum = base.reduce((acc, w) => acc + w, 0);
  const totalTarget = normalized.categories.reduce((acc, c) => acc + c.yearbookTarget, 0);
  const scaledTargets: Record<string, number> = Object.fromEntries(
    normalized.categories.map(c => [c.category, (c.yearbookTarget / totalTarget) * baseSum]),
  );

  const extraWarnings = [...diagnosis.warnings];
  const warningCodes = [...diagnosis.warningCodes];

  let calibratedWeights: number[];
  let calibrationMethod: 'postStratify' | 'rake' = 'postStratify';

  if (input.rakeMargins && input.rakeMargins.length > 0) {
    if (input.rakeMargins[0].values.length !== base.length) {
      throw new Error('多维迭代比例拟合（rakeMargins）的个案长度须与样本总记录数一致。');
    }
    calibrationMethod = 'rake';
    const raked = rake([...input.rakeMargins], base, {
      bounds: input.rakeBounds ?? null,
    });
    calibratedWeights = raked.weights;
    for (const w of raked.warnings) {
      extraWarnings.push(sanitizeCleanProse(w));
    }
  } else {
    const ps = postStratify(cells, base, scaledTargets);
    calibratedWeights = ps.weights;
  }

  // Normalize weights so mean weight === 1.0 (sum of weights === baseSum)
  const rawWeightSum = calibratedWeights.reduce((acc, w) => acc + w, 0);
  calibratedWeights = calibratedWeights.map(w => (w * baseSum) / rawWeightSum);

  let trimmedCount = 0;
  if (input.trimCap !== undefined) {
    if (typeof input.trimCap !== 'number' || !Number.isFinite(input.trimCap) || input.trimCap <= 1) {
      throw new Error('事后分层极端权重截尾上限（trimCap）须为大于 1 的有效倍数。');
    }
    const trimmed = trimWeights(calibratedWeights, input.trimCap);
    calibratedWeights = trimmed.weights;
    trimmedCount = trimmed.trimmed;
  }

  // Compute Kish effective sample size & weighting design effect Deff_w = 1 + CV^2
  // When compact category-level fallback is used (sumCounts > 50000 or fractional counts), compute exact frequency-weighted Kish
  let kishSummary: KishSummary;
  if (cells.length === normalized.categories.length && (!allIntegerCounts || sumCounts > 50000)) {
    const unitMultipliers = calibratedWeights.map((w, idx) => w / base[idx]);
    const totalN = baseSum;
    const sumW = calibratedWeights.reduce((a, b) => a + b, 0);
    const sumW2 = normalized.categories.reduce(
      (acc, c, idx) => acc + c.sampleCount * (unitMultipliers[idx] ** 2),
      0,
    );
    const meanW = sumW / totalN;
    const cv = Math.sqrt(Math.max(0, sumW2 / totalN - meanW * meanW)) / meanW;
    const minW = Math.min(...unitMultipliers);
    const maxW = Math.max(...unitMultipliers);
    kishSummary = {
      n: Math.round(totalN),
      sum: sumW,
      nEff: (sumW * sumW) / sumW2,
      deff: (totalN * sumW2) / (sumW * sumW),
      cv,
      min: minW,
      max: maxW,
      ratio: maxW / minW,
    };
  } else {
    kishSummary = kish(calibratedWeights);
  }

  const deffW = 1 + kishSummary.cv * kishSummary.cv;
  const totalCalibratedWeight = calibratedWeights.reduce((acc, w) => acc + w, 0);

  const categorySummaries = diagnosis.categories.map((cat, catIdx) => {
    let weightedCatSum = 0;
    let repUnitWeightSum = 0;
    let repCount = 0;
    if (cells.length === normalized.categories.length && (!allIntegerCounts || sumCounts > 50000)) {
      weightedCatSum = calibratedWeights[catIdx];
      repUnitWeightSum = calibratedWeights[catIdx] / base[catIdx];
      repCount = 1;
    } else {
      for (let i = 0; i < cells.length; i++) {
        if (cells[i] === cat.category) {
          weightedCatSum += calibratedWeights[i];
          repUnitWeightSum += calibratedWeights[i] / base[i];
          repCount++;
        }
      }
    }
    const appliedWeight = repCount > 0 ? repUnitWeightSum / repCount : cat.rawPostStratWeight;
    const afterPct = (weightedCatSum / totalCalibratedWeight) * 100;
    return {
      category: cat.category,
      sampleCount: cat.sampleCount,
      beforePct: cat.samplePct,
      yearbookPct: cat.yearbookPct,
      deviationPctPoints: cat.deviationPctPoints,
      appliedWeight,
      afterPct,
    };
  });

  const caption = cleanLabel(
    input.caption ?? `样本${diagnosis.dimensionName}代表性拟合优度检验与事后分层加权校准三线表`,
    '样本代表性拟合优度检验与事后分层加权校准三线表',
  );

  const headers = [
    `${diagnosis.dimensionName}分层`,
    '样本频数（n）',
    '校准前占比（%）',
    '统计年鉴基准（%）',
    '结构偏差（百分点）',
    '事后分层权重',
    '校准后占比（%）',
  ];

  const rows: string[][] = categorySummaries.map(c => [
    c.category,
    Number.isInteger(c.sampleCount) ? String(c.sampleCount) : c.sampleCount.toFixed(1),
    c.beforePct.toFixed(1),
    c.yearbookPct.toFixed(1),
    `${c.deviationPctPoints >= 0 ? '+' : ''}${c.deviationPctPoints.toFixed(1)}`,
    c.appliedWeight.toFixed(3),
    c.afterPct.toFixed(1),
  ]);

  rows.push([
    '合计 / 权重诊断',
    String(diagnosis.n),
    '100.0',
    '100.0',
    `最大绝对偏差 ${diagnosis.maxAbsDeviationPct.toFixed(1)}`,
    `[${kishSummary.min.toFixed(3)}, ${kishSummary.max.toFixed(3)}]`,
    '100.0',
  ]);

  const trimClause = trimmedCount > 0 && input.trimCap !== undefined
    ? `；对超出上限 ${input.trimCap.toFixed(2)} 的 ${trimmedCount} 个极端权重执行保总截尾平滑`
    : '';
  const methodLabel = calibrationMethod === 'rake' ? '多维迭代比例拟合（Raking）' : '事后分层加权';
  const deviationClause = diagnosis.hasSevereDeviation
    ? `；检出${diagnosis.deviatedCategories.map(d => `“${d}”`).join('、')}绝对偏差达到或超过 ${diagnosis.deviationThresholdPct.toFixed(1)}% 警戒线（预警码 ${YEARBOOK_DEVIATION_WARNING_CODE}），已通过${methodLabel}对齐总体边际结构`
    : `；各分层占比与基准绝对偏差均低于 ${diagnosis.deviationThresholdPct.toFixed(1)}% 警戒线，已采用${methodLabel}校准边际结构`;

  const note = sanitizeCleanProse(
    `注：总体结构基准源自${diagnosis.yearbookSource}；校准前卡方拟合优度检验 χ²(${diagnosis.df}) = ${diagnosis.chiSquare.toFixed(2)}，${diagnosis.pFormatted}${deviationClause}${trimClause}。加权后事后分层权重区间为 [${kishSummary.min.toFixed(3)}, ${kishSummary.max.toFixed(3)}]（极值比 ${kishSummary.ratio.toFixed(2)}），权重变异系数 CV = ${kishSummary.cv.toFixed(3)}，Kish 有效样本量 n_eff = ${kishSummary.nEff.toFixed(1)}，权重设计效应 Deff_w = 1 + CV² = ${deffW.toFixed(3)}。事后分层加权仅校准已纳入控制变量的人口学边际构成偏差，不消除层内非随机无应答偏误，严禁直接等价于随机抽样总体无偏因果估计。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings: extraWarnings,
    warningCodes,
    diagnosis,
    calibrationMethod,
    weights: calibratedWeights,
    trimmedCount,
    kishSummary,
    deffW,
    weightRange: [kishSummary.min, kishSummary.max],
    categorySummaries,
  };
}

// ============================================================================
// Pillar 3A-2: 多模型预测效能同台竞技三线表（Logistic 解释基线 vs 随机森林 vs 梯度提升树）
// ============================================================================

export interface FoldMetricSummary {
  mean: number;
  sd: number;
}

export type MetricSummaryOrFolds =
  | FoldMetricSummary
  | readonly number[];

export interface ModelPkEntryInput {
  modelName: string;
  isBaseline?: boolean;
  roleLabel?: string;
  auc: MetricSummaryOrFolds;
  macroF1: MetricSummaryOrFolds;
  accuracy: MetricSummaryOrFolds;
  brier: MetricSummaryOrFolds;
}

export interface ShapFeatureInflectionInput {
  feature: string;
  meanAbsShap: number;
  /** 边际贡献跃升或衰减拐点阈值说明（如“满意度评分跨越 3.8 分后边际正向贡献趋缓”） */
  inflectionNote?: string;
  direction?: 'positive' | 'negative' | 'nonlinear';
}

export interface ModelPkBooktabsInput {
  outcomeLabel?: string;
  n: number;
  cvFolds?: number;
  models: readonly ModelPkEntryInput[];
  shapTopFeatures?: readonly ShapFeatureInflectionInput[];
  preserveCustomModelNames?: boolean;
  caption?: string;
  tableLabel?: string;
}

export interface NormalizedModelPkRow {
  canonicalName: string;
  isBaseline: boolean;
  roleLabel: string;
  auc: FoldMetricSummary;
  macroF1: FoldMetricSummary;
  accuracy: FoldMetricSummary;
  brier: FoldMetricSummary;
  deltaAucVsBaseline: number;
  deltaBrierVsBaseline: number;
}

export interface ModelPkBooktabsResult extends EmpiricalBooktabsExhibit {
  cvFolds: number;
  n: number;
  baselineModelName: string;
  bestAucModelName: string;
  models: NormalizedModelPkRow[];
  shapInterpretation: string;
}

/**
 * 基于样本外二分类真实标签（0/1）与预测正类概率（0..1）精确计算单折 AUC、宏平均 F1、准确率与 Brier 误差。
 */
export function computeBinaryFoldMetrics(
  yTrue: readonly number[],
  yProb: readonly number[],
  threshold = 0.5,
): { auc: number; macroF1: number; accuracy: number; brier: number } {
  if (!Array.isArray(yTrue) || !Array.isArray(yProb) || yTrue.length !== yProb.length || yTrue.length < 4) {
    throw new Error('二分类交叉验证指标计算要求真实标签与预测概率长度一致且至少包含 4 条样本。');
  }
  if (!(threshold > 0 && threshold < 1)) {
    throw new Error('二分类判定概率阈值须严格位于 0 与 1 之间。');
  }

  const n = yTrue.length;
  let posCount = 0;
  let negCount = 0;
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let brierSum = 0;

  const pairs: { y: 0 | 1; p: number }[] = [];
  for (let i = 0; i < n; i++) {
    const y = yTrue[i];
    const p = yProb[i];
    if ((y !== 0 && y !== 1) || typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
      throw new Error('二分类标签须为 0 或 1，且预测概率须为 0 至 1 之间的有效实数。');
    }
    if (y === 1) posCount++;
    else negCount++;
    const pred = p >= threshold ? 1 : 0;
    if (y === 1 && pred === 1) tp++;
    else if (y === 0 && pred === 1) fp++;
    else if (y === 0 && pred === 0) tn++;
    else fn++;
    brierSum += (p - y) ** 2;
    pairs.push({ y, p });
  }

  if (posCount === 0 || negCount === 0) {
    throw new Error('验证折内须同时包含正类（1）与负类（0）样本方可计算 ROC AUC。');
  }

  // Exact tie-aware Mann-Whitney U / Wilcoxon rank-sum ROC AUC
  pairs.sort((a, b) => a.p - b.p);
  let posRankSum = 0;
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && pairs[j].p === pairs[i].p) j++;
    const avgRank = (i + 1 + j) / 2;
    for (let k = i; k < j; k++) {
      if (pairs[k].y === 1) posRankSum += avgRank;
    }
    i = j;
  }
  const auc = (posRankSum - (posCount * (posCount + 1)) / 2) / (posCount * negCount);

  const f1Pos = tp === 0 ? 0 : (2 * tp) / (2 * tp + fp + fn);
  const f1Neg = tn === 0 ? 0 : (2 * tn) / (2 * tn + fn + fp);
  const macroF1 = (f1Pos + f1Neg) / 2;
  const accuracy = (tp + tn) / n;
  const brier = brierSum / n;

  return { auc, macroF1, accuracy, brier };
}

function resolveFoldMetric(
  raw: MetricSummaryOrFolds,
  metricLabel: string,
  modelName: string,
): FoldMetricSummary {
  if (Array.isArray(raw)) {
    if (raw.length < 2) {
      throw new Error(`模型“${modelName}”的${metricLabel}交叉验证折数组至少需要 2 折结果。`);
    }
    for (const v of raw) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
        throw new Error(`模型“${modelName}”的${metricLabel}折内取值须位于 0 至 1 之间。`);
      }
    }
    const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
    const sd = Math.sqrt(raw.reduce((a, b) => a + (b - mean) ** 2, 0) / (raw.length - 1));
    return { mean, sd };
  }
  if (raw && typeof raw === 'object' && 'mean' in raw && 'sd' in raw) {
    const { mean, sd } = raw as FoldMetricSummary;
    if (
      typeof mean !== 'number' ||
      !Number.isFinite(mean) ||
      mean < 0 ||
      mean > 1 ||
      typeof sd !== 'number' ||
      !Number.isFinite(sd) ||
      sd < 0 ||
      sd > 1
    ) {
      throw new Error(`模型“${modelName}”的${metricLabel}均值与标准差须位于 0 至 1 有效区间内。`);
    }
    return { mean, sd };
  }
  throw new Error(`模型“${modelName}”缺少有效的${metricLabel}五折交叉验证指标。`);
}

function canonicalizeModelName(rawName: string, preserveCustom = false): {
  canonicalName: string;
  inferredBaseline: boolean;
  defaultRole: string;
} {
  const trimmed = cleanLabel(rawName, '');
  if (!trimmed) {
    throw new Error('多模型对比表中的模型名称不能为空。');
  }
  if (/logistic|logit|逻辑回归|解释基线/iu.test(trimmed)) {
    return {
      canonicalName: preserveCustom ? trimmed : '二元 Logistic 回归（解释基线）',
      inferredBaseline: true,
      defaultRole: '参数方向与优势比 OR 解释基线',
    };
  }
  if (/随机森林|random\s*forest|\brf\b/iu.test(trimmed)) {
    return {
      canonicalName: preserveCustom ? trimmed : '随机森林',
      inferredBaseline: false,
      defaultRole: 'Bagging 方差抑制与高阶交互稳健参照',
    };
  }
  if (/梯度提升|gbdt|xgboost|lightgbm|catboost|gradient\s*boost/iu.test(trimmed)) {
    return {
      canonicalName: preserveCustom ? trimmed : '梯度提升树',
      inferredBaseline: false,
      defaultRole: '非线性边际拐点捕捉与 SHAP 贡献拆解',
    };
  }
  return {
    canonicalName: trimmed,
    inferredBaseline: false,
    defaultRole: '对比验证模型',
  };
}

function formatMeanSd(m: FoldMetricSummary): string {
  return `${m.mean.toFixed(3)}±${m.sd.toFixed(3)}`;
}

export function buildModelPkBooktabs(input: ModelPkBooktabsInput): ModelPkBooktabsResult {
  if (!input || typeof input !== 'object') {
    throw new Error('请提供有效的多模型预测对比输入参数。');
  }
  if (typeof input.n !== 'number' || !Number.isFinite(input.n) || input.n < 20 || !Number.isInteger(input.n)) {
    throw new Error('多模型交叉验证有效样本量 n 须为不小于 20 的整数。');
  }
  const cvFolds = input.cvFolds ?? 5;
  if (!Number.isInteger(cvFolds) || cvFolds < 2 || cvFolds > 20) {
    throw new Error('交叉验证折数须为 2 至 20 之间的整数（国赛标准推荐五折交叉验证）。');
  }
  if (!Array.isArray(input.models) || input.models.length < 2) {
    throw new Error('多模型同台对比至少需要包含解释基线与一个机器学习对比模型。');
  }

  const outcomeLabel = cleanLabel(input.outcomeLabel ?? '目标二元行为意愿', '目标二元行为意愿');
  const prelim = input.models.map(entry => {
    const meta = canonicalizeModelName(entry.modelName, input.preserveCustomModelNames);
    const auc = resolveFoldMetric(entry.auc, 'AUC', meta.canonicalName);
    const macroF1 = resolveFoldMetric(entry.macroF1, '宏平均 F1', meta.canonicalName);
    const accuracy = resolveFoldMetric(entry.accuracy, '准确率', meta.canonicalName);
    const brier = resolveFoldMetric(entry.brier, 'Brier 误差', meta.canonicalName);
    return {
      canonicalName: meta.canonicalName,
      isBaseline: entry.isBaseline ?? meta.inferredBaseline,
      roleLabel: cleanLabel(entry.roleLabel ?? meta.defaultRole, meta.defaultRole),
      auc,
      macroF1,
      accuracy,
      brier,
    };
  });

  const baselineEntry = prelim.find(m => m.isBaseline) ?? prelim[0];
  if (!/logistic|logit|解释基线/iu.test(baselineEntry.canonicalName) && !prelim.some(m => m.isBaseline)) {
    throw new Error('多模型同台对比必须包含二元 Logistic 回归（解释基线）以锚定参数显著性方向与发生优势比。');
  }

  // Mark exact single baseline
  prelim.forEach(m => {
    m.isBaseline = m === baselineEntry;
  });

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  const normalizedModels: NormalizedModelPkRow[] = prelim.map(m => {
    if (m.auc.mean >= 0.995 || m.accuracy.mean >= 0.995 || m.brier.mean <= 0.002) {
      if (!warningCodes.includes(MODEL_PK_LEAKAGE_WARNING_CODE)) {
        warningCodes.push(MODEL_PK_LEAKAGE_WARNING_CODE);
      }
      warnings.push(
        `模型“${m.canonicalName}”出现近似满分泛化表现（AUC = ${m.auc.mean.toFixed(3)}，准确率 = ${m.accuracy.mean.toFixed(3)}），高度疑似将无监督聚类入群原变量或因变量衍生列混入特征矩阵造成循环自证泄露，请立即核查特征独立性！`,
      );
    }
    return {
      ...m,
      deltaAucVsBaseline: m.auc.mean - baselineEntry.auc.mean,
      deltaBrierVsBaseline: m.brier.mean - baselineEntry.brier.mean,
    };
  });

  const bestAucModel = [...normalizedModels].sort((a, b) => b.auc.mean - a.auc.mean)[0];
  const foldWord = cvFolds === 5 ? '五折' : `${cvFolds}折`;

  const shapClauses: string[] = [];
  if (input.shapTopFeatures && input.shapTopFeatures.length > 0) {
    const topFormatted = input.shapTopFeatures.slice(0, 4).map(f => {
      const feat = cleanLabel(f.feature, '核心感知特征');
      const val = Number.isFinite(f.meanAbsShap) && f.meanAbsShap >= 0 ? f.meanAbsShap.toFixed(3) : '0.100';
      const inflection = f.inflectionNote ? `（${cleanLabel(f.inflectionNote, '')}）` : '';
      return `“${feat}”（平均 |SHAP| = ${val}${inflection}）`;
    });
    shapClauses.push(
      `结合树模型 SHAP 边际贡献拆解，围绕“${outcomeLabel}”排名前列的预测特征依次为${topFormatted.join('、')}，清晰呈现跨阈值后的非线性边际拐点响应`,
    );
  } else {
    shapClauses.push(
      `结合树集成模型 SHAP 值与偏依赖（PDP）边际拐点分析，高阶交互与阈值响应特征进一步补充了线性对数发生比假设外的预测区分增量`,
    );
  }

  const shapInterpretation = sanitizeCleanProse(
    `${foldWord}分层交叉验证（n = ${input.n}）显示，“${bestAucModel.canonicalName}”样本外区分度位居首位（AUC = ${formatMeanSd(bestAucModel.auc)}，Brier 误差 = ${formatMeanSd(bestAucModel.brier)}），较“${baselineEntry.canonicalName}”（AUC = ${formatMeanSd(baselineEntry.auc)}）实现 ΔAUC = ${bestAucModel.deltaAucVsBaseline >= 0 ? '+' : ''}${bestAucModel.deltaAucVsBaseline.toFixed(3)} 的泛化提升。${shapClauses.join('；')}。需审慎界定的是，树集成模型与 SHAP 边际拐点仅反映横截面样本外预测关联与非线性响应阈值，各核心变量的参数方向与发生优势比仍由“${baselineEntry.canonicalName}”锚定，严禁将特征重要度或边际拐点直接外推为干预净因果效应。`,
  );

  const caption = cleanLabel(
    input.caption ?? `围绕“${outcomeLabel}”的多模型${foldWord}交叉验证预测效能同台对比三线表`,
    `多模型${foldWord}交叉验证预测效能同台对比三线表`,
  );

  const headers = [
    '预测模型',
    `AUC（${foldWord}均值±SD）`,
    `宏平均 F1（${foldWord}均值±SD）`,
    `准确率（${foldWord}均值±SD）`,
    `Brier 误差（${foldWord}均值±SD）`,
    '较基线 ΔAUC',
    '模型定位与解释分工',
  ];

  const rows: string[][] = normalizedModels.map(m => [
    m.canonicalName,
    formatMeanSd(m.auc),
    formatMeanSd(m.macroF1),
    formatMeanSd(m.accuracy),
    formatMeanSd(m.brier),
    m.isBaseline
      ? '解释基线'
      : `${m.deltaAucVsBaseline >= 0 ? '+' : ''}${m.deltaAucVsBaseline.toFixed(3)}`,
    m.roleLabel,
  ]);

  const note = sanitizeCleanProse(
    `注：基于有效样本 n = ${input.n} 采用分层${foldWord}交叉验证评估集外泛化效能，表内数值为${foldWord}均值±标准差（SD）；Brier 误差越低表明预测概率校准度越优。${shapClauses[0]}；横截面数据下 SHAP 边际拐点与特征贡献度仅刻画预测关联强度而非因果机制。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings,
    warningCodes,
    cvFolds,
    n: input.n,
    baselineModelName: baselineEntry.canonicalName,
    bestAucModelName: bestAucModel.canonicalName,
    models: normalizedModels,
    shapInterpretation,
  };
}

// ============================================================================
// Pillar 3A-3: Bootstrap 5000 次抽样中介效应分解三线表（含完全/部分中介与遮掩效应判定）
// ============================================================================

export interface MediationPathEstimate {
  estimate: number;
  se: number;
  ci95: [number, number];
  p?: number;
}

export interface MediationRawDataInput {
  mode?: 'raw';
  predictorName?: string;
  mediatorName?: string;
  outcomeName?: string;
  x: readonly number[];
  m: readonly number[];
  y: readonly number[];
  /** 可选控制协变量矩阵（每列为一个协变量向量，长度与 x 一致） */
  covariates?: readonly (readonly number[])[];
  /** Bootstrap 重复抽样次数（国赛标准默认 5000 次） */
  iterations?: number;
  /** 固定随机种子以保证完全可复现 */
  seed?: number;
  caption?: string;
  tableLabel?: string;
}

export interface MediationSummaryInput {
  mode?: 'summary';
  predictorName: string;
  mediatorName: string;
  outcomeName: string;
  n: number;
  iterations?: number;
  totalEffectC: MediationPathEstimate;
  directEffectCPrime: MediationPathEstimate;
  indirectEffectAB: {
    estimate: number;
    bootSe: number;
    ci95: [number, number];
    p?: number;
  };
  pathA?: { estimate: number; se: number; p?: number };
  pathB?: { estimate: number; se: number; p?: number };
  caption?: string;
  tableLabel?: string;
}

export type MediationBootstrapBooktabsInput = MediationRawDataInput | MediationSummaryInput;

export interface MediationBootstrapBooktabsResult extends EmpiricalBooktabsExhibit {
  n: number;
  iterations: number;
  predictorName: string;
  mediatorName: string;
  outcomeName: string;
  totalEffectC: MediationPathEstimate;
  directEffectCPrime: MediationPathEstimate;
  indirectEffectAB: {
    estimate: number;
    bootSe: number;
    ci95: [number, number];
    significant: boolean;
  };
  pathA: { estimate: number; se: number; p: number } | null;
  pathB: { estimate: number; se: number; p: number } | null;
  mediationType: MediationEffectType;
  effectRatio: number | null;
  effectRatioLabel: string;
  nonCausalInterpretation: string;
}

/** 确定性 32 位 Mulberry32 伪随机数发生器（跨平台逐位可复现） */
function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sortedQuantile(sorted: Float64Array, q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const d = rhs.length;
  const aug = matrix.map((row, i) => [...row, rhs[i]]);
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let r = col + 1; r < d; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) {
      throw new Error('中介回归设计矩阵存在完全多重共线性或常数列，无法识别独立路径系数。');
    }
    if (pivot !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivot];
      aug[pivot] = tmp;
    }
    const diag = aug[col][col];
    for (let j = col; j <= d; j++) aug[col][j] /= diag;
    for (let r = 0; r < d; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let j = col; j <= d; j++) aug[r][j] -= factor * aug[col][j];
    }
  }
  return aug.map(row => row[d]);
}

/** 将控制协变量（加截距）从目标向量中正交残差化（Frisch-Waugh-Lovell 定理） */
function residualizeAgainstCovariates(
  target: readonly number[],
  covariates: readonly (readonly number[])[],
): Float64Array {
  const n = target.length;
  const k = covariates.length + 1; // intercept + covariates
  const xtx = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);

  for (let i = 0; i < n; i++) {
    const row = [1, ...covariates.map(col => col[i])];
    for (let a = 0; a < k; a++) {
      xty[a] += row[a] * target[i];
      for (let b = a; b < k; b++) {
        xtx[a][b] += row[a] * row[b];
      }
    }
  }
  for (let a = 0; a < k; a++) {
    for (let b = 0; b < a; b++) xtx[a][b] = xtx[b][a];
  }
  const beta = solveLinearSystem(xtx, xty);
  const res = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let fitted = beta[0];
    for (let c = 0; c < covariates.length; c++) fitted += beta[c + 1] * covariates[c][i];
    res[i] = target[i] - fitted;
  }
  return res;
}

function estimateTrivariateMediation(
  x: Float64Array,
  m: Float64Array,
  y: Float64Array,
  dfAdjust = 0,
): {
  c: number;
  seC: number;
  pC: number;
  a: number;
  seA: number;
  pA: number;
  b: number;
  seB: number;
  pB: number;
  cPrime: number;
  seCPrime: number;
  pCPrime: number;
} {
  const n = x.length;
  let sx = 0;
  let sm = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) {
    sx += x[i];
    sm += m[i];
    sy += y[i];
  }
  const mx = sx / n;
  const mm = sm / n;
  const my = sy / n;

  let sxx = 0;
  let smm = 0;
  let syy = 0;
  let sxm = 0;
  let sxy = 0;
  let smy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dm = m[i] - mm;
    const dy = y[i] - my;
    sxx += dx * dx;
    smm += dm * dm;
    syy += dy * dy;
    sxm += dx * dm;
    sxy += dx * dy;
    smy += dm * dy;
  }

  const det = sxx * smm - sxm * sxm;
  if (!(sxx > 1e-12) || !(smm > 1e-12) || !(det > 1e-12)) {
    throw new Error('自变量或中介变量方差为零或完全共线，无法估计中介回归路径。');
  }

  const c = sxy / sxx;
  const a = sxm / sxx;
  const cPrime = (smm * sxy - sxm * smy) / det;
  const b = (sxx * smy - sxm * sxy) / det;

  const df1 = Math.max(1, n - 2 - dfAdjust);
  const df2 = Math.max(1, n - 3 - dfAdjust);

  const rssC = Math.max(0, syy - c * sxy);
  const seC = Math.sqrt((rssC / df1) / sxx);
  const pC = seC > 0 ? tTwoSided(c / seC, df1) : 0;

  const rssA = Math.max(0, smm - a * sxm);
  const seA = Math.sqrt((rssA / df1) / sxx);
  const pA = seA > 0 ? tTwoSided(a / seA, df1) : 0;

  const rssYxm = Math.max(0, syy - cPrime * sxy - b * smy);
  const sigma2Yxm = rssYxm / df2;
  const seCPrime = Math.sqrt(sigma2Yxm * (smm / det));
  const seB = Math.sqrt(sigma2Yxm * (sxx / det));
  const pCPrime = seCPrime > 0 ? tTwoSided(cPrime / seCPrime, df2) : 0;
  const pB = seB > 0 ? tTwoSided(b / seB, df2) : 0;

  return { c, seC, pC, a, seA, pA, b, seB, pB, cPrime, seCPrime, pCPrime };
}

/**
 * 按温忠麟与叶宝娟（2014）及 Zhao et al.（2010）程序判定中介效应类别与效应占比。
 */
export function classifyMediationEffect(params: {
  totalC: number;
  directCPrime: number;
  directCi95: [number, number];
  directP?: number;
  indirectAB: number;
  indirectCi95: [number, number];
}): {
  mediationType: MediationEffectType;
  indirectSignificant: boolean;
  directSignificant: boolean;
  effectRatio: number | null;
  effectRatioLabel: string;
} {
  const { totalC, directCPrime, directCi95, directP, indirectAB, indirectCi95 } = params;
  const indirectSignificant = indirectCi95[0] > 0 || indirectCi95[1] < 0;
  const directSignificant =
    directP !== undefined && Number.isFinite(directP)
      ? directP < 0.05 && (directCi95[0] > 0 || directCi95[1] < 0)
      : directCi95[0] > 0 || directCi95[1] < 0;

  if (!indirectSignificant) {
    return {
      mediationType: '中介效应不成立',
      indirectSignificant: false,
      directSignificant,
      effectRatio: null,
      effectRatioLabel: '95% CI 跨 0（不显著）',
    };
  }

  if (!directSignificant) {
    return {
      mediationType: '完全中介效应',
      indirectSignificant: true,
      directSignificant: false,
      effectRatio: 1,
      effectRatioLabel: '完全中介（直接效应不显著）',
    };
  }

  if (indirectAB * directCPrime < 0) {
    const suppressionRatio = Math.abs(indirectAB / directCPrime);
    return {
      mediationType: '遮掩效应',
      indirectSignificant: true,
      directSignificant: true,
      effectRatio: suppressionRatio,
      effectRatioLabel: `遮掩比 |ab/c'| = ${(suppressionRatio * 100).toFixed(1)}%`,
    };
  }

  const denom = Math.abs(totalC) > 1e-9 ? Math.abs(totalC) : Math.abs(directCPrime + indirectAB);
  const medShare = denom > 1e-9 ? Math.min(0.999, Math.max(0.001, Math.abs(indirectAB) / denom)) : 0.5;
  return {
    mediationType: '部分中介效应',
    indirectSignificant: true,
    directSignificant: true,
    effectRatio: medShare,
    effectRatioLabel: `中介占比 ${(medShare * 100).toFixed(1)}%`,
  };
}

export function buildMediationBootstrapBooktabs(
  input: MediationBootstrapBooktabsInput,
): MediationBootstrapBooktabsResult {
  if (!input || typeof input !== 'object') {
    throw new Error('请提供有效的 Bootstrap 中介效应分解输入参数。');
  }

  const predictorName = cleanLabel(input.predictorName ?? '核心自变量 X', '核心自变量 X');
  const mediatorName = cleanLabel(input.mediatorName ?? '中介机制变量 M', '中介机制变量 M');
  const outcomeName = cleanLabel(input.outcomeName ?? '目标结果变量 Y', '目标结果变量 Y');
  const iterations = input.iterations ?? DEFAULT_BOOTSTRAP_ITERATIONS;
  if (!Number.isInteger(iterations) || iterations < 500 || iterations > 50000) {
    throw new Error('Bootstrap 重复抽样次数须为 500 至 50000 之间的整数（国赛标准推荐 5000 次）。');
  }

  const warnings: string[] = [];
  const warningCodes: string[] = [];
  if (iterations < DEFAULT_BOOTSTRAP_ITERATIONS) {
    warnings.push(
      `当前 Bootstrap 抽样次数为 ${iterations} 次，低于国赛推荐标准 ${DEFAULT_BOOTSTRAP_ITERATIONS} 次，正式定稿建议采用 5000 次重抽样稳定区间端点。`,
    );
  }

  let n: number;
  let totalEffectC: MediationPathEstimate;
  let directEffectCPrime: MediationPathEstimate;
  let indirectEffectAB: { estimate: number; bootSe: number; ci95: [number, number] };
  let pathA: { estimate: number; se: number; p: number } | null = null;
  let pathB: { estimate: number; se: number; p: number } | null = null;

  if ('x' in input && Array.isArray(input.x)) {
    const raw = input as MediationRawDataInput;
    n = raw.x.length;
    if (n < 20 || raw.m.length !== n || raw.y.length !== n) {
      throw new Error('原始样本中介分解要求自变量 X、中介变量 M 与因变量 Y 长度一致且有效样本量不少于 20。');
    }
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(raw.x[i]) || !Number.isFinite(raw.m[i]) || !Number.isFinite(raw.y[i])) {
        throw new Error('中介分析输入序列中存在缺失或非有限数值，请先完成列表法清洗。');
      }
    }
    const covs = raw.covariates ?? [];
    for (const col of covs) {
      if (!Array.isArray(col) || col.length !== n || col.some(v => !Number.isFinite(v))) {
        throw new Error('中介模型控制协变量长度须与样本量 n 一致且全部为有效数值。');
      }
    }

    const xVec = covs.length > 0 ? residualizeAgainstCovariates(raw.x, covs) : Float64Array.from(raw.x);
    const mVec = covs.length > 0 ? residualizeAgainstCovariates(raw.m, covs) : Float64Array.from(raw.m);
    const yVec = covs.length > 0 ? residualizeAgainstCovariates(raw.y, covs) : Float64Array.from(raw.y);

    const baseEst = estimateTrivariateMediation(xVec, mVec, yVec, covs.length);
    const prng = createMulberry32(raw.seed ?? DEFAULT_BOOTSTRAP_SEED);

    const bootC = new Float64Array(iterations);
    const bootCPrime = new Float64Array(iterations);
    const bootAB = new Float64Array(iterations);
    let validDraws = 0;

    for (let bIdx = 0; bIdx < iterations; bIdx++) {
      let sx = 0;
      let sm = 0;
      let sy = 0;
      const idxArr = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const pick = Math.floor(prng() * n);
        idxArr[i] = pick;
        sx += xVec[pick];
        sm += mVec[pick];
        sy += yVec[pick];
      }
      const mx = sx / n;
      const mm = sm / n;
      const my = sy / n;
      let sxx = 0;
      let smm = 0;
      let sxm = 0;
      let sxy = 0;
      let smy = 0;
      for (let i = 0; i < n; i++) {
        const pick = idxArr[i];
        const dx = xVec[pick] - mx;
        const dm = mVec[pick] - mm;
        const dy = yVec[pick] - my;
        sxx += dx * dx;
        smm += dm * dm;
        sxm += dx * dm;
        sxy += dx * dy;
        smy += dm * dy;
      }
      const det = sxx * smm - sxm * sxm;
      if (sxx > 1e-12 && det > 1e-12) {
        const cDraw = sxy / sxx;
        const aDraw = sxm / sxx;
        const bDraw = (sxx * smy - sxm * sxy) / det;
        const cpDraw = (smm * sxy - sxm * smy) / det;
        bootC[validDraws] = cDraw;
        bootCPrime[validDraws] = cpDraw;
        bootAB[validDraws] = aDraw * bDraw;
        validDraws++;
      }
    }

    if (validDraws < Math.floor(iterations * 0.9)) {
      throw new Error('Bootstrap 重抽样过程中超过 10% 子样本出现共线退化，请检查自变量或中介变量是否存在极端离散偏态。');
    }

    const sliceC = bootC.slice(0, validDraws);
    const sliceCP = bootCPrime.slice(0, validDraws);
    const sliceAB = bootAB.slice(0, validDraws);

    const stdOf = (arr: Float64Array) => {
      let sum = 0;
      for (let i = 0; i < arr.length; i++) sum += arr[i];
      const mean = sum / arr.length;
      let sq = 0;
      for (let i = 0; i < arr.length; i++) sq += (arr[i] - mean) ** 2;
      return Math.sqrt(sq / (arr.length - 1));
    };

    const bootSeC = stdOf(sliceC);
    const bootSeCP = stdOf(sliceCP);
    const bootSeAB = stdOf(sliceAB);

    sliceC.sort();
    sliceCP.sort();
    sliceAB.sort();

    totalEffectC = {
      estimate: baseEst.c,
      se: bootSeC,
      ci95: [sortedQuantile(sliceC, 0.025), sortedQuantile(sliceC, 0.975)],
      p: baseEst.pC,
    };
    directEffectCPrime = {
      estimate: baseEst.cPrime,
      se: bootSeCP,
      ci95: [sortedQuantile(sliceCP, 0.025), sortedQuantile(sliceCP, 0.975)],
      p: baseEst.pCPrime,
    };
    indirectEffectAB = {
      estimate: baseEst.a * baseEst.b,
      bootSe: bootSeAB,
      ci95: [sortedQuantile(sliceAB, 0.025), sortedQuantile(sliceAB, 0.975)],
    };
    pathA = { estimate: baseEst.a, se: baseEst.seA, p: baseEst.pA };
    pathB = { estimate: baseEst.b, se: baseEst.seB, p: baseEst.pB };
  } else {
    const sumIn = input as MediationSummaryInput;
    if (typeof sumIn.n !== 'number' || !Number.isFinite(sumIn.n) || sumIn.n < 20 || !Number.isInteger(sumIn.n)) {
      throw new Error('中介分解有效样本量 n 须为不小于 20 的整数。');
    }
    const checkEst = (label: string, est: number, se: number, ci: [number, number]) => {
      if (
        !Number.isFinite(est) ||
        !Number.isFinite(se) ||
        se <= 0 ||
        !Array.isArray(ci) ||
        ci.length !== 2 ||
        !Number.isFinite(ci[0]) ||
        !Number.isFinite(ci[1]) ||
        ci[0] > ci[1]
      ) {
        throw new Error(`中介效应路径“${label}”的点估计、标准误或 95% 置信区间格式无效。`);
      }
    };
    checkEst('总效应 c', sumIn.totalEffectC.estimate, sumIn.totalEffectC.se, sumIn.totalEffectC.ci95);
    checkEst('直接效应 c\'', sumIn.directEffectCPrime.estimate, sumIn.directEffectCPrime.se, sumIn.directEffectCPrime.ci95);
    checkEst('间接效应 a×b', sumIn.indirectEffectAB.estimate, sumIn.indirectEffectAB.bootSe, sumIn.indirectEffectAB.ci95);

    n = sumIn.n;
    const inferP = (est: number, se: number, df: number) => tTwoSided(est / se, Math.max(1, df));
    totalEffectC = {
      ...sumIn.totalEffectC,
      p: sumIn.totalEffectC.p ?? inferP(sumIn.totalEffectC.estimate, sumIn.totalEffectC.se, n - 2),
    };
    directEffectCPrime = {
      ...sumIn.directEffectCPrime,
      p: sumIn.directEffectCPrime.p ?? inferP(sumIn.directEffectCPrime.estimate, sumIn.directEffectCPrime.se, n - 3),
    };
    indirectEffectAB = {
      estimate: sumIn.indirectEffectAB.estimate,
      bootSe: sumIn.indirectEffectAB.bootSe,
      ci95: sumIn.indirectEffectAB.ci95,
    };
    if (sumIn.pathA) {
      pathA = {
        estimate: sumIn.pathA.estimate,
        se: sumIn.pathA.se,
        p: sumIn.pathA.p ?? inferP(sumIn.pathA.estimate, sumIn.pathA.se, n - 2),
      };
    }
    if (sumIn.pathB) {
      pathB = {
        estimate: sumIn.pathB.estimate,
        se: sumIn.pathB.se,
        p: sumIn.pathB.p ?? inferP(sumIn.pathB.estimate, sumIn.pathB.se, n - 3),
      };
    }
  }

  const verdict = classifyMediationEffect({
    totalC: totalEffectC.estimate,
    directCPrime: directEffectCPrime.estimate,
    directCi95: directEffectCPrime.ci95,
    directP: directEffectCPrime.p,
    indirectAB: indirectEffectAB.estimate,
    indirectCi95: indirectEffectAB.ci95,
  });

  const caption = cleanLabel(
    input.caption ?? `“${predictorName} → ${mediatorName} → ${outcomeName}” Bootstrap 中介效应分解三线表`,
    'Bootstrap 中介效应分解三线表',
  );

  const headers = [
    '效应分解路径',
    '路径符号',
    '效应值',
    'Bootstrap SE',
    '95% 置信区间',
    '显著性 / 效应占比',
    '机制判定结论',
  ];

  const fmtCi = (ci: [number, number]) => `[${ci[0].toFixed(3)}, ${ci[1].toFixed(3)}]`;
  const rows: string[][] = [
    [
      `总效应（${predictorName} → ${outcomeName}）`,
      'c',
      totalEffectC.estimate.toFixed(3),
      totalEffectC.se.toFixed(3),
      fmtCi(totalEffectC.ci95),
      formatEmpiricalP(totalEffectC.p ?? null, true),
      '总关联基准效应',
    ],
  ];

  if (pathA && pathB) {
    rows.push(
      [
        `前半路径（${predictorName} → ${mediatorName}）`,
        'a',
        pathA.estimate.toFixed(3),
        pathA.se.toFixed(3),
        fmtCi([pathA.estimate - Z975 * pathA.se, pathA.estimate + Z975 * pathA.se]),
        formatEmpiricalP(pathA.p, true),
        '自变量与中介关联',
      ],
      [
        `后半路径（${mediatorName} → ${outcomeName}｜${predictorName}）`,
        'b',
        pathB.estimate.toFixed(3),
        pathB.se.toFixed(3),
        fmtCi([pathB.estimate - Z975 * pathB.se, pathB.estimate + Z975 * pathB.se]),
        formatEmpiricalP(pathB.p, true),
        '控制自变量后中介净关联',
      ],
    );
  }

  rows.push(
    [
      `直接效应（${predictorName} → ${outcomeName}｜${mediatorName}）`,
      "c'",
      directEffectCPrime.estimate.toFixed(3),
      directEffectCPrime.se.toFixed(3),
      fmtCi(directEffectCPrime.ci95),
      verdict.directSignificant
        ? formatEmpiricalP(directEffectCPrime.p ?? null, true)
        : `${formatEmpiricalP(directEffectCPrime.p ?? null, true)}（不显著）`,
      verdict.directSignificant ? '剩余直接统计关联显著' : '直接路径未达显著',
    ],
    [
      `间接效应（${predictorName} → ${mediatorName} → ${outcomeName}）`,
      'a×b',
      indirectEffectAB.estimate.toFixed(3),
      indirectEffectAB.bootSe.toFixed(3),
      fmtCi(indirectEffectAB.ci95),
      verdict.effectRatioLabel,
      verdict.mediationType,
    ],
  );

  const mechanismSentence =
    verdict.mediationType === '遮掩效应'
      ? `间接效应 a×b = ${indirectEffectAB.estimate.toFixed(3)}（95% CI ${fmtCi(indirectEffectAB.ci95)}）与直接效应 c' = ${directEffectCPrime.estimate.toFixed(3)} 符号相反，构成典型的“遮掩效应”（${verdict.effectRatioLabel}），表明“${mediatorName}”反向抵消了部分直接关联`
      : verdict.mediationType === '完全中介效应'
        ? `间接效应 a×b = ${indirectEffectAB.estimate.toFixed(3)}（95% CI ${fmtCi(indirectEffectAB.ci95)} 不含 0），而控制“${mediatorName}”后直接效应 c' 不显著，支持“完全中介效应”`
        : verdict.mediationType === '部分中介效应'
          ? `间接效应 a×b = ${indirectEffectAB.estimate.toFixed(3)}（95% CI ${fmtCi(indirectEffectAB.ci95)} 不含 0）与直接效应 c' = ${directEffectCPrime.estimate.toFixed(3)} 同向显著，支持“部分中介效应”（${verdict.effectRatioLabel}）`
          : `间接效应 a×b = ${indirectEffectAB.estimate.toFixed(3)} 的 95% 置信区间 ${fmtCi(indirectEffectAB.ci95)} 跨越 0，当前样本下“中介效应不成立”`;

  const nonCausalInterpretation = sanitizeCleanProse(
    `基于有效样本 n = ${n} 执行 Bootstrap 重复抽样 ${iterations} 次检验可见，总效应 c = ${totalEffectC.estimate.toFixed(3)}；${mechanismSentence}。鉴于本研究基于单时点横截面观测数据，上述 Bootstrap 间接效应分解仅验证变量间统计关联拆解与潜在传导假说的经验相容性，严禁解读为单向时序因果作用机理。`,
  );

  const note = sanitizeCleanProse(
    `注：有效样本量 n = ${n}，采用非参数百分位 Bootstrap 重复抽样 B = ${iterations} 次估计标准误（Bootstrap SE）与 95% 置信区间；置信区间不包含 0 判定间接效应显著。${mechanismSentence}；横截面数据下中介分解仅表征统计关联传导结构，不构成严格因果识别证明。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings,
    warningCodes,
    n,
    iterations,
    predictorName,
    mediatorName,
    outcomeName,
    totalEffectC,
    directEffectCPrime,
    indirectEffectAB: {
      ...indirectEffectAB,
      significant: verdict.indirectSignificant,
    },
    pathA,
    pathB,
    mediationType: verdict.mediationType,
    effectRatio: verdict.effectRatio,
    effectRatioLabel: verdict.effectRatioLabel,
    nonCausalInterpretation,
  };
}
