import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import JSZip from 'jszip';
import sax from 'sax';
import sharp from 'sharp';
import ts from 'typescript';
import { buildPptx } from '../lib/editor-export.ts';
import {
  createEditorContent,
  EDITOR_LIMITS,
  parseEditorContent,
} from '../lib/editor-model.ts';
import * as editorModelMod from '../lib/editor-model.ts';
import { extractInlineBoldAnchors } from '../lib/inline-emphasis.ts';
import * as inlineEmphasisMod from '../lib/inline-emphasis.ts';
import { inspectOfficePackage } from '../lib/office-package.ts';
import { referenceToken } from '../lib/report-numbering.ts';
import * as reportStoryboardMod from '../lib/report-storyboard.ts';
import {
  confirmFinding,
  digestText,
  findingSignature,
  resultPayload,
} from '../lib/research-quality.ts';
import {
  DEFENSE_NOTE_SECTIONS,
  enrichDeckDefenseNotes,
  enrichSlideDefenseNotes,
  forgeNationalAwardRoadshowSlides,
  ROADSHOW_SLIDE_COUNT,
  ROADSHOW_STAGE_BLUEPRINTS,
} from '../lib/slide-deck-forger.ts';
import * as slideDeckForgerMod from '../lib/slide-deck-forger.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const glue = (left, right) => `${left}${right}`;
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const RAW_HEX_COLOR_RE = new RegExp(
  `${String.fromCharCode(0x23)}(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\b`,
  'u',
);
const P_ZERO_ROUNDING_RE = /\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu;
const CAUSAL_OVERREACH_RE = /直接导致|必然导致|导致了|(?<!不|未|并非)导致|直接驱动|直接决定|决定了|决定着|彻底消除/u;
const INTERNAL_JARGON_RE = new RegExp(
  `(?:\\b(?:${[
    glue('Q/', 'A'),
    glue('Re', 'Act'),
    glue('Epistemic', 'Graph'),
    glue('BY', 'OK'),
    glue('DA', 'G'),
    `${glue('Tra', 'ck')}\\s*[12]`,
  ].join('|')})\\b|${[
    glue('提示', '词'),
    glue('大模', '型'),
    glue('算', '子'),
    glue('沙', '盒'),
    glue('有向', '图'),
  ].join('|')})`,
  'u',
);

const renderSvgToPng = async svg =>
  new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());

function parseSlideXmlRuns(xml) {
  const paragraphs = [];
  let currentPara = null;
  let currentRun = null;
  let inText = false;

  const parser = sax.parser(true, { xmlns: true });
  parser.onerror = err => {
    throw err;
  };
  parser.onopentag = node => {
    if (node.name === 'a:p') {
      currentPara = [];
    } else if (node.name === 'a:r' && currentPara) {
      currentRun = { bold: false, lang: '', latin: '', ea: '', text: '' };
    } else if (node.name === 'a:rPr' && currentRun) {
      currentRun.bold = node.attributes.b?.value === '1' || node.attributes.b?.value === 'true';
      currentRun.lang = node.attributes.lang?.value ?? '';
    } else if (node.name === 'a:latin' && currentRun) {
      currentRun.latin = node.attributes.typeface?.value ?? '';
    } else if (node.name === 'a:ea' && currentRun) {
      currentRun.ea = node.attributes.typeface?.value ?? '';
    } else if (node.name === 'a:t' && currentRun) {
      inText = true;
    }
  };
  parser.ontext = txt => {
    if (inText && currentRun) currentRun.text += txt;
  };
  parser.onclosetag = name => {
    if (name === 'a:t') {
      inText = false;
    } else if (name === 'a:r' && currentPara && currentRun) {
      currentPara.push(currentRun);
      currentRun = null;
    } else if (name === 'a:p' && currentPara) {
      if (currentPara.length > 0) paragraphs.push(currentPara);
      currentPara = null;
    }
  };
  parser.write(xml).close();
  return paragraphs;
}

function extractXmlTextTokens(xml) {
  return parseSlideXmlRuns(xml).flatMap(para => para.map(run => run.text));
}

function assertRoadshowCleanProse(text, context, allowBold = false) {
  assert.equal(typeof text, 'string', `${context}: expected string`);
  assert.doesNotMatch(text, FORBIDDEN_BRACKETS_RE, `${context}: 0 forbidden brackets`);
  assert.doesNotMatch(text, RAW_HEX_COLOR_RE, `${context}: 0 raw hex literals`);
  assert.doesNotMatch(text, P_ZERO_ROUNDING_RE, `${context}: 0 p=0.000 rounding`);
  assert.doesNotMatch(text, CAUSAL_OVERREACH_RE, `${context}: 0 cross-sectional causal overreach`);
  assert.doesNotMatch(text, INTERNAL_JARGON_RE, `${context}: 0 internal tech jargon`);
  if (!allowBold) {
    assert.equal(text.includes('**'), false, `${context}: 0 raw ** allowed`);
  }
}

async function buildGrandFinalsContentFixture(classification = 'public') {
  const result = {
    id: 'res-tea-1',
    title: '溯源核验与青年复购比例分层结果',
    sourceName: '县域实地抽样调查库',
    sourceUrl: 'https://stats.zj.gov.cn/col/col1229036/index.html',
    sourceHash: 'b'.repeat(64),
    resultHash: '0'.repeat(64),
    classification,
    method: 'frequency',
    n: 1248,
    total: 1400,
    headers: ['细分客群', '有效样本', '复购转化率'],
    rows: [
      ['文化共鸣型', 412, 0.684],
      ['性价比导向型', 486, 0.312],
      ['节庆礼赠型', 350, 0.529],
    ],
    metrics: [
      { label: '有效样本', value: 1248 },
      { label: '轮廓系数', value: 0.447 },
    ],
    warnings: ['三阶段不等概率抽样方差校准 Deff = 1.42'],
  };
  result.resultHash = await digestText(JSON.stringify(resultPayload(result)));

  const content = createEditorContent();
  content.version = 2;
  content.title = '茶韵寻踪，数智焕新：县域地理标志茶品牌青年复购转化机制调查';
  content.subtitle = '基于三阶段不等概率抽样与多模型交叉验证的实证研究';
  content.quality = { version: 1, results: [result], findings: [] };

  const confirmed = confirmFinding(
    {
      id: 'find-1',
      title: '批次数字溯源显著提升青年客群复购转化意愿',
      question: '包装文化感知与产地数字溯源如何协同提升复购率？',
      evidenceIds: ['res-tea-1'],
      interpretation:
        '控制价格敏感度与饮茶年限后，扫码完成烘焙批次溯源核验与复购意愿呈稳健正向关联（优势比 OR = 2.84，p < 0.0001），文化共鸣型客群复购率达 68.4%',
      alternatives: '排除了节假日促销折扣单独解释，但仍需后续面板数据核验长期留存',
      scope: '核心产销县域十二个街道终端门店有效样本 1,248 份',
      action: '面向茶业专班与龙头合作社推行一罐一码批次轻量化溯源改造，并投放百元档冷泡试饮引流包',
      status: 'draft',
      confirmedHashes: {},
    },
    content.quality,
  );
  content.quality.findings = [confirmed];

  content.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: "针对县域茶企青年触达断层痛点，团队采用三阶段不等概率抽样回收有效问卷 1,248 份（有效回收率 89.1%，设计效应 Deff = 1.42）。核心量表 Cronbach's α = 0.892，KMO = 0.864；二元 Logistic 回归显示溯源核验优势比 OR = 2.84（p < 0.0001），聚类轮廓系数 0.447。",
      source: '',
    },
    {
      id: 'sec-bg',
      title: '一、现实决策张力与前哨探索预研',
      body: '传统原叶茶礼盒毛利收窄而新式现制茶饮加速分流，前期双人独立编码万余条电商评论提炼出产地真伪顾虑与冲泡门槛两大痛点，映射至正式问卷五大潜变量构念。',
      source: '',
    },
    {
      id: 'sec-samp',
      title: '二、三阶段抽样方案与四阶数据清洗',
      body: '按乡镇产值规模实施三阶段不等概率抽样（设计效应 Deff = 1.42），经跳答逻辑核验、测谎题筛查、时长截尾与游程随机性检验后保留有效问卷 1,248 份。',
      source: '',
      blocks: [
        {
          id: 'blk-t1',
          kind: 'table',
          text: '细分客群样本分布',
          evidenceId: 'res-tea-1',
          valueColumn: 1,
        },
      ],
    },
    {
      id: 'sec-rel',
      title: '三、量表信效度与共同方法偏差检验',
      body: "五大核心潜变量 Cronbach's α = 0.892，KMO = 0.864，Harman 单因子首主成分方差解释率为 29.4%，低于 40% 经验警戒线。",
      source: '',
    },
    {
      id: 'sec-mod',
      title: '四、核心归因回归与多模型对比验证',
      body: `如 ${referenceToken('table', 'blk-t1')} 所示，扫码溯源核验显著正向预测复购意愿（OR = 2.84，$\\chi^2(2)=48.62$，p < 0.0001），Bootstrap 中介效应占比达 38.6%。`,
      source: '',
      findingIds: ['find-1'],
      findingSnapshots: { 'find-1': findingSignature(confirmed) },
    },
    {
      id: 'sec-seg',
      title: '五、异质性聚类分群与外生交叉核验',
      body: '四群组聚类平均轮廓系数 0.447，引入未参与聚类的月均购茶支出与复购频次开展 Kruskal-Wallis H 检验均显著（p < 0.0001）。',
      source: '',
    },
    {
      id: 'sec-kano',
      title: '六、重要度绩效象限与需求属性定级',
      body: '农残检测批次透明属于必备型底线属性，冷泡便捷小罐属于高弹性魅力型属性，而外盒浮雕装饰落入无差异象限（p = 0.318）。',
      source: '',
    },
    {
      id: 'sec-act',
      title: '七、四要素行动矩阵、平行试点与推论边界',
      body: '由县域茶业专班联合质检中心在六家样板店开展六周平行对照试点，若连续两周扫码核验率低于 12% 则触发止损回调；横截面数据仅作相关推论。',
      source: '',
    },
  ];

  return content;
}

// ============================================================================
// Group 1 (Tests 01-10): 10-Slide Roadshow Blueprint & Deck Forger Contract
// ============================================================================

test('CI-FE-27.01 — ROADSHOW_STAGE_BLUEPRINTS is frozen and defines the exact 10-slide Grand-Finals sequence', () => {
  assert.equal(ROADSHOW_SLIDE_COUNT, 10);
  assert.equal(Object.isFrozen(ROADSHOW_STAGE_BLUEPRINTS), true);
  assert.equal(ROADSHOW_STAGE_BLUEPRINTS.length, 10);
  assert.deepEqual(
    ROADSHOW_STAGE_BLUEPRINTS.map(b => b.stageId),
    [
      'cover_proposition',
      'decision_tension',
      'sampling_and_cleaning',
      'reliability_and_cmb',
      'attribution_and_model_pk',
      'heterogeneity_segments',
      'ipa_kano_priority',
      'four_element_action_matrix',
      'pilot_and_stop_loss',
      'inference_boundaries',
    ],
  );
  for (const bp of ROADSHOW_STAGE_BLUEPRINTS) {
    assertRoadshowCleanProse(bp.stageLabel, `blueprint(${bp.stageId}).stageLabel`);
    assertRoadshowCleanProse(bp.judgeQuestion, `blueprint(${bp.stageId}).judgeQuestion`);
    assertRoadshowCleanProse(bp.boundaryStatement, `blueprint(${bp.stageId}).boundaryStatement`);
  }
});

test('CI-FE-27.02 — forgeNationalAwardRoadshowSlides produces 10 schema-valid slides passing parseEditorContent with zero input mutation', async () => {
  const content = await buildGrandFinalsContentFixture();
  const snapshotBefore = structuredClone(content);

  const slides = forgeNationalAwardRoadshowSlides(content);
  assert.deepEqual(content, snapshotBefore, 'Forger must never mutate caller EditorContent');
  assert.equal(slides.length, 10);

  const updated = parseEditorContent({ ...content, slides });
  assert.equal(updated.slides.length, 10);
  assert.equal(new Set(updated.slides.map(s => s.id)).size, 10);
});

test('CI-FE-27.03 — Slide 1 uses cover layout, preserves dual-segment study title, and foregrounds sample/Deff anchors', async () => {
  const content = await buildGrandFinalsContentFixture();
  const [cover] = forgeNationalAwardRoadshowSlides(content);

  assert.equal(cover.layout, 'cover');
  assert.equal(cover.title, content.title);
  assert.equal(cover.aside, '');
  const anchors = extractInlineBoldAnchors(cover.body);
  assert.ok(anchors.length >= 2, 'Cover body must carry >= 2 bold scan anchors');
  assert.ok(anchors.some(a => a.includes('1248')));
  assert.ok(anchors.some(a => a.includes('Deff = 1.42')));
});

test('CI-FE-27.04 — Slides 2-10 use Action Titles (结论先行) and two-column contrast cards with **...** scan anchors', async () => {
  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);

  for (const slide of slides.slice(1)) {
    assert.equal(slide.layout, 'two-column', `${slide.id} should use two-column layout`);
    assert.ok(
      slide.title.length >= 16 && slide.title.length <= 140,
      `${slide.id} Action Title must be substantive (got ${slide.title.length} chars): ${slide.title}`,
    );
    assert.doesNotMatch(
      slide.title,
      /^(?:第[一二三四五六七八九十]+章|目录|背景介绍|数据分析|结论与建议)$/u,
      `${slide.id} must use an Action Title, never a bare TOC label`,
    );
    assert.ok(
      extractInlineBoldAnchors(slide.body).length >= 1,
      `${slide.id} body must contain >= 1 **...** scan anchor`,
    );
    assert.ok(
      extractInlineBoldAnchors(slide.aside).length >= 2,
      `${slide.id} two-column aside must contain >= 2 **...** scan anchors`,
    );
  }
});

test('CI-FE-27.05 — forgeNationalAwardRoadshowSlides weaves real empirical metrics and confirmed findings into deck anchors', async () => {
  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);
  const allSlideCopy = slides.map(s => `${s.title}\n${s.body}\n${s.aside}`).join('\n');

  for (const expectedMetric of [
    '1248',
    '89.1%',
    'Deff = 1.42',
    "Cronbach's α = 0.892",
    'KMO = 0.864',
    'OR = 2.84',
    '0.447',
    '一罐一码',
  ]) {
    assert.ok(
      allSlideCopy.includes(expectedMetric),
      `Expected empirical metric/action "${expectedMetric}" in forged roadshow deck`,
    );
  }
});

test('CI-FE-27.06 — Starter template without empirical results never fabricates fake sample sizes or fake parameter values', () => {
  const blank = createEditorContent();
  const slides = forgeNationalAwardRoadshowSlides(blank);

  assert.equal(slides.length, 10);
  const parsed = parseEditorContent({ ...blank, slides });
  assert.equal(parsed.slides.length, 10);

  const combined = slides.map(s => `${s.title}\n${s.body}\n${s.aside}`).join('\n');
  assert.doesNotMatch(combined, /n\s*=\s*\d+/iu, 'Starter template must not invent a fake sample size n');
  assert.doesNotMatch(combined, /OR\s*=\s*\d+\.\d+/iu, 'Starter template must not invent a fake OR');
  assert.doesNotMatch(combined, /α\s*=\s*0\.\d+/iu, 'Starter template must not invent a fake alpha');
});

test('CI-FE-27.07 — Simulated snapshots trigger explicit simulation honesty disclosures while public snapshots stay clean', async () => {
  const simContent = await buildGrandFinalsContentFixture('simulated');
  const simSlides = forgeNationalAwardRoadshowSlides(simContent);
  assert.match(simSlides[0].body, /教学模拟演练快照/u);
  assert.match(simSlides[0].notes, /模拟演练数据仅用于方法流程演示/u);

  const pubContent = await buildGrandFinalsContentFixture('public');
  const pubSlides = forgeNationalAwardRoadshowSlides(pubContent);
  assert.doesNotMatch(pubSlides[0].body, /教学模拟演练快照/u);
});

test('CI-FE-27.08 — forgeNationalAwardRoadshowSlides heals causal overreach, p=0.000, forbidden brackets, hex literals, and tech jargon', async () => {
  const dirty = await buildGrandFinalsContentFixture();
  dirty.report[1].body =
    `\u300c前哨预研\u300d\u3010痛点核查\u3011由于价格偏高直接导致复购流失（p = 0.000，色值 ${String.fromCharCode(0x23)}0F766E），通过${glue('大模', '型')}与${glue('算', '子')}${glue('沙', '盒')}直接驱动转化率提升。`;
  dirty.quality.findings[0] = confirmFinding(
    {
      ...dirty.quality.findings[0],
      status: 'draft',
      confirmedHashes: {},
      interpretation: '包装感知直接决定了复购行为（p=0.000），彻底消除了渠道摩擦',
    },
    dirty.quality,
  );
  dirty.report[4].findingSnapshots = { 'find-1': findingSignature(dirty.quality.findings[0]) };

  const slides = forgeNationalAwardRoadshowSlides(dirty);
  for (const slide of slides) {
    assertRoadshowCleanProse(slide.title, `${slide.id}.title`, false);
    assertRoadshowCleanProse(slide.body, `${slide.id}.body`, true);
    assertRoadshowCleanProse(slide.aside, `${slide.id}.aside`, true);
    assertRoadshowCleanProse(slide.notes, `${slide.id}.notes`, false);
  }
});

test('CI-FE-27.09 — Inline LaTeX formulas and [[...]] cross-reference tokens resolve to clean Unicode slide text without raw TeX', async () => {
  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);
  const allVisible = slides.map(s => `${s.title}\n${s.body}\n${s.aside}\n${s.notes}`).join('\n');

  assert.doesNotMatch(allVisible, /\[\[(?:图|表|式|引):/u);
  assert.doesNotMatch(allVisible, /\\(?:chi|beta|alpha|frac|left|right)\b/u);
});

test('CI-FE-27.10 — Custom idPrefix sanitization and extreme 11,000-char chapter bodies stay strictly inside EDITOR_LIMITS without broken **', async () => {
  const content = await buildGrandFinalsContentFixture();
  content.report[1].body = `${'县域茶饮消费场景分层抽样调查记录与渠道访谈纪要。'.repeat(420)}`;
  const slides = forgeNationalAwardRoadshowSlides(content, { idPrefix: 'final:gold/2026!' });

  assert.ok(slides[0].id.startsWith('finalgold2026-01-'));
  for (const s of slides) {
    assert.ok(s.title.length <= 150);
    assert.ok(s.body.length <= EDITOR_LIMITS.slideBody);
    assert.ok(s.aside.length <= EDITOR_LIMITS.slideBody);
    assert.ok(s.notes.length <= 6000);
    const doubleStarCount = (s.body.match(/(?<!\*)\*\*(?!\*)/gu) ?? []).length;
    assert.equal(doubleStarCount % 2, 0, `${s.id} body must never clip inside an open **...** span`);
  }
});

// ============================================================================
// Group 2 (Tests 11-18): 4-Part Adversarial Q&A Speaker Defense Notes Engine
// ============================================================================

test('CI-FE-27.11 — Every forged slide carries all 4 DEFENSE_NOTE_SECTIONS in canonical order', async () => {
  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);

  assert.deepEqual(DEFENSE_NOTE_SECTIONS, [
    '预判评委追问',
    '正面应答话术',
    '证据章节定位',
    '截面推论边界',
  ]);

  for (const slide of slides) {
    let lastPos = -1;
    for (const heading of DEFENSE_NOTE_SECTIONS) {
      const pos = slide.notes.indexOf(`${heading}：`);
      assert.ok(pos > lastPos, `${slide.id}.notes must include "${heading}：" in order`);
      lastPos = pos;
    }
  }
});

test('CI-FE-27.12 — enrichSlideDefenseNotes binds exact linked report section title and object ResultSnapshot n', async () => {
  const content = await buildGrandFinalsContentFixture();
  const customSlide = {
    id: 'custom-model-slide',
    title: '扫码溯源核验与青年复购率显著正相关',
    body: '核心解释变量 **优势比 OR = 2.84**，显著高于基准组。',
    aside: '稳健检验：**Bootstrap 5,000 次重抽样**',
    notes: '',
    layout: 'chart',
    reportLink: {
      version: 2,
      sectionId: 'sec-mod',
      sectionHash: 'a'.repeat(64),
      slideHash: 'b'.repeat(64),
    },
    objects: [
      {
        id: 'obj-1',
        kind: 'table',
        evidenceId: 'res-tea-1',
        valueColumn: 1,
        chartType: 'bar',
        text: '',
        shape: 'rect',
        assetId: 'arrow-flow',
        color: `${String.fromCharCode(0x23)}0F766E`,
        fontSize: 16,
        align: 'left',
        x: 5,
        y: 20,
        width: 80,
        height: 60,
        rotation: 0,
        opacity: 1,
      },
    ],
  };

  const notes = enrichSlideDefenseNotes(customSlide, { content, slideIndex: 4 });
  assert.match(notes, /证据章节定位：详见正文“四、核心归因回归与多模型对比验证”/u);
  assert.match(notes, /关联实证表图“溯源核验与青年复购比例分层结果”（有效样本 n = 1248）/u);
});

test('CI-FE-27.13 — enrichSlideDefenseNotes weaves slide **...** anchors into response cues while stripping all raw **', () => {
  const slide = {
    id: 's-sampling',
    title: '三阶段抽样控制方差膨胀',
    body: '通过 **三阶段 PPS 抽样** 与 **游程随机性检验** 保障样本质量。',
    aside: '校准参数：**Deff = 1.42**',
    notes: '',
    layout: 'two-column',
  };

  const notes = enrichSlideDefenseNotes(slide, { stageId: 'sampling_and_cleaning' });
  assert.match(notes, /三阶段 PPS 抽样、游程随机性检验、Deff = 1\.42/u);
  assert.equal(notes.includes('**'), false);
});

test('CI-FE-27.14 — enrichSlideDefenseNotes preserves user speaker prompts when preserveExistingNotes=true and is idempotent', () => {
  const slide = {
    id: 's-custom',
    title: '分群画像与差异化触达',
    body: '锁定 **文化共鸣型客群** 为首发引流对象。',
    aside: '',
    notes: '主讲人二号接棒，控制语速在一分钟内。',
    layout: 'content',
  };

  const firstPass = enrichSlideDefenseNotes(slide, { preserveExistingNotes: true });
  assert.match(firstPass, /^讲稿提示：主讲人二号接棒，控制语速在一分钟内。/u);
  for (const heading of DEFENSE_NOTE_SECTIONS) {
    assert.ok(firstPass.includes(`${heading}：`));
  }

  const secondPass = enrichSlideDefenseNotes(
    { ...slide, notes: firstPass },
    { preserveExistingNotes: true },
  );
  assert.equal(secondPass, firstPass, 'Second enrichment pass must be 100% idempotent');
});

test('CI-FE-27.15 — enrichSlideDefenseNotes regenerates fresh structured notes when preserveExistingNotes=false', () => {
  const slide = {
    id: 's-regen',
    title: '平行对照试点与止损红线',
    body: '设定 **12% 扫码核验率止损线**。',
    aside: '',
    notes: '旧版零散草稿备注。',
    layout: 'content',
  };

  const refreshed = enrichSlideDefenseNotes(slide, {
    stageId: 'pilot_and_stop_loss',
    preserveExistingNotes: false,
  });
  assert.equal(refreshed.includes('旧版零散草稿备注'), false);
  assert.match(refreshed, /止损熔断红线与回调预案/u);
});

test('CI-FE-27.16 — Stage inference maps standalone slides by topic keywords to their matching judge focus', () => {
  const clusterSlide = {
    id: 'free-1',
    title: '基于消费行为的客群聚类细分画像',
    body: '四群组聚类轮廓清晰，引入外生支出变量交叉核验。',
    aside: '',
    notes: '',
    layout: 'content',
  };
  const pilotSlide = {
    id: 'free-2',
    title: '门店平行对照试点与预算止损风险预案',
    body: '开展六周对照实验并设定熔断回调线。',
    aside: '',
    notes: '',
    layout: 'content',
  };

  assert.match(enrichSlideDefenseNotes(clusterSlide, { slideIndex: 5 }), /未入模外生行为指标/u);
  assert.match(enrichSlideDefenseNotes(pilotSlide, { slideIndex: 8 }), /量化止损熔断红线/u);
});

test('CI-FE-27.17 — enrichDeckDefenseNotes enriches every slide in an existing deck without mutating input content', () => {
  const content = createEditorContent();
  const originalNotes = content.slides.map(s => s.notes);
  const enrichedSlides = enrichDeckDefenseNotes(content);

  assert.deepEqual(
    content.slides.map(s => s.notes),
    originalNotes,
    'enrichDeckDefenseNotes must not mutate content.slides',
  );
  assert.equal(enrichedSlides.length, content.slides.length);
  for (const slide of enrichedSlides) {
    for (const heading of DEFENSE_NOTE_SECTIONS) {
      assert.ok(slide.notes.includes(`${heading}：`));
    }
  }
});

test('CI-FE-27.18 — Enriched defense notes enforce 0 brackets, 0 raw **, 0 hex, 0 p=0.000, 0 causal overreach, and 0 tech jargon', async () => {
  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);
  for (const slide of slides) {
    assertRoadshowCleanProse(slide.notes, `${slide.id}.notes`, false);
  }
});

// ============================================================================
// Group 3 (Tests 19-30): `buildPptx` Standard-Slide Rich Bold & End-to-End Deck Audit
// ============================================================================

test('CI-FE-27.19 — buildPptx renders **...** scan anchors in cover, content, and two-column slides as native <a:rPr b="1"> runs with 0 raw **', async () => {
  const content = createEditorContent();
  content.slides = [
    {
      id: 'std-cover',
      layout: 'cover',
      title: '青年茶饮消费实证研究',
      body: '核心底座：**有效样本 n = 1,248** · **Deff = 1.42**',
      aside: '',
      notes: '封面备注',
    },
    {
      id: 'std-content',
      layout: 'content',
      title: '构念信效度稳健达标',
      body: "量表内部一致性 **Cronbach's α = 0.892**\n取样适切性 **KMO = 0.864**",
      aside: '',
      notes: '正文页备注',
    },
    {
      id: 'std-two',
      layout: 'two-column',
      title: '溯源核验显著提升复购意愿',
      body: '主效应 **优势比 OR = 2.84**（p < 0.0001）\n中介占比 **38.6%**',
      aside: '侧栏核验：**5,000 次 Bootstrap**\n外生检验：**Kruskal-Wallis H**',
      notes: '双栏页备注',
    },
  ];

  const bytes = new Uint8Array(await (await buildPptx(content, renderSvgToPng)).arrayBuffer());
  assert.equal(inspectOfficePackage(bytes, 'pptx').kind, 'pptx');
  const zip = await JSZip.loadAsync(bytes);

  const expectedAnchorsBySlide = [
    ['有效样本 n = 1,248', 'Deff = 1.42'],
    ["Cronbach's α = 0.892", 'KMO = 0.864'],
    ['优势比 OR = 2.84', '38.6%', '5,000 次 Bootstrap', 'Kruskal-Wallis H'],
  ];

  for (let i = 0; i < 3; i++) {
    const xml = await zip.file(`ppt/slides/slide${i + 1}.xml`).async('string');
    const paras = parseSlideXmlRuns(xml);
    const allRuns = paras.flat();
    const boldTexts = allRuns.filter(r => r.bold).map(r => r.text);
    for (const anchor of expectedAnchorsBySlide[i]) {
      assert.ok(
        boldTexts.some(t => t.includes(anchor)),
        `Slide ${i + 1} expected bold run for "${anchor}", got: ${boldTexts.join(' | ')}`,
      );
    }
    const joinedText = allRuns.map(r => r.text).join('');
    assert.equal(joinedText.includes('**'), false, `Slide ${i + 1} must leave 0 raw **`);
  }
});

test('CI-FE-27.20 — Every rich bold and plain run in standard PPTX slides declares lang="zh-CN" and Microsoft YaHei typeface', async () => {
  const content = createEditorContent();
  content.slides = [
    {
      id: 'font-lang-two',
      layout: 'two-column',
      title: '中英数字混排字族与语言声明核验',
      body: '第一行含 **三阶段 PPS 抽样** 与 English 指标。\n第二行含 **OR = 2.84**。',
      aside: '对照栏含 **Deff = 1.42** 与稳健标准误。',
      notes: '讲稿核验。',
    },
  ];

  const zip = await JSZip.loadAsync(await (await buildPptx(content)).arrayBuffer());
  const xml = await zip.file('ppt/slides/slide1.xml').async('string');
  const allRuns = parseSlideXmlRuns(xml).flat();

  assert.ok(allRuns.length >= 8);
  for (const run of allRuns) {
    assert.equal(run.lang, 'zh-CN', `Run "${run.text}" must declare lang="zh-CN"`);
    assert.equal(run.latin, 'Microsoft YaHei', `Run "${run.text}" must declare latin Microsoft YaHei`);
    assert.equal(run.ea, 'Microsoft YaHei', `Run "${run.text}" must declare East Asian Microsoft YaHei`);
  }
});

test('CI-FE-27.21 — Multi-line body and aside with **...** anchors split into distinct OOXML <a:p> paragraphs preserving line breaks', async () => {
  const content = createEditorContent();
  content.slides = [
    {
      id: 'multiline-bold',
      layout: 'two-column',
      title: '多段换行结构保真测试',
      body: '条目一：**抽样框分层**\n条目二：**游程随机检验**\n条目三：**加权方差估计**',
      aside: '侧栏一：**信度 0.892**\n侧栏二：**效度 0.864**',
      notes: '',
    },
  ];

  const zip = await JSZip.loadAsync(await (await buildPptx(content)).arrayBuffer());
  const xml = await zip.file('ppt/slides/slide1.xml').async('string');
  const paraStrings = parseSlideXmlRuns(xml).map(p => p.map(r => r.text).join(''));

  assert.deepEqual(paraStrings, [
    '多段换行结构保真测试',
    '条目一：抽样框分层',
    '条目二：游程随机检验',
    '条目三：加权方差估计',
    '侧栏一：信度 0.892',
    '侧栏二：效度 0.864',
    '01',
  ]);
});

test('CI-FE-27.22 — Standard PPTX slides preserve *p < 0.05, **p < 0.01, ***p < 0.001, and 0.642*** alongside **...** bold anchors', async () => {
  const content = createEditorContent();
  content.slides = [
    {
      id: 'stars-two',
      layout: 'two-column',
      title: '显著性星号与扫视锚点同页共存核验',
      body: '主效应 β = 0.642***，稳健项 0.418**，依托 **二元 Logistic 回归** 验证假设。',
      aside: '显著性图例：*p < 0.05，**p < 0.01，***p < 0.001；核心指标 **OR = 2.84**。',
      notes: '备注同步保留 *p < 0.05，**p < 0.01，***p < 0.001 与 **锚点剥离**。',
    },
  ];

  const zip = await JSZip.loadAsync(await (await buildPptx(content)).arrayBuffer());
  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
  const joined = extractXmlTextTokens(slideXml).join('');

  assert.ok(joined.includes('0.642***'));
  assert.ok(joined.includes('0.418**'));
  assert.ok(joined.includes('*p < 0.05'));
  assert.ok(joined.includes('**p < 0.01'));
  assert.ok(joined.includes('***p < 0.001'));

  const scrubbed = joined
    .replace(/\*\*\*p < 0\.001/gu, '')
    .replace(/\*\*p < 0\.01/gu, '')
    .replace(/0\.642\*\*\*/gu, '')
    .replace(/0\.418\*\*/gu, '');
  assert.equal(scrubbed.includes('**'), false, `Zero stray ** allowed: ${scrubbed}`);

  const notesXml = await zip.file('ppt/notesSlides/notesSlide1.xml').async('string');
  const notesText = extractXmlTextTokens(notesXml).join('');
  assert.ok(notesText.includes('*p < 0.05，**p < 0.01，***p < 0.001'));
  assert.ok(notesText.includes('锚点剥离'));
  assert.equal(
    notesText.replace(/\*\*\*p < 0\.001/gu, '').replace(/\*\*p < 0\.01/gu, '').includes('**'),
    false,
  );
});

test('CI-FE-27.23 — Exact EMU cx/cy box geometry stays byte-for-byte identical between plain slides and **...** bold-anchor slides', async () => {
  const plain = createEditorContent();
  plain.slides = ['cover', 'content', 'two-column'].map((layout, idx) => ({
    id: `plain-${idx}`,
    layout,
    title: `标题 ${idx + 1}`,
    body: '第一行指标说明\n第二行补充说明',
    aside: layout === 'two-column' ? '侧栏对照说明' : '',
    notes: '备注',
  }));

  const bolded = createEditorContent();
  bolded.slides = ['cover', 'content', 'two-column'].map((layout, idx) => ({
    id: `bold-${idx}`,
    layout,
    title: `标题 ${idx + 1}`,
    body: '第一行 **指标说明**\n第二行 **补充说明**',
    aside: layout === 'two-column' ? '侧栏 **对照说明**' : '',
    notes: '备注',
  }));

  const plainZip = await JSZip.loadAsync(await (await buildPptx(plain)).arrayBuffer());
  const boldZip = await JSZip.loadAsync(await (await buildPptx(bolded)).arrayBuffer());

  assert.match(
    await boldZip.file('ppt/presentation.xml').async('string'),
    /cx="12192000" cy="6858000"/u,
  );

  for (let i = 1; i <= 3; i++) {
    const pXml = await plainZip.file(`ppt/slides/slide${i}.xml`).async('string');
    const bXml = await boldZip.file(`ppt/slides/slide${i}.xml`).async('string');
    const pExt = [...pXml.matchAll(/<a:ext cx="\d+" cy="\d+"\/>/gu)].map(m => m[0]);
    const bExt = [...bXml.matchAll(/<a:ext cx="\d+" cy="\d+"\/>/gu)].map(m => m[0]);
    assert.deepEqual(bExt, pExt, `Slide ${i} shape <a:ext cx cy> dimensions must match identically`);
  }
});

test('CI-FE-27.24 — Plain slides without **...** preserve single-run-per-line stream and never mutate caller content', async () => {
  const content = createEditorContent();
  const snapshot = structuredClone(content);
  const zip = await JSZip.loadAsync(await (await buildPptx(content)).arrayBuffer());

  assert.deepEqual(content, snapshot);
  for (const [idx, slide] of content.slides.entries()) {
    const xml = await zip.file(`ppt/slides/slide${idx + 1}.xml`).async('string');
    assert.deepEqual(extractXmlTextTokens(xml), [
      slide.title,
      ...slide.body.split('\n'),
      ...(slide.layout === 'two-column' ? [slide.aside] : []),
      String(idx + 1).padStart(2, '0'),
    ]);
  }
});

test('CI-FE-27.25 — Accidental **...** inside slide.title or slide.notes is stripped cleanly without leaving raw **', async () => {
  const content = createEditorContent();
  content.slides = [
    {
      id: 'accidental-title-bold',
      layout: 'content',
      title: '结论先行：**溯源核验显著提升复购转化**',
      body: '正文单行说明。',
      aside: '',
      notes: '答辩提醒：强调 **三阶段抽样** 的代表性边界。',
    },
  ];

  const zip = await JSZip.loadAsync(await (await buildPptx(content)).arrayBuffer());
  const slideTokens = extractXmlTextTokens(await zip.file('ppt/slides/slide1.xml').async('string'));
  assert.equal(slideTokens[0], '结论先行：溯源核验显著提升复购转化');
  assert.equal(slideTokens.join('').includes('**'), false);

  const notesTokens = extractXmlTextTokens(await zip.file('ppt/notesSlides/notesSlide1.xml').async('string'));
  assert.ok(notesTokens.join('').includes('强调 三阶段抽样 的代表性边界'));
  assert.equal(notesTokens.join('').includes('**'), false);
});

let cachedForgedPptxZip = null;
async function getForgedRoadshowPptxZip() {
  if (!cachedForgedPptxZip) {
    const base = await buildGrandFinalsContentFixture();
    const forgedSlides = forgeNationalAwardRoadshowSlides(base);
    const full = parseEditorContent({ ...base, slides: forgedSlides });
    const blob = await buildPptx(full, renderSvgToPng);
    cachedForgedPptxZip = await JSZip.loadAsync(await blob.arrayBuffer());
  }
  return cachedForgedPptxZip;
}

test('CI-FE-27.26 — End-to-end 10-slide forged roadshow deck exports 10 slide XMLs with native b="1" scan anchors on every slide', async () => {
  const zip = await getForgedRoadshowPptxZip();
  const slideFiles = Object.keys(zip.files).filter(n => /^ppt\/slides\/slide\d+\.xml$/u.test(n));
  assert.equal(slideFiles.length, 10);

  for (let i = 1; i <= 10; i++) {
    const xml = await zip.file(`ppt/slides/slide${i}.xml`).async('string');
    const runs = parseSlideXmlRuns(xml).flat();
    // Title run is bold + at least 2 scan-anchor bold runs in body/aside:
    const boldRuns = runs.filter(r => r.bold);
    assert.ok(
      boldRuns.length >= 3,
      `Forged slide ${i} expected >= 3 bold runs (title + scan anchors), got ${boldRuns.length}`,
    );
  }
});

test('CI-FE-27.27 — All 10 forged PPTX notesSlide1..10.xml files contain the 4 structured defense headings', async () => {
  const zip = await getForgedRoadshowPptxZip();
  for (let i = 1; i <= 10; i++) {
    const notesXml = await zip.file(`ppt/notesSlides/notesSlide${i}.xml`).async('string');
    const text = extractXmlTextTokens(notesXml).join('\n');
    for (const heading of DEFENSE_NOTE_SECTIONS) {
      assert.ok(
        text.includes(`${heading}：`),
        `notesSlide${i}.xml missing defense heading "${heading}："`,
      );
    }
  }
});

test('CI-FE-27.28 — All 10 forged PPTX slides carry clean non-empty Chinese p:cNvPr descr attributes', async () => {
  const zip = await getForgedRoadshowPptxZip();
  let totalChecked = 0;
  for (let i = 1; i <= 10; i++) {
    const xml = await zip.file(`ppt/slides/slide${i}.xml`).async('string');
    for (const m of xml.matchAll(/<p:cNvPr\b([^>]*?)\/?>/gu)) {
      totalChecked++;
      const descr = /\bdescr="([^"]*)"/u.exec(m[1])?.[1] ?? '';
      assert.ok(descr.trim().length > 0, `slide${i}.xml p:cNvPr descr must be non-empty`);
      assert.match(descr, /[\u4e00-\u9fff]/u, `slide${i}.xml p:cNvPr descr must contain Chinese`);
      assert.equal(descr.includes('**'), false);
      assert.doesNotMatch(descr, FORBIDDEN_BRACKETS_RE);
      assert.doesNotMatch(descr, RAW_HEX_COLOR_RE);
    }
  }
  assert.ok(totalChecked >= 40, `Expected >= 40 p:cNvPr nodes across 10 slides, got ${totalChecked}`);
});

test('CI-FE-27.29 — Forged PPTX package enforces blind-review anonymity in docProps/core.xml and zero host path leaks', async () => {
  const zip = await getForgedRoadshowPptxZip();
  const coreXml = await zip.file('docProps/core.xml').async('string');

  assert.doesNotMatch(coreXml, /<dc:creator>[^<]+<\/dc:creator>/u);
  assert.doesNotMatch(coreXml, /<dc:subject>[^<]+<\/dc:subject>/u);
  assert.doesNotMatch(coreXml, /zyy20|Users\\|\/home\/|PptxGenJS/iu);
});

test('CI-FE-27.30 — Full XML sweep across all 10 forged slides and 10 notes slides confirms 0 stray **, 0 brackets, 0 p=0.000, and 0 causal overreach', async () => {
  const zip = await getForgedRoadshowPptxZip();
  for (let i = 1; i <= 10; i++) {
    const slideText = extractXmlTextTokens(await zip.file(`ppt/slides/slide${i}.xml`).async('string')).join('\n');
    const notesText = extractXmlTextTokens(await zip.file(`ppt/notesSlides/notesSlide${i}.xml`).async('string')).join('\n');
    assertRoadshowCleanProse(slideText, `forged slide${i}.xml text`, false);
    assertRoadshowCleanProse(notesText, `forged notesSlide${i}.xml text`, false);
  }
});

// ============================================================================
// Group 4 (Tests 31-42): Live `ReportStoryboard.tsx` Interactive Roadshow & Honesty Gate
// ============================================================================

const sameHookDeps = (a, b) =>
  Array.isArray(a) &&
  Array.isArray(b) &&
  a.length === b.length &&
  a.every((val, idx) => Object.is(val, b[idx]));

const flattenNodes = node => {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(flattenNodes);
  return [node, ...flattenNodes(node.props?.children)];
};

const nodeText = node => {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (typeof node === 'object') return nodeText(node.props?.children);
  return String(node);
};

const renderTreeToHtml = node => {
  if (node == null || typeof node === 'boolean') return '';
  if (Array.isArray(node)) return node.map(renderTreeToHtml).join('');
  if (typeof node !== 'object') {
    return String(node).replace(/[&<>]/gu, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]);
  }
  if (node.type === 'Fragment') return renderTreeToHtml(node.props?.children);
  if (typeof node.type === 'function') return renderTreeToHtml(node.type(node.props ?? {}));
  const tag = String(node.type);
  const attrs = Object.entries(node.props ?? {})
    .filter(([k, v]) => k !== 'children' && k !== 'style' && typeof v !== 'function' && v !== undefined && v !== false)
    .map(([k, v]) => (v === true ? k : `${k}="${String(v).replace(/"/gu, '&quot;')}"`))
    .join(' ');
  return `<${tag}${attrs ? ` ${attrs}` : ''}>${renderTreeToHtml(node.props?.children)}</${tag}>`;
};

let cachedStoryboardTranspiled = null;
function mountReportStoryboard(initialProps) {
  if (!cachedStoryboardTranspiled) {
    const sourcePath = path.join(FRONTEND_ROOT, 'components', 'editors', 'ReportStoryboard.tsx');
    const rawTsx = fs.readFileSync(sourcePath, 'utf8');
    cachedStoryboardTranspiled = {
      sourcePath,
      code: ts.transpileModule(rawTsx, {
        fileName: sourcePath,
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
    };
  }

  let currentProps = { ...initialProps };
  const cells = [];
  let cursor = 0;
  let tree = null;

  const hooks = {
    useState(initial) {
      const idx = cursor++;
      if (!cells[idx]) {
        cells[idx] = { value: typeof initial === 'function' ? initial() : initial };
      }
      const setState = next => {
        const resolved = typeof next === 'function' ? next(cells[idx].value) : next;
        cells[idx].value = resolved;
      };
      return [cells[idx].value, setState];
    },
    useRef(initial) {
      const idx = cursor++;
      if (!cells[idx]) cells[idx] = { current: initial };
      return cells[idx];
    },
    useMemo(factory, deps) {
      const idx = cursor++;
      if (!cells[idx] || !sameHookDeps(cells[idx].deps, deps)) {
        cells[idx] = { value: factory(), deps };
      }
      return cells[idx].value;
    },
    useEffect() {},
  };

  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const cssProxy = new Proxy(
    {},
    { get: (_t, prop) => (prop === '__esModule' ? false : String(prop)) },
  );
  const moduleMap = new Map([
    ['react', hooks],
    ['react/jsx-runtime', { jsx, jsxs: jsx, Fragment: 'Fragment' }],
    ['@/lib/editor-model', editorModelMod],
    ['@/lib/inline-emphasis', inlineEmphasisMod],
    ['@/lib/report-storyboard', reportStoryboardMod],
    ['@/lib/slide-deck-forger', slideDeckForgerMod],
    ['./QualityStudio', { QualitySlidePreview: props => jsx('div', { 'data-quality-slide': props.label, children: props.label }) }],
    ['./ReportStoryboard.module.css', cssProxy],
    ['../motion/useWorkspaceMotion', { useContentReveal: () => ({ current: null }), useKeyedListMotion: () => ({ current: null }) }],
  ]);

  const fallbackRequire = createRequire(import.meta.url);
  const customRequire = id => (moduleMap.has(id) ? moduleMap.get(id) : fallbackRequire(id));
  const cjs = { exports: {} };
  const runner = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${cachedStoryboardTranspiled.code}\n})`,
    { filename: cachedStoryboardTranspiled.sourcePath },
  ).runInThisContext();
  runner(
    cjs.exports,
    customRequire,
    cjs,
    cachedStoryboardTranspiled.sourcePath,
    path.dirname(cachedStoryboardTranspiled.sourcePath),
  );
  const ReportStoryboard = cjs.exports.default;

  function render() {
    cursor = 0;
    const rawTree = ReportStoryboard(currentProps);
    const expand = node => {
      if (!node || typeof node !== 'object') return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === 'function') return expand(node.type(node.props ?? {}));
      if (node.props?.children !== undefined) {
        return { ...node, props: { ...node.props, children: expand(node.props.children) } };
      }
      return node;
    };
    tree = expand(rawTree);
    return tree;
  }

  render();

  return {
    get tree() {
      return tree;
    },
    html() {
      return renderTreeToHtml(tree);
    },
    rerender(nextProps = {}) {
      currentProps = { ...currentProps, ...nextProps };
      return render();
    },
    findButton(labelSubstring) {
      return flattenNodes(tree).find(
        n => n.type === 'button' && nodeText(n).includes(labelSubstring),
      );
    },
    findByAriaLabel(ariaLabel) {
      return flattenNodes(tree).find(n => n.props?.['aria-label'] === ariaLabel);
    },
    click(buttonNode) {
      assert.ok(buttonNode, 'Expected button node to exist');
      assert.notEqual(buttonNode.props?.disabled, true, `Button "${nodeText(buttonNode)}" is disabled`);
      buttonNode.props.onClick?.();
      return render();
    },
  };
}

test('CI-FE-27.31 — ReportStoryboard mounts pure Chinese 10-slide roadshow and defense-enrichment buttons with preview hidden initially', async () => {
  const content = await buildGrandFinalsContentFixture();
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  const roadshowBtn = harness.findButton('生成 10 页标准路演草案预览');
  const defenseBtn = harness.findButton('补齐现有幻灯片防守备注预览');
  const checkBtn = harness.findButton('检查并预览分镜');

  assert.ok(roadshowBtn, 'Must render "生成 10 页标准路演草案预览" button');
  assert.ok(defenseBtn, 'Must render "补齐现有幻灯片防守备注预览" button');
  assert.ok(checkBtn, 'Must retain existing "检查并预览分镜" button');
  assert.equal(harness.findByAriaLabel('分镜写入预览'), undefined, 'Preview must be closed prior to user action');

  const html = harness.html();
  assertRoadshowCleanProse(html.replace(/<[^>]+>/gu, ' '), 'ReportStoryboard initial copy', false);
});

test('CI-FE-27.32 — Clicking "生成 10 页标准路演草案预览" renders 10 preview articles with <strong data-scan-anchor="true"> and 0 raw **', async () => {
  const content = await buildGrandFinalsContentFixture();
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  const previewRegion = harness.findByAriaLabel('分镜写入预览');
  assert.ok(previewRegion, 'Preview region must open after clicking roadshow draft button');

  const articles = flattenNodes(previewRegion).filter(n => n.type === 'article');
  assert.equal(articles.length, 10, 'Expected exact 10 preview slide cards');

  const previewHtml = renderTreeToHtml(previewRegion);
  assert.match(previewHtml, /追加 10 页标准路演草案/u);
  assert.match(previewHtml, /<strong data-scan-anchor="true">/u);
  assert.equal(previewHtml.includes('**'), false, 'Preview HTML must render bold tags with 0 raw **');
  for (const heading of DEFENSE_NOTE_SECTIONS) {
    assert.ok(previewHtml.includes(`${heading}：`), `Preview details must show "${heading}："`);
  }
});

test('CI-FE-27.33 — Strict honesty confirmation gate blocks onApply until user checks "确认已核对本页内容、适用范围与来源"', async () => {
  const content = await buildGrandFinalsContentFixture();
  let applyCalls = 0;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => {
      applyCalls++;
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  const checkbox = harness.findByAriaLabel('确认已核对本页内容、适用范围与来源');
  const applyBtn = harness.findButton('确认追加至演示文稿');

  assert.ok(checkbox);
  assert.equal(checkbox.props.checked, false, 'Confirmation checkbox must start unchecked');
  assert.ok(applyBtn);
  assert.equal(applyBtn.props.disabled, true, 'Apply button must be disabled before confirmation');

  // Even programmatic invocation of onClick while unchecked must not invoke onApply:
  applyBtn.props.onClick?.();
  harness.rerender();
  assert.equal(applyCalls, 0, 'onApply must never fire while confirmation checkbox is unchecked');
});

test('CI-FE-27.34 — Checking confirmation enables apply in append mode, delivering 3 + 10 = 13 schema-valid slides to onApply', async () => {
  const content = await buildGrandFinalsContentFixture();
  assert.equal(content.slides.length, 3);
  let captured = null;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: (slides, base, contentVersion) => {
      captured = { slides, base, contentVersion };
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  const checkbox = harness.findByAriaLabel('确认已核对本页内容、适用范围与来源');
  checkbox.props.onChange({ target: { checked: true } });
  harness.rerender();

  const applyBtn = harness.findButton('确认追加至演示文稿');
  assert.equal(applyBtn.props.disabled, false);
  harness.click(applyBtn);

  assert.ok(captured, 'onApply must be called once confirmed');
  assert.equal(captured.base, JSON.stringify(content));
  assert.equal(captured.slides.length, 13);
  assert.deepEqual(captured.slides.slice(0, 3), content.slides, 'Append mode must preserve original 3 slides intact');
  const parsed = parseEditorContent({ ...content, slides: captured.slides });
  assert.equal(parsed.slides.length, 13);
  assert.equal(harness.findByAriaLabel('分镜写入预览'), undefined, 'Preview closes cleanly after successful apply');
});

test('CI-FE-27.35 — Switching mode between append and replace invalidates an existing roadshow preview and resets confirmation', async () => {
  const content = await buildGrandFinalsContentFixture();
  let applyCalls = 0;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => {
      applyCalls++;
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();

  // Switch mode to 'replace':
  const modeSelect = harness.findByAriaLabel('分镜写入方式');
  modeSelect.props.onChange({ target: { value: 'replace' } });
  harness.rerender();

  const previewHtml = renderTreeToHtml(harness.findByAriaLabel('分镜写入预览'));
  assert.match(previewHtml, /旧预览不可写入/u);
  assert.equal(harness.findButton('确认替换至演示文稿'), undefined);
  assert.equal(applyCalls, 0);
});

test('CI-FE-27.36 — Generating roadshow draft in replace mode delivers exact 10 forged slides that export cleanly via buildPptx', async () => {
  const content = await buildGrandFinalsContentFixture();
  let replacedSlides = null;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: slides => {
      replacedSlides = slides;
      return true;
    },
    onClose: () => {},
  });

  harness.findByAriaLabel('分镜写入方式').props.onChange({ target: { value: 'replace' } });
  harness.rerender();
  harness.click(harness.findButton('生成 10 页标准路演草案预览'));

  const previewHtml = renderTreeToHtml(harness.findByAriaLabel('分镜写入预览'));
  assert.match(previewHtml, /替换为 10 页标准路演草案/u);

  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();
  harness.click(harness.findButton('确认替换至演示文稿'));

  assert.ok(replacedSlides);
  assert.equal(replacedSlides.length, 10);
  const nextDoc = parseEditorContent({ ...content, slides: replacedSlides });
  const pptxBytes = new Uint8Array(await (await buildPptx(nextDoc, renderSvgToPng)).arrayBuffer());
  assert.equal(inspectOfficePackage(pptxBytes, 'pptx').kind, 'pptx');
});

test('CI-FE-27.37 — 40-slide EDITOR_LIMITS guard blocks roadshow append overflow with pure Chinese alert while allowing replace', async () => {
  const content = await buildGrandFinalsContentFixture();
  content.slides = Array.from({ length: 35 }, (_, idx) => ({
    ...content.slides[0],
    id: `existing-slide-${idx + 1}`,
  }));

  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => true,
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  assert.equal(harness.findByAriaLabel('分镜写入预览'), undefined);
  const alertNode = flattenNodes(harness.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode, 'Overflow in append mode must surface role="alert"');
  assert.match(nodeText(alertNode), /超过 40 页上限/u);
  assertRoadshowCleanProse(nodeText(alertNode), 'overflow alert', false);

  // Switching to replace mode succeeds cleanly:
  harness.findByAriaLabel('分镜写入方式').props.onChange({ target: { value: 'replace' } });
  harness.rerender();
  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  assert.ok(harness.findByAriaLabel('分镜写入预览'));
});

test('CI-FE-27.38 — Appending a second 10-slide roadshow draft auto-increments idPrefix to prevent duplicate slide IDs', async () => {
  const content = await buildGrandFinalsContentFixture();
  content.slides = forgeNationalAwardRoadshowSlides(content);
  let combined = null;

  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: slides => {
      combined = slides;
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();
  harness.click(harness.findButton('确认追加至演示文稿'));

  assert.ok(combined);
  assert.equal(combined.length, 20);
  assert.equal(new Set(combined.map(s => s.id)).size, 20);
  assert.ok(combined[10].id.startsWith('roadshow2-01-'));
  assert.equal(parseEditorContent({ ...content, slides: combined }).slides.length, 20);
});

test('CI-FE-27.39 — Clicking "补齐现有幻灯片防守备注预览" enriches existing deck speaker notes under the confirmation gate', async () => {
  const content = await buildGrandFinalsContentFixture();
  let enrichedApplied = null;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: slides => {
      enrichedApplied = slides;
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('补齐现有幻灯片防守备注预览'));
  const previewHtml = renderTreeToHtml(harness.findByAriaLabel('分镜写入预览'));
  assert.match(previewHtml, /更新现有 3 页讲稿防守备注/u);

  const applyBtnBefore = harness.findButton('确认替换至演示文稿');
  assert.equal(applyBtnBefore.props.disabled, true);

  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();
  harness.click(harness.findButton('确认替换至演示文稿'));

  assert.ok(enrichedApplied);
  assert.equal(enrichedApplied.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(enrichedApplied[i].id, content.slides[i].id);
    assert.equal(enrichedApplied[i].title, content.slides[i].title);
    assert.equal(enrichedApplied[i].body, content.slides[i].body);
    for (const heading of DEFENSE_NOTE_SECTIONS) {
      assert.ok(enrichedApplied[i].notes.includes(`${heading}：`));
    }
  }
});

test('CI-FE-27.40 — Upstream content drift invalidates an active roadshow preview even after confirmation was checked', async () => {
  const content = await buildGrandFinalsContentFixture();
  let applyCalls = 0;
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => {
      applyCalls++;
      return true;
    },
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();

  // Simulate upstream edit to report body:
  const driftedContent = structuredClone(content);
  driftedContent.report[0].body += '（补充修订说明）';
  harness.rerender({ content: driftedContent });

  const previewHtml = renderTreeToHtml(harness.findByAriaLabel('分镜写入预览'));
  assert.match(previewHtml, /旧预览不可写入/u);
  assert.equal(harness.findButton('确认追加至演示文稿'), undefined);
  assert.equal(applyCalls, 0);
});

test('CI-FE-27.41 — Rejected onApply(false) surfaces actionable pure Chinese alert while retaining preview for inspection', async () => {
  const content = await buildGrandFinalsContentFixture();
  const harness = mountReportStoryboard({
    content,
    disabled: false,
    onApply: () => false,
    onClose: () => {},
  });

  harness.click(harness.findButton('生成 10 页标准路演草案预览'));
  harness.findByAriaLabel('确认已核对本页内容、适用范围与来源').props.onChange({ target: { checked: true } });
  harness.rerender();
  harness.click(harness.findButton('确认追加至演示文稿'));

  const alertNode = flattenNodes(harness.tree).find(n => n.props?.role === 'alert');
  assert.ok(alertNode);
  assert.match(nodeText(alertNode), /作品已变化或暂不可写入/u);
  assert.ok(harness.findByAriaLabel('分镜写入预览'), 'Preview stays visible when apply fails');
});

test('CI-FE-27.42 — Read-only disabled=true locks roadshow and defense buttons and prevents preview generation', async () => {
  const content = await buildGrandFinalsContentFixture();
  const harness = mountReportStoryboard({
    content,
    disabled: true,
    onApply: () => true,
    onClose: () => {},
  });

  const roadshowBtn = harness.findButton('生成 10 页标准路演草案预览');
  const defenseBtn = harness.findButton('补齐现有幻灯片防守备注预览');
  assert.equal(roadshowBtn.props.disabled, true);
  assert.equal(defenseBtn.props.disabled, true);

  roadshowBtn.props.onClick?.();
  defenseBtn.props.onClick?.();
  harness.rerender();
  assert.equal(harness.findByAriaLabel('分镜写入预览'), undefined);
});

test('CI-FE-27.43 — Phase 4C 6-Archetype Engine covers all 6 distinct visual layouts across 10 stages with >= 16pt projector-legible body text', async () => {
  const archetypes = new Set(ROADSHOW_STAGE_BLUEPRINTS.map(bp => bp.presentationArchetype));
  assert.equal(archetypes.size, 6, `Expected 6 distinct presentation archetypes, got: ${[...archetypes].join(', ')}`);
  for (const expected of [
    'cover-hero',
    'kpi-metric-cards',
    'full-width-roadmap',
    'assertion-evidence-split',
    'three-pillar-matrix',
    'action-closure-timeline',
  ]) {
    assert.ok(archetypes.has(expected), `Missing presentationArchetype "${expected}"`);
  }

  const content = await buildGrandFinalsContentFixture();
  const slides = forgeNationalAwardRoadshowSlides(content);
  assert.equal(slides.length, 10);
  for (const slide of slides) {
    assert.ok(Array.isArray(slide.objects) && slide.objects.length >= 4, `${slide.id} must carry archetype visual objects`);
    const bodyTextObjs = slide.objects.filter(o => o.kind === 'text' && !o.id.endsWith('-obj-pg'));
    assert.ok(bodyTextObjs.length >= 2, `${slide.id} must carry title + executive text objects`);
    for (const txtObj of bodyTextObjs) {
      assert.ok(
        txtObj.fontSize >= 16,
        `${slide.id}/${txtObj.id} fontSize ${txtObj.fontSize}pt must be >= 16pt projector-legible`,
      );
    }
  }
});
