import assert from 'node:assert/strict';
import test from 'node:test';
import {
  averageRanks,
  pairedCorrelation,
  runRecipe,
} from '../lib/analysis-recipes.ts';
import {
  chiSquareUpper,
  correlationTest,
  fisherExact,
  formatCoefficient,
  formatP,
  formatStat,
  fUpper,
  holm,
  kruskalWallis,
  mannWhitney,
  meanInterval,
  oneWayAnova,
  tTwoSided,
  welchAnova,
  welchT,
  wilsonInterval,
} from '../lib/inference.ts';
import {
  analyzeKano,
  buildKanoSnapshot,
  classifyKanoPair,
  KANO_CATEGORY_LABELS,
  KANO_MATRIX,
  parseKanoLevel,
} from '../lib/kano.ts';
import {
  analyzeMultiResponse,
  buildMultiResponseSnapshot,
  splitMultiTokens,
} from '../lib/multi-response.ts';
import { verifyResearchQuality } from '../lib/research-quality.ts';
import {
  achievedMargin,
  allocate,
  methodsStatement,
  sampleSize,
  SAMPLING_KINDS,
  validateSizePlan,
} from '../lib/sampling.ts';
import {
  auxiliaryEstimators,
  clusterSample,
  hansenHurwitz,
  horvitzThompson,
  postStratified,
  randomizedResponse,
  srsMean,
  srsProportion,
  stratifiedMean,
  stratifiedProportion,
  systematicEstimate,
  twoStage,
} from '../lib/sampling-estimators.ts';
import {
  allocationGains,
  clusterPlan,
  cumRootF,
  nonresponsePlan,
  rrPlan,
  stratifiedSampleSize,
  systematicPlan,
  twoGroupPlan,
  twoPhasePlan,
  twoStagePlan,
} from '../lib/sampling-planning.ts';
import { describeNumbers, finiteNumber, parseSurveyCsv } from '../lib/survey-analysis.ts';

const glue = (left, right) => `${left}${right}`;

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const P_ZERO_ROUNDING_RE = /\bp\s*=\s*0\.000\b/iu;
const INTERNAL_JARGON_RE = new RegExp(
  `(?:\\b(?:${[
    glue('Re', 'Act'),
    glue('Epistemic', 'Graph'),
    glue('BY', 'OK'),
    glue('DA', 'G'),
    `${glue('Tra', 'ck')}\\s*[12]`,
  ].join('|')})\\b|${[
    glue('提示', '词'),
    glue('大模', '型'),
    glue('算', '子'),
    glue('沙', '盒'),
    glue('有向', '图'),
  ].join('|')})`,
  'u',
);

const GLUED_STAT_TOKENS = [
  glue('Mann-Whitney', 'U'),
  glue('Mann–Whitney', 'U'),
  glue("Cliff's", 'δ'),
  glue('Kruskal-Wallis', 'H'),
  glue('Kruskal–Wallis', 'H'),
  glue("Cronbach's", 'α'),
  glue('Spearman', 'ρ'),
  glue('Cramér', 'V'),
  glue("Cramér's", 'V'),
  glue("Student's", 't'),
  glue("Welch's", 't'),
  glue("Cohen's", 'd'),
];

function assertStatisticalProseHygiene(text, context) {
  assert.equal(typeof text, 'string', `${context}: expected string`);
  assert.doesNotMatch(
    text,
    FORBIDDEN_BRACKETS_RE,
    `${context}: must contain zero forbidden brackets: "${text}"`,
  );
  assert.doesNotMatch(
    text,
    P_ZERO_ROUNDING_RE,
    `${context}: must contain zero p=0.000 rounding artifact: "${text}"`,
  );
  assert.doesNotMatch(
    text,
    INTERNAL_JARGON_RE,
    `${context}: must contain zero internal tech jargon: "${text}"`,
  );
  for (const token of GLUED_STAT_TOKENS) {
    assert.equal(
      text.includes(token),
      false,
      `${context}: must contain zero glued statistical symbol (${token}): "${text}"`,
    );
  }
}

function assertClose(actual, expected, tol, label) {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
    `${label}: expected ${actual} to be within ${tol} of ${expected}`,
  );
}

test('Welch t, Welch ANOVA, Mann-Whitney U, Kruskal-Wallis H, Pearson chi-square, Fisher exact, Wilson CI, and Spearman rho match analytical reference values', () => {
  // 1. Welch's t: x=[10,12,14,16,18] (n1=5, m1=14, v1=10), y=[4,6,8,10] (n2=4, m2=7, v2=20/3)
  // Exact Satterthwaite: a=2, b=5/3, se=sqrt(11/3), t=7/sqrt(11/3), df=363/52
  const wt = welchT([10, 12, 14, 16, 18], [4, 6, 8, 10]);
  assert.ok(wt);
  const expectedSe = Math.sqrt(11 / 3);
  assertClose(wt.difference, 7, 1e-12, 'welchT.difference');
  assertClose(wt.t, 7 / expectedSe, 1e-12, 'welchT.t');
  assertClose(wt.df, 363 / 52, 1e-12, 'welchT.df');
  assertClose(wt.p, tTwoSided(wt.t, wt.df), 1e-14, 'welchT.p');
  assert.ok(wt.ci.lower < wt.difference && wt.difference < wt.ci.upper);
  assert.ok(wt.hedgesG !== null && wt.hedgesG > 1.5);
  assert.ok(wt.gInterval !== null && wt.gInterval.lower < wt.hedgesG && wt.hedgesG < wt.gInterval.upper);

  // 2. Welch heteroscedastic one-way ANOVA & classic ANOVA on 3 heteroscedastic groups
  const g1 = [2, 4, 6]; // mean=4, var=4, w=3/4
  const g2 = [10, 14, 18]; // mean=14, var=16, w=3/16
  const g3 = [20, 21, 22]; // mean=21, var=1, w=3
  const wa = welchAnova([g1, g2, g3]);
  const oa = oneWayAnova([g1, g2, g3]);
  assert.ok(wa && oa);
  assert.equal(wa.df1, 2);
  const w = [3 / 4, 3 / 16, 3];
  const sw = w[0] + w[1] + w[2];
  const centre = (w[0] * 4 + w[1] * 14 + w[2] * 21) / sw;
  const aTerm = (w[0] * (4 - centre) ** 2 + w[1] * (14 - centre) ** 2 + w[2] * (21 - centre) ** 2) / 2;
  const tmp = ((1 - w[0] / sw) ** 2 + (1 - w[1] / sw) ** 2 + (1 - w[2] / sw) ** 2) / 2;
  const expectedWelchF = aTerm / (1 + (2 * 1) / 8 * tmp);
  const expectedWelchDf2 = 8 / (3 * tmp);
  assertClose(wa.f, expectedWelchF, 1e-12, 'welchAnova.f');
  assertClose(wa.df2, expectedWelchDf2, 1e-12, 'welchAnova.df2');
  assertClose(wa.p, fUpper(expectedWelchF, 2, expectedWelchDf2), 1e-14, 'welchAnova.p');
  assert.ok(oa.etaSquared > 0.9 && oa.etaSquared < 1);

  // 3. Mann-Whitney U exact distribution (no ties, n1=4, n2=4): U=0 => two-sided p = 2 / C(8,4) = 2/70 = 1/35
  const mwExact = mannWhitney([1, 2, 3, 4], [5, 6, 7, 8]);
  assert.ok(mwExact);
  assert.equal(mwExact.method, 'exact');
  assert.equal(mwExact.u, 0);
  assert.equal(mwExact.rankBiserial, -1);
  assertClose(mwExact.p, 1 / 35, 1e-14, 'mannWhitney.exact.p');

  // Mann-Whitney U with ties switches cleanly to continuity- & tie-corrected normal approximation
  const mwTied = mannWhitney([1, 2, 2, 2, 3, 3], [5, 6, 7, 8, 9, 10]);
  assert.ok(mwTied);
  assert.equal(mwTied.method, 'normal');
  assert.equal(mwTied.u, 0);
  assert.ok(mwTied.p > 0 && mwTied.p < 0.01);

  // 4. Kruskal-Wallis H: [[1,2,3],[4,5,6],[7,8,9]] => H = 7.2, df = 2, epsilon^2 = 7.2/8 = 0.9, chi2(df=2) tail = exp(-H/2)
  const kw = kruskalWallis([
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ]);
  assert.ok(kw);
  assert.equal(kw.df, 2);
  assertClose(kw.h, 7.2, 1e-12, 'kruskalWallis.h');
  assertClose(kw.epsilonSquared, 0.9, 1e-12, 'kruskalWallis.epsilonSquared');
  assertClose(kw.p, Math.exp(-3.6), 1e-14, 'kruskalWallis.p');

  // 5. Pearson chi-square & Fisher exact (direct + runRecipe crosstab automatic sparse-cell promotion)
  assertClose(chiSquareUpper(6.0, 2), Math.exp(-3.0), 1e-14, 'chiSquareUpper(df=2)');
  assertClose(fisherExact(4, 0, 0, 4), 1 / 35, 1e-13, 'fisherExact(4,0,0,4)');

  const denseRows = [
    ...Array.from({ length: 30 }, () => '甲,满意'),
    ...Array.from({ length: 10 }, () => '甲,不满意'),
    ...Array.from({ length: 10 }, () => '乙,满意'),
    ...Array.from({ length: 30 }, () => '乙,不满意'),
  ];
  const denseTable = parseSurveyCsv(['组别,态度', ...denseRows].join('\n'));
  const denseCross = runRecipe(
    denseTable,
    { id: 'r-dense', method: 'crosstab', x: 0, y: 1, question: '' },
    [],
  );
  assert.equal(denseCross.inference?.primary.name, 'Pearson χ² 检验');
  assertClose(
    denseCross.metrics.find(m => m.label === 'Pearson χ²')?.value,
    20,
    1e-12,
    'crosstab.chiSquare',
  );
  assertClose(
    denseCross.metrics.find(m => m.label === 'Cramér V')?.value,
    0.5,
    1e-12,
    'crosstab.cramerV',
  );

  const sparseTable = parseSurveyCsv(
    ['组别,态度', ...Array(4).fill('甲,满意'), ...Array(4).fill('乙,不满意')].join('\n'),
  );
  const sparseCross = runRecipe(
    sparseTable,
    { id: 'r-sparse', method: 'crosstab', x: 0, y: 1, question: '' },
    [],
  );
  assert.equal(
    sparseCross.inference?.primary.name,
    'Fisher 精确检验',
    '2x2 table with expected cell < 5 must promote Fisher exact test to primary',
  );
  assertClose(sparseCross.inference?.primary.p, 1 / 35, 1e-13, 'sparseCross.fisher.p');

  // 6. Wilson score 95% interval: exact boundary clamping & symmetry
  const wZero = wilsonInterval(0, 25);
  const wFull = wilsonInterval(25, 25);
  const wMid = wilsonInterval(8, 25);
  const wComp = wilsonInterval(17, 25);
  assert.ok(wZero && wFull && wMid && wComp);
  assert.ok(wZero.lower >= 0 && wFull.upper <= 1);
  assertClose(wZero.lower, 0, 1e-15, 'wilson.zero.lower');
  assert.ok(wZero.upper > 0.1 && wZero.upper < 0.2);
  assertClose(wFull.upper, 1, 1e-15, 'wilson.full.upper');
  assertClose(wZero.upper, 1 - wFull.lower, 1e-14, 'wilson.boundary.symmetry');
  assertClose(wMid.lower, 1 - wComp.upper, 1e-14, 'wilson.interior.symmetry');

  // 7. Spearman rho: strictly monotone exponential transform => exact rho = 1, plus tied-rank dataset
  const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const ysExp = xs.map(v => Math.exp(v));
  assertClose(pairedCorrelation(averageRanks(xs), averageRanks(ysExp)), 1, 1e-15, 'spearman.monotone');

  const spearmanTable = parseSurveyCsv(
    [
      '投入时长,满意度评分',
      '1,2',
      '2,3',
      '2,4',
      '4,5',
      '5,4',
      '6,7',
      '7,8',
      '8,9',
      '9,8',
      '10,10',
      '11,11',
      '12,12',
    ].join('\n'),
  );
  const spearmanRes = runRecipe(
    spearmanTable,
    { id: 'r-spearman', method: 'spearman', x: 0, y: 1, question: '' },
    [],
  );
  const rhoVal = spearmanRes.metrics.find(m => m.label === 'Spearman ρ')?.value;
  assert.ok(rhoVal !== null && rhoVal > 0.9 && rhoVal < 1);
  assert.ok(spearmanRes.inference?.primary.p !== null && spearmanRes.inference.primary.p < 0.001);
  assert.match(spearmanRes.inference.primary.line, /p < \.001/u);
  assertStatisticalProseHygiene(spearmanRes.inference.primary.line, 'spearman.line');

  // Holm step-down monotonicity & order preservation
  assert.deepEqual(
    holm([0.04, 0.01, 0.2]).map(v => Number(v.toFixed(4))),
    [0.08, 0.03, 0.2],
  );
});

test('inferential routines exhibit complete NaN, Infinity, degenerate-sample, and zero-variance immunity without p=0.000 leaks', () => {
  // Constant / zero-variance samples return null rather than NaN or division-by-zero Infinity
  assert.equal(welchT([5, 5, 5, 5], [5, 5, 5, 5]), null);
  assert.equal(welchT([1], [2, 3, 4]), null);
  assert.equal(oneWayAnova([[3, 3, 3], [3, 3, 3]]), null);
  assert.equal(welchAnova([[1, 2, 3], [4, 4, 4]]), null);
  assert.equal(mannWhitney([7, 7, 7], [7, 7, 7]), null);
  assert.equal(mannWhitney([], [1, 2, 3]), null);
  assert.equal(kruskalWallis([[9, 9, 9], [9, 9, 9]]), null);
  assert.equal(kruskalWallis([[1, 2, 3]]), null);
  assert.equal(pairedCorrelation([4, 4, 4, 4], [1, 2, 3, 4]), null);
  assert.equal(meanInterval([42]), null);

  // NaN / Infinity / out-of-domain parameters fail closed to null or clean sentinel strings
  assert.equal(correlationTest(NaN, 20, true), null);
  assert.equal(correlationTest(Infinity, 20, true), null);
  assert.equal(correlationTest(0.5, 2, true), null);
  assert.equal(wilsonInterval(5, 0), null);
  assert.equal(wilsonInterval(5, NaN), null);
  assert.equal(wilsonInterval(-1, 10), null);
  assert.equal(wilsonInterval(11, 10), null);
  assert.equal(finiteNumber('NaN'), null);
  assert.equal(finiteNumber('Infinity'), null);
  assert.equal(finiteNumber('-Infinity'), null);
  assert.equal(describeNumbers([]), null);

  // Dirty CSV rows containing NaN / Infinity tokens are quarantined into invalidRows without poisoning group inference
  const dirtyTable = parseSurveyCsv(
    ['组别,得分', '甲,10', '甲,12', '甲,NaN', '乙,20', '乙,24', '乙,Infinity'].join('\n'),
  );
  const dirtyGroups = runRecipe(
    dirtyTable,
    { id: 'r-dirty', method: 'groups', x: 0, y: 1, question: '' },
    [],
  );
  assert.equal(dirtyGroups.n, 4);
  assert.equal(dirtyGroups.invalidRows, 2);
  assert.ok(dirtyGroups.inference?.primary.p !== null && Number.isFinite(dirtyGroups.inference.primary.p));

  // formatP / formatStat / formatCoefficient never emit p=0.000, NaN, or Infinity
  assert.equal(formatP(0), 'p < .001');
  assert.equal(formatP(1e-12), 'p < .001');
  assert.equal(formatP(0.042), 'p = .042');
  assert.equal(formatP(null), 'p 不定义');
  assert.equal(formatP(NaN), 'p 不定义');
  assert.equal(formatP(Infinity), 'p 不定义');
  assert.equal(formatStat(NaN), '—');
  assert.equal(formatStat(-Infinity), '—');
  assert.equal(formatCoefficient(-0.456), '-.46');

  for (const formatted of [formatP(0), formatP(0.0001), formatP(0.25), formatP(NaN)]) {
    assertStatisticalProseHygiene(formatted, 'formatP');
  }
});

test('sampling, planning, and design-based estimators enforce design-effect (Deff) inflation, variance ordering, and non-probability honesty', () => {
  // 1. SRS vs Deff > 1 vs finite population correction (Cochran §4.4)
  const srsPlan = {
    target: 'proportion',
    confidence: '0.95',
    margin: 0.05,
    proportion: 0.5,
    sd: 1,
    population: null,
    designEffect: 1,
    validRate: 0.8,
    subgroups: 1,
  };
  const srsRes = sampleSize(srsPlan);
  assert.equal(srsRes.completes, 385);
  assert.equal(srsRes.contacts, 482);

  const clusterDeffRes = sampleSize({ ...srsPlan, designEffect: 1.8 });
  assert.equal(clusterDeffRes.completes, 692);
  assert.ok(clusterDeffRes.completes > srsRes.completes);

  const fpcRes = sampleSize({ ...srsPlan, population: 1000 });
  assert.equal(fpcRes.completes, 278);
  assert.ok(fpcRes.completes < srsRes.completes);

  // Reject Deff < 1 and invalid margins/proportions cleanly
  const badIssues = validateSizePlan({ ...srsPlan, designEffect: 0.8, margin: 0 });
  assert.ok(badIssues.length >= 2);
  for (const issue of badIssues) assertStatisticalProseHygiene(issue, 'validateSizePlan');
  assert.equal(achievedMargin({ n: 400, confidence: '0.95', proportion: 0.5, population: null, designEffect: 0.5 }), null);
  assert.equal(achievedMargin({ n: 100, confidence: '0.95', proportion: 0.5, population: 100, designEffect: 1 }), 0);

  // 2. Probability vs non-probability honesty in SAMPLING_KINDS and methodsStatement
  assert.equal(SAMPLING_KINDS.srs.probability, true);
  assert.equal(SAMPLING_KINDS.stratified.probability, true);
  assert.equal(SAMPLING_KINDS.cluster.probability, true);
  assert.equal(SAMPLING_KINDS.quota.probability, false);
  assert.equal(SAMPLING_KINDS.convenience.probability, false);

  const probStatement = methodsStatement({
    kind: 'stratified',
    population: '本市 60 岁及以上常住居民',
    frame: '街道社区老年人口登记台账',
    plan: { ...srsPlan, designEffect: 1.2 },
    result: sampleSize({ ...srsPlan, designEffect: 1.2 }),
  });
  assert.match(probStatement, /抽样误差不超过设定的允许误差/u);
  assertStatisticalProseHygiene(probStatement, 'methodsStatement-probability');

  const convenienceStatement = methodsStatement({
    kind: 'convenience',
    population: '城市青年外卖消费者',
    frame: '线上公开问卷链接与社群转发',
    plan: srsPlan,
    result: srsRes,
  });
  assert.match(convenienceStatement, /不满足随机抽样前提/u);
  assert.match(convenienceStatement, /不计算抽样误差/u);
  assertStatisticalProseHygiene(convenienceStatement, 'methodsStatement-convenience');

  // 3. Cluster Deff planning (equal vs unequal cluster size CV) & Cochran allocation gains V_srs >= V_prop >= V_neyman
  const cpEqual = clusterPlan({ nSrs: 400, rho: 0.05, mbar: 21, cv: 0 });
  const cpUnequal = clusterPlan({ nSrs: 400, rho: 0.05, mbar: 21, cv: 0.5 });
  assertClose(cpEqual.deff, 2.0, 1e-12, 'clusterPlan.equal.deff');
  assert.equal(cpEqual.elements, 800);
  assert.equal(cpEqual.clusters, 39);
  assertClose(cpUnequal.deff, 2.2625, 1e-12, 'clusterPlan.unequal.deff');
  assert.ok(cpUnequal.elements > cpEqual.elements);

  const strata = [
    { id: 's1', name: '核心城区', size: 5000, sd: 12, cost: 10, mean: 78 },
    { id: 's2', name: '近郊街道', size: 3000, sd: 24, cost: 16, mean: 62 },
    { id: 's3', name: '远郊乡镇', size: 2000, sd: 30, cost: 25, mean: 48 },
  ];
  const gains = allocationGains(strata, 400);
  assert.ok(gains.Vsrs > gains.Vprop && gains.Vprop > gains.Vneyman);

  const neymanPlan = stratifiedSampleSize(strata, 'neyman', { kind: 'margin', margin: 2.0, confidence: 0.95 });
  assert.equal(neymanPlan.rows.reduce((s, r) => s + r.allocation, 0), neymanPlan.n);
  assert.ok(neymanPlan.achievedMargin !== null && neymanPlan.achievedMargin <= 2.0001);

  const allocOpt = allocate(strata, 300, 'optimal', 20);
  assert.equal(allocOpt.total, 300);

  // Exercise remaining planning & estimator routines and verify hygiene across all warnings/labels
  assert.throws(() => cumRootF([5, 5, 5, 5, 5, 5, 5, 5], 2), /没有变异/u);
  const crf = cumRootF(Array.from({ length: 80 }, (_, i) => (i + 1) ** 1.5), 3);
  assert.equal(crf.strata.length, 3);

  const tsPlan = twoStagePlan({
    components: { S: 15, rho: 0.08 },
    M: 40,
    N: 200,
    c1: 120,
    c2: 12,
    constraint: { kind: 'precision', target: { kind: 'margin', margin: 2.5, confidence: 0.95 } },
  });
  assert.ok(tsPlan.deff >= 1 && tsPlan.n >= 2 && tsPlan.m >= 2);

  const tpPlan = twoPhasePlan({ rho: 0.85, c: 50, c1: 2, Sy: 20, budget: 5000 });
  assert.equal(tpPlan.useful, true);
  assert.ok(tpPlan.gain > 1);

  const nrPlan = nonresponsePlan({
    S2: 100,
    S2nr: 120,
    W2: 0.3,
    c0: 2,
    c1: 10,
    c2: 45,
    target: { kind: 'variance', V: 1.5 },
    N: 5000,
  });
  assert.ok(nrPlan.k >= 1 && nrPlan.followUp >= 1);

  const rrp = rrPlan({ model: 'warner', p: 0.75 }, { pi: 0.2, margin: 0.05, confidence: 0.95 });
  assert.ok(rrp.inflation > 1);

  const tgp = twoGroupPlan({ kind: 'proportion', p1: 0.4, p2: 0.55, alpha: 0.05, power: 0.8, ratio: 1 });
  assert.equal(tgp.n1, tgp.n2);
  assert.equal(systematicPlan(1000, 50).interval, 20);

  // Design-based estimators (sampling-estimators.ts)
  const srsM = srsMean([12, 15, 18, 14, 16, 20, 13, 17], { N: 400, confidence: 0.95 });
  const srsP = srsProportion({ a: 2, n: 60, N: 1200, confidence: 0.95 });
  assert.ok(srsP.warnings.some(w => w.includes('Wilson')));

  const stM = stratifiedMean(
    [
      { name: '城区', N: 600, n: 60, mean: 82, sd: 6 },
      { name: '郊区', N: 400, n: 40, mean: 54, sd: 7 },
    ],
    { confidence: 0.95 },
  );
  assert.ok(stM.deff !== null && stM.deff < 0.5, 'well-separated strata must achieve Deff < 1 vs SRS');

  const stP = stratifiedProportion(
    [
      { name: '城区', N: 600, n: 60, p: 0.75 },
      { name: '郊区', N: 400, n: 40, p: 0.35 },
    ],
    { confidence: 0.95 },
  );
  const postSt = postStratified(
    [
      { name: '男', N: 500, n: 25, mean: 70, sd: 10 },
      { name: '女', N: 500, n: 25, mean: 76, sd: 9 },
    ],
    { confidence: 0.95 },
  );
  const aux = auxiliaryEstimators(
    [
      { x: 10, y: 21 },
      { x: 12, y: 25 },
      { x: 15, y: 31 },
      { x: 18, y: 35 },
      { x: 20, y: 41 },
    ],
    { N: 200, Xbar: 16, confidence: 0.95 },
  );
  assert.ok(aux.efficiency.regression > 1);

  const clus = clusterSample(
    [
      { cluster: 'c1', y: 10 },
      { cluster: 'c1', y: 11 },
      { cluster: 'c1', y: 10 },
      { cluster: 'c2', y: 30 },
      { cluster: 'c2', y: 31 },
      { cluster: 'c2', y: 29 },
      { cluster: 'c3', y: 50 },
      { cluster: 'c3', y: 49 },
      { cluster: 'c3', y: 51 },
    ],
    { N: 30, Mbar: 3, confidence: 0.95 },
  );
  assert.ok(clus.icc !== null && clus.icc > 0.8 && clus.deff !== null && clus.deff > 1.5);

  const tsEst = twoStage(
    [
      { psu: 'p1', y: 10 },
      { psu: 'p1', y: 12 },
      { psu: 'p2', y: 20 },
      { psu: 'p2', y: 22 },
      { psu: 'p3', y: 16 },
      { psu: 'p3', y: 18 },
    ],
    { N: 30, M: 20, confidence: 0.95 },
  );
  const sysEst = systematicEstimate([10, 12, 15, 18, 20, 23], { N: 120, confidence: 0.95 });
  const hhEst = hansenHurwitz(
    [
      { y: 120, p: 0.2 },
      { y: 190, p: 0.3 },
      { y: 62, p: 0.1 },
    ],
    { N: 30, confidence: 0.95 },
  );
  const htEst = horvitzThompson(
    [
      { y: 120, pi: 0.4 },
      { y: 190, pi: 0.6 },
      { y: 62, pi: 0.2 },
    ],
    { N: 30, confidence: 0.95 },
  );
  const rrEst = randomizedResponse({ model: 'warner', p: 0.8 }, { n: 100, yes: 32, confidence: 0.95 });

  const allEstimatorWarningsAndLabels = [
    ...srsRes.warnings,
    ...srsRes.steps.map(s => s.label),
    ...neymanPlan.warnings,
    ...neymanPlan.steps.map(s => s.label),
    ...allocOpt.warnings,
    ...tsPlan.warnings,
    ...nrPlan.warnings,
    ...tgp.warnings,
    ...srsM.warnings,
    ...srsP.warnings,
    ...stM.warnings,
    ...stP.warnings,
    ...postSt.warnings,
    ...aux.warnings,
    ...clus.warnings,
    ...tsEst.warnings,
    ...sysEst.warnings,
    ...hhEst.warnings,
    ...htEst.warnings,
    ...rrEst.warnings,
  ];
  for (const str of allEstimatorWarningsAndLabels) {
    assertStatisticalProseHygiene(str, 'sampling-warnings-and-labels');
  }
});

test('Kano 5x5 matrix, anchor parser, Better-Worse bounds, structural-skip separation, and snapshot hygiene remain stable', async () => {
  // Verify exact 5x5 KANO_MATRIX invariants
  assert.equal(KANO_MATRIX.length, 5);
  assert.equal(classifyKanoPair(1, 1), 'Q');
  assert.equal(classifyKanoPair(5, 5), 'Q');
  assert.equal(classifyKanoPair(1, 5), 'O');
  assert.equal(classifyKanoPair(2, 5), 'M');
  assert.equal(classifyKanoPair(3, 5), 'M');
  assert.equal(classifyKanoPair(4, 5), 'M');
  assert.equal(classifyKanoPair(1, 2), 'A');
  assert.equal(classifyKanoPair(1, 3), 'A');
  assert.equal(classifyKanoPair(1, 4), 'A');
  for (const f of [2, 3, 4]) {
    for (const d of [2, 3, 4]) {
      assert.equal(classifyKanoPair(f, d), 'I');
    }
  }
  assert.equal(classifyKanoPair(5, 1), 'R');
  assert.equal(classifyKanoPair(0, 3), null);
  assert.equal(classifyKanoPair(2, 6), null);
  assert.equal(classifyKanoPair(1.5, 3), null);
  assert.equal(classifyKanoPair(NaN, 2), null);

  // Verify NFKC & Chinese anchor parsing stability
  assert.equal(parseKanoLevel('１'), 1);
  assert.equal(parseKanoLevel('1. 我很喜欢'), 1);
  assert.equal(parseKanoLevel('2、理应如此'), 2);
  assert.equal(parseKanoLevel('3：无所谓'), 3);
  assert.equal(parseKanoLevel('4) 可以忍受'), 4);
  assert.equal(parseKanoLevel('5. 很不满意'), 5);
  assert.equal(parseKanoLevel('未知回答'), null);

  for (const label of Object.values(KANO_CATEGORY_LABELS)) {
    assertStatisticalProseHygiene(label, 'KANO_CATEGORY_LABELS');
  }

  const kanoTable = parseSurveyCsv(
    [
      'f_order,d_order,f_voice,d_voice',
      '2,5,1,3', // M, A
      '2,5,1,2', // M, A
      '3,5,1,4', // M, A
      '1,5,1,5', // O, O
      '2,3,3,3', // I, I
      '1,1,2,4', // Q, I (triggers >5% Q warning on f_order: 1/8 = 12.5%)
      '2,5,1,3', // M, A
      '4,5,1,2', // M, A
      '-98,-98,-98,-98', // structural skip
      '-99,3,1,3', // missing on pair 1 only
      '乱码,5,1,3', // invalid on pair 1 only
    ].join('\n'),
  );

  const analysis = analyzeKano(
    kanoTable,
    [
      { name: '线上下单预约', functionalCol: 0, dysfunctionalCol: 1 },
      { name: '方言语音播报', functionalCol: 2, dysfunctionalCol: 3 },
    ],
    { missingCodes: ['-99'], structuralSkipCodes: ['-98'], minCases: 5 },
  );
  assert.equal('refused' in analysis, false);
  assert.equal(analysis.totalRows, 11);
  assert.equal(analysis.structuralSkipRows, 1);
  assert.equal(analysis.eligibleRows, 10);
  assert.equal(analysis.anyMissingRows, 1);
  assert.equal(analysis.anyInvalidRows, 1);
  assert.equal(analysis.n, 8);
  assert.equal(analysis.maxValidN, 10);

  const [fOrder, fVoice] = analysis.features;
  // fOrder: M=5, O=1, I=1, Q=1 => A+O+M+I = 7; Better = (0+1)/7 = 1/7; Worse = -(1+5)/7 = -6/7
  assert.equal(fOrder.dominantCategory, 'M');
  assert.equal(fOrder.effectiveDenominator, 7);
  assertClose(fOrder.better, 1 / 7, 1e-12, 'kano.fOrder.better');
  assertClose(fOrder.worse, -6 / 7, 1e-12, 'kano.fOrder.worse');
  assert.ok(fOrder.better >= 0 && fOrder.better <= 1);
  assert.ok(fOrder.worse >= -1 && fOrder.worse <= 0);
  assert.equal(fVoice.dominantCategory, 'A');

  const built = await buildKanoSnapshot(analysis, {
    id: 'kano-snap-1',
    sourceName: '社区助餐调查库',
    sourceHash: 'a'.repeat(64),
    classification: 'user_provided',
  });
  await verifyResearchQuality({ version: 1, results: [built.result], findings: [] });

  for (const w of analysis.warnings) assertStatisticalProseHygiene(w, 'kano.warning');
  for (const item of built.insert.items) {
    if (item.kind === 'paragraph') assertStatisticalProseHygiene(item.text, 'kano.insert.paragraph');
    if (item.kind === 'table') assertStatisticalProseHygiene(item.caption, 'kano.insert.caption');
  }

  // Verify clean refusal messages on invalid column or insufficient cases
  const refused = analyzeKano(kanoTable, [{ name: '同列错误', functionalCol: 0, dysfunctionalCol: 0 }]);
  assert.equal(refused.refused, 'duplicate-column');
  assertStatisticalProseHygiene(refused.detail, 'kano.refusal');
});

test('multi-response distinguishes respondent penetration (cases) from selection share (responses), deduplicates cell tokens, and enforces maxChoices', async () => {
  assert.deepEqual(splitMultiTokens(' 1 ； 2 ; 3 ; '), ['1', '2', '3']);

  const mrTable = parseSurveyCsv(
    [
      '常用功能',
      '1;2', // 2 choices
      '1；3', // 2 choices (Chinese semicolon)
      '1;1;2', // duplicate '1' in same cell -> deduplicated to ['1','2']
      '2;3;4', // 3 choices (exceeds maxChoices=2)
      '1', // 1 choice
      '-98', // structural skip
      '-99', // item missing
      '   ', // blank -> item missing
      '999', // unknown option code -> invalid
    ].join('\n'),
  );

  const choices = [
    { code: '1', label: '堂食热餐供应' },
    { code: '2', label: '送餐上门服务' },
    { code: '3', label: '低盐低糖营养餐' },
    { code: '4', label: '亲属代付结算' },
  ];

  // Policy 1: 'flag' keeps the 3-choice respondent in n (=5), totalSelections = 2 + 2 + 2 + 3 + 1 = 10
  const flagged = analyzeMultiResponse(mrTable, 0, {
    choices,
    missingCodes: ['-99'],
    structuralSkipCodes: ['-98'],
    maxChoices: 2,
    overLimitPolicy: 'flag',
  });
  assert.equal('refused' in flagged, false);
  assert.equal(flagged.totalRows, 9);
  assert.equal(flagged.structuralSkipRows, 1);
  assert.equal(flagged.eligibleRows, 8);
  assert.equal(flagged.missingRows, 2);
  assert.equal(flagged.invalidRows, 1);
  assert.equal(flagged.duplicateTokenRows, 1);
  assert.equal(flagged.overLimitRows, 1);
  assert.equal(flagged.withinMaxChoices, false);
  assert.equal(flagged.n, 5);
  assert.equal(flagged.totalSelections, 10);
  assertClose(flagged.meanSelections, 2.0, 1e-12, 'multiResponse.meanSelections');

  // Denominator honesty: sum of respondentPct = meanSelections * 100 = 200% (> 100%), while sum of responsePct = exact 100%
  const sumRespondentPct = flagged.options.reduce((s, o) => s + o.respondentPct, 0);
  const sumResponsePct = flagged.options.reduce((s, o) => s + o.responsePct, 0);
  assertClose(sumRespondentPct, 200, 1e-9, 'sum(respondentPct) == meanSelections * 100');
  assertClose(sumResponsePct, 100, 1e-9, 'sum(responsePct) == 100%');

  const opt1 = flagged.options.find(o => o.code === '1');
  assert.ok(opt1);
  assert.equal(opt1.count, 4); // deduplicated row counted once, not twice
  assertClose(opt1.respondentPct, 80, 1e-9, 'opt1.respondentPct (4/5)');
  assertClose(opt1.responsePct, 40, 1e-9, 'opt1.responsePct (4/10)');

  // Policy 2: 'exclude' removes the over-limit respondent => n = 4, totalSelections = 7
  const excluded = analyzeMultiResponse(mrTable, 0, {
    choices,
    missingCodes: ['-99'],
    structuralSkipCodes: ['-98'],
    maxChoices: 2,
    overLimitPolicy: 'exclude',
  });
  assert.equal('refused' in excluded, false);
  assert.equal(excluded.n, 4);
  assert.equal(excluded.totalSelections, 7);

  // Policy 3: 'refuse' returns clean refusal object when a respondent exceeds maxChoices
  const refused = analyzeMultiResponse(mrTable, 0, {
    choices,
    missingCodes: ['-99'],
    structuralSkipCodes: ['-98'],
    maxChoices: 2,
    overLimitPolicy: 'refuse',
  });
  assert.equal(refused.refused, 'exceeds-max-choices');
  assertStatisticalProseHygiene(refused.detail, 'multiResponse.refusal');

  const built = await buildMultiResponseSnapshot(flagged, {
    id: 'mr-snap-1',
    sourceName: '社区助餐调查库',
    sourceHash: 'b'.repeat(64),
    classification: 'user_provided',
  });
  await verifyResearchQuality({ version: 1, results: [built.result], findings: [] });

  for (const w of flagged.warnings) assertStatisticalProseHygiene(w, 'multiResponse.warning');
  for (const item of built.insert.items) {
    if (item.kind === 'paragraph') assertStatisticalProseHygiene(item.text, 'multiResponse.paragraph');
    if (item.kind === 'table' || item.kind === 'figure') {
      assertStatisticalProseHygiene(item.caption, 'multiResponse.caption');
    }
  }
});
