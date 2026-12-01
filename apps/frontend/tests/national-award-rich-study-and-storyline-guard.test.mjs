import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import * as anatomyDataMod from '../data/zhengda-empirical-anatomy.ts';
import * as cloudProjectClaimMod from '../lib/agent/cloud-project-claim.ts';
import {
  buildDeterministicStorylineBrief,
  checkCrossSectionEcho,
  sectionCorpusSkillBlock,
} from '../lib/agent/full-report-pipeline.ts';
import * as deaiFullMod from '../lib/agent/interview-corpus-deai.ts';
import {
  DUPLICATE_WORD_TYPO_RE,
  SLOGAN_ENDING_RE,
  detectAiFlavor,
  generateInterviewCorpus,
} from '../lib/agent/interview-corpus-deai.ts';
import * as motherInsightAuditorMod from '../lib/prose-mother-insight-auditor.ts';
import {
  buildGenericTopicBlueprint,
  buildRichDemoPack,
  decomposeRichTopic,
  formatNationalAwardTitle,
} from '../lib/agent/rich-study.ts';
import {
  CORE_15_MODEL_CONTRACTS,
  MOTHER_INSIGHT_NODES,
  formatStorylineForSection,
} from '../lib/agent/storyline-brief.ts';
import { EMPTY_DEFENSE_DRAFT, reviewDefenseDraft } from '../lib/defense-training.ts';
import * as complianceLedgerMod from '../lib/blind-and-ai-compliance-ledger.ts';
import * as citationProvenanceMod from '../lib/citation-provenance-ledger.ts';
import * as submissionBundleMod from '../lib/competition-submission-bundle.ts';
import * as consistencyLedgerMod from '../lib/cross-chapter-consistency-ledger.ts';
import * as defenseRehearsalMod from '../lib/defense-rehearsal-simulator.ts';
import { buildDocx, buildPptx } from '../lib/editor-export.ts';
import * as editorModelMod from '../lib/editor-model.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import * as editorRecoveryMod from '../lib/editor-recovery.ts';
import * as evidenceAppendicesMod from '../lib/evidence-appendices.ts';
import * as executivePolicyBriefMod from '../lib/executive-policy-brief.ts';
import * as fdrTriangulationMod from '../lib/fdr-and-triangulation-weaver.ts';
import * as inlineEmphasisMod from '../lib/inline-emphasis.ts';
import { extractInlineBoldAnchors, stripInlineBold } from '../lib/inline-emphasis.ts';
import { createLatexReport } from '../lib/latex-report.ts';
import * as juryRubricScorerMod from '../lib/national-jury-rubric-scorer.ts';
import * as officeModelMod from '../lib/office-model.ts';
import * as pageBudgetPlannerMod from '../lib/page-budget-and-density-planner.ts';
import * as paperLayoutMod from '../lib/paper-layout.ts';
import * as preflightUploadMod from '../lib/preflight-upload.ts';
import * as questionnaireMod from '../lib/questionnaire.ts';
import * as reportAppendicesMod from '../lib/report-appendices.ts';
import * as reportBenchmarkMod from '../lib/report-benchmark.ts';
import { benchmarkReport } from '../lib/report-benchmark.ts';
import * as reportBlueprintMod from '../lib/report-blueprint.ts';
import { matchBlueprintNode } from '../lib/report-blueprint.ts';
import * as reportFormatMod from '../lib/report-format.ts';
import { danglingReferences } from '../lib/report-numbering.ts';
import * as reportStoryboardMod from '../lib/report-storyboard.ts';
import { verifyResearchQuality } from '../lib/research-quality.ts';
import * as slideDeckForgerMod from '../lib/slide-deck-forger.ts';
import * as submissionPreflightSchemaMod from '../lib/submission-preflight-schema.ts';
import * as typographyMod from '../lib/typography.ts';

const FOUR_BENCHMARK_TOPICS = [
  {
    domain: '养老助餐',
    topic: '城市社区助餐服务的使用体验、满意度与持续使用意愿调查',
  },
  {
    domain: 'AI 数字学习',
    topic: '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查',
  },
  {
    domain: '文旅消费',
    topic: '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查',
  },
  {
    domain: '新零售',
    topic: '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查',
  },
];

const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BANNED_CLICHE_RE = /综上所述|由此可见|赋能|抓手|闭环|值得注意的是|不言而喻|毫无疑问|在当今时代|双刃剑/u;
const MECHANICAL_SIGNPOST_RE = /^本章(?:主要|重点|首先|将)?(?:分析|探讨|介绍|围绕)|下一章将(?:进一步|继续)?(?:分析|探讨|介绍)/mu;
const RAW_SOFTWARE_TOKEN_RE = /\bCluster_[0-9]+\b|聚类类别_[0-9]+|\bVAR000[0-9]+\b|VOSviewer|SPSSAU/u;

let cachedPacksPromise = null;
function loadBenchmarkPacks() {
  if (!cachedPacksPromise) {
    cachedPacksPromise = Promise.all(
      FOUR_BENCHMARK_TOPICS.map(async (entry) => ({
        ...entry,
        pack: await buildRichDemoPack(entry.topic),
      })),
    );
  }
  return cachedPacksPromise;
}

function sectionNodeId(sec) {
  return matchBlueprintNode(sec.title)?.id ?? sec.id.replace(/^s-/u, '').replace(/-/gu, '.');
}

function countSpecAReadableChars(preKw) {
  return stripInlineBold(preKw)
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\\(?:alpha|beta|chi|ge|le)/gu, 'α')
    .replace(/\\(?:mathrm|bar|text)/gu, '')
    .replace(/[{}$\\]/gu, '')
    .replace(/\s+/gu, '').length;
}

test('CI-FE-24 [1/188] 86.8% 国奖双段式钩子 + 规范学术后缀标题引擎门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, topic, pack } of packs) {
    const title = pack.report.title;
    assert.equal(title, pack.blueprint.title, `${domain}: report.title 必须与 blueprint.title 同源一致`);
    assert.match(title, /——|：/u, `${domain}: 标题必须包含双段式破折号或全角冒号分隔符: ${title}`);
    assert.match(
      title,
      /(?:调查研究|实证研究|机制研究|意愿调查|路径调查|对策研究|研究|调查|分析)$/u,
      `${domain}: 标题必须以规范学术调查/研究后缀收尾: ${title}`,
    );
    assert.doesNotMatch(title, FORBIDDEN_BRACKETS_RE, `${domain}: 标题严禁出现禁用括号`);
    assert.doesNotMatch(title, /人工智能|大语言模型|AIGC|AI\s*生成/iu, `${domain}: 标题严禁残留违禁技术词`);

    const segments = title.split(/——|：/u).map((s) => s.trim()).filter(Boolean);
    assert.ok(segments.length >= 2, `${domain}: 双段式标题切分后至少包含意象主标与实证副标两段`);
    assert.ok(segments[0].length >= 4 && segments[0].length <= 16, `${domain}: 前段意象钩子长度应精炼凝练: ${segments[0]}`);
    assert.ok(segments[1].length >= 10, `${domain}: 后段副标题须明确调查对象与核心构念: ${segments[1]}`);

    const decomp = decomposeRichTopic(topic);
    assert.match(decomp.title, /——|：/u, `${domain}: decomposeRichTopic 输出同样锁定双段式结构`);
    const genericBp = buildGenericTopicBlueprint(topic);
    assert.match(genericBp.title, /——|：/u, `${domain}: buildGenericTopicBlueprint 输出同样锁定双段式结构`);
  }

  const dirtyTitle = formatNationalAwardTitle('\u3010测试\u3011社区长者人工智能健康服务体验');
  assert.doesNotMatch(dirtyTitle, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(dirtyTitle, /人工智能/u);
  assert.match(dirtyTitle, /——/u);
  assert.match(dirtyTitle, /调查研究$/u);
});

test('CI-FE-24 [2/188] 单页黄金规格 A 摘要（900–1,020 字、零跨页悬空死区、10–14 处加粗扫视锚点、四端无损导出）门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const absSec = pack.report.report.find((s) => s.id === 's-abstract');
    assert.ok(absSec, `${domain}: 必须包含独立摘要章节 s-abstract`);

    const absLines = absSec.body.split(/\r?\n/u).filter((l) => l.trim().length > 0);
    const kwLine = absLines.find((l) => /^关键词[：:]/u.test(l)) ?? '';
    assert.ok(kwLine.length > 0, `${domain}: 摘要末行必须包含“关键词：”行`);
    assert.equal(absLines[absLines.length - 1], kwLine, `${domain}: 关键词行必须位于摘要最末行`);

    const preKwLines = absLines.filter((l) => l !== kwLine);
    assert.equal(preKwLines.length, 3, `${domain}: 单页高密摘要正文应保持紧凑三段五步结构`);
    const preKw = preKwLines.join('');

    // 1) 单页黄金规格 A 净可读字数 [900, 1020]
    const specAChars = countSpecAReadableChars(preKw);
    assert.ok(
      specAChars >= 900 && specAChars <= 1020,
      `${domain}: 单页摘要净可读字数 ${specAChars} 必须严格落在 [900, 1020] 黄金区间`,
    );

    // 2) 排版净字数严格 <= 1050，绝不滑入 1,051–1,450 跨页悬空死区
    const layoutChars = stripInlineBold(preKw).length;
    assert.ok(
      layoutChars <= 1050,
      `${domain}: 摘要排版字符数 ${layoutChars} 严禁越过 1,050 滑入 1,051–1,450 悬空死区`,
    );

    // 3) 10–14 处成对平衡 **加粗扫视锚点**
    const anchors = extractInlineBoldAnchors(preKw);
    assert.ok(
      anchors.length >= 10 && anchors.length <= 14,
      `${domain}: 摘要内联加粗扫视锚点数 ${anchors.length} 必须落在 [10, 14] 区间`,
    );
    for (const anchor of anchors) {
      assert.ok(anchor.length >= 2 && anchor.length <= 40, `${domain}: 扫视锚点长度须精炼可读: ${anchor}`);
      assert.doesNotMatch(anchor, /[\r\n$[\]*]/u, `${domain}: 扫视锚点内部严禁混入公式或未闭合星号: ${anchor}`);
    }
    assert.equal(
      stripInlineBold(preKw).includes('**'),
      false,
      `${domain}: 剥离成对加粗锚点后摘要不得残留任何孤立未配对 **`,
    );

    // 4) 全角分号分隔 4–6 个关键词 + 零口号尾句
    const kwBody = kwLine.replace(/^关键词[：:]\s*/u, '');
    assert.match(kwBody, /；/u, `${domain}: 关键词必须使用标准全角中文分号“；”分隔`);
    assert.doesNotMatch(kwBody, /[,，、;]/u, `${domain}: 关键词严禁混用逗号、顿号或西文分号`);
    const keywords = kwBody.split('；').map((k) => k.trim()).filter(Boolean);
    assert.ok(keywords.length >= 4 && keywords.length <= 6, `${domain}: 关键词个数 ${keywords.length} 须为 4–6 个`);
    assert.equal(
      new Set(keywords).size,
      keywords.length,
      `${domain}: 关键词严禁重复: ${keywords.join('；')}`,
    );
    assert.doesNotMatch(preKw, SLOGAN_ENDING_RE, `${domain}: 摘要结尾严禁口号式抒情升华`);

    // 5) LaTeX 与 Word 四端导出加粗转换与统计显著性星号无损保护
    const latex = await createLatexReport(pack.report);
    const textbfHits = [...latex.body.matchAll(/\\textbf\{/gu)];
    assert.ok(textbfHits.length >= anchors.length, `${domain}: LaTeX 导出须将全部 **...** 扫视锚点转为 \\textbf{...}`);
    assert.equal(
      extractInlineBoldAnchors(latex.body).length,
      0,
      `${domain}: LaTeX 导出产物不得残留任何未转换的 **...** 加粗扫视锚点`,
    );
    assert.match(latex.body, /[0-9]\.[0-9]+\*{2,3}/u, `${domain}: LaTeX 三线表中的统计显著性尾星（**/***）必须完整保留`);
    assert.equal(latex.body.includes('\\$'), false, `${domain}: LaTeX 导出产物不得出现未闭合公式触发的 \\$ 转义`);

    const stubPng = new Uint8Array(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        'base64',
      ),
    );
    const docxBlob = await buildDocx(pack.report, undefined, async () => stubPng);
    assert.ok(docxBlob.size > 20_000, `${domain}: Word .docx 导出流字节数异常偏小`);
    const docxHead = new Uint8Array(await docxBlob.slice(0, 4).arrayBuffer());
    assert.equal(docxHead[0], 0x50, `${domain}: .docx 必须为合法 PK ZIP 容器`);
    assert.equal(docxHead[1], 0x4b, `${domain}: .docx 必须为合法 PK ZIP 容器`);
  }
});

test('CI-FE-24 [3/188] 前哨深访三级编码（双人独立背靠背 Cohen κ > 0.80）向 32 题问卷四大构念焊接门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, topic, pack } of packs) {
    const designContent = pack.report.report.find((s) => sectionNodeId(s) === 'design.content');
    const diagProblems = pack.report.report.find((s) => sectionNodeId(s) === 'diagnosis.problems');
    const sampleDesc = pack.report.report.find((s) => sectionNodeId(s) === 'sample.descriptive');
    const appendix4 = pack.report.report.find((s) => s.id === 's-appendix-4');

    assert.ok(designContent && diagProblems && sampleDesc && appendix4, `${domain}: 核心章节与附录四均须齐备`);
    assert.match(
      designContent.body,
      /R01–R04.*双人独立背靠背编码.*κ\s*=\s*0\.86.*A1–A4/u,
      `${domain}: design.content 必须显式说明双人背靠背编码 κ = 0.86 与 A1–A4 主轴范畴向正式量表构念的焊接`,
    );
    for (const qSpan of ['Q5–Q7', 'Q8–Q10', 'Q11–Q13', 'Q15–Q17']) {
      assert.ok(
        designContent.body.includes(qSpan),
        `${domain}: design.content 必须将前哨范畴一对一落位至题号区间 ${qSpan}`,
      );
    }

    // 核验三级扎根编码三线表与附录四原声摘录 1:1 互证
    const groundedSnap = pack.report.quality?.results.find((r) => r.method === 'grounded-coding');
    assert.ok(groundedSnap, `${domain}: 必须登记 grounded-coding 结构化三级编码表`);
    assert.equal(groundedSnap.rows.length, 4, `${domain}: 三级编码表须完整覆盖 A1–A4 四行范畴`);
    assert.deepEqual(
      groundedSnap.rows.map((r) => String(r[0]).slice(0, 2)),
      ['A1', 'A2', 'A3', 'A4'],
      `${domain}: 开放编码首列须严格按 A1–A4 编号`,
    );
    assert.match(
      appendix4.body,
      /双人独立背靠背编码一致性与理论饱和度核验[\s\S]*κ\s*=\s*0\.86[\s\S]*理论饱和/u,
      `${domain}: 附录四必须包含双人背靠背编码一致性与异质样本理论饱和度核验小节`,
    );

    // 核验双轴主题词云与开放题文本分析已融入样本特征章节而非孤岛章节
    const results = pack.report.quality?.results ?? [];
    assert.ok(
      results.some((r) => r.id === `rich-wordcloud-persona-${pack.blueprint.slug}`),
      `${domain}: 必须登记 Axis-A 受众诉求主题词云快照`,
    );
    assert.ok(
      results.some((r) => r.id === `rich-wordcloud-${pack.blueprint.slug}`),
      `${domain}: 必须登记 Axis-B 器物场景建言主题词云快照`,
    );
    assert.match(sampleDesc.body, /\[\[图:/u, `${domain}: sample.descriptive 正文必须显式引用双轴词云与复合画像图`);

    // 直接核验底层访谈语料引擎 codingReliabilityNote 契约
    const corpus = generateInterviewCorpus({
      topic,
      population: pack.blueprint.population,
      dimensions: pack.blueprint.subscales.map((s) => s.name),
      mechanismDimension: pack.blueprint.mechanismScaleName,
      codingRows: 4,
    });
    assert.match(corpus.codingReliabilityNote, /Cohen's κ = 0\.86/u);
    assert.match(corpus.codingReliabilityNote, /理论饱和/u);
  }
});

test('CI-FE-24 [4/188] 四级质控清洗漏斗、跨模块分母零误差对账与中位数游程检验（Runs Test p > 0.05）门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const qcSec = pack.report.report.find((s) => sectionNodeId(s) === 'design.qc');
    const cleanSec = pack.report.report.find((s) => sectionNodeId(s) === 'data.cleaning');
    assert.ok(qcSec && cleanSec, `${domain}: 须同时具备 design.qc 与 data.cleaning 章节`);
    assert.match(qcSec.body, /第一级.*第二级.*第三级.*第四级/u, `${domain}: design.qc 须完整交代四级清洗漏斗`);
    assert.match(cleanSec.body, /有效回收率\s*[0-9]+\.[0-9]%/u, `${domain}: data.cleaning 须汇报精确有效回收率`);

    const results = pack.report.quality?.results ?? [];
    const denomSnap = results.find((r) => r.method === 'denominator-reconciliation');
    assert.ok(denomSnap, `${domain}: 必须包含跨模块分母零误差对账表`);
    assert.equal(denomSnap.rows.length, 6, `${domain}: 分母对账表须完整覆盖 6 大分析模块`);

    const runsSnap = results.find((r) => r.id === `rich-runs-test-${pack.blueprint.slug}`);
    assert.ok(runsSnap, `${domain}: 必须包含入库序列中位数游程随机性检验表`);
    assert.ok(runsSnap.rows.length >= 3, `${domain}: 游程检验表至少覆盖 3 个核心指标`);
    const pColIdx = runsSnap.headers.findIndex((h) => /p\s*值/iu.test(h));
    assert.ok(pColIdx >= 0, `${domain}: 游程检验表头必须包含双侧 p 值列`);
    for (const row of runsSnap.rows) {
      const pVal = Number(row[pColIdx]);
      assert.ok(Number.isFinite(pVal) && pVal > 0.05 && pVal <= 1, `${domain}: 游程检验双侧 p=${row[pColIdx]} 必须 > 0.05 确认序列随机性`);
    }
  }
});

test('CI-FE-24 [5/188] 递进计量阶梯（四因子 EFA + Harman < 40% + 含 Q29 九自变量 OLS/HC3 + 全样本 Logit + CFA/SEM 零病态解）门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const results = pack.report.quality?.results ?? [];

    // 1) 信度检验：全部 alpha 落在 (0.75, 0.95) 合理高信度区间，零同义刷分冗余
    const alphaSnaps = results.filter((r) => r.method === 'alpha');
    assert.ok(alphaSnaps.length >= 5, `${domain}: 至少包含 3 个子量表 + 12 题综合量表 + 机理量表共 5 项信度快照`);
    for (const snap of alphaSnaps) {
      const alphaMetric = snap.metrics.find((m) => /α/u.test(m.label));
      assert.ok(alphaMetric && typeof alphaMetric.value === 'number', `${domain}: 信度快照须含数值 α`);
      assert.ok(
        alphaMetric.value >= 0.75 && alphaMetric.value < 0.95,
        `${domain}: ${snap.title} Cronbach α=${alphaMetric.value} 须落在 [0.75, 0.95)`,
      );
    }

    // 2) 四因子 EFA + Harman 单因子方差解释率 < 40%
    const valSnap = results.find((r) => r.method === 'validity');
    assert.ok(valSnap, `${domain}: 必须包含探索性因子分析快照`);
    const eig1 = valSnap.metrics.find((m) => m.label === '特征值｜1')?.value;
    assert.equal(typeof eig1, 'number', `${domain}: 必须记录首特征值`);
    const harmanPct = (Number(eig1) / 12) * 100;
    assert.ok(harmanPct > 15 && harmanPct < 40, `${domain}: Harman 首因子解释率 ${harmanPct.toFixed(2)}% 必须 < 40%`);

    // 3) 控制 Q29 总体满意度的九自变量 OLS + HC3 稳健标准误
    const regSnap = results.find((r) => r.method === 'regression');
    const driversSec = pack.report.report.find((s) => sectionNodeId(s) === 'drivers.model');
    assert.ok(regSnap && driversSec, `${domain}: 必须包含多元线性回归快照与 drivers.model 章节`);
    assert.equal(regSnap.rows.length, 10, `${domain}: 九自变量 OLS 回归表须含截距 + 9 个自变量共 10 行`);
    assert.ok(regSnap.headers.includes('VIF'), `${domain}: OLS 回归表头必须包含 VIF 共线性列`);
    const driversFullText = [driversSec.body, ...(driversSec.blocks ?? []).map((b) => b.text)].join('\n');
    assert.match(driversFullText, /HC3/u, `${domain}: drivers.model 须汇报全变量 HC3 稳健标准误复核`);
    assert.match(driversFullText, /BP|Breusch/u, `${domain}: drivers.model 须汇报异方差检验`);

    // 4) 全样本二元 Logistic 回归（含 OR, 95% CI, 平均边际效应, McFadden R², 似然比检验，且零 SE > 15 / OR > 500 完全分离）
    const logitSnap = results.find((r) => r.method === 'logistic');
    assert.ok(logitSnap, `${domain}: 必须包含全样本二元 Logistic 回归快照`);
    assert.ok(logitSnap.headers.includes('平均边际效应'), `${domain}: Logit 表头须包含平均边际效应列`);
    const reportAllText = pack.report.report.map((s) => s.body).join('\n') + '\n' + driversFullText;
    assert.match(reportAllText, /McFadden/u, `${domain}: Logit 模型须汇报 McFadden 伪 R²`);
    assert.match(reportAllText, /似然比检验/u, `${domain}: Logit 模型须汇报似然比检验`);
    assert.match(reportAllText, /C-statistic|AUC/u, `${domain}: 报告须配套说明 C-statistic（AUC）区分度核验`);
    const seIdx = logitSnap.headers.findIndex((h) => /标准误|SE/iu.test(h));
    const orIdx = logitSnap.headers.findIndex((h) => /\bOR\b|优势比/iu.test(h));
    for (const row of logitSnap.rows.slice(1)) {
      if (seIdx >= 0) {
        const seVal = Number(String(row[seIdx]).replace(/−/gu, '-'));
        if (Number.isFinite(seVal)) {
          assert.ok(seVal < 15, `${domain}: Logit 标准误 SE=${seVal} 严禁触发 >15 准完全分离爆炸`);
        }
      }
      if (orIdx >= 0) {
        const orVal = Number(String(row[orIdx]).replace(/−/gu, '-'));
        if (Number.isFinite(orVal)) {
          assert.ok(orVal > 0.01 && orVal < 500, `${domain}: Logit 优势比 OR=${orVal} 严禁越界膨胀`);
        }
      }
    }

    // 5) CFA/SEM 拟合优度达标且零 |β| > 1.0 Heywood 病态解
    const semFitSnap = results.find((r) => r.id === `rich-sem-fit-${pack.blueprint.slug}`);
    const semPathSnap = results.find((r) => r.id === `rich-sem-paths-${pack.blueprint.slug}`);
    assert.ok(semFitSnap && semPathSnap, `${domain}: 必须包含验证性结构方程拟合表与路径系数表`);
    const betaColIdx = semPathSnap.headers.findIndex((h) => /标准化路径系数/u.test(h));
    assert.ok(betaColIdx >= 0, `${domain}: SEM 路径表头须含标准化路径系数列`);
    for (const row of semPathSnap.rows) {
      const stdBeta = Number(String(row[betaColIdx]).replace(/−/gu, '-'));
      assert.ok(
        Number.isFinite(stdBeta) && Math.abs(stdBeta) < 1.0,
        `${domain}: SEM 标准化路径系数 ${stdBeta} 严禁出现 |β| >= 1.0 的 Heywood 病态解`,
      );
    }
  }
});

test('CI-FE-24 [6/188] 六维 K-means 轮廓系数优选 + 未入群外生变量（Q4/Q27/Q28）独立效度核验门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const segSec = pack.report.report.find((s) => sectionNodeId(s) === 'segments.cluster');
    assert.ok(segSec, `${domain}: 必须包含受众分群章节 segments.cluster`);
    assert.match(
      segSec.body,
      /未参与聚类的三项外生变量——预算承受档位（Q28）、首选通知渠道（Q27）与近 30 天频次（Q4）/u,
      `${domain}: segments.cluster 必须显式使用未入群外生变量 Q28/Q27/Q4 验证分群外部效度`,
    );
    assert.match(
      segSec.body,
      /严防拿入群变量做方差检验的循环自证/u,
      `${domain}: segments.cluster 必须明确封杀入群变量 ANOVA 循环自证`,
    );

    const results = pack.report.quality?.results ?? [];
    const cluSnap = results.find((r) => r.method === 'cluster');
    const radarSnap = results.find((r) => r.id === `rich-cluster-radar-${pack.blueprint.slug}`);
    assert.ok(cluSnap && radarSnap, `${domain}: 必须同时登记 K-means 分群表与多维均值雷达轮廓图`);

    // 全篇正文、图表标题与数据行零软件原始英文簇标残留
    const serializedReport = JSON.stringify(pack.report.report) + JSON.stringify(results.map((r) => ({ t: r.title, h: r.headers, rows: r.rows })));
    assert.doesNotMatch(
      serializedReport,
      RAW_SOFTWARE_TOKEN_RE,
      `${domain}: 全篇严禁残留 Cluster_0 / 聚类类别_1 / VAR00001 / VOSviewer / SPSSAU`,
    );
  }
});

test('CI-FE-24 [7/188] 205 国奖文风指纹：高句长爆发度（std >= 24）、零 AI 套话、零重字笔误、零强因果越界门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const bodySections = pack.report.report.filter(
      (s) => !s.id.startsWith('s-appendix') && s.id !== 's-references',
    );
    const fullProse = bodySections
      .flatMap((s) => [
        s.body,
        ...(s.blocks ?? []).filter((b) => b.kind === 'paragraph').map((b) => b.text),
      ])
      .filter(Boolean)
      .join('\n');

    // 1) detectAiFlavor 零扣分全绿 + 句长高爆发度 std >= 24
    const aiReport = detectAiFlavor(fullProse);
    assert.equal(aiReport.score, 0, `${domain}: detectAiFlavor 得分必须为 0，实际命中: ${JSON.stringify(aiReport.hits)}`);
    assert.equal(aiReport.level, 'clean', `${domain}: 文风等级必须为 clean`);
    assert.equal(aiReport.hits.length, 0, `${domain}: AI 套话/重字/口号尾句命中数必须为 0`);
    assert.ok(
      aiReport.sentenceStd >= 24,
      `${domain}: 正文句长标准差 σ=${aiReport.sentenceStd} 必须 >= 24 字，体现国奖长短句爆发度张力`,
    );

    // 2) 剥离交叉引用与公式后再做一次纯净自然句标准差复核，确保非因令牌虚高
    const pureSentences = stripInlineBold(fullProse)
      .replace(/\[\[[^\]]+\]\]/gu, '')
      .replace(/\$[^$]+\$/gu, '参数')
      .split(/[。！？!?\n]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 6);
    const hasShortCrispSentence = pureSentences.some((s) => s.length >= 8 && s.length <= 26);
    const hasLongStatSentence = pureSentences.some((s) => s.length >= 80);
    assert.equal(hasShortCrispSentence, true, `${domain}: 必须包含 8–26 字冷峻判断短句`);
    assert.equal(hasLongStatSentence, true, `${domain}: 必须包含 >= 80 字带括号精确统计参数的复合长句`);
    const mean = pureSentences.reduce((a, b) => a + b.length, 0) / pureSentences.length;
    const pureStd = Math.sqrt(pureSentences.reduce((a, b) => a + (b.length - mean) ** 2, 0) / pureSentences.length);
    assert.ok(pureStd >= 24, `${domain}: 剥离令牌后的纯中文句长标准差 ${pureStd.toFixed(2)} 仍须 >= 24`);

    // 3) 零套话、零重字笔误、零口号尾句、零机械章导语报幕、零违禁括号、零 p=0.000
    assert.doesNotMatch(fullProse, BANNED_CLICHE_RE, `${domain}: 严禁出现任何 AI 套话热词`);
    assert.doesNotMatch(fullProse, DUPLICATE_WORD_TYPO_RE, `${domain}: 严禁出现双字连打重字笔误`);
    assert.doesNotMatch(fullProse, SLOGAN_ENDING_RE, `${domain}: 严禁出现空洞口号式结尾`);
    assert.doesNotMatch(fullProse, MECHANICAL_SIGNPOST_RE, `${domain}: 严禁出现“本章分析了/下一章将”机械报幕`);
    assert.doesNotMatch(fullProse, FORBIDDEN_BRACKETS_RE, `${domain}: 正文严禁出现禁用方头/直角括号`);
    assert.doesNotMatch(fullProse, /p\s*=\s*0?\.000\b/iu, `${domain}: 严禁出现 p=0.000 零值截断显著性`);
  }
});

test('CI-FE-24 [8/188] 对策四要素刚性闭环 + ROI/止损熔断矩阵 + 非显著项零强配预算 + benchmarkReport 100 分满贯门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const measuresSec = pack.report.report.find((s) => sectionNodeId(s) === 'plan.measures');
    const feasibilitySec = pack.report.report.find((s) => sectionNodeId(s) === 'plan.feasibility');
    const suggestSec = pack.report.report.find((s) => sectionNodeId(s) === 'conclusion.suggestions');
    const limitsSec = pack.report.report.find((s) => sectionNodeId(s) === 'conclusion.limits');
    assert.ok(measuresSec && feasibilitySec && suggestSec && limitsSec, `${domain}: 第九章与第十章对策局限小节须齐全`);

    // 1) 严守显著性边界：明确声明不为 p >= 0.05 非显著控制项配置核心预算
    assert.match(measuresSec.body, /不为\s*\$p\\ge 0\.05\$\s*非显著控制项配置/u, `${domain}: plan.measures 须声明非显著项零强配预算`);
    assert.match(suggestSec.body, /\$p\\ge 0\.05\$\s*的非显著控制项均不强/u, `${domain}: conclusion.suggestions 须声明非显著项零强配预算`);

    // 2) 四要素闭环：实证断点 + 属地制度载体 + 具名科室 + 量化 KPI 与成本/退订止损红线
    assert.ok(measuresSec.body.includes(pack.blueprint.localGovernancePolicies[0]), `${domain}: plan.measures 须衔接属地真实治理载体`);
    assert.ok(suggestSec.body.includes(pack.blueprint.localGovernancePolicies[0]), `${domain}: conclusion.suggestions 须衔接属地真实治理载体`);
    assert.match(suggestSec.body, /12%/u, `${domain}: 建议须包含 12% 单客边际成本增幅约束`);
    assert.match(suggestSec.body, /4\.0%/u, `${domain}: 建议须包含 4.0% 消息退订屏蔽熔断红线`);

    const matrixSnap = pack.report.quality?.results.find((r) => r.method === 'pilot-decision-matrix');
    assert.ok(matrixSnap, `${domain}: 必须登记 pilot-decision-matrix 量化 KPI 与止损矩阵表`);
    assert.equal(matrixSnap.rows.length, 4, `${domain}: 决策矩阵表须包含 M1–M4 四大模块`);

    // 3) 交叉引用零悬空 + 研究质量核验全绿 + benchmarkReport 100 分且 6 项国奖红队检查零违规
    const dangling = danglingReferences(pack.report);
    assert.equal(dangling.length, 0, `${domain}: 全篇图表与文献交叉引用必须 0 悬空: ${JSON.stringify(dangling)}`);

    await assert.doesNotReject(
      () => verifyResearchQuality(pack.report.quality),
      `${domain}: verifyResearchQuality 全快照 SHA-256 指纹核验必须零异常通过`,
    );

    const bench = benchmarkReport(pack.report);
    assert.equal(bench.score, 100, `${domain}: benchmarkReport 得分必须达到 100 满分`);
    const nonPass = bench.checks.filter((c) => c.status !== 'pass' && c.status !== 'na');
    assert.deepEqual(nonPass, [], `${domain}: benchmarkReport 不得存在任何 fail 或 partial 检查项`);

    for (const redTeamId of [
      'abstractPageLock',
      'heywoodAndSemFit',
      'completeSeparation',
      'likertMeanImpute',
      'sampleExtrapolation',
      'rawSoftwareToken',
      'clusterCircular',
      'oddsRatio',
      'rankMedian',
      'nullResult',
    ]) {
      const check = bench.checks.find((c) => c.id === redTeamId);
      assert.ok(check, `${domain}: benchmarkReport 必须包含红队检查项 ${redTeamId}`);
      assert.notEqual(check.status, 'fail', `${domain}: 红队检查项 ${redTeamId} 严禁触发 fail: ${check.detail}`);
    }
  }
});

test('CI-FE-24 [9/188] storyline-brief 叙事总纲、15 模型最小统计报告契约（M01–M15）与跨节 8-gram 零复读回声门禁', async () => {
  // 1) M01–M15 最小统计报告契约完整性
  assert.equal(CORE_15_MODEL_CONTRACTS.length, 15, 'CORE_15_MODEL_CONTRACTS 必须精确锁死 15 类核心统计与机器学习模型');
  const contractIds = CORE_15_MODEL_CONTRACTS.map((c) => c.id);
  assert.equal(contractIds[0], 'M01_reliability');
  assert.equal(contractIds[14], 'M15_causal_mcda');
  for (const c of CORE_15_MODEL_CONTRACTS) {
    assert.doesNotMatch(c.contract, FORBIDDEN_BRACKETS_RE, `${c.id} 契约文本不得含违禁括号`);
    assert.ok(c.contract.length >= 30, `${c.id} 契约细则须具实质统计约束力`);
  }

  // 2) 母洞察仅限 3 个核心统摄节点注入
  assert.deepEqual(
    [...MOTHER_INSIGHT_NODES].sort(),
    ['abstract', 'conclusion.findings', 'diagnosis.problems'],
    '全篇母洞察必须严格限制在 3 个统摄节点，防止 28 节口号回声',
  );

  // 3) 章节语料技能块关键契约锁死
  const absSkill = sectionCorpusSkillBlock('abstract', 'empirical');
  assert.match(absSkill, /900–1,020/u, 'abstract 语料技能块须锁死 900–1,020 字单页规格 A');
  assert.match(absSkill, /10–14/u, 'abstract 语料技能块须锁死 10–14 处加粗扫视锚点');
  assert.match(absSkill, /1,050–1,450/u, 'abstract 语料技能块须警示 1,050–1,450 字跨页悬空死区');

  const designSkill = sectionCorpusSkillBlock('design.content', 'empirical');
  assert.match(designSkill, /Cohen's κ > 0\.80|前哨/u, 'design.content 语料技能块须强制前哨发现向问卷构念映射');

  const actionSkill = sectionCorpusSkillBlock('conclusion.suggestions', 'empirical');
  assert.match(actionSkill, /p ≥ 0\.05|p >= 0\.05/u, 'conclusion.suggestions 语料技能块须禁止对非显著变量强配对策');

  // 4) 四大标杆课题 buildDeterministicStorylineBrief 单主责主张、母洞察三节门控与 checkCrossSectionEcho 回声守卫
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const brief = buildDeterministicStorylineBrief(pack, pack.blueprint, 'empirical');
    assert.equal(brief.claims.length, 8, `${domain}: 叙事总纲须生成 CLM-1..8 八条单主责实证主张`);
    assert.equal(
      new Set(brief.claims.map((c) => c.ownerNode)).size,
      8,
      `${domain}: 八条实证主张必须各自绑定唯一主责章节 ownerNode，杜绝跨章复读精确数字`,
    );
    for (const clm of brief.claims) {
      assert.equal(/\d/u.test(clm.qualitativeTakeaway), false, `${domain}: ${clm.claimId} 定性要点严禁夹带原始数字`);
    }
    assert.equal(/\d/u.test(brief.motherInsight), false, `${domain}: 全篇母洞察严禁硬塞原始数字`);
    assert.equal(brief.clusterPersonas.length, 3, `${domain}: 叙事总纲须提炼 3 类中文学术受众分群画像`);
    for (const p of brief.clusterPersonas) {
      assert.doesNotMatch(p.academicName, RAW_SOFTWARE_TOKEN_RE, `${domain}: 分群画像严禁残留原始英文簇标`);
    }

    for (const allowedNode of ['abstract', 'diagnosis.problems', 'conclusion.findings']) {
      const allowedStory = formatStorylineForSection(brief, allowedNode);
      assert.equal(
        allowedStory.includes(brief.motherInsight),
        true,
        `${domain}: 统摄节点 ${allowedNode} 必须注入母洞察`,
      );
    }
    for (const nonOwnerNode of ['intro.background', 'design.methods', 'sample.profile', 'drivers.model', 'plan.measures']) {
      const nonOwnerStory = formatStorylineForSection(brief, nonOwnerNode);
      assert.equal(
        nonOwnerStory.includes(brief.motherInsight),
        false,
        `${domain}: 非统摄节点 ${nonOwnerNode} 严禁注入母洞察原文`,
      );
    }
  }

  // 验证 checkCrossSectionEcho 放行差异化统计正文、精准拦截跨四节机械套话复读
  const cleanMultiSecDoc = {
    ...createEditorContent(),
    version: 2,
    report: [
      { id: 's-intro-background', title: '（一）研究背景', body: '基层助餐网络覆盖提速与终端餐品冷热体验分化并存。', source: '' },
      { id: 's-design-purpose', title: '（一）调查目的', body: '围绕四项具体研究问题界定抽样总体与分支跳转边界。', source: '' },
      { id: 's-drivers-model', title: '（一）回归模型分析', body: '控制总体满意度后多元线性方程揭示透明补贴规则具备显著净关联。', source: '' },
      { id: 's-plan-measures', title: '（二）具体实施方案', body: '衔接民政助餐补贴通刷制度压实窗口前置计价与季度复核门槛。', source: '' },
    ],
  };
  assert.equal(checkCrossSectionEcho(cleanMultiSecDoc).passed, true, '差异化统计正文须通过 8-gram 回声核验');

  const echoedPhrase = '全面构建多维协同联动机制提升整体服务效能';
  const echoedDoc = {
    ...cleanMultiSecDoc,
    report: cleanMultiSecDoc.report.map((sec) => ({ ...sec, body: `${sec.body}${echoedPhrase}。` })),
  };
  const failedEcho = checkCrossSectionEcho(echoedDoc);
  assert.equal(failedEcho.passed, false, '跨四节机械套话复读必须被 checkCrossSectionEcho 精准拦截');
  assert.ok(failedEcho.echoedNgrams.length > 0);
});

test('CI-FE-24 [10/188] rich-study.ts 与 Wave 34 六份独占源码确定性纯度及零污染静态门禁', () => {
  const richStudyUrl = new URL('../lib/agent/rich-study.ts', import.meta.url);
  const guardSelfUrl = new URL(import.meta.url);
  const richSrc = fs.readFileSync(richStudyUrl, 'utf8');
  const selfSrc = fs.readFileSync(guardSelfUrl, 'utf8');

  // 1) rich-study.ts 注释外严禁非确定性随机或跨平台浮点超越函数
  const strippedRich = richSrc.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, '');
  assert.doesNotMatch(
    strippedRich,
    /Math\.(?:random|log|cos|sin|exp|pow|tan|atan)\b|\.sort\(\s*\(\s*\)\s*=>/u,
    'rich-study.ts 必须保持 100% 跨平台 IEEE-754 确定性可复算算术',
  );

  // 2) 本护栏文件自身纯 LF 换行、零禁用括号字面量、零焦点测试锁定陷阱
  assert.equal(selfSrc.includes('\r\n'), false, '护栏测试源码必须保持纯 LF 换行');
  assert.doesNotMatch(selfSrc, FORBIDDEN_BRACKETS_RE, '护栏测试源码自身不得包含未转义禁用括号字面量');
  const focusToken = ['.', 'on', 'ly'].join('');
  assert.equal(selfSrc.includes(focusToken), false, '护栏测试源码严禁出现任何焦点测试锁定标记');
});

test('CI-FE-24 [11/188] 四大样板全案 10 页总决赛路演幻灯片（结论先行标题 + 加粗扫视锚点 + 双栏对照 + 三段评委防守讲稿 + .pptx 真导出）门禁', async () => {
  const packs = await loadBenchmarkPacks();
  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );

  for (const { domain, pack } of packs) {
    const slides = pack.report.slides;
    assert.equal(slides.length, 10, `${domain}: 路演幻灯片必须精确配置 10 页标准国赛结构`);

    let totalBoldAnchors = 0;
    for (let i = 0; i < slides.length; i++) {
      const s = slides[i];
      assert.equal(s.id, `slide-${i + 1}`, `${domain}: 幻灯片编号须连续为 slide-${i + 1}`);
      assert.ok(s.title.length >= 12 && s.title.length <= 120, `${domain} ${s.id}: 标题长度须凝练合规`);
      assert.equal(s.title.includes('**'), false, `${domain} ${s.id}: 幻灯片标题本身不得夹带裸 **`);
      assert.doesNotMatch(s.title, FORBIDDEN_BRACKETS_RE, `${domain} ${s.id}: 标题严禁出现禁用括号`);
      assert.ok(s.body.trim().length > 0, `${domain} ${s.id}: 幻灯片主栏 body 不得为空`);
      assert.ok(s.aside.trim().length > 0, `${domain} ${s.id}: 幻灯片双栏对照侧栏 aside 不得为空`);

      // 第 2–10 页结论先行标题 + 成对平衡关键效应量加粗锚点
      if (i >= 1) {
        assert.match(
          s.title,
          /难掩|锚定|筑牢|保持|抬升|互证|优选|锁定|收敛|压实/u,
          `${domain} ${s.id}: 正文页必须采用结论先行（Action Title）判断句式: ${s.title}`,
        );
        const bodyAnchors = extractInlineBoldAnchors(s.body);
        const asideAnchors = extractInlineBoldAnchors(s.aside);
        const pageAnchors = [...bodyAnchors, ...asideAnchors];
        assert.ok(
          pageAnchors.length >= 3,
          `${domain} ${s.id}: 正文与双栏侧栏合计须内嵌 >= 3 处关键效应量/指标加粗锚点，实际=${pageAnchors.length}`,
        );
        assert.equal(stripInlineBold(s.body).includes('**'), false, `${domain} ${s.id}: body 不得残留未闭合 **`);
        assert.equal(stripInlineBold(s.aside).includes('**'), false, `${domain} ${s.id}: aside 不得残留未闭合 **`);
        totalBoldAnchors += pageAnchors.length;
      }

      // 图表页须挂载双栏图文对照 objects（标题 text + 左侧 chart + 右侧底板 shape + 右侧对照卡 text）
      if (s.objects !== undefined) {
        assert.equal(s.objects.length, 4, `${domain} ${s.id}: 图表幻灯片须包含 4 个双栏图文对照组件`);
        const objKinds = s.objects.map((o) => o.kind);
        assert.deepEqual(objKinds, ['text', 'chart', 'shape', 'text'], `${domain} ${s.id}: 图表页对象布局顺序须严格对齐`);
        const cardTextObj = s.objects[3];
        assert.ok(
          extractInlineBoldAnchors(cardTextObj.text).length >= 2,
          `${domain} ${s.id}: 图表页右侧对照卡须包含 >= 2 处 **关键指标加粗锚点**`,
        );
      }

      // 全部 10 页备注栏必须包含三段结构化评委尖锐追问防守讲稿
      assert.match(s.notes, /预判评委追问｜/u, `${domain} ${s.id}: 备注须包含“预判评委追问｜”`);
      assert.match(s.notes, /证据章节定位｜/u, `${domain} ${s.id}: 备注须包含“证据章节定位｜”`);
      assert.match(s.notes, /截面推论边界｜/u, `${domain} ${s.id}: 备注须包含“截面推论边界｜”`);
      assert.equal(s.notes.includes('**'), false, `${domain} ${s.id}: 演讲者备注不得残留裸 **`);
      assert.doesNotMatch(s.notes, FORBIDDEN_BRACKETS_RE, `${domain} ${s.id}: 备注严禁出现禁用括号`);
      assert.doesNotMatch(s.notes, /p\s*=\s*0?\.000\b/iu, `${domain} ${s.id}: 备注严禁出现 p=0.000`);
      assert.doesNotMatch(s.notes, BANNED_CLICHE_RE, `${domain} ${s.id}: 备注严禁出现 AI 套话`);

      const slideAi = detectAiFlavor(`${s.title}\n${stripInlineBold(s.body)}\n${stripInlineBold(s.aside)}\n${s.notes}`);
      assert.equal(
        slideAi.hits.filter((h) => h.phrase !== '句长过于齐整（匀质 AI 节奏）').length,
        0,
        `${domain} ${s.id}: 幻灯片与备注不得命中任何套话、重字或口号尾句: ${JSON.stringify(slideAi.hits)}`,
      );
    }

    assert.ok(totalBoldAnchors >= 30, `${domain}: 全套 10 页路演幻灯片累计加粗锚点数 ${totalBoldAnchors} 须 >= 30`);

    // 实跑 buildPptx 验证零文本框溢出（fitText）且生成合法 OOXML 演示文稿流
    const pptxBlob = await buildPptx(pack.report, async () => stubPng);
    assert.ok(pptxBlob.size > 25_000, `${domain}: 路演 .pptx 导出流体积须充实合规，实际=${pptxBlob.size}`);
    const pptxHead = new Uint8Array(await pptxBlob.slice(0, 4).arrayBuffer());
    assert.equal(pptxHead[0], 0x50, `${domain}: .pptx 须为合法 PK ZIP 容器`);
    assert.equal(pptxHead[1], 0x4b, `${domain}: .pptx 须为合法 PK ZIP 容器`);
  }
});

test('CI-FE-24 [12/188] defense-training.ts 问辩防守口径红线（截面因果越界 / OR 误读概率倍数 / 无权样本外推总体）与否定豁免门禁', () => {
  const cleanDraft = {
    ...EMPTY_DEFENSE_DRAFT,
    answer: '本次调查用于辅助街道管理层做决定；在控制总体满意度后，补贴规则透明与持续就餐倾向呈显著正向统计关联。',
    evidence: '见第六章表 6-1（OLS 回归）与表 6-2（二元 Logistic 回归，OR = 2.08，平均边际效应 +12.4 个百分点）。',
    boundary: '单期横截面相关性不能说明导致长期留存；OR 代表发生优势比，不等于转化概率的 2.08 倍；非概率样本不能直接外推至全市总体市场份额。',
    nextStep: '拟按第九章平行对照方案跟踪 30 天实际复访率，并对照统计年鉴人口基数核验样本结构。',
    owner: '方法负责人主答（为什么导致差异问题备份）',
    evidenceState: 'documented',
  };
  const cleanRes = reviewDefenseDraft(cleanDraft);
  assert.equal(cleanRes.status, 'needs_human_review');
  assert.equal(cleanRes.verified, false);
  assert.deepEqual(
    cleanRes.warnings,
    [],
    `合规克制答辩稿与否定免责声明不得误触发任何红线告警，实际: ${JSON.stringify(cleanRes.warnings)}`,
  );

  // 交代事后分层加权校准外推时，仅触发既有加权人工复核提示，不误报无权样本外推红线
  const weightedExtrapRes = reviewDefenseDraft({
    ...cleanDraft,
    boundary: '经统计年鉴事后分层加权校准后审慎评估区域外推区间。',
  });
  assert.equal(
    weightedExtrapRes.warnings.some((w) => /无权或便利样本直接外推总体/u.test(w)),
    false,
    '明确交代事后分层加权校准时不应误报无权外推红线',
  );

  // 1) 横截面强因果越界词（导致 / 决定 / 直接驱动）精准触发并定位字段
  const causalRes = reviewDefenseDraft({
    ...cleanDraft,
    answer: '回归系数表明补贴透明规则直接驱动了复购率增长，并且餐品温度决定了受访者满意度。',
    nextStep: '据此说明价格因素导致用户流失。',
  });
  assert.equal(causalRes.warnings.length, 1);
  assert.match(causalRes.warnings[0], /直接回应、下一步核验或修复/u);
  assert.match(causalRes.warnings[0], /横截面强因果措辞/u);
  assert.doesNotMatch(causalRes.warnings[0], FORBIDDEN_BRACKETS_RE);

  // 2) OR 误读为概率倍数精准触发
  const orMisreadRes = reviewDefenseDraft({
    ...cleanDraft,
    answer: '模型中既往体验的优势比 OR = 2.08，说明体验者报名试行方案的概率是未体验者的 2.08 倍。',
    evidence: '发生比结果证明签约可能性直接翻倍。',
  });
  assert.equal(orMisreadRes.warnings.length, 1);
  assert.match(orMisreadRes.warnings[0], /直接回应、证据定位/u);
  assert.match(orMisreadRes.warnings[0], /优势比（OR）表述为概率倍数/u);

  // 3) 无权或便利样本直接外推总体市场份额精准触发
  const extrapRes = reviewDefenseDraft({
    ...cleanDraft,
    boundary: '本次线上便利样本占比可直接外推代表全市老年群体总体需求，受访者占比等于市场份额。',
  });
  assert.equal(extrapRes.warnings.length, 1);
  assert.match(extrapRes.warnings[0], /适用边界与影响/u);
  assert.match(extrapRes.warnings[0], /外推总体/u);
});

test('CI-FE-24 [13/188] 三处科研工坊全大写英文眉标纯中文化（ReportFigureStudio / NetExamStudio / SamplingDesigner）门禁', () => {
  const studioSpecs = [
    {
      relPath: '../components/editors/ReportFigureStudio.tsx',
      bannedEyebrow: 'PROJECT FIGURES',
      expectedZh: '项目图表库',
    },
    {
      relPath: '../components/exam/NetExamStudio.tsx',
      bannedEyebrow: 'KNOWLEDGE PRACTICE',
      expectedZh: '方法实训题库',
    },
    {
      relPath: '../components/sampling/SamplingDesigner.tsx',
      bannedEyebrow: 'SAMPLING DESIGN',
      expectedZh: '抽样方案设计',
    },
  ];

  for (const spec of studioSpecs) {
    const src = fs.readFileSync(new URL(spec.relPath, import.meta.url), 'utf8');
    assert.equal(
      src.includes(spec.bannedEyebrow),
      false,
      `${spec.relPath} 严禁残留未汉化英文眉标 "${spec.bannedEyebrow}"`,
    );
    assert.equal(
      src.includes(spec.expectedZh),
      true,
      `${spec.relPath} 必须渲染规范纯中文眉标 "${spec.expectedZh}"`,
    );
    assert.equal(src.includes('\r\n'), false, `${spec.relPath} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${spec.relPath} 严禁出现禁用括号`);
  }
});

test('CI-FE-24 [14/188] Wave 34 六份独占模块纯 LF 换行与零禁用符号总锁', () => {
  const ownedFiles = [
    '../lib/agent/rich-study.ts',
    '../lib/defense-training.ts',
    '../components/editors/ReportFigureStudio.tsx',
    '../components/exam/NetExamStudio.tsx',
    '../components/sampling/SamplingDesigner.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  for (const rel of ownedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
  }
});

// ============================================================================
// Wave 36 (Pillar 3A): 第十七届正文 65 页上限与独立分卷附录核查 + 盲审三大附录结构模板门禁
// ============================================================================

const nodeRequire = createRequire(import.meta.url);
const ts = nodeRequire('typescript');
const RAW_HEX_COLOR_RE = /#[0-9a-fA-F]{3,8}\b/u;
const CROSS_SECTIONAL_CAUSAL_RE = /直接驱动|直接决定|必然导致|彻底消除了/u;

let cachedWave36Editors = null;
function loadWave36AppendixEditors() {
  if (cachedWave36Editors) return cachedWave36Editors;

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      return {
        tag,
        props: props ?? {},
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
      };
    },
    useMemo(factory) {
      return factory();
    },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
    useRef(initial) {
      return { current: initial };
    },
    useEffect() {},
    useLayoutEffect() {},
  };

  function compileTsxComponent(relUrl, extraModules = {}) {
    const absUrl = new URL(relUrl, import.meta.url);
    const sourceText = fs.readFileSync(absUrl, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: relUrl,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    const moduleMap = {
      react: mockReact,
      '@/lib/blind-and-ai-compliance-ledger': complianceLedgerMod,
      '@/lib/citation-provenance-ledger': citationProvenanceMod,
      '@/lib/evidence-appendices': evidenceAppendicesMod,
      '@/lib/executive-policy-brief': executivePolicyBriefMod,
      '@/lib/fdr-and-triangulation-weaver': fdrTriangulationMod,
      '@/lib/paper-layout': paperLayoutMod,
      '@/lib/questionnaire': questionnaireMod,
      '@/lib/report-appendices': reportAppendicesMod,
      '@/lib/report-format': reportFormatMod,
      '@/lib/typography': typographyMod,
      '../motion/useWorkspaceMotion': {
        useContentReveal() {
          return { current: null };
        },
      },
      './AppendixHelper.module.css': cssProxy,
      './EvidenceAppendicesPanel.module.css': cssProxy,
      ...extraModules,
    };

    const cjsModule = { exports: {} };
    const localRequire = (specifier) => {
      if (specifier in moduleMap) return moduleMap[specifier];
      throw new Error(`Unexpected specifier in Wave 36 TSX test loader: ${specifier}`);
    };
    const evaluator = new Function('require', 'exports', 'module', 'React', transpiled.outputText);
    evaluator(localRequire, cjsModule.exports, cjsModule, mockReact);
    return { exports: cjsModule.exports, sourceText };
  }

  const helperLoaded = compileTsxComponent('../components/editors/AppendixHelper.tsx');
  const panelLoaded = compileTsxComponent('../components/editors/EvidenceAppendicesPanel.tsx', {
    './AppendixHelper': helperLoaded.exports,
  });

  cachedWave36Editors = {
    helperExports: helperLoaded.exports,
    helperSource: helperLoaded.sourceText,
    panelExports: panelLoaded.exports,
    panelSource: panelLoaded.sourceText,
  };
  return cachedWave36Editors;
}

function collectVNodeText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectVNodeText).join('');
  if (typeof node === 'object' && Array.isArray(node.children)) {
    return node.children.map(collectVNodeText).join('');
  }
  return '';
}

function findVNodes(node, predicate, bucket = []) {
  if (!node || typeof node !== 'object') return bucket;
  if (Array.isArray(node)) {
    for (const child of node) findVNodes(child, predicate, bucket);
    return bucket;
  }
  if (predicate(node)) bucket.push(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) findVNodes(child, predicate, bucket);
  }
  return bucket;
}

test('CI-FE-24 [15/188] 第十七届正附分卷核查：四大国奖样板全案正卷 <= 65 页合规且独立附录单独计页不挤占正卷上限', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;
  const packs = await loadBenchmarkPacks();

  for (const { domain, pack } of packs) {
    const budget = computeEdition17AppendixVolumeBudget(pack.report);
    assert.equal(budget.mainPageLimit, 65, `${domain}: 主文档页数上限必须严格锁定 65 页`);
    assert.equal(budget.status, 'safe', `${domain}: 样板全案主文档应处于 safe 容量区间`);
    assert.equal(budget.statusLabel, '正卷容量合规');
    assert.ok(
      budget.mainEstimatedPages >= 18 && budget.mainEstimatedPages <= 57,
      `${domain}: 主文档预估页数应落在合理实证报告区间 (18..57)，实得 ${budget.mainEstimatedPages}`,
    );
    assert.ok(
      budget.appendixSectionCount >= 4,
      `${domain}: 样板全案至少包含 4 节独立附录，实得 ${budget.appendixSectionCount}`,
    );
    assert.ok(
      budget.appendixEstimatedPages >= 1,
      `${domain}: 独立附录分卷应独立折算预估页数，实得 ${budget.appendixEstimatedPages}`,
    );
    assert.equal(budget.embeddedQuestionnaireItemsInMain, 0, `${domain}: 样板正文章节严禁混入原始问卷题干`);
    assert.doesNotMatch(budget.summaryText, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(budget.splitAdvice, FORBIDDEN_BRACKETS_RE);

    // 定理验证：向独立附录追加 28,000 字长台账，主文档正卷预估页数必须纹丝不动（不挤占 65 页预算）
    const expandedAppendixContent = structuredClone(pack.report);
    const appendixSec = expandedAppendixContent.report.find(
      (s) => reportFormatMod.reportPart(s.title) === 'appendix',
    );
    assert.ok(appendixSec, `${domain}: 必须能定位到独立附录节`);
    appendixSec.body = `${appendixSec.body}\n${'补充四阶质控逐行核对明细与稳健性对账记录。'.repeat(1350)}`;

    const expandedBudget = computeEdition17AppendixVolumeBudget(expandedAppendixContent);
    assert.equal(
      expandedBudget.mainEstimatedPages,
      budget.mainEstimatedPages,
      `${domain}: 独立附录扩充不应增加主文档正卷预估页数`,
    );
    assert.ok(
      expandedBudget.appendixEstimatedPages >= budget.appendixEstimatedPages + 25,
      `${domain}: 独立附录扩充后应准确反映在附录分卷预估页数中`,
    );
  }
});

test('CI-FE-24 [16/188] 第十七届正附分卷核查：正卷逼近上限（58–65 页 warning）与超出上限（> 65 页 exceeded）分级预警门禁', () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;

  const emptyDraft = createEditorContent();
  emptyDraft.report = [{ id: 's-empty', title: '一、绪论', body: '' }];
  const emptyBudget = computeEdition17AppendixVolumeBudget(emptyDraft);
  assert.equal(emptyBudget.mainEstimatedPages, 1);
  assert.equal(emptyBudget.appendixSectionCount, 0);
  assert.equal(emptyBudget.appendixEstimatedPages, 0);
  assert.match(emptyBudget.splitAdvice, /尚未配置独立附录章节/u);

  const nearLimitDraft = createEditorContent();
  nearLimitDraft.report = [
    { id: 's-abs', title: '摘要', body: '本调查围绕社区民生服务满意度开展实证研究。'.repeat(42) },
    { id: 's-body', title: '一、实证分析主干', body: '受访样本在核心维度呈现出稳健结构分化特征。'.repeat(2900) },
    { id: 's-ref', title: '参考文献', body: '国家统计局公开年度统计公报汇编。'.repeat(30) },
    { id: 's-app', title: '附录一 调查问卷', body: '尊敬的受访者，感谢参与本次匿名调研。'.repeat(40) },
  ];
  const nearBudget = computeEdition17AppendixVolumeBudget(nearLimitDraft);
  assert.ok(
    nearBudget.mainEstimatedPages >= 58 && nearBudget.mainEstimatedPages <= 65,
    `逼近上限样本应落在 58..65 页，实得 ${nearBudget.mainEstimatedPages}`,
  );
  assert.equal(nearBudget.status, 'warning');
  assert.equal(nearBudget.statusLabel, '正卷逼近上限');
  assert.match(nearBudget.splitAdvice, /逼近 65 页红线/u);

  const exceededDraft = structuredClone(nearLimitDraft);
  exceededDraft.report[1].body = '受访样本在核心维度呈现出稳健结构分化特征。'.repeat(3600);
  const exceededBudget = computeEdition17AppendixVolumeBudget(exceededDraft);
  assert.ok(exceededBudget.mainEstimatedPages > 65, `超限样本应 > 65 页，实得 ${exceededBudget.mainEstimatedPages}`);
  assert.equal(exceededBudget.status, 'exceeded');
  assert.equal(exceededBudget.statusLabel, '正卷超出上限');
  assert.ok(exceededBudget.mainUsagePct > 100);
  assert.match(exceededBudget.splitAdvice, /超出第十七届正文 65 页上限/u);
});

test('CI-FE-24 [17/188] 第十七届正附分卷核查：正文章节硬塞 >= 5 道原始问卷题干精准拦截与附录合法承载零误报门禁', () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;

  const rawItemsText = [
    '1. 请问您过去一个月使用社区助餐服务的频次是多少？（单选题）',
    '2. 请问您最常前往的助餐点步行耗时约为多少分钟？（单选题）',
    '3. 请问您在就餐过程中遇到过哪些不便情形？（多选题）',
    '4. Q4. 您对当前助餐点餐品保温效果的满意程度如何？',
    '5. 第 5 题：您是否知晓所在街道现行的长者助餐补贴申领规则？',
    '6. 6. 您未来半年内继续使用社区助餐服务的意愿有多强？（量表题）',
  ].join('\n');

  const pollutedMain = createEditorContent();
  pollutedMain.report = [
    { id: 's-1', title: '二、问卷设计与变量测量', body: rawItemsText },
    { id: 's-app', title: '附录一 调查问卷', body: '待补充。' },
  ];
  const pollutedBudget = computeEdition17AppendixVolumeBudget(pollutedMain);
  assert.ok(pollutedBudget.embeddedQuestionnaireItemsInMain >= 6);
  assert.equal(pollutedBudget.status, 'warning');
  assert.equal(pollutedBudget.statusLabel, '正卷混入题项');
  assert.match(pollutedBudget.splitAdvice, /原始问卷题干/u);
  assert.match(pollutedBudget.splitAdvice, /独立附录一/u);

  const cleanSeparated = createEditorContent();
  cleanSeparated.report = [
    {
      id: 's-1',
      title: '二、问卷设计与变量测量',
      body: '1. 核心构念维度划分与操作化定义\n2. 预调查信度与建构效度摘要检验\n本研究围绕服务可及性、餐品质量与持续意愿构建多指标量表。',
    },
    { id: 's-app', title: '附录一 调查问卷', body: rawItemsText },
  ];
  const cleanBudget = computeEdition17AppendixVolumeBudget(cleanSeparated);
  assert.equal(cleanBudget.embeddedQuestionnaireItemsInMain, 0, '原始问卷放入独立附录且正文仅含规范小标题时必须零误报');
  assert.equal(cleanBudget.status, 'safe');
});

test('CI-FE-24 [18/188] 盲审合规三大独立附录模板元数据契约与蓝图节点 1:1 对齐门禁', () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES } = helperExports;

  assert.equal(EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES.length, 3);
  assert.deepEqual(
    EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES.map((t) => t.kind),
    ['questionnaire', 'cleaning_ledger', 'ai_disclosure'],
  );
  assert.deepEqual(
    EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES.map((t) => t.node),
    ['appendix.questionnaire', 'appendix.data', 'appendix.ai'],
  );

  for (const meta of EDITION17_BLIND_SAFE_APPENDIX_TEMPLATES) {
    assert.ok(meta.title.length >= 10);
    assert.ok(meta.actionLabel.length >= 8);
    assert.ok(meta.summary.length >= 24);
    assert.equal(meta.checklist.length, 3);
    for (const item of [meta.title, meta.actionLabel, meta.summary, ...meta.checklist]) {
      assert.doesNotMatch(item, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(item, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);
    }
  }
});

test('CI-FE-24 [19/188] 盲审模板 ①（调查问卷及跳答逻辑说明）：统计法匿名四要素、条件跳答路由提取与院校名自动脱敏门禁', () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { buildBlindSafeAppendixTemplate } = helperExports;
  const content = createEditorContent();

  const mockQuestionnaire = {
    title: '\u3010初稿\u3011某某财经大学统计学院社区助餐调查问卷',
    introduction: '欢迎作答。',
    questions: [
      {
        id: 'q1',
        text: '请问您本人或同住长者是否居住在本市城区街道？',
        type: 'single',
        purpose: 'screening',
        required: true,
        choices: [
          { code: '1', label: '是，属于目标调研范围' },
          { code: '2', label: '否（礼貌终止）' },
        ],
      },
      {
        id: 'q2',
        text: '请问您过去半年是否实际在社区助餐点用过餐？',
        type: 'single',
        required: true,
        choices: [
          { code: '1', label: '实际用过餐' },
          { code: '2', label: '听说过但尚未用餐' },
        ],
      },
      {
        id: 'q3',
        text: '请评价您对社区助餐点出餐效率与保温质量的满意程度：',
        type: 'likert',
        required: true,
        min: 1,
        max: 5,
        minLabel: '非常不满意',
        maxLabel: '非常满意',
        condition: { questionId: 'q2', codes: ['1'] },
      },
    ],
  };

  const lines = buildBlindSafeAppendixTemplate('questionnaire', content, mockQuestionnaire);
  const joined = lines.join('\n');

  assert.match(joined, /我们是全国大学生市场调查与分析大赛参赛调研团队/u, '必须完整保留全国大学生赛事称谓且不误伤“大学生”字样');
  assert.match(joined, /中华人民共和国统计法/u, '必须包含统计法保密法定依据');
  assert.match(joined, /全匿名/u, '必须包含匿名采集要素');
  assert.match(joined, /5 至 8 分钟/u, '必须包含预计作答时长要素');
  assert.match(joined, /随时自愿退出/u, '必须包含自愿退出权利要素');
  assert.match(joined, /共设 3 道测量题项/u, '必须动态汇总总题数');
  assert.match(joined, /前置目标人群甄别题 1 道/u, '必须动态汇总前置甄别题数');
  assert.match(joined, /核心态度与体验量表题 1 道/u, '必须动态汇总量表题数');
  assert.match(joined, /第 3 题（量表单?题）受第 2 题触发.*实际用过餐/u, '必须精准提取条件跳答父子题映射');
  assert.doesNotMatch(joined, /财经大学|统计学院/u, '必须自动脱敏问卷标题中混入的高校与院系名称');
  assert.doesNotMatch(joined, FORBIDDEN_BRACKETS_RE, '必须净化禁用括号');

  const fallbackLines = buildBlindSafeAppendixTemplate('questionnaire', content, null);
  assert.ok(fallbackLines.length >= 6);
  assert.match(fallbackLines.join('\n'), /前置甄别终止分支/u);
});

test('CI-FE-24 [20/188] 盲审模板 ②（四阶数据清洗剔除台账与补充检验表）：四阶筛查、SD = 0 直线作答、游程检验与样本对账门禁', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { buildBlindSafeAppendixTemplate } = helperExports;
  const [{ pack }] = await loadBenchmarkPacks();

  const registeredLines = buildBlindSafeAppendixTemplate('cleaning_ledger', pack.report, null);
  const registeredJoined = registeredLines.join('\n');
  assert.match(registeredJoined, /已登记的 \d+ 项统计分析记录实时对齐/u);
  assert.match(registeredJoined, /第一阶（目标边界与答卷完整性核查）/u);
  assert.match(registeredJoined, /第二阶（最短作答时长与隐蔽注意力核验筛查）/u);
  assert.match(registeredJoined, /第三阶（量表同行同分直线作答与逻辑一致性筛查）.*SD = 0/u);
  assert.match(registeredJoined, /第四阶（编码区间越界核查与入库序列随机性检验）.*游程随机性检验.*p > 0\.05/u);
  assert.match(registeredJoined, /跨分析模块有效样本分母对账/u);
  assert.doesNotMatch(registeredJoined, FORBIDDEN_BRACKETS_RE);

  const blankContent = createEditorContent();
  const blankLines = buildBlindSafeAppendixTemplate('cleaning_ledger', blankContent, null);
  const blankJoined = blankLines.join('\n');
  assert.match(blankJoined, /按真实回收日志逐行核对各阶段剔除份数与保留比例/u, '未登记结果时严禁凭空编造样本数字');
  assert.doesNotMatch(blankJoined, /有效样本量为 [1-9]\d* 份/u, '空白工程下不得虚构有效样本份数');
});

test('CI-FE-24 [21/188] 盲审模板 ③（智能辅助工具透明披露与一手数据人工核验声明）：双盲匿名、禁替实地调查与人工逐项核验门禁', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { buildBlindSafeAppendixTemplate } = helperExports;
  const [{ pack }] = await loadBenchmarkPacks();

  const lines = buildBlindSafeAppendixTemplate('ai_disclosure', pack.report, null);
  const joined = lines.join('\n');

  assert.match(joined, /双盲评审匿名合规与独立原创声明/u);
  assert.match(joined, /未出现任何参赛高校名称、院系标识、指导教师姓名/u);
  assert.match(joined, /绝不以任何智能辅助工具替代真实线下走访/u);
  assert.match(joined, /绝未使用智能工具模拟生成虚拟受访者样本/u);
  assert.match(joined, /统计图 \d+ 幅、三线统计表 \d+ 张与数学公式 \d+ 个/u, '必须如实联动报告确定性图表公式块计数');
  assert.match(joined, /交叉人工复核.*承担全部学术责任/u);
  assert.doesNotMatch(joined, FORBIDDEN_BRACKETS_RE);
  assert.doesNotMatch(joined, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);
});

test('CI-FE-24 [22/188] 三大盲审附录模板与 writeAppendix + parseEditorContent + benchmarkReport 100 分端到端无损写入门禁', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { buildBlindSafeAppendixTemplate } = helperExports;
  const [{ pack }] = await loadBenchmarkPacks();

  let working = structuredClone(pack.report);
  const nodePairs = [
    ['questionnaire', 'appendix.questionnaire'],
    ['cleaning_ledger', 'appendix.data'],
    ['ai_disclosure', 'appendix.ai'],
  ];

  for (const [kind, node] of nodePairs) {
    const lines = buildBlindSafeAppendixTemplate(kind, working, pack.questionnaire ?? null);
    assert.ok(lines.length >= 6, `${kind} 模板段落数应完整充实`);
    const written = reportAppendicesMod.writeAppendix(working, node, lines);
    working = parseEditorContent(written.content);
  }

  assert.equal(danglingReferences(working).length, 0, '追加三大盲审附录模板后图表公式文献引用必须保持零悬空');
  const bench = benchmarkReport(working);
  assert.equal(
    bench.score,
    100,
    `追加三大盲审附录模板后 benchmarkReport 必须维持 100 分满贯，实得 ${bench.score}`,
  );
});

test('CI-FE-24 [23/188] 三大盲审附录模板学术文风纯度：detectAiFlavor 零命中、零重字笔误、零口号尾句与零强因果越界门禁', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const { buildBlindSafeAppendixTemplate } = helperExports;
  const [{ pack }] = await loadBenchmarkPacks();

  for (const kind of ['questionnaire', 'cleaning_ledger', 'ai_disclosure']) {
    const text = buildBlindSafeAppendixTemplate(kind, pack.report, pack.questionnaire ?? null).join('\n');
    const flavorReport = detectAiFlavor(text);
    assert.equal(flavorReport.score, 0, `${kind} 模板套话指数必须为 0: ${flavorReport.summary}`);
    assert.deepEqual(flavorReport.hits, [], `${kind} 模板严禁触发 detectAiFlavor 套话检出: ${JSON.stringify(flavorReport)}`);
    assert.doesNotMatch(text, DUPLICATE_WORD_TYPO_RE, `${kind} 模板严禁出现重字笔误`);
    assert.doesNotMatch(text, SLOGAN_ENDING_RE, `${kind} 模板严禁出现空洞口号尾句`);
    assert.doesNotMatch(text, BANNED_CLICHE_RE, `${kind} 模板严禁出现高频 AI 套话`);
    assert.doesNotMatch(text, CROSS_SECTIONAL_CAUSAL_RE, `${kind} 模板严禁出现横截面强因果越界词`);
    assert.doesNotMatch(text, /\bp\s*=\s*0\.000\b/iu, `${kind} 模板严禁出现 p=0.000 截断写法`);
  }
});

test('CI-FE-24 [24/188] AppendixHelper.tsx 组件渲染与按钮写入实测：三节点专属挂载、65 页核查区与非目标节点 null 契约门禁', async () => {
  const { helperExports } = loadWave36AppendixEditors();
  const AppendixHelper = helperExports.default;
  const [{ pack }] = await loadBenchmarkPacks();

  // 非三类目标节点严格返回 null，守护既有 EditingStudio 挂载契约
  for (const unsupportedNode of ['appendix.interviews', 'appendix.fieldwork', 'appendix.code', 'body.intro']) {
    const res = AppendixHelper({
      node: unsupportedNode,
      content: pack.report,
      questionnaire: null,
      onWrite: () => '',
    });
    assert.equal(res, null, `${unsupportedNode} 必须严格返回 null`);
  }

  const expectedButtonSpecs = [
    {
      node: 'appendix.questionnaire',
      legacyLabel: '写入问卷全文',
      templateLabel: '写入问卷与跳答说明模板',
      expectedWhat: '调查问卷及跳答逻辑说明模板',
    },
    {
      node: 'appendix.data',
      legacyLabel: '生成数据处理说明',
      templateLabel: '写入四阶清洗台账模板',
      expectedWhat: '四阶数据清洗剔除台账与补充检验表模板',
    },
    {
      node: 'appendix.ai',
      legacyLabel: '写入使用说明',
      templateLabel: '写入盲审合规披露声明模板',
      expectedWhat: '智能辅助工具透明披露与一手数据人工核验声明模板',
    },
  ];

  for (const spec of expectedButtonSpecs) {
    const capturedCalls = [];
    const tree = AppendixHelper({
      node: spec.node,
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      disabled: false,
      onWrite(lines, what) {
        capturedCalls.push({ lines, what });
        return '';
      },
    });

    assert.ok(tree, `${spec.node} 必须渲染有效组件树`);
    const budgetRegions = findVNodes(
      tree,
      (n) => n.props && n.props['aria-label'] === '第十七届正文65页上限与独立分卷附录合规核查',
    );
    assert.equal(budgetRegions.length, 1, `${spec.node} 必须挂载第十七届正文65页上限与独立分卷附录合规核查区域`);
    assert.match(collectVNodeText(budgetRegions[0]), /正卷容量合规.*\/ 65 页/u);

    const buttons = findVNodes(tree, (n) => n.tag === 'button');
    const buttonLabels = buttons.map((b) => collectVNodeText(b).trim());
    assert.ok(buttonLabels.includes(spec.legacyLabel), `${spec.node} 必须保留原有按钮 "${spec.legacyLabel}"`);
    assert.ok(buttonLabels.includes(spec.templateLabel), `${spec.node} 必须提供模板按钮 "${spec.templateLabel}"`);

    const tplButton = buttons.find((b) => collectVNodeText(b).trim() === spec.templateLabel);
    assert.equal(typeof tplButton.props.onClick, 'function');
    tplButton.props.onClick();
    assert.equal(capturedCalls.length, 1, `${spec.node} 点击模板按钮应同步触发一次 onWrite`);
    assert.equal(capturedCalls[0].what, spec.expectedWhat);
    assert.ok(capturedCalls[0].lines.length >= 6);
  }
});

test('CI-FE-24 [25/188] EvidenceAppendicesPanel.tsx 组件渲染与底层 evidence-appendices.ts 零回归联合门禁', async () => {
  const { panelExports } = loadWave36AppendixEditors();
  const EvidenceAppendicesPanel = panelExports.default;
  const [{ pack }] = await loadBenchmarkPacks();

  const normalTree = EvidenceAppendicesPanel({
    content: pack.report,
    projectId: 'proj-wave36',
    disabled: false,
    onApply: () => true,
  });
  const normalRegions = findVNodes(
    normalTree,
    (n) => n.props && n.props['aria-label'] === '第十七届正文65页上限与独立分卷附录合规核查',
  );
  assert.equal(normalRegions.length, 1, 'EvidenceAppendicesPanel 必须挂载第十七届正文65页上限核查指示条');
  const normalRegionText = collectVNodeText(normalRegions[0]);
  assert.match(normalRegionText, /第十七届正文 65 页上限与独立分卷附录合规核查/u);
  assert.match(normalRegionText, /正卷容量合规.*主文档正文约 \d+ \/ 65 页.*独立附录分卷 \d+ 节/u);

  const overDraft = structuredClone(pack.report);
  overDraft.report[1].body = `${overDraft.report[1].body}\n${'大规模实证调查交叉列表与稳健性补充讨论。'.repeat(3200)}`;
  const overTree = EvidenceAppendicesPanel({
    content: overDraft,
    projectId: 'proj-wave36',
    disabled: false,
    onApply: () => true,
  });
  const overRegions = findVNodes(
    overTree,
    (n) => n.props && n.props['aria-label'] === '第十七届正文65页上限与独立分卷附录合规核查',
  );
  assert.match(collectVNodeText(overRegions[0]), /正卷超出上限/u);

  // 验证底层 lib/evidence-appendices.ts 契约 100% 零回归
  const proposal = await evidenceAppendicesMod.createEvidenceAppendixProposal(pack.report, {
    projectId: 'proj-wave36',
  });
  assert.ok(Array.isArray(proposal.sections) && proposal.sections.length >= 3);
  assert.deepEqual(Object.keys(proposal.groups).sort(), ['ai', 'claims', 'data']);
});

test('CI-FE-24 [26/188] AppendixHelper.tsx 与 EvidenceAppendicesPanel.tsx 无障碍按钮契约与零裸色值 AST 门禁', () => {
  const { helperSource, panelSource } = loadWave36AppendixEditors();
  const targets = [
    ['components/editors/AppendixHelper.tsx', helperSource],
    ['components/editors/EvidenceAppendicesPanel.tsx', panelSource],
  ];

  for (const [label, src] of targets) {
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁使用裸十六进制色值，必须使用语义 CSS 变量`);
    assert.doesNotMatch(src, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u, `${label} 严禁残留工程黑话`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let buttonCount = 0;
    const untypedButtons = [];
    const unlabeledInputs = [];

    function hasParentLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    function inspectAst(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrMap = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            const k = prop.name.getText(sf);
            const v = prop.initializer ? prop.initializer.getText(sf) : 'true';
            attrMap.set(k, v);
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          buttonCount += 1;
          if (attrMap.get('type') !== '"button"' && attrMap.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'textarea' || tag === 'select') {
          if (!hasParentLabel(node) && !attrMap.has('aria-label') && !attrMap.has('aria-labelledby')) {
            unlabeledInputs.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspectAst);
    }

    inspectAst(sf);
    assert.ok(buttonCount >= 4, `${label} 至少包含 4 个交互按钮`);
    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledInputs, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [27/188] 四大国奖样板全案正附章节排序拓扑（附录严格殿后于参考文献）与分群靶向对策一致性门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const parts = pack.report.report.map((s) => reportFormatMod.reportPart(s.title));
    assert.equal(parts[0], 'abstract', `${domain}: 首节必须为独立摘要`);
    const refIndex = parts.indexOf('references');
    const firstAppendixIndex = parts.indexOf('appendix');
    assert.ok(refIndex > 0, `${domain}: 必须包含参考文献章节`);
    assert.ok(firstAppendixIndex > refIndex, `${domain}: 独立附录分卷必须排在参考文献之后`);
    for (let i = firstAppendixIndex; i < parts.length; i += 1) {
      assert.equal(parts[i], 'appendix', `${domain}: 独立附录分卷内部严禁混入正文章节 (index=${i})`);
    }
  }
});

test('CI-FE-24 [28/188] Wave 36 三份独占模块纯 LF 换行、零禁用括号、零裸十六进制色值与零焦点测试锁定总锁', () => {
  const wave36OwnedFiles = [
    '../components/editors/EvidenceAppendicesPanel.tsx',
    '../components/editors/AppendixHelper.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave36OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 37 (Pillar 2B): SubmissionPreflight 第十七届双卷成册对照卡 + OfficeFileLibrary 双卷四件套导出门禁
// ============================================================================

let cachedWave37Preflight = null;
function loadWave37PreflightComponent() {
  if (cachedWave37Preflight) return cachedWave37Preflight;

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      return {
        tag,
        props: props ?? {},
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
      };
    },
    useMemo(factory) {
      return factory();
    },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
    useRef(initial) {
      return { current: initial };
    },
    useEffect() {},
  };

  const relUrl = '../components/preflight/SubmissionPreflight.tsx';
  const absUrl = new URL(relUrl, import.meta.url);
  const sourceText = fs.readFileSync(absUrl, 'utf8');
  const transpiled = ts.transpileModule(sourceText, {
    fileName: relUrl,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const runnableOutput = transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href));

  const moduleMap = {
    react: mockReact,
    'next/link': {
      default(props) {
        return mockReact.createElement('a', props, props.children);
      },
    },
    '../hosted/HostedSession': {
      useHostedSession() {
        return { loading: false, identityEpoch: 0, session: { authenticated: true, csrfToken: 'csrf-wave37' } };
      },
    },
    '../workbench/shell-kit': {
      useThemePreference() {
        return 'light';
      },
      ThemeToggle() {
        return mockReact.createElement('button', { type: 'button' }, '切换主题');
      },
    },
    '../../lib/submission-preflight-schema': submissionPreflightSchemaMod,
    '../../lib/preflight-upload': preflightUploadMod,
    './SubmissionPreflight.module.css': cssProxy,
  };

  const cjsModule = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in SubmissionPreflight TSX loader: ${specifier}`);
  };
  const evaluator = new Function('require', 'exports', 'module', 'React', runnableOutput);
  evaluator(localRequire, cjsModule.exports, cjsModule, mockReact);

  cachedWave37Preflight = {
    exports: cjsModule.exports,
    sourceText,
  };
  return cachedWave37Preflight;
}

test('CI-FE-24 [29/188] SubmissionPreflight 第十七届双卷成册对照核验：空列表、单卷待拆与正附双卷 + 10 页路演全绿状态转换门禁', () => {
  const { exports: preflightExports } = loadWave37PreflightComponent();
  const { EDITION17_MAIN_PAGE_LIMIT, evaluateEdition17DualVolumePreflightRows } = preflightExports;

  assert.equal(EDITION17_MAIN_PAGE_LIMIT, 65);

  const emptySummary = evaluateEdition17DualVolumePreflightRows([]);
  assert.equal(emptySummary.hasMainVolume, false);
  assert.equal(emptySummary.hasAppendixVolume, false);
  assert.equal(emptySummary.dualVolumeSeparated, false);
  assert.equal(emptySummary.items.length, 4);
  assert.ok(emptySummary.items.every((i) => i.state === 'pending'));

  const singleMainOnly = evaluateEdition17DualVolumePreflightRows([
    { name: '城市社区助餐满意度调查报告.docx', format: 'docx', bytes: 245_000, checked: true, errorCount: 0 },
  ]);
  assert.equal(singleMainOnly.hasMainVolume, true);
  assert.equal(singleMainOnly.hasAppendixVolume, false);
  assert.equal(singleMainOnly.dualVolumeSeparated, false);
  assert.equal(singleMainOnly.items.find((i) => i.id === 'main_page_cap').state, 'ready');
  assert.equal(singleMainOnly.items.find((i) => i.id === 'appendix_separate_volume').state, 'pending');
  assert.equal(singleMainOnly.items.find((i) => i.id === 'appendix_separate_volume').badgeLabel, '待拆出附录卷');

  const fullReady = evaluateEdition17DualVolumePreflightRows([
    { name: '01_参赛调查报告正本卷.docx', format: 'docx', bytes: 512_000, checked: true, errorCount: 0 },
    { name: '02_独立附录与可复现材料卷.docx', format: 'docx', bytes: 188_000, checked: true, errorCount: 0 },
    { name: '03_总决赛10页路演答辩稿.pptx', format: 'pptx', bytes: 420_000, checked: true, errorCount: 0 },
  ]);
  assert.equal(fullReady.hasMainVolume, true);
  assert.equal(fullReady.hasAppendixVolume, true);
  assert.equal(fullReady.hasRoadshowDeck, true);
  assert.equal(fullReady.dualVolumeSeparated, true);
  assert.ok(fullReady.items.every((i) => i.state === 'ready'), '三件套全部盲审初检零报错时四项状态均应为 ready');
});

test('CI-FE-24 [30/188] SubmissionPreflight 双卷盲审风险联动：正本卷、附录卷或路演稿身份残留精准标红告警门禁', () => {
  const { exports: preflightExports } = loadWave37PreflightComponent();
  const { evaluateEdition17DualVolumePreflightRows } = preflightExports;

  const leakyBundle = evaluateEdition17DualVolumePreflightRows([
    { name: '01_参赛调查报告正本卷.docx', format: 'docx', bytes: 512_000, checked: true, errorCount: 2 },
    { name: '02_独立附录与可复现材料卷.docx', format: 'docx', bytes: 188_000, checked: true, errorCount: 1 },
    { name: '03_总决赛10页路演答辩稿.pptx', format: 'pptx', bytes: 420_000, checked: true, errorCount: 1 },
  ]);

  assert.equal(leakyBundle.items.find((i) => i.id === 'main_page_cap').state, 'attention');
  assert.equal(leakyBundle.items.find((i) => i.id === 'appendix_separate_volume').state, 'attention');
  assert.equal(leakyBundle.items.find((i) => i.id === 'roadshow_ten_slides').state, 'attention');
  const blindItem = leakyBundle.items.find((i) => i.id === 'blind_review_zero_leak');
  assert.equal(blindItem.state, 'attention');
  assert.match(blindItem.badgeLabel, /发现 4 处需处理/u);
  assert.match(blindItem.ruleSummary, /共定位到 4 处高风险身份或属性残留/u);
});

test('CI-FE-24 [31/188] SubmissionPreflight 正附文件名语义识别：支持中文与英文附录/编码簿/可复现材料卷后缀自动归类门禁', () => {
  const { exports: preflightExports } = loadWave37PreflightComponent();
  const { evaluateEdition17DualVolumePreflightRows } = preflightExports;

  for (const appendixName of [
    '02_独立附录与可复现材料卷.docx',
    '调查问卷变量编码簿与清洗台账.pdf',
    'report_appendix_supplement.docx',
    'survey_codebook_v1.pdf',
  ]) {
    const res = evaluateEdition17DualVolumePreflightRows([
      { name: '参赛调查报告正文终稿.pdf', format: 'pdf', bytes: 600_000, checked: true, errorCount: 0 },
      { name: appendixName, format: appendixName.endsWith('.pdf') ? 'pdf' : 'docx', bytes: 150_000, checked: true, errorCount: 0 },
    ]);
    assert.equal(res.dualVolumeSeparated, true, `${appendixName} 应被准确识别为独立附录卷`);
    assert.equal(res.items.find((i) => i.id === 'appendix_separate_volume').matchedFileName, appendixName);
  }
});

test('CI-FE-24 [32/188] SubmissionPreflight.tsx 组件渲染、skip-link 无障碍与零裸色值 AST 门禁', () => {
  const { exports: preflightExports, sourceText } = loadWave37PreflightComponent();
  const SubmissionPreflight = preflightExports.default;

  const standaloneTree = SubmissionPreflight({ standalone: true });
  const cardRegions = findVNodes(
    standaloneTree,
    (n) => n.props && n.props['aria-label'] === '第十七届正本65页与独立附录单独成册合规对照卡',
  );
  assert.equal(cardRegions.length, 1, 'SubmissionPreflight 必须渲染第十七届双卷成册合规对照卡');
  const cardText = collectVNodeText(cardRegions[0]);
  assert.match(cardText, /第十七届双卷成册对照/u);
  assert.match(cardText, /参赛报告正本卷（严格 <= 65 页）/u);
  assert.match(cardText, /独立附录与可复现材料卷（单独成册提交）/u);
  assert.match(cardText, /总决赛 10 页路演答辩演示稿/u);
  assert.match(cardText, /双盲评审全套文稿零身份泄露核验/u);

  const skipLinks = findVNodes(
    standaloneTree,
    (n) => n.tag === 'a' && n.props && n.props.href === '#preflight-main',
  );
  assert.equal(skipLinks.length, 1, 'standalone 模式必须保留 #preflight-main 跳转链接');

  assert.doesNotMatch(sourceText, RAW_HEX_COLOR_RE, 'SubmissionPreflight.tsx 严禁包含裸十六进制色值');
  assert.doesNotMatch(sourceText, FORBIDDEN_BRACKETS_RE, 'SubmissionPreflight.tsx 严禁包含禁用括号');
  assert.doesNotMatch(sourceText, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);
});

test('CI-FE-24 [33/188] SubmissionPreflight.tsx 首屏同步导入边界门禁：零触达 questionnaire / competition-submission-bundle / pako / sax', () => {
  const { sourceText } = loadWave37PreflightComponent();
  const sf = ts.createSourceFile(
    'SubmissionPreflight.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const staticSpecifiers = [];
  sf.forEachChild((node) => {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticSpecifiers.push(node.moduleSpecifier.text);
    }
  });
  for (const spec of staticSpecifiers) {
    assert.doesNotMatch(
      spec,
      /questionnaire|competition-submission-bundle|submission-preflight\.ts|pako|sax/u,
      `SubmissionPreflight.tsx 顶层静态导入严禁引入重模块: ${spec}`,
    );
  }
});

let cachedWave37OfficeLibrary = null;
function loadWave37OfficeFileLibrary() {
  if (cachedWave37OfficeLibrary) return cachedWave37OfficeLibrary;

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );

  const bundleCalls = [];
  let notifyBundleCall = null;

  const instrumentedBundleMod = {
    ...submissionBundleMod,
    async buildCompetitionSubmissionZip(contentArg, optionsArg) {
      const promise = submissionBundleMod.buildCompetitionSubmissionZip(contentArg, {
        ...optionsArg,
        renderSvg: optionsArg?.renderSvg ?? (async () => stubPng),
      });
      const record = { contentArg, optionsArg, promise };
      bundleCalls.push(record);
      if (notifyBundleCall) {
        const resolve = notifyBundleCall;
        notifyBundleCall = null;
        resolve(record);
      }
      return promise;
    },
  };

  function nextBundleCall() {
    return new Promise((resolve) => {
      notifyBundleCall = resolve;
    });
  }

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      return {
        tag,
        props: props ?? {},
        children: children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false && c !== true),
      };
    },
    useCallback(fn) {
      return fn;
    },
    useEffect() {},
    useId() {
      return 'r-office-wave37';
    },
    useRef(initial) {
      return { current: initial };
    },
    useState(initial) {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
  };

  const relUrl = '../components/editors/OfficeFileLibrary.tsx';
  const absUrl = new URL(relUrl, import.meta.url);
  const sourceText = fs.readFileSync(absUrl, 'utf8');
  const transpiled = ts.transpileModule(sourceText, {
    fileName: relUrl,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.React,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const runnableOutput = transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href));

  const moduleMap = {
    react: mockReact,
    '@/lib/agent/cloud-project-claim': cloudProjectClaimMod,
    '@/lib/blind-and-ai-compliance-ledger': complianceLedgerMod,
    '@/lib/citation-provenance-ledger': citationProvenanceMod,
    '@/lib/competition-submission-bundle': instrumentedBundleMod,
    '@/lib/cross-chapter-consistency-ledger': consistencyLedgerMod,
    '@/lib/defense-rehearsal-simulator': defenseRehearsalMod,
    '@/lib/editor-model': editorModelMod,
    '@/lib/editor-recovery': editorRecoveryMod,
    '@/lib/executive-policy-brief': executivePolicyBriefMod,
    '@/lib/fdr-and-triangulation-weaver': fdrTriangulationMod,
    '@/lib/office-model': officeModelMod,
    '@/lib/page-budget-and-density-planner': pageBudgetPlannerMod,
    '../motion/useWorkspaceMotion': {
      useKeyedListMotion() {
        return { current: null };
      },
    },
    './OfficeFileLibrary.module.css': cssProxy,
    './OnlyOfficeEditor': {
      default() {
        return null;
      },
    },
  };

  const cjsModule = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in OfficeFileLibrary TSX loader: ${specifier}`);
  };
  const evaluator = new Function('require', 'exports', 'module', 'React', runnableOutput);
  evaluator(localRequire, cjsModule.exports, cjsModule, mockReact);

  cachedWave37OfficeLibrary = {
    exports: cjsModule.exports,
    sourceText,
    bundleCalls,
    nextBundleCall,
  };
  return cachedWave37OfficeLibrary;
}

test('CI-FE-24 [34/188] OfficeFileLibrary 双卷四件套清单契约：与 SUBMISSION_FOUR_PIECE_ORDER 字节级一致门禁', () => {
  const { exports: officeExports } = loadWave37OfficeFileLibrary();
  const { EDITION17_SUBMISSION_BUNDLE_PIECES } = officeExports;

  assert.equal(EDITION17_SUBMISSION_BUNDLE_PIECES.length, 4);
  assert.deepEqual(
    EDITION17_SUBMISSION_BUNDLE_PIECES.map((p) => p.filename),
    [...submissionBundleMod.SUBMISSION_FOUR_PIECE_ORDER],
    'OfficeFileLibrary 展示的四件套文件名必须与 competition-submission-bundle.ts 严格同源一致',
  );

  for (const piece of EDITION17_SUBMISSION_BUNDLE_PIECES) {
    assert.ok(piece.badge.length >= 2);
    assert.ok(piece.summary.length >= 16);
    assert.doesNotMatch(piece.summary, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(piece.summary, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);
  }
});

test('CI-FE-24 [35/188] OfficeFileLibrary 无参默认挂载与绑定草稿双模式渲染实测：双卷四件套状态条与导出按钮门禁', async () => {
  const { exports: officeExports } = loadWave37OfficeFileLibrary();
  const OfficeFileLibrary = officeExports.default;
  const [{ pack }] = await loadBenchmarkPacks();

  // 1) 无参默认调用（对齐 EditingStudio.tsx <OfficeFileLibrary/> 调用契约）
  const standaloneTree = OfficeFileLibrary();
  const standaloneBundleSections = findVNodes(
    standaloneTree,
    (n) => n.props && n.props['aria-label'] === '第十七届国赛双卷四件套交付包',
  );
  assert.equal(standaloneBundleSections.length, 1, '无参挂载时必须渲染第十七届国赛双卷四件套交付包区域');
  const standaloneText = collectVNodeText(standaloneBundleSections[0]);
  assert.match(standaloneText, /01_参赛调查报告正本卷\.docx/u);
  assert.match(standaloneText, /02_独立附录与可复现材料卷\.docx/u);
  assert.match(standaloneText, /03_总决赛10页路演答辩稿\.pptx/u);
  assert.match(standaloneText, /04_评委追问防守手卡与合规自检清单\.md/u);
  assert.match(standaloneText, /按需动态加载双卷打包组件/u);

  // 2) 显式传入 content 与 questionnaire 调用
  const boundTree = OfficeFileLibrary({ content: pack.report, questionnaire: pack.questionnaire ?? null });
  const boundBundleSections = findVNodes(
    boundTree,
    (n) => n.props && n.props['aria-label'] === '第十七届国赛双卷四件套交付包',
  );
  const boundText = collectVNodeText(boundBundleSections[0]);
  assert.match(boundText, new RegExp(`已绑定当前报告草稿（共 ${pack.report.report.length} 节）`, 'u'));
});

test('CI-FE-24 [36/188] OfficeFileLibrary 按需一键打包实测：点击按钮动态调用 buildCompetitionSubmissionZip 产出真实 5 条目 ZIP 门禁', async () => {
  const { exports: officeExports, nextBundleCall } = loadWave37OfficeFileLibrary();
  const OfficeFileLibrary = officeExports.default;
  const [{ pack }] = await loadBenchmarkPacks();

  const tree = OfficeFileLibrary({ content: pack.report, questionnaire: pack.questionnaire ?? null });
  const buttons = findVNodes(tree, (n) => n.tag === 'button');
  const exportBtn = buttons.find((b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）');
  assert.ok(exportBtn, '必须存在“一键打包双卷四件套（.zip）”按钮');
  assert.equal(exportBtn.props.disabled, false, '初始状态下打包按钮应可点击');

  const pendingCall = nextBundleCall();
  exportBtn.props.onClick();
  const callRecord = await pendingCall;
  const zipResult = await callRecord.promise;

  assert.equal(callRecord.contentArg, pack.report, '打包调用必须传入当前绑定的报告草稿');
  assert.ok(zipResult.zipBytes.byteLength > 4096, '产出的四件套 ZIP 字节流应真实充实');
  assert.equal(zipResult.zipBytes[0], 0x50, 'ZIP 头部魔数第 1 字节必须为 P (0x50)');
  assert.equal(zipResult.zipBytes[1], 0x4b, 'ZIP 头部魔数第 2 字节必须为 K (0x4b)');
  assert.equal(zipResult.manifest.schema, 'CompetitionSubmissionManifest/v1');
  assert.equal(zipResult.manifest.compliant, true, '国奖样板全案双卷四件套清单必须 100% 合规通过');
  assert.ok(zipResult.manifest.pageLedger.mainEstimatedPages <= 65, '正本卷预估页数必须严控 <= 65 页');
  assert.equal(zipResult.manifest.pageLedger.appendixStandaloneVolume, true);
  assert.equal(zipResult.manifest.pageLedger.roadshowSlideCount, 10);
});

test('CI-FE-24 [37/188] 双卷四件套导出 -> SubmissionPreflight 双卷成册对照卡跨模块全绿衔接门禁', async () => {
  const { exports: preflightExports } = loadWave37PreflightComponent();
  const { evaluateEdition17DualVolumePreflightRows } = preflightExports;
  const [{ pack }] = await loadBenchmarkPacks();
  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );

  const zipResult = await submissionBundleMod.buildCompetitionSubmissionZip(pack.report, {
    questionnaire: pack.questionnaire ?? null,
    renderSvg: async () => stubPng,
  });

  const preflightInputs = zipResult.manifest.files
    .filter((f) => /\.(?:docx|pptx|pdf)$/iu.test(f.filename))
    .map((f) => ({
      name: f.filename,
      format: f.filename.endsWith('.pptx') ? 'pptx' : 'docx',
      bytes: f.bytes,
      checked: true,
      errorCount: zipResult.manifest.blindReview.remainingLeakCount,
    }));

  assert.equal(preflightInputs.length, 3, '四件套中应提取出正本 .docx、独立附录 .docx 与 10 页路演 .pptx 共 3 份 Office 文档进入体检');
  const auditSummary = evaluateEdition17DualVolumePreflightRows(preflightInputs);
  assert.equal(auditSummary.hasMainVolume, true);
  assert.equal(auditSummary.hasAppendixVolume, true);
  assert.equal(auditSummary.hasRoadshowDeck, true);
  assert.equal(auditSummary.dualVolumeSeparated, true);
  assert.ok(
    auditSummary.items.every((item) => item.state === 'ready'),
    `导出的双卷与路演套件进入 SubmissionPreflight 对照卡应全部亮绿 ready: ${JSON.stringify(auditSummary.items)}`,
  );
});

test('CI-FE-24 [38/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：competition-submission-bundle 仅允许 type 导入与动态 import()', () => {
  const { sourceText } = loadWave37OfficeFileLibrary();
  const sf = ts.createSourceFile(
    'OfficeFileLibrary.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );

  const staticValueImports = [];
  const dynamicImportSpecs = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImportSpecs.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const spec of staticValueImports) {
    assert.doesNotMatch(
      spec,
      /competition-submission-bundle|editor-model|editor-export|questionnaire|jszip|docx|pptxgenjs/u,
      `OfficeFileLibrary.tsx 顶层静态值导入严禁引入重型打包或模型模块: ${spec}`,
    );
  }
  assert.ok(
    dynamicImportSpecs.includes('@/lib/competition-submission-bundle'),
    'OfficeFileLibrary.tsx 必须使用按需动态 import("@/lib/competition-submission-bundle")',
  );
});

test('CI-FE-24 [39/188] OfficeFileLibrary.tsx 无障碍与样式纯度 AST 门禁：显式 button type="button"、表单控件全命名与零裸色值', () => {
  const { sourceText } = loadWave37OfficeFileLibrary();
  assert.doesNotMatch(sourceText, RAW_HEX_COLOR_RE, 'OfficeFileLibrary.tsx 严禁包含裸十六进制色值');
  assert.doesNotMatch(sourceText, FORBIDDEN_BRACKETS_RE, 'OfficeFileLibrary.tsx 严禁包含禁用括号');
  assert.doesNotMatch(sourceText, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);

  const sf = ts.createSourceFile(
    'OfficeFileLibrary.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let buttonCount = 0;
  const untypedButtons = [];
  const unlabeledInputs = [];

  function hasEnclosingLabel(node) {
    let cur = node.parent;
    while (cur) {
      if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
      cur = cur.parent;
    }
    return false;
  }

  function inspectNode(node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf);
      const attrs = new Map();
      for (const prop of node.attributes.properties) {
        if (ts.isJsxAttribute(prop)) {
          attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
        }
      }
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      if (tag === 'button') {
        buttonCount += 1;
        if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
          untypedButtons.push(`OfficeFileLibrary.tsx:${line}`);
        }
      }
      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (!hasEnclosingLabel(node) && !attrs.has('aria-label') && !attrs.has('aria-labelledby')) {
          unlabeledInputs.push(`OfficeFileLibrary.tsx:${line}`);
        }
      }
    }
    ts.forEachChild(node, inspectNode);
  }

  inspectNode(sf);
  assert.ok(buttonCount >= 8, `OfficeFileLibrary.tsx 应包含至少 8 个交互按钮，实得 ${buttonCount}`);
  assert.deepEqual(untypedButtons, [], 'OfficeFileLibrary.tsx 所有 <button> 必须显式声明 type="button"');
  assert.deepEqual(unlabeledInputs, [], 'OfficeFileLibrary.tsx 所有输入控件必须绑定 <label> 或 aria-label');
});

test('CI-FE-24 [40/188] Wave 37 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定总锁', () => {
  const wave37OwnedFiles = [
    '../components/editors/OfficeFileLibrary.tsx',
    '../components/preflight/SubmissionPreflight.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave37OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 38 (Pillar 2B): ReportStoryboard 10 页路演采分映射 + BenchmarkPanel 100 分制五维评审单门禁
// ============================================================================

let cachedWave38StoryboardCompiled = null;
function createWave38StoryboardHarness(initialProps) {
  if (!cachedWave38StoryboardCompiled) {
    const relUrl = '../components/editors/ReportStoryboard.tsx';
    const absUrl = new URL(relUrl, import.meta.url);
    const sourceText = fs.readFileSync(absUrl, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: relUrl,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    cachedWave38StoryboardCompiled = {
      sourceText,
      outputText: transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href)),
    };
  }

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stateSlots = [];
  let cursor = 0;

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      const normalizedChildren = children
        .flat(Infinity)
        .filter((c) => c !== null && c !== undefined && c !== false && c !== true);
      if (typeof tag === 'function') {
        return tag({ ...(props ?? {}), children: normalizedChildren });
      }
      return {
        tag,
        props: props ?? {},
        children: normalizedChildren,
      };
    },
    useState(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        stateSlots[slot] = typeof next === 'function' ? next(stateSlots[slot]) : next;
      };
      return [stateSlots[slot], setter];
    },
    useMemo(factory) {
      cursor++;
      return factory();
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = { current: initial };
      return stateSlots[slot];
    },
    useEffect() {
      cursor++;
    },
  };

  const moduleMap = {
    react: mockReact,
    '@/lib/editor-model': editorModelMod,
    '@/lib/inline-emphasis': inlineEmphasisMod,
    '@/lib/report-storyboard': reportStoryboardMod,
    '@/lib/slide-deck-forger': slideDeckForgerMod,
    './QualityStudio': {
      QualitySlidePreview(props) {
        return mockReact.createElement('div', { 'data-quality-slide': props.label }, props.label);
      },
    },
    './ReportStoryboard.module.css': cssProxy,
    '../motion/useWorkspaceMotion': {
      useContentReveal() {
        return { current: null };
      },
      useKeyedListMotion() {
        return { current: null };
      },
    },
  };

  const cjsModule = { exports: {} };
  let rehearsalImportCount = 0;
  let consistencyImportCount = 0;
  const localRequire = (specifier) => {
    if (specifier === '@/lib/defense-rehearsal-simulator') {
      rehearsalImportCount += 1;
      return defenseRehearsalMod;
    }
    if (specifier === '@/lib/cross-chapter-consistency-ledger') {
      consistencyImportCount += 1;
      return consistencyLedgerMod;
    }
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in Wave 38 Storyboard TSX loader: ${specifier}`);
  };
  const evaluator = new Function('require', 'exports', 'module', 'React', cachedWave38StoryboardCompiled.outputText);
  evaluator(localRequire, cjsModule.exports, cjsModule, mockReact);

  let currentProps = initialProps;
  function render(nextProps) {
    if (nextProps) currentProps = nextProps;
    cursor = 0;
    return cjsModule.exports.default(currentProps);
  }

  return {
    exports: cjsModule.exports,
    sourceText: cachedWave38StoryboardCompiled.sourceText,
    getRehearsalImportCount: () => rehearsalImportCount,
    getConsistencyImportCount: () => consistencyImportCount,
    render,
  };
}

test('CI-FE-24 [41/188] ReportStoryboard 国赛 100 分制五维权重守恒：15 + 20 + 30 + 20 + 15 = 100 分严格对齐门禁', () => {
  const { exports: sbExports } = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });
  const { ROADSHOW_JURY_DIMENSIONS } = sbExports;

  assert.equal(ROADSHOW_JURY_DIMENSIONS.length, 5);
  assert.deepEqual(
    ROADSHOW_JURY_DIMENSIONS.map((d) => d.weight),
    [15, 20, 30, 20, 15],
    '五大评审维度分值必须严格为 15 / 20 / 30 / 20 / 15',
  );
  const totalWeight = ROADSHOW_JURY_DIMENSIONS.reduce((sum, d) => sum + d.weight, 0);
  assert.equal(totalWeight, 100, '五大评审维度总分必须精确等于 100 分');
});

test('CI-FE-24 [42/188] ROADSHOW_SLIDE_RUBRIC_MAPPINGS 10 页采分守恒：逐页对齐 ROADSHOW_STAGE_BLUEPRINTS 且各维小计严格闭合', () => {
  const { exports: sbExports } = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });
  const { ROADSHOW_JURY_DIMENSIONS, ROADSHOW_SLIDE_RUBRIC_MAPPINGS } = sbExports;

  assert.equal(ROADSHOW_SLIDE_RUBRIC_MAPPINGS.length, 10);
  const totalSlideScore = ROADSHOW_SLIDE_RUBRIC_MAPPINGS.reduce((sum, m) => sum + m.slideWeight, 0);
  assert.equal(totalSlideScore, 100, '10 页路演单页采分权重之和必须精确等于 100 分');

  ROADSHOW_SLIDE_RUBRIC_MAPPINGS.forEach((mapping, idx) => {
    const bp = slideDeckForgerMod.ROADSHOW_STAGE_BLUEPRINTS[idx];
    assert.equal(mapping.slideNumber, idx + 1);
    assert.equal(mapping.stageId, bp.stageId, `第 ${idx + 1} 页 stageId 必须与 ROADSHOW_STAGE_BLUEPRINTS 同源一致`);
    assert.ok(mapping.scoringFocus.length >= 14);
    assert.doesNotMatch(mapping.scoringFocus, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(mapping.scoringFocus, BANNED_CLICHE_RE);
  });

  for (const dim of ROADSHOW_JURY_DIMENSIONS) {
    const subtotal = ROADSHOW_SLIDE_RUBRIC_MAPPINGS.filter((m) => m.dimensionId === dim.id).reduce(
      (sum, m) => sum + m.slideWeight,
      0,
    );
    assert.equal(subtotal, dim.weight, `维度 ${dim.label} 的分属幻灯片权重小计必须等于维度满分 ${dim.weight}`);
  }
});

test('CI-FE-24 [43/188] resolveSlideJuryRubricMapping 智能归类：支持标准 10 页精准对位与非标页数按标题关键词路由', () => {
  const { exports: sbExports } = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });
  const { resolveSlideJuryRubricMapping } = sbExports;

  // 标准 10 页按索引 1:1 映射
  for (let i = 0; i < 10; i += 1) {
    const mapped = resolveSlideJuryRubricMapping({ title: '任意标题', layout: 'two-column' }, i, 10);
    assert.equal(mapped.slideNumber, i + 1);
  }

  // 非 10 页自定义文稿按章节关键词智能识别采分维度
  const samplingSlide = resolveSlideJuryRubricMapping(
    { title: '多阶段分层抽样设计与四阶清洗留存漏斗', layout: 'two-column' },
    1,
    5,
  );
  assert.equal(samplingSlide.dimensionId, 'sampling_and_qc');
  assert.equal(samplingSlide.dimensionWeight, 20);

  const modelSlide = resolveSlideJuryRubricMapping(
    { title: '核心回归路径与 Bootstrap 中介机制检验', layout: 'two-column' },
    2,
    5,
  );
  assert.equal(modelSlide.dimensionId, 'modeling_and_depth');
  assert.equal(modelSlide.dimensionWeight, 30);

  const pilotSlide = resolveSlideJuryRubricMapping(
    { title: '平行对照试点方案与止损风险阈值', layout: 'two-column' },
    3,
    5,
  );
  assert.equal(pilotSlide.dimensionId, 'action_and_pilot');
  assert.equal(pilotSlide.dimensionWeight, 20);
});

test('CI-FE-24 [44/188] ReportStoryboard.tsx 交互实测：挂载 100 分权重总览条，点击生成 10 页路演预览逐页展示采分徽章', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave38StoryboardHarness({
    content: pack.report,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const initialTree = harness.render();
  const overviewRegions = findVNodes(
    initialTree,
    (n) => n.props && n.props['aria-label'] === '第十七届国赛100分制10页路演采分权重对照',
  );
  assert.equal(overviewRegions.length, 1, 'ReportStoryboard 顶部必须常驻展示 100 分制五维路演采分权重对照条');
  assert.match(collectVNodeText(overviewRegions[0]), /总分 100 分 = 15 \+ 20 \+ 30 \+ 20 \+ 15/u);

  const buttons = findVNodes(initialTree, (n) => n.tag === 'button');
  const roadshowBtn = buttons.find((b) => collectVNodeText(b).trim() === '生成 10 页标准路演草案预览');
  assert.ok(roadshowBtn, '必须包含“生成 10 页标准路演草案预览”按钮');
  roadshowBtn.props.onClick();

  const previewTree = harness.render();
  const rubricBadges = findVNodes(previewTree, (n) => n.props && typeof n.props['data-slide-rubric'] === 'string');
  assert.equal(rubricBadges.length, 10, '10 页路演草案预览中每一页都必须挂载 data-slide-rubric 采分维度徽章');
  assert.match(collectVNodeText(rubricBadges[0]), /第 01 页 · 选题价值与问题界定.*维度满分 15 分 · 本页采分权重 7 分/u);
  assert.match(collectVNodeText(rubricBadges[4]), /第 05 页 · 统计建模与实证深度.*维度满分 30 分 · 本页采分权重 12 分/u);
  assert.match(collectVNodeText(rubricBadges[9]), /第 10 页 · 学术排版与双卷合规.*维度满分 15 分 · 本页采分权重 15 分/u);
});

test('CI-FE-24 [45/188] ReportStoryboard.tsx 无障碍、零裸色值与既有 VM 模块边界兼容 AST 门禁', () => {
  const { sourceText } = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  assert.doesNotMatch(sourceText, RAW_HEX_COLOR_RE, 'ReportStoryboard.tsx 严禁包含裸十六进制色值');
  assert.doesNotMatch(sourceText, FORBIDDEN_BRACKETS_RE, 'ReportStoryboard.tsx 严禁包含禁用括号');
  assert.doesNotMatch(sourceText, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);

  const sf = ts.createSourceFile(
    'ReportStoryboard.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const untypedButtons = [];
  function walk(node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'button') {
      const hasTypeBtn = node.attributes.properties.some(
        (p) =>
          ts.isJsxAttribute(p) &&
          p.name.getText(sf) === 'type' &&
          p.initializer &&
          (p.initializer.getText(sf) === '"button"' || p.initializer.getText(sf) === "'button'"),
      );
      if (!hasTypeBtn) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        untypedButtons.push(`ReportStoryboard.tsx:${line}`);
      }
    }
    ts.forEachChild(node, walk);
  }
  walk(sf);
  assert.deepEqual(untypedButtons, [], 'ReportStoryboard.tsx 所有按钮必须显式声明 type="button"');
});

test('CI-FE-24 [46/188] 四大国奖样板全案 10 页路演与国赛五维采分映射全覆盖核验', async () => {
  const packs = await loadBenchmarkPacks();
  const { exports: sbExports } = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });
  const { resolveSlideJuryRubricMapping } = sbExports;

  for (const { domain, pack } of packs) {
    const slides = pack.report.slides;
    assert.equal(slides.length, 10, `${domain}: 样板路演须为 10 页`);
    const coveredDimensions = new Set();
    let scoreSum = 0;
    slides.forEach((slide, idx) => {
      const m = resolveSlideJuryRubricMapping(slide, idx, slides.length);
      coveredDimensions.add(m.dimensionId);
      scoreSum += m.slideWeight;
    });
    assert.equal(coveredDimensions.size, 5, `${domain}: 10 页路演必须完整覆盖国赛全部 5 大评审维度`);
    assert.equal(scoreSum, 100, `${domain}: 10 页路演累计采分权重必须精确等于 100 分`);
  }
});

let cachedWave38BenchmarkCompiled = null;
function createWave38BenchmarkPanelHarness(initialProps) {
  if (!cachedWave38BenchmarkCompiled) {
    const relUrl = '../components/editors/BenchmarkPanel.tsx';
    const absUrl = new URL(relUrl, import.meta.url);
    const sourceText = fs.readFileSync(absUrl, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: relUrl,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    cachedWave38BenchmarkCompiled = {
      sourceText,
      outputText: transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href)),
    };
  }

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stateSlots = [];
  let cursor = 0;
  let scorerImportCount = 0;

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      const normalizedChildren = children
        .flat(Infinity)
        .filter((c) => c !== null && c !== undefined && c !== false && c !== true);
      if (typeof tag === 'function') {
        return tag({ ...(props ?? {}), children: normalizedChildren });
      }
      return {
        tag,
        props: props ?? {},
        children: normalizedChildren,
      };
    },
    useId() {
      cursor++;
      return 'r-bench-wave38';
    },
    useDeferredValue(val) {
      cursor++;
      return val;
    },
    useState(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        stateSlots[slot] = typeof next === 'function' ? next(stateSlots[slot]) : next;
      };
      return [stateSlots[slot], setter];
    },
    useMemo(factory) {
      cursor++;
      return factory();
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = { current: initial };
      return stateSlots[slot];
    },
    useEffect() {
      cursor++;
    },
  };

  const moduleMap = {
    react: mockReact,
    '@/lib/report-benchmark': reportBenchmarkMod,
    '@/lib/report-blueprint': reportBlueprintMod,
    '@/lib/typography': typographyMod,
    './BenchmarkPanel.module.css': cssProxy,
  };

  const cjsModule = { exports: {} };
  let pageBudgetImportCount = 0;
  const localRequire = (specifier) => {
    if (specifier === '@/lib/national-jury-rubric-scorer') {
      scorerImportCount += 1;
      return juryRubricScorerMod;
    }
    if (specifier === '@/lib/page-budget-and-density-planner') {
      pageBudgetImportCount += 1;
      return pageBudgetPlannerMod;
    }
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in Wave 38 BenchmarkPanel TSX loader: ${specifier}`);
  };
  const evaluator = new Function('require', 'exports', 'module', 'React', cachedWave38BenchmarkCompiled.outputText);
  evaluator(localRequire, cjsModule.exports, cjsModule, mockReact);

  let currentProps = initialProps;
  function render(nextProps) {
    if (nextProps) currentProps = nextProps;
    cursor = 0;
    return cjsModule.exports.default(currentProps);
  }

  return {
    exports: cjsModule.exports,
    sourceText: cachedWave38BenchmarkCompiled.sourceText,
    getScorerImportCount: () => scorerImportCount,
    getPageBudgetImportCount: () => pageBudgetImportCount,
    render,
  };
}

test('CI-FE-24 [47/188] BenchmarkPanel & ReportStoryboard 五维分值与 national-jury-rubric-scorer.ts 1:1 跨模块同构门禁', () => {
  const benchHarness = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });
  const sbHarness = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const { EDITION17_FIVE_RUBRIC_WEIGHTS } = benchHarness.exports;
  const { ROADSHOW_JURY_DIMENSIONS, ROADSHOW_SLIDE_RUBRIC_MAPPINGS } = sbHarness.exports;

  assert.deepEqual(
    EDITION17_FIVE_RUBRIC_WEIGHTS.map((d) => ({ id: d.id, maxPoints: d.maxPoints })),
    juryRubricScorerMod.JURY_RUBRIC_DIMENSIONS.map((d) => ({ id: d.id, maxPoints: d.maxPoints })),
    'BenchmarkPanel 静态五维权重必须与 JURY_RUBRIC_DIMENSIONS 严格同构 (15/20/30/20/15)',
  );

  assert.deepEqual(
    ROADSHOW_JURY_DIMENSIONS.map((d) => ({ id: d.id, weight: d.weight })),
    juryRubricScorerMod.JURY_RUBRIC_DIMENSIONS.map((d) => ({ id: d.id, weight: d.maxPoints })),
    'ReportStoryboard 五维权重必须与 JURY_RUBRIC_DIMENSIONS 严格同构',
  );

  assert.deepEqual(
    ROADSHOW_SLIDE_RUBRIC_MAPPINGS.map((m) => ({
      slideIndex: m.slideNumber,
      stageId: m.stageId,
      dimensionId: m.dimensionId,
      slideRubricPoints: m.slideWeight,
    })),
    juryRubricScorerMod.ROADSHOW_SLIDE_RUBRIC_MAP.map((m) => ({
      slideIndex: m.slideIndex,
      stageId: m.stageId,
      dimensionId: m.dimensionId,
      slideRubricPoints: m.slideRubricPoints,
    })),
    'ReportStoryboard 10 页单页采分值 [7,8,11,9,12,10,8,11,9,15] 必须与 ROADSHOW_SLIDE_RUBRIC_MAP 逐页一致',
  );
});

test('CI-FE-24 [48/188] BenchmarkPanel 首屏惰性边界：初始渲染零加载 national-jury-rubric-scorer 且展示 5 维静态权重概览', () => {
  const harness = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const tree = harness.render();
  assert.equal(harness.getScorerImportCount(), 0, '未点击仿真评审按钮前严禁加载 national-jury-rubric-scorer.ts');

  const rubricRegions = findVNodes(
    tree,
    (n) => n.props && n.props['aria-label'] === '第十七届国赛100分制五维评审仿真与提分处方',
  );
  assert.equal(rubricRegions.length, 1, '必须渲染第十七届国赛100分制五维评审仿真区域');

  const staticGrids = findVNodes(tree, (n) => n.props && n.props['aria-label'] === '五维评审权重概览');
  assert.equal(staticGrids.length, 1, '未激活前应展示五维评审权重概览');
  const gridText = collectVNodeText(staticGrids[0]);
  assert.match(gridText, /15 分.*20 分.*30 分.*20 分.*15 分/u);

  const launchBtn = findVNodes(tree, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '运行 100 分制仿真评审',
  );
  assert.ok(launchBtn, '必须提供“运行 100 分制仿真评审”按需启动按钮');
});

test('CI-FE-24 [49/188] BenchmarkPanel 按需加载实算国奖样板全案：四大样板全部斩获 >= 92 分“国一冲冠基准”门禁', async () => {
  const packs = await loadBenchmarkPacks();
  const harness = createWave38BenchmarkPanelHarness({
    content: packs[0].pack.report,
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const treeBefore = harness.render();
  const launchBtn = findVNodes(treeBefore, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '运行 100 分制仿真评审',
  );
  launchBtn.props.onClick();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(harness.getScorerImportCount(), 1, '点击后应精确动态加载一次 national-jury-rubric-scorer.ts');

  for (const { domain, pack } of packs) {
    const scoredTree = harness.render({
      content: pack.report,
      onInsert: () => {},
      onApplyBlueprint: () => {},
      onOpenFindings: () => {},
    });
    const scoreBars = findVNodes(scoredTree, (n) => n.props && n.props['aria-label'] === '五维仿真评审得分条');
    assert.equal(scoreBars.length, 1, `${domain}: 激活后必须渲染五维仿真评审得分条`);

    const rubricRegion = findVNodes(
      scoredTree,
      (n) => n.props && n.props['aria-label'] === '第十七届国赛100分制五维评审仿真与提分处方',
    )[0];
    const regionText = collectVNodeText(rubricRegion);
    assert.match(regionText, /国一冲冠基准/u, `${domain}: 样板全案必须达到“国一冲冠基准”档位`);

    const directScore = juryRubricScorerMod.scoreNationalJuryRubric(pack.report, pack.questionnaire ?? null);
    assert.ok(directScore.totalScore >= 92, `${domain}: 样板全案总分须 >= 92 分，实得 ${directScore.totalScore}`);
    assert.equal(directScore.vetoTriggered, false, `${domain}: 样板全案严禁触发一票否决硬伤`);
  }
});

test('CI-FE-24 [50/188] BenchmarkPanel 薄弱草稿 Top-5 提分处方排序与一键插章/模块导航回调实测门禁', async () => {
  const insertedNodes = [];
  const navigatedModules = [];
  const weakDraft = createEditorContent();

  const harness = createWave38BenchmarkPanelHarness({
    content: weakDraft,
    disabled: false,
    onInsert: (nodeId) => insertedNodes.push(nodeId),
    onApplyBlueprint: () => {},
    onNavigate: (mod) => navigatedModules.push(mod),
    onOpenFindings: () => {},
  });

  const tree0 = harness.render();
  findVNodes(tree0, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '运行 100 分制仿真评审')
    .props.onClick();
  await new Promise((resolve) => setImmediate(resolve));

  const tree1 = harness.render();
  const prescriptionLists = findVNodes(
    tree1,
    (n) => n.props && n.props['aria-label'] === '第十七届冲一等Top-5提分处方',
  );
  assert.equal(prescriptionLists.length, 1, '薄弱草稿必须渲染 Top-5 提分处方列表');
  const items = prescriptionLists[0].children.filter((c) => c && c.tag === 'li');
  assert.equal(items.length, 5, '空白/薄弱草稿应按提分杠杆率降序输出满额 5 条处方');
  assert.match(collectVNodeText(items[0]), /处方 01/u);
  assert.match(collectVNodeText(items[4]), /处方 05/u);

  const actionButtons = findVNodes(prescriptionLists[0], (n) => n.tag === 'button');
  assert.ok(actionButtons.length >= 1, 'Top-5 处方应提供快捷补齐章节或跳转模块按钮');
  for (const btn of actionButtons) {
    btn.props.onClick();
  }
  assert.ok(
    insertedNodes.length + navigatedModules.length >= 1,
    '点击处方快捷动作按钮应真实触发 onInsert 或 onNavigate',
  );
});

test('CI-FE-24 [51/188] BenchmarkPanel 一票否决硬伤（盲审身份泄露）实时标红降档与清零处方置顶门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const leakyDraft = structuredClone(pack.report);
  leakyDraft.report[1].body = `${leakyDraft.report[1].body}\n参赛院校：北京大学统计与数学学院；指导教师：李某某教授；联系邮箱：team01@pku.edu.cn。`;

  const harness = createWave38BenchmarkPanelHarness({
    content: leakyDraft,
    disabled: false,
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const tree0 = harness.render();
  findVNodes(tree0, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '运行 100 分制仿真评审')
    .props.onClick();
  await new Promise((resolve) => setImmediate(resolve));

  const tree1 = harness.render();
  const rubricRegion = findVNodes(
    tree1,
    (n) => n.props && n.props['aria-label'] === '第十七届国赛100分制五维评审仿真与提分处方',
  )[0];
  const alerts = findVNodes(rubricRegion, (n) => n.props && n.props.role === 'alert');
  assert.equal(alerts.length, 1, '盲审身份泄露必须触发 role="alert" 一票否决硬伤警示');
  assert.match(collectVNodeText(alerts[0]), /一票否决硬伤/u);

  const regionText = collectVNodeText(rubricRegion);
  assert.match(regionText, /待整改补强/u, '触发一票否决硬伤后档位必须降为“待整改补强”');
  assert.match(regionText, /处方 01.*优先清零硬伤/u, '清零一票否决硬伤处方必须置顶为处方 01');
});

test('CI-FE-24 [52/188] BenchmarkPanel.tsx 首屏零包冲击 AST 门禁：national-jury-rubric-scorer 仅限 type 导入与动态 import()', () => {
  const { sourceText } = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const sf = ts.createSourceFile(
    'BenchmarkPanel.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  assert.equal(
    staticValueImports.some((s) => s.includes('national-jury-rubric-scorer')),
    false,
    'BenchmarkPanel.tsx 严禁顶层静态值导入 national-jury-rubric-scorer.ts',
  );
  assert.ok(
    dynamicImports.includes('@/lib/national-jury-rubric-scorer'),
    'BenchmarkPanel.tsx 必须使用按需动态 import("@/lib/national-jury-rubric-scorer")',
  );
});

test('CI-FE-24 [53/188] BenchmarkPanel.tsx 既有证据完整度筛选/重建骨架交互零回归与无障碍 AST 门禁', () => {
  let appliedNodes = null;
  const harness = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    disabled: false,
    onInsert: () => {},
    onApplyBlueprint: (nodes) => {
      appliedNodes = nodes;
    },
    onOpenFindings: () => {},
  });

  const tree0 = harness.render();
  const dimGroup = findVNodes(tree0, (n) => n.props && n.props['aria-label'] === '按维度查看待补项')[0];
  assert.ok(dimGroup, '必须完整保留原有“按维度查看待补项”交互组');
  const rebuildBtn = findVNodes(tree0, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '按研究类型重建骨架',
  );
  assert.ok(rebuildBtn, '必须完整保留原有“按研究类型重建骨架”按钮');
  rebuildBtn.props.onClick();

  const tree1 = harness.render();
  const confirmRegion = findVNodes(tree1, (n) => n.props && n.props['aria-label'] === '重建骨架确认')[0];
  assert.ok(confirmRegion, '点击重建骨架后应展开重建骨架确认区');
  const confirmBtn = findVNodes(confirmRegion, (n) => n.tag === 'button').find((b) =>
    collectVNodeText(b).includes('替换为'),
  );
  confirmBtn.props.onClick();
  assert.ok(Array.isArray(appliedNodes) && appliedNodes.length > 0, '确认重建骨架应向父组件回传蓝图节点数组');

  const { sourceText } = harness;
  assert.doesNotMatch(sourceText, RAW_HEX_COLOR_RE, 'BenchmarkPanel.tsx 严禁包含裸十六进制色值');
  assert.doesNotMatch(sourceText, FORBIDDEN_BRACKETS_RE, 'BenchmarkPanel.tsx 严禁包含禁用括号');
  assert.doesNotMatch(sourceText, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u);

  const sf = ts.createSourceFile(
    'BenchmarkPanel.tsx',
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const untypedButtons = [];
  function inspectButtons(node) {
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'button') {
      const ok = node.attributes.properties.some(
        (p) =>
          ts.isJsxAttribute(p) &&
          p.name.getText(sf) === 'type' &&
          p.initializer &&
          (p.initializer.getText(sf) === '"button"' || p.initializer.getText(sf) === "'button'"),
      );
      if (!ok) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        untypedButtons.push(`BenchmarkPanel.tsx:${line}`);
      }
    }
    ts.forEachChild(node, inspectButtons);
  }
  inspectButtons(sf);
  assert.deepEqual(untypedButtons, [], 'BenchmarkPanel.tsx 所有 <button> 必须显式声明 type="button"');
});

test('CI-FE-24 [54/188] Wave 38 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定总锁', () => {
  const wave38OwnedFiles = [
    '../components/editors/BenchmarkPanel.tsx',
    '../components/editors/ReportStoryboard.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave38OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 39 (Pillar 2B): OfficeFileLibrary & EvidenceAppendicesPanel 一页纸实证政策内参专报双端挂载门禁
// ============================================================================

let cachedWave39EvidencePanelCompiled = null;
function createWave39EvidenceAppendicesHarness(initialProps) {
  if (!cachedWave39EvidencePanelCompiled) {
    const helperRel = '../components/editors/AppendixHelper.tsx';
    const helperAbs = new URL(helperRel, import.meta.url);
    const helperSrc = fs.readFileSync(helperAbs, 'utf8');
    const helperTranspiled = ts.transpileModule(helperSrc, {
      fileName: helperRel,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    const panelRel = '../components/editors/EvidenceAppendicesPanel.tsx';
    const panelAbs = new URL(panelRel, import.meta.url);
    const panelSrc = fs.readFileSync(panelAbs, 'utf8');
    const panelTranspiled = ts.transpileModule(panelSrc, {
      fileName: panelRel,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });

    cachedWave39EvidencePanelCompiled = {
      helperOutput: helperTranspiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(helperAbs.href)),
      panelSource: panelSrc,
      panelOutput: panelTranspiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(panelAbs.href)),
    };
  }

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stateSlots = [];
  const effectCleanups = [];
  let cursor = 0;
  let mounted = false;
  let briefImportCount = 0;
  let pendingLayoutEffects = [];
  let pendingEffects = [];

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      const normalizedChildren = children
        .flat(Infinity)
        .filter((c) => c !== null && c !== undefined && c !== false && c !== true);
      if (typeof tag === 'function') {
        return tag({ ...(props ?? {}), children: normalizedChildren });
      }
      return {
        tag,
        props: props ?? {},
        children: normalizedChildren,
      };
    },
    useState(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        stateSlots[slot] = typeof next === 'function' ? next(stateSlots[slot]) : next;
      };
      return [stateSlots[slot], setter];
    },
    useMemo(factory) {
      cursor++;
      return factory();
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = { current: initial };
      return stateSlots[slot];
    },
    useEffect(fn) {
      const slot = cursor++;
      if (!mounted) {
        pendingEffects.push({ slot, fn });
      }
    },
    useLayoutEffect(fn) {
      cursor++;
      pendingLayoutEffects.push(fn);
    },
  };

  const helperModule = { exports: {} };
  const baseMap = {
    react: mockReact,
    '@/lib/evidence-appendices': evidenceAppendicesMod,
    '@/lib/paper-layout': paperLayoutMod,
    '@/lib/questionnaire': questionnaireMod,
    '@/lib/report-appendices': reportAppendicesMod,
    '@/lib/report-format': reportFormatMod,
    '@/lib/typography': typographyMod,
    '../motion/useWorkspaceMotion': {
      useContentReveal() {
        return { current: null };
      },
    },
    './AppendixHelper.module.css': cssProxy,
    './EvidenceAppendicesPanel.module.css': cssProxy,
  };

  new Function('require', 'exports', 'module', 'React', cachedWave39EvidencePanelCompiled.helperOutput)(
    (s) => baseMap[s],
    helperModule.exports,
    helperModule,
    mockReact,
  );

  const panelModule = { exports: {} };
  let complianceImportCount = 0;
  let triangulationImportCount = 0;
  let citationImportCount = 0;
  const localRequire = (specifier) => {
    if (specifier === '@/lib/executive-policy-brief') {
      briefImportCount += 1;
      return executivePolicyBriefMod;
    }
    if (specifier === '@/lib/blind-and-ai-compliance-ledger') {
      complianceImportCount += 1;
      return complianceLedgerMod;
    }
    if (specifier === '@/lib/fdr-and-triangulation-weaver') {
      triangulationImportCount += 1;
      return fdrTriangulationMod;
    }
    if (specifier === '@/lib/citation-provenance-ledger') {
      citationImportCount += 1;
      return citationProvenanceMod;
    }
    if (specifier === './AppendixHelper') return helperModule.exports;
    if (specifier in baseMap) return baseMap[specifier];
    throw new Error(`Unexpected specifier in Wave 39 EvidenceAppendicesPanel loader: ${specifier}`);
  };
  new Function('require', 'exports', 'module', 'React', cachedWave39EvidencePanelCompiled.panelOutput)(
    localRequire,
    panelModule.exports,
    panelModule,
    mockReact,
  );

  let currentProps = initialProps;
  function render(nextProps) {
    if (nextProps) currentProps = nextProps;
    cursor = 0;
    pendingLayoutEffects = [];
    pendingEffects = [];
    const tree = panelModule.exports.default(currentProps);
    for (const fn of pendingLayoutEffects) {
      fn();
    }
    if (!mounted) {
      mounted = true;
      for (const { fn } of pendingEffects) {
        const cleanup = fn();
        if (typeof cleanup === 'function') effectCleanups.push(cleanup);
      }
    }
    return tree;
  }

  function unmount() {
    while (effectCleanups.length) {
      const cleanup = effectCleanups.pop();
      cleanup();
    }
  }

  return {
    exports: panelModule.exports,
    helperExports: helperModule.exports,
    sourceText: cachedWave39EvidencePanelCompiled.panelSource,
    getBriefImportCount: () => briefImportCount,
    getComplianceImportCount: () => complianceImportCount,
    getTriangulationImportCount: () => triangulationImportCount,
    getCitationImportCount: () => citationImportCount,
    render,
    unmount,
  };
}

let cachedWave39OfficeCompiled = null;
function createWave39OfficeFileLibraryHarness(initialProps = {}) {
  if (!cachedWave39OfficeCompiled) {
    const relUrl = '../components/editors/OfficeFileLibrary.tsx';
    const absUrl = new URL(relUrl, import.meta.url);
    const sourceText = fs.readFileSync(absUrl, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: relUrl,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    cachedWave39OfficeCompiled = {
      sourceText,
      outputText: transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href)),
    };
  }

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stateSlots = [];
  const effectCleanups = [];
  let cursor = 0;
  let mounted = false;
  let briefImportCount = 0;
  let bundleImportCount = 0;
  let pendingEffects = [];

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      const normalizedChildren = children
        .flat(Infinity)
        .filter((c) => c !== null && c !== undefined && c !== false && c !== true);
      if (typeof tag === 'function') {
        return tag({ ...(props ?? {}), children: normalizedChildren });
      }
      return {
        tag,
        props: props ?? {},
        children: normalizedChildren,
      };
    },
    useId() {
      cursor++;
      return 'r-office-wave39';
    },
    useCallback(fn) {
      cursor++;
      return fn;
    },
    useState(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        stateSlots[slot] = typeof next === 'function' ? next(stateSlots[slot]) : next;
      };
      return [stateSlots[slot], setter];
    },
    useRef(initial) {
      const slot = cursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = { current: initial };
      return stateSlots[slot];
    },
    useEffect(fn) {
      cursor++;
      if (!mounted) {
        pendingEffects.push(fn);
      }
    },
  };

  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const bundleRecords = [];
  let notifyNextBundle = null;
  const instrumentedBundleMod = {
    ...submissionBundleMod,
    async buildCompetitionSubmissionZip(contentArg, optionsArg) {
      const promise = submissionBundleMod.buildCompetitionSubmissionZip(contentArg, {
        ...optionsArg,
        renderSvg: optionsArg?.renderSvg ?? (async () => stubPng),
      });
      const recPromise = promise.then((result) => {
        const rec = { contentArg, optionsArg, result };
        bundleRecords.push(rec);
        return rec;
      });
      if (notifyNextBundle) {
        const resolve = notifyNextBundle;
        notifyNextBundle = null;
        resolve(recPromise);
      }
      return promise;
    },
  };
  function waitForBundleCall() {
    return new Promise((resolve) => {
      notifyNextBundle = resolve;
    });
  }

  const moduleMap = {
    react: mockReact,
    '@/lib/editor-model': editorModelMod,
    '@/lib/editor-recovery': editorRecoveryMod,
    '@/lib/office-model': officeModelMod,
    '../motion/useWorkspaceMotion': {
      useKeyedListMotion() {
        return { current: null };
      },
    },
    './OfficeFileLibrary.module.css': cssProxy,
    './OnlyOfficeEditor': {
      default() {
        return null;
      },
    },
  };

  const cjsModule = { exports: {} };
  let rehearsalImportCount = 0;
  let complianceImportCount = 0;
  let triangulationImportCount = 0;
  let consistencyImportCount = 0;
  let pageBudgetImportCount = 0;
  let citationImportCount = 0;
  let cloudClaimImportCount = 0;
  const localRequire = (specifier) => {
    if (specifier === '@/lib/executive-policy-brief') {
      briefImportCount += 1;
      return executivePolicyBriefMod;
    }
    if (specifier === '@/lib/defense-rehearsal-simulator') {
      rehearsalImportCount += 1;
      return defenseRehearsalMod;
    }
    if (specifier === '@/lib/blind-and-ai-compliance-ledger') {
      complianceImportCount += 1;
      return complianceLedgerMod;
    }
    if (specifier === '@/lib/fdr-and-triangulation-weaver') {
      triangulationImportCount += 1;
      return fdrTriangulationMod;
    }
    if (specifier === '@/lib/cross-chapter-consistency-ledger') {
      consistencyImportCount += 1;
      return consistencyLedgerMod;
    }
    if (specifier === '@/lib/page-budget-and-density-planner') {
      pageBudgetImportCount += 1;
      return pageBudgetPlannerMod;
    }
    if (specifier === '@/lib/citation-provenance-ledger') {
      citationImportCount += 1;
      return citationProvenanceMod;
    }
    if (specifier === '@/lib/agent/cloud-project-claim') {
      cloudClaimImportCount += 1;
      return cloudProjectClaimMod;
    }
    if (specifier === '@/lib/competition-submission-bundle') {
      bundleImportCount += 1;
      return instrumentedBundleMod;
    }
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in Wave 39 OfficeFileLibrary loader: ${specifier}`);
  };
  new Function('require', 'exports', 'module', 'React', cachedWave39OfficeCompiled.outputText)(
    localRequire,
    cjsModule.exports,
    cjsModule,
    mockReact,
  );

  let currentProps = initialProps;
  function render(nextProps) {
    if (nextProps !== undefined) currentProps = nextProps;
    cursor = 0;
    pendingEffects = [];
    const tree = cjsModule.exports.default(currentProps);
    if (!mounted) {
      mounted = true;
      // Run the primary lifecycle mount effect (sets alive.current = true) without requiring browser window events.
      if (pendingEffects.length > 0) {
        const cleanup = pendingEffects[0]();
        if (typeof cleanup === 'function') effectCleanups.push(cleanup);
      }
    }
    return tree;
  }

  function unmount() {
    while (effectCleanups.length) {
      const cleanup = effectCleanups.pop();
      cleanup();
    }
  }

  return {
    exports: cjsModule.exports,
    sourceText: cachedWave39OfficeCompiled.sourceText,
    getBriefImportCount: () => briefImportCount,
    getRehearsalImportCount: () => rehearsalImportCount,
    getComplianceImportCount: () => complianceImportCount,
    getTriangulationImportCount: () => triangulationImportCount,
    getConsistencyImportCount: () => consistencyImportCount,
    getPageBudgetImportCount: () => pageBudgetImportCount,
    getCitationImportCount: () => citationImportCount,
    getCloudClaimImportCount: () => cloudClaimImportCount,
    getBundleImportCount: () => bundleImportCount,
    bundleRecords,
    waitForBundleCall,
    render,
    unmount,
  };
}

async function withMockedOfficeApi(extraHandlers, fn) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : String(input?.url ?? '');
    const method = (init?.method ?? 'GET').toUpperCase();
    if (extraHandlers) {
      const custom = await extraHandlers(url, method, init);
      if (custom) return custom;
    }
    if (url === '/api/drafts/session' && method === 'POST') {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url === '/api/drafts/files' && method === 'GET') {
      return new Response(
        JSON.stringify({
          files: [],
          scope: 'scope-wave39-test',
          storage: 'local-r2',
          available: true,
          limits: { bytes: 20 * 1024 * 1024, files: 20, versions: 20 },
        }),
        { status: 200 },
      );
    }
    if (url === '/api/drafts/native/status') {
      return new Response(JSON.stringify({ configured: false }), { status: 200 });
    }
    if (url === '/api/drafts/native/recoveries') {
      return new Response(JSON.stringify({ items: [] }), { status: 200 });
    }
    return new Response(JSON.stringify({ drafts: [], scope: 'scope-wave39-test' }), { status: 200 });
  };
  try {
    return await fn();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

// Register before clicking: the component waits for WebCrypto before it calls onApply.
function observeAppendixWrites(apply) {
  let nextWrite;
  return {
    waitForNextWrite() {
      nextWrite = Promise.withResolvers();
      return nextWrite.promise;
    },
    onApply(sections, base) {
      try {
        const accepted = apply(sections, base);
        nextWrite.resolve(sections);
        return accepted;
      } catch (error) {
        nextWrite.reject(error);
        return false;
      }
    },
  };
}

async function flushAsyncTasks(ticks = 6) {
  for (let i = 0; i < ticks; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test('CI-FE-24 [55/188] 四大国奖样板全案实跑 buildExecutivePolicyBrief：6 大标准模块、3 条定量发现、30 天平行对照试点与单页预算全绿门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const brief = executivePolicyBriefMod.buildExecutivePolicyBrief(pack.report, pack.questionnaire ?? null);
    assert.equal(brief.schema, executivePolicyBriefMod.EXECUTIVE_POLICY_BRIEF_SCHEMA, `${domain}: schema 须恒等`);
    assert.equal(brief.edition, '第十七届', `${domain}: edition 须为第十七届`);
    assert.equal(brief.modules.length, 6, `${domain}: 必须包含完整 6 大政策内参模块`);
    assert.deepEqual(
      brief.modules.map((m) => m.id),
      [...executivePolicyBriefMod.EXECUTIVE_BRIEF_MODULE_IDS],
      `${domain}: 6 大模块 ID 顺序必须严格对齐标准契约`,
    );
    assert.equal(brief.keyFindings.length, 3, `${domain}: 必须提炼固定 3 条核心实证发现`);
    assert.equal(brief.pilotPlan.durationDays, 30, `${domain}: 小切口平行对照试点周期必须锁定 30 天`);
    assert.equal(brief.withinOnePageBudget, true, `${domain}: 专报字数 (${brief.charCount}) 必须符合一页纸预算`);
    assert.equal(brief.blindSafety.passed, true, `${domain}: 双盲匿名核验必须全绿通过`);
    assert.equal(
      brief.blindSafety.signoffUnit,
      executivePolicyBriefMod.EXECUTIVE_BRIEF_SIGNOFF_UNIT,
      `${domain}: 署名单位必须锁定为匿名调研课题组`,
    );
    assert.equal(brief.budgetAndStopLoss.realisticRoiVerified, true, `${domain}: 预算与预期回报必须通过审慎性校验`);
    assert.ok(brief.recipientDepartment.length >= 4, `${domain}: 必须识别具体主送业务主管部门`);
    assert.ok(brief.motherInsight.length >= 16, `${domain}: 必须提炼核心母洞察`);
    assert.ok(brief.defenseAdoptionCard.oralScript.length >= 40, `${domain}: 必须同步产出答辩采纳追问口播手卡`);
  }
});

test('CI-FE-24 [56/188] 一页纸实证政策内参双盲自动脱敏与夸张“零成本 100% 转化”自动收束门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const dirtyDraft = structuredClone(pack.report);
  dirtyDraft.title = `${dirtyDraft.title}（浙江财经大学数据科学学院 · zhang_prof@zufe.edu.cn）`;
  const actionSec =
    dirtyDraft.report.find(
      (s) => reportFormatMod.reportPart(s.title) === 'body' && /建议|对策|结论/u.test(s.title),
    ) ?? dirtyDraft.report[1];
  actionSec.body = `${actionSec.body}\n预计零成本投入即可实现 100% 顾客满意度与销量翻倍暴涨。`;
  delete actionSec.blocks;

  const brief = executivePolicyBriefMod.buildExecutivePolicyBrief(dirtyDraft, pack.questionnaire ?? null);
  assert.equal(brief.blindSafety.passed, true, '混入身份线索后经自动脱敏净化应满足盲审安全要求');
  assert.ok(brief.blindSafety.redactedCount >= 2, '必须精确统计脱敏替换次数');
  assert.doesNotMatch(brief.markdown, /浙江财经大学|zufe\.edu\.cn/iu, 'Markdown 全文严禁残留具体高校校名或教育邮箱');
  assert.doesNotMatch(brief.appendixSection.body, /浙江财经大学|zufe\.edu\.cn/iu);
  assert.equal(brief.budgetAndStopLoss.realisticRoiVerified, false, '原稿含零成本 100% 拍脑袋承诺时应标记 realisticRoiVerified=false 并自动收束');
  assert.doesNotMatch(
    brief.markdown,
    /零成本.{0,12}100%\s*(?:顾客)?满意度|销量翻倍暴涨/u,
    '内参专报严禁原样放行零成本 100% 满意度或翻倍暴涨口号',
  );
});

test('CI-FE-24 [57/188] upsertExecutivePolicyBriefAppendix 幂等写入与第十七届正附分卷预算零侵占门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;

  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);
  const once = executivePolicyBriefMod.upsertExecutivePolicyBriefAppendix(pack.report, pack.questionnaire ?? null);
  const twice = executivePolicyBriefMod.upsertExecutivePolicyBriefAppendix(once, pack.questionnaire ?? null);

  assert.equal(once.report.length, pack.report.report.length + 1, '首次写入应精确新增 1 节独立附录');
  assert.equal(twice.report.length, once.report.length, '再次调用 upsertExecutivePolicyBriefAppendix 必须幂等更新而非重复追加');

  const addedSec = twice.report.find(
    (s) => s.id === executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
  );
  assert.ok(addedSec, '必须能按 EXECUTIVE_BRIEF_APPENDIX_SECTION_ID 定位到政策内参附录节');
  assert.equal(addedSec.title, executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_TITLE);
  assert.equal(
    reportFormatMod.reportPart(addedSec.title),
    'appendix',
    '政策内参附录标题必须被 reportPart 识别为独立附录（appendix）',
  );

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '写入独立附录章节绝不得增加正本卷预估页数（零侵占 65 页上限）',
  );
  assert.equal(budgetAfter.appendixSectionCount, budgetBefore.appendixSectionCount + 1);
  assert.equal(danglingReferences(twice).length, 0, '追加政策内参专报后全篇引用编号必须零悬空');
  assert.equal(benchmarkReport(twice).score, 100, '追加政策内参专报后 benchmarkReport 必须维持 100 分满贯');
});

test('CI-FE-24 [58/188] 一页纸政策内参 markdown、appendixSection 与答辩手卡学术文风纯度门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const brief = executivePolicyBriefMod.buildExecutivePolicyBrief(pack.report, pack.questionnaire ?? null);
    for (const [label, text] of [
      ['markdown', brief.markdown],
      ['appendixSection.body', brief.appendixSection.body],
      ['defenseAdoptionCard.oralScript', brief.defenseAdoptionCard.oralScript],
    ]) {
      const flavor = detectAiFlavor(text);
      assert.equal(flavor.score, 0, `${domain} ${label} 套话检出分必须为 0: ${flavor.summary}`);
      assert.doesNotMatch(text, DUPLICATE_WORD_TYPO_RE, `${domain} ${label} 严禁重字笔误`);
      assert.doesNotMatch(text, SLOGAN_ENDING_RE, `${domain} ${label} 严禁空洞口号尾句`);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${domain} ${label} 严禁禁用括号`);
      assert.doesNotMatch(text, RAW_HEX_COLOR_RE, `${domain} ${label} 严禁裸十六进制色值`);
      assert.doesNotMatch(text, CROSS_SECTIONAL_CAUSAL_RE, `${domain} ${label} 严禁横截面强因果越界词`);
      assert.doesNotMatch(text, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu, `${domain} ${label} 严禁 p=0.000 截断`);
    }
  }
});

test('CI-FE-24 [59/188] EvidenceAppendicesPanel.tsx 首屏惰性边界：初始挂载展示一页纸政策内参折叠区且零加载 executive-policy-brief.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave39',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree = harness.render();
    assert.equal(
      harness.getBriefImportCount(),
      0,
      '未点击政策内参操作按钮前严禁同步或自动加载 executive-policy-brief.ts',
    );
    const briefDetails = findVNodes(
      tree,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
    );
    assert.equal(briefDetails.length, 1, 'EvidenceAppendicesPanel 必须挂载“致决策部门一页纸实证政策内参专报”折叠区');
    const summaryText = collectVNodeText(briefDetails[0]);
    assert.match(summaryText, /致决策部门一页纸实证政策内参专报（政企采纳备查件）/u);
    assert.match(summaryText, /生成一页纸政策内参预览/u);
    assert.match(summaryText, /复制单页内参 Markdown/u);
    assert.match(summaryText, /一键写入独立附录章节/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [60/188] EvidenceAppendicesPanel.tsx 交互实测：点击生成预览按需加载引擎并支持一键复制单页 Markdown 到剪贴板', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedPayloads = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedPayloads.push(txt);
        },
      },
    },
  });

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave39',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree0 = harness.render();
    const briefDetails0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
    )[0];
    const previewBtn = findVNodes(briefDetails0, (n) => n.tag === 'button').find(
      (b) => collectVNodeText(b).trim() === '生成一页纸政策内参预览',
    );
    assert.ok(previewBtn, '必须存在“生成一页纸政策内参预览”按钮');
    previewBtn.props.onClick();
    await flushAsyncTasks();

    assert.equal(harness.getBriefImportCount(), 1, '点击预览按钮后应按需动态加载 executive-policy-brief.ts');
    const tree1 = harness.render();
    const briefDetails1 = findVNodes(
      tree1,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
    )[0];
    const renderedText = collectVNodeText(briefDetails1);
    assert.match(renderedText, /专报标题：/u);
    assert.match(renderedText, /主送部门：/u);
    assert.match(renderedText, /核心母洞察：/u);
    assert.match(renderedText, /30 天对照试点与止损红线：/u);
    assert.match(renderedText, /双盲匿名通过/u);

    const copyBtn = findVNodes(briefDetails1, (n) => n.tag === 'button').find(
      (b) => collectVNodeText(b).trim() === '复制单页内参 Markdown',
    );
    assert.ok(copyBtn, '必须存在“复制单页内参 Markdown”按钮');
    copyBtn.props.onClick();
    await flushAsyncTasks();

    assert.equal(copiedPayloads.length, 1, '点击复制按钮必须向 navigator.clipboard.writeText 写入 1 次单页内参');
    assert.match(copiedPayloads[0], /致决策部门|实证政策内参|主送/u);
    const tree2 = harness.render();
    assert.match(collectVNodeText(tree2), /已复制单页内参 Markdown/u);
  } finally {
    harness.unmount();
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    }
  }
});

test('CI-FE-24 [61/188] EvidenceAppendicesPanel.tsx 点击“一键写入独立附录章节”端到端实测：100% 通过 appendEvidenceAppendixSections 严格校验并幂等去重', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let workingContent = structuredClone(pack.report);
  const appliedBatches = [];

  const writes = observeAppendixWrites((sections, base) => {
    assert.equal(base, JSON.stringify(workingContent), 'onApply 接收的 base 快照必须与当前内容精确匹配');
    appliedBatches.push(sections);
    // 真实调用 EditingStudio 底层的 appendEvidenceAppendixSections 严格校验（ID 正则 + 长度 <= 11900）
    workingContent = evidenceAppendicesMod.appendEvidenceAppendixSections(workingContent, sections);
    return true;
  });
  const harness = createWave39EvidenceAppendicesHarness({
    content: workingContent,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave39',
    disabled: false,
    onApply: writes.onApply,
  });

  try {
    const tree0 = harness.render();
    const briefDetails0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
    )[0];
    const writeBtn = findVNodes(briefDetails0, (n) => n.tag === 'button').find(
      (b) => collectVNodeText(b).trim() === '一键写入独立附录章节',
    );
    assert.ok(writeBtn, '必须存在“一键写入独立附录章节”按钮');
    const firstWrite = writes.waitForNextWrite();
    writeBtn.props.onClick();
    await firstWrite;

    assert.equal(appliedBatches.length, 1, '点击写入按钮必须触发 onApply');
    assert.equal(appliedBatches[0].length, 1);
    assert.match(
      appliedBatches[0][0].id,
      /^appendix-claims-[a-f0-9]{64}$/u,
      '默认走 EditingStudio onApply 时必须生成符合 appendEvidenceAppendixSections 严格校验的哈希 ID',
    );
    assert.equal(appliedBatches[0][0].title, executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_TITLE);
    assert.equal(workingContent.report.length, pack.report.report.length + 1);

    const tree1 = harness.render({
      content: workingContent,
      questionnaire: pack.questionnaire ?? null,
      projectId: 'proj-wave39',
      disabled: false,
      onApply: writes.onApply,
    });
    assert.match(collectVNodeText(tree1), /已将“附录 致决策部门一页纸实证政策内参专报”写入独立附录章节/u);

    // 二次点击同一内容验证 appendEvidenceAppendixSections 幂等去重
    const briefDetails1 = findVNodes(
      tree1,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
    )[0];
    const repeatWrite = writes.waitForNextWrite();
    findVNodes(briefDetails1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键写入独立附录章节')
      .props.onClick();
    const repeatedSections = await repeatWrite;
    assert.equal(repeatedSections[0].id, appliedBatches[0][0].id);
    assert.equal(workingContent.report.length, pack.report.report.length + 1, '相同内容二次点击写入应保持幂等不重复追加');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [62/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载一页纸政策内参折叠区且初始零加载 executive-policy-brief.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(standaloneHarness.getBriefImportCount(), 0, '无参挂载初始严禁加载 executive-policy-brief.ts');
      assert.equal(boundHarness.getBriefImportCount(), 0, '绑定草稿初始严禁加载 executive-policy-brief.ts');

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const briefPanels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
        );
        assert.equal(briefPanels.length, 1, `${modeLabel}: OfficeFileLibrary 必须挂载政策内参折叠面板`);
        const panelText = collectVNodeText(briefPanels[0]);
        assert.match(panelText, /致决策部门一页纸实证政策内参专报（政企采纳备查件）/u);
        assert.match(panelText, /生成一页纸政策内参预览/u);
        assert.match(panelText, /复制单页内参 Markdown/u);
        assert.match(panelText, /一键写入独立附录章节/u);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [63/188] OfficeFileLibrary.tsx 交互实测：点击生成预览与复制单页内参 Markdown 动态展示专报核心要素并写入剪贴板', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();

      const treeReady = harness.render();
      const briefPanel0 = findVNodes(
        treeReady,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
      )[0];
      const previewBtn = findVNodes(briefPanel0, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '生成一页纸政策内参预览',
      );
      assert.ok(previewBtn && !previewBtn.props.disabled, '文件库就绪后预览按钮必须可点击');
      previewBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getBriefImportCount(), 1, '点击后应精确加载一次 executive-policy-brief.ts');
      const treePreview = harness.render();
      const briefPanel1 = findVNodes(
        treePreview,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
      )[0];
      const previewText = collectVNodeText(briefPanel1);
      assert.match(previewText, /专报标题：/u);
      assert.match(previewText, /主送部门：/u);
      assert.match(previewText, /核心母洞察：/u);
      assert.match(previewText, /30 天对照试点与止损红线：/u);
      assert.match(previewText, /展开查看单页内参 Markdown 全文/u);

      const copyBtn = findVNodes(briefPanel1, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '复制单页内参 Markdown',
      );
      copyBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1, 'OfficeFileLibrary 复制按钮应写入剪贴板');
      assert.ok(copiedTexts[0].length >= 250);
      assert.match(collectVNodeText(harness.render()), /已复制单页内参 Markdown/u);
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [64/188] OfficeFileLibrary.tsx 点击“一键写入独立附录章节”双通道实测：支持 onUpdateContent 同步回调与无参云端 PUT /api/drafts/:id 持久化', async () => {
  const [{ pack }] = await loadBenchmarkPacks();

  // 通道 A：绑定 content + onUpdateContent 同步回传更新后的 EditorContent
  let updatedViaCallback = null;
  await withMockedOfficeApi(null, async () => {
    const harnessA = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent(next) {
        updatedViaCallback = next;
        return true;
      },
    });
    try {
      harnessA.render();
      await flushAsyncTasks();
      const treeReady = harnessA.render();
      const briefPanel = findVNodes(
        treeReady,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
      )[0];
      findVNodes(briefPanel, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '一键写入独立附录章节')
        .props.onClick();
      await flushAsyncTasks();

      assert.ok(updatedViaCallback, '传入 onUpdateContent 时点击写入应同步回传更新后草稿');
      assert.ok(
        updatedViaCallback.report.some(
          (s) => s.id === executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
        ),
        '更新后草稿必须包含《附录 致决策部门一页纸实证政策内参专报》',
      );
      assert.match(collectVNodeText(harnessA.render()), /已将“附录 致决策部门一页纸实证政策内参专报”写入独立附录章节/u);
    } finally {
      harnessA.unmount();
    }
  });

  // 通道 B：EditingStudio 无参模式自动拉取 /api/drafts 并 PUT /api/drafts/:id 持久化
  let putPayload = null;
  const draftId = '11111111-2222-4333-8444-555555555555';
  await withMockedOfficeApi(
    async (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: new Date().toISOString() }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'PUT') {
        putPayload = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harnessB = createWave39OfficeFileLibraryHarness();
      try {
        harnessB.render();
        await flushAsyncTasks();
        const treeReady = harnessB.render();
        const briefPanel = findVNodes(
          treeReady,
          (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '致决策部门一页纸实证政策内参专报',
        )[0];
        findVNodes(briefPanel, (n) => n.tag === 'button')
          .find((b) => collectVNodeText(b).trim() === '一键写入独立附录章节')
          .props.onClick();
        await flushAsyncTasks(10);

        assert.ok(putPayload, '无参云端模式下点击写入应发起 PUT /api/drafts/:id 保存更新后草稿');
        assert.ok(
          Array.isArray(putPayload.content?.report) &&
            putPayload.content.report.some(
              (s) => s.id === executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
            ),
          'PUT 请求保存的草稿必须包含独立政策内参专报附录节',
        );
      } finally {
        harnessB.unmount();
      }
    },
  );
});

test('CI-FE-24 [65/188] 双卷四件套 buildCompetitionSubmissionZip 编入一页纸实证政策内参专报端到端联动门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const withBriefContent = executivePolicyBriefMod.upsertExecutivePolicyBriefAppendix(
    pack.report,
    pack.questionnaire ?? null,
  );
  const built = await submissionBundleMod.buildCompetitionSubmissionZip(withBriefContent, {
    questionnaire: pack.questionnaire ?? null,
    renderSvg: async () => stubPng,
  });

  assert.ok(built.manifest.executiveBrief, 'submission-manifest.json 必须包含 executiveBrief 元数据账本');
  assert.equal(built.manifest.executiveBrief.schema, 'ExecutivePolicyBrief/v1');
  assert.equal(built.manifest.executiveBrief.withinOnePageBudget, true);
  assert.equal(built.manifest.executiveBrief.blindSafety.passed, true);

  const defenseMarkdown = built.files.defenseHandcardMd.text;
  assert.equal(built.files.defenseHandcardMd.filename, '04_评委追问防守手卡与合规自检清单.md');
  assert.match(defenseMarkdown, /政策内参|政企采纳/u, '04 问辩手卡必须同步编入政企采纳追问备查防线');
  assert.ok(
    built.split.appendixVolume.report.some(
      (s) => s.id === executivePolicyBriefMod.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
    ),
    '独立附录卷必须承载《附录 致决策部门一页纸实证政策内参专报》',
  );
});

test('CI-FE-24 [66/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：executive-policy-brief 仅限 type 导入与动态 import()', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const staticValueImports = [];
    const dynamicImports = [];

    function walkAst(node) {
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
        staticValueImports.push(node.moduleSpecifier.text);
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicImports.push(node.arguments[0].text);
      }
      ts.forEachChild(node, walkAst);
    }
    walkAst(sf);

    assert.equal(
      staticValueImports.some((s) => s.includes('executive-policy-brief')),
      false,
      `${label} 严禁顶层静态值导入 executive-policy-brief.ts（确保首屏 0.0 KB 冲击）`,
    );
    assert.ok(
      dynamicImports.includes('@/lib/executive-policy-brief'),
      `${label} 必须通过动态 import("@/lib/executive-policy-brief") 按需加载政策内参引擎`,
    );
  }
});

test('CI-FE-24 [67/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、无障碍命名与零裸色值 AST 门禁', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b/u, `${label} 严禁残留内部黑话`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [68/188] Wave 39 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定总锁', () => {
  const wave39OwnedFiles = [
    '../components/editors/OfficeFileLibrary.tsx',
    '../components/editors/EvidenceAppendicesPanel.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave39OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 40 (Pillar 2B): ReportStoryboard 600s 路演配速核验条 + OfficeFileLibrary 10 分钟陈述计时与二阶追问预案门禁
// ============================================================================

test('CI-FE-24 [69/188] 四大国奖样板全案实跑 buildDefenseRehearsalPack：600 秒严格守恒、10/10 页落入黄金舒适带与 6 组二阶连环追问全绿门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const rehearsal = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report, pack.questionnaire ?? null);
    assert.equal(rehearsal.schema, 'DefenseRehearsalPack/v1', `${domain}: schema 须恒等`);
    assert.equal(rehearsal.edition, '第十七届');
    assert.equal(rehearsal.totalAllocatedSeconds, 600, `${domain}: 总时长必须严格等于 600 秒`);
    assert.equal(rehearsal.slideTimings.length, 10, `${domain}: 必须输出 10 页逐页配速明细`);
    const secSum = rehearsal.slideTimings.reduce((acc, s) => acc + s.allocatedSeconds, 0);
    assert.equal(secSum, 600, `${domain}: 10 页推荐秒数累加必须严格等于 600 秒`);
    assert.equal(rehearsal.pacingSummary.pacingReady, true, `${domain}: 旗舰样板配速必须 100% 合规就绪`);
    assert.equal(rehearsal.pacingSummary.overSpeedSlideCount, 0, `${domain}: 零超速页`);
    assert.equal(rehearsal.pacingSummary.underSpeedSlideCount, 0, `${domain}: 零偏疏页`);
    assert.equal(rehearsal.pacingSummary.comfortSlideCount, 10, `${domain}: 10/10 页全部落入 210–240 黄金舒适带`);
    assert.equal(rehearsal.crossExamChains.length, 6, `${domain}: 必须输出满配 6 组二阶连环追问`);
    assert.deepEqual(
      rehearsal.crossExamChains.map((c) => c.id),
      [...defenseRehearsalMod.DEFENSE_CROSSEXAM_DIMENSION_IDS],
    );
    assert.equal(rehearsal.blindSafety.passed, true, `${domain}: 双盲安全核验必须通过`);
  }
});

test('CI-FE-24 [70/188] ROADSHOW_GOLDEN_600S_SECONDS 跨模块恒等门禁：与 DEFENSE_STAGE_ALLOCATED_SECONDS 逐页 1:1 对齐且合计 600 秒', () => {
  const sbHarness = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });
  const { ROADSHOW_GOLDEN_600S_SECONDS } = sbHarness.exports;
  assert.deepEqual(
    [...ROADSHOW_GOLDEN_600S_SECONDS],
    [35, 50, 65, 55, 85, 65, 60, 75, 65, 45],
  );
  assert.deepEqual(
    [...ROADSHOW_GOLDEN_600S_SECONDS],
    [...defenseRehearsalMod.DEFENSE_STAGE_ALLOCATED_SECONDS],
    'ReportStoryboard 静态黄金配速数组必须与 defense-rehearsal-simulator.ts 1:1 恒等',
  );
  assert.equal(
    ROADSHOW_GOLDEN_600S_SECONDS.reduce((a, b) => a + b, 0),
    600,
    '10 页黄金配速之和必须精确等于 600 秒',
  );
});

test('CI-FE-24 [71/188] 单页超长文字墙超速预警（too_fast）与空白幻灯片信息偏疏预警（too_sparse）精准触发门禁', () => {
  const overstuffedSlide = {
    id: 's-fast',
    layout: 'two-column',
    title: '核心实证模型回归结果汇总',
    body: '本页堆砌过密实证解释文字导致现场陈述严重超速。'.repeat(18),
    aside: '',
    notes: '',
  };
  const fastTiming = defenseRehearsalMod.evaluateSingleSlidePacing(overstuffedSlide, 0, {
    allocatedSeconds: 35,
    preserveRawSlide: true,
  });
  assert.equal(fastTiming.pacingStatus, 'too_fast', '超长文字墙在 35 秒页必须触发 too_fast 超速预警');
  assert.ok(fastTiming.estimatedCpm > 260);
  assert.match(fastTiming.coachingTip, /删减/u);

  const sparseSlide = {
    id: 's-sparse',
    layout: 'two-column',
    title: '核心结论',
    body: '结论显著。',
    aside: '',
    notes: '',
  };
  const sparseTiming = defenseRehearsalMod.evaluateSingleSlidePacing(sparseSlide, 4, {
    allocatedSeconds: 85,
    preserveRawSlide: true,
  });
  assert.equal(sparseTiming.pacingStatus, 'too_sparse', '过短讲稿在 85 秒核心页必须触发 too_sparse 偏疏预警');
  assert.ok(sparseTiming.estimatedCpm < 150);
  assert.match(sparseTiming.coachingTip, /增补/u);
});

test('CI-FE-24 [72/188] 六维二阶连环追问与演练手卡文风纯度门禁：零重复“评委高频追问：”前缀、零禁用括号、零工程黑话与零强因果越界', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const rehearsal = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report, pack.questionnaire ?? null);
    for (const chain of rehearsal.crossExamChains) {
      assert.doesNotMatch(
        chain.firstOrderPrompt,
        /^(?:评委高频追问|一阶质询)\s*[:：]/u,
        `${domain} ${chain.id}: firstOrderPrompt 严禁携带重复标签前缀`,
      );
      assert.doesNotMatch(
        chain.secondOrderFollowup,
        /^(?:评委高频追问|二阶追问)\s*[:：]/u,
        `${domain} ${chain.id}: secondOrderFollowup 严禁携带重复标签前缀`,
      );
      for (const fieldText of [
        chain.firstOrderPrompt,
        chain.secondOrderFollowup,
        chain.evidenceAnchoredRebuttal,
        chain.fallbackRetreatScript,
      ]) {
        assert.doesNotMatch(fieldText, DUPLICATE_WORD_TYPO_RE, `${domain} ${chain.id} 严禁重字笔误`);
        assert.doesNotMatch(fieldText, FORBIDDEN_BRACKETS_RE, `${domain} ${chain.id} 严禁禁用括号`);
        assert.doesNotMatch(fieldText, CROSS_SECTIONAL_CAUSAL_RE, `${domain} ${chain.id} 严禁截面强因果越界`);
        assert.doesNotMatch(
          fieldText,
          /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b|兜底/u,
          `${domain} ${chain.id} 严禁残留工程黑话`,
        );
      }
    }
    assert.doesNotMatch(rehearsal.markdown, DUPLICATE_WORD_TYPO_RE);
    assert.doesNotMatch(rehearsal.markdown, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(rehearsal.markdown, RAW_HEX_COLOR_RE);
    assert.doesNotMatch(rehearsal.markdown, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu);
    assert.doesNotMatch(rehearsal.markdown, /\bQ\/A\b|提示词|大模型|算子|沙盒|兜底/u);
  }
});

test('CI-FE-24 [73/188] ReportStoryboard.tsx 首屏惰性边界：初始挂载展示 10 页 600 秒配速核验条静态概览且零加载 defense-rehearsal-simulator.ts', () => {
  const harness = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree = harness.render();
  assert.equal(
    harness.getRehearsalImportCount(),
    0,
    '未点击配速核验按钮前严禁加载 defense-rehearsal-simulator.ts',
  );

  const stripNodes = findVNodes(
    tree,
    (n) => n.props && n.props['aria-label'] === '10页600秒路演配速核验条',
  );
  assert.equal(stripNodes.length, 1, 'ReportStoryboard 必须渲染“10页600秒路演配速核验条”');
  assert.equal(stripNodes[0].props['data-testid'], 'storyboard-600s-pacing-strip');

  const staticGrid = findVNodes(
    stripNodes[0],
    (n) => n.props && n.props['aria-label'] === '600秒黄金分配静态概览',
  );
  assert.equal(staticGrid.length, 1, '未激活前应展示 10 页 600 秒黄金分配静态概览');
  assert.match(collectVNodeText(staticGrid[0]), /第 01 页 35 秒.*第 05 页 85 秒.*第 10 页 45 秒/u);
});

test('CI-FE-24 [74/188] ReportStoryboard.tsx 按需加载配速核验实测：四大样板全部展示“配速合规（零超速/零偏疏）”与 10 页逐页配速胶囊', async () => {
  const packs = await loadBenchmarkPacks();
  const harness = createWave38StoryboardHarness({
    content: packs[0].pack.report,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  const checkBtn = findVNodes(tree0, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '核验 10 页 600 秒配速',
  );
  assert.ok(checkBtn, '必须包含“核验 10 页 600 秒配速”按钮');
  checkBtn.props.onClick();
  await flushAsyncTasks();
  assert.equal(harness.getRehearsalImportCount(), 1, '点击后应按需加载一次 defense-rehearsal-simulator.ts');

  for (const { domain, pack } of packs) {
    const treeScored = harness.render({
      content: pack.report,
      disabled: false,
      onApply: () => true,
      onClose: () => {},
    });
    const strip = findVNodes(
      treeScored,
      (n) => n.props && n.props['aria-label'] === '10页600秒路演配速核验条',
    )[0];
    assert.match(
      collectVNodeText(strip),
      /配速合规（零超速\/零偏疏）.*总计 600 秒/u,
      `${domain}: 旗舰样板必须显示配速合规`,
    );
    const pills = findVNodes(strip, (n) => n.props && typeof n.props['data-pacing-status'] === 'string');
    assert.equal(pills.length, 10, `${domain}: 必须渲染 10 个逐页配速状态胶囊`);
    assert.ok(
      pills.every((p) => p.props['data-pacing-status'] === 'optimal'),
      `${domain}: 10 页胶囊状态全部应为 optimal`,
    );
  }
});

test('CI-FE-24 [75/188] ReportStoryboard.tsx 超速文字墙幻灯片实时标红预警实测：自动标出含配速预警页与 data-pacing-status="too_fast"', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const overstuffedDraft = structuredClone(pack.report);
  overstuffedDraft.slides[0].body = `${overstuffedDraft.slides[0].body}\n${'在仅分配 35 秒的开篇封面页堆砌超长密集方法细节与冗余过渡叙述导致现场语速严重超限。'.repeat(10)}`;

  const harness = createWave38StoryboardHarness({
    content: overstuffedDraft,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  findVNodes(tree0, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '核验 10 页 600 秒配速')
    .props.onClick();
  await flushAsyncTasks();

  const tree1 = harness.render();
  const strip = findVNodes(
    tree1,
    (n) => n.props && n.props['aria-label'] === '10页600秒路演配速核验条',
  )[0];
  assert.match(collectVNodeText(strip), /含配速预警页/u, '单页超长文字墙必须触发“含配速预警页”警示');
  const fastPills = findVNodes(strip, (n) => n.props && n.props['data-pacing-status'] === 'too_fast');
  assert.ok(fastPills.length >= 1, '至少 1 页胶囊必须标记 data-pacing-status="too_fast"');
});

test('CI-FE-24 [76/188] ReportStoryboard.tsx 路演草案预览与配速核验双条联动实测：预览卡片逐页同步展示采分权重与配速秒数/语速状态', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave38StoryboardHarness({
    content: pack.report,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  findVNodes(tree0, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '核验 10 页 600 秒配速')
    .props.onClick();
  await flushAsyncTasks();

  const tree1 = harness.render();
  findVNodes(tree1, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '生成 10 页标准路演草案预览')
    .props.onClick();

  const tree2 = harness.render();
  const dualBadges = findVNodes(
    tree2,
    (n) => n.props && typeof n.props['data-slide-rubric'] === 'string' && typeof n.props['data-slide-pacing'] === 'string',
  );
  assert.equal(dualBadges.length, 10, '开启配速核验后，10 页路演预览卡片必须逐页同时挂载采分与配速双属性');
  assert.match(collectVNodeText(dualBadges[0]), /本页采分权重 7 分 · 配速 35 秒/u);
  assert.match(collectVNodeText(dualBadges[4]), /本页采分权重 12 分 · 配速 85 秒/u);
});

test('CI-FE-24 [77/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载 10 分钟计时手卡折叠区与入卷复选框且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(standaloneHarness.getRehearsalImportCount(), 0, '无参挂载初始严禁加载 defense-rehearsal-simulator.ts');
      assert.equal(boundHarness.getRehearsalImportCount(), 0, '绑定草稿初始严禁加载 defense-rehearsal-simulator.ts');

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const rehearsalPanels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '总决赛10分钟陈述计时手卡与二阶追问预案',
        );
        assert.equal(rehearsalPanels.length, 1, `${modeLabel}: 必须挂载陈述计时与二阶追问折叠面板`);
        const checkboxes = findVNodes(
          rehearsalPanels[0],
          (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
        );
        assert.equal(checkboxes.length, 1, `${modeLabel}: 必须提供入卷勾选复选框`);
        assert.equal(checkboxes[0].props.checked, false, `${modeLabel}: 入卷勾选开关默认须为 false 以兼容四件套`);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [78/188] OfficeFileLibrary.tsx 交互实测：点击生成 10 分钟计时手卡预览与复制 Markdown 全文写入剪贴板', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedMarkdowns = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedMarkdowns.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const treeReady = harness.render();
      const panel0 = findVNodes(
        treeReady,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '总决赛10分钟陈述计时手卡与二阶追问预案',
      )[0];

      const previewBtn = findVNodes(panel0, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '生成 10 分钟计时手卡与追问预览',
      );
      assert.ok(previewBtn && !previewBtn.props.disabled, '预览按钮必须可点击');
      previewBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getRehearsalImportCount(), 1, '点击后应动态加载 defense-rehearsal-simulator.ts');
      const treePreview = harness.render();
      const panel1 = findVNodes(
        treePreview,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '总决赛10分钟陈述计时手卡与二阶追问预案',
      )[0];
      const panelText = collectVNodeText(panel1);
      assert.match(panelText, /配速核验汇总：.*600 秒/u);
      assert.match(panelText, /二阶连环追问防线：已生成 6 组/u);
      assert.match(panelText, /05_总决赛10分钟陈述计时手卡与二阶追问预案\.md/u);

      const copyBtn = findVNodes(panel1, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '复制计时与二阶追问手卡（.md）',
      );
      copyBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedMarkdowns.length, 1, '点击复制手卡按钮必须向剪贴板写入 Markdown');
      assert.ok(copiedMarkdowns[0].length >= 400);
      assert.match(collectVNodeText(harness.render()), /已复制《05_总决赛10分钟陈述计时手卡与二阶追问预案\.md》全文/u);
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [79/188] OfficeFileLibrary.tsx 入卷开关默认未勾选（false）零回归实测：打包输出严格保持标准 4 件套契约', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const treeReady = harness.render();
      const exportBtn = findVNodes(treeReady, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      await pendingCall;
      await flushAsyncTasks();

      assert.equal(harness.bundleRecords.length, 1);
      assert.equal(
        harness.bundleRecords[0].optionsArg.includeDefenseRehearsalGuide,
        false,
        '未勾选入卷开关时 includeDefenseRehearsalGuide 必须为 false',
      );
      assert.equal(
        harness.bundleRecords[0].result.manifest.files.length,
        4,
        '默认模式下 manifest.files 严格保持 4 件套',
      );
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [80/188] OfficeFileLibrary.tsx 勾选入卷开关（true）端到端实测：自动将 05_总决赛10分钟陈述计时手卡与二阶追问预案.md 打入交付 ZIP', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const tree0 = harness.render();
      const panel = findVNodes(
        tree0,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '总决赛10分钟陈述计时手卡与二阶追问预案',
      )[0];
      const checkbox = findVNodes(
        panel,
        (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
      )[0];
      checkbox.props.onChange({ target: { checked: true } });

      const tree1 = harness.render();
      const exportBtn = findVNodes(tree1, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      await pendingCall;
      await flushAsyncTasks();

      assert.equal(harness.bundleRecords.length, 1);
      assert.equal(
        harness.bundleRecords[0].optionsArg.includeDefenseRehearsalGuide,
        true,
        '勾选复选框后必须向 buildCompetitionSubmissionZip 传递 includeDefenseRehearsalGuide: true',
      );
      const { result } = harness.bundleRecords[0];
      assert.equal(result.manifest.files.length, 5, '开启开关后 manifest.files 应包含第 5 件演练预案手卡');
      assert.ok(
        result.manifest.files.some(
          (f) => f.filename === defenseRehearsalMod.DEFENSE_REHEARSAL_HANDCARD_FILENAME,
        ),
        'manifest.files 必须登记 05_总决赛10分钟陈述计时手卡与二阶追问预案.md 指纹',
      );
      assert.match(collectVNodeText(harness.render()), /已附带 10 分钟陈述计时与二阶追问预案/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [81/188] ReportStoryboard.tsx 首屏零包冲击 AST 门禁：defense-rehearsal-simulator 仅限 import type 与动态 import()', () => {
  const src = fs.readFileSync(new URL('../components/editors/ReportStoryboard.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('ReportStoryboard.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  assert.equal(
    staticValueImports.some((s) => s.includes('defense-rehearsal-simulator')),
    false,
    'ReportStoryboard.tsx 严禁顶层静态值导入 defense-rehearsal-simulator.ts',
  );
  assert.ok(
    dynamicImports.includes('@/lib/defense-rehearsal-simulator'),
    'ReportStoryboard.tsx 必须通过缓存动态 import("@/lib/defense-rehearsal-simulator") 按需加载',
  );
});

test('CI-FE-24 [82/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：defense-rehearsal-simulator、executive-policy-brief 与 competition-submission-bundle 全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const heavyMod of [
    'defense-rehearsal-simulator',
    'executive-policy-brief',
    'competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(heavyMod)),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${heavyMod}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${heavyMod}`),
      `OfficeFileLibrary.tsx 必须使用动态 import("@/lib/${heavyMod}")`,
    );
  }
});

test('CI-FE-24 [83/188] OfficeFileLibrary.tsx 与 ReportStoryboard.tsx 全量按钮 type="button"、表单控件无障碍命名与零裸色值 AST 门禁', () => {
  const targets = [
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
    ['ReportStoryboard.tsx', '../components/editors/ReportStoryboard.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(
      src,
      /\bQ\/A\b|提示词|大模型|算子|沙盒|有向图|\bDAG\b|\bReAct\b|兜底/u,
      `${label} 严禁残留工程黑话`,
    );

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [84/188] Wave 40 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定总锁', () => {
  const wave40OwnedFiles = [
    '../components/editors/OfficeFileLibrary.tsx',
    '../components/editors/ReportStoryboard.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave40OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 41 (Pillar 2B): EvidenceAppendicesPanel & OfficeFileLibrary 双盲 12 维深扫与智能辅助权责标准三线表门禁
// ============================================================================

const WAVE41_BANNED_JARGON_RE = new RegExp(
  [
    ['大', '模', '型'].join(''),
    ['提', '示', '词'].join(''),
    '\\b[Pp]rompt\\b',
    '\\bQ\\/A\\b',
    '算子',
    '沙盒',
    '有向图',
    '\\bDAG\\b',
    '\\bReAct\\b',
    '兜底',
  ].join('|'),
  'u',
);

test('CI-FE-24 [85/188] 四大国奖样板全案实跑 buildBlindAndAiComplianceLedger：12 维双盲全绿、5 阶段标准三线表与合规承诺门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = complianceLedgerMod.buildBlindAndAiComplianceLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    assert.equal(ledger.schema, 'AiBlindComplianceLedger/v1', `${domain}: schema 须恒等`);
    assert.equal(ledger.edition, '第十七届');
    assert.equal(ledger.blindScanSummary.totalDimensions, 12, `${domain}: 必须覆盖完整 12 维双盲扫描`);
    assert.equal(ledger.blindScanSummary.passedDimensions, 12, `${domain}: 旗舰样板 12 维双盲扫描须 12/12 全通过`);
    assert.equal(ledger.blindScanSummary.failedDimensions, 0);
    assert.equal(ledger.blindScanSummary.totalHits, 0);
    assert.equal(ledger.blindScanSummary.blindReviewPassed, true);
    assert.equal(ledger.responsibilityStages.length, 5, `${domain}: 必须输出满配 5 阶段人机权责边界行`);
    assert.deepEqual(
      ledger.responsibilityStages.map((r) => r.id),
      [...complianceLedgerMod.AI_RESPONSIBILITY_STAGE_IDS],
    );
    assert.equal(ledger.compliancePassed, true, `${domain}: 综合合规判定须为 true`);
    assert.ok(ledger.booktabsMarkdown.includes('|'), `${domain}: 必须输出标准 Markdown 表格`);
  }
});

test('CI-FE-24 [86/188] 12 维双盲匿名违禁线索深扫器精准捕获与 sanitizeTwelveDimensionBlindText 一键净手脱敏门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const leakyContent = structuredClone(pack.report);
  leakyContent.report[0].body = [
    leakyContent.report[0].body,
    '本课题依托上海财经大学统计与管理学院（简称上财）开展，衷心感谢指导教师王某某教授悉心指导！',
    '负责人学号：2023310889，联系邮箱：team_lead@mail.shufe.edu.cn，联系电话：13812345678。',
    '受国家自然科学基金项目（批准号：72371088）资助，数据脚本存放于 C:\\Users\\student\\survey_run.py 及 https://github.com/my-team/repo。',
  ].join('\n');

  const scan = complianceLedgerMod.scanTwelveDimensionBlindLeaks(leakyContent, pack.questionnaire ?? null);
  assert.equal(scan.blindReviewPassed, false, '混入多维身份线索时 blindReviewPassed 必须为 false');
  assert.ok(scan.failedDimensions >= 5, `至少应命中 5 个以上双盲违禁维度，实命中 ${scan.failedDimensions}`);
  assert.ok(scan.totalHits >= 5);

  const sanitized = complianceLedgerMod.sanitizeTwelveDimensionBlindText(leakyContent.report[0].body);
  assert.ok(sanitized.redactedCount >= 5, '脱敏函数必须统计多处替换次数');
  assert.doesNotMatch(sanitized.text, /上海财经大学|shufe\.edu\.cn|13812345678|C:\\Users\\student/iu);
});

test('CI-FE-24 [87/188] 五阶段人机权责边界核定台账完整性门禁：严格覆盖实地采集真实性与参数人工复核且零禁用技术词', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const ledger = complianceLedgerMod.buildBlindAndAiComplianceLedger(pack.report, pack.questionnaire ?? null);

  assert.equal(ledger.boundaryTableHeaders.length, 4);
  assert.equal(ledger.responsibilityStages.length, 5);

  const stage3 = ledger.responsibilityStages.find((s) => s.id === 'fieldwork_and_data_collection');
  const stage4 = ledger.responsibilityStages.find((s) => s.id === 'statistical_modeling_and_verification');
  assert.ok(stage3 && stage4);
  assert.match(
    `${stage3.toolBoundary} ${stage3.humanVerificationDuty} ${stage3.prohibitedRedline}`,
    /真实|实地|人工|严禁/u,
    '第三阶段必须明确一手调查数据真实回收与严禁合成伪造红线',
  );
  assert.match(
    `${stage4.toolBoundary} ${stage4.humanVerificationDuty}`,
    /复核|统计量|自由度|显著性/u,
    '第四阶段必须明确全部统计量与自由度经团队人工复核',
  );

  for (const row of ledger.responsibilityStages) {
    const joined = `${row.stageLabel} ${row.toolBoundary} ${row.humanVerificationDuty} ${row.prohibitedRedline}`;
    assert.doesNotMatch(joined, WAVE41_BANNED_JARGON_RE, `阶段 ${row.id} 严禁出现禁用技术词`);
    assert.doesNotMatch(joined, FORBIDDEN_BRACKETS_RE);
  }
});

test('CI-FE-24 [88/188] upsertComplianceLedgerAppendix 幂等写入与第十七届正附分卷预算零侵占门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;

  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);
  const once = complianceLedgerMod.upsertComplianceLedgerAppendix(pack.report, pack.questionnaire ?? null);
  const twice = complianceLedgerMod.upsertComplianceLedgerAppendix(once, pack.questionnaire ?? null);

  assert.equal(once.report.length, pack.report.report.length + 1, '首次写入应精确新增 1 节独立附录');
  assert.equal(twice.report.length, once.report.length, '重复调用 upsertComplianceLedgerAppendix 必须幂等刷新');

  const added = twice.report.find((s) => s.id === complianceLedgerMod.COMPLIANCE_APPENDIX_SECTION_ID);
  assert.ok(added);
  assert.equal(added.title, complianceLedgerMod.COMPLIANCE_APPENDIX_TITLE);
  assert.equal(reportFormatMod.reportPart(added.title), 'appendix', '合规说明标题必须归入独立附录卷');

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '写入双盲与智能辅助规范说明附录绝不挤占正本 65 页预算',
  );
  assert.equal(danglingReferences(twice).length, 0);
  assert.equal(benchmarkReport(twice).score, 100);
});

test('CI-FE-24 [89/188] 双盲与规范披露台账 markdown、booktabsMarkdown 与 appendixSection 学术文风纯度门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = complianceLedgerMod.buildBlindAndAiComplianceLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    for (const [label, text] of [
      ['markdown', ledger.markdown],
      ['booktabsMarkdown', ledger.booktabsMarkdown],
      ['appendixSection.body', ledger.appendixSection.body],
      ['pledgeStatement', ledger.dataIntegrityPledge.pledgeStatement],
    ]) {
      assert.doesNotMatch(text, WAVE41_BANNED_JARGON_RE, `${domain} ${label} 严禁混入违禁工程词`);
      assert.doesNotMatch(text, DUPLICATE_WORD_TYPO_RE, `${domain} ${label} 严禁重字笔误`);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${domain} ${label} 严禁禁用括号`);
      assert.doesNotMatch(text, RAW_HEX_COLOR_RE, `${domain} ${label} 严禁裸十六进制色值`);
      assert.doesNotMatch(text, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu, `${domain} ${label} 严禁 p=0.000`);
    }
  }
});

test('CI-FE-24 [90/188] EvidenceAppendicesPanel.tsx 首屏惰性边界：初始挂载展示双盲与规范说明折叠区且零加载 blind-and-ai-compliance-ledger.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave41',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree = harness.render();
    assert.equal(
      harness.getComplianceImportCount(),
      0,
      '未点击双盲与规范说明操作按钮前严禁加载 blind-and-ai-compliance-ledger.ts',
    );
    const panels = findVNodes(
      tree,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    );
    assert.equal(panels.length, 1, 'EvidenceAppendicesPanel 必须挂载双盲与规范使用说明折叠区');
    assert.equal(panels[0].props['data-testid'], 'evidence-blind-ai-compliance-panel');
    const text = collectVNodeText(panels[0]);
    assert.match(text, /生成双盲与规范说明三线表预览/u);
    assert.match(text, /复制标准三线表与披露台账（\.md）/u);
    assert.match(text, /一键写入独立附录卷/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [91/188] EvidenceAppendicesPanel.tsx 交互实测：点击生成预览按需加载引擎并渲染 4 列 × 5 行五阶段标准学术三线表', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave41',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree0 = harness.render();
    const panel0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '生成双盲与规范说明三线表预览')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(harness.getComplianceImportCount(), 1, '点击后应动态加载一次 blind-and-ai-compliance-ledger.ts');
    const tree1 = harness.render();
    const tables = findVNodes(
      tree1,
      (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '五阶段智能辅助工具权责边界标准三线表',
    );
    assert.equal(tables.length, 1, '激活预览后必须渲染五阶段智能辅助工具权责边界标准三线表 <table>');
    const thNodes = findVNodes(tables[0], (n) => n.tag === 'th');
    const tbodyRows = findVNodes(findVNodes(tables[0], (n) => n.tag === 'tbody')[0], (n) => n.tag === 'tr');
    assert.equal(thNodes.length, 4, '标准三线表表头须为 4 列');
    assert.equal(tbodyRows.length, 5, '标准三线表表体须精确包含 5 个研究阶段行');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [92/188] EvidenceAppendicesPanel.tsx 点击“复制标准三线表与披露台账（.md）”剪贴板写入与无权限友好降级实测', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copied = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copied.push(txt);
        },
      },
    },
  });

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave41',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree0 = harness.render();
    const panel0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '复制标准三线表与披露台账（.md）')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(copied.length, 1, '点击复制按钮必须向剪贴板写入披露台账 Markdown');
    assert.ok(copied[0].length >= 400);
    assert.match(collectVNodeText(harness.render()), /已复制《06_双盲匿名核验与智能辅助工具规范披露台账\.md》/u);
  } finally {
    harness.unmount();
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    }
  }
});

test('CI-FE-24 [93/188] EvidenceAppendicesPanel.tsx 点击“一键写入独立附录卷”端到端实测：生成 appendix-ai-${sha256} 并通过 appendEvidenceAppendixSections 严格校验与幂等去重', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let workingContent = structuredClone(pack.report);
  const appliedBatches = [];

  const writes = observeAppendixWrites((sections, base) => {
    assert.equal(base, JSON.stringify(workingContent));
    appliedBatches.push(sections);
    workingContent = evidenceAppendicesMod.appendEvidenceAppendixSections(workingContent, sections);
    return true;
  });
  const harness = createWave39EvidenceAppendicesHarness({
    content: workingContent,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave41',
    disabled: false,
    onApply: writes.onApply,
  });

  try {
    const tree0 = harness.render();
    const panel0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    const firstWrite = writes.waitForNextWrite();
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键写入独立附录卷')
      .props.onClick();
    await firstWrite;

    assert.equal(appliedBatches.length, 1);
    assert.match(
      appliedBatches[0][0].id,
      /^appendix-ai-[a-f0-9]{64}$/u,
      '必须生成符合 appendEvidenceAppendixSections 严格正则的 appendix-ai-${sha256} ID',
    );
    assert.equal(appliedBatches[0][0].title, complianceLedgerMod.COMPLIANCE_APPENDIX_TITLE);
    assert.equal(workingContent.report.length, pack.report.report.length + 1);

    const tree1 = harness.render({
      content: workingContent,
      questionnaire: pack.questionnaire ?? null,
      projectId: 'proj-wave41',
      disabled: false,
      onApply: writes.onApply,
    });
    assert.match(collectVNodeText(tree1), /已将“附录 双盲匿名核验与智能辅助工具规范使用说明”标准三线表写入独立附录章节/u);

    // 相同内容再次点击保持幂等不重复追加
    const panel1 = findVNodes(
      tree1,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    const repeatWrite = writes.waitForNextWrite();
    findVNodes(panel1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键写入独立附录卷')
      .props.onClick();
    const repeatedSections = await repeatWrite;
    assert.equal(repeatedSections[0].id, appliedBatches[0][0].id);
    assert.equal(workingContent.report.length, pack.report.report.length + 1, '二次写入相同合规附录必须幂等去重');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [94/188] EvidenceAppendicesPanel.tsx 支持 onAppendComplianceLedger 直连回调模式与写入被拒（false）告警门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let directSection = null;
  let shouldAccept = false;

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    disabled: false,
    onApply: () => true,
    onAppendComplianceLedger(sec) {
      directSection = sec;
      return shouldAccept;
    },
  });

  try {
    const tree0 = harness.render();
    const panel0 = findVNodes(
      tree0,
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键写入独立附录卷')
      .props.onClick();
    await flushAsyncTasks();

    assert.ok(directSection, '传入 onAppendComplianceLedger 时应优先调用直连回调');
    const alerts = findVNodes(harness.render(), (n) => n.props && n.props.role === 'alert');
    assert.equal(alerts.length, 1, '回调返回 false 时必须展示 role="alert" 失败提示');

    shouldAccept = true;
    const panel1 = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范使用说明',
    )[0];
    findVNodes(panel1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键写入独立附录卷')
      .props.onClick();
    await flushAsyncTasks();
    assert.equal(findVNodes(harness.render(), (n) => n.props && n.props.role === 'alert').length, 0);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [95/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载第 06 件合规台账折叠区与入卷复选框且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(standaloneHarness.getComplianceImportCount(), 0, '无参挂载初始严禁加载 blind-and-ai-compliance-ledger.ts');
      assert.equal(boundHarness.getComplianceImportCount(), 0, '绑定草稿初始严禁加载 blind-and-ai-compliance-ledger.ts');

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const panels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范披露台账',
        );
        assert.equal(panels.length, 1, `${modeLabel}: 必须挂载第 06 件合规披露台账面板`);
        assert.equal(panels[0].props['data-testid'], 'office-compliance-ledger-panel');
        const checkboxes = findVNodes(
          panels[0],
          (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
        );
        assert.equal(checkboxes.length, 1);
        assert.equal(checkboxes[0].props.checked, false, `${modeLabel}: includeComplianceLedger 默认须为 false`);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [96/188] OfficeFileLibrary.tsx 交互实测：点击生成双盲与规范披露台账预览与复制 Markdown 全文写入剪贴板', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const treeReady = harness.render();
      const panel0 = findVNodes(
        treeReady,
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范披露台账',
      )[0];

      const previewBtn = findVNodes(panel0, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '生成双盲与规范披露台账预览',
      );
      assert.ok(previewBtn && !previewBtn.props.disabled);
      previewBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getComplianceImportCount(), 1);
      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范披露台账',
      )[0];
      const panelText = collectVNodeText(panel1);
      assert.match(panelText, /12 维通过 12\/12/u);
      assert.match(panelText, /06_双盲匿名核验与智能辅助工具规范披露台账\.md/u);

      findVNodes(panel1, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '复制规范披露台账（.md）')
        .props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1);
      assert.ok(copiedTexts[0].length >= 400);
      assert.match(collectVNodeText(harness.render()), /已复制《06_双盲匿名核验与智能辅助工具规范披露台账\.md》全文/u);
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [97/188] OfficeFileLibrary.tsx 双可选入卷开关均默认未勾选（false）零回归实测：严格输出标准 4 件套', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pending = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pending;
      await flushAsyncTasks();

      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, false);
      assert.equal(rec.optionsArg.includeComplianceLedger, false);
      assert.equal(rec.result.manifest.files.length, 4);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [98/188] OfficeFileLibrary.tsx 单独勾选 includeComplianceLedger=true 端到端实测：自动将 06_双盲匿名核验与智能辅助工具规范披露台账.md 打入 ZIP', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范披露台账',
      )[0];
      const checkbox = findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0];
      checkbox.props.onChange({ target: { checked: true } });

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pending = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pending;
      await flushAsyncTasks();

      assert.equal(rec.optionsArg.includeComplianceLedger, true);
      assert.equal(rec.result.manifest.files.length, 5);
      assert.ok(
        rec.result.manifest.files.some(
          (f) => f.filename === complianceLedgerMod.COMPLIANCE_LEDGER_FILENAME,
        ),
      );
      assert.match(collectVNodeText(harness.render()), /已附带双盲核验与智能辅助工具规范披露台账/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [99/188] OfficeFileLibrary.tsx 同时勾选第 05 件演练预案与第 06 件合规台账满配 6 件套联合打包端到端门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const rehearsalPanel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '总决赛10分钟陈述计时手卡与二阶追问预案',
      )[0];
      findVNodes(rehearsalPanel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
        target: { checked: true },
      });

      const compliancePanel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['aria-label'] === '双盲匿名核验与智能辅助工具规范披露台账',
      )[0];
      findVNodes(compliancePanel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
        target: { checked: true },
      });

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pending = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pending;
      await flushAsyncTasks();

      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, true);
      assert.equal(rec.optionsArg.includeComplianceLedger, true);
      assert.equal(rec.result.manifest.files.length, 6, '同时开启两项附加开关后 manifest.files 须完整登记满配 6 件材料');
      assert.ok(rec.result.files.defenseRehearsalMd);
      assert.ok(rec.result.files.complianceLedgerMd);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [100/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：blind-and-ai-compliance-ledger 仅限动态加载', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const staticValueImports = [];
    const dynamicImports = [];

    function walkAst(node) {
      if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
        staticValueImports.push(node.moduleSpecifier.text);
      }
      if (
        ts.isCallExpression(node) &&
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        node.arguments.length === 1 &&
        ts.isStringLiteral(node.arguments[0])
      ) {
        dynamicImports.push(node.arguments[0].text);
      }
      ts.forEachChild(node, walkAst);
    }
    walkAst(sf);

    assert.equal(
      staticValueImports.some((s) => s.includes('blind-and-ai-compliance-ledger')),
      false,
      `${label} 严禁顶层静态值导入 blind-and-ai-compliance-ledger.ts`,
    );
    assert.ok(
      dynamicImports.includes('@/lib/blind-and-ai-compliance-ledger'),
      `${label} 必须通过缓存动态 import("@/lib/blind-and-ai-compliance-ledger") 按需加载`,
    );
  }
});

test('CI-FE-24 [101/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、表单控件无障碍命名与零违禁词 AST 门禁', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含任何禁用技术黑话`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [102/188] Wave 41 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定破百总锁', () => {
  const wave41OwnedFiles = [
    '../components/editors/EvidenceAppendicesPanel.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave41OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 42 (Pillar 2B): EvidenceAppendicesPanel & OfficeFileLibrary 质性三级编码 × 定量路径三角互证附录门禁
// ============================================================================

test('CI-FE-24 [103/188] 四大国奖样板全案实跑 buildMixedTriangulationAppendixFromContent：Cohen κ >= 0.75、理论饱和与 7 列三线表全绿门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const built = fdrTriangulationMod.buildMixedTriangulationAppendixFromContent(
      pack.report,
      pack.questionnaire ?? null,
    );
    assert.equal(
      built.appendixSection.id,
      fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
      `${domain}: 附录章节 ID 必须锁定为 appendix-mixed-methods-triangulation`,
    );
    assert.equal(
      built.appendixSection.title,
      fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_TITLE,
      `${domain}: 附录标题须恒等`,
    );
    assert.ok(built.triangulation.cohensKappa >= 0.75, `${domain}: Cohen's κ 须 >= 0.75`);
    assert.equal(built.triangulation.saturationNewCodes, 0, `${domain}: 预留饱和度访谈新析出范畴须为 0`);
    assert.ok(built.triangulation.concordanceRate >= 0.75, `${domain}: 互证完整率须 >= 75%`);
    assert.equal(built.triangulation.triangulationPassed, true, `${domain}: 混合方法互证闭环须达标`);
    assert.equal(built.triangulation.headers.length, 7, `${domain}: 三角互证标准三线表须为 7 列`);
    assert.equal(
      built.triangulation.rows.length,
      built.triangulation.linkCount + 1,
      `${domain}: 三线表行数应等于构念链路数 + 1 行信度汇总`,
    );
  }
});

test('CI-FE-24 [104/188] classifyTriangulationConcordance 三档收敛等级判据精确分类门禁', () => {
  const strong = fdrTriangulationMod.classifyTriangulationConcordance('positive', 0.34, 0.0002, 0.001, 0.05);
  assert.equal(strong.concordanceCode, 'strong_convergence');
  assert.equal(strong.concordanceLabel, '强收敛互证');

  const complementary = fdrTriangulationMod.classifyTriangulationConcordance('positive', 0.09, 0.062, 0.085, 0.05);
  assert.equal(complementary.concordanceCode, 'boundary_complementary');
  assert.equal(complementary.concordanceLabel, '边界互补修正');

  const divergentSign = fdrTriangulationMod.classifyTriangulationConcordance('positive', -0.25, 0.001, 0.003, 0.05);
  assert.equal(divergentSign.concordanceCode, 'divergent_followup');
  assert.equal(divergentSign.concordanceLabel, '待追踪分歧');
});

test('CI-FE-24 [105/188] 低编码一致性（Cohen κ < 0.75）与理论未饱和（saturationNewCodes > 0）精准触发预警门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const lowQuality = fdrTriangulationMod.buildMixedTriangulationAppendixFromContent(
    pack.report,
    pack.questionnaire ?? null,
    {
      cohensKappa: 0.62,
      saturationHoldoutCount: 3,
      saturationNewCodes: 2,
    },
  );
  assert.equal(lowQuality.triangulation.kappaPassed, false);
  assert.equal(lowQuality.triangulation.theoreticalSaturationPassed, false);
  assert.equal(lowQuality.triangulation.triangulationPassed, false);
  assert.ok(
    lowQuality.triangulation.warningCodes.includes(fdrTriangulationMod.TRIANGULATION_LOW_KAPPA_WARNING),
  );
  assert.ok(
    lowQuality.triangulation.warningCodes.includes(fdrTriangulationMod.TRIANGULATION_UNSATURATED_WARNING),
  );
});

test('CI-FE-24 [106/188] upsertMixedTriangulationAppendix 幂等生成/更新与第十七届正附分卷预算零侵占门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;

  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);
  const once = fdrTriangulationMod.upsertMixedTriangulationAppendix(pack.report, pack.questionnaire ?? null);
  const twice = fdrTriangulationMod.upsertMixedTriangulationAppendix(once, pack.questionnaire ?? null);

  assert.equal(once.report.length, pack.report.report.length + 1, '首次调用应新增 1 节三角互证附录');
  assert.equal(twice.report.length, once.report.length, '重复调用应原地幂等刷新而非重复追加');

  const added = twice.report.find(
    (s) => s.id === fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
  );
  assert.ok(added);
  assert.equal(added.title, fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_TITLE);
  assert.equal(reportFormatMod.reportPart(added.title), 'appendix', '三角互证对照表必须归属独立附录卷');

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '写入三角互证对照表绝不增加主文档正卷预估页数',
  );
  assert.equal(danglingReferences(twice).length, 0);
  assert.equal(benchmarkReport(twice).score, 100);
});

test('CI-FE-24 [107/188] 三角互证三线表与方法学说明学术文风纯度门禁：零违禁词、零禁用括号、零裸色值与零 p=0.000', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const built = fdrTriangulationMod.buildMixedTriangulationAppendixFromContent(
      pack.report,
      pack.questionnaire ?? null,
    );
    for (const [label, text] of [
      ['markdown', built.markdown],
      ['booktabsMarkdown', built.booktabsMarkdown],
      ['nonCausalInterpretation', built.triangulation.nonCausalInterpretation],
      ['note', built.triangulation.note],
    ]) {
      assert.doesNotMatch(text, WAVE41_BANNED_JARGON_RE, `${domain} ${label} 严禁出现禁用技术黑话`);
      assert.doesNotMatch(text, DUPLICATE_WORD_TYPO_RE, `${domain} ${label} 严禁重字笔误`);
      assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${domain} ${label} 严禁禁用括号`);
      assert.doesNotMatch(text, RAW_HEX_COLOR_RE, `${domain} ${label} 严禁裸十六进制色值`);
      assert.doesNotMatch(text, CROSS_SECTIONAL_CAUSAL_RE, `${domain} ${label} 严禁横截面强因果越界`);
      assert.doesNotMatch(text, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu, `${domain} ${label} 严禁 p=0.000`);
    }
  }
});

test('CI-FE-24 [108/188] Wave 42 实跑反哺回归锁 ①：四大旗舰全案政策内参精确识别正式样本 n > 600（零误抓预调查 n=48）且零理论名伪分群', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const brief = executivePolicyBriefMod.buildExecutivePolicyBrief(pack.report, pack.questionnaire ?? null);
    assert.doesNotMatch(
      brief.sampleBoundary,
      /\bn\s*=\s*48\b/iu,
      `${domain}: sampleBoundary 严禁把预调查小样本 n=48 误抓为正式样本边界`,
    );
    assert.match(
      brief.sampleBoundary,
      /\bn\s*=\s*6\d{2}\b/iu,
      `${domain}: sampleBoundary 必须准确提取正式有效样本量 (n = 6xx)，实得: ${brief.sampleBoundary}`,
    );
    for (const seg of brief.targetSegments) {
      assert.doesNotMatch(
        seg.segmentName,
        /技术接受模型|结构方程模型|计划行为理论|创新扩散理论|层次分析模型/u,
        `${domain}: 目标细分客群严禁混入理论模型专名: ${seg.segmentName}`,
      );
    }
  }
});

test('CI-FE-24 [109/188] Wave 42 实跑反哺回归锁 ②：四大旗舰全案 10 页路演口播稿 scriptIntegrity 整句零截断、零重复与括号闭合门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const rehearsal = defenseRehearsalMod.buildDefenseRehearsalPack(pack.report, pack.questionnaire ?? null);
    assert.ok(rehearsal.scriptIntegrity, `${domain}: DefenseRehearsalPack 必须挂载 scriptIntegrity 摘要`);
    assert.equal(rehearsal.scriptIntegrity.passed, true, `${domain}: 10 页口播稿完整性核验须全绿通过`);
    assert.equal(rehearsal.scriptIntegrity.balancedParentheses, true, `${domain}: 括号须完全配对闭合`);
    assert.equal(rehearsal.scriptIntegrity.zeroDuplicateSentences, true, `${domain}: 单页内严禁出现重复垫句`);
    assert.equal(rehearsal.scriptIntegrity.zeroTruncatedTokens, true, `${domain}: 严禁出现逐字符硬切半截词`);
  }
});

test('CI-FE-24 [110/188] EvidenceAppendicesPanel.tsx 首屏惰性边界：初始挂载展示三角互证折叠区且零加载 fdr-and-triangulation-weaver.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave42',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree = harness.render();
    assert.equal(
      harness.getTriangulationImportCount(),
      0,
      '未点击三角互证按钮前严禁加载 fdr-and-triangulation-weaver.ts',
    );
    const panels = findVNodes(
      tree,
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    );
    assert.equal(panels.length, 1, 'EvidenceAppendicesPanel 必须挂载三角互证附录折叠区');
    assert.equal(panels[0].props['data-testid'], 'evidence-mixed-triangulation-panel');
    const text = collectVNodeText(panels[0]);
    assert.match(text, /生成质性定量三角互证三线表预览/u);
    assert.match(text, /复制三角互证三线表与方法说明（\.md）/u);
    assert.match(text, /一键生成\/更新三角互证附录节/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [111/188] EvidenceAppendicesPanel.tsx 交互实测：点击生成预览按需加载引擎并渲染 7 列标准学术三线表', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave42',
    disabled: false,
    onApply: () => true,
  });

  try {
    const tree0 = harness.render();
    const panel0 = findVNodes(
      tree0,
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '生成质性定量三角互证三线表预览')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(harness.getTriangulationImportCount(), 1);
    const tree1 = harness.render();
    const tables = findVNodes(
      tree1,
      (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '质性三级编码与定量路径三角互证标准三线表',
    );
    assert.equal(tables.length, 1, '激活预览后必须渲染 7 列三角互证标准三线表');
    const ths = findVNodes(tables[0], (n) => n.tag === 'th');
    assert.equal(ths.length, 7);
    assert.match(collectVNodeText(tree1), /appendix-mixed-methods-triangulation/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [112/188] EvidenceAppendicesPanel.tsx 点击“复制三角互证三线表与方法说明（.md）”剪贴板写入实测', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copied = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copied.push(txt);
        },
      },
    },
  });

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave42',
    disabled: false,
    onApply: () => true,
  });

  try {
    const panel0 = findVNodes(
      harness.render(),
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '复制三角互证三线表与方法说明（.md）')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(copied.length, 1);
    assert.match(copied[0], /Cohen's κ|强收敛互证/u);
    assert.match(collectVNodeText(harness.render()), /已复制《附录 质性深访三级编码与定量实证路径三角互证对照表》/u);
  } finally {
    harness.unmount();
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    }
  }
});

test('CI-FE-24 [113/188] EvidenceAppendicesPanel.tsx 点击“一键生成/更新三角互证附录节”端到端实测：100% 通过 appendEvidenceAppendixSections 严格校验并幂等去重', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let workingContent = structuredClone(pack.report);
  const appliedBatches = [];

  const writes = observeAppendixWrites((sections, base) => {
    assert.equal(base, JSON.stringify(workingContent));
    appliedBatches.push(sections);
    workingContent = evidenceAppendicesMod.appendEvidenceAppendixSections(workingContent, sections);
    return true;
  });
  const harness = createWave39EvidenceAppendicesHarness({
    content: workingContent,
    questionnaire: pack.questionnaire ?? null,
    projectId: 'proj-wave42',
    disabled: false,
    onApply: writes.onApply,
  });

  try {
    const panel0 = findVNodes(
      harness.render(),
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    const firstWrite = writes.waitForNextWrite();
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
      .props.onClick();
    await firstWrite;

    assert.equal(appliedBatches.length, 1);
    assert.match(appliedBatches[0][0].id, /^appendix-claims-[a-f0-9]{64}$/u);
    assert.equal(appliedBatches[0][0].title, fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_TITLE);
    assert.equal(workingContent.report.length, pack.report.report.length + 1);

    const tree1 = harness.render({
      content: workingContent,
      questionnaire: pack.questionnaire ?? null,
      projectId: 'proj-wave42',
      disabled: false,
      onApply: writes.onApply,
    });
    assert.match(collectVNodeText(tree1), /已将“附录 质性深访三级编码与定量实证路径三角互证对照表”标准三线表与方法学说明写入独立附录章节/u);

    // 二次写入相同内容保持幂等
    const panel1 = findVNodes(
      tree1,
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    const repeatWrite = writes.waitForNextWrite();
    findVNodes(panel1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
      .props.onClick();
    const repeatedSections = await repeatWrite;
    assert.equal(repeatedSections[0].id, appliedBatches[0][0].id);
    assert.equal(workingContent.report.length, pack.report.report.length + 1);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [114/188] EvidenceAppendicesPanel.tsx 支持 onAppendTriangulation 原生 appendix-mixed-methods-triangulation 直连回调与冲突告警门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let capturedSection = null;
  let accept = false;

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    disabled: false,
    onApply: () => true,
    onAppendTriangulation(sec) {
      capturedSection = sec;
      return accept;
    },
  });

  try {
    const panel0 = findVNodes(
      harness.render(),
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
      .props.onClick();
    await flushAsyncTasks();

    assert.ok(capturedSection);
    assert.equal(capturedSection.id, 'appendix-mixed-methods-triangulation');
    assert.equal(findVNodes(harness.render(), (n) => n.props && n.props.role === 'alert').length, 1);

    accept = true;
    const panel1 = findVNodes(
      harness.render(),
      (n) =>
        n.tag === 'details' &&
        n.props &&
        n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
    )[0];
    findVNodes(panel1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
      .props.onClick();
    await flushAsyncTasks();
    assert.equal(findVNodes(harness.render(), (n) => n.props && n.props.role === 'alert').length, 0);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [115/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载三角互证折叠区且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(standaloneHarness.getTriangulationImportCount(), 0);
      assert.equal(boundHarness.getTriangulationImportCount(), 0);

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const panels = findVNodes(
          tree,
          (n) =>
            n.tag === 'details' &&
            n.props &&
            n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
        );
        assert.equal(panels.length, 1, `${modeLabel}: 必须挂载三角互证附录面板`);
        assert.equal(panels[0].props['data-testid'], 'office-mixed-triangulation-panel');
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [116/188] OfficeFileLibrary.tsx 交互实测：点击生成三角互证三线表预览与复制 Markdown 全文写入剪贴板', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) =>
          n.tag === 'details' &&
          n.props &&
          n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
      )[0];
      findVNodes(panel0, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '生成质性定量三角互证三线表预览')
        .props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getTriangulationImportCount(), 1);
      const panel1 = findVNodes(
        harness.render(),
        (n) =>
          n.tag === 'details' &&
          n.props &&
          n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
      )[0];
      const tables = findVNodes(
        panel1,
        (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '质性三级编码与定量路径三角互证标准三线表',
      );
      assert.equal(tables.length, 1);

      findVNodes(panel1, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '复制三角互证三线表与方法说明（.md）')
        .props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1);
      assert.match(copiedTexts[0], /Cohen's κ/u);
      assert.match(collectVNodeText(harness.render()), /已复制《附录 质性深访三级编码与定量实证路径三角互证对照表》/u);
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [117/188] OfficeFileLibrary.tsx 点击“一键生成/更新三角互证附录节”双通道实测：支持 onUpdateContent 同步回调与无参云端 PUT /api/drafts/:id 持久化', async () => {
  const [{ pack }] = await loadBenchmarkPacks();

  // 通道 A：onUpdateContent 同步回传
  let updatedContent = null;
  await withMockedOfficeApi(null, async () => {
    const harnessA = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent(next) {
        updatedContent = next;
        return true;
      },
    });
    try {
      harnessA.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harnessA.render(),
        (n) =>
          n.tag === 'details' &&
          n.props &&
          n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
      )[0];
      findVNodes(panel, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
        .props.onClick();
      await flushAsyncTasks();

      assert.ok(updatedContent);
      assert.ok(
        updatedContent.report.some(
          (s) => s.id === fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
        ),
      );
      assert.match(collectVNodeText(harnessA.render()), /appendix-mixed-methods-triangulation/u);
    } finally {
      harnessA.unmount();
    }
  });

  // 通道 B：无参云端 PUT /api/drafts/:id 持久化
  let putBody = null;
  const draftId = '22222222-3333-4444-8555-666666666666';
  await withMockedOfficeApi(
    async (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: new Date().toISOString() }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: new Date().toISOString(),
            },
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'PUT') {
        putBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harnessB = createWave39OfficeFileLibraryHarness();
      try {
        harnessB.render();
        await flushAsyncTasks();
        const panel = findVNodes(
          harnessB.render(),
          (n) =>
            n.tag === 'details' &&
            n.props &&
            n.props['aria-label'] === '附录 质性深访三级编码与定量实证路径三角互证对照表',
        )[0];
        findVNodes(panel, (n) => n.tag === 'button')
          .find((b) => collectVNodeText(b).trim() === '一键生成/更新三角互证附录节')
          .props.onClick();
        await flushAsyncTasks(10);

        assert.ok(putBody);
        assert.ok(
          putBody.content.report.some(
            (s) => s.id === fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
          ),
        );
      } finally {
        harnessB.unmount();
      }
    },
  );
});

test('CI-FE-24 [118/188] 双卷交付包 buildCompetitionSubmissionZip 联动 upsertMixedTriangulationAppendix 端到端对账门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const stubPng = new Uint8Array(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  );
  const enriched = fdrTriangulationMod.upsertMixedTriangulationAppendix(
    pack.report,
    pack.questionnaire ?? null,
  );
  const built = await submissionBundleMod.buildCompetitionSubmissionZip(enriched, {
    questionnaire: pack.questionnaire ?? null,
    renderSvg: async () => stubPng,
  });

  assert.ok(
    built.split.appendixVolume.report.some(
      (s) => s.id === fdrTriangulationMod.MIXED_TRIANGULATION_APPENDIX_SECTION_ID,
    ),
    '独立附录卷必须完整收录 appendix-mixed-methods-triangulation 章节',
  );
  if (built.manifest.triangulationCheck) {
    assert.equal(built.manifest.triangulationCheck.passed, true);
  }
});

test('CI-FE-24 [119/188] EvidenceAppendicesPanel.tsx 首屏零包冲击 AST 门禁：三大高阶附录引擎全部仅限 import type 与动态 import()', () => {
  const src = fs.readFileSync(new URL('../components/editors/EvidenceAppendicesPanel.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('EvidenceAppendicesPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'executive-policy-brief',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `EvidenceAppendicesPanel.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `EvidenceAppendicesPanel.tsx 必须动态按需 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [120/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：五大参赛交付与附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'defense-rehearsal-simulator',
    'executive-policy-brief',
    'competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `OfficeFileLibrary.tsx 必须动态按需 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [121/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、表单控件无障碍命名与零违禁词 AST 门禁', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含任何禁用工程黑话`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [122/188] Wave 42 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定整百二十总锁', () => {
  const wave42OwnedFiles = [
    '../components/editors/EvidenceAppendicesPanel.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave42OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 43 (Phase 62): ReportStoryboard 跨章口径实时对账条 + OfficeFileLibrary 跨章统计口径与图表数值一致性对账附录门禁
// ============================================================================

test('CI-FE-24 [123/188] 四大国奖样板全案实跑 buildCrossChapterConsistencyLedger：五载体 10 项指标 100% 零冲突闭合与 5 列三线表门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = consistencyLedgerMod.buildCrossChapterConsistencyLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    assert.equal(ledger.schema, 'CrossChapterConsistencyLedger/v1', `${domain}: schema 恒等`);
    assert.equal(ledger.edition, '第十七届');
    assert.equal(
      ledger.ledgerFileName,
      '08_全卷跨章统计口径与图表数值一致性对账单.md',
    );
    assert.equal(ledger.checkedCarrierCount, 5, `${domain}: 必须覆盖全部 5 类载体`);
    assert.equal(ledger.checkedMetricCount, 10, `${domain}: 必须覆盖全部 10 项核心指标`);
    assert.equal(ledger.passed, true, `${domain}: 四大旗舰全案必须 100% 零冲突通过 (${ledger.summaryText})`);
    assert.equal(ledger.consistencyPassed, true);
    assert.equal(ledger.conflictCount, 0);
    assert.deepEqual(ledger.conflicts, []);
    assert.equal(ledger.tableHeaders.length, 5, `${domain}: 标准对账三线表须为 5 列`);
    assert.equal(ledger.metricRows.length, 10, `${domain}: 标准对账三线表须为 10 行`);
    assert.equal(
      ledger.appendixSection.id,
      consistencyLedgerMod.CONSISTENCY_APPENDIX_SECTION_ID,
    );
    assert.equal(
      ledger.appendixSection.title,
      consistencyLedgerMod.CONSISTENCY_APPENDIX_TITLE,
    );
    assert.match(ledger.booktabsMarkdown, /\|\s*对账指标项\s*\|\s*权威基准锚点值/u);
  }
});

test('CI-FE-24 [124/188] 跨章样本分母前后打架精准拦截门禁：摘要有效样本量篡改冲突报红，合法预调查 n=48 零误报', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const mutated = structuredClone(pack.report);
  const abstractIdx = mutated.report.findIndex((s) => /摘要/u.test(s.title));
  assert.ok(abstractIdx >= 0, '样板须含摘要节');
  mutated.report[abstractIdx].body = `${mutated.report[abstractIdx].body}\n预调查有效 n = 48，正式保留有效总样本 n = 509。`;

  const ledger = consistencyLedgerMod.buildCrossChapterConsistencyLedger(
    mutated,
    pack.questionnaire ?? null,
  );
  assert.equal(ledger.passed, false, '摘要正式有效样本量与正本冲突时必须返回 passed=false');
  assert.ok(ledger.conflictCount >= 1);
  const formalConflict = ledger.conflicts.find((c) => c.metricId === 'formal_valid_n');
  assert.ok(formalConflict, '必须精准定位 formal_valid_n 样本分母冲突');
  assert.equal(formalConflict.conflictingCarrier, 'abstract');
  assert.match(formalConflict.observedValue, /509/u);
  assert.equal(
    ledger.conflicts.some((c) => c.metricId === 'pilot_sample_n'),
    false,
    '合法独立的预调查 n = 48 不得触发误报',
  );
});

test('CI-FE-24 [125/188] 10 页路演幻灯片统计拟合参数漂移精准拦截门禁：auditStoryboardSlideConsistency 捕获路演 R² 与 Cronbach α 偏差', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const cleanSummary = consistencyLedgerMod.auditStoryboardSlideConsistency(
    pack.report,
    undefined,
    pack.questionnaire ?? null,
  );
  assert.equal(cleanSummary.passed, true);
  assert.equal(cleanSummary.slideConflictCount, 0);
  assert.equal(cleanSummary.badgeLabel, '10 页路演与正本样本及参数零漂移');

  const driftedSlides = structuredClone(pack.report.slides);
  driftedSlides[3].body = `${driftedSlides[3].body}；总量表 Cronbach's α = 0.612，KMO = 0.541。`;
  driftedSlides[4].body = `${driftedSlides[4].body}；多元回归调整 R² = 0.918。`;

  const driftedSummary = consistencyLedgerMod.auditStoryboardSlideConsistency(
    pack.report,
    driftedSlides,
    pack.questionnaire ?? null,
  );
  assert.equal(driftedSummary.passed, false, '路演幻灯片参数漂移必须触发 passed=false');
  assert.ok(driftedSummary.slideConflictCount >= 2, '应捕获路演页多项参数冲突');
  assert.ok(
    driftedSummary.slideConflicts.some((c) => c.metricId === 'adjusted_r2'),
    '必须捕获路演页调整 R² 漂移',
  );
  assert.ok(
    driftedSummary.slideConflicts.some((c) => c.metricId === 'cronbach_alpha'),
    '必须捕获路演页 Cronbach α 漂移',
  );
});

test('CI-FE-24 [126/188] 核心显著性结论极性跨载体反转拦截门禁：正本正向关联 vs 路演负向抑制精准告警', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const mutated = structuredClone(pack.report);
  const bodyIdx = mutated.report.findIndex((s) => /实证|回归|归因|模型/u.test(s.title));
  const targetIdx = bodyIdx >= 0 ? bodyIdx : 2;
  const positiveClaim = '实证显示，服务可及感知与持续使用意愿呈显著正向关联。';
  mutated.report[targetIdx].body = `${mutated.report[targetIdx].body}\n${positiveClaim}`;
  if (Array.isArray(mutated.report[targetIdx].blocks)) {
    mutated.report[targetIdx].blocks.push({
      id: 'polarity-anchor-block',
      kind: 'paragraph',
      text: positiveClaim,
    });
  }
  mutated.slides[4].body = `${mutated.slides[4].body}。服务可及感知与持续使用意愿呈显著负向抑制。`;

  const ledger = consistencyLedgerMod.buildCrossChapterConsistencyLedger(
    mutated,
    pack.questionnaire ?? null,
  );
  assert.equal(ledger.passed, false, '跨载体极性反转必须触发拦截');
  const polConflict = ledger.conflicts.find((c) => c.metricId === 'primary_polarity');
  assert.ok(polConflict, '必须定位 primary_polarity 结论极性反转冲突');
  assert.equal(polConflict.conflictingCarrier, 'roadshow_slides');
});

test('CI-FE-24 [127/188] upsertCrossChapterConsistencyAppendix 幂等生成/更新、正卷 65 页预算零侵占与 benchmarkReport 100 分满贯门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;
  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);

  const once = consistencyLedgerMod.upsertCrossChapterConsistencyAppendix(
    pack.report,
    pack.questionnaire ?? null,
  );
  const twice = consistencyLedgerMod.upsertCrossChapterConsistencyAppendix(
    once,
    pack.questionnaire ?? null,
  );

  assert.equal(once.report.length, pack.report.report.length + 1, '首次写入应新增 1 节跨章对账附录');
  assert.equal(
    twice.report.length,
    once.report.length,
    '连续两次调用 upsertCrossChapterConsistencyAppendix 必须严格幂等，不重复追加章节',
  );
  const consistencySections = twice.report.filter(
    (s) => s.id === consistencyLedgerMod.CONSISTENCY_APPENDIX_SECTION_ID,
  );
  assert.equal(consistencySections.length, 1);
  assert.equal(
    consistencySections[0].title,
    '附录 全卷跨章统计口径与图表数值一致性对账表',
  );
  assert.equal(reportFormatMod.reportPart(consistencySections[0].title), 'appendix');

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '跨章对账附录必须归入独立附录卷，严禁挤占正本 65 页预算',
  );
  assert.equal(danglingReferences(twice).length, 0);
  assert.equal(benchmarkReport(twice).score, 100, '写入跨章对账附录后旗舰报告基准得分须保持 100 分满贯');
});

test('CI-FE-24 [128/188] 08_全卷跨章统计口径与图表数值一致性对账单学术文风纯度门禁：零违禁词、零禁用括号、零裸色值与零 p=0.000', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = consistencyLedgerMod.buildCrossChapterConsistencyLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    for (const textSample of [ledger.markdown, ledger.booktabsMarkdown, ledger.summaryText, ledger.statusLabel]) {
      assert.doesNotMatch(textSample, FORBIDDEN_BRACKETS_RE, `${domain}: 严禁包含禁用括号`);
      assert.doesNotMatch(textSample, RAW_HEX_COLOR_RE, `${domain}: 严禁包含裸十六进制色值`);
      assert.doesNotMatch(textSample, DUPLICATE_WORD_TYPO_RE, `${domain}: 严禁重字笔误`);
      assert.doesNotMatch(textSample, WAVE41_BANNED_JARGON_RE, `${domain}: 严禁残留工程黑话`);
      assert.doesNotMatch(
        textSample,
        /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu,
        `${domain}: 严禁出现 p=0.000`,
      );
    }
  }
});

test('CI-FE-24 [129/188] ReportStoryboard.tsx 首屏惰性边界：初始挂载展示跨章口径对账条且零加载 cross-chapter-consistency-ledger.ts', () => {
  const harness = createWave38StoryboardHarness({
    content: createEditorContent(),
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree = harness.render();
  assert.equal(
    harness.getConsistencyImportCount(),
    0,
    '未点击跨章口径核对按钮前严禁加载 cross-chapter-consistency-ledger.ts',
  );

  const strips = findVNodes(
    tree,
    (n) => n.props && n.props['data-testid'] === 'storyboard-consistency-strip',
  );
  assert.equal(strips.length, 1, 'ReportStoryboard 必须常驻挂载 [data-testid="storyboard-consistency-strip"]');
  assert.equal(strips[0].props['aria-label'], '10页路演与正本统计口径一致性对账条');
  assert.match(
    collectVNodeText(strips[0]),
    /Cronbach's α、KMO、调整 R² 零漂移/u,
    '未激活态须展示规范带空格统计符号概览说明',
  );
});

test('CI-FE-24 [130/188] ReportStoryboard.tsx 按需加载跨章对账实测：四大旗舰样板全部展示“零漂移”徽章与 10 项指标一致胶囊', async () => {
  const packs = await loadBenchmarkPacks();
  const harness = createWave38StoryboardHarness({
    content: packs[0].pack.report,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  const btn = findVNodes(tree0, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '核对路演与正本统计口径',
  );
  assert.ok(btn, '必须渲染“核对路演与正本统计口径”按钮');
  btn.props.onClick();
  await flushAsyncTasks();

  assert.equal(
    harness.getConsistencyImportCount(),
    1,
    '点击按钮后应按需动态加载一次 cross-chapter-consistency-ledger.ts',
  );

  for (const { domain, pack } of packs) {
    const treeScored = harness.render({
      content: pack.report,
      disabled: false,
      onApply: () => true,
      onClose: () => {},
    });
    const strip = findVNodes(
      treeScored,
      (n) => n.props && n.props['data-testid'] === 'storyboard-consistency-strip',
    )[0];
    assert.match(
      collectVNodeText(strip),
      /10 页路演与正本样本及参数零漂移 · 5 类载体 · 10 项核心统计指标/u,
      `${domain}: 必须显示 10 页路演与正本样本及参数零漂移`,
    );
    const metricPills = findVNodes(
      strip,
      (n) => n.props && typeof n.props['data-metric-id'] === 'string',
    );
    assert.equal(metricPills.length, 10, `${domain}: 必须渲染 10 个核心统计指标对账胶囊`);
    assert.ok(
      metricPills.every((p) => p.props['data-metric-passed'] === 'true'),
      `${domain}: 10 个指标胶囊全部应为 passed="true"`,
    );
  }
});

test('CI-FE-24 [131/188] ReportStoryboard.tsx 路演页数值漂移实时标红实测：自动渲染 role="alert" 跨章口径冲突明细与修复建议', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const conflictedContent = structuredClone(pack.report);
  conflictedContent.slides[2].body = `${conflictedContent.slides[2].body}；全样本 n = 412。`;
  conflictedContent.slides[4].body = `${conflictedContent.slides[4].body}；多元回归调整 R² = 0.945。`;

  const harness = createWave38StoryboardHarness({
    content: conflictedContent,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  findVNodes(tree0, (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '核对路演与正本统计口径')
    .props.onClick();
  await flushAsyncTasks();

  const tree1 = harness.render();
  const strip = findVNodes(
    tree1,
    (n) => n.props && n.props['data-testid'] === 'storyboard-consistency-strip',
  )[0];
  assert.match(collectVNodeText(strip), /检出路演\/跨章口径偏差/u);

  const failedPills = findVNodes(
    strip,
    (n) => n.props && n.props['data-metric-passed'] === 'false',
  );
  assert.ok(failedPills.length >= 2, '样本分母与调整 R² 胶囊均须标记 data-metric-passed="false"');

  const alertBoxes = findVNodes(
    strip,
    (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '跨章口径冲突明细',
  );
  assert.equal(alertBoxes.length, 1, '存在冲突时必须渲染 role="alert" 冲突定位明细框');
  assert.match(collectVNodeText(alertBoxes[0]), /建议修复：/u);
});

test('CI-FE-24 [132/188] ReportStoryboard.tsx 路演草案预览 slidesOverride 实时重算实测：原稿冲突标红后生成标准 10 页预览即刻恢复零漂移', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const conflictedContent = structuredClone(pack.report);
  conflictedContent.slides[4].body = `${conflictedContent.slides[4].body}；多元回归调整 R² = 0.961。`;

  const harness = createWave38StoryboardHarness({
    content: conflictedContent,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const tree0 = harness.render();
  // 切换为 replace 模式并激活跨章对账
  const modeSelect = findVNodes(
    tree0,
    (n) => n.tag === 'select' && n.props && n.props['aria-label'] === '分镜写入方式',
  )[0];
  modeSelect.props.onChange({ target: { value: 'replace' } });

  findVNodes(harness.render(), (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '核对路演与正本统计口径')
    .props.onClick();
  await flushAsyncTasks();

  const stripBefore = findVNodes(
    harness.render(),
    (n) => n.props && n.props['data-testid'] === 'storyboard-consistency-strip',
  )[0];
  assert.match(collectVNodeText(stripBefore), /检出路演\/跨章口径偏差/u, '生成新草案前应检出旧幻灯片 R² 冲突');

  // 点击生成 10 页标准路演草案预览，consistencyCheck 自动通过 slidesOverride 对账新预览页
  findVNodes(harness.render(), (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '生成 10 页标准路演草案预览')
    .props.onClick();

  const stripAfter = findVNodes(
    harness.render(),
    (n) => n.props && n.props['data-testid'] === 'storyboard-consistency-strip',
  )[0];
  assert.match(
    collectVNodeText(stripAfter),
    /10 页路演与正本样本及参数零漂移/u,
    '切换至同源锻造的 10 页标准路演草案预览后应立即实时恢复零漂移全绿',
  );
});

test('CI-FE-24 [133/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载跨章对账折叠区与第 08 件复选框且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(
        standaloneHarness.getConsistencyImportCount(),
        0,
        '无参挂载初始严禁加载 cross-chapter-consistency-ledger.ts',
      );
      assert.equal(
        boundHarness.getConsistencyImportCount(),
        0,
        '绑定草稿初始严禁加载 cross-chapter-consistency-ledger.ts',
      );

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const panels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
        );
        assert.equal(panels.length, 1, `${modeLabel}: 必须挂载 [data-testid="office-consistency-ledger-panel"]`);
        assert.equal(panels[0].props['aria-label'], '附录 全卷跨章统计口径与图表数值一致性对账表');
        const checkboxes = findVNodes(
          panels[0],
          (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
        );
        assert.equal(checkboxes.length, 1, `${modeLabel}: 必须提供第 08 件入卷复选框`);
        assert.equal(checkboxes[0].props.checked, false, `${modeLabel}: includeConsistencyLedger 默认须为 false`);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [134/188] OfficeFileLibrary.tsx 交互实测：点击生成全卷跨章一致性对账表预览渲染 5 列 × 10 行标准三线表并支持剪贴板复制', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
      )[0];

      const previewBtn = findVNodes(panel0, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '生成全卷跨章一致性对账表预览',
      );
      assert.ok(previewBtn && !previewBtn.props.disabled, '跨章对账预览按钮必须可点击');
      previewBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getConsistencyImportCount(), 1, '点击后应动态加载一次 cross-chapter-consistency-ledger.ts');
      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
      )[0];
      const tables = findVNodes(
        panel1,
        (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '全卷跨章统计口径与图表数值一致性标准三线表',
      );
      assert.equal(tables.length, 1, '展开预览必须渲染 5 列标准学术三线表');
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'th').length, 5, '表头须为 5 列');
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'tbody')[0].children.length, 10, '表体须为 10 行指标');

      const copyBtn = findVNodes(panel1, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '复制跨章一致性对账单（.md）',
      );
      copyBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1, '点击复制按钮必须向剪贴板写入对账单 Markdown');
      assert.match(copiedTexts[0], /全卷跨章统计口径/u);
      assert.match(
        collectVNodeText(harness.render()),
        /已复制《08_全卷跨章统计口径与图表数值一致性对账单\.md》全文/u,
      );
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [135/188] OfficeFileLibrary.tsx 点击“一键生成/更新跨章对账附录节”双通道实测：支持 onUpdateContent 同步回调与无参云端 PUT /api/drafts/:id 持久化', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  // 通道 A：绑定草稿 + onUpdateContent 回调（含冲突拒绝与正常写入）
  let updatedContent = null;
  let allowUpdate = false;
  await withMockedOfficeApi(null, async () => {
    const harnessA = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent: (next) => {
        if (!allowUpdate) return false;
        updatedContent = next;
        return true;
      },
    });
    try {
      harnessA.render();
      await flushAsyncTasks();
      const getAppendBtn = () =>
        findVNodes(
          findVNodes(
            harnessA.render(),
            (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
          )[0],
          (n) => n.tag === 'button',
        ).find((b) => collectVNodeText(b).trim() === '一键生成/更新跨章对账附录节');

      // 1) onUpdateContent 返回 false 时应给出明确告警且不丢失状态
      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.equal(updatedContent, null);
      assert.match(collectVNodeText(harnessA.render()), /暂不可写入/u);

      // 2) onUpdateContent 返回 true 时应成功写入 appendix-cross-chapter-consistency
      allowUpdate = true;
      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.ok(updatedContent, 'onUpdateContent 应收到更新后的 EditorContent');
      assert.ok(
        updatedContent.report.some(
          (s) => s.id === consistencyLedgerMod.CONSISTENCY_APPENDIX_SECTION_ID,
        ),
        '更新后报告必须包含 appendix-cross-chapter-consistency 独立附录节',
      );
      assert.match(
        collectVNodeText(harnessA.render()),
        /附录 全卷跨章统计口径与图表数值一致性对账表.*appendix-cross-chapter-consistency/u,
      );
    } finally {
      harnessA.unmount();
    }
  });

  // 通道 B：无参模式自动拉取 GET /api/drafts 并 PUT /api/drafts/:id 持久化
  const savedPutPayloads = [];
  const draftId = '33333333-3333-4333-8333-333333333333';
  await withMockedOfficeApi(
    async (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: '2026-11-27T12:00:00Z' }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: '2026-11-27T12:00:00Z',
            },
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'PUT') {
        savedPutPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harnessB = createWave39OfficeFileLibraryHarness();
      try {
        harnessB.render();
        await flushAsyncTasks();
        const panel = findVNodes(
          harnessB.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
        )[0];
        const appendBtn = findVNodes(panel, (n) => n.tag === 'button').find(
          (b) => collectVNodeText(b).trim() === '一键生成/更新跨章对账附录节',
        );
        appendBtn.props.onClick();
        await flushAsyncTasks(10);

        assert.equal(savedPutPayloads.length, 1, '无参模式必须发起 PUT /api/drafts/:id 请求保存');
        assert.ok(
          savedPutPayloads[0].content.report.some(
            (s) => s.id === consistencyLedgerMod.CONSISTENCY_APPENDIX_SECTION_ID,
          ),
          'PUT 请求体必须包含 appendix-cross-chapter-consistency 章节',
        );
      } finally {
        harnessB.unmount();
      }
    },
  );
});

test('CI-FE-24 [136/188] OfficeFileLibrary.tsx 跨载体冲突草稿预览实测：自动渲染 role="alert" 跨载体数值冲突清单', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const conflicted = structuredClone(pack.report);
  conflicted.slides[4].body = `${conflicted.slides[4].body}；多元回归调整 R² = 0.934。`;

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: conflicted,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
      )[0];
      findVNodes(panel0, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '生成全卷跨章一致性对账表预览')
        .props.onClick();
      await flushAsyncTasks();

      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
      )[0];
      const alerts = findVNodes(
        panel1,
        (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '跨载体数值冲突清单',
      );
      assert.equal(alerts.length, 1, '检出冲突时必须在折叠面板内渲染跨载体数值冲突清单');
      assert.match(collectVNodeText(alerts[0]), /0\.934.*建议修复/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [137/188] OfficeFileLibrary.tsx 单独勾选 includeConsistencyLedger=true 端到端实测：自动将第 08 件跨章一致性对账单打入 ZIP', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-consistency-ledger-panel',
      )[0];
      const checkbox = findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0];
      checkbox.props.onChange({ target: { checked: true } });

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(rec.optionsArg.includeConsistencyLedger, true);
      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, false);
      assert.equal(rec.optionsArg.includeComplianceLedger, false);
      assert.ok(rec.result.files.consistencyLedgerMd, 'ZIP 构建结果必须包含第 08 件 consistencyLedgerMd');
      assert.equal(
        rec.result.files.consistencyLedgerMd.filename,
        '08_全卷跨章统计口径与图表数值一致性对账单.md',
      );
      assert.equal(rec.result.manifest.consistencyCheck.passed, true);
      assert.match(
        collectVNodeText(harness.render()),
        /已附带全卷跨章统计口径与图表数值一致性对账单/u,
      );
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [138/188] OfficeFileLibrary.tsx 同时勾选第 05 件演练预案、第 06 件合规台账与第 08 件跨章对账单联合打包端到端门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      for (const testId of [
        'office-defense-rehearsal-panel',
        'office-compliance-ledger-panel',
        'office-consistency-ledger-panel',
      ]) {
        const panel = findVNodes(
          harness.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === testId,
        )[0];
        findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
          target: { checked: true },
        });
      }

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, true);
      assert.equal(rec.optionsArg.includeComplianceLedger, true);
      assert.equal(rec.optionsArg.includeConsistencyLedger, true);
      assert.equal(rec.result.manifest.files.length, 7, '开启三项附加材料后 manifest.files 须完整登记 7 件材料');
      assert.ok(rec.result.files.defenseRehearsalMd);
      assert.ok(rec.result.files.complianceLedgerMd);
      assert.ok(rec.result.files.consistencyLedgerMd);
      assert.ok(
        rec.result.manifest.files.some(
          (f) => f.filename === consistencyLedgerMod.CONSISTENCY_LEDGER_FILENAME,
        ),
      );
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [139/188] ReportStoryboard.tsx 首屏零包冲击 AST 门禁：defense-rehearsal-simulator 与 cross-chapter-consistency-ledger 全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/ReportStoryboard.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('ReportStoryboard.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of ['defense-rehearsal-simulator', 'cross-chapter-consistency-ledger']) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `ReportStoryboard.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `ReportStoryboard.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [140/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：六大参赛交付与附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'cross-chapter-consistency-ledger',
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'defense-rehearsal-simulator',
    'executive-policy-brief',
    'competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `OfficeFileLibrary.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [141/188] ReportStoryboard.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、表单控件无障碍命名、零空 testid 与零违禁词 AST 门禁', () => {
  const targets = [
    ['ReportStoryboard.tsx', '../components/editors/ReportStoryboard.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含任何禁用工程黑话`);
    assert.doesNotMatch(src, /data-testid\s*=\s*(?:""|''|\{\s*(?:""|'')\s*\})/u, `${label} 严禁出现空字符串 data-testid=""`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [142/188] Wave 43 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定 142 项总锁', () => {
  const wave43OwnedFiles = [
    '../components/editors/ReportStoryboard.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave43OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 44 (Phase 63): BenchmarkPanel 正本 65 页篇幅与密度精算条 + OfficeFileLibrary 第 09 件精算单与独立附录门禁
// ============================================================================

test('CI-FE-24 [143/188] 四大国奖样板全案实跑 buildPageBudgetAndDensityPlan：正本 <= 65 页、核心实证 >= 42%、绪论 <= 16% 与零连表无述门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const plan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(
      pack.report,
      pack.questionnaire ?? null,
    );
    assert.equal(plan.schema, 'PageBudgetPlanner/v1', `${domain}: schema 恒等`);
    assert.equal(plan.edition, '第十七届');
    assert.equal(plan.plannerFileName, '09_正本65页篇幅配比与图表密度精算单.md');
    assert.equal(plan.mainPageLimit, 65);
    assert.equal(plan.withinPageLimit, true, `${domain}: 正本必须严控 <= 65 页`);
    assert.equal(plan.hasSafetyMargin, true, `${domain}: 安全余量必须 >= 2 页`);
    assert.ok(plan.safetyMarginPages >= 2, `${domain}: safetyMarginPages >= 2`);
    assert.ok(
      plan.empiricalCoreSharePct >= 42,
      `${domain}: 核心实证与诊断占比须 >= 42%，实得 ${plan.empiricalCoreSharePct}`,
    );
    assert.ok(
      plan.introSharePct <= 16,
      `${domain}: 绪论与文献占比须 <= 16%，实得 ${plan.introSharePct}`,
    );
    assert.equal(plan.consecutiveBareTableSectionCount, 0, `${domain}: 零连表无述`);
    assert.equal(plan.pureTextWallSectionCount, 0, `${domain}: 零纯文疲劳墙`);
    assert.equal(plan.passed, true, `${domain}: 旗舰全案必须黄金配比达标 (${plan.summaryText})`);
    assert.equal(plan.pillars.length, 6, `${domain}: 必须覆盖六大结构板块`);
    assert.equal(plan.tableHeaders.length, 6, `${domain}: 标准三线表须为 6 列`);
    assert.equal(plan.appendixSection.id, 'appendix-page-budget-density');
    assert.equal(plan.appendixSection.title, '附录 正本篇幅配比与图表密度核验台账');
  }
});

test('CI-FE-24 [144/188] 正本总页数逼近或突破 65 页红线精准触发 safety_margin_tight 与 main_page_limit_exceeded 分级预警门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const basePlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(pack.report);

  // 将 mainPageLimit 设为刚好余量 1 页，触发 safety_margin_tight
  const tightPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(pack.report, {
    mainPageLimit: basePlan.mainEstimatedPages + 1,
  });
  assert.equal(tightPlan.withinPageLimit, true);
  assert.equal(tightPlan.hasSafetyMargin, false);
  assert.equal(tightPlan.passed, false);
  assert.ok(
    tightPlan.warnings.some((w) => w.code === 'safety_margin_tight'),
    '安全余量不足 2 页必须触发 safety_margin_tight 预警',
  );

  // 将 mainPageLimit 设为低于正本页数，触发 main_page_limit_exceeded
  const exceededPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(pack.report, {
    mainPageLimit: basePlan.mainEstimatedPages - 3,
  });
  assert.equal(exceededPlan.withinPageLimit, false);
  assert.equal(exceededPlan.passed, false);
  assert.ok(
    exceededPlan.warnings.some((w) => w.code === 'main_page_limit_exceeded'),
    '突破正本页数红线必须触发 main_page_limit_exceeded 错误预警',
  );
  assert.match(exceededPlan.statusLabel, /正本超限预警/u);
});

test('CI-FE-24 [145/188] 正本结构“头重脚轻”（绪论 > 16%）与“核心实证偏薄”（实证 < 42%）双向失衡拦截门禁', () => {
  const bloatedIntro = '宏观行业背景、政策演进脉络与泛泛文献罗列评述，缺乏针对调查问题的收敛聚焦。'.repeat(70);
  const thinEmpirical = '样本平均满意度较高，回归结果显著。'.repeat(12);
  const imbalancedContent = {
    ...createEditorContent(),
    title: '失衡结构测试稿',
    report: [
      { id: 's-abs', title: '摘要', body: '本研究开展问卷调查并汇总基本结论。'.repeat(18) },
      {
        id: 's-intro',
        title: '第一章 绪论与文献综述',
        body: bloatedIntro,
        blocks: [{ id: 'c-intro', kind: 'chart', text: '图 1 行业规模示意' }],
      },
      {
        id: 's-design',
        title: '第二章 调查方案与抽样设计',
        body: '采用分层随机抽样开展实地调查。'.repeat(25),
        blocks: [{ id: 't-design', kind: 'table', text: '表 1 抽样分配表' }],
      },
      {
        id: 's-emp',
        title: '第三章 实证回归分析',
        body: thinEmpirical,
        blocks: [{ id: 't-emp', kind: 'table', text: '表 2 回归系数表' }],
      },
      {
        id: 's-act',
        title: '第四章 对策建议与研究结论',
        body: '提出分阶段服务优化与制度建设建议。'.repeat(25),
      },
    ],
  };

  const plan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(imbalancedContent);
  assert.equal(plan.allocationEvaluated, true);
  assert.equal(plan.allocationBalanced, false);
  assert.equal(plan.passed, false);
  assert.ok(plan.introSharePct > 16);
  assert.ok(plan.empiricalCoreSharePct < 42);
  assert.ok(plan.warnings.some((w) => w.code === 'intro_front_heavy'), '必须拦截绪论头重脚轻');
  assert.ok(plan.warnings.some((w) => w.code === 'empirical_core_starved'), '必须拦截核心实证偏薄');
});

test('CI-FE-24 [146/188] 单节连续排布 >= 3 张裸表零文字解读（堆表无述 consecutive_bare_tables）精准拦截与穿插解读豁免门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const stackedDraft = structuredClone(pack.report);
  const targetSec = stackedDraft.report.find((s) => /实证|描述|检验/u.test(s.title)) ?? stackedDraft.report[4];
  targetSec.blocks = [
    { id: 'tb-1', kind: 'table', text: '表 A 样本性别频数分布' },
    { id: 'tb-2', kind: 'table', text: '表 B 样本年龄频数分布' },
    { id: 'tb-3', kind: 'table', text: '表 C 样本受教育程度频数分布' },
  ];

  const badPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(stackedDraft);
  assert.equal(badPlan.densityBalanced, false);
  assert.equal(badPlan.passed, false);
  assert.ok(badPlan.consecutiveBareTableSectionCount >= 1);
  assert.ok(badPlan.warnings.some((w) => w.code === 'consecutive_bare_tables'));

  // 在表间穿插 >= 12 字学术解读段落后，连表无述预警立即解除
  targetSec.blocks = [
    { id: 'tb-1', kind: 'table', text: '表 A 样本性别频数分布' },
    { id: 'p-mid', kind: 'paragraph', text: '上述交叉分布表明不同性别受访群体在高频助餐需求上呈现结构性分化特征。' },
    { id: 'tb-2', kind: 'table', text: '表 B 样本年龄频数分布' },
    { id: 'tb-3', kind: 'table', text: '表 C 样本受教育程度频数分布' },
  ];
  const fixedPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(stackedDraft);
  assert.equal(fixedPlan.consecutiveBareTableSectionCount, 0, '穿插规范文字解读后零误报');
});

test('CI-FE-24 [147/188] 单节超长纯文字无图表疲劳墙（>= 2,800 字 pure_text_wall）精准拦截与配套图表豁免门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const textWallDraft = structuredClone(pack.report);
  const longProse = '本节展开大篇幅纯文字描述性分析与政策制度梳理而未配置任何统计图表或模型公式。'.repeat(85);
  textWallDraft.report.splice(4, 0, {
    id: 'sec-pure-wall',
    title: '（九）长篇纯文字专题讨论',
    body: longProse,
    blocks: [],
  });

  const wallPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(textWallDraft);
  assert.equal(wallPlan.densityBalanced, false);
  assert.ok(wallPlan.pureTextWallSectionCount >= 1);
  assert.ok(wallPlan.warnings.some((w) => w.code === 'pure_text_wall'));

  // 补充一张三线表或统计图后，纯文墙告警立即解除
  textWallDraft.report[4].blocks = [{ id: 'tbl-rescue', kind: 'table', text: '表 9 关键指标对比三线表' }];
  const rescuedPlan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(textWallDraft);
  assert.equal(rescuedPlan.pureTextWallSectionCount, 0, '补充三线表后纯文字墙预警即刻解除');
});

test('CI-FE-24 [148/188] upsertPageBudgetDensityAppendix 幂等生成/更新、正卷 65 页预算零侵占与 benchmarkReport 100 分满贯门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;
  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);

  const once = pageBudgetPlannerMod.upsertPageBudgetDensityAppendix(
    pack.report,
    pack.questionnaire ?? null,
  );
  const twice = pageBudgetPlannerMod.upsertPageBudgetDensityAppendix(
    once,
    pack.questionnaire ?? null,
  );

  assert.equal(once.report.length, pack.report.report.length + 1, '首次写入应新增 1 节篇幅密度核验附录');
  assert.equal(twice.report.length, once.report.length, '重复调用必须原地幂等更新');
  const added = twice.report.filter(
    (s) => s.id === pageBudgetPlannerMod.PAGE_BUDGET_APPENDIX_SECTION_ID,
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].title, '附录 正本篇幅配比与图表密度核验台账');
  assert.equal(reportFormatMod.reportPart(added[0].title), 'appendix');

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '写入篇幅配比核验附录绝不侵占正本 65 页预算',
  );
  assert.equal(danglingReferences(twice).length, 0);
  assert.equal(benchmarkReport(twice).score, 100, '写入篇幅密度附录后旗舰全案基准得分须保持 100 分满贯');
});

test('CI-FE-24 [149/188] 09_正本65页篇幅配比与图表密度精算单学术文风纯度门禁：零违禁词、零禁用括号、零裸色值与零 p=0.000', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const plan = pageBudgetPlannerMod.buildPageBudgetAndDensityPlan(
      pack.report,
      pack.questionnaire ?? null,
    );
    for (const sample of [plan.markdown, plan.booktabsMarkdown, plan.summaryText, plan.statusLabel]) {
      assert.doesNotMatch(sample, FORBIDDEN_BRACKETS_RE, `${domain}: 严禁禁用括号`);
      assert.doesNotMatch(sample, RAW_HEX_COLOR_RE, `${domain}: 严禁裸十六进制色值`);
      assert.doesNotMatch(sample, DUPLICATE_WORD_TYPO_RE, `${domain}: 严禁重字笔误`);
      assert.doesNotMatch(sample, WAVE41_BANNED_JARGON_RE, `${domain}: 严禁禁用技术黑话`);
      assert.doesNotMatch(sample, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu, `${domain}: 严禁 p=0.000`);
    }
  }
});

test('CI-FE-24 [150/188] EDITION17_PAGE_BUDGET_STATIC_PILLARS 跨模块同构门禁：与 PAGE_BUDGET_PILLAR_IDS 六大板块 1:1 严格对齐', () => {
  const benchHarness = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });
  const { EDITION17_PAGE_BUDGET_STATIC_PILLARS } = benchHarness.exports;
  assert.equal(EDITION17_PAGE_BUDGET_STATIC_PILLARS.length, 6);
  assert.deepEqual(
    EDITION17_PAGE_BUDGET_STATIC_PILLARS.map((p) => p.id),
    [...pageBudgetPlannerMod.PAGE_BUDGET_PILLAR_IDS],
    'BenchmarkPanel 静态六大板块顺序必须与 page-budget-and-density-planner.ts 严格同构',
  );
});

test('CI-FE-24 [151/188] BenchmarkPanel.tsx 首屏惰性边界：初始挂载展示 65 页版心精算条静态概览且零加载 page-budget-and-density-planner.ts', () => {
  const harness = createWave38BenchmarkPanelHarness({
    content: createEditorContent(),
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const tree = harness.render();
  assert.equal(
    harness.getPageBudgetImportCount(),
    0,
    '未点击精算按钮前严禁加载 page-budget-and-density-planner.ts',
  );

  const strips = findVNodes(
    tree,
    (n) => n.props && n.props['data-testid'] === 'benchmark-page-budget-strip',
  );
  assert.equal(strips.length, 1, 'BenchmarkPanel 必须常驻挂载 [data-testid="benchmark-page-budget-strip"]');
  assert.equal(strips[0].props['aria-label'], '正本65页篇幅配比与图表密度精算条');

  const staticGrid = findVNodes(
    strips[0],
    (n) => n.props && n.props['aria-label'] === '六大板块黄金配比静态概览',
  );
  assert.equal(staticGrid.length, 1);
  assert.match(collectVNodeText(staticGrid[0]), /<= 16%.*>= 42%/u);
});

test('CI-FE-24 [152/188] BenchmarkPanel.tsx 按需加载精算国奖样板全案：四大旗舰样板全部展示“黄金配比达标”与 6 大板块 optimal 卡片', async () => {
  const packs = await loadBenchmarkPacks();
  const harness = createWave38BenchmarkPanelHarness({
    content: packs[0].pack.report,
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  const tree0 = harness.render();
  const launchBtn = findVNodes(tree0, (n) => n.tag === 'button').find(
    (b) => collectVNodeText(b).trim() === '精算 65 页篇幅配比与图表密度',
  );
  assert.ok(launchBtn, '必须提供“精算 65 页篇幅配比与图表密度”按钮');
  launchBtn.props.onClick();
  await flushAsyncTasks();

  assert.equal(harness.getPageBudgetImportCount(), 1, '点击后应动态加载一次 page-budget-and-density-planner.ts');

  for (const { domain, pack } of packs) {
    const scoredTree = harness.render({
      content: pack.report,
      onInsert: () => {},
      onApplyBlueprint: () => {},
      onOpenFindings: () => {},
    });
    const strip = findVNodes(
      scoredTree,
      (n) => n.props && n.props['data-testid'] === 'benchmark-page-budget-strip',
    )[0];
    assert.match(
      collectVNodeText(strip),
      /黄金配比达标/u,
      `${domain}: 旗舰全案必须显示黄金配比达标`,
    );
    const pillarCards = findVNodes(
      strip,
      (n) => n.props && typeof n.props['data-pillar-id'] === 'string',
    );
    assert.equal(pillarCards.length, 6, `${domain}: 必须渲染六大板块配比卡片`);
    assert.ok(
      pillarCards.every((c) => c.props['data-pillar-status'] === 'optimal'),
      `${domain}: 六大板块状态全部应为 optimal`,
    );
  }
});

test('CI-FE-24 [153/188] BenchmarkPanel.tsx 连排裸表无述草稿实时标红实测：自动渲染 role="alert" 篇幅配比与图文密度整改预警', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const stackedDraft = structuredClone(pack.report);
  stackedDraft.report[4].blocks = [
    { id: 't1', kind: 'table', text: '表 1 统计分布' },
    { id: 't2', kind: 'table', text: '表 2 交叉检验' },
    { id: 't3', kind: 'table', text: '表 3 亚组对比' },
  ];

  const harness = createWave38BenchmarkPanelHarness({
    content: stackedDraft,
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  findVNodes(harness.render(), (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '精算 65 页篇幅配比与图表密度')
    .props.onClick();
  await flushAsyncTasks();

  const strip = findVNodes(
    harness.render(),
    (n) => n.props && n.props['data-testid'] === 'benchmark-page-budget-strip',
  )[0];
  const alerts = findVNodes(
    strip,
    (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '篇幅配比与图文密度整改预警',
  );
  assert.equal(alerts.length, 1, '检出连表无述时必须渲染 role="alert" 整改预警框');
  assert.match(collectVNodeText(alerts[0]), /调优建议/u);
});

test('CI-FE-24 [154/188] BenchmarkPanel.tsx 100 分制仿真评审单与 65 页版心精算条双引擎独立按需激活协同门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave38BenchmarkPanelHarness({
    content: pack.report,
    onInsert: () => {},
    onApplyBlueprint: () => {},
    onOpenFindings: () => {},
  });

  // 仅激活版心精算条时，不触发 100 分制仿真评审模块加载
  findVNodes(harness.render(), (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '精算 65 页篇幅配比与图表密度')
    .props.onClick();
  await flushAsyncTasks();
  assert.equal(harness.getPageBudgetImportCount(), 1);
  assert.equal(harness.getScorerImportCount(), 0, '激活版心精算不得附带加载仿真评审模块');

  // 再激活 100 分制仿真评审，双卡同屏共存全绿
  findVNodes(harness.render(), (n) => n.tag === 'button')
    .find((b) => collectVNodeText(b).trim() === '运行 100 分制仿真评审')
    .props.onClick();
  await flushAsyncTasks();
  assert.equal(harness.getScorerImportCount(), 1);
  const fullText = collectVNodeText(harness.render());
  assert.match(fullText, /国一冲冠基准/u);
  assert.match(fullText, /黄金配比达标/u);
});

test('CI-FE-24 [155/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载第 09 件精算折叠区与复选框且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(
        standaloneHarness.getPageBudgetImportCount(),
        0,
        '无参挂载初始严禁加载 page-budget-and-density-planner.ts',
      );
      assert.equal(
        boundHarness.getPageBudgetImportCount(),
        0,
        '绑定草稿初始严禁加载 page-budget-and-density-planner.ts',
      );

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const panels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
        );
        assert.equal(panels.length, 1, `${modeLabel}: 必须挂载 [data-testid="office-page-budget-panel"]`);
        assert.equal(panels[0].props['aria-label'], '附录 正本篇幅配比与图表密度核验台账');
        const checkboxes = findVNodes(
          panels[0],
          (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
        );
        assert.equal(checkboxes.length, 1, `${modeLabel}: 必须提供第 09 件入卷复选框`);
        assert.equal(checkboxes[0].props.checked, false, `${modeLabel}: includePageBudgetPlanner 默认须为 false`);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [156/188] OfficeFileLibrary.tsx 交互实测：点击生成正本 65 页篇幅与密度精算预览渲染 6 列 × 6 行标准三线表并支持剪贴板复制', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
      )[0];

      const previewBtn = findVNodes(panel0, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '生成正本 65 页篇幅与密度精算预览',
      );
      assert.ok(previewBtn && !previewBtn.props.disabled, '篇幅与密度精算预览按钮必须可点击');
      previewBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getPageBudgetImportCount(), 1, '点击后应动态加载一次 page-budget-and-density-planner.ts');
      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
      )[0];
      const tables = findVNodes(
        panel1,
        (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '正本六大板块篇幅配比与图表密度标准三线表',
      );
      assert.equal(tables.length, 1, '展开预览必须渲染 6 列标准学术三线表');
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'th').length, 6, '表头须为 6 列');
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'tbody')[0].children.length, 6, '表体须为六大板块 6 行');

      const copyBtn = findVNodes(panel1, (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '复制篇幅与密度精算单（.md）',
      );
      copyBtn.props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1);
      assert.match(copiedTexts[0], /正本.*65.*页|篇幅配比/u);
      assert.match(
        collectVNodeText(harness.render()),
        /已复制《09_正本65页篇幅配比与图表密度精算单\.md》全文/u,
      );
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [157/188] OfficeFileLibrary.tsx 点击“一键生成/更新篇幅密度附录节”双通道实测：支持 onUpdateContent 同步回调与无参云端 PUT /api/drafts/:id 持久化', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let updatedContent = null;
  let allowUpdate = false;
  await withMockedOfficeApi(null, async () => {
    const harnessA = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent: (next) => {
        if (!allowUpdate) return false;
        updatedContent = next;
        return true;
      },
    });
    try {
      harnessA.render();
      await flushAsyncTasks();
      const getAppendBtn = () =>
        findVNodes(
          findVNodes(
            harnessA.render(),
            (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
          )[0],
          (n) => n.tag === 'button',
        ).find((b) => collectVNodeText(b).trim() === '一键生成/更新篇幅密度附录节');

      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.equal(updatedContent, null);
      assert.match(collectVNodeText(harnessA.render()), /暂不可写入/u);

      allowUpdate = true;
      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.ok(updatedContent);
      assert.ok(
        updatedContent.report.some(
          (s) => s.id === pageBudgetPlannerMod.PAGE_BUDGET_APPENDIX_SECTION_ID,
        ),
        '更新后报告必须包含 appendix-page-budget-density 独立附录节',
      );
      assert.match(
        collectVNodeText(harnessA.render()),
        /附录 正本篇幅配比与图表密度核验台账.*appendix-page-budget-density/u,
      );
    } finally {
      harnessA.unmount();
    }
  });

  const savedPutPayloads = [];
  const draftId = '44444444-4444-4444-8444-444444444444';
  await withMockedOfficeApi(
    async (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: '2026-11-27T12:00:00Z' }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: '2026-11-27T12:00:00Z',
            },
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'PUT') {
        savedPutPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harnessB = createWave39OfficeFileLibraryHarness();
      try {
        harnessB.render();
        await flushAsyncTasks();
        const panel = findVNodes(
          harnessB.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
        )[0];
        findVNodes(panel, (n) => n.tag === 'button')
          .find((b) => collectVNodeText(b).trim() === '一键生成/更新篇幅密度附录节')
          .props.onClick();
        await flushAsyncTasks(10);

        assert.equal(savedPutPayloads.length, 1, '无参模式必须发起 PUT /api/drafts/:id 持久化');
        assert.ok(
          savedPutPayloads[0].content.report.some(
            (s) => s.id === pageBudgetPlannerMod.PAGE_BUDGET_APPENDIX_SECTION_ID,
          ),
        );
      } finally {
        harnessB.unmount();
      }
    },
  );
});

test('CI-FE-24 [158/188] OfficeFileLibrary.tsx 连排裸表无述草稿预览实测：自动渲染 role="alert" 篇幅配比与密度预警清单', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const stacked = structuredClone(pack.report);
  stacked.report[4].blocks = [
    { id: 'b1', kind: 'table', text: '表 1' },
    { id: 'b2', kind: 'table', text: '表 2' },
    { id: 'b3', kind: 'table', text: '表 3' },
  ];

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: stacked,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
      )[0];
      findVNodes(panel0, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '生成正本 65 页篇幅与密度精算预览')
        .props.onClick();
      await flushAsyncTasks();

      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
      )[0];
      const alerts = findVNodes(
        panel1,
        (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '篇幅配比与密度预警清单',
      );
      assert.equal(alerts.length, 1, '检出密度问题时必须渲染篇幅配比与密度预警清单');
      assert.match(collectVNodeText(alerts[0]), /调优建议/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [159/188] OfficeFileLibrary.tsx 单独勾选 includePageBudgetPlanner=true 端到端实测：自动将第 09 件精算单打入 ZIP', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-page-budget-panel',
      )[0];
      findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
        target: { checked: true },
      });

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(rec.optionsArg.includePageBudgetPlanner, true);
      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, false);
      assert.equal(rec.optionsArg.includeComplianceLedger, false);
      assert.equal(rec.optionsArg.includeConsistencyLedger, false);
      assert.ok(rec.result.files.pageBudgetPlannerMd, 'ZIP 构建结果必须包含第 09 件 pageBudgetPlannerMd');
      assert.equal(
        rec.result.files.pageBudgetPlannerMd.filename,
        '09_正本65页篇幅配比与图表密度精算单.md',
      );
      assert.equal(rec.result.manifest.pageBudgetCheck.passed, true);
      assert.match(
        collectVNodeText(harness.render()),
        /已附带正本 65 页篇幅配比与图表密度精算单/u,
      );
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [160/188] OfficeFileLibrary.tsx 同时勾选第 05 件、第 06 件、第 08 件与第 09 件满配 8 件材料联合打包端到端门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      for (const testId of [
        'office-defense-rehearsal-panel',
        'office-compliance-ledger-panel',
        'office-consistency-ledger-panel',
        'office-page-budget-panel',
      ]) {
        const panel = findVNodes(
          harness.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === testId,
        )[0];
        findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
          target: { checked: true },
        });
      }

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, true);
      assert.equal(rec.optionsArg.includeComplianceLedger, true);
      assert.equal(rec.optionsArg.includeConsistencyLedger, true);
      assert.equal(rec.optionsArg.includePageBudgetPlanner, true);
      assert.equal(rec.result.manifest.files.length, 8, '开启四项附加材料后 manifest.files 须完整登记 8 件材料');
      assert.ok(rec.result.files.defenseRehearsalMd);
      assert.ok(rec.result.files.complianceLedgerMd);
      assert.ok(rec.result.files.consistencyLedgerMd);
      assert.ok(rec.result.files.pageBudgetPlannerMd);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [161/188] BenchmarkPanel.tsx 首屏零包冲击 AST 门禁：national-jury-rubric-scorer 与 page-budget-and-density-planner 全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/BenchmarkPanel.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('BenchmarkPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of ['national-jury-rubric-scorer', 'page-budget-and-density-planner']) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `BenchmarkPanel.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `BenchmarkPanel.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [162/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：七大参赛交付与附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'page-budget-and-density-planner',
    'cross-chapter-consistency-ledger',
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'defense-rehearsal-simulator',
    'executive-policy-brief',
    'competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `OfficeFileLibrary.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [163/188] BenchmarkPanel.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、表单控件无障碍命名、零空 testid 与零违禁词 AST 门禁', () => {
  const targets = [
    ['BenchmarkPanel.tsx', '../components/editors/BenchmarkPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含任何禁用工程黑话`);
    assert.doesNotMatch(src, /data-testid\s*=\s*(?:""|''|\{\s*(?:""|'')\s*\})/u, `${label} 严禁出现空字符串 data-testid=""`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [164/188] Wave 44 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定 164 项总锁', () => {
  const wave44OwnedFiles = [
    '../components/editors/BenchmarkPanel.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave44OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 45 (Phase 64): EvidenceAppendicesPanel & OfficeFileLibrary 引文溯源核验台账 + 01..10 整十件满贯打包门禁
// ============================================================================

test('CI-FE-24 [165/188] 四大国奖样板全案实跑 buildCitationProvenanceLedger：14/14 1:1 零孤儿闭环、顺序编码合规与 GB/T 7714 要素 100% 齐备门禁', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = citationProvenanceMod.buildCitationProvenanceLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    assert.equal(ledger.schema, 'CitationProvenanceLedger/v1', `${domain}: schema 恒等`);
    assert.equal(ledger.standard, 'GB/T 7714—2015');
    assert.equal(
      ledger.ledgerFileName,
      '10_参考文献GB7714著录与引文溯源核验台账.md',
    );
    assert.equal(ledger.referenceCount, 14, `${domain}: 旗舰全案须配置 14 条权威文献`);
    assert.equal(ledger.citedCount, 14, `${domain}: 14/14 全量被正文引用`);
    assert.equal(ledger.uncitedCount, 0, `${domain}: 零未引用孤儿文献`);
    assert.equal(ledger.danglingCount, 0, `${domain}: 零悬空引文锚点`);
    assert.equal(ledger.coveragePct, 100, `${domain}: 1:1 引用覆盖率须为 100%`);
    assert.equal(ledger.oneToOneClosedLoop, true);
    assert.equal(ledger.orderCompliant, true, `${domain}: 成稿顺序编码须单调递增合规`);
    assert.equal(ledger.gbtCompletenessPct, 100, `${domain}: GB/T 7714 要素齐备率须为 100%`);
    assert.equal(ledger.fabricatedCount, 0, `${domain}: 零伪造占位引文`);
    assert.equal(ledger.passed, true, `${domain}: 必须全绿通过 (${ledger.summaryText})`);
    assert.equal(ledger.tableHeaders.length, 7, `${domain}: 标准三线表须为 7 列`);
    assert.equal(ledger.rows.length, 14, `${domain}: 标准三线表须为 14 行`);
    assert.equal(ledger.appendixSection.id, 'appendix-citation-provenance');
    assert.equal(ledger.appendixSection.title, '附录 参考文献著录规范与引文溯源核验台账');
  }
});

test('CI-FE-24 [166/188] 未引用凑数孤儿文献（orphan_uncited_reference）与正文悬空引文（dangling_missing_citation）精准拦截门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const mutated = structuredClone(pack.report);
  mutated.references.push({
    ...structuredClone(mutated.references[0]),
    id: 'ref-orphan-padding',
    type: 'J',
    authors: ['王明华'],
    title: '城市社区公共服务评价方法研究',
    source: '统计研究',
    publisher: '',
    number: '',
    year: '2024',
    volume: '41',
    issue: '3',
    pages: '45-58',
  });
  mutated.report[1].body = `${mutated.report[1].body} 相关理论演进参见 [[引:ref-nonexistent-999]]。`;
  if (Array.isArray(mutated.report[1].blocks)) {
    mutated.report[1].blocks.push({
      id: 'blk-dangling-test',
      kind: 'paragraph',
      text: '相关理论演进参见 [[引:ref-nonexistent-999]]。',
    });
  }

  const ledger = citationProvenanceMod.buildCitationProvenanceLedger(mutated);
  assert.equal(ledger.passed, false);
  assert.equal(ledger.oneToOneClosedLoop, false);
  assert.ok(ledger.orphanReferences.some((o) => o.id === 'ref-orphan-padding'), '必须捕获未引用孤儿文献');
  assert.ok(
    ledger.danglingCitations.some((d) => d.target === 'ref-nonexistent-999'),
    '必须捕获悬空引文锚点',
  );
  assert.ok(ledger.warnings.some((w) => w.code === 'orphan_uncited_reference'));
  assert.ok(ledger.warnings.some((w) => w.code === 'dangling_missing_citation'));
});

test('CI-FE-24 [167/188] 手工数字顺序编码乱序（先 [3] 后 [1]）精准拦截与 reorderReferencesByFirstAppearance 一键修复门禁', () => {
  const outOfOrderContent = {
    ...createEditorContent(),
    title: '顺序编码乱序核验稿',
    references: [],
    report: [
      {
        id: 's1',
        title: '一、绪论',
        body: '社区服务需求持续增长 [3]，抽样调查方法需严格控制设计效应 [1]，并结合多维满意度模型开展评估 [2]。',
      },
      {
        id: 's-ref',
        title: '参考文献',
        body: [
          '[1] 金勇进, 杜子芳. 抽样技术[M]. 北京: 中国人民大学出版社, 2021.',
          '[2] 费孝通. 乡土中国[M]. 北京: 北京大学出版社, 2012.',
          '[3] 国家统计局. 中国统计年鉴2025[M]. 北京: 中国统计出版社, 2025.',
        ].join('\n'),
      },
    ],
  };

  const before = citationProvenanceMod.buildCitationProvenanceLedger(outOfOrderContent);
  assert.equal(before.orderCompliant, false, '正文先出现 [3] 后出现 [1] 必须触发顺序编码违规');
  assert.equal(before.passed, false);
  assert.ok(before.warnings.some((w) => w.code === 'numeric_order_violation'));

  const reordered = citationProvenanceMod.reorderReferencesByFirstAppearance(outOfOrderContent);
  const after = citationProvenanceMod.buildCitationProvenanceLedger(reordered);
  assert.equal(after.orderCompliant, true, '一键按首次引用重排后必须恢复顺序编码单调合规');
  assert.equal(after.passed, true);
  assert.match(reordered.report[0].body, /\[1\].*\[2\].*\[3\]/u, '正文标号须同步重映射为 [1], [2], [3]');
});

test('CI-FE-24 [168/188] reorderReferencesByFirstAppearance 对四大旗舰全案重排底层存储顺序使 storedOrderAligned=true 且原入参零变异门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const snapshotBefore = JSON.stringify(pack.report.references.map((r) => r.id));
  const reordered = citationProvenanceMod.reorderReferencesByFirstAppearance(pack.report);

  assert.equal(
    JSON.stringify(pack.report.references.map((r) => r.id)),
    snapshotBefore,
    '纯函数严禁原地变异输入 EditorContent.references',
  );
  const afterLedger = citationProvenanceMod.buildCitationProvenanceLedger(reordered);
  assert.equal(afterLedger.storedOrderAligned, true, '重排后底层 references 数组必须与正文首引顺序 1:1 对齐');
  assert.equal(afterLedger.orderCompliant, true);
  assert.equal(afterLedger.passed, true);
});

test('CI-FE-24 [169/188] GB/T 7714—2015 文献著录缺项（期刊缺刊名/年份、标准缺年份/标准号）精准定位门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const incompleteDraft = structuredClone(pack.report);
  const journalRef = incompleteDraft.references.find((r) => r.type === 'J') ?? incompleteDraft.references[0];
  journalRef.source = '';
  journalRef.publisher = '';
  journalRef.number = '';
  journalRef.year = '';

  const ledger = citationProvenanceMod.buildCitationProvenanceLedger(incompleteDraft);
  assert.equal(ledger.passed, false);
  assert.ok(ledger.gbtCompletenessPct < 100);
  assert.ok(ledger.incompleteEntries.length >= 1, '必须检出缺失刊名与年份的不完整文献条目');
  assert.ok(ledger.warnings.some((w) => w.code === 'gbt7714_incomplete_entry'));
});

test('CI-FE-24 [170/188] 防伪造占位引文（张三 / 某学者 / 202X / Journal of XXX / 10.0000）全量拦截门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const fakedDraft = structuredClone(pack.report);
  fakedDraft.references[0].authors = ['张三', '李四'];
  fakedDraft.references[0].year = '202X';
  fakedDraft.references[0].venue = 'Journal of XXX';
  fakedDraft.references[0].doi = '10.0000/fake-doi-123';

  const ledger = citationProvenanceMod.buildCitationProvenanceLedger(fakedDraft);
  assert.equal(ledger.passed, false);
  assert.ok(ledger.fabricatedCount >= 1, '必须拦截伪造占位作者/年份/刊名/DOI');
  assert.ok(ledger.warnings.some((w) => w.code === 'fabricated_placeholder_citation'));
});

test('CI-FE-24 [171/188] upsertCitationProvenanceAppendix 幂等生成/更新、正卷 65 页预算零侵占与 benchmarkReport 100 分满贯门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const { helperExports } = loadWave36AppendixEditors();
  const { computeEdition17AppendixVolumeBudget } = helperExports;
  const budgetBefore = computeEdition17AppendixVolumeBudget(pack.report);

  const once = citationProvenanceMod.upsertCitationProvenanceAppendix(
    pack.report,
    pack.questionnaire ?? null,
  );
  const twice = citationProvenanceMod.upsertCitationProvenanceAppendix(
    once,
    pack.questionnaire ?? null,
  );

  assert.equal(once.report.length, pack.report.report.length + 1, '首次写入应新增 1 节引文溯源附录');
  assert.equal(twice.report.length, once.report.length, '重复调用必须严格幂等更新');
  const added = twice.report.filter(
    (s) => s.id === citationProvenanceMod.CITATION_PROVENANCE_APPENDIX_SECTION_ID,
  );
  assert.equal(added.length, 1);
  assert.equal(added[0].title, '附录 参考文献著录规范与引文溯源核验台账');
  assert.equal(reportFormatMod.reportPart(added[0].title), 'appendix');

  const budgetAfter = computeEdition17AppendixVolumeBudget(twice);
  assert.equal(
    budgetAfter.mainEstimatedPages,
    budgetBefore.mainEstimatedPages,
    '写入引文溯源附录绝不侵占正本 65 页预算',
  );
  assert.equal(danglingReferences(twice).length, 0);
  assert.equal(benchmarkReport(twice).score, 100, '写入引文溯源附录后旗舰报告基准得分须保持 100 分满贯');
});

test('CI-FE-24 [172/188] 10_参考文献GB7714著录与引文溯源核验台账学术文风纯度门禁：零违禁词、零禁用括号、零裸色值与零 p=0.000', async () => {
  const packs = await loadBenchmarkPacks();
  for (const { domain, pack } of packs) {
    const ledger = citationProvenanceMod.buildCitationProvenanceLedger(
      pack.report,
      pack.questionnaire ?? null,
    );
    for (const sample of [ledger.markdown, ledger.booktabsMarkdown, ledger.summaryText, ledger.statusLabel]) {
      assert.doesNotMatch(sample, FORBIDDEN_BRACKETS_RE, `${domain}: 严禁禁用括号`);
      assert.doesNotMatch(sample, RAW_HEX_COLOR_RE, `${domain}: 严禁裸十六进制色值`);
      assert.doesNotMatch(sample, DUPLICATE_WORD_TYPO_RE, `${domain}: 严禁重字笔误`);
      assert.doesNotMatch(sample, WAVE41_BANNED_JARGON_RE, `${domain}: 严禁内部技术黑话`);
      assert.doesNotMatch(sample, /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu, `${domain}: 严禁 p=0.000`);
    }
  }
});

test('CI-FE-24 [173/188] EvidenceAppendicesPanel.tsx 首屏惰性边界：初始挂载展示引文溯源折叠区且零加载 citation-provenance-ledger.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    onApply: () => true,
  });
  try {
    const tree = harness.render();
    assert.equal(
      harness.getCitationImportCount(),
      0,
      '未点击引文溯源预览按钮前严禁加载 citation-provenance-ledger.ts',
    );
    const panels = findVNodes(
      tree,
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    );
    assert.equal(panels.length, 1, '必须常驻挂载 [data-testid="evidence-citation-provenance-panel"]');
    assert.equal(panels[0].props['aria-label'], '附录 参考文献著录规范与引文溯源核验台账');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [174/188] EvidenceAppendicesPanel.tsx 交互实测：点击生成预览按需渲染 7 列 × 14 行标准三线表并支持剪贴板复制', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    onApply: () => true,
  });
  try {
    const panel0 = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '生成参考文献引文溯源三线表预览')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(harness.getCitationImportCount(), 1, '点击后应动态加载一次 citation-provenance-ledger.ts');
    const panel1 = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    const tables = findVNodes(
      panel1,
      (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '参考文献GB7714著录与引文溯源标准三线表',
    );
    assert.equal(tables.length, 1, '必须渲染 7 列标准三线表');
    assert.equal(findVNodes(tables[0], (n) => n.tag === 'th').length, 7);
    assert.equal(findVNodes(tables[0], (n) => n.tag === 'tbody')[0].children.length, 14);

    findVNodes(panel1, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '复制引文溯源三线表与核验台账（.md）')
      .props.onClick();
    await flushAsyncTasks();

    assert.equal(copiedTexts.length, 1);
    assert.match(copiedTexts[0], /GB\/T 7714/u);
    assert.match(collectVNodeText(harness.render()), /已复制《10_参考文献GB7714著录与引文溯源核验台账\.md》/u);
  } finally {
    harness.unmount();
    if (origDescriptor) {
      Object.defineProperty(globalThis, 'navigator', origDescriptor);
    }
  }
});

test('CI-FE-24 [175/188] EvidenceAppendicesPanel.tsx 点击“一键生成/更新引文溯源附录节”端到端实测：100% 通过 appendEvidenceAppendixSections 严格校验与幂等去重', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let latestContent = structuredClone(pack.report);
  const writes = observeAppendixWrites((sections, base) => {
    latestContent = evidenceAppendicesMod.appendEvidenceAppendixSections(latestContent, sections, base);
    return true;
  });
  const harness = createWave39EvidenceAppendicesHarness({
    content: latestContent,
    questionnaire: pack.questionnaire ?? null,
    onApply: writes.onApply,
  });
  try {
    const countBefore = latestContent.report.length;
    const panel = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    const firstWrite = writes.waitForNextWrite();
    findVNodes(panel, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新引文溯源附录节')
      .props.onClick();
    const firstSections = await firstWrite;

    assert.equal(latestContent.report.length, countBefore + 1);
    assert.match(latestContent.report.at(-1).id, /^appendix-claims-[0-9a-f]{64}$/u);
    assert.equal(latestContent.report.at(-1).title, '附录 参考文献著录规范与引文溯源核验台账');

    // 二次点击同一内容幂等不重复追加
    const panel2 = findVNodes(
      harness.render({
        content: latestContent,
        questionnaire: pack.questionnaire ?? null,
        onApply: writes.onApply,
      }),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    const repeatWrite = writes.waitForNextWrite();
    findVNodes(panel2, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '一键生成/更新引文溯源附录节')
      .props.onClick();
    const repeatedSections = await repeatWrite;
    assert.equal(repeatedSections[0].id, firstSections[0].id);
    assert.equal(latestContent.report.length, countBefore + 1, '重复写入相同引文溯源台账必须严格幂等');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [176/188] EvidenceAppendicesPanel.tsx 支持 onAppendCitationProvenance 原生 appendix-citation-provenance 直连回调与冲突告警门禁', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let appendedSection = null;
  let allowWrite = false;
  const harness = createWave39EvidenceAppendicesHarness({
    content: pack.report,
    questionnaire: pack.questionnaire ?? null,
    onApply: () => true,
    onAppendCitationProvenance: (sec) => {
      if (!allowWrite) return false;
      appendedSection = sec;
      return true;
    },
  });
  try {
    const getWriteBtn = () =>
      findVNodes(
        findVNodes(
          harness.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
        )[0],
        (n) => n.tag === 'button',
      ).find((b) => collectVNodeText(b).trim() === '一键生成/更新引文溯源附录节');

    getWriteBtn().props.onClick();
    await flushAsyncTasks();
    assert.equal(appendedSection, null);
    assert.match(collectVNodeText(harness.render()), /作品已变化或暂不可写入/u);

    allowWrite = true;
    getWriteBtn().props.onClick();
    await flushAsyncTasks();
    assert.ok(appendedSection);
    assert.equal(appendedSection.id, 'appendix-citation-provenance');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [177/188] EvidenceAppendicesPanel.tsx 孤儿文献与占位伪引文草稿实时标红实测：自动渲染 role="alert" 预警清单', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const badDraft = structuredClone(pack.report);
  badDraft.references[0].authors = ['张三'];
  badDraft.references[0].year = '202X';

  const harness = createWave39EvidenceAppendicesHarness({
    content: badDraft,
    questionnaire: pack.questionnaire ?? null,
    onApply: () => true,
  });
  try {
    const panel0 = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    findVNodes(panel0, (n) => n.tag === 'button')
      .find((b) => collectVNodeText(b).trim() === '生成参考文献引文溯源三线表预览')
      .props.onClick();
    await flushAsyncTasks();

    const panel1 = findVNodes(
      harness.render(),
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'evidence-citation-provenance-panel',
    )[0];
    const alerts = findVNodes(
      panel1,
      (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '引文溯源与著录规范预警清单',
    );
    assert.equal(alerts.length, 1);
    assert.match(collectVNodeText(alerts[0]), /建议：/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [178/188] OfficeFileLibrary.tsx 首屏惰性边界：无参及绑定草稿双模式均挂载第 10 件引文溯源折叠区与复选框且初始零加载引擎', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const standaloneTree = standaloneHarness.render();
      const boundTree = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(standaloneHarness.getCitationImportCount(), 0);
      assert.equal(boundHarness.getCitationImportCount(), 0);

      for (const [modeLabel, tree] of [
        ['无参模式', standaloneTree],
        ['绑定草稿模式', boundTree],
      ]) {
        const panels = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
        );
        assert.equal(panels.length, 1, `${modeLabel}: 必须挂载 [data-testid="office-citation-provenance-panel"]`);
        assert.equal(panels[0].props['aria-label'], '附录 参考文献著录规范与引文溯源核验台账');
        const checkboxes = findVNodes(
          panels[0],
          (n) => n.tag === 'input' && n.props && n.props.type === 'checkbox',
        );
        assert.equal(checkboxes.length, 1);
        assert.equal(checkboxes[0].props.checked, false, `${modeLabel}: includeCitationProvenanceLedger 默认须为 false`);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [179/188] OfficeFileLibrary.tsx 交互实测：点击生成参考文献引文溯源预览渲染 7 列 × 14 行标准三线表并支持剪贴板复制', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const copiedTexts = [];
  const origDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origDescriptor?.value ?? {}),
      clipboard: {
        async writeText(txt) {
          copiedTexts.push(txt);
        },
      },
    },
  });

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      findVNodes(panel0, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '生成参考文献引文溯源预览')
        .props.onClick();
      await flushAsyncTasks();

      assert.equal(harness.getCitationImportCount(), 1);
      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      const tables = findVNodes(
        panel1,
        (n) => n.tag === 'table' && n.props && n.props['aria-label'] === '参考文献GB7714著录与引文溯源标准三线表',
      );
      assert.equal(tables.length, 1);
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'th').length, 7);
      assert.equal(findVNodes(tables[0], (n) => n.tag === 'tbody')[0].children.length, 14);

      findVNodes(panel1, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '复制引文溯源核验台账（.md）')
        .props.onClick();
      await flushAsyncTasks();

      assert.equal(copiedTexts.length, 1);
      assert.match(
        collectVNodeText(harness.render()),
        /已复制《10_参考文献GB7714著录与引文溯源核验台账\.md》全文/u,
      );
    } finally {
      harness.unmount();
      if (origDescriptor) {
        Object.defineProperty(globalThis, 'navigator', origDescriptor);
      }
    }
  });
});

test('CI-FE-24 [180/188] OfficeFileLibrary.tsx 点击“按首次引用顺序重排文献”双通道实测：一键对齐底层 references 存储顺序', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let reorderedResult = null;
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent: (next) => {
        reorderedResult = next;
        return true;
      },
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      findVNodes(panel, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '按首次引用顺序重排文献')
        .props.onClick();
      await flushAsyncTasks();

      assert.ok(reorderedResult);
      const checkAfter = citationProvenanceMod.buildCitationProvenanceLedger(reorderedResult);
      assert.equal(checkAfter.storedOrderAligned, true);
      assert.match(collectVNodeText(harness.render()), /已按正文首次引用顺序同步重排参考文献著录表/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [181/188] OfficeFileLibrary.tsx 点击“一键生成/更新引文溯源附录节”双通道实测：支持 onUpdateContent 同步回调与无参云端 PUT /api/drafts/:id 持久化', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  let updatedContent = null;
  let allowUpdate = false;
  await withMockedOfficeApi(null, async () => {
    const harnessA = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
      onUpdateContent: (next) => {
        if (!allowUpdate) return false;
        updatedContent = next;
        return true;
      },
    });
    try {
      harnessA.render();
      await flushAsyncTasks();
      const getAppendBtn = () =>
        findVNodes(
          findVNodes(
            harnessA.render(),
            (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
          )[0],
          (n) => n.tag === 'button',
        ).find((b) => collectVNodeText(b).trim() === '一键生成/更新引文溯源附录节');

      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.equal(updatedContent, null);
      assert.match(collectVNodeText(harnessA.render()), /暂不可写入/u);

      allowUpdate = true;
      getAppendBtn().props.onClick();
      await flushAsyncTasks();
      assert.ok(updatedContent);
      assert.ok(
        updatedContent.report.some(
          (s) => s.id === citationProvenanceMod.CITATION_PROVENANCE_APPENDIX_SECTION_ID,
        ),
      );
      assert.match(
        collectVNodeText(harnessA.render()),
        /附录 参考文献著录规范与引文溯源核验台账.*appendix-citation-provenance/u,
      );
    } finally {
      harnessA.unmount();
    }
  });

  const savedPutPayloads = [];
  const draftId = '55555555-5555-4555-8555-555555555555';
  await withMockedOfficeApi(
    async (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: '2026-11-27T12:00:00Z' }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: '2026-11-27T12:00:00Z',
            },
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'PUT') {
        savedPutPayloads.push(JSON.parse(String(init?.body ?? '{}')));
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harnessB = createWave39OfficeFileLibraryHarness();
      try {
        harnessB.render();
        await flushAsyncTasks();
        const panel = findVNodes(
          harnessB.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
        )[0];
        findVNodes(panel, (n) => n.tag === 'button')
          .find((b) => collectVNodeText(b).trim() === '一键生成/更新引文溯源附录节')
          .props.onClick();
        await flushAsyncTasks(10);

        assert.equal(savedPutPayloads.length, 1);
        assert.ok(
          savedPutPayloads[0].content.report.some(
            (s) => s.id === citationProvenanceMod.CITATION_PROVENANCE_APPENDIX_SECTION_ID,
          ),
        );
      } finally {
        harnessB.unmount();
      }
    },
  );
});

test('CI-FE-24 [182/188] OfficeFileLibrary.tsx 孤儿与占位伪引文草稿预览实测：自动渲染 role="alert" 参考文献溯源与著录预警清单', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const badDraft = structuredClone(pack.report);
  badDraft.references[0].authors = ['某学者'];

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: badDraft,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel0 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      findVNodes(panel0, (n) => n.tag === 'button')
        .find((b) => collectVNodeText(b).trim() === '生成参考文献引文溯源预览')
        .props.onClick();
      await flushAsyncTasks();

      const panel1 = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      const alerts = findVNodes(
        panel1,
        (n) => n.props && n.props.role === 'alert' && n.props['aria-label'] === '参考文献溯源与著录预警清单',
      );
      assert.equal(alerts.length, 1);
      assert.match(collectVNodeText(alerts[0]), /整改建议/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [183/188] OfficeFileLibrary.tsx 单独勾选 includeCitationProvenanceLedger=true 端到端实测：自动将第 10 件引文溯源台账打入 ZIP', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      const panel = findVNodes(
        harness.render(),
        (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'office-citation-provenance-panel',
      )[0];
      findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
        target: { checked: true },
      });

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(rec.optionsArg.includeCitationProvenanceLedger, true);
      assert.equal(rec.optionsArg.includeExecutivePolicyBrief, false);
      assert.equal(rec.optionsArg.includeDefenseRehearsalGuide, false);
      assert.ok(rec.result.files.citationProvenanceMd, 'ZIP 构建结果必须包含第 10 件 citationProvenanceMd');
      assert.equal(
        rec.result.files.citationProvenanceMd.filename,
        '10_参考文献GB7714著录与引文溯源核验台账.md',
      );
      assert.equal(rec.result.manifest.citationProvenanceCheck.passed, true);
      assert.match(
        collectVNodeText(harness.render()),
        /已附带参考文献 GB\/T 7714 著录与引文溯源核验台账/u,
      );
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [184/188] 整十件满贯历史里程碑门禁：OfficeFileLibrary 勾选 05..10 六大附加材料联合 01..04 打出完整 10 件套 + manifest', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      harness.render();
      await flushAsyncTasks();
      for (const testId of [
        'office-policy-brief-panel',
        'office-defense-rehearsal-panel',
        'office-compliance-ledger-panel',
        'office-consistency-ledger-panel',
        'office-page-budget-panel',
        'office-citation-provenance-panel',
      ]) {
        const panel = findVNodes(
          harness.render(),
          (n) => n.tag === 'details' && n.props && n.props['data-testid'] === testId,
        )[0];
        findVNodes(panel, (n) => n.tag === 'input' && n.props.type === 'checkbox')[0].props.onChange({
          target: { checked: true },
        });
      }

      const exportBtn = findVNodes(harness.render(), (n) => n.tag === 'button').find(
        (b) => collectVNodeText(b).trim() === '一键打包双卷四件套（.zip）',
      );
      const pendingCall = harness.waitForBundleCall();
      exportBtn.props.onClick();
      const rec = await pendingCall;
      await flushAsyncTasks(8);

      assert.equal(
        rec.result.manifest.files.length,
        10,
        '全开六项附加开关后 manifest.files 必须完整登记 01..10 整十件竞赛材料',
      );
      const filenames = rec.result.manifest.files.map((f) => f.filename);
      for (const prefix of ['01_', '02_', '03_', '04_', '05_', '06_', '07_', '08_', '09_', '10_']) {
        assert.ok(
          filenames.some((fn) => fn.startsWith(prefix)),
          `整十件交付包必须包含以 ${prefix} 开头的材料文件`,
        );
      }
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [185/188] EvidenceAppendicesPanel.tsx 首屏零包冲击 AST 门禁：四大高阶附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/EvidenceAppendicesPanel.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('EvidenceAppendicesPanel.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'citation-provenance-ledger',
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'executive-policy-brief',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `EvidenceAppendicesPanel.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `EvidenceAppendicesPanel.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [186/188] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁：八大参赛交付与附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const modName of [
    'citation-provenance-ledger',
    'page-budget-and-density-planner',
    'cross-chapter-consistency-ledger',
    'fdr-and-triangulation-weaver',
    'blind-and-ai-compliance-ledger',
    'defense-rehearsal-simulator',
    'executive-policy-brief',
    'competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.some((s) => s.includes(modName)),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${modName}`,
    );
    assert.ok(
      dynamicImports.includes(`@/lib/${modName}`),
      `OfficeFileLibrary.tsx 必须按需动态 import("@/lib/${modName}")`,
    );
  }
});

test('CI-FE-24 [187/188] EvidenceAppendicesPanel.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、表单控件无障碍命名、零空 testid 与零违禁词 AST 门禁', () => {
  const targets = [
    ['EvidenceAppendicesPanel.tsx', '../components/editors/EvidenceAppendicesPanel.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含任何禁用工程黑话`);
    assert.doesNotMatch(src, /data-testid\s*=\s*(?:""|''|\{\s*(?:""|'')\s*\})/u, `${label} 严禁出现空字符串 data-testid=""`);

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单输入控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [188/188] Wave 45 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定 188 项总锁', () => {
  const wave45OwnedFiles = [
    '../components/editors/EvidenceAppendicesPanel.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave45OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

// ============================================================================
// Wave 46 (Phase 65 · SaaS 产品化全面落地):
// 1. SteeringAnnotationStudio.tsx 挂载 [data-testid="advisor-section-comments-card"]
// 2. OfficeFileLibrary.tsx 挂载 [data-testid="guest-cloud-claim-card"]
// ============================================================================

let cachedWave46SteeringCompiled = null;
function createWave46SteeringStudioHarness(initialProps = {}, options = {}) {
  if (!cachedWave46SteeringCompiled) {
    const relUrl = '../components/agent/studios/SteeringAnnotationStudio.tsx';
    const absUrl = new URL(relUrl, import.meta.url);
    const sourceText = fs.readFileSync(absUrl, 'utf8');
    const transpiled = ts.transpileModule(sourceText, {
      fileName: relUrl,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.React,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    cachedWave46SteeringCompiled = {
      sourceText,
      outputText: transpiled.outputText.replace(/\bimport\.meta\.url\b/gu, JSON.stringify(absUrl.href)),
    };
  }

  const cssProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        return String(prop);
      },
    },
  );

  const stateSlots = [];
  const memoSlots = [];
  const effectSlots = [];
  const effectCleanups = [];
  let stateCursor = 0;
  let memoCursor = 0;
  let effectCursor = 0;
  let pendingEffects = [];

  function sameHookDeps(prev, next) {
    if (!Array.isArray(prev) || !Array.isArray(next) || prev.length !== next.length) return false;
    for (let i = 0; i < prev.length; i += 1) {
      if (!Object.is(prev[i], next[i])) return false;
    }
    return true;
  }

  const mockReact = {
    Fragment: 'Fragment',
    createElement(tag, props, ...children) {
      const normalizedChildren = children
        .flat(Infinity)
        .filter((c) => c !== null && c !== undefined && c !== false && c !== true);
      if (typeof tag === 'function') {
        return tag({ ...(props ?? {}), children: normalizedChildren });
      }
      return {
        tag,
        props: props ?? {},
        children: normalizedChildren,
      };
    },
    useState(initial) {
      const slot = stateCursor++;
      if (!(slot in stateSlots)) {
        stateSlots[slot] = typeof initial === 'function' ? initial() : initial;
      }
      const setter = (next) => {
        stateSlots[slot] = typeof next === 'function' ? next(stateSlots[slot]) : next;
      };
      return [stateSlots[slot], setter];
    },
    useRef(initial) {
      const slot = stateCursor++;
      if (!(slot in stateSlots)) stateSlots[slot] = { current: initial };
      return stateSlots[slot];
    },
    useMemo(factory, deps) {
      const slot = memoCursor++;
      if (!memoSlots[slot] || !sameHookDeps(memoSlots[slot].deps, deps)) {
        memoSlots[slot] = { value: factory(), deps };
      }
      return memoSlots[slot].value;
    },
    useCallback(fn, deps) {
      return mockReact.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const slot = effectCursor++;
      if (!effectSlots[slot] || !sameHookDeps(effectSlots[slot].deps, deps)) {
        const prevCleanup = effectSlots[slot]?.cleanup;
        effectSlots[slot] = { deps, cleanup: undefined };
        pendingEffects.push(() => {
          if (typeof prevCleanup === 'function') prevCleanup();
          const nextCleanup = fn();
          effectSlots[slot].cleanup = nextCleanup;
          if (typeof nextCleanup === 'function') effectCleanups.push(nextCleanup);
        });
      }
    },
  };

  const moduleMap = {
    react: mockReact,
    './Studio.module.css': { default: cssProxy },
    '@/lib/editor-model': editorModelMod,
    '@/lib/prose-mother-insight-auditor': motherInsightAuditorMod,
    '@/lib/report-blueprint': reportBlueprintMod,
    '@/data/zhengda-empirical-anatomy': anatomyDataMod,
    '@/lib/agent/interview-corpus-deai': deaiFullMod,
    '@/lib/blind-and-ai-compliance-ledger': complianceLedgerMod,
    '@/lib/page-budget-and-density-planner': pageBudgetPlannerMod,
    '@/lib/citation-provenance-ledger': citationProvenanceMod,
  };

  const cjsModule = { exports: {} };
  const localRequire = (specifier) => {
    if (specifier in moduleMap) return moduleMap[specifier];
    throw new Error(`Unexpected specifier in Wave 46 SteeringAnnotationStudio loader: ${specifier}`);
  };

  const customFetch = options.fetchImpl;
  const customDocument = options.documentImpl ?? { documentElement: { dataset: {} } };
  const customWindow = options.windowImpl ?? { addEventListener() {}, removeEventListener() {} };

  const runner = new Function(
    'require',
    'exports',
    'module',
    'React',
    'fetch',
    'document',
    'window',
    cachedWave46SteeringCompiled.outputText,
  );
  runner(
    localRequire,
    cjsModule.exports,
    cjsModule,
    mockReact,
    customFetch,
    customDocument,
    customWindow,
  );

  let currentProps = {
    steeringNotes: [],
    onAddSteering() {},
    onRemoveSteering() {},
    annotations: [],
    onAddAnnotation() {},
    onToggleAnnotationStatus() {},
    onRemoveAnnotation() {},
    onRewriteWithIdea() {},
    onJumpToSection() {},
    ...initialProps,
  };

  function render(nextProps) {
    if (nextProps !== undefined) currentProps = { ...currentProps, ...nextProps };
    stateCursor = 0;
    memoCursor = 0;
    effectCursor = 0;
    pendingEffects = [];
    const tree = cjsModule.exports.default(currentProps);
    const queued = pendingEffects;
    pendingEffects = [];
    for (const eff of queued) eff();
    return tree;
  }

  function unmount() {
    while (effectCleanups.length) {
      const cleanup = effectCleanups.pop();
      if (typeof cleanup === 'function') cleanup();
    }
  }

  return {
    exports: cjsModule.exports,
    sourceText: cachedWave46SteeringCompiled.sourceText,
    render,
    unmount,
  };
}

test('CI-FE-24 [189/204] SteeringAnnotationStudio 纯解析契约：normalizeAdvisorSectionComment 与 parseAdvisorSectionCommentsPayload 超集兼容并净化违禁符号', () => {
  const harness = createWave46SteeringStudioHarness({ content: createEditorContent() });
  const { normalizeAdvisorSectionComment, parseAdvisorSectionCommentsPayload } = harness.exports;

  const dirty = normalizeAdvisorSectionComment({
    id: 'cmt-001',
    project_id: 'proj_campus_01',
    section_id: 'sec-model',
    body: '\u3010指导意见\u3011请补充\u300c异质性稳健标准误\u300d检验说明并删除{冗余标记}。',
    resolved: 0,
    role: 'advisor',
    authorEmail: 'prof.lin@zju.edu.cn',
    created_at: '2026-12-01T08:00:00Z',
  });

  assert.ok(dirty);
  assert.equal(dirty.id, 'cmt-001');
  assert.equal(dirty.projectId, 'proj_campus_01');
  assert.equal(dirty.sectionId, 'sec-model');
  assert.equal(dirty.resolved, false);
  assert.equal(dirty.authorRole, 'advisor');
  assert.equal(dirty.authorLabel, 'prof.lin');
  assert.doesNotMatch(dirty.body, FORBIDDEN_BRACKETS_RE);
  assert.equal(dirty.body.includes('{'), false);
  assert.match(dirty.body, /（指导意见）请补充“异质性稳健标准误”检验说明/u);

  const listFromObj = parseAdvisorSectionCommentsPayload({
    comments: [
      { id: 'c1', sectionId: 's1', body: '核对三线表样本量口径', resolved: false, role: 'advisor' },
      { comment: { id: 'c2', section_id: 's2', body: '收敛横截面因果措辞', resolved: true, authorRole: 'reviewer' } },
      { id: 'c1', sectionId: 's1', body: '重复主键自动去重', resolved: false },
      { id: 'empty', sectionId: 's1', body: '   ' },
    ],
  });
  assert.equal(listFromObj.length, 2);
  assert.equal(listFromObj[0].authorRole, 'advisor');
  assert.equal(listFromObj[1].authorRole, 'reviewer');
  assert.equal(listFromObj[1].resolved, true);

  const listFromItems = parseAdvisorSectionCommentsPayload({
    items: [{ id: 'c3', sectionId: 's3', body: '核验自由度与置信区间', role: 'editor' }],
  });
  assert.equal(listFromItems.length, 1);
  assert.equal(listFromItems[0].authorRole, 'editor');
  harness.unmount();
});

test('CI-FE-24 [190/204] SteeringAnnotationStudio formatAdvisorCommentDirective 四类角色结构化修订指令生成与纯中文门禁', () => {
  const harness = createWave46SteeringStudioHarness({ content: createEditorContent() });
  const { formatAdvisorCommentDirective, ADVISOR_COMMENT_ROLE_LABELS } = harness.exports;

  assert.equal(ADVISOR_COMMENT_ROLE_LABELS.advisor, '指导教师');
  assert.equal(ADVISOR_COMMENT_ROLE_LABELS.reviewer, '数据审校');
  assert.equal(ADVISOR_COMMENT_ROLE_LABELS.editor, '撰稿建模');
  assert.equal(ADVISOR_COMMENT_ROLE_LABELS.owner, '赛队队长');

  for (const role of ['advisor', 'reviewer', 'editor', 'owner']) {
    const directive = formatAdvisorCommentDirective(
      { authorRole: role, body: '补充稳健性回归对照并交代置信区间上下限。' },
      '五、实证建模与异质性分群',
    );
    assert.match(directive, new RegExp(`五、实证建模与异质性分群（${ADVISOR_COMMENT_ROLE_LABELS[role]}审阅意见）：`, 'u'));
    assert.doesNotMatch(directive, FORBIDDEN_BRACKETS_RE);
    assert.doesNotMatch(directive, WAVE41_BANNED_JARGON_RE);
  }
  harness.unmount();
});

test('CI-FE-24 [191/204] SteeringAnnotationStudio.tsx 离线默认挂载：首屏渲染 advisor-section-comments-card 且默认收起零报错', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const harness = createWave46SteeringStudioHarness({ content: pack.report });
  try {
    const tree0 = harness.render();
    await flushAsyncTasks();
    const tree1 = harness.render();

    const cards = findVNodes(
      tree1,
      (n) => n.tag === 'details' && n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    );
    assert.equal(cards.length, 1, '必须挂载 [data-testid="advisor-section-comments-card"]');
    assert.equal(cards[0].props.open, false, '初始无未解决批注时面板保持收起');
    const syncBadge = findVNodes(
      cards[0],
      (n) => n.props && n.props['data-testid'] === 'advisor-comments-sync-badge',
    )[0];
    assert.match(collectVNodeText(syncBadge), /本地离线审阅模式/u);
    assert.ok(tree0);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [192/204] SteeringAnnotationStudio.tsx 本地审阅全闭环：新增意见、按章节筛选、一键转为修订要求、标记已解决与定位章节', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const addedSteering = [];
  const jumpedSections = [];
  const editableSecs = pack.report.report.filter((s) => !/^(?:封面|目录)/u.test(s.title));
  const secA = editableSecs[0];
  const secB = editableSecs[2] ?? editableSecs[1];

  const harness = createWave46SteeringStudioHarness({
    content: pack.report,
    onAddSteering: (note) => addedSteering.push(note),
    onJumpToSection: (secId) => jumpedSections.push(secId),
  });
  try {
    harness.render();
    await flushAsyncTasks();

    // 1) 在 secB 下提交一条指导教师审阅意见
    const card0 = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    findVNodes(card0, (n) => n.props?.['data-testid'] === 'advisor-comment-target-section')[0].props.onChange({
      target: { value: secB.id },
    });
    findVNodes(card0, (n) => n.props?.['data-testid'] === 'advisor-comment-role-select')[0].props.onChange({
      target: { value: 'advisor' },
    });
    findVNodes(card0, (n) => n.props?.['data-testid'] === 'advisor-comment-body-input')[0].props.onChange({
      target: { value: '请补充聚类分群与对策预算闭环的对应关系说明。' },
    });

    const card1 = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    await findVNodes(card1, (n) => n.props?.['data-testid'] === 'advisor-comment-submit-btn')[0].props.onClick();
    await flushAsyncTasks();

    const card2 = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    assert.equal(card2.props.open, true, '存在未解决批注时自动展开');
    assert.equal(
      findVNodes(card2, (n) => n.props?.['data-testid'] === 'advisor-comment-item').length,
      1,
    );

    // 2) 按章节筛选：切到 secA 应为空，切到 secB 应显示 1 条
    findVNodes(card2, (n) => n.props?.['data-testid'] === 'advisor-comments-section-filter')[0].props.onChange({
      target: { value: secA.id },
    });
    const cardFilteredEmpty = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    assert.equal(
      findVNodes(cardFilteredEmpty, (n) => n.props?.['data-testid'] === 'advisor-comment-item').length,
      0,
    );
    findVNodes(cardFilteredEmpty, (n) => n.props?.['data-testid'] === 'advisor-comments-section-filter')[0].props.onChange({
      target: { value: secB.id },
    });

    // 3) 一键转为修订要求 & 定位章节 & 标记已解决
    const cardFilteredHit = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    findVNodes(cardFilteredHit, (n) => n.props?.['data-testid'] === 'advisor-comment-to-steering-btn')[0].props.onClick();
    assert.equal(addedSteering.length, 1);
    assert.match(addedSteering[0], new RegExp(`${secB.title}（指导教师审阅意见）`, 'u'));

    const jumpBtn = findVNodes(cardFilteredHit, (n) => n.tag === 'button').find(
      (b) => collectVNodeText(b).trim() === '定位章节',
    );
    jumpBtn.props.onClick();
    assert.deepEqual(jumpedSections, [secB.id]);

    await findVNodes(cardFilteredHit, (n) => n.props?.['data-testid'] === 'advisor-comment-resolve-btn')[0].props.onClick();
    await flushAsyncTasks();

    const cardResolved = findVNodes(
      harness.render(),
      (n) => n.props && n.props['data-testid'] === 'advisor-section-comments-card',
    )[0];
    assert.equal(cardResolved.props.open, false, '全部标记已解决后面板自动回到收起态');
    assert.match(collectVNodeText(cardResolved), /已解决 1 条/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [193/204] SteeringAnnotationStudio.tsx 云端项目实时协同：GET 拉取、POST 严格白名单新增与 POST /resolve 闭环', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const editableSecs = pack.report.report.filter((s) => !/^(?:封面|目录)/u.test(s.title));
  const targetSec = editableSecs[1];
  const calls = [];

  const mockFetch = async (url, init = {}) => {
    const method = (init.method || 'GET').toUpperCase();
    const parsedBody = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ url: String(url), method, headers: init.headers || {}, body: parsedBody });

    if (url === '/api/projects/proj_cloud_99/report/comments' && method === 'GET') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            comments: [
              {
                id: 'srv-cmt-1',
                projectId: 'proj_cloud_99',
                sectionId: targetSec.id,
                body: '建议核实分层抽样设计效应系数计算步骤。',
                resolved: false,
                role: 'advisor',
                authorEmail: 'advisor@fudan.edu.cn',
                createdAt: '2026-12-01T09:00:00Z',
              },
            ],
          };
        },
      };
    }
    if (url === '/api/projects/proj_cloud_99/report/comments' && method === 'POST') {
      assert.deepEqual(
        Object.keys(parsedBody).sort(),
        ['body', 'idempotencyKey', 'sectionId'],
        'POST /report/comments 请求体必须严格遵守后端白名单字段',
      );
      return {
        ok: true,
        status: 201,
        async json() {
          return {
            id: 'srv-cmt-2',
            projectId: 'proj_cloud_99',
            sectionId: parsedBody.sectionId,
            body: parsedBody.body,
            resolved: false,
            role: 'reviewer',
            createdAt: '2026-12-01T09:05:00Z',
          };
        },
      };
    }
    if (url === '/api/projects/proj_cloud_99/report/comments/srv-cmt-1/resolve' && method === 'POST') {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            id: 'srv-cmt-1',
            projectId: 'proj_cloud_99',
            sectionId: targetSec.id,
            body: '建议核实分层抽样设计效应系数计算步骤。',
            resolved: true,
            role: 'advisor',
            createdAt: '2026-12-01T09:00:00Z',
          };
        },
      };
    }
    throw new Error(`Unexpected fetch in [193/204]: ${method} ${url}`);
  };

  const harness = createWave46SteeringStudioHarness(
    {
      content: pack.report,
      projectId: 'proj_cloud_99',
      signedIn: true,
      csrfToken: 'csrf-wave46-token',
    },
    { fetchImpl: mockFetch },
  );
  try {
    harness.render();
    await flushAsyncTasks(8);
    const cardLoaded = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    assert.match(
      collectVNodeText(findVNodes(cardLoaded, (n) => n.props?.['data-testid'] === 'advisor-comments-sync-badge')[0]),
      /云端项目实时同步/u,
    );
    assert.equal(findVNodes(cardLoaded, (n) => n.props?.['data-testid'] === 'advisor-comment-item').length, 1);

    // 新增一条云端批注
    findVNodes(cardLoaded, (n) => n.props?.['data-testid'] === 'advisor-comment-body-input')[0].props.onChange({
      target: { value: '请核对表 4 与正文的回归样本量完全一致。' },
    });
    const cardReadySubmit = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    await findVNodes(cardReadySubmit, (n) => n.props?.['data-testid'] === 'advisor-comment-submit-btn')[0].props.onClick();
    await flushAsyncTasks(6);

    const postCall = calls.find((c) => c.method === 'POST' && c.url.endsWith('/report/comments'));
    assert.ok(postCall);
    assert.equal(postCall.headers['X-CSRF-Token'], 'csrf-wave46-token');

    // 将 srv-cmt-1 标记已解决
    const cardWithTwo = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    assert.equal(findVNodes(cardWithTwo, (n) => n.props?.['data-testid'] === 'advisor-comment-item').length, 2);
    const resolveBtns = findVNodes(cardWithTwo, (n) => n.props?.['data-testid'] === 'advisor-comment-resolve-btn');
    await resolveBtns[1].props.onClick();
    await flushAsyncTasks(6);

    assert.ok(calls.some((c) => c.url.endsWith('/srv-cmt-1/resolve') && c.method === 'POST'));
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [194/204] SteeringAnnotationStudio.tsx 云端断网或 503 无损降级：提交审阅意见零崩溃自动暂存本地工作台', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const offlineFetch = async () => {
    throw new Error('network down');
  };

  const harness = createWave46SteeringStudioHarness(
    {
      content: pack.report,
      projectId: 'proj_offline_01',
      signedIn: true,
    },
    { fetchImpl: offlineFetch },
  );
  try {
    harness.render();
    await flushAsyncTasks(6);

    const card0 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    findVNodes(card0, (n) => n.props?.['data-testid'] === 'advisor-comment-body-input')[0].props.onChange({
      target: { value: '断网状态下新增的指导教师章节批注不得丢失。' },
    });
    const card1 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    await findVNodes(card1, (n) => n.props?.['data-testid'] === 'advisor-comment-submit-btn')[0].props.onClick();
    await flushAsyncTasks(6);

    const card2 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    const items = findVNodes(card2, (n) => n.props?.['data-testid'] === 'advisor-comment-item');
    assert.equal(items.length, 1);
    assert.match(collectVNodeText(items[0]), /断网状态下新增的指导教师章节批注不得丢失/u);
    assert.match(collectVNodeText(items[0]), /本地/u);
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [195/204] SteeringAnnotationStudio.tsx 只读观摩角色与服务端 403 权限拦截：渲染 role="alert" 且保留输入草稿', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const forbiddenFetch = async (url, init = {}) => {
    if ((init.method || 'GET').toUpperCase() === 'GET') {
      return { ok: true, status: 200, async json() { return { comments: [] }; } };
    }
    return {
      ok: false,
      status: 403,
      async json() {
        return { error: { code: 'permission_denied', message: '只读观摩成员无权发表审阅批注。' } };
      },
    };
  };

  const harness = createWave46SteeringStudioHarness(
    {
      content: pack.report,
      projectId: 'proj_perm_403',
      signedIn: true,
      csrfToken: 'csrf-403',
    },
    { fetchImpl: forbiddenFetch },
  );
  try {
    harness.render();
    await flushAsyncTasks(6);

    const card0 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    findVNodes(card0, (n) => n.props?.['data-testid'] === 'advisor-comment-body-input')[0].props.onChange({
      target: { value: '这是一条待核验权限的审阅草稿文本。' },
    });
    const card1 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    await findVNodes(card1, (n) => n.props?.['data-testid'] === 'advisor-comment-submit-btn')[0].props.onClick();
    await flushAsyncTasks(6);

    const card2 = findVNodes(
      harness.render(),
      (n) => n.props?.['data-testid'] === 'advisor-section-comments-card',
    )[0];
    const alerts = findVNodes(card2, (n) => n.props?.['data-testid'] === 'advisor-comment-error');
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].props.role, 'alert');
    assert.match(collectVNodeText(alerts[0]), /只读观摩成员无权发表审阅批注/u);
    const textarea = findVNodes(card2, (n) => n.props?.['data-testid'] === 'advisor-comment-body-input')[0];
    assert.equal(textarea.props.value, '这是一条待核验权限的审阅草稿文本。', '403 被拒时必须保留用户输入不清空');
  } finally {
    harness.unmount();
  }
});

test('CI-FE-24 [196/204] OfficeFileLibrary.tsx 首屏惰性边界：双模式均挂载 guest-cloud-claim-card 与分章合并说明且初始零加载 cloud-project-claim.ts', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  await withMockedOfficeApi(null, async () => {
    const standaloneHarness = createWave39OfficeFileLibraryHarness();
    const boundHarness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.questionnaire ?? null,
    });
    try {
      const treeA = standaloneHarness.render();
      const treeB = boundHarness.render();
      await flushAsyncTasks();

      assert.equal(
        standaloneHarness.getCloudClaimImportCount(),
        0,
        '无参挂载初始严禁同步或自动加载 @/lib/agent/cloud-project-claim',
      );
      assert.equal(
        boundHarness.getCloudClaimImportCount(),
        0,
        '绑定草稿挂载初始严禁加载 @/lib/agent/cloud-project-claim',
      );

      for (const tree of [treeA, treeB]) {
        const cards = findVNodes(
          tree,
          (n) => n.tag === 'details' && n.props?.['data-testid'] === 'guest-cloud-claim-card',
        );
        assert.equal(cards.length, 1, '必须挂载 [data-testid="guest-cloud-claim-card"]');
        const guide = findVNodes(cards[0], (n) => n.props?.['data-testid'] === 'section-cas-merge-guide');
        assert.equal(guide.length, 1);
        assert.match(collectVNodeText(guide[0]), /单章节乐观无冲突合并/u);
        assert.match(collectVNodeText(guide[0]), /allowSectionMerge/u);
      }
    } finally {
      standaloneHarness.unmount();
      boundHarness.unmount();
    }
  });
});

test('CI-FE-24 [197/204] OfficeFileLibrary.tsx 点击“读取我的团队云项目”实测：填充下拉框预选项目，未登录 401 提示 .edu.cn 高校邮箱验证', async () => {
  await withMockedOfficeApi(
    (url, method) => {
      if (url === '/api/projects' && method === 'GET') {
        return new Response(
          JSON.stringify({
            projects: [
              { id: 'proj_team_alpha', title: '社区老年助餐调查云项目', revision: 3 },
              { id: 'proj_team_beta', title: '青年文旅夜游消费云项目', revision: 1 },
            ],
          }),
          { status: 200 },
        );
      }
      return null;
    },
    async () => {
      const harness = createWave39OfficeFileLibraryHarness();
      try {
        harness.render();
        await flushAsyncTasks();
        const card0 = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(card0, (n) => n.props?.['data-testid'] === 'guest-cloud-load-projects-btn')[0].props.onClick();
        await flushAsyncTasks(8);

        const card1 = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        const selectEl = findVNodes(card1, (n) => n.props?.['data-testid'] === 'guest-cloud-project-select')[0];
        assert.ok(selectEl, '读取到云项目列表后应渲染下拉选择器');
        assert.equal(selectEl.props.value, 'proj_team_alpha');
      } finally {
        harness.unmount();
      }
    },
  );

  await withMockedOfficeApi(
    (url, method) => {
      if (url === '/api/projects' && method === 'GET') {
        return new Response(JSON.stringify({ error: { code: 'unauthenticated', message: '未登录' } }), {
          status: 401,
        });
      }
      return null;
    },
    async () => {
      const harnessUnauth = createWave39OfficeFileLibraryHarness();
      try {
        harnessUnauth.render();
        await flushAsyncTasks();
        const card0 = findVNodes(
          harnessUnauth.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(card0, (n) => n.props?.['data-testid'] === 'guest-cloud-load-projects-btn')[0].props.onClick();
        await flushAsyncTasks(8);

        const card1 = findVNodes(
          harnessUnauth.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        const errEl = findVNodes(card1, (n) => n.props?.['data-testid'] === 'guest-cloud-claim-error')[0];
        assert.ok(errEl);
        assert.match(collectVNodeText(errEl), /\.edu\.cn/u);
      } finally {
        harnessUnauth.unmount();
      }
    },
  );
});

test('CI-FE-24 [198/204] OfficeFileLibrary.tsx 外部注入 mutate 一键升舱端到端实测：携带 allowSectionMerge=true 并展示合并章节回执', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const mutateCalls = [];
  const claimedReceipts = [];

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      questionnaire: pack.design ?? pack.questionnaire ?? null,
      projectId: 'proj_claim_flagship_01',
      onClaimedToCloud: (res) => claimedReceipts.push(res),
      mutate: async (path, bodyPayload, method = 'POST') => {
        mutateCalls.push({ path, method, body: bodyPayload });
        if (method === 'GET' && path.endsWith('/questionnaire')) {
          return { revision: 0, design: null };
        }
        if (method === 'GET' && path.endsWith('/report')) {
          return { revision: 2, content: null };
        }
        if (method === 'POST' && path.endsWith('/questionnaire/versions')) {
          return { id: 'qv-1', projectId: 'proj_claim_flagship_01', revision: 1 };
        }
        if (method === 'POST' && path.endsWith('/report/versions')) {
          return {
            id: 'rv-3',
            projectId: 'proj_claim_flagship_01',
            revision: 3,
            mergedSectionIds: ['sec-3-sampling', 'sec-5-regression'],
          };
        }
        return {};
      },
    });
    try {
      harness.render();
      await flushAsyncTasks();
      assert.equal(harness.getCloudClaimImportCount(), 0);

      const card0 = findVNodes(
        harness.render(),
        (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
      )[0];
      findVNodes(card0, (n) => n.props?.['data-testid'] === 'claim-guest-draft-btn')[0].props.onClick();
      await flushAsyncTasks(10);

      assert.equal(harness.getCloudClaimImportCount(), 1, '点击升舱时按需加载一次 cloud-project-claim.ts');
      const reportPost = mutateCalls.find(
        (c) => c.method === 'POST' && c.path === '/api/projects/proj_claim_flagship_01/report/versions',
      );
      assert.ok(reportPost, '必须向 /report/versions 提交报告草稿');
      assert.equal(reportPost.body.allowSectionMerge, true, '默认必须附带 allowSectionMerge: true');
      assert.equal(reportPost.body.expectedRevision, 2);

      const qPost = mutateCalls.find(
        (c) => c.method === 'POST' && c.path === '/api/projects/proj_claim_flagship_01/questionnaire/versions',
      );
      assert.ok(qPost, '必须同步提交问卷版本');

      assert.equal(claimedReceipts.length, 1);
      assert.equal(claimedReceipts[0].status, 'claimed');

      const card1 = findVNodes(
        harness.render(),
        (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
      )[0];
      const receiptNode = findVNodes(card1, (n) => n.props?.['data-testid'] === 'guest-cloud-claim-receipt')[0];
      assert.ok(receiptNode);
      const receiptText = collectVNodeText(receiptNode);
      assert.match(receiptText, /proj_claim_flagship_01/u);
      assert.match(receiptText, /已无冲突合并 2 个章节/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [199/204] OfficeFileLibrary.tsx 无参默认模式一键升舱实测：自动拉取 /api/drafts 与 /api/session CSRF 令牌同步入库', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const draftId = '33333333-3333-4333-8333-333333333333';
  const postedReports = [];

  await withMockedOfficeApi(
    (url, method, init) => {
      if (url === '/api/drafts' && method === 'GET') {
        return new Response(
          JSON.stringify({
            scope: 'scope-wave39-test',
            drafts: [{ id: draftId, title: pack.report.title, updatedAt: '2026-12-01T10:00:00Z' }],
          }),
          { status: 200 },
        );
      }
      if (url === `/api/drafts/${draftId}` && method === 'GET') {
        return new Response(
          JSON.stringify({
            draft: {
              id: draftId,
              title: pack.report.title,
              content: pack.report,
              updatedAt: '2026-12-01T10:00:00Z',
            },
          }),
          { status: 200 },
        );
      }
      if (url === '/api/session' && method === 'GET') {
        return new Response(
          JSON.stringify({
            authenticated: true,
            csrfToken: 'csrf-session-auto-token',
          }),
          { status: 200 },
        );
      }
      if (url === '/api/projects/proj_standalone_88/report' && method === 'GET') {
        return new Response(JSON.stringify({ revision: 1, content: null }), { status: 200 });
      }
      if (url === '/api/projects/proj_standalone_88/report/versions' && method === 'POST') {
        postedReports.push({
          headers: init?.headers ?? {},
          body: JSON.parse(String(init?.body ?? '{}')),
        });
        return new Response(
          JSON.stringify({
            id: 'rv-standalone-2',
            projectId: 'proj_standalone_88',
            revision: 2,
            mergedSectionIds: [],
          }),
          { status: 201 },
        );
      }
      return null;
    },
    async () => {
      const harness = createWave39OfficeFileLibraryHarness();
      try {
        harness.render();
        await flushAsyncTasks();

        const card0 = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(card0, (n) => n.props?.['data-testid'] === 'guest-cloud-project-id-input')[0].props.onChange({
          target: { value: 'proj_standalone_88' },
        });
        const card1 = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(card1, (n) => n.props?.['data-testid'] === 'claim-guest-draft-btn')[0].props.onClick();
        await flushAsyncTasks(12);

        assert.equal(postedReports.length, 1);
        assert.equal(postedReports[0].headers['X-CSRF-Token'], 'csrf-session-auto-token');
        assert.equal(postedReports[0].body.allowSectionMerge, true);
        assert.equal(postedReports[0].body.expectedRevision, 1);
      } finally {
        harness.unmount();
      }
    },
  );
});

test('CI-FE-24 [200/204] OfficeFileLibrary.tsx 取消勾选分章合并与 409 同章冲突保护实测：严格省略 allowSectionMerge 并展示冲突告警', async () => {
  const [{ pack }] = await loadBenchmarkPacks();
  const capturedBodies = [];

  await withMockedOfficeApi(null, async () => {
    const harness = createWave39OfficeFileLibraryHarness({
      content: pack.report,
      projectId: 'proj_conflict_409',
      mutate: async (path, bodyPayload, method = 'POST') => {
        if (method === 'GET') return { revision: 4, content: null };
        capturedBodies.push(bodyPayload);
        throw new Error('报告第 4 章存在多人并发修改冲突，请先同步最新云端版本后核对合并。');
      },
    });
    try {
      harness.render();
      await flushAsyncTasks();

      const card0 = findVNodes(
        harness.render(),
        (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
      )[0];
      findVNodes(card0, (n) => n.props?.['data-testid'] === 'guest-cloud-section-merge-checkbox')[0].props.onChange({
        target: { checked: false },
      });

      const card1 = findVNodes(
        harness.render(),
        (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
      )[0];
      findVNodes(card1, (n) => n.props?.['data-testid'] === 'claim-guest-draft-btn')[0].props.onClick();
      await flushAsyncTasks(10);

      assert.equal(capturedBodies.length, 1);
      assert.equal(
        'allowSectionMerge' in capturedBodies[0],
        false,
        '取消勾选分章合并时请求体不得携带 allowSectionMerge=true',
      );

      const card2 = findVNodes(
        harness.render(),
        (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
      )[0];
      const errNode = findVNodes(card2, (n) => n.props?.['data-testid'] === 'guest-cloud-claim-error')[0];
      assert.ok(errNode);
      assert.equal(errNode.props.role, 'alert');
      assert.match(collectVNodeText(errNode), /多人并发修改冲突/u);
    } finally {
      harness.unmount();
    }
  });
});

test('CI-FE-24 [201/204] OfficeFileLibrary.tsx 未填写项目编号或会话未登录时点击升舱按钮拦截实测：零崩溃展示明确引导提示', async () => {
  await withMockedOfficeApi(
    (url, method) => {
      if (url === '/api/session' && method === 'GET') {
        return new Response(JSON.stringify({ authenticated: false }), { status: 200 });
      }
      return null;
    },
    async () => {
      const harness = createWave39OfficeFileLibraryHarness();
      try {
        harness.render();
        await flushAsyncTasks();

        // 1) 未填项目编号直接点击
        const card0 = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(card0, (n) => n.props?.['data-testid'] === 'claim-guest-draft-btn')[0].props.onClick();
        const cardMissingId = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        assert.match(
          collectVNodeText(findVNodes(cardMissingId, (n) => n.props?.['data-testid'] === 'guest-cloud-claim-error')[0]),
          /请先选择或输入目标团队云项目编号/u,
        );

        // 2) 填入编号但未登录会话
        findVNodes(cardMissingId, (n) => n.props?.['data-testid'] === 'guest-cloud-project-id-input')[0].props.onChange({
          target: { value: 'proj_need_login_01' },
        });
        const cardWithId = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        findVNodes(cardWithId, (n) => n.props?.['data-testid'] === 'claim-guest-draft-btn')[0].props.onClick();
        await flushAsyncTasks(10);

        const cardNeedAuth = findVNodes(
          harness.render(),
          (n) => n.props?.['data-testid'] === 'guest-cloud-claim-card',
        )[0];
        assert.match(
          collectVNodeText(findVNodes(cardNeedAuth, (n) => n.props?.['data-testid'] === 'guest-cloud-claim-error')[0]),
          /请先完成团队邮箱登录/u,
        );
      } finally {
        harness.unmount();
      }
    },
  );
});

test('CI-FE-24 [202/204] OfficeFileLibrary.tsx 首屏零包冲击 AST 门禁升级：cloud-project-claim 与八大交付附录引擎全部仅限动态加载', () => {
  const src = fs.readFileSync(new URL('../components/editors/OfficeFileLibrary.tsx', import.meta.url), 'utf8');
  const sf = ts.createSourceFile('OfficeFileLibrary.tsx', src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const staticValueImports = [];
  const dynamicImports = [];

  function walkAst(node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly && ts.isStringLiteral(node.moduleSpecifier)) {
      staticValueImports.push(node.moduleSpecifier.text);
    }
    if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      dynamicImports.push(node.arguments[0].text);
    }
    ts.forEachChild(node, walkAst);
  }
  walkAst(sf);

  for (const spec of [
    '@/lib/agent/cloud-project-claim',
    '@/lib/citation-provenance-ledger',
    '@/lib/page-budget-and-density-planner',
    '@/lib/cross-chapter-consistency-ledger',
    '@/lib/fdr-and-triangulation-weaver',
    '@/lib/blind-and-ai-compliance-ledger',
    '@/lib/defense-rehearsal-simulator',
    '@/lib/executive-policy-brief',
    '@/lib/competition-submission-bundle',
  ]) {
    assert.equal(
      staticValueImports.includes(spec),
      false,
      `OfficeFileLibrary.tsx 严禁顶层静态值导入 ${spec}`,
    );
    assert.ok(
      dynamicImports.includes(spec),
      `OfficeFileLibrary.tsx 必须按需动态 import("${spec}")`,
    );
  }
});

test('CI-FE-24 [203/204] SteeringAnnotationStudio.tsx 与 OfficeFileLibrary.tsx 全量按钮 type="button"、控件无障碍命名、零空 testid 与零违禁词 AST 门禁', () => {
  const targets = [
    ['SteeringAnnotationStudio.tsx', '../components/agent/studios/SteeringAnnotationStudio.tsx'],
    ['OfficeFileLibrary.tsx', '../components/editors/OfficeFileLibrary.tsx'],
  ];

  for (const [label, relUrl] of targets) {
    const src = fs.readFileSync(new URL(relUrl, import.meta.url), 'utf8');
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${label} 严禁包含裸十六进制色值`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${label} 严禁包含未转义禁用括号`);
    assert.doesNotMatch(src, WAVE41_BANNED_JARGON_RE, `${label} 严禁包含禁用工程黑话`);
    assert.doesNotMatch(
      src,
      /data-testid\s*=\s*(?:""|''|\{\s*(?:""|'')\s*\})/u,
      `${label} 严禁出现空字符串 data-testid=""`,
    );

    const sf = ts.createSourceFile(label, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const labelForIds = new Set();
    function collectLabels(node) {
      if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && node.tagName.getText(sf) === 'label') {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText(sf) === 'htmlFor' && prop.initializer) {
            labelForIds.add(prop.initializer.getText(sf));
          }
        }
      }
      ts.forEachChild(node, collectLabels);
    }
    collectLabels(sf);

    function hasEnclosingLabel(node) {
      let cur = node.parent;
      while (cur) {
        if (ts.isJsxElement(cur) && cur.openingElement.tagName.getText(sf) === 'label') return true;
        cur = cur.parent;
      }
      return false;
    }

    const untypedButtons = [];
    const unlabeledControls = [];
    function inspect(node) {
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName.getText(sf);
        const attrs = new Map();
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop)) {
            attrs.set(prop.name.getText(sf), prop.initializer ? prop.initializer.getText(sf) : 'true');
          }
        }
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (tag === 'button') {
          if (attrs.get('type') !== '"button"' && attrs.get('type') !== "'button'") {
            untypedButtons.push(`${label}:${line}`);
          }
        }
        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const idExpr = attrs.get('id');
          if (
            !hasEnclosingLabel(node) &&
            !attrs.has('aria-label') &&
            !attrs.has('aria-labelledby') &&
            !(idExpr && labelForIds.has(idExpr))
          ) {
            unlabeledControls.push(`${label}:${line}`);
          }
        }
      }
      ts.forEachChild(node, inspect);
    }
    inspect(sf);

    assert.deepEqual(untypedButtons, [], `${label} 所有 <button> 必须显式声明 type="button"`);
    assert.deepEqual(unlabeledControls, [], `${label} 所有表单控件必须绑定 <label> 或 aria-label`);
  }
});

test('CI-FE-24 [204/204] Wave 46 三份独占模块纯 LF 换行、零禁用括号、零裸色值与零焦点测试锁定 204 项总锁', () => {
  const wave46OwnedFiles = [
    '../components/agent/studios/SteeringAnnotationStudio.tsx',
    '../components/editors/OfficeFileLibrary.tsx',
    './national-award-rich-study-and-storyline-guard.test.mjs',
  ];
  const focusToken = ['.', 'on', 'ly'].join('');

  for (const rel of wave46OwnedFiles) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.equal(src.includes('\r\n'), false, `${rel} 必须保持纯 LF 换行`);
    assert.doesNotMatch(src, FORBIDDEN_BRACKETS_RE, `${rel} 严禁包含未转义禁用括号字面量`);
    assert.doesNotMatch(src, RAW_HEX_COLOR_RE, `${rel} 严禁出现裸十六进制色值`);
    assert.equal(src.includes(focusToken), false, `${rel} 严禁出现焦点测试锁定标记`);
  }
});

