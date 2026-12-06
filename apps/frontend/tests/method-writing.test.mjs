import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seededRandom } from '../lib/sampling-core.ts';
import { samplingAdequacy } from '../lib/psychometrics.ts';
import { exploratoryFactors } from '../lib/factor-analysis.ts';
import { linearRegression } from '../lib/regression.ts';
import { logisticRegression } from '../lib/logistic.ts';
import { ahp } from '../lib/ahp.ts';
import { ipa } from '../lib/ipa.ts';
import { kmeans, silhouette, standardize } from '../lib/kmeans.ts';
import { ahpWriting, clusterWriting, ipaWriting, logisticWriting, profileWriting, regressionWriting, validityWriting } from '../lib/method-writing.ts';
import { lead } from '../lib/report-templates.ts';
import { advancedInsert, runAdvanced } from '../lib/advanced-analysis.ts';
import { splitInlineMath } from '../lib/inline-math.ts';
import { texProblem } from '../lib/omml.ts';

// Seeded teaching-simulation data for every method; no respondents.
const random = seededRandom('method-writing');
const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
const pattern = [[0.8, 0], [0.75, 0.1], [0.7, 0], [0, 0.8], [0.1, 0.7], [0, 0.65], [0.6, 0.6]];
const items = ['课程内容实用', '讲解清楚', '作业适量', '场地方便', '时间灵活', '报名简单', '总体推荐'];
const rows = Array.from({ length: 300 }, () => { const f = [normal(), normal()]; return pattern.map(([a, b]) => a * f[0] + b * f[1] + Math.sqrt(Math.max(0.05, 1 - a * a - b * b)) * normal()); });
const columns = pattern.map((_, j) => rows.map(r => r[j]));
const x1 = columns[0], x2 = columns[3], x3 = columns[0].map(() => (random() < 0.4 ? 1 : 0));
const y = x1.map((v, i) => 2 + 0.6 * v - 0.2 * x2[i] + 0.5 * x3[i] + normal());
const choice = x1.map((v, i) => (random() < 1 / (1 + Math.exp(-(0.8 * v + 0.6 * x3[i] - 0.3))) ? 1 : 0));

const writings = {
  validity: validityWriting(samplingAdequacy(columns), exploratoryFactors(columns), items, { table: 't1' }),
  regression: regressionWriting(linearRegression(y, [{ name: '课程评价', values: x1 }, { name: '场地评价', values: x2 }, { name: '是否会员', values: x3 }]), '满意度', { table: 't2' }),
  logistic: logisticWriting(logisticRegression(choice, [{ name: '课程评价', values: x1 }, { name: '是否会员', values: x3 }]), '是否续报', '续报'),
  ahp: ahpWriting(ahp([[1, 3, 5], [1 / 3, 1, 3], [1 / 5, 1 / 3, 1]]), ['安全', '便利', '价格']),
  ipa: ipaWriting(ipa([{ name: '开放时间', importance: [5, 5, 4], performance: [2, 3, 2] }, { name: '设施维护', importance: [4, 5, 5], performance: [4, 5, 4] }, { name: '停车', importance: [2, 3, 2], performance: [2, 2, 3] }, { name: '装饰', importance: [2, 2, 1], performance: [4, 5, 5] }])),
  cluster: (() => { const z = standardize(columns.slice(0, 3).map((_, d) => columns[d]).length ? rows.map(r => r.slice(0, 3)) : []); const fit = kmeans(z, 2, { seed: 'w' }); return clusterWriting(fit, silhouette(z, fit.assignments).mean, items.slice(0, 3)); })(),
};

test('every formula, inline or displayed, typesets; every table is rectangular; captions are noun phrases', () => {
  for (const [name, w] of Object.entries(writings)) {
    w.formulas.forEach(tex => assert.equal(texProblem(tex), null, `${name}: ${tex}`));
    for (const text of [w.text, w.where, w.reading, w.table.note]) {
      assert.equal((text.replace(/\\\$/g, '').match(/\$/g) ?? []).length % 2, 0, `${name}: balanced $ in ${text.slice(0, 30)}`);
      splitInlineMath(text).filter(part => part.math).forEach(part => assert.equal(texProblem(part.text), null, `${name}: $${part.text}$`));
    }
    assert.ok(w.table.rows.every(row => row.length === w.table.headers.length), `${name}: rectangular`);
    assert.ok(w.table.caption.length <= 30 && !/[。；，：]/u.test(w.table.caption), `${name}: caption “${w.table.caption}” is a noun phrase`);
    assert.ok(w.table.note.startsWith('注：'), `${name}: the note says how to read the table`);
    assert.ok(!/导致|造成|使得|决定了|引起/u.test(w.reading), `${name}: association, never cause`);
  }
});

test('the readings carry the computed numbers and say what holds', () => {
  const v = writings.validity;
  assert.match(v.reading, /^由\[\[表:t1\]\]可知，KMO 值为 \$0\.\d{3}\$（(极好|良好|中等|一般)），Bartlett 球形检验 \$\\chi\^2\(21\)=\d+\.\d{2}\$，\$p<0\.001\$，拒绝相关矩阵为单位矩阵的原假设/);
  assert.match(v.reading, /按特征值大于 1 提取 2 个公因子，旋转后累计解释 \d+\.\d% 的方差；因子 1 主要由/);
  assert.match(v.reading, /“总体推荐”在两个及以上因子上的载荷超过 0\.40，存在交叉载荷/);
  assert.deepEqual(v.table.headers, ['题项', '因子 1', '因子 2', '共同度']);
  assert.equal(v.table.rows.length, items.length + 2);
  const r = writings.regression;
  assert.match(r.reading, /模型整体显著，\$F\(3,296\)=\d+\.\d{2}\$，\$p<0\.001\$/);
  assert.match(r.reading, /“?课程评价与满意度正相关/);
  assert.match(r.reading, /上述关联不能直接解释为因果关系。$/);
  assert.equal(r.table.rows[0][0], '（截距）');
  const l = writings.logistic;
  assert.match(l.reading, /续报的发生比变为原来的 \$\d\.\d{3}\$ 倍/);
  assert.match(l.reading, /平均而言概率提高 \d+\.\d 个百分点/);
  assert.match(writings.ahp.reading, /\$CR=0\.\d{3}\$，小于 0\.1，判断具有满意的一致性。各准则按权重从高到低依次为“安全”/);
  assert.match(writings.ipa.reading, /落在“重点改进”象限的有“开放时间”/);
  assert.match(writings.cluster.reading, /^将受访者分为 2 类，平均轮廓系数为 \$0\.\d{3}\$/);
});

test('a failed condition is said plainly, never smoothed over', () => {
  const inconsistent = ahpWriting(ahp([[1, 9, 1 / 9], [1 / 9, 1, 9], [9, 1 / 9, 1]]), ['甲', '乙', '丙']);
  assert.match(inconsistent.reading, /不小于 0\.1，判断不一致，应请专家调整后重新计算，以下权重暂不宜采用/);
  // Items without shared variance: KMO near one half and Bartlett not significant.
  const unfitAdequacy = { ...samplingAdequacy(columns), kmo: 0.52, bartlett: { chi2: 4.1, df: 21, p: 0.99 } };
  const unfit = validityWriting(unfitAdequacy, exploratoryFactors(columns), items);
  assert.match(unfit.reading, /KMO 值为 \$0\.520\$（较差）.*题项不满足因子分析的前提，以下因子结构仅供参考/);
  // Pure noise does not even yield a factor structure: the extraction refuses instead of returning one.
  const noise = Array.from({ length: 4 }, () => Array.from({ length: 200 }, () => normal()));
  assert.ok('refused' in exploratoryFactors(noise, 1));
});

const assertWritingHygiene = (w, label) => {
  w.formulas.forEach(tex => assert.equal(texProblem(tex), null, `${label}: ${tex}`));
  for (const text of [w.text, w.where, w.reading, w.table.note]) {
    assert.equal((text.replace(/\\\$/g, '').match(/\$/g) ?? []).length % 2, 0, `${label}: balanced $`);
    splitInlineMath(text).filter(part => part.math).forEach(part => assert.equal(texProblem(part.text), null, `${label}: $${part.text}$`));
    assert.doesNotMatch(text, /[【】「」『』]/u, `${label}: no forbidden brackets`);
    assert.doesNotMatch(text, /\bQ\/A\b/u, `${label}: no Q/A token`);
  }
  assert.doesNotMatch(w.reading, /导致|造成|使得|决定了|引起/u, `${label}: association, never cause`);
};

test('lead() and advancedInsert() rotate across five academic rhetorical lead-ins while preserving default', async () => {
  assert.equal(lead({ table: 't1' }), '由[[表:t1]]可知，');
  assert.equal(lead({ table: 't1', leadVariant: 0 }), '由[[表:t1]]可知，');
  assert.equal(lead({ table: 't1', leadVariant: 1 }), '结合[[表:t1]]的估计结果，');
  assert.equal(lead({ table: 't1', leadVariant: 2 }), '对照[[表:t1]]呈现的检验指标，');
  assert.equal(lead({ table: 't1', leadVariant: 3 }), '观察[[表:t1]]所示分布格局，');
  assert.equal(lead({ table: 't1', leadVariant: 4 }), '依据[[表:t1]]的模型参数，');
  assert.equal(lead({ table: 't1', leadVariant: 5 }), '由[[表:t1]]可知，');
  assert.equal(lead({ figure: 'f1', table: 't1', leadVariant: 2 }), '对照[[图:f1]]和[[表:t1]]呈现的检验指标，');

  const surveyTable = {
    headers: ['课程评价', '场地评价', '满意度'],
    rows: x1.map((_, i) => [x1[i].toFixed(3), x2[i].toFixed(3), y[i].toFixed(3)]),
    skippedBlankLines: 0,
    delimiter: ',',
  };
  const run = runAdvanced({ method: 'regression', outcome: 2, predictors: [0, 1] }, surveyTable, []);
  assert.ok(!('refused' in run));
  const source = { name: '教学模拟', hash: 'a'.repeat(64), simulated: true };
  const defInsert = await advancedInsert(run, source);
  assert.match(defInsert.items.at(-1).text, /^由\[\[表:@\d+\]\]和\[\[图:@\d+\]\]可知，/);
  const rotInsert = await advancedInsert(run, source, [], { leadVariant: 3 });
  assert.match(rotInsert.items.at(-1).text, /^观察\[\[表:@\d+\]\]和\[\[图:@\d+\]\]所示分布格局，/);
});

test('clusterWriting synthesizes academic cluster labels and applies dimension-aware silhouette calibration', () => {
  const vars4 = ['教学质量', '价格感知', '场地便利', '社群活跃'];
  const synthetic = {
    k: 4,
    n: 200,
    assignments: [],
    sizes: [60, 50, 50, 40],
    centers: [
      [0.62, 1.18, -0.51, -1.04], // highest=价格感知, lowest=社群活跃
      [0.95, 0.48, 0.12, 0.05],   // high only -> 教学质量突出型
      [-0.10, -0.82, -0.50, 0.10], // low only -> 价格感知薄弱型
      [0.12, -0.15, 0.22, -0.18], // balanced -> 均衡中间型
    ],
    inertia: 120,
    iterations: 10,
  };
  const healthy4d = clusterWriting(synthetic, 0.312, vars4, { table: 'c1', leadVariant: 3 });
  assertWritingHygiene(healthy4d, 'cluster-4d-healthy');
  assert.doesNotMatch(healthy4d.reading, /各类的命名应结合变量含义与调查背景确定/);
  assert.match(healthy4d.reading, /^观察\[\[表:c1\]\]所示分布格局，将受访者分为 4 类，平均轮廓系数为 \$0\.312\$，各类别在多维评价空间中具有较好的分离度与组内凝聚力。/);
  assert.ok(healthy4d.reading.includes('（可概括为“价格感知偏高、社群活跃偏低型”）'));
  assert.ok(healthy4d.reading.includes('（可概括为“教学质量突出型”）'));
  assert.ok(healthy4d.reading.includes('（可概括为“价格感知薄弱型”）'));
  assert.ok(healthy4d.reading.includes('（可概括为“均衡中间型”）'));

  const moderate4d = clusterWriting(synthetic, 0.225, vars4);
  assertWritingHygiene(moderate4d, 'cluster-4d-moderate');
  assert.match(moderate4d.reading, /多维评价空间中类别分离度适中/);

  const weak4d = clusterWriting(synthetic, 0.158, vars4);
  assertWritingHygiene(weak4d, 'cluster-4d-weak');
  assert.match(weak4d.reading, /多维空间中聚类结构偏弱/);

  const vars3 = vars4.slice(0, 3);
  const synthetic3 = { ...synthetic, centers: synthetic.centers.map(c => c.slice(0, 3)) };
  assert.match(clusterWriting(synthetic3, 0.54, vars3).reading, /聚类结构合理/);
  assert.match(clusterWriting(synthetic3, 0.31, vars3).reading, /类别分离度基本清晰/);
  assert.match(clusterWriting(synthetic3, 0.18, vars3).reading, /聚类结构偏弱/);
});

test('logisticWriting distinguishes binary predictors, sorts by |AME|, reports non-significant terms, and avoids outcome=event tautology', () => {
  const fit = {
    n: 300,
    predictors: 4,
    events: 142,
    logLikelihood: -165.4,
    nullLogLikelihood: -207.1,
    lr: { chi2: 83.4, df: 4, p: 0.00001 },
    mcFaddenR2: 0.201,
    iterations: 6,
    coefficients: [
      { name: '（截距）', estimate: -0.4, se: 0.2, z: -2.0, p: 0.045, ci: [-0.8, 0.0], oddsRatio: 0.67, oddsRatioCi: [0.45, 1.0], ame: null },
      { name: '服务体验评分', estimate: 0.35, se: 0.11, z: 3.18, p: 0.0015, ci: [0.13, 0.57], oddsRatio: 1.419, oddsRatioCi: [1.14, 1.768], ame: { value: 0.068, se: 0.021 } },
      { name: '是否会员', estimate: 1.05, se: 0.24, z: 4.38, p: 0.00001, ci: [0.58, 1.52], oddsRatio: 2.858, oddsRatioCi: [1.786, 4.572], ame: { value: 0.204, se: 0.041 } },
      { name: '既往体验', estimate: -0.62, se: 0.22, z: -2.82, p: 0.0048, ci: [-1.05, -0.19], oddsRatio: 0.538, oddsRatioCi: [0.35, 0.827], ame: { value: -0.121, se: 0.039 } },
      { name: '通勤距离', estimate: 0.04, se: 0.09, z: 0.44, p: 0.658, ci: [-0.14, 0.22], oddsRatio: 1.041, oddsRatioCi: [0.87, 1.246], ame: { value: 0.008, se: 0.018 } },
    ],
  };
  const sameName = logisticWriting(fit, '续报', '续报', { table: 'l1', leadVariant: 1 });
  assertWritingHygiene(sameName, 'logistic-same-name');
  assert.match(sameName.text, /针对二分类因变量续报，构建二元 Logistic 回归模型并以极大似然法估计各因素与目标事件发生概率的关联/);
  assert.match(sameName.reading, /^结合\[\[表:l1\]\]的估计结果，/);
  assert.match(sameName.reading, /相较于对照情形，是否会员对应的续报发生比变为原来的 \$2\.858\$ 倍（\$OR\$ 95% 置信区间 \$\[1\.786,4\.572\]\$，\$p<0\.001\$），平均而言概率提高 20\.4 个百分点/);
  assert.match(sameName.reading, /相较于对照情形，既往体验对应的续报发生比变为原来的 \$0\.538\$ 倍.*平均而言概率降低 12\.1 个百分点/);
  assert.match(sameName.reading, /服务体验评分每增加一个单位，续报的发生比变为原来的 \$1\.419\$ 倍.*平均而言概率提高 6\.8 个百分点/);
  assert.match(sameName.reading, /“通勤距离”的系数未达到 0\.05 的显著性水平。/);
  // Sorted descending by |AME|: 是否会员 (0.204) -> 既往体验 (0.121) -> 服务体验评分 (0.068)
  const posMember = sameName.reading.indexOf('是否会员');
  const posExp = sameName.reading.indexOf('既往体验');
  const posScore = sameName.reading.indexOf('服务体验评分');
  assert.ok(posMember > 0 && posMember < posExp && posExp < posScore, 'significant predictors sorted by |AME| descending');

  // Verify runAdvanced strips leading 是否 for event when column header is 是否续报
  const logitTable = {
    headers: ['是否续报', '课程评价', '是否会员'],
    rows: choice.map((c, i) => [String(c), x1[i].toFixed(3), String(x3[i])]),
    skippedBlankLines: 0,
    delimiter: ',',
  };
  const logitRun = runAdvanced({ method: 'logistic', outcome: 0, predictors: [1, 2] }, logitTable, []);
  assert.ok(!('refused' in logitRun));
  assert.equal(logitRun.writing.table.caption, '续报影响因素的 Logistic 回归估计结果');
  assert.match(logitRun.writing.text, /针对二分类因变量是否续报.*与续报发生概率的关联/);
  assertWritingHygiene(logitRun.writing, 'logistic-runAdvanced');
});

test('regressionWriting sorts significant predictors by |beta| descending and notes primary driver', () => {
  const fit = {
    n: 260,
    predictors: 3,
    r2: 0.42,
    adjustedR2: 0.413,
    f: { value: 61.8, df: [3, 256], p: 0.00001 },
    residualSe: 0.72,
    breuschPagan: { lm: 2.4, df: 3, p: 0.49 },
    coefficients: [
      { name: '（截距）', estimate: 1.5, se: 0.12, t: 12.5, p: 0.00001, ci: [1.26, 1.74], standardized: null, vif: null },
      { name: '场地便利', estimate: 0.18, se: 0.06, t: 3.0, p: 0.003, ci: [0.06, 0.30], standardized: 0.175, vif: 1.15 },
      { name: '课程质量', estimate: 0.62, se: 0.05, t: 12.4, p: 0.00001, ci: [0.52, 0.72], standardized: 0.562, vif: 1.22 },
      { name: '价格敏感', estimate: -0.34, se: 0.07, t: -4.86, p: 0.00001, ci: [-0.48, -0.20], standardized: -0.288, vif: 1.09 },
    ],
  };
  const w = regressionWriting(fit, '总体满意度', { table: 'r1', leadVariant: 4 });
  assertWritingHygiene(w, 'regression-sorted');
  assert.match(w.reading, /^依据\[\[表:r1\]\]的模型参数，/);
  const posCourse = w.reading.indexOf('课程质量与总体满意度正相关');
  const posPrice = w.reading.indexOf('价格敏感与总体满意度负相关');
  const posVenue = w.reading.indexOf('场地便利与总体满意度正相关');
  assert.ok(posCourse > 0 && posCourse < posPrice && posPrice < posVenue, 'sorted by |beta| descending');
  assert.match(w.reading, /其中“课程质量”的标准化关联最为突出（\$\\lvert\\beta\\rvert=0\.562\$）/);
  assert.match(w.reading, /上述关联不能直接解释为因果关系。$/);
});

test('ipaWriting reports crosshair cutoffs and top priority attribute scores in reading', () => {
  const result = {
    mode: 'stated',
    n: 180,
    lines: { importance: 3.65, performance: 3.42 },
    r2: null,
    points: [
      { name: '排队时长', importance: 4.10, performance: 3.10, quadrant: '重点改进' },
      { name: '预约响应', importance: 4.65, performance: 2.25, quadrant: '重点改进' },
      { name: '服务态度', importance: 4.50, performance: 4.35, quadrant: '继续保持' },
      { name: '装饰风格', importance: 2.15, performance: 4.10, quadrant: '过度投入' },
    ],
  };
  const w = ipaWriting(result, { figure: 'f2', leadVariant: 2 });
  assertWritingHygiene(w, 'ipa-enriched');
  assert.match(w.reading, /^对照\[\[图:f2\]\]呈现的检验指标，以重要性分界为 \$3\.650\$、表现分界为 \$3\.420\$ 划分四象限/);
  assert.match(w.reading, /尤以“预约响应”整改优先级最高（重要性 \$4\.650\$，表现均值 \$2\.250\$）/);
});

test('profileWriting clarifies Kruskal-Wallis rank-location vs descriptive means and sorts by epsilonSquared descending', () => {
  const profile = {
    n: 180,
    total: 185,
    invalid: 0,
    groups: [{ label: '青年', n: 60 }, { label: '中年', n: 60 }, { label: '老年', n: 60 }],
    dimensions: [
      { name: '价格评价', means: [3.2, 3.6, 3.9], h: 12.4, df: 2, p: 0.002, pAdjusted: 0.004, epsilonSquared: 0.069 },
      { name: '数字便利', means: [4.5, 3.5, 2.3], h: 58.2, df: 2, p: 0.00001, pAdjusted: 0.00003, epsilonSquared: 0.325 },
      { name: '环境整洁', means: [3.8, 3.7, 3.9], h: 1.2, df: 2, p: 0.54, pAdjusted: 0.54, epsilonSquared: 0.007 },
    ],
  };
  const w = profileWriting(profile, '年龄段', { table: 'p1' });
  assertWritingHygiene(w, 'profile-sorted');
  assert.match(w.table.note, /Kruskal–Wallis 检验针对各组秩分布位置差异，表中所列各组均值作为描述性参照/);
  assert.match(w.reading, /Kruskal–Wallis 检验反映各组秩分布位置差异（下述各组均值作为描述性参照）/);
  const posDigital = w.reading.indexOf('“数字便利”');
  const posPrice = w.reading.indexOf('“价格评价”');
  assert.ok(posDigital > 0 && posDigital < posPrice, 'differing dimensions sorted by epsilonSquared descending');
  assert.match(w.reading, /“环境整洁”在各组之间没有显著差异。/);
});
