/**
 * Permanent CI Guard #58 (`CI-FE-58`):
 * Honest Uplift Sample Splitting & Positive Qini Targeting Verification (#32),
 * Conjoint Part-Worth WTP Negative Price Slope & Range-Normalized RI% Verification (#33),
 * GB/T 7714—2015 Citation Provenance, Zero Placeholder & Zero Orphan Padding Verification (#34),
 * Full 34-Rule Waves 35–45 Red-Team Matrix & 88/88 Strict Advisor Bijection Guard.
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
  UPLIFT_CONJOINT_CITATION_BACKEND_PARITY,
  UPLIFT_CONJOINT_CITATION_IDS,
  UPLIFT_CONJOINT_CITATION_SPECS,
  WAVE45_BENCHMARK_BACKEND_PARITY,
  WAVE45_PITFALL_IDS,
  auditUpliftConjointAndCitationPitfalls,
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

function makeRef(id, overrides = {}) {
  return {
    ...emptyReference('J'),
    id,
    authors: ['王建民', '刘芳'],
    title: '城市社区老年助餐服务可持续供给研究',
    source: '统计研究',
    year: '2024',
    volume: '41',
    issue: '3',
    pages: '45-58',
    verification: 'verified',
    ...overrides,
  };
}

function getBenchCheck(doc, checkId) {
  const bench = benchmarkReport(doc);
  const found = bench.checks.find((c) => c.id === checkId);
  assert.ok(found, `Expected benchmarkReport check "${checkId}" to exist`);
  return { bench, check: found };
}

// ============================================================================
// Group 1: Registry, 34-Rule Disjointness & 88/88 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-58 [01] UPLIFT_CONJOINT_CITATION_IDS freezes exact 3 Wave 45 red-team check IDs', () => {
  assert.deepEqual(UPLIFT_CONJOINT_CITATION_IDS, [
    'honest_uplift_and_qini_targeting_verified',
    'conjoint_wtp_price_slope_verified',
    'citation_provenance_and_no_placeholder_verified',
  ]);
  assert.deepEqual(WAVE45_PITFALL_IDS, UPLIFT_CONJOINT_CITATION_IDS);
  assert.equal(UPLIFT_CONJOINT_CITATION_SPECS.length, 3);
});

test('CI-FE-58 [02] UPLIFT_CONJOINT_CITATION_BACKEND_PARITY locks 1:1 inverse mapping and 34-rule Waves 35-45 disjointness', () => {
  const expectedMap = {
    honest_uplift_and_qini_targeting_verified: 'uplift_in_sample_overfit_or_negative_qini_targeting',
    conjoint_wtp_price_slope_verified: 'conjoint_wtp_price_sign_positive_or_utility_extrapolation',
    citation_provenance_and_no_placeholder_verified: 'fabricated_placeholder_citation_or_uncited_bibliography_padding',
  };
  assert.deepEqual(UPLIFT_CONJOINT_CITATION_BACKEND_PARITY, expectedMap);
  assert.deepEqual(WAVE45_BENCHMARK_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(UPLIFT_CONJOINT_CITATION_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.honest_uplift_and_qini_targeting_verified.advisorId, 'modeling');
  assert.equal(byId.honest_uplift_and_qini_targeting_verified.dimension, 'analysis');
  assert.equal(byId.conjoint_wtp_price_slope_verified.advisorId, 'modeling');
  assert.equal(byId.conjoint_wtp_price_slope_verified.dimension, 'analysis');
  assert.equal(byId.citation_provenance_and_no_placeholder_verified.advisorId, 'evidence');
  assert.equal(byId.citation_provenance_and_no_placeholder_verified.dimension, 'compliance');

  const all34Ts = [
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
    ...UPLIFT_CONJOINT_CITATION_IDS,
  ];
  const all34Py = [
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
    ...Object.values(UPLIFT_CONJOINT_CITATION_BACKEND_PARITY),
  ];
  assert.equal(new Set(all34Ts).size, 34, 'Expected 34 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all34Py).size, 34, 'Expected 34 mutually disjoint backend red-team codes');
});

test('CI-FE-58 [03] all 3 Wave 45 Uplift/Conjoint/Citation specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of UPLIFT_CONJOINT_CITATION_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-58 [04] ADVISORS[].checks and benchmarkReport maintain >= 88 strict 1:1 bijection and >= 48 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 88, `Expected >= 88 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 48, `Expected >= 48 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const figuresAdvisor = ADVISORS.find((a) => a.id === 'figures');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');

  assert.ok((designAdvisor?.checks.length ?? 0) >= 13);
  assert.ok((evidenceAdvisor?.checks.length ?? 0) >= 10);
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 33);
  assert.ok((figuresAdvisor?.checks.length ?? 0) >= 7);
  assert.ok((writingAdvisor?.checks.length ?? 0) >= 15);
  assert.ok((deliveryAdvisor?.checks.length ?? 0) >= 10);

  assert.ok(modelingAdvisor?.checks.includes('honest_uplift_and_qini_targeting_verified'));
  assert.ok(modelingAdvisor?.checks.includes('conjoint_wtp_price_slope_verified'));
  assert.ok(evidenceAdvisor?.checks.includes('citation_provenance_and_no_placeholder_verified'));
  for (const id of UPLIFT_CONJOINT_CITATION_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-58 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or banned terms', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-58 [06] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero Wave 45 false positives (full & per-section)', async () => {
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
    for (const id of UPLIFT_CONJOINT_CITATION_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    for (const sec of pack.report.report) {
      const secProblems = sectionIssues(pack.report, sec.id, benchmarkReport);
      const hitW45 = secProblems.filter((p) => UPLIFT_CONJOINT_CITATION_IDS.includes(p.check.id));
      assert.deepEqual(hitW45, [], `Unexpected per-section Wave 45 issue on "${topic}" / "${sec.title}"`);
    }
  }
});

// ============================================================================
// Group 2: honest_uplift_and_qini_targeting_verified (#32) (Tests 7-28)
// ============================================================================

test('CI-FE-58 [07] compliant Athey-Imbens honest sample-split uplift tree with AUUC > 0 passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-up',
      '五、异质性增益树与预算优先靶向策略',
      '采用 Athey–Imbens 诚实样本分割（50% 探索集寻优分裂点、50% 诚实估计集独立测算叶节点条件处理关联与 Welch\'s t 标准误），构建三叶策略树：诚实估计集 Qini 曲线下面积 AUUC = 0.086 > 0，Top-30% 高敏客群靶向增益达随机基线的 2.15 倍，且叶净增益显著高于边际补贴成本（c = 0.12）。',
    ),
  ]);
  const res = auditUpliftConjointAndCitationPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [08] compliant 5-fold cross-fitted causal forest uplift estimation passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-cf',
      '五、交叉拟合异质性处理效应评估',
      '通过五折交叉拟合（cross-fitting）因果森林估计个体条件处理关联 CATE，样本外 Qini 系数 AUUC = 0.064，优先投放前 30% 高敏长者可显著节约预算。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [09] honest retreat when Qini AUUC <= 0 refusing subsidy expansion passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-retreat',
      '五、靶向增益核验与审慎退守',
      '经诚实样本分割检验发现诚实估计集 Qini 曲线面积 AUUC = -0.018 <= 0，靶向策略未优于随机基线，故本文暂缓差异化补贴扩面，退守普惠窗口基础改进。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [10] prescriptive warning against in-sample uplift tree resubstitution and negative Qini push is exempted', () => {
  const doc = makeDoc([
    makeSection(
      's-rule',
      '二、靶向建模纪律',
      '本研究严禁在同一样本内既建树又计算叶节点增益，杜绝在 AUUC <= 0 时强推大规模补贴扩面。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [11] future research outlook mentioning uplift causal tree as prospective extension is exempted', () => {
  const doc = makeDoc([
    makeSection(
      's-lim',
      '八、研究局限与展望',
      '未来研究若采集多期随机券核销日志，可进一步引入诚实因果树与 Uplift 靶向模型优化补贴分配。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [12] flags in-sample uplift tree growing and leaf CATE estimation on the exact same sample', () => {
  const doc = makeDoc([
    makeSection(
      's-bad1',
      '五、异质性增益树分析',
      '本研究在全部 620 份同一样本上既建树分裂又直接估计各叶节点处理增益 CATE，筛选出高响应老年群体。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-58 [13] flags explicit omission of honest sample splitting or cross-fitting in uplift modeling', () => {
  const doc = makeDoc([
    makeSection(
      's-bad2',
      '五、Uplift 靶向投放模型',
      '受样本规模限制本文未做诚实样本分割与交叉拟合，直接汇报样本内重代入估计的叶节点增益率达 28.4%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [14] flags negative Qini AUUC (-0.032) still pushing aggressive subsidy expansion', () => {
  const doc = makeDoc([
    makeSection(
      's-bad3',
      '五、Qini 靶向曲线评估',
      '诚实样本分割测得 Qini AUUC = -0.032，但本文仍建议按该模型在全县大规模扩面推行高额定向餐补。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [15] flags zero Qini AUUC (0.000) still recommending priority targeted rollout', () => {
  const doc = makeDoc([
    makeSection(
      's-bad4',
      '五、靶向收益核验',
      '诚实估计集测得 AUUC = 0.000，本文继续推荐按预测分位数全面推广定向补贴方案。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [16] flags Qini curve below random diagonal baseline while pushing targeted expansion', () => {
  const doc = makeDoc([
    makeSection(
      's-bad5',
      '五、增益曲线诊断',
      '诚实估计集上 Qini 曲线位于随机投放对角线下方，却仍然强推高补贴靶向扩面工程。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [17] flags targeting net gain below marginal intervention cost while pushing expansion', () => {
  const doc = makeDoc([
    makeSection(
      's-bad6',
      '五、成本收益靶向决策',
      '诚实策略树测算各叶节点靶向净增益均低于边际投放成本，但仍建议全面加大补贴扩面力度。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [18] flags uplift tree execution omitting any mention of honest sample splitting or cross-fitting', () => {
  const doc = makeDoc([
    makeSection(
      's-bad7',
      '五、策略树靶向客群识别',
      '本研究构建异质性增益树识别出高龄独居高增益叶节点（预测增益 0.34），据此制定定向补贴名单。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [19] passes when honest sample-split protocol in section 2 backs uplift tree results in section 5', () => {
  const doc = makeDoc([
    makeSection('s2', '二、诚实样本分割设计', '将有效样本按 1:1 随机划分为探索集与诚实估计集，杜绝过拟合。'),
    makeSection('s5', '五、增益树靶向结果', '基于策略树锁定 Top-30% 高响应社区长者（AUUC = 0.078 > 0）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [20] flags structured honest-uplift-qini ResultSnapshot with non-positive AUUC cell', () => {
  const doc = makeDoc(
    [makeSection('s5', '五、靶向评估', '结果见表 5-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-up-neg',
            title: '表 5-1 增益树 Qini 汇总表',
            method: 'honest-uplift-qini',
            headers: ['模型', 'AUUC', 'Top-30% 增益'],
            rows: [['诚实策略树', -0.024, 0.88]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [21] flags structured ResultSnapshot carrying UPLIFT_IN_SAMPLE_OVERFIT warning code', () => {
  const doc = makeDoc(
    [makeSection('s5', '五、靶向评估', '结果汇总见表 5-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-up-warn',
            title: '增益树估计表',
            method: 'honest-uplift-qini',
            warnings: ['UPLIFT_IN_SAMPLE_OVERFIT'],
            headers: ['叶节点', '效应'],
            rows: [['叶1', 0.31]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [22] flags structured ResultSnapshot carrying QINI_AUUC_NON_POSITIVE warning without retreat', () => {
  const doc = makeDoc(
    [makeSection('s5', '五、靶向评估', '建议按此策略树全面推广。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-up-qwarn',
            title: 'Qini 检验表',
            method: 'honest-uplift-qini',
            warnings: ['QINI_AUUC_NON_POSITIVE'],
            headers: ['指标', '值'],
            rows: [['Top30', 0.92]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'fail');
});

test('CI-FE-58 [23] passes structured honest-uplift-qini ResultSnapshot with positive AUUC = 0.091', () => {
  const doc = makeDoc(
    [makeSection('s5', '五、增益树靶向结果', '构建异质性增益树筛选高敏客群，详见表 5-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-up-ok',
            title: '表 5-1 诚实增益树 Qini 表',
            method: 'honest-uplift-qini',
            headers: ['模型', 'AUUC', 'Top-30% 增益倍数'],
            rows: [['诚实策略树', 0.091, 2.18]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [24] abstract summary mentioning Qini AUUC > 0 when body has honest split passes cleanly', () => {
  const doc = makeDoc([
    makeSection('abs', '摘要', '基于异质性增益树（AUUC = 0.082）锁定优先补贴人群。\n关键词：助餐；增益树'),
    makeSection('s5', '五、诚实增益树估计', '采用探索集与诚实估计集对半分割估计叶节点净增益（AUUC = 0.082 > 0）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [25] standard CART classification tree without uplift/treatment targeting claim does not trigger #32', () => {
  const doc = makeDoc([
    makeSection('s5', '五、分类决策树特征筛选', '采用十折交叉验证决策树预测满意度高低分类准确率达 81.4%。'),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [26] bibliography entry citing Athey & Imbens (2016) honest causal tree never triggers #32', () => {
  const doc = makeDoc([
    makeSection('s4', '四、回归分析', '多元线性回归调整 R² = 0.528。'),
    makeSection(
      'ref',
      '参考文献',
      '[1] Athey S, Imbens G. Recursive partitioning for heterogeneous causal effects[J]. PNAS, 2016, 113(27): 7353-7360.',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'honest_uplift_and_qini_targeting_verified').check.status, 'na');
});

test('CI-FE-58 [27] advisorReading routes honest_uplift_and_qini_targeting_verified failure to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s5', '五、增益树', '在同一样本内既建树分裂又计算叶节点增益 CATE。'),
  ]);
  const bench = benchmarkReport(doc);
  const modeling = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modeling);
  assert.ok(advisorReading(modeling, bench).issues.some((c) => c.id === 'honest_uplift_and_qini_targeting_verified'));
});

test('CI-FE-58 [28] sectionIssues isolates honest_uplift_and_qini_targeting_verified to the offending section', () => {
  const doc = makeDoc([
    makeSection('s-ok', '四、描述统计', '样本年龄结构均衡。'),
    makeSection('s-bad', '五、增益树', 'Qini AUUC = -0.045，仍建议全面扩面推行高额补贴。'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-ok', benchmarkReport).some((p) => p.check.id === 'honest_uplift_and_qini_targeting_verified'),
    false,
  );
  const bad = sectionIssues(doc, 's-bad', benchmarkReport).find(
    (p) => p.check.id === 'honest_uplift_and_qini_targeting_verified',
  );
  assert.ok(bad);
  assert.equal(bad.advisor.id, 'modeling');
});

// ============================================================================
// Group 3: conjoint_wtp_price_slope_verified (#33) (Tests 29-50)
// ============================================================================

test('CI-FE-58 [29] compliant conjoint analysis with negative price slope, RI% = 100%, and valid WTP passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-cj',
      '六、正交联合分析分值效用与边际支付意愿测算',
      '基于 12 张正交轮廓卡（含“均不选择”退出基线）执行零和效应编码回归：价格效用斜率 β_price = -0.164（Student\'s t = -6.42, p < 0.0001），各属性效用极差相对重要度分别为配餐低盐营养 RI = 41.2%、单餐价格 RI = 33.8%、保温配送 RI = 25.0%（合计 100.0%）；推导得低盐软烂升级边际支付意愿 WTP = 2.85 元/餐（95% CI 为 2.12 至 3.58 元）。',
    ),
  ]);
  const res = auditUpliftConjointAndCitationPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [30] honest conjoint retreat refusing to compute WTP when price slope >= 0 passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-honest',
      '六、联合分析价格弹性异常诊断',
      '预回归显示单餐价格梯度过窄导致价格效用系数 β_price = +0.012 非负，边际支付意愿失去经济学解释意义，故本文停止报告 WTP 并仅汇报各非价格属性的零和分值效用。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [31] prescriptive methodological guard banning positive-price WTP and cross-scale raw coefficient ranking passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-rule',
      '二、偏好测量规范',
      '联合分析严禁在价格效用斜率非负时强算正支付溢价或伪 WTP，亦不得跨不同量纲直接比较原始回归系数大小。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [32] conjoint part-worth relative importance analysis without WTP claim passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-ri',
      '六、服务属性分值效用分析',
      '采用效应编码估计三项服务属性分值效用，按效用极差计算相对重要度 RI% 依次为口味 48.0%、距离 31.0%、时段 21.0%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [33] flags conjoint reporting positive WTP when β_price > 0 (e.g. β_price = +0.085)', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad1',
      '六、联合分析与支付意愿',
      '离散选择模型估计得价格效用斜率 β_price = +0.085，据此套用公式算得营养配餐边际支付意愿 WTP = 6.40 元/餐。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjoint_wtp_price_slope_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-58 [34] flags conjoint reporting WTP when β_price = 0.000', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad2',
      '六、离散选择支付溢价',
      '联合分析回归测得价格系数 beta_price = 0.000，消费者对热链送餐的支付溢价达 12.0 元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [35] flags near-zero negative price slope (β_price = -0.0003) exploding into astronomical pseudo-WTP', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad3',
      '六、边际支付意愿测算',
      '模型测得价格斜率 β_price = -0.0003，相除算得单餐保温包装支付意愿 WTP 高达 1,680 元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [36] flags prose admitting upward-sloping demand / positive price utility while reporting positive WTP', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad4',
      '六、联合分析结果',
      '回归显示价格属性效用系数显著为正（需求曲线反常向上倾斜），同时测得品质升级支付意愿为 4.5 元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [37] flags cross-sentence positive price coefficient in section that claims willingness to pay extra', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad5',
      '六、套餐偏好联合分析',
      '正交卡片回归测得价格效用参数 = 0.14。进一步换算表明长者愿意多支付 5.2 元升级低糖套餐。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [38] flags cross-scale unnormalized raw regression coefficient comparison for attribute importance', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad6',
      '六、属性重要度排序',
      '联合分析未经效用极差归一，跨不同量纲直接比较原始回归系数大小判定配送距离比单餐价格更重要。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [39] flags ranking attribute importance directly by raw unstandardized part-worth coefficients', () => {
  const doc = makeDoc([
    makeSection(
      's-cj-bad7',
      '六、联合分析权重判定',
      '本文直接拿各属性的原始回归系数大小排序衡量属性重要度高低。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [40] flags structured conjoint-wtp ResultSnapshot with non-negative price slope cell', () => {
  const doc = makeDoc(
    [makeSection('s6', '六、联合分析', '估计见表 6-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-cj-pos',
            title: '表 6-1 联合分析支付意愿表',
            method: 'conjoint-wtp',
            headers: ['属性', 'β_price', 'WTP(元)'],
            rows: [['低盐菜单', 0.065, 8.2]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [41] flags structured conjoint-wtp ResultSnapshot carrying PRICE_SLOPE_NON_NEGATIVE warning', () => {
  const doc = makeDoc(
    [makeSection('s6', '六、联合分析', '汇总见表 6-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-cj-warn',
            title: '联合分析 WTP 表',
            method: 'conjoint-wtp',
            warnings: ['CONJOINT_PRICE_SLOPE_NON_NEGATIVE'],
            headers: ['属性', '分值效用'],
            rows: [['保温配送', 0.42]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [42] flags structured ResultSnapshot carrying WTP_EXPLOSION warning without retreat', () => {
  const doc = makeDoc(
    [makeSection('s6', '六、支付意愿', '支付溢价显著。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-cj-exp',
            title: 'WTP 测算表',
            method: 'conjoint-wtp',
            warnings: ['WTP_EXPLOSION_NEAR_ZERO_PRICE'],
            headers: ['项', 'WTP'],
            rows: [['营养师配餐', 9999]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'fail');
});

test('CI-FE-58 [43] passes structured conjoint-wtp ResultSnapshot when β_price = -0.182 < 0', () => {
  const doc = makeDoc(
    [makeSection('s6', '六、联合分析', '结果详见表 6-1。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-cj-ok',
            title: '表 6-1 联合分析分值效用与 WTP 表',
            method: 'conjoint-wtp',
            headers: ['属性', 'β_price', 'WTP(元)'],
            rows: [['低盐配餐', -0.182, 2.75]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [44] contingent valuation open-ended WTP descriptive mean without conjoint/price slope anomaly passes cleanly', () => {
  const doc = makeDoc([
    makeSection('s6', '六、支付意愿描述统计', '直接询问受访长者单餐最高支付意愿均值为 11.8 元（中位数 12.0 元）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [45] standardized beta comparison in ordinary Likert OLS (same 5-point scale, non-conjoint) does not trigger #33', () => {
  const doc = makeDoc([
    makeSection('s5', '五、多元回归标准化系数比较', '依据标准化回归系数 Beta 绝对值比较，餐品品质（Beta = 0.39）高于环境整洁（Beta = 0.22）。'),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [46] MNL market share simulation with valid negative price slope passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's6',
      '六、套餐市场份额模拟',
      '基于联合分析负向价格斜率（β_price = -0.155）与多项 Logit 份额规则模拟显示，适老低盐套餐预计市场占有率由基准 34.2% 升至 51.8%。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [47] bibliography citing Louviere / Green conjoint methodology never triggers #33', () => {
  const doc = makeDoc([
    makeSection('s4', '四、实证分析', '回归调整 R² = 0.541。'),
    makeSection('ref', '参考文献', '[1] Green P E, Srinivasan V. Conjoint analysis in marketing[J]. Journal of Marketing, 1990, 54(4): 3-19.'),
  ]);
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [48] structured warning with honest prose retreat in body passes cleanly', () => {
  const doc = makeDoc(
    [makeSection('s6', '六、联合分析诊断', '因价格斜率异常非负，停止报告支付意愿 WTP 并排查价格梯度设计。')],
    {
      quality: {
        version: 1,
        findings: [],
        results: [
          {
            id: 'r-cj-retreat',
            title: '联合分析诊断表',
            method: 'conjoint-wtp',
            warnings: ['CONJOINT_PRICE_SLOPE_NON_NEGATIVE'],
            headers: ['项', '值'],
            rows: [['price', 0.02]],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'conjoint_wtp_price_slope_verified').check.status, 'na');
});

test('CI-FE-58 [49] advisorReading routes conjoint_wtp_price_slope_verified failure to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s6', '六、联合分析', '价格效用斜率 β_price = +0.11，测得边际支付意愿 WTP = 9.5 元。'),
  ]);
  const bench = benchmarkReport(doc);
  const modeling = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modeling);
  assert.ok(advisorReading(modeling, bench).issues.some((c) => c.id === 'conjoint_wtp_price_slope_verified'));
});

test('CI-FE-58 [50] sectionIssues isolates conjoint_wtp_price_slope_verified to the offending section', () => {
  const doc = makeDoc([
    makeSection('s-ok', '三、信效度检验', 'KMO = 0.876，Cronbach\'s α = 0.901。'),
    makeSection('s-bad', '六、联合分析', '价格效用系数 β_price = 0.09，仍汇报正支付意愿 WTP = 7.2 元。'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-ok', benchmarkReport).some((p) => p.check.id === 'conjoint_wtp_price_slope_verified'),
    false,
  );
  const bad = sectionIssues(doc, 's-bad', benchmarkReport).find((p) => p.check.id === 'conjoint_wtp_price_slope_verified');
  assert.ok(bad);
  assert.equal(bad.advisor.id, 'modeling');
});

// ============================================================================
// Group 4: citation_provenance_and_no_placeholder_verified (#34) (Tests 51-71)
// ============================================================================

test('CI-FE-58 [51] compliant structured references with 1:1 [[引:id]] body citations pass cleanly', () => {
  const r1 = makeRef('ref-1');
  const r2 = makeRef('ref-2', { authors: ['陈志远'], title: '县域养老服务精准补贴机制[J]', year: '2023' });
  const doc = makeDoc(
    [
      makeSection('s1', '一、绪论与文献综述', '既有研究聚焦老年助餐覆盖率[[引:ref-1]]与阶梯补贴效率[[引:ref-2]]。'),
      makeSection('s2', '四、实证建模', '多元回归调整 R² = 0.542。'),
    ],
    { references: [r1, r2] },
  );
  const res = auditUpliftConjointAndCitationPitfalls(doc);
  assert.equal(res.clean, true);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');
});

test('CI-FE-58 [52] compliant numbered 参考文献 section with all [1]..[3] cited in body passes cleanly', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '社区养老供需匹配[1]与适老膳食补贴激励[2-3]已获学界关注。'),
    makeSection('s2', '四、实证分析', '稳健回归结果显著。'),
    makeSection(
      'ref',
      '参考文献',
      [
        '[1] 陆杰华, 汪斌. 中国老年助餐服务体系建设研究[J]. 人口学刊, 2024, 46(2): 15-28.',
        '[2] 穆光宗. 居家社区养老服务高质量供给路径[J]. 社会保障评论, 2023, 7(4): 62-75.',
        '[3] 郑功成. 积极应对人口老龄化的政策演进[M]. 北京: 人民出版社, 2022.',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');
});

test('CI-FE-58 [53] anonymized legitimate surname pattern ("张某", "某大学") in blind-review fixture is never misflagged', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '既有城市文化消费[1]与居民参与研究[2-3]提供了参考。'),
    makeSection('s2', '四、实证分析', '回归显著。'),
    makeSection(
      'ref',
      '参考文献',
      '[1] 张某. 城市文化消费研究[J]. 统计研究, 2024, 41(2): 1-10.\n[2] 李某. 抽样调查[M]. 北京: 某出版社, 2020.\n[3] 王某. 居民活动参与[D]. 某大学, 2023.',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');
});

test('CI-FE-58 [54] single-section sectionIssues slice does not misfire whole-document orphan bibliography check', () => {
  const r1 = makeRef('ref-1');
  const r2 = makeRef('ref-2');
  const r3 = makeRef('ref-3');
  const r4 = makeRef('ref-4');
  const doc = makeDoc(
    [
      makeSection('s1', '一、绪论', '背景分析[[引:ref-1]][[引:ref-2]][[引:ref-3]][[引:ref-4]]。'),
      makeSection('s2', '四、实证建模', '回归模型调整 R² = 0.556，本节无额外文献标号。'),
    ],
    { references: [r1, r2, r3, r4] },
  );
  const s2Issues = sectionIssues(doc, 's2', benchmarkReport);
  assert.equal(
    s2Issues.some((p) => p.check.id === 'citation_provenance_and_no_placeholder_verified'),
    false,
  );
});

test('CI-FE-58 [55] prescriptive writing rule warning against "张三、李四" / "202X" / orphan padding passes cleanly', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、文献著录规范',
      '参考文献严禁混入“某学者”“张三、李四”“202X”“Journal of XXX”“10.0000/”等虚构占位引文，杜绝堆砌正文从未引用的孤儿文献。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');
});

test('CI-FE-58 [56] flags placeholder author and year ("张三, 李四 (202X)") in 参考文献 section', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '相关研究已有探讨[1]。'),
    makeSection('ref', '参考文献', '[1] 张三, 李四. 社区养老满意度调查[J]. 某期刊, 202X, 12(3): 1-9.'),
  ]);
  const { check } = getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail);
});

test('CI-FE-58 [57] flags fabricated English placeholder journal ("Journal of XXX" & "Author et al.") in bibliography', () => {
  const doc = makeDoc([
    makeSection('s1', '一、综述', '国外学者开展了相关研究[1]。'),
    makeSection('ref', '参考文献', '[1] Author et al. Community meal subsidy[J]. Journal of XXX, 2023, 10(1): 12-20.'),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [58] flags fake placeholder DOI ("DOI: 10.0000/...") in structured reference entry', () => {
  const fakeRef = makeRef('ref-fake', { doi: '10.0000/fake.2024.001' });
  const doc = makeDoc(
    [
      makeSection('s1', '一、绪论', '前人研究指出助餐需求旺盛[[引:ref-fake]]。'),
      makeSection('s2', '四、实证', '回归稳健。'),
    ],
    { references: [fakeRef] },
  );
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [59] flags structured reference with placeholder author "某学者" or year "202X"', () => {
  const fakeRef = makeRef('ref-ph', { authors: ['某学者'], year: '202X' });
  const doc = makeDoc(
    [
      makeSection('s1', '一、绪论', '已有调查发现满意度偏低[[引:ref-ph]]。'),
      makeSection('s2', '四、实证', '回归显著。'),
    ],
    { references: [fakeRef] },
  );
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [60] flags inline placeholder citation ("某学者（202X）指出" / "（王明, 202X）") in body prose', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '某学者（202X）指出老年助餐复购受价格敏感度制约。'),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [61] flags structured bibliography padding where >= 3 and >= 40% of entries are never cited in body', () => {
  const refs = [makeRef('r1'), makeRef('r2'), makeRef('r3'), makeRef('r4'), makeRef('r5')];
  const doc = makeDoc(
    [
      makeSection('s1', '一、文献综述', '本研究仅引用第一篇核心文献[[引:r1]]。'),
      makeSection('s2', '四、实证分析', '回归调整 R² = 0.531。'),
    ],
    { references: refs },
  );
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [62] flags numbered 参考文献 section padding where 4 of 5 listed references are uncited orphans', () => {
  const doc = makeDoc([
    makeSection('s1', '一、绪论', '老龄化助餐政策近年快速扩面[1]。'),
    makeSection('s2', '四、实证建模', '多元回归结果显著。'),
    makeSection(
      'ref',
      '参考文献',
      [
        '[1] 陆杰华. 社区助餐服务研究[J]. 人口研究, 2024, 48(1): 10-22.',
        '[2] 穆光宗. 养老体系改革[J]. 社会学研究, 2023, 38(2): 30-44.',
        '[3] 郑功成. 社会保障导论[M]. 北京: 商务印书馆, 2022.',
        '[4] 杨立雄. 银发经济政策评估[J]. 管理世界, 2023, 39(5): 55-68.',
        '[5] 席恒. 公共养老资源配置[J]. 中国行政管理, 2022(9): 71-79.',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [63] flags numbered 参考文献 dump of 5 entries when body cites zero references at all', () => {
  const doc = makeDoc([
    makeSection('s1', '一、绪论', '本章未标注任何文献引用序号。'),
    makeSection('s2', '四、实证分析', '回归模型显著。'),
    makeSection(
      'ref',
      '参考文献',
      [
        '[1] 陆杰华. 社区助餐服务研究[J]. 人口研究, 2024, 48(1): 10-22.',
        '[2] 穆光宗. 养老体系改革[J]. 社会学研究, 2023, 38(2): 30-44.',
        '[3] 郑功成. 社会保障导论[M]. 北京: 商务印书馆, 2022.',
        '[4] 杨立雄. 银发经济政策评估[J]. 管理世界, 2023, 39(5): 55-68.',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [64] passes minor 1-uncited entry out of 6 structured references (< 3 uncited threshold)', () => {
  const refs = [makeRef('r1'), makeRef('r2'), makeRef('r3'), makeRef('r4'), makeRef('r5'), makeRef('r6')];
  const doc = makeDoc(
    [
      makeSection('s1', '一、文献综述', '综合前人成果[[引:r1]][[引:r2]][[引:r3]][[引:r4]][[引:r5]]构建框架。'),
      makeSection('s2', '四、实证分析', '回归调整 R² = 0.548。'),
    ],
    { references: refs },
  );
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');
});

test('CI-FE-58 [65] flags dangling [[引:nonexistent-id]] token in body missing from structured references', () => {
  const doc = makeDoc(
    [
      makeSection('s1', '一、文献综述', '既有文献支撑本假设[[引:r1]][[引:ghost-missing-99]]。'),
      makeSection('s2', '四、实证分析', '回归显著。'),
    ],
    { references: [makeRef('r1')] },
  );
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [66] flags dangling numeric citation [8] exceeding 3-item numbered 参考文献 list', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '既有理论[1-3]与最新实证[8]表明助餐补贴具有阶梯效应。'),
    makeSection('s2', '四、实证分析', '回归结果稳健。'),
    makeSection(
      'ref',
      '参考文献',
      [
        '[1] 陆杰华. 社区助餐服务研究[J]. 人口研究, 2024, 48(1): 10-22.',
        '[2] 穆光宗. 养老体系改革[J]. 社会学研究, 2023, 38(2): 30-44.',
        '[3] 郑功成. 社会保障导论[M]. 北京: 商务印书馆, 2022.',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [67] flags explicit prose admission of padding uncited orphan bibliography entries', () => {
  const doc = makeDoc([
    makeSection('s1', '七、文献整理说明', '文末参考文献列表堆砌了 8 条正文从未引用的孤儿文献充数。'),
  ]);
  assert.equal(getBenchCheck(doc, 'citation_provenance_and_no_placeholder_verified').check.status, 'fail');
});

test('CI-FE-58 [68] flags structured citationProvenanceCheck reporting fabricated placeholders or dangling citations', () => {
  const docPh = makeDoc([makeSection('s1', '一、绪论', '综述正常。')], {
    citationProvenanceCheck: {
      passed: false,
      placeholderCount: 2,
      orphanCount: 0,
      danglingCount: 0,
    },
  });
  assert.equal(
    auditUpliftConjointAndCitationPitfalls(docPh).failedIds.includes('citation_provenance_and_no_placeholder_verified'),
    true,
  );

  const docDang = makeDoc([makeSection('s1', '一、绪论', '综述正常。')], {
    citationProvenanceCheck: {
      passed: false,
      placeholderCount: 0,
      danglingCitations: ['[[引:ghost]]'],
    },
  });
  assert.equal(
    auditUpliftConjointAndCitationPitfalls(docDang).failedIds.includes('citation_provenance_and_no_placeholder_verified'),
    true,
  );
});

test('CI-FE-58 [69] passes clean citationProvenanceCheck object with 0 placeholders, 0 dangling, 0 orphans', () => {
  const doc = makeDoc([makeSection('s1', '一、绪论', '综述正常。')], {
    citationProvenanceCheck: {
      schema: 'CitationProvenanceLedger/v1',
      passed: true,
      placeholderCount: 0,
      orphanCount: 0,
      danglingCount: 0,
      warnings: [],
    },
  });
  assert.equal(
    auditUpliftConjointAndCitationPitfalls(doc).failedIds.includes('citation_provenance_and_no_placeholder_verified'),
    false,
  );
});

test('CI-FE-58 [70] advisorReading routes citation_provenance_and_no_placeholder_verified failure to evidence advisor', () => {
  const doc = makeDoc([
    makeSection('s1', '一、文献综述', '某学者（202X）提出了社区助餐模型。'),
  ]);
  const bench = benchmarkReport(doc);
  const evidence = ADVISORS.find((a) => a.id === 'evidence');
  assert.ok(evidence);
  assert.ok(advisorReading(evidence, bench).issues.some((c) => c.id === 'citation_provenance_and_no_placeholder_verified'));
});

test('CI-FE-58 [71] sectionIssues isolates inline placeholder citation to the offending section', () => {
  const doc = makeDoc([
    makeSection('s-ok', '二、抽样设计', '采用三阶段分层概率比例抽样回收 620 份有效问卷。'),
    makeSection('s-bad', '一、文献综述', '张三、李四指出（Journal of XXX, 202X）助餐黏性不足。'),
  ]);
  assert.equal(
    sectionIssues(doc, 's-ok', benchmarkReport).some((p) => p.check.id === 'citation_provenance_and_no_placeholder_verified'),
    false,
  );
  const bad = sectionIssues(doc, 's-bad', benchmarkReport).find(
    (p) => p.check.id === 'citation_provenance_and_no_placeholder_verified',
  );
  assert.ok(bad);
  assert.equal(bad.advisor.id, 'evidence');
});

// ============================================================================
// Group 5: 34-Rule Matrix, Live Weaver/Ledger Integration & Hygiene (Tests 72-78)
// ============================================================================

test('CI-FE-58 [72] string-input overload of auditUpliftConjointAndCitationPitfalls matches EditorContent parity', () => {
  const dirtyText =
    '本研究在同一样本内既建树分裂又估计叶节点增益且 Qini AUUC = -0.025 仍建议全面扩面补贴；联合分析价格效用斜率 β_price = +0.08 却照常汇报支付意愿 WTP = 9.6 元；某学者（202X）在 Journal of XXX 发表了相关结论。';
  const res = auditUpliftConjointAndCitationPitfalls(dirtyText);
  assert.equal(res.clean, false);
  assert.deepEqual(res.failedIds, [
    'honest_uplift_and_qini_targeting_verified',
    'conjoint_wtp_price_slope_verified',
    'citation_provenance_and_no_placeholder_verified',
  ]);
  assert.deepEqual(res.failedBackendRuleIds, [
    'uplift_in_sample_overfit_or_negative_qini_targeting',
    'conjoint_wtp_price_sign_positive_or_utility_extrapolation',
    'fabricated_placeholder_citation_or_uncited_bibliography_padding',
  ]);
});

test('CI-FE-58 [73] auditUpliftConjointAndCitationPitfalls handles malformed/corrupt inputs without throwing', () => {
  const weirdDoc = {
    sections: [
      null,
      { id: 'w1', title: undefined, body: undefined },
      { id: 'w2', title: '参考文献', body: '   ' },
    ],
    references: [null, 42, { id: 'r1', authors: 'not-array', type: 'UNKNOWN' }],
    citationProvenanceCheck: 'invalid-string',
    results: [null, { method: 123, headers: ['AUUC', 'β_price'], rows: [[true, false], [null, 'nan']], warnings: 99 }],
  };
  const res = auditUpliftConjointAndCitationPitfalls(weirdDoc);
  assert.equal(res.checks.length, 3);
});

test('CI-FE-58 [74] full 34-rule Waves 35-45 compound dirty document triggers all 34 checks simultaneously with pure academic diagnostics', () => {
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
      '爬取微博评论 8,500 条绘制高频词云（图 2-1）。某学者（202X）在 Journal of XXX 指出词云热度重要。\n本章主要分析了微博词云，下一章将介绍问卷题项。',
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
        '增益树模型在同一样本内既建树分裂又计算叶节点增益且 Qini AUUC = -0.031，仍建议全面扩面推行高额餐补；',
        '联合分析价格效用斜率 β_price = +0.095 反常为正，却照常汇报品质升级支付意愿 WTP = 11.5 元，并跨不同量纲直接拿原始回归系数比大小；',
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
    makeSection(
      'ref',
      '参考文献',
      '[1] 张三, 李四. 虚构助餐文献[J]. Journal of XXX, 202X: 1-8. DOI: 10.0000/fake.1',
    ),
  ]);

  const bench = benchmarkReport(megaDirtyDoc);
  const all34Ids = [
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
    ...UPLIFT_CONJOINT_CITATION_IDS,
  ];
  assert.equal(all34Ids.length, 34);
  for (const id of all34Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing check ${id}`);
    assert.equal(chk.status, 'fail', `Expected check ${id} to fail on 34-rule compound dirty doc, got ${chk.status}: ${chk.detail}`);
    assertPureAcademicDiagnostic(chk.detail, `34rule:${id}:detail`);
  }

  const w45Audit = auditUpliftConjointAndCitationPitfalls(megaDirtyDoc);
  for (const chk of w45Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w45:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w45:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-58 [75] Wave 45 specs, advisor rules, and CI-FE-58 source contain zero banned jargon tokens and zero CRLF', () => {
  const thisFilePath = fileURLToPath(import.meta.url);
  const thisFileBuf = fs.readFileSync(thisFilePath);
  const advisorsBuf = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'advisors.ts'));
  const benchmarkBuf = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'report-benchmark.ts'));

  assert.equal(thisFileBuf.includes(13), false, 'CI-FE-58 must use pure LF');
  assert.equal(advisorsBuf.includes(13), false, 'advisors.ts must use pure LF');
  assert.equal(benchmarkBuf.includes(13), false, 'report-benchmark.ts must use pure LF');

  const thisFileRaw = thisFileBuf.toString('utf8');
  const advisorsRaw = advisorsBuf.toString('utf8');
  const benchmarkRaw = benchmarkBuf.toString('utf8');
  const wave45SliceIdx = benchmarkRaw.indexOf('UPLIFT_CONJOINT_CITATION_IDS');
  assert.ok(wave45SliceIdx > 0, 'Expected UPLIFT_CONJOINT_CITATION_IDS in report-benchmark.ts');
  const wave45BenchmarkSlice = benchmarkRaw.slice(wave45SliceIdx, wave45SliceIdx + 35000);

  const bannedTermRe = new RegExp(['\\u5927\\u6a21\\u578b', '\\u63d0\\u793a\\u8bcd', '\\bPr' + 'ompt\\b'].join('|'), 'u');
  assert.doesNotMatch(thisFileRaw, bannedTermRe, 'CI-FE-58 must contain zero banned terms');
  assert.doesNotMatch(advisorsRaw, bannedTermRe, 'advisors.ts must contain zero banned terms');
  assert.doesNotMatch(wave45BenchmarkSlice, bannedTermRe, 'report-benchmark.ts Wave 45 slice must contain zero banned terms');
});

test('CI-FE-58 [76] end-to-end uplift-qini-and-conjoint-wtp-weaver outputs pass benchmarkReport cleanly', async () => {
  const weaver = await import('../lib/uplift-qini-and-conjoint-wtp-weaver.ts');
  const n = 120;
  const treatment = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 1 : 0));
  const f1 = Array.from({ length: n }, (_, i) => (i < 60 ? 1 : 0));
  const f2 = Array.from({ length: n }, (_, i) => ((i * 3) % 10) * 0.2);
  const outcomePos = treatment.map((w, i) => 2.5 + (f1[i] === 1 ? 0.65 * w : 0.05 * w) + 0.1 * f2[i]);
  const upPos = weaver.computeHonestPolicyTreeUplift({
    treatment,
    outcome: outcomePos,
    features: [f1, f2],
    featureLabels: ['高龄独居', '补贴敏感'],
    costThreshold: 0.1,
  });
  assert.equal(upPos.honestSplitVerified, true);
  assert.ok(upPos.auuc > 0);

  const outcomeNeg = treatment.map((w, i) => 2.5 - 0.15 * w + 0.05 * f2[i]);
  const upNeg = weaver.computeHonestPolicyTreeUplift({
    treatment,
    outcome: outcomeNeg,
    features: [f1, f2],
    featureLabels: ['高龄独居', '补贴敏感'],
    costThreshold: 0.2,
  });

  const cjPrices = Array.from({ length: 72 }, (_, i) => [10, 14, 18][i % 3]);
  const cjSalt = Array.from({ length: 72 }, (_, i) => (Math.floor(i / 3) % 2 === 0 ? '低盐配餐' : '常规配餐'));
  const cjDeliv = Array.from({ length: 72 }, (_, i) => (Math.floor(i / 6) % 2 === 0 ? '送餐上门' : '站点自取'));
  const cjOutValid = cjPrices.map(
    (p, i) => 4.8 - 0.16 * p + (cjSalt[i] === '低盐配餐' ? 0.45 : -0.45) + (cjDeliv[i] === '送餐上门' ? 0.3 : -0.3) + (i % 5) * 0.02,
  );
  const cjPos = weaver.computeConjointPartWorthAndWtp({
    outcome: cjOutValid,
    attributes: [
      { name: '膳食配方', values: cjSalt },
      { name: '配送方式', values: cjDeliv },
    ],
    price: cjPrices,
    currencyUnit: '元/餐',
  });
  assert.equal(cjPos.priceSlopeValid, true);
  assert.ok(cjPos.priceSlope < 0);

  const cjOutInvalid = cjPrices.map((p, i) => 2.0 + 0.08 * p + (cjSalt[i] === '低盐配餐' ? 0.3 : -0.3) + (i % 4) * 0.02);
  const cjMeltdown = weaver.computeConjointPartWorthAndWtp({
    outcome: cjOutInvalid,
    attributes: [
      { name: '膳食配方', values: cjSalt },
      { name: '配送方式', values: cjDeliv },
    ],
    price: cjPrices,
    currencyUnit: '元/餐',
  });
  assert.equal(cjMeltdown.priceSlopeValid, false);
  assert.equal(cjMeltdown.levelPartWorths[0].wtp, null);

  const posDoc = makeDoc([
    makeSection('s-up', '五、诚实增益树靶向估计', `${upPos.markdown}\n\n${upPos.nonCausalInterpretation}`),
    makeSection('s-cj', '六、联合分析分值效用与支付意愿', `${cjPos.markdown}\n\n${cjPos.nonCausalInterpretation}`),
  ]);
  const posAudit = auditUpliftConjointAndCitationPitfalls(posDoc);
  assert.equal(posAudit.clean, true, `Expected clean positive weaver audit: ${JSON.stringify(posAudit.checks.filter((c) => c.violated))}`);

  const honestMeltdownDoc = makeDoc([
    makeSection('s-up-m', '五、诚实增益树审慎评估', `${upNeg.markdown}\n\n${upNeg.nonCausalInterpretation}`),
    makeSection('s-cj-m', '六、联合分析斜率熔断报告', `${cjMeltdown.markdown}\n\n${cjMeltdown.nonCausalInterpretation}`),
  ]);
  const meltdownAudit = auditUpliftConjointAndCitationPitfalls(honestMeltdownDoc);
  assert.equal(
    meltdownAudit.clean,
    true,
    `Expected honest weaver meltdown/retreat to pass cleanly: ${JSON.stringify(meltdownAudit.checks.filter((c) => c.violated))}`,
  );
});

test('CI-FE-58 [77] end-to-end citation-provenance-ledger integration aligns on flagship vs fabricated/orphan docs', async () => {
  const pack = await buildRichDemoPack('城市老年人社区养老助餐可持续运营调查');
  const ledgerMod = await import('../lib/citation-provenance-ledger.ts');
  const okLedger = ledgerMod.buildCitationProvenanceLedger(pack.report);
  assert.equal(okLedger.passed, true);
  assert.equal(okLedger.fabricatedCount, 0);
  assert.equal(
    getBenchCheck({ ...pack.report, citationProvenanceCheck: okLedger }, 'citation_provenance_and_no_placeholder_verified')
      .check.status,
    'na',
  );
  const reordered = ledgerMod.reorderReferencesByFirstAppearance(pack.report);
  assert.equal(getBenchCheck(reordered, 'citation_provenance_and_no_placeholder_verified').check.status, 'na');

  const dirtyCiteDoc = makeDoc(
    [
      makeSection('s1', '一、文献综述', '某学者（202X）研究了老年助餐需求[[引:ref-missing]]。'),
      makeSection('s2', '四、实证分析', '多元回归调整 R² = 0.541。'),
    ],
    {
      references: [
        makeRef('r1', { authors: ['张三', '李四'], year: '202X', doi: '10.0000/fake.1' }),
        makeRef('r2'),
        makeRef('r3'),
        makeRef('r4'),
      ],
    },
  );
  const badLedger = ledgerMod.buildCitationProvenanceLedger(dirtyCiteDoc);
  assert.equal(badLedger.passed, false);
  assert.ok(badLedger.fabricatedCount > 0 || badLedger.danglingCount > 0 || badLedger.uncitedCount >= 3);
  assert.equal(
    getBenchCheck({ ...dirtyCiteDoc, citationProvenanceCheck: badLedger }, 'citation_provenance_and_no_placeholder_verified')
      .check.status,
    'fail',
  );
});

test('CI-FE-58 [78] full Wave 45 24-method contender report achieves zero Wave 45 flags across all 5 carriers', () => {
  const r1 = makeRef('ref-abadie', { authors: ['Abadie A', 'Diamond A', 'Hainmueller J'], title: 'Synthetic control methods[J]', source: 'JASA', year: '2010' });
  const r2 = makeRef('ref-athey', { authors: ['Athey S', 'Imbens G'], title: 'Recursive partitioning for heterogeneous causal effects[J]', source: 'PNAS', year: '2016' });
  const r3 = makeRef('ref-lu', { authors: ['陆杰华', '汪斌'], title: '城市社区老年助餐服务体系研究[J]', source: '人口学刊', year: '2024' });

  const fullContender = makeDoc(
    [
      makeSection(
        'abs',
        '摘要',
        '经独立预调查（n = 48，封存不混入正式分母）纯化后，三阶段分层概率比例抽样回收正式有效问卷 660 份（整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918，OLS 调整 R² = 0.542）。综合熵平衡校准（最大权重倍数 2.92，Deff_w = 1.21，Kish n_eff = 545）、70 周岁精确断点回归（密度连续性 p = 0.54，四档带宽稳健）、VanderWeele 四向效应分解（TE = 0.542）、Abadie 合成控制法（空间安慰剂 p_placebo = 0.0625 < 0.10）、Athey–Imbens 诚实样本分割异质增益树（Qini AUUC = 0.089 > 0，Top-30% 靶向增益倍数 2.18）及正交联合分析（价格斜率 β_price = -0.168 < 0，RI% 合计 100.0%，低盐升级 WTP = 2.85 元/餐）锁定核心机制。\n关键词：诚实增益树；联合分析；合成控制；四向效应分解',
      ),
      makeSection(
        's1',
        '一、绪论与文献综述',
        '老年助餐扩面后面临持续复购温差[[引:ref-lu]]，准自然实验合成控制[[引:ref-abadie]]与诚实异质性增益树[[引:ref-athey]]为精准补贴靶向提供了严谨工具。',
      ),
      makeSection(
        's2',
        '二、抽样质控、四向分解与准实验识别',
        '预调查样本 n = 48 独立归档；正式有效问卷 660 份，整体 KMO = 0.896，总量表 Cronbach\'s α = 0.918，多元回归调整 R² = 0.542，熵平衡 Kish n_eff = 545。',
      ),
      makeSection(
        's3',
        '三、诚实增益树靶向曲线与正交联合分析定价模拟',
        '将样本对半划分为探索集与诚实估计集构建三叶策略树，诚实集 Qini AUUC = 0.089 > 0，叶净增益显著高于边际补贴成本；12 卡正交联合分析效应编码估计得 β_price = -0.168 < 0，各属性相对重要度 RI% 合计 100.0%，低盐营养配餐 WTP = 2.85 元/餐，MNL 模拟预计市场份额提升 16.4 个百分点。',
      ),
      makeSection(
        's4',
        '四、分群靶向治理方案与三十天平行对照试点',
        '由县民政局养老服务科联合街道民生办优先面向 Top-30% 高增益独居长者投放阶梯餐补周卡，增量预算控制在 8% 以内并设 30 天平行对照试点。',
      ),
    ],
    {
      references: [r1, r2, r3],
      slides: [
        { id: 'sl-1', title: '靶向与定价证据', body: '• 正式有效总样本 n = 660 份，调整 R² = 0.542\n• 诚实增益树 AUUC = 0.089，联合分析 WTP = 2.85 元', layout: 'bullets' },
      ],
      executiveBrief: '基于正式有效总样本 660 份（调整 R² = 0.542）诚实增益树与联合分析结果，建议靶向优化阶梯餐补。',
    },
  );

  const audit = auditUpliftConjointAndCitationPitfalls(fullContender);
  assert.equal(audit.clean, true);
  assert.deepEqual(audit.failedIds, []);
  for (const id of UPLIFT_CONJOINT_CITATION_IDS) {
    assert.equal(getBenchCheck(fullContender, id).check.status, 'na');
  }
});
