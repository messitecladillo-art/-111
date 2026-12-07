/**
 * Report-Driven AI Image Generation & Dual-Track Visual Engine
 *
 * Enforces the Zhengda Cup National First-Prize Dual-Track Visual Taxonomy
 * (`skill/survey-analysis-exhibit-weaver/SKILL.md` & `skill/survey-visual-layout-typesetting/SKILL.md`):
 *
 * - Track 1 (`track1_deterministic_code`): Quantitative charts, statistical distributions, forest plots,
 *   IPA/KANO matrices, topological roadmaps, and composite numeric panels MUST be rendered deterministically
 *   by code from SHA-256 verified `ResultSnapshot`s.
 * - Track 2 (`track2_ai_non_quantitative`): AI image generation is strictly scoped to non-quantitative
 *   visual assets — A4 Editorial Cover (`cover`), Subtle A4 Page Frame/Border (`frame`), and Conceptual
 *   Scenario/Mechanism Illustration (`scene` / `concept`). All prompts strictly forbid fake axis ticks,
 *   fake chart numbers, garbled pseudo-Chinese text, school/team logos, and fake fieldwork photos.
 *
 * Kept 100% isomorphic (browser + Node safe, zero native Node imports) because client studios import this module.
 */

import { applyCoverImage, applyFrameImage, applySectionIllustration, type EditorContent } from '../editor-model.ts';
import { descriptiveInfographicSVG, hasRamSemSpec, parseDiagramSpec } from '../diagram-figures.ts';
import { figureInk, wordCloudInk, paletteFromPixels, parseFigurePalette, type FigureInk, type FigurePalette } from '../figure-palette.ts';
import { reportCloudObject, reportObjectMask } from '../report-cloud-objects.ts';
import {
  COVER_CANDIDATE_SPEC_POOL,
  COVER_TITLE_LAYOUTS,
  DEFAULT_COVER_COMPETITION_NAME,
  DEFAULT_PREFERRED_COVER_CANDIDATE_ID,
  FRAME_CLEAR_ZONES_MM,
  FRAME_OUTER_BAND_SPEC,
  PAGE_ART_LIMITS,
  buildCoverTypographyPrompt as rawBuildCoverTypographyPrompt,
  buildFramePerimeterPromptClause as rawBuildFramePerimeterPromptClause,
  deriveBlindSafeTeamName,
  imageSize,
  normalizeCoverTextSpec,
  parseCoverImage,
  parseFrameImage,
  parseSectionIllustration,
  presetCoverImageFromBlob,
  retractFrameRgbaCrisply,
  sanitizeBlindSafeTeamName,
  type CoverImage,
  type CoverTitleLayout,
  type FrameImage,
  type SectionIllustration,
} from '../page-art.ts';

export {
  COVER_CANDIDATE_SPEC_POOL,
  COVER_TITLE_LAYOUTS,
  DEFAULT_COVER_COMPETITION_NAME,
  DEFAULT_PREFERRED_COVER_CANDIDATE_ID,
  FRAME_OUTER_BAND_SPEC,
  deriveBlindSafeTeamName,
  normalizeCoverTextSpec,
  presetCoverImageFromBlob,
  retractFrameRgbaCrisply,
  sanitizeBlindSafeTeamName,
  type CoverTitleLayout,
};

const KNOWN_PROMPT_HEX_LABELS: Readonly<Record<string, string>> = {
  '#0F766E': '松石青绿主调',
  '#234E80': '学院靛蓝主调',
  '#8A3449': '人文绛红主调',
  '#FCFAF5': '暖米白宣纸底色',
  '#FAFAF8': '暖石灰岩浅白底色',
  '#FBF9F7': '暖雪花石膏白底色',
  '#F7F9FC': '清透银灰白底色',
  '#FFFFFF': '纯净纯白底色',
  '#212529': '深炭墨正文色',
  '#595959': '中性岩灰辅色',
  '#C99A3E': '暖金细节点缀',
  '#C4933F': '暖金细节点缀',
  '#D9822B': '暖琥珀金点缀',
  '#1E3A5F': '深海靛蓝底色',
  '#2E6B7E': '远山青黛辅色',
  '#A65A3A': '赭石暖棕点缀',
};

/** Converts raw `#RRGGBB` hex literals into natural Chinese editorial color descriptions for user-visible prompts. */
export function describeHexColorForPrompt(hex: string, fallback = '柔和学术色调'): string {
  const upper = (hex || '').trim().toUpperCase();
  if (KNOWN_PROMPT_HEX_LABELS[upper]) return KNOWN_PROMPT_HEX_LABELS[upper];
  const m = /^#([0-9A-F]{2})([0-9A-F]{2})([0-9A-F]{2})$/u.exec(upper);
  if (!m) return fallback;
  const r = Number.parseInt(m[1], 16) / 255;
  const g = Number.parseInt(m[2], 16) / 255;
  const b = Number.parseInt(m[3], 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (l >= 0.93) return '暖米白浅底色';
  if (l <= 0.2) return '深炭墨色';
  if (d < 0.08) return l < 0.5 ? '中性深岩灰色' : '清雅浅银灰色';
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  if (h >= 25 && h < 58) return '暖金琥珀色调';
  if (h >= 150 && h < 198) return '松石青绿色调';
  if (h >= 198 && h < 255) return '学院靛蓝色调';
  if (h >= 330 || h < 25) return '人文绛红色调';
  if (h >= 58 && h < 150) return '温润竹青色调';
  return '典雅紫灰色调';
}

/** Scrubs any parenthetical or inline `#RRGGBB` hex tokens from user-facing prompt text while keeping prose natural. */
export function humanizePromptHexColors(text: string): string {
  return (text || '')
    .replace(/\s*[（(]\s*#[0-9A-Fa-f]{6}(?:\s*\/\s*#[0-9A-Fa-f]{6})*\s*[）)]/gu, '')
    .replace(/#[0-9A-Fa-f]{6}/gu, match => describeHexColorForPrompt(match))
    .replace(/暖金\s*暖金细节点缀/gu, '暖金细节点缀')
    .replace(/暖金色\s*暖金细节点缀/gu, '暖金色')
    .replace(/\s+细线/gu, '细线');
}

export function buildCoverTypographyPrompt(
  input: Parameters<typeof rawBuildCoverTypographyPrompt>[0] = {},
): string {
  const accentLabel =
    input.accentHex && /^#[0-9A-Fa-f]{6}$/u.test(input.accentHex)
      ? describeHexColorForPrompt(input.accentHex, '松石青绿主调')
      : input.accentHex ?? '松石青绿主调';
  return humanizePromptHexColors(rawBuildCoverTypographyPrompt({ ...input, accentHex: accentLabel }));
}

export function buildFramePerimeterPromptClause(
  params: Parameters<typeof rawBuildFramePerimeterPromptClause>[0] = {},
): string {
  const accentLabel =
    params.accentHex && /^#[0-9A-Fa-f]{6}$/u.test(params.accentHex)
      ? describeHexColorForPrompt(params.accentHex, '松石青绿主调')
      : params.accentHex ?? '松石青绿主调';
  return humanizePromptHexColors(rawBuildFramePerimeterPromptClause({ ...params, accentHex: accentLabel }));
}
import { frameDecorationColors } from '../frame-cloud-palette.ts';
export { frameDecorationColors };
import { frameworkArtPrompt } from './framework-art.ts';
import { placeResult, targetSection } from '../report-placement.ts';
import { digestText, parseResultSnapshot, resultPayload, verifyResearchQuality, type ResultSnapshot } from '../research-quality.ts';
import { appendRegisteredResult } from '../result-registration.ts';

export type ImageModelProvider = 'gemini' | 'imagen' | 'openai_compatible';

export interface ImageGenModelSpec {
  id: string;
  label: string;
  shortLabel: string;
  provider: ImageModelProvider;
  apiModel: string;
  fallbackApiModel?: string;
  badge: string;
}

export const IMAGE_GEN_MODELS: readonly ImageGenModelSpec[] = [
  {
    id: 'gpt-image-1.5',
    label: '图文一体封面与画像精绘',
    shortLabel: '图文精绘主通道',
    provider: 'openai_compatible',
    apiModel: 'gpt-image-1.5',
    fallbackApiModel: 'gpt-image-2',
    badge: '高精中文标题 / 主题页框 / 样本画像',
  },
  {
    id: 'gpt-image-2',
    label: '高分辨率结构化插画精绘',
    shortLabel: '结构精绘增强',
    provider: 'openai_compatible',
    apiModel: 'gpt-image-2',
    fallbackApiModel: 'chatgpt-image-latest',
    badge: '结构总结图 / 机制架构图',
  },
  {
    id: 'chatgpt-image-latest',
    label: '智能版式视觉编排',
    shortLabel: '智能版式编排',
    provider: 'openai_compatible',
    apiModel: 'chatgpt-image-latest',
    fallbackApiModel: 'gpt-image-1.5',
    badge: '图文协同排版',
  },
  {
    id: 'gpt-image-1',
    label: '标准插画备用通道',
    shortLabel: '标准插画通道',
    provider: 'openai_compatible',
    apiModel: 'gpt-image-1',
    fallbackApiModel: 'gpt-image-1.5',
    badge: '自动衔接主通道',
  },
  {
    id: 'dall-e-3',
    label: '编辑风纸雕与概念插画',
    shortLabel: '概念插画通道',
    provider: 'openai_compatible',
    apiModel: 'dall-e-3',
    badge: '克制纸雕 / 版画插画',
  },
  {
    id: 'gemini-nano-banana-2.1',
    label: '概念机制与版式草图',
    shortLabel: '概念机制草图',
    provider: 'gemini',
    apiModel: 'gemini-2.5-flash-image-preview',
    badge: '概念机制 / 版式探索',
  },
  {
    id: 'gemini-3-pro-image',
    label: '超清封面与复杂版式精绘',
    shortLabel: '超清版式精绘',
    provider: 'gemini',
    apiModel: 'gemini-2.5-pro-image-preview',
    badge: '高清封面 / 复杂版式',
  },
  {
    id: 'imagen-3.0-generate-002',
    label: '出版级静物与场景插画',
    shortLabel: '出版插画通道',
    provider: 'imagen',
    apiModel: 'imagen-3.0-generate-002',
    badge: '编辑插画风格',
  },
  {
    id: 'kolors-flux-compatible',
    label: '扩展自定义绘图通道',
    shortLabel: '扩展绘图通道',
    provider: 'openai_compatible',
    apiModel: 'black-forest-labs/FLUX.1-schnell',
    badge: '需个人服务支持',
  },
];

/* ───────── Dual-Track Visual Taxonomy & Zhengda National First-Prize Aesthetics ───────── */

export type VisualProductionTrack = 'track1_deterministic_code' | 'track2_ai_non_quantitative';
export type Track2VisualKind = 'cover' | 'frame' | 'scene' | 'concept';
export type EditorialArtStyleId = 'architectural_papercut' | 'risograph_printmaking' | 'spatial_diorama';

export interface ZhengdaAccentPaletteSpec {
  accent: EditorContent['accent'];
  hex: '#0F766E' | '#234E80' | '#8A3449';
  zhName: string;
  enName: string;
  paperHex: string;
  inkHex: string;
  mutedHex: string;
  secondaryHex: string;
  oppositeHex: string;
  promptClause: string;
}

export const ZHENGDA_ACCENT_PALETTES: Readonly<Record<EditorContent['accent'], ZhengdaAccentPaletteSpec>> = {
  teal: {
    accent: 'teal',
    hex: '#0F766E',
    zhName: '林青学术绿',
    enName: 'deep forest academic teal',
    paperHex: '#FCFAF5',
    inkHex: '#212529',
    mutedHex: '#595959',
    secondaryHex: '#C99A3E',
    oppositeHex: '#A65A3A',
    promptClause: '克制 1+1 中性色板：暖米白宣纸底色 + 深炭墨正文色与中性岩灰辅色 + 唯一行业语义主色林青学术绿（松石青绿主调），严禁刺眼高饱和彩虹渐变与荧光色',
  },
  blue: {
    accent: 'blue',
    hex: '#234E80',
    zhName: '学院靛蓝',
    enName: 'editorial academy indigo-navy',
    paperHex: '#FAFAF8',
    inkHex: '#212529',
    mutedHex: '#595959',
    secondaryHex: '#C99A3E',
    oppositeHex: '#A65A3A',
    promptClause: '克制 1+1 中性色板：暖石灰岩浅白纸基 + 深炭墨正文色与中性岩灰辅色 + 唯一行业语义主色学院靛蓝，严禁刺眼高饱和彩虹渐变与荧光色',
  },
  burgundy: {
    accent: 'burgundy',
    hex: '#8A3449',
    zhName: '人文绛红',
    enName: 'scholarly oxblood burgundy',
    paperHex: '#FBF9F7',
    inkHex: '#212529',
    mutedHex: '#595959',
    secondaryHex: '#2E6B7E',
    oppositeHex: '#C4933F',
    promptClause: '克制 1+1 中性色板：暖雪花石膏白纸基 + 深炭墨正文色与中性岩灰辅色 + 唯一行业语义主色人文绛红，严禁刺眼高饱和彩虹渐变与荧光色',
  },
};

/** Use the same colour roles as the report chart renderer, including manual palettes and approved frames. */
function artPalette(accent: EditorContent['accent'], ink?: FigureInk) {
  const preset = ZHENGDA_ACCENT_PALETTES[accent] ?? ZHENGDA_ACCENT_PALETTES.teal;
  if (!ink || (typeof ink === 'string' && ink.toUpperCase() === preset.hex)) return preset;
  const primary = typeof ink === 'string' ? ink : ink.primary;
  const secondary = typeof ink === 'string' ? primary : ink.secondary;
  const opposite = typeof ink === 'string' ? primary : ink.opposite;
  const color = (hex: string) => `${describeHexColorForPrompt(hex)} RGB(${hexToRgb(hex).join(', ')})`;
  return {
    ...preset, hex: primary, secondaryHex: secondary, oppositeHex: opposite,
    mutedHex: secondary, zhName: color(primary),
    promptClause: `沿用报告封面和页框的色板，主色 ${color(primary)}、辅色 ${color(secondary)}、强调色 ${color(opposite)}。色值仅供调色，勿印在画面上；标签用深墨色，背景留白`,
  };
}

export interface EditorialArtStyleSpec {
  id: EditorialArtStyleId;
  zhLabel: string;
  promptClause: string;
}

export const EDITORIAL_ART_STYLES: readonly EditorialArtStyleSpec[] = [
  {
    id: 'architectural_papercut',
    zhLabel: '建筑折纸浮雕',
    promptClause:
      '美术工艺：Editorial architectural paper-cut layered relief (博物馆级无酸卡纸层叠折纸浮雕)，柔和侧逆棚拍漫射光影，利落几何切面与细微棉纸肌理，克制冷静的国家级智库出版气质。',
  },
  {
    id: 'risograph_printmaking',
    zhLabel: '孔版与铜版学术版画',
    promptClause:
      '美术工艺：Editorial risograph printmaking & fine copperplate engraving lines (学术期刊孔版套色版画与精密铜版细线)，温暖纸张纤维质感与克制几何网点肌理，典雅人文社科风范。',
  },
  {
    id: 'spatial_diorama',
    zhLabel: '极简等轴空间白模',
    promptClause:
      '美术工艺：Clean isometric spatial architectural diorama (极简等轴空间微缩建筑白模沙盘)，哑光矿物纸板与单主色几何体块协同，自然天光柔和投影，画面秩序井然。',
  },
];

export const DUAL_TRACK_VISUAL_TAXONOMY = {
  track1_deterministic_code: {
    track: 'track1_deterministic_code' as const,
    summary: '所有承载真实样本数值、比例、回归置信区间、象限分割线与地理边界的统计图表，100% 由代码从冻结 ResultSnapshot 确定性渲染。',
    ownedMethods: ['frequency', 'crosstab', 'alpha', 'validity', 'regression', 'logistic', 'ipa', 'cluster', 'kano', 'infographic', 'framework', 'wordcloud'],
  },
  track2_ai_non_quantitative: {
    track: 'track2_ai_non_quantitative' as const,
    summary: 'AI 生图严格限定于非定量视觉资产：A4 出版级主题封面 (cover)、极简学术页框 (frame) 与定性概念/机制场景插画 (scene / concept)。',
    allowedKinds: ['cover', 'frame', 'scene', 'concept'] as readonly Track2VisualKind[],
    hardProhibitions: [
      '严禁绘制伪坐标轴刻度、伪网格线、伪柱状图/折线图/饼图或任何虚构统计曲线（No fake axis ticks, chart bars, or coordinate grids）',
      '严禁出现任何阿拉伯数字、百分比数值、样本量或伪造统计指标（Zero numbers, digits, percentages, or fake chart values）',
      '零内嵌文字铁律：画面内严禁生成任何中文汉字、伪汉字乱码笔画、英文字母、标签文字、水印、校徽院徽或团队标识（Zero embedded text, zero garbled pseudo-Chinese characters, zero logos/watermarks）',
      '严禁生成写实人物肖像摄影或冒充实地田野调查访谈照片（No photorealistic human faces or fake fieldwork photos）',
    ] as const,
  },
} as const;

export const TRACK2_FORBIDDEN_CLAUSES: readonly string[] = DUAL_TRACK_VISUAL_TAXONOMY.track2_ai_non_quantitative.hardProhibitions;

/** Curated static showcase/fallback art paths under `apps/frontend/public/art/` (.png/.svg only). */
export const SHOWCASE_PAGE_ART_ASSETS = {
  covers: {
    teal: '/art/cover-teal-editorial.png',
    blue: '/art/cover-blue-editorial.png',
    burgundy: '/art/cover-burgundy-editorial.png',
    silverIllustrated: '/art/cover-silver-illustrated.png',
  },
  frame: '/art/frame-academic-a4.png',
  frames: {
    teal: '/art/frame-academic-a4.png',
    blue: '/art/frame-blue-geometric-a4.png',
  },
  overviews: {
    silverHealth: '/art/overview-silver-health.png',
    instantRetail: '/art/overview-instant-retail.png',
  },
  demographics: {
    silverProfile: '/art/demographic-silver-profile.png',
    retailProfile: '/art/demographic-retail-profile.png',
  },
  roadmaps: {
    silverAction: '/art/roadmap-silver-action.png',
    retailAction: '/art/roadmap-retail-action.png',
  },
  summaries: {
    classificationSupport: '/art/summary-classification-support.png',
  },
  candidates: {
    covers: {
      a: '/art/candidates/cover-cand-a.png',
      b: '/art/candidates/cover-cand-b.png',
      c: '/art/candidates/cover-cand-c.png',
      d: '/art/candidates/cover-cand-d.png',
      e: '/art/candidates/cover-cand-e.png',
      f: '/art/candidates/cover-cand-f.png',
    },
    frames: {
      a: '/art/candidates/frame-cand-a.png',
      b: '/art/candidates/frame-cand-b.png',
      c: '/art/candidates/frame-cand-c.png',
    },
  },
  v3Covers: {
    woodblock: '/art/candidates/cover-v3-1.png',
    risograph: '/art/candidates/cover-v3-2.png',
    nocturne: '/art/candidates/cover-v3-3.png',
    collage: '/art/candidates/cover-v3-4.png',
  },
} as const;

export type ReportImageTaskId =
  | 'descriptive_infographic'
  | 'section_illustration'
  | 'report_cover'
  | 'report_frame';

export interface ReportImageTaskSpec {
  id: ReportImageTaskId;
  label: string;
  shortLabel: string;
  aspect: '16:9' | '3:4';
  track: VisualProductionTrack;
  track2Kind: Track2VisualKind;
  recommendedModelId: string;
  description: string;
}

export const REPORT_IMAGE_TASKS: readonly ReportImageTaskSpec[] = [
  {
    id: 'descriptive_infographic',
    label: '小人进度条人物画像与总体特征图',
    shortLabel: '人物画像图',
    aspect: '16:9',
    track: 'track2_ai_non_quantitative',
    track2Kind: 'concept',
    recommendedModelId: 'gpt-image-1.5',
    description: '依据已登记样本统计占比，绘制含受访者形象、十格人物剪影阵列与进度条的样本特征画像图。',
  },
  {
    id: 'section_illustration',
    label: '对策章节实施机制图',
    shortLabel: '实施机制图',
    aspect: '16:9',
    track: 'track2_ai_non_quantitative',
    track2Kind: 'scene',
    recommendedModelId: 'gpt-image-1.5',
    description: '按所选行动建议章节制作实施机制插图。',
  },
  {
    id: 'report_cover',
    label: 'A4 图文一体国奖封面',
    shortLabel: 'A4 封面',
    aspect: '3:4',
    track: 'track2_ai_non_quantitative',
    track2Kind: 'cover',
    recommendedModelId: 'gpt-image-2',
    description: '将报告主副标题、赛事抬头与出版级主题插画融合编排为整页 A4 封面（正本与附录同款共用）。',
  },
  {
    id: 'report_frame',
    label: '主题流动纹样艺术页框',
    shortLabel: '艺术页框',
    aspect: '3:4',
    track: 'track2_ai_non_quantitative',
    track2Kind: 'frame',
    recommendedModelId: 'gpt-image-1.5',
    description: '绘制四角与页边富有流动层次感的主题丝带或几何装饰页框（正文版心与页码保护区自动全透明留白）。',
  },
];

export function mapTaskToTrack2Kind(task: ReportImageTaskId): Track2VisualKind {
  switch (task) {
    case 'report_cover':
      return 'cover';
    case 'report_frame':
      return 'frame';
    case 'section_illustration':
      return 'scene';
    case 'descriptive_infographic':
      return 'concept';
  }
}

export function selectEditorialArtStyle(topicOrTitle: string): EditorialArtStyleId {
  const text = topicOrTitle || '';
  if (/非遗|文旅|茶|古镇|文博|乡村|老字号|养老|助餐|银发|中医药|国风|戏曲|生态/iu.test(text)) {
    return 'risograph_printmaking';
  }
  if (/低空|无人机|智能|数智|算法|AI|平台|数字|科技|金融|冷链|算力|模型|新能源|网联/iu.test(text)) {
    return 'spatial_diorama';
  }
  return 'architectural_papercut';
}

/** Strip raw digits/stats/codes from qualitative topic phrases before feeding an AI image prompt so models never draw numbers. */
function qualitativeSubjectPhrase(text: string, fallback: string, maxChars = 48): string {
  const cleaned = (text || '')
    .replace(/\[\[(?:图|表|式|引):[^\]]+\]\]/gu, '')
    .replace(/\{[FGR]\d+\}/gu, '')
    .replace(/\$[^$]*\$/gu, '')
    .replace(/\bQ\d+(?:\s*[-~–—]\s*Q?\d+)?\b/giu, '')
    .replace(/\d+(?:\.\d+)?%?/gu, '')
    .replace(/[()（）【】[\]「」『』《》"]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned.slice(0, maxChars) || fallback;
}

const QUANTITATIVE_PROMPT_CONTAMINATION = /(?:写出文字|写上标题|绘制坐标轴刻度|标注具体百分比|实拍访谈照片|真实受访者人脸照片|photorealistic\s+fieldwork\s+photo|draw\s+exact\s+numbers)/giu;

/** Audits whether a prompt satisfies Track 2 non-quantitative visual safety rules. */
export function auditTrack2PromptSafety(prompt: string): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const text = (prompt || '').trim();
  if (!text) {
    violations.push('empty_prompt');
    return { valid: false, violations };
  }
  if (QUANTITATIVE_PROMPT_CONTAMINATION.test(text)) {
    violations.push('requests_forbidden_quantitative_or_photorealistic_content');
  }
  if (!/(?:零内嵌文字|严禁生成任何中文|zero\s+embedded\s+text|no\s+text)/iu.test(text)) {
    violations.push('missing_zero_text_guardrail');
  }
  if (!/(?:伪坐标轴|伪统计|fake\s+axis\s+ticks|fake\s+chart\s+numbers)/iu.test(text)) {
    violations.push('missing_no_fake_axes_or_numbers_guardrail');
  }
  if (!/(?:冒充实地|写实人物肖像|fake\s+fieldwork\s+photos)/iu.test(text)) {
    violations.push('missing_no_fake_fieldwork_photo_guardrail');
  }
  return { valid: violations.length === 0, violations };
}

/** Enforces Track 2 non-quantitative guardrails, Zhengda 1+1 restraint palette, and A4 negative space rules on any prompt. */
export function enforceTrack2VisualPrompt(
  rawPrompt: string,
  kind: Track2VisualKind,
  accent: EditorContent['accent'] = 'teal',
  style?: EditorialArtStyleId,
  ink?: FigureInk,
): string {
  const palette = artPalette(accent, ink);
  const resolvedStyleId = style ?? selectEditorialArtStyle(rawPrompt);
  const styleSpec = EDITORIAL_ART_STYLES.find(s => s.id === resolvedStyleId) ?? EDITORIAL_ART_STYLES[0];

  const scrubbed = (rawPrompt || '')
    .replace(QUANTITATIVE_PROMPT_CONTAMINATION, '纯抽象视觉隐喻')
    .trim();

  const layoutClause =
    kind === 'cover'
      ? 'A4 竖版构图与留白约束：严格按 A4 纵向版面构图，顶部至中上部（上部约四成至五成区域）保持纯净浅暖纸色大面积负空间留白以便标题排版呼吸，视觉主体集中于中下部，层次克制舒朗。'
      : kind === 'frame'
        ? 'A4 页框透明留白约束：中央正文版心区域与底部页码区域必须保持彻底纯净留白/全透明，仅在四周页边外缘与四角布置极细单色几何线框与微距行业抽象角标，绝不侵入正文阅读区。'
        : '构图与留白约束：主体几何结构清晰、四周留有充足干净纸白边距，以非写实抽象空间体块与机制流向传递研究语境，不堆砌琐碎杂物。';

  const guardrailBlock = [
    `本课题色彩规范：${palette.promptClause}。`,
    styleSpec.promptClause,
    layoutClause,
    '非定量插画视觉约束（Editorial Non-Quantitative Guardrails）：严禁绘制伪坐标轴刻度、伪网格线或伪统计柱线图（no fake axis ticks or fake chart bars）；严禁生成任何数字、百分比或伪统计数值（no fake chart numbers）；零内嵌文字铁律——严禁生成任何中文汉字、伪汉字乱码笔画、英文字母、商业水印、校徽院徽或团队标识（zero embedded text, zero garbled pseudo-Chinese text, blind-review anonymous）；严禁生成写实人物肖像或冒充实地田野调查访谈照片（no fake fieldwork photos）。',
  ];

  const audit = auditTrack2PromptSafety(scrubbed);
  if (audit.valid) {
    return Array.from(humanizePromptHexColors(scrubbed)).slice(0, 3800).join('');
  }
  const combined = scrubbed ? `${scrubbed}\n${guardrailBlock.join('\n')}` : guardrailBlock.join('\n');
  return Array.from(humanizePromptHexColors(combined)).slice(0, 3800).join('');
}

export interface BuildTrack2AssetPromptParams {
  title: string;
  subtitle?: string;
  kind: Track2VisualKind;
  accent?: EditorContent['accent'];
  style?: EditorialArtStyleId;
  ink?: FigureInk;
  dimensions?: readonly string[];
  sectionTitle?: string;
  sectionContext?: string;
}

/** Synthesizes a pure Track 2 non-quantitative Zhengda National First-Prize visual prompt. */
export function buildTrack2AssetPrompt(params: BuildTrack2AssetPromptParams): string {
  const accent = params.accent ?? 'teal';
  const palette = artPalette(accent, params.ink);
  const cleanTitle = qualitativeSubjectPhrase(params.title, '当代市场调查与社会实证研究', 38);
  const styleId = params.style ?? selectEditorialArtStyle(`${params.title} ${params.subtitle ?? ''}`);
  const styleSpec = EDITORIAL_ART_STYLES.find(s => s.id === styleId) ?? EDITORIAL_ART_STYLES[0];
  const cleanDims = (params.dimensions ?? [])
    .map(d => qualitativeSubjectPhrase(d, '', 14))
    .filter(Boolean)
    .slice(0, 4)
    .join('、') || '核心研究构念与多主体协同机制';

  switch (params.kind) {
    case 'cover':
      return enforceTrack2VisualPrompt(
        [
          '制作 A4 竖版无字封面底图（Editorial A4 Cover Artwork）。',
          coverArtDirection(
            qualitativeSubjectPhrase(params.title, '调查研究报告', 180),
            qualitativeSubjectPhrase(params.subtitle ?? '', '', 240),
            params.dimensions?.map(label => qualitativeSubjectPhrase(label, '', 48)).filter(Boolean),
            true,
          ),
          `保留便于后续叠字的低干扰区域。项目强调色为${palette.zhName}。`,
          styleSpec.promptClause,
        ].join('\n'),
        'cover',
        accent,
        styleId,
        params.ink,
      );
    case 'frame':
      return enforceTrack2VisualPrompt(
        [
          `为主题“${cleanTitle}”创作极简克制的 A4 竖版学术报告页框装饰底图（Subtle A4 Academic Page Frame，透明底 PNG）。`,
          `几何边界：中央大面积正文版心与页脚页码区彻底留白透明，仅在页眉顶边与四角外缘点缀极细双平行线及与“${cleanTitle}”呼应的微缩纯几何单色角标；${palette.promptClause}。`,
          styleSpec.promptClause,
        ].join('\n'),
        'frame',
        accent,
        styleId,
        params.ink,
      );
    case 'scene':
    case 'concept': {
      const secHeading = qualitativeSubjectPhrase(params.sectionTitle ?? '', cleanTitle, 28);
      const secCtx = qualitativeSubjectPhrase(params.sectionContext ?? params.subtitle ?? '', cleanDims, 64);
      return enforceTrack2VisualPrompt(
        [
          `为学术调查报告章节“${secHeading}”创作横版编辑风概念场景与机制示意插画（Conceptual Scenario & Mechanism Illustration）。`,
          `抽象叙事语境：结合“${cleanTitle}”的调查实物与实际使用场景表现“${secCtx}”中的多主体互动与流程衔接关系；${palette.promptClause}。`,
          styleSpec.promptClause,
        ].join('\n'),
        params.kind,
        accent,
        styleId,
        params.ink,
      );
    }
  }
}

export interface ExtractedDescriptiveStats {
  sampleN: number;
  totalN: number;
  resultCount: number;
  distributions: Array<{ label: string; value: number; unit: string }>;
  dimensionMeans: Array<{ label: string; value: number; unit: string }>;
  reliabilityAlpha: number | null;
  highlightFinding: string;
}

/** A composite uses one dataset, classification and analysis denominator; unrelated results stay separate. */
function descriptiveSources(content: EditorContent): ResultSnapshot[] {
  const results = (content.quality?.results ?? []).filter(result => result.n > 0
    && !['infographic', 'framework', 'diagram', 'wordcloud', 'sampling-frame', 'cooccurrence', 'macro-trend', 'summary-card'].includes(result.method));
  const primary = results.find(result => result.method === 'frequency') ?? results.find(result => result.method === 'quality-control') ?? results[0];
  return primary
    ? results.filter(
        result =>
          (result.sourceHash === primary.sourceHash &&
            result.classification === primary.classification &&
            result.n === primary.n &&
            result.total === primary.total) ||
          (result.method === 'quality-control' &&
            result.classification === primary.classification &&
            result.n === primary.n &&
            result.total > primary.n),
      )
    : [];
}

/** 从当前报告已冻结的 ResultSnapshot 中无幻觉提取描述性统计摘要 */
export function extractDescriptivePanelsFromReport(content: EditorContent): ExtractedDescriptiveStats {
  const results = descriptiveSources(content);
  const freqResults = results.filter(r => r.method === 'frequency');
  const qcResult = results.find(r => r.method === 'quality-control');
  const primarySampleResult = freqResults[0] ?? qcResult ?? results.find(r => r.n > 0);

  const sampleN = primarySampleResult?.n ?? 0;
  const totalN = primarySampleResult?.total ?? sampleN;

  const distributions: Array<{ label: string; value: number; unit: string }> = [];
  for (const fr of freqResults.slice(0, 2)) {
    const pctCol = fr.headers.findIndex(h => /%|％|占比/u.test(h));
    const countCol = fr.headers.findIndex(h => /频数|人数/u.test(h));
    for (const row of fr.rows.slice(0, 3)) {
      const cat = String(row[0] ?? '').trim();
      if (!cat || /合计|总计|valid|total/iu.test(cat)) continue;
      if (pctCol < 0 && countCol < 0) continue;
      const pctRaw = row[pctCol >= 0 ? pctCol : countCol];
      if (pctRaw === null || pctRaw === undefined || String(pctRaw).trim() === '') continue;
      const numVal =
        typeof pctRaw === 'number'
          ? pctRaw
          : Number(String(pctRaw ?? '').replace(/[%％]/gu, '').trim());
      if (Number.isFinite(numVal) && numVal >= 0 && numVal <= (pctCol >= 0 ? 100 : sampleN) && distributions.length < 5) {
        const prefix = fr.variables?.[0] ? `${fr.variables[0].slice(0, 5)}·` : '';
        distributions.push({
          label: `${prefix}${cat}`,
          value: Number(numVal.toFixed(1)),
          unit: pctCol >= 0 ? '%' : '份',
        });
      }
    }
  }

  const dimensionMeans: Array<{ label: string; value: number; unit: string }> = [];
  const ipa = results.find(r => r.method === 'ipa');
  if (ipa) {
    for (const m of ipa.metrics) {
      if (m.label.endsWith('｜表现') && typeof m.value === 'number' && Number.isFinite(m.value)) {
        const dimName = m.label.slice(0, m.label.lastIndexOf('｜'));
        if (dimName !== '分界线' && dimensionMeans.length < 5) {
          dimensionMeans.push({ label: dimName, value: Number(m.value.toFixed(2)), unit: '原量纲' });
        }
      }
    }
  }
  if (!dimensionMeans.length) {
    const profile = results.find(r => r.method === 'profile');
    if (profile) {
      for (const m of profile.metrics) {
        if (!m.label.includes('｜') || m.label.startsWith('人数｜') || typeof m.value !== 'number' || !Number.isFinite(m.value)) continue;
        if (dimensionMeans.length >= 5) break;
        // Keep each observed subgroup metric; an unweighted average is not a population mean.
        dimensionMeans.push({ label: m.label, value: Number(m.value.toFixed(2)), unit: '原量纲' });
      }
    }
  }

  const alphaSnap = results.find(r => r.method === 'alpha');
  const alphaMetric = alphaSnap?.metrics.find(m => /alpha|α/iu.test(m.label) && typeof m.value === 'number');
  const reliabilityAlpha = typeof alphaMetric?.value === 'number' ? Number(alphaMetric.value.toFixed(3)) : null;

  const firstConfirmed = content.quality?.findings.find(f => f.status === 'confirmed' && f.evidenceIds.length > 0
    && f.evidenceIds.every(id => results.some(result => result.id === id && f.confirmedHashes[id] === result.resultHash)));
  let highlightFinding = firstConfirmed?.interpretation?.split(/[。\n]/u)[0]?.trim() ?? '';
  if (!highlightFinding && dimensionMeans.length >= 2) {
    const sorted = [...dimensionMeans].sort((a, b) => a.value - b.value);
    highlightFinding = `样本核心评价维度得分依次为 ${sorted.map(item => `${item.label}（${item.value}）`).slice(0, 3).join('、')}。`;
  }
  if (!highlightFinding) {
    highlightFinding = results.length
      ? `引用 ${results.length} 项同源同分母分析快照（分析样本 n = ${sampleN}）。`
      : '尚未运行实证统计计算；当前展示框架概念布局，计算结果就绪后自动回填。';
  }

  return {
    sampleN,
    totalN,
    resultCount: results.length,
    distributions,
    dimensionMeans,
    reliabilityAlpha,
    highlightFinding,
  };
}

/** 依照双轨制与国一视觉美学规范自动提取当前报告上下文生图 Prompt（严格拦截伪刻度、伪数值、乱码汉字与假照片） */
export function buildReportDrivenImagePrompt(
  content: EditorContent,
  task: ReportImageTaskId,
  targetSectionId?: string,
  styleOverride?: EditorialArtStyleId,
): string {
  const rawTitle = content.title?.trim() || '市场调查与实证分析研究报告';
  const accent = content.accent ?? 'teal';
  const ink = figureInk(content);
  const palette = artPalette(accent, ink);
  const styleId = styleOverride ?? selectEditorialArtStyle(`${rawTitle} ${content.subtitle ?? ''}`);
  const styleSpec = EDITORIAL_ART_STYLES.find(s => s.id === styleId) ?? EDITORIAL_ART_STYLES[0];
  const sec = content.report.find(s => s.id === targetSectionId)
    ?? content.report.find(s => /描述|样本|现状/u.test(s.title))
    ?? content.report[0];
  const stats = extractDescriptivePanelsFromReport(content);
  const cleanDims = stats.dimensionMeans.map(d => qualitativeSubjectPhrase(d.label, '', 14)).filter(Boolean).slice(0, 4);
  const cleanDists = stats.distributions
    .map(d => qualitativeSubjectPhrase(d.label.split('·').pop() ?? '', '', 14))
    .filter(Boolean)
    .slice(0, 4);

  switch (task) {
    case 'descriptive_infographic': {
      const cleanTitle = qualitativeSubjectPhrase(rawTitle, '市场调查研究课题', 36);
      const dimSummary = cleanDims.join('、') || '核心体验与服务触点';
      const distSummary = cleanDists.join('、') || '多元受访人群画像';
      return enforceTrack2VisualPrompt(
        [
          `为调研课题“${cleanTitle}”创作 16:9 横版出版级课题总体特征与核心研究场景全景示意图（Editorial Topic Overall Feature & Scenario Panorama，瑞士 Bento 多分镜叙事网格）。`,
          `画面内容与分镜：以三至四个干净连贯的空间微缩分镜，具象呈现“${cleanTitle}”中的典型受访人群特征（${distSummary}）、真实使用/服务触点与关键体验环节（${dimSummary}），整体视觉与报告主题高度契合，不画死板 KPI 方格或统计柱条。`,
          `${palette.promptClause}；${styleSpec.promptClause}`,
        ].join('\n'),
        'concept',
        accent,
        styleId,
        ink,
      );
    }
    case 'section_illustration':
      return buildTrack2AssetPrompt({
        title: rawTitle,
        subtitle: content.subtitle,
        kind: 'scene',
        accent,
        style: styleId,
        ink,
        dimensions: cleanDims,
        sectionTitle: sec?.title || rawTitle,
        sectionContext: sec?.body || content.subtitle || rawTitle,
      });
    case 'report_cover':
      return buildTrack2AssetPrompt({
        title: rawTitle,
        subtitle: content.subtitle,
        kind: 'cover',
        accent,
        style: styleId,
        ink,
        dimensions: cleanDims,
      });
    case 'report_frame':
      return buildTrack2AssetPrompt({
        title: rawTitle,
        subtitle: content.subtitle,
        kind: 'frame',
        accent,
        style: styleId,
        ink,
        dimensions: cleanDims,
      });
  }
}

const PROMPT_INSTRUCTION_PATTERN = /^(?:为(?:主题|调研课题|学术研究报告|学术调查报告章节)?[「『《"“].*?[」』》"”]\s*(?:创作|生成|绘制)|(?:创作|生成|绘制)[^，。\n]*(?:信息图|插画|封面|页框))/u;

/** 清洗图表标题，避免将生图提示词指令（如“为「…」创作科研级…”）直接泄漏到正文图注中 */
export function cleanInfographicTitle(rawTitle: string | undefined, contentTitle: string, taskLabel = '描述性统计复合信息图'): string {
  const shortSubject = (contentTitle || '研究报告').replace(/[（(].*?[）)]/gu, '').trim().slice(0, 22) || '研究报告';
  const raw = (rawTitle ?? '').replace(/\s+/gu, ' ').trim();
  if (!raw || PROMPT_INSTRUCTION_PATTERN.test(raw)) {
    return `${shortSubject}核心${taskLabel}`;
  }
  const cleaned = raw
    .replace(/（[A-Za-z0-9\s-]+）/gu, '')
    .replace(/^(?:科研级|极简编辑风|出版级)/gu, '')
    .trim();
  if (cleaned.length < 4 || /创作|生成|视觉版式|构图几何/u.test(cleaned)) {
    return `${shortSubject}核心${taskLabel}`;
  }
  return cleaned;
}

let infographicSeq = 0;

/** 构造已通过 SHA-256 校验的描述性统计复合信息图 / 总体特征图 ResultSnapshot，可直接通过 placeResult 嵌入报告 */
export async function buildInfographicResultSnapshot(params: {
  content: EditorContent;
  title?: string;
  prompt?: string;
  classification?: ResultSnapshot['classification'];
}): Promise<ResultSnapshot> {
  const existing = params.content.quality?.results ?? [];
  if (params.content.quality) await verifyResearchQuality(params.content.quality);
  const stats = extractDescriptivePanelsFromReport(params.content), sources = descriptiveSources(params.content);
  const classification = sources[0]?.classification ?? 'simulated';
  if (params.classification && params.classification !== classification) throw Error('派生图形须保留来源结果的数据分类。');
  const resolvedTitle = cleanInfographicTitle(params.title, params.content.title, '描述性统计复合信息图');
  const sourceHash = await digestText(JSON.stringify(sources.map(result => ({ id: result.id, resultHash: result.resultHash,
    sourceHash: result.sourceHash, classification: result.classification, n: result.n, total: result.total })).sort((a, b) => a.id.localeCompare(b.id))));

  const rows: (string | number | null)[][] = [
    ['KPI', '分析样本量 n', sources.length ? stats.sampleN : '未登记', sources.length ? '份' : '待计算'],
    ['KPI', '同源同分母分析结果', stats.resultCount, '项快照'],
    ...(stats.reliabilityAlpha !== null ? [['KPI', '量表 Cronbach α', stats.reliabilityAlpha, '内部一致性']] : []),
    ...stats.distributions.map(d => ['频数分布', d.label, d.value, d.unit]),
    ...stats.dimensionMeans.map(d => ['均值评价', d.label, d.value, d.unit]),
    ['结论摘要', stats.highlightFinding.slice(0, 64), null, sources.length ? '依据已登记来源快照' : '概念布局，无调查结果'],
    ...sources.map(result => ['来源快照', result.id, result.resultHash, result.sourceHash]),
  ];

  const metrics = [
    { label: '分析样本量', value: stats.sampleN },
    { label: '涵盖分布与维度指标数', value: stats.distributions.length + stats.dimensionMeans.length },
  ];

  const unsigned = parseResultSnapshot({
    id: `infographic-${Date.now().toString(36)}-${(++infographicSeq).toString(36)}`,
    title: resolvedTitle,
    sourceName: sources.length ? '已登记分析快照的同源派生图形' : '概念布局（无调查数据）',
    sourceUrl: '',
    sourceHash,
    resultHash: '0'.repeat(64),
    classification,
    method: 'infographic',
    n: stats.sampleN,
    total: stats.totalN,
    headers: ['面板区域', '指标项', '数值', '单位/说明'],
    rows,
    metrics,
    warnings: sources.length ? ['图形引用来源快照行所列的结果版本；分析样本量不等同于已通过质控的有效答卷数。',
      ...(existing.length > sources.length ? ['不同来源、数据分类或分析分母的结果未合并到本图。'] : [])]
      : ['当前报告尚无可用定量统计结果，仅展示概念布局，不含受访者实测数据。'],
    variables: ['样本分布', '核心维度'],
  });

  return {
    ...unsigned,
    resultHash: await digestText(JSON.stringify(resultPayload(unsigned))),
  };
}

/** 即时合成当前任务的确定性高清矢量预览（与 A4/Word/LaTeX 共用渲染底座） */
export async function buildPreviewSvgForTask(params: {
  content: EditorContent;
  task: ReportImageTaskId;
  prompt: string;
  accentHex: string;
}): Promise<{ svg: string; snapshot: ResultSnapshot }> {
  const taskLabel = REPORT_IMAGE_TASKS.find(t => t.id === params.task)?.label ?? '描述性统计复合信息图';
  const snapshot = await buildInfographicResultSnapshot({
    content: params.content,
    title: cleanInfographicTitle(undefined, params.content.title, taskLabel),
    prompt: params.prompt,
  });
  const svg = descriptiveInfographicSVG(snapshot, params.accentHex);
  return { svg, snapshot };
}

/* ───────── Isomorphic Pure-Web PNG Codec & Deterministic A4 Page-Art Synthesizer ───────── */

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_ALPHABET[(triplet >>> 18) & 63];
    out += BASE64_ALPHABET[(triplet >>> 12) & 63];
    out += i + 1 < len ? BASE64_ALPHABET[(triplet >>> 6) & 63] : '=';
    out += i + 2 < len ? BASE64_ALPHABET[triplet & 63] : '=';
  }
  return out;
}

function base64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/gu, '');
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const byteLen = Math.floor((clean.length * 3) / 4) - pad;
  const out = new Uint8Array(byteLen);
  let pos = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_ALPHABET.indexOf(clean[i]);
    const c1 = BASE64_ALPHABET.indexOf(clean[i + 1]);
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 2]);
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_ALPHABET.indexOf(clean[i + 3]);
    const triplet = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    if (pos < byteLen) out[pos++] = (triplet >>> 16) & 255;
    if (pos < byteLen) out[pos++] = (triplet >>> 8) & 255;
    if (pos < byteLen) out[pos++] = triplet & 255;
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(typeBytes: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < typeBytes.length; i++) c = CRC_TABLE[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8);
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function writeU32BE(target: Uint8Array, offset: number, val: number): void {
  target[offset] = (val >>> 24) & 255;
  target[offset + 1] = (val >>> 16) & 255;
  target[offset + 2] = (val >>> 8) & 255;
  target[offset + 3] = val & 255;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = Uint8Array.from(type, ch => ch.charCodeAt(0));
  const out = new Uint8Array(12 + data.length);
  writeU32BE(out, 0, data.length);
  out.set(typeBytes, 4);
  out.set(data, 8);
  writeU32BE(out, 8 + data.length, crc32(typeBytes, data));
  return out;
}

async function zlibCompress(raw: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(raw as unknown as BufferSource).then(() => writer.close());
  const compressed = new Uint8Array(await new Response(stream.readable).arrayBuffer());
  await writePromise;
  return compressed;
}

async function encodePngFromRgba(width: number, height: number, rgba: Uint8Array, withAlpha: boolean): Promise<Uint8Array> {
  const channels = withAlpha ? 4 : 3;
  const rowStride = 1 + width * channels;
  const scanlines = new Uint8Array(height * rowStride);
  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowStride;
    scanlines[rowOffset] = 0; // Filter 0 (None)
    const srcRow = y * width * 4;
    if (withAlpha) {
      scanlines.set(rgba.subarray(srcRow, srcRow + width * 4), rowOffset + 1);
    } else {
      let dst = rowOffset + 1;
      for (let x = 0; x < width; x++) {
        const s = srcRow + x * 4;
        scanlines[dst++] = rgba[s];
        scanlines[dst++] = rgba[s + 1];
        scanlines[dst++] = rgba[s + 2];
      }
    }
  }
  const idatPayload = await zlibCompress(scanlines);
  const ihdr = new Uint8Array(13);
  writeU32BE(ihdr, 0, width);
  writeU32BE(ihdr, 4, height);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = withAlpha ? 6 : 2; // RGBA or RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const cIhdr = pngChunk('IHDR', ihdr);
  const cIdat = pngChunk('IDAT', idatPayload);
  const cIend = pngChunk('IEND', new Uint8Array(0));
  const png = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  let offset = 0;
  for (const part of [sig, cIhdr, cIdat, cIend]) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function seedFromString(seedText: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedText.length; i++) {
    h ^= seedText.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 0x9e3779b9;
}

function fillRectRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: readonly [number, number, number],
  alpha = 255,
): void {
  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(width, Math.ceil(x1));
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(height, Math.ceil(y1));
  const aFrac = alpha / 255;
  for (let y = minY; y < maxY; y++) {
    for (let x = minX; x < maxX; x++) {
      const idx = (y * width + x) * 4;
      if (alpha >= 255 || rgba[idx + 3] === 0) {
        rgba[idx] = rgb[0];
        rgba[idx + 1] = rgb[1];
        rgba[idx + 2] = rgb[2];
        rgba[idx + 3] = alpha;
      } else {
        rgba[idx] = Math.round(rgba[idx] * (1 - aFrac) + rgb[0] * aFrac);
        rgba[idx + 1] = Math.round(rgba[idx + 1] * (1 - aFrac) + rgb[1] * aFrac);
        rgba[idx + 2] = Math.round(rgba[idx + 2] * (1 - aFrac) + rgb[2] * aFrac);
        rgba[idx + 3] = Math.min(255, Math.max(rgba[idx + 3], alpha));
      }
    }
  }
}

function sanitizeArtNote(raw: string, fallback: string): string {
  const cleaned = (raw || '')
    .replace(/[\u0000-\u001f\u007f]/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return Array.from(cleaned || fallback).slice(0, PAGE_ART_LIMITS.note).join('');
}

export interface DeterministicCoverArtOptions {
  title?: string;
  /** Varies the geometry for side-by-side candidates sharing one project palette and medium. */
  variantIndex?: number;
  accent?: EditorContent['accent'];
  style?: EditorialArtStyleId;
  note?: string;
}

function mixRgb(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return [
    Math.round(a[0] + (b[0] - a[0]) * c),
    Math.round(a[1] + (b[1] - a[1]) * c),
    Math.round(a[2] + (b[2] - a[2]) * c),
  ];
}

function blendOpaqueRgba(
  rgba: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  rgb: readonly [number, number, number],
  alphaFrac: number,
): void {
  if (x < 0 || x >= width || y < 0 || y >= height || alphaFrac <= 0) return;
  const a = alphaFrac >= 1 ? 1 : alphaFrac;
  const idx = (y * width + x) * 4;
  if (a >= 0.996) {
    rgba[idx] = rgb[0];
    rgba[idx + 1] = rgb[1];
    rgba[idx + 2] = rgb[2];
    rgba[idx + 3] = 255;
    return;
  }
  const inv = 1 - a;
  rgba[idx] = Math.round(rgba[idx] * inv + rgb[0] * a);
  rgba[idx + 1] = Math.round(rgba[idx + 1] * inv + rgb[1] * a);
  rgba[idx + 2] = Math.round(rgba[idx + 2] * inv + rgb[2] * a);
  rgba[idx + 3] = 255;
}

/**
 * Pure-RGB straight-alpha stamp for transparent frame PNGs: preserves exact palette RGB swatches
 * while delivering smooth sub-pixel anti-aliasing via alpha coverage.
 */
function stampPureAlphaPixel(
  rgba: Uint8Array,
  width: number,
  height: number,
  x: number,
  y: number,
  rgb: readonly [number, number, number],
  alphaByte: number,
): void {
  if (x < 0 || x >= width || y < 0 || y >= height || alphaByte <= 0) return;
  const a = alphaByte > 255 ? 255 : Math.round(alphaByte);
  const idx = (y * width + x) * 4;
  const oldA = rgba[idx + 3];
  if (oldA === 0) {
    rgba[idx] = rgb[0];
    rgba[idx + 1] = rgb[1];
    rgba[idx + 2] = rgb[2];
    rgba[idx + 3] = a;
    return;
  }
  if (rgba[idx] === rgb[0] && rgba[idx + 1] === rgb[1] && rgba[idx + 2] === rgb[2]) {
    rgba[idx + 3] = Math.min(255, Math.round(oldA + a * (1 - oldA / 255)));
    return;
  }
  if (a >= oldA) {
    rgba[idx] = rgb[0];
    rgba[idx + 1] = rgb[1];
    rgba[idx + 2] = rgb[2];
    rgba[idx + 3] = a;
  }
}

function drawPureAlphaRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  rgb: readonly [number, number, number],
  alphaByte: number,
): void {
  const minX = Math.max(0, Math.floor(x0));
  const maxX = Math.min(width, Math.ceil(x1));
  const minY = Math.max(0, Math.floor(y0));
  const maxY = Math.min(height, Math.ceil(y1));
  for (let y = minY; y < maxY; y++) {
    for (let x = minX; x < maxX; x++) {
      stampPureAlphaPixel(rgba, width, height, x, y, rgb, alphaByte);
    }
  }
}

function drawPureAlphaSegment(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  thickness: number,
  rgb: readonly [number, number, number],
  alphaByte: number,
): void {
  const half = Math.max(0.5, thickness * 0.5);
  const pad = half + 1.2;
  const minX = Math.max(0, Math.floor(Math.min(x0, x1) - pad));
  const maxX = Math.min(width - 1, Math.ceil(Math.max(x0, x1) + pad));
  const minY = Math.max(0, Math.floor(Math.min(y0, y1) - pad));
  const maxY = Math.min(height - 1, Math.ceil(Math.max(y0, y1) + pad));
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy || 1;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / lenSq));
      const px = x0 + t * dx;
      const py = y0 + t * dy;
      const dist = Math.hypot(x - px, y - py);
      if (dist <= half + 1) {
        const cov = dist <= half ? 1 : Math.max(0, 1 - (dist - half));
        stampPureAlphaPixel(rgba, width, height, x, y, rgb, alphaByte * cov);
      }
    }
  }
}

function drawPureAlphaDiamond(
  rgba: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  rgb: readonly [number, number, number],
  alphaByte: number,
): void {
  const r = Math.max(1, radius);
  const minX = Math.max(0, Math.floor(cx - r - 1));
  const maxX = Math.min(width - 1, Math.ceil(cx + r + 1));
  const minY = Math.max(0, Math.floor(cy - r - 1));
  const maxY = Math.min(height - 1, Math.ceil(cy + r + 1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const d = Math.abs(x - cx) + Math.abs(y - cy);
      if (d <= r + 1) {
        const cov = d <= r ? 1 : Math.max(0, 1 - (d - r));
        stampPureAlphaPixel(rgba, width, height, x, y, rgb, alphaByte * cov);
      }
    }
  }
}

function drawPureAlphaEllipseBlob(
  rgba: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number,
  rgb: readonly [number, number, number],
  alphaByte: number,
): void {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const bound = Math.max(rx, ry) + 2;
  const minX = Math.max(0, Math.floor(cx - bound));
  const maxX = Math.min(width - 1, Math.ceil(cx + bound));
  const minY = Math.max(0, Math.floor(cy - bound));
  const maxY = Math.min(height - 1, Math.ceil(cy + bound));
  const invRx = 1 / Math.max(1, rx);
  const invRy = 1 / Math.max(1, ry);
  for (let y = minY; y <= maxY; y++) {
    const dy = y - cy;
    for (let x = minX; x <= maxX; x++) {
      const dx = x - cx;
      const u = (dx * cosA + dy * sinA) * invRx;
      const v = (-dx * sinA + dy * cosA) * invRy;
      const d = Math.hypot(u, v);
      if (d <= 1.08) {
        const cov = d <= 0.85 ? 1 : Math.max(0, (1.08 - d) / 0.23);
        stampPureAlphaPixel(rgba, width, height, x, y, rgb, alphaByte * cov);
      }
    }
  }
}

function drawSongCornerFiligree(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  arm: number,
  inset: number,
  primaryRgb: readonly [number, number, number],
  accentRgb: readonly [number, number, number],
  opaqueMode: boolean,
): void {
  const corners: ReadonlyArray<[number, number, number, number]> = [
    [x0, y0, 1, 1],
    [x1, y0, -1, 1],
    [x0, y1, 1, -1],
    [x1, y1, -1, -1],
  ];
  const drawBar = (ax: number, ay: number, bx: number, by: number, rgb: readonly [number, number, number], alphaByte: number) => {
    const lx0 = Math.min(ax, bx);
    const lx1 = Math.max(ax, bx);
    const ly0 = Math.min(ay, by);
    const ly1 = Math.max(ay, by);
    if (opaqueMode) {
      fillRectRgba(rgba, width, height, lx0, ly0, lx1, ly1, rgb, alphaByte);
    } else {
      drawPureAlphaRect(rgba, width, height, lx0, ly0, lx1, ly1, rgb, alphaByte);
    }
  };
  for (const [cx, cy, sx, sy] of corners) {
    // Outer L-bracket
    drawBar(cx, cy, cx + sx * arm, cy + sy * 3, primaryRgb, 230);
    drawBar(cx, cy, cx + sx * 3, cy + sy * arm, primaryRgb, 230);
    // Inner stepped Song-style key-fret (回纹)
    const ix = cx + sx * inset;
    const iy = cy + sy * inset;
    const innerArm = Math.round(arm * 0.56);
    drawBar(ix, iy, ix + sx * innerArm, iy + sy * 2, accentRgb, 195);
    drawBar(ix, iy, ix + sx * 2, iy + sy * innerArm, accentRgb, 195);
    // Corner diamond stud
    const dx = Math.round(cx + sx * (inset + 9));
    const dy = Math.round(cy + sy * (inset + 9));
    if (opaqueMode) {
      for (let py = dy - 4; py <= dy + 4; py++) {
        for (let px = dx - 4; px <= dx + 4; px++) {
          const dist = Math.abs(px - dx) + Math.abs(py - dy);
          if (dist <= 4) {
            blendOpaqueRgba(rgba, width, height, px, py, accentRgb, dist <= 3 ? 0.85 : 0.42);
          }
        }
      }
    } else {
      drawPureAlphaDiamond(rgba, width, height, dx, dy, 3.8, accentRgb, 210);
    }
  }
}

function clearFrameProtectedZones(rgba: Uint8Array, width: number, height: number): void {
  const pxPerMm = width / 210;
  for (const zone of FRAME_CLEAR_ZONES_MM) {
    const x0 = Math.max(0, Math.floor(zone.x0 * pxPerMm) - 1);
    const y0 = Math.max(0, Math.floor(zone.y0 * pxPerMm) - 1);
    const x1 = Math.min(width, Math.ceil(zone.x1 * pxPerMm) + 1);
    const y1 = Math.min(height, Math.ceil(zone.y1 * pxPerMm) + 1);
    for (let y = y0; y < y1; y++) {
      const rowStart = (y * width + x0) * 4;
      const rowEnd = (y * width + x1) * 4;
      rgba.fill(0, rowStart, rowEnd);
    }
  }
}

/**
 * Synthesizes a valid A4 portrait PNG (`1240×1754` = exact `210:297` aspect, `<= 1 MB`) with multi-stop archival
 * tonal gradients, subtle warm paper grain, anti-aliased topographic contour bands / layered translucent curves,
 * and Song-style perimeter corner filigree differentiated across editorial styles, then derives `FigurePalette/v1`.
 */
export async function synthesizeDeterministicCoverArt(
  options: DeterministicCoverArtOptions = {},
): Promise<{ coverImage: CoverImage; figurePalette: FigurePalette }> {
  // 1240×1754: crisp print-grade A4 portrait (150 DPI exact A4 ratio, >= 800 minWidth, fast < 45ms synthesis)
  const width = 1240;
  const height = 1754;
  const accent = options.accent ?? 'teal';
  const paletteSpec = ZHENGDA_ACCENT_PALETTES[accent] ?? ZHENGDA_ACCENT_PALETTES.teal;
  const title = options.title?.trim() || '市场调查与实证分析研究报告';
  const style = options.style ?? selectEditorialArtStyle(title);
  const variant = options.variantIndex ?? 0;
  const seed = seedFromString(`${title}|${accent}|${style}|${variant}`);

  const paperRgb = hexToRgb(paletteSpec.paperHex);
  const primaryRgb = hexToRgb(paletteSpec.hex);
  const secondaryRgb = hexToRgb(paletteSpec.secondaryHex);
  const oppositeRgb = hexToRgb(paletteSpec.oppositeHex);
  const inkRgb = hexToRgb(paletteSpec.inkHex);
  const mutedRgb = hexToRgb(paletteSpec.mutedHex);
  const warmTopRgb = mixRgb(paperRgb, [255, 254, 250], 0.45);
  const warmMidRgb = mixRgb(paperRgb, primaryRgb, 0.045);
  const warmLowRgb = mixRgb(paperRgb, primaryRgb, 0.12);

  const rgba = new Uint8Array(width * height * 4);

  // 1. Multi-stop smooth archival tonal gradient + subtle laid-paper micro-grain (fast row-quantized for tight PNG size)
  const grainAmp = style === 'risograph_printmaking' ? 2 : 1;
  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    const bandColor =
      t < 0.48
        ? mixRgb(warmTopRgb, warmMidRgb, t / 0.48)
        : mixRgb(warmMidRgb, warmLowRgb, (t - 0.48) / 0.52);
    // Subtle laid-paper horizontal fiber modulation (periodic pattern compresses tightly in deflate)
    const rowFiber = ((y & 3) === 0 ? grainAmp : (y & 3) === 2 ? -grainAmp : 0);
    const baseR = Math.max(0, Math.min(255, bandColor[0] + rowFiber));
    const baseG = Math.max(0, Math.min(255, bandColor[1] + rowFiber));
    const baseB = Math.max(0, Math.min(255, bandColor[2] + rowFiber));
    let off = y * width * 4;
    for (let x = 0; x < width; x++) {
      const colWeave = ((x + y) & 7) === 0 ? -1 : 0;
      rgba[off++] = baseR + colWeave;
      rgba[off++] = baseG + colWeave;
      rgba[off++] = baseB + colWeave;
      rgba[off++] = 255;
    }
  }

  // 2. Refined editorial outer perimeter rules + Song-style corner filigree (top 46% interior remains pure breathing space)
  const padX = 88;
  const topY = 86;
  const botY = height - 86;
  fillRectRgba(rgba, width, height, padX, topY, width - padX, topY + 4, primaryRgb, 235);
  fillRectRgba(rgba, width, height, padX, topY + 11, width - padX, topY + 13, secondaryRgb, 195);
  fillRectRgba(rgba, width, height, padX, botY - 3, width - padX, botY, inkRgb, 195);
  fillRectRgba(rgba, width, height, padX, botY - 10, width - padX, botY - 9, secondaryRgb, 140);
  drawSongCornerFiligree(rgba, width, height, padX, topY, width - padX, botY, 54, 14, primaryRgb, secondaryRgb, true);

  // Subtle architectural margin guide ticks (delicate editorial precision)
  fillRectRgba(rgba, width, height, padX, topY + 48, padX + 2, botY - 48, primaryRgb, 32);
  fillRectRgba(rgba, width, height, width - padX - 2, topY + 48, width - padX, botY - 48, primaryRgb, 32);

  // 3. Lower-half bespoke anti-aliased composition strictly below y = 840 (48%) so top typography stays unobstructed
  const phase = ((seed % 360) * Math.PI) / 180 + variant * 0.42;
  const shift = (((seed + variant * 3) % 9) - 4) * 24;
  const composeTop = 835;
  const composeBot = botY - 36;
  const leftBound = padX + 18;
  const rightBound = width - padX - 18;

  if (style === 'spatial_diorama') {
    // Layered translucent isometric terraces + sweeping orbital elevation curves + architectural prism columns
    for (let x = leftBound; x < rightBound; x++) {
      const u = (x - leftBound) / (rightBound - leftBound);
      const yWaveA = 955 + Math.sin(u * Math.PI * 1.65 + phase) * 58 - u * 44;
      const yWaveB = 1135 + Math.cos(u * Math.PI * 1.45 - phase * 0.7) * 52 + u * 36;
      const yWaveC = 1320 + Math.sin(u * Math.PI * 2.1 + phase * 0.5) * 44;

      const yA = Math.max(composeTop, Math.floor(yWaveA));
      const yB = Math.max(composeTop, Math.floor(yWaveB));
      const yC = Math.max(composeTop, Math.floor(yWaveC));

      for (let y = yA; y < composeBot; y++) {
        const edgeA = y - yWaveA;
        if (edgeA < 1.5) blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, Math.max(0, edgeA / 1.5) * 0.14);
        else blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, 0.12);
      }
      for (let y = yB; y < composeBot; y++) {
        const edgeB = y - yWaveB;
        blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, edgeB < 1.5 ? Math.max(0, edgeB / 1.5) * 0.24 : 0.22);
      }
      for (let y = yC; y < composeBot; y++) {
        const edgeC = y - yWaveC;
        blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, edgeC < 1.5 ? Math.max(0, edgeC / 1.5) * 0.78 : 0.78);
      }
      // Crisp anti-aliased golden elevation contour line
      const contourY = Math.round(yWaveA - 18);
      blendOpaqueRgba(rgba, width, height, x, contourY - 1, secondaryRgb, 0.45);
      blendOpaqueRgba(rgba, width, height, x, contourY, secondaryRgb, 0.92);
      blendOpaqueRgba(rgba, width, height, x, contourY + 1, secondaryRgb, 0.45);
    }

    // Faceted architectural monoliths (angled top bevels, not raw Atari rectangles)
    const p1x0 = Math.max(leftBound + 28, Math.min(rightBound - 560, 190 + shift));
    const p1x1 = p1x0 + 340;
    const p2x0 = p1x1 + 26;
    const p2x1 = p2x0 + 230;
    const p3x0 = p2x1 + 24;
    const p3x1 = Math.min(rightBound - 24, p3x0 + 180);

    for (let x = p1x0; x < p1x1; x++) {
      const slopeY = Math.round(985 + (x - p1x0) * 0.16);
      for (let y = slopeY; y < composeBot - 20; y++) {
        const shade = mixRgb(primaryRgb, inkRgb, ((y - slopeY) / 620) * 0.22);
        blendOpaqueRgba(rgba, width, height, x, y, shade, 0.94);
      }
      blendOpaqueRgba(rgba, width, height, x, slopeY, paperRgb, 0.75);
      blendOpaqueRgba(rgba, width, height, x, slopeY + 1, paperRgb, 0.55);
    }
    for (let x = p2x0; x < p2x1; x++) {
      const slopeY = Math.round(1095 - (x - p2x0) * 0.14);
      for (let y = slopeY; y < composeBot - 20; y++) {
        blendOpaqueRgba(rgba, width, height, x, y, secondaryRgb, 0.92);
      }
      blendOpaqueRgba(rgba, width, height, x, slopeY, paperRgb, 0.7);
    }
    for (let x = p3x0; x < p3x1; x++) {
      const slopeY = Math.round(1210 + (x - p3x0) * 0.18);
      for (let y = slopeY; y < composeBot - 20; y++) {
        blendOpaqueRgba(rgba, width, height, x, y, oppositeRgb, 0.92);
      }
      blendOpaqueRgba(rgba, width, height, x, slopeY, paperRgb, 0.65);
    }
  } else if (style === 'risograph_printmaking') {
    // Risograph overprint layered harmonic wave bands + copperplate horizontal engraving lines + print medallion sun
    const sunCx = Math.round(width * 0.7 + shift * 0.8);
    const sunCy = 1045 + (variant % 3) * 26;
    const sunR = 165;
    for (let y = sunCy - sunR - 2; y <= sunCy + sunR + 2; y++) {
      for (let x = sunCx - sunR - 2; x <= sunCx + sunR + 2; x++) {
        const d = Math.hypot(x - sunCx, y - sunCy);
        if (d <= sunR + 1.5) {
          const edge = d <= sunR ? 1 : Math.max(0, 1 - (d - sunR) / 1.5);
          blendOpaqueRgba(rgba, width, height, x, y, secondaryRgb, edge * 0.82);
        }
      }
    }
    // Offset risograph counter-disc in opposite ink
    const discCx = sunCx - 110;
    const discCy = sunCy + 98;
    const discR = 118;
    for (let y = discCy - discR - 2; y <= discCy + discR + 2; y++) {
      for (let x = discCx - discR - 2; x <= discCx + discR + 2; x++) {
        const d = Math.hypot(x - discCx, y - discCy);
        if (d <= discR + 1.5) {
          const edge = d <= discR ? 1 : Math.max(0, 1 - (d - discR) / 1.5);
          blendOpaqueRgba(rgba, width, height, x, y, oppositeRgb, edge * 0.78);
        }
      }
    }

    // Sweeping risograph printmaking contour bands (anti-aliased sine ridges)
    for (let x = leftBound; x < rightBound; x++) {
      const u = (x - leftBound) / (rightBound - leftBound);
      const y1 = 1095 + Math.sin(u * Math.PI * 2.2 + phase) * 68 + Math.cos(u * Math.PI * 1.1) * 24;
      const y2 = 1265 + Math.sin(u * Math.PI * 1.85 + phase + 1.1) * 62;
      const y3 = 1425 + Math.cos(u * Math.PI * 2.4 - phase * 0.8) * 42;

      for (let y = Math.max(composeTop, Math.floor(y1)); y < composeBot; y++) {
        const cov = y - y1 < 1.5 ? Math.max(0, (y - y1) / 1.5) : 1;
        // Subtle copperplate horizontal print rhythm inside first band
        const hatch = (y % 8 === 0) ? 0.34 : 0.22;
        blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, cov * hatch);
      }
      for (let y = Math.max(composeTop, Math.floor(y2)); y < composeBot; y++) {
        const cov = y - y2 < 1.5 ? Math.max(0, (y - y2) / 1.5) : 1;
        blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, cov * 0.58);
      }
      for (let y = Math.max(composeTop, Math.floor(y3)); y < composeBot; y++) {
        const cov = y - y3 < 1.5 ? Math.max(0, (y - y3) / 1.5) : 1;
        blendOpaqueRgba(rgba, width, height, x, y, primaryRgb, cov * 0.92);
      }
      // Fine engraved top accent trace
      const lineY = Math.round(y1 - 24);
      blendOpaqueRgba(rgba, width, height, x, lineY, inkRgb, 0.52);
      blendOpaqueRgba(rgba, width, height, x, lineY + 1, inkRgb, 0.26);
    }
    // Crisp copperplate upper horizontal register lines
    for (let y = 864; y <= 916; y += 13) {
      fillRectRgba(rgba, width, height, leftBound, y, leftBound + 420 + shift, y + 2, mutedRgb, 110);
    }
  } else {
    // 'architectural_papercut': layered museum card-stock topographic waves + soft shadow relief + accent arches
    const layers: ReadonlyArray<{
      baseY: number;
      amp1: number;
      amp2: number;
      freq1: number;
      freq2: number;
      offset: number;
      rgb: readonly [number, number, number];
      alpha: number;
    }> = [
      { baseY: 965, amp1: 64, amp2: 26, freq1: 1.6, freq2: 3.1, offset: phase, rgb: primaryRgb, alpha: 0.16 },
      { baseY: 1110, amp1: 72, amp2: 22, freq1: 1.9, freq2: 3.4, offset: phase + 0.95, rgb: secondaryRgb, alpha: 0.58 },
      { baseY: 1255, amp1: 58, amp2: 24, freq1: 1.5, freq2: 2.9, offset: phase + 2.05, rgb: primaryRgb, alpha: 0.72 },
      { baseY: 1410, amp1: 48, amp2: 18, freq1: 2.2, freq2: 3.8, offset: phase + 3.1, rgb: primaryRgb, alpha: 0.95 },
    ];

    for (let x = leftBound; x < rightBound; x++) {
      const u = (x - leftBound) / (rightBound - leftBound);
      for (const layer of layers) {
        const ridgeY =
          layer.baseY +
          Math.sin(u * Math.PI * layer.freq1 + layer.offset) * layer.amp1 +
          Math.cos(u * Math.PI * layer.freq2 - layer.offset * 0.5) * layer.amp2;
        const startY = Math.max(composeTop, Math.floor(ridgeY));
        // Soft paper-cut drop-highlight crest above ridge
        for (let k = -3; k < 0; k++) {
          blendOpaqueRgba(rgba, width, height, x, startY + k, paperRgb, (4 + k) * 0.14);
        }
        for (let y = startY; y < composeBot; y++) {
          const edge = y - ridgeY;
          const cov = edge < 1.5 ? Math.max(0, edge / 1.5) : 1;
          blendOpaqueRgba(rgba, width, height, x, y, layer.rgb, cov * layer.alpha);
        }
      }
      // Top delicate golden topographic thread
      const threadY = Math.round(
        922 + Math.sin(u * Math.PI * 1.6 + phase) * 58 + Math.cos(u * Math.PI * 3.1 - phase * 0.5) * 20,
      );
      blendOpaqueRgba(rgba, width, height, x, threadY - 1, secondaryRgb, 0.45);
      blendOpaqueRgba(rgba, width, height, x, threadY, secondaryRgb, 0.92);
      blendOpaqueRgba(rgba, width, height, x, threadY + 1, secondaryRgb, 0.45);
    }

    // Layered paper-cut arch medallion in opposite ink (guarantees rich 3rd swatch extraction + focal anchor)
    const archCx = Math.round(width * 0.68 + shift * 0.7);
    const archTopY = 1055;
    const archR = 132;
    for (let y = archTopY; y < composeBot - 24; y++) {
      for (let x = archCx - archR; x <= archCx + archR; x++) {
        if (x < leftBound || x >= rightBound) continue;
        const inCap = y >= archTopY + archR || Math.hypot(x - archCx, y - (archTopY + archR)) <= archR;
        if (!inCap) continue;
        const innerDist = Math.abs(x - archCx);
        const shade = innerDist < archR * 0.65 ? oppositeRgb : mixRgb(oppositeRgb, inkRgb, 0.18);
        blendOpaqueRgba(rgba, width, height, x, y, shade, 0.88);
      }
    }
    // Delicate ivory arch rim highlight
    for (let deg = 180; deg <= 360; deg += 0.5) {
      const rad = (deg * Math.PI) / 180;
      const rx = Math.round(archCx + Math.cos(rad) * (archR - 14));
      const ry = Math.round(archTopY + archR + Math.sin(rad) * (archR - 14));
      blendOpaqueRgba(rgba, width, height, rx, ry, paperRgb, 0.72);
    }
  }

  const pngBytes = await encodePngFromRgba(width, height, rgba, false);
  const figurePalette = parseFigurePalette(paletteFromPixels(rgba, 'cover'));
  const styleLabel = EDITORIAL_ART_STYLES.find(s => s.id === style)?.zhLabel ?? '建筑折纸浮雕';
  const note = sanitizeArtNote(
    options.note ?? `国奖级 A4 报告封面（${paletteSpec.zhName} · ${styleLabel}，预留标题留白，零伪造数值与文字）`,
    '国奖级 A4 报告封面底图',
  );
  const coverImage = parseCoverImage({
    schema: 'CoverImage/v1',
    mime: 'image/png',
    data: bytesToBase64(pngBytes),
    widthPx: width,
    heightPx: height,
    note,
  });
  return { coverImage, figurePalette };
}

export interface DeterministicFrameArtOptions {
  accent?: EditorContent['accent'];
  note?: string;
  ink?: FigureInk;
}

/**
 * Synthesizes a valid transparent A4 PNG (`FrameImage/v1`, `1240×1754`, `<= 600 KB`) whose Song-style perimeter
 * hairlines and corner filigree sit strictly in the outer band so `FRAME_CLEAR_ZONES_MM` stays 100% alpha=0.
 */
export async function synthesizeDeterministicFrameArt(
  options: DeterministicFrameArtOptions = {},
): Promise<FrameImage> {
  const width = 1240;
  const height = 1754;
  const accent = options.accent ?? 'teal';
  const paletteSpec = artPalette(accent, options.ink);
  const primaryRgb = hexToRgb(paletteSpec.hex);
  const mutedRgb = hexToRgb(paletteSpec.mutedHex);

  const rgba = new Uint8Array(width * height * 4);
  const pxPerMm = width / 210; // ~5.905 px/mm (150 DPI A4)
  const xOuter = Math.round(11.5 * pxPerMm);
  const yTop = Math.round(11.5 * pxPerMm);
  const yBottom = height - Math.round(11.5 * pxPerMm);
  const pageNumLeft = Math.floor(76 * pxPerMm);
  const pageNumRight = Math.ceil(134 * pxPerMm);

  // Top double editorial rule (stays strictly above y0 = 22.4mm)
  drawPureAlphaRect(rgba, width, height, xOuter, yTop, width - xOuter, yTop + 4, primaryRgb, 225);
  drawPureAlphaRect(rgba, width, height, xOuter + 14, yTop + 10, width - xOuter - 14, yTop + 12, mutedRgb, 175);

  // Delicate outer vertical side hairlines
  drawPureAlphaRect(rgba, width, height, xOuter, yTop + 56, xOuter + 2, yBottom - 56, primaryRgb, 85);
  drawPureAlphaRect(rgba, width, height, width - xOuter - 2, yTop + 56, width - xOuter, yBottom - 56, primaryRgb, 85);

  // Bottom double hairline split cleanly around page-number clear zone (80..130mm)
  drawPureAlphaRect(rgba, width, height, xOuter, yBottom - 3, pageNumLeft, yBottom, mutedRgb, 185);
  drawPureAlphaRect(rgba, width, height, pageNumRight, yBottom - 3, width - xOuter, yBottom, mutedRgb, 185);
  drawPureAlphaRect(rgba, width, height, xOuter + 14, yBottom - 10, pageNumLeft - 8, yBottom - 8, primaryRgb, 125);
  drawPureAlphaRect(rgba, width, height, pageNumRight + 8, yBottom - 10, width - xOuter - 14, yBottom - 8, primaryRgb, 125);
  drawPureAlphaDiamond(rgba, width, height, pageNumLeft + 2, yBottom - 2, 3.2, primaryRgb, 200);
  drawPureAlphaDiamond(rgba, width, height, pageNumRight - 2, yBottom - 2, 3.2, primaryRgb, 200);

  // Song-style stepped corner filigree brackets & diamonds (pure primaryRgb & mutedRgb swatches only!)
  drawSongCornerFiligree(rgba, width, height, xOuter, yTop, width - xOuter, yBottom, Math.round(9.5 * pxPerMm), 13, primaryRgb, mutedRgb, false);

  // Enforce 100% alpha=0 inside FRAME_CLEAR_ZONES_MM
  clearFrameProtectedZones(rgba, width, height);

  const pngBytes = await encodePngFromRgba(width, height, rgba, true);
  const note = sanitizeArtNote(
    options.note ?? `国奖级 A4 极简学术页框（${paletteSpec.zhName}，正文与页码保护区全透明）`,
    '国奖级 A4 极简学术页框',
  );
  const palette = frameDecorationColors(rgba);
  return parseFrameImage({
    ...(palette ? { palette } : {}),
    schema: 'FrameImage/v1',
    mime: 'image/png',
    data: bytesToBase64(pngBytes),
    widthPx: width,
    heightPx: height,
    note,
  });
}

function defaultPaletteForAccent(accent: EditorContent['accent']): FigurePalette {
  const spec = ZHENGDA_ACCENT_PALETTES[accent] ?? ZHENGDA_ACCENT_PALETTES.teal;
  return parseFigurePalette({
    schema: 'FigurePalette/v1',
    primary: spec.hex,
    secondary: spec.secondaryHex,
    opposite: spec.oppositeHex,
    source: 'cover',
  });
}

/* ───────── 1-Call Bespoke Report Cover + Auto-Derived FigurePalette Helper ───────── */

export interface GenerateReportCoverArtOptions {
  /** Report draft (`EditorContent`). When supplied, `result.content` returns `applyCoverImage(content, coverImage, figurePalette)`. */
  content?: EditorContent;
  /** Report title override (defaults to `content?.title`). */
  title?: string;
  /** Optional subtitle / domain context (defaults to `content?.subtitle`). */
  subtitle?: string;
  /** Edition-specific competition name at cover top (defaults to `“益普索杯”第十七届全国大学生市场调查与分析大赛`). */
  competitionName?: string;
  /** Blind-review-compliant team name at cover bottom (defaults to topic-derived `XX调研队`, rendered as `参赛团队：{teamName}`). */
  teamName?: string;
  /** Non-rigid artistic calligraphy layout direction (`'horizontal' | 'vertical'`, defaults to `'horizontal'`). */
  titleLayout?: CoverTitleLayout;
  /** Domain accent (`'teal' | 'blue' | 'burgundy'`, defaults to `content?.accent ?? 'teal'`). */
  accent?: EditorContent['accent'];
  /** Editorial art direction style (auto-selected from topic semantics when omitted). */
  style?: EditorialArtStyleId;
  /** Preferred image model ID (defaults to `'gpt-image-1.5'`, with automatic fallback chain). */
  modelId?: string;
  /** Render quality on GPT-Image (`'high'` default for razor-sharp embedded Chinese title strokes). */
  quality?: 'high' | 'medium';
  /**
   * When `true` (default), fuses `content.title` and `content.subtitle` (with zero top eyebrow plaque) directly into the
   * GPT-Image A4 cover composition and marks `coverImage.note` with `题名字形在图中` so `coverHasEmbeddedTitle(cover)` is `true`.
   * Pass `false` for a zero-text negative-space cover background.
   */
  embeddedTitle?: boolean;
  /** Custom prompt override. */
  prompt?: string;
  /** Image gateway endpoint (defaults to `'/api/agent/image-gen'` in browser; pass an absolute URL in Node when targeting a server). */
  endpoint?: string;
  /** Optional personal API key for authorized local dev gateway requests (never logged or returned). */
  apiKey?: string;
  /** Optional custom `fetch` implementation for testing or server-to-server transport. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /**
   * When `true` (default), gracefully synthesizes a deterministic A4 PNG editorial cover + pixel-derived `FigurePalette`
   * if the live gateway is offline, unconfigured, or unreachable so pipeline/UI runs never fail.
   */
  allowDeterministicFallback?: boolean;
}

export interface GeneratedReportCoverArt {
  ok: true;
  mode: 'live_api' | 'deterministic_fallback';
  modelId: string;
  resolvedModel: string;
  style: EditorialArtStyleId;
  prompt: string;
  coverImage: CoverImage;
  figurePalette: FigurePalette;
  /** Version-3 `EditorContent` with `coverImage` and `figurePalette` applied when `options.content` was provided. */
  content?: EditorContent;
  fallbackReason?: string;
}

/** Keeps the supplied project subtitle, including study boundaries and technical terminology. */
export function sanitizeEmpiricalCoverSubtitle(rawSubtitle?: string, legacyTitle?: string): string;
export function sanitizeEmpiricalCoverSubtitle(rawSubtitle?: string): string {
  return (rawSubtitle ?? '').trim();
}

type CoverPromptInput = {
  title: string;
  subtitle?: string;
  competitionName?: string;
  teamName?: string;
  titleLayout?: CoverTitleLayout;
  accent?: EditorContent['accent'];
  style?: EditorialArtStyleId;
  dimensions?: readonly string[];
};

/** Shared by full covers and editable-backdrop briefs. These directions are never printable copy. */
function coverArtDirection(title: string, subtitle: string, dimensions: readonly string[] = [], backdrop = false): string {
  const topic = `${title} ${subtitle}`;
  const handover = topic.match(/取餐|送餐|交接|接驳|接送|递送|领取|归还/u)?.[0];
  const access = topic.match(/知情同意|授权|隐私|交互|可解释性|权限/u)?.[0];
  const craft = topic.match(/织造|编织|烧制|锻造|榫卯|刺绣|剪纸/u)?.[0];
  const distance = topic.match(/距离|等待|等候|排队|末班|步行/u)?.[0];
  const hinge = title.match(/[“「『]([^”」』]{1,8})[”」』]/u)?.[1];
  return [
    `图形创作简报（不排印）。以本题“${title}”${subtitle ? `及其研究范围“${subtitle}”` : ''}为依据。`,
    hinge ? `主标题中被引出的字词“${hinge}”是设计的切口，以主体局部呼应将与它相邻的笔画。` : '',
    handover ? `“${handover}”发生在两端之间。选取该动作将成未成的一刻，让物件经过的空隙接上题名的阅读方向。` :
      access ? `以“${access}”发生时的一个选择为焦点，利用可见与遮挡、选择前后两层表现其含义，保留题材本身所需的物件。` :
      craft ? `将“${craft}”的材料和操作留下的痕迹放大，让纹理的方向和字形的起收笔形成联系。` : '',
    distance ? `用画面两端的间距、重复形态的节奏或一处停顿表达“${distance}”；让读者的视线经历这段空间。` : '',
    dimensions.length ? `研究材料给出的维度：${dimensions.slice(0, 4).join('、')}。只取能说明对象的一项进入画面。` : '',
    '先从题名选择一个有辨识度的具体对象，抓住一个字或短语的动词、双关、冲突或空间关系。让主体的形态、人的动作或题材意象把这层含义画出来；抽象题材可选取真实使用界面、物件关系或空间结构。一处准确细节胜过堆放行业图标。',
    backdrop
      ? '为后续排字预留低对比字区。主体动作、器物轮廓或结构空隙应把视线引向预留区；本次只画底图，所有文字、字形和笔画由独立文字层组装。'
      : '用同一条视觉动线联结主标题与调查对象：让动作方向、器物轮廓或结构的空隙带出字形的一笔、字间的开合或阅读方向。把主体与标题作为一组来画，次要场景降对比。保留可读字心和副题留白，避免上下分割成标题栏与配图栏。',
    '从本题实物的质地、使用环境和光线提炼色彩与字形气质。只在有地域依据时使用当地细节。人物活动须为概念呈现；不要把构图写成已经实施的田野调查或已经证实的结论。',
    '完整保留顶部赛事安全区与页脚队名安全区，两处文字不贴裁边，主体和笔画不穿过眉题或署名。',
  ].filter(Boolean).join('\n');
}

function composedCoverPrompt(params: CoverPromptInput, medium: string, dark = false): string {
  const accent = params.accent ? ZHENGDA_ACCENT_PALETTES[params.accent]?.zhName : undefined;
  const spec = normalizeCoverTextSpec(params);
  return [
    '制作 A4 竖版市场调查报告封面，210:297 满版。',
    coverArtDirection(spec.mainTitle, spec.subtitle, params.dimensions),
    medium,
    accent ? `项目已有强调色为${accent}，让它与对象自身颜色和纸面形成层次。` : '',
    buildCoverTypographyPrompt({...params, accentHex: accent ?? '取自题材的强调色', inkMode: dark ? 'light_on_dark' : 'dark_on_light'}),
    '高精中文排版铁律：只排印文字清单中的字段；保持原来的字序、数字、限定语和标点，副题过长按语义分行。',
  ].filter(Boolean).join('\n');
}

export function buildEmbeddedCoverPrompt(params: CoverPromptInput): string {
  const style = EDITORIAL_ART_STYLES.find(s => s.id === params.style);
  return composedCoverPrompt(params, style ? `所选媒介：${style.zhLabel}。用该媒介处理本题的主体与字形。` : '从调查对象选取适合它的媒介与画幅重心。');
}

/** Alias for `buildEmbeddedCoverPrompt` used by Wave-7 pipeline callers. */
export const buildGptIntegratedCoverPrompt = buildEmbeddedCoverPrompt;

/** Builds a source-stage ultra-narrow 4%–6% perimeter A4 Frame Prompt (zero inner feather-blur bite). */
export function buildArtisticFramePrompt(params: {
  title?: string;
  ink?: FigureInk;
  accent?: EditorContent['accent'];
}): string {
  const accent = params.accent ?? 'teal';
  const palette = artPalette(accent, params.ink);
  const cleanTopic = qualitativeSubjectPhrase(params.title ?? '', '学术调查报告', 28);
  const isTech = accent === 'blue' || selectEditorialArtStyle(cleanTopic) === 'spatial_diorama';

  const ornamentStyle = isTech
    ? `四角与页边纹样采用精密几何折线美学（Geometric Architectural Ultra-Fine Perimeter）：严格紧贴距纸张四边最外缘 4%–6%（8.5mm–12.5mm）的极窄边带内，设计纤巧对角折线、极细双轨平行线与微型强调色菱形节点，角饰紧收在最外角绝不向内蔓延`
    : `四角与页边纹样采用东方极细双线与植物游丝美学（Ultra-Fine Perimeter Double-Rule & Corner Motif）：严格紧贴距纸张四边最外缘 4%–6%（8.5mm–12.5mm）的极窄边带内，绘制纤巧双细线外框与克制角花细节（主色${palette.zhName}搭配辅色细线），角饰紧收在最外角绝不向内蔓延`;

  return humanizePromptHexColors(
    [
      `为学术研究报告“${cleanTopic}”创作一张 A4 竖版（210:297）透明底/纯白底极细外缘装饰页框（Thematic Editorial Page Border Frame）。`,
      `${ornamentStyle}。${palette.promptClause}。`,
      buildFramePerimeterPromptClause({ accentHex: palette.zhName, secondary: describeHexColorForPrompt(palette.secondaryHex), topic: cleanTopic }),
      `零内嵌文字铁律：画面内严禁生成任何中英文文字、数字、页码字符、校徽或水印（zero embedded text, no fake axis ticks, no fake chart numbers, no fake fieldwork photos）。`,
    ].join('\n'),
  );
}

/**
 * 1-call helper for `@pipeline-v2` and UI studios: generates a Zhengda National First-Prize GPT-Image-1.5
 * All-in-One Illustrated Title Cover (`CoverImage/v1`, `<= 1 MB`, `题名字形在图中` when `embeddedTitle !== false`)
 * + auto-derived `FigurePalette/v1` and attaches both to `options.content`.
 */
export async function generateReportCoverArt(
  options: GenerateReportCoverArtOptions = {},
): Promise<GeneratedReportCoverArt> {
  const accent = options.accent ?? options.content?.accent ?? 'teal';
  const title = (options.title ?? options.content?.title ?? '').trim() || '调查研究报告';
  const subtitle = options.subtitle ?? options.content?.subtitle ?? '';
  const style = options.style ?? selectEditorialArtStyle(`${title} ${subtitle}`);
  const modelId = options.modelId ?? 'gpt-image-1.5';
  const embeddedTitle = options.embeddedTitle !== false;
  const quality = options.quality ?? (embeddedTitle ? 'high' : 'medium');
  const allowFallback = options.allowDeterministicFallback !== false;

  const stats = options.content ? extractDescriptivePanelsFromReport(options.content) : null;
  const cleanDims = stats?.dimensionMeans.map(d => qualitativeSubjectPhrase(d.label, '', 14)).filter(Boolean).slice(0, 4) ?? [];

  const prompt = options.prompt
    ? embeddedTitle
      ? options.prompt.trim().slice(0, 3800)
      : enforceTrack2VisualPrompt(options.prompt, 'cover', accent, style)
    : embeddedTitle
      ? buildEmbeddedCoverPrompt({
          title,
          subtitle,
          competitionName: options.competitionName,
          teamName: options.teamName,
          titleLayout: options.titleLayout,
          accent: options.accent ?? options.content?.accent,
          style: options.style,
          dimensions: cleanDims,
        })
      : options.content
        ? buildReportDrivenImagePrompt({ ...options.content, title, subtitle, accent }, 'report_cover', undefined, style)
        : buildTrack2AssetPrompt({ title, subtitle, kind: 'cover', accent, style });

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线生图，提供本地无字底图与同源图表色板。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'report_cover',
          aspect: '3:4',
          pageArtKind: 'cover',
          accent,
          style,
          quality,
          allowEmbeddedTypography: embeddedTitle,
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(95_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        mime?: string;
        imageDataUrl?: string;
        pageArt?: unknown;
        figurePalette?: unknown;
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api') {
        let coverImage: CoverImage | null = null;
        let figurePalette: FigurePalette | null = null;
        const embeddedNote = sanitizeArtNote(
          embeddedTitle
            ? '国奖出版级 A4 图文一体报告封面（题名字形在图中）'
            : '国奖出版级 A4 报告封面底图',
          embeddedTitle ? '报告封面（题名字形在图中）' : '报告封面底图',
        );

        if (payload.pageArt) {
          const parsed = parseCoverImage(payload.pageArt);
          coverImage = embeddedTitle && !parsed.note.includes('题名字形在图中')
            ? parseCoverImage({ ...parsed, note: embeddedNote })
            : parsed;
        } else if (typeof payload.imageDataUrl === 'string') {
          const match = payload.imageDataUrl.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/u);
          if (match) {
            const mime = match[1] as 'image/png' | 'image/jpeg';
            const data = match[2];
            const dims = imageSize(base64ToBytes(data), mime);
            if (dims) {
              coverImage = parseCoverImage({
                schema: 'CoverImage/v1',
                mime,
                data,
                widthPx: dims.width,
                heightPx: dims.height,
                note: embeddedNote,
              });
            }
          }
        }

        if (payload.figurePalette) {
          figurePalette = parseFigurePalette(payload.figurePalette);
        } else if (coverImage) {
          figurePalette = defaultPaletteForAccent(accent);
        }

        if (coverImage && figurePalette) {
          const nextContent = options.content ? applyCoverImage(options.content, coverImage, figurePalette) : undefined;
          return {
            ok: true,
            mode: 'live_api',
            modelId,
            resolvedModel: payload.resolvedModel || modelId,
            style,
            prompt,
            coverImage,
            figurePalette,
            ...(nextContent ? { content: nextContent } : {}),
          };
        }
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线封面生图未完成，可使用本地无字底图继续排版。';
    }
  }

  if (!allowFallback) {
    throw new Error(fallbackReason);
  }

  const { coverImage, figurePalette } = await synthesizeDeterministicCoverArt({
    title,
    accent,
    style,
  });
  const nextContent = options.content ? applyCoverImage(options.content, coverImage, figurePalette) : undefined;
  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId,
    resolvedModel: 'deterministic-a4-editorial-v1',
    style,
    prompt,
    coverImage,
    figurePalette,
    ...(nextContent ? { content: nextContent } : {}),
    fallbackReason,
  };
}

/* ───────── 2. GPT-Image Thematic Flowing A4 Page Frame (`generateReportFrameArt`) ───────── */

export interface GenerateReportFrameArtOptions {
  /** Target report draft (`EditorContent`). When supplied, `result.content` returns `applyFrameImage(content, frameImage)`. */
  content?: EditorContent;
  /** Topic / report title for motif alignment. */
  title?: string;
  /** Domain accent (`'teal' | 'blue' | 'burgundy'`). */
  accent?: EditorContent['accent'];
  /** Preferred image model ID (defaults to `'gpt-image-1.5'`). */
  modelId?: string;
  /** Render quality (defaults to `'medium'`). */
  quality?: 'high' | 'medium';
  /** Custom prompt override. */
  prompt?: string;
  /** Image gateway endpoint. */
  endpoint?: string;
  /** Optional API key override. */
  apiKey?: string;
  /** Optional custom `fetch` implementation. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /** When `true` (default), falls back to deterministic transparent A4 PNG frame when offline. */
  allowDeterministicFallback?: boolean;
}

export interface GeneratedReportFrameArt {
  ok: true;
  mode: 'live_api' | 'deterministic_fallback';
  modelId: string;
  resolvedModel: string;
  prompt: string;
  frameImage: FrameImage;
  content?: EditorContent;
  fallbackReason?: string;
}

/**
 * Generates a flowing thematic A4 page border/frame (`FrameImage/v1`, `<= 600 KB`, `FRAME_CLEAR_ZONES_MM` hard-wiped
 * to `alpha = 0`) modeled on `green-contour-v1.png` & `blue-geometric-v1.png` and applies it to `options.content`.
 */
export async function generateReportFrameArt(
  options: GenerateReportFrameArtOptions = {},
): Promise<GeneratedReportFrameArt> {
  const accent = options.accent ?? options.content?.accent ?? 'teal';
  const ink = options.content ? figureInk(options.content) : undefined;
  const title = (options.title ?? options.content?.title ?? '市场调查与统计分析报告').trim();
  const modelId = options.modelId ?? 'gpt-image-1.5';
  const quality = options.quality ?? 'medium';
  const allowFallback = options.allowDeterministicFallback !== false;

  const prompt = options.prompt
    ? enforceTrack2VisualPrompt(options.prompt, 'frame', accent, undefined, ink)
    : buildArtisticFramePrompt({ title, accent, ink });

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线精绘通道，已生成透明 A4 装饰页框。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'report_frame',
          aspect: '3:4',
          pageArtKind: 'frame',
          accent,
          quality,
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(95_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        pageArt?: unknown;
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api' && payload.pageArt) {
        const frameImage = parseFrameImage(payload.pageArt);
        const nextContent = options.content ? applyFrameImage(options.content, frameImage) : undefined;
        return {
          ok: true,
          mode: 'live_api',
          modelId,
          resolvedModel: payload.resolvedModel || modelId,
          prompt,
          frameImage,
          ...(nextContent ? { content: nextContent } : {}),
        };
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线页框精绘未完成，已自动切换为透明 A4 装饰页框。';
    }
  }

  if (!allowFallback) {
    throw new Error(fallbackReason);
  }

  const frameImage = await synthesizeDeterministicFrameArt({ accent, ink });
  const nextContent = options.content ? applyFrameImage(options.content, frameImage) : undefined;
  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId,
    resolvedModel: 'deterministic-a4-frame-v1',
    prompt,
    frameImage,
    ...(nextContent ? { content: nextContent } : {}),
    fallbackReason,
  };
}

/* ───────── 3. GPT-Image Respondent Persona + 10-Icon Silhouette Array + Progress-Bar Infographic (`generateDemographicInfographicArt`) ───────── */

export type DemographicInfographicVariant = 'profile' | 'behavior';

export interface DemographicInfographicBand {
  dimension: string;
  items: Array<{ label: string; pct: string }>;
}

function cleanInfographicCardLabel(raw: string): string {
  let s = (raw || '')
    .replace(/[（(][^）)]*[）)]/gu, '')
    .replace(/^过去\s*30\s*天内/u, '')
    .replace(/^近\s*30\s*天内?/u, '')
    .replace(/^目前正在/u, '正在')
    .replace(/^当前正在/u, '正在')
    .replace(/^曾经使用过?但近期/u, '曾用')
    .replace(/^曾使用但目前已?/u, '曾用')
    .replace(/^听说或?了解但尚未/u, '尚未')
    .replace(/^了解但尚未实际/u, '尚未')
    .replace(/^了解但尚未/u, '尚未')
    .trim();

  // Keep age ranges super clean & compact (e.g. "60–64 岁低龄长者" -> "60-64岁", "71 岁及以上老年人" -> "71岁及以上")
  const ageRangeMatch = /^(\d+)\s*[-~–—]\s*(\d+)\s*岁/u.exec(s);
  if (ageRangeMatch) {
    return `${ageRangeMatch[1]}-${ageRangeMatch[2]}岁`;
  }
  const agePlusMatch = /^(\d+)\s*岁(?:及以上|以上)/u.exec(s);
  if (agePlusMatch) {
    return `${agePlusMatch[1]}岁及以上`;
  }
  const ageUnderMatch = /^(\d+)\s*岁(?:及以下|以下)/u.exec(s);
  if (ageUnderMatch) {
    return `${ageUnderMatch[1]}岁及以下`;
  }

  // Price / budget tiers (e.g. "每月 50–100 元区间" -> "50-100元", "200 元以上档" -> "200元以上")
  const yuanRangeMatch = /(\d+)\s*[-~–—]\s*(\d+)\s*元/u.exec(s);
  if (yuanRangeMatch) {
    return `${yuanRangeMatch[1]}-${yuanRangeMatch[2]}元`;
  }
  const yuanBoundMatch = /(\d+)\s*元(?:及以上|以上|及以下|以下)/u.exec(s);
  if (yuanBoundMatch) {
    return yuanBoundMatch[0].replace(/\s+/gu, '');
  }
  if (/暂不愿付费|0\s*元|免费/u.test(s) && s.length > 6) {
    return '免费/零预算';
  }

  // Frequency phrases (e.g. "每周2–4次" -> "每周2-4次", "累计1–3次" -> "月1-3次", "0次" -> "近期0次")
  s = s.replace(/(\d+)\s*[-~–—]\s*(\d+)/gu, '$1-$2');
  if (/^0\s*次$/u.test(s)) return '近期0次';

  // Split slash / enumeration phrases cleanly rather than chopping mid-token
  if (s.length > 7 && /[\/、｜|]/u.test(s)) {
    const firstPart = s.split(/[\/、｜|]/u)[0]?.trim() ?? '';
    if (firstPart.length >= 3) s = firstPart;
  }

  s = s
    .replace(/^社区健康服务站/u, '社区站')
    .replace(/^街道网格员入户或/u, '网格员')
    .replace(/^设备端语音播报与/u, '设备语音')
    .replace(/^家庭微信群与子女/u, '家庭微信')
    .replace(/^每月稳定复购/u, '稳定复购')
    .replace(/^曾经购买现已趋于/u, '曾购趋于')
    .replace(/^仅围观关注尚未/u, '关注尚未')
    .replace(/^仅因喜爱\s*IP\s*/iu, '喜爱IP')
    .replace(/(?:受访群体|消费者群体|消费群体|用户群体|老年群体|长者群体|服务对象)$/u, '')
    .replace(/[-~–—/·、，,：:\s]+$/gu, '')
    .trim();

  if (Array.from(s).length > 10) {
    s = Array.from(s).slice(0, 10).join('').replace(/[-~–—/·、，,：:\s]+$/gu, '');
  }
  return s || (raw || '').trim().slice(0, 6);
}

function cleanInfographicDimLabel(raw: string): string {
  let s = (raw || '')
    .replace(/^受访者的?|^实际体验群体的?|^全体样本的?/u, '')
    .replace(/(?:构成|分布|情况|区间|承受档位|档位)$/u, '')
    .trim();
  if (Array.from(s).length > 6 && s.includes('与')) {
    const parts = s.split('与').map(p => p.trim()).filter(Boolean);
    s = parts.find(p => /状态|渠道|频次|年龄/u.test(p)) ?? parts[0] ?? s;
  }
  return Array.from(s).slice(0, 7).join('').replace(/[与和及·\s]+$/gu, '') || '特征维度';
}

export function extractDemographicBandsForInfographic(
  content: EditorContent,
  variant: DemographicInfographicVariant = 'profile',
  targetSnap?: ResultSnapshot | null,
): DemographicInfographicBand[] {
  const results = content.quality?.results ?? [];
  const resolvedTarget =
    targetSnap
    ?? results.find(r =>
      r.id.startsWith(variant === 'profile' ? 'rich-profile-infographic-' : 'rich-behavior-infographic-'),
    )
    ?? null;

  // 1. Prefer exact pre-reconciled rows inside `rich-profile-infographic-*` (Q1+Q2+Q3) or `rich-behavior-infographic-*` (Q4+Q27+Q28)
  if (resolvedTarget && resolvedTarget.rows.length >= 4) {
    const byGroup = new Map<string, Array<{ label: string; pct: string }>>();
    for (const row of resolvedTarget.rows) {
      const grp = String(row[0] ?? '').trim();
      const lbl = String(row[1] ?? '').trim();
      const val = row[2];
      const unit = String(row[3] ?? '').trim();
      if (!grp || !lbl || /KPI|核心发现|结论|来源快照/u.test(grp) || typeof val !== 'number' || !Number.isFinite(val)) {
        continue;
      }
      const rawKey = lbl.includes('·') ? lbl.split('·')[0].trim() : grp;
      const rawItem = lbl.includes('·') ? lbl.split('·').slice(1).join('·').trim() : lbl;
      const key = cleanInfographicDimLabel(rawKey);
      const itemLbl = cleanInfographicCardLabel(rawItem);
      const list = byGroup.get(key) ?? [];
      if (list.length < 4 && itemLbl) {
        list.push({ label: itemLbl, pct: unit.includes('%') ? `${Number(val.toFixed(1))}%` : `${val}` });
      }
      byGroup.set(key, list);
    }
    const snapBands: DemographicInfographicBand[] = [];
    for (const [dimension, items] of byGroup.entries()) {
      if (items.length >= 2 && snapBands.length < 3) {
        snapBands.push({ dimension, items });
      }
    }
    if (snapBands.length >= 2) {
      return snapBands;
    }
  }

  // 2. Fallback to `frequency` snapshots
  const freqSnaps = results.filter(r => r.method === 'frequency' && r.rows.length >= 2);
  const profilePattern = /群体|身份|性别|年龄|代际|年级|状态|经历|接触/u;
  const behaviorPattern = /频次|频率|天数|次数|渠道|途径|方式|通知|预算|价格|费用|档位|接受|月均/u;

  const matchedFreq = freqSnaps.filter(r => {
    const labelText = `${r.title} ${(r.variables ?? []).join(' ')}`;
    return variant === 'profile'
      ? profilePattern.test(labelText) && !behaviorPattern.test(labelText)
      : behaviorPattern.test(labelText);
  });
  const selectedFreq = (matchedFreq.length ? matchedFreq : variant === 'profile' ? freqSnaps.slice(0, 3) : freqSnaps.slice(3, 6)).slice(0, 3);

  const bands: DemographicInfographicBand[] = [];
  for (const fr of selectedFreq) {
    const pctCol = fr.headers.findIndex(h => /%|％|占比/u.test(h));
    const countCol = fr.headers.findIndex(h => /频数|人数/u.test(h));
    const rawDim = cleanInfographicDimLabel(fr.variables?.[0] || fr.title);
    const items: Array<{ label: string; pct: string }> = [];
    for (const row of fr.rows) {
      const cat = String(row[0] ?? '').trim();
      if (!cat || /合计|总计|valid|total/iu.test(cat)) continue;
      let pctNum = NaN;
      if (pctCol >= 0 && row[pctCol] !== null && row[pctCol] !== undefined) {
        pctNum = typeof row[pctCol] === 'number' ? row[pctCol] : Number(String(row[pctCol]).replace(/[%％]/gu, '').trim());
      } else if (countCol >= 0 && fr.n > 0 && row[countCol] !== null) {
        pctNum = (Number(row[countCol]) / fr.n) * 100;
      }
      if (Number.isFinite(pctNum) && pctNum >= 0 && pctNum <= 100 && items.length < 4) {
        items.push({ label: cleanInfographicCardLabel(cat), pct: `${Number(pctNum.toFixed(1))}%` });
      }
    }
    if (items.length >= 2) {
      bands.push({ dimension: rawDim, items });
    }
  }

  return bands;
}

export function buildDemographicInfographicPrompt(params: {
  content: EditorContent;
  variant?: DemographicInfographicVariant;
  targetSnap?: ResultSnapshot | null;
}): string {
  const variant = params.variant ?? 'profile';
  const accent = params.content.accent ?? 'teal';
  const palette = artPalette(accent, figureInk(params.content));
  const cleanTopic = qualitativeSubjectPhrase(params.content.title || '市场调查研究', '受访者特征研究', 26);
  const bands = extractDemographicBandsForInfographic(params.content, variant, params.targetSnap);
  const headerTitle = variant === 'profile' ? '受访者基本构成画像图' : '受访者使用行为与渠道预算特征图';

  const bandLines = bands.length
    ? bands.map(
        (b, idx) =>
          `- 第 ${idx + 1} 横栏左侧深色圆角标签卡大字写 "${b.dimension}"，右侧严格并列 ${b.items.length} 张浅色圆角信息卡（严禁多余空卡）：${b.items
            .map(it => {
              const pctVal = Number.parseFloat(String(it.pct).replace(/[%％]/gu, ''));
              const litCount = Number.isFinite(pctVal) ? Math.max(0, Math.min(10, Math.round(pctVal / 10))) : 5;
              const dimCount = 10 - litCount;
              const barPct = Number.isFinite(pctVal) ? Math.round(pctVal) : 50;
              return `[角色/物件插画 + 10人剪影条（一共必须画满恰好10个并排小人图标：左起 ${litCount} 个主色点亮小人 + 右侧紧接 ${dimCount} 个浅灰未点亮小人，${litCount}+${dimCount}=10个，严禁只画6个或8个！） + 填充约 ${barPct}% 长度的圆角进度条 + 大号印刷黑体标签 "${it.label}" + 大号数字 "${it.pct}"]`;
            })
            .join('；')}`,
      )
    : [
        `- 第 1 横栏左侧标签卡写 "群体构成"，右侧并列扁平人物角色插画、10格小人剪影占比条与圆角进度条卡片`,
        `- 第 2 横栏左侧标签卡写 "接触状态"，右侧并列场景插画图标与圆角进度条卡片`,
        `- 第 3 横栏左侧标签卡写 "年龄结构"，右侧并列青年/中年/银发扁平人物半身插画与占比进度条卡片`,
      ];

  return humanizePromptHexColors(
    [
      `参照出版级社科调查人物画像信息图范式，为“${cleanTopic}”创作一张横版高颜值受访者统计画像信息图（Editorial Respondent Persona & Silhouette Icon-Array Infographic）。`,
      `整体版式与留白：暖米白宣纸底色背景，四周预留至少 7% 干净温暖纸白安全边距（顶部标题绝不贴顶裁切！）；左上角大号端庄现代黑体标题正面水平书写："${headerTitle}"（下方配辅色细装饰线），右上角点缀与本题调查对象相关的无字主题实物剪影；${palette.promptClause}。`,
      `主体分栏结构（共 ${Math.max(bands.length, 3)} 行圆角横向卡片带，每张卡片含亲切温润的半身人物形象或主题器物插画 + 直观的 10格小人剪影占比阵列 + 圆角横向进度条，每行 10 个小人剪影的点亮个数必须严格等于对应百分比除以 10 四舍五入整数，例如 19.6% 必画 2 个彩色点亮小人 + 8 个浅灰未点亮小人！）：`,
      ...bandLines,
      `高精中文排版铁律：所有卡片标签与百分比必须采用正面水平大字号端庄印刷黑体，严格且仅精确渲染双引号内给出的简体中文词组与真实百分比；逐字核对 12 画以上复杂汉字偏旁部首（如“触”字左角右虫笔画分明零粘连、“庭”为广字头、“频”为步+页、“常”为尚字头+巾、“龄”为齿+令），严禁错别字或笔画糊成一团；严禁在背景小建筑屋顶、器物表面或徽章上印任何微小汉字或英文，严禁出现伪汉字乱码、水印或校徽。`,
    ].join('\n'),
  );
}

export interface GenerateDemographicInfographicArtOptions {
  content: EditorContent;
  /** `'profile'` (Q1/Q2/Q3 respondent persona & age/status) or `'behavior'` (Q4/Q27/Q28 frequency, channel & budget). Defaults to `'profile'`. */
  variant?: DemographicInfographicVariant;
  /** Explicit `ResultSnapshot.id` to bind (auto-detects `rich-profile-infographic-*` or `rich-behavior-infographic-*` when omitted). */
  resultId?: string;
  /** Optional target section ID override when creating a new exhibit block. */
  sectionId?: string;
  /** Preferred image model ID (defaults to `'gpt-image-1.5'`). */
  modelId?: string;
  /** Render quality (defaults to `'high'` for crisp Chinese labels & percentages). */
  quality?: 'high' | 'medium';
  /** Custom prompt override. */
  prompt?: string;
  /** Image gateway endpoint. */
  endpoint?: string;
  /** Optional API key override. */
  apiKey?: string;
  /** Optional custom `fetch` implementation. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /** When `false` (recommended for offline pipeline unit tests), returns `content` untouched without throwing if live gateway is offline. */
  allowDeterministicFallback?: boolean;
}

export interface GeneratedSectionIllustrationResult {
  ok: true;
  mode: 'live_api' | 'deterministic_fallback';
  modelId: string;
  resolvedModel: string;
  prompt: string;
  content: EditorContent;
  resultId: string | null;
  sectionId?: string;
  sectionIllustration: SectionIllustration | null;
  fallbackReason?: string;
}

function parseSectionArtFromGatewayPayload(
  payload: {
    resolvedModel?: string;
    imageDataUrl?: string;
    sectionArt?: { mime?: string; data?: string; widthPx?: number; heightPx?: number };
  },
  resultId: string,
  note: string,
): SectionIllustration | null {
  if (payload.sectionArt && typeof payload.sectionArt.data === 'string') {
    return parseSectionIllustration({
      schema: 'SectionIllustration/v1',
      id: `ill-${resultId}`.slice(0, 80),
      resultId,
      mime: payload.sectionArt.mime,
      data: payload.sectionArt.data,
      widthPx: payload.sectionArt.widthPx,
      heightPx: payload.sectionArt.heightPx,
      note,
    });
  }
  if (typeof payload.imageDataUrl === 'string') {
    const match = payload.imageDataUrl.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/u);
    if (match) {
      const mime = match[1] as 'image/png' | 'image/jpeg';
      const data = match[2];
      const dims = imageSize(base64ToBytes(data), mime);
      if (dims) {
        return parseSectionIllustration({
          schema: 'SectionIllustration/v1',
          id: `ill-${resultId}`.slice(0, 80),
          resultId,
          mime,
          data,
          widthPx: dims.width,
          heightPx: dims.height,
          note,
        });
      }
    }
  }
  return null;
}

/**
 * Generates a GPT-Image-1.5 Respondent Persona + 10-Unit Silhouette Array + Progress-Bar Infographic
 * grounded in `content.quality.results` and binds it via `applySectionIllustration` to `rich-profile-infographic-*`
 * / `rich-behavior-infographic-*` (or a newly registered `infographic` snapshot).
 */
export async function generateDemographicInfographicArt(
  options: GenerateDemographicInfographicArtOptions,
): Promise<GeneratedSectionIllustrationResult> {
  const baseContent = options.content;
  const variant = options.variant ?? 'profile';
  const accent = baseContent.accent ?? 'teal';
  const modelId = options.modelId ?? 'gpt-image-2';
  const quality = options.quality ?? 'high';
  const allowFallback = options.allowDeterministicFallback !== false;
  const defaultBlueprintNode = variant === 'profile' ? 'sample.profile' : 'sample.descriptive';
  const idPrefix = variant === 'profile' ? 'rich-profile-infographic-' : 'rich-behavior-infographic-';

  const existingSnap =
    (options.resultId
      ? baseContent.quality?.results.find(r => r.id === options.resultId)
      : baseContent.quality?.results.find(r => r.id.startsWith(idPrefix))) ?? null;

  const prompt = options.prompt?.trim()
    ? options.prompt.trim().slice(0, 3800)
    : buildDemographicInfographicPrompt({ content: baseContent, variant, targetSnap: existingSnap });

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线精绘通道，保留矢量小人进度条复合信息图。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'descriptive_infographic',
          aspect: '16:9',
          accent,
          quality,
          allowEmbeddedTypography: true,
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(95_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        imageDataUrl?: string;
        sectionArt?: { mime?: string; data?: string; widthPx?: number; heightPx?: number };
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api') {
        let workingContent = baseContent;
        let boundResultId = existingSnap?.id ?? '';
        let placedSectionId: string | undefined;

        if (existingSnap) {
          const alreadyPlacedSec = workingContent.report.find(s =>
            s.blocks?.some(b => b.kind === 'chart' && b.evidenceId === existingSnap.id),
          );
          if (alreadyPlacedSec) {
            placedSectionId = alreadyPlacedSec.id;
          } else {
            const explicitSec =
              options.sectionId && workingContent.report.some(s => s.id === options.sectionId)
                ? options.sectionId
                : undefined;
            const resolved = targetSection(workingContent, defaultBlueprintNode, explicitSec);
            const placed = placeResult(resolved.content, existingSnap.id, {
              sectionId: resolved.sectionId,
              exhibits: ['chart'],
            });
            workingContent = placed.content;
            placedSectionId = placed.sectionId;
          }
        } else {
          const snapTitle =
            variant === 'profile'
              ? '受访者群体构成、接触状态与年龄分布画像图'
              : '受访者使用频次、获知渠道与预算档位特征图';
          const newSnap = await buildInfographicResultSnapshot({
            content: workingContent,
            title: snapTitle,
            prompt,
          });
          const appended = appendRegisteredResult(workingContent, { result: newSnap });
          const explicitSec =
            options.sectionId && appended.report.some(s => s.id === options.sectionId)
              ? options.sectionId
              : undefined;
          const resolved = targetSection(appended, defaultBlueprintNode, explicitSec);
          const placed = placeResult(resolved.content, newSnap.id, {
            sectionId: resolved.sectionId,
            exhibits: ['chart'],
          });
          workingContent = placed.content;
          boundResultId = newSnap.id;
          placedSectionId = placed.sectionId;
        }

        const artNote = sanitizeArtNote(
          '出版级受访者人物画像与小人进度条统计图（绑定样本实证占比）',
          '受访者人物画像统计图',
        );
        const illustration = parseSectionArtFromGatewayPayload(payload, boundResultId, artNote);
        if (illustration) {
          const withArt = applySectionIllustration(workingContent, illustration);
          return {
            ok: true,
            mode: 'live_api',
            modelId,
            resolvedModel: payload.resolvedModel || modelId,
            prompt,
            content: withArt,
            resultId: boundResultId,
            sectionId: placedSectionId,
            sectionIllustration: illustration,
          };
        }
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线人物画像精绘未完成，保留矢量小人进度条图。';
    }
  }

  if (!allowFallback || existingSnap) {
    return {
      ok: true,
      mode: 'deterministic_fallback',
      modelId,
      resolvedModel: 'none',
      prompt,
      content: baseContent,
      resultId: existingSnap?.id ?? null,
      sectionIllustration: null,
      fallbackReason,
    };
  }

  const snapTitle =
    variant === 'profile'
      ? '受访者群体构成、接触状态与年龄分布画像图'
      : '受访者使用频次、获知渠道与预算档位特征图';
  const snap = await buildInfographicResultSnapshot({
    content: baseContent,
    title: snapTitle,
    prompt,
  });
  const appended = appendRegisteredResult(baseContent, { result: snap });
  const explicitSec =
    options.sectionId && appended.report.some(s => s.id === options.sectionId)
      ? options.sectionId
      : undefined;
  const resolved = targetSection(appended, defaultBlueprintNode, explicitSec);
  const placed = placeResult(resolved.content, snap.id, {
    sectionId: resolved.sectionId,
    exhibits: ['chart'],
  });
  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId,
    resolvedModel: 'deterministic-svg-fallback',
    prompt,
    content: placed.content,
    resultId: snap.id,
    sectionId: placed.sectionId,
    sectionIllustration: null,
    fallbackReason,
  };
}

/* ───────── 4. GPT-Image Chapter 9 Action Implementation Mechanism Roadmap (`generateActionRoadmapArt`) ───────── */

export function buildActionRoadmapPrompt(params: {
  content: EditorContent;
  targetSnap?: ResultSnapshot | null;
  policyHighlights?: readonly string[];
}): string {
  const source = params.targetSnap ?? findActionRoadmap(params.content);
  if (source && hasRamSemSpec(source)) throw Error('结构方程参数图请使用统计绘图工具。');
  if (source?.method === 'summary-card') {
    return buildStructuredSummaryCardPrompt({ content: params.content, targetSnap: source, slot: 'plan.measures' });
  }
  if (source && ['diagram', 'framework'].includes(source.method) && source.rows.length) {
    return frameworkArtPrompt(params.content, source.title, parseDiagramSpec(source));
  }
  return '请在对策章节登记行动路径的节点与关系，再生成本课题的实施路径图。';
}

function findActionRoadmap(content: EditorContent, id?: string) {
  const results = content.quality?.results ?? [];
  const measures = content.report.find(s => /对策|措施|方案|落地/u.test(s.title));
  const candidates = results.filter(r => ['summary-card', 'diagram', 'framework'].includes(r.method) && r.rows.length && !hasRamSemSpec(r));
  if (id) return candidates.find(r => r.id === id);
  return candidates.find(r => /^(?:rich|demo)-action-roadmap-/u.test(r.id))
    ?? candidates.find(r => measures?.blocks?.some(b => b.kind === 'chart' && b.evidenceId === r.id));
}

export interface GenerateActionRoadmapArtOptions {
  content: EditorContent;
  /** Explicit `ResultSnapshot.id` to bind (auto-detects `rich-action-roadmap-*`, `demo-action-roadmap-*`, or `plan.measures` diagram). */
  resultId?: string;
  /** Optional target section ID override if creating a fallback exhibit block. */
  sectionId?: string;
  /** Optional concrete local governance / policy tools to weave into visual scene icons. */
  policyHighlights?: readonly string[];
  /** Preferred image model ID (defaults to `'gpt-image-1.5'`). */
  modelId?: string;
  /** Render quality (defaults to `'high'`). */
  quality?: 'high' | 'medium';
  /** Custom prompt override. */
  prompt?: string;
  /** Image gateway endpoint. */
  endpoint?: string;
  /** Optional API key override. */
  apiKey?: string;
  /** Optional custom `fetch` implementation. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /** When `false` (recommended for offline unit tests), keeps the existing vector `diagram` untouched if offline. */
  allowDeterministicFallback?: boolean;
}

/**
 * Generates a GPT-Image-1.5 16:9 Multi-Actor Governance & 30-Day Implementation Mechanism Illustration
 * for Chapter 9 (`图 9-1` / `plan.measures`) and binds it via `applySectionIllustration` to `rich-action-roadmap-*`.
 */
export async function generateActionRoadmapArt(
  options: GenerateActionRoadmapArtOptions,
): Promise<GeneratedSectionIllustrationResult> {
  const baseContent = options.content;
  const accent = baseContent.accent ?? 'teal';
  const modelId = options.modelId ?? 'gpt-image-2';
  const quality = options.quality ?? 'high';
  const measuresSec = baseContent.report.find(s => /对策|措施|方案|落地/u.test(s.title));
  const existingSnap = findActionRoadmap(baseContent, options.resultId);
  if (!existingSnap) {
    return {
      ok: true, mode: 'deterministic_fallback', modelId, resolvedModel: 'none', prompt: '',
      content: baseContent, sectionIllustration: null, resultId: null,
      fallbackReason: '缺少已登记的行动路径节点与关系，未发起生图。',
    };
  }

  const prompt = options.prompt?.trim() || buildActionRoadmapPrompt({
        content: baseContent,
        targetSnap: existingSnap,
        policyHighlights: options.policyHighlights,
      });

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线精绘通道，保留矢量实施路径图。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'research_framework',
          disableFallback: true,
          allowDeterministicFallback: false,
          aspect: '16:9',
          accent,
          quality,
          allowEmbeddedTypography: true,
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(95_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        imageDataUrl?: string;
        sectionArt?: { mime?: string; data?: string; widthPx?: number; heightPx?: number };
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api') {
        const illustration = parseSectionArtFromGatewayPayload(payload, existingSnap.id, 'AI 生成的实施路径概念图');
        if (illustration) {
          const withArt = applySectionIllustration(baseContent, illustration);
          return {
            ok: true,
            mode: 'live_api',
            modelId,
            resolvedModel: payload.resolvedModel || modelId,
            prompt,
            content: withArt,
            resultId: existingSnap.id,
            sectionId: measuresSec?.id,
            sectionIllustration: illustration,
          };
        }
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线机制路径图精绘未完成，保留矢量实施流程图。';
    }
  }

  return {
    ok: true, mode: 'deterministic_fallback', modelId, resolvedModel: 'none', prompt,
    content: baseContent, resultId: existingSnap.id, sectionId: measuresSec?.id,
    sectionIllustration: null, fallbackReason,
  };
}

/* ───────── 1-Call AI Topic Overall-Feature Panorama (`总体特征图` / `SectionIllustration/v1`) Helper ───────── */

export interface GenerateTopicFeatureOverviewArtOptions {
  /** Target report draft (`EditorContent`). */
  content: EditorContent;
  /** Optional explicit section ID (defaults to the section matching blueprint `'sample.profile'`, creating Chapter 4.1 if missing). */
  sectionId?: string;
  /** Preferred image model ID (defaults to `'gpt-image-1'`). */
  modelId?: string;
  /** Optional custom prompt override (sanitized & enforced through Track 2 non-quantitative guardrails). */
  prompt?: string;
  /** Image gateway endpoint (defaults to `'/api/agent/image-gen'` in browser; pass an absolute URL in Node when targeting a live gateway). */
  endpoint?: string;
  /** Optional personal API key for authorized local dev gateway requests (never logged or echoed). */
  apiKey?: string;
  /** Optional custom `fetch` implementation for testing or server-to-server calls. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /**
   * When `false` (recommended for offline unit-test pipeline runs), returns `{ ok: true, mode: 'deterministic_fallback', content: options.content, ... }`
   * without injecting the legacy SVG Bento card or throwing. When `true` (default for interactive UI), places the deterministic snapshot if offline.
   */
  allowDeterministicFallback?: boolean;
}

export interface GeneratedTopicFeatureOverviewArt {
  ok: true;
  mode: 'live_api' | 'deterministic_fallback';
  modelId: string;
  resolvedModel: string;
  style: EditorialArtStyleId;
  prompt: string;
  content: EditorContent;
  sectionId?: string;
  snapshot: ResultSnapshot | null;
  sectionIllustration: SectionIllustration | null;
  fallbackReason?: string;
}

export function buildTopicOverviewAcademicTitle(reportTitle: string): string {
  const shortSubject = (reportTitle || '市场调查研究')
    .replace(/[（(].*?[）)]/gu, '')
    .replace(/[—–-].*$/u, '')
    .replace(/(?:市场调查与分析报告|调查研究报告|实证研究报告|研究报告|调查报告)$/u, '')
    .trim()
    .slice(0, 22) || '市场调查研究';
  return `${shortSubject}调查对象与核心研究场景总体特征全景示意图`;
}

/**
 * 1-call helper for `@pipeline-v2` and `ImageWorkshopStudio`: generates a live 16:9 AI Topic Overall-Feature
 * Panorama (`1280×720`), registers its `ResultSnapshot` (`method: 'infographic'`), places it in `sample.profile`
 * (or `options.sectionId`), and binds `SectionIllustration/v1` via `applySectionIllustration` so Web A4, Word `.docx`,
 * PPTX, and LaTeX `.tex` all render the real topic illustration.
 */
export async function generateTopicFeatureOverviewArt(
  options: GenerateTopicFeatureOverviewArtOptions,
): Promise<GeneratedTopicFeatureOverviewArt> {
  const baseContent = options.content;
  const accent = baseContent.accent ?? 'teal';
  const rawTitle = baseContent.title?.trim() || '市场调查与实证分析研究报告';
  const style = selectEditorialArtStyle(`${rawTitle} ${baseContent.subtitle ?? ''}`);
  const modelId = options.modelId ?? 'gpt-image-1';
  const allowFallback = options.allowDeterministicFallback !== false;

  const prompt = options.prompt
    ? enforceTrack2VisualPrompt(options.prompt, 'concept', accent, style)
    : buildReportDrivenImagePrompt(baseContent, 'descriptive_infographic', options.sectionId, style);

  const overviewTitle = buildTopicOverviewAcademicTitle(rawTitle);

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线精绘通道，暂未插入课题总体特征全景示意图。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'descriptive_infographic',
          aspect: '16:9',
          accent,
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(65_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        mime?: string;
        imageDataUrl?: string;
        sectionArt?: {
          mime?: string;
          data?: string;
          widthPx?: number;
          heightPx?: number;
        };
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api') {
        const snap = await buildInfographicResultSnapshot({
          content: baseContent,
          title: overviewTitle,
          prompt,
        });
        const appended = appendRegisteredResult(baseContent, { result: snap });
        const explicitSec =
          options.sectionId && appended.report.some(s => s.id === options.sectionId)
            ? options.sectionId
            : undefined;
        const resolvedTarget = targetSection(appended, 'sample.profile', explicitSec);
        const placed = placeResult(resolvedTarget.content, snap.id, {
          sectionId: resolvedTarget.sectionId,
          exhibits: ['chart'],
        });

        const artNote = sanitizeArtNote(
          '出版级课题总体特征全景示意图（16:9 主题场景示意，非定量测量图）',
          '课题总体特征全景示意图',
        );

        let illustration: SectionIllustration | null = null;
        if (payload.sectionArt && typeof payload.sectionArt.data === 'string') {
          illustration = parseSectionIllustration({
            schema: 'SectionIllustration/v1',
            id: `ill-${snap.id}`.slice(0, 80),
            resultId: snap.id,
            mime: payload.sectionArt.mime,
            data: payload.sectionArt.data,
            widthPx: payload.sectionArt.widthPx,
            heightPx: payload.sectionArt.heightPx,
            note: artNote,
          });
        } else if (typeof payload.imageDataUrl === 'string') {
          const match = payload.imageDataUrl.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/u);
          if (match) {
            const mime = match[1] as 'image/png' | 'image/jpeg';
            const data = match[2];
            const dims = imageSize(base64ToBytes(data), mime);
            if (dims) {
              illustration = parseSectionIllustration({
                schema: 'SectionIllustration/v1',
                id: `ill-${snap.id}`.slice(0, 80),
                resultId: snap.id,
                mime,
                data,
                widthPx: dims.width,
                heightPx: dims.height,
                note: artNote,
              });
            }
          }
        }

        if (illustration) {
          const withArt = applySectionIllustration(placed.content, illustration);
          return {
            ok: true,
            mode: 'live_api',
            modelId,
            resolvedModel: payload.resolvedModel || modelId,
            style,
            prompt,
            content: withArt,
            sectionId: placed.sectionId,
            snapshot: snap,
            sectionIllustration: illustration,
          };
        }
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线绘图连接未完成，已切换为本地矢量模式。';
    }
  }

  if (!allowFallback) {
    return {
      ok: true,
      mode: 'deterministic_fallback',
      modelId,
      resolvedModel: 'none',
      style,
      prompt,
      content: baseContent,
      snapshot: null,
      sectionIllustration: null,
      fallbackReason,
    };
  }

  const snap = await buildInfographicResultSnapshot({
    content: baseContent,
    title: overviewTitle,
    prompt,
  });
  const appended = appendRegisteredResult(baseContent, { result: snap });
  const explicitSec =
    options.sectionId && appended.report.some(s => s.id === options.sectionId)
      ? options.sectionId
      : undefined;
  const resolvedTarget = targetSection(appended, 'sample.profile', explicitSec);
  const placed = placeResult(resolvedTarget.content, snap.id, {
    sectionId: resolvedTarget.sectionId,
    exhibits: ['chart'],
  });
  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId,
    resolvedModel: 'deterministic-svg-fallback',
    style,
    prompt,
    content: placed.content,
    sectionId: placed.sectionId,
    snapshot: snap,
    sectionIllustration: null,
    fallbackReason,
  };
}

/* ───────── Wave 7A: GPT-Image Structured Summary Card (`generateStructuredSummaryCardArt` — Figure-29 Paradigm) ───────── */

export type SummaryCardSlot =
  | 'intro.significance'
  | 'intro.innovation'
  | 'plan.measures'
  | 'conclusion.findings';

export interface StructuredSummaryCardColumn {
  header: string;
  iconHint?: string;
  bullets: readonly string[];
}

export interface BuildStructuredSummaryCardPromptParams {
  content: EditorContent;
  slot: SummaryCardSlot;
  mainTitle?: string;
  subtitle?: string;
  frameworkBadge?: string;
  columns?: readonly StructuredSummaryCardColumn[];
  bottomGoal?: string;
  policyHighlights?: readonly string[];
  targetSnap?: ResultSnapshot | null;
}

function summaryDraft(content: EditorContent, slot: SummaryCardSlot, target?: ResultSnapshot | null) {
  const meta = SUMMARY_SLOT_META[slot];
  const source = target ?? content.quality?.results.find(r => meta.prefixes.some(prefix => r.id.startsWith(prefix)));
  const slotNames: Record<SummaryCardSlot, string> = {
    'intro.significance': '研究意义', 'intro.innovation': '研究设计', 'plan.measures': '行动建议', 'conclusion.findings': '核心发现',
  };
  const title = slotNames[slot];
  if (source?.method === 'summary-card' && source.rows.length) {
    const columns = source.rows.filter(row => row[0] && row[2]).map(row => ({
      header: String(row[0]), bullets: String(row[2]).split(/[；;\n]/u).map(t => t.trim()).filter(Boolean),
    }));
    let detail: { subtitle?: string; frameworkLabel?: string; goalText?: string } = {};
    try { const value = JSON.parse(String(source.rows[0][3])); if (value && typeof value === 'object') detail = value; } catch { /* Legacy rows have no layout metadata. */ }
    if (columns.length) return {
      mainTitle: source.title, subtitle: typeof detail.subtitle === 'string' ? detail.subtitle : title,
      frameworkBadge: typeof detail.frameworkLabel === 'string' ? detail.frameworkLabel : title,
      columns, bottomGoal: typeof detail.goalText === 'string' ? detail.goalText : '请结合来源与适用范围解读',
    };
  }
  return {
    mainTitle: title + '待核问题', subtitle: '研究设计草稿', frameworkBadge: '待项目材料确认',
    columns: [
      { header: '研究材料', bullets: ['覆盖哪些对象？', '有哪些可核对的依据？'] },
      { header: '决策用途', bullets: ['谁将作出选择？', '还需要核对哪些条件？'] },
    ],
    bottomGoal: '目标导向：依据已登记的项目材料完善本章',
  };
}

/**
 * Builds a Figure-29 style ("分类支持路径图 / 系统化支撑框架") GPT-Image-2 prompt on a pure `#FFFFFF` canvas:
 * Top title/subtitle -> centered deep-accent framework capsule -> tree connectors -> 3-4 equal-height cards
 * (accent header + minimalist icon + ①②③ concise bullets) -> bottom full-width goal banner.
 */
export function buildStructuredSummaryCardPrompt(params: BuildStructuredSummaryCardPromptParams): string {
  const source = params.targetSnap;
  if (source && hasRamSemSpec(source)) throw Error('结构方程参数图请使用统计绘图工具。');
  if (source?.rows.length && ['framework', 'diagram'].includes(source.method)) {
    return frameworkArtPrompt(params.content, source.title, parseDiagramSpec(source));
  }
  const accent = params.content.accent ?? 'teal';
  const palette = artPalette(accent, figureInk(params.content));
  const defaults = summaryDraft(params.content, params.slot, params.targetSnap);

  const mainTitle = params.mainTitle?.trim() || defaults.mainTitle;
  const subtitle = params.subtitle?.trim() || defaults.subtitle;
  const badge = params.frameworkBadge?.trim() || defaults.frameworkBadge;
  const cols: readonly StructuredSummaryCardColumn[] = (params.columns?.length ? params.columns : defaults.columns).slice(0, 4);
  const bottomGoal = params.bottomGoal?.trim() || defaults.bottomGoal;
  const circles = ['①', '②', '③', '④'];

  const colLines = cols.map((c, idx) => {
    const bulletStr = c.bullets
      .slice(0, 4)
      .map((b, bi) => `"${circles[bi] ?? '•'} ${b}"`)
      .join('、');
    return `- 第 ${idx + 1} 张等高圆角白卡：顶部深色标题栏白字写 "${c.header}"，标题栏下方居中绘一枚${c.iconHint || '极简双色线性主题图标'}，图标下方左对齐分行清晰书写 ${c.bullets.slice(0, 4).length} 条要点：${bulletStr}`;
  });

  return humanizePromptHexColors(
    [
      `参照出版级社科研究报告“分类支持路径与结构化总结卡”经典版式，创作一张 16:9 横版结构化图文总结图，插画与图标选自本课题“${params.content.title}”的物件和使用情境（Editorial Tree-Branching Structured Summary Card Diagram）。`,
      `画布与色彩规范：100% 纯净纯白背景（四周留出 7% 纯白安全边距，严禁灰黑外框或杂乱底纹！）；${palette.promptClause}。`,
      `自上而下四层严谨几何结构：`,
      `1. 顶部居中标题区：大号端庄现代黑体主标题精确书写："${mainTitle}"；正下方小号清雅灰字副标题书写："${subtitle}"；`,
      `2. 中上部核心枢纽胶囊：居中绘制一枚深${palette.zhName}圆角胶囊横条，白字精确书写："${badge}"，胶囊底部向下伸出工整直角树状分叉细线，精准连接下方并列的 ${cols.length} 张等宽等高圆角卡片；`,
      `3. 中部并列 ${cols.length} 张等高圆角信息卡（卡片白底配淡雅细边框，顶部为深主色圆角标题头）：`,
      ...colLines,
      `4. 底部通栏总结条：跨越全部卡片底部的浅主色/辅色细边圆角通栏横条，居中端庄黑体精确书写："${bottomGoal}"。`,
      `高精中文排版铁律：所有文字一律采用正面水平标准印刷黑体，字号充裕、笔画端庄锐利零粘连零错字；严格且仅渲染上述双引号内给出的简体中文词句与圆圈序号；严禁添加任何双引号之外的括号备注小字、伪汉字乱码、多余英文水印或机构校徽。`,
    ].join('\n'),
  );
}

export interface GenerateStructuredSummaryCardArtOptions {
  content: EditorContent;
  /** Target long-prose summary slot (`'intro.significance' | 'intro.innovation' | 'plan.measures' | 'conclusion.findings'`). */
  slot: SummaryCardSlot;
  /** Explicit `ResultSnapshot.id` to bind (auto-detects `rich-significance-summary-*`, `rich-innovation-summary-*`, `rich-action-roadmap-*`, `rich-conclusion-summary-*`). */
  resultId?: string;
  /** Optional explicit section ID override. */
  sectionId?: string;
  /** Optional custom card columns override. */
  columns?: readonly StructuredSummaryCardColumn[];
  /** Optional policy instruments or domain highlights for `plan.measures`. */
  policyHighlights?: readonly string[];
  /** Preferred image model ID (defaults to `'gpt-image-2'`). */
  modelId?: string;
  /** Render quality (defaults to `'high'`). */
  quality?: 'high' | 'medium';
  /** Custom prompt override. */
  prompt?: string;
  /** Image gateway endpoint. */
  endpoint?: string;
  /** Optional API key override. */
  apiKey?: string;
  /** Optional custom `fetch` implementation. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /** When `false` (recommended for offline unit tests), leaves `content` untouched without throwing if gateway is offline. */
  allowDeterministicFallback?: boolean;
}

const SUMMARY_SLOT_META: Record<SummaryCardSlot, { prefixes: readonly string[]; fallbackTitle: string }> = {
  'intro.significance': {
    prefixes: ['rich-significance-summary-'],
    fallbackTitle: '研究理论拓展与基层治理实践支撑总结图',
  },
  'intro.innovation': {
    prefixes: ['rich-innovation-summary-'],
    fallbackTitle: '研究体系三维创新架构总结图',
  },
  'plan.measures': {
    prefixes: ['rich-measures-summary-', 'rich-action-roadmap-', 'demo-action-roadmap-'],
    fallbackTitle: '受访群体分类支持与精准施策路径图',
  },
  'conclusion.findings': {
    prefixes: ['rich-conclusion-summary-'],
    fallbackTitle: '核心实证发现与治理启示全景总结图',
  },
};

/**
 * Generates a Figure-29 style GPT-Image-2 (`quality: 'high'`, pure `#FFFFFF` canvas) Structured Summary Card
 * for prose-heavy sections (`intro.significance`, `intro.innovation`, `plan.measures`, `conclusion.findings`)
 * and binds `SectionIllustration/v1` via `applySectionIllustration`.
 */
export async function generateStructuredSummaryCardArt(
  options: GenerateStructuredSummaryCardArtOptions,
): Promise<GeneratedSectionIllustrationResult> {
  const baseContent = options.content;
  const slot = options.slot;
  const accent = baseContent.accent ?? 'teal';
  const modelId = options.modelId ?? 'gpt-image-2';
  const quality = options.quality ?? 'high';
  const allowFallback = options.allowDeterministicFallback !== false;
  const slotMeta = SUMMARY_SLOT_META[slot] ?? SUMMARY_SLOT_META['plan.measures'];

  const results = baseContent.quality?.results ?? [];
  const existingSnap = options.resultId
    ? results.find(r => r.id === options.resultId)
    : results.find(r => slotMeta.prefixes.some(prefix => r.id.startsWith(prefix)));
  if (options.resultId && (!existingSnap || !['summary-card', 'framework', 'diagram'].includes(existingSnap.method) || hasRamSemSpec(existingSnap))) {
    return {
      ok: true, mode: 'deterministic_fallback', modelId, resolvedModel: 'none', prompt: '',
      content: baseContent, sectionIllustration: null, resultId: null,
      fallbackReason: '请登记有效的概念框架或总结卡，统计结果请使用统计绘图工具。',
    };
  }

  const prompt = options.prompt?.trim() || buildStructuredSummaryCardPrompt({
        content: baseContent,
        slot,
        columns: options.columns,
        policyHighlights: options.policyHighlights,
        targetSnap: existingSnap,
      });

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  let fallbackReason = '当前未启用在线精绘通道，保留矢量结构化总结卡片图。';

  if (transport && targetUrl) {
    try {
      const response = await transport(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId,
          prompt,
          task: 'research_framework',
          disableFallback: true,
          allowDeterministicFallback: false,
          aspect: '16:9',
          accent,
          quality,
          allowEmbeddedTypography: true,
          canvasBackground: 'white',
          ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
        }),
        signal: options.signal ?? AbortSignal.timeout(95_000),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mode?: 'live_api' | 'data_bound_composite';
        resolvedModel?: string;
        imageDataUrl?: string;
        sectionArt?: { mime?: string; data?: string; widthPx?: number; heightPx?: number };
        fallbackReason?: string;
        error?: string;
      } | null;

      if (payload?.ok && payload.mode === 'live_api') {
        let workingContent = baseContent;
        let boundResultId = existingSnap?.id ?? '';
        let placedSectionId: string | undefined;

        if (existingSnap) {
          const alreadySec = workingContent.report.find(s =>
            s.blocks?.some(b => b.kind === 'chart' && b.evidenceId === existingSnap.id),
          );
          if (alreadySec) {
            placedSectionId = alreadySec.id;
          } else {
            const explicitSec =
              options.sectionId && workingContent.report.some(s => s.id === options.sectionId)
                ? options.sectionId
                : undefined;
            const resolved = targetSection(workingContent, slot, explicitSec);
            const placed = placeResult(resolved.content, existingSnap.id, {
              sectionId: resolved.sectionId,
              exhibits: ['chart'],
            });
            workingContent = placed.content;
            placedSectionId = placed.sectionId;
          }
        } else {
          const newSnap = await buildInfographicResultSnapshot({
            content: workingContent,
            title: slotMeta.fallbackTitle,
            prompt,
          });
          const appended = appendRegisteredResult(workingContent, { result: newSnap });
          const explicitSec =
            options.sectionId && appended.report.some(s => s.id === options.sectionId)
              ? options.sectionId
              : undefined;
          const resolved = targetSection(appended, slot, explicitSec);
          const placed = placeResult(resolved.content, newSnap.id, {
            sectionId: resolved.sectionId,
            exhibits: ['chart'],
          });
          workingContent = placed.content;
          boundResultId = newSnap.id;
          placedSectionId = placed.sectionId;
        }

        const artNote = sanitizeArtNote(
          `出版级章节结构化框架总结图（${slotMeta.fallbackTitle}）`,
          '出版级结构化总结图',
        );
        const illustration = parseSectionArtFromGatewayPayload(payload, boundResultId, artNote);
        if (illustration) {
          const withArt = applySectionIllustration(workingContent, illustration);
          return {
            ok: true,
            mode: 'live_api',
            modelId,
            resolvedModel: payload.resolvedModel || modelId,
            prompt,
            content: withArt,
            resultId: boundResultId,
            sectionId: placedSectionId,
            sectionIllustration: illustration,
          };
        }
      }

      if (payload?.fallbackReason || payload?.error) {
        fallbackReason = payload.fallbackReason || payload.error || fallbackReason;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
        throw err;
      }
      fallbackReason = '在线结构化总结图精绘未完成，保留矢量结构总结图。';
    }
  }

  if (!allowFallback || existingSnap) {
    return {
      ok: true,
      mode: 'deterministic_fallback',
      modelId,
      resolvedModel: 'none',
      prompt,
      content: baseContent,
      resultId: existingSnap?.id ?? null,
      sectionIllustration: null,
      fallbackReason,
    };
  }

  const fallbackSnap = await buildInfographicResultSnapshot({
    content: baseContent,
    title: slotMeta.fallbackTitle,
    prompt,
  });
  const appended = appendRegisteredResult(baseContent, { result: fallbackSnap });
  const explicitSec =
    options.sectionId && appended.report.some(s => s.id === options.sectionId)
      ? options.sectionId
      : undefined;
  const resolved = targetSection(appended, slot, explicitSec);
  const placed = placeResult(resolved.content, fallbackSnap.id, {
    sectionId: resolved.sectionId,
    exhibits: ['chart'],
  });
  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId,
    resolvedModel: 'deterministic-svg-fallback',
    prompt,
    content: placed.content,
    resultId: fallbackSnap.id,
    sectionId: placed.sectionId,
    sectionIllustration: null,
    fallbackReason,
  };
}

/* ───────── Wave 7C: Backend Python `wordcloud` + `jieba` Shaped Word-Cloud Binder (`generateDenseWordCloudArt`) ───────── */

export interface DenseWordCloudEntry {
  word: string;
  weight: number;
}

export interface GenerateDenseWordCloudArtOptions {
  content: EditorContent;
  /** Legacy input. Registered figures always use the signed result rows. */
  words?: readonly DenseWordCloudEntry[];
  /** Legacy input. Raw text belongs in analysis before a report figure is registered. */
  text?: string;
  /** Mask silhouette shape (`'auto' | 'cloud' | 'heart' | 'shield' | 'leaf' | 'capsule' | 'circle'`). Defaults to `'auto'`. */
  shape?: 'auto' | 'cloud' | 'heart' | 'shield' | 'leaf' | 'capsule' | 'circle';
  /** Explicit `ResultSnapshot.id` to bind (auto-detects `rich-wordcloud-*` or `method === 'wordcloud'`). */
  resultId?: string;
  /** Optional section ID override if placing an unplaced word-cloud snapshot. */
  sectionId?: string;
  /** Backend word-cloud endpoint (defaults to `'/api/reports/wordcloud'` in browser, or `${EVIX_API_ORIGIN}/api/reports/wordcloud` when set in Node). */
  endpoint?: string;
  /** Optional custom `fetch` implementation. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal`. */
  signal?: AbortSignal;
  /** Maximum words to pack into the silhouette mask (defaults to `160`). */
  maxWords?: number;
  /** Deterministic random seed (defaults to `42`). */
  seed?: number;
}

function wordCloudFrequencies(result: ResultSnapshot): DenseWordCloudEntry[] {
  const entries: DenseWordCloudEntry[] = [];
  for (const row of result.rows) {
    const word = String(row[0] ?? '').trim();
    const rawWeight = typeof row[1] === 'number' ? row[1] : Number(String(row[1] ?? '').trim());
    if (!word) continue;
    if (Number.isFinite(rawWeight) && rawWeight > 0) {
      entries.push({ word, weight: rawWeight });
    }
  }
  return entries;
}

/**
 * Calls the FastAPI Python `wordcloud` + `jieba` shaped high-density renderer (`POST /api/reports/wordcloud`,
 * `fuqiuai/wordCloud` & `flingjie/words_image` aesthetic: pure `#FFFFFF`, 160 words, `1280×720` `<= 500 KB`)
 * and binds the resulting PNG as `SectionIllustration/v1` onto `rich-wordcloud-*` (or `method === 'wordcloud'`).
 */
export async function generateDenseWordCloudArt(
  options: GenerateDenseWordCloudArtOptions,
): Promise<GeneratedSectionIllustrationResult> {
  const baseContent = options.content;
  const accent = baseContent.accent ?? 'teal';
  const results = baseContent.quality?.results ?? [];
  const existingSnap = options.resultId
    ? results.find(r => r.id === options.resultId && r.method === 'wordcloud')
    : results.find(r => r.method === 'wordcloud' && !r.id.startsWith('rich-wordcloud-persona-'))
      ?? results.find(r => r.method === 'wordcloud');

  const words = existingSnap ? wordCloudFrequencies(existingSnap) : [];

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const nodeApiOrigin =
    !hasBrowserOrigin && typeof process !== 'undefined' && process?.env?.EVIX_API_ORIGIN
      ? process.env.EVIX_API_ORIGIN.trim().replace(/\/+$/u, '')
      : '';
  const endpoint =
    options.endpoint
    ?? (hasBrowserOrigin ? '/api/reports/wordcloud' : nodeApiOrigin ? `${nodeApiOrigin}/api/reports/wordcloud` : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:8180/api/reports/wordcloud' : '');

  if (!existingSnap || !words.length || !transport || !targetUrl) {
    return {
      ok: true,
      mode: 'deterministic_fallback',
      modelId: 'python-wordcloud',
      resolvedModel: 'none',
      prompt: options.content.title || '开放式反馈高频语义词云图',
      content: baseContent,
      resultId: existingSnap?.id ?? null,
      sectionIllustration: null,
      fallbackReason: '语义词云绘图服务未连接或缺少词频记录，保留高密度矢量词云图。',
    };
  }

  const boundResultId = existingSnap.id;
  const cleanNote = '开放式反馈高频语义词云图';

  try {
    const palette = await wordCloudInk(figureInk(baseContent));
    const savedShape = existingSnap.metrics.find(m => m.label === '词云轮廓编号')?.value ?? undefined;
    const object = !options.shape || options.shape === 'auto'
      ? reportCloudObject(baseContent.title, words.map(entry => entry.word), savedShape)
      : undefined;
    let maskBase64: string | undefined;
    if (object) {
      const mask = reportObjectMask(object, 960);
      const pixels = new Uint8Array(mask.width * mask.height * 4).fill(255);
      for (let i = 0; i < mask.bits.length; i++) {
        if (mask.bits[i] === '1') pixels.fill(0, 4 * i, 4 * i + 3);
      }
      maskBase64 = bytesToBase64(await encodePngFromRgba(mask.width, mask.height, pixels, false));
    }
    const response = await transport(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        words,
        topic: baseContent.title || '市场调查实证研究',
        shape: options.shape ?? 'auto',
        ...(maskBase64 ? { maskBase64 } : {}),
        accent,
        palette: typeof palette === 'string' ? { primary: palette } : { primary: palette.primary, secondary: palette.secondary },
        pairedBar: existingSnap.metrics.some(m => m.label === '并排词频条形联排' && m.value === 1),
        resultId: boundResultId,
        id: `wc-${boundResultId}`.slice(0, 80),
        note: cleanNote,
        maxWords: options.maxWords ?? 160,
        seed: options.seed ?? 42,
      }),
      signal: options.signal ?? AbortSignal.timeout(30_000),
    });

    if (response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        mime?: string;
        data?: string;
        widthPx?: number;
        heightPx?: number;
        illustration?: unknown;
        sectionArt?: { mime?: string; data?: string; widthPx?: number; heightPx?: number };
        imageDataUrl?: string;
      } | null;

      let illustration: SectionIllustration | null = null;
      if (payload?.illustration && typeof payload.illustration === 'object') {
        const rawIll = payload.illustration as Record<string, unknown>;
        illustration = parseSectionIllustration({
          ...rawIll,
          id: `wc-${boundResultId}`.slice(0, 80),
          resultId: boundResultId,
          note: cleanNote,
        });
      } else if (payload?.sectionArt || (payload?.data && payload?.mime)) {
        illustration = parseSectionArtFromGatewayPayload(
          {
            sectionArt: payload.sectionArt ?? {
              mime: payload.mime,
              data: payload.data,
              widthPx: payload.widthPx,
              heightPx: payload.heightPx,
            },
            imageDataUrl: payload.imageDataUrl,
          },
          boundResultId,
          cleanNote,
        );
      }

      if (illustration) {
        let workingContent = baseContent;
        const alreadyPlaced = workingContent.report.find(s =>
          s.blocks?.some(b => b.kind === 'chart' && b.evidenceId === boundResultId),
        );
        let placedSectionId = alreadyPlaced?.id;
        if (!alreadyPlaced) {
          const explicitSec =
            options.sectionId && workingContent.report.some(s => s.id === options.sectionId)
              ? options.sectionId
              : undefined;
          const resolved = targetSection(workingContent, 'sample.descriptive', explicitSec);
          const placed = placeResult(resolved.content, boundResultId, {
            sectionId: resolved.sectionId,
            exhibits: ['chart'],
          });
          workingContent = placed.content;
          placedSectionId = placed.sectionId;
        }
        const withArt = applySectionIllustration(workingContent, illustration);
        return {
          ok: true,
          mode: 'live_api',
          modelId: 'python-wordcloud',
          resolvedModel: 'wordcloud-jieba-pil',
          prompt: cleanNote,
          content: withArt,
          resultId: boundResultId,
          sectionId: placedSectionId,
          sectionIllustration: illustration,
        };
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
      throw err;
    }
  }

  return {
    ok: true,
    mode: 'deterministic_fallback',
    modelId: 'python-wordcloud',
    resolvedModel: 'none',
    prompt: cleanNote,
    content: baseContent,
    resultId: boundResultId,
    sectionIllustration: null,
    fallbackReason: '语义词云绘图服务暂未就绪，保留高密度矢量词云图。',
  };
}

/* ───────── Wave 7.5: Parallel 6-Candidate Cross-Medium Cover (`cover-cand-f` Default Preferred) & 3-Candidate Frame Generators ───────── */

export type CoverCandidateId =
  | 'cover-cand-f'
  | 'cover-cand-a'
  | 'cover-cand-b'
  | 'cover-cand-c'
  | 'cover-cand-d'
  | 'cover-cand-e';
export type FrameCandidateMotifId = 'botanical_watercolor' | 'geometric_architectural' | 'oriental_double_rule';
export type FrameCandidateId = 'frame-cand-a' | 'frame-cand-b' | 'frame-cand-c';

export interface CoverCandidatePresetSpec {
  id: CoverCandidateId;
  label: string;
  badge: string;
  styleId: EditorialArtStyleId;
  defaultTitleLayout: CoverTitleLayout;
  defaultAccent: NonNullable<EditorContent['accent']>;
  isDefaultPreferred?: boolean;
  staticAssetUrl: string;
}

export const COVER_CANDIDATE_PRESETS: readonly CoverCandidatePresetSpec[] = [
  {
    id: 'cover-cand-f',
    label: '★ 首选 · 晶透光学玻璃静物微距风',
    badge: '光学玻璃主题器物微距 + 赛事全称',
    styleId: 'spatial_diorama',
    defaultTitleLayout: 'horizontal',
    defaultAccent: 'teal',
    isDefaultPreferred: true,
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.f,
  },
  {
    id: 'cover-cand-a',
    label: 'A · 宋韵宣纸青金工笔风',
    badge: '宣纸青金丝带 + 非板正横排大字 + 赛事全称',
    styleId: 'risograph_printmaking',
    defaultTitleLayout: 'horizontal',
    defaultAccent: 'teal',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.a,
  },
  {
    id: 'cover-cand-b',
    label: 'B · 钴蓝银灰瑞士数据蓝图现代风',
    badge: '钴蓝银灰网格 + 雕塑构成艺术字 + 赛事全称',
    styleId: 'spatial_diorama',
    defaultTitleLayout: 'horizontal',
    defaultAccent: 'blue',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.b,
  },
  {
    id: 'cover-cand-c',
    label: 'C · 丹青朱砂新中式竖排风',
    badge: '丹青朱砂水墨 + 竖排非板正大字 + 赛事全称',
    styleId: 'risograph_printmaking',
    defaultTitleLayout: 'vertical',
    defaultAccent: 'burgundy',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.c,
  },
  {
    id: 'cover-cand-d',
    label: 'D · 深海靛蓝×琥珀暖光 3D 剪纸灯箱风',
    badge: '靛蓝琥珀多层剪纸灯箱 + 立体艺术字 + 赛事全称',
    styleId: 'architectural_papercut',
    defaultTitleLayout: 'horizontal',
    defaultAccent: 'blue',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.d,
  },
  {
    id: 'cover-cand-e',
    label: 'E · 暖阳 35mm 胶片纪实人文大刊风',
    badge: '暖阳 35mm 胶片纪实人文插画 + 手写艺术字 + 赛事全称',
    styleId: 'architectural_papercut',
    defaultTitleLayout: 'horizontal',
    defaultAccent: 'burgundy',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.covers.e,
  },
];

export type V3CoverVariantId = 'v3-woodblock' | 'v3-risograph' | 'v3-nocturne' | 'v3-collage';

export interface V3OpenCoverShowcaseItem {
  id: V3CoverVariantId;
  label: string;
  badge: string;
  directionName: string;
  pocketDescription: string;
  inkMode: 'dark_on_light' | 'light_on_dark';
  recommendedTypography: 'editorial_serif' | 'modern_geometric' | 'xuan_calligraphy' | 'cinnabar_vertical';
  defaultAccent: NonNullable<EditorContent['accent']>;
  staticAssetUrl: string;
}

export const V3_OPEN_COVER_SHOWCASE: readonly V3OpenCoverShowcaseItem[] = [
  {
    id: 'v3-woodblock',
    label: '方向一 · 版画叠印三层时空',
    badge: '木刻版画×柔印渐变 + 顶部松烟阅读口袋 + 高密度纹理',
    directionName: '木刻版画叠印与手工棉纸',
    pocketDescription: '顶部天穹留白阅读口袋，中景错落屋檐与植物剪影，前景质感纸纹与精细雕版线条',
    inkMode: 'dark_on_light',
    recommendedTypography: 'editorial_serif',
    defaultAccent: 'teal',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.v3Covers.woodblock,
  },
  {
    id: 'v3-risograph',
    label: '方向二 · 孔版几何城市剖面',
    badge: '双色孔版网点 + 建筑结构层叠 + 现代无衬线口袋',
    directionName: '双色孔版几何建筑叙事',
    pocketDescription: '左下/左上低噪点几何构图区，中景建筑剖面与微粒网点，前景锐利矢量节奏块面',
    inkMode: 'dark_on_light',
    recommendedTypography: 'modern_geometric',
    defaultAccent: 'blue',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.v3Covers.risograph,
  },
  {
    id: 'v3-nocturne',
    label: '方向三 · 夜航胶片电影感',
    badge: '深青夜幕微光城市 + 暗底暖金阅读区 + 电影景深',
    directionName: '35mm 夜航胶片纪实光影',
    pocketDescription: '深海暮色暗部阅读口袋（适配浅金/象牙白字体），中景温暖窗光与城市地平线',
    inkMode: 'light_on_dark',
    recommendedTypography: 'editorial_serif',
    defaultAccent: 'blue',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.v3Covers.nocturne,
  },
  {
    id: 'v3-collage',
    label: '方向四 · 博物志拼贴手账',
    badge: '铜版线稿×水彩切片×档案材质拼贴 + 杂志刊头节奏',
    directionName: '博物志多媒介纸本拼贴',
    pocketDescription: '米白档案纸偏心阅读框，中景手绘铜版器物线稿、半透明水彩切片与细密邮票网格',
    inkMode: 'dark_on_light',
    recommendedTypography: 'editorial_serif',
    defaultAccent: 'burgundy',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.v3Covers.collage,
  },
] as const;

export interface OpenArtDirectionBrief {
  id: V3CoverVariantId;
  label: string;
  directionName: string;
  inkMode: 'dark_on_light' | 'light_on_dark';
  pocketDescription: string;
  recommendedTypography: V3OpenCoverShowcaseItem['recommendedTypography'];
  prompt: string;
}

/**
 * Build 4 topic-agnostic, rich three-plane Open Art-Direction Briefs for any research domain
 * without locking layouts to rigid templates or hardcoded sample topics.
 */
export function buildOpenArtDirectionBriefs(params: {
  topic: string;
  subtitle?: string;
  accent?: NonNullable<EditorContent['accent']>;
  competitionName?: string;
}): OpenArtDirectionBrief[] {
  const cleanTopic = params.topic.trim() || '调查研究报告';
  const cleanSubtitle = (params.subtitle ?? '').trim();
  const competition = params.competitionName?.trim() || DEFAULT_COVER_COMPETITION_NAME;
  return V3_OPEN_COVER_SHOWCASE.map(item => ({
    id: item.id,
    label: item.label,
    directionName: item.directionName,
    inkMode: item.inkMode,
    pocketDescription: item.pocketDescription,
    recommendedTypography: item.recommendedTypography,
    prompt: [
      coverArtDirection(cleanTopic, cleanSubtitle, [], true),
      `A4 竖版。选择的美术方向为${item.directionName}；以本课题的具体对象建立近景与远景的尺度关系。`,
      `为后续叠字保留赛事“${competition}”、题名和队名的安全区。无字底图本身不排字。`,
    ].join('\n'),
  }));
}

export interface FrameCandidatePresetSpec {
  id: FrameCandidateId;
  label: string;
  badge: string;
  motifId: FrameCandidateMotifId;
  staticAssetUrl: string;
}

export const FRAME_CANDIDATE_PRESETS: readonly FrameCandidatePresetSpec[] = [
  {
    id: 'frame-cand-a',
    label: 'A · 流动植物水彩金线',
    badge: '水彩植物丝带 + 暖金游丝',
    motifId: 'botanical_watercolor',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.frames.a,
  },
  {
    id: 'frame-cand-b',
    label: 'B · 精密学院几何折线',
    badge: '对角建筑折线 + 暖金微菱锚点',
    motifId: 'geometric_architectural',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.frames.b,
  },
  {
    id: 'frame-cand-c',
    label: 'C · 极简东方双线角花',
    badge: '克制双细线框 + 淡墨回纹折角',
    motifId: 'oriental_double_rule',
    staticAssetUrl: SHOWCASE_PAGE_ART_ASSETS.candidates.frames.c,
  },
];

export function buildCoverCandidatePrompt(params: {
  candidateId: CoverCandidateId;
  title: string;
  subtitle?: string;
  competitionName?: string;
  teamName?: string;
  titleLayout?: CoverTitleLayout;
  accent?: EditorContent['accent'];
  dimensions?: readonly string[];
}): string {
  const preset = COVER_CANDIDATE_PRESETS.find(p => p.id === params.candidateId) ?? COVER_CANDIDATE_PRESETS[0];
  const media: Record<CoverCandidateId,string> = {
    'cover-cand-f': '光学玻璃静物微距风：取本题实物的表面和轮廓作微距构图，优先保留实物本来的材质，由侧光刻出明暗。',
    'cover-cand-a': '宣纸套色与铜版细线。在纸纹上用轮廓的轻重和局部叠印呼应主标题。',
    'cover-cand-b': '瑞士编辑设计与空间构成。把对象的形状、比例和节奏转为干净利落的图形与字面。',
    'cover-cand-c': '丹青与手绘线条。由本题对象的动作选笔势；主体的轮廓与竖向阅读路径呼应。',
    'cover-cand-d': '深色底纸雕灯箱：把本题主体拆为有前后关系的剪影，用透光的负形联系字与物。',
    'cover-cand-e': '35mm 胶片编辑摄影：为本题选择一个具有识别力的瞬间或静物，以光线、距离和字距组织画面。',
  };
  return composedCoverPrompt({...params, titleLayout: params.titleLayout ?? preset.defaultTitleLayout}, media[preset.id], preset.id === 'cover-cand-d');
}

export function buildFrameCandidatePrompt(params: {
  motifId: FrameCandidateMotifId;
  title?: string;
  ink?: FigureInk;
  accent?: EditorContent['accent'];
}): string {
  const accent = params.accent ?? 'teal';
  const palette = artPalette(accent, params.ink);
  const cleanTopic = qualitativeSubjectPhrase(params.title ?? '', '学术调查报告', 26);

  const motifClause =
    params.motifId === 'botanical_watercolor'
      ? `方案 A（极细外缘植物细线）：严格紧贴距纸张四边最外缘 4%–6%（8.5mm–12.5mm）的极窄页边带内，在四角最外缘点缀纤巧清雅的植物叶片细线与辅色游丝双线（主色${palette.zhName}），角饰紧收在最外角绝不向内侵入，笔触 100% 锐利清晰无白雾虚化`
      : params.motifId === 'geometric_architectural'
        ? `方案 B（极细学院几何折线）：严格紧贴距纸张四边最外缘 4%–6%（8.5mm–12.5mm）的极窄外框带内，设计现代学院风精密双轨平行细线与四角微型几何折角节点（主色${palette.zhName}搭配辅色细线），线条 100% 锐利闭合无任何边缘羽化虚化`
        : `方案 C（极细东方双线回纹角花）：严格紧贴距纸张四边最外缘 4%–5.5%（8.5mm–11.5mm）的极窄边带内，布置克制古典双细线外框与四角小巧精致的传统回纹对称折角（主色${palette.zhName}搭配辅色极细内线），回字纹笔触 100% 完整锐利无遮罩擦除虚化`;

  return humanizePromptHexColors(
    [
      `为学术研究报告“${cleanTopic}”创作一张 A4 竖版（210:297）透明底/纯白底极细外缘装饰页框（Thematic Editorial Page Border Frame）。`,
      `${motifClause}。${palette.promptClause}。`,
      buildFramePerimeterPromptClause({ accentHex: palette.zhName, secondary: describeHexColorForPrompt(palette.secondaryHex), topic: cleanTopic }),
      `零内嵌文字铁律：画面内严禁生成任何中英文文字、数字、页码字符、校徽或水印（zero embedded text, no fake axis ticks, no fake chart numbers, no fake fieldwork photos）。`,
    ].join('\n'),
  );
}

export interface CoverArtCandidateItem {
  id: CoverCandidateId;
  label: string;
  badge: string;
  styleId: EditorialArtStyleId;
  prompt: string;
  coverImage: CoverImage;
  figurePalette: FigurePalette;
  resolvedModel: string;
  mode: 'live_api' | 'deterministic_fallback';
}

export interface GenerateCoverCandidatesOptions {
  content?: EditorContent;
  title?: string;
  subtitle?: string;
  competitionName?: string;
  teamName?: string;
  titleLayout?: CoverTitleLayout;
  accent?: EditorContent['accent'];
  modelId?: string;
  quality?: 'high' | 'medium';
  endpoint?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  allowDeterministicFallback?: boolean;
}

export interface GeneratedCoverCandidatesResult {
  ok: true;
  candidates: CoverArtCandidateItem[];
}

/**
 * Generates 5 high-contrast diversified editorial A4 cover candidates in parallel (`A`–`E`)
 * WITHOUT mutating `options.content`, so the user can compare all 5 side-by-side and click to adopt.
 */
export async function generateCoverCandidates(
  options: GenerateCoverCandidatesOptions = {},
): Promise<GeneratedCoverCandidatesResult> {
  const rawTitle = (options.title ?? options.content?.title ?? '').trim() || '调查研究报告';
  const subtitle = sanitizeEmpiricalCoverSubtitle(options.subtitle ?? options.content?.subtitle ?? '', rawTitle);
  const modelId = options.modelId ?? 'gpt-image-2';
  const quality = options.quality ?? 'high';
  const stats = options.content ? extractDescriptivePanelsFromReport(options.content) : null;
  const cleanDims = stats?.dimensionMeans.map(d => qualitativeSubjectPhrase(d.label, '', 14)).filter(Boolean).slice(0, 4) ?? [];

  const candidates = await Promise.all(
    COVER_CANDIDATE_PRESETS.map(async (preset, index): Promise<CoverArtCandidateItem> => {
      const candidateLayout = options.titleLayout ?? preset.defaultTitleLayout;
      const candidateAccent = options.accent ?? options.content?.accent ?? preset.defaultAccent;
      const prompt = buildCoverCandidatePrompt({
        candidateId: preset.id,
        title: rawTitle,
        subtitle,
        competitionName: options.competitionName,
        teamName: options.teamName,
        titleLayout: candidateLayout,
        accent: candidateAccent,
        dimensions: cleanDims,
      });
      const res = await generateReportCoverArt({
        title: `${rawTitle}`,
        subtitle,
        competitionName: options.competitionName,
        teamName: options.teamName,
        titleLayout: candidateLayout,
        accent: candidateAccent,
        style: preset.styleId,
        modelId,
        quality,
        embeddedTitle: true,
        prompt,
        endpoint: options.endpoint,
        apiKey: options.apiKey,
        fetchImpl: options.fetchImpl,
        signal: options.signal,
        allowDeterministicFallback: options.allowDeterministicFallback ?? true,
      });
      // Ensure offline deterministic fallback yields 5 distinct visuals across presets a..e
      const finalCoverRes =
        res.mode === 'deterministic_fallback'
          ? await synthesizeDeterministicCoverArt({
              title: rawTitle,
              variantIndex: index,
              accent: candidateAccent,
              style: preset.styleId,
              note: `国奖出版级 A4 封面候选（${preset.label}）`,
            })
          : { coverImage: res.coverImage, figurePalette: res.figurePalette };
      const taggedCover = parseCoverImage({
        ...finalCoverRes.coverImage,
        note: `国奖出版级 A4 封面候选（${preset.label}${res.mode === 'live_api' ? '，题名字形在图中' : ''}）`,
      });
      return {
        id: preset.id,
        label: preset.label,
        badge: preset.badge,
        styleId: preset.styleId,
        prompt,
        coverImage: taggedCover,
        figurePalette: finalCoverRes.figurePalette,
        resolvedModel: res.resolvedModel,
        mode: res.mode,
      };
    }),
  );

  return { ok: true, candidates };
}

export interface FrameArtCandidateItem {
  id: FrameCandidateId;
  label: string;
  badge: string;
  motifId: FrameCandidateMotifId;
  prompt: string;
  frameImage: FrameImage;
  resolvedModel: string;
  mode: 'live_api' | 'deterministic_fallback';
}

export interface GenerateFrameCandidatesOptions {
  content?: EditorContent;
  title?: string;
  accent?: EditorContent['accent'];
  modelId?: string;
  quality?: 'high' | 'medium';
  endpoint?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  allowDeterministicFallback?: boolean;
}

export interface GeneratedFrameCandidatesResult {
  ok: true;
  candidates: FrameArtCandidateItem[];
}

async function synthesizeDeterministicMotifFrameArt(params: {
  accent: EditorContent['accent'];
  motifId: FrameCandidateMotifId;
  label: string;
  ink?: FigureInk;
}): Promise<FrameImage> {
  const width = 1240;
  const height = 1754;
  const paletteSpec = artPalette(params.accent, params.ink);
  const primaryRgb = hexToRgb(paletteSpec.hex);
  const secondaryRgb = hexToRgb(paletteSpec.secondaryHex);
  const mutedRgb = hexToRgb(paletteSpec.mutedHex);
  const rgba = new Uint8Array(width * height * 4);
  const pxPerMm = width / 210; // ~5.905 px/mm (150 DPI A4)
  const pageNumLeft = Math.floor(76 * pxPerMm);
  const pageNumRight = Math.ceil(134 * pxPerMm);

  if (params.motifId === 'botanical_watercolor') {
    // Flowing botanical watercolor wash arcs + delicate curved leaf sprays in top-right & bottom-left outer strips
    const xOuter = Math.round(10.5 * pxPerMm);
    const yTop = Math.round(10.5 * pxPerMm);
    const yBottom = height - Math.round(10.5 * pxPerMm);

    // Subtle sinusoidal gold-and-accent ribbon along top margin (strictly inside y <= 19mm)
    for (let x = xOuter; x <= width - xOuter; x++) {
      const u = (x - xOuter) / (width - 2 * xOuter);
      const yWave = yTop + 6 + Math.sin(u * Math.PI * 3.5) * 4.5;
      stampPureAlphaPixel(rgba, width, height, x, Math.round(yWave), primaryRgb, 195);
      stampPureAlphaPixel(rgba, width, height, x, Math.round(yWave) + 1, primaryRgb, 130);
      const yGold = yTop + 12 + Math.cos(u * Math.PI * 2.5) * 3.5;
      stampPureAlphaPixel(rgba, width, height, x, Math.round(yGold), secondaryRgb, 185);
    }

    // Soft translucent botanical leaf petals clustered in top-right & bottom-left outer corner margins
    const trOriginX = width - Math.round(12 * pxPerMm);
    const trOriginY = Math.round(12 * pxPerMm);
    drawPureAlphaSegment(rgba, width, height, trOriginX - 88, trOriginY - 6, trOriginX - 4, trOriginY + 26, 2.2, primaryRgb, 190);
    drawPureAlphaSegment(rgba, width, height, trOriginX - 6, trOriginY + 4, trOriginX + 4, trOriginY + 94, 2.2, primaryRgb, 190);
    for (let k = 0; k < 5; k++) {
      const lx = trOriginX - 72 + k * 17;
      const ly = trOriginY - 2 + k * 6;
      drawPureAlphaEllipseBlob(rgba, width, height, lx, ly + (k % 2 === 0 ? 10 : -8), 11, 4.8, (k % 2 === 0 ? 0.6 : -0.5), primaryRgb, 115);
      drawPureAlphaEllipseBlob(rgba, width, height, trOriginX + (k % 2 === 0 ? -9 : 8), trOriginY + 22 + k * 15, 11, 4.8, (k % 2 === 0 ? 0.9 : -0.8), secondaryRgb, 125);
    }

    const blOriginX = Math.round(12 * pxPerMm);
    const blOriginY = height - Math.round(12 * pxPerMm);
    drawPureAlphaSegment(rgba, width, height, blOriginX + 4, blOriginY - 26, blOriginX + 88, blOriginY + 6, 2.2, primaryRgb, 190);
    drawPureAlphaSegment(rgba, width, height, blOriginX + 6, blOriginY - 4, blOriginX - 4, blOriginY - 94, 2.2, primaryRgb, 190);
    for (let k = 0; k < 5; k++) {
      const lx = blOriginX + 18 + k * 17;
      const ly = blOriginY + 2 - k * 6;
      drawPureAlphaEllipseBlob(rgba, width, height, lx, ly + (k % 2 === 0 ? -10 : 8), 11, 4.8, (k % 2 === 0 ? -0.55 : 0.55), primaryRgb, 115);
      drawPureAlphaEllipseBlob(rgba, width, height, blOriginX + (k % 2 === 0 ? 9 : -8), blOriginY - 22 - k * 15, 11, 4.8, (k % 2 === 0 ? -0.85 : 0.85), secondaryRgb, 125);
    }

    // Bottom delicate flanking rules
    drawPureAlphaRect(rgba, width, height, xOuter, yBottom - 3, pageNumLeft, yBottom, secondaryRgb, 180);
    drawPureAlphaRect(rgba, width, height, pageNumRight, yBottom - 3, width - xOuter, yBottom, secondaryRgb, 180);
  } else if (params.motifId === 'geometric_architectural') {
    // Precision Swiss architectural double-rail frame with 45-degree chamfer bevels & ruler graduation ticks
    const xOuter = Math.round(12.5 * pxPerMm);
    const yTop = Math.round(11.5 * pxPerMm);
    const yBottom = height - Math.round(11.5 * pxPerMm);
    const bevel = 28;

    drawPureAlphaRect(rgba, width, height, xOuter + bevel, yTop, width - xOuter - bevel, yTop + 4, primaryRgb, 235);
    drawPureAlphaRect(rgba, width, height, xOuter, yTop + bevel, xOuter + 3, yBottom - bevel, primaryRgb, 155);
    drawPureAlphaRect(rgba, width, height, width - xOuter - 3, yTop + bevel, width - xOuter, yBottom - bevel, primaryRgb, 155);
    // 45-degree architectural corner chamfers
    drawPureAlphaSegment(rgba, width, height, xOuter, yTop + bevel, xOuter + bevel, yTop, 3.2, primaryRgb, 235);
    drawPureAlphaSegment(rgba, width, height, width - xOuter - bevel, yTop, width - xOuter, yTop + bevel, 3.2, primaryRgb, 235);
    drawPureAlphaSegment(rgba, width, height, xOuter, yBottom - bevel, xOuter + bevel, yBottom, 3.2, primaryRgb, 220);
    drawPureAlphaSegment(rgba, width, height, width - xOuter - bevel, yBottom, width - xOuter, yBottom - bevel, 3.2, primaryRgb, 220);

    // Secondary accent datum bars & fine architectural graduation ticks along top rail
    drawPureAlphaRect(rgba, width, height, width - Math.round(32 * pxPerMm), yTop + 9, width - xOuter - bevel, yTop + 15, secondaryRgb, 225);
    drawPureAlphaRect(rgba, width, height, xOuter + bevel, yBottom - 15, Math.round(32 * pxPerMm), yBottom - 9, secondaryRgb, 225);
    for (let x = xOuter + bevel + 36; x < width - xOuter - bevel - 36; x += 28) {
      const tickH = x % 112 === 0 ? 9 : 5;
      drawPureAlphaRect(rgba, width, height, x, yTop + 4, x + 1, yTop + 4 + tickH, primaryRgb, 120);
    }
    drawPureAlphaRect(rgba, width, height, xOuter + bevel, yBottom - 3, pageNumLeft, yBottom, primaryRgb, 185);
    drawPureAlphaRect(rgba, width, height, pageNumRight, yBottom - 3, width - xOuter - bevel, yBottom, primaryRgb, 185);
  } else {
    // 'oriental_double_rule': Song-dynasty refined double-rule frame with stepped key-fret corner filigree & diamond finials
    const xOuter = Math.round(10.5 * pxPerMm);
    const yTop = Math.round(10.5 * pxPerMm);
    const yBottom = height - Math.round(10.5 * pxPerMm);

    drawPureAlphaRect(rgba, width, height, xOuter, yTop, width - xOuter, yTop + 3, primaryRgb, 220);
    drawPureAlphaRect(rgba, width, height, xOuter + 12, yTop + 9, width - xOuter - 12, yTop + 11, secondaryRgb, 195);
    drawPureAlphaRect(rgba, width, height, xOuter, yTop, xOuter + 2, yBottom, mutedRgb, 145);
    drawPureAlphaRect(rgba, width, height, width - xOuter - 2, yTop, width - xOuter, yBottom, mutedRgb, 145);
    drawPureAlphaRect(rgba, width, height, xOuter + 9, yTop + 34, xOuter + 10, yBottom - 34, secondaryRgb, 110);
    drawPureAlphaRect(rgba, width, height, width - xOuter - 10, yTop + 34, width - xOuter - 9, yBottom - 34, secondaryRgb, 110);
    drawPureAlphaRect(rgba, width, height, xOuter, yBottom - 3, pageNumLeft, yBottom, primaryRgb, 195);
    drawPureAlphaRect(rgba, width, height, pageNumRight, yBottom - 3, width - xOuter, yBottom, primaryRgb, 195);
    drawPureAlphaDiamond(rgba, width, height, pageNumLeft + 4, yBottom - 1.5, 4, secondaryRgb, 215);
    drawPureAlphaDiamond(rgba, width, height, pageNumRight - 4, yBottom - 1.5, 4, secondaryRgb, 215);
    drawSongCornerFiligree(rgba, width, height, xOuter, yTop, width - xOuter, yBottom, Math.round(10.5 * pxPerMm), 14, primaryRgb, secondaryRgb, false);
  }

  clearFrameProtectedZones(rgba, width, height);

  const pngBytes = await encodePngFromRgba(width, height, rgba, true);
  const palette = frameDecorationColors(rgba);
  return parseFrameImage({
    ...(palette ? { palette } : {}),
    schema: 'FrameImage/v1',
    mime: 'image/png',
    data: bytesToBase64(pngBytes),
    widthPx: width,
    heightPx: height,
    note: `国奖出版级 A4 透明页框候选（${params.label}）`,
  });
}

/**
 * Generates 3 distinct transparent A4 page-frame candidates in parallel (`A · 流动植物水彩金线`, `B · 精密学院几何折线`,
 * `C · 极简东方双线角花`), all strictly preserving `FRAME_CLEAR_ZONES_MM` `alpha === 0` without mutating `options.content`.
 */
export async function generateFrameCandidates(
  options: GenerateFrameCandidatesOptions = {},
): Promise<GeneratedFrameCandidatesResult> {
  const accent = options.accent ?? options.content?.accent ?? 'teal';
  const ink = options.content ? figureInk(options.content) : undefined;
  const rawTitle = (options.title ?? options.content?.title ?? '市场调查与统计分析报告').trim();
  const modelId = options.modelId ?? 'gpt-image-2';
  const quality = options.quality ?? 'medium';
  const allowFallback = options.allowDeterministicFallback !== false;

  const hasBrowserOrigin = typeof window !== 'undefined' && typeof window.location?.origin === 'string';
  const endpoint = options.endpoint ?? (hasBrowserOrigin ? '/api/agent/image-gen' : '');
  const transport = options.fetchImpl ?? (endpoint ? globalThis.fetch : undefined);
  const targetUrl = endpoint || (options.fetchImpl ? 'http://127.0.0.1:3180/api/agent/image-gen' : '');

  const candidates = await Promise.all(
    FRAME_CANDIDATE_PRESETS.map(async (preset): Promise<FrameArtCandidateItem> => {
      const prompt = buildFrameCandidatePrompt({
        motifId: preset.motifId,
        ink,
        title: rawTitle,
        accent,
      });

      if (transport && targetUrl) {
        try {
          const response = await transport(targetUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              modelId,
              prompt,
              task: 'report_frame',
              aspect: '3:4',
              pageArtKind: 'frame',
              accent,
              quality,
              ...(options.apiKey?.trim() ? { apiKey: options.apiKey.trim() } : {}),
            }),
            signal: options.signal ?? AbortSignal.timeout(95_000),
          });
          const payload = (await response.json().catch(() => null)) as {
            ok?: boolean;
            mode?: 'live_api' | 'data_bound_composite';
            resolvedModel?: string;
            pageArt?: unknown;
          } | null;

          if (payload?.ok && payload.mode === 'live_api' && payload.pageArt) {
            const parsed = parseFrameImage(payload.pageArt);
            const tagged = parseFrameImage({
              ...parsed,
              note: `国奖出版级 A4 透明页框候选（${preset.label}）`,
            });
            return {
              id: preset.id,
              label: preset.label,
              badge: preset.badge,
              motifId: preset.motifId,
              prompt,
              frameImage: tagged,
              resolvedModel: payload.resolvedModel || modelId,
              mode: 'live_api',
            };
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError' && options.signal?.aborted) {
            throw err;
          }
        }
      }

      if (!allowFallback) {
        throw new Error(`页框候选方案（${preset.label}）生成失败。`);
      }

      const detFrame = await synthesizeDeterministicMotifFrameArt({
        accent, ink,
        motifId: preset.motifId,
        label: preset.label,
      });
      return {
        id: preset.id,
        label: preset.label,
        badge: preset.badge,
        motifId: preset.motifId,
        prompt,
        frameImage: detFrame,
        resolvedModel: 'deterministic-a4-frame-v1',
        mode: 'deterministic_fallback',
      };
    }),
  );

  return { ok: true, candidates };
}
