import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planSVG, svgSize } from '../lib/report-figures.ts';
import { canChart, clusterProfilePlot, figureMetrics, forestPlot, ipaPlot, methodFigure, niceBounds, niceLogBounds, screePlot } from '../lib/method-figures.ts';

const accent = '#2F6B4F';

test('every method figure renders as report SVG: self-contained vector, full width, its labels in place', async () => {
  const figures = {
    forest: [forestPlot([{ name: '课程评价', estimate: 0.372, low: 0.236, high: 0.508 }, { name: '场地评价', estimate: 0.005, low: -0.137, high: 0.147 }], { axis: '回归系数 B（95% 置信区间）', reference: 0 }, accent), ['课程评价', '场地评价', '回归系数']],
    odds: [forestPlot([{ name: '是否会员', estimate: 1.83, low: 1.12, high: 2.98 }, { name: '年级', estimate: 0.91, low: 0.7, high: 1.18 }], { axis: '发生比比率 OR', reference: 1 }, accent), ['是否会员', '年级']],
    scree: [screePlot([2.707, 1.969, 0.629, 0.529], accent), ['特征值 = 1', '2.71', '1.97']],
    ipa: [ipaPlot([{ name: '开放时间', importance: 4.75, performance: 2.25 }, { name: '装饰', importance: 1.75, performance: 4.5 }], { importance: 3.25, performance: 3.375 }, accent), ['重点改进', '继续保持', '低优先', '过度投入', '开放时间', '装饰']],
    profile: [clusterProfilePlot([[0.9, -0.2], [-0.8, 0.9]], [72, 61], ['课程评价', '价格敏感'], accent), ['课程评价', '价格敏感', '第 1 类']],
  };
  for (const [name, [plan, labels]] of Object.entries(figures)) {
    const svg = await planSVG(plan);
    assert.equal(svgSize(svg).width, 960, name);
    assert.ok(!/url\(|<image|<script|href=/.test(svg), `${name}: no references or raster`);
    labels.forEach(label => assert.ok(svg.includes(label), `${name}: “${label}”`));
  }
  const scree = await planSVG(screePlot([2.707, 1.969, 0.629, 0.529], accent));
  assert.ok(!scree.includes('0.63') && !scree.includes('0.53'), 'factors below Kaiser’s line are not labelled');
});

test('axes end on round values', () => {
  assert.deepEqual(niceBounds(-0.162, 0.879), { min: -0.25, max: 1, interval: 0.25 });
  assert.deepEqual(niceBounds(1.91, 4.84), { min: 1, max: 5, interval: 1 });
  assert.deepEqual(niceBounds(0, 0), { min: 0, max: 0, interval: 0.2 });
  assert.deepEqual(niceLogBounds(0.7, 3.29), { min: 0.5, max: 5 });
  assert.deepEqual(niceLogBounds(1.12, 1.8), { min: 1, max: 2 });
  assert.deepEqual(niceLogBounds(0.0004, 12000), { min: 0.0002, max: 20000 }, 'beyond 0.001–5000 the axis still covers the values');
  assert.deepEqual(niceLogBounds(2, 2), { min: 2, max: 5 }, 'never a zero-width axis');
  assert.throws(() => niceLogBounds(0, 1));
});

test('a figure is refused when its numbers are incomplete', () => {
  assert.throws(() => forestPlot([{ name: 'a', estimate: NaN, low: 0, high: 1 }], { axis: 'B', reference: 0 }, accent), /无法作图/);
  assert.throws(() => forestPlot([{ name: 'a', estimate: 1, low: 0, high: 2 }], { axis: 'OR', reference: 1 }, accent), /无法作图/, 'an odds ratio interval cannot reach zero on a log axis');
  assert.throws(() => screePlot([2], accent), /无法作图/);
  assert.throws(() => ipaPlot([{ name: 'a', importance: 1, performance: 1 }], { importance: 1, performance: 1 }, accent), /至少需要两个属性/);
  assert.throws(() => clusterProfilePlot([[1, 2]], [5], ['x', 'y'], accent), /无法作图/);
});

test('figure data round-trips through result metrics; what does not fit is left out', async () => {
  const forest = { kind: 'forest', rows: [{ name: '体验｜清晰', estimate: 0.4, low: 0.1, high: 0.7 }, { name: '价格', estimate: -0.2, low: -0.5, high: 0.1 }] };
  const metrics = figureMetrics(forest);
  assert.equal(metrics.length, 6);
  const plan = methodFigure({ method: 'regression', headers: ['变量', 'B'], metrics }, '#2F6B4F');
  assert.equal(await planSVG(plan), await planSVG(forestPlot(forest.rows, { axis: '回归系数 B（95% 置信区间）', reference: 0 }, '#2F6B4F')), 'a separator inside a name survives');
  const profile = { kind: 'profile', centers: [[1, -1], [-1, 1]], sizes: [30, 20], variables: ['甲｜乙', '丙'] };
  assert.equal(await planSVG(methodFigure({ method: 'cluster', headers: [], metrics: figureMetrics(profile) }, '#2F6B4F')), await planSVG(clusterProfilePlot(profile.centers, profile.sizes, profile.variables, '#2F6B4F')));
  assert.equal(figureMetrics({ kind: 'scree', eigenvalues: Array.from({ length: 160 }, (_, i) => 160 - i) })?.length, 160);
  assert.equal(figureMetrics({ kind: 'scree', eigenvalues: Array.from({ length: 161 }, (_, i) => 161 - i) }), null, 'more than 160 numbers: no figure');
  assert.equal(methodFigure({ method: 'regression', headers: [], metrics: [{ label: 'R²', value: 0.3 }] }, '#2F6B4F'), null, 'a result without figure metrics draws as before');
  assert.equal(methodFigure({ method: 'frequency', headers: [], metrics }, '#2F6B4F'), null);
});

test('an advanced result is a figure only through its own figure; a sampling frame never', () => {
  assert.equal(canChart({ method: 'frequency', metrics: [] }), true);
  assert.equal(canChart({ method: 'sampling-frame', metrics: [] }), false);
  assert.equal(canChart({ method: 'ahp', metrics: [] }), false, 'AHP weights are a table');
  assert.equal(canChart({ method: 'regression', metrics: figureMetrics({ kind: 'scree', eigenvalues: [2, 1] }) }), true);
  assert.equal(canChart({ method: 'cluster', metrics: [] }), false, 'a result whose figure did not fit');
});

test('Phase 4A: sample size n badges, means 95% CI + significance stars, dotPlot 3+ group Holm badges, conformal unit-split panels, Van Westendorp 4-curve, and KM step survival', async () => {
  const { figurePlan, figureSVG } = await import('../lib/report-figures.ts');
  const { conformalCalibrationPlot, correlationPlot, dotPlot, kanoQuadrantPlot, likertPlot, paretoPlot, psmLovePlot } = await import('../lib/method-figures.ts');
  const ink = { schema: 'FigurePalette/v1', primary: '#234E80', secondary: '#C39045', opposite: '#A65A3A', source: 'cover' };

  // 1. Top-right n = ... badges across method plots
  const withNPlans = [
    ['forest', forestPlot([{ name: '因素甲', estimate: 0.4, low: 0.1, high: 0.7 }], { axis: 'B', reference: 0 }, accent, 412)],
    ['scree', screePlot([2.8, 1.5, 0.7, 0.5], accent, 412)],
    ['ipa', ipaPlot([{ name: '服务效率', importance: 4.5, performance: 3.1 }, { name: '环境设施', importance: 3.2, performance: 4.2 }], { importance: 3.85, performance: 3.65 }, ink, '重要性', 412)],
    ['kano', kanoQuadrantPlot([{ name: '预约提醒', better: 0.72, worseAbs: 0.35, dominant: 'A' }, { name: '食安溯源', better: 0.31, worseAbs: 0.78, dominant: 'M' }], ink, 412)],
    ['psm', psmLovePlot([{ name: '年龄', before: 0.42, after: 0.04 }, { name: '月收入', before: 0.31, after: 0.06 }], ink, 412)],
    ['likert', likertPlot(['维度一', '维度二'], [1, 2, 3, 4, 5], [[0.05, 0.1, 0.2, 0.4, 0.25], [0.1, 0.15, 0.25, 0.3, 0.2]], ink, 412)],
    ['corr', correlationPlot(['变量甲', '变量乙', '变量丙'], (a, b) => (a === b ? 1 : 0.45), ink, 412)],
    ['pareto', paretoPlot([{ name: '排队久', count: 120, sharePct: 50, cumPct: 50 }, { name: '价格高', count: 72, sharePct: 30, cumPct: 80 }, { name: '距离远', count: 48, sharePct: 20, cumPct: 100 }], ink, 412)],
  ];
  for (const [name, plan] of withNPlans) {
    const svg = await planSVG(plan);
    assert.ok(svg.includes('n = 412'), `${name} should display top-right sample size n = 412`);
    assert.ok(!/url\(/u.test(svg), `${name} must contain zero url() clip-paths`);
  }

  // 2. means() 95% CI when per-group n exists + significance stars when p < 0.05; fallback to ±1 SD when n_g missing
  const grpResult = {
    id: 'grp-ci', title: '分组均值', sourceName: 'test', sourceUrl: '', sourceHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
    classification: 'simulated', method: 'groups', n: 180, total: 180,
    headers: ['组别', 'n', '均值', '样本标准差'],
    rows: [['甲组', 100, 4.2, 0.8], ['乙组', 80, 3.6, 0.9]],
    metrics: [{ label: 'p 值（Welch t）', value: 0.0004 }],
    warnings: [],
  };
  const meansPlan = figurePlan(grpResult, 2, ink);
  assert.equal(meansPlan.kind, 'means');
  const whiskerData = meansPlan.option.series.at(-1).data;
  const expectedHalf0 = 1.96 * (0.8 / Math.sqrt(100));
  assert.ok(Math.abs((whiskerData[0][2] - 4.2) - expectedHalf0) < 1e-9, 'uses 95% CI (±1.96 * SE) instead of ±1 SD');
  const meansSvg = await planSVG(meansPlan);
  assert.ok(meansSvg.includes('均值 ± 95% CI'), 'labels 95% CI in header');
  assert.ok(meansSvg.includes('***') && meansSvg.includes('p &lt; 0.001'), 'annotates significance stars without p=0.000');
  assert.ok(meansSvg.includes('n = 180'));

  const grpFallback = { ...grpResult, rows: [['甲组', 0, 4.2, 0.8], ['乙组', 0, 3.6, 0.9]], metrics: [] };
  const fbPlan = figurePlan(grpFallback, 2, ink);
  assert.ok(Math.abs((fbPlan.option.series.at(-1).data[0][2] - 4.2) - 0.8) < 1e-9, 'falls back to ±1 SD when n_g missing');
  assert.ok((await planSVG(fbPlan)).includes('均值 ± 1 SD'));

  // 3. dotPlot with 3+ groups keeps Holm significance badges & methodFigure reads p（Holm） column (not ε²)
  const dots3Plan = dotPlot(
    ['效率感知', '安全信任', '费用透明'],
    [{ label: '高频组', n: 90 }, { label: '中频组', n: 80 }, { label: '低频组', n: 70 }],
    [[4.3, 3.9, 3.4], [4.1, 4.0, 3.95], [4.4, 3.7, 3.1]],
    ink,
    [0.0003, 0.42, 0.018],
  );
  const dots3Svg = await planSVG(dots3Plan);
  assert.ok(dots3Svg.includes('p(Holm)'), '3+ group dotPlot renders Holm significance column');
  assert.ok(dots3Svg.includes('***') && dots3Svg.includes('ns') && dots3Svg.includes('*'));

  const profMetrics = figureMetrics({
    kind: 'dots',
    dimensions: ['效率感知', '安全信任'],
    groups: [{ label: '甲组', n: 60 }, { label: '乙组', n: 55 }, { label: '丙组', n: 50 }],
    means: [[4.3, 3.8, 3.3], [4.0, 3.95, 3.9]],
  });
  const profPlan = methodFigure({
    method: 'profile',
    n: 165,
    headers: ['评价维度', '甲组（n = 60）', '乙组（n = 55）', '丙组（n = 50）', 'H', 'p（Holm）', 'ε²'],
    rows: [
      ['效率感知', '4.30', '3.80', '3.30', '16.40', '<0.001', '0.099'],
      ['安全信任', '4.00', '3.95', '3.90', '1.12', '0.571', '0.007'],
    ],
    metrics: profMetrics,
  }, ink);
  const profSvg = await planSVG(profPlan);
  assert.ok(profSvg.includes('***') && profSvg.includes('ns'), 'reads p（Holm） column instead of ε²');

  // 4. conformalCalibrationPlot separates heterogeneous units into distinct grid panels
  const confPlan = conformalCalibrationPlot([
    { label: 'Conformal 半宽 q̂', value: 15.8 },
    { label: '校准集 RMSE', value: 8.4 },
    { label: '实测校准覆盖率', value: 0.95 },
    { label: '带宽 / σ_y 倍率', value: 2.15 },
  ], ink, 300);
  assert.ok(Array.isArray(confPlan.option.grid) && confPlan.option.grid.length === 3, 'separates scale, coverage rate, and ratio into 3 grids');
  assert.equal(confPlan.option.xAxis[1].max, 1.05, 'coverage panel uses dedicated 0..1 scale instead of 0..20');
  const confSvg = await planSVG(confPlan);
  assert.ok(confSvg.includes('95.0%') && confSvg.includes('2.15×') && confSvg.includes('n = 300'));

  // 5. Van Westendorp 4-curve intersection chart + summary-only fallback
  const vwCurveRes = {
    id: 'vw-curve', title: '价格敏感度测试', sourceName: 'test', sourceUrl: '', sourceHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
    classification: 'simulated', method: 'van_westendorp_psm', n: 260, total: 260,
    headers: ['价格（元）', '太便宜（%）', '便宜（%）', '偏贵（%）', '太贵（%）'],
    rows: [
      [10, 92, 96, 4, 1],
      [15, 68, 82, 18, 6],
      [20, 32, 54, 46, 24],
      [25, 10, 22, 78, 56],
      [30, 2, 6, 94, 88],
    ],
    metrics: [], warnings: [],
  };
  const vwPlan = figurePlan(vwCurveRes, 1, ink);
  assert.equal(vwPlan.kind, 'vanWestendorp');
  const vwSvg = await figureSVG(vwCurveRes, 1, ink);
  assert.ok(vwSvg.includes('OPP =') && vwSvg.includes('IDP =') && vwSvg.includes('n = 260'));
  assert.ok(!/url\(/u.test(vwSvg));

  // 6. Kaplan–Meier step survival curve + RMST fallback
  const kmCurveRes = {
    id: 'km-curve', title: '留存生存曲线', sourceName: 'test', sourceUrl: '', sourceHash: 'a'.repeat(64), resultHash: 'b'.repeat(64),
    classification: 'simulated', method: 'survival', n: 240, total: 240,
    headers: ['随访月份', '干预组生存概率', '对照组生存概率'],
    rows: [
      [0, 1.0, 1.0],
      [3, 0.92, 0.84],
      [6, 0.81, 0.65],
      [9, 0.72, 0.48],
      [12, 0.64, 0.36],
    ],
    metrics: [{ label: 'Log-Rank p', value: 0.008 }], warnings: [],
  };
  const kmPlan = figurePlan(kmCurveRes, 1, ink);
  assert.equal(kmPlan.kind, 'survival');
  const kmSvg = await figureSVG(kmCurveRes, 1, ink);
  assert.ok(kmSvg.includes('S(t) = 0.50') && kmSvg.includes('Log-Rank p = 0.008') && kmSvg.includes('n = 240'));
  assert.ok(/<polyline\b/u.test(kmSvg), 'draws step staircase polyline');
  assert.ok(!/url\(/u.test(kmSvg));
});
