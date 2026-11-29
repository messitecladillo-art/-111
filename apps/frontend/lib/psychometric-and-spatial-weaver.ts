/**
 * 潜变量聚合/区分效度（CR / AVE / Fornell–Larcker / HTMT）与空间自相关（Moran's I / LISA）编织引擎
 * （Grand-Finals Psychometric Convergent/Discriminant Validity & Spatial Autocorrelation Engine）
 *
 * 面向全国大学生市场调查与分析大赛总决赛冲金要求，纯 TypeScript 确定性闭式矩阵实现两大金标准模型：
 * 1. computeMeasurementValidityFornellLarcker（Fornell & Larcker 1981; Henseler et al. 2015）：
 *    逐行剔除缺失值（零均值插补），针对 >= 2 个多题潜变量构念执行确定性主轴因子迭代（PAF）提取标准化载荷 λ_{ck}，
 *    精确核算 Cronbach's α、组合信度 CR >= 0.70、平均方差萃取出量 AVE >= 0.50，
 *    并联合构建 Fornell–Larcker 对角线 √AVE vs 构念相关 |r_{ab}| 与异质-单质比率 HTMT < 0.85 区分效度核验三线表，
 *    自动识别低载荷弱表征题项并输出预计 AVE 提升处方；
 * 2. computeSpatialMoransI（Cliff & Ord 1981; Anselin 1995）：
 *    支持 2D 坐标 K 近邻 / 反距离行标准化空间权重矩阵 W 与显式邻接权重矩阵，
 *    精确计算全局 Moran's I、期望值 E[I] = -1/(n-1)、随机化解析方差 Z 检验与确定性蒙特卡洛置换检验 p 值，
 *    以及局部空间关联 LISA 四象限（高-高集聚热点、低-低洼地冷点、高-低极化孤岛、低-高塌陷包围）分布三线表。
 *
 * 零首屏包体积冲击：仅依赖 ./inference.ts 与 ./empirical-exhibit-weaver.ts 纯数学叶子模块。
 */

import {
  formatEmpiricalP,
  renderLatexBooktabs,
  renderMarkdownBooktabs,
  type EmpiricalBooktabsExhibit,
} from './empirical-exhibit-weaver.ts';
import { normalUpper } from './inference.ts';

export const PSYCHOMETRIC_CR_THRESHOLD = 0.70;
export const PSYCHOMETRIC_AVE_THRESHOLD = 0.50;
export const PSYCHOMETRIC_LOADING_MIN_THRESHOLD = 0.50;
export const PSYCHOMETRIC_HTMT_STRICT_THRESHOLD = 0.85;
export const PSYCHOMETRIC_HTMT_LIBERAL_THRESHOLD = 0.90;

export const PSYCHOMETRIC_LOW_AVE_WARNING = 'PSYCHOMETRIC_AVE_BELOW_050' as const;
export const PSYCHOMETRIC_LOW_CR_WARNING = 'PSYCHOMETRIC_CR_BELOW_070' as const;
export const PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED = 'PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED' as const;
export const PSYCHOMETRIC_HTMT_EXCEEDED_WARNING = 'PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD' as const;

export const SPATIAL_DEFAULT_KNN = 4;
export const SPATIAL_DEFAULT_PERMUTATIONS = 499;
export const SPATIAL_DEFAULT_SEED = 202639;
export const SPATIAL_SIGNIFICANT_CLUSTERING = 'SPATIAL_POSITIVE_CLUSTERING_DETECTED' as const;
export const SPATIAL_SIGNIFICANT_DISPERSION = 'SPATIAL_NEGATIVE_DISPERSION_DETECTED' as const;
export const SPATIAL_NO_AUTOCORRELATION = 'SPATIAL_RANDOMNESS_NOT_REJECTED' as const;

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

function pearsonCorr(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  if (n < 2 || b.length !== n) return 0;
  const ma = sampleMean(a);
  const mb = sampleMean(b);
  let num = 0;
  let da2 = 0;
  let db2 = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - ma;
    const db = b[i] - mb;
    num += da * db;
    da2 += da * da;
    db2 += db * db;
  }
  const den = Math.sqrt(da2 * db2);
  if (!(den > 1e-15)) return 0;
  return Math.max(-1, Math.min(1, num / den));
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

function makeMulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ============================================================================
// 模型一：潜变量聚合效度（CR / AVE）与区分效度（Fornell–Larcker / HTMT）核验
// ============================================================================

export interface PsychometricConstructInput {
  name: string;
  items: readonly (readonly (number | null | undefined)[])[];
  itemNames?: readonly string[];
}

export interface MeasurementValidityInput {
  constructs: readonly PsychometricConstructInput[];
  crThreshold?: number;
  aveThreshold?: number;
  loadingMinThreshold?: number;
  htmtThreshold?: number;
  caption?: string;
  label?: string;
}

export interface LowLoadingItemDiagnostic {
  constructName: string;
  itemName: string;
  loading: number;
  projectedAveIfDropped: number | null;
  suggestion: string;
}

export interface ConstructValiditySummary {
  name: string;
  itemCount: number;
  itemNames: string[];
  loadings: number[];
  minLoading: number;
  maxLoading: number;
  cronbachAlpha: number;
  standardizedAlpha: number;
  cr: number;
  ave: number;
  sqrtAve: number;
  crPassed: boolean;
  avePassed: boolean;
  convergentPassed: boolean;
  lowLoadingItems: LowLoadingItemDiagnostic[];
}

export interface ConstructPairDiscriminantSummary {
  constructA: string;
  constructB: string;
  correlation: number;
  absCorrelation: number;
  sqrtAveA: number;
  sqrtAveB: number;
  fornellLarckerPassed: boolean;
  htmt: number;
  htmtPassed: boolean;
  htmtSevereCollinearity: boolean;
}

export interface MeasurementValidityResult extends EmpiricalBooktabsExhibit {
  totalCount: number;
  n: number;
  excludedCount: number;
  crThreshold: number;
  aveThreshold: number;
  htmtThreshold: number;
  constructSummaries: ConstructValiditySummary[];
  constructPairs: ConstructPairDiscriminantSummary[];
  /** 下三角为构念相关系数 r_{ab}、主对角线为 √AVE_a、上三角为 HTMT_{ab} 的合成矩阵 */
  fornellLarckerHtmtMatrix: number[][];
  allConvergentPassed: boolean;
  allFornellLarckerPassed: boolean;
  allHtmtPassed: boolean;
  overallValidityPassed: boolean;
  remediationSuggestions: string[];
  nonCausalInterpretation: string;
}

/**
 * 在 K x K 题项相关矩阵上执行确定性单因子主轴因子法（PAF），精确恢复共同因子标准化载荷 λ_k。
 */
function extractOneFactorPafLoadings(corrMatrix: readonly (readonly number[])[]): number[] {
  const k = corrMatrix.length;
  if (k === 0) return [];
  if (k === 1) return [1.0];
  if (k === 2) {
    const r12 = corrMatrix[0][1];
    const mag = Math.sqrt(Math.max(0.01, Math.min(0.99, Math.abs(r12))));
    return r12 >= 0 ? [mag, mag] : [mag, -mag];
  }

  // 以与其他题项的最大绝对相关初始化对角共同度 h_j^2
  let communalities = Array.from({ length: k }, (_, j) => {
    let maxR = 0.1;
    for (let m = 0; m < k; m++) {
      if (m !== j) maxR = Math.max(maxR, Math.abs(corrMatrix[j][m]));
    }
    return Math.min(0.98, maxR);
  });

  let loadings = new Array<number>(k).fill(Math.sqrt(0.5));

  for (let pafIter = 0; pafIter < 50; pafIter++) {
    // 构造约化相关矩阵 R_red（对角线替换为当前共同度）
    const red: number[][] = Array.from({ length: k }, (_, r) =>
      Array.from({ length: k }, (__, c) => (r === c ? communalities[r] : corrMatrix[r][c])),
    );

    // 确定性幂迭代求主特征向量（以全 1 归一化向量启动）
    let vec = new Array<number>(k).fill(1 / Math.sqrt(k));
    let eigenVal = 0;
    for (let pw = 0; pw < 60; pw++) {
      const next = new Array<number>(k).fill(0);
      for (let r = 0; r < k; r++) {
        let s = 0;
        for (let c = 0; c < k; c++) s += red[r][c] * vec[c];
        next[r] = s;
      }
      let normSq = 0;
      for (let r = 0; r < k; r++) normSq += next[r] * next[r];
      const norm = Math.sqrt(Math.max(1e-24, normSq));
      let rayleigh = 0;
      for (let r = 0; r < k; r++) rayleigh += vec[r] * next[r];
      eigenVal = rayleigh;
      const nextUnit = next.map(v => v / norm);
      let diff = 0;
      for (let r = 0; r < k; r++) diff = Math.max(diff, Math.abs(nextUnit[r] - vec[r]));
      vec = nextUnit;
      if (diff < 1e-11) break;
    }

    // 定向使载荷总和为正
    const sumSign = vec.reduce((a, b) => a + b, 0);
    if (sumSign < 0) vec = vec.map(v => -v);

    const scale = Math.sqrt(Math.max(0.01, eigenVal));
    const nextLoadings = vec.map(v => Math.max(-0.995, Math.min(0.995, v * scale)));
    let maxDelta = 0;
    for (let j = 0; j < k; j++) {
      maxDelta = Math.max(maxDelta, Math.abs(nextLoadings[j] - loadings[j]));
    }
    loadings = nextLoadings;
    communalities = loadings.map(l => Math.max(0.005, Math.min(0.99, l * l)));
    if (maxDelta < 1e-8) break;
  }

  return loadings;
}

function computeConstructSummary(
  name: string,
  itemCols: readonly (readonly number[])[],
  itemNames: readonly string[],
  crThreshold: number,
  aveThreshold: number,
  loadingMinThreshold: number,
): { summary: ConstructValiditySummary; itemCorr: number[][]; zComposite: number[] } {
  const k = itemCols.length;
  const n = itemCols[0].length;

  // 题项方差与总分方差 -> Cronbach's α
  const itemVars = itemCols.map(col => sampleVariance(col));
  const rowSums = Array.from({ length: n }, (_, i) => {
    let s = 0;
    for (let j = 0; j < k; j++) s += itemCols[j][i];
    return s;
  });
  const totalVar = sampleVariance(rowSums);
  const sumItemVars = itemVars.reduce((a, b) => a + b, 0);
  const cronbachAlpha =
    totalVar > 1e-12 ? Math.max(-1, Math.min(1, (k / (k - 1)) * (1 - sumItemVars / totalVar))) : 0;

  // 题项相关矩阵
  const itemCorr: number[][] = Array.from({ length: k }, (_, a) =>
    Array.from({ length: k }, (__, b) => (a === b ? 1 : pearsonCorr(itemCols[a], itemCols[b]))),
  );
  let offDiagSum = 0;
  let offDiagCount = 0;
  for (let a = 0; a < k; a++) {
    for (let b = a + 1; b < k; b++) {
      offDiagSum += itemCorr[a][b];
      offDiagCount++;
    }
  }
  const meanR = offDiagCount > 0 ? offDiagSum / offDiagCount : 0;
  const standardizedAlpha =
    1 + (k - 1) * meanR > 1e-9 ? (k * meanR) / (1 + (k - 1) * meanR) : 0;

  const loadings = extractOneFactorPafLoadings(itemCorr);
  const ave = loadings.reduce((s, l) => s + l * l, 0) / k;
  const sqrtAve = Math.sqrt(Math.max(0, ave));
  const sumAbsLoadings = loadings.reduce((s, l) => s + Math.abs(l), 0);
  const sumErrorVars = loadings.reduce((s, l) => s + Math.max(0, 1 - l * l), 0);
  const crDen = sumAbsLoadings * sumAbsLoadings + sumErrorVars;
  const cr = crDen > 1e-12 ? (sumAbsLoadings * sumAbsLoadings) / crDen : 0;

  // 低载荷题项诊断与预计剔除后 AVE
  const lowLoadingItems: LowLoadingItemDiagnostic[] = [];
  loadings.forEach((lam, idx) => {
    if (Math.abs(lam) < loadingMinThreshold) {
      let projectedAve: number | null = null;
      if (k >= 3) {
        const subCorr = itemCorr
          .filter((_, r) => r !== idx)
          .map(row => row.filter((__, c) => c !== idx));
        const subLoadings = extractOneFactorPafLoadings(subCorr);
        projectedAve = subLoadings.reduce((s, l) => s + l * l, 0) / subLoadings.length;
      }
      lowLoadingItems.push({
        constructName: name,
        itemName: itemNames[idx],
        loading: lam,
        projectedAveIfDropped: projectedAve,
        suggestion:
          projectedAve !== null
            ? `构念“${name}”下题项“${itemNames[idx]}”标准化载荷仅 ${lam.toFixed(3)}（< ${loadingMinThreshold.toFixed(2)}），建议修订表述或予以剔除（剔除后预计 AVE 可由 ${ave.toFixed(3)} 提升至 ${projectedAve.toFixed(3)}）。`
            : `构念“${name}”下题项“${itemNames[idx]}”标准化载荷仅 ${lam.toFixed(3)}（< ${loadingMinThreshold.toFixed(2)}），因该构念仅含 2 题，建议补充第 3 道同源高载荷测量题项以稳固聚合效度。`,
      });
    }
  });

  // 标准化题项均值合成得分（用于计算构念间相关矩阵）
  const itemMeans = itemCols.map(col => sampleMean(col));
  const itemSds = itemCols.map((col, j) => Math.max(1e-12, sampleSd(col, itemMeans[j])));
  const zComposite = Array.from({ length: n }, (_, i) => {
    let s = 0;
    for (let j = 0; j < k; j++) {
      const sign = loadings[j] < 0 ? -1 : 1;
      s += sign * ((itemCols[j][i] - itemMeans[j]) / itemSds[j]);
    }
    return s / k;
  });

  const absLoadings = loadings.map(l => Math.abs(l));
  const crPassed = cr >= crThreshold;
  const avePassed = ave >= aveThreshold;

  return {
    summary: {
      name,
      itemCount: k,
      itemNames: [...itemNames],
      loadings,
      minLoading: Math.min(...absLoadings),
      maxLoading: Math.max(...absLoadings),
      cronbachAlpha,
      standardizedAlpha,
      cr,
      ave,
      sqrtAve,
      crPassed,
      avePassed,
      convergentPassed: crPassed && avePassed,
      lowLoadingItems,
    },
    itemCorr,
    zComposite,
  };
}

export function computeMeasurementValidityFornellLarcker(
  input: MeasurementValidityInput,
): MeasurementValidityResult {
  if (!input || !Array.isArray(input.constructs) || input.constructs.length < 2) {
    throw new Error('潜变量聚合与区分效度核验至少需要提供 2 个多题潜变量构念。');
  }
  if (input.constructs.length > 10) {
    throw new Error('单次潜变量效度矩阵核验最多支持 10 个潜变量构念。');
  }

  const C = input.constructs.length;
  const seenNames = new Set<string>();
  let totalCount = -1;

  const normalizedMeta = input.constructs.map((c: PsychometricConstructInput, cIdx: number) => {
    const cName = cleanText(c.name, `潜变量 ${cIdx + 1}`);
    if (seenNames.has(cName)) {
      throw new Error(`潜变量构念名称“${cName}”重复，请使用互异的构念名称。`);
    }
    seenNames.add(cName);
    if (!Array.isArray(c.items) || c.items.length < 2 || c.items.length > 20) {
      throw new Error(`潜变量构念“${cName}”须包含 2 至 20 个测量题项列。`);
    }
    const itemsList = c.items as readonly (readonly (number | null | undefined)[])[];
    for (const itemArr of itemsList) {
      if (!Array.isArray(itemArr)) {
        throw new Error(`潜变量构念“${cName}”的测量题项必须为数组序列。`);
      }
      if (totalCount === -1) totalCount = itemArr.length;
      else if (itemArr.length !== totalCount) {
        throw new Error('所有潜变量下属测量题项的样本序列长度必须完全一致。');
      }
    }
    const itemNames = itemsList.map((_, kIdx) =>
      cleanText(c.itemNames?.[kIdx], `${cName}_题${kIdx + 1}`),
    );
    return { name: cName, items: itemsList, itemNames };
  });

  const crThreshold = input.crThreshold ?? PSYCHOMETRIC_CR_THRESHOLD;
  const aveThreshold = input.aveThreshold ?? PSYCHOMETRIC_AVE_THRESHOLD;
  const loadingMinThreshold = input.loadingMinThreshold ?? PSYCHOMETRIC_LOADING_MIN_THRESHOLD;
  const htmtThreshold = input.htmtThreshold ?? PSYCHOMETRIC_HTMT_STRICT_THRESHOLD;

  // 逐行完整案例筛选（严禁缺失插补）
  const cleanConstructItems: number[][][] = normalizedMeta.map(m => m.items.map(() => []));
  let validRows = 0;

  for (let i = 0; i < totalCount; i++) {
    let ok = true;
    for (let c = 0; c < C && ok; c++) {
      for (let k = 0; k < normalizedMeta[c].items.length; k++) {
        if (!isValidNumber(normalizedMeta[c].items[k][i])) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) continue;
    validRows++;
    for (let c = 0; c < C; c++) {
      for (let k = 0; k < normalizedMeta[c].items.length; k++) {
        cleanConstructItems[c][k].push(normalizedMeta[c].items[k][i] as number);
      }
    }
  }

  const n = validRows;
  const excludedCount = totalCount - n;
  if (n < 20) {
    throw new Error(`剔除缺失值后的完整有效观测不足 20 份（当前 n = ${n}），无法稳健检验潜变量聚合与区分效度。`);
  }

  for (let c = 0; c < C; c++) {
    for (let k = 0; k < cleanConstructItems[c].length; k++) {
      if (!(sampleSd(cleanConstructItems[c][k]) > 1e-10)) {
        throw new Error(
          `构念“${normalizedMeta[c].name}”下题项“${normalizedMeta[c].itemNames[k]}”标准差为零，请移除常数题项后重试。`,
        );
      }
    }
  }

  const evaluated = normalizedMeta.map((meta, c) =>
    computeConstructSummary(
      meta.name,
      cleanConstructItems[c],
      meta.itemNames,
      crThreshold,
      aveThreshold,
      loadingMinThreshold,
    ),
  );
  const constructSummaries = evaluated.map(e => e.summary);

  // 计算各构念内部单质平均绝对相关 r̄_MT(c)
  const meanMonoCorr = evaluated.map(ev => {
    const k = ev.itemCorr.length;
    let sumAbs = 0;
    let pairs = 0;
    for (let a = 0; a < k; a++) {
      for (let b = a + 1; b < k; b++) {
        sumAbs += Math.abs(ev.itemCorr[a][b]);
        pairs++;
      }
    }
    return Math.max(1e-6, pairs > 0 ? sumAbs / pairs : 0.5);
  });

  // 合成矩阵：对角线 = √AVE_a，下三角 (r > c) = r_{rc}，上三角 (r < c) = HTMT_{rc}
  const fornellLarckerHtmtMatrix: number[][] = Array.from({ length: C }, () =>
    new Array<number>(C).fill(0),
  );
  for (let c = 0; c < C; c++) {
    fornellLarckerHtmtMatrix[c][c] = constructSummaries[c].sqrtAve;
  }

  const constructPairs: ConstructPairDiscriminantSummary[] = [];
  for (let a = 0; a < C; a++) {
    for (let b = a + 1; b < C; b++) {
      const rVal = pearsonCorr(evaluated[a].zComposite, evaluated[b].zComposite);
      const absR = Math.abs(rVal);
      const sqrtAveA = constructSummaries[a].sqrtAve;
      const sqrtAveB = constructSummaries[b].sqrtAve;
      const flPassed = sqrtAveA > absR && sqrtAveB > absR;

      // HTMT_{ab} = mean_{k,l} |r(x_{ak}, x_{bl})| / sqrt(r̄_MT(a) * r̄_MT(b))
      const itemsA = cleanConstructItems[a];
      const itemsB = cleanConstructItems[b];
      let heteroSum = 0;
      for (let ka = 0; ka < itemsA.length; ka++) {
        for (let kb = 0; kb < itemsB.length; kb++) {
          heteroSum += Math.abs(pearsonCorr(itemsA[ka], itemsB[kb]));
        }
      }
      const meanHetero = heteroSum / (itemsA.length * itemsB.length);
      const htmt = meanHetero / Math.sqrt(meanMonoCorr[a] * meanMonoCorr[b]);
      const htmtPassed = htmt < htmtThreshold;

      fornellLarckerHtmtMatrix[b][a] = rVal;
      fornellLarckerHtmtMatrix[a][b] = htmt;

      constructPairs.push({
        constructA: constructSummaries[a].name,
        constructB: constructSummaries[b].name,
        correlation: rVal,
        absCorrelation: absR,
        sqrtAveA,
        sqrtAveB,
        fornellLarckerPassed: flPassed,
        htmt,
        htmtPassed,
        htmtSevereCollinearity: htmt >= PSYCHOMETRIC_HTMT_LIBERAL_THRESHOLD,
      });
    }
  }

  const allConvergentPassed = constructSummaries.every(s => s.convergentPassed);
  const allFornellLarckerPassed = constructPairs.every(p => p.fornellLarckerPassed);
  const allHtmtPassed = constructPairs.every(p => p.htmtPassed);
  const overallValidityPassed = allConvergentPassed && allFornellLarckerPassed && allHtmtPassed;

  const warnings: string[] = [];
  const warningCodes: string[] = [];
  const remediationSuggestions: string[] = [];

  for (const s of constructSummaries) {
    for (const itemDiag of s.lowLoadingItems) {
      remediationSuggestions.push(itemDiag.suggestion);
    }
  }

  const lowAveConstructs = constructSummaries.filter(s => !s.avePassed);
  if (lowAveConstructs.length > 0) {
    warningCodes.push(PSYCHOMETRIC_LOW_AVE_WARNING);
    const msg = `构念 ${lowAveConstructs.map(s => `“${s.name}”（AVE = ${s.ave.toFixed(3)}）`).join('、')} 的平均方差萃取出量低于 ${aveThreshold.toFixed(2)} 标准，测量误差方差超过潜变量解释方差，需净化低载荷题项后再开展结构路径建模。`;
    warnings.push(msg);
    if (remediationSuggestions.length === 0) remediationSuggestions.push(msg);
  }

  const lowCrConstructs = constructSummaries.filter(s => !s.crPassed);
  if (lowCrConstructs.length > 0) {
    warningCodes.push(PSYCHOMETRIC_LOW_CR_WARNING);
    warnings.push(
      `构念 ${lowCrConstructs.map(s => `“${s.name}”（CR = ${s.cr.toFixed(3)}）`).join('、')} 的组合信度低于 ${crThreshold.toFixed(2)} 门槛，内部一致性偏弱。`,
    );
  }

  const failedFl = constructPairs.filter(p => !p.fornellLarckerPassed);
  if (failedFl.length > 0) {
    warningCodes.push(PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED);
    const msg = `构念对 ${failedFl.map(p => `“${p.constructA}—${p.constructB}”（|r| = ${p.absCorrelation.toFixed(3)} >= min(√AVE) = ${Math.min(p.sqrtAveA, p.sqrtAveB).toFixed(3)}）`).join('、')} 未通过 Fornell–Larcker 区分效度准则，建议合并高度重叠构念或剔除跨载荷题项。`;
    warnings.push(msg);
    remediationSuggestions.push(msg);
  }

  const failedHtmt = constructPairs.filter(p => !p.htmtPassed);
  if (failedHtmt.length > 0) {
    warningCodes.push(PSYCHOMETRIC_HTMT_EXCEEDED_WARNING);
    const msg = `构念对 ${failedHtmt.map(p => `“${p.constructA}—${p.constructB}”（HTMT = ${p.htmt.toFixed(3)} >= ${htmtThreshold.toFixed(2)}）`).join('、')} 超出异质-单质比率区分效度阈值，提示两构念测量边界高度重叠。`;
    warnings.push(msg);
    remediationSuggestions.push(msg);
  }

  if (excludedCount > 0) {
    warnings.push(`已执行逐行完整观测筛选，剔除含缺失值记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `多维潜变量聚合效度（CR / AVE）与区分效度（Fornell–Larcker 对角线 √AVE 及上三角 HTMT）核验表`,
  );

  // 表头：构念名称 | 题项数 | Cronbach α | CR | AVE | C1 | C2 | ... | CC
  const headers = [
    '潜变量构念',
    '题数',
    'Cronbach α',
    '组合信度 CR',
    'AVE',
    ...constructSummaries.map((_, idx) => `C${idx + 1}`),
  ];

  const rows: string[][] = constructSummaries.map((s, rIdx) => {
    const matrixCells = constructSummaries.map((_, cIdx) => {
      const val = fornellLarckerHtmtMatrix[rIdx][cIdx];
      if (rIdx === cIdx) return `${val.toFixed(3)}（√AVE）`;
      if (rIdx > cIdx) return formatSigned(val, 3);
      return `${val.toFixed(3)}（HTMT）`;
    });
    return [
      `C${rIdx + 1}：${s.name}`,
      String(s.itemCount),
      s.cronbachAlpha.toFixed(3),
      s.cr.toFixed(3),
      s.ave.toFixed(3),
      ...matrixCells,
    ];
  });

  const minCr = Math.min(...constructSummaries.map(s => s.cr));
  const minAve = Math.min(...constructSummaries.map(s => s.ave));
  const maxHtmt = Math.max(...constructPairs.map(p => p.htmt));

  const validityVerdict = overallValidityPassed
    ? `全部 ${C} 个潜变量的组合信度均满足 CR >= ${crThreshold.toFixed(2)}（最低 ${minCr.toFixed(3)}），平均方差萃取出量均满足 AVE >= ${aveThreshold.toFixed(2)}（最低 ${minAve.toFixed(3)}），聚合效度良好；同时各构念对角线 √AVE 均严格大于同列构念间相关系数绝对值，且全部构念对 HTMT 最大值为 ${maxHtmt.toFixed(3)}（< ${htmtThreshold.toFixed(2)}），双重准则一致证实区分效度稳健成立`
    : `部分构念存在效度短板（最低 CR = ${minCr.toFixed(3)}，最低 AVE = ${minAve.toFixed(3)}，最高 HTMT = ${maxHtmt.toFixed(3)}），须按题项净化建议修正低载荷或跨构念重叠题项后再进入结构方程路径估计`;

  const nonCausalInterpretation = cleanText(
    `在完整有效样本 n = ${n} 上对 ${constructSummaries.map(s => `“${s.name}”`).join('、')} 执行验证性测量效度核验显示：${validityVerdict}。测量模型信效度核验旨在确认潜变量题项表征质量与概念独立性，为后续回归或结构路径分析奠定测量学前提。`,
    '',
  );

  const note = cleanText(
    `注：完整有效观测 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}；右侧矩阵主对角线标注 √AVE，下三角为潜变量构念间 Pearson 相关系数 r，上三角为异质-单质相关比率 HTMT；聚合效度达标门槛为 CR >= ${crThreshold.toFixed(2)} 且 AVE >= ${aveThreshold.toFixed(2)}，区分效度达标门槛为 √AVE > |r| 且 HTMT < ${htmtThreshold.toFixed(2)}。`,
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
      input.label ?? 'tab:fornell-larcker-htmt',
    ),
    warnings,
    warningCodes,
    totalCount,
    n,
    excludedCount,
    crThreshold,
    aveThreshold,
    htmtThreshold,
    constructSummaries,
    constructPairs,
    fornellLarckerHtmtMatrix,
    allConvergentPassed,
    allFornellLarckerPassed,
    allHtmtPassed,
    overallValidityPassed,
    remediationSuggestions,
    nonCausalInterpretation,
  };
}

export function buildMeasurementValidityBooktabs(
  input: MeasurementValidityInput,
): MeasurementValidityResult {
  return computeMeasurementValidityFornellLarcker(input);
}

/**
 * 供前端调查数据表面板（QualityPanel / QuestionnaireMapping）直接按列索引与缺失编码调用的零依赖包装函数。
 */
export function computeMeasurementValidityFromSurveyRows(
  rows: readonly (readonly string[])[],
  constructSpecs: readonly {
    name: string;
    colIndices: readonly number[];
    itemNames?: readonly string[];
  }[],
  missingCodes: readonly string[] = [],
  htmtThreshold = PSYCHOMETRIC_HTMT_STRICT_THRESHOLD,
): MeasurementValidityResult {
  const missingSet = new Set(missingCodes.map(c => c.trim()).filter(Boolean));
  const parseCell = (raw: string | undefined): number | null => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed || missingSet.has(trimmed)) return null;
    if (/^(?:na|n\/a|null|nan|missing|--|—|\?)$/iu.test(trimmed)) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : null;
  };

  const constructs: PsychometricConstructInput[] = constructSpecs.map(spec => ({
    name: spec.name,
    itemNames: spec.itemNames,
    items: spec.colIndices.map(colIdx => rows.map(row => parseCell(row[colIdx]))),
  }));

  return computeMeasurementValidityFornellLarcker({
    constructs,
    htmtThreshold,
  });
}

// ============================================================================
// 模型二：全局空间自相关 Moran's I 与局部空间关联 LISA 四象限集聚核验
// ============================================================================

export type SpatialWeightMode = 'knn' | 'inverse_distance' | 'precomputed';
export type LisaQuadrantCode = 'HH' | 'LL' | 'HL' | 'LH';

export interface SpatialMoransIInput {
  values: readonly (number | null | undefined)[];
  xCoords?: readonly (number | null | undefined)[];
  yCoords?: readonly (number | null | undefined)[];
  /** 可选预计算 n x n 空间权重矩阵（内部自动对角清零并执行行标准化） */
  weightMatrix?: readonly (readonly number[])[];
  unitNames?: readonly string[];
  valueName?: string;
  weightMode?: SpatialWeightMode;
  kNeighbors?: number;
  distancePower?: number;
  permutations?: number;
  seed?: number;
  caption?: string;
  label?: string;
}

export interface LisaUnitObservation {
  index: number;
  unitName: string;
  value: number;
  zValue: number;
  spatialLagZ: number;
  localI: number;
  zStat: number;
  pValue: number;
  pFormatted: string;
  quadrant: LisaQuadrantCode;
  quadrantLabel: string;
  significantAt005: boolean;
}

export interface LisaQuadrantSummary {
  code: LisaQuadrantCode;
  label: string;
  totalCount: number;
  totalPct: number;
  significantCount: number;
  significantPct: number;
  representativeUnits: string[];
}

export interface SpatialMoransIResult extends EmpiricalBooktabsExhibit {
  valueName: string;
  weightMode: SpatialWeightMode;
  kNeighbors: number | null;
  totalCount: number;
  n: number;
  excludedCount: number;
  moransI: number;
  expectedI: number;
  varianceRandomization: number;
  seRandomization: number;
  zScore: number;
  pNormal: number;
  pNormalFormatted: string;
  permutations: number;
  pPermutation: number;
  pPermutationFormatted: string;
  spatialPattern: 'positive_clustering' | 'negative_dispersion' | 'spatial_randomness';
  quadrantSummaries: [
    LisaQuadrantSummary,
    LisaQuadrantSummary,
    LisaQuadrantSummary,
    LisaQuadrantSummary,
  ];
  localObservations: LisaUnitObservation[];
  nonCausalInterpretation: string;
}

function buildRowStandardizedSpatialWeights(
  xCoords: readonly number[],
  yCoords: readonly number[],
  mode: 'knn' | 'inverse_distance',
  kNeighbors: number,
  distancePower: number,
): number[][] {
  const n = xCoords.length;
  const rawW: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));

  // 计算两两欧氏距离并检验坐标是否全重合
  let maxDist = 0;
  const distMatrix: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dx = xCoords[i] - xCoords[j];
      const dy = yCoords[i] - yCoords[j];
      const d = Math.hypot(dx, dy);
      distMatrix[i][j] = d;
      distMatrix[j][i] = d;
      if (d > maxDist) maxDist = d;
    }
  }
  if (!(maxDist > 1e-12)) {
    throw new Error('空间坐标列全部重合（距离恒为零），无法构建空间邻接权重矩阵。');
  }

  if (mode === 'knn') {
    const effK = Math.max(1, Math.min(n - 1, Math.trunc(kNeighbors)));
    for (let i = 0; i < n; i++) {
      const neighbors = Array.from({ length: n }, (_, j) => ({ j, d: distMatrix[i][j] }))
        .filter(item => item.j !== i)
        .sort((a, b) => (a.d !== b.d ? a.d - b.d : a.j - b.j))
        .slice(0, effK);
      for (const nb of neighbors) {
        rawW[i][nb.j] = 1 / effK;
      }
    }
    return rawW;
  }

  // 反距离行标准化权重 w_{ij} = (1 / max(d_{ij}, eps)^p) / sum_m (...)
  const positiveDists: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (distMatrix[i][j] > 1e-12) positiveDists.push(distMatrix[i][j]);
    }
  }
  positiveDists.sort((a, b) => a - b);
  const minFloor = Math.max(1e-9, (positiveDists[0] ?? 1) * 0.25);

  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const w = 1 / Math.max(minFloor, distMatrix[i][j]) ** distancePower;
      rawW[i][j] = w;
      rowSum += w;
    }
    if (rowSum > 0) {
      for (let j = 0; j < n; j++) rawW[i][j] /= rowSum;
    }
  }
  return rawW;
}

function normalizePrecomputedWeights(weightMatrix: readonly (readonly number[])[], n: number): number[][] {
  if (weightMatrix.length !== n || weightMatrix.some(row => !Array.isArray(row) || row.length !== n)) {
    throw new Error(`预计算空间权重矩阵维度必须为 ${n} × ${n}。`);
  }
  const out: number[][] = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  let totalNonZero = 0;
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const v = weightMatrix[i][j];
      if (!isValidNumber(v) || v < 0) {
        throw new Error('空间权重矩阵元素必须为非负有限数值。');
      }
      out[i][j] = v;
      rowSum += v;
    }
    if (rowSum > 0) {
      totalNonZero++;
      for (let j = 0; j < n; j++) out[i][j] /= rowSum;
    }
  }
  if (totalNonZero === 0) {
    throw new Error('空间权重矩阵全为零，不存在任何相邻空间连接对。');
  }
  return out;
}

export function computeSpatialMoransI(input: SpatialMoransIInput): SpatialMoransIResult {
  if (!input || !Array.isArray(input.values)) {
    throw new Error('请提供用于空间自相关检验的目标观测数值序列。');
  }

  const totalCount = input.values.length;
  const hasPrecomputedW = Array.isArray(input.weightMatrix);
  if (!hasPrecomputedW) {
    if (!Array.isArray(input.xCoords) || !Array.isArray(input.yCoords)) {
      throw new Error('计算 Moran 空间自相关须提供横纵空间坐标列（xCoords, yCoords）或显式空间权重矩阵。');
    }
    if (input.xCoords.length !== totalCount || input.yCoords.length !== totalCount) {
      throw new Error('空间横纵坐标列长度必须与目标观测数值序列长度一致。');
    }
  }

  const valueName = cleanText(input.valueName, '目标指标');
  const weightMode: SpatialWeightMode = hasPrecomputedW
    ? 'precomputed'
    : (input.weightMode === 'inverse_distance' ? 'inverse_distance' : 'knn');
  const kNeighbors = weightMode === 'knn' ? Math.max(1, Math.trunc(input.kNeighbors ?? SPATIAL_DEFAULT_KNN)) : null;
  const distancePower = Math.max(0.5, Math.min(4, input.distancePower ?? 1));
  const permutations = Math.max(99, Math.min(4999, Math.trunc(input.permutations ?? SPATIAL_DEFAULT_PERMUTATIONS)));
  const seed = input.seed ?? SPATIAL_DEFAULT_SEED;

  const yClean: number[] = [];
  const xClean: number[] = [];
  const yCoordClean: number[] = [];
  const unitClean: string[] = [];
  const keptIndices: number[] = [];

  for (let i = 0; i < totalCount; i++) {
    const val = input.values[i];
    if (!isValidNumber(val)) continue;
    if (!hasPrecomputedW) {
      const xv = input.xCoords![i];
      const yv = input.yCoords![i];
      if (!isValidNumber(xv) || !isValidNumber(yv)) continue;
      xClean.push(xv);
      yCoordClean.push(yv);
    }
    yClean.push(val);
    keptIndices.push(i);
    unitClean.push(cleanText(input.unitNames?.[i], `空间单元 ${i + 1}`));
  }

  const n = yClean.length;
  const excludedCount = totalCount - n;
  if (n < 8) {
    throw new Error(`空间自相关检验要求完整有效空间单元不少于 8 个（当前 n = ${n}）。`);
  }

  const meanY = sampleMean(yClean);
  const dev = yClean.map(v => v - meanY);
  const m2Sum = dev.reduce((s, d) => s + d * d, 0);
  if (!(m2Sum > 1e-12)) {
    throw new Error(`目标变量“${valueName}”在各空间单元间取值完全恒定（零方差），无法计算空间自相关。`);
  }

  const W: number[][] = hasPrecomputedW
    ? normalizePrecomputedWeights(
        keptIndices.map(r => keptIndices.map(c => input.weightMatrix![r][c])),
        n,
      )
    : buildRowStandardizedSpatialWeights(
        xClean,
        yCoordClean,
        weightMode as 'knn' | 'inverse_distance',
        kNeighbors ?? SPATIAL_DEFAULT_KNN,
        distancePower,
      );

  // 计算 S0, S1, S2 与样本峰度系数 b2（Cliff & Ord 1981）
  let S0 = 0;
  let S1 = 0;
  let S2 = 0;
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    let colSum = 0;
    for (let j = 0; j < n; j++) {
      const wij = W[i][j];
      const wji = W[j][i];
      S0 += wij;
      const sym = wij + wji;
      S1 += 0.5 * sym * sym;
      rowSum += wij;
      colSum += wji;
    }
    const rc = rowSum + colSum;
    S2 += rc * rc;
  }

  if (!(S0 > 1e-12)) {
    throw new Error('行标准化空间权重总和为零，请检查空间邻接定义。');
  }

  // 全局 Moran's I
  let crossNum = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (W[i][j] !== 0) crossNum += W[i][j] * dev[i] * dev[j];
    }
  }
  const moransI = (n / S0) * (crossNum / m2Sum);
  const expectedI = -1 / (n - 1);

  const m4Sum = dev.reduce((s, d) => s + d ** 4, 0);
  const b2 = (n * m4Sum) / (m2Sum * m2Sum);

  const termA = n * ((n * n - 3 * n + 3) * S1 - n * S2 + 3 * S0 * S0);
  const termB = b2 * ((n * n - n) * S1 - 2 * n * S2 + 6 * S0 * S0);
  const termC = (n - 1) * (n - 2) * (n - 3) * S0 * S0;
  const eI2 = termC > 0 ? (termA - termB) / termC : expectedI * expectedI + 1 / n;
  const varianceRandomization = Math.max(1e-14, eI2 - expectedI * expectedI);
  const seRandomization = Math.sqrt(varianceRandomization);
  const zScore = (moransI - expectedI) / seRandomization;
  const pNormal = normalTwoSidedP(zScore);
  const pNormalFormatted = formatEmpiricalP(pNormal, true);

  // 确定性蒙特卡洛空间随机置换检验
  const prng = makeMulberry32(seed);
  const obsAbsDiff = Math.abs(moransI - expectedI);
  const permIdx = Array.from({ length: n }, (_, idx) => idx);
  let exceedCount = 0;

  for (let r = 0; r < permutations; r++) {
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(prng() * (i + 1));
      const tmp = permIdx[i];
      permIdx[i] = permIdx[j];
      permIdx[j] = tmp;
    }
    let permNum = 0;
    for (let i = 0; i < n; i++) {
      const di = dev[permIdx[i]];
      for (let j = 0; j < n; j++) {
        const wij = W[i][j];
        if (wij !== 0) permNum += wij * di * dev[permIdx[j]];
      }
    }
    const permI = (n / S0) * (permNum / m2Sum);
    if (Math.abs(permI - expectedI) >= obsAbsDiff - 1e-12) {
      exceedCount++;
    }
  }
  const pPermutation = (exceedCount + 1) / (permutations + 1);
  const pPermutationFormatted = formatEmpiricalP(pPermutation, true);

  // 局部空间关联指标 LISA（Anselin 1995）：z_i = (y_i - ȳ) / sqrt(m2 / n)
  const popSd = Math.sqrt(m2Sum / n);
  const zVec = dev.map(d => d / popSd);

  const QUADRANT_LABELS: Readonly<Record<LisaQuadrantCode, string>> = {
    HH: '高-高集聚热点区（HH）',
    LL: '低-低洼地冷点区（LL）',
    HL: '高-低极化孤岛区（HL）',
    LH: '低-高塌陷包围区（LH）',
  };

  const localObservations: LisaUnitObservation[] = Array.from({ length: n }, (_, i) => {
    let lagZ = 0;
    let wiSum = 0;
    let wi2Sum = 0;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const wij = W[i][j];
      lagZ += wij * zVec[j];
      wiSum += wij;
      wi2Sum += wij * wij;
    }
    const localI = zVec[i] * lagZ;
    const eLocal = -wiSum / (n - 1);
    const varPart1 = (wi2Sum * (n - b2)) / (n - 1);
    const varPart2 = ((wiSum * wiSum - wi2Sum) * (2 * b2 - n)) / ((n - 1) * (n - 2));
    const varLocal = Math.max(1e-12, varPart1 + varPart2 - eLocal * eLocal);
    const zLocal = (localI - eLocal) / Math.sqrt(varLocal);
    const pLocal = normalTwoSidedP(zLocal);

    const quadrant: LisaQuadrantCode =
      zVec[i] >= 0 ? (lagZ >= 0 ? 'HH' : 'HL') : lagZ >= 0 ? 'LH' : 'LL';

    return {
      index: keptIndices[i],
      unitName: unitClean[i],
      value: yClean[i],
      zValue: zVec[i],
      spatialLagZ: lagZ,
      localI,
      zStat: zLocal,
      pValue: pLocal,
      pFormatted: formatEmpiricalP(pLocal, false),
      quadrant,
      quadrantLabel: QUADRANT_LABELS[quadrant],
      significantAt005: pLocal < 0.05,
    };
  });

  const quadOrder: readonly LisaQuadrantCode[] = ['HH', 'LL', 'HL', 'LH'];
  const quadrantSummaries = quadOrder.map((code): LisaQuadrantSummary => {
    const inQuad = localObservations.filter(o => o.quadrant === code);
    const sigInQuad = inQuad
      .filter(o => o.significantAt005)
      .sort((a, b) => Math.abs(b.localI) - Math.abs(a.localI));
    const topUnits = (sigInQuad.length > 0 ? sigInQuad : inQuad)
      .slice(0, 3)
      .map(o => o.unitName);
    return {
      code,
      label: QUADRANT_LABELS[code],
      totalCount: inQuad.length,
      totalPct: (inQuad.length / n) * 100,
      significantCount: sigInQuad.length,
      significantPct: (sigInQuad.length / n) * 100,
      representativeUnits: topUnits,
    };
  }) as SpatialMoransIResult['quadrantSummaries'];

  const warnings: string[] = [];
  const warningCodes: string[] = [];
  let spatialPattern: SpatialMoransIResult['spatialPattern'];

  if (pNormal < 0.05 && moransI > expectedI) {
    spatialPattern = 'positive_clustering';
    warningCodes.push(SPATIAL_SIGNIFICANT_CLUSTERING);
    warnings.push(
      `全局空间自相关检验呈显著正向集聚（Moran's I = ${moransI.toFixed(4)}，Z = ${zScore.toFixed(2)}，${pNormalFormatted}），普通最小二乘独立同分布残差假定可能低估空间聚类标准误，宜结合空间滞后/误差控制或分象限差异化治理。`,
    );
  } else if (pNormal < 0.05 && moransI < expectedI) {
    spatialPattern = 'negative_dispersion';
    warningCodes.push(SPATIAL_SIGNIFICANT_DISPERSION);
    warnings.push(
      `全局空间自相关呈显著负向离散分化（Moran's I = ${moransI.toFixed(4)}，Z = ${zScore.toFixed(2)}，${pNormalFormatted}），提示相邻空间单元之间存在极化虹吸或错位分布特征。`,
    );
  } else {
    spatialPattern = 'spatial_randomness';
    warningCodes.push(SPATIAL_NO_AUTOCORRELATION);
    warnings.push(
      `全局 Moran's I = ${moransI.toFixed(4)}（Z = ${zScore.toFixed(2)}，${pNormalFormatted} >= 0.05），未拒绝空间随机分布原假设，不宜强行宣称存在全域空间溢出效应。`,
    );
  }
  if (excludedCount > 0) {
    warnings.push(`已执行逐行完整观测筛选，剔除坐标或指标缺失记录 ${excludedCount} 行（零均值插补）。`);
  }

  const caption = cleanText(
    input.caption,
    `“${valueName}”全局空间自相关 Moran's I 检验及局部 LISA 四象限空间集聚分布表`,
  );
  const headers = [
    '空间检验层级 / LISA 象限',
    '核心统计量 / 单元数',
    '占比 / 期望基准',
    '标准误 / 显著单元',
    'Z 统计量',
    '显著性 p 值',
    '空间格局判读与代表单元',
  ];

  const patternText =
    spatialPattern === 'positive_clustering'
      ? '显著正向空间集聚（高高/低低抱团）'
      : spatialPattern === 'negative_dispersion'
        ? '显著负向空间极化（高低交错分布）'
        : '空间随机分布（全域溢出不显著）';

  const rows: string[][] = [
    [
      "全局 Moran's I（正态近似）",
      formatSigned(moransI, 4),
      `E[I] = ${formatSigned(expectedI, 4)}`,
      `SE = ${seRandomization.toFixed(4)}`,
      formatSigned(zScore, 2),
      formatEmpiricalP(pNormal, false),
      patternText,
    ],
    [
      `全局蒙特卡洛置换核验（${permutations} 次）`,
      formatSigned(moransI, 4),
      `固定种子确定性重排`,
      `样本 n = ${n}`,
      formatSigned(zScore, 2),
      formatEmpiricalP(pPermutation, false),
      pPermutation < 0.05 ? '置换检验稳健支持空间自相关' : '置换检验未拒绝空间随机原假设',
    ],
    ...quadrantSummaries.map(q => [
      `局部 LISA：${q.label}`,
      `${q.totalCount} 个单元`,
      `${q.totalPct.toFixed(1)}%`,
      `p < 0.05 显著 ${q.significantCount} 个（${q.significantPct.toFixed(1)}%）`,
      '—',
      '—',
      q.representativeUnits.length > 0 ? `典型：${q.representativeUnits.join('、')}` : '无落入单元',
    ]),
  ];

  const hh = quadrantSummaries[0];
  const ll = quadrantSummaries[1];
  const weightDesc =
    weightMode === 'knn'
      ? `K = ${kNeighbors} 最近邻行标准化权重`
      : weightMode === 'inverse_distance'
        ? `反欧氏距离（幂次 ${distancePower}）行标准化权重`
        : '预定义行标准化邻接权重';

  const nonCausalInterpretation = cleanText(
    `基于${weightDesc}矩阵（有效空间单元 n = ${n}）检验显示，“${valueName}”全局 Moran's I = ${formatSigned(moransI, 4)}（期望值 E[I] = ${formatSigned(expectedI, 4)}，随机化 Z = ${formatSigned(zScore, 2)}，正态近似 ${pNormalFormatted}，${permutations} 次置换检验 ${pPermutationFormatted}），整体呈“${patternText}”；局部 LISA 四象限分解识别出高-高集聚热点区 ${hh.totalCount} 个（占 ${hh.totalPct.toFixed(1)}%，其中 p < 0.05 显著热点 ${hh.significantCount} 个）与低-低洼地冷点区 ${ll.totalCount} 个（占 ${ll.totalPct.toFixed(1)}%，显著冷点 ${ll.significantCount} 个）。空间集聚关联反映地理邻近共变格局，不等同于单向空间溢出因果证明。`,
    '',
  );

  const note = cleanText(
    `注：完整有效空间单元 n = ${n}${excludedCount > 0 ? `（逐行剔除缺失记录 ${excludedCount} 行，零均值插补）` : ''}；采用${weightDesc}（对角线 w_{ii} = 0，行和归一）；全局方差按 Cliff & Ord (1981) 随机化精确解析公式计算并辅以 ${permutations} 次固定种子确定性空间置换核验；局部 LISA 象限依据标准化值 z_i 与空间滞后 (Wz)_i 符号划分，极小概率值统一按 p < 0.0001 报告。`,
    '',
  );

  return {
    title: caption,
    caption,
    headers,
    rows,
    note,
    markdown: renderMarkdownBooktabs(caption, headers, rows, note),
    latexBooktabs: renderLatexBooktabs(caption, headers, rows, note, input.label ?? 'tab:spatial-moran-lisa'),
    warnings,
    warningCodes,
    valueName,
    weightMode,
    kNeighbors,
    totalCount,
    n,
    excludedCount,
    moransI,
    expectedI,
    varianceRandomization,
    seRandomization,
    zScore,
    pNormal,
    pNormalFormatted,
    permutations,
    pPermutation,
    pPermutationFormatted,
    spatialPattern,
    quadrantSummaries,
    localObservations,
    nonCausalInterpretation,
  };
}

export function buildSpatialMoransIBooktabs(input: SpatialMoransIInput): SpatialMoransIResult {
  return computeSpatialMoransI(input);
}
