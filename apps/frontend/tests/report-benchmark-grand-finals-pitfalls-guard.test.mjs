import assert from 'node:assert/strict';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { emptyReference } from '../lib/references.ts';
import {
  GRAND_FINALS_PITFALL_BACKEND_PARITY,
  GRAND_FINALS_PITFALL_IDS,
  GRAND_FINALS_PITFALL_SPECS,
  auditGrandFinalsMethodPitfalls,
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
// Group 1: Registry, Cross-Stack Parity & 57-Check Advisor Bijection (Tests 1-5)
// ============================================================================

test('CI-FE-32 [01] GRAND_FINALS_PITFALL_IDS freezes exact 4 specialty pitfall check IDs in canonical order', () => {
  assert.deepEqual(GRAND_FINALS_PITFALL_IDS, [
    'fsqcaLowPriOrCausal',
    'psmCausalOrImbalance',
    'kanoUnpairedMeanMisuse',
    'conjointFatigueOrNoOptout',
  ]);
  assert.equal(GRAND_FINALS_PITFALL_SPECS.length, 4);
});

test('CI-FE-32 [02] GRAND_FINALS_PITFALL_BACKEND_PARITY locks 1:1 mapping to backend pre_submission_rules.py IDs & M09/M10/M14/M15 codes', () => {
  assert.deepEqual(GRAND_FINALS_PITFALL_BACKEND_PARITY, {
    fsqcaLowPriOrCausal: 'fsqca_uncalibrated_or_low_pri',
    psmCausalOrImbalance: 'psm_causal_overreach_or_imbalance',
    kanoUnpairedMeanMisuse: 'kano_unpaired_or_mean_misuse',
    conjointFatigueOrNoOptout: 'conjoint_excessive_cards_or_missing_optout',
  });

  const byId = Object.fromEntries(GRAND_FINALS_PITFALL_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.fsqcaLowPriOrCausal.modelCode, 'M14');
  assert.equal(byId.psmCausalOrImbalance.modelCode, 'M15');
  assert.equal(byId.kanoUnpairedMeanMisuse.modelCode, 'M09');
  assert.equal(byId.conjointFatigueOrNoOptout.modelCode, 'M10');
});

test('CI-FE-32 [03] all 4 specialty pitfall specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of GRAND_FINALS_PITFALL_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
    assert.ok(['analysis', 'design'].includes(spec.dimension), `${spec.id}.dimension`);
    assert.ok(['modeling', 'design'].includes(spec.advisorId), `${spec.id}.advisorId`);
  }
});

test('CI-FE-32 [04] ADVISORS[].checks and SECTION_CHECKS maintain strict 1:1 bijection across all >= 58 benchmarkReport checks', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 58, `Expected >= 58 total benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, advisorOwnedIds.length, 'No check may be owned by two advisors');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());

  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  assert.ok(modelingAdvisor?.checks.includes('fsqcaLowPriOrCausal'));
  assert.ok(modelingAdvisor?.checks.includes('psmCausalOrImbalance'));
  assert.ok(designAdvisor?.checks.includes('kanoUnpairedMeanMisuse'));
  assert.ok(designAdvisor?.checks.includes('conjointFatigueOrNoOptout'));

  for (const id of GRAND_FINALS_PITFALL_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-32 [05] all 4 rich-study.ts Grand-Finals exemplars achieve 100/100 score and zero false-positive pitfall flags', async () => {
  const exemplarTopics = [
    '城市老年人社区养老助餐可持续运营调查',
    '大学生生成式AI数字学习工具深度采纳调查',
    '非遗古镇沉浸式夜间文旅消费意愿与复游机制调查',
    '新中式茶饮功能性健康饮品溢价意愿与渠道黏性调查',
  ];

  for (const topic of exemplarTopics) {
    const pack = await buildRichDemoPack(topic);
    const bench = benchmarkReport(pack.report);
    assert.equal(bench.score, 100, `Expected exemplar "${topic}" to retain 100/100 score, got ${bench.score}`);
    for (const id of GRAND_FINALS_PITFALL_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditGrandFinalsMethodPitfalls(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: M14 fsQCA Pitfalls & Exemptions (fsqcaLowPriOrCausal, Tests 6-13)
// ============================================================================

test('CI-FE-32 [06] fsqcaLowPriOrCausal catches uncalibrated raw Likert scores fed directly into fsQCA truth table', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-uncal',
      '五、组态路径分析',
      '在模糊集定性比较分析中，本研究直接将原始五级李克特量表均值代入 fsQCA 构建真值表并开展布尔最小化。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /0\.95\s*\/\s*0\.501\s*\/\s*0\.05/u);
  assertPureAcademicDiagnostic(check.detail, 'fsqca-uncalibrated');
});

test('CI-FE-32 [07] fsqcaLowPriOrCausal catches raw consistency < 0.75 packaged as a sufficient configuration', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-low-cons',
      '五、组态充分性分析',
      '组态 S1（技术易用 × 社群支持）的原始一致性 = 0.68，覆盖度为 0.34，构成高采纳意愿的核心充分组态。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'fail');
  const audit = auditGrandFinalsMethodPitfalls(doc);
  assert.deepEqual(audit.failedIds, ['fsqcaLowPriOrCausal']);
  assert.deepEqual(audit.failedBackendRuleIds, ['fsqca_uncalibrated_or_low_pri']);
});

test('CI-FE-32 [08] fsqcaLowPriOrCausal catches PRI < 0.50 simultaneous-subset ambiguity packaged as valid solution', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-low-pri',
      '五、模糊集组态结果',
      '真值表分析识别出两条驱动路径，其中路径二的一致性为 0.81、PRI 一致性 = 0.41，表明该组态稳健驱动高满意度。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /PRI/u);
  assertPureAcademicDiagnostic(check.detail, 'fsqca-low-pri');
});

test('CI-FE-32 [09] fsqcaLowPriOrCausal catches asymmetric fsQCA configuration misread as symmetric linear marginal net causal effect', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-linear',
      '五、组态机制讨论',
      'fsQCA 组态结果证明了价格感知单一变量的线性边际净效应，每提升 1 个单位直接导致复购意愿提高 22%。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'fail');
});

test('CI-FE-32 [10] fsqcaLowPriOrCausal exempts properly calibrated (0.95/0.501/0.05) fsQCA with consistency >= 0.80 and PRI >= 0.70', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-clean',
      '五、模糊集定性比较分析',
      '采用直接校准法锚定 95%、50%、5% 分位点（交叉点 0.50 微调为 0.501 防止丢样），频数阈值设为 3、原始一致性阈值设为 0.80、PRI 阈值设为 0.72；中间解总体一致性达 0.864、总覆盖度为 0.582，呈殊途同归的非对称并发组态特征。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-32 [11] fsqcaLowPriOrCausal exempts honest exclusion of low-consistency or low-PRI truth-table rows', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-exclude',
      '五、真值表筛选',
      '在构建 fsQCA 真值表时，严格剔除原始一致性 = 0.71 或 PRI = 0.43 的矛盾行，仅保留 PRI >= 0.70 的充分行进入标准化分析。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [12] fsqcaLowPriOrCausal exempts single-condition necessity non-claim (< 0.90) and negated linear-effect caution', () => {
  const doc = makeDoc([
    makeSection(
      's-fsqca-nec',
      '五、必要性与边界',
      'fsQCA 单一条件必要性检验显示各项前因一致性均低于 0.90（最高为 0.69），不构成高意愿的必要条件；同时组态充分性并非单一变量线性净因果效应，不能直接等同于回归边际弹性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [13] fsqcaLowPriOrCausal routes section-level violation to modeling advisor via sectionIssues & advisorReading', () => {
  const doc = makeDoc([
    makeSection('s-bad', '五、组态分析', 'fsQCA 路径一的 PRI = 0.38，构成驱动高复购的核心组态。'),
    makeSection('s-ok', '六、对策建议', '由运营中心牵头按季度复盘服务达标率。'),
  ]);
  const { bench } = getBenchCheck(doc, 'fsqcaLowPriOrCausal');
  const modeling = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(advisorReading(modeling, bench).issues.some((c) => c.id === 'fsqcaLowPriOrCausal'));
  const secBad = sectionIssues(doc, 's-bad', benchmarkReport);
  assert.ok(secBad.some((x) => x.check.id === 'fsqcaLowPriOrCausal' && x.advisor.id === 'modeling'));
  assert.deepEqual(sectionIssues(doc, 's-ok', benchmarkReport), []);
});

// ============================================================================
// Group 3: M15 PSM Pitfalls & Exemptions (psmCausalOrImbalance, Tests 14-20)
// ============================================================================

test('CI-FE-32 [14] psmCausalOrImbalance catches cross-sectional PSM claiming to completely eliminate endogeneity or unobserved confounding', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-endog',
      '五、倾向得分匹配分析',
      '通过 1:1 倾向得分匹配（PSM）彻底消除了模型内生性与未观测混杂偏倚，严格证明了社区助餐补贴对主观幸福感的净因果效应。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /ATT/u);
  assertPureAcademicDiagnostic(check.detail, 'psm-causal-overreach');
});

test('CI-FE-32 [15] psmCausalOrImbalance catches post-matching |SMD| > 0.20 decimal imbalance spun as balanced', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-smd',
      '五、平衡性检验',
      '经近邻倾向得分匹配后，年龄与月收入的标准化均值差 |SMD| 分别为 0.27 与 0.32，各协变量均已达到平衡并通过平衡性检验。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'fail');
  const audit = auditGrandFinalsMethodPitfalls(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['psm_causal_overreach_or_imbalance']);
});

test('CI-FE-32 [16] psmCausalOrImbalance catches post-matching > 20% standardized bias percentage spun as balanced', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-pct',
      '五、倾向值匹配检验',
      'PSM 卡尺匹配后核心协变量的标准偏倚为 26.8%，整体平衡效果良好，满足平衡性要求。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'fail');
});

test('CI-FE-32 [17] psmCausalOrImbalance exempts pre-matching |SMD| > 0.20 when post-matching |SMD| < 0.10', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-pre-post',
      '五、倾向得分匹配稳健性核查',
      '匹配前年龄与收入标准化均值差 |SMD| 高达 0.54，经 0.2 倍标准差卡尺近邻匹配后各协变量 |SMD| 均降至 0.07 以下（最大为 0.068），共同支撑域保留率 94.2%，通过平衡性检验；匹配后平均净差异 ATT = 0.31（p = 0.003）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-32 [18] psmCausalOrImbalance exempts honest disclosure of post-matching |SMD| > 0.20 imbalance failure', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-honest-fail',
      '五、匹配诊断',
      '初步近邻匹配后受教育年限的 |SMD| 仍为 0.24（超出 0.10 阈值），尚未达到平衡且未通过平衡性检验，故补充平方项重新估计倾向得分。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [19] psmCausalOrImbalance exempts negated endogeneity and unobserved-confounder boundary statements', () => {
  const doc = makeDoc([
    makeSection(
      's-psm-caution',
      '七、研究局限',
      '尽管倾向得分匹配（PSM）有效削减了可观测协变量偏倚，但横截面观测匹配不能彻底消除内生性，亦无法排除未观测混杂偏差，故不宣称证明严格因果效应。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'psmCausalOrImbalance');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [20] psmCausalOrImbalance routes section-level violation to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s-psm-bad', '五、PSM 分析', 'PSM 匹配等同于随机对照实验，彻底消除了内生性问题。'),
  ]);
  const issues = sectionIssues(doc, 's-psm-bad', benchmarkReport);
  assert.ok(issues.some((x) => x.check.id === 'psmCausalOrImbalance' && x.advisor.id === 'modeling'));
});

// ============================================================================
// Group 4: M09 KANO Pitfalls & Exemptions (kanoUnpairedMeanMisuse, Tests 21-26)
// ============================================================================

test('CI-FE-32 [21] kanoUnpairedMeanMisuse catches confessing missing reverse items while still assigning KANO attributes', () => {
  const doc = makeDoc([
    makeSection(
      's-kano-unpaired',
      '六、需求属性分类',
      '受限于问卷篇幅未设置反向题，本研究在单向满意度量表题基础上划分 KANO 必备属性、期望属性与魅力属性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /5×5/u);
  assertPureAcademicDiagnostic(check.detail, 'kano-unpaired');
});

test('CI-FE-32 [22] kanoUnpairedMeanMisuse catches classifying KANO categories solely by single-direction Likert mean', () => {
  const doc = makeDoc([
    makeSection(
      's-kano-mean',
      '六、卡诺模型分析',
      '本研究直接按照五级李克特量表平均分高低硬划 KANO 需求属性，识别核心改进服务项。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.equal(check.status, 'fail');
});

test('CI-FE-32 [23] kanoUnpairedMeanMisuse catches numeric Likert mean cutoffs mapped directly to KANO M/O/A/I labels', () => {
  const doc = makeDoc([
    makeSection(
      's-kano-cutoff',
      '六、KANO 属性判定',
      '在 KANO 分类中，将满意度均值 > 4.2 直接划为魅力属性，均值介于 3.5–4.2 归为期望属性，低于 3.5 定为必备属性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.equal(check.status, 'fail');
  const audit = auditGrandFinalsMethodPitfalls(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['kano_unpaired_or_mean_misuse']);
});

test('CI-FE-32 [24] kanoUnpairedMeanMisuse exempts paired 5x5 KANO matrix with Better-Worse coefficients and Q+R < 15%', () => {
  const doc = makeDoc([
    makeSection(
      's-kano-clean',
      '六、KANO 需求分类与 Better-Worse 象限',
      '围绕 6 项适老助餐功能同步采集正向（具备该功能时）与反向（不具备该功能时）五档非对称评价，依据 5×5 交叉分类表统计 M/O/A/I/R/Q 频数（可疑与反向样本占比 Q+R = 4.8% < 15%），并核算 Better = (A+O)/(A+O+M+I) 与 Worse = -(O+M)/(A+O+M+I)。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-32 [25] kanoUnpairedMeanMisuse exempts negated methodological warnings against single-mean KANO', () => {
  const doc = makeDoc([
    makeSection(
      's-kano-neg',
      '二、问卷设计规范',
      'KANO 模块严格配齐正反双向题对，严禁未设置反向题而仅凭单向李克特均值硬划需求属性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [26] kanoUnpairedMeanMisuse routes section-level violation to design advisor', () => {
  const doc = makeDoc([
    makeSection('s-kano-bad', '六、KANO 分析', '由于缺少反向问项，直接依据单向满意度均值划分 KANO 魅力属性。'),
  ]);
  const designAdvisor = ADVISORS.find((a) => a.id === 'design');
  const { bench } = getBenchCheck(doc, 'kanoUnpairedMeanMisuse');
  assert.ok(advisorReading(designAdvisor, bench).issues.some((c) => c.id === 'kanoUnpairedMeanMisuse'));
  assert.ok(
    sectionIssues(doc, 's-kano-bad', benchmarkReport).some(
      (x) => x.check.id === 'kanoUnpairedMeanMisuse' && x.advisor.id === 'design',
    ),
  );
});

// ============================================================================
// Group 5: M10 Conjoint Pitfalls & Exemptions (conjointFatigueOrNoOptout, Tests 27-32)
// ============================================================================

test('CI-FE-32 [27] conjointFatigueOrNoOptout catches single respondent continuously evaluating > 15 orthogonal cards', () => {
  const doc = makeDoc([
    makeSection(
      's-conj-fatigue',
      '五、联合分析与偏好效用',
      '在正交联合分析模块中，要求每位受访者连续评估 24 张正交产品卡片并逐一打分，以估计部分价值效用。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjointFatigueOrNoOptout');
  assert.equal(check.status, 'fail');
  assert.match(check.detail, /12–15/u);
  assertPureAcademicDiagnostic(check.detail, 'conjoint-fatigue');
});

test('CI-FE-32 [28] conjointFatigueOrNoOptout catches unblocked > 15 orthogonal deck administered in full to every respondent', () => {
  const doc = makeDoc([
    makeSection(
      's-conj-unblocked',
      '二、选择实验设计',
      '正交设计共生成 18 张候选方案卡片，未做分块全部交由每名受访者一次性打分排序。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjointFatigueOrNoOptout');
  assert.equal(check.status, 'fail');
});

test('CI-FE-32 [29] conjointFatigueOrNoOptout catches missing opt-out baseline while extrapolating absolute market penetration', () => {
  const doc = makeDoc([
    makeSection(
      's-conj-noopt',
      '五、离散选择实验与市场预测',
      '离散选择实验采用强制三选一而未设置“均不选择”退出项，据此直接外推新套餐的绝对市场渗透率达 67.4%。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjointFatigueOrNoOptout');
  assert.equal(check.status, 'fail');
  const audit = auditGrandFinalsMethodPitfalls(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['conjoint_excessive_cards_or_missing_optout']);
});

test('CI-FE-32 [30] conjointFatigueOrNoOptout exempts > 15 total orthogonal profiles split via Blocking so each respondent sees <= 15 cards', () => {
  const doc = makeDoc([
    makeSection(
      's-conj-blocked',
      '二、离散选择实验区组设计',
      'D-optimal 正交设计共生成 18 张产品轮廓卡，采用区组 Block 分块轮换拆分为 3 个区组，每位受访者仅评估 6 张选择任务，且每组均设置“均不选择 / 维持现状”退出基线，据此核算属性相对重要性与边际支付意愿 WTP = -β_attr / β_price。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjointFatigueOrNoOptout');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-32 [31] conjointFatigueOrNoOptout exempts forced-choice conjoint that explicitly restricts scope to conditional relative preference', () => {
  const doc = makeDoc([
    makeSection(
      's-conj-conditional',
      '七、联合分析推论边界',
      '本轮预实验每名受访者评估 8 张正交卡片；因未设置“均不选择”退出项，估计份额仅反映已购人群内部的条件相对偏好，不能外推绝对市场渗透率或总体购买率。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'conjointFatigueOrNoOptout');
  assert.equal(check.status, 'na');
});

test('CI-FE-32 [32] conjointFatigueOrNoOptout routes section-level violation to design advisor', () => {
  const doc = makeDoc([
    makeSection('s-conj-bad', '五、联合分析', '联合分析要求单人连续作答 20 张正交方案卡片。'),
  ]);
  assert.ok(
    sectionIssues(doc, 's-conj-bad', benchmarkReport).some(
      (x) => x.check.id === 'conjointFatigueOrNoOptout' && x.advisor.id === 'design',
    ),
  );
});

// ============================================================================
// Group 6: Abstract/Block Scanning, Score Impact & Adversarial Hygiene (Tests 33-36)
// ============================================================================

test('CI-FE-32 [33] abstract lines and structured table/callout blocks are audited alongside section body prose', () => {
  const docWithAbstractAndBlock = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究通过倾向得分匹配（PSM）彻底消除了全部内生性，证明了补贴政策的净因果效应。\n关键词：倾向得分匹配；联合分析；组态分析；需求分类',
    ),
    makeSection('s-body', '五、实证结果', '详见下表说明。', [
      {
        id: 'blk-callout',
        kind: 'callout',
        text: '表 5-3 注释：fsQCA 组态三的 PRI = 0.35，作为核心充分组态纳入解释。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);

  const audit = auditGrandFinalsMethodPitfalls(docWithAbstractAndBlock);
  assert.equal(audit.clean, false);
  assert.deepEqual(audit.failedIds, ['fsqcaLowPriOrCausal', 'psmCausalOrImbalance']);
});

test('CI-FE-32 [34] specialty pitfalls penalize benchmark score when violated while naming compliant specialty methods never inflates score', () => {
  const baseDoc = makeDoc([
    makeSection('s1', '一、实证分析', '有效回收问卷 520 份，有效回收率 92.9%，信效度检验均达标。'),
    makeSection('s2', '二、对策与局限', '建议由街道社区牵头实施并按季度考核覆盖率；横截面样本外推存在局限。'),
  ]);
  const baseScore = benchmarkReport(baseDoc).score;

  const compliantSpecialtyDoc = structuredClone(baseDoc);
  compliantSpecialtyDoc.report[0].body +=
    '\n进一步采用 fsQCA（0.95/0.501/0.05 校准，一致性 0.85，PRI = 0.76）、PSM（匹配后 |SMD| < 0.08，估计 ATT）、5×5 正反配对 KANO 与含退出项的 8 卡分块联合分析交叉印证。';
  const compliantScore = benchmarkReport(compliantSpecialtyDoc).score;
  assert.equal(
    compliantScore,
    baseScore,
    `Compliant specialty methods must not artificially inflate score (${baseScore} vs ${compliantScore})`,
  );

  const violatedSpecialtyDoc = structuredClone(baseDoc);
  violatedSpecialtyDoc.report[0].body +=
    '\nfsQCA 路径 PRI = 0.39 构成核心充分组态；PSM 彻底消除内生性；未设置反向题直接按均值划分 KANO 魅力属性；每位受访者连续评估 22 张正交卡片。';
  const violatedBench = benchmarkReport(violatedSpecialtyDoc);
  assert.ok(
    violatedBench.score < baseScore,
    `Violating specialty pitfalls must penalize benchmark score (before=${baseScore}, after=${violatedBench.score})`,
  );
  for (const id of GRAND_FINALS_PITFALL_IDS) {
    assert.equal(violatedBench.checks.find((c) => c.id === id)?.status, 'fail', `Expected ${id} to fail`);
  }
});

test('CI-FE-32 [35] auditGrandFinalsMethodPitfalls accepts raw string input and ignores 写作提示 guidance blocks', () => {
  const guidanceOnly = [
    '\u3010写作提示\u3011本节可参考 fsQCA（注意勿将 PRI = 0.40 当作充分组态）或 PSM（勿写彻底消除内生性）撰写。',
    '1. 说明校准锚点',
    '',
    '正式正文：采用 5×5 正反双向配对 KANO 模型核算 Better-Worse 系数（Q+R = 3.2%）。',
  ].join('\n');

  const cleanAudit = auditGrandFinalsMethodPitfalls(guidanceOnly);
  assert.equal(cleanAudit.clean, true);
  assert.equal(cleanAudit.checks.find((c) => c.id === 'kanoUnpairedMeanMisuse')?.mentioned, true);
  assert.equal(cleanAudit.checks.find((c) => c.id === 'fsqcaLowPriOrCausal')?.mentioned, false);

  const dirtyRaw = '在联合分析中，要求每位受访者连续打分 25 张正交方案卡片，未设置“均不选择”退出项并直接外推绝对市场渗透率。';
  const dirtyAudit = auditGrandFinalsMethodPitfalls(dirtyRaw);
  assert.equal(dirtyAudit.clean, false);
  assert.deepEqual(dirtyAudit.failedIds, ['conjointFatigueOrNoOptout']);
});

test('CI-FE-32 [36] adversarial brackets, raw bold, and zero-p tokens inside dirty excerpts are sanitized out of diagnostic detail', () => {
  const boldMarker = '*'.repeat(2);
  const zeroPToken = ['p', '=', '0.000'].join('');
  const dirtyDoc = makeDoc([
    makeSection(
      's-adv',
      '五、高阶分析',
      `\u3010问题段落\u3011在 ${boldMarker}fsQCA${boldMarker} 分析中（${zeroPToken}），路径一\u300cPRI = 0.32\u300d构成充分组态；${boldMarker}PSM${boldMarker} 匹配后 |SMD| = 0.35（${zeroPToken}）仍宣称通过平衡性检验。`,
    ),
  ]);
  const audit = auditGrandFinalsMethodPitfalls(dirtyDoc);
  assert.equal(audit.clean, false);
  for (const chk of audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `adversarial:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `adversarial:${chk.id}:excerpt`);
    }
  }
});
