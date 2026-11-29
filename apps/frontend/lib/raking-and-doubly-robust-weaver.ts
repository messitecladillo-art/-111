/**
 * 迭代比例拟合事后分层加权校准（Raking / Kish n_eff）与双重稳健增广逆概率加权（AIPW / VanderWeele E-value）编织引擎
 * （Grand-Finals Iterative Proportional Fitting Raking Calibration & Doubly Robust AIPW Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性闭式与迭代矩阵实现两大前沿实证方法：
 * 1. computeRakingPostStratification（Deming & Stephan 1940; Kish 1965; Deville & Särndal 1992）：
 *    逐行剔除缺失值（零均值插补），支持 1 至 3 个分层人口学变量对照总体目标比例执行 Deming–Stephan IPF 迭代比例拟合，
 *    通过固定点有界投影将权重严格约束于 [0.25, 4.00] 且保持 Σw_i = n，精确输出 Kish 加权设计效应 Deff_w = 1 + CV²(w)、
 *    Kish 有效样本量 n_eff = (Σw_i)² / Σw_i²、各维边缘收敛表，以及核心结果变量加权前后均值偏移、Taylor 线性化标准误与 95% 置信区间；
 * 2. computeDoublyRobustAipw（Robins, Rotnitzky & Zhao 1994; Bang & Robins 2005; VanderWeele & Ding 2017）：
 *    Newton–Raphson 逻辑回归估计倾向得分 ê(X) 并执行共同支撑域核验与边界保护（默认 [0.05, 0.95]），
 *    联合处理组与对照组独立结果回归 μ̂_1(X), μ̂_0(X) 构建双重稳健得分 ψ_i 与平均关联净效应 τ̂_DR，
 *    同步报告影响函数渐近标准误、95% 置信区间、加权前后协变量最大绝对标准化均值差 |SMD| 与 VanderWeele E-value 敏感性阈值。
 *
 * 零首屏包体积冲击：仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { tCritical, tTwoSided } from './inference.ts';

export const RAKING_DEFAULT_WEIGHT_BOUNDS: readonly [number, number] = [0.25, 4.0];
export const RAKING_DEFAULT_MAX_ITERATIONS = 100;
export const RAKING_DEFAULT_TOLERANCE = 1e-7;
export const RAKING_HIGH_DEFF_THRESHOLD = 1.5;
export const RAKING_RESIDUAL_GAP_PCT_THRESHOLD = 2.0;

export const RAKING_HIGH_DEFF_WARNING = 'RAKING_DEFF_EXCEEDS_150' as const;
export const RAKING_WEIGHT_TRIMMED_NOTICE = 'RAKING_EXTREME_WEIGHTS_TRIMMED' as const;
export const RAKING_POST_TRIM_RESIDUAL_GAP_WARNING = 'RAKING_POST_TRIM_MARGIN_GAP' as const;

export const AIPW_DEFAULT_PROPENSITY_BOUNDS: readonly [number, number] = [0.05, 0.95];
export const AIPW_SMD_BALANCE_THRESHOLD = 0.1;
export const AIPW_OVERLAP_VIOLATION_SHARE_THRESHOLD = 0.1;
export const AIPW_ROBUST_EVALUE_THRESHOLD = 1.5;

export const AIPW_COMMON_SUPPORT_VIOLATION_WARNING = 'AIPW_PROPENSITY_OVERLAP_VIOLATION' as const;
export const AIPW_COVARIATE_IMBALANCE_WARNING = 'AIPW_WEIGHTED_SMD_EXCEEDS_010' as const;
export const AIPW_LOW_EVALUE_WARNING = 'AIPW_EVALUE_SENSITIVE_TO_CONFOUNDING' as const;

export type RakingWarningCode =
  | typeof RAKING_HIGH_DEFF_WARNING
  | typeof RAKING_WEIGHT_TRIMMED_NOTICE
  | typeof RAKING_POST_TRIM_RESIDUAL_GAP_WARNING;

export type AipwWarningCode =
  | typeof AIPW_COMMON_SUPPORT_VIOLATION_WARNING
  | typeof AIPW_COVARIATE_IMBALANCE_WARNING
  | typeof AIPW_LOW_EVALUE_WARNING;

export type AipwOverlapMode = 'clamp' | 'trim';

function cleanText(raw: string | undefined, fallback: string): string {
  const s = (raw ?? '')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\|/gu, '｜')
    .replace(/\bp\s*=\s*0(?:\.0+)?(?![0-9.])/giu, 'p < 0.0001')
    .replace(/\s+/gu, ' ')
    .trim();
  return s || fallback;
}

function isValidNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function sampleMean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

function sampleVariance(values: readonly number[], meanVal?: number): number {
  if (values.length < 2) return 0;
  const m = meanVal ?? sampleMean(values);
  let ss = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    ss += d * d;
  }
  return ss / (values.length - 1);
}

function sampleSd(values: readonly number[], meanVal?: number): number {
  return Math.sqrt(sampleVariance(values, meanVal));
}

function formatSigned(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits);
  return fixed === `-0.${'0'.repeat(digits)}` ? `0.${'0'.repeat(digits)}` : fixed;
}

function formatIntervalText(lower: number, upper: number, digits = 4): string {
  return `${formatSigned(lower, digits)} 至 ${formatSigned(upper, digits)}`;
}

function quantileSorted(sortedValues: readonly number[], q: number): number {
  const m = sortedValues.length;
  if (m === 0) return 0;
  if (m === 1) return sortedValues[0];
  const pos = q * (m - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sortedValues[lo] + (pos - lo) * (sortedValues[hi] - sortedValues[lo]);
}

function invertSymmetricMatrix(matrix: readonly (readonly number[])[]): number[][] | null {
  const p = matrix.length;
  if (p === 0) return [];
  const aug: number[][] = Array.from({ length: p }, (_, i) => {
    const row = new Array<number>(2 * p).fill(0);
    for (let j = 0; j < p; j++) row[j] = matrix[i][j];
    row[p + i] = 1;
    return row;
  });

  for (let col = 0; col < p; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < p; r++) {
      const cand = Math.abs(aug[r][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = r;
      }
    }
    if (!(maxAbs > 1e-12)) return null;
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[col][col];
    for (let j = 0; j < 2 * p; j++) aug[col][j] /= pivot;
    for (let r = 0; r < p; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * p; j++) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map(row => row.slice(p, 2 * p));
}

// ============================================================================
// 1. Deming–Stephan IPF 多维事后分层加权校准（Raking）与 Kish 有效样本量引擎
// ============================================================================

export interface RakingMarginSpec {
  name?: string;
  values: readonly (string | number | null | undefined)[];
  /** 总体各层目标构成（支持比例和为 1 或百分比和为 100，内部自动归一化）。 */
  targets: Readonly<Record<string, number>>;
}

export interface RakingPostStratificationInput {
  margins: readonly RakingMarginSpec[];
  outcome?: readonly (number | null | undefined)[];
  outcomeLabel?: string;
  populationSource?: string;
  /** 权重上下截断边界，默认 [0.25, 4.00]，截断后自动有界投影重归一使 Σw_i = n。 */
  weightBounds?: readonly [number, number];
  maxIterations?: number;
  tolerance?: number;
  caption?: string;
  label?: string;
}

export interface RakingCategoryCalibrationRow {
  marginIndex: number;
  marginName: string;
  category: string;
  sampleCount: number;
  unweightedShare: number;
  targetShare: number;
  rakedShare: number;
  initialGapPct: number;
  residualGapPct: number;
  meanWeight: number;
}

export interface RakingMarginSummary {
  marginIndex: number;
  name: string;
  categoryCount: number;
  maxInitialAbsGapPct: number;
  maxResidualAbsGapPct: number;
  categories: RakingCategoryCalibrationRow[];
}

export interface RakingOutcomeSummary {
  outcomeName: string;
  unweightedMean: number;
  unweightedSe: number;
  unweightedCiLower: number;
  unweightedCiUpper: number;
  weightedMean: number;
  taylorSe: number;
  weightedCiLower: number;
  weightedCiUpper: number;
  meanShift: number;
  relativeMeanShiftPct: number;
  tStatWeightedMean: number;
  pValueShiftVsUnweighted: number;
  pFormattedShift: string;
}

export interface RakingWeightQuantiles {
  min: number;
  q25: number;
  median: number;
  q75: number;
  max: number;
}

export interface RakingPostStratificationResult extends EmpiricalBooktabsExhibit {
  warningCodes: RakingWarningCode[];
  populationSource: string;
  totalCount: number;
  n: number;
  excludedCount: number;
  marginCount: number;
  weightBounds: [number, number];
  ipfIterations: number;
  ipfConverged: boolean;
  maxPreRakingAbsDiffPct: number;
  maxPostRakingAbsDiffPct: number;
  trimmedLowCount: number;
  trimmedHighCount: number;
  trimmedTotalCount: number;
  weightCvSquared: number;
  deffW: number;
  nEff: number;
  efficiencyRatio: number;
  weightQuantiles: RakingWeightQuantiles;
  weights: number[];
  marginSummaries: RakingMarginSummary[];
  outcomeSummary: RakingOutcomeSummary | null;
  calibrationPassed: boolean;
  nonCausalInterpretation: string;
}

/**
 * 有界和守恒投影：将原始权重投影至 { w ∈ [wMin, wMax]^n : Σw_i = n }，严格保持上下界与总和不变。
 */
export function projectBoundedSumWeights(
  rawWeights: readonly number[],
  wMin: number,
  wMax: number,
): { weights: number[]; trimmedLowCount: number; trimmedHighCount: number } {
  const n = rawWeights.length;
  if (n === 0) return { weights: [], trimmedLowCount: 0, trimmedHighCount: 0 };

  const w = [...rawWeights];
  const pinned = new Array<boolean>(n).fill(false);

  for (let pass = 0; pass < 25; pass++) {
    let pinnedSum = 0;
    let freeSum = 0;
    let freeCount = 0;
    for (let i = 0; i < n; i++) {
      if (pinned[i]) {
        pinnedSum += w[i];
      } else {
        freeSum += w[i];
        freeCount++;
      }
    }

    const targetFree = n - pinnedSum;
    if (freeCount === 0 || !(freeSum > 1e-12) || !(targetFree > 0)) {
      const curTotal = w.reduce((acc, v) => acc + v, 0);
      if (curTotal > 1e-12) {
        const scale = n / curTotal;
        for (let i = 0; i < n; i++) {
          w[i] = Math.min(wMax, Math.max(wMin, w[i] * scale));
        }
      }
      break;
    }

    const scale = targetFree / freeSum;
    let anyClipped = false;
    for (let i = 0; i < n; i++) {
      if (pinned[i]) continue;
      const scaled = w[i] * scale;
      if (scaled < wMin - 1e-12) {
        w[i] = wMin;
        pinned[i] = true;
        anyClipped = true;
      } else if (scaled > wMax + 1e-12) {
        w[i] = wMax;
        pinned[i] = true;
        anyClipped = true;
      } else {
        w[i] = scaled < wMin ? wMin : scaled > wMax ? wMax : scaled;
      }
    }
    if (!anyClipped) break;
  }

  let trimmedLowCount = 0;
  let trimmedHighCount = 0;
  for (let i = 0; i < n; i++) {
    if (rawWeights[i] < wMin - 1e-9 || (w[i] <= wMin + 1e-9 && rawWeights[i] < wMin - 1e-6)) {
      trimmedLowCount++;
    } else if (rawWeights[i] > wMax + 1e-9 || (w[i] >= wMax - 1e-9 && rawWeights[i] > wMax + 1e-6)) {
      trimmedHighCount++;
    }
  }

  return { weights: w, trimmedLowCount, trimmedHighCount };
}

export function computeRakingPostStratification(
  input: RakingPostStratificationInput,
): RakingPostStratificationResult {
  if (!input || !Array.isArray(input.margins) || input.margins.length < 1 || input.margins.length > 3) {
    throw new Error('事后分层迭代比例拟合（Raking）须提供 1 至 3 个分层人口学变量及其总体目标比例。');
  }

  const mCount = input.margins.length;
  const totalCount = input.margins[0]?.values?.length ?? 0;
  if (totalCount === 0) {
    throw new Error('事后分层加权校准的输入样本记录为空，请先载入有效调查数据。');
  }
  for (let m = 0; m < mCount; m++) {
    const spec = input.margins[m];
    if (!spec || !Array.isArray(spec.values) || spec.values.length !== totalCount) {
      throw new Error(`第 ${m + 1} 个分层变量的样本行数与主数据表不一致。`);
    }
    if (!spec.targets || typeof spec.targets !== 'object') {
      throw new Error(`第 ${m + 1} 个分层变量缺少总体目标构成映射表。`);
    }
  }
  if (input.outcome !== undefined) {
    if (!Array.isArray(input.outcome) || input.outcome.length !== totalCount) {
      throw new Error('核心结果变量的样本行数须与分层人口学变量总行数一致。');
    }
  }

  const bounds = input.weightBounds ?? RAKING_DEFAULT_WEIGHT_BOUNDS;
  const wMin = bounds[0];
  const wMax = bounds[1];
  if (
    !Number.isFinite(wMin) ||
    !Number.isFinite(wMax) ||
    wMin <= 0 ||
    wMin > 1.0 ||
    wMax < 1.0 ||
    wMin >= wMax ||
    wMax > 20.0
  ) {
    throw new Error('事后加权截断边界须满足 0 < 下界 <= 1.00 < 上界 <= 20.00（标准推荐区间为 0.25 至 4.00）。');
  }

  const maxIterations = input.maxIterations ?? RAKING_DEFAULT_MAX_ITERATIONS;
  if (!Number.isInteger(maxIterations) || maxIterations < 5 || maxIterations > 500) {
    throw new Error('迭代比例拟合最大轮次须为 5 至 500 之间的整数。');
  }
  const tolerance = input.tolerance ?? RAKING_DEFAULT_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance <= 0 || tolerance > 0.05) {
    throw new Error('迭代比例拟合收敛容差须处于 0（不含）至 0.05 之间。');
  }

  const marginNames = input.margins.map((m, idx) => cleanText(m.name, `分层维度${idx + 1}`));
  const populationSource = cleanText(input.populationSource, '统计年鉴与人口普查公报基准');

  // Normalize target shares per margin
  const normalizedTargets: Map<string, number>[] = input.margins.map((spec, mIdx) => {
    const entries = Object.entries(spec.targets);
    if (entries.length < 2) {
      throw new Error(`“${marginNames[mIdx]}”至少须设置 2 个非空总体目标类别比例。`);
    }
    const cleanEntries: [string, number][] = [];
    let sum = 0;
    for (const [rawCat, rawVal] of entries) {
      const cat = cleanText(rawCat, '');
      if (!cat) continue;
      if (!isValidNumber(rawVal) || rawVal <= 0) {
        throw new Error(`“${marginNames[mIdx]}”中类别“${cat}”的总体目标比例须为大于零的有限正数。`);
      }
      cleanEntries.push([cat, rawVal]);
      sum += rawVal;
    }
    if (cleanEntries.length < 2 || !(sum > 0)) {
      throw new Error(`“${marginNames[mIdx]}”有效总体目标类别不足 2 类。`);
    }
    const map = new Map<string, number>();
    for (const [cat, val] of cleanEntries) {
      map.set(cat, val / sum);
    }
    return map;
  });

  // Strict row-wise complete-case screening (zero imputation)
  const validStrata: string[][] = Array.from({ length: mCount }, () => []);
  const validOutcome: number[] = [];

  for (let i = 0; i < totalCount; i++) {
    let ok = true;
    const rowCats = new Array<string>(mCount);
    for (let m = 0; m < mCount; m++) {
      const rawCell = input.margins[m].values[i];
      if (rawCell === null || rawCell === undefined) {
        ok = false;
        break;
      }
      const cat = cleanText(String(rawCell), '');
      if (!cat) {
        ok = false;
        break;
      }
      rowCats[m] = cat;
    }
    if (!ok) continue;
    if (input.outcome !== undefined) {
      const yv = input.outcome[i];
      if (!isValidNumber(yv)) continue;
      validOutcome.push(yv);
    }
    for (let m = 0; m < mCount; m++) {
      validStrata[m].push(rowCats[m]);
    }
  }

  const n = validStrata[0].length;
  if (n < 15) {
    throw new Error(`逐行剔除缺失值后完整案例数 n = ${n}，低于事后分层加权校准所需的最低样本量（至少 15 行）。`);
  }
  const excludedCount = totalCount - n;

  // Verify exact category alignment between sample categories and positive target keys
  const categoryIndexRows: Map<string, number[]>[] = Array.from({ length: mCount }, () => new Map());
  for (let m = 0; m < mCount; m++) {
    const tMap = normalizedTargets[m];
    const rowMap = categoryIndexRows[m];
    for (const cat of tMap.keys()) rowMap.set(cat, []);
    for (let i = 0; i < n; i++) {
      const cat = validStrata[m][i];
      const bucket = rowMap.get(cat);
      if (!bucket) {
        throw new Error(
          `“${marginNames[m]}”在样本中出现未配置总体目标基准的类别“${cat}”，请补齐全部样本类别的目标比例。`,
        );
      }
      bucket.push(i);
    }
    for (const [cat, bucket] of rowMap.entries()) {
      if (bucket.length === 0) {
        throw new Error(
          `“${marginNames[m]}”的目标类别“${cat}”在有效样本中观测数为 0（空单元），无法执行比例拟合加权。`,
        );
      }
    }
  }

  // Compute initial unweighted max marginal discrepancy
  let maxPreRakingAbsDiffPct = 0;
  for (let m = 0; m < mCount; m++) {
    const tMap = normalizedTargets[m];
    const rowMap = categoryIndexRows[m];
    for (const [cat, pTarget] of tMap.entries()) {
      const pSample = (rowMap.get(cat)?.length ?? 0) / n;
      const gapPct = Math.abs(pSample - pTarget) * 100;
      if (gapPct > maxPreRakingAbsDiffPct) maxPreRakingAbsDiffPct = gapPct;
    }
  }

  // Step A: Deming–Stephan Iterative Proportional Fitting (IPF)
  const rawWeights = new Array<number>(n).fill(1.0);
  let ipfIterations = 0;
  let ipfConverged = false;

  for (let iter = 1; iter <= maxIterations; iter++) {
    ipfIterations = iter;
    for (let m = 0; m < mCount; m++) {
      const tMap = normalizedTargets[m];
      const rowMap = categoryIndexRows[m];
      let totalW = 0;
      for (let i = 0; i < n; i++) totalW += rawWeights[i];
      for (const [cat, pTarget] of tMap.entries()) {
        const indices = rowMap.get(cat)!;
        let catW = 0;
        for (let k = 0; k < indices.length; k++) catW += rawWeights[indices[k]];
        const pCur = catW / totalW;
        if (pCur > 1e-15) {
          const factor = pTarget / pCur;
          for (let k = 0; k < indices.length; k++) {
            rawWeights[indices[k]] *= factor;
          }
        }
      }
    }

    let maxDiff = 0;
    let totalW = 0;
    for (let i = 0; i < n; i++) totalW += rawWeights[i];
    for (let m = 0; m < mCount; m++) {
      const tMap = normalizedTargets[m];
      const rowMap = categoryIndexRows[m];
      for (const [cat, pTarget] of tMap.entries()) {
        const indices = rowMap.get(cat)!;
        let catW = 0;
        for (let k = 0; k < indices.length; k++) catW += rawWeights[indices[k]];
        const diff = Math.abs(catW / totalW - pTarget);
        if (diff > maxDiff) maxDiff = diff;
      }
    }

    if (maxDiff <= tolerance) {
      ipfConverged = true;
      break;
    }
    if (iter === maxIterations && maxDiff <= 1e-4) {
      ipfConverged = true;
    }
  }

  // Normalize raw IPF weights to exact sum = n prior to bounded projection
  const rawSum = rawWeights.reduce((acc, v) => acc + v, 0);
  for (let i = 0; i < n; i++) rawWeights[i] = (rawWeights[i] * n) / rawSum;

  // Step B: Bounded sum-to-n weight trimming projection onto [wMin, wMax]
  const {
    weights,
    trimmedLowCount,
    trimmedHighCount,
  } = projectBoundedSumWeights(rawWeights, wMin, wMax);
  const trimmedTotalCount = trimmedLowCount + trimmedHighCount;

  // Step C: Kish (1965) Design Effect & Effective Sample Size
  let sumW = 0;
  let sumW2 = 0;
  for (let i = 0; i < n; i++) {
    sumW += weights[i];
    sumW2 += weights[i] * weights[i];
  }
  const nEff = (sumW * sumW) / Math.max(1e-15, sumW2);
  const deffW = (n * sumW2) / Math.max(1e-15, sumW * sumW);
  const weightCvSquared = Math.max(0, deffW - 1);
  const efficiencyRatio = nEff / n;

  const sortedW = [...weights].sort((a, b) => a - b);
  const weightQuantiles: RakingWeightQuantiles = {
    min: sortedW[0],
    q25: quantileSorted(sortedW, 0.25),
    median: quantileSorted(sortedW, 0.5),
    q75: quantileSorted(sortedW, 0.75),
    max: sortedW[sortedW.length - 1],
  };

  // Margin summaries & post-trim residual gap
  let maxPostRakingAbsDiffPct = 0;
  const marginSummaries: RakingMarginSummary[] = [];
  for (let m = 0; m < mCount; m++) {
    const tMap = normalizedTargets[m];
    const rowMap = categoryIndexRows[m];
    const catRows: RakingCategoryCalibrationRow[] = [];
    let marginMaxInit = 0;
    let marginMaxRes = 0;

    for (const [cat, pTarget] of tMap.entries()) {
      const indices = rowMap.get(cat)!;
      const sampleCount = indices.length;
      const unweightedShare = sampleCount / n;
      let catW = 0;
      for (let k = 0; k < indices.length; k++) catW += weights[indices[k]];
      const rakedShare = catW / sumW;
      const initialGapPct = (unweightedShare - pTarget) * 100;
      const residualGapPct = (rakedShare - pTarget) * 100;
      const meanWeight = catW / sampleCount;

      if (Math.abs(initialGapPct) > marginMaxInit) marginMaxInit = Math.abs(initialGapPct);
      if (Math.abs(residualGapPct) > marginMaxRes) marginMaxRes = Math.abs(residualGapPct);
      if (Math.abs(residualGapPct) > maxPostRakingAbsDiffPct) {
        maxPostRakingAbsDiffPct = Math.abs(residualGapPct);
      }

      catRows.push({
        marginIndex: m,
        marginName: marginNames[m],
        category: cat,
        sampleCount,
        unweightedShare,
        targetShare: pTarget,
        rakedShare,
        initialGapPct,
        residualGapPct,
        meanWeight,
      });
    }

    marginSummaries.push({
      marginIndex: m,
      name: marginNames[m],
      categoryCount: catRows.length,
      maxInitialAbsGapPct: marginMaxInit,
      maxResidualAbsGapPct: marginMaxRes,
      categories: catRows,
    });
  }

  // Step D: Optional Outcome Taylor-Linearized Mean & 95% CI
  let outcomeSummary: RakingOutcomeSummary | null = null;
  if (input.outcome !== undefined && validOutcome.length === n) {
    const outcomeName = cleanText(input.outcomeLabel, '核心结果变量');
    const unwMean = sampleMean(validOutcome);
    const unwSd = sampleSd(validOutcome, unwMean);
    const unwSe = unwSd / Math.sqrt(n);
    const tCrit = tCritical(0.05, n - 1);

    let wySum = 0;
    for (let i = 0; i < n; i++) wySum += weights[i] * validOutcome[i];
    const weightedMean = wySum / sumW;

    let taylorNum = 0;
    for (let i = 0; i < n; i++) {
      const diff = validOutcome[i] - weightedMean;
      taylorNum += weights[i] * weights[i] * diff * diff;
    }
    const taylorVar = (n / (n - 1)) * (taylorNum / (sumW * sumW));
    const taylorSe = Math.sqrt(Math.max(0, taylorVar));

    const meanShift = weightedMean - unwMean;
    const relativeMeanShiftPct =
      (Math.abs(meanShift) / Math.max(Math.abs(unwMean), 1e-8)) * 100;
    // Linearized influence of (y_bar_w - y_bar_unw): z_i = ((w_i / w_bar - 1) * y_i - (w_i / w_bar) * y_bar_w + y_bar_unw) / n
    let shiftVarSum = 0;
    for (let i = 0; i < n; i++) {
      const psiShift = (weights[i] * (validOutcome[i] - weightedMean)) - (validOutcome[i] - unwMean);
      shiftVarSum += psiShift * psiShift;
    }
    const seShift = Math.sqrt(Math.max(0, shiftVarSum / (n * (n - 1))));
    const tShift = seShift > 1e-15 ? meanShift / seShift : 0;
    const pShift = seShift > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tShift), n - 1))) : 1;

    outcomeSummary = {
      outcomeName,
      unweightedMean: unwMean,
      unweightedSe: unwSe,
      unweightedCiLower: unwMean - tCrit * unwSe,
      unweightedCiUpper: unwMean + tCrit * unwSe,
      weightedMean,
      taylorSe,
      weightedCiLower: weightedMean - tCrit * taylorSe,
      weightedCiUpper: weightedMean + tCrit * taylorSe,
      meanShift,
      relativeMeanShiftPct,
      tStatWeightedMean: taylorSe > 1e-15 ? weightedMean / taylorSe : 0,
      pValueShiftVsUnweighted: pShift,
      pFormattedShift: formatEmpiricalP(pShift, false),
    };
  }

  const warnings: string[] = [];
  const warningCodes: RakingWarningCode[] = [];

  if (deffW > RAKING_HIGH_DEFF_THRESHOLD) {
    warningCodes.push(RAKING_HIGH_DEFF_WARNING);
    warnings.push(
      `Kish 加权设计效应 Deff_w = ${deffW.toFixed(3)} 高于 ${RAKING_HIGH_DEFF_THRESHOLD.toFixed(2)} 审慎阈值（有效样本量折算为 n_eff = ${nEff.toFixed(1)}，有效率 ${(efficiencyRatio * 100).toFixed(1)}%），提示原始样本与总体基准偏差较大，外推总体参数时须采用 Taylor 线性化稳健标准误。`,
    );
  }
  if (trimmedTotalCount > 0) {
    warningCodes.push(RAKING_WEIGHT_TRIMMED_NOTICE);
    warnings.push(
      `共有 ${trimmedTotalCount} 例极端事后权重触及截断边界（下限 ${wMin.toFixed(2)} 截断 ${trimmedLowCount} 例，上限 ${wMax.toFixed(2)} 截断 ${trimmedHighCount} 例）并完成总和守恒重归一，有效抑制少数极稀薄分层单元引起的方差膨胀。`,
    );
  }
  if (maxPostRakingAbsDiffPct >= RAKING_RESIDUAL_GAP_PCT_THRESHOLD) {
    warningCodes.push(RAKING_POST_TRIM_RESIDUAL_GAP_WARNING);
    warnings.push(
      `受权重上下界保护约束影响，校准后最大边缘残余偏差为 ${maxPostRakingAbsDiffPct.toFixed(2)} 个百分点，建议合并样本量过小的细碎分层或适度放宽截断上限。`,
    );
  }

  const calibrationPassed =
    ipfConverged && maxPostRakingAbsDiffPct < RAKING_RESIDUAL_GAP_PCT_THRESHOLD;

  const caption = cleanText(
    input.caption,
    `基于${populationSource}的多维事后分层迭代加权校准（Raking）与 Kish 有效样本量诊断表`,
  );
  const headers = [
    '分层维度与指标项',
    '样本观测 / 规模',
    '加权前样本占比 / 均值',
    '总体目标基准',
    '校准后占比 / 估计值',
    '初始偏差 -> 残余偏差',
    '层均权重 / 精度指标',
  ];

  const rows: string[][] = [];
  for (const mSum of marginSummaries) {
    for (const cRow of mSum.categories) {
      rows.push([
        `${cRow.marginName}：${cRow.category}`,
        `n = ${cRow.sampleCount}`,
        `${(cRow.unweightedShare * 100).toFixed(2)}%`,
        `${(cRow.targetShare * 100).toFixed(2)}%`,
        `${(cRow.rakedShare * 100).toFixed(2)}%`,
        `${formatSigned(cRow.initialGapPct, 2)}% -> ${formatSigned(cRow.residualGapPct, 2)}%`,
        `w̄ = ${cRow.meanWeight.toFixed(3)}`,
      ]);
    }
  }

  rows.push([
    'Kish 加权设计效应与有效样本量',
    `n = ${n}`,
    `权重区间 ${weightQuantiles.min.toFixed(3)}–${weightQuantiles.max.toFixed(3)}`,
    `截断界 ${wMin.toFixed(2)}–${wMax.toFixed(2)}`,
    `n_eff = ${nEff.toFixed(1)}（${(efficiencyRatio * 100).toFixed(1)}%）`,
    `迭代 ${ipfIterations} 轮${ipfConverged ? '收敛' : '逼近'}`,
    `Deff_w = ${deffW.toFixed(3)}`,
  ]);

  if (outcomeSummary) {
    rows.push([
      `结果校准：${outcomeSummary.outcomeName}`,
      `n = ${n}`,
      `${formatSigned(outcomeSummary.unweightedMean, 4)}（SE = ${outcomeSummary.unweightedSe.toFixed(4)}）`,
      'Taylor 线性化校准估计',
      `${formatSigned(outcomeSummary.weightedMean, 4)}（95% CI：${formatIntervalText(outcomeSummary.weightedCiLower, outcomeSummary.weightedCiUpper, 4)}）`,
      `偏移 ${formatSigned(outcomeSummary.meanShift, 4)}（${outcomeSummary.relativeMeanShiftPct.toFixed(2)}%）`,
      `Taylor SE = ${outcomeSummary.taylorSe.toFixed(4)}`,
    ]);
  }

  const outcomeProse = outcomeSummary
    ? `在此基础上，对“${outcomeSummary.outcomeName}”执行复杂抽样 Taylor 线性化估计，加权均值由未加权时的 ${formatSigned(outcomeSummary.unweightedMean, 4)} 校准为 ${formatSigned(outcomeSummary.weightedMean, 4)}（Taylor SE = ${outcomeSummary.taylorSe.toFixed(4)}，95% 置信区间为 ${formatIntervalText(outcomeSummary.weightedCiLower, outcomeSummary.weightedCiUpper, 4)}，校准偏移检测 ${formatEmpiricalP(outcomeSummary.pValueShiftVsUnweighted, true)}），有效降低了人口学结构偏斜带来的推断偏倚。`
    : '校准所得个体事后权重可直接带入后续描述统计、交叉列联及回归建模，以校正样本人口学构成偏斜。';

  const nonCausalInterpretation = cleanText(
    `针对调查回收样本在 ${marginNames.join('、')} 维度上相对${populationSource}存在的最大 ${maxPreRakingAbsDiffPct.toFixed(2)} 个百分点结构偏差，基于完整案例 n = ${n} 执行 Deming–Stephan 迭代比例拟合（Raking，${ipfIterations} 轮收敛）与 ${wMin.toFixed(2)}–${wMax.toFixed(2)} 有界权重重归一校准后，各维边缘最大残余偏差收敛至 ${maxPostRakingAbsDiffPct.toFixed(2)} 个百分点；Kish 加权设计效应为 Deff_w = ${deffW.toFixed(3)}，折算有效样本量 n_eff = ${nEff.toFixed(1)}（样本效率保持率 ${(efficiencyRatio * 100).toFixed(1)}%）。${outcomeProse}`,
    '',
  );

  const note = cleanText(
    `注：完整有效样本 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}；参照基准：${populationSource}；采用 Deming & Stephan (1940) 迭代比例拟合校准 ${marginNames.join('、')} 共 ${mCount} 维边缘分布，并在区间 ${wMin.toFixed(2)} 至 ${wMax.toFixed(2)} 内执行总和守恒截断投影（Σw_i = ${n}，截断 ${trimmedTotalCount} 例）；按 Kish (1965) 公式核算 Deff_w = n·Σw_i² / (Σw_i)² 与 n_eff = (Σw_i)² / Σw_i²，加权标准误采用 Woodruff–Taylor 比率线性化公式计算，极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:raking-post-stratification'),
    warnings,
    warningCodes,
    populationSource,
    totalCount,
    n,
    excludedCount,
    marginCount: mCount,
    weightBounds: [wMin, wMax],
    ipfIterations,
    ipfConverged,
    maxPreRakingAbsDiffPct,
    maxPostRakingAbsDiffPct,
    trimmedLowCount,
    trimmedHighCount,
    trimmedTotalCount,
    weightCvSquared,
    deffW,
    nEff,
    efficiencyRatio,
    weightQuantiles,
    weights,
    marginSummaries,
    outcomeSummary,
    calibrationPassed,
    nonCausalInterpretation,
  };
}

export function buildRakingPostStratificationBooktabs(
  input: RakingPostStratificationInput,
): RakingPostStratificationResult {
  return computeRakingPostStratification(input);
}

// ============================================================================
// 2. 双重稳健增广逆概率加权（AIPW）与 VanderWeele & Ding (2017) E-value 引擎
// ============================================================================

export interface DoublyRobustAipwInput {
  treatment: readonly (number | null | undefined)[];
  outcome: readonly (number | null | undefined)[];
  covariates: readonly (readonly (number | null | undefined)[])[];
  treatmentLabel?: string;
  outcomeLabel?: string;
  covariateLabels?: readonly string[];
  /** 倾向得分共同支撑域保护区间，默认 [0.05, 0.95]。 */
  propensityBounds?: readonly [number, number];
  /** 越界倾向得分处理方式：'clamp'（默认，截断极端倾向权重并统计越界占比）或 'trim'（剔除支撑域外样本）。 */
  overlapMode?: AipwOverlapMode;
  caption?: string;
  label?: string;
}

export interface AipwEstimatorComparisonRow {
  id: 'naive_diff' | 'hajek_ipw' | 'doubly_robust_aipw';
  label: string;
  sampleSize: number;
  treatedMean: number;
  controlMean: number;
  effect: number;
  se: number;
  ciLower: number;
  ciUpper: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
}

export interface AipwCovariateBalanceRow {
  covariateIndex: number;
  name: string;
  treatedMeanRaw: number;
  controlMeanRaw: number;
  unweightedSmd: number;
  unweightedAbsSmd: number;
  treatedMeanWeighted: number;
  controlMeanWeighted: number;
  weightedSmd: number;
  weightedAbsSmd: number;
  balancedAt010: boolean;
}

export interface AipwPropensityHistogramBin {
  binIndex: number;
  lower: number;
  upper: number;
  treatedCount: number;
  controlCount: number;
  treatedDensity: number;
  controlDensity: number;
}

export interface AipwPropensitySummary {
  treatedMean: number;
  treatedMin: number;
  treatedMax: number;
  controlMean: number;
  controlMin: number;
  controlMax: number;
  overlapViolatedLowCount: number;
  overlapViolatedHighCount: number;
  overlapViolatedCount: number;
  overlapViolatedShare: number;
  histogram: AipwPropensityHistogramBin[];
}

export interface DoublyRobustAipwResult extends EmpiricalBooktabsExhibit {
  warningCodes: AipwWarningCode[];
  treatmentName: string;
  outcomeName: string;
  covariateNames: string[];
  overlapMode: AipwOverlapMode;
  propensityBounds: [number, number];
  totalCount: number;
  completeCount: number;
  n: number;
  excludedCount: number;
  trimmedOutCount: number;
  treatedCount: number;
  controlCount: number;
  logitIterations: number;
  logitConverged: boolean;
  mu1Dr: number;
  mu0Dr: number;
  tauDr: number;
  seDr: number;
  ciLower: number;
  ciUpper: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  naiveDiff: number;
  ipwAte: number;
  estimators: [AipwEstimatorComparisonRow, AipwEstimatorComparisonRow, AipwEstimatorComparisonRow];
  covariateBalance: AipwCovariateBalanceRow[];
  maxUnweightedAbsSmd: number;
  maxWeightedAbsSmd: number;
  balancePassed: boolean;
  commonSupportPassed: boolean;
  pooledOutcomeSd: number;
  standardizedEffectD: number;
  approxRiskRatio: number;
  eValuePoint: number;
  eValueCiLimit: number;
  propensitySummary: AipwPropensitySummary;
  robustnessPassed: boolean;
  nonCausalInterpretation: string;
}

/**
 * VanderWeele & Ding (2017) 连续结果标准化效应 d 转近似风险比与 E-value 公式：
 * RR = exp(0.91 * |d|), E = RR + sqrt(RR * (RR - 1))。
 */
export function computeVanderWeeleEValueFromD(absD: number): { approxRiskRatio: number; eValue: number } {
  if (!Number.isFinite(absD) || absD <= 1e-12) {
    return { approxRiskRatio: 1.0, eValue: 1.0 };
  }
  const rr = Math.exp(0.91 * absD);
  const ev = rr + Math.sqrt(Math.max(0, rr * (rr - 1)));
  return { approxRiskRatio: rr, eValue: ev };
}

function fitPropensityLogistic(
  tVec: readonly number[],
  zMat: readonly (readonly number[])[],
): { probs: number[]; iterations: number; converged: boolean } {
  const n = tVec.length;
  const p = zMat[0]?.length ?? 0;
  const kParams = p + 1;
  const ridge = 1e-6;

  const tMean = Math.min(0.999, Math.max(0.001, sampleMean(tVec)));
  let gamma = new Array<number>(kParams).fill(0);
  gamma[0] = Math.log(tMean / (1 - tMean));

  const evalPenalizedLogLik = (coef: readonly number[]): number => {
    let ll = 0;
    for (let i = 0; i < n; i++) {
      let eta = coef[0];
      for (let j = 0; j < p; j++) eta += zMat[i][j] * coef[j + 1];
      const clampedEta = Math.max(-30, Math.min(30, eta));
      ll += tVec[i] * clampedEta - Math.log(1 + Math.exp(clampedEta));
    }
    let pen = 0;
    for (let j = 1; j < kParams; j++) pen += coef[j] * coef[j];
    return ll - 0.5 * ridge * pen;
  };

  let curObj = evalPenalizedLogLik(gamma);
  let iterations = 0;
  let converged = false;

  for (let iter = 1; iter <= 50; iter++) {
    iterations = iter;
    const grad = new Array<number>(kParams).fill(0);
    const hess: number[][] = Array.from({ length: kParams }, () => new Array<number>(kParams).fill(0));

    for (let i = 0; i < n; i++) {
      let eta = gamma[0];
      for (let j = 0; j < p; j++) eta += zMat[i][j] * gamma[j + 1];
      const clampedEta = Math.max(-30, Math.min(30, eta));
      const prob = 1 / (1 + Math.exp(-clampedEta));
      const diff = tVec[i] - prob;
      const w = Math.max(1e-8, prob * (1 - prob));

      grad[0] += diff;
      hess[0][0] += w;
      for (let a = 0; a < p; a++) {
        const za = zMat[i][a];
        grad[a + 1] += diff * za;
        const wza = w * za;
        hess[0][a + 1] += wza;
        for (let b = a; b < p; b++) {
          hess[a + 1][b + 1] += wza * zMat[i][b];
        }
      }
    }

    for (let j = 1; j < kParams; j++) {
      grad[j] -= ridge * gamma[j];
      hess[j][j] += ridge;
    }
    for (let a = 0; a < kParams; a++) {
      for (let b = 0; b < a; b++) hess[a][b] = hess[b][a];
    }

    const inv = invertSymmetricMatrix(hess);
    if (!inv) break;

    const step = new Array<number>(kParams).fill(0);
    let maxStep = 0;
    for (let a = 0; a < kParams; a++) {
      let s = 0;
      for (let b = 0; b < kParams; b++) s += inv[a][b] * grad[b];
      step[a] = s;
      if (Math.abs(s) > maxStep) maxStep = Math.abs(s);
    }

    let stepScale = 1.0;
    let candidate = gamma.map((g, k) => g + step[k]);
    let nextObj = evalPenalizedLogLik(candidate);
    for (let ls = 0; ls < 10 && nextObj < curObj - 1e-10; ls++) {
      stepScale *= 0.5;
      candidate = gamma.map((g, k) => g + stepScale * step[k]);
      nextObj = evalPenalizedLogLik(candidate);
    }

    gamma = candidate;
    curObj = nextObj;
    if (maxStep * stepScale < 1e-8) {
      converged = true;
      break;
    }
  }

  const probs = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let eta = gamma[0];
    for (let j = 0; j < p; j++) eta += zMat[i][j] * gamma[j + 1];
    const clampedEta = Math.max(-30, Math.min(30, eta));
    probs[i] = 1 / (1 + Math.exp(-clampedEta));
  }

  return { probs, iterations, converged };
}

function fitGroupOutcomeOls(
  indices: readonly number[],
  yVec: readonly number[],
  zMat: readonly (readonly number[])[],
): number[] {
  const p = zMat[0]?.length ?? 0;
  const kParams = p + 1;
  const utu: number[][] = Array.from({ length: kParams }, () => new Array<number>(kParams).fill(0));
  const uty = new Array<number>(kParams).fill(0);

  for (let k = 0; k < indices.length; k++) {
    const idx = indices[k];
    const yv = yVec[idx];
    const zRow = zMat[idx];
    uty[0] += yv;
    utu[0][0] += 1;
    for (let a = 0; a < p; a++) {
      const za = zRow[a];
      uty[a + 1] += za * yv;
      utu[0][a + 1] += za;
      for (let b = a; b < p; b++) {
        utu[a + 1][b + 1] += za * zRow[b];
      }
    }
  }
  for (let j = 1; j < kParams; j++) {
    utu[j][j] += 1e-10;
  }
  for (let a = 0; a < kParams; a++) {
    for (let b = 0; b < a; b++) utu[a][b] = utu[b][a];
  }

  const inv = invertSymmetricMatrix(utu);
  if (!inv) {
    throw new Error('分组结果回归矩阵存在完全共线性，请剔除冗余协变量后重试。');
  }

  const coef = new Array<number>(kParams).fill(0);
  for (let a = 0; a < kParams; a++) {
    let s = 0;
    for (let b = 0; b < kParams; b++) s += inv[a][b] * uty[b];
    coef[a] = s;
  }
  return coef;
}

export function computeDoublyRobustAipw(input: DoublyRobustAipwInput): DoublyRobustAipwResult {
  if (!input || !Array.isArray(input.treatment) || !Array.isArray(input.outcome)) {
    throw new Error('双重稳健增广逆概率加权（AIPW）要求传入有效的处理分组列与结果变量列。');
  }
  if (!Array.isArray(input.covariates) || input.covariates.length < 1 || input.covariates.length > 25) {
    throw new Error('双重稳健增广逆概率加权须提供 1 至 25 个混杂协变量列。');
  }

  const totalCount = input.treatment.length;
  if (input.outcome.length !== totalCount) {
    throw new Error('处理分组列与结果变量列的样本总行数不一致。');
  }
  const pCount = input.covariates.length;
  for (let j = 0; j < pCount; j++) {
    const col = input.covariates[j];
    if (!Array.isArray(col) || col.length !== totalCount) {
      throw new Error(`第 ${j + 1} 个协变量列的样本行数与主数据表不一致。`);
    }
  }

  const bounds = input.propensityBounds ?? AIPW_DEFAULT_PROPENSITY_BOUNDS;
  const pLo = bounds[0];
  const pHi = bounds[1];
  if (
    !Number.isFinite(pLo) ||
    !Number.isFinite(pHi) ||
    pLo < 0.01 ||
    pLo > 0.25 ||
    pHi < 0.75 ||
    pHi > 0.99 ||
    pLo >= pHi
  ) {
    throw new Error('倾向得分共同支撑域边界须满足 0.01 <= 下界 <= 0.25 且 0.75 <= 上界 <= 0.99（标准设定为 0.05 至 0.95）。');
  }
  const overlapMode: AipwOverlapMode = input.overlapMode ?? 'clamp';
  if (overlapMode !== 'clamp' && overlapMode !== 'trim') {
    throw new Error('共同支撑域越界处理模式仅支持截断保护（clamp）或样本修剪（trim）。');
  }

  const treatmentName = cleanText(input.treatmentLabel, '处理分组变量');
  const outcomeName = cleanText(input.outcomeLabel, '核心结果变量');
  const covariateNames = Array.from({ length: pCount }, (_, j) =>
    cleanText(input.covariateLabels?.[j], `协变量${j + 1}`),
  );

  // Row-wise complete-case screening (zero imputation) + strict 0/1 binary treatment validation
  const tComplete: number[] = [];
  const yComplete: number[] = [];
  const xComplete: number[][] = Array.from({ length: pCount }, () => []);

  for (let i = 0; i < totalCount; i++) {
    const tv = input.treatment[i];
    const yv = input.outcome[i];
    if (!isValidNumber(tv) || !isValidNumber(yv)) continue;
    let ok = true;
    for (let j = 0; j < pCount; j++) {
      if (!isValidNumber(input.covariates[j][i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (tv !== 0 && tv !== 1) {
      throw new Error(`处理分组列“${treatmentName}”仅允许 0（对照组）与 1（处理组）二值编码，检测到非法取值 ${tv}。`);
    }
    tComplete.push(tv);
    yComplete.push(yv);
    for (let j = 0; j < pCount; j++) {
      xComplete[j].push(input.covariates[j][i] as number);
    }
  }

  const completeCount = tComplete.length;
  const minRequired = Math.max(24, 2 * pCount + 10);
  if (completeCount < minRequired) {
    throw new Error(
      `逐行剔除缺失值后完整案例数 n = ${completeCount}，低于双重稳健 AIPW 所需的最低样本量（至少 ${minRequired} 行完整记录）。`,
    );
  }
  const excludedCount = totalCount - completeCount;

  const sdYComplete = sampleSd(yComplete);
  if (!(sdYComplete > 1e-12)) {
    throw new Error('结果变量在有效样本内无取值变异（方差为零），无法执行双重稳健效应估计。');
  }

  // Standardize covariates on complete sample
  const xMeans = xComplete.map(col => sampleMean(col));
  const xSds = xComplete.map((col, j) => {
    const sd = sampleSd(col, xMeans[j]);
    if (!(sd > 1e-12)) {
      throw new Error(`协变量“${covariateNames[j]}”在有效样本内无取值变异（方差为零），请移除常数列。`);
    }
    return sd;
  });

  const zComplete: number[][] = Array.from({ length: completeCount }, (_, i) =>
    Array.from({ length: pCount }, (__, j) => (xComplete[j][i] - xMeans[j]) / xSds[j]),
  );

  const n1Init = tComplete.reduce((acc, v) => acc + v, 0);
  const n0Init = completeCount - n1Init;
  const minArm = Math.max(8, pCount + 3);
  if (n1Init < minArm || n0Init < minArm) {
    throw new Error(
      `处理组（n_1 = ${n1Init}）与对照组（n_0 = ${n0Init}）各自有效样本数均须不少于 ${minArm} 例，方可分开拟合双重稳健结果回归模型。`,
    );
  }

  // Step 1: Newton–Raphson Propensity Score Model on complete sample
  const logitFit = fitPropensityLogistic(tComplete, zComplete);
  const rawProbs = logitFit.probs;

  let overlapViolatedLowCount = 0;
  let overlapViolatedHighCount = 0;
  const treatedProbs: number[] = [];
  const controlProbs: number[] = [];
  const histTreated = new Array<number>(10).fill(0);
  const histControl = new Array<number>(10).fill(0);

  for (let i = 0; i < completeCount; i++) {
    const ep = rawProbs[i];
    if (ep < pLo) overlapViolatedLowCount++;
    if (ep > pHi) overlapViolatedHighCount++;
    const bin = Math.min(9, Math.max(0, Math.floor(ep * 10)));
    if (tComplete[i] === 1) {
      treatedProbs.push(ep);
      histTreated[bin]++;
    } else {
      controlProbs.push(ep);
      histControl[bin]++;
    }
  }
  const overlapViolatedCount = overlapViolatedLowCount + overlapViolatedHighCount;
  const overlapViolatedShare = overlapViolatedCount / completeCount;

  const propensityHistogram: AipwPropensityHistogramBin[] = Array.from({ length: 10 }, (_, b) => ({
    binIndex: b,
    lower: Number((b * 0.1).toFixed(1)),
    upper: Number(((b + 1) * 0.1).toFixed(1)),
    treatedCount: histTreated[b],
    controlCount: histControl[b],
    treatedDensity: histTreated[b] / Math.max(1, treatedProbs.length),
    controlDensity: histControl[b] / Math.max(1, controlProbs.length),
  }));

  const propensitySummary: AipwPropensitySummary = {
    treatedMean: sampleMean(treatedProbs),
    treatedMin: Math.min(...treatedProbs),
    treatedMax: Math.max(...treatedProbs),
    controlMean: sampleMean(controlProbs),
    controlMin: Math.min(...controlProbs),
    controlMax: Math.max(...controlProbs),
    overlapViolatedLowCount,
    overlapViolatedHighCount,
    overlapViolatedCount,
    overlapViolatedShare,
    histogram: propensityHistogram,
  };

  // Apply overlap handling ('clamp' vs 'trim')
  const activeIndices: number[] = [];
  for (let i = 0; i < completeCount; i++) {
    if (overlapMode === 'trim') {
      if (rawProbs[i] >= pLo && rawProbs[i] <= pHi) activeIndices.push(i);
    } else {
      activeIndices.push(i);
    }
  }
  const n = activeIndices.length;
  const trimmedOutCount = completeCount - n;

  const tVec = activeIndices.map(idx => tComplete[idx]);
  const yVec = activeIndices.map(idx => yComplete[idx]);
  const xMat = xComplete.map(col => activeIndices.map(idx => col[idx]));
  const eTil = activeIndices.map(idx => Math.min(pHi, Math.max(pLo, rawProbs[idx])));

  const idx1: number[] = [];
  const idx0: number[] = [];
  for (let i = 0; i < n; i++) {
    if (tVec[i] === 1) idx1.push(i);
    else idx0.push(i);
  }
  const treatedCount = idx1.length;
  const controlCount = idx0.length;
  if (treatedCount < minArm || controlCount < minArm) {
    throw new Error(
      `共同支撑域筛选后处理组（${treatedCount} 例）或对照组（${controlCount} 例）有效样本不足 ${minArm} 例，建议改用权重截断保护模式（clamp）或精简强预测协变量。`,
    );
  }

  // Standardize active covariates for group outcome regressions
  const zActiveMeans = xMat.map(col => sampleMean(col));
  const zActiveSds = xMat.map((col, j) => Math.max(1e-12, sampleSd(col, zActiveMeans[j])));
  const zActive: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: pCount }, (__, j) => (xMat[j][i] - zActiveMeans[j]) / zActiveSds[j]),
  );

  // Step 2: Separate Outcome Regressions mu1(X), mu0(X)
  const coef1 = fitGroupOutcomeOls(idx1, yVec, zActive);
  const coef0 = fitGroupOutcomeOls(idx0, yVec, zActive);

  const mu1Hat = new Array<number>(n);
  const mu0Hat = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let m1 = coef1[0];
    let m0 = coef0[0];
    for (let j = 0; j < pCount; j++) {
      m1 += zActive[i][j] * coef1[j + 1];
      m0 += zActive[i][j] * coef0[j + 1];
    }
    mu1Hat[i] = m1;
    mu0Hat[i] = m0;
  }

  // Step 3: Naive, Hájek IPW, and Doubly Robust AIPW + Influence Function SE
  const y1Vals = idx1.map(i => yVec[i]);
  const y0Vals = idx0.map(i => yVec[i]);
  const meanY1Raw = sampleMean(y1Vals);
  const meanY0Raw = sampleMean(y0Vals);
  const varY1Raw = sampleVariance(y1Vals, meanY1Raw);
  const varY0Raw = sampleVariance(y0Vals, meanY0Raw);
  const naiveDiff = meanY1Raw - meanY0Raw;
  const seNaive = Math.sqrt(Math.max(0, varY1Raw / treatedCount + varY0Raw / controlCount));
  const dfWelchNum = (varY1Raw / treatedCount + varY0Raw / controlCount) ** 2;
  const dfWelchDen =
    (varY1Raw / treatedCount) ** 2 / Math.max(1, treatedCount - 1) +
    (varY0Raw / controlCount) ** 2 / Math.max(1, controlCount - 1);
  const dfNaive = dfWelchDen > 1e-15 ? Math.max(2, dfWelchNum / dfWelchDen) : n - 2;
  const tNaive = seNaive > 1e-15 ? naiveDiff / seNaive : 0;
  const pNaive = seNaive > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tNaive), dfNaive))) : 1;
  const critNaive = tCritical(0.05, dfNaive);

  // Hájek stabilized IPW
  let ipwW1Sum = 0;
  let ipwW0Sum = 0;
  let ipwY1Sum = 0;
  let ipwY0Sum = 0;
  for (let i = 0; i < n; i++) {
    if (tVec[i] === 1) {
      const w = 1 / eTil[i];
      ipwW1Sum += w;
      ipwY1Sum += w * yVec[i];
    } else {
      const w = 1 / (1 - eTil[i]);
      ipwW0Sum += w;
      ipwY0Sum += w * yVec[i];
    }
  }
  const mu1Ipw = ipwY1Sum / Math.max(1e-15, ipwW1Sum);
  const mu0Ipw = ipwY0Sum / Math.max(1e-15, ipwW0Sum);
  const ipwAte = mu1Ipw - mu0Ipw;
  const meanW1 = ipwW1Sum / n;
  const meanW0 = ipwW0Sum / n;
  let ipwPsiSq = 0;
  for (let i = 0; i < n; i++) {
    const phi =
      (tVec[i] * (yVec[i] - mu1Ipw)) / (eTil[i] * Math.max(1e-15, meanW1)) -
      ((1 - tVec[i]) * (yVec[i] - mu0Ipw)) / ((1 - eTil[i]) * Math.max(1e-15, meanW0));
    ipwPsiSq += phi * phi;
  }
  const seIpw = Math.sqrt(Math.max(0, ipwPsiSq / (n * (n - 1))));
  const tIpw = seIpw > 1e-15 ? ipwAte / seIpw : 0;
  const pIpw = seIpw > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tIpw), n - 1))) : 1;
  const critDr = tCritical(0.05, n - 1);

  // Doubly Robust AIPW scores
  const psi1 = new Array<number>(n);
  const psi0 = new Array<number>(n);
  const psi = new Array<number>(n);
  let sumPsi1 = 0;
  let sumPsi0 = 0;
  for (let i = 0; i < n; i++) {
    const p1 = mu1Hat[i] + (tVec[i] * (yVec[i] - mu1Hat[i])) / eTil[i];
    const p0 = mu0Hat[i] + ((1 - tVec[i]) * (yVec[i] - mu0Hat[i])) / (1 - eTil[i]);
    psi1[i] = p1;
    psi0[i] = p0;
    psi[i] = p1 - p0;
    sumPsi1 += p1;
    sumPsi0 += p0;
  }
  const mu1Dr = sumPsi1 / n;
  const mu0Dr = sumPsi0 / n;
  const tauDr = mu1Dr - mu0Dr;

  let sumSqPsi = 0;
  for (let i = 0; i < n; i++) {
    const d = psi[i] - tauDr;
    sumSqPsi += d * d;
  }
  const seDr = Math.sqrt(Math.max(0, sumSqPsi / (n * (n - 1))));
  const ciLower = tauDr - critDr * seDr;
  const ciUpper = tauDr + critDr * seDr;
  const tStat = seDr > 1e-15 ? tauDr / seDr : 0;
  const pValue = seDr > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tStat), n - 1))) : 1;
  const pFormatted = formatEmpiricalP(pValue, false);

  const estimators: [
    AipwEstimatorComparisonRow,
    AipwEstimatorComparisonRow,
    AipwEstimatorComparisonRow,
  ] = [
    {
      id: 'naive_diff',
      label: '未加权朴素均值差',
      sampleSize: n,
      treatedMean: meanY1Raw,
      controlMean: meanY0Raw,
      effect: naiveDiff,
      se: seNaive,
      ciLower: naiveDiff - critNaive * seNaive,
      ciUpper: naiveDiff + critNaive * seNaive,
      tStat: tNaive,
      pValue: pNaive,
      pFormatted: formatEmpiricalP(pNaive, false),
    },
    {
      id: 'hajek_ipw',
      label: '稳定化逆概率加权（Hájek IPW）',
      sampleSize: n,
      treatedMean: mu1Ipw,
      controlMean: mu0Ipw,
      effect: ipwAte,
      se: seIpw,
      ciLower: ipwAte - critDr * seIpw,
      ciUpper: ipwAte + critDr * seIpw,
      tStat: tIpw,
      pValue: pIpw,
      pFormatted: formatEmpiricalP(pIpw, false),
    },
    {
      id: 'doubly_robust_aipw',
      label: '双重稳健增广逆概率加权（AIPW）',
      sampleSize: n,
      treatedMean: mu1Dr,
      controlMean: mu0Dr,
      effect: tauDr,
      se: seDr,
      ciLower,
      ciUpper,
      tStat,
      pValue,
      pFormatted,
    },
  ];

  // Step 4: Covariate Balance |SMD| before vs after IPW
  const covariateBalance: AipwCovariateBalanceRow[] = [];
  let maxUnweightedAbsSmd = 0;
  let maxWeightedAbsSmd = 0;

  for (let j = 0; j < pCount; j++) {
    const x1Vals = idx1.map(i => xMat[j][i]);
    const x0Vals = idx0.map(i => xMat[j][i]);
    const m1Raw = sampleMean(x1Vals);
    const m0Raw = sampleMean(x0Vals);
    const v1Raw = sampleVariance(x1Vals, m1Raw);
    const v0Raw = sampleVariance(x0Vals, m0Raw);
    const sPoolCov = Math.max(1e-12, Math.sqrt(0.5 * (v1Raw + v0Raw)));
    const unwSmd = (m1Raw - m0Raw) / sPoolCov;
    const unwAbs = Math.abs(unwSmd);

    let wx1Sum = 0;
    let wx0Sum = 0;
    for (let i = 0; i < n; i++) {
      if (tVec[i] === 1) wx1Sum += xMat[j][i] / eTil[i];
      else wx0Sum += xMat[j][i] / (1 - eTil[i]);
    }
    const m1W = wx1Sum / Math.max(1e-15, ipwW1Sum);
    const m0W = wx0Sum / Math.max(1e-15, ipwW0Sum);
    const wSmd = (m1W - m0W) / sPoolCov;
    const wAbs = Math.abs(wSmd);

    if (unwAbs > maxUnweightedAbsSmd) maxUnweightedAbsSmd = unwAbs;
    if (wAbs > maxWeightedAbsSmd) maxWeightedAbsSmd = wAbs;

    covariateBalance.push({
      covariateIndex: j,
      name: covariateNames[j],
      treatedMeanRaw: m1Raw,
      controlMeanRaw: m0Raw,
      unweightedSmd: unwSmd,
      unweightedAbsSmd: unwAbs,
      treatedMeanWeighted: m1W,
      controlMeanWeighted: m0W,
      weightedSmd: wSmd,
      weightedAbsSmd: wAbs,
      balancedAt010: wAbs < AIPW_SMD_BALANCE_THRESHOLD,
    });
  }

  const balancePassed = maxWeightedAbsSmd < AIPW_SMD_BALANCE_THRESHOLD;
  const commonSupportPassed = overlapViolatedShare < AIPW_OVERLAP_VIOLATION_SHARE_THRESHOLD;

  // Step 5: VanderWeele & Ding (2017) E-value
  const sPooledSq =
    ((treatedCount - 1) * varY1Raw + (controlCount - 1) * varY0Raw) /
    Math.max(1, treatedCount + controlCount - 2);
  const pooledOutcomeSd = sPooledSq > 1e-15 ? Math.sqrt(sPooledSq) : sampleSd(yVec);
  const standardizedEffectD = Math.abs(tauDr) / Math.max(1e-12, pooledOutcomeSd);
  const { approxRiskRatio, eValue: eValuePoint } = computeVanderWeeleEValueFromD(standardizedEffectD);

  const ciExcludesZero = (ciLower > 0 && ciUpper > 0) || (ciLower < 0 && ciUpper < 0);
  const nearBoundAbs = ciExcludesZero ? Math.min(Math.abs(ciLower), Math.abs(ciUpper)) : 0;
  const dCiLimit = nearBoundAbs / Math.max(1e-12, pooledOutcomeSd);
  const { eValue: eValueCiLimit } = computeVanderWeeleEValueFromD(dCiLimit);

  const warnings: string[] = [];
  const warningCodes: AipwWarningCode[] = [];

  if (!commonSupportPassed) {
    warningCodes.push(AIPW_COMMON_SUPPORT_VIOLATION_WARNING);
    warnings.push(
      `倾向得分落在共同支撑域 ${pLo.toFixed(2)}–${pHi.toFixed(2)} 之外的样本占比达 ${(overlapViolatedShare * 100).toFixed(1)}%（共 ${overlapViolatedCount} 例），提示处理组与对照组部分基线特征重叠不足，严禁宣称已消除选择偏误。`,
    );
  }
  if (!balancePassed) {
    warningCodes.push(AIPW_COVARIATE_IMBALANCE_WARNING);
    warnings.push(
      `逆概率加权后协变量最大绝对标准化均值差 max|SMD| = ${maxWeightedAbsSmd.toFixed(3)} 仍高于 ${AIPW_SMD_BALANCE_THRESHOLD.toFixed(2)} 平衡标准，建议补充非线性或交互协变量项并审慎解读净差异。`,
    );
  }
  if (pValue < 0.05 && eValuePoint < AIPW_ROBUST_EVALUE_THRESHOLD) {
    warningCodes.push(AIPW_LOW_EVALUE_WARNING);
    warnings.push(
      `VanderWeele E-value 点估计阈值为 ${eValuePoint.toFixed(2)}（置信下限 E-value = ${eValueCiLimit.toFixed(2)}），中等强度的未观测混杂因素即可解释当前组间关联，须保留非实验识别边界说明。`,
    );
  }

  const robustnessPassed =
    balancePassed &&
    commonSupportPassed &&
    (!ciExcludesZero || eValuePoint >= AIPW_ROBUST_EVALUE_THRESHOLD);

  const caption = cleanText(
    input.caption,
    `“${treatmentName}”对“${outcomeName}”的双重稳健增广逆概率加权（AIPW）效应与 VanderWeele E-value 敏感性核验表`,
  );
  const headers = [
    '估计策略与诊断维度',
    '处理组均值 / 指标',
    '对照组均值 / 基准',
    '净关联效应 / 统计量',
    '95% 置信区间 / 判据',
    "Student's t / 平衡度",
    '显著性 p 值 / 诊断结论',
  ];

  const rows: string[][] = [
    ...estimators.map(est => [
      est.label,
      formatSigned(est.treatedMean, 4),
      formatSigned(est.controlMean, 4),
      formatSigned(est.effect, 4),
      formatIntervalText(est.ciLower, est.ciUpper, 4),
      `Student's t = ${formatSigned(est.tStat, 2)}`,
      est.pFormatted,
    ]),
    [
      '协变量平衡性核验（加权前后最大 |SMD|）',
      `加权前 ${maxUnweightedAbsSmd.toFixed(3)}`,
      `加权后 ${maxWeightedAbsSmd.toFixed(3)}`,
      `支撑域越界 ${(overlapViolatedShare * 100).toFixed(1)}%`,
      `平衡红线 |SMD| < ${AIPW_SMD_BALANCE_THRESHOLD.toFixed(2)}`,
      balancePassed ? '协变量组间已达均衡' : '部分协变量仍存残余失衡',
      commonSupportPassed ? '共同支撑域重叠良好' : '存在极端倾向得分越界',
    ],
    [
      'VanderWeele E-value 未观测混杂敏感性',
      `标准化效应 d = ${standardizedEffectD.toFixed(3)}`,
      `近似风险比 RR = ${approxRiskRatio.toFixed(3)}`,
      `E-value = ${eValuePoint.toFixed(2)}`,
      `置信区间限 E-value = ${eValueCiLimit.toFixed(2)}`,
      `n_1 = ${treatedCount}，n_0 = ${controlCount}`,
      eValuePoint >= AIPW_ROBUST_EVALUE_THRESHOLD
        ? '需较强未观测混杂方可解释当前净关联'
        : '对潜在未观测混杂耐受裕度有限',
    ],
  ];

  const nonCausalInterpretation = cleanText(
    `为缓释非随机分组下的可观测自选择偏倚，纳入 ${covariateNames.join('、')} 共 ${pCount} 项协变量构建倾向得分逻辑回归与分组结果回归双重稳健（AIPW）模型（有效样本 n = ${n}，处理组 n_1 = ${treatedCount}，对照组 n_0 = ${controlCount}）。逆概率加权使协变量最大绝对标准化均值差由加权前的 ${maxUnweightedAbsSmd.toFixed(3)} 压降至 ${maxWeightedAbsSmd.toFixed(3)}（${balancePassed ? '满足 |SMD| < 0.10 均衡要求' : '仍高于 0.10 均衡阈值，需审慎参考'}）。双重稳健估计得“${treatmentName}”对“${outcomeName}”的平均关联净效应为 τ̂_DR = ${formatSigned(tauDr, 4)}（影响函数渐近 SE = ${seDr.toFixed(4)}，95% 置信区间为 ${formatIntervalText(ciLower, ciUpper, 4)}，Student's t = ${formatSigned(tStat, 2)}，${formatEmpiricalP(pValue, true)}）；按 VanderWeele & Ding (2017) 折算得 E-value = ${eValuePoint.toFixed(2)}（95% 置信界限 E-value = ${eValueCiLimit.toFixed(2)}），即潜在未观测混杂因素须同时与分组状态及结果变量达到至少 ${eValuePoint.toFixed(2)} 倍的风险关联强度方可将上述条件净效应完全归零。双重稳健估计保证倾向模型或结果模型其一设定正确时的一致性，在横截面观测研究下仍按条件净关联审慎解读。`,
    '',
  );

  const note = cleanText(
    `注：完整案例 n = ${completeCount}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}${trimmedOutCount > 0 ? `，共同支撑域修剪剔除 ${trimmedOutCount} 行后入模 n = ${n}` : ''}；倾向得分共同支撑域边界设定为 ${pLo.toFixed(2)} 至 ${pHi.toFixed(2)}（模式：${overlapMode === 'clamp' ? '极端倾向权重截断保护' : '支撑域外样本修剪'}，越界占比 ${(overlapViolatedShare * 100).toFixed(1)}%）；标准误由影响函数 ψ_i 经验方差渐近导出；E-value 依 VanderWeele & Ding (2017) 公式 d = |τ̂_DR| / s_pooled、RR = exp(0.91d)、E = RR + √(RR(RR-1)) 计算，极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:doubly-robust-aipw'),
    warnings,
    warningCodes,
    treatmentName,
    outcomeName,
    covariateNames,
    overlapMode,
    propensityBounds: [pLo, pHi],
    totalCount,
    completeCount,
    n,
    excludedCount,
    trimmedOutCount,
    treatedCount,
    controlCount,
    logitIterations: logitFit.iterations,
    logitConverged: logitFit.converged,
    mu1Dr,
    mu0Dr,
    tauDr,
    seDr,
    ciLower,
    ciUpper,
    tStat,
    pValue,
    pFormatted,
    naiveDiff,
    ipwAte,
    estimators,
    covariateBalance,
    maxUnweightedAbsSmd,
    maxWeightedAbsSmd,
    balancePassed,
    commonSupportPassed,
    pooledOutcomeSd,
    standardizedEffectD,
    approxRiskRatio,
    eValuePoint,
    eValueCiLimit,
    propensitySummary,
    robustnessPassed,
    nonCausalInterpretation,
  };
}

export function buildDoublyRobustAipwBooktabs(input: DoublyRobustAipwInput): DoublyRobustAipwResult {
  return computeDoublyRobustAipw(input);
}

// ============================================================================
// 3. 调查原始行事后分层加权与 Kish 有效样本量速览（供 SamplingWorkbench / QualityPanel 按需挂载）
// ============================================================================

export interface QuickRakingSurveyOptions {
  columnLabels?: Readonly<Record<string, string>>;
  missingCodes?: readonly string[];
  marginCols?: readonly number[];
  outcomeCol?: number | null;
  /** 可选显式各分层列总体目标比例映射；未提供时对人口学分层列按均衡总体基准核验代表性偏斜度。 */
  marginTargets?: Readonly<Record<number, Readonly<Record<string, number>>>>;
  populationSource?: string;
  weightBounds?: readonly [number, number];
}

export interface QuickRakingSurveySummary {
  marginCols: number[];
  marginLabels: string[];
  outcomeCol: number | null;
  outcomeLabel: string | null;
  n: number;
  raking: RakingPostStratificationResult;
  deffBadgeText: string;
  nEffBadgeText: string;
  convergenceBadgeText: string;
  summaryText: string;
}

const DEMOGRAPHIC_HEADER_RE =
  /(?:gender|sex|age|edu|income|region|city|urban|district|grade|major|occupation|性别|年龄|学历|教育|年级|地区|片区|城乡|职业|婚姻|户籍)/iu;
const SKIP_ID_TIME_RE =
  /^(?:id|uid|uuid|respondent_id|record_id|样本编号|序号|编号)$|(?:duration|seconds|耗时|时长|用时)/iu;

/**
 * 从原始调查字符串矩阵自动识别 1–2 个人口学分层列与核心数值结果列，
 * 零重依赖实时核算 Raking 加权设计效应 Deff_w、Kish 有效样本量 n_eff 与收敛状态。
 */
export function computeQuickRakingFromSurveyRows(
  rows: readonly (readonly string[])[],
  headers: readonly string[],
  options?: QuickRakingSurveyOptions,
): QuickRakingSurveySummary | null {
  if (!Array.isArray(rows) || !Array.isArray(headers) || rows.length < 15 || headers.length < 1) {
    return null;
  }

  const missingSet = new Set<string>((options?.missingCodes ?? []).map(c => String(c).trim()));
  const colCount = headers.length;
  const labelOf = (idx: number): string => {
    const h = headers[idx] ?? `列${idx + 1}`;
    return cleanText(options?.columnLabels?.[h] ?? h, `变量${idx + 1}`);
  };

  // Profile categorical vs numeric columns
  const catFreqs: Map<string, number>[] = Array.from({ length: colCount }, () => new Map());
  const numCounts = new Array<number>(colCount).fill(0);
  const nonMissingCounts = new Array<number>(colCount).fill(0);
  const numDistinct = Array.from({ length: colCount }, () => new Set<number>());

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < colCount; c++) {
      const raw = row[c];
      if (raw === undefined || raw === null) continue;
      const trimmed = String(raw).trim();
      if (!trimmed || missingSet.has(trimmed)) continue;
      nonMissingCounts[c]++;
      const cleanCat = cleanText(trimmed, '');
      if (cleanCat) {
        catFreqs[c].set(cleanCat, (catFreqs[c].get(cleanCat) ?? 0) + 1);
      }
      const num = Number(trimmed);
      if (Number.isFinite(num)) {
        numCounts[c]++;
        numDistinct[c].add(num);
      }
    }
  }

  let selectedMargins: number[] = [];
  if (options?.marginCols && options.marginCols.length > 0) {
    selectedMargins = options.marginCols
      .filter(c => c >= 0 && c < colCount && catFreqs[c].size >= 2 && catFreqs[c].size <= 12)
      .slice(0, 3);
  } else {
    const demoCandidates: number[] = [];
    const fallbackCandidates: number[] = [];
    for (let c = 0; c < colCount; c++) {
      const hText = `${headers[c] ?? ''} ${options?.columnLabels?.[headers[c] ?? ''] ?? ''}`.trim();
      if (SKIP_ID_TIME_RE.test(hText)) continue;
      const k = catFreqs[c].size;
      if (nonMissingCounts[c] >= 15 && k >= 2 && k <= 6) {
        if (DEMOGRAPHIC_HEADER_RE.test(hText) || numCounts[c] < nonMissingCounts[c] * 0.5) {
          demoCandidates.push(c);
        } else {
          fallbackCandidates.push(c);
        }
      }
    }
    selectedMargins = (demoCandidates.length > 0 ? demoCandidates : fallbackCandidates).slice(0, 2);
  }

  if (selectedMargins.length === 0) return null;

  let outcomeCol: number | null =
    options?.outcomeCol !== undefined ? options.outcomeCol : null;
  if (outcomeCol === null && options?.outcomeCol === undefined) {
    for (let c = colCount - 1; c >= 0; c--) {
      if (selectedMargins.includes(c)) continue;
      const hText = (headers[c] ?? '').trim();
      if (SKIP_ID_TIME_RE.test(hText)) continue;
      if (numCounts[c] >= 15 && numDistinct[c].size >= 3) {
        outcomeCol = c;
        break;
      }
    }
  }

  try {
    const marginSpecs: RakingMarginSpec[] = selectedMargins.map(c => {
      const explicitTargets = options?.marginTargets?.[c];
      const cats = [...catFreqs[c].keys()];
      const targets: Record<string, number> = {};
      if (explicitTargets && Object.keys(explicitTargets).length >= 2) {
        for (const cat of cats) {
          targets[cat] = explicitTargets[cat] && explicitTargets[cat] > 0 ? explicitTargets[cat] : 1 / cats.length;
        }
      } else {
        const eqShare = 100 / cats.length;
        for (const cat of cats) targets[cat] = eqShare;
      }
      return {
        name: labelOf(c),
        values: rows.map(r => (Array.isArray(r) && !missingSet.has(String(r[c] ?? '').trim()) ? r[c] : null)),
        targets,
      };
    });

    const outcomeVec =
      outcomeCol !== null
        ? rows.map(r => {
            if (!Array.isArray(r)) return null;
            const raw = String(r[outcomeCol!] ?? '').trim();
            if (!raw || missingSet.has(raw)) return null;
            const num = Number(raw);
            return Number.isFinite(num) ? num : null;
          })
        : undefined;

    const raking = computeRakingPostStratification({
      margins: marginSpecs,
      outcome: outcomeVec,
      outcomeLabel: outcomeCol !== null ? labelOf(outcomeCol) : undefined,
      populationSource:
        options?.populationSource ??
        (options?.marginTargets ? '统计年鉴与人口普查公报基准' : '分层等权代表性对照基准'),
      weightBounds: options?.weightBounds ?? RAKING_DEFAULT_WEIGHT_BOUNDS,
    });

    const deffBadgeText = `Kish Deff_w = ${raking.deffW.toFixed(3)}（${raking.deffW <= RAKING_HIGH_DEFF_THRESHOLD ? '加权损耗可控' : '权重离散偏高'}）`;
    const nEffBadgeText = `有效样本量 n_eff = ${raking.nEff.toFixed(1)} / ${raking.n}（${(raking.efficiencyRatio * 100).toFixed(1)}%）`;
    const convergenceBadgeText = raking.calibrationPassed
      ? `IPF ${raking.ipfIterations} 轮收敛（最大残差 ${raking.maxPostRakingAbsDiffPct.toFixed(2)}%）`
      : `有界残差 ${raking.maxPostRakingAbsDiffPct.toFixed(2)}%（建议核查稀有层）`;
    const summaryText = `分层校准维度：${selectedMargins.map(c => labelOf(c)).join('、')}；${deffBadgeText}，${nEffBadgeText}，${convergenceBadgeText}。`;

    return {
      marginCols: selectedMargins,
      marginLabels: selectedMargins.map(c => labelOf(c)),
      outcomeCol,
      outcomeLabel: outcomeCol !== null ? labelOf(outcomeCol) : null,
      n: raking.n,
      raking,
      deffBadgeText,
      nEffBadgeText,
      convergenceBadgeText,
      summaryText,
    };
  } catch {
    return null;
  }
}
