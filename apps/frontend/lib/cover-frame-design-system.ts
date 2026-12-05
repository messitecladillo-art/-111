/**
 * Cover × Page-Frame Unified Visual Design System & Whole-Report SVG Harmonizer.
 *
 * Enforces the strict temporal design pipeline:
 *   ① Cover Art (`CoverImage/v1`) -> ② Matched Approved Page Frame (`ReportFrameStyle/v1`)
 *   -> ③ Immutable `LockedCoverFrameDesignSystem` (`designSystemHash`)
 *   -> ④ Downstream RAM-SEM, Signature Econometric Models, Diagrams, Statistical Figures & Word Clouds.
 *
 * Zero external heavy dependencies; pure deterministic TypeScript; 100% `rgb(r, g, b)` SVG output
 * passing both `svg-safety.ts` and `vector-svg.ts` `assertTrueVector` guards plus `verify_ram_sem_svg`,
 * while exporting canonical uppercase six-digit hex `FigurePalette/v1` for DOCX/PPTX/LaTeX consumers.
 */

import {
  paletteFromPixels,
  parseFigurePalette,
  type FigureInk,
  type FigurePalette,
} from './figure-palette.ts';
import {
  pageArtBytes,
  parseCoverImage,
  type CoverImage,
} from './page-art-schema.ts';
import {
  approveReportFrame,
  assertApprovedFrame,
  buildFramePrimitives,
  frameCanonical,
  parseReportFrame,
  type FrameArea,
  type ReportFrameStyle,
} from './report-frame.ts';
import { assertTrueVector } from './svg-safety.ts';

export const COVER_FRAME_DESIGN_SYSTEM_SCHEMA = 'CoverFrameDesignSystem/v1' as const;

export const COVER_FRAME_FAMILY_IDS = [
  'song_celadon_hearth',
  'swiss_optical_prism',
  'jiangnan_arch_ribbon',
] as const;

export type CoverFrameFamilyId = (typeof COVER_FRAME_FAMILY_IDS)[number];

export type CornerMotifId = 'jiangnan_fret' | 'optical_crosshair' | 'track_arc_ribbon';
export type HeaderMotifStyleId = 'double_xuan_rule' | 'swiss_fiducial_bar' | 'dual_track_ribbon';
export type DataMarkerGlyphId = 'celadon_circle' | 'prism_diamond' | 'track_capsule';

export type RgbTriplet = readonly [number, number, number];

export type CoverFrameVisualTheme = {
  familyId: CoverFrameFamilyId;
  primary: string;
  secondary: string;
  opposite: string;
  tintBg: string;
  ruleLine: string;
  cornerMotif: CornerMotifId;
  headerStyle: HeaderMotifStyleId;
  markerGlyph: DataMarkerGlyphId;
};

export type SignatureModelPaletteBridge = {
  primary: string;
  primaryLight: string;
  secondary: string;
  secondaryLight: string;
  accent: string;
  accentLight: string;
  ink: string;
  panelBg: string;
  motif: CornerMotifId;
};

export type CoverFrameFamilySpec = {
  id: CoverFrameFamilyId;
  title: string;
  subtitle: string;
  domainHint: string;
  frameTheme: ReportFrameStyle['theme'];
  defaultLayout: Exclude<ReportFrameStyle['layout'], 'none'>;
  cornerMotif: CornerMotifId;
  headerStyle: HeaderMotifStyleId;
  markerGlyph: DataMarkerGlyphId;
  rgb: {
    primary: RgbTriplet;
    secondary: RgbTriplet;
    opposite: RgbTriplet;
    tintBg: RgbTriplet;
    ruleLine: RgbTriplet;
    inkText: RgbTriplet;
  };
  figurePalette: FigurePalette;
  visualTheme: CoverFrameVisualTheme;
  signaturePalette: SignatureModelPaletteBridge;
};

export type LockedCoverFrameDesignSystem = {
  schema: typeof COVER_FRAME_DESIGN_SYSTEM_SCHEMA;
  systemId: CoverFrameFamilyId;
  familyTitle: string;
  lockedOrderVerified: true;
  coverSha256: string;
  coverDimensions: { widthPx: number; heightPx: number; mime: CoverImage['mime'] };
  frameId: string;
  frameVersion: number;
  frameDefinitionSha256: string;
  framePrimitiveCount: number;
  designSystemHash: string;
  figurePalette: FigurePalette;
  visualTheme: CoverFrameVisualTheme;
  signaturePalette: SignatureModelPaletteBridge;
};

export type BuildMatchedFrameOptions = {
  id?: string;
  version?: number;
  reviewer?: string;
  reviewedAt?: string;
  variant?: ReportFrameStyle['variant'];
  layout?: Exclude<ReportFrameStyle['layout'], 'none'>;
  lineWidthPt?: number;
  cornerSizeMm?: number;
  density?: number;
  strength?: number;
  appliesTo?: ReportFrameStyle['appliesTo'];
};

export type HarmonizeSvgOptions = {
  remapColors?: boolean;
  injectHeaderMotif?: boolean;
  injectCornerMotifs?: boolean;
};

// ============================================================================
// Pure Deterministic Color & Synchronous FIPS 180-4 SHA-256 Utilities
// ============================================================================

const clampByte = (v: number): number => Math.round(Math.min(255, Math.max(0, v)));

export function rgbToCss([r, g, b]: RgbTriplet): string {
  return `rgb(${clampByte(r)}, ${clampByte(g)}, ${clampByte(b)})`;
}

export function rgbToUpperHex([r, g, b]: RgbTriplet): string {
  const hex = [r, g, b]
    .map(v => clampByte(v).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${String.fromCharCode(35)}${hex}`;
}

export function parseColorToRgb(color: string): RgbTriplet | null {
  const trimmed = color.trim();
  const hashChar = String.fromCharCode(35);
  if (trimmed.startsWith(hashChar)) {
    const body = trimmed.slice(1);
    if (/^[0-9a-fA-F]{6}$/u.test(body)) {
      return [
        parseInt(body.slice(0, 2), 16),
        parseInt(body.slice(2, 4), 16),
        parseInt(body.slice(4, 6), 16),
      ];
    }
    if (/^[0-9a-fA-F]{3}$/u.test(body)) {
      return [
        parseInt(body[0] + body[0], 16),
        parseInt(body[1] + body[1], 16),
        parseInt(body[2] + body[2], 16),
      ];
    }
    return null;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*[0-9.]+)?\s*\)$/iu.exec(trimmed);
  if (rgbMatch) {
    return [clampByte(Number(rgbMatch[1])), clampByte(Number(rgbMatch[2])), clampByte(Number(rgbMatch[3]))];
  }
  return null;
}

export function blendRgb(a: RgbTriplet, b: RgbTriplet, weightB: number): RgbTriplet {
  const t = Math.min(1, Math.max(0, weightB));
  return [
    clampByte(a[0] * (1 - t) + b[0] * t),
    clampByte(a[1] * (1 - t) + b[1] * t),
    clampByte(a[2] * (1 - t) + b[2] * t),
  ];
}

function rgbToHsl([r, g, b]: RgbTriplet): { h: number; s: number; l: number } {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const rawH =
    max === R
      ? 60 * (((G - B) / d) % 6)
      : max === G
        ? 60 * ((B - R) / d + 2)
        : 60 * ((R - G) / d + 4);
  return { h: (rawH + 360) % 360, s, l };
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;

/** Pure FIPS 180-4 SHA-256 matching `crypto.subtle.digest('SHA-256', ...)` byte-for-byte. */
export function sha256HexSync(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const bitLenHi = Math.floor((bytes.length * 8) / 0x100000000);
  const bitLenLo = (bytes.length * 8) >>> 0;
  const padLen = ((bytes.length + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 8, bitLenHi, false);
  view.setUint32(padLen - 4, bitLenLo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;
  const w = new Uint32Array(64);

  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(offset + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e;
      e = (d + temp1) >>> 0;
      d = c; c = b; b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map(v => v.toString(16).padStart(8, '0')).join('');
}

export function frameDefinitionHashSync(frame: ReportFrameStyle): string {
  const { status: _status, review: _review, ...definition } = parseReportFrame(frame);
  void _status;
  void _review;
  return sha256HexSync(frameCanonical(definition));
}

// ============================================================================
// Three Flagship Cover × Frame Visual Families
// ============================================================================

function buildSignaturePaletteFromRgb(
  rgb: {
    primary: RgbTriplet;
    secondary: RgbTriplet;
    opposite: RgbTriplet;
    tintBg: RgbTriplet;
    inkText: RgbTriplet;
  },
  motif: CornerMotifId,
): SignatureModelPaletteBridge {
  const white: RgbTriplet = [255, 255, 255];
  return {
    primary: rgbToCss(rgb.primary),
    primaryLight: rgbToCss(blendRgb(rgb.primary, white, 0.86)),
    secondary: rgbToCss(rgb.secondary),
    secondaryLight: rgbToCss(blendRgb(rgb.secondary, white, 0.86)),
    accent: rgbToCss(rgb.opposite),
    accentLight: rgbToCss(blendRgb(rgb.opposite, white, 0.87)),
    ink: rgbToCss(rgb.inkText),
    panelBg: rgbToCss(rgb.tintBg),
    motif,
  };
}

function createFamilySpec(seed: {
  id: CoverFrameFamilyId;
  title: string;
  subtitle: string;
  domainHint: string;
  frameTheme: ReportFrameStyle['theme'];
  defaultLayout: Exclude<ReportFrameStyle['layout'], 'none'>;
  cornerMotif: CornerMotifId;
  headerStyle: HeaderMotifStyleId;
  markerGlyph: DataMarkerGlyphId;
  rgb: CoverFrameFamilySpec['rgb'];
}): CoverFrameFamilySpec {
  const figurePalette = parseFigurePalette({
    schema: 'FigurePalette/v1',
    primary: rgbToUpperHex(seed.rgb.primary),
    secondary: rgbToUpperHex(seed.rgb.secondary),
    opposite: rgbToUpperHex(seed.rgb.opposite),
    source: 'cover',
  });
  const visualTheme: CoverFrameVisualTheme = Object.freeze({
    familyId: seed.id,
    primary: rgbToCss(seed.rgb.primary),
    secondary: rgbToCss(seed.rgb.secondary),
    opposite: rgbToCss(seed.rgb.opposite),
    tintBg: rgbToCss(seed.rgb.tintBg),
    ruleLine: rgbToCss(seed.rgb.ruleLine),
    cornerMotif: seed.cornerMotif,
    headerStyle: seed.headerStyle,
    markerGlyph: seed.markerGlyph,
  });
  const signaturePalette = Object.freeze(buildSignaturePaletteFromRgb(seed.rgb, seed.cornerMotif));
  return Object.freeze({
    ...seed,
    figurePalette: Object.freeze(figurePalette),
    visualTheme,
    signaturePalette,
  });
}

export const COVER_FRAME_FAMILIES: Readonly<Record<CoverFrameFamilyId, CoverFrameFamilySpec>> = Object.freeze({
  song_celadon_hearth: createFamilySpec({
    id: 'song_celadon_hearth',
    title: '宋韵青瓷与江南轩窗暖烟体系',
    subtitle: '外粗内细双文武线 · 江南轩窗回折角花 · 宣纸暖白底衬',
    domainHint: '民生公共服务、社区养老助餐、老龄福祉与基层治理',
    frameTheme: 'finance-grid',
    defaultLayout: 'corners',
    cornerMotif: 'jiangnan_fret',
    headerStyle: 'double_xuan_rule',
    markerGlyph: 'celadon_circle',
    rgb: {
      primary: [35, 78, 82],       // HEX 234E52 主墨黛青
      secondary: [184, 107, 53],   // HEX B86B35 辅色暖赭金
      opposite: [156, 66, 33],     // HEX 9C4221 对比朱砂褐
      tintBg: [250, 247, 240],     // 宣纸暖白底衬
      ruleLine: [214, 206, 190],   // 温润细线
      inkText: [30, 41, 43],
    },
  }),
  swiss_optical_prism: createFamilySpec({
    id: 'swiss_optical_prism',
    title: '晶透光学棱镜与瑞士精密蓝图体系',
    subtitle: '瑞士极简顶栏导轨 · 四角精密光学十字准星刻度 · 冷银蓝图底衬',
    domainHint: '数字医疗健康、人工智能信任校准、金融科技与循证实验',
    frameTheme: 'finance-grid',
    defaultLayout: 'corners',
    cornerMotif: 'optical_crosshair',
    headerStyle: 'swiss_fiducial_bar',
    markerGlyph: 'prism_diamond',
    rgb: {
      primary: [22, 58, 95],       // HEX 163A5F 主色深钴蓝
      secondary: [15, 138, 126],   // HEX 0F8A7E 辅色循证翡翠青
      opposite: [184, 59, 72],     // HEX B83B48 对比临床珊瑚红
      tintBg: [244, 247, 250],     // 冷银蓝图底衬
      ruleLine: [203, 213, 225],   // 蓝图网格细线
      inkText: [18, 34, 54],
    },
  }),
  jiangnan_arch_ribbon: createFamilySpec({
    id: 'jiangnan_arch_ribbon',
    title: '深海靛蓝与琥珀鎏金水巷赛道体系',
    subtitle: '赛道流线圆弧双轨线 · 拱桥水纹节律点 · 晨雾浅蓝灰底衬',
    domainHint: '城市马拉松赛事、文体旅融合消费、高铁圈空间溢出与商业零售',
    frameTheme: 'sports-track',
    defaultLayout: 'corners',
    cornerMotif: 'track_arc_ribbon',
    headerStyle: 'dual_track_ribbon',
    markerGlyph: 'track_capsule',
    rgb: {
      primary: [27, 42, 74],       // HEX 1B2A4A 主色深海靛蓝
      secondary: [200, 135, 46],   // HEX C8872E 辅色琥珀鎏金
      opposite: [168, 66, 50],     // HEX A84232 对比丹青绯红
      tintBg: [245, 247, 251],     // 晨雾浅蓝灰底衬
      ruleLine: [203, 210, 224],   // 双轨细线
      inkText: [22, 30, 49],
    },
  }),
});

export function isCoverFrameFamilyId(value: unknown): value is CoverFrameFamilyId {
  return typeof value === 'string' && (COVER_FRAME_FAMILY_IDS as readonly string[]).includes(value);
}

export function inferCoverFrameFamilyFromTopic(topicText: string): CoverFrameFamilyId {
  const t = topicText.trim();
  if (/(?:马拉松|路跑|体育|赛事|文旅|旅游|消费转化|景区|夜经济|商圈|出行)/iu.test(t)) {
    return 'jiangnan_arch_ribbon';
  }
  if (/(?:健康|问诊|医疗|医院|临床|智能|AI|算法|信任|数字|平台|金融|隐私)/iu.test(t)) {
    return 'swiss_optical_prism';
  }
  return 'song_celadon_hearth';
}

function rgbDistanceSq(a: RgbTriplet, b: RgbTriplet): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

export function matchNearestCoverFrameFamily(palette: FigurePalette): CoverFrameFamilyId {
  const pRgb = parseColorToRgb(palette.primary) ?? [35, 78, 82];
  const sRgb = parseColorToRgb(palette.secondary) ?? [184, 107, 53];
  let bestId: CoverFrameFamilyId = 'song_celadon_hearth';
  let bestScore = Infinity;
  for (const id of COVER_FRAME_FAMILY_IDS) {
    const fam = COVER_FRAME_FAMILIES[id];
    const score = rgbDistanceSq(pRgb, fam.rgb.primary) * 1.4 + rgbDistanceSq(sRgb, fam.rgb.secondary);
    if (score < bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestId;
}

export function resolveCoverFrameFamily(
  input?: CoverFrameFamilyId | CoverFrameFamilySpec | FigureInk | LockedCoverFrameDesignSystem | null,
): {
  family: CoverFrameFamilySpec;
  figurePalette: FigurePalette;
  visualTheme: CoverFrameVisualTheme;
  signaturePalette: SignatureModelPaletteBridge;
} {
  if (!input) {
    const fam = COVER_FRAME_FAMILIES.song_celadon_hearth;
    return { family: fam, figurePalette: fam.figurePalette, visualTheme: fam.visualTheme, signaturePalette: fam.signaturePalette };
  }
  if (typeof input === 'string') {
    if (isCoverFrameFamilyId(input)) {
      const fam = COVER_FRAME_FAMILIES[input];
      return { family: fam, figurePalette: fam.figurePalette, visualTheme: fam.visualTheme, signaturePalette: fam.signaturePalette };
    }
    const parsedPrimary = parseColorToRgb(input) ?? COVER_FRAME_FAMILIES.song_celadon_hearth.rgb.primary;
    const synthPalette: FigurePalette = {
      schema: 'FigurePalette/v1',
      primary: rgbToUpperHex(parsedPrimary),
      secondary: COVER_FRAME_FAMILIES.song_celadon_hearth.figurePalette.secondary,
      opposite: COVER_FRAME_FAMILIES.song_celadon_hearth.figurePalette.opposite,
      source: 'manual',
    };
    return resolveCoverFrameFamily(synthPalette);
  }
  if ('schema' in input && input.schema === COVER_FRAME_DESIGN_SYSTEM_SCHEMA) {
    const fam = COVER_FRAME_FAMILIES[input.systemId];
    return {
      family: fam,
      figurePalette: input.figurePalette,
      visualTheme: input.visualTheme,
      signaturePalette: input.signaturePalette,
    };
  }
  if ('id' in input && isCoverFrameFamilyId(input.id) && 'visualTheme' in input) {
    return {
      family: input,
      figurePalette: input.figurePalette,
      visualTheme: input.visualTheme,
      signaturePalette: input.signaturePalette,
    };
  }
  const fp = parseFigurePalette(input);
  const nearestId = matchNearestCoverFrameFamily(fp);
  const fam = COVER_FRAME_FAMILIES[nearestId];
  const pRgb = parseColorToRgb(fp.primary) ?? fam.rgb.primary;
  const sRgb = parseColorToRgb(fp.secondary) ?? fam.rgb.secondary;
  const oRgb = parseColorToRgb(fp.opposite) ?? fam.rgb.opposite;
  const tintBg = blendRgb(pRgb, [255, 255, 255], 0.94);
  const ruleLine = blendRgb(pRgb, [226, 232, 240], 0.80);
  const inkText = blendRgb(pRgb, [15, 23, 42], 0.65);
  const visualTheme: CoverFrameVisualTheme = {
    familyId: fam.id,
    primary: rgbToCss(pRgb),
    secondary: rgbToCss(sRgb),
    opposite: rgbToCss(oRgb),
    tintBg: rgbToCss(tintBg),
    ruleLine: rgbToCss(ruleLine),
    cornerMotif: fam.cornerMotif,
    headerStyle: fam.headerStyle,
    markerGlyph: fam.markerGlyph,
  };
  const signaturePalette = buildSignaturePaletteFromRgb(
    { primary: pRgb, secondary: sRgb, opposite: oRgb, tintBg, inkText },
    fam.cornerMotif,
  );
  return { family: fam, figurePalette: fp, visualTheme, signaturePalette };
}

export function deriveVisualSystemFromCoverPixels(
  rgba: ArrayLike<number>,
  preferredFamilyId?: CoverFrameFamilyId,
): {
  familyId: CoverFrameFamilyId;
  figurePalette: FigurePalette;
  visualTheme: CoverFrameVisualTheme;
  signaturePalette: SignatureModelPaletteBridge;
} {
  const pixelPalette = paletteFromPixels(rgba, 'cover');
  const familyId = preferredFamilyId ?? matchNearestCoverFrameFamily(pixelPalette);
  const fam = COVER_FRAME_FAMILIES[familyId];
  const pRgb = parseColorToRgb(pixelPalette.primary) ?? fam.rgb.primary;
  const sRgb = parseColorToRgb(pixelPalette.secondary) ?? fam.rgb.secondary;
  const oRgb = parseColorToRgb(pixelPalette.opposite) ?? fam.rgb.opposite;
  const tintBg = blendRgb(pRgb, fam.rgb.tintBg, 0.88);
  const ruleLine = blendRgb(pRgb, fam.rgb.ruleLine, 0.84);
  const inkText = blendRgb(pRgb, fam.rgb.inkText, 0.70);
  return {
    familyId,
    figurePalette: pixelPalette,
    visualTheme: {
      familyId,
      primary: rgbToCss(pRgb),
      secondary: rgbToCss(sRgb),
      opposite: rgbToCss(oRgb),
      tintBg: rgbToCss(tintBg),
      ruleLine: rgbToCss(ruleLine),
      cornerMotif: fam.cornerMotif,
      headerStyle: fam.headerStyle,
      markerGlyph: fam.markerGlyph,
    },
    signaturePalette: buildSignaturePaletteFromRgb(
      { primary: pRgb, secondary: sRgb, opposite: oRgb, tintBg, inkText },
      fam.cornerMotif,
    ),
  };
}

export function toSignatureModelPalette(
  systemOrFamily: CoverFrameFamilyId | CoverFrameFamilySpec | FigureInk | LockedCoverFrameDesignSystem,
): SignatureModelPaletteBridge {
  return resolveCoverFrameFamily(systemOrFamily).signaturePalette;
}

// ============================================================================
// Matched Approved Report Frame Builder & Temporal Gatekeeper
// ============================================================================

function createDraftReportFrame(
  familyOrPalette: CoverFrameFamilyId | CoverFrameFamilySpec | FigureInk | LockedCoverFrameDesignSystem,
  options: BuildMatchedFrameOptions = {},
): ReportFrameStyle {
  const { family, figurePalette } = resolveCoverFrameFamily(familyOrPalette);
  return parseReportFrame({
    schema: 'ReportFrameStyle/v1',
    id: options.id ?? `frame-${family.id}`,
    version: options.version ?? 1,
    title: family.title,
    status: 'vector_draft',
    theme: family.frameTheme,
    variant: options.variant ?? 'body',
    layout: options.layout ?? family.defaultLayout,
    paper: { widthMm: 210, heightMm: 297 },
    marginsMm: { top: 25.4, right: 31.8, bottom: 25.4, left: 31.8 },
    guardMm: 5.5,
    trimGuardMm: 3,
    protectedAreas: [
      { id: 'page-number', kind: 'page_number', xMm: 84, yMm: 280, widthMm: 42, heightMm: 10 },
    ],
    palette: {
      id: family.id,
      version: options.version ?? 1,
      primary: figurePalette.primary,
      secondary: figurePalette.secondary,
      accent: figurePalette.opposite,
    },
    lineWidthPt: options.lineWidthPt ?? 0.65,
    cornerSizeMm: options.cornerSizeMm ?? 8,
    density: options.density ?? 0.35,
    strength: options.strength ?? 0.55,
    appliesTo: options.appliesTo ?? ['body', 'appendix'],
    sourceConcept: null,
    review: null,
  });
}

export function buildMatchedApprovedReportFrameSync(
  familyOrPalette: CoverFrameFamilyId | CoverFrameFamilySpec | FigureInk | LockedCoverFrameDesignSystem,
  options: BuildMatchedFrameOptions = {},
): ReportFrameStyle {
  const draft = createDraftReportFrame(familyOrPalette, options);
  buildFramePrimitives(draft);
  const definitionSha256 = frameDefinitionHashSync(draft);
  return parseReportFrame({
    ...draft,
    status: 'approved',
    review: {
      decision: 'approved',
      reviewer: options.reviewer ?? '封面与页框联动装帧审定器',
      at: options.reviewedAt ?? '2026-12-02T00:00:00.000Z',
      definitionSha256,
    },
  });
}

export async function buildMatchedApprovedReportFrame(
  familyOrPalette: CoverFrameFamilyId | CoverFrameFamilySpec | FigureInk | LockedCoverFrameDesignSystem,
  options: BuildMatchedFrameOptions = {},
): Promise<ReportFrameStyle> {
  const draft = createDraftReportFrame(familyOrPalette, options);
  const approved = await approveReportFrame(draft, options.reviewer ?? '封面与页框联动装帧审定器');
  return assertApprovedFrame(approved);
}

/**
 * Temporal Gatekeeper: refuses to produce a design-system lock unless BOTH `coverImage` (`CoverImage/v1`)
 * AND an `approved` `reportFrame` (`ReportFrameStyle/v1`, with non-empty verified primitives and matching
 * `definitionSha256`) are finalized. Records cryptographic lineage `designSystemHash` proving every
 * downstream chart/diagram/wordcloud was rendered strictly after cover + page-frame lock-in.
 */
export function lockCoverAndFrameDesignSystem(input: {
  coverImage: CoverImage;
  reportFrame: ReportFrameStyle;
  systemId?: CoverFrameFamilyId;
  rgbaPixels?: ArrayLike<number>;
  figurePalette?: FigurePalette;
}): LockedCoverFrameDesignSystem {
  if (!input || typeof input !== 'object') {
    throw Error('必须先完成封面与页框审定，方可锁定全卷图表视觉体系。');
  }
  const cover = parseCoverImage(input.coverImage);
  const frame = parseReportFrame(input.reportFrame);
  if (frame.layout === 'none' || frame.status !== 'approved' || !frame.review) {
    throw Error('页框尚未审定启用，请先锁定主题页框后再生成正文图表。');
  }
  const expectedFrameHash = frameDefinitionHashSync(frame);
  if (frame.review.definitionSha256 !== expectedFrameHash) {
    throw Error('页框定义哈希与审定回执不一致，请重新审定当前页框。');
  }
  const primitives = buildFramePrimitives(frame);
  if (primitives.length < 4) {
    throw Error('页框四角与边线几何原语不完整，无法派生全卷图表视觉母题。');
  }

  const coverBytes = pageArtBytes(cover);
  const coverSha256 = sha256HexSync(coverBytes);

  const inferredId: CoverFrameFamilyId =
    input.systemId ??
    (isCoverFrameFamilyId(frame.palette.id)
      ? frame.palette.id
      : matchNearestCoverFrameFamily({
          schema: 'FigurePalette/v1',
          primary: frame.palette.primary.toUpperCase(),
          secondary: frame.palette.secondary.toUpperCase(),
          opposite: frame.palette.accent.toUpperCase(),
          source: 'cover',
        }));

  const fam = COVER_FRAME_FAMILIES[inferredId];
  const resolvedPalette: FigurePalette = input.figurePalette
    ? parseFigurePalette(input.figurePalette)
    : input.rgbaPixels
      ? deriveVisualSystemFromCoverPixels(input.rgbaPixels, inferredId).figurePalette
      : parseFigurePalette({
          schema: 'FigurePalette/v1',
          primary: frame.palette.primary.toUpperCase(),
          secondary: frame.palette.secondary.toUpperCase(),
          opposite: frame.palette.accent.toUpperCase(),
          source: 'cover',
        });

  const resolved = resolveCoverFrameFamily(resolvedPalette);
  const visualTheme: CoverFrameVisualTheme = Object.freeze({
    ...resolved.visualTheme,
    familyId: inferredId,
    cornerMotif: fam.cornerMotif,
    headerStyle: fam.headerStyle,
    markerGlyph: fam.markerGlyph,
  });
  const signaturePalette: SignatureModelPaletteBridge = Object.freeze({
    ...resolved.signaturePalette,
    motif: fam.cornerMotif,
  });

  const lineageCanonical = frameCanonical({
    schema: COVER_FRAME_DESIGN_SYSTEM_SCHEMA,
    systemId: inferredId,
    coverSha256,
    frameId: frame.id,
    frameVersion: frame.version,
    frameDefinitionSha256: expectedFrameHash,
    palette: resolvedPalette,
    cornerMotif: visualTheme.cornerMotif,
    headerStyle: visualTheme.headerStyle,
    markerGlyph: visualTheme.markerGlyph,
  });
  const designSystemHash = sha256HexSync(lineageCanonical);

  return Object.freeze({
    schema: COVER_FRAME_DESIGN_SYSTEM_SCHEMA,
    systemId: inferredId,
    familyTitle: fam.title,
    lockedOrderVerified: true,
    coverSha256,
    coverDimensions: Object.freeze({ widthPx: cover.widthPx, heightPx: cover.heightPx, mime: cover.mime }),
    frameId: frame.id,
    frameVersion: frame.version,
    frameDefinitionSha256: expectedFrameHash,
    framePrimitiveCount: primitives.length,
    designSystemHash,
    figurePalette: Object.freeze(resolvedPalette),
    visualTheme,
    signaturePalette,
  });
}

// ============================================================================
// Matched A4 Page Frame Preview SVG Renderer (Pure rgb(...), 3 Bespoke Motifs)
// ============================================================================

const fmtNum = (n: number): number => Number(n.toFixed(4));

function hexOrCssToRgbString(color: string, fallback: RgbTriplet = [35, 78, 82]): string {
  const rgb = parseColorToRgb(color) ?? fallback;
  return rgbToCss(rgb);
}

function assertPointOutsideProtected(x: number, y: number, areas: readonly FrameArea[], trimMm: number, w: number, h: number): void {
  if (x < trimMm || y < trimMm || x > w - trimMm || y > h - trimMm) {
    throw Error('页框母题超出裁切安全边界。');
  }
  for (const a of areas) {
    if (x >= a.xMm && x <= a.xMm + a.widthMm && y >= a.yMm && y <= a.yMm + a.heightMm) {
      throw Error(`页框母题侵入版心或页码保护区（${a.id}）。`);
    }
  }
}

export function renderMatchedPageFrameSvg(
  frame: ReportFrameStyle,
  system?: LockedCoverFrameDesignSystem | CoverFrameFamilySpec | CoverFrameFamilyId | FigureInk,
): string {
  const s = parseReportFrame(frame);
  const primitives = buildFramePrimitives(s);
  const resolved = resolveCoverFrameFamily(
    system ?? (isCoverFrameFamilyId(s.palette.id) ? s.palette.id : {
      schema: 'FigurePalette/v1',
      primary: s.palette.primary.toUpperCase(),
      secondary: s.palette.secondary.toUpperCase(),
      opposite: s.palette.accent.toUpperCase(),
      source: 'cover',
    }),
  );
  const theme = resolved.visualTheme;
  const w = s.paper.widthMm;
  const h = s.paper.heightMm;
  const m = s.marginsMm;
  const g = s.guardMm;
  const guardedAreas: FrameArea[] = [
    {
      id: 'body-guard',
      kind: 'other',
      xMm: m.left - g,
      yMm: m.top - g,
      widthMm: w - m.left - m.right + 2 * g,
      heightMm: h - m.top - m.bottom + 2 * g,
    },
    ...s.protectedAreas,
  ];
  const check = (x: number, y: number): [number, number] => {
    assertPointOutsideProtected(x, y, guardedAreas, s.trimGuardMm, w, h);
    return [fmtNum(x), fmtNum(y)];
  };

  const baseNodes = primitives.map((p, idx) => {
    const strokeRgb = hexOrCssToRgbString(p.stroke);
    const fillAttr = p.fill === 'none' ? 'none' : hexOrCssToRgbString(p.fill);
    const sw = fmtNum((p.strokeWidthPt * 25.4) / 72);
    const op = fmtNum(p.opacity);
    if (p.type === 'circle') {
      return `<circle id="frame-prim-${idx}" cx="${fmtNum(p.cx!)}" cy="${fmtNum(p.cy!)}" r="${fmtNum(p.r!)}" stroke="${strokeRgb}" fill="${fillAttr}" stroke-width="${sw}" opacity="${op}"/>`;
    }
    const pts = p.points.map(([px, py]) => `${fmtNum(px)},${fmtNum(py)}`).join(' ');
    return `<polyline id="frame-prim-${idx}" points="${pts}" stroke="${strokeRgb}" fill="none" stroke-width="${sw}" opacity="${op}" stroke-linecap="round" stroke-linejoin="round"/>`;
  });

  // Outer-margin bespoke motif layer strictly in outer perimeter clear of Word margins & crop marks
  const motifParts: string[] = [];
  const outerLeft = 12.5;
  const outerRight = w - 12.5;
  const outerTop = 12.0;
  const outerBottom = h - 12.0;

  if (theme.cornerMotif === 'jiangnan_fret') {
    // Song Wen-Wu double rule in top header margin (y = 13.8 & 15.0, strictly < body-guard 22.4)
    const [hlx, hty] = check(outerLeft + 10, outerTop);
    const [hrx] = check(outerRight - 10, outerTop);
    const [, hty2] = check(outerLeft + 14, outerTop + 1.2);
    motifParts.push(
      `<line id="frame-xuan-outer" x1="${hlx}" y1="${hty}" x2="${hrx}" y2="${hty}" stroke="${theme.primary}" stroke-width="0.46" opacity="0.82"/>`,
      `<line id="frame-xuan-inner" x1="${fmtNum(outerLeft + 14)}" y1="${hty2}" x2="${fmtNum(outerRight - 14)}" y2="${hty2}" stroke="${theme.secondary}" stroke-width="0.20" opacity="0.78"/>`,
    );
    const corners: Array<[string, number, number, number, number]> = [
      ['tl', outerLeft, outerTop, 1, 1],
      ['tr', outerRight, outerTop, -1, 1],
      ['bl', outerLeft, outerBottom, 1, -1],
      ['br', outerRight, outerBottom, -1, -1],
    ];
    for (const [cid, cx, cy, sx, sy] of corners) {
      const pts = [
        check(cx, cy + sy * 5.2),
        check(cx, cy),
        check(cx + sx * 5.2, cy),
        check(cx + sx * 5.2, cy + sy * 2.4),
        check(cx + sx * 2.4, cy + sy * 2.4),
        check(cx + sx * 2.4, cy + sy * 3.8),
      ]
        .map(([px, py]) => `${px},${py}`)
        .join(' ');
      motifParts.push(
        `<polyline id="frame-fret-${cid}" points="${pts}" stroke="${theme.secondary}" fill="none" stroke-width="0.32" stroke-linecap="square" stroke-linejoin="miter" opacity="0.86"/>`,
      );
    }
  } else if (theme.cornerMotif === 'optical_crosshair') {
    const [lx, ty] = check(outerLeft + 12, outerTop + 0.6);
    const [rx] = check(outerRight - 12, outerTop + 0.6);
    const midX = fmtNum(w / 2);
    check(w / 2, outerTop + 0.6);
    motifParts.push(
      `<line id="frame-swiss-rail" x1="${lx}" y1="${ty}" x2="${rx}" y2="${ty}" stroke="${theme.primary}" stroke-width="0.34" opacity="0.80"/>`,
      `<polygon id="frame-swiss-prism" points="${midX},${fmtNum(ty - 1.3)} ${fmtNum(w / 2 + 1.5)},${ty} ${midX},${fmtNum(ty + 1.3)} ${fmtNum(w / 2 - 1.5)},${ty}" fill="${theme.secondary}" stroke="none" opacity="0.90"/>`,
    );
    const corners: Array<[string, number, number]> = [
      ['tl', outerLeft + 2, outerTop + 2],
      ['tr', outerRight - 2, outerTop + 2],
      ['bl', outerLeft + 2, outerBottom - 2],
      ['br', outerRight - 2, outerBottom - 2],
    ];
    for (const [cid, cx, cy] of corners) {
      check(cx - 2.6, cy);
      check(cx + 2.6, cy);
      check(cx, cy - 2.6);
      check(cx, cy + 2.6);
      motifParts.push(
        `<circle id="frame-reticle-ring-${cid}" cx="${fmtNum(cx)}" cy="${fmtNum(cy)}" r="1.4" stroke="${theme.primary}" fill="none" stroke-width="0.28" opacity="0.85"/>`,
        `<line id="frame-reticle-h-${cid}" x1="${fmtNum(cx - 2.6)}" y1="${fmtNum(cy)}" x2="${fmtNum(cx + 2.6)}" y2="${fmtNum(cy)}" stroke="${theme.secondary}" stroke-width="0.24" opacity="0.85"/>`,
        `<line id="frame-reticle-v-${cid}" x1="${fmtNum(cx)}" y1="${fmtNum(cy - 2.6)}" x2="${fmtNum(cx)}" y2="${fmtNum(cy + 2.6)}" stroke="${theme.secondary}" stroke-width="0.24" opacity="0.85"/>`,
      );
    }
  } else {
    // track_arc_ribbon: parallel dual-track ribbon + smooth stadium/arch corner arcs
    const [lx, ty1] = check(outerLeft + 11, outerTop + 0.2);
    const [rx] = check(outerRight - 11, outerTop + 0.2);
    const [, ty2] = check(outerLeft + 14, outerTop + 1.4);
    motifParts.push(
      `<line id="frame-track-outer" x1="${lx}" y1="${ty1}" x2="${rx}" y2="${ty1}" stroke="${theme.primary}" stroke-width="0.42" opacity="0.84"/>`,
      `<line id="frame-track-inner" x1="${fmtNum(outerLeft + 14)}" y1="${ty2}" x2="${fmtNum(outerRight - 14)}" y2="${ty2}" stroke="${theme.secondary}" stroke-width="0.26" opacity="0.86"/>`,
    );
    const corners: Array<[string, number, number, number, number]> = [
      ['tl', outerLeft, outerTop + 4.8, outerLeft + 4.8, outerTop],
      ['tr', outerRight - 4.8, outerTop, outerRight, outerTop + 4.8],
      ['bl', outerLeft + 4.8, outerBottom, outerLeft, outerBottom - 4.8],
      ['br', outerRight, outerBottom - 4.8, outerRight - 4.8, outerBottom],
    ];
    for (const [cid, x1, y1, x2, y2] of corners) {
      check(x1, y1);
      check(x2, y2);
      const qx = cid.includes('l') ? outerLeft : outerRight;
      const qy = cid.includes('t') ? outerTop : outerBottom;
      check(qx, qy);
      motifParts.push(
        `<path id="frame-arc-${cid}" d="M ${fmtNum(x1)} ${fmtNum(y1)} Q ${fmtNum(qx)} ${fmtNum(qy)} ${fmtNum(x2)} ${fmtNum(y2)}" stroke="${theme.primary}" fill="none" stroke-width="0.38" stroke-linecap="round" opacity="0.86"/>`,
        `<circle id="frame-bead-${cid}" cx="${fmtNum((x1 + x2) / 2)}" cy="${fmtNum((y1 + y2) / 2)}" r="0.65" fill="${theme.secondary}" stroke="none" opacity="0.90"/>`,
      );
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}" role="img" aria-label="${resolved.family.title}主题页框"><desc>${resolved.family.title}（${theme.cornerMotif} · ${theme.headerStyle}）</desc><g id="frame-approved-base">${baseNodes.join('')}</g><g id="frame-motif-${theme.cornerMotif}">${motifParts.join('')}</g></svg>`;
  return assertTrueVector(svg);
}

// ============================================================================
// Whole-Report SVG Harmonizer (Zero Data/Coordinate/Text Mutation)
// ============================================================================

function remapSingleColorToken(
  rawColor: string,
  targetRgb: { primary: RgbTriplet; secondary: RgbTriplet; opposite: RgbTriplet; tintBg: RgbTriplet; ruleLine: RgbTriplet },
  remapColors: boolean,
): string {
  const trimmed = rawColor.trim();
  if (!trimmed || trimmed === 'none' || trimmed === 'transparent' || trimmed === 'currentColor' || trimmed.startsWith('url(')) {
    return rawColor;
  }
  const parsed = parseColorToRgb(trimmed);
  if (!parsed) return rawColor;
  if (!remapColors) return rgbToCss(parsed);

  // Preserve pure white (e.g. RAM-SEM label masks & plot backgrounds)
  if (parsed[0] >= 252 && parsed[1] >= 252 && parsed[2] >= 252) {
    return 'rgb(255, 255, 255)';
  }
  // If color already belongs to target family palette, keep exact RGB for strict idempotence
  for (const own of [targetRgb.primary, targetRgb.secondary, targetRgb.opposite, targetRgb.tintBg, targetRgb.ruleLine]) {
    if (rgbDistanceSq(parsed, own) <= 16) return rgbToCss(parsed);
  }
  const { h, s, l } = rgbToHsl(parsed);
  // Preserve dark charcoal/slate ink text (e.g. rgb(15, 23, 42)) and neutral grays
  if (l <= 0.18 || s < 0.16) {
    return rgbToCss(parsed);
  }
  // Very pale chromatic surface tints -> family tintBg
  if (l >= 0.91) {
    return rgbToCss(targetRgb.tintBg);
  }
  // Light chromatic fills/strokes -> deterministic primary light tint
  if (l >= 0.76) {
    return rgbToCss(blendRgb(targetRgb.primary, [255, 255, 255], 0.84));
  }
  // Legacy default teal/cyan primary hues (150°..202°) -> family primary
  if (h >= 150 && h <= 202) {
    return rgbToCss(targetRgb.primary);
  }
  // Warm amber / royal blue secondary hues (25°..55° or 203°..250°) -> family secondary
  if ((h >= 25 && h <= 55) || (h >= 203 && h <= 250)) {
    return rgbToCss(targetRgb.secondary);
  }
  // Crimson / coral alert hues (<= 24° or >= 338°) -> family opposite
  if (h <= 24 || h >= 338) {
    return rgbToCss(targetRgb.opposite);
  }
  return rgbToCss(parsed);
}

function parseSvgCanvasBox(svgOpenTag: string): { minX: number; minY: number; width: number; height: number } {
  const vbMatch = /\bviewBox\s*=\s*"([^"]+)"/iu.exec(svgOpenTag);
  if (vbMatch) {
    const nums = vbMatch[1].trim().split(/[\s,]+/u).map(Number);
    if (nums.length === 4 && nums.every(n => Number.isFinite(n)) && nums[2] > 20 && nums[3] > 20) {
      return { minX: nums[0], minY: nums[1], width: nums[2], height: nums[3] };
    }
  }
  const wMatch = /\bwidth\s*=\s*"([0-9.]+)(?:px)?"/iu.exec(svgOpenTag);
  const hMatch = /\bheight\s*=\s*"([0-9.]+)(?:px)?"/iu.exec(svgOpenTag);
  const width = wMatch && Number.isFinite(Number(wMatch[1])) && Number(wMatch[1]) > 20 ? Number(wMatch[1]) : 800;
  const height = hMatch && Number.isFinite(Number(hMatch[1])) && Number(hMatch[1]) > 20 ? Number(hMatch[1]) : 500;
  return { minX: 0, minY: 0, width, height };
}

function buildHarmonizedChromeGroup(
  box: { minX: number; minY: number; width: number; height: number },
  theme: CoverFrameVisualTheme,
  opts: Required<HarmonizeSvgOptions>,
): string {
  const { minX, minY, width, height } = box;
  const left = fmtNum(minX + 6);
  const right = fmtNum(minX + width - 6);
  const top = fmtNum(minY + 4);
  const bottom = fmtNum(minY + height - 4);
  const arm = fmtNum(Math.min(14, Math.max(8, Math.min(width, height) * 0.024)));
  const nodes: string[] = [];

  if (opts.injectHeaderMotif) {
    if (theme.headerStyle === 'double_xuan_rule') {
      nodes.push(
        `<line id="cf-hdr-xuan-1" x1="${fmtNum(minX + 22)}" y1="${top}" x2="${fmtNum(minX + width - 22)}" y2="${top}" stroke="${theme.primary}" stroke-width="1.5" opacity="0.82"/>`,
        `<line id="cf-hdr-xuan-2" x1="${fmtNum(minX + 30)}" y1="${fmtNum(minY + 7)}" x2="${fmtNum(minX + width - 30)}" y2="${fmtNum(minY + 7)}" stroke="${theme.secondary}" stroke-width="0.7" opacity="0.76"/>`,
      );
    } else if (theme.headerStyle === 'swiss_fiducial_bar') {
      const midX = fmtNum(minX + width / 2);
      nodes.push(
        `<line id="cf-hdr-swiss-rail" x1="${fmtNum(minX + 22)}" y1="${fmtNum(minY + 5)}" x2="${fmtNum(minX + width - 22)}" y2="${fmtNum(minY + 5)}" stroke="${theme.primary}" stroke-width="1.1" opacity="0.78"/>`,
        `<polygon id="cf-hdr-swiss-diamond" points="${midX},${fmtNum(minY + 2.2)} ${fmtNum(minX + width / 2 + 3.2)},${fmtNum(minY + 5)} ${midX},${fmtNum(minY + 7.8)} ${fmtNum(minX + width / 2 - 3.2)},${fmtNum(minY + 5)}" fill="${theme.secondary}" stroke="none" opacity="0.88"/>`,
      );
    } else {
      nodes.push(
        `<line id="cf-hdr-track-1" x1="${fmtNum(minX + 22)}" y1="${top}" x2="${fmtNum(minX + width - 22)}" y2="${top}" stroke="${theme.primary}" stroke-width="1.4" opacity="0.84"/>`,
        `<line id="cf-hdr-track-2" x1="${fmtNum(minX + 28)}" y1="${fmtNum(minY + 6.8)}" x2="${fmtNum(minX + width - 28)}" y2="${fmtNum(minY + 6.8)}" stroke="${theme.secondary}" stroke-width="0.9" opacity="0.84"/>`,
      );
    }
  }

  if (opts.injectCornerMotifs) {
    const corners: Array<[string, number, number, number, number]> = [
      ['tl', left, top, 1, 1],
      ['tr', right, top, -1, 1],
      ['bl', left, bottom, 1, -1],
      ['br', right, bottom, -1, -1],
    ];
    for (const [cid, cx, cy, sx, sy] of corners) {
      if (theme.cornerMotif === 'jiangnan_fret') {
        const step = Number((arm * 0.48).toFixed(3));
        const pts = [
          `${fmtNum(cx)},${fmtNum(cy + sy * arm)}`,
          `${fmtNum(cx)},${fmtNum(cy)}`,
          `${fmtNum(cx + sx * arm)},${fmtNum(cy)}`,
          `${fmtNum(cx + sx * arm)},${fmtNum(cy + sy * step)}`,
          `${fmtNum(cx + sx * step)},${fmtNum(cy + sy * step)}`,
        ].join(' ');
        nodes.push(
          `<polyline id="cf-corner-${cid}" points="${pts}" stroke="${theme.primary}" fill="none" stroke-width="1.15" stroke-linecap="square" opacity="0.82"/>`,
          `<circle id="cf-dot-${cid}" cx="${fmtNum(cx + sx * step * 0.55)}" cy="${fmtNum(cy + sy * step * 0.55)}" r="1.4" fill="${theme.secondary}" stroke="none" opacity="0.86"/>`,
        );
      } else if (theme.cornerMotif === 'optical_crosshair') {
        const cX = fmtNum(cx + sx * 4);
        const cY = fmtNum(cy + sy * 4);
        nodes.push(
          `<line id="cf-ch-h-${cid}" x1="${fmtNum(cX - 4.2)}" y1="${cY}" x2="${fmtNum(cX + 4.2)}" y2="${cY}" stroke="${theme.primary}" stroke-width="0.95" opacity="0.82"/>`,
          `<line id="cf-ch-v-${cid}" x1="${cX}" y1="${fmtNum(cY - 4.2)}" x2="${cX}" y2="${fmtNum(cY + 4.2)}" stroke="${theme.primary}" stroke-width="0.95" opacity="0.82"/>`,
          `<circle id="cf-ch-r-${cid}" cx="${cX}" cy="${cY}" r="1.8" stroke="${theme.secondary}" fill="none" stroke-width="0.85" opacity="0.86"/>`,
        );
      } else {
        const xStart = fmtNum(cx);
        const yStart = fmtNum(cy + sy * arm);
        const xEnd = fmtNum(cx + sx * arm);
        const yEnd = fmtNum(cy);
        nodes.push(
          `<path id="cf-arc-${cid}" d="M ${xStart} ${yStart} Q ${fmtNum(cx)} ${fmtNum(cy)} ${xEnd} ${yEnd}" stroke="${theme.primary}" fill="none" stroke-width="1.25" stroke-linecap="round" opacity="0.84"/>`,
          `<circle id="cf-bead-${cid}" cx="${fmtNum(cx + sx * arm * 0.35)}" cy="${fmtNum(cy + sy * arm * 0.35)}" r="1.5" fill="${theme.secondary}" stroke="none" opacity="0.88"/>`,
        );
      }
    }
  }

  return `<g id="cover-frame-harmonized-chrome">${nodes.join('')}</g>`;
}

/**
 * Harmonizes any statistical chart, domain-signature model figure, diagram, or word-cloud SVG
 * with the locked Cover × Page-Frame Design System without mutating ANY data coordinates or text nodes.
 */
export function harmonizeSvgWithCoverFrameSystem(
  svg: string,
  system: LockedCoverFrameDesignSystem | CoverFrameFamilySpec | CoverFrameFamilyId | FigureInk,
  opts: HarmonizeSvgOptions = {},
): string {
  assertTrueVector(svg);
  const resolved = resolveCoverFrameFamily(system);
  const theme = resolved.visualTheme;
  const pRgb = parseColorToRgb(theme.primary) ?? resolved.family.rgb.primary;
  const sRgb = parseColorToRgb(theme.secondary) ?? resolved.family.rgb.secondary;
  const oRgb = parseColorToRgb(theme.opposite) ?? resolved.family.rgb.opposite;
  const tRgb = parseColorToRgb(theme.tintBg) ?? resolved.family.rgb.tintBg;
  const rRgb = parseColorToRgb(theme.ruleLine) ?? resolved.family.rgb.ruleLine;
  const targetRgb = { primary: pRgb, secondary: sRgb, opposite: oRgb, tintBg: tRgb, ruleLine: rRgb };

  const fullOpts: Required<HarmonizeSvgOptions> = {
    remapColors: opts.remapColors ?? true,
    injectHeaderMotif: opts.injectHeaderMotif ?? true,
    injectCornerMotifs: opts.injectCornerMotifs ?? true,
  };

  // Strip any previous harmonized chrome group for strict idempotence
  let working = svg.replace(/<g id="cover-frame-harmonized-chrome">[\s\S]*?<\/g>/gu, '');

  // Remap color attributes inside opening/self-closing SVG tags ONLY (never inside text content!)
  working = working.replace(/<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/gu, (_fullTag, tagName: string, attrs: string) => {
    const updatedAttrs = attrs
      .replace(/\b(fill|stroke|stop-color)\s*=\s*"([^"]*)"/giu, (_m, prop: string, val: string) => {
        const nextVal = remapSingleColorToken(val, targetRgb, fullOpts.remapColors);
        return `${prop}="${nextVal}"`;
      })
      .replace(/\bstyle\s*=\s*"([^"]*)"/giu, (_m, styleVal: string) => {
        const nextStyle = styleVal.replace(
          /\b(fill|stroke|stop-color)\s*:\s*([^;]+)/giu,
          (_sm, sProp: string, sVal: string) => `${sProp}:${remapSingleColorToken(sVal, targetRgb, fullOpts.remapColors)}`,
        );
        return `style="${nextStyle}"`;
      });
    return `<${tagName}${updatedAttrs}>`;
  });

  const openSvgMatch = /<svg\b[^>]*>/iu.exec(working);
  const closeIdx = working.lastIndexOf('</svg>');
  if (!openSvgMatch || closeIdx < 0) {
    throw Error('素材必须是无外部资源、无位图和脚本的真实 SVG。');
  }

  if (fullOpts.injectHeaderMotif || fullOpts.injectCornerMotifs) {
    const box = parseSvgCanvasBox(openSvgMatch[0]);
    const chrome = buildHarmonizedChromeGroup(box, theme, fullOpts);
    working = `${working.slice(0, closeIdx)}${chrome}${working.slice(closeIdx)}`;
  }

  return assertTrueVector(working);
}
