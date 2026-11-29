/**
 * 未观测混淆偏误边界（Oster δ）与多规格缩尾子样本稳健性编织引擎
 * （Grand-Finals Oster Proportional Selection Bounds & Winsorize/Subsample/Median Robustness Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性闭式矩阵与重加权迭代实现两大稳健性金标准：
 * 1. computeOsterSensitivityBounds（Oster 2019, JBES）：
 *    逐行剔除缺失值（零均值插补），在同一有效样本 n 上并行估计无控制基准模型 (β_0, R²_0) 与含控制变量模型 (β̃, R̃²)，
 *    按 R_max = min(1.0, 1.3 × R̃²)（支持自定义倍乘或显式上限）精确计算等比例选择偏误修正系数 β*(δ=1, R_max)、
 *    识别边界集与零效应击穿选择比阈值 δ*，按 |δ*| >= 1.00 且识别区间不跨零双重准则核验未观测混淆耐受度；
 * 2. computeWinsorizeSubsampleRobustness（四规格稳健性矩阵对照）：
 *    同屏对比 (1) 全样本基准规格、(2) 1%–99% 双侧线性分位缩尾规格、(3) 剔除极端作答耗时或高杠杆离群高信度子样本规格、
 *    (4) 分位数中位最小绝对偏差（LAD, τ = 0.50）稳健规格的核心效应量、95% 置信区间、Student's t、p 值（下限 p < 0.0001）、
 *    符号方向一致率与最大相对偏移幅度，杜绝无核验支撑的主观稳健性断言。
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

export const OSTER_DEFAULT_RMAX_MULTIPLIER = 1.3;
export const OSTER_DEFAULT_DELTA = 1.0;
export const OSTER_ROBUST_DELTA_THRESHOLD = 1.0;
export const OSTER_DELTA_CAP = 999.0;

export const OSTER_DELTA_BELOW_ONE_WARNING = 'OSTER_BREAKDOWN_DELTA_BELOW_ONE' as const;
export const OSTER_IDENTIFIED_SET_CROSSES_ZERO = 'OSTER_IDENTIFIED_SET_INCLUDES_ZERO' as const;
export const OSTER_WEAK_CONTROL_R2_SHIFT_WARNING = 'OSTER_WEAK_CONTROL_DELTA_R2' as const;

export const WINSORIZE_DEFAULT_LOWER_QUANTILE = 0.01;
export const WINSORIZE_DEFAULT_UPPER_QUANTILE = 0.99;
export const SUBSAMPLE_DURATION_LOWER_QUANTILE = 0.05;
export const SUBSAMPLE_DURATION_UPPER_QUANTILE = 0.95;
export const SUBSAMPLE_EXTREMITY_KEEP_QUANTILE = 0.90;
export const ROBUSTNESS_MAX_SHIFT_PCT_THRESHOLD = 50.0;

export const WINSORIZE_DIRECTION_FLIP_WARNING = 'ROBUSTNESS_SPEC_DIRECTION_FLIP' as const;
export const WINSORIZE_SIGNIFICANCE_LOSS_WARNING = 'ROBUSTNESS_SPEC_SIGNIFICANCE_ATTENUATED' as const;
export const WINSORIZE_LARGE_SHIFT_WARNING = 'ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT' as const;

export type OsterWarningCode =
  | typeof OSTER_DELTA_BELOW_ONE_WARNING
  | typeof OSTER_IDENTIFIED_SET_CROSSES_ZERO
  | typeof OSTER_WEAK_CONTROL_R2_SHIFT_WARNING;

export type WinsorizeWarningCode =
  | typeof WINSORIZE_DIRECTION_FLIP_WARNING
  | typeof WINSORIZE_SIGNIFICANCE_LOSS_WARNING
  | typeof WINSORIZE_LARGE_SHIFT_WARNING;

export type RobustnessSpecId =
  | 'baseline_full'
  | 'winsorized_1_99'
  | 'trimmed_high_reliability_subsample'
  | 'median_lad_regression';

export type SubsampleSelectionMode = 'duration_trimmed' | 'extremity_trimmed';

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

function round6(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Math.round(value * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * 确定性线性插值分位数（与 NumPy method='linear' 完全同构：idx = q * (n - 1)）。
 * 输入数组必须已按升序排列且非空。
 */
export function quantileLinear(sortedValues: readonly number[], q: number): number {
  const m = sortedValues.length;
  if (m === 0) {
    throw new Error('分位数计算要求输入序列至少包含 1 个有效数值。');
  }
  if (!(q >= 0 && q <= 1)) {
    throw new Error('分位数水平须处于 0 至 1 闭区间内。');
  }
  if (m === 1) return sortedValues[0];
  const pos = q * (m - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sortedValues[lo] + frac * (sortedValues[hi] - sortedValues[lo]);
}

export interface WinsorizedSeriesResult {
  values: number[];
  lowerBound: number;
  upperBound: number;
  clippedLowCount: number;
  clippedHighCount: number;
  skippedBinary: boolean;
}

/**
 * 双侧分位缩尾变换（Winsorize）：对二值虚拟变量（不同取值数 <= 2）自动保持原值免遭坍缩。
 */
export function winsorizeSeries(
  values: readonly number[],
  lowerQ = WINSORIZE_DEFAULT_LOWER_QUANTILE,
  upperQ = WINSORIZE_DEFAULT_UPPER_QUANTILE,
): WinsorizedSeriesResult {
  if (values.length === 0) {
    throw new Error('缩尾变换要求输入序列至少包含 1 个有效观测值。');
  }
  if (!(lowerQ >= 0 && upperQ <= 1 && lowerQ < upperQ && lowerQ <= 0.25 && upperQ >= 0.75)) {
    throw new Error('双侧缩尾分位点须满足下分位处于 0 至 0.25 且上分位处于 0.75 至 1.00 之间。');
  }

  const distinct = new Set<number>();
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    distinct.add(v);
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  if (distinct.size <= 2) {
    return {
      values: [...values],
      lowerBound: minVal,
      upperBound: maxVal,
      clippedLowCount: 0,
      clippedHighCount: 0,
      skippedBinary: true,
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const lo = quantileLinear(sorted, lowerQ);
  const hi = quantileLinear(sorted, upperQ);
  const out = new Array<number>(values.length);
  let clippedLowCount = 0;
  let clippedHighCount = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < lo - 1e-12) {
      out[i] = lo;
      clippedLowCount++;
    } else if (v > hi + 1e-12) {
      out[i] = hi;
      clippedHighCount++;
    } else {
      out[i] = v < lo ? lo : v > hi ? hi : v;
    }
  }

  return {
    values: out,
    lowerBound: lo,
    upperBound: hi,
    clippedLowCount,
    clippedHighCount,
    skippedBinary: false,
  };
}

// ============================================================================
// 确定性部分主元 Gauss–Jordan 求逆、标准化 Frisch–Waugh OLS 与 IRLS 中位数回归
// ============================================================================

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
    if (!(maxAbs > 1e-11)) return null;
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

interface CoreRegressionFit {
  sampleSize: number;
  df: number;
  intercept: number;
  beta: number;
  se: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  rSquared: number;
}

function fitCoreOlsModel(
  y: readonly number[],
  xCore: readonly number[],
  controls: readonly (readonly number[])[],
): CoreRegressionFit {
  const n = y.length;
  const kSlopes = 1 + controls.length;
  const df = n - (kSlopes + 1);
  if (df < 3) {
    throw new Error('样本自由度不足以稳健估计多元线性模型，请增加有效样本或精简控制变量数量。');
  }

  const allCols: readonly (readonly number[])[] = [xCore, ...controls];
  const means = new Array<number>(kSlopes);
  const sds = new Array<number>(kSlopes);
  for (let j = 0; j < kSlopes; j++) {
    const m = sampleMean(allCols[j]);
    const sd = sampleSd(allCols[j], m);
    if (!(sd > 1e-12)) {
      throw new Error(
        j === 0
          ? '核心解释变量在有效样本内无取值变异（方差为零），无法估计回归斜率。'
          : `第 ${j} 个控制变量在有效样本内无取值变异（方差为零），请移除常数列后重试。`,
      );
    }
    means[j] = m;
    sds[j] = sd;
  }

  const meanY = sampleMean(y);
  const sdY = sampleSd(y, meanY);
  if (!(sdY > 1e-12)) {
    throw new Error('因变量在有效样本内无取值变异（方差为零），无法执行稳健性回归检验。');
  }

  // Standardized centered predictors Z_{i,j} = (X_{i,j} - mean_j) / sd_j
  const zMat: number[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(kSlopes);
    for (let j = 0; j < kSlopes; j++) {
      row[j] = (allCols[j][i] - means[j]) / sds[j];
    }
    return row;
  });

  const ztz: number[][] = Array.from({ length: kSlopes }, () => new Array<number>(kSlopes).fill(0));
  const zty = new Array<number>(kSlopes).fill(0);
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const yc = y[i] - meanY;
    sst += yc * yc;
    const zRow = zMat[i];
    for (let a = 0; a < kSlopes; a++) {
      zty[a] += zRow[a] * yc;
      for (let b = a; b < kSlopes; b++) {
        ztz[a][b] += zRow[a] * zRow[b];
      }
    }
  }
  for (let a = 0; a < kSlopes; a++) {
    for (let b = 0; b < a; b++) {
      ztz[a][b] = ztz[b][a];
    }
  }

  const ztzInv = invertSymmetricMatrix(ztz);
  if (!ztzInv) {
    throw new Error('核心解释变量与控制变量之间存在完全多重共线性，请剔除高度重复的控制列。');
  }

  const gamma = new Array<number>(kSlopes).fill(0);
  for (let a = 0; a < kSlopes; a++) {
    let s = 0;
    for (let b = 0; b < kSlopes; b++) s += ztzInv[a][b] * zty[b];
    gamma[a] = s;
  }

  const slopes = gamma.map((g, j) => g / sds[j]);
  let intercept = meanY;
  for (let j = 0; j < kSlopes; j++) intercept -= slopes[j] * means[j];

  let ssr = 0;
  for (let i = 0; i < n; i++) {
    let pred = intercept;
    for (let j = 0; j < kSlopes; j++) pred += slopes[j] * allCols[j][i];
    const err = y[i] - pred;
    ssr += err * err;
  }

  const rSquared = sst > 1e-15 ? Math.max(0, Math.min(1, 1 - ssr / sst)) : 0;
  const sigma2 = Math.max(0, ssr / df);
  const varBetaCore = Math.max(0, (sigma2 * ztzInv[0][0]) / (sds[0] * sds[0]));
  const seCore = Math.sqrt(varBetaCore);
  const betaCore = slopes[0];
  const tStat = seCore > 1e-15 ? betaCore / seCore : 0;
  const pValue = seCore > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tStat), df))) : 1;
  const tCrit = tCritical(0.05, df);
  const halfWidth = tCrit * seCore;

  return {
    sampleSize: n,
    df,
    intercept,
    beta: betaCore,
    se: seCore,
    tStat,
    pValue,
    pFormatted: formatEmpiricalP(pValue, false),
    ciLower: betaCore - halfWidth,
    ciUpper: betaCore + halfWidth,
    rSquared,
  };
}

/**
 * 确定性迭代重加权最小二乘（IRLS）中位数回归（LAD, τ = 0.50, Koenker & Bassett 1978）。
 */
function fitCoreLadMedianModel(
  y: readonly number[],
  xCore: readonly number[],
  controls: readonly (readonly number[])[],
): CoreRegressionFit {
  const n = y.length;
  const kSlopes = 1 + controls.length;
  const kParams = kSlopes + 1;
  const df = n - kParams;
  if (df < 3) {
    throw new Error('样本自由度不足以估计中位数分位稳健回归，请增加有效样本容量。');
  }

  const olsInit = fitCoreOlsModel(y, xCore, controls);
  const allCols: readonly (readonly number[])[] = [xCore, ...controls];
  const means = allCols.map(c => sampleMean(c));
  const sds = allCols.map((c, j) => sampleSd(c, means[j]));
  const meanY = sampleMean(y);
  const sdY = sampleSd(y, meanY);

  // Design rows U_i = [1, z_{i,0}, ..., z_{i,kSlopes-1}] for centered y_c = y - meanY
  const uMat: number[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(kParams);
    row[0] = 1;
    for (let j = 0; j < kSlopes; j++) {
      row[j + 1] = (allCols[j][i] - means[j]) / sds[j];
    }
    return row;
  });
  const yCentered = y.map(v => v - meanY);

  // Initialize standardized theta from OLS
  let theta = new Array<number>(kParams).fill(0);
  const ztz: number[][] = Array.from({ length: kSlopes }, () => new Array<number>(kSlopes).fill(0));
  const zty = new Array<number>(kSlopes).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < kSlopes; a++) {
      zty[a] += uMat[i][a + 1] * yCentered[i];
      for (let b = a; b < kSlopes; b++) {
        ztz[a][b] += uMat[i][a + 1] * uMat[i][b + 1];
      }
    }
  }
  for (let a = 0; a < kSlopes; a++) {
    for (let b = 0; b < a; b++) ztz[a][b] = ztz[b][a];
  }
  const ztzInv = invertSymmetricMatrix(ztz);
  if (!ztzInv) {
    throw new Error('中位数稳健回归的设计矩阵存在完全多重共线性，请精简高度共线的控制列。');
  }
  for (let a = 0; a < kSlopes; a++) {
    let s = 0;
    for (let b = 0; b < kSlopes; b++) s += ztzInv[a][b] * zty[b];
    theta[a + 1] = s;
  }

  const eps = 1e-6 * Math.max(1, sdY);
  for (let iter = 0; iter < 100; iter++) {
    const rawWeights = new Array<number>(n);
    let weightSum = 0;
    for (let i = 0; i < n; i++) {
      let pred = 0;
      for (let k = 0; k < kParams; k++) pred += uMat[i][k] * theta[k];
      const absRes = Math.abs(yCentered[i] - pred);
      const w = 1 / Math.max(eps, absRes);
      rawWeights[i] = w;
      weightSum += w;
    }
    const wMean = weightSum / n;

    const utwu: number[][] = Array.from({ length: kParams }, () => new Array<number>(kParams).fill(0));
    const utwy = new Array<number>(kParams).fill(0);
    for (let i = 0; i < n; i++) {
      const wn = rawWeights[i] / wMean;
      const uRow = uMat[i];
      const wy = wn * yCentered[i];
      for (let a = 0; a < kParams; a++) {
        utwy[a] += uRow[a] * wy;
        for (let b = a; b < kParams; b++) {
          utwu[a][b] += wn * uRow[a] * uRow[b];
        }
      }
    }
    for (let a = 0; a < kParams; a++) {
      for (let b = 0; b < a; b++) utwu[a][b] = utwu[b][a];
    }

    const inv = invertSymmetricMatrix(utwu);
    if (!inv) break;

    const nextTheta = new Array<number>(kParams).fill(0);
    let maxDiff = 0;
    for (let a = 0; a < kParams; a++) {
      let s = 0;
      for (let b = 0; b < kParams; b++) s += inv[a][b] * utwy[b];
      nextTheta[a] = s;
      const diff = Math.abs(nextTheta[a] - theta[a]);
      if (diff > maxDiff) maxDiff = diff;
    }
    theta = nextTheta;
    if (maxDiff < 1e-8) break;
  }

  const slopes = new Array<number>(kSlopes);
  for (let j = 0; j < kSlopes; j++) slopes[j] = theta[j + 1] / sds[j];
  let intercept = meanY + theta[0];
  for (let j = 0; j < kSlopes; j++) intercept -= slopes[j] * means[j];

  const residuals = new Array<number>(n);
  let sumAbsRes = 0;
  let ssr = 0;
  for (let i = 0; i < n; i++) {
    let pred = intercept;
    for (let j = 0; j < kSlopes; j++) pred += slopes[j] * allCols[j][i];
    const e = y[i] - pred;
    residuals[i] = e;
    sumAbsRes += Math.abs(e);
    ssr += e * e;
  }

  const sortedY = [...y].sort((a, b) => a - b);
  const medianY = quantileLinear(sortedY, 0.5);
  let sumAbsTotal = 0;
  for (let i = 0; i < n; i++) sumAbsTotal += Math.abs(y[i] - medianY);
  const pseudoR1 = sumAbsTotal > 1e-15 ? Math.max(0, Math.min(1, 1 - sumAbsRes / sumAbsTotal)) : 0;

  // Koenker–Bassett (1978) asymptotic median regression SE with MAD sparsity scale
  const sortedRes = [...residuals].sort((a, b) => a - b);
  const medRes = quantileLinear(sortedRes, 0.5);
  const absDev = residuals.map(r => Math.abs(r - medRes)).sort((a, b) => a - b);
  const sigmaMad = 1.482602218505602 * quantileLinear(absDev, 0.5);
  const sigmaRmse = Math.sqrt(Math.max(0, ssr / df));
  const sigmaScale = sigmaMad > 1e-8 * sdY ? sigmaMad : Math.max(sigmaMad, 0.5 * sigmaRmse);
  const varBetaLad = Math.max(
    0,
    (Math.PI / 2) * sigmaScale * sigmaScale * (ztzInv[0][0] / (sds[0] * sds[0])) * (n / df),
  );
  const seLad = Math.sqrt(varBetaLad);
  const betaLad = Number.isFinite(slopes[0]) ? slopes[0] : olsInit.beta;
  const tStat = seLad > 1e-15 ? betaLad / seLad : 0;
  const pValue = seLad > 1e-15 ? Math.max(0, Math.min(1, tTwoSided(Math.abs(tStat), df))) : 1;
  const tCrit = tCritical(0.05, df);
  const halfWidth = tCrit * seLad;

  return {
    sampleSize: n,
    df,
    intercept,
    beta: betaLad,
    se: seLad,
    tStat,
    pValue,
    pFormatted: formatEmpiricalP(pValue, false),
    ciLower: betaLad - halfWidth,
    ciUpper: betaLad + halfWidth,
    rSquared: pseudoR1,
  };
}

// ============================================================================
// 1. Oster (2019) 未观测混淆偏误边界检验引擎
// ============================================================================

export interface OsterSensitivityBoundsInput {
  predictor: readonly (number | null | undefined)[];
  outcome: readonly (number | null | undefined)[];
  controls: readonly (readonly (number | null | undefined)[])[];
  predictorLabel?: string;
  outcomeLabel?: string;
  controlLabels?: readonly string[];
  /** 默认 1.3，即 Oster (2019) 推荐 R_max = min(1.0, 1.3 * R̃²)。 */
  rMaxMultiplier?: number;
  /** 可选显式覆盖 R_max 上限（取值区间 (R̃², 1.0]）。 */
  rMaxOverride?: number;
  /** 默认 δ = 1.0（未观测混淆与已观测控制变量具有等比例选择强度）。 */
  deltaBenchmark?: number;
  /** 零效应击穿比安全线，默认 |δ*| >= 1.00。 */
  deltaThreshold?: number;
  caption?: string;
  label?: string;
}

export interface OsterModelSummary {
  beta: number;
  se: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  rSquared: number;
  df: number;
}

export interface OsterDeltaCurvePoint {
  delta: number;
  betaStar: number;
}

export interface OsterRMaxGridPoint {
  multiplier: number;
  rMax: number;
  betaStarAtDeltaOne: number;
  deltaStar: number;
}

export interface OsterSensitivityBoundsResult extends EmpiricalBooktabsExhibit {
  warningCodes: OsterWarningCode[];
  predictorName: string;
  outcomeName: string;
  controlNames: string[];
  totalCount: number;
  n: number;
  excludedCount: number;
  uncontrolledModel: OsterModelSummary;
  controlledModel: OsterModelSummary;
  rMaxMultiplier: number;
  rMax: number;
  deltaBenchmark: number;
  deltaThreshold: number;
  betaShiftObs: number;
  rSquaredShiftObs: number;
  rSquaredGapUnobs: number;
  betaStar: number;
  deltaStar: number;
  absDeltaStar: number;
  unboundedDelta: boolean;
  identifiedSet: [number, number];
  excludesZero: boolean;
  passesDeltaThreshold: boolean;
  robustnessPassed: boolean;
  deltaCurve: OsterDeltaCurvePoint[];
  rMaxGrid: OsterRMaxGridPoint[];
  nonCausalInterpretation: string;
}

export function computeOsterSensitivityBounds(
  input: OsterSensitivityBoundsInput,
): OsterSensitivityBoundsResult {
  if (!input || !Array.isArray(input.predictor) || !Array.isArray(input.outcome)) {
    throw new Error('未观测混淆偏误边界检验要求传入有效的核心解释变量与因变量数组。');
  }
  if (!Array.isArray(input.controls) || input.controls.length < 1 || input.controls.length > 25) {
    throw new Error('未观测混淆偏误边界检验须提供 1 至 25 个已观测控制变量列以校准系数与决定系数移动。');
  }

  const totalCount = input.predictor.length;
  if (input.outcome.length !== totalCount) {
    throw new Error('核心解释变量与因变量的样本总行数不一致，请核查输入数据对齐情况。');
  }
  for (let j = 0; j < input.controls.length; j++) {
    const col = input.controls[j];
    if (!Array.isArray(col) || col.length !== totalCount) {
      throw new Error(`第 ${j + 1} 个控制变量的样本行数与主数据表不一致。`);
    }
  }

  const rMaxMultiplier = input.rMaxMultiplier ?? OSTER_DEFAULT_RMAX_MULTIPLIER;
  if (!Number.isFinite(rMaxMultiplier) || rMaxMultiplier <= 1.0 || rMaxMultiplier > 3.0) {
    throw new Error('最大可解释方差倍乘系数须大于 1.00 且不超过 3.00（推荐值为 1.30）。');
  }
  const deltaBenchmark = input.deltaBenchmark ?? OSTER_DEFAULT_DELTA;
  if (!Number.isFinite(deltaBenchmark) || deltaBenchmark <= 0 || deltaBenchmark > 5.0) {
    throw new Error('比例选择基准参数 δ 须处于 0（不含）至 5.00 之间（推荐值为 1.00）。');
  }
  const deltaThreshold = input.deltaThreshold ?? OSTER_ROBUST_DELTA_THRESHOLD;
  if (!Number.isFinite(deltaThreshold) || deltaThreshold <= 0 || deltaThreshold > 5.0) {
    throw new Error('击穿选择比安全阈值须处于 0（不含）至 5.00 之间（标准安全线为 1.00）。');
  }

  const predictorName = cleanText(input.predictorLabel, '核心解释变量');
  const outcomeName = cleanText(input.outcomeLabel, '核心结果变量');
  const pCount = input.controls.length;
  const controlNames = Array.from({ length: pCount }, (_, j) =>
    cleanText(input.controlLabels?.[j], `控制变量${j + 1}`),
  );

  // Strict row-wise complete-case screening (zero mean imputation)
  const xValid: number[] = [];
  const yValid: number[] = [];
  const wValid: number[][] = Array.from({ length: pCount }, () => []);

  for (let i = 0; i < totalCount; i++) {
    const xv = input.predictor[i];
    const yv = input.outcome[i];
    if (!isValidNumber(xv) || !isValidNumber(yv)) continue;
    let ok = true;
    for (let j = 0; j < pCount; j++) {
      if (!isValidNumber(input.controls[j][i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    xValid.push(xv);
    yValid.push(yv);
    for (let j = 0; j < pCount; j++) {
      wValid[j].push(input.controls[j][i] as number);
    }
  }

  const n = xValid.length;
  const minRequired = Math.max(15, pCount + 6);
  if (n < minRequired) {
    throw new Error(
      `逐行剔除缺失值后完整案例数 n = ${n}，低于未观测混淆边界检验所需的最低样本量（至少 ${minRequired} 行完整记录）。`,
    );
  }
  const excludedCount = totalCount - n;

  const unctrl = fitCoreOlsModel(yValid, xValid, []);
  const ctrl = fitCoreOlsModel(yValid, xValid, wValid);

  const betaZero = unctrl.beta;
  const r2Zero = unctrl.rSquared;
  const betaTilde = ctrl.beta;
  const r2Tilde = Math.max(r2Zero, ctrl.rSquared);

  let rMax: number;
  if (input.rMaxOverride !== undefined) {
    if (!Number.isFinite(input.rMaxOverride) || input.rMaxOverride < r2Tilde || input.rMaxOverride > 1.0) {
      throw new Error('显式指定的最大可解释方差上限 R_max 须不低于受控模型 R̃² 且不超过 1.00。');
    }
    rMax = Math.min(1.0, Math.max(r2Tilde, input.rMaxOverride));
  } else {
    rMax = Math.min(1.0, rMaxMultiplier * r2Tilde);
  }

  const betaShiftObs = betaZero - betaTilde;
  const rSquaredShiftObs = Math.max(0, r2Tilde - r2Zero);
  const rSquaredGapUnobs = Math.max(0, rMax - r2Tilde);

  const warnings: string[] = [];
  const warningCodes: OsterWarningCode[] = [];

  if (rSquaredShiftObs < 1e-4) {
    warningCodes.push(OSTER_WEAK_CONTROL_R2_SHIFT_WARNING);
    warnings.push(
      `引入控制变量组后决定系数增量 ΔR² = ${rSquaredShiftObs.toFixed(4)} 偏小，Oster 比例选择外推对分母微扰较为敏感，建议纳入对“${outcomeName}”具有实质解释力的协变量。`,
    );
  }

  const evalBetaStarAt = (deltaVal: number, targetRMax: number): number => {
    const unobsGap = Math.max(0, targetRMax - r2Tilde);
    if (unobsGap <= 1e-12 || Math.abs(betaShiftObs) <= 1e-12) {
      return betaTilde;
    }
    const denom = Math.max(1e-12, rSquaredShiftObs);
    return betaTilde - deltaVal * betaShiftObs * (unobsGap / denom);
  };

  const evalDeltaStarAt = (targetRMax: number): { deltaStar: number; unbounded: boolean } => {
    const unobsGap = Math.max(0, targetRMax - r2Tilde);
    const denom = betaShiftObs * unobsGap;
    const numer = betaTilde * rSquaredShiftObs;
    if (Math.abs(betaTilde) <= 1e-12) {
      return { deltaStar: 0, unbounded: false };
    }
    if (Math.abs(denom) <= 1e-12) {
      return { deltaStar: OSTER_DELTA_CAP, unbounded: true };
    }
    const raw = numer / denom;
    if (!Number.isFinite(raw) || Math.abs(raw) >= OSTER_DELTA_CAP) {
      return {
        deltaStar: raw < 0 ? -OSTER_DELTA_CAP : OSTER_DELTA_CAP,
        unbounded: true,
      };
    }
    return { deltaStar: raw, unbounded: false };
  };

  const betaStar = evalBetaStarAt(deltaBenchmark, rMax);
  const { deltaStar, unbounded: unboundedDelta } = evalDeltaStarAt(rMax);
  const absDeltaStar = Math.abs(deltaStar);

  const identifiedSet: [number, number] = [
    Math.min(betaTilde, betaStar),
    Math.max(betaTilde, betaStar),
  ];
  const excludesZero =
    Math.abs(betaTilde) > 1e-12 &&
    Math.abs(betaStar) > 1e-12 &&
    Math.sign(betaTilde) === Math.sign(betaStar);
  const passesDeltaThreshold = absDeltaStar >= deltaThreshold - 1e-9;
  const robustnessPassed = passesDeltaThreshold && excludesZero;

  if (!passesDeltaThreshold) {
    warningCodes.push(OSTER_DELTA_BELOW_ONE_WARNING);
    warnings.push(
      `零效应击穿选择比 |δ*| = ${absDeltaStar.toFixed(3)} 低于 ${deltaThreshold.toFixed(2)} 安全线，表明若未观测因素的选择强度达到已观测控制变量的 ${(absDeltaStar * 100).toFixed(1)}%，核心估计系数可能衰减至零，正文须诚实披露遗漏变量敏感边界。`,
    );
  }
  if (!excludesZero) {
    warningCodes.push(OSTER_IDENTIFIED_SET_CROSSES_ZERO);
    warnings.push(
      `偏误修正识别区间（${formatIntervalText(identifiedSet[0], identifiedSet[1], 4)}）跨越零值，核心关联方向对潜在未观测混淆较为敏感，不宜断言结论不受遗漏变量干扰。`,
    );
  }

  const deltaPoints = [0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0];
  const deltaCurve: OsterDeltaCurvePoint[] = deltaPoints.map(d => ({
    delta: d,
    betaStar: round6(evalBetaStarAt(d, rMax)),
  }));

  const gridMultipliers = [1.1, 1.2, 1.3, 1.5, 2.0];
  const rMaxGrid: OsterRMaxGridPoint[] = gridMultipliers.map(mult => {
    const rm = Math.min(1.0, mult * r2Tilde);
    return {
      multiplier: mult,
      rMax: round6(rm),
      betaStarAtDeltaOne: round6(evalBetaStarAt(1.0, rm)),
      deltaStar: round6(evalDeltaStarAt(rm).deltaStar),
    };
  });

  const uncontrolledModel: OsterModelSummary = {
    beta: unctrl.beta,
    se: unctrl.se,
    tStat: unctrl.tStat,
    pValue: unctrl.pValue,
    pFormatted: unctrl.pFormatted,
    ciLower: unctrl.ciLower,
    ciUpper: unctrl.ciUpper,
    rSquared: r2Zero,
    df: unctrl.df,
  };
  const controlledModel: OsterModelSummary = {
    beta: ctrl.beta,
    se: ctrl.se,
    tStat: ctrl.tStat,
    pValue: ctrl.pValue,
    pFormatted: ctrl.pFormatted,
    ciLower: ctrl.ciLower,
    ciUpper: ctrl.ciUpper,
    rSquared: r2Tilde,
    df: ctrl.df,
  };

  const deltaDisplay = unboundedDelta
    ? `>${OSTER_DELTA_CAP.toFixed(0)}（未发生同向衰减）`
    : formatSigned(deltaStar, 3);
  const absDeltaDisplay = unboundedDelta ? `>${OSTER_DELTA_CAP.toFixed(0)}` : absDeltaStar.toFixed(3);

  const caption = cleanText(
    input.caption,
    `“${predictorName}”对“${outcomeName}”的 Oster 未观测混淆偏误边界与选择比阈值检验表`,
  );
  const headers = [
    '模型规格与稳健边界指标',
    '效应估计 / 边界值',
    '标准误 / 区间范围',
    "Student's t / 判据",
    '显著性 p 值',
    '决定系数 R² / 参数设定',
    '稳健性诊断结论',
  ];

  const rows: string[][] = [
    [
      '无控制变量基准回归（β_0, R²_0）',
      formatSigned(betaZero, 4),
      `SE = ${unctrl.se.toFixed(4)}`,
      `Student's t = ${formatSigned(unctrl.tStat, 2)}`,
      unctrl.pFormatted,
      `R²_0 = ${r2Zero.toFixed(4)}`,
      '未纳入协变量毛关联基准',
    ],
    [
      `纳入 ${pCount} 项控制变量受控回归（β̃, R̃²）`,
      formatSigned(betaTilde, 4),
      `SE = ${ctrl.se.toFixed(4)}`,
      `Student's t = ${formatSigned(ctrl.tStat, 2)}`,
      ctrl.pFormatted,
      `R̃² = ${r2Tilde.toFixed(4)}`,
      `系数偏移 Δβ = ${formatSigned(betaShiftObs, 4)}，ΔR² = ${rSquaredShiftObs.toFixed(4)}`,
    ],
    [
      `偏误修正系数 β*(δ=${deltaBenchmark.toFixed(2)}, R_max)`,
      formatSigned(betaStar, 4),
      `识别集：${formatIntervalText(identifiedSet[0], identifiedSet[1], 4)}`,
      excludesZero ? '识别区间不跨零' : '识别区间跨越零值',
      '—',
      `R_max = ${rMax.toFixed(4)}（${rMaxMultiplier.toFixed(2)}×R̃² 上限封顶 1.00）`,
      excludesZero ? '等比例未观测混淆下效应符号保持一致' : '等比例未观测混淆下效应方向发生反转或归零',
    ],
    [
      '零效应击穿选择比阈值 δ*（|δ*| 核验）',
      deltaDisplay,
      `|δ*| = ${absDeltaDisplay}`,
      `安全线 |δ*| >= ${deltaThreshold.toFixed(2)}`,
      '—',
      `完整样本 n = ${n}`,
      robustnessPassed
        ? '通过 Oster (2019) 未观测混淆稳健性核验'
        : '未达稳健安全线，须审慎界定遗漏变量外推边界',
    ],
  ];

  const verdictSentence = robustnessPassed
    ? `识别区间（${formatIntervalText(identifiedSet[0], identifiedSet[1], 4)}）严格排斥零值且 |δ*| = ${absDeltaDisplay} >= ${deltaThreshold.toFixed(2)}，表明潜在未观测混淆需达到已观测控制变量选择强度的 ${absDeltaDisplay} 倍以上方可将核心关联完全抵消，受控估计具有较强的遗漏变量耐受度`
    : `识别区间为 ${formatIntervalText(identifiedSet[0], identifiedSet[1], 4)}，|δ*| = ${absDeltaDisplay}（对比安全线 ${deltaThreshold.toFixed(2)}），提示核心估计对潜在未观测混杂因素仍具一定敏感性，解读时须结合研究情境审慎保留横截面遗漏变量边界`;

  const nonCausalInterpretation = cleanText(
    `基于完整有效样本 n = ${n} 的 Oster (2019) 比例选择敏感性核验显示，“${predictorName}”对“${outcomeName}”的无控制基准系数为 β_0 = ${formatSigned(betaZero, 4)}（R²_0 = ${r2Zero.toFixed(4)}），纳入 ${controlNames.join('、')} 共 ${pCount} 项控制变量后系数收敛至 β̃ = ${formatSigned(betaTilde, 4)}（Student's t = ${formatSigned(ctrl.tStat, 2)}，${formatEmpiricalP(ctrl.pValue, true)}，R̃² = ${r2Tilde.toFixed(4)}）。在 R_max = ${rMax.toFixed(4)} 与等比例选择 δ = ${deltaBenchmark.toFixed(2)} 设定下，偏误修正系数为 β* = ${formatSigned(betaStar, 4)}，${verdictSentence}。上述边界检验用于量化观测协变量以外的混杂偏误弹性，不等同于随机对照实验因果识别。`,
    '',
  );

  const note = cleanText(
    `注：完整案例有效样本 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}；受控模型纳入控制变量：${controlNames.join('、')}；遵循 Oster (2019, JBES) 比例选择框架设定 R_max = min(1.00, ${rMaxMultiplier.toFixed(2)} × R̃²) = ${rMax.toFixed(4)}，安全判据为 |δ*| >= ${deltaThreshold.toFixed(2)} 且识别区间（β̃ 至 β*）不跨越零值；极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:oster-sensitivity-bounds'),
    warnings,
    warningCodes,
    predictorName,
    outcomeName,
    controlNames,
    totalCount,
    n,
    excludedCount,
    uncontrolledModel,
    controlledModel,
    rMaxMultiplier,
    rMax,
    deltaBenchmark,
    deltaThreshold,
    betaShiftObs,
    rSquaredShiftObs,
    rSquaredGapUnobs,
    betaStar,
    deltaStar,
    absDeltaStar,
    unboundedDelta,
    identifiedSet,
    excludesZero,
    passesDeltaThreshold,
    robustnessPassed,
    deltaCurve,
    rMaxGrid,
    nonCausalInterpretation,
  };
}

export function buildOsterSensitivityBoundsBooktabs(
  input: OsterSensitivityBoundsInput,
): OsterSensitivityBoundsResult {
  return computeOsterSensitivityBounds(input);
}

// ============================================================================
// 2. 四规格稳健性矩阵对照引擎（全样本 vs 1%-99% 缩尾 vs 高信度净子样本 vs 分位数中位回归）
// ============================================================================

export interface WinsorizeSubsampleRobustnessInput {
  predictor: readonly (number | null | undefined)[];
  outcome: readonly (number | null | undefined)[];
  controls?: readonly (readonly (number | null | undefined)[])[];
  /** 可选作答耗时或注意力质量列（传入时第 3 规格按 5%–95% 分位剔除过快刷题与超长挂机样本）。 */
  duration?: readonly (number | null | undefined)[];
  predictorLabel?: string;
  outcomeLabel?: string;
  controlLabels?: readonly string[];
  durationLabel?: string;
  /** 默认 0.01（1% 下分位缩尾）。 */
  winsorizeLowerQuantile?: number;
  /** 默认 0.99（99% 上分位缩尾）。 */
  winsorizeUpperQuantile?: number;
  /** 默认 0.05（作答耗时下 5% 裁剪线）。 */
  durationLowerQuantile?: number;
  /** 默认 0.95（作答耗时上 95% 裁剪线）。 */
  durationUpperQuantile?: number;
  caption?: string;
  label?: string;
}

export interface RobustnessSpecificationRow {
  id: RobustnessSpecId;
  specNumber: 1 | 2 | 3 | 4;
  label: string;
  estimatorLabel: string;
  sampleSize: number;
  beta: number;
  se: number;
  ciLower: number;
  ciUpper: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  fitStatistic: number;
  fitLabel: string;
  directionAligned: boolean;
  significantAt005: boolean;
  relativeShiftPct: number;
}

export interface WinsorizeClippedSummary {
  predictorClippedLow: number;
  predictorClippedHigh: number;
  outcomeClippedLow: number;
  outcomeClippedHigh: number;
  predictorBounds: [number, number];
  outcomeBounds: [number, number];
}

export interface WinsorizeSubsampleRobustnessResult extends EmpiricalBooktabsExhibit {
  warningCodes: WinsorizeWarningCode[];
  predictorName: string;
  outcomeName: string;
  controlNames: string[];
  durationName: string | null;
  totalCount: number;
  n: number;
  excludedCount: number;
  winsorizeLowerQuantile: number;
  winsorizeUpperQuantile: number;
  subsampleMode: SubsampleSelectionMode;
  subsampleRetainedCount: number;
  specifications: [
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
  ];
  baselineBeta: number;
  directionConsistentCount: number;
  directionConsistencyRate: number;
  significanceConsistentCount: number;
  significanceConsistencyRate: number;
  maxRelativeShiftPct: number;
  allDirectionsConsistent: boolean;
  robustnessPassed: boolean;
  clippedSummary: WinsorizeClippedSummary;
  nonCausalInterpretation: string;
}

export function computeWinsorizeSubsampleRobustness(
  input: WinsorizeSubsampleRobustnessInput,
): WinsorizeSubsampleRobustnessResult {
  if (!input || !Array.isArray(input.predictor) || !Array.isArray(input.outcome)) {
    throw new Error('多规格稳健性矩阵检验要求传入有效的核心解释变量与因变量数组。');
  }

  const totalCount = input.predictor.length;
  if (input.outcome.length !== totalCount) {
    throw new Error('核心解释变量与因变量的样本总行数不一致，请核查数据表列对齐情况。');
  }

  const rawControls = input.controls ?? [];
  if (rawControls.length > 25) {
    throw new Error('多规格稳健性检验最多支持同时纳入 25 个控制变量列。');
  }
  for (let j = 0; j < rawControls.length; j++) {
    const col = rawControls[j];
    if (!Array.isArray(col) || col.length !== totalCount) {
      throw new Error(`第 ${j + 1} 个控制变量的样本行数与主数据表不一致。`);
    }
  }
  if (input.duration !== undefined) {
    if (!Array.isArray(input.duration) || input.duration.length !== totalCount) {
      throw new Error('作答耗时列的样本行数须与核心变量总行数保持一致。');
    }
  }

  const winLo = input.winsorizeLowerQuantile ?? WINSORIZE_DEFAULT_LOWER_QUANTILE;
  const winHi = input.winsorizeUpperQuantile ?? WINSORIZE_DEFAULT_UPPER_QUANTILE;
  if (!(winLo > 0 && winHi < 1 && winLo < winHi && winLo <= 0.20 && winHi >= 0.80)) {
    throw new Error('缩尾分位点须处于 (0, 0.20] 与 [0.80, 1) 区间内（标准设定为 0.01 与 0.99）。');
  }

  const durLo = input.durationLowerQuantile ?? SUBSAMPLE_DURATION_LOWER_QUANTILE;
  const durHi = input.durationUpperQuantile ?? SUBSAMPLE_DURATION_UPPER_QUANTILE;
  if (!(durLo >= 0 && durHi <= 1 && durLo < durHi && durLo <= 0.25 && durHi >= 0.75)) {
    throw new Error('高信度子样本作答耗时裁剪分位须处于 [0, 0.25] 与 [0.75, 1] 区间内（推荐值为 0.05 与 0.95）。');
  }

  const predictorName = cleanText(input.predictorLabel, '核心解释变量');
  const outcomeName = cleanText(input.outcomeLabel, '核心结果变量');
  const pCount = rawControls.length;
  const controlNames = Array.from({ length: pCount }, (_, j) =>
    cleanText(input.controlLabels?.[j], `控制变量${j + 1}`),
  );
  const durationName = input.duration ? cleanText(input.durationLabel, '作答耗时') : null;

  // Row-wise complete-case screening on (predictor, outcome, controls)
  const xValid: number[] = [];
  const yValid: number[] = [];
  const wValid: number[][] = Array.from({ length: pCount }, () => []);
  const durAtValid: (number | null)[] = [];

  for (let i = 0; i < totalCount; i++) {
    const xv = input.predictor[i];
    const yv = input.outcome[i];
    if (!isValidNumber(xv) || !isValidNumber(yv)) continue;
    let ok = true;
    for (let j = 0; j < pCount; j++) {
      if (!isValidNumber(rawControls[j][i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    xValid.push(xv);
    yValid.push(yv);
    for (let j = 0; j < pCount; j++) {
      wValid[j].push(rawControls[j][i] as number);
    }
    const dv = input.duration ? input.duration[i] : null;
    durAtValid.push(isValidNumber(dv) ? dv : null);
  }

  const n = xValid.length;
  const minRequired = Math.max(20, pCount + 8);
  if (n < minRequired) {
    throw new Error(
      `逐行剔除缺失值后完整案例数 n = ${n}，低于四规格稳健性对照所需的最低样本量（至少 ${minRequired} 行完整记录）。`,
    );
  }
  const excludedCount = totalCount - n;

  // Spec 1: Full-sample baseline OLS
  const fit1 = fitCoreOlsModel(yValid, xValid, wValid);

  // Spec 2: 1%-99% two-sided linear-quantile Winsorized OLS
  const xWin = winsorizeSeries(xValid, winLo, winHi);
  const yWin = winsorizeSeries(yValid, winLo, winHi);
  const wWin = wValid.map(col => winsorizeSeries(col, winLo, winHi).values);
  const fit2 = fitCoreOlsModel(yWin.values, xWin.values, wWin);

  // Spec 3: High-reliability trimmed subsample OLS
  const finiteDurIndices: number[] = [];
  const finiteDurValues: number[] = [];
  if (input.duration) {
    for (let i = 0; i < n; i++) {
      const dv = durAtValid[i];
      if (dv !== null) {
        finiteDurIndices.push(i);
        finiteDurValues.push(dv);
      }
    }
  }

  let subsampleMode: SubsampleSelectionMode;
  const subIndices: number[] = [];
  const minSubRequired = Math.max(12, pCount + 6);

  if (input.duration && finiteDurValues.length >= minSubRequired) {
    subsampleMode = 'duration_trimmed';
    const sortedDur = [...finiteDurValues].sort((a, b) => a - b);
    const dLo = quantileLinear(sortedDur, durLo);
    const dHi = quantileLinear(sortedDur, durHi);
    for (let k = 0; k < finiteDurIndices.length; k++) {
      const dv = finiteDurValues[k];
      if (dv >= dLo - 1e-12 && dv <= dHi + 1e-12) {
        subIndices.push(finiteDurIndices[k]);
      }
    }
  } else {
    subsampleMode = 'extremity_trimmed';
    const mx = sampleMean(xValid);
    const sx = Math.max(1e-12, sampleSd(xValid, mx));
    const my = sampleMean(yValid);
    const sy = Math.max(1e-12, sampleSd(yValid, my));
    const scores = xValid.map((xv, i) => Math.abs(xv - mx) / sx + Math.abs(yValid[i] - my) / sy);
    const sortedScores = [...scores].sort((a, b) => a - b);
    const cutoff = quantileLinear(sortedScores, SUBSAMPLE_EXTREMITY_KEEP_QUANTILE);
    for (let i = 0; i < n; i++) {
      if (scores[i] <= cutoff + 1e-12) subIndices.push(i);
    }
  }

  if (subIndices.length < minSubRequired) {
    throw new Error('剔除极端作答样本后净子样本容量过小，无法稳健估计第 3 规格参数。');
  }

  const xSub = subIndices.map(idx => xValid[idx]);
  const ySub = subIndices.map(idx => yValid[idx]);
  const wSub = wValid
    .map(col => subIndices.map(idx => col[idx]))
    .filter(col => sampleSd(col) > 1e-12);
  const fit3 = fitCoreOlsModel(ySub, xSub, wSub);

  // Spec 4: Quantile Median (LAD, tau = 0.50) IRLS regression
  const fit4 = fitCoreLadMedianModel(yValid, xValid, wValid);

  const baseBeta = fit1.beta;
  const baseSign = Math.abs(baseBeta) <= 1e-12 ? 0 : Math.sign(baseBeta);
  const baseSig = fit1.pValue < 0.05;

  const buildSpecRow = (
    id: RobustnessSpecId,
    specNumber: 1 | 2 | 3 | 4,
    label: string,
    estimatorLabel: string,
    fit: CoreRegressionFit,
    fitLabel: string,
  ): RobustnessSpecificationRow => {
    const curSign = Math.abs(fit.beta) <= 1e-12 ? 0 : Math.sign(fit.beta);
    const directionAligned = baseSign === 0 ? curSign === 0 : curSign === baseSign;
    const significantAt005 = fit.pValue < 0.05;
    const relativeShiftPct =
      specNumber === 1
        ? 0
        : (Math.abs(fit.beta - baseBeta) / Math.max(Math.abs(baseBeta), 1e-8)) * 100;
    return {
      id,
      specNumber,
      label,
      estimatorLabel,
      sampleSize: fit.sampleSize,
      beta: fit.beta,
      se: fit.se,
      ciLower: fit.ciLower,
      ciUpper: fit.ciUpper,
      tStat: fit.tStat,
      pValue: fit.pValue,
      pFormatted: fit.pFormatted,
      fitStatistic: fit.rSquared,
      fitLabel,
      directionAligned,
      significantAt005,
      relativeShiftPct,
    };
  };

  const winLoPct = Math.round(winLo * 100);
  const winHiPct = Math.round(winHi * 100);
  const subLabel =
    subsampleMode === 'duration_trimmed'
      ? `剔除极端作答耗时高信度子样本规格`
      : `剔除极端高杠杆离群高信度子样本规格`;

  const specifications: [
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
    RobustnessSpecificationRow,
  ] = [
    buildSpecRow('baseline_full', 1, '全样本基准规格', '普通最小二乘（OLS）', fit1, `R² = ${fit1.rSquared.toFixed(4)}`),
    buildSpecRow(
      'winsorized_1_99',
      2,
      `${winLoPct}%–${winHiPct}% 双侧缩尾规格`,
      '双侧分位缩尾（Winsorize OLS）',
      fit2,
      `R² = ${fit2.rSquared.toFixed(4)}`,
    ),
    buildSpecRow(
      'trimmed_high_reliability_subsample',
      3,
      subLabel,
      subsampleMode === 'duration_trimmed'
        ? `${Math.round(durLo * 100)}%–${Math.round(durHi * 100)}% 耗时净样本（OLS）`
        : '中部 90% 高一致净样本（OLS）',
      fit3,
      `R² = ${fit3.rSquared.toFixed(4)}`,
    ),
    buildSpecRow(
      'median_lad_regression',
      4,
      '分位数中位稳健规格',
      '中位数最小绝对偏差（LAD, τ=0.50）',
      fit4,
      `Pseudo-R¹ = ${fit4.rSquared.toFixed(4)}`,
    ),
  ];

  const directionConsistentCount = specifications.filter(s => s.directionAligned).length;
  const directionConsistencyRate = directionConsistentCount / 4;
  const significanceConsistentCount = specifications.filter(s => s.significantAt005 === baseSig).length;
  const significanceConsistencyRate = significanceConsistentCount / 4;
  const maxRelativeShiftPct = Math.max(
    specifications[1].relativeShiftPct,
    specifications[2].relativeShiftPct,
    specifications[3].relativeShiftPct,
  );
  const allDirectionsConsistent = directionConsistentCount === 4;
  const robustnessPassed =
    allDirectionsConsistent &&
    (!baseSig || significanceConsistencyRate >= 0.75) &&
    maxRelativeShiftPct <= ROBUSTNESS_MAX_SHIFT_PCT_THRESHOLD;

  const warnings: string[] = [];
  const warningCodes: WinsorizeWarningCode[] = [];

  if (!allDirectionsConsistent) {
    warningCodes.push(WINSORIZE_DIRECTION_FLIP_WARNING);
    warnings.push(
      `四规格对照中核心效应符号方向一致率为 ${(directionConsistencyRate * 100).toFixed(1)}%（${directionConsistentCount}/4），在缩尾或中位数稳健估计下出现方向翻转，提示基准结论受少数极端样本驱动风险较高。`,
    );
  }
  if (baseSig && significanceConsistencyRate < 0.75) {
    warningCodes.push(WINSORIZE_SIGNIFICANCE_LOSS_WARNING);
    warnings.push(
      `全样本基准模型在 0.05 水平显著，但替代稳健规格中显著性保持率仅为 ${(significanceConsistencyRate * 100).toFixed(1)}%（${significanceConsistentCount}/4），正文应诚实报告效应在极端值压缩后的衰减情形。`,
    );
  }
  if (maxRelativeShiftPct > ROBUSTNESS_MAX_SHIFT_PCT_THRESHOLD) {
    warningCodes.push(WINSORIZE_LARGE_SHIFT_WARNING);
    warnings.push(
      `替代稳健规格相对全样本基准的最大系数偏移幅度达 ${maxRelativeShiftPct.toFixed(1)}%（超过 ${ROBUSTNESS_MAX_SHIFT_PCT_THRESHOLD.toFixed(0)}% 审慎阈值），建议结合分位数特征讨论异质敏感性。`,
    );
  }

  const clippedSummary: WinsorizeClippedSummary = {
    predictorClippedLow: xWin.clippedLowCount,
    predictorClippedHigh: xWin.clippedHighCount,
    outcomeClippedLow: yWin.clippedLowCount,
    outcomeClippedHigh: yWin.clippedHighCount,
    predictorBounds: [xWin.lowerBound, xWin.upperBound],
    outcomeBounds: [yWin.lowerBound, yWin.upperBound],
  };

  const caption = cleanText(
    input.caption,
    `“${predictorName}”对“${outcomeName}”的四规格缩尾、净子样本与中位分位稳健性对照表`,
  );
  const headers = [
    '稳健性核验规格',
    '有效样本 n',
    '效应系数 β',
    '95% 置信区间',
    "Student's t",
    '显著性 p 值',
    '拟合优度 / 相对偏移',
  ];

  const rows: string[][] = specifications.map(spec => [
    `(${spec.specNumber}) ${spec.label}`,
    String(spec.sampleSize),
    formatSigned(spec.beta, 4),
    formatIntervalText(spec.ciLower, spec.ciUpper, 4),
    formatSigned(spec.tStat, 2),
    spec.pFormatted,
    spec.specNumber === 1
      ? `${spec.fitLabel}（基准对照）`
      : `${spec.fitLabel}；偏移 ${spec.relativeShiftPct.toFixed(1)}%`,
  ]);

  const ctrlNote =
    controlNames.length > 0 ? `各规格同步控制 ${controlNames.join('、')}；` : '各规格采用同构单变量核心设定；';
  const verdictProse = robustnessPassed
    ? `四种估计规格下效应符号方向一致率达 100.0%（4/4），相对全样本基准的最大系数偏移幅度仅为 ${maxRelativeShiftPct.toFixed(1)}%，表明核心正向/负向关联并非由首尾极端值、低注意力异常作答或偏态误差分布所主导`
    : `四种估计规格下效应方向一致率为 ${(directionConsistencyRate * 100).toFixed(1)}%（${directionConsistentCount}/4），最大相对偏移幅度为 ${maxRelativeShiftPct.toFixed(1)}%，提示核心关联强度对样本尾部观测具有一定敏感性，正文须结合替代规格审慎界定结论适用范围`;

  const nonCausalInterpretation = cleanText(
    `为检验核心实证结论对极端离群值、低质量作答及非正态厚尾误差的敏感性，表内同屏对比了“${predictorName}”与“${outcomeName}”的四类模型规格：（1）全样本基准规格（n = ${specifications[0].sampleSize}，β = ${formatSigned(specifications[0].beta, 4)}，Student's t = ${formatSigned(specifications[0].tStat, 2)}，${formatEmpiricalP(specifications[0].pValue, true)}）；（2）${winLoPct}%–${winHiPct}% 双侧缩尾规格（β = ${formatSigned(specifications[1].beta, 4)}，${formatEmpiricalP(specifications[1].pValue, true)}）；（3）${subLabel}（n = ${specifications[2].sampleSize}，β = ${formatSigned(specifications[2].beta, 4)}，${formatEmpiricalP(specifications[2].pValue, true)}）；（4）分位数中位稳健规格（τ = 0.50，β = ${formatSigned(specifications[3].beta, 4)}，${formatEmpiricalP(specifications[3].pValue, true)}）。${verdictProse}。上述多规格对照用于验证横截面统计关联的数值稳定性，不替代外生冲击因果推断。`,
    '',
  );

  const note = cleanText(
    `注：全样本完整案例 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}；${ctrlNote}规格 (2) 采用线性插值分位数执行 ${winLoPct}%–${winHiPct}% 双侧缩尾（自变量首尾缩尾 ${clippedSummary.predictorClippedLow + clippedSummary.predictorClippedHigh} 例，因变量首尾缩尾 ${clippedSummary.outcomeClippedLow + clippedSummary.outcomeClippedHigh} 例）；规格 (3) ${subsampleMode === 'duration_trimmed' ? `依据“${durationName ?? '作答耗时'}”保留 ${Math.round(durLo * 100)}%–${Math.round(durHi * 100)}% 分位区间高专注度净样本` : '剔除联合标准化偏离度前 10% 的极端高杠杆观测'}（保留 n = ${specifications[2].sampleSize}）；规格 (4) 采用迭代重加权最小绝对偏差（LAD, τ = 0.50）与 MAD 稀疏度渐近标准误；极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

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
      input.label ?? 'tab:winsorize-subsample-robustness',
    ),
    warnings,
    warningCodes,
    predictorName,
    outcomeName,
    controlNames,
    durationName,
    totalCount,
    n,
    excludedCount,
    winsorizeLowerQuantile: winLo,
    winsorizeUpperQuantile: winHi,
    subsampleMode,
    subsampleRetainedCount: specifications[2].sampleSize,
    specifications,
    baselineBeta: baseBeta,
    directionConsistentCount,
    directionConsistencyRate,
    significanceConsistentCount,
    significanceConsistencyRate,
    maxRelativeShiftPct,
    allDirectionsConsistent,
    robustnessPassed,
    clippedSummary,
    nonCausalInterpretation,
  };
}

export function buildWinsorizeSubsampleRobustnessBooktabs(
  input: WinsorizeSubsampleRobustnessInput,
): WinsorizeSubsampleRobustnessResult {
  return computeWinsorizeSubsampleRobustness(input);
}

// ============================================================================
// 3. 调查原始行快速稳健性速览桥接（供 QualityPanel / AdvancedMethods 按需零包冲击挂载）
// ============================================================================

export interface QuickRobustnessSurveyOptions {
  columnLabels?: Readonly<Record<string, string>>;
  missingCodes?: readonly string[];
  predictorCol?: number;
  outcomeCol?: number;
  controlCols?: readonly number[];
  durationCol?: number | null;
}

export interface QuickRobustnessSurveySummary {
  predictorCol: number;
  outcomeCol: number;
  controlCols: number[];
  durationCol: number | null;
  predictorLabel: string;
  outcomeLabel: string;
  n: number;
  oster: OsterSensitivityBoundsResult | null;
  winsorize: WinsorizeSubsampleRobustnessResult;
  overallRobust: boolean;
  osterBadgeText: string;
  winsorizeBadgeText: string;
  summaryText: string;
}

const DURATION_HEADER_RE = /(?:duration|elapsed|seconds|time_spent|response_time|耗时|时长|用时|答题时间|作答时间|秒)/iu;
const ID_HEADER_RE = /^(?:id|uid|uuid|respondent_id|record_id|样本编号|序号|编号)$/iu;

function parseSurveyCell(raw: string | undefined, missingSet: ReadonlySet<string>): number | null {
  if (raw === undefined || raw === null) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || missingSet.has(trimmed)) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * 从原始调查字符串矩阵自动识别核心自变量、因变量、控制变量与耗时列，
 * 一站式返回 Oster |δ*| 未观测混淆安全裕度与 1%–99% 缩尾四规格方向一致率速览。
 */
export function computeQuickRobustnessFromSurveyRows(
  rows: readonly (readonly string[])[],
  headers: readonly string[],
  options?: QuickRobustnessSurveyOptions,
): QuickRobustnessSurveySummary | null {
  if (!Array.isArray(rows) || !Array.isArray(headers) || rows.length < 20 || headers.length < 2) {
    return null;
  }

  const missingSet = new Set<string>((options?.missingCodes ?? []).map(c => String(c).trim()));
  const colCount = headers.length;
  const labelOf = (idx: number): string => {
    const h = headers[idx] ?? `列${idx + 1}`;
    return cleanText(options?.columnLabels?.[h] ?? h, `变量${idx + 1}`);
  };

  const parsedCols: (number | null)[][] = Array.from({ length: colCount }, () =>
    new Array<number | null>(rows.length).fill(null),
  );
  const validCounts = new Array<number>(colCount).fill(0);
  const distinctSets = Array.from({ length: colCount }, () => new Set<number>());

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row)) continue;
    for (let c = 0; c < colCount; c++) {
      const val = parseSurveyCell(row[c], missingSet);
      parsedCols[c][r] = val;
      if (val !== null) {
        validCounts[c]++;
        distinctSets[c].add(val);
      }
    }
  }

  let durationCol: number | null =
    options?.durationCol !== undefined ? options.durationCol : null;
  if (durationCol === null && options?.durationCol === undefined) {
    for (let c = 0; c < colCount; c++) {
      const text = `${headers[c] ?? ''} ${options?.columnLabels?.[headers[c] ?? ''] ?? ''}`;
      if (DURATION_HEADER_RE.test(text) && validCounts[c] >= 20 && distinctSets[c].size >= 3) {
        durationCol = c;
        break;
      }
    }
  }

  const usableModelCols: number[] = [];
  for (let c = 0; c < colCount; c++) {
    if (c === durationCol) continue;
    const h = (headers[c] ?? '').trim();
    if (ID_HEADER_RE.test(h)) continue;
    if (validCounts[c] >= 20 && distinctSets[c].size >= 2) {
      usableModelCols.push(c);
    }
  }

  const multiValuedCols = usableModelCols.filter(c => distinctSets[c].size >= 3);
  const candidatePool = multiValuedCols.length >= 2 ? multiValuedCols : usableModelCols;
  if (candidatePool.length < 2) return null;

  const outcomeCol =
    options?.outcomeCol !== undefined && usableModelCols.includes(options.outcomeCol)
      ? options.outcomeCol
      : candidatePool[candidatePool.length - 1];

  const predictorCol =
    options?.predictorCol !== undefined &&
    options.predictorCol !== outcomeCol &&
    usableModelCols.includes(options.predictorCol)
      ? options.predictorCol
      : candidatePool.find(c => c !== outcomeCol) ?? -1;

  if (predictorCol < 0 || outcomeCol < 0 || predictorCol === outcomeCol) return null;

  const controlCols = (
    options?.controlCols
      ? options.controlCols.filter(
          c => c !== predictorCol && c !== outcomeCol && c !== durationCol && usableModelCols.includes(c),
        )
      : usableModelCols.filter(c => c !== predictorCol && c !== outcomeCol)
  ).slice(0, 4);

  try {
    const winsorize = computeWinsorizeSubsampleRobustness({
      predictor: parsedCols[predictorCol],
      outcome: parsedCols[outcomeCol],
      controls: controlCols.map(c => parsedCols[c]),
      duration: durationCol !== null ? parsedCols[durationCol] : undefined,
      predictorLabel: labelOf(predictorCol),
      outcomeLabel: labelOf(outcomeCol),
      controlLabels: controlCols.map(c => labelOf(c)),
      durationLabel: durationCol !== null ? labelOf(durationCol) : undefined,
    });

    let oster: OsterSensitivityBoundsResult | null = null;
    if (controlCols.length >= 1) {
      try {
        oster = computeOsterSensitivityBounds({
          predictor: parsedCols[predictorCol],
          outcome: parsedCols[outcomeCol],
          controls: controlCols.map(c => parsedCols[c]),
          predictorLabel: labelOf(predictorCol),
          outcomeLabel: labelOf(outcomeCol),
          controlLabels: controlCols.map(c => labelOf(c)),
        });
      } catch {
        oster = null;
      }
    }

    const overallRobust = winsorize.robustnessPassed && (oster ? oster.robustnessPassed : true);
    const osterBadgeText = oster
      ? `Oster |δ*| = ${oster.unboundedDelta ? `>${OSTER_DELTA_CAP.toFixed(0)}` : oster.absDeltaStar.toFixed(2)}（${oster.robustnessPassed ? '稳健达标' : '敏感待审'}）`
      : 'Oster |δ*| 待补充控制列';
    const winsorizeBadgeText = `1%–99% 缩尾四规格方向一致率 ${(winsorize.directionConsistencyRate * 100).toFixed(0)}%（${winsorize.directionConsistentCount}/4）`;
    const summaryText = oster
      ? `核心路径“${labelOf(predictorCol)} → ${labelOf(outcomeCol)}”（n = ${winsorize.n}）：${osterBadgeText}，${winsorizeBadgeText}，最大相对偏移 ${winsorize.maxRelativeShiftPct.toFixed(1)}%。`
      : `核心路径“${labelOf(predictorCol)} → ${labelOf(outcomeCol)}”（n = ${winsorize.n}）：${winsorizeBadgeText}，最大相对偏移 ${winsorize.maxRelativeShiftPct.toFixed(1)}%（补充协变量后可同步解锁 Oster 边界核验）。`;

    return {
      predictorCol,
      outcomeCol,
      controlCols,
      durationCol,
      predictorLabel: labelOf(predictorCol),
      outcomeLabel: labelOf(outcomeCol),
      n: winsorize.n,
      oster,
      winsorize,
      overallRobust,
      osterBadgeText,
      winsorizeBadgeText,
      summaryText,
    };
  } catch {
    return null;
  }
}
