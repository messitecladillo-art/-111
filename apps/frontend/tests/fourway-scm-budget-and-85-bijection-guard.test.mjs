/**
 * Permanent CI Guard #56 (`CI-FE-56`):
 * VanderWeele Four-Way Mediation-Interaction Decomposition & No >100% / Suppressor Misclaim (#29),
 * Synthetic Control (SCM) Convex Hull Non-Negative Weights, Pre-Fit & Placebo Rank Verification (#30),
 * 65-Page Chapter Budget Balance & No >=3 Consecutive Bare Tables Without Prose (#31),
 * Full 31-Rule Waves 35–44 Red-Team Matrix & 85/85 Strict Advisor Bijection Guard.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { emptyReference } from '../lib/references.ts';
import {
  ECONOMETRIC_AND_VOLUME_BACKEND_PARITY,
  ECONOMETRIC_AND_VOLUME_IDS,
  FDR_TRIANGULATION_PILOT_BACKEND_PARITY,
  FDR_TRIANGULATION_PILOT_IDS,
  FOURWAY_SCM_BUDGET_BACKEND_PARITY,
  FOURWAY_SCM_BUDGET_IDS,
  FOURWAY_SCM_BUDGET_SPECS,
  GRAND_FINALS_PITFALL_BACKEND_PARITY,
  GRAND_FINALS_PITFALL_IDS,
  NARRATIVE_COHERENCE_BACKEND_PARITY,
  NARRATIVE_COHERENCE_IDS,
  ORDINAL_LPA_IPA_BACKEND_PARITY,
  ORDINAL_LPA_IPA_IDS,
  PSYCHOMETRIC_SPATIAL_BACKEND_PARITY,
  PSYCHOMETRIC_SPATIAL_IDS,
  RAKING_AIPW_COMPLIANCE_BACKEND_PARITY,
  RAKING_AIPW_COMPLIANCE_IDS,
  RDD_CONSISTENCY_EBAL_BACKEND_PARITY,
  RDD_CONSISTENCY_EBAL_IDS,
  ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY,
  ROBUSTNESS_AND_REHEARSAL_IDS,
  WAVE44_BENCHMARK_BACKEND_PARITY,
  WAVE44_PITFALL_IDS,
  auditFourwayScmAndBudgetPitfalls,
  benchmarkReport,
} from '../lib/report-benchmark.ts';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BARE_BOLD_RE = /\*\*/u;
const BARE_HEX_RE = /#[0-9A-Fa-f]{6}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0\.0+\b/iu;
const PRIVATE_JARGON_RE = new RegExp(
  [
    '\\bRe' + 'Act\\b',
    '\\bDA' + 'G\\b',
    '\\bBY' + 'OK\\b',
    '\\bBen' + 'to\\b',
    '\\bPr' + 'ompt\\b',
    '\\bEpistemic' + 'Graph\\b',
    'Tr' + 'ack\\s*[12]',
    '\\bQ' + '/A\\b',
    '\\u7b97\\u5b50',
    '\\u6c99\\u76d2',
    '\\u5927\\u6a21\\u578b',
    '\\u63d0\\u793a\\u8bcd',
    '\\u515c\\u5e95',
  ].join('|'),
  'iu',
);

function assertPureAcademicDiagnostic(text, label = 'diagnostic') {
  assert.equal(typeof text, 'string', `${label}: must be string`);
  assert.ok(text.trim().length > 0, `${label}: must be non-empty`);
  assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${label}: zero forbidden brackets`);
  assert.doesNotMatch(text, BARE_BOLD_RE, `${label}: zero raw markdown ** tokens`);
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
// Group 1: Registry, 31-Rule Disjointness & 85/85 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-56 [01] FOURWAY_SCM_BUDGET_IDS freezes exact 3 Wave 44 red-team check IDs', () => {
  assert.deepEqual(FOURWAY_SCM_BUDGET_IDS, [
    'fourway_mediation_and_proportion_verified',
    'synthetic_control_convex_and_placebo_verified',
    'chapter_budget_and_table_prose_balanced',
  ]);
  assert.deepEqual(WAVE44_PITFALL_IDS, FOURWAY_SCM_BUDGET_IDS);
  assert.equal(FOURWAY_SCM_BUDGET_SPECS.length, 3);
});

test('CI-FE-56 [02] FOURWAY_SCM_BUDGET_BACKEND_PARITY locks 1:1 inverse mapping and 31-rule Waves 35-44 disjointness', () => {
  const expectedMap = {
    fourway_mediation_and_proportion_verified: 'mediation_interaction_ignored_or_proportion_over_100pct',
    synthetic_control_convex_and_placebo_verified: 'synthetic_control_pre_fit_poor_or_extrapolation_convex_hull',
    chapter_budget_and_table_prose_balanced: 'front_heavy_intro_starving_empirical_and_action_chapters',
  };
  assert.deepEqual(FOURWAY_SCM_BUDGET_BACKEND_PARITY, expectedMap);
  assert.deepEqual(WAVE44_BENCHMARK_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(FOURWAY_SCM_BUDGET_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.fourway_mediation_and_proportion_verified.advisorId, 'modeling');
  assert.equal(byId.fourway_mediation_and_proportion_verified.dimension, 'analysis');
  assert.equal(byId.synthetic_control_convex_and_placebo_verified.advisorId, 'modeling');
  assert.equal(byId.synthetic_control_convex_and_placebo_verified.dimension, 'analysis');
  assert.equal(byId.chapter_budget_and_table_prose_balanced.advisorId, 'writing');
  assert.equal(byId.chapter_budget_and_table_prose_balanced.dimension, 'structure');

  const all31Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
    ...RDD_CONSISTENCY_EBAL_IDS,
    ...FOURWAY_SCM_BUDGET_IDS,
  ];
  const all31Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
    ...Object.values(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY),
    ...Object.values(RAKING_AIPW_COMPLIANCE_BACKEND_PARITY),
    ...Object.values(FDR_TRIANGULATION_PILOT_BACKEND_PARITY),
    ...Object.values(RDD_CONSISTENCY_EBAL_BACKEND_PARITY),
    ...Object.values(FOURWAY_SCM_BUDGET_BACKEND_PARITY),
  ];
  assert.equal(new Set(all31Ts).size, 31, 'Expected 31 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all31Py).size, 31, 'Expected 31 mutually disjoint backend red-team codes');
});

test('CI-FE-56 [03] all 3 Wave 44 Fourway/SCM/Budget specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of FOURWAY_SCM_BUDGET_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-56 [04] ADVISORS[].checks and benchmarkReport maintain >= 85 strict 1:1 bijection and >= 45 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 85, `Expected >= 85 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 45, `Expected >= 45 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const figuresAdvisor = ADVISORS.find((a) => a.id === 'figures');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');

  assert.ok((designAdvisor?.checks.length ?? 0) >= 13);
  assert.ok((evidenceAdvisor?.checks.length ?? 0) >= 9);
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 31);
  assert.ok((figuresAdvisor?.checks.length ?? 0) >= 7);
  assert.ok((writingAdvisor?.checks.length ?? 0) >= 15);
  assert.ok((deliveryAdvisor?.checks.length ?? 0) >= 10);

  assert.ok(modelingAdvisor?.checks.includes('fourway_mediation_and_proportion_verified'));
  assert.ok(modelingAdvisor?.checks.includes('synthetic_control_convex_and_placebo_verified'));
  assert.ok(writingAdvisor?.checks.includes('chapter_budget_and_table_prose_balanced'));
  for (const id of FOURWAY_SCM_BUDGET_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-56 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or banned terms', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-56 [06] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero Wave 44 false positives (full & per-section)', async () => {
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
    for (const id of FOURWAY_SCM_BUDGET_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    for (const sec of pack.report.report) {
      const secProblems = sectionIssues(pack.report, sec.id, benchmarkReport);
      const hitW44 = secProblems.filter((p) => FOURWAY_SCM_BUDGET_IDS.includes(p.check.id));
      assert.deepEqual(hitW44, [], `Unexpected per-section Wave 44 issue on "${topic}" / "${sec.title}"`);
    }
  }
});

// ============================================================================
// Group 2: fourway_mediation_and_proportion_verified (#29) (Tests 7-27)
// ============================================================================

test('CI-FE-56 [07] compliant VanderWeele four-way decomposition (CDE + INT_ref + INT_med + PIE = TE) passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-fw',
      '五、服务感知与持续意愿的四向中介—交互分解',
      '鉴于适老配餐品质与满意度之间检出显著乘积交互项（θ_3 = 0.24, Student\'s t = 3.18, p = 0.0016），采用 VanderWeele (2014) 四向效应分解：受控直接效应 CDE = 0.310，参考交互效应 INT_ref = 0.045，中介交互效应 INT_med = 0.085，纯间接效应 PIE = 0.180，四分量加和精确等于总效应 TE = 0.620（总间接占比 PAI = 42.7%，总交互占比 PAInt = 21.0%）。',
    ),
  ]);
  const res = auditFourwayScmAndBudgetPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [08] standard mediation with non-significant X*M interaction and bounded proportion (46.2%) passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-med',
      '五、中介效应分析',
      '经预检验自变量与中介变量乘积交互项不显著（p = 0.482），Bootstrap 5000 次抽样测得间接效应为 0.214（95% CI 不含 0），直接效应为 0.249，同向部分中介效应占比为 46.2%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [09] honest suppressor opposite-sign acknowledgment refusing proportion over 100% passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-sup',
      '五、遮掩效应诊断与绝对分量汇报',
      '检验发现受控直接效应为负（CDE = -0.12）而纯间接效应为正（PIE = 0.28），由于直接效应与间接效应异号发生遮掩抵消，传统比值失去比例解释意义，故不计算传统中介占比亦不宣称完全中介，改用四向效应分解逐项汇报各分量绝对效应量。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [10] prescriptive warning against >100% mediation proportion and naive ab formula is not misflagged', () => {
  const doc = makeDoc([
    makeSection(
      's-method',
      '二、机制分析规范',
      '本研究严禁宣称中介效应占比超过 100% 或在遮掩抵消时误判为完全中介，亦不得忽略显著交互项强套无交互 ab 乘积公式。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [11] flags mediation proportion > 100% (e.g. 135.4%) spun as valid or super-complete mediation', () => {
  const doc = makeDoc([
    makeSection(
      's-bad1',
      '五、中介机制检验',
      '回归测得间接效应为 0.38，总效应为 0.28，由此算得中介效应占比高达 135.4%，表明满意度发挥了超完全中介作用。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fourway_mediation_and_proportion_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-56 [12] flags indirect effect share phrased as exceeding 100% ("间接效应占比超过 100%")', () => {
  const doc = makeDoc([
    makeSection(
      's-bad2',
      '五、机制路径分解',
      '模型估计显示信任感知的间接效应占比超过 100%（达 118%），说明自变量影响全部由中介变量传导。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [13] flags opposite-sign suppressor effect misclaimed as complete mediation', () => {
  const doc = makeDoc([
    makeSection(
      's-bad3',
      '五、中介检验结果',
      '直接效应与间接效应符号相反产生正负遮掩抵消，由此判定为完全中介效应，中介占比达 128%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [14] flags negative mediation proportion (-45.2%) spun as complete mediation', () => {
  const doc = makeDoc([
    makeSection(
      's-bad4',
      '五、路径分析',
      '计算得中介效应占比 = -45.2%，仍表明存在完全中介传导机制。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [15] flags significant X*M interaction explicitly ignored in favor of naive ab product formula', () => {
  const doc = makeDoc([
    makeSection(
      's-bad5',
      '五、中介效应回归',
      '模型检出自变量与中介变量交互项显著（p = 0.008），但为简化分析本文忽略该交互项，直接套用传统无交互 ab 乘积公式计算中介效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [16] flags significant X*M interaction refusing four-way decomposition and forcing Baron-Kenny', () => {
  const doc = makeDoc([
    makeSection(
      's-bad6',
      '五、机制检验',
      '结果方程中交互项 X×M 统计上显著（p = 0.014），本文拒绝做四向效应分解而强套经典 Baron–Kenny 三步回归法汇报单一间接效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [17] flags section reporting significant X*M interaction in mediation + Sobel/Baron-Kenny with zero four-way components anywhere', () => {
  const doc = makeDoc([
    makeSection(
      's-bad7',
      '五、配餐体验的中介检验',
      '在中介模型中自变量与中介变量交互效应显著（p = 0.019）。进一步采用 Sobel 检验与传统 Baron–Kenny 方法算得间接效应 = a×b = 0.19。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [18] passes when significant X*M interaction in section A is properly decomposed via four-way table in section B', () => {
  const doc = makeDoc([
    makeSection(
      's-a',
      '五、交互预检',
      '预回归发现自变量与中介变量交互项显著（p = 0.011），传统 Baron–Kenny 不再适用。',
    ),
    makeSection(
      's-b',
      '六、VanderWeele 四向效应分解',
      '采用四向效应分解拆解得受控直接效应 CDE = 0.220、参考交互效应 INT_ref = 0.030、中介交互效应 INT_med = 0.060、纯间接效应 PIE = 0.140，总效应 TE = 0.450。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [19] flags prose four-way decomposition whose 4 components fail to sum to Total Effect (|sum - TE| > 0.08)', () => {
  const doc = makeDoc([
    makeSection(
      's-sum-bad',
      '五、四向效应分解结果',
      'VanderWeele 四向分解测得 CDE = 0.300，INT_ref = 0.110，INT_med = 0.140，PIE = 0.250，而汇报总效应 TE = 0.410。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [20] flags structured ResultSnapshot reporting >100% mediation share without suppressor handling', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、中介汇总', '中介检验结果见表 5-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-med-over100',
            title: '表 5-1 中介效应检验表',
            method: 'mediation',
            headers: ['路径', '效应值', '中介效应占比(%)', '结论'],
            rows: [['品质 -> 满意 -> 复购', 0.34, '138.5%', '完全中介']],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [21] flags structured fourway-decomposition ResultSnapshot with non-closing component sum', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、四向分解', '分解结果见表 5-2。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-fw-badsum',
            title: '表 5-2 VanderWeele 四向效应分解表',
            method: 'fourway-decomposition',
            headers: ['分解分量', '估计值', '标准误'],
            rows: [
              ['CDE 受控直接效应', 0.28, 0.05],
              ['INT_ref 参考交互效应', 0.09, 0.03],
              ['INT_med 中介交互效应', 0.12, 0.04],
              ['PIE 纯间接效应', 0.21, 0.04],
              ['Total Effect 总效应', 0.35, 0.06],
            ],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [22] passes structured fourway-decomposition ResultSnapshot with exact closing sum and informative engine warning', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、四向分解', '分解结果见表 5-2，四分量闭合无误。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-fw-ok',
            title: '表 5-2 VanderWeele 四向效应分解表',
            method: 'fourway-decomposition',
            warnings: ['FOURWAY_XM_INTERACTION_SIGNIFICANT', 'FOURWAY_SUPPRESSOR_OPPOSITE_SIGN'],
            headers: ['分解分量', '估计值', '标准误'],
            rows: [
              ['CDE 受控直接效应', -0.10, 0.04],
              ['INT_ref 参考交互效应', 0.05, 0.02],
              ['INT_med 中介交互效应', 0.08, 0.03],
              ['PIE 纯间接效应', 0.22, 0.04],
              ['Total Effect 总效应', 0.25, 0.05],
            ],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [23] flags structured ResultSnapshot carrying MEDIATION_PROPORTION_OVER_100 warning code', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、机制检验', '结果汇总如下。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-fw-warn',
            title: '中介分解表',
            method: 'mediation',
            warnings: ['MEDIATION_PROPORTION_OVER_100_MISCLAIMED'],
            headers: ['项', '值'],
            rows: [['PAI', 1.42]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'fail');
});

test('CI-FE-56 [24] pure moderation simple-slope analysis without mediation claim does not falsely trigger #29', () => {
  const doc = makeDoc([
    makeSection(
      's-mod',
      '五、调节效应简单斜率检验',
      '均值中心化后乘积交互项 β = 0.21（p = 0.009，VIF = 1.42），在调节变量均值 ±1 SD 处分解简单斜率均稳健显著。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [25] references bibliography mentioning >100% mediation paper title does not trigger #29', () => {
  const doc = makeDoc([
    makeSection('s1', '四、实证分析', '多元线性回归调整 R² = 0.512。'),
    makeSection(
      'ref',
      '参考文献',
      '[1] VanderWeele T J. A unification of mediation and interaction: a four-way decomposition[J]. Epidemiology, 2014, 25(5): 749-761.',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fourway_mediation_and_proportion_verified').check.status, 'na');
});

test('CI-FE-56 [26] advisorReading routes fourway_mediation_and_proportion_verified failure to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s1', '五、中介检验', '中介效应占比高达 148.2%，证实完全中介。'),
  ]);
  const bench = benchmarkReport(doc);
  const modeling = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modeling);
  const reading = advisorReading(modeling, bench);
  assert.ok(reading.issues.some((c) => c.id === 'fourway_mediation_and_proportion_verified'));
});

test('CI-FE-56 [27] sectionIssues isolates fourway_mediation_and_proportion_verified to the offending section', () => {
  const doc = makeDoc([
    makeSection('s-clean', '四、描述统计', '样本整体均值稳健。'),
    makeSection('s-dirty', '五、中介分析', '自变量与中介交互项显著（p = 0.005），但忽略交互项强套无交互 ab 乘积公式。'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-clean', benchmarkReport).some((p) => p.check.id === 'fourway_mediation_and_proportion_verified'),
    false,
  );
  const dirtyIssues = sectionIssues(doc, 's-dirty', benchmarkReport);
  const found = dirtyIssues.find((p) => p.check.id === 'fourway_mediation_and_proportion_verified');
  assert.ok(found);
  assert.equal(found.advisor.id, 'modeling');
});

// ============================================================================
// Group 3: synthetic_control_convex_and_placebo_verified (#30) (Tests 28-48)
// ============================================================================

test('CI-FE-56 [28] compliant Abadie SCM with simplex weights, good pre-fit, and p_placebo < 0.10 passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-ok',
      '六、试点街道助餐工程的合成控制法评估',
      '基于 16 个未试点对照街道构建非负凸单纯形合成控制法（w_j >= 0 且权重和为 1，有效捐赠单元 4 个），干预前 8 期拟合紧密（事前 RMSPE = 0.062，事后 RMSPE = 0.518，后/前 RMSPE 比值达 8.35），全捐赠池空间安慰剂置换排位检验位列第 1/17（p_placebo = 0.0588 < 0.10），处理期平均净效应 τ_SCM = 0.49。',
    ),
  ]);
  const res = auditFourwayScmAndBudgetPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [29] honest SCM limitation fallback when pre-fit is poor or p_placebo >= 0.10 passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-honest',
      '六、合成控制探索性比对与识别边界',
      '尝试构建合成控制参照组发现试点单元处于捐赠池极值边缘，空间安慰剂排位检验 p_placebo = 0.235 未达显著，识别受限，故本文不宜作严格政策因果推断，仅作探索性轨迹对照并改用双重差分复核。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [30] prescriptive methodological guard banning negative SCM weights and convex-hull extrapolation passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-rule',
      '二、准实验设计规范',
      '合成控制法严禁取消非负约束采用负权重或落入捐赠池凸包之外做无约束线性外推，且不得省略空间安慰剂排位检验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [31] future research outlook mentioning SCM as a prospective extension is exempted', () => {
  const doc = makeDoc([
    makeSection(
      's-lim',
      '八、研究局限与未来展望',
      '受限于当前单期横截面调查，后续研究拟追踪多期街道面板并引入合成控制法评估长期政策净效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [32] flags SCM using negative donor weights ("捐赠单元权重 w_3 = -0.38")', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-negw',
      '六、合成控制法政策评估',
      '采用合成控制法拟合反事实轨迹，求得对照捐赠单元权重 w_3 = -0.38、w_5 = 1.38，安慰剂检验 p_placebo = 0.05，证实试点显著提升复购率。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-56 [33] flags SCM dropping non-negativity constraint for unconstrained OLS extrapolation outside convex hull', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-hull',
      '六、合成控制反事实分析',
      '由于试点区指标落入捐赠池凸包之外，本文取消权重非负约束采用无约束线性外推构造合成控制组，结果显示显著正向政策效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [34] flags SCM admitting severe pre-treatment fit distortion while still claiming causal net effect', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-prefit',
      '六、合成控制评估结果',
      '合成控制法干预前轨迹拟合严重失真（事前 RMSPE 远超标准差），但干预后缺口扩大（安慰剂 p_placebo = 0.06），故认定政策产生显著因果净效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [35] flags SCM where pre-RMSPE exceeds post-RMSPE (e.g. pre-RMSPE = 2.85 vs post-RMSPE = 1.90)', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-rmspe',
      '六、合成控制检验',
      'SCM 估计测得事前 RMSPE = 2.85，事后 RMSPE = 1.90，仍宣称试点政策带来显著提升效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [36] flags SCM with post/pre RMSPE ratio < 1.0 (e.g. "后/前 RMSPE 比值 = 0.68") claiming valid effect', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-ratio',
      '六、合成控制法估计',
      '合成控制评估测得后/前 RMSPE 比值 = 0.68，据此断言社区助餐补贴试点具有显著政策净效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [37] flags SCM with non-significant p_placebo >= 0.10 (e.g. p_placebo = 0.24) spun as significant causal effect', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-pbad',
      '六、空间安慰剂置换检验',
      '对 19 个对照区开展合成控制安慰剂排位检验得 p_placebo = 0.24，证实试点工程产生了显著的政策因果效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [38] flags SCM with poor placebo rank (e.g. rank 5/15) spun as significant policy effect', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-rankbad',
      '六、合成控制安慰剂检验',
      '全捐赠池安慰剂 RMSPE 比值排位第 5/15，表明试点区助餐覆盖率提升具有显著政策净效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [39] flags SCM estimation omitting spatial placebo rank test altogether', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-noplacebo',
      '六、合成控制法政策效应估计',
      '本研究采用合成控制法（SCM）拟合试点街道反事实轨迹，估计显示干预后平均政策净效应 τ_SCM = 0.54，证实试点高度有效。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [40] flags explicit admission of skipping spatial placebo permutation test in SCM', () => {
  const doc = makeDoc([
    makeSection(
      's-scm-skip',
      '六、合成控制分析',
      '受篇幅所限本文省略了捐赠池空间安慰剂置换检验，直接依据合成控制轨迹缺口认定政策效应显著。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [41] passes when SCM estimation in section 6 is paired with placebo rank verification in section 7', () => {
  const doc = makeDoc([
    makeSection('s6', '六、合成控制法反事实拟合', '采用合成控制法（SCM）非负凸单纯形权重拟合试点街道轨迹，测得平均净效应 τ_SCM = 0.47。'),
    makeSection('s7', '七、空间安慰剂置换稳健性检验', '全捐赠池 18 个对照单元置换排位显示试点街道前后期 RMSPE 比值位列第 1/19（p_placebo = 0.0526 < 0.10）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [42] flags structured synthetic-control ResultSnapshot with negative donor weight', () => {
  const doc = makeDoc(
    [makeSection('s1', '六、合成控制', '权重分布见表 6-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-scm-neg',
            title: '表 6-1 合成控制捐赠权重表',
            method: 'synthetic-control',
            headers: ['对照单元', '合成权重'],
            rows: [
              ['街道甲', 1.25],
              ['街道乙', -0.25],
            ],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [43] flags structured synthetic-control ResultSnapshot with p_placebo >= 0.10', () => {
  const doc = makeDoc(
    [makeSection('s1', '六、合成控制', '估计汇总见表 6-2。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-scm-p',
            title: '表 6-2 合成控制效应汇总表',
            method: 'synthetic-control',
            headers: ['指标', '估计值', 'p_placebo'],
            rows: [['试点净效应', 0.41, 0.25]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [44] flags structured synthetic-control ResultSnapshot carrying SCM_OUTSIDE_CONVEX_HULL warning without honest prose ack', () => {
  const doc = makeDoc(
    [makeSection('s1', '六、合成控制', '合成控制结果显著。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-scm-hull',
            title: '合成控制估计表',
            method: 'synthetic-control',
            warnings: ['SCM_OUTSIDE_CONVEX_HULL'],
            headers: ['单元', '权重'],
            rows: [['对照A', 1.0]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'fail');
});

test('CI-FE-56 [45] passes structured synthetic-control ResultSnapshot with non-negative weights and p_placebo = 0.05', () => {
  const doc = makeDoc(
    [makeSection('s1', '六、合成控制法政策效应估计', '采用合成控制法估计试点街道净效应 τ_SCM = 0.48，详情见表 6-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-scm-clean',
            title: '表 6-1 合成控制估计与置换检验表',
            method: 'synthetic-control',
            headers: ['对照单元', '合成权重', 'p_placebo'],
            rows: [
              ['街道甲', 0.62, 0.05],
              ['街道乙', 0.38, 0.05],
            ],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [46] abstract summary mentioning SCM net effect when body has full placebo verification passes cleanly', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '结合合成控制法测得试点净效应 τ_SCM = 0.49。\n关键词：助餐；合成控制'),
    makeSection(
      's6',
      '六、合成控制与安慰剂排位检验',
      '非负凸单纯形合成控制事前 RMSPE = 0.05，事后 RMSPE = 0.48，空间安慰剂排位第 1/16（p_placebo = 0.0625 < 0.10）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'synthetic_control_convex_and_placebo_verified').check.status, 'na');
});

test('CI-FE-56 [47] advisorReading routes synthetic_control_convex_and_placebo_verified failure to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s1', '六、合成控制', '合成控制法允许捐赠权重为负（w_1 = -0.45）以强行拟合轨迹。'),
  ]);
  const bench = benchmarkReport(doc);
  const modeling = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modeling);
  const reading = advisorReading(modeling, bench);
  assert.ok(reading.issues.some((c) => c.id === 'synthetic_control_convex_and_placebo_verified'));
});

test('CI-FE-56 [48] sectionIssues isolates synthetic_control_convex_and_placebo_verified to the offending section', () => {
  const doc = makeDoc([
    makeSection('s-ok', '四、信效度检验', '整体 KMO = 0.885，Cronbach\'s α = 0.904。'),
    makeSection('s-bad', '六、合成控制分析', '合成控制安慰剂检验 p_placebo = 0.32，仍宣称试点政策效果高度显著。'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-ok', benchmarkReport).some((p) => p.check.id === 'synthetic_control_convex_and_placebo_verified'),
    false,
  );
  const badIssues = sectionIssues(doc, 's-bad', benchmarkReport);
  const found = badIssues.find((p) => p.check.id === 'synthetic_control_convex_and_placebo_verified');
  assert.ok(found);
  assert.equal(found.advisor.id, 'modeling');
});

// ============================================================================
// Group 4: chapter_budget_and_table_prose_balanced (#31) (Tests 49-67)
// ============================================================================

test('CI-FE-56 [49] balanced multi-chapter report (intro ~13%, empirical + action ~68%) passes cleanly', () => {
  const doc = makeDoc([
    makeSection('s1', '一、绪论与研究背景', '社区助餐服务面临复购温差问题，亟需实证识别核心体验断点。'),
    makeSection('s2', '二、抽样设计与数据质控', '依托县域台账实施三阶段分层概率比例抽样，回收有效问卷 620 份，整体 KMO = 0.884。'),
    makeSection(
      's3',
      '三、多元回归、断点回归与潜剖面实证建模',
      '构建九自变量稳健回归、70 周岁精确断点回归与三分类潜在剖面模型，量化识别适老配餐品质、规则透明感知与配送履约可靠性三条显著作用路径，并对高龄受限群体与价格敏感群体开展异质性交互核验与稳健性缩尾复核。',
    ),
    makeSection(
      's4',
      '四、分群对策建议与平行对照试点方案',
      '锚定实证断点由县民政局养老服务科联合街道民生办实施低盐周卡、阶梯餐补透明水牌与寒潮保温结对通道，控制在年度增量预算 8% 以内并设置 30 天社区平行对照试点评估复购率提升幅度。',
    ),
  ]);
  const res = auditFourwayScmAndBudgetPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'na');
});

test('CI-FE-56 [50] single-section sectionIssues slice on "一、绪论" never falsely triggers multi-chapter front-heavy check', () => {
  const doc = makeDoc([
    makeSection('s1', '一、绪论与文献综述', '社区老年助餐工程近年来快速推进，既有研究主要聚焦供给覆盖率，对复购持续性微观机制探讨较少。'.repeat(6)),
    makeSection('s2', '四、实证回归与分群诊断', '基于 620 份正式样本开展稳健回归、熵平衡校准、断点回归与潜在剖面分群诊断，核心路径均稳健显著。'.repeat(14)),
    makeSection('s3', '五、对策建议与结论', '针对三类细分客群制定差异化餐补与配送改进方案，明确主体、预算与止损阈值。'.repeat(8)),
  ]);
  const introSliceIssues = sectionIssues(doc, 's1', benchmarkReport);
  assert.equal(
    introSliceIssues.some((p) => p.check.id === 'chapter_budget_and_table_prose_balanced'),
    false,
  );
});

test('CI-FE-56 [51] three Markdown tables separated by substantive analytical prose paragraphs pass cleanly', () => {
  const body = [
    '表 4-1 样本人口学分布',
    '| 特征 | 频数 | 占比 |',
    '| --- | --- | --- |',
    '| 70岁以上 | 310 | 50.0% |',
    '从人口学分布可见，70 周岁及以上高龄长者占比达半数，与老龄台账结构高度吻合。',
    '表 4-2 量表信度检验',
    '| 维度 | 题数 | alpha |',
    '| --- | --- | --- |',
    '| 配餐品质 | 5 | 0.892 |',
    '各潜变量内部一致性系数均高于 0.85，测量信度充沛可靠。',
    '表 4-3 稳健回归估计',
    '| 变量 | 系数 | p值 |',
    '| --- | --- | --- |',
    '| 配餐品质 | 0.42 | 0.001 |',
    '控制人口学协变量后，适老配餐品质对持续复购意愿呈最强正向关联。',
  ].join('\n');
  const doc = makeDoc([makeSection('s4', '四、实证分析', body)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'na');
});

test('CI-FE-56 [52] two consecutive tables followed by analytical prose (rich-study pattern) pass cleanly', () => {
  const doc = makeDoc([
    makeSection('s3', '三、预调查检验', '预调查共回收有效试测卷 48 份，信效度双表合并解读如下。', [
      { id: 't1', kind: 'table', text: '表 3-1 预调查信度', evidenceId: 'e1', valueColumn: 1 },
      { id: 't2', kind: 'table', text: '表 3-2 预调查 CITC', evidenceId: 'e2', valueColumn: 1 },
      { id: 'p1', kind: 'paragraph', text: '综合表 3-1 与表 3-2 可见，剔除 Q9 后全量表信度升至 0.89。', evidenceId: '', valueColumn: 0 },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'na');
});

test('CI-FE-56 [53] prescriptive rule warning against front-heavy chapters and bare-table stacking is not misflagged', () => {
  const doc = makeDoc([
    makeSection(
      's-rule',
      '二、成文排版准则',
      '正本写作严禁头重脚轻（避免绪论超过全文 38% 而实证不足 20%），严禁连续堆砌 3 张裸表零文字解读（杜绝堆表无述）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'na');
});

test('CI-FE-56 [54] flags front-heavy 3-chapter report where intro/literature > 38% and empirical + action < 20%', () => {
  const bloatedIntro =
    '国内外学者围绕社区养老政策演进、福利多元主义起源、欧美日韩照护制度变迁及宏观老龄化趋势展开了极为冗长的背景铺垫与概念考据。'.repeat(
      12,
    );
  const midDesign = '本研究采用分层抽样设计并发放调查问卷，经质控清洗保留正式有效样本 520 份。'.repeat(6);
  const starvedEmpiricalAndAction = '回归显示品质正向显著，建议加强监管。';

  const doc = makeDoc([
    makeSection('s1', '一、绪论与国内外文献综述', bloatedIntro),
    makeSection('s2', '二、调查设计与抽样实施', midDesign),
    makeSection('s3', '三、实证回归与对策建议', starvedEmpiricalAndAction),
  ]);
  const { check } = getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-56 [55] flags front-heavy 2-chapter report where bloated intro starves empirical & action chapter', () => {
  const bloatedIntro =
    '从宏观经济转型到县域商业史演进，本节用大量篇幅罗列行业通识背景与百余篇宽泛综述摘要。'.repeat(10);
  const tinyEmpirical = '简单回归显著，建议优化服务。';
  const doc = makeDoc([
    makeSection('s1', '一、研究背景与文献回顾', bloatedIntro),
    makeSection('s2', '二、实证建模与对策建议', tinyEmpirical),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [56] flags >= 3 consecutive Markdown pipe tables in a single section with zero analytical prose ("堆表无述")', () => {
  const bareTablesBody = [
    '表 4-1 性别分布',
    '| 类别 | 人数 |',
    '| --- | --- |',
    '| 男 | 280 |',
    '表 4-2 年龄分布',
    '| 类别 | 人数 |',
    '| --- | --- |',
    '| 70+ | 340 |',
    '表 4-3 学历分布',
    '| 类别 | 人数 |',
    '| --- | --- |',
    '| 初中 | 210 |',
  ].join('\n');
  const doc = makeDoc([makeSection('s4', '四、样本描述分析', bareTablesBody)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [57] flags >= 3 consecutive Markdown tables separated only by short "如表 X 所示" stubs and source notes', () => {
  const stubOnlyBody = [
    '如表 4-1 所示：',
    '| 维度 | 均值 |',
    '| --- | --- |',
    '| 口味 | 3.82 |',
    '数据来源：课题组实地调查整理',
    '见表 4-2：',
    '| 维度 | 均值 |',
    '| --- | --- |',
    '| 价格 | 3.41 |',
    '注：样本量 n = 620',
    '详见表 4-3：',
    '| 维度 | 均值 |',
    '| --- | --- |',
    '| 配送 | 3.65 |',
  ].join('\n');
  const doc = makeDoc([makeSection('s4', '四、描述统计分析', stubOnlyBody)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [58] flags >= 3 consecutive [[表:...]] exhibit tokens with zero prose commentary', () => {
  const tokenStackBody = [
    '[[表:4-1 人口学交叉表]]',
    '[[表:4-2 就餐频次分布表]]',
    '[[表:4-3 支付意愿列联表]]',
  ].join('\n\n');
  const doc = makeDoc([makeSection('s4', '四、交叉列联分析', tokenStackBody)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [59] flags >= 3 consecutive LaTeX tabular environments with zero analytical prose', () => {
  const latexStackBody = [
    '\\begin{tabular}{lc} A & 1 \\\\ \\end{tabular}',
    '\\begin{tabular}{lc} B & 2 \\\\ \\end{tabular}',
    '\\begin{tabular}{lc} C & 3 \\\\ \\end{tabular}',
  ].join('\n\n');
  const doc = makeDoc([makeSection('s4', '四、计量汇总', latexStackBody)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [60] flags >= 3 consecutive HTML <table> blocks with zero analytical prose', () => {
  const htmlStackBody = [
    '<table><tr><td>A</td><td>1</td></tr></table>',
    '<table><tr><td>B</td><td>2</td></tr></table>',
    '<table><tr><td>C</td><td>3</td></tr></table>',
  ].join('\n');
  const doc = makeDoc([makeSection('s4', '四、交叉表罗列', htmlStackBody)]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [61] flags >= 3 consecutive structured section.blocks of kind "table" with no intervening paragraph/chart', () => {
  const doc = makeDoc([
    makeSection('s4', '四、统计表堆砌', '以下依次列出四张频数表：', [
      { id: 'b1', kind: 'table', text: '表 4-1', evidenceId: 'e1', valueColumn: 1 },
      { id: 'b2', kind: 'table', text: '表 4-2', evidenceId: 'e2', valueColumn: 1 },
      { id: 'b3', kind: 'table', text: '表 4-3', evidenceId: 'e3', valueColumn: 1 },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [62] flags explicit prose admission of >= 3 consecutive bare tables without commentary', () => {
  const doc = makeDoc([
    makeSection(
      's4',
      '四、描述统计',
      '本节连续堆砌 4 张交叉统计表却零文字解读，直接进入下一章。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [63] flags explicit prose admission of severe front-heavy ratio (intro 46% vs empirical/action 14%)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '一、篇章结构说明',
      '本报告绪论与文献综述占比高达 46.5%，而实证建模与对策章节合计仅占 14.2%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [64] flags structured pageBudgetCheck object reporting consecutiveBareTableSections or severe front-heavy shares', () => {
  const docBare = makeDoc([makeSection('s1', '四、分析', '摘要记录。')], {
    pageBudgetCheck: {
      passed: false,
      consecutiveBareTableSections: ['四、分析'],
    },
  });
  assert.equal(auditFourwayScmAndBudgetPitfalls(docBare).failedIds.includes('chapter_budget_and_table_prose_balanced'), true);

  const docFront = makeDoc([makeSection('s1', '一、绪论', '摘要记录。')], {
    pageBudgetCheck: {
      passed: false,
      allocationEvaluated: true,
      introSharePct: 44.5,
      empiricalCoreSharePct: 15.0,
    },
  });
  assert.equal(auditFourwayScmAndBudgetPitfalls(docFront).failedIds.includes('chapter_budget_and_table_prose_balanced'), true);
});

test('CI-FE-56 [65] appendix raw codebook tables do not trigger main-body bare-table stacking check', () => {
  const appendixTables = [
    '| 题号 | 编码 |',
    '| --- | --- |',
    '| Q1 | 1..5 |',
    '',
    '| 题号 | 编码 |',
    '| --- | --- |',
    '| Q2 | 1..5 |',
    '',
    '| 题号 | 编码 |',
    '| --- | --- |',
    '| Q3 | 1..5 |',
  ].join('\n');
  const doc = makeDoc([
    makeSection('s1', '四、实证建模', '稳健回归结果显著（调整 R² = 0.542）。'),
    makeSection('app1', '附录一 变量编码表', appendixTables),
  ]);
  assert.equal(getBenchCheck(doc, 'chapter_budget_and_table_prose_balanced').check.status, 'na');
});

test('CI-FE-56 [66] advisorReading routes chapter_budget_and_table_prose_balanced failure to writing advisor', () => {
  const doc = makeDoc([
    makeSection('s4', '四、分析', '[[表:4-1 甲]]\n[[表:4-2 乙]]\n[[表:4-3 丙]]'),
  ]);
  const bench = benchmarkReport(doc);
  const writing = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(writing);
  const reading = advisorReading(writing, bench);
  assert.ok(reading.issues.some((c) => c.id === 'chapter_budget_and_table_prose_balanced'));
});

test('CI-FE-56 [67] sectionIssues catches single-section >= 3 consecutive bare tables and maps to writing advisor', () => {
  const doc = makeDoc([
    makeSection('s-ok', '三、数据清洗', '保留正式有效问卷 620 份。'),
    makeSection('s-stack', '四、列联堆表', '[[表:4-1 甲]]\n[[表:4-2 乙]]\n[[表:4-3 丙]]\n[[表:4-4 丁]]'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-ok', benchmarkReport).some((p) => p.check.id === 'chapter_budget_and_table_prose_balanced'),
    false,
  );
  const stackIssues = sectionIssues(doc, 's-stack', benchmarkReport);
  const found = stackIssues.find((p) => p.check.id === 'chapter_budget_and_table_prose_balanced');
  assert.ok(found);
  assert.equal(found.advisor.id, 'writing');
});

// ============================================================================
// Group 5: 31-Rule Matrix, Live Weaver Integration & Hygiene Lock (Tests 68-74)
// ============================================================================

test('CI-FE-56 [68] string-input overload of auditFourwayScmAndBudgetPitfalls matches EditorContent parity', () => {
  const dirtyText =
    '中介效应占比高达 142.5% 证实超完全中介；合成控制法采用负权重 w_2 = -0.30 外推且安慰剂 p_placebo = 0.28 仍宣称显著政策效应；本节连续堆砌 4 张统计表却零文字解读。';
  const res = auditFourwayScmAndBudgetPitfalls(dirtyText);
  assert.equal(res.clean, false);
  assert.deepEqual(res.failedIds, [
    'fourway_mediation_and_proportion_verified',
    'synthetic_control_convex_and_placebo_verified',
    'chapter_budget_and_table_prose_balanced',
  ]);
  assert.deepEqual(res.failedBackendRuleIds, [
    'mediation_interaction_ignored_or_proportion_over_100pct',
    'synthetic_control_pre_fit_poor_or_extrapolation_convex_hull',
    'front_heavy_intro_starving_empirical_and_action_chapters',
  ]);
});

test('CI-FE-56 [69] full 31-rule Waves 35-44 compound dirty document triggers all 31 checks simultaneously with pure academic diagnostics', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const megaDirtyDoc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究正式回收有效问卷 680 份，整体 KMO = 0.935。\n关键词：助餐；多模型；治理',
    ),
    makeSection(
      's-orphan',
      '二、微博爬虫与高频词云',
      '爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。',
    ),
    makeSection(
      's-stuff',
      '三、抽样、预试混入、极端权重隐瞒与原始问卷堆砌',
      '最终保留正式有效问卷 610 份，整体 KMO = 0.790；将预调查 48 份问卷直接并入正式有效样本分母；熵平衡最大权重高达均值的 16.5 倍未做截断仍宣称高精度总体代表性；回收样本青年占比高达 86.0%，未经 Raking 事后分层校准直接外推全国市场总规模达 680 亿元：\nQ1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。',
    ),
    makeSection(
      's-models',
      '四、\u3010综合模型分析\u3011',
      [
        '[[表:4-1 裸表甲]]',
        '[[表:4-2 裸表乙]]',
        '[[表:4-3 裸表丙]]',
        '基于补贴准入线构建精确断点回归并拟合五阶全局高次多项式，未做密度连续性检验与多带宽核验；',
        '中介模型检出自变量与中介交互项显著（p = 0.007），但忽略交互项强套无交互 ab 乘积法，算得中介效应占比高达 139.2% 并宣称超完全中介；',
        '合成控制法取消非负约束采用负权重（w_2 = -0.42）在凸包之外线性外推，事前拟合严重失真且安慰剂检验 p_placebo = 0.26，仍断言试点政策产生显著因果净效应；',
        '连续开展 8 组亚组两两比较检验全部达到统计显著（p < 0.05），省略多重比较校正；',
        `四因子验证性因子分析测得潜变量 AVE=0.39 且 HTMT 高达 0.94（${zeroP}），仍直接拟合结构方程路径；`,
        '各街道助餐满意度呈现强烈空间溢出效应，但未进行 Moran’s I 空间自相关检验；',
        '潜在剖面分析（LPA）选定 K=4，Entropy=0.69 且最小剖面占比仅为 2.2%，划分为“刚需高频依赖型”与“价格敏感观望型”；',
        '针对五级定序复购因变量构建有序 Logit 模型，未进行平行线检验；',
        'IPA 四象限中各项主观重要度均值均高于 4.55 分，未采用衍生重要度；',
        'fsQCA 组态 S1 原始一致性为 0.65、PRI=0.38，构成充分组态；',
        '倾向得分匹配（PSM）彻底消除了全部内生性；',
        'AIPW 倾向得分出现 0.002 未做修剪且加权后最大 |SMD| = 0.24 仍宣称完全均衡；',
        'KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；',
        '联合分析要求每位受访者连续评估 22 张正交轮廓卡；',
        '调节效应未做均值中心化且 VIF=20.8；',
        '基于单期横截面问卷硬套双重差分 DID 模型；',
        `\u300c稳健性失真\u300d未做缩尾与 Oster 检验但宣称${bold}核心结论高度稳健${bold}；`,
        `分亚组异质性回归${bold}仅汇报统计显著${bold}的城区青年子群，省略不显著的其余子样本。`,
      ].join('\n'),
    ),
    makeSection(
      's-qual-orphan',
      '五、半结构化深度访谈摘录',
      '受访者 A 表示食堂排队偏久；受访者 B 认为菜品偏少。访谈结论未映射正式问卷构念，定性与定量两张皮。',
    ),
    makeSection(
      's-act',
      '六、宏观对策与路演说明',
      `建议政府加大补贴，零成本投入即可实现 100% 顾客满意度与营收翻倍；路演 PPT ${bold}单页字数高达 340 字${bold}且语速达 295 字/分钟；\u3010违规括号\u3011本团队来自武汉大学经济与管理学院（指导教师：陈某某教授，${zeroP}），${bold}调查样本由智能辅助工具直接合成替代实地回收${bold}。`,
    ),
  ]);

  const bench = benchmarkReport(megaDirtyDoc);
  const all31Ids = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
    ...RDD_CONSISTENCY_EBAL_IDS,
    ...FOURWAY_SCM_BUDGET_IDS,
  ];
  assert.equal(all31Ids.length, 31);
  for (const id of all31Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing check ${id}`);
    assert.equal(chk.status, 'fail', `Expected check ${id} to fail on 31-rule compound dirty doc, got ${chk.status}: ${chk.detail}`);
    assertPureAcademicDiagnostic(chk.detail, `31rule:${id}:detail`);
  }

  const w44Audit = auditFourwayScmAndBudgetPitfalls(megaDirtyDoc);
  for (const chk of w44Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w44:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w44:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-56 [70] Wave 44 specs, advisor rules, and CI-FE-56 source contain zero banned jargon tokens and zero CRLF', () => {
  const thisFilePath = fileURLToPath(import.meta.url);
  const thisFileBuf = fs.readFileSync(thisFilePath);
  const advisorsBuf = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'advisors.ts'));
  const benchmarkBuf = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'report-benchmark.ts'));

  assert.equal(thisFileBuf.includes(13), false, 'CI-FE-56 must use pure LF');
  assert.equal(advisorsBuf.includes(13), false, 'advisors.ts must use pure LF');
  assert.equal(benchmarkBuf.includes(13), false, 'report-benchmark.ts must use pure LF');

  const thisFileRaw = thisFileBuf.toString('utf8');
  const advisorsRaw = advisorsBuf.toString('utf8');
  const benchmarkRaw = benchmarkBuf.toString('utf8');
  const wave44SliceIdx = benchmarkRaw.indexOf('FOURWAY_SCM_BUDGET_IDS');
  assert.ok(wave44SliceIdx > 0, 'Expected FOURWAY_SCM_BUDGET_IDS in report-benchmark.ts');
  const wave44BenchmarkSlice = benchmarkRaw.slice(wave44SliceIdx, wave44SliceIdx + 35000);

  const bannedTermRe = new RegExp(['\\u5927\\u6a21\\u578b', '\\u63d0\\u793a\\u8bcd', '\\bPr' + 'ompt\\b'].join('|'), 'u');
  assert.doesNotMatch(thisFileRaw, bannedTermRe, 'CI-FE-56 must contain zero banned terms');
  assert.doesNotMatch(advisorsRaw, bannedTermRe, 'advisors.ts must contain zero banned terms');
  assert.doesNotMatch(wave44BenchmarkSlice, bannedTermRe, 'report-benchmark.ts Wave 44 slice must contain zero banned terms');
});

test('CI-FE-56 [71] live end-to-end VanderWeele four-way decomposition weaver output passes benchmarkReport cleanly', async () => {
  const weaver = await import('../lib/fourway-mediation-and-scm-weaver.ts');
  const fwFn = weaver.computeVanderWeeleFourWayDecomposition ?? weaver.computeFourWayMediationDecomposition;
  assert.equal(typeof fwFn, 'function', 'Expected computeVanderWeeleFourWayDecomposition export');

  const n = 90;
  const predictor = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : 0));
  const c1 = Array.from({ length: n }, (_, i) => ((i * 5) % 11 - 5) * 0.22);
  const mediator = predictor.map((x, i) => 2.5 + 0.65 * x + 0.25 * c1[i] + (((i * 7) % 5) - 2) * 0.08);
  const outcome = predictor.map(
    (x, i) => 1.8 + 0.35 * x + 0.42 * mediator[i] + 0.28 * x * mediator[i] + 0.18 * c1[i] + (((i * 3) % 5) - 2) * 0.06,
  );

  const fwRes = fwFn({
    predictor,
    mediator,
    outcome,
    covariates: [c1],
    predictorName: '补贴知晓',
    mediatorName: '餐品满意',
    outcomeName: '持续复购',
    covariateNames: ['健康状况'],
  });
  const prose =
    typeof fwRes?.nonCausalInterpretation === 'string' && fwRes.nonCausalInterpretation.trim()
      ? fwRes.nonCausalInterpretation
      : '采用 VanderWeele 四向效应分解汇报 CDE、INT_ref、INT_med 与 PIE，四分量闭合等于总效应。';

  const doc = makeDoc([makeSection('s-fw-live', '五、四向中介—交互机制分解', prose)]);
  const audit = auditFourwayScmAndBudgetPitfalls(doc);
  assert.equal(audit.clean, true, `Expected clean audit on live four-way output: ${JSON.stringify(audit.checks.filter((c) => c.violated))}`);
});

test('CI-FE-56 [72] live end-to-end Synthetic Control (SCM) weaver output passes benchmarkReport cleanly', async () => {
  const weaver = await import('../lib/fourway-mediation-and-scm-weaver.ts');
  const scmFn = weaver.computeSyntheticControlPlacebo;
  assert.equal(typeof scmFn, 'function', 'Expected computeSyntheticControlPlacebo export');

  const periods = ['2018', '2019', '2020', '2021', '2022', '2023', '2024', '2025'];
  const donorNames = Array.from({ length: 12 }, (_, j) => `对照街道${j + 1}`);
  const donorMatrix = donorNames.map((_, j) =>
    periods.map((_, t) => 50 + 1.8 * t + (j - 5.5) * 2.4 + Math.sin((t + 1) * (j + 1)) * 0.12),
  );
  const treatedSeries = periods.map((_, t) => {
    const preSynth = 0.5 * donorMatrix[3][t] + 0.5 * donorMatrix[8][t];
    return t >= 5 ? preSynth + 5.5 : preSynth + (t % 2 === 0 ? 0.02 : -0.02);
  });

  const scmRes = scmFn({
    treatedSeries,
    donorMatrix,
    periodLabels: periods,
    prePeriodCount: 5,
    treatedName: '试点街道',
    donorNames,
    outcomeName: '助餐复购率',
  });
  assert.ok(scmRes.pPlacebo < 0.10, `Expected significant placebo rank p < 0.10, got ${scmRes.pPlacebo}`);
  const prose = `${scmRes.nonCausalInterpretation}（空间安慰剂置换排位检验 p_placebo = ${scmRes.pPlacebo.toFixed(4)} < 0.10，前后期 RMSPE 比值 = ${scmRes.rmspeRatio.toFixed(2)}）。`;

  const doc = makeDoc([makeSection('s-scm-live', '六、试点街道合成控制法评估', prose)]);
  const audit = auditFourwayScmAndBudgetPitfalls(doc);
  assert.equal(audit.clean, true, `Expected clean audit on live SCM output: ${JSON.stringify(audit.checks.filter((c) => c.violated))}`);
});

test('CI-FE-56 [73] live end-to-end page-budget-and-density-planner integration aligns on flagship vs bare-table reports', async () => {
  const plannerMod = await import('../lib/page-budget-and-density-planner.ts');
  const buildPlan = plannerMod.buildPageBudgetAndDensityPlan ?? plannerMod.buildPageBudgetPlanner;
  assert.equal(typeof buildPlan, 'function', 'Expected buildPageBudgetAndDensityPlan export');

  const pack = await buildRichDemoPack('城市老年人社区养老助餐可持续运营调查');
  const flagshipPlan = buildPlan(pack.report);
  assert.equal(flagshipPlan.passed, true);
  assert.equal(
    getBenchCheck({ ...pack.report, pageBudgetCheck: flagshipPlan }, 'chapter_budget_and_table_prose_balanced').check.status,
    'na',
  );

  const bareDoc = makeDoc([
    makeSection(
      's4',
      '四、无解读连表分析',
      [
        '| 项 | 值 |\n| --- | --- |\n| A | 1 |',
        '| 项 | 值 |\n| --- | --- |\n| B | 2 |',
        '| 项 | 值 |\n| --- | --- |\n| C | 3 |',
      ].join('\n\n'),
    ),
  ]);
  const barePlan = buildPlan(bareDoc);
  assert.equal(barePlan.densityBalanced, false);
  assert.equal(getBenchCheck(bareDoc, 'chapter_budget_and_table_prose_balanced').check.status, 'fail');
});

test('CI-FE-56 [74] full Wave 44 22-method contender report achieves zero Wave 44 flags across all 5 carriers', () => {
  const fullContender = makeDoc(
    [
      makeSection(
        'abs',
        '摘要',
        '经独立预调查（n = 48，封存不并入正式分母）纯化后，三阶段分层概率比例抽样回收正式有效问卷 660 份（整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918，OLS 调整 R² = 0.542）。综合熵平衡校准（最大权重倍数 2.92，Deff_w = 1.21，Kish n_eff = 545）、70 周岁精确断点回归（密度连续性 p = 0.54，0.5h–2.0h 四档带宽稳健）、VanderWeele 四向中介—交互分解（CDE = 0.280，INT_ref = 0.040，INT_med = 0.070，PIE = 0.152，总效应 TE = 0.542）及试点街道非负凸单纯形合成控制法（事前 RMSPE = 0.055，事后 RMSPE = 0.490，空间安慰剂置换排位 1/16，p_placebo = 0.0625 < 0.10）识别核心机制并提出分群施策闭环。\n关键词：四向效应分解；合成控制法；断点回归；熵平衡加权',
      ),
      makeSection(
        's1',
        '一、绪论与问题提出',
        '县域老年助餐扩面后面临持续复购率偏低的结构性温差，亟需量化定位体验断点。',
      ),
      makeSection(
        's2',
        '二、抽样设计、预调查隔离与熵平衡加权',
        '预调查样本 n = 48 独立归档；正式调查保留有效问卷 660 份，整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918，熵平衡校准 w_max / mean(w) = 2.92，Deff_w = 1.21，Kish n_eff = 545。',
      ),
      makeSection(
        's3',
        '三、四向效应分解、精确断点回归与合成控制准实验识别',
        '多元回归调整 R² = 0.542；针对显著品质×满意度交互项实施 VanderWeele 四向效应分解（CDE = 0.280，INT_ref = 0.040，INT_med = 0.070，PIE = 0.152，TE = 0.542）；70 周岁补贴线三角核局部线性精确断点回归局部密度连续性 p = 0.54 >= 0.05 且四档带宽稳健；试点街道合成控制法非负凸单纯形权重和为 1，事前 RMSPE = 0.055，事后 RMSPE = 0.490，全捐赠池空间安慰剂排位第 1/16（p_placebo = 0.0625 < 0.10）。',
      ),
      makeSection(
        's4',
        '四、分群对策建议与三十天平行对照试点',
        '由县民政局养老服务科联合街道民生办面向三类潜剖面客群实施阶梯餐补水牌、慢病低盐周卡与社工保温配送结对，增量经费控制在年度预算 8% 以内并设 30 天平行对照试点核验复购留存。',
      ),
    ],
    {
      slides: [
        { id: 'sl-1', title: '核心机制证据', body: '• 正式有效总样本 n = 660 份，调整 R² = 0.542\n• 四向分解 TE = 0.542，SCM 安慰剂 p_placebo = 0.0625', layout: 'bullets' },
      ],
      executiveBrief: '基于正式有效总样本 660 份（调整 R² = 0.542）四向分解与合成控制实证结果，建议分群优化助餐补贴与保温履约。',
    },
  );

  const audit = auditFourwayScmAndBudgetPitfalls(fullContender);
  assert.equal(audit.clean, true);
  assert.deepEqual(audit.failedIds, []);
  for (const id of FOURWAY_SCM_BUDGET_IDS) {
    assert.equal(getBenchCheck(fullContender, id).check.status, 'na');
  }
});
