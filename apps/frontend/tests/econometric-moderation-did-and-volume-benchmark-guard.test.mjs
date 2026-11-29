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
  ECONOMETRIC_AND_VOLUME_SPECS,
  auditEconometricAndVolumePitfalls,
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
// Group 1: Registry, Cross-Stack Parity & 64/64 Advisor Bijection (Tests 1-5)
// ============================================================================

test('CI-FE-40 [01] ECONOMETRIC_AND_VOLUME_IDS freezes exact 3 Wave 37 econometric & volume check IDs', () => {
  assert.deepEqual(ECONOMETRIC_AND_VOLUME_IDS, [
    'moderationUncenteredVif',
    'didMissingParallelTrend',
    'rawAppendixInMainBody',
  ]);
  assert.equal(ECONOMETRIC_AND_VOLUME_SPECS.length, 3);
});

test('CI-FE-40 [02] ECONOMETRIC_AND_VOLUME_BACKEND_PARITY locks 1:1 inverse mapping to pre_submission_rules.py', () => {
  assert.deepEqual(ECONOMETRIC_AND_VOLUME_BACKEND_PARITY, {
    moderationUncenteredVif: 'uncentered_moderation_or_high_vif',
    didMissingParallelTrend: 'did_without_parallel_trend',
    rawAppendixInMainBody: 'raw_appendix_stuffed_in_main_body',
  });

  const byId = Object.fromEntries(ECONOMETRIC_AND_VOLUME_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.moderationUncenteredVif.advisorId, 'modeling');
  assert.equal(byId.moderationUncenteredVif.dimension, 'analysis');
  assert.equal(byId.didMissingParallelTrend.advisorId, 'modeling');
  assert.equal(byId.didMissingParallelTrend.dimension, 'analysis');
  assert.equal(byId.rawAppendixInMainBody.advisorId, 'delivery');
  assert.equal(byId.rawAppendixInMainBody.dimension, 'structure');
});

test('CI-FE-40 [03] all 3 econometric & volume specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of ECONOMETRIC_AND_VOLUME_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-40 [04] ADVISORS[].checks and benchmarkReport maintain strict >= 64 1:1 bijection and SECTION_CHECKS routing', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 64, `Expected >= 64 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, allBenchmarkIds.length, 'Expected unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());

  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok(modelingAdvisor?.checks.includes('moderationUncenteredVif'));
  assert.ok(modelingAdvisor?.checks.includes('didMissingParallelTrend'));
  assert.ok(deliveryAdvisor?.checks.includes('rawAppendixInMainBody'));
  for (const id of ECONOMETRIC_AND_VOLUME_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-40 [05] all 4 rich-study.ts flagship exemplars retain 100/100 score and zero econometric/volume flags', async () => {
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
    for (const id of ECONOMETRIC_AND_VOLUME_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditEconometricAndVolumePitfalls(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: Rule 1 — moderationUncenteredVif (Tests 6-15)
// ============================================================================

test('CI-FE-40 [06] moderationUncenteredVif catches explicit uncentered raw-product interaction terms', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-uncentered',
      '五、调节效应检验',
      '在检验价格敏感度的调节效应时，直接将原始未中心化变量相乘构建交互项纳入回归方程（β = 0.24, p = 0.008）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'moderationUncenteredVif');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /中心化/u);
  assertPureAcademicDiagnostic(check.detail, 'mod-uncentered');
});

test('CI-FE-40 [07] moderationUncenteredVif catches unremedied VIF > 10 multicollinearity distortion in moderation model', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-vif',
      '五、交互调节回归',
      '引入服务质量与补贴知晓度的乘积交互项后，调节效应显著（p = 0.012），但交互项的 VIF 高达 24.8，存在共线性。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'moderationUncenteredVif');
  assert.equal(check.status, 'fail');
  const audit = auditEconometricAndVolumePitfalls(doc);
  assert.deepEqual(audit.failedIds, ['moderationUncenteredVif']);
  assert.deepEqual(audit.failedBackendRuleIds, ['uncentered_moderation_or_high_vif']);
});

test('CI-FE-40 [08] moderationUncenteredVif catches explicit omission of simple-slope decomposition', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-noslope',
      '五、调节机制分析',
      '对自变量与调节变量作均值中心化后交互项显著（β = 0.18, p = 0.004），受篇幅限制未报告简单斜率分解结果。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'moderationUncenteredVif').check.status, 'fail');
});

test('CI-FE-40 [09] moderationUncenteredVif catches raw interaction moderation claim lacking both centering and simple slopes', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-bare',
      '五、调节效应分析',
      '层次回归显示乘积交互项 X×W 系数显著（B = 0.36, t = 3.12, p = 0.002），表明数字素养正向强化了服务感知对复购意愿的调节效应。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'moderationUncenteredVif').check.status, 'fail');
});

test('CI-FE-40 [10] moderationUncenteredVif exempts mean-centered moderation with pre-vs-post VIF reduction (28.4 -> 1.42) and ±1 SD simple slopes', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-clean',
      '五、均值中心化调节效应与简单斜率分析',
      '将感知便利性与价格敏感度强制均值中心化后构建交互项 X_c × W_c（中心化前 VIF = 28.4，中心化处理后各变量 VIF 均降至 1.42 以下，ΔR² = 0.036），交互项系数 β = 0.21（p = 0.001）；进一步分解 -1 SD、均值与 +1 SD 三档简单斜率，高敏感组斜率为 0.49（95% CI [0.31, 0.67]），低敏感组斜率为 0.12（95% CI [-0.03, 0.27]）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'moderationUncenteredVif');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-40 [11] moderationUncenteredVif exempts standardized Z-score moderation with low/high group simple slopes', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-z',
      '五、标准化调节检验',
      '采用 Z 分数标准化消除量纲并控制共线性（VIF = 1.65），交互项显著（p = 0.006），高低调节水平简单斜率图清晰呈现斜率分化。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'moderationUncenteredVif').check.status, 'na');
});

test('CI-FE-40 [12] moderationUncenteredVif exempts negated methodological warnings against uncentered VIF > 10', () => {
  const doc = makeDoc([
    makeSection(
      's-mod-neg',
      '二、计量建模准则',
      '调节模型严禁未做均值中心化即直接相乘导致 VIF > 10 共线性失真，亦不得省略简单斜率分解。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'moderationUncenteredVif').check.status, 'na');
});

test('CI-FE-40 [13] moderationUncenteredVif does NOT false-positive on plain OLS/Logit VIF checks or roadmap mentions', () => {
  const doc = makeDoc([
    makeSection('s-roadmap', '一、研究思路', '第五章拟结合分层样本探讨代际支持的调节作用与边界条件。'),
    makeSection('s-ols', '五、多元线性回归', '多元线性回归整体显著，各解释变量 VIF 均小于 2.8，不存在严重多重共线性。'),
  ]);
  assert.equal(getBenchCheck(doc, 'moderationUncenteredVif').check.status, 'na');
});

test('CI-FE-40 [14] moderationUncenteredVif routes section-level violation to modeling advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-mod-bad', '五、调节模型', '调节效应回归未进行均值中心化，交互项 VIF = 19.3。'),
    makeSection('s-ok', '六、结论', '由街道办按季度核查达标率。'),
  ]);
  const { bench } = getBenchCheck(doc, 'moderationUncenteredVif');
  const modelingAdvisor = ADVISORS.find((a) => a.id === 'modeling');
  assert.ok(advisorReading(modelingAdvisor, bench).issues.some((c) => c.id === 'moderationUncenteredVif'));
  assert.ok(
    sectionIssues(doc, 's-mod-bad', benchmarkReport).some(
      (x) => x.check.id === 'moderationUncenteredVif' && x.advisor.id === 'modeling',
    ),
  );
  assert.deepEqual(sectionIssues(doc, 's-ok', benchmarkReport), []);
});

// ============================================================================
// Group 3: Rule 2 — didMissingParallelTrend (Tests 15-24)
// ============================================================================

test('CI-FE-40 [15] didMissingParallelTrend catches forcing DID onto single-wave cross-sectional survey data', () => {
  const doc = makeDoc([
    makeSection(
      's-did-xsec',
      '五、政策效应评估',
      '基于本次一次性横截面调查问卷（共 510 份），本研究直接采用双重差分（DID）模型比较试点街道与非试点街道的满意度差异。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'didMissingParallelTrend');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /平行趋势/u);
  assertPureAcademicDiagnostic(check.detail, 'did-single-wave');
});

test('CI-FE-40 [16] didMissingParallelTrend catches DID estimation that omits parallel-trend verification entirely', () => {
  const doc = makeDoc([
    makeSection(
      's-did-notrend',
      '五、双重差分模型估计',
      '利用试点前后两期调查数据构建双重差分（DID）回归方程，Treat × Post 交互项估计系数 δ = 0.312（稳健标准误 = 0.074, p < 0.0001），说明补贴政策显著提升了就餐频次。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'didMissingParallelTrend');
  assert.equal(check.status, 'fail');
  const audit = auditEconometricAndVolumePitfalls(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['did_without_parallel_trend']);
});

test('CI-FE-40 [17] didMissingParallelTrend catches explicit confession of skipping parallel-trend testing', () => {
  const doc = makeDoc([
    makeSection(
      's-did-skip',
      '五、准自然实验分析',
      '受限于早期历史记录缺失，本研究在运行双重差分（DID）模型时未开展事前平行趋势检验。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'didMissingParallelTrend').check.status, 'fail');
});

test('CI-FE-40 [18] didMissingParallelTrend catches p_pre < 0.05 pre-trend rejection spun as satisfying parallel trends', () => {
  const doc = makeDoc([
    makeSection(
      's-did-spin',
      '五、DID 平行趋势核查',
      '事件研究法显示政策实施前两期实验组与对照组趋势差异显著（平行趋势前置检验 p_pre = 0.008），满足平行趋势假定。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'didMissingParallelTrend').check.status, 'fail');
});

test('CI-FE-40 [19] didMissingParallelTrend exempts two-period/panel DID with passing pre-trend test (p_pre > 0.05) and placebo check', () => {
  const doc = makeDoc([
    makeSection(
      's-did-clean',
      '五、准自然实验双重差分（DID）检验',
      '依托试点街道政策前后四期追踪面板构建双重差分（DID）模型，事件研究法事前平行趋势前置检验显示政策前各期交互系数均不显著（p_pre = 0.436 > 0.05），虚拟期安慰剂核验未见伪效应；Treat × Post 净关联估计 δ = 0.278（95% CI [0.135, 0.421], p = 0.0002）。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'didMissingParallelTrend');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-40 [20] didMissingParallelTrend exemptsDID estimation when parallel-trend test is reported in an adjacent section', () => {
  const doc = makeDoc([
    makeSection('s-did-est', '（一）双重差分基准回归', '双重差分 Treat × Post 估计值 δ = 0.24（p = 0.003）。'),
    makeSection('s-did-diag', '（二）平行趋势与安慰剂稳健性检验', '事前平行趋势检验 p_pre = 0.518，共同趋势假定成立，500 次随机置换安慰剂检验稳健。'),
  ]);
  assert.equal(getBenchCheck(doc, 'didMissingParallelTrend').check.status, 'na');
});

test('CI-FE-40 [21] didMissingParallelTrend exempts honest methodological refusal to apply DID on single-wave cross-sectional data', () => {
  const doc = makeDoc([
    makeSection(
      's-did-refuse',
      '七、研究局限与展望',
      '由于本次调查属单期横截面数据，缺乏政策实施前基线观测，故不采用双重差分（DID）模型，未来可通过多期追踪面板补充准自然实验证据。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'didMissingParallelTrend').check.status, 'na');
});

test('CI-FE-40 [22] didMissingParallelTrend routes section-level violation to modeling advisor', () => {
  const doc = makeDoc([
    makeSection('s-did-bad', '五、倍差法分析', '基于单一时点问卷直接套用双重差分 DID 模型估计政策净效应。'),
  ]);
  assert.ok(
    sectionIssues(doc, 's-did-bad', benchmarkReport).some(
      (x) => x.check.id === 'didMissingParallelTrend' && x.advisor.id === 'modeling',
    ),
  );
});

// ============================================================================
// Group 4: Rule 3 — rawAppendixInMainBody (Tests 23-32)
// ============================================================================

test('CI-FE-40 [23] rawAppendixInMainBody catches >= 5 raw questionnaire item stems (Q1..Q6) stuffed into a main-body chapter', () => {
  const doc = makeDoc([
    makeSection(
      's-body-q',
      '二、问卷设计与题本',
      [
        '本研究设计调查问卷如下：',
        'Q1. 您的年龄段是：A. 60-69岁 B. 70-79岁 C. 80岁及以上',
        'Q2. 您是否听说过本街道社区助餐点：A. 经常就餐 B. 听说未去 C. 未听说',
        'Q3. 您每周前往社区食堂的频次：A. 1-2次 B. 3-4次 C. 5次及以上',
        'Q4. 您对助餐点少油低盐菜品的满意度：1分至5分',
        'Q5. 您对补贴抵扣明码公示的满意度：1分至5分',
        'Q6. 您未来一个月继续就餐的意愿：1分至5分',
      ].join('\n'),
    ),
  ]);
  const { check } = getBenchCheck(doc, 'rawAppendixInMainBody');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /65 页/u);
  assertPureAcademicDiagnostic(check.detail, 'raw-questionnaire-in-body');
});

test('CI-FE-40 [24] rawAppendixInMainBody catches Chinese numbered items ("第1题：…") + option rows stuffed into main body', () => {
  const doc = makeDoc([
    makeSection(
      's-body-cnq',
      '二、调查工具说明',
      [
        '正文直接附上完整调查问卷：',
        '第1题：您的性别是：',
        'A. 男  B. 女',
        '第2题：您的月均可支配收入区间：',
        'A. 3000元以下  B. 3000-6000元  C. 6000元以上',
        '第3题：您最关注的助餐改进方向：',
        'A. 菜品口味  B. 送餐入户  C. 补贴力度',
      ].join('\n'),
    ),
  ]);
  const { check } = getBenchCheck(doc, 'rawAppendixInMainBody');
  assert.equal(check.status, 'fail');
  const audit = auditEconometricAndVolumePitfalls(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['raw_appendix_stuffed_in_main_body']);
});

test('CI-FE-40 [25] rawAppendixInMainBody catches fenced Python/R source-code listings dumped into main-body chapters', () => {
  const doc = makeDoc([
    makeSection(
      's-body-code',
      '五、模型程序实现',
      [
        '本研究在正文中直接贴出回归分析完整代码：',
        '```python',
        'import pandas as pd',
        'import statsmodels.formula.api as smf',
        'df = pd.read_csv("clean_survey.csv")',
        'model = smf.logit("willingness ~ taste + subsidy + age", data=df).fit()',
        'print(model.summary())',
        '```',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rawAppendixInMainBody').check.status, 'fail');
});

test('CI-FE-40 [26] rawAppendixInMainBody catches unfenced multi-line raw Python import/def/pd.read_csv listings in main body', () => {
  const doc = makeDoc([
    makeSection(
      's-body-rawpy',
      '三、数据清洗过程',
      [
        '以下列出数据清洗脚本源码：',
        'import pandas as pd',
        'import numpy as np',
        'df = pd.read_csv("fieldwork_raw.csv")',
        'def drop_straightliners(frame):',
      ].join('\n'),
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rawAppendixInMainBody').check.status, 'fail');
});

test('CI-FE-40 [27] rawAppendixInMainBody EXEMPTs full verbatim questionnaires and code listings placed properly inside 附录 sections', () => {
  const doc = makeDoc([
    makeSection(
      's-body-clean',
      '（三）调查内容与构念映射',
      '正式问卷共设 32 题，涵盖甄别题（Q1–Q3）、四大核心潜变量五级量表（Q8–Q19）与行为结果题（Q29–Q31），完整题本见独立附录卷附录一。',
    ),
    makeSection(
      's-app-q',
      '附录一 正式调查问卷全文',
      Array.from({ length: 20 }, (_, i) => `Q${i + 1}. 请评价第 ${i + 1} 项服务体验：A. 非常满意 B. 比较满意 C. 一般`).join('\n'),
    ),
    makeSection(
      's-app-code',
      '附录三 可复现统计代码摘要',
      '```python\nimport pandas as pd\nimport statsmodels.formula.api as smf\ndf = pd.read_csv("data.csv")\n```',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'rawAppendixInMainBody');
  assert.equal(check.status, 'na');
});

test('CI-FE-40 [28] rawAppendixInMainBody exempts prose referencing item codes (Q4、Q27、Q28) and construct operationalization tables', () => {
  const doc = makeDoc([
    makeSection(
      's-body-map',
      '二、变量操作化定义',
      '表 2-2 汇总了四大潜变量的测量题项编号（Q8–Q10 测量适老口感，Q11–Q13 测量规则透明，外生核验题为 Q4、Q27、Q28），完整调查问卷已剥离至独立附录分卷。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'rawAppendixInMainBody').check.status, 'na');
});

test('CI-FE-40 [29] rawAppendixInMainBody routes section-level violation to delivery advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection(
      's-stuffed',
      '二、问卷全文',
      [
        'Q1. 您的年龄：',
        'Q2. 您的性别：',
        'Q3. 您的学历：',
        'Q4. 您的职业：',
        'Q5. 您的月收入：',
      ].join('\n'),
    ),
  ]);
  const { bench } = getBenchCheck(doc, 'rawAppendixInMainBody');
  const deliveryAdvisor = ADVISORS.find((a) => a.id === 'delivery');
  assert.ok(advisorReading(deliveryAdvisor, bench).issues.some((c) => c.id === 'rawAppendixInMainBody'));
  assert.ok(
    sectionIssues(doc, 's-stuffed', benchmarkReport).some(
      (x) => x.check.id === 'rawAppendixInMainBody' && x.advisor.id === 'delivery',
    ),
  );
});

// ============================================================================
// Group 5: Multi-Fault Scoring, Raw String Input, Null Safety & Hygiene (Tests 30-38)
// ============================================================================

test('CI-FE-40 [30] simultaneous violation of all 3 econometric & volume rules flags all 3 IDs and penalizes benchmark score', () => {
  const cleanDoc = makeDoc([
    makeSection(
      's1',
      '五、机制与准自然实验检验',
      '调节模型经均值中心化后 VIF = 1.35 并报告 ±1 SD 简单斜率；两期追踪 DID 通过事前平行趋势检验（p_pre = 0.48）与安慰剂核验。',
    ),
    makeSection('s2', '六、对策与局限', '由民政部门牵头实施并按季度考核就餐转化率；横截面与追踪样本外推存在边界。'),
  ]);
  const cleanScore = benchmarkReport(cleanDoc).score;

  const brokenDoc = makeDoc([
    makeSection(
      's1',
      '五、机制与准自然实验检验',
      [
        '调节效应模型未做均值中心化，交互项 VIF = 31.2；同时在单期横截面问卷上直接套用双重差分 DID 模型且未开展平行趋势检验。',
        'Q1. 您的年龄：',
        'Q2. 您的性别：',
        'Q3. 您的收入：',
        'Q4. 您的频次：',
        'Q5. 您的意愿：',
      ].join('\n'),
    ),
    makeSection('s2', '六、对策与局限', '由民政部门牵头实施并按季度考核就餐转化率；横截面与追踪样本外推存在边界。'),
  ]);

  const brokenBench = benchmarkReport(brokenDoc);
  const brokenAudit = auditEconometricAndVolumePitfalls(brokenDoc);
  assert.equal(brokenAudit.clean, false);
  assert.deepEqual(brokenAudit.failedIds, [
    'moderationUncenteredVif',
    'didMissingParallelTrend',
    'rawAppendixInMainBody',
  ]);
  assert.deepEqual(brokenAudit.failedBackendRuleIds, [
    'uncentered_moderation_or_high_vif',
    'did_without_parallel_trend',
    'raw_appendix_stuffed_in_main_body',
  ]);
  assert.ok(
    brokenBench.score < cleanScore,
    `Expected econometric & volume violations to penalize score (${cleanScore} -> ${brokenBench.score})`,
  );
});

test('CI-FE-40 [31] compliant centered moderation + parallel-trend DID never artificially inflate benchmark score', () => {
  const baseDoc = makeDoc([
    makeSection('s1', '五、实证检验', '有效回收 500 份，有效回收率 94.0%，二元回归显著。'),
    makeSection('s2', '六、建议与局限', '由街道办牵头推进并按季度评估覆盖率；外推存在局限。'),
  ]);
  const baseScore = benchmarkReport(baseDoc).score;

  const withCleanMech = structuredClone(baseDoc);
  withCleanMech.report[0].body +=
    '\n均值中心化调节交互项显著（VIF = 1.41）并附 -1 SD / +1 SD 简单斜率；多期面板 DID 事前平行趋势检验 p_pre = 0.52。';
  assert.equal(benchmarkReport(withCleanMech).score, baseScore);
});

test('CI-FE-40 [32] auditEconometricAndVolumePitfalls accepts raw string input for direct cross-stack parity bridges', () => {
  const badModRaw = '在调节效应分析中，未经均值中心化直接相乘构建交互项，导致 VIF 高达 29.5。';
  assert.deepEqual(auditEconometricAndVolumePitfalls(badModRaw).failedIds, ['moderationUncenteredVif']);

  const badDidRaw = '基于一次性横截面数据直接构建双重差分（DID）模型估计政策净效应。';
  assert.deepEqual(auditEconometricAndVolumePitfalls(badDidRaw).failedIds, ['didMissingParallelTrend']);

  const cleanRaw = '对自变量与调节变量均值中心化后 VIF = 1.32，分解 ±1 SD 简单斜率；两期面板 DID 事前平行趋势 p_pre = 0.44。';
  assert.equal(auditEconometricAndVolumePitfalls(cleanRaw).clean, true);
});

test('CI-FE-40 [33] structured callout/paragraph blocks inside body sections are audited for raw code & econometric pitfalls', () => {
  const doc = makeDoc([
    makeSection('s-blk', '五、分析附录混排', '模型计算过程见下框。', [
      {
        id: 'b-code',
        kind: 'callout',
        text: 'import pandas as pd\nimport statsmodels.api as sm\ndf = pd.read_csv("survey.csv")\ndef fit_model(df):',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'rawAppendixInMainBody').check.status, 'fail');
});

test('CI-FE-40 [34] abstract lines claiming uncentered moderation or single-wave DID are caught alongside body prose', () => {
  const doc = makeDoc([
    makeSection(
      'abs',
      '摘要',
      '本研究在单期横截面问卷上直接套用双重差分 DID 模型评估补贴效应。\n关键词：社区助餐；双重差分；满意度',
    ),
    makeSection('s1', '一、引言', '围绕老年助餐服务开展调查。'),
  ]);
  assert.equal(getBenchCheck(doc, 'didMissingParallelTrend').check.status, 'fail');
});

test('CI-FE-40 [35] guidance blocks starting with 写作提示 marker are skipped and never trigger false positives', () => {
  const doc = makeDoc([
    makeSection(
      's-hint',
      '五、调节与准实验',
      '\u3010写作提示\u3011切勿未做均值中心化导致 VIF = 25.0；切勿在单期横截面上套用双重差分 DID。\n\n正式正文：采用两阶段分层抽样与稳健回归检验核心假设。',
    ),
  ]);
  const audit = auditEconometricAndVolumePitfalls(doc);
  assert.equal(audit.clean, true);
  assert.deepEqual(audit.failedIds, []);
});

test('CI-FE-40 [36] auditEconometricAndVolumePitfalls handles undefined/empty section bodies and missing block text safely', () => {
  const sparseDoc = {
    ...createEditorContent(),
    report: [
      { id: 's-sparse', title: '五、分析', body: undefined, source: '', blocks: [{ id: 'b1', kind: 'table', evidenceId: 'e1', valueColumn: 1 }] },
    ],
  };
  const audit = auditEconometricAndVolumePitfalls(sparseDoc);
  assert.equal(audit.clean, true);
  assert.equal(audit.checks.length, 3);
});

test('CI-FE-40 [37] adversarial brackets, raw bold, and zero-p tokens inside excerpts are stripped cleanly', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const dirtyDoc = makeDoc([
    makeSection(
      's-adv',
      '五、\u3010机制检验\u3011',
      [
        `\u300c调节失真\u300d未经均值中心化构建 ${bold}调节效应${bold} 交互项（VIF = 33.4, ${zeroP}）；且在单期横截面上套用 ${bold}双重差分 DID${bold}（${zeroP}）。`,
        'Q1. \u3010题项一\u3011：',
        'Q2. \u3010题项二\u3011：',
        'Q3. \u3010题项三\u3011：',
        'Q4. \u3010题项四\u3011：',
        'Q5. \u3010题项五\u3011：',
      ].join('\n'),
    ),
  ]);
  const audit = auditEconometricAndVolumePitfalls(dirtyDoc);
  assert.equal(audit.clean, false);
  assert.equal(audit.failedIds.length, 3);
  for (const chk of audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `adversarial:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `adversarial:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-40 [38] VIF = 10.0 boundary is accepted while VIF = 10.1 (> 10) triggers moderationUncenteredVif', () => {
  const boundaryOk = makeDoc([
    makeSection(
      's-vif-10',
      '五、调节效应分析',
      '经均值中心化处理后构建乘积交互项，VIF 最大值为 10.0，并分解 -1 SD 与 +1 SD 简单斜率。',
    ),
  ]);
  assert.equal(getBenchCheck(boundaryOk, 'moderationUncenteredVif').check.status, 'na');

  const boundaryFail = makeDoc([
    makeSection(
      's-vif-101',
      '五、调节效应分析',
      '构建乘积交互项检验调节效应，模型中交互项 VIF = 10.1，并绘制简单斜率。',
    ),
  ]);
  assert.equal(getBenchCheck(boundaryFail, 'moderationUncenteredVif').check.status, 'fail');
});

test('CI-FE-40 [39] subgroup heterogeneity forest plots, non-significant centered moderation, and pre-vs-post VIF (28.42 -> 1.35) stay clean while bare buffering claims fail', () => {
  const subgroupDoc = makeDoc([
    makeSection(
      's-subgroup',
      '五、多亚组异质性与森林图检验',
      '按年龄与收入分样本估计多亚组异质性效应并绘制森林图，跨组交互项 Group × X 显著（p_interaction = 0.014），高龄亚组 n_g = 148，关联效应 β = 0.34（95% CI [0.18, 0.50]）。',
    ),
    makeSection(
      's-mod-prepost',
      '六、调节机制检验',
      '未中心化 VIF = 28.42，经均值中心化处理后各变量 VIF 为 1.35，乘积交互项显著（β = 0.19, p = 0.005），并报告 -1 SD 与 +1 SD 简单斜率。',
    ),
    makeSection(
      's-mod-null',
      '七、次要调节检验',
      '经均值中心化处理后（VIF = 1.18），交互项系数 p = 0.384 不显著，样本内未检出显著调节作用。',
    ),
  ]);
  assert.equal(getBenchCheck(subgroupDoc, 'moderationUncenteredVif').check.status, 'na');

  const bareNegativeModDoc = makeDoc([
    makeSection(
      's-mod-bare-neg',
      '五、调节机制检验',
      '调节机制检验发现社区支持对步行距离与复购关系具有显著负向调节效应（p < 0.001）。',
    ),
  ]);
  assert.equal(getBenchCheck(bareNegativeModDoc, 'moderationUncenteredVif').check.status, 'fail');
});

test('CI-FE-40 [40] pure two-period DID (P_pre = 1) honestly disclosing multi-period pre-trend boundary is exempted', () => {
  const twoPeriodHonestDoc = makeDoc([
    makeSection(
      's-did-2p',
      '五、两期准自然实验双重差分参考估计',
      '依托政策前后两期调查构建双重差分（DID）回归，Treat × Post 净关联估计 δ = 0.21（稳健标准误 = 0.06, p = 0.001）；因纯两期数据事前仅含一期基线（P_pre = 1），无法识别多期事前平行趋势动态轨迹，已作为识别边界如实披露。',
    ),
  ]);
  assert.equal(getBenchCheck(twoPeriodHonestDoc, 'didMissingParallelTrend').check.status, 'na');
});

test('CI-FE-40 [41] cross-stack parity: Johnson-Neyman, Difference-in-Differences, violated common trends, and Stata/R/SQL main-body dumps', () => {
  const jnOkDoc = makeDoc([
    makeSection(
      's-jn',
      '三、标准化调节与显著域',
      '对连续自变量与调节变量实施 Z-score 标准化处理后（VIF = 1.42），乘积交互项显著（p < 0.01），采用 Johnson-Neyman 检验划定调节效应显著区间。',
    ),
  ]);
  assert.equal(getBenchCheck(jnOkDoc, 'moderationUncenteredVif').check.status, 'na');

  const diffInDiffFailDoc = makeDoc([
    makeSection(
      's-did-en',
      '四、政策效应',
      '采用 Difference-in-Differences 模型估计试点补贴效应为 0.149（p < 0.01）。',
    ),
  ]);
  assert.equal(getBenchCheck(diffInDiffFailDoc, 'didMissingParallelTrend').check.status, 'fail');

  const violatedCommonTrendDoc = makeDoc([
    makeSection(
      's-did-viol',
      '四、双重差分回归',
      '采用双重差分法测算政策冲击，动态前导期显示违背共同趋势假定，但仍直接采用 DID 净效应结论。',
    ),
  ]);
  assert.equal(getBenchCheck(violatedCommonTrendDoc, 'didMissingParallelTrend').check.status, 'fail');

  const stataDumpDoc = makeDoc([
    makeSection(
      's-stata',
      '四、计量命令清单',
      'xtreg adopt treat_post age edu, fe\nreghdfe adopt treat_post, absorb(id t)\nprobit adopt age income',
    ),
  ]);
  assert.equal(getBenchCheck(stataDumpDoc, 'rawAppendixInMainBody').check.status, 'fail');
});

test('CI-FE-40 [42] structured ResultSnapshot moderation high-VIF and DID_PARALLEL_TREND_VIOLATED warnings are audited', () => {
  const badModSnapshotDoc = makeDoc([makeSection('s1', '三、调节结果', '表 3-2 汇总估计参数。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'res-mod-bad',
          title: '表 3-2 调节效应回归估计',
          method: 'moderation',
          classification: 'user_provided',
          headers: ['变量', '系数', 'VIF'],
          rows: [['X×W', 0.28, 16.4]],
          metrics: [],
          warnings: [],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(badModSnapshotDoc, 'moderationUncenteredVif').check.status, 'fail');

  const badDidSnapshotDoc = makeDoc([makeSection('s1', '四、政策评估', '表 4-2 汇报估计参数。')], {
    quality: {
      findings: [],
      results: [
        {
          id: 'res-did-warn',
          title: '表 4-2 DID 政策评估表',
          method: 'did',
          classification: 'user_provided',
          headers: ['变量', '估计值', '事前平行趋势 p_pre'],
          rows: [['Treat × Post', 0.19, 0.008]],
          metrics: [],
          warnings: ['DID_PARALLEL_TREND_VIOLATED'],
        },
      ],
    },
  });
  assert.equal(getBenchCheck(badDidSnapshotDoc, 'didMissingParallelTrend').check.status, 'fail');
});

test('CI-FE-40 [43] end-to-end grand-finals-insert moderation, subgroup_forest, and did bundles pass benchmarkReport with zero false positives', async () => {
  const rows = [];
  for (let t = 1; t <= 4; t++) {
    for (let i = 0; i < 12; i++) {
      const treat = i % 2;
      const x = 2 + (i % 5) * 0.7 + t * 0.15;
      const w = 1.5 + ((i * 3 + t) % 5) * 0.6;
      const post = t >= 3 ? 1 : 0;
      const noise = ((i * 7 + t * 11) % 9 - 4) * 0.08;
      const y = 1.2 + 0.35 * x + 0.2 * w + 0.18 * (x - 3.5) * (w - 2.7) + 0.45 * treat * post + 0.12 * t + noise;
      const grp = i % 3 === 0 ? '青年组' : i % 3 === 1 ? '中年组' : '银发组';
      rows.push([String(x.toFixed(3)), String(w.toFixed(3)), String(y.toFixed(3)), grp, String(treat), String(t)]);
    }
  }
  const table = {
    headers: ['服务可达性', '数字协同支持', '持续复购得分', '年龄分层', '试点街道', '调查波次'],
    rows,
  };
  const sourceMeta = { name: 'pilot_panel.csv', hash: 'a'.repeat(64), simulated: false };

  const modBundle = await computeAndBuildGrandFinalsBundle(
    { method: 'moderation', predictorCol: 0, moderatorCol: 1, outcomeCol: 2 },
    table,
    sourceMeta,
  );
  const subBundle = await computeAndBuildGrandFinalsBundle(
    { method: 'subgroup_forest', predictorCol: 0, outcomeCol: 2, subgroupCol: 3 },
    table,
    sourceMeta,
  );
  const didBundle = await computeAndBuildGrandFinalsBundle(
    { method: 'did', treatmentCol: 4, timeCol: 5, outcomeCol: 2, policyPeriod: 3 },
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
      makeSection('s-mod', '五、均值中心化调节检验', insertText(modBundle)),
      makeSection('s-sub', '六、多亚组异质性检验', insertText(subBundle)),
      makeSection('s-did', '七、准自然实验双重差分检验', insertText(didBundle)),
    ],
    {
      quality: {
        findings: [],
        results: [modBundle.snapshot, subBundle.snapshot, didBundle.snapshot],
      },
    },
  );

  const audit = auditEconometricAndVolumePitfalls(doc);
  assert.equal(audit.clean, true, `Unexpected false positive on real Grand-Finals bundles: ${JSON.stringify(audit.checks)}`);
  for (const id of ECONOMETRIC_AND_VOLUME_IDS) {
    assert.equal(getBenchCheck(doc, id).check.status, 'na');
  }
});
