/**
 * 调节简单斜率、多亚组异质性与准自然实验双重差分（DID）确定性机制引擎
 * （Grand-Finals Heterogeneity, Moderated Simple Slopes & Quasi-Experimental DID Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 闭式矩阵运算实现三大高阶机制模型：
 * 1. computeModeratedSimpleSlopes（Aiken & West, 1991）：
 *    逐行剔除缺失值（零均值插补），对自变量 X 与调节变量 W 强制执行均值中心化（Xc = X - X̄, Wc = W - W̄），
 *    对比中心化前后方差膨胀因子 VIF，核算交互项 Xc × Wc 的 ΔR² 与增量 F 检验，
 *    并基于协方差矩阵精确输出 -1 SD / Mean / +1 SD 三档简单斜率、HC1 稳健标准误、95% 置信区间与标准三线表；
 * 2. computeSubgroupHeterogeneity：
 *    按人口学或情境分层列分亚组估计关联斜率 β_g、95% 置信区间与亚组样本量 n_g，
 *    对 n_g < 30 自动标记小样本探索性警示，并通过全样本约束/非约束增量 F 检验与 Cochran Q 核算跨组交互显著性 p_interaction；
 * 3. computeDidQuasiExperiment：
 *    在多期面板或重复横截面数据上拟合 Treat × Post 条件净差异 δ_DID（HC1 异方差稳健标准误与精确 t 分布 95% 置信区间），
 *    严格拒绝无时期维度的单期纯横截面硬套 DID，同步输出事前平行趋势联合检验 p_pre 与事前中位虚拟干预期安慰剂核验。
 *
 * 零首屏包体积冲击：仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { chiSquareUpper, fUpper, tCritical, tTwoSided } from './inference.ts';

export const MODERATION_HIGH_VIF_THRESHOLD = 10.0;
export const MODERATION_POST_CENTERING_VIF_WARNING = 'MODERATION_POST_CENTERING_HIGH_VIF' as const;
export const MODERATION_PRE_CENTERING_VIF_RESOLVED = 'MODERATION_PRE_CENTERING_VIF_RESOLVED' as const;

export const SUBGROUP_SMALL_SAMPLE_THRESHOLD = 30;
export const SUBGROUP_SMALL_SAMPLE_WARNING = 'SUBGROUP_SMALL_SAMPLE_LT30' as const;
export const SUBGROUP_INTERACTION_SIGNIFICANT = 'SUBGROUP_INTERACTION_SIGNIFICANT' as const;

export const DID_PARALLEL_TREND_ALPHA = 0.05;
export const DID_PARALLEL_TREND_VIOLATED_WARNING = 'DID_PARALLEL_TREND_VIOLATED' as const;
export const DID_PLACEBO_SIGNIFICANT_WARNING = 'DID_PLACEBO_SIGNIFICANT' as const;
export const DID_SINGLE_PRE_PERIOD_WARNING = 'DID_SINGLE_PRE_PERIOD_LIMITATION' as const;

export type StandardErrorMode = 'hc1' | 'ols';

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

function formatSigned(value: number, digits = 3): string {
  if (!Number.isFinite(value)) return '—';
  const fixed = value.toFixed(digits);
  return fixed === `-0.${'0'.repeat(digits)}` ? `0.${'0'.repeat(digits)}` : fixed;
}

function formatCi(lower: number, upper: number, digits = 3): string {
  return `[${formatSigned(lower, digits)}, ${formatSigned(upper, digits)}]`;
}

// ============================================================================
// 确定性矩阵求逆、最小二乘与 HC1 异方差稳健协方差核心（Gauss-Jordan Partial Pivoting）
// ============================================================================

function invertSymmetricPositiveMatrix(matrix: readonly (readonly number[])[]): number[][] | null {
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
    for (let j = 0; j < 2 * p; j++) {
      aug[col][j] /= pivot;
    }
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

interface OlsFitResult {
  n: number;
  p: number;
  df: number;
  beta: number[];
  residuals: number[];
  rss: number;
  tss: number;
  rSquared: number;
  adjRSquared: number;
  covOls: number[][];
  covHc1: number[][];
  seOls: number[];
  seHc1: number[];
  usedRidgeFallback: boolean;
}

function fitOlsModel(designMatrix: readonly (readonly number[])[], y: readonly number[]): OlsFitResult {
  const n = y.length;
  const p = designMatrix[0]?.length ?? 0;
  if (n <= p || p === 0) {
    throw new Error(`有效样本量（n = ${n}）不足以估计包含 ${p} 个参数的回归模型，请补充观测或精简控制变量。`);
  }

  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i++) {
    const xi = designMatrix[i];
    const yi = y[i];
    for (let a = 0; a < p; a++) {
      const xia = xi[a];
      xty[a] += xia * yi;
      for (let b = a; b < p; b++) {
        xtx[a][b] += xia * xi[b];
      }
    }
  }
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < a; b++) {
      xtx[a][b] = xtx[b][a];
    }
  }

  let usedRidgeFallback = false;
  let xtxInv = invertSymmetricPositiveMatrix(xtx);
  if (!xtxInv) {
    usedRidgeFallback = true;
    const regularized = xtx.map((row, idx) =>
      row.map((val, colIdx) => (idx === colIdx && idx > 0 ? val + 1e-8 : idx === colIdx ? val + 1e-10 : val)),
    );
    xtxInv = invertSymmetricPositiveMatrix(regularized);
    if (!xtxInv) {
      throw new Error('自变量或协变量之间存在完全多重共线性（矩阵奇异），请检查是否选入了重复或常数变量。');
    }
  }

  const beta = new Array<number>(p).fill(0);
  for (let a = 0; a < p; a++) {
    let sum = 0;
    for (let b = 0; b < p; b++) {
      sum += xtxInv[a][b] * xty[b];
    }
    beta[a] = sum;
  }

  const yMean = sampleMean(y);
  let tss = 0;
  let rss = 0;
  const residuals = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const xi = designMatrix[i];
    let fitted = 0;
    for (let a = 0; a < p; a++) fitted += xi[a] * beta[a];
    const err = y[i] - fitted;
    residuals[i] = err;
    rss += err * err;
    const dy = y[i] - yMean;
    tss += dy * dy;
  }

  const df = n - p;
  const sigma2 = Math.max(0, rss / df);
  const rSquared = tss > 1e-12 ? Math.max(0, Math.min(1, 1 - rss / tss)) : 0;
  const adjRSquared = tss > 1e-12 && df > 0 ? 1 - ((1 - rSquared) * (n - 1)) / df : 0;

  const covOls: number[][] = Array.from({ length: p }, (_, a) =>
    Array.from({ length: p }, (__, b) => sigma2 * xtxInv![a][b]),
  );

  // Meat matrix M = sum_i e_i^2 x_i x_i^T, HC1 factor = n / (n - p)
  const meat: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let i = 0; i < n; i++) {
    const e2 = residuals[i] * residuals[i];
    const xi = designMatrix[i];
    for (let a = 0; a < p; a++) {
      const e2xa = e2 * xi[a];
      for (let b = a; b < p; b++) {
        meat[a][b] += e2xa * xi[b];
      }
    }
  }
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < a; b++) {
      meat[a][b] = meat[b][a];
    }
  }

  const hc1Scale = n / df;
  const temp: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < p; b++) {
      let s = 0;
      for (let c = 0; c < p; c++) s += xtxInv[a][c] * meat[c][b];
      temp[a][b] = s;
    }
  }
  const covHc1: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  for (let a = 0; a < p; a++) {
    for (let b = 0; b < p; b++) {
      let s = 0;
      for (let c = 0; c < p; c++) s += temp[a][c] * xtxInv[b][c];
      covHc1[a][b] = hc1Scale * s;
    }
  }

  const seOls = covOls.map((row, idx) => Math.sqrt(Math.max(1e-18, row[idx])));
  const seHc1 = covHc1.map((row, idx) => Math.sqrt(Math.max(1e-18, row[idx])));

  return {
    n,
    p,
    df,
    beta,
    residuals,
    rss,
    tss,
    rSquared,
    adjRSquared,
    covOls,
    covHc1,
    seOls,
    seHc1,
    usedRidgeFallback,
  };
}

/**
 * 计算预测变量列矩阵（不含截距列）中各列的精确方差膨胀因子 VIF_j = 1 / (1 - R_j^2)。
 */
export function computePredictorVifs(predictorColumns: readonly (readonly number[])[]): number[] {
  const k = predictorColumns.length;
  if (k === 0) return [];
  if (k === 1) return [1.0];
  const n = predictorColumns[0].length;
  if (n <= k) {
    return new Array<number>(k).fill(Number.POSITIVE_INFINITY);
  }

  return predictorColumns.map((targetCol, targetIdx) => {
    const targetSd = sampleSd(targetCol);
    if (!(targetSd > 1e-12)) return Number.POSITIVE_INFINITY;
    const design: number[][] = Array.from({ length: n }, (_, rowIdx) => {
      const row = [1];
      for (let j = 0; j < k; j++) {
        if (j !== targetIdx) row.push(predictorColumns[j][rowIdx]);
      }
      return row;
    });
    const fit = fitOlsModel(design, targetCol);
    if (fit.rSquared >= 1 - 1e-10) return 9999.99;
    return 1 / (1 - fit.rSquared);
  });
}

// ============================================================================
// 模型一：均值中心化调节效应与三档简单斜率分解（Aiken & West, 1991）
// ============================================================================

export interface ModeratedSimpleSlopesInput {
  outcome: readonly (number | null | undefined)[];
  predictor: readonly (number | null | undefined)[];
  moderator: readonly (number | null | undefined)[];
  covariates?: readonly (readonly (number | null | undefined)[])[];
  outcomeName?: string;
  predictorName?: string;
  moderatorName?: string;
  covariateNames?: readonly string[];
  seType?: StandardErrorMode;
  caption?: string;
  label?: string;
}

export interface ModerationVifSummary {
  predictor: number;
  moderator: number;
  interaction: number;
  covariates: number[];
  maxVif: number;
}

export interface ModerationCoefficientRow {
  term: string;
  estimate: number;
  se: number;
  hc1Se: number;
  olsSe: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  vifBefore: number | null;
  vifAfter: number | null;
}

export interface SimpleSlopeTier {
  level: 'low_minus_1sd' | 'mean' | 'high_plus_1sd';
  label: string;
  centeredModeratorValue: number;
  rawModeratorValue: number;
  slope: number;
  se: number;
  hc1Se: number;
  olsSe: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  hc1CiLower: number;
  hc1CiUpper: number;
  olsCiLower: number;
  olsCiUpper: number;
  significantAt005: boolean;
  interceptAtMeanCovariates: number;
}

export interface ModeratedSimpleSlopesResult extends EmpiricalBooktabsExhibit {
  outcomeName: string;
  predictorName: string;
  moderatorName: string;
  covariateNames: string[];
  seType: StandardErrorMode;
  totalCount: number;
  n: number;
  excludedCount: number;
  dfMain: number;
  dfFull: number;
  predictorMean: number;
  predictorSd: number;
  moderatorMean: number;
  moderatorSd: number;
  rSquaredMain: number;
  rSquaredFull: number;
  adjRSquaredFull: number;
  deltaRSquared: number;
  fDeltaRSquared: number;
  pDeltaRSquared: number;
  pDeltaFormatted: string;
  vifBeforeCentering: ModerationVifSummary;
  vifAfterCentering: ModerationVifSummary;
  vifDropRatio: number;
  interactionTerm: ModerationCoefficientRow;
  coefficients: ModerationCoefficientRow[];
  simpleSlopes: [SimpleSlopeTier, SimpleSlopeTier, SimpleSlopeTier];
  nonCausalInterpretation: string;
}

export function computeModeratedSimpleSlopes(
  input: ModeratedSimpleSlopesInput,
): ModeratedSimpleSlopesResult {
  if (!input || !Array.isArray(input.outcome) || !Array.isArray(input.predictor) || !Array.isArray(input.moderator)) {
    throw new Error('请完整提供因变量 Y、核心自变量 X 与调节变量 W 的数值序列。');
  }

  const totalCount = input.outcome.length;
  if (input.predictor.length !== totalCount || input.moderator.length !== totalCount) {
    throw new Error('因变量、核心自变量与调节变量的序列长度必须完全一致。');
  }

  const rawCovs = input.covariates ?? [];
  for (const cov of rawCovs) {
    if (!Array.isArray(cov) || cov.length !== totalCount) {
      throw new Error('控制变量序列长度必须与因变量记录数一致。');
    }
  }

  const outcomeName = cleanText(input.outcomeName, '结果变量');
  const predictorName = cleanText(input.predictorName, '核心自变量');
  const moderatorName = cleanText(input.moderatorName, '调节变量');
  const covariateNames = rawCovs.map((_, idx) =>
    cleanText(input.covariateNames?.[idx], `控制变量 ${idx + 1}`),
  );
  const seType: StandardErrorMode = input.seType ?? 'hc1';

  // 逐行缺失剔除（严禁均值插补）
  const yClean: number[] = [];
  const xClean: number[] = [];
  const wClean: number[] = [];
  const covsClean: number[][] = rawCovs.map(() => []);

  for (let i = 0; i < totalCount; i++) {
    const yv = input.outcome[i];
    const xv = input.predictor[i];
    const wv = input.moderator[i];
    if (!isValidNumber(yv) || !isValidNumber(xv) || !isValidNumber(wv)) continue;
    let covOk = true;
    for (let j = 0; j < rawCovs.length; j++) {
      if (!isValidNumber(rawCovs[j][i])) {
        covOk = false;
        break;
      }
    }
    if (!covOk) continue;
    yClean.push(yv);
    xClean.push(xv);
    wClean.push(wv);
    for (let j = 0; j < rawCovs.length; j++) {
      covsClean[j].push(rawCovs[j][i] as number);
    }
  }

  const n = yClean.length;
  const excludedCount = totalCount - n;
  const minRequired = 4 + covsClean.length + 10;
  if (n < minRequired) {
    throw new Error(
      `调节效应与简单斜率检验要求剔除缺失值后的完整观测不少于 ${minRequired} 份（当前完整观测 n = ${n}）。`,
    );
  }

  const predictorMean = sampleMean(xClean);
  const predictorSd = sampleSd(xClean, predictorMean);
  const moderatorMean = sampleMean(wClean);
  const moderatorSd = sampleSd(wClean, moderatorMean);
  const outcomeSd = sampleSd(yClean);

  if (!(predictorSd > 1e-10) || !(moderatorSd > 1e-10) || !(outcomeSd > 1e-10)) {
    throw new Error('因变量、核心自变量与调节变量均须具备非零方差，常数列无法检验交互调节效应。');
  }
  for (let j = 0; j < covsClean.length; j++) {
    if (!(sampleSd(covsClean[j]) > 1e-10)) {
      throw new Error(`控制变量“${covariateNames[j]}”在有效样本中缺乏变异，请移除常数列后重试。`);
    }
  }

  // 强制均值中心化：Xc = X - X̄, Wc = W - W̄
  const xCentered = xClean.map(v => v - predictorMean);
  const wCentered = wClean.map(v => v - moderatorMean);
  const rawInteraction = xClean.map((v, i) => v * wClean[i]);
  const centeredInteraction = xCentered.map((v, i) => v * wCentered[i]);

  if (!(sampleSd(centeredInteraction) > 1e-10)) {
    throw new Error('中心化交互项（Xc × Wc）方差趋近于零，无法识别调节效应。');
  }

  const rawVifs = computePredictorVifs([xClean, wClean, rawInteraction, ...covsClean]);
  const centeredVifs = computePredictorVifs([xCentered, wCentered, centeredInteraction, ...covsClean]);

  const vifBeforeCentering: ModerationVifSummary = {
    predictor: rawVifs[0],
    moderator: rawVifs[1],
    interaction: rawVifs[2],
    covariates: rawVifs.slice(3),
    maxVif: Math.max(...rawVifs),
  };
  const vifAfterCentering: ModerationVifSummary = {
    predictor: centeredVifs[0],
    moderator: centeredVifs[1],
    interaction: centeredVifs[2],
    covariates: centeredVifs.slice(3),
    maxVif: Math.max(...centeredVifs),
  };

  // 层级步骤 1：仅含中心化主效应与控制变量
  const designMain = Array.from({ length: n }, (_, i) => [
    1,
    xCentered[i],
    wCentered[i],
    ...covsClean.map(col => col[i]),
  ]);
  const fitMain = fitOlsModel(designMain, yClean);

  // 层级步骤 2：纳入中心化交互项 Xc × Wc
  const designFull = Array.from({ length: n }, (_, i) => [
    1,
    xCentered[i],
    wCentered[i],
    centeredInteraction[i],
    ...covsClean.map(col => col[i]),
  ]);
  const fitFull = fitOlsModel(designFull, yClean);

  const deltaRSquared = Math.max(0, fitFull.rSquared - fitMain.rSquared);
  const rssDiff = Math.max(0, fitMain.rss - fitFull.rss);
  const mseFull = fitFull.rss / fitFull.df;
  const fDeltaRSquared = mseFull > 1e-16 ? rssDiff / mseFull : 0;
  const pDeltaRSquared = fUpper(fDeltaRSquared, 1, fitFull.df);
  const pDeltaFormatted = formatEmpiricalP(pDeltaRSquared, true);

  const tCrit = tCritical(0.05, fitFull.df);
  const activeSe = seType === 'hc1' ? fitFull.seHc1 : fitFull.seOls;
  const activeCov = seType === 'hc1' ? fitFull.covHc1 : fitFull.covOls;

  const termNames = [
    '截距项',
    `${predictorName}（均值中心化 Xc）`,
    `${moderatorName}（均值中心化 Wc）`,
    `中心化交互项（Xc × Wc）`,
    ...covariateNames,
  ];

  const coefficients: ModerationCoefficientRow[] = termNames.map((term, idx) => {
    const est = fitFull.beta[idx];
    const se = activeSe[idx];
    const tStat = est / se;
    const pValue = tTwoSided(tStat, fitFull.df);
    return {
      term,
      estimate: est,
      se,
      hc1Se: fitFull.seHc1[idx],
      olsSe: fitFull.seOls[idx],
      tStat,
      pValue,
      pFormatted: formatEmpiricalP(pValue, false),
      ciLower: est - tCrit * se,
      ciUpper: est + tCrit * se,
      vifBefore: idx === 0 ? null : rawVifs[idx - 1],
      vifAfter: idx === 0 ? null : centeredVifs[idx - 1],
    };
  });

  const interactionTerm = coefficients[3];
  const covMeans = covsClean.map(col => sampleMean(col));
  let covContributionAtMean = 0;
  for (let j = 0; j < covMeans.length; j++) {
    covContributionAtMean += fitFull.beta[4 + j] * covMeans[j];
  }

  // 三档调节水平简单斜率：-1 SD / Mean / +1 SD
  const slopeSpecs: readonly { level: SimpleSlopeTier['level']; label: string; wStar: number }[] = [
    { level: 'low_minus_1sd', label: '低调节水平（-1 SD）', wStar: -moderatorSd },
    { level: 'mean', label: '均值调节水平（Mean）', wStar: 0 },
    { level: 'high_plus_1sd', label: '高调节水平（+1 SD）', wStar: moderatorSd },
  ];

  const simpleSlopes = slopeSpecs.map(({ level, label, wStar }): SimpleSlopeTier => {
    const slope = fitFull.beta[1] + fitFull.beta[3] * wStar;
    const varHc1 = Math.max(
      1e-18,
      fitFull.covHc1[1][1] + 2 * wStar * fitFull.covHc1[1][3] + wStar * wStar * fitFull.covHc1[3][3],
    );
    const varOls = Math.max(
      1e-18,
      fitFull.covOls[1][1] + 2 * wStar * fitFull.covOls[1][3] + wStar * wStar * fitFull.covOls[3][3],
    );
    const hc1Se = Math.sqrt(varHc1);
    const olsSe = Math.sqrt(varOls);
    const varActive = Math.max(
      1e-18,
      activeCov[1][1] + 2 * wStar * activeCov[1][3] + wStar * wStar * activeCov[3][3],
    );
    const se = Math.sqrt(varActive);
    const tStat = slope / se;
    const pValue = tTwoSided(tStat, fitFull.df);
    return {
      level,
      label,
      centeredModeratorValue: wStar,
      rawModeratorValue: moderatorMean + wStar,
      slope,
      se,
      hc1Se,
      olsSe,
      tStat,
      pValue,
      pFormatted: formatEmpiricalP(pValue, false),
      ciLower: slope - tCrit * se,
      ciUpper: slope + tCrit * se,
      hc1CiLower: slope - tCrit * hc1Se,
      hc1CiUpper: slope + tCrit * hc1Se,
      olsCiLower: slope - tCrit * olsSe,
      olsCiUpper: slope + tCrit * olsSe,
      significantAt005: pValue < 0.05,
      interceptAtMeanCovariates: fitFull.beta[0] + fitFull.beta[2] * wStar + covContributionAtMean,
    };
  }) as [SimpleSlopeTier, SimpleSlopeTier, SimpleSlopeTier];

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (vifBeforeCentering.maxVif >= MODERATION_HIGH_VIF_THRESHOLD && vifAfterCentering.maxVif < MODERATION_HIGH_VIF_THRESHOLD) {
    warningCodes.push(MODERATION_PRE_CENTERING_VIF_RESOLVED);
    warnings.push(
      `未中心化前乘积交互项引发严重非本质多重共线性（最大 VIF = ${vifBeforeCentering.maxVif.toFixed(2)} >= 10），经强制均值中心化后最大 VIF 降至 ${vifAfterCentering.maxVif.toFixed(2)}（< 10），估计稳定性已通过诊断。`,
    );
  }
  if (vifAfterCentering.maxVif >= MODERATION_HIGH_VIF_THRESHOLD) {
    warningCodes.push(MODERATION_POST_CENTERING_VIF_WARNING);
    warnings.push(
      `均值中心化后最大方差膨胀因子仍达 VIF = ${vifAfterCentering.maxVif.toFixed(2)}（>= 10），提示自变量、调节变量或协变量间存在实质共线性，建议精简高度相关的控制变量。`,
    );
  }
  if (excludedCount > 0) {
    warnings.push(`已执行逐行完整观测筛选，剔除含缺失值记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `${predictorName}与${moderatorName}均值中心化交互调节效应及三档简单斜率分解表`,
  );
  const seLabel = seType === 'hc1' ? '稳健标准误 SE' : '标准误 SE';
  const headers = [
    '模型项 / 调节水平',
    '系数 / 简单斜率',
    seLabel,
    't 统计量',
    'p 值',
    '95% 置信区间',
    '共线性 / 条件取值',
  ];

  const rows: string[][] = [
    [
      coefficients[1].term,
      formatSigned(coefficients[1].estimate, 3),
      coefficients[1].se.toFixed(3),
      formatSigned(coefficients[1].tStat, 2),
      coefficients[1].pFormatted,
      formatCi(coefficients[1].ciLower, coefficients[1].ciUpper, 3),
      `VIF: ${vifBeforeCentering.predictor.toFixed(2)} -> ${vifAfterCentering.predictor.toFixed(2)}`,
    ],
    [
      coefficients[2].term,
      formatSigned(coefficients[2].estimate, 3),
      coefficients[2].se.toFixed(3),
      formatSigned(coefficients[2].tStat, 2),
      coefficients[2].pFormatted,
      formatCi(coefficients[2].ciLower, coefficients[2].ciUpper, 3),
      `VIF: ${vifBeforeCentering.moderator.toFixed(2)} -> ${vifAfterCentering.moderator.toFixed(2)}`,
    ],
    [
      coefficients[3].term,
      formatSigned(coefficients[3].estimate, 3),
      coefficients[3].se.toFixed(3),
      formatSigned(coefficients[3].tStat, 2),
      coefficients[3].pFormatted,
      formatCi(coefficients[3].ciLower, coefficients[3].ciUpper, 3),
      `VIF: ${vifBeforeCentering.interaction.toFixed(2)} -> ${vifAfterCentering.interaction.toFixed(2)}；ΔR² = ${deltaRSquared.toFixed(4)}`,
    ],
    ...simpleSlopes.map(tier => [
      `简单斜率：${tier.label}`,
      formatSigned(tier.slope, 3),
      tier.se.toFixed(3),
      formatSigned(tier.tStat, 2),
      tier.pFormatted,
      formatCi(tier.ciLower, tier.ciUpper, 3),
      `W = ${tier.rawModeratorValue.toFixed(2)}（Wc = ${formatSigned(tier.centeredModeratorValue, 2)}）`,
    ]),
  ];

  const lowTier = simpleSlopes[0];
  const highTier = simpleSlopes[2];
  const modSigText =
    interactionTerm.pValue < 0.05
      ? `中心化交互项系数显著（b = ${formatSigned(interactionTerm.estimate, 3)}，${formatEmpiricalP(interactionTerm.pValue, true)}，ΔR² = ${deltaRSquared.toFixed(4)}），表明“${moderatorName}”对“${predictorName}”与“${outcomeName}”之间的条件关联强度具有显著调节作用：在低调节水平（-1 SD）下简单斜率为 ${formatSigned(lowTier.slope, 3)}（95% CI ${formatCi(lowTier.ciLower, lowTier.ciUpper, 3)}），在高调节水平（+1 SD）下简单斜率变为 ${formatSigned(highTier.slope, 3)}（95% CI ${formatCi(highTier.ciLower, highTier.ciUpper, 3)}）`
      : `中心化交互项未达 0.05 统计显著性门槛（b = ${formatSigned(interactionTerm.estimate, 3)}，${formatEmpiricalP(interactionTerm.pValue, true)}，ΔR² = ${deltaRSquared.toFixed(4)}），各调节水平下的简单斜率未呈现显著分化`;

  const nonCausalInterpretation = cleanText(
    `对“${predictorName}”与“${moderatorName}”执行均值中心化后，模型最大方差膨胀因子由 ${vifBeforeCentering.maxVif.toFixed(2)} 降至 ${vifAfterCentering.maxVif.toFixed(2)}，${modSigText}。上述结论反映观测数据中的条件边际关联差异，不等同于随机干预实验下的净因果效应。`,
    '',
  );

  const covNote = covariateNames.length > 0 ? `已控制 ${covariateNames.join('、')}；` : '';
  const note = cleanText(
    `注：完整有效观测 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失值 ${excludedCount} 行，零均值插补）` : ''}；${covNote}模型已对自变量与调节变量强制均值中心化（X̄ = ${predictorMean.toFixed(2)}，SD = ${predictorSd.toFixed(2)}；W̄ = ${moderatorMean.toFixed(2)}，SD = ${moderatorSd.toFixed(2)}），中心化前后最大 VIF 分别为 ${vifBeforeCentering.maxVif.toFixed(2)} 与 ${vifAfterCentering.maxVif.toFixed(2)}；主效应模型 R² = ${fitMain.rSquared.toFixed(4)}，交互全模型 R² = ${fitFull.rSquared.toFixed(4)}，ΔR² = ${deltaRSquared.toFixed(4)}，F(1, ${fitFull.df}) = ${fDeltaRSquared.toFixed(2)}（${pDeltaFormatted}）；采用 ${seType === 'hc1' ? 'HC1 异方差稳健标准误' : '经典最小二乘标准误'}，极小概率值按 p < 0.0001 报告。`,
    '',
  );

  const vifDropRatio =
    vifAfterCentering.maxVif > 0 ? vifBeforeCentering.maxVif / vifAfterCentering.maxVif : 1;

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:moderation-slopes'),
    warnings,
    warningCodes,
    outcomeName,
    predictorName,
    moderatorName,
    covariateNames,
    seType,
    totalCount,
    n,
    excludedCount,
    dfMain: fitMain.df,
    dfFull: fitFull.df,
    predictorMean,
    predictorSd,
    moderatorMean,
    moderatorSd,
    rSquaredMain: fitMain.rSquared,
    rSquaredFull: fitFull.rSquared,
    adjRSquaredFull: fitFull.adjRSquared,
    deltaRSquared,
    fDeltaRSquared,
    pDeltaRSquared,
    pDeltaFormatted,
    vifBeforeCentering,
    vifAfterCentering,
    vifDropRatio,
    interactionTerm,
    coefficients,
    simpleSlopes,
    nonCausalInterpretation,
  };
}

export function buildModeratedSimpleSlopesBooktabs(
  input: ModeratedSimpleSlopesInput,
): ModeratedSimpleSlopesResult {
  return computeModeratedSimpleSlopes(input);
}

// ============================================================================
// 模型二：多亚组异质性效应森林分析与跨组交互显著性检验
// ============================================================================

export interface SubgroupHeterogeneityInput {
  outcome: readonly (number | null | undefined)[];
  predictor: readonly (number | null | undefined)[];
  subgroup: readonly (string | number | null | undefined)[];
  covariates?: readonly (readonly (number | null | undefined)[])[];
  outcomeName?: string;
  predictorName?: string;
  subgroupName?: string;
  covariateNames?: readonly string[];
  smallSampleThreshold?: number;
  seType?: StandardErrorMode;
  preserveGroupOrder?: boolean;
  caption?: string;
  label?: string;
}

export interface SubgroupEstimateItem {
  group: string;
  n: number;
  sharePct: number;
  beta: number;
  se: number;
  hc1Se: number;
  olsSe: number;
  df: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  hc1CiLower: number;
  hc1CiUpper: number;
  olsCiLower: number;
  olsCiUpper: number;
  rSquared: number;
  isSmallSample: boolean;
  statusLabel: string;
}

export interface SubgroupHeterogeneityResult extends EmpiricalBooktabsExhibit {
  outcomeName: string;
  predictorName: string;
  subgroupName: string;
  covariateNames: string[];
  seType: StandardErrorMode;
  smallSampleThreshold: number;
  totalCount: number;
  n: number;
  excludedCount: number;
  suppressedGroups: { group: string; n: number }[];
  overall: {
    n: number;
    beta: number;
    se: number;
    hc1Se: number;
    olsSe: number;
    df: number;
    tStat: number;
    pValue: number;
    pFormatted: string;
    ciLower: number;
    ciUpper: number;
    rSquared: number;
  };
  subgroups: SubgroupEstimateItem[];
  smallSampleGroups: string[];
  hasSmallSampleWarning: boolean;
  fInteraction: number;
  dfInteractionNum: number;
  dfInteractionDen: number;
  pInteraction: number;
  pInteractionFormatted: string;
  cochranQ: number;
  cochranP: number;
  iSquaredPct: number;
  hasSignReversal: boolean;
  nonCausalInterpretation: string;
}

export function computeSubgroupHeterogeneity(
  input: SubgroupHeterogeneityInput,
): SubgroupHeterogeneityResult {
  if (!input || !Array.isArray(input.outcome) || !Array.isArray(input.predictor) || !Array.isArray(input.subgroup)) {
    throw new Error('请完整提供因变量 Y、核心自变量 X 与分层亚组标识列。');
  }

  const totalCount = input.outcome.length;
  if (input.predictor.length !== totalCount || input.subgroup.length !== totalCount) {
    throw new Error('因变量、核心自变量与分层亚组序列长度必须一致。');
  }

  const rawCovs = input.covariates ?? [];
  for (const cov of rawCovs) {
    if (!Array.isArray(cov) || cov.length !== totalCount) {
      throw new Error('控制变量序列长度必须与因变量记录数一致。');
    }
  }

  const outcomeName = cleanText(input.outcomeName, '结果变量');
  const predictorName = cleanText(input.predictorName, '核心自变量');
  const subgroupName = cleanText(input.subgroupName, '分层维度');
  const covariateNames = rawCovs.map((_, idx) =>
    cleanText(input.covariateNames?.[idx], `控制变量 ${idx + 1}`),
  );
  const smallSampleThreshold = Math.max(10, Math.trunc(input.smallSampleThreshold ?? SUBGROUP_SMALL_SAMPLE_THRESHOLD));
  const seType: StandardErrorMode = input.seType ?? 'hc1';

  interface CleanRow {
    y: number;
    x: number;
    grp: string;
    covs: number[];
  }
  const cleanRows: CleanRow[] = [];
  const groupAppearanceOrder: string[] = [];

  for (let i = 0; i < totalCount; i++) {
    const yv = input.outcome[i];
    const xv = input.predictor[i];
    const gvRaw = input.subgroup[i];
    if (!isValidNumber(yv) || !isValidNumber(xv) || gvRaw === null || gvRaw === undefined) continue;
    if (typeof gvRaw === 'number' && !Number.isFinite(gvRaw)) continue;
    const grp = cleanText(String(gvRaw), '');
    if (!grp) continue;

    const cVec: number[] = [];
    let covOk = true;
    for (let j = 0; j < rawCovs.length; j++) {
      const cv = rawCovs[j][i];
      if (!isValidNumber(cv)) {
        covOk = false;
        break;
      }
      cVec.push(cv);
    }
    if (!covOk) continue;

    if (!groupAppearanceOrder.includes(grp)) groupAppearanceOrder.push(grp);
    cleanRows.push({ y: yv, x: xv, grp, covs: cVec });
  }

  if (cleanRows.length < 12) {
    throw new Error(`剔除缺失值后的有效样本不足 12 份（当前 n = ${cleanRows.length}），无法开展多亚组异质性分析。`);
  }

  const bucketMap = new Map<string, CleanRow[]>();
  for (const r of cleanRows) {
    const list = bucketMap.get(r.grp);
    if (list) list.push(r);
    else bucketMap.set(r.grp, [r]);
  }

  const minCellSize = 5;
  const suppressedGroups: { group: string; n: number }[] = [];
  const activeGroupNames: string[] = [];

  for (const grp of groupAppearanceOrder) {
    const bucket = bucketMap.get(grp) ?? [];
    const xVals = bucket.map(b => b.x);
    const yVals = bucket.map(b => b.y);
    if (bucket.length < minCellSize || !(sampleSd(xVals) > 1e-10) || !(sampleSd(yVals) > 1e-10)) {
      suppressedGroups.push({ group: grp, n: bucket.length });
    } else {
      activeGroupNames.push(grp);
    }
  }

  if (activeGroupNames.length < 2) {
    throw new Error('满足最低可估计样本量（n_g >= 5 且变量具非零方差）的亚组不足 2 个，无法开展跨组异质性比较。');
  }
  if (activeGroupNames.length > 15) {
    throw new Error(`分层列包含 ${activeGroupNames.length} 个细碎类别（上限 15 个），请先归并相邻类别后再执行亚组森林分析。`);
  }

  if (!input.preserveGroupOrder) {
    activeGroupNames.sort((a, b) => {
      const diff = (bucketMap.get(b)?.length ?? 0) - (bucketMap.get(a)?.length ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b, 'zh-CN');
    });
  }

  const retainedRows = cleanRows.filter(r => activeGroupNames.includes(r.grp));
  const n = retainedRows.length;
  const excludedCount = totalCount - n;

  // 全样本筛选非退化控制变量
  const nonConstantCovIndices: number[] = [];
  for (let j = 0; j < rawCovs.length; j++) {
    const vals = retainedRows.map(r => r.covs[j]);
    if (sampleSd(vals) > 1e-10) nonConstantCovIndices.push(j);
  }

  const overallDesign = retainedRows.map(r => [
    1,
    r.x,
    ...nonConstantCovIndices.map(j => r.covs[j]),
  ]);
  const overallFit = fitOlsModel(
    overallDesign,
    retainedRows.map(r => r.y),
  );
  const overallSe = seType === 'hc1' ? overallFit.seHc1[1] : overallFit.seOls[1];
  const overallTCrit = tCritical(0.05, overallFit.df);
  const overallT = overallFit.beta[1] / overallSe;
  const overallP = tTwoSided(overallT, overallFit.df);

  const overall = {
    n,
    beta: overallFit.beta[1],
    se: overallSe,
    hc1Se: overallFit.seHc1[1],
    olsSe: overallFit.seOls[1],
    df: overallFit.df,
    tStat: overallT,
    pValue: overallP,
    pFormatted: formatEmpiricalP(overallP, false),
    ciLower: overallFit.beta[1] - overallTCrit * overallSe,
    ciUpper: overallFit.beta[1] + overallTCrit * overallSe,
    rSquared: overallFit.rSquared,
  };

  // 各亚组独立回归估计
  const subgroups: SubgroupEstimateItem[] = activeGroupNames.map(grp => {
    const rowsG = bucketMap.get(grp)!;
    const ng = rowsG.length;
    // 仅保留在当前亚组内具非零方差且不超自由度的协变量
    const validSubCovs: number[] = [];
    for (const j of nonConstantCovIndices) {
      if (2 + validSubCovs.length + 1 >= ng - 2) break;
      if (sampleSd(rowsG.map(r => r.covs[j])) > 1e-10) {
        validSubCovs.push(j);
      }
    }
    const subDesign = rowsG.map(r => [1, r.x, ...validSubCovs.map(j => r.covs[j])]);
    const subFit = fitOlsModel(
      subDesign,
      rowsG.map(r => r.y),
    );
    const beta = subFit.beta[1];
    const hc1Se = subFit.seHc1[1];
    const olsSe = subFit.seOls[1];
    const se = seType === 'hc1' ? hc1Se : olsSe;
    const tCritG = tCritical(0.05, subFit.df);
    const tStat = beta / se;
    const pValue = tTwoSided(tStat, subFit.df);
    const isSmallSample = ng < smallSampleThreshold;
    const sharePct = (ng / n) * 100;

    return {
      group: grp,
      n: ng,
      sharePct,
      beta,
      se,
      hc1Se,
      olsSe,
      df: subFit.df,
      tStat,
      pValue,
      pFormatted: formatEmpiricalP(pValue, false),
      ciLower: beta - tCritG * se,
      ciUpper: beta + tCritG * se,
      hc1CiLower: beta - tCritG * hc1Se,
      hc1CiUpper: beta + tCritG * hc1Se,
      olsCiLower: beta - tCritG * olsSe,
      olsCiUpper: beta + tCritG * olsSe,
      rSquared: subFit.rSquared,
      isSmallSample,
      statusLabel: isSmallSample
        ? `小样本警示（n_g < ${smallSampleThreshold}）`
        : `样本稳健（占 ${sharePct.toFixed(1)}%）`,
    };
  });

  // 跨组交互显著性增量 F 检验（全样本约束模型 vs 含 Group × X 交互非约束模型）
  const G = activeGroupNames.length;
  // 排除与分组哑变量完全共线的控制变量
  const pooledCovIndices = nonConstantCovIndices.filter(j => {
    // 若某控制变量在所有亚组内部方差均为 0，则其与分组哑变量完全共线
    return activeGroupNames.some(grp => sampleSd((bucketMap.get(grp) ?? []).map(r => r.covs[j])) > 1e-10);
  });

  const yPooled = retainedRows.map(r => r.y);
  const restrictedDesign = retainedRows.map(r => {
    const dummies = activeGroupNames.slice(1).map(gName => (r.grp === gName ? 1 : 0));
    return [1, r.x, ...dummies, ...pooledCovIndices.map(j => r.covs[j])];
  });
  const unrestrictedDesign = retainedRows.map(r => {
    const dummies = activeGroupNames.slice(1).map(gName => (r.grp === gName ? 1 : 0));
    const interactions = dummies.map(d => d * r.x);
    return [1, r.x, ...dummies, ...interactions, ...pooledCovIndices.map(j => r.covs[j])];
  });

  const dfInteractionNum = G - 1;
  let fInteraction = 0;
  let dfInteractionDen = Math.max(1, n - (2 * G + pooledCovIndices.length));
  let pInteraction = 1;

  if (n > unrestrictedDesign[0].length + 1) {
    const fitRestricted = fitOlsModel(restrictedDesign, yPooled);
    const fitUnrestricted = fitOlsModel(unrestrictedDesign, yPooled);
    dfInteractionDen = fitUnrestricted.df;
    const rssDrop = Math.max(0, fitRestricted.rss - fitUnrestricted.rss);
    const mseUnres = fitUnrestricted.rss / fitUnrestricted.df;
    fInteraction = mseUnres > 1e-16 ? (rssDrop / dfInteractionNum) / mseUnres : 0;
    pInteraction = fUpper(fInteraction, dfInteractionNum, dfInteractionDen);
  }

  // Cochran's Q 与 I² 异质性补充指标
  const weights = subgroups.map(s => 1 / Math.max(1e-16, s.se * s.se));
  const weightSum = weights.reduce((acc, w) => acc + w, 0);
  const weightedMeanBeta =
    subgroups.reduce((acc, s, idx) => acc + weights[idx] * s.beta, 0) / Math.max(1e-16, weightSum);
  const cochranQ = subgroups.reduce(
    (acc, s, idx) => acc + weights[idx] * (s.beta - weightedMeanBeta) ** 2,
    0,
  );
  const cochranP = chiSquareUpper(cochranQ, G - 1);
  const iSquaredPct = cochranQ > G - 1 && cochranQ > 0 ? ((cochranQ - (G - 1)) / cochranQ) * 100 : 0;

  // 若样本极小致非约束自由度不足，回退至 Cochran Q 的显著性
  if (n <= unrestrictedDesign[0].length + 1) {
    pInteraction = cochranP;
  }
  const pInteractionFormatted = formatEmpiricalP(pInteraction, true);

  const smallSampleGroups = subgroups.filter(s => s.isSmallSample).map(s => s.group);
  const hasSmallSampleWarning = smallSampleGroups.length > 0;
  const hasSigPositive = subgroups.some(s => s.beta > 0 && s.pValue < 0.05);
  const hasSigNegative = subgroups.some(s => s.beta < 0 && s.pValue < 0.05);
  const hasSignReversal = hasSigPositive && hasSigNegative;

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  if (hasSmallSampleWarning) {
    warningCodes.push(SUBGROUP_SMALL_SAMPLE_WARNING);
    warnings.push(
      `亚组 ${smallSampleGroups.map(g => `“${g}”`).join('、')} 的有效样本量低于 ${smallSampleThreshold} 份（n_g < ${smallSampleThreshold}），小样本自由度受限导致置信区间较宽，仅作探索性参考，不宜单独作为全域推论依据。`,
    );
  }
  if (pInteraction < 0.05) {
    warningCodes.push(SUBGROUP_INTERACTION_SIGNIFICANT);
    warnings.push(
      `跨亚组交互检验显著（F(${dfInteractionNum}, ${dfInteractionDen}) = ${fInteraction.toFixed(2)}，${pInteractionFormatted}），表明不同“${subgroupName}”群体间的关联效应存在实质性结构分化。`,
    );
  }
  if (suppressedGroups.length > 0) {
    warnings.push(
      `已自动略去样本不足 5 份或零方差的稀疏类别：${suppressedGroups.map(g => `${g.group}（n = ${g.n}）`).join('、')}。`,
    );
  }
  if (excludedCount > 0) {
    warnings.push(`逐行剔除缺失或稀疏未入模记录共 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `按${subgroupName}分层的“${predictorName}—${outcomeName}”多亚组异质性效应及交互检验表`,
  );
  const headers = [
    '分层亚组',
    '有效样本 n_g',
    '关联效应 β_g',
    seType === 'hc1' ? '稳健标准误 SE' : '标准误 SE',
    '95% 置信区间',
    '双侧 p 值',
    '样本量级与异质性核验',
  ];

  const rows: string[][] = [
    [
      '全样本基准（Overall）',
      String(overall.n),
      formatSigned(overall.beta, 3),
      overall.se.toFixed(3),
      formatCi(overall.ciLower, overall.ciUpper, 3),
      overall.pFormatted,
      `跨组交互 F = ${fInteraction.toFixed(2)}（${pInteractionFormatted}）`,
    ],
    ...subgroups.map(s => [
      s.group,
      String(s.n),
      formatSigned(s.beta, 3),
      s.se.toFixed(3),
      formatCi(s.ciLower, s.ciUpper, 3),
      s.pFormatted,
      s.statusLabel,
    ]),
  ];

  const sortedByBeta = [...subgroups].sort((a, b) => b.beta - a.beta);
  const topGroup = sortedByBeta[0];
  const lowGroup = sortedByBeta[sortedByBeta.length - 1];

  const hetSummary =
    pInteraction < 0.05
      ? `跨组交互检验呈统计显著（F(${dfInteractionNum}, ${dfInteractionDen}) = ${fInteraction.toFixed(2)}，${pInteractionFormatted}，I² = ${iSquaredPct.toFixed(1)}%），证实关联强度在不同“${subgroupName}”亚组间存在显著异质性：其中“${topGroup.group}”亚组关联斜率为 ${formatSigned(topGroup.beta, 3)}（95% CI ${formatCi(topGroup.ciLower, topGroup.ciUpper, 3)}，n_g = ${topGroup.n}），而“${lowGroup.group}”亚组为 ${formatSigned(lowGroup.beta, 3)}（95% CI ${formatCi(lowGroup.ciLower, lowGroup.ciUpper, 3)}，n_g = ${lowGroup.n}）`
      : `跨组交互检验未达显著性门槛（F(${dfInteractionNum}, ${dfInteractionDen}) = ${fInteraction.toFixed(2)}，${pInteractionFormatted}，I² = ${iSquaredPct.toFixed(1)}%），表明“${predictorName}”与“${outcomeName}”的正负关联方向在各“${subgroupName}”亚组间保持较高稳健一致性`;

  const nonCausalInterpretation = cleanText(
    `全样本基准关联斜率为 ${formatSigned(overall.beta, 3)}（${formatEmpiricalP(overall.pValue, true)}），${hetSummary}${hasSmallSampleWarning ? `；对 n_g < ${smallSampleThreshold} 的小样本亚组已标注谨慎外推警示` : ''}。分亚组估计用于刻画群体边界条件与靶向施策优先级，不构成横截面强因果推断。`,
    '',
  );

  const covNote = covariateNames.length > 0 ? `已控制 ${covariateNames.join('、')}；` : '';
  const note = cleanText(
    `注：全样本有效观测 N = ${n}，共划分 ${G} 个“${subgroupName}”亚组${excludedCount > 0 ? `（逐行剔除缺失或极稀疏记录 ${excludedCount} 行，零均值插补）` : ''}；${covNote}跨组异质性采用含亚组主效应及 Group × X 交互项的增量 F 检验（F(${dfInteractionNum}, ${dfInteractionDen}) = ${fInteraction.toFixed(2)}，${pInteractionFormatted}；Cochran Q = ${cochranQ.toFixed(2)}，I² = ${iSquaredPct.toFixed(1)}%）；对 n_g < ${smallSampleThreshold} 的亚组自动标记小样本警示；极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:subgroup-forest'),
    warnings,
    warningCodes,
    outcomeName,
    predictorName,
    subgroupName,
    covariateNames,
    seType,
    smallSampleThreshold,
    totalCount,
    n,
    excludedCount,
    suppressedGroups,
    overall,
    subgroups,
    smallSampleGroups,
    hasSmallSampleWarning,
    fInteraction,
    dfInteractionNum,
    dfInteractionDen,
    pInteraction,
    pInteractionFormatted,
    cochranQ,
    cochranP,
    iSquaredPct,
    hasSignReversal,
    nonCausalInterpretation,
  };
}

export function buildSubgroupHeterogeneityBooktabs(
  input: SubgroupHeterogeneityInput,
): SubgroupHeterogeneityResult {
  return computeSubgroupHeterogeneity(input);
}

// ============================================================================
// 模型三：准自然实验双重差分（DID）、事前平行趋势检验与虚拟干预期安慰剂核验
// ============================================================================

export interface DidQuasiExperimentInput {
  outcome: readonly (number | null | undefined)[];
  /** 二值处理组指示列（0 = 对照组，1 = 处理组） */
  treatment: readonly (number | null | undefined)[];
  /** 多期时间/队列数值列（推荐 >= 3 期以支持事前多期平行趋势与虚拟干预期安慰剂检验） */
  time?: readonly (number | null | undefined)[];
  /** 若未提供多期 time 列，亦可提供二值前后期指示列（0 = 政策前，1 = 政策后） */
  post?: readonly (number | null | undefined)[];
  /** 政策冲击起始期阈值（t >= policyPeriod 视为政策后 Post = 1；省略时默认取观测时期序列中位点） */
  policyPeriod?: number;
  covariates?: readonly (readonly (number | null | undefined)[])[];
  /** 可选：不受政策冲击影响的安慰剂结果变量列 */
  placeboOutcome?: readonly (number | null | undefined)[];
  outcomeName?: string;
  treatmentName?: string;
  timeName?: string;
  covariateNames?: readonly string[];
  placeboOutcomeName?: string;
  seType?: StandardErrorMode;
  caption?: string;
  label?: string;
}

export interface DidLeadEstimate {
  period: number;
  estimate: number;
  se: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
}

export interface DidParallelTrendSummary {
  identifiable: boolean;
  prePeriodCount: number;
  postPeriodCount: number;
  referencePeriod: number;
  fStat: number | null;
  dfNum: number;
  dfDen: number;
  pPre: number | null;
  pPreFormatted: string;
  passed: boolean;
  leadEstimates: DidLeadEstimate[];
  methodNote: string;
}

export interface DidPlaceboSummary {
  mode: 'in_time_fake_cutoff' | 'placebo_outcome' | 'in_space_control_split';
  label: string;
  fakeCutoffPeriod: number | null;
  estimate: number;
  se: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  passed: boolean;
}

export interface DidQuasiExperimentResult extends EmpiricalBooktabsExhibit {
  outcomeName: string;
  treatmentName: string;
  timeName: string;
  covariateNames: string[];
  seType: StandardErrorMode;
  totalCount: number;
  n: number;
  excludedCount: number;
  periods: number[];
  prePeriods: number[];
  postPeriods: number[];
  policyPeriod: number;
  cellCounts: {
    controlPre: number;
    controlPost: number;
    treatedPre: number;
    treatedPost: number;
  };
  cellMeans: {
    controlPre: number;
    controlPost: number;
    treatedPre: number;
    treatedPost: number;
    controlDiff: number;
    treatedDiff: number;
    rawDid: number;
  };
  deltaDid: number;
  seRobust: number;
  hc1Se: number;
  olsSe: number;
  df: number;
  tStat: number;
  pValue: number;
  pFormatted: string;
  ciLower: number;
  ciUpper: number;
  rSquared: number;
  parallelTrend: DidParallelTrendSummary;
  placebo: DidPlaceboSummary;
  nonCausalInterpretation: string;
}

function parseStrictBinary(v: number, label: string): 0 | 1 {
  if (Math.abs(v) < 1e-9) return 0;
  if (Math.abs(v - 1) < 1e-9) return 1;
  throw new Error(`${label}必须采用严格的 0 / 1 二值编码（0 = 对照或政策前，1 = 处理或政策后），检测到非法数值 ${v}。`);
}

export function computeDidQuasiExperiment(
  input: DidQuasiExperimentInput,
): DidQuasiExperimentResult {
  if (!input || !Array.isArray(input.outcome) || !Array.isArray(input.treatment)) {
    throw new Error('请完整提供双重差分分析所需的因变量 Y 与处理组指示列 Treat（0 / 1）。');
  }
  const timeSource = input.time ?? input.post;
  if (!Array.isArray(timeSource)) {
    throw new Error('双重差分法（DID）必须提供观测时期列（time）或前后期二值列（post）。');
  }

  const totalCount = input.outcome.length;
  if (input.treatment.length !== totalCount || timeSource.length !== totalCount) {
    throw new Error('因变量、处理组列与时期列的序列长度必须一致。');
  }

  const rawCovs = input.covariates ?? [];
  for (const cov of rawCovs) {
    if (!Array.isArray(cov) || cov.length !== totalCount) {
      throw new Error('控制变量序列长度必须与因变量记录数一致。');
    }
  }
  if (input.placeboOutcome && input.placeboOutcome.length !== totalCount) {
    throw new Error('安慰剂结果变量列长度必须与因变量记录数一致。');
  }

  const outcomeName = cleanText(input.outcomeName, '结果变量');
  const treatmentName = cleanText(input.treatmentName, '政策处理组');
  const timeName = cleanText(input.timeName, input.time ? '观测时期' : '政策前后期');
  const covariateNames = rawCovs.map((_, idx) =>
    cleanText(input.covariateNames?.[idx], `控制变量 ${idx + 1}`),
  );
  const seType: StandardErrorMode = input.seType ?? 'hc1';

  interface CleanDidRow {
    y: number;
    treat: 0 | 1;
    t: number;
    covs: number[];
    placeboY: number | null;
  }

  const cleanRows: CleanDidRow[] = [];
  for (let i = 0; i < totalCount; i++) {
    const yv = input.outcome[i];
    const trRaw = input.treatment[i];
    const tmRaw = timeSource[i];
    if (!isValidNumber(yv) || !isValidNumber(trRaw) || !isValidNumber(tmRaw)) continue;
    let covOk = true;
    const cVec: number[] = [];
    for (let j = 0; j < rawCovs.length; j++) {
      const cv = rawCovs[j][i];
      if (!isValidNumber(cv)) {
        covOk = false;
        break;
      }
      cVec.push(cv);
    }
    if (!covOk) continue;

    let placeboVal: number | null = null;
    if (input.placeboOutcome) {
      const pv = input.placeboOutcome[i];
      if (!isValidNumber(pv)) continue;
      placeboVal = pv;
    }

    const treat = parseStrictBinary(trRaw, `处理组变量“${treatmentName}”`);
    const tVal = input.time ? tmRaw : parseStrictBinary(tmRaw, `前后期变量“${timeName}”`);
    cleanRows.push({ y: yv, treat, t: tVal, covs: cVec, placeboY: placeboVal });
  }

  const n = cleanRows.length;
  const excludedCount = totalCount - n;
  if (n < 16) {
    throw new Error(`剔除缺失值后的有效样本量不足 16 份（当前 n = ${n}），无法稳健估计双重差分模型。`);
  }

  const periods = [...new Set(cleanRows.map(r => r.t))].sort((a, b) => a - b);
  if (periods.length < 2) {
    throw new Error(
      '双重差分法（DID）要求数据具备事前与事后至少 2 个观测时期维度，严禁在无时期维度的纯单期横截面数据上硬套 DID 模型。',
    );
  }

  const defaultCutoff = periods[Math.floor(periods.length / 2)];
  const policyPeriod = input.policyPeriod !== undefined ? input.policyPeriod : defaultCutoff;
  if (!Number.isFinite(policyPeriod)) {
    throw new Error('政策冲击起始期（policyPeriod）必须为有效有限数值。');
  }

  const prePeriods = periods.filter(p => p < policyPeriod);
  const postPeriods = periods.filter(p => p >= policyPeriod);
  if (prePeriods.length === 0 || postPeriods.length === 0) {
    throw new Error(
      `政策分界期（${policyPeriod}）必须将观测时期（${periods.join(', ')}）划分为非空的事前基期与事后干预期。`,
    );
  }

  const yControlPre: number[] = [];
  const yControlPost: number[] = [];
  const yTreatedPre: number[] = [];
  const yTreatedPost: number[] = [];

  for (const r of cleanRows) {
    const isPost = r.t >= policyPeriod;
    if (r.treat === 1 && isPost) yTreatedPost.push(r.y);
    else if (r.treat === 1 && !isPost) yTreatedPre.push(r.y);
    else if (r.treat === 0 && isPost) yControlPost.push(r.y);
    else yControlPre.push(r.y);
  }

  if (
    yControlPre.length < 3 ||
    yControlPost.length < 3 ||
    yTreatedPre.length < 3 ||
    yTreatedPost.length < 3
  ) {
    throw new Error(
      `双重差分 2×2 四个组期单元格（处理组事前 n=${yTreatedPre.length}、处理组事后 n=${yTreatedPost.length}、对照组事前 n=${yControlPre.length}、对照组事后 n=${yControlPost.length}）均须不少于 3 份观测。`,
    );
  }

  if (!(sampleSd(cleanRows.map(r => r.y)) > 1e-10)) {
    throw new Error('因变量在有效样本中缺乏变异，无法估计双重差分效应。');
  }

  const meanControlPre = sampleMean(yControlPre);
  const meanControlPost = sampleMean(yControlPost);
  const meanTreatedPre = sampleMean(yTreatedPre);
  const meanTreatedPost = sampleMean(yTreatedPost);
  const controlDiff = meanControlPost - meanControlPre;
  const treatedDiff = meanTreatedPost - meanTreatedPre;
  const rawDid = treatedDiff - controlDiff;

  const activeCovIndices: number[] = [];
  for (let j = 0; j < rawCovs.length; j++) {
    if (sampleSd(cleanRows.map(r => r.covs[j])) > 1e-10) {
      activeCovIndices.push(j);
    }
  }

  // 主 DID 回归：Y ~ 1 + Treat + Post + (Treat × Post) + Covariates
  const mainDesign = cleanRows.map(r => {
    const post = r.t >= policyPeriod ? 1 : 0;
    return [1, r.treat, post, r.treat * post, ...activeCovIndices.map(j => r.covs[j])];
  });
  const mainFit = fitOlsModel(
    mainDesign,
    cleanRows.map(r => r.y),
  );

  const deltaDid = mainFit.beta[3];
  const hc1Se = mainFit.seHc1[3];
  const olsSe = mainFit.seOls[3];
  const seRobust = seType === 'hc1' ? hc1Se : olsSe;
  const tCrit = tCritical(0.05, mainFit.df);
  const tStat = deltaDid / seRobust;
  const pValue = tTwoSided(tStat, mainFit.df);
  const pFormatted = formatEmpiricalP(pValue, false);
  const ciLower = deltaDid - tCrit * seRobust;
  const ciUpper = deltaDid + tCrit * seRobust;

  const warnings: string[] = [];
  const warningCodes: string[] = [];

  // 事前平行趋势前置检验（Pre-treatment Parallel Trend Test）
  let parallelTrend: DidParallelTrendSummary;
  const preRows = cleanRows.filter(r => r.t < policyPeriod);

  if (prePeriods.length >= 2) {
    const refPeriod = prePeriods[prePeriods.length - 1];
    const leadPeriods = prePeriods.slice(0, -1);
    const validPreCovs = activeCovIndices.filter(j => {
      if (2 + 2 * leadPeriods.length + activeCovIndices.length >= preRows.length - 2) return false;
      return sampleSd(preRows.map(r => r.covs[j])) > 1e-10;
    });

    const resPreDesign = preRows.map(r => [
      1,
      r.treat,
      ...leadPeriods.map(lp => (r.t === lp ? 1 : 0)),
      ...validPreCovs.map(j => r.covs[j]),
    ]);
    const fullPreDesign = preRows.map(r => {
      const periodDummies = leadPeriods.map(lp => (r.t === lp ? 1 : 0));
      const interactions = periodDummies.map(d => r.treat * d);
      return [1, r.treat, ...periodDummies, ...interactions, ...validPreCovs.map(j => r.covs[j])];
    });

    const yPre = preRows.map(r => r.y);
    const fitPreRes = fitOlsModel(resPreDesign, yPre);
    const fitPreFull = fitOlsModel(fullPreDesign, yPre);

    const dNum = leadPeriods.length;
    const dDen = fitPreFull.df;
    const interactionStartIdx = 2 + leadPeriods.length;

    // 优先采用 HC1 Wald 联合统计量 (1/d) * θ^T V_θ^{-1} θ，若子块奇异则回退增量 F
    const thetaVec = leadPeriods.map((_, k) => fitPreFull.beta[interactionStartIdx + k]);
    const activePreCov = seType === 'hc1' ? fitPreFull.covHc1 : fitPreFull.covOls;
    const subCov = leadPeriods.map((_, a) =>
      leadPeriods.map((__, b) => activePreCov[interactionStartIdx + a][interactionStartIdx + b]),
    );
    const subCovInv = invertSymmetricPositiveMatrix(subCov);

    let fPre = 0;
    if (subCovInv) {
      let quad = 0;
      for (let a = 0; a < dNum; a++) {
        for (let b = 0; b < dNum; b++) {
          quad += thetaVec[a] * subCovInv[a][b] * thetaVec[b];
        }
      }
      fPre = Math.max(0, quad / dNum);
    } else {
      const rssDrop = Math.max(0, fitPreRes.rss - fitPreFull.rss);
      const msePre = fitPreFull.rss / dDen;
      fPre = msePre > 1e-16 ? (rssDrop / dNum) / msePre : 0;
    }

    const pPre = fUpper(fPre, dNum, dDen);
    const preTCrit = tCritical(0.05, dDen);
    const preSeArr = seType === 'hc1' ? fitPreFull.seHc1 : fitPreFull.seOls;

    const leadEstimates: DidLeadEstimate[] = leadPeriods.map((lp, k) => {
      const idx = interactionStartIdx + k;
      const est = fitPreFull.beta[idx];
      const se = preSeArr[idx];
      const tv = est / se;
      const pv = tTwoSided(tv, dDen);
      return {
        period: lp,
        estimate: est,
        se,
        tStat: tv,
        pValue: pv,
        pFormatted: formatEmpiricalP(pv, false),
        ciLower: est - preTCrit * se,
        ciUpper: est + preTCrit * se,
      };
    });

    const passed = pPre >= DID_PARALLEL_TREND_ALPHA;
    if (!passed) {
      warningCodes.push(DID_PARALLEL_TREND_VIOLATED_WARNING);
      warnings.push(
        `事前平行趋势联合检验显著（F(${dNum}, ${dDen}) = ${fPre.toFixed(2)}，${formatEmpiricalP(pPre, true)} < 0.05），处理组与对照组在政策前已存在趋势分化，建议结合倾向得分匹配双重差分（PSM-DID）或控制组别线性时间趋势修正。`,
      );
    }

    parallelTrend = {
      identifiable: true,
      prePeriodCount: prePeriods.length,
      postPeriodCount: postPeriods.length,
      referencePeriod: refPeriod,
      fStat: fPre,
      dfNum: dNum,
      dfDen: dDen,
      pPre,
      pPreFormatted: formatEmpiricalP(pPre, false),
      passed,
      leadEstimates,
      methodNote: `以政策前最近一期（t = ${refPeriod}）为基期，对全部 ${dNum} 个事前前置交互项执行联合检验`,
    };
  } else {
    warningCodes.push(DID_SINGLE_PRE_PERIOD_WARNING);
    warnings.push(
      `当前数据仅包含 1 个事前观测期（t = ${prePeriods[0]}），无法识别多期动态事前平行趋势斜率；强烈建议补充至少 2 期政策前历史数据以完成事件研究法平行趋势核验。`,
    );
    parallelTrend = {
      identifiable: false,
      prePeriodCount: 1,
      postPeriodCount: postPeriods.length,
      referencePeriod: prePeriods[0],
      fStat: null,
      dfNum: 0,
      dfDen: 0,
      pPre: null,
      pPreFormatted: '—',
      passed: false,
      leadEstimates: [],
      methodNote: '仅含单一事前基期，多期动态平行趋势不可识别（已如实披露局限）',
    };
  }

  // 虚拟干预期 / 安慰剂证伪核验（Placebo Verification）
  let placebo: DidPlaceboSummary;
  if (input.placeboOutcome) {
    const pLabel = cleanText(input.placeboOutcomeName, '不受冲击安慰剂结果变量');
    const pFit = fitOlsModel(
      mainDesign,
      cleanRows.map(r => r.placeboY as number),
    );
    const est = pFit.beta[3];
    const se = seType === 'hc1' ? pFit.seHc1[3] : pFit.seOls[3];
    const tc = tCritical(0.05, pFit.df);
    const tv = est / se;
    const pv = tTwoSided(tv, pFit.df);
    placebo = {
      mode: 'placebo_outcome',
      label: `安慰剂结果变量证伪（${pLabel}）`,
      fakeCutoffPeriod: null,
      estimate: est,
      se,
      tStat: tv,
      pValue: pv,
      pFormatted: formatEmpiricalP(pv, false),
      ciLower: est - tc * se,
      ciUpper: est + tc * se,
      passed: pv >= 0.05,
    };
  } else if (prePeriods.length >= 2) {
    const fakeCutoff = prePeriods[Math.floor(prePeriods.length / 2)];
    const validPreCovs = activeCovIndices.filter(j => {
      if (4 + activeCovIndices.length >= preRows.length - 2) return false;
      return sampleSd(preRows.map(r => r.covs[j])) > 1e-10;
    });
    const fakeDesign = preRows.map(r => {
      const fakePost = r.t >= fakeCutoff ? 1 : 0;
      return [1, r.treat, fakePost, r.treat * fakePost, ...validPreCovs.map(j => r.covs[j])];
    });
    const fakeFit = fitOlsModel(
      fakeDesign,
      preRows.map(r => r.y),
    );
    const est = fakeFit.beta[3];
    const se = seType === 'hc1' ? fakeFit.seHc1[3] : fakeFit.seOls[3];
    const tc = tCritical(0.05, fakeFit.df);
    const tv = est / se;
    const pv = tTwoSided(tv, fakeFit.df);
    placebo = {
      mode: 'in_time_fake_cutoff',
      label: `事前虚拟干预期安慰剂核验（t >= ${fakeCutoff}）`,
      fakeCutoffPeriod: fakeCutoff,
      estimate: est,
      se,
      tStat: tv,
      pValue: pv,
      pFormatted: formatEmpiricalP(pv, false),
      ciLower: est - tc * se,
      ciUpper: est + tc * se,
      passed: pv >= 0.05,
    };
  } else {
    // 两期数据无事前多期：在对照组的事前与事后内部各自按奇偶等比例切分虚拟处理组（严格正交于时期列）
    const ctrlRows = cleanRows.filter(r => r.treat === 0);
    const validCtrlCovs = activeCovIndices.filter(j => {
      if (4 + activeCovIndices.length >= ctrlRows.length - 2) return false;
      return sampleSd(ctrlRows.map(r => r.covs[j])) > 1e-10;
    });
    let ctrlPreSeen = 0;
    let ctrlPostSeen = 0;
    const spaceDesign = ctrlRows.map(r => {
      const post = r.t >= policyPeriod ? 1 : 0;
      const fakeTreat = post === 1 ? ctrlPostSeen++ % 2 : ctrlPreSeen++ % 2;
      return [1, fakeTreat, post, fakeTreat * post, ...validCtrlCovs.map(j => r.covs[j])];
    });
    const spaceFit = fitOlsModel(
      spaceDesign,
      ctrlRows.map(r => r.y),
    );
    const est = spaceFit.beta[3];
    const se = seType === 'hc1' ? spaceFit.seHc1[3] : spaceFit.seOls[3];
    const tc = tCritical(0.05, spaceFit.df);
    const tv = est / se;
    const pv = tTwoSided(tv, spaceFit.df);
    placebo = {
      mode: 'in_space_control_split',
      label: '对照组内虚拟分组安慰剂核验',
      fakeCutoffPeriod: null,
      estimate: est,
      se,
      tStat: tv,
      pValue: pv,
      pFormatted: formatEmpiricalP(pv, false),
      ciLower: est - tc * se,
      ciUpper: est + tc * se,
      passed: pv >= 0.05,
    };
  }

  if (!placebo.passed) {
    warningCodes.push(DID_PLACEBO_SIGNIFICANT_WARNING);
    warnings.push(
      `${placebo.label}呈统计显著（δ_placebo = ${formatSigned(placebo.estimate, 3)}，${formatEmpiricalP(placebo.pValue, true)} < 0.05），提示研究期内可能存在同期其他政策或未观测混杂冲击。`,
    );
  }
  if (excludedCount > 0) {
    warnings.push(`逐行剔除含缺失值记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `“${treatmentName}”对“${outcomeName}”的准自然实验双重差分（DID）及平行趋势与安慰剂检验表`,
  );
  const headers = [
    '估计模块 / 识别检验维度',
    '效应估计值',
    seType === 'hc1' ? '稳健标准误 SE' : '标准误 SE',
    '检验统计量',
    '95% 置信区间',
    'p 值',
    '识别假设核验结论',
  ];

  const preTrendRow: string[] = parallelTrend.identifiable
    ? [
        `事前平行趋势联合检验（${parallelTrend.prePeriodCount} 期事前）`,
        parallelTrend.leadEstimates.length === 1
          ? formatSigned(parallelTrend.leadEstimates[0].estimate, 3)
          : `最大 |θ| = ${Math.max(...parallelTrend.leadEstimates.map(l => Math.abs(l.estimate))).toFixed(3)}`,
        parallelTrend.leadEstimates.length === 1 ? parallelTrend.leadEstimates[0].se.toFixed(3) : '—',
        `F(${parallelTrend.dfNum}, ${parallelTrend.dfDen}) = ${(parallelTrend.fStat ?? 0).toFixed(2)}`,
        parallelTrend.leadEstimates.length === 1
          ? formatCi(parallelTrend.leadEstimates[0].ciLower, parallelTrend.leadEstimates[0].ciUpper, 3)
          : '联合检验',
        parallelTrend.pPreFormatted,
        parallelTrend.passed ? '通过（p_pre >= 0.05，平行趋势未见违背）' : '预警（p_pre < 0.05，存在事前趋势分化）',
      ]
    : [
        '事前平行趋势前置核验（单事前基期）',
        '—',
        '—',
        '单基期受限',
        '—',
        '—',
        '仅 1 个事前观测期，需补充多期历史数据检验斜率',
      ];

  const rows: string[][] = [
    [
      `处理组前后均值差（${treatmentName} = 1）`,
      formatSigned(treatedDiff, 3),
      '—',
      `n = ${yTreatedPre.length} -> ${yTreatedPost.length}`,
      `${meanTreatedPre.toFixed(3)} -> ${meanTreatedPost.toFixed(3)}`,
      '—',
      '政策冲击前后组内变化',
    ],
    [
      `对照组前后均值差（${treatmentName} = 0）`,
      formatSigned(controlDiff, 3),
      '—',
      `n = ${yControlPre.length} -> ${yControlPost.length}`,
      `${meanControlPre.toFixed(3)} -> ${meanControlPost.toFixed(3)}`,
      '—',
      '自然时间趋势基线变化',
    ],
    [
      '双重差分净关联效应 δ_DID（Treat × Post）',
      formatSigned(deltaDid, 3),
      seRobust.toFixed(3),
      `t = ${formatSigned(tStat, 2)}`,
      formatCi(ciLower, ciUpper, 3),
      pFormatted,
      pValue < 0.05 ? '条件净差异达统计显著' : '条件净差异未达统计显著',
    ],
    preTrendRow,
    [
      placebo.label,
      formatSigned(placebo.estimate, 3),
      placebo.se.toFixed(3),
      `t = ${formatSigned(placebo.tStat, 2)}`,
      formatCi(placebo.ciLower, placebo.ciUpper, 3),
      placebo.pFormatted,
      placebo.passed ? '通过（零效应原假设未被拒绝）' : '预警（安慰剂效应显著，需排查混杂）',
    ],
  ];

  const preTrendProse = parallelTrend.identifiable
    ? `事前平行趋势联合检验结果为 F(${parallelTrend.dfNum}, ${parallelTrend.dfDen}) = ${(parallelTrend.fStat ?? 0).toFixed(2)}（${formatEmpiricalP(parallelTrend.pPre, true)}），${parallelTrend.passed ? '支持政策前处理组与对照组变化趋势平行的识别前提' : '提示政策前已存在一定趋势分化，解读时须保持克制'}`
    : '由于当前数据仅包含单一事前基期，无法直接检验多期事前动态趋势斜率，已在表注如实披露识别局限';

  const nonCausalInterpretation = cleanText(
    `在涵盖 ${periods.length} 个观测时期（政策分界期 ${timeName} >= ${policyPeriod}，有效样本 n = ${n}）的准自然实验框架下，双重差分交互项估计值 δ_DID = ${formatSigned(deltaDid, 3)}（HC1 稳健标准误 SE = ${seRobust.toFixed(3)}，95% CI ${formatCi(ciLower, ciUpper, 3)}，${formatEmpiricalP(pValue, true)}）；${preTrendProse}；${placebo.label}估计值为 ${formatSigned(placebo.estimate, 3)}（${formatEmpiricalP(placebo.pValue, true)}）。上述估计反映平行趋势与无同期排他冲击假设下的准自然实验条件净关联效应，不宜脱离识别前提作无条件绝对因果外推。`,
    '',
  );

  const covNote = covariateNames.length > 0 ? `已控制 ${covariateNames.join('、')}；` : '未纳入额外控制变量（δ_DID 与未调整双重差分均值差完全一致）；';
  const note = cleanText(
    `注：完整有效观测 n = ${n}，共覆盖 ${periods.length} 个时期（事前时期：${prePeriods.join(', ')}；事后时期：${postPeriods.join(', ')}；分界阈值 = ${policyPeriod}）${excludedCount > 0 ? `，逐行剔除缺失记录 ${excludedCount} 行（零均值插补）` : ''}；${covNote}未调整双重差分均值差为 ${formatSigned(rawDid, 3)}，模型 R² = ${mainFit.rSquared.toFixed(4)}；统一报告 ${seType === 'hc1' ? 'HC1 异方差稳健标准误' : '经典最小二乘标准误'}，极小概率值按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:did-quasi-exp'),
    warnings,
    warningCodes,
    outcomeName,
    treatmentName,
    timeName,
    covariateNames,
    seType,
    totalCount,
    n,
    excludedCount,
    periods,
    prePeriods,
    postPeriods,
    policyPeriod,
    cellCounts: {
      controlPre: yControlPre.length,
      controlPost: yControlPost.length,
      treatedPre: yTreatedPre.length,
      treatedPost: yTreatedPost.length,
    },
    cellMeans: {
      controlPre: meanControlPre,
      controlPost: meanControlPost,
      treatedPre: meanTreatedPre,
      treatedPost: meanTreatedPost,
      controlDiff,
      treatedDiff,
      rawDid,
    },
    deltaDid,
    seRobust,
    hc1Se,
    olsSe,
    df: mainFit.df,
    tStat,
    pValue,
    pFormatted,
    ciLower,
    ciUpper,
    rSquared: mainFit.rSquared,
    parallelTrend,
    placebo,
    nonCausalInterpretation,
  };
}

export function buildDidQuasiExperimentBooktabs(
  input: DidQuasiExperimentInput,
): DidQuasiExperimentResult {
  return computeDidQuasiExperiment(input);
}
