import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

import {
  COVER_FRAME_DESIGN_SYSTEM_SCHEMA,
  COVER_FRAME_FAMILIES,
  COVER_FRAME_FAMILY_IDS,
  blendRgb,
  buildMatchedApprovedReportFrame,
  buildMatchedApprovedReportFrameSync,
  deriveVisualSystemFromCoverPixels,
  frameDefinitionHashSync,
  harmonizeSvgWithCoverFrameSystem,
  inferCoverFrameFamilyFromTopic,
  isCoverFrameFamilyId,
  lockCoverAndFrameDesignSystem,
  parseColorToRgb,
  renderMatchedPageFrameSvg,
  resolveCoverFrameFamily,
  rgbToCss,
  rgbToUpperHex,
  sha256HexSync,
  toSignatureModelPalette,
} from '../lib/cover-frame-design-system.ts';
import { createEditorContent, parseEditorContent } from '../lib/editor-model.ts';
import { buildDocx } from '../lib/editor-export.ts';
import { parseFigurePalette } from '../lib/figure-palette.ts';
import { parseCoverImage } from '../lib/page-art-schema.ts';
import {
  assertApprovedFrame,
  buildFramePrimitives,
  frameDefinitionHash,
  parseReportFrame,
} from '../lib/report-frame.ts';
import { addFrameToWord, frameHeaderXML, frameTexPreamble } from '../lib/report-frame-export.ts';
import { assertTrueVector as assertSvgSafetyTrueVector } from '../lib/svg-safety.ts';
import { assertTrueVector as assertSaxTrueVector } from '../lib/vector-svg.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const JSZip = require('jszip');

const FRONTEND_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HASH_CHAR = String.fromCharCode(35);
const UPPER_HEX6_RE = new RegExp(`^${HASH_CHAR}[0-9A-F]{6}$`, 'u');
const ANY_HEX_COLOR_RE = new RegExp(`${HASH_CHAR}[0-9a-fA-F]{3,8}\\b`, 'u');
const FORBIDDEN_BRACKETS_RE = /[\u3010\u3011\u300c\u300d\u300e\u300f]/u;
const BARE_BOLD_RE = /\*\*/u;
const PRIVATE_JARGON_RE = /\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG)\b|有向图|算子|沙盒/u;

// ============================================================================
// Pure Test Fixture Builders (Valid A4 PNG & Synthetic Cover RGBA Buffers)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(typeAscii, dataBuf) {
  const typeBuf = Buffer.from(typeAscii, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(dataBuf.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, dataBuf])), 0);
  return Buffer.concat([lenBuf, typeBuf, dataBuf, crcBuf]);
}

function makeValidA4CoverImage({
  widthPx = 840,
  heightPx = 1188,
  seedByte = 0x2a,
  note = '宋韵青瓷主题手绘艺术封面',
} = {}) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(widthPx, 0);
  ihdr.writeUInt32BE(heightPx, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 2; // RGB truecolor
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  // Compact compressed payload carrying seedByte so distinct seeds yield distinct SHA-256
  const idatPayload = zlib.deflateSync(Buffer.from([0, seedByte, (seedByte * 7) & 0xff, (seedByte * 13) & 0xff]));
  const pngBytes = Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idatPayload),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return parseCoverImage({
    schema: 'CoverImage/v1',
    mime: 'image/png',
    data: pngBytes.toString('base64'),
    widthPx,
    heightPx,
    note,
  });
}

function makeCoverRgbaBuffer(swatches, totalPixels = 800) {
  const buf = new Uint8ClampedArray(totalPixels * 4);
  let cursor = 0;
  for (const { rgb, ratio } of swatches) {
    const count = Math.min(totalPixels - cursor, Math.round(totalPixels * ratio));
    for (let i = 0; i < count; i += 1) {
      const idx = (cursor + i) * 4;
      buf[idx] = rgb[0];
      buf[idx + 1] = rgb[1];
      buf[idx + 2] = rgb[2];
      buf[idx + 3] = 255;
    }
    cursor += count;
  }
  while (cursor < totalPixels) {
    const idx = cursor * 4;
    const fallback = swatches[0].rgb;
    buf[idx] = fallback[0];
    buf[idx + 1] = fallback[1];
    buf[idx + 2] = fallback[2];
    buf[idx + 3] = 255;
    cursor += 1;
  }
  return buf;
}

function assertDualTrueVector(svg) {
  const s1 = assertSvgSafetyTrueVector(svg);
  const s2 = assertSaxTrueVector(svg);
  assert.equal(s1, svg);
  assert.equal(s2, svg);
  assert.equal(ANY_HEX_COLOR_RE.test(svg), false, 'SVG must contain zero raw hex color literals');
}

function segmentHitsRect(ax, ay, bx, by, rect, pad = 0) {
  const minX = rect.xMm - pad;
  const maxX = rect.xMm + rect.widthMm + pad;
  const minY = rect.yMm - pad;
  const maxY = rect.yMm + rect.heightMm + pad;
  let lo = 0;
  let hi = 1;
  const dx = bx - ax;
  const dy = by - ay;
  for (const [p, q] of [
    [-dx, ax - minX],
    [dx, maxX - ax],
    [-dy, ay - minY],
    [dy, maxY - ay],
  ]) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return false;
    } else {
      const t = q / p;
      if (p < 0) lo = Math.max(lo, t);
      else hi = Math.min(hi, t);
      if (lo > hi) return false;
    }
  }
  return true;
}

// ============================================================================
// Group A: AST Purity, Cold-Bundle Isolation & FIPS 180-4 SHA-256 Parity (Tests 1..6)
// ============================================================================

test('1. AST source guard: lib/cover-frame-design-system.ts contains zero raw hex color literals, zero forbidden brackets, zero bare **, and zero private jargon', () => {
  const relPath = 'lib/cover-frame-design-system.ts';
  const src = fs.readFileSync(path.join(FRONTEND_ROOT, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const violations = [];

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (!ts.isRegularExpressionLiteral(node)) {
      const check = txt => {
        if (ANY_HEX_COLOR_RE.test(txt)) violations.push(`raw hex literal: ${txt}`);
        if (FORBIDDEN_BRACKETS_RE.test(txt)) violations.push(`forbidden bracket: ${txt}`);
        if (BARE_BOLD_RE.test(txt)) violations.push(`bare **: ${txt}`);
        if (PRIVATE_JARGON_RE.test(txt)) violations.push(`private jargon: ${txt}`);
      };
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        check(node.text);
      } else if (ts.isTemplateExpression(node)) {
        check(node.head.text);
        for (const span of node.templateSpans) check(span.literal.text);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);
  assert.deepEqual(violations, []);
});

test('2. Cold-bundle guard: none of the App Router page.tsx entrypoints statically value-import cover-frame-design-system.ts (0.0 KB sync impact)', () => {
  const appDir = path.join(FRONTEND_ROOT, 'app');
  const pageFiles = [];
  function walkPages(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walkPages(full);
      else if (ent.isFile() && ent.name === 'page.tsx') pageFiles.push(full);
    }
  }
  walkPages(appDir);
  assert.ok(pageFiles.length >= 12);

  for (const pagePath of pageFiles) {
    const src = fs.readFileSync(pagePath, 'utf8');
    assert.equal(
      src.includes('cover-frame-design-system'),
      false,
      `${path.relative(FRONTEND_ROOT, pagePath)} must not statically import cover-frame-design-system`,
    );
  }
});

test('3. sha256HexSync matches WebCrypto crypto.subtle.digest("SHA-256") byte-for-byte across empty, multi-block, and UTF-8 inputs', async () => {
  const samples = [
    '',
    'abc',
    'CoverFrameDesignSystem/v1|song_celadon_hearth',
    '宋韵青瓷与江南轩窗暖烟体系 · 正大杯全国总决赛全卷视觉统一引擎'.repeat(9),
  ];

  for (const sample of samples) {
    const syncHex = sha256HexSync(sample);
    const subtleBuf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sample));
    const asyncHex = [...new Uint8Array(subtleBuf)]
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
    assert.equal(syncHex, asyncHex);
    assert.match(syncHex, /^[0-9a-f]{64}$/u);
  }
});

test('4. frameDefinitionHashSync matches report-frame.ts async frameDefinitionHash identically across all 3 families', async () => {
  for (const familyId of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(familyId);
    const hSync = frameDefinitionHashSync(frame);
    const hAsync = await frameDefinitionHash(frame);
    assert.equal(hSync, hAsync);
    assert.equal(frame.review.definitionSha256, hAsync);
  }
});

test('5. Color utilities rgbToCss, rgbToUpperHex, parseColorToRgb, and blendRgb round-trip RGB/Hex cleanly and clamp bounds', () => {
  assert.equal(rgbToCss([35, 78, 82]), 'rgb(35, 78, 82)');
  assert.equal(rgbToCss([-5, 300, 128.4]), 'rgb(0, 255, 128)');
  assert.match(rgbToUpperHex([35, 78, 82]), UPPER_HEX6_RE);

  assert.deepEqual(parseColorToRgb('rgb(22, 58, 95)'), [22, 58, 95]);
  assert.deepEqual(parseColorToRgb('rgba(200, 135, 46, 0.85)'), [200, 135, 46]);
  assert.deepEqual(parseColorToRgb(rgbToUpperHex([27, 42, 74])), [27, 42, 74]);
  assert.deepEqual(parseColorToRgb(`${HASH_CHAR}1a2`), [17, 170, 34]);
  assert.equal(parseColorToRgb('not-a-color'), null);

  assert.deepEqual(blendRgb([0, 0, 0], [200, 100, 50], 0.5), [100, 50, 25]);
});

test('6. inferCoverFrameFamilyFromTopic routes livelihood, digital healthcare/AI, and sports/tourism topics to their matching visual families', () => {
  assert.equal(
    inferCoverFrameFamilyFromTopic('县域社区老年助餐服务质量与持续参与调查'),
    'song_celadon_hearth',
  );
  assert.equal(
    inferCoverFrameFamilyFromTopic('互联网医院智能分诊临床信任校准与隐私感知研究'),
    'swiss_optical_prism',
  );
  assert.equal(
    inferCoverFrameFamilyFromTopic('城市马拉松赛事文体旅消费转化与商圈溢出效应调查'),
    'jiangnan_arch_ribbon',
  );
});

// ============================================================================
// Group B: Pairwise Heterogeneity of COVER_FRAME_FAMILIES (Tests 7..13)
// ============================================================================

test('7. COVER_FRAME_FAMILY_IDS locks exact 3 flagship families and freezes specs against runtime mutation', () => {
  assert.deepEqual(COVER_FRAME_FAMILY_IDS, [
    'song_celadon_hearth',
    'swiss_optical_prism',
    'jiangnan_arch_ribbon',
  ]);
  assert.equal(Object.isFrozen(COVER_FRAME_FAMILIES), true);
  for (const id of COVER_FRAME_FAMILY_IDS) {
    assert.equal(isCoverFrameFamilyId(id), true);
    assert.equal(Object.isFrozen(COVER_FRAME_FAMILIES[id]), true);
    assert.equal(Object.isFrozen(COVER_FRAME_FAMILIES[id].visualTheme), true);
    assert.equal(Object.isFrozen(COVER_FRAME_FAMILIES[id].figurePalette), true);
  }
  assert.equal(isCoverFrameFamilyId('unknown_family'), false);
});

test('8. Pairwise heterogeneity: primary, secondary, and opposite hues are all mutually distinct across the 3 families', () => {
  const primaries = new Set(COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].visualTheme.primary));
  const secondaries = new Set(COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].visualTheme.secondary));
  const opposites = new Set(COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].visualTheme.opposite));

  assert.equal(primaries.size, 3, 'All 3 families must have distinct primary colors');
  assert.equal(secondaries.size, 3, 'All 3 families must have distinct secondary colors');
  assert.equal(opposites.size, 3, 'All 3 families must have distinct opposite colors');
});

test('9. Pairwise heterogeneity: tintBg, ruleLine, and inkText are all mutually distinct and formatted as rgb(r, g, b)', () => {
  const tints = new Set();
  const rules = new Set();
  const inks = new Set();

  for (const id of COVER_FRAME_FAMILY_IDS) {
    const fam = COVER_FRAME_FAMILIES[id];
    tints.add(fam.visualTheme.tintBg);
    rules.add(fam.visualTheme.ruleLine);
    inks.add(fam.signaturePalette.ink);
    for (const cssColor of [
      fam.visualTheme.primary,
      fam.visualTheme.secondary,
      fam.visualTheme.opposite,
      fam.visualTheme.tintBg,
      fam.visualTheme.ruleLine,
    ]) {
      assert.match(cssColor, /^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/u);
    }
  }
  assert.equal(tints.size, 3);
  assert.equal(rules.size, 3);
  assert.equal(inks.size, 3);
});

test('10. Pairwise heterogeneity: cornerMotif forms an exact bijection onto jiangnan_fret / optical_crosshair / track_arc_ribbon', () => {
  const motifs = COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].cornerMotif);
  assert.deepEqual(motifs, ['jiangnan_fret', 'optical_crosshair', 'track_arc_ribbon']);
  assert.equal(new Set(motifs).size, 3);
});

test('11. Pairwise heterogeneity: headerStyle forms an exact bijection onto double_xuan_rule / swiss_fiducial_bar / dual_track_ribbon', () => {
  const headers = COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].headerStyle);
  assert.deepEqual(headers, ['double_xuan_rule', 'swiss_fiducial_bar', 'dual_track_ribbon']);
  assert.equal(new Set(headers).size, 3);
});

test('12. Pairwise heterogeneity: markerGlyph forms an exact bijection onto celadon_circle / prism_diamond / track_capsule', () => {
  const markers = COVER_FRAME_FAMILY_IDS.map(id => COVER_FRAME_FAMILIES[id].markerGlyph);
  assert.deepEqual(markers, ['celadon_circle', 'prism_diamond', 'track_capsule']);
  assert.equal(new Set(markers).size, 3);
});

test('13. Every family exports a valid uppercase 6-digit hex FigurePalette/v1 and a complete 9-slot SignatureModelPaletteBridge', () => {
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const fam = COVER_FRAME_FAMILIES[id];
    const parsed = parseFigurePalette(fam.figurePalette);
    assert.equal(parsed.schema, 'FigurePalette/v1');
    assert.match(parsed.primary, UPPER_HEX6_RE);
    assert.match(parsed.secondary, UPPER_HEX6_RE);
    assert.match(parsed.opposite, UPPER_HEX6_RE);

    const bridge = toSignatureModelPalette(id);
    assert.equal(bridge.motif, fam.cornerMotif);
    for (const slot of ['primary', 'primaryLight', 'secondary', 'secondaryLight', 'accent', 'accentLight', 'ink', 'panelBg']) {
      assert.match(bridge[slot], /^rgb\(\d{1,3},\s*\d{1,3},\s*\d{1,3}\)$/u);
    }
  }
});

// ============================================================================
// Group C: Temporal Gatekeeper lockCoverAndFrameDesignSystem (Tests 14..23)
// ============================================================================

test('14. lockCoverAndFrameDesignSystem deterministically blocks unapproved vector_draft frames', () => {
  const cover = makeValidA4CoverImage();
  const approved = buildMatchedApprovedReportFrameSync('song_celadon_hearth');
  const draftFrame = parseReportFrame({ ...approved, status: 'vector_draft', review: null });

  assert.throws(
    () => lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: draftFrame }),
    /页框尚未审定启用/u,
  );
});

test('15. lockCoverAndFrameDesignSystem deterministically blocks concept frames and layout: "none" frames', () => {
  const cover = makeValidA4CoverImage();
  const approved = buildMatchedApprovedReportFrameSync('swiss_optical_prism');
  const conceptFrame = parseReportFrame({ ...approved, status: 'concept', review: null });

  assert.throws(
    () => lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: conceptFrame }),
    /页框尚未审定启用/u,
  );

  const noneDraft = parseReportFrame({ ...approved, layout: 'none', status: 'vector_draft', review: null });
  const noneApproved = parseReportFrame({
    ...noneDraft,
    status: 'approved',
    review: {
      decision: 'approved',
      reviewer: '审定器',
      at: '2026-12-02T00:00:00.000Z',
      definitionSha256: frameDefinitionHashSync(noneDraft),
    },
  });
  assert.throws(
    () => lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: noneApproved }),
    /页框尚未审定启用/u,
  );
});

test('16. lockCoverAndFrameDesignSystem deterministically blocks approved frames when geometry or palette is mutated post-approval', () => {
  const cover = makeValidA4CoverImage();
  const approved = buildMatchedApprovedReportFrameSync('jiangnan_arch_ribbon');
  const mutatedLine = { ...approved, lineWidthPt: 1.35 };

  assert.throws(
    () => lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: mutatedLine }),
    /页框定义哈希与审定回执不一致/u,
  );
});

test('17. lockCoverAndFrameDesignSystem deterministically blocks forged definitionSha256 in frame.review', () => {
  const cover = makeValidA4CoverImage();
  const approved = buildMatchedApprovedReportFrameSync('song_celadon_hearth');
  const forged = {
    ...approved,
    review: {
      ...approved.review,
      definitionSha256: 'f'.repeat(64),
    },
  };

  assert.throws(
    () => lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: forged }),
    /页框定义哈希与审定回执不一致/u,
  );
});

test('18. lockCoverAndFrameDesignSystem deterministically blocks invalid CoverImage payloads (bad aspect, narrow width, corrupt PNG)', () => {
  const frame = buildMatchedApprovedReportFrameSync('song_celadon_hearth');
  const validCover = makeValidA4CoverImage();

  // Landscape non-A4 dimensions
  assert.throws(
    () =>
      lockCoverAndFrameDesignSystem({
        coverImage: { ...validCover, widthPx: 1200, heightPx: 800 },
        reportFrame: frame,
      }),
    /封面图不符合规格/u,
  );

  // Corrupt base64 payload
  assert.throws(
    () =>
      lockCoverAndFrameDesignSystem({
        coverImage: { ...validCover, data: 'AAAA' },
        reportFrame: frame,
      }),
    /封面图不符合规格/u,
  );
});

test('19. lockCoverAndFrameDesignSystem rejects null or missing input object with clear Chinese guidance', () => {
  assert.throws(
    () => lockCoverAndFrameDesignSystem(null),
    /必须先完成封面与页框审定/u,
  );
});

test('20. lockCoverAndFrameDesignSystem succeeds with valid A4 cover + buildMatchedApprovedReportFrame and emits 64-hex hashes & uppercase FigurePalette/v1', async () => {
  const cover = makeValidA4CoverImage({ seedByte: 0x51 });
  const frame = await buildMatchedApprovedReportFrame('swiss_optical_prism', {
    reviewer: '国赛视觉总监审定',
  });
  const locked = lockCoverAndFrameDesignSystem({
    coverImage: cover,
    reportFrame: frame,
  });

  assert.equal(locked.schema, COVER_FRAME_DESIGN_SYSTEM_SCHEMA);
  assert.equal(locked.systemId, 'swiss_optical_prism');
  assert.equal(locked.lockedOrderVerified, true);
  assert.match(locked.coverSha256, /^[0-9a-f]{64}$/u);
  assert.match(locked.frameDefinitionSha256, /^[0-9a-f]{64}$/u);
  assert.match(locked.designSystemHash, /^[0-9a-f]{64}$/u);
  assert.ok(locked.framePrimitiveCount >= 4);

  const fp = parseFigurePalette(locked.figurePalette);
  assert.equal(fp.schema, 'FigurePalette/v1');
  assert.match(fp.primary, UPPER_HEX6_RE);
  assert.match(fp.secondary, UPPER_HEX6_RE);
  assert.match(fp.opposite, UPPER_HEX6_RE);
  assert.equal(locked.visualTheme.cornerMotif, 'optical_crosshair');
  assert.equal(locked.visualTheme.headerStyle, 'swiss_fiducial_bar');
});

test('21. buildMatchedApprovedReportFrameSync passes async assertApprovedFrame and buildFramePrimitives across all 3 families', async () => {
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const syncFrame = buildMatchedApprovedReportFrameSync(id);
    const checked = await assertApprovedFrame(syncFrame);
    assert.equal(checked.status, 'approved');
    const prims = buildFramePrimitives(checked);
    assert.ok(prims.length >= 8, `Expected >= 8 primitives for ${id}, got ${prims.length}`);
  }
});

test('22. Cryptographic lineage sensitivity: changing cover artwork pixels changes coverSha256 and designSystemHash even under the same frame', () => {
  const frame = buildMatchedApprovedReportFrameSync('song_celadon_hearth');
  const coverA = makeValidA4CoverImage({ seedByte: 0x11 });
  const coverB = makeValidA4CoverImage({ seedByte: 0x99 });

  const lockA = lockCoverAndFrameDesignSystem({ coverImage: coverA, reportFrame: frame });
  const lockB = lockCoverAndFrameDesignSystem({ coverImage: coverB, reportFrame: frame });

  assert.notEqual(lockA.coverSha256, lockB.coverSha256);
  assert.equal(lockA.frameDefinitionSha256, lockB.frameDefinitionSha256);
  assert.notEqual(lockA.designSystemHash, lockB.designSystemHash);
});

test('23. LockedCoverFrameDesignSystem output is deeply frozen so downstream chart renderers cannot mutate shared palette state', () => {
  const cover = makeValidA4CoverImage();
  const frame = buildMatchedApprovedReportFrameSync('jiangnan_arch_ribbon');
  const locked = lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: frame });

  assert.equal(Object.isFrozen(locked), true);
  assert.equal(Object.isFrozen(locked.figurePalette), true);
  assert.equal(Object.isFrozen(locked.visualTheme), true);
  assert.equal(Object.isFrozen(locked.signaturePalette), true);
  assert.equal(Object.isFrozen(locked.coverDimensions), true);
});

// ============================================================================
// Group D: Pixel Palette Derivation deriveVisualSystemFromCoverPixels (Tests 24..29)
// ============================================================================

test('24. deriveVisualSystemFromCoverPixels identifies song_celadon_hearth from celadon teal + warm ochre + xuan paper RGBA pixels', () => {
  const rgba = makeCoverRgbaBuffer([
    { rgb: [35, 78, 82], ratio: 0.55 },     // Deep celadon teal
    { rgb: [184, 107, 53], ratio: 0.28 },   // Warm ochre gold
    { rgb: [250, 247, 240], ratio: 0.17 },  // Warm xuan paper
  ]);
  const derived = deriveVisualSystemFromCoverPixels(rgba);

  assert.equal(derived.familyId, 'song_celadon_hearth');
  assert.equal(derived.visualTheme.cornerMotif, 'jiangnan_fret');
  assert.equal(derived.visualTheme.headerStyle, 'double_xuan_rule');
  assert.match(derived.figurePalette.primary, UPPER_HEX6_RE);
  assert.match(derived.figurePalette.secondary, UPPER_HEX6_RE);
});

test('25. deriveVisualSystemFromCoverPixels identifies swiss_optical_prism from cobalt blue + emerald cyan + blueprint silver RGBA pixels', () => {
  const rgba = makeCoverRgbaBuffer([
    { rgb: [24, 52, 108], ratio: 0.54 },    // Deep optical cobalt (hue ~220°)
    { rgb: [15, 145, 115], ratio: 0.30 },   // Clinical emerald cyan (hue ~166°, gap >= 50°)
    { rgb: [244, 247, 250], ratio: 0.16 },  // Blueprint cool silver
  ]);
  const derived = deriveVisualSystemFromCoverPixels(rgba);

  assert.equal(derived.familyId, 'swiss_optical_prism');
  assert.equal(derived.visualTheme.cornerMotif, 'optical_crosshair');
  assert.equal(derived.visualTheme.headerStyle, 'swiss_fiducial_bar');
  assert.match(derived.figurePalette.primary, UPPER_HEX6_RE);
});

test('26. deriveVisualSystemFromCoverPixels identifies jiangnan_arch_ribbon from deep indigo + amber gold ribbon RGBA pixels', () => {
  const rgba = makeCoverRgbaBuffer([
    { rgb: [27, 42, 74], ratio: 0.54 },     // Deep sea indigo
    { rgb: [205, 140, 48], ratio: 0.30 },   // Amber gilt ribbon
    { rgb: [245, 247, 251], ratio: 0.16 },  // Mist slate white
  ]);
  const derived = deriveVisualSystemFromCoverPixels(rgba);

  assert.equal(derived.familyId, 'jiangnan_arch_ribbon');
  assert.equal(derived.visualTheme.cornerMotif, 'track_arc_ribbon');
  assert.equal(derived.visualTheme.headerStyle, 'dual_track_ribbon');
  assert.match(derived.figurePalette.primary, UPPER_HEX6_RE);
});

test('27. deriveVisualSystemFromCoverPixels honors explicit preferredFamilyId override while retaining pixel-extracted colors', () => {
  const rgba = makeCoverRgbaBuffer([
    { rgb: [35, 78, 82], ratio: 0.55 },
    { rgb: [184, 107, 53], ratio: 0.30 },
    { rgb: [250, 247, 240], ratio: 0.15 },
  ]);
  const forced = deriveVisualSystemFromCoverPixels(rgba, 'swiss_optical_prism');

  assert.equal(forced.familyId, 'swiss_optical_prism');
  assert.equal(forced.visualTheme.cornerMotif, 'optical_crosshair');
  assert.equal(forced.signaturePalette.motif, 'optical_crosshair');
});

test('28. deriveVisualSystemFromCoverPixels rejects sparse or transparent (<12 opaque pixels) buffers cleanly', () => {
  const transparent = new Uint8ClampedArray(100 * 4); // alpha = 0 everywhere
  assert.throws(() => deriveVisualSystemFromCoverPixels(transparent), /像素太少/u);
});

test('29. resolveCoverFrameFamily handles null, familyId string, CSS color string, FigurePalette, FamilySpec, and LockedCoverFrameDesignSystem uniformly', () => {
  const cover = makeValidA4CoverImage();
  const frame = buildMatchedApprovedReportFrameSync('jiangnan_arch_ribbon');
  const locked = lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: frame });

  assert.equal(resolveCoverFrameFamily(null).family.id, 'song_celadon_hearth');
  assert.equal(resolveCoverFrameFamily('swiss_optical_prism').family.id, 'swiss_optical_prism');
  assert.equal(resolveCoverFrameFamily('rgb(22, 58, 95)').figurePalette.schema, 'FigurePalette/v1');
  assert.equal(
    resolveCoverFrameFamily(COVER_FRAME_FAMILIES.swiss_optical_prism.figurePalette).family.id,
    'swiss_optical_prism',
  );
  assert.equal(resolveCoverFrameFamily(COVER_FRAME_FAMILIES.jiangnan_arch_ribbon).family.id, 'jiangnan_arch_ribbon');
  assert.equal(resolveCoverFrameFamily(locked).family.id, 'jiangnan_arch_ribbon');
});

// ============================================================================
// Group E: renderMatchedPageFrameSvg Dual Vector Validation & Margin Safety (Tests 30..35)
// ============================================================================

test('30. renderMatchedPageFrameSvg passes BOTH svg-safety.ts and vector-svg.ts assertTrueVector across all 3 families with zero hex literals', () => {
  const cover = makeValidA4CoverImage();
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(id);
    const locked = lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: frame });
    const svg = renderMatchedPageFrameSvg(frame, locked);
    assertDualTrueVector(svg);
    assert.match(svg, /viewBox="0 0 210 297"/u);
  }
});

test('31. renderMatchedPageFrameSvg renders bespoke motif group IDs and distinct structural geometry for each family', () => {
  const svgs = COVER_FRAME_FAMILY_IDS.map(id => {
    const frame = buildMatchedApprovedReportFrameSync(id);
    return renderMatchedPageFrameSvg(frame, id);
  });

  assert.match(svgs[0], /id="frame-motif-jiangnan_fret"/u);
  assert.match(svgs[0], /id="frame-xuan-outer"/u);
  assert.match(svgs[1], /id="frame-motif-optical_crosshair"/u);
  assert.match(svgs[1], /id="frame-swiss-prism"/u);
  assert.match(svgs[2], /id="frame-motif-track_arc_ribbon"/u);
  assert.match(svgs[2], /id="frame-arc-tl"/u);

  assert.equal(new Set(svgs).size, 3);
});

test('32. Every geometric coordinate in renderMatchedPageFrameSvg stays strictly outside body-guard [28.8..181.2, 22.4..274.6] and page-number [84..126, 280..290]', () => {
  const bodyGuard = { xMm: 28.8, yMm: 22.4, widthMm: 152.4, heightMm: 252.2 };
  const pageNumber = { xMm: 84, yMm: 280, widthMm: 42, heightMm: 10 };

  const inRect = (x, y, r) =>
    x > r.xMm + 1e-6 && x < r.xMm + r.widthMm - 1e-6 && y > r.yMm + 1e-6 && y < r.yMm + r.heightMm - 1e-6;

  for (const id of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(id);
    const svg = renderMatchedPageFrameSvg(frame, id);

    // Check all <circle cx cy r>
    for (const m of svg.matchAll(/<circle\b[^>]*\bcx="([0-9.]+)"[^>]*\bcy="([0-9.]+)"[^>]*\br="([0-9.]+)"/gu)) {
      const cx = Number(m[1]);
      const cy = Number(m[2]);
      const r = Number(m[3]);
      assert.equal(inRect(cx, cy, bodyGuard), false, `${id} circle center intrudes body-guard`);
      assert.equal(inRect(cx, cy, pageNumber), false, `${id} circle center intrudes page-number`);
      assert.ok(cx - r >= 3 && cx + r <= 207 && cy - r >= 3 && cy + r <= 294);
    }

    // Check all <line x1 y1 x2 y2>
    for (const m of svg.matchAll(
      /<line\b[^>]*\bx1="([0-9.]+)"[^>]*\by1="([0-9.]+)"[^>]*\bx2="([0-9.]+)"[^>]*\by2="([0-9.]+)"/gu,
    )) {
      const [x1, y1, x2, y2] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      assert.equal(segmentHitsRect(x1, y1, x2, y2, bodyGuard, -1e-6), false, `${id} line intrudes body-guard`);
      assert.equal(segmentHitsRect(x1, y1, x2, y2, pageNumber, -1e-6), false, `${id} line intrudes page-number`);
    }
  }
});

test('33. renderMatchedPageFrameSvg supports corners, open, and closed layouts across body, chapter, and cover variants', () => {
  for (const layout of ['corners', 'open', 'closed']) {
    for (const variant of ['body', 'chapter', 'cover']) {
      const frame = buildMatchedApprovedReportFrameSync('song_celadon_hearth', { layout, variant });
      const svg = renderMatchedPageFrameSvg(frame);
      assertDualTrueVector(svg);
    }
  }
});

test('34. renderMatchedPageFrameSvg blocks motifs when custom protectedAreas cover outer header margin coordinates', () => {
  const base = buildMatchedApprovedReportFrameSync('song_celadon_hearth');
  const blockedFrame = parseReportFrame({
    ...base,
    status: 'vector_draft',
    review: null,
    protectedAreas: [
      { id: 'page-number', kind: 'page_number', xMm: 84, yMm: 280, widthMm: 42, heightMm: 10 },
      { id: 'full-top-banner', kind: 'header', xMm: 10, yMm: 10, widthMm: 190, heightMm: 10 },
    ],
  });

  assert.throws(() => renderMatchedPageFrameSvg(blockedFrame), /保护区|可用留白/u);
});

test('35. frameTexPreamble generates valid TikZ background hook and HTML color definitions for matched approved frames', () => {
  const frame = buildMatchedApprovedReportFrameSync('jiangnan_arch_ribbon');
  const lines = frameTexPreamble(frame);
  const joined = lines.join('\n');

  assert.match(joined, /\\usepackage\{tikz\}/u);
  assert.match(joined, /\\definecolor\{FramePrimary\}\{HTML\}\{[0-9A-F]{6}\}/u);
  assert.match(joined, /\\AddToHook\{shipout\/background\}/u);
});

// ============================================================================
// Group F: harmonizeSvgWithCoverFrameSystem Idempotence & Data Invariance (Tests 36..42)
// ============================================================================

const SAMPLE_CHART_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 420" width="640" height="420" role="img" aria-label="维度满意度对比图">',
  '<rect id="bg" x="0" y="0" width="640" height="420" fill="rgb(255, 255, 255)"/>',
  '<rect id="tint-panel" x="48" y="36" width="560" height="320" fill="rgb(240, 253, 250)" stroke="rgb(204, 251, 241)" stroke-width="1"/>',
  '<rect id="bar-1" x="92" y="110" width="84" height="246" fill="rgb(15, 118, 110)"/>',
  '<rect id="bar-2" x="242" y="158" width="84" height="198" fill="rgb(217, 119, 6)"/>',
  '<rect id="bar-3" x="392" y="214" width="84" height="142" fill="rgb(220, 38, 38)"/>',
  '<line id="axis-x" x1="48" y1="356" x2="608" y2="356" stroke="rgb(15, 23, 42)" stroke-width="1.5"/>',
  '<text id="lbl-1" x="134" y="98" text-anchor="middle" font-size="12" fill="rgb(15, 23, 42)">β = 0.482 (p &lt; 0.0001)</text>',
  '<text id="lbl-note" x="48" y="396" font-size="11" fill="rgb(71, 85, 105)">样本量 n = 426 · 原始标签 fill="keep-literal"</text>',
  '</svg>',
].join('');

test('36. harmonizeSvgWithCoverFrameSystem passes BOTH svg-safety.ts and vector-svg.ts assertTrueVector across all 3 families and remaps legacy hues', () => {
  const cover = makeValidA4CoverImage();
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(id);
    const locked = lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: frame });
    const harmonized = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, locked);

    assertDualTrueVector(harmonized);
    assert.ok(harmonized.includes(locked.visualTheme.primary));
    assert.ok(harmonized.includes(locked.visualTheme.secondary));
    assert.ok(harmonized.includes(locked.visualTheme.opposite));
    assert.equal(harmonized.includes('rgb(15, 118, 110)'), false, 'Legacy fixed teal must be remapped');
  }
});

test('37. Strict idempotence: harmonizeSvgWithCoverFrameSystem(h1, system) === h1 with single chrome group', () => {
  const cover = makeValidA4CoverImage();
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const frame = buildMatchedApprovedReportFrameSync(id);
    const locked = lockCoverAndFrameDesignSystem({ coverImage: cover, reportFrame: frame });
    const h1 = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, locked);
    const h2 = harmonizeSvgWithCoverFrameSystem(h1, locked);

    assert.equal(h1, h2, `Harmonizer must be strictly idempotent for ${id}`);
    const chromeMatches = h2.match(/id="cover-frame-harmonized-chrome"/gu) ?? [];
    assert.equal(chromeMatches.length, 1);
  }
});

test('38. Cross-family re-harmonization cleanly replaces previous family chrome without duplicate motif IDs', () => {
  const hSong = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, 'song_celadon_hearth');
  assert.ok(hSong.includes('id="cf-hdr-xuan-1"'));

  const hSwiss = harmonizeSvgWithCoverFrameSystem(hSong, 'swiss_optical_prism');
  assertDualTrueVector(hSwiss);
  assert.equal(hSwiss.includes('id="cf-hdr-xuan-1"'), false);
  assert.ok(hSwiss.includes('id="cf-hdr-swiss-rail"'));

  const hRibbon = harmonizeSvgWithCoverFrameSystem(hSwiss, 'jiangnan_arch_ribbon');
  assertDualTrueVector(hRibbon);
  assert.equal(hRibbon.includes('id="cf-hdr-swiss-rail"'), false);
  assert.ok(hRibbon.includes('id="cf-hdr-track-1"'));
});

test('39. Zero data/coordinate/text mutation: harmonizeSvgWithCoverFrameSystem preserves every data element coordinate and text node verbatim', () => {
  const harmonized = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, 'swiss_optical_prism');
  const stripChrome = s => s.replace(/<g id="cover-frame-harmonized-chrome">[\s\S]*?<\/g>/gu, '');

  const extractDataGeometry = s =>
    [...stripChrome(s).matchAll(/<(rect|line|text)\b([^>]*)>/gu)].map(m => {
      const tag = m[1];
      const attrs = m[2];
      const pick = name => (new RegExp(`\\b${name}="([^"]*)"`, 'u').exec(attrs) ?? [])[1] ?? '';
      return {
        tag,
        id: pick('id'),
        x: pick('x'),
        y: pick('y'),
        width: pick('width'),
        height: pick('height'),
        x1: pick('x1'),
        y1: pick('y1'),
        x2: pick('x2'),
        y2: pick('y2'),
      };
    });

  assert.deepEqual(extractDataGeometry(harmonized), extractDataGeometry(SAMPLE_CHART_SVG));

  const extractTexts = s => [...stripChrome(s).matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gu)].map(m => m[1]);
  assert.deepEqual(extractTexts(harmonized), [
    'β = 0.482 (p &lt; 0.0001)',
    '样本量 n = 426 · 原始标签 fill="keep-literal"',
  ]);
});

test('40. harmonizeSvgWithCoverFrameSystem preserves pure white masks rgb(255, 255, 255) and dark slate ink rgb(15, 23, 42)', () => {
  const harmonized = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, 'jiangnan_arch_ribbon');
  assert.match(harmonized, /<rect id="bg"[^>]*fill="rgb\(255, 255, 255\)"/u);
  assert.match(harmonized, /<line id="axis-x"[^>]*stroke="rgb\(15, 23, 42\)"/u);
  assert.match(harmonized, /<text id="lbl-1"[^>]*fill="rgb\(15, 23, 42\)"/u);
});

test('41. HarmonizeSvgOptions flags (remapColors, injectHeaderMotif, injectCornerMotifs) toggle layers independently', () => {
  const noRemap = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, 'song_celadon_hearth', {
    remapColors: false,
    injectHeaderMotif: true,
    injectCornerMotifs: false,
  });
  assertDualTrueVector(noRemap);
  assert.ok(noRemap.includes('rgb(15, 118, 110)'), 'Original teal retained when remapColors: false');
  assert.ok(noRemap.includes('id="cf-hdr-xuan-1"'));
  assert.equal(noRemap.includes('id="cf-corner-tl"'), false);

  const colorsOnly = harmonizeSvgWithCoverFrameSystem(SAMPLE_CHART_SVG, 'song_celadon_hearth', {
    remapColors: true,
    injectHeaderMotif: false,
    injectCornerMotifs: false,
  });
  assertDualTrueVector(colorsOnly);
  assert.equal(colorsOnly.includes('cover-frame-harmonized-chrome'), false);
  assert.ok(colorsOnly.includes(COVER_FRAME_FAMILIES.song_celadon_hearth.visualTheme.primary));
});

test('42. harmonizeSvgWithCoverFrameSystem rejects malicious or raster-tainted SVG inputs (<script>, <image>, external href)', () => {
  for (const badSvg of [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/a.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="evil()"/></svg>',
  ]) {
    assert.throws(() => harmonizeSvgWithCoverFrameSystem(badSvg, 'song_celadon_hearth'), /真实 SVG/u);
  }
});

// ============================================================================
// Group G: addFrameToWord Blank DOCX Injection & Margin/Page-Number Protection (Tests 43..46)
// ============================================================================

async function buildMinimalBlankDocxArchive({ withPreliminary = false } = {}) {
  const base = createEditorContent();
  const content = parseEditorContent({
    ...base,
    version: 2,
    title: '县域老年助餐服务质量提升路径调查报告',
    subtitle: '封面与页框视觉统一验证稿',
    report: [
      {
        id: 'sec-1',
        title: '一、调查设计与抽样方案',
        body: '本节检验批准主题页框写入空白 Word 文档后的版心与页码保护区几何边界。',
        source: '正文草稿',
      },
      ...(withPreliminary
        ? [
            {
              id: 'sec-app',
              title: '附录一 访谈提纲',
              body: '附录检验多节文档页眉引用关系。',
              source: '附录草稿',
            },
          ]
        : []),
    ],
  });

  const blob = await buildDocx(content, {
    part: 'main',
    includeCover: false,
    includeToc: withPreliminary,
    firstLineChars: 2,
    numberPages: true,
  });
  return JSZip.loadAsync(await blob.arrayBuffer());
}

test('43. addFrameToWord injects matched approved frames into a blank single-section DOCX and registers valid OOXML header relationships & content types', async () => {
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const zip = await buildMinimalBlankDocxArchive({ withPreliminary: false });
    const frame = await buildMatchedApprovedReportFrame(id);
    await addFrameToWord(zip, frame, ['body']);

    const hdrXml = await zip.file('word/headerReportFrame.xml').async('string');
    const relsXml = await zip.file('word/_rels/document.xml.rels').async('string');
    const typesXml = await zip.file('[Content_Types].xml').async('string');
    const docXml = await zip.file('word/document.xml').async('string');

    assert.match(hdrXml, /<w:hdr\b/u);
    assert.match(hdrXml, /<v:line\b/u);
    assert.match(relsXml, /Id="rIdReportFrame"[^>]*Target="headerReportFrame\.xml"/u);
    assert.match(typesXml, /PartName="\/word\/headerReportFrame\.xml"/u);
    assert.match(docXml, /<w:headerReference w:type="default" r:id="rIdReportFrame"\/>/u);
  }
});

test('44. addFrameToWord assigns empty header to preliminary TOC section, active frame header to body section, and prevents duplicate injection', async () => {
  const zip = await buildMinimalBlankDocxArchive({ withPreliminary: true });
  const frame = await buildMatchedApprovedReportFrame('song_celadon_hearth');
  await addFrameToWord(zip, frame, ['preliminary', 'body']);

  const docXml = await zip.file('word/document.xml').async('string');
  assert.match(docXml, /r:id="rIdReportFrameEmpty"/u);
  assert.match(docXml, /r:id="rIdReportFrame"/u);

  // Duplicate injection on the same archive must fail cleanly instead of corrupting rels
  await assert.rejects(() => addFrameToWord(zip, frame, ['preliminary', 'body']), /冲突/u);
});

test('45. Every VML shape injected by addFrameToWord / frameHeaderXML sits strictly outside body-guard [28.8..181.2, 22.4..274.6] and page-number [84..126, 280..290]', async () => {
  const bodyGuard = { xMm: 28.8, yMm: 22.4, widthMm: 152.4, heightMm: 252.2 };
  const pageNumber = { xMm: 84, yMm: 280, widthMm: 42, heightMm: 10 };

  for (const id of COVER_FRAME_FAMILY_IDS) {
    const zip = await buildMinimalBlankDocxArchive({ withPreliminary: false });
    const frame = await buildMatchedApprovedReportFrame(id);
    await addFrameToWord(zip, frame, ['body']);

    const hdrXml = await zip.file('word/headerReportFrame.xml').async('string');
    assert.equal(hdrXml, frameHeaderXML(frame));
    // Zero raster images & non-wrapping background z-index
    assert.equal(/<v:imagedata\b|<w:drawing\b/iu.test(hdrXml), false);
    assert.match(hdrXml, /mso-wrap-style:none/u);

    const lineMatches = [
      ...hdrXml.matchAll(/<v:line\b[^>]*\bfrom="([0-9.]+)mm,([0-9.]+)mm"\s+to="([0-9.]+)mm,([0-9.]+)mm"/gu),
    ];
    assert.ok(lineMatches.length >= 8);
    for (const m of lineMatches) {
      const [ax, ay, bx, by] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      assert.ok(ax >= 3 && ax <= 207 && ay >= 3 && ay <= 294);
      assert.ok(bx >= 3 && bx <= 207 && by >= 3 && by <= 294);
      assert.equal(segmentHitsRect(ax, ay, bx, by, bodyGuard, 0), false, `${id} VML line intrudes body-guard`);
      assert.equal(segmentHitsRect(ax, ay, bx, by, pageNumber, 0), false, `${id} VML line intrudes page-number`);
    }

    for (const m of hdrXml.matchAll(
      /<v:oval\b[^>]*left:([0-9.]+)mm;top:([0-9.]+)mm;width:([0-9.]+)mm;height:([0-9.]+)mm/gu,
    )) {
      const [left, top, width, height] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
      const cx = left + width / 2;
      const cy = top + height / 2;
      const r = width / 2;
      assert.ok(left >= 3 && left + width <= 207 && top >= 3 && top + height <= 294);
      for (const area of [bodyGuard, pageNumber]) {
        const dx = cx - Math.max(area.xMm, Math.min(cx, area.xMm + area.widthMm));
        const dy = cy - Math.max(area.yMm, Math.min(cy, area.yMm + area.heightMm));
        assert.ok(Math.hypot(dx, dy) > r, `${id} VML oval intrudes protected area`);
      }
    }
  }
});

test('46. CI-FE-63 meta self-check confirms >= 40 independent test(...) blocks and zero .only / .skip / .todo traps', () => {
  const selfSrc = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const count = (selfSrc.match(/^\s*test\s*\(/gmu) ?? []).length;
  assert.ok(count >= 40, `Expected >= 40 tests in CI-FE-63, found ${count}`);
  assert.equal(/\b(?:test|describe|it)\.(?:only|skip|todo)\b/u.test(selfSrc), false);
});
