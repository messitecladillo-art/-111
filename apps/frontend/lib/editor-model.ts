import { parseReportSlideLink, type ReportSlideLink } from './report-storyboard-schema.ts';
import { parseReportFormatSettings, type ReportFormatSettings } from './report-format.ts';
import { parseReferences, type ReferenceEntry } from './references.ts';
import { qualityText, QUALITY_LAYOUTS, parseResearchQuality, parseReportBlock, parseSlideObject, type ResearchQuality, type ReportBlock, type SlideObject, type QualityLayout } from './research-quality.ts';
import { parseProjectVisualStyle, parseReportFigure, projectPalette, type ProjectVisualStyle, type ReportFigure } from './report-figure-schema.ts';
import { artworkFramePaletteId, parseReportFrame, buildFramePrimitives, type ReportFrameStyle } from './report-frame.ts';
import { SECTION_ILLUSTRATION_LIMITS, parseCoverImage, parseFrameImage, parseSectionIllustration, type CoverImage, type FrameImage, type SectionIllustration } from './page-art-schema.ts';
export type { SectionIllustration };
import { parseFigurePalette, type FigurePalette } from './figure-palette.ts';

export type ReportSection = { id: string; title: string; body: string; source: string; blocks?: ReportBlock[]; findingIds?: string[]; findingSnapshots?: Record<string, string> };
export type SlideLayout = "cover" | "content" | "two-column" | QualityLayout;
export type Slide = { id: string; title: string; body: string; aside: string; notes: string; layout: SlideLayout; reportLink?: ReportSlideLink; objects?: SlideObject[] };
export type LatexReport = { version: 1; body: string; reportHash: string };
export type EditorContent = {
  version: 1 | 2 | 3;
  title: string;
  subtitle: string;
  report: ReportSection[];
  slides: Slide[];
  accent: "teal" | "blue" | "burgundy";
  reportFormat?: ReportFormatSettings;
  latex?: LatexReport;
  quality?: ResearchQuality;
  references?: ReferenceEntry[];
  visualStyle?: ProjectVisualStyle;
  figures?: ReportFigure[];
  reportFrame?: ReportFrameStyle;
  coverImage?: CoverImage;
  frameImage?: FrameImage;
  figurePalette?: FigurePalette;
  illustrations?: SectionIllustration[];
};
export type DraftSummary = { id: string; title: string; revision: number; updatedAt: string };
export type Draft = DraftSummary & { content: EditorContent };
export type DraftVersionSummary = { id: string; draftId: string; label: string; sourceRevision: number; createdAt: string };
export type DraftVersion = DraftVersionSummary & { content: EditorContent };

export function applyReportFrame(content: EditorContent, frame: ReportFrameStyle | undefined): EditorContent {
  const next = { ...content, version: 3 as const };
  if (frame) {
    delete next.frameImage;
    next.reportFrame = frame;
    if (frame.palette.id !== artworkFramePaletteId(frame.palette)) next.visualStyle ??= { schema: 'ProjectVisualStyle/v1', paletteId: frame.palette.id as ProjectVisualStyle['paletteId'], version: frame.palette.version };
  } else delete next.reportFrame;
  return parseEditorContent(next);
}

export function applyCoverImage(content: EditorContent, cover: CoverImage | undefined, palette?: FigurePalette): EditorContent {
  const next = { ...content, version: 3 as const };
  if (cover) next.coverImage = cover; else delete next.coverImage;
  if (next.figurePalette?.source !== 'manual') {
    if (cover && palette) next.figurePalette = palette;
    else if (!cover) delete next.figurePalette;
  }
  return parseEditorContent(next);
}

export function applyFrameImage(content: EditorContent, frame: FrameImage | undefined): EditorContent {
  const next = { ...content, version: 3 as const };
  if (frame) { next.frameImage = frame; delete next.reportFrame; } else delete next.frameImage;
  return parseEditorContent(next);
}

export function applySectionIllustration(content: EditorContent, illustration: SectionIllustration): EditorContent {
  const parsed = parseSectionIllustration(illustration);
  const result = content.quality?.results.find(r => r.id === parsed.resultId);
  if ((parsed.resultHash && parsed.resultHash !== result?.resultHash) || (parsed.nativeSource && result?.method !== 'diagram')) {
    throw Error('统计结果已更改，请先核对图片与当前结果。');
  }
  const valid = result ? { ...parsed, resultHash: result.resultHash } : parsed;
  const kept = (content.illustrations ?? []).filter(item => item.resultId !== valid.resultId && item.id !== valid.id);
  if (kept.length >= SECTION_ILLUSTRATION_LIMITS.maxCount) throw Error(`每份报告最多保存 ${SECTION_ILLUSTRATION_LIMITS.maxCount} 幅章节配图。`);
  return parseEditorContent({ ...content, version: 3 as const, illustrations: [...kept, valid] });
}

export function removeSectionIllustration(content: EditorContent, resultOrIllustrationId: string): EditorContent {
  const kept = (content.illustrations ?? []).filter(item => item.resultId !== resultOrIllustrationId && item.id !== resultOrIllustrationId);
  const next: EditorContent = { ...content, version: 3 as const };
  if (kept.length) next.illustrations = kept; else delete next.illustrations;
  return parseEditorContent(next);
}

export const DRAFT_VERSION_LIMIT = 20;
export function parseVersionLabel(value: unknown): string {
  if (typeof value !== "string" || value.length > 80 || !value.trim() || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error("版本名称需为 1–80 字的单行文本。");
  }
  return value.trim();
}
export const ACCENTS = { teal: "0F766E", blue: "234E80", burgundy: "8A3449" } as const;
export const EDITOR_LIMITS = { sections: 100, slides: 40, body: 12000, slideBody: 1800, latexBody: 120000, bytes: 2_000_000 } as const;
export const EDITOR_SIZE_LABEL = "2 MB";
export const PAGE_ART_DRAFT_BYTES = 12_000_000;

export function draftTextBytes(content: EditorContent): number {
  const text: Partial<EditorContent> = { ...content };
  delete text.coverImage; delete text.frameImage; delete text.illustrations;
  return new TextEncoder().encode(JSON.stringify(text)).length;
}

export function createEditorContent(): EditorContent {
  const sections = [
    ["摘要", "摘要写作提示\n概括研究问题、调查方式、核心发现与行动建议。"],
    ["一、研究背景与问题", "1. 现实问题：谁在什么情境下遇到什么困难？\n2. 研究对象：明确地域、人群、时间与纳入条件。\n3. 决策目标：这份调查将帮助谁做什么决定？"],
    ["二、调查方案与问卷", "先写研究问题，再列变量和分析计划，最后设计题项。\n筛选题 → 行为与经历 → 态度量表 → 基本信息。\n量表注明来源与改编依据；通过访谈和预测试检查措辞、跳题和作答时间。"],
    ["三、数据质量与分析", "记录实际回收量、有效量、剔除规则与缺失处理，不补造数据。\n信度关注一致性，效度关注是否测到了目标概念；阈值不能代替研究设计。\n从描述统计开始，根据变量类型与假设选择差异检验、回归或聚类，并报告适用条件与局限。"],
    ["四、发现与行动建议", "每项建议对应一条发现与来源：\n发现是什么 → 证据在哪里 → 谁来执行 → 具体动作 → 如何评估。\n把相关关系与因果判断分开，说明样本外推的边界。"],
    ["参考文献与附录", "列出实际使用的文献、问卷、访谈提纲和数据处理说明。\n提交前按当届、组别、赛区与阶段规则检查匿名、页数、格式和 AI 使用披露。"],
  ];
  return {
    version: 1, title: "我的市场调查研究", subtitle: "研究报告 · 写作草稿", accent: "teal",
    report: sections.map(([title, body], i) => ({ id: `section-${i + 1}`, title, body, source: "" })),
    slides: [
      { id: "slide-1", title: "我的市场调查研究", body: "从真实问题到可执行的建议", aside: "", notes: "先介绍研究对象和核心问题。", layout: "cover" },
      { id: "slide-2", title: "我们想解决什么问题？", body: "研究对象与边界\n决策主体与实际困难\n本次调查要回答的问题", aside: "填写实际研究背景与来源。", notes: "用一个具体问题进入研究，不要堆积背景。", layout: "two-column" },
      { id: "slide-3", title: "证据如何支持行动", body: "调查设计与质量检查\n关键发现与证据\n建议、执行主体与评估指标", aside: "", notes: "解释方法为什么适合问题，并说明结论边界。", layout: "content" },
    ],
  };
}

export function parseEditorContent(value: unknown): EditorContent {
  const object = (v: unknown, keys: string[]): Record<string, unknown> => {
    if (!v || typeof v !== "object" || Array.isArray(v) || Object.keys(v).some(k => !keys.includes(k))) throw new Error("草稿结构不受支持。");
    return v as Record<string, unknown>;
  };
  const str = (v: unknown, max: number, min = 0): string => {
    if (typeof v !== "string" || v.length > max || v.trim().length < min || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v)) throw new Error(`文本长度或字符不符合要求（上限 ${max} 字）。`);
    return v;
  };
  const entries = <T>(v: unknown, limit: number, parse: (x: unknown) => T & { id: string }): T[] => {
    if (!Array.isArray(v) || v.length < 1 || v.length > limit) throw new Error(`至少保留 1 项，最多 ${limit} 项。`);
    const list = v.map(parse);
    if (new Set(list.map(x => x.id)).size !== list.length) throw new Error("内容标识重复。");
    return list;
  };
  const x = object(value, ["version", "title", "subtitle", "accent", "report", "slides", "reportFormat", "latex", "quality", "visualStyle", "figures", "reportFrame", "coverImage", "frameImage", "figurePalette", "illustrations", "references"]);
  if (![1, 2, 3].includes(x.version as number) || !["teal", "blue", "burgundy"].includes(x.accent as string) || (x.version === 1 && Object.hasOwn(x, 'quality')) || (x.version !== 3 && ['visualStyle', 'figures', 'reportFrame', 'coverImage', 'frameImage', 'figurePalette', 'illustrations'].some(k => Object.hasOwn(x, k)))) throw new Error("草稿版本或主题不受支持。");
  let latex: LatexReport | undefined;
  if (Object.hasOwn(x, 'latex')) {
    const draft = object(x.latex, ['version', 'body', 'reportHash']);
    if (draft.version !== 1 || typeof draft.reportHash !== 'string' || !/^[a-f0-9]{64}$/.test(draft.reportHash)) throw Error('LaTeX 草稿版本或报告指纹无效。');
    latex = { version: 1, body: str(draft.body, EDITOR_LIMITS.latexBody), reportHash: draft.reportHash };
  }
  const parsed: EditorContent = {
    version: x.version as 1 | 2 | 3, title: str(x.title, 120, 1), subtitle: str(x.subtitle, 240), accent: x.accent as EditorContent["accent"],
    ...(Object.hasOwn(x, 'reportFormat') ? { reportFormat: parseReportFormatSettings(x.reportFormat) } : {}),
    ...(latex ? { latex } : {}),
    ...(Object.hasOwn(x, 'quality') ? { quality: parseResearchQuality(x.quality) } : {}),
    ...(Object.hasOwn(x, 'references') ? { references: parseReferences(x.references) } : {}),
    ...(Object.hasOwn(x, 'visualStyle') ? { visualStyle: parseProjectVisualStyle(x.visualStyle) } : {}),
    ...(Object.hasOwn(x, 'reportFrame') ? { reportFrame: parseReportFrame(x.reportFrame) } : {}),
    ...(Object.hasOwn(x, 'coverImage') ? { coverImage: parseCoverImage(x.coverImage) } : {}),
    ...(Object.hasOwn(x, 'frameImage') ? { frameImage: parseFrameImage(x.frameImage) } : {}),
    ...(Object.hasOwn(x, 'figurePalette') ? { figurePalette: parseFigurePalette(x.figurePalette) } : {}),
    ...(Object.hasOwn(x, 'illustrations') ? {
      illustrations: (() => {
        if (!Array.isArray(x.illustrations) || x.illustrations.length > SECTION_ILLUSTRATION_LIMITS.maxCount) throw Error(`章节配图数量超过限制（最多 ${SECTION_ILLUSTRATION_LIMITS.maxCount} 幅）。`);
        const list = x.illustrations.map(parseSectionIllustration);
        if (new Set(list.map(i => i.id)).size !== list.length) throw Error('章节配图标识重复。');
        if (new Set(list.map(i => i.resultId)).size !== list.length) throw Error('章节配图绑定的分析结果重复。');
        return list;
      })(),
    } : {}),
    ...(Object.hasOwn(x, 'figures') ? {
      figures: (() => {
        if (!Array.isArray(x.figures) || x.figures.length > 120) throw Error('图形数量超过限制。');
        const list = x.figures.map(parseReportFigure);
        if (new Set(list.map(f => f.id)).size !== list.length) throw Error('图形标识重复。');
        return list;
      })(),
    } : {}),
    report: entries(x.report, EDITOR_LIMITS.sections, v => {
      const s = object(v, x.version !== 1 ? ["id", "title", "body", "source", "blocks", "findingIds", "findingSnapshots"] : ["id", "title", "body", "source"]);
      let blocks: ReportBlock[] | undefined;
      if (Object.hasOwn(s, 'blocks')) {
        if (!Array.isArray(s.blocks) || s.blocks.length > 60) throw Error('每章最多 60 个内容块。');
        blocks = s.blocks.map(parseReportBlock);
        if (new Set(blocks.map(b => b.id)).size !== blocks.length) throw Error('内容块标识重复。');
      }
      let findingIds: string[] | undefined;
      if (Object.hasOwn(s, 'findingIds')) {
        if (!Array.isArray(s.findingIds) || s.findingIds.length > 40) throw Error('发现引用无效。');
        findingIds = s.findingIds.map(id => str(id, 80, 1));
        if (new Set(findingIds).size !== findingIds.length) throw Error('发现引用重复。');
      }
      let findingSnapshots: Record<string, string> | undefined;
      if (Object.hasOwn(s, 'findingSnapshots')) {
        const snapshots = object(s.findingSnapshots, findingIds ?? []);
        findingSnapshots = {};
        for (const [id, snapshot] of Object.entries(snapshots)) {
          if (['__proto__', 'constructor', 'prototype'].includes(id)) throw Error('发现引用无效。');
          findingSnapshots[id] = qualityText(snapshot, 12000, true);
        }
      }
      if (findingIds?.some(id => !findingSnapshots?.[id])) throw Error('章节缺少发现内容版本。');
      return { id: str(s.id, 80, 1), title: str(s.title, 150), body: str(s.body, EDITOR_LIMITS.body), source: str(s.source, 1500), ...(blocks ? { blocks } : {}), ...(findingIds ? { findingIds } : {}), ...(findingSnapshots ? { findingSnapshots } : {}) };
    }),
    slides: entries(x.slides, EDITOR_LIMITS.slides, v => {
      const s = object(v, x.version !== 1 ? ["id", "title", "body", "aside", "notes", "layout", "reportLink", "objects"] : ["id", "title", "body", "aside", "notes", "layout", "reportLink"]);
      if (s.reportLink && ((x.version === 1 && (s.reportLink as Record<string, unknown>).version !== 1) || (x.version === 2 && (s.reportLink as Record<string, unknown>).version === 3))) throw Error('旧草稿不支持新版图文关联。');
      if (!["cover", "content", "two-column", ...(x.version !== 1 ? QUALITY_LAYOUTS : [])].includes(s.layout as string)) throw new Error("幻灯片版式不受支持。");
      let objects: SlideObject[] | undefined;
      if (Object.hasOwn(s, 'objects')) {
        if (!Array.isArray(s.objects) || s.objects.length > 60) throw Error('每页最多 60 个对象。');
        objects = s.objects.map(parseSlideObject);
        if (new Set(objects.map(o => o.id)).size !== objects.length) throw Error('页面对象标识重复。');
      }
      return { id: str(s.id, 80, 1), title: str(s.title, 150), body: str(s.body, EDITOR_LIMITS.slideBody), aside: str(s.aside, EDITOR_LIMITS.slideBody), notes: str(s.notes, 6000), layout: s.layout as SlideLayout, ...(Object.hasOwn(s, 'reportLink') ? { reportLink: parseReportSlideLink(s.reportLink) } : {}), ...(objects ? { objects } : {}) };
    }),
  };
  const resultIds = new Set(parsed.quality?.results.map(r => r.id) ?? []);
  const findingIds = new Set(parsed.quality?.findings.map(f => f.id) ?? []);
  for (const ill of parsed.illustrations ?? []) if (!resultIds.has(ill.resultId)) throw Error('章节配图引用的分析结果不存在。');
  for (const fig of parsed.figures ?? []) {
    const result = parsed.quality?.results.find(r => r.id === fig.resultId);
    if (!result || result.resultHash !== fig.resultHash || result.n !== fig.n) throw Error('图形引用的分析版本已变化，请重新登记图形。');
  }
  if (parsed.figures?.length && !parsed.visualStyle) throw Error('图形缺少项目配色版本。');
  if (parsed.reportFrame && parsed.frameImage) throw Error('一份报告只用一种页框：页框图与绘制页框请二选一。');
  if (parsed.reportFrame) {
    buildFramePrimitives(parsed.reportFrame);
    const p = parsed.reportFrame.paper, m = parsed.reportFrame.marginsMm, c = parsed.reportFrame.palette;
    if (p.widthMm !== 210 || p.heightMm !== 297 || m.top !== 25.4 || m.bottom !== 25.4 || m.left !== 31.8 || m.right !== 31.8) throw Error('页框几何须与当前 A4 排版设置一致。');
    if (c.id !== artworkFramePaletteId(c)) {
      const colors = projectPalette(parseProjectVisualStyle({ schema: 'ProjectVisualStyle/v1', paletteId: c.id, version: c.version })).colors;
      if ([c.primary, c.secondary, c.accent].some((color, i) => color.toUpperCase() !== colors[(i * 2) % colors.length])) throw Error('页框颜色须与其配色版本一致。');
      if (parsed.reportFrame.status === 'approved') {
        const s = parsed.visualStyle;
        if (!s || s.paletteId !== c.id || s.version !== c.version) throw Error('页框配色已变化，请重新预览应用。');
      }
    }
  }
  for (const item of [...parsed.report.flatMap(s => s.blocks ?? []), ...parsed.slides.flatMap(s => s.objects ?? [])]) {
    if (!item.figureId) continue;
    if (parsed.version !== 3) throw Error('旧版本不支持共享图形。');
    const fig = parsed.figures?.find(f => f.id === item.figureId);
    if (!fig || fig.resultId !== item.evidenceId || !['chart', 'table'].includes(item.kind) || (item.kind === 'table') !== (fig.kind === 'table')) throw Error('图形引用或类型不一致。');
  }
  for (const slide of parsed.slides) for (const obj of slide.objects ?? []) if (obj.sourceSectionId && parsed.version !== 3) throw Error('旧版本不支持带章节范围的图文关联。');
  for (const section of parsed.report) if (section.findingIds?.some(id => !findingIds.has(id))) throw Error('章节引用的研究发现不存在。');
  for (const section of parsed.report) for (const block of section.blocks ?? []) if (['chart', 'table'].includes(block.kind) && !resultIds.has(block.evidenceId)) throw Error('内容块的分析引用不存在。');
  for (const slide of parsed.slides) for (const obj of slide.objects ?? []) if (['chart', 'table'].includes(obj.kind) && !resultIds.has(obj.evidenceId)) throw Error('页面对象的分析引用不存在。');
  if (draftTextBytes(parsed) > EDITOR_LIMITS.bytes) throw new Error(`草稿超过 ${EDITOR_SIZE_LABEL}，请拆分作品。`);
  return parsed;
}

const PROSE_BLOCK_KINDS = new Set<ReportBlock['kind']>(['paragraph', 'callout', 'citation']);

export function sectionProseText(section: Pick<ReportSection, 'body' | 'blocks'>): string {
  const parts: string[] = [];
  if (section.body.trim()) parts.push(section.body);
  for (const block of section.blocks ?? []) if (PROSE_BLOCK_KINDS.has(block.kind) && block.text.trim()) parts.push(block.text);
  return parts.length ? parts.join('\n') : section.body;
}

export function reportToSlides(content: EditorContent): Slide[] {
  if (content.report.length > 39) throw new Error("请先将报告合并到 39 章以内，另留 1 页封面。");
  const texts = content.report.map(section => section.body.trim().length >= 80 ? section.body : sectionProseText(section));
  if (content.report.some((s, i) => texts[i].length > 650 || s.source.length > 700)) throw new Error('长章节请使用报告分镜，手动选择证据与边界；不再截断正文或来源。');
  return [
    { id: crypto.randomUUID(), title: content.title, body: content.subtitle, aside: "", notes: "", layout: "cover" },
    ...content.report.map((section, i) => ({ id: crypto.randomUUID(), title: section.title, body: texts[i], aside: section.source, notes: texts[i], layout: section.source ? "two-column" as const : "content" as const })),
  ];
}

export async function upgradeLegacyDraftAsync(raw: unknown): Promise<EditorContent> {
  const { upgradeLegacyEditorDraftToV3 } = await import('./editor-model-legacy.ts');
  return upgradeLegacyEditorDraftToV3(raw);
}
