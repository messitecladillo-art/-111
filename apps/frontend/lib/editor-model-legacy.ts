import {
  EDITOR_LIMITS,
  PAGE_ART_DRAFT_BYTES,
  draftTextBytes,
  parseEditorContent,
  sectionProseText,
  type EditorContent,
  type Slide,
} from './editor-model.ts';
import { defaultProjectVisualStyle } from './report-figure-schema.ts';

export type EditorDraftBudgetAudit = {
  version: 1 | 2 | 3;
  textBytes: number;
  totalBytes: number;
  withinTextBudget: boolean;
  withinTotalBudget: boolean;
  sectionCount: number;
  slideCount: number;
  figureCount: number;
  illustrationCount: number;
};

/** Upgrade a legacy v1 or v2 report snapshot into a validated v3 EditorContent structure on demand. */
export function upgradeLegacyEditorDraftToV3(raw: unknown): EditorContent {
  const parsed = parseEditorContent(raw);
  if (parsed.version === 3) return parsed;

  const slides: Slide[] = parsed.slides.map(slide => {
    if (!slide.reportLink) return slide;
    return {
      ...slide,
      reportLink: { ...slide.reportLink, version: 3 },
    };
  });

  return parseEditorContent({
    ...parsed,
    version: 3,
    quality: parsed.quality ?? { version: 1, results: [], findings: [] },
    visualStyle: parsed.visualStyle ?? defaultProjectVisualStyle(),
    figures: parsed.figures ?? [],
    slides,
  });
}

/** Build a clean presentation slide deck from report chapters on demand. */
export function buildLegacySlideDeckFromReport(content: EditorContent): Slide[] {
  if (content.report.length > 39) {
    throw new Error('请先将报告合并到 39 章以内，另留 1 页封面。');
  }
  const texts = content.report.map(section =>
    section.body.trim().length >= 80 ? section.body : sectionProseText(section),
  );
  if (content.report.some((section, index) => texts[index].length > 650 || section.source.length > 700)) {
    throw new Error('长章节请使用报告分镜，手动选择证据与边界；不再截断正文或来源。');
  }
  return [
    {
      id: crypto.randomUUID(),
      title: content.title,
      body: content.subtitle,
      aside: '',
      notes: '',
      layout: 'cover',
    },
    ...content.report.map((section, index) => ({
      id: crypto.randomUUID(),
      title: section.title,
      body: texts[index],
      aside: section.source,
      notes: texts[index],
      layout: section.source ? ('two-column' as const) : ('content' as const),
    })),
  ];
}

/** Inspect text vs page-art storage budgets for diagnostics and archive warnings. */
export function auditEditorContentBudget(content: EditorContent): EditorDraftBudgetAudit {
  const textBytes = draftTextBytes(content);
  const totalBytes = new TextEncoder().encode(JSON.stringify(content)).length;
  return {
    version: content.version,
    textBytes,
    totalBytes,
    withinTextBudget: textBytes <= EDITOR_LIMITS.bytes,
    withinTotalBudget: totalBytes <= PAGE_ART_DRAFT_BYTES,
    sectionCount: content.report.length,
    slideCount: content.slides.length,
    figureCount: content.figures?.length ?? 0,
    illustrationCount: content.illustrations?.length ?? 0,
  };
}
