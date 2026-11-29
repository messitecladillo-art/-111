import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import {
  computeDoublyRobustAipw,
  computeRakingPostStratification,
} from '../lib/raking-and-doubly-robust-weaver.ts';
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
  RAKING_AIPW_COMPLIANCE_BACKEND_PARITY,
  RAKING_AIPW_COMPLIANCE_IDS,
  RAKING_AIPW_COMPLIANCE_SPECS,
  ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY,
  ROBUSTNESS_AND_REHEARSAL_IDS,
  WAVE41_BENCHMARK_BACKEND_PARITY,
  auditRakingAipwAndCompliancePitfalls,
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
// Group 1: Registry, 22-Rule Disjointness & 76/76 Strict Bijection (Tests 1-6)
// ============================================================================

test('CI-FE-50 [01] RAKING_AIPW_COMPLIANCE_IDS freezes exact 3 Wave 41 red-team check IDs', () => {
  assert.deepEqual(RAKING_AIPW_COMPLIANCE_IDS, [
    'post_stratification_or_skew_bounded',
    'propensity_overlap_balance_verified',
    'ai_and_blind_compliance_ledger_ready',
  ]);
  assert.equal(RAKING_AIPW_COMPLIANCE_SPECS.length, 3);
});

test('CI-FE-50 [02] RAKING_AIPW_COMPLIANCE_BACKEND_PARITY locks 1:1 inverse mapping and 22-rule Waves 35-41 disjointness', () => {
  const expectedMap = {
    post_stratification_or_skew_bounded: 'unweighted_demographic_skew_generalization',
    propensity_overlap_balance_verified: 'propensity_common_support_violation',
    ai_and_blind_compliance_ledger_ready: 'unreviewed_automated_data_or_conclusion_claim',
  };
  assert.deepEqual(RAKING_AIPW_COMPLIANCE_BACKEND_PARITY, expectedMap);
  assert.deepEqual(WAVE41_BENCHMARK_BACKEND_PARITY, expectedMap);

  const byId = Object.fromEntries(RAKING_AIPW_COMPLIANCE_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.post_stratification_or_skew_bounded.advisorId, 'design');
  assert.equal(byId.post_stratification_or_skew_bounded.dimension, 'design');
  assert.equal(byId.propensity_overlap_balance_verified.advisorId, 'modeling');
  assert.equal(byId.propensity_overlap_balance_verified.dimension, 'analysis');
  assert.equal(byId.ai_and_blind_compliance_ledger_ready.advisorId, 'delivery');
  assert.equal(byId.ai_and_blind_compliance_ledger_ready.dimension, 'compliance');

  const all22Ts = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
  ];
  const all22Py = [
    ...Object.values(GRAND_FINALS_PITFALL_BACKEND_PARITY),
    ...Object.values(NARRATIVE_COHERENCE_BACKEND_PARITY),
    ...Object.values(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY),
    ...Object.values(ORDINAL_LPA_IPA_BACKEND_PARITY),
    ...Object.values(PSYCHOMETRIC_SPATIAL_BACKEND_PARITY),
    ...Object.values(ROBUSTNESS_AND_REHEARSAL_BACKEND_PARITY),
    ...Object.values(RAKING_AIPW_COMPLIANCE_BACKEND_PARITY),
  ];
  assert.equal(new Set(all22Ts).size, 22, 'Expected 22 mutually disjoint frontend red-team IDs');
  assert.equal(new Set(all22Py).size, 22, 'Expected 22 mutually disjoint backend red-team codes');
});

test('CI-FE-50 [03] all 3 Wave 41 Raking/AIPW/Compliance specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of RAKING_AIPW_COMPLIANCE_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-50 [04] ADVISORS[].checks and benchmarkReport maintain >= 76 strict 1:1 bijection and >= 36 SECTION_CHECKS', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 76, `Expected >= 76 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected 1:1 unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());
  assert.ok(SECTION_CHECKS.length >= 36, `Expected >= 36 SECTION_CHECKS, got ${SECTION_CHECKS.length}`);

  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok((designAdvisor?.checks.length ?? 0) >= 11);
  assert.ok((modelingAdvisor?.checks.length ?? 0) >= 27);
  assert.ok((deliveryAdvisor?.checks.length ?? 0) >= 10);
  assert.ok(designAdvisor?.checks.includes('post_stratification_or_skew_bounded'));
  assert.ok(modelingAdvisor?.checks.includes('propensity_overlap_balance_verified'));
  assert.ok(deliveryAdvisor?.checks.includes('ai_and_blind_compliance_ledger_ready'));
  for (const id of RAKING_AIPW_COMPLIANCE_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-50 [05] all 6 advisors uphold pure Chinese de-tech working rules with zero forbidden brackets or banned terms', () => {
  assert.equal(ADVISORS.length, 6);
  for (const adv of ADVISORS) {
    assertPureAcademicDiagnostic(adv.name, `${adv.id}.name`);
    assertPureAcademicDiagnostic(adv.line, `${adv.id}.line`);
    for (const rule of adv.rules) {
      assertPureAcademicDiagnostic(rule, `${adv.id}.rule`);
    }
  }
});

test('CI-FE-50 [06] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero Wave 41 false positives', async () => {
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
    for (const id of RAKING_AIPW_COMPLIANCE_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
  }
});

// ============================================================================
// Group 2: post_stratification_or_skew_bounded (Tests 7-20)
// ============================================================================

test('CI-FE-50 [07] post_stratification_or_skew_bounded catches single demographic group > 75% extrapolating citywide market scale', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、样本特征与总体推算',
      '回收样本中青年群体占比高达 82.6%，据此直接推算全市市场规模达 148.5 亿元。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'post_stratification_or_skew_bounded');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'skew-75-extrap');
});

test('CI-FE-50 [08] post_stratification_or_skew_bounded catches > 15% census deviation extrapolating national consumption total', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、样本结构与规模估算',
      '调查样本本科及以上学历占比与七普统计年鉴基准相比偏差高达 23.4 个百分点，按此比例直接测算全国潜在需求总量达 560 亿元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [09] post_stratification_or_skew_bounded catches convenience sample demographic skew multiplied by total population', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、抽样与市场测算',
      '本次线上自愿样本结构失衡且明显年轻化，乘以常住总人口推算全省总体消费规模为 92.8 亿元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [10] post_stratification_or_skew_bounded catches explicit admission of skipping Raking while extrapolating totals', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、抽样权重处理',
      '本研究未做 Raking 事后分层加权校准，直接外推全市新能源汽车衍生服务市场规模。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [11] post_stratification_or_skew_bounded catches extreme Raking Deff_w > 3.5 spun as distortion-free representativeness', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、事后分层加权诊断',
      '经多维迭代配权后加权设计效应 Deff_w = 4.32，表明权重温和无方差膨胀且完全代表总体。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [12] post_stratification_or_skew_bounded catches severely collapsed Kish n_eff < 30 spun as high-precision citywide sample', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、有效样本量诊断',
      '校准后 Kish 有效样本量 n_eff = 21.8，说明精度充足可直接外推代表全市总体。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [13] post_stratification_or_skew_bounded catches structured raking-weights ResultSnapshot with Deff_w > 3.5 or n_eff < 30', () => {
  const doc = makeDoc(
    [makeSection('s1', '三、事后分层校准', '依据普查边缘分布完成事后分层配权并据此测算总体规模。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-rak-bad',
            method: 'raking-weights',
            title: '事后分层加权诊断表',
            headers: ['分层方案', '设计效应 Deff_w', '有效样本量 n_eff'],
            rows: [['三变量未截断校准', '4.68', '26.5']],
            warnings: ['EXTREME_RAKING_DEFF'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [14] post_stratification_or_skew_bounded catches cross-section skew in Ch.3 + unweighted macro extrapolation in Ch.6', () => {
  const doc = makeDoc([
    makeSection('s1', '三、样本人口学分布', '受线上问卷扩散路径影响，样本年龄结构显著偏斜，青年群体占比高达 84.0%。'),
    makeSection('s2', '六、市场潜力评估', '结合受访者人均年消费支出，据此推算全国全行业市场总规模达 420 亿元。'),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'fail');
});

test('CI-FE-50 [15] post_stratification_or_skew_bounded exempts skewed sample calibrated via Deming-Stephan Raking with Deff_w <= 3.5 & n_eff >= 30', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、样本配平与总体规模区间估计',
      '针对原始样本青年群体占比达 79.2% 的结构偏斜，采用 Deming–Stephan 迭代比例拟合（Raking/IPF）对照第七次人口普查边缘分布执行事后分层加权校准并截断极端权重至 [0.25, 4.0]，校准后加权设计效应 Deff_w = 1.41，Kish 有效样本量 n_eff = 458，据此在 Taylor 线性化 95% 置信区间下审慎测算全市目标市场规模约为 36.2 亿元。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'na');
});

test('CI-FE-50 [16] post_stratification_or_skew_bounded exempts skewed convenience sample explicitly bounded to within-sample conditional association', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、样本特征与适用边界',
      '样本中 18–25 岁受访者占比达 81.5%，存在年轻化结构偏斜；故本研究严格限定于样本内条件统计关联推断，不作全市或全国市场规模直接外推。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'na');
});

test('CI-FE-50 [17] post_stratification_or_skew_bounded exempts honest acknowledgment of elevated Deff_w > 3.5 retreating from extrapolation', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、加权敏感性诊断',
      '未截断配权下 Deff_w = 3.92 出现明显方差膨胀偏大，故不宜外推总体，经 [0.25, 4.0] 边界投影截断修正后仅报告样本内稳健区间。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'na');
});

test('CI-FE-50 [18] post_stratification_or_skew_bounded exempts compliant raking-weights ResultSnapshot supporting cross-chapter calibration', () => {
  const doc = makeDoc(
    [
      makeSection('s1', '三、样本特征', '初始回收样本女性占比达 78.4%，已基于普查分布完成加权配平。'),
      makeSection('s2', '六、需求测算', '依据加权后均值与 Taylor 标准误，据此推算全市目标消费总额约 28.4 亿元。'),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-rak-ok',
            method: 'raking-weights',
            title: 'Deming-Stephan Raking 校准汇总',
            headers: ['样本量 n', '设计效应 Deff_w', '有效样本量 n_eff'],
            rows: [['640', '1.36', '470.6']],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'na');
});

test('CI-FE-50 [19] post_stratification_or_skew_bounded exempts negated methodological warnings against unweighted skew extrapolation', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '七、研究局限与方法规范',
      '方法学上严禁未经 Raking 事后分层加权校准即把偏斜样本直接外推全市或全国市场规模，亦应避免极端权重膨胀。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'post_stratification_or_skew_bounded').check.status, 'na');
});

test('CI-FE-50 [20] post_stratification_or_skew_bounded routes section-level violation to design advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('sec-skew', '三、样本外推', '样本青年群体占比高达 85.2%，未经 Raking 加权校准直接外推全国市场规模达 310 亿元。'),
  ]);
  const bench = benchmarkReport(doc);
  const designAdv = ADVISORS.find((a) => a.id === 'design');
  assert.ok(designAdv);
  const reading = advisorReading(designAdv, bench);
  assert.ok(reading.issues.some((i) => i.id === 'post_stratification_or_skew_bounded'));

  const secProblems = sectionIssues(doc, 'sec-skew', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'post_stratification_or_skew_bounded');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'design');
});

// ============================================================================
// Group 3: propensity_overlap_balance_verified (Tests 21-34)
// ============================================================================

test('CI-FE-50 [21] propensity_overlap_balance_verified catches untrimmed extreme propensity scores (< 0.01 or > 0.99)', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、逆概率加权估计',
      '逻辑回归预测倾向得分存在 0.003 与 0.996 的极端值但未做修剪，直接加权估计处理效应。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'propensity_overlap_balance_verified');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'untrimmed-propensity');
});

test('CI-FE-50 [22] propensity_overlap_balance_verified catches severe common-support overlap < 60% without retreat', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、双重稳健 AIPW 分析',
      '处理组与对照组共同支撑域重叠率仅为 43.8%，但模型依然稳健确认了平均处理效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [23] propensity_overlap_balance_verified catches extreme untrimmed IPW weights > 20', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、倾向得分加权分析',
      '样本最大逆概率权重高达 46.5 且未做截断，仍宣称组间协变量分布理想。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [24] propensity_overlap_balance_verified catches post-weighting |SMD| > 0.10 spun as completely balanced', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、协变量均衡核验',
      '经逆概率加权后最大绝对标准化均值差 |SMD| = 0.23，表明组间协变量已完全均衡并消除选择偏误。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [25] propensity_overlap_balance_verified catches explicit omission of common-support check or post-weighting SMD', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、倾向得分效应估计',
      '受篇幅限制本研究未核验共同支撑域重叠且省略加权后协变量均衡 |SMD| 检验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [26] propensity_overlap_balance_verified catches overclaiming AIPW/IPW completely eliminates all unobserved confounding', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、双重稳健估计结论',
      '通过双重稳健 AIPW 估计已彻底消除一切未观测混淆与内生性偏误。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [27] propensity_overlap_balance_verified catches fragile VanderWeele E-value < 1.25 spun as immune to strong confounding', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、敏感性边界',
      '测算得 VanderWeele E-value = 1.11，证明结果足以抵御强混淆且极难被未观测混淆推翻。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [28] propensity_overlap_balance_verified catches structured doubly-robust-aipw ResultSnapshot with post-weighting |SMD| > 0.10', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、双重稳健估计', '表 5-3 汇报了双重稳健 AIPW 平均处理效应结果。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-aipw-bad',
            method: 'doubly-robust-aipw',
            title: 'AIPW 均衡与效应表',
            headers: ['估计量', '加权后最大 SMD', '共同支撑重叠率'],
            rows: [['AIPW', '0.184', '51.2%']],
            warnings: ['COMMON_SUPPORT_VIOLATION'],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'fail');
});

test('CI-FE-50 [29] propensity_overlap_balance_verified exempts compliant [0.05, 0.95] trimmed AIPW with max |SMD| <= 0.10 & E-value = 2.41', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、双重稳健 AIPW 估计与敏感性核验',
      '将倾向得分夹紧修剪于 [0.05, 0.95] 共同支撑域（重叠比例 93.6%），加权后全部协变量最大 |SMD| = 0.041 <= 0.10；双重稳健估计 τ_DR = 0.428（SE = 0.082，p < 0.0001），对应 VanderWeele E-value = 2.41，在可观测协变量控制条件下刻画了稳健关联优势。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'na');
});

test('CI-FE-50 [30] propensity_overlap_balance_verified exempts honest disclosure of residual imbalance retreating to conditional association', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、倾向得分加权局限',
      '受限于共同支撑域不足，加权后年龄协变量 |SMD| = 0.14 仍存在轻微协变量失衡，故不宜作严格因果推断，退守稳健条件统计关联并审慎解释。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'na');
});

test('CI-FE-50 [31] propensity_overlap_balance_verified exempts compliant doubly-robust-aipw ResultSnapshot', () => {
  const doc = makeDoc(
    [makeSection('s1', '五、双重稳健估计', '表 5-3 呈现经 [0.05, 0.95] 修剪后的双重稳健 AIPW 估计与 E-value 阈值。')],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'res-aipw-ok',
            method: 'doubly-robust-aipw',
            title: 'AIPW 均衡与效应表',
            headers: ['估计量', '加权后最大 SMD', '共同支撑重叠率'],
            rows: [['AIPW', '0.039', '94.5%']],
            warnings: [],
          },
        ],
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'na');
});

test('CI-FE-50 [32] propensity_overlap_balance_verified exempts cautious non-causal AIPW methodological caveat', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '七、方法边界说明',
      '横截面双重稳健 AIPW 估计不能彻底消除未观测混淆与内生性，因此同步结合 VanderWeele E-value 与 Oster 边界量化潜在混杂耐受度。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'na');
});

test('CI-FE-50 [33] propensity_overlap_balance_verified exempts negated warnings against common-support violation and |SMD| > 0.10 spin', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '五、质量准则',
      '计量核验严禁在共同支撑域严重违背、极端权重未修剪或 |SMD| > 0.10 时强行宣称协变量完全均衡。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'propensity_overlap_balance_verified').check.status, 'na');
});

test('CI-FE-50 [34] propensity_overlap_balance_verified routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('sec-aipw', '五、AIPW 分析', '加权后最大 |SMD| = 0.26，表明组间协变量已完全均衡并消除选择偏误。'),
  ]);
  const bench = benchmarkReport(doc);
  const modAdv = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(modAdv);
  assert.ok(advisorReading(modAdv, bench).issues.some((i) => i.id === 'propensity_overlap_balance_verified'));

  const secProblems = sectionIssues(doc, 'sec-aipw', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'propensity_overlap_balance_verified');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'modeling');
});

// ============================================================================
// Group 4: ai_and_blind_compliance_ledger_ready (Tests 35-49)
// ============================================================================

test('CI-FE-50 [35] ai_and_blind_compliance_ledger_ready catches claiming survey responses were synthesized by intelligent tools', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录三 智能辅助工具使用说明',
      '为加快进度，本次调查样本数据由智能辅助工具直接合成生成替代实地回收。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assertPureAcademicDiagnostic(check.detail, 'synthetic-data');
});

test('CI-FE-50 [36] ai_and_blind_compliance_ledger_ready catches replacing fieldwork respondents with virtual/silicon samples', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '二、数据采集方案',
      '本研究采用虚拟样本直接替代真实受访者完成全部 600 份问卷填答。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [37] ai_and_blind_compliance_ledger_ready catches auto-generated statistical conclusions without human verification', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录三 合规声明',
      '第五章核心统计结论与参数估计均由生成式人工智能辅助工具自动生成，未经人工独立复核。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [38] ai_and_blind_compliance_ledger_ready catches copying automated statistical outputs while skipping human recalculation', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '四、实证检验说明',
      '写作阶段省略人工复算而直接采信智能辅助工具输出的统计结论与显著性水平。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [39] ai_and_blind_compliance_ledger_ready catches explicit refusal or omission of intelligent-tool disclosure ledger', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录说明',
      '本提交稿未附智能辅助工具规范使用说明与权责边界表。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [40] ai_and_blind_compliance_ledger_ready catches blind-review leak of team university and school name', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '一、调查组织实施',
      '本团队来自浙江财经大学统计学院，组织 12 名调查员赴社区开展入户访谈。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [41] ai_and_blind_compliance_ledger_ready catches blind-review leak of advisor/mentor name in acknowledgments', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录四 致谢',
      '衷心感谢张明远教授的悉心指导与审阅，指导教师：张明远教授。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [42] ai_and_blind_compliance_ledger_ready catches blind-review leak of student ID, phone number, and email', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录一 问卷卷首语',
      '如有疑问请联系队长（学号：2023108452，联系电话：13812345678，电子邮箱：survey_team@zufe.edu.cn）。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [43] ai_and_blind_compliance_ledger_ready catches blind-review leak of grant approval code and local disk path', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录二 数据复现说明',
      '本研究受国家自然科学基金（72371088）资助，清洗脚本读取路径为 C:\\Users\\zhangsan\\Desktop\\clean_data.csv。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [44] ai_and_blind_compliance_ledger_ready catches structured complianceLedger with blindPassed=false or humanFieldworkVerified=false', () => {
  const doc = makeDoc(
    [makeSection('s1', '一、引言', '围绕城市社区养老助餐服务开展实地抽样调查。')],
    {
      complianceLedger: {
        schema: 'AiBlindComplianceLedger/v1',
        blindPassed: false,
        leakCount: 2,
        humanFieldworkVerified: false,
        humanStatAuditVerified: true,
      },
    },
  );
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'fail');
});

test('CI-FE-50 [45] ai_and_blind_compliance_ledger_ready exempts compliant 5-stage human-machine boundary disclosure & anonymized text', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '附录三 双盲匿名核验与智能辅助工具规范使用说明',
      '本研究严格执行 12 维双盲匿名脱敏（以“样本城市”“某高校”替代具体地名与院校名称，已隐去团队成员与指导教师信息）。五阶段人机权责核定如下：（1）选题与文献梳理：人工独立检索核验原文；（2）问卷设计：团队自主编制并经预调查信效度检验；（3）实地抽样与原始数据采集：100% 由调查员实地拦截与入户人工回收，绝不采用任何智能辅助工具合成数据；（4）统计建模与参数核验：全部回归系数、标准误、自由度与 p 值均由团队成员使用统计代码独立复算核验；（5）正文撰写与润色：智能辅助工具仅用于语病校对与排版格式检查，核心观点与对策均由团队独立撰写。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'na');
});

test('CI-FE-50 [46] ai_and_blind_compliance_ledger_ready does NOT false-positive on survey subjects about college students or generative AI tools', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '一、研究背景与调查对象',
      '围绕样本城市高校大学生群体对生成式人工智能数字学习辅助工具的采纳意愿开展分层配额调查，累计在某高校教学区实地回收有效问卷 628 份。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'na');
});

test('CI-FE-50 [47] ai_and_blind_compliance_ledger_ready does NOT false-positive on GB/T 7714 bibliography references citing university presses', () => {
  const doc = makeDoc([
    makeSection('s1', '一、引言', '已有文献系统探讨了分层抽样事后加权校准方法 [1]。'),
    makeSection(
      'ref',
      '参考文献',
      '[1] 金勇进, 杜子芳. 抽样技术（第五版）[M]. 北京: 中国人民大学出版社, 2021.\n[2] 王明. 倾向得分加权方法综述[J]. 北京大学学报, 2023, 59(2): 12-25.',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'ai_and_blind_compliance_ledger_ready').check.status, 'na');
});

test('CI-FE-50 [48] ai_and_blind_compliance_ledger_ready exempts negated compliance redlines and declared teaching simulation demos', () => {
  const docNeg = makeDoc([
    makeSection(
      's1',
      '附录三 合规红线承诺',
      '本团队严禁以智能辅助工具合成样本替代实地回收，杜绝未经人工独立复算采信统计结果，并彻底清除真实校名与指导教师姓名。',
    ),
  ]);
  assert.equal(getBenchCheck(docNeg, 'ai_and_blind_compliance_ledger_ready').check.status, 'na');

  const docSim = makeDoc(
    [makeSection('s1', '四、方法教学演示', '\u3010教学模拟数据\u3011本节仅用于演示双重稳健估计计算步骤。')],
    { title: '抽样方法教学模拟演示稿', subtitle: '方法教学模拟示例' },
  );
  assert.equal(getBenchCheck(docSim, 'ai_and_blind_compliance_ledger_ready').check.status, 'na');
});

test('CI-FE-50 [49] ai_and_blind_compliance_ledger_ready routes section-level violation to delivery advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('sec-comp', '六、实施说明', '本团队来自中央财经大学统计与数学学院，核心统计结论由智能辅助工具自动生成未经人工复核。'),
  ]);
  const bench = benchmarkReport(doc);
  const delAdv = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok(delAdv);
  assert.ok(advisorReading(delAdv, bench).issues.some((i) => i.id === 'ai_and_blind_compliance_ledger_ready'));

  const secProblems = sectionIssues(doc, 'sec-comp', benchmarkReport);
  const hit = secProblems.find((p) => p.check.id === 'ai_and_blind_compliance_ledger_ready');
  assert.ok(hit);
  assert.equal(hit.advisor.id, 'delivery');
});

// ============================================================================
// Group 5: Compound, Exact Boundaries, 22-Rule Matrix & End-to-End Bridges (Tests 50-60)
// ============================================================================

test('CI-FE-50 [50] simultaneous violation of all 3 Wave 41 rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection('s1', '三、样本配平', '采用 Raking 事后分层加权校准（Deff_w = 1.32，Kish n_eff = 485），严格限定在抽样框内解释。'),
    makeSection('s2', '五、双重稳健估计', '倾向得分修剪于 [0.05, 0.95]，加权后最大 |SMD| = 0.036 <= 0.10，E-value = 2.52。'),
    makeSection('s3', '附录三 智能辅助工具规范使用说明', '原始问卷 100% 人工实地回收，全部统计量经团队人工独立复算核验，全文完成双盲脱敏。'),
  ]);
  const dirtyDoc = makeDoc([
    makeSection('s1', '三、样本外推', '样本青年占比高达 86.4%，未经 Raking 加权校准直接外推全国市场总规模达 580 亿元。'),
    makeSection('s2', '五、双重稳健估计', '倾向得分含 0.002 极端值未做修剪，加权后最大 |SMD| = 0.25 仍宣称完全均衡。'),
    makeSection('s3', '附录三 说明', '本团队来自上海财经大学统计与管理学院，调查样本数据由智能辅助工具直接合成替代实地回收。'),
  ]);

  const cleanBench = benchmarkReport(cleanDoc);
  const dirtyBench = benchmarkReport(dirtyDoc);
  const audit = auditRakingAipwAndCompliancePitfalls(dirtyDoc);

  assert.equal(audit.clean, false);
  assert.deepEqual(audit.failedIds, [...RAKING_AIPW_COMPLIANCE_IDS]);
  assert.deepEqual(audit.failedBackendRuleIds, [
    'unweighted_demographic_skew_generalization',
    'propensity_common_support_violation',
    'unreviewed_automated_data_or_conclusion_claim',
  ]);
  assert.ok(dirtyBench.score < cleanBench.score, `Expected dirty (${dirtyBench.score}) < clean (${cleanBench.score})`);
});

test('CI-FE-50 [51] compliant Raking + trimmed AIPW + 5-stage compliance ledger never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([makeSection('s1', '一、绪论', '本研究聚焦城市社区养老助餐服务可持续运营机制。')]);
  const richDoc = makeDoc([
    makeSection(
      's1',
      '一、绪论',
      '本研究聚焦城市社区养老助餐服务可持续运营机制。经 Deming–Stephan Raking 校准（Deff_w = 1.29，n_eff = 502）与 [0.05, 0.95] 修剪双重稳健 AIPW 核验（最大 |SMD| = 0.034，E-value = 2.35），原始数据 100% 实地人工回收且全部统计量经团队独立复算。',
    ),
  ]);
  for (const id of RAKING_AIPW_COMPLIANCE_IDS) {
    assert.equal(getBenchCheck(baseDoc, id).check.status, 'na');
    assert.equal(getBenchCheck(richDoc, id).check.status, 'na');
  }
});

test('CI-FE-50 [52] auditRakingAipwAndCompliancePitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  const badRes = auditRakingAipwAndCompliancePitfalls(
    '样本青年占比高达 84.5%，未经 Raking 事后分层校准直接外推全市市场规模达 95 亿元；加权后 |SMD| = 0.22 仍宣称完全均衡；调查样本由智能辅助工具直接合成替代实地回收。',
  );
  assert.equal(badRes.clean, false);
  assert.equal(badRes.failedIds.length, 3);

  const okRes = auditRakingAipwAndCompliancePitfalls(
    '经 Raking 事后分层校准（Deff_w = 1.35，Kish n_eff = 460）与 [0.05, 0.95] 共同支撑域修剪（最大 |SMD| = 0.042，E-value = 2.28），样本 100% 人工实地回收且参数经团队独立复算。',
  );
  assert.equal(okRes.clean, true);
  assert.deepEqual(okRes.failedIds, []);
});

test('CI-FE-50 [53] structured callout/paragraph blocks inside sections are audited alongside body text', () => {
  const doc = makeDoc([
    makeSection('s1', '五、分析与合规', '详见下方说明块。', [
      { kind: 'callout', text: '样本青年群体占比高达 83.2%，未经 Raking 加权校准直接外推全国市场规模达 260 亿元。' },
      { kind: 'paragraph', text: '加权后最大 |SMD| = 0.21，组间协变量已完全均衡。' },
      { kind: 'callout', text: '指导教师：王建国教授，学号：2022109988。' },
    ]),
  ]);
  const audit = auditRakingAipwAndCompliancePitfalls(doc);
  assert.deepEqual(audit.failedIds, [...RAKING_AIPW_COMPLIANCE_IDS]);
});

test('CI-FE-50 [54] abstract claims of unweighted skew extrapolation, SMD spin, or blind leak are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究来自复旦大学经济学院团队；样本学生占比高达 88.0%，直接推算全市消费总额达 110 亿元；AIPW 加权后最大 |SMD| = 0.19 表明已完全均衡。\n关键词：社区助餐；加权校准；双重稳健',
    ),
    makeSection('b1', '一、引言', '围绕社区助餐展开实证研究。'),
  ]);
  const audit = auditRakingAipwAndCompliancePitfalls(doc);
  assert.deepEqual(audit.failedIds, [...RAKING_AIPW_COMPLIANCE_IDS]);
});

test('CI-FE-50 [55] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's1',
      '三、抽样设计',
      '写作提示\u3011切勿在青年占比高达 85% 且未经 Raking 加权校准时直接外推全国市场规模达 500 亿元，亦勿保留指导教师：张某某教授。\n\n本节按多阶段分层抽样方案推进，严格执行双盲脱敏与人工复核。',
    ),
  ]);
  const audit = auditRakingAipwAndCompliancePitfalls(doc);
  assert.equal(audit.clean, true);
});

test('CI-FE-50 [56] exact numerical boundaries: Deff_w=3.50, n_eff=30, |SMD|=0.10, overlap=60%, E-value=1.25 pass while beyond fail', () => {
  const passDoc = makeDoc(
    [
      makeSection('s1', '三、加权诊断', '事后分层校准后加权设计效应 Deff_w = 3.50，Kish 有效样本量 n_eff = 30，权重处于可接受边界。'),
      makeSection('s2', '五、AIPW 诊断', '共同支撑域重叠率为 60%，加权后最大 |SMD| = 0.10，E-value = 1.25，满足基准门槛。'),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'r-ok-1',
            method: 'raking-weights',
            title: '临界加权表',
            headers: ['Deff_w', 'n_eff'],
            rows: [['3.50', '30']],
          },
          {
            id: 'r-ok-2',
            method: 'doubly-robust-aipw',
            title: '临界均衡表',
            headers: ['加权后最大 SMD', '共同支撑重叠率'],
            rows: [['0.10', '60%']],
          },
        ],
      },
    },
  );
  assert.equal(auditRakingAipwAndCompliancePitfalls(passDoc).clean, true);

  const failDeff = auditRakingAipwAndCompliancePitfalls('加权设计效应 Deff_w = 3.51，表明权重温和无方差膨胀且完全代表总体。');
  assert.ok(failDeff.failedIds.includes('post_stratification_or_skew_bounded'));

  const failNeff = auditRakingAipwAndCompliancePitfalls('Kish 有效样本量 n_eff = 29，说明精度充足可直接外推代表全市总体。');
  assert.ok(failNeff.failedIds.includes('post_stratification_or_skew_bounded'));

  const failSmd = auditRakingAipwAndCompliancePitfalls('加权后最大 |SMD| = 0.11，表明组间协变量已完全均衡。');
  assert.ok(failSmd.failedIds.includes('propensity_overlap_balance_verified'));

  const failOverlap = auditRakingAipwAndCompliancePitfalls('共同支撑域重叠率仅为 59%，但模型仍确认了因果效应。');
  assert.ok(failOverlap.failedIds.includes('propensity_overlap_balance_verified'));

  const failEvalue = auditRakingAipwAndCompliancePitfalls('测算得 E-value = 1.20，证明结果完全不受未观测混淆影响。');
  assert.ok(failEvalue.failedIds.includes('propensity_overlap_balance_verified'));
});

test('CI-FE-50 [57] auditRakingAipwAndCompliancePitfalls handles sparse/undefined bodies, malformed ledger, and corrupt results safely', () => {
  const weirdDoc = {
    ...createEditorContent(),
    report: [
      { id: 'w1', title: undefined, body: undefined, source: '' },
      { id: 'w2', title: '五、空节', body: '   ', blocks: [{ kind: 'paragraph', text: null }] },
    ],
    complianceLedger: 'corrupt-non-object',
    quality: {
      findings: [],
      results: [null, { id: 'bad', method: 42, headers: 'bad', rows: [null, ['x']] }],
    },
  };
  const res = auditRakingAipwAndCompliancePitfalls(weirdDoc);
  assert.equal(res.clean, true);
  assert.equal(res.checks.length, 3);
});

test('CI-FE-50 [58] full 22-rule Waves 35-41 compound red-team trigger + adversarial diagnostic hygiene lock', () => {
  const bold = '**';
  const zeroP = 'p=0.000';
  const megaDirtyDoc = makeDoc([
    makeSection(
      's-orphan',
      '二、微博爬虫与高频词云',
      '爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。',
    ),
    makeSection(
      's-stuff',
      '三、抽样与原始问卷堆砌',
      '分层抽样（Deff=1.36，n=648），但回收样本青年占比高达 86.0%，未经 Raking 事后分层校准直接外推全国市场总规模达 680 亿元：\nQ1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。',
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
      's-act',
      '五、宏观对策与路演说明',
      `建议政府加大补贴，零成本投入即可实现 100% 顾客满意度与营收翻倍；路演 PPT ${bold}单页字数高达 340 字${bold}且语速达 295 字/分钟；\u3010违规括号\u3011本团队来自武汉大学经济与管理学院（指导教师：陈某某教授，${zeroP}），${bold}调查样本由智能辅助工具直接合成替代实地回收${bold}。`,
    ),
  ]);

  const bench = benchmarkReport(megaDirtyDoc);
  const all22Ids = [
    ...GRAND_FINALS_PITFALL_IDS,
    ...NARRATIVE_COHERENCE_IDS,
    ...ECONOMETRIC_AND_VOLUME_IDS,
    ...ORDINAL_LPA_IPA_IDS,
    ...PSYCHOMETRIC_SPATIAL_IDS,
    ...ROBUSTNESS_AND_REHEARSAL_IDS,
    ...RAKING_AIPW_COMPLIANCE_IDS,
  ];
  assert.equal(all22Ids.length, 22);
  for (const id of all22Ids) {
    const chk = bench.checks.find((c) => c.id === id);
    assert.ok(chk, `Missing check ${id}`);
    assert.equal(chk.status, 'fail', `Expected check ${id} to fail on 22-rule compound dirty doc, got ${chk.status}: ${chk.detail}`);
    assertPureAcademicDiagnostic(chk.detail, `22rule:${id}:detail`);
  }

  const w41Audit = auditRakingAipwAndCompliancePitfalls(megaDirtyDoc);
  for (const chk of w41Audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `w41:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `w41:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-50 [59] Wave 41 specs, advisor rules, and CI-FE-50 source contain zero banned jargon tokens', () => {
  const thisFileRaw = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const advisorsRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'agent', 'advisors.ts'), 'utf8');
  const benchmarkRaw = fs.readFileSync(path.join(FRONTEND_ROOT, 'lib', 'report-benchmark.ts'), 'utf8');
  const wave41SliceIdx = benchmarkRaw.indexOf('RAKING_AIPW_COMPLIANCE_IDS');
  assert.ok(wave41SliceIdx > 0, 'Expected RAKING_AIPW_COMPLIANCE_IDS in report-benchmark.ts');
  const wave41BenchmarkSlice = benchmarkRaw.slice(wave41SliceIdx, wave41SliceIdx + 24000);

  const bannedTermRe = new RegExp(['\\u5927\\u6a21\\u578b', '\\u63d0\\u793a\\u8bcd', '\\bPr' + 'ompt\\b'].join('|'), 'u');
  assert.doesNotMatch(thisFileRaw, bannedTermRe, 'CI-FE-50 must contain zero banned terms');
  assert.doesNotMatch(advisorsRaw, bannedTermRe, 'advisors.ts must contain zero banned terms');
  assert.doesNotMatch(wave41BenchmarkSlice, bannedTermRe, 'report-benchmark.ts Wave 41 slice must contain zero banned terms');
});

test('CI-FE-50 [60] end-to-end raking-and-doubly-robust-weaver outputs & optional compliance ledger pass benchmarkReport cleanly', async () => {
  const ageCol = [];
  const genderCol = [];
  const treatCol = [];
  const cov1 = [];
  const cov2 = [];
  const outcomeCol = [];
  for (let i = 0; i < 80; i++) {
    const isYouth = i < 54 ? '青年' : '中老年';
    const gender = i % 2 === 0 ? '女' : '男';
    const z1 = -1.2 + (i % 8) * 0.34;
    const z2 = (i * 3) % 5 - 2;
    const pTreat = 1 / (1 + Math.exp(-(0.35 * z1 + 0.2 * z2)));
    const tr = (i % 10) / 10 < pTreat ? 1 : 0;
    const y = 3.1 + 0.55 * tr + 0.28 * z1 + 0.15 * z2 + (((i * 7) % 5) - 2) * 0.09;
    ageCol.push(isYouth);
    genderCol.push(gender);
    treatCol.push(tr);
    cov1.push(z1);
    cov2.push(z2);
    outcomeCol.push(y);
  }

  const rakingRes = computeRakingPostStratification({
    margins: [
      { name: '年龄层', values: ageCol, targets: { 青年: 0.45, 中老年: 0.55 } },
      { name: '性别', values: genderCol, targets: { 女: 0.5, 男: 0.5 } },
    ],
    outcome: outcomeCol,
    outcomeName: '持续复购倾向',
  });
  assert.ok(rakingRes.deffW <= 3.5, `Expected deffW <= 3.5, got ${rakingRes.deffW}`);
  assert.ok(rakingRes.nEff >= 30, `Expected nEff >= 30, got ${rakingRes.nEff}`);

  const aipwRes = computeDoublyRobustAipw({
    treatment: treatCol,
    outcome: outcomeCol,
    covariates: [cov1, cov2],
    covariateNames: ['服务品质感知', '规则透明感知'],
    treatmentName: '高频参与状态',
    outcomeName: '持续复购倾向',
  });
  assert.ok(aipwRes.maxWeightedAbsSmd <= 0.1, `Expected maxWeightedAbsSmd <= 0.10, got ${aipwRes.maxWeightedAbsSmd}`);
  assert.ok(aipwRes.eValuePoint >= 1.25, `Expected eValuePoint >= 1.25, got ${aipwRes.eValuePoint}`);

  let ledgerAppendixBody =
    '本研究严格落实双盲匿名核验，实地调查问卷 100% 由人工入户回收，全部统计模型参数与自由度均经团队独立复算核验。';
  const ledgerModPath = path.join(FRONTEND_ROOT, 'lib', 'blind-and-ai-compliance-ledger.ts');
  if (fs.existsSync(ledgerModPath)) {
    const ledgerMod = await import('../lib/blind-and-ai-compliance-ledger.ts');
    const buildFn =
      ledgerMod.buildBlindAndAiComplianceLedger ??
      ledgerMod.createBlindAndAiComplianceLedger ??
      null;
    if (typeof buildFn === 'function') {
      const sampleDoc = makeDoc([makeSection('s0', '一、研究概述', '围绕样本城市社区老年助餐服务开展实地分层配额抽样调查。')]);
      const built = buildFn(sampleDoc);
      if (typeof built?.markdown === 'string' && built.markdown.trim()) {
        ledgerAppendixBody = built.markdown;
      }
    }
  }

  const doc = makeDoc(
    [
      makeSection(
        's-rak',
        '三、样本结构事后分层加权校准',
        `针对初始样本青年占比偏高的结构差异，采用 Deming–Stephan Raking 迭代比例拟合校准至人口基准，校准后加权设计效应 Deff_w = ${rakingRes.deffW.toFixed(3)}，Kish 有效样本量 n_eff = ${rakingRes.nEff.toFixed(1)}，加权均值 ${rakingRes.outcomeSummary?.weightedMean.toFixed(3) ?? '3.450'}。`,
      ),
      makeSection(
        's-aipw',
        '五、双重稳健 AIPW 处理效应与敏感性边界',
        `在 [0.05, 0.95] 共同支撑域夹紧修剪下，双重稳健估计效应 τ_DR = ${aipwRes.tauDr.toFixed(3)}（SE = ${aipwRes.seDr.toFixed(3)}），加权后最大 |SMD| = ${aipwRes.maxWeightedAbsSmd.toFixed(3)} <= 0.10，VanderWeele E-value = ${aipwRes.eValuePoint.toFixed(2)}。`,
      ),
      makeSection('s-comp', '附录三 双盲匿名核验与智能辅助工具规范使用说明', ledgerAppendixBody),
    ],
    {
      quality: {
        findings: [],
        results: [
          {
            id: 'snap-rak',
            method: 'raking-weights',
            title: '事后分层加权校准表',
            headers: ['Deff_w', 'n_eff'],
            rows: [[rakingRes.deffW.toFixed(4), rakingRes.nEff.toFixed(2)]],
            warnings: [],
          },
          {
            id: 'snap-aipw',
            method: 'doubly-robust-aipw',
            title: '双重稳健 AIPW 估计表',
            headers: ['τ_DR', '加权后最大 SMD', 'E-value'],
            rows: [[aipwRes.tauDr.toFixed(4), aipwRes.maxWeightedAbsSmd.toFixed(4), aipwRes.eValuePoint.toFixed(3)]],
            warnings: [],
          },
        ],
      },
    },
  );

  const audit = auditRakingAipwAndCompliancePitfalls(doc);
  assert.equal(audit.clean, true, `Expected clean audit, got failedIds=${audit.failedIds.join(',')}: ${JSON.stringify(audit.checks.filter((c) => c.violated))}`);
  for (const id of RAKING_AIPW_COMPLIANCE_IDS) {
    assert.equal(getBenchCheck(doc, id).check.status, 'na');
  }
});
