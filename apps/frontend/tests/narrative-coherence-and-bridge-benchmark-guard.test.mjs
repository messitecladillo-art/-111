import assert from 'node:assert/strict';
import test from 'node:test';

import { ADVISORS, SECTION_CHECKS, advisorReading, sectionIssues } from '../lib/agent/advisors.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { emptyReference } from '../lib/references.ts';
import {
  NARRATIVE_COHERENCE_BACKEND_PARITY,
  NARRATIVE_COHERENCE_IDS,
  NARRATIVE_COHERENCE_SPECS,
  auditNarrativeCoherence,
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
// Group 1: Registry, Cross-Stack Parity & 61/61 Advisor Bijection (Tests 1-5)
// ============================================================================

test('CI-FE-36 [01] NARRATIVE_COHERENCE_IDS freezes exact 3 Mother-Insight coherence check IDs in canonical order', () => {
  assert.deepEqual(NARRATIVE_COHERENCE_IDS, [
    'orphanNlpOrWordcloud',
    'roboticChapterBridge',
    'segmentActionDisconnect',
  ]);
  assert.equal(NARRATIVE_COHERENCE_SPECS.length, 3);
});

test('CI-FE-36 [02] NARRATIVE_COHERENCE_BACKEND_PARITY locks 1:1 inverse mapping to pre_submission_rules.py', () => {
  assert.deepEqual(NARRATIVE_COHERENCE_BACKEND_PARITY, {
    orphanNlpOrWordcloud: 'orphan_nlp_or_wordcloud_section',
    roboticChapterBridge: 'robotic_chapter_announcer_bridge',
    segmentActionDisconnect: 'recommendation_segment_disconnect',
  });

  const byId = Object.fromEntries(NARRATIVE_COHERENCE_SPECS.map((s) => [s.id, s]));
  assert.equal(byId.orphanNlpOrWordcloud.advisorId, 'evidence');
  assert.equal(byId.orphanNlpOrWordcloud.dimension, 'data');
  assert.equal(byId.roboticChapterBridge.advisorId, 'writing');
  assert.equal(byId.roboticChapterBridge.dimension, 'structure');
  assert.equal(byId.segmentActionDisconnect.advisorId, 'writing');
  assert.equal(byId.segmentActionDisconnect.dimension, 'actions');
});

test('CI-FE-36 [03] all 3 narrative coherence specs uphold pure academic Chinese labels and advice hygiene', () => {
  for (const spec of NARRATIVE_COHERENCE_SPECS) {
    assertPureAcademicDiagnostic(spec.label, `${spec.id}.label`);
    assertPureAcademicDiagnostic(spec.advice, `${spec.id}.advice`);
  }
});

test('CI-FE-36 [04] ADVISORS[].checks and benchmarkReport maintain strict >= 61 1:1 bijection and SECTION_CHECKS routing', () => {
  const allBenchmarkIds = [
    ...new Set(
      [
        createEditorContent(),
        { ...createEditorContent(), references: [emptyReference('J')] },
      ].flatMap((doc) => benchmarkReport(doc).checks.map((c) => c.id)),
    ),
  ];
  const advisorOwnedIds = ADVISORS.flatMap((a) => a.checks);
  assert.ok(allBenchmarkIds.length >= 61, `Expected >= 61 benchmark checks, got ${allBenchmarkIds.length}`);
  assert.equal(new Set(advisorOwnedIds).size, advisorOwnedIds.length, 'Expected unique advisor-owned check IDs');
  assert.deepEqual([...advisorOwnedIds].sort(), [...allBenchmarkIds].sort());

  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(evidenceAdvisor?.checks.includes('orphanNlpOrWordcloud'));
  assert.ok(writingAdvisor?.checks.includes('roboticChapterBridge'));
  assert.ok(writingAdvisor?.checks.includes('segmentActionDisconnect'));
  for (const id of NARRATIVE_COHERENCE_IDS) {
    assert.ok(SECTION_CHECKS.includes(id), `Expected SECTION_CHECKS to include ${id}`);
  }
});

test('CI-FE-36 [05] all 4 rich-study.ts Grand-Finals exemplars retain 100/100 score and zero narrative coherence flags', async () => {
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
    for (const id of NARRATIVE_COHERENCE_IDS) {
      const chk = bench.checks.find((c) => c.id === id);
      assert.ok(chk, `Missing ${id} on exemplar`);
      assert.equal(chk.status, 'na', `Unexpected false positive for ${id} on "${topic}": ${chk.detail}`);
    }
    const audit = auditNarrativeCoherence(pack.report);
    assert.equal(audit.clean, true);
    assert.deepEqual(audit.failedIds, []);
    assert.deepEqual(audit.failedBackendRuleIds, []);
  }
});

// ============================================================================
// Group 2: Rule 1 — orphanNlpOrWordcloud (Tests 6-14)
// ============================================================================

test('CI-FE-36 [06] orphanNlpOrWordcloud catches standalone crawler + jieba wordcloud section with zero construct linkage', () => {
  const doc = makeDoc([
    makeSection(
      's-nlp-orphan',
      '三、网络舆情爬虫与词云展示',
      '课题组运用 Python 网络爬虫抓取小红书与大众点评共 5,200 条评论，通过 jieba 分词绘制高频词云图，高频词包括排队、实惠、热乎、干净。',
    ),
    makeSection('s-desc', '四、样本特征分析', '正式回收有效问卷 460 份，女性占 53.2%。'),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /构念/u);
  assertPureAcademicDiagnostic(check.detail, 'orphan-nlp-wordcloud');
});

test('CI-FE-36 [07] orphanNlpOrWordcloud catches SnowNLP sentiment + LDA topic section unlinked to questionnaire or models', () => {
  const doc = makeDoc([
    makeSection(
      's-snownlp',
      '二、社交媒体评论文本挖掘',
      '对爬取帖文计算 SnowNLP 情感倾向得分并运行 LDA 主题分析，发现积极评论占比 64.1%，负面评论集中于等候时间较长。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'fail');
  const audit = auditNarrativeCoherence(doc);
  assert.deepEqual(audit.failedIds, ['orphanNlpOrWordcloud']);
  assert.deepEqual(audit.failedBackendRuleIds, ['orphan_nlp_or_wordcloud_section']);
});

test('CI-FE-36 [08] orphanNlpOrWordcloud exempts exploratory NLP section that maps themes to questionnaire constructs & Q items', () => {
  const doc = makeDoc([
    makeSection(
      's-nlp-linked',
      '二、前哨网络舆情挖掘与构念映射',
      '基于爬取的 4,600 条助餐评价开展 LDA 主题与词云提取，凝练出菜品适老度、计价透明度与送餐准时性三大高频痛点，直接映射转化为正式问卷的三个核心潜变量构念（对应量表题 Q9–Q20），同时在局限部分交代线上活跃人群覆盖偏倚。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-36 [09] orphanNlpOrWordcloud exempts NLP section when downstream empirical chapter explicitly bridges back to it', () => {
  const doc = makeDoc([
    makeSection(
      's-nlp-pre',
      '二、网络评论高频词云预探',
      '利用分词词频与情感极性分析梳理线上消费者围绕夜间演艺票价与动线拥挤的自发讨论焦点。',
    ),
    makeSection(
      's-model-bridge',
      '五、回归模型检验',
      '呼应前文词云识别出的票价与动线痛点，本节将感知价格公平与动线顺畅度两个测量维度纳入多元回归实证检验研究假设 H1–H2。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'na');
});

test('CI-FE-36 [10] orphanNlpOrWordcloud ignores literature review / reference sections and negated prohibitions', () => {
  const doc = makeDoc([
    makeSection(
      's-lit',
      '（二）文献综述',
      '既有文献围绕社区养老助餐词云图谱与情感分析展开初步讨论，指出供给匹配仍是研究薄弱点。',
    ),
    makeSection(
      's-rule',
      '二、研究设计原则',
      '本研究严禁堆砌脱离问卷构念的孤立爬虫与词云章节，所有前哨访谈编码均逐一对应量表题项。',
    ),
    makeSection('s-ref', '参考文献', '[1] 陈某. 基于网络爬虫与词云的旅游评论研究[J]. 旅游学刊, 2024, 39(4): 12-22.'),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'na');
});

test('CI-FE-36 [11] orphanNlpOrWordcloud routes section-level violation to evidence advisor via advisorReading & sectionIssues', () => {
  const doc = makeDoc([
    makeSection('s-orphan', '三、舆情词云展示', '爬取微博评论生成高频词云图，展示前二十个热词与 SnowNLP 情感得分。'),
    makeSection('s-clean', '四、抽样实施', '按街道人口比例开展两阶段分层抽样。'),
  ]);
  const { bench } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  const evidenceAdvisor = ADVISORS.find((a) => a.id === 'evidence');
  assert.ok(advisorReading(evidenceAdvisor, bench).issues.some((c) => c.id === 'orphanNlpOrWordcloud'));
  assert.ok(
    sectionIssues(doc, 's-orphan', benchmarkReport).some(
      (x) => x.check.id === 'orphanNlpOrWordcloud' && x.advisor.id === 'evidence',
    ),
  );
  assert.deepEqual(sectionIssues(doc, 's-clean', benchmarkReport), []);
});

test('CI-FE-36 [12] orphanNlpOrWordcloud inspects structured callout/table block text inside NLP chapters', () => {
  const doc = makeDoc([
    makeSection('s-blk-nlp', '三、线上声量观察', '如下方模块所示。', [
      {
        id: 'b-nlp',
        kind: 'callout',
        text: '基于网络爬虫抓取评论并绘制词云图，统计正面与负面情感倾向比例。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
  ]);
  assert.equal(getBenchCheck(doc, 'orphanNlpOrWordcloud').check.status, 'fail');
});

test('CI-FE-36 [13] orphanNlpOrWordcloud ignores appendix sections holding technical cleaning notes', () => {
  const doc = makeDoc([
    makeSection('s-body', '一、研究背景', '围绕社区养老助餐可持续运营开展实证调查。'),
    makeSection('s-app', '附录二 预调研词云分词停用词说明', '记录预探阶段分词词频停用词表。'),
  ]);
  assert.equal(getBenchCheck(doc, 'orphanNlpOrWordcloud').check.status, 'na');
});

test('CI-FE-36 [14] orphanNlpOrWordcloud stays na when report does not use web scraping or word clouds at all', () => {
  const doc = makeDoc([
    makeSection('s-only-quant', '四、实证检验', '采用分层随机抽样与二元 Logistic 回归检验服务可及性与复购意愿关联。'),
  ]);
  const { check } = getBenchCheck(doc, 'orphanNlpOrWordcloud');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '正文未涉及。');
});

// ============================================================================
// Group 3: Rule 2 — roboticChapterBridge (Tests 15-23)
// ============================================================================

test('CI-FE-36 [15] roboticChapterBridge catches >= 2 cross-chapter mechanical announcer transitions ("本章主要分析了…下一章将…")', () => {
  const doc = makeDoc([
    makeSection(
      'c4',
      '四、样本描述统计',
      '受访者中 60–70 岁占 58.4%。本章主要分析了受访样本的人口学特征与整体满意度分布，下一章将对影响满意度的关键因素进行回归分析。',
    ),
    makeSection(
      'c5',
      '五、影响因素回归分析',
      '回归结果显示菜品适口性显著正向关联（β = 0.34, p < 0.001）。本章重点探讨了各维度对满意度的线性影响，下一章将围绕不同受访人群开展聚类分析。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'roboticChapterBridge');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /统计解释边界/u);
  assertPureAcademicDiagnostic(check.detail, 'robotic-bridge-fail');
});

test('CI-FE-36 [16] roboticChapterBridge catches repeated "本章小结：本章主要介绍了…" and "承接上一章，本章将主要介绍…" formulas', () => {
  const doc = makeDoc([
    makeSection(
      'c2',
      '二、调查方案设计',
      '抽样覆盖六个城区街道。本章小结：本章主要介绍了本次调查的问卷设计与抽样实施方案。',
    ),
    makeSection(
      'c3',
      '三、数据清洗与信效度检验',
      '承接上一章的分析，本章将主要介绍正式回收数据的四阶清洗流程与信效度检验结果。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'roboticChapterBridge');
  assert.equal(check.status, 'fail');
  const audit = auditNarrativeCoherence(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['robotic_chapter_announcer_bridge']);
});

test('CI-FE-36 [17] roboticChapterBridge allows a single isolated transitional sentence (< 2 threshold) without failing', () => {
  const doc = makeDoc([
    makeSection(
      'c4-one',
      '四、描述统计',
      '样本均值显示口味评分偏低。本章梳理了整体均值特征，下一章将进一步开展多变量回归检验。',
    ),
    makeSection(
      'c5-suspense',
      '五、回归分析',
      '全样本回归虽然识别出平均边际关联，但总体均值可能掩盖不同失能程度长者的潜在异质偏好，下文遂引入 K-means 聚类拆解客群分化。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'roboticChapterBridge');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-36 [18] roboticChapterBridge exempts statistical-limitation suspense bridges across all chapters', () => {
  const doc = makeDoc([
    makeSection(
      'c4-good',
      '四、差异与相关分析',
      '双变量秩相关揭示了补贴知晓度与就餐频次的正向共变（ρ = 0.42, p < 0.0001），但双变量检验尚未剥离年龄与收入的混杂干扰，需引入控制协变量的回归模型加以净效应识别。',
    ),
    makeSection(
      'c5-good',
      '五、多元回归与 Logit 建模',
      '线性与二元回归锁定了全样本层面的显著关联因子，然而同质斜率假定无法回答哪些细分老年群体对价格补贴最为敏感，亟待通过无监督聚类刻画人群异质画像。',
    ),
    makeSection(
      'c6-good',
      '六、聚类与优先级诊断',
      '六维聚类划分出三类差异显著的目标客群，结合隐性 IPA 与 5×5 KANO 矩阵锁定刚性短板，为第七章分群靶向治理提供直接证据锚点。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'roboticChapterBridge');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '正文未涉及。');
});

test('CI-FE-36 [19] roboticChapterBridge exempts negated style-guide warnings mentioning announcer formulas', () => {
  const doc = makeDoc([
    makeSection(
      's-guide-1',
      '一、写作规范说明',
      '统稿阶段严禁使用“本章主要分析了……下一章将分析……”等机械报幕套话，统一改写为统计局限悬念过渡。',
    ),
    makeSection(
      's-guide-2',
      '二、审稿复核记录',
      '复核确认全文避免出现“本章主要分析了”与“下一章将对”报幕式句式。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'roboticChapterBridge').check.status, 'na');
});

test('CI-FE-36 [20] roboticChapterBridge routes report-level violation to writing advisor via advisorReading', () => {
  const doc = makeDoc([
    makeSection('s1', '三、数据处理', '本章主要阐述了数据清洗与信效度结果，下一章将对样本基本特征进行描述分析。'),
    makeSection('s2', '四、样本特征', '本章主要分析了样本人口学分布，下一章将围绕核心影响因素进行回归检验。'),
  ]);
  const { bench } = getBenchCheck(doc, 'roboticChapterBridge');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(advisorReading(writingAdvisor, bench).issues.some((c) => c.id === 'roboticChapterBridge'));
});

// ============================================================================
// Group 4: Rule 3 — segmentActionDisconnect (Tests 21-30)
// ============================================================================

test('CI-FE-36 [21] segmentActionDisconnect catches K-means persona segmentation ignored by generic one-size-fits-all recommendations', () => {
  const doc = makeDoc([
    makeSection(
      's-cluster',
      '六、K-means 聚类与人群画像',
      '基于六维感知指标开展 K-means 聚类分析，将受访者划分为“高频刚需型”（39.2%）、“价格敏感型”（35.4%）与“观望体验型”（25.4%）三类客群。',
    ),
    makeSection(
      's-action',
      '七、对策建议',
      '第一，政府部门应加大财政资金支持力度并完善考核指标；第二，餐饮企业应提升菜品卫生质量；第三，社区应加强日常宣传推广。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'segmentActionDisconnect');
  assert.equal(check.status, 'fail');
  assert.equal(check.score, 0);
  assert.match(check.detail, /两张皮/u);
  assertPureAcademicDiagnostic(check.detail, 'segment-action-disconnect');
});

test('CI-FE-36 [22] segmentActionDisconnect catches numbered cluster classes ("第 1 类（…）") omitted from action chapter', () => {
  const doc = makeDoc([
    makeSection(
      's-lpa',
      '六、潜在剖面分群分析',
      '潜在剖面模型识别出 3 个异质亚群：第 1 类（多维高评组）、第 2 类（规则透明低评组）与第 3 类（配送时效焦虑组）。',
    ),
    makeSection(
      's-plan',
      '七、运营优化方案',
      '建议由街道办事处牵头统一升级社区食堂硬件设施，按季度统计整体就餐人次与总体满意度。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'segmentActionDisconnect');
  assert.equal(check.status, 'fail');
  const audit = auditNarrativeCoherence(doc);
  assert.deepEqual(audit.failedBackendRuleIds, ['recommendation_segment_disconnect']);
});

test('CI-FE-36 [23] segmentActionDisconnect exempts recommendations that explicitly name clustered persona labels', () => {
  const doc = makeDoc([
    makeSection(
      's-cluster-ok',
      '六、聚类与客群细分',
      'K-means 聚类分析识别出“高频刚需型”、“价格敏感型”与“被动观望型”三类人群。',
    ),
    makeSection(
      's-action-ok',
      '七、对策建议',
      '第一，面向价格敏感型长者，由民政部门与助餐点联合推出阶梯补贴套餐并按月核验复购率；第二，针对被动观望型群体发放首餐体验券，提升首次试餐转化率。',
    ),
  ]);
  const { check } = getBenchCheck(doc, 'segmentActionDisconnect');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '相关表述未见此问题。');
});

test('CI-FE-36 [24] segmentActionDisconnect exempts recommendations referencing numbered cluster classes ("第 2 类（规则透明低评组）")', () => {
  const doc = makeDoc([
    makeSection(
      's-cluster-num',
      '六、人群细分画像',
      '六特征聚类划分为第 1 类（多维高评组）与第 2 类（规则透明低评组），外生复购率差异显著。',
    ),
    makeSection(
      's-action-num',
      '七、分层治理对策',
      '锚定第 2 类（规则透明低评组）在计价公示上的突出痛点，由社区网格员驻点张贴补贴抵扣明码价签，以月度投诉率低于 1.5% 验收。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'segmentActionDisconnect').check.status, 'na');
});

test('CI-FE-36 [25] segmentActionDisconnect exempts recommendations articulating explicit 分群施策 / 差异化靶向 strategies', () => {
  const doc = makeDoc([
    makeSection(
      's-cluster-gen',
      '六、客群聚类分析',
      '层次聚类将受访消费者分为三类异质客群，各群在渠道偏好与支付意愿上显著分化。',
    ),
    makeSection(
      's-action-gen',
      '七、营销改进措施',
      '依托前文三类异质客群画像实施分群施策与差异化定价供给，由品牌运营部按季度追踪各细分客群复购转化率。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'segmentActionDisconnect').check.status, 'na');
});

test('CI-FE-36 [26] segmentActionDisconnect does NOT false-positive when a report has no clustering chapter or only mentions 聚类 in method lists', () => {
  const doc = makeDoc([
    makeSection('s-intro', '二、研究方法概述', '常用多元统计工具涵盖回归、因子分析、聚类与方差分析。'),
    makeSection('s-reg', '五、回归模型检验', '二元 Logistic 回归显示便利性显著正向关联（OR = 2.18, p = 0.002）。'),
    makeSection('s-act', '六、对策建议', '建议由运营方优化网点选址并按季度评估服务覆盖率。'),
  ]);
  const { check } = getBenchCheck(doc, 'segmentActionDisconnect');
  assert.equal(check.status, 'na');
  assert.equal(check.detail, '正文未涉及。');
});

test('CI-FE-36 [27] segmentActionDisconnect does NOT let generic words like "受访人群/老年群体" mask true persona disconnect', () => {
  const doc = makeDoc([
    makeSection(
      's-c',
      '六、受众聚类画像',
      '对受访人群执行 K-means 聚类分为三类人群：“品质引领型”、“性价比实用型”与“低频尝鲜型”。',
    ),
    makeSection(
      's-a',
      '七、对策建议',
      '面向广大受访人群与老年群体全面提升服务水平，由行业协会按年度评估整体满意度。',
    ),
  ]);
  assert.equal(getBenchCheck(doc, 'segmentActionDisconnect').check.status, 'fail');
});

test('CI-FE-36 [28] segmentActionDisconnect routes report-level violation to writing advisor via advisorReading', () => {
  const doc = makeDoc([
    makeSection('s-c', '六、K-means 聚类分群', 'K-means 聚类将样本分为两类人群：“深度依赖型”与“工具审慎型”。'),
    makeSection('s-a', '七、对策建议', '由高校教务部门统一开设通识讲座并按学期考核出勤率。'),
  ]);
  const { bench } = getBenchCheck(doc, 'segmentActionDisconnect');
  const writingAdvisor = ADVISORS.find((a) => a.id === 'writing');
  assert.ok(advisorReading(writingAdvisor, bench).issues.some((c) => c.id === 'segmentActionDisconnect'));
});

// ============================================================================
// Group 5: Combined Multi-Fault Scoring, Null Safety & Excerpt Hygiene (Tests 29-34)
// ============================================================================

test('CI-FE-36 [29] simultaneous violation of all 3 narrative coherence rules flags all 3 IDs and reduces benchmark score', () => {
  const baseClean = makeDoc([
    makeSection(
      's1',
      '二、前哨舆情构念映射',
      '基于爬取评论词云提炼三大痛点并映射转化为正式问卷构念维度（Q6–Q17）。',
    ),
    makeSection(
      's2',
      '五、K-means 聚类画像',
      'K-means 聚类识别出“高频刚需型”与“价格敏感型”两类人群，外生复购差异显著。',
    ),
    makeSection(
      's3',
      '六、对策建议与局限',
      '针对价格敏感型客群由运营中心推出错峰折扣套餐并按月评估转化率；横截面样本外推须谨慎。',
    ),
  ]);
  const cleanScore = benchmarkReport(baseClean).score;

  const tripleBroken = makeDoc([
    makeSection(
      's1',
      '二、网络爬虫词云展示',
      '抓取评论生成词云图与 SnowNLP 情感得分。本章主要分析了网络评论热词，下一章将对样本人群开展聚类分析。',
    ),
    makeSection(
      's2',
      '五、K-means 聚类画像',
      'K-means 聚类划分为“高频刚需型”与“价格敏感型”两类人群。本章主要分析了聚类结果，下一章将提出对策建议。',
    ),
    makeSection(
      's3',
      '六、对策建议与局限',
      '建议由管理部门加大宣传力度并按季度跟踪知晓率；横截面样本外推须谨慎。',
    ),
  ]);
  const brokenBench = benchmarkReport(tripleBroken);
  const brokenAudit = auditNarrativeCoherence(tripleBroken);
  assert.equal(brokenAudit.clean, false);
  assert.deepEqual(brokenAudit.failedIds, [
    'orphanNlpOrWordcloud',
    'roboticChapterBridge',
    'segmentActionDisconnect',
  ]);
  assert.deepEqual(brokenAudit.failedBackendRuleIds, [
    'orphan_nlp_or_wordcloud_section',
    'robotic_chapter_announcer_bridge',
    'recommendation_segment_disconnect',
  ]);
  assert.ok(
    brokenBench.score < cleanScore,
    `Expected narrative coherence violations to penalize score (${cleanScore} -> ${brokenBench.score})`,
  );
});

test('CI-FE-36 [30] compliant NLP construct mapping + suspense bridges + targeted segment actions never inflate score', () => {
  const minimalDoc = makeDoc([
    makeSection('s1', '四、实证分析', '有效回收 480 份，有效回收率 92.3%，回归显示显著正向关联。'),
    makeSection('s2', '五、对策与局限', '由社区牵头推进并按季度评估覆盖率；样本存在横截面局限。'),
  ]);
  const minimalScore = benchmarkReport(minimalDoc).score;

  const enrichedCompliantDoc = makeDoc([
    makeSection('s0', '二、舆情构念映射', '评论词云高频词映射转化为问卷三大潜变量构念（Q5–Q16）。'),
    ...minimalDoc.report,
  ]);
  assert.equal(benchmarkReport(enrichedCompliantDoc).score, minimalScore);
});

test('CI-FE-36 [31] auditNarrativeCoherence handles malformed/empty report arrays and blocks missing text without throwing', () => {
  const sparseDoc = {
    ...createEditorContent(),
    report: [
      { id: 'empty-sec', title: '四、分析', body: undefined, source: '', blocks: [{ id: 'b1', kind: 'chart', evidenceId: 'e1', valueColumn: 1 }] },
    ],
  };
  const audit = auditNarrativeCoherence(sparseDoc);
  assert.equal(audit.clean, true);
  assert.equal(audit.checks.length, 3);
});

test('CI-FE-36 [32] guidance blocks starting with 写作提示 marker are skipped and never trigger narrative false positives', () => {
  const doc = makeDoc([
    makeSection(
      's-hint-1',
      '三、数据分析',
      '\u3010写作提示\u3011切勿仅展示网络爬虫词云图；避免写“本章主要分析了……下一章将分析……”。\n\n正式正文：四阶清洗后保留有效样本 512 份。',
    ),
    makeSection(
      's-hint-2',
      '四、模型检验',
      '\u3010写作提示\u3011避免写“本章主要介绍了……下一章将对……进行分析”。\n\n正式正文：控制年龄与收入后核心变量显著。',
    ),
  ]);
  const audit = auditNarrativeCoherence(doc);
  assert.equal(audit.clean, true);
  assert.deepEqual(audit.failedIds, []);
});

test('CI-FE-36 [33] adversarial brackets, raw bold, and zero-p tokens inside narrative excerpts are stripped cleanly', () => {
  const bold = '*'.repeat(2);
  const zeroP = ['p', '=', '0.000'].join('');
  const dirtyDoc = makeDoc([
    makeSection(
      's-dirty-nlp',
      '二、\u3010词云孤岛\u3011',
      `\u300c爬虫结果\u300d抓取评论绘制 ${bold}词云图${bold}（${zeroP}）。本章主要分析了词云得分，下一章将对聚类画像进行分析。`,
    ),
    makeSection(
      's-dirty-cluster',
      '五、K-means 聚类画像',
      `K-means 聚类划分为\u300c高频刚需型\u300d与\u300c价格敏感型\u300d两类客群。本章主要分析了客群差异，下一章将提出对策建议。`,
    ),
    makeSection('s-dirty-act', '六、对策建议', '建议统一加强行业监管与宣传引导。'),
  ]);
  const audit = auditNarrativeCoherence(dirtyDoc);
  assert.equal(audit.clean, false);
  assert.equal(audit.failedIds.length, 3);
  for (const chk of audit.checks) {
    assertPureAcademicDiagnostic(chk.detail, `adversarial:${chk.id}:detail`);
    for (const ex of chk.excerpts) {
      assertPureAcademicDiagnostic(ex, `adversarial:${chk.id}:excerpt`);
    }
  }
});

test('CI-FE-36 [34] structured persona tables inside clustering sections are recognized for segment-action continuity', () => {
  const disconnectedTableDoc = makeDoc([
    makeSection('s-tbl-cluster', '六、受众聚类分群', '聚类汇总如下表所示。', [
      {
        id: 'tbl-seg',
        kind: 'callout',
        text: 'K-means 聚类划分为“深度活跃型”、“功能实用型”与“流失预警型”三类人群。',
        evidenceId: '',
        valueColumn: 0,
      },
    ]),
    makeSection('s-tbl-act', '七、对策建议', '建议平台普遍优化服务器响应速度并定期发布月报。'),
  ]);
  assert.equal(getBenchCheck(disconnectedTableDoc, 'segmentActionDisconnect').check.status, 'fail');

  const connectedTableDoc = structuredClone(disconnectedTableDoc);
  connectedTableDoc.report[1].body =
    '针对流失预警型用户，由客户成功团队触发 7 日定向回访与功能引导卡片，将月度留存率提升 8 个百分点。';
  assert.equal(getBenchCheck(connectedTableDoc, 'segmentActionDisconnect').check.status, 'na');
});

test('CI-FE-36 [35] auditNarrativeCoherence supports compact single-section inline 对策建议： drafts and raw string input', () => {
  const compactDisconnected = [
    '基于 K-Means 聚类将受访者划分为“高频刚需型”与“价格敏感型”两类客群。',
    '对策建议：建议全面加强宣传推广并提升服务温度。',
  ].join('\n');
  const rawBadAudit = auditNarrativeCoherence(compactDisconnected);
  assert.equal(rawBadAudit.clean, false);
  assert.deepEqual(rawBadAudit.failedIds, ['segmentActionDisconnect']);

  const compactConnected = [
    '基于 K-Means 聚类将受访者划分为“高频刚需型”与“价格敏感型”两类客群。',
    '对策建议：针对价格敏感型客群由运营中心提供阶梯优惠套餐并按月追踪复购率。',
  ].join('\n');
  const rawGoodAudit = auditNarrativeCoherence(compactConnected);
  assert.equal(rawGoodAudit.clean, true);
});

test('CI-FE-36 [36] KANO category words (必备型/期望型/魅力型) never masquerade as crowd personas in segmentActionDisconnect', () => {
  const doc = makeDoc([
    makeSection(
      's-c-kano',
      '六、聚类分群与 KANO 联合诊断',
      'K-means 聚类识别出“银发刚需群”与“数字观望群”两类人群；同时 KANO 矩阵显示热链保温属必备型、节气药膳属魅力型。',
    ),
    makeSection(
      's-a-kano-only',
      '七、对策建议',
      '建议优先保障必备型卫生底线并适度开发魅力型节气菜品，由品控部门按月抽检达标率。',
    ),
  ]);
  // Mentioning KANO 必备型/魅力型 in action section does NOT satisfy crowd persona targeting!
  assert.equal(getBenchCheck(doc, 'segmentActionDisconnect').check.status, 'fail');
});

