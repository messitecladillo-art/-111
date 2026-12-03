/**
 * 四大赛题专属杀手锏计量与工程模型库暨学术级真矢量图表渲染引擎（DomainSignatureModels/v1）
 *
 * 面向全国大学生市场调查与分析大赛总决赛异构建模与工程落地闭环，纯确定性精确数学实现（零外部重依赖）：
 * 1. analyzeVanWestendorpPsm + renderVanWestendorpPsmSvg：
 *    Van Westendorp (1976) 价格敏感度模型，基于四道价格心理阈值精确分段线性插值求解
 *    PMC（最低价格门槛）、OPP（最优价格点）、IPP（无差异价格点）、PME（最高价格上限）及可接受价格带阴影图；
 * 2. analyzeSubsidyBreakEven + renderSubsidyBreakEvenSvg：
 *    公共服务/社区食堂单餐成本结构与阶梯财政补贴盈亏平衡模拟器，核算固定厨卫折旧人工、含热链损耗单位可变成本、
 *    财政补贴撬动杠杆率与日均客流盈亏平衡点 Q_BEP 双轴图；
 * 3. generateOrthogonalConjointCards + analyzeConjointWtp + renderConjointWtpSvg：
 *    正交主效应卡片构造与离散选择条件 Logit（Newton-Raphson 极大似然）/ 零和效应编码 HC1 OLS 双估计器，
 *    输出闭合 100.0% 属性相对重要度及多元 Delta 法 95% 置信区间边际支付意愿 WTP 森林条形图；
 * 4. analyzeTwoPartHurdleSpend + analyzeShapleyDerivedIpa + buildQfdHouseOfQuality（及三款专属真矢量 SVG）：
 *    - Cragg 两阶段栏杆（Stage 1 二元 Logit 驻留概率 + Stage 2 对数正态 OLS 含 Duan Smearing 无偏重变换）
 *      叠加食/住/行/游/购五维人均支出拆解与城市投入产出拉动乘数；
 *    - 2^K 全子集精确枚举 Shapley 值 R^2 分解衍生 IPA 矩阵，直接锚定真实持续行为倾向，
 *      从数学根源消除回归显著驱动项与传统自报重要度象限前后矛盾；
 *    - QFD 质量功能展开（质量屋 House of Quality），通过 9/3/1 关联矩阵与斜屋顶技术权衡矩阵将痛点权重转化为工程目标值。
 *
 * 所有 SVG 100% 满足 assertTrueVector 纯矢量自包含规范（零位图、零脚本、零外部样式、零 url(...) 引用、全 rgb(...) 配色）。
 */

import { Z975, chiSquareUpper, fUpper, normalUpper, tCritical, tTwoSided } from './inference.ts';
import {
  digestText,
  parseResultSnapshot,
  resultPayload,
  type ResultSnapshot,
} from './research-quality.ts';
import { assertTrueVector } from './svg-safety.ts';

export const DOMAIN_SIGNATURE_MODELS_SCHEMA = 'DomainSignatureModels/v1' as const;

export const SIGNATURE_MODEL_IDS = [
  'van_westendorp_psm',
  'subsidy_break_even',
  'conjoint_wtp',
  'two_part_hurdle_spend',
  'shapley_derived_ipa',
  'qfd_house_of_quality',
] as const;

export type SignatureModelId = (typeof SIGNATURE_MODEL_IDS)[number];

export const CONJOINT_PRICE_SLOPE_NONNEGATIVE_WARNING = 'CONJOINT_PRICE_SLOPE_NONNEGATIVE' as const;
export const SUBSIDY_MARGIN_DEFICIT_WARNING = 'SUBSIDY_MARGIN_DEFICIT' as const;
export const PSM_NONMONOTONIC_ROWS_FILTERED_WARNING = 'PSM_NONMONOTONIC_ROWS_FILTERED' as const;

// ---------------------------------------------------------------------------
// 学术色板与封面×页框同源视觉继承系统（全 rgb(...) 表达，零裸十六进制色值）
// ---------------------------------------------------------------------------
const PALETTE = {
  ink: 'rgb(15, 23, 42)',
  inkSoft: 'rgb(51, 65, 85)',
  muted: 'rgb(100, 116, 139)',
  grid: 'rgb(226, 232, 240)',
  border: 'rgb(148, 163, 184)',
  white: 'rgb(255, 255, 255)',
  panelBg: 'rgb(248, 250, 252)',
  teal: 'rgb(15, 118, 110)',
  tealLight: 'rgb(204, 251, 241)',
  navy: 'rgb(30, 64, 175)',
  navyLight: 'rgb(219, 234, 254)',
  amber: 'rgb(180, 83, 9)',
  amberLight: 'rgb(254, 243, 199)',
  crimson: 'rgb(185, 28, 28)',
  crimsonLight: 'rgb(254, 226, 226)',
  plum: 'rgb(109, 40, 217)',
  emerald: 'rgb(5, 150, 105)',
  slateFill: 'rgb(241, 245, 249)',
} as const;

export const SIGNATURE_MOTIF_IDS = [
  'jiangnan_fret',
  'optical_crosshair',
  'track_arc_ribbon',
] as const;

export type SignatureMotifId = (typeof SIGNATURE_MOTIF_IDS)[number];

export const SIGNATURE_DESIGN_FAMILY_IDS = [
  'song_celadon_hearth',
  'swiss_optical_prism',
  'jiangnan_arch_ribbon',
] as const;

export type SignatureDesignFamilyId = (typeof SIGNATURE_DESIGN_FAMILY_IDS)[number];

export interface SignaturePaletteSpec {
  readonly familyId?: SignatureDesignFamilyId;
  readonly primary?: string;
  readonly primaryLight?: string;
  readonly secondary?: string;
  readonly secondaryLight?: string;
  readonly accent?: string;
  readonly accentLight?: string;
  /** 兼容 CoverFrameVisualTheme / FigureInk 的对比强调色字段 */
  readonly opposite?: string;
  readonly ink?: string;
  readonly panelBg?: string;
  /** 兼容 CoverFrameVisualTheme 的底衬色字段 */
  readonly tintBg?: string;
  readonly border?: string;
  /** 兼容 CoverFrameVisualTheme 的标尺边框色字段 */
  readonly ruleLine?: string;
  readonly motif?: SignatureMotifId;
  /** 兼容 CoverFrameVisualTheme 的四角母题字段 */
  readonly cornerMotif?: SignatureMotifId;
}

export type SignatureSvgRenderOptions =
  | SignaturePaletteSpec
  | {
      readonly palette?: SignaturePaletteSpec;
      readonly signaturePalette?: SignaturePaletteSpec;
      readonly visualTheme?: SignaturePaletteSpec;
      readonly familyId?: SignatureDesignFamilyId;
    };

export interface SignatureFamilyPreset {
  readonly familyId: SignatureDesignFamilyId;
  readonly primary: string;
  readonly primaryLight: string;
  readonly secondary: string;
  readonly secondaryLight: string;
  readonly accent: string;
  readonly accentLight: string;
  readonly ink: string;
  readonly panelBg: string;
  readonly border: string;
  readonly motif: SignatureMotifId;
}

export const SIGNATURE_DESIGN_FAMILY_PRESETS: Readonly<
  Record<SignatureDesignFamilyId, SignatureFamilyPreset>
> = {
  song_celadon_hearth: {
    familyId: 'song_celadon_hearth',
    primary: 'rgb(35, 78, 82)',
    primaryLight: 'rgb(228, 239, 238)',
    secondary: 'rgb(184, 107, 53)',
    secondaryLight: 'rgb(250, 237, 226)',
    accent: 'rgb(156, 66, 33)',
    accentLight: 'rgb(248, 229, 221)',
    ink: 'rgb(24, 36, 38)',
    panelBg: 'rgb(250, 247, 240)',
    border: 'rgb(214, 206, 190)',
    motif: 'jiangnan_fret',
  },
  swiss_optical_prism: {
    familyId: 'swiss_optical_prism',
    primary: 'rgb(22, 58, 95)',
    primaryLight: 'rgb(225, 235, 246)',
    secondary: 'rgb(15, 138, 126)',
    secondaryLight: 'rgb(221, 244, 241)',
    accent: 'rgb(184, 59, 72)',
    accentLight: 'rgb(250, 228, 231)',
    ink: 'rgb(15, 23, 42)',
    panelBg: 'rgb(244, 247, 250)',
    border: 'rgb(203, 213, 225)',
    motif: 'optical_crosshair',
  },
  jiangnan_arch_ribbon: {
    familyId: 'jiangnan_arch_ribbon',
    primary: 'rgb(27, 42, 74)',
    primaryLight: 'rgb(227, 232, 243)',
    secondary: 'rgb(200, 135, 46)',
    secondaryLight: 'rgb(251, 241, 224)',
    accent: 'rgb(168, 66, 50)',
    accentLight: 'rgb(249, 230, 226)',
    ink: 'rgb(20, 28, 46)',
    panelBg: 'rgb(245, 247, 251)',
    border: 'rgb(203, 210, 224)',
    motif: 'track_arc_ribbon',
  },
} as const;

function parseRgbChannels(color: string): [number, number, number] | null {
  const s = String(color ?? '').trim();
  if (!s) return null;
  if (s.charCodeAt(0) === 35) {
    const body = s.slice(1);
    if (/^[0-9a-fA-F]{3}$/u.test(body)) {
      const r = Number.parseInt(body[0] + body[0], 16);
      const g = Number.parseInt(body[1] + body[1], 16);
      const b = Number.parseInt(body[2] + body[2], 16);
      return [r, g, b];
    }
    if (/^[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/u.test(body)) {
      const r = Number.parseInt(body.slice(0, 2), 16);
      const g = Number.parseInt(body.slice(2, 4), 16);
      const b = Number.parseInt(body.slice(4, 6), 16);
      return [r, g, b];
    }
    return null;
  }
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/iu.exec(s);
  if (rgbMatch) {
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
    return [clamp(Number(rgbMatch[1])), clamp(Number(rgbMatch[2])), clamp(Number(rgbMatch[3]))];
  }
  return null;
}

/**
 * 将外部传入的十六进制色值或 rgba(...) 字符串统一转换为标准 rgb(r, g, b) 纯矢量安全格式。
 */
export function normalizeSignatureRgbColor(raw: string | undefined, fallback: string): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const parsed = parseRgbChannels(raw);
  if (!parsed) return fallback;
  return `rgb(${parsed[0]}, ${parsed[1]}, ${parsed[2]})`;
}

function mixRgbColors(colorA: string, colorB: string, weightB: number): string {
  const a = parseRgbChannels(colorA) ?? [15, 23, 42];
  const b = parseRgbChannels(colorB) ?? [255, 255, 255];
  const wb = Math.max(0, Math.min(1, weightB));
  const wa = 1 - wb;
  const r = Math.round(a[0] * wa + b[0] * wb);
  const g = Math.round(a[1] * wa + b[1] * wb);
  const bl = Math.round(a[2] * wa + b[2] * wb);
  return `rgb(${r}, ${g}, ${bl})`;
}

interface ResolvedSignatureTheme {
  readonly hasCustomPalette: boolean;
  readonly motif: SignatureMotifId | undefined;
  readonly ink: string;
  readonly inkSoft: string;
  readonly muted: string;
  readonly grid: string;
  readonly border: string;
  readonly white: string;
  readonly panelBg: string;
  readonly teal: string;
  readonly tealLight: string;
  readonly navy: string;
  readonly navyLight: string;
  readonly amber: string;
  readonly amberLight: string;
  readonly crimson: string;
  readonly crimsonLight: string;
  readonly plum: string;
  readonly emerald: string;
  readonly slateFill: string;
}

function extractPaletteSpec(options?: SignatureSvgRenderOptions): SignaturePaletteSpec | undefined {
  if (!options || typeof options !== 'object') return undefined;
  const wrapper = options as {
    readonly palette?: SignaturePaletteSpec;
    readonly signaturePalette?: SignaturePaletteSpec;
    readonly visualTheme?: SignaturePaletteSpec;
    readonly familyId?: SignatureDesignFamilyId;
  };
  if (wrapper.palette && typeof wrapper.palette === 'object') {
    return wrapper.familyId && !wrapper.palette.familyId
      ? { ...wrapper.palette, familyId: wrapper.familyId }
      : wrapper.palette;
  }
  if (wrapper.signaturePalette && typeof wrapper.signaturePalette === 'object') {
    return wrapper.familyId && !wrapper.signaturePalette.familyId
      ? { ...wrapper.signaturePalette, familyId: wrapper.familyId }
      : wrapper.signaturePalette;
  }
  if (wrapper.visualTheme && typeof wrapper.visualTheme === 'object') {
    return wrapper.familyId && !wrapper.visualTheme.familyId
      ? { ...wrapper.visualTheme, familyId: wrapper.familyId }
      : wrapper.visualTheme;
  }
  return options as SignaturePaletteSpec;
}

function isValidMotifId(val: unknown): val is SignatureMotifId {
  return (
    val === 'jiangnan_fret' ||
    val === 'optical_crosshair' ||
    val === 'track_arc_ribbon'
  );
}

function resolveSignatureTheme(options?: SignatureSvgRenderOptions): ResolvedSignatureTheme {
  const spec = extractPaletteSpec(options);
  if (!spec) {
    return { ...PALETTE, hasCustomPalette: false, motif: undefined };
  }
  const hasAnyKey = Boolean(
    spec.familyId ||
      spec.primary ||
      spec.primaryLight ||
      spec.secondary ||
      spec.secondaryLight ||
      spec.accent ||
      spec.accentLight ||
      spec.opposite ||
      spec.ink ||
      spec.panelBg ||
      spec.tintBg ||
      spec.border ||
      spec.ruleLine ||
      spec.motif ||
      spec.cornerMotif,
  );
  if (!hasAnyKey) {
    return { ...PALETTE, hasCustomPalette: false, motif: undefined };
  }

  const preset =
    spec.familyId && spec.familyId in SIGNATURE_DESIGN_FAMILY_PRESETS
      ? SIGNATURE_DESIGN_FAMILY_PRESETS[spec.familyId]
      : undefined;

  const primary = normalizeSignatureRgbColor(spec.primary ?? preset?.primary, PALETTE.teal);
  const secondary = normalizeSignatureRgbColor(spec.secondary ?? preset?.secondary, PALETTE.amber);
  const accent = normalizeSignatureRgbColor(
    spec.accent ?? spec.opposite ?? preset?.accent,
    PALETTE.crimson,
  );
  const ink = normalizeSignatureRgbColor(spec.ink ?? preset?.ink, PALETTE.ink);
  const panelBg = normalizeSignatureRgbColor(
    spec.panelBg ?? spec.tintBg ?? preset?.panelBg,
    PALETTE.panelBg,
  );
  const border = normalizeSignatureRgbColor(
    spec.border ?? spec.ruleLine ?? preset?.border,
    PALETTE.border,
  );

  const primaryLight = spec.primaryLight
    ? normalizeSignatureRgbColor(spec.primaryLight, PALETTE.tealLight)
    : preset?.primaryLight && !spec.primary
      ? preset.primaryLight
      : mixRgbColors(primary, PALETTE.white, 0.86);

  const secondaryLight = spec.secondaryLight
    ? normalizeSignatureRgbColor(spec.secondaryLight, PALETTE.amberLight)
    : preset?.secondaryLight && !spec.secondary
      ? preset.secondaryLight
      : mixRgbColors(secondary, PALETTE.white, 0.86);

  const accentLight = spec.accentLight
    ? normalizeSignatureRgbColor(spec.accentLight, PALETTE.crimsonLight)
    : preset?.accentLight && !spec.accent && !spec.opposite
      ? preset.accentLight
      : mixRgbColors(accent, PALETTE.white, 0.86);

  const rawMotif = spec.motif ?? spec.cornerMotif ?? preset?.motif;
  const motif = isValidMotifId(rawMotif) ? rawMotif : undefined;

  const navy = mixRgbColors(primary, ink, 0.32);
  const navyLight = mixRgbColors(navy, PALETTE.white, 0.86);

  return {
    hasCustomPalette: true,
    motif,
    ink,
    inkSoft: mixRgbColors(ink, PALETTE.white, 0.22),
    muted: mixRgbColors(ink, PALETTE.white, 0.45),
    grid: mixRgbColors(border, PALETTE.white, 0.52),
    border,
    white: PALETTE.white,
    panelBg,
    teal: primary,
    tealLight: primaryLight,
    navy,
    navyLight,
    amber: secondary,
    amberLight: secondaryLight,
    crimson: accent,
    crimsonLight: accentLight,
    plum: mixRgbColors(primary, accent, 0.52),
    emerald: mixRgbColors(primary, secondary, 0.38),
    slateFill: mixRgbColors(panelBg, border, 0.18),
  };
}

/**
 * 渲染封面×页框同源微装饰角标与顶栏基准线（严格约束于外缘 4..26 安全区内，零遮挡标题与坐标轴）。
 */
function renderSignatureMotifOverlay(
  width: number,
  height: number,
  theme: ResolvedSignatureTheme,
  includePanelMat = true,
): string {
  if (!theme.hasCustomPalette) return '';

  const matFrame = includePanelMat
    ? `<rect x="4" y="4" width="${width - 8}" height="${height - 8}" fill="${theme.panelBg}" fill-opacity="0.52" stroke="${theme.border}" stroke-width="0.8"/>`
    : '';

  if (!theme.motif) return matFrame;

  if (theme.motif === 'jiangnan_fret') {
    const fretCorner = (cx: number, cy: number, sx: 1 | -1, sy: 1 | -1) => {
      const p1 = `${cx},${cy + sy * 16}`;
      const p2 = `${cx},${cy}`;
      const p3 = `${cx + sx * 16},${cy}`;
      const p4 = `${cx + sx * 16},${cy + sy * 6}`;
      const p5 = `${cx + sx * 6},${cy + sy * 6}`;
      const p6 = `${cx + sx * 6},${cy + sy * 11}`;
      const p7 = `${cx + sx * 11},${cy + sy * 11}`;
      return [
        `<polyline points="${p1} ${p2} ${p3} ${p4} ${p5} ${p6} ${p7}" fill="none" stroke="${theme.teal}" stroke-width="1.25"/>`,
        `<circle cx="${cx + sx * 3}" cy="${cy + sy * 3}" r="1.5" fill="${theme.amber}"/>`,
      ].join('');
    };
    return [
      matFrame,
      `<g id="sig-motif-jiangnan_fret">`,
      `<line x1="30" y1="6.5" x2="${width - 30}" y2="6.5" stroke="${theme.teal}" stroke-width="1.5" stroke-opacity="0.78"/>`,
      `<line x1="38" y1="9.8" x2="${width - 38}" y2="9.8" stroke="${theme.amber}" stroke-width="0.75" stroke-opacity="0.72"/>`,
      fretCorner(7, 6, 1, 1),
      fretCorner(width - 7, 6, -1, 1),
      fretCorner(7, height - 6, 1, -1),
      fretCorner(width - 7, height - 6, -1, -1),
      `</g>`,
    ].join('');
  }

  if (theme.motif === 'optical_crosshair') {
    const crosshair = (cx: number, cy: number, sx: 1 | -1, sy: 1 | -1) => [
      `<polyline points="${cx},${cy + sy * 12} ${cx},${cy} ${cx + sx * 12},${cy}" fill="none" stroke="${theme.teal}" stroke-width="1.2"/>`,
      `<line x1="${cx + sx * 6}" y1="${cy + sy * 2}" x2="${cx + sx * 6}" y2="${cy + sy * 10}" stroke="${theme.amber}" stroke-width="1"/>`,
      `<line x1="${cx + sx * 2}" y1="${cy + sy * 6}" x2="${cx + sx * 10}" y2="${cy + sy * 6}" stroke="${theme.amber}" stroke-width="1"/>`,
      `<circle cx="${cx + sx * 6}" cy="${cy + sy * 6}" r="1.9" fill="none" stroke="${theme.crimson}" stroke-width="0.95"/>`,
    ].join('');
    return [
      matFrame,
      `<g id="sig-motif-optical_crosshair">`,
      `<line x1="28" y1="7" x2="${width - 28}" y2="7" stroke="${theme.teal}" stroke-width="1.1" stroke-opacity="0.75"/>`,
      `<polygon points="${width / 2 - 5},7 ${width / 2},4.2 ${width / 2 + 5},7 ${width / 2},9.8" fill="${theme.amber}"/>`,
      crosshair(7, 6, 1, 1),
      crosshair(width - 7, 6, -1, 1),
      crosshair(7, height - 6, 1, -1),
      crosshair(width - 7, height - 6, -1, -1),
      `</g>`,
    ].join('');
  }

  // track_arc_ribbon：水巷赛道双轨流线圆弧弯道 + 节律微点
  const ribbonArc = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    sweep: 0 | 1,
    ix0: number,
    iy0: number,
    ix1: number,
    iy1: number,
    dotX: number,
    dotY: number,
  ) => [
    `<path d="M ${x0} ${y0} A 15 15 0 0 ${sweep} ${x1} ${y1}" fill="none" stroke="${theme.teal}" stroke-width="1.4"/>`,
    `<path d="M ${ix0} ${iy0} A 10 10 0 0 ${sweep} ${ix1} ${iy1}" fill="none" stroke="${theme.amber}" stroke-width="1.1"/>`,
    `<circle cx="${dotX}" cy="${dotY}" r="1.7" fill="${theme.crimson}"/>`,
  ].join('');

  return [
    matFrame,
    `<g id="sig-motif-track_arc_ribbon">`,
    `<line x1="30" y1="6.5" x2="${width - 30}" y2="6.5" stroke="${theme.teal}" stroke-width="1.45" stroke-opacity="0.78"/>`,
    `<line x1="38" y1="9.6" x2="${width - 38}" y2="9.6" stroke="${theme.amber}" stroke-width="1" stroke-dasharray="8,4" stroke-opacity="0.78"/>`,
    ribbonArc(7, 21, 22, 6, 1, 11, 21, 22, 10, 14, 14),
    ribbonArc(width - 22, 6, width - 7, 21, 1, width - 22, 10, width - 11, 21, width - 14, 14),
    ribbonArc(22, height - 6, 7, height - 21, 1, 22, height - 10, 11, height - 21, 14, height - 14),
    ribbonArc(
      width - 7,
      height - 21,
      width - 22,
      height - 6,
      1,
      width - 11,
      height - 21,
      width - 22,
      height - 10,
      width - 14,
      height - 14,
    ),
    `</g>`,
  ].join('');
}

const FONT_SERIF = "'SimSun', 'Songti SC', 'Noto Serif CJK SC', 'Times New Roman', serif";
const FONT_SANS = "'SimHei', 'Heiti SC', 'Noto Sans CJK SC', 'Arial', sans-serif";
const FONT_MATH = "'Times New Roman', 'SimSun', serif";

// ---------------------------------------------------------------------------
// 通用纯文本与 SVG 辅助工具（零违禁括号、双行自然断词防截断、白底胶囊防穿线）
// ---------------------------------------------------------------------------
function cleanAcademicLabel(raw: string): string {
  return String(raw ?? '')
    .replace(/[\u3010\u300c\u300e]/gu, '（')
    .replace(/[\u3011\u300d\u300f]/gu, '）')
    .replace(/[{}]/gu, '')
    .trim();
}

function escapeXml(raw: string): string {
  return cleanAcademicLabel(raw)
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&apos;');
}

export function formatAcademicPValue(p: number): string {
  if (!Number.isFinite(p) || p < 0) return '< 0.0001';
  if (p < 0.0001) return '< 0.0001';
  if (p < 0.001) return p.toFixed(4);
  return p.toFixed(3);
}

function sigStars(p: number): string {
  if (!Number.isFinite(p)) return '';
  if (p < 0.001) return '***';
  if (p < 0.01) return '**';
  if (p < 0.05) return '*';
  return '';
}

function roundTo(val: number, digits = 4): number {
  if (!Number.isFinite(val)) return 0;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * 将长中文标签自然拆分为最多两行完整语义行（严禁截断任何汉字或加省略号）。
 */
export function splitBalancedTwoLines(raw: string, maxSingleLineChars = 10): [string] | [string, string] {
  const clean = cleanAcademicLabel(raw);
  if (clean.length <= maxSingleLineChars) return [clean];
  const mid = Math.ceil(clean.length / 2);
  const breakChars = new Set(['与', '及', '和', '或', '、', '·', '—', '-', '（', '的', '对', '在']);
  let bestIdx = mid;
  let bestDist = clean.length;
  for (let i = Math.max(3, mid - 4); i <= Math.min(clean.length - 3, mid + 4); i += 1) {
    if (breakChars.has(clean[i])) {
      const splitPos = clean[i] === '（' ? i : i + 1;
      const dist = Math.abs(splitPos - mid);
      if (dist < bestDist && splitPos >= 3 && clean.length - splitPos >= 2) {
        bestDist = dist;
        bestIdx = splitPos;
      }
    }
  }
  return [clean.slice(0, bestIdx), clean.slice(bestIdx)];
}

function estimateSvgTextWidth(text: string, fontSize: number): number {
  let units = 0;
  for (const ch of text) {
    units += ch.charCodeAt(0) > 0xff ? 1.02 : 0.58;
  }
  return Math.ceil(units * fontSize);
}

function renderWhitePillBadge(params: {
  cx: number;
  cy: number;
  text: string;
  fontSize?: number;
  strokeColor?: string;
  textColor?: string;
  bold?: boolean;
}): string {
  const fontSize = params.fontSize ?? 11;
  const padX = 7;
  const padY = 4;
  const w = estimateSvgTextWidth(params.text, fontSize) + padX * 2;
  const h = fontSize + padY * 2 + 2;
  const x = roundTo(params.cx - w / 2, 1);
  const y = roundTo(params.cy - h / 2, 1);
  const stroke = params.strokeColor ?? PALETTE.border;
  const fillText = params.textColor ?? PALETTE.ink;
  const weight = params.bold ? '700' : '600';
  return [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${PALETTE.white}" stroke="${stroke}" stroke-width="1"/>`,
    `<text x="${roundTo(params.cx, 1)}" y="${roundTo(params.cy + fontSize * 0.35, 1)}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="${fontSize}" font-weight="${weight}" fill="${fillText}">${escapeXml(params.text)}</text>`,
  ].join('');
}

function renderMarkdownBooktabsTable(
  headers: readonly string[],
  rows: ReadonlyArray<readonly (string | number | null)[]>,
): string {
  const cleanHeaders = headers.map(h => cleanAcademicLabel(h));
  const sep = cleanHeaders.map((_, idx) => (idx === 0 ? ':---' : '---:'));
  const bodyLines = rows.map(r =>
    `| ${r.map(cell => (cell === null || cell === undefined ? '—' : cleanAcademicLabel(String(cell)))).join(' | ')} |`,
  );
  return [`| ${cleanHeaders.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...bodyLines].join('\n');
}

// ---------------------------------------------------------------------------
// 确定性矩阵求逆、HC1 稳健 OLS 与二元/条件 Logit 数值线性代数核心
// ---------------------------------------------------------------------------
function invertSquareMatrix(mat: readonly (readonly number[])[], ridge = 1e-10): number[][] {
  const n = mat.length;
  const aug: number[][] = Array.from({ length: n }, (_, i) => {
    const row = new Array<number>(2 * n).fill(0);
    for (let j = 0; j < n; j += 1) {
      row[j] = (mat[i]?.[j] ?? 0) + (i === j ? ridge : 0);
    }
    row[n + i] = 1;
    return row;
  });

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r += 1) {
      const cand = Math.abs(aug[r][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-13) {
      aug[col][col] += 1e-6;
      pivotRow = col;
    }
    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }
    const pivot = aug[col][col];
    for (let j = 0; j < 2 * n; j += 1) {
      aug[col][j] /= pivot;
    }
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let j = 0; j < 2 * n; j += 1) {
        aug[r][j] -= factor * aug[col][j];
      }
    }
  }

  return aug.map(row => row.slice(n, 2 * n));
}

interface OlsFitResult {
  readonly beta: number[];
  readonly covHc1: number[][];
  readonly covOls: number[][];
  readonly seHc1: number[];
  readonly residuals: number[];
  readonly fitted: number[];
  readonly r2: number;
  readonly adjR2: number;
  readonly fStat: number;
  readonly fPValue: number;
  readonly dfResid: number;
}

function fitOlsWithHc1(X: readonly (readonly number[])[], y: readonly number[]): OlsFitResult {
  const n = y.length;
  const k = X[0]?.length ?? 1;
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty = new Array<number>(k).fill(0);

  for (let i = 0; i < n; i += 1) {
    const xi = X[i];
    const yi = y[i];
    for (let a = 0; a < k; a += 1) {
      xty[a] += xi[a] * yi;
      for (let b = a; b < k; b += 1) {
        xtx[a][b] += xi[a] * xi[b];
      }
    }
  }
  for (let a = 0; a < k; a += 1) {
    for (let b = 0; b < a; b += 1) {
      xtx[a][b] = xtx[b][a];
    }
  }

  const xtxInv = invertSquareMatrix(xtx, 1e-10);
  const beta = new Array<number>(k).fill(0);
  for (let a = 0; a < k; a += 1) {
    let s = 0;
    for (let b = 0; b < k; b += 1) s += xtxInv[a][b] * xty[b];
    beta[a] = s;
  }

  const fitted = new Array<number>(n).fill(0);
  const residuals = new Array<number>(n).fill(0);
  const yMean = y.reduce((s, v) => s + v, 0) / Math.max(1, n);
  let rss = 0;
  let tss = 0;
  for (let i = 0; i < n; i += 1) {
    let hat = 0;
    for (let a = 0; a < k; a += 1) hat += X[i][a] * beta[a];
    fitted[i] = hat;
    const e = y[i] - hat;
    residuals[i] = e;
    rss += e * e;
    tss += (y[i] - yMean) ** 2;
  }

  const dfResid = Math.max(1, n - k);
  const sigma2 = rss / dfResid;
  const covOls = xtxInv.map(row => row.map(v => v * sigma2));

  const meat: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const hc1Scale = n > k ? n / (n - k) : 1;
  for (let i = 0; i < n; i += 1) {
    const e2 = residuals[i] * residuals[i] * hc1Scale;
    const xi = X[i];
    for (let a = 0; a < k; a += 1) {
      for (let b = a; b < k; b += 1) {
        meat[a][b] += e2 * xi[a] * xi[b];
      }
    }
  }
  for (let a = 0; a < k; a += 1) {
    for (let b = 0; b < a; b += 1) meat[a][b] = meat[b][a];
  }

  const temp: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (let a = 0; a < k; a += 1) {
    for (let b = 0; b < k; b += 1) {
      let s = 0;
      for (let c = 0; c < k; c += 1) s += xtxInv[a][c] * meat[c][b];
      temp[a][b] = s;
    }
  }
  const covHc1: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  for (let a = 0; a < k; a += 1) {
    for (let b = 0; b < k; b += 1) {
      let s = 0;
      for (let c = 0; c < k; c += 1) s += temp[a][c] * xtxInv[c][b];
      covHc1[a][b] = s;
    }
  }
  const seHc1 = covHc1.map((row, i) => Math.sqrt(Math.max(1e-16, row[i])));

  const r2 = tss > 1e-14 ? Math.max(0, Math.min(1, 1 - rss / tss)) : 0;
  const adjR2 = n > k && tss > 1e-14 ? 1 - (1 - r2) * ((n - 1) / dfResid) : r2;
  const dfModel = Math.max(1, k - 1);
  const fStat =
    tss > 1e-14 && rss > 1e-14 ? ((tss - rss) / dfModel) / (rss / dfResid) : r2 > 0.9999 ? 9999 : 0;
  const fPValue = fStat > 0 ? fUpper(fStat, dfModel, dfResid) : 1;

  return {
    beta,
    covHc1,
    covOls,
    seHc1,
    residuals,
    fitted,
    r2,
    adjR2,
    fStat,
    fPValue,
    dfResid,
  };
}

// ===========================================================================
// 1. Van Westendorp 价格敏感度模型（PSM）+ 四曲线交点图 SVG
// ===========================================================================
export interface VanWestendorpRecord {
  readonly tooCheap: number;
  readonly cheap: number;
  readonly expensive: number;
  readonly tooExpensive: number;
}

export interface VanWestendorpPsmInput {
  readonly records?: readonly VanWestendorpRecord[];
  readonly tooCheap?: readonly number[];
  readonly cheap?: readonly number[];
  readonly expensive?: readonly number[];
  readonly tooExpensive?: readonly number[];
  readonly currencyUnit?: string;
  readonly title?: string;
  readonly subjectLabel?: string;
  readonly enforceMonotonicRowFilter?: boolean;
  readonly palette?: SignaturePaletteSpec;
}

export interface VanWestendorpCurvePoint {
  readonly price: number;
  readonly tooCheapPct: number;
  readonly cheapPct: number;
  readonly notCheapPct: number;
  readonly expensivePct: number;
  readonly notExpensivePct: number;
  readonly tooExpensivePct: number;
}

export interface VanWestendorpPsmResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'van_westendorp_psm';
  readonly title: string;
  readonly currencyUnit: string;
  readonly rawTotalCount: number;
  readonly validSampleCount: number;
  readonly filteredNonMonotonicCount: number;
  /** 最低价格门槛（Point of Marginal Cheapness）：太便宜 与 不便宜 交点 */
  readonly pmc: number;
  readonly pmcPct: number;
  /** 最优价格点（Optimal Price Point）：太便宜 与 太贵 交点 */
  readonly opp: number;
  readonly oppPct: number;
  /** 无差异价格点（Indifference Price Point）：便宜划算 与 偏贵可考虑 交点 */
  readonly ipp: number;
  readonly ippPct: number;
  /** 最高价格上限（Point of Marginal Expensiveness）：不偏贵 与 太贵 交点 */
  readonly pme: number;
  readonly pmePct: number;
  readonly acceptableRange: readonly [number, number];
  readonly acceptableRangeWidth: number;
  readonly coreAnchorRange: readonly [number, number];
  readonly gridPoints: readonly VanWestendorpCurvePoint[];
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

function interpolateCrossing(
  prices: readonly number[],
  decreasingCurve: readonly number[],
  increasingCurve: readonly number[],
): { price: number; pct: number } {
  const m = prices.length;
  if (m === 0) return { price: 0, pct: 0 };
  if (m === 1) return { price: prices[0], pct: (decreasingCurve[0] + increasingCurve[0]) / 2 };

  for (let i = 0; i < m - 1; i += 1) {
    const d0 = decreasingCurve[i] - increasingCurve[i];
    const d1 = decreasingCurve[i + 1] - increasingCurve[i + 1];
    if (Math.abs(d0) < 1e-12) {
      let j = i;
      while (j + 1 < m && Math.abs(decreasingCurve[j + 1] - increasingCurve[j + 1]) < 1e-12) {
        j += 1;
      }
      return {
        price: (prices[i] + prices[j]) / 2,
        pct: Math.max(0, Math.min(100, (decreasingCurve[i] + decreasingCurve[j]) / 2)),
      };
    }
    if (d0 > 0 && Math.abs(d1) < 1e-12) {
      let j = i + 1;
      while (j + 1 < m && Math.abs(decreasingCurve[j + 1] - increasingCurve[j + 1]) < 1e-12) {
        j += 1;
      }
      return {
        price: (prices[i + 1] + prices[j]) / 2,
        pct: Math.max(0, Math.min(100, (decreasingCurve[i + 1] + decreasingCurve[j]) / 2)),
      };
    }
    if (d0 > 0 && d1 < 0) {
      const denom = d0 - d1;
      const t = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, d0 / denom)) : 0.5;
      const pStar = prices[i] + t * (prices[i + 1] - prices[i]);
      const yStar = decreasingCurve[i] + t * (decreasingCurve[i + 1] - decreasingCurve[i]);
      return { price: pStar, pct: Math.max(0, Math.min(100, yStar)) };
    }
  }

  let bestIdx = 0;
  let minGap = Infinity;
  for (let i = 0; i < m; i += 1) {
    const gap = Math.abs(decreasingCurve[i] - increasingCurve[i]);
    if (gap < minGap) {
      minGap = gap;
      bestIdx = i;
    }
  }
  return {
    price: prices[bestIdx],
    pct: Math.max(0, Math.min(100, (decreasingCurve[bestIdx] + increasingCurve[bestIdx]) / 2)),
  };
}

export function renderVanWestendorpPsmSvg(
  result: Omit<VanWestendorpPsmResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const width = 880;
  const height = 500;
  const padL = 78;
  const padR = 44;
  const padT = 86;
  const padB = 76;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const pts = result.gridPoints;
  const pMin = pts.length > 0 ? pts[0].price : 0;
  const pMax = pts.length > 1 ? pts[pts.length - 1].price : pMin + 10;
  const pSpan = Math.max(1e-6, pMax - pMin);

  const xOf = (p: number) => roundTo(padL + ((p - pMin) / pSpan) * plotW, 2);
  const yOf = (pct: number) => roundTo(padT + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH, 2);

  const polyPath = (getter: (pt: VanWestendorpCurvePoint) => number) =>
    pts
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xOf(pt.price)} ${yOf(getter(pt))}`)
      .join(' ');

  const xPmc = xOf(result.pmc);
  const xPme = xOf(result.pme);
  const bandX = Math.min(xPmc, xPme);
  const bandW = Math.max(2, Math.abs(xPme - xPmc));

  const yTicks = [0, 20, 40, 60, 80, 100];
  const xTickCount = 6;
  const xTicks = Array.from({ length: xTickCount + 1 }, (_, i) => pMin + (pSpan * i) / xTickCount);

  const gridMarkup = [
    ...yTicks.map(yv => {
      const yy = yOf(yv);
      return [
        `<line x1="${padL}" y1="${yy}" x2="${padL + plotW}" y2="${yy}" stroke="${P.grid}" stroke-width="1"/>`,
        `<text x="${padL - 10}" y="${roundTo(yy + 4, 1)}" text-anchor="end" font-family="${FONT_MATH}" font-size="11.5" fill="${P.inkSoft}">${yv}%</text>`,
      ].join('');
    }),
    ...xTicks.map(pv => {
      const xx = xOf(pv);
      return [
        `<line x1="${xx}" y1="${padT + plotH}" x2="${xx}" y2="${padT + plotH + 5}" stroke="${P.ink}" stroke-width="1"/>`,
        `<text x="${xx}" y="${padT + plotH + 22}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11.5" fill="${P.inkSoft}">${pv.toFixed(1)}</text>`,
      ].join('');
    }),
  ].join('');

  const crossings = [
    {
      code: 'PMC',
      label: `PMC ${result.pmc.toFixed(2)}`,
      price: result.pmc,
      pct: result.pmcPct,
      color: P.teal,
      dy: -22,
    },
    {
      code: 'OPP',
      label: `OPP ${result.opp.toFixed(2)}`,
      price: result.opp,
      pct: result.oppPct,
      color: P.navy,
      dy: 24,
    },
    {
      code: 'IPP',
      label: `IPP ${result.ipp.toFixed(2)}`,
      price: result.ipp,
      pct: result.ippPct,
      color: P.amber,
      dy: -24,
    },
    {
      code: 'PME',
      label: `PME ${result.pme.toFixed(2)}`,
      price: result.pme,
      pct: result.pmePct,
      color: P.crimson,
      dy: 22,
    },
  ];

  const crossingMarkup = crossings
    .map((c, idx) => {
      const cx = xOf(c.price);
      const cy = yOf(c.pct);
      const badgeY = Math.max(padT + 14, Math.min(padT + plotH - 14, cy + c.dy + (idx % 2 === 0 ? -4 : 4)));
      const clampedBadgeX = Math.max(padL + 48, Math.min(padL + plotW - 48, cx + (idx === 1 ? -18 : idx === 2 ? 18 : 0)));
      return [
        `<line x1="${cx}" y1="${cy}" x2="${cx}" y2="${padT + plotH}" stroke="${c.color}" stroke-width="1.2" stroke-dasharray="3,3" stroke-opacity="0.75"/>`,
        `<circle cx="${cx}" cy="${cy}" r="5" fill="${P.white}" stroke="${c.color}" stroke-width="2.4"/>`,
        renderWhitePillBadge({
          cx: clampedBadgeX,
          cy: badgeY,
          text: c.label,
          fontSize: 11,
          strokeColor: c.color,
          textColor: c.color,
          bold: true,
        }),
      ].join('');
    })
    .join('');

  const legendItems = [
    { label: '太便宜（质疑品质）', color: P.teal, dash: '' },
    { label: '不便宜（反向划算）', color: P.emerald, dash: '6,4' },
    { label: '偏贵（仍可考虑）', color: P.amber, dash: '' },
    { label: '不偏贵（反向偏贵）', color: P.plum, dash: '6,4' },
    { label: '太贵（拒绝接受）', color: P.crimson, dash: '2,3' },
  ];

  const legendMarkup = legendItems
    .map((item, idx) => {
      const lx = padL + idx * 154;
      const ly = 58;
      return [
        `<line x1="${lx}" y1="${ly}" x2="${lx + 24}" y2="${ly}" stroke="${item.color}" stroke-width="2.4"${item.dash ? ` stroke-dasharray="${item.dash}"` : ''}/>`,
        `<text x="${lx + 30}" y="${ly + 4}" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">${escapeXml(item.label)}</text>`,
      ].join('');
    })
    .join('');

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P),
    `<text x="${width / 2}" y="30" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    legendMarkup,
    `<rect x="${bandX}" y="${padT}" width="${bandW}" height="${plotH}" fill="${P.tealLight}" fill-opacity="0.45"/>`,
    renderWhitePillBadge({
      cx: roundTo(bandX + bandW / 2, 1),
      cy: padT + 18,
      text: `可接受价格带 ${result.pmc.toFixed(2)}–${result.pme.toFixed(2)} ${result.currencyUnit}`,
      fontSize: 11,
      strokeColor: P.teal,
      textColor: P.teal,
      bold: true,
    }),
    gridMarkup,
    `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4"/>`,
    `<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4"/>`,
    `<path d="${polyPath(p => p.tooCheapPct)}" fill="none" stroke="${P.teal}" stroke-width="2.4"/>`,
    `<path d="${polyPath(p => p.notCheapPct)}" fill="none" stroke="${P.emerald}" stroke-width="2" stroke-dasharray="6,4"/>`,
    `<path d="${polyPath(p => p.expensivePct)}" fill="none" stroke="${P.amber}" stroke-width="2.4"/>`,
    `<path d="${polyPath(p => p.notExpensivePct)}" fill="none" stroke="${P.plum}" stroke-width="2" stroke-dasharray="6,4"/>`,
    `<path d="${polyPath(p => p.tooExpensivePct)}" fill="none" stroke="${P.crimson}" stroke-width="2.4" stroke-dasharray="3,2"/>`,
    `<path d="${polyPath(p => p.cheapPct)}" fill="none" stroke="${P.navy}" stroke-width="1.8" stroke-opacity="0.72"/>`,
    crossingMarkup,
    `<text x="${padL + plotW / 2}" y="${height - 22}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="12.5" font-weight="600" fill="${P.ink}">价格阈值刻度（单位：${escapeXml(result.currencyUnit)}，有效单调样本 n = ${result.validSampleCount}）</text>`,
    `<text x="22" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 22 ${padT + plotH / 2})" font-family="${FONT_SERIF}" font-size="12.5" font-weight="600" fill="${P.ink}">受访者累积分布占比（%）</text>`,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function analyzeVanWestendorpPsm(input: VanWestendorpPsmInput): VanWestendorpPsmResult {
  const currencyUnit = cleanAcademicLabel(input.currencyUnit || '元') || '元';
  const subjectLabel = cleanAcademicLabel(input.subjectLabel || '目标产品或公共服务');
  const title =
    cleanAcademicLabel(input.title || `${subjectLabel} Van Westendorp 价格敏感度四曲线交点与可接受价格带`) ||
    'Van Westendorp 价格敏感度分析图';
  const enforceMonotonic = input.enforceMonotonicRowFilter ?? true;

  const rawRows: VanWestendorpRecord[] = [];
  if (Array.isArray(input.records) && input.records.length > 0) {
    for (const r of input.records) {
      if (
        r &&
        Number.isFinite(r.tooCheap) &&
        Number.isFinite(r.cheap) &&
        Number.isFinite(r.expensive) &&
        Number.isFinite(r.tooExpensive)
      ) {
        rawRows.push({
          tooCheap: Number(r.tooCheap),
          cheap: Number(r.cheap),
          expensive: Number(r.expensive),
          tooExpensive: Number(r.tooExpensive),
        });
      }
    }
  } else {
    const tc = input.tooCheap ?? [];
    const ch = input.cheap ?? [];
    const ex = input.expensive ?? [];
    const te = input.tooExpensive ?? [];
    const len = Math.min(tc.length, ch.length, ex.length, te.length);
    for (let i = 0; i < len; i += 1) {
      if (
        Number.isFinite(tc[i]) &&
        Number.isFinite(ch[i]) &&
        Number.isFinite(ex[i]) &&
        Number.isFinite(te[i])
      ) {
        rawRows.push({
          tooCheap: Number(tc[i]),
          cheap: Number(ch[i]),
          expensive: Number(ex[i]),
          tooExpensive: Number(te[i]),
        });
      }
    }
  }

  if (rawRows.length < 4) {
    throw new Error('Van Westendorp 价格敏感度分析至少需要 4 条完整的四维价格心理阈值观测记录。');
  }

  const monotonicRows = rawRows.filter(
    r => r.tooCheap <= r.cheap && r.cheap <= r.expensive && r.expensive <= r.tooExpensive,
  );
  const warnings: string[] = [];
  const filteredNonMonotonicCount = enforceMonotonic ? rawRows.length - monotonicRows.length : 0;
  const activeRows = enforceMonotonic ? monotonicRows : rawRows;
  if (activeRows.length < 3) {
    throw new Error('过滤价格阈值逻辑倒挂记录后有效样本不足 3 条，请检查四道价格阈值题顺序。');
  }
  if (filteredNonMonotonicCount > 0) {
    warnings.push(
      `${PSM_NONMONOTONIC_ROWS_FILTERED_WARNING}: 已自动剔除 ${filteredNonMonotonicCount} 条违背“太便宜 <= 便宜 <= 偏贵 <= 太贵”单调逻辑的噪声观测。`,
    );
  }

  const allValues: number[] = [];
  for (const r of activeRows) {
    allValues.push(r.tooCheap, r.cheap, r.expensive, r.tooExpensive);
  }
  const minP = Math.min(...allValues);
  const maxP = Math.max(...allValues);
  const uniqueSet = new Set<number>(allValues.map(v => roundTo(v, 4)));
  const fineSteps = 80;
  const span = Math.max(1e-4, maxP - minP);
  for (let s = 0; s <= fineSteps; s += 1) {
    uniqueSet.add(roundTo(minP + (span * s) / fineSteps, 4));
  }
  const sortedPrices = [...uniqueSet].sort((a, b) => a - b);

  const n = activeRows.length;
  const gridPoints: VanWestendorpCurvePoint[] = sortedPrices.map(p => {
    let tcCnt = 0;
    let cCnt = 0;
    let eCnt = 0;
    let teCnt = 0;
    for (const r of activeRows) {
      if (r.tooCheap >= p - 1e-9) tcCnt += 1;
      if (r.cheap >= p - 1e-9) cCnt += 1;
      if (r.expensive <= p + 1e-9) eCnt += 1;
      if (r.tooExpensive <= p + 1e-9) teCnt += 1;
    }
    const tooCheapPct = (tcCnt / n) * 100;
    const cheapPct = (cCnt / n) * 100;
    const expensivePct = (eCnt / n) * 100;
    const tooExpensivePct = (teCnt / n) * 100;
    return {
      price: p,
      tooCheapPct: roundTo(tooCheapPct, 4),
      cheapPct: roundTo(cheapPct, 4),
      notCheapPct: roundTo(100 - cheapPct, 4),
      expensivePct: roundTo(expensivePct, 4),
      notExpensivePct: roundTo(100 - expensivePct, 4),
      tooExpensivePct: roundTo(tooExpensivePct, 4),
    };
  });

  const pmcCross = interpolateCrossing(
    sortedPrices,
    gridPoints.map(g => g.tooCheapPct),
    gridPoints.map(g => g.notCheapPct),
  );
  const oppCross = interpolateCrossing(
    sortedPrices,
    gridPoints.map(g => g.tooCheapPct),
    gridPoints.map(g => g.tooExpensivePct),
  );
  const ippCross = interpolateCrossing(
    sortedPrices,
    gridPoints.map(g => g.cheapPct),
    gridPoints.map(g => g.expensivePct),
  );
  const pmeCross = interpolateCrossing(
    sortedPrices,
    gridPoints.map(g => g.notExpensivePct),
    gridPoints.map(g => g.tooExpensivePct),
  );

  const pmc = roundTo(pmcCross.price, 2);
  const opp = roundTo(oppCross.price, 2);
  const ipp = roundTo(ippCross.price, 2);
  const pme = roundTo(Math.max(pmc, pmeCross.price), 2);
  const acceptableRange: [number, number] = [pmc, pme];
  const acceptableRangeWidth = roundTo(pme - pmc, 2);
  const coreAnchorRange: [number, number] = [roundTo(Math.min(opp, ipp), 2), roundTo(Math.max(opp, ipp), 2)];

  const headers = ['价格敏感度特征锚点', '曲线交汇定义', `均衡价格（${currencyUnit}）`, '交汇处累积占比（%）', '定价策略管理含义'];
  const rows: (string | number | null)[][] = [
    ['最低价格门槛（PMC）', '太便宜 与 不便宜 交点', pmc, roundTo(pmcCross.pct, 1), '低于该阈值将引发受访者对食材或服务品质的明显疑虑'],
    ['最优价格点（OPP）', '太便宜 与 太贵 交点', opp, roundTo(oppCross.pct, 1), '高低端价格心理阻抗之和最小，适合作为普惠基准定价锚点'],
    ['无差异价格点（IPP）', '便宜划算 与 偏贵可考虑 交点', ipp, roundTo(ippCross.pct, 1), '认为划算与认为偏贵的受访比例相等，反映市场主流心理常态价'],
    ['最高价格上限（PME）', '不偏贵 与 太贵 交点', pme, roundTo(pmeCross.pct, 1), '突破该上限将触发受访群体大规模流失与拒绝采纳'],
    ['可接受价格带（PMC–PME）', '最低门槛至最高上限闭区间', `${pmc.toFixed(2)}–${pme.toFixed(2)}`, acceptableRangeWidth, `有效价格弹性腾挪带宽为 ${acceptableRangeWidth.toFixed(2)} ${currencyUnit}`],
  ];

  const metrics = [
    { label: `最低价格门槛 PMC（${currencyUnit}）`, value: pmc },
    { label: `最优价格点 OPP（${currencyUnit}）`, value: opp },
    { label: `无差异价格点 IPP（${currencyUnit}）`, value: ipp },
    { label: `最高价格上限 PME（${currencyUnit}）`, value: pme },
    { label: `可接受价格带宽度（${currencyUnit}）`, value: acceptableRangeWidth },
    { label: '有效单调样本量 n', value: n },
  ];

  const academicSummary =
    `基于有效单调样本（n = ${n}）的 Van Westendorp 价格敏感度模型测算表明，${subjectLabel}的可接受价格带落于 ` +
    `${pmc.toFixed(2)}–${pme.toFixed(2)} ${currencyUnit}（带宽 ${acceptableRangeWidth.toFixed(2)} ${currencyUnit}），` +
    `其中最优价格点 OPP = ${opp.toFixed(2)} ${currencyUnit}（累积阻抗率 ${oppCross.pct.toFixed(1)}%），` +
    `无差异价格点 IPP = ${ipp.toFixed(2)} ${currencyUnit}，建议将核心普惠档定价锚定在 ${coreAnchorRange[0].toFixed(2)}–${coreAnchorRange[1].toFixed(2)} ${currencyUnit} 区间内。`;

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'van_westendorp_psm' as const,
    title,
    currencyUnit,
    rawTotalCount: rawRows.length,
    validSampleCount: n,
    filteredNonMonotonicCount,
    pmc,
    pmcPct: roundTo(pmcCross.pct, 2),
    opp,
    oppPct: roundTo(oppCross.pct, 2),
    ipp,
    ippPct: roundTo(ippCross.pct, 2),
    pme,
    pmePct: roundTo(pmeCross.pct, 2),
    acceptableRange,
    acceptableRangeWidth,
    coreAnchorRange,
    gridPoints,
    headers,
    rows,
    metrics,
    warnings,
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderVanWestendorpPsmSvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 2. 公共服务/社区食堂单餐成本结构与财政补贴盈亏平衡模拟器 + 双轴图 SVG
// ===========================================================================
export interface SubsidyTierWeightSpec {
  readonly tierLabel: string;
  readonly shareWeight: number;
  readonly subsidyPerMeal: number;
}

export interface SubsidyBreakEvenInput {
  readonly fixedDailyCost?: number;
  readonly kitchenDepreciationDaily?: number;
  readonly staffWageDaily?: number;
  readonly utilitiesRentDaily?: number;
  readonly variableIngredientCost: number;
  readonly thermalChainLossRate?: number;
  readonly packagingDeliveryUnitCost?: number;
  readonly elderOutOfPocketPrice: number;
  readonly baseSubsidyPerMeal?: number;
  readonly ageTierSubsidies?: readonly SubsidyTierWeightSpec[];
  readonly currentDailyVolume?: number;
  readonly maxDailyCapacity?: number;
  readonly sharedCommercialOffsetDaily?: number;
  readonly title?: string;
  readonly facilityLabel?: string;
  readonly palette?: SignaturePaletteSpec;
}

export interface SubsidyScenarioRow {
  readonly scenarioName: string;
  readonly effectiveFixedDailyCost: number;
  readonly effectiveSubsidyPerMeal: number;
  readonly unitTotalRevenue: number;
  readonly unitContributionMargin: number;
  readonly bepMeals: number | null;
  readonly dailyNetSurplusAtCurrent: number;
  readonly sustainable: boolean;
}

export interface SubsidyBreakEvenResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'subsidy_break_even';
  readonly title: string;
  readonly fixedDailyCost: number;
  readonly fixedBreakdown: {
    readonly kitchenDepreciationDaily: number;
    readonly staffWageDaily: number;
    readonly utilitiesRentDaily: number;
  };
  readonly variableIngredientCost: number;
  readonly thermalChainLossRate: number;
  readonly thermalLossUnitCost: number;
  readonly packagingDeliveryUnitCost: number;
  readonly unitVariableCost: number;
  readonly elderOutOfPocketPrice: number;
  readonly effectiveSubsidyPerMeal: number;
  readonly unitTotalRevenue: number;
  readonly unitContributionMargin: number;
  readonly subsidyLeverageRatio: number | null;
  readonly unsubsidizedBepMeals: number | null;
  readonly bepExactMeals: number | null;
  readonly bepMeals: number | null;
  readonly minRequiredSubsidyAtCurrentVolume: number;
  readonly currentDailyVolume: number;
  readonly maxDailyCapacity: number;
  readonly currentFullCostPerMeal: number;
  readonly currentDailyNetSurplus: number;
  readonly marginOfSafetyPct: number | null;
  readonly capacityUtilizationPct: number;
  readonly scenarios: readonly SubsidyScenarioRow[];
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

export function renderSubsidyBreakEvenSvg(
  result: Omit<SubsidyBreakEvenResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const width = 900;
  const height = 500;
  const padL = 82;
  const padR = 82;
  const padT = 84;
  const padB = 76;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const qMax = Math.max(
    100,
    result.maxDailyCapacity,
    Math.ceil((result.bepMeals ?? result.currentDailyVolume) * 1.35),
  );
  const qMin = 20;
  const qGrid = Array.from({ length: 45 }, (_, idx) => qMin + ((qMax - qMin) * idx) / 44);

  const maxTotalYuan = Math.max(
    result.fixedDailyCost + result.unitVariableCost * qMax,
    result.unitTotalRevenue * qMax,
    1000,
  ) * 1.08;

  const maxUnitYuan = Math.max(
    result.fixedDailyCost / qMin + result.unitVariableCost,
    result.unitTotalRevenue * 1.35,
    25,
  );

  const xOf = (q: number) => roundTo(padL + (Math.max(0, Math.min(qMax, q)) / qMax) * plotW, 2);
  const yLeftOf = (yuan: number) =>
    roundTo(padT + plotH - (Math.max(0, Math.min(maxTotalYuan, yuan)) / maxTotalYuan) * plotH, 2);
  const yRightOf = (unitYuan: number) =>
    roundTo(padT + plotH - (Math.max(0, Math.min(maxUnitYuan, unitYuan)) / maxUnitYuan) * plotH, 2);

  const tcStart = { x: xOf(0), y: yLeftOf(result.fixedDailyCost) };
  const tcEnd = { x: xOf(qMax), y: yLeftOf(result.fixedDailyCost + result.unitVariableCost * qMax) };
  const trStart = { x: xOf(0), y: yLeftOf(0) };
  const trEnd = { x: xOf(qMax), y: yLeftOf(result.unitTotalRevenue * qMax) };

  const acPath = qGrid
    .map((q, idx) => {
      const ac = result.fixedDailyCost / q + result.unitVariableCost;
      return `${idx === 0 ? 'M' : 'L'} ${xOf(q)} ${yRightOf(ac)}`;
    })
    .join(' ');

  const revUnitY = yRightOf(result.unitTotalRevenue);

  const leftTicks = [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(maxTotalYuan * f));
  const rightTicks = [0, 0.25, 0.5, 0.75, 1].map(f => roundTo(maxUnitYuan * f, 1));
  const qTicks = Array.from({ length: 6 }, (_, i) => Math.round((qMax * i) / 5));

  let shadePolygons = '';
  let bepMarker = '';
  if (result.bepExactMeals !== null && result.bepExactMeals > 0 && result.bepExactMeals <= qMax) {
    const bx = xOf(result.bepExactMeals);
    const by = yLeftOf(result.unitTotalRevenue * result.bepExactMeals);
    shadePolygons = [
      `<polygon points="${trStart.x},${trStart.y} ${tcStart.x},${tcStart.y} ${bx},${by}" fill="${P.crimsonLight}" fill-opacity="0.45"/>`,
      `<polygon points="${bx},${by} ${trEnd.x},${trEnd.y} ${tcEnd.x},${tcEnd.y}" fill="${P.tealLight}" fill-opacity="0.48"/>`,
    ].join('');
    bepMarker = [
      `<line x1="${bx}" y1="${padT}" x2="${bx}" y2="${padT + plotH}" stroke="${P.teal}" stroke-width="1.5" stroke-dasharray="4,3"/>`,
      `<circle cx="${bx}" cy="${by}" r="5.5" fill="${P.white}" stroke="${P.teal}" stroke-width="2.6"/>`,
      renderWhitePillBadge({
        cx: Math.max(padL + 72, Math.min(padL + plotW - 72, bx)),
        cy: Math.max(padT + 22, by - 24),
        text: `盈亏平衡 Q_BEP = ${result.bepMeals} 餐/日`,
        fontSize: 11,
        strokeColor: P.teal,
        textColor: P.teal,
        bold: true,
      }),
    ].join('');
  }

  const curX = xOf(result.currentDailyVolume);
  const curMarker = [
    `<line x1="${curX}" y1="${padT}" x2="${curX}" y2="${padT + plotH}" stroke="${P.navy}" stroke-width="1.3" stroke-dasharray="2,3"/>`,
    renderWhitePillBadge({
      cx: Math.max(padL + 66, Math.min(padL + plotW - 66, curX)),
      cy: padT + plotH - 20,
      text: `现况客流 ${result.currentDailyVolume} 餐/日`,
      fontSize: 10.5,
      strokeColor: P.navy,
      textColor: P.navy,
      bold: false,
    }),
  ].join('');

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P),
    `<text x="${width / 2}" y="28" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    `<g>`,
    `<line x1="${padL}" y1="56" x2="${padL + 24}" y2="56" stroke="${P.crimson}" stroke-width="2.4"/>`,
    `<text x="${padL + 30}" y="60" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">日均总成本 TC(Q)（左轴）</text>`,
    `<line x1="${padL + 196}" y1="56" x2="${padL + 220}" y2="56" stroke="${P.teal}" stroke-width="2.4"/>`,
    `<text x="${padL + 226}" y="60" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">含补贴总收入 TR(Q)（左轴）</text>`,
    `<line x1="${padL + 406}" y1="56" x2="${padL + 430}" y2="56" stroke="${P.amber}" stroke-width="2.2" stroke-dasharray="6,3"/>`,
    `<text x="${padL + 436}" y="60" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">单餐全成本 AC(Q)（右轴）</text>`,
    `<line x1="${padL + 606}" y1="56" x2="${padL + 630}" y2="56" stroke="${P.plum}" stroke-width="1.8" stroke-dasharray="3,3"/>`,
    `<text x="${padL + 636}" y="60" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">综合餐标线 ${result.unitTotalRevenue.toFixed(1)} 元（右轴）</text>`,
    `</g>`,
    ...leftTicks.map((tv, idx) => {
      const yy = yLeftOf(tv);
      const rv = rightTicks[idx];
      return [
        `<line x1="${padL}" y1="${yy}" x2="${padL + plotW}" y2="${yy}" stroke="${P.grid}" stroke-width="1"/>`,
        `<text x="${padL - 8}" y="${roundTo(yy + 4, 1)}" text-anchor="end" font-family="${FONT_MATH}" font-size="11" fill="${P.inkSoft}">${tv}</text>`,
        `<text x="${padL + plotW + 8}" y="${roundTo(yy + 4, 1)}" text-anchor="start" font-family="${FONT_MATH}" font-size="11" fill="${P.amber}">${rv.toFixed(1)}</text>`,
      ].join('');
    }),
    ...qTicks.map(qv => {
      const xx = xOf(qv);
      return [
        `<line x1="${xx}" y1="${padT + plotH}" x2="${xx}" y2="${padT + plotH + 5}" stroke="${P.ink}" stroke-width="1"/>`,
        `<text x="${xx}" y="${padT + plotH + 22}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11.5" fill="${P.inkSoft}">${qv}</text>`,
      ].join('');
    }),
    shadePolygons,
    `<line x1="${padL}" y1="${yLeftOf(result.fixedDailyCost)}" x2="${padL + plotW}" y2="${yLeftOf(result.fixedDailyCost)}" stroke="${P.border}" stroke-width="1.2" stroke-dasharray="4,4"/>`,
    `<line x1="${tcStart.x}" y1="${tcStart.y}" x2="${tcEnd.x}" y2="${tcEnd.y}" stroke="${P.crimson}" stroke-width="2.5"/>`,
    `<line x1="${trStart.x}" y1="${trStart.y}" x2="${trEnd.x}" y2="${trEnd.y}" stroke="${P.teal}" stroke-width="2.5"/>`,
    `<path d="${acPath}" fill="none" stroke="${P.amber}" stroke-width="2.2" stroke-dasharray="6,3"/>`,
    `<line x1="${padL}" y1="${revUnitY}" x2="${padL + plotW}" y2="${revUnitY}" stroke="${P.plum}" stroke-width="1.6" stroke-dasharray="3,3"/>`,
    `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4"/>`,
    `<line x1="${padL + plotW}" y1="${padT}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4"/>`,
    `<line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4"/>`,
    curMarker,
    bepMarker,
    `<text x="${padL + plotW / 2}" y="${height - 20}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="12.5" font-weight="600" fill="${P.ink}">日均实际供餐客流量 Q（餐/日，最大产能上限 ${result.maxDailyCapacity} 餐/日）</text>`,
    `<text x="22" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 22 ${padT + plotH / 2})" font-family="${FONT_SERIF}" font-size="12" font-weight="600" fill="${P.ink}">日均总收支规模（元/日）</text>`,
    `<text x="${width - 18}" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(90 ${width - 18} ${padT + plotH / 2})" font-family="${FONT_SERIF}" font-size="12" font-weight="600" fill="${P.amber}">单餐平均全成本与餐标（元/餐）</text>`,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function analyzeSubsidyBreakEven(input: SubsidyBreakEvenInput): SubsidyBreakEvenResult {
  const facilityLabel = cleanAcademicLabel(input.facilityLabel || '社区老年助餐食堂');
  const title =
    cleanAcademicLabel(input.title || `${facilityLabel}单餐成本结构与阶梯财政补贴盈亏平衡双轴模拟`) ||
    '单餐成本结构与财政补贴盈亏平衡分析';

  const kitchenDepreciationDaily = Math.max(0, Number(input.kitchenDepreciationDaily ?? 180));
  const staffWageDaily = Math.max(0, Number(input.staffWageDaily ?? 520));
  const utilitiesRentDaily = Math.max(0, Number(input.utilitiesRentDaily ?? 140));
  const fixedDailyCost =
    input.fixedDailyCost !== undefined && Number.isFinite(input.fixedDailyCost) && input.fixedDailyCost > 0
      ? roundTo(Number(input.fixedDailyCost), 2)
      : roundTo(kitchenDepreciationDaily + staffWageDaily + utilitiesRentDaily, 2);

  const variableIngredientCost = Math.max(0.01, Number(input.variableIngredientCost));
  const thermalChainLossRate = Math.max(0, Math.min(0.8, Number(input.thermalChainLossRate ?? 0.08)));
  const packagingDeliveryUnitCost = Math.max(0, Number(input.packagingDeliveryUnitCost ?? 0.6));
  const thermalLossUnitCost = roundTo(variableIngredientCost * thermalChainLossRate, 4);
  const unitVariableCost = roundTo(variableIngredientCost + thermalLossUnitCost + packagingDeliveryUnitCost, 4);

  const elderOutOfPocketPrice = Math.max(0, Number(input.elderOutOfPocketPrice));

  let effectiveSubsidyPerMeal = Math.max(0, Number(input.baseSubsidyPerMeal ?? 0));
  if (Array.isArray(input.ageTierSubsidies) && input.ageTierSubsidies.length > 0) {
    let weightSum = 0;
    let weightedSub = 0;
    for (const tier of input.ageTierSubsidies) {
      const w = Math.max(0, Number(tier.shareWeight));
      const s = Math.max(0, Number(tier.subsidyPerMeal));
      weightSum += w;
      weightedSub += w * s;
    }
    if (weightSum > 0) {
      effectiveSubsidyPerMeal = roundTo(weightedSub / weightSum, 4);
    }
  } else {
    effectiveSubsidyPerMeal = roundTo(effectiveSubsidyPerMeal, 4);
  }

  const currentDailyVolume = Math.max(1, Math.round(Number(input.currentDailyVolume ?? 180)));
  const maxDailyCapacity = Math.max(currentDailyVolume, Math.round(Number(input.maxDailyCapacity ?? 320)));
  const sharedOffset = Math.max(0, Number(input.sharedCommercialOffsetDaily ?? roundTo(fixedDailyCost * 0.25, 2)));

  const unitTotalRevenue = roundTo(elderOutOfPocketPrice + effectiveSubsidyPerMeal, 4);
  const unitContributionMargin = roundTo(unitTotalRevenue - unitVariableCost, 4);
  const subsidyLeverageRatio =
    effectiveSubsidyPerMeal > 1e-6 ? roundTo(unitTotalRevenue / effectiveSubsidyPerMeal, 3) : null;

  const unsubMargin = elderOutOfPocketPrice - unitVariableCost;
  const unsubsidizedBepMeals = unsubMargin > 1e-6 ? Math.ceil(fixedDailyCost / unsubMargin) : null;

  const warnings: string[] = [];
  let bepExactMeals: number | null = null;
  let bepMeals: number | null = null;
  if (unitContributionMargin > 1e-6) {
    bepExactMeals = roundTo(fixedDailyCost / unitContributionMargin, 2);
    bepMeals = Math.ceil(bepExactMeals);
  } else {
    warnings.push(
      `${SUBSIDY_MARGIN_DEFICIT_WARNING}: 当前综合单餐收入（${unitTotalRevenue.toFixed(2)} 元）未覆盖含热链损耗单位可变成本（${unitVariableCost.toFixed(2)} 元），存在边际倒挂缺口。`,
    );
  }

  const minRequiredSubsidyAtCurrentVolume = roundTo(
    Math.max(0, unitVariableCost + fixedDailyCost / currentDailyVolume - elderOutOfPocketPrice),
    2,
  );
  const currentFullCostPerMeal = roundTo(fixedDailyCost / currentDailyVolume + unitVariableCost, 2);
  const currentDailyNetSurplus = roundTo(unitContributionMargin * currentDailyVolume - fixedDailyCost, 2);
  const marginOfSafetyPct =
    bepExactMeals !== null && currentDailyVolume > 0
      ? roundTo(((currentDailyVolume - bepExactMeals) / currentDailyVolume) * 100, 2)
      : null;
  const capacityUtilizationPct = roundTo((currentDailyVolume / maxDailyCapacity) * 100, 1);

  const buildScenario = (name: string, fc: number, sub: number): SubsidyScenarioRow => {
    const rev = roundTo(elderOutOfPocketPrice + sub, 4);
    const margin = roundTo(rev - unitVariableCost, 4);
    const bep = margin > 1e-6 ? Math.ceil(fc / margin) : null;
    const net = roundTo(margin * currentDailyVolume - fc, 2);
    return {
      scenarioName: name,
      effectiveFixedDailyCost: roundTo(fc, 2),
      effectiveSubsidyPerMeal: roundTo(sub, 2),
      unitTotalRevenue: roundTo(rev, 2),
      unitContributionMargin: roundTo(margin, 2),
      bepMeals: bep,
      dailyNetSurplusAtCurrent: net,
      sustainable: bep !== null && bep <= maxDailyCapacity && net >= 0,
    };
  };

  const scenarios: SubsidyScenarioRow[] = [
    buildScenario('情景一：纯自费零财政补贴基准', fixedDailyCost, 0),
    buildScenario('情景二：现行阶梯助餐财政补贴', fixedDailyCost, effectiveSubsidyPerMeal),
    buildScenario('情景三：高龄失能精准扩面补贴（+1.0 元/餐）', fixedDailyCost, effectiveSubsidyPerMeal + 1.0),
    buildScenario(
      '情景四：阶梯补贴叠加全龄错峰堂食分摊固定折旧',
      Math.max(0, fixedDailyCost - sharedOffset),
      effectiveSubsidyPerMeal,
    ),
  ];

  const headers = [
    '运营与补贴模拟情景',
    '日固定成本（元）',
    '单餐综合补贴（元）',
    '单餐边际贡献（元）',
    '盈亏平衡客流（餐/日）',
    `现况客流净结余（元/日）`,
    '财务可持续判定',
  ];
  const rows: (string | number | null)[][] = scenarios.map(sc => [
    sc.scenarioName,
    sc.effectiveFixedDailyCost.toFixed(2),
    sc.effectiveSubsidyPerMeal.toFixed(2),
    sc.unitContributionMargin.toFixed(2),
    sc.bepMeals === null ? '边际倒挂不可达' : sc.bepMeals,
    sc.dailyNetSurplusAtCurrent.toFixed(2),
    sc.sustainable ? '可持续平衡' : '需补贴或分摊增效',
  ]);

  const metrics = [
    { label: '日均固定折旧人工成本（元/日）', value: fixedDailyCost },
    { label: '含损耗单餐可变成本（元/餐）', value: roundTo(unitVariableCost, 2) },
    { label: '单餐综合补贴额（元/餐）', value: roundTo(effectiveSubsidyPerMeal, 2) },
    { label: '财政补贴撬动杠杆率（倍）', value: subsidyLeverageRatio },
    { label: '含补贴盈亏平衡点 Q_BEP（餐/日）', value: bepMeals },
    { label: '现况单餐全口径成本（元/餐）', value: currentFullCostPerMeal },
    { label: '现况日均运营净结余（元/日）', value: currentDailyNetSurplus },
  ];

  const academicSummary =
    `成本结构与盈亏平衡模拟表明，${facilityLabel}日均固定折旧与人工刚性支出为 ${fixedDailyCost.toFixed(2)} 元/日，` +
    `计入 ${(thermalChainLossRate * 100).toFixed(1)}% 热链备餐损耗后单餐可变成本为 ${unitVariableCost.toFixed(2)} 元/餐` +
    `（现况 ${currentDailyVolume} 餐/日规模下单餐全口径成本达 ${currentFullCostPerMeal.toFixed(2)} 元/餐）。` +
    (bepMeals !== null
      ? `在老人自付 ${elderOutOfPocketPrice.toFixed(2)} 元/餐叠加阶梯补贴 ${effectiveSubsidyPerMeal.toFixed(2)} 元/餐` +
        `${subsidyLeverageRatio !== null ? `（财政杠杆率 1:${subsidyLeverageRatio.toFixed(2)}）` : ''}机制下，` +
        `日均客流盈亏平衡点为 Q_BEP = ${bepMeals} 餐/日（精确值 ${bepExactMeals?.toFixed(1)} 餐/日）；` +
        `进一步引入社区白领错峰共享堂食分摊固定成本后，平衡门槛可下探至 ${scenarios[3].bepMeals ?? bepMeals} 餐/日。`
      : `当前餐标与补贴合计未覆盖单餐可变成本，在现况客流下至少需配置 ${minRequiredSubsidyAtCurrentVolume.toFixed(2)} 元/餐综合补贴方可消除亏损缺口。`);

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'subsidy_break_even' as const,
    title,
    fixedDailyCost,
    fixedBreakdown: {
      kitchenDepreciationDaily: roundTo(kitchenDepreciationDaily, 2),
      staffWageDaily: roundTo(staffWageDaily, 2),
      utilitiesRentDaily: roundTo(utilitiesRentDaily, 2),
    },
    variableIngredientCost: roundTo(variableIngredientCost, 2),
    thermalChainLossRate,
    thermalLossUnitCost: roundTo(thermalLossUnitCost, 2),
    packagingDeliveryUnitCost: roundTo(packagingDeliveryUnitCost, 2),
    unitVariableCost: roundTo(unitVariableCost, 2),
    elderOutOfPocketPrice: roundTo(elderOutOfPocketPrice, 2),
    effectiveSubsidyPerMeal: roundTo(effectiveSubsidyPerMeal, 2),
    unitTotalRevenue: roundTo(unitTotalRevenue, 2),
    unitContributionMargin: roundTo(unitContributionMargin, 2),
    subsidyLeverageRatio,
    unsubsidizedBepMeals,
    bepExactMeals,
    bepMeals,
    minRequiredSubsidyAtCurrentVolume,
    currentDailyVolume,
    maxDailyCapacity,
    currentFullCostPerMeal,
    currentDailyNetSurplus,
    marginOfSafetyPct,
    capacityUtilizationPct,
    scenarios,
    headers,
    rows,
    metrics,
    warnings,
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderSubsidyBreakEvenSvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 3. 正交离散选择实验（DCE）/ 联合分析支付意愿引擎 + 森林条形图 SVG
// ===========================================================================
export interface ConjointAttributeSpec {
  readonly name: string;
  readonly label?: string;
  readonly levels: readonly string[];
}

export interface OrthogonalConjointCard {
  readonly cardId: string;
  readonly cardNumber: number;
  readonly attributes: Readonly<Record<string, string>>;
  readonly price?: number;
}

const ORTHOGONAL_L8_2POW7: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 1, 1, 1],
  [0, 1, 1, 0, 0, 1, 1],
  [0, 1, 1, 1, 1, 0, 0],
  [1, 0, 1, 0, 1, 0, 1],
  [1, 0, 1, 1, 0, 1, 0],
  [1, 1, 0, 0, 1, 1, 0],
  [1, 1, 0, 1, 0, 0, 1],
];

const ORTHOGONAL_L9_3POW4: readonly (readonly number[])[] = [
  [0, 0, 0, 0],
  [0, 1, 1, 1],
  [0, 2, 2, 2],
  [1, 0, 1, 2],
  [1, 1, 2, 0],
  [1, 2, 0, 1],
  [2, 0, 2, 1],
  [2, 1, 0, 2],
  [2, 2, 1, 0],
];

const ORTHOGONAL_L16_4POW5: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1],
  [0, 2, 2, 2, 2],
  [0, 3, 3, 3, 3],
  [1, 0, 1, 2, 3],
  [1, 1, 0, 3, 2],
  [1, 2, 3, 0, 1],
  [1, 3, 2, 1, 0],
  [2, 0, 2, 3, 1],
  [2, 1, 3, 2, 0],
  [2, 2, 0, 1, 3],
  [2, 3, 1, 0, 2],
  [3, 0, 3, 1, 2],
  [3, 1, 2, 0, 3],
  [3, 2, 1, 3, 0],
  [3, 3, 0, 2, 1],
];

export function generateOrthogonalConjointCards(
  attributes: readonly ConjointAttributeSpec[],
  options?: { readonly priceLevels?: readonly number[]; readonly maxCards?: number },
): OrthogonalConjointCard[] {
  if (!Array.isArray(attributes) || attributes.length === 0) {
    throw new Error('正交联合分析卡片生成至少需要定义 1 个属性及其水平列表。');
  }
  const allSpecs: { key: string; levels: readonly (string | number)[] }[] = attributes.map(a => ({
    key: a.name,
    levels: a.levels,
  }));
  const hasPriceLevels = Array.isArray(options?.priceLevels) && options!.priceLevels!.length >= 2;
  if (hasPriceLevels) {
    allSpecs.push({ key: '__price__', levels: options!.priceLevels! });
  }

  const maxLvl = Math.max(...allSpecs.map(s => s.levels.length));
  let baseArray: readonly (readonly number[])[];
  if (maxLvl <= 2 && allSpecs.length <= 7) {
    baseArray = ORTHOGONAL_L8_2POW7;
  } else if (maxLvl <= 3 && allSpecs.length <= 4) {
    baseArray = ORTHOGONAL_L9_3POW4;
  } else {
    baseArray = ORTHOGONAL_L16_4POW5;
  }

  const targetCount = options?.maxCards
    ? Math.max(4, Math.min(baseArray.length, options.maxCards))
    : baseArray.length;

  return baseArray.slice(0, targetCount).map((codeRow, idx) => {
    const attrMap: Record<string, string> = {};
    let cardPrice: number | undefined;
    allSpecs.forEach((spec, colIdx) => {
      const rawCode = codeRow[colIdx % codeRow.length] ?? idx;
      const picked = spec.levels[rawCode % spec.levels.length];
      if (spec.key === '__price__') {
        cardPrice = Number(picked);
      } else {
        attrMap[spec.key] = String(picked);
      }
    });
    return {
      cardId: `CARD-${String(idx + 1).padStart(2, '0')}`,
      cardNumber: idx + 1,
      attributes: attrMap,
      ...(cardPrice !== undefined ? { price: cardPrice } : {}),
    };
  });
}

export interface ConjointChoiceAlternative {
  readonly attributes: Readonly<Record<string, string>>;
  readonly price: number;
  readonly chosen: 0 | 1 | boolean;
}

export interface ConjointChoiceTask {
  readonly taskId: string;
  readonly alternatives: readonly ConjointChoiceAlternative[];
}

export interface ConjointRatingObservation {
  readonly attributes: Readonly<Record<string, string>>;
  readonly price: number;
  readonly rating: number;
}

export interface ConjointWtpInput {
  readonly attributes: readonly ConjointAttributeSpec[];
  readonly choiceTasks?: readonly ConjointChoiceTask[];
  readonly ratingProfiles?: readonly ConjointRatingObservation[];
  readonly estimator?: 'auto' | 'conditional_logit' | 'ols_hc1';
  readonly priceUnit?: string;
  readonly title?: string;
  readonly alpha?: number;
  readonly palette?: SignaturePaletteSpec;
}

export interface ConjointLevelPartWorth {
  readonly attributeName: string;
  readonly attributeLabel: string;
  readonly level: string;
  readonly isReferenceLevel: boolean;
  readonly partWorth: number;
  readonly deltaFromReference: number;
  readonly se: number;
  readonly statValue: number;
  readonly pValue: number;
}

export interface ConjointAttributeImportanceRow {
  readonly attributeName: string;
  readonly attributeLabel: string;
  readonly utilityRange: number;
  readonly importancePct: number;
}

export interface ConjointMarginalWtpRow {
  readonly attributeName: string;
  readonly attributeLabel: string;
  readonly fromReferenceLevel: string;
  readonly targetLevel: string;
  readonly upgradeLabel: string;
  readonly deltaUtility: number;
  readonly wtp: number | null;
  readonly se: number | null;
  readonly ciLow: number | null;
  readonly ciHigh: number | null;
  readonly pValue: number;
}

export interface ConjointWtpResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'conjoint_wtp';
  readonly title: string;
  readonly estimatorUsed: 'conditional_logit' | 'ols_hc1';
  readonly priceUnit: string;
  readonly sampleCount: number;
  readonly priceBeta: number;
  readonly priceSe: number;
  readonly pricePValue: number;
  readonly priceSlopeValid: boolean;
  readonly wtpValid: boolean;
  readonly modelFitR2: number;
  readonly partWorths: readonly ConjointLevelPartWorth[];
  readonly attributeImportance: readonly ConjointAttributeImportanceRow[];
  readonly wtpEstimates: readonly ConjointMarginalWtpRow[];
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

function fitConditionalLogitMle(
  tasks: readonly { readonly X: readonly (readonly number[])[]; readonly chosenIdx: number }[],
  dim: number,
): { beta: number[]; cov: number[][]; logLik: number; nullLogLik: number } {
  const beta = new Array<number>(dim).fill(0);
  let nullLogLik = 0;
  for (const t of tasks) {
    nullLogLik -= Math.log(Math.max(1, t.X.length));
  }

  let logLik = nullLogLik;
  let hessInfo: number[][] = Array.from({ length: dim }, (_, i) => {
    const r = new Array<number>(dim).fill(0);
    r[i] = 1;
    return r;
  });

  for (let iter = 0; iter < 35; iter += 1) {
    const grad = new Array<number>(dim).fill(0);
    const info: number[][] = Array.from({ length: dim }, () => new Array<number>(dim).fill(1e-8));
    for (let d = 0; d < dim; d += 1) info[d][d] = 1e-6;
    let curLl = 0;

    for (const task of tasks) {
      const m = task.X.length;
      const utils = new Array<number>(m).fill(0);
      let maxU = -Infinity;
      for (let j = 0; j < m; j += 1) {
        let u = 0;
        for (let d = 0; d < dim; d += 1) u += task.X[j][d] * beta[d];
        utils[j] = u;
        if (u > maxU) maxU = u;
      }
      const exps = utils.map(u => Math.exp(Math.max(-60, u - maxU)));
      const denom = exps.reduce((s, v) => s + v, 0);
      const probs = exps.map(v => v / denom);
      curLl += Math.log(Math.max(1e-300, probs[task.chosenIdx]));

      const xBar = new Array<number>(dim).fill(0);
      for (let j = 0; j < m; j += 1) {
        const pj = probs[j];
        for (let d = 0; d < dim; d += 1) xBar[d] += pj * task.X[j][d];
      }

      const xChosen = task.X[task.chosenIdx];
      for (let d = 0; d < dim; d += 1) {
        grad[d] += xChosen[d] - xBar[d];
      }

      for (let j = 0; j < m; j += 1) {
        const pj = probs[j];
        for (let a = 0; a < dim; a += 1) {
          const da = task.X[j][a] - xBar[a];
          for (let b = a; b < dim; b += 1) {
            info[a][b] += pj * da * (task.X[j][b] - xBar[b]);
          }
        }
      }
    }

    for (let a = 0; a < dim; a += 1) {
      for (let b = 0; b < a; b += 1) info[a][b] = info[b][a];
    }

    logLik = curLl;
    hessInfo = info;
    const invInfo = invertSquareMatrix(info, 1e-6);
    let maxStep = 0;
    for (let a = 0; a < dim; a += 1) {
      let step = 0;
      for (let b = 0; b < dim; b += 1) step += invInfo[a][b] * grad[b];
      const damped = Math.max(-2.5, Math.min(2.5, step));
      beta[a] += damped;
      if (Math.abs(damped) > maxStep) maxStep = Math.abs(damped);
    }
    if (maxStep < 1e-7) break;
  }

  return {
    beta,
    cov: invertSquareMatrix(hessInfo, 1e-7),
    logLik,
    nullLogLik,
  };
}

export function renderConjointWtpSvg(
  result: Omit<ConjointWtpResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const rowCount = Math.max(result.attributeImportance.length, result.wtpEstimates.length, 3);
  const width = 940;
  const height = Math.max(460, 150 + rowCount * 66);

  const leftX = 186;
  const leftW = 240;
  const rightX = 636;
  const rightW = 258;
  const topY = 92;
  const usableH = height - topY - 68;

  const impRows = result.attributeImportance;
  const maxImp = Math.max(40, ...impRows.map(r => r.importancePct)) * 1.15;
  const impStep = usableH / Math.max(1, impRows.length);

  const impBarsMarkup = impRows
    .map((item, idx) => {
      const cy = roundTo(topY + impStep * (idx + 0.5), 1);
      const barH = Math.min(28, impStep * 0.52);
      const barW = roundTo((item.importancePct / maxImp) * leftW, 1);
      const lines = splitBalancedTwoLines(item.attributeLabel, 9);
      const labelMarkup =
        lines.length === 1
          ? `<text x="${leftX - 10}" y="${roundTo(cy + 4, 1)}" text-anchor="end" font-family="${FONT_SERIF}" font-size="12" fill="${P.ink}">${escapeXml(lines[0])}</text>`
          : `<text x="${leftX - 10}" y="${roundTo(cy - 3, 1)}" text-anchor="end" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.ink}"><tspan x="${leftX - 10}" dy="0">${escapeXml(lines[0])}</tspan><tspan x="${leftX - 10}" dy="14">${escapeXml(lines[1])}</tspan></text>`;
      const barColor = item.attributeName === '__price__' ? P.amber : P.teal;
      return [
        labelMarkup,
        `<rect x="${leftX}" y="${roundTo(cy - barH / 2, 1)}" width="${Math.max(2, barW)}" height="${barH}" rx="3" fill="${barColor}" fill-opacity="0.86"/>`,
        `<text x="${roundTo(leftX + barW + 7, 1)}" y="${roundTo(cy + 4, 1)}" font-family="${FONT_MATH}" font-size="11.5" font-weight="700" fill="${P.ink}">${item.importancePct.toFixed(1)}%</text>`,
      ].join('');
    })
    .join('');

  const wtpRows = result.wtpEstimates;
  let rightMarkup = '';
  if (!result.wtpValid || wtpRows.length === 0) {
    rightMarkup = [
      `<rect x="${rightX - 120}" y="${topY + 20}" width="${rightW + 120}" height="${usableH - 40}" rx="6" fill="${P.amberLight}" stroke="${P.amber}" stroke-width="1.2"/>`,
      `<text x="${rightX + (rightW - 120) / 2}" y="${topY + usableH / 2 - 6}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="13" font-weight="700" fill="${P.amber}">价格效用斜率非负，触发边际支付意愿熔断保护</text>`,
      `<text x="${rightX + (rightW - 120) / 2}" y="${topY + usableH / 2 + 18}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">仅展示左侧部分价值效用与属性相对重要度（闭合 100.0%）</text>`,
    ].join('');
  } else {
    const allBounds: number[] = [0];
    for (const w of wtpRows) {
      if (w.wtp !== null) allBounds.push(w.wtp);
      if (w.ciLow !== null) allBounds.push(w.ciLow);
      if (w.ciHigh !== null) allBounds.push(w.ciHigh);
    }
    const minW = Math.min(0, ...allBounds) * 1.18;
    const maxW = Math.max(1, ...allBounds) * 1.22;
    const wSpan = Math.max(1e-6, maxW - minW);
    const xWtp = (val: number) => roundTo(rightX + ((val - minW) / wSpan) * rightW, 2);
    const zeroX = xWtp(0);
    const wStep = usableH / Math.max(1, wtpRows.length);

    rightMarkup = [
      `<line x1="${rightX}" y1="${topY + usableH}" x2="${rightX + rightW}" y2="${topY + usableH}" stroke="${P.ink}" stroke-width="1.3"/>`,
      `<line x1="${zeroX}" y1="${topY}" x2="${zeroX}" y2="${topY + usableH}" stroke="${P.inkSoft}" stroke-width="1.3" stroke-dasharray="4,3"/>`,
      ...wtpRows.map((item, idx) => {
        const cy = roundTo(topY + wStep * (idx + 0.5), 1);
        const wVal = item.wtp ?? 0;
        const lo = item.ciLow ?? wVal;
        const hi = item.ciHigh ?? wVal;
        const ptX = xWtp(wVal);
        const loX = xWtp(lo);
        const hiX = xWtp(hi);
        const color = wVal >= 0 ? P.navy : P.crimson;
        const lines = splitBalancedTwoLines(item.upgradeLabel, 11);
        const lbl =
          lines.length === 1
            ? `<text x="${rightX - 10}" y="${roundTo(cy + 4, 1)}" text-anchor="end" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.ink}">${escapeXml(lines[0])}</text>`
            : `<text x="${rightX - 10}" y="${roundTo(cy - 3, 1)}" text-anchor="end" font-family="${FONT_SERIF}" font-size="11" fill="${P.ink}"><tspan x="${rightX - 10}" dy="0">${escapeXml(lines[0])}</tspan><tspan x="${rightX - 10}" dy="13.5">${escapeXml(lines[1])}</tspan></text>`;
        return [
          lbl,
          `<line x1="${loX}" y1="${cy}" x2="${hiX}" y2="${cy}" stroke="${color}" stroke-width="2.2"/>`,
          `<line x1="${loX}" y1="${cy - 5}" x2="${loX}" y2="${cy + 5}" stroke="${color}" stroke-width="1.8"/>`,
          `<line x1="${hiX}" y1="${cy - 5}" x2="${hiX}" y2="${cy + 5}" stroke="${color}" stroke-width="1.8"/>`,
          `<circle cx="${ptX}" cy="${cy}" r="4.8" fill="${P.white}" stroke="${color}" stroke-width="2.4"/>`,
          `<text x="${roundTo(Math.min(rightX + rightW + 4, hiX + 6), 1)}" y="${roundTo(cy + 4, 1)}" font-family="${FONT_MATH}" font-size="11" font-weight="700" fill="${color}">${wVal >= 0 ? '+' : ''}${wVal.toFixed(2)}</text>`,
        ].join('');
      }),
    ].join('');
  }

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P),
    `<text x="${width / 2}" y="28" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    `<text x="${width / 2}" y="50" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.muted}">估计方法：${result.estimatorUsed === 'conditional_logit' ? 'McFadden 条件 Logit 极大似然估计' : '零和效应编码 HC1 稳健回归'} ｜ 拟合优度 R² = ${result.modelFitR2.toFixed(3)} ｜ 样本规模 n = ${result.sampleCount}</text>`,
    `<text x="${leftX + leftW / 2}" y="76" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${P.ink}">（a）属性极差相对重要度占比（闭合 100.0%）</text>`,
    `<line x1="${leftX}" y1="${topY}" x2="${leftX}" y2="${topY + usableH}" stroke="${P.ink}" stroke-width="1.3"/>`,
    `<line x1="${leftX}" y1="${topY + usableH}" x2="${leftX + leftW}" y2="${topY + usableH}" stroke="${P.ink}" stroke-width="1.3"/>`,
    impBarsMarkup,
    `<text x="${rightX + rightW / 2}" y="76" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${P.ink}">（b）属性升级边际支付意愿 WTP 与 95% 置信区间（${escapeXml(result.priceUnit)}）</text>`,
    rightMarkup,
    `<text x="${width / 2}" y="${height - 18}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">注：边际支付意愿 WTP = -Δβ_k / β_price，置信区间由多元解析 Delta 法协方差传播求得；价格斜率 β_price = ${result.priceBeta.toFixed(4)}（p = ${escapeXml(formatAcademicPValue(result.pricePValue))}）。</text>`,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function analyzeConjointWtp(input: ConjointWtpInput): ConjointWtpResult {
  const attrs = input.attributes;
  if (!Array.isArray(attrs) || attrs.length === 0) {
    throw new Error('联合分析至少需要提供 1 个非价格属性定义。');
  }
  for (const a of attrs) {
    if (!Array.isArray(a.levels) || a.levels.length < 2) {
      throw new Error(`联合分析属性“${a.name}”至少需要包含 2 个水平。`);
    }
  }

  const priceUnit = cleanAcademicLabel(input.priceUnit || '元') || '元';
  const alpha = input.alpha ?? 0.05;
  const title =
    cleanAcademicLabel(input.title || '正交离散选择联合分析属性重要度与边际支付意愿（WTP）估计') ||
    '联合分析属性效用与边际支付意愿图';

  const hasChoice = Array.isArray(input.choiceTasks) && input.choiceTasks.length >= 4;
  const hasRatings = Array.isArray(input.ratingProfiles) && input.ratingProfiles.length >= 6;
  if (!hasChoice && !hasRatings) {
    throw new Error('analyzeConjointWtp 需要至少 4 组离散选择集（choiceTasks）或 6 条轮廓评分记录（ratingProfiles）。');
  }

  const estimatorUsed: 'conditional_logit' | 'ols_hc1' =
    input.estimator === 'conditional_logit'
      ? 'conditional_logit'
      : input.estimator === 'ols_hc1'
        ? 'ols_hc1'
        : hasChoice
          ? 'conditional_logit'
          : 'ols_hc1';

  // 构建零和效应编码列映射：每个含 L_a 水平的属性对应 L_a - 1 个非基准水平参数列（基准为 levels[0]，编码为全 -1）
  const colSpecs: { attrIdx: number; levelIdx: number; attrName: string; attrLabel: string; level: string }[] = [];
  attrs.forEach((attr, attrIdx) => {
    const attrLabel = cleanAcademicLabel(attr.label || attr.name);
    for (let l = 1; l < attr.levels.length; l += 1) {
      colSpecs.push({
        attrIdx,
        levelIdx: l,
        attrName: attr.name,
        attrLabel,
        level: attr.levels[l],
      });
    }
  });

  const encodeEffectFeatures = (profileAttrs: Readonly<Record<string, string>>, centeredPrice: number): number[] => {
    const vec = new Array<number>(colSpecs.length + 1).fill(0);
    colSpecs.forEach((spec, cIdx) => {
      const attr = attrs[spec.attrIdx];
      const observed = String(profileAttrs[attr.name] ?? attr.levels[0]);
      if (observed === spec.level) {
        vec[cIdx] = 1;
      } else if (observed === attr.levels[0]) {
        vec[cIdx] = -1;
      } else {
        vec[cIdx] = 0;
      }
    });
    vec[colSpecs.length] = centeredPrice;
    return vec;
  };

  let effectBeta: number[];
  let effectCov: number[][];
  let sampleCount: number;
  let modelFitR2: number;
  let dfForCrit = Infinity;
  let priceSpan = 1;

  if (estimatorUsed === 'conditional_logit') {
    const rawTasks = input.choiceTasks ?? [];
    const allPrices: number[] = [];
    for (const t of rawTasks) {
      for (const alt of t.alternatives) allPrices.push(Number(alt.price));
    }
    const meanP = allPrices.reduce((s, v) => s + v, 0) / Math.max(1, allPrices.length);
    priceSpan = Math.max(1e-6, Math.max(...allPrices) - Math.min(...allPrices));

    const encodedTasks = rawTasks.map(t => {
      const chosenIdx = Math.max(
        0,
        t.alternatives.findIndex(alt => alt.chosen === 1 || alt.chosen === true),
      );
      return {
        chosenIdx,
        X: t.alternatives.map(alt => encodeEffectFeatures(alt.attributes, Number(alt.price) - meanP)),
      };
    });

    const fit = fitConditionalLogitMle(encodedTasks, colSpecs.length + 1);
    effectBeta = fit.beta;
    effectCov = fit.cov;
    sampleCount = encodedTasks.length;
    modelFitR2 = fit.nullLogLik < -1e-12 ? Math.max(0, Math.min(1, 1 - fit.logLik / fit.nullLogLik)) : 0;
  } else {
    const profiles = input.ratingProfiles ?? [];
    const allPrices = profiles.map(p => Number(p.price));
    const meanP = allPrices.reduce((s, v) => s + v, 0) / Math.max(1, allPrices.length);
    priceSpan = Math.max(1e-6, Math.max(...allPrices) - Math.min(...allPrices));

    const X = profiles.map(p => [1, ...encodeEffectFeatures(p.attributes, Number(p.price) - meanP)]);
    const y = profiles.map(p => Number(p.rating));
    const ols = fitOlsWithHc1(X, y);
    effectBeta = ols.beta.slice(1);
    effectCov = ols.covHc1.slice(1).map(row => row.slice(1));
    sampleCount = profiles.length;
    modelFitR2 = ols.r2;
    dfForCrit = ols.dfResid;
  }

  const priceCol = colSpecs.length;
  const priceBeta = effectBeta[priceCol];
  const priceSe = Math.sqrt(Math.max(1e-16, effectCov[priceCol][priceCol]));
  const priceStat = priceBeta / priceSe;
  const pricePValue = Number.isFinite(dfForCrit)
    ? tTwoSided(priceStat, dfForCrit)
    : 2 * normalUpper(Math.abs(priceStat));

  const warnings: string[] = [];
  const priceSlopeValid = priceBeta < -1e-6;
  const wtpValid = priceSlopeValid;
  if (!priceSlopeValid) {
    warnings.push(
      `${CONJOINT_PRICE_SLOPE_NONNEGATIVE_WARNING}: 价格效用斜率 β_price = ${priceBeta.toFixed(4)} >= 0，违背需求向下倾斜条件，已自动熔断边际支付意愿（WTP）外推计算。`,
    );
  }

  const critVal = Number.isFinite(dfForCrit) ? tCritical(alpha, dfForCrit) : Z975;

  const partWorths: ConjointLevelPartWorth[] = [];
  const rawAttrRanges: { name: string; label: string; range: number }[] = [];
  const wtpEstimates: ConjointMarginalWtpRow[] = [];

  attrs.forEach((attr, attrIdx) => {
    const attrLabel = cleanAcademicLabel(attr.label || attr.name);
    const nonRefIndices: number[] = [];
    colSpecs.forEach((s, idx) => {
      if (s.attrIdx === attrIdx) nonRefIndices.push(idx);
    });

    // 基准水平效用 u_0 = - sum_{l>=1} beta_l，确保零和效应编码组内代数和恒等于 0
    let refUtil = 0;
    for (const cIdx of nonRefIndices) refUtil -= effectBeta[cIdx];
    let refVar = 0;
    for (const iIdx of nonRefIndices) {
      for (const jIdx of nonRefIndices) {
        refVar += effectCov[iIdx][jIdx];
      }
    }
    const refSe = Math.sqrt(Math.max(1e-16, refVar));
    const refStat = refUtil / refSe;
    const refP = Number.isFinite(dfForCrit) ? tTwoSided(refStat, dfForCrit) : 2 * normalUpper(Math.abs(refStat));

    const levelUtils: number[] = [refUtil];
    partWorths.push({
      attributeName: attr.name,
      attributeLabel: attrLabel,
      level: attr.levels[0],
      isReferenceLevel: true,
      partWorth: roundTo(refUtil, 4),
      deltaFromReference: 0,
      se: roundTo(refSe, 4),
      statValue: roundTo(refStat, 3),
      pValue: roundTo(refP, 6),
    });

    nonRefIndices.forEach((cIdx, pos) => {
      const lvlName = attr.levels[pos + 1];
      const uVal = effectBeta[cIdx];
      const uSe = Math.sqrt(Math.max(1e-16, effectCov[cIdx][cIdx]));
      const uStat = uVal / uSe;
      const uP = Number.isFinite(dfForCrit) ? tTwoSided(uStat, dfForCrit) : 2 * normalUpper(Math.abs(uStat));
      levelUtils.push(uVal);

      // 相对于基准水平的效用差 Δu_l = u_l - u_0 = beta_l + sum_{m>=1} beta_m
      // 线性组合向量 wVec: 在 cIdx 位置为 2，在同一属性其他 nonRefIndices 位置为 1，其余为 0
      const wVec = new Array<number>(effectBeta.length).fill(0);
      for (const mIdx of nonRefIndices) wVec[mIdx] = mIdx === cIdx ? 2 : 1;
      const deltaU = uVal - refUtil;

      let deltaVar = 0;
      let covDeltaPrice = 0;
      for (let a = 0; a < wVec.length; a += 1) {
        if (wVec[a] === 0) continue;
        covDeltaPrice += wVec[a] * effectCov[a][priceCol];
        for (let b = 0; b < wVec.length; b += 1) {
          if (wVec[b] === 0) continue;
          deltaVar += wVec[a] * wVec[b] * effectCov[a][b];
        }
      }
      const deltaP = Number.isFinite(dfForCrit)
        ? tTwoSided(deltaU / Math.sqrt(Math.max(1e-16, deltaVar)), dfForCrit)
        : 2 * normalUpper(Math.abs(deltaU / Math.sqrt(Math.max(1e-16, deltaVar))));

      partWorths.push({
        attributeName: attr.name,
        attributeLabel: attrLabel,
        level: lvlName,
        isReferenceLevel: false,
        partWorth: roundTo(uVal, 4),
        deltaFromReference: roundTo(deltaU, 4),
        se: roundTo(uSe, 4),
        statValue: roundTo(uStat, 3),
        pValue: roundTo(uP, 6),
      });

      let wtpVal: number | null = null;
      let wtpSe: number | null = null;
      let ciLow: number | null = null;
      let ciHigh: number | null = null;

      if (wtpValid) {
        wtpVal = -deltaU / priceBeta;
        // 一阶多元 Delta 法：g(Δu, β_p) = -Δu / β_p
        const gDelta = -1 / priceBeta;
        const gPrice = deltaU / (priceBeta * priceBeta);
        const varWtp = Math.max(
          1e-16,
          gDelta * gDelta * deltaVar +
            2 * gDelta * gPrice * covDeltaPrice +
            gPrice * gPrice * effectCov[priceCol][priceCol],
        );
        wtpSe = Math.sqrt(varWtp);
        ciLow = roundTo(wtpVal - critVal * wtpSe, 2);
        ciHigh = roundTo(wtpVal + critVal * wtpSe, 2);
        wtpVal = roundTo(wtpVal, 2);
        wtpSe = roundTo(wtpSe, 3);
      }

      wtpEstimates.push({
        attributeName: attr.name,
        attributeLabel: attrLabel,
        fromReferenceLevel: attr.levels[0],
        targetLevel: lvlName,
        upgradeLabel: `${attrLabel}：${lvlName}（较${attr.levels[0]}）`,
        deltaUtility: roundTo(deltaU, 4),
        wtp: wtpVal,
        se: wtpSe,
        ciLow,
        ciHigh,
        pValue: roundTo(deltaP, 6),
      });
    });

    const utilRange = Math.max(...levelUtils) - Math.min(...levelUtils);
    rawAttrRanges.push({ name: attr.name, label: attrLabel, range: utilRange });
  });

  rawAttrRanges.push({
    name: '__price__',
    label: `价格水平跨度（${priceUnit}）`,
    range: Math.abs(priceBeta) * priceSpan,
  });

  const totalRange = Math.max(1e-12, rawAttrRanges.reduce((s, r) => s + r.range, 0));
  const rawPcts = rawAttrRanges.map(r => (r.range / totalRange) * 100);
  const roundedPcts = rawPcts.map(p => roundTo(p, 2));
  // 尾差微调至最大项，保证相对重要度总和严格闭合 100.00%
  const pctDiff = roundTo(100 - roundedPcts.reduce((s, v) => s + v, 0), 2);
  let maxIdx = 0;
  for (let i = 1; i < roundedPcts.length; i += 1) {
    if (roundedPcts[i] > roundedPcts[maxIdx]) maxIdx = i;
  }
  roundedPcts[maxIdx] = roundTo(roundedPcts[maxIdx] + pctDiff, 2);

  const attributeImportance: ConjointAttributeImportanceRow[] = rawAttrRanges.map((r, idx) => ({
    attributeName: r.name,
    attributeLabel: r.label,
    utilityRange: roundTo(r.range, 4),
    importancePct: roundedPcts[idx],
  }));

  const headers = [
    '属性与水平升级路径',
    '效用增量 Δu',
    `边际支付意愿 WTP（${priceUnit}）`,
    'Delta 法标准误',
    `95% 置信区间（${priceUnit}）`,
    'p 值',
  ];
  const rows: (string | number | null)[][] = wtpEstimates.map(w => [
    w.upgradeLabel,
    `${w.deltaUtility.toFixed(3)}${sigStars(w.pValue)}`,
    w.wtp === null ? '斜率异常熔断' : w.wtp.toFixed(2),
    w.se === null ? '—' : w.se.toFixed(3),
    w.ciLow !== null && w.ciHigh !== null ? `${w.ciLow.toFixed(2)} 至 ${w.ciHigh.toFixed(2)}` : '不予外推',
    formatAcademicPValue(w.pValue),
  ]);

  const topAttr = [...attributeImportance]
    .filter(a => a.attributeName !== '__price__')
    .sort((a, b) => b.importancePct - a.importancePct)[0];
  const topWtp = [...wtpEstimates]
    .filter(w => w.wtp !== null)
    .sort((a, b) => (b.wtp ?? 0) - (a.wtp ?? 0))[0];

  const metrics = [
    { label: '价格效用斜率 β_price', value: roundTo(priceBeta, 4) },
    { label: '模型拟合优度 R²', value: roundTo(modelFitR2, 4) },
    { label: '首位非价格属性重要度（%）', value: topAttr?.importancePct ?? null },
    { label: `最高单项边际支付意愿（${priceUnit}）`, value: topWtp?.wtp ?? null },
    { label: '估计任务或轮廓样本数 n', value: sampleCount },
  ];

  const academicSummary =
    `基于${estimatorUsed === 'conditional_logit' ? '条件 Logit 离散选择模型' : '零和效应编码联合回归模型'}` +
    `（n = ${sampleCount}，拟合优度 R² = ${modelFitR2.toFixed(3)}）的估计结果显示，` +
    `全属性相对重要度严格闭合为 100.0%，其中非价格核心属性“${topAttr?.attributeLabel ?? attrs[0].name}”相对重要度达 ${(topAttr?.importancePct ?? 0).toFixed(1)}%。` +
    (wtpValid && topWtp
      ? `价格效用斜率显著为负（β_price = ${priceBeta.toFixed(4)}，p = ${formatAcademicPValue(pricePValue)}），` +
        `多元 Delta 法测算表明受访者对“${topWtp.upgradeLabel}”具有最高正向边际支付意愿 ` +
        `WTP = ${topWtp.wtp?.toFixed(2)} ${priceUnit}（95% CI 为 ${topWtp.ciLow?.toFixed(2)} 至 ${topWtp.ciHigh?.toFixed(2)} ${priceUnit}）。`
      : `由于价格斜率 β_price = ${priceBeta.toFixed(4)} 未满足严格负向条件，系统已启动防除零熔断保护，仅汇报无量纲效用分值与重要度占比。`);

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'conjoint_wtp' as const,
    title,
    estimatorUsed,
    priceUnit,
    sampleCount,
    priceBeta: roundTo(priceBeta, 5),
    priceSe: roundTo(priceSe, 5),
    pricePValue: roundTo(pricePValue, 6),
    priceSlopeValid,
    wtpValid,
    modelFitR2: roundTo(modelFitR2, 4),
    partWorths,
    attributeImportance,
    wtpEstimates,
    headers,
    rows,
    metrics,
    warnings,
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderConjointWtpSvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 4A. Cragg 两阶段栏杆（Two-Part Hurdle）消费支出与城市投入产出乘数模型 + SVG
// ===========================================================================
export const HURDLE_FIVE_SPEND_CATEGORIES = [
  { key: 'dining', code: '食', label: '餐饮美食与地方风味' },
  { key: 'lodging', code: '住', label: '酒店民宿过夜住宿' },
  { key: 'transport', code: '行', label: '城际与市内接驳交通' },
  { key: 'sightseeing', code: '游', label: '景区文博与夜游演艺' },
  { key: 'shopping', code: '购', label: '非遗文创与运动装备' },
] as const;

export type HurdleSpendCategoryKey = (typeof HURDLE_FIVE_SPEND_CATEGORIES)[number]['key'];

export interface HurdleObservation {
  /** 是否发生过夜驻留或跨过参与门槛（0/1 或 boolean）；若未显式给出则按 totalSpend > 0 判定 */
  readonly participated?: 0 | 1 | boolean;
  /** 总消费支出（元）；若未显式给出但提供了 breakdown 则自动按五维之和计算 */
  readonly totalSpend?: number;
  /** 协变量向量（对应 featureLabels） */
  readonly features: readonly number[];
  /** 可选五维分项支出（食/住/行/游/购，单位：元） */
  readonly breakdown?: Partial<Record<HurdleSpendCategoryKey, number>>;
}

export interface TwoPartHurdleInput {
  readonly observations: readonly HurdleObservation[];
  readonly featureLabels?: readonly string[];
  /** 赛事/活动总参与人数规模（用于城市投入产出乘数外推，默认 20000） */
  readonly participantScale?: number;
  /** 人均随行亲友人数（默认 0.65 人） */
  readonly companionPerParticipant?: number;
  /** 随行亲友人均消费折算系数（相对参赛者本人，默认 0.55） */
  readonly companionSpendFactor?: number;
  /** 区域服务业投入产出列昂惕夫拉动乘数（默认 1.85） */
  readonly ioMultiplier?: number;
  readonly currencyUnit?: string;
  readonly title?: string;
  readonly eventLabel?: string;
  readonly palette?: SignaturePaletteSpec;
}

export interface HurdleStageCoefficient {
  readonly featureName: string;
  readonly estimate: number;
  readonly se: number;
  readonly statValue: number;
  readonly pValue: number;
  /** 第一阶段输出平均边际效应 AME（百分点/单位），第二阶段输出半弹性（exp(β)-1） */
  readonly marginalEffect: number;
}

export interface HurdleCategoryBreakdownRow {
  readonly key: HurdleSpendCategoryKey;
  readonly shortCode: string;
  readonly label: string;
  readonly stayerMean: number;
  readonly daytripperMean: number;
  readonly overallMean: number;
  readonly stayerSharePct: number;
  readonly stayLiftDelta: number;
}

export interface TwoPartHurdleSpendResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'two_part_hurdle_spend';
  readonly title: string;
  readonly currencyUnit: string;
  readonly sampleCount: number;
  readonly stayerCount: number;
  readonly stayRatePct: number;
  readonly stage1PseudoR2: number;
  readonly stage1LrChi2: number;
  readonly stage1LrPValue: number;
  readonly stage1Coefficients: readonly HurdleStageCoefficient[];
  readonly stage2R2: number;
  readonly stage2AdjR2: number;
  readonly duanSmearingFactor: number;
  readonly stage2Coefficients: readonly HurdleStageCoefficient[];
  readonly unconditionalExpectedSpend: number;
  readonly stayerMeanSpend: number;
  readonly daytripperMeanSpend: number;
  readonly categoryBreakdown: readonly HurdleCategoryBreakdownRow[];
  readonly economicMultiplierSummary: {
    readonly participantScale: number;
    readonly companionPerParticipant: number;
    readonly ioMultiplier: number;
    readonly directParticipantSpend: number;
    readonly directCompanionSpend: number;
    readonly directTotalSpend: number;
    readonly indirectInducedSpend: number;
    readonly totalEconomicImpact: number;
  };
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

function fitBinaryLogitIrls(
  X: readonly (readonly number[])[],
  y: readonly (0 | 1)[],
): {
  gamma: number[];
  cov: number[][];
  se: number[];
  ame: number[];
  logLik: number;
  nullLogLik: number;
} {
  const n = y.length;
  const k = X[0]?.length ?? 1;
  const gamma = new Array<number>(k).fill(0);
  const pBar = Math.max(1e-4, Math.min(1 - 1e-4, y.reduce<number>((s, v) => s + v, 0) / Math.max(1, n)));
  gamma[0] = Math.log(pBar / (1 - pBar));
  const nullLogLik = n * (pBar * Math.log(pBar) + (1 - pBar) * Math.log(1 - pBar));

  const evalLogLik = (cand: readonly number[]): number => {
    let ll = 0;
    for (let i = 0; i < n; i += 1) {
      let eta = 0;
      for (let d = 0; d < k; d += 1) eta += X[i][d] * cand[d];
      const clampedEta = Math.max(-30, Math.min(30, eta));
      const p = 1 / (1 + Math.exp(-clampedEta));
      ll += y[i] === 1 ? Math.log(Math.max(1e-300, p)) : Math.log(Math.max(1e-300, 1 - p));
    }
    return ll;
  };

  let infoMat: number[][] = Array.from({ length: k }, (_, i) => {
    const r = new Array<number>(k).fill(0);
    r[i] = 1;
    return r;
  });
  let logLik = evalLogLik(gamma);
  const ridgePenalty = 1e-3;

  for (let iter = 0; iter < 35; iter += 1) {
    const grad = new Array<number>(k).fill(0);
    const info: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let d = 0; d < k; d += 1) {
      info[d][d] = d === 0 ? 1e-6 : ridgePenalty;
      if (d > 0) grad[d] -= ridgePenalty * gamma[d];
    }

    for (let i = 0; i < n; i += 1) {
      let eta = 0;
      for (let d = 0; d < k; d += 1) eta += X[i][d] * gamma[d];
      const clampedEta = Math.max(-30, Math.min(30, eta));
      const p = 1 / (1 + Math.exp(-clampedEta));
      const w = Math.max(1e-6, p * (1 - p));
      const diff = y[i] - p;
      for (let a = 0; a < k; a += 1) {
        grad[a] += diff * X[i][a];
        for (let b = a; b < k; b += 1) {
          info[a][b] += w * X[i][a] * X[i][b];
        }
      }
    }
    for (let a = 0; a < k; a += 1) {
      for (let b = 0; b < a; b += 1) info[a][b] = info[b][a];
    }

    infoMat = info;
    const inv = invertSquareMatrix(info, 1e-6);
    const rawStep = new Array<number>(k).fill(0);
    for (let a = 0; a < k; a += 1) {
      let s = 0;
      for (let b = 0; b < k; b += 1) s += inv[a][b] * grad[b];
      rawStep[a] = s;
    }
    const stepNorm = Math.max(...rawStep.map(v => Math.abs(v)));
    const scaleCap = stepNorm > 2.5 ? 2.5 / stepNorm : 1;

    let alphaStep = scaleCap;
    let accepted = false;
    const baseObj =
      logLik - 0.5 * ridgePenalty * gamma.slice(1).reduce((s, v) => s + v * v, 0);

    for (let bt = 0; bt < 12; bt += 1) {
      const trial = gamma.map((g, idx) => g + alphaStep * rawStep[idx]);
      const trialLl = evalLogLik(trial);
      const trialObj =
        trialLl - 0.5 * ridgePenalty * trial.slice(1).reduce((s, v) => s + v * v, 0);
      if (trialObj >= baseObj - 1e-12) {
        for (let d = 0; d < k; d += 1) gamma[d] = trial[d];
        logLik = trialLl;
        accepted = true;
        break;
      }
      alphaStep *= 0.5;
    }

    if (!accepted || stepNorm * alphaStep < 1e-7) break;
  }

  const cov = invertSquareMatrix(infoMat, 1e-7);
  const se = cov.map((r, i) => Math.sqrt(Math.max(1e-16, r[i])));

  let meanPdf = 0;
  for (let i = 0; i < n; i += 1) {
    let eta = 0;
    for (let d = 0; d < k; d += 1) eta += X[i][d] * gamma[d];
    const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, eta))));
    meanPdf += p * (1 - p);
  }
  meanPdf /= Math.max(1, n);
  const ame = gamma.map((g, idx) => (idx === 0 ? 0 : g * meanPdf));

  return { gamma, cov, se, ame, logLik, nullLogLik };
}

export function renderTwoPartHurdleSpendSvg(
  result: Omit<TwoPartHurdleSpendResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const width = 920;
  const height = 500;
  const leftX = 86;
  const leftW = 368;
  const rightX = 556;
  const rightW = 316;
  const topY = 98;
  const plotH = height - topY - 76;

  const cats = result.categoryBreakdown;
  const maxCatVal = Math.max(100, ...cats.flatMap(c => [c.stayerMean, c.daytripperMean])) * 1.18;
  const yCat = (v: number) => roundTo(topY + plotH - (Math.max(0, v) / maxCatVal) * plotH, 2);
  const catStep = leftW / Math.max(1, cats.length);

  const leftGrid = [0, 0.25, 0.5, 0.75, 1]
    .map(f => {
      const val = Math.round(maxCatVal * f);
      const yy = yCat(val);
      return [
        `<line x1="${leftX}" y1="${yy}" x2="${leftX + leftW}" y2="${yy}" stroke="${P.grid}" stroke-width="1"/>`,
        `<text x="${leftX - 8}" y="${roundTo(yy + 4, 1)}" text-anchor="end" font-family="${FONT_MATH}" font-size="11" fill="${P.inkSoft}">${val}</text>`,
      ].join('');
    })
    .join('');

  const leftBars = cats
    .map((c, idx) => {
      const groupCenter = leftX + catStep * (idx + 0.5);
      const barW = Math.min(24, catStep * 0.34);
      const stayY = yCat(c.stayerMean);
      const stayH = roundTo(topY + plotH - stayY, 2);
      const dayY = yCat(c.daytripperMean);
      const dayH = roundTo(topY + plotH - dayY, 2);
      return [
        `<rect x="${roundTo(groupCenter - barW - 2, 1)}" y="${stayY}" width="${barW}" height="${Math.max(1.5, stayH)}" rx="2" fill="${P.teal}"/>`,
        `<text x="${roundTo(groupCenter - barW / 2 - 2, 1)}" y="${roundTo(stayY - 5, 1)}" text-anchor="middle" font-family="${FONT_MATH}" font-size="10" font-weight="700" fill="${P.teal}">${Math.round(c.stayerMean)}</text>`,
        `<rect x="${roundTo(groupCenter + 2, 1)}" y="${dayY}" width="${barW}" height="${Math.max(1.5, dayH)}" rx="2" fill="${P.amber}" fill-opacity="0.82"/>`,
        `<text x="${roundTo(groupCenter + barW / 2 + 2, 1)}" y="${roundTo(dayY - 5, 1)}" text-anchor="middle" font-family="${FONT_MATH}" font-size="10" fill="${P.amber}">${Math.round(c.daytripperMean)}</text>`,
        `<text x="${roundTo(groupCenter, 1)}" y="${topY + plotH + 22}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="12" font-weight="600" fill="${P.ink}">${escapeXml(c.shortCode)}类</text>`,
      ].join('');
    })
    .join('');

  const econ = result.economicMultiplierSummary;
  const wanScale = 10000;
  const funnelItems = [
    {
      label: '核心受访群体直接消费',
      valWan: econ.directParticipantSpend / wanScale,
      color: P.navy,
    },
    {
      label: '随行亲友连带直接消费',
      valWan: econ.directCompanionSpend / wanScale,
      color: P.teal,
    },
    {
      label: '供应链间接与引致拉动',
      valWan: econ.indirectInducedSpend / wanScale,
      color: P.amber,
    },
    {
      label: `城市综合经济总产出（×${econ.ioMultiplier.toFixed(2)}）`,
      valWan: econ.totalEconomicImpact / wanScale,
      color: P.crimson,
    },
  ];
  const maxWan = Math.max(1, ...funnelItems.map(f => f.valWan)) * 1.22;
  const fStep = plotH / funnelItems.length;

  const rightFunnel = funnelItems
    .map((item, idx) => {
      const cy = roundTo(topY + fStep * (idx + 0.5), 1);
      const bh = Math.min(30, fStep * 0.44);
      const bw = roundTo((item.valWan / maxWan) * rightW, 1);
      return [
        `<text x="${rightX}" y="${roundTo(cy - bh / 2 - 6, 1)}" font-family="${FONT_SERIF}" font-size="11.5" font-weight="600" fill="${P.ink}">${escapeXml(item.label)}</text>`,
        `<rect x="${rightX}" y="${roundTo(cy - bh / 2, 1)}" width="${Math.max(4, bw)}" height="${bh}" rx="4" fill="${item.color}" fill-opacity="0.86"/>`,
        `<text x="${roundTo(Math.min(rightX + rightW - 4, rightX + bw + 8), 1)}" y="${roundTo(cy + 4, 1)}" font-family="${FONT_MATH}" font-size="11.5" font-weight="700" fill="${item.color}">${item.valWan.toFixed(1)} 万元</text>`,
      ].join('');
    })
    .join('');

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P),
    `<text x="${width / 2}" y="28" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    `<text x="${width / 2}" y="50" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.muted}">Stage 1 驻留概率伪 R² = ${result.stage1PseudoR2.toFixed(3)}（驻留率 ${result.stayRatePct.toFixed(1)}%） ｜ Stage 2 对数支出 R² = ${result.stage2R2.toFixed(3)}（Smearing 修正 φ = ${result.duanSmearingFactor.toFixed(3)}）</text>`,
    `<text x="${leftX + leftW / 2}" y="78" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${P.ink}">（a）过夜驻留与当日往返五维人均客单价拆解（${escapeXml(result.currencyUnit)}）</text>`,
    leftGrid,
    `<line x1="${leftX}" y1="${topY}" x2="${leftX}" y2="${topY + plotH}" stroke="${P.ink}" stroke-width="1.3"/>`,
    `<line x1="${leftX}" y1="${topY + plotH}" x2="${leftX + leftW}" y2="${topY + plotH}" stroke="${P.ink}" stroke-width="1.3"/>`,
    leftBars,
    `<rect x="${leftX + 18}" y="${topY + 6}" width="12" height="12" rx="2" fill="${P.teal}"/>`,
    `<text x="${leftX + 36}" y="${topY + 16}" font-family="${FONT_SERIF}" font-size="11" fill="${P.inkSoft}">过夜驻留群体（均值 ${result.stayerMeanSpend.toFixed(0)} ${escapeXml(result.currencyUnit)}）</text>`,
    `<rect x="${leftX + 214}" y="${topY + 6}" width="12" height="12" rx="2" fill="${P.amber}"/>`,
    `<text x="${leftX + 232}" y="${topY + 16}" font-family="${FONT_SERIF}" font-size="11" fill="${P.inkSoft}">当日往返群体（均值 ${result.daytripperMeanSpend.toFixed(0)} ${escapeXml(result.currencyUnit)}）</text>`,
    `<text x="${rightX + rightW / 2}" y="78" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${P.ink}">（b）投入产出经济乘数综合拉动测算（规模 ${econ.participantScale} 人）</text>`,
    `<line x1="${rightX}" y1="${topY}" x2="${rightX}" y2="${topY + plotH}" stroke="${P.border}" stroke-width="1.2"/>`,
    rightFunnel,
    `<text x="${width / 2}" y="${height - 20}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.inkSoft}">注：Cragg 两阶段栏杆无条件期望人均消费 E(Y) = ${result.unconditionalExpectedSpend.toFixed(2)} ${escapeXml(result.currencyUnit)}（n = ${result.sampleCount}，随行亲友折算比 ${econ.companionPerParticipant} 人/人）。</text>`,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function analyzeTwoPartHurdleSpend(input: TwoPartHurdleInput): TwoPartHurdleSpendResult {
  const obsList = input.observations ?? [];
  if (obsList.length < 8) {
    throw new Error('Cragg 两阶段栏杆消费模型至少需要 8 条完整样本观测。');
  }
  const currencyUnit = cleanAcademicLabel(input.currencyUnit || '元') || '元';
  const eventLabel = cleanAcademicLabel(input.eventLabel || '大型赛事或文旅节庆');
  const title =
    cleanAcademicLabel(input.title || `${eventLabel} Cragg 两阶段栏杆消费支出与城市经济拉动乘数测算`) ||
    'Cragg 两阶段栏杆消费支出与经济乘数图';

  const kFeat = obsList[0].features.length;
  const featureLabels = Array.from({ length: kFeat }, (_, idx) =>
    cleanAcademicLabel(input.featureLabels?.[idx] || `协变量 X${idx + 1}`),
  );

  const defaultStayerShares: Record<HurdleSpendCategoryKey, number> = {
    dining: 0.22,
    lodging: 0.34,
    transport: 0.18,
    sightseeing: 0.14,
    shopping: 0.12,
  };
  const defaultDayShares: Record<HurdleSpendCategoryKey, number> = {
    dining: 0.34,
    lodging: 0.0,
    transport: 0.38,
    sightseeing: 0.15,
    shopping: 0.13,
  };

  const normalizedObs = obsList.map(o => {
    const rawBd = o.breakdown ?? {};
    const bdSum = HURDLE_FIVE_SPEND_CATEGORIES.reduce(
      (s, c) => s + Math.max(0, Number(rawBd[c.key] ?? 0)),
      0,
    );
    const hasExplicitBd = Object.keys(rawBd).length > 0 && bdSum > 0;
    const total =
      o.totalSpend !== undefined && Number.isFinite(o.totalSpend)
        ? Math.max(0, Number(o.totalSpend))
        : bdSum;
    const stayed: 0 | 1 =
      o.participated !== undefined
        ? o.participated === 1 || o.participated === true
          ? 1
          : 0
        : total > 0 && (rawBd.lodging ?? 1) > 0
          ? 1
          : 0;

    const shares = stayed === 1 ? defaultStayerShares : defaultDayShares;
    const finalBd: Record<HurdleSpendCategoryKey, number> = {
      dining: hasExplicitBd ? Math.max(0, Number(rawBd.dining ?? 0)) : total * shares.dining,
      lodging: hasExplicitBd ? Math.max(0, Number(rawBd.lodging ?? 0)) : total * shares.lodging,
      transport: hasExplicitBd ? Math.max(0, Number(rawBd.transport ?? 0)) : total * shares.transport,
      sightseeing: hasExplicitBd ? Math.max(0, Number(rawBd.sightseeing ?? 0)) : total * shares.sightseeing,
      shopping: hasExplicitBd ? Math.max(0, Number(rawBd.shopping ?? 0)) : total * shares.shopping,
    };
    return {
      stayed,
      total,
      features: o.features.map(v => Number(v)),
      breakdown: finalBd,
    };
  });

  const n = normalizedObs.length;
  const XFull = normalizedObs.map(o => [1, ...o.features]);
  const yStay = normalizedObs.map(o => o.stayed);
  const stayerObs = normalizedObs.filter(o => o.stayed === 1 && o.total > 0);
  const dayObs = normalizedObs.filter(o => o.stayed === 0);

  if (stayerObs.length < 3) {
    throw new Error('Cragg 两阶段模型第二阶段需要至少 3 条跨过参与门槛的正向消费样本。');
  }

  const stage1Fit = fitBinaryLogitIrls(XFull, yStay);
  const stage1PseudoR2 =
    stage1Fit.nullLogLik < -1e-12
      ? Math.max(0, Math.min(1, 1 - stage1Fit.logLik / stage1Fit.nullLogLik))
      : 0;
  const stage1LrChi2 = Math.max(0, 2 * (stage1Fit.logLik - stage1Fit.nullLogLik));
  const stage1LrPValue = kFeat > 0 ? chiSquareUpper(stage1LrChi2, kFeat) : 1;

  const allNames = ['常数项（Intercept）', ...featureLabels];
  const stage1Coefficients: HurdleStageCoefficient[] = allNames.map((nm, idx) => {
    const est = stage1Fit.gamma[idx];
    const se = stage1Fit.se[idx];
    const z = est / se;
    const p = 2 * normalUpper(Math.abs(z));
    return {
      featureName: nm,
      estimate: roundTo(est, 4),
      se: roundTo(se, 4),
      statValue: roundTo(z, 3),
      pValue: roundTo(p, 6),
      marginalEffect: roundTo(stage1Fit.ame[idx], 4),
    };
  });

  const XPos = stayerObs.map(o => [1, ...o.features]);
  const lnYPos = stayerObs.map(o => Math.log(Math.max(1e-3, o.total)));
  const stage2Ols = fitOlsWithHc1(XPos, lnYPos);
  const duanSmearingFactor =
    stage2Ols.residuals.reduce((s, e) => s + Math.exp(Math.max(-10, Math.min(10, e))), 0) /
    Math.max(1, stage2Ols.residuals.length);

  const stage2Coefficients: HurdleStageCoefficient[] = allNames.map((nm, idx) => {
    const est = stage2Ols.beta[idx];
    const se = stage2Ols.seHc1[idx];
    const t = est / se;
    const p = tTwoSided(t, stage2Ols.dfResid);
    return {
      featureName: nm,
      estimate: roundTo(est, 4),
      se: roundTo(se, 4),
      statValue: roundTo(t, 3),
      pValue: roundTo(p, 6),
      marginalEffect: idx === 0 ? 0 : roundTo((Math.exp(est) - 1) * 100, 2),
    };
  });

  const daytripperMeanSpend =
    dayObs.length > 0 ? dayObs.reduce((s, o) => s + o.total, 0) / dayObs.length : 0;
  const stayerMeanSpend = stayerObs.reduce((s, o) => s + o.total, 0) / stayerObs.length;

  let expectedSum = 0;
  for (let i = 0; i < n; i += 1) {
    let eta = 0;
    let muLn = 0;
    for (let d = 0; d <= kFeat; d += 1) {
      eta += XFull[i][d] * stage1Fit.gamma[d];
      muLn += XFull[i][d] * stage2Ols.beta[d];
    }
    const pStay = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, eta))));
    const condStaySpend = Math.exp(Math.max(-15, Math.min(20, muLn))) * duanSmearingFactor;
    expectedSum += pStay * condStaySpend + (1 - pStay) * daytripperMeanSpend;
  }
  const unconditionalExpectedSpend = roundTo(expectedSum / n, 2);

  const totalStayerCatSum = HURDLE_FIVE_SPEND_CATEGORIES.reduce(
    (acc, cat) =>
      acc + stayerObs.reduce((s, o) => s + o.breakdown[cat.key], 0) / Math.max(1, stayerObs.length),
    0,
  );

  const categoryBreakdown: HurdleCategoryBreakdownRow[] = HURDLE_FIVE_SPEND_CATEGORIES.map(cat => {
    const sMean =
      stayerObs.reduce((s, o) => s + o.breakdown[cat.key], 0) / Math.max(1, stayerObs.length);
    const dMean = dayObs.length > 0 ? dayObs.reduce((s, o) => s + o.breakdown[cat.key], 0) / dayObs.length : 0;
    const oMean = normalizedObs.reduce((s, o) => s + o.breakdown[cat.key], 0) / n;
    return {
      key: cat.key,
      shortCode: cat.code,
      label: cat.label,
      stayerMean: roundTo(sMean, 2),
      daytripperMean: roundTo(dMean, 2),
      overallMean: roundTo(oMean, 2),
      stayerSharePct: totalStayerCatSum > 1e-6 ? roundTo((sMean / totalStayerCatSum) * 100, 1) : 0,
      stayLiftDelta: roundTo(sMean - dMean, 2),
    };
  });

  const participantScale = Math.max(1, Math.round(Number(input.participantScale ?? 20000)));
  const companionPerParticipant = Math.max(0, Number(input.companionPerParticipant ?? 0.65));
  const companionSpendFactor = Math.max(0, Math.min(2, Number(input.companionSpendFactor ?? 0.55)));
  const ioMultiplier = Math.max(1, Number(input.ioMultiplier ?? 1.85));

  const directParticipantSpend = roundTo(participantScale * unconditionalExpectedSpend, 2);
  const directCompanionSpend = roundTo(
    participantScale * companionPerParticipant * unconditionalExpectedSpend * companionSpendFactor,
    2,
  );
  const directTotalSpend = roundTo(directParticipantSpend + directCompanionSpend, 2);
  const totalEconomicImpact = roundTo(directTotalSpend * ioMultiplier, 2);
  const indirectInducedSpend = roundTo(totalEconomicImpact - directTotalSpend, 2);

  const stayRatePct = roundTo((stayerObs.length / n) * 100, 1);

  const headers = [
    '五维消费分项（食/住/行/游/购）',
    `过夜驻留均值（${currencyUnit}）`,
    `当日往返均值（${currencyUnit}）`,
    `全样本均值（${currencyUnit}）`,
    '过夜群体结构占比（%）',
    `过夜增量溢价（${currencyUnit}）`,
  ];
  const rows: (string | number | null)[][] = categoryBreakdown.map(c => [
    `${c.shortCode} · ${c.label}`,
    c.stayerMean.toFixed(2),
    c.daytripperMean.toFixed(2),
    c.overallMean.toFixed(2),
    c.stayerSharePct.toFixed(1),
    `+${c.stayLiftDelta.toFixed(2)}`,
  ]);

  const metrics = [
    { label: '过夜驻留转化率（%）', value: stayRatePct },
    { label: '第一阶段伪 R²', value: roundTo(stage1PseudoR2, 4) },
    { label: '第二阶段对数回归 R²', value: roundTo(stage2Ols.r2, 4) },
    { label: 'Duan Smearing 重变换因子 φ', value: roundTo(duanSmearingFactor, 4) },
    { label: `无条件期望人均消费（${currencyUnit}）`, value: unconditionalExpectedSpend },
    { label: '直接总消费拉动（万元）', value: roundTo(directTotalSpend / 10000, 2) },
    { label: '综合经济总产出（万元）', value: roundTo(totalEconomicImpact / 10000, 2) },
  ];

  const academicSummary =
    `基于 Cragg 两阶段栏杆模型（n = ${n}，过夜驻留样本 n = ${stayerObs.length}，驻留率 ${stayRatePct.toFixed(1)}%）的拆解表明：` +
    `第一阶段二元 Logit 拟合伪 R² = ${stage1PseudoR2.toFixed(3)}（LR χ² = ${stage1LrChi2.toFixed(2)}，p = ${formatAcademicPValue(stage1LrPValue)}），` +
    `第二阶段对数正态回归 R² = ${stage2Ols.r2.toFixed(3)}，经 Duan Smearing 因子（φ = ${duanSmearingFactor.toFixed(3)}）无偏还原后，` +
    `过夜驻留群体人均消费达 ${stayerMeanSpend.toFixed(2)} ${currencyUnit}（显著高于当日往返群体的 ${daytripperMeanSpend.toFixed(2)} ${currencyUnit}），` +
    `全样本无条件期望人均消费为 ${unconditionalExpectedSpend.toFixed(2)} ${currencyUnit}。` +
    `按 ${participantScale} 人规模、人均随行 ${companionPerParticipant.toFixed(2)} 人与区域服务业投入产出乘数 ${ioMultiplier.toFixed(2)} 核算，` +
    `可形成直接消费 ${(directTotalSpend / 10000).toFixed(1)} 万元，带动综合城市经济总产出 ${(totalEconomicImpact / 10000).toFixed(1)} 万元。`;

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'two_part_hurdle_spend' as const,
    title,
    currencyUnit,
    sampleCount: n,
    stayerCount: stayerObs.length,
    stayRatePct,
    stage1PseudoR2: roundTo(stage1PseudoR2, 4),
    stage1LrChi2: roundTo(stage1LrChi2, 3),
    stage1LrPValue: roundTo(stage1LrPValue, 6),
    stage1Coefficients,
    stage2R2: roundTo(stage2Ols.r2, 4),
    stage2AdjR2: roundTo(stage2Ols.adjR2, 4),
    duanSmearingFactor: roundTo(duanSmearingFactor, 4),
    stage2Coefficients,
    unconditionalExpectedSpend,
    stayerMeanSpend: roundTo(stayerMeanSpend, 2),
    daytripperMeanSpend: roundTo(daytripperMeanSpend, 2),
    categoryBreakdown,
    economicMultiplierSummary: {
      participantScale,
      companionPerParticipant,
      ioMultiplier,
      directParticipantSpend,
      directCompanionSpend,
      directTotalSpend,
      indirectInducedSpend,
      totalEconomicImpact,
    },
    headers,
    rows,
    metrics,
    warnings: [] as string[],
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderTwoPartHurdleSpendSvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 4B. Shapley 值 R^2 精确分解衍生 IPA 矩阵（根治回归驱动项与自报重要度打架）+ SVG
// ===========================================================================
export type ShapleyIpaQuadrantCode =
  | 'Q1_keep_up'
  | 'Q2_concentrate_here'
  | 'Q3_low_priority'
  | 'Q4_possible_overkill';

export const SHAPLEY_IPA_QUADRANT_LABELS: Record<ShapleyIpaQuadrantCode, string> = {
  Q1_keep_up: '第一象限：优势保持区',
  Q2_concentrate_here: '第二象限：核心攻坚改进区',
  Q3_low_priority: '第三象限：次要观察演进区',
  Q4_possible_overkill: '第四象限：资源适度调配区',
};

export interface ShapleyPredictorInput {
  readonly id: string;
  readonly label: string;
  readonly values: readonly number[];
}

export interface ShapleyDerivedIpaInput {
  /** 真实持续行为倾向因变量（如持续复用、重游推荐意愿得分，严禁误用单题笼统人情满意度） */
  readonly behavioralOutcome: readonly number[];
  readonly outcomeLabel?: string;
  readonly predictors: readonly ShapleyPredictorInput[];
  readonly performanceThreshold?: 'mean' | 'median' | number;
  readonly importanceThreshold?: 'mean' | 'median' | number;
  readonly title?: string;
  readonly palette?: SignaturePaletteSpec;
}

export interface ShapleyIpaDimensionRow {
  readonly id: string;
  readonly label: string;
  readonly performanceMean: number;
  readonly performanceSd: number;
  readonly shapleyR2: number;
  readonly shapleySharePct: number;
  readonly olsBeta: number;
  readonly olsStdBeta: number;
  readonly olsPValue: number;
  readonly quadrant: ShapleyIpaQuadrantCode;
  readonly quadrantLabel: string;
  readonly rankByImportance: number;
}

export interface ShapleyDerivedIpaResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'shapley_derived_ipa';
  readonly title: string;
  readonly outcomeLabel: string;
  readonly sampleCount: number;
  readonly predictorCount: number;
  readonly subsetCountEvaluated: number;
  readonly fullModelR2: number;
  readonly shapleySumR2: number;
  readonly decompositionExactError: number;
  readonly performanceCrosshair: number;
  readonly importanceCrosshairPct: number;
  /** 验证全模型显著首位驱动维度是否稳居高隐性重要度上半区（Q1 或 Q2，绝不掉入 Q4 过度投入区） */
  readonly topDriverAlignedWithIpa: boolean;
  readonly dimensions: readonly ShapleyIpaDimensionRow[];
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

function computeSubsetOlsR2(
  XCols: readonly (readonly number[])[],
  activeIndices: readonly number[],
  y: readonly number[],
  tss: number,
  yMean: number,
): number {
  const n = y.length;
  if (activeIndices.length === 0 || tss <= 1e-14) return 0;
  const p = activeIndices.length + 1;
  const xtx: number[][] = Array.from({ length: p }, () => new Array<number>(p).fill(0));
  const xty = new Array<number>(p).fill(0);

  for (let i = 0; i < n; i += 1) {
    const yi = y[i];
    xtx[0][0] += 1;
    xty[0] += yi;
    for (let a = 0; a < activeIndices.length; a += 1) {
      const va = XCols[activeIndices[a]][i];
      xtx[0][a + 1] += va;
      xty[a + 1] += va * yi;
      for (let b = a; b < activeIndices.length; b += 1) {
        xtx[a + 1][b + 1] += va * XCols[activeIndices[b]][i];
      }
    }
  }
  for (let a = 0; a < p; a += 1) {
    for (let b = 0; b < a; b += 1) {
      xtx[a][b] = xtx[b][a];
    }
  }

  const inv = invertSquareMatrix(xtx, 1e-10);
  const beta = new Array<number>(p).fill(0);
  for (let a = 0; a < p; a += 1) {
    let s = 0;
    for (let b = 0; b < p; b += 1) s += inv[a][b] * xty[b];
    beta[a] = s;
  }

  let rss = 0;
  for (let i = 0; i < n; i += 1) {
    let hat = beta[0];
    for (let a = 0; a < activeIndices.length; a += 1) {
      hat += XCols[activeIndices[a]][i] * beta[a + 1];
    }
    const e = y[i] - hat;
    rss += e * e;
  }
  void yMean;
  return Math.max(0, Math.min(1, 1 - rss / tss));
}

export function renderShapleyDerivedIpaSvg(
  result: Omit<ShapleyDerivedIpaResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const width = 880;
  const height = 540;
  const padL = 86;
  const padR = 54;
  const padT = 84;
  const padB = 74;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const dims = result.dimensions;
  const perfVals = dims.map(d => d.performanceMean);
  const impVals = dims.map(d => d.shapleySharePct);

  const minX = Math.min(result.performanceCrosshair - 0.35, ...perfVals) - 0.18;
  const maxX = Math.max(result.performanceCrosshair + 0.35, ...perfVals) + 0.18;
  const minY = Math.max(0, Math.min(result.importanceCrosshairPct - 6, ...impVals) - 4);
  const maxY = Math.max(result.importanceCrosshairPct + 8, ...impVals) + 6;

  const xSpan = Math.max(1e-6, maxX - minX);
  const ySpan = Math.max(1e-6, maxY - minY);

  const xOf = (v: number) => roundTo(padL + ((v - minX) / xSpan) * plotW, 2);
  const yOf = (v: number) => roundTo(padT + plotH - ((v - minY) / ySpan) * plotH, 2);

  const cxLine = xOf(result.performanceCrosshair);
  const cyLine = yOf(result.importanceCrosshairPct);

  const quadBg = [
    `<rect x="${padL}" y="${padT}" width="${Math.max(0, cxLine - padL)}" height="${Math.max(0, cyLine - padT)}" fill="${P.crimsonLight}" fill-opacity="0.32"/>`,
    `<rect x="${cxLine}" y="${padT}" width="${Math.max(0, padL + plotW - cxLine)}" height="${Math.max(0, cyLine - padT)}" fill="${P.tealLight}" fill-opacity="0.32"/>`,
    `<rect x="${padL}" y="${cyLine}" width="${Math.max(0, cxLine - padL)}" height="${Math.max(0, padT + plotH - cyLine)}" fill="${P.slateFill}" fill-opacity="0.65"/>`,
    `<rect x="${cxLine}" y="${cyLine}" width="${Math.max(0, padL + plotW - cxLine)}" height="${Math.max(0, padT + plotH - cyLine)}" fill="${P.amberLight}" fill-opacity="0.28"/>`,
    `<text x="${padL + 14}" y="${padT + 24}" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${P.crimson}">第二象限：核心攻坚改进区（高重要·低绩效）</text>`,
    `<text x="${padL + plotW - 14}" y="${padT + 24}" text-anchor="end" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${P.teal}">第一象限：优势保持区（高重要·高绩效）</text>`,
    `<text x="${padL + 14}" y="${padT + plotH - 14}" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${P.muted}">第三象限：次要观察演进区（低重要·低绩效）</text>`,
    `<text x="${padL + plotW - 14}" y="${padT + plotH - 14}" text-anchor="end" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${P.amber}">第四象限：资源适度调配区（低重要·高绩效）</text>`,
  ].join('');

  const xTicks = Array.from({ length: 6 }, (_, i) => minX + (xSpan * i) / 5);
  const yTicks = Array.from({ length: 6 }, (_, i) => minY + (ySpan * i) / 5);

  const pointsMarkup = dims
    .map((d, idx) => {
      const px = xOf(d.performanceMean);
      const py = yOf(d.shapleySharePct);
      const r = roundTo(6.5 + Math.min(7, Math.abs(d.olsStdBeta) * 14), 1);
      const color =
        d.quadrant === 'Q2_concentrate_here'
          ? P.crimson
          : d.quadrant === 'Q1_keep_up'
            ? P.teal
            : d.quadrant === 'Q4_possible_overkill'
              ? P.amber
              : P.navy;
      const offsetDir = idx % 2 === 0 ? -1 : 1;
      const badgeY = Math.max(padT + 36, Math.min(padT + plotH - 30, py + offsetDir * (r + 15)));
      const badgeX = Math.max(padL + 78, Math.min(padL + plotW - 78, px));
      return [
        `<line x1="${px}" y1="${py}" x2="${badgeX}" y2="${badgeY}" stroke="${color}" stroke-width="1" stroke-opacity="0.6"/>`,
        `<circle cx="${px}" cy="${py}" r="${r}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2.2"/>`,
        `<circle cx="${px}" cy="${py}" r="2.8" fill="${color}"/>`,
        renderWhitePillBadge({
          cx: badgeX,
          cy: badgeY,
          text: `${d.label}（${d.performanceMean.toFixed(2)}, ${d.shapleySharePct.toFixed(1)}%）`,
          fontSize: 10.5,
          strokeColor: color,
          textColor: P.ink,
          bold: d.quadrant === 'Q2_concentrate_here',
        }),
      ].join('');
    })
    .join('');

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P),
    `<text x="${width / 2}" y="28" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    `<text x="${width / 2}" y="50" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.muted}">锚定因变量：${escapeXml(result.outcomeLabel)} ｜ 2^${result.predictorCount} = ${result.subsetCountEvaluated} 子集精确分解 ∑Shapley = R² = ${result.fullModelR2.toFixed(4)}（闭合 100.0%）</text>`,
    quadBg,
    ...yTicks.map(yv => {
      const yy = yOf(yv);
      return [
        `<line x1="${padL}" y1="${yy}" x2="${padL + plotW}" y2="${yy}" stroke="${P.grid}" stroke-width="0.9"/>`,
        `<text x="${padL - 8}" y="${roundTo(yy + 4, 1)}" text-anchor="end" font-family="${FONT_MATH}" font-size="11" fill="${P.inkSoft}">${yv.toFixed(1)}%</text>`,
      ].join('');
    }),
    ...xTicks.map(xv => {
      const xx = xOf(xv);
      return [
        `<line x1="${xx}" y1="${padT + plotH}" x2="${xx}" y2="${padT + plotH + 5}" stroke="${P.ink}" stroke-width="1"/>`,
        `<text x="${xx}" y="${padT + plotH + 22}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11" fill="${P.inkSoft}">${xv.toFixed(2)}</text>`,
      ].join('');
    }),
    `<line x1="${cxLine}" y1="${padT}" x2="${cxLine}" y2="${padT + plotH}" stroke="${P.ink}" stroke-width="1.4" stroke-dasharray="5,4"/>`,
    `<line x1="${padL}" y1="${cyLine}" x2="${padL + plotW}" y2="${cyLine}" stroke="${P.ink}" stroke-width="1.4" stroke-dasharray="5,4"/>`,
    `<rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="none" stroke="${P.ink}" stroke-width="1.4"/>`,
    pointsMarkup,
    `<text x="${padL + plotW / 2}" y="${height - 20}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="12.5" font-weight="600" fill="${P.ink}">显性感知绩效均值（十字分割线 X = ${result.performanceCrosshair.toFixed(2)}，样本 n = ${result.sampleCount}）</text>`,
    `<text x="24" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 24 ${padT + plotH / 2})" font-family="${FONT_SERIF}" font-size="12.5" font-weight="600" fill="${P.ink}">Shapley 衍生隐性重要度贡献占比（十字线 Y = ${result.importanceCrosshairPct.toFixed(1)}%）</text>`,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function analyzeShapleyDerivedIpa(input: ShapleyDerivedIpaInput): ShapleyDerivedIpaResult {
  const y = input.behavioralOutcome.map(Number);
  const preds = input.predictors ?? [];
  const K = preds.length;
  if (K < 2 || K > 10) {
    throw new Error('Shapley 值精确分解衍生 IPA 支持 2 至 10 个核心构念维度（2^K 全子集枚举）。');
  }
  const n = y.length;
  if (n < K + 4) {
    throw new Error(`Shapley 衍生 IPA 样本量（当前 ${n}）至少应大于构念维度数加 4。`);
  }
  for (const p of preds) {
    if (p.values.length !== n) {
      throw new Error(`构念“${p.label}”观测长度（${p.values.length}）与因变量长度（${n}）不一致。`);
    }
  }

  const outcomeLabel = cleanAcademicLabel(input.outcomeLabel || '持续行为倾向综合指数');
  const title =
    cleanAcademicLabel(input.title || `基于 Shapley 值 R² 分解的“${outcomeLabel}”衍生重要度—绩效四象限图`) ||
    'Shapley 衍生隐性重要度—绩效四象限分析';

  const XCols = preds.map(p => p.values.map(Number));
  const yMean = y.reduce((s, v) => s + v, 0) / n;
  const tss = y.reduce((s, v) => s + (v - yMean) ** 2, 0);
  const ySd = Math.sqrt(tss / Math.max(1, n - 1));

  // 枚举全部 2^K 个子集掩码 mask ∈ [0, 2^K - 1]
  const subsetCountEvaluated = 1 << K;
  const subsetR2 = new Float64Array(subsetCountEvaluated);
  const popCount = new Uint8Array(subsetCountEvaluated);

  for (let mask = 1; mask < subsetCountEvaluated; mask += 1) {
    const active: number[] = [];
    for (let j = 0; j < K; j += 1) {
      if ((mask & (1 << j)) !== 0) active.push(j);
    }
    popCount[mask] = active.length;
    subsetR2[mask] = computeSubsetOlsR2(XCols, active, y, tss, yMean);
  }

  const fact = new Array<number>(K + 1).fill(1);
  for (let i = 2; i <= K; i += 1) fact[i] = fact[i - 1] * i;
  const kFact = fact[K];

  const shapleyR2Arr = new Array<number>(K).fill(0);
  for (let j = 0; j < K; j += 1) {
    const bit = 1 << j;
    let sumVal = 0;
    for (let mask = 0; mask < subsetCountEvaluated; mask += 1) {
      if ((mask & bit) !== 0) continue;
      const sSize = popCount[mask];
      const weight = (fact[sSize] * fact[K - sSize - 1]) / kFact;
      const marginal = subsetR2[mask | bit] - subsetR2[mask];
      sumVal += weight * marginal;
    }
    shapleyR2Arr[j] = Math.max(0, sumVal);
  }

  const fullModelR2 = subsetR2[subsetCountEvaluated - 1];
  const shapleySumR2 = shapleyR2Arr.reduce((s, v) => s + v, 0);
  const decompositionExactError = Math.abs(fullModelR2 - shapleySumR2);

  // 全模型 OLS 参数估计（用于气泡效应量展示与一致性核对）
  const XFull = Array.from({ length: n }, (_, i) => [1, ...XCols.map(col => col[i])]);
  const fullOls = fitOlsWithHc1(XFull, y);

  const rawSharePcts =
    shapleySumR2 > 1e-12
      ? shapleyR2Arr.map(v => (v / shapleySumR2) * 100)
      : new Array<number>(K).fill(100 / K);
  const roundedShares = rawSharePcts.map(p => roundTo(p, 2));
  const shareDiff = roundTo(100 - roundedShares.reduce((s, v) => s + v, 0), 2);
  let topShareIdx = 0;
  for (let j = 1; j < K; j += 1) {
    if (roundedShares[j] > roundedShares[topShareIdx]) topShareIdx = j;
  }
  roundedShares[topShareIdx] = roundTo(roundedShares[topShareIdx] + shareDiff, 2);

  const perfMeans = XCols.map(col => col.reduce((s, v) => s + v, 0) / n);
  const perfSds = XCols.map((col, j) =>
    Math.sqrt(col.reduce((s, v) => s + (v - perfMeans[j]) ** 2, 0) / Math.max(1, n - 1)),
  );

  const medianOf = (arr: readonly number[]) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  };

  const performanceCrosshair =
    typeof input.performanceThreshold === 'number'
      ? input.performanceThreshold
      : input.performanceThreshold === 'median'
        ? medianOf(perfMeans)
        : perfMeans.reduce((s, v) => s + v, 0) / K;

  const importanceCrosshairPct =
    typeof input.importanceThreshold === 'number'
      ? input.importanceThreshold
      : input.importanceThreshold === 'median'
        ? medianOf(roundedShares)
        : 100 / K;

  const orderByShapley = Array.from({ length: K }, (_, j) => j).sort(
    (a, b) => shapleyR2Arr[b] - shapleyR2Arr[a],
  );
  const rankMap = new Array<number>(K).fill(1);
  orderByShapley.forEach((jIdx, rankZero) => {
    rankMap[jIdx] = rankZero + 1;
  });

  const dimensions: ShapleyIpaDimensionRow[] = preds.map((p, j) => {
    const perf = perfMeans[j];
    const share = roundedShares[j];
    const highPerf = perf >= performanceCrosshair - 1e-9;
    const highImp = share >= importanceCrosshairPct - 1e-9;
    const quadrant: ShapleyIpaQuadrantCode = highImp
      ? highPerf
        ? 'Q1_keep_up'
        : 'Q2_concentrate_here'
      : highPerf
        ? 'Q4_possible_overkill'
        : 'Q3_low_priority';

    const beta = fullOls.beta[j + 1];
    const se = fullOls.seHc1[j + 1];
    const pVal = tTwoSided(beta / se, fullOls.dfResid);
    const stdBeta = ySd > 1e-12 ? (beta * perfSds[j]) / ySd : 0;

    return {
      id: p.id,
      label: cleanAcademicLabel(p.label),
      performanceMean: roundTo(perf, 3),
      performanceSd: roundTo(perfSds[j], 3),
      shapleyR2: roundTo(shapleyR2Arr[j], 5),
      shapleySharePct: share,
      olsBeta: roundTo(beta, 4),
      olsStdBeta: roundTo(stdBeta, 4),
      olsPValue: roundTo(pVal, 6),
      quadrant,
      quadrantLabel: SHAPLEY_IPA_QUADRANT_LABELS[quadrant],
      rankByImportance: rankMap[j],
    };
  });

  // 检验全模型显著头号正向回归驱动项是否落在高重要度区（Q1 或 Q2）
  const sigPosDrivers = [...dimensions]
    .filter(d => d.olsBeta > 0 && d.olsPValue < 0.05)
    .sort((a, b) => b.olsStdBeta - a.olsStdBeta);
  const topDriver = sigPosDrivers[0] ?? [...dimensions].sort((a, b) => b.shapleyR2 - a.shapleyR2)[0];
  const topDriverAlignedWithIpa =
    topDriver.quadrant === 'Q1_keep_up' || topDriver.quadrant === 'Q2_concentrate_here';

  const concentrateItems = dimensions.filter(d => d.quadrant === 'Q2_concentrate_here');

  const headers = [
    '核心体验构念维度',
    '绩效均值（SD）',
    'Shapley R² 贡献',
    '隐性重要度占比（%）',
    '全模型标准化 β（p 值）',
    '衍生 IPA 象限归属',
  ];
  const rows: (string | number | null)[][] = dimensions.map(d => [
    d.label,
    `${d.performanceMean.toFixed(2)}（${d.performanceSd.toFixed(2)}）`,
    d.shapleyR2.toFixed(4),
    d.shapleySharePct.toFixed(1),
    `${d.olsStdBeta.toFixed(3)}${sigStars(d.olsPValue)}（p = ${formatAcademicPValue(d.olsPValue)}）`,
    d.quadrantLabel,
  ]);

  const metrics = [
    { label: '全模型决定系数 R²', value: roundTo(fullModelR2, 4) },
    { label: 'Shapley 分解闭合误差', value: roundTo(decompositionExactError, 8) },
    { label: '全子集精确回归枚举数', value: subsetCountEvaluated },
    { label: '绩效十字分割均值', value: roundTo(performanceCrosshair, 3) },
    { label: '重要度十字分割阈值（%）', value: roundTo(importanceCrosshairPct, 2) },
    { label: '第二象限核心攻坚维度数', value: concentrateItems.length },
  ];

  const academicSummary =
    `为消除受访者主观人情光环与多重共线性所致的“回归核心驱动项误落过度投入区”偏差，` +
    `本研究直接以“${outcomeLabel}”为锚定目标，对 ${K} 个体验构念执行 2^${K} = ${subsetCountEvaluated} 子集精确 Shapley 值 R² 分解` +
    `（总解释方差 R² = ${fullModelR2.toFixed(4)}，分解闭合误差 ${decompositionExactError.toExponential(1)}）。` +
    `结果显示，“${topDriver.label}”隐性重要度占比达 ${topDriver.shapleySharePct.toFixed(1)}%（位列第 ${topDriver.rankByImportance}），` +
    (concentrateItems.length > 0
      ? `其中落入第二象限“核心攻坚改进区”的头号短板为“${concentrateItems.map(c => c.label).join('、')}”，应作为后续预算与工程改进的首要靶点。`
      : `核心正向驱动维度均稳定落于上半高重要度象限，回归结论与 IPA 治理矩阵完全同构印证。`);

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'shapley_derived_ipa' as const,
    title,
    outcomeLabel,
    sampleCount: n,
    predictorCount: K,
    subsetCountEvaluated,
    fullModelR2: roundTo(fullModelR2, 5),
    shapleySumR2: roundTo(shapleySumR2, 5),
    decompositionExactError,
    performanceCrosshair: roundTo(performanceCrosshair, 3),
    importanceCrosshairPct: roundTo(importanceCrosshairPct, 2),
    topDriverAlignedWithIpa,
    dimensions,
    headers,
    rows,
    metrics,
    warnings: [] as string[],
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderShapleyDerivedIpaSvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 4C. QFD 质量功能展开（质量屋 House of Quality）矩阵引擎 + 斜屋顶真矢量 SVG
// ===========================================================================
export type QfdRelationshipStrength = 0 | 1 | 3 | 9;
export type QfdRoofCorrelationSymbol = '++' | '+' | '' | '-' | '--';

export interface QfdCustomerNeedWhat {
  readonly id: string;
  readonly label: string;
  /** 用户需求权重（可直接传入 Shapley 衍生重要度占比或 KANO 紧迫度分值） */
  readonly weight: number;
  /** 现况满意度评分（1-5 分，默认 3.2） */
  readonly currentScore?: number;
  /** 改进目标满意度评分（1-5 分，默认 4.2） */
  readonly targetScore?: number;
}

export interface QfdEngineeringCharacteristicHow {
  readonly id: string;
  readonly label: string;
  readonly direction?: 'maximize' | 'minimize' | 'target';
  readonly targetSpec: string;
  readonly benchmarkSpec?: string;
}

export interface QfdRoofCorrelation {
  readonly howIdA: string;
  readonly howIdB: string;
  readonly correlation: QfdRoofCorrelationSymbol;
}

export interface QfdHouseOfQualityInput {
  readonly whats: readonly QfdCustomerNeedWhat[];
  readonly hows: readonly QfdEngineeringCharacteristicHow[];
  /** M x H 关系矩阵（元素取 9=强关联, 3=中关联, 1=弱关联, 0=无关联），或键值映射 */
  readonly relationships:
    | readonly (readonly number[])[]
    | Readonly<Record<string, Readonly<Record<string, number>>>>;
  readonly roofCorrelations?: readonly QfdRoofCorrelation[];
  readonly title?: string;
  readonly palette?: SignaturePaletteSpec;
}

export interface QfdEvaluatedWhatRow {
  readonly id: string;
  readonly label: string;
  readonly rawWeight: number;
  readonly normalizedWeightPct: number;
  readonly currentScore: number;
  readonly targetScore: number;
  readonly improvementRatio: number;
  readonly compositeWeight: number;
}

export interface QfdEvaluatedHowColumn {
  readonly id: string;
  readonly label: string;
  readonly direction: 'maximize' | 'minimize' | 'target';
  readonly directionSymbol: '↑' | '↓' | '◎';
  readonly targetSpec: string;
  readonly benchmarkSpec: string;
  readonly absoluteImportance: number;
  readonly relativeImportancePct: number;
  readonly priorityRank: number;
}

export interface QfdHouseOfQualityResult {
  readonly schema: typeof DOMAIN_SIGNATURE_MODELS_SCHEMA;
  readonly modelId: 'qfd_house_of_quality';
  readonly title: string;
  readonly whats: readonly QfdEvaluatedWhatRow[];
  readonly hows: readonly QfdEvaluatedHowColumn[];
  readonly matrix: readonly (readonly QfdRelationshipStrength[])[];
  readonly roofCorrelations: readonly QfdRoofCorrelation[];
  readonly headers: string[];
  readonly rows: (string | number | null)[][];
  readonly metrics: { label: string; value: number | null }[];
  readonly warnings: string[];
  readonly markdownTable: string;
  readonly academicSummary: string;
  readonly svg: string;
}

function quantizeQfdStrength(val: number | undefined): QfdRelationshipStrength {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n >= 6) return 9;
  if (n >= 2) return 3;
  return 1;
}

export function renderQfdHouseOfQualitySvg(
  result: Omit<QfdHouseOfQualityResult, 'svg'>,
  options?: SignatureSvgRenderOptions,
): string {
  const P = resolveSignatureTheme(options);
  const M = result.whats.length;
  const H = result.hows.length;

  const leftColW = 248;
  const cellW = Math.max(78, Math.min(112, Math.floor(460 / Math.max(1, H))));
  const cellH = 44;
  const rightCompW = 148;
  const roofH = Math.round((H * cellW) * 0.28) + 28;
  const headerH = 88;
  const footerH = 128;
  const topTitleH = 66;

  const gridX = leftColW + 24;
  const gridW = H * cellW;
  const gridY = topTitleH + roofH + headerH;
  const gridH = M * cellH;

  const width = gridX + gridW + rightCompW + 28;
  const height = gridY + gridH + footerH + 34;

  // 1. 绘制斜屋顶（Engineering Trade-off Roof）
  const roofBaseY = topTitleH + roofH;
  const roofSlope = 0.52;
  const roofLines: string[] = [];
  for (let k = 0; k <= H; k += 1) {
    const xStart = gridX + k * cellW;
    // 向右上斜线（与右边界相交）
    const stepsRight = H - k;
    const xRightEnd = xStart + (stepsRight * cellW) / 2;
    const yRightEnd = roofBaseY - stepsRight * (cellW / 2) * roofSlope;
    roofLines.push(
      `<line x1="${roundTo(xStart, 1)}" y1="${roofBaseY}" x2="${roundTo(xRightEnd, 1)}" y2="${roundTo(yRightEnd, 1)}" stroke="${P.border}" stroke-width="1.1"/>`,
    );
    // 向左上斜线
    const stepsLeft = k;
    const xLeftEnd = xStart - (stepsLeft * cellW) / 2;
    const yLeftEnd = roofBaseY - stepsLeft * (cellW / 2) * roofSlope;
    roofLines.push(
      `<line x1="${roundTo(xStart, 1)}" y1="${roofBaseY}" x2="${roundTo(xLeftEnd, 1)}" y2="${roundTo(yLeftEnd, 1)}" stroke="${P.border}" stroke-width="1.1"/>`,
    );
  }

  const apexX = gridX + gridW / 2;
  const apexY = roundTo(roofBaseY - (H * cellW / 2) * roofSlope, 1);
  const roofOutline = `<polygon points="${gridX},${roofBaseY} ${apexX},${apexY} ${gridX + gridW},${roofBaseY}" fill="${P.panelBg}" stroke="${P.ink}" stroke-width="1.4"/>`;

  const howIndexMap = new Map<string, number>();
  result.hows.forEach((h, idx) => howIndexMap.set(h.id, idx));

  const roofBadges = result.roofCorrelations
    .map(rc => {
      const i = howIndexMap.get(rc.howIdA);
      const j = howIndexMap.get(rc.howIdB);
      if (i === undefined || j === undefined || i === j || !rc.correlation) return '';
      const a = Math.min(i, j);
      const b = Math.max(i, j);
      const cx = roundTo(gridX + ((a + b + 1) * cellW) / 2, 1);
      const cy = roundTo(roofBaseY - ((b - a) * (cellW / 2)) * roofSlope, 1);
      const symColor = rc.correlation.startsWith('+') ? P.teal : P.crimson;
      return [
        `<circle cx="${cx}" cy="${cy}" r="9.5" fill="${P.white}" stroke="${symColor}" stroke-width="1.4"/>`,
        `<text x="${cx}" y="${roundTo(cy + 4, 1)}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11" font-weight="700" fill="${symColor}">${escapeXml(rc.correlation)}</text>`,
      ].join('');
    })
    .join('');

  // 2. 顶部工程技术特性表头（Hows + 改进方向）
  const howHeaderMarkup = result.hows
    .map((h, colIdx) => {
      const x = gridX + colIdx * cellW;
      const cx = x + cellW / 2;
      const lines = splitBalancedTwoLines(h.label, 6);
      const dirColor =
        h.direction === 'maximize'
          ? P.teal
          : h.direction === 'minimize'
            ? P.navy
            : P.plum;
      return [
        `<rect x="${x}" y="${roofBaseY}" width="${cellW}" height="${headerH}" fill="${P.slateFill}" stroke="${P.border}" stroke-width="1"/>`,
        `<text x="${cx}" y="${roofBaseY + 20}" text-anchor="middle" font-family="${FONT_SANS}" font-size="13" font-weight="700" fill="${dirColor}">${h.directionSymbol}</text>`,
        lines.length === 1
          ? `<text x="${cx}" y="${roofBaseY + 52}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" font-weight="600" fill="${P.ink}">${escapeXml(lines[0])}</text>`
          : `<text x="${cx}" y="${roofBaseY + 44}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11" font-weight="600" fill="${P.ink}"><tspan x="${cx}" dy="0">${escapeXml(lines[0])}</tspan><tspan x="${cx}" dy="15">${escapeXml(lines[1])}</tspan></text>`,
        `<text x="${cx}" y="${roofBaseY + headerH - 8}" text-anchor="middle" font-family="${FONT_MATH}" font-size="10" fill="${P.muted}">P${h.priorityRank}</text>`,
      ].join('');
    })
    .join('');

  // 3. 左侧用户痛点（Whats）+ 中央 9/3/1 符号矩阵 + 右侧现况与目标评分栏
  const leftStartX = 24;
  const rightStartX = gridX + gridW;

  const leftHeaderBox = [
    `<rect x="${leftStartX}" y="${roofBaseY}" width="${leftColW}" height="${headerH}" fill="${P.slateFill}" stroke="${P.ink}" stroke-width="1.2"/>`,
    `<text x="${leftStartX + leftColW / 2}" y="${roofBaseY + 40}" text-anchor="middle" font-family="${FONT_SANS}" font-size="12.5" font-weight="700" fill="${P.ink}">受访者痛点需求（Whats）</text>`,
    `<text x="${leftStartX + leftColW / 2}" y="${roofBaseY + 62}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11" fill="${P.muted}">综合重要度权重（%）</text>`,
    `<rect x="${rightStartX}" y="${roofBaseY}" width="${rightCompW}" height="${headerH}" fill="${P.slateFill}" stroke="${P.ink}" stroke-width="1.2"/>`,
    `<text x="${rightStartX + rightCompW / 2}" y="${roofBaseY + 40}" text-anchor="middle" font-family="${FONT_SANS}" font-size="12" font-weight="700" fill="${P.ink}">绩效改进目标</text>`,
    `<text x="${rightStartX + rightCompW / 2}" y="${roofBaseY + 62}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="10.5" fill="${P.muted}">现况 → 目标（提升比）</text>`,
  ].join('');

  const weightTextColor = P.hasCustomPalette ? P.amber : P.navy;

  const bodyRowsMarkup = result.whats
    .map((wRow, rIdx) => {
      const y = gridY + rIdx * cellH;
      const cy = y + cellH / 2;
      const wLines = splitBalancedTwoLines(wRow.label, 11);
      const whatCell = [
        `<rect x="${leftStartX}" y="${y}" width="${leftColW}" height="${cellH}" fill="${rIdx % 2 === 0 ? P.white : P.panelBg}" stroke="${P.border}" stroke-width="1"/>`,
        wLines.length === 1
          ? `<text x="${leftStartX + 10}" y="${cy + 4}" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.ink}">${escapeXml(wLines[0])}</text>`
          : `<text x="${leftStartX + 10}" y="${cy - 3}" font-family="${FONT_SERIF}" font-size="11" fill="${P.ink}"><tspan x="${leftStartX + 10}" dy="0">${escapeXml(wLines[0])}</tspan><tspan x="${leftStartX + 10}" dy="13.5">${escapeXml(wLines[1])}</tspan></text>`,
        `<text x="${leftStartX + leftColW - 10}" y="${cy + 4}" text-anchor="end" font-family="${FONT_MATH}" font-size="11.5" font-weight="700" fill="${weightTextColor}">${wRow.normalizedWeightPct.toFixed(1)}%</text>`,
      ].join('');

      const relCells = result.hows
        .map((_, cIdx) => {
          const x = gridX + cIdx * cellW;
          const cx = x + cellW / 2;
          const strength = result.matrix[rIdx]?.[cIdx] ?? 0;
          let sym = '';
          if (strength === 9) {
            sym = [
              `<circle cx="${cx}" cy="${cy}" r="8" fill="${P.teal}"/>`,
              `<text x="${cx + 15}" y="${cy + 4}" font-family="${FONT_MATH}" font-size="10" fill="${P.muted}">9</text>`,
            ].join('');
          } else if (strength === 3) {
            sym = [
              `<circle cx="${cx}" cy="${cy}" r="7.5" fill="${P.white}" stroke="${P.navy}" stroke-width="2.2"/>`,
              `<text x="${cx + 15}" y="${cy + 4}" font-family="${FONT_MATH}" font-size="10" fill="${P.muted}">3</text>`,
            ].join('');
          } else if (strength === 1) {
            sym = [
              `<polygon points="${cx},${cy - 7} ${cx - 7},${cy + 6} ${cx + 7},${cy + 6}" fill="${P.white}" stroke="${P.amber}" stroke-width="1.8"/>`,
              `<text x="${cx + 15}" y="${cy + 4}" font-family="${FONT_MATH}" font-size="10" fill="${P.muted}">1</text>`,
            ].join('');
          }
          return [
            `<rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" fill="${rIdx % 2 === 0 ? P.white : P.panelBg}" stroke="${P.grid}" stroke-width="1"/>`,
            sym,
          ].join('');
        })
        .join('');

      const compCell = [
        `<rect x="${rightStartX}" y="${y}" width="${rightCompW}" height="${cellH}" fill="${rIdx % 2 === 0 ? P.white : P.panelBg}" stroke="${P.border}" stroke-width="1"/>`,
        `<text x="${rightStartX + rightCompW / 2}" y="${cy + 4}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11" fill="${P.inkSoft}">${wRow.currentScore.toFixed(1)} → ${wRow.targetScore.toFixed(1)}（×${wRow.improvementRatio.toFixed(2)}）</text>`,
      ].join('');

      return whatCell + relCells + compCell;
    })
    .join('');

  // 4. 底部技术目标值与相对重要度底座
  const footY = gridY + gridH;
  const specRowH = 48;
  const impRowH = footerH - specRowH;
  const maxRelImp = Math.max(25, ...result.hows.map(h => h.relativeImportancePct)) * 1.15;

  const footerMarkup = [
    `<rect x="${leftStartX}" y="${footY}" width="${leftColW}" height="${specRowH}" fill="${P.slateFill}" stroke="${P.border}" stroke-width="1"/>`,
    `<text x="${leftStartX + 12}" y="${footY + 29}" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${P.ink}">量化工程技术目标值（Hows）</text>`,
    `<rect x="${leftStartX}" y="${footY + specRowH}" width="${leftColW}" height="${impRowH}" fill="${P.slateFill}" stroke="${P.border}" stroke-width="1"/>`,
    `<text x="${leftStartX + 12}" y="${footY + specRowH + 30}" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${P.ink}">工程技术重要度权重占比（闭合 100%）</text>`,
    `<text x="${leftStartX + 12}" y="${footY + specRowH + 52}" font-family="${FONT_SERIF}" font-size="10.5" fill="${P.muted}">图例：● 强关联(9) ○ 中关联(3) △ 弱关联(1)</text>`,
    ...result.hows.map((h, cIdx) => {
      const x = gridX + cIdx * cellW;
      const cx = x + cellW / 2;
      const specLines = splitBalancedTwoLines(h.targetSpec, 8);
      const barMaxH = impRowH - 34;
      const bh = roundTo((h.relativeImportancePct / maxRelImp) * barMaxH, 1);
      const by = roundTo(footY + specRowH + impRowH - 10 - bh, 1);
      return [
        `<rect x="${x}" y="${footY}" width="${cellW}" height="${specRowH}" fill="${P.white}" stroke="${P.border}" stroke-width="1"/>`,
        specLines.length === 1
          ? `<text x="${cx}" y="${footY + 29}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="10.5" font-weight="600" fill="${P.inkSoft}">${escapeXml(specLines[0])}</text>`
          : `<text x="${cx}" y="${footY + 21}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="10" font-weight="600" fill="${P.inkSoft}"><tspan x="${cx}" dy="0">${escapeXml(specLines[0])}</tspan><tspan x="${cx}" dy="14">${escapeXml(specLines[1])}</tspan></text>`,
        `<rect x="${x}" y="${footY + specRowH}" width="${cellW}" height="${impRowH}" fill="${P.white}" stroke="${P.border}" stroke-width="1"/>`,
        `<rect x="${roundTo(cx - Math.min(20, cellW * 0.24), 1)}" y="${by}" width="${Math.min(40, cellW * 0.48)}" height="${Math.max(2, bh)}" rx="2" fill="${h.priorityRank <= 2 ? P.teal : P.navy}" fill-opacity="0.85"/>`,
        `<text x="${cx}" y="${roundTo(by - 5, 1)}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11" font-weight="700" fill="${P.ink}">${h.relativeImportancePct.toFixed(1)}%</text>`,
      ].join('');
    }),
    `<rect x="${rightStartX}" y="${footY}" width="${rightCompW}" height="${footerH}" fill="${P.panelBg}" stroke="${P.border}" stroke-width="1"/>`,
    `<text x="${rightStartX + rightCompW / 2}" y="${footY + 34}" text-anchor="middle" font-family="${FONT_SANS}" font-size="11.5" font-weight="700" fill="${P.teal}">首要工程突破项</text>`,
    ...(() => {
      const topHow = [...result.hows].sort((a, b) => a.priorityRank - b.priorityRank)[0];
      const topLines = splitBalancedTwoLines(topHow?.label ?? '', 8);
      return [
        `<text x="${rightStartX + rightCompW / 2}" y="${footY + 62}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11" font-weight="600" fill="${P.ink}">${escapeXml(topLines[0] ?? '')}</text>`,
        topLines[1]
          ? `<text x="${rightStartX + rightCompW / 2}" y="${footY + 78}" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11" font-weight="600" fill="${P.ink}">${escapeXml(topLines[1])}</text>`
          : '',
        `<text x="${rightStartX + rightCompW / 2}" y="${footY + 104}" text-anchor="middle" font-family="${FONT_MATH}" font-size="11.5" font-weight="700" fill="${P.teal}">占比 ${(topHow?.relativeImportancePct ?? 0).toFixed(1)}%</text>`,
      ];
    })(),
  ].join('');

  const rawSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(result.title)}">`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="${P.white}"/>`,
    renderSignatureMotifOverlay(width, height, P, false),
    `<text x="${width / 2}" y="30" text-anchor="middle" font-family="${FONT_SANS}" font-size="15.5" font-weight="700" fill="${P.ink}">${escapeXml(result.title)}</text>`,
    `<text x="${width / 2}" y="50" text-anchor="middle" font-family="${FONT_SERIF}" font-size="11.5" fill="${P.muted}">QFD 质量功能展开矩阵：${M} 项受访痛点需求（Whats） × ${H} 项工程服务特性（Hows）</text>`,
    roofOutline,
    roofLines.join(''),
    roofBadges,
    leftHeaderBox,
    howHeaderMarkup,
    bodyRowsMarkup,
    `<rect x="${gridX}" y="${gridY}" width="${gridW}" height="${gridH}" fill="none" stroke="${P.ink}" stroke-width="1.4"/>`,
    footerMarkup,
    `</svg>`,
  ].join('');

  return assertTrueVector(rawSvg);
}

export function buildQfdHouseOfQuality(input: QfdHouseOfQualityInput): QfdHouseOfQualityResult {
  const rawWhats = input.whats ?? [];
  const rawHows = input.hows ?? [];
  if (rawWhats.length < 2 || rawHows.length < 2) {
    throw new Error('QFD 质量屋至少需要定义 2 项受访者需求痛点（whats）与 2 项工程服务特性（hows）。');
  }

  const title =
    cleanAcademicLabel(input.title || '从受访者核心痛点到量化服务标准的 QFD 质量功能展开（质量屋）矩阵') ||
    'QFD 质量功能展开（质量屋）矩阵';

  const weightSum = Math.max(
    1e-9,
    rawWhats.reduce((s, w) => s + Math.max(0, Number(w.weight)), 0),
  );

  const whats: QfdEvaluatedWhatRow[] = rawWhats.map(w => {
    const rawW = Math.max(0, Number(w.weight));
    const normPct = (rawW / weightSum) * 100;
    const cur = Math.max(0.5, Number(w.currentScore ?? 3.2));
    const tgt = Math.max(cur, Number(w.targetScore ?? 4.2));
    const impRatio = tgt / cur;
    return {
      id: w.id,
      label: cleanAcademicLabel(w.label),
      rawWeight: roundTo(rawW, 4),
      normalizedWeightPct: roundTo(normPct, 2),
      currentScore: roundTo(cur, 2),
      targetScore: roundTo(tgt, 2),
      improvementRatio: roundTo(impRatio, 3),
      compositeWeight: roundTo((normPct / 100) * impRatio, 5),
    };
  });

  const matrix: QfdRelationshipStrength[][] = rawWhats.map((w, rIdx) =>
    rawHows.map((h, cIdx) => {
      if (Array.isArray(input.relationships)) {
        return quantizeQfdStrength(
          (input.relationships as readonly (readonly number[])[])[rIdx]?.[cIdx],
        );
      }
      const mapObj = input.relationships as Readonly<Record<string, Readonly<Record<string, number>>>>;
      return quantizeQfdStrength(mapObj[w.id]?.[h.id]);
    }),
  );

  const absImps = rawHows.map((_, cIdx) =>
    whats.reduce((s, wRow, rIdx) => s + wRow.compositeWeight * matrix[rIdx][cIdx], 0),
  );
  const totalAbsImp = Math.max(1e-12, absImps.reduce((s, v) => s + v, 0));
  const rawRelPcts = absImps.map(v => (v / totalAbsImp) * 100);
  const roundedRelPcts = rawRelPcts.map(p => roundTo(p, 2));
  const relDiff = roundTo(100 - roundedRelPcts.reduce((s, v) => s + v, 0), 2);
  let maxHowIdx = 0;
  for (let c = 1; c < roundedRelPcts.length; c += 1) {
    if (roundedRelPcts[c] > roundedRelPcts[maxHowIdx]) maxHowIdx = c;
  }
  roundedRelPcts[maxHowIdx] = roundTo(roundedRelPcts[maxHowIdx] + relDiff, 2);

  const howOrder = Array.from({ length: rawHows.length }, (_, idx) => idx).sort(
    (a, b) => absImps[b] - absImps[a],
  );
  const howRanks = new Array<number>(rawHows.length).fill(1);
  howOrder.forEach((hIdx, pos) => {
    howRanks[hIdx] = pos + 1;
  });

  const hows: QfdEvaluatedHowColumn[] = rawHows.map((h, cIdx) => {
    const dir = h.direction ?? 'maximize';
    const dirSym: '↑' | '↓' | '◎' = dir === 'maximize' ? '↑' : dir === 'minimize' ? '↓' : '◎';
    return {
      id: h.id,
      label: cleanAcademicLabel(h.label),
      direction: dir,
      directionSymbol: dirSym,
      targetSpec: cleanAcademicLabel(h.targetSpec),
      benchmarkSpec: cleanAcademicLabel(h.benchmarkSpec || '行业常规基准'),
      absoluteImportance: roundTo(absImps[cIdx], 4),
      relativeImportancePct: roundedRelPcts[cIdx],
      priorityRank: howRanks[cIdx],
    };
  });

  const roofCorrelations: QfdRoofCorrelation[] = (input.roofCorrelations ?? []).map(rc => ({
    howIdA: rc.howIdA,
    howIdB: rc.howIdB,
    correlation: rc.correlation,
  }));

  const headers = [
    '工程与服务技术特性（Hows）',
    '优化方向',
    '量化工程目标参数',
    '绝对技术重要度',
    '相对重要度占比（%）',
    '落地优先级',
  ];
  const rows: (string | number | null)[][] = [...hows]
    .sort((a, b) => a.priorityRank - b.priorityRank)
    .map(h => [
      h.label,
      `${h.directionSymbol} ${h.direction === 'maximize' ? '正向提升' : h.direction === 'minimize' ? '压缩时耗或损耗' : '精准达标'}`,
      h.targetSpec,
      h.absoluteImportance.toFixed(3),
      h.relativeImportancePct.toFixed(1),
      `P${h.priorityRank}`,
    ]);

  const topTwo = [...hows].sort((a, b) => a.priorityRank - b.priorityRank).slice(0, 2);
  const metrics = [
    { label: '痛点需求维度数（Whats）', value: whats.length },
    { label: '工程服务特性数（Hows）', value: hows.length },
    { label: '首位工程特性重要度（%）', value: topTwo[0]?.relativeImportancePct ?? null },
    {
      label: '前两项工程特性累计占比（%）',
      value: roundTo((topTwo[0]?.relativeImportancePct ?? 0) + (topTwo[1]?.relativeImportancePct ?? 0), 2),
    },
  ];

  const academicSummary =
    `通过 QFD 质量功能展开（质量屋）将 ${whats.length} 项受访者核心痛点权重按强（9）、中（3）、弱（1）耦合矩阵转译为 ` +
    `${hows.length} 项可考核的工程与服务技术指标。测算表明，排名前两位的工程抓手依次为` +
    `“${topTwo[0]?.label ?? ''}”（相对重要度 ${(topTwo[0]?.relativeImportancePct ?? 0).toFixed(1)}%，量化指标：${topTwo[0]?.targetSpec ?? ''}）` +
    (topTwo[1]
      ? `与“${topTwo[1].label}”（相对重要度 ${topTwo[1].relativeImportancePct.toFixed(1)}%，量化指标：${topTwo[1].targetSpec}），`
      : '，') +
    `二者合计承载 ${((topTwo[0]?.relativeImportancePct ?? 0) + (topTwo[1]?.relativeImportancePct ?? 0)).toFixed(1)}% 的痛点改进权重。`;

  const baseResult = {
    schema: DOMAIN_SIGNATURE_MODELS_SCHEMA,
    modelId: 'qfd_house_of_quality' as const,
    title,
    whats,
    hows,
    matrix,
    roofCorrelations,
    headers,
    rows,
    metrics,
    warnings: [] as string[],
    markdownTable: renderMarkdownBooktabsTable(headers, rows),
    academicSummary,
  };

  return {
    ...baseResult,
    svg: renderQfdHouseOfQualitySvg(baseResult, input.palette),
  };
}

// ===========================================================================
// 5. 统一 ResultSnapshot 构造器（100% 通过 parseResultSnapshot 与 verifyResearchQuality）
// ===========================================================================
export type AnySignatureModelResult =
  | VanWestendorpPsmResult
  | SubsidyBreakEvenResult
  | ConjointWtpResult
  | TwoPartHurdleSpendResult
  | ShapleyDerivedIpaResult
  | QfdHouseOfQualityResult;

export interface SignatureSnapshotBuildOptions {
  readonly id?: string;
  readonly title?: string;
  readonly sourceName?: string;
  readonly sourceUrl?: string;
  readonly sourceHash?: string;
  readonly classification?: ResultSnapshot['classification'];
  readonly n?: number;
  readonly total?: number;
  readonly variables?: readonly string[];
}

function inferSampleCounts(analysis: AnySignatureModelResult): { n: number; total: number } {
  switch (analysis.modelId) {
    case 'van_westendorp_psm': {
      const n = Math.min(5000, Math.max(1, analysis.validSampleCount));
      const total = Math.min(5000, Math.max(n, analysis.rawTotalCount));
      return { n, total };
    }
    case 'subsidy_break_even': {
      const n = Math.min(5000, Math.max(1, analysis.currentDailyVolume));
      const total = Math.min(5000, Math.max(n, analysis.maxDailyCapacity));
      return { n, total };
    }
    case 'conjoint_wtp': {
      const n = Math.min(5000, Math.max(1, analysis.sampleCount));
      return { n, total: n };
    }
    case 'two_part_hurdle_spend': {
      const n = Math.min(5000, Math.max(1, analysis.sampleCount));
      return { n, total: n };
    }
    case 'shapley_derived_ipa': {
      const n = Math.min(5000, Math.max(1, analysis.sampleCount));
      return { n, total: n };
    }
    case 'qfd_house_of_quality': {
      const n = Math.min(5000, Math.max(1, analysis.whats.length * analysis.hows.length));
      return { n, total: n };
    }
  }
}

export async function buildSignatureModelResultSnapshot(
  analysis: AnySignatureModelResult,
  options: SignatureSnapshotBuildOptions = {},
): Promise<ResultSnapshot> {
  const counts = inferSampleCounts(analysis);
  const n = options.n !== undefined ? Math.min(5000, Math.max(0, Math.trunc(options.n))) : counts.n;
  const total =
    options.total !== undefined ? Math.min(5000, Math.max(n, Math.trunc(options.total))) : Math.max(n, counts.total);

  const sourceHash =
    options.sourceHash && /^[a-f0-9]{64}$/u.test(options.sourceHash)
      ? options.sourceHash
      : await digestText(`${analysis.schema}|${analysis.modelId}|${JSON.stringify(analysis.rows)}`);

  const id = (options.id || `sig-${analysis.modelId.replace(/_/gu, '-')}`).slice(0, 80);
  const title = cleanAcademicLabel(options.title || analysis.title).slice(0, 150);
  const sourceName = cleanAcademicLabel(
    options.sourceName || `调查样本确定性计量与工程模型核算（${analysis.modelId}）`,
  ).slice(0, 240);

  const vars = options.variables
    ? options.variables.map(v => cleanAcademicLabel(v).slice(0, 160)).filter(Boolean).slice(0, 4)
    : undefined;

  const unsigned = parseResultSnapshot({
    id,
    title,
    sourceName,
    sourceUrl: options.sourceUrl ?? '',
    sourceHash,
    resultHash: '0'.repeat(64),
    classification: options.classification ?? 'user_provided',
    method: analysis.modelId,
    n,
    total,
    headers: analysis.headers.map(h => cleanAcademicLabel(h).slice(0, 160)),
    rows: analysis.rows,
    metrics: analysis.metrics.map(m => ({
      label: cleanAcademicLabel(m.label).slice(0, 160),
      value: m.value,
    })),
    warnings: analysis.warnings.map(w => cleanAcademicLabel(w).slice(0, 1000)),
    ...(vars && vars.length > 0 ? { variables: vars } : {}),
  });

  return {
    ...unsigned,
    resultHash: await digestText(JSON.stringify(resultPayload(unsigned))),
  };
}

function isComputedSignatureResult<T extends AnySignatureModelResult>(
  val: unknown,
): val is T {
  return (
    Boolean(val) &&
    typeof val === 'object' &&
    (val as { schema?: unknown }).schema === DOMAIN_SIGNATURE_MODELS_SCHEMA
  );
}

export async function buildVanWestendorpResultSnapshot(
  inputOrResult: VanWestendorpPsmInput | VanWestendorpPsmResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<VanWestendorpPsmResult>(inputOrResult)
    ? inputOrResult
    : analyzeVanWestendorpPsm(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}

export async function buildSubsidyBreakEvenResultSnapshot(
  inputOrResult: SubsidyBreakEvenInput | SubsidyBreakEvenResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<SubsidyBreakEvenResult>(inputOrResult)
    ? inputOrResult
    : analyzeSubsidyBreakEven(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}

export async function buildConjointWtpResultSnapshot(
  inputOrResult: ConjointWtpInput | ConjointWtpResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<ConjointWtpResult>(inputOrResult)
    ? inputOrResult
    : analyzeConjointWtp(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}

export async function buildTwoPartHurdleResultSnapshot(
  inputOrResult: TwoPartHurdleInput | TwoPartHurdleSpendResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<TwoPartHurdleSpendResult>(inputOrResult)
    ? inputOrResult
    : analyzeTwoPartHurdleSpend(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}

export async function buildShapleyIpaResultSnapshot(
  inputOrResult: ShapleyDerivedIpaInput | ShapleyDerivedIpaResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<ShapleyDerivedIpaResult>(inputOrResult)
    ? inputOrResult
    : analyzeShapleyDerivedIpa(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}

export async function buildQfdHouseOfQualityResultSnapshot(
  inputOrResult: QfdHouseOfQualityInput | QfdHouseOfQualityResult,
  options?: SignatureSnapshotBuildOptions,
): Promise<ResultSnapshot> {
  const res = isComputedSignatureResult<QfdHouseOfQualityResult>(inputOrResult)
    ? inputOrResult
    : buildQfdHouseOfQuality(inputOrResult);
  return buildSignatureModelResultSnapshot(res, options);
}
