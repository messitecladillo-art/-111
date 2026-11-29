/**
 * 全国总决赛冲冠四大特种实证模型三线表与诊断编织引擎（Grand-Finals Champion Specialty Models Weaver）
 *
 * 零首屏体积冲击（仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学与排版叶子），完整实现：
 * 1. M09 KANO 需求定级（analyzeKanoDemandPairs + buildKanoDemandBooktabs）：
 *    标准 5×5 正反双向交叉矩阵判别 M/O/A/I/R/Q，计算 Better = (A+O)/(A+O+M+I) 与 Worse = -(O+M)/(A+O+M+I)，
 *    当 Q + R >= 15.0% 时自动触发 KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE 质控预警；
 * 2. M14 模糊集定性比较分析 fsQCA（calibrateFuzzySetDirect + analyzeFsqcaConfigurations + buildFsqcaBooktabs）：
 *    0.95/0.50/0.05 直接校准法（对精确等于交叉点 0.50 的隶属度按 Ragin/Fiss 规范自动作 +0.001 即 0.501 防丢样微调），
 *    单条件必要性检验（一致性 >= 0.90 触发 FSQCA_NECESSARY_CONDITION_DETECTED），
 *    真值表充分性双重筛选（频数阈值 + 原始一致性 >= 0.80 + PRI >= 0.70）与布尔最小化核心/边缘条件识别，
 *    输出标准符号三线表（● 核心存在 / • 边缘存在 / ⊗ 核心缺失 / ⊙ 边缘缺失 / — 无关）及覆盖度与一致性指标；
 * 3. M10 选择实验/联合分析支付意愿（analyzeConjointUtilitiesAndWtp + buildConjointWtpBooktabs）：
 *    部分价值效用（Part-Worth Utilities）、属性相对重要性（严格归一合计 100.0%）、边际支付意愿 WTP = -β_attr / β_price，
 *    β_price >= 0 触发 CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY，缺“均不选择”退出基线触发 CONJOINT_MISSING_OPTOUT_BASELINE；
 * 4. M15 观测数据倾向得分匹配 PSM（analyzePsmObservationalBalance + buildPsmBalanceBooktabs）：
 *    Logit 倾向得分迭代加权最小二乘估计、0.2 × SD 卡尺近邻匹配、匹配前后协变量标准化均值差 |SMD| < 0.10 平衡核验、
 *    共同支撑域比例核算，以及遵循横截面克制文法的“匹配后平均净差异 ATT”与未观测混杂边界说明。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { tTwoSided, Z975 } from './inference.ts';

// ============================================================================
// 跨栈共享常量与预警码（与后端 statistical_isa.py 1:1 对称对齐）
// ============================================================================

export const KANO_QR_THRESHOLD_PCT = 15.0;
export const KANO_QR_WARNING_CODE = 'KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE' as const;

export const FSQCA_CROSSOVER_EPSILON = 0.001;
export const FSQCA_NECESSITY_THRESHOLD = 0.90;
export const FSQCA_DEFAULT_CONSISTENCY_CUTOFF = 0.80;
export const FSQCA_DEFAULT_PRI_CUTOFF = 0.70;
export const FSQCA_NECESSITY_WARNING_CODE = 'FSQCA_NECESSARY_CONDITION_DETECTED' as const;

export const FSQCA_SYMBOLS = {
  corePresent: '●',
  peripheralPresent: '•',
  coreAbsent: '⊗',
  peripheralAbsent: '⊙',
  dontCare: '—',
} as const;

export type FsqcaConditionRole = keyof typeof FSQCA_SYMBOLS;

export const CONJOINT_POSITIVE_PRICE_WARNING_CODE = 'CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY' as const;
export const CONJOINT_MISSING_OPTOUT_WARNING_CODE = 'CONJOINT_MISSING_OPTOUT_BASELINE' as const;
export const CONJOINT_CARD_FATIGUE_WARNING_CODE = 'CONJOINT_CARD_FATIGUE_RISK' as const;

export const PSM_SMD_BALANCE_THRESHOLD = 0.10;
export const PSM_DEFAULT_CALIPER_MULTIPLIER = 0.2;
export const PSM_IMBALANCE_WARNING_CODE = 'PSM_COVARIATE_IMBALANCE_DETECTED' as const;
export const PSM_LOW_SUPPORT_WARNING_CODE = 'PSM_LOW_COMMON_SUPPORT_RATE' as const;

function cleanText(raw: string, fallback: string): string {
  const s = (raw ?? '')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\|/gu, '｜')
    .replace(/\r?\n/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return s || fallback;
}

function cleanProseNote(raw: string): string {
  return (raw ?? '')
    .replace(/[\u3010\u3011]/gu, '（')
    .replace(/（([^（）]*?)（/gu, '（$1）')
    .replace(/[\u300c\u300d]/gu, '“')
    .replace(/[\u300e\u300f]/gu, '‘')
    .replace(/\*\*/gu, '')
    .replace(/\bp\s*=\s*0(?:\.0+)?(?![0-9.])/giu, 'p < 0.0001')
    .replace(/\s+/gu, ' ')
    .trim();
}

// ============================================================================
// Specialty Model 1 (M09): KANO 5×5 正反配对需求定级与 Better-Worse 敏感度编织器
// ============================================================================

export type KanoCategoryCode = 'M' | 'O' | 'A' | 'I' | 'R' | 'Q';
export type KanoScaleLevel = 1 | 2 | 3 | 4 | 5;

export const KANO_CATEGORY_NAMES: Readonly<Record<KanoCategoryCode, string>> = {
  M: '必备型需求（M）',
  O: '期望型需求（O）',
  A: '魅力型需求（A）',
  I: '无差异型需求（I）',
  R: '反向型需求（R）',
  Q: '可疑结果（Q）',
};

const KANO_PRIORITY_ORDER: readonly KanoCategoryCode[] = ['M', 'O', 'A', 'I', 'R', 'Q'];

/**
 * 标准 5×5 KANO 评价矩阵：行 = 正向具备题（1..5），列 = 反向不具备题（1..5）。
 * 1 = 我很喜欢/满意，2 = 理应如此，3 = 无所谓，4 = 勉强接受/可以忍受，5 = 我很不喜欢/不满意。
 */
export const KANO_5X5_MATRIX: readonly (readonly [
  KanoCategoryCode,
  KanoCategoryCode,
  KanoCategoryCode,
  KanoCategoryCode,
  KanoCategoryCode,
])[] = [
  ['Q', 'A', 'A', 'A', 'O'],
  ['R', 'I', 'I', 'I', 'M'],
  ['R', 'I', 'I', 'I', 'M'],
  ['R', 'I', 'I', 'I', 'M'],
  ['R', 'R', 'R', 'R', 'Q'],
] as const;

const KANO_TEXT_PATTERNS: readonly [RegExp, KanoScaleLevel][] = [
  [/^(?:我很喜欢|非常喜欢|很喜欢|喜欢|非常满意|很满意|满意)$/u, 1],
  [/^(?:理应如此|应当如此|理所当然|应该如此|本该如此|必须如此)$/u, 2],
  [/^(?:无所谓|中立|一般|说不清|没感觉|无感)$/u, 3],
  [/^(?:可以忍受|勉强接受|能忍受|尚可忍受|可忍受|勉强可以|还能接受)$/u, 4],
  [/^(?:我很不喜欢|非常不喜欢|很不喜欢|不喜欢|非常不满意|很不满意|不满意|无法接受)$/u, 5],
];

export type KanoDemandPairItemInput =
  | {
      name: string;
      /** 正向题（具备该功能时的感受：1..5 或五档标准中文语义） */
      functional: readonly (number | string)[];
      /** 反向题（不具备该功能时的感受：1..5 或五档标准中文语义） */
      dysfunctional: readonly (number | string)[];
      /** 数值编码极性：默认 1=喜欢..5=不喜欢（与 lib/kano.ts 对齐），亦支持 5=喜欢..1=不喜欢 */
      scalePolarity?: '1_like_to_5_dislike' | '5_like_to_1_dislike';
    }
  | {
      name: string;
      /** 已汇总的 6 类频数（M/O/A/I/R/Q） */
      counts: Readonly<Record<KanoCategoryCode, number>>;
    };

export interface KanoDemandAnalysisInput {
  items: readonly KanoDemandPairItemInput[];
  qrWarningThresholdPct?: number;
}

export interface KanoAttributeSummary {
  name: string;
  validN: number;
  counts: Record<KanoCategoryCode, number>;
  sharesPct: Record<KanoCategoryCode, number>;
  dominantCategory: KanoCategoryCode;
  dominantLabel: string;
  better: number;
  worse: number;
  qrCount: number;
  qrRatePct: number;
  exceedsQrThreshold: boolean;
  quadrantLabel: string;
}

export interface KanoDemandAnalysisResult {
  items: KanoAttributeSummary[];
  meanBetter: number;
  meanAbsWorse: number;
  qrWarningThresholdPct: number;
  flaggedAttributes: string[];
  warnings: string[];
  warningCodes: string[];
}

function parseSingleKanoResponse(
  raw: number | string,
  polarity: '1_like_to_5_dislike' | '5_like_to_1_dislike',
): KanoScaleLevel | null {
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 1 || raw > 5) return null;
    return (polarity === '5_like_to_1_dislike' ? 6 - raw : raw) as KanoScaleLevel;
  }
  const trimmed = String(raw ?? '').normalize('NFKC').trim();
  if (!trimmed) return null;
  if (/^[1-5]$/u.test(trimmed)) {
    const num = Number(trimmed);
    return (polarity === '5_like_to_1_dislike' ? 6 - num : num) as KanoScaleLevel;
  }
  const strippedPrefix = trimmed.replace(/^[1-5]\s*[.．、:：)\]]\s*/u, '');
  for (const [pattern, canonicalLevel] of KANO_TEXT_PATTERNS) {
    if (pattern.test(strippedPrefix)) return canonicalLevel;
  }
  return null;
}

export function classifyKano5x5Cell(functionalLevel: number, dysfunctionalLevel: number): KanoCategoryCode {
  if (
    !Number.isInteger(functionalLevel) ||
    !Number.isInteger(dysfunctionalLevel) ||
    functionalLevel < 1 ||
    functionalLevel > 5 ||
    dysfunctionalLevel < 1 ||
    dysfunctionalLevel > 5
  ) {
    throw new Error('KANO 正反向配对档位须为 1 至 5 之间的整数。');
  }
  return KANO_5X5_MATRIX[functionalLevel - 1][dysfunctionalLevel - 1];
}

export function analyzeKanoDemandPairs(input: KanoDemandAnalysisInput): KanoDemandAnalysisResult {
  if (!input || !Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('请至少提供一项 KANO 正反向配对功能或服务属性。');
  }
  const qrThreshold = input.qrWarningThresholdPct ?? KANO_QR_THRESHOLD_PCT;
  if (typeof qrThreshold !== 'number' || !Number.isFinite(qrThreshold) || qrThreshold <= 0 || qrThreshold >= 100) {
    throw new Error('KANO 可疑与反向结果质控阈值须为 0 至 100 之间的有效百分比。');
  }

  const prelim = input.items.map(item => {
    const name = cleanText(item.name, '');
    if (!name) {
      throw new Error('KANO 属性名称不能为空。');
    }

    const counts: Record<KanoCategoryCode, number> = { M: 0, O: 0, A: 0, I: 0, R: 0, Q: 0 };
    if ('counts' in item && item.counts) {
      for (const code of KANO_PRIORITY_ORDER) {
        const val = item.counts[code];
        if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || !Number.isInteger(val)) {
          throw new Error(`属性“${name}”的 ${code} 类频数须为非负整数。`);
        }
        counts[code] = val;
      }
    } else if ('functional' in item && 'dysfunctional' in item) {
      if (
        !Array.isArray(item.functional) ||
        !Array.isArray(item.dysfunctional) ||
        item.functional.length !== item.dysfunctional.length
      ) {
        throw new Error(`属性“${name}”的正向具备题与反向不具备题作答序列长度不一致。`);
      }
      const polarity = item.scalePolarity ?? '1_like_to_5_dislike';
      for (let i = 0; i < item.functional.length; i++) {
        const fLv = parseSingleKanoResponse(item.functional[i], polarity);
        const dLv = parseSingleKanoResponse(item.dysfunctional[i], polarity);
        if (fLv === null || dLv === null) continue;
        const cat = KANO_5X5_MATRIX[fLv - 1][dLv - 1];
        counts[cat]++;
      }
    } else {
      throw new Error(`属性“${name}”缺少有效的正反向配对数据或分类频数。`);
    }

    const validN = counts.M + counts.O + counts.A + counts.I + counts.R + counts.Q;
    if (validN < 10) {
      throw new Error(`属性“${name}”的有效正反向配对样本量不足 10 份，无法稳健执行 KANO 需求定级。`);
    }

    const sharesPct: Record<KanoCategoryCode, number> = {
      M: (counts.M / validN) * 100,
      O: (counts.O / validN) * 100,
      A: (counts.A / validN) * 100,
      I: (counts.I / validN) * 100,
      R: (counts.R / validN) * 100,
      Q: (counts.Q / validN) * 100,
    };

    let dominantCategory: KanoCategoryCode = 'M';
    let bestCount = -1;
    for (const code of KANO_PRIORITY_ORDER) {
      if (counts[code] > bestCount) {
        bestCount = counts[code];
        dominantCategory = code;
      }
    }

    const effDenom = counts.A + counts.O + counts.M + counts.I;
    const better = effDenom > 0 ? (counts.A + counts.O) / effDenom : 0;
    const worse = effDenom > 0 ? -(counts.O + counts.M) / effDenom : 0;
    const qrCount = counts.Q + counts.R;
    const qrRatePct = (qrCount / validN) * 100;
    const exceedsQrThreshold = qrRatePct >= qrThreshold - 1e-9;

    return {
      name,
      validN,
      counts,
      sharesPct,
      dominantCategory,
      dominantLabel: KANO_CATEGORY_NAMES[dominantCategory],
      better,
      worse,
      qrCount,
      qrRatePct,
      exceedsQrThreshold,
    };
  });

  const meanBetter = prelim.reduce((acc, x) => acc + x.better, 0) / prelim.length;
  const meanAbsWorse = prelim.reduce((acc, x) => acc + Math.abs(x.worse), 0) / prelim.length;

  const flaggedAttributes: string[] = [];
  const warnings: string[] = [];
  const warningCodes: string[] = [];

  const items: KanoAttributeSummary[] = prelim.map(item => {
    if (item.exceedsQrThreshold) {
      flaggedAttributes.push(item.name);
    }
    const highBetter = item.better >= meanBetter;
    const highWorse = Math.abs(item.worse) >= meanAbsWorse;
    const quadrantLabel =
      highBetter && highWorse
        ? '关键期望象限（高满意增益·高不满敏感）'
        : !highBetter && highWorse
          ? '必备底线象限（低满意增益·高不满敏感）'
          : highBetter && !highWorse
            ? '魅力增值象限（高满意增益·低不满敏感）'
            : '无差异次要象限（双低敏感）';
    return {
      ...item,
      quadrantLabel,
    };
  });

  if (flaggedAttributes.length > 0) {
    warningCodes.push(KANO_QR_WARNING_CODE);
    const detail = items
      .filter(it => it.exceedsQrThreshold)
      .map(it => `“${it.name}”（R+Q 合计 ${it.qrRatePct.toFixed(1)}%）`)
      .join('、');
    warnings.push(
      `检出属性${detail}的反向需求与可疑答卷合计占比达到或超过 ${qrThreshold.toFixed(1)}% 警戒阈值（预警码 ${KANO_QR_WARNING_CODE}），请核查正反向题干措辞对称性并剔除直线惯性无效答卷。`,
    );
  }

  return {
    items,
    meanBetter,
    meanAbsWorse,
    qrWarningThresholdPct: qrThreshold,
    flaggedAttributes,
    warnings,
    warningCodes,
  };
}

export interface KanoDemandBooktabsInput extends KanoDemandAnalysisInput {
  caption?: string;
  tableLabel?: string;
}

export interface KanoDemandBooktabsResult extends EmpiricalBooktabsExhibit {
  analysis: KanoDemandAnalysisResult;
}

export function buildKanoDemandBooktabs(input: KanoDemandBooktabsInput): KanoDemandBooktabsResult {
  const analysis = analyzeKanoDemandPairs(input);
  const caption = cleanText(
    input.caption ?? '基于 5×5 正反双向配对矩阵的 KANO 需求归类与 Better–Worse 敏感度分析三线表',
    'KANO 需求归类与 Better–Worse 敏感度分析三线表',
  );

  const headers = [
    '功能/服务属性',
    '有效配对 n',
    'M（%）',
    'O（%）',
    'A（%）',
    'I（%）',
    'R+Q（%）',
    'KANO 归类',
    'Better 系数',
    'Worse 系数',
  ];

  const rows: string[][] = analysis.items.map(it => [
    it.name,
    String(it.validN),
    it.sharesPct.M.toFixed(1),
    it.sharesPct.O.toFixed(1),
    it.sharesPct.A.toFixed(1),
    it.sharesPct.I.toFixed(1),
    it.qrRatePct.toFixed(1),
    it.dominantLabel,
    it.better.toFixed(3),
    it.worse.toFixed(3),
  ]);

  const qrClause = analysis.flaggedAttributes.length > 0
    ? `；其中${analysis.flaggedAttributes.map(a => `“${a}”`).join('、')}的 R+Q 占比达到或超过 ${analysis.qrWarningThresholdPct.toFixed(1)}% 质控警戒线（${KANO_QR_WARNING_CODE}），解读时须结合题干措辞审慎复核`
    : `；全部属性的反向与可疑结果合计占比（R+Q）均控制在 ${analysis.qrWarningThresholdPct.toFixed(1)}% 质控阈值以内`;

  const note = cleanProseNote(
    `注：依据标准 5×5 正反双向配对评价矩阵归类 M（必备型）、O（期望型）、A（魅力型）、I（无差异型）、R（反向型）与 Q（可疑结果），严禁以单向李克特量表均值替代双向配对判别。满意敏感度系数 Better = (A+O)/(A+O+M+I)（均值分界 ${analysis.meanBetter.toFixed(3)}），不满敏感度系数 Worse = -(O+M)/(A+O+M+I)（绝对值均值分界 ${analysis.meanAbsWorse.toFixed(3)}）${qrClause}。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings: analysis.warnings,
    warningCodes: analysis.warningCodes,
    analysis,
  };
}

// ============================================================================
// Specialty Model 2 (M14): fsQCA 模糊集定性比较分析（0.95/0.501/0.05 校准 + 组态符号三线表）
// ============================================================================

export interface FsqcaDirectAnchors {
  /** 完全隶属锚点（默认 95% 分位数） */
  fullMembership: number;
  /** 最大模糊交叉点（默认 50% 分位数；校准后精确等于 0.50 的个案自动微调为 0.501） */
  crossover: number;
  /** 完全不隶属锚点（默认 5% 分位数） */
  fullNonMembership: number;
}

export interface FsqcaCalibrationResult {
  memberships: number[];
  anchors: FsqcaDirectAnchors;
  adjustedCrossoverCount: number;
}

function sampleQuantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/**
 * Ragin (2008) 0.95/0.50/0.05 直接校准法，并执行 Ragin/Fiss 交叉点 0.50 -> 0.501 防丢样微调。
 */
export function calibrateFuzzySetDirect(
  values: readonly number[],
  anchors?: Partial<FsqcaDirectAnchors>,
  options?: { crossoverEpsilon?: number },
): FsqcaCalibrationResult {
  if (!Array.isArray(values) || values.length < 5) {
    throw new Error('fsQCA 直接校准要求观测变量序列至少包含 5 个有效样本。');
  }
  for (const v of values) {
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      throw new Error('fsQCA 待校准变量中包含缺失值或非有限数值，请先完成数据清洗。');
    }
  }

  const resolvedAnchors: FsqcaDirectAnchors = {
    fullMembership: anchors?.fullMembership ?? sampleQuantile(values, 0.95),
    crossover: anchors?.crossover ?? sampleQuantile(values, 0.50),
    fullNonMembership: anchors?.fullNonMembership ?? sampleQuantile(values, 0.05),
  };

  if (
    !Number.isFinite(resolvedAnchors.fullMembership) ||
    !Number.isFinite(resolvedAnchors.crossover) ||
    !Number.isFinite(resolvedAnchors.fullNonMembership) ||
    !(resolvedAnchors.fullMembership > resolvedAnchors.crossover && resolvedAnchors.crossover > resolvedAnchors.fullNonMembership)
  ) {
    throw new Error('fsQCA 直接校准三锚点须严格满足“完全隶属阈值 > 交叉点阈值 > 完全不隶属阈值”。');
  }

  const eps = options?.crossoverEpsilon ?? FSQCA_CROSSOVER_EPSILON;
  if (!(eps > 0 && eps < 0.05)) {
    throw new Error('fsQCA 交叉点防丢样微调量须位于 (0, 0.05) 区间内（标准值为 0.001）。');
  }

  const logOdds95 = Math.log(0.95 / 0.05); // ln(19) ≈ 2.94443898
  const upperScale = logOdds95 / (resolvedAnchors.fullMembership - resolvedAnchors.crossover);
  const lowerScale = logOdds95 / (resolvedAnchors.crossover - resolvedAnchors.fullNonMembership);

  let adjustedCrossoverCount = 0;
  const memberships = values.map(v => {
    const dev = v - resolvedAnchors.crossover;
    const logOdds = dev >= 0 ? dev * upperScale : dev * lowerScale;
    let mu = Math.exp(logOdds) / (1 + Math.exp(logOdds));
    if (Math.abs(mu - 0.5) < 1e-9) {
      mu = 0.5 + eps;
      adjustedCrossoverCount++;
    }
    return Math.min(1, Math.max(0, mu));
  });

  return {
    memberships,
    anchors: resolvedAnchors,
    adjustedCrossoverCount,
  };
}

export interface FsqcaConditionInput {
  name: string;
  values: readonly number[];
  /** 若为 true，表示 values 已为 [0, 1] 模糊集隶属度（仍自动执行 0.50 -> 0.501 防丢样核查） */
  alreadyCalibrated?: boolean;
  anchors?: Partial<FsqcaDirectAnchors>;
}

export interface FsqcaNecessityRow {
  conditionExpr: string;
  conditionName: string;
  negated: boolean;
  consistency: number;
  coverage: number;
  isNecessary: boolean;
}

export interface FsqcaTruthTableRow {
  cornerKey: string;
  bits: (0 | 1)[];
  frequency: number;
  rawConsistency: number;
  pri: number;
  included: boolean;
}

export interface FsqcaConfigurationPath {
  pathId: string;
  roles: Record<string, FsqcaConditionRole>;
  symbols: Record<string, string>;
  consistency: number;
  rawCoverage: number;
  uniqueCoverage: number;
}

export interface FsqcaAnalysisInput {
  outcomeName?: string;
  outcomeValues: readonly number[];
  outcomeAlreadyCalibrated?: boolean;
  outcomeAnchors?: Partial<FsqcaDirectAnchors>;
  conditions: readonly FsqcaConditionInput[];
  frequencyCutoff?: number;
  consistencyCutoff?: number;
  priCutoff?: number;
  necessityThreshold?: number;
}

export interface FsqcaAnalysisResult {
  n: number;
  outcomeName: string;
  conditionNames: string[];
  frequencyCutoff: number;
  consistencyCutoff: number;
  priCutoff: number;
  necessityThreshold: number;
  totalCrossoverAdjusted: number;
  necessityTable: FsqcaNecessityRow[];
  necessaryConditions: string[];
  truthTable: FsqcaTruthTableRow[];
  configurations: FsqcaConfigurationPath[];
  solutionConsistency: number;
  solutionCoverage: number;
  warnings: string[];
  warningCodes: string[];
}

type ImplicantMask = (0 | 1 | -1)[]; // 1 = present, 0 = absent, -1 = don't care

function implicantKey(mask: ImplicantMask): string {
  return mask.map(v => (v === 1 ? '1' : v === 0 ? '0' : 'X')).join('');
}

function implicantCoversCorner(mask: ImplicantMask, bits: readonly (0 | 1)[]): boolean {
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] !== -1 && mask[i] !== bits[i]) return false;
  }
  return true;
}

function implicantIsSupersetOf(general: ImplicantMask, specific: ImplicantMask): boolean {
  for (let i = 0; i < general.length; i++) {
    if (general[i] !== -1 && general[i] !== specific[i]) return false;
  }
  return true;
}

/** Quine–McCluskey 素蕴涵项归并与最小覆盖集提取（确定性排序，零随机性） */
function minimizeBooleanTruthTable(
  positiveCorners: readonly (readonly (0 | 1)[])[],
  allowDontCareCorners: readonly (readonly (0 | 1)[])[] = [],
): ImplicantMask[] {
  if (positiveCorners.length === 0) return [];
  const allAllowed = [...positiveCorners, ...allowDontCareCorners];
  let currentLevel: ImplicantMask[] = allAllowed.map(bits => [...bits]);
  const primeMap = new Map<string, ImplicantMask>();

  while (currentLevel.length > 0) {
    const usedKeys = new Set<string>();
    const nextMap = new Map<string, ImplicantMask>();

    for (let i = 0; i < currentLevel.length; i++) {
      for (let j = i + 1; j < currentLevel.length; j++) {
        const a = currentLevel[i];
        const b = currentLevel[j];
        let diffIdx = -1;
        let diffCount = 0;
        for (let pos = 0; pos < a.length; pos++) {
          if (a[pos] !== b[pos]) {
            if (a[pos] === -1 || b[pos] === -1) {
              diffCount = 99;
              break;
            }
            diffIdx = pos;
            diffCount++;
            if (diffCount > 1) break;
          }
        }
        if (diffCount === 1 && diffIdx >= 0) {
          usedKeys.add(implicantKey(a));
          usedKeys.add(implicantKey(b));
          const merged: ImplicantMask = [...a];
          merged[diffIdx] = -1;
          nextMap.set(implicantKey(merged), merged);
        }
      }
    }

    for (const item of currentLevel) {
      const key = implicantKey(item);
      if (!usedKeys.has(key)) {
        primeMap.set(key, item);
      }
    }
    currentLevel = [...nextMap.values()];
  }

  // Keep only prime implicants that cover at least one observed positive corner
  const primes = [...primeMap.values()].filter(mask =>
    positiveCorners.some(corner => implicantCoversCorner(mask, corner)),
  );

  // Essential prime implicant + greedy deterministic minimum cover over positiveCorners
  const uncovered = new Set<number>(positiveCorners.map((_, idx) => idx));
  const selected: ImplicantMask[] = [];
  const selectedKeys = new Set<string>();

  // Step 1: essential prime implicants
  for (let cIdx = 0; cIdx < positiveCorners.length; cIdx++) {
    const covering = primes.filter(p => implicantCoversCorner(p, positiveCorners[cIdx]));
    if (covering.length === 1) {
      const key = implicantKey(covering[0]);
      if (!selectedKeys.has(key)) {
        selectedKeys.add(key);
        selected.push(covering[0]);
      }
    }
  }
  for (const p of selected) {
    for (const cIdx of [...uncovered]) {
      if (implicantCoversCorner(p, positiveCorners[cIdx])) uncovered.delete(cIdx);
    }
  }

  // Step 2: cover remaining positive corners preferring fewer fixed literals & more covered corners
  while (uncovered.size > 0) {
    let bestPrime: ImplicantMask | null = null;
    let bestCoveredCount = -1;
    let bestFixedLiterals = Infinity;

    for (const p of primes) {
      const key = implicantKey(p);
      if (selectedKeys.has(key)) continue;
      let covCount = 0;
      for (const cIdx of uncovered) {
        if (implicantCoversCorner(p, positiveCorners[cIdx])) covCount++;
      }
      if (covCount === 0) continue;
      const fixedLits = p.filter(v => v !== -1).length;
      if (
        covCount > bestCoveredCount ||
        (covCount === bestCoveredCount && fixedLits < bestFixedLiterals)
      ) {
        bestPrime = p;
        bestCoveredCount = covCount;
        bestFixedLiterals = fixedLits;
      }
    }
    if (!bestPrime) break;
    selectedKeys.add(implicantKey(bestPrime));
    selected.push(bestPrime);
    for (const cIdx of [...uncovered]) {
      if (implicantCoversCorner(bestPrime, positiveCorners[cIdx])) uncovered.delete(cIdx);
    }
  }

  return selected;
}

function normalizeAlreadyCalibratedVector(values: readonly number[], label: string): {
  memberships: number[];
  adjustedCount: number;
} {
  let adjustedCount = 0;
  const memberships = values.map(v => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      throw new Error(`已校准模糊集“${label}”的隶属度取值须严格位于 [0, 1] 区间内。`);
    }
    if (Math.abs(v - 0.5) < 1e-9) {
      adjustedCount++;
      return 0.5 + FSQCA_CROSSOVER_EPSILON;
    }
    return v;
  });
  return { memberships, adjustedCount };
}

export function analyzeFsqcaConfigurations(input: FsqcaAnalysisInput): FsqcaAnalysisResult {
  if (!input || !Array.isArray(input.outcomeValues) || input.outcomeValues.length < 10) {
    throw new Error('fsQCA 组态分析要求有效样本量不少于 10 个案例。');
  }
  if (!Array.isArray(input.conditions) || input.conditions.length < 2 || input.conditions.length > 8) {
    throw new Error('fsQCA 前因条件数量须位于 2 至 8 个之间（兼顾组态多样性与有限多样性约束）。');
  }

  const n = input.outcomeValues.length;
  const outcomeName = cleanText(input.outcomeName ?? '高水平目标结果', '高水平目标结果');
  const freqCutoff = input.frequencyCutoff ?? (n >= 150 ? 2 : 1);
  const consCutoff = input.consistencyCutoff ?? FSQCA_DEFAULT_CONSISTENCY_CUTOFF;
  const priCutoff = input.priCutoff ?? FSQCA_DEFAULT_PRI_CUTOFF;
  const necThreshold = input.necessityThreshold ?? FSQCA_NECESSITY_THRESHOLD;

  if (!Number.isInteger(freqCutoff) || freqCutoff < 1) {
    throw new Error('fsQCA 真值表频数阈值须为正整数。');
  }
  if (!(consCutoff >= 0.75 && consCutoff <= 1) || !(priCutoff >= 0.50 && priCutoff <= 1)) {
    throw new Error('fsQCA 充分性原始一致性阈值须不低于 0.75（推荐 0.80），PRI 一致性阈值须不低于 0.50（推荐 0.70）。');
  }

  let totalCrossoverAdjusted = 0;
  const yCal = input.outcomeAlreadyCalibrated
    ? normalizeAlreadyCalibratedVector(input.outcomeValues, outcomeName)
    : (() => {
        const res = calibrateFuzzySetDirect(input.outcomeValues, input.outcomeAnchors);
        return { memberships: res.memberships, adjustedCount: res.adjustedCrossoverCount };
      })();
  totalCrossoverAdjusted += yCal.adjustedCount;
  const yVec = yCal.memberships;
  const sumY = yVec.reduce((a, b) => a + b, 0);
  if (!(sumY > 1e-9)) {
    throw new Error('fsQCA 结果集合隶属度总和为零，无法计算集合一致性与覆盖度。');
  }

  const seenNames = new Set<string>();
  const condNames: string[] = [];
  const condMatrix: number[][] = [];

  for (const cond of input.conditions) {
    const name = cleanText(cond.name, '');
    if (!name || seenNames.has(name)) {
      throw new Error('fsQCA 前因条件名称不能为空且不能重复。');
    }
    if (!Array.isArray(cond.values) || cond.values.length !== n) {
      throw new Error(`前因条件“${name}”的观测长度须与结果变量样本量 n 一致。`);
    }
    seenNames.add(name);
    condNames.push(name);

    if (cond.alreadyCalibrated) {
      const cNorm = normalizeAlreadyCalibratedVector(cond.values, name);
      totalCrossoverAdjusted += cNorm.adjustedCount;
      condMatrix.push(cNorm.memberships);
    } else {
      const cCal = calibrateFuzzySetDirect(cond.values, cond.anchors);
      totalCrossoverAdjusted += cCal.adjustedCrossoverCount;
      condMatrix.push(cCal.memberships);
    }
  }

  // 1. Single-condition necessity test (X_j and ~X_j)
  const necessityTable: FsqcaNecessityRow[] = [];
  const necessaryConditions: string[] = [];
  for (let j = 0; j < condNames.length; j++) {
    for (const negated of [false, true]) {
      const expr = negated ? `~${condNames[j]}` : condNames[j];
      let sumMin = 0;
      let sumCond = 0;
      for (let i = 0; i < n; i++) {
        const cVal = negated ? 1 - condMatrix[j][i] : condMatrix[j][i];
        sumCond += cVal;
        sumMin += Math.min(cVal, yVec[i]);
      }
      const consistency = sumMin / sumY;
      const coverage = sumCond > 1e-12 ? sumMin / sumCond : 0;
      const isNecessary = consistency >= necThreshold - 1e-9;
      if (isNecessary) {
        necessaryConditions.push(expr);
      }
      necessityTable.push({
        conditionExpr: expr,
        conditionName: condNames[j],
        negated,
        consistency,
        coverage,
        isNecessary,
      });
    }
  }

  const warnings: string[] = [];
  const warningCodes: string[] = [];
  if (necessaryConditions.length > 0) {
    warningCodes.push(FSQCA_NECESSITY_WARNING_CODE);
    warnings.push(
      `单条件必要性检验检出 ${necessaryConditions.join('、')} 对“${outcomeName}”的一致性达到或超过 ${necThreshold.toFixed(2)}（预警码 ${FSQCA_NECESSITY_WARNING_CODE}），构成结果集合出现的前提必要条件，组态解释时须单列说明。`,
    );
  }

  // 2. Construct 2^k truth table
  const k = condNames.length;
  const totalCorners = 1 << k;
  const truthTable: FsqcaTruthTableRow[] = [];

  for (let mask = 0; mask < totalCorners; mask++) {
    const bits: (0 | 1)[] = [];
    for (let j = k - 1; j >= 0; j--) {
      bits.push(((mask >> j) & 1) as 0 | 1);
    }
    let frequency = 0;
    let sumCorner = 0;
    let sumMinY = 0;
    let sumMinBoth = 0;

    for (let i = 0; i < n; i++) {
      let cornerMem = 1;
      for (let j = 0; j < k; j++) {
        const mVal = bits[j] === 1 ? condMatrix[j][i] : 1 - condMatrix[j][i];
        if (mVal < cornerMem) cornerMem = mVal;
      }
      if (cornerMem > 0.5) frequency++;
      sumCorner += cornerMem;
      const minY = Math.min(cornerMem, yVec[i]);
      sumMinY += minY;
      sumMinBoth += Math.min(minY, 1 - yVec[i]);
    }

    const rawConsistency = sumCorner > 1e-12 ? sumMinY / sumCorner : 0;
    const priDenom = sumCorner - sumMinBoth;
    const pri = priDenom > 1e-12 ? Math.max(0, (sumMinY - sumMinBoth) / priDenom) : 0;
    const included =
      frequency >= freqCutoff &&
      rawConsistency >= consCutoff - 1e-9 &&
      pri >= priCutoff - 1e-9;

    truthTable.push({
      cornerKey: bits.join(''),
      bits,
      frequency,
      rawConsistency,
      pri,
      included,
    });
  }

  // Sort truth table by included desc, rawConsistency desc, frequency desc
  truthTable.sort(
    (a, b) =>
      Number(b.included) - Number(a.included) ||
      b.rawConsistency - a.rawConsistency ||
      b.frequency - a.frequency,
  );

  const positiveCorners = truthTable.filter(r => r.included).map(r => r.bits);
  const logicalRemainders = truthTable.filter(r => r.frequency < freqCutoff).map(r => r.bits);

  const complexImplicants = minimizeBooleanTruthTable(positiveCorners, []);
  const parsimoniousImplicants = minimizeBooleanTruthTable(positiveCorners, logicalRemainders);

  // Compute case membership in each minimized configuration path
  const pathCaseMemberships: number[][] = complexImplicants.map(imp => {
    const mem = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      let v = 1;
      for (let j = 0; j < k; j++) {
        if (imp[j] === 1) v = Math.min(v, condMatrix[j][i]);
        else if (imp[j] === 0) v = Math.min(v, 1 - condMatrix[j][i]);
      }
      mem[i] = v;
    }
    return mem;
  });

  let solutionConsistency = 0;
  let solutionCoverage = 0;
  if (pathCaseMemberships.length > 0) {
    let sumUnion = 0;
    let sumUnionMinY = 0;
    for (let i = 0; i < n; i++) {
      let u = 0;
      for (let m = 0; m < pathCaseMemberships.length; m++) {
        if (pathCaseMemberships[m][i] > u) u = pathCaseMemberships[m][i];
      }
      sumUnion += u;
      sumUnionMinY += Math.min(u, yVec[i]);
    }
    solutionConsistency = sumUnion > 1e-12 ? sumUnionMinY / sumUnion : 0;
    solutionCoverage = sumUnionMinY / sumY;
  }

  const configurations: FsqcaConfigurationPath[] = complexImplicants.map((imp, idx) => {
    // Match covering parsimonious implicants to distinguish core (●/⊗) vs peripheral (•/⊙)
    const matchingPars = parsimoniousImplicants.filter(p => implicantIsSupersetOf(p, imp));
    const roles: Record<string, FsqcaConditionRole> = {};
    const symbols: Record<string, string> = {};

    for (let j = 0; j < k; j++) {
      const cName = condNames[j];
      if (imp[j] === -1) {
        roles[cName] = 'dontCare';
      } else {
        const isCore =
          matchingPars.length === 0 ||
          matchingPars.some(p => p[j] === imp[j]);
        if (imp[j] === 1) {
          roles[cName] = isCore ? 'corePresent' : 'peripheralPresent';
        } else {
          roles[cName] = isCore ? 'coreAbsent' : 'peripheralAbsent';
        }
      }
      symbols[cName] = FSQCA_SYMBOLS[roles[cName]];
    }

    const mem = pathCaseMemberships[idx];
    let sumP = 0;
    let sumMinPY = 0;
    for (let i = 0; i < n; i++) {
      sumP += mem[i];
      sumMinPY += Math.min(mem[i], yVec[i]);
    }
    const consistency = sumP > 1e-12 ? sumMinPY / sumP : 0;
    const rawCoverage = sumMinPY / sumY;

    // Unique coverage = solutionCoverage - coverage of all other paths excluding `idx`
    let covWithout = 0;
    if (pathCaseMemberships.length > 1) {
      let sumOtherMinY = 0;
      for (let i = 0; i < n; i++) {
        let uOther = 0;
        for (let m = 0; m < pathCaseMemberships.length; m++) {
          if (m === idx) continue;
          if (pathCaseMemberships[m][i] > uOther) uOther = pathCaseMemberships[m][i];
        }
        sumOtherMinY += Math.min(uOther, yVec[i]);
      }
      covWithout = sumOtherMinY / sumY;
    }
    const uniqueCoverage = Math.max(0, solutionCoverage - covWithout);

    return {
      pathId: `组态 S${idx + 1}`,
      roles,
      symbols,
      consistency,
      rawCoverage,
      uniqueCoverage,
    };
  });

  return {
    n,
    outcomeName,
    conditionNames: condNames,
    frequencyCutoff: freqCutoff,
    consistencyCutoff: consCutoff,
    priCutoff,
    necessityThreshold: necThreshold,
    totalCrossoverAdjusted,
    necessityTable,
    necessaryConditions,
    truthTable,
    configurations,
    solutionConsistency,
    solutionCoverage,
    warnings,
    warningCodes,
  };
}

export interface FsqcaPrecomputedBooktabsInput {
  mode: 'precomputed';
  outcomeName: string;
  conditionNames: readonly string[];
  configurations: ReadonlyArray<{
    pathId?: string;
    roles: Readonly<Record<string, FsqcaConditionRole>>;
    consistency: number;
    rawCoverage: number;
    uniqueCoverage: number;
  }>;
  solutionConsistency: number;
  solutionCoverage: number;
  necessaryConditions?: readonly string[];
  frequencyCutoff?: number;
  consistencyCutoff?: number;
  priCutoff?: number;
  caption?: string;
  tableLabel?: string;
}

export type FsqcaBooktabsInput =
  | (FsqcaAnalysisInput & { mode?: 'raw'; caption?: string; tableLabel?: string })
  | FsqcaPrecomputedBooktabsInput;

export interface FsqcaBooktabsResult extends EmpiricalBooktabsExhibit {
  outcomeName: string;
  conditionNames: string[];
  configurations: FsqcaConfigurationPath[];
  solutionConsistency: number;
  solutionCoverage: number;
  necessaryConditions: string[];
  analysis: FsqcaAnalysisResult | null;
}

export function buildFsqcaBooktabs(input: FsqcaBooktabsInput): FsqcaBooktabsResult {
  let outcomeName: string;
  let conditionNames: string[];
  let configurations: FsqcaConfigurationPath[];
  let solutionConsistency: number;
  let solutionCoverage: number;
  let necessaryConditions: string[];
  let freqCutoff: number;
  let consCutoff: number;
  let priCutoff: number;
  let warnings: string[] = [];
  let warningCodes: string[] = [];
  let analysis: FsqcaAnalysisResult | null = null;

  if (input.mode === 'precomputed') {
    outcomeName = cleanText(input.outcomeName, '高水平目标结果');
    conditionNames = input.conditionNames.map(c => cleanText(c, '前因条件'));
    if (conditionNames.length < 2 || input.configurations.length < 1) {
      throw new Error('预计算 fsQCA 组态三线表至少需要 2 个前因条件与 1 条充分组态路径。');
    }
    freqCutoff = input.frequencyCutoff ?? 2;
    consCutoff = input.consistencyCutoff ?? FSQCA_DEFAULT_CONSISTENCY_CUTOFF;
    priCutoff = input.priCutoff ?? FSQCA_DEFAULT_PRI_CUTOFF;
    if (!(consCutoff >= 0.75 && priCutoff >= 0.50)) {
      throw new Error('fsQCA 充分性一致性阈值不得低于 0.75 且 PRI 阈值不得低于 0.50。');
    }
    configurations = input.configurations.map((cfg, idx) => {
      const roles: Record<string, FsqcaConditionRole> = {};
      const symbols: Record<string, string> = {};
      for (const cName of conditionNames) {
        const r = cfg.roles[cName] ?? 'dontCare';
        roles[cName] = r;
        symbols[cName] = FSQCA_SYMBOLS[r];
      }
      return {
        pathId: cleanText(cfg.pathId ?? `组态 S${idx + 1}`, `组态 S${idx + 1}`),
        roles,
        symbols,
        consistency: cfg.consistency,
        rawCoverage: cfg.rawCoverage,
        uniqueCoverage: cfg.uniqueCoverage,
      };
    });
    solutionConsistency = input.solutionConsistency;
    solutionCoverage = input.solutionCoverage;
    necessaryConditions = [...(input.necessaryConditions ?? [])];
    if (necessaryConditions.length > 0) {
      warningCodes.push(FSQCA_NECESSITY_WARNING_CODE);
      warnings.push(
        `检出必要条件 ${necessaryConditions.join('、')}（一致性 >= 0.90，预警码 ${FSQCA_NECESSITY_WARNING_CODE}）。`,
      );
    }
  } else {
    analysis = analyzeFsqcaConfigurations(input);
    if (analysis.configurations.length === 0) {
      throw new Error('当前真值表在给定频数、一致性（>= 0.80）与 PRI（>= 0.70）门槛下未筛出充分组态路径，请核查构念校准锚点。');
    }
    outcomeName = analysis.outcomeName;
    conditionNames = analysis.conditionNames;
    configurations = analysis.configurations;
    solutionConsistency = analysis.solutionConsistency;
    solutionCoverage = analysis.solutionCoverage;
    necessaryConditions = analysis.necessaryConditions;
    freqCutoff = analysis.frequencyCutoff;
    consCutoff = analysis.consistencyCutoff;
    priCutoff = analysis.priCutoff;
    warnings = analysis.warnings;
    warningCodes = analysis.warningCodes;
  }

  const caption = cleanText(
    input.caption ?? `实现“${outcomeName}”的模糊集定性比较分析（fsQCA）多元充分组态三线表`,
    'fsQCA 多元充分组态分析三线表',
  );

  const headers = ['前因条件 / 集合拟合指标', ...configurations.map(c => c.pathId)];
  const rows: string[][] = [];

  for (const cName of conditionNames) {
    rows.push([cName, ...configurations.map(cfg => cfg.symbols[cName])]);
  }
  rows.push(
    ['组态一致性（Consistency）', ...configurations.map(cfg => cfg.consistency.toFixed(3))],
    ['原始覆盖度（Raw Coverage）', ...configurations.map(cfg => cfg.rawCoverage.toFixed(3))],
    ['唯一覆盖度（Unique Coverage）', ...configurations.map(cfg => cfg.uniqueCoverage.toFixed(3))],
    [
      '总体解的一致性（Solution Consistency）',
      solutionConsistency.toFixed(3),
      ...new Array<string>(Math.max(0, configurations.length - 1)).fill('—'),
    ],
    [
      '总体解的覆盖度（Solution Coverage）',
      solutionCoverage.toFixed(3),
      ...new Array<string>(Math.max(0, configurations.length - 1)).fill('—'),
    ],
  );

  const necClause = necessaryConditions.length > 0
    ? `；单条件必要性检验识别出必要条件 ${necessaryConditions.join('、')}（一致性 >= 0.90）`
    : '；单条件必要性检验未见一致性达到 0.90 的单一必要前提';

  const note = cleanProseNote(
    `注：采用 0.95/0.50/0.05 直接校准法转化模糊集隶属度，并对精确处于 0.50 交叉点的样本按 Ragin 与 Fiss 规程自动作 +0.001（即 0.501）防丢样校准；真值表筛选门限为案例频数 >= ${freqCutoff}、原始一致性 >= ${consCutoff.toFixed(2)} 且 PRI 一致性 >= ${priCutoff.toFixed(2)}${necClause}。符号说明：● 表示核心条件存在，• 表示边缘条件存在，⊗ 表示核心条件缺失，⊙ 表示边缘条件缺失，— 表示该条件存在与否均不影响组态充分性。fsQCA 刻画多重并发与殊途同归的非对称集合充分关系，不等同于单变量线性净效应。`,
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
    outcomeName,
    conditionNames,
    configurations,
    solutionConsistency,
    solutionCoverage,
    necessaryConditions,
    analysis,
  };
}

// ============================================================================
// Specialty Model 3 (M10): 联合分析（Conjoint）部分价值效用、相对重要性与边际 WTP
// ============================================================================

export interface ConjointLevelInput {
  level: string;
  /** 部分价值效用估计值 β_attr（参照水平通常为 0） */
  partWorth: number;
  se?: number;
  isReference?: boolean;
}

export interface ConjointAttributeInput {
  name: string;
  levels: readonly ConjointLevelInput[];
}

export interface ConjointWtpInput {
  attributes: readonly ConjointAttributeInput[];
  /** 连续价格属性回归斜率 β_price（正常符合需求定律时为负数，WTP = -β_attr / β_price） */
  priceSlopeBeta: number;
  priceSlopeSe?: number;
  /** 货币单位说明（默认“元”） */
  currencyUnit?: string;
  /** 是否设置“均不选择 / 维持现状”退出基线选项（缺失时触发 CONJOINT_MISSING_OPTOUT_BASELINE） */
  hasOptOutBaseline?: boolean;
  optOutUtility?: number;
  /** 单名受访者连续评估卡片数（> 15 提示疲劳风险） */
  cardsPerRespondent?: number;
  n?: number;
  caption?: string;
  tableLabel?: string;
}

export interface ConjointAnalyzedLevel {
  attributeName: string;
  level: string;
  partWorth: number;
  se: number | null;
  isReference: boolean;
  utilityDiffFromRef: number;
  /** 边际支付意愿 WTP = -β_attr / β_price（当 β_price === 0 时为 null） */
  wtp: number | null;
}

export interface ConjointAnalyzedAttribute {
  name: string;
  utilityRange: number;
  relativeImportancePct: number;
  levels: ConjointAnalyzedLevel[];
}

export interface ConjointWtpAnalysisResult {
  attributes: ConjointAnalyzedAttribute[];
  totalImportancePct: number;
  priceSlopeBeta: number;
  priceSlopeSe: number | null;
  currencyUnit: string;
  hasOptOutBaseline: boolean;
  optOutUtility: number | null;
  priceSlopeAnomaly: boolean;
  warnings: string[];
  warningCodes: string[];
}

export function analyzeConjointUtilitiesAndWtp(input: ConjointWtpInput): ConjointWtpAnalysisResult {
  if (!input || !Array.isArray(input.attributes) || input.attributes.length < 1) {
    throw new Error('联合分析（Conjoint）至少需要包含 1 个非价格产品或服务属性。');
  }
  if (typeof input.priceSlopeBeta !== 'number' || !Number.isFinite(input.priceSlopeBeta)) {
    throw new Error('联合分析边际支付意愿测算必须提供有效的连续价格斜率系数 β_price。');
  }

  const currencyUnit = cleanText(input.currencyUnit ?? '元', '元');
  const hasOptOut = input.hasOptOutBaseline ?? (input.optOutUtility !== undefined);
  const warnings: string[] = [];
  const warningCodes: string[] = [];

  const priceSlopeAnomaly = input.priceSlopeBeta >= 0;
  if (priceSlopeAnomaly) {
    warningCodes.push(CONJOINT_POSITIVE_PRICE_WARNING_CODE);
    warnings.push(
      `价格属性效用斜率 β_price = ${input.priceSlopeBeta.toFixed(4)} >= 0（预警码 ${CONJOINT_POSITIVE_PRICE_WARNING_CODE}），违背价格上升效用递减的常规需求定律，边际支付意愿 WTP 比值方向反常，请核查价格单位编码方向或是否存在低价劣质感知混杂！`,
    );
  }

  if (!hasOptOut) {
    warningCodes.push(CONJOINT_MISSING_OPTOUT_WARNING_CODE);
    warnings.push(
      `联合实验方案卡未设置“均不选择 / 维持现状”退出基线选项（预警码 ${CONJOINT_MISSING_OPTOUT_WARNING_CODE}），所估效用仅刻画强制选择情境下的条件相对偏好，严禁直接外推为真实市场绝对购买渗透率！`,
    );
  }

  if (input.cardsPerRespondent !== undefined) {
    if (!Number.isInteger(input.cardsPerRespondent) || input.cardsPerRespondent < 2) {
      throw new Error('单名受访者评估的联合方案卡片数须为不小于 2 的整数。');
    }
    if (input.cardsPerRespondent > 15) {
      warningCodes.push(CONJOINT_CARD_FATIGUE_WARNING_CODE);
      warnings.push(
        `单名受访者连续评估达 ${input.cardsPerRespondent} 张方案卡（超过 15 张认知负荷阈值，预警码 ${CONJOINT_CARD_FATIGUE_WARNING_CODE}），建议采用正交分块（Blocking）设计防控疲劳作答偏误。`,
      );
    }
  }

  const rawAttrs = input.attributes.map(attr => {
    const name = cleanText(attr.name, '');
    if (!name) {
      throw new Error('联合分析属性名称不能为空。');
    }
    if (!Array.isArray(attr.levels) || attr.levels.length < 2) {
      throw new Error(`联合分析属性“${name}”至少需要包含 2 个属性水平。`);
    }
    for (const lv of attr.levels) {
      if (!cleanText(lv.level, '') || typeof lv.partWorth !== 'number' || !Number.isFinite(lv.partWorth)) {
        throw new Error(`属性“${name}”中存在水平名称为空或部分价值效用非有限数值。`);
      }
      if (lv.se !== undefined && (!Number.isFinite(lv.se) || lv.se < 0)) {
        throw new Error(`属性“${name}”水平“${lv.level}”的标准误须为非负实数。`);
      }
    }

    const utils = attr.levels.map((l: ConjointLevelInput) => l.partWorth);
    const utilityRange = Math.max(...utils) - Math.min(...utils);
    const explicitRef = attr.levels.find((l: ConjointLevelInput) => l.isReference);
    const refPartWorth = explicitRef ? explicitRef.partWorth : 0;

    return {
      name,
      utilityRange,
      refPartWorth,
      hasExplicitRef: Boolean(explicitRef),
      levels: attr.levels,
    };
  });

  const sumRanges = rawAttrs.reduce((acc, a) => acc + a.utilityRange, 0);
  if (!(sumRanges > 1e-12)) {
    throw new Error('全部联合分析属性的部分价值效用极差均为零，无法分解相对重要性。');
  }

  const attributes: ConjointAnalyzedAttribute[] = rawAttrs.map(attr => {
    const relativeImportancePct = (attr.utilityRange / sumRanges) * 100;
    const levels: ConjointAnalyzedLevel[] = attr.levels.map((lv: ConjointLevelInput) => {
      const isRef = Boolean(lv.isReference) || (!attr.hasExplicitRef && Math.abs(lv.partWorth) < 1e-12);
      // WTP = -β_attr / β_price (relative to reference baseline when explicit non-zero ref is given, else direct -partWorth / priceSlopeBeta)
      const betaAttr = attr.hasExplicitRef ? lv.partWorth - attr.refPartWorth : lv.partWorth;
      const wtp =
        Math.abs(input.priceSlopeBeta) < 1e-12
          ? null
          : -betaAttr / input.priceSlopeBeta;
      return {
        attributeName: attr.name,
        level: cleanText(lv.level, '水平'),
        partWorth: lv.partWorth,
        se: lv.se ?? null,
        isReference: isRef,
        utilityDiffFromRef: betaAttr,
        wtp,
      };
    });

    return {
      name: attr.name,
      utilityRange: attr.utilityRange,
      relativeImportancePct,
      levels,
    };
  });

  const totalImportancePct = attributes.reduce((acc, a) => acc + a.relativeImportancePct, 0);

  return {
    attributes,
    totalImportancePct,
    priceSlopeBeta: input.priceSlopeBeta,
    priceSlopeSe: input.priceSlopeSe ?? null,
    currencyUnit,
    hasOptOutBaseline: hasOptOut,
    optOutUtility: input.optOutUtility ?? null,
    priceSlopeAnomaly,
    warnings,
    warningCodes,
  };
}

export interface ConjointWtpBooktabsResult extends EmpiricalBooktabsExhibit {
  analysis: ConjointWtpAnalysisResult;
}

export function buildConjointWtpBooktabs(input: ConjointWtpInput): ConjointWtpBooktabsResult {
  const analysis = analyzeConjointUtilitiesAndWtp(input);
  const caption = cleanText(
    input.caption ?? '选择实验（Conjoint）属性部分价值效用、相对重要性与边际支付意愿（WTP）三线表',
    '联合分析效用与边际支付意愿三线表',
  );

  const headers = [
    '产品/服务属性',
    '属性水平',
    '部分价值效用（β）',
    '标准误（SE）',
    '属性相对重要性（%）',
    `边际支付意愿 WTP（${analysis.currencyUnit}）`,
  ];

  const rows: string[][] = [];
  for (const attr of analysis.attributes) {
    attr.levels.forEach((lv, idx) => {
      const wtpCell = lv.isReference && Math.abs(lv.utilityDiffFromRef) < 1e-12
        ? '参照基线（0.00）'
        : lv.wtp === null
          ? '斜率异常不适用'
          : `${lv.wtp >= 0 ? '+' : ''}${lv.wtp.toFixed(2)}`;
      rows.push([
        idx === 0 ? attr.name : `↳ ${attr.name}`,
        lv.level,
        lv.partWorth.toFixed(3),
        lv.se !== null ? lv.se.toFixed(3) : '—',
        idx === 0 ? attr.relativeImportancePct.toFixed(1) : '—',
        wtpCell,
      ]);
    });
  }

  rows.push([
    '连续价格斜率',
    `每变动 1 ${analysis.currencyUnit}`,
    analysis.priceSlopeBeta.toFixed(4),
    analysis.priceSlopeSe !== null ? analysis.priceSlopeSe.toFixed(4) : '—',
    '合计 100.0',
    '价格基准斜率',
  ]);

  const optOutClause = analysis.hasOptOutBaseline
    ? `方案卡包含“均不选择”退出基线${analysis.optOutUtility !== null ? `（退出项效用 = ${analysis.optOutUtility.toFixed(3)}）` : ''}`
    : `当前设计未设置“均不选择”退出基线（${CONJOINT_MISSING_OPTOUT_WARNING_CODE}），结果仅表征受访者在候选方案间的条件相对权衡，不得直接换算为市场绝对采纳率`;

  const anomalyClause = analysis.priceSlopeAnomaly
    ? `；注意价格斜率 β_price >= 0（${CONJOINT_POSITIVE_PRICE_WARNING_CODE}），须排查价格编码极性`
    : '';

  const sampleClause = input.n ? `有效分析样本 n = ${input.n}；` : '';
  const note = cleanProseNote(
    `注：${sampleClause}属性相对重要性由各属性内部效用极差占总极差之比核算（严格归一合计 ${analysis.totalImportancePct.toFixed(1)}%）；边际支付意愿按 WTP = -β_attr / β_price 测算（货币单位：${analysis.currencyUnit}）。${optOutClause}${anomalyClause}。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings: analysis.warnings,
    warningCodes: analysis.warningCodes,
    analysis,
  };
}

// ============================================================================
// Specialty Model 4 (M15): 倾向得分匹配 PSM（Logit + 0.2×SD 卡尺近邻匹配 + |SMD|<0.10 平衡核验）
// ============================================================================

export interface PsmCovariateVectorInput {
  name: string;
  values: readonly number[];
}

export interface PsmRawObservationalInput {
  mode?: 'raw';
  treatmentName?: string;
  outcomeName?: string;
  /** 处理组指示向量（1 = 参与/接触组，0 = 对照组） */
  treatment: readonly number[];
  /** 结果变量向量 */
  outcome: readonly number[];
  /** 可观测混杂协变量集合 */
  covariates: readonly PsmCovariateVectorInput[];
  /** 卡尺倍数（按倾向得分对数几率标准差计算，Austin 2011 国赛标准默认 0.2） */
  caliperMultiplier?: number;
  /** 是否允许有放回近邻匹配（默认 false 一对一无放回稳健匹配） */
  withReplacement?: boolean;
  caption?: string;
  tableLabel?: string;
}

export interface PsmCovariateBalanceRow {
  name: string;
  treatedMeanBefore: number;
  controlMeanBefore: number;
  treatedMeanAfter: number;
  controlMeanAfter: number;
  smdBefore: number;
  smdAfter: number;
  biasReductionPct: number;
  balanced: boolean;
}

export interface PsmSummaryInput {
  mode: 'summary';
  treatmentName: string;
  outcomeName: string;
  nTreated: number;
  nControl: number;
  nMatchedPairs: number;
  commonSupportRatePct: number;
  caliperMultiplier?: number;
  caliperWidth?: number;
  covariateBalance: readonly PsmCovariateBalanceRow[];
  unmatchedDiff: { estimate: number; se: number; p?: number };
  att: { estimate: number; se: number; ci95?: [number, number]; p?: number };
  caption?: string;
  tableLabel?: string;
}

export type PsmObservationalInput = PsmRawObservationalInput | PsmSummaryInput;

export interface PsmBalanceAnalysisResult {
  treatmentName: string;
  outcomeName: string;
  nTotal: number;
  nTreated: number;
  nControl: number;
  nMatchedPairs: number;
  caliperMultiplier: number;
  caliperWidth: number;
  commonSupportRatePct: number;
  maxAbsSmdBefore: number;
  maxAbsSmdAfter: number;
  allCovariatesBalanced: boolean;
  imbalancedCovariates: string[];
  covariateBalance: PsmCovariateBalanceRow[];
  unmatchedDiff: {
    estimate: number;
    se: number;
    p: number;
    pFormatted: string;
  };
  att: {
    estimate: number;
    se: number;
    ci95: [number, number];
    p: number;
    pFormatted: string;
  };
  unobservedConfoundingNote: string;
  warnings: string[];
  warningCodes: string[];
}

function solveSymmetricSystem(a: number[][], b: number[]): number[] {
  const d = b.length;
  const aug = a.map((row, idx) => [...row, b[idx]]);
  for (let col = 0; col < d; col++) {
    let pivot = col;
    for (let r = col + 1; r < d; r++) {
      if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
    }
    if (Math.abs(aug[pivot][col]) < 1e-12) {
      throw new Error('PSM 倾向得分 Logit 协变量矩阵存在完全共线性，请剔除冗余共线协变量。');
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

/** 迭代加权最小二乘（IRLS，带极微弱 L2 正则 1e-5 防止有限样本准完全分离）拟合倾向得分 Logit */
function estimatePropensityLogit(
  treatment: readonly number[],
  covMatrix: readonly (readonly number[])[],
): { probs: Float64Array; logits: Float64Array } {
  const n = treatment.length;
  const p = covMatrix.length;
  // Standardize covariates for numerical conditioning
  const zCols: Float64Array[] = covMatrix.map(col => {
    const mean = col.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(col.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, n - 1));
    if (!(sd > 1e-12)) {
      throw new Error('PSM 协变量中存在零方差常数列，无法纳入倾向得分 Logit 方程。');
    }
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = (col[i] - mean) / sd;
    return out;
  });

  const dim = p + 1;
  let beta = new Array<number>(dim).fill(0);
  const tMean = Math.min(0.99, Math.max(0.01, treatment.reduce((a, b) => a + b, 0) / n));
  beta[0] = Math.log(tMean / (1 - tMean));

  const ridge = 1e-5;
  for (let iter = 0; iter < 30; iter++) {
    const h = Array.from({ length: dim }, (_, r) =>
      Array.from({ length: dim }, (__, c) => (r === c && r > 0 ? ridge : 0)),
    );
    const grad = beta.map((bVal, idx) => (idx === 0 ? 0 : -ridge * bVal));

    for (let i = 0; i < n; i++) {
      let eta = beta[0];
      for (let j = 0; j < p; j++) eta += beta[j + 1] * zCols[j][i];
      eta = Math.min(18, Math.max(-18, eta));
      const prob = 1 / (1 + Math.exp(-eta));
      const w = Math.max(1e-6, prob * (1 - prob));
      const diff = treatment[i] - prob;

      for (let a = 0; a < dim; a++) {
        const xa = a === 0 ? 1 : zCols[a - 1][i];
        grad[a] += xa * diff;
        for (let b = a; b < dim; b++) {
          const xb = b === 0 ? 1 : zCols[b - 1][i];
          h[a][b] += w * xa * xb;
        }
      }
    }
    for (let a = 0; a < dim; a++) {
      for (let b = 0; b < a; b++) h[a][b] = h[b][a];
    }

    const step = solveSymmetricSystem(h, grad);
    let maxStep = 0;
    beta = beta.map((v, idx) => {
      maxStep = Math.max(maxStep, Math.abs(step[idx]));
      return v + step[idx];
    });
    if (maxStep < 1e-7) break;
  }

  const probs = new Float64Array(n);
  const logits = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let eta = beta[0];
    for (let j = 0; j < p; j++) eta += beta[j + 1] * zCols[j][i];
    eta = Math.min(18, Math.max(-18, eta));
    logits[i] = eta;
    probs[i] = 1 / (1 + Math.exp(-eta));
  }
  return { probs, logits };
}

function meanAndVar(vals: readonly number[]): { mean: number; variance: number } {
  const n = vals.length;
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1) : 0;
  return { mean, variance };
}

export function analyzePsmObservationalBalance(input: PsmObservationalInput): PsmBalanceAnalysisResult {
  if (!input || typeof input !== 'object') {
    throw new Error('请提供有效的倾向得分匹配（PSM）输入参数。');
  }

  const treatmentName = cleanText(input.treatmentName ?? '核心干预/接触状态', '核心干预/接触状态');
  const outcomeName = cleanText(input.outcomeName ?? '目标行为/评价结果', '目标行为/评价结果');
  const caliperMultiplier = input.caliperMultiplier ?? PSM_DEFAULT_CALIPER_MULTIPLIER;
  if (typeof caliperMultiplier !== 'number' || !Number.isFinite(caliperMultiplier) || caliperMultiplier <= 0 || caliperMultiplier > 2) {
    throw new Error('PSM 卡尺宽度系数须位于 (0, 2] 区间内（国赛推荐 0.2 倍倾向得分对数几率标准差）。');
  }

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (input.mode === 'summary') {
    if (input.nTreated < 5 || input.nControl < 5 || input.nMatchedPairs < 5) {
      throw new Error('PSM 摘要模式要求处理组、对照组与成功匹配对数均不少于 5。');
    }
    if (!Array.isArray(input.covariateBalance) || input.covariateBalance.length < 1) {
      throw new Error('PSM 平衡性核验至少需要包含 1 个协变量。');
    }

    const covRows: PsmCovariateBalanceRow[] = input.covariateBalance.map(c => ({
      ...c,
      name: cleanText(c.name, '协变量'),
      balanced: Math.abs(c.smdAfter) < PSM_SMD_BALANCE_THRESHOLD,
    }));
    const imbalancedCovariates = covRows.filter(c => !c.balanced).map(c => c.name);
    if (imbalancedCovariates.length > 0) {
      warningCodes.push(PSM_IMBALANCE_WARNING_CODE);
      warnings.push(
        `匹配后协变量${imbalancedCovariates.map(x => `“${x}”`).join('、')}的标准化均值差绝对值 |SMD| 仍达到或超过 ${PSM_SMD_BALANCE_THRESHOLD.toFixed(2)}（预警码 ${PSM_IMBALANCE_WARNING_CODE}），协变量分布尚未完全均衡，建议补充非线性交互项或收紧卡尺复核。`,
      );
    }
    if (input.commonSupportRatePct < 70) {
      warningCodes.push(PSM_LOW_SUPPORT_WARNING_CODE);
      warnings.push(
        `共同支撑域样本保留比例仅为 ${input.commonSupportRatePct.toFixed(1)}%（低于 70.0% 警戒线，预警码 ${PSM_LOW_SUPPORT_WARNING_CODE}），匹配样本外推范围受限。`,
      );
    }

    const dfRaw = input.nTreated + input.nControl - 2;
    const pRaw = input.unmatchedDiff.p ?? tTwoSided(input.unmatchedDiff.estimate / input.unmatchedDiff.se, dfRaw);
    const dfAtt = Math.max(1, input.nMatchedPairs - 1);
    const pAtt = input.att.p ?? tTwoSided(input.att.estimate / input.att.se, dfAtt);
    const ciAtt: [number, number] = input.att.ci95 ?? [
      input.att.estimate - Z975 * input.att.se,
      input.att.estimate + Z975 * input.att.se,
    ];

    const maxAbsSmdBefore = Math.max(...covRows.map(c => Math.abs(c.smdBefore)));
    const maxAbsSmdAfter = Math.max(...covRows.map(c => Math.abs(c.smdAfter)));

    const unobservedConfoundingNote = cleanProseNote(
      `基于 Logit 倾向得分与 ${caliperMultiplier.toFixed(2)} × SD 卡尺近邻匹配（共同支撑域保留率 ${input.commonSupportRatePct.toFixed(1)}%，成功匹配 ${input.nMatchedPairs} 对），匹配后“${treatmentName}”在“${outcomeName}”上的匹配后平均净差异 ATT = ${input.att.estimate.toFixed(3)}（SE = ${input.att.se.toFixed(3)}，95% CI [${ciAtt[0].toFixed(3)}, ${ciAtt[1].toFixed(3)}]，${formatEmpiricalP(pAtt, true)}）。需严格界定的是，观测数据 PSM 仅能削减已纳入模型的可观测协变量选择偏倚，无法排除未观测混杂变量（如个体隐性动机或事前偏好异质性）的潜在干扰，ATT 估计量表征可观测特征对齐后的条件净关联差异，不等同于随机对照实验下的干预净效应。`,
    );

    return {
      treatmentName,
      outcomeName,
      nTotal: input.nTreated + input.nControl,
      nTreated: input.nTreated,
      nControl: input.nControl,
      nMatchedPairs: input.nMatchedPairs,
      caliperMultiplier,
      caliperWidth: input.caliperWidth ?? 0.2,
      commonSupportRatePct: input.commonSupportRatePct,
      maxAbsSmdBefore,
      maxAbsSmdAfter,
      allCovariatesBalanced: imbalancedCovariates.length === 0,
      imbalancedCovariates,
      covariateBalance: covRows,
      unmatchedDiff: {
        estimate: input.unmatchedDiff.estimate,
        se: input.unmatchedDiff.se,
        p: pRaw,
        pFormatted: formatEmpiricalP(pRaw, true),
      },
      att: {
        estimate: input.att.estimate,
        se: input.att.se,
        ci95: ciAtt,
        p: pAtt,
        pFormatted: formatEmpiricalP(pAtt, true),
      },
      unobservedConfoundingNote,
      warnings,
      warningCodes,
    };
  }

  // Raw micro-data mode
  const raw = input as PsmRawObservationalInput;
  const n = raw.treatment.length;
  if (n < 20 || raw.outcome.length !== n) {
    throw new Error('原始观测数据 PSM 要求处理变量与结果变量长度一致且样本量不少于 20。');
  }
  if (!Array.isArray(raw.covariates) || raw.covariates.length < 1) {
    throw new Error('原始观测数据 PSM 至少需要提供 1 个可观测混杂协变量。');
  }

  const treatedIdx: number[] = [];
  const controlIdx: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = raw.treatment[i];
    const y = raw.outcome[i];
    if ((t !== 0 && t !== 1) || typeof y !== 'number' || !Number.isFinite(y)) {
      throw new Error('PSM 处理变量须取值为 0 或 1，且结果变量须全部为有效实数。');
    }
    if (t === 1) treatedIdx.push(i);
    else controlIdx.push(i);
  }
  if (treatedIdx.length < 6 || controlIdx.length < 6) {
    throw new Error('PSM 处理组与对照组各自样本量均不得少于 6 个观测。');
  }

  const covNames: string[] = [];
  const covMatrix: number[][] = [];
  for (const cov of raw.covariates) {
    const cName = cleanText(cov.name, '');
    if (!cName || !Array.isArray(cov.values) || cov.values.length !== n || cov.values.some((v: number) => !Number.isFinite(v))) {
      throw new Error(`PSM 协变量“${cName || '未命名'}”存在空名、长度不匹配或缺失值。`);
    }
    covNames.push(cName);
    covMatrix.push([...cov.values]);
  }

  const { probs, logits } = estimatePropensityLogit(raw.treatment, covMatrix);
  const logitStats = meanAndVar([...logits]);
  const sdLogit = Math.sqrt(Math.max(1e-12, logitStats.variance));
  const caliperWidth = caliperMultiplier * sdLogit;

  // Common support region across propensity probabilities
  const minControlP = Math.min(...controlIdx.map(i => probs[i]));
  const maxControlP = Math.max(...controlIdx.map(i => probs[i]));
  const minTreatedP = Math.min(...treatedIdx.map(i => probs[i]));
  const maxTreatedP = Math.max(...treatedIdx.map(i => probs[i]));
  const supportLow = Math.max(minControlP, minTreatedP);
  const supportHigh = Math.min(maxControlP, maxTreatedP);

  const inSupportCount = Array.from({ length: n }, (_, i) =>
    probs[i] >= supportLow - 1e-9 && probs[i] <= supportHigh + 1e-9 ? 1 : 0,
  ).reduce<number>((a, b) => a + b, 0);
  const commonSupportRatePct = (inSupportCount / n) * 100;

  // Deterministic caliper nearest-neighbor matching (Austin 2014 largest-to-smallest order prioritizes scarce tail matches)
  const withReplacement = raw.withReplacement ?? false;
  const usedControls = new Set<number>();
  const controlMeanLogit = controlIdx.reduce((acc, i) => acc + logits[i], 0) / controlIdx.length;
  const sortedTreated = [...treatedIdx].sort(
    (a, b) => Math.abs(logits[b] - controlMeanLogit) - Math.abs(logits[a] - controlMeanLogit) || b - a,
  );
  const matchedPairs: Array<{ tIdx: number; cIdx: number }> = [];

  for (const tIdx of sortedTreated) {
    if (probs[tIdx] < supportLow - 1e-9 || probs[tIdx] > supportHigh + 1e-9) continue;
    let bestC = -1;
    let bestDist = Infinity;
    for (const cIdx of controlIdx) {
      if (!withReplacement && usedControls.has(cIdx)) continue;
      const dist = Math.abs(logits[tIdx] - logits[cIdx]);
      if (dist <= caliperWidth && dist < bestDist) {
        bestDist = dist;
        bestC = cIdx;
      }
    }
    if (bestC >= 0) {
      if (!withReplacement) usedControls.add(bestC);
      matchedPairs.push({ tIdx, cIdx: bestC });
    }
  }

  if (matchedPairs.length < 5) {
    throw new Error('在当前 0.2 × SD 卡尺与共同支撑域约束下成功匹配样本不足 5 对，请适当放宽卡尺或检查组间重叠度。');
  }

  const covariateBalance: PsmCovariateBalanceRow[] = covNames.map((name, kIdx) => {
    const col = covMatrix[kIdx];
    const tBefore = meanAndVar(treatedIdx.map(i => col[i]));
    const cBefore = meanAndVar(controlIdx.map(i => col[i]));
    const pooledSd = Math.sqrt(Math.max(1e-12, (tBefore.variance + cBefore.variance) / 2));

    const tAfterMean = matchedPairs.reduce((acc, p) => acc + col[p.tIdx], 0) / matchedPairs.length;
    const cAfterMean = matchedPairs.reduce((acc, p) => acc + col[p.cIdx], 0) / matchedPairs.length;

    const smdBefore = (tBefore.mean - cBefore.mean) / pooledSd;
    const smdAfter = (tAfterMean - cAfterMean) / pooledSd;
    const biasReductionPct =
      Math.abs(smdBefore) > 1e-9
        ? (1 - Math.abs(smdAfter) / Math.abs(smdBefore)) * 100
        : 0;

    return {
      name,
      treatedMeanBefore: tBefore.mean,
      controlMeanBefore: cBefore.mean,
      treatedMeanAfter: tAfterMean,
      controlMeanAfter: cAfterMean,
      smdBefore,
      smdAfter,
      biasReductionPct,
      balanced: Math.abs(smdAfter) < PSM_SMD_BALANCE_THRESHOLD,
    };
  });

  const imbalancedCovariates = covariateBalance.filter(c => !c.balanced).map(c => c.name);
  if (imbalancedCovariates.length > 0) {
    warningCodes.push(PSM_IMBALANCE_WARNING_CODE);
    warnings.push(
      `匹配后协变量${imbalancedCovariates.map(x => `“${x}”`).join('、')}的 |SMD| 仍不低于 ${PSM_SMD_BALANCE_THRESHOLD.toFixed(2)}（预警码 ${PSM_IMBALANCE_WARNING_CODE}），协变量平衡性未完全达标。`,
    );
  }
  if (commonSupportRatePct < 70) {
    warningCodes.push(PSM_LOW_SUPPORT_WARNING_CODE);
    warnings.push(
      `共同支撑域保留比例为 ${commonSupportRatePct.toFixed(1)}%（低于 70.0%，预警码 ${PSM_LOW_SUPPORT_WARNING_CODE}），需审慎说明样本外推边界。`,
    );
  }

  // Unmatched Welch difference
  const yTBefore = meanAndVar(treatedIdx.map(i => raw.outcome[i]));
  const yCBefore = meanAndVar(controlIdx.map(i => raw.outcome[i]));
  const rawDiffEst = yTBefore.mean - yCBefore.mean;
  const rawDiffSe = Math.sqrt(
    Math.max(1e-12, yTBefore.variance / treatedIdx.length + yCBefore.variance / controlIdx.length),
  );
  const rawDf = Math.max(1, treatedIdx.length + controlIdx.length - 2);
  const rawP = tTwoSided(rawDiffEst / rawDiffSe, rawDf);

  // Matched ATT
  const pairDiffs = matchedPairs.map(p => raw.outcome[p.tIdx] - raw.outcome[p.cIdx]);
  const diffStats = meanAndVar(pairDiffs);
  const attEst = diffStats.mean;
  const attSe = Math.sqrt(Math.max(1e-12, diffStats.variance / matchedPairs.length));
  const attDf = Math.max(1, matchedPairs.length - 1);
  const attP = tTwoSided(attEst / attSe, attDf);
  const attCi95: [number, number] = [attEst - Z975 * attSe, attEst + Z975 * attSe];

  const maxAbsSmdBefore = Math.max(...covariateBalance.map(c => Math.abs(c.smdBefore)));
  const maxAbsSmdAfter = Math.max(...covariateBalance.map(c => Math.abs(c.smdAfter)));

  const unobservedConfoundingNote = cleanProseNote(
    `经 Logit 倾向得分估计与 ${caliperMultiplier.toFixed(2)} × SD 卡尺近邻匹配（共同支撑域占比 ${commonSupportRatePct.toFixed(1)}%，成功配对 ${matchedPairs.length} 对），协变量最大绝对标准化均值差由匹配前的 ${maxAbsSmdBefore.toFixed(3)} 降至匹配后的 ${maxAbsSmdAfter.toFixed(3)}；“${treatmentName}”在“${outcomeName}”上的匹配后平均净差异 ATT = ${attEst.toFixed(3)}（SE = ${attSe.toFixed(3)}，95% CI [${attCi95[0].toFixed(3)}, ${attCi95[1].toFixed(3)}]，${formatEmpiricalP(attP, true)}）。需诚实说明的是，观测横截面数据下的 PSM 仅对齐已观测协变量分布，无法排除未观测混杂因素与隐性自选择偏误的潜在影响，匹配后平均净差异 ATT 不等同于随机实验干预效应。`,
  );

  return {
    treatmentName,
    outcomeName,
    nTotal: n,
    nTreated: treatedIdx.length,
    nControl: controlIdx.length,
    nMatchedPairs: matchedPairs.length,
    caliperMultiplier,
    caliperWidth,
    commonSupportRatePct,
    maxAbsSmdBefore,
    maxAbsSmdAfter,
    allCovariatesBalanced: imbalancedCovariates.length === 0,
    imbalancedCovariates,
    covariateBalance,
    unmatchedDiff: {
      estimate: rawDiffEst,
      se: rawDiffSe,
      p: rawP,
      pFormatted: formatEmpiricalP(rawP, true),
    },
    att: {
      estimate: attEst,
      se: attSe,
      ci95: attCi95,
      p: attP,
      pFormatted: formatEmpiricalP(attP, true),
    },
    unobservedConfoundingNote,
    warnings,
    warningCodes,
  };
}

export interface PsmBalanceBooktabsResult extends EmpiricalBooktabsExhibit {
  analysis: PsmBalanceAnalysisResult;
}

export function buildPsmBalanceBooktabs(input: PsmObservationalInput): PsmBalanceBooktabsResult {
  const analysis = analyzePsmObservationalBalance(input);
  const caption = cleanText(
    input.caption ?? `“${analysis.treatmentName}”倾向得分匹配（PSM）前后协变量平衡性核验与 ATT 估计三线表`,
    '倾向得分匹配协变量平衡性核验与 ATT 估计三线表',
  );

  const headers = [
    '协变量 / 效应指标',
    '处理组均值（前 / 后）',
    '对照组均值（前 / 后）',
    '匹配前 SMD',
    '匹配后 SMD',
    '偏差削减（%）',
    '平衡核验（|SMD|<0.10）',
  ];

  const rows: string[][] = analysis.covariateBalance.map(c => [
    c.name,
    `${c.treatedMeanBefore.toFixed(2)} / ${c.treatedMeanAfter.toFixed(2)}`,
    `${c.controlMeanBefore.toFixed(2)} / ${c.controlMeanAfter.toFixed(2)}`,
    `${c.smdBefore >= 0 ? '+' : ''}${c.smdBefore.toFixed(3)}`,
    `${c.smdAfter >= 0 ? '+' : ''}${c.smdAfter.toFixed(3)}`,
    c.biasReductionPct.toFixed(1),
    c.balanced ? '已达平衡' : '未达平衡',
  ]);

  rows.push(
    [
      `结果粗差异（${analysis.outcomeName}）`,
      `n_T = ${analysis.nTreated}`,
      `n_C = ${analysis.nControl}`,
      `${analysis.unmatchedDiff.estimate >= 0 ? '+' : ''}${analysis.unmatchedDiff.estimate.toFixed(3)}`,
      `SE = ${analysis.unmatchedDiff.se.toFixed(3)}`,
      '—',
      analysis.unmatchedDiff.pFormatted,
    ],
    [
      `匹配后平均净差异 ATT`,
      `配对 M = ${analysis.nMatchedPairs}`,
      `共同支撑 ${analysis.commonSupportRatePct.toFixed(1)}%`,
      `[${analysis.att.ci95[0].toFixed(3)}, ${analysis.att.ci95[1].toFixed(3)}]`,
      `${analysis.att.estimate >= 0 ? '+' : ''}${analysis.att.estimate.toFixed(3)}（SE ${analysis.att.se.toFixed(3)}）`,
      '—',
      analysis.att.pFormatted,
    ],
  );

  const balanceClause = analysis.allCovariatesBalanced
    ? `全部协变量匹配后 |SMD| 均严格小于 ${PSM_SMD_BALANCE_THRESHOLD.toFixed(2)}（最大 |SMD| = ${analysis.maxAbsSmdAfter.toFixed(3)}），组间可观测特征达到良好平衡`
    : `检出${analysis.imbalancedCovariates.map(c => `“${c}”`).join('、')}匹配后 |SMD| 仍不低于 ${PSM_SMD_BALANCE_THRESHOLD.toFixed(2)}（${PSM_IMBALANCE_WARNING_CODE}），结果解读须审慎`;

  const note = cleanProseNote(
    `注：采用 Logit 模型估计倾向得分并执行 ${analysis.caliperMultiplier.toFixed(2)} × SD 卡尺近邻匹配（卡尺宽度 = ${analysis.caliperWidth.toFixed(3)}，共同支撑域样本比例 = ${analysis.commonSupportRatePct.toFixed(1)}%，成功配对 ${analysis.nMatchedPairs} 对）；${balanceClause}。横截面观测数据下匹配后平均净差异 ATT 仅反映可观测协变量均衡后的条件净差异，无法排除未观测混杂偏差，不等同于随机实验净效应。`,
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.tableLabel),
    warnings: analysis.warnings,
    warningCodes: analysis.warningCodes,
    analysis,
  };
}
