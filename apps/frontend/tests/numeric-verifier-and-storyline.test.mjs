import test from 'node:test';
import assert from 'node:assert/strict';

import { verifyAndHydrateV2Section } from '../lib/agent/numeric-verifier.ts';
import {
  buildDeterministicStorylineBrief,
  formatStorylineForSection,
  hasInterviewOrPilotEvidence,
  hasPreSurveySentimentEvidence,
  sectionCorpusSkillBlock,
} from '../lib/agent/storyline-brief.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { newQuestionnaire } from '../lib/questionnaire.ts';

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const FORBIDDEN_QA_RE = /(?<![A-Za-z])Q\s*\/\s*A(?![A-Za-z])/iu;

const baseResult = {
  id: 'r-cross',
  title: '不同群体的服务体验差异',
  sourceName: 'survey.csv',
  sourceUrl: '',
  sourceHash: 'a'.repeat(64),
  resultHash: 'b'.repeat(64),
  classification: 'user_provided',
  method: 'crosstab',
  n: 615,
  total: 680,
  headers: ['群体', '态度', '频数', '行百分比 (%)'],
  rows: [
    ['城区分组', '高满意度', 186, 58.1],
    ['城区分组', '低满意度', 134, 41.9],
    ['郊区分组', '高满意度', 102, 34.6],
    ['郊区分组', '低满意度', 193, 65.4],
  ],
  metrics: [{ label: 'Pearson χ²', value: 34.12 }],
  warnings: [],
};

const baseTokens = {
  facts: [{ id: 'F1', text: '有效样本为 615', value: '615' }],
  exhibits: [{ id: 'G1', text: '差异检验表', value: '[[表:b-cross]]' }],
  references: [],
};

const baseCtx = {
  methods: ['crosstab'],
  registeredMethods: ['crosstab'],
  planSection: false,
  mode: 'empirical',
  results: [baseResult],
  labels: ['城区分组', '郊区分组'],
};

test('verifyAndHydrateV2Section reports truncated and droppedRatio telemetry accurately', () => {
  // 1. Valid JSON, 0 dropped
  const clean = verifyAndHydrateV2Section(
    JSON.stringify({
      paragraphs: [
        { text: '有效样本为 {F1} 份，城区分组高满意度占比达 58.1%，见{G1}。两组分布差异显著（$p<0.001$）。' },
      ],
    }),
    baseTokens,
    baseCtx,
  );
  assert.equal(clean.truncated, false);
  assert.equal(clean.droppedSentences, 0);
  assert.equal(clean.droppedRatio, 0);
  assert.equal(clean.paragraphs.length, 1);

  // 2. Valid JSON, 1 of 3 sentences dropped -> droppedRatio = 1/3
  const partial = verifyAndHydrateV2Section(
    JSON.stringify({
      paragraphs: [
        {
          text: '有效样本为 {F1} 份，见{G1}。其中未登记分组占比高达 87.6%。两组分布差异达到显著水平（$p<0.001$）。',
        },
      ],
    }),
    baseTokens,
    baseCtx,
  );
  assert.equal(partial.truncated, false);
  assert.equal(partial.droppedSentences, 1);
  assert.ok(Math.abs((partial.droppedRatio ?? -1) - 1 / 3) < 1e-9);
  assert.equal(partial.paragraphs.length, 1);

  // 3. Truncated / unclosed JSON salvaged by regex -> truncated = true
  const rawTruncated = '{"paragraphs":[{"text":"有效样本为 {F1} 份，城区分组高满意度占比 58.1%，见{G1}。"},{"text":"本段在流式输出途中被截断且缺少闭合引号与括号';
  const salvaged = verifyAndHydrateV2Section(rawTruncated, baseTokens, baseCtx);
  assert.equal(salvaged.truncated, true);
  assert.equal(salvaged.paragraphs.length, 1);
  assert.equal(salvaged.droppedSentences, 0);
  assert.equal(salvaged.droppedRatio, 0);

  // 4. Truncated fenced JSON block without closing fence -> truncated = true
  const rawFencedTruncated = '```json\n{"paragraphs":[{"text":"有效样本为 615 份，见{G1}。"},{"text":"未完待续';
  const fencedSalvaged = verifyAndHydrateV2Section(rawFencedTruncated, baseTokens, baseCtx);
  assert.equal(fencedSalvaged.truncated, true);
  assert.equal(fencedSalvaged.paragraphs.length, 1);

  // 5. Completely unparseable payload with zero salvageable paragraphs throws
  assert.throws(
    () => verifyAndHydrateV2Section('not-json-at-all', baseTokens, baseCtx),
    /Invalid JSON structure/u,
  );
});

test('verifyAndHydrateV2Section exempts qualified operational horizons ONLY in planning nodes while keeping strict empirical anti-hallucination', () => {
  const planningSentence =
    '由社区运营科室选取可比站点开展 30 天平行对照试点，设定 60 天观察期与 2 个季度评估期，异常工单在 24 小时内完成处置、紧急投诉在 15 分钟内响应，每 2 周复盘一次并按 2 批次、分 3 个阶段推进，3–6 个月迭代窗口期内经 3 个工作日核验后决定是否扩展。';

  // Allowed in all 3 operational planning nodes
  for (const nodeId of ['plan.measures', 'plan.feasibility', 'conclusion.suggestions']) {
    const res = verifyAndHydrateV2Section(
      JSON.stringify({ paragraphs: [{ text: planningSentence }] }),
      baseTokens,
      { ...baseCtx, nodeId },
    );
    assert.equal(res.paragraphs.length, 1, `${nodeId} failed: ${res.dropReasons.join(' | ')}`);
    assert.equal(res.droppedSentences, 0);
    assert.equal(res.droppedRatio, 0);
  }

  // Rejected in non-planning nodes when numbers are unregistered
  for (const nodeId of ['drivers.model', 'sample.descriptive', undefined]) {
    const res = verifyAndHydrateV2Section(
      JSON.stringify({ paragraphs: [{ text: '建议开展 30 天平行对照试点并设 60 天观察期。' }] }),
      baseTokens,
      { ...baseCtx, nodeId },
    );
    assert.equal(res.paragraphs.length, 0, `${String(nodeId)} must not exempt planning timelines`);
    assert.equal(res.droppedSentences, 1);
  }

  // Strict empirical anti-hallucination STILL holds in planning nodes!
  const hallucinatedEmpiricalCases = [
    '在 30 天试点周期内预计可将转化率提高 15%，并将投诉率降至 3.5%。',
    '试点观察期共计划招募 250 名受访者（有效样本 200 份）。',
    '试点预期回归系数为 0.42（p = 0.003），显著优于基准组。',
    '受访者平均每日使用 45 分钟，近 30 天平均到店 6 次。',
    '试运行周期平均延误 12.5 天，需重点排查。',
  ];
  for (const badSentence of hallucinatedEmpiricalCases) {
    const res = verifyAndHydrateV2Section(
      JSON.stringify({ paragraphs: [{ text: badSentence }] }),
      baseTokens,
      { ...baseCtx, nodeId: 'plan.measures' },
    );
    assert.equal(res.paragraphs.length, 0, `Must reject unregistered empirical claim in plan.measures: ${badSentence}`);
    assert.equal(res.droppedSentences, 1);
    assert.match(res.dropReasons[0], /未登记|无法由同表推导/u);
  }
});

test('verifyAndHydrateV2Section smoothly stitches surviving sentences after surgical excision', () => {
  // 1. Connector collision + duplicate punctuation + dangling 其中，。
  const roughParagraph = [
    '有效样本为 {F1} 份，，见{G1}。。',
    '其中未登记群体满意度达 91.4%。',
    '其中，。',
    '因此，然而，城区分组高满意度占比为 58.1%（$p<0.001$）。',
    '同时，此外，郊区分组占比为 34.6%。',
  ].join('');
  const stitched = verifyAndHydrateV2Section(
    JSON.stringify({ paragraphs: [{ text: roughParagraph }] }),
    baseTokens,
    baseCtx,
  );
  assert.equal(stitched.paragraphs.length, 1);
  assert.equal(stitched.droppedSentences, 1);
  const out = stitched.paragraphs[0];
  assert.doesNotMatch(out, /(?:因此|然而|同时|但是|由此|此外)[，,]?\s*(?:因此|然而|同时|但是|由此|此外)/u);
  assert.doesNotMatch(out, /其中[，,]?。/u);
  assert.doesNotMatch(out, /，，|。。|，。/u);
  assert.match(out, /有效样本为 615 份，见\[\[表:b-cross\]\]。/u);
  assert.match(out, /然而，城区分组高满意度占比为 58\.1%/u);
  assert.match(out, /此外，郊区分组占比为 34\.6%/u);

  // 2. Trailing clause `，其中，。` plus excised sentence cleans cleanly without dangling fragments
  const trailingWhere = verifyAndHydrateV2Section(
    JSON.stringify({
      paragraphs: [
        { text: '城区分组占比达 58.1%，其中，。未登记对照组均值达 4.77 分。' },
      ],
    }),
    baseTokens,
    baseCtx,
  );
  assert.equal(trailingWhere.paragraphs.length, 1);
  assert.equal(trailingWhere.paragraphs[0], '城区分组占比达 58.1%。');

  // 3. Paragraph leaving only dangling `其中，。` after excision is dropped cleanly
  const onlyDangling = verifyAndHydrateV2Section(
    JSON.stringify({
      paragraphs: [
        { text: '其中，。未登记指标高达 93.2%。' },
      ],
    }),
    baseTokens,
    baseCtx,
  );
  assert.equal(onlyDangling.paragraphs.length, 0);
  assert.equal(onlyDangling.droppedParagraphs, 1);
});

test('storyline-brief gates pre-survey web sentiment bridges on registered evidence and harmonizes 3–5 keywords', () => {
  const topic = {
    slug: 'community-care',
    title: '城市社区便民服务体验与持续使用意愿调查',
    shortTitle: '社区便民服务体验',
    domainLabel: '民生服务',
    groupConstruct: '居住片区',
    statusConstruct: '使用频次',
    dimensions: [
      { short: '窗口办理效率' },
      { short: '收费规则透明' },
      { short: '线上指引清晰' },
    ],
  };

  const reportWithoutSentiment = {
    ...createEditorContent(),
    quality: {
      results: [baseResult],
      findings: [],
    },
  };
  assert.equal(hasPreSurveySentimentEvidence(null), false);
  assert.equal(hasPreSurveySentimentEvidence(reportWithoutSentiment), false);
  assert.equal(hasInterviewOrPilotEvidence(null), false);
  assert.equal(hasInterviewOrPilotEvidence(reportWithoutSentiment), false);

  const briefSurveyOnly = buildDeterministicStorylineBrief(
    { blueprint: topic, design: newQuestionnaire(), dataset: null, report: reportWithoutSentiment },
    topic,
    'empirical',
  );
  assert.equal(briefSurveyOnly.hasPreSurveySentiment, false);
  assert.equal(briefSurveyOnly.hasInterviewOrPilot, false);

  for (const node of [
    'intro.literature',
    'intro.innovation',
    'secondary.implication',
    'design.content',
    'design.methods',
    'design.qc',
    'data.pilot',
    'diagnosis.evaluation',
    'diagnosis.problems',
  ]) {
    const bridge = briefSurveyOnly.chapterBridges[node];
    assert.ok(bridge, `missing chapterBridge for ${node}`);
    assert.doesNotMatch(bridge, /前哨网络舆情|舆情语义聚类|高频词簇|前哨舆情|词云/u, `${node} bridge must not invent web sentiment`);
    assert.doesNotMatch(bridge, /实地.*深访|半结构化深访|深访|预调查|预试/u, `${node} bridge on survey-only project must not fabricate interviews or pilot`);
    assert.doesNotMatch(bridge, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(bridge, FORBIDDEN_QA_RE);
  }
  for (const node of ['intro.literature', 'intro.innovation', 'secondary.implication', 'design.content']) {
    assert.match(briefSurveyOnly.chapterBridges[node], /文献缺口|核心研究构念|回收样本/u, `${node} survey-only bridge must stay grounded in literature/constructs/sample`);
  }

  for (const node of ['intro.literature', 'secondary.implication', 'design.content', 'data.pilot']) {
    const formatted = formatStorylineForSection(briefSurveyOnly, node);
    assert.doesNotMatch(formatted, /前哨网络舆情|舆情语义聚类|高频词簇|前哨舆情|词云/u, `${node} storyline prompt must not force web sentiment`);
    assert.doesNotMatch(formatted, /实地.*深访|半结构化深访/u, `${node} storyline prompt on survey-only project must not claim field interviews`);
    assert.match(formatted, /文献缺口/u);
    assert.doesNotMatch(formatted, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(formatted, FORBIDDEN_QA_RE);
  }

  // When registered interview/qualitative or pilot evidence EXISTS (without sentiment), grounded bridges activate cleanly
  const reportWithInterview = {
    ...createEditorContent(),
    quality: {
      results: [
        baseResult,
        { ...baseResult, id: 'r-grounded', method: 'grounded-coding', title: '定性深访扎根三级编码表' },
        { ...baseResult, id: 'r-pilot', method: 'pilot-pretest', title: '小样本预调查信效度检验' },
      ],
      findings: [],
    },
  };
  assert.equal(hasPreSurveySentimentEvidence(reportWithInterview), false);
  assert.equal(hasInterviewOrPilotEvidence(reportWithInterview), true);
  const briefWithInterview = buildDeterministicStorylineBrief(
    { blueprint: topic, design: newQuestionnaire(), dataset: null, report: reportWithInterview },
    topic,
    'empirical',
  );
  assert.equal(briefWithInterview.hasPreSurveySentiment, false);
  assert.equal(briefWithInterview.hasInterviewOrPilot, true);
  assert.match(briefWithInterview.chapterBridges['intro.literature'], /实地半结构化深访与预调查/u);
  assert.doesNotMatch(briefWithInterview.chapterBridges['intro.literature'], /前哨网络舆情|词云/u);

  // pilot-decision-matrix alone (post-survey Chapter 9 stop-loss matrix) must NOT count as pre-survey interview/pilot
  const reportWithStopLossOnly = {
    ...createEditorContent(),
    quality: {
      results: [
        baseResult,
        { ...baseResult, id: 'r-stoploss', method: 'pilot-decision-matrix', title: '试点决策与可证伪止损矩阵' },
      ],
      findings: [],
    },
  };
  assert.equal(hasInterviewOrPilotEvidence(reportWithStopLossOnly), false);

  // Abstract keyword guidance harmonized to 3–5 semicolon-separated terms
  const absStory = formatStorylineForSection(briefSurveyOnly, 'abstract');
  assert.match(absStory, /3–5 个核心术语，全角中文分号“；”分隔/u);
  assert.doesNotMatch(absStory, /4–6/u);

  const absSkillNoSent = sectionCorpusSkillBlock('abstract', ['crosstab', 'regression'], 'empirical');
  assert.match(absSkillNoSent, /3–5 个核心术语，全角中文分号“；”分隔/u);
  assert.doesNotMatch(absSkillNoSent, /4–6|前哨舆情/u);

  const designSkillNoSent = sectionCorpusSkillBlock('design.content', ['crosstab', 'regression'], 'empirical');
  assert.doesNotMatch(designSkillNoSent, /前哨舆情|词云/u);
  assert.match(designSkillNoSent, /Cohen's κ > 0\.80/u);

  // When registered sentiment/text-mining/wordcloud/LDA evidence EXISTS, pre-survey sentiment bridges activate
  for (const sampleResult of [
    { ...baseResult, id: 'r-wc', method: 'wordcloud', title: '高频语义词云图' },
    { ...baseResult, id: 'r-tm', method: 'text-mining', title: '开放文本挖掘' },
    { ...baseResult, id: 'r-tm2', method: 'text_mining', title: '评论文本分析' },
    { ...baseResult, id: 'r-sent', method: 'custom', title: '公域舆情情感分析与 LDA 主题聚类' },
  ]) {
    const reportWithSentiment = {
      ...createEditorContent(),
      quality: { results: [baseResult, sampleResult], findings: [] },
    };
    assert.equal(hasPreSurveySentimentEvidence(reportWithSentiment), true, `expected true for ${sampleResult.id}`);
  }

  const reportWithSentiment = {
    ...createEditorContent(),
    quality: {
      results: [baseResult, { ...baseResult, id: 'r-wc', method: 'wordcloud', title: '前哨网络舆情高频词云' }],
      findings: [],
    },
  };
  const briefWithSentiment = buildDeterministicStorylineBrief(
    { blueprint: topic, design: newQuestionnaire(), dataset: null, report: reportWithSentiment },
    topic,
    'empirical',
  );
  assert.equal(briefWithSentiment.hasPreSurveySentiment, true);
  assert.equal(briefWithSentiment.hasInterviewOrPilot, false);
  assert.match(briefWithSentiment.chapterBridges['intro.literature'], /前哨网络舆情语义聚类/u);
  assert.doesNotMatch(briefWithSentiment.chapterBridges['intro.literature'], /深访/u);
  assert.match(briefWithSentiment.chapterBridges['secondary.implication'], /前哨网络舆情高频词簇/u);
  assert.match(formatStorylineForSection(briefWithSentiment, 'design.content'), /前哨舆情/u);
  assert.match(sectionCorpusSkillBlock('design.content', ['wordcloud'], 'empirical'), /前哨舆情/u);
});
