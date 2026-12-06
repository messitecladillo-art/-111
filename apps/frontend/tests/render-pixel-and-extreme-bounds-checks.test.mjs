import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';

import {
  REPORT_FIGURE_KINDS,
  defaultProjectVisualStyle,
  parseReportFigure,
  reportFigureSVG,
} from '../lib/report-figure.ts';
import { figurePlan, figureSVG, planSVG } from '../lib/report-figures.ts';
import {
  conformalCalibrationPlot,
  forestPlot,
  ipaPlot,
  kanoQuadrantPlot,
} from '../lib/method-figures.ts';
import {
  buildDiagramResultSnapshot,
  buildTopicFrameworkSpec,
  buildWordCloudResultSnapshot,
  frameworkDiagramSVG,
  wordcloudSVG,
} from '../lib/diagram-figures.ts';
import {
  generateFrameCandidates,
  synthesizeDeterministicCoverArt,
  synthesizeDeterministicFrameArt,
} from '../lib/agent/image-gen-engine.ts';
import { FRAME_CLEAR_ZONES_MM } from '../lib/page-art.ts';
import { generateProceduralStudioSvg } from '../lib/agent/studio-tools.ts';
import { assertTrueVector } from '../lib/vector-svg.ts';
import { assertTrueVector as assertSafeSvg } from '../lib/svg-safety.ts';
import {
  buildFullReportSectionPrompt,
  buildSectionTokens,
  buildSkillPackContract,
  sectionCorpusSkillBlock,
} from '../lib/agent/full-report-pipeline.ts';
import { createEditorContent } from '../lib/editor-model.ts';
import { newQuestionnaire } from '../lib/questionnaire.ts';

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const VISUAL = defaultProjectVisualStyle();
const COVER_INK = {
  schema: 'FigurePalette/v1',
  source: 'cover',
  primary: '#1E4E5F',
  secondary: '#C28F3E',
  opposite: '#A65A3A',
};

const FORBIDDEN_CJK_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const FORBIDDEN_QA_RE = /(?<![A-Za-z])Q\s*\/\s*A(?![A-Za-z])/iu;

/** Rasterize an SVG string or PNG buffer onto an opaque white page canvas for ink and contrast metrics. */
async function rasterizeOnWhite(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  const { data, info } = await sharp(buf)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Rasterize an SVG string or PNG buffer preserving exact alpha values without flattening. */
async function rasterizePreservingAlpha(input) {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input);
  const { data, info } = await sharp(buf)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Compute visible drawing coverage (inkRatio) and dynamic luminance span (lumaSpan) on RGBA pixels. */
function measurePixelMetrics(rgba, width, height) {
  const totalPixels = width * height;
  let inkPixels = 0;
  let opaquePixels = 0;
  let minLuma = 255;
  let maxLuma = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const a = rgba[i + 3];
    if (a > 10) {
      opaquePixels++;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
      if (r < 245 || g < 245 || b < 245) inkPixels++;
    }
  }
  const inkRatio = totalPixels > 0 ? inkPixels / totalPixels : 0;
  const lumaSpan = opaquePixels > 0 ? maxLuma - minLuma : 0;
  return { totalPixels, inkPixels, opaquePixels, inkRatio, minLuma, maxLuma, lumaSpan };
}

/** Count visible non-white ink pixels inside a rectangular region [x0, x1) x [y0, y1). */
function countRegionInk(rgba, width, height, x0, y0, x1, y1) {
  const cx0 = Math.max(0, Math.floor(x0));
  const cy0 = Math.max(0, Math.floor(y0));
  const cx1 = Math.min(width, Math.ceil(x1));
  const cy1 = Math.min(height, Math.ceil(y1));
  let ink = 0;
  for (let y = cy0; y < cy1; y++) {
    let off = (y * width + cx0) * 4;
    for (let x = cx0; x < cx1; x++, off += 4) {
      const r = rgba[off];
      const g = rgba[off + 1];
      const b = rgba[off + 2];
      const a = rgba[off + 3];
      if (a > 10 && (r < 245 || g < 245 || b < 245)) ink++;
    }
  }
  return ink;
}

/** Verify exact alpha === 0 across every pixel inside FRAME_CLEAR_ZONES_MM converted to image pixels. */
function checkClearZonesAlphaZero(rgba, width, height, zonesMm = FRAME_CLEAR_ZONES_MM) {
  const pxPerMm = width / 210;
  let nonTransparent = 0;
  let firstOffender = null;
  for (const zone of zonesMm) {
    const x0 = Math.max(0, Math.floor(zone.x0 * pxPerMm));
    const y0 = Math.max(0, Math.floor(zone.y0 * pxPerMm));
    const x1 = Math.min(width, Math.ceil(zone.x1 * pxPerMm));
    const y1 = Math.min(height, Math.ceil(zone.y1 * pxPerMm));
    for (let y = y0; y < y1; y++) {
      let off = (y * width + x0) * 4 + 3;
      for (let x = x0; x < x1; x++, off += 4) {
        if (rgba[off] !== 0) {
          nonTransparent++;
          if (!firstOffender) firstOffender = { x, y, alpha: rgba[off] };
        }
      }
    }
  }
  return { nonTransparent, firstOffender };
}

/** Build a valid ReportFigure/v1 payload for each of the 8 formal REPORT_FIGURE_KINDS. */
function makeFormalFigure(kind) {
  const base = {
    schema: 'ReportFigure/v1',
    id: `fig-pixel-${kind}`,
    resultId: `res-pixel-${kind}`,
    resultHash: HASH_B,
    kind,
    title: '城市社区便民服务满意度综合评测结果对比',
    xLabel: '服务评价维度',
    yLabel: kind === 'table' ? '' : '统计指标',
    note: '有效分析样本经质量核验后直接统计输出',
    n: 360,
    labels: ['窗口效率', '规则透明', '线上指引', '售后响应'],
    series: [{ name: '综合均值', values: [4.32, 3.48, 3.91, 4.15] }],
    bins: [],
    boxes: [],
    table: {
      headers: ['评价维度', '均值', '标准差', '有效样本'],
      rows: [
        ['窗口办理效率', 4.32, 0.71, 360],
        ['收费规则透明', 3.48, 0.94, 360],
        ['线上操作指引', 3.91, 0.82, 360],
        ['异常售后响应', 4.15, 0.78, 360],
        ['综合满意度评分', 3.96, 0.76, 360],
        ['持续复用倾向', 4.08, 0.84, 360],
      ],
    },
    style: { decimals: 2, showLabels: true, showGrid: true, showBorder: false },
  };

  if (kind === 'grouped_bar' || kind === 'percent_stacked' || kind === 'heatmap') {
    return parseReportFigure({
      ...base,
      yLabel: kind === 'percent_stacked' ? '行内占比 (%)' : '受访人数',
      series: [
        { name: '高频使用组', values: [92, 54, 78, 86] },
        { name: '中频使用组', values: [64, 72, 68, 59] },
        { name: '低频尝鲜组', values: [34, 88, 49, 41] },
      ],
    });
  }
  if (kind === 'histogram') {
    return parseReportFigure({
      ...base,
      labels: [],
      series: [],
      yLabel: '频数',
      bins: [
        { start: 1, end: 2, count: 28 },
        { start: 2, end: 3, count: 64 },
        { start: 3, end: 4, count: 148 },
        { start: 4, end: 5, count: 120 },
      ],
    });
  }
  if (kind === 'boxplot') {
    return parseReportFigure({
      ...base,
      labels: [],
      series: [],
      yLabel: '评分分布',
      boxes: [
        { label: '窗口效率', low: 1.5, q1: 3.6, median: 4.3, q3: 4.7, high: 5.0 },
        { label: '规则透明', low: 1.0, q1: 2.8, median: 3.5, q3: 4.1, high: 4.9 },
        { label: '线上指引', low: 1.4, q1: 3.3, median: 3.9, q3: 4.4, high: 5.0 },
        { label: '售后响应', low: 1.6, q1: 3.5, median: 4.2, q3: 4.6, high: 5.0 },
      ],
    });
  }
  return parseReportFigure(base);
}

/** Run async work items with bounded concurrency to keep wall-clock time tight. */
async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

test('1. render-checks: all 8 REPORT_FIGURE_KINDS pass sharp RGBA inkRatio, lumaSpan, determinism, and omitTitle top-banner delta', async () => {
  assert.equal(REPORT_FIGURE_KINDS.length, 8);

  const summary = await mapWithConcurrency([...REPORT_FIGURE_KINDS], 4, async kind => {
    const fig = makeFormalFigure(kind);
    const svgDefault1 = assertTrueVector(assertSafeSvg(reportFigureSVG(fig, VISUAL, COVER_INK)));
    const svgDefault2 = reportFigureSVG(fig, VISUAL, COVER_INK);
    assert.equal(svgDefault1, svgDefault2, `${kind} default SVG must be byte-identical across consecutive calls`);

    const svgOmit1 = assertTrueVector(assertSafeSvg(reportFigureSVG(fig, VISUAL, COVER_INK, { omitTitle: true })));
    const svgOmit2 = reportFigureSVG(fig, VISUAL, COVER_INK, { omitTitle: true });
    assert.equal(svgOmit1, svgOmit2, `${kind} omitTitle SVG must be byte-identical across consecutive calls`);

    const [imgDef, imgOmit] = await Promise.all([
      rasterizeOnWhite(svgDefault1),
      rasterizeOnWhite(svgOmit1),
    ]);

    assert.equal(imgDef.width, 1000, `${kind} default width`);
    assert.equal(imgDef.height, 700, `${kind} default height`);
    assert.equal(imgOmit.width, 1000, `${kind} omitTitle width`);
    assert.equal(imgOmit.height, 700, `${kind} omitTitle height`);

    const mDef = measurePixelMetrics(imgDef.data, imgDef.width, imgDef.height);
    const mOmit = measurePixelMetrics(imgOmit.data, imgOmit.width, imgOmit.height);

    assert.ok(
      mDef.inkRatio >= 0.008 && mDef.inkRatio <= 0.75,
      `${kind} default inkRatio=${mDef.inkRatio.toFixed(4)} out of [0.008, 0.75]`,
    );
    assert.ok(
      mOmit.inkRatio >= 0.008 && mOmit.inkRatio <= 0.75,
      `${kind} omitTitle inkRatio=${mOmit.inkRatio.toFixed(4)} out of [0.008, 0.75]`,
    );
    assert.ok(mDef.lumaSpan >= 90, `${kind} default lumaSpan=${mDef.lumaSpan.toFixed(1)} < 90`);
    assert.ok(mOmit.lumaSpan >= 90, `${kind} omitTitle lumaSpan=${mOmit.lumaSpan.toFixed(1)} < 90`);

    // Top-left title banner check: omitTitle: true renders strictly fewer ink pixels in the full banner
    // and literally ZERO ink pixels in the dedicated title span [240..760] x [10..44].
    const defBannerInk = countRegionInk(imgDef.data, imgDef.width, imgDef.height, 45, 10, 760, 48);
    const omitBannerInk = countRegionInk(imgOmit.data, imgOmit.width, imgOmit.height, 45, 10, 760, 48);
    assert.ok(
      omitBannerInk < defBannerInk,
      `${kind} omitTitle banner ink (${omitBannerInk}) must be strictly less than default (${defBannerInk})`,
    );

    const defPureTitleInk = countRegionInk(imgDef.data, imgDef.width, imgDef.height, 240, 10, 760, 44);
    const omitPureTitleInk = countRegionInk(imgOmit.data, imgOmit.width, imgOmit.height, 240, 10, 760, 44);
    assert.ok(defPureTitleInk > 0, `${kind} default must render visible title ink in [240..760]`);
    assert.equal(omitPureTitleInk, 0, `${kind} omitTitle must render zero title ink in [240..760]`);

    return { kind, inkRatio: mDef.inkRatio, lumaSpan: mDef.lumaSpan, defBannerInk, omitBannerInk };
  });

  assert.equal(summary.length, 8);
});

test('2. render-checks: all 9 academic special plots rasterize via sharp with strict vector safety, inkRatio, and lumaSpan', async () => {
  const meansSnap = {
    id: 'spec-means',
    title: '不同群体服务满意度均值比较',
    sourceName: 'pixel-check',
    sourceUrl: '',
    sourceHash: HASH_A,
    resultHash: HASH_B,
    classification: 'simulated',
    method: 'groups',
    n: 260,
    total: 260,
    headers: ['群体', 'n', '均值', '样本标准差'],
    rows: [
      ['高频使用组', 110, 4.35, 0.72],
      ['中频使用组', 90, 3.82, 0.81],
      ['低频尝鲜组', 60, 3.24, 0.93],
    ],
    metrics: [{ label: 'p 值（Welch ANOVA）', value: 0.0003 }],
    warnings: [],
  };
  assert.equal(figurePlan(meansSnap, 2, COVER_INK).kind, 'means');

  const vwSnap = {
    id: 'spec-vw',
    title: '服务定价敏感度四曲线交点测试',
    sourceName: 'pixel-check',
    sourceUrl: '',
    sourceHash: HASH_A,
    resultHash: HASH_B,
    classification: 'simulated',
    method: 'van_westendorp_psm',
    n: 310,
    total: 310,
    headers: ['价格（元）', '太便宜（%）', '便宜（%）', '偏贵（%）', '太贵（%）'],
    rows: [
      [10, 92, 96, 4, 1],
      [15, 68, 82, 18, 6],
      [20, 32, 54, 46, 24],
      [25, 10, 22, 78, 56],
      [30, 2, 6, 94, 88],
    ],
    metrics: [],
    warnings: [],
  };
  assert.equal(figurePlan(vwSnap, 1, COVER_INK).kind, 'vanWestendorp');

  const kmSnap = {
    id: 'spec-km',
    title: '用户十二个月持续留存曲线',
    sourceName: 'pixel-check',
    sourceUrl: '',
    sourceHash: HASH_A,
    resultHash: HASH_B,
    classification: 'simulated',
    method: 'survival',
    n: 240,
    total: 240,
    headers: ['随访月份', '优化服务组生存概率', '常规对照组生存概率'],
    rows: [
      [0, 1.0, 1.0],
      [3, 0.93, 0.84],
      [6, 0.83, 0.66],
      [9, 0.74, 0.49],
      [12, 0.65, 0.37],
    ],
    metrics: [{ label: 'Log-Rank p', value: 0.006 }],
    warnings: [],
  };
  assert.equal(figurePlan(kmSnap, 1, COVER_INK).kind, 'survival');

  const roadmapSpec = buildTopicFrameworkSpec({
    topic: '城市社区老年助餐服务供需错配与持续运营实证研究',
    researchSubject: '城市社区老年助餐服务供需错配与持续运营',
    dimensions: ['餐食适口度', '配送准点率', '补贴透明度', '无障碍设施'],
    registeredMethods: ['单因素方差分析', '多元线性回归', '二元 Logistic 回归', '修正 IPA 诊断'],
    policyTags: ['分级助餐补贴', '社区中央厨房', '错峰送餐入户'],
  });
  const roadmapSnap = await buildDiagramResultSnapshot({
    id: 'spec-roadmap',
    title: '城市社区老年助餐服务供需错配研究技术路线图',
    spec: roadmapSpec,
    classification: 'simulated',
  });

  const words135 = Array.from({ length: 135 }, (_, i) => ({
    word: i % 3 === 0 ? `高频词${i}` : i % 3 === 1 ? `体验${i}` : `服务优化${i}`,
    weight: 280 - i * 1.6,
  }));
  const wcSnap = await buildWordCloudResultSnapshot({
    id: 'spec-wc-135',
    title: '社区便民服务开放建言高频词云',
    topic: '社区便民服务',
    words: words135,
    classification: 'simulated',
  });
  assert.ok(wcSnap.rows.length >= 120, `expected >= 120 wordcloud terms, got ${wcSnap.rows.length}`);

  const specialRenderers = [
    ['means_95ci', () => figureSVG(meansSnap, 2, COVER_INK)],
    [
      'forestPlot',
      () =>
        planSVG(
          forestPlot(
            [
              { name: '规则透明感知', estimate: 1.86, low: 1.38, high: 2.51 },
              { name: '窗口办理效率', estimate: 1.49, low: 1.12, high: 1.98 },
              { name: '线下指引便利', estimate: 1.24, low: 0.94, high: 1.63 },
              { name: '等待时长摩擦', estimate: 0.63, low: 0.46, high: 0.86 },
            ],
            { axis: '优势比 OR（95% 置信区间）', reference: 1 },
            COVER_INK.primary,
            360,
          ),
        ),
    ],
    [
      'ipaPlot',
      () =>
        planSVG(
          ipaPlot(
            [
              { name: '规则透明', importance: 4.62, performance: 3.12 },
              { name: '窗口效率', importance: 4.48, performance: 4.35 },
              { name: '售后响应', importance: 4.21, performance: 3.28 },
              { name: '线上指引', importance: 3.55, performance: 4.18 },
              { name: '环境设施', importance: 3.22, performance: 3.41 },
            ],
            { importance: 4.02, performance: 3.67 },
            COVER_INK,
            '隐性重要性（标准化系数）',
            360,
          ),
        ),
    ],
    [
      'kanoQuadrantPlot',
      () =>
        planSVG(
          kanoQuadrantPlot(
            [
              { name: '明码标价公示', better: 0.42, worseAbs: 0.81, dominant: 'M' },
              { name: '异常工单响应', better: 0.74, worseAbs: 0.72, dominant: 'O' },
              { name: '预约进度推送', better: 0.79, worseAbs: 0.28, dominant: 'A' },
              { name: '语音大字辅助', better: 0.68, worseAbs: 0.34, dominant: 'A' },
              { name: '积分商城兑换', better: 0.24, worseAbs: 0.19, dominant: 'I' },
            ],
            COVER_INK,
            360,
          ),
        ),
    ],
    ['vanWestendorpPlot', () => figureSVG(vwSnap, 1, COVER_INK)],
    ['survivalCurvePlot', () => figureSVG(kmSnap, 1, COVER_INK)],
    [
      'conformalCalibrationPlot',
      () =>
        planSVG(
          conformalCalibrationPlot(
            [
              { label: 'Conformal 半宽 q̂', value: 14.6 },
              { label: '校准集 RMSE', value: 7.9 },
              { label: '实测校准覆盖率', value: 0.948 },
              { label: '带宽 / σ_y 倍率', value: 2.08 },
            ],
            COVER_INK,
            300,
          ),
        ),
    ],
    ['threeColumnRoadmapSVG', async () => frameworkDiagramSVG(roadmapSnap, COVER_INK)],
    ['wordcloudSVG_135', async () => wordcloudSVG(wcSnap, COVER_INK)],
  ];

  // Produce all 9 SVGs, verify vector safety and rasterize via sharp
  const svgs = [];
  for (const [name, renderFn] of specialRenderers) {
    const svg = await renderFn();
    assertTrueVector(svg);
    assertSafeSvg(svg);
    svgs.push([name, svg]);
  }

  // Determinism spot-check on procedural vector renderers
  assert.equal(frameworkDiagramSVG(roadmapSnap, COVER_INK), svgs.find(([n]) => n === 'threeColumnRoadmapSVG')[1]);
  assert.equal(wordcloudSVG(wcSnap, COVER_INK), svgs.find(([n]) => n === 'wordcloudSVG_135')[1]);

  await mapWithConcurrency(svgs, 4, async ([name, svg]) => {
    const { data, width, height } = await rasterizeOnWhite(svg);
    assert.ok(width >= 400, `${name} width=${width} < 400`);
    assert.ok(height >= 200, `${name} height=${height} < 200`);
    const metrics = measurePixelMetrics(data, width, height);
    assert.ok(
      metrics.inkRatio >= 0.008 && metrics.inkRatio <= 0.78,
      `${name} inkRatio=${metrics.inkRatio.toFixed(4)} out of [0.008, 0.78]`,
    );
    assert.ok(
      metrics.lumaSpan >= 90,
      `${name} lumaSpan=${metrics.lumaSpan.toFixed(1)} < 90`,
    );
  });
});

test('3. render-checks: A4 covers, transparent frames, motif frames, and studio SVGs verify exact 1240x1754, determinism, and exact alpha === 0 clear zones', async () => {
  // 3A. synthesizeDeterministicCoverArt: exact 1240x1754 + byte-identical determinism + visible contrast
  const [cover1, cover2] = await Promise.all([
    synthesizeDeterministicCoverArt({ title: '城市社区老年助餐服务实证调查', accent: 'teal' }),
    synthesizeDeterministicCoverArt({ title: '城市社区老年助餐服务实证调查', accent: 'teal' }),
  ]);
  const coverBytes1 = Buffer.from(cover1.coverImage.data, 'base64');
  const coverBytes2 = Buffer.from(cover2.coverImage.data, 'base64');
  assert.equal(Buffer.compare(coverBytes1, coverBytes2), 0, 'deterministic cover PNG must be byte-identical');
  const coverImg = await rasterizeOnWhite(coverBytes1);
  assert.equal(coverImg.width, 1240);
  assert.equal(coverImg.height, 1754);
  const coverMetrics = measurePixelMetrics(coverImg.data, coverImg.width, coverImg.height);
  assert.ok(coverMetrics.inkRatio >= 0.02, `cover inkRatio=${coverMetrics.inkRatio.toFixed(4)} too low`);
  assert.ok(coverMetrics.lumaSpan >= 90, `cover lumaSpan=${coverMetrics.lumaSpan.toFixed(1)} < 90`);

  // 3B. synthesizeDeterministicFrameArt: exact 1240x1754 + byte-identical + exact alpha === 0 inside FRAME_CLEAR_ZONES_MM
  const [frame1, frame2] = await Promise.all([
    synthesizeDeterministicFrameArt({ accent: 'teal' }),
    synthesizeDeterministicFrameArt({ accent: 'teal' }),
  ]);
  const frameBytes1 = Buffer.from(frame1.data, 'base64');
  const frameBytes2 = Buffer.from(frame2.data, 'base64');
  assert.equal(Buffer.compare(frameBytes1, frameBytes2), 0, 'deterministic frame PNG must be byte-identical');
  const frameImg = await rasterizePreservingAlpha(frameBytes1);
  assert.equal(frameImg.width, 1240);
  assert.equal(frameImg.height, 1754);
  const frameMetrics = measurePixelMetrics(frameImg.data, frameImg.width, frameImg.height);
  assert.ok(frameMetrics.opaquePixels > 2000, `frame must draw visible perimeter ornaments, got ${frameMetrics.opaquePixels} px`);
  const frameClear = checkClearZonesAlphaZero(frameImg.data, frameImg.width, frameImg.height);
  assert.equal(
    frameClear.nonTransparent,
    0,
    `synthesizeDeterministicFrameArt leaked ${frameClear.nonTransparent} non-transparent px in clear zone (first: ${JSON.stringify(frameClear.firstOffender)})`,
  );

  // 3C. synthesizeDeterministicMotifFrameArt (all 3 motifs via deterministic generateFrameCandidates): exact 1240x1754 + determinism + exact alpha === 0
  const [candRun1, candRun2] = await Promise.all([
    generateFrameCandidates({ accent: 'blue', allowDeterministicFallback: true }),
    generateFrameCandidates({ accent: 'blue', allowDeterministicFallback: true }),
  ]);
  assert.equal(candRun1.candidates.length, 3);
  await mapWithConcurrency(candRun1.candidates, 3, async (cand, idx) => {
    const b1 = Buffer.from(cand.frameImage.data, 'base64');
    const b2 = Buffer.from(candRun2.candidates[idx].frameImage.data, 'base64');
    assert.equal(Buffer.compare(b1, b2), 0, `motif frame ${cand.motifId} must be byte-identical`);
    const img = await rasterizePreservingAlpha(b1);
    assert.equal(img.width, 1240, `${cand.motifId} width`);
    assert.equal(img.height, 1754, `${cand.motifId} height`);
    const m = measurePixelMetrics(img.data, img.width, img.height);
    assert.ok(m.opaquePixels > 2000, `${cand.motifId} must draw perimeter ornaments`);
    const clear = checkClearZonesAlphaZero(img.data, img.width, img.height);
    assert.equal(
      clear.nonTransparent,
      0,
      `motif frame ${cand.motifId} leaked ${clear.nonTransparent} non-transparent px (first: ${JSON.stringify(clear.firstOffender)})`,
    );
  });

  // 3D. generateProceduralStudioSvg({ preset: 'frame' }) & ({ preset: 'cover' }): exact 1240x1754 + determinism + exact alpha === 0 clear zone on frame
  const studioFrameSvg1 = assertTrueVector(
    assertSafeSvg(
      generateProceduralStudioSvg({
        preset: 'frame',
        prompt: '社区公共服务研究报告页框',
        accentHex: '#0F766E',
      }),
    ),
  );
  const studioFrameSvg2 = generateProceduralStudioSvg({
    preset: 'frame',
    prompt: '社区公共服务研究报告页框',
    accentHex: '#0F766E',
  });
  assert.equal(studioFrameSvg1, studioFrameSvg2, 'studio frame SVG must be byte-identical');
  const studioFrameImg = await rasterizePreservingAlpha(studioFrameSvg1);
  assert.equal(studioFrameImg.width, 1240);
  assert.equal(studioFrameImg.height, 1754);
  const studioFrameMetrics = measurePixelMetrics(studioFrameImg.data, studioFrameImg.width, studioFrameImg.height);
  assert.ok(studioFrameMetrics.opaquePixels > 2000, 'studio frame SVG must draw perimeter hairlines');
  const studioFrameClear = checkClearZonesAlphaZero(studioFrameImg.data, studioFrameImg.width, studioFrameImg.height);
  assert.equal(
    studioFrameClear.nonTransparent,
    0,
    `studio frame SVG leaked ${studioFrameClear.nonTransparent} non-transparent px in clear zone (first: ${JSON.stringify(studioFrameClear.firstOffender)})`,
  );

  const studioCoverSvg1 = assertTrueVector(
    assertSafeSvg(
      generateProceduralStudioSvg({
        preset: 'cover',
        prompt: '城市社区老年助餐服务实证调查研究',
        accentHex: '#0F766E',
        seedLabel: '第十七届全国市场调查研究报告',
      }),
    ),
  );
  const studioCoverSvg2 = generateProceduralStudioSvg({
    preset: 'cover',
    prompt: '城市社区老年助餐服务实证调查研究',
    accentHex: '#0F766E',
    seedLabel: '第十七届全国市场调查研究报告',
  });
  assert.equal(studioCoverSvg1, studioCoverSvg2, 'studio cover SVG must be byte-identical');
  const studioCoverImg = await rasterizeOnWhite(studioCoverSvg1);
  assert.equal(studioCoverImg.width, 1240);
  assert.equal(studioCoverImg.height, 1754);
  const studioCoverMetrics = measurePixelMetrics(studioCoverImg.data, studioCoverImg.width, studioCoverImg.height);
  assert.ok(studioCoverMetrics.inkRatio >= 0.02, `studio cover inkRatio=${studioCoverMetrics.inkRatio.toFixed(4)} too low`);
  assert.ok(studioCoverMetrics.lumaSpan >= 90, `studio cover lumaSpan=${studioCoverMetrics.lumaSpan.toFixed(1)} < 90`);
});

test('4. render-checks: 66-case Cartesian extreme bounds stress matrix (1/3/12/24 categories x short/44-char CJK labels x decimal/negative/huge values x bar/horizontal_bar/grouped_bar/line x omitTitle)', async () => {
  const makeLabels = (count, labelMode) =>
    Array.from({ length: count }, (_, i) => {
      if (labelMode === 'short') return `项${i + 1}`;
      const prefix = `场景${String(i + 1).padStart(2, '0')}`;
      const body = '城市社区居家养老助餐服务供给协同与居民持续满意度综合评测指标体系细化观测维度专项说明';
      const combined = Array.from(`${prefix}${body}`).slice(0, 44).join('');
      assert.equal(Array.from(combined).length, 44);
      return combined;
    });

  const makeValues = (count, regime, offset = 0) =>
    Array.from({ length: count }, (_, i) => {
      if (regime === 'tiny_decimal') return Number((0.0004 + (i + offset) * 0.00015).toFixed(5));
      if (regime === 'negative') return Number((-12.3 + (i % 5) * 4.1 - offset * 1.7).toFixed(2));
      return 985000 + (i + offset) * 18500;
    });

  // Matrix A: 3 counts (1, 3, 12) x 2 label modes (short, cjk44) x 3 value regimes x 3 formal kinds = 54 combinations
  const formalCases = [];
  let seq = 0;
  for (const count of [1, 3, 12]) {
    for (const labelMode of ['short', 'cjk44']) {
      for (const regime of ['tiny_decimal', 'negative', 'huge']) {
        for (const kind of ['bar', 'horizontal_bar', 'grouped_bar']) {
          const omitTitle = seq % 2 === 1;
          seq++;
          formalCases.push({ count, labelMode, regime, kind, omitTitle });
        }
      }
    }
  }
  assert.equal(formalCases.length, 54);

  await mapWithConcurrency(formalCases, 6, async c => {
    const labels = makeLabels(c.count, c.labelMode);
    const series =
      c.kind === 'grouped_bar'
        ? [
            { name: '城镇样本', values: makeValues(c.count, c.regime, 0) },
            { name: '农村样本', values: makeValues(c.count, c.regime, 2) },
          ]
        : [{ name: '核心指标', values: makeValues(c.count, c.regime, 0) }];

    const fig = parseReportFigure({
      schema: 'ReportFigure/v1',
      id: `stress-${c.kind}-${c.count}-${c.labelMode}-${c.regime}`,
      resultId: 'stress-res',
      resultHash: HASH_B,
      kind: c.kind,
      title: `边界压测：${c.kind}（${c.count}类/${c.regime}）`,
      xLabel: '观测类别',
      yLabel: '观测数值',
      note: '',
      n: 480,
      labels,
      series,
      bins: [],
      boxes: [],
      table: { headers: ['类别', '数值'], rows: [['甲', 1]] },
      style: {
        decimals: c.regime === 'tiny_decimal' ? 4 : c.regime === 'huge' ? 0 : 2,
        showLabels: true,
        showGrid: true,
        showBorder: false,
      },
    });

    const svg = assertTrueVector(
      assertSafeSvg(reportFigureSVG(fig, VISUAL, COVER_INK, { omitTitle: c.omitTitle })),
    );
    assert.ok(!/NaN|Infinity/u.test(svg), `finite geometry required for ${JSON.stringify(c)}`);
    if (c.labelMode === 'cjk44') {
      assert.ok(svg.includes('…'), `44-char CJK label must truncate with ellipsis in ${JSON.stringify(c)}`);
    }
    const raster = await rasterizeOnWhite(svg);
    assert.equal(raster.width, 1000);
    assert.equal(raster.height, 700);
    const metrics = measurePixelMetrics(raster.data, raster.width, raster.height);
    assert.ok(metrics.inkRatio > 0.005, `case ${JSON.stringify(c)} rendered empty inkRatio=${metrics.inkRatio}`);
    assert.ok(metrics.lumaSpan >= 80, `case ${JSON.stringify(c)} rendered low contrast lumaSpan=${metrics.lumaSpan}`);
  });

  // Verify formal reportFigureSVG cleanly enforces its 20-category capacity guard on 24 categories
  const overCapacityFig = parseReportFigure({
    schema: 'ReportFigure/v1',
    id: 'stress-over-24',
    resultId: 'stress-res',
    resultHash: HASH_B,
    kind: 'bar',
    title: '超密容量门禁核验',
    xLabel: '类别',
    yLabel: '数值',
    note: '',
    n: 480,
    labels: makeLabels(24, 'short'),
    series: [{ name: '指标', values: makeValues(24, 'huge', 0) }],
    bins: [],
    boxes: [],
    table: { headers: ['类别', '数值'], rows: [['甲', 1]] },
    style: { decimals: 0, showLabels: true, showGrid: true, showBorder: false },
  });
  assert.throws(() => reportFigureSVG(overCapacityFig, VISUAL, COVER_INK), /不超过20类/u);

  // Matrix B1: 6 combinations of 24-category figures via figureSVG (supports up to 30 categories)
  const cat24Cases = [];
  for (const labelMode of ['short', 'cjk44']) {
    for (const regime of ['tiny_decimal', 'negative', 'huge']) {
      cat24Cases.push({ count: 24, labelMode, regime, kind: 'figureSVG_24' });
    }
  }
  const cat24Svgs = [];
  for (const c of cat24Cases) {
    const labels = makeLabels(24, c.labelMode);
    const vals = makeValues(24, c.regime, 0);
    const snap = {
      id: `stress-24-${c.labelMode}-${c.regime}`,
      title: `二十四类边界测试（${c.regime}）`,
      sourceName: 'stress',
      sourceUrl: '',
      sourceHash: HASH_A,
      resultHash: HASH_B,
      classification: 'simulated',
      method: 'custom',
      n: 480,
      total: 480,
      headers: ['观测类别', '统计量'],
      rows: labels.map((lbl, i) => [lbl, vals[i]]),
      metrics: [],
      warnings: [],
    };
    const svg = assertTrueVector(assertSafeSvg(await figureSVG(snap, 1, COVER_INK)));
    assert.ok(!/NaN|Infinity/u.test(svg));
    cat24Svgs.push({ c, svg });
  }
  await mapWithConcurrency(cat24Svgs, 6, async ({ c, svg }) => {
    const raster = await rasterizeOnWhite(svg);
    assert.ok(raster.width >= 400 && raster.height >= 200);
    const metrics = measurePixelMetrics(raster.data, raster.width, raster.height);
    assert.ok(metrics.inkRatio > 0.005, `24-cat ${JSON.stringify(c)} inkRatio=${metrics.inkRatio}`);
    assert.ok(metrics.lumaSpan >= 80, `24-cat ${JSON.stringify(c)} lumaSpan=${metrics.lumaSpan}`);
  });

  // Matrix B2: 6 line-chart combinations spanning 1, 3, 12, 24 categories x short/cjk44 x tiny_decimal/negative/huge
  const lineCases = [
    { count: 1, labelMode: 'short', regime: 'tiny_decimal', omitTitle: false },
    { count: 3, labelMode: 'cjk44', regime: 'negative', omitTitle: true },
    { count: 12, labelMode: 'cjk44', regime: 'huge', omitTitle: false },
    { count: 24, labelMode: 'short', regime: 'tiny_decimal', omitTitle: true },
    { count: 24, labelMode: 'cjk44', regime: 'negative', omitTitle: false },
    { count: 12, labelMode: 'short', regime: 'huge', omitTitle: true },
  ];
  const lineSvgs = [];
  for (const c of lineCases) {
    const rawLabels = makeLabels(c.count, c.labelMode);
    const displayLabels = rawLabels.map(l => (Array.from(l).length > 12 ? `${Array.from(l).slice(0, 11).join('')}…` : l));
    const vals = makeValues(c.count, c.regime, 0);
    const plan = {
      kind: 'bars',
      height: 460,
      option: {
        animation: false,
        backgroundColor: '#FFFFFF',
        ...(c.omitTitle
          ? {}
          : { title: { text: `折线边界压测（${c.count}点/${c.regime}）`, left: 28, top: 14, textStyle: { fontSize: 18, color: '#1F2329' } } }),
        grid: { left: 96, right: 36, top: c.omitTitle ? 36 : 64, bottom: 112 },
        xAxis: {
          type: 'category',
          data: displayLabels,
          axisLabel: { color: '#1F2329', fontSize: 12, rotate: c.count >= 12 ? 32 : 0, interval: 0 },
        },
        yAxis: { type: 'value', axisLabel: { color: '#1F2329', fontSize: 12 } },
        series: [
          {
            type: 'custom',
            name: '趋势序列',
            clip: false,
            silent: true,
            data: vals.map((v, idx) => [idx, v]),
            renderItem: (_params, api) => {
              if (Number(api.value(0)) !== 0) return { type: 'group', children: [] };
              const points = vals.map((v, idx) => api.coord([idx, v]));
              const children = [
                ...(points.length >= 2
                  ? [{ type: 'polyline', shape: { points }, style: { stroke: COVER_INK.primary, lineWidth: 2.5, fill: 'none' } }]
                  : []),
                ...points.map(pt => ({
                  type: 'circle',
                  shape: { cx: pt[0], cy: pt[1], r: 5 },
                  style: { fill: COVER_INK.primary, stroke: '#FFFFFF', lineWidth: 1.5 },
                })),
              ];
              return { type: 'group', children };
            },
          },
        ],
      },
    };
    const svg = assertTrueVector(assertSafeSvg(await planSVG(plan)));
    assert.ok(!/NaN|Infinity/u.test(svg));
    if (c.labelMode === 'cjk44') {
      assert.ok(svg.includes('…'), `line chart 44-char label must include ellipsis`);
    }
    lineSvgs.push({ c, svg });
  }
  await mapWithConcurrency(lineSvgs, 6, async ({ c, svg }) => {
    const raster = await rasterizeOnWhite(svg);
    assert.ok(raster.width >= 400 && raster.height >= 200);
    const metrics = measurePixelMetrics(raster.data, raster.width, raster.height);
    assert.ok(metrics.inkRatio > 0.005, `line ${JSON.stringify(c)} inkRatio=${metrics.inkRatio}`);
    assert.ok(metrics.lumaSpan >= 80, `line ${JSON.stringify(c)} lumaSpan=${metrics.lumaSpan}`);
  });

  const totalCombinations = formalCases.length + cat24Cases.length + lineCases.length;
  assert.ok(totalCombinations >= 40, `expected >= 40 Cartesian cases, ran ${totalCombinations}`);
});

test('5. prose-gate: Plainspoken Empirical Chinese Prose Gate is injected into storyline-brief and full-report-pipeline prompts cleanly', () => {
  const requiredPhrases = [
    '白描实证文风准则',
    '用主谓宾短句直陈样本、检验量与业务含义',
    '先给核心发现与数字再做方法阐释',
    '在……宏大背景下',
    '保留学术克制与自然留白',
  ];

  for (const nodeId of ['abstract', 'intro.background', 'drivers.model', 'plan.measures']) {
    const skillBlock = sectionCorpusSkillBlock(nodeId, ['crosstab', 'regression'], 'empirical');
    for (const phrase of requiredPhrases) {
      assert.ok(skillBlock.includes(phrase), `sectionCorpusSkillBlock(${nodeId}) missing ${phrase}`);
    }
    assert.doesNotMatch(skillBlock, FORBIDDEN_CJK_BRACKETS_RE, `sectionCorpusSkillBlock(${nodeId}) must not emit forbidden CJK brackets`);
    assert.doesNotMatch(skillBlock, FORBIDDEN_QA_RE, `sectionCorpusSkillBlock(${nodeId}) must not emit Q-slash-A`);
  }

  const content = createEditorContent();
  const design = newQuestionnaire();
  const topic = {
    slug: 'community-service',
    title: '城市社区便民服务满意度与持续使用意愿调查',
    shortTitle: '社区便民服务满意度',
    domainLabel: '民生服务',
    groupConstruct: '居住片区',
    statusConstruct: '使用频次',
    groupA: '城区居民',
    groupB: '郊区居民',
    scaleConstruct: '服务体验',
    dimensions: [
      { short: '窗口效率', items: ['窗口办理高效'] },
      { short: '规则透明', items: ['收费标准公开'] },
      { short: '线上指引', items: ['操作指引清晰'] },
      { short: '售后响应', items: ['异常处理及时'] },
      { short: '设施便利', items: ['站点位置便利'] },
    ],
  };
  const held = { results: [], findings: [], pending: false, placed: [] };
  const contract = buildSkillPackContract({ blueprint: topic, design, dataset: null, report: content }, topic, 'plan');
  const tokens = buildSectionTokens(held, content, 'drivers.model', design);
  const prompt = buildFullReportSectionPrompt({
    nodeId: 'drivers.model',
    content,
    design,
    held,
    contract,
    tokens,
  });
  for (const phrase of requiredPhrases) {
    assert.ok(prompt.includes(phrase), `buildFullReportSectionPrompt missing ${phrase}`);
  }
});
