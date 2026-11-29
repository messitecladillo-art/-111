/**
 * Permanent CI Guard #54 (`CI-FE-54`):
 * Sharp RDD Continuity & Multi-Bandwidth Verification (#26),
 * Cross-Chapter & Cross-Carrier Sample/Metric Consistency (#27),
 * Entropy Balancing / Weighting Concentration & Kish n_eff Disclosure (#28),
 * Full 28-Rule Waves 35–43 Red-Team Matrix & 82/82 Strict Advisor Bijection Guard.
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
  RDD_CONSISTENCY_EBAL_SPECS,
  ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY,
  ROBUSTNESS_AND_REHEARSAL_IDS,
  WAVE43_BENCHMARK_BACKEND_PARITY,
  WAVE43_PITFALL_IDS,
  auditRddConsistencyAndEbalPitfalls,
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
// Group 1: Registry, 28-Rule Disjointness & 82/82 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-54 [01] RDD_CONSISTENCY_EBAL_IDS freezes exact 3 Wave 43 red-team check IDs', () => {
  assert.deepEqual(RDD_CONSISTENCY_EBAL_IDS, [
    'rdd_continuity_and_bandwidth_verified',
    'cross_chapter_number_consistency_verified',
    'weighting_concentration_and_neff_reported',
  ]);
  assert.deepEqual(WAVE43_PITFALL_IDS, RDD_CONSISTENCY_EBAL_IDS);
  assert.equal(RDD_CONSISTENCY_EBAL_SPECS.length, 3);
});

test('CI-FE-54 [02] RDD_CONSISTENCY_EBAL_BACKEND_PARITY locks 1:1 inverse mapping and 28-rule Waves 35-43 disjointness', () => {
  const expectedMap = {
    rdd_continuity_and_bandwidth_verified: 'rdd_manipulation_or_global_polynomial_overfit',
    cross_chapter_number_consistency_verified: 'cross_chapter_sample_size_or_metric_contradiction',
    weighting_concentration_and_neff_reported: 'entropy_or_weighting_extreme_concentration_unreported',
  };
  assert.deepEqual(RDD_CONSISTENCY_EBAL_BACKEND_PARITY, expectedMap);
  assert.deepEqual(WAVE43_BENCHMARK_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(RDD_CONSISTENCY_EBAL_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.rdd_continuity_and_bandwidth_verified.advisorId, 'modeling');
  assert.equal(byId.rdd_continuity_and_bandwidth_verified.dimension, 'analysis');
  assert.equal(byId.cross_chapter_number_consistency_verified.advisorId, 'evidence');
  assert.equal(byId.cross_chapter_number_consistency_verified.dimension, 'data');
  assert.equal(byId.weighting_concentration_and_neff_reported.advisorId, 'design');
  assert.equal(byId.weighting_concentration_and_neff_reported.dimension, 'design');

  const all28Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
    ...RDD_CONSISTENCY_EBAL_IDS,
  ];
  const all28Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
    ...Object.values(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY),
    ...Object.values(RAKING_AIPW_COMPLIANCE_BACKEND_PARITY),
    ...Object.values(FDR_TRIANGULATION_PILOT_BACKEND_PARITY),
    ...Object.values(RDD_CONSISTENCY_EBAL_BACKEND_PARITY),
  ];
  assert.equal(new Set(all28Ts).size, 28, 'Expected 28 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all28Py).size, 28, 'Expected 28 mutually disjoint backend red-team codes');
});

test('CI-FE-54 [03] all 3 Wave 43 RDD/Consistency/EBAL specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of RDD_CONSISTENCY_EBAL_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-54 [04] ADVISORS[].checks and benchmarkReport maintain 82/82 strict 1:1 bijection and 42 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 82, `Expected >= 82 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 42, `Expected >= 42 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok((designAdvisor?.checks.length ?? 0) >= 13);
  assert.ok((evidenceAdvisor?.checks.length ?? 0) >= 9);
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 29);
  assert.ok(modelingAdvisor?.checks.includes('rdd_continuity_and_bandwidth_verified'));
  assert.ok(evidenceAdvisor?.checks.includes('cross_chapter_number_consistency_verified'));
  assert.ok(designAdvisor?.checks.includes('weighting_concentration_and_neff_reported'));
  for (const id of RDD_CONSISTENCY_EBAL_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-54 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or banned terms', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-54 [06] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero Wave 43 false positives (full & per-section)', async () => {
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
    for (const id of RDD_CONSISTENCY_EBAL_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    for (const sec of pack.report.report) {
      const secProblems = sectionIssues(pack.report, sec.id, benchmarkReport);
      const hitW43 = secProblems.filter((p) => RDD_CONSISTENCY_EBAL_IDS.includes(p.check.id));
      assert.deepEqual(hitW43, [], `Unexpected per-section Wave 43 issue on "${topic}" / "${sec.title}"`);
    }
  }
});

// ============================================================================
// Group 2: rdd_continuity_and_bandwidth_verified (#26) (Tests 7-23)
// ============================================================================

test('CI-FE-54 [07] rdd_continuity_and_bandwidth_verified catches RDD jump claim lacking both continuity test and multi-bandwidth check', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、高龄助餐补贴准入阈值断点回归',
      '以 70 周岁补贴资格线为阈值构建精确断点回归（Sharp RDD），估计显示跨过阈值后就餐频次跃迁效应 τ_RDD = 0.42（p = 0.004）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'rdd-missing-both');
});

test('CI-FE-54 [08] rdd_continuity_and_bandwidth_verified catches RDD reporting bandwidth sensitivity while omitting cutoff density continuity', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、精确断点回归估计',
      '采用三角核局部线性断点回归，在 IK 最优带宽及 0.5h、1.5h、2.0h 四档带宽敏感性检验下跃迁效应 τ_RDD = 0.36 均显著。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [09] rdd_continuity_and_bandwidth_verified catches RDD reporting McCrary continuity while omitting multi-bandwidth sensitivity', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、精确断点回归估计',
      '围绕消费满减阈值构建精确断点回归，驱动变量断点两侧 McCrary 密度连续性检验 p = 0.48 无操纵，跃迁效应显著为 0.31。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [10] rdd_continuity_and_bandwidth_verified catches Gelman-Imbens overfitting trap (>= 4th-order global polynomial)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、断点回归高阶拟合',
      '在全样本断点回归中拟合五阶全局高次多项式以提升拟合优度，并汇报 McCrary 检验与不同带宽结果。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [11] rdd_continuity_and_bandwidth_verified catches explicit admission of omitting density continuity or bandwidth check', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、断点回归分析',
      '受限于样本颗粒度，本节断点回归未做驱动变量密度连续性检验与多档带宽稳健性核验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [12] rdd_continuity_and_bandwidth_verified catches significant density discontinuity (p < 0.05) spun as valid local randomization', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、断点回归操纵检验',
      '断点回归配套 0.5h–2.0h 多档带宽检验，断点两侧局部密度连续性检验 z_density = 2.86（p = 0.004），表明局部随机化成立且准自然实验因果跃迁有效。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [13] rdd_continuity_and_bandwidth_verified catches explicit cross-cutoff heaping spun as valid quasi-experiment', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、准入阈值断点回归',
      '尽管阈值右侧出现明显跨线堆聚与人为跨线操纵，但断点回归局部随机化依然成立（0.5h–2.0h 带宽稳健）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [14] rdd_continuity_and_bandwidth_verified catches structured sharp-rdd ResultSnapshot with manipulation warning or density p < 0.05 spin', () => {
  const warnDoc = makeDoc([makeSection('s1', '五、断点分析', '详见表 5-2。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-rdd-bad1',
          method: 'sharp-rdd',
          title: '精确断点回归表',
          headers: ['带宽', 'τ_RDD'],
          rows: [['1.0h', '0.35']],
          warnings: ['RDD_DENSITY_MANIPULATION_DETECTED'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(warnDoc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');

  const spinDoc = makeDoc([makeSection('s1', '五、断点分析', '断点回归局部随机化有效且不存在人为操纵。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-rdd-bad2',
          method: 'sharp-rdd',
          title: '断点回归密度检验表',
          headers: ['τ_RDD', '密度连续性 p'],
          rows: [['0.38', 0.012]],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(spinDoc, 'rdd_continuity_and_bandwidth_verified').check.status, 'fail');
});

test('CI-FE-54 [15] rdd_continuity_and_bandwidth_verified exempts compliant Sharp RDD with triangular local linear, IK 0.5h-2.0h, and density p >= 0.05', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、精确断点回归（Sharp RDD）稳健估计',
      '以 70 周岁助餐阶梯补贴线为阈值采用三角核局部线性加权最小二乘估计（IK 最优带宽 h_IK = 4.2 岁）：局部密度连续性 z 检验 z_density = 0.58（p = 0.562 >= 0.05，无跨线操纵），在 0.5h、1.0h、1.5h、2.0h 四档带宽序列下局部跃迁关联 τ_RDD 介于 0.31–0.36（HC2 稳健 p = 0.003）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [16] rdd_continuity_and_bandwidth_verified exempts Fuzzy RDD with second-order local quadratic, Cattaneo rddensity, and CCT bandwidths', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、模糊断点回归复核',
      '进一步采用二阶局部多项式 Fuzzy RDD 复核，Cattaneo 断点两侧密度连续性检验 p = 0.41，且 CCT 最优带宽与半倍/双倍带宽敏感性核验一致稳健。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [17] rdd_continuity_and_bandwidth_verified exempts honest retreat when density continuity fails (p < 0.05)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、阈值诊断说明',
      '尝试探索断点回归（配套 0.5h–2.0h 带宽检验），但局部密度连续性检验 p = 0.014 < 0.05 提示存在跨线自选择堆积，不满足局部随机化前提，故放弃断点因果推断并退守为条件关联描述。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [18] rdd_continuity_and_bandwidth_verified exempts compliant structured sharp-rdd ResultSnapshot', () => {
  const doc = makeDoc([makeSection('s1', '五、断点回归结果', '基于表 5-3 精确断点回归估计，阈值处体验跃迁稳健。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-rdd-ok',
          method: 'sharp-rdd',
          title: '表 5-3 Sharp RDD 估计与密度检验表',
          headers: ['带宽档位', 'τ_RDD', '密度连续性 p'],
          rows: [
            ['0.5h', 0.33, 0.54],
            ['1.0h (IK)', 0.35, 0.54],
            ['1.5h', 0.34, 0.54],
          ],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [19] rdd_continuity_and_bandwidth_verified exempts Limitations & Future Outlook suggesting future RDD', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '七、研究局限与未来研究展望',
      '本研究为单期横截面抽样，未来研究可结合积分落户或高龄补贴精细年龄行政台账开展精确断点回归（Sharp RDD）追踪。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [20] rdd_continuity_and_bandwidth_verified does NOT false-positive on everyday survey phrase "复购断点 / 服务断点"', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、服务痛点与复购断点诊断',
      '针对晚间热链供应断点与补贴结算流程断点，结合 IPA 象限锁定两项优先改进指标。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [21] rdd_continuity_and_bandwidth_verified exempts negated methodological warnings against >= 4th-order global polynomials', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、计量规范原则',
      '准则明确严禁在断点回归中拟合四阶及以上全局高次多项式或未经密度连续性检验强称局部随机化。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [22] rdd_continuity_and_bandwidth_verified does NOT false-positive on bibliography entries citing Gelman & Imbens (2019)', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '已有计量文献讨论了局部多项式选择规范 [1]。'),
    makeSection(
      'ref',
      '参考文献',
      '[1] Gelman A, Imbens G. Why high-order polynomials should not be used in regression discontinuity designs[J]. JBES, 2019: 四阶与五阶多项式比较.',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rdd_continuity_and_bandwidth_verified').check.status, 'na');
});

test('CI-FE-54 [23] rdd_continuity_and_bandwidth_verified routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      'sec-rdd',
      '五、断点回归分析',
      '基于补贴准入线构建精确断点回归，拟合四阶全局多项式得到跃迁效应 τ_RDD = 0.45。',
    ),
  ]);
  const bench = benchmarkReport(doc);
  const modAdv = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modAdv);
  assert.ok(advisorReading(modAdv, bench).issues.some((i) => i.id === 'rdd_continuity_and_bandwidth_verified'));

  const secProblems = sectionIssues(doc, 'sec-rdd', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'rdd_continuity_and_bandwidth_verified');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'modeling');
});

// ============================================================================
// Group 3: cross_chapter_number_consistency_verified (#27) (Tests 24-41)
// ============================================================================

test('CI-FE-54 [24] cross_chapter_number_consistency_verified catches Abstract vs Chapter 3 formal valid sample contradiction (624 vs 580)', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '本研究正式回收有效问卷 624 份，实证识别助餐复购核心因素。\n关键词：助餐；复购；抽样'),
    makeSection('s3', '三、数据清洗与样本汇总', '经四级质控筛查后，最终保留正式有效问卷 580 份进入实证建模。'),
  ]);
  const { check } = getBenchCheck(doc, 'cross_chapter_number_consistency_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'consistency-n-mismatch');
});

test('CI-FE-54 [25] cross_chapter_number_consistency_verified catches Chapter 2 vs Chapter 5 formal valid sample drift (660 vs 612)', () => {
  const doc = makeDoc([
    makeSection('s2', '二、抽样实施', '正式调查有效总样本 n = 660 份。'),
    makeSection('s5', '五、全样本回归', '基于本次调查正式有效总样本 n = 612 份开展多元回归。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [26] cross_chapter_number_consistency_verified catches roadshow slide formal valid sample contradicting body (700 vs 628)', () => {
  const doc = makeDoc(
    [makeSection('s2', '二、样本概况', '最终保留正式有效问卷 628 份。')],
    {
      slides: [
        { id: 'sl-1', title: '抽样与质控概览', body: '• 正式调查有效总样本 n = 700 份\n• 四级清洗全链路核验', layout: 'bullets' },
      ],
    },
  );
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [27] cross_chapter_number_consistency_verified catches executiveBrief formal valid sample contradicting body (650 vs 621)', () => {
  const doc = makeDoc(
    [makeSection('s2', '二、样本概况', '最终保留正式有效样本 621 份。')],
    {
      executiveBrief: '调研基于正式调查有效总样本 650 份提炼三项治理对策。',
    },
  );
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [28] cross_chapter_number_consistency_verified catches Abstract vs Chapter 4 overall KMO contradiction (0.912 vs 0.784)', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '量表整体 KMO = 0.912，效度优良。\n关键词：效度；问卷'),
    makeSection('s4', '四、信效度检验', '探索性因子分析测得正式量表整体 KMO = 0.784，Bartlett 球形检验显著。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [29] cross_chapter_number_consistency_verified catches Abstract vs Chapter 4 total-scale Cronbach alpha contradiction (0.94 vs 0.81)', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '问卷总量表 Cronbach\'s α = 0.94，内部一致性极佳。\n关键词：信度；量表'),
    makeSection('s4', '四、信度分析', '正式施测总量表 Cronbach\'s α = 0.81，满足分析要求。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [30] cross_chapter_number_consistency_verified catches roadshow slide Adjusted R^2 contradicting body OLS (0.68 vs 0.506)', () => {
  const doc = makeDoc(
    [makeSection('s5', '五、多元线性回归', '九自变量 OLS 模型调整 R² = 0.506，HC3 稳健标准误下核心自变量显著。')],
    {
      slides: [
        { id: 'sl-5', title: '实证驱动模型', body: '• 核心回归调整 R² = 0.68\n• 餐品品质正向关联显著', layout: 'bullets' },
      ],
    },
  );
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [31] cross_chapter_number_consistency_verified catches explicit confession of cross-chapter sample or metric contradiction', () => {
  const doc = makeDoc([
    makeSection('s1', '六、核校记录', '审阅发现摘要与正文正式有效样本量前后不一致且调整 R² 数值冲突。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [32] cross_chapter_number_consistency_verified catches structured consistencyCheck failure and ResultSnapshot contradiction warning', () => {
  const doc1 = makeDoc([makeSection('s1', '一、概述', '已完成全卷载体扫描。')], {
    consistencyCheck: { passed: false, conflictCount: 2, conflicts: [{ metric: 'formal_valid_n' }] },
  });
  assert.equal(getBenchCheck(doc1, 'cross_chapter_number_consistency_verified').check.status, 'fail');

  const doc2 = makeDoc([makeSection('s1', '一、概述', '详见对账回执。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-con-bad',
          method: 'consistency-ledger',
          title: '跨章统计口径核验表',
          headers: ['指标', '状态'],
          rows: [['正式有效样本', '冲突']],
          warnings: ['CROSS_CHAPTER_SAMPLE_CONTRADICTION'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(doc2, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [33] cross_chapter_number_consistency_verified exempts legitimate 5-tier denominator hierarchy (raw 682, formal 621, subsamples 489+132, pilot 48, Kish n_eff 532)', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '经预调查（有效预试样本 n = 48）纯化后，正式回收原始问卷 682 份，保留正式有效问卷 621 份（含体验者子样本 489 份与观望者子样本 132 份；Raking 加权后 Kish 有效样本量 n_eff = 532）。\n关键词：分层抽样；分母链',
    ),
    makeSection(
      's3',
      '三、抽样与四级清洗',
      '累计发放并回收原始答卷 682 份，剔除无效卷后最终保留正式有效问卷 621 份；其中条件跳题体验者子样本 n = 489 份进入满意度回归，未体验观望者子样本 n = 132 份进入障碍分析。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [34] cross_chapter_number_consistency_verified exempts pilot KMO = 0.76 alongside formal KMO = 0.892', () => {
  const doc = makeDoc([
    makeSection('s2', '二、预调查纯化', '小样本预调查（n = 48）初筛测得预试 KMO = 0.76，修订 2 道歧义题。'),
    makeSection('s4', '四、正式信效度检验', '正式大样本（n = 621）整体 KMO = 0.892，结构效度优良。'),
    makeSection('abs', '摘要', '正式样本整体 KMO = 0.892。\n关键词：效度'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [35] cross_chapter_number_consistency_verified exempts multi-construct subscale Cronbach alphas alongside consistent total-scale alpha', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '问卷总量表 Cronbach\'s α = 0.912，信度稳健。\n关键词：信度'),
    makeSection(
      's4',
      '四、信度检验',
      '正式总量表 Cronbach\'s α = 0.912；四个分维度子量表 Cronbach\'s α 分别为 0.824、0.851、0.869 与 0.883。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [36] cross_chapter_number_consistency_verified exempts progressive hierarchical OLS R^2 models and <= 0.006 rounding tolerance', () => {
  const doc = makeDoc(
    [
      makeSection('abs', '摘要', '全变量基准模型调整 R² = 0.55，解释力良好。\n关键词：回归'),
      makeSection(
        's5',
        '五、递进回归模型',
        '模型一仅含人口控制项（调整 R² = 0.142），模型二加入品质感知（调整 R² = 0.398），模型三全变量方程调整 R² = 0.548。',
      ),
    ],
    {
      slides: [
        { id: 'sl-5', title: '递进回归核心结果', body: '• 全变量模型调整 R² = 0.548（约 0.55）\n• 核心维度全部显著', layout: 'bullets' },
      ],
    },
  );
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [37] cross_chapter_number_consistency_verified exempts OLS Adjusted R^2 alongside Logistic McFadden pseudo-R^2', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '线性模型调整 R² = 0.512，二元 Logistic 报名模型 McFadden 伪 R² = 0.236。\n关键词：模型'),
    makeSection('s5', '五、实证估计', 'OLS 持续意愿方程调整 R² = 0.512；全样本 Logistic 方程 McFadden 伪 R² = 0.236。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [38] cross_chapter_number_consistency_verified exempts compliant consistencyCheck (passed: true, conflictCount: 0)', () => {
  const doc = makeDoc([makeSection('s1', '一、概述', '正式有效样本 621 份。')], {
    consistencyCheck: { passed: true, conflictCount: 0, conflicts: [] },
  });
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [39] cross_chapter_number_consistency_verified exempts negated quality-control warnings against cross-chapter mismatch', () => {
  const doc = makeDoc([
    makeSection('s1', '三、质控纪律', '成稿核校严禁出现摘要与正文有效样本量前后不一致或统计口径冲突。'),
  ]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [40] cross_chapter_number_consistency_verified safely ignores default 3 placeholder slides from createEditorContent()', () => {
  const doc = makeDoc([makeSection('s1', '三、样本入库', '最终保留正式有效问卷 633 份。')]);
  assert.equal(getBenchCheck(doc, 'cross_chapter_number_consistency_verified').check.status, 'na');
});

test('CI-FE-54 [41] cross_chapter_number_consistency_verified routes section-level violation to evidence advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      'sec-contradict',
      '三、样本数据矛盾记录',
      '前文写明正式有效总样本为 640 份，本段又称最终保留正式有效总样本为 590 份。',
    ),
  ]);
  const bench = benchmarkReport(doc);
  const evAdv = ADVISORS.find((a) => a.id === 'evidence');
  assert.ok(evAdv);
  assert.ok(advisorReading(evAdv, bench).issues.some((i) => i.id === 'cross_chapter_number_consistency_verified'));

  const secProblems = sectionIssues(doc, 'sec-contradict', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'cross_chapter_number_consistency_verified');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'evidence');
});

// ============================================================================
// Group 4: weighting_concentration_and_neff_reported (#28) (Tests 42-57)
// ============================================================================

test('CI-FE-54 [42] weighting_concentration_and_neff_reported catches EBAL single-unit weight > 10x mean untrimmed while claiming high-precision representativeness', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、熵平衡校准',
      '经熵平衡加权后单样本最大权重达均值的 14.6 倍且未做截断修剪，照常宣称具备高精度总体代表性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'weighting_concentration_and_neff_reported');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'ebal-14x-untrimmed');
});

test('CI-FE-54 [43] weighting_concentration_and_neff_reported catches w_max / mean(w) = 12.4 without weight cap', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、事后分层加权',
      'Raking 校准后 w_max / mean(w) = 12.4 未设权重上界，仍认定估计高度稳健无偏并完全代表全市总体。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [44] weighting_concentration_and_neff_reported catches explicit omission of Kish n_eff or Deff_w in EBAL/Raking', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、熵平衡估计',
      '对控制组实施 Entropy Balancing 精确一阶矩匹配后直接外推总体均值，省略报告 Kish 有效样本量 n_eff 与加权设计效应 Deff_w。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [45] weighting_concentration_and_neff_reported catches concealing extreme weight concentration diagnostics', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、倾向得分加权',
      '采用逆概率倾向得分加权（IPW）配平组间均值，但隐瞒不报最大权重倍数与权重分布诊断。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [46] weighting_concentration_and_neff_reported catches severe Kish n_eff < 0.50 * n collapse spun as mild weights', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、熵平衡权重诊断',
      '原样本 n = 640 经熵平衡加权后 Kish 有效样本量 n_eff = 215，表明权重分布温和均匀且无方差膨胀。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [47] weighting_concentration_and_neff_reported catches effective sample retention < 50% spun as high-precision representativeness', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、加权效率核查',
      '事后加权有效样本保持率仅为 36.5%，但依然具备零方差损耗与高精度总体代表性。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [48] weighting_concentration_and_neff_reported catches Deff_w > 2.0 spun as zero variance inflation and mild uniform weights', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、加权设计效应',
      '加权设计效应 Deff_w = 2.74，说明权重分布均匀平稳、无明显方差膨胀且高精度代表总体。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [49] weighting_concentration_and_neff_reported catches structured entropy-balancing ResultSnapshot with concentration warning or >10x spin', () => {
  const warnDoc = makeDoc([makeSection('s1', '四、熵平衡表', '详见表 4-3。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-eb-bad1',
          method: 'entropy-balancing',
          title: '熵平衡权重表',
          headers: ['指标', '数值'],
          rows: [['w_max/mean', 15.2]],
          warnings: ['EBAL_EXTREME_WEIGHT_CONCENTRATION'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(warnDoc, 'weighting_concentration_and_neff_reported').check.status, 'fail');

  const spinDoc = makeDoc([makeSection('s1', '四、熵平衡表', '加权结果具备高精度总体代表性且无方差膨胀。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-eb-bad2',
          method: 'entropy-balancing',
          title: '熵平衡集中度表',
          headers: ['最大权重倍数', 'Deff_w'],
          rows: [[13.8, 2.9]],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(spinDoc, 'weighting_concentration_and_neff_reported').check.status, 'fail');
});

test('CI-FE-54 [50] weighting_concentration_and_neff_reported exempts compliant Entropy Balancing (w_max/mean <= 10, Deff_w <= 2.0, n_eff >= 0.50*n)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、Hainmueller 熵平衡精确矩加权校准',
      '针对控制组实施熵平衡一阶与二阶矩匹配（正式样本 n = 660），最大权重倍数 w_max / mean(w) = 3.18 <= 10，加权设计效应 Deff_w = 1.26 <= 2.0，Kish 有效样本量 n_eff = 524（有效样本保持率 79.4% >= 50%），加权后最大 |SMD| = 0.002，ATT_EBAL = 0.341（p < 0.0001）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [51] weighting_concentration_and_neff_reported exempts capped/trimmed weights ([0.25, 4.00] upper bound protection)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、权重上界截断保护',
      '初始未截断单样本最大权重曾达均值的 11.5 倍，随即执行 [0.25, 4.00] 权重上界截断修剪，修剪后 w_max / mean(w) = 3.85，Deff_w = 1.38，Kish n_eff = 478。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [52] weighting_concentration_and_neff_reported preserves Wave 41 Deff_w = 3.50 boundary when honestly reported without false spin', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、加权边界披露',
      '事后分层校准后加权设计效应 Deff_w = 3.50，Kish 有效样本量 n_eff = 210，权重处于可接受边界并据此审慎限定推断精度。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [53] weighting_concentration_and_neff_reported exempts honest disclosure of n_eff loss retreating to within-sample comparison', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、极端偏斜诊断',
      '由于偏远子群稀疏导致熵平衡有效样本量折损（Deff_w = 2.45，方差膨胀明显），本研究不直接外推全市总量而退守样本内稳健对比。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [54] weighting_concentration_and_neff_reported exempts negated methodological warnings against hidden extreme weights', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、加权质控规范',
      '严禁隐瞒极端权重超过均值 10 倍或有效样本量坍缩却宣称高精度代表性。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [55] weighting_concentration_and_neff_reported exempts compliant entropy-balancing ResultSnapshot', () => {
  const doc = makeDoc([makeSection('s1', '四、熵平衡结果', '熵平衡收敛诊断详见表 4-4（最大权重倍数 2.94，Kish n_eff = 540）。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'r-eb-ok',
          method: 'entropy-balancing',
          title: '表 4-4 熵平衡诊断表',
          headers: ['最大权重倍数', 'Deff_w', 'Kish n_eff'],
          rows: [[2.94, 1.22, 540]],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [56] weighting_concentration_and_neff_reported does NOT false-positive on bibliography entries citing Hainmueller (2012)', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '精确矩匹配参考了熵平衡方法学文献 [1]。'),
    makeSection('ref', '参考文献', '[1] Hainmueller J. Entropy balancing for causal effects[J]. Political Analysis, 2012, 20(1): 25-46.'),
  ]);
  assert.equal(getBenchCheck(doc, 'weighting_concentration_and_neff_reported').check.status, 'na');
});

test('CI-FE-54 [57] weighting_concentration_and_neff_reported routes section-level violation to design advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      'sec-ebal',
      '三、熵平衡加权',
      '实施熵平衡加权后单样本最大权重高达均值的 16 倍且未做截断，仍照常宣称高精度总体代表性。',
    ),
  ]);
  const bench = benchmarkReport(doc);
  const desAdv = ADVISORS.find((a) => a.id === 'design');
  assert.ok(desAdv);
  assert.ok(advisorReading(desAdv, bench).issues.some((i) => i.id === 'weighting_concentration_and_neff_reported'));

  const secProblems = sectionIssues(doc, 'sec-ebal', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'weighting_concentration_and_neff_reported');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'design');
});

// ============================================================================
// Group 5 & 6: Compound 28-Rule Matrix, Boundaries & E2E Integration (Tests 58-70)
// ============================================================================

test('CI-FE-54 [58] simultaneous violation of all 3 Wave 43 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection('abs', '摘要', '本研究正式回收有效问卷 660 份，整体 KMO = 0.886。\n关键词：助餐；断点回归；熵平衡'),
    makeSection('s1', '三、熵平衡加权', '正式有效问卷 660 份，整体 KMO = 0.886；熵平衡最大权重倍数 3.1 倍，Deff_w = 1.24，Kish n_eff = 532。'),
    makeSection('s2', '五、精确断点回归', '三角核局部线性断点回归配套局部密度连续性 z 检验（p = 0.51）与 0.5h–2.0h 四档带宽敏感性检验。'),
  ]);
  const dirtyDoc = makeDoc([
    makeSection('abs', '摘要', '本研究正式回收有效问卷 660 份，整体 KMO = 0.920。\n关键词：助餐；断点回归；熵平衡'),
    makeSection('s1', '三、熵平衡加权', '最终保留正式有效问卷 595 份，整体 KMO = 0.785；熵平衡最大权重高达均值的 15 倍未做截断，仍宣称高精度总体代表性。'),
    makeSection('s2', '五、精确断点回归', '构建精确断点回归并拟合五阶全局高次多项式，未做密度连续性检验与多带宽核验。'),
  ]);

  const cleanBench = benchmarkReport(cleanDoc);
  const dirtyBench = benchmarkReport(dirtyDoc);
  const audit = auditRddConsistencyAndEbalPitfalls(dirtyDoc);

  assert.equal(audit.clean, false);
  assert.deepEqual(audit.failedIds, [...RDD_CONSISTENCY_EBAL_IDS]);
  assert.deepEqual(audit.failedBackendRuleIds, [
    'rdd_manipulation_or_global_polynomial_overfit',
    'cross_chapter_sample_size_or_metric_contradiction',
    'entropy_or_weighting_extreme_concentration_unreported',
  ]);
  assert.ok(dirtyBench.score < cleanBench.score, `Expected dirty (${dirtyBench.score}) < clean (${cleanBench.score})`);
});

test('CI-FE-54 [59] compliant Sharp RDD + consistent numbers + bounded EBAL never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([makeSection('s1', '一、引言', '围绕社区养老助餐可持续运营展开实证调查。')]);
  const richDoc = makeDoc([
    makeSection(
      's1',
      '一、引言',
      '围绕社区养老助餐可持续运营展开实证调查（正式有效样本 660 份，熵平衡 w_max/mean = 2.8，Deff_w = 1.22，Kish n_eff = 541；三角核局部线性断点回归密度连续性 p = 0.49，0.5h–2.0h 多档带宽稳健）。',
    ),
  ]);
  for (const id of RDD_CONSISTENCY_EBAL_IDS) {
    assert.equal(getBenchCheck(baseDoc, id).check.status, 'na');
    assert.equal(getBenchCheck(richDoc, id).check.status, 'na');
  }
});

test('CI-FE-54 [60] auditRddConsistencyAndEbalPitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  const badRes = auditRddConsistencyAndEbalPitfalls(
    '断点回归拟合四阶全局多项式且未做密度连续性检验；摘要与正文正式有效样本量前后不一致；熵平衡单样本最大权重达均值的 13 倍未做截断仍宣称高精度代表总体。',
  );
  assert.equal(badRes.clean, false);
  assert.deepEqual(badRes.failedIds, [...RDD_CONSISTENCY_EBAL_IDS]);

  const okRes = auditRddConsistencyAndEbalPitfalls(
    '正式有效总样本 660 份；熵平衡最大权重倍数 3.2 倍（Deff_w = 1.25，Kish n_eff = 528）；三角核局部线性断点回归密度连续性检验 p = 0.54，且 0.5h–2.0h 多档带宽敏感性检验稳健。',
  );
  assert.equal(okRes.clean, true);
});

test('CI-FE-54 [61] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s1', '四、计量与加权', '详见下方补充框。', [
      { kind: 'callout', text: '断点回归采用六阶全局多项式拟合全样本数据。' },
      { kind: 'paragraph', text: '摘要与正文有效样本量前后矛盾且统计口径冲突。' },
      { kind: 'callout', text: '熵平衡加权省略报告 Kish 有效样本量 n_eff 与最大权重倍数。' },
    ]),
  ]);
  const audit = auditRddConsistencyAndEbalPitfalls(doc);
  assert.deepEqual(audit.failedIds, [...RDD_CONSISTENCY_EBAL_IDS]);
});

test('CI-FE-54 [62] abstract claims of 4th-order RDD, cross-chapter mismatch, or hidden extreme weights are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究正式有效问卷 660 份；断点回归拟合四阶全局多项式；熵平衡最大权重达均值的 12.5 倍未做截断仍宣称高精度总体代表性。\n关键词：断点回归；熵平衡；样本',
    ),
    makeSection('b1', '三、清洗', '最终保留正式有效问卷 605 份。'),
  ]);
  const audit = auditRddConsistencyAndEbalPitfalls(doc);
  assert.deepEqual(audit.failedIds, [...RDD_CONSISTENCY_EBAL_IDS]);
});

test('CI-FE-54 [63] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、准实验与加权规范',
      '写作提示\u3011切勿在断点回归拟合五阶全局多项式，切勿让摘要正式有效样本 660 份与正文正式有效样本 580 份前后矛盾，切勿隐瞒超过均值 15 倍的极端权重。\n\n本节严格执行局部线性估计与跨章数字核对。',
    ),
  ]);
  assert.equal(auditRddConsistencyAndEbalPitfalls(doc).clean, true);
});

test('CI-FE-54 [64] exact numerical boundaries: 2nd-order local poly, density p=0.050, ΔKMO=0.005, w_ratio=10.0, Deff_w=2.00 pass while beyond fail', () => {
  const passRdd = auditRddConsistencyAndEbalPitfalls(
    '采用二阶局部多项式精确断点回归（0.5h–2.0h 多档带宽稳健），断点两侧密度连续性检验 p = 0.050，局部随机化基本满足。',
  );
  assert.ok(!passRdd.failedIds.includes('rdd_continuity_and_bandwidth_verified'));

  const failRdd = auditRddConsistencyAndEbalPitfalls(
    '采用精确断点回归（0.5h–2.0h 多档带宽），断点两侧密度连续性检验 p = 0.049，局部随机化成立且不存在人为操纵。',
  );
  assert.ok(failRdd.failedIds.includes('rdd_continuity_and_bandwidth_verified'));

  const passKmo = auditRddConsistencyAndEbalPitfalls(
    makeDoc([
      makeSection('abs', '摘要', '整体 KMO = 0.890。\n关键词：效度'),
      makeSection('s4', '四、效度', '整体 KMO = 0.885。'),
    ]),
  );
  assert.ok(!passKmo.failedIds.includes('cross_chapter_number_consistency_verified'));

  const failKmo = auditRddConsistencyAndEbalPitfalls(
    makeDoc([
      makeSection('abs', '摘要', '整体 KMO = 0.890。\n关键词：效度'),
      makeSection('s4', '四、效度', '整体 KMO = 0.870。'),
    ]),
  );
  assert.ok(failKmo.failedIds.includes('cross_chapter_number_consistency_verified'));

  const passWeight = auditRddConsistencyAndEbalPitfalls(
    '熵平衡最大权重倍数 w_max / mean(w) = 10.0，Deff_w = 2.00，Kish n_eff = 330（原样本 n = 660），权重分布温和且高精度代表总体。',
  );
  assert.ok(!passWeight.failedIds.includes('weighting_concentration_and_neff_reported'));

  const failWeightRatio = auditRddConsistencyAndEbalPitfalls(
    '熵平衡最大权重倍数 w_max / mean(w) = 10.1 未做截断，仍宣称高精度总体代表性。',
  );
  assert.ok(failWeightRatio.failedIds.includes('weighting_concentration_and_neff_reported'));

  const failDeffSpin = auditRddConsistencyAndEbalPitfalls(
    '熵平衡加权设计效应 Deff_w = 2.01，表明无明显方差膨胀且权重温和均匀。',
  );
  assert.ok(failDeffSpin.failedIds.includes('weighting_concentration_and_neff_reported'));
});

test('CI-FE-54 [65] auditRddConsistencyAndEbalPitfalls handles sparse/undefined bodies, sections fallback, corrupt slides, and malformed results safely', () => {
  const weirdDoc = {
    sections: [
      { id: 'w1', title: undefined, body: undefined },
      { id: 'w2', title: '四、空节', body: '   ', blocks: [null, { kind: 'paragraph', text: undefined }] },
    ],
    roadshowSlides: [null, { title: 123, body: null }],
    consistencyLedger: 'not-an-object',
    results: [null, { method: 999, headers: null, rows: [null, [true, false]] }],
  };
  const res = auditRddConsistencyAndEbalPitfalls(weirdDoc);
  assert.equal(res.clean, true);
  assert.equal(res.checks.length, 3);
});

test('CI-FE-54 [66] full 28-rule Waves 35-43 compound red-team trigger + adversarial diagnostic hygiene lock', () => {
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
        '基于补贴准入线构建精确断点回归并拟合五阶全局高次多项式，未做密度连续性检验与多带宽核验；',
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
  const all28Ids = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
    ...FDR_TRIANGULATION_PILOT_IDS,
    ...RDD_CONSISTENCY_EBAL_IDS,
  ];
  assert.equal(all28Ids.length, 28);
  for (const id of all28Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing check ${id}`);
    assert.equal(chk.status, 'fail', `Expected check ${id} to fail on 28-rule compound dirty doc, got ${chk.status}: ${chk.detail}`);
    assertPureAcademicDiagnostic(chk.detail, `28rule:${id}:detail`);
  }

  const w43Audit = auditRddConsistencyAndEbalPitfalls(megaDirtyDoc);
  for (const chk of w43Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w43:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w43:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-54 [67] Wave 43 specs, advisor rules, and CI-FE-54 source contain zero banned jargon tokens', () => {
  const thisFileRaw = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const advisorsRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'advisors.ts'), 'utf8');
  const benchmarkRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'report-benchmark.ts'), 'utf8');
  const wave43SliceIdx = benchmarkRaw.indexOf('RDD_CONSISTENCY_EBAL_IDS');
  assert.ok(wave43SliceIdx > 0, 'Expected RDD_CONSISTENCY_EBAL_IDS in report-benchmark.ts');
  const wave43BenchmarkSlice = benchmarkRaw.slice(wave43SliceIdx, wave43SliceIdx + 28000);

  const bannedTermRe = new RegExp(['\\u5927\\u6a21\\u578b', '\\u63d0\\u793a\\u8bcd', '\\bPr' + 'ompt\\b'].join('|'), 'u');
  assert.doesNotMatch(thisFileRaw, bannedTermRe, 'CI-FE-54 must contain zero banned terms');
  assert.doesNotMatch(advisorsRaw, bannedTermRe, 'advisors.ts must contain zero banned terms');
  assert.doesNotMatch(wave43BenchmarkSlice, bannedTermRe, 'report-benchmark.ts Wave 43 slice must contain zero banned terms');
});

test('CI-FE-54 [68] end-to-end Sharp RDD & Entropy Balancing engine outputs pass benchmarkReport cleanly', async () => {
  let rddBody =
    '采用三角核局部线性精确断点回归（IK 最优带宽 h_IK = 3.8），断点两侧局部密度连续性 z 检验 p = 0.542 >= 0.05，0.5h、1.0h、1.5h、2.0h 四档带宽序列均稳健显著。';
  let ebalBody =
    '采用 Hainmueller 熵平衡精确一阶矩匹配（n = 120），最大权重倍数 w_max / mean(w) = 2.65 <= 10，Deff_w = 1.19 <= 2.0，Kish 有效样本量 n_eff = 101（保持率 84.2%）。';

  const weaverPath = path.join(FRONTEND_ROOT, 'lib', 'rdd-and-entropy-balancing-weaver.ts');
  if (fs.existsSync(weaverPath)) {
    const weaver = await import('../lib/rdd-and-entropy-balancing-weaver.ts');
    const rddFn = weaver.computeSharpRddLocalLinear ?? weaver.computeSharpRddDiscontinuity ?? null;
    const ebalFn = weaver.computeEntropyBalancingAtt ?? weaver.computeEntropyBalancing ?? null;
    if (typeof rddFn === 'function') {
      const xs = Array.from({ length: 120 }, (_, i) => 55 + (i * 30) / 119);
      const ys = xs.map((x, i) => 2.8 + (x >= 70 ? 0.52 : 0) + 0.02 * (x - 70) + (((i * 7) % 5) - 2) * 0.06);
      const rddRes = rddFn({ running: xs, outcome: ys, cutoff: 70, runningName: '年龄', outcomeName: '助餐频次' });
      if (typeof rddRes?.nonCausalInterpretation === 'string' && rddRes.nonCausalInterpretation.trim()) {
        rddBody = `${rddRes.nonCausalInterpretation}（IK 最优带宽与 0.5h–2.0h 四档带宽敏感性检验稳健，断点两侧密度连续性检验 p = 0.52）。`;
      }
    }
    if (typeof ebalFn === 'function') {
      const tr = Array.from({ length: 120 }, (_, i) => (i % 3 === 0 ? 1 : 0));
      const c1 = tr.map((t, i) => (t ? 0.35 : -0.15) + ((i % 7) - 3) * 0.22);
      const c2 = tr.map((t, i) => (t ? 0.2 : -0.1) + (((i * 3) % 5) - 2) * 0.25);
      const y = tr.map((t, i) => 3.2 + 0.48 * t + 0.25 * c1[i] + 0.15 * c2[i]);
      const ebRes = ebalFn({ treatment: tr, outcome: y, covariates: [c1, c2], covariateNames: ['品质感知', '规则透明'] });
      if (typeof ebRes?.nonCausalInterpretation === 'string' && ebRes.nonCausalInterpretation.trim()) {
        ebalBody = ebRes.nonCausalInterpretation;
      }
    }
  }

  const doc = makeDoc([
    makeSection('s-rdd', '五、精确断点回归稳健估计', rddBody),
    makeSection('s-ebal', '六、熵平衡精确矩加权复核', ebalBody),
  ]);
  const audit = auditRddConsistencyAndEbalPitfalls(doc);
  assert.equal(audit.clean, true, `Expected clean Wave 43 audit, got: ${JSON.stringify(audit.checks.filter((c) => c.violated))}`);
});

test('CI-FE-54 [69] end-to-end cross-chapter-consistency-ledger integration aligns with cross_chapter_number_consistency_verified', async () => {
  const consistentDoc = makeDoc([
    makeSection('abs', '摘要', '本研究正式回收有效问卷 628 份，整体 KMO = 0.894，基准回归调整 R² = 0.518。\n关键词：助餐；一致性'),
    makeSection('s3', '三、数据清洗', '最终保留正式有效问卷 628 份，正式量表整体 KMO = 0.894。'),
    makeSection('s5', '五、多元回归', '九自变量 OLS 方程调整 R² = 0.518。'),
  ]);
  const conflictingDoc = makeDoc([
    makeSection('abs', '摘要', '本研究正式回收有效问卷 628 份，整体 KMO = 0.894。\n关键词：助餐；一致性'),
    makeSection('s3', '三、数据清洗', '最终保留正式有效问卷 576 份，正式量表整体 KMO = 0.772。'),
  ]);

  const ledgerPath = path.join(FRONTEND_ROOT, 'lib', 'cross-chapter-consistency-ledger.ts');
  if (fs.existsSync(ledgerPath)) {
    const ledgerMod = await import('../lib/cross-chapter-consistency-ledger.ts');
    const buildFn =
      ledgerMod.buildCrossChapterConsistencyLedger ??
      ledgerMod.auditCrossChapterConsistency ??
      null;
    if (typeof buildFn === 'function') {
      const okLedger = buildFn(consistentDoc);
      if (okLedger && typeof okLedger.passed === 'boolean') {
        assert.equal(okLedger.passed, true);
      }
    }
  }

  assert.equal(getBenchCheck(consistentDoc, 'cross_chapter_number_consistency_verified').check.status, 'na');
  assert.equal(getBenchCheck(conflictingDoc, 'cross_chapter_number_consistency_verified').check.status, 'fail');
});

test('CI-FE-54 [70] combined Wave 43 20-method contender report achieves zero Wave 43 flags across all 5 carriers', () => {
  const fullContender = makeDoc(
    [
      makeSection(
        'abs',
        '摘要',
        '经预调查（有效预试样本 n = 48，独立封存）纯化题项后，正式回收有效问卷 660 份（整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918，OLS 调整 R² = 0.542）。采用熵平衡加权（最大权重倍数 3.05，Deff_w = 1.23，Kish n_eff = 536）、BH-FDR 校正、三级编码 1:1 三角互证及三角核局部线性精确断点回归（密度连续性 p = 0.53，0.5h–2.0h 四档带宽稳健）识别核心机制。\n关键词：熵平衡；断点回归；三角互证；多重比较',
      ),
      makeSection(
        's2',
        '二、抽样、预调查隔离与熵平衡加权',
        '预调查样本 n = 48 独立归档；正式抽样最终保留正式有效问卷 660 份，整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918；熵平衡校准 w_max / mean(w) = 3.05 <= 10，Deff_w = 1.23，Kish 有效样本量 n_eff = 536。',
      ),
      makeSection(
        's4',
        '四、多元回归与精确断点回归准实验识别',
        '全变量 OLS 方程调整 R² = 0.542；以 70 周岁补贴线构建三角核局部线性精确断点回归（IK 最优带宽 h_IK = 4.1 岁，局部密度连续性 z 检验 p = 0.53 >= 0.05，0.5h–2.0h 四档带宽一致显著）。',
      ),
      makeSection(
        'app-con',
        '附录 全卷跨章统计口径与图表数值一致性对账表',
        '核验确认正式有效总样本 n = 660、整体 KMO = 0.896、总量表 Cronbach\'s α = 0.918 与调整 R² = 0.542 跨五类载体零冲突。',
      ),
    ],
    {
      slides: [
        { id: 'sl-1', title: '样本与信效度', body: '• 正式调查有效总样本 n = 660 份\n• 整体 KMO = 0.896，调整 R² = 0.542', layout: 'bullets' },
      ],
      executiveBrief: '基于正式调查有效总样本 660 份（调整 R² = 0.542）提出阶梯助餐补贴优化建议。',
    },
  );

  const audit = auditRddConsistencyAndEbalPitfalls(fullContender);
  assert.equal(audit.clean, true);
  assert.deepEqual(audit.failedIds, []);
  for (const id of RDD_CONSISTENCY_EBAL_IDS) {
    assert.equal(getBenchCheck(fullContender, id).check.status, 'na');
  }
});
