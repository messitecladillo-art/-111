/**
 * 精确断点回归设计（Sharp RDD · 三角核局部线性加权最小二乘、IK 最优带宽与局部密度连续性核验）
 * 与熵平衡精确矩匹配加权（Hainmueller Entropy Balancing · 一阶/二阶矩零残余失衡校准与双重平衡 ATT_EBAL）编织引擎
 * （Grand-Finals Sharp Regression Discontinuity & Entropy Balancing Exact Moment Calibration Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性算法实现第 19、20 大高阶准实验与校准方法：
 * 1. computeSharpRddLocalLinear（Imbens & Lemieux 2008; Imbens & Kalyanaraman 2012; Cattaneo et al. 2020）：
 *    给定连续驱动变量 X、准入/补贴/分级阈值 c 与结果变量 Y，在局部邻域 |X_i - c| < h 内采用三角核（或矩形核）
 *    拟合允许阈值左右斜率异质的局部线性加权最小二乘（杜绝四阶及以上全局多项式 Gelman–Imbens 过拟合陷阱），
 *    核算 Imbens–Kalyanaraman 插件最优带宽 h_IK、0.5h/1.0h/1.5h/2.0h 四档带宽敏感性序列、HC1/HC2 异方差稳健标准误，
 *    以及驱动变量断点两侧局部对称二项密度连续性检验 z_density（证伪人为跨线操纵，p < 0.05 时自动降级告警）；
 * 2. computeEntropyBalancingAtt（Hainmueller 2012; Zhao & Percival 2017）：
 *    针对倾向得分逆概率加权仍存协变量残余失衡问题，基于阻尼牛顿—拉夫森对偶优化与 Armijo 线搜索求解最小相对熵权重，
 *    使控制组协变量一阶均值（及可选非二值连续协变量二阶方差）同处理组达到 |SMD| < 0.01 精确平衡，
 *    内置权重峰值倍数上界投影保护（默认 <= 10 倍均值），完整披露未加权 vs Logit-IPW vs EBAL 三态 |SMD|、
 *    Kish 设计效应 Deff_w、有效样本量 n_eff 与影响函数稳健标准误下的双重平衡净关联效应 τ̂_EBAL。
 *
 * 零首屏包体积冲击：运行时仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { normalUpper, tCritical, tTwoSided } from './inference.ts';

export const RDD_DEFAULT_ALPHA = 0.05;
export const RDD_DEFAULT_BANDWIDTH_MULTIPLIERS: readonly [number, number, number, number] = [
  0.5, 1.0, 1.5, 2.0,
];
export const RDD_IK_TRIANGULAR_CONSTANT = 3.43754;
export const RDD_IK_UNIFORM_CONSTANT = 2.70192;

export const RDD_DENSITY_MANIPULATION_WARNING = 'RDD_DENSITY_MANIPULATION_DETECTED' as const;
export const RDD_BANDWIDTH_FRAGILE_WARNING = 'RDD_BANDWIDTH_FRAGILE' as const;
export const RDD_SPARSE_WINDOW_NOTICE = 'RDD_SPARSE_EFFECTIVE_WINDOW' as const;

export const EBAL_DEFAULT_ALPHA = 0.05;
export const EBAL_DEFAULT_TOLERANCE = 1e-7;
export const EBAL_DEFAULT_MAX_ITER = 200;
export const EBAL_DEFAULT_MAX_WEIGHT_RATIO = 10.0;
export const EBAL_SMD_CONVERGENCE_THRESHOLD = 0.01;
export const EBAL_LOVE_REDLINE_THRESHOLD = 0.1;
export const EBAL_DEFF_COLLAPSE_THRESHOLD = 2.0;

export const EBAL_EXTREME_WEIGHT_WARNING = 'EBAL_EXTREME_WEIGHT_CONCENTRATION' as const;
export const EBAL_SAMPLE_COLLAPSE_WARNING = 'UNREPORTED_KISH_NEFF_COLLAPSE' as const;
export const EBAL_RESIDUAL_IMBALANCE_WARNING = 'EBAL_RESIDUAL_IMBALANCE' as const;

export type RddKernelType = 'triangular' | 'uniform';
export type RddSeMode = 'hc1' | 'hc2';

export type SharpRddWarningCode =
  | typeof RDD_DENSITY_MANIPULATION_WARNING
  | typeof RDD_BANDWIDTH_FRAGILE_WARNING
  | typeof RDD_SPARSE_WINDOW_NOTICE;

export type EntropyBalancingWarningCode =
  | typeof EBAL_EXTREME_WEIGHT_WARNING
  | typeof EBAL_SAMPLE_COLLAPSE_WARNING
  | typeof EBAL_RESIDUAL_IMBALANCE_WARNING;

export interface SharpRddInput {
  readonly running: readonly (number | null | undefined)[];
  readonly outcome: readonly (number | null | undefined)[];
  readonly cutoff?: number;
  readonly treatmentAboveCutoff?: boolean;
  readonly bandwidth?: number;
  readonly bandwidthMultipliers?: readonly number[];
  readonly kernel?: RddKernelType;
  readonly seMode?: RddSeMode;
  readonly alpha?: number;
  readonly binCountPerSide?: number;
  readonly runningLabel?: string;
  readonly outcomeLabel?: string;
  readonly cutoffLabel?: string;
  readonly caption?: string;
  readonly label?: string;
}

export interface RddBandwidthEstimate {
  readonly multiplier: number;
  readonly label: string;
  readonly bandwidth: number;
  readonly nLeft: number;
  readonly nRight: number;
  readonly nEffective: number;
  readonly df: number;
  readonly interceptLeft: number;
  readonly interceptRight: number;
  readonly slopeLeft: number;
  readonly slopeRight: number;
  readonly tauRdd: number;
  readonly seRobust: number;
  readonly tStat: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly significant: boolean;
  readonly directionConsistent: boolean;
}

export interface RddBinnedPoint {
  readonly side: 'left' | 'right';
  readonly binIndex: number;
  readonly binLower: number;
  readonly binUpper: number;
  readonly binCenter: number;
  readonly meanX: number;
  readonly meanCenteredX: number;
  readonly meanY: number;
  readonly seY: number;
  readonly count: number;
}

export interface RddFittedCurvePoint {
  readonly side: 'left' | 'right';
  readonly x: number;
  readonly centeredX: number;
  readonly yHat: number;
  readonly seFit: number;
  readonly ciLower: number;
  readonly ciUpper: number;
}

export interface RddDensityContinuityResult {
  readonly windowRadius: number;
  readonly leftCount: number;
  readonly rightCount: number;
  readonly totalLocalCount: number;
  readonly rightShare: number;
  readonly zDensity: number;
  readonly pDensity: number;
  readonly manipulationPassed: boolean;
}

export interface RddIkDiagnostics {
  readonly hIk: number;
  readonly h1Pilot: number;
  readonly fHatCutoff: number;
  readonly sigma2Left: number;
  readonly sigma2Right: number;
  readonly m3HatGlobal: number;
  readonly h2Left: number;
  readonly h2Right: number;
  readonly m2Left: number;
  readonly m2Right: number;
  readonly regLeft: number;
  readonly regRight: number;
}

export interface SharpRddResult extends EmpiricalBooktabsExhibit {
  readonly nTotal: number;
  readonly nValid: number;
  readonly excludedMissingCount: number;
  readonly nLeftTotal: number;
  readonly nRightTotal: number;
  readonly cutoff: number;
  readonly cutoffAutoMedian: boolean;
  readonly treatmentAboveCutoff: boolean;
  readonly kernel: RddKernelType;
  readonly seMode: RddSeMode;
  readonly alpha: number;
  readonly polynomialOrder: 1;
  readonly hIk: number;
  readonly bandwidthUsed: number;
  readonly ikDiagnostics: RddIkDiagnostics;
  readonly baseline: RddBandwidthEstimate;
  readonly tauRdd: number;
  readonly seRobust: number;
  readonly tStat: number;
  readonly df: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly interceptLeft: number;
  readonly interceptRight: number;
  readonly slopeLeft: number;
  readonly slopeRight: number;
  readonly bandwidthGrid: readonly RddBandwidthEstimate[];
  readonly consistentDirectionCount: number;
  readonly consistentSignificanceCount: number;
  readonly bandwidthRobustPassed: boolean;
  readonly densityTest: RddDensityContinuityResult;
  readonly zDensity: number;
  readonly pDensity: number;
  readonly manipulationPassed: boolean;
  readonly quasiExperimentValid: boolean;
  readonly binnedPoints: readonly RddBinnedPoint[];
  readonly binnedScatter: readonly RddBinnedPoint[];
  readonly fittedCurveLeft: readonly RddFittedCurvePoint[];
  readonly fittedCurveRight: readonly RddFittedCurvePoint[];
  readonly runningLabel: string;
  readonly outcomeLabel: string;
  readonly cutoffLabel: string;
  warningCodes: SharpRddWarningCode[];
  readonly warningMessages: readonly string[];
  readonly interpretation: string;
  readonly nonCausalInterpretation: string;
}

export interface EntropyBalancingInput {
  readonly treatment: readonly (number | null | undefined)[];
  readonly outcome: readonly (number | null | undefined)[];
  readonly covariates: readonly (readonly (number | null | undefined)[])[];
  readonly momentOrder?: 1 | 2;
  readonly maxWeightRatio?: number;
  readonly tolerance?: number;
  readonly maxIter?: number;
  readonly alpha?: number;
  readonly treatmentLabel?: string;
  readonly outcomeLabel?: string;
  readonly covariateLabels?: readonly string[];
  readonly caption?: string;
  readonly label?: string;
}

export interface EntropyCovariateBalanceRow {
  readonly index: number;
  readonly name: string;
  readonly isBinary: boolean;
  readonly secondMomentConstrained: boolean;
  readonly meanTreated: number;
  readonly meanControlUnweighted: number;
  readonly meanControlIpw: number;
  readonly meanControlEbal: number;
  readonly varTreated: number;
  readonly varControlUnweighted: number;
  readonly varControlEbal: number;
  readonly varianceRatioUnweighted: number;
  readonly varianceRatioEbal: number;
  readonly pooledSd: number;
  readonly smdUnweighted: number;
  readonly smdIpw: number;
  readonly smdEbal: number;
  readonly absSmdUnweighted: number;
  readonly absSmdIpw: number;
  readonly absSmdEbal: number;
  readonly balancedUnder001: boolean;
}

export interface EntropyWeightSummary {
  readonly minWeight: number;
  readonly q25Weight: number;
  readonly medianWeight: number;
  readonly meanWeight: number;
  readonly q75Weight: number;
  readonly p95Weight: number;
  readonly maxWeight: number;
  readonly rawMaxWeight: number;
  readonly maxWeightRatioCap: number;
  readonly weightsTrimmed: boolean;
  readonly cappedUnitCount: number;
  readonly klDivergence: number;
}

export interface EntropyBalancingResult extends EmpiricalBooktabsExhibit {
  readonly nTotal: number;
  readonly nValid: number;
  readonly excludedMissingCount: number;
  readonly nTreated: number;
  readonly nControl: number;
  readonly covariateCount: number;
  readonly constraintCount: number;
  readonly momentOrder: 1 | 2;
  readonly converged: boolean;
  readonly iterations: number;
  readonly maxMomentGradient: number;
  readonly alpha: number;
  readonly meanTreatedOutcome: number;
  readonly meanControlUnweightedOutcome: number;
  readonly meanControlIpwOutcome: number;
  readonly meanControlEbalOutcome: number;
  readonly naiveDiff: number;
  readonly attIpw: number;
  readonly attEbalPure: number;
  readonly attEbal: number;
  readonly seRobust: number;
  readonly tStat: number;
  readonly df: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly maxAbsSmdBefore: number;
  readonly maxAbsSmdIpw: number;
  readonly maxAbsSmdAfter: number;
  readonly balancePassed001: boolean;
  readonly balancePassed010: boolean;
  readonly deffWeight: number;
  readonly nEffControl: number;
  readonly nEffTotal: number;
  readonly retentionRatioControl: number;
  readonly maxWeight: number;
  readonly rawMaxWeight: number;
  readonly maxWeightRatioCap: number;
  readonly weightsTrimmed: boolean;
  readonly weightSummary: EntropyWeightSummary;
  readonly controlWeightsNormalized: readonly number[];
  readonly controlProbWeights: readonly number[];
  readonly dualMultipliers: readonly number[];
  readonly covariateBalance: readonly EntropyCovariateBalanceRow[];
  readonly treatmentLabel: string;
  readonly outcomeLabel: string;
  readonly covariateLabels: readonly string[];
  warningCodes: EntropyBalancingWarningCode[];
  readonly warningMessages: readonly string[];
  readonly interpretation: string;
  readonly nonCausalInterpretation: string;
}

export interface QuickQuasiStripOptions {
  readonly missingCodes?: readonly string[];
  readonly columnLabels?: Readonly<Record<string, string>>;
  readonly outcomeCol?: number;
  readonly runningCol?: number;
  readonly treatmentCol?: number;
  readonly covariateCols?: readonly number[];
  readonly cutoff?: number;
  readonly momentOrder?: 1 | 2;
}

export interface QuickQuasiStripSummary {
  readonly nValidRdd: number;
  readonly nValidEbal: number;
  readonly runningCol: number;
  readonly outcomeCol: number;
  readonly treatmentCol: number;
  readonly covariateCols: readonly number[];
  readonly runningLabel: string;
  readonly outcomeLabel: string;
  readonly treatmentLabel: string;
  readonly rdd: SharpRddResult | null;
  readonly ebal: EntropyBalancingResult | null;
  readonly rddBooktabsMarkdown: string | null;
  readonly ebalBooktabsMarkdown: string | null;
  readonly rddBadgeText: string;
  readonly ebalBadgeText: string;
  readonly summaryText: string;
  readonly overallPassed: boolean;
}

const BANNED_BRACKET_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const ID_OR_META_HEADER_RE =
  /^(?:id|uid|uuid|respondent_id|record_id|duration|elapsed|seconds|time_spent|response_time|样本编号|序号|编号|作答耗时|答题时间|用时)$/iu;

function sanitizeAcademicLabel(raw: string | undefined, fallback: string): string {
  const cleaned = (raw ?? '')
    .replace(BANNED_BRACKET_RE, ' ')
    .replace(/[{}]/gu, ' ')
    .replace(/\*\*/gu, '')
    .replace(/#[0-9A-Fa-f]{6}\b/gu, '')
    .replace(/\bQ\/A\b/giu, '问答')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned || fallback;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function formatNum(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return '0.000';
  const normalized = Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v;
  return normalized.toFixed(digits);
}

function linearQuantileSorted(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.min(1, Math.max(0, q));
  const pos = clamped * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const frac = pos - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/**
 * 求解对称或一般方阵线性方程组 A x = b（列主元高斯消元法，奇异时返回 null）。
 */
function solveLinearSystem(A: readonly (readonly number[])[], b: readonly number[]): number[] | null {
  const m = b.length;
  if (m === 0) return [];
  const aug: number[][] = Array.from({ length: m }, (_, r) => [
    ...A[r].slice(0, m),
    b[r],
  ]);

  for (let col = 0; col < m; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < m; r += 1) {
      const cand = Math.abs(aug[r][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = r;
      }
    }
    if (!Number.isFinite(maxAbs) || maxAbs < 1e-14) {
      return null;
    }
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[col][col];
    for (let r = col + 1; r < m; r += 1) {
      const factor = aug[r][col] / pivot;
      if (factor === 0) continue;
      aug[r][col] = 0;
      for (let c = col + 1; c <= m; c += 1) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  const x = new Array<number>(m).fill(0);
  for (let r = m - 1; r >= 0; r -= 1) {
    let sum = aug[r][m];
    for (let c = r + 1; c < m; c += 1) {
      sum -= aug[r][c] * x[c];
    }
    const val = sum / aug[r][r];
    if (!Number.isFinite(val)) return null;
    x[r] = val;
  }
  return x;
}

function invertMatrix(M: readonly (readonly number[])[], ridge = 0): number[][] | null {
  const m = M.length;
  const reg: number[][] = Array.from({ length: m }, (_, r) =>
    Array.from({ length: m }, (__, c) => M[r][c] + (r === c ? ridge : 0)),
  );
  const cols: number[][] = [];
  for (let j = 0; j < m; j += 1) {
    const ej = new Array<number>(m).fill(0);
    ej[j] = 1;
    const sol = solveLinearSystem(reg, ej);
    if (!sol) return null;
    cols.push(sol);
  }
  return Array.from({ length: m }, (_, r) => Array.from({ length: m }, (__, c) => cols[c][r]));
}

function solveOlsWithSlopeRidge(
  designRows: readonly (readonly number[])[],
  y: readonly number[],
  weights: readonly number[] | null,
  slopeRidge = 1e-12,
): number[] | null {
  const n = designRows.length;
  if (n === 0) return null;
  const p = designRows[0].length;
  const xtwx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xtwy = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i += 1) {
    const w = weights ? weights[i] : 1;
    if (!(w > 0)) continue;
    const row = designRows[i];
    const yi = y[i];
    for (let a = 0; a < p; a += 1) {
      const wa = w * row[a];
      xtwy[a] += wa * yi;
      for (let b = a; b < p; b += 1) {
        xtwx[a][b] += wa * row[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) {
      xtwx[a][b] = xtwx[b][a];
    }
    if (a > 0) {
      xtwx[a][a] += slopeRidge;
    }
  }
  return solveLinearSystem(xtwx, xtwy);
}

/**
 * 计算 Imbens–Kalyanaraman (2012) 插件最优带宽 h_IK 与中间曲率诊断量。
 */
export function computeImbensKalyanaramanBandwidth(
  runningCentered: readonly number[],
  outcome: readonly number[],
  kernel: RddKernelType = 'triangular',
): RddIkDiagnostics {
  const N = runningCentered.length;
  if (N < 16 || outcome.length !== N) {
    throw new Error('Imbens–Kalyanaraman 最优带宽计算至少需要 16 行有效配对观测。');
  }

  const leftAbs: number[] = [];
  const rightAbs: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    if (r < 0) leftAbs.push(Math.abs(r));
    else rightAbs.push(Math.abs(r));
  }
  if (leftAbs.length < 8 || rightAbs.length < 8) {
    throw new Error('断点左右两侧有效观测数均不得少于 8 行。');
  }
  leftAbs.sort((a, b) => a - b);
  rightAbs.sort((a, b) => a - b);

  const smallestPositiveLeft = leftAbs.find(v => v > 1e-12) ?? 1e-6;
  const smallestPositiveRight = rightAbs.find(v => v > 1e-12) ?? 1e-6;

  // Step 1: Pilot density f_hat(c) and conditional variances sigma^2_-, sigma^2_+
  const meanR = runningCentered.reduce((s, v) => s + v, 0) / N;
  const varR = runningCentered.reduce((s, v) => s + (v - meanR) ** 2, 0) / Math.max(N - 1, 1);
  const sdR = Math.max(Math.sqrt(varR), 1e-8);

  const fifthClosest = Math.max(
    leftAbs[Math.min(4, leftAbs.length - 1)],
    rightAbs[Math.min(4, rightAbs.length - 1)],
    smallestPositiveLeft,
    smallestPositiveRight,
  );
  const h1Pilot = Math.max(1.84 * sdR * N ** -0.2, 1.01 * fifthClosest);

  const yPilotLeft: number[] = [];
  const yPilotRight: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    if (r < 0 && Math.abs(r) <= h1Pilot) yPilotLeft.push(outcome[i]);
    else if (r >= 0 && Math.abs(r) <= h1Pilot) yPilotRight.push(outcome[i]);
  }

  const fHatCutoff = Math.max((yPilotLeft.length + yPilotRight.length) / (2 * N * h1Pilot), 1e-6);

  const sampleVarianceFloor = (arr: readonly number[]): number => {
    if (arr.length <= 1) return 1e-8;
    const m = arr.reduce((s, v) => s + v, 0) / arr.length;
    const v = arr.reduce((s, x) => s + (x - m) ** 2, 0) / (arr.length - 1);
    return Math.max(v, 1e-8);
  };
  const sigma2Left = sampleVarianceFloor(yPilotLeft);
  const sigma2Right = sampleVarianceFloor(yPilotRight);

  // Step 2: Global cubic curvature m^(3) and separate side-specific quadratic m^(2)_- , m^(2)_+
  const cubicDesign = runningCentered.map(r => [1, r >= 0 ? 1 : 0, r, r * r, r * r * r]);
  const cubicCoef = solveOlsWithSlopeRidge(cubicDesign, outcome, null, 1e-10);
  const m3HatGlobal = cubicCoef ? 6 * cubicCoef[4] : 0;
  const m3SqSafe = Math.max(m3HatGlobal * m3HatGlobal, 1e-6);

  const nLeft = leftAbs.length;
  const nRight = rightAbs.length;
  const h2LeftRaw = 3.56 * (sigma2Left / (fHatCutoff * m3SqSafe)) ** (1 / 7) * nLeft ** (-1 / 7);
  const h2RightRaw = 3.56 * (sigma2Right / (fHatCutoff * m3SqSafe)) ** (1 / 7) * nRight ** (-1 / 7);

  const sixthLeft = Math.max(leftAbs[Math.min(5, nLeft - 1)], smallestPositiveLeft) * 1.01;
  const sixthRight = Math.max(rightAbs[Math.min(5, nRight - 1)], smallestPositiveRight) * 1.01;
  const h2Left = Math.min(Math.max(h2LeftRaw, sixthLeft), leftAbs[nLeft - 1]);
  const h2Right = Math.min(Math.max(h2RightRaw, sixthRight), rightAbs[nRight - 1]);

  const qLeftDesign: number[][] = [];
  const qLeftY: number[] = [];
  const qRightDesign: number[][] = [];
  const qRightY: number[] = [];
  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    if (r < 0 && Math.abs(r) <= h2Left) {
      qLeftDesign.push([1, r, r * r]);
      qLeftY.push(outcome[i]);
    } else if (r >= 0 && Math.abs(r) <= h2Right) {
      qRightDesign.push([1, r, r * r]);
      qRightY.push(outcome[i]);
    }
  }

  const quadLeft = solveOlsWithSlopeRidge(qLeftDesign, qLeftY, null, 1e-10);
  const quadRight = solveOlsWithSlopeRidge(qRightDesign, qRightY, null, 1e-10);
  const m2Left = quadLeft ? 2 * quadLeft[2] : 0;
  const m2Right = quadRight ? 2 * quadRight[2] : 0;

  const regLeft = (2160 * sigma2Left) / Math.max(qLeftY.length * h2Left ** 4, 1e-12);
  const regRight = (2160 * sigma2Right) / Math.max(qRightY.length * h2Right ** 4, 1e-12);

  // Step 3: Plug-in optimal bandwidth h_IK
  const ck = kernel === 'uniform' ? RDD_IK_UNIFORM_CONSTANT : RDD_IK_TRIANGULAR_CONSTANT;
  const denom = Math.max(fHatCutoff * ((m2Right - m2Left) ** 2 + regRight + regLeft), 1e-12);
  const hIkRaw = ck * ((sigma2Left + sigma2Right) / denom) ** 0.2 * N ** -0.2;

  // Ensure 0.5 * h_IK retains >= 5 positive-weight points and non-zero slope spread on both sides
  const minHalfSupport = 1.02 * Math.max(fifthClosest, smallestPositiveLeft, smallestPositiveRight);
  const hMin = 2.0 * minHalfSupport;
  const hMax = Math.max(leftAbs[nLeft - 1], rightAbs[nRight - 1]);
  const hIk = Math.min(Math.max(hIkRaw, hMin), Math.max(hMax, hMin));

  return {
    hIk,
    h1Pilot,
    fHatCutoff,
    sigma2Left,
    sigma2Right,
    m3HatGlobal,
    h2Left,
    h2Right,
    m2Left,
    m2Right,
    regLeft,
    regRight,
  };
}

/**
 * 驱动变量断点两侧局部对称二项密度连续性（反操纵）检验。
 * 取对称窗半径 h_dens = min(max(0.5 * h_opt, 含至少 20 个观测的最小对称半径), min(max|R_-|, max|R_+|))，
 * 避免数据全局边界不对称造成伪截断偏差，检验 H_0: P(R >= 0 | |R| <= h_dens) = 0.5。
 */
export function computeLocalDensityContinuityTest(
  runningCentered: readonly number[],
  baselineBandwidth: number,
  alpha = RDD_DEFAULT_ALPHA,
): RddDensityContinuityResult {
  const N = runningCentered.length;
  const allAbs = runningCentered.map(r => Math.abs(r)).sort((a, b) => a - b);
  let maxLeftAbs = 0;
  let maxRightAbs = 0;
  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    if (r < 0 && -r > maxLeftAbs) maxLeftAbs = -r;
    if (r >= 0 && r > maxRightAbs) maxRightAbs = r;
  }
  const symmetricSupportCap = Math.max(Math.min(maxLeftAbs, maxRightAbs), 1e-8);
  const r20 = allAbs[Math.min(19, Math.max(0, N - 1))] ?? symmetricSupportCap;
  const windowRadius = Math.min(Math.max(0.5 * baselineBandwidth, r20), symmetricSupportCap);

  let leftCount = 0;
  let rightCount = 0;
  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    if (r >= -windowRadius && r < 0) leftCount += 1;
    else if (r >= 0 && r <= windowRadius) rightCount += 1;
  }
  const totalLocalCount = leftCount + rightCount;
  if (totalLocalCount === 0) {
    return {
      windowRadius,
      leftCount: 0,
      rightCount: 0,
      totalLocalCount: 0,
      rightShare: 0.5,
      zDensity: 0,
      pDensity: 1,
      manipulationPassed: true,
    };
  }
  const rightShare = rightCount / totalLocalCount;
  const zDensity = (rightCount - 0.5 * totalLocalCount) / Math.sqrt(0.25 * totalLocalCount);
  const pDensity = Math.min(1, Math.max(0, 2 * normalUpper(Math.abs(zDensity))));

  return {
    windowRadius,
    leftCount,
    rightCount,
    totalLocalCount,
    rightShare,
    zDensity,
    pDensity,
    manipulationPassed: pDensity >= alpha,
  };
}

interface LocalLinearFitInternal {
  readonly estimate: RddBandwidthEstimate;
  readonly covMatrix: readonly (readonly number[])[];
  readonly theta: readonly number[];
}

function fitLocalLinearAtBandwidth(
  runningCentered: readonly number[],
  outcome: readonly number[],
  bandwidth: number,
  multiplier: number,
  label: string,
  treatmentAboveCutoff: boolean,
  kernel: RddKernelType,
  seMode: RddSeMode,
  alpha: number,
): LocalLinearFitInternal {
  const N = runningCentered.length;
  const zRows: number[][] = [];
  const ySub: number[] = [];
  const wSub: number[] = [];
  let nLeft = 0;
  let nRight = 0;

  for (let i = 0; i < N; i += 1) {
    const r = runningCentered[i];
    const absR = Math.abs(r);
    const w =
      kernel === 'uniform'
        ? absR <= bandwidth
          ? 1
          : 0
        : absR < bandwidth
          ? 1 - absR / bandwidth
          : 0;
    if (!(w > 0)) continue;
    const isRight = r >= 0 ? 1 : 0;
    const d = treatmentAboveCutoff ? isRight : 1 - isRight;
    if (isRight === 1) nRight += 1;
    else nLeft += 1;
    zRows.push([1, d, r * (1 - isRight), r * isRight]);
    ySub.push(outcome[i]);
    wSub.push(w);
  }

  const nEffective = zRows.length;
  if (nLeft < 3 || nRight < 3 || nEffective < 6) {
    throw new Error(
      `局部带宽 h = ${formatNum(bandwidth, 4)} 窗内两侧有效观测不足（左侧 ${nLeft} 行、右侧 ${nRight} 行），请适度放宽带宽或检查阈值位置。`,
    );
  }

  const p = 4;
  const ztwz: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const ztwy = new Array<number>(p).fill(0);
  for (let i = 0; i < nEffective; i += 1) {
    const w = wSub[i];
    const z = zRows[i];
    const y = ySub[i];
    for (let a = 0; a < p; a += 1) {
      const wa = w * z[a];
      ztwy[a] += wa * y;
      for (let b = a; b < p; b += 1) {
        ztwz[a][b] += wa * z[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) {
      ztwz[a][b] = ztwz[b][a];
    }
  }

  let invZtwz = invertMatrix(ztwz, 0);
  if (!invZtwz) {
    invZtwz = invertMatrix(ztwz, 1e-10);
  }
  if (!invZtwz) {
    throw new Error('断点邻域内驱动变量缺乏有效变异，局部线性加权矩阵不可逆。');
  }

  const theta = new Array<number>(p).fill(0);
  for (let a = 0; a < p; a += 1) {
    let s = 0;
    for (let b = 0; b < p; b += 1) s += invZtwz[a][b] * ztwy[b];
    theta[a] = s;
  }

  const df = Math.max(nEffective - p, 1);
  const hc1Scale = seMode === 'hc1' ? nEffective / df : 1;
  const meat: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));

  for (let i = 0; i < nEffective; i += 1) {
    const z = zRows[i];
    const w = wSub[i];
    let fitted = 0;
    for (let a = 0; a < p; a += 1) fitted += z[a] * theta[a];
    const resid = ySub[i] - fitted;

    let weightSqResidSq = w * w * resid * resid * hc1Scale;
    if (seMode === 'hc2') {
      let leverage = 0;
      for (let a = 0; a < p; a += 1) {
        for (let b = 0; b < p; b += 1) {
          leverage += z[a] * invZtwz[a][b] * z[b];
        }
      }
      const hii = Math.min(0.99, Math.max(0, w * leverage));
      weightSqResidSq = (w * w * resid * resid) / Math.max(1 - hii, 0.01);
    }

    for (let a = 0; a < p; a += 1) {
      for (let b = a; b < p; b += 1) {
        meat[a][b] += weightSqResidSq * z[a] * z[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) {
      meat[a][b] = meat[b][a];
    }
  }

  // V = invZtwz * meat * invZtwz
  const temp: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < p; b += 1) {
      let s = 0;
      for (let k = 0; k < p; k += 1) s += invZtwz[a][k] * meat[k][b];
      temp[a][b] = s;
    }
  }
  const covMatrix: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < p; b += 1) {
      let s = 0;
      for (let k = 0; k < p; k += 1) s += temp[a][k] * invZtwz[k][b];
      covMatrix[a][b] = s;
    }
  }

  const tauRdd = theta[1];
  const seRobust = Math.sqrt(Math.max(covMatrix[1][1], 0));
  const tStat =
    seRobust > 1e-12 ? tauRdd / seRobust : Math.abs(tauRdd) <= 1e-12 ? 0 : Math.sign(tauRdd) * 1e6;
  const pValue = seRobust > 1e-12 ? tTwoSided(tStat, df) : Math.abs(tauRdd) <= 1e-12 ? 1 : 0;
  const tCrit = tCritical(alpha, df);
  const ciLower = tauRdd - tCrit * seRobust;
  const ciUpper = tauRdd + tCrit * seRobust;

  // Left limit at c^- and right limit at c^+
  const interceptLeft = treatmentAboveCutoff ? theta[0] : theta[0] + theta[1];
  const interceptRight = treatmentAboveCutoff ? theta[0] + theta[1] : theta[0];
  const slopeLeft = theta[2];
  const slopeRight = theta[3];

  return {
    estimate: {
      multiplier,
      label,
      bandwidth,
      nLeft,
      nRight,
      nEffective,
      df,
      interceptLeft,
      interceptRight,
      slopeLeft,
      slopeRight,
      tauRdd,
      seRobust,
      tStat,
      pValue,
      ciLower,
      ciUpper,
      significant: pValue < alpha,
      directionConsistent: true,
    },
    covMatrix,
    theta,
  };
}

/**
 * 第 19 大高阶方法：精确断点回归设计（Sharp RDD · 局部线性核加权最小二乘、IK 最优带宽与连续性检验）。
 */
export function computeSharpRddLocalLinear(input: SharpRddInput): SharpRddResult {
  if (!Array.isArray(input.running) || !Array.isArray(input.outcome)) {
    throw new Error('精确断点回归需要提供等长的驱动变量与结果变量数组。');
  }
  if (input.running.length !== input.outcome.length) {
    throw new Error('驱动变量列与结果变量列的样本总行数必须一致。');
  }

  const alpha = input.alpha ?? RDD_DEFAULT_ALPHA;
  if (!(alpha > 0 && alpha < 0.5)) {
    throw new Error('显著性水平 α 须处于 (0, 0.5) 区间内（标准设定为 0.05）。');
  }

  const kernel: RddKernelType = input.kernel ?? 'triangular';
  if (kernel !== 'triangular' && kernel !== 'uniform') {
    throw new Error('断点回归核函数仅支持三角核（triangular）或矩形核（uniform）。');
  }

  const seMode: RddSeMode = input.seMode ?? 'hc1';
  if (seMode !== 'hc1' && seMode !== 'hc2') {
    throw new Error('异方差稳健标准误模式仅支持 HC1 或 HC2。');
  }

  const nTotal = input.running.length;
  const xValid: number[] = [];
  const yValid: number[] = [];
  for (let i = 0; i < nTotal; i += 1) {
    const xv = input.running[i];
    const yv = input.outcome[i];
    if (isFiniteNum(xv) && isFiniteNum(yv)) {
      xValid.push(xv);
      yValid.push(yv);
    }
  }

  const nValid = xValid.length;
  if (nValid < 20) {
    throw new Error(
      `逐行剔除缺失值后完整配对案例数 n = ${nValid}，低于精确断点回归所需的最低样本量（至少 20 行）。`,
    );
  }

  const sortedX = [...xValid].sort((a, b) => a - b);
  if (sortedX[sortedX.length - 1] - sortedX[0] <= 1e-10) {
    throw new Error('驱动变量几乎为常数，无法构建断点阈值两侧的连续分布。');
  }

  const cutoffAutoMedian = !isFiniteNum(input.cutoff);
  const cutoff = isFiniteNum(input.cutoff)
    ? input.cutoff
    : 0.5 * (sortedX[Math.floor((nValid - 1) / 2)] + sortedX[Math.ceil((nValid - 1) / 2)]);

  const treatmentAboveCutoff = input.treatmentAboveCutoff ?? true;
  const runningCentered = xValid.map(x => x - cutoff);

  const leftDistances: number[] = [];
  const rightDistances: number[] = [];
  for (let i = 0; i < nValid; i += 1) {
    const r = runningCentered[i];
    if (r < 0) leftDistances.push(-r);
    else rightDistances.push(r);
  }
  if (leftDistances.length < 8 || rightDistances.length < 8) {
    throw new Error(
      `阈值 c = ${formatNum(cutoff, 3)} 左侧样本为 ${leftDistances.length} 行、右侧样本为 ${rightDistances.length} 行，两侧均须至少包含 8 行有效观测。`,
    );
  }
  leftDistances.sort((a, b) => a - b);
  rightDistances.sort((a, b) => a - b);

  if (leftDistances[leftDistances.length - 1] - leftDistances[0] <= 1e-12 && leftDistances[0] === 0) {
    throw new Error('断点左侧驱动变量缺乏离散度，无法拟合局部线性斜率。');
  }
  if (rightDistances[rightDistances.length - 1] <= 1e-12) {
    throw new Error('断点右侧观测全部堆积于阈值点，缺乏局部线性斜率识别所需的连续变异。');
  }

  const ikDiagnostics = computeImbensKalyanaramanBandwidth(runningCentered, yValid, kernel);
  const bandwidthUsed =
    input.bandwidth !== undefined ? input.bandwidth : ikDiagnostics.hIk;
  if (!isFiniteNum(bandwidthUsed) || bandwidthUsed <= 0) {
    throw new Error('断点回归局部带宽 h 必须为严格正有限实数。');
  }

  const rawMultipliers =
    input.bandwidthMultipliers && input.bandwidthMultipliers.length >= 2
      ? input.bandwidthMultipliers
      : RDD_DEFAULT_BANDWIDTH_MULTIPLIERS;
  for (const m of rawMultipliers) {
    if (!isFiniteNum(m) || m <= 0) {
      throw new Error('多档带宽敏感性乘数必须全部为正数（标准设定为 0.5、1.0、1.5、2.0）。');
    }
  }

  // Baseline fit at 1.0 * bandwidthUsed
  const baselineFit = fitLocalLinearAtBandwidth(
    runningCentered,
    yValid,
    bandwidthUsed,
    1.0,
    `1.0h（基准带宽 h = ${formatNum(bandwidthUsed, 3)}）`,
    treatmentAboveCutoff,
    kernel,
    seMode,
    alpha,
  );
  const baselineTau = baselineFit.estimate.tauRdd;

  // Minimum feasible bandwidth for ultra-narrow sensitivity multipliers on custom user bandwidths
  const minFeasibleHalf =
    1.02 *
    Math.max(
      leftDistances[Math.min(3, leftDistances.length - 1)],
      rightDistances[Math.min(3, rightDistances.length - 1)],
      leftDistances.find(v => v > 1e-12) ?? 1e-6,
      rightDistances.find(v => v > 1e-12) ?? 1e-6,
    );

  const bandwidthGrid: RddBandwidthEstimate[] = rawMultipliers.map(mult => {
    const candidateH = Math.max(mult * bandwidthUsed, minFeasibleHalf);
    const label =
      Math.abs(mult - 1.0) <= 1e-9
        ? `1.0h 基准窗（h = ${formatNum(candidateH, 3)}）`
        : `${formatNum(mult, 1)}h 敏感窗（h = ${formatNum(candidateH, 3)}）`;
    const subFit =
      Math.abs(candidateH - bandwidthUsed) <= 1e-12
        ? baselineFit
        : fitLocalLinearAtBandwidth(
            runningCentered,
            yValid,
            candidateH,
            mult,
            label,
            treatmentAboveCutoff,
            kernel,
            seMode,
            alpha,
          );
    const dirSame =
      Math.abs(baselineTau) <= 1e-12
        ? true
        : subFit.estimate.tauRdd * baselineTau > 0;
    return {
      ...subFit.estimate,
      multiplier: mult,
      label,
      directionConsistent: dirSame,
    };
  });

  const consistentDirectionCount = bandwidthGrid.filter(g => g.directionConsistent).length;
  const consistentSignificanceCount = bandwidthGrid.filter(
    g => g.directionConsistent && g.significant,
  ).length;
  const bandwidthRobustPassed =
    consistentDirectionCount === bandwidthGrid.length &&
    (!baselineFit.estimate.significant ||
      consistentSignificanceCount >= Math.max(2, Math.ceil(bandwidthGrid.length * 0.75)));

  const densityTest = computeLocalDensityContinuityTest(runningCentered, bandwidthUsed, alpha);

  // Binned scatter points & local linear fitted curves with 95% CI for Plot #21
  const binCountPerSide = Math.min(25, Math.max(4, Math.round(input.binCountPerSide ?? 10)));
  const plotLeftSpan = Math.min(1.5 * bandwidthUsed, leftDistances[leftDistances.length - 1]);
  const plotRightSpan = Math.min(1.5 * bandwidthUsed, rightDistances[rightDistances.length - 1]);
  const binnedPoints: RddBinnedPoint[] = [];

  if (plotLeftSpan > 1e-12) {
    const stepL = plotLeftSpan / binCountPerSide;
    for (let b = 0; b < binCountPerSide; b += 1) {
      const rLo = -plotLeftSpan + b * stepL;
      const rHi = b === binCountPerSide - 1 ? 0 : rLo + stepL;
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < nValid; i += 1) {
        const r = runningCentered[i];
        if (r >= rLo && r < rHi) {
          xs.push(xValid[i]);
          ys.push(yValid[i]);
        }
      }
      if (xs.length > 0) {
        const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
        const my = ys.reduce((s, v) => s + v, 0) / ys.length;
        const vy =
          ys.length > 1
            ? ys.reduce((s, v) => s + (v - my) ** 2, 0) / (ys.length * (ys.length - 1))
            : 0;
        binnedPoints.push({
          side: 'left',
          binIndex: b,
          binLower: cutoff + rLo,
          binUpper: cutoff + rHi,
          binCenter: cutoff + 0.5 * (rLo + rHi),
          meanX: mx,
          meanCenteredX: mx - cutoff,
          meanY: my,
          seY: Math.sqrt(Math.max(vy, 0)),
          count: xs.length,
        });
      }
    }
  }

  if (plotRightSpan > 1e-12) {
    const stepR = plotRightSpan / binCountPerSide;
    for (let b = 0; b < binCountPerSide; b += 1) {
      const rLo = b * stepR;
      const rHi = b === binCountPerSide - 1 ? plotRightSpan + 1e-12 : rLo + stepR;
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < nValid; i += 1) {
        const r = runningCentered[i];
        if (r >= rLo && (b === binCountPerSide - 1 ? r <= plotRightSpan : r < rHi)) {
          xs.push(xValid[i]);
          ys.push(yValid[i]);
        }
      }
      if (xs.length > 0) {
        const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
        const my = ys.reduce((s, v) => s + v, 0) / ys.length;
        const vy =
          ys.length > 1
            ? ys.reduce((s, v) => s + (v - my) ** 2, 0) / (ys.length * (ys.length - 1))
            : 0;
        binnedPoints.push({
          side: 'right',
          binIndex: b,
          binLower: cutoff + rLo,
          binUpper: cutoff + Math.min(rHi, plotRightSpan),
          binCenter: cutoff + 0.5 * (rLo + Math.min(rHi, plotRightSpan)),
          meanX: mx,
          meanCenteredX: mx - cutoff,
          meanY: my,
          seY: Math.sqrt(Math.max(vy, 0)),
          count: xs.length,
        });
      }
    }
  }

  const curveGridPoints = 15;
  const tCritBase = tCritical(alpha, baselineFit.estimate.df);
  const evalCurvePoint = (side: 'left' | 'right', rVal: number): RddFittedCurvePoint => {
    const isRight = side === 'right' ? 1 : 0;
    const d = treatmentAboveCutoff ? isRight : 1 - isRight;
    const zVec = [1, d, rVal * (1 - isRight), rVal * isRight];
    let yHat = 0;
    for (let a = 0; a < 4; a += 1) yHat += zVec[a] * baselineFit.theta[a];
    let varFit = 0;
    for (let a = 0; a < 4; a += 1) {
      for (let b = 0; b < 4; b += 1) {
        varFit += zVec[a] * baselineFit.covMatrix[a][b] * zVec[b];
      }
    }
    const seFit = Math.sqrt(Math.max(varFit, 0));
    return {
      side,
      x: cutoff + rVal,
      centeredX: rVal,
      yHat,
      seFit,
      ciLower: yHat - tCritBase * seFit,
      ciUpper: yHat + tCritBase * seFit,
    };
  };

  const fitSpanLeft = Math.min(bandwidthUsed, leftDistances[leftDistances.length - 1]);
  const fitSpanRight = Math.min(bandwidthUsed, rightDistances[rightDistances.length - 1]);
  const fittedCurveLeft: RddFittedCurvePoint[] = Array.from({ length: curveGridPoints }, (_, idx) => {
    const rVal = -fitSpanLeft + (idx / (curveGridPoints - 1)) * fitSpanLeft;
    return evalCurvePoint('left', rVal);
  });
  const fittedCurveRight: RddFittedCurvePoint[] = Array.from({ length: curveGridPoints }, (_, idx) => {
    const rVal = (idx / (curveGridPoints - 1)) * fitSpanRight;
    return evalCurvePoint('right', rVal);
  });

  const runningLabel = sanitizeAcademicLabel(input.runningLabel, '连续驱动变量');
  const outcomeLabel = sanitizeAcademicLabel(input.outcomeLabel, '核心结果变量');
  const cutoffLabel = sanitizeAcademicLabel(input.cutoffLabel, '准入阈值');

  const warningCodes: SharpRddWarningCode[] = [];
  const warningMessages: string[] = [];

  if (!densityTest.manipulationPassed) {
    warningCodes.push(RDD_DENSITY_MANIPULATION_WARNING);
    warningMessages.push(
      `驱动变量“${runningLabel}”在阈值 c = ${formatNum(cutoff, 3)} 对称邻域内的局部二项密度连续性检验显著偏离均匀对称（左 ${densityTest.leftCount} 例 vs 右 ${densityTest.rightCount} 例，z = ${formatNum(densityTest.zDensity, 3)}，${formatEmpiricalP(densityTest.pDensity, true)}），提示受访个体可能存在跨线自选择堆聚，须退守局部条件均值对比口径，不宜作为准自然随机化证据。`,
    );
  }
  if (!bandwidthRobustPassed) {
    warningCodes.push(RDD_BANDWIDTH_FRAGILE_WARNING);
    warningMessages.push(
      `四档带宽敏感性序列（0.5h 至 2.0h）中方向一致数为 ${consistentDirectionCount}/${bandwidthGrid.length}、同向显著数为 ${consistentSignificanceCount}/${bandwidthGrid.length}，局部跃迁估计对带宽宽度较为敏感，解读时须报告完整带宽区间。`,
    );
  }
  if (baselineFit.estimate.nEffective < 30) {
    warningCodes.push(RDD_SPARSE_WINDOW_NOTICE);
    warningMessages.push(
      `基准局部带宽窗内有效样本量 n_h = ${baselineFit.estimate.nEffective} 偏小，建议结合 1.5h 与 2.0h 宽窗结果交叉审阅置信区间宽度。`,
    );
  }

  const kernelName = kernel === 'triangular' ? '三角核' : '矩形核';
  const seName = seMode.toUpperCase();
  const quasiExperimentValid = densityTest.manipulationPassed && bandwidthRobustPassed;

  const interpretation = !densityTest.manipulationPassed
    ? `围绕${cutoffLabel} c = ${formatNum(cutoff, 3)} 采用一阶局部线性${kernelName}加权最小二乘（禁用四阶及以上全局高次多项式以规避边界过拟合），Imbens–Kalyanaraman 最优带宽 h_IK = ${formatNum(ikDiagnostics.hIk, 3)}，基准带宽窗（n_h = ${baselineFit.estimate.nEffective}）测得阈值处局部差值为 ${formatNum(baselineFit.estimate.tauRdd, 3)}（${seName} 稳健 SE = ${formatNum(baselineFit.estimate.seRobust, 3)}，Student's t = ${formatNum(baselineFit.estimate.tStat, 2)}，${formatEmpiricalP(baselineFit.estimate.pValue, true)}）；但局部密度连续性检验检出显著非对称堆聚（z = ${formatNum(densityTest.zDensity, 2)}，${formatEmpiricalP(densityTest.pDensity, true)}），局部随机化前提未获满足，本文仅将其作为阈值两侧描述性差异参考。`
    : `围绕${cutoffLabel} c = ${formatNum(cutoff, 3)} 采用一阶局部线性${kernelName}加权最小二乘（禁用四阶及以上全局高次多项式以规避边界过拟合），驱动变量局部密度连续性检验未见人为跨线堆聚异常（左 ${densityTest.leftCount} 例 vs 右 ${densityTest.rightCount} 例，z = ${formatNum(densityTest.zDensity, 2)}，${formatEmpiricalP(densityTest.pDensity, true)}）；在基准带宽 h = ${formatNum(bandwidthUsed, 3)}（h_IK = ${formatNum(ikDiagnostics.hIk, 3)}，窗内有效样本 n_h = ${baselineFit.estimate.nEffective}）下，“${outcomeLabel}”在阈值处的局部净跃迁关联效应 τ̂_RDD = ${formatNum(baselineFit.estimate.tauRdd, 3)}（${seName} 稳健 SE = ${formatNum(baselineFit.estimate.seRobust, 3)}，Student's t = ${formatNum(baselineFit.estimate.tStat, 2)}，${formatEmpiricalP(baselineFit.estimate.pValue, true)}，95% CI 为 (${formatNum(baselineFit.estimate.ciLower, 3)}, ${formatNum(baselineFit.estimate.ciUpper, 3)})），且跨 0.5h 至 2.0h 四档带宽方向一致数为 ${consistentDirectionCount}/${bandwidthGrid.length}。`;

  const caption = sanitizeAcademicLabel(
    input.caption,
    `${outcomeLabel}在${cutoffLabel}（c = ${formatNum(cutoff, 3)}）处的局部线性断点回归与多带宽敏感性检验`,
  );
  const headers = [
    '带宽规格',
    '局部带宽 h',
    '窗内样本 (左/右)',
    '局部跃迁 τ̂_RDD',
    '稳健标准误 SE',
    "Student's t",
    'p 值',
    '95% 置信区间',
  ];
  const rows: string[][] = bandwidthGrid.map(g => [
    g.label,
    formatNum(g.bandwidth, 3),
    `${g.nEffective} (${g.nLeft}/${g.nRight})`,
    formatNum(g.tauRdd, 3),
    formatNum(g.seRobust, 3),
    formatNum(g.tStat, 2),
    formatEmpiricalP(g.pValue, false),
    `(${formatNum(g.ciLower, 3)}, ${formatNum(g.ciUpper, 3)})`,
  ]);
  rows.push([
    '断点局部密度连续性核验',
    formatNum(densityTest.windowRadius, 3),
    `${densityTest.totalLocalCount} (${densityTest.leftCount}/${densityTest.rightCount})`,
    `右占比 ${(densityTest.rightShare * 100).toFixed(1)}%`,
    '—',
    `z = ${formatNum(densityTest.zDensity, 2)}`,
    formatEmpiricalP(densityTest.pDensity, false),
    densityTest.manipulationPassed ? '连续性通过（无跨线堆聚）' : '密度偏离（警惕跨线自选择）',
  ]);
  const note = `注：全样本有效配对观测 N = ${nValid}（左侧 ${leftDistances.length} 例、右侧 ${rightDistances.length} 例）；采用一阶局部线性${kernelName}加权最小二乘估计与 ${seName} 异方差稳健标准误，Imbens–Kalyanaraman 插件最优带宽 h_IK = ${formatNum(ikDiagnostics.hIk, 3)}；末行报告局部对称二项密度连续性反操纵检验。`;

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:sharp-rdd'),
    warnings: warningMessages,
    nTotal,
    nValid,
    excludedMissingCount: nTotal - nValid,
    nLeftTotal: leftDistances.length,
    nRightTotal: rightDistances.length,
    cutoff,
    cutoffAutoMedian,
    treatmentAboveCutoff,
    kernel,
    seMode,
    alpha,
    polynomialOrder: 1,
    hIk: ikDiagnostics.hIk,
    bandwidthUsed,
    ikDiagnostics,
    baseline: baselineFit.estimate,
    tauRdd: baselineFit.estimate.tauRdd,
    seRobust: baselineFit.estimate.seRobust,
    tStat: baselineFit.estimate.tStat,
    df: baselineFit.estimate.df,
    pValue: baselineFit.estimate.pValue,
    ciLower: baselineFit.estimate.ciLower,
    ciUpper: baselineFit.estimate.ciUpper,
    interceptLeft: baselineFit.estimate.interceptLeft,
    interceptRight: baselineFit.estimate.interceptRight,
    slopeLeft: baselineFit.estimate.slopeLeft,
    slopeRight: baselineFit.estimate.slopeRight,
    bandwidthGrid,
    consistentDirectionCount,
    consistentSignificanceCount,
    bandwidthRobustPassed,
    densityTest,
    zDensity: densityTest.zDensity,
    pDensity: densityTest.pDensity,
    manipulationPassed: densityTest.manipulationPassed,
    quasiExperimentValid,
    binnedPoints,
    binnedScatter: binnedPoints,
    fittedCurveLeft,
    fittedCurveRight,
    runningLabel,
    outcomeLabel,
    cutoffLabel,
    warningCodes,
    warningMessages,
    interpretation,
    nonCausalInterpretation: interpretation,
  };
}

/**
 * 构建精确断点回归（Sharp RDD）多带宽敏感性与密度连续性检验标准三线表。
 */
export function buildSharpRddBooktabs(input: SharpRddInput): SharpRddResult {
  return computeSharpRddLocalLinear(input);
}

/**
 * 将正权重向量投影至带单点上界约束的定和单纯形 {0 <= w_i <= upperCap, sum(w_i) = targetSum}（精确注水算法）。
 */
export function projectBoundedSumWeights(
  weights: readonly number[],
  targetSum: number,
  upperCap: number,
): {
  readonly weights: number[];
  readonly trimmed: boolean;
  readonly cappedCount: number;
} {
  const n = weights.length;
  if (n === 0) return { weights: [], trimmed: false, cappedCount: 0 };
  const effectiveCap = Math.max(upperCap, (targetSum / n) * 1.000001);

  const w = weights.map(v => Math.max(0, v));
  const initSum = w.reduce((s, v) => s + v, 0);
  if (initSum > 0) {
    const scale = targetSum / initSum;
    for (let i = 0; i < n; i += 1) w[i] *= scale;
  } else {
    w.fill(targetSum / n);
  }

  let currentMax = 0;
  for (let i = 0; i < n; i += 1) {
    if (w[i] > currentMax) currentMax = w[i];
  }
  if (currentMax <= effectiveCap + 1e-12) {
    return { weights: w, trimmed: false, cappedCount: 0 };
  }

  const fixed = new Array<boolean>(n).fill(false);
  let cappedCount = 0;
  for (let iter = 0; iter < n; iter += 1) {
    let newlyCapped = 0;
    let fixedSum = 0;
    let freeSum = 0;
    let freeCount = 0;

    for (let i = 0; i < n; i += 1) {
      if (fixed[i]) {
        fixedSum += effectiveCap;
      } else if (w[i] >= effectiveCap) {
        fixed[i] = true;
        w[i] = effectiveCap;
        fixedSum += effectiveCap;
        newlyCapped += 1;
        cappedCount += 1;
      } else {
        freeSum += w[i];
        freeCount += 1;
      }
    }

    if (newlyCapped === 0) break;
    const remaining = Math.max(0, targetSum - fixedSum);
    if (freeCount === 0) break;

    if (freeSum > 1e-15) {
      const factor = remaining / freeSum;
      for (let i = 0; i < n; i += 1) {
        if (!fixed[i]) w[i] *= factor;
      }
    } else {
      const uniformFree = remaining / freeCount;
      for (let i = 0; i < n; i += 1) {
        if (!fixed[i]) w[i] = uniformFree;
      }
    }
  }

  return { weights: w, trimmed: cappedCount > 0, cappedCount };
}

/**
 * 25 步带微弱岭惩罚的确定性 IRLS 逻辑回归倾向得分估计（供 Love 图未加权 vs Logit-IPW vs EBAL 三态对比）。
 */
function fitLogisticPropensityIpwControlWeights(
  treatment: readonly number[],
  covariateMatrixRowMajor: readonly (readonly number[])[],
): number[] {
  const n = treatment.length;
  const k = covariateMatrixRowMajor[0]?.length ?? 0;
  const p = k + 1;

  // Standardize covariates for numerical stability in IRLS
  const means = new Array<number>(k).fill(0);
  const sds = new Array<number>(k).fill(1);
  for (let j = 0; j < k; j += 1) {
    let s = 0;
    for (let i = 0; i < n; i += 1) s += covariateMatrixRowMajor[i][j];
    means[j] = s / n;
    let v = 0;
    for (let i = 0; i < n; i += 1) v += (covariateMatrixRowMajor[i][j] - means[j]) ** 2;
    sds[j] = Math.max(Math.sqrt(v / Math.max(n - 1, 1)), 1e-8);
  }

  const zDesign: number[][] = Array.from({ length: n }, (_, i) => [
    1,
    ...Array.from({ length: k }, (__, j) => (covariateMatrixRowMajor[i][j] - means[j]) / sds[j]),
  ]);

  const beta = new Array<number>(p).fill(0);
  const ridge = 1e-6;

  for (let iter = 0; iter < 25; iter += 1) {
    const grad = new Array<number>(p).fill(0);
    const hess: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));

    for (let i = 0; i < n; i += 1) {
      const z = zDesign[i];
      let eta = 0;
      for (let a = 0; a < p; a += 1) eta += z[a] * beta[a];
      eta = Math.min(18, Math.max(-18, eta));
      const prob = 1 / (1 + Math.exp(-eta));
      const diff = prob - treatment[i];
      const w = Math.max(prob * (1 - prob), 1e-6);

      for (let a = 0; a < p; a += 1) {
        grad[a] += diff * z[a];
        const wz = w * z[a];
        for (let b = a; b < p; b += 1) {
          hess[a][b] += wz * z[b];
        }
      }
    }
    for (let a = 0; a < p; a += 1) {
      for (let b = 0; b < a; b += 1) hess[a][b] = hess[b][a];
      if (a > 0) {
        grad[a] += ridge * beta[a];
        hess[a][a] += ridge;
      }
    }

    const step = solveLinearSystem(hess, grad.map(g => -g));
    if (!step) break;
    let maxStep = 0;
    for (let a = 0; a < p; a += 1) {
      beta[a] += step[a];
      if (Math.abs(step[a]) > maxStep) maxStep = Math.abs(step[a]);
    }
    if (maxStep < 1e-7) break;
  }

  const rawControlOdds: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (treatment[i] !== 0) continue;
    const z = zDesign[i];
    let eta = 0;
    for (let a = 0; a < p; a += 1) eta += z[a] * beta[a];
    const prob = Math.min(0.95, Math.max(0.05, 1 / (1 + Math.exp(-Math.min(18, Math.max(-18, eta))))));
    rawControlOdds.push(prob / (1 - prob));
  }
  const sumOdds = rawControlOdds.reduce((s, v) => s + v, 0);
  if (!(sumOdds > 0)) {
    return new Array<number>(rawControlOdds.length).fill(1 / Math.max(rawControlOdds.length, 1));
  }
  return rawControlOdds.map(v => v / sumOdds);
}

/**
 * 第 20 大高阶方法：Hainmueller (2012) 熵平衡精确矩匹配加权（EBAL · 阻尼牛顿对偶优化与双重平衡 ATT_EBAL）。
 */
export function computeEntropyBalancingAtt(input: EntropyBalancingInput): EntropyBalancingResult {
  if (!Array.isArray(input.treatment) || !Array.isArray(input.outcome) || !Array.isArray(input.covariates)) {
    throw new Error('熵平衡精确矩加权需要提供处理指示列、结果列与至少 1 列协变量矩阵。');
  }
  const nTotal = input.treatment.length;
  if (input.outcome.length !== nTotal) {
    throw new Error('处理变量列与结果变量列的样本总行数必须一致。');
  }
  const kCount = input.covariates.length;
  if (kCount < 1 || kCount > 15) {
    throw new Error('熵平衡协变量维度须处于 1 至 15 列之间。');
  }
  for (let j = 0; j < kCount; j += 1) {
    if (!Array.isArray(input.covariates[j]) || input.covariates[j].length !== nTotal) {
      throw new Error(`第 ${j + 1} 个协变量列的样本行数与处理变量不一致。`);
    }
  }

  const momentOrder: 1 | 2 = input.momentOrder ?? 1;
  if (momentOrder !== 1 && momentOrder !== 2) {
    throw new Error('熵平衡矩匹配阶数仅支持一阶均值（1）或一阶均值加二阶方差（2）。');
  }

  const maxWeightRatioCap = input.maxWeightRatio ?? EBAL_DEFAULT_MAX_WEIGHT_RATIO;
  if (!isFiniteNum(maxWeightRatioCap) || maxWeightRatioCap < 1.5 || maxWeightRatioCap > 100) {
    throw new Error('控制组权重最大倍数上界须处于 [1.5, 100] 区间内（推荐设定为 10.0）。');
  }

  const tolerance = input.tolerance ?? EBAL_DEFAULT_TOLERANCE;
  const maxIter = Math.min(500, Math.max(20, Math.round(input.maxIter ?? EBAL_DEFAULT_MAX_ITER)));
  const alpha = input.alpha ?? EBAL_DEFAULT_ALPHA;
  if (!(alpha > 0 && alpha < 0.5)) {
    throw new Error('显著性水平 α 须处于 (0, 0.5) 区间内（标准设定为 0.05）。');
  }

  // Row-wise complete-case extraction without imputation
  const tValid: number[] = [];
  const yValid: number[] = [];
  const xValidRows: number[][] = [];

  for (let i = 0; i < nTotal; i += 1) {
    const tv = input.treatment[i];
    const yv = input.outcome[i];
    if (!isFiniteNum(tv) || !isFiniteNum(yv)) continue;
    if (tv !== 0 && tv !== 1) {
      throw new Error('熵平衡处理变量必须为二值 0/1 编码（1 代表处理组，0 代表控制组）。');
    }
    const rowCov = new Array<number>(kCount);
    let ok = true;
    for (let j = 0; j < kCount; j += 1) {
      const cv = input.covariates[j][i];
      if (!isFiniteNum(cv)) {
        ok = false;
        break;
      }
      rowCov[j] = cv;
    }
    if (!ok) continue;
    tValid.push(tv);
    yValid.push(yv);
    xValidRows.push(rowCov);
  }

  const nValid = tValid.length;
  if (nValid < 20) {
    throw new Error(
      `逐行剔除缺失值后完整案例数 n = ${nValid}，低于熵平衡校准所需的最低样本量（至少 20 行）。`,
    );
  }

  const treatedIdx: number[] = [];
  const controlIdx: number[] = [];
  for (let i = 0; i < nValid; i += 1) {
    if (tValid[i] === 1) treatedIdx.push(i);
    else controlIdx.push(i);
  }

  const nTreated = treatedIdx.length;
  const nControl = controlIdx.length;
  if (nTreated < 8 || nControl < Math.max(10, kCount + 3)) {
    throw new Error(
      `处理组有效样本 n_1 = ${nTreated}、控制组有效样本 n_0 = ${nControl}，要求处理组至少 8 行且控制组至少 max(10, K + 3) 行。`,
    );
  }

  const treatmentLabel = sanitizeAcademicLabel(input.treatmentLabel, '核心干预处理');
  const outcomeLabel = sanitizeAcademicLabel(input.outcomeLabel, '核心结果变量');
  const covariateLabels = Array.from({ length: kCount }, (_, j) =>
    sanitizeAcademicLabel(input.covariateLabels?.[j], `协变量${j + 1}`),
  );

  // Per-covariate treated & control sample statistics
  const mu1 = new Array<number>(kCount).fill(0);
  const mu0 = new Array<number>(kCount).fill(0);
  const s1Sq = new Array<number>(kCount).fill(0);
  const s0Sq = new Array<number>(kCount).fill(0);
  const s1 = new Array<number>(kCount).fill(0);
  const pooledSd = new Array<number>(kCount).fill(0);
  const isBinaryCov = new Array<boolean>(kCount).fill(false);

  for (let j = 0; j < kCount; j += 1) {
    const distinct = new Set<number>();
    let sum1 = 0;
    let sum0 = 0;
    for (const idx of treatedIdx) {
      const v = xValidRows[idx][j];
      sum1 += v;
      distinct.add(v);
    }
    for (const idx of controlIdx) {
      const v = xValidRows[idx][j];
      sum0 += v;
      distinct.add(v);
    }
    if (distinct.size < 2) {
      throw new Error(`协变量“${covariateLabels[j]}”在有效样本中恒为常数，请移除零方差协变量后重试。`);
    }
    isBinaryCov[j] = distinct.size === 2;
    mu1[j] = sum1 / nTreated;
    mu0[j] = sum0 / nControl;

    let v1 = 0;
    for (const idx of treatedIdx) v1 += (xValidRows[idx][j] - mu1[j]) ** 2;
    s1Sq[j] = v1 / Math.max(nTreated - 1, 1);
    s1[j] = Math.sqrt(Math.max(s1Sq[j], 0));

    let v0 = 0;
    for (const idx of controlIdx) v0 += (xValidRows[idx][j] - mu0[j]) ** 2;
    s0Sq[j] = v0 / Math.max(nControl - 1, 1);

    pooledSd[j] = Math.sqrt(0.5 * (s1Sq[j] + s0Sq[j]));
    if (!(pooledSd[j] > 1e-10)) {
      throw new Error(`协变量“${covariateLabels[j]}”合并标准差趋近于零，无法执行标准化矩校准。`);
    }
  }

  // Construct standardized control constraint matrix C (nControl x M) matching #932 §2
  const secondMomentCols: number[] = [];
  if (momentOrder === 2) {
    for (let j = 0; j < kCount; j += 1) {
      if (!isBinaryCov[j] && s1[j] > 1e-8) {
        secondMomentCols.push(j);
      }
    }
  }
  const mConstraints = kCount + secondMomentCols.length;
  const C: number[][] = Array.from({ length: nControl }, (_, rowIdx) => {
    const origIdx = controlIdx[rowIdx];
    const row = new Array<number>(mConstraints);
    for (let j = 0; j < kCount; j += 1) {
      const scale1 = Math.max(s1[j], pooledSd[j], 1e-8);
      row[j] = (xValidRows[origIdx][j] - mu1[j]) / scale1;
    }
    for (let idx2 = 0; idx2 < secondMomentCols.length; idx2 += 1) {
      const j = secondMomentCols[idx2];
      const targetVar = Math.max(s1Sq[j], 1e-8);
      row[kCount + idx2] = ((xValidRows[origIdx][j] - mu1[j]) ** 2 - s1Sq[j]) / targetVar;
    }
    return row;
  });

  // Note: When s1[j] >= pooledSd[j] or using max(s1[j], 1e-8), wait — let's use exact max(s1[j], 1e-8) per #932 §2!
  for (let rowIdx = 0; rowIdx < nControl; rowIdx += 1) {
    const origIdx = controlIdx[rowIdx];
    for (let j = 0; j < kCount; j += 1) {
      const scale1 = s1[j] > 1e-8 ? s1[j] : Math.max(pooledSd[j], 1e-8);
      C[rowIdx][j] = (xValidRows[origIdx][j] - mu1[j]) / scale1;
    }
  }

  // Dual damped Newton-Raphson optimization with L2 ridge = 1e-10
  const dualRidge = 1e-10;
  let lambda = new Array<number>(mConstraints).fill(0);

  const evalDual = (lam: readonly number[]) => {
    const u = new Array<number>(nControl);
    let uMax = -Infinity;
    for (let i = 0; i < nControl; i += 1) {
      const ci = C[i];
      let dot = 0;
      for (let m = 0; m < mConstraints; m += 1) dot -= lam[m] * ci[m];
      u[i] = dot;
      if (dot > uMax) uMax = dot;
    }
    const expShift = new Array<number>(nControl);
    let sumExp = 0;
    for (let i = 0; i < nControl; i += 1) {
      const e = Math.exp(u[i] - uMax);
      expShift[i] = e;
      sumExp += e;
    }
    const q = expShift.map(e => e / sumExp);
    let l2Sq = 0;
    for (let m = 0; m < mConstraints; m += 1) l2Sq += lam[m] * lam[m];
    const loss = Math.log(sumExp / nControl) + uMax + 0.5 * dualRidge * l2Sq;

    const cBar = new Array<number>(mConstraints).fill(0);
    for (let i = 0; i < nControl; i += 1) {
      const qi = q[i];
      const ci = C[i];
      for (let m = 0; m < mConstraints; m += 1) cBar[m] += qi * ci[m];
    }
    const grad = cBar.map((cb, m) => -cb + dualRidge * lam[m]);
    const maxMomentAbs = cBar.reduce((mx, v) => Math.max(mx, Math.abs(v)), 0);

    return { loss, q, cBar, grad, maxMomentAbs };
  };

  let state = evalDual(lambda);
  let iterations = 0;
  let converged = state.maxMomentAbs <= tolerance;

  while (!converged && iterations < maxIter) {
    iterations += 1;
    const { q, cBar, grad } = state;

    // Hessian H = C^T (diag(q) - q q^T) C + dualRidge * I
    const hess: number[][] = Array.from({ length: mConstraints }, () =>
      new Array<number>(mConstraints).fill(0),
    );
    for (let i = 0; i < nControl; i += 1) {
      const qi = q[i];
      const ci = C[i];
      for (let a = 0; a < mConstraints; a += 1) {
        const qca = qi * ci[a];
        for (let b = a; b < mConstraints; b += 1) {
          hess[a][b] += qca * ci[b];
        }
      }
    }
    for (let a = 0; a < mConstraints; a += 1) {
      for (let b = a; b < mConstraints; b += 1) {
        hess[a][b] -= cBar[a] * cBar[b];
      }
      hess[a][a] += dualRidge;
      for (let b = 0; b < a; b += 1) {
        hess[a][b] = hess[b][a];
      }
    }

    let dir = solveLinearSystem(hess, grad.map(g => -g));
    if (!dir) {
      const hessFallback = hess.map((row, r) =>
        row.map((v, c) => (r === c ? v + 1e-6 : v)),
      );
      dir = solveLinearSystem(hessFallback, grad.map(g => -g)) ?? grad.map(g => -g);
    }

    // Clamp max coordinate step to 15 per Newton step to prevent exp overflow
    const maxDirAbs = dir.reduce((mx, v) => Math.max(mx, Math.abs(v)), 0);
    if (maxDirAbs > 15) {
      const scale = 15 / maxDirAbs;
      dir = dir.map(d => d * scale);
    }

    let gDotD = 0;
    for (let m = 0; m < mConstraints; m += 1) gDotD += grad[m] * dir[m];
    if (gDotD >= 0) {
      dir = grad.map(g => -g);
      gDotD = -grad.reduce((s, g) => s + g * g, 0);
    }

    let stepSize = 1.0;
    let accepted = false;
    for (let ls = 0; ls < 26; ls += 1) {
      const candLam = lambda.map((l, m) => l + stepSize * dir[m]);
      const candState = evalDual(candLam);
      if (Number.isFinite(candState.loss) && candState.loss <= state.loss + 1e-4 * stepSize * gDotD) {
        lambda = candLam;
        state = candState;
        accepted = true;
        break;
      }
      stepSize *= 0.5;
    }
    if (!accepted) break;
    if (state.maxMomentAbs <= tolerance) {
      converged = true;
      break;
    }
  }

  // Raw normalized control weights w_i = n_0 * q_i (mean = 1.0, sum = n_0)
  const rawControlWeights = state.q.map(qi => nControl * qi);
  const rawMaxWeight = rawControlWeights.reduce((mx, v) => Math.max(mx, v), 0);

  const projected = projectBoundedSumWeights(rawControlWeights, nControl, maxWeightRatioCap);
  const controlWeightsNormalized = projected.weights;
  const controlProbWeights = controlWeightsNormalized.map(w => w / nControl);

  // Benchmark Logit-IPW ATT weights for Love plot comparison (#22)
  const ipwProbWeights = fitLogisticPropensityIpwControlWeights(tValid, xValidRows);

  // Covariate balance table across Unweighted, Logit-IPW, and EBAL
  const secondMomentSet = new Set<number>(secondMomentCols);
  const covariateBalance: EntropyCovariateBalanceRow[] = [];
  let maxAbsSmdBefore = 0;
  let maxAbsSmdIpw = 0;
  let maxAbsSmdAfter = 0;

  for (let j = 0; j < kCount; j += 1) {
    let meanIpw = 0;
    let meanEbal = 0;
    for (let r = 0; r < nControl; r += 1) {
      const xij = xValidRows[controlIdx[r]][j];
      meanIpw += ipwProbWeights[r] * xij;
      meanEbal += controlProbWeights[r] * xij;
    }
    let varEbal = 0;
    for (let r = 0; r < nControl; r += 1) {
      const xij = xValidRows[controlIdx[r]][j];
      varEbal += controlProbWeights[r] * (xij - meanEbal) ** 2;
    }
    // Bessel-style effective adjustment on EBAL variance when comparing with sample s1Sq
    const sumQ2 = controlProbWeights.reduce((s, q) => s + q * q, 0);
    const varEbalUnbiased = sumQ2 < 0.999999 ? varEbal / (1 - sumQ2) : varEbal;

    const smdUnweighted = (mu1[j] - mu0[j]) / pooledSd[j];
    const smdIpw = (mu1[j] - meanIpw) / pooledSd[j];
    const smdEbal = (mu1[j] - meanEbal) / pooledSd[j];

    const absBefore = Math.abs(smdUnweighted);
    const absIpw = Math.abs(smdIpw);
    const absAfter = Math.abs(smdEbal);
    if (absBefore > maxAbsSmdBefore) maxAbsSmdBefore = absBefore;
    if (absIpw > maxAbsSmdIpw) maxAbsSmdIpw = absIpw;
    if (absAfter > maxAbsSmdAfter) maxAbsSmdAfter = absAfter;

    const vrBefore = s1Sq[j] / Math.max(s0Sq[j], 1e-12);
    const vrAfter = s1Sq[j] / Math.max(varEbalUnbiased, 1e-12);

    covariateBalance.push({
      index: j,
      name: covariateLabels[j],
      isBinary: isBinaryCov[j],
      secondMomentConstrained: secondMomentSet.has(j),
      meanTreated: mu1[j],
      meanControlUnweighted: mu0[j],
      meanControlIpw: meanIpw,
      meanControlEbal: meanEbal,
      varTreated: s1Sq[j],
      varControlUnweighted: s0Sq[j],
      varControlEbal: varEbalUnbiased,
      varianceRatioUnweighted: vrBefore,
      varianceRatioEbal: vrAfter,
      pooledSd: pooledSd[j],
      smdUnweighted,
      smdIpw,
      smdEbal,
      absSmdUnweighted: absBefore,
      absSmdIpw: absIpw,
      absSmdEbal: absAfter,
      balancedUnder001: absAfter < EBAL_SMD_CONVERGENCE_THRESHOLD,
    });
  }

  // Kish effective sample size & weight distribution summary
  const sumProbSq = controlProbWeights.reduce((s, q) => s + q * q, 0);
  const nEffControl = 1 / Math.max(sumProbSq, 1e-12);
  const deffWeight = nControl / nEffControl;
  const retentionRatioControl = nEffControl / nControl;
  const nEffTotal = nTreated + nEffControl;

  let klDivergence = 0;
  for (let r = 0; r < nControl; r += 1) {
    const wNorm = controlWeightsNormalized[r];
    if (wNorm > 1e-15) {
      klDivergence += (wNorm / nControl) * Math.log(wNorm);
    }
  }
  klDivergence = Math.max(0, klDivergence);

  const sortedWeights = [...controlWeightsNormalized].sort((a, b) => a - b);
  const maxWeight = sortedWeights[sortedWeights.length - 1] ?? 1;
  const weightSummary: EntropyWeightSummary = {
    minWeight: sortedWeights[0] ?? 1,
    q25Weight: linearQuantileSorted(sortedWeights, 0.25),
    medianWeight: linearQuantileSorted(sortedWeights, 0.5),
    meanWeight: 1.0,
    q75Weight: linearQuantileSorted(sortedWeights, 0.75),
    p95Weight: linearQuantileSorted(sortedWeights, 0.95),
    maxWeight,
    rawMaxWeight,
    maxWeightRatioCap,
    weightsTrimmed: projected.trimmed,
    cappedUnitCount: projected.cappedCount,
    klDivergence,
  };

  // Doubly-balanced ATT_EBAL & influence-function robust standard error (#932 §2)
  const yTreated = treatedIdx.map(idx => yValid[idx]);
  const yControl = controlIdx.map(idx => yValid[idx]);

  const meanTreatedOutcome = yTreated.reduce((s, v) => s + v, 0) / nTreated;
  const meanControlUnweightedOutcome = yControl.reduce((s, v) => s + v, 0) / nControl;
  const meanControlIpwOutcome = yControl.reduce((s, v, r) => s + ipwProbWeights[r] * v, 0);
  const meanControlEbalPure = yControl.reduce((s, v, r) => s + controlProbWeights[r] * v, 0);

  const naiveDiff = meanTreatedOutcome - meanControlUnweightedOutcome;
  const attIpw = meanTreatedOutcome - meanControlIpwOutcome;
  const attEbalPure = meanTreatedOutcome - meanControlEbalPure;

  // Weighted outcome regression on control group against [1, c_{i, 1..K}] with slope ridge = 1e-8
  const z0Rows = Array.from({ length: nControl }, (_, r) => [
    1,
    ...C[r].slice(0, kCount),
  ]);
  const beta0 = solveOlsWithSlopeRidge(z0Rows, yControl, controlProbWeights, 1e-8);
  const mu0HatDr = beta0 ? beta0[0] : meanControlEbalPure;
  const attEbal = meanTreatedOutcome - mu0HatDr;

  const sY1Sq =
    yTreated.reduce((s, v) => s + (v - meanTreatedOutcome) ** 2, 0) / Math.max(nTreated - 1, 1);
  let sumWeightedControlResidSq = 0;
  for (let r = 0; r < nControl; r += 1) {
    let g0 = mu0HatDr;
    if (beta0) {
      g0 = 0;
      for (let a = 0; a <= kCount; a += 1) g0 += z0Rows[r][a] * beta0[a];
    }
    const resid = yControl[r] - g0;
    const qi = controlProbWeights[r];
    sumWeightedControlResidSq += qi * qi * resid * resid;
  }

  const varAtt =
    sY1Sq / nTreated + (nControl / Math.max(nControl - kCount - 1, 1)) * sumWeightedControlResidSq;
  const seRobust = Math.sqrt(Math.max(varAtt, 0));
  const df = Math.max(Math.round(nTreated + nEffControl - kCount - 2), 1);
  const tStat =
    seRobust > 1e-12 ? attEbal / seRobust : Math.abs(attEbal) <= 1e-12 ? 0 : Math.sign(attEbal) * 1e6;
  const pValue = seRobust > 1e-12 ? tTwoSided(tStat, df) : Math.abs(attEbal) <= 1e-12 ? 1 : 0;
  const tCrit = tCritical(alpha, df);
  const ciLower = attEbal - tCrit * seRobust;
  const ciUpper = attEbal + tCrit * seRobust;

  const balancePassed001 = maxAbsSmdAfter < EBAL_SMD_CONVERGENCE_THRESHOLD;
  const balancePassed010 = maxAbsSmdAfter < EBAL_LOVE_REDLINE_THRESHOLD;

  const warningCodes: EntropyBalancingWarningCode[] = [];
  const warningMessages: string[] = [];

  if (rawMaxWeight > EBAL_DEFAULT_MAX_WEIGHT_RATIO || maxWeight > EBAL_DEFAULT_MAX_WEIGHT_RATIO) {
    warningCodes.push(EBAL_EXTREME_WEIGHT_WARNING);
    warningMessages.push(
      projected.trimmed
        ? `原始对偶熵平衡控制组最大权重达均值的 ${formatNum(rawMaxWeight, 2)} 倍，已触发 <= ${formatNum(maxWeightRatioCap, 1)} 倍上界保护投影（截断 ${projected.cappedCount} 例，截断后峰值 ${formatNum(maxWeight, 2)} 倍）以抑制个别极端样本绑架方差。`
        : `熵平衡控制组最大归一化权重达均值的 ${formatNum(maxWeight, 2)} 倍（超过 10 倍常规警戒线），提示处理组与控制组共同支撑域偏窄，不宜夸大总体外推代表性。`,
    );
  }
  if (deffWeight > EBAL_DEFF_COLLAPSE_THRESHOLD) {
    warningCodes.push(EBAL_SAMPLE_COLLAPSE_WARNING);
    warningMessages.push(
      `加权设计效应 Kish Deff_w = ${formatNum(deffWeight, 2)} > 2.00，控制组有效样本量由 n_0 = ${nControl} 折减至 n_eff = ${formatNum(nEffControl, 1)}（保持率 ${(retentionRatioControl * 100).toFixed(1)}% < 50%），推断精度受权重集中折损，解读时须如实披露有效样本折减边界。`,
    );
  }
  if (!balancePassed001) {
    warningCodes.push(EBAL_RESIDUAL_IMBALANCE_WARNING);
    warningMessages.push(
      `权重上界约束下控制组协变量最大残余标准化偏差 max |SMD| = ${formatNum(maxAbsSmdAfter, 4)}（高于 0.01 严格精确靶标，${balancePassed010 ? '但仍低于 0.10 国际通行平衡红线' : '且超出 0.10 平衡红线'}），已同步启用双重平衡结果回归修正残余线性偏差。`,
    );
  }

  const momentDesc = momentOrder === 2 ? '一阶均值与连续协变量二阶方差' : '一阶均值';
  const weightCaution =
    deffWeight > EBAL_DEFF_COLLAPSE_THRESHOLD || rawMaxWeight > EBAL_DEFAULT_MAX_WEIGHT_RATIO
      ? `同时如实披露控制组权重峰值倍数为 ${formatNum(maxWeight, 2)}、Kish Deff_w = ${formatNum(deffWeight, 2)}、控制组有效样本 n_eff = ${formatNum(nEffControl, 1)}（保持率 ${(retentionRatioControl * 100).toFixed(1)}%），对共同支撑域边缘样本保持审慎边界解读。`
      : `控制组归一化权重峰值倍数为 ${formatNum(maxWeight, 2)}（<= ${formatNum(maxWeightRatioCap, 1)} 倍保护阈值），Kish 设计效应 Deff_w = ${formatNum(deffWeight, 2)}，控制组有效样本量 n_eff = ${formatNum(nEffControl, 1)}（保持率 ${(retentionRatioControl * 100).toFixed(1)}%），权重分布集中度温和可控。`;

  const interpretation = `针对“${treatmentLabel}”（处理组 n_1 = ${nTreated}，控制组 n_0 = ${nControl}）实施 Hainmueller 熵平衡${momentDesc}精确矩校准：全部 ${kCount} 项协变量的最大绝对标准化偏差由未加权的 max |SMD| = ${formatNum(maxAbsSmdBefore, 3)}（倾向得分 Logit-IPW 为 ${formatNum(maxAbsSmdIpw, 3)}）收敛至熵平衡后的 ${formatNum(maxAbsSmdAfter, 4)}；在双重平衡与影响函数稳健标准误下，“${outcomeLabel}”的条件净关联效应 τ̂_EBAL = ${formatNum(attEbal, 3)}（SE = ${formatNum(seRobust, 3)}，Student's t = ${formatNum(tStat, 2)}，${formatEmpiricalP(pValue, true)}，95% CI 为 (${formatNum(ciLower, 3)}, ${formatNum(ciUpper, 3)})）。${weightCaution}`;

  const caption = sanitizeAcademicLabel(
    input.caption,
    `基于熵平衡精确矩加权（EBAL）的“${treatmentLabel}”协变量平衡诊断与“${outcomeLabel}”净关联估计`,
  );
  const headers = [
    '协变量与效应诊断项',
    '处理组均值',
    '控制组未加权',
    '控制组 EBAL',
    '未加权 SMD',
    'Logit-IPW SMD',
    'EBAL SMD',
    '平衡与权重核验',
  ];
  const rows: string[][] = covariateBalance.map(c => [
    c.name,
    formatNum(c.meanTreated, 3),
    formatNum(c.meanControlUnweighted, 3),
    formatNum(c.meanControlEbal, 3),
    formatNum(c.smdUnweighted, 3),
    formatNum(c.smdIpw, 3),
    formatNum(c.smdEbal, 4),
    c.balancedUnder001
      ? `精确平衡 (VR=${formatNum(c.varianceRatioEbal, 2)})`
      : c.absSmdEbal < EBAL_LOVE_REDLINE_THRESHOLD
        ? `达标 (<0.10, VR=${formatNum(c.varianceRatioEbal, 2)})`
        : '存在残余偏差',
  ]);
  rows.push([
    `${outcomeLabel} 净关联效应 τ̂_EBAL`,
    formatNum(meanTreatedOutcome, 3),
    formatNum(meanControlUnweightedOutcome, 3),
    formatNum(mu0HatDr, 3),
    `朴素差 ${formatNum(naiveDiff, 3)}`,
    `IPW ${formatNum(attIpw, 3)}`,
    `${formatNum(attEbal, 3)} (SE=${formatNum(seRobust, 3)})`,
    `t = ${formatNum(tStat, 2)}, ${formatEmpiricalP(pValue, true)}`,
  ]);
  rows.push([
    'Kish 有效样本与权重集中度',
    `n_1 = ${nTreated}`,
    `n_0 = ${nControl}`,
    `n_eff = ${formatNum(nEffControl, 1)}`,
    `Deff_w = ${formatNum(deffWeight, 2)}`,
    `保持率 ${(retentionRatioControl * 100).toFixed(1)}%`,
    `峰值 ${formatNum(maxWeight, 2)}×`,
    deffWeight <= EBAL_DEFF_COLLAPSE_THRESHOLD && maxWeight <= EBAL_DEFAULT_MAX_WEIGHT_RATIO
      ? '权重温和无坍缩'
      : '已披露集中度折减',
  ]);
  const note = `注：有效完整案例 N = ${nValid}（处理组 n_1 = ${nTreated}，控制组 n_0 = ${nControl}）；对偶牛顿优化迭代 ${iterations} 步（相对熵 D_KL = ${formatNum(weightSummary.klDivergence, 4)}，权重上界保护 <= ${formatNum(maxWeightRatioCap, 1)} 倍均值），95% 置信区间为 (${formatNum(ciLower, 3)}, ${formatNum(ciUpper, 3)})。`;

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(
      caption,
      headers,
      rows,
      note,
      input.label ?? 'tab:entropy-balancing',
    ),
    warnings: warningMessages,
    nTotal,
    nValid,
    excludedMissingCount: nTotal - nValid,
    nTreated,
    nControl,
    covariateCount: kCount,
    constraintCount: mConstraints,
    momentOrder,
    converged,
    iterations,
    maxMomentGradient: state.maxMomentAbs,
    alpha,
    meanTreatedOutcome,
    meanControlUnweightedOutcome,
    meanControlIpwOutcome,
    meanControlEbalOutcome: mu0HatDr,
    naiveDiff,
    attIpw,
    attEbalPure,
    attEbal,
    seRobust,
    tStat,
    df,
    pValue,
    ciLower,
    ciUpper,
    maxAbsSmdBefore,
    maxAbsSmdIpw,
    maxAbsSmdAfter,
    balancePassed001,
    balancePassed010,
    deffWeight,
    nEffControl,
    nEffTotal,
    retentionRatioControl,
    maxWeight,
    rawMaxWeight,
    maxWeightRatioCap,
    weightsTrimmed: projected.trimmed,
    weightSummary,
    controlWeightsNormalized,
    controlProbWeights,
    dualMultipliers: lambda,
    covariateBalance,
    treatmentLabel,
    outcomeLabel,
    covariateLabels,
    warningCodes,
    warningMessages,
    interpretation,
    nonCausalInterpretation: interpretation,
  };
}

/**
 * 构建熵平衡精确矩加权（EBAL）协变量三态平衡对比与净关联效应标准三线表。
 */
export function buildEntropyBalancingBooktabs(input: EntropyBalancingInput): EntropyBalancingResult {
  return computeEntropyBalancingAtt(input);
}

interface SurveyTableLike {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly columnLabels?: Readonly<Record<string, string>>;
}

function parseSurveyCellNumeric(raw: string | undefined, missingSet: ReadonlySet<string>): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || missingSet.has(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * 面向 AdvancedMethods.tsx 按需懒挂载 `[data-testid="ebal-rdd-quasi-strip"]` 的零抛错速览入口。
 * 同时兼容 `(rows, headers, options)` 与 `(table, options)` 两种调用签名。
 */
export function computeQuickQuasiStripFromSurveyRows(
  rowsOrTable: readonly (readonly string[])[] | SurveyTableLike,
  headersOrOptions?: readonly string[] | QuickQuasiStripOptions,
  maybeOptions?: QuickQuasiStripOptions,
): QuickQuasiStripSummary | null {
  let rows: readonly (readonly string[])[];
  let headers: readonly string[];
  let options: QuickQuasiStripOptions | undefined;

  if (
    rowsOrTable &&
    typeof rowsOrTable === 'object' &&
    !Array.isArray(rowsOrTable) &&
    'rows' in rowsOrTable &&
    'headers' in rowsOrTable
  ) {
    rows = rowsOrTable.rows;
    headers = rowsOrTable.headers;
    const opt = (!Array.isArray(headersOrOptions) ? headersOrOptions : undefined) as
      | QuickQuasiStripOptions
      | undefined;
    options = {
      ...opt,
      columnLabels: opt?.columnLabels ?? rowsOrTable.columnLabels,
    };
  } else if (Array.isArray(rowsOrTable) && Array.isArray(headersOrOptions)) {
    rows = rowsOrTable as readonly (readonly string[])[];
    headers = headersOrOptions as readonly string[];
    options = maybeOptions;
  } else {
    return null;
  }

  if (rows.length < 24 || headers.length < 2) return null;

  const missingSet = new Set<string>((options?.missingCodes ?? []).map(c => String(c).trim()));
  const colCount = headers.length;
  const labelOf = (idx: number): string => {
    const h = headers[idx] ?? `列${idx + 1}`;
    return sanitizeAcademicLabel(options?.columnLabels?.[h] ?? h, `变量${idx + 1}`);
  };

  const parsedCols: (number | null)[][] = Array.from({ length: colCount }, () =>
    new Array<number | null>(rows.length).fill(null),
  );
  const validCounts = new Array<number>(colCount).fill(0);
  const distinctSets = Array.from({ length: colCount }, () => new Set<number>());

  for (let r = 0; r < rows.length; r += 1) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < colCount; c += 1) {
      const val = parseSurveyCellNumeric(row[c], missingSet);
      parsedCols[c][r] = val;
      if (val !== null) {
        validCounts[c] += 1;
        distinctSets[c].add(val);
      }
    }
  }

  const usableCols: number[] = [];
  for (let c = 0; c < colCount; c += 1) {
    const h = `${headers[c] ?? ''} ${options?.columnLabels?.[headers[c] ?? ''] ?? ''}`.trim();
    if (ID_OR_META_HEADER_RE.test(headers[c]?.trim() ?? '') || ID_OR_META_HEADER_RE.test(h)) continue;
    if (validCounts[c] >= 20 && distinctSets[c].size >= 2) {
      usableCols.push(c);
    }
  }
  if (usableCols.length < 2) return null;

  const multiCols = usableCols.filter(c => distinctSets[c].size >= 4);
  const outcomeCol =
    options?.outcomeCol !== undefined && usableCols.includes(options.outcomeCol)
      ? options.outcomeCol
      : (multiCols[multiCols.length - 1] ?? usableCols[usableCols.length - 1]);

  // Running column for Sharp RDD: prefer column with highest distinct count != outcomeCol
  const runningCandidates = usableCols
    .filter(c => c !== outcomeCol && distinctSets[c].size >= 4)
    .sort((a, b) => distinctSets[b].size - distinctSets[a].size);
  const runningCol =
    options?.runningCol !== undefined &&
    options.runningCol !== outcomeCol &&
    usableCols.includes(options.runningCol)
      ? options.runningCol
      : (runningCandidates[0] ?? usableCols.find(c => c !== outcomeCol) ?? -1);

  if (runningCol < 0) return null;

  // Treatment column for EBAL: prefer existing binary {0,1} or 2-level numeric column, else median-split runningCol
  const binaryCols = usableCols.filter(c => c !== outcomeCol && distinctSets[c].size === 2);
  const treatmentCol =
    options?.treatmentCol !== undefined &&
    options.treatmentCol !== outcomeCol &&
    usableCols.includes(options.treatmentCol)
      ? options.treatmentCol
      : (binaryCols[0] ?? runningCol);

  const covariateCols = (
    options?.covariateCols
      ? options.covariateCols.filter(
          c => c !== outcomeCol && c !== treatmentCol && usableCols.includes(c),
        )
      : usableCols.filter(c => c !== outcomeCol && c !== treatmentCol)
  ).slice(0, 4);

  let rdd: SharpRddResult | null = null;
  try {
    rdd = computeSharpRddLocalLinear({
      running: parsedCols[runningCol],
      outcome: parsedCols[outcomeCol],
      cutoff: options?.cutoff,
      runningLabel: labelOf(runningCol),
      outcomeLabel: labelOf(outcomeCol),
    });
  } catch {
    rdd = null;
  }

  let ebal: EntropyBalancingResult | null = null;
  if (covariateCols.length >= 1) {
    try {
      const rawTreatCol = parsedCols[treatmentCol];
      const finiteT = rawTreatCol.filter((v): v is number => v !== null);
      const uniqT = [...new Set(finiteT)].sort((a, b) => a - b);
      let binarizedT: (number | null)[];
      let treatLabel = labelOf(treatmentCol);

      if (uniqT.length === 2 && uniqT[0] === 0 && uniqT[1] === 1) {
        binarizedT = rawTreatCol;
      } else if (uniqT.length === 2) {
        binarizedT = rawTreatCol.map(v => (v === null ? null : v === uniqT[1] ? 1 : 0));
      } else {
        const sortedT = [...finiteT].sort((a, b) => a - b);
        const med = linearQuantileSorted(sortedT, 0.5);
        binarizedT = rawTreatCol.map(v => (v === null ? null : v >= med ? 1 : 0));
        treatLabel = `${labelOf(treatmentCol)}高分组`;
      }

      ebal = computeEntropyBalancingAtt({
        treatment: binarizedT,
        outcome: parsedCols[outcomeCol],
        covariates: covariateCols.map(c => parsedCols[c]),
        momentOrder: options?.momentOrder ?? 1,
        treatmentLabel: treatLabel,
        outcomeLabel: labelOf(outcomeCol),
        covariateLabels: covariateCols.map(c => labelOf(c)),
      });
    } catch {
      ebal = null;
    }
  }

  if (!rdd && !ebal) return null;

  const ebalBadgeText = ebal
    ? `熵平衡 max |SMD|：${formatNum(ebal.maxAbsSmdBefore, 3)} → ${formatNum(ebal.maxAbsSmdAfter, 4)}（Kish n_eff = ${formatNum(ebal.nEffControl, 1)}，τ̂_EBAL = ${formatNum(ebal.attEbal, 3)}）`
    : '熵平衡待补充至少 1 列协变量';

  const rddBadgeText = rdd
    ? `断点回归 h_IK = ${formatNum(rdd.hIk, 3)}：τ̂_RDD = ${formatNum(rdd.tauRdd, 3)}（0.5h–2.0h 同向 ${rdd.consistentDirectionCount}/${rdd.bandwidthGrid.length}，密度 ${formatEmpiricalP(rdd.pDensity, true)}）`
    : '断点回归待补充连续高离散度驱动列';

  const overallPassed =
    (ebal ? ebal.balancePassed010 && ebal.deffWeight <= EBAL_DEFF_COLLAPSE_THRESHOLD : true) &&
    (rdd ? rdd.quasiExperimentValid : true);

  const summaryText = `${ebalBadgeText}；${rddBadgeText}。`;

  return {
    nValidRdd: rdd?.nValid ?? 0,
    nValidEbal: ebal?.nValid ?? 0,
    runningCol,
    outcomeCol,
    treatmentCol,
    covariateCols,
    runningLabel: labelOf(runningCol),
    outcomeLabel: labelOf(outcomeCol),
    treatmentLabel: ebal?.treatmentLabel ?? labelOf(treatmentCol),
    rdd,
    ebal,
    rddBooktabsMarkdown: rdd?.markdown ?? null,
    ebalBooktabsMarkdown: ebal?.markdown ?? null,
    rddBadgeText,
    ebalBadgeText,
    summaryText,
    overallPassed,
  };
}

export const computeQuickEbalAndRddFromSurveyRows = computeQuickQuasiStripFromSurveyRows;
export const computeQuickRddAndEbalFromSurveyRows = computeQuickQuasiStripFromSurveyRows;
export const computeQuickQuasiFromSurveyRows = computeQuickQuasiStripFromSurveyRows;
