import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import JSZip from 'jszip';
import ts from 'typescript';
import { loadEditorComponent } from './helpers/render-editor-component.mjs';

import * as corpusData from '../data/zhengda-corpus-2015-2027.ts';
import { SURVEY_17_CATEGORY_TEMPLATES } from '../data/zhengda-corpus-2015-2027.ts';
import * as anatomyData from '../data/zhengda-empirical-anatomy.ts';
import * as deaiMod from '../lib/agent/interview-corpus-deai.ts';
import * as numericVerifier from '../lib/agent/numeric-verifier.ts';
import { buildRichDemoPack } from '../lib/agent/rich-study.ts';
import * as pageArtMod from '../lib/page-art.ts';
import * as figurePaletteMod from '../lib/figure-palette.ts';
import * as studioToolsMod from '../lib/agent/studio-tools.ts';
import {
  IMAGE_PRICING_PLANS,
  IP_STRATEGY_BLUEPRINT,
  MAX_TEAM_MEMBERS,
  NATIONAL_AWARD_ANONYMOUS_PREAMBLE,
  applyCrossReferenceToContent,
  buildDefenseScriptDocx,
  buildDefenseScriptMarkdown,
  buildQuickQuestionnaire,
  buildRoadshowDefenseOutlineMarkdown,
  generateProceduralStudioSvg,
  matchCrossReferences,
  searchReportForQa,
  svgToDataUrl,
} from '../lib/agent/studio-tools.ts';
import * as crossConsistencyMod from '../lib/cross-chapter-consistency-ledger.ts';
import * as defenseImportMod from '../lib/defense-import.ts';
import * as defenseRehearsalMod from '../lib/defense-rehearsal-simulator.ts';
import * as defenseTraining from '../lib/defense-training.ts';
import {
  EMPTY_DEFENSE_DRAFT,
  REBUTTAL_CAUTION_RULE_CODES,
  REBUTTAL_RISK_CATALOG,
  REBUTTAL_RISK_RULE_CODES,
  auditDefenseRebuttalRisks,
  reviewDefenseDraft,
} from '../lib/defense-training.ts';
import * as editorModel from '../lib/editor-model.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import * as executiveBriefMod from '../lib/executive-policy-brief.ts';
import * as fdrTriangulationMod from '../lib/fdr-and-triangulation-weaver.ts';
import { inspectOfficePackage } from '../lib/office-package.ts';
import * as motherAuditorMod from '../lib/prose-mother-insight-auditor.ts';
import * as blindComplianceMod from '../lib/blind-and-ai-compliance-ledger.ts';
import * as citationLedgerMod from '../lib/citation-provenance-ledger.ts';
import * as pageBudgetMod from '../lib/page-budget-and-density-planner.ts';
import * as preflightUploadMod from '../lib/preflight-upload.ts';
import { parseQuestionnaire, questionnaireIssues } from '../lib/questionnaire.ts';
import { exportWjxBundle } from '../lib/questionnaire-platform-export.ts';
import { auditQuestionnaireRedTeam } from '../lib/questionnaire-redteam.ts';
import { emptyReference } from '../lib/references.ts';
import * as reportBlueprint from '../lib/report-blueprint.ts';
import * as reportFormat from '../lib/report-format.ts';
import * as reportNumbering from '../lib/report-numbering.ts';
import * as researchQuality from '../lib/research-quality.ts';
import { summarizeSavConstructReadiness } from '../lib/sav-import-handoff.ts';
import * as slideForgerMod from '../lib/slide-deck-forger.ts';
import {
  DEFENSE_NOTE_SECTIONS,
  ROADSHOW_STAGE_BLUEPRINTS,
  forgeNationalAwardRoadshowSlides,
} from '../lib/slide-deck-forger.ts';
import * as submissionPreflightSchemaMod from '../lib/submission-preflight-schema.ts';
import { assertTrueVector } from '../lib/svg-safety.ts';

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const QA_SLASH_TOKEN = ['Q', '/', 'A'].join('');
const LEGACY_SVG_WATERMARK = ['EVI-X STUDIO', 'VECTOR ASSET'].join(' · ');
const BANNED_CAUSAL_PHRASE = '边际驱动强度';
const SAMPLE_HEX_TEAL = ['#', '0F766E'].join('');
const SAMPLE_HEX_BLUE = ['#', '1F4E78'].join('');

function sampleDefenseItems() {
  return [
    {
      id: 'qa-item-1',
      question: '你们的三阶段分层抽样框是如何控制偏差的，样本结论适用范围在哪里？',
      sourceMode: 'report_hit',
      hits: [
        {
          id: 's-design-sampling::0',
          sectionId: 's-design-sampling',
          sectionTitle: '（三）抽样设计',
          paragraphIndex: 0,
          text: '围绕目标研究总体采用区域分层、不等概率抽取街道样本点与配额核验相结合的联合调查方案。',
          score: 4.82,
          matchedTerms: ['抽样设计', '分层'],
        },
      ],
      highlightTerms: ['抽样设计', '分层'],
      answerDraft: '评委老师好。我们在第二章抽样设计中显式引入设计效应修正样本量，并将结论严格限定在抽样框覆盖范围内。',
      followUpTip: '若评委追问总体外推，可补充统计年鉴人口基数事后分层加权校准方案。',
      createdAt: '2026-11-27T00:00:00.000Z',
    },
    {
      id: 'qa-item-2',
      question: '二元选择模型中的优势比指标应如何向业务部门准确解读？',
      sourceMode: 'external_fallback',
      hits: [],
      highlightTerms: ['优势比'],
      answerDraft: '优势比刻画发生优势的相对倍率而非发生概率直接翻倍，现场同步汇报平均边际效应百分点变化。',
      followUpTip: '指向第六章回归表末列的平均边际效应与置信区间。',
      createdAt: '2026-11-27T00:01:00.000Z',
    },
  ];
}

let cachedSamplePackPromise = null;
function getSampleRichPack() {
  if (!cachedSamplePackPromise) {
    cachedSamplePackPromise = buildRichDemoPack('城市社区助餐服务的使用体验、满意度与持续使用意愿调查');
  }
  return cachedSamplePackPromise;
}

test('CI-FE-30.01 — buildDefenseScriptDocx 生成合法 OOXML .docx 压缩包并写入纯中文“竞赛答辩问辩手卡与应答口径稿”标题', async () => {
  const blob = await buildDefenseScriptDocx('食暖桑榆——城市社区助餐服务调查', sampleDefenseItems());
  assert.ok(blob.size > 4_000, `docx 体积异常偏小: ${blob.size}`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const inspected = inspectOfficePackage(bytes, 'docx');
  assert.equal(inspected.kind, 'docx');

  const zip = await JSZip.loadAsync(bytes);
  const docXml = await zip.file('word/document.xml').async('string');
  assert.equal(docXml.includes('竞赛答辩问辩手卡与应答口径稿'), true);
  assert.equal(docXml.includes('推荐现场回答口径'), true);
  assert.equal(docXml.includes('追问防线提示'), true);
});

test('CI-FE-30.02 — buildDefenseScriptDocx 解包全量 XML 零 Q/A 残留、零禁用括号、零宿主机路径泄露', async () => {
  const blob = await buildDefenseScriptDocx('青年文旅夜游消费意愿调查', sampleDefenseItems());
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const xmlNames = Object.keys(zip.files).filter((name) => /\.(?:xml|rels)$/iu.test(name));
  assert.ok(xmlNames.length >= 6);

  for (const name of xmlNames) {
    const xml = await zip.file(name).async('string');
    assert.equal(xml.includes(QA_SLASH_TOKEN), false, `${name} 严禁残留英文缩写斜杠词`);
    assert.doesNotMatch(xml, FORBIDDEN_BRACKETS_RE, `${name} 严禁残留禁用括号`);
    assert.doesNotMatch(xml, /C:\\Users|\/Users\/|\/home\//iu, `${name} 严禁泄露宿主机本地路径`);
  }
});

test('CI-FE-30.03 — buildDefenseScriptDocx 强制盲审脱敏（docProps/core.xml 作者与修改人置空）', async () => {
  const blob = await buildDefenseScriptDocx('盲审合规核验课题', sampleDefenseItems());
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const coreXml = await zip.file('docProps/core.xml')?.async('string');
  assert.ok(coreXml, '必须包含 docProps/core.xml');
  const creatorMatch = /<dc:creator>([\s\S]*?)<\/dc:creator>/iu.exec(coreXml);
  const modifierMatch = /<cp:lastModifiedBy>([\s\S]*?)<\/cp:lastModifiedBy>/iu.exec(coreXml);
  if (creatorMatch) assert.equal(creatorMatch[1].trim(), '', 'dc:creator 必须为空以满足竞赛盲审要求');
  if (modifierMatch) assert.equal(modifierMatch[1].trim(), '', 'cp:lastModifiedBy 必须为空以满足竞赛盲审要求');
});

test('CI-FE-30.04 — buildDefenseScriptDocx 自动剥离输入中的禁用括号且保留原文标红定位信息', async () => {
  const dirtyItems = [
    {
      ...sampleDefenseItems()[0],
      question: '\u3010核心追问\u3011样本如何控制无应答偏差？',
      answerDraft: '围绕\u300c社区助餐\u300d采用双阶段回访核对。',
      followUpTip: '参见\u300e第三章\u300f分母对账表。',
      hits: [
        {
          ...sampleDefenseItems()[0].hits[0],
          sectionTitle: '\u3010第三章\u3011数据清洗',
          text: '经过\u300c四级质控\u300d保留有效样本。',
        },
      ],
    },
  ];
  const blob = await buildDefenseScriptDocx('\u3010测试标题\u3011社区助餐调查', dirtyItems);
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const docXml = await zip.file('word/document.xml').async('string');
  assert.doesNotMatch(docXml, FORBIDDEN_BRACKETS_RE);
  assert.equal(docXml.includes('样本如何控制无应答偏差'), true);
  assert.equal(docXml.includes('第三章数据清洗'), true);
});

test('CI-FE-30.05 — buildDefenseScriptMarkdown 输出纯中文问辩口径稿，零 Q/A、零禁用括号且兼容问辩稿标题锚点', () => {
  const md = buildDefenseScriptMarkdown('\u3010专项\u3011智慧养老社区服务调查', sampleDefenseItems());
  assert.equal(md.includes('竞赛答辩问辩手卡与应答口径稿'), true);
  assert.equal(md.includes('问辩稿'), true);
  assert.equal(md.includes(QA_SLASH_TOKEN), false);
  assert.doesNotMatch(md, FORBIDDEN_BRACKETS_RE);
  assert.match(md, /## 问题 1 ·/u);
  assert.match(md, /## 问题 2 ·/u);
  assert.match(md, /外部学术知识框架补充回应/u);
});

test('CI-FE-30.06 — generateProceduralStudioSvg 彻底清零英文水印与推广口号并输出 A4 1240x1754 出版级纯矢量封面与页框', () => {
  const svg = generateProceduralStudioSvg({
    preset: 'cover',
    prompt: '食暖桑榆社区助餐专题报告',
    accentHex: SAMPLE_HEX_TEAL,
  });
  assertTrueVector(svg);
  assert.match(svg, /width="1240"\s+height="1754"\s+viewBox="0 0 1240 1754"/u);
  assert.equal(svg.includes('证见科研视觉矢量底稿'), true);
  assert.equal(svg.includes('证见生图工坊'), false);
  assert.equal(svg.includes('支持一键转存素材库'), false);
  assert.equal(svg.includes(LEGACY_SVG_WATERMARK), false);
  assert.equal(/EVI-X/iu.test(svg), false);
  assert.doesNotMatch(svg, FORBIDDEN_BRACKETS_RE);

  const frameSvg = generateProceduralStudioSvg({
    preset: 'frame',
    prompt: '食暖桑榆社区助餐专题报告',
    accentHex: SAMPLE_HEX_TEAL,
  });
  assertTrueVector(frameSvg);
  assert.match(frameSvg, /width="1240"\s+height="1754"\s+viewBox="0 0 1240 1754"/u);
  assert.equal(frameSvg.includes('证见生图工坊'), false);
  assert.equal(frameSvg.includes('stroke-dasharray'), false);
});

test('CI-FE-30.07 — generateProceduralStudioSvg 五类预设均输出安全纯矢量 SVG 并拦截特殊字符注入', () => {
  for (const preset of ['cover', 'frame', 'mascot', 'avatar', 'illustration']) {
    const svg = generateProceduralStudioSvg({
      preset,
      prompt: '<script>alert(1)</script>\u3010科研视觉\u3011',
      seedLabel: '"onload="evil()"',
      accentHex: SAMPLE_HEX_BLUE,
    });
    assertTrueVector(svg);
    assert.equal(svg.includes('<script>'), false);
    assert.equal(svg.includes('"onload='), false);
    assert.doesNotMatch(svg, FORBIDDEN_BRACKETS_RE);
  }
});

test('CI-FE-30.08 — svgToDataUrl 与非法色值回退保持确定性无损输出', () => {
  const svg = generateProceduralStudioSvg({
    preset: 'illustration',
    prompt: '县域闪电仓履约路径',
    accentHex: 'not-a-valid-color',
  });
  assert.equal(svg.includes(SAMPLE_HEX_TEAL), true, '非法色值须回退至默认青绿主色');
  const dataUri = svgToDataUrl(svg);
  assert.match(dataUri, /^data:image\/svg\+xml;charset=utf-8,/u);
  assert.equal(decodeURIComponent(dataUri.split(',')[1]), svg);
});

test('CI-FE-30.09 — NATIONAL_AWARD_ANONYMOUS_PREAMBLE 齐备《中华人民共和国统计法》匿名四要素且零盲审泄露', () => {
  assert.match(NATIONAL_AWARD_ANONYMOUS_PREAMBLE, /《中华人民共和国统计法》/u);
  assert.match(NATIONAL_AWARD_ANONYMOUS_PREAMBLE, /匿名制.*无需填写姓名、学号、手机号或具体住址/u);
  assert.match(NATIONAL_AWARD_ANONYMOUS_PREAMBLE, /3 至 5 分钟/u);
  assert.match(NATIONAL_AWARD_ANONYMOUS_PREAMBLE, /无对错之分.*总体聚合统计分析.*自愿作答/u);
  assert.doesNotMatch(NATIONAL_AWARD_ANONYMOUS_PREAMBLE, FORBIDDEN_BRACKETS_RE);
});

test('CI-FE-30.10 — buildQuickQuestionnaire 全面清零“边际驱动强度”等截面强因果措辞', () => {
  const q = buildQuickQuestionnaire({
    title: '新零售即时配送体验调查',
    objective: '定量测度核心维度对总体满意度的驱动效应与直接驱动关系',
    population: '常住成年消费者',
    groupQuestion: '您的月均下单频次属于？',
    groupChoices: ['每周多次高频', '每月 1–3 次中频', '偶尔体验低频'],
    dimensions: ['配送准时度', '包装完好度', '计价透明度', '售后响应度'],
  });
  const serialized = JSON.stringify(q);
  assert.equal(serialized.includes(BANNED_CAUSAL_PHRASE), false);
  assert.doesNotMatch(serialized, /直接驱动|驱动效应/u);
  assert.match(serialized, /边际净关联强度/u);
  assert.match(q.objective, /条件关联强度/u);
});

test('CI-FE-30.11 — buildQuickQuestionnaire 在 >= 4 维标准模式下自动置顶 purpose="screening" 经历甄别单选题', () => {
  const q = buildQuickQuestionnaire({
    title: '非遗街区夜游消费调查',
    objective: '分析夜游感知与重游意愿的条件关联',
    population: '近半年到访或了解该街区的居民与游客',
    groupQuestion: '您的出游同行结构主要是？',
    groupChoices: ['亲子家庭同行', '朋友伴侣结伴', '独自休闲漫游'],
    dimensions: ['演艺原真度', '动线导览清晰度', '文创定价合理度', '夜间餐饮卫生度'],
  });
  assert.equal(q.questions[0].id, 'quick-screen');
  assert.equal(q.questions[0].purpose, 'screening');
  assert.equal(q.questions[0].type, 'single');
  assert.equal(q.questions[1].purpose, 'background');
  const rt = auditQuestionnaireRedTeam(q);
  assert.equal(rt.summary.blockers, 0);
  assert.equal(rt.summary.warnings, 0);
  assert.equal(rt.clean, true);
});

test('CI-FE-30.12 — buildQuickQuestionnaire 在 3 维极简模式下严格保持 6 题向后兼容且零红队告警', () => {
  const q = buildQuickQuestionnaire({
    title: '高校智能阅读服务调研',
    objective: '探究高校读者满意度',
    population: '在校本科生与研究生',
    groupQuestion: '您当前的年级阶段是？',
    groupChoices: ['低年级本科', '高年级本科', '硕博研究生'],
    dimensions: ['检索效率', '资源丰富度', '互动体验'],
    includeAttentionCheck: true,
  });
  assert.equal(q.questions.length, 6);
  assert.equal(q.questions[0].purpose, 'screening');
  const rt = auditQuestionnaireRedTeam(q);
  assert.equal(rt.summary.blockers, 0);
  assert.equal(rt.summary.warnings, 0);
});

test('CI-FE-30.13 — buildQuickQuestionnaire 支持 itemsPerDimension=3 多指标潜变量拆解并通过 CFA >= 3 题就绪核验', () => {
  const dims = ['餐品品质与营养搭配', '补贴规则与计价透明', '热链配送与食安保障'];
  const q = buildQuickQuestionnaire({
    title: '社区长者食堂服务体验调查问卷',
    objective: '检验多维服务感知与持续就餐意向的条件关联',
    population: '社区 60 岁及以上常住居民',
    groupQuestion: '您目前的主要就餐方式是？',
    groupChoices: ['助餐点堂食为主', '上门送餐为主', '堂食送餐交替使用'],
    dimensions: dims,
    itemsPerDimension: 3,
    includeAttentionCheck: true,
  });

  // 1 甄别 + 1 分组 + 3*3 潜变量题项 + 1 注意力 + 1 总体满意度 = 13 题
  assert.equal(q.questions.length, 13);
  assert.equal(questionnaireIssues(q).length, 0);

  const rt = auditQuestionnaireRedTeam(q);
  assert.equal(rt.summary.blockers, 0);
  assert.equal(rt.summary.warnings, 0);
  assert.equal(rt.clean, true);

  const readiness = summarizeSavConstructReadiness(q);
  for (const dim of dims) {
    const found = readiness.constructs.find((c) => c.construct === dim);
    assert.ok(found, `应识别潜变量构念 ${dim}`);
    assert.equal(found.itemCount, 3);
    assert.equal(found.cfaIdentifiable, true, `${dim} 须满足 CFA 可识别条件`);
    assert.equal(found.identificationStatus, 'just_identified', `${dim} 三指标潜变量须满足 CFA 恰好识别条件`);
    assert.equal(found.reverseItems.length, 0, `${dim} 纯正向题干不得被误标为反向计分项`);
  }
});

test('CI-FE-30.14 — buildQuickQuestionnaire 在 8 维 × 3 指标（24 道量表题）高压规模下零红队告警并无损导出问卷星包', async () => {
  const tpl = SURVEY_17_CATEGORY_TEMPLATES[0];
  const eightDims = [...tpl.dimensions, '会员积分规则清晰度', '线上退改响应速度', '社区自提柜卫生水平'];
  const q = buildQuickQuestionnaire({
    title: tpl.title,
    objective: tpl.category,
    population: tpl.population,
    groupQuestion: tpl.groupQuestion,
    groupChoices: tpl.groupChoices,
    dimensions: eightDims,
    itemsPerDimension: 3,
    includeAttentionCheck: true,
  });
  const parsed = parseQuestionnaire(JSON.stringify(q));
  assert.equal(questionnaireIssues(parsed).length, 0);
  const rt = auditQuestionnaireRedTeam(parsed);
  assert.equal(rt.summary.blockers, 0);
  assert.equal(rt.summary.warnings, 0);

  const wjx = await exportWjxBundle(parsed, { sourceRevision: 1 });
  assert.equal(wjx.manifest.source.questionnaire.introduction.includes('中华人民共和国统计法'), true);
  assert.equal(wjx.text.includes('请问您在过去六个月内'), true);
});

// 逐一独立锁死 SURVEY_17_CATEGORY_TEMPLATES 全部 17 个行业赛道快速问卷 0 blocker & 0 warning！
SURVEY_17_CATEGORY_TEMPLATES.forEach((tpl, idx) => {
  const testNo = String(15 + idx).padStart(2, '0');
  test(`CI-FE-30.${testNo} — 17 类行业模板 [${idx + 1}/17 ${tpl.id}] 极速问卷通过 12 维防偏红队 0 blocker / 0 warning`, () => {
    const q = buildQuickQuestionnaire({
      title: tpl.title,
      objective: tpl.category,
      population: tpl.population,
      groupQuestion: tpl.groupQuestion,
      groupChoices: tpl.groupChoices,
      dimensions: tpl.dimensions,
      includeAttentionCheck: true,
    });
    assert.equal(q.questions[0].purpose, 'screening', `${tpl.id}: 首题须为前置筛选题`);
    assert.match(q.introduction, /《中华人民共和国统计法》/u, `${tpl.id}: 导语须含统计法匿名承诺`);
    assert.equal(JSON.stringify(q).includes(BANNED_CAUSAL_PHRASE), false, `${tpl.id}: 零强因果词`);
    assert.equal(questionnaireIssues(q).length, 0, `${tpl.id}: questionnaireIssues 必须为 0`);

    const rt = auditQuestionnaireRedTeam(q);
    assert.equal(
      rt.summary.blockers,
      0,
      `${tpl.id} 触发红队阻断项: ${JSON.stringify(rt.findings)}`,
    );
    assert.equal(
      rt.summary.warnings,
      0,
      `${tpl.id} 触发红队警告项: ${JSON.stringify(rt.findings)}`,
    );
    assert.equal(rt.summary.passedRules, 12);
  });
});

test('CI-FE-30.32 — searchReportForQa 与 applyCrossReferenceToContent 在国一全案上精准检索标红且幂等引证', async () => {
  const pack = await getSampleRichPack();
  const qa = searchReportForQa(pack.report, '三阶段分层抽样 游程检验 总体满意度', 5);
  assert.ok(qa.hits.length >= 2);
  assert.ok(qa.highlightTerms.length >= 1);
  for (const hit of qa.hits) {
    assert.doesNotMatch(hit.text, /\[\[(?:图|表|式|引):/u, '检索摘录须剥离内部交叉引用令牌');
    assert.doesNotMatch(hit.text, FORBIDDEN_BRACKETS_RE);
  }

  const candidate = {
    id: 'ref-ext-1',
    title: '社区老年助餐服务可及性与代际支持实证分析',
    authors: '林志远, 沈清秋',
    year: '2025',
    journal: '中国人口科学',
    keywords: ['助餐服务', '满意度', '代际支持'],
    claim: '补贴细则前置公示与复访倾向正向关联',
    url: 'https://example.org/paper/2025',
  };
  const matches = matchCrossReferences(pack.report.report, candidate, 3);
  assert.ok(matches.length >= 1);
  const firstApply = applyCrossReferenceToContent(pack.report, candidate, matches[0]);
  const secondApply = applyCrossReferenceToContent(firstApply.content, candidate, matches[0]);
  assert.equal(secondApply.refId, firstApply.refId, '同一文献重复插入须保持引用编号幂等');
  assert.equal(secondApply.content.references?.length, firstApply.content.references?.length);
});

test('CI-FE-30.33 — forgeNationalAwardRoadshowSlides + buildRoadshowDefenseOutlineMarkdown 联动生成 10 页结论先行与四段防守大纲', async () => {
  const pack = await getSampleRichPack();
  const slides = forgeNationalAwardRoadshowSlides(pack.report);
  assert.equal(slides.length, 10);

  const stageLabels = ROADSHOW_STAGE_BLUEPRINTS.map((s) => s.stageLabel);
  const md = buildRoadshowDefenseOutlineMarkdown(pack.report.title, slides, stageLabels);

  assert.match(md, /国赛总决赛 10 页路演结论先行与评委追问防守大纲/u);
  for (let i = 1; i <= 10; i++) {
    assert.match(md, new RegExp(`## 第 ${i} 页（`, 'u'), `必须包含第 ${i} 页章节大纲标题`);
  }
  for (const secLabel of DEFENSE_NOTE_SECTIONS) {
    const occurrences = [...md.matchAll(new RegExp(secLabel, 'gu'))].length;
    assert.ok(occurrences >= 10, `四段式防守标签“${secLabel}”须覆盖全部 10 页，实际=${occurrences}`);
  }
  assert.equal(md.includes(QA_SLASH_TOKEN), false);
  assert.doesNotMatch(md, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(md, /p\s*=\s*0?\.000\b/iu);

  // 验证空草稿与含脏 p=0.000 / 违禁括号备注的净化保护
  const dirtySlide = {
    ...createEditorContent().slides[0],
    title: '\u3010测试结论\u3011核心体验显著正向关联',
    notes: '预判评委追问：显著性 p=0.000 是否截断？',
  };
  const cleanedMd = buildRoadshowDefenseOutlineMarkdown('\u3010草稿\u3011', [dirtySlide], ['阶段一']);
  assert.doesNotMatch(cleanedMd, FORBIDDEN_BRACKETS_RE);
  assert.equal(cleanedMd.includes('p 值按原精度显示为 0.000'), true);
});

test('CI-FE-30.34 — QaDefenseStudio.tsx 与 studio-tools.ts 静态接线、无障碍及纯 LF 零污染门禁', () => {
  const studioToolsSrc = fs.readFileSync(new URL('../lib/agent/studio-tools.ts', import.meta.url), 'utf8');
  const qaStudioSrc = fs.readFileSync(new URL('../components/agent/studios/QaDefenseStudio.tsx', import.meta.url), 'utf8');
  const selfSrc = fs.readFileSync(new URL(import.meta.url), 'utf8');

  // 1) studio-tools.ts 静态卫生与动态导入锁
  assert.equal(studioToolsSrc.includes('\r\n'), false);
  assert.equal(studioToolsSrc.includes(QA_SLASH_TOKEN), false, 'studio-tools.ts 严禁残留 Q/A');
  assert.equal(studioToolsSrc.includes(LEGACY_SVG_WATERMARK), false, 'studio-tools.ts 严禁残留英文 SVG 水印');
  assert.equal(studioToolsSrc.includes(BANNED_CAUSAL_PHRASE), false, 'studio-tools.ts 严禁残留边际驱动强度');
  assert.doesNotMatch(studioToolsSrc, FORBIDDEN_BRACKETS_RE, 'studio-tools.ts 严禁包含未转义禁用括号');
  assert.match(studioToolsSrc, /await import\(['"]docx['"]\)/u, 'docx 必须保持按需异步加载');
  assert.equal(MAX_TEAM_MEMBERS, 6);
  assert.equal(IMAGE_PRICING_PLANS.length, 3);
  assert.doesNotMatch(JSON.stringify(IP_STRATEGY_BLUEPRINT), FORBIDDEN_BRACKETS_RE);

  // 2) QaDefenseStudio.tsx 接入 forgeNationalAwardRoadshowSlides 与一键导出 10 页路演防守大纲按钮
  assert.equal(qaStudioSrc.includes('\r\n'), false);
  assert.match(qaStudioSrc, /forgeNationalAwardRoadshowSlides/u);
  assert.match(qaStudioSrc, /ROADSHOW_STAGE_BLUEPRINTS/u);
  assert.match(qaStudioSrc, /buildRoadshowDefenseOutlineMarkdown/u);
  assert.match(qaStudioSrc, /导出 10 页路演防守大纲 \.md/u);
  assert.equal(qaStudioSrc.includes(QA_SLASH_TOKEN), false, 'QaDefenseStudio.tsx 严禁残留 Q/A');
  assert.doesNotMatch(qaStudioSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(qaStudioSrc, /#[0-9a-fA-F]{6}\b/u, 'QaDefenseStudio.tsx 严禁出现裸十六进制色值');

  // 3) 本护栏源码纯 LF、零禁用括号字面量、零裸色值、零焦点测试锁定陷阱
  assert.equal(selfSrc.includes('\r\n'), false);
  assert.doesNotMatch(selfSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(selfSrc, /#[0-9a-fA-F]{6}\b/u);
  const focusToken = ['.', 'on', 'ly'].join('');
  assert.equal(selfSrc.includes(focusToken), false);
});

const collectTreeNodes = (node) =>
  !node || typeof node !== 'object'
    ? []
    : Array.isArray(node)
      ? node.flatMap(collectTreeNodes)
      : [node, ...collectTreeNodes(node.props?.children)];

const extractNodeText = (node) =>
  node == null
    ? ''
    : Array.isArray(node)
      ? node.map(extractNodeText).join('')
      : typeof node === 'object'
        ? extractNodeText(node.props?.children)
        : String(node);

const depsMatch = (a, b) =>
  Boolean(a && b && a.length === b.length && a.every((val, idx) => Object.is(val, b[idx])));

const flushAsync = async () => {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
};

function createMinimalReactHooks() {
  const cells = [];
  let cursor = 0;
  let pendingEffects = [];
  let dirty = false;
  const hooks = {
    Fragment: 'Fragment',
    resetCursor() {
      cursor = 0;
    },
    consumeDirty() {
      const was = dirty;
      dirty = false;
      return was;
    },
    drainEffects() {
      const list = pendingEffects;
      pendingEffects = [];
      list.forEach((fn) => fn());
      return list.length;
    },
    useState(initial) {
      const idx = cursor++;
      if (!(idx in cells)) {
        cells[idx] = { value: typeof initial === 'function' ? initial() : initial };
      }
      return [
        cells[idx].value,
        (next) => {
          const resolved = typeof next === 'function' ? next(cells[idx].value) : next;
          if (!Object.is(resolved, cells[idx].value)) {
            cells[idx].value = resolved;
            dirty = true;
          }
        },
      ];
    },
    useRef(initial) {
      const idx = cursor++;
      return (cells[idx] ??= { current: initial });
    },
    useMemo(factory, deps) {
      const idx = cursor++;
      if (!cells[idx] || !depsMatch(cells[idx].deps, deps)) {
        cells[idx] = { value: factory(), deps };
      }
      return cells[idx].value;
    },
    useCallback(fn, deps) {
      return hooks.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const idx = cursor++;
      if (!cells[idx] || !depsMatch(cells[idx].deps, deps)) {
        const prev = cells[idx];
        cells[idx] = { deps };
        pendingEffects.push(() => {
          prev?.cleanup?.();
          cells[idx].cleanup = fn();
        });
      }
    },
    useLayoutEffect() {
      cursor++;
    },
  };
  return hooks;
}

function mountQaDefenseStudio(initialProps, options = {}) {
  let currentProps = initialProps;
  const hooks = createMinimalReactHooks();
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const downloads = [];
  const clipboardWrites = [];
  let briefLoadCount = 0;
  let rehearsalLoadCount = 0;

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './Studio.module.css': stylesProxy,
    '@/lib/editor-model': editorModel,
    '@/lib/agent/studio-tools': studioToolsMod,
    '@/lib/agent/numeric-verifier': numericVerifier,
    '@/lib/defense-training': defenseTraining,
    '@/lib/slide-deck-forger': slideForgerMod,
    '@/data/zhengda-corpus-2015-2027': corpusData,
  };

  const rawSource = fs.readFileSync(
    new URL('../components/agent/studios/QaDefenseStudio.tsx', import.meta.url),
    'utf8',
  );
  const compiled = ts.transpileModule(rawSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const navigatorStub =
    options.disableClipboard === true
      ? {}
      : {
          clipboard: {
            writeText: async (txt) => {
              clipboardWrites.push(String(txt));
            },
          },
        };

  const exportsObj = {};
  vm.runInNewContext(compiled, {
    exports: exportsObj,
    require: (spec) => {
      if (spec === '@/lib/executive-policy-brief') {
        briefLoadCount += 1;
        return { __esModule: true, ...executiveBriefMod };
      }
      if (spec === '@/lib/defense-rehearsal-simulator') {
        rehearsalLoadCount += 1;
        return { __esModule: true, ...defenseRehearsalMod };
      }
      assert.ok(spec in mocks, `Unmocked dependency in QaDefenseStudio VM: ${spec}`);
      return mocks[spec];
    },
    Blob,
    Date,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
    navigator: navigatorStub,
    setTimeout: () => 1,
    clearTimeout: () => {},
    URL: {
      createObjectURL: () => 'blob:qa-defense-test',
      revokeObjectURL: () => {},
    },
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
    fetch:
      options.fetchImpl ??
      (async () => {
        throw new Error('offline-local-fallback');
      }),
  });

  const Component = exportsObj.default;
  let tree = null;
  function render(overrideProps) {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    hooks.resetCursor();
    const rawTree = Component(currentProps);
    const resolveCustomNodes = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(resolveCustomNodes);
      if (typeof n.type === 'function') return resolveCustomNodes(n.type(n.props));
      if (n.props?.children !== undefined) {
        return { ...n, props: { ...n.props, children: resolveCustomNodes(n.props.children) } };
      }
      return n;
    };
    tree = resolveCustomNodes(rawTree);
    return tree;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      const ran = hooks.drainEffects();
      await flushAsync();
      const wasDirty = hooks.consumeDirty();
      if (!ran && !wasDirty) break;
      render();
    }
    return tree;
  }

  render();
  return {
    exports: exportsObj,
    render,
    settle,
    getTree: () => tree,
    allNodes: () => collectTreeNodes(tree),
    getBriefLoadCount: () => briefLoadCount,
    getRehearsalLoadCount: () => rehearsalLoadCount,
    downloads,
    clipboardWrites,
  };
}

function loadQualityStudioVm(options = {}) {
  const hooks = createMinimalReactHooks();
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const downloads = [];
  let bundleLoadCount = 0;
  let rehearsalLoadCount = 0;

  const bundleModule = {
    __esModule: true,
    buildCompetitionSubmissionZip:
      options.buildZipImpl ??
      (async (content) => ({
        zipBlob: new Blob(['PK\x03\x04mock-zip'], { type: 'application/zip' }),
        zipFilename: `${content.title || '参赛报告'}_第十七届国赛双卷四件套交付包.zip`,
      })),
  };

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './QualityStudio.module.css': stylesProxy,
    '@/lib/editor-model': editorModel,
    '@/lib/report-blueprint': {
      blueprintNode: () => ({ title: '实证分析' }),
      insertBeforeBackMatter: (sections, next) => [...sections, next],
    },
    '@/lib/report-format': reportFormat,
    '@/lib/report-placement': {
      ADVANCED_NODES: {},
      ADVANCED_PLACEMENT: '高级方法专属定位',
      METHOD_LABELS: { regression: '多元回归' },
      defaultColumn: () => 1,
      placeResult: (content) => ({ content, sectionId: content.report[0]?.id ?? 's-1', blocks: [], created: [] }),
      sectionForNode: (content) => content.report[0],
      suggestedExhibits: () => ['table'],
      suggestedNode: () => 'findings',
    },
    '@/lib/research-quality': researchQuality,
    '@/lib/quality-layouts': {
      QUALITY_LAYOUT_LABELS: {
        cover: '封面',
        problem: '问题',
        chart: '图表',
        comparison: '对比',
        segments: '分群',
        insight: '洞察',
        action: '行动',
        closing: '总结',
      },
      composeQualitySlide: (slide) => slide,
      withQuality: (content) => ({
        ...content,
        quality: content.quality ?? { version: 1, results: [], findings: [] },
      }),
    },
    '@/lib/vector-assets': {
      VECTOR_ASSETS: [{ id: 'vec-1', title: '箭头' }],
      getVectorAsset: () => '<svg viewBox="0 0 10 10"></svg>',
    },
    './VosviewerDownload': {
      __esModule: true,
      default: ({ result }) => jsx('button', { type: 'button', 'data-result': result.id, children: '导出 VOSviewer 网络文件' }),
    },
    './ReportPptCoverage': {
      __esModule: true,
      default: function ReportPptCoverageStub() {
        return null;
      },
    },
    '@/lib/report-numbering': reportNumbering,
    '@/lib/omml': { texProblem: () => '' },
    '../math/Tex': {
      Formula: function FormulaStub() {
        return null;
      },
    },
    './ReportFigureStudio': {
      __esModule: true,
      default: function ReportFigureStudioStub() {
        return null;
      },
    },
    '@/lib/report-figure': {
      defaultProjectVisualStyle: () => ({}),
      figureFor: () => null,
      reportFigureSVG: () => '<svg viewBox="0 0 10 10"></svg>',
    },
    '@/lib/method-figures': {
      canChart: () => true,
      carriesFigure: () => false,
    },
    './PaperBlocks': {
      Figure: function FigureStub() {
        return null;
      },
    },
  };

  mocks['@/lib/page-art-schema'] = pageArtMod;
  mocks['@/lib/page-art'] = pageArtMod;
  mocks['@/lib/figure-palette'] = figurePaletteMod;
  mocks['./AmosDiagramDownload'] = loadEditorComponent('AmosDiagramDownload', mocks);
  mocks['./NativeSemImageInput'] = loadEditorComponent('NativeSemImageInput', mocks);

  const rawSource = fs.readFileSync(
    new URL('../components/editors/QualityStudio.tsx', import.meta.url),
    'utf8',
  );
  const compiled = ts.transpileModule(rawSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const exportsObj = {};
  vm.runInNewContext(compiled, {
    exports: exportsObj,
    require: (spec) => {
      if (spec === '@/lib/competition-submission-bundle') {
        bundleLoadCount += 1;
        return bundleModule;
      }
      if (spec === '@/lib/defense-rehearsal-simulator') {
        rehearsalLoadCount += 1;
        return { __esModule: true, ...defenseRehearsalMod };
      }
      assert.ok(spec in mocks, `Unmocked dependency in QualityStudio VM: ${spec}`);
      return mocks[spec];
    },
    Blob,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Promise,
    console,
    crypto: { randomUUID: () => 'quality-uuid-1' },
    navigator: { clipboard: { writeText: async () => {} } },
    setTimeout: () => 1,
    clearTimeout: () => {},
    URL: {
      createObjectURL: () => 'blob:submission-bundle-zip',
      revokeObjectURL: () => {},
    },
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
  });

  let currentProps = null;
  let tree = null;
  function mount(props) {
    currentProps = props;
    return render();
  }
  function render(overrideProps) {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    hooks.resetCursor();
    const rawTree = exportsObj.default(currentProps);
    const resolveCustomNodes = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(resolveCustomNodes);
      if (typeof n.type === 'function') return resolveCustomNodes(n.type(n.props));
      if (n.props?.children !== undefined) {
        return { ...n, props: { ...n.props, children: resolveCustomNodes(n.props.children) } };
      }
      return n;
    };
    tree = resolveCustomNodes(rawTree);
    return tree;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      const ran = hooks.drainEffects();
      await flushAsync();
      const wasDirty = hooks.consumeDirty();
      if (!ran && !wasDirty) break;
      render();
    }
    return tree;
  }

  return {
    exports: exportsObj,
    summarizeDualVolumeSubmissionReadiness: exportsObj.summarizeDualVolumeSubmissionReadiness,
    evaluateSlidePaceQuick: exportsObj.evaluateSlidePaceQuick,
    mount,
    render,
    settle,
    getTree: () => tree,
    allNodes: () => collectTreeNodes(tree),
    getBundleLoadCount: () => bundleLoadCount,
    getRehearsalLoadCount: () => rehearsalLoadCount,
    downloads,
  };
}

test('CI-FE-30.35 — defense-training.ts 冻结 4 项高危问辩口径规则码、3 项谨慎提示规则码与纯中文修复目录', () => {
  assert.deepEqual(REBUTTAL_RISK_RULE_CODES, [
    'causal_overreach',
    'or_as_probability_multiple',
    'unweighted_convenience_extrapolation',
    'nonsignificant_variable_endorsement',
  ]);
  assert.deepEqual(REBUTTAL_CAUTION_RULE_CODES, [
    'undocumented_evidence_state',
    'statistical_single_metric_caution',
    'sampling_representativeness_caution',
  ]);
  assert.equal(Object.isFrozen(REBUTTAL_RISK_RULE_CODES), true);
  assert.equal(Object.isFrozen(REBUTTAL_CAUTION_RULE_CODES), true);
  assert.equal(Object.isFrozen(REBUTTAL_RISK_CATALOG), true);

  for (const code of REBUTTAL_RISK_RULE_CODES) {
    const spec = REBUTTAL_RISK_CATALOG[code];
    assert.ok(spec, `缺失 ${code} 目录定义`);
    assert.equal(spec.code, code);
    assert.equal(spec.severity, 'error');
    assert.ok(spec.title.length >= 8);
    assert.ok(spec.remediation.length >= 24);
    assert.doesNotMatch(spec.title, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(spec.remediation, FORBIDDEN_BRACKETS_RE);
    assert.equal(spec.remediation.includes(QA_SLASH_TOKEN), false);
  }
});

test('CI-FE-30.36 — reviewDefenseDraft 精准拦截第 4 项高危红线 nonsignificant_variable_endorsement（多话术变体与自定义 cardId）', () => {
  const variants = [
    '尽管性别差异检验 p = 0.42 不显著，仍将其列为核心改进重点追加预算。',
    '门店绿植装饰维度 p >= 0.05 未达显著，但我们依然作为首要优化抓手大规模投入。',
    '背景音乐感知的 95% 置信区间跨零，团队决定强行背书并追加补贴推广。',
  ];

  for (const [idx, answer] of variants.entries()) {
    const cid = `card-nonsig-${idx + 1}`;
    const res = reviewDefenseDraft(
      {
        ...EMPTY_DEFENSE_DRAFT,
        evidenceState: 'documented',
        answer,
        evidence: '第五章表 5-3 多元回归参数表。',
        boundary: '限定于有效受访样本范围。',
        nextStep: '复核显著触点弹性排序。',
        owner: '统计建模成员主答',
      },
      cid,
    );
    assert.equal(res.clean, false, `变体 ${idx + 1} 必须被拦截: ${answer}`);
    assert.equal(res.errorCodes.includes('nonsignificant_variable_endorsement'), true);
    const hit = res.risks.find((r) => r.code === 'nonsignificant_variable_endorsement');
    assert.ok(hit);
    assert.equal(hit.cardId, cid);
    assert.equal(hit.severity, 'error');
    assert.deepEqual(hit.fields, ['直接回应']);
    assert.match(hit.message, /不显著（p >= 0\.05）的变量强行背书为核心改进靶点/u);
  }
});

test('CI-FE-30.37 — reviewDefenseDraft 拦截跨字段拆分的非显著变量强行背书（证据字段写不显著 + 下一步字段写继续重点投入）', () => {
  const res = reviewDefenseDraft({
    ...EMPTY_DEFENSE_DRAFT,
    evidenceState: 'documented',
    answer: '关于宣传海报配色的作用，我们汇报了完整回归估计表。',
    evidence: '第四章表 4-4 显示海报配色系数 p = 0.31 尚不显著。',
    boundary: '结论仅覆盖受访高校样本。',
    nextStep: '下一阶段仍继续重点投入预算改造海报配色体系。',
    owner: '对策组主答',
  });
  assert.equal(res.clean, false);
  assert.equal(res.errorCodes.includes('nonsignificant_variable_endorsement'), true);
  const hit = res.risks.find((r) => r.code === 'nonsignificant_variable_endorsement');
  assert.ok(hit);
  assert.ok(hit.fields.includes('证据定位'));
  assert.ok(hit.fields.includes('下一步核验或修复'));
});

test('CI-FE-30.38 — reviewDefenseDraft 对非显著项克制剔除话术、完全中介机制阐述及主答分工字段严格零误报', () => {
  const cleanRes = reviewDefenseDraft({
    ...EMPTY_DEFENSE_DRAFT,
    evidenceState: 'documented',
    answer: '横截面回归系数不等于导致因果效应，优势比 OR 并非概率翻倍，便利样本不能直接外推总体；对 p = 0.38 不显著项不予追加预算并剔除出核心改造范围。',
    evidence: '第四章表 4-2 与第六章表 6-1 资源配置矩阵。',
    boundary: '直接效应未达显著系因信任感知发挥完全中介传导作用，不强行配置独立补贴。',
    nextStep: '聚焦统计显著的高弹性触点开展四周小样本试点。',
    owner: '由曾复盘 p = 0.45 不显著强行背书案例的方法负责人主答',
  });
  assert.deepEqual(cleanRes.missing, []);
  assert.deepEqual(cleanRes.errorCodes, []);
  assert.deepEqual(cleanRes.warnings, []);
  assert.equal(cleanRes.clean, true);
});

test('CI-FE-30.39 — auditDefenseRebuttalRisks 兼容 QaDefenseItem 列表、字符串数组与键值映射并精确聚合风险计数', () => {
  const qaItems = [
    {
      ...sampleDefenseItems()[0],
      id: 'qa-risk-1',
      answerDraft: '由于餐品温度直接驱动复购提升，我们将样本占比直接外推全市市场份额。',
    },
    {
      ...sampleDefenseItems()[1],
      id: 'qa-clean-2',
    },
  ];
  const auditFromQa = auditDefenseRebuttalRisks(qaItems);
  assert.equal(auditFromQa.schema, 'defense-rebuttal-audit/v1');
  assert.equal(auditFromQa.totalReviewed, 2);
  assert.equal(auditFromQa.clean, false);
  assert.equal(auditFromQa.passed, false);
  assert.equal(auditFromQa.status, 'risk_detected');
  assert.equal(auditFromQa.riskCountsByCode.causal_overreach, 1);
  assert.equal(auditFromQa.riskCountsByCode.unweighted_convenience_extrapolation, 1);
  assert.equal(auditFromQa.riskCountsByCode.nonsignificant_variable_endorsement, 0);

  const auditFromMap = auditDefenseRebuttalRisks({
    c1: '优势比 OR = 2.6 说明复购概率是参照组的 2.6 倍。',
    c2: '餐具外观 p = 0.29 不显著，但仍作为核心改进靶点大力投入。',
  });
  assert.equal(auditFromMap.totalReviewed, 2);
  assert.equal(auditFromMap.errorCount, 2);
  assert.deepEqual(auditFromMap.errorCodes, [
    'or_as_probability_multiple',
    'nonsignificant_variable_endorsement',
  ]);
});

test('CI-FE-30.40 — auditDefenseRebuttalRisks 四项高危口径红线同批全量命中与修复目录完备映射', () => {
  const batch = auditDefenseRebuttalRisks({
    entries: [
      { id: 'r1', answerDraft: '横截面模型证明补贴直接驱动满意度增长。' },
      { id: 'r2', answerDraft: '二元模型优势比 OR=3.1 意味着留存概率提高 3.1 倍。' },
      { id: 'r3', answerDraft: '线上便利样本占比直接外推全国总体市场规模。' },
      { id: 'r4', answerDraft: '门头灯光检验 p = 0.51 不显著，仍列为核心改进重点追加预算。' },
    ],
  });
  assert.equal(batch.errorCount, 4);
  assert.deepEqual(batch.errorCodes, [...REBUTTAL_RISK_RULE_CODES]);
  for (const code of REBUTTAL_RISK_RULE_CODES) {
    assert.equal(batch.riskCountsByCode[code], 1);
  }
});

test('CI-FE-30.41 — QaDefenseStudio.tsx 真实挂载：检索生成合规卡片显示“口径防偏 4/4 通过”，篡改非显著背书后实时弹出高危拦截', async () => {
  const pack = await getSampleRichPack();
  const highlighted = [];
  const jumped = [];
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: (terms) => highlighted.push(terms),
    onJumpToSection: (secId) => jumped.push(secId),
  });

  const findStatusBadge = () =>
    studio.allNodes().find((n) => n.props?.['aria-label'] === '问辩口径四项高危防偏状态');
  assert.equal(extractNodeText(findStatusBadge()), '口径防偏 4/4 通过');

  // 点击“全文检索并标红注释”生成首张问辩卡片
  const lookupBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('全文检索并标红注释'));
  assert.ok(lookupBtn, '应渲染全文检索并标红注释按钮');
  lookupBtn.props.onClick();
  studio.render();

  assert.ok(highlighted.length >= 1);
  assert.equal(extractNodeText(findStatusBadge()), '口径防偏 4/4 通过');
  assert.equal(
    studio.allNodes().some((n) => n.props?.['aria-label'] === '问辩应答口径高危拦截提示'),
    false,
  );

  // 将第 1 题现场回答口径修改为非显著变量强行背书话术
  const draftTextarea = studio
    .allNodes()
    .find((n) => n.type === 'textarea' && n.props?.['aria-label'] === '第 1 题现场回答口径');
  assert.ok(draftTextarea, '应渲染第 1 题现场回答口径编辑框');
  draftTextarea.props.onChange({
    target: {
      value: '尽管门头招牌美观度 p = 0.44 不显著，我们仍将其作为核心改进重点追加预算。',
    },
  });
  studio.render();

  assert.equal(extractNodeText(findStatusBadge()), '口径高危风险 1 项');
  const topBanner = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '问辩应答口径高危拦截提示');
  assert.ok(topBanner, '检出高危问辩话术后必须渲染顶部高危拦截横幅');
  assert.match(extractNodeText(topBanner), /非显著变量强行背书为核心改进靶点/u);
});

test('CI-FE-30.42 — QaDefenseStudio.tsx 离线“一键提交前质量预检”自动并入问辩口径高危阻断项并阻断准入', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });

  const lookupBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('全文检索并标红注释'));
  lookupBtn.props.onClick();
  studio.render();

  const draftTextarea = studio
    .allNodes()
    .find((n) => n.type === 'textarea' && n.props?.['aria-label'] === '第 1 题现场回答口径');
  draftTextarea.props.onChange({
    target: {
      value: '二元回归优势比 OR = 2.50 说明留存概率是参照组的 2.5 倍，且对 p = 0.39 不显著项仍继续重点投入预算。',
    },
  });
  studio.render();

  const preflightBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('一键提交前质量预检'));
  assert.ok(preflightBtn, '应渲染一键提交前质量预检按钮');
  preflightBtn.props.onClick();
  await flushAsync();
  studio.render();

  const preflightRegion = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '提交前质量预检');
  const regionText = extractNodeText(preflightRegion);
  assert.match(regionText, /存在阻塞项/u);
  assert.match(regionText, /优势比误读为发生概率倍数/u);
  assert.match(regionText, /非显著变量强行背书为核心改进靶点/u);
});

test('CI-FE-30.43 — summarizeDualVolumeSubmissionReadiness 在国一全案上精准切分正本卷（<= 65 页）与独立附录卷并点亮四件套', async () => {
  const pack = await getSampleRichPack();
  const vmQuality = loadQualityStudioVm();
  const readiness = vmQuality.summarizeDualVolumeSubmissionReadiness(pack.report);

  assert.equal(readiness.mainPageLimit, 65);
  assert.equal(readiness.mainWithinLimit, true);
  assert.ok(readiness.mainSectionCount >= 8);
  assert.ok(readiness.mainEstimatedPages >= 8 && readiness.mainEstimatedPages <= 65);
  assert.ok(readiness.appendixSectionCount >= 4, '国一全案须识别独立附录章节');
  assert.equal(readiness.slideCount, 10);
  assert.equal(readiness.deliverables.length, 4);
  assert.deepEqual(
    Array.from(readiness.deliverables, (d) => d.fileName),
    [
      '01_参赛调查报告正本卷.docx',
      '02_独立附录与可复现材料卷.docx',
      '03_总决赛10页路演答辩稿.pptx',
      '04_评委追问防守手卡与合规自检清单.md',
    ],
  );
  assert.equal(readiness.readyCount, 4);
  assert.equal(readiness.overallReady, true);
  assert.equal(readiness.statusLabel, '双卷四件套已就绪');
});

test('CI-FE-30.44 — summarizeDualVolumeSubmissionReadiness 严守正本 65 页红线且附录扩容绝不虚增正本预估页数', () => {
  const vmQuality = loadQualityStudioVm();
  const base = createEditorContent();
  base.report = [
    { id: 's-abstract', title: '摘要', body: '研究摘要内容。'.repeat(60), source: '', blocks: [] },
    { id: 's-intro', title: '一、导论', body: '问题背景阐述。'.repeat(120), source: '', blocks: [] },
    { id: 's-method', title: '二、调查设计', body: '分层抽样方案。'.repeat(120), source: '', blocks: [] },
    { id: 's-appendix-raw', title: '附录一 调查问卷原件', body: '问卷题项。'.repeat(80), source: '', blocks: [] },
  ];

  const baseline = vmQuality.summarizeDualVolumeSubmissionReadiness(base);
  assert.equal(baseline.mainWithinLimit, true);
  assert.equal(baseline.appendixSectionCount, 1);

  // 向附录卷追加超长清洗台账，正本预估页数必须保持恒定不变
  const withHugeAppendix = {
    ...base,
    report: [
      ...base.report,
      {
        id: 's-appendix-audit',
        title: '附录二 原始编码字典与稳健性检验全表',
        body: '附录可复现详表记录。'.repeat(4000),
        source: '',
        blocks: [],
      },
    ],
  };
  const afterAppendix = vmQuality.summarizeDualVolumeSubmissionReadiness(withHugeAppendix);
  assert.equal(afterAppendix.mainEstimatedPages, baseline.mainEstimatedPages, '附录扩容不得计入正本页数预算');
  assert.ok(afterAppendix.appendixEstimatedPages > baseline.appendixEstimatedPages);

  // 向正本卷注入超 65 页体量文本，必须触发“正本超 65 页红线”告警
  const bloatedMain = {
    ...base,
    report: [
      ...base.report,
      {
        id: 's-huge-main',
        title: '三、冗长未分流正文',
        body: '这是一段应当分流至独立附录卷的超长推导记录。'.repeat(3500),
        source: '',
        blocks: [],
      },
    ],
  };
  const overLimit = vmQuality.summarizeDualVolumeSubmissionReadiness(bloatedMain);
  assert.ok(overLimit.mainEstimatedPages > 65);
  assert.equal(overLimit.mainWithinLimit, false);
  assert.equal(overLimit.overallReady, false);
  assert.equal(overLimit.statusLabel, '正本超 65 页红线');
});

test('CI-FE-30.45 — QualityStudio.tsx 与 defense-training.ts 静态懒加载边界、纯 LF 与零禁用符号门禁', () => {
  const qualitySrc = fs.readFileSync(
    new URL('../components/editors/QualityStudio.tsx', import.meta.url),
    'utf8',
  );
  const defenseSrc = fs.readFileSync(
    new URL('../lib/defense-training.ts', import.meta.url),
    'utf8',
  );

  assert.equal(qualitySrc.includes('\r\n'), false);
  assert.equal(defenseSrc.includes('\r\n'), false);
  assert.doesNotMatch(qualitySrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(defenseSrc, FORBIDDEN_BRACKETS_RE);
  assert.equal(qualitySrc.includes(QA_SLASH_TOKEN), false);
  assert.equal(defenseSrc.includes(QA_SLASH_TOKEN), false);
  assert.doesNotMatch(defenseSrc, /#[0-9a-fA-F]{6}\b/u);

  // 严禁顶层静态同步导入 competition-submission-bundle，必须仅在点击下载时动态 await import
  assert.doesNotMatch(
    qualitySrc,
    /^\s*import\s+[^;]*competition-submission-bundle/mu,
    'QualityStudio.tsx 严禁顶层静态导入双卷打包器，以免膨胀首屏共享体积',
  );
  assert.match(qualitySrc, /await import\(['"]@\/lib\/competition-submission-bundle['"]\)/u);
  assert.match(qualitySrc, /第十七届双卷页数分流与四件套交付就绪度/u);
});

test('CI-FE-30.46 — QualityStudio.tsx 真实挂载：首屏 0 次同步加载双卷包、超限自动展开且点击按需触发 .zip 下载', async () => {
  const pack = await getSampleRichPack();
  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({ content: pack.report, onChange: () => true });

  // 首屏挂载必须 0 次触发 competition-submission-bundle 模块加载
  assert.equal(vmQuality.getBundleLoadCount(), 0);

  const detailsNode = vmQuality
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '第十七届双卷页数分流与四件套交付就绪度');
  assert.ok(detailsNode, '应挂载第十七届双卷页数分流与四件套交付就绪度折叠区');
  assert.equal(detailsNode.props.open, false, '正本未超 65 页时默认折叠不打断工作流');
  assert.match(extractNodeText(detailsNode), /双卷四件套已就绪/u);

  const zipBtn = vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('下载第十七届双卷四件套 (.zip)'));
  assert.ok(zipBtn, '应渲染一键下载双卷四件套 (.zip) 按钮');

  zipBtn.props.onClick();
  await flushAsync();
  vmQuality.render();

  assert.equal(vmQuality.getBundleLoadCount(), 1, '点击下载后才按需动态加载一次打包器');
  assert.equal(vmQuality.downloads.length, 1);
  assert.match(vmQuality.downloads[0].download, /\.zip$/u);
  const statusNotices = vmQuality
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusNotices, /已打包下载/u);
});

test('CI-FE-30.47 — QualityStudio.tsx 打包异常优雅降级：捕获拒绝并展示纯中文错误提示且释放忙碌锁', async () => {
  const pack = await getSampleRichPack();
  const vmFailing = loadQualityStudioVm({
    buildZipImpl: async () => {
      throw new Error('模拟双卷流式归档中断：附录图表资源暂不可读。');
    },
  });
  vmFailing.mount({ content: pack.report, onChange: () => true });

  const zipBtn = vmFailing
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('下载第十七届双卷四件套 (.zip)'));
  zipBtn.props.onClick();
  await flushAsync();
  vmFailing.render();

  assert.equal(vmFailing.downloads.length, 0);
  const zipBtnAfter = vmFailing
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('下载第十七届双卷四件套 (.zip)'));
  assert.ok(zipBtnAfter, '异常后按钮文案与可用状态必须立即恢复');
  assert.equal(zipBtnAfter.props.disabled, false);

  const errorBanner = vmFailing
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(errorBanner, /模拟双卷流式归档中断/u);
});

test('CI-FE-30.48 — CI-FE-30 护栏规模与零跳过自检门禁（累计 >= 216 项独立测试且零跳过标记）', () => {
  const selfSrc = fs.readFileSync(new URL(import.meta.url), 'utf8');
  const directTopLevelTests = [...selfSrc.matchAll(/^\s*test\(\s*['"`]CI-FE-30\./gmu)].length;
  // 17 项模板循环（15..31） + 11 组四大旗舰循环（68..71, 93..96, 109..112, 119..122, 133..136, 145..148, 156..159, 160..163, 180..183, 184..187, 205..208 = 44 项） + 159 项直接声明 = 220 项独立测试
  const totalTests =
    directTopLevelTests + SURVEY_17_CATEGORY_TEMPLATES.length + 4 * 11;
  assert.ok(totalTests >= 216, `CI-FE-30 测试总数须 >= 216，当前统计=${totalTests}`);

  const skipToken = ['test', '.', 'sk', 'ip'].join('');
  const todoToken = ['test', '.', 'to', 'do'].join('');
  assert.equal(selfSrc.includes(skipToken), false);
  assert.equal(selfSrc.includes(todoToken), false);
});

function loadSteeringAnnotationVm(options = {}) {
  const hooks = createMinimalReactHooks();
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const downloads = [];
  const clipboardWrites = [];
  const fetchCalls = [];
  let complianceLoadCount = 0;
  let fdrTriLoadCount = 0;
  let pageBudgetLoadCount = 0;
  let citationLoadCount = 0;

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    './Studio.module.css': stylesProxy,
    '@/lib/editor-model': editorModel,
    '@/lib/prose-mother-insight-auditor': motherAuditorMod,
    '@/lib/report-blueprint': reportBlueprint,
    '@/data/zhengda-empirical-anatomy': anatomyData,
    '@/lib/agent/interview-corpus-deai': deaiMod,
  };

  const rawSource = fs.readFileSync(
    new URL('../components/agent/studios/SteeringAnnotationStudio.tsx', import.meta.url),
    'utf8',
  );
  const compiled = ts.transpileModule(rawSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const navigatorStub =
    options.disableClipboard === true
      ? {}
      : {
          clipboard: {
            writeText: async (txt) => {
              clipboardWrites.push(String(txt));
            },
          },
        };

  const exportsObj = {};
  vm.runInNewContext(compiled, {
    exports: exportsObj,
    require: (spec) => {
      if (spec === '@/lib/blind-and-ai-compliance-ledger') {
        complianceLoadCount += 1;
        return { __esModule: true, ...blindComplianceMod };
      }
      if (spec === '@/lib/page-budget-and-density-planner') {
        pageBudgetLoadCount += 1;
        return { __esModule: true, ...pageBudgetMod };
      }
      if (spec === '@/lib/citation-provenance-ledger') {
        citationLoadCount += 1;
        return { __esModule: true, ...citationLedgerMod };
      }
      assert.ok(spec in mocks, `Unmocked dependency in SteeringAnnotationStudio VM: ${spec}`);
      return mocks[spec];
    },
    Blob,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
    crypto,
    navigator: navigatorStub,
    fetch: async (url, init) => {
      fetchCalls.push({ url: String(url), init: init ?? {} });
      if (typeof options.fetchImpl === 'function') {
        return options.fetchImpl(url, init);
      }
      throw new Error('offline_default_steering_vm');
    },
    setTimeout: () => 1,
    clearTimeout: () => {},
    URL: {
      createObjectURL: () => 'blob:steering-compliance-ledger',
      revokeObjectURL: () => {},
    },
    document: {
      documentElement: { dataset: {} },
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
    window: { addEventListener() {}, removeEventListener() {} },
  });

  let currentProps = null;
  let tree = null;
  function render(overrideProps) {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    hooks.resetCursor();
    const rawTree = exportsObj.default(currentProps);
    const resolveCustomNodes = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(resolveCustomNodes);
      if (typeof n.type === 'function') return resolveCustomNodes(n.type(n.props));
      if (n.props?.children !== undefined) {
        return { ...n, props: { ...n.props, children: resolveCustomNodes(n.props.children) } };
      }
      return n;
    };
    tree = resolveCustomNodes(rawTree);
    return tree;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      const ran = hooks.drainEffects();
      await flushAsync();
      const wasDirty = hooks.consumeDirty();
      if (!ran && !wasDirty) break;
      render();
    }
    return tree;
  }

  return {
    exports: exportsObj,
    auditActionExaggeratedRoi: exportsObj.auditActionExaggeratedRoi,
    mount(props) {
      currentProps = props;
      return render();
    },
    render,
    settle,
    allNodes: () => collectTreeNodes(tree),
    getComplianceLoadCount: () => complianceLoadCount,
    getFdrTriLoadCount: () => fdrTriLoadCount,
    getPageBudgetLoadCount: () => pageBudgetLoadCount,
    getCitationLoadCount: () => citationLoadCount,
    downloads,
    clipboardWrites,
    fetchCalls,
  };
}

function mountSubmissionPreflightVm(initialProps = { standalone: true }, options = {}) {
  let currentProps = initialProps;
  const hooks = createMinimalReactHooks();
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const downloads = [];
  const clipboardWrites = [];
  const fetchCalls = [];
  let complianceLoadCount = 0;
  let fdrTriLoadCount = 0;
  let consistencyLoadCount = 0;
  let pageBudgetLoadCount = 0;
  let citationLoadCount = 0;

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'next/link': {
      __esModule: true,
      default: function LinkStub(props) {
        return jsx('a', props);
      },
    },
    '../hosted/HostedSession': {
      useHostedSession() {
        return {
          loading: false,
          identityEpoch: 0,
          session: { authenticated: true, csrfToken: 'csrf-preflight-test' },
        };
      },
    },
    '../workbench/shell-kit': {
      useThemePreference() {
        return 'light';
      },
      ThemeToggle() {
        return jsx('button', { type: 'button', children: '切换主题' });
      },
    },
    '../../lib/submission-preflight-schema': submissionPreflightSchemaMod,
    '../../lib/preflight-upload': preflightUploadMod,
    './SubmissionPreflight.module.css': stylesProxy,
  };

  const preflightUrl = new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url);
  const rawSource = fs.readFileSync(preflightUrl, 'utf8');
  const compiled = ts
    .transpileModule(rawSource, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    })
    .outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(preflightUrl.href));

  const navigatorStub =
    options.disableClipboard === true
      ? {}
      : {
          clipboard: {
            writeText: async (txt) => {
              clipboardWrites.push(String(txt));
            },
          },
        };

  const NativeURL = URL;
  const URLStub = Object.assign(
    function CustomURL(input, base) {
      return new NativeURL(input, base);
    },
    {
      createObjectURL: () => 'blob:preflight-compliance-ledger',
      revokeObjectURL: () => {},
    },
  );

  const exportsObj = {};
  vm.runInNewContext(compiled, {
    exports: exportsObj,
    require: (spec) => {
      if (spec === '@/lib/blind-and-ai-compliance-ledger') {
        complianceLoadCount += 1;
        return { __esModule: true, ...blindComplianceMod };
      }
      if (spec === '@/lib/fdr-and-triangulation-weaver') {
        fdrTriLoadCount += 1;
        return { __esModule: true, ...fdrTriangulationMod };
      }
      if (spec === '@/lib/cross-chapter-consistency-ledger') {
        consistencyLoadCount += 1;
        return { __esModule: true, ...crossConsistencyMod };
      }
      if (spec === '@/lib/page-budget-and-density-planner') {
        pageBudgetLoadCount += 1;
        return { __esModule: true, ...pageBudgetMod };
      }
      if (spec === '@/lib/citation-provenance-ledger') {
        citationLoadCount += 1;
        return { __esModule: true, ...citationLedgerMod };
      }
      assert.ok(spec in mocks, `Unmocked dependency in SubmissionPreflight VM: ${spec}`);
      return mocks[spec];
    },
    AbortController,
    Blob,
    DOMException,
    TextEncoder,
    crypto,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
    navigator: navigatorStub,
    fetch:
      options.disableFetch === true
        ? undefined
        : async (url, init) => {
            fetchCalls.push({ url: String(url), init: init ?? {} });
            if (typeof options.fetchImpl === 'function') {
              return options.fetchImpl(url, init);
            }
            throw new Error('offline_default_preflight_vm');
          },
    setTimeout: () => 1,
    clearTimeout: () => {},
    URL: URLStub,
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
  });

  const Component = exportsObj.default;
  let tree = null;
  function render(overrideProps) {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    hooks.resetCursor();
    const rawTree = Component(currentProps);
    const resolveCustomNodes = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(resolveCustomNodes);
      if (typeof n.type === 'function') return resolveCustomNodes(n.type(n.props));
      if (n.props?.children !== undefined) {
        return { ...n, props: { ...n.props, children: resolveCustomNodes(n.props.children) } };
      }
      return n;
    };
    tree = resolveCustomNodes(rawTree);
    return tree;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      const ran = hooks.drainEffects();
      await flushAsync();
      const wasDirty = hooks.consumeDirty();
      if (!ran && !wasDirty) break;
      render();
    }
    return tree;
  }

  render();
  return {
    exports: exportsObj,
    render,
    settle,
    getTree: () => tree,
    allNodes: () => collectTreeNodes(tree),
    getComplianceLoadCount: () => complianceLoadCount,
    getFdrTriLoadCount: () => fdrTriLoadCount,
    getConsistencyLoadCount: () => consistencyLoadCount,
    getPageBudgetLoadCount: () => pageBudgetLoadCount,
    getCitationLoadCount: () => citationLoadCount,
    downloads,
    clipboardWrites,
    fetchCalls,
  };
}

function mountDefenseStudioVm(initialProps = {}, options = {}) {
  let currentProps = initialProps;
  const hooks = createMinimalReactHooks();
  const jsx = (type, props, key) => ({ type, key, props: props ?? {} });
  const stylesProxy = { default: new Proxy({}, { get: (_, key) => String(key) }) };
  const downloads = [];
  const clipboardWrites = [];
  let rehearsalLoadCount = 0;
  let editorModelLoadCount = 0;

  const defenseCorpus = JSON.parse(
    fs.readFileSync(new URL('../data/defense-corpus.json', import.meta.url), 'utf8'),
  );

  const mocks = {
    react: hooks,
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@/data/defense-corpus.json': { __esModule: true, default: defenseCorpus, ...defenseCorpus },
    '@/lib/defense-training': defenseTraining,
    '@/lib/defense-import': defenseImportMod,
    './DefenseStudio.module.css': stylesProxy,
    './PitchRehearsal': {
      __esModule: true,
      default: function PitchRehearsalStub() {
        return jsx('div', { 'data-stub': 'pitch-rehearsal' });
      },
    },
    '../research/ResearchMaterialLibrary': {
      __esModule: true,
      default: function ResearchMaterialLibraryStub() {
        return jsx('div', { 'data-stub': 'research-material-library' });
      },
    },
    './ActionEvidence': {
      __esModule: true,
      default: function ActionEvidenceStub() {
        return jsx('div', { 'data-stub': 'action-evidence' });
      },
    },
    '../motion/useWorkspaceMotion': {
      useContentReveal() {
        return { current: null };
      },
      useKeyedListMotion() {
        return { current: null };
      },
    },
  };

  const rawSource = fs.readFileSync(
    new URL('../components/defense/DefenseStudio.tsx', import.meta.url),
    'utf8',
  );
  const compiled = ts.transpileModule(rawSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;

  const navigatorStub =
    options.disableClipboard === true
      ? {}
      : {
          clipboard: {
            writeText: async (txt) => {
              clipboardWrites.push(String(txt));
            },
          },
        };

  const storageEntries = new Map(Object.entries(options.localStorageEntries ?? {}));
  const makeStorage = () => ({
    get length() {
      return storageEntries.size;
    },
    key(idx) {
      return [...storageEntries.keys()][idx] ?? null;
    },
    getItem(key) {
      return storageEntries.has(key) ? storageEntries.get(key) : null;
    },
  });

  const exportsObj = {};
  vm.runInNewContext(compiled, {
    exports: exportsObj,
    require: (spec) => {
      if (spec === '@/lib/defense-rehearsal-simulator') {
        rehearsalLoadCount += 1;
        return { __esModule: true, ...defenseRehearsalMod };
      }
      if (spec === '@/lib/editor-model') {
        editorModelLoadCount += 1;
        return { __esModule: true, ...editorModel };
      }
      assert.ok(spec in mocks, `Unmocked dependency in DefenseStudio VM: ${spec}`);
      return mocks[spec];
    },
    Blob,
    Uint8Array,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Error,
    Set,
    Map,
    Promise,
    console,
    navigator: navigatorStub,
    setTimeout: () => 1,
    clearTimeout: () => {},
    URL: {
      createObjectURL: () => 'blob:defense-studio-rehearsal',
      revokeObjectURL: () => {},
    },
    window: {
      localStorage: makeStorage(),
      sessionStorage: { length: 0, key: () => null, getItem: () => null },
    },
    document: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click() {
            downloads.push({ href: anchor.href, download: anchor.download });
          },
        };
        return anchor;
      },
    },
  });

  const Component = exportsObj.default;
  let tree = null;
  function render(overrideProps) {
    if (overrideProps) currentProps = { ...currentProps, ...overrideProps };
    hooks.resetCursor();
    const rawTree = Component(currentProps);
    const resolveCustomNodes = (n) => {
      if (!n || typeof n !== 'object') return n;
      if (Array.isArray(n)) return n.map(resolveCustomNodes);
      if (typeof n.type === 'function') return resolveCustomNodes(n.type(n.props));
      if (n.props?.children !== undefined) {
        return { ...n, props: { ...n.props, children: resolveCustomNodes(n.props.children) } };
      }
      return n;
    };
    tree = resolveCustomNodes(rawTree);
    return tree;
  }

  async function settle() {
    for (let i = 0; i < 20; i += 1) {
      const ran = hooks.drainEffects();
      await flushAsync();
      const wasDirty = hooks.consumeDirty();
      if (!ran && !wasDirty) break;
      render();
    }
    return tree;
  }

  render();
  return {
    exports: exportsObj,
    render,
    settle,
    getTree: () => tree,
    allNodes: () => collectTreeNodes(tree),
    getRehearsalLoadCount: () => rehearsalLoadCount,
    getEditorModelLoadCount: () => editorModelLoadCount,
    downloads,
    clipboardWrites,
  };
}

test('CI-FE-30.49 — QaDefenseStudio.tsx 静态 AST 门禁：零顶层同步导入 executive-policy-brief，仅按需动态加载政企转化防线', () => {
  const qaSrc = fs.readFileSync(
    new URL('../components/agent/studios/QaDefenseStudio.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile('QaDefenseStudio.tsx', qaSrc, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('executive-policy-brief')),
    false,
    `QaDefenseStudio.tsx 严禁顶层同步值导入 executive-policy-brief: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(qaSrc, /import\(['"]@\/lib\/executive-policy-brief['"]\)/u);
  assert.match(qaSrc, /政企转化与内参采纳追问防线/u);
});

test('CI-FE-30.50 — QaDefenseStudio.tsx 首屏 0 次同步加载内参模块，settle 后渲染主送部门、30 天试点、审慎收益核验与应答口径', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });

  // 首屏同步渲染阶段必须 0 次加载 executive-policy-brief
  assert.equal(studio.getBriefLoadCount(), 0);
  const regionBefore = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '政企转化与内参采纳追问防线');
  assert.ok(regionBefore, '首屏须渲染政企转化与内参采纳追问防线地标');
  assert.match(extractNodeText(regionBefore), /正在提炼《致决策部门一页纸实证政策内参专报》采纳应答口径/u);

  // 执行异步 effect 加载
  await studio.settle();
  assert.equal(studio.getBriefLoadCount(), 1);
  const regionAfter = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '政企转化与内参采纳追问防线');
  const txt = extractNodeText(regionAfter);
  assert.match(txt, /主送：/u);
  assert.match(txt, /30 天平行对照试点/u);
  assert.match(txt, /审慎投入产出已核验/u);
  assert.match(txt, /双盲匿名落款合规/u);
  assert.match(txt, /评委高频追问/u);
});

test('CI-FE-30.51 — QaDefenseStudio.tsx 点击“复制采纳应答口径”与“复制一页纸内参 .md”分别写入剪贴板并回显中文状态', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const copyOralBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('复制采纳应答口径'));
  assert.ok(copyOralBtn);
  copyOralBtn.props.onClick();
  await flushAsync();
  studio.render();

  assert.equal(studio.clipboardWrites.length, 1);
  assert.ok(studio.clipboardWrites[0].length >= 40);
  assert.doesNotMatch(studio.clipboardWrites[0], FORBIDDEN_BRACKETS_RE);
  const statusAfterOral = studio
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusAfterOral, /已复制“政企转化与内参采纳”现场应答口径/u);

  const copyMdBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('复制一页纸内参 .md'));
  assert.ok(copyMdBtn);
  copyMdBtn.props.onClick();
  await flushAsync();
  studio.render();

  assert.equal(studio.clipboardWrites.length, 2);
  assert.match(studio.clipboardWrites[1], /实证|内参|专报|主送/u);
  assert.doesNotMatch(studio.clipboardWrites[1], FORBIDDEN_BRACKETS_RE);
});

test('CI-FE-30.52 — QaDefenseStudio.tsx 无剪贴板权限时点击复制按钮优雅降级提示导出路径而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio(
    {
      content: pack.report,
      highlightTerms: [],
      onHighlightChange: () => {},
      onJumpToSection: () => {},
    },
    { disableClipboard: true },
  );
  await studio.settle();

  const copyOralBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('复制采纳应答口径'));
  copyOralBtn.props.onClick();
  await flushAsync();
  studio.render();

  const statusText = studio
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusText, /暂不支持直接写入剪贴板.*并入问辩卡片/u);
});

test('CI-FE-30.53 — QaDefenseStudio.tsx 点击“并入问辩卡片”生成的政企采纳卡片 100% 通过 4/4 口径防偏并支持无损导出', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const pinBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('并入问辩卡片'));
  assert.ok(pinBtn);
  pinBtn.props.onClick();
  studio.render();

  const badge = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '问辩口径四项高危防偏状态');
  assert.equal(extractNodeText(badge), '口径防偏 4/4 通过');

  const exportMdBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).trim() === '导出文稿');
  assert.equal(exportMdBtn.props.disabled, false);
  exportMdBtn.props.onClick();
  assert.equal(studio.downloads.length, 1);
  assert.match(studio.downloads[0].download, /-问辩稿\.md$/u);
});

test('CI-FE-30.54 — QaDefenseStudio.tsx 面对含“零成本实现 100% 转化”草稿自动收束夸张收益表述并点亮校准徽章', async () => {
  const bloated = createEditorContent();
  bloated.title = '即时零售履约改进调查';
  bloated.report = [
    {
      id: 's-abs',
      title: '摘要',
      body: '围绕社区履约效率开展问卷实证调查。',
      source: '',
    },
    {
      id: 's-plan',
      title: '六、对策建议',
      body: '通过门店零成本改造即可实现 100% 复购转化并让当月销量翻倍。',
      source: '',
    },
  ];

  const studio = mountQaDefenseStudio({
    content: bloated,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const region = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '政企转化与内参采纳追问防线');
  assert.match(extractNodeText(region), /已自动收束夸张收益表述/u);
});

test('CI-FE-30.55 — SteeringAnnotationStudio.tsx 静态卫生门禁：纯 LF、零禁用括号、零裸色值、零 Q/A 且挂载对策章温和预警', () => {
  const steeringSrc = fs.readFileSync(
    new URL('../components/agent/studios/SteeringAnnotationStudio.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(steeringSrc.includes('\r\n'), false);
  assert.doesNotMatch(steeringSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(steeringSrc, /#[0-9a-fA-F]{6}\b/u);
  assert.equal(steeringSrc.includes(QA_SLASH_TOKEN), false);
  assert.match(steeringSrc, /对策章成本收益与目标合理性温和预警/u);
  assert.match(steeringSrc, /auditActionExaggeratedRoi/u);
});

test('CI-FE-30.56 — auditActionExaggeratedRoi 在四大旗舰课题（含合规“规则 100% 事前明示率”过程指标）上严格 0 误报', async () => {
  const vmSteering = loadSteeringAnnotationVm();
  const topics = [
    '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
    '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
    '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
    '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  ];
  for (const topic of topics) {
    const pack = await buildRichDemoPack(topic);
    const res = vmSteering.auditActionExaggeratedRoi(pack.report);
    assert.equal(
      res.clean,
      true,
      `旗舰课题不得误报拍脑袋 ROI (${topic}): ${JSON.stringify(res.findings)}`,
    );
    assert.equal(res.findingCount, 0);
    assert.equal(res.statusLabel, '未见拍脑袋夸张承诺');
  }
});

test('CI-FE-30.57 — auditActionExaggeratedRoi 精准检出 zero_cost_miracle（零成本/零预算/零投入 + 100% 满意度或业绩翻倍）', () => {
  const vmSteering = loadSteeringAnnotationVm();
  const doc = createEditorContent();
  doc.report = [
    {
      id: 's-intro',
      title: '一、导论',
      body: '调查问题背景界定。',
      source: '',
    },
    {
      id: 's-action-1',
      title: '七、分群治理与对策建议',
      body: '平台只需开展零预算社群裂变即可实现 100% 顾客满意度并带动门店业绩翻倍。',
      source: '',
    },
  ];
  const res = vmSteering.auditActionExaggeratedRoi(doc);
  assert.equal(res.clean, false);
  assert.equal(res.findingCount, 1);
  assert.equal(res.findings[0].code, 'zero_cost_miracle');
  assert.equal(res.findings[0].sectionId, 's-action-1');
  assert.match(res.findings[0].remediation, /30 天小范围平行对照试点/u);
  assert.doesNotMatch(res.findings[0].message, FORBIDDEN_BRACKETS_RE);
});

test('CI-FE-30.58 — auditActionExaggeratedRoi 精准检出 unbounded_hundred_percent_or_doubling（承诺 100% 复购转化或短期销量翻倍）', () => {
  const vmSteering = loadSteeringAnnotationVm();
  const doc = createEditorContent();
  doc.report = [
    {
      id: 's-plan',
      title: '六、优化方案与落地路径',
      body: '上述补贴调整可确保 100% 复购转化，并在短期内实现销量直接翻倍。',
      source: '',
    },
  ];
  const res = vmSteering.auditActionExaggeratedRoi(doc);
  assert.equal(res.clean, false);
  assert.equal(res.findingCount, 1);
  assert.equal(res.findings[0].code, 'unbounded_hundred_percent_or_doubling');
  assert.match(res.findings[0].remediation, /止损红线/u);
});

test('CI-FE-30.59 — auditActionExaggeratedRoi 对反面警示句、合规过程明示率与附录章节严格豁免零误报', () => {
  const vmSteering = loadSteeringAnnotationVm();
  const doc = createEditorContent();
  doc.report = [
    {
      id: 's-plan-clean',
      title: '六、对策建议与实施边界',
      body: '各执行主体应避免拍脑袋承诺零成本实现 100% 转化率，严禁宣称短期销量翻倍；优先将价目表核心规则事前明示率提升至 100%，并在 30 天平行试点内设定 6%–9% 的复购改善目标区间。',
      source: '',
    },
    {
      id: 's-appendix-raw',
      title: '附录三 访谈原话摘录',
      body: '受访摊主提到希望不花一分钱就能让客流翻倍。',
      source: '',
    },
  ];
  const res = vmSteering.auditActionExaggeratedRoi(doc);
  assert.equal(res.clean, true);
  assert.equal(res.findingCount, 0);
});

test('CI-FE-30.60 — SteeringAnnotationStudio.tsx 真实挂载：检出夸张 ROI 时自动展开温和预警并支持一键定位章节与写入改写要求', () => {
  const vmSteering = loadSteeringAnnotationVm();
  const doc = createEditorContent();
  doc.report = [
    { id: 's-intro', title: '一、导论', body: '研究背景说明。', source: '' },
    {
      id: 's-action',
      title: '六、营销转化对策建议',
      body: '依靠零投入私域转发即可实现 100% 转化率并让营收翻倍。',
      source: '',
    },
  ];

  const addedSteering = [];
  const jumpedSections = [];
  vmSteering.mount({
    content: doc,
    pickedSectionId: null,
    steeringNotes: [],
    onAddSteering: (note) => addedSteering.push(note),
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: (secId) => jumpedSections.push(secId),
  });

  const roiPanel = vmSteering
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '对策章成本收益与目标合理性温和预警');
  assert.ok(roiPanel, '应挂载对策章成本收益与目标合理性温和预警折叠区');
  assert.equal(roiPanel.props.open, true, '检出拍脑袋 ROI 时应自动展开提醒');
  assert.match(extractNodeText(roiPanel), /温和预警 1 处待审慎校准/u);

  const jumpBtn = collectTreeNodes(roiPanel).find(
    (n) => n.type === 'button' && extractNodeText(n).includes('定位章节'),
  );
  const addRuleBtn = collectTreeNodes(roiPanel).find(
    (n) => n.type === 'button' && extractNodeText(n).includes('+ 加入要求'),
  );
  assert.ok(jumpBtn);
  assert.ok(addRuleBtn);

  jumpBtn.props.onClick();
  addRuleBtn.props.onClick();

  assert.deepEqual(jumpedSections, ['s-action']);
  assert.equal(addedSteering.length, 1);
  assert.match(addedSteering[0], /30 天小范围平行对照试点/u);
});

test('CI-FE-30.61 — SteeringAnnotationStudio.tsx 将对策章改写为审慎区间后自动收起预警面板并恢复“未见拍脑袋夸张承诺”', () => {
  const vmSteering = loadSteeringAnnotationVm();
  const badDoc = createEditorContent();
  badDoc.report = [
    {
      id: 's-action',
      title: '六、对策建议',
      body: '零成本投入即可实现 100% 满意度。',
      source: '',
    },
  ];
  const goodDoc = {
    ...badDoc,
    report: [
      {
        id: 's-action',
        title: '六、对策建议',
        body: '调配社区存量服务人力开展 30 天平行对照试点，目标带动就餐满意度提升 5–8 个百分点，未达阈值即复盘止损。',
        source: '',
      },
    ],
  };

  vmSteering.mount({
    content: badDoc,
    pickedSectionId: null,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });

  const panelBefore = vmSteering
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '对策章成本收益与目标合理性温和预警');
  assert.equal(panelBefore.props.open, true);

  vmSteering.render({ content: goodDoc });
  const panelAfter = vmSteering
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '对策章成本收益与目标合理性温和预警');
  assert.equal(panelAfter.props.open, false);
  assert.match(extractNodeText(panelAfter), /未见拍脑袋夸张承诺/u);
});

test('CI-FE-30.62 — executive-policy-brief 与 QaDefenseStudio / SteeringAnnotationStudio 跨模块集成零括号零黑话校验', async () => {
  const pack = await getSampleRichPack();
  const brief = executiveBriefMod.buildExecutivePolicyBrief(pack.report);
  assert.equal(brief.schema, 'ExecutivePolicyBrief/v1');
  assert.equal(brief.keyFindings.length, 3);
  assert.equal(brief.pilotPlan.durationDays, 30);
  assert.equal(brief.budgetAndStopLoss.realisticRoiVerified, true);
  assert.equal(brief.blindSafety.passed, true);
  assert.doesNotMatch(brief.defenseAdoptionCard.oralScript, FORBIDDEN_BRACKETS_RE);
  assert.equal(brief.defenseAdoptionCard.oralScript.includes(QA_SLASH_TOKEN), false);

  const rebuttalCheck = auditDefenseRebuttalRisks([
    { id: 'adoption-card', answerDraft: brief.defenseAdoptionCard.oralScript },
  ]);
  assert.equal(rebuttalCheck.clean, true, '政企采纳应答口播稿须零触发四项问辩高危红线');
});

// ============================================================================
// Wave 40: 评委高频追问去重锁 + 600秒配速与二阶追问演练舱 + 矢量PPT逐页语速徽章 (CI-FE-30.63..84)
// ============================================================================

const WAVE40_FLAGSHIP_TOPICS = [
  { domain: '养老助餐', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { domain: 'AI 数字学习', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { domain: '文旅消费', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { domain: '新零售', topic: '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查' },
];

let cachedAllFourPacksPromise = null;
function getAllFourRichPacks() {
  if (!cachedAllFourPacksPromise) {
    cachedAllFourPacksPromise = Promise.all(
      WAVE40_FLAGSHIP_TOPICS.map(async (entry) => ({
        ...entry,
        pack: await buildRichDemoPack(entry.topic),
      })),
    );
  }
  return cachedAllFourPacksPromise;
}

test('CI-FE-30.63 — stripJudgeQuestionPrefix 彻底剥离单层及多层重复“评委高频追问：/一阶质询：”前缀', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  const stripFn = studio.exports.stripJudgeQuestionPrefix;
  assert.equal(
    stripFn('评委高频追问：你们提出的对策建议如何真正落地采纳？'),
    '你们提出的对策建议如何真正落地采纳？',
  );
  assert.equal(
    stripFn('评委高频追问 · 评委高频追问：一阶质询：抽样框偏差如何校准？'),
    '抽样框偏差如何校准？',
  );
  assert.equal(
    stripFn('为什么核心模型采用有序回归并检验平行线假设？'),
    '为什么核心模型采用有序回归并检验平行线假设？',
  );
});

test('CI-FE-30.64 — QaDefenseStudio.tsx 实机回归锁：政企采纳卡与并入问辩卡片后严禁出现“评委高频追问 · 评委高频追问”重音前缀', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const adoptionRegion = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'executive-adoption-defense-card');
  const adoptionText = extractNodeText(adoptionRegion);
  assert.doesNotMatch(adoptionText, /评委高频追问\s*[·:：]\s*评委高频追问/u);
  assert.match(adoptionText, /评委高频追问\s*·\s*你们提出的对策建议/u);

  // 点击“并入问辩卡片”后，问辩卡片标题也不得残留“评委高频追问：”
  const pinBtn = collectTreeNodes(adoptionRegion).find(
    (n) => n.type === 'button' && extractNodeText(n).includes('并入问辩卡片'),
  );
  pinBtn.props.onClick();
  studio.render();

  const fullText = extractNodeText(studio.getTree());
  assert.doesNotMatch(fullText, /第\s*\d+\s*题\s*·\s*评委高频追问/u);
  assert.match(fullText, /第\s*1\s*题\s*·\s*你们提出的对策建议/u);
});

test('CI-FE-30.65 — QaDefenseStudio.tsx 输入带“评委高频追问：”前缀的自查问题执行全文检索时自动净除前缀', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });

  const qInput = studio
    .allNodes()
    .find((n) => n.type === 'textarea' && n.props?.['aria-label'] === '评委模拟提问与自查问题');
  qInput.props.onChange({
    target: { value: '评委高频追问：预调查信效度检验与游程检验是如何开展的？' },
  });
  studio.render();

  const lookupBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('全文检索并标红注释'));
  lookupBtn.props.onClick();
  studio.render();

  const fullText = extractNodeText(studio.getTree());
  assert.doesNotMatch(fullText, /第\s*1\s*题\s*·\s*评委高频追问/u);
  assert.match(fullText, /第\s*1\s*题\s*·\s*预调查信效度检验与游程检验是如何开展的/u);
});

test('CI-FE-30.66 — QaDefenseStudio.tsx 与 QualityStudio.tsx 静态 AST 锁：对 defense-rehearsal-simulator 严格 0 顶层同步值导入', () => {
  for (const relPath of [
    '../components/agent/studios/QaDefenseStudio.tsx',
    '../components/editors/QualityStudio.tsx',
  ]) {
    const src = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
    const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
    const staticValueSpecs = [];
    for (const stmt of sf.statements) {
      if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
        staticValueSpecs.push(stmt.moduleSpecifier.text);
      }
    }
    assert.equal(
      staticValueSpecs.some((s) => s.includes('defense-rehearsal-simulator')),
      false,
      `${relPath} 严禁顶层同步导入 defense-rehearsal-simulator: ${JSON.stringify(staticValueSpecs)}`,
    );
    assert.match(src, /import\(['"]@\/lib\/defense-rehearsal-simulator['"]\)/u);
  }
});

test('CI-FE-30.67 — QaDefenseStudio.tsx 首屏 0 次同步加载演练引擎，settle 后挂载 [data-testid="defense-rehearsal-simulator-card"]', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });

  assert.equal(studio.getRehearsalLoadCount(), 0);
  const cardBefore = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
  assert.ok(cardBefore, '首屏须渲染总决赛 600 秒陈述配速与二阶追问压力演练舱地标');
  assert.match(extractNodeText(cardBefore), /正在核算总决赛 10 页 600 秒陈述配速/u);

  await studio.settle();
  assert.equal(studio.getRehearsalLoadCount(), 1);
  const cardAfter = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
  const cardText = extractNodeText(cardAfter);
  assert.match(cardText, /总配速 600 秒/u);
  assert.match(cardText, /舒适带 10\/10 页（210–240 字\/分钟）/u);
  assert.match(cardText, /配速达标可上场/u);
});

WAVE40_FLAGSHIP_TOPICS.forEach((entry, idx) => {
  const testNo = String(68 + idx).padStart(2, '0');
  test(`CI-FE-30.${testNo} — 四大旗舰课题 [${entry.domain}] 挂载 QaDefenseStudio 达成 10/10 页 600s 黄金舒适配速且路演预览点亮逐页徽章`, async () => {
    const allPacks = await getAllFourRichPacks();
    const { pack } = allPacks[idx];
    const studio = mountQaDefenseStudio({
      content: pack.report,
      highlightTerms: [],
      onHighlightChange: () => {},
      onJumpToSection: () => {},
    });
    await studio.settle();

    const rehearsalCard = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
    const txt = extractNodeText(rehearsalCard);
    assert.match(txt, /舒适带 10\/10 页/u, `${entry.domain} 须 10/10 页落入舒适带`);
    assert.match(txt, /配速达标可上场/u);
    assert.doesNotMatch(txt, FORBIDDEN_BRACKETS_RE);
    assert.equal(txt.includes(QA_SLASH_TOKEN), false);

    // 验证 10 页路演防守大纲预览区同步渲染每页秒数与黄金配速区徽章
    const roadshowRegion = studio
      .allNodes()
      .find((n) => n.props?.['aria-label'] === '10页路演防守大纲联动');
    assert.match(extractNodeText(roadshowRegion), /35秒 · \d+字\/分 · 黄金配速区/u);
    assert.match(extractNodeText(roadshowRegion), /85秒 · \d+字\/分 · 黄金配速区/u);
  });
});

test('CI-FE-30.72 — QaDefenseStudio.tsx 演练舱完整渲染 6 组评委一阶与二阶连环追问压力演练链且零重复前缀', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  for (const dimId of defenseRehearsalMod.DEFENSE_CROSSEXAM_DIMENSION_IDS) {
    const chainNode = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === `crossexam-chain-${dimId}`);
    assert.ok(chainNode, `缺失二阶追问链节点: ${dimId}`);
    const chainText = extractNodeText(chainNode);
    assert.match(chainText, /一阶质询/u);
    assert.match(chainText, /二阶深挖追问/u);
    assert.match(chainText, /证据锚点应答/u);
    assert.match(chainText, /退守边界话术/u);
    assert.doesNotMatch(chainText, /一阶质询\s*·\s*评委/u);
    assert.doesNotMatch(chainText, FORBIDDEN_BRACKETS_RE);
  }
});

test('CI-FE-30.73 — QaDefenseStudio.tsx 点击二阶追问组“并入问辩卡片”自动入列并通过 4/4 口径高危防偏核验', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const osterChain = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'crossexam-chain-oster_unobserved_confounding');
  const pinBtn = collectTreeNodes(osterChain).find(
    (n) => n.type === 'button' && extractNodeText(n).includes('并入问辩卡片'),
  );
  assert.ok(pinBtn);
  pinBtn.props.onClick();
  studio.render();

  const badge = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '问辩口径四项高危防偏状态');
  assert.equal(extractNodeText(badge), '口径防偏 4/4 通过');
  assert.match(extractNodeText(studio.getTree()), /第 1 题 ·/u);
});

test('CI-FE-30.74 — QaDefenseStudio.tsx 点击“复制全套演练手卡 .md”写入 600 秒演练 Markdown，无剪贴板权限时安全回退提示', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const copyBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('复制全套演练手卡 .md'));
  assert.ok(copyBtn);
  copyBtn.props.onClick();
  await flushAsync();
  studio.render();

  assert.equal(studio.clipboardWrites.length, 1);
  assert.match(studio.clipboardWrites[0], /600/u);
  assert.doesNotMatch(studio.clipboardWrites[0], FORBIDDEN_BRACKETS_RE);

  // 无剪贴板环境优雅回退
  const studioNoClip = mountQaDefenseStudio(
    {
      content: pack.report,
      highlightTerms: [],
      onHighlightChange: () => {},
      onJumpToSection: () => {},
    },
    { disableClipboard: true },
  );
  await studioNoClip.settle();
  const copyBtnNoClip = studioNoClip
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('复制全套演练手卡 .md'));
  copyBtnNoClip.props.onClick();
  await flushAsync();
  studioNoClip.render();
  const statusNoClip = studioNoClip
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusNoClip, /导出计时与追问手卡 \.md/u);
});

test('CI-FE-30.75 — QaDefenseStudio.tsx 点击“导出计时与追问手卡 .md”下载 05_总决赛10分钟陈述计时手卡与二阶追问预案.md', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const exportBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('导出计时与追问手卡 .md'));
  assert.ok(exportBtn);
  exportBtn.props.onClick();
  studio.render();

  assert.equal(studio.downloads.length, 1);
  assert.equal(studio.downloads[0].download, '05_总决赛10分钟陈述计时手卡与二阶追问预案.md');
});

test('CI-FE-30.76 — QaDefenseStudio.tsx 面对单页堆砌超长文字墙幻灯片时实时检出超速页数并切换预警徽章', async () => {
  const pack = await getSampleRichPack();
  const bloatedReport = structuredClone(pack.report);
  bloatedReport.slides[0].body = '核心指标与冗长背景描述堆砌测试文本。'.repeat(28);

  const studio = mountQaDefenseStudio({
    content: bloatedReport,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const rehearsalCard = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
  assert.match(extractNodeText(rehearsalCard), /超速 [1-9]\d* 页/u);
});

test('CI-FE-30.77 — QualityStudio.tsx evaluateSlidePaceQuick 与 defense-rehearsal-simulator 10 阶段 600 秒配速及三态判定严格同构', async () => {
  const pack = await getSampleRichPack();
  const vmQuality = loadQualityStudioVm();

  let totalSec = 0;
  for (let i = 0; i < 10; i += 1) {
    const quick = vmQuality.evaluateSlidePaceQuick(pack.report.slides[i], i);
    const full = defenseRehearsalMod.evaluateSingleSlidePacing(pack.report.slides[i], i);
    totalSec += quick.allocatedSeconds;
    assert.equal(quick.allocatedSeconds, full.allocatedSeconds);
    assert.equal(quick.pacingStatus, 'optimal');
    assert.equal(full.pacingStatus, 'optimal');
  }
  assert.equal(totalSec, 600);
});

test('CI-FE-30.78 — QualityStudio.tsx 默认“研究发现”视图 0 次加载演练模块，切入“矢量 PPT”后挂载语速徽章并按需加载一次', async () => {
  const pack = await getSampleRichPack();
  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({ content: pack.report, onChange: () => true });

  // 默认视图不得加载 defense-rehearsal-simulator
  assert.equal(vmQuality.getRehearsalLoadCount(), 0);
  await vmQuality.settle();
  assert.equal(vmQuality.getRehearsalLoadCount(), 0);

  // 点击切换至“矢量 PPT”视图
  const slidesTabBtn = vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '矢量 PPT');
  assert.ok(slidesTabBtn);
  slidesTabBtn.props.onClick();
  vmQuality.render();

  const badgeBeforeSettle = vmQuality
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'slide-pacing-badge');
  assert.ok(badgeBeforeSettle, '切入矢量 PPT 首帧即应显示语速徽章');
  assert.match(extractNodeText(badgeBeforeSettle), /配速 35秒 · \d+字\/分钟 · 黄金配速区/u);

  await vmQuality.settle();
  assert.equal(vmQuality.getRehearsalLoadCount(), 1, '切入矢量 PPT 后按需动态加载一次演练引擎');
});

test('CI-FE-30.79 — QualityStudio.tsx 在国一全案第 1/5/10 页幻灯片切换时精准刷新 35秒 / 85秒 / 45秒配速且零误报超速条', async () => {
  const pack = await getSampleRichPack();
  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({ content: pack.report, onChange: () => true });

  const slidesTabBtn = vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '矢量 PPT');
  slidesTabBtn.props.onClick();
  await vmQuality.settle();

  const selectSlide = (idx) => {
    const sel = vmQuality
      .allNodes()
      .find((n) => n.type === 'select' && n.props?.['aria-label'] === '选择幻灯片');
    sel.props.onChange({ target: { value: pack.report.slides[idx].id } });
    vmQuality.render();
  };

  // 第 1 页 (index 0) -> 35秒
  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /配速 35秒 · \d+字\/分钟 · 黄金配速区/u,
  );
  // 第 5 页 (index 4) -> 85秒
  selectSlide(4);
  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /配速 85秒 · \d+字\/分钟 · 黄金配速区/u,
  );
  // 第 10 页 (index 9) -> 45秒
  selectSlide(9);
  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /配速 45秒 · \d+字\/分钟 · 黄金配速区/u,
  );
  assert.equal(
    vmQuality.allNodes().some((n) => n.props?.['data-testid'] === 'slide-pacing-warning'),
    false,
  );
});

test('CI-FE-30.80 — QualityStudio.tsx 当幻灯片正文超限堆砌文字墙时实时翻转为“超速预警”并挂载精简字数提示条', async () => {
  const pack = await getSampleRichPack();
  const overstuffed = structuredClone(pack.report);
  overstuffed.slides[0].body = '单页塞入超长实证背景与冗余方法推导段落导致严重超速。'.repeat(20);

  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({ content: overstuffed, onChange: () => true });
  vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '矢量 PPT')
    .props.onClick();
  await vmQuality.settle();

  const badge = vmQuality
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'slide-pacing-badge');
  assert.match(extractNodeText(badge), /超速预警/u);

  const warning = vmQuality
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'slide-pacing-warning');
  assert.ok(warning, '超速时须挂载 slide-pacing-warning 提示条');
  assert.match(extractNodeText(warning), /超出 260 字\/分钟上限/u);
});

test('CI-FE-30.81 — QualityStudio.tsx 当幻灯片内容空洞少于 20 字时实时触发“信息偏疏预警”并提示增补量化细节', async () => {
  const sparseDoc = createEditorContent();
  sparseDoc.slides = [
    {
      id: 's-empty-1',
      title: '简短标题',
      body: '',
      aside: '',
      notes: '',
      layout: 'cover',
      objects: [],
    },
  ];

  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({ content: sparseDoc, onChange: () => true });
  vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '矢量 PPT')
    .props.onClick();
  await vmQuality.settle();

  const badge = vmQuality
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'slide-pacing-badge');
  assert.match(extractNodeText(badge), /信息偏疏预警/u);

  const warning = vmQuality
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'slide-pacing-warning');
  assert.ok(warning);
  assert.match(extractNodeText(warning), /低于 150 字\/分钟下限/u);
});

test('CI-FE-30.82 — QualityStudio.tsx 画布添加超长文本对象时实时触发超速预警，精简后立即恢复正常配速', async () => {
  let liveContent = createEditorContent();
  liveContent.slides = [
    {
      id: 's-canvas-1',
      title: '核心实证结论概览',
      body: '',
      aside: '',
      notes: '',
      layout: 'cover',
      objects: [
        researchQuality.makeSlideObject('text', {
          text: '适老配餐体验与持续就餐意愿显著正向关联（n = 512，p < 0.0001）。',
        }),
      ],
    },
  ];

  const vmQuality = loadQualityStudioVm();
  vmQuality.mount({
    content: liveContent,
    onChange: (next) => {
      liveContent = next;
      return true;
    },
  });
  vmQuality
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '矢量 PPT')
    .props.onClick();
  await vmQuality.settle();

  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /黄金配速区/u,
  );

  // 更新画布对象为超长文字墙
  const bloatedContent = {
    ...liveContent,
    slides: [
      {
        ...liveContent.slides[0],
        objects: [
          researchQuality.makeSlideObject('text', {
            text: '画布文字墙超速压力核验长句内容。'.repeat(35),
          }),
        ],
      },
    ],
  };
  vmQuality.render({ content: bloatedContent });
  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /超速预警/u,
  );

  // 恢复精简对象文案后立即消除预警
  vmQuality.render({ content: liveContent });
  assert.match(
    extractNodeText(vmQuality.allNodes().find((n) => n.props?.['data-testid'] === 'slide-pacing-badge')),
    /黄金配速区/u,
  );
});

test('CI-FE-30.83 — QaDefenseStudio / QualityStudio / SteeringAnnotationStudio / SubmissionPreflight 与本护栏源码零禁止工程黑话门禁', () => {
  const bannedTokens = [
    ['Re', 'Act'].join(''),
    ['Epistemic', 'Graph'].join(''),
    ['BY', 'OK'].join(''),
    ['Ben', 'to'].join(''),
    ['DA', 'G'].join(''),
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ];
  for (const rel of [
    '../components/agent/studios/QaDefenseStudio.tsx',
    '../components/defense/DefenseStudio.tsx',
    '../components/editors/QualityStudio.tsx',
    '../components/agent/studios/SteeringAnnotationStudio.tsx',
    '../components/preflight/SubmissionPreflight.tsx',
    import.meta.url,
  ]) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    for (const tok of bannedTokens) {
      assert.equal(src.includes(tok), false, `${rel} 严禁残留内部工程词汇: ${tok}`);
    }
  }
});

test('CI-FE-30.84 — 总决赛 6 组二阶连环追问全量应答与退守口径 100% 零触发四项国赛问辩高危红线', async () => {
  const pack = await getSampleRichPack();
  const rehearsal = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  assert.equal(rehearsal.crossExamChains.length, 6);

  const drafts = rehearsal.crossExamChains.flatMap((chain) => [
    { id: `${chain.id}-rebuttal`, answerDraft: chain.evidenceAnchoredRebuttal },
    { id: `${chain.id}-retreat`, answerDraft: chain.fallbackRetreatScript },
  ]);
  const audit = auditDefenseRebuttalRisks(drafts);
  assert.equal(
    audit.clean,
    true,
    `二阶连环追问口播稿存在高危越界: ${JSON.stringify(audit.risks)}`,
  );
  assert.equal(audit.errorCount, 0);
});

// ============================================================================
// Wave 41: SubmissionPreflight.tsx + SteeringAnnotationStudio.tsx
// 双盲零泄露 12 维深扫与智能辅助责任边界核定卡 ([data-testid="blind-ai-compliance-card"])
// ============================================================================

test('CI-FE-30.85 — SubmissionPreflight.tsx 静态 AST 懒加载与卫生门禁：零顶层静态值导入台账引擎、纯 LF、零裸色值与零禁用括号', () => {
  const preflightSrc = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(preflightSrc.includes('\r\n'), false);
  assert.doesNotMatch(preflightSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(preflightSrc, /#[0-9a-fA-F]{6}\b/u);
  assert.equal(preflightSrc.includes(QA_SLASH_TOKEN), false);

  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    preflightSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some(
      (s) => s.includes('blind-and-ai-compliance-ledger') || s.includes('editor-model'),
    ),
    false,
    `SubmissionPreflight.tsx 严禁顶层同步值导入台账或编辑器重模块: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(preflightSrc, /import\(['"]@\/lib\/blind-and-ai-compliance-ledger['"]\)/u);
  assert.match(preflightSrc, /data-testid="blind-ai-compliance-card"/u);
});

test('CI-FE-30.86 — SteeringAnnotationStudio.tsx 静态 AST 懒加载门禁：零顶层静态值导入台账引擎，通过缓存动态 import 挂载核定卡', () => {
  const steeringSrc = fs.readFileSync(
    new URL('../components/agent/studios/SteeringAnnotationStudio.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile(
    'SteeringAnnotationStudio.tsx',
    steeringSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('blind-and-ai-compliance-ledger')),
    false,
    `SteeringAnnotationStudio.tsx 严禁顶层同步值导入 blind-and-ai-compliance-ledger: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(steeringSrc, /import\(['"]@\/lib\/blind-and-ai-compliance-ledger['"]\)/u);
  assert.match(steeringSrc, /data-testid="blind-ai-compliance-card"/u);
});

test('CI-FE-30.87 — SubmissionPreflight.tsx 首屏同步渲染 0 次加载台账模块即展示五阶段表，settle 后仅加载 1 次并显示 12 / 12 维通过', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  assert.equal(preflight.getComplianceLoadCount(), 0);

  const cardBefore = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.ok(cardBefore, '首屏须挂载 blind-ai-compliance-card');
  assert.match(extractNodeText(cardBefore), /12 \/ 12 维核验就绪/u);
  assert.match(extractNodeText(cardBefore), /五阶段人机权责边界核定表/u);

  await preflight.settle();
  assert.equal(preflight.getComplianceLoadCount(), 1);
  preflight.render();
  assert.equal(preflight.getComplianceLoadCount(), 1, '缓存动态 import 严禁重复加载');

  const cardAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.match(extractNodeText(cardAfter), /12 \/ 12 维通过/u);
  assert.match(extractNodeText(cardAfter), /双盲与权责达标/u);
});

test('CI-FE-30.88 — SubmissionPreflight.tsx 传入国一旗舰 content 全案时：12 / 12 维通过且五阶段人机权责表 5 行全部合规受控', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const passBadge = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-scan-pass-badge');
  assert.equal(extractNodeText(passBadge), '12 / 12 维通过');

  const tableNode = preflight
    .allNodes()
    .find((n) => n.type === 'table' && n.props?.['aria-label'] === '五阶段人机权责边界核定表');
  assert.ok(tableNode);
  const tbodyRows = collectTreeNodes(tableNode).filter((n) => n.type === 'tr');
  // 1 行表头 + 5 行阶段 = 6 行 tr
  assert.equal(tbodyRows.length, 6);
  for (const rowNode of tbodyRows.slice(1)) {
    assert.match(extractNodeText(rowNode), /合规受控/u);
  }
});

test('CI-FE-30.89 — SubmissionPreflight.tsx 检出高校全称、指导教师、学号与手机号泄露时：精准展示命中维度与脱敏替换建议', async () => {
  const leaky = createEditorContent();
  leaky.title = '浙江工商大学青年消费行为实证调查';
  leaky.report = [
    {
      id: 's-ack',
      title: '后记说明',
      body: '指导教师：陈志远教授；队员学号：2023110899；联系电话：13812345678。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: leaky });
  await preflight.settle();

  const passBadge = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-scan-pass-badge');
  assert.equal(extractNodeText(passBadge), '8 / 12 维通过');

  const hitList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-leak-hit-list');
  assert.ok(hitList, '存在泄露线索时须渲染 blind-leak-hit-list');
  const hitText = extractNodeText(hitList);
  assert.match(hitText, /某样本高校/u);
  assert.match(hitText, /指导教师.*匿名脱敏/u);
  assert.match(hitText, /学号：匿名脱敏/u);
  assert.match(hitText, /联系方式：匿名脱敏/u);
});

test('CI-FE-30.90 — SubmissionPreflight.tsx 检出“智能辅助工具直接合成问卷样本”违规声称时：点亮红线告警并将实地采集阶段标为须人工复核', async () => {
  const violated = createEditorContent();
  violated.title = '商圈夜间消费体验调查';
  violated.report = [
    {
      id: 's-data',
      title: '二、数据采集说明',
      body: '本研究使用智能辅助工具直接合成问卷样本替代实地回收以节约经费。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: violated });
  await preflight.settle();

  const violationList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'ai-boundary-violation-list');
  assert.ok(violationList, '违规声称合成样本时须挂载 ai-boundary-violation-list');
  assert.match(extractNodeText(violationList), /违规以智能工具合成数据替代实地调查回收/u);

  const tableNode = preflight
    .allNodes()
    .find((n) => n.type === 'table' && n.props?.['aria-label'] === '五阶段人机权责边界核定表');
  assert.match(extractNodeText(tableNode), /须人工复核/u);
});

test('CI-FE-30.91 — SubmissionPreflight.tsx 点击“复制披露台账 .md”与“下载披露台账 .md”写入剪贴板并下载 06_双盲匿名核验与智能辅助工具规范披露台账.md', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: true, content: pack.report });
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制披露台账 .md');
  assert.ok(copyBtn);
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.clipboardWrites.length, 1);
  assert.match(preflight.clipboardWrites[0], /双盲匿名核验与智能辅助工具规范披露台账/u);

  const downloadBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载披露台账 .md');
  assert.ok(downloadBtn);
  downloadBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.downloads.length, 1);
  assert.equal(
    preflight.downloads[0].download,
    '06_双盲匿名核验与智能辅助工具规范披露台账.md',
  );
  const statusNotices = preflight
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusNotices, /已下载《06_双盲匿名核验与智能辅助工具规范披露台账\.md》/u);
});

test('CI-FE-30.92 — SubmissionPreflight.tsx 无剪贴板权限时点击“复制披露台账 .md”优雅降级提示下载文件而不抛异常', async () => {
  const preflight = mountSubmissionPreflightVm(
    { standalone: true },
    { disableClipboard: true },
  );
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制披露台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  const statusText = preflight
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusText, /暂不支持直接写入剪贴板.*下载披露台账 \.md/u);
});

const COMPLIANCE_FLAGSHIP_TOPICS = [
  { idx: '93', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '94', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '95', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '96', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
];

for (const { idx, topic } of COMPLIANCE_FLAGSHIP_TOPICS) {
  test(`CI-FE-30.${idx} — SteeringAnnotationStudio 在旗舰课题（${topic.slice(0, 12)}…）全案达成 12/12 维通过、5/5 合规受控且默认收起`, async () => {
    const pack = await buildRichDemoPack(topic);
    const vmSteering = loadSteeringAnnotationVm();
    vmSteering.mount({
      content: pack.report,
      steeringNotes: [],
      onAddSteering: () => {},
      onRemoveSteering: () => {},
      annotations: [],
      onAddAnnotation: () => {},
      onToggleAnnotationStatus: () => {},
      onRemoveAnnotation: () => {},
      onRewriteWithIdea: () => {},
      onJumpToSection: () => {},
    });
    await vmSteering.settle();

    const card = vmSteering
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
    assert.ok(card);
    assert.equal(card.props.open, false, '全绿达标时默认折叠不打断写作');
    assert.match(extractNodeText(card), /12\/12 维通过/u);
    assert.match(extractNodeText(card), /5\/5 合规受控/u);
  });
}

test('CI-FE-30.97 — SteeringAnnotationStudio.tsx 首屏同步阶段 0 次加载台账引擎，settle 后仅缓存加载 1 次', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });

  assert.equal(vmSteering.getComplianceLoadCount(), 0);
  const cardSync = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.ok(cardSync);
  assert.match(extractNodeText(cardSync), /12 维核验就绪/u);

  await vmSteering.settle();
  assert.equal(vmSteering.getComplianceLoadCount(), 1);
  vmSteering.render();
  assert.equal(vmSteering.getComplianceLoadCount(), 1);
});

test('CI-FE-30.98 — SteeringAnnotationStudio.tsx 检出多维双盲泄露（高校/院系/导师/学号/手机/邮箱/路径/自曝前缀）时自动展开告警', async () => {
  const leaky = createEditorContent();
  leaky.title = '中南财经政法大学消费调研';
  leaky.report = [
    {
      id: 's-method',
      title: '二、抽样与数据清洗',
      body: '所属统计与数学学院团队针对本校学生发放问卷，指导教师：周明华，学号：2022098112，联系邮箱 zhou@zuel.edu.cn，联系电话 13987654321，脚本位于 C:\\Users\\student\\clean.py。',
      source: '',
    },
  ];

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: leaky,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.equal(card.props.open, true, '存在双盲泄露时核定卡须自动展开');
  assert.match(extractNodeText(card), /4\/12 维通过/u);
  const hitList = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-leak-hit-list');
  assert.ok(hitList);
  assert.match(extractNodeText(hitList), /\.\/data\/survey_clean\.csv|某样本高校|匿名参赛院系/u);
});

test('CI-FE-30.99 — SteeringAnnotationStudio.tsx 点击盲审命中项“定位章节”与“+ 加入要求”准确联动跳转与补充指令队列', async () => {
  const leaky = createEditorContent();
  leaky.report = [
    {
      id: 's-intro',
      title: '一、研究背景',
      body: '围绕城市社区公共服务可及性开展探索。',
      source: '',
    },
    {
      id: 's-appendix-ack',
      title: '七、调研后记',
      body: '大创项目编号：2025DC1088，衷心感谢林建国教授的悉心指导。',
      source: '',
    },
  ];

  const jumped = [];
  const addedNotes = [];
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: leaky,
    steeringNotes: [],
    onAddSteering: (note) => addedNotes.push(note),
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: (secId) => jumped.push(secId),
  });
  await vmSteering.settle();

  const hitList = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-leak-hit-list');
  const jumpBtn = collectTreeNodes(hitList).find(
    (n) => n.type === 'button' && extractNodeText(n) === '定位章节',
  );
  assert.ok(jumpBtn);
  jumpBtn.props.onClick();
  assert.equal(jumped[0], 's-appendix-ack');

  const addBtn = collectTreeNodes(hitList).find(
    (n) => n.type === 'button' && extractNodeText(n) === '+ 加入要求',
  );
  assert.ok(addBtn);
  addBtn.props.onClick();
  assert.equal(addedNotes.length, 1);
  assert.match(addedNotes[0], /脱敏替换为/u);
});

test('CI-FE-30.100 — SteeringAnnotationStudio.tsx 点击“🛡️ 一键全稿 12 维匿名脱敏”清零正文与幻灯片敏感线索并恢复 12/12 维通过', async () => {
  let liveDoc = createEditorContent();
  liveDoc.title = '上海财经大学周边社区消费调查';
  liveDoc.report = [
    {
      id: 's-1',
      title: '一、调查组织',
      body: '指导教师：赵敏；复现代码见 https://github.com/team-alpha/survey-2026 。',
      source: '',
    },
  ];
  liveDoc.slides = [
    {
      id: 'sl-1',
      title: '答辩汇报首页',
      body: '联系电话：13700112233',
      aside: '',
      notes: '本校学生实地走访记录',
      layout: 'cover',
      objects: [],
    },
  ];

  let updateMsg = '';
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: liveDoc,
    onUpdateReport: (next, msg) => {
      liveDoc = next;
      updateMsg = msg;
    },
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const sanitizeBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n).includes('一键全稿 12 维匿名脱敏'));
  assert.ok(sanitizeBtn, '提供 onUpdateReport 且存在泄露时应显示一键全稿匿名脱敏按钮');

  sanitizeBtn.props.onClick();
  await flushAsync();
  vmSteering.render({ content: liveDoc });

  assert.match(updateMsg, /已执行全稿 12 维双盲匿名脱敏/u);
  const cardAfter = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.equal(cardAfter.props.open, false, '脱敏清零后核定卡应恢复全绿并自动收起');
  assert.match(extractNodeText(cardAfter), /12\/12 维通过/u);
});

test('CI-FE-30.101 — SteeringAnnotationStudio.tsx 检出“核心统计结论未经人工核验”违规声称时展开红线告警并支持一键加入整改要求', async () => {
  const unverified = createEditorContent();
  unverified.report = [
    {
      id: 's-model',
      title: '五、回归模型结论',
      body: '本章核心统计结论未经人工核验，直接采信自动输出结果。',
      source: '',
    },
  ];

  const notes = [];
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: unverified,
    steeringNotes: [],
    onAddSteering: (note) => notes.push(note),
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-ai-compliance-card');
  assert.equal(card.props.open, true);

  const violationList = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'ai-boundary-violation-list');
  assert.ok(violationList);
  const addFixBtn = collectTreeNodes(violationList).find(
    (n) => n.type === 'button' && extractNodeText(n) === '+ 加入要求',
  );
  addFixBtn.props.onClick();
  assert.equal(notes.length, 1);
  assert.match(notes[0], /双人复核全部统计量、自由度/u);
});

test('CI-FE-30.102 — SteeringAnnotationStudio.tsx 点击“复制披露台账 .md”与“下载披露台账 .md”分别写入剪贴板并触发规范文件名下载', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制披露台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  assert.equal(vmSteering.clipboardWrites.length, 1);
  assert.match(vmSteering.clipboardWrites[0], /五阶段人机权责边界核定三线表/u);

  const downloadBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载披露台账 .md');
  downloadBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  assert.equal(vmSteering.downloads.length, 1);
  assert.equal(
    vmSteering.downloads[0].download,
    '06_双盲匿名核验与智能辅助工具规范披露台账.md',
  );
});

test('CI-FE-30.103 — SteeringAnnotationStudio.tsx 无剪贴板权限时点击“复制披露台账 .md”优雅降级更新状态栏提示而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm({ disableClipboard: true });
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制披露台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  const statusBar = vmSteering
    .allNodes()
    .find((n) => n.props?.role === 'status');
  assert.match(extractNodeText(statusBar), /暂不支持直接写入剪贴板.*下载披露台账 \.md/u);
});

test('CI-FE-30.104 — SteeringAnnotationStudio.tsx 五阶段人机权责边界核定表四列表头与五大阶段顺序完整性门禁', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const tableNode = vmSteering
    .allNodes()
    .find((n) => n.type === 'table' && n.props?.['aria-label'] === '五阶段人机权责边界核定表');
  assert.ok(tableNode);

  const headerTexts = collectTreeNodes(tableNode)
    .filter((n) => n.type === 'th')
    .map(extractNodeText);
  assert.deepEqual(headerTexts, [
    '研究阶段',
    '智能辅助工具参与边界',
    '研究团队主导职责与人工核验动作',
    '红线合规状态',
  ]);

  const tableText = extractNodeText(tableNode);
  for (const stageTitle of [
    '（1）选题界定与文献脉络梳理',
    '（2）问卷设计与量表构念操作化',
    '（3）实地抽样与原始数据采集',
    '（4）统计建模与参数自由度核验',
    '（5）正文学术润色与三线表排版',
  ]) {
    assert.equal(tableText.includes(stageTitle), true, `五阶段表缺少阶段: ${stageTitle}`);
  }
});

test('CI-FE-30.105 — 导出《06_双盲匿名核验与智能辅助工具规范披露台账.md》全文排版与学术术语纯净度门禁', async () => {
  const pack = await getSampleRichPack();
  const ledger = blindComplianceMod.buildBlindAndAiComplianceLedger(pack.report);
  assert.equal(ledger.ledgerFileName, '06_双盲匿名核验与智能辅助工具规范披露台账.md');
  assert.doesNotMatch(ledger.markdown, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(ledger.markdown, /[{}]/u);
  assert.doesNotMatch(ledger.markdown, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.equal(ledger.markdown.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['Pro', 'mpt'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ]) {
    assert.equal(ledger.markdown.includes(banned), false, `披露台账严禁出现违禁词: ${banned}`);
  }
  assert.match(ledger.markdown, /智能辅助工具/u);
  assert.match(ledger.markdown, /研究指令/u);
});

test('CI-FE-30.106 — SubmissionPreflight.tsx 独立文件上传模式联动自定义身份词：拖入含团队代号文件名时实时检出第 12 维敏感词', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  await preflight.settle();

  const termsBox = preflight
    .allNodes()
    .find((n) => n.type === 'textarea' && n.props?.id === 'preflight-terms');
  assert.ok(termsBox);
  termsBox.props.onChange({ target: { value: '星澜数智实验班' } });
  preflight.render();

  const fileInputNode = preflight
    .allNodes()
    .find((n) => n.type === 'input' && n.props?.['aria-label'] === '选择待检查文件');
  assert.ok(fileInputNode);
  fileInputNode.props.onChange({
    target: {
      files: [
        {
          name: '星澜数智实验班_参赛调查报告正本卷.docx',
          size: 256_000,
          lastModified: 1700000000000,
          arrayBuffer: async () => new ArrayBuffer(16),
        },
      ],
      value: 'mock.docx',
    },
  });
  preflight.render();

  const passBadge = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-scan-pass-badge');
  assert.equal(extractNodeText(passBadge), '11 / 12 维通过');

  const hitList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'blind-leak-hit-list');
  assert.ok(hitList);
  assert.match(extractNodeText(hitList), /自定义.*敏感词/u);
  assert.match(extractNodeText(hitList), /匿名调研主体/u);
});

// ============================================================================
// Wave 42: QaDefenseStudio [data-testid="oral-script-integrity-badge"]
//        + SubmissionPreflight [data-testid="fdr-triangulation-preflight-pill"]
// ============================================================================

test('CI-FE-30.107 — QaDefenseStudio.tsx 静态 AST 门禁：挂载 oral-script-integrity-badge，纯 LF、零裸色值、零禁用括号且仅按需动态加载演练引擎', () => {
  const qaSrc = fs.readFileSync(
    new URL('../components/agent/studios/QaDefenseStudio.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(qaSrc.includes('\r\n'), false);
  assert.doesNotMatch(qaSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(qaSrc, /#[0-9a-fA-F]{6}\b/u);
  assert.equal(qaSrc.includes(QA_SLASH_TOKEN), false);
  assert.match(qaSrc, /data-testid="oral-script-integrity-badge"/u);
  assert.match(qaSrc, /data-testid="oral-script-integrity-issues"/u);
});

test('CI-FE-30.108 — QaDefenseStudio.tsx 首屏同步渲染挂载口播质检占位态，settle 后更新为 10/10 页整句零截断·零重复且无告警列表', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });

  assert.equal(studio.getRehearsalLoadCount(), 0);
  const badgeBefore = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.ok(badgeBefore, '首屏须渲染 oral-script-integrity-badge 占位徽章');
  assert.match(extractNodeText(badgeBefore), /讲稿整句与括号质检待载入/u);

  await studio.settle();
  assert.equal(studio.getRehearsalLoadCount(), 1);
  const badgeAfter = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.equal(extractNodeText(badgeAfter), '10/10 页整句零截断·零重复');
  assert.equal(
    studio.allNodes().some((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues'),
    false,
  );
});

const ORAL_INTEGRITY_FLAGSHIP_TOPICS = [
  { idx: '109', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '110', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '111', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '112', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
];

for (const { idx, topic } of ORAL_INTEGRITY_FLAGSHIP_TOPICS) {
  test(`CI-FE-30.${idx} — QaDefenseStudio 在旗舰课题（${topic.slice(0, 12)}…）全案达成 10/10 页整句零截断·零重复与黄金配速`, async () => {
    const pack = await buildRichDemoPack(topic);
    const studio = mountQaDefenseStudio({
      content: pack.report,
      highlightTerms: [],
      onHighlightChange: () => {},
      onJumpToSection: () => {},
    });
    await studio.settle();

    const badge = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
    assert.equal(extractNodeText(badge), '10/10 页整句零截断·零重复');

    const simCard = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
    assert.match(extractNodeText(simCard), /舒适带 10\/10 页/u);
    assert.match(extractNodeText(simCard), /配速达标可上场/u);
  });
}

test('CI-FE-30.113 — QaDefenseStudio.tsx 注入未闭合括号口播稿时：徽章实时翻转为待修整口播断句并列出未闭合括号页码', async () => {
  const pack = await getSampleRichPack();
  const basePack = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  const brokenScripts = basePack.slideTimings.map((st, idx) =>
    idx === 2 ? '在抽样与质控环节，团队执行三阶段分层抽样（见第三章抽样框分配表。' : st.oralScript,
  );

  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
    customSlideScripts: brokenScripts,
  });
  await studio.settle();

  const badge = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.match(extractNodeText(badge), /待修整口播断句/u);

  const issueList = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues');
  assert.ok(issueList);
  assert.match(extractNodeText(issueList), /第 3 页口播稿存在未闭合或孤立括号/u);
});

test('CI-FE-30.114 — QaDefenseStudio.tsx 注入未闭合中文引号口播稿时：实时触发未闭合引号修复提示', async () => {
  const pack = await getSampleRichPack();
  const basePack = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  const brokenScripts = basePack.slideTimings.map((st, idx) =>
    idx === 5 ? '受访群体内部呈现鲜明的“高敏求稳与体验优先分化特征。' : st.oralScript,
  );

  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
    customSlideScripts: brokenScripts,
  });
  await studio.settle();

  const issueList = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues');
  assert.ok(issueList);
  assert.match(extractNodeText(issueList), /第 6 页口播稿存在未闭合引号/u);
});

test('CI-FE-30.115 — QaDefenseStudio.tsx 注入重复拼接同一垫句口播稿时：精准拦截重复句子并标明页码', async () => {
  const pack = await getSampleRichPack();
  const basePack = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  const repeatedScripts = basePack.slideTimings.map((st, idx) =>
    idx === 0
      ? '各位评委老师好，下面汇报核心研究命题。相关统计证据详见正本对应图表与独立附录卷台账。相关统计证据详见正本对应图表与独立附录卷台账。'
      : st.oralScript,
  );

  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
    customSlideScripts: repeatedScripts,
  });
  await studio.settle();

  const issueList = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues');
  assert.ok(issueList);
  assert.match(extractNodeText(issueList), /第 1 页口播稿存在重复句子/u);
});

test('CI-FE-30.116 — QaDefenseStudio.tsx 注入逐字符硬切半截词（如“设计效。”）口播稿时：精准拦截半截断词', async () => {
  const pack = await getSampleRichPack();
  const basePack = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  const truncatedScripts = basePack.slideTimings.map((st, idx) =>
    idx === 3 ? '进入潜变量测量检验，我们核算了样本加权校准后的设计效。' : st.oralScript,
  );

  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
    customSlideScripts: truncatedScripts,
  });
  await studio.settle();

  const issueList = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues');
  assert.ok(issueList);
  assert.match(extractNodeText(issueList), /第 4 页口播稿检出半截断词/u);
});

test('CI-FE-30.117 — SubmissionPreflight.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 fdr-and-triangulation-weaver，按需动态挂载胶囊', () => {
  const preflightSrc = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    preflightSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('fdr-and-triangulation-weaver')),
    false,
    `SubmissionPreflight.tsx 严禁顶层同步值导入 fdr-and-triangulation-weaver: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(preflightSrc, /import\(['"]@\/lib\/fdr-and-triangulation-weaver['"]\)/u);
  assert.match(preflightSrc, /data-testid="fdr-triangulation-preflight-pill"/u);
});

test('CI-FE-30.118 — SubmissionPreflight.tsx 空载首屏 0 次同步加载 fdr-and-triangulation-weaver，settle 后仅缓存加载 1 次', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  assert.equal(preflight.getFdrTriLoadCount(), 0);

  const pillSync = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  assert.ok(pillSync, '首屏须渲染 fdr-triangulation-preflight-pill');
  assert.match(extractNodeText(pillSync), /按需核验就绪/u);

  await preflight.settle();
  assert.equal(preflight.getFdrTriLoadCount(), 1);
  preflight.render();
  assert.equal(preflight.getFdrTriLoadCount(), 1, '缓存动态加载严禁在重渲染时重复请求模块');
});

for (const { idx, topic } of [
  { idx: '119', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '120', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '121', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '122', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
]) {
  test(`CI-FE-30.${idx} — SubmissionPreflight 在旗舰课题（${topic.slice(0, 12)}…）挂载胶囊达成双重方法核验通过`, async () => {
    const pack = await buildRichDemoPack(topic);
    const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
    await preflight.settle();

    const pill = preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
    const txt = extractNodeText(pill);
    assert.match(txt, /双重方法核验通过/u);
    assert.match(txt, /多重检验校正与混合三角互证核验通过/u);
    assert.match(txt, /BH-FDR 族误差控制：已就绪/u);
    assert.match(txt, /质性定量 1:1 互证：已衔接/u);
  });
}

test('CI-FE-30.123 — SubmissionPreflight.tsx 检出密集并列 >= 6 处显著性检验却未附 BH-FDR / Holm 校正时：精准告警待补校正', async () => {
  const unadjusted = createEditorContent();
  unadjusted.report = [
    {
      id: 's-multi',
      title: '四、多维度分组差异比较',
      body: '逐项双变量比较显示：指标一 p = 0.012，指标二 p = 0.024，指标三 p = 0.031，指标四 p = 0.018，指标五 p = 0.042，指标六 p = 0.009，指标七 p = 0.027，各组差异全部显著。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: unadjusted });
  await preflight.settle();

  const pill = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  const txt = extractNodeText(pill);
  assert.match(txt, /检出方法衔接缺口/u);
  assert.match(txt, /密集并列检验待补 BH-FDR q 值校正/u);
  assert.match(txt, /BH-FDR 族误差控制：待补校正/u);
});

test('CI-FE-30.124 — SubmissionPreflight.tsx 检出独立质性访谈叙述却零构念映射与三角互证时：精准告警待建矩阵', async () => {
  const orphanQual = createEditorContent();
  orphanQual.report = [
    {
      id: 's-qual',
      title: '三、半结构化深度访谈摘录',
      body: '研究团队对 12 名受访者开展半结构化访谈与开放式编码，记录了大量日常消费感受原话。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: orphanQual });
  await preflight.settle();

  const pill = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  const txt = extractNodeText(pill);
  assert.match(txt, /检出方法衔接缺口/u);
  assert.match(txt, /质性访谈待补量表构念三角互证表/u);
  assert.match(txt, /质性定量 1:1 互证：待建矩阵/u);
});

test('CI-FE-30.125 — SubmissionPreflight.tsx 同时存在未校正密集检验与孤立访谈时点亮双重缺口，补入方法快照后恢复通过', async () => {
  const dualGap = createEditorContent();
  dualGap.version = 3;
  dualGap.report = [
    {
      id: 's-both',
      title: '四、深度访谈与多组检验',
      body: '半结构化访谈与逐项比较结果如下：p = 0.011，p = 0.015，p = 0.022，p = 0.029，p = 0.034，p = 0.041。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: dualGap });
  await preflight.settle();

  const pillBefore = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  assert.match(extractNodeText(pillBefore), /待补 BH-FDR 多重校正与定性定量三角互证/u);

  const repaired = {
    ...dualGap,
    quality: {
      version: 1,
      results: [
        { id: 'r-fdr', method: 'fdr-multiplicity', title: 'BH-FDR 校正', summary: '已校正' },
        { id: 'r-tri', method: 'mixed-triangulation', title: '三角互证', summary: '已互证' },
      ],
      findings: [],
    },
  };
  preflight.render({ content: repaired });

  const pillAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  assert.match(extractNodeText(pillAfter), /双重方法核验通过/u);
});

test('CI-FE-30.126 — SubmissionPreflight.tsx 挂载标准三角互证附录节（upsertMixedTriangulationAppendix）后自动识别质性定量已衔接', async () => {
  const withQual = createEditorContent();
  withQual.report = [
    {
      id: 's-qual',
      title: '二、前哨深度访谈探索',
      body: '开展半结构化访谈梳理核心体验诉求。',
      source: '',
    },
  ];
  const withAppendix = fdrTriangulationMod.upsertMixedTriangulationAppendix(withQual);

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: withAppendix });
  await preflight.settle();

  const pill = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill');
  assert.match(extractNodeText(pill), /质性定量 1:1 互证：已衔接/u);
  assert.match(extractNodeText(pill), /双重方法核验通过/u);
});

test('CI-FE-30.127 — QaDefenseStudio.tsx 政企内参防线与演练舱联合边界：预调查 n=48 与理论模型专名零误判且口播 10/10 整句闭合', async () => {
  const tricky = createEditorContent();
  tricky.title = '数字学习平台持续使用调查';
  tricky.report = [
    {
      id: 's-sample',
      title: '二、抽样与预调查纯化',
      body: '预调查阶段回收小样本 n = 48 用于题项纯化；正式调查回收有效总样本 n = 516，依托技术接受模型与结构方程模型构建理论框架。',
      source: '',
    },
    {
      id: 's-cluster',
      title: '五、异质性分群',
      body: '聚类识别出第 1 类（深度研学自驱群）与第 2 类（考前冲刺观望群）两类核心受访群体。',
      source: '',
    },
  ];

  const studio = mountQaDefenseStudio({
    content: tricky,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const adoptionCard = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'executive-adoption-defense-card');
  const adoptionTxt = extractNodeText(adoptionCard);
  assert.equal(adoptionTxt.includes('n = 48'), false, '严禁将预调查 n = 48 误抓为正式样本边界');
  assert.equal(
    adoptionTxt.includes('面向技术接受模型') || adoptionTxt.includes('针对技术接受模型'),
    false,
    '严禁将技术接受模型误判为目标客群',
  );

  const oralBadge = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.equal(extractNodeText(oralBadge), '10/10 页整句零截断·零重复');
});

test('CI-FE-30.128 — Wave 42 新增口播质检徽章与预检互证胶囊全量渲染文本去技术化与排版门禁', async () => {
  const pack = await getSampleRichPack();
  const studio = mountQaDefenseStudio({
    content: pack.report,
    highlightTerms: [],
    onHighlightChange: () => {},
    onJumpToSection: () => {},
  });
  await studio.settle();

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const combinedUiCopy = [
    extractNodeText(
      studio.allNodes().find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card'),
    ),
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'fdr-triangulation-preflight-pill'),
    ),
  ].join('\n');

  assert.doesNotMatch(combinedUiCopy, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(combinedUiCopy, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(combinedUiCopy, /\bp\s*=\s*0\.000\b/iu);
  assert.equal(combinedUiCopy.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ]) {
    assert.equal(combinedUiCopy.includes(banned), false, `渲染文案严禁包含违禁词: ${banned}`);
  }
});

// ============================================================================
// Wave 43: DefenseStudio.tsx [data-testid="defense-rehearsal-simulator-card"]
//        + SubmissionPreflight.tsx [data-testid="cross-chapter-consistency-card"]
// ============================================================================

test('CI-FE-30.129 — DefenseStudio.tsx 静态 AST 懒加载与卫生门禁：顶层 0 次静态值导入演练引擎、纯 LF、零裸色值、零空 data-testid', () => {
  const defenseStudioSrc = fs.readFileSync(
    new URL('../components/defense/DefenseStudio.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(defenseStudioSrc.includes('\r\n'), false);
  assert.doesNotMatch(defenseStudioSrc, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(defenseStudioSrc, /#[0-9a-fA-F]{6}\b/u);
  assert.equal(defenseStudioSrc.includes(QA_SLASH_TOKEN), false);
  assert.doesNotMatch(defenseStudioSrc, /data-testid\s*=\s*['"`]\s*['"`]/u);

  const sf = ts.createSourceFile(
    'DefenseStudio.tsx',
    defenseStudioSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some(
      (s) => s.includes('defense-rehearsal-simulator') || s.includes('editor-model'),
    ),
    false,
    `DefenseStudio.tsx 严禁顶层同步值导入演练引擎或编辑器模型: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(defenseStudioSrc, /import\(['"]@\/lib\/defense-rehearsal-simulator['"]\)/u);
  assert.match(defenseStudioSrc, /data-testid="defense-rehearsal-simulator-card"/u);
  assert.match(defenseStudioSrc, /data-testid="oral-script-integrity-badge"/u);
});

test('CI-FE-30.130 — DefenseStudio.tsx 无参默认挂载（顶部主导航 答辩 -> 答辩准备）：首屏 0 同步加载，settle 后渲染 10 页配速表与 6 组追问卡且零空 testid', async () => {
  const studio = mountDefenseStudioVm();
  assert.equal(studio.getRehearsalLoadCount(), 0);
  assert.equal(studio.getEditorModelLoadCount(), 0);

  for (const node of studio.allNodes()) {
    if (node.props && Object.hasOwn(node.props, 'data-testid')) {
      assert.notEqual(
        node.props['data-testid'],
        '',
        'DefenseStudio 节点严禁输出空字符串 data-testid=""',
      );
    }
  }

  const cardBefore = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
  assert.ok(cardBefore, '主界面须挂载 defense-rehearsal-simulator-card');
  const badgeBefore = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.ok(badgeBefore);
  assert.match(extractNodeText(badgeBefore), /讲稿整句与括号质检待载入/u);

  await studio.settle();
  assert.equal(studio.getRehearsalLoadCount(), 1);
  assert.equal(studio.getEditorModelLoadCount(), 1);

  const badgeAfter = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.equal(extractNodeText(badgeAfter), '10/10 页整句零截断·零重复');

  const paceTable = studio
    .allNodes()
    .find((n) => n.type === 'table' && n.props?.['aria-label'] === '10 页 600 秒黄金语速配速表');
  assert.ok(paceTable);
  const paceRows = collectTreeNodes(paceTable).filter((n) => n.type === 'tr');
  assert.equal(paceRows.length, 11, '1 行表头 + 10 行逐页配速');

  const chainCards = studio
    .allNodes()
    .filter((n) => String(n.props?.['data-testid'] ?? '').startsWith('crossexam-chain-'));
  assert.equal(chainCards.length, 6, '应完整渲染 6 组评委一阶/二阶连环追问折叠卡');
});

test('CI-FE-30.131 — DefenseStudio.tsx 传入空字符串或纯空白 testId 时自动归一化为 undefined 杜绝 data-testid=""', async () => {
  const studioEmpty = mountDefenseStudioVm({ testId: '   ' });
  const rootSection = studioEmpty.allNodes().find((n) => n.props?.id === 'defense');
  assert.ok(rootSection);
  assert.equal(rootSection.props['data-testid'], undefined);

  const studioNamed = mountDefenseStudioVm({ testId: 'workspace-defense-root' });
  const namedSection = studioNamed.allNodes().find((n) => n.props?.id === 'defense');
  assert.equal(namedSection.props['data-testid'], 'workspace-defense-root');
});

test('CI-FE-30.132 — DefenseStudio.tsx 无 content 入参但 localStorage 存有报告草稿时自动读取草稿构建演练手卡', async () => {
  const customDraft = createEditorContent();
  customDraft.title = '滨海夜市青年消费满意度调查';
  const studio = mountDefenseStudioVm(
    {},
    {
      localStorageEntries: {
        'evix.agent.report-draft.v1:user-1': JSON.stringify(customDraft),
      },
    },
  );
  await studio.settle();

  const copyBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制全套演练手卡 .md');
  copyBtn.props.onClick();
  await flushAsync();
  assert.equal(studio.clipboardWrites.length, 1);
  assert.match(studio.clipboardWrites[0], /滨海夜市青年消费满意度调查/u);
});

for (const { idx, topic } of [
  { idx: '133', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '134', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '135', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '136', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
]) {
  test(`CI-FE-30.${idx} — DefenseStudio 在旗舰课题（${topic.slice(0, 12)}…）达成 10/10 舒适带、口播整句零重复与 0 次额外回退加载`, async () => {
    const pack = await buildRichDemoPack(topic);
    const studio = mountDefenseStudioVm({ content: pack.report });
    await studio.settle();

    assert.equal(studio.getRehearsalLoadCount(), 1);
    assert.equal(studio.getEditorModelLoadCount(), 0, '传入 content 时无须动态加载 editor-model 回退');

    const simCard = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card');
    assert.match(extractNodeText(simCard), /舒适带 10\/10 页/u);
    assert.match(extractNodeText(simCard), /配速达标可上场/u);

    const badge = studio
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
    assert.equal(extractNodeText(badge), '10/10 页整句零截断·零重复');
  });
}

test('CI-FE-30.137 — DefenseStudio.tsx 注入未闭合括号与重复垫句口播稿时：徽章翻转为待修整口播断句并列出异常页码', async () => {
  const pack = await getSampleRichPack();
  const base = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report);
  const broken = base.slideTimings.map((st, idx) =>
    idx === 1
      ? '承接痛点，我们建立测量构念映射（见第二章表二。相关统计证据详见正本对应图表。相关统计证据详见正本对应图表。'
      : st.oralScript,
  );

  const studio = mountDefenseStudioVm({ content: pack.report, customSlideScripts: broken });
  await studio.settle();

  const badge = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-badge');
  assert.match(extractNodeText(badge), /待修整口播断句/u);

  const issues = studio
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'oral-script-integrity-issues');
  assert.ok(issues);
  assert.match(extractNodeText(issues), /第 2 页口播稿存在未闭合或孤立括号/u);
  assert.match(extractNodeText(issues), /第 2 页口播稿存在重复句子/u);
});

test('CI-FE-30.138 — DefenseStudio.tsx 点击“复制全套演练手卡 .md”与“下载计时与追问手卡 .md”写入剪贴板并触发规范文件名下载', async () => {
  const pack = await getSampleRichPack();
  const studio = mountDefenseStudioVm({ content: pack.report });
  await studio.settle();

  const copyBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制全套演练手卡 .md');
  copyBtn.props.onClick();
  await flushAsync();
  studio.render();

  assert.equal(studio.clipboardWrites.length, 1);
  assert.match(studio.clipboardWrites[0], /600 秒|二阶追问|追问链/u);

  const dlBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载计时与追问手卡 .md');
  dlBtn.props.onClick();
  studio.render();

  assert.equal(studio.downloads.length, 1);
  assert.equal(
    studio.downloads[0].download,
    '05_总决赛10分钟陈述计时手卡与二阶追问预案.md',
  );
});

test('CI-FE-30.139 — DefenseStudio.tsx 无剪贴板权限时点击“复制全套演练手卡 .md”优雅降级提示下载文件而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const studio = mountDefenseStudioVm({ content: pack.report }, { disableClipboard: true });
  await studio.settle();

  const copyBtn = studio
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制全套演练手卡 .md');
  copyBtn.props.onClick();
  await flushAsync();
  studio.render();

  const statusTexts = studio
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusTexts, /暂不支持直接写入剪贴板.*下载计时与追问手卡 \.md/u);
});

test('CI-FE-30.140 — DefenseStudio.tsx 原有题库切换、工作区导航（含“演练与追问”跳转项）与笔记填写结构检查保持 100% 完好', async () => {
  const studio = mountDefenseStudioVm();
  await studio.settle();

  const jumpNav = studio
    .allNodes()
    .find((n) => n.type === 'nav' && n.props?.['aria-label'] === '答辩工作区导航');
  assert.ok(jumpNav);
  const navLabels = collectTreeNodes(jumpNav)
    .filter((n) => n.type === 'button')
    .map(extractNodeText);
  assert.deepEqual(navLabels, ['问题练习', '演练与追问', '时间编排', '计时彩排', '行动证据']);

  const bankRegion = studio
    .allNodes()
    .find((n) => n.props?.['aria-label'] === '答辩练习题库');
  const cardButtons = collectTreeNodes(bankRegion).filter((n) => n.type === 'button');
  assert.ok(cardButtons.length >= 5);
  cardButtons[1].props.onClick();
  studio.render();
  assert.equal(
    collectTreeNodes(
      studio.allNodes().find((n) => n.props?.['aria-label'] === '答辩练习题库'),
    ).filter((n) => n.type === 'button')[1].props['aria-pressed'],
    true,
  );
});

test('CI-FE-30.141 — SubmissionPreflight.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 cross-chapter-consistency-ledger，按需挂载对账卡', () => {
  const preflightSrc = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    preflightSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('cross-chapter-consistency-ledger')),
    false,
    `SubmissionPreflight.tsx 严禁顶层同步值导入 cross-chapter-consistency-ledger: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(preflightSrc, /import\(['"]@\/lib\/cross-chapter-consistency-ledger['"]\)/u);
  assert.match(preflightSrc, /data-testid="cross-chapter-consistency-card"/u);
});

test('CI-FE-30.142 — SubmissionPreflight.tsx 空载首屏 0 次同步加载跨章一致性引擎，settle 后仅缓存加载 1 次并呈现零冲突状态', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  assert.equal(preflight.getConsistencyLoadCount(), 0);

  const cardSync = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card');
  assert.ok(cardSync, '首屏须渲染 cross-chapter-consistency-card');
  assert.match(extractNodeText(cardSync), /5 载体对账就绪/u);

  await preflight.settle();
  assert.equal(preflight.getConsistencyLoadCount(), 1);
  preflight.render();
  assert.equal(preflight.getConsistencyLoadCount(), 1, '缓存动态加载严禁重复请求模块');

  const cardAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card');
  assert.match(extractNodeText(cardAfter), /五载体统计口径 100% 零冲突/u);
});

test('CI-FE-30.143 — SubmissionPreflight.tsx 点击“复制一致性对账单 .md”与“下载一致性对账单 .md”写入剪贴板并下载 08_全卷跨章统计口径与图表数值一致性对账单.md', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: true, content: pack.report });
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制一致性对账单 .md');
  assert.ok(copyBtn);
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.clipboardWrites.length, 1);
  assert.match(preflight.clipboardWrites[0], /跨章统计口径|一致性对账/u);

  const dlBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载一致性对账单 .md');
  assert.ok(dlBtn);
  dlBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.downloads.length, 1);
  assert.equal(
    preflight.downloads[0].download,
    '08_全卷跨章统计口径与图表数值一致性对账单.md',
  );
});

test('CI-FE-30.144 — SubmissionPreflight.tsx 无剪贴板权限时点击“复制一致性对账单 .md”优雅降级提示下载文件而不抛异常', async () => {
  const preflight = mountSubmissionPreflightVm(
    { standalone: true },
    { disableClipboard: true },
  );
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制一致性对账单 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  const statusText = preflight
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusText, /暂不支持直接写入剪贴板.*下载一致性对账单 \.md/u);
});

for (const { idx, topic } of [
  { idx: '145', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '146', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '147', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '148', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
]) {
  test(`CI-FE-30.${idx} — SubmissionPreflight 在旗舰课题（${topic.slice(0, 12)}…）五载体跨章一致性对账达成 5/5 载体零冲突`, async () => {
    const pack = await buildRichDemoPack(topic);
    const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
    await preflight.settle();

    const card = preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card');
    const txt = extractNodeText(card);
    assert.match(txt, /五载体统计口径 100% 零冲突/u);
    assert.match(txt, /5\/5 载体零冲突/u);
    assert.equal(
      preflight.allNodes().some((n) => n.props?.['data-testid'] === 'cross-chapter-conflict-list'),
      false,
    );
  });
}

test('CI-FE-30.149 — SubmissionPreflight.tsx 检出摘要正式有效样本量（n = 624）与正本抽样章（n = 580）矛盾时精准标出冲突载体与基准值', async () => {
  const contradicted = createEditorContent();
  contradicted.report = [
    {
      id: 's-abs',
      title: '摘要',
      body: '本研究共回收正式有效总样本 n = 624 份，实证探讨核心服务质量维度的关联路径。',
      source: '',
    },
    {
      id: 's-sample',
      title: '二、抽样设计与样本质控',
      body: '经四阶严格清洗后，最终保留正式有效总样本 n = 580 份进入后续回归建模。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: contradicted });
  await preflight.settle();

  const card = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card');
  assert.match(extractNodeText(card), /检出跨章\/跨载体数值冲突/u);

  const conflictList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-conflict-list');
  assert.ok(conflictList, '跨章样本量打架时须渲染 cross-chapter-conflict-list');
  assert.match(extractNodeText(conflictList), /624/u);
  assert.match(extractNodeText(conflictList), /580/u);
});

test('CI-FE-30.150 — SubmissionPreflight.tsx 检出路演幻灯片模型调整 R²（0.680）与正本回归章（0.506）失配时精准定位幻灯片冲突', async () => {
  const slideMismatch = createEditorContent();
  slideMismatch.report = [
    {
      id: 's-reg',
      title: '五、多元线性回归分析',
      body: '正式有效样本 n = 520，核心多元回归方程调整 R² = 0.506，整体 F 检验显著。',
      source: '',
    },
  ];
  slideMismatch.slides = Array.from({ length: 10 }, (_, idx) => ({
    id: `sl-${idx + 1}`,
    title: idx === 4 ? '第五页 核心回归模型结论' : `第 ${idx + 1} 页汇报概览`,
    body:
      idx === 4
        ? '正式有效样本 n = 520，多元回归模型调整 R² = 0.680，解释力突出。'
        : '围绕调研抽样框稳步推进实证核验。',
    aside: '',
    notes: '',
    layout: 'content',
  }));

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: slideMismatch });
  await preflight.settle();

  const conflictList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-conflict-list');
  assert.ok(conflictList, '幻灯片与正本 R² 打架时须渲染冲突明细');
  assert.match(extractNodeText(conflictList), /0\.68/u);
  assert.match(extractNodeText(conflictList), /0\.506/u);
});

test('CI-FE-30.151 — SubmissionPreflight.tsx 跨章冲突修复闭环：修正冲突幻灯片数值对齐正本后立即恢复 5/5 载体零冲突', async () => {
  const broken = createEditorContent();
  broken.report = [
    {
      id: 's-reg',
      title: '四、信效度与回归分析',
      body: '正式有效总样本 n = 510，总量表 Cronbach\'s α = 0.892，调整 R² = 0.518。',
      source: '',
    },
  ];
  broken.slides = Array.from({ length: 10 }, (_, idx) => ({
    id: `sl-fix-${idx + 1}`,
    title: `第 ${idx + 1} 页`,
    body: idx === 3 ? '正式有效总样本 n = 640，调整 R² = 0.518。' : '稳健推进实证分析。',
    aside: '',
    notes: '',
    layout: 'content',
  }));

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: broken });
  await preflight.settle();
  assert.match(
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card'),
    ),
    /检出冲突/u,
  );

  const fixed = {
    ...broken,
    slides: broken.slides.map((sl, idx) =>
      idx === 3 ? { ...sl, body: '正式有效总样本 n = 510，调整 R² = 0.518。' } : sl,
    ),
  };
  preflight.render({ content: fixed });

  const cardFixed = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card');
  assert.match(extractNodeText(cardFixed), /5\/5 载体零冲突/u);
  assert.equal(
    preflight.allNodes().some((n) => n.props?.['data-testid'] === 'cross-chapter-conflict-list'),
    false,
  );
});

test('CI-FE-30.152 — Wave 43 新增 DefenseStudio 演练舱、预检五载体一致性卡与 08 对账单 Markdown 去技术化纯净度门禁', async () => {
  const pack = await getSampleRichPack();
  const defenseStudio = mountDefenseStudioVm({ content: pack.report });
  await defenseStudio.settle();

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const consistencyLedger = crossConsistencyMod.buildCrossChapterConsistencyLedger(pack.report);
  assert.equal(
    consistencyLedger.ledgerFileName,
    '08_全卷跨章统计口径与图表数值一致性对账单.md',
  );

  const combinedText = [
    extractNodeText(
      defenseStudio.allNodes().find((n) => n.props?.['data-testid'] === 'defense-rehearsal-simulator-card'),
    ),
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'cross-chapter-consistency-card'),
    ),
    consistencyLedger.markdown,
  ].join('\n');

  assert.doesNotMatch(combinedText, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(combinedText, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(combinedText, /\bp\s*=\s*0\.000\b/iu);
  assert.equal(combinedText.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ]) {
    assert.equal(combinedText.includes(banned), false, `全量文本严禁包含违禁词: ${banned}`);
  }
});

// ============================================================================
// Wave 44: SubmissionPreflight.tsx + SteeringAnnotationStudio.tsx
// 第十七届正本 65 页篇幅配比与图表密度精算卡 ([data-testid="page-budget-density-card"])
// ============================================================================

test('CI-FE-30.153 — SubmissionPreflight.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 page-budget-and-density-planner，按需挂载精算卡', () => {
  const preflightSrc = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    preflightSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('page-budget-and-density-planner')),
    false,
    `SubmissionPreflight.tsx 严禁顶层同步值导入 page-budget-and-density-planner: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(preflightSrc, /import\(['"]@\/lib\/page-budget-and-density-planner['"]\)/u);
  assert.match(preflightSrc, /data-testid="page-budget-density-card"/u);
  assert.match(preflightSrc, /data-testid="page-budget-water-bar"/u);
});

test('CI-FE-30.154 — SteeringAnnotationStudio.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 page-budget-and-density-planner，按需挂载精算卡', () => {
  const steeringSrc = fs.readFileSync(
    new URL('../components/agent/studios/SteeringAnnotationStudio.tsx', import.meta.url),
    'utf8',
  );
  const sf = ts.createSourceFile(
    'SteeringAnnotationStudio.tsx',
    steeringSrc,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('page-budget-and-density-planner')),
    false,
    `SteeringAnnotationStudio.tsx 严禁顶层同步值导入 page-budget-and-density-planner: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(steeringSrc, /import\(['"]@\/lib\/page-budget-and-density-planner['"]\)/u);
  assert.match(steeringSrc, /data-testid="page-budget-density-card"/u);
});

test('CI-FE-30.155 — SubmissionPreflight.tsx 空载首屏 0 次同步加载篇幅精算模块，settle 后仅缓存加载 1 次并展示水位条与六大板块表', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  assert.equal(preflight.getPageBudgetLoadCount(), 0);

  const cardSync = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
  assert.ok(cardSync, '首屏须挂载 page-budget-density-card');
  assert.match(extractNodeText(cardSync), /65 页精算就绪/u);

  const waterBarSync = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-water-bar');
  assert.ok(waterBarSync);
  assert.equal(waterBarSync.props.max, 65);

  await preflight.settle();
  assert.equal(preflight.getPageBudgetLoadCount(), 1);
  preflight.render();
  assert.equal(preflight.getPageBudgetLoadCount(), 1, '缓存动态加载严禁重复请求模块');
});

for (const { idx, topic } of [
  { idx: '156', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '157', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '158', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '159', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
]) {
  test(`CI-FE-30.${idx} — SubmissionPreflight 在旗舰课题（${topic.slice(0, 12)}…）正本 65 页篇幅与密度精算达成黄金配比达标`, async () => {
    const pack = await buildRichDemoPack(topic);
    const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
    await preflight.settle();

    const card = preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
    const txt = extractNodeText(card);
    assert.match(txt, /黄金配比达标/u);
    assert.match(txt, /\/ 65 页/u);
    assert.equal(
      preflight.allNodes().some((n) => n.props?.['data-testid'] === 'page-budget-warning-list'),
      false,
    );
  });
}

for (const { idx, topic } of [
  { idx: '160', topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查' },
  { idx: '161', topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查' },
  { idx: '162', topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查' },
  { idx: '163', topic: '即时零售前置仓生鲜消费的履约体验、价格感知与复购意愿调查' },
]) {
  test(`CI-FE-30.${idx} — SteeringAnnotationStudio 在旗舰课题（${topic.slice(0, 12)}…）达成黄金配比达标且默认折叠`, async () => {
    const pack = await buildRichDemoPack(topic);
    const vmSteering = loadSteeringAnnotationVm();
    vmSteering.mount({
      content: pack.report,
      steeringNotes: [],
      onAddSteering: () => {},
      onRemoveSteering: () => {},
      annotations: [],
      onAddAnnotation: () => {},
      onToggleAnnotationStatus: () => {},
      onRemoveAnnotation: () => {},
      onRewriteWithIdea: () => {},
      onJumpToSection: () => {},
    });
    await vmSteering.settle();

    const card = vmSteering
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
    assert.ok(card);
    assert.equal(card.props.open, false, '黄金配比达标时默认折叠不打断写作');
    assert.match(extractNodeText(card), /黄金配比达标/u);
  });
}

test('CI-FE-30.164 — SteeringAnnotationStudio.tsx 首屏同步阶段 0 次加载篇幅精算引擎，settle 后仅缓存加载 1 次', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });

  assert.equal(vmSteering.getPageBudgetLoadCount(), 0);
  await vmSteering.settle();
  assert.equal(vmSteering.getPageBudgetLoadCount(), 1);
  vmSteering.render();
  assert.equal(vmSteering.getPageBudgetLoadCount(), 1);
});

test('CI-FE-30.165 — SubmissionPreflight.tsx 检出正本总页数突破 65 页红线时实时点亮超 65 页红线与正本超限预警', async () => {
  const bloated = createEditorContent();
  bloated.report = Array.from({ length: 10 }, (_, idx) => ({
    id: `s-big-${idx + 1}`,
    title: `${idx + 1}、实证回归专题第 ${idx + 1} 节`,
    body: '围绕受访群体行为差异开展多维统计估计与异质性参数检验。'.repeat(280),
    source: '',
  }));

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: bloated });
  await preflight.settle();

  const card = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
  assert.match(extractNodeText(card), /超 65 页红线/u);
  assert.match(extractNodeText(card), /正本超限预警/u);

  const warnList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-warning-list');
  assert.ok(warnList);
});

test('CI-FE-30.166 — SubmissionPreflight.tsx 检出绪论文献占比过高（> 16%）且实证重心不足（< 42%）头重脚轻结构时精准触发配比预警', async () => {
  const frontHeavy = createEditorContent();
  frontHeavy.report = [
    {
      id: 's-abs',
      title: '摘要',
      body: '围绕社区消费场景开展问卷调查与经验总结。'.repeat(25),
      source: '',
    },
    {
      id: 's-intro',
      title: '第一章 绪论与国内外文献综述',
      body: '系统梳理宏观政策演进脉络与国内外理论文献综述框架。'.repeat(180),
      source: '',
    },
    {
      id: 's-design',
      title: '第二章 调查方案与抽样设计',
      body: '介绍抽样框设计与调查执行进度安排。'.repeat(40),
      source: '',
    },
    {
      id: 's-emp',
      title: '第三章 实证回归分析',
      body: '简要汇报样本均值与回归估计结果。'.repeat(20),
      source: '',
    },
    {
      id: 's-act',
      title: '第四章 对策建议与研究结论',
      body: '结合现实痛点提出分阶段改进建议与试点考核机制。'.repeat(50),
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: frontHeavy });
  await preflight.settle();

  const warnList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-warning-list');
  assert.ok(warnList, '头重脚轻结构须触发篇幅配比预警列表');
  const txt = extractNodeText(warnList);
  assert.match(txt, /16%|42%/u);
});

test('CI-FE-30.167 — SteeringAnnotationStudio.tsx 检出单节连续 >= 3 张裸表无文字解读（堆表无述）时自动展开并支持定位章节与加入要求', async () => {
  const bareTablesDoc = createEditorContent();
  const mdTable = [
    '| 指标 | 均值 | 标准差 |',
    '| --- | --- | --- |',
    '| 维度一 | 4.12 | 0.68 |',
    '| 维度二 | 3.95 | 0.74 |',
  ].join('\n');
  bareTablesDoc.report = [
    {
      id: 's-tables',
      title: '四、样本多维交叉统计表',
      body: `${mdTable}\n\n${mdTable}\n\n${mdTable}`,
      source: '',
    },
  ];

  const jumped = [];
  const notes = [];
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: bareTablesDoc,
    steeringNotes: [],
    onAddSteering: (n) => notes.push(n),
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: (id) => jumped.push(id),
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
  assert.equal(card.props.open, true, '检出连排裸表时精算卡须自动展开');
  assert.match(extractNodeText(card), /连表无述预警/u);

  const warnList = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-warning-list');
  const jumpBtn = collectTreeNodes(warnList).find(
    (n) => n.type === 'button' && extractNodeText(n) === '定位章节',
  );
  assert.ok(jumpBtn);
  jumpBtn.props.onClick();
  assert.equal(jumped[0], 's-tables');

  const addBtn = collectTreeNodes(warnList).find(
    (n) => n.type === 'button' && extractNodeText(n) === '+ 加入要求',
  );
  addBtn.props.onClick();
  assert.equal(notes.length, 1);
});

test('CI-FE-30.168 — SteeringAnnotationStudio.tsx 检出单节 >= 2,800 字纯文字长墙无图表时自动展开并触发纯文过长预警', async () => {
  const wallDoc = createEditorContent();
  wallDoc.report = [
    {
      id: 's-wall',
      title: '三、服务体验现状纯文字叙述',
      body: '受访居民在日常社区助餐消费场景中反映出多样化的时段需求与菜品偏好细节。'.repeat(100),
      source: '',
    },
  ];

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: wallDoc,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
  assert.equal(card.props.open, true);
  assert.match(extractNodeText(card), /纯文过长预警/u);
});

test('CI-FE-30.169 — SubmissionPreflight.tsx 点击“复制篇幅精算单 .md”与“下载篇幅精算单 .md”写入剪贴板并下载 09_正本65页篇幅配比与图表密度精算单.md', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: true, content: pack.report });
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制篇幅精算单 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.clipboardWrites.length, 1);
  assert.match(preflight.clipboardWrites[0], /65 页|黄金配比|六大结构板块/u);

  const dlBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载篇幅精算单 .md');
  dlBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.downloads.length, 1);
  assert.equal(
    preflight.downloads[0].download,
    '09_正本65页篇幅配比与图表密度精算单.md',
  );
});

test('CI-FE-30.170 — SubmissionPreflight.tsx 无剪贴板权限时点击“复制篇幅精算单 .md”优雅降级提示下载文件而不抛异常', async () => {
  const preflight = mountSubmissionPreflightVm(
    { standalone: true },
    { disableClipboard: true },
  );
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制篇幅精算单 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  const statusText = preflight
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusText, /暂不支持直接写入剪贴板.*下载篇幅精算单 \.md/u);
});

test('CI-FE-30.171 — SubmissionPreflight.tsx 同时传入 content 与 onUpdateReport 时支持一键将篇幅配比台账写入独立附录卷', async () => {
  let liveDoc = createEditorContent();
  const preflight = mountSubmissionPreflightVm({
    standalone: false,
    content: liveDoc,
    onUpdateReport: (next) => {
      liveDoc = next;
    },
  });
  await preflight.settle();

  const writeBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '写入独立附录卷');
  assert.ok(writeBtn, '同时提供 content 与 onUpdateReport 时应渲染写入独立附录卷按钮');
  writeBtn.props.onClick();
  await flushAsync();

  assert.equal(
    liveDoc.report.some((s) => s.id === 'appendix-page-budget-density'),
    true,
    '点击后应幂等写入 appendix-page-budget-density 独立附录节',
  );
});

test('CI-FE-30.172 — SteeringAnnotationStudio.tsx 点击“复制篇幅精算单 .md”与“下载篇幅精算单 .md”复制并下载第 09 号精算单', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制篇幅精算单 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();
  assert.equal(vmSteering.clipboardWrites.length, 1);

  const dlBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载篇幅精算单 .md');
  dlBtn.props.onClick();
  await flushAsync();
  vmSteering.render();
  assert.equal(vmSteering.downloads.length, 1);
  assert.equal(
    vmSteering.downloads[0].download,
    '09_正本65页篇幅配比与图表密度精算单.md',
  );
});

test('CI-FE-30.173 — SteeringAnnotationStudio.tsx 无剪贴板权限时点击“复制篇幅精算单 .md”优雅降级更新状态栏提示而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm({ disableClipboard: true });
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制篇幅精算单 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  const statusBar = vmSteering.allNodes().find((n) => n.props?.role === 'status');
  assert.match(extractNodeText(statusBar), /暂不支持直接写入剪贴板.*下载篇幅精算单 \.md/u);
});

test('CI-FE-30.174 — 六大结构板块对照表五列表头与 01..06 板块顺序在 SubmissionPreflight 与 SteeringAnnotationStudio 双端严格一致', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  for (const rootNodes of [preflight.allNodes(), vmSteering.allNodes()]) {
    const tbl = rootNodes.find(
      (n) => n.type === 'table' && n.props?.['aria-label'] === '正本六大板块篇幅黄金配比对照表',
    );
    assert.ok(tbl);
    const headers = collectTreeNodes(tbl)
      .filter((n) => n.type === 'th')
      .map(extractNodeText);
    assert.deepEqual(headers, [
      '正本六大结构板块',
      '折算页数',
      '实际占比',
      '国一黄金配比基准',
      '配比状态',
    ]);
    const txt = extractNodeText(tbl);
    for (const prefix of ['01 ', '02 ', '03 ', '04 ', '05 ', '06 ']) {
      assert.equal(txt.includes(prefix), true, `缺少板块序号 ${prefix}`);
    }
  }
});

test('CI-FE-30.175 — SubmissionPreflight.tsx 篇幅超限修复闭环：将冗长章节移入独立附录节后正本立即回归 <= 65 页安全水位', async () => {
  const bloated = createEditorContent();
  bloated.report = [
    {
      id: 's-core',
      title: '四、实证建模分析',
      body: '围绕核心解释变量开展多元回归检验与边际关联估计。'.repeat(30),
      source: '',
    },
    ...Array.from({ length: 11 }, (_, idx) => ({
      id: `s-extra-${idx + 1}`,
      title: `补充统计明细第 ${idx + 1} 节`,
      body: '完整原始交叉频数与补充稳健性检验参数记录。'.repeat(320),
      source: '',
    })),
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: bloated });
  await preflight.settle();
  assert.match(
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'page-budget-density-card'),
    ),
    /超 65 页红线/u,
  );

  const movedToAppendix = {
    ...bloated,
    report: bloated.report.map((sec) =>
      sec.id.startsWith('s-extra-') ? { ...sec, title: `附录 ${sec.title}` } : sec,
    ),
  };
  preflight.render({ content: movedToAppendix });

  const cardAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'page-budget-density-card');
  assert.equal(extractNodeText(cardAfter).includes('超 65 页红线'), false);
});

test('CI-FE-30.176 — Wave 44 新增双端正本 65 页篇幅精算卡与 09 精算单 Markdown 全量文案去技术化纯净度门禁', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const plan = pageBudgetMod.buildPageBudgetAndDensityPlan(pack.report);
  assert.equal(plan.plannerFileName, '09_正本65页篇幅配比与图表密度精算单.md');

  const combinedText = [
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'page-budget-density-card'),
    ),
    extractNodeText(
      vmSteering.allNodes().find((n) => n.props?.['data-testid'] === 'page-budget-density-card'),
    ),
    plan.markdown,
  ].join('\n');

  assert.doesNotMatch(combinedText, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(combinedText, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(combinedText, /\bp\s*=\s*0\.000\b/iu);
  assert.equal(combinedText.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ]) {
    assert.equal(combinedText.includes(banned), false, `全量文本严禁包含违禁词: ${banned}`);
  }
});

// ============================================================================
// Wave 45: GB/T 7714—2015 参考文献溯源与顺序编码零孤儿核验卡 (CI-FE-30.177..202)
// ============================================================================

test('CI-FE-30.177 — SubmissionPreflight.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 citation-provenance-ledger，按需挂载引文核验卡', () => {
  const src = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('\r\n'), false);
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(src, /#[0-9A-Fa-f]{3,8}\b/u);

  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    src,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('citation-provenance-ledger')),
    false,
    `SubmissionPreflight.tsx 严禁顶层同步值导入 citation-provenance-ledger: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(src, /import\(['"]@\/lib\/citation-provenance-ledger['"]\)/u);
  assert.match(src, /data-testid="citation-provenance-card"/u);
  assert.match(src, /data-testid="reorder-references-btn"/u);
});

test('CI-FE-30.178 — SteeringAnnotationStudio.tsx 静态 AST 懒加载门禁：顶层 0 次静态值导入 citation-provenance-ledger，按需挂载引文核验卡', () => {
  const src = fs.readFileSync(
    new URL('../components/agent/studios/SteeringAnnotationStudio.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('\r\n'), false);
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(src, /#[0-9A-Fa-f]{3,8}\b/u);

  const sf = ts.createSourceFile(
    'SteeringAnnotationStudio.tsx',
    src,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.equal(
    staticValueSpecs.some((s) => s.includes('citation-provenance-ledger')),
    false,
    `SteeringAnnotationStudio.tsx 严禁顶层同步值导入 citation-provenance-ledger: ${JSON.stringify(staticValueSpecs)}`,
  );
  assert.match(src, /import\(['"]@\/lib\/citation-provenance-ledger['"]\)/u);
  assert.match(src, /data-testid="citation-provenance-card"/u);
  assert.match(src, /data-testid="reorder-references-btn"/u);
});

test('CI-FE-30.179 — SubmissionPreflight.tsx 空载首屏 0 次同步加载引文溯源模块，settle 后仅缓存加载 1 次且独立模式禁用重排按钮', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  assert.equal(preflight.getCitationLoadCount(), 0);

  const cardBefore = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.ok(cardBefore, '首屏须挂载 citation-provenance-card');
  assert.match(extractNodeText(cardBefore), /GB\/T 7714 核验就绪/u);

  const reorderBtnBefore = collectTreeNodes(cardBefore).find(
    (n) => n.props?.['data-testid'] === 'reorder-references-btn',
  );
  assert.ok(reorderBtnBefore);
  assert.equal(reorderBtnBefore.props.disabled, true);

  await preflight.settle();
  assert.equal(preflight.getCitationLoadCount(), 1);

  const cardAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.match(extractNodeText(cardAfter), /暂未录入参考文献条目/u);
});

WAVE40_FLAGSHIP_TOPICS.forEach((entry, index) => {
  const shortTitle = entry.topic.slice(0, 12);
  test(`CI-FE-30.${180 + index} — SubmissionPreflight 在旗舰课题（${shortTitle}…）达成 14/14 篇 1:1 闭环与 GB/T 7714—2015 合规`, async () => {
    const allPacks = await getAllFourRichPacks();
    const { pack } = allPacks[index];
    const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
    await preflight.settle();

    const card = preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
    const txt = extractNodeText(card);
    assert.match(txt, /1:1 溯源合规/u);
    assert.match(txt, /引文 1:1 覆盖 14\/14 篇（100\.0%）/u);
    assert.match(txt, /成稿顺次合规/u);
    assert.match(txt, /GB\/T 7714 要素齐备 100\.0% · 伪引文 0 处/u);
    assert.equal(
      preflight.allNodes().some((n) => n.props?.['data-testid'] === 'citation-warning-list'),
      false,
    );
  });
});

WAVE40_FLAGSHIP_TOPICS.forEach((entry, index) => {
  const shortTitle = entry.topic.slice(0, 12);
  test(`CI-FE-30.${184 + index} — SteeringAnnotationStudio 在旗舰课题（${shortTitle}…）达成 14/14 篇引文闭环且默认安静收起`, async () => {
    const allPacks = await getAllFourRichPacks();
    const { pack } = allPacks[index];
    const vmSteering = loadSteeringAnnotationVm();
    vmSteering.mount({
      content: pack.report,
      steeringNotes: [],
      onAddSteering: () => {},
      onRemoveSteering: () => {},
      annotations: [],
      onAddAnnotation: () => {},
      onToggleAnnotationStatus: () => {},
      onRemoveAnnotation: () => {},
      onRewriteWithIdea: () => {},
      onJumpToSection: () => {},
    });
    await vmSteering.settle();

    const card = vmSteering
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
    assert.ok(card);
    assert.equal(card.props.open, false, '四大旗舰全案引文核验达标时默认折叠');
    const txt = extractNodeText(card);
    assert.match(txt, /引文 1:1 覆盖 14\/14 篇（100\.0%）/u);
    assert.match(txt, /GB\/T 7714 要素齐备 100\.0% · 伪引文 0 处/u);
  });
});

test('CI-FE-30.188 — SteeringAnnotationStudio.tsx 首屏同步阶段 0 次加载引文核验引擎，settle 后仅缓存加载 1 次', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  assert.equal(vmSteering.getCitationLoadCount(), 0);
  await vmSteering.settle();
  assert.equal(vmSteering.getCitationLoadCount(), 1);
  vmSteering.render();
  assert.equal(vmSteering.getCitationLoadCount(), 1);
});

test('CI-FE-30.189 — SubmissionPreflight.tsx 检出未被引用的孤儿凑数文献时实时下调 1:1 覆盖率并展示孤儿文献预警', async () => {
  const pack = await getSampleRichPack();
  const withOrphan = structuredClone(pack.report);
  withOrphan.references.push({
    ...emptyReference('J'),
    id: 'ref-orphan-padding',
    authors: ['陈立文', '林海燕'],
    title: '城市公共餐饮服务供给效率评价研究',
    source: '统计与信息论坛',
    year: '2024',
    volume: '39',
    issue: '4',
    pages: '88-99',
    verification: 'verified',
  });

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: withOrphan });
  await preflight.settle();

  const card = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  const txt = extractNodeText(card);
  assert.match(txt, /引文 1:1 覆盖 14\/15 篇（93\.3%）/u);
  assert.match(txt, /孤儿文献预警/u);
  assert.match(txt, /城市公共餐饮服务供给效率评价研究/u);
});

test('CI-FE-30.190 — SubmissionPreflight.tsx 检出正文存在找不到著录源的悬空引用时触发悬空引文预警', async () => {
  const pack = await getSampleRichPack();
  const withDangling = structuredClone(pack.report);
  withDangling.report[1] = {
    ...withDangling.report[1],
    body: `${withDangling.report[1].body}\n补充政策参照见 [[引:ref-missing-ghost]]。`,
  };

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: withDangling });
  await preflight.settle();

  const warnList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-warning-list');
  assert.ok(warnList, '存在悬空引文时须挂载 citation-warning-list');
  assert.match(extractNodeText(warnList), /悬空引文预警/u);
  assert.match(extractNodeText(warnList), /ref-missing-ghost/u);
});

test('CI-FE-30.191 — SubmissionPreflight.tsx 检出手工数字标号乱序（先引 [3] 后引 [1]）并支持一键重排文献与标号恢复单调对齐', async () => {
  const outOfOrder = createEditorContent();
  outOfOrder.title = '数字标号乱序核验专题调查';
  outOfOrder.report = [
    {
      id: 's-intro',
      title: '一、绪论与文献回顾',
      body: '既有研究指出社区服务可及性呈显著分层特征[3]，后续调查进一步验证了时间预算约束的影响[1]，而满意评价亦受服务频次调节[2]。',
      source: '',
    },
  ];
  outOfOrder.references = [
    {
      ...emptyReference('J'),
      id: 'r-1',
      authors: ['周明远'],
      title: '居民时间预算与社区便民服务使用行为研究',
      source: '消费经济',
      year: '2023',
      volume: '39',
      issue: '2',
      pages: '45-56',
      verification: 'verified',
    },
    {
      ...emptyReference('J'),
      id: 'r-2',
      authors: ['吴静怡'],
      title: '高频生活服务满意度形成机制分析',
      source: '商业研究',
      year: '2024',
      volume: '66',
      issue: '1',
      pages: '72-83',
      verification: 'verified',
    },
    {
      ...emptyReference('J'),
      id: 'r-3',
      authors: ['郑浩然'],
      title: '城市社区公共服务空间可及性测度研究',
      source: '城市问题',
      year: '2022',
      volume: '41',
      issue: '8',
      pages: '19-29',
      verification: 'verified',
    },
  ];

  let currentDoc = outOfOrder;
  const preflight = mountSubmissionPreflightVm({
    standalone: false,
    content: currentDoc,
    onUpdateReport: (next) => {
      currentDoc = next;
    },
  });
  await preflight.settle();

  const cardBefore = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.match(extractNodeText(cardBefore), /顺序编码乱序/u);
  assert.match(extractNodeText(cardBefore), /顺序乱序预警/u);

  const reorderBtn = collectTreeNodes(cardBefore).find(
    (n) => n.props?.['data-testid'] === 'reorder-references-btn',
  );
  assert.equal(reorderBtn.props.disabled, false);
  reorderBtn.props.onClick();
  await flushAsync();
  preflight.render({ content: currentDoc });

  const cardAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.match(extractNodeText(cardAfter), /首次引用顺序编码单调对齐/u);
  assert.equal(extractNodeText(cardAfter).includes('顺序乱序预警'), false);
  assert.equal(currentDoc.references[0].id, 'r-3', '首引文献 r-3 应重排至第 1 位');
  assert.match(currentDoc.report[0].body, /特征\[1\].*影响\[2\].*调节\[3\]/u);
});

test('CI-FE-30.192 — SteeringAnnotationStudio.tsx 点击“按首次引用顺序重排文献”将旗舰全案底层存储顺序一键对齐且零变异原对象', async () => {
  const pack = await getSampleRichPack();
  const originalFirstId = pack.report.references[0].id;
  let updatedDoc = null;
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    onUpdateReport: (next) => {
      updatedDoc = next;
    },
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const orderPillBefore = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-order-pill');
  assert.match(extractNodeText(orderPillBefore), /底层顺序可一键对齐/u);

  const reorderBtn = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'reorder-references-btn');
  reorderBtn.props.onClick();
  await flushAsync();
  assert.ok(updatedDoc, '点击后应通过 onUpdateReport 回写重排后的 EditorContent');
  assert.equal(pack.report.references[0].id, originalFirstId, '严禁原地变异入参 content');

  vmSteering.render({ content: updatedDoc });
  const orderPillAfter = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-order-pill');
  assert.equal(extractNodeText(orderPillAfter), '首次引用顺序编码单调对齐');
});

test('CI-FE-30.193 — SteeringAnnotationStudio.tsx 未传入 onUpdateReport 时点击重排按钮优雅提示只读预览而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const reorderBtn = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'reorder-references-btn');
  reorderBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  const statusBar = vmSteering.allNodes().find((n) => n.props?.role === 'status');
  assert.match(extractNodeText(statusBar), /只读预览.*一键重排参考文献/u);
});

test('CI-FE-30.194 — SteeringAnnotationStudio.tsx 检出 GB/T 7714—2015 要素残缺条目时自动展开面板并支持加入写作要求', async () => {
  const doc = createEditorContent();
  doc.report = [
    {
      id: 's-intro',
      title: '一、文献综述',
      body: '参照电子文献披露标准开展问卷设计[[引:ref-incomplete-ebol]]。',
      source: '',
    },
  ];
  doc.references = [
    {
      ...emptyReference('EB/OL'),
      id: 'ref-incomplete-ebol',
      authors: ['国家统计局'],
      title: '全国居民消费支出统计快报',
      verification: 'verified',
    },
  ];

  const addedNotes = [];
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: doc,
    steeringNotes: [],
    onAddSteering: (note) => addedNotes.push(note),
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.equal(card.props.open, true, '要素残缺时应自动展开引文核验卡');
  assert.match(extractNodeText(card), /著录缺项预警/u);
  assert.match(extractNodeText(card), /GB\/T 7714 要素齐备 0\.0%/u);

  const addBtn = collectTreeNodes(card).find(
    (n) => n.type === 'button' && extractNodeText(n) === '+ 加入要求',
  );
  assert.ok(addBtn);
  addBtn.props.onClick();
  assert.equal(addedNotes.length, 1);
});

test('CI-FE-30.195 — SteeringAnnotationStudio.tsx 检出编造占位伪引文（张三 202X / Journal of XXX / 10.0000）时阻断标红并支持定位章节', async () => {
  const doc = createEditorContent();
  doc.report = [
    {
      id: 's-lit',
      title: '二、理论基础与文献述评',
      body: '前期文献如某学者 (202X) 指出消费意愿受服务触点显著调节[[引:ref-fake-1]]。',
      source: '',
    },
  ];
  doc.references = [
    {
      ...emptyReference('J'),
      id: 'ref-fake-1',
      authors: ['张三', '李四'],
      title: '社区商业数字化研究',
      source: 'Journal of XXX',
      year: '202X',
      volume: '12',
      issue: '1',
      pages: '1-10',
      doi: '10.0000/fake.2026.01',
      verification: 'verified',
    },
  ];

  const jumped = [];
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: doc,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: (secId) => jumped.push(secId),
  });
  await vmSteering.settle();

  const card = vmSteering
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'citation-provenance-card');
  assert.equal(card.props.open, true);
  assert.match(extractNodeText(card), /占位伪引文阻断/u);
  assert.match(extractNodeText(card), /伪引文 [1-9]\d* 处/u);

  const jumpBtn = collectTreeNodes(card).find(
    (n) => n.type === 'button' && extractNodeText(n) === '定位章节',
  );
  assert.ok(jumpBtn, '行内伪引文告警应渲染定位章节按钮');
  jumpBtn.props.onClick();
  assert.deepEqual(jumped, ['s-lit']);
});

test('CI-FE-30.196 — SubmissionPreflight.tsx 点击“复制引文溯源台账 .md”与“下载引文溯源台账 .md”写入剪贴板并下载第 10 件台账', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制引文溯源台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.clipboardWrites.length, 1);
  assert.match(preflight.clipboardWrites[0], /GB\/T 7714—2015/u);

  const dlBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载引文溯源台账 .md');
  dlBtn.props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.downloads.length, 1);
  assert.equal(
    preflight.downloads[0].download,
    '10_参考文献GB7714著录与引文溯源核验台账.md',
  );
});

test('CI-FE-30.197 — SubmissionPreflight.tsx 无剪贴板权限时点击“复制引文溯源台账 .md”优雅降级提示下载文件而不抛异常', async () => {
  const preflight = mountSubmissionPreflightVm(
    { standalone: true },
    { disableClipboard: true },
  );
  await preflight.settle();

  const copyBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制引文溯源台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  preflight.render();

  const statusText = preflight
    .allNodes()
    .filter((n) => n.props?.role === 'status')
    .map(extractNodeText)
    .join(' ');
  assert.match(statusText, /暂不支持直接写入剪贴板.*下载引文溯源台账 \.md/u);
});

test('CI-FE-30.198 — SubmissionPreflight.tsx 同时传入 content 与 onUpdateReport 时支持一键写入 appendix-citation-provenance 独立附录节', async () => {
  const pack = await getSampleRichPack();
  let liveDoc = structuredClone(pack.report);
  const preflight = mountSubmissionPreflightVm({
    standalone: false,
    content: liveDoc,
    onUpdateReport: (next) => {
      liveDoc = next;
    },
  });
  await preflight.settle();

  const writeBtn = preflight
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '写入引文核验附录');
  assert.ok(writeBtn);
  writeBtn.props.onClick();
  await flushAsync();

  assert.equal(
    liveDoc.report.some((s) => s.id === 'appendix-citation-provenance'),
    true,
    '点击后应幂等写入 appendix-citation-provenance 独立附录节',
  );
});

test('CI-FE-30.199 — SteeringAnnotationStudio.tsx 点击“复制引文溯源台账 .md”与“下载引文溯源台账 .md”复制并下载第 10 号台账', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制引文溯源台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();
  assert.equal(vmSteering.clipboardWrites.length, 1);

  const dlBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '下载引文溯源台账 .md');
  dlBtn.props.onClick();
  await flushAsync();
  vmSteering.render();
  assert.equal(vmSteering.downloads.length, 1);
  assert.equal(
    vmSteering.downloads[0].download,
    '10_参考文献GB7714著录与引文溯源核验台账.md',
  );
});

test('CI-FE-30.200 — SteeringAnnotationStudio.tsx 无剪贴板权限时点击“复制引文溯源台账 .md”优雅降级更新状态栏提示而不抛异常', async () => {
  const pack = await getSampleRichPack();
  const vmSteering = loadSteeringAnnotationVm({ disableClipboard: true });
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const copyBtn = vmSteering
    .allNodes()
    .find((n) => n.type === 'button' && extractNodeText(n) === '复制引文溯源台账 .md');
  copyBtn.props.onClick();
  await flushAsync();
  vmSteering.render();

  const statusBar = vmSteering.allNodes().find((n) => n.props?.role === 'status');
  assert.match(extractNodeText(statusBar), /暂不支持直接写入剪贴板.*下载引文溯源台账 \.md/u);
});

test('CI-FE-30.201 — 参考文献 GB/T 7714—2015 溯源核验明细表六列表头在 SubmissionPreflight 与 SteeringAnnotationStudio 双端严格一致', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  for (const rootNodes of [preflight.allNodes(), vmSteering.allNodes()]) {
    const tbl = rootNodes.find(
      (n) => n.type === 'table' && n.props?.['aria-label'] === '参考文献 GB/T 7714—2015 溯源核验明细表',
    );
    assert.ok(tbl);
    const headers = collectTreeNodes(tbl)
      .filter((n) => n.type === 'th')
      .map(extractNodeText);
    assert.deepEqual(headers, [
      '顺序编码',
      '文献标识与类型',
      '责任者与题名摘录',
      '首次引用章节',
      'GB/T 7714 要素核验',
      '溯源状态',
    ]);
    assert.match(extractNodeText(tbl), /\[1\]/u);
    assert.match(extractNodeText(tbl), /合规闭环/u);
  }
});

test('CI-FE-30.202 — Wave 45 新增双端引文溯源核验卡与第 10 件台账 Markdown 全量文案去技术化纯净度门禁', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const vmSteering = loadSteeringAnnotationVm();
  vmSteering.mount({
    content: pack.report,
    steeringNotes: [],
    onAddSteering: () => {},
    onRemoveSteering: () => {},
    annotations: [],
    onAddAnnotation: () => {},
    onToggleAnnotationStatus: () => {},
    onRemoveAnnotation: () => {},
    onRewriteWithIdea: () => {},
    onJumpToSection: () => {},
  });
  await vmSteering.settle();

  const ledger = citationLedgerMod.buildCitationProvenanceLedger(pack.report);
  assert.equal(ledger.ledgerFileName, '10_参考文献GB7714著录与引文溯源核验台账.md');

  const combinedText = [
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'citation-provenance-card'),
    ),
    extractNodeText(
      vmSteering.allNodes().find((n) => n.props?.['data-testid'] === 'citation-provenance-card'),
    ),
    ledger.markdown,
  ].join('\n');

  assert.doesNotMatch(combinedText, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(combinedText, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(combinedText, /\bp\s*=\s*0\.000\b/iu);
  assert.equal(combinedText.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
  ]) {
    assert.equal(combinedText.includes(banned), false, `全量文本严禁包含违禁词: ${banned}`);
  }
});

// ============================================================================
// Wave 46: 显式授权 Critic-v2 语义针刺复核卡 + 高校免费确定性体检增长引流条 (CI-FE-30.203..220)
// ============================================================================

test('CI-FE-30.203 — SubmissionPreflight.tsx 静态 AST 门禁：挂载 neural-critic-optin-card 与 preflight-campus-funnel-strip 且保持 0 新增同步重依赖', () => {
  const src = fs.readFileSync(
    new URL('../components/preflight/SubmissionPreflight.tsx', import.meta.url),
    'utf8',
  );
  assert.equal(src.includes('\r\n'), false);
  assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(src, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(src, /data-testid="\s*"/u);
  assert.match(src, /data-testid="neural-critic-optin-card"/u);
  assert.match(src, /data-testid="preflight-campus-funnel-strip"/u);
  assert.match(src, /htmlFor="neural-critic-optin-checkbox"/u);

  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    src,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueSpecs = [];
  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt) && !stmt.importClause?.isTypeOnly) {
      staticValueSpecs.push(stmt.moduleSpecifier.text);
    }
  }
  assert.deepEqual(staticValueSpecs, [
    'next/link',
    'react',
    '../hosted/HostedSession',
    '../workbench/shell-kit',
    '../../lib/submission-preflight-schema',
    '../../lib/preflight-upload',
    './SubmissionPreflight.module.css',
  ]);
});

test('CI-FE-30.204 — preflight-campus-funnel-strip 在独立公开页展示零算力确定性体检摘要与工作台/赛队模型设置双入口', async () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  const stripBefore = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'preflight-campus-funnel-strip');
  assert.ok(stripBefore, '首屏须挂载 preflight-campus-funnel-strip');
  assert.match(extractNodeText(stripBefore), /零算力消耗 · 免费开放/u);
  assert.match(extractNodeText(stripBefore), /34 条统计与防伪红队规则/u);
  assert.match(extractNodeText(stripBefore), /\.edu\.cn/u);

  const wsLink = collectTreeNodes(stripBefore).find(
    (n) => n.props?.['data-testid'] === 'preflight-goto-workspace-link',
  );
  const svcLink = collectTreeNodes(stripBefore).find(
    (n) => n.props?.['data-testid'] === 'preflight-goto-services-link',
  );
  assert.ok(wsLink);
  assert.ok(svcLink);
  assert.equal(wsLink.props.href, '/agent');
  assert.equal(svcLink.props.href, '/services');
  assert.match(extractNodeText(wsLink), /进入研究工作台/u);
  assert.match(extractNodeText(svcLink), /赛队模型与配额设置/u);

  await preflight.settle();
  assert.equal(preflight.fetchCalls.length, 0, '公开免费确定性体检默认严禁发起任何网络请求');
});

WAVE40_FLAGSHIP_TOPICS.forEach((entry, index) => {
  const shortTitle = entry.topic.slice(0, 12);
  test(`CI-FE-30.${205 + index} — preflight-campus-funnel-strip 在旗舰课题（${shortTitle}…）实时聚合 12/12 维、篇幅水位与 14/14 引文闭环且零算力请求`, async () => {
    const allPacks = await getAllFourRichPacks();
    const { pack } = allPacks[index];
    const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
    await preflight.settle();

    const summaryNode = preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'preflight-zero-compute-summary');
    const txt = extractNodeText(summaryNode);
    assert.match(txt, /12\/12 维通过/u);
    assert.match(txt, /\/65 页/u);
    assert.match(txt, /14\/14 篇 1:1 闭环/u);
    assert.equal(preflight.fetchCalls.length, 0);
  });
});

test('CI-FE-30.209 — neural-critic-optin-card 默认严格未勾选：隐藏逐字引证核查范围与执行按钮，零外部调用', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const card = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-card');
  assert.ok(card);
  assert.match(extractNodeText(card), /默认关闭 · 仅确定性规则/u);

  const checkbox = collectTreeNodes(card).find(
    (n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox',
  );
  assert.ok(checkbox);
  assert.equal(checkbox.props.checked, false);
  assert.equal(
    collectTreeNodes(card).some((n) => n.props?.['data-testid'] === 'neural-critic-scope-list'),
    false,
  );
  assert.equal(
    collectTreeNodes(card).some((n) => n.props?.['data-testid'] === 'run-neural-critic-btn'),
    false,
  );
  assert.equal(preflight.fetchCalls.length, 0);
});

test('CI-FE-30.210 — 显式勾选 Critic-v2 复核开关后展示表文矛盾、截面强因果、微样本强跑因子分析等 6 类逐字引证说明', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const checkbox = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox');
  checkbox.props.onChange({ target: { checked: true } });
  preflight.render();

  const scopeList = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-scope-list');
  assert.ok(scopeList, '显式勾选后应展示逐字引证核查范围清单');
  const scopeText = extractNodeText(scopeList);
  assert.match(scopeText, /表文矛盾逐字引证核查/u);
  assert.match(scopeText, /截面强因果越界识别/u);
  assert.match(scopeText, /微样本强跑因子分析预警/u);
  assert.match(scopeText, /便利抽样误套随机抽样公式/u);
  assert.match(scopeText, /缺乏证据支撑的无源数字/u);
  assert.match(scopeText, /缺乏四要素闭环的空泛对策/u);

  const runBtn = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn');
  assert.ok(runBtn);
  assert.equal(runBtn.props.disabled, false);
  assert.equal(preflight.fetchCalls.length, 0, '仅勾选未点击执行前不得自动发送请求');
});

test('CI-FE-30.211 — 点击执行 Critic-v2 复核在服务端正常响应（满分稿）时发送严格白名单载荷并渲染通过状态', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm(
    { standalone: false, content: pack.report },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ passed: true, error_count: 0, warning_count: 0, checks: [] }),
      }),
    },
  );
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(preflight.fetchCalls.length, 1);
  assert.equal(preflight.fetchCalls[0].url, '/api/reports/preflight-audit');
  const sentPayload = JSON.parse(preflight.fetchCalls[0].init.body);
  assert.deepEqual(Object.keys(sentPayload).sort(), [
    'expectedEdition',
    'requireBlindReview',
    'sections',
    'title',
  ]);
  assert.equal(sentPayload.expectedEdition, 17);
  assert.equal(sentPayload.requireBlindReview, true);

  const liveBadge = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-live-badge');
  assert.ok(liveBadge);
  assert.match(extractNodeText(liveBadge), /34 条确定性统计与合规规则已核验/u);
});

test('CI-FE-30.212 — Critic-v2 返回 neural_needle_defect 逐字引证命中时精准渲染原文引证片段与修改建议', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm(
    { standalone: false, content: pack.report },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          passed: false,
          error_count: 1,
          warning_count: 0,
          checks: [
            {
              id: 'neural_needle_defect',
              category: 'methodology',
              severity: 'error',
              title: '语义审稿发现待复核缺陷',
              message: '表 5-2 中配送时效系数为 -0.18，请修正正文中“正向关联”的矛盾表述。',
              excerpt: '表 5-2 显示配送时效系数为 -0.18，表明配送时效呈显著正向关联',
              neuralFinding: {
                has_defect: true,
                defect_types: ['table_text_contradiction', 'causal_overreach_cross_sectional'],
                severity: 'fatal',
                evidence_quote: '表 5-2 显示配送时效系数为 -0.18，表明配送时效呈显著正向关联',
                fix_instruction: '表 5-2 中配送时效系数为 -0.18，请修正正文中“正向关联”的矛盾表述。',
              },
            },
          ],
        }),
      }),
    },
  );
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const resultPanel = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-result-panel');
  assert.ok(resultPanel);
  const txt = extractNodeText(resultPanel);
  assert.match(txt, /评委视角逐字引证与 34 条规则已核验/u);
  assert.match(txt, /原文逐字引证：“表 5-2 显示配送时效系数为 -0\.18/u);
  assert.match(txt, /修正正文中“正向关联”的矛盾表述/u);
});

test('CI-FE-30.213 — Critic-v2 网络连接失败时自动无损回退至本地确定性 34 条规则且旗舰全案保持通过', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm(
    { standalone: false, content: pack.report },
    {
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED_VLLM_CRITIC');
      },
    },
  );
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const fbBadge = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-fallback-badge');
  assert.ok(fbBadge, '连接失败须展示确定性 34 条规则无损回退徽章');
  assert.equal(extractNodeText(fbBadge), '已无损回退至 34 条确定性规则');

  const panelTxt = extractNodeText(
    preflight.allNodes().find((n) => n.props?.['data-testid'] === 'neural-critic-result-panel'),
  );
  assert.match(panelTxt, /全量 34 条规则与语义引证核验通过/u);
  assert.match(panelTxt, /自动无损回退至本地 34 条确定性统计与合规核验规则/u);
});

test('CI-FE-30.214 — 服务端返回 503 或畸形非数组载荷时自动无损回退确定性 34 条规则并释放运行锁', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm(
    { standalone: false, content: pack.report },
    {
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        json: async () => ({ detail: 'service_unavailable' }),
      }),
    },
  );
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const runBtnAfter = preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn');
  assert.equal(runBtnAfter.props.disabled, false, '503 回退后运行按钮必须恢复可点击');
  assert.ok(
    preflight.allNodes().find((n) => n.props?.['data-testid'] === 'neural-critic-fallback-badge'),
  );
});

test('CI-FE-30.215 — 无 fetch 离线环境下确定性 34 条回退精准捕获截面强因果越界与微样本（n = 28）强跑因子分析', async () => {
  const flawed = createEditorContent();
  flawed.report = [
    {
      id: 's-efa',
      title: '三、量表信效度检验',
      body: '本次调查共回收有效样本 n = 28 份，随即开展探索性因子分析，测得 KMO = 0.74。',
      source: '',
    },
    {
      id: 's-reg',
      title: '四、实证建模分析',
      body: '横截面调查数据表明，餐品温度直接决定受访者持续使用意愿并产生单向因果效应。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm(
    { standalone: false, content: flawed },
    { disableFetch: true },
  );
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const findings = preflight
    .allNodes()
    .filter((n) => n.props?.['data-testid'] === 'neural-critic-finding-item')
    .map(extractNodeText)
    .join('\n');
  assert.match(findings, /微样本强跑因子分析预警/u);
  assert.match(findings, /n = 28/u);
  assert.match(findings, /截面数据强因果越界/u);
  assert.match(findings, /直接决定受访者持续使用意愿/u);
});

test('CI-FE-30.216 — 确定性 34 条回退精准捕获便利抽样误套简单随机公式与表文显著性前后矛盾', async () => {
  const flawed = createEditorContent();
  flawed.report = [
    {
      id: 's-sample',
      title: '二、抽样方案设计',
      body: '团队通过社群滚雪球抽样收集问卷，直接代入简单随机抽样公式计算最小样本量。',
      source: '',
    },
    {
      id: 's-contradict',
      title: '五、回归结果解读',
      body: '如表 5-1 所示价格敏感度系数不显著，但后文推论却显著正向提升复购率。',
      source: '',
    },
  ];

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: flawed });
  await preflight.settle();

  const fallbackRes = preflight.exports.evaluateDeterministic34Fallback({ content: flawed });
  assert.equal(fallbackRes.passed, false);
  assert.equal(fallbackRes.fallbackUsed, true);
  assert.equal(fallbackRes.ruleCount, 34);
  const allTypes = fallbackRes.findings.flatMap((f) => f.defectTypes);
  assert.equal(allTypes.includes('srs_formula_on_convenience'), true);
  assert.equal(allTypes.includes('table_text_contradiction'), true);
});

test('CI-FE-30.217 — 确定性 34 条回退联动跨载体冲突、双盲身份泄露与引文溯源异常形成零死角合拢', async () => {
  const pack = await getSampleRichPack();
  const dirty = structuredClone(pack.report);
  dirty.slides[1] = {
    ...dirty.slides[1],
    body: `${dirty.slides[1].body}\n调整后 R² = 0.692`,
  };
  dirty.report[0] = {
    ...dirty.report[0],
    body: `${dirty.report[0].body}\n指导教师：王建国教授，联系电话 13812345678。`,
  };
  dirty.references.push({
    ...emptyReference('J'),
    id: 'ref-orphan-w46',
    authors: ['赵明'],
    title: '未引用孤儿文献测试',
    source: '消费经济',
    year: '2024',
    volume: '40',
    issue: '2',
    pages: '11-20',
    verification: 'verified',
  });

  const preflight = mountSubmissionPreflightVm({ standalone: false, content: dirty });
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const itemsText = preflight
    .allNodes()
    .filter((n) => n.props?.['data-testid'] === 'neural-critic-finding-item')
    .map(extractNodeText)
    .join('\n');
  assert.match(itemsText, /表文与跨载体数值冲突/u);
  assert.match(itemsText, /双盲匿名红线命中/u);
  assert.match(itemsText, /参考文献与引文溯源预警/u);
});

test('CI-FE-30.218 — 取消勾选显式授权复选框后立即清空已展示的深度复核面板并回到默认确定性模式', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: false, content: pack.report });
  await preflight.settle();

  const checkbox = () =>
    preflight
      .allNodes()
      .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox');

  checkbox().props.onChange({ target: { checked: true } });
  preflight.render();
  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  assert.equal(
    preflight.allNodes().some((n) => n.props?.['data-testid'] === 'neural-critic-result-panel'),
    true,
  );

  checkbox().props.onChange({ target: { checked: false } });
  preflight.render();

  assert.equal(
    preflight.allNodes().some((n) => n.props?.['data-testid'] === 'neural-critic-result-panel'),
    false,
  );
  assert.equal(
    preflight.allNodes().some((n) => n.props?.['data-testid'] === 'neural-critic-scope-list'),
    false,
  );
});

test('CI-FE-30.219 — NEURAL_CRITIC_DEFECT_CATALOG 六类针刺缺陷码与后端 neural_audit.py 严格 1:1 对齐', () => {
  const preflight = mountSubmissionPreflightVm({ standalone: true });
  const codes = Array.from(preflight.exports.NEURAL_CRITIC_DEFECT_CATALOG, (item) =>
    String(item.code),
  );
  assert.deepEqual(codes, [
    'table_text_contradiction',
    'causal_overreach_cross_sectional',
    'micro_sample_efa_overclaim',
    'srs_formula_on_convenience',
    'ungrounded_number_hallucination',
    'template_fluff_recommendation',
  ]);
});

test('CI-FE-30.220 — Wave 46 新增高校免费体检引流条与 Critic-v2 显式授权卡全状态文案去技术化纯净度门禁', async () => {
  const pack = await getSampleRichPack();
  const preflight = mountSubmissionPreflightVm({ standalone: true, content: pack.report });
  await preflight.settle();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'neural-critic-optin-checkbox')
    .props.onChange({ target: { checked: true } });
  preflight.render();

  preflight
    .allNodes()
    .find((n) => n.props?.['data-testid'] === 'run-neural-critic-btn')
    .props.onClick();
  await flushAsync();
  preflight.render();

  const combinedText = [
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'preflight-campus-funnel-strip'),
    ),
    extractNodeText(
      preflight.allNodes().find((n) => n.props?.['data-testid'] === 'neural-critic-optin-card'),
    ),
  ].join('\n');

  assert.doesNotMatch(combinedText, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(combinedText, /#[0-9A-Fa-f]{3,8}\b/u);
  assert.doesNotMatch(combinedText, /\bp\s*=\s*0\.000\b/iu);
  assert.equal(combinedText.includes(QA_SLASH_TOKEN), false);
  for (const banned of [
    ['大', '模型'].join(''),
    ['提示', '词'].join(''),
    ['算', '子'].join(''),
    ['沙', '盒'].join(''),
    ['兜', '底'].join(''),
    ['BY', 'OK'].join(''),
  ]) {
    assert.equal(combinedText.includes(banned), false, `全量文本严禁包含违禁词: ${banned}`);
  }
});
