import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import JSZip from 'jszip';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import ts from 'typescript';
import { loadEditorComponent } from './helpers/render-editor-component.mjs';
import { buildDocx, buildPptx } from '../lib/editor-export.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import * as figurePaletteMod from '../lib/figure-palette.ts';
import {
  extractInlineBoldAnchors,
  splitInlineBold,
  stripInlineBold,
} from '../lib/inline-emphasis.ts';
import * as inlineEmphasisMod from '../lib/inline-emphasis.ts';
import * as inlineMathMod from '../lib/inline-math.ts';
import {
  buildLatexSource,
  createLatexReport,
  generateLatexBody,
} from '../lib/latex-report.ts';
import * as pageArtMod from '../lib/page-art.ts';
import * as paperLayoutMod from '../lib/paper-layout.ts';
import { emptyReference } from '../lib/references.ts';
import * as reportFigureMod from '../lib/report-figure.ts';
import { DEFAULT_REPORT_SETTINGS } from '../lib/report-format.ts';
import {
  blockLabel,
  numberedCaption,
  referenceToken,
  reportLabels,
} from '../lib/report-numbering.ts';
import * as reportNumberingMod from '../lib/report-numbering.ts';
import * as reportTablesMod from '../lib/report-tables.ts';
import {
  digestText,
  makeSlideObject,
  resultPayload,
} from '../lib/research-quality.ts';
import * as researchQualityMod from '../lib/research-quality.ts';
import * as typographyMod from '../lib/typography.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const glue = (left, right) => `${left}${right}`;
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const P_ZERO_ROUNDING_RE = /\bp\s*=\s*0\.000\b/iu;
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

/**
 * Compiles and loads the real production `components/editors/PaperBlocks.tsx`
 * wired to live `lib/*` modules and `react-dom/server` for SSR HTML inspection.
 */
let cachedPaperBlocksMod = null;
function loadPaperBlocksModule() {
  if (cachedPaperBlocksMod) return cachedPaperBlocksMod;
  const sourcePath = path.join(FRONTEND_ROOT, 'components', 'editors', 'PaperBlocks.tsx');
  const rawTsx = fs.readFileSync(sourcePath, 'utf8');
  const transpiled = ts.transpileModule(rawTsx, {
    fileName: sourcePath,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });

  const cssProxy = new Proxy(
    {},
    {
      get: (_target, prop) => (prop === '__esModule' ? false : String(prop)),
    },
  );
  const texStub = {
    FormulaLazy: ({ tex, number }) =>
      jsxRuntime.jsxs('span', {
        'data-formula-tex': tex,
        'data-formula-num': number ?? '',
        children: [tex, number ? `（${number}）` : ''],
      }),
    TexLazy: ({ tex }) =>
      jsxRuntime.jsx('span', {
        'data-inline-tex': tex,
        children: tex,
      }),
  };

  const moduleMap = new Map([
    ['react', React],
    ['react/jsx-runtime', jsxRuntime],
    ['@/lib/figure-palette', figurePaletteMod],
    ['@/lib/report-figure', reportFigureMod],
    ['@/lib/research-quality', researchQualityMod],
    ['@/lib/report-numbering', reportNumberingMod],
    ['@/lib/report-tables', reportTablesMod],
    ['@/lib/page-art', pageArtMod],
    ['@/lib/inline-emphasis', inlineEmphasisMod],
    ['@/lib/inline-math', inlineMathMod],
    ['@/lib/paper-layout', paperLayoutMod],
    ['@/lib/typography', typographyMod],
    ['../math/TexLazy', texStub],
    ['./PaperBlocks.module.css', cssProxy],
    ['./AmosDiagramDownload', loadEditorComponent('AmosDiagramDownload')],
  ]);

  const fallbackRequire = createRequire(import.meta.url);
  const customRequire = id => {
    if (moduleMap.has(id)) return moduleMap.get(id);
    return fallbackRequire(id);
  };

  const cjsModule = { exports: {} };
  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
    { filename: sourcePath },
  ).runInThisContext();
  fn(cjsModule.exports, customRequire, cjsModule, sourcePath, path.dirname(sourcePath));
  cachedPaperBlocksMod = cjsModule.exports;
  return cachedPaperBlocksMod;
}

const TWELVE_ANCHORS = [
  '三阶段 PPS 抽样',
  '1,248 份有效问卷',
  '设计效应 Deff = 1.42',
  "Cronbach's α = 0.892",
  'KMO = 0.864',
  '结构方程模型',
  '中介效应占比 38.6%',
  'K-Means 四群组聚类',
  '轮廓系数 0.447',
  '二元 Logistic 回归',
  'OR = 2.84',
  '边际复购提升 14.2%',
];

const NATIONAL_AWARD_ABSTRACT = [
  '随着新式茶饮现制渠道下沉与原叶茶礼盒消费代际更替同步加速，我国县域地理标志茶企普遍面临传统批发毛利收窄、青年客群品牌认知模糊以及高溢价产品复购断层的现实经营困境。针对县域特色农产品品牌溢价转化率偏低与年轻消费群体触达断层的现实决策痛点，本研究围绕“非遗制茶技艺叙事、包装文化感知与产地数字溯源信任如何协同提升青年消费者复购意愿”展开系统实证调查。调研团队在前期爬取主流电商平台万余条购后评论并完成双人独立编码预研的基础上，赴核心产销片区采用 **三阶段 PPS 抽样** 与商圈分层配额偶遇拦截相结合的混合抽样方案，覆盖十二个街道与乡镇终端门店，经逻辑一致性核验、注意力陷阱题筛查、作答时长截尾与游程随机性检验四级数据清洗后，最终回收 **1,248 份有效问卷**（有效回收率达 89.1%，复杂抽样方差膨胀校准之 **设计效应 Deff = 1.42**）。',
  "量表质量核验表明，五大核心潜变量内部一致性 **Cronbach's α = 0.892**、探索性因子分析取样适切性 **KMO = 0.864**，且 Harman 单因子未旋转首主成分方差解释率为 29.4%，共同方法偏差处于安全受控区间。多群组 **结构方程模型** 路径估计证实，产地数字溯源信任在非遗视觉感知与溢价支付意愿之间发挥稳健的部分中介作用，其中 **中介效应占比 38.6%**（5,000 次非参数 Bootstrap 95% 置信区间显著不含 0，且城际多群组结构权重保持跨群不变性）。进一步结合消费场景特征开展 **K-Means 四群组聚类**（样本平均 **轮廓系数 0.447**，并引入未入模月均购茶支出与礼赠频次完成外生交叉核验），精准识别出具备高溢价潜力的文化共鸣型核心青年客群；加权 **二元 Logistic 回归** 异质性估计进一步显示，完成“一罐一码”烘焙批次扫码核验可使受访者季度复购发生比显著跃升（**OR = 2.84**，p < 0.0001），而单纯包装礼盒体积堆砌对复购转化无统计显著关联（p = 0.318）。据此面向县域茶业发展专班与龙头合作社提出区块链批次轻量化溯源码改造、百元档冷泡体验装梯度引流及门店试饮动线优化三项落地举措，结合门店试点弹性测算预计可带动核心样板店季度 **边际复购提升 14.2%**，并同步设定首季扫码核验率低于 12% 时的投放止损回调阈值。",
  '关键词：县域特色茶产业；三阶段不等概率抽样；结构方程模型；溯源信任机制；分层营销策略',
].join('\n');

async function buildNationalAwardFixture() {
  const result = {
    id: 'res-logit-1',
    title: '溯源信任与品牌复购意愿分层统计结果',
    sourceName: '县域实地抽样问卷库',
    sourceUrl: 'https://stats.zj.gov.cn/col/col1229036/index.html',
    sourceHash: 'a'.repeat(64),
    resultHash: '0'.repeat(64),
    classification: 'public',
    method: 'frequency',
    n: 1248,
    total: 1400,
    headers: ['客群分群', '样本量', '复购比例'],
    rows: [
      ['文化共鸣型', 412, 0.684],
      ['价格敏感型', 486, 0.312],
      ['礼赠尝鲜型', 350, 0.529],
    ],
    metrics: [{ label: '有效样本', value: 1248 }],
    warnings: ['分层复杂抽样设计效应 $Deff=1.42$，参数检验满足稳健标准误假定'],
  };
  result.resultHash = await digestText(JSON.stringify(resultPayload(result)));

  const ref1 = {
    ...emptyReference('J'),
    id: 'ref- Cochran-1',
    authors: ['王建国', '李明华'],
    title: '县域地理标志农产品溯源信任对消费者溢价支付的影响机制',
    source: '农业技术经济',
    year: '2025',
    volume: '4',
    issue: '2',
    pages: '45-58',
    verification: 'verified',
  };

  const content = createEditorContent();
  content.version = 2;
  content.title = '茶韵寻踪，数智赋能：县域非遗茶品牌年轻化破圈与复购转化机制调查';
  content.subtitle = '基于三阶段不等概率抽样与多群组路径模型的实证研究';
  content.reportFormat = structuredClone(DEFAULT_REPORT_SETTINGS);
  content.quality = { version: 1, results: [result], findings: [] };
  content.references = [ref1];
  content.report = [
    {
      id: 'sec-abs',
      title: '摘要',
      body: NATIONAL_AWARD_ABSTRACT,
      source: '',
    },
    {
      id: 'sec-ch1',
      title: '一、实证建模与异质性检验',
      body: [
        `如 ${referenceToken('table', 'blk-tbl-1')}、${referenceToken('figure', 'blk-fig-1')} 与 ${referenceToken('equation', 'blk-eq-1')} 所示[[引:${ref1.id}]]，核心解释变量系数为 0.642***，稳健对照模型系数为 0.418**，交互调节项在 *p < 0.05、**p < 0.01、***p < 0.001 三档显著性阈值下均保持方向一致（内联检验量 $\\chi^2(2)=48.62$，精确概率 p < 0.0001）。`,
        '结合 **多群组稳健回归** 与 **外生消费频次交叉核验** 结果，文化共鸣型客群展现出最高边际响应弹性。',
      ].join('\n'),
      source: '',
      blocks: [
        {
          id: 'blk-eq-1',
          kind: 'formula',
          text: '\\ln\\left(\\frac{P_i}{1-P_i}\\right)=\\beta_0+\\beta_1 X_i+\\gamma Z_i',
          evidenceId: '',
          valueColumn: 1,
        },
        {
          id: 'blk-tbl-1',
          kind: 'table',
          text: '不同消费分群样本规模与复购转化率对比',
          evidenceId: 'res-logit-1',
          valueColumn: 2,
        },
        {
          id: 'blk-note-1',
          kind: 'paragraph',
          text: '注：表中估计基于 **复杂抽样加权** 计算；显著性水平标注为 *p < 0.05，**p < 0.01，***p < 0.001，核心路径 β = 0.642***。',
          evidenceId: '',
          valueColumn: 1,
        },
        {
          id: 'blk-fig-1',
          kind: 'chart',
          text: '三类细分客群样本人数分布结构',
          evidenceId: 'res-logit-1',
          valueColumn: 1,
        },
      ],
    },
    {
      id: 'sec-ref',
      title: '参考文献',
      body: '',
      source: '',
    },
  ];

  content.slides = [
    {
      id: 'slide-1',
      title: '核心实证发现与分层对策',
      body: '',
      aside: '',
      notes: '答辩提示：重点强调三阶段抽样代表性与 *p < 0.05、**p < 0.01、***p < 0.001 显著性准则。',
      layout: 'chart',
      objects: [
        makeSlideObject('text', {
          id: 'obj-summary',
          text: '基于 **三阶段 PPS 抽样** 与 **二元 Logistic 回归**（**OR = 2.84**，β = 0.642***；注：*p < 0.05，**p < 0.01，***p < 0.001），建议优先投放溯源试饮装。',
          x: 5,
          y: 5,
          width: 90,
          height: 16,
          fontSize: 16,
        }),
        makeSlideObject('chart', {
          id: 'obj-chart',
          evidenceId: 'res-logit-1',
          valueColumn: 1,
          x: 5,
          y: 25,
          width: 46,
          height: 62,
        }),
        makeSlideObject('table', {
          id: 'obj-table',
          evidenceId: 'res-logit-1',
          x: 54,
          y: 25,
          width: 41,
          height: 58,
          fontSize: 15,
        }),
      ],
    },
  ];

  return content;
}

// ============================================================================
// Group 1 (Tests 01-08): Deterministic `inline-emphasis.ts` Parser & Star Guards
// ============================================================================

test('CI-FE-23.01 — splitInlineBold extracts all 12 National First-Prize scan anchors within the 8%-15% abstract density band', () => {
  const anchors = extractInlineBoldAnchors(NATIONAL_AWARD_ABSTRACT);
  assert.deepEqual(anchors, TWELVE_ANCHORS);

  const stripped = stripInlineBold(NATIONAL_AWARD_ABSTRACT);
  assert.equal(stripped.includes('**'), false, 'All 12 balanced bold anchors must have their ** delimiters stripped');

  const bodyWithoutKeywords = stripped.replace(/\n关键词：.*$/u, '');
  const totalChars = [...bodyWithoutKeywords.replace(/\s+/gu, '')].length;
  const anchorChars = anchors.reduce((sum, item) => sum + [...item.replace(/\s+/gu, '')].length, 0);
  const density = anchorChars / totalChars;

  assert.ok(
    totalChars >= 900 && totalChars <= 1040,
    `Abstract prose length (${totalChars}) must sit inside the Spec-A single-page gold range (900-1,040 chars)`,
  );
  assert.ok(
    density >= 0.08 && density <= 0.15,
    `Expected semantic scan-anchor character share inside 8%-15% National First-Prize band, got ${(density * 100).toFixed(2)}%`,
  );
});

test('CI-FE-23.02 — splitInlineBold strictly protects *p < 0.05, **p < 0.01, and ***p < 0.001 significance legends', () => {
  const legendOnly = '注：显著性水平 *p < 0.05，**p < 0.01，***p < 0.001（双尾检验，**P ≤ 0.01，**p = 0.004）。';
  const segs = splitInlineBold(legendOnly);
  assert.deepEqual(segs, [{ text: legendOnly, bold: false }]);
  assert.equal(stripInlineBold(legendOnly), legendOnly);

  // Mixed **p < 0.01 BEFORE a genuine **bold anchor** on the very same line:
  const mixed = '在 **p < 0.01 显著性阈值下，本研究基于 **三阶段 PPS 抽样** 与 ***p < 0.001 稳健性标准得出结论。';
  const mixedSegs = splitInlineBold(mixed);
  assert.deepEqual(extractInlineBoldAnchors(mixed), ['三阶段 PPS 抽样']);
  assert.equal(
    stripInlineBold(mixed),
    '在 **p < 0.01 显著性阈值下，本研究基于 三阶段 PPS 抽样 与 ***p < 0.001 稳健性标准得出结论。',
  );
  assert.equal(mixedSegs.filter(s => s.bold).length, 1);
});

test('CI-FE-23.03 — splitInlineBold protects trailing coefficient stars (0.642***, 0.418**, 184**(p < 0.01)) without false pairing', () => {
  const coeffLine =
    '主效应 β = 0.642***，稳健项 β = 0.418**，调节项 γ = -0.219**，卡方 χ² = 184**(p < 0.01)，括号对照 0.352**（**p < 0.01），验证了 **溯源信任机制**。';
  assert.deepEqual(extractInlineBoldAnchors(coeffLine), ['溯源信任机制']);
  const stripped = stripInlineBold(coeffLine);
  assert.ok(stripped.includes('0.642***'));
  assert.ok(stripped.includes('0.418**'));
  assert.ok(stripped.includes('-0.219**'));
  assert.ok(stripped.includes('184**(p < 0.01)'));
  assert.ok(stripped.includes('0.352**（**p < 0.01）'));
  assert.ok(stripped.endsWith('验证了 溯源信任机制。'));
});

test('CI-FE-23.04 — splitInlineBold never parses ** inside or across $...$ inline math and $$...$$ display math', () => {
  const mathText =
    '公式 $\\hat{\\beta}_1 = 0.42^{**} + x_i^{**}$ 与 $$Y = \\alpha^{**} + \\beta^{**}X$$ 外侧的 **双重差分模型** 完全一致。';
  assert.deepEqual(extractInlineBoldAnchors(mathText), ['双重差分模型']);
  const stripped = stripInlineBold(mathText);
  assert.ok(stripped.includes('$\\hat{\\beta}_1 = 0.42^{**} + x_i^{**}$'));
  assert.ok(stripped.includes('$$Y = \\alpha^{**} + \\beta^{**}X$$'));

  // Unclosed ** before $...$ must never jump across math to pair with ** after math:
  const crossMath = '未闭合 **前文 $\\beta_1$ 后文 **仍然未闭合';
  assert.deepEqual(extractInlineBoldAnchors(crossMath), []);
  assert.equal(stripInlineBold(crossMath), crossMath);
});

test('CI-FE-23.05 — splitInlineBold never parses ** inside or across [[...]] reference and citation tokens', () => {
  const tokenText =
    '参见 [[表:tbl-**1**]] 与 [[引:ref-1]]，其中 **分层随机抽样** 优于便利抽样。';
  assert.deepEqual(extractInlineBoldAnchors(tokenText), ['分层随机抽样']);
  assert.ok(stripInlineBold(tokenText).includes('[[表:tbl-**1**]]'));

  const crossToken = '孤立星号 **前段 [[图:fig-1]] 后段 **孤立星号';
  assert.deepEqual(extractInlineBoldAnchors(crossToken), []);
  assert.equal(stripInlineBold(crossToken), crossToken);
});

test('CI-FE-23.06 — splitInlineBold enforces the 1..60 character cap and single-line boundary', () => {
  const sixtyChars = '甲'.repeat(60);
  const sixtyOneChars = '甲'.repeat(61);

  assert.deepEqual(extractInlineBoldAnchors(`**${sixtyChars}**`), [sixtyChars]);
  assert.deepEqual(extractInlineBoldAnchors(`**${sixtyOneChars}**`), []);
  assert.deepEqual(extractInlineBoldAnchors('**跨行\n加粗**'), []);
  assert.deepEqual(extractInlineBoldAnchors('**跨行\r\n加粗**'), []);
});

test('CI-FE-23.07 — splitInlineBold rejects whitespace-padded or punctuation-only spans while preserving subsequent valid anchors', () => {
  const messy = '异常 ** 空格起头** 与 **空格结尾 ** 以及 **——** 之后仍有 **有效扫视锚点**。';
  assert.deepEqual(extractInlineBoldAnchors(messy), ['有效扫视锚点']);
  assert.ok(stripInlineBold(messy).endsWith('之后仍有 有效扫视锚点。'));
});

test('CI-FE-23.08 — splitInlineBold satisfies exact lossless reconstruction across 25 adversarial inputs', () => {
  const samples = [
    '',
    '*',
    '**',
    '***',
    '****',
    '*****',
    '*p < 0.05',
    '**p < 0.01',
    '***p < 0.001',
    '0.642***',
    '0.418**（**p < 0.01）',
    '**三阶段 PPS 抽样**',
    '**89.4%** 与 **OR = 2.84**',
    '前导 **未闭合 *p < 0.05 **真锚点** 尾随 ***',
    '$x^{**}$ + [[表:t1]] + **KMO = 0.864**',
    '📊 **非遗茶旅融合** 样本 n = 1,248',
    NATIONAL_AWARD_ABSTRACT,
  ];
  assert.deepEqual(splitInlineBold(''), []);
  for (const input of samples) {
    const reconstructed = splitInlineBold(input)
      .map(seg => (seg.bold ? `**${seg.text}**` : seg.text))
      .join('');
    assert.equal(reconstructed, input, `Round-trip mismatch on: ${input}`);
  }
});

// ============================================================================
// Group 2 (Tests 09-13): Live `PaperBlocks.tsx` / `PaperText` SSR Verification
// ============================================================================

test('CI-FE-23.09 — PaperText renders all 12 scan anchors as <strong data-scan-anchor="true"> with 0 raw ** and intact p-value stars', () => {
  const { PaperText } = loadPaperBlocksModule();
  const labels = new Map();
  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: `${NATIONAL_AWARD_ABSTRACT}\n注：*p < 0.05，**p < 0.01，***p < 0.001，β = 0.642***。`,
      labels,
    }),
  );

  const anchorMatches = [...html.matchAll(/<strong data-scan-anchor="true">([\s\S]*?)<\/strong>/gu)];
  assert.equal(anchorMatches.length, 12, `Expected 12 <strong data-scan-anchor="true"> elements, got ${anchorMatches.length}`);
  assert.ok(html.includes('*p &lt; 0.05'));
  assert.ok(html.includes('**p &lt; 0.01'));
  assert.ok(html.includes('***p &lt; 0.001'));
  assert.ok(html.includes('0.642***'));

  // Remove the legitimate statistical stars and verify zero stray ** remain anywhere in HTML:
  const withoutStatStars = html
    .replace(/\*\*\*p &lt; 0\.001/gu, '')
    .replace(/\*\*p &lt; 0\.01/gu, '')
    .replace(/0\.642\*\*\*/gu, '');
  assert.equal(withoutStatStars.includes('**'), false, `Unexpected raw ** in PaperText HTML: ${withoutStatStars}`);
});

test('CI-FE-23.10 — PaperText preserves Word-equivalent CJK-Latin autospacing across <strong data-scan-anchor="true"> boundaries', () => {
  const { PaperText } = loadPaperBlocksModule();
  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: '本研究采用**PPS抽样**获取**1248**份有效样本。',
      labels: new Map(),
    }),
  );
  const plainText = html.replace(/<[^>]+>/gu, '');
  assert.equal(plainText, '本研究采用 PPS 抽样获取 1248 份有效样本。');
  assert.match(html, /<span>本研究采用<\/span> <strong data-scan-anchor="true"><span>PPS 抽样<\/span><\/strong>/u);
  assert.match(html, /<span>获取<\/span> <strong data-scan-anchor="true"><span>1248<\/span><\/strong> <span>份有效样本。<\/span>/u);
});

test('CI-FE-23.11 — PaperText preserves xrefPill, superscript citations, inline math, and broken-ref marks alongside bold anchors', async () => {
  const { PaperText } = loadPaperBlocksModule();
  const content = await buildNationalAwardFixture();
  const labels = reportLabels(content.report);
  const citations = new Map([['ref- Cochran-1', 1]]);

  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: '如 [[表:blk-tbl-1]] 与 图 1-1 所示[[引:ref- Cochran-1]]，**多群组结构方程模型**（$\\chi^2=48.62$）及失效引用 [[图:missing-id]] 均被准确标记。',
      labels,
      citations,
    }),
  );

  assert.match(html, /class="xrefPill"[^>]*data-xref-source="blk-tbl-1"/u);
  assert.match(html, /class="xrefPill"[^>]*data-xref-source="blk-fig-1"/u);
  assert.match(html, /<sup class="cite" data-cite-source="1" data-xref-kind="citation">\[1\]<\/sup>/u);
  assert.match(html, /<strong data-scan-anchor="true"><span>多群组结构方程模型<\/span><\/strong>/u);
  assert.match(html, /data-inline-tex="\\chi\^2=48\.62"/u);
  assert.match(html, /<mark class="broken"/u);
});

test('CI-FE-23.12 — PaperText preserves QA highlightTerms both inside <strong data-scan-anchor="true"> and in surrounding prose', () => {
  const { PaperText } = loadPaperBlocksModule();
  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: '调研团队依托 **三阶段 PPS 抽样** 控制复杂抽样偏差。',
      labels: new Map(),
      highlightTerms: ['PPS 抽样', '抽样偏差'],
    }),
  );

  assert.match(
    html,
    /<strong data-scan-anchor="true">[\s\S]*?<mark data-qa-hit="true"[^>]*>PPS 抽样<\/mark>[\s\S]*?<\/strong>/u,
  );
  assert.match(html, /<mark data-qa-hit="true"[^>]*>抽样偏差<\/mark>/u);
});

test('CI-FE-23.13 — PaperBlocks places table caption above <table>, figure caption below figure, and numbers equations', async () => {
  const PaperBlocksMod = loadPaperBlocksModule();
  const PaperBlocks = PaperBlocksMod.default;
  const content = await buildNationalAwardFixture();
  const labels = reportLabels(content.report);
  const citations = new Map([['ref- Cochran-1', 1]]);

  const html = renderToStaticMarkup(
    React.createElement(PaperBlocks, {
      section: content.report[1],
      content,
      labels,
      citations,
    }),
  );

  // Equation block carries right-aligned number (1-1):
  assert.match(html, /data-xref-target="blk-eq-1"[^>]*data-xref-label="式（1-1）"/u);
  assert.match(html, /data-formula-num="1-1"/u);

  // Table block: <figcaption class="caption">表 1-1  ...</figcaption> appears BEFORE <table class="table">:
  const tblFigureMatch = /<figure[^>]*data-xref-target="blk-tbl-1"[\s\S]*?<\/figure>/u.exec(html);
  assert.ok(tblFigureMatch, 'Expected table <figure> block');
  const tblHtml = tblFigureMatch[0];
  assert.ok(tblHtml.indexOf('<figcaption class="caption">') < tblHtml.indexOf('<table class="table">'));
  assert.match(tblHtml, /表 1-1 {2}不同消费分群样本规模与复购转化率对比/u);

  // Chart block: <div class="figure" ...> appears BEFORE <figcaption class="caption">图 1-1  ...</figcaption>:
  const chartFigureMatch = /<figure[^>]*data-xref-target="blk-fig-1"[\s\S]*?<\/figure>/u.exec(html);
  assert.ok(chartFigureMatch, 'Expected chart <figure> block');
  const chartHtml = chartFigureMatch[0];
  assert.ok(chartHtml.indexOf('class="figure"') < chartHtml.indexOf('<figcaption class="caption">'));
  assert.match(chartHtml, /图 1-1 {2}三类细分客群样本人数分布结构/u);

  // Exhibit note bold anchor & significance stars survive intact:
  assert.match(html, /<strong data-scan-anchor="true"><span>复杂抽样加权<\/span><\/strong>/u);
  assert.ok(html.includes('*p &lt; 0.05，**p &lt; 0.01，***p &lt; 0.001'));
});

// ============================================================================
// Group 3 (Tests 14-20): Word `.docx` National-Award Typesetting & Anonymity
// ============================================================================

let cachedDocxZip = null;
async function getFixtureDocxZip() {
  if (!cachedDocxZip) {
    const content = await buildNationalAwardFixture();
    const blob = await buildDocx(content, undefined, renderSvgToPng);
    cachedDocxZip = await JSZip.loadAsync(await blob.arrayBuffer());
  }
  return cachedDocxZip;
}

test('CI-FE-23.14 — buildDocx converts all 12 abstract scan anchors into bold Word TextRuns (宋体 + Times New Roman) with 0 raw **', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');

  const unescapeXml = s =>
    s.replace(/&(?:apos|quot|lt|gt|amp);/gu, m => ({ '&apos;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' })[m]);

  // Extract all bold run text chunks (`<w:r>` containing `<w:b/>`):
  const boldRunTexts = [];
  for (const runMatch of docXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/gu)) {
    const inner = runMatch[1];
    if (/<w:b(?:\s|\/|>)/u.test(inner)) {
      const txt = unescapeXml(
        [...inner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
          .map(m => m[1])
          .join(''),
      );
      if (txt) boldRunTexts.push(txt);
      // Bold scan-anchor runs carry Times New Roman ASCII + 宋体/黑体/Times New Roman eastAsia:
      if (txt.includes('三阶段 PPS 抽样')) {
        assert.match(inner, /w:ascii="Times New Roman"/u);
        assert.match(inner, /w:eastAsia="宋体"/u);
      }
    }
  }
  const joinedBold = boldRunTexts.join('|');
  const contiguousBold = [...docXml.matchAll(/(?:<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<w:b(?:\s|\/|>)(?:(?!<\/w:r>)[\s\S])*?<\/w:r>)+/gu)]
    .map(group =>
      unescapeXml(
        [...group[0].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
          .map(m => m[1])
          .join(''),
      ),
    );
  for (const anchor of TWELVE_ANCHORS) {
    assert.ok(
      contiguousBold.some(text => text.includes(anchor)) || joinedBold.includes(anchor),
      `Expected bold Word run for anchor "${anchor}"`,
    );
  }
  assert.ok(joinedBold.includes('关键词：'), 'Expected bold 关键词： prefix in abstract');
});

test('CI-FE-23.15 — buildDocx preserves *p < 0.05, **p < 0.01, ***p < 0.001, and 0.642*** in word/document.xml with 0 stray **', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');
  const allText = [...docXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)]
    .map(m => m[1])
    .join('');

  assert.ok(allText.includes('*p &lt; 0.05'));
  assert.ok(allText.includes('**p &lt; 0.01'));
  assert.ok(allText.includes('***p &lt; 0.001'));
  assert.ok(allText.includes('0.642***'));
  assert.ok(allText.includes('0.418**'));

  const scrubbed = allText
    .replace(/\*\*\*p &lt; 0\.001/gu, '')
    .replace(/\*\*p &lt; 0\.01/gu, '')
    .replace(/0\.642\*\*\*/gu, '')
    .replace(/0\.418\*\*/gu, '');
  assert.equal(scrubbed.includes('**'), false, `Zero stray ** allowed in DOCX text runs: ${scrubbed}`);
});

test('CI-FE-23.16 — buildDocx enforces 17th-edition A4 margins, 宋体 12pt 1.25x spacing, and Roman/Arabic page numbering', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');
  const stylesXml = await zip.file('word/styles.xml').async('string');

  // A4 = 11906 x 16838 twips; 25.4mm = 1440 twips; 31.8mm = 1803 twips:
  assert.match(docXml, /<w:pgSz w:w="11906" w:h="16838"/u);
  assert.match(docXml, /<w:pgMar [^>]*w:top="1440"[^>]*w:right="1803"[^>]*w:bottom="1440"[^>]*w:left="1803"/u);

  // Roman frontmatter & decimal body page numbering:
  assert.match(docXml, /w:fmt="upperRoman"/u);
  assert.match(docXml, /w:fmt="decimal"/u);

  // Normal style: 宋体 + Times New Roman, 24 half-pt (12pt), 1.25x line spacing (w:line="300"), half-line before (w:beforeLines="50"):
  const normalStyle = stylesXml.match(/<w:style\b[^>]*w:styleId="Normal"[\s\S]*?<\/w:style>/u)?.[0] ?? '';
  assert.match(normalStyle, /w:eastAsia="宋体"/u);
  assert.match(normalStyle, /w:ascii="Times New Roman"/u);
  assert.match(normalStyle, /<w:sz w:val="24"\/>/u);
  assert.match(normalStyle, /w:line="300"/u);
  assert.match(normalStyle, /w:beforeLines="50"/u);
});

test('CI-FE-23.17 — buildDocx enforces Booktabs Three-Line Table exact border rules (1.5pt / 0.75pt / 1.5pt, zero vertical lines)', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');

  // Find the data table (contains ReportTableText, distinct from borderless equation table):
  const tables = [...docXml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/gu)].map(m => m[0]);
  const dataTable = tables.find(t => t.includes('ReportTableText'));
  assert.ok(dataTable, 'Expected data three-line table in word/document.xml');

  const rows = [...dataTable.matchAll(/<w:tr\b[\s\S]*?<\/w:tr>/gu)].map(m => m[0]);
  assert.equal(rows.length, 4, '1 header row + 3 data rows');

  // Header row (row 0): top = 12 (1.5pt), bottom = 6 (0.75pt), left/right = none:
  assert.match(rows[0], /<w:tblHeader\/>/u);
  assert.match(rows[0], /<w:top\b(?=[^>]*w:val="single")(?=[^>]*w:sz="12")[^>]*\/>/u);
  assert.match(rows[0], /<w:bottom\b(?=[^>]*w:val="single")(?=[^>]*w:sz="6")[^>]*\/>/u);
  assert.match(rows[0], /<w:left\b[^>]*w:val="none"/u);
  assert.match(rows[0], /<w:right\b[^>]*w:val="none"/u);

  // Middle data row (row 1): top/bottom/left/right all none:
  assert.match(rows[1], /<w:top\b[^>]*w:val="none"/u);
  assert.match(rows[1], /<w:bottom\b[^>]*w:val="none"/u);
  assert.match(rows[1], /<w:left\b[^>]*w:val="none"/u);
  assert.match(rows[1], /<w:right\b[^>]*w:val="none"/u);

  // Final data row (row 3): bottom = 12 (1.5pt), top/left/right = none:
  assert.match(rows[3], /<w:top\b[^>]*w:val="none"/u);
  assert.match(rows[3], /<w:bottom\b(?=[^>]*w:val="single")(?=[^>]*w:sz="12")[^>]*\/>/u);
  assert.match(rows[3], /<w:left\b[^>]*w:val="none"/u);
  assert.match(rows[3], /<w:right\b[^>]*w:val="none"/u);
});

test('CI-FE-23.18 — buildDocx places two-space ReportTableCaption above table and two-space ReportFigureCaption below figure', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');

  const tableCaptionIdx = docXml.indexOf('ReportTableCaption');
  const dataTableIdx = docXml.indexOf('ReportTableText');
  assert.ok(tableCaptionIdx > 0 && dataTableIdx > tableCaptionIdx, 'Table caption must precede table body');

  const figureParaIdx = docXml.indexOf('ReportFigure"');
  const figureCaptionIdx = docXml.indexOf('ReportFigureCaption');
  assert.ok(figureParaIdx > 0 && figureCaptionIdx > figureParaIdx, 'Figure caption must follow figure image');

  const tableCaptionXml = docXml.match(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?ReportTableCaption[\s\S]*?<\/w:p>/u)?.[0] ?? '';
  const tableCaptionText = [...tableCaptionXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(m => m[1]).join('');
  assert.equal(tableCaptionText, '表 1-1  不同消费分群样本规模与复购转化率对比');

  const figCaptionXml = docXml.match(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?ReportFigureCaption[\s\S]*?<\/w:p>/u)?.[0] ?? '';
  const figCaptionText = [...figCaptionXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/gu)].map(m => m[1]).join('');
  assert.equal(figCaptionText, '图 1-1  三类细分客群样本人数分布结构');
});

test('CI-FE-23.19 — buildDocx sets display equations in a borderless 3-cell row with centered OMML and right-aligned number without dot leaders', async () => {
  const zip = await getFixtureDocxZip();
  const docXml = await zip.file('word/document.xml').async('string');

  const eqTable = [...docXml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/gu)]
    .map(m => m[0])
    .find(t => t.includes('ReportEquation'));
  assert.ok(eqTable, 'Expected borderless 3-column equation table');

  assert.match(eqTable, /<m:oMathPara><m:oMathParaPr><m:jc m:val="center"\/><\/m:oMathParaPr>/u);
  assert.match(eqTable, /<w:jc w:val="right"\/>[\s\S]*?<w:t(?:\s[^>]*)?>（1-1）<\/w:t>/u);
  assert.doesNotMatch(eqTable, /w:leader="dot"|w:val="dotted"|w:val="dashed"/u);
  assert.doesNotMatch(eqTable, /w:val="single"/u, 'Equation layout table must be 100% borderless');
});

test('CI-FE-23.20 — buildDocx enforces blind-review empty author metadata in docProps/core.xml and clean wp:docPr descr', async () => {
  const zip = await getFixtureDocxZip();
  const coreXml = await zip.file('docProps/core.xml').async('string');

  assert.doesNotMatch(coreXml, /<dc:creator>[^<]+<\/dc:creator>/u);
  assert.doesNotMatch(coreXml, /<cp:lastModifiedBy>[^<]+<\/cp:lastModifiedBy>/u);
  assert.doesNotMatch(coreXml, /<dc:title>[^<]+<\/dc:title>/u);
  assert.doesNotMatch(coreXml, /zyy20|Users\\|\/home\//iu);

  const docXml = await zip.file('word/document.xml').async('string');
  for (const m of docXml.matchAll(/<wp:docPr\b([^>]*?)\/?>/gu)) {
    const descr = /\bdescr="([^"]*)"/u.exec(m[1])?.[1] ?? '';
    assert.ok(descr.length > 0);
    assert.equal(descr.includes('**'), false);
    assert.doesNotMatch(descr, FORBIDDEN_BRACKETS_RE);
  }
});

// ============================================================================
// Group 4 (Tests 21-23): PowerPoint `.pptx` Bold Runs, Three-Line Table & Blind Review
// ============================================================================

let cachedPptxZip = null;
async function getFixturePptxZip() {
  if (!cachedPptxZip) {
    const content = await buildNationalAwardFixture();
    const blob = await buildPptx(content, renderSvgToPng);
    cachedPptxZip = await JSZip.loadAsync(await blob.arrayBuffer());
  }
  return cachedPptxZip;
}

test('CI-FE-23.21 — buildPptx renders **...** scan anchors as bold <a:rPr b="1"> runs with 0 raw ** while keeping *p/**p/***p stars', async () => {
  const zip = await getFixturePptxZip();
  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');

  const boldTexts = [];
  const allSlideTexts = [];
  for (const run of slideXml.matchAll(/<a:r>([\s\S]*?)<\/a:r>/gu)) {
    const rPr = /<a:rPr\b[^>]*>/u.exec(run[1])?.[0] ?? '';
    const t = /<a:t>([\s\S]*?)<\/a:t>/u.exec(run[1])?.[1] ?? '';
    allSlideTexts.push(t);
    if (/\bb="1"/u.test(rPr)) boldTexts.push(t);
  }

  for (const expectedAnchor of ['三阶段 PPS 抽样', '二元 Logistic 回归', 'OR = 2.84']) {
    assert.ok(
      boldTexts.some(t => t.includes(expectedAnchor)),
      `Expected bold PPTX run for "${expectedAnchor}", got: ${boldTexts.join(' | ')}`,
    );
  }

  const joined = allSlideTexts.join('');
  assert.ok(joined.includes('*p &lt; 0.05'));
  assert.ok(joined.includes('**p &lt; 0.01'));
  assert.ok(joined.includes('***p &lt; 0.001'));
  assert.ok(joined.includes('0.642***'));

  const scrubbed = joined
    .replace(/\*\*\*p &lt; 0\.001/gu, '')
    .replace(/\*\*p &lt; 0\.01/gu, '')
    .replace(/0\.642\*\*\*/gu, '');
  assert.equal(scrubbed.includes('**'), false, `Zero stray ** allowed in PPTX slide runs: ${scrubbed}`);
});

test('CI-FE-23.22 — buildPptx enforces Three-Line Table border weights (19050 EMU = 1.5pt, 9525 EMU = 0.75pt) and centered cells', async () => {
  const zip = await getFixturePptxZip();
  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');

  assert.match(slideXml, /<a:tbl>/u);
  assert.match(slideXml, /w="19050"/u, '1.5pt top/bottom rules = 19050 EMU');
  assert.match(slideXml, /w="9525"/u, '0.75pt header-bottom rule = 9525 EMU');
  assert.match(slideXml, /algn="ctr"/u);
});

test('CI-FE-23.23 — buildPptx enforces blind-review anonymity in docProps/core.xml and clean Chinese p:cNvPr descr', async () => {
  const zip = await getFixturePptxZip();
  const coreXml = await zip.file('docProps/core.xml').async('string');

  assert.doesNotMatch(coreXml, /<dc:creator>[^<]+<\/dc:creator>/u);
  assert.doesNotMatch(coreXml, /zyy20|PptxGenJS/iu);

  const slideXml = await zip.file('ppt/slides/slide1.xml').async('string');
  for (const m of slideXml.matchAll(/<p:cNvPr\b([^>]*?)\/?>/gu)) {
    const descr = /\bdescr="([^"]*)"/u.exec(m[1])?.[1] ?? '';
    assert.ok(descr.length > 0);
    assert.equal(descr.includes('**'), false);
    assert.doesNotMatch(descr, FORBIDDEN_BRACKETS_RE);
  }
});

// ============================================================================
// Group 5 (Tests 24-30): LaTeX `.tex` Typesetting, Security & Cross-Channel Parity
// ============================================================================

test('CI-FE-23.24 — generateLatexBody converts all 12 scan anchors to escaped \\textbf{...} with 0 raw ** residue', async () => {
  const content = await buildNationalAwardFixture();
  const draft = await createLatexReport(content);
  const body = draft.body;

  assert.match(body, /\\textbf\{三阶段 PPS 抽样\}/u);
  assert.match(body, /\\textbf\{1,248 份有效问卷\}/u);
  assert.match(body, /\\textbf\{设计效应 Deff = 1\.42\}/u);
  assert.match(body, /\\textbf\{Cronbach's α = 0\.892\}/u);
  assert.match(body, /\\textbf\{KMO = 0\.864\}/u);
  assert.match(body, /\\textbf\{结构方程模型\}/u);
  assert.match(body, /\\textbf\{中介效应占比 38\.6\\%\}/u, 'Percent inside \\textbf{} must be escaped as \\%');
  assert.match(body, /\\textbf\{K-Means 四群组聚类\}/u);
  assert.match(body, /\\textbf\{轮廓系数 0\.447\}/u);
  assert.match(body, /\\textbf\{二元 Logistic 回归\}/u);
  assert.match(body, /\\textbf\{OR = 2\.84\}/u);
  assert.match(body, /\\textbf\{边际复购提升 14\.2\\%\}/u);
  assert.match(body, /\\textbf\{关键词：\}/u);
});

test('CI-FE-23.25 — generateLatexBody preserves *p < 0.05, **p < 0.01, ***p < 0.001, and 0.642*** while neutralizing TeX injection inside **...**', async () => {
  const content = await buildNationalAwardFixture();
  const body = generateLatexBody(content);

  assert.ok(body.includes('*p < 0.05'));
  assert.ok(body.includes('**p < 0.01'));
  assert.ok(body.includes('***p < 0.001'));
  assert.ok(body.includes('0.642***'));
  assert.ok(body.includes('0.418**'));

  const scrubbed = body
    .replace(/\*\*\*p < 0\.001/gu, '')
    .replace(/\*\*p < 0\.01/gu, '')
    .replace(/0\.642\*\*\*/gu, '')
    .replace(/0\.418\*\*/gu, '');
  assert.equal(scrubbed.includes('**'), false, `Zero stray ** allowed in generated .tex body: ${scrubbed}`);

  // Malicious TeX command inside a bold anchor must be escaped via escapeLatexParagraphText:
  const injectionDraft = createEditorContent();
  injectionDraft.report = [
    {
      id: 'sec-inj',
      title: '一、安全测试',
      body: '测试 **\\input{secret} & 50% _ #1** 防注入。',
      source: '',
    },
  ];
  const safeTex = generateLatexBody(injectionDraft);
  assert.match(
    safeTex,
    /\\textbf\{\\textbackslash\{\}input\\\{secret\\\} \\& 50\\% \\_ \\#1\}/u,
  );
  assert.equal(safeTex.includes('\\input{'), false);
});

test('CI-FE-23.26 — generateLatexBody preserves inline math \\(...\\) and right-aligned display equation \\tag{1-1}', async () => {
  const content = await buildNationalAwardFixture();
  const body = generateLatexBody(content);

  assert.match(body, /\\\(\\chi\^2\(2\)=48\.62\\\)/u);
  assert.match(body, /\\\(Deff=1\.42\\\)/u);
  assert.match(
    body,
    /\\\[\n\\ln\\left\(\\frac\{P_i\}\{1-P_i\}\\right\)=\\beta_0\+\\beta_1 X_i\+\\gamma Z_i \\tag\{1-1\}\n\\\]/u,
  );
  assert.doesNotMatch(body, /\\dotfill|\\leaders/u);
});

test('CI-FE-23.27 — generateLatexBody emits Booktabs 1.5bp/0.75bp/1.5bp three-line table with above-table and below-figure captions', async () => {
  const content = await buildNationalAwardFixture();
  const body = generateLatexBody(content);

  const tableBlock = body.match(/\\begin\{table\}\[htbp\][\s\S]*?\\end\{table\}/u)?.[0] ?? '';
  assert.ok(tableBlock.length > 0);
  assert.ok(tableBlock.indexOf('\\caption*{表 1-1\\quad ') < tableBlock.indexOf('\\begin{tabular}'));
  assert.match(tableBlock, /\\toprule\[1\.5bp\]/u);
  assert.match(tableBlock, /\\midrule\[0\.75bp\]/u);
  assert.match(tableBlock, /\\bottomrule\[1\.5bp\]/u);
  assert.doesNotMatch(tableBlock, /\\hline|\\begin\{tabular\}\{[^}]*\|/u, 'Zero \\hline or vertical rules allowed');

  const figureBlock = body.match(/\\begin\{figure\}\[htbp\][\s\S]*?\\end\{figure\}/u)?.[0] ?? '';
  assert.ok(figureBlock.length > 0);
  assert.ok(figureBlock.indexOf('\\ResearchImage{0}') < figureBlock.indexOf('\\caption*{图 1-1\\quad '));
});

test('CI-FE-23.28 — buildLatexSource enforces 17th-edition A4 geometry, 1.25x stretch, single-page abstract \\clearpage, and blind-review anonymity', async () => {
  const content = await buildNationalAwardFixture();
  const body = generateLatexBody(content);
  const fullSource = buildLatexSource({
    title: content.title,
    subtitle: content.subtitle,
    body,
    options: content.reportFormat.options,
    figureImages: ['res-logit-1#1'],
  });

  assert.match(fullSource, /\\documentclass\[UTF8,a4paper,zihao=-4\]\{ctexart\}/u);
  assert.match(fullSource, /\\usepackage\[top=25\.4mm,bottom=25\.4mm,left=31\.8mm,right=31\.8mm\]\{geometry\}/u);
  assert.match(fullSource, /\\IfFontExistsTF\{Times New Roman\}\{\\setmainfont\{Times New Roman\}\}\{\}/u);
  assert.match(fullSource, /\\setstretch\{1\.25\}/u);
  assert.match(fullSource, /\\setlength\{\\heavyrulewidth\}\{1\.5bp\}/u);
  assert.match(fullSource, /\\setlength\{\\lightrulewidth\}\{0\.75bp\}/u);
  assert.match(fullSource, /\\pagenumbering\{Roman\}/u);
  assert.match(fullSource, /\\pagenumbering\{arabic\}/u);
  assert.match(fullSource, /\\section\{摘要\}[\s\S]*?\\clearpage/u);
  assert.doesNotMatch(fullSource, /\\author\{|EVI-X/u);

  // Verify balanced \begin{env} / \end{env} pairs across the full .tex document:
  const stack = [];
  for (const m of fullSource.matchAll(/\\(begin|end)\{([A-Za-z*]+)\}/gu)) {
    if (m[1] === 'begin') stack.push(m[2]);
    else assert.equal(stack.pop(), m[2], `Unbalanced LaTeX environment: \\end{${m[2]}}`);
  }
  assert.equal(stack.length, 0, `Unclosed LaTeX environments: ${stack.join(', ')}`);
});

test('CI-FE-23.29 — reportLabels and numberedCaption enforce chapter-scoped numbering and exact two-space caption separator', async () => {
  const content = await buildNationalAwardFixture();
  content.report.push({
    id: 'sec-app',
    title: '附录一  补充稳健性检验',
    body: '',
    source: '',
    blocks: [
      { id: 'app-tbl', kind: 'table', text: '分层抽样权重明细', evidenceId: 'res-logit-1', valueColumn: 1 },
      { id: 'app-eq', kind: 'formula', text: 'w_h = N_h / n_h', evidenceId: '', valueColumn: 1 },
    ],
  });

  const labels = reportLabels(content.report);
  const bodyTbl = blockLabel(labels, 'sec-ch1', 'blk-tbl-1');
  const bodyFig = blockLabel(labels, 'sec-ch1', 'blk-fig-1');
  const bodyEq = blockLabel(labels, 'sec-ch1', 'blk-eq-1');
  const appTbl = blockLabel(labels, 'sec-app', 'app-tbl');
  const appEq = blockLabel(labels, 'sec-app', 'app-eq');

  assert.equal(numberedCaption(bodyTbl, '分群统计'), '表 1-1  分群统计');
  assert.equal(numberedCaption(bodyFig, '客群分布'), '图 1-1  客群分布');
  assert.equal(bodyEq?.label, '（1-1）');
  assert.equal(numberedCaption(appTbl, '抽样权重'), '附表 1  抽样权重');
  assert.equal(appEq?.label, '（附1）');
});

test('CI-FE-23.30 — End-to-end 4-channel parity gate: HTML, DOCX, PPTX, and LaTeX emit 0 brackets, 0 p=0.000, and 0 tech jargon', async () => {
  const { PaperText } = loadPaperBlocksModule();
  const content = await buildNationalAwardFixture();
  const labels = reportLabels(content.report);
  const citations = new Map([['ref- Cochran-1', 1]]);

  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: `${content.report[0].body}\n${content.report[1].body}`,
      labels,
      citations,
    }),
  );
  const docxZip = await getFixtureDocxZip();
  const docxXml = await docxZip.file('word/document.xml').async('string');
  const pptxZip = await getFixturePptxZip();
  const pptxXml = await pptxZip.file('ppt/slides/slide1.xml').async('string');
  const texBody = generateLatexBody(content);

  for (const [channel, payload] of [
    ['PaperText HTML', html],
    ['DOCX document.xml', docxXml],
    ['PPTX slide1.xml', pptxXml],
    ['LaTeX body', texBody],
  ]) {
    assert.doesNotMatch(payload, FORBIDDEN_BRACKETS_RE, `${channel} must contain 0 forbidden brackets`);
    assert.doesNotMatch(payload, P_ZERO_ROUNDING_RE, `${channel} must contain 0 p=0.000 rounding artifacts`);
    assert.doesNotMatch(payload, INTERNAL_JARGON_RE, `${channel} must contain 0 internal tech jargon`);
  }
});
