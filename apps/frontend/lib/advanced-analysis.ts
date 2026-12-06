/**
 * The advanced methods run on a loaded survey table: complete cases of the chosen columns (missing codes excluded,
 * nothing imputed), the method, its report write-up and figure, and the insert that writes it into the report's
 * blueprint section — the method paragraph, formulas, the 式中 paragraph, the result table (registered as a result)
 * and the reading, which cites the table it travels with. AHP takes the experts' judgement matrix instead of data.
 */
import { finiteNumber, type SurveyTable } from './survey-analysis.ts';
import { samplingAdequacy } from './psychometrics.ts';
import { exploratoryFactors } from './factor-analysis.ts';
import { linearRegression } from './regression.ts';
import { logisticRegression } from './logistic.ts';
import { ahp } from './ahp.ts';
import { ipa } from './ipa.ts';
import { kmeans, silhouette, standardize } from './kmeans.ts';
import { ahpWriting, clusterWriting, correlationWriting, ipaWriting, likertWriting, logisticWriting, profileWriting, regressionWriting, validityWriting, type MethodWriting } from './method-writing.ts';
import { groupProfile, likertDistribution, spearmanMatrix } from './composite-analysis.ts';
import { figureMetrics, methodFigure, type FigureMetric, type MethodFigureData } from './method-figures.ts';
import type { FigurePlan } from './report-figures.ts';
import type { ReportInsert } from './report-insert.ts';
import { ADVANCED_NODES } from './report-placement.ts';
import { digestText, snapshotRecipe } from './research-quality.ts';
import { exhibitName, leadFor } from './report-templates.ts';

export type AdvancedSpec =
  | { method: 'validity'; items: number[] }
  | { method: 'regression'; outcome: number; predictors: number[] }
  | { method: 'logistic'; outcome: number; predictors: number[] }
  | { method: 'ipa'; performance: number[]; importance: number[] | null; overall: number | null }
  | { method: 'cluster'; variables: number[]; k: number | 'auto' }
  | { method: 'ahp'; criteria: string[]; matrix: number[][] }
  | { method: 'profile'; group: number; dimensions: number[] }
  | { method: 'likert'; items: number[]; scale?: { min: number; max: number } }
  | { method: 'correlation'; variables: number[] };
export type AdvancedMethod = AdvancedSpec['method'];
/** `chart` is what the report figure plots, as the result's metrics; `figure` draws it for the preview. */
export type AdvancedRun = { method: AdvancedMethod; title: string; variables: string[]; n: number; total: number; writing: MethodWriting;
  chart: { caption: string; metrics: FigureMetric[] } | null; figure: FigurePlan | null;
  /** Rows left out for a value that is neither a number nor a missing code (the rest of total − n were missing). */
  invalid?: number;
  /** AHP only: the criteria and judgement matrix the experts entered, whose hash identifies the result's source. */
  judgements?: { criteria: string[]; matrix: number[][] };
  /** Cluster only: selected cluster count, silhouette scan across candidate k, and 0-based assignment aligned to table.rows (null if incomplete). */
  chosenK?: number;
  silhouetteMean?: number;
  silhouetteScan?: { k: number; mean: number }[];
  rowAssignments?: (number | null)[] };

export const ADVANCED_METHODS: readonly { id: AdvancedMethod; title: string; use: string; node: string }[] = [
  { id: 'validity', title: '效度：KMO 与因子分析', use: '判断量表题项是否适合因子分析，并给出旋转后的因子结构。', node: ADVANCED_NODES.validity },
  { id: 'regression', title: '多元线性回归', use: '在控制其他变量后，看哪些因素与一个数值结果相关。', node: ADVANCED_NODES.regression },
  { id: 'logistic', title: '二元 Logistic 回归', use: '结果是“是 / 否”时，看哪些因素与其发生概率相关。', node: ADVANCED_NODES.logistic },
  { id: 'ipa', title: '重要性—表现分析（IPA）', use: '找出重要但表现欠佳、应优先改进的属性。', node: ADVANCED_NODES.ipa },
  { id: 'cluster', title: 'K-means 聚类画像', use: '把受访者分成特征相近的几类人群。', node: ADVANCED_NODES.cluster },
  { id: 'ahp', title: '层次分析法（AHP）', use: '由专家两两比较，确定各方案准则的权重。', node: ADVANCED_NODES.ahp },
  { id: 'profile', title: '多维度组间比较', use: '一次比较各组在多个评价维度上的差异，检验校正多重比较并给出效应量。', node: ADVANCED_NODES.profile },
  { id: 'likert', title: '量表作答分布', use: '看每个评分题在各等级上的作答比例，发现均值掩盖的分化。', node: ADVANCED_NODES.likert },
  { id: 'correlation', title: '相关矩阵', use: '一次看多个维度两两之间的关联结构。', node: ADVANCED_NODES.correlation },
];
const REFUSALS: Record<string, string> = {
  'too-few-items': '至少需要 3 个题项。', 'too-few-cases': '完整案例太少，不足以估计。', 'constant-item': '有题项在完整案例中没有变化。',
  'constant-outcome': '因变量在完整案例中没有变化。', 'constant-predictor': '有自变量在完整案例中没有变化。', collinear: '自变量之间完全共线，请去掉重复或可由其他变量推出的变量。',
  'no-predictors': '至少选择一个自变量。', 'not-binary': '因变量须编码为 0 / 1（1 表示事件发生），请先在数据中重新编码。', 'one-class': '因变量只有一类取值，无法比较。',
  separation: '某个自变量能完全区分两类结果，估计值不存在；请合并类别或去掉该变量。', singular: '题项之间完全共线，请去掉重复题项。', heywood: '出现共同度大于 1 的 Heywood 情形，请减少因子数或检查题项。',
  'not-converged': '主轴因子法没有收敛，题项之间缺少共同变异。', 'bad-factor-count': '因子数须小于题项数。', 'too-few-rows': '完整案例太少。', 'bad-k': '聚类数须在 2 到案例数之间。',
  'too-few-distinct': '不同的观测少于聚类数。', 'uneven-rows': '变量长度不一致。', 'too-few-attributes': '至少需要 2 个属性。', 'uneven-columns': '属性评分的长度不一致。',
  'no-importance': '请为每个属性选择重要性评分，或选择总体满意度以推导重要性。', 'no-cases': '没有完整案例。', 'too-small': '至少需要 2 个准则。', 'too-large': '准则不能超过 15 个。',
  'no-shared-variance': '题项之间几乎没有相关，KMO 无从计算，不适合做因子分析。', 'perfect-fit': '因变量可由自变量精确算出（如总分对其组成题项回归），没有残差，无法检验；请去掉构成因变量的题项。',
  'no-convergence': '迭代未能收敛，估计值不可靠；请检查是否有几乎能区分两类结果的变量，或减少自变量。',
  'extreme-units': '某个自变量的计量单位过小，发生比比率超出可表示的范围；请换用更大的单位（如以万元计）后再估计。',
  'not-square': '判断矩阵须为方阵。', 'not-positive': '判断矩阵的值须为正数。', 'not-reciprocal': '判断矩阵须满足 aji = 1 / aij。',
};
export const refusalText = (code: string) => REFUSALS[code] ?? '无法计算。';

/** Complete row indices paired with completeCases semantics for cluster-to-table alignment without changing completeCases's return shape. */
function completeRowIndices(table: SurveyTable, columns: readonly number[], missingCodes: readonly string[]): number[] {
  const missing = new Set(missingCodes.map(c => c.trim()));
  const kept: number[] = [];
  table.rows.forEach((row, idx) => {
    const texts = columns.map(c => (row[c] ?? '').trim());
    const values = texts.map(text => (!text || missing.has(text) ? null : finiteNumber(text)));
    if (texts.some((text, j) => text && !missing.has(text) && values[j] === null)) return;
    if (values.some(v => v === null)) return;
    kept.push(idx);
  });
  return kept;
}

/** Rows where every chosen column is a finite number and not a missing code; nothing is imputed. */
export function completeCases(table: SurveyTable, columns: readonly number[], missingCodes: readonly string[]): { columns: number[][]; n: number; total: number; invalid: number } {
  const missing = new Set(missingCodes.map(c => c.trim())), kept: number[][] = columns.map(() => []);
  // A row left out for a value that is neither a number nor a missing code is invalid, not missing.
  let n = 0, invalid = 0;
  for (const row of table.rows) {
    const texts = columns.map(c => (row[c] ?? '').trim()), values = texts.map(text => (!text || missing.has(text) ? null : finiteNumber(text)));
    if (texts.some((text, j) => text && !missing.has(text) && values[j] === null)) { invalid++; continue; }
    if (values.some(v => v === null)) continue;
    values.forEach((v, j) => kept[j].push(v!));
    n++;
  }
  return { columns: kept, n, total: table.rows.length, invalid };
}

const label = (table: SurveyTable, c: number) => table.columnLabels?.[table.headers[c]] ?? table.headers[c] ?? `第 ${c + 1} 列`;

/**
 * The columns a method reads: `all` of them, and the `scaled` ones it treats as quantities (every one but a logistic
 * outcome, which is a 0/1 choice). With a linked questionnaire the scaled ones must be numeric or rating questions.
 */
export function advancedColumns(spec: AdvancedSpec): { all: number[]; scaled: number[] } {
  if (spec.method === 'profile') return { all: [spec.group, ...spec.dimensions], scaled: spec.dimensions };
  if (spec.method === 'likert') return { all: spec.items, scaled: spec.items };
  if (spec.method === 'correlation') return { all: spec.variables, scaled: spec.variables };
  const all = spec.method === 'ahp' ? [] : spec.method === 'validity' ? spec.items : spec.method === 'cluster' ? spec.variables
    : spec.method === 'ipa' ? [...spec.performance, ...(spec.importance ?? []), ...(spec.overall === null ? [] : [spec.overall])] : [spec.outcome, ...spec.predictors];
  return { all, scaled: spec.method === 'logistic' ? all.slice(1) : all };
}

/** Reverse-scored items as the questionnaire declares them: min + max − value for every non-missing number. */
export function reverseScored(table: SurveyTable, items: readonly { column: number; min: number; max: number }[], missingCodes: readonly string[]): SurveyTable {
  if (!items.length) return table;
  const missing = new Set(missingCodes.map(c => c.trim()));
  return { ...table, rows: table.rows.map(row => row.map((cell, c) => {
    const item = items.find(i => i.column === c), text = (cell ?? '').trim(), value = item && text && !missing.has(text) ? finiteNumber(text) : null;
    return item && value !== null ? String(item.min + item.max - value) : cell;
  })) };
}

/** One method on the table, written up for the report; a refusal says why in the user's words. */
export function runAdvanced(spec: AdvancedSpec, table: SurveyTable, missingCodes: readonly string[]): AdvancedRun | { refused: string } {
  if (spec.method === 'ahp') {
    if (spec.criteria.length !== spec.matrix.length) return { refused: '准则数与判断矩阵的阶数不一致。' };
    if (new Set(spec.criteria).size !== spec.criteria.length) return { refused: '准则名称不能重复。' };
    const r = ahp(spec.matrix);
    if ('refused' in r) return { refused: refusalText(r.refused) };
    return { method: 'ahp', title: '评价准则权重', variables: spec.criteria, n: spec.criteria.length, total: spec.criteria.length, writing: ahpWriting(r, spec.criteria), chart: null, figure: null,
      judgements: { criteria: spec.criteria, matrix: spec.matrix } };
  }
  if (spec.method === 'profile' || spec.method === 'likert' || spec.method === 'correlation') return runComposite(spec, table, missingCodes);
  const columns = advancedColumns(spec).all;
  if ((spec.method === 'regression' || spec.method === 'logistic') && spec.predictors.length > MAX_PREDICTORS) return { refused: `自变量至多 ${MAX_PREDICTORS} 个，结果表才能放进报告与 PPT；请先按研究问题筛选。` };
  if (spec.method === 'ipa' && spec.performance.length > MAX_ATTRIBUTES) return { refused: `属性至多 ${MAX_ATTRIBUTES} 个，结果表才能放进报告与 PPT。` };
  if (spec.method === 'validity' && spec.items.length > MAX_ITEMS) return { refused: `题项至多 ${MAX_ITEMS} 个，载荷表才能放进报告；请按维度分组后分别检验。` };
  // Nothing chosen yet: say so instead of computing on no columns.
  const least = spec.method === 'validity' ? 3 : spec.method === 'cluster' || spec.method === 'ipa' ? 2 : spec.method === 'regression' || spec.method === 'logistic' ? 2 : 1;
  if (columns.length < least) return { refused: spec.method === 'validity' ? refusalText('too-few-items') : spec.method === 'cluster' ? '至少选择 2 个聚类变量。' : spec.method === 'ipa' ? '至少选择 2 个属性。' : '请选择因变量和至少一个自变量。' };
  if (new Set(columns).size !== columns.length) return { refused: '同一列不能同时担任两个角色。' };
  const data = completeCases(table, columns, missingCodes), names = columns.map(c => label(table, c));
  if (!data.n) return { refused: refusalText('no-cases') };
  switch (spec.method) {
    case 'validity': {
      const adequacy = samplingAdequacy(data.columns);
      if ('refused' in adequacy) return { refused: refusalText(adequacy.refused) };
      const solution = exploratoryFactors(data.columns);
      if ('refused' in solution) return { refused: refusalText(solution.refused) };
      if (solution.factors > MAX_FACTORS) return { refused: `提取出 ${solution.factors} 个因子，超过 ${MAX_FACTORS} 个，载荷表无法排进报告；请按维度分组后分别检验。` };
      return withFigure({ method: 'validity', title: '题项旋转后因子载荷', variables: names, n: data.n, total: data.total, invalid: data.invalid, writing: validityWriting(adequacy, solution, names) },
        '题项相关矩阵特征值碎石图', { kind: 'scree', eigenvalues: solution.eigenvalues });
    }
    case 'regression': case 'logistic': {
      const [y, ...xs] = data.columns, predictors = xs.map((values, j) => ({ name: names[j + 1], values }));
      if (spec.method === 'regression') {
        const fit = linearRegression(y, predictors);
        if ('refused' in fit) return { refused: refusalText(fit.refused) };
        return withFigure({ method: 'regression', title: `${names[0]}影响因素`, variables: names, n: data.n, total: data.total, invalid: data.invalid, writing: regressionWriting(fit, names[0]) },
          `${names[0]}影响因素的回归系数及其 95% 置信区间`, { kind: 'forest', rows: fit.coefficients.slice(1).map(c => ({ name: c.name, estimate: c.estimate, low: c.ci[0], high: c.ci[1] })) });
      }
      const fit = logisticRegression(y, predictors);
      if ('refused' in fit) return { refused: refusalText(fit.refused) };
      const event = names[0].replace(/^(?:是否|有无)/u, '').trim() || names[0];
      return withFigure({ method: 'logistic', title: `${names[0]}影响因素`, variables: names, n: data.n, total: data.total, invalid: data.invalid, writing: logisticWriting(fit, names[0], event) },
        `${event}影响因素的发生比比率及其 95% 置信区间`, { kind: 'forest', rows: fit.coefficients.slice(1).map(c => ({ name: c.name, estimate: c.oddsRatio, low: c.oddsRatioCi[0], high: c.oddsRatioCi[1] })) });
    }
    case 'ipa': {
      const k = spec.performance.length, performance = data.columns.slice(0, k), importance = spec.importance ? data.columns.slice(k, 2 * k) : null;
      const overall = spec.overall === null ? undefined : data.columns.at(-1)!;
      const result = ipa(performance.map((values, j) => ({ name: names[j], performance: values, ...(importance ? { importance: importance[j] } : {}) })), { overall });
      if ('refused' in result) return { refused: refusalText(result.refused) };
      return withFigure({ method: 'ipa', title: '各属性重要性与表现', variables: names.slice(0, k), n: data.n, total: data.total, invalid: data.invalid, writing: ipaWriting(result) },
        '各属性重要性—表现象限图', { kind: 'quadrant', points: result.points, lines: result.lines });
    }
    case 'cluster': {
      if (spec.variables.length > MAX_CLUSTER_VARIABLES) return { refused: `聚类变量至多 ${MAX_CLUSTER_VARIABLES} 个，结果表才能排进报告（不超过 10 列）。` };
      const rows = standardize(data.columns[0].map((_, i) => data.columns.map(c => c[i])));
      const keptIndices = completeRowIndices(table, columns, missingCodes);
      const candidates = spec.k === 'auto' ? [2, 3, 4, 5] : [spec.k];
      let bestFit: ReturnType<typeof kmeans> | null = null;
      let bestMean = -Infinity;
      let firstRefusal: string | null = null;
      const scan: { k: number; mean: number }[] = [];
      for (const kCandidate of candidates) {
        const fitCandidate = kmeans(rows, kCandidate, { seed: 'evix-advanced' });
        if ('refused' in fitCandidate) {
          if (!firstRefusal) firstRefusal = fitCandidate.refused;
          continue;
        }
        const mean = silhouette(...silhouetteSample(rows, fitCandidate.assignments)).mean;
        scan.push({ k: kCandidate, mean });
        if (!bestFit || 'refused' in bestFit || mean > bestMean) {
          bestFit = fitCandidate;
          bestMean = mean;
        }
      }
      if (!bestFit || 'refused' in bestFit) return { refused: refusalText(firstRefusal ?? 'bad-k') };
      const rowAssignments: (number | null)[] = Array(table.rows.length).fill(null);
      keptIndices.forEach((rowIdx, pos) => { rowAssignments[rowIdx] = bestFit && !('refused' in bestFit) ? bestFit.assignments[pos] : null; });
      const baseWriting = clusterWriting(bestFit, bestMean, names);
      const writing = spec.k === 'auto' && scan.length > 1
        ? { ...baseWriting, reading: `经 $k\\in\\{${scan.map(s => s.k).join(',')}\\}$ 轮廓系数比较（${scan.map(s => `$k=${s.k}$ 时 $\\bar{s}=${s.mean.toFixed(3)}$`).join('，')}），$k=${bestFit.k}$ 类划分轮廓系数最优；${baseWriting.reading}` }
        : baseWriting;
      return withFigure({ method: 'cluster', title: '各类人群的标准化中心', variables: names, n: data.n, total: data.total, invalid: data.invalid, writing, chosenK: bestFit.k, silhouetteMean: bestMean, silhouetteScan: scan, rowAssignments },
        '各类人群标准化中心剖面图', { kind: 'profile', centers: bestFit.centers, sizes: bestFit.sizes, variables: names });
    }
  }
}
/**
 * The composite methods read several dimensions in one result; the profile's grouping column is a category, so they
 * take their own complete rows instead of the all-numeric complete cases.
 */
function runComposite(spec: Extract<AdvancedSpec, { method: 'profile' | 'likert' | 'correlation' }>, table: SurveyTable, missingCodes: readonly string[]): AdvancedRun | { refused: string } {
  const columns = advancedColumns(spec).all;
  if (new Set(columns).size !== columns.length) return { refused: '同一列不能同时担任两个角色。' };
  if (columns.some(c => !Number.isInteger(c) || c < 0 || c >= table.headers.length)) return { refused: '请选择有效列。' };
  const names = (list: readonly number[]) => list.map(c => label(table, c));
  if (spec.method === 'profile') {
    if (spec.dimensions.length > MAX_DIMENSIONS) return { refused: `评价维度至多 ${MAX_DIMENSIONS} 个，结果表才能排进报告。` };
    const group = label(table, spec.group), dims = names(spec.dimensions), r = groupProfile(table, spec.group, spec.dimensions, dims, missingCodes);
    if ('refused' in r) return r;
    return withFigure({ method: 'profile', title: `不同${group}的各评价维度差异`, variables: [group, ...dims], n: r.n, total: r.total, invalid: r.invalid, writing: profileWriting(r, group) },
      `不同${group}受访者各评价维度均值对比图`, { kind: 'dots', dimensions: dims, groups: r.groups, means: r.dimensions.map(d => d.means) });
  }
  if (spec.method === 'likert') {
    if (spec.items.length > MAX_ATTRIBUTES) return { refused: `评分题至多 ${MAX_ATTRIBUTES} 个，结果表才能放进报告与 PPT。` };
    const items = names(spec.items), r = likertDistribution(table, spec.items, items, missingCodes, spec.scale);
    if ('refused' in r) return r;
    return withFigure({ method: 'likert', title: '各评价维度作答分布', variables: items, n: r.n, total: r.total, invalid: r.invalid, writing: likertWriting(r) },
      '各评价维度作答分布图', { kind: 'likert', items, levels: r.levels, shares: r.items.map(x => x.shares) });
  }
  if (spec.variables.length > MAX_CORRELATION_VARIABLES) return { refused: `变量至多 ${MAX_CORRELATION_VARIABLES} 个，相关矩阵表才能排进报告（不超过 10 列）。` };
  const variables = names(spec.variables), r = spearmanMatrix(table, spec.variables, variables, missingCodes);
  if ('refused' in r) return r;
  return withFigure({ method: 'correlation', title: '各评价维度相关系数矩阵', variables, n: r.n, total: r.total, invalid: r.invalid, writing: correlationWriting(r) },
    '各评价维度 Spearman 相关系数热力图', { kind: 'correlation', variables, pairs: r.pairs });
}
// A profile table has a column per group plus three; a correlation table one per variable but the last, plus one.
export const MAX_DIMENSIONS = 8, MAX_CORRELATION_VARIABLES = 9;
const ACCENT = '#2F6B4F';
/**
 * The source an AHP result names. The matrix is typed in here; nothing shows who judged, so it is never called an
 * expert panel's: the report says it was entered and that its source is unverified.
 */
export const AHP_SOURCE = '用户录入的两两比较判断矩阵（来源未核验）';
// The widest result table the Word export takes is 10 columns: a cluster table has 3 more than its variables, a
// factor table 2 more than its factors.
export const MAX_CLUSTER_VARIABLES = 7, MAX_FACTORS = 8;
// Rows: a PPT table takes 15 with its header, a LaTeX table 25. A regression table adds the intercept to its predictors.
export const MAX_PREDICTORS = 13, MAX_ATTRIBUTES = 14, MAX_ITEMS = 24;

/** The run with its figure, drawn from the same metrics the report's figure will be drawn from. */
function withFigure(run: Omit<AdvancedRun, 'chart' | 'figure'>, caption: string, data: MethodFigureData): AdvancedRun {
  const metrics = figureMetrics(data);
  if (!metrics) return { ...run, chart: null, figure: null };
  return { ...run, chart: { caption, metrics }, figure: methodFigure({ method: run.method, n: run.n, headers: run.writing.table.headers, rows: run.writing.table.rows, metrics }, ACCENT) };
}
// The silhouette compares every row with every other; past this many rows it is taken on an evenly spaced sample
// of rows (as sklearn's sample_size does), which keeps a large import from freezing the page.
const SILHOUETTE_ROWS = 2000;
function silhouetteSample<T>(rows: readonly T[], assignments: readonly number[]): [T[], number[]] {
  const step = Math.max(1, Math.ceil(rows.length / SILHOUETTE_ROWS)), keep = rows.flatMap((_, i) => (i % step ? [] : [i]));
  return [keep.map(i => rows[i]), keep.map(i => assignments[i])];
}

/**
 * The insert that writes a run into its blueprint section: method paragraph, formulas, 式中 paragraph, the table
 * (registered as a result of this method, without a computation receipt) and the reading that cites it.
 */
export async function advancedInsert(
  run: AdvancedRun,
  source: { name: string; hash: string; simulated: boolean },
  scope: readonly string[] = [],
  options: { leadVariant?: number } = {},
): Promise<ReportInsert> {
  const table = run.writing.table;
  // AHP weighs the experts' pairwise judgements, not the survey: its result names that input, never the loaded data.
  const origin = run.method === 'ahp'
    ? { sourceName: AHP_SOURCE, sourceHash: await digestText(JSON.stringify(run.judgements ?? [run.variables, table.rows])), classification: 'user_provided' as const }
    : { sourceName: source.name, sourceHash: source.hash, classification: source.simulated ? 'simulated' as const : 'user_provided' as const };
  const result = await snapshotRecipe({
    method: run.method, n: run.n, total: run.total, excluded: run.total - run.n, missingRows: run.total - run.n - (run.invalid ?? 0), invalidRows: run.invalid ?? 0,
    metrics: run.chart?.metrics ?? [], headers: table.headers, rows: table.rows, warnings: run.method === 'ahp' ? [] : scope.slice(0, 30).map(line => line.slice(0, 1000)), interpretation: '',
  }, { title: table.caption, sourceUrl: '', ...origin, variables: run.variables.slice(0, 4) });
  const node = ADVANCED_METHODS.find(m => m.id === run.method)!.node, at = run.writing.formulas.length + 2;
  const cites = run.chart ? `[[表:@${at}]]和[[图:@${at + 2}]]` : `[[表:@${at}]]`;
  const leadIn = leadFor(cites, options.leadVariant);
  return { id: crypto.randomUUID(), node, source: '数据分析 · 高级方法', items: [
    { kind: 'paragraph', text: run.writing.text },
    ...run.writing.formulas.map(tex => ({ kind: 'formula' as const, tex })),
    { kind: 'paragraph', text: run.writing.where },
    // Exhibits are named "…表" and "…图", the project's naming (research-chart-production).
    { kind: 'table', result, caption: exhibitName(table.caption, 'table') },
    { kind: 'paragraph', text: table.note },
    ...(run.chart ? [{ kind: 'figure' as const, result, caption: exhibitName(run.chart.caption, 'chart') }] : []),
    // The reading cites the table (and figure) above it: "@N" names the insert's own item N, resolved when the insert is applied.
    { kind: 'paragraph', text: `${leadIn}${run.writing.reading}` },
  ] };
}
