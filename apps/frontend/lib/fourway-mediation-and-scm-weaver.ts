/**
 * VanderWeele (2014) 四向中介—交互效应分解（CDE + INT_ref + INT_med + PIE = Total Effect）
 * 与 Abadie–Diamond–Hainmueller 合成控制法凸单纯形权重匹配及空间安慰剂置换核验（SCM）编织引擎
 * （Grand-Finals Four-Way Mediation-Interaction Decomposition & Synthetic Control Placebo Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性算法实现第 21、22 大高阶方法：
 * 1. computeVanderWeeleFourWayDecomposition（VanderWeele 2014, Epidemiology）：
 *    突破传统 Baron–Kenny / 简单乘积法忽略自变量×中介变量交互项的局限，联立拟合中介方程
 *    M = β_0 + β_1 X + β_C^T C̃ + ε_M 与含交互结果方程 Y = θ_0 + θ_1 X + θ_2 M + θ_3 X M + θ_C^T C̃ + ε_Y，
 *    在给定参考点 (x_0, x_1, m*) 下将总效应精确分解为受控直接效应 CDE、参考交互效应 INT_ref、
 *    中介交互效应 INT_med 与纯间接效应 PIE（四项代数和严格恒等于总效应 TE），配套多元 Delta 法渐近标准误、
 *    中介分位条件直接效应斜率序列，以及正负遮掩抵消自动识别保护（严禁报告超 100% 或负值伪占比）；
 * 2. computeSyntheticControlPlacebo（Abadie, Diamond & Hainmueller 2010, JASA）：
 *    针对区域/门店/街区试点多期追踪面板，通过带自适应重启的加速投影梯度法（FISTA + Duchi 精确单纯形投影）
 *    在单位凸单纯形 {w >= 0, 1^T w = 1} 上严格求解唯一最优合成权重，严禁负权重凸包外推，
 *    输出试点单元反事实轨迹、干预前后均方根预测误差比 R_RMSPE、凸包覆盖诊断及全捐赠池空间安慰剂精确排位概率 p_placebo。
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

export const FOURWAY_DEFAULT_ALPHA = 0.05;
export const FOURWAY_INTERACTION_WARNING = 'FOURWAY_XM_INTERACTION_SIGNIFICANT' as const;
export const FOURWAY_SUPPRESSION_WARNING = 'FOURWAY_SUPPRESSOR_OPPOSITE_SIGN' as const;
export const FOURWAY_WEAK_TOTAL_WARNING = 'FOURWAY_TOTAL_EFFECT_NEAR_ZERO' as const;

export const SCM_DEFAULT_PLACEBO_ALPHA = 0.1;
export const SCM_SIMPLEX_RIDGE = 1e-10;
export const SCM_RMSPE_FLOOR = 1e-6;
export const SCM_PRE_NRMSE_THRESHOLD = 0.35;
export const SCM_ACTIVE_WEIGHT_THRESHOLD = 0.01;

export const SCM_CONVEX_HULL_WARNING = 'SCM_OUTSIDE_CONVEX_HULL' as const;
export const SCM_POOR_PRE_FIT_WARNING = 'SCM_POOR_PRE_TREATMENT_FIT' as const;
export const SCM_PLACEBO_INSIGNIFICANT_WARNING = 'SCM_PLACEBO_RANK_NOT_SIGNIFICANT' as const;

export type FourWaySeMode = 'hc1' | 'ols';

export type FourWayWarningCode =
  | typeof FOURWAY_INTERACTION_WARNING
  | typeof FOURWAY_SUPPRESSION_WARNING
  | typeof FOURWAY_WEAK_TOTAL_WARNING;

export type ScmWarningCode =
  | typeof SCM_CONVEX_HULL_WARNING
  | typeof SCM_POOR_PRE_FIT_WARNING
  | typeof SCM_PLACEBO_INSIGNIFICANT_WARNING;

export type FourWayComponentCode =
  | 'CDE'
  | 'INT_ref'
  | 'INT_med'
  | 'PIE'
  | 'PNDE'
  | 'TNIE'
  | 'PAInt_sum'
  | 'TE';

export interface FourWayMediationInput {
  readonly predictor: readonly (number | null | undefined)[];
  readonly mediator: readonly (number | null | undefined)[];
  readonly outcome: readonly (number | null | undefined)[];
  readonly covariates?: readonly (readonly (number | null | undefined)[])[];
  readonly x0?: number;
  readonly x1?: number;
  readonly mStar?: number;
  readonly seMode?: FourWaySeMode;
  readonly alpha?: number;
  readonly predictorLabel?: string;
  readonly mediatorLabel?: string;
  readonly outcomeLabel?: string;
  readonly covariateLabels?: readonly string[];
  readonly caption?: string;
  readonly label?: string;
}

export interface FourWayComponentEstimate {
  readonly code: FourWayComponentCode;
  readonly label: string;
  readonly estimate: number;
  readonly seDelta: number;
  readonly tStat: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
  readonly propOfTotal: number | null;
  readonly rawPropOfTotal: number;
  readonly absMagnitudeShare: number;
  readonly significant: boolean;
}

export interface ConditionalDirectSlopePoint {
  readonly label: string;
  readonly quantile: number | null;
  readonly mValue: number;
  readonly cdeEstimate: number;
  readonly seDelta: number;
  readonly tStat: number;
  readonly pValue: number;
  readonly ciLower: number;
  readonly ciUpper: number;
}

export interface FourWayMediationResult extends EmpiricalBooktabsExhibit {
  readonly nTotal: number;
  readonly nValid: number;
  readonly excludedMissingCount: number;
  readonly covariateCount: number;
  readonly seMode: FourWaySeMode;
  readonly alpha: number;
  readonly dfMediator: number;
  readonly dfOutcome: number;
  readonly isBinaryPredictor: boolean;
  readonly x0: number;
  readonly x1: number;
  readonly deltaX: number;
  readonly mStar: number;
  readonly meanX: number;
  readonly sdX: number;
  readonly meanM: number;
  readonly sdM: number;
  readonly meanY: number;
  readonly sdY: number;
  readonly beta0: number;
  readonly beta1: number;
  readonly seBeta1: number;
  readonly tBeta1: number;
  readonly pBeta1: number;
  readonly r2Mediator: number;
  readonly theta0: number;
  readonly theta1: number;
  readonly theta2: number;
  readonly theta3: number;
  readonly seTheta1: number;
  readonly seTheta2: number;
  readonly seTheta3: number;
  readonly tTheta3: number;
  readonly pTheta3: number;
  readonly r2Outcome: number;
  readonly interactionSignificant: boolean;
  readonly cde: FourWayComponentEstimate;
  readonly intRef: FourWayComponentEstimate;
  readonly intMed: FourWayComponentEstimate;
  readonly pie: FourWayComponentEstimate;
  readonly pnde: FourWayComponentEstimate;
  readonly tnie: FourWayComponentEstimate;
  readonly totalInteraction: FourWayComponentEstimate;
  readonly totalEffect: FourWayComponentEstimate;
  readonly components: readonly [
    FourWayComponentEstimate,
    FourWayComponentEstimate,
    FourWayComponentEstimate,
    FourWayComponentEstimate,
  ];
  readonly additivityResidual: number;
  readonly suppressionDetected: boolean;
  readonly proportionReportable: boolean;
  readonly pai: number | null;
  readonly paInt: number | null;
  readonly overallEliminatedShare: number | null;
  readonly rawPai: number;
  readonly rawPaInt: number;
  readonly conditionalDirectSlopes: readonly ConditionalDirectSlopePoint[];
  readonly conditionalCdeCurve: readonly ConditionalDirectSlopePoint[];
  readonly predictorLabel: string;
  readonly mediatorLabel: string;
  readonly outcomeLabel: string;
  readonly covariateLabels: readonly string[];
  warningCodes: FourWayWarningCode[];
  readonly warningMessages: readonly string[];
  readonly interpretation: string;
  readonly nonCausalInterpretation: string;
}

export interface SyntheticControlInput {
  readonly treatedSeries: readonly number[];
  readonly donorMatrix: readonly (readonly number[])[];
  readonly prePeriodCount: number;
  readonly periodLabels?: readonly (string | number)[];
  readonly treatedUnitLabel?: string;
  readonly donorUnitLabels?: readonly string[];
  readonly outcomeLabel?: string;
  readonly alpha?: number;
  readonly simplexRidge?: number;
  readonly caption?: string;
  readonly label?: string;
}

export interface ScmDonorWeightRow {
  readonly donorIndex: number;
  readonly donorLabel: string;
  readonly weight: number;
  readonly preMean: number;
  readonly postMean: number;
  readonly active: boolean;
}

export interface ScmTrajectoryPoint {
  readonly periodIndex: number;
  readonly periodLabel: string;
  readonly isPostPeriod: boolean;
  readonly treatedOutcome: number;
  readonly syntheticOutcome: number;
  readonly gap: number;
  readonly donorMin: number;
  readonly donorMax: number;
}

export interface ScmPlaceboUnitResult {
  readonly unitId: string;
  readonly unitLabel: string;
  readonly isTreated: boolean;
  readonly donorIndex: number | null;
  readonly attGap: number;
  readonly rmspePre: number;
  readonly rmspePost: number;
  readonly rmspeRatio: number;
  readonly gapSeries: readonly number[];
}

export interface SyntheticControlResult extends EmpiricalBooktabsExhibit {
  readonly totalPeriods: number;
  readonly prePeriodCount: number;
  readonly postPeriodCount: number;
  readonly donorCount: number;
  readonly alpha: number;
  readonly simplexRidge: number;
  readonly solverIterations: number;
  readonly solverConverged: boolean;
  readonly donorWeights: readonly number[];
  readonly donorWeightRows: readonly ScmDonorWeightRow[];
  readonly activeDonorCount: number;
  readonly effectiveDonorCount: number;
  readonly maxDonorWeight: number;
  readonly treatedPreMean: number;
  readonly syntheticPreMean: number;
  readonly treatedPostMean: number;
  readonly syntheticPostMean: number;
  readonly attScm: number;
  readonly rmspePre: number;
  readonly rmspePost: number;
  readonly rmspeRatio: number;
  readonly preNrmse: number;
  readonly prePeriodsOutsideRangeCount: number;
  readonly outsideConvexHull: boolean;
  readonly preFitPoor: boolean;
  readonly syntheticSeries: readonly number[];
  readonly gapSeries: readonly number[];
  readonly trajectoryRows: readonly ScmTrajectoryPoint[];
  readonly trajectory: readonly ScmTrajectoryPoint[];
  readonly placeboUnits: readonly ScmPlaceboUnitResult[];
  readonly placeboRank: number;
  readonly pPlacebo: number;
  readonly placeboSignificant: boolean;
  readonly quasiExperimentValid: boolean;
  readonly treatedUnitLabel: string;
  readonly outcomeLabel: string;
  readonly periodLabels: readonly string[];
  warningCodes: ScmWarningCode[];
  readonly warningMessages: readonly string[];
  readonly interpretation: string;
  readonly nonCausalInterpretation: string;
}

export interface ExtractedBalancedPanel {
  readonly unitLabels: readonly string[];
  readonly periodValues: readonly number[];
  readonly periodLabels: readonly string[];
  readonly treatedUnitIndex: number;
  readonly treatedUnitLabel: string;
  readonly prePeriodCount: number;
  readonly treatedSeries: readonly number[];
  readonly donorMatrix: readonly (readonly number[])[];
  readonly donorUnitLabels: readonly string[];
  readonly nValidRows: number;
  readonly totalRows: number;
  readonly missingRows: number;
  readonly invalidRows: number;
}

export interface QuickFourWaySurveyOptions {
  readonly missingCodes?: readonly string[];
  readonly columnLabels?: Readonly<Record<string, string>>;
  readonly predictorCol?: number;
  readonly mediatorCol?: number;
  readonly outcomeCol?: number;
  readonly covariateCols?: readonly number[];
  readonly seMode?: FourWaySeMode;
  readonly alpha?: number;
}

export interface QuickFourWaySurveySummary {
  readonly nValid: number;
  readonly predictorCol: number;
  readonly mediatorCol: number;
  readonly outcomeCol: number;
  readonly covariateCols: readonly number[];
  readonly predictorLabel: string;
  readonly mediatorLabel: string;
  readonly outcomeLabel: string;
  readonly fourWay: FourWayMediationResult;
  readonly cdeBadgeText: string;
  readonly intRefBadgeText: string;
  readonly intMedBadgeText: string;
  readonly pieBadgeText: string;
  readonly interactionBadgeText: string;
  readonly summaryText: string;
  readonly booktabsMarkdown: string;
}

const BANNED_BRACKET_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const ID_OR_META_HEADER_RE =
  /^(?:id|uid|uuid|respondent_id|record_id|duration|elapsed|seconds|time_spent|response_time|attention|trap|样本编号|序号|编号|作答耗时|答题时间|用时|注意力)/iu;

function sanitizeAcademicText(raw: string | undefined, fallback: string): string {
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
    if (!Number.isFinite(maxAbs) || maxAbs < 1e-14) return null;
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
    for (let c = r + 1; c < m; c += 1) sum -= aug[r][c] * x[c];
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

interface LinearEquationFit {
  readonly coef: readonly number[];
  readonly cov: readonly (readonly number[])[];
  readonly df: number;
  readonly r2: number;
}

function fitOlsEquation(
  designRows: readonly (readonly number[])[],
  y: readonly number[],
  seMode: FourWaySeMode,
): LinearEquationFit {
  const n = designRows.length;
  const p = designRows[0]?.length ?? 0;
  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i += 1) {
    const row = designRows[i];
    const yi = y[i];
    for (let a = 0; a < p; a += 1) {
      xty[a] += row[a] * yi;
      for (let b = a; b < p; b += 1) {
        xtx[a][b] += row[a] * row[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) xtx[a][b] = xtx[b][a];
  }

  let invXtx = invertMatrix(xtx, 0);
  if (!invXtx) invXtx = invertMatrix(xtx, 1e-10);
  if (!invXtx) {
    throw new Error('解释变量、中介变量或交互项之间存在严重完全共线性，无法稳健估计联立方程。');
  }

  const coef = new Array<number>(p).fill(0);
  for (let a = 0; a < p; a += 1) {
    let s = 0;
    for (let b = 0; b < p; b += 1) s += invXtx[a][b] * xty[b];
    coef[a] = s;
  }

  const meanY = y.reduce((s, v) => s + v, 0) / n;
  let rss = 0;
  let tss = 0;
  const residuals = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i += 1) {
    const row = designRows[i];
    let fitted = 0;
    for (let a = 0; a < p; a += 1) fitted += row[a] * coef[a];
    const e = y[i] - fitted;
    residuals[i] = e;
    rss += e * e;
    tss += (y[i] - meanY) ** 2;
  }

  const df = Math.max(n - p, 1);
  const r2 = tss > 1e-14 ? Math.min(1, Math.max(0, 1 - rss / tss)) : 0;

  if (seMode === 'ols') {
    const sigma2 = rss / df;
    const cov = invXtx.map(row => row.map(v => v * sigma2));
    return { coef, cov, df, r2 };
  }

  // HC1 heteroskedasticity-robust sandwich covariance: (n / df) * (X'X)^(-1) (sum e_i^2 x_i x_i') (X'X)^(-1)
  const hc1Factor = n / df;
  const meat: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < n; i += 1) {
    const row = designRows[i];
    const w = hc1Factor * residuals[i] * residuals[i];
    for (let a = 0; a < p; a += 1) {
      for (let b = a; b < p; b += 1) {
        meat[a][b] += w * row[a] * row[b];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) meat[a][b] = meat[b][a];
  }

  const tmp: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < p; b += 1) {
      let s = 0;
      for (let k = 0; k < p; k += 1) s += invXtx[a][k] * meat[k][b];
      tmp[a][b] = s;
    }
  }
  const cov: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < p; b += 1) {
      let s = 0;
      for (let k = 0; k < p; k += 1) s += tmp[a][k] * invXtx[k][b];
      cov[a][b] = s;
    }
  }

  return { coef, cov, df, r2 };
}

/**
 * 第 21 大高阶方法：VanderWeele (2014) 四向中介—交互效应分解（CDE + INT_ref + INT_med + PIE = TE）。
 */
export function computeVanderWeeleFourWayDecomposition(
  input: FourWayMediationInput,
): FourWayMediationResult {
  if (!Array.isArray(input.predictor) || !Array.isArray(input.mediator) || !Array.isArray(input.outcome)) {
    throw new Error('四向中介—交互分解须提供等长的核心自变量、中介变量与结果变量数组。');
  }
  const nTotal = input.predictor.length;
  if (input.mediator.length !== nTotal || input.outcome.length !== nTotal) {
    throw new Error('核心自变量、中介变量与结果变量的总样本行数必须一致。');
  }

  const rawCovs = input.covariates ?? [];
  const kCov = rawCovs.length;
  if (kCov > 12) {
    throw new Error('四向效应分解单次控制协变量最多支持 12 列。');
  }
  for (let k = 0; k < kCov; k += 1) {
    if (!Array.isArray(rawCovs[k]) || rawCovs[k].length !== nTotal) {
      throw new Error(`第 ${k + 1} 个控制协变量列的样本行数与主变量不一致。`);
    }
  }

  const seMode: FourWaySeMode = input.seMode ?? 'hc1';
  if (seMode !== 'hc1' && seMode !== 'ols') {
    throw new Error('标准误计算模式仅支持 HC1 异方差稳健标准误或 OLS 经典标准误。');
  }

  const alpha = input.alpha ?? FOURWAY_DEFAULT_ALPHA;
  if (!(alpha > 0 && alpha < 0.5)) {
    throw new Error('显著性水平 α 须处于 (0, 0.5) 区间内（标准设定为 0.05）。');
  }

  // Row-wise complete-case extraction without imputation
  const xValid: number[] = [];
  const mValid: number[] = [];
  const yValid: number[] = [];
  const cValidCols: number[][] = Array.from({ length: kCov }, () => []);

  for (let i = 0; i < nTotal; i += 1) {
    const xv = input.predictor[i];
    const mv = input.mediator[i];
    const yv = input.outcome[i];
    if (!isFiniteNum(xv) || !isFiniteNum(mv) || !isFiniteNum(yv)) continue;
    let ok = true;
    for (let k = 0; k < kCov; k += 1) {
      if (!isFiniteNum(rawCovs[k][i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    xValid.push(xv);
    mValid.push(mv);
    yValid.push(yv);
    for (let k = 0; k < kCov; k += 1) {
      cValidCols[k].push(rawCovs[k][i] as number);
    }
  }

  const nValid = xValid.length;
  const minRequired = Math.max(20, kCov + 12);
  if (nValid < minRequired) {
    throw new Error(
      `逐行剔除缺失值后完整案例数 n = ${nValid}，低于四向中介—交互分解所需的最低样本量（至少 ${minRequired} 行）。`,
    );
  }

  const predictorLabel = sanitizeAcademicText(input.predictorLabel, '核心自变量');
  const mediatorLabel = sanitizeAcademicText(input.mediatorLabel, '核心中介变量');
  const outcomeLabel = sanitizeAcademicText(input.outcomeLabel, '核心结果变量');
  const covariateLabels = Array.from({ length: kCov }, (_, k) =>
    sanitizeAcademicText(input.covariateLabels?.[k], `控制变量${k + 1}`),
  );

  const sampleMeanSd = (arr: readonly number[]): { mean: number; sd: number; distinct: Set<number> } => {
    const distinct = new Set<number>(arr);
    const mean = arr.reduce((s, v) => s + v, 0) / arr.length;
    const v = arr.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(arr.length - 1, 1);
    return { mean, sd: Math.sqrt(Math.max(v, 0)), distinct };
  };

  const statX = sampleMeanSd(xValid);
  const statM = sampleMeanSd(mValid);
  const statY = sampleMeanSd(yValid);

  if (statX.sd <= 1e-10) {
    throw new Error(`自变量“${predictorLabel}”在有效样本内无取值变异（方差为零）。`);
  }
  if (statM.sd <= 1e-10) {
    throw new Error(`中介变量“${mediatorLabel}”在有效样本内无取值变异（方差为零）。`);
  }
  if (statY.sd <= 1e-10) {
    throw new Error(`结果变量“${outcomeLabel}”在有效样本内无取值变异（方差为零）。`);
  }

  // Center covariates at sample means (automatically drops zero-variance constant covariates cleanly or throws)
  const cCenteredCols: number[][] = [];
  for (let k = 0; k < kCov; k += 1) {
    const st = sampleMeanSd(cValidCols[k]);
    if (st.sd <= 1e-10) {
      throw new Error(`控制变量“${covariateLabels[k]}”在有效样本内恒为常数，请移除零方差列后重试。`);
    }
    cCenteredCols.push(cValidCols[k].map(v => v - st.mean));
  }

  const isBinaryPredictor =
    statX.distinct.size === 2 && statX.distinct.has(0) && statX.distinct.has(1);
  const x0 = isFiniteNum(input.x0) ? input.x0 : isBinaryPredictor ? 0 : statX.mean;
  const x1 = isFiniteNum(input.x1) ? input.x1 : isBinaryPredictor ? 1 : x0 + statX.sd;
  const deltaX = x1 - x0;
  if (Math.abs(deltaX) <= 1e-12) {
    throw new Error('四向分解的对比水平 x_1 与基准水平 x_0 不能相等。');
  }
  const mStar = isFiniteNum(input.mStar) ? input.mStar : statM.mean;

  // Mediator equation: M = beta_0 + beta_1 X + beta_C' C_tilde + eps_M
  const designM = Array.from({ length: nValid }, (_, i) => [
    1,
    xValid[i],
    ...Array.from({ length: kCov }, (__, k) => cCenteredCols[k][i]),
  ]);
  const fitM = fitOlsEquation(designM, mValid, seMode);

  // Outcome equation with X * M interaction: Y = theta_0 + theta_1 X + theta_2 M + theta_3 (X*M) + theta_C' C_tilde + eps_Y
  const designY = Array.from({ length: nValid }, (_, i) => [
    1,
    xValid[i],
    mValid[i],
    xValid[i] * mValid[i],
    ...Array.from({ length: kCov }, (__, k) => cCenteredCols[k][i]),
  ]);
  const fitY = fitOlsEquation(designY, yValid, seMode);

  const beta0 = fitM.coef[0];
  const beta1 = fitM.coef[1];
  const seBeta1 = Math.sqrt(Math.max(fitM.cov[1][1], 0));
  const tBeta1 = seBeta1 > 1e-12 ? beta1 / seBeta1 : Math.abs(beta1) <= 1e-12 ? 0 : Math.sign(beta1) * 1e6;
  const pBeta1 = seBeta1 > 1e-12 ? tTwoSided(tBeta1, fitM.df) : Math.abs(beta1) <= 1e-12 ? 1 : 0;

  const theta0 = fitY.coef[0];
  const theta1 = fitY.coef[1];
  const theta2 = fitY.coef[2];
  const theta3 = fitY.coef[3];
  const seTheta1 = Math.sqrt(Math.max(fitY.cov[1][1], 0));
  const seTheta2 = Math.sqrt(Math.max(fitY.cov[2][2], 0));
  const seTheta3 = Math.sqrt(Math.max(fitY.cov[3][3], 0));
  const tTheta3 =
    seTheta3 > 1e-12 ? theta3 / seTheta3 : Math.abs(theta3) <= 1e-12 ? 0 : Math.sign(theta3) * 1e6;
  const pTheta3 =
    seTheta3 > 1e-12 ? tTwoSided(tTheta3, fitY.df) : Math.abs(theta3) <= 1e-12 ? 1 : 0;
  const interactionSignificant = pTheta3 < alpha;

  // 6x6 block-diagonal covariance for phi = [beta0, beta1, theta0, theta1, theta2, theta3]
  const sigmaPhi: number[][] = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  for (let a = 0; a < 2; a += 1) {
    for (let b = 0; b < 2; b += 1) {
      sigmaPhi[a][b] = fitM.cov[a][b];
    }
  }
  for (let a = 0; a < 4; a += 1) {
    for (let b = 0; b < 4; b += 1) {
      sigmaPhi[2 + a][2 + b] = fitY.cov[a][b];
    }
  }

  const deltaSeFromGrad = (grad: readonly number[]): number => {
    let v = 0;
    for (let a = 0; a < 6; a += 1) {
      for (let b = 0; b < 6; b += 1) {
        v += grad[a] * sigmaPhi[a][b] * grad[b];
      }
    }
    return Math.sqrt(Math.max(v, 0));
  };

  // Exact VanderWeele (2014) 4-way point estimates
  const muM0 = beta0 + beta1 * x0;
  const cdeVal = (theta1 + theta3 * mStar) * deltaX;
  const intRefVal = theta3 * (muM0 - mStar) * deltaX;
  const intMedVal = theta3 * beta1 * deltaX * deltaX;
  const pieVal = (theta2 + theta3 * x0) * beta1 * deltaX;

  const pndeVal = cdeVal + intRefVal;
  const tnieVal = intMedVal + pieVal;
  const totalIntVal = intRefVal + intMedVal;
  const teVal =
    (theta1 + theta2 * beta1 + theta3 * (beta0 + beta1 * (x0 + x1))) * deltaX;
  const additivityResidual = Math.abs(cdeVal + intRefVal + intMedVal + pieVal - teVal);

  const absSum4 =
    Math.abs(cdeVal) + Math.abs(intRefVal) + Math.abs(intMedVal) + Math.abs(pieVal);

  const rawPai = Math.abs(teVal) > 1e-12 ? tnieVal / teVal : 0;
  const rawPaInt = Math.abs(teVal) > 1e-12 ? totalIntVal / teVal : 0;
  const rawEliminated = Math.abs(teVal) > 1e-12 ? (teVal - cdeVal) / teVal : 0;

  // Suppression / opposite-sign offset check (Red-Team Rule #29 safety)
  const hasSignConflict =
    pndeVal * tnieVal < -1e-12 ||
    [cdeVal, intRefVal, intMedVal, pieVal].some(
      v => Math.abs(v) > 1e-9 && v * teVal < -1e-12,
    );
  const suppressionDetected =
    hasSignConflict ||
    Math.abs(teVal) <= 1e-6 ||
    rawPai < -1e-9 ||
    rawPai > 1 + 1e-9;
  const proportionReportable = !suppressionDetected && Math.abs(teVal) > 1e-6;

  const tCrit = tCritical(alpha, fitY.df);
  const buildComp = (
    code: FourWayComponentCode,
    label: string,
    est: number,
    grad: readonly number[],
  ): FourWayComponentEstimate => {
    const se = deltaSeFromGrad(grad);
    const tStat = se > 1e-12 ? est / se : Math.abs(est) <= 1e-12 ? 0 : Math.sign(est) * 1e6;
    const pValue = se > 1e-12 ? tTwoSided(tStat, fitY.df) : Math.abs(est) <= 1e-12 ? 1 : 0;
    const rawProp = Math.abs(teVal) > 1e-12 ? est / teVal : 0;
    const absShare = absSum4 > 1e-12 ? Math.min(1, Math.abs(est) / absSum4) : 0;
    return {
      code,
      label,
      estimate: est,
      seDelta: se,
      tStat,
      pValue,
      ciLower: est - tCrit * se,
      ciUpper: est + tCrit * se,
      propOfTotal: proportionReportable ? Math.min(1, Math.max(0, rawProp)) : null,
      rawPropOfTotal: rawProp,
      absMagnitudeShare: absShare,
      significant: pValue < alpha,
    };
  };

  const gradCde = [0, 0, 0, deltaX, 0, mStar * deltaX];
  const gradIntRef = [
    theta3 * deltaX,
    theta3 * x0 * deltaX,
    0,
    0,
    0,
    (muM0 - mStar) * deltaX,
  ];
  const gradIntMed = [0, theta3 * deltaX * deltaX, 0, 0, 0, beta1 * deltaX * deltaX];
  const gradPie = [
    0,
    (theta2 + theta3 * x0) * deltaX,
    0,
    0,
    beta1 * deltaX,
    x0 * beta1 * deltaX,
  ];
  const gradPnde = gradCde.map((v, idx) => v + gradIntRef[idx]);
  const gradTnie = gradIntMed.map((v, idx) => v + gradPie[idx]);
  const gradTotalInt = gradIntRef.map((v, idx) => v + gradIntMed[idx]);
  const gradTe = gradPnde.map((v, idx) => v + gradTnie[idx]);

  const cde = buildComp('CDE', '受控直接效应（CDE）', cdeVal, gradCde);
  const intRef = buildComp('INT_ref', '参考交互效应（INT_ref）', intRefVal, gradIntRef);
  const intMed = buildComp('INT_med', '中介交互效应（INT_med）', intMedVal, gradIntMed);
  const pie = buildComp('PIE', '纯自然间接效应（PIE）', pieVal, gradPie);
  const pnde = buildComp('PNDE', '总自然直接效应（CDE + INT_ref）', pndeVal, gradPnde);
  const tnie = buildComp('TNIE', '总自然间接效应（INT_med + PIE）', tnieVal, gradTnie);
  const totalInteraction = buildComp('PAInt_sum', '总交互归因效应（INT_ref + INT_med）', totalIntVal, gradTotalInt);
  const totalEffect = buildComp('TE', '总关联效应（Total Effect）', teVal, gradTe);

  // Conditional direct effect curve across mediator quantiles for Plot #23 right panel
  const sortedM = [...mValid].sort((a, b) => a - b);
  const quantileGrid: readonly { label: string; q: number | null; mVal: number }[] = [
    { label: 'P10 低分位', q: 0.1, mVal: linearQuantileSorted(sortedM, 0.1) },
    { label: 'P25 下四分位', q: 0.25, mVal: linearQuantileSorted(sortedM, 0.25) },
    { label: 'P50 中位数', q: 0.5, mVal: linearQuantileSorted(sortedM, 0.5) },
    { label: 'P75 上四分位', q: 0.75, mVal: linearQuantileSorted(sortedM, 0.75) },
    { label: 'P90 高分位', q: 0.9, mVal: linearQuantileSorted(sortedM, 0.9) },
  ];
  const conditionalDirectSlopes: ConditionalDirectSlopePoint[] = quantileGrid.map(pt => {
    const est = (theta1 + theta3 * pt.mVal) * deltaX;
    const se = deltaSeFromGrad([0, 0, 0, deltaX, 0, pt.mVal * deltaX]);
    const tStat = se > 1e-12 ? est / se : Math.abs(est) <= 1e-12 ? 0 : Math.sign(est) * 1e6;
    const pValue = se > 1e-12 ? tTwoSided(tStat, fitY.df) : Math.abs(est) <= 1e-12 ? 1 : 0;
    return {
      label: pt.label,
      quantile: pt.q,
      mValue: pt.mVal,
      cdeEstimate: est,
      seDelta: se,
      tStat,
      pValue,
      ciLower: est - tCrit * se,
      ciUpper: est + tCrit * se,
    };
  });

  const pai = proportionReportable ? Math.min(1, Math.max(0, rawPai)) : null;
  const paInt =
    proportionReportable && rawPaInt >= 0 && rawPaInt <= 1 ? rawPaInt : null;
  const overallEliminatedShare =
    proportionReportable && rawEliminated >= 0 && rawEliminated <= 1 ? rawEliminated : null;

  const warningCodes: FourWayWarningCode[] = [];
  const warningMessages: string[] = [];

  if (interactionSignificant) {
    warningCodes.push(FOURWAY_INTERACTION_WARNING);
    warningMessages.push(
      `结果方程中“${predictorLabel} × ${mediatorLabel}”交互项显著（θ̂_3 = ${formatNum(theta3, 3)}，Student's t = ${formatNum(tTheta3, 2)}，${formatEmpiricalP(pTheta3, true)}），传统忽略交互项的简单乘积法不再适用，须采用 VanderWeele 四向效应分解区分纯中介与协同交互机制。`,
    );
  }
  if (suppressionDetected) {
    warningCodes.push(FOURWAY_SUPPRESSION_WARNING);
    warningMessages.push(
      `分解所得各路径分量之间存在正负反向遮掩或相互抵消效应（总自然直接效应 ${formatNum(pndeVal, 3)} vs 总自然间接效应 ${formatNum(tnieVal, 3)}），按方法学规范禁止计算与汇报超出 [0%, 100%] 范围的传统中介占比，表格已自动切换为绝对效应幅值贡献度。`,
    );
  }
  if (!totalEffect.significant && (pie.significant || intMed.significant || cde.significant)) {
    warningCodes.push(FOURWAY_WEAK_TOTAL_WARNING);
    warningMessages.push(
      `总关联效应未达统计显著（TE = ${formatNum(teVal, 3)}，${formatEmpiricalP(totalEffect.pValue, true)}），但内部子机制路径显著，提示直接机制与中介/交互机制呈反向竞争结构。`,
    );
  }

  const shareColHeader = proportionReportable ? '占总效应比 (%)' : '绝对幅值份额 (%)';
  const formatShareCell = (comp: FourWayComponentEstimate, isTotal = false): string => {
    if (isTotal) return '100.0%';
    if (proportionReportable && comp.propOfTotal !== null) {
      return `${(comp.propOfTotal * 100).toFixed(1)}%`;
    }
    return `幅值 ${(comp.absMagnitudeShare * 100).toFixed(1)}%`;
  };

  const caption = sanitizeAcademicText(
    input.caption,
    `“${predictorLabel} → ${mediatorLabel} → ${outcomeLabel}”VanderWeele 四向中介—交互效应分解与渐近推断`,
  );
  const headers = [
    '效应分解维度',
    '效应点估计',
    'Delta 标准误',
    "Student's t",
    'p 值',
    '95% 置信区间',
    shareColHeader,
  ];
  const rows: string[][] = [cde, intRef, intMed, pie, tnie, totalInteraction, totalEffect].map(
    comp => [
      comp.label,
      formatNum(comp.estimate, 4),
      formatNum(comp.seDelta, 4),
      formatNum(comp.tStat, 2),
      formatEmpiricalP(comp.pValue, false),
      `(${formatNum(comp.ciLower, 4)}, ${formatNum(comp.ciUpper, 4)})`,
      formatShareCell(comp, comp.code === 'TE'),
    ],
  );

  const note = `注：有效完整案例 N = ${nValid}（参考点 x_0 = ${formatNum(x0, 3)}，x_1 = ${formatNum(x1, 3)}，m* = ${formatNum(mStar, 3)}）；中介方程 R² = ${formatNum(fitM.r2, 3)}，含交互结果方程 R² = ${formatNum(fitY.r2, 3)}（交互项 θ̂_3 = ${formatNum(theta3, 3)}，${formatEmpiricalP(pTheta3, true)}）；采用多元 Delta 法与 ${seMode.toUpperCase()} 协方差矩阵计算标准误，四向分量加和残差 |Σ - TE| = ${additivityResidual.toExponential(1)}。`;

  const shareProse = proportionReportable && pai !== null
    ? `总自然间接效应占比 PAI = ${(pai * 100).toFixed(1)}%${paInt !== null ? `，总交互归因占比 PAInt = ${(paInt * 100).toFixed(1)}%` : ''}`
    : `鉴于路径分量存在正负反向遮掩抵消，依规不汇报传统中介占比，按绝对幅值计算纯间接效应贡献度为 ${(pie.absMagnitudeShare * 100).toFixed(1)}%`;

  const interpretation = `基于 VanderWeele 四向中介—交互分解模型（N = ${nValid}，对比区间 x_0 = ${formatNum(x0, 3)} 至 x_1 = ${formatNum(x1, 3)}，中介基准 m* = ${formatNum(mStar, 3)}），“${predictorLabel}”对“${outcomeLabel}”的总关联效应 TE = ${formatNum(teVal, 3)}（SE = ${formatNum(totalEffect.seDelta, 3)}，Student's t = ${formatNum(totalEffect.tStat, 2)}，${formatEmpiricalP(totalEffect.pValue, true)}）精确分解为四部分：受控直接效应 CDE = ${formatNum(cdeVal, 3)}（${formatEmpiricalP(cde.pValue, true)}）、参考交互效应 INT_ref = ${formatNum(intRefVal, 3)}（${formatEmpiricalP(intRef.pValue, true)}）、中介交互效应 INT_med = ${formatNum(intMedVal, 3)}（${formatEmpiricalP(intMed.pValue, true)}）以及纯自然间接效应 PIE = ${formatNum(pieVal, 3)}（${formatEmpiricalP(pie.pValue, true)}）；${shareProse}。`;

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
      input.label ?? 'tab:fourway-mediation',
    ),
    warnings: warningMessages,
    nTotal,
    nValid,
    excludedMissingCount: nTotal - nValid,
    covariateCount: kCov,
    seMode,
    alpha,
    dfMediator: fitM.df,
    dfOutcome: fitY.df,
    isBinaryPredictor,
    x0,
    x1,
    deltaX,
    mStar,
    meanX: statX.mean,
    sdX: statX.sd,
    meanM: statM.mean,
    sdM: statM.sd,
    meanY: statY.mean,
    sdY: statY.sd,
    beta0,
    beta1,
    seBeta1,
    tBeta1,
    pBeta1,
    r2Mediator: fitM.r2,
    theta0,
    theta1,
    theta2,
    theta3,
    seTheta1,
    seTheta2,
    seTheta3,
    tTheta3,
    pTheta3,
    r2Outcome: fitY.r2,
    interactionSignificant,
    cde,
    intRef,
    intMed,
    pie,
    pnde,
    tnie,
    totalInteraction,
    totalEffect,
    components: [cde, intRef, intMed, pie],
    additivityResidual,
    suppressionDetected,
    proportionReportable,
    pai,
    paInt,
    overallEliminatedShare,
    rawPai,
    rawPaInt,
    conditionalDirectSlopes,
    conditionalCdeCurve: conditionalDirectSlopes,
    predictorLabel,
    mediatorLabel,
    outcomeLabel,
    covariateLabels,
    warningCodes,
    warningMessages,
    interpretation,
    nonCausalInterpretation: interpretation,
  };
}

export const computeFourWayMediationDecomposition = computeVanderWeeleFourWayDecomposition;

export function buildFourWayMediationBooktabs(input: FourWayMediationInput): FourWayMediationResult {
  return computeVanderWeeleFourWayDecomposition(input);
}

// ============================================================================
// 2. Abadie–Diamond–Hainmueller 合成控制法（SCM）凸单纯形权重与空间安慰剂置换引擎
// ============================================================================

/**
 * Duchi et al. (2008) 精确欧氏投影至单位凸单纯形 Δ_J = {w >= 0, sum(w) = 1}。
 * 保证严格非负权重（零负权重外推）且权重和精确等于 1。
 */
export function projectOntoUnitSimplex(v: readonly number[]): number[] {
  const J = v.length;
  if (J === 0) return [];
  if (J === 1) return [1];
  const u = [...v].sort((a, b) => b - a);
  let cssv = 0;
  let rho = 0;
  for (let j = 0; j < J; j += 1) {
    cssv += u[j];
    const cond = u[j] - (cssv - 1) / (j + 1);
    if (cond > 0) rho = j + 1;
  }
  let sumTop = 0;
  for (let j = 0; j < rho; j += 1) sumTop += u[j];
  const theta = (sumTop - 1) / Math.max(rho, 1);
  const w = v.map(val => Math.max(val - theta, 0));
  const total = w.reduce((s, x) => s + x, 0);
  if (total > 0 && Math.abs(total - 1) > 1e-14) {
    return w.map(x => x / total);
  }
  return w;
}

/**
 * 带 O'Donoghue–Candès 自适应单调重启的加速投影梯度法（FISTA）求解凸单纯形二次规划：
 * min_{w in Δ_J} 0.5 * || y_pre - X_pre w ||_2^2 + 0.5 * ridge * ||w||_2^2
 * 其中 donorPreMatrix 为 J 个捐赠单元序列（每个长度 T_0）。
 */
export function solveSimplexQuadraticProgram(
  targetPre: readonly number[],
  donorPreMatrix: readonly (readonly number[])[],
  ridge = SCM_SIMPLEX_RIDGE,
  maxIter = 8000,
  tol = 1e-12,
): {
  readonly weights: number[];
  readonly iterations: number;
  readonly converged: boolean;
} {
  const J = donorPreMatrix.length;
  const T0 = targetPre.length;
  if (J === 0) return { weights: [], iterations: 0, converged: true };
  if (J === 1) return { weights: [1], iterations: 0, converged: true };

  // Center by targetPre mean: since sum(w_j) === 1 on Δ_J, (y - mu) - (X - mu)w === y - Xw identically,
  // making FISTA strictly shift-invariant and vastly better conditioned!
  const targetMean = targetPre.reduce((s, v) => s + v, 0) / Math.max(T0, 1);
  const yCentered = targetPre.map(v => v - targetMean);
  const dCentered = donorPreMatrix.map(dj => dj.map(v => v - targetMean));

  // Precompute Q = X_pre^T X_pre + ridge * I (J x J) and c = X_pre^T y_pre + (ridge / J) * 1
  const Q: number[][] = Array.from({ length: J }, () => new Array<number>(J).fill(0));
  const cVec = new Array<number>(J).fill(0);

  for (let j = 0; j < J; j += 1) {
    const dj = dCentered[j];
    let cy = 0;
    for (let t = 0; t < T0; t += 1) cy += dj[t] * yCentered[t];
    cVec[j] = cy + ridge / J;
    for (let k = j; k < J; k += 1) {
      const dk = dCentered[k];
      let dot = 0;
      for (let t = 0; t < T0; t += 1) dot += dj[t] * dk[t];
      Q[j][k] = dot;
      Q[k][j] = dot;
    }
    Q[j][j] += ridge;
  }

  let frobSq = 0;
  for (let j = 0; j < J; j += 1) {
    for (let k = 0; k < J; k += 1) frobSq += Q[j][k] * Q[j][k];
  }
  const L = Math.sqrt(frobSq) + 1e-8;

  let w = new Array<number>(J).fill(1 / J);
  let z = [...w];
  let tStep = 1;
  let iterations = 0;
  let converged = false;

  for (let iter = 0; iter < maxIter; iter += 1) {
    iterations += 1;
    const grad = new Array<number>(J).fill(0);
    for (let j = 0; j < J; j += 1) {
      let qz = 0;
      const qRow = Q[j];
      for (let k = 0; k < J; k += 1) qz += qRow[k] * z[k];
      grad[j] = qz - cVec[j];
    }

    const cand = z.map((zj, j) => zj - grad[j] / L);
    const wNext = projectOntoUnitSimplex(cand);

    let maxDiff = 0;
    let restartDot = 0;
    for (let j = 0; j < J; j += 1) {
      const dw = wNext[j] - w[j];
      const absDw = Math.abs(dw);
      if (absDw > maxDiff) maxDiff = absDw;
      restartDot += (z[j] - wNext[j]) * dw;
    }

    if (maxDiff <= tol) {
      w = wNext;
      converged = true;
      break;
    }

    if (restartDot > 0) {
      tStep = 1;
      z = [...wNext];
    } else {
      const tNext = 0.5 * (1 + Math.sqrt(1 + 4 * tStep * tStep));
      const beta = (tStep - 1) / tNext;
      z = wNext.map((wn, j) => wn + beta * (wn - w[j]));
      tStep = tNext;
    }
    w = wNext;
  }

  return { weights: w, iterations, converged };
}

/**
 * 第 22 大高阶方法：Abadie–Diamond–Hainmueller 合成控制法凸单纯形匹配与全捐赠池空间安慰剂置换核验。
 */
export function computeSyntheticControlPlacebo(
  input: SyntheticControlInput,
): SyntheticControlResult {
  if (!Array.isArray(input.treatedSeries) || !Array.isArray(input.donorMatrix)) {
    throw new Error('合成控制法须提供试点单元时间序列与对照捐赠池单元序列矩阵。');
  }
  const T = input.treatedSeries.length;
  const T0 = Math.round(input.prePeriodCount);
  const T1 = T - T0;
  if (!Number.isInteger(T0) || T0 < 3 || T1 < 2) {
    throw new Error(
      `合成控制法要求政策干预前至少包含 3 期（当前 T_0 = ${T0}）且干预后至少包含 2 期（当前 T_1 = ${T1}）。`,
    );
  }

  const J = input.donorMatrix.length;
  if (J < 3 || J > 80) {
    throw new Error(`对照捐赠池须包含 3 至 80 个未受干预的对照单元（当前 J = ${J}）。`);
  }

  for (let t = 0; t < T; t += 1) {
    if (!isFiniteNum(input.treatedSeries[t])) {
      throw new Error('试点单元时间序列包含缺失或非有限数值，合成控制要求平衡面板完整序列。');
    }
  }
  for (let j = 0; j < J; j += 1) {
    const dj = input.donorMatrix[j];
    if (!Array.isArray(dj) || dj.length !== T) {
      throw new Error(`第 ${j + 1} 个对照捐赠单元的期数与试点单元（${T} 期）不一致。`);
    }
    for (let t = 0; t < T; t += 1) {
      if (!isFiniteNum(dj[t])) {
        throw new Error(`第 ${j + 1} 个对照捐赠单元在第 ${t + 1} 期存在缺失值，须提供平衡面板序列。`);
      }
    }
  }

  const alpha = input.alpha ?? SCM_DEFAULT_PLACEBO_ALPHA;
  if (!(alpha > 0 && alpha < 0.5)) {
    throw new Error('空间安慰剂显著性阈值 α 须处于 (0, 0.5) 区间内（标准设定为 0.10 或 0.05）。');
  }
  const simplexRidge = input.simplexRidge ?? SCM_SIMPLEX_RIDGE;

  const treatedUnitLabel = sanitizeAcademicText(input.treatedUnitLabel, '试点干预单元');
  const outcomeLabel = sanitizeAcademicText(input.outcomeLabel, '核心追踪指标');
  const donorUnitLabels = Array.from({ length: J }, (_, j) =>
    sanitizeAcademicText(input.donorUnitLabels?.[j], `对照单元${j + 1}`),
  );
  const periodLabels = Array.from({ length: T }, (_, t) =>
    sanitizeAcademicText(
      input.periodLabels?.[t] !== undefined ? String(input.periodLabels[t]) : undefined,
      `第${t + 1}期`,
    ),
  );

  // Convex hull diagnostics on pre-intervention periods
  const treatedPre = input.treatedSeries.slice(0, T0);
  const donorPreMatrix = input.donorMatrix.map(dj => dj.slice(0, T0));

  let prePeriodsOutsideRangeCount = 0;
  for (let t = 0; t < T0; t += 1) {
    let dMin = Infinity;
    let dMax = -Infinity;
    for (let j = 0; j < J; j += 1) {
      const v = input.donorMatrix[j][t];
      if (v < dMin) dMin = v;
      if (v > dMax) dMax = v;
    }
    if (input.treatedSeries[t] < dMin - 1e-9 || input.treatedSeries[t] > dMax + 1e-9) {
      prePeriodsOutsideRangeCount += 1;
    }
  }

  const meanSlice = (arr: readonly number[], start: number, end: number): number => {
    let s = 0;
    for (let t = start; t < end; t += 1) s += arr[t];
    return s / Math.max(end - start, 1);
  };

  const treatedPreMean = meanSlice(input.treatedSeries, 0, T0);
  const treatedPostMean = meanSlice(input.treatedSeries, T0, T);
  const donorPreMeans = input.donorMatrix.map(dj => meanSlice(dj, 0, T0));
  const donorPostMeans = input.donorMatrix.map(dj => meanSlice(dj, T0, T));
  const minDonorPreMean = Math.min(...donorPreMeans);
  const maxDonorPreMean = Math.max(...donorPreMeans);

  const outsideConvexHull =
    treatedPreMean < minDonorPreMean - 1e-9 ||
    treatedPreMean > maxDonorPreMean + 1e-9 ||
    prePeriodsOutsideRangeCount / T0 > 0.5;

  // Solve convex simplex QP for treated unit
  const solved = solveSimplexQuadraticProgram(treatedPre, donorPreMatrix, simplexRidge);
  const donorWeights = solved.weights;

  // Pooled pre-intervention SD across treated & donor pool: strictly shift-invariant,
  // permutation-invariant, and scale-equivariant — prevents J > T_0 simplex overfitting
  // from inflating tiny placebo noise via near-zero pre-RMSPE division.
  const allPreValues: number[] = [...treatedPre];
  for (const dj of donorPreMatrix) allPreValues.push(...dj);
  const allPreMean = allPreValues.reduce((s, v) => s + v, 0) / Math.max(allPreValues.length, 1);
  const pooledPreSd = Math.sqrt(
    allPreValues.reduce((s, v) => s + (v - allPreMean) ** 2, 0) /
      Math.max(allPreValues.length - 1, 1),
  );
  const rmspeDenomFloor = Math.max(SCM_RMSPE_FLOOR, 1e-3 * pooledPreSd);

  const evalSyntheticAndGap = (
    target: readonly number[],
    donors: readonly (readonly number[])[],
    w: readonly number[],
  ) => {
    const synth = new Array<number>(T).fill(0);
    const gap = new Array<number>(T).fill(0);
    for (let t = 0; t < T; t += 1) {
      let s = 0;
      for (let j = 0; j < donors.length; j += 1) s += w[j] * donors[j][t];
      synth[t] = s;
      gap[t] = target[t] - s;
    }
    let preSq = 0;
    for (let t = 0; t < T0; t += 1) preSq += gap[t] * gap[t];
    let postSq = 0;
    let postSum = 0;
    for (let t = T0; t < T; t += 1) {
      postSq += gap[t] * gap[t];
      postSum += gap[t];
    }
    const rmspePre = Math.sqrt(preSq / T0);
    const rmspePost = Math.sqrt(postSq / T1);
    const rmspeRatio = rmspePost / Math.max(rmspePre, rmspeDenomFloor);
    const attGap = postSum / T1;
    return { synth, gap, rmspePre, rmspePost, rmspeRatio, attGap };
  };

  const mainEval = evalSyntheticAndGap(input.treatedSeries, input.donorMatrix, donorWeights);
  const syntheticPreMean = meanSlice(mainEval.synth, 0, T0);
  const syntheticPostMean = meanSlice(mainEval.synth, T0, T);

  // Pre-intervention treated SD (fallback to pooled pre SD if treated pre series is constant)
  const treatedPreVar =
    treatedPre.reduce((s, v) => s + (v - treatedPreMean) ** 2, 0) / Math.max(T0 - 1, 1);
  let denomSd = Math.sqrt(Math.max(treatedPreVar, 0));
  if (denomSd <= 1e-6) {
    denomSd = pooledPreSd;
  }
  const preNrmse = mainEval.rmspePre / Math.max(denomSd, 1e-6);
  const preFitPoor = outsideConvexHull || preNrmse > SCM_PRE_NRMSE_THRESHOLD;

  const donorWeightRows: ScmDonorWeightRow[] = donorWeights.map((w, j) => ({
    donorIndex: j,
    donorLabel: donorUnitLabels[j],
    weight: w,
    preMean: donorPreMeans[j],
    postMean: donorPostMeans[j],
    active: w >= SCM_ACTIVE_WEIGHT_THRESHOLD,
  }));
  const activeDonorCount = donorWeightRows.filter(r => r.active).length;
  const sumW2 = donorWeights.reduce((s, w) => s + w * w, 0);
  const effectiveDonorCount = 1 / Math.max(sumW2, 1e-12);
  const maxDonorWeight = Math.max(...donorWeights);

  const trajectoryRows: ScmTrajectoryPoint[] = Array.from({ length: T }, (_, t) => {
    let dMin = Infinity;
    let dMax = -Infinity;
    for (let j = 0; j < J; j += 1) {
      const v = input.donorMatrix[j][t];
      if (v < dMin) dMin = v;
      if (v > dMax) dMax = v;
    }
    return {
      periodIndex: t,
      periodLabel: periodLabels[t],
      isPostPeriod: t >= T0,
      treatedOutcome: input.treatedSeries[t],
      syntheticOutcome: mainEval.synth[t],
      gap: mainEval.gap[t],
      donorMin: dMin,
      donorMax: dMax,
    };
  });

  // In-space placebo permutation across all J untreated donors (excluding treated unit from placebo donor pool!)
  const placeboUnits: ScmPlaceboUnitResult[] = [
    {
      unitId: 'treated',
      unitLabel: treatedUnitLabel,
      isTreated: true,
      donorIndex: null,
      attGap: mainEval.attGap,
      rmspePre: mainEval.rmspePre,
      rmspePost: mainEval.rmspePost,
      rmspeRatio: mainEval.rmspeRatio,
      gapSeries: mainEval.gap,
    },
  ];

  let countGte = 1; // treated unit itself
  for (let j = 0; j < J; j += 1) {
    const pseudoTarget = input.donorMatrix[j];
    const pseudoDonors = input.donorMatrix.filter((_, k) => k !== j);
    const pseudoPreTarget = pseudoTarget.slice(0, T0);
    const pseudoPreDonors = pseudoDonors.map(dk => dk.slice(0, T0));
    const pSolved = solveSimplexQuadraticProgram(pseudoPreTarget, pseudoPreDonors, simplexRidge);
    const pEval = evalSyntheticAndGap(pseudoTarget, pseudoDonors, pSolved.weights);

    if (pEval.rmspeRatio >= mainEval.rmspeRatio - 1e-12) {
      countGte += 1;
    }
    placeboUnits.push({
      unitId: `donor_${j + 1}`,
      unitLabel: donorUnitLabels[j],
      isTreated: false,
      donorIndex: j,
      attGap: pEval.attGap,
      rmspePre: pEval.rmspePre,
      rmspePost: pEval.rmspePost,
      rmspeRatio: pEval.rmspeRatio,
      gapSeries: pEval.gap,
    });
  }

  const placeboRank = countGte;
  const pPlacebo = placeboRank / (J + 1);
  const placeboSignificant = pPlacebo <= alpha;
  const quasiExperimentValid = !preFitPoor && placeboSignificant;

  const warningCodes: ScmWarningCode[] = [];
  const warningMessages: string[] = [];

  if (outsideConvexHull) {
    warningCodes.push(SCM_CONVEX_HULL_WARNING);
    warningMessages.push(
      `试点单元“${treatedUnitLabel}”在干预前 ${prePeriodsOutsideRangeCount}/${T0} 期超出对照捐赠池极值包络（事前均值 ${formatNum(treatedPreMean, 3)} vs 捐赠池范围 ${formatNum(minDonorPreMean, 3)}–${formatNum(maxDonorPreMean, 3)}），凸单纯形非负权重无法完全贴合极端基线，严禁改用负权重外推，建议扩充可比对照单元或改用双重差分辅助核验。`,
    );
  }
  if (preNrmse > SCM_PRE_NRMSE_THRESHOLD) {
    warningCodes.push(SCM_POOR_PRE_FIT_WARNING);
    warningMessages.push(
      `干预前标准化均方根拟合误差 pre-NRMSE = ${formatNum(preNrmse, 3)}（RMSPE_pre = ${formatNum(mainEval.rmspePre, 3)}）偏高，事前反事实轨迹贴合度有限，后期缺口不宜直接解读为纯净政策效应。`,
    );
  }
  if (!placeboSignificant) {
    warningCodes.push(SCM_PLACEBO_INSIGNIFICANT_WARNING);
    warningMessages.push(
      `全捐赠池空间安慰剂置换排位为 ${placeboRank}/${J + 1}（精确排位概率 p_placebo = ${formatNum(pPlacebo, 4)} > α = ${formatNum(alpha, 2)}），试点单元后/前期误差比未显著超越随机安慰剂对照分布，须保持审慎探索性表述。`,
    );
  }

  const caption = sanitizeAcademicText(
    input.caption,
    `“${treatedUnitLabel}”关于“${outcomeLabel}”的合成控制法（SCM）凸权重轨迹匹配与空间安慰剂检验`,
  );
  const headers = [
    '评估单元与合成诊断项',
    '凸单纯形权重 w_j',
    `干预前均值 (${T0} 期)`,
    `干预后均值 (${T1} 期)`,
    '事前 RMSPE',
    '事后 RMSPE',
    '后/前误差比 R',
    '安慰剂核验状态',
  ];

  // Top active donors (or top 5 donors sorted by weight descending) + treated vs synthetic summary rows
  const sortedDonors = [...donorWeightRows].sort(
    (a, b) => b.weight - a.weight || a.donorIndex - b.donorIndex,
  );
  const shownDonors = sortedDonors.slice(0, Math.min(8, J));
  const rows: string[][] = shownDonors.map(d => {
    const pUnit = placeboUnits.find(u => u.donorIndex === d.donorIndex)!;
    return [
      `对照池：${d.donorLabel}`,
      formatNum(d.weight, 4),
      formatNum(d.preMean, 3),
      formatNum(d.postMean, 3),
      formatNum(pUnit.rmspePre, 3),
      formatNum(pUnit.rmspePost, 3),
      formatNum(pUnit.rmspeRatio, 2),
      d.active ? '有效支撑单元' : '零/微弱权重',
    ];
  });

  rows.push([
    `合成反事实：合成${treatedUnitLabel}`,
    '1.0000 (Σw_j)',
    formatNum(syntheticPreMean, 3),
    formatNum(syntheticPostMean, 3),
    formatNum(mainEval.rmspePre, 3),
    formatNum(mainEval.rmspePost, 3),
    '—',
    outsideConvexHull ? '存在凸包边界偏离' : `有效捐赠数 ${activeDonorCount}/${J}`,
  ]);

  rows.push([
    `试点实测：${treatedUnitLabel}（净缺口 τ̂_SCM）`,
    `τ̂ = ${formatNum(mainEval.attGap, 3)}`,
    formatNum(treatedPreMean, 3),
    formatNum(treatedPostMean, 3),
    formatNum(mainEval.rmspePre, 3),
    formatNum(mainEval.rmspePost, 3),
    formatNum(mainEval.rmspeRatio, 2),
    `排位 ${placeboRank}/${J + 1} (p = ${formatEmpiricalP(pPlacebo, false)})`,
  ]);

  const note = `注：面板总期数 T = ${T}（干预前 T_0 = ${T0} 期，干预后 T_1 = ${T1} 期），对照捐赠池共 J = ${J} 个未干预单元；严格约束凸单纯形 w_j >= 0 且 Σw_j = 1（零负权重外推，有效支撑单元 ${activeDonorCount} 个，等效单元数 ${formatNum(effectiveDonorCount, 2)}）；末行报告全捐赠池空间安慰剂置换精确排位概率 p_placebo = rank / (J + 1)。`;

  const topDonorText = sortedDonors
    .filter(d => d.weight >= 0.01)
    .slice(0, 3)
    .map(d => `${d.donorLabel}（w = ${formatNum(d.weight, 3)}）`)
    .join('、') || `${sortedDonors[0].donorLabel}（w = ${formatNum(sortedDonors[0].weight, 3)}）`;

  const interpretation = !quasiExperimentValid
    ? `基于 Abadie 合成控制法在单位凸单纯形（w_j >= 0，Σw_j = 1）上为“${treatedUnitLabel}”构建反事实对照（主要权重来自${topDonorText}）：干预前均方根拟合误差 RMSPE_pre = ${formatNum(mainEval.rmspePre, 3)}（标准化误差比 ${formatNum(preNrmse, 3)}），干预后平均缺口 τ̂_SCM = ${formatNum(mainEval.attGap, 3)}，后/前误差比 R_RMSPE = ${formatNum(mainEval.rmspeRatio, 2)}，全捐赠池空间安慰剂排位为 ${placeboRank}/${J + 1}（p_placebo = ${formatNum(pPlacebo, 4)}）；鉴于${outsideConvexHull ? '事前轨迹触及捐赠池凸包边界' : preFitPoor ? '事前轨迹拟合误差偏大' : '空间安慰剂排位概率未达预设显著门槛'}，该缺口仅作为探索性对比参考，不作强准实验净效应论断。`
    : `基于 Abadie 合成控制法在单位凸单纯形（w_j >= 0，Σw_j = 1，零负权重外推）上由 ${J} 个对照单元合成反事实基准（主要支撑单元为${topDonorText}）：干预前 ${T0} 期合成轨迹与实测轨迹高度贴合（RMSPE_pre = ${formatNum(mainEval.rmspePre, 3)}，pre-NRMSE = ${formatNum(preNrmse, 3)}），干预后 ${T1} 期“${outcomeLabel}”的平均净关联缺口 τ̂_SCM = ${formatNum(mainEval.attGap, 3)}（实测均值 ${formatNum(treatedPostMean, 3)} vs 合成均值 ${formatNum(syntheticPostMean, 3)}），后/前误差比达 R_RMSPE = ${formatNum(mainEval.rmspeRatio, 2)}，在全捐赠池空间安慰剂置换中排第 ${placeboRank}/${J + 1} 位（精确排位概率 p_placebo = ${formatNum(pPlacebo, 4)}）。`;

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
      input.label ?? 'tab:synthetic-control',
    ),
    warnings: warningMessages,
    totalPeriods: T,
    prePeriodCount: T0,
    postPeriodCount: T1,
    donorCount: J,
    alpha,
    simplexRidge,
    solverIterations: solved.iterations,
    solverConverged: solved.converged,
    donorWeights,
    donorWeightRows,
    activeDonorCount,
    effectiveDonorCount,
    maxDonorWeight,
    treatedPreMean,
    syntheticPreMean,
    treatedPostMean,
    syntheticPostMean,
    attScm: mainEval.attGap,
    rmspePre: mainEval.rmspePre,
    rmspePost: mainEval.rmspePost,
    rmspeRatio: mainEval.rmspeRatio,
    preNrmse,
    prePeriodsOutsideRangeCount,
    outsideConvexHull,
    preFitPoor,
    syntheticSeries: mainEval.synth,
    gapSeries: mainEval.gap,
    trajectoryRows,
    trajectory: trajectoryRows,
    placeboUnits,
    placeboRank,
    pPlacebo,
    placeboSignificant,
    quasiExperimentValid,
    treatedUnitLabel,
    outcomeLabel,
    periodLabels,
    warningCodes,
    warningMessages,
    interpretation,
    nonCausalInterpretation: interpretation,
  };
}

export function buildSyntheticControlBooktabs(
  input: SyntheticControlInput,
): SyntheticControlResult {
  return computeSyntheticControlPlacebo(input);
}

/**
 * 从长表格式调查/区域追踪矩阵按（单元列 × 时期列）聚合提取平衡面板序列（同一单元-时期有多名受访者时取观测均值）。
 */
export function extractBalancedPanelFromSurveyRows(
  rows: readonly (readonly string[])[],
  unitCol: number,
  timeCol: number,
  outcomeCol: number,
  options?: {
    readonly missingCodes?: readonly string[];
    readonly treatedUnit?: string;
    readonly interventionTime?: number;
  },
): ExtractedBalancedPanel {
  const missingSet = new Set<string>((options?.missingCodes ?? []).map(c => String(c).trim()));
  const totalRows = rows.length;
  let missingRows = 0;
  let invalidRows = 0;
  let nValidRows = 0;

  // cellSums.get(unit).get(time) = { sum, count }
  const cellSums = new Map<string, Map<number, { sum: number; count: number }>>();
  const timeSet = new Set<number>();

  for (let r = 0; r < totalRows; r += 1) {
    const row = rows[r];
    const uRaw = (row?.[unitCol] ?? '').trim();
    const tRaw = (row?.[timeCol] ?? '').trim();
    const yRaw = (row?.[outcomeCol] ?? '').trim();

    if (!uRaw || !tRaw || !yRaw || missingSet.has(uRaw) || missingSet.has(tRaw) || missingSet.has(yRaw)) {
      missingRows += 1;
      continue;
    }
    const tNum = Number(tRaw);
    const yNum = Number(yRaw);
    if (!Number.isFinite(tNum) || !Number.isFinite(yNum)) {
      invalidRows += 1;
      continue;
    }
    const uClean = sanitizeAcademicText(uRaw, '');
    if (!uClean) {
      missingRows += 1;
      continue;
    }

    nValidRows += 1;
    timeSet.add(tNum);
    let unitMap = cellSums.get(uClean);
    if (!unitMap) {
      unitMap = new Map<number, { sum: number; count: number }>();
      cellSums.set(uClean, unitMap);
    }
    const cur = unitMap.get(tNum) ?? { sum: 0, count: 0 };
    cur.sum += yNum;
    cur.count += 1;
    unitMap.set(tNum, cur);
  }

  const periodValues = [...timeSet].sort((a, b) => a - b);
  if (periodValues.length < 5) {
    throw new Error(
      `合成控制法至少需要 5 个完整观测时期（干预前 >= 3 期且干预后 >= 2 期），当前时期列仅识别出 ${periodValues.length} 期。`,
    );
  }

  // Keep units observed across ALL periods (balanced panel without imputation)
  const balancedUnits: string[] = [];
  for (const [uName, uMap] of cellSums.entries()) {
    if (periodValues.every(tp => uMap.has(tp))) {
      balancedUnits.push(uName);
    }
  }
  balancedUnits.sort((a, b) => a.localeCompare(b, 'zh-CN'));

  if (balancedUnits.length < 4) {
    throw new Error(
      `在全部 ${periodValues.length} 个时期均有观测的平衡单元数仅为 ${balancedUnits.length} 个，合成控制法至少需要 4 个平衡单元（1 个试点单元 + 至少 3 个对照捐赠单元）。`,
    );
  }

  let treatedUnitIndex = 0;
  if (options?.treatedUnit && options.treatedUnit.trim()) {
    const targetName = sanitizeAcademicText(options.treatedUnit, '');
    const found = balancedUnits.indexOf(targetName);
    if (found < 0) {
      throw new Error(`指定的试点单元“${targetName}”不在完整平衡面板单元列表中。`);
    }
    treatedUnitIndex = found;
  }

  let prePeriodCount: number;
  if (isFiniteNum(options?.interventionTime)) {
    const idx = periodValues.findIndex(tp => tp >= (options!.interventionTime as number));
    if (idx < 3 || periodValues.length - idx < 2) {
      throw new Error(
        `政策介入起始期 ${options.interventionTime} 切分后需满足干预前 >= 3 期且干预后 >= 2 期。`,
      );
    }
    prePeriodCount = idx;
  } else {
    prePeriodCount = Math.max(3, Math.min(periodValues.length - 2, Math.ceil(periodValues.length * 0.6)));
  }

  const buildSeries = (uName: string): number[] => {
    const uMap = cellSums.get(uName)!;
    return periodValues.map(tp => {
      const cell = uMap.get(tp)!;
      return cell.sum / cell.count;
    });
  };

  const treatedUnitLabel = balancedUnits[treatedUnitIndex];
  const treatedSeries = buildSeries(treatedUnitLabel);
  const donorUnitLabels = balancedUnits.filter((_, idx) => idx !== treatedUnitIndex);
  const donorMatrix = donorUnitLabels.map(uName => buildSeries(uName));
  const periodLabels = periodValues.map(tp => `第${tp}期`);

  return {
    unitLabels: balancedUnits,
    periodValues,
    periodLabels,
    treatedUnitIndex,
    treatedUnitLabel,
    prePeriodCount,
    treatedSeries,
    donorMatrix,
    donorUnitLabels,
    nValidRows,
    totalRows,
    missingRows,
    invalidRows,
  };
}

// ============================================================================
// 3. 面向 QualityPanel.tsx 按需懒挂载 `[data-testid="fourway-mediation-strip"]` 的速览入口
// ============================================================================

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
 * 从调查数据表零抛错自动识别核心体验/评价自变量、中介变量与满意度结果变量，
 * 一站式返回 VanderWeele 四向分解（CDE / INT_ref / INT_med / PIE）占比及交互显著性核验速览。
 * 同时兼容 `(table, options)` 与 `(rows, headers, options)` 两种调用签名。
 */
export function computeQuickFourWayFromSurveyRows(
  tableOrRows: SurveyTableLike | readonly (readonly string[])[],
  headersOrOptions?: readonly string[] | QuickFourWaySurveyOptions,
  maybeOptions?: QuickFourWaySurveyOptions,
): QuickFourWaySurveySummary | null {
  let rows: readonly (readonly string[])[];
  let headers: readonly string[];
  let options: QuickFourWaySurveyOptions | undefined;

  if (
    tableOrRows &&
    typeof tableOrRows === 'object' &&
    !Array.isArray(tableOrRows) &&
    'rows' in tableOrRows &&
    'headers' in tableOrRows
  ) {
    rows = tableOrRows.rows;
    headers = tableOrRows.headers;
    const opt = (!Array.isArray(headersOrOptions) ? headersOrOptions : undefined) as
      | QuickFourWaySurveyOptions
      | undefined;
    options = {
      ...opt,
      columnLabels: opt?.columnLabels ?? tableOrRows.columnLabels,
    };
  } else if (Array.isArray(tableOrRows) && Array.isArray(headersOrOptions)) {
    rows = tableOrRows as readonly (readonly string[])[];
    headers = headersOrOptions as readonly string[];
    options = maybeOptions;
  } else {
    return null;
  }

  if (rows.length < 22 || headers.length < 3) return null;

  const missingSet = new Set<string>((options?.missingCodes ?? []).map(c => String(c).trim()));
  const colCount = headers.length;
  const labelOf = (idx: number): string => {
    const h = headers[idx] ?? `列${idx + 1}`;
    return sanitizeAcademicText(options?.columnLabels?.[h] ?? h, `变量${idx + 1}`);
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
    const rawH = (headers[c] ?? '').trim();
    const fullH = `${rawH} ${options?.columnLabels?.[rawH] ?? ''}`.trim();
    if (ID_OR_META_HEADER_RE.test(rawH) || ID_OR_META_HEADER_RE.test(fullH)) continue;
    if (validCounts[c] >= 20 && distinctSets[c].size >= 2) {
      usableCols.push(c);
    }
  }
  if (usableCols.length < 3) return null;

  // Prefer Likert / continuous columns (>= 3 distinct levels) for M and Y
  const scaleCols = usableCols.filter(c => distinctSets[c].size >= 3);
  if (scaleCols.length < 2) return null;

  const outcomeCol =
    options?.outcomeCol !== undefined && scaleCols.includes(options.outcomeCol)
      ? options.outcomeCol
      : scaleCols[scaleCols.length - 1];

  const mediatorCol =
    options?.mediatorCol !== undefined &&
    options.mediatorCol !== outcomeCol &&
    scaleCols.includes(options.mediatorCol)
      ? options.mediatorCol
      : (scaleCols.filter(c => c !== outcomeCol).slice(-1)[0] ?? -1);

  if (mediatorCol < 0) return null;

  const predictorCol =
    options?.predictorCol !== undefined &&
    options.predictorCol !== outcomeCol &&
    options.predictorCol !== mediatorCol &&
    usableCols.includes(options.predictorCol)
      ? options.predictorCol
      : (scaleCols.find(c => c !== outcomeCol && c !== mediatorCol) ??
        usableCols.find(c => c !== outcomeCol && c !== mediatorCol) ??
        -1);

  if (predictorCol < 0) return null;

  const covariateCols = (
    options?.covariateCols
      ? options.covariateCols.filter(
          c =>
            c !== predictorCol &&
            c !== mediatorCol &&
            c !== outcomeCol &&
            usableCols.includes(c),
        )
      : usableCols.filter(c => c !== predictorCol && c !== mediatorCol && c !== outcomeCol)
  ).slice(0, 2);

  try {
    const fourWay = computeVanderWeeleFourWayDecomposition({
      predictor: parsedCols[predictorCol],
      mediator: parsedCols[mediatorCol],
      outcome: parsedCols[outcomeCol],
      covariates: covariateCols.map(c => parsedCols[c]),
      seMode: options?.seMode ?? 'hc1',
      alpha: options?.alpha ?? FOURWAY_DEFAULT_ALPHA,
      predictorLabel: labelOf(predictorCol),
      mediatorLabel: labelOf(mediatorCol),
      outcomeLabel: labelOf(outcomeCol),
      covariateLabels: covariateCols.map(c => labelOf(c)),
    });

    const fmtShare = (comp: FourWayComponentEstimate): string =>
      fourWay.proportionReportable && comp.propOfTotal !== null
        ? `${(comp.propOfTotal * 100).toFixed(1)}%`
        : `幅值 ${(comp.absMagnitudeShare * 100).toFixed(1)}%`;

    const cdeBadgeText = `CDE = ${formatNum(fourWay.cde.estimate, 3)}（${fmtShare(fourWay.cde)}）`;
    const intRefBadgeText = `INT_ref = ${formatNum(fourWay.intRef.estimate, 3)}（${fmtShare(fourWay.intRef)}）`;
    const intMedBadgeText = `INT_med = ${formatNum(fourWay.intMed.estimate, 3)}（${fmtShare(fourWay.intMed)}）`;
    const pieBadgeText = `PIE = ${formatNum(fourWay.pie.estimate, 3)}（${fmtShare(fourWay.pie)}）`;
    const interactionBadgeText = fourWay.interactionSignificant
      ? `自变量×中介交互显著（${formatEmpiricalP(fourWay.pTheta3, true)}）`
      : `自变量×中介交互平稳（${formatEmpiricalP(fourWay.pTheta3, true)}）`;

    const summaryText = `四向机制“${labelOf(predictorCol)} → ${labelOf(mediatorCol)} → ${labelOf(outcomeCol)}”（n = ${fourWay.nValid}）：${cdeBadgeText}，${intRefBadgeText}，${intMedBadgeText}，${pieBadgeText}；${interactionBadgeText}。`;

    return {
      nValid: fourWay.nValid,
      predictorCol,
      mediatorCol,
      outcomeCol,
      covariateCols,
      predictorLabel: labelOf(predictorCol),
      mediatorLabel: labelOf(mediatorCol),
      outcomeLabel: labelOf(outcomeCol),
      fourWay,
      cdeBadgeText,
      intRefBadgeText,
      intMedBadgeText,
      pieBadgeText,
      interactionBadgeText,
      summaryText,
      booktabsMarkdown: fourWay.markdown,
    };
  } catch {
    return null;
  }
}

export const computeQuickFourwayFromSurveyRows = computeQuickFourWayFromSurveyRows;
export const computeQuickFourWayMediationFromSurveyRows = computeQuickFourWayFromSurveyRows;
