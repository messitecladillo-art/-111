import assert from 'node:assert/strict';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { buildDefenseRehearsalPack } from '../lib/defense-rehearsal-simulator.ts';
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
  PSYCHOMETRIC_SPATIAL_BACKEND_PARITY,
  PSYCHOMETRIC_SPATIAL_IDS,
  ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY,
  ROBUSTNESS_AND_REHEARSAL_IDS,
  ROBUSTNESS_AND_REHEARSAL_SPECS,
  ROBUSTNESS_REHEARSAL_BACKEND_PARITY,
  auditRobustnessAndRehearsalPitfalls,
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
// Group 1: Registry, 19-Rule Disjointness & 73/73 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-48 [01] ROBUSTNESS_AND_REHEARSAL_IDS freezes exact 3 Wave 40 red-team check IDs', () => {
  assert.deepEqual(ROBUSTNESS_AND_REHEARSAL_IDS, [
    'robustness_sensitivity_check_reported',
    'subgroup_interaction_no_cherry_picking',
    'defense_rehearsal_pacing_anchored',
  ]);
  assert.equal(ROBUSTNESS_AND_REHEARSAL_SPECS.length, 3);
});

test('CI-FE-48 [02] ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY locks 1:1 inverse mapping and 19-rule Waves 35-40 disjointness', () => {
  const expectedMap = {
    robustness_sensitivity_check_reported: 'unverified_robustness_claim',
    subgroup_interaction_no_cherry_picking: 'cherry_picked_subgroup_p_hacking',
    defense_rehearsal_pacing_anchored: 'overstuffed_roadshow_slide_wall_of_text',
  };
  assert.deepEqual(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY, expectedMap);
  assert.deepEqual(ROBUSTNESS_REHEARSAL_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(ROBUSTNESS_AND_REHEARSAL_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.robustness_sensitivity_check_reported.advisorId, 'modeling');
  assert.equal(byId.robustness_sensitivity_check_reported.dimension, 'analysis');
  assert.equal(byId.subgroup_interaction_no_cherry_picking.advisorId, 'modeling');
  assert.equal(byId.subgroup_interaction_no_cherry_picking.dimension, 'analysis');
  assert.equal(byId.defense_rehearsal_pacing_anchored.advisorId, 'delivery');
  assert.equal(byId.defense_rehearsal_pacing_anchored.dimension, 'structure');

  const all19Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
  ];
  const all19Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
    ...Object.values(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY),
  ];
  assert.equal(new Set(all19Ts).size, 19, 'Expected 19 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all19Py).size, 19, 'Expected 19 mutually disjoint backend red-team codes');
});

test('CI-FE-48 [03] all 3 Wave 40 robustness/subgroup/rehearsal specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of ROBUSTNESS_AND_REHEARSAL_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-48 [04] ADVISORS[].checks and benchmarkReport maintain >= 73 strict 1:1 bijection and >= 33 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 73, `Expected >= 73 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 33, `Expected >= 33 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 26);
  assert.ok((deliveryAdvisor?.checks.length ?? 0) >= 9);
  assert.ok(modelingAdvisor?.checks.includes('robustness_sensitivity_check_reported'));
  assert.ok(modelingAdvisor?.checks.includes('subgroup_interaction_no_cherry_picking'));
  assert.ok(deliveryAdvisor?.checks.includes('defense_rehearsal_pacing_anchored'));
  for (const id of ROBUSTNESS_AND_REHEARSAL_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-48 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or jargon', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-48 [06] all 4 rich-study.ts flagship exemplars (including all 40 slides) retain 100/100 score and zero Wave 40 flags', async () => {
  const exemplarTopics = [
    '城市老年人社区养老助餐可持续运营调查',
    '大学生生成式AI数字学习工具深度采纳调查',
    '非遗古镇沉浸式夜间文旅消费意愿与复游机制调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];

  for (const topic of exemplarTopics) {
    const pack = await buildRichDemoPack(topic);
    const bench = benchmarkReport(pack.report);
    assert.equal(bench.score, 100, `Expected exemplar "${topic}" to score 100/100, got ${bench.score}`);
    for (const id of ROBUSTNESS_AND_REHEARSAL_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditRobustnessAndRehearsalPitfalls(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: Rule 1 — robustness_sensitivity_check_reported (Tests 7-18)
// ============================================================================

test('CI-FE-48 [07] robustness_sensitivity_check_reported catches hollow boast "核心结论高度稳健" with zero sensitivity checks', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-hollow',
      '五、回归分析与稳健性讨论',
      '单一方程普通最小二乘回归表明价格感知正向影响复购意向（β = 0.34, p < 0.0001），这充分说明本研究核心结论高度稳健。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'robustness_sensitivity_check_reported');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /Oster|缩尾/u);
  assertPureAcademicDiagnostic(check.detail, 'rob-hollow');
});

test('CI-FE-48 [08] robustness_sensitivity_check_reported catches claiming immunity to omitted variables and outliers without verification', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-omitted',
      '五、实证结论',
      '基准估计结果完全不受遗漏变量偏误与极端值干扰，已通过全面稳健性检验。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'robustness_sensitivity_check_reported');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditRobustnessAndRehearsalPitfalls(doc).failedBackendRuleIds, [
    'unverified_robustness_claim',
  ]);
});

test('CI-FE-48 [09] robustness_sensitivity_check_reported catches explicit confession of omitting Winsorize or Oster checks', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-skip',
      '五、模型说明',
      '受篇幅所限本文未做缩尾处理与 Oster 遗漏变量边界检验，直接采信基准回归系数作为稳健结论。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'fail');
});

test('CI-FE-48 [10] robustness_sensitivity_check_reported catches Oster |δ*| < 1.00 spun as robust against omitted confounding', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-oster-spin',
      '六、Oster 未观测混淆检验',
      '基于 R_max = 1.3 R̃² 测算 Oster 击穿阈值 |δ*| = 0.42，证实核心结论高度稳健且不受未观测混淆变量影响。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'fail');
});

test('CI-FE-48 [11] robustness_sensitivity_check_reported catches structured oster-bounds ResultSnapshot with |δ*| < 1.00 spun as robust', () => {
  const doc = makeDoc(
    [
      makeSection(
        's-rob-tbl',
        '六、未观测混淆稳健性检验',
        '结合表 6-1 可见本研究核心结论高度稳健，不受遗漏变量干扰。',
      ),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'r-oster-bad',
            title: '表 6-1 Oster 未观测混淆偏误边界检验',
            method: 'oster-bounds',
            classification: 'user_provided',
            headers: ['核心变量', '基准 β̃', '偏误修正 β*', '击穿选择比 δ*'],
            rows: [['适老体验', 0.312, 0.041, 0.54]],
            metrics: [],
            warnings: ['OSTER_DELTA_BELOW_1'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'fail');
});

test('CI-FE-48 [12] robustness_sensitivity_check_reported exempts robustness claim backed by 1%-99% Winsorize and four-spec matrix', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-win-ok',
      '六、四规格稳健性检验',
      '为排除极端离群值与分布偏态干扰，依次执行 1%–99% 双侧缩尾（Winsorize）回归、剔除首尾极端作答耗时子样本复核及分位数中位数回归，四规格核心系数方向 100% 一致（均满足 p < 0.001），证实核心结论高度稳健。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'robustness_sensitivity_check_reported');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-48 [13] robustness_sensitivity_check_reported exempts omitted-variable robustness backed by Oster |δ*| >= 1.00', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-oster-ok',
      '六、Oster (2019) 遗漏变量偏误边界核验',
      '设定 R_max = min(1.0, 1.3 R̃²) = 0.681，计算得偏误修正系数区间 [0.248, 0.312] 不跨零，零效应击穿选择比阈值 |δ*| = 2.38 >= 1.00，表明未观测混淆需达到已观测控制变量解释力的 2.38 倍方能推翻基准效应，核心结论具有较强稳健性。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'na');
});

test('CI-FE-48 [14] robustness_sensitivity_check_reported exempts honest fragility acknowledgment when |δ*| < 1.00', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-honest',
      '六、敏感性边界与审慎讨论',
      'Oster 敏感性核算显示击穿阈值 |δ*| = 0.63 < 1.00，提示估计系数对潜在未观测混淆较为敏感、难以排除遗漏变量影响，故仅作横截面条件关联参考。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'na');
});

test('CI-FE-48 [15] robustness_sensitivity_check_reported exempts cross-chapter Winsorize/Oster verification supporting conclusion summary', () => {
  const doc = makeDoc([
    makeSection('s-m', '五、缩尾与替代模型检验', '经 1%–99% Winsorize 缩尾处理与替换因变量Ordered Probit 重估，效应保持一致。'),
    makeSection('s-c', '七、研究结论', '综合多模型对账可知本研究核心结论高度稳健。'),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'na');
});

test('CI-FE-48 [16] robustness_sensitivity_check_reported does NOT false-positive on HC3 robust standard errors or 稳健条件统计关联', () => {
  const doc = makeDoc([
    makeSection(
      's-hc3',
      '五、OLS 回归估计',
      '九自变量 OLS 回归采用 HC3 稳健标准误控制异方差，仅刻画稳健条件统计关联而非严格纵向因果。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'na');
});

test('CI-FE-48 [17] robustness_sensitivity_check_reported exempts negated methodological warnings and future research outlooks', () => {
  const doc = makeDoc([
    makeSection(
      's-rob-neg',
      '七、研究规范与展望',
      '学术写作严禁未做稳健性检验便空喊核心结论高度稳健；未来研究可补充面板工具变量与 Oster 遗漏变量边界检验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'na');
});

test('CI-FE-48 [18] robustness_sensitivity_check_reported routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-rob-bad', '五、实证结论', '本研究主效应高度稳健，完全不受遗漏变量偏误影响。'),
    makeSection('s-ok', '六、政策建议', '由民政科按季度考核。'),
  ]);
  const { bench } = getBenchCheck(doc, 'robustness_sensitivity_check_reported');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(advisorReading(modelingAdvisor, bench).issues.some((c) => c.id === 'robustness_sensitivity_check_reported'));
  assert.ok(
    sectionIssues(doc, 's-rob-bad', benchmarkReport).some(
      (x) => x.check.id === 'robustness_sensitivity_check_reported' && x.advisor.id === 'modeling',
    ),
  );
  assert.deepEqual(sectionIssues(doc, 's-ok', benchmarkReport), []);
});

// ============================================================================
// Group 3: Rule 2 — subgroup_interaction_no_cherry_picking (Tests 19-30)
// ============================================================================

test('CI-FE-48 [19] subgroup_interaction_no_cherry_picking catches explicitly reporting only the significant subgroup', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-cherry',
      '六、人群异质性分析',
      '分亚组回归中仅汇报统计显著的高频年轻女性子群估计结果（β = 0.42, p = 0.004）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /p_interaction|互补子群/u);
  assertPureAcademicDiagnostic(check.detail, 'sub-cherry');
});

test('CI-FE-48 [20] subgroup_interaction_no_cherry_picking catches hiding/omitting non-significant complementary subgroups', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-hide',
      '六、分样本异质性检验',
      '在分样本回归中突出展示了城区显著组，省略不显著的县域与农村对照子群以精简篇幅。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditRobustnessAndRehearsalPitfalls(doc).failedBackendRuleIds, [
    'cherry_picked_subgroup_p_hacking',
  ]);
});

test('CI-FE-48 [21] subgroup_interaction_no_cherry_picking catches explicit omission of cross-group interaction test', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-nointer',
      '六、亚组异质性分析',
      '分别对青年组与老年组执行独立回归但未做跨组交互项检验与似无相关 SUEST 检验，直接比较两组回归系数大小。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [22] subgroup_interaction_no_cherry_picking catches naive "Group A sig vs Group B non-sig => group difference" fallacy', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-naive',
      '六、城乡异质性回归',
      '分子群回归显示城区组价格透明度系数显著（p = 0.014），而县域组不显著（p = 0.186），表明城乡之间存在显著的异质性斜率差异。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [23] subgroup_interaction_no_cherry_picking catches spinning non-significant p_interaction >= 0.05 as significant heterogeneity', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-spin',
      '六、跨组交互检验',
      '青年组与长者组跨组交互项检验 p_interaction = 0.342，证实不同代际群体之间存在显著的组间斜率差异。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [24] subgroup_interaction_no_cherry_picking catches isolated single-subgroup heterogeneity boast without peer comparison', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-iso',
      '六、异质性分析',
      '异质性分析仅在高收入核心商圈样本中显著成立（β = 0.39, p = 0.008）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [25] subgroup_interaction_no_cherry_picking catches single-row structured subgroup ResultSnapshot lacking peers & interaction', () => {
  const doc = makeDoc([makeSection('s-sub-tbl', '六、分亚组估计', '见表 6-2。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-sub-1row',
          title: '表 6-2 异质性分亚组回归结果',
          method: 'subgroup-forest',
          classification: 'user_provided',
          headers: ['子群名称', '样本量 n', '回归系数 β', 'p 值'],
          rows: [['高学历青年组', 142, 0.38, '0.004']],
          metrics: [],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [26] subgroup_interaction_no_cherry_picking exempts full complementary subgroups with significant p_interaction < 0.05', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-clean',
      '六、代际与区域异质性及跨组交互检验',
      '并列汇报全子群估计：高龄独居组（n = 268，β = 0.44, 95% CI [0.31, 0.57]）与低龄合居组（n = 380，β = 0.19, 95% CI [0.08, 0.30]），全样本乘积跨组交互检验 p_interaction = 0.006 < 0.01，证实高龄独居长者对送餐准点率的边际敏感度显著更高。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-48 [27] subgroup_interaction_no_cherry_picking exempts honest null p_interaction reporting no significant group divergence', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-null-ok',
      '六、性别异质性核验',
      '男性子群（n = 310，β = 0.28）与女性子群（n = 338，β = 0.31）跨组交互项检验 p_interaction = 0.618 > 0.05，未发现显著组间斜率差异，不宜宣称性别结构性分化。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'na');
});

test('CI-FE-48 [28] subgroup_interaction_no_cherry_picking does NOT false-positive on questionnaire skip-logic eligible subsample', () => {
  const doc = makeDoc([
    makeSection(
      's-skip-ok',
      '五、体验者回归分析',
      '依据卷前跳题路由，在实际体验者子样本（n = 474）上纳入三项服务感知维度拟合多元线性回归。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'na');
});

test('CI-FE-48 [29] subgroup_interaction_no_cherry_picking exempts negated methodological warnings against subgroup p-hacking', () => {
  const doc = makeDoc([
    makeSection(
      's-sub-neg',
      '二、统计分析准则',
      '异质性分析严禁挑选显著子群报喜不报忧或忽略组间交互显著性检验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'na');
});

test('CI-FE-48 [30] subgroup_interaction_no_cherry_picking routes section-level violation to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s-sub-bad', '六、分群异质性', '分亚组回归仅展示统计显著的城市白领子群，省略不显著的其余子样本。'),
  ]);
  assert.ok(
    sectionIssues(doc, 's-sub-bad', benchmarkReport).some(
      (x) => x.check.id === 'subgroup_interaction_no_cherry_picking' && x.advisor.id === 'modeling',
    ),
  );
});

// ============================================================================
// Group 4: Rule 3 — defense_rehearsal_pacing_anchored (Tests 31-42)
// ============================================================================

test('CI-FE-48 [31] defense_rehearsal_pacing_anchored catches EditorContent.slides single slide exceeding > 280 visible net chars', () => {
  const overstuffedBody = `• 核心发现与政策含义详述：${'社区老年助餐服务可持续运营面临单客配送履约成本偏高与错峰补贴规则知晓度不足的双重现实瓶颈，问卷调查显示受访长者对热链餐品适老口感与透明计价存在迫切诉求（n=648, p<0.0001），'.repeat(4)}`;
  const doc = makeDoc([makeSection('s1', '一、引言', '聚焦社区助餐调查。')], {
    slides: [
      { id: 'sl-1', title: '社区养老助餐调查', body: '基于 648 份问卷的实证研究', aside: '', notes: '', layout: 'cover' },
      { id: 'sl-2', title: '核心实证发现', body: overstuffedBody, aside: 'n = 648', notes: '', layout: 'content' },
    ],
  });
  const { check } = getBenchCheck(doc, 'defense_rehearsal_pacing_anchored');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /280|文字墙/u);
  assertPureAcademicDiagnostic(check.detail, 'slide-over-280');
});

test('CI-FE-48 [32] defense_rehearsal_pacing_anchored catches EditorContent.slides unbulleted >= 200-char raw paragraph prose wall', () => {
  const proseWall =
    '本研究围绕城市社区养老助餐可持续运营瓶颈展开实地拦截与入户联合调查累计回收有效样本648份通过多元线性回归与潜在剖面模型系统检验餐品适老性计价透明度及配送准时率对老年居民复购意愿的条件关联效应并据此构建分级补贴与止损试点方案为民政部门提供扎实可靠的实证决策依据且持续跟踪复盘改善成效以进一步健全社区长者助餐长效服务保障运行机制实现政企社多元主体协同共治与银龄民生服务高质量可持续发展目标并在试点街道建立季度满意度抽样评估闭环与财政补贴动态退出调整机制确保助餐点长期收支平衡。';
  assert.ok(proseWall.length >= 200 && proseWall.length <= 280);
  const doc = makeDoc([makeSection('s1', '一、引言', '聚焦社区助餐调查。')], {
    slides: [
      { id: 'sl-1', title: '封面', body: '调查汇报', aside: '', notes: '', layout: 'cover' },
      { id: 'sl-2', title: '研究总览', body: proseWall, aside: '', notes: '', layout: 'content' },
    ],
  });
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [33] defense_rehearsal_pacing_anchored catches EditorContent.slides slide with estimatedCpm > 260 overload', () => {
  const doc = makeDoc([makeSection('s1', '一、引言', '聚焦社区助餐调查。')], {
    slides: [
      { id: 'sl-1', title: '封面', body: '648 份问卷实证', aside: '', notes: '', layout: 'cover' },
      {
        id: 'sl-2',
        title: '回归模型核心发现',
        body: '• 适老口感 β = 0.38（p < 0.0001）\n• 规则透明 β = 0.29（p < 0.001）',
        aside: 'n = 648',
        notes: '超长口播稿',
        layout: 'content',
        estimatedCpm: 295,
      },
    ],
  });
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [34] defense_rehearsal_pacing_anchored catches authored 4+ slide deck with empirical slide lacking any quantitative digits', () => {
  const doc = makeDoc([makeSection('s1', '一、引言', '聚焦社区助餐调查。')], {
    slides: [
      { id: 'sl-1', title: '封面：社区助餐调查', body: '全国总决赛路演汇报', aside: '', notes: '', layout: 'cover' },
      { id: 'sl-2', title: '抽样设计与样本分布', body: '• 三阶段分层抽样有效回收 648 份\n• 有效回收率达 94.6%', aside: '', notes: '', layout: 'content' },
      {
        id: 'sl-3',
        title: '实证回归模型核心结果',
        body: '• 服务态度与餐品品质对居民就餐意愿具有明显正向促进作用\n• 运营规范透明程度同样发挥重要积极支持作用',
        aside: '',
        notes: '',
        layout: 'content',
      },
      { id: 'sl-4', title: '试点对策与止损线', body: '• 30 天平行试点提升 10%\n• 单客补贴上限 2.5 元', aside: '', notes: '', layout: 'content' },
    ],
  });
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [35] defense_rehearsal_pacing_anchored catches prose confessing to copy-pasting paragraphs onto PPT slides (> 250 chars)', () => {
  const doc = makeDoc([
    makeSection(
      's-ppt-wall',
      '八、路演幻灯片编排说明',
      '答辩 PPT 单页直接整段粘贴报告正文段落，单页幻灯片字数高达 360 字以展示全部推导细节。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'defense_rehearsal_pacing_anchored');
  assert.equal(check.status, 'fail');
  assert.deepEqual(auditRobustnessAndRehearsalPitfalls(doc).failedBackendRuleIds, [
    'overstuffed_roadshow_slide_wall_of_text',
  ]);
});

test('CI-FE-48 [36] defense_rehearsal_pacing_anchored catches rehearsal speaking speed > 260 CPM or total duration > 600s', () => {
  const fastDoc = makeDoc([
    makeSection(
      's-fast',
      '八、现场陈述排练记录',
      '按当前逐页讲稿测算口播语速高达 288 字/分钟，合计陈述总时长达 740 秒，远超赛制时限。',
    ),
  ]);
  assert.equal(getBenchCheck(fastDoc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [37] defense_rehearsal_pacing_anchored catches structured defense-rehearsal ResultSnapshot with > 250 chars or > 260 CPM', () => {
  const doc = makeDoc([makeSection('s1', '八、路演配速核验', '表 8-1 汇总 10 页路演配速。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-reh-bad',
          title: '表 8-1 总决赛 10 页路演 600 秒配速诊断表',
          method: 'defense-rehearsal',
          classification: 'user_provided',
          headers: ['页码', '模块', '单页字数', '语速(字/分钟)'],
          rows: [
            [1, '破题立意', 68, 220],
            [5, '核心实证模型', 312, 285],
          ],
          metrics: [],
          warnings: ['CPM_TOO_FAST'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [38] defense_rehearsal_pacing_anchored catches inline Slide 1..3 blocks lacking quantitative anchors', () => {
  const doc = makeDoc([
    makeSection(
      's-inline-slides',
      '八、路演分镜大纲',
      [
        '第 2 页 PPT：围绕老年群体助餐需求开展多维度问卷调查与实地深度访谈，全面摸清社区食堂运营现状与服务痛点短板。',
        '第 3 页 PPT：构建多因子潜变量结构模型与客群细分画像体系，证实餐品品质与服务响应具有积极正向关联并提出改进策略。',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [39] defense_rehearsal_pacing_anchored safely ignores createEditorContent() default 3 placeholder slides', () => {
  const defaultDoc = createEditorContent();
  const { check } = getBenchCheck(defaultDoc, 'defense_rehearsal_pacing_anchored');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '正文未涉及。');
});

test('CI-FE-48 [40] defense_rehearsal_pacing_anchored exempts concise bulleted 600s roadshow deck (210-240 CPM) anchored with statistics', () => {
  const doc = makeDoc(
    [
      makeSection(
        's-reh-ok',
        '八、总决赛 10 分钟陈述配速核验',
        '10 页路演幻灯片陈述总时长严格锁定 600 秒，逐页讲稿语速稳定在 224 字/分钟舒适区，每页控制在 90–140 字并锚定样本量与效应量。',
      ),
    ],
    {
      slides: [
        { id: 'sl-1', title: '银龄餐桌的可持续密码', body: '基于 648 份分层抽样问卷的实证研究', aside: '', notes: '', layout: 'cover' },
        { id: 'sl-2', title: '抽样设计与数据质控', body: '• 三阶段 PPS 抽样 n = 648（Deff = 1.36）\n• 有效回收率 94.6%，游程检验 p = 0.42', aside: '', notes: '', layout: 'content', estimatedCpm: 222 },
        { id: 'sl-3', title: '实证机制与 Oster 稳健性', body: '• 适老口感 β = 0.38（p < 0.0001）\n• Oster |δ*| = 2.34 >= 1.00，四规格方向 100% 一致', aside: '', notes: '', layout: 'content', estimatedCpm: 228 },
        { id: 'sl-4', title: '30 天平行试点与止损红线', body: '• 价格敏感组错峰券预期复购提升 8%–12%\n• 单客成本 <= 2.5 元，ROI < 1.15 即止损', aside: '', notes: '', layout: 'content', estimatedCpm: 218 },
        { id: 'sl-5', title: '致谢与敬请评委批评指正', body: '匿名调研课题组汇报完毕', aside: '', notes: '', layout: 'content' },
      ],
    },
  );
  const { check } = getBenchCheck(doc, 'defense_rehearsal_pacing_anchored');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-48 [41] defense_rehearsal_pacing_anchored exempts negated slide-design warnings against text walls and speeding', () => {
  const doc = makeDoc([
    makeSection(
      's-reh-neg',
      '八、答辩准备规范',
      '路演幻灯片严禁堆砌超长文字墙或缺失量化锚点，口播演练切忌超速抢词或超时。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'defense_rehearsal_pacing_anchored').check.status, 'na');
});

test('CI-FE-48 [42] defense_rehearsal_pacing_anchored routes section-level violation to delivery advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-reh-bad', '八、路演陈述排练', '答辩 PPT 单页字数高达 340 字且讲稿语速达 292 字/分钟。'),
  ]);
  const { bench } = getBenchCheck(doc, 'defense_rehearsal_pacing_anchored');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok(advisorReading(deliveryAdvisor, bench).issues.some((c) => c.id === 'defense_rehearsal_pacing_anchored'));
  assert.ok(
    sectionIssues(doc, 's-reh-bad', benchmarkReport).some(
      (x) => x.check.id === 'defense_rehearsal_pacing_anchored' && x.advisor.id === 'delivery',
    ),
  );
});

// ============================================================================
// Group 5: Multi-Fault Scoring, 19-Rule Matrix, Boundaries & Hygiene (Tests 43-52)
// ============================================================================

test('CI-FE-48 [43] simultaneous violation of all 3 Wave 40 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection(
      's1',
      '六、稳健性与异质性检验',
      '经 1%–99% 缩尾与 Oster |δ*| = 2.15 核验结论稳健；全子群并列汇报且跨组交互 p_interaction = 0.009。',
    ),
    makeSection('s2', '七、建议与局限', '由民政科执行季度复核；横截面外推存在局限。'),
  ]);
  const cleanScore = benchmarkReport(cleanDoc).score;

  const brokenDoc = makeDoc([
    makeSection(
      's1',
      '六、稳健性与异质性检验',
      '本研究未做稳健性检验但核心结论高度稳健；分亚组回归仅展示统计显著的城区青年子群，省略不显著的其余子群。',
    ),
    makeSection(
      's2',
      '七、建议、局限与路演说明',
      '由民政科执行季度复核；横截面外推存在局限。路演 PPT 单页直接整段粘贴正文，单页字数高达 330 字。',
    ),
  ]);

  const brokenBench = benchmarkReport(brokenDoc);
  const brokenAudit = auditRobustnessAndRehearsalPitfalls(brokenDoc);
  assert.equal(brokenAudit.clean, false);
  assert.deepEqual(brokenAudit.failedIds, [
    'robustness_sensitivity_check_reported',
    'subgroup_interaction_no_cherry_picking',
    'defense_rehearsal_pacing_anchored',
  ]);
  assert.deepEqual(brokenAudit.failedBackendRuleIds, [
    'unverified_robustness_claim',
    'cherry_picked_subgroup_p_hacking',
    'overstuffed_roadshow_slide_wall_of_text',
  ]);
  assert.ok(
    brokenBench.score < cleanScore,
    `Expected Wave 40 violations to penalize score (${cleanScore} -> ${brokenBench.score})`,
  );
});

test('CI-FE-48 [44] compliant Oster/Winsorize + full subgroup p_interaction + anchored 600s slides never inflate benchmark score', () => {
  const baseDoc = makeDoc([
    makeSection('s1', '五、实证检验', '有效回收 648 份，有效回收率 94.6%，回归显著。'),
    makeSection('s2', '六、建议与局限', '由街道办按季度复核转化率；横截面外推存在局限。'),
  ]);
  const baseScore = benchmarkReport(baseDoc).score;

  const withCleanWave40 = structuredClone(baseDoc);
  withCleanWave40.report[0].body +=
    '\n经 1%–99% Winsorize 缩尾与 Oster |δ*| = 2.41 >= 1.00 核验结论稳健；全子群并列汇报且跨组交互 p_interaction = 0.007；10 页路演配速锁定 600 秒（225 字/分钟）。';
  assert.equal(benchmarkReport(withCleanWave40).score, baseScore);
});

test('CI-FE-48 [45] auditRobustnessAndRehearsalPitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  assert.deepEqual(
    auditRobustnessAndRehearsalPitfalls('本模型未做缩尾处理与 Oster 检验，但核心结论高度稳健。').failedIds,
    ['robustness_sensitivity_check_reported'],
  );
  assert.deepEqual(
    auditRobustnessAndRehearsalPitfalls('异质性分析仅汇报统计显著的高收入子群，省略不显著的低收入子群。').failedIds,
    ['subgroup_interaction_no_cherry_picking'],
  );
  assert.deepEqual(
    auditRobustnessAndRehearsalPitfalls('路演 PPT 单页字数高达 320 字且讲稿语速高达 290 字/分钟。').failedIds,
    ['defense_rehearsal_pacing_anchored'],
  );
  assert.equal(
    auditRobustnessAndRehearsalPitfalls(
      '1%–99% Winsorize 缩尾与 Oster |δ*| = 2.18 核验稳健；全子群并列汇报 p_interaction = 0.012；10 页路演 600 秒语速 220 字/分钟。',
    ).clean,
    true,
  );
});

test('CI-FE-48 [46] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s-blk', '六、异质性小结', '核心结论见提示框。', [
      {
        id: 'b1',
        kind: 'callout',
        text: '分样本异质性回归中仅保留显著的年轻受访者子群，隐去不显著的中老年对照子群。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [47] abstract claims of unverified robustness or subgroup cherry-picking are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究核心结论高度稳健且完全不受遗漏变量干扰；分亚组回归仅展示显著的城区样本。\n关键词：社区商业；异质性；稳健性',
    ),
    makeSection('s1', '一、引言', '聚焦社区消费提质。'),
  ]);
  assert.equal(getBenchCheck(doc, 'robustness_sensitivity_check_reported').check.status, 'fail');
  assert.equal(getBenchCheck(doc, 'subgroup_interaction_no_cherry_picking').check.status, 'fail');
});

test('CI-FE-48 [48] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's-hint',
      '六、稳健性与路演指南',
      '\u3010写作提示\u3011切勿未做缩尾处理便宣称核心结论高度稳健；切勿仅汇报显著的单一子群；切勿在 PPT 单页字数高达 350 字。\n\n正式正文：采用三阶段分层抽样回收有效问卷 648 份。',
    ),
  ]);
  assert.equal(auditRobustnessAndRehearsalPitfalls(doc).clean, true);
});

test('CI-FE-48 [49] bibliography references citing Oster (2019), Winsorize, subgroup p-hacking, or PPT papers never trigger false positives', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '围绕社区养老助餐开展调查 [1,2]。'),
    makeSection(
      's-ref',
      '参考文献',
      '[1] Oster E. Unobservable Selection and Coefficient Stability: Theory and Evidence[J]. JBES, 2019.\n[2] 王五. 异质性分析仅汇报显著子群与路演 PPT 单页字数超过 300 字误区辨析[J]. 统计研究, 2025.',
    ),
  ]);
  assert.equal(auditRobustnessAndRehearsalPitfalls(doc).clean, true);
});

test('CI-FE-48 [50] exact boundary checks: |δ*| = 1.00, visLen = 280, Cpm = 260, 600s pass while 0.99, 281, 261, 630s fail', () => {
  const okBounds = makeDoc(
    [
      makeSection(
        's-ok',
        '六、边界核验与路演配速',
        'Oster 击穿阈值 |δ*| = 1.00 达稳健安全线，核心结论高度稳健；10 页路演陈述总时长 = 600 秒，讲稿语速 = 260 字/分钟。',
      ),
    ],
    {
      slides: [
        { id: 'sl-1', title: '封面', body: '648 份样本研究', aside: '', notes: '', layout: 'cover' },
        {
          id: 'sl-2',
          title: '实证结果',
          body: `• 样本量 648\n• ${'稳'.repeat(272)}`, // 6 + 272 = 278 <= 280 visible chars
          aside: '',
          notes: '',
          layout: 'content',
          estimatedCpm: 260,
        },
      ],
    },
  );
  assert.equal(auditRobustnessAndRehearsalPitfalls(okBounds).clean, true);

  const failDelta99 = makeDoc([
    makeSection('s-fd', '六、Oster 检验', 'Oster 击穿阈值 |δ*| = 0.99，证实核心结论高度稳健且不受遗漏变量干扰。'),
  ]);
  assert.equal(getBenchCheck(failDelta99, 'robustness_sensitivity_check_reported').check.status, 'fail');

  const failVis281 = makeDoc([makeSection('s1', '一、引言', '助餐研究。')], {
    slides: [
      { id: 'sl-1', title: '封面', body: '648 份样本', aside: '', notes: '', layout: 'cover' },
      { id: 'sl-2', title: '实证', body: `• 648\n• ${'稳'.repeat(278)}`, aside: '', notes: '', layout: 'content' }, // 3 + 278 = 281 > 280
    ],
  });
  assert.equal(getBenchCheck(failVis281, 'defense_rehearsal_pacing_anchored').check.status, 'fail');

  const failCpm261 = makeDoc([
    makeSection('s-fc', '八、路演配速', '第 4 页讲稿语速 = 261 字/分钟，陈述总时长 = 630 秒。'),
  ]);
  assert.equal(getBenchCheck(failCpm261, 'defense_rehearsal_pacing_anchored').check.status, 'fail');
});

test('CI-FE-48 [51] auditRobustnessAndRehearsalPitfalls handles sparse/undefined bodies, corrupt slides, and malformed results safely', () => {
  const weirdDoc = {
    ...createEditorContent(),
    report: [{ id: 's-sp', title: '六、分析', body: undefined, source: '' }],
    slides: [null, { id: 'sl-x', title: undefined, body: undefined, estimatedCpm: true }],
    quality: {
      findings: [],
      results: [
        { method: 'oster-bounds', headers: ['击穿选择比 δ*'], rows: [[null], [true], ['n/a']] },
        { method: 'defense-rehearsal', headers: ['单页字数', '语速'], rows: [[false, null]] },
      ],
    },
  };
  const audit = auditRobustnessAndRehearsalPitfalls(weirdDoc);
  assert.equal(audit.clean, true);
  assert.equal(audit.checks.length, 3);
});

test('CI-FE-48 [52] full 19-rule Waves 35-40 compound red-team trigger + adversarial diagnostic hygiene lock', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const megaDoc = makeDoc([
    makeSection(
      's-orphan',
      '二、微博爬虫与高频词云',
      '爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。',
    ),
    makeSection(
      's-stuff',
      '三、抽样与原始问卷堆砌',
      '分层抽样（Deff=1.36，n=648）：\nQ1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。',
    ),
    makeSection(
      's-models',
      '四、\u3010综合模型分析\u3011',
      [
        `四因子验证性因子分析测得潜变量 AVE=0.39 且 HTMT 高达 0.94（${zeroP}），仍直接拟合结构方程路径；`,
        '各街道助餐满意度呈现强烈空间溢出效应，但未进行 Moran’s I 空间自相关检验；',
        '潜在剖面分析（LPA）选定 K=4，Entropy=0.69 且最小剖面占比仅为 2.2%，划分为“刚需高频依赖型”与“价格敏感观望型”；',
        '针对五级定序复购因变量构建有序 Logit 模型，未进行平行线检验；',
        'IPA 四象限中各项主观重要度均值均高于 4.55 分，未采用衍生重要度；',
        'fsQCA 组态 S1 原始一致性为 0.65、PRI=0.38，构成充分组态；',
        '倾向得分匹配（PSM）彻底消除了全部内生性；',
        'KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；',
        '联合分析要求每位受访者连续评估 22 张正交轮廓卡；',
        '调节效应未做均值中心化且 VIF=20.8；',
        '基于单期横截面问卷硬套双重差分 DID 模型；',
        `\u300c稳健性失真\u300d未做缩尾与 Oster 检验但宣称${bold}核心结论高度稳健${bold}；`,
        `分亚组异质性回归${bold}仅汇报统计显著${bold}的城区青年子群，省略不显著的其余子样本。`,
      ].join('\n'),
    ),
    makeSection(
      's-act',
      '五、宏观对策与路演说明',
      `建议政府加大补贴，零成本投入即可实现 100% 顾客满意度与营收翻倍；路演 PPT ${bold}单页字数高达 340 字${bold}且语速达 295 字/分钟。`,
    ),
  ]);

  const bench = benchmarkReport(megaDoc);
  const all19Ids = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
  ];
  assert.equal(all19Ids.length, 19);
  for (const id of all19Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing ${id}`);
    assert.equal(chk.status, 'fail', `Expected ${id} to fail on 19-rule compound document, got ${chk.status}`);
    assertPureAcademicDiagnostic(chk.detail, `compound19:${id}:detail`);
  }

  const w40Audit = auditRobustnessAndRehearsalPitfalls(megaDoc);
  for (const chk of w40Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w40:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w40:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-48 [53] end-to-end grand-finals-insert oster_sensitivity_bounds and winsorize_subsample_robustness bundles pass benchmarkReport cleanly', async () => {
  const rows = [];
  for (let i = 0; i < 60; i++) {
    const x = 1.5 + (i % 7) * 0.55 + ((i * 3) % 5 - 2) * 0.08;
    const c1 = 2.0 + ((i * 5) % 6) * 0.42;
    const c2 = i % 2;
    const dur = 180 + (i % 10) * 25;
    const noise = ((i * 7) % 5 - 2) * 0.14;
    const y = 0.8 + 0.68 * x + 0.25 * c1 + 0.18 * c2 + noise;
    rows.push([x.toFixed(3), y.toFixed(3), c1.toFixed(3), String(c2), String(dur)]);
  }
  const table = {
    headers: ['规则透明感知', '持续复购倾向', '总体健康评分', '城区居住标识', '作答耗时秒数'],
    rows,
  };
  const sourceMeta = { name: 'oster_winsor_60.csv', hash: 'd'.repeat(64), simulated: false };

  const osterBundle = await computeAndBuildGrandFinalsBundle(
    {
      method: 'oster_sensitivity_bounds',
      predictorCol: 0,
      outcomeCol: 1,
      controlCols: [2, 3],
    },
    table,
    sourceMeta,
  );
  const winBundle = await computeAndBuildGrandFinalsBundle(
    {
      method: 'winsorize_subsample_robustness',
      predictorCol: 0,
      outcomeCol: 1,
      controlCols: [2, 3],
      durationCol: 4,
    },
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
      makeSection('s-ost', '六、Oster 未观测混淆偏误边界检验', insertText(osterBundle)),
      makeSection('s-win', '七、四规格双侧缩尾稳健性检验', `${insertText(winBundle)}\n综合验证表明核心结论高度稳健。`),
    ],
    {
      quality: {
        findings: [],
        results: [osterBundle.snapshot, winBundle.snapshot],
      },
    },
  );

  const audit = auditRobustnessAndRehearsalPitfalls(doc);
  assert.equal(audit.clean, true, `Unexpected false positive on Wave 40 bundles: ${JSON.stringify(audit.checks)}`);
  for (const id of ROBUSTNESS_AND_REHEARSAL_IDS) {
    assert.equal(getBenchCheck(doc, id).check.status, 'na');
  }
});

test('CI-FE-48 [54] end-to-end buildDefenseRehearsalPack golden 600s pack passes defense_rehearsal_pacing_anchored with zero false positives', async () => {
  const pack = await buildRichDemoPack('城市老年人社区养老助餐可持续运营调查');
  const rehearsal = buildDefenseRehearsalPack(pack.report);
  assert.equal(rehearsal.totalAllocatedSeconds, 600);
  assert.equal(rehearsal.pacingSummary.pacingReady, true);

  const docWithRehearsal = {
    ...pack.report,
    defenseRehearsal: rehearsal,
  };
  const audit = auditRobustnessAndRehearsalPitfalls(docWithRehearsal);
  assert.equal(audit.clean, true);
  assert.equal(getBenchCheck(docWithRehearsal, 'defense_rehearsal_pacing_anchored').check.status, 'na');
});
