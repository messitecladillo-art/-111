import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import {
  buildMixedTriangulationAppendixFromContent,
  computeMixedMethodsTriangulation,
  computeMultiHypothesisFdrControl,
} from '../lib/fdr-and-triangulation-weaver.ts';
import { emptyReference } from '../lib/references.ts';
import {
  ECONOMETRIC_AND_VOLUME_BACKEND_PARITY,
  ECONOMETRIC_AND_VOLUME_IDS,
  FDR_TRIANGULATION_PILOT_BACKEND_PARITY,
  FDR_TRIANGULATION_PILOT_IDS,
  FDR_TRIANGULATION_PILOT_SPECS,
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
  ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY,
  ROBUSTNESS_AND_REHEARSAL_IDS,
  WAVE42_BENCHMARK_BACKEND_PARITY,
  auditFdrTriangulationAndPilotPitfalls,
  benchmarkReport,
} from '../lib/report-benchmark.ts';

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_BOLD_RE = /\*\*/u;
const BARE_HEX_RE = /#[0-9A-Fa-f]{6}\b/u;
const ZERO_P_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const PRIVATE_JARGON_RE = new RegExp(
  [
    '\\b(?:ReAct|EpistemicGraph|BYOK|Atypica|Bento|DAG|Q\\/A)\\b',
    '\\u5927\\u6a21\\u578b',
    '\\u63d0\\u793a\\u8bcd',
    '\\bPr' + 'ompt\\b',
  ].join('|'),
  'u',
);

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
// Group 1: Registry, 25-Rule Disjointness & 79/79 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-52 [01] FDR_TRIANGULATION_PILOT_IDS freezes exact 3 Wave 42 red-team check IDs', () => {
  assert.deepEqual(FDR_TRIANGULATION_PILOT_IDS, [
    'fdr_multiplicity_control_verified',
    'qual_quant_triangulation_mapped',
    'pilot_and_formal_sample_separated',
  ]);
  assert.equal(FDR_TRIANGULATION_PILOT_SPECS.length, 3);
});

test('CI-FE-52 [02] FDR_TRIANGULATION_PILOT_BACKEND_PARITY locks 1:1 inverse mapping and 25-rule Waves 35-42 disjointness', () => {
  const expectedMap = {
    fdr_multiplicity_control_verified: 'uncorrected_multiple_testing_p_inflation',
    qual_quant_triangulation_mapped: 'orphan_qualitative_interview_decoupled_from_quant',
    pilot_and_formal_sample_separated: 'pilot_sample_confused_with_formal_sample',
  };
  assert.deepEqual(FDR_TRIANGULATION_PILOT_BACKEND_PARITY, expectedMap);
  assert.deepEqual(WAVE42_BENCHMARK_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(FDR_TRIANGULATION_PILOT_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.fdr_multiplicity_control_verified.advisorId, 'modeling');
  assert.equal(byId.fdr_multiplicity_control_verified.dimension, 'analysis');
  assert.equal(byId.qual_quant_triangulation_mapped.advisorId, 'evidence');
  assert.equal(byId.qual_quant_triangulation_mapped.dimension, 'data');
  assert.equal(byId.pilot_and_formal_sample_separated.advisorId, 'design');
  assert.equal(byId.pilot_and_formal_sample_separated.dimension, 'design');

  const all25Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
  ];
  const all25Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
    ...Object.values(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY),
    ...Object.values(RAKING_AIPW_COMPLIANCE_BACKEND_PARITY),
    ...Object.values(FDR_TRIANGULATION_PILOT_BACKEND_PARITY),
  ];
  assert.equal(new Set(all25Ts).size, 25, 'Expected 25 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all25Py).size, 25, 'Expected 25 mutually disjoint backend red-team codes');
});

test('CI-FE-52 [03] all 3 Wave 42 FDR/Triangulation/Pilot specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of FDR_TRIANGULATION_PILOT_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-52 [04] ADVISORS[].checks and benchmarkReport maintain >= 79 strict 1:1 bijection and >= 39 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 79, `Expected >= 79 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 39, `Expected >= 39 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok((designAdvisor?.checks.length ?? 0) >= 12);
  assert.ok((evidenceAdvisor?.checks.length ?? 0) >= 8);
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 28);
  assert.ok(modelingAdvisor?.checks.includes('fdr_multiplicity_control_verified'));
  assert.ok(evidenceAdvisor?.checks.includes('qual_quant_triangulation_mapped'));
  assert.ok(designAdvisor?.checks.includes('pilot_and_formal_sample_separated'));
  for (const id of FDR_TRIANGULATION_PILOT_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-52 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or banned terms', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-52 [06] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero Wave 42 false positives (full & per-section)', async () => {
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
    for (const id of FDR_TRIANGULATION_PILOT_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    for (const sec of pack.report.report) {
      const secProblems = sectionIssues(pack.report, sec.id, benchmarkReport);
      const hitW42 = secProblems.filter((p) => FDR_TRIANGULATION_PILOT_IDS.includes(p.check.id));
      assert.deepEqual(hitW42, [], `Unexpected per-section Wave 42 issue on "${topic}" / "${sec.title}"`);
    }
  }
});

// ============================================================================
// Group 2: fdr_multiplicity_control_verified (#23) (Tests 7-22)
// ============================================================================

test('CI-FE-52 [07] fdr_multiplicity_control_verified catches dense >= 6 unadjusted pairwise t-test p < 0.05 claims in one chapter', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、逐题独立样本 t 检验与两两比较',
      '围绕不同社区两两比较结果如下：口感评分 p = 0.012，配送速度 p = 0.031，结算便捷 p = 0.044，环境卫生 p = 0.019，菜单丰富度 p = 0.028，服务态度 p = 0.041，营养标识 p = 0.036，七项指标差异均显著。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fdr_multiplicity_control_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'fdr-dense-6');
});

test('CI-FE-52 [08] fdr_multiplicity_control_verified catches >= 6 parallel H1..H6 bivariate hypothesis claims without FDR/Holm', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、双变量假设逐一检验',
      '双变量相关性检验显示：H1 显著成立（p = 0.021），H2 显著成立（p = 0.038），H3 显著成立（p = 0.042），H4 显著成立（p = 0.015），H5 显著成立（p = 0.033），H6 显著成立（p = 0.047）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [09] fdr_multiplicity_control_verified catches explicit boast of 8 parallel subgroup comparisons all significant without adjustment', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、多亚组差异比较',
      '本研究连续开展 8 组亚组两两比较检验全部达到统计显著（p < 0.05）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [10] fdr_multiplicity_control_verified catches explicit admission of omitting FDR / Bonferroni multiplicity correction', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、方差分析事后比较',
      '在单因素方差分析后直接汇报各组均值差，未做多重比较校正与错误发现率控制。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [11] fdr_multiplicity_control_verified catches q_BH >= 0.05 spun as passing FDR multiplicity adjustment', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、多重检验校正',
      '经 Benjamini–Hochberg 校正后 q_BH = 0.084，表明该路径通过多重比较校正且依然显著。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [12] fdr_multiplicity_control_verified catches p_Holm >= 0.05 spun as statistically significant after adjustment', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、族系误差控制',
      'Holm 校正后 p_Holm = 0.068，结果依然显著成立。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [13] fdr_multiplicity_control_verified catches structured fdr-multiplicity ResultSnapshot with all q_BH >= 0.05 spun as significant', () => {
  const doc = makeDoc(
    [makeSection('s1', '四、多重比较', '表 4-2 显示各候选检验校正后全部显著通过 FDR 校正。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-fdr-bad',
            method: 'fdr-multiplicity',
            title: '多重检验 BH 校正表',
            headers: ['假设', '原始 p', 'q_BH'],
            rows: [
              ['H1', '0.032', '0.096'],
              ['H2', '0.045', '0.096'],
            ],
            warnings: ['FDR_Q_OVER_005_SPUN_SIGNIFICANT'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [14] fdr_multiplicity_control_verified catches dense >= 6 chi-square / Kruskal-Wallis tests lacking adjustment', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、卡方检验与非参数多组比较',
      '卡方检验与 Kruskal–Wallis 逐项检验表明：渠道一 p = 0.011、渠道二 p = 0.024、渠道三 p = 0.039、渠道四 p = 0.045、渠道五 p = 0.018、渠道六 p = 0.029。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'fail');
});

test('CI-FE-52 [15] fdr_multiplicity_control_verified exempts >= 6 tests controlled via Benjamini-Hochberg FDR q-value', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、多重假设检验与 BH-FDR 校正',
      '针对 9 项体验指标开展独立样本 Welch\'s t 检验（原始 p = 0.001, p = 0.003, p = 0.008, p = 0.014, p = 0.022, p = 0.039），统一采用 Benjamini–Hochberg 错误发现率校正（Storey π̂_0 = 0.42），其中前 5 项满足 q_BH < 0.05 稳健保留。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [16] fdr_multiplicity_control_verified exempts >= 6 pairwise comparisons controlled via Holm-Bonferroni or Tukey HSD', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、多组方差分析事后两两比较',
      '对四类年龄组开展 6 对事后两两比较（p = 0.001, p = 0.004, p = 0.011, p = 0.018, p = 0.025, p = 0.037），经 Holm–Bonferroni 与 Tukey HSD 双重族系误差校正后汇报置信区间。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [17] fdr_multiplicity_control_verified exempts < 6 tests (e.g., 4 bivariate tests) without false alarm', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、差异性分析',
      '独立样本 t 检验显示：性别组 p = 0.018，户籍组 p = 0.032，独居状态 p = 0.004，补贴知晓度 p = 0.012。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [18] fdr_multiplicity_control_verified exempts joint multivariate OLS / Logistic equation reporting 8+ covariate p-values', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、多元线性回归分析',
      '在控制其他变量后建立多元线性回归模型（调整 R^2 = 0.518，F = 49.2，p < 0.0001）：餐品品质（β = 0.26，p < 0.001）、规则透明（β = 0.19，p < 0.001）、配送准时（β = 0.18，p < 0.001）、营养标识（β = 0.14，p = 0.004）、本人确认（β = 0.11，p = 0.021）、细则公示（β = 0.20，p < 0.001）、年龄档位（β = -0.13，p < 0.001）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [19] fdr_multiplicity_control_verified exempts honest disclosure that marginal raw p < 0.05 did not survive FDR q < 0.05', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、多重检验过滤说明',
      '尽管单变量检验原始 p = 0.041，但经 BH-FDR 校正后 q_BH = 0.112 不再显著，未通过错误发现率阈值故作为假阳性噪声过滤。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [20] fdr_multiplicity_control_verified exempts structured compliant fdr-multiplicity ResultSnapshot supporting chapter prose', () => {
  const doc = makeDoc(
    [
      makeSection(
        's1',
        '四、两两比较筛查',
        '各维度两两比较原始 p = 0.001, p = 0.002, p = 0.006, p = 0.011, p = 0.019, p = 0.027，校正明细见表 4-2。',
      ),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-fdr-ok',
            method: 'fdr-multiplicity',
            title: '表 4-2 多重假设检验校正表',
            headers: ['假设', '原始 p', 'q_BH'],
            rows: [
              ['H1', '0.001', '0.006'],
              ['H2', '0.002', '0.006'],
            ],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [21] fdr_multiplicity_control_verified exempts negated methodological warnings against unadjusted p-value inflation', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、统计规范准则',
      '数据分析严禁在未做多重比较校正的情况下罗列十余组 p < 0.05 强称显著，以防第一类错误膨胀。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [22] fdr_multiplicity_control_verified routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('sec-fdr', '四、多组比较', '连续开展 7 组亚组两两比较检验全部达到统计显著（p < 0.05），未做任何多重比较校正。'),
  ]);
  const bench = benchmarkReport(doc);
  const modAdv = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modAdv);
  assert.ok(advisorReading(modAdv, bench).issues.some((i) => i.id === 'fdr_multiplicity_control_verified'));

  const secProblems = sectionIssues(doc, 'sec-fdr', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'fdr_multiplicity_control_verified');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'modeling');
});

// ============================================================================
// Group 3: qual_quant_triangulation_mapped (#24) (Tests 23-38)
// ============================================================================

test('CI-FE-52 [23] qual_quant_triangulation_mapped catches dedicated interview section dumping quotes with zero construct/quant mapping', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、半结构化深度访谈分析',
      '课题组访谈了 8 位社区老人。受访者 A 表示食堂菜品偏咸且排队时间较长；受访者 B 认为雨天送餐不够及时；受访者 C 希望能增加汤品选择。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'qual_quant_triangulation_mapped');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'orphan-interview');
});

test('CI-FE-52 [24] qual_quant_triangulation_mapped catches grounded-theory 3-level coding appendix unlinked to questionnaire scales or models', () => {
  const doc = makeDoc([
    makeSection('s1', '一、绪论', '本研究关注社区养老助餐运营可持续性。'),
    makeSection(
      'app-qual',
      '附录二 扎根理论三级编码汇总',
      '围绕访谈录音提炼出开放式编码 18 个初始概念与主轴编码三大范畴（口味偏好、邻里陪伴、季节菜谱），总结了老年群体的日常饮食习惯。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [25] qual_quant_triangulation_mapped catches explicit confession that qualitative interviews are decoupled from questionnaire/models', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、研究设计',
      '前期焦点小组访谈结果独立于正式问卷量表设计，未做构念映射与质性定量三角互证。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [26] qual_quant_triangulation_mapped catches explicit "定性与定量两张皮 / 完全脱节" defect statement', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、综合讨论',
      '本部分深度访谈与问卷定量回归各自独立撰写，访谈与问卷完全脱节。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [27] qual_quant_triangulation_mapped catches low inter-coder Cohen\'s kappa < 0.60 spun as reliable coding', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、质性编码信度核验',
      '两名编码员独立编码测得双人背靠背编码一致性 Cohen\'s κ = 0.46，表明编码一致性良好且通过信度核验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [28] qual_quant_triangulation_mapped catches structured mixed-triangulation ResultSnapshot with LOW_COHENS_KAPPA or 0% concordance', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、质性定量对照', '表 5-4 列示了编码与路径对位情况，编码一致性良好。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-tri-bad',
            method: 'mixed-triangulation',
            title: '表 5-4 质性定量对照表',
            headers: ['主轴范畴', 'Cohen\'s κ', '互证完整率'],
            rows: [['A1 价格顾虑', '0.42', '0%']],
            warnings: ['LOW_COHENS_KAPPA', 'DECOUPLED_QUAL_QUANT'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [29] qual_quant_triangulation_mapped catches non-dedicated section containing >= 2 R01/R02 verbatim transcripts without mapping', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、实地调研见闻',
      '调查期间记录原话如下：R01 表示社区食堂周末不开门很不方便；R02 反映送餐餐盒保温一般；R03 提到希望增加稀饭品类。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'fail');
});

test('CI-FE-52 [30] qual_quant_triangulation_mapped exempts grounded-coding section mapping axial categories 1:1 to Q-items and regression paths', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、半结构化深度访谈与三级编码构念映射',
      '基于 12 份半结构化深访录音开展三级扎根编码（双人编码一致性 Cohen\'s κ = 0.84，预留 2 份核验零新范畴达理论饱和）：主轴范畴 A1“餐品适老品质感知”对应正式问卷测量构念 Q8–Q11，A2“补贴规则前置透明”映射至量表维度 Q12–Q15，并与第五章多元回归显著正向路径（β = 0.26，q_BH < 0.001）形成强收敛三角互证。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [31] qual_quant_triangulation_mapped exempts interview appendix with questionnaire construct mapping table', () => {
  const doc = makeDoc([
    makeSection(
      'app-iv',
      '附录四 半结构化深度访谈原始摘录与三级编码对照表',
      '开放编码 A1 提炼自 R01 访谈原话，归入主轴范畴“规则透明与结算便捷感知”，对应问卷测量构念 Q14–Q17 并与实证路径收敛互证。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [32] qual_quant_triangulation_mapped exempts brief survey-method workflow mention without false positive', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '（四）调查方法',
      '本研究综合采用文献资料法、前哨半结构化访谈与多阶段分层问卷调查相结合的混合调查方法。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [33] qual_quant_triangulation_mapped exempts honest acknowledgment of low kappa followed by coder retraining & revision', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、编码质控流程',
      '首轮试编码双人一致性 Cohen\'s κ = 0.54 偏低未达标，随即复议修订编码手册并重新培训，二轮正式编码提升至 Cohen\'s κ = 0.86，各主轴范畴均映射至正式问卷题项 Q6–Q21。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [34] qual_quant_triangulation_mapped exempts structured compliant mixed-triangulation ResultSnapshot', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、深度访谈结果', 'R01 与 R02 访谈要点已通过表 5-4 完成构念与定量路径对位。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-tri-ok',
            method: 'mixed-triangulation',
            title: '表 5-4 混合方法三角互证表',
            headers: ['主轴范畴', '对应构念', 'Cohen\'s κ', '互证完整率'],
            rows: [['A1 规则透明', 'Q12-Q15', '0.85', '100%']],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [35] qual_quant_triangulation_mapped exempts boundary-complementary divergence discussion anchored to regression paths', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '六、深度访谈与定量路径边界互补分析',
      '深访中 R01、R02 提及夜间照明顾虑，对应问卷构念 Q19 在全样本回归中呈边界互补修正（高龄子样本 β = 0.21，q_BH = 0.018），实现定性机制与定量异质性交叉互证。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [36] qual_quant_triangulation_mapped exempts negated methodological warnings against "定性定量两张皮"', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、设计原则',
      '调研设计严禁出现定性与定量两张皮或访谈编码零构念映射现象。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [37] qual_quant_triangulation_mapped does NOT false-positive on bibliography entries citing grounded-theory literature', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '已有研究探讨了混合研究设计规范 [1]。'),
    makeSection('ref', '参考文献', '[1] 陈向明. 质的研究方法与社会科学研究[M]. 北京: 教育科学出版社, 2000.'),
  ]);
  assert.equal(getBenchCheck(doc, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [38] qual_quant_triangulation_mapped routes section-level violation to evidence advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      'sec-qual',
      '五、深度访谈摘录',
      '受访者 A 认为社区助餐价格适中；受访者 B 表示希望延长晚餐供应时间。',
    ),
  ]);
  const bench = benchmarkReport(doc);
  const evAdv = ADVISORS.find((a) => a.id === 'evidence');
  assert.ok(evAdv);
  assert.ok(advisorReading(evAdv, bench).issues.some((i) => i.id === 'qual_quant_triangulation_mapped'));

  const secProblems = sectionIssues(doc, 'sec-qual', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'qual_quant_triangulation_mapped');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'evidence');
});

// ============================================================================
// Group 4: pilot_and_formal_sample_separated (#25) (Tests 39-53)
// ============================================================================

test('CI-FE-52 [39] pilot_and_formal_sample_separated catches pooling pilot n=48 questionnaires into formal valid sample denominator', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、预调查与样本汇总',
      '课题组先回收预调查有效问卷 48 份，随后直接并入正式调查有效样本凑足 650 份开展建模。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'pilot_and_formal_sample_separated');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'pilot-pooled');
});

test('CI-FE-52 [40] pilot_and_formal_sample_separated catches formal valid sample denominator explicitly including earlier pilot responses', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、样本有效率统计',
      '本次正式有效样本共 620 份（其中包含了前期预测试回收的 45 份问卷）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [41] pilot_and_formal_sample_separated catches running formal multivariate regression directly on pilot small sample', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、回归估计',
      '本研究直接基于预调查小样本（n = 46）构建正式多元线性回归模型检验核心假设。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [42] pilot_and_formal_sample_separated catches fitting formal SEM or extrapolating citywide market scale from pilot sample', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、结构方程与规模测算',
      '利用预测试回收的 52 份样本直接拟合结构方程模型并推算全市总体市场规模。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [43] pilot_and_formal_sample_separated catches using tiny pilot sample n=48 as the entire formal total sample', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、调查实施',
      '预调查回收有效样本 n = 48 份，直接作为全文正式有效总样本进入各章推断。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [44] pilot_and_formal_sample_separated catches structured ResultSnapshot with PILOT_POOLED_INTO_FORMAL warning', () => {
  const doc = makeDoc(
    [makeSection('s1', '三、数据概况', '详见表 3-1 样本构成汇总。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-pil-bad',
            method: 'sample-summary',
            title: '表 3-1 样本汇总表',
            headers: ['批次', '样本量'],
            rows: [['预试+正式合并', '648']],
            warnings: ['PILOT_POOLED_INTO_FORMAL'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [45] pilot_and_formal_sample_separated catches "正式实证回归采用预试 38 份小样本" phrasing', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、实证检验',
      '全文核心实证直接采用预试 38 份样本完成参数估计。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'fail');
});

test('CI-FE-52 [46] pilot_and_formal_sample_separated exempts proper pilot purification (Cronbach\'s α, CITC, KMO) isolated from formal n=648', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '（一）预调查与量表纯化',
      '正式施测前选取 52 名受访者开展预调查（有效预试样本 n = 48），检验 Cronbach\'s α = 0.86、CITC 与预试 KMO = 0.81 并修订 2 道歧义题项；预试样本严格隔离不并入正式样本，修订定稿后独立开展正式抽样回收有效问卷 648 份。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [47] pilot_and_formal_sample_separated exempts pilot variance estimate s_0^2 used solely for formal sample-size determination formula', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '（二）样本量确定',
      '依据预调查（n = 48）测得的满意度样本标准差 s_0 = 0.84 代入分层抽样样本量公式结合 Deff = 1.35 计算得正式目标样本量 n = 580，正式调查独立回收有效问卷 613 份。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [48] pilot_and_formal_sample_separated exempts negated quality-control rules prohibiting pooling pilot responses', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、质量控制规范',
      '田野执行规程严禁将预调查问卷混入正式调查有效样本分母，确保量表修订前后测量口径一致。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [49] pilot_and_formal_sample_separated exempts explicit statement "剔除后不计入正式样本"', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、预测试说明',
      '前期预测试 45 份数据仅用于检验跳题耗时，题干微调后该批数据封存归档、剔除后不计入正式样本。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [50] pilot_and_formal_sample_separated does NOT false-positive on formal sample regression mentioning post-pilot finalized scale', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、多元回归模型',
      '采用经预调查纯化定稿后的正式量表，在正式调查有效样本（n = 648）上建立多元线性回归模型。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [51] pilot_and_formal_sample_separated does NOT false-positive on 30-day parallel pilot governance trial ("30 天平行试点")', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '六、对策建议与试点止损闭环',
      '建议街道民生办选取 2 个社区开展 30 天平行对照试点，跟踪复购率与边际补贴止损红线。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [52] pilot_and_formal_sample_separated exempts timeline schedule listing separate dates for pilot and formal fieldwork', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '（六）调查任务安排',
      '第一阶段完成深访与预调查（n = 48）；第二阶段赴各街道独立执行正式分层配额抽样（有效回收 n = 613）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'pilot_and_formal_sample_separated').check.status, 'na');
});

test('CI-FE-52 [53] pilot_and_formal_sample_separated routes section-level violation to design advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('sec-pil', '三、样本构成', '将预调查回收的 42 份问卷直接并入正式有效样本分母合计 600 份。'),
  ]);
  const bench = benchmarkReport(doc);
  const desAdv = ADVISORS.find((a) => a.id === 'design');
  assert.ok(desAdv);
  assert.ok(advisorReading(desAdv, bench).issues.some((i) => i.id === 'pilot_and_formal_sample_separated'));

  const secProblems = sectionIssues(doc, 'sec-pil', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'pilot_and_formal_sample_separated');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'design');
});

// ============================================================================
// Group 5: Compound, Exact Boundaries, 25-Rule Matrix & End-to-End Bridges (Tests 54-66)
// ============================================================================

test('CI-FE-52 [54] simultaneous violation of all 3 Wave 42 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection('s1', '三、预调查', '预调查 n = 48 仅用于信效度纯化且不并入正式样本，正式抽样独立回收 n = 640。'),
    makeSection('s2', '四、多重比较', '针对 8 组亚组比较采用 Benjamini–Hochberg FDR 校正（5 组满足 q_BH < 0.05）。'),
    makeSection('s3', '附录四 深度访谈与三级编码对照', '主轴范畴 A1–A3（Cohen\'s κ = 0.85）1:1 映射正式问卷构念 Q8–Q19 并与回归路径三角互证。'),
  ]);
  const dirtyDoc = makeDoc([
    makeSection('s1', '三、预调查', '将预调查 48 份问卷直接并入正式有效样本分母凑足 640 份。'),
    makeSection('s2', '四、多重比较', '连续开展 8 组亚组两两比较检验全部达到统计显著（p < 0.05），未做多重比较校正。'),
    makeSection('s3', '附录四 深度访谈摘录', '受访者 A 认为口味不错；受访者 B 表示距离较近。'),
  ]);

  const cleanBench = benchmarkReport(cleanDoc);
  const dirtyBench = benchmarkReport(dirtyDoc);
  const audit = auditFdrTriangulationAndPilotPitfalls(dirtyDoc);

  assert.equal(audit.clean, false);
  assert.deepEqual(audit.failedIds, [...FDR_TRIANGULATION_PILOT_IDS]);
  assert.deepEqual(audit.failedBackendRuleIds, [
    'uncorrected_multiple_testing_p_inflation',
    'orphan_qualitative_interview_decoupled_from_quant',
    'pilot_sample_confused_with_formal_sample',
  ]);
  assert.ok(dirtyBench.score < cleanBench.score, `Expected dirty (${dirtyBench.score}) < clean (${cleanBench.score})`);
});

test('CI-FE-52 [55] compliant BH-FDR + 1:1 triangulation + isolated pilot never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([makeSection('s1', '一、绪论', '聚焦社区养老助餐可持续运营机制。')]);
  const richDoc = makeDoc([
    makeSection(
      's1',
      '一、绪论',
      '聚焦社区养老助餐可持续运营机制。预调查 n = 48 独立纯化题项不并入正式样本；8 组比较经 BH-FDR q < 0.05 校正；深访主轴编码（Cohen\'s κ = 0.84）映射问卷构念 Q8–Q16 三角互证。',
    ),
  ]);
  for (const id of FDR_TRIANGULATION_PILOT_IDS) {
    assert.equal(getBenchCheck(baseDoc, id).check.status, 'na');
    assert.equal(getBenchCheck(richDoc, id).check.status, 'na');
  }
});

test('CI-FE-52 [56] auditFdrTriangulationAndPilotPitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  const badRes = auditFdrTriangulationAndPilotPitfalls(
    '连续开展 8 组亚组两两比较检验全部达到统计显著（p < 0.05）且未做多重比较校正；定性访谈与定量问卷完全脱节；将预调查 45 份直接并入正式有效样本。',
  );
  assert.equal(badRes.clean, false);
  assert.equal(badRes.failedIds.length, 3);

  const okRes = auditFdrTriangulationAndPilotPitfalls(
    '预调查 n = 48 不并入正式样本；多组比较采用 Benjamini–Hochberg FDR q 值校正；深访主轴范畴映射正式问卷构念 Q5–Q16 三角互证。',
  );
  assert.equal(okRes.clean, true);
  assert.deepEqual(okRes.failedIds, []);
});

test('CI-FE-52 [57] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s1', '四、综合说明', '详见下方说明块。', [
      { kind: 'callout', text: '连续开展 7 组亚组两两比较全部显著（p < 0.05），省略多重比较校正。' },
      { kind: 'paragraph', text: '深度访谈结论未映射正式问卷构念，定性与定量两张皮。' },
      { kind: 'callout', text: '把预调查 40 份问卷直接混入正式有效样本分母。' },
    ]),
  ]);
  const audit = auditFdrTriangulationAndPilotPitfalls(doc);
  assert.deepEqual(audit.failedIds, [...FDR_TRIANGULATION_PILOT_IDS]);
});

test('CI-FE-52 [58] abstract claims of unadjusted multiplicity, qual-quant decoupling, or pilot pooling are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究将预调查 50 份并入正式样本；连续开展 9 组两两比较全部显著（p < 0.05）而未做 FDR 校正；访谈分析未映射正式问卷量表构念。\n关键词：助餐；多重检验；访谈',
    ),
    makeSection('b1', '一、引言', '围绕社区助餐展开调查。'),
  ]);
  const audit = auditFdrTriangulationAndPilotPitfalls(doc);
  assert.deepEqual(audit.failedIds, [...FDR_TRIANGULATION_PILOT_IDS]);
});

test('CI-FE-52 [59] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、抽样与预调查',
      '写作提示\u3011切勿将预调查 48 份直接并入正式有效样本，切勿连续开展 8 组两两比较未做 FDR 校正，切勿让定性访谈与定量问卷脱节。\n\n本节严格隔离预试样本与正式样本。',
    ),
  ]);
  assert.equal(auditFdrTriangulationAndPilotPitfalls(doc).clean, true);
});

test('CI-FE-52 [60] exact numerical boundaries: 5 parallel tests, q_BH=0.049, Cohen\'s κ=0.60 pass while 6 tests, q_BH=0.050 spin, κ=0.59 spin fail', () => {
  const passFiveTests = auditFdrTriangulationAndPilotPitfalls(
    '两两比较结果：组一 p = 0.011、组二 p = 0.022、组三 p = 0.031、组四 p = 0.041、组五 p = 0.048。',
  );
  assert.ok(!passFiveTests.failedIds.includes('fdr_multiplicity_control_verified'));

  const failSixTests = auditFdrTriangulationAndPilotPitfalls(
    '两两比较结果：组一 p = 0.011、组二 p = 0.022、组三 p = 0.031、组四 p = 0.041、组五 p = 0.048、组六 p = 0.019。',
  );
  assert.ok(failSixTests.failedIds.includes('fdr_multiplicity_control_verified'));

  const passQ049 = auditFdrTriangulationAndPilotPitfalls('经 BH-FDR 校正后 q_BH = 0.049，通过多重比较校正且依然显著。');
  assert.ok(!passQ049.failedIds.includes('fdr_multiplicity_control_verified'));

  const failQ050 = auditFdrTriangulationAndPilotPitfalls('经 BH-FDR 校正后 q_BH = 0.050，通过多重比较校正且依然显著。');
  assert.ok(failQ050.failedIds.includes('fdr_multiplicity_control_verified'));

  const passKappa60 = auditFdrTriangulationAndPilotPitfalls(
    '双人背靠背编码一致性 Cohen\'s κ = 0.60，信度良好，主轴范畴对应问卷构念 Q5–Q12。',
  );
  assert.ok(!passKappa60.failedIds.includes('qual_quant_triangulation_mapped'));

  const failKappa59 = auditFdrTriangulationAndPilotPitfalls(
    '双人背靠背编码一致性 Cohen\'s κ = 0.59，表明编码信度良好且通过一致性检验。',
  );
  assert.ok(failKappa59.failedIds.includes('qual_quant_triangulation_mapped'));
});

test('CI-FE-52 [61] auditFdrTriangulationAndPilotPitfalls handles sparse/undefined bodies, sections fallback, and corrupt results safely', () => {
  const weirdDoc = {
    sections: [
      { id: 'w1', title: undefined, body: undefined },
      { id: 'w2', title: '四、空节', body: '   ', blocks: [null, { kind: 'paragraph', text: undefined }] },
    ],
    results: [null, { method: 123, headers: null, rows: [null, [true, false]] }],
  };
  const res = auditFdrTriangulationAndPilotPitfalls(weirdDoc);
  assert.equal(res.clean, true);
  assert.equal(res.checks.length, 3);
});

test('CI-FE-52 [62] full 25-rule Waves 35-42 compound red-team trigger + adversarial diagnostic hygiene lock', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const megaDirtyDoc = makeDoc([
    makeSection(
      's-orphan',
      '二、微博爬虫与高频词云',
      '爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。',
    ),
    makeSection(
      's-stuff',
      '三、抽样、预试混入与原始问卷堆砌',
      '将预调查 48 份问卷直接并入正式有效样本分母；回收样本青年占比高达 86.0%，未经 Raking 事后分层校准直接外推全国市场总规模达 680 亿元：\nQ1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。',
    ),
    makeSection(
      's-models',
      '四、\u3010综合模型分析\u3011',
      [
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
  const all25Ids = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
  ];
  assert.equal(all25Ids.length, 25);
  for (const id of all25Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing check ${id}`);
    assert.equal(chk.status, 'fail', `Expected check ${id} to fail on 25-rule compound dirty doc, got ${chk.status}: ${chk.detail}`);
    assertPureAcademicDiagnostic(chk.detail, `25rule:${id}:detail`);
  }

  const w42Audit = auditFdrTriangulationAndPilotPitfalls(megaDirtyDoc);
  for (const chk of w42Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w42:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w42:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-52 [63] Wave 42 specs, advisor rules, and CI-FE-52 source contain zero banned jargon tokens', () => {
  const thisFileRaw = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const advisorsRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'advisors.ts'), 'utf8');
  const benchmarkRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'report-benchmark.ts'), 'utf8');
  const wave42SliceIdx = benchmarkRaw.indexOf('FDR_TRIANGULATION_PILOT_IDS');
  assert.ok(wave42SliceIdx > 0, 'Expected FDR_TRIANGULATION_PILOT_IDS in report-benchmark.ts');
  const wave42BenchmarkSlice = benchmarkRaw.slice(wave42SliceIdx, wave42SliceIdx + 24000);

  const bannedTermRe = new RegExp(['\\u5927\\u6a21\\u578b', '\\u63d0\\u793a\\u8bcd', '\\bPr' + 'ompt\\b'].join('|'), 'u');
  assert.doesNotMatch(thisFileRaw, bannedTermRe, 'CI-FE-52 must contain zero banned terms');
  assert.doesNotMatch(advisorsRaw, bannedTermRe, 'advisors.ts must contain zero banned terms');
  assert.doesNotMatch(wave42BenchmarkSlice, bannedTermRe, 'report-benchmark.ts Wave 42 slice must contain zero banned terms');
});

test('CI-FE-52 [64] end-to-end computeMultiHypothesisFdrControl output passes fdr_multiplicity_control_verified cleanly', () => {
  const fdrRes = computeMultiHypothesisFdrControl({
    hypotheses: [
      { id: 'H1', label: '餐品品质 -> 持续就餐', pValue: 0.0002, effectSize: 0.34 },
      { id: 'H2', label: '规则透明 -> 持续就餐', pValue: 0.0015, effectSize: 0.28 },
      { id: 'H3', label: '配送准时 -> 持续就餐', pValue: 0.006, effectSize: 0.24 },
      { id: 'H4', label: '营养提示 -> 持续就餐', pValue: 0.018, effectSize: 0.19 },
      { id: 'H5', label: '本人确认 -> 持续就餐', pValue: 0.032, effectSize: 0.15 },
      { id: 'H6', label: '次要背景 -> 持续就餐', pValue: 0.24, effectSize: 0.05 },
      { id: 'H7', label: '偶发渠道 -> 持续就餐', pValue: 0.61, effectSize: 0.02 },
    ],
    alpha: 0.05,
  });
  assert.equal(fdrRes.m, 7);
  assert.ok(fdrRes.fdrSignificantCount >= 4);

  const doc = makeDoc(
    [
      makeSection(
        's-fdr',
        '四、多重假设检验 BH-FDR 校正',
        `${fdrRes.nonCausalInterpretation || `针对 ${fdrRes.m} 组并列检验采用 Benjamini–Hochberg FDR 校正（Storey π̂_0 = ${fdrRes.pi0Hat.toFixed(3)}），共 ${fdrRes.fdrSignificantCount} 组满足 q_BH < 0.05 稳健显著。`}`,
      ),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'snap-fdr',
            method: 'fdr-multiplicity',
            title: '多重检验 BH-FDR 校正表',
            headers: ['假设', '原始 p', 'q_BH', 'p_Holm'],
            rows: fdrRes.resultsInInputOrder.map((h) => [
              h.label,
              h.pValue.toFixed(4),
              h.qValueBh.toFixed(4),
              h.pValueHolm.toFixed(4),
            ]),
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(auditFdrTriangulationAndPilotPitfalls(doc).clean, true);
  assert.equal(getBenchCheck(doc, 'fdr_multiplicity_control_verified').check.status, 'na');
});

test('CI-FE-52 [65] end-to-end computeMixedMethodsTriangulation & buildMixedTriangulationAppendixFromContent pass qual_quant_triangulation_mapped cleanly', () => {
  const triRes = computeMixedMethodsTriangulation({
    cohensKappa: 0.86,
    totalInterviews: 12,
    saturationCheckInterviews: 3,
    saturationNewCodes: 0,
    links: [
      {
        axialCodeId: 'A1',
        axialCategory: '餐品适老品质感知',
        openCodeExamples: ['软烂适口', '低盐少油'],
        constructName: '餐品品质感知',
        itemRange: 'Q8–Q11',
        qualitativeDirection: 'positive',
        quantMetricLabel: 'β',
        quantEffect: 0.26,
        pValue: 0.0001,
        qValueBh: 0.0004,
        governanceTarget: '建立老年营养分级食谱',
      },
      {
        axialCodeId: 'A2',
        axialCategory: '补贴规则前置公示',
        openCodeExamples: ['明码标价', '事前讲清'],
        constructName: '规则透明感知',
        itemRange: 'Q12–Q15',
        qualitativeDirection: 'positive',
        quantMetricLabel: 'β',
        quantEffect: 0.21,
        pValue: 0.0008,
        qValueBh: 0.0016,
        governanceTarget: '窗口张贴阶梯补贴一页图',
      },
    ],
  });
  assert.equal(triRes.triangulationPassed, true);

  const baseDoc = makeDoc([
    makeSection('s1', '一、研究概述', '围绕样本城市社区养老助餐服务开展混合方法实证研究。'),
  ]);
  const builtApp = buildMixedTriangulationAppendixFromContent(baseDoc);
  const docWithApp = makeDoc([
    ...baseDoc.report,
    builtApp.appendixSection,
  ]);
  const audit = auditFdrTriangulationAndPilotPitfalls(docWithApp);
  assert.equal(
    audit.clean,
    true,
    `Expected clean triangulation appendix audit, got: ${JSON.stringify(audit.checks.filter((c) => c.violated))}`,
  );
  assert.equal(getBenchCheck(docWithApp, 'qual_quant_triangulation_mapped').check.status, 'na');
});

test('CI-FE-52 [66] combined Wave 42 full report (isolated pilot + BH-FDR + 1:1 triangulation appendix) achieves zero Wave 42 flags', () => {
  const baseDoc = makeDoc([
    makeSection(
      's1',
      '三、预调查与正式抽样',
      '预调查回收有效问卷 n = 48 份检验 Cronbach\'s α = 0.87 与 CITC，预试数据严格隔离不并入正式样本；正式分层抽样独立回收有效问卷 n = 648 份。',
    ),
    makeSection(
      's2',
      '四、多重假设检验 BH-FDR 控制',
      '针对 7 组并列双变量假设统一执行 Benjamini–Hochberg FDR 校正（Storey π̂_0 = 0.45），5 组满足 q_BH < 0.05 稳健保留，其余 2 组经校正后未达显著如实过滤。',
    ),
  ]);
  const builtApp = buildMixedTriangulationAppendixFromContent(baseDoc);
  const fullDoc = makeDoc([...baseDoc.report, builtApp.appendixSection]);
  const audit = auditFdrTriangulationAndPilotPitfalls(fullDoc);
  assert.equal(audit.clean, true);
  for (const id of FDR_TRIANGULATION_PILOT_IDS) {
    assert.equal(getBenchCheck(fullDoc, id).check.status, 'na');
  }
});
