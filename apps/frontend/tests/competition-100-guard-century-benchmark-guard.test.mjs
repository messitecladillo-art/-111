import assert from 'node:assert/strict';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { upsertExecutivePolicyBriefAppendix } from '../lib/executive-policy-brief.ts';
import { computeAndBuildGrandFinalsBundle } from '../lib/grand-finals-insert.ts';
import { emptyReference } from '../lib/references.ts';
import {
  ECONOMETRIC_AND_VOLUME_BACKEND_PARITY,
  ECONOMETRIC_AND_VOLUME_IDS,
  GRAND_FINALS_PITFALL_BACKEND_PARITY,
  GRAND_FINALS_PITFALL_IDS,
  NARRATIVE_COHERENCE_BACKEND_PARITY,
  NARRATIVE_COHERENCE_IDS,
  ORDINAL_LPA_IPA_BACKEND_PARITY,
  ORDINAL_LPA_IPA_IDS,
  PSYCHOMETRIC_SPATIAL_BACKEND_PARITY,
  PSYCHOMETRIC_SPATIAL_IDS,
  PSYCHOMETRIC_SPATIAL_SPECS,
  auditPsychometricSpatialAndRoiPitfalls,
  benchmarkReport,
} from '../lib/report-benchmark.ts';

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_BOLD_RE = /\*\*/u;
const BARE_HEX_RE = /#[0-9A-Fa-f]{6}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const PRIVATE_JARGON_RE = /\b(?:ReAct|EpistemicGraph|BYOK|Atypica|Bento|DAG|Q\/A)\b/u;

function assertPureAcademicDiagnostic(text, label) {
  assert.equal(typeof text, 'string', `${label}: expected string`);
  assert.ok(text.length >= 4, `${label}: expected non-trivial diagnostic text`);
  assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${label}: zero forbidden brackets`);
  assert.doesNotMatch(text, RAW_BOLD_RE, `${label}: zero raw markdown ** markers`);
  assert.doesNotMatch(text, BARE_HEX_RE, `${label}: zero bare #RRGGBB hex tokens`);
  assert.doesNotMatch(text, ZERO_P_RE, `${label}: zero p=0.000 artifact`);
  assert.doesNotMatch(text, PRIVATE_JARGON_RE, `${label}: zero private engineering jargon`);
}

function makeDoc(sections, extra = {}) {
  return {
    ...createEditorContent(),
    version: 2,
    report: sections,
    ...extra,
  };
}

function makeSection(id, title, body, blocks = []) {
  return { id, title, body, source: '', ...(blocks.length ? { blocks } : {}) };
}

function getBenchCheck(doc, checkId) {
  const bench = benchmarkReport(doc);
  const found = bench.checks.find((c) => c.id === checkId);
  assert.ok(found, `Expected benchmarkReport check "${checkId}" to exist`);
  return { bench, check: found };
}

// ============================================================================
// Group 1: Registry, 16-Rule Disjointness & Round-Ten 70/70 Bijection (Tests 1-5)
// ============================================================================

test('CI-FE-46 [01] PSYCHOMETRIC_SPATIAL_IDS freezes exact 3 Wave 39 century red-team check IDs', () => {
  assert.deepEqual(PSYCHOMETRIC_SPATIAL_IDS, [
    'semMissingAveOrDiscriminant',
    'spatialClaimWithoutMoran',
    'unrealisticZeroCostRoi',
  ]);
  assert.equal(PSYCHOMETRIC_SPATIAL_SPECS.length, 3);
});

test('CI-FE-46 [02] PSYCHOMETRIC_SPATIAL_BACKEND_PARITY locks 1:1 inverse mapping and 16-rule Waves 35-39 disjointness', () => {
  assert.deepEqual(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY, {
    semMissingAveOrDiscriminant: 'sem_missing_ave_or_fornell_larcker',
    spatialClaimWithoutMoran: 'spatial_spillover_without_moran_test',
    unrealisticZeroCostRoi: 'unrealistic_zero_cost_roi_claim',
  });

  const byId = Object.fromEntries(PSYCHOMETRIC_SPATIAL_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.semMissingAveOrDiscriminant.advisorId, 'modeling');
  assert.equal(byId.semMissingAveOrDiscriminant.dimension, 'analysis');
  assert.equal(byId.spatialClaimWithoutMoran.advisorId, 'modeling');
  assert.equal(byId.spatialClaimWithoutMoran.dimension, 'analysis');
  assert.equal(byId.unrealisticZeroCostRoi.advisorId, 'writing');
  assert.equal(byId.unrealisticZeroCostRoi.dimension, 'actions');

  const all16Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
  ];
  const all16Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
  ];
  assert.equal(new Set(all16Ts).size, 16, 'Expected 16 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all16Py).size, 16, 'Expected 16 mutually disjoint backend red-team codes');
});

test('CI-FE-46 [03] all 3 psychometric/spatial/ROI specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of PSYCHOMETRIC_SPATIAL_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-46 [04] ADVISORS[].checks and benchmarkReport maintain >= 70 strict 1:1 bijection and >= 30 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 70, `Expected >= 70 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 30, `Expected >= 30 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(modelingAdvisor?.checks.includes('semMissingAveOrDiscriminant'));
  assert.ok(modelingAdvisor?.checks.includes('spatialClaimWithoutMoran'));
  assert.ok(writingAdvisor?.checks.includes('unrealisticZeroCostRoi'));
  for (const id of PSYCHOMETRIC_SPATIAL_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-46 [05] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero psychometric/spatial/ROI flags', async () => {
  const exemplarTopics = [
    '城市老年人社区养老助餐可持续运营调查',
    '大学生生成式AI数字学习工具深度采纳调查',
    '非遗古镇沉浸式夜间文旅消费意愿与复游机制调查',
    '新中式茶饮功能性健康饮品溢价意愿与渠道黏性调查',
  ];

  for (const topic of exemplarTopics) {
    const pack = await buildRichDemoPack(topic);
    const bench = benchmarkReport(pack.report);
    assert.equal(bench.score, 100, `Expected exemplar "${topic}" to score 100/100, got ${bench.score}`);
    for (const id of PSYCHOMETRIC_SPATIAL_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditPsychometricSpatialAndRoiPitfalls(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: Rule 1 — semMissingAveOrDiscriminant (Tests 6-15)
// ============================================================================

test('CI-FE-46 [06] semMissingAveOrDiscriminant catches multi-construct SEM omitting AVE/CR convergent validity altogether', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-noave',
      '五、潜变量结构方程模型（SEM）检验',
      '构建四因子潜变量结构方程模型（SEM），整体拟合指标 CFI = 0.942、TLI = 0.931、RMSEA = 0.048，标准化路径系数表明服务感知正向影响复购意向（β = 0.41, p < 0.0001）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'semMissingAveOrDiscriminant');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /AVE/u);
  assertPureAcademicDiagnostic(check.detail, 'sem-missing-ave');
});

test('CI-FE-46 [07] semMissingAveOrDiscriminant catches AVE < 0.50 convergent validity failure forced into SEM', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-lowave',
      '四、验证性因子分析（CFA）',
      '验证性因子分析（CFA）显示价格感知潜变量平均方差萃取出量 AVE = 0.37，组合信度 CR = 0.68，仍直接纳入结构方程路径模型估计。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'semMissingAveOrDiscriminant');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditPsychometricSpatialAndRoiPitfalls(doc).failedBackendRuleIds, [
    'sem_missing_ave_or_fornell_larcker',
  ]);
});

test('CI-FE-46 [08] semMissingAveOrDiscriminant catches Fornell-Larcker failure (√AVE < |r|) without construct merging', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-fl',
      '四、区分效度核验',
      '测量模型各构念 AVE 均高于 0.52，但“规则透明”构念的 AVE 平方根（0.72）小于其与“总体信任”潜变量间相关系数（0.84），违背 Fornell-Larcker 准则，本文继续拟合四因子结构方程。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'semMissingAveOrDiscriminant').check.status, 'fail');
});

test('CI-FE-46 [09] semMissingAveOrDiscriminant catches HTMT >= 0.90 collinear construct failure forced into SEM', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-htmt',
      '四、异质单质比率（HTMT）检验',
      '验证性因子分析显示两核心潜变量间 HTMT 高达 0.94（>= 0.90），区分效度不足，仍将其作为两个独立外生潜变量估计路径系数。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'semMissingAveOrDiscriminant').check.status, 'fail');
});

test('CI-FE-46 [10] semMissingAveOrDiscriminant catches explicit confession of omitting AVE or Fornell-Larcker/HTMT', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-skip',
      '四、信效度检验',
      '本文仅报告 Cronbach α 与探索性因子 KMO，在进行结构方程建模时未计算 AVE 与 Fornell-Larcker 区分效度矩阵。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'semMissingAveOrDiscriminant').check.status, 'fail');
});

test('CI-FE-46 [11] semMissingAveOrDiscriminant exempts compliant CFA/SEM reporting CR >= 0.70, AVE >= 0.50, √AVE > |r|, and HTMT < 0.85', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-clean',
      '四、验证性因子分析与区分效度检验',
      '四因子验证性因子分析（CFA）显示各潜变量组合信度 CR 介于 0.81–0.89（>= 0.70），平均方差萃取出量 AVE 介于 0.56–0.68（>= 0.50）；Fornell–Larcker 矩阵对角线 √AVE（0.75–0.82）均大于构念间相关系数绝对值（最大 |r| = 0.54），且各构念对 HTMT 均低于 0.78（< 0.85），聚合与区分效度优良。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'semMissingAveOrDiscriminant');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-46 [12] semMissingAveOrDiscriminant exempts purified CFA where pre-purification AVE < 0.50 is fixed to post-purification AVE >= 0.50', () => {
  const doc = makeDoc([
    makeSection(
      's-sem-remedy',
      '四、测量模型修正',
      '初始测量模型中题项 Q9 载荷偏低致 AVE = 0.46，剔除低载荷题项修正后 AVE 升至 0.59（>= 0.50），HTMT 降至 0.76，满足结构方程建模前提。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'semMissingAveOrDiscriminant').check.status, 'na');
});

test('CI-FE-46 [13] semMissingAveOrDiscriminant exempts cross-chapter AVE reported in reliability chapter before SEM path chapter', () => {
  const doc = makeDoc([
    makeSection('s-m', '四、测量信效度', '四因子 CFA 各构念 AVE 均在 0.58 以上，CR 均大于 0.82，Fornell-Larcker 区分效度达标。'),
    makeSection('s-p', '五、结构方程路径估计', '结构方程模型拟合优度 CFI = 0.951，RMSEA = 0.043，核心假设全部获支持。'),
  ]);
  assert.equal(getBenchCheck(doc, 'semMissingAveOrDiscriminant').check.status, 'na');
});

test('CI-FE-46 [14] semMissingAveOrDiscriminant routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-sem-bad', '五、结构方程模型', '构建潜变量结构方程模型（CFI = 0.93, RMSEA = 0.05），未报告 AVE 与区分效度。'),
    makeSection('s-ok', '六、结论', '由民政科按季度复核。'),
  ]);
  const { bench } = getBenchCheck(doc, 'semMissingAveOrDiscriminant');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(advisorReading(modelingAdvisor, bench).issues.some((c) => c.id === 'semMissingAveOrDiscriminant'));
  assert.ok(
    sectionIssues(doc, 's-sem-bad', benchmarkReport).some(
      (x) => x.check.id === 'semMissingAveOrDiscriminant' && x.advisor.id === 'modeling',
    ),
  );
  assert.deepEqual(sectionIssues(doc, 's-ok', benchmarkReport), []);
});

// ============================================================================
// Group 3: Rule 2 — spatialClaimWithoutMoran (Tests 15-24)
// ============================================================================

test('CI-FE-46 [15] spatialClaimWithoutMoran catches claiming significant spatial spillover without Moran’s I / Geary’s C', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-nottest',
      '五、区域空间效应分析',
      '分街道统计结果显示主城区助餐满意度对周边街道存在显著的空间溢出效应，并形成明显的区域空间集聚格局。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'spatialClaimWithoutMoran');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /Moran/u);
  assertPureAcademicDiagnostic(check.detail, 'spatial-no-moran');
});

test('CI-FE-46 [16] spatialClaimWithoutMoran catches asserting High-High spatial clustering or positive spatial autocorrelation without spatial tests', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-hh',
      '四、空间分布特征',
      '各社区复购率呈现出强烈的空间正自相关与高-高集聚特征，相邻社区行为高度传染。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'spatialClaimWithoutMoran');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditPsychometricSpatialAndRoiPitfalls(doc).failedBackendRuleIds, [
    'spatial_spillover_without_moran_test',
  ]);
});

test('CI-FE-46 [17] spatialClaimWithoutMoran catches explicit confession of omitting spatial weights matrix and Moran’s I', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-skip',
      '五、空间效应讨论',
      '受样本点坐标限制未构建空间权重矩阵与莫兰指数检验，但本文仍判定各行政区间存在显著空间溢出效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'spatialClaimWithoutMoran').check.status, 'fail');
});

test('CI-FE-46 [18] spatialClaimWithoutMoran catches non-significant Moran’s I (p >= 0.05) spun as significant spatial clustering', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-spin',
      '五、莫兰指数检验',
      '基于反距离权重矩阵测算全局 Moran’s I = 0.041（p = 0.382），证实各街道满意度存在显著空间集聚效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'spatialClaimWithoutMoran').check.status, 'fail');
});

test('CI-FE-46 [19] spatialClaimWithoutMoran exempts spatial autocorrelation claim backed by significant Global Moran’s I and LISA', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-clean',
      '五、空间自相关与局部 LISA 集聚检验',
      '基于街道质心反距离行标准化空间权重矩阵测算全局 Moran’s I = 0.342（Z = 4.18, p < 0.0001），呈现显著正向空间自相关；局部 LISA 散点图进一步识别出老城核心片区 4 个高-高集聚街道与远郊 3 个低-低洼地街道。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'spatialClaimWithoutMoran');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-46 [20] spatialClaimWithoutMoran exempts Limitations & Future Outlook suggesting future Moran’s I spatial econometrics', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-outlook',
      '七、研究局限与未来展望',
      '本次调查聚焦行政区配额抽样，未采集精细经纬度网格；未来研究可结合地理信息系统引入莫兰指数（Moran’s I）与空间计量模型检验跨社区空间溢出效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'spatialClaimWithoutMoran').check.status, 'na');
});

test('CI-FE-46 [21] spatialClaimWithoutMoran does NOT false-positive on everyday words like 公共空间 / 提升空间 / 分区差异', () => {
  const doc = makeDoc([
    makeSection(
      's-sp-ordinary',
      '三、社区公共空间与片区差异',
      '社区助餐点改造拓展了老年公共社交空间，远郊片区覆盖率仍有较大提升空间（χ² = 14.2, p = 0.003）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'spatialClaimWithoutMoran').check.status, 'na');
});

test('CI-FE-46 [22] spatialClaimWithoutMoran routes section-level violation to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s-sp-bad', '五、空间集聚分析', '各调研网点满意度呈现出显著的空间溢出效应与高-高空间集聚。'),
  ]);
  assert.ok(
    sectionIssues(doc, 's-sp-bad', benchmarkReport).some(
      (x) => x.check.id === 'spatialClaimWithoutMoran' && x.advisor.id === 'modeling',
    ),
  );
});

// ============================================================================
// Group 4: Rule 3 — unrealisticZeroCostRoi (Tests 23-32)
// ============================================================================

test('CI-FE-46 [23] unrealisticZeroCostRoi catches "零成本 / 零预算投入实现高转化或翻倍" magic-bullet claims', () => {
  const doc = makeDoc([
    makeSection(
      's-roi-zero',
      '七、营销推广建议',
      '依托社群裂变矩阵，门店在零成本、零预算投入的前提下即可实现客流与月度营收直接翻倍。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'unrealisticZeroCostRoi');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /零成本/u);
  assertPureAcademicDiagnostic(check.detail, 'roi-zero-cost');
});

test('CI-FE-46 [24] unrealisticZeroCostRoi catches promising 100% customer satisfaction or 100% conversion rate', () => {
  const doc = makeDoc([
    makeSection(
      's-roi-100',
      '七、服务改进目标',
      '通过上线智能推荐菜单，预计一个月内确保实现 100% 的受访者满意度与 100% 复购转化率。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'unrealisticZeroCostRoi');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditPsychometricSpatialAndRoiPitfalls(doc).failedBackendRuleIds, [
    'unrealistic_zero_cost_roi_claim',
  ]);
});

test('CI-FE-46 [25] unrealisticZeroCostRoi catches short-term instant sales doubling or absurd > 1000% ROI promises', () => {
  const doc = makeDoc([
    makeSection(
      's-roi-absurd',
      '七、效益测算',
      '执行本方案后 30 天内立竿见影使门店销量直接翻两番，保守预计项目投资回报率 ROI 高达 3500%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'unrealisticZeroCostRoi').check.status, 'fail');
});

test('CI-FE-46 [26] unrealisticZeroCostRoi EXEMPTs realistic bounded KPI targets, stop-loss redlines, and 100% rule-disclosure compliance', () => {
  const doc = makeDoc([
    makeSection(
      's-roi-clean',
      '七、四要素靶向施策与止损红线',
      '由街道民政科联合助餐运营商前置公示阶梯补贴细则，确保核心计费规则 100% 事前明示率，设定 30 天平行试点复购完成率较对照组提升 >= 10.0 个百分点、单客增量履约成本增幅 <= 12% 为验收门槛，若连续两周推广 ROI < 1.2 则即时触发止损回退。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'unrealisticZeroCostRoi');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-46 [27] unrealisticZeroCostRoi exempts negated methodological warnings against zero-cost / 100% satisfaction claims', () => {
  const doc = makeDoc([
    makeSection(
      's-roi-neg',
      '二、对策撰写规范',
      '对策章节严禁拍脑袋宣称零成本投入实现 100% 满意度或短期销量翻倍等失真收益承诺。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'unrealisticZeroCostRoi').check.status, 'na');
});

test('CI-FE-46 [28] unrealisticZeroCostRoi routes section-level violation to writing advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-roi-bad', '七、对策建议', '不花一分钱即可实现受访者满意度达到 100% 且业绩翻倍。'),
  ]);
  const { bench } = getBenchCheck(doc, 'unrealisticZeroCostRoi');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(advisorReading(writingAdvisor, bench).issues.some((c) => c.id === 'unrealisticZeroCostRoi'));
  assert.ok(
    sectionIssues(doc, 's-roi-bad', benchmarkReport).some(
      (x) => x.check.id === 'unrealisticZeroCostRoi' && x.advisor.id === 'writing',
    ),
  );
});

// ============================================================================
// Group 5: Multi-Fault Scoring, Structured Snapshots, Raw Input & Hygiene (Tests 29-40)
// ============================================================================

test('CI-FE-46 [29] simultaneous violation of all 3 Wave 39 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection(
      's1',
      '五、潜变量与空间检验',
      '四因子 CFA 各潜变量 CR >= 0.82、AVE >= 0.58，Fornell-Larcker 与 HTMT < 0.79；全局 Moran’s I = 0.31（p < 0.001）支持空间集聚。',
    ),
    makeSection(
      's2',
      '六、靶向对策与局限',
      '由街道办投入专项补贴预算，以 30 天复购率提升 9 个百分点且成本增幅 <= 10% 考核；样本外推存在边界。',
    ),
  ]);
  const cleanScore = benchmarkReport(cleanDoc).score;

  const brokenDoc = makeDoc([
    makeSection(
      's1',
      '五、潜变量与空间检验',
      '四因子结构方程模型（CFI = 0.93, RMSEA = 0.05）未报告 AVE 与区分效度；且各社区存在显著空间溢出效应（未做莫兰指数检验）。',
    ),
    makeSection(
      's2',
      '六、靶向对策与局限',
      '本方案零成本零预算即可实现 100% 的顾客满意度与销量翻倍；样本外推存在边界。',
    ),
  ]);

  const brokenBench = benchmarkReport(brokenDoc);
  const brokenAudit = auditPsychometricSpatialAndRoiPitfalls(brokenDoc);
  assert.equal(brokenAudit.clean, false);
  assert.deepEqual(brokenAudit.failedIds, [
    'semMissingAveOrDiscriminant',
    'spatialClaimWithoutMoran',
    'unrealisticZeroCostRoi',
  ]);
  assert.deepEqual(brokenAudit.failedBackendRuleIds, [
    'sem_missing_ave_or_fornell_larcker',
    'spatial_spillover_without_moran_test',
    'unrealistic_zero_cost_roi_claim',
  ]);
  assert.ok(
    brokenBench.score < cleanScore,
    `Expected Wave 39 violations to penalize score (${cleanScore} -> ${brokenBench.score})`,
  );
});

test('CI-FE-46 [30] compliant AVE/HTMT + Moran’s I + bounded ROI never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([
    makeSection('s1', '五、实证检验', '有效回收 560 份，有效回收率 94.8%，回归显著。'),
    makeSection('s2', '六、建议与局限', '由运营部门按季度复核转化率；横截面外推存在局限。'),
  ]);
  const baseScore = benchmarkReport(baseDoc).score;

  const withCleanWave39 = structuredClone(baseDoc);
  withCleanWave39.report[0].body +=
    '\n四因子 CFA 满足 CR = 0.85、AVE = 0.61、HTMT = 0.72；全局 Moran’s I = 0.29（p = 0.002）。';
  assert.equal(benchmarkReport(withCleanWave39).score, baseScore);
});

test('CI-FE-46 [31] auditPsychometricSpatialAndRoiPitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  assert.deepEqual(
    auditPsychometricSpatialAndRoiPitfalls('验证性因子分析显示某潜变量 AVE = 0.38，HTMT = 0.93，仍直接拟合 SEM。').failedIds,
    ['semMissingAveOrDiscriminant'],
  );
  assert.deepEqual(
    auditPsychometricSpatialAndRoiPitfalls('调研表明各片区消费意愿存在显著空间溢出效应与空间集聚格局。').failedIds,
    ['spatialClaimWithoutMoran'],
  );
  assert.deepEqual(
    auditPsychometricSpatialAndRoiPitfalls('依靠零成本投入即可确保实现 100% 居民满意度。').failedIds,
    ['unrealisticZeroCostRoi'],
  );
  assert.equal(
    auditPsychometricSpatialAndRoiPitfalls(
      'CFA 各潜变量 AVE = 0.62、CR = 0.86、HTMT = 0.71；全局 Moran’s I = 0.33（p = 0.001）；试点预算控制在单客 8 元以内。',
    ).clean,
    true,
  );
});

test('CI-FE-46 [32] structured ResultSnapshot psychometric AVE < 0.50 and HTMT >= 0.90 tables/warnings are audited', () => {
  const badAveSnap = makeDoc([makeSection('s1', '四、聚合效度', '表 4-1 汇总潜变量指标。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-psy-bad',
          title: '表 4-1 潜变量聚合与区分效度表',
          method: 'psychometric-validity',
          classification: 'user_provided',
          headers: ['潜变量', 'CR', 'AVE', '最大 HTMT'],
          rows: [['价格感知', 0.78, 0.41, 0.92]],
          metrics: [],
          warnings: ['AVE_BELOW_050'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(badAveSnap, 'semMissingAveOrDiscriminant').check.status, 'fail');

  const okPsySnap = makeDoc([makeSection('s1', '四、聚合效度', '表 4-1 汇总潜变量指标。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-psy-ok',
          title: '表 4-1 潜变量聚合与区分效度表',
          method: 'psychometric-validity',
          classification: 'user_provided',
          headers: ['潜变量', 'CR', 'AVE', '最大 HTMT'],
          rows: [['价格感知', 0.84, 0.61, 0.74]],
          metrics: [],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(okPsySnap, 'semMissingAveOrDiscriminant').check.status, 'na');
});

test('CI-FE-46 [33] structured spatial-moran ResultSnapshot satisfies spatial test evidence for cross-reference prose', () => {
  const okSpatialSnap = makeDoc(
    [makeSection('s1', '五、区域空间集聚分析', '结合表 5-2 可知各街道助餐需求呈现显著正向空间自相关与高-高集聚。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'r-moran-ok',
            title: '表 5-2 全局 Moran’s I 与局部 LISA 汇总',
            method: 'spatial-moran',
            classification: 'user_provided',
            headers: ['指标', 'Moran’s I', 'Z 值', 'p 值'],
            rows: [['复购率', 0.318, 3.94, 'p < 0.0001']],
            metrics: [],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(okSpatialSnap, 'spatialClaimWithoutMoran').check.status, 'na');
});

test('CI-FE-46 [34] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s-blk', '七、预期成效', '核心收益见下框。', [
      {
        id: 'b1',
        kind: 'callout',
        text: '无需任何预算投入即可实现 100% 客户满意度并让门店销量翻倍。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'unrealisticZeroCostRoi').check.status, 'fail');
});

test('CI-FE-46 [35] abstract claims of unverified spatial spillover or zero-cost 100% ROI are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究发现社区消费存在强烈空间溢出效应，并提出零成本实现 100% 满意度的推广方案。\n关键词：空间溢出；社区商业；满意度',
    ),
    makeSection('s1', '一、引言', '聚焦社区消费提质。'),
  ]);
  assert.equal(getBenchCheck(doc, 'spatialClaimWithoutMoran').check.status, 'fail');
  assert.equal(getBenchCheck(doc, 'unrealisticZeroCostRoi').check.status, 'fail');
});

test('CI-FE-46 [36] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's-hint',
      '五、模型与对策',
      '\u3010写作提示\u3011切勿在 AVE = 0.35 或 HTMT = 0.95 时强行拟合 SEM；切勿未经莫兰指数检验宣称存在显著空间溢出效应；切勿写零成本实现 100% 满意度。\n\n正式正文：采用三阶段分层抽样回收有效问卷 640 份。',
    ),
  ]);
  assert.equal(auditPsychometricSpatialAndRoiPitfalls(doc).clean, true);
});

test('CI-FE-46 [37] AVE = 0.50 and HTMT = 0.89 exact boundaries pass while AVE = 0.49 and HTMT = 0.90 fail', () => {
  const okBound = makeDoc([
    makeSection(
      's-ok',
      '四、信效度核验',
      '四因子 CFA 各潜变量最低 AVE = 0.50，组合信度 CR = 0.75，构念间最大 HTMT = 0.89，通过检验。',
    ),
  ]);
  assert.equal(getBenchCheck(okBound, 'semMissingAveOrDiscriminant').check.status, 'na');

  const failAve49 = makeDoc([
    makeSection('s-f1', '四、信效度核验', '四因子 CFA 中服务感知潜变量 AVE = 0.49，直接进入结构方程路径估计。'),
  ]);
  assert.equal(getBenchCheck(failAve49, 'semMissingAveOrDiscriminant').check.status, 'fail');

  const failHtmt90 = makeDoc([
    makeSection('s-f2', '四、信效度核验', '四因子 CFA 中两潜变量 AVE = 0.58，但 HTMT = 0.90，直接进入结构方程路径估计。'),
  ]);
  assert.equal(getBenchCheck(failHtmt90, 'semMissingAveOrDiscriminant').check.status, 'fail');
});

test('CI-FE-46 [38] bibliography references citing SEM AVE, spatial spillover, or ROI papers never trigger false positives', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '围绕社区养老助餐开展调查 [1,2]。'),
    makeSection(
      's-ref',
      '参考文献',
      '[1] 张三. 结构方程模型 AVE = 0.35 与 HTMT = 0.95 误用研究[J]. 统计研究, 2025.\n[2] 李四. 区域经济空间溢出效应与零成本裂变案例辨析[J]. 管理世界, 2025.',
    ),
  ]);
  assert.equal(auditPsychometricSpatialAndRoiPitfalls(doc).clean, true);
});

test('CI-FE-46 [39] auditPsychometricSpatialAndRoiPitfalls handles sparse/undefined section bodies safely', () => {
  const sparseDoc = {
    ...createEditorContent(),
    report: [
      { id: 's-sp', title: '五、分析', body: undefined, source: '', blocks: [{ id: 'b1', kind: 'table', evidenceId: 'e1', valueColumn: 1 }] },
    ],
  };
  const audit = auditPsychometricSpatialAndRoiPitfalls(sparseDoc);
  assert.equal(audit.clean, true);
  assert.equal(audit.checks.length, 3);
});

test('CI-FE-46 [40] adversarial brackets, raw bold, and zero-p tokens inside excerpts are stripped cleanly', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const dirtyDoc = makeDoc([
    makeSection(
      's-adv',
      '五、\u3010综合诊断\u3011',
      `\u300c效度失真\u300d${bold}结构方程 SEM${bold} 潜变量 AVE = 0.32（${zeroP}）；且宣称存在显著${bold}空间溢出效应${bold}；并承诺${bold}零成本${bold}实现 100% 顾客满意度。`,
    ),
  ]);
  const audit = auditPsychometricSpatialAndRoiPitfalls(dirtyDoc);
  assert.equal(audit.clean, false);
  assert.equal(audit.failedIds.length, 3);
  for (const chk of audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `adversarial:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `adversarial:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-46 [41] cross-stack parity: slash/dunhao multi-value AVE/CR, AMOS Critical Ratio safety, honest Moran randomness, and structured ROI/spatial snapshots', () => {
  const slashLowAveDoc = makeDoc([
    makeSection(
      's-slash-ave',
      '四、潜变量聚敛效度检验',
      '四因子验证性因子分析中各潜变量 AVE 分别为 0.64/0.41/0.59/0.62，组合信度 CR 分别为 0.85/0.63/0.82/0.84，直接纳入路径回归。',
    ),
  ]);
  assert.equal(getBenchCheck(slashLowAveDoc, 'semMissingAveOrDiscriminant').check.status, 'fail');

  const amosCriticalRatioOk = makeDoc([
    makeSection(
      's-amos-cr',
      '五、结构方程路径检验',
      '四因子 CFA 各构念 AVE 分别为 0.65、0.61、0.58、0.63，组合信度分别为 0.86、0.84、0.81、0.85；路径估计中次要控制变量临界比 CR = 0.42（p = 0.674），主效应显著。',
    ),
  ]);
  assert.equal(getBenchCheck(amosCriticalRatioOk, 'semMissingAveOrDiscriminant').check.status, 'na');

  const honestMoranRandomOk = makeDoc([
    makeSection(
      's-honest-moran',
      '五、空间自相关诊断',
      '全局 Moran’s I = -0.038（Z = 0.14, p = 0.889 >= 0.05），未拒绝空间随机分布原假设，不宜强行宣称存在全域空间溢出效应。',
    ),
  ]);
  assert.equal(getBenchCheck(honestMoranRandomOk, 'spatialClaimWithoutMoran').check.status, 'na');

  const badStructuredSpatialAndRoi = makeDoc(
    [makeSection('s-tbl', '六、空间估计与预算矩阵', '核心估计与对策预算汇总如表所示。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'r-sp-unverified',
            title: '表 6-1 空间杜宾溢出效应估计',
            method: 'spatial-durbin',
            classification: 'user_provided',
            headers: ['解释变量', '直接效应', '空间溢出效应'],
            rows: [['补贴力度', 0.24, 0.18]],
            metrics: [],
            warnings: [],
          },
          {
            id: 'r-roi-miracle',
            title: '表 6-2 对策预算与预期回报矩阵',
            method: 'action_plan_roi',
            classification: 'user_provided',
            headers: ['行动方案', '新增预算', '预期收益目标'],
            rows: [['社群裂变', '0元', '100%满意度且销量翻倍']],
            metrics: [],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(badStructuredSpatialAndRoi, 'spatialClaimWithoutMoran').check.status, 'fail');
  assert.equal(getBenchCheck(badStructuredSpatialAndRoi, 'unrealisticZeroCostRoi').check.status, 'fail');
});

test('CI-FE-46 [42] end-to-end grand-finals-insert psychometric_validity + spatial_moran bundles and executive-policy-brief pass benchmarkReport with zero false positives', async () => {
  const rows = [];
  for (let i = 0; i < 40; i++) {
    const f1 = 2.0 + (i % 5) * 0.65;
    const f2 = 1.8 + (Math.floor(i / 5) % 5) * 0.62;
    const n1 = ((i * 3) % 5 - 2) * 0.12;
    const n2 = ((i * 7) % 5 - 2) * 0.11;
    const n3 = ((i * 11) % 5 - 2) * 0.13;
    const xCoord = (i % 8) * 1.5 + (i % 2) * 0.15;
    const yCoord = Math.floor(i / 8) * 1.5 + ((i * 3) % 2) * 0.15;
    const spatialVal = xCoord < 5 && yCoord < 3 ? 4.4 + n1 : 2.3 + n2;
    rows.push([
      `街道_${i + 1}`,
      (f1 + n1).toFixed(3),
      (0.92 * f1 + 0.2 - n2).toFixed(3),
      (0.88 * f1 + 0.3 + n3).toFixed(3),
      (f2 - n1).toFixed(3),
      (0.91 * f2 + 0.25 + n2).toFixed(3),
      (0.87 * f2 + 0.15 - n3).toFixed(3),
      spatialVal.toFixed(3),
      xCoord.toFixed(3),
      yCoord.toFixed(3),
    ]);
  }
  const table = {
    headers: [
      '空间单元',
      '服务响应_1',
      '服务响应_2',
      '服务响应_3',
      '计价透明_1',
      '计价透明_2',
      '计价透明_3',
      '复购满意指数',
      '经度网格',
      '纬度网格',
    ],
    rows,
  };
  const sourceMeta = { name: 'psychometric_spatial_40.csv', hash: 'c'.repeat(64), simulated: false };

  const psyBundle = await computeAndBuildGrandFinalsBundle(
    {
      method: 'psychometric_validity',
      constructs: [
        { name: '服务响应', itemCols: [1, 2, 3] },
        { name: '计价透明', itemCols: [4, 5, 6] },
      ],
    },
    table,
    sourceMeta,
  );
  const moranBundle = await computeAndBuildGrandFinalsBundle(
    {
      method: 'spatial_moran',
      valueCol: 7,
      xCoordCol: 8,
      yCoordCol: 9,
      unitLabelCol: 0,
    },
    table,
    sourceMeta,
  );

  const insertText = (bundle) =>
    bundle.insert.items
      .filter((it) => it.kind === 'paragraph')
      .map((it) => it.text)
      .join('\n');

  const baseDoc = makeDoc(
    [
      makeSection('s-psy', '四、潜变量聚合与区分效度核验', insertText(psyBundle)),
      makeSection('s-sp', '五、全局空间自相关与局部 LISA 集聚检验', insertText(moranBundle)),
    ],
    {
      quality: {
        findings: [],
        results: [psyBundle.snapshot, moranBundle.snapshot],
      },
    },
  );
  const withBrief = upsertExecutivePolicyBriefAppendix(baseDoc);

  const audit = auditPsychometricSpatialAndRoiPitfalls(withBrief);
  assert.equal(audit.clean, true, `Unexpected false positive on Wave 39 end-to-end bundles: ${JSON.stringify(audit.checks)}`);
  for (const id of PSYCHOMETRIC_SPATIAL_IDS) {
    assert.equal(getBenchCheck(withBrief, id).check.status, 'na');
  }
});
