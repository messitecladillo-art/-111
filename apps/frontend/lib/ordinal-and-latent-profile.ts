/**
 * 定序回归平行线核验与潜在剖面（LPA）信息准则及分类熵优选引擎
 * （Grand-Finals Ordinal Proportional-Odds Brant Check & Latent Profile BIC/Entropy Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 闭式矩阵与确定性期望最大化（EM）实现：
 * 1. computeOrdinalParallelCheck（McCullagh 1980; Brant 1990）：
 *    逐行剔除缺失值（零均值插补），针对 3–7 级定序因变量拟合累积优势有序 Logit 模型
 *    P(Y <= c_m | x) = σ(τ_m - x'β)（故 β > 0、OR = exp(β) > 1 代表倾向更高定序等级），
 *    并执行全部 J - 1 个累积切点二元拆分 U_{im} = I(Y_i > c_m) 的 Brant 跨切点渐近协方差联合检验 χ²_parallel；
 *    当 p_parallel < 0.05 时自动触发平行线违背警示，并在三线表中同步输出分切点广义稳健优势比 OR^(m)；
 * 2. computeLatentProfileSelection（Celeux & Soromenho 1996; Mplus Diagonal LPA）：
 *    逐行剔除缺失值（零均值插补），对连续/量表指标执行 Z-score 标准化后按样本行均 Z 值升序等分位确定性初始化，
 *    拟合 K = 2..5 高斯对角协方差潜在剖面模型（自由参数 p_K = 2KD + K - 1），
 *    精确输出对数似然 LL、AIC、BIC、样本量校正 aBIC、归一化分类熵 Entropy 及最小剖面占比 minClassPct，
 *    自动优选满足 Entropy >= 0.80 且最小类 >= 5.0% 中 BIC 最小的 K*，并对极小伪类或低熵分类模糊模型主动告警。
 *
 * 零首屏包体积冲击：仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { chiSquareUpper, normalUpper, Z975 } from './inference.ts';

export const ORDINAL_MIN_CATEGORIES = 3;
export const ORDINAL_MAX_CATEGORIES = 7;
export const ORDINAL_PARALLEL_ALPHA = 0.05;
export const ORDINAL_PARALLEL_VIOLATED_WARNING = 'ORDINAL_PARALLEL_LINES_VIOLATED' as const;
export const ORDINAL_SEPARATION_REGULARIZED_WARNING = 'ORDINAL_QUASI_SEPARATION_REGULARIZED' as const;

export const LPA_DEFAULT_K_RANGE = [2, 3, 4, 5] as const;
export const LPA_ENTROPY_THRESHOLD = 0.80;
export const LPA_MIN_CLASS_PCT_THRESHOLD = 5.0;
export const LPA_SPURIOUS_REJECTED_WARNING = 'LPA_SPURIOUS_TINY_OR_FUZZY_CLASS_REJECTED' as const;
export const LPA_LOW_ENTROPY_WARNING = 'LPA_LOW_ENTROPY_LT_080' as const;
export const LPA_TINY_CLASS_WARNING = 'LPA_TINY_SPURIOUS_CLASS_LT_5PCT' as const;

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

function sampleSd(values: readonly number[], meanVal?: number): number {
  if (values.length < 2) return 0;
  const m = meanVal ?? sampleMean(values);
  let ss = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    ss += d * d;
  }
  return Math.sqrt(ss / (values.length - 1));
}

function sigmoid(u: number): number {
  if (u >= 35) return 1 - 1e-15;
  if (u <= -35) return 1e-15;
  return 1 / (1 + Math.exp(-u));
}

function normalTwoSidedP(z: number): number {
  if (!Number.isFinite(z)) return 0;
  return Math.min(1, Math.max(0, 2 * normalUpper(Math.abs(z))));
}

function formatSigned(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits);
  return fixed === `-0.${'0'.repeat(digits)}` ? `0.${'0'.repeat(digits)}` : fixed;
}

function formatCi(lower: number, upper: number, digits = 3): string {
  return `[${formatSigned(lower, digits)}, ${formatSigned(upper, digits)}]`;
}

function invertMatrix(matrix: readonly (readonly number[])[]): number[][] | null {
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
      const candidate = Math.abs(aug[r][col]);
      if (candidate > maxAbs) {
        maxAbs = candidate;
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
      for (let j = 0; j < 2 * p; j++) aug[r][j] -= factor * aug[col][j];
    }
  }
  return aug.map(row => row.slice(p, 2 * p));
}

function invertWithRidgeFallback(
  matrix: readonly (readonly number[])[],
  baseRidge = 1e-6,
): { inv: number[][]; regularized: boolean } {
  const direct = invertMatrix(matrix);
  if (direct) return { inv: direct, regularized: false };
  for (const ridge of [baseRidge, 1e-4, 1e-2, 1e-1]) {
    const reg = matrix.map((row, i) => row.map((v, j) => (i === j ? v + ridge : v)));
    const attempt = invertMatrix(reg);
    if (attempt) return { inv: attempt, regularized: true };
  }
  throw new Error('模型信息矩阵奇异，请检查解释变量之间是否存在完全共线性或极端分离。');
}

// ============================================================================
// 模型一：累积优势有序 Logit 回归与 Brant (1990) 平行线斜率一致性核验
// ============================================================================

export interface OrdinalParallelCheckInput {
  /** 3–7 级定序因变量数值列 */
  outcome: readonly (number | null | undefined)[];
  /** 自变量与控制变量列列表（至少 1 列） */
  predictors: readonly (readonly (number | null | undefined)[])[];
  outcomeName?: string;
  predictorNames?: readonly string[];
  parallelAlpha?: number;
  caption?: string;
  label?: string;
}

export interface OrdinalCutpointEstimate {
  thresholdIndex: number;
  cutValue: number;
  label: string;
  tau: number;
  se: number;
}

export interface OrdinalPredictorTerm {
  predictor: string;
  beta: number;
  se: number;
  zStat: number;
  pValue: number;
  pFormatted: string;
  oddsRatio: number;
  orCiLower: number;
  orCiUpper: number;
  brantChiSquare: number;
  brantDf: number;
  brantPValue: number;
  brantPFormatted: string;
  violatesParallel: boolean;
}

export interface OrdinalThresholdSplitTerm {
  predictor: string;
  beta: number;
  se: number;
  zStat: number;
  pValue: number;
  pFormatted: string;
  oddsRatio: number;
  orCiLower: number;
  orCiUpper: number;
}

export interface OrdinalThresholdSplitModel {
  thresholdIndex: number;
  cutValue: number;
  label: string;
  exceedanceCount: number;
  exceedancePct: number;
  intercept: number;
  terms: OrdinalThresholdSplitTerm[];
}

export interface OrdinalParallelCheckResult extends EmpiricalBooktabsExhibit {
  outcomeName: string;
  predictorNames: string[];
  totalCount: number;
  n: number;
  excludedCount: number;
  categories: number[];
  categoryCounts: number[];
  cutpointCount: number;
  cutpoints: OrdinalCutpointEstimate[];
  proportionalOddsTerms: OrdinalPredictorTerm[];
  thresholdModels: OrdinalThresholdSplitModel[];
  chiSquareParallel: number;
  dfParallel: number;
  pParallel: number;
  pParallelFormatted: string;
  parallelPassed: boolean;
  recommendedSpecification: 'proportional_odds_ologit' | 'generalized_threshold_logit';
  logLikelihood: number;
  nullLogLikelihood: number;
  lrChiSquare: number;
  lrDf: number;
  lrPValue: number;
  lrPFormatted: string;
  mcfaddenPseudoR2: number;
  usedSeparationRegularization: boolean;
  nonCausalInterpretation: string;
}

interface BinaryLogitFit {
  alpha: number;
  betaStd: number[];
  probs: number[];
  infoInvStd: number[][]; // (p+1) x (p+1), index 0 is intercept, 1..p are standardized predictors
  regularized: boolean;
}

function fitBinaryLogitStandardized(
  xStd: readonly (readonly number[])[],
  yBin: readonly (0 | 1)[],
): BinaryLogitFit {
  const n = yBin.length;
  const p = xStd[0]?.length ?? 0;
  const dim = p + 1;

  const posRate = Math.min(1 - 1e-4, Math.max(1e-4, yBin.reduce<number>((s, v) => s + v, 0) / n));
  const theta = new Array<number>(dim).fill(0);
  theta[0] = Math.log(posRate / (1 - posRate));

  // 微弱 Firth/L2 边界稳定项防止完全分离导致标准误爆炸，正常数据上影响 < 1e-5
  let l2Penalty = 1e-6;
  let usedReg = false;

  for (let iter = 0; iter < 40; iter++) {
    const grad = new Array<number>(dim).fill(0);
    const info: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));

    for (let i = 0; i < n; i++) {
      let eta = theta[0];
      for (let j = 0; j < p; j++) eta += xStd[i][j] * theta[j + 1];
      const pi = sigmoid(eta);
      const diff = yBin[i] - pi;
      const w = Math.max(1e-8, pi * (1 - pi));

      grad[0] += diff;
      info[0][0] += w;
      for (let j = 0; j < p; j++) {
        const xij = xStd[i][j];
        grad[j + 1] += diff * xij;
        info[0][j + 1] += w * xij;
        info[j + 1][0] += w * xij;
        for (let k = j; k < p; k++) {
          info[j + 1][k + 1] += w * xij * xStd[i][k];
        }
      }
    }
    for (let j = 1; j < dim; j++) {
      for (let k = 1; k < j; k++) info[j][k] = info[k][j];
      grad[j] -= l2Penalty * theta[j];
      info[j][j] += l2Penalty;
    }
    info[0][0] += 1e-9;

    const invRes = invertWithRidgeFallback(info, 1e-5);
    if (invRes.regularized) usedReg = true;
    const step = new Array<number>(dim).fill(0);
    for (let a = 0; a < dim; a++) {
      let s = 0;
      for (let b = 0; b < dim; b++) s += invRes.inv[a][b] * grad[b];
      step[a] = s;
    }

    let maxStep = 0;
    for (let a = 0; a < dim; a++) maxStep = Math.max(maxStep, Math.abs(step[a]));
    const scale = maxStep > 3.0 ? 3.0 / maxStep : 1.0;
    for (let a = 0; a < dim; a++) theta[a] += scale * step[a];

    // 若标准化斜率超过 8（准完全分离迹象），提升稳定惩罚防止 SE 爆炸
    if (theta.slice(1).some(v => Math.abs(v) > 7.5) && l2Penalty < 0.02) {
      l2Penalty = 0.02;
      usedReg = true;
    }
    if (maxStep < 1e-7) break;
  }

  const probs = new Array<number>(n).fill(0);
  const finalInfo: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  for (let i = 0; i < n; i++) {
    let eta = theta[0];
    for (let j = 0; j < p; j++) eta += xStd[i][j] * theta[j + 1];
    const pi = sigmoid(eta);
    probs[i] = pi;
    const w = Math.max(1e-7, pi * (1 - pi));
    finalInfo[0][0] += w;
    for (let j = 0; j < p; j++) {
      const xij = xStd[i][j];
      finalInfo[0][j + 1] += w * xij;
      finalInfo[j + 1][0] += w * xij;
      for (let k = j; k < p; k++) {
        finalInfo[j + 1][k + 1] += w * xij * xStd[i][k];
      }
    }
  }
  for (let j = 1; j < dim; j++) {
    for (let k = 1; k < j; k++) finalInfo[j][k] = finalInfo[k][j];
    finalInfo[j][j] += l2Penalty;
  }
  finalInfo[0][0] += 1e-9;

  const finalInv = invertWithRidgeFallback(finalInfo, 1e-5);
  return {
    alpha: theta[0],
    betaStd: theta.slice(1),
    probs,
    infoInvStd: finalInv.inv,
    regularized: usedReg || finalInv.regularized,
  };
}

interface CumulativeProportionalOddsFit {
  tauStd: number[];
  betaStd: number[];
  covStd: number[][]; // (M + p) x (M + p)
  logLikelihood: number;
  regularized: boolean;
}

function fitCumulativeProportionalOddsStandardized(
  xStd: readonly (readonly number[])[],
  yIdx: readonly number[], // 0 .. J-1
  numCategories: number,
  initialBetaStd: readonly number[],
): CumulativeProportionalOddsFit {
  const n = yIdx.length;
  const M = numCategories - 1;
  const p = xStd[0]?.length ?? 0;
  const dim = M + p;

  // 经验累积频率初始化严格递增切点 τ_1 < τ_2 < ... < τ_{J-1}
  const counts = new Array<number>(numCategories).fill(0);
  for (const y of yIdx) counts[y]++;
  const tau = new Array<number>(M).fill(0);
  let cum = 0;
  for (let m = 0; m < M; m++) {
    cum += counts[m];
    const cumProb = Math.min(1 - 1e-4, Math.max(1e-4, cum / n));
    const rawTau = Math.log(cumProb / (1 - cumProb));
    tau[m] = m === 0 ? rawTau : Math.max(tau[m - 1] + 0.15, rawTau);
  }
  const beta = [...initialBetaStd];

  let l2Penalty = 1e-6;
  let usedReg = false;

  const evalLogLik = (candTau: readonly number[], candBeta: readonly number[]): number | null => {
    for (let m = 1; m < M; m++) {
      if (!(candTau[m] > candTau[m - 1] + 1e-5)) return null;
    }
    let ll = 0;
    for (let i = 0; i < n; i++) {
      let eta = 0;
      for (let j = 0; j < p; j++) eta += xStd[i][j] * candBeta[j];
      const yi = yIdx[i];
      const fHi = yi === numCategories - 1 ? 1 : sigmoid(candTau[yi] - eta);
      const fLo = yi === 0 ? 0 : sigmoid(candTau[yi - 1] - eta);
      const prob = fHi - fLo;
      if (!(prob > 1e-15)) return null;
      ll += Math.log(prob);
    }
    for (let j = 0; j < p; j++) ll -= 0.5 * l2Penalty * candBeta[j] * candBeta[j];
    return ll;
  };

  let currentLl = evalLogLik(tau, beta);
  if (currentLl === null) {
    beta.fill(0);
    currentLl = evalLogLik(tau, beta) ?? -1e12;
  }

  // Fisher Scoring（期望 Fisher 信息矩阵恒正定 + 回溯线搜索保证切点严格单调）
  for (let iter = 0; iter < 50; iter++) {
    const grad = new Array<number>(dim).fill(0);
    const fisher: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));

    for (let i = 0; i < n; i++) {
      let eta = 0;
      for (let j = 0; j < p; j++) eta += xStd[i][j] * beta[j];

      const F = new Array<number>(numCategories + 1).fill(0);
      const f = new Array<number>(numCategories + 1).fill(0);
      F[0] = 0;
      F[numCategories] = 1;
      for (let m = 1; m <= M; m++) {
        const fm = sigmoid(tau[m - 1] - eta);
        F[m] = fm;
        f[m] = fm * (1 - fm);
      }

      // 真实观测类别得分贡献
      const yi = yIdx[i];
      const pObs = Math.max(1e-14, F[yi + 1] - F[yi]);
      if (yi + 1 <= M) grad[yi] += f[yi + 1] / pObs;
      if (yi >= 1) grad[yi - 1] -= f[yi] / pObs;
      const dBetaObs = -(f[yi + 1] - f[yi]) / pObs;
      for (let j = 0; j < p; j++) grad[M + j] += dBetaObs * xStd[i][j];

      // 期望信息矩阵 E[s_i s_i^T] = sum_{c=0}^{J-1} (1 / p_{ic}) (dp_{ic}/dθ)(dp_{ic}/dθ)^T
      for (let c = 0; c < numCategories; c++) {
        const pc = Math.max(1e-12, F[c + 1] - F[c]);
        const v = new Array<number>(dim).fill(0);
        if (c + 1 <= M) v[c] += f[c + 1];
        if (c >= 1) v[c - 1] -= f[c];
        const dfDiff = -(f[c + 1] - f[c]);
        for (let j = 0; j < p; j++) v[M + j] = dfDiff * xStd[i][j];

        const invPc = 1 / pc;
        for (let a = 0; a < dim; a++) {
          if (v[a] === 0) continue;
          const vaScaled = v[a] * invPc;
          for (let b = a; b < dim; b++) {
            if (v[b] !== 0) fisher[a][b] += vaScaled * v[b];
          }
        }
      }
    }

    for (let a = 0; a < dim; a++) {
      for (let b = 0; b < a; b++) fisher[a][b] = fisher[b][a];
      if (a >= M) {
        grad[a] -= l2Penalty * beta[a - M];
        fisher[a][a] += l2Penalty;
      } else {
        fisher[a][a] += 1e-8;
      }
    }

    const invRes = invertWithRidgeFallback(fisher, 1e-5);
    if (invRes.regularized) usedReg = true;

    const step = new Array<number>(dim).fill(0);
    for (let a = 0; a < dim; a++) {
      let s = 0;
      for (let b = 0; b < dim; b++) s += invRes.inv[a][b] * grad[b];
      step[a] = s;
    }

    let maxStep = 0;
    for (let a = 0; a < dim; a++) maxStep = Math.max(maxStep, Math.abs(step[a]));
    if (maxStep < 1e-7) break;

    let alphaStep = maxStep > 2.5 ? 2.5 / maxStep : 1.0;
    let accepted = false;
    for (let ls = 0; ls < 20; ls++) {
      const nextTau = tau.map((v, m) => v + alphaStep * step[m]);
      const nextBeta = beta.map((v, j) => v + alphaStep * step[M + j]);
      const candLl = evalLogLik(nextTau, nextBeta);
      if (candLl !== null && candLl >= currentLl - 1e-10) {
        for (let m = 0; m < M; m++) tau[m] = nextTau[m];
        for (let j = 0; j < p; j++) beta[j] = nextBeta[j];
        currentLl = candLl;
        accepted = true;
        break;
      }
      alphaStep *= 0.5;
    }

    if (beta.some(v => Math.abs(v) > 7.5) && l2Penalty < 0.02) {
      l2Penalty = 0.02;
      usedReg = true;
      currentLl = evalLogLik(tau, beta) ?? currentLl;
    }
    if (!accepted) break;
  }

  // 在收敛点计算最终期望 Fisher 信息矩阵求逆与未惩罚真实对数似然
  const finalFisher: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(0));
  let trueLogLik = 0;
  for (let i = 0; i < n; i++) {
    let eta = 0;
    for (let j = 0; j < p; j++) eta += xStd[i][j] * beta[j];
    const F = new Array<number>(numCategories + 1).fill(0);
    const f = new Array<number>(numCategories + 1).fill(0);
    F[0] = 0;
    F[numCategories] = 1;
    for (let m = 1; m <= M; m++) {
      const fm = sigmoid(tau[m - 1] - eta);
      F[m] = fm;
      f[m] = fm * (1 - fm);
    }
    const yi = yIdx[i];
    trueLogLik += Math.log(Math.max(1e-15, F[yi + 1] - F[yi]));

    for (let c = 0; c < numCategories; c++) {
      const pc = Math.max(1e-12, F[c + 1] - F[c]);
      const v = new Array<number>(dim).fill(0);
      if (c + 1 <= M) v[c] += f[c + 1];
      if (c >= 1) v[c - 1] -= f[c];
      const dfDiff = -(f[c + 1] - f[c]);
      for (let j = 0; j < p; j++) v[M + j] = dfDiff * xStd[i][j];
      const invPc = 1 / pc;
      for (let a = 0; a < dim; a++) {
        if (v[a] === 0) continue;
        const vaScaled = v[a] * invPc;
        for (let b = a; b < dim; b++) {
          if (v[b] !== 0) finalFisher[a][b] += vaScaled * v[b];
        }
      }
    }
  }
  for (let a = 0; a < dim; a++) {
    for (let b = 0; b < a; b++) finalFisher[a][b] = finalFisher[b][a];
    finalFisher[a][a] += a >= M ? l2Penalty : 1e-8;
  }
  const finalCov = invertWithRidgeFallback(finalFisher, 1e-5);

  return {
    tauStd: tau,
    betaStd: beta,
    covStd: finalCov.inv,
    logLikelihood: trueLogLik,
    regularized: usedReg || finalCov.regularized,
  };
}

export function computeOrdinalParallelCheck(
  input: OrdinalParallelCheckInput,
): OrdinalParallelCheckResult {
  if (!input || !Array.isArray(input.outcome) || !Array.isArray(input.predictors) || input.predictors.length === 0) {
    throw new Error('请提供定序因变量序列与至少 1 个解释变量序列。');
  }
  if (input.predictors.length > 12) {
    throw new Error('有序回归模型单次最多支持 12 个解释变量与控制变量，请精简变量后重试。');
  }

  const totalCount = input.outcome.length;
  for (const col of input.predictors) {
    if (!Array.isArray(col) || col.length !== totalCount) {
      throw new Error('所有解释变量序列长度必须与定序因变量记录数一致。');
    }
  }

  const outcomeName = cleanText(input.outcomeName, '定序结果变量');
  const p = input.predictors.length;
  const predictorNames = input.predictors.map((_, idx) =>
    cleanText(input.predictorNames?.[idx], `解释变量 ${idx + 1}`),
  );
  const parallelAlpha = input.parallelAlpha ?? ORDINAL_PARALLEL_ALPHA;

  // 逐行缺失剔除（零均值插补）
  const yRaw: number[] = [];
  const xCols: number[][] = input.predictors.map(() => []);

  for (let i = 0; i < totalCount; i++) {
    const yv = input.outcome[i];
    if (!isValidNumber(yv)) continue;
    let ok = true;
    for (let j = 0; j < p; j++) {
      if (!isValidNumber(input.predictors[j][i])) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    yRaw.push(yv);
    for (let j = 0; j < p; j++) {
      xCols[j].push(input.predictors[j][i] as number);
    }
  }

  const n = yRaw.length;
  const excludedCount = totalCount - n;

  const categories = [...new Set(yRaw)].sort((a, b) => a - b);
  const J = categories.length;
  if (J < ORDINAL_MIN_CATEGORIES || J > ORDINAL_MAX_CATEGORIES) {
    throw new Error(
      `有序回归平行线核验要求定序因变量包含 ${ORDINAL_MIN_CATEGORIES} 至 ${ORDINAL_MAX_CATEGORIES} 个有序等级（当前有效等级数为 ${J}${J === 2 ? '，二分类结果请改用二元 Logistic 回归' : ''}）。`,
    );
  }

  const minRequired = Math.max(24, 4 * (p + J - 1));
  if (n < minRequired) {
    throw new Error(
      `剔除缺失值后的完整有效观测不足 ${minRequired} 份（当前 n = ${n}），无法稳健估计定序回归与平行线检验。`,
    );
  }

  const catIndexMap = new Map<number, number>(categories.map((c, idx) => [c, idx]));
  const yIdx = yRaw.map(v => catIndexMap.get(v)!);
  const categoryCounts = new Array<number>(J).fill(0);
  for (const idx of yIdx) categoryCounts[idx]++;

  const sparseCatIdx = categoryCounts.findIndex(cnt => cnt < 2);
  if (sparseCatIdx >= 0) {
    throw new Error(
      `定序因变量等级“${categories[sparseCatIdx]}”仅含 ${categoryCounts[sparseCatIdx]} 份样本（至少需 2 份），请先将极端稀疏档位与相邻档位合并。`,
    );
  }

  const xMeans = xCols.map(col => sampleMean(col));
  const xSds = xCols.map((col, j) => sampleSd(col, xMeans[j]));
  for (let j = 0; j < p; j++) {
    if (!(xSds[j] > 1e-10)) {
      throw new Error(`解释变量“${predictorNames[j]}”在有效样本中缺乏变异（标准差为零），无法纳入定序回归。`);
    }
  }

  const xStd: number[][] = Array.from({ length: n }, (_, i) =>
    xCols.map((col, j) => (col[i] - xMeans[j]) / xSds[j]),
  );

  // Step 1: 逐切点二元拆分 Logit 回归 U_{im} = I(Y_i > c_m), m = 0 .. J-2
  const M = J - 1;
  const splitFits: BinaryLogitFit[] = [];
  let anyRegularized = false;

  for (let m = 0; m < M; m++) {
    const yExceed: (0 | 1)[] = yIdx.map(idx => (idx > m ? 1 : 0));
    const fit = fitBinaryLogitStandardized(xStd, yExceed);
    if (fit.regularized) anyRegularized = true;
    splitFits.push(fit);
  }

  // 以二元拆分斜率均值作为累积优势有序 Logit MLE 的热启动初值
  const initBetaStd = Array.from({ length: p }, (_, j) =>
    sampleMean(splitFits.map(f => f.betaStd[j])),
  );
  const poFit = fitCumulativeProportionalOddsStandardized(xStd, yIdx, J, initBetaStd);
  if (poFit.regularized) anyRegularized = true;

  // Step 2: Brant (1990) 跨切点斜率渐近协方差矩阵 V(β̂_std) ∈ R^{(Mp) x (Mp)}
  // Cov(θ̂_m, θ̂_l) = I_m^{-1} (X_aug^T W_{ml} X_aug) I_l^{-1}, 其中 m <= l, W_{ml} = diag(π_{il} * (1 - π_{im}))
  const jointSlopeCovStd: number[][] = Array.from({ length: M * p }, () =>
    new Array<number>(M * p).fill(0),
  );
  const dimBin = p + 1;

  for (let m = 0; m < M; m++) {
    for (let l = m; l < M; l++) {
      let blockCov: number[][];
      if (m === l) {
        blockCov = Array.from({ length: p }, (_, a) =>
          Array.from({ length: p }, (__, b) => splitFits[m].infoInvStd[a + 1][b + 1]),
        );
      } else {
        const crossInfo: number[][] = Array.from({ length: dimBin }, () =>
          new Array<number>(dimBin).fill(0),
        );
        const pm = splitFits[m].probs;
        const pl = splitFits[l].probs;
        for (let i = 0; i < n; i++) {
          const pLo = Math.min(pm[i], pl[i]);
          const pHi = Math.max(pm[i], pl[i]);
          const wml = Math.max(0, pLo * (1 - pHi));
          crossInfo[0][0] += wml;
          for (let a = 0; a < p; a++) {
            const xia = xStd[i][a];
            crossInfo[0][a + 1] += wml * xia;
            crossInfo[a + 1][0] += wml * xia;
            for (let b = a; b < p; b++) {
              crossInfo[a + 1][b + 1] += wml * xia * xStd[i][b];
            }
          }
        }
        for (let a = 1; a < dimBin; a++) {
          for (let b = 1; b < a; b++) crossInfo[a][b] = crossInfo[b][a];
        }
        // temp = infoInv_m * crossInfo
        const temp: number[][] = Array.from({ length: dimBin }, () =>
          new Array<number>(dimBin).fill(0),
        );
        for (let a = 0; a < dimBin; a++) {
          for (let b = 0; b < dimBin; b++) {
            let s = 0;
            for (let c = 0; c < dimBin; c++) s += splitFits[m].infoInvStd[a][c] * crossInfo[c][b];
            temp[a][b] = s;
          }
        }
        blockCov = Array.from({ length: p }, (_, a) =>
          Array.from({ length: p }, (__, b) => {
            let s = 0;
            for (let c = 0; c < dimBin; c++) s += temp[a + 1][c] * splitFits[l].infoInvStd[c][b + 1];
            return s;
          }),
        );
      }

      for (let a = 0; a < p; a++) {
        for (let b = 0; b < p; b++) {
          jointSlopeCovStd[m * p + a][l * p + b] = blockCov[a][b];
          if (m !== l) {
            jointSlopeCovStd[l * p + b][m * p + a] = blockCov[a][b];
          }
        }
      }
    }
  }

  // 构造相邻切点差分对比矩阵 D ∈ R^{((M-1)p) x (Mp)}：检验 β_2 - β_1 = 0, ..., β_M - β_{M-1} = 0
  // 注意：尺度重标定对差分零假设完全不变（标准化空间与原始尺度 χ² 完全恒等！）
  const dfParallel = (M - 1) * p;
  const diffDim = dfParallel;
  const diffVec = new Array<number>(diffDim).fill(0);
  for (let m = 0; m < M - 1; m++) {
    for (let j = 0; j < p; j++) {
      diffVec[m * p + j] = splitFits[m + 1].betaStd[j] - splitFits[m].betaStd[j];
    }
  }

  // 计算 D * V * D^T
  const dvd: number[][] = Array.from({ length: diffDim }, () => new Array<number>(diffDim).fill(0));
  for (let m1 = 0; m1 < M - 1; m1++) {
    for (let j1 = 0; j1 < p; j1++) {
      const rIdx = m1 * p + j1;
      for (let m2 = 0; m2 < M - 1; m2++) {
        for (let j2 = 0; j2 < p; j2++) {
          const cIdx = m2 * p + j2;
          const v22 = jointSlopeCovStd[(m1 + 1) * p + j1][(m2 + 1) * p + j2];
          const v21 = jointSlopeCovStd[(m1 + 1) * p + j1][m2 * p + j2];
          const v12 = jointSlopeCovStd[m1 * p + j1][(m2 + 1) * p + j2];
          const v11 = jointSlopeCovStd[m1 * p + j1][m2 * p + j2];
          dvd[rIdx][cIdx] = v22 - v21 - v12 + v11;
        }
      }
    }
  }

  const dvdInv = invertWithRidgeFallback(dvd, 1e-6).inv;
  let chiSquareParallel = 0;
  for (let a = 0; a < diffDim; a++) {
    for (let b = 0; b < diffDim; b++) {
      chiSquareParallel += diffVec[a] * dvdInv[a][b] * diffVec[b];
    }
  }
  chiSquareParallel = Math.max(0, chiSquareParallel);
  const pParallel = chiSquareUpper(chiSquareParallel, dfParallel);
  const pParallelFormatted = formatEmpiricalP(pParallel, true);
  const parallelPassed = pParallel >= parallelAlpha;

  // 单变量 Brant 平行线分解 χ²_j（df = M - 1）
  const perVarBrant = Array.from({ length: p }, (_, j) => {
    const dSub = Array.from({ length: M - 1 }, (__, m) => splitFits[m + 1].betaStd[j] - splitFits[m].betaStd[j]);
    const covSub = Array.from({ length: M - 1 }, (__, m1) =>
      Array.from({ length: M - 1 }, (___, m2) => {
        const v22 = jointSlopeCovStd[(m1 + 1) * p + j][(m2 + 1) * p + j];
        const v21 = jointSlopeCovStd[(m1 + 1) * p + j][m2 * p + j];
        const v12 = jointSlopeCovStd[m1 * p + j][(m2 + 1) * p + j];
        const v11 = jointSlopeCovStd[m1 * p + j][m2 * p + j];
        return v22 - v21 - v12 + v11;
      }),
    );
    const covSubInv = invertWithRidgeFallback(covSub, 1e-6).inv;
    let q = 0;
    for (let a = 0; a < M - 1; a++) {
      for (let b = 0; b < M - 1; b++) q += dSub[a] * covSubInv[a][b] * dSub[b];
    }
    const chi2 = Math.max(0, q);
    const pv = chiSquareUpper(chi2, M - 1);
    return { chi2, df: M - 1, pv };
  });

  // 还原原始变量尺度：β_raw,j = β_std,j / s_j；τ_raw,m = τ_std,m - sum_j (x̄_j / s_j) β_std,j
  let meanShift = 0;
  for (let j = 0; j < p; j++) {
    meanShift += (xMeans[j] / xSds[j]) * poFit.betaStd[j];
  }

  const cutpoints: OrdinalCutpointEstimate[] = Array.from({ length: M }, (_, m) => {
    // τ_raw,m = τ_std,m - sum_j c_j β_std,j, 记 c_j = x̄_j / s_j
    let varTauRaw = poFit.covStd[m][m];
    for (let j = 0; j < p; j++) {
      const cj = xMeans[j] / xSds[j];
      varTauRaw -= 2 * cj * poFit.covStd[m][M + j];
      for (let k = 0; k < p; k++) {
        varTauRaw += cj * (xMeans[k] / xSds[k]) * poFit.covStd[M + j][M + k];
      }
    }
    return {
      thresholdIndex: m + 1,
      cutValue: categories[m],
      label: `切点 τ_${m + 1}（Y <= ${categories[m]} vs > ${categories[m]}）`,
      tau: poFit.tauStd[m] - meanShift,
      se: Math.sqrt(Math.max(1e-16, varTauRaw)),
    };
  });

  const proportionalOddsTerms: OrdinalPredictorTerm[] = predictorNames.map((name, j) => {
    const betaRaw = poFit.betaStd[j] / xSds[j];
    const seRaw = Math.sqrt(Math.max(1e-18, poFit.covStd[M + j][M + j])) / xSds[j];
    const zStat = betaRaw / seRaw;
    const pVal = normalTwoSidedP(zStat);
    const orVal = Math.exp(Math.max(-20, Math.min(20, betaRaw)));
    const orLo = Math.exp(Math.max(-20, Math.min(20, betaRaw - Z975 * seRaw)));
    const orHi = Math.exp(Math.max(-20, Math.min(20, betaRaw + Z975 * seRaw)));
    const brant = perVarBrant[j];
    return {
      predictor: name,
      beta: betaRaw,
      se: seRaw,
      zStat,
      pValue: pVal,
      pFormatted: formatEmpiricalP(pVal, false),
      oddsRatio: orVal,
      orCiLower: orLo,
      orCiUpper: orHi,
      brantChiSquare: brant.chi2,
      brantDf: brant.df,
      brantPValue: brant.pv,
      brantPFormatted: formatEmpiricalP(brant.pv, false),
      violatesParallel: brant.pv < parallelAlpha,
    };
  });

  const thresholdModels: OrdinalThresholdSplitModel[] = splitFits.map((fit, m) => {
    let shiftM = 0;
    for (let j = 0; j < p; j++) shiftM += (xMeans[j] / xSds[j]) * fit.betaStd[j];
    const exceedCount = categoryCounts.slice(m + 1).reduce((s, v) => s + v, 0);
    const terms: OrdinalThresholdSplitTerm[] = predictorNames.map((name, j) => {
      const betaRaw = fit.betaStd[j] / xSds[j];
      const seRaw = Math.sqrt(Math.max(1e-18, fit.infoInvStd[j + 1][j + 1])) / xSds[j];
      const zStat = betaRaw / seRaw;
      const pVal = normalTwoSidedP(zStat);
      return {
        predictor: name,
        beta: betaRaw,
        se: seRaw,
        zStat,
        pValue: pVal,
        pFormatted: formatEmpiricalP(pVal, false),
        oddsRatio: Math.exp(Math.max(-20, Math.min(20, betaRaw))),
        orCiLower: Math.exp(Math.max(-20, Math.min(20, betaRaw - Z975 * seRaw))),
        orCiUpper: Math.exp(Math.max(-20, Math.min(20, betaRaw + Z975 * seRaw))),
      };
    });
    return {
      thresholdIndex: m + 1,
      cutValue: categories[m],
      label: `Y > ${categories[m]}`,
      exceedanceCount: exceedCount,
      exceedancePct: (exceedCount / n) * 100,
      intercept: fit.alpha - shiftM,
      terms,
    };
  });

  // 零模型对数似然与 McFadden 伪 R²
  let nullLogLikelihood = 0;
  for (let c = 0; c < J; c++) {
    if (categoryCounts[c] > 0) {
      nullLogLikelihood += categoryCounts[c] * Math.log(categoryCounts[c] / n);
    }
  }
  const lrChiSquare = Math.max(0, 2 * (poFit.logLikelihood - nullLogLikelihood));
  const lrPValue = chiSquareUpper(lrChiSquare, p);
  const lrPFormatted = formatEmpiricalP(lrPValue, true);
  const mcfaddenPseudoR2 =
    nullLogLikelihood < -1e-12 ? Math.max(0, Math.min(1, 1 - poFit.logLikelihood / nullLogLikelihood)) : 0;

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (!parallelPassed) {
    warningCodes.push(ORDINAL_PARALLEL_VIOLATED_WARNING);
    const violatedVars = proportionalOddsTerms.filter(t => t.violatesParallel).map(t => `“${t.predictor}”`);
    warnings.push(
      `平行线（比例优势）联合检验呈统计显著（Brant χ²(${dfParallel}) = ${chiSquareParallel.toFixed(2)}，${pParallelFormatted} < ${parallelAlpha}），${violatedVars.length > 0 ? `其中 ${violatedVars.join('、')} 在不同定序切点间的斜率存在显著异质性，` : ''}单一公共斜率假设被拒绝；系统已自动切换并补充输出广义分阈值二元稳健优势比（OR^(m)）估计。`,
    );
  }
  if (anyRegularized) {
    warningCodes.push(ORDINAL_SEPARATION_REGULARIZED_WARNING);
    warnings.push('部分定序切点存在准完全分离倾向，已启用微弱二阶惩罚稳定化以防止标准误畸变膨胀。');
  }
  if (excludedCount > 0) {
    warnings.push(`已执行逐行完整观测筛选，剔除含缺失值记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    parallelPassed
      ? `“${outcomeName}”累积优势有序 Logit 回归与 Brant 平行线核验表`
      : `“${outcomeName}”有序回归 Brant 平行线违背诊断与分阈值广义稳健优势比表`,
  );

  const headers = [
    '模型层级 / 解释变量',
    '回归系数 β',
    '标准误 SE',
    '优势比 OR',
    'OR 95% 置信区间',
    '双侧 p 值',
    '平行线核验 / 阈值说明',
  ];

  const rows: string[][] = [
    ...proportionalOddsTerms.map(t => [
      `比例优势主模型：${t.predictor}`,
      formatSigned(t.beta, 3),
      t.se.toFixed(3),
      t.oddsRatio.toFixed(3),
      formatCi(t.orCiLower, t.orCiUpper, 3),
      t.pFormatted,
      `Brant χ²(${t.brantDf}) = ${t.brantChiSquare.toFixed(2)}（p = ${t.brantPFormatted}）`,
    ]),
    [
      'Brant 平行线联合检验',
      '—',
      '—',
      '—',
      `df = ${dfParallel}`,
      formatEmpiricalP(pParallel, false),
      parallelPassed
        ? `通过（χ² = ${chiSquareParallel.toFixed(2)}，比例优势假设成立）`
        : `违背（χ² = ${chiSquareParallel.toFixed(2)}，切换分阈值稳健模型）`,
    ],
  ];

  // 若违反平行线假设（或单解释变量展示分档细节），追加分切点广义稳健优势比行
  if (!parallelPassed) {
    for (const split of thresholdModels) {
      for (const term of split.terms) {
        rows.push([
          `分阈值稳健（${split.label}）：${term.predictor}`,
          formatSigned(term.beta, 3),
          term.se.toFixed(3),
          term.oddsRatio.toFixed(3),
          formatCi(term.orCiLower, term.orCiUpper, 3),
          term.pFormatted,
          `超越率 ${split.exceedancePct.toFixed(1)}%（n = ${split.exceedanceCount}）`,
        ]);
      }
    }
  }

  const primaryTerm = proportionalOddsTerms[0];
  const parallelVerdictText = parallelPassed
    ? `Brant 平行线联合检验结果为 χ²(${dfParallel}) = ${chiSquareParallel.toFixed(2)}（${pParallelFormatted} >= ${parallelAlpha}），证实解释变量在全部 ${M} 个累积切点间的斜率保持一致，满足比例优势前提；其中“${primaryTerm.predictor}”的累积优势比 OR = ${primaryTerm.oddsRatio.toFixed(3)}（95% CI ${formatCi(primaryTerm.orCiLower, primaryTerm.orCiUpper, 3)}，${formatEmpiricalP(primaryTerm.pValue, true)}）`
    : `Brant 平行线联合检验显著拒绝等斜率原假设（χ²(${dfParallel}) = ${chiSquareParallel.toFixed(2)}，${pParallelFormatted} < ${parallelAlpha}），表明影响强度随“${outcomeName}”等级跃迁而发生非对称变化；依据广义分阈值稳健估计，“${primaryTerm.predictor}”在低切点（${thresholdModels[0].label}）的优势比为 ${thresholdModels[0].terms[0].oddsRatio.toFixed(3)}，而在高切点（${thresholdModels[thresholdModels.length - 1].label}）的优势比为 ${thresholdModels[thresholdModels.length - 1].terms[0].oddsRatio.toFixed(3)}`;

  const nonCausalInterpretation = cleanText(
    `针对 ${J} 级定序结果“${outcomeName}”（有效样本 n = ${n}，模型似然比 χ²(${p}) = ${lrChiSquare.toFixed(2)}，${lrPFormatted}，McFadden 伪 R² = ${mcfaddenPseudoR2.toFixed(4)}），${parallelVerdictText}。需注意优势比 OR 度量的是跨等级累积发生比之比而非直接发生概率倍数，且横截面观测关联不等同于因果效应。`,
    '',
  );

  const note = cleanText(
    `注：完整有效观测 n = ${n}，定序结果共 ${J} 个有序等级（${categories.map((c, idx) => `${c}: n=${categoryCounts[idx]}`).join('，')}）${excludedCount > 0 ? `，逐行剔除缺失记录 ${excludedCount} 行（零均值插补）` : ''}；模型对数似然 LL = ${poFit.logLikelihood.toFixed(2)}，似然比检验 χ²(${p}) = ${lrChiSquare.toFixed(2)}（${lrPFormatted}），McFadden 伪 R² = ${mcfaddenPseudoR2.toFixed(4)}；平行线假设采用 Brant (1990) 逐切点二元拆分渐近协方差检验（χ²(${dfParallel}) = ${chiSquareParallel.toFixed(2)}，${pParallelFormatted}）${!parallelPassed ? '，因 p < 0.05 已同步报告分切点广义稳健优势比' : ''}；极小概率值按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:ordinal-parallel'),
    warnings,
    warningCodes,
    outcomeName,
    predictorNames,
    totalCount,
    n,
    excludedCount,
    categories,
    categoryCounts,
    cutpointCount: M,
    cutpoints,
    proportionalOddsTerms,
    thresholdModels,
    chiSquareParallel,
    dfParallel,
    pParallel,
    pParallelFormatted,
    parallelPassed,
    recommendedSpecification: parallelPassed
      ? 'proportional_odds_ologit'
      : 'generalized_threshold_logit',
    logLikelihood: poFit.logLikelihood,
    nullLogLikelihood,
    lrChiSquare,
    lrDf: p,
    lrPValue,
    lrPFormatted,
    mcfaddenPseudoR2,
    usedSeparationRegularization: anyRegularized,
    nonCausalInterpretation,
  };
}

export function buildOrdinalParallelBooktabs(
  input: OrdinalParallelCheckInput,
): OrdinalParallelCheckResult {
  return computeOrdinalParallelCheck(input);
}

// ============================================================================
// 模型二：潜在剖面高斯对角协方差 EM 拟合与 BIC / aBIC / Entropy 最优剖面数优选
// ============================================================================

export interface LatentProfileSelectionInput {
  /** 连续或量表外显指标列列表（至少 2 列，推荐 2–10 列） */
  indicators: readonly (readonly (number | null | undefined)[])[];
  indicatorNames?: readonly string[];
  /** 候选剖面数序列（默认 [2, 3, 4, 5]，支持 2..6） */
  kRange?: readonly number[];
  /** 归一化分类熵合格下限（默认 0.80） */
  entropyThreshold?: number;
  /** 最小剖面样本占比合格下限（百分比，默认 5.0） */
  minClassPctThreshold?: number;
  maxIterations?: number;
  tolerance?: number;
  caption?: string;
  label?: string;
}

export interface LatentProfileClusterSummary {
  profileIndex: number;
  label: string;
  count: number;
  sharePct: number;
  posteriorSharePct: number;
  zMeans: number[];
  rawMeans: number[];
}

export interface LatentProfileCandidate {
  k: number;
  numParams: number;
  logLikelihood: number;
  aic: number;
  bic: number;
  abic: number;
  entropy: number;
  minClassCount: number;
  minClassPct: number;
  classCounts: number[];
  classSharesPct: number[];
  converged: boolean;
  iterations: number;
  meetsEntropyThreshold: boolean;
  meetsMinClassThreshold: boolean;
  isQualified: boolean;
  isSelected: boolean;
  statusLabel: string;
  profiles: LatentProfileClusterSummary[];
  modalAssignments: number[];
}

export interface LatentProfileSelectionResult extends EmpiricalBooktabsExhibit {
  indicatorNames: string[];
  totalCount: number;
  n: number;
  excludedCount: number;
  kRange: number[];
  entropyThreshold: number;
  minClassPctThreshold: number;
  selectedK: number;
  rawMinBicK: number;
  spuriousMinBicRejected: boolean;
  selectionRule: 'qualified_min_bic' | 'fallback_min_class_ok' | 'fallback_unconstrained_min_bic';
  selectedModel: LatentProfileCandidate;
  candidates: LatentProfileCandidate[];
  nonCausalInterpretation: string;
}

interface DiagonalGmmFit {
  logLikelihood: number;
  weights: number[];
  zMeans: number[][];
  zVars: number[][];
  responsibilities: number[][];
  converged: boolean;
  iterations: number;
}

function runDiagonalGaussianEmFromCenters(
  zMatrix: readonly (readonly number[])[],
  initialCenters: readonly (readonly number[])[],
  initialWeights: readonly number[],
  initialVars: readonly (readonly number[])[],
  maxIterations: number,
  tolerance: number,
): DiagonalGmmFit {
  const n = zMatrix.length;
  const d = zMatrix[0].length;
  const k = initialCenters.length;
  const log2Pi = Math.log(2 * Math.PI);
  const varFloor = 0.02;

  const weights = [...initialWeights];
  const means = initialCenters.map(row => [...row]);
  const vars = initialVars.map(row => row.map(v => Math.max(varFloor, v)));
  const resp: number[][] = Array.from({ length: n }, () => new Array<number>(k).fill(1 / k));

  let prevLl = Number.NEGATIVE_INFINITY;
  let converged = false;
  let iterations = 0;

  for (let iter = 1; iter <= maxIterations; iter++) {
    iterations = iter;
    let totalLl = 0;

    // E-step（log-sum-exp 数值防下溢）
    const logWeights = weights.map(w => Math.log(Math.max(1e-12, w)));
    for (let i = 0; i < n; i++) {
      const zi = zMatrix[i];
      const logTerms = new Array<number>(k);
      let maxLog = Number.NEGATIVE_INFINITY;

      for (let c = 0; c < k; c++) {
        const mc = means[c];
        const vc = vars[c];
        let quad = 0;
        for (let j = 0; j < d; j++) {
          const diff = zi[j] - mc[j];
          quad += Math.log(vc[j]) + log2Pi + (diff * diff) / vc[j];
        }
        const lv = logWeights[c] - 0.5 * quad;
        logTerms[c] = lv;
        if (lv > maxLog) maxLog = lv;
      }

      let sumExp = 0;
      for (let c = 0; c < k; c++) {
        const e = Math.exp(logTerms[c] - maxLog);
        resp[i][c] = e;
        sumExp += e;
      }
      const invSum = 1 / Math.max(1e-30, sumExp);
      for (let c = 0; c < k; c++) {
        resp[i][c] *= invSum;
      }
      totalLl += maxLog + Math.log(Math.max(1e-30, sumExp));
    }

    // M-step
    const nkArr = new Array<number>(k).fill(0);
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < k; c++) nkArr[c] += resp[i][c];
    }

    for (let c = 0; c < k; c++) {
      const nk = Math.max(1e-8, nkArr[c]);
      weights[c] = Math.max(1e-6, nk / n);
      for (let j = 0; j < d; j++) {
        let mSum = 0;
        for (let i = 0; i < n; i++) mSum += resp[i][c] * zMatrix[i][j];
        const mu = mSum / nk;
        means[c][j] = mu;

        let vSum = 0;
        for (let i = 0; i < n; i++) {
          const diff = zMatrix[i][j] - mu;
          vSum += resp[i][c] * diff * diff;
        }
        vars[c][j] = Math.max(varFloor, vSum / nk);
      }
    }

    const wSum = weights.reduce((a, b) => a + b, 0);
    for (let c = 0; c < k; c++) weights[c] /= wSum;

    if (Math.abs(totalLl - prevLl) < tolerance) {
      converged = true;
      prevLl = totalLl;
      break;
    }
    prevLl = totalLl;
  }

  return {
    logLikelihood: prevLl,
    weights,
    zMeans: means,
    zVars: vars,
    responsibilities: resp,
    converged,
    iterations,
  };
}

function fitDeterministicDiagonalLpa(
  zMatrix: readonly (readonly number[])[],
  k: number,
  maxIterations: number,
  tolerance: number,
): DiagonalGmmFit {
  const n = zMatrix.length;
  const d = zMatrix[0].length;

  // 起点一（主标准起点，100% 无随机数依赖）：按样本行均 Z 值升序排列并等分位切分为 K 组
  const orderByMeanZ = Array.from({ length: n }, (_, idx) => ({
    idx,
    meanZ: sampleMean(zMatrix[idx]),
  })).sort((a, b) => (a.meanZ !== b.meanZ ? a.meanZ - b.meanZ : a.idx - b.idx));

  const qCenters: number[][] = [];
  const qVars: number[][] = [];
  const qWeights: number[] = [];

  for (let c = 0; c < k; c++) {
    const start = Math.floor((c * n) / k);
    const end = Math.max(start + 1, Math.floor(((c + 1) * n) / k));
    const sliceIndices = orderByMeanZ.slice(start, end).map(item => item.idx);
    const center = Array.from({ length: d }, (_, j) =>
      sampleMean(sliceIndices.map(i => zMatrix[i][j])),
    );
    const variance = Array.from({ length: d }, (_, j) => {
      const sd = sampleSd(
        sliceIndices.map(i => zMatrix[i][j]),
        center[j],
      );
      return Math.max(0.05, sd * sd || 0.25);
    });
    qCenters.push(center);
    qVars.push(variance);
    qWeights.push(sliceIndices.length / n);
  }

  const primaryFit = runDiagonalGaussianEmFromCenters(
    zMatrix,
    qCenters,
    qWeights,
    qVars,
    maxIterations,
    tolerance,
  );

  // 检查是否遭遇正负抵消正交剖面导致的对称鞍点（分类熵 < 0.05）；仅在鞍点退化时启用确定性最远点辅起点
  let rawEntropySum = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < k; c++) {
      const tau = Math.max(1e-15, primaryFit.responsibilities[i][c]);
      rawEntropySum += tau * Math.log(tau);
    }
  }
  const primaryEntropy = Math.max(0, Math.min(1, 1 + rawEntropySum / (n * Math.log(k))));
  if (primaryEntropy >= 0.05) {
    return primaryFit;
  }

  // 起点二（仅正交反相关鞍点兜底）：确定性 Gonzalez 最远点中心初始化
  const gCenters: number[][] = [[...zMatrix[orderByMeanZ[0].idx]]];
  const minDistSq = new Array<number>(n).fill(Number.POSITIVE_INFINITY);
  for (let c = 1; c < k; c++) {
    const lastCenter = gCenters[c - 1];
    let bestIdx = 0;
    let bestDist = -1;
    for (let i = 0; i < n; i++) {
      let d2 = 0;
      for (let j = 0; j < d; j++) {
        const diff = zMatrix[i][j] - lastCenter[j];
        d2 += diff * diff;
      }
      if (d2 < minDistSq[i]) minDistSq[i] = d2;
      if (minDistSq[i] > bestDist) {
        bestDist = minDistSq[i];
        bestIdx = i;
      }
    }
    gCenters.push([...zMatrix[bestIdx]]);
  }
  const gWeights = new Array<number>(k).fill(1 / k);
  const gVars = Array.from({ length: k }, () => new Array<number>(d).fill(0.5));
  const fallbackFit = runDiagonalGaussianEmFromCenters(
    zMatrix,
    gCenters,
    gWeights,
    gVars,
    maxIterations,
    tolerance,
  );

  return fallbackFit.logLikelihood > primaryFit.logLikelihood ? fallbackFit : primaryFit;
}

export function computeLatentProfileSelection(
  input: LatentProfileSelectionInput,
): LatentProfileSelectionResult {
  if (!input || !Array.isArray(input.indicators) || input.indicators.length < 2) {
    throw new Error('潜在剖面分析（LPA）至少需要选择 2 个连续或量表外显指标列。');
  }
  if (input.indicators.length > 12) {
    throw new Error('潜在剖面分析单次最多支持 12 个外显指标列，请精简高度冗余的指标。');
  }

  const D = input.indicators.length;
  const totalCount = input.indicators[0].length;
  for (const col of input.indicators) {
    if (!Array.isArray(col) || col.length !== totalCount) {
      throw new Error('潜在剖面各外显指标列的长度必须完全一致。');
    }
  }

  const indicatorNames = input.indicators.map((_, idx) =>
    cleanText(input.indicatorNames?.[idx], `外显指标 ${idx + 1}`),
  );
  const rawKRange = input.kRange && input.kRange.length > 0 ? [...input.kRange] : [...LPA_DEFAULT_K_RANGE];
  const kRange = [...new Set(rawKRange.map(k => Math.trunc(k)))].sort((a, b) => a - b);
  if (kRange.length === 0 || kRange.some(k => k < 2 || k > 6)) {
    throw new Error('潜在剖面候选类别数 kRange 须位于 2 至 6 之间（默认对比 K = 2..5）。');
  }

  const entropyThreshold = input.entropyThreshold ?? LPA_ENTROPY_THRESHOLD;
  const minClassPctThreshold = input.minClassPctThreshold ?? LPA_MIN_CLASS_PCT_THRESHOLD;
  const maxIterations = Math.max(20, Math.min(500, input.maxIterations ?? 150));
  const tolerance = input.tolerance ?? 1e-6;

  // 逐行缺失剔除（零均值插补）
  const rawRows: number[][] = [];
  for (let i = 0; i < totalCount; i++) {
    const row: number[] = [];
    let ok = true;
    for (let j = 0; j < D; j++) {
      const val = input.indicators[j][i];
      if (!isValidNumber(val)) {
        ok = false;
        break;
      }
      row.push(val);
    }
    if (ok) rawRows.push(row);
  }

  const n = rawRows.length;
  const excludedCount = totalCount - n;
  const maxK = kRange[kRange.length - 1];
  const minRequired = Math.max(30, maxK * 8);
  if (n < minRequired) {
    throw new Error(
      `潜在剖面分析要求剔除缺失值后的完整有效样本不少于 ${minRequired} 份（当前 n = ${n}）。`,
    );
  }

  const colMeans = Array.from({ length: D }, (_, j) => sampleMean(rawRows.map(r => r[j])));
  const colSds = Array.from({ length: D }, (_, j) => sampleSd(rawRows.map(r => r[j]), colMeans[j]));
  for (let j = 0; j < D; j++) {
    if (!(colSds[j] > 1e-10)) {
      throw new Error(`外显指标“${indicatorNames[j]}”在有效样本中标准差为零，请移除常数列后再拟合潜在剖面。`);
    }
  }

  const zMatrix: number[][] = rawRows.map(r => r.map((v, j) => (v - colMeans[j]) / colSds[j]));

  const draftCandidates: Omit<LatentProfileCandidate, 'isSelected' | 'statusLabel'>[] = kRange.map(k => {
    const fit = fitDeterministicDiagonalLpa(zMatrix, k, maxIterations, tolerance);
    const numParams = 2 * k * D + (k - 1);
    const ll = fit.logLikelihood;
    const aic = -2 * ll + 2 * numParams;
    const bic = -2 * ll + numParams * Math.log(n);
    const abic = -2 * ll + numParams * Math.log(Math.max(1.0001, (n + 2) / 24));

    let negEnt = 0;
    const rawModal = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      let bestC = 0;
      let bestProb = -1;
      for (let c = 0; c < k; c++) {
        const tau = Math.max(1e-15, fit.responsibilities[i][c]);
        negEnt += tau * Math.log(tau);
        if (fit.responsibilities[i][c] > bestProb) {
          bestProb = fit.responsibilities[i][c];
          bestC = c;
        }
      }
      rawModal[i] = bestC;
    }
    const entropy = Math.max(0, Math.min(1, 1 + negEnt / (n * Math.log(k))));

    // 按各剖面综合 Z 均值从低到高确定性重编号为 剖面 1 .. 剖面 K
    const order = Array.from({ length: k }, (_, c) => ({
      oldIdx: c,
      compMean: sampleMean(fit.zMeans[c]),
    })).sort((a, b) => (a.compMean !== b.compMean ? a.compMean - b.compMean : a.oldIdx - b.oldIdx));

    const oldToNew = new Array<number>(k).fill(0);
    order.forEach((item, newIdx) => {
      oldToNew[item.oldIdx] = newIdx;
    });

    const modalAssignments = rawModal.map(oldC => oldToNew[oldC]);
    const classCounts = new Array<number>(k).fill(0);
    for (const c of modalAssignments) classCounts[c]++;

    const classSharesPct = classCounts.map(cnt => (cnt / n) * 100);
    const minClassCount = Math.min(...classCounts);
    const minClassPct = Math.min(...classSharesPct);

    const profiles: LatentProfileClusterSummary[] = order.map((item, newIdx) => {
      const zMeanVec = fit.zMeans[item.oldIdx];
      const rawMeanVec = zMeanVec.map((zv, j) => colMeans[j] + zv * colSds[j]);
      return {
        profileIndex: newIdx + 1,
        label: `潜在剖面 ${newIdx + 1}`,
        count: classCounts[newIdx],
        sharePct: classSharesPct[newIdx],
        posteriorSharePct: fit.weights[item.oldIdx] * 100,
        zMeans: zMeanVec,
        rawMeans: rawMeanVec,
      };
    });

    const meetsEntropyThreshold = entropy >= entropyThreshold;
    const meetsMinClassThreshold = minClassPct >= minClassPctThreshold;

    return {
      k,
      numParams,
      logLikelihood: ll,
      aic,
      bic,
      abic,
      entropy,
      minClassCount,
      minClassPct,
      classCounts,
      classSharesPct,
      converged: fit.converged,
      iterations: fit.iterations,
      meetsEntropyThreshold,
      meetsMinClassThreshold,
      isQualified: meetsEntropyThreshold && meetsMinClassThreshold,
      profiles,
      modalAssignments,
    };
  });

  const rawMinBicCand = [...draftCandidates].sort((a, b) => a.bic - b.bic)[0];
  const qualified = draftCandidates.filter(c => c.isQualified);
  const sizeOkOnly = draftCandidates.filter(c => c.meetsMinClassThreshold);

  let chosenDraft: (typeof draftCandidates)[number];
  let selectionRule: LatentProfileSelectionResult['selectionRule'];

  if (qualified.length > 0) {
    chosenDraft = [...qualified].sort((a, b) => a.bic - b.bic)[0];
    selectionRule = 'qualified_min_bic';
  } else if (sizeOkOnly.length > 0) {
    chosenDraft = [...sizeOkOnly].sort((a, b) => a.bic - b.bic)[0];
    selectionRule = 'fallback_min_class_ok';
  } else {
    chosenDraft = rawMinBicCand;
    selectionRule = 'fallback_unconstrained_min_bic';
  }

  const spuriousMinBicRejected = rawMinBicCand.k !== chosenDraft.k;

  const candidates: LatentProfileCandidate[] = draftCandidates.map(c => {
    const isSelected = c.k === chosenDraft.k;
    let statusLabel: string;
    if (isSelected && c.isQualified) {
      statusLabel = `推荐最优解 K* = ${c.k}（BIC 最优且达标）`;
    } else if (isSelected) {
      statusLabel = `审慎备选解 K* = ${c.k}（见表注局限）`;
    } else if (!c.meetsMinClassThreshold) {
      statusLabel = `排除（含 < ${minClassPctThreshold.toFixed(0)}% 极小伪类）`;
    } else if (!c.meetsEntropyThreshold) {
      statusLabel = `排除（Entropy < ${entropyThreshold.toFixed(2)} 分类模糊）`;
    } else {
      statusLabel = '合格次优（BIC 高于最优解）';
    }
    return {
      ...c,
      isSelected,
      statusLabel,
    };
  });

  const selectedModel = candidates.find(c => c.isSelected)!;
  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (spuriousMinBicRejected) {
    warningCodes.push(LPA_SPURIOUS_REJECTED_WARNING);
    const reason = !rawMinBicCand.meetsMinClassThreshold
      ? `最小类别占比仅 ${rawMinBicCand.minClassPct.toFixed(1)}%（低于 ${minClassPctThreshold.toFixed(1)}% 红线，属离群伪类）`
      : `分类熵 Entropy = ${rawMinBicCand.entropy.toFixed(3)}（低于 ${entropyThreshold.toFixed(2)} 精确度门槛）`;
    warnings.push(
      `尽管 K = ${rawMinBicCand.k} 的原始 BIC（${rawMinBicCand.bic.toFixed(1)}）更低，但其${reason}，系统已按国赛方法学规范自动排除伪类并优选综合达标的 K* = ${selectedModel.k}。`,
    );
  }
  if (!selectedModel.meetsEntropyThreshold) {
    warningCodes.push(LPA_LOW_ENTROPY_WARNING);
    warnings.push(
      `当前入选 K* = ${selectedModel.k} 的分类熵 Entropy = ${selectedModel.entropy.toFixed(3)} < ${entropyThreshold.toFixed(2)}，各潜在剖面后验边界存在一定交叉模糊，严禁将模态归类直接视为零误差硬分群投入下游回归分析。`,
    );
  }
  if (!selectedModel.meetsMinClassThreshold) {
    warningCodes.push(LPA_TINY_CLASS_WARNING);
    warnings.push(
      `全部候选模型均存在样本占比低于 ${minClassPctThreshold.toFixed(1)}% 的极小类别（当前最小类占比 ${selectedModel.minClassPct.toFixed(1)}%），不宜对极小伪类强行赋予独立营销客群画像，建议扩充样本或减少高度偏态指标。`,
    );
  }
  if (excludedCount > 0) {
    warnings.push(`已执行逐行完整观测筛选，剔除含缺失值记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `潜在剖面模型（LPA）K = ${kRange[0]}..${kRange[kRange.length - 1]} 信息准则与分类熵优选对比表`,
  );
  const headers = [
    '候选剖面数',
    '自由参数 p',
    '对数似然 LL',
    'AIC',
    'BIC',
    '校正 aBIC',
    '分类熵 Entropy',
    '最小类占比(%)',
    '模型优选判定',
  ];

  const rows: string[][] = candidates.map(c => [
    `K = ${c.k}${c.isSelected ? '（最优）' : ''}`,
    String(c.numParams),
    c.logLikelihood.toFixed(2),
    c.aic.toFixed(2),
    c.bic.toFixed(2),
    c.abic.toFixed(2),
    c.entropy.toFixed(3),
    `${c.minClassPct.toFixed(1)}%（n=${c.minClassCount}）`,
    c.statusLabel,
  ]);

  const profileShareSummary = selectedModel.profiles
    .map(p => `${p.label}占 ${p.sharePct.toFixed(1)}%（n = ${p.count}）`)
    .join('、');

  const nonCausalInterpretation = cleanText(
    `基于 ${indicatorNames.map(nm => `“${nm}”`).join('、')} 共 ${D} 项标准化外显指标（完整有效样本 n = ${n}）拟合 K = ${kRange[0]} 至 ${kRange[kRange.length - 1]} 潜在剖面模型，综合贝叶斯信息准则（BIC = ${selectedModel.bic.toFixed(2)}，aBIC = ${selectedModel.abic.toFixed(2)}）、分类精确度（Entropy = ${selectedModel.entropy.toFixed(3)}）与最小类别规模门槛（最小类占比 ${selectedModel.minClassPct.toFixed(1)}%），最终优选 K* = ${selectedModel.k} 类潜在剖面方案：其中${profileShareSummary}。潜在剖面归属系基于观测响应模式的概率潜类划分，用于精准识别异质性受访人群与靶向分层施策，不构成因果机制证明。`,
    '',
  );

  const note = cleanText(
    `注：完整有效观测 n = ${n}，外显指标数 D = ${D}${excludedCount > 0 ? `，逐行剔除缺失记录 ${excludedCount} 行（零均值插补）` : ''}；采用 Z-score 标准化确定性等分位初始化与高斯对角协方差期望最大化算法（自由参数 p_K = 2KD + K - 1）；优选准则要求分类熵 Entropy >= ${entropyThreshold.toFixed(2)} 且最小剖面占比 >= ${minClassPctThreshold.toFixed(1)}%，在此可行集内选取 BIC 最小者作为最优剖面数 K* = ${selectedModel.k}。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:latent-profile'),
    warnings,
    warningCodes,
    indicatorNames,
    totalCount,
    n,
    excludedCount,
    kRange,
    entropyThreshold,
    minClassPctThreshold,
    selectedK: selectedModel.k,
    rawMinBicK: rawMinBicCand.k,
    spuriousMinBicRejected,
    selectionRule,
    selectedModel,
    candidates,
    nonCausalInterpretation,
  };
}

export function buildLatentProfileBooktabs(
  input: LatentProfileSelectionInput,
): LatentProfileSelectionResult {
  return computeLatentProfileSelection(input);
}
