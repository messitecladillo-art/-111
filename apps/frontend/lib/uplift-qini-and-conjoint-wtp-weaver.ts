/**
 * Athey–Imbens 诚实样本分割异质性增益树与 Qini 靶向累积净收益曲线（Honest Uplift Tree & Qini AUUC）
 * 暨正交联合分析零和效应编码分值效用、属性相对重要度 RI%、边际支付意愿 WTP 与多项 Logit 市场份额模拟编织引擎
 * （Grand-Finals Honest Uplift Policy Tree & Conjoint Part-Worth / WTP / MNL Simulator Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性算法实现第 23、24 大高阶方法：
 * 1. computeHonestPolicyTreeUplift（Athey & Imbens 2016, PNAS; Radcliffe 2007）：
 *    按处理组与对照组分层执行确定性诚实样本分割，将完整样本划分为探索建树集 S_tr 与独立诚实估计集 S_est，
 *    仅在 S_tr 上最大化叶间异质增益平方差构建受最小臂样本量约束的 2–4 叶决策树，冻结树结构后仅在 S_est 上
 *    独立估计各细分叶条件平均处理关联效应 τ̂_l、Welch's t 标准误、Satterthwaite 自由度与 95% 置信区间，
 *    彻底杜绝同一样本重代入建树与估计所致的过拟合虚高；按 S_tr 预测分值排序在 S_est 上构建无偏 Qini 累积净增益曲线、
 *    随机投放基线面积差 AUUC、前 30% 优先预算靶向增益倍数及边际成本阈值 c 下的最优靶向干预规则 π*(x) = I(τ̂(x) > c)；
 * 2. computeConjointPartWorthAndWtp（Orme 2010; Train 2009）：
 *    对多属性正交轮廓评分或选择偏好数据执行零和效应编码（∑_l β_{a,l} = 0）与中心化连续价格回归估计（支持 HC1 与 OLS），
 *    计算全属性效用极差相对重要度 RI%（严格闭合为 100.0%），在价格效用斜率 β̂_price < -10^-6 满足向下倾斜需求律时
 *    推导属性升级边际支付意愿 WTP = -Δu / β̂_price 及多元解析 Delta 法 95% 置信区间（若 β̂_price >= -10^-6 自动触发
 *    需求斜率异常熔断保护，绝不除零外推），并基于多项 Logit 规则 P_m = exp(U_m) / ∑_r exp(U_r) 模拟多方案市场份额转移。
 *
 * 零首屏包体积冲击：运行时仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { tCritical, tTwoSided } from './inference.ts';

export const UPLIFT_DEFAULT_ALPHA = 0.05;
export const UPLIFT_DEFAULT_SPLIT_RATIO = 0.5;
export const UPLIFT_DEFAULT_MAX_LEAVES = 4;
export const UPLIFT_DEFAULT_MIN_LEAF_PER_ARM = 4;
export const UPLIFT_DEFAULT_COST_THRESHOLD = 0;

export const UPLIFT_HONEST_SPLIT_CODE = 'UPLIFT_HONEST_SPLIT_VERIFIED' as const;
export const UPLIFT_NONPOSITIVE_AUUC_WARNING = 'UPLIFT_QINI_AUUC_NONPOSITIVE' as const;
export const UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING = 'UPLIFT_NO_LEAF_EXCEEDS_COST' as const;
export const UPLIFT_SINGLE_ROOT_WARNING = 'UPLIFT_SINGLE_ROOT_NO_SPLIT' as const;

export const CONJOINT_DEFAULT_ALPHA = 0.05;
export const CONJOINT_PRICE_SLOPE_EPS = -1e-6;
export const CONJOINT_PRICE_SLOPE_WARNING = 'CONJOINT_PRICE_SLOPE_NONNEGATIVE' as const;
export const CONJOINT_LOW_FIT_WARNING = 'CONJOINT_LOW_EXPLANATORY_FIT' as const;

export type ConjointSeMode = 'hc1' | 'ols';

export type UpliftWarningCode =
  | typeof UPLIFT_NONPOSITIVE_AUUC_WARNING
  | typeof UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING
  | typeof UPLIFT_SINGLE_ROOT_WARNING;

export type ConjointWarningCode =
  | typeof CONJOINT_PRICE_SLOPE_WARNING
  | typeof CONJOINT_LOW_FIT_WARNING;

export interface HonestUpliftInput {
  readonly treatment: readonly (number | string | boolean | null | undefined)[];
  readonly outcome: readonly (number | null | undefined)[];
  readonly features: readonly (readonly (number | null | undefined)[])[];
  readonly featureLabels?: readonly string[];
  readonly treatmentLabel?: string;
  readonly outcomeLabel?: string;
  readonly splitRatio?: number;
  readonly maxLeaves?: number;
  readonly minLeafPerArm?: number;
  readonly costThreshold?: number;
  readonly alpha?: number;
  readonly caption?: string;
  readonly label?: string;
}

export interface HonestUpliftSplitCondition {
  readonly featureIndex: number;
  readonly featureLabel: string;
  readonly operator: '<=' | '>';
  readonly threshold: number;
}

export interface HonestUpliftLeafEstimate {
  readonly leafId: string;
  readonly rank: number;
  readonly ruleLabel: string;
  readonly conditions: readonly HonestUpliftSplitCondition[];
  readonly nTrainTotal: number;
  readonly nTrainTreated: number;
  readonly nTrainControl: number;
  readonly tauTrain: number;
  readonly nEstTotal: number;
  readonly nEstTreated: number;
  readonly nEstControl: number;
  readonly popShareEst: number;
  readonly meanTreatedEst: number;
  readonly meanControlEst: number;
  readonly tauEst: number;
  readonly seWelch: number;
  readonly dfSatterthwaite: number;
  readonly tStat: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly netGainAfterCost: number;
  readonly recommendTarget: boolean;
  readonly significant: boolean;
}

export interface QiniCurvePoint {
  readonly targetedFraction: number;
  readonly cumulativeGain: number;
  readonly randomBaselineGain: number;
  readonly netOverRandom: number;
  readonly leafId: string | null;
}

export interface HonestUpliftResult extends EmpiricalBooktabsExhibit {
  readonly nTotal: number;
  readonly nValid: number;
  readonly excludedMissingCount: number;
  readonly nTrain: number;
  readonly nTrainTreated: number;
  readonly nTrainControl: number;
  readonly nEst: number;
  readonly nEstTreated: number;
  readonly nEstControl: number;
  readonly featureCount: number;
  readonly splitRatio: number;
  readonly maxLeaves: number;
  readonly leafCount: number;
  readonly minLeafPerArmUsed: number;
  readonly costThreshold: number;
  readonly alpha: number;
  readonly treatmentLabel: string;
  readonly outcomeLabel: string;
  readonly featureLabels: readonly string[];
  readonly verificationCode: typeof UPLIFT_HONEST_SPLIT_CODE;
  readonly honestSplitVerified: true;
  readonly overallAteTrain: number;
  readonly overallAteEst: number;
  readonly seOverallAteEst: number;
  readonly auuc: number;
  readonly qiniAt30: number;
  readonly randomAt30: number;
  readonly top30IncrementalGain: number;
  readonly top30AvgTau: number;
  readonly top30Lift: number;
  readonly top30UpliftGain: number;
  readonly targetedPopShare: number;
  readonly targetedLeafCount: number;
  readonly policyNetValue: number;
  readonly treatAllNetValue: number;
  readonly policyGainOverTreatAll: number;
  readonly leaves: readonly HonestUpliftLeafEstimate[];
  readonly qiniCurve: readonly QiniCurvePoint[];
  readonly nonCausalInterpretation: string;
}

export interface ConjointAttributeColumnInput {
  readonly name: string;
  readonly values: readonly (string | number | null | undefined)[];
  readonly levels?: readonly string[];
  readonly referenceLevel?: string;
}

export interface ConjointProfileScenarioInput {
  readonly name: string;
  readonly role?: 'baseline' | 'balanced' | 'improved' | 'custom';
  readonly attributeLevels: Readonly<Record<string, string>>;
  readonly price: number;
}

export interface ConjointPartWorthInput {
  readonly outcome: readonly (number | null | undefined)[];
  readonly attributes: readonly ConjointAttributeColumnInput[];
  readonly price: readonly (number | null | undefined)[];
  readonly scenarios?: readonly ConjointProfileScenarioInput[];
  readonly seMode?: ConjointSeMode;
  readonly alpha?: number;
  readonly outcomeLabel?: string;
  readonly priceLabel?: string;
  readonly currencyUnit?: string;
  readonly caption?: string;
  readonly label?: string;
}

export interface ConjointLevelPartWorth {
  readonly attributeIndex: number;
  readonly attributeName: string;
  readonly levelIndex: number;
  readonly levelLabel: string;
  readonly isReference: boolean;
  readonly isEffectBaseRow: boolean;
  readonly count: number;
  readonly partWorth: number;
  readonly sePartWorth: number;
  readonly tStat: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly deltaFromRef: number;
  readonly wtp: number | null;
  readonly seWtp: number | null;
  readonly ciLowerWtp: number | null;
  readonly ciUpperWtp: number | null;
}

export interface ConjointAttributeImportance {
  readonly attributeName: string;
  readonly isPrice: boolean;
  readonly levelCount: number;
  readonly utilityRange: number;
  readonly relativeImportancePct: number;
  readonly nonPriceImportancePct: number | null;
  readonly bestLevel: string;
  readonly worstLevel: string;
}

export interface ConjointMarketScenarioShare {
  readonly scenarioName: string;
  readonly role: 'baseline' | 'balanced' | 'improved' | 'custom';
  readonly attributeLevels: Readonly<Record<string, string>>;
  readonly price: number;
  readonly predictedUtility: number;
  readonly shareRatio: number;
  readonly sharePct: number;
}

export interface ConjointPartWorthResult extends EmpiricalBooktabsExhibit {
  readonly nTotal: number;
  readonly nValid: number;
  readonly excludedMissingCount: number;
  readonly parameterCount: number;
  readonly dfResidual: number;
  readonly seMode: ConjointSeMode;
  readonly alpha: number;
  readonly rSquared: number;
  readonly adjRSquared: number;
  readonly outcomeLabel: string;
  readonly priceLabel: string;
  readonly currencyUnit: string;
  readonly interceptAtMeanPrice: number;
  readonly interceptRaw: number;
  readonly meanPrice: number;
  readonly minPrice: number;
  readonly maxPrice: number;
  readonly priceSlope: number;
  readonly sePriceSlope: number;
  readonly tPriceSlope: number;
  readonly pPriceSlope: number;
  readonly ciLowerPriceSlope: number;
  readonly ciUpperPriceSlope: number;
  readonly priceSlopeValid: boolean;
  readonly wtpValid: boolean;
  readonly totalUtilityRange: number;
  readonly attributeImportance: readonly ConjointAttributeImportance[];
  readonly levelPartWorths: readonly ConjointLevelPartWorth[];
  readonly marketScenarios: readonly ConjointMarketScenarioShare[];
  readonly marketShares: {
    readonly baseline: number;
    readonly balanced: number;
    readonly improved: number;
    readonly netGainPct: number;
  };
  readonly nonCausalInterpretation: string;
}

export interface QuickUpliftSurveyOptions {
  readonly columnLabels?: Readonly<Record<string, string>>;
  readonly missingCodes?: readonly string[];
  readonly treatmentCol?: number;
  readonly outcomeCol?: number;
  readonly featureCols?: readonly number[];
  readonly costThreshold?: number;
  readonly maxLeaves?: number;
}

export interface QuickUpliftSurveySummary {
  readonly nValid: number;
  readonly treatmentCol: number;
  readonly outcomeCol: number;
  readonly featureCols: number[];
  readonly treatmentLabel: string;
  readonly outcomeLabel: string;
  readonly featureLabels: string[];
  readonly dichotomizedTreatment: boolean;
  readonly uplift: HonestUpliftResult;
  readonly auuc: number;
  readonly top30Lift: number;
  readonly auucBadgeText: string;
  readonly top30BadgeText: string;
  readonly summaryText: string;
  readonly booktabsMarkdown: string;
}

export interface SimulateConjointAttributeSpec {
  readonly name: string;
  readonly levels: readonly string[];
}

export interface SimulateConjointSpec {
  readonly attributes?: readonly SimulateConjointAttributeSpec[];
  readonly priceLevels?: readonly number[];
  readonly seed?: number;
  readonly respondents?: number;
  readonly outcomeLabel?: string;
  readonly priceLabel?: string;
  readonly currencyUnit?: string;
}

export interface QuickConjointSimulationSummary {
  readonly simulated: boolean;
  readonly nProfiles: number;
  readonly attributes: readonly ConjointAttributeImportance[];
  readonly relativeImportance: readonly {
    readonly name: string;
    readonly isPrice: boolean;
    readonly utilityRange: number;
    readonly riPct: number;
  }[];
  readonly wtpRows: readonly ConjointLevelPartWorth[];
  readonly priceSlope: number;
  readonly priceSlopeValid: boolean;
  readonly marketShares: {
    readonly baseline: number;
    readonly balanced: number;
    readonly improved: number;
    readonly netGainPct: number;
  };
  readonly marketScenarios: readonly ConjointMarketScenarioShare[];
  readonly headers: string[];
  readonly rows: string[][];
  readonly note: string;
  readonly caption: string;
  readonly markdown: string;
  readonly booktabsMarkdown: string;
  readonly summaryText: string;
  readonly conjoint: ConjointPartWorthResult;
}

// ============================================================================
// Internal Pure Linear Algebra & Sanitization Utilities
// ============================================================================

function cleanText(raw: string | undefined, fallback: string): string {
  const s = (raw ?? '')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f{}]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\|/gu, '｜')
    .replace(/\r?\n/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return s || fallback;
}

function formatNum(v: number, digits = 4): string {
  if (!Number.isFinite(v)) return '—';
  const z = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return z.toFixed(digits);
}

function formatSignedPct(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—';
  const z = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return `${z >= 0 ? '+' : ''}${z.toFixed(digits)}%`;
}

function meanOf(xs: readonly number[]): number {
  if (xs.length === 0) return 0;
  let s = 0;
  for (let i = 0; i < xs.length; i += 1) s += xs[i];
  return s / xs.length;
}

function sampleVarOf(xs: readonly number[], mu?: number): number {
  if (xs.length <= 1) return 0;
  const m = mu ?? meanOf(xs);
  let sq = 0;
  for (let i = 0; i < xs.length; i += 1) {
    const d = xs[i] - m;
    sq += d * d;
  }
  return sq / (xs.length - 1);
}

function invertSymmetricMatrix(mat: readonly (readonly number[])[]): number[][] {
  const p = mat.length;
  // Normalize the Gram matrix so rank detection is independent of price units.
  const scales = mat.map((row, i) => Math.sqrt(row[i]));
  if (scales.some(scale => scale === 0)) {
    throw new Error('联合分析设计矩阵存在严格多重共线性，请检查属性水平组合是否正交或样本是否充足。');
  }
  const aug: number[][] = Array.from({ length: p }, (_, r) => {
    const row = new Array<number>(2 * p).fill(0);
    for (let c = 0; c < p; c += 1) {
      row[c] = mat[r][c] / scales[r] / scales[c];
    }
    row[p + r] = 1;
    return row;
  });

  for (let col = 0; col < p; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < p; r += 1) {
      const cand = Math.abs(aug[r][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-12) {
      throw new Error('联合分析设计矩阵存在严格多重共线性，请检查属性水平组合是否正交或样本是否充足。');
    }
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const piv = aug[col][col];
    for (let c = 0; c < 2 * p; c += 1) aug[col][c] /= piv;
    for (let r = 0; r < p; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (Math.abs(factor) < 1e-18) continue;
      for (let c = 0; c < 2 * p; c += 1) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  return Array.from({ length: p }, (_, r) =>
    aug[r].slice(p).map((value, c) => value / scales[r] / scales[c]),
  );
}

interface OlsFitResult {
  readonly beta: number[];
  readonly cov: number[][];
  readonly rSquared: number;
  readonly adjRSquared: number;
  readonly dfResidual: number;
}

function fitLinearOls(
  designX: readonly (readonly number[])[],
  y: readonly number[],
  seMode: ConjointSeMode,
): OlsFitResult {
  const n = y.length;
  const p = designX[0]?.length ?? 0;
  if (n <= p + 1 || p === 0) {
    throw new Error('有效样本量低于模型自由度下限，无法稳健估计分值效用回归参数。');
  }

  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);
  for (let i = 0; i < n; i += 1) {
    const xi = designX[i];
    const yi = y[i];
    for (let j = 0; j < p; j += 1) {
      const xij = xi[j];
      xty[j] += xij * yi;
      for (let k = j; k < p; k += 1) {
        xtx[j][k] += xij * xi[k];
      }
    }
  }
  for (let j = 0; j < p; j += 1) {
    for (let k = 0; k < j; k += 1) xtx[j][k] = xtx[k][j];
  }

  const xtxInv = invertSymmetricMatrix(xtx);
  const beta = new Array<number>(p).fill(0);
  for (let j = 0; j < p; j += 1) {
    let s = 0;
    for (let k = 0; k < p; k += 1) s += xtxInv[j][k] * xty[k];
    beta[j] = s;
  }

  const yMean = meanOf(y);
  let rss = 0;
  let tss = 0;
  const residuals = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i += 1) {
    const xi = designX[i];
    let yHat = 0;
    for (let j = 0; j < p; j += 1) yHat += xi[j] * beta[j];
    const e = y[i] - yHat;
    residuals[i] = e;
    rss += e * e;
    const dy = y[i] - yMean;
    tss += dy * dy;
  }

  const dfResidual = Math.max(n - p, 1);
  const rSquared = tss > 1e-14 ? Math.max(0, Math.min(1, 1 - rss / tss)) : 0;
  const adjRSquared =
    n > p + 1 && tss > 1e-14 ? Math.max(-1, 1 - (1 - rSquared) * ((n - 1) / dfResidual)) : rSquared;

  const cov: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  if (seMode === 'ols') {
    const sigma2 = rss / dfResidual;
    for (let j = 0; j < p; j += 1) {
      for (let k = 0; k < p; k += 1) cov[j][k] = sigma2 * xtxInv[j][k];
    }
  } else {
    const hc1Scale = n / dfResidual;
    const meat: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let i = 0; i < n; i += 1) {
      const e2 = residuals[i] * residuals[i];
      const xi = designX[i];
      for (let j = 0; j < p; j += 1) {
        const wj = e2 * xi[j];
        for (let k = j; k < p; k += 1) {
          meat[j][k] += wj * xi[k];
        }
      }
    }
    for (let j = 0; j < p; j += 1) {
      for (let k = 0; k < j; k += 1) meat[j][k] = meat[k][j];
    }
    const left: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    for (let j = 0; j < p; j += 1) {
      for (let k = 0; k < p; k += 1) {
        let s = 0;
        for (let m = 0; m < p; m += 1) s += xtxInv[j][m] * meat[m][k];
        left[j][k] = s;
      }
    }
    for (let j = 0; j < p; j += 1) {
      for (let k = 0; k < p; k += 1) {
        let s = 0;
        for (let m = 0; m < p; m += 1) s += left[j][m] * xtxInv[k][m];
        cov[j][k] = hc1Scale * s;
      }
    }
  }

  return { beta, cov, rSquared, adjRSquared, dfResidual };
}

function quadForm(vec: readonly number[], cov: readonly (readonly number[])[]): number {
  let total = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const vi = vec[i];
    if (vi === 0) continue;
    for (let j = 0; j < vec.length; j += 1) {
      total += vi * cov[i][j] * vec[j];
    }
  }
  return Math.max(0, total);
}

// ============================================================================
// Method 23: Athey–Imbens Honest Sample-Splitting Uplift Tree & Qini Curve
// ============================================================================

interface ValidUpliftRow {
  readonly w: 0 | 1;
  readonly y: number;
  readonly x: readonly number[];
}

interface TreeLeafDraft {
  readonly trainIndices: number[];
  readonly estIndices: number[];
  readonly conditions: HonestUpliftSplitCondition[];
}

function computeArmStats(rows: readonly ValidUpliftRow[], indices: readonly number[]): {
  n1: number;
  n0: number;
  mean1: number;
  mean0: number;
  var1: number;
  var0: number;
  tau: number;
} {
  const y1: number[] = [];
  const y0: number[] = [];
  for (let i = 0; i < indices.length; i += 1) {
    const r = rows[indices[i]];
    if (r.w === 1) y1.push(r.y);
    else y0.push(r.y);
  }
  const n1 = y1.length;
  const n0 = y0.length;
  const mean1 = meanOf(y1);
  const mean0 = meanOf(y0);
  const var1 = sampleVarOf(y1, mean1);
  const var0 = sampleVarOf(y0, mean0);
  return {
    n1,
    n0,
    mean1,
    mean0,
    var1,
    var0,
    tau: mean1 - mean0,
  };
}

function welchStatsFromArms(
  n1: number,
  n0: number,
  mean1: number,
  mean0: number,
  var1: number,
  var0: number,
  alpha: number,
): {
  tau: number;
  se: number;
  df: number;
  tStat: number;
  pValue: number;
  ciLower: number;
  ciUpper: number;
} {
  const tau = mean1 - mean0;
  const v1 = n1 > 0 ? var1 / n1 : 0;
  const v0 = n0 > 0 ? var0 / n0 : 0;
  const vSum = v1 + v0;
  const fallbackDf = Math.max(n1 + n0 - 2, 1);
  if (vSum <= 1e-16) {
    return {
      tau,
      se: 0,
      df: fallbackDf,
      tStat: 0,
      pValue: 1,
      ciLower: tau,
      ciUpper: tau,
    };
  }
  const se = Math.sqrt(vSum);
  const denom =
    (n1 > 1 ? (v1 * v1) / (n1 - 1) : 0) + (n0 > 1 ? (v0 * v0) / (n0 - 1) : 0);
  const df = denom > 1e-24 ? Math.max(1, (vSum * vSum) / denom) : fallbackDf;
  const tStat = tau / se;
  const pValue = tTwoSided(Math.abs(tStat), df);
  const crit = tCritical(alpha, df);
  return {
    tau,
    se,
    df,
    tStat,
    pValue,
    ciLower: tau - crit * se,
    ciUpper: tau + crit * se,
  };
}

function candidateThresholdsForFeature(
  rows: readonly ValidUpliftRow[],
  trainIndices: readonly number[],
  featureIndex: number,
): number[] {
  const vals = trainIndices.map(idx => rows[idx].x[featureIndex]).sort((a, b) => a - b);
  const unique: number[] = [];
  for (let i = 0; i < vals.length; i += 1) {
    if (unique.length === 0 || vals[i] - unique[unique.length - 1] > 1e-12) {
      unique.push(vals[i]);
    }
  }
  if (unique.length <= 1) return [];
  const midpoints: number[] = [];
  for (let i = 0; i < unique.length - 1; i += 1) {
    midpoints.push(0.5 * (unique[i] + unique[i + 1]));
  }
  if (midpoints.length <= 16) return midpoints;
  const selected: number[] = [];
  for (let g = 0; g < 16; g += 1) {
    const idx = Math.floor((g * (midpoints.length - 1)) / 15);
    if (selected.length === 0 || midpoints[idx] - selected[selected.length - 1] > 1e-12) {
      selected.push(midpoints[idx]);
    }
  }
  return selected;
}

function formatRuleConditions(conditions: readonly HonestUpliftSplitCondition[]): string {
  if (conditions.length === 0) return '全样本根群组';
  return conditions
    .map(c => `${c.featureLabel} ${c.operator} ${formatNum(c.threshold, 3)}`)
    .join(' 且 ');
}

function parseBinaryTreatmentVector(
  raw: readonly (number | string | boolean | null | undefined)[],
): (0 | 1 | null)[] {
  const cleaned: (string | number | null)[] = raw.map(v => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v).trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : s;
  });

  const nonNull = cleaned.filter((v): v is string | number => v !== null);
  const distinctNums = Array.from(
    new Set(nonNull.filter((v): v is number => typeof v === 'number')),
  ).sort((a, b) => a - b);

  if (distinctNums.length === 2 && distinctNums.length === new Set(nonNull.map(String)).size) {
    const hi = distinctNums[1];
    return cleaned.map(v => (v === null ? null : v === hi ? 1 : 0));
  }

  const distinctStrs = Array.from(new Set(nonNull.map(v => String(v)))).sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  if (distinctStrs.length !== 2) {
    throw new Error(
      `异质性增益树要求干预分组列恰好包含 2 个非缺失水平（如 0 与 1），当前识别到 ${distinctStrs.length} 个水平。`,
    );
  }
  const hiStr = distinctStrs[1];
  return cleaned.map(v => (v === null ? null : String(v) === hiStr ? 1 : 0));
}

export function computeHonestPolicyTreeUplift(input: HonestUpliftInput): HonestUpliftResult {
  const nTotal = input.outcome.length;
  if (input.treatment.length !== nTotal) {
    throw new Error('干预分组列与结果变量列长度不一致，无法执行诚实样本分割增益树估计。');
  }
  if (!Array.isArray(input.features) || input.features.length < 1) {
    throw new Error('诚实样本分割异质性增益树至少需要 1 个协变量特征列。');
  }
  if (input.features.length > 20) {
    throw new Error('诚实样本分割异质性增益树单次最多支持 20 个协变量特征列。');
  }
  const K = input.features.length;
  for (let k = 0; k < K; k += 1) {
    if (input.features[k].length !== nTotal) {
      throw new Error(`第 ${k + 1} 个协变量特征列长度与结果变量列不一致。`);
    }
  }

  const alpha = input.alpha ?? UPLIFT_DEFAULT_ALPHA;
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 0.5) {
    throw new Error('显著性水平 alpha 必须位于开区间 (0, 0.5) 内。');
  }
  const splitRatio = Math.min(0.7, Math.max(0.3, input.splitRatio ?? UPLIFT_DEFAULT_SPLIT_RATIO));
  const maxLeaves = Math.min(
    4,
    Math.max(2, Math.floor(input.maxLeaves ?? UPLIFT_DEFAULT_MAX_LEAVES)),
  );
  const requestedMinArm = Math.max(
    2,
    Math.floor(input.minLeafPerArm ?? UPLIFT_DEFAULT_MIN_LEAF_PER_ARM),
  );
  const costThreshold = Number.isFinite(input.costThreshold)
    ? Number(input.costThreshold)
    : UPLIFT_DEFAULT_COST_THRESHOLD;

  const treatmentLabel = cleanText(input.treatmentLabel, '干预方案');
  const outcomeLabel = cleanText(input.outcomeLabel, '目标结果');
  const featureLabels = Array.from({ length: K }, (_, k) =>
    cleanText(input.featureLabels?.[k], `特征 ${k + 1}`),
  );

  // Screen row-wise complete records BEFORE validating binary treatment levels
  const preValidIndices: number[] = [];
  for (let i = 0; i < nTotal; i += 1) {
    const tRaw = input.treatment[i];
    const yRaw = input.outcome[i];
    if (
      tRaw === null ||
      tRaw === undefined ||
      (typeof tRaw === 'string' && tRaw.trim() === '') ||
      (typeof tRaw === 'number' && !Number.isFinite(tRaw))
    ) {
      continue;
    }
    if (typeof yRaw !== 'number' || !Number.isFinite(yRaw)) continue;
    let featOk = true;
    for (let k = 0; k < K; k += 1) {
      const fk = input.features[k][i];
      if (typeof fk !== 'number' || !Number.isFinite(fk)) {
        featOk = false;
        break;
      }
    }
    if (featOk) preValidIndices.push(i);
  }

  if (preValidIndices.length < 24) {
    throw new Error(
      `逐行剔除缺失值后有效完整案例不足 24 行（当前 n = ${preValidIndices.length}），无法同时支撑探索建树集与独立诚实估计集。`,
    );
  }

  const parsedW = parseBinaryTreatmentVector(preValidIndices.map(i => input.treatment[i]));
  const validRows: ValidUpliftRow[] = [];
  for (let idx = 0; idx < preValidIndices.length; idx += 1) {
    const orig = preValidIndices[idx];
    const w = parsedW[idx];
    if (w === null) continue;
    validRows.push({
      w,
      y: Number(input.outcome[orig]),
      x: Array.from({ length: K }, (_, k) => Number(input.features[k][orig])),
    });
  }

  const nValid = validRows.length;
  const excludedMissingCount = nTotal - nValid;
  if (nValid < 24) {
    throw new Error(`有效完整样本不足 24 行（当前 n = ${nValid}），无法执行诚实样本分割估计。`);
  }

  const treatedPool: number[] = [];
  const controlPool: number[] = [];
  const allY: number[] = [];
  for (let i = 0; i < nValid; i += 1) {
    allY.push(validRows[i].y);
    if (validRows[i].w === 1) treatedPool.push(i);
    else controlPool.push(i);
  }

  if (treatedPool.length < 8 || controlPool.length < 8) {
    throw new Error(
      `诚实样本分割要求处理组与对照组各自至少包含 8 个有效观测（当前处理组 ${treatedPool.length} 行，对照组 ${controlPool.length} 行）。`,
    );
  }
  const sdY = Math.sqrt(sampleVarOf(allY));
  if (sdY <= 1e-12) {
    throw new Error('结果变量在有效样本中方差为零，无法识别异质性处理关联效应。');
  }

  // Deterministic stratified honest split within W=1 and W=0 separately
  const trainIndices: number[] = [];
  const estIndices: number[] = [];
  const isHalfSplit = Math.abs(splitRatio - 0.5) < 1e-9;

  const assignArm = (pool: readonly number[]) => {
    for (let m = 0; m < pool.length; m += 1) {
      const goTrain = isHalfSplit
        ? m % 2 === 0
        : Math.floor((m + 1) * splitRatio + 1e-12) > Math.floor(m * splitRatio + 1e-12);
      if (goTrain) trainIndices.push(pool[m]);
      else estIndices.push(pool[m]);
    }
  };
  assignArm(treatedPool);
  assignArm(controlPool);
  trainIndices.sort((a, b) => a - b);
  estIndices.sort((a, b) => a - b);

  const rootTrainStats = computeArmStats(validRows, trainIndices);
  const rootEstStats = computeArmStats(validRows, estIndices);
  const overallWelchEst = welchStatsFromArms(
    rootEstStats.n1,
    rootEstStats.n0,
    rootEstStats.mean1,
    rootEstStats.mean0,
    rootEstStats.var1,
    rootEstStats.var0,
    alpha,
  );

  // Best-first greedy honest tree construction on S_tr with arm sample-size guard on S_tr and S_est covariates
  const findBestSplitForLeaf = (
    leaf: TreeLeafDraft,
    minArm: number,
  ): {
    gain: number;
    featureIndex: number;
    threshold: number;
    leftLeaf: TreeLeafDraft;
    rightLeaf: TreeLeafDraft;
  } | null => {
    const parentStats = computeArmStats(validRows, leaf.trainIndices);
    const parentN = leaf.trainIndices.length;
    if (parentN < 4 * minArm) return null;
    const parentScore = parentN * parentStats.tau * parentStats.tau;

    let best: {
      gain: number;
      featureIndex: number;
      threshold: number;
      leftLeaf: TreeLeafDraft;
      rightLeaf: TreeLeafDraft;
    } | null = null;

    for (let k = 0; k < K; k += 1) {
      const thresholds = candidateThresholdsForFeature(validRows, leaf.trainIndices, k);
      for (let ti = 0; ti < thresholds.length; ti += 1) {
        const thr = thresholds[ti];
        const trLeft: number[] = [];
        const trRight: number[] = [];
        let trL1 = 0;
        let trL0 = 0;
        let trR1 = 0;
        let trR0 = 0;
        for (let i = 0; i < leaf.trainIndices.length; i += 1) {
          const idx = leaf.trainIndices[i];
          const r = validRows[idx];
          if (r.x[k] <= thr) {
            trLeft.push(idx);
            if (r.w === 1) trL1 += 1;
            else trL0 += 1;
          } else {
            trRight.push(idx);
            if (r.w === 1) trR1 += 1;
            else trR0 += 1;
          }
        }
        if (trL1 < minArm || trL0 < minArm || trR1 < minArm || trR0 < minArm) continue;

        const estLeft: number[] = [];
        const estRight: number[] = [];
        let estL1 = 0;
        let estL0 = 0;
        let estR1 = 0;
        let estR0 = 0;
        for (let i = 0; i < leaf.estIndices.length; i += 1) {
          const idx = leaf.estIndices[i];
          const r = validRows[idx];
          if (r.x[k] <= thr) {
            estLeft.push(idx);
            if (r.w === 1) estL1 += 1;
            else estL0 += 1;
          } else {
            estRight.push(idx);
            if (r.w === 1) estR1 += 1;
            else estR0 += 1;
          }
        }
        if (estL1 < minArm || estL0 < minArm || estR1 < minArm || estR0 < minArm) continue;

        const leftStats = computeArmStats(validRows, trLeft);
        const rightStats = computeArmStats(validRows, trRight);
        const gain =
          trLeft.length * leftStats.tau * leftStats.tau +
          trRight.length * rightStats.tau * rightStats.tau -
          parentScore;

        if (gain > 1e-12 && (best === null || gain > best.gain + 1e-12)) {
          best = {
            gain,
            featureIndex: k,
            threshold: thr,
            leftLeaf: {
              trainIndices: trLeft,
              estIndices: estLeft,
              conditions: [
                ...leaf.conditions,
                {
                  featureIndex: k,
                  featureLabel: featureLabels[k],
                  operator: '<=',
                  threshold: thr,
                },
              ],
            },
            rightLeaf: {
              trainIndices: trRight,
              estIndices: estRight,
              conditions: [
                ...leaf.conditions,
                {
                  featureIndex: k,
                  featureLabel: featureLabels[k],
                  operator: '>',
                  threshold: thr,
                },
              ],
            },
          };
        }
      }
    }
    return best;
  };

  let minLeafPerArmUsed = requestedMinArm;
  let drafts: TreeLeafDraft[] = [
    {
      trainIndices,
      estIndices,
      conditions: [],
    },
  ];

  // Try requested minLeafPerArm; if root cannot split at all and requestedMinArm > 2, relax to 2
  let firstSplit = findBestSplitForLeaf(drafts[0], minLeafPerArmUsed);
  if (firstSplit === null && minLeafPerArmUsed > 2) {
    const relaxed = findBestSplitForLeaf(drafts[0], 2);
    if (relaxed !== null) {
      minLeafPerArmUsed = 2;
      firstSplit = relaxed;
    }
  }

  if (firstSplit !== null) {
    drafts = [firstSplit.leftLeaf, firstSplit.rightLeaf];
    while (drafts.length < maxLeaves) {
      let bestLeafIdx = -1;
      let bestSplit: ReturnType<typeof findBestSplitForLeaf> = null;
      for (let li = 0; li < drafts.length; li += 1) {
        const cand = findBestSplitForLeaf(drafts[li], minLeafPerArmUsed);
        if (cand !== null && (bestSplit === null || cand.gain > bestSplit.gain + 1e-12)) {
          bestSplit = cand;
          bestLeafIdx = li;
        }
      }
      if (bestSplit === null || bestLeafIdx < 0) break;
      drafts.splice(bestLeafIdx, 1, bestSplit.leftLeaf, bestSplit.rightLeaf);
    }
  }

  // Freeze tree and evaluate honest leaf estimates strictly on S_est, ordered by S_tr predicted uplift descending!
  const evaluatedDrafts = drafts.map((d, origIdx) => {
    const tr = computeArmStats(validRows, d.trainIndices);
    const est = computeArmStats(validRows, d.estIndices);
    const welch = welchStatsFromArms(
      est.n1,
      est.n0,
      est.mean1,
      est.mean0,
      est.var1,
      est.var0,
      alpha,
    );
    return {
      origIdx,
      draft: d,
      tr,
      est,
      welch,
    };
  });

  evaluatedDrafts.sort((a, b) => {
    if (Math.abs(b.tr.tau - a.tr.tau) > 1e-12) return b.tr.tau - a.tr.tau;
    return a.origIdx - b.origIdx;
  });

  const nEst = estIndices.length;
  const leaves: HonestUpliftLeafEstimate[] = evaluatedDrafts.map((item, idx) => {
    const rank = idx + 1;
    const leafId = `L${rank}`;
    const popShareEst = item.draft.estIndices.length / nEst;
    const netGainAfterCost = item.welch.tau - costThreshold;
    const recommendTarget = item.welch.tau > costThreshold;
    return {
      leafId,
      rank,
      ruleLabel: formatRuleConditions(item.draft.conditions),
      conditions: item.draft.conditions,
      nTrainTotal: item.draft.trainIndices.length,
      nTrainTreated: item.tr.n1,
      nTrainControl: item.tr.n0,
      tauTrain: item.tr.tau,
      nEstTotal: item.draft.estIndices.length,
      nEstTreated: item.est.n1,
      nEstControl: item.est.n0,
      popShareEst,
      meanTreatedEst: item.est.mean1,
      meanControlEst: item.est.mean0,
      tauEst: item.welch.tau,
      seWelch: item.welch.se,
      dfSatterthwaite: item.welch.df,
      tStat: item.welch.tStat,
      pValue: item.welch.pValue,
      ciLower: item.welch.ciLower,
      ciUpper: item.welch.ciUpper,
      netGainAfterCost,
      recommendTarget,
      significant: item.welch.pValue < alpha,
    };
  });

  // Exact piecewise-linear Qini curve on S_est ranked by frozen S_tr scores
  const knotFractions: number[] = [0];
  const knotGains: number[] = [0];
  const knotLeafIds: (string | null)[] = [null];
  let cumShare = 0;
  let cumGain = 0;
  for (let i = 0; i < leaves.length; i += 1) {
    cumShare += leaves[i].popShareEst;
    cumGain += leaves[i].popShareEst * leaves[i].tauEst;
    knotFractions.push(i === leaves.length - 1 ? 1 : cumShare);
    knotGains.push(cumGain);
    knotLeafIds.push(leaves[i].leafId);
  }
  const totalQiniEndpoint = knotGains[knotGains.length - 1];

  const evalQiniAt = (p: number): { q: number; leafId: string | null } => {
    if (p <= 0) return { q: 0, leafId: null };
    if (p >= 1) return { q: totalQiniEndpoint, leafId: knotLeafIds[knotLeafIds.length - 1] };
    for (let seg = 1; seg < knotFractions.length; seg += 1) {
      const p0 = knotFractions[seg - 1];
      const p1 = knotFractions[seg];
      if (p <= p1 + 1e-12) {
        const span = Math.max(p1 - p0, 1e-12);
        const w = Math.min(1, Math.max(0, (p - p0) / span));
        return {
          q: knotGains[seg - 1] + w * (knotGains[seg] - knotGains[seg - 1]),
          leafId: knotLeafIds[seg],
        };
      }
    }
    return { q: totalQiniEndpoint, leafId: knotLeafIds[knotLeafIds.length - 1] };
  };

  // Exact trapezoidal AUUC over leaf segments
  let areaUnderQini = 0;
  for (let seg = 1; seg < knotFractions.length; seg += 1) {
    const dp = knotFractions[seg] - knotFractions[seg - 1];
    areaUnderQini += 0.5 * (knotGains[seg - 1] + knotGains[seg]) * dp;
  }
  const auuc = areaUnderQini - 0.5 * totalQiniEndpoint;

  // Build merged sorted grid (deciles 0.0..1.0 + exact leaf knots) for smooth Plot #25 rendering
  const rawGrid = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, ...knotFractions].sort(
    (a, b) => a - b,
  );
  const uniqueGrid: number[] = [];
  for (let i = 0; i < rawGrid.length; i += 1) {
    if (uniqueGrid.length === 0 || rawGrid[i] - uniqueGrid[uniqueGrid.length - 1] > 1e-9) {
      uniqueGrid.push(rawGrid[i]);
    }
  }
  const qiniCurve: QiniCurvePoint[] = uniqueGrid.map(p => {
    const { q, leafId } = evalQiniAt(p);
    const r = p * totalQiniEndpoint;
    return {
      targetedFraction: p,
      cumulativeGain: q,
      randomBaselineGain: r,
      netOverRandom: q - r,
      leafId,
    };
  });

  const qiniAt30 = evalQiniAt(0.3).q;
  const randomAt30 = 0.3 * totalQiniEndpoint;
  const top30IncrementalGain = qiniAt30 - randomAt30;
  const top30AvgTau = qiniAt30 / 0.3;
  const top30Lift =
    totalQiniEndpoint > 1e-6
      ? top30AvgTau / totalQiniEndpoint
      : top30AvgTau > 0
        ? 1 + top30AvgTau / Math.max(sdY, 1e-6)
        : 0;

  let targetedPopShare = 0;
  let targetedLeafCount = 0;
  let policyNetValue = 0;
  for (let i = 0; i < leaves.length; i += 1) {
    if (leaves[i].recommendTarget) {
      targetedLeafCount += 1;
      targetedPopShare += leaves[i].popShareEst;
      policyNetValue += leaves[i].popShareEst * leaves[i].netGainAfterCost;
    }
  }
  const treatAllNetValue = totalQiniEndpoint - costThreshold;
  const policyGainOverTreatAll = policyNetValue - treatAllNetValue;

  const warnings: string[] = [];
  const warningCodes: UpliftWarningCode[] = [];
  if (leaves.length < 2) {
    warningCodes.push(UPLIFT_SINGLE_ROOT_WARNING);
    warnings.push(
      `探索建树集在最小叶臂样本量约束（每臂 >= ${minLeafPerArmUsed}）下未识别出显著异质切分点，当前退化为单根群体估计，不建议实施差异化靶向分层。`,
    );
  }
  if (auuc <= 0) {
    warningCodes.push(UPLIFT_NONPOSITIVE_AUUC_WARNING);
    warnings.push(
      `独立诚实估计集上 Qini 累积净增益面积 AUUC = ${formatNum(auuc, 4)} <= 0，分层排序相较随机投放未展现正向靶向增益，应放弃高成本差异化补贴扩面。`,
    );
  }
  if (targetedLeafCount === 0) {
    warningCodes.push(UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING);
    warnings.push(
      `在边际投放成本阈值 c = ${formatNum(costThreshold, 4)} 下，全部细分叶节点的诚实净增益均未超过成本线，最优预算配置为暂缓普发干预并重新优化触达触点。`,
    );
  }

  const caption = cleanText(
    input.caption,
    `表 诚实样本分割异质性增益树与 Qini 靶向净收益评估结果（${treatmentLabel}对${outcomeLabel}）`,
  );
  const headers = [
    '细分群组与规则',
    '诚实集样本占比',
    '探索集 τ̂_tr',
    '诚实集 τ̂_est（SE）',
    '95% 置信区间',
    "Welch's t（p 值）",
    '策略建议',
  ];

  const rows: string[][] = leaves.map(lf => [
    `${lf.leafId}：${lf.ruleLabel}`,
    `${(lf.popShareEst * 100).toFixed(1)}%（n = ${lf.nEstTotal}）`,
    formatNum(lf.tauTrain, 4),
    `${formatNum(lf.tauEst, 4)}（${formatNum(lf.seWelch, 4)}）`,
    `(${formatNum(lf.ciLower, 4)}, ${formatNum(lf.ciUpper, 4)})`,
    `${formatNum(lf.tStat, 2)}（${formatEmpiricalP(lf.pValue, false)}）`,
    lf.recommendTarget
      ? `优先靶向（净值 +${formatNum(lf.netGainAfterCost, 4)}）`
      : `暂缓投放（净值 ${formatNum(lf.netGainAfterCost, 4)}）`,
  ]);

  rows.push([
    '诚实估计集总体基线与靶向指标',
    `100.0%（n = ${nEst}）`,
    formatNum(rootTrainStats.tau, 4),
    `${formatNum(totalQiniEndpoint, 4)}（${formatNum(overallWelchEst.se, 4)}）`,
    `AUUC = ${formatNum(auuc, 4)}`,
    `前30%增益 ${formatNum(top30Lift, 2)} 倍`,
    `覆盖 ${(targetedPopShare * 100).toFixed(1)}% 群体`,
  ]);

  const note = `采用 Athey–Imbens 分层诚实样本分割规程，探索建树集 n_tr = ${trainIndices.length}（处理组 ${rootTrainStats.n1}，对照组 ${rootTrainStats.n0}），独立诚实估计集 n_est = ${nEst}（处理组 ${rootEstStats.n1}，对照组 ${rootEstStats.n0}），每叶每臂最小样本下限为 ${minLeafPerArmUsed}，边际投放成本阈值 c = ${formatNum(costThreshold, 4)}，组间检验采用 Welch's t 与 Satterthwaite 自由度。`;

  const topLeaf = leaves[0];
  const nonCausalInterpretation =
    auuc > 0 && targetedLeafCount > 0
      ? `基于分层诚实样本分割规程（探索建树集 n_tr = ${trainIndices.length}，独立估计集 n_est = ${nEst}），模型识别出 ${leaves.length} 个异质性响应群组，独立估计集 Qini 累积净增益面积 AUUC = ${formatNum(auuc, 4)} > 0，优先覆盖前 30% 目标人群可实现总体随机基线 ${formatNum(top30Lift, 2)} 倍的靶向效率提升。其中首位优先群组（${topLeaf.leafId}：${topLeaf.ruleLabel}，占诚实集 ${(topLeaf.popShareEst * 100).toFixed(1)}%）条件平均处理关联效应为 τ̂_est = ${formatNum(topLeaf.tauEst, 4)}（Welch's t = ${formatNum(topLeaf.tStat, 2)}，${formatEmpiricalP(topLeaf.pValue, true)}）。在边际成本 c = ${formatNum(costThreshold, 4)} 约束下，按 π*(x) = I(τ̂_est > c) 精准覆盖 ${(targetedPopShare * 100).toFixed(1)}% 高响应群体，预计人均策略净收益较无差别全员普发提升 ${formatNum(policyGainOverTreatAll, 4)} 单位。上述细分差异反映协变量条件下的非实验关联异质性，实际落地宜结合小流量随机分组试点验证。`
      : `基于分层诚实样本分割规程（探索建树集 n_tr = ${trainIndices.length}，独立估计集 n_est = ${nEst}），独立估计集 Qini 累积净增益面积 AUUC = ${formatNum(auuc, 4)}，在边际投放成本阈值 c = ${formatNum(costThreshold, 4)} 下共识别出 ${targetedLeafCount} 个越过成本红线的正净值群组。鉴于独立样本外靶向排序增益有限或净收益未覆盖边际成本，遵循审慎预算原则不宜强推高补贴差异化扩面，建议优先优化核心服务触点后再开展小规模验证。`;

  const markdown = renderMarkdownBooktabs(caption, headers, rows, note);
  const latexBooktabs = renderLatexBooktabs(caption, headers, rows, note, input.label);

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown,
    latexBooktabs,
    warnings,
    warningCodes: [...warningCodes],
    nTotal,
    nValid,
    excludedMissingCount,
    nTrain: trainIndices.length,
    nTrainTreated: rootTrainStats.n1,
    nTrainControl: rootTrainStats.n0,
    nEst,
    nEstTreated: rootEstStats.n1,
    nEstControl: rootEstStats.n0,
    featureCount: K,
    splitRatio,
    maxLeaves,
    leafCount: leaves.length,
    minLeafPerArmUsed,
    costThreshold,
    alpha,
    treatmentLabel,
    outcomeLabel,
    featureLabels,
    verificationCode: UPLIFT_HONEST_SPLIT_CODE,
    honestSplitVerified: true,
    overallAteTrain: rootTrainStats.tau,
    overallAteEst: totalQiniEndpoint,
    seOverallAteEst: overallWelchEst.se,
    auuc,
    qiniAt30,
    randomAt30,
    top30IncrementalGain,
    top30AvgTau,
    top30Lift,
    top30UpliftGain: top30Lift,
    targetedPopShare,
    targetedLeafCount,
    policyNetValue,
    treatAllNetValue,
    policyGainOverTreatAll,
    leaves,
    qiniCurve,
    nonCausalInterpretation,
  };
}

export const computeHonestUpliftQiniPolicy = computeHonestPolicyTreeUplift;

export function buildHonestUpliftBooktabs(input: HonestUpliftInput): HonestUpliftResult {
  return computeHonestPolicyTreeUplift(input);
}

// ============================================================================
// Method 24: Zero-Sum Effect-Coded Conjoint Part-Worth, RI%, WTP & MNL Shares
// ============================================================================

function deterministicSortLevels(rawLevels: readonly string[]): string[] {
  const unique = Array.from(new Set(rawLevels.map(s => s.trim()).filter(Boolean)));
  const allNumeric = unique.length > 0 && unique.every(s => Number.isFinite(Number(s)));
  if (allNumeric) {
    return [...unique].sort((a, b) => Number(a) - Number(b));
  }
  return [...unique].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function computeConjointPartWorthAndWtp(
  input: ConjointPartWorthInput,
): ConjointPartWorthResult {
  const nTotal = input.outcome.length;
  if (input.price.length !== nTotal) {
    throw new Error('联合分析价格列与偏好评分结果列长度不一致。');
  }
  if (!Array.isArray(input.attributes) || input.attributes.length < 1) {
    throw new Error('联合分析至少需要配置 1 个离散产品或服务属性列。');
  }
  if (input.attributes.length > 12) {
    throw new Error('单次联合分析最多支持 12 个离散产品或服务属性列。');
  }
  const A = input.attributes.length;
  for (let a = 0; a < A; a += 1) {
    if (input.attributes[a].values.length !== nTotal) {
      throw new Error(`属性“${cleanText(input.attributes[a].name, `属性${a + 1}`)}”长度与结果列不一致。`);
    }
  }

  const seMode: ConjointSeMode = input.seMode ?? 'hc1';
  const alpha = input.alpha ?? CONJOINT_DEFAULT_ALPHA;
  if (!Number.isFinite(alpha) || alpha <= 0 || alpha >= 0.5) {
    throw new Error('显著性水平 alpha 必须位于开区间 (0, 0.5) 内。');
  }
  const outcomeLabel = cleanText(input.outcomeLabel, '方案综合偏好评分');
  const priceLabel = cleanText(input.priceLabel, '价格水平');
  const currencyUnit = cleanText(input.currencyUnit, '元');

  // Row-wise complete-case screening
  const validRows: { y: number; price: number; levels: string[] }[] = [];
  for (let i = 0; i < nTotal; i += 1) {
    const yRaw = input.outcome[i];
    const pRaw = input.price[i];
    if (typeof yRaw !== 'number' || !Number.isFinite(yRaw)) continue;
    if (typeof pRaw !== 'number' || !Number.isFinite(pRaw)) continue;
    const lvls: string[] = [];
    let ok = true;
    for (let a = 0; a < A; a += 1) {
      const cell = input.attributes[a].values[i];
      if (cell === null || cell === undefined) {
        ok = false;
        break;
      }
      const s = cleanText(String(cell), '');
      if (!s) {
        ok = false;
        break;
      }
      lvls.push(s);
    }
    if (ok) {
      validRows.push({ y: yRaw, price: pRaw, levels: lvls });
    }
  }

  const nValid = validRows.length;
  const excludedMissingCount = nTotal - nValid;
  if (nValid < 16) {
    throw new Error(
      `联合分析逐行剔除缺失值后完整轮廓记录不足 16 条（当前 n = ${nValid}），无法稳健估计零和效应编码分值效用。`,
    );
  }

  // Extract ordered levels per attribute
  const attrNames = input.attributes.map((attr, idx) => cleanText(attr.name, `属性 ${idx + 1}`));
  const attrLevels: string[][] = [];
  const colOffsets: number[] = [];
  let runningCol = 1; // col 0 is intercept
  for (let a = 0; a < A; a += 1) {
    const observed = new Set(validRows.map(r => r.levels[a]));
    let ordered: string[];
    const explicitLevels = input.attributes[a].levels;
    if (explicitLevels && explicitLevels.length >= 2) {
      ordered = explicitLevels
        .map((s: string) => cleanText(s, ''))
        .filter((s: string) => Boolean(s) && observed.has(s));
    } else {
      ordered = deterministicSortLevels(Array.from(observed));
    }
    if (ordered.length < 2) {
      throw new Error(
        `属性“${attrNames[a]}”在有效样本中仅观测到 ${ordered.length} 个水平，至少需要 2 个不同属性水平。`,
      );
    }
    attrLevels.push(ordered);
    colOffsets.push(runningCol);
    runningCol += ordered.length - 1;
  }

  const priceColIdx = runningCol;
  const totalParams = priceColIdx + 1;
  if (nValid < totalParams + 4) {
    throw new Error(
      `有效完整记录数（n = ${nValid}）低于联合分析参数自由度要求（至少需要 ${totalParams + 4} 条）。`,
    );
  }

  const prices = validRows.map(r => r.price);
  const meanPrice = meanOf(prices);
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  if (maxPrice - minPrice <= 1e-12) {
    throw new Error('价格列在有效样本中无变化极差，无法估计价格效用斜率与边际支付意愿。');
  }
  const yVec = validRows.map(r => r.y);
  if (sampleVarOf(yVec) <= 1e-14) {
    throw new Error('偏好评分结果列在有效样本中方差为零，无法拟合联合分析效用方程。');
  }

  // Build zero-sum effect-coded design matrix [1, E_1, ..., E_A, price - meanPrice]
  const designX: number[][] = validRows.map(row => {
    const xRow = new Array<number>(totalParams).fill(0);
    xRow[0] = 1;
    for (let a = 0; a < A; a += 1) {
      const lvls = attrLevels[a];
      const baseLvl = lvls[lvls.length - 1];
      const offset = colOffsets[a];
      const val = row.levels[a];
      if (val === baseLvl) {
        for (let c = 0; c < lvls.length - 1; c += 1) xRow[offset + c] = -1;
      } else {
        const idx = lvls.indexOf(val);
        if (idx >= 0 && idx < lvls.length - 1) xRow[offset + idx] = 1;
      }
    }
    xRow[priceColIdx] = row.price - meanPrice;
    return xRow;
  });

  const ols = fitLinearOls(designX, yVec, seMode);
  const crit = tCritical(alpha, ols.dfResidual);

  const interceptAtMeanPrice = ols.beta[0];
  const priceSlope = ols.beta[priceColIdx];
  const interceptRaw = interceptAtMeanPrice - priceSlope * meanPrice;
  const sePriceSlope = Math.sqrt(Math.max(0, ols.cov[priceColIdx][priceColIdx]));
  const tPriceSlope = sePriceSlope > 1e-15 ? priceSlope / sePriceSlope : 0;
  const pPriceSlope = sePriceSlope > 1e-15 ? tTwoSided(Math.abs(tPriceSlope), ols.dfResidual) : 1;
  const ciLowerPriceSlope = priceSlope - crit * sePriceSlope;
  const ciUpperPriceSlope = priceSlope + crit * sePriceSlope;
  const priceSlopeValid = priceSlope < CONJOINT_PRICE_SLOPE_EPS;

  // Parameter contrast vector for each (attribute a, level l)
  const buildLevelContrast = (a: number, l: number): number[] => {
    const vec = new Array<number>(totalParams).fill(0);
    const lvls = attrLevels[a];
    const offset = colOffsets[a];
    if (l < lvls.length - 1) {
      vec[offset + l] = 1;
    } else {
      for (let c = 0; c < lvls.length - 1; c += 1) vec[offset + c] = -1;
    }
    return vec;
  };

  // Recover raw part-worths per attribute first to identify reference levels & ranges
  const rawPartWorthsByAttr: number[][] = [];
  const refIndexByAttr: number[] = [];
  for (let a = 0; a < A; a += 1) {
    const lvls = attrLevels[a];
    const pws = lvls.map((_, l) => {
      const cVec = buildLevelContrast(a, l);
      let s = 0;
      for (let j = 0; j < totalParams; j += 1) s += cVec[j] * ols.beta[j];
      return s;
    });
    rawPartWorthsByAttr.push(pws);

    const requestedRef = input.attributes[a].referenceLevel
      ? cleanText(input.attributes[a].referenceLevel, '')
      : '';
    const explicitIdx = requestedRef ? lvls.indexOf(requestedRef) : -1;
    if (explicitIdx >= 0) {
      refIndexByAttr.push(explicitIdx);
    } else {
      // Default baseline = minimum part-worth level so attribute upgrades yield positive Δu and WTP
      let minIdx = 0;
      for (let l = 1; l < pws.length; l += 1) {
        if (pws[l] < pws[minIdx] - 1e-12) minIdx = l;
      }
      refIndexByAttr.push(minIdx);
    }
  }

  // Build full ConjointLevelPartWorth table with exact multivariate Delta-method SE for WTP
  const levelPartWorths: ConjointLevelPartWorth[] = [];
  for (let a = 0; a < A; a += 1) {
    const lvls = attrLevels[a];
    const pws = rawPartWorthsByAttr[a];
    const refIdx = refIndexByAttr[a];
    const refContrast = buildLevelContrast(a, refIdx);

    for (let l = 0; l < lvls.length; l += 1) {
      const cVec = buildLevelContrast(a, l);
      const pw = pws[l];
      const sePw = Math.sqrt(quadForm(cVec, ols.cov));
      const tStat = sePw > 1e-15 ? pw / sePw : 0;
      const pValue = sePw > 1e-15 ? tTwoSided(Math.abs(tStat), ols.dfResidual) : 1;
      const count = validRows.reduce((acc, r) => acc + (r.levels[a] === lvls[l] ? 1 : 0), 0);

      const deltaFromRef = pw - pws[refIdx];
      let wtp: number | null = null;
      let seWtp: number | null = null;
      let ciLowerWtp: number | null = null;
      let ciUpperWtp: number | null = null;

      if (priceSlopeValid) {
        if (l === refIdx) {
          wtp = 0;
          seWtp = 0;
          ciLowerWtp = 0;
          ciUpperWtp = 0;
        } else {
          wtp = -deltaFromRef / priceSlope;
          const diffVec = cVec.map((v, j) => v - refContrast[j]);
          const grad = diffVec.map(dj => -dj / priceSlope);
          grad[priceColIdx] += deltaFromRef / (priceSlope * priceSlope);
          seWtp = Math.sqrt(quadForm(grad, ols.cov));
          ciLowerWtp = wtp - crit * seWtp;
          ciUpperWtp = wtp + crit * seWtp;
        }
      }

      levelPartWorths.push({
        attributeIndex: a,
        attributeName: attrNames[a],
        levelIndex: l,
        levelLabel: lvls[l],
        isReference: l === refIdx,
        isEffectBaseRow: l === lvls.length - 1,
        count,
        partWorth: pw,
        sePartWorth: sePw,
        tStat,
        pValue,
        ciLower: pw - crit * sePw,
        ciUpper: pw + crit * sePw,
        deltaFromRef,
        wtp,
        seWtp,
        ciLowerWtp,
        ciUpperWtp,
      });
    }
  }

  // Compute utility ranges & relative importance RI% (summing strictly to 100.0%)
  const discreteRanges = rawPartWorthsByAttr.map(pws => Math.max(...pws) - Math.min(...pws));
  const nonPriceTotalRange = discreteRanges.reduce((s, r) => s + r, 0);
  const priceUtilityRange = Math.abs(priceSlope) * (maxPrice - minPrice);
  const totalUtilityRange = nonPriceTotalRange + priceUtilityRange;
  const safeTotalRange = Math.max(totalUtilityRange, 1e-12);
  const safeNonPriceRange = Math.max(nonPriceTotalRange, 1e-12);

  const attributeImportance: ConjointAttributeImportance[] = attrNames.map((name, a) => {
    const pws = rawPartWorthsByAttr[a];
    const lvls = attrLevels[a];
    let bestIdx = 0;
    let worstIdx = 0;
    for (let l = 1; l < pws.length; l += 1) {
      if (pws[l] > pws[bestIdx] + 1e-12) bestIdx = l;
      if (pws[l] < pws[worstIdx] - 1e-12) worstIdx = l;
    }
    return {
      attributeName: name,
      isPrice: false,
      levelCount: lvls.length,
      utilityRange: discreteRanges[a],
      relativeImportancePct: (discreteRanges[a] / safeTotalRange) * 100,
      nonPriceImportancePct: (discreteRanges[a] / safeNonPriceRange) * 100,
      bestLevel: lvls[bestIdx],
      worstLevel: lvls[worstIdx],
    };
  });

  attributeImportance.push({
    attributeName: priceLabel,
    isPrice: true,
    levelCount: Array.from(new Set(prices)).length,
    utilityRange: priceUtilityRange,
    relativeImportancePct: (priceUtilityRange / safeTotalRange) * 100,
    nonPriceImportancePct: null,
    bestLevel: priceSlope <= 0 ? `${formatNum(minPrice, 2)}${currencyUnit}` : `${formatNum(maxPrice, 2)}${currencyUnit}`,
    worstLevel: priceSlope <= 0 ? `${formatNum(maxPrice, 2)}${currencyUnit}` : `${formatNum(minPrice, 2)}${currencyUnit}`,
  });

  // Build MNL market share simulation across baseline / balanced / improved (or user-provided scenarios)
  const buildDefaultScenarios = (): ConjointProfileScenarioInput[] => {
    const baseAttrs: Record<string, string> = {};
    const midAttrs: Record<string, string> = {};
    const impAttrs: Record<string, string> = {};
    for (let a = 0; a < A; a += 1) {
      const lvls = attrLevels[a];
      const pws = rawPartWorthsByAttr[a];
      const ranked = lvls
        .map((lv, idx) => ({ lv, pw: pws[idx] }))
        .sort((x, y) => x.pw - y.pw);
      baseAttrs[attrNames[a]] = ranked[0].lv;
      impAttrs[attrNames[a]] = ranked[ranked.length - 1].lv;
      midAttrs[attrNames[a]] = ranked[Math.floor((ranked.length - 1) / 2)].lv;
    }
    return [
      {
        name: '基准现状方案',
        role: 'baseline',
        attributeLevels: baseAttrs,
        price: meanPrice,
      },
      {
        name: '均衡折中方案',
        role: 'balanced',
        attributeLevels: midAttrs,
        price: meanPrice,
      },
      {
        name: '优选升级方案',
        role: 'improved',
        attributeLevels: impAttrs,
        price: meanPrice,
      },
    ];
  };

  const scenarioSpecs =
    input.scenarios && input.scenarios.length >= 2 ? input.scenarios : buildDefaultScenarios();

  const rawScenarioUtils = scenarioSpecs.map((sc, idx) => {
    let u = interceptRaw + priceSlope * sc.price;
    const resolvedLevels: Record<string, string> = {};
    for (let a = 0; a < A; a += 1) {
      const name = attrNames[a];
      const lvls = attrLevels[a];
      const chosen = sc.attributeLevels[name] ?? lvls[0];
      const lIdx = lvls.indexOf(chosen);
      const safeIdx = lIdx >= 0 ? lIdx : 0;
      resolvedLevels[name] = lvls[safeIdx];
      u += rawPartWorthsByAttr[a][safeIdx];
    }
    const role: ConjointMarketScenarioShare['role'] =
      sc.role ?? (idx === 0 ? 'baseline' : idx === scenarioSpecs.length - 1 ? 'improved' : 'custom');
    return {
      scenarioName: cleanText(sc.name, `方案 ${idx + 1}`),
      role,
      attributeLevels: resolvedLevels,
      price: sc.price,
      predictedUtility: u,
    };
  });

  const maxU = Math.max(...rawScenarioUtils.map(s => s.predictedUtility));
  const expVals = rawScenarioUtils.map(s => Math.exp(s.predictedUtility - maxU));
  const sumExp = expVals.reduce((acc, v) => acc + v, 0);

  const marketScenarios: ConjointMarketScenarioShare[] = rawScenarioUtils.map((s, idx) => {
    const ratio = expVals[idx] / Math.max(sumExp, 1e-15);
    return {
      ...s,
      shareRatio: ratio,
      sharePct: ratio * 100,
    };
  });

  const baselineScenario =
    marketScenarios.find(s => s.role === 'baseline') ?? marketScenarios[0];
  const balancedScenario =
    marketScenarios.find(s => s.role === 'balanced') ??
    marketScenarios[Math.min(1, marketScenarios.length - 1)];
  const improvedScenario =
    marketScenarios.find(s => s.role === 'improved') ??
    marketScenarios[marketScenarios.length - 1];

  const marketShares = {
    baseline: baselineScenario.sharePct,
    balanced: balancedScenario.sharePct,
    improved: improvedScenario.sharePct,
    netGainPct: improvedScenario.sharePct - baselineScenario.sharePct,
  };

  const warnings: string[] = [];
  const warningCodes: ConjointWarningCode[] = [];
  if (!priceSlopeValid) {
    warningCodes.push(CONJOINT_PRICE_SLOPE_WARNING);
    warnings.push(
      `价格效用斜率估计值 β̂_price = ${formatNum(priceSlope, 4)} >= 0（违背向下倾斜需求法则或近零无价格敏感度），已自动熔断边际支付意愿 WTP 货币换算，严禁除零外推伪溢价。`,
    );
  }
  if (ols.rSquared < 0.1) {
    warningCodes.push(CONJOINT_LOW_FIT_WARNING);
    warnings.push(
      `联合分析效用回归决定系数 R² = ${formatNum(ols.rSquared, 4)} 偏低，受访者偏好异质性较强，建议结合混合 Logit 或潜在类别分群进一步稳健检验。`,
    );
  }

  const caption = cleanText(
    input.caption,
    `表 正交联合分析零和效应编码分值效用、相对重要度与边际支付意愿估计表（${outcomeLabel}）`,
  );
  const headers = [
    '属性与水平',
    '相对重要度 RI%',
    '分值效用 β̂（SE）',
    't 统计量（p 值）',
    `边际 WTP（${currencyUnit}）`,
    'WTP 95% 置信区间',
  ];

  const rows: string[][] = [];
  for (let a = 0; a < A; a += 1) {
    const imp = attributeImportance[a];
    const attrRows = levelPartWorths.filter(r => r.attributeIndex === a);
    for (let l = 0; l < attrRows.length; l += 1) {
      const rw = attrRows[l];
      rows.push([
        `${rw.attributeName}：${rw.levelLabel}${rw.isReference ? '（基准）' : ''}`,
        l === 0 ? `${imp.relativeImportancePct.toFixed(1)}%` : '—',
        `${formatNum(rw.partWorth, 4)}（${formatNum(rw.sePartWorth, 4)}）`,
        `${formatNum(rw.tStat, 2)}（${formatEmpiricalP(rw.pValue, false)}）`,
        !priceSlopeValid
          ? '斜率异常熔断'
          : rw.isReference
            ? '0.00（基准）'
            : formatNum(rw.wtp ?? 0, 2),
        !priceSlopeValid
          ? '不予换算'
          : rw.isReference
            ? '—'
            : `(${formatNum(rw.ciLowerWtp ?? 0, 2)}, ${formatNum(rw.ciUpperWtp ?? 0, 2)})`,
      ]);
    }
  }

  const priceImp = attributeImportance[attributeImportance.length - 1];
  rows.push([
    `${priceLabel}（连续线性斜率）`,
    `${priceImp.relativeImportancePct.toFixed(1)}%`,
    `${formatNum(priceSlope, 4)}（${formatNum(sePriceSlope, 4)}）`,
    `${formatNum(tPriceSlope, 2)}（${formatEmpiricalP(pPriceSlope, false)}）`,
    `价格极差 ${formatNum(minPrice, 2)}–${formatNum(maxPrice, 2)}`,
    `(${formatNum(ciLowerPriceSlope, 4)}, ${formatNum(ciUpperPriceSlope, 4)})`,
  ]);

  rows.push([
    '多项 Logit 市场份额模拟',
    '100.0%',
    `基准 ${marketShares.baseline.toFixed(1)}%`,
    `折中 ${marketShares.balanced.toFixed(1)}%`,
    `优选 ${marketShares.improved.toFixed(1)}%`,
    `净增 ${formatSignedPct(marketShares.netGainPct, 1)}`,
  ]);

  const seLabel = seMode === 'hc1' ? 'HC1 异方差稳健标准误' : '经典同方差 OLS 标准误';
  const note = `基于零和效应编码（各属性全水平分值效用代数和严格为 0）与均值中心化连续价格回归，有效完整观测 n = ${nValid}，模型 R² = ${formatNum(ols.rSquared, 4)}，采用 ${seLabel} 与多元解析 Delta 法推断边际支付意愿 WTP 置信区间。`;

  const sortedDiscreteImp = [...attributeImportance.slice(0, A)].sort(
    (x, y) => y.relativeImportancePct - x.relativeImportancePct,
  );
  const topAttr = sortedDiscreteImp[0];
  const bestUpgradeRow = levelPartWorths
    .filter(r => !r.isReference && r.wtp !== null)
    .sort((x, y) => (y.wtp ?? 0) - (x.wtp ?? 0))[0];

  const nonCausalInterpretation = priceSlopeValid
    ? `正交联合分析零和效应编码回归（n = ${nValid}，R² = ${formatNum(ols.rSquared, 4)}）表明，各属性相对重要度严格闭合为 100.0%，其中“${topAttr.attributeName}”在非价格属性中驱动力居首（RI = ${topAttr.relativeImportancePct.toFixed(1)}%，最优水平为“${topAttr.bestLevel}”），价格水平相对重要度为 ${priceImp.relativeImportancePct.toFixed(1)}%，价格效用斜率显著向下倾斜（β̂_price = ${formatNum(priceSlope, 4)}，t = ${formatNum(tPriceSlope, 2)}，${formatEmpiricalP(pPriceSlope, true)}），符合需求法则。${bestUpgradeRow ? `按解析 Delta 法换算，“${bestUpgradeRow.attributeName}”升级至“${bestUpgradeRow.levelLabel}”的边际支付意愿最高，达 WTP = ${formatNum(bestUpgradeRow.wtp ?? 0, 2)} ${currencyUnit}，95% CI (${formatNum(bestUpgradeRow.ciLowerWtp ?? 0, 2)}, ${formatNum(bestUpgradeRow.ciUpperWtp ?? 0, 2)})。` : ''}多项 Logit 市场份额模拟显示，优选升级方案预计份额达 ${marketShares.improved.toFixed(1)}%，较基准现状方案（${marketShares.baseline.toFixed(1)}%）净增 ${formatSignedPct(marketShares.netGainPct, 1)}。上述支付意愿源自陈述性偏好权衡，定价落地前宜结合真实交易转化小规模测算。`
    : `正交联合分析零和效应编码回归（n = ${nValid}，R² = ${formatNum(ols.rSquared, 4)}）显示，“${topAttr.attributeName}”相对重要度为 ${topAttr.relativeImportancePct.toFixed(1)}%，但观测样本内价格效用斜率为 β̂_price = ${formatNum(priceSlope, 4)}（t = ${formatNum(tPriceSlope, 2)}，${formatEmpiricalP(pPriceSlope, true)}），未呈现正常负向价格弹性（可能源于高价质量信号混淆或价格梯度设置过窄）。遵循统计防伪规范，模型已主动熔断边际支付意愿 WTP 换算以避免反常正斜率或近零除爆出失真溢价，仅保留分值效用与多项 Logit 相对份额参考（优选方案 ${marketShares.improved.toFixed(1)}% vs 基准方案 ${marketShares.baseline.toFixed(1)}%）。`;

  const markdown = renderMarkdownBooktabs(caption, headers, rows, note);
  const latexBooktabs = renderLatexBooktabs(caption, headers, rows, note, input.label);

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown,
    latexBooktabs,
    warnings,
    warningCodes: [...warningCodes],
    nTotal,
    nValid,
    excludedMissingCount,
    parameterCount: totalParams,
    dfResidual: ols.dfResidual,
    seMode,
    alpha,
    rSquared: ols.rSquared,
    adjRSquared: ols.adjRSquared,
    outcomeLabel,
    priceLabel,
    currencyUnit,
    interceptAtMeanPrice,
    interceptRaw,
    meanPrice,
    minPrice,
    maxPrice,
    priceSlope,
    sePriceSlope,
    tPriceSlope,
    pPriceSlope,
    ciLowerPriceSlope,
    ciUpperPriceSlope,
    priceSlopeValid,
    wtpValid: priceSlopeValid,
    totalUtilityRange,
    attributeImportance,
    levelPartWorths,
    marketScenarios,
    marketShares,
    nonCausalInterpretation,
  };
}

export const computeConjointPartworthWtp = computeConjointPartWorthAndWtp;

export function buildConjointPartWorthBooktabs(
  input: ConjointPartWorthInput,
): ConjointPartWorthResult {
  return computeConjointPartWorthAndWtp(input);
}

// ============================================================================
// Zero-Throw Quick Survey & Questionnaire Simulation Helpers for UI Strips
// ============================================================================

export function computeQuickUpliftQiniFromSurveyRows(
  tableOrRows:
    | {
        readonly headers: readonly string[];
        readonly rows: readonly (readonly string[])[];
        readonly columnLabels?: Readonly<Record<string, string>>;
      }
    | readonly (readonly string[])[],
  headersOrOptions?: readonly string[] | QuickUpliftSurveyOptions,
  maybeOptions?: QuickUpliftSurveyOptions,
): QuickUpliftSurveySummary | null {
  try {
    let headers: readonly string[];
    let rows: readonly (readonly string[])[];
    let options: QuickUpliftSurveyOptions;
    let tableLabels: Readonly<Record<string, string>> | undefined;

    if (Array.isArray(tableOrRows)) {
      rows = tableOrRows as readonly (readonly string[])[];
      headers = Array.isArray(headersOrOptions) ? headersOrOptions : [];
      options = maybeOptions ?? {};
    } else {
      const tbl = tableOrRows as {
        readonly headers: readonly string[];
        readonly rows: readonly (readonly string[])[];
        readonly columnLabels?: Readonly<Record<string, string>>;
      };
      headers = tbl.headers;
      rows = tbl.rows;
      tableLabels = tbl.columnLabels;
      options =
        headersOrOptions && !Array.isArray(headersOrOptions)
          ? (headersOrOptions as QuickUpliftSurveyOptions)
          : (maybeOptions ?? {});
    }

    if (!headers || headers.length < 3 || !rows || rows.length < 24) return null;
    const missingSet = new Set(
      (options.missingCodes ?? ['', 'NA', 'N/A', 'null', '-99', '-999', '99', '999']).map(s =>
        String(s).trim(),
      ),
    );
    const labelOf = (c: number): string => {
      const h = headers[c] ?? `列${c + 1}`;
      return cleanText(options.columnLabels?.[h] ?? tableLabels?.[h] ?? h, `列${c + 1}`);
    };

    const parseCellNum = (raw: string | undefined): number | null => {
      const s = (raw ?? '').trim();
      if (!s || missingSet.has(s)) return null;
      const n = Number(s);
      return Number.isFinite(n) ? n : null;
    };

    // Profile numeric columns
    const colStats = headers.map((_, c) => {
      const vals: number[] = [];
      for (let r = 0; r < rows.length; r += 1) {
        const v = parseCellNum(rows[r]?.[c]);
        if (v !== null) vals.push(v);
      }
      const distinct = new Set(vals);
      return {
        col: c,
        validCount: vals.length,
        distinctCount: distinct.size,
        variance: sampleVarOf(vals),
        vals,
      };
    });

    const numericCols = colStats.filter(s => s.validCount >= 24 && s.distinctCount >= 2);
    if (numericCols.length < 3) return null;

    let treatmentCol = options.treatmentCol ?? -1;
    let dichotomizedTreatment = false;
    if (treatmentCol < 0 || treatmentCol >= headers.length) {
      const exactBinary = numericCols.find(s => s.distinctCount === 2);
      if (exactBinary) {
        treatmentCol = exactBinary.col;
      } else {
        treatmentCol = numericCols[0].col;
        dichotomizedTreatment = true;
      }
    } else {
      const st = colStats[treatmentCol];
      if (!st || st.distinctCount > 2) dichotomizedTreatment = true;
    }

    let outcomeCol = options.outcomeCol ?? -1;
    if (outcomeCol < 0 || outcomeCol >= headers.length || outcomeCol === treatmentCol) {
      const candOut = [...numericCols]
        .filter(s => s.col !== treatmentCol && s.distinctCount >= 3)
        .sort((a, b) => b.distinctCount - a.distinctCount || b.col - a.col);
      outcomeCol = candOut[0]?.col ?? numericCols.find(s => s.col !== treatmentCol)!.col;
    }

    let featureCols = (options.featureCols ?? []).filter(
      c => c >= 0 && c < headers.length && c !== treatmentCol && c !== outcomeCol,
    );
    if (featureCols.length === 0) {
      featureCols = numericCols
        .filter(s => s.col !== treatmentCol && s.col !== outcomeCol)
        .slice(0, 4)
        .map(s => s.col);
    }
    if (featureCols.length === 0) return null;

    // Extract treatment vector (dichotomize at median if > 2 numeric levels)
    const rawTreatNums = rows.map(r => parseCellNum(r?.[treatmentCol]));
    let treatmentVec: (0 | 1 | null)[];
    if (dichotomizedTreatment) {
      const validT = rawTreatNums.filter((v): v is number => v !== null).sort((a, b) => a - b);
      if (validT.length < 24) return null;
      const med = validT[Math.floor(validT.length / 2)];
      treatmentVec = rawTreatNums.map(v => (v === null ? null : v >= med ? 1 : 0));
    } else {
      treatmentVec = parseBinaryTreatmentVector(
        rows.map(r => {
          const s = (r?.[treatmentCol] ?? '').trim();
          return !s || missingSet.has(s) ? null : s;
        }),
      );
    }

    const outcomeVec = rows.map(r => parseCellNum(r?.[outcomeCol]));
    const featureMatrix = featureCols.map(fc => rows.map(r => parseCellNum(r?.[fc])));

    const baseTreatLabel = labelOf(treatmentCol);
    const treatmentLabel = dichotomizedTreatment
      ? `${baseTreatLabel}高低分组`
      : baseTreatLabel;
    const outcomeLabel = labelOf(outcomeCol);
    const featureLabels = featureCols.map(labelOf);

    const uplift = computeHonestPolicyTreeUplift({
      treatment: treatmentVec,
      outcome: outcomeVec,
      features: featureMatrix,
      featureLabels,
      treatmentLabel,
      outcomeLabel,
      costThreshold: options.costThreshold ?? 0,
      maxLeaves: options.maxLeaves ?? 4,
    });

    const auucBadgeText = `Qini AUUC ${uplift.auuc >= 0 ? '+' : ''}${formatNum(uplift.auuc, 4)}`;
    const top30BadgeText = `前30%靶向增益 ${formatNum(uplift.top30Lift, 2)}x`;
    const summaryText = uplift.nonCausalInterpretation;

    return {
      nValid: uplift.nValid,
      treatmentCol,
      outcomeCol,
      featureCols,
      treatmentLabel,
      outcomeLabel,
      featureLabels,
      dichotomizedTreatment,
      uplift,
      auuc: uplift.auuc,
      top30Lift: uplift.top30Lift,
      auucBadgeText,
      top30BadgeText,
      summaryText,
      booktabsMarkdown: uplift.markdown,
    };
  } catch {
    return null;
  }
}

export const computeQuickUpliftFromSurveyRows = computeQuickUpliftQiniFromSurveyRows;

const DEFAULT_SIM_CONJOINT_ATTRIBUTES: readonly SimulateConjointAttributeSpec[] = [
  { name: '履约响应时效', levels: ['标准次日达', '同城半日达', '即时30分钟达'] },
  { name: '品质溯源保障', levels: ['基础抽检合格', '全链路扫码溯源', '第三方承保赔付'] },
  { name: '专属服务支持', levels: ['自助工单服务', '专属顾问伴随'] },
];

export function simulateConjointFromAttributes(
  spec: SimulateConjointSpec = {},
): QuickConjointSimulationSummary {
  const rawAttrs =
    spec.attributes && spec.attributes.length >= 2
      ? spec.attributes.slice(0, 6)
      : DEFAULT_SIM_CONJOINT_ATTRIBUTES;

  const cleanAttrs = rawAttrs.map((a, idx) => {
    const lvls = (a.levels ?? [])
      .map(s => cleanText(s, ''))
      .filter(Boolean)
      .slice(0, 5);
    return {
      name: cleanText(a.name, `核心属性 ${idx + 1}`),
      levels: lvls.length >= 2 ? lvls : ['基础档位', '进阶档位', '旗舰档位'],
    };
  });

  const rawPrices =
    spec.priceLevels && spec.priceLevels.length >= 2
      ? [...spec.priceLevels].filter(p => Number.isFinite(p)).sort((a, b) => a - b)
      : [19, 29, 39, 49];
  const priceLevels = rawPrices.length >= 2 ? rawPrices : [19, 29, 39];
  const priceSpan = Math.max(priceLevels[priceLevels.length - 1] - priceLevels[0], 1);

  const nProfiles = Math.max(48, Math.min(600, Math.floor(spec.respondents ?? 144)));
  let state = (Math.floor(spec.seed ?? 20261127) >>> 0) || 20261127;
  const nextRand = (): number => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + 0.5) / 4294967296;
  };
  const nextNormal = (): number => {
    const u1 = Math.max(1e-9, nextRand());
    const u2 = nextRand();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  // True zero-sum part-worths with realistic attribute hierarchy + downward-sloping price elasticity
  const weights = cleanAttrs.map((_, a) => 1.15 / (1 + 0.35 * a));
  const truePriceSlope = -1.65 / priceSpan;
  const pMid = meanOf(priceLevels);

  const attrColumns: string[][] = cleanAttrs.map(() => []);
  const priceColumn: number[] = [];
  const outcomeColumn: number[] = [];

  for (let i = 0; i < nProfiles; i += 1) {
    // Balanced Latin-style cycling across levels + price so design is near-orthogonal
    let stride = 1;
    let u = 5.2;
    for (let a = 0; a < cleanAttrs.length; a += 1) {
      const L = cleanAttrs[a].levels.length;
      const lIdx = Math.floor(i / stride + (a * 2 + (i % 3 === 0 ? 1 : 0))) % L;
      stride *= L;
      attrColumns[a].push(cleanAttrs[a].levels[lIdx]);
      const centeredStep = L > 1 ? (lIdx - (L - 1) / 2) / ((L - 1) / 2) : 0;
      u += weights[a] * centeredStep;
    }
    const pIdx = (i + Math.floor(i / cleanAttrs[0].levels.length)) % priceLevels.length;
    const pVal = priceLevels[pIdx];
    priceColumn.push(pVal);
    u += truePriceSlope * (pVal - pMid) + 0.32 * nextNormal();
    outcomeColumn.push(Number(Math.min(10, Math.max(1, u)).toFixed(4)));
  }

  const conjoint = computeConjointPartWorthAndWtp({
    outcome: outcomeColumn,
    attributes: cleanAttrs.map((a, idx) => ({
      name: a.name,
      values: attrColumns[idx],
      levels: a.levels,
      referenceLevel: a.levels[0],
    })),
    price: priceColumn,
    outcomeLabel: spec.outcomeLabel ?? '套餐选择偏好分值（教学模拟）',
    priceLabel: spec.priceLabel ?? '套餐价格',
    currencyUnit: spec.currencyUnit ?? '元',
  });

  const relativeImportance = conjoint.attributeImportance.map(item => ({
    name: item.attributeName,
    isPrice: item.isPrice,
    utilityRange: item.utilityRange,
    riPct: item.relativeImportancePct,
  }));

  const simNote = `${conjoint.note}（当前为基于问卷属性水平正交轮换生成的教学预演模拟评分数据，正式实证结论须以真实受访者卡片评测数据为准。）`;
  const summaryText = `教学预演模拟（n = ${nProfiles} 条正交轮廓）：${conjoint.nonCausalInterpretation}`;

  return {
    simulated: true,
    nProfiles,
    attributes: conjoint.attributeImportance,
    relativeImportance,
    wtpRows: conjoint.levelPartWorths,
    priceSlope: conjoint.priceSlope,
    priceSlopeValid: conjoint.priceSlopeValid,
    marketShares: conjoint.marketShares,
    marketScenarios: conjoint.marketScenarios,
    headers: conjoint.headers,
    rows: conjoint.rows,
    note: simNote,
    caption: conjoint.caption,
    markdown: conjoint.markdown,
    booktabsMarkdown: conjoint.markdown,
    summaryText,
    conjoint,
  };
}

export function computeQuickConjointWtpFromDesign(
  designOrDims?: unknown,
  options?: {
    readonly priceLevels?: readonly number[];
    readonly seed?: number;
    readonly respondents?: number;
    readonly currencyUnit?: string;
  },
): QuickConjointSimulationSummary {
  const extractedAttrs: SimulateConjointAttributeSpec[] = [];

  if (Array.isArray(designOrDims)) {
    for (const item of designOrDims) {
      if (typeof item === 'string' && item.trim()) {
        const name = cleanText(item, '核心维度');
        extractedAttrs.push({
          name,
          levels: [`${name}基础档`, `${name}标准档`, `${name}进阶档`],
        });
      } else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        const rawName = String(rec.name ?? rec.title ?? rec.dimension ?? '').trim();
        const rawLvls = Array.isArray(rec.levels)
          ? rec.levels.map(x => cleanText(String(x ?? ''), '')).filter(Boolean)
          : [];
        if (rawName) {
          const safeName = cleanText(rawName, '核心属性');
          extractedAttrs.push({
            name: safeName,
            levels:
              rawLvls.length >= 2
                ? rawLvls.slice(0, 4)
                : [`${safeName}基础水平`, `${safeName}改进水平`, `${safeName}优选水平`],
          });
        }
      }
      if (extractedAttrs.length >= 4) break;
    }
  } else if (designOrDims && typeof designOrDims === 'object') {
    const obj = designOrDims as Record<string, unknown>;
    if (Array.isArray(obj.attributes)) {
      return computeQuickConjointWtpFromDesign(obj.attributes, options);
    }
    if (Array.isArray(obj.dimensions)) {
      return computeQuickConjointWtpFromDesign(obj.dimensions, options);
    }
    if (Array.isArray(obj.questions)) {
      for (const q of obj.questions) {
        if (!q || typeof q !== 'object') continue;
        const qRec = q as Record<string, unknown>;
        const qTitle = cleanText(String(qRec.title ?? qRec.stem ?? qRec.label ?? ''), '');
        const opts = Array.isArray(qRec.options)
          ? qRec.options
              .map(o =>
                typeof o === 'string'
                  ? cleanText(o, '')
                  : o && typeof o === 'object'
                    ? cleanText(String((o as Record<string, unknown>).label ?? ''), '')
                    : '',
              )
              .filter(Boolean)
          : [];
        if (qTitle && opts.length >= 2 && opts.length <= 5) {
          extractedAttrs.push({
            name: qTitle.slice(0, 14),
            levels: opts.slice(0, 4),
          });
        }
        if (extractedAttrs.length >= 3) break;
      }
    }
  }

  return simulateConjointFromAttributes({
    attributes: extractedAttrs.length >= 2 ? extractedAttrs : DEFAULT_SIM_CONJOINT_ATTRIBUTES,
    priceLevels: options?.priceLevels ?? [15, 25, 35, 45],
    seed: options?.seed ?? 20261127,
    respondents: options?.respondents ?? 144,
    currencyUnit: options?.currencyUnit ?? '元',
  });
}
