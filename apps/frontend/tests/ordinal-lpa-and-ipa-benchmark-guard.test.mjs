import assert from 'node:assert/strict';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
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
  ORDINAL_LPA_IPA_SPECS,
  auditOrdinalLpaIpaPitfalls,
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
// Group 1: Registry, 13-Rule Disjointness & 67/67 Advisor Bijection (Tests 1-5)
// ============================================================================

test('CI-FE-43 [01] ORDINAL_LPA_IPA_IDS freezes exact 3 Wave 38 red-team check IDs', () => {
  assert.deepEqual(ORDINAL_LPA_IPA_IDS, [
    'ordinalMissingParallelTest',
    'lpaLowEntropyOrTinyClass',
    'ipaCeilingCollapse',
  ]);
  assert.equal(ORDINAL_LPA_IPA_SPECS.length, 3);
});

test('CI-FE-43 [02] ORDINAL_LPA_IPA_BACKEND_PARITY locks 1:1 inverse mapping and 13-rule cross-wave disjointness', () => {
  assert.deepEqual(ORDINAL_LPA_IPA_BACKEND_PARITY, {
    ordinalMissingParallelTest: 'ordinal_logit_missing_parallel_test',
    lpaLowEntropyOrTinyClass: 'lpa_low_entropy_or_tiny_spurious_class',
    ipaCeilingCollapse: 'ipa_self_stated_ceiling_collapse',
  });

  const byId = Object.fromEntries(ORDINAL_LPA_IPA_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.ordinalMissingParallelTest.advisorId, 'modeling');
  assert.equal(byId.ordinalMissingParallelTest.dimension, 'analysis');
  assert.equal(byId.lpaLowEntropyOrTinyClass.advisorId, 'modeling');
  assert.equal(byId.lpaLowEntropyOrTinyClass.dimension, 'analysis');
  assert.equal(byId.ipaCeilingCollapse.advisorId, 'figures');
  assert.equal(byId.ipaCeilingCollapse.dimension, 'figures');

  const all13Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
  ];
  const all13Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
  ];
  assert.equal(new Set(all13Ts).size, 13, 'Expected 13 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all13Py).size, 13, 'Expected 13 mutually disjoint backend red-team codes');
});

test('CI-FE-43 [03] all 3 ordinal/LPA/IPA specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of ORDINAL_LPA_IPA_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-43 [04] ADVISORS[].checks and benchmarkReport maintain strict >= 67 1:1 bijection and SECTION_CHECKS routing', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 67, `Expected >= 67 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());

  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const figuresAdvisor = ADVISORS.find((a) => a.id === 'figures');
  assert.ok(modelingAdvisor?.checks.includes('ordinalMissingParallelTest'));
  assert.ok(modelingAdvisor?.checks.includes('lpaLowEntropyOrTinyClass'));
  assert.ok(figuresAdvisor?.checks.includes('ipaCeilingCollapse'));
  for (const id of ORDINAL_LPA_IPA_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-43 [05] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero ordinal/LPA/IPA flags', async () => {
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
    for (const id of ORDINAL_LPA_IPA_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditOrdinalLpaIpaPitfalls(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: Rule 1 — ordinalMissingParallelTest (Tests 6-15)
// ============================================================================

test('CI-FE-43 [06] ordinalMissingParallelTest catches ordinal Logit estimation omitting parallel-lines check entirely', () => {
  const doc = makeDoc([
    makeSection(
      's-ord-notest',
      '五、复购意愿有序 Logit 回归分析',
      '将五级李克特复购意愿作为定序因变量构建有序 Logit 回归模型，结果显示适老口感（OR = 2.18, p < 0.0001）与价格透明（OR = 1.74, p = 0.002）显著正向关联。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ordinalMissingParallelTest');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /平行线/u);
  assertPureAcademicDiagnostic(check.detail, 'ord-missing-parallel');
});

test('CI-FE-43 [07] ordinalMissingParallelTest catches explicit confession of skipping Brant / parallel-lines test', () => {
  const doc = makeDoc([
    makeSection(
      's-ord-skip',
      '五、有序回归估计',
      '采用有序 Probit 模型拟合满意度等级，因软件默认未输出而未开展平行线检验。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ordinalMissingParallelTest');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditOrdinalLpaIpaPitfalls(doc).failedBackendRuleIds, [
    'ordinal_logit_missing_parallel_test',
  ]);
});

test('CI-FE-43 [08] ordinalMissingParallelTest catches p_parallel < 0.05 rejection without switching to generalized/threshold-specific model', () => {
  const doc = makeDoc([
    makeSection(
      's-ord-viol',
      '五、累积优势有序回归',
      '有序 Logistic 回归的平行线检验 χ² = 19.62（p_parallel = 0.003 < 0.05），违背比例优势假定，本文仍直接采用该有序 Logistic 统一斜率进行解读。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ordinalMissingParallelTest').check.status, 'fail');
});

test('CI-FE-43 [09] ordinalMissingParallelTest catches p < 0.05 on parallel-lines test spun dishonestly as satisfying parallel lines', () => {
  const doc = makeDoc([
    makeSection(
      's-ord-spin',
      '五、有序回归诊断',
      '有序 Logit 模型平行线检验 p = 0.008，通过平行线检验，比例优势假定成立。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ordinalMissingParallelTest').check.status, 'fail');
});

test('CI-FE-43 [10] ordinalMissingParallelTest exempts ordinal Logit passing parallel-lines / Brant test (p_parallel >= 0.05)', () => {
  const doc = makeDoc([
    makeSection(
      's-ord-pass',
      '五、有序 Logit 模型与平行线核验',
      '针对五级满意度构建累积优势有序 Logit 模型，Brant 平行线检验不显著（χ² = 7.42, p_parallel = 0.386 > 0.05），满足比例优势等斜率假定；服务响应优势比 OR = 1.92（95% CI [1.41, 2.61]）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ordinalMissingParallelTest');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-43 [11] ordinalMissingParallelTest exempts p_parallel < 0.05 when switching to generalized ordered Logit or threshold-specific binary splits', () => {
  const gologitDoc = makeDoc([
    makeSection(
      's-ord-remedy1',
      '五、有序回归与稳健切换',
      '标准有序 Logit 的平行线检验显著（p_parallel = 0.004 < 0.05），拒绝等斜率假定；故切换至部分比例优势广义有序 Logit（gologit2）并汇报逐切点二元拆分稳健优势比三线表。',
    ),
  ]);
  assert.equal(getBenchCheck(gologitDoc, 'ordinalMissingParallelTest').check.status, 'na');
});

test('CI-FE-43 [12] ordinalMissingParallelTest exempts cross-section parallel-lines test reported in methodology section', () => {
  const doc = makeDoc([
    makeSection('s-m', '三、模型设定', '有序 Logit 模型已完成 Brant 比例优势检验（p_parallel = 0.49）。'),
    makeSection('s-e', '五、实证结果', '有序 Logit 估计表明送餐准点率优势比 OR = 2.05（p < 0.001）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'ordinalMissingParallelTest').check.status, 'na');
});

test('CI-FE-43 [13] ordinalMissingParallelTest does NOT false-positive on binary Logistic regression with ordinal age covariates', () => {
  const doc = makeDoc([
    makeSection(
      's-bin-logit',
      '五、二元 Logistic 回归',
      '将有序年龄协变量与收入等级纳入二元 Logistic 回归模型，检验续订与否的关联因素（OR = 1.68, p = 0.004）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ordinalMissingParallelTest').check.status, 'na');
});

test('CI-FE-43 [14] ordinalMissingParallelTest routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-ord-bad', '五、有序回归', '构建有序 Logit 回归估计满意度（OR = 1.85, p = 0.002），省略平行线检验。'),
    makeSection('s-ok', '六、对策', '由民政科按季度复核达标率。'),
  ]);
  const { bench } = getBenchCheck(doc, 'ordinalMissingParallelTest');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(advisorReading(modelingAdvisor, bench).issues.some((c) => c.id === 'ordinalMissingParallelTest'));
  assert.ok(
    sectionIssues(doc, 's-ord-bad', benchmarkReport).some(
      (x) => x.check.id === 'ordinalMissingParallelTest' && x.advisor.id === 'modeling',
    ),
  );
  assert.deepEqual(sectionIssues(doc, 's-ok', benchmarkReport), []);
});

// ============================================================================
// Group 3: Rule 2 — lpaLowEntropyOrTinyClass (Tests 15-24)
// ============================================================================

test('CI-FE-43 [15] lpaLowEntropyOrTinyClass catches LPA/LCA hard segmentation when Entropy < 0.80', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-lowent',
      '四、消费者潜在剖面分析（LPA）',
      '潜在剖面分析（LPA）选定四剖面模型（BIC = 4128.6，分类熵 Entropy = 0.64），据此将受访者硬划分为四类精准营销客群。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'lpaLowEntropyOrTinyClass');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /Entropy/u);
  assertPureAcademicDiagnostic(check.detail, 'lpa-low-entropy');
});

test('CI-FE-43 [16] lpaLowEntropyOrTinyClass catches retaining < 5% tiny spurious LPA class for persona storytelling', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-tiny',
      '四、潜在类别分群画像',
      '潜在剖面模型（Entropy = 0.85）保留五个潜剖面，其中第五潜剖面样本占比仅为 2.3%（n = 11），将其命名为“极致挑剔先锋型”核心客群并单独制定营销补贴方案。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'lpaLowEntropyOrTinyClass');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditOrdinalLpaIpaPitfalls(doc).failedBackendRuleIds, [
    'lpa_low_entropy_or_tiny_spurious_class',
  ]);
});

test('CI-FE-43 [17] lpaLowEntropyOrTinyClass catches LPA segmentation that omits Entropy and BIC criteria altogether', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-noent',
      '四、潜剖面客群识别',
      '采用潜在剖面分析（LPA）将 580 名受访者划分为 3 个潜在剖面：高频依赖型、均衡实用型与低频观望型。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'lpaLowEntropyOrTinyClass').check.status, 'fail');
});

test('CI-FE-43 [18] lpaLowEntropyOrTinyClass catches explicit confession of skipping Entropy calculation', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-skip',
      '四、潜在类别分析',
      '运用 LCA 潜在类别模型拟合消费偏好，仅凭主观可解释性选定三类别，未报告分类熵 Entropy 与 BIC 指标。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'lpaLowEntropyOrTinyClass').check.status, 'fail');
});

test('CI-FE-43 [19] lpaLowEntropyOrTinyClass exempts compliant LPA selecting K*=3 with BIC minimum, Entropy >= 0.80, and min class >= 5%', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-clean',
      '四、潜在剖面分析（LPA）与模型优选',
      '比较 K = 2 至 5 潜在剖面高斯混合模型：三剖面模型 BIC 与 aBIC 达局部拐点，归一化分类熵 Entropy = 0.862（>= 0.80），三个剖面样本占比分别为 42.5%、36.1% 与 21.4%（最小类别占比 >= 5%），后验分类清晰稳健。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'lpaLowEntropyOrTinyClass');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-43 [20] lpaLowEntropyOrTinyClass EXEMPTs model-comparison prose that REJECTS a tiny/low-entropy K=4/5 candidate in favor of K*=3', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-compare',
      '四、潜在剖面数量确定',
      '对比 K = 2–5 拟合指标发现：四剖面模型出现最小类别占比仅为 2.6% 的极小伪类，五剖面分类熵 Entropy 低至 0.73，故予以舍弃；最终优选 K = 3 三剖面方案（BIC 最小，Entropy = 0.87，最小类别占比为 17.8%）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'lpaLowEntropyOrTinyClass').check.status, 'na');
});

test('CI-FE-43 [21] lpaLowEntropyOrTinyClass exempts negated methodological guardrails against low Entropy and < 5% spurious classes', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa-neg',
      '二、分群方法准则',
      '潜在剖面建模严禁在 Entropy < 0.80 分类模糊时强行硬分群，亦不得保留占比不足 5% 的极小伪类强编营销画像。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'lpaLowEntropyOrTinyClass').check.status, 'na');
});

test('CI-FE-43 [22] lpaLowEntropyOrTinyClass routes section-level violation to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s-lpa-bad', '四、潜剖面分群', '潜在剖面 LPA 选定四类方案，分类熵 Entropy = 0.68，直接用于硬分群。'),
  ]);
  assert.ok(
    sectionIssues(doc, 's-lpa-bad', benchmarkReport).some(
      (x) => x.check.id === 'lpaLowEntropyOrTinyClass' && x.advisor.id === 'modeling',
    ),
  );
});

// ============================================================================
// Group 4: Rule 3 — ipaCeilingCollapse (Tests 23-32)
// ============================================================================

test('CI-FE-43 [23] ipaCeilingCollapse catches self-stated importance clustered > 4.3 ceiling without calibration', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-ceil',
      '六、服务要素 IPA 四象限分析',
      '基于受访者直接打分构建 IPA 重要性—满意度矩阵，12 项服务属性的主观重要性均值均高于 4.45（介于 4.46–4.82 分之间），绝大部分指标落入优势保持区。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ipaCeilingCollapse');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /天花板/u);
  assertPureAcademicDiagnostic(check.detail, 'ipa-ceiling');
});

test('CI-FE-43 [24] ipaCeilingCollapse catches fixed Likert midpoint (3.0) quadrant cutoff causing Quadrant I collapse', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-mid3',
      '六、IPA 象限诊断',
      '构建 IPA 四象限图时直接按五级量表理论中点 3.0 分作为十字分界线，导致全部 10 项指标落入第一象限。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ipaCeilingCollapse');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditOrdinalLpaIpaPitfalls(doc).failedBackendRuleIds, [
    'ipa_self_stated_ceiling_collapse',
  ]);
});

test('CI-FE-43 [25] ipaCeilingCollapse catches explicit confession of omitting derived importance or mean-centering calibration', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-noctr',
      '六、重要性—表现矩阵',
      '本研究 IPA 矩阵仅用自陈重要性原始分作图，未采用隐性衍生重要性或均值中心化校准，存在天花板效应挤压导致象限失真。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ipaCeilingCollapse').check.status, 'fail');
});

test('CI-FE-43 [26] ipaCeilingCollapse EXEMPTs regression/partial-correlation derived importance IPA (even when contrasting raw > 4.3 ceiling)', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-derived',
      '六、隐性衍生重要性 IPA 四象限诊断',
      '鉴于受访者自陈重要性均值集中在 4.5 分以上存在天花板效应，故改用总体满意度多元回归标准化系数作为隐性衍生重要性，并以样本双均值十字虚线切分“优势保持 / 重点改进 / 次要改进 / 过度供给”四象限。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ipaCeilingCollapse');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-43 [27] ipaCeilingCollapse exempts data-centered crosshair IPA (mean / Z-score standardized origin)', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-centered',
      '六、双均值中心化 IPA 矩阵',
      '采用均值中心化校准的 IPA 四象限图（以各项指标样本总均值作为十字准星原点），清晰分离出 3 项高重要性低表现重点改进痛点。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ipaCeilingCollapse').check.status, 'na');
});

test('CI-FE-43 [28] ipaCeilingCollapse exempts negated methodological warnings against subjective ceiling collapse', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-neg',
      '二、图表规范说明',
      '绘制 IPA 四象限图时须防止主观重要性天花板效应与固定量表中点切分导致象限坍塌。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ipaCeilingCollapse').check.status, 'na');
});

test('CI-FE-43 [29] ipaCeilingCollapse routes section-level violation to figures advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      's-ipa-bad',
      '六、IPA 图表',
      'IPA 四象限直接按五级量表固定中点 3.0 分切分象限，主观重要性均值全部高于 4.5。',
    ),
  ]);
  const { bench } = getBenchCheck(doc, 'ipaCeilingCollapse');
  const figuresAdvisor = ADVISORS.find((a) => a.id === 'figures');
  assert.ok(advisorReading(figuresAdvisor, bench).issues.some((c) => c.id === 'ipaCeilingCollapse'));
  assert.ok(
    sectionIssues(doc, 's-ipa-bad', benchmarkReport).some(
      (x) => x.check.id === 'ipaCeilingCollapse' && x.advisor.id === 'figures',
    ),
  );
});

// ============================================================================
// Group 5: Multi-Fault Scoring, Structured Snapshots, Raw Input & Hygiene (Tests 30-40)
// ============================================================================

test('CI-FE-43 [30] simultaneous violation of all 3 Wave 38 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection(
      's1',
      '五、定序回归与潜在剖面检验',
      '有序 Logit 通过 Brant 平行线检验（p_parallel = 0.44）；潜在剖面 LPA 选定 K = 3（BIC 最小，Entropy = 0.86，最小类别占比 19.2%）；隐性衍生重要性 IPA 双均值十字线定位改进项。',
    ),
    makeSection('s2', '六、建议与局限', '由街道办按季度考核改进率；样本外推存在边界。'),
  ]);
  const cleanScore = benchmarkReport(cleanDoc).score;

  const brokenDoc = makeDoc([
    makeSection(
      's1',
      '五、定序回归与潜在剖面检验',
      '有序 Logit 模型未开展平行线检验（OR = 2.10, p = 0.001）；潜在剖面 LPA 分类熵 Entropy = 0.62 仍强行硬分群；IPA 四象限直接按量表固定中点 3.0 分切分象限。',
    ),
    makeSection('s2', '六、建议与局限', '由街道办按季度考核改进率；样本外推存在边界。'),
  ]);

  const brokenBench = benchmarkReport(brokenDoc);
  const brokenAudit = auditOrdinalLpaIpaPitfalls(brokenDoc);
  assert.equal(brokenAudit.clean, false);
  assert.deepEqual(brokenAudit.failedIds, [
    'ordinalMissingParallelTest',
    'lpaLowEntropyOrTinyClass',
    'ipaCeilingCollapse',
  ]);
  assert.deepEqual(brokenAudit.failedBackendRuleIds, [
    'ordinal_logit_missing_parallel_test',
    'lpa_low_entropy_or_tiny_spurious_class',
    'ipa_self_stated_ceiling_collapse',
  ]);
  assert.ok(
    brokenBench.score < cleanScore,
    `Expected Wave 38 violations to penalize score (${cleanScore} -> ${brokenBench.score})`,
  );
});

test('CI-FE-43 [31] compliant ordinal Brant + high-Entropy LPA + derived IPA never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([
    makeSection('s1', '五、实证分析', '有效回收 520 份，有效回收率 94.5%，回归结果显著。'),
    makeSection('s2', '六、建议与局限', '由运营中心按月评估复购转化率；横截面外推存在局限。'),
  ]);
  const baseScore = benchmarkReport(baseDoc).score;

  const withCleanWave38 = structuredClone(baseDoc);
  withCleanWave38.report[0].body +=
    '\n有序 Logit 平行线检验 p_parallel = 0.51；潜在剖面 LPA 三分类 BIC 最优且 Entropy = 0.88（最小类 18.5%）；隐性衍生重要性 IPA 四象限清晰。';
  assert.equal(benchmarkReport(withCleanWave38).score, baseScore);
});

test('CI-FE-43 [32] auditOrdinalLpaIpaPitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  assert.deepEqual(
    auditOrdinalLpaIpaPitfalls('采用有序 Logit 估计满意度（OR = 1.94, p = 0.002），省略平行线检验。').failedIds,
    ['ordinalMissingParallelTest'],
  );
  assert.deepEqual(
    auditOrdinalLpaIpaPitfalls('潜在剖面 LPA 分类熵 Entropy = 0.66，最小类别占比仅为 1.9%，仍作为独立营销客群。').failedIds,
    ['lpaLowEntropyOrTinyClass'],
  );
  assert.deepEqual(
    auditOrdinalLpaIpaPitfalls('IPA 四象限主观重要性均值全部高于 4.55 分且未做均值中心化校准。').failedIds,
    ['ipaCeilingCollapse'],
  );
  assert.equal(
    auditOrdinalLpaIpaPitfalls(
      '有序 Logit 平行线 p_parallel = 0.41；潜在剖面 LPA Entropy = 0.85 且最小类 16%；隐性衍生重要性 IPA 双均值切分。',
    ).clean,
    true,
  );
});

test('CI-FE-43 [33] structured ResultSnapshot ordinal-parallel and latent-profile warnings are audited', () => {
  const badOrdSnap = makeDoc([makeSection('s1', '五、有序回归结果', '表 5-1 汇总参数。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-ord',
          title: '表 5-1 有序回归表',
          method: 'ordinal-parallel',
          classification: 'user_provided',
          headers: ['变量', '优势比 OR'],
          rows: [['适老口感', 2.15]],
          metrics: [],
          warnings: ['ORDINAL_PARALLEL_LINES_VIOLATED'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(badOrdSnap, 'ordinalMissingParallelTest').check.status, 'fail');

  const badLpaSnap = makeDoc([makeSection('s1', '四、潜剖面结果', '表 4-1 汇总拟合指标。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-lpa',
          title: '表 4-1 潜在剖面优选表',
          method: 'latent-profile',
          classification: 'user_provided',
          headers: ['类别数 K', 'BIC', 'Entropy'],
          rows: [[4, 3210.4, 0.69]],
          metrics: [],
          warnings: ['LPA_LOW_ENTROPY_SELECTED'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(badLpaSnap, 'lpaLowEntropyOrTinyClass').check.status, 'fail');
});

test('CI-FE-43 [34] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s-blk', '六、象限诊断', '诊断结论见下框。', [
      {
        id: 'b1',
        kind: 'callout',
        text: '构建 IPA 四象限矩阵时直接以五级量表固定中点 3.0 分切分象限，全部题项挤在第一象限。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'ipaCeilingCollapse').check.status, 'fail');
});

test('CI-FE-43 [35] abstract claims of unverified ordinal Logit or low-Entropy LPA are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究通过潜在剖面分析（LPA，Entropy = 0.63）将受访者硬划分为四类人群。\n关键词：潜在剖面；助餐服务；满意度',
    ),
    makeSection('s1', '一、引言', '聚焦社区养老助餐需求。'),
  ]);
  assert.equal(getBenchCheck(doc, 'lpaLowEntropyOrTinyClass').check.status, 'fail');
});

test('CI-FE-43 [36] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's-hint',
      '五、模型写作',
      '\u3010写作提示\u3011有序 Logit 切勿省略平行线检验；LPA 切勿在 Entropy = 0.65 或最小类别占比 2.0% 时硬编画像；IPA 切勿按固定中点 3.0 分切分象限。\n\n正式正文：采用分层抽样回收有效问卷 612 份。',
    ),
  ]);
  assert.equal(auditOrdinalLpaIpaPitfalls(doc).clean, true);
});

test('CI-FE-43 [37] Entropy = 0.80 and min-class = 5.0% exact thresholds pass while 0.79 and 4.9% fail', () => {
  const okBoundary = makeDoc([
    makeSection(
      's-ok',
      '四、潜在剖面优选',
      '潜在剖面 LPA 选定三剖面模型（BIC 最低，分类熵 Entropy = 0.80，最小类别占比为 5.0%）。',
    ),
  ]);
  assert.equal(getBenchCheck(okBoundary, 'lpaLowEntropyOrTinyClass').check.status, 'na');

  const failEnt79 = makeDoc([
    makeSection('s-f1', '四、潜在剖面优选', '潜在剖面 LPA 选定三剖面模型，分类熵 Entropy = 0.79，直接硬分群。'),
  ]);
  assert.equal(getBenchCheck(failEnt79, 'lpaLowEntropyOrTinyClass').check.status, 'fail');

  const failTiny49 = makeDoc([
    makeSection(
      's-f2',
      '四、潜在剖面优选',
      '潜在剖面 LPA 选定四剖面模型（Entropy = 0.84），其中第四剖面最小类别占比为 4.9%，单独刻画营销画像。',
    ),
  ]);
  assert.equal(getBenchCheck(failTiny49, 'lpaLowEntropyOrTinyClass').check.status, 'fail');
});

test('CI-FE-43 [38] p_parallel = 0.050 boundary passes while p_parallel = 0.049 without remedy fails', () => {
  const okP05 = makeDoc([
    makeSection(
      's-p05',
      '五、有序回归',
      '有序 Logit 模型平行线检验 p_parallel = 0.050，未拒绝等斜率假定（OR = 1.76, p = 0.003）。',
    ),
  ]);
  assert.equal(getBenchCheck(okP05, 'ordinalMissingParallelTest').check.status, 'na');

  const failP049 = makeDoc([
    makeSection(
      's-p049',
      '五、有序回归',
      '有序 Logit 模型平行线检验 p_parallel = 0.049，直接汇报单一累积优势比 OR = 1.76。',
    ),
  ]);
  assert.equal(getBenchCheck(failP049, 'ordinalMissingParallelTest').check.status, 'fail');
});

test('CI-FE-43 [39] auditOrdinalLpaIpaPitfalls handles sparse/undefined section bodies and missing block text safely', () => {
  const sparseDoc = {
    ...createEditorContent(),
    report: [
      { id: 's-sp', title: '五、分析', body: undefined, source: '', blocks: [{ id: 'b1', kind: 'chart', evidenceId: 'e1', valueColumn: 1 }] },
    ],
  };
  const audit = auditOrdinalLpaIpaPitfalls(sparseDoc);
  assert.equal(audit.clean, true);
  assert.equal(audit.checks.length, 3);
});

test('CI-FE-43 [40] adversarial brackets, raw bold, and zero-p tokens inside excerpts are stripped cleanly', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const dirtyDoc = makeDoc([
    makeSection(
      's-adv',
      '五、\u3010高阶诊断\u3011',
      `\u300c平行线遗漏\u300d采用 ${bold}有序 Logit${bold} 模型（${zeroP}）但省略平行线检验；${bold}潜在剖面 LPA${bold} 分类熵 Entropy = 0.61；${bold}IPA 四象限${bold} 直接按量表固定中点 3.0 分切分象限。`,
    ),
  ]);
  const audit = auditOrdinalLpaIpaPitfalls(dirtyDoc);
  assert.equal(audit.clean, false);
  assert.equal(audit.failedIds.length, 3);
  for (const chk of audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `adversarial:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `adversarial:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-43 [41] cross-stack parity: 3+ inline ceiling scores (> 4.30), SHAP derived IPA, and multi-K LPA selected column', () => {
  const inlineCeilingFail = makeDoc([
    makeSection(
      's-inline-ceil',
      '五、IPA 测度结果',
      'IPA 测度结果：食品安全重要度均值=4.72、价格实惠重要度均值=4.61、送餐准时重要度均值=4.53、菜单丰富重要度均值=4.41。',
    ),
  ]);
  assert.equal(getBenchCheck(inlineCeilingFail, 'ipaCeilingCollapse').check.status, 'fail');

  const shapDerivedOk = makeDoc([
    makeSection(
      's-shap-ok',
      '五、SHAP 衍生重要度象限',
      '鉴于受访者主观重要度普遍高于 4.6 分存在天花板堆积，本节改用 SHAP 衍生重要度替代主观打分构建 IPA 四象限矩阵。',
    ),
  ]);
  assert.equal(getBenchCheck(shapDerivedOk, 'ipaCeilingCollapse').check.status, 'na');

  const multiKLpaTableOk = makeDoc([makeSection('s-lpa-tbl', '四、潜在剖面对比', '表 4-2 汇总候选模型。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'res-lpa-cmp-ok',
          title: '表 4-2 LPA 候选类别数拟合对比',
          method: 'latent_profile',
          classification: 'user_provided',
          headers: ['类别数 K', 'BIC', 'Entropy', '最小类占比', '选定'],
          rows: [
            [2, 4120.5, 0.82, '34.0%', '否'],
            [3, 3985.2, 0.87, '16.4%', '是'],
            [4, 4010.8, 0.73, '2.9%', '否'],
          ],
          metrics: [],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(multiKLpaTableOk, 'lpaLowEntropyOrTinyClass').check.status, 'na');
});

test('CI-FE-43 [42] end-to-end grand-finals-insert ordinal_brant and latent_profile bundles pass benchmarkReport with zero false positives', async () => {
  const rows = [];
  const centers = [
    [1.4, 1.5, 1.3],
    [3.1, 3.0, 3.2],
    [4.7, 4.8, 4.6],
  ];
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 20; i++) {
      const jit1 = ((i % 5) - 2) * 0.08;
      const jit2 = (((i * 3) % 5) - 2) * 0.08;
      const jit3 = (((i * 7) % 5) - 2) * 0.08;
      const ind1 = centers[g][0] + jit1;
      const ind2 = centers[g][1] + jit2;
      const ind3 = centers[g][2] + jit3;
      const latentScore = 0.65 * ind1 + 0.55 * ind2 + ((i % 4) - 1.5) * 0.35;
      const ordY = latentScore < 2.2 ? 1 : latentScore < 3.4 ? 2 : latentScore < 4.6 ? 3 : 4;
      rows.push([
        String(ordY),
        ind1.toFixed(3),
        ind2.toFixed(3),
        ind3.toFixed(3),
      ]);
    }
  }
  const table = {
    headers: ['复购意愿等级', '适老口感评分', '计价透明评分', '配送准点评分'],
    rows,
  };
  const sourceMeta = { name: 'canteen_60.csv', hash: 'b'.repeat(64), simulated: false };

  const ordBundle = await computeAndBuildGrandFinalsBundle(
    { method: 'ordinal_brant', outcomeCol: 0, predictorCols: [1, 2] },
    table,
    sourceMeta,
  );
  const lpaBundle = await computeAndBuildGrandFinalsBundle(
    { method: 'latent_profile', indicatorCols: [1, 2, 3] },
    table,
    sourceMeta,
  );

  const insertText = (bundle) =>
    bundle.insert.items
      .filter((it) => it.kind === 'paragraph')
      .map((it) => it.text)
      .join('\n');

  const doc = makeDoc(
    [
      makeSection('s-ord', '五、有序回归与平行线核验', insertText(ordBundle)),
      makeSection('s-lpa', '六、潜在剖面模型优选', insertText(lpaBundle)),
    ],
    {
      quality: {
        findings: [],
        results: [ordBundle.snapshot, lpaBundle.snapshot],
      },
    },
  );

  const audit = auditOrdinalLpaIpaPitfalls(doc);
  assert.equal(audit.clean, true, `Unexpected false positive on real Wave 38 bundles: ${JSON.stringify(audit.checks)}`);
  for (const id of ORDINAL_LPA_IPA_IDS) {
    assert.equal(getBenchCheck(doc, id).check.status, 'na');
  }
});
