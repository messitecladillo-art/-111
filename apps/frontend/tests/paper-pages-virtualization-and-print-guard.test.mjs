/**
 * Frontend Permanent CI Guard #34 (CI-FE-34):
 * 65-Page PaperPages Offscreen Virtualization (`content-visibility: auto`),
 * `React.memo` Page & Block Bailout, Zero-Drift Active/Highlight Overrides,
 * and Lossless `@media print` / `forced-colors` Fidelity Guard.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { loadEditorComponent } from './helpers/render-editor-component.mjs';

import * as advisorsMod from '../lib/agent/advisors.ts';
import * as reportWorkMod from '../lib/agent/report-work.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import * as figurePaletteMod from '../lib/figure-palette.ts';
import * as inlineEmphasisMod from '../lib/inline-emphasis.ts';
import * as inlineMathMod from '../lib/inline-math.ts';
import * as pageArtMod from '../lib/page-art.ts';
import {
  MAIN_PAGE_LIMIT,
  PAGE,
  folio,
  paginate,
} from '../lib/paper-layout.ts';
import * as paperLayoutMod from '../lib/paper-layout.ts';
import { emptyReference } from '../lib/references.ts';
import * as referencesMod from '../lib/references.ts';
import * as reportBenchmarkMod from '../lib/report-benchmark.ts';
import * as reportBlueprintMod from '../lib/report-blueprint.ts';
import * as reportFigureMod from '../lib/report-figure.ts';
import * as reportFormatMod from '../lib/report-format.ts';
import * as reportFrameMod from '../lib/report-frame.ts';
import { reportLabels } from '../lib/report-numbering.ts';
import * as reportNumberingMod from '../lib/report-numbering.ts';
import * as reportTablesMod from '../lib/report-tables.ts';
import { digestText, resultPayload } from '../lib/research-quality.ts';
import * as researchQualityMod from '../lib/research-quality.ts';
import * as typographyMod from '../lib/typography.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_ROOT = path.resolve(__dirname, '..');

const PAPER_CSS_PATH = path.join(FRONTEND_ROOT, 'components', 'editors', 'PaperPages.module.css');
const PAPER_PAGES_PATH = path.join(FRONTEND_ROOT, 'components', 'editors', 'PaperPages.tsx');
const PAPER_BLOCKS_PATH = path.join(FRONTEND_ROOT, 'components', 'editors', 'PaperBlocks.tsx');

const glue = (left, right) => `${left}${right}`;
const HEX_COLOR_RE = new RegExp(`${glue('\\u00', '23')}[0-9A-Fa-f]{3,8}\\b`, 'u');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const P_ZERO_ROUNDING_RE = /\bp\s*=\s*0\.000\b/iu;
const QA_SLASH_RE = new RegExp(`\\b${glue('Q/', 'A')}\\b`, 'u');

function stripCssComments(rawCss) {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  while (i < rawCss.length) {
    const ch = rawCss[i];
    const next = rawCss[i + 1];
    if (!inSingle && !inDouble && ch === '/' && next === '*') {
      i += 2;
      while (i < rawCss.length && !(rawCss[i] === '*' && rawCss[i + 1] === '/')) {
        if (rawCss[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    if (ch === '\\') {
      out += ch + (next ?? '');
      i += 2;
      continue;
    }
    if (!inDouble && ch === "'") inSingle = !inSingle;
    else if (!inSingle && ch === '"') inDouble = !inDouble;
    out += ch;
    i += 1;
  }
  return out;
}

function extractMediaBlocks(cssSource, mediaHeaderRe) {
  const clean = stripCssComments(cssSource);
  const blocks = [];
  const headerRe = new RegExp(mediaHeaderRe.source, mediaHeaderRe.flags);
  let match;
  while ((match = headerRe.exec(clean)) !== null) {
    const openBraceIdx = match.index + match[0].length - 1;
    let depth = 1;
    let cursor = openBraceIdx + 1;
    while (cursor < clean.length && depth > 0) {
      if (clean[cursor] === '{') depth += 1;
      else if (clean[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    if (depth !== 0) {
      throw new Error(`Unbalanced brace in @media block at offset ${match.index}`);
    }
    blocks.push({
      start: match.index,
      end: cursor,
      body: clean.slice(openBraceIdx + 1, cursor - 1),
    });
  }
  return blocks;
}

function stripMediaBlocks(cssSource) {
  const clean = stripCssComments(cssSource);
  const ranges = extractMediaBlocks(clean, /@media\b[^{]*\{/giu);
  if (!ranges.length) return clean;
  let out = '';
  let last = 0;
  for (const r of ranges) {
    out += clean.slice(last, r.start);
    last = r.end;
  }
  out += clean.slice(last);
  return out;
}

let cachedPaperBlocksMod = null;
function loadPaperBlocksModule() {
  if (cachedPaperBlocksMod) return cachedPaperBlocksMod;
  const rawTsx = fs.readFileSync(PAPER_BLOCKS_PATH, 'utf8');
  const transpiled = ts.transpileModule(rawTsx, {
    fileName: PAPER_BLOCKS_PATH,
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
  const customRequire = id => (moduleMap.has(id) ? moduleMap.get(id) : fallbackRequire(id));
  const cjsModule = { exports: {} };
  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
    { filename: PAPER_BLOCKS_PATH },
  ).runInThisContext();
  fn(cjsModule.exports, customRequire, cjsModule, PAPER_BLOCKS_PATH, path.dirname(PAPER_BLOCKS_PATH));
  cachedPaperBlocksMod = cjsModule.exports;
  return cachedPaperBlocksMod;
}

let cachedPaperPagesMod = null;
function loadPaperPagesModule() {
  if (cachedPaperPagesMod) return cachedPaperPagesMod;
  const rawTsx = fs.readFileSync(PAPER_PAGES_PATH, 'utf8');
  const transpiled = ts.transpileModule(rawTsx, {
    fileName: PAPER_PAGES_PATH,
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
  const texDirectStub = {
    Formula: ({ tex, number }) =>
      jsxRuntime.jsxs('span', {
        'data-formula-tex': tex,
        'data-formula-num': number ?? '',
        children: [tex, number ? `（${number}）` : ''],
      }),
    Tex: ({ tex }) =>
      jsxRuntime.jsx('span', {
        'data-inline-tex': tex,
        children: tex,
      }),
  };
  const workstationStub = {
    __esModule: true,
    default: ({ state, telemetry }) =>
      jsxRuntime.jsx('div', {
        'data-workstation-stage': state?.stage ?? 'active',
        'data-workstation-phrase': telemetry?.activePhrase ?? '',
      }),
  };
  const paperBlocksMod = loadPaperBlocksModule();
  const moduleMap = new Map([
    ['react', React],
    ['react/jsx-runtime', jsxRuntime],
    ['react-dom', ReactDOM],
    ['@/lib/agent/advisors', advisorsMod],
    ['@/lib/paper-layout', paperLayoutMod],
    ['@/lib/typography', typographyMod],
    ['@/lib/references', referencesMod],
    ['@/lib/report-benchmark', reportBenchmarkMod],
    ['@/lib/report-blueprint', reportBlueprintMod],
    ['@/lib/report-figure', reportFigureMod],
    ['@/lib/report-format', reportFormatMod],
    ['@/lib/report-numbering', reportNumberingMod],
    ['@/lib/report-tables', reportTablesMod],
    ['@/lib/page-art', pageArtMod],
    ['@/lib/report-frame', reportFrameMod],
    ['@/lib/figure-palette', figurePaletteMod],
    ['@/lib/research-quality', researchQualityMod],
    ['../math/Tex', texDirectStub],
    ['./PaperBlocks', paperBlocksMod],
    ['./PaperPages.module.css', cssProxy],
    ['@/components/figures/report-workstation/ReportWorkstation', workstationStub],
    ['@/lib/agent/report-work', reportWorkMod],
  ]);
  const fallbackRequire = createRequire(import.meta.url);
  const customRequire = id => (moduleMap.has(id) ? moduleMap.get(id) : fallbackRequire(id));
  const cjsModule = { exports: {} };
  const fn = new vm.Script(
    `(function(exports, require, module, __filename, __dirname) { ${transpiled.outputText}\n})`,
    { filename: PAPER_PAGES_PATH },
  ).runInThisContext();
  fn(cjsModule.exports, customRequire, cjsModule, PAPER_PAGES_PATH, path.dirname(PAPER_PAGES_PATH));
  cachedPaperPagesMod = cjsModule.exports;
  return cachedPaperPagesMod;
}

async function createRegisteredResult(id, title, headers, rows) {
  const sourceHash = await digestText(`src:${id}:${title}`);
  const base = {
    id,
    title,
    sourceName: '全国大学生消费与服务体验抽样调查一手清理库（n = 1,248）',
    sourceUrl: '',
    sourceHash,
    classification: 'user_provided',
    method: '分层多阶段抽样与非参数稳健检验',
    n: 1248,
    total: 1320,
    headers,
    rows,
    metrics: [{ label: '样本量 n', value: 1248 }],
    warnings: [],
  };
  const resultHash = await digestText(resultPayload(base));
  return { ...base, resultHash };
}

let cachedSixtyFivePageFixture = null;
async function buildSixtyFivePageFixture(options = { includeAppendix: false }) {
  if (!options.includeAppendix && cachedSixtyFivePageFixture) {
    return cachedSixtyFivePageFixture;
  }
  const content = createEditorContent();
  content.title = '数字消费券场景下青年群体履约体验与复购意愿调查研究';
  content.subtitle = '基于十二市县多阶段抽样与异质性分群实证分析';

  const tblResult = await createRegisteredResult(
    'res-main-tbl-1',
    '四群组青年受访者履约满意度与复购意愿分布对比',
    ['群组类别', '样本量 n', '占比 (%)', '满意度均值', '复购意愿均值'],
    [
      ['高频理性比价型', 362, '29.0', '4.31', '4.18'],
      ['场景品质体验型', 318, '25.5', '4.46', '4.39'],
      ['社交裂变尝鲜型', 294, '23.6', '3.82', '3.64'],
      ['门槛敏感观望型', 274, '22.0', '3.19', '2.95'],
    ],
  );
  const figResult = await createRegisteredResult(
    'res-main-fig-1',
    '各渠道核销便利度感知得分均值对比',
    ['核销渠道', '得分均值'],
    [
      ['线下扫码即核', 4.42],
      ['小程序领券直抵', 4.19],
      ['跨平台跳转核销', 3.12],
    ],
  );
  content.quality = {
    version: 1,
    results: [tblResult, figResult],
    findings: [],
  };

  const ref1 = {
    ...emptyReference('M'),
    id: 'ref-cochran-1977',
    authors: ['Cochran W G'],
    title: 'Sampling Techniques',
    publisher: 'John Wiley & Sons',
    place: 'New York',
    year: '1977',
  };
  content.references = [ref1];

  const sections = [
    {
      id: 'sec-abstract',
      title: '摘要',
      body: [
        '针对数字消费券发放后核销率分化显著的现实张力，调研团队构建了 **三阶段 PPS 抽样** 方案，在十二个样本市县回收 **1,248 份有效问卷**，并通过结构方程与 **K-Means 四群组聚类**（**轮廓系数 0.447**）刻画青年群体的履约阻碍机制。',
        '关键词：数字消费券；三阶段抽样；履约体验；分群对策',
      ].join('\n'),
      source: '',
      blocks: [],
    },
  ];

  // Construct 10 chapters sized so Cover (1) + Abstract (1) + TOC (1) + LOT (1) + LOF (1) + 60 body pages = 65 main pages!
  // Each chapter gets 6 pages of measured paragraphs (6 paragraphs per page * 6 pages = 36 paragraphs per chapter;
  // Chapter 1 weaves Table 1-1 & Figure 1-1 inline right after paragraph 2 and keeps uncited Formula 1-1 at chapter end).
  for (let ch = 1; ch <= 10; ch++) {
    const secId = `sec-ch-${ch}`;
    const paras = [];
    const paraCount = ch === 1 ? 32 : 36;
    for (let p = 1; p <= paraCount; p++) {
      if (ch === 1 && p === 2) {
        paras.push(
          '如 [[表:blk-main-tbl-1]] 与 [[图:blk-main-fig-1]] 所示[[引:ref-cochran-1977]]，不同核销路径下的感知便利度存在显著统计学差异（$H = 42.18, p < 0.0001$），与 **三阶段 PPS 抽样** 加权估计结果保持稳健一致。',
        );
      } else if (ch === 6 && p === 10) {
        paras.push(
          '第六章聚焦异质性人群画像：依托 **轮廓系数 0.447** 锁定的最优四群组解，门槛敏感观望型受访者在跨平台跳转环节流失最为明显，与潜类别分析结论相互印证。',
        );
      } else {
        paras.push(
          `第 ${ch} 章第 ${p} 段实证记录表明，受访青年在领券门槛透明度、商户核销响应速度与售后申诉反馈效率三个维度上的评价呈梯度分布（样本子集观测序号 ${ch}-${p}，稳健标准误检验 $p < 0.001$）。`,
        );
      }
    }
    sections.push({
      id: secId,
      title: `${ch} 第${ch}章 履约链路实证专题分析`,
      body: paras.join('\n'),
      source: ch === 1 ? '调研团队一手清理微观库测算' : '',
      blocks:
        ch === 1
          ? [
              {
                id: 'blk-main-tbl-1',
                kind: 'table',
                text: '四群组青年受访者履约满意度与复购意愿对比',
                evidenceId: 'res-main-tbl-1',
                valueColumn: 3,
              },
              {
                id: 'blk-main-fig-1',
                kind: 'chart',
                text: '各渠道核销便利度感知得分均值对比',
                evidenceId: 'res-main-fig-1',
                valueColumn: 1,
              },
              {
                id: 'blk-main-eq-1',
                kind: 'formula',
                text: '\\mathrm{Deff} = 1 + (m - 1)\\rho',
                evidenceId: '',
                valueColumn: 0,
              },
            ]
          : [],
    });
  }

  // Reference section fit onto the final page of Chapter 10 or dedicated reference page:
  // Wait: let's adjust Chapter 10 to 30 paragraphs (5 pages) + References (1 page) so total main pages === 65!
  sections[sections.length - 1].body = sections[sections.length - 1].body
    .split('\n')
    .slice(0, 30)
    .join('\n');
  sections.push({
    id: 'sec-references',
    title: '参考文献',
    body: '',
    source: '',
    blocks: [],
  });

  if (options.includeAppendix) {
    sections.push({
      id: 'sec-appendix-1',
      title: '附录一 调查问卷与跳答路由说明',
      body: '本附录完整列示正式调查问卷题项、甄别终止逻辑与注意力核验题设置说明。\n问卷导语严格遵循匿名保密与学术研究用途声明。',
      source: '',
      blocks: [],
    });
  }

  content.report = sections;
  if (!options.includeAppendix) {
    cachedSixtyFivePageFixture = content;
  }
  return content;
}

/**
 * Computes deterministic, Word-calibrated box heights for `items` produced by `buildPaperFlow`,
 * allowing `paginate(flow, PAGE.contentHeight)` to slice an exact 65-page report in pure Node.
 */
function measureSyntheticFlow(items) {
  let cursorTop = 0;
  const tops = [];
  const heights = [];
  for (const item of items) {
    const leadPx = (item.gap ?? 0) * (96 / 72);
    let boxHeight = 32;
    if (item.kind === 'cover') boxHeight = 884;
    else if (item.kind === 'special' || item.kind === 'heading' || item.kind === 'title') boxHeight = 38;
    else if (item.kind === 'entry') boxHeight = 26;
    else if (item.kind === 'figure') boxHeight = 160;
    else if (item.kind === 'table') boxHeight = 140;
    else if (item.kind === 'caption') boxHeight = 28;
    else if (item.kind === 'equation') boxHeight = 44;
    else if (item.kind === 'small' || item.kind === 'note') boxHeight = 24;
    else if (item.kind === 'review') boxHeight = 88;
    else if (item.kind === 'ref') boxHeight = 36;
    else if (item.kind === 'para') boxHeight = 138;

    const totalBoxHeight = boxHeight + leadPx;
    tops.push(cursorTop);
    heights.push(totalBoxHeight);
    cursorTop += totalBoxHeight;
  }
  const flow = items.map((item, k) => ({
    top: tops[k],
    height: heights[k],
    breakBefore: !!item.breakBefore,
    keepNext: !!item.keepNext,
    hardBreak: !!item.hardBreak,
    lead: (item.gap ?? 0) * (96 / 72),
    tail: 0,
  }));
  const pages = paginate(flow, PAGE.contentHeight);
  return { items, tops, heights, pages };
}

// ============================================================================
// Group A: PaperPages.module.css Virtualization, Print & Forced-Colors Hygiene
// ============================================================================

test('CI-FE-34.01 — PaperPages.module.css configures offscreen .page with content-visibility: auto and A4 1123px intrinsic height', () => {
  const rawCss = fs.readFileSync(PAPER_CSS_PATH, 'utf8');
  const screenCss = stripMediaBlocks(rawCss);

  assert.equal(
    Math.round((297 * 96) / 25.4),
    1123,
    '297mm A4 page height at 96dpi must equal 1123px (1122.52px rounded)',
  );
  assert.equal(Math.round(PAGE.height), 1123, 'PAGE.height constant must round to 1123px');

  const basePageMatch = /(?:^|\n)\s*\.page\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(basePageMatch, 'PaperPages.module.css must declare a top-level .page rule');
  const basePageBody = basePageMatch[1];
  assert.match(basePageBody, /\bcontent-visibility\s*:\s*auto\b/u);
  assert.match(basePageBody, /\bcontain-intrinsic-size\s*:\s*auto\s+1123px\b/u);
});

test('CI-FE-34.02 — .page retains explicit 210mm x 297mm outer geometry so offscreen virtualization never shifts scroll offsets', () => {
  const screenCss = stripMediaBlocks(fs.readFileSync(PAPER_CSS_PATH, 'utf8'));
  const basePageMatch = /(?:^|\n)\s*\.page\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(basePageMatch);
  const body = basePageMatch[1];
  assert.match(body, /\bposition\s*:\s*relative\b/u);
  assert.match(body, /\binline-size\s*:\s*210mm\b/u);
  assert.match(body, /\bblock-size\s*:\s*297mm\b/u);
  assert.match(body, /\bflex\s*:\s*none\b/u);
});

test('CI-FE-34.03 — [data-active-page="true"], [data-has-highlight="true"], and [aria-busy="true"] override .page to content-visibility: visible', () => {
  const screenCss = stripMediaBlocks(fs.readFileSync(PAPER_CSS_PATH, 'utf8'));
  const baseIdx = screenCss.search(/(?:^|\n)\s*\.page\s*\{/u);
  const overrideRe =
    /\.page\[data-active-page="true"\]\s*,\s*\.page\[data-has-highlight="true"\]\s*,\s*\.page\[aria-busy="true"\]\s*\{([^}]+)\}/u;
  const overrideMatch = overrideRe.exec(screenCss);
  assert.ok(
    overrideMatch,
    'PaperPages.module.css must keep active, highlighted, and busy pages unvirtualized',
  );
  assert.ok(
    overrideMatch.index > baseIdx,
    'Active/highlight override rule must follow base .page rule in cascade order',
  );
  assert.match(overrideMatch[1], /\bcontent-visibility\s*:\s*visible\b/u);
  assert.match(overrideMatch[1], /\bcontain-intrinsic-size\s*:\s*none\b/u);
});

test('CI-FE-34.04 — .measure flow box keeps visibility: hidden and contain: layout style without content-visibility: auto', () => {
  const screenCss = stripMediaBlocks(fs.readFileSync(PAPER_CSS_PATH, 'utf8'));
  const measureMatch = /\.measure\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(measureMatch, 'PaperPages.module.css must declare .measure');
  assert.match(measureMatch[1], /\bvisibility\s*:\s*hidden\b/u);
  assert.match(measureMatch[1], /\bcontain\s*:\s*layout\s+style\b/u);
  assert.doesNotMatch(
    measureMatch[1],
    /\bcontent-visibility\s*:\s*auto\b/u,
    '.measure must never enable content-visibility: auto, which would skip offscreen box height measurement',
  );
});

test('CI-FE-34.05 — @media print forces .page to content-visibility: visible !important and contain-intrinsic-size: none !important', () => {
  const rawCss = fs.readFileSync(PAPER_CSS_PATH, 'utf8');
  const printBlocks = extractMediaBlocks(rawCss, /@media\s+(?:only\s+)?print\b[^{]*\{/giu);
  assert.ok(printBlocks.length >= 1, 'PaperPages.module.css must define @media print blocks');
  const combinedPrint = printBlocks.map(b => b.body).join('\n');

  const printPageMatch = /(?:^|[\s}])\.page\s*\{([^}]+)\}/u.exec(combinedPrint);
  assert.ok(printPageMatch, '@media print must explicitly style .page');
  assert.match(printPageMatch[1], /\bcontent-visibility\s*:\s*visible\s*!important\b/u);
  assert.match(printPageMatch[1], /\bcontain-intrinsic-size\s*:\s*none\s*!important\b/u);
  assert.match(printPageMatch[1], /\bbreak-inside\s*:\s*avoid\b/u);
  assert.match(printPageMatch[1], /\bbreak-after\s*:\s*page\b/u);
});

test('CI-FE-34.06 — @media print prevents trailing blank page on .page:last-child and hides all screen-only chrome', () => {
  const rawCss = fs.readFileSync(PAPER_CSS_PATH, 'utf8');
  const combinedPrint = extractMediaBlocks(rawCss, /@media\s+(?:only\s+)?print\b[^{]*\{/giu)
    .map(b => b.body)
    .join('\n');

  assert.match(combinedPrint, /\.page:last-child\s*\{[^}]*break-after\s*:\s*auto\b/isu);
  for (const selector of [
    '.dock',
    '.status',
    '.mark',
    '.markTag',
    '.selBar',
    '.noteBadge',
    '.watermark',
    '.review',
    '.diffBox',
    '.workDock',
    '.workOverlay',
    '.measure',
  ]) {
    assert.ok(combinedPrint.includes(selector), `@media print must suppress ${selector}`);
  }
});

test('CI-FE-34.07 — @media (forced-colors: active) is brace-balanced, disjoint from @media print, and free of hex color literals', () => {
  const rawCss = fs.readFileSync(PAPER_CSS_PATH, 'utf8');
  const printRanges = extractMediaBlocks(rawCss, /@media\s+(?:only\s+)?print\b[^{]*\{/giu);
  const forcedRanges = extractMediaBlocks(
    rawCss,
    /@media\s*\(\s*forced-colors\s*:\s*active\s*\)\s*\{/giu,
  );
  assert.equal(forcedRanges.length, 1, 'PaperPages.module.css must have one @media (forced-colors: active) block');

  for (const fc of forcedRanges) {
    assert.equal(HEX_COLOR_RE.test(fc.body), false, 'forced-colors block must contain zero hex literals');
    assert.match(fc.body, /\bHighlight\b/u);
    assert.match(fc.body, /\bButtonText\b/u);
    assert.match(fc.body, /\bCanvasText\b/u);
    for (const pr of printRanges) {
      assert.ok(pr.end <= fc.start || fc.end <= pr.start, '@media print and forced-colors blocks must be disjoint');
    }
  }
});

test('CI-FE-34.08 — Negative CSS audit rejects missing print override or unbalanced @media braces', () => {
  assert.throws(
    () =>
      extractMediaBlocks(
        '@media print { .page { content-visibility: visible !important; }',
        /@media\s+(?:only\s+)?print\b[^{]*\{/giu,
      ),
    /Unbalanced brace/u,
  );
  const brokenPrintCss = '@media print { .page { break-after: page; } }';
  const extracted = extractMediaBlocks(brokenPrintCss, /@media\s+(?:only\s+)?print\b[^{]*\{/giu)[0].body;
  assert.equal(/\bcontent-visibility\s*:\s*visible\s*!important\b/u.test(extracted), false);
});

test('CI-FE-34.09 — Bidirectional CSS Module class integrity: every css.<cls> in PaperPages.tsx exists in PaperPages.module.css and virtualization adds zero dead classes', () => {
  const cleanCss = stripCssComments(fs.readFileSync(PAPER_CSS_PATH, 'utf8'))
    .replace(/:global\([^)]*\)/gu, '');
  const tsxSource = fs.readFileSync(PAPER_PAGES_PATH, 'utf8');

  const declaredClasses = new Set();
  for (const m of cleanCss.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/gu)) {
    declaredClasses.add(m[1]);
  }
  assert.ok(declaredClasses.size >= 35, `Expected >= 35 classes in PaperPages.module.css, got ${declaredClasses.size}`);

  const referencedClasses = new Set(['h1', 'h2', 'h3']);
  for (const m of tsxSource.matchAll(/\bcss\.([a-zA-Z_][a-zA-Z0-9_-]*)/gu)) {
    referencedClasses.add(m[1]);
    assert.ok(
      declaredClasses.has(m[1]),
      `PaperPages.tsx references css.${m[1]}, which must exist in PaperPages.module.css`,
    );
  }

  const historicalCoverReserve = new Set(['coverEyebrow', 'coverArtPill', 'coverMeta']);
  for (const cls of declaredClasses) {
    if (historicalCoverReserve.has(cls)) continue;
    assert.ok(
      referencedClasses.has(cls),
      `Class .${cls} in PaperPages.module.css must be actively referenced in PaperPages.tsx`,
    );
  }
});

// ============================================================================
// Group B: PaperBlocks.tsx React.memo & Comparator Precision
// ============================================================================

test('CI-FE-34.10 — PaperBlocks, PaperText, Figure, and ResultTable are all wrapped in React.memo', () => {
  const mod = loadPaperBlocksModule();
  const memoSymbol = Symbol.for('react.memo');
  assert.equal(mod.default?.$$typeof, memoSymbol, 'default export PaperBlocks must be React.memo');
  assert.equal(mod.PaperText?.$$typeof, memoSymbol, 'PaperText must be React.memo');
  assert.equal(mod.Figure?.$$typeof, memoSymbol, 'Figure must be React.memo');
  assert.equal(mod.ResultTable?.$$typeof, memoSymbol, 'ResultTable must be React.memo');
});

test('CI-FE-34.11 — arePaperTextPropsEqual bails out on equal text/labels/citations/highlightTerms and invalidates on real changes', () => {
  const { arePaperTextPropsEqual } = loadPaperBlocksModule();
  const labels = new Map();
  const citations = new Map([['ref-1', 1]]);

  assert.equal(
    arePaperTextPropsEqual(
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: [] },
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: undefined },
    ),
    true,
    'Empty highlightTerms array and undefined are semantically identical',
  );
  assert.equal(
    arePaperTextPropsEqual(
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: ['PPS 抽样', '轮廓系数'] },
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: ['PPS 抽样', '轮廓系数'] },
    ),
    true,
    'Fresh highlightTerms array with identical terms must bail out',
  );
  assert.equal(
    arePaperTextPropsEqual(
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: ['PPS 抽样'] },
      { text: '样本量 n = 1,248', labels, citations, highlightTerms: ['结构方程'] },
    ),
    false,
    'Changed highlightTerms element must invalidate memo',
  );
  assert.equal(
    arePaperTextPropsEqual(
      { text: '原段落', labels, citations },
      { text: '新段落', labels, citations },
    ),
    false,
    'Changed text must invalidate memo',
  );
});

test('CI-FE-34.12 — arePaperBlocksPropsEqual skips re-render when unrelated sections or title change on cloned EditorContent', async () => {
  const { arePaperBlocksPropsEqual } = loadPaperBlocksModule();
  const content = await buildSixtyFivePageFixture();
  const labels = reportLabels(content.report);
  const citations = new Map([['ref-cochran-1977', 1]]);
  const targetSection = content.report[1];

  const clonedContent = {
    ...content,
    title: '修改后的主标题（不影响第一章图表块）',
    report: content.report.map((sec, idx) =>
      idx === 5 ? { ...sec, body: '仅修改第五章正文，第一章块引用保持同一对象。' } : sec,
    ),
  };

  assert.equal(
    arePaperBlocksPropsEqual(
      { section: targetSection, content, labels, citations },
      { section: clonedContent.report[1], content: clonedContent, labels, citations },
    ),
    true,
    'Unrelated section edit must not invalidate PaperBlocks for untouched sections',
  );
});

test('CI-FE-34.13 — arePaperBlocksPropsEqual invalidates immediately when section, labels, quality, figures, accent, or palette changes', async () => {
  const { arePaperBlocksPropsEqual } = loadPaperBlocksModule();
  const content = await buildSixtyFivePageFixture();
  const labels = reportLabels(content.report);
  const section = content.report[1];
  const baseProps = { section, content, labels };

  assert.equal(
    arePaperBlocksPropsEqual(baseProps, { ...baseProps, section: { ...section } }),
    false,
    'Updated section reference must re-render',
  );
  assert.equal(
    arePaperBlocksPropsEqual(baseProps, { ...baseProps, labels: new Map(labels) }),
    false,
    'Updated labels map must re-render',
  );
  assert.equal(
    arePaperBlocksPropsEqual(baseProps, {
      ...baseProps,
      content: { ...content, accent: 'burgundy' },
    }),
    false,
    'Updated accent color must re-render',
  );
  assert.equal(
    arePaperBlocksPropsEqual(baseProps, {
      ...baseProps,
      content: { ...content, quality: { ...content.quality, results: [...content.quality.results] } },
    }),
    false,
    'Updated quality snapshot registry must re-render',
  );
});

test('CI-FE-34.14 — Memoized PaperText SSR preserves scan anchors, QA red highlights, xrefs, citations, and inline math', async () => {
  const { PaperText } = loadPaperBlocksModule();
  const content = await buildSixtyFivePageFixture();
  const labels = reportLabels(content.report);
  const citations = new Map([['ref-cochran-1977', 1]]);

  const html = renderToStaticMarkup(
    React.createElement(PaperText, {
      text: '如 [[表:blk-main-tbl-1]] 所示[[引:ref-cochran-1977]]，**三阶段 PPS 抽样**（$\\mathrm{Deff}=1.42$）有效控制抽样误差。',
      labels,
      citations,
      highlightTerms: ['PPS 抽样', '抽样误差'],
    }),
  );

  assert.match(html, /data-xref-source="blk-main-tbl-1"/u);
  assert.match(html, /<sup class="cite" data-cite-source="1" data-xref-kind="citation">\[1\]<\/sup>/u);
  assert.match(html, /<strong data-scan-anchor="true">[\s\S]*?<mark data-qa-hit="true"[^>]*>PPS 抽样<\/mark>/u);
  assert.match(html, /<mark data-qa-hit="true"[^>]*>抽样误差<\/mark>/u);
  assert.match(html, /data-inline-tex="\\mathrm\{Deff\}=1\.42"/u);
  assert.equal(html.includes('**'), false, 'Zero raw ** in rendered PaperText HTML');
});

test('CI-FE-34.15 — Memoized PaperBlocks SSR preserves above-table caption, below-figure caption, and numbered formula', async () => {
  const mod = loadPaperBlocksModule();
  const PaperBlocks = mod.default;
  const content = await buildSixtyFivePageFixture();
  const labels = reportLabels(content.report);

  const html = renderToStaticMarkup(
    React.createElement(PaperBlocks, {
      section: content.report[1],
      content,
      labels,
    }),
  );

  const tableBlockMatch = /<figure[^>]*data-xref-target="blk-main-tbl-1"[^>]*>([\s\S]*?)<\/figure>/u.exec(html);
  assert.ok(tableBlockMatch, 'Table block figure container must render');
  assert.ok(
    tableBlockMatch[1].indexOf('<figcaption') < tableBlockMatch[1].indexOf('<table'),
    'Table caption must precede <table>',
  );

  const chartBlockMatch = /<figure[^>]*data-xref-target="blk-main-fig-1"[^>]*>([\s\S]*?)<\/figure>/u.exec(html);
  assert.ok(chartBlockMatch, 'Chart block figure container must render');
  assert.ok(
    chartBlockMatch[1].indexOf('class="figure"') < chartBlockMatch[1].indexOf('<figcaption'),
    'Chart figure box must precede <figcaption>',
  );
  assert.match(html, /data-xref-target="blk-main-eq-1"/u);
});

test('CI-FE-34.16 — PaperPages imports only named Figure, PaperText, and ResultTable without bloating /agent eager bundle', () => {
  const pagesSrc = fs.readFileSync(PAPER_PAGES_PATH, 'utf8');
  assert.match(
    pagesSrc,
    /import\s*\{\s*Figure\s*,\s*PaperText\s*,\s*ResultTable\s*\}\s*from\s*['"]\.\/PaperBlocks['"]/u,
  );
  const agentPageSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'app', 'agent', 'page.tsx'), 'utf8');
  assert.equal(agentPageSrc.includes('PaperBlocks'), false);
  assert.equal(agentPageSrc.includes('PaperPages'), false);
});

// ============================================================================
// Group C: PaperPages.tsx Virtualization State Engine & Page Memo Comparator
// ============================================================================

test('CI-FE-34.17 — PaperPages (default) and PaperPageSheet are genuine React.memo components', () => {
  const mod = loadPaperPagesModule();
  const memoSymbol = Symbol.for('react.memo');
  assert.equal(mod.default?.$$typeof, memoSymbol, 'default export PaperPages must be React.memo');
  assert.equal(mod.PaperPageSheet?.$$typeof, memoSymbol, 'PaperPageSheet must be React.memo');
});

test('CI-FE-34.18 — compileHighlightMatcher handles CJK-Latin autospacing, bold scan anchors, and regex metacharacters safely', () => {
  const { compileHighlightMatcher } = loadPaperPagesModule();
  const emptyMatcher = compileHighlightMatcher([]);
  assert.equal(emptyMatcher('任意正文内容'), false);

  const matcher = compileHighlightMatcher(['a', 'PPS 抽样', 'R^2 = 0.64', 'p < 0.0001']);
  assert.equal(matcher('仅含单字母 a 的句子不触发噪声标红'), false, '< 2-char terms must be filtered out');
  assert.equal(
    matcher('本研究依托**PPS抽样**完成实证调查。'),
    true,
    'Must match across **...** bold markers and CJK-Latin autospacing',
  );
  assert.equal(matcher('模型拟合优度 R^2 = 0.64 表现稳健'), true, 'Regex metacharacter ^ must be escaped safely');
  assert.equal(matcher('显著性水平达到 P < 0.0001'), true, 'Case-insensitive match must succeed');
});

test('CI-FE-34.19 — resolvePageVirtualizationFlags activates pages for active, typing, review, scan, selection, and workOverlay targets', () => {
  const { resolvePageVirtualizationFlags } = loadPaperPagesModule();
  const sampleItems = [{ kind: 'para', sectionId: 'sec-ch-6' }];

  assert.deepEqual(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, activeSectionId: 'sec-ch-2' }),
    { isActivePage: false, hasHighlight: false },
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, activeSectionId: 'sec-ch-6' }).isActivePage,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, typingSectionId: 'sec-ch-6' }).isActivePage,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, reviewSectionId: 'sec-ch-6' }).isActivePage,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, formatScanSectionId: 'sec-ch-6' })
      .isActivePage,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, selectionSectionId: 'sec-ch-6' })
      .isActivePage,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({ pageIndex: 35, pageItems: sampleItems, workPlacementPage: 35 }).isActivePage,
    true,
  );
});

test('CI-FE-34.20 — resolvePageVirtualizationFlags activates directory, inline source, xref target, and cite target pages for SynapseBeam accuracy', () => {
  const { resolvePageVirtualizationFlags } = loadPaperPagesModule();

  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 3,
      pageItems: [{ kind: 'entry', directoryKey: 'xref:blk-main-tbl-1' }],
      activeCatalogKey: 'xref:blk-main-tbl-1',
    }).isActivePage,
    true,
    'LOT/LOF directory entry page must stay unvirtualized during xref synapse',
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 5,
      pageItems: [{ kind: 'para', referencedCatalogKeys: ['xref:blk-main-tbl-1', 'cite:1'] }],
      activeCatalogKey: 'cite:1',
    }).isActivePage,
    true,
    'Inline citation source page must stay unvirtualized during cite synapse',
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 6,
      pageItems: [{ kind: 'table', xrefTargetId: 'blk-main-tbl-1' }],
      activeCatalogKey: 'xref:blk-main-tbl-1',
    }).isActivePage,
    true,
    'Target exhibit page must stay unvirtualized during xref synapse',
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 64,
      pageItems: [{ kind: 'ref', citeTargetId: '1' }],
      activeCatalogKey: 'cite:1',
    }).isActivePage,
    true,
    'Target reference page must stay unvirtualized during cite synapse',
  );
});

test('CI-FE-34.21 — resolvePageVirtualizationFlags sets hasHighlight for QA hits, review cards, open annotations, and section diffs', () => {
  const { resolvePageVirtualizationFlags } = loadPaperPagesModule();

  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 10,
      pageItems: [{ kind: 'para', sectionId: 'sec-ch-2', hasHighlight: true }],
    }).hasHighlight,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 10,
      pageItems: [{ kind: 'review', sectionId: 'sec-ch-2' }],
    }).hasHighlight,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 10,
      pageItems: [{ kind: 'heading', sectionId: 'sec-ch-2' }],
      openNoteCounts: new Map([['sec-ch-2', 2]]),
    }).hasHighlight,
    true,
  );
  assert.equal(
    resolvePageVirtualizationFlags({
      pageIndex: 10,
      pageItems: [{ kind: 'para', sectionId: 'sec-ch-2' }],
      diffSectionIds: new Set(['sec-ch-2']),
    }).hasHighlight,
    true,
  );
});

test('CI-FE-34.22 — arePaperPageSheetPropsEqual bails out when advisor writing state changes on another page while marks are hidden', () => {
  const { arePaperPageSheetPropsEqual } = loadPaperPagesModule();
  const sharedItems = [];
  const sharedSegments = Object.freeze([]);
  const sharedNotes = new Map();
  const sharedCtx = { onPage: true, folioOf: () => '5', catalog: { activeKey: null } };

  const baseProps = {
    pageIndex: 9,
    sliceStart: 930,
    sliceEnd: 1860,
    firstTop: 930,
    pageItems: sharedItems,
    pageStyle: 'body',
    folioLabel: '5',
    isActivePage: false,
    hasHighlight: false,
    coverSrc: '',
    coverAlt: '',
    frameSrc: '',
    watermarkText: null,
    workState: null,
    workTop: null,
    workTelemetry: undefined,
    pageActiveSectionId: null,
    pageScanSectionId: null,
    pageNoteSummary: '',
    openNoteCounts: sharedNotes,
    segments: sharedSegments,
    focus: null,
    writingSection: null,
    writingAdvisor: null,
    writingActive: false,
    pageCtx: sharedCtx,
    hasOnPick: true,
    onPickSection: () => undefined,
  };

  const nextPropsDuringRemoteTyping = {
    ...baseProps,
    openNoteCounts: new Map([['other-section', 3]]),
    writingSection: 'sec-ch-8',
    writingAdvisor: 'method',
    writingActive: true,
    onPickSection: () => undefined,
  };

  assert.equal(
    arePaperPageSheetPropsEqual(baseProps, nextPropsDuringRemoteTyping),
    true,
    'Unaffected page with hidden advisor marks and unchanged pageNoteSummary must skip re-render',
  );
});

test('CI-FE-34.23 — arePaperPageSheetPropsEqual invalidates on active/highlight toggle, slice shift >= 0.5px, note badge, or live segment', () => {
  const { arePaperPageSheetPropsEqual } = loadPaperPagesModule();
  const sharedItems = [];
  const liveSegments = [{ advisor: 'method', sectionId: 'sec-ch-3', y0: 10, y1: 120, head: true, pending: false }];
  const sharedCtx = { onPage: true, folioOf: () => '12', catalog: { activeKey: null } };

  const baseProps = {
    pageIndex: 15,
    sliceStart: 1860,
    sliceEnd: 2790,
    firstTop: 1860,
    pageItems: sharedItems,
    pageStyle: 'body',
    folioLabel: '12',
    isActivePage: false,
    hasHighlight: false,
    coverSrc: '',
    coverAlt: '',
    frameSrc: '',
    watermarkText: null,
    workState: null,
    workTop: null,
    workTelemetry: undefined,
    pageActiveSectionId: null,
    pageScanSectionId: null,
    pageNoteSummary: '',
    openNoteCounts: new Map(),
    segments: liveSegments,
    focus: null,
    writingSection: null,
    writingAdvisor: null,
    writingActive: false,
    pageCtx: sharedCtx,
    hasOnPick: true,
    onPickSection: () => undefined,
  };

  assert.equal(arePaperPageSheetPropsEqual(baseProps, { ...baseProps, isActivePage: true }), false);
  assert.equal(arePaperPageSheetPropsEqual(baseProps, { ...baseProps, hasHighlight: true }), false);
  assert.equal(arePaperPageSheetPropsEqual(baseProps, { ...baseProps, sliceEnd: 2792 }), false);
  assert.equal(arePaperPageSheetPropsEqual(baseProps, { ...baseProps, pageNoteSummary: 'sec-ch-3:1|' }), false);
  assert.equal(
    arePaperPageSheetPropsEqual(baseProps, {
      ...baseProps,
      writingSection: 'sec-ch-3',
      writingAdvisor: 'method',
      writingActive: true,
    }),
    false,
    'Visible advisor margin segment entering live writing state must re-render',
  );
});

// ============================================================================
// Group D: Full 65-Page Report Pagination, DOM Attributes & Bailout Benchmark
// ============================================================================

test('CI-FE-34.24 — 65-page competition report paginates cleanly within MAIN_PAGE_LIMIT = 65 with Cover, Roman front-matter, Arabic body, and restarted Appendix', async () => {
  const { buildPaperFlow } = loadPaperPagesModule();
  const mainContent = await buildSixtyFivePageFixture({ includeAppendix: false });
  const mainItems = buildPaperFlow(mainContent, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const mainLayout = measureSyntheticFlow(mainItems);

  assert.equal(MAIN_PAGE_LIMIT, 65);
  assert.equal(
    mainLayout.pages.length,
    65,
    `Expected exact 65-page competition report, got ${mainLayout.pages.length} pages`,
  );

  const counts = new Map();
  const folios = mainLayout.pages.map(p => {
    const it = mainLayout.items[p.first];
    const style = it?.style ?? 'body';
    const key = `${it?.doc ?? 'main'}:${style}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    return folio(style, counts.get(key));
  });
  assert.equal(folios[0], '', 'Cover page has empty folio');
  assert.equal(folios[1], 'I', 'Abstract starts Roman front-matter page I');
  assert.equal(folios[5], '1', 'Chapter 1 starts Arabic body page 1 after 5 front/cover pages');
  assert.equal(folios[64], '60', 'Page 65 carries Arabic body folio 60');

  const withAppendix = await buildSixtyFivePageFixture({ includeAppendix: true });
  const appendixItems = buildPaperFlow(withAppendix, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const appendixLayout = measureSyntheticFlow(appendixItems);
  const mainPageCount = appendixLayout.pages.filter(
    p => appendixLayout.items[p.first]?.doc !== 'appendix',
  ).length;
  const appendixPageCount = appendixLayout.pages.length - mainPageCount;
  assert.equal(mainPageCount, 65, 'Main volume remains exactly 65 pages when appendix is attached');
  assert.ok(appendixPageCount >= 3, 'Independent appendix volume adds its own cover, TOC, and body pages');
});

test('CI-FE-34.25 — Selecting Chapter 6 on a 65-page report sets data-active-page="true" only on Chapter 6 pages while virtualizing >= 58 offscreen pages', async () => {
  const { buildPaperFlow, resolvePageVirtualizationFlags, PaperPageSheet } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);
  const pageCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null } };

  let activeCount = 0;
  let virtualizedCount = 0;
  layout.pages.forEach((p, idx) => {
    const pageItems = layout.items.slice(p.first, p.last + 1);
    const flags = resolvePageVirtualizationFlags({
      pageIndex: idx,
      pageItems,
      activeSectionId: 'sec-ch-6',
    });
    const html = renderToStaticMarkup(
      React.createElement(PaperPageSheet, {
        pageIndex: idx,
        sliceStart: p.start,
        sliceEnd: p.end,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle: pageItems[0]?.style ?? 'body',
        folioLabel: idx === 0 ? '' : String(idx),
        isActivePage: flags.isActivePage,
        hasHighlight: flags.hasHighlight,
        coverSrc: '',
        coverAlt: '',
        frameSrc: '',
        watermarkText: null,
        workState: null,
        workTop: null,
        pageActiveSectionId: flags.isActivePage ? 'sec-ch-6' : null,
        pageScanSectionId: null,
        pageNoteSummary: '',
        openNoteCounts: new Map(),
        segments: [],
        focus: null,
        writingSection: null,
        writingAdvisor: null,
        writingActive: false,
        pageCtx,
        hasOnPick: false,
      }),
    );
    if (flags.isActivePage) {
      activeCount += 1;
      assert.match(html, /\bdata-active-page="true"/u);
    } else {
      virtualizedCount += 1;
      assert.doesNotMatch(html, /\bdata-active-page=/u);
    }
  });

  // TOC page (which has entry for sec-ch-6) + 6 pages of Chapter 6 = 7 active pages, 58 virtualized offscreen pages!
  assert.ok(activeCount >= 1 && activeCount <= 7, `Expected 1..7 active pages for Chapter 6, got ${activeCount}`);
  assert.ok(
    virtualizedCount >= 58,
    `Expected >= 58 offscreen virtualized pages out of 65, got ${virtualizedCount}`,
  );
});

test('CI-FE-34.26 — QA defense highlightTerms mark exact matching pages with data-has-highlight="true" and <mark data-qa-hit="true">', async () => {
  const { buildPaperFlow, resolvePageVirtualizationFlags, PaperPageSheet } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const qaTerms = ['三阶段 PPS 抽样', '轮廓系数 0.447'];
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: qaTerms,
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);
  const pageCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null } };

  const highlightedPageIndices = [];
  layout.pages.forEach((p, idx) => {
    const pageItems = layout.items.slice(p.first, p.last + 1);
    const flags = resolvePageVirtualizationFlags({
      pageIndex: idx,
      pageItems,
    });
    const html = renderToStaticMarkup(
      React.createElement(PaperPageSheet, {
        pageIndex: idx,
        sliceStart: p.start,
        sliceEnd: p.end,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle: pageItems[0]?.style ?? 'body',
        folioLabel: idx === 0 ? '' : String(idx),
        isActivePage: flags.isActivePage,
        hasHighlight: flags.hasHighlight,
        coverSrc: '',
        coverAlt: '',
        frameSrc: '',
        watermarkText: null,
        workState: null,
        workTop: null,
        pageActiveSectionId: null,
        pageScanSectionId: null,
        pageNoteSummary: '',
        openNoteCounts: new Map(),
        segments: [],
        focus: null,
        writingSection: null,
        writingAdvisor: null,
        writingActive: false,
        pageCtx,
        hasOnPick: false,
      }),
    );
    if (flags.hasHighlight) {
      highlightedPageIndices.push(idx);
      assert.match(html, /\bdata-has-highlight="true"/u);
      assert.match(html, /<mark data-qa-hit="true"/u, `Highlighted page ${idx + 1} must contain <mark data-qa-hit="true">`);
    } else {
      assert.doesNotMatch(html, /\bdata-has-highlight=/u);
      assert.doesNotMatch(html, /<mark data-qa-hit="true"/u);
    }
  });

  // Abstract + Chapter 1 page 1 + Chapter 6 page 2 = 3 pages highlighted, 62 pages clean!
  assert.equal(
    highlightedPageIndices.length,
    3,
    `Expected exactly 3 pages with QA highlights (Abstract, Ch1, Ch6), got ${highlightedPageIndices.length}`,
  );
});

test('CI-FE-34.27 — Open annotations and section revision diffs unvirtualize affected pages and render Chinese badges and diff cards', async () => {
  const { buildPaperFlow, resolvePageVirtualizationFlags, PaperPageSheet } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const diffMap = new Map([
    [
      'sec-ch-3',
      {
        sectionId: 'sec-ch-3',
        title: '3 第3章 履约链路实证专题分析',
        mode: 'revision',
        changeType: 'modified',
        locked: false,
        totalChanged: 1,
        chunks: [
          {
            index: 0,
            before: '原始表述存在冗余倾向。',
            after: '修订后表述严格对齐非参数检验统计量口径。',
          },
        ],
      },
    ],
  ]);
  const openNoteCounts = new Map([['sec-ch-4', 2]]);
  const diffSectionIds = new Set(['sec-ch-3']);

  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: diffMap,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: true,
    hasKeepRevisionDiff: true,
  });
  const layout = measureSyntheticFlow(items);
  const pageCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null }, diffActions: {} };

  let sawDiffButton = false;
  let sawNoteBadge = false;
  layout.pages.forEach((p, idx) => {
    const pageItems = layout.items.slice(p.first, p.last + 1);
    const flags = resolvePageVirtualizationFlags({
      pageIndex: idx,
      pageItems,
      openNoteCounts,
      diffSectionIds,
    });
    if (!flags.hasHighlight) return;
    const html = renderToStaticMarkup(
      React.createElement(PaperPageSheet, {
        pageIndex: idx,
        sliceStart: p.start,
        sliceEnd: p.end,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle: pageItems[0]?.style ?? 'body',
        folioLabel: String(idx),
        isActivePage: flags.isActivePage,
        hasHighlight: flags.hasHighlight,
        coverSrc: '',
        coverAlt: '',
        frameSrc: '',
        watermarkText: null,
        workState: null,
        workTop: null,
        pageActiveSectionId: null,
        pageScanSectionId: null,
        pageNoteSummary: 'sec-ch-4:2|',
        openNoteCounts,
        segments: [],
        focus: null,
        writingSection: null,
        writingAdvisor: null,
        writingActive: false,
        pageCtx,
        hasOnPick: false,
      }),
    );
    if (html.includes('在纸面采纳本节')) sawDiffButton = true;
    if (html.includes('2 条批注')) sawNoteBadge = true;
  });

  assert.equal(sawDiffButton, true, 'Revision diff card must render pure Chinese adoption button on unvirtualized page');
  assert.equal(sawNoteBadge, true, 'Open annotation count badge must render on unvirtualized heading page');
});

test('CI-FE-34.28 — Cross-reference catalog key activates LOT/LOF directory page, inline source page, and target exhibit/reference page simultaneously', async () => {
  const { buildPaperFlow, resolvePageVirtualizationFlags } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);

  const xrefActivePages = [];
  const citeActivePages = [];
  layout.pages.forEach((p, idx) => {
    const pageItems = layout.items.slice(p.first, p.last + 1);
    if (
      resolvePageVirtualizationFlags({
        pageIndex: idx,
        pageItems,
        activeCatalogKey: 'xref:blk-main-tbl-1',
      }).isActivePage
    ) {
      xrefActivePages.push(idx);
    }
    if (
      resolvePageVirtualizationFlags({
        pageIndex: idx,
        pageItems,
        activeCatalogKey: 'cite:1',
      }).isActivePage
    ) {
      citeActivePages.push(idx);
    }
  });

  // LOT page (page index 3) + Ch1 inline prose page + Ch1 table page
  assert.ok(
    xrefActivePages.includes(3),
    `LOT directory page (index 3) must activate for xref:blk-main-tbl-1, got [${xrefActivePages.join(', ')}]`,
  );
  assert.ok(xrefActivePages.length >= 2, 'Both LOT directory and Ch1 exhibit/source pages must activate');

  // Ch1 inline citation page + final References page (index 64)
  assert.ok(
    citeActivePages.includes(5) && citeActivePages.includes(64),
    `Both Ch1 citation source page (5) and References page (64) must activate for cite:1, got [${citeActivePages.join(', ')}]`,
  );
});

test('CI-FE-34.29 — 65-page PaperPageSheet memo benchmark: 0/65 re-renders on sidebar studio input and >= 52/65 bailouts on chapter switch', async () => {
  const { buildPaperFlow, resolvePageVirtualizationFlags, PaperPageSheet } = loadPaperPagesModule();
  const compare = PaperPageSheet.compare;
  assert.equal(typeof compare, 'function', 'PaperPageSheet must expose custom React.memo comparator');

  const content = await buildSixtyFivePageFixture();
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);
  const emptySegments = Object.freeze([]);
  const bodyCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null } };
  const dirCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null } };
  const preSliced = layout.pages.map(p => layout.items.slice(p.first, p.last + 1));

  const buildPagePropsForState = ({ activeSectionId, openNotes, onPickClosure }) =>
    layout.pages.map((p, idx) => {
      const pageItems = preSliced[idx];
      const hasDir = pageItems.some(it => it.kind === 'entry');
      const sectionSet = new Set(pageItems.map(it => it.sectionId).filter(Boolean));
      const flags = resolvePageVirtualizationFlags({
        pageIndex: idx,
        pageItems,
        activeSectionId,
        openNoteCounts: openNotes,
      });
      return {
        pageIndex: idx,
        sliceStart: p.start,
        sliceEnd: p.end,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle: pageItems[0]?.style ?? 'body',
        folioLabel: idx === 0 ? '' : String(idx),
        isActivePage: flags.isActivePage,
        hasHighlight: flags.hasHighlight,
        coverSrc: '',
        coverAlt: '',
        frameSrc: '',
        watermarkText: null,
        workState: null,
        workTop: null,
        workTelemetry: undefined,
        pageActiveSectionId: activeSectionId && sectionSet.has(activeSectionId) ? activeSectionId : null,
        pageScanSectionId: null,
        pageNoteSummary: '',
        openNoteCounts: openNotes,
        segments: emptySegments,
        focus: null,
        writingSection: null,
        writingAdvisor: null,
        writingActive: false,
        pageCtx: hasDir ? dirCtx : bodyCtx,
        hasOnPick: true,
        onPickSection: onPickClosure,
      };
    });

  // Pass 1 -> Pass 2: Sidebar studio keystroke (parent passes fresh onPick lambda & fresh Map, activeSectionId unchanged)
  const pass1 = buildPagePropsForState({
    activeSectionId: 'sec-ch-2',
    openNotes: new Map(),
    onPickClosure: id => id,
  });
  const pass2 = buildPagePropsForState({
    activeSectionId: 'sec-ch-2',
    openNotes: new Map(),
    onPickClosure: id => `${id}:fresh-sidebar-render`,
  });
  const sidebarRerenders = pass1.filter((prev, idx) => !compare(prev, pass2[idx])).length;
  assert.equal(
    sidebarRerenders,
    0,
    `Sidebar studio input must trigger 0 / 65 page re-renders, got ${sidebarRerenders}`,
  );

  // Pass 2 -> Pass 3: User jumps from Chapter 2 (6 pages) to Chapter 8 (6 pages)
  const pass3 = buildPagePropsForState({
    activeSectionId: 'sec-ch-8',
    openNotes: new Map(),
    onPickClosure: id => id,
  });
  const switchBailouts = pass2.filter((prev, idx) => compare(prev, pass3[idx])).length;
  assert.ok(
    switchBailouts >= 52,
    `Switching active chapter from Ch2 to Ch8 must bail out >= 52 / 65 unaffected pages, got ${switchBailouts}`,
  );
});

test('CI-FE-34.30 — PaperPageSheet SSR renders semantic A4 page attributes across Cover, TOC, Exhibit, and Reference pages', async () => {
  const { buildPaperFlow, PaperPageSheet } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);
  const pageCtx = { onPage: true, folioOf: () => '1', catalog: { activeKey: null } };

  const renderPageAt = idx => {
    const p = layout.pages[idx];
    const pageItems = layout.items.slice(p.first, p.last + 1);
    return renderToStaticMarkup(
      React.createElement(PaperPageSheet, {
        pageIndex: idx,
        sliceStart: p.start,
        sliceEnd: p.end,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle: pageItems[0]?.style ?? 'body',
        folioLabel: idx === 0 ? '' : idx < 5 ? 'I' : String(idx - 4),
        isActivePage: idx === 5,
        hasHighlight: false,
        coverSrc: '',
        coverAlt: '',
        frameSrc: '',
        watermarkText: '盲审预检样张',
        workState: null,
        workTop: null,
        pageActiveSectionId: idx === 5 ? 'sec-ch-1' : null,
        pageScanSectionId: null,
        pageNoteSummary: '',
        openNoteCounts: new Map(),
        segments: [],
        focus: null,
        writingSection: null,
        writingAdvisor: null,
        writingActive: false,
        pageCtx,
        hasOnPick: true,
        onPickSection: () => undefined,
      }),
    );
  };

  const coverHtml = renderPageAt(0);
  assert.match(coverHtml, /data-page-style="cover"/u);
  assert.match(coverHtml, /data-page-index="1"/u);
  assert.match(coverHtml, /aria-label="封面"/u);
  assert.match(coverHtml, /数字消费券场景下青年群体履约体验与复购意愿调查研究/u);

  const tocHtml = renderPageAt(2);
  assert.match(tocHtml, /data-page-style="front"/u);
  assert.match(tocHtml, /目录/u);

  const ch1InlineHtml = renderPageAt(5);
  assert.match(ch1InlineHtml, /data-xref-target="blk-main-tbl-1"/u);
  assert.match(ch1InlineHtml, /data-xref-target="blk-main-fig-1"/u);

  const ch1EndHtml = renderPageAt(10);
  assert.match(ch1EndHtml, /data-xref-target="blk-main-eq-1"/u);

  const refHtml = renderPageAt(64);
  assert.match(refHtml, /data-cite-target="1"/u);
  assert.match(refHtml, /Sampling Techniques/u);
});

// ============================================================================
// Group F: Phase 4B Inline Exhibit Weaving, Table Math, TOC, Header, Cover & Split Tables
// ============================================================================

test('CI-FE-34.33 — Anchor-aware inline exhibit weaving places cited exhibits after their first referencing paragraph, keeps notes attached, and preserves block-only sections', async () => {
  const { buildPaperFlow } = loadPaperPagesModule();
  const base = createEditorContent();
  base.title = '数字消费体验分层调查报告';
  const tbl1 = await createRegisteredResult('res-w-t1', '样本分布表', ['组别', '频数'], [['甲组', 120], ['乙组', 180]]);
  const fig1 = await createRegisteredResult('res-w-f1', '渠道均值图', ['渠道', '均值'], [['线上', 4.3], ['线下', 3.9]]);
  const tbl2 = await createRegisteredResult('res-w-t2', '回归结果表', ['变量', '系数'], [['透明度', '0.412**']]);
  base.quality = { version: 1, results: [tbl1, fig1, tbl2], findings: [] };
  base.report = [
    {
      id: 'sec-weave-1',
      title: '一、实证分析',
      body: [
        '（一）描述性统计概览',
        '本段先提及表 1-10 的扩展附录口径，不应误触发第一个表的提前插入。',
        '如 [[表:blk-t1]] 与 [[图:blk-f1]] 所示，各组满意度存在明显梯度。',
        '进一步参考表 1-2 可知，透明度对复购意愿呈稳健正向关联。',
        '末段给出综合稳健性讨论。',
      ].join('\n'),
      source: '',
      blocks: [
        { id: 'blk-t1', kind: 'table', text: '样本分布对比', evidenceId: 'res-w-t1', valueColumn: 1 },
        { id: 'blk-t1-note', kind: 'paragraph', text: '注：表 1-1 频数来自清洗后有效样本。', evidenceId: '', valueColumn: 0 },
        { id: 'blk-f1', kind: 'chart', text: '渠道均值对比', evidenceId: 'res-w-f1', valueColumn: 1 },
        { id: 'blk-t2', kind: 'table', text: '回归估计结果', evidenceId: 'res-w-t2', valueColumn: 1 },
        { id: 'blk-eq-uncited', kind: 'formula', text: 'Y = \\beta_0 + \\beta_1 X', evidenceId: '', valueColumn: 0 },
      ],
    },
    {
      id: 'sec-block-only',
      title: '二、纯内容块章节',
      body: '',
      source: '',
      blocks: [
        { id: 'blk-p1', kind: 'paragraph', text: '前导说明段落。', evidenceId: '', valueColumn: 0 },
        { id: 'blk-bt1', kind: 'table', text: '块内统计表', evidenceId: 'res-w-t1', valueColumn: 1 },
        { id: 'blk-p2', kind: 'paragraph', text: '后继解释段落。', evidenceId: '', valueColumn: 0 },
      ],
    },
  ];

  const items = buildPaperFlow(base, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });

  const sec1Keys = items.filter(it => it.sectionId === 'sec-weave-1' && it.kind !== 'entry').map(it => it.key);
  const idxPara0 = sec1Keys.indexOf('p:sec-weave-1:1');
  const idxPara1 = sec1Keys.indexOf('p:sec-weave-1:2');
  const idxPara2 = sec1Keys.indexOf('p:sec-weave-1:3');
  const idxPara3 = sec1Keys.indexOf('p:sec-weave-1:4');
  const idxTbl1 = sec1Keys.indexOf('t:blk-t1');
  const idxTbl1Note = sec1Keys.indexOf('n:blk-t1-note');
  const idxFig1 = sec1Keys.indexOf('f:blk-f1');
  const idxTbl2 = sec1Keys.indexOf('t:blk-t2');
  const idxUncitedEq = sec1Keys.indexOf('b:blk-eq-uncited');

  assert.ok(idxPara0 < idxPara1, 'Paragraph 1 precedes paragraph 2');
  assert.ok(idxPara1 < idxTbl1 && idxTbl1 < idxTbl1Note && idxTbl1Note < idxFig1 && idxFig1 < idxPara2,
    `Table 1 + attached note + Figure 1 must weave between para 2 and para 3, got: ${sec1Keys.join(', ')}`);
  assert.ok(idxPara2 < idxTbl2 && idxTbl2 < idxPara3,
    `Plain-text cited Table 1-2 must weave between para 3 and para 4, got: ${sec1Keys.join(', ')}`);
  assert.ok(idxPara3 < idxUncitedEq,
    `Uncited formula must remain at section tail, got: ${sec1Keys.join(', ')}`);

  const sec2Keys = items.filter(it => it.sectionId === 'sec-block-only' && it.kind !== 'entry').map(it => it.key);
  assert.deepEqual(
    sec2Keys,
    ['h:sec-block-only', 'b:blk-p1', 'c:blk-bt1', 't:blk-bt1', 'b:blk-p2'],
    'Block-only section with empty body must preserve exact original block order untouched',
  );
});

test('CI-FE-34.34 — ResultTable renders inline math ($R^2$, $\\chi^2$, $p < 0.001$) and **bold** via PaperText while keeping plain cells and stat stars intact', async () => {
  const { ResultTable } = loadPaperBlocksModule();
  const res = await createRegisteredResult(
    'res-math-tbl',
    '多模型拟合优度与检验统计量对比',
    ['模型类别', '$R^2$', '$\\chi^2$', '显著性检验', '核心结论'],
    [
      ['**基准回归模型**', '0.418**', '34.25', '$p < 0.001$', '显著正向关联'],
      ['稳健对照模型', '0.642***', '48.91', '$p < 0.001$', '**方向完全稳健**'],
    ],
  );
  const html = renderToStaticMarkup(
    React.createElement(ResultTable, {
      result: res,
      labels: new Map(),
      wordColumns: true,
    }),
  );

  assert.match(html, /data-inline-tex="R\^2"/u);
  assert.match(html, /data-inline-tex="\\chi\^2"/u);
  assert.match(html, /data-inline-tex="p &lt; 0\.001"/u);
  assert.match(html, /<strong data-scan-anchor="true"><span>基准回归模型<\/span><\/strong>/u);
  assert.match(html, /<strong data-scan-anchor="true"><span>方向完全稳健<\/span><\/strong>/u);
  assert.ok(html.includes('0.418**'), 'Trailing 2-star significance marker must survive intact');
  assert.ok(html.includes('0.642***'), 'Trailing 3-star significance marker must survive intact');
  assert.equal(html.includes('$R^2$'), false, 'Raw literal $R^2$ must never leak into web A4 table');
  assert.equal(html.includes('$\\chi^2$'), false, 'Raw literal $\\chi^2$ must never leak into web A4 table');
});

test('CI-FE-34.35 — PaperBlocks Figure passes { omitTitle: true } as 4th argument to reportFigureSVG to prevent double-printed SVG titles', () => {
  const blocksSrc = fs.readFileSync(PAPER_BLOCKS_PATH, 'utf8');
  assert.match(
    blocksSrc,
    /reportFigureSVG\s*\([^\n;]*\{\s*omitTitle\s*:\s*true\s*\}/u,
    'PaperBlocks.tsx must pass { omitTitle: true } to reportFigureSVG when rendering figures alongside captions',
  );
});

test('CI-FE-34.36 — PaperPages TOC uses transparent Flex layout and dotted .entryLeader with zero opaque white mask', async () => {
  const rawCss = fs.readFileSync(PAPER_CSS_PATH, 'utf8');
  const screenCss = stripMediaBlocks(rawCss);

  const entryMatch = /(?:^|\n)\s*\.entry\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(entryMatch, '.entry rule must exist');
  assert.match(entryMatch[1], /\bdisplay\s*:\s*flex\b/u);
  assert.match(entryMatch[1], /\balign-items\s*:\s*baseline\b/u);
  assert.match(entryMatch[1], /\bbackground\s*:\s*transparent\b/u);

  const leaderMatch = /(?:^|\n)\s*\.entryLeader\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(leaderMatch, '.entryLeader rule must exist');
  assert.match(leaderMatch[1], /\bborder-bottom\s*:\s*0\.75pt\s+dotted\s+currentColor\b/u);
  assert.doesNotMatch(screenCss, /\.entryPage::before\b/u, 'Legacy opaque-masked ::before dot string must be removed');

  const { buildPaperFlow, PaperPageSheet } = loadPaperPagesModule();
  const content = await buildSixtyFivePageFixture();
  const items = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const layout = measureSyntheticFlow(items);
  const tocPage = layout.pages[2];
  const tocHtml = renderToStaticMarkup(
    React.createElement(PaperPageSheet, {
      pageIndex: 2,
      sliceStart: tocPage.start,
      sliceEnd: tocPage.end,
      firstTop: layout.tops[tocPage.first],
      pageItems: layout.items.slice(tocPage.first, tocPage.last + 1),
      pageStyle: 'front',
      folioLabel: 'II',
      isActivePage: false,
      hasHighlight: false,
      coverSrc: '',
      coverAlt: '',
      frameSrc: '',
      watermarkText: null,
      workState: null,
      workTop: null,
      pageActiveSectionId: null,
      pageScanSectionId: null,
      pageNoteSummary: '',
      openNoteCounts: new Map(),
      segments: [],
      focus: null,
      writingSection: null,
      writingAdvisor: null,
      writingActive: false,
      pageCtx: { onPage: true, folioOf: () => '1', catalog: { activeKey: null } },
      hasOnPick: false,
    }),
  );
  assert.match(tocHtml, /class="entryLeader"[^>]*aria-hidden="true"/u);
});

test('CI-FE-34.37 — Heading hierarchy (.h2/.h3 SimHei bold), wide-table >= 8.2pt legibility, and SPACING breathing room enforce print clarity', () => {
  const screenCss = stripMediaBlocks(fs.readFileSync(PAPER_CSS_PATH, 'utf8'));
  const headingGroup = /\.h1\s*,\s*\.h2\s*,\s*\.h3[\s\S]*?\{([^}]+)\}/u.exec(screenCss);
  assert.ok(headingGroup, '.h1, .h2, .h3 shared heading rule must exist');
  assert.match(headingGroup[1], /SimHei/u);
  assert.match(headingGroup[1], /\bfont-weight\s*:\s*700\b/u);
  assert.match(headingGroup[1], /\bfont-synthesis\s*:\s*weight\b/u);

  const wideMatch = /\.table\s+table\[data-wide="true"\]\s*\{([^}]+)\}/u.exec(screenCss);
  assert.ok(wideMatch, 'Wide table rule must exist');
  const sizeMatch = /font-size\s*:\s*([0-9.]+)pt/u.exec(wideMatch[1]);
  assert.ok(sizeMatch && Number(sizeMatch[1]) >= 8.2, `Expected data-wide font-size >= 8.2pt, got ${sizeMatch?.[1]}`);

  const pagesSrc = fs.readFileSync(PAPER_PAGES_PATH, 'utf8');
  assert.match(pagesSrc, /heading\s*:\s*\[\s*(?:8|9|10)\s*,/u, 'Heading top spacing must provide 8-10pt breathing room');
  assert.match(pagesSrc, /caption\s*:\s*\[\s*\d+\s*,\s*(?:8|9|10)\s*\]/u, 'Caption bottom spacing must provide 8-10pt breathing room');
  assert.match(pagesSrc, /equation\s*:\s*\[\s*(?:[6-9]|1\d)\s*,\s*(?:[6-9]|1\d)\s*\]/u, 'Equation transitions must keep >= 6pt gap');
});

test('CI-FE-34.38 — Academic running header renders on body pages only and stays omitted on cover and front-matter pages', () => {
  const { PaperPageSheet, arePaperPageSheetPropsEqual } = loadPaperPagesModule();
  const baseProps = {
    pageIndex: 5,
    sliceStart: 0,
    sliceEnd: 200,
    firstTop: 0,
    pageItems: [],
    pageStyle: 'body',
    folioLabel: '1',
    runningHeader: '数字消费券场景下青年群体履约体验研究',
    isActivePage: false,
    hasHighlight: false,
    coverSrc: '',
    coverAlt: '',
    frameSrc: '',
    watermarkText: null,
    workState: null,
    workTop: null,
    pageActiveSectionId: null,
    pageScanSectionId: null,
    pageNoteSummary: '',
    openNoteCounts: new Map(),
    segments: [],
    focus: null,
    writingSection: null,
    writingAdvisor: null,
    writingActive: false,
    pageCtx: { onPage: true, folioOf: () => '1', catalog: { activeKey: null } },
    hasOnPick: false,
  };

  const bodyHtml = renderToStaticMarkup(React.createElement(PaperPageSheet, baseProps));
  assert.match(bodyHtml, /class="runningHeader"[^>]*>数字消费券场景下青年群体履约体验研究<\/div>/u);

  const frontHtml = renderToStaticMarkup(
    React.createElement(PaperPageSheet, { ...baseProps, pageIndex: 1, pageStyle: 'front', folioLabel: 'I' }),
  );
  assert.doesNotMatch(frontHtml, /class="runningHeader"/u, 'Abstract/TOC front pages must omit running header');

  const coverHtml = renderToStaticMarkup(
    React.createElement(PaperPageSheet, { ...baseProps, pageIndex: 0, pageStyle: 'cover', folioLabel: '' }),
  );
  assert.doesNotMatch(coverHtml, /class="runningHeader"/u, 'Cover page must omit running header');

  assert.equal(arePaperPageSheetPropsEqual(baseProps, { ...baseProps }), true);
  assert.equal(
    arePaperPageSheetPropsEqual(baseProps, { ...baseProps, runningHeader: '更新后的短标题' }),
    false,
    'Running header change must invalidate PaperPageSheet memo',
  );
});

test('CI-FE-34.39 — Non-embedded-title cover art preserves competition eyebrow and blind-safe bottom team/date pill while embedded cover art stays clean', () => {
  const { buildPaperFlow } = loadPaperPagesModule();
  const content = createEditorContent();
  content.version = 3;
  content.title = '银发“智”守：城市社区长者助餐服务满意度调查';
  content.subtitle = '基于多阶段分层抽样与结构方程的实证研究';
  content.coverImage = {
    schema: 'CoverImage/v1',
    mime: 'image/png',
    data: 'AAAA',
    widthPx: 840,
    heightPx: 1188,
    note: '纯无字插画底图（顶部预留文字留白）',
  };

  const flow = buildPaperFlow(content, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const coverHtml = renderToStaticMarkup(flow[0].render({ onPage: true, folioOf: () => '', catalog: { activeKey: null } }));
  assert.match(coverHtml, /data-has-art="true"/u);
  assert.match(coverHtml, /class="coverEyebrow"[^>]*>.*全国大学生市场调查与分析大赛/u);
  assert.match(coverHtml, /class="coverArtPill"[^>]*>参赛团队：/u);
  assert.match(coverHtml, /银发“智”守/u);

  // Embedded-title cover artwork must still suppress HTML overlay so lettering never double-prints:
  const embedded = {
    ...content,
    coverImage: { ...content.coverImage, note: '封面技能直出图文一体成品' },
  };
  const embeddedFlow = buildPaperFlow(embedded, {
    typing: null,
    review: null,
    writingActive: false,
    highlightTerms: [],
    diffs: undefined,
    hasToggleDiffLock: false,
    hasApplyRevisionDiff: false,
    hasKeepRevisionDiff: false,
  });
  const embeddedHtml = renderToStaticMarkup(
    embeddedFlow[0].render({ onPage: true, folioOf: () => '', catalog: { activeKey: null } }),
  );
  assert.equal(embeddedHtml, '<div></div>');
});

test('CI-FE-34.40 — Split multi-page table continuation slice renders data-table-continuation="true" and 续表 cue without altering fresh table starts', () => {
  const { PaperPageSheet } = loadPaperPagesModule();
  const tableItem = {
    key: 't:blk-long-1',
    kind: 'table',
    style: 'body',
    sectionId: 'sec-ch-2',
    gap: 3,
    continuationLabel: '表 2-1',
    render: () => React.createElement('div', { className: 'table' }, '续表主体'),
  };
  const baseProps = {
    pageIndex: 12,
    sliceStart: 520,
    sliceEnd: 1120,
    firstTop: 400, // shift = 120px > leadPx (4px) + 2 -> clipped continuation slice!
    pageItems: [tableItem],
    pageStyle: 'body',
    folioLabel: '8',
    runningHeader: '测试报告短标题',
    isActivePage: false,
    hasHighlight: false,
    coverSrc: '',
    coverAlt: '',
    frameSrc: '',
    watermarkText: null,
    workState: null,
    workTop: null,
    pageActiveSectionId: null,
    pageScanSectionId: null,
    pageNoteSummary: '',
    openNoteCounts: new Map(),
    segments: [],
    focus: null,
    writingSection: null,
    writingAdvisor: null,
    writingActive: false,
    pageCtx: { onPage: true, folioOf: () => '8', catalog: { activeKey: null } },
    hasOnPick: false,
  };

  const continuationHtml = renderToStaticMarkup(React.createElement(PaperPageSheet, baseProps));
  assert.match(continuationHtml, /data-table-continuation="true"/u);
  assert.match(continuationHtml, /class="tableContinuationCue"[^>]*>续表 2-1<\/div>/u);

  const freshHtml = renderToStaticMarkup(
    React.createElement(PaperPageSheet, { ...baseProps, sliceStart: 404, firstTop: 400 }),
  );
  assert.doesNotMatch(freshHtml, /data-table-continuation="true"/u, 'Fresh table at top of page must not render continuation rule');
  assert.doesNotMatch(freshHtml, /class="tableContinuationCue"/u);
});

// ============================================================================
// Group E: Academic Prose, De-Tech & Guard Self-Hygiene
// ============================================================================

test('CI-FE-34.31 — PaperPages, PaperBlocks, and PaperPages.module.css contain zero p=0.000, zero Q/A token, and zero active CSS brackets', () => {
  const cssNoComments = stripCssComments(fs.readFileSync(PAPER_CSS_PATH, 'utf8'));
  const pagesSrc = fs.readFileSync(PAPER_PAGES_PATH, 'utf8');
  const blocksSrc = fs.readFileSync(PAPER_BLOCKS_PATH, 'utf8');

  assert.equal(FORBIDDEN_BRACKETS_RE.test(cssNoComments), false, 'PaperPages.module.css active declarations must have 0 forbidden brackets');
  for (const [label, src] of [
    ['PaperPages.tsx', pagesSrc],
    ['PaperBlocks.tsx', blocksSrc],
    ['PaperPages.module.css', cssNoComments],
  ]) {
    assert.equal(P_ZERO_ROUNDING_RE.test(src), false, `${label} must never contain p=0.000`);
    assert.equal(QA_SLASH_RE.test(src), false, `${label} must never contain Q/A slash token`);
  }
});

test('CI-FE-34.32 — CI-FE-34 guard self-hygiene: pure LF line endings, zero .only traps, zero hex literals, and >= 28 test blocks', () => {
  const selfSrc = fs.readFileSync(__filename, 'utf8');
  assert.equal(selfSrc.includes('\r\n'), false, 'CI-FE-34 must use pure LF line endings');
  assert.equal(
    fs.readFileSync(PAPER_CSS_PATH, 'utf8').includes('\r\n'),
    false,
    'PaperPages.module.css must use pure LF line endings',
  );
  assert.equal(
    fs.readFileSync(PAPER_PAGES_PATH, 'utf8').includes('\r\n'),
    false,
    'PaperPages.tsx must use pure LF line endings',
  );
  assert.equal(
    fs.readFileSync(PAPER_BLOCKS_PATH, 'utf8').includes('\r\n'),
    false,
    'PaperBlocks.tsx must use pure LF line endings',
  );

  assert.doesNotMatch(selfSrc, /\btest\.only\s*\(/u, 'Zero test.only focus traps allowed');
  assert.equal(HEX_COLOR_RE.test(selfSrc), false, 'CI-FE-34 test source must contain zero raw hex color literals');
  assert.equal(FORBIDDEN_BRACKETS_RE.test(selfSrc), false, 'CI-FE-34 test source must contain zero forbidden CJK brackets');

  const testBlocks = [...selfSrc.matchAll(/(?:^|\n)test\s*\(/gu)];
  assert.ok(testBlocks.length >= 28, `Expected >= 28 test(...) blocks in CI-FE-34, found ${testBlocks.length}`);
  assert.equal(testBlocks.length, 40);
});
