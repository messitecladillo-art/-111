'use client';

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ADVISORS, ADVISOR_TONES, advisorForNode, exhibitAdvisor } from '@/lib/agent/advisors';
import type { EditorContent, ReportSection } from '@/lib/editor-model';
import { MAIN_PAGE_LIMIT, PAGE, WORD_LATIN_SINGLE, WORD_SINGLE, autospace, folio, lineSplits, paginate, type FlowBox, type PageSlice, type PageStyle } from '@/lib/paper-layout';
import { normalizeAcademicPunctuation } from '@/lib/typography';
import { formatReference, referenceNumbers, unfinishedReference } from '@/lib/references';
import { writtenLines } from '@/lib/report-benchmark';
import { matchBlueprintNode } from '@/lib/report-blueprint';
import { figureFor, type ReportFigure } from '@/lib/report-figure';
import { DEFAULT_REPORT_OPTIONS, reportHeadingLevel, reportPart } from '@/lib/report-format';
import { blockLabel, INLINE_XREF_RE, numberedCaption, referenceSegments, reportLabels, type BlockLabel } from '@/lib/report-numbering';
import { isExhibitNote, sectionNotes } from '@/lib/report-tables';
import { currentSectionIllustration, coverHasEmbeddedTitle, DEFAULT_COVER_COMPETITION_NAME, deriveBlindSafeTeamName, pageArtDataUrl } from '@/lib/page-art';
import { frameSVG } from '@/lib/report-frame';
import { figureInk } from '@/lib/figure-palette';
import { resultFor, type ResultSnapshot } from '@/lib/research-quality';
import { Formula } from '../math/Tex';
import { Figure, PaperText, ResultTable } from './PaperBlocks';
import css from './PaperPages.module.css';
import ReportWorkstation from '@/components/figures/report-workstation/ReportWorkstation';
import { reportWorkPlacement, type ReportWorkState } from '@/lib/agent/report-work';
import type { PaperSectionDiff } from '@/lib/agent/paper-diff';

export type LiveTypingState = {
  sectionId: string;
  visibleBody: string;
  lineRatio?: number;
  strikeTick?: number;
  returning?: boolean;
};
export type LiveReviewState = { sectionId: string; badPhrase: string; goodPhrase: string; reason: string; step: 'flag' | 'rewrite' | 'done'; typedGood: string };
export type PaperAnnotation = { id: string; sectionId: string; quote: string; note: string; status: 'open' | 'applied' };
export type PaperSelectionAction = { sectionId: string; text: string; action: 'annotate' | 'rewrite' | 'deai' | 'qa' };

function PaperSelectionGlyph({ kind }: { kind: PaperSelectionAction['action'] }) {
  const tealFill = 'var(--evix-icon-teal-fill, rgba(15, 118, 110, 0.22))';
  const teal = 'var(--evix-icon-teal, currentColor)';
  const gold = 'var(--evix-icon-gold, currentColor)';
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden="true"
    >
      {kind === 'annotate' && (
        <>
          <path d="M6.4 4.2h11.2v15.4L12 16l-5.6 3.6V4.2Z" fill={tealFill} />
          <path d="M9.2 8.2h5.6" stroke={teal} />
          <circle cx="12" cy="11.6" r="1.35" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'rewrite' && (
        <>
          <path d="M12 3.8 18.2 12l-6.2 8.2L5.8 12 12 3.8Z" fill={tealFill} />
          <path d="M12 3.8v7.6M8.4 12h7.2" stroke={teal} />
          <circle cx="12" cy="12" r="1.35" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'deai' && (
        <>
          <path d="M19.2 4.6c-4.6.4-9 3.2-11.2 7.8L6.2 17.8l5.4-1.8c4.6-2.2 7.4-6.6 7.6-11.4Z" fill={tealFill} />
          <path d="m4.8 19.2 9.4-9.4M13.5 16.5h5.2" stroke={teal} />
          <circle cx="15" cy="9" r="1.25" fill={gold} stroke="none" />
        </>
      )}
      {kind === 'qa' && (
        <>
          <circle cx="10.5" cy="10.5" r="6" fill={tealFill} />
          <path d="m15 15 4.8 4.8" />
          <path d="M8.4 10.5h4.2M10.5 8.4v4.2" stroke={teal} />
          <circle cx="10.5" cy="10.5" r="1.2" fill={gold} stroke="none" />
        </>
      )}
    </svg>
  );
}

type Kind = 'cover' | 'title' | 'special' | 'entry' | 'heading' | 'para' | 'ref' | 'figure' | 'caption' | 'table' | 'equation' | 'small' | 'note' | 'review';
type Item = {
  key: string;
  kind: Kind;
  style: PageStyle;
  sectionId?: string;
  /** The advisor whose skill wrote this part; screen-only marks in the margin carry its colour. */
  advisor?: string | null;
  breakBefore?: boolean;
  keepNext?: boolean;
  split?: 'lines' | 'rows';
  /** What the contents and the lists of tables and figures point to. */
  anchor?: string;
  /** A section heading whose section has nothing written yet. */
  pending?: boolean;
  /** Word's space before and after the paragraph, in points; between two boxes the larger one applies, as in Word. */
  before?: number;
  after?: number;
  /** The space this box opens with: max(own before, previous after), or its own before when a section starts here. */
  gap?: number;
  /** The break before this box is a page break inside a section (Word's "page break before"). */
  hardBreak?: boolean;
  /** The appendix is exported as a document of its own, with its own cover, contents and page numbers. */
  doc?: 'appendix';
  /** Whether this box contains QA highlight terms, review annotations, or inline diffs that must stay unvirtualized. */
  hasHighlight?: boolean;
  /** Target exhibit or citation identifiers so cross-reference jumps keep target pages unvirtualized. */
  xrefTargetId?: string;
  citeTargetId?: string;
  directoryKey?: string;
  referencedCatalogKeys?: readonly string[];
  /** Numbered table label (e.g. "表 4-1") used to print a Booktabs continuation cue when a table splits across pages. */
  continuationLabel?: string;
  render: (ctx: RenderCtx) => ReactNode;
};
type DiffActions = {
  onToggleDiffLock?: (sectionId: string) => void;
  onApplyRevisionDiff?: () => void;
  onKeepRevisionDiff?: () => void;
};
type Live = {
  typing: LiveTypingState | null;
  review: LiveReviewState | null;
  writingActive: boolean;
  highlightTerms?: readonly string[];
  diffs?: ReadonlyMap<string, PaperSectionDiff>;
  hasToggleDiffLock: boolean;
  hasApplyRevisionDiff: boolean;
  hasKeepRevisionDiff: boolean;
};
type Catalog = { activeKey: string | null; onHover?: (attr: 'xref' | 'cite', id: string) => void; onClick?: (attr: 'xref' | 'cite', id: string) => void; onPick?: (sectionId: string) => void };
/** What a box needs when it is drawn: whether it is on a page (and may be clicked and found), its page numbers, the catalog's handlers. */
type RenderCtx = { onPage: boolean; folioOf: (anchor: string) => string; catalog: Catalog; diffActions?: DiffActions };
const MEASURE: RenderCtx = { onPage: false, folioOf: () => '00', catalog: { activeKey: null } };

/**
 * Space before and after each kind of paragraph in points, as the Word export's styles set it: `small` is the source
 * line's style (资料来源: single lines, 2 pt before), `note` the section note's (注释: 1.08 lines, 6 pt before and after).
 */
const SPACING: Record<Kind, [number, number]> = {
  cover: [0, 0], title: [0, 14], special: [8, 4], entry: [0, 0], heading: [10, 4], para: [6, 0], ref: [0, 0],
  figure: [10, 2], caption: [3, 9], table: [2, 8], equation: [6, 6], small: [2, 8], note: [6, 8], review: [6, 6],
};
/** The gap each box opens with: the larger of its own space before and the space after the box above it. */
function withGaps(items: Item[]): Item[] {
  return items.map((item, k) => {
    const [before, after] = SPACING[item.kind];
    const own = item.before ?? before, above = k && !item.breakBefore ? items[k - 1].after ?? SPACING[items[k - 1].kind][1] : 0;
    return { ...item, before: own, after: item.after ?? after, gap: Math.max(own, above) };
  });
}

const written = (s: ReportSection) => writtenLines(s.body).length > 0 || !!s.blocks?.some(b => b.kind !== 'paragraph' || writtenLines(b.text).length > 0);
const GENERATED_APPENDIX = /^appendix-(?:data|ai|claims)-[a-f0-9]{64}$/;

const EXHIBIT_TOKEN_RE = /\[\[(图|表|式):([^\]\n]{1,80})\]\]/gu;
const CITE_TOKEN_RE = /\[\[引:([^\]\n]{1,80})\]\]/gu;
const ANCHOR_XREF_RE =
  /(?<![代发企试意])(?:附?[图表]\s*[0-9]{1,3}(?:[-－—.][0-9]{1,3})?(?![-－—.0-9])(?!\s*[年月日天岁元万亿%％人份个条次]))|(?<![方模形])式\s*[（(](?:附)?[0-9]{1,3}(?:[-－—.][0-9]{1,3})?[)）]/gu;
const KIND_MAP: Record<string, 'figure' | 'table' | 'equation'> = { 图: 'figure', 表: 'table', 式: 'equation' };
const FALLBACK_EXHIBIT: Record<string, string> = { 图: '对应统计图', 表: '对应统计表', 式: '对应公式' };

function renderResolvedReviewText(
  raw: string,
  labels: Map<string, BlockLabel>,
  citations: ReadonlyMap<string, number>,
  highlightTerms?: readonly string[],
  typing = false,
): ReactNode {
  let cleaned = typing ? raw.replace(/\[\[[^\]]*$/u, '').replace(/(?<!\\)\$[^$\n]*$/u, '') : raw;
  const mergedCitations = new Map(citations);
  let nextCite = Math.max(0, ...mergedCitations.values()) + 1;
  for (const m of cleaned.matchAll(CITE_TOKEN_RE)) {
    if (!mergedCitations.has(m[1])) mergedCitations.set(m[1], nextCite++);
  }
  cleaned = cleaned.replace(EXHIBIT_TOKEN_RE, (full, kindChar: string, id: string) => {
    const found = labels.get(id);
    if (found && found.kind === KIND_MAP[kindChar]) return full;
    if (/^(?:附)?\d+(?:[-－—.]\d+)?$/u.test(id.trim())) {
      return kindChar === '式' ? `式（${id.trim()}）` : `${kindChar} ${id.trim()}`;
    }
    return FALLBACK_EXHIBIT[kindChar] ?? kindChar;
  });
  return <PaperText text={cleaned} labels={labels} citations={mergedCitations} highlightTerms={highlightTerms} />;
}

/**
 * The report as the Word export sets it, in reading order: a cover page, the abstract and the contents as front matter,
 * the body from page 1, then each further part on a new page. Every paragraph, heading, caption, figure and table is
 * one box, so the boxes can be measured and broken into pages the way Word breaks them.
 */
function renderDiffCard(
  diff: PaperSectionDiff,
  ctx: RenderCtx,
  live: Pick<Live, 'hasToggleDiffLock' | 'hasApplyRevisionDiff' | 'hasKeepRevisionDiff'>,
  richReview: (text: string, typing?: boolean) => ReactNode,
) {
  const { onPage, diffActions } = ctx;
  const modeLabel = diff.mode === 'revision' ? '本节定点修订' : diff.changeType === 'added' ? '候选新增章节' : diff.changeType === 'removed' ? '候选拟移除章节' : '候选章节更新';
  const remaining = Math.max(0, diff.totalChanged - diff.chunks.length);
  return (
    <div
      className={css.diffBox}
      data-locked={diff.locked ? 'true' : undefined}
      role={onPage ? 'region' : undefined}
      aria-label={onPage ? `“${normalizeAcademicPunctuation(diff.title)}”改动对照` : undefined}
      onClick={event => event.stopPropagation()}
    >
      <div className={css.diffHead}>
        <span className={css.diffTitle}>{normalizeAcademicPunctuation(diff.title) || '本节内容'}</span>
        <span className={css.diffTag}>{diff.locked ? '已锁定保留原稿' : modeLabel}</span>
        {onPage && (
          <div className={css.diffActions}>
            {diff.mode === 'candidate' && live.hasToggleDiffLock && (
              <button type="button" className={diff.locked ? css.diffBtnPrimary : css.diffBtn} onClick={() => diffActions?.onToggleDiffLock?.(diff.sectionId)}>
                {diff.locked ? '恢复采纳新稿' : '锁定保留原稿'}
              </button>
            )}
            {diff.mode === 'revision' && (
              <>
                {live.hasApplyRevisionDiff && (
                  <button type="button" className={css.diffBtnPrimary} onClick={() => diffActions?.onApplyRevisionDiff?.()}>
                    在纸面采纳本节
                  </button>
                )}
                {live.hasKeepRevisionDiff && (
                  <button type="button" className={css.diffBtn} onClick={() => diffActions?.onKeepRevisionDiff?.()}>
                    保留原稿
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {diff.chunks.length > 0 && (
        <ul className={css.diffList}>
          {diff.chunks.map((chunk, idx) => (
            <li key={`${idx}-${chunk.index}`} className={css.diffItem}>
              {chunk.before && <span className={css.diffDel}>- {richReview(chunk.before)}</span>}
              {chunk.after && <span className={css.diffIns}>+ {richReview(chunk.after)}</span>}
            </li>
          ))}
        </ul>
      )}
      {(remaining > 0 || !!diff.details?.length) && (
        <p className={css.diffNote}>
          {remaining > 0 ? `另有 ${remaining} 处段落变化；` : ''}
          {diff.details?.map((detail, idx) => <Fragment key={idx}>{idx ? ' ' : null}{richReview(detail)}</Fragment>)}
        </p>
      )}
    </div>
  );
}

export function compileHighlightMatcher(terms: readonly string[] | undefined): (text: string) => boolean {
  if (!terms?.length) return () => false;
  const escaped = terms
    .map(t => t.trim())
    .filter(t => t.length >= 2)
    .slice(0, 12)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return () => false;
  const re = new RegExp(`(?:${escaped.join('|')})`, 'iu');
  return (text: string) => {
    if (!text) return false;
    if (re.test(text)) return true;
    const normalized = autospace(normalizeAcademicPunctuation(text.replace(/\*\*/gu, '')));
    return re.test(normalized);
  };
}

function collectCatalogKeysInText(
  text: string,
  labels: Map<string, BlockLabel>,
  labelToBlockId: ReadonlyMap<string, string>,
  citations: ReadonlyMap<string, number>,
): readonly string[] | undefined {
  if (!text) return undefined;
  const found = new Set<string>();
  const segments = referenceSegments(text, labels, citations);
  for (const segment of segments) {
    if (segment.missing) continue;
    if (segment.cite) {
      const firstNum = /\d+/u.exec(segment.text)?.[0];
      if (firstNum) found.add(`cite:${firstNum}`);
      continue;
    }
    const directBlockId = labelToBlockId.get(segment.text) ?? labelToBlockId.get(segment.text.replace(/\s+/gu, ''));
    if (directBlockId) {
      found.add(`xref:${directBlockId}`);
      continue;
    }
    const spaced = autospace(normalizeAcademicPunctuation(segment.text));
    for (const m of spaced.matchAll(INLINE_XREF_RE)) {
      const token = m[0];
      if (token.startsWith('[')) {
        const firstNum = /\d+/u.exec(token)?.[0];
        if (firstNum) found.add(`cite:${firstNum}`);
      } else {
        const normalized = token.replace(/\s+/gu, ' ').trim();
        const compact = token.replace(/\s+/gu, '');
        const matchedId = labelToBlockId.get(normalized) ?? labelToBlockId.get(compact) ?? normalized;
        found.add(`xref:${matchedId}`);
      }
    }
  }
  return found.size > 0 ? Array.from(found) : undefined;
}

export type PageVirtualizationInput = {
  pageIndex: number;
  pageItems: readonly Pick<
    Item,
    'kind' | 'sectionId' | 'hasHighlight' | 'xrefTargetId' | 'citeTargetId' | 'directoryKey' | 'referencedCatalogKeys'
  >[];
  activeSectionId?: string | null;
  typingSectionId?: string | null;
  reviewSectionId?: string | null;
  formatScanSectionId?: string | null;
  selectionSectionId?: string | null;
  workPlacementPage?: number | null;
  activeCatalogKey?: string | null;
  openNoteCounts?: ReadonlyMap<string, number>;
  diffSectionIds?: ReadonlySet<string>;
};

export type PageVirtualizationFlags = {
  isActivePage: boolean;
  hasHighlight: boolean;
};

export function resolvePageVirtualizationFlags(input: PageVirtualizationInput): PageVirtualizationFlags {
  const {
    pageIndex,
    pageItems,
    activeSectionId,
    typingSectionId,
    reviewSectionId,
    formatScanSectionId,
    selectionSectionId,
    workPlacementPage,
    activeCatalogKey,
    openNoteCounts,
    diffSectionIds,
  } = input;

  let isActivePage = workPlacementPage === pageIndex;
  let hasHighlight = false;

  for (let i = 0; i < pageItems.length; i++) {
    const item = pageItems[i];
    const secId = item.sectionId;
    if (!isActivePage && secId) {
      if (
        secId === activeSectionId ||
        secId === typingSectionId ||
        secId === reviewSectionId ||
        secId === formatScanSectionId ||
        secId === selectionSectionId
      ) {
        isActivePage = true;
      }
    }
    if (!isActivePage && activeCatalogKey) {
      if (
        item.directoryKey === activeCatalogKey ||
        (item.xrefTargetId !== undefined && activeCatalogKey === `xref:${item.xrefTargetId}`) ||
        (item.citeTargetId !== undefined && activeCatalogKey === `cite:${item.citeTargetId}`) ||
        item.referencedCatalogKeys?.includes(activeCatalogKey)
      ) {
        isActivePage = true;
      }
    }
    if (!hasHighlight) {
      if (
        item.hasHighlight ||
        item.kind === 'review' ||
        (secId !== undefined && (openNoteCounts?.get(secId) ?? 0) > 0) ||
        (secId !== undefined && diffSectionIds?.has(secId))
      ) {
        hasHighlight = true;
      }
    }
    if (isActivePage && hasHighlight) break;
  }

  return { isActivePage, hasHighlight };
}

function buildFlow(content: EditorContent, live: Live): Item[] {
  const options = content.reportFormat?.options ?? DEFAULT_REPORT_OPTIONS;
  const labels = reportLabels(content.report);
  const labelToBlockId = new Map<string, string>();
  for (const [k, v] of labels.entries()) {
    if (!k.includes('\u0000')) {
      labelToBlockId.set(v.reference, k);
      labelToBlockId.set(v.reference.replace(/\s+/gu, ''), k);
      labelToBlockId.set(v.label, k);
      labelToBlockId.set(v.label.replace(/\s+/gu, ''), k);
    }
  }
  const cited = referenceNumbers(content), citations = cited.numbers;
  const hasTextHighlight = compileHighlightMatcher(live.highlightTerms);
  const textMeta = (raw: string) => ({
    hasHighlight: hasTextHighlight(raw) || undefined,
    referencedCatalogKeys: collectCatalogKeysInText(raw, labels, labelToBlockId, citations),
  });
  const rich = (text: string) => <PaperText text={text} labels={labels} citations={citations} highlightTerms={live.highlightTerms} />;
  const richReview = (text: string, typing = false) => renderResolvedReviewText(text, labels, citations, live.highlightTerms, typing);
  const items: Item[] = [];
  let simulatedMarkShown = false;
  const ownerOf = (s: ReportSection) => {
    const part = reportPart(s.title);
    return advisorForNode(matchBlueprintNode(s.title)?.id ?? (part === 'body' ? null : part))?.id ?? null;
  };
  const exhibitOwner = exhibitAdvisor().id;

  const main = content.report.filter(s => reportPart(s.title) !== 'appendix');
  const appendix = content.report.filter(s => reportPart(s.title) === 'appendix');

  // The contents lists Heading 1–3, as Word's field does; the two lists take the table and figure captions. In the
  // appendix document each appendix is a Heading 1, and lines inside it are not headings.
  type Listing = { headings: { anchor: string; title: string; level: number; sectionId: string }[]; tables: { anchor: string; title: string; blockId: string }[]; figures: { anchor: string; title: string; blockId: string }[] };
  const listingOf = (sections: readonly ReportSection[]): Listing => {
    const list: Listing = { headings: [], tables: [], figures: [] };
    for (const s of sections) {
      const part = reportPart(s.title);
      if (part === 'body' || part === 'appendix') {
        const level = reportHeadingLevel(s.title) || 1;
        if (level <= 3) list.headings.push({ anchor: `h:${s.id}`, title: s.title || '未命名章节', level, sectionId: s.id });
      }
      if (part === 'body') (s.body ? s.body.split('\n') : []).forEach((line, i) => {
        const inner = line.length <= 100 ? reportHeadingLevel(line) : null;
        if (inner && inner <= 3) list.headings.push({ anchor: `h:${s.id}:${i}`, title: line.trim(), level: inner, sectionId: s.id });
      });
      for (const b of s.blocks ?? []) {
        if (b.kind !== 'chart' && b.kind !== 'table') continue;
        let title = b.text;
        if (!title) try { title = resultFor(content.quality, b.evidenceId).title; } catch { title = s.title; }
        const entry = { anchor: `x:${b.id}`, title: numberedCaption(blockLabel(labels, s.id, b.id), title), blockId: b.id };
        (b.kind === 'chart' ? list.figures : list.tables).push(entry);
      }
    }
    return list;
  };

  const entry = (key: string, level: number, title: string, anchor: string, act: { sectionId?: string; blockId?: string }): Item => ({
    key,
    kind: 'entry',
    style: 'front',
    sectionId: act.sectionId,
    directoryKey: act.blockId ? `xref:${act.blockId}` : undefined,
    hasHighlight: hasTextHighlight(title) || undefined,
    render: ({ onPage, folioOf, catalog }) => (
      <p
        className={css.entry}
        style={{ '--level': level } as CSSProperties}
        data-directory-node={onPage && act.blockId ? `xref:${act.blockId}` : undefined}
        data-linked={onPage && act.blockId && catalog.activeKey === `xref:${act.blockId}` ? 'true' : undefined}
        onMouseEnter={onPage && act.blockId ? () => catalog.onHover?.('xref', act.blockId!) : undefined}
        onClick={onPage ? () => (act.blockId ? catalog.onClick?.('xref', act.blockId) : act.sectionId && catalog.onPick?.(act.sectionId)) : undefined}
      >
        <span className={css.entryText}>{autospace(normalizeAcademicPunctuation(title))}</span>
        <span className={css.entryLeader} aria-hidden="true" />
        <span className={css.entryPage}>{folioOf(anchor)}</span>
      </p>
    ),
  });
  let tocDone = false;
  // Word closes each list with the paragraph that holds the end of its field: an empty line of the body text.
  const fieldEnd = (key: string): Item => ({ key, kind: 'para', style: 'front', render: () => <p className={`${css.flush} ${css.blank}`} /> });
  const toc = ({ headings, tables, figures }: Listing, prefix = '') => {
    if (!options.includeToc) return;
    items.push({ key: `${prefix}toc`, kind: 'special', style: 'front', breakBefore: true, keepNext: true, render: () => <p className={css.special}>目录</p> });
    for (const h of headings) items.push(entry(`${prefix}toc:${h.anchor}`, h.level, h.title, h.anchor, { sectionId: h.sectionId }));
    items.push(fieldEnd(`${prefix}toc:end`));
    if (tables.length) {
      items.push({ key: `${prefix}lot`, kind: 'special', style: 'front', breakBefore: true, hardBreak: true, keepNext: true, render: () => <p className={css.special}>表目录</p> });
      for (const t of tables) items.push(entry(`${prefix}lot:${t.anchor}`, 1, t.title, t.anchor, { blockId: t.blockId }));
      items.push(fieldEnd(`${prefix}lot:end`));
    }
    if (figures.length) {
      // The list of figures starts a page of its own, as the contents and the list of tables do.
      items.push({ key: `${prefix}lof`, kind: 'special', style: 'front', breakBefore: true, hardBreak: true, keepNext: true, render: () => <p className={css.special}>图目录</p> });
      for (const f of figures) items.push(entry(`${prefix}lof:${f.anchor}`, 1, f.title, f.anchor, { blockId: f.blockId }));
      items.push(fieldEnd(`${prefix}lof:end`));
    }
  };
  const mainListing = listingOf(main);
  const mainToc = () => { if (!tocDone) { tocDone = true; toc(mainListing); } };

  const sectionFlow = (s: ReportSection, style: PageStyle): Item[] => {
    const out: Item[] = [];
    const part = reportPart(s.title);
    const owner = ownerOf(s);
    const base = { sectionId: s.id, advisor: owner, style };
    const typing = live.typing?.sectionId === s.id ? live.typing : null;
    const body = typing ? typing.visibleBody : s.body;
    const special = part === 'abstract' || part === 'references';
    const level = special ? 0 : reportHeadingLevel(s.title) || 1;
    const headingSpacing = (lvl: number): { before: number; after: number } =>
      lvl <= 1 ? { before: 10, after: 4 } : lvl === 2 ? { before: 9, after: 3 } : { before: 8, after: 2 };
    const chapter = part === 'body' && level === 1 && !s.body.trim() && !s.blocks?.length;
    out.push({
      ...base, key: `h:${s.id}`, anchor: `h:${s.id}`, kind: special ? 'special' : 'heading', keepNext: true,
      ...(special ? {} : headingSpacing(level)),
      hasHighlight: hasTextHighlight(s.title) || undefined,
      pending: !chapter && !typing && !written(s) && !/写作提示】/u.test(s.body) && !(part === 'references' && cited.order.length),
      render: ({ onPage }) => <p className={special ? css.special : css[`h${Math.min(level, 3)}`]} data-report-section={onPage ? s.id : undefined}>{normalizeAcademicPunctuation(s.title) || '未命名章节'}</p>,
    });
    if (part === 'appendix' && !s.blocks?.length && GENERATED_APPENDIX.test(s.id)) {
      const records = s.body.split('\n\n');
      records.forEach((record, r) => out.push({
        ...base, key: `g:${s.id}:${r}`, kind: 'para', split: 'lines',
        ...textMeta(record),
        render: () => <p className={css.flush}>{record.split('\n').map((line, i) => <Fragment key={i}>{i ? <br /> : null}{rich(line)}</Fragment>)}{r === records.length - 1 && s.source ? <><br />来源 / 说明：{autospace(normalizeAcademicPunctuation(s.source))}</> : null}</p>,
      }));
      return out;
    }
    const lines = body ? body.split('\n') : [];
    const blocks = s.blocks ?? [];
    const used: ResultSnapshot[] = [];

    const emitBlock = (block: (typeof blocks)[number], index: number) => {
      const label = blockLabel(labels, s.id, block.id);
      if (block.kind === 'formula') {
        out.push({ ...base, key: `b:${block.id}`, kind: 'equation', xrefTargetId: block.id, render: ({ onPage }) => <div className={css.equation} data-xref-target={onPage ? block.id : undefined} data-xref-label={label?.reference ?? ''}><Formula tex={block.text || '\\text{（空公式）}'} number={label?.number} copyable={false} compact print /></div> });
        return;
      }
      if (isExhibitNote(blocks, index)) {
        if (typing) return;
        const noteLines = block.text.split(/\r\n|\r|\n/).filter((l, _i, arr) => l.trim().length > 0 || arr.length === 1);
        noteLines.forEach((nLine, nIdx) => {
          out.push({ ...base, advisor: exhibitOwner, key: nIdx ? `n:${block.id}:${nIdx}` : `n:${block.id}`, kind: 'small', ...textMeta(nLine), render: () => <p className={css.small}>{rich(nLine)}</p> });
        });
        return;
      }
      if (block.kind !== 'chart' && block.kind !== 'table') {
        if (typing) return;
        const blockLines = block.text.split(/\r\n|\r|\n/).filter((l, _i, arr) => l.trim().length > 0 || arr.length === 1);
        blockLines.forEach((bLine, bIdx) => {
          const trimmedBlockLine = bLine.trim();
          if (/^【教学模拟数据[^】]*】$/u.test(trimmedBlockLine)) {
            if (simulatedMarkShown) return;
            simulatedMarkShown = true;
            out.push({ ...base, key: bIdx ? `b:${block.id}:${bIdx}` : `b:${block.id}`, kind: 'small', split: 'lines', render: () => <p className={css.small}>{autospace(normalizeAcademicPunctuation(trimmedBlockLine))}</p> });
            return;
          }
          const kw = block.kind === 'paragraph' ? /^(关键词[:：])\s*/u.exec(bLine.trimStart()) : null;
          out.push({
            ...base,
            key: bIdx ? `b:${block.id}:${bIdx}` : `b:${block.id}`,
            kind: 'para',
            split: 'lines',
            ...textMeta(bLine),
            render: () => (
              <p className={block.kind === 'citation' ? css.flush : css.para}>
                {kw ? <><b className={css.keywords}>{kw[1]}</b>{rich(bLine.trimStart().slice(kw[0].length))}</> : rich(bLine)}
              </p>
            ),
          });
        });
        return;
      }
      let result: ResultSnapshot, figure: ReportFigure | undefined;
      try {
        result = resultFor(content.quality, block.evidenceId);
        if (block.figureId) figure = figureFor(content, block.figureId, block.evidenceId);
      } catch (error) {
        out.push({ ...base, key: `e:${block.id}`, kind: 'para', render: () => <p className={`${css.flush} ${css.error}`}>{(error as Error).message}</p> });
        return;
      }
      if (!used.includes(result)) used.push(result);
      // No source line under a figure or table: where the data came from is told once, in the text and the appendix.
      const noted = isExhibitNote(blocks, index + 1);
      const caption = numberedCaption(label, block.text || result.title);
      const exhibit = { ...base, advisor: exhibitOwner };
      const target = (onPage: boolean) => (onPage ? { 'data-xref-target': block.id, 'data-xref-label': label?.reference ?? '', 'data-xref-caption': caption } : {});
      if (block.kind === 'chart') {
        const illustration = !figure ? currentSectionIllustration(content.illustrations, result) : undefined;
        out.push({ ...exhibit, key: `f:${block.id}`, kind: 'figure', keepNext: true, xrefTargetId: block.id, hasHighlight: hasTextHighlight(result.title) || undefined, render: ({ onPage }) => <div className={css.figure} {...target(onPage)}><Figure result={result} column={block.valueColumn} accent={figureInk(content)} figure={figure} visualStyle={content.visualStyle} illustration={illustration} alt={block.text || result.title} /></div> });
        out.push({ ...exhibit, key: `c:${block.id}`, anchor: `x:${block.id}`, kind: 'caption', keepNext: noted || !!figure?.note, after: noted || !!figure?.note ? 2 : 9, xrefTargetId: block.id, ...textMeta(caption), render: () => <p className={css.caption}>{rich(caption)}</p> });
        if (figure?.note) out.push({ ...exhibit, key: `fn:${block.id}`, kind: 'small', keepNext: noted, after: noted ? 2 : 8, ...textMeta(figure.note), render: () => <p className={css.small}>{rich(figure!.note!)}</p> });
      } else {
        const rows = (figure ? figure.table.rows.length : result.rows.length) + 1;
        const tableHasHighlight =
          hasTextHighlight(result.title) ||
          (figure
            ? figure.table.headers.some(h => hasTextHighlight(h)) ||
              figure.table.rows.some(r => r.some(c => c !== null && hasTextHighlight(String(c))))
            : result.headers.some(h => hasTextHighlight(h)) ||
              result.rows.some(r => r.some(c => c !== null && hasTextHighlight(String(c)))));
        out.push({ ...exhibit, key: `c:${block.id}`, anchor: `x:${block.id}`, kind: 'caption', keepNext: true, before: 10, after: 3, xrefTargetId: block.id, ...textMeta(caption), render: () => <p className={css.tableCaption}>{rich(caption)}</p> });
        out.push({ ...exhibit, key: `t:${block.id}`, kind: 'table', keepNext: rows <= 7 && (noted || !!figure?.note), after: noted || !!figure?.note ? 2 : 8, split: rows > 7 ? 'rows' : undefined, xrefTargetId: block.id, continuationLabel: label?.label, hasHighlight: tableHasHighlight || undefined, render: ({ onPage }) => <div className={css.table} {...target(onPage)}><ResultTable result={result} figure={figure} wordColumns noteApart labels={labels} /></div> });
        if (figure?.note) out.push({ ...exhibit, key: `tn:${block.id}`, kind: 'small', keepNext: noted, after: noted ? 2 : 8, ...textMeta(figure.note), render: () => <p className={css.small}>{rich(figure!.note!)}</p> });
      }
    };

    // Anchor-aware inline exhibit weaving: map each exhibit block to the first prose paragraph in section.body
    // citing it via [[表:id]] / [[图:id]] / [[式:id]] or plain-text label (表 X-Y / 图 X-Y / 式（X-Y）).
    const anchoredByLine = new Map<number, number[]>();
    const anchoredIndices = new Set<number>();
    if (lines.length > 0 && blocks.length > 0) {
      const compactRef = (raw: string) => raw.replace(/\s+/gu, '').replace(/[－—]/gu, '-').replace(/\(/gu, '（').replace(/\)/gu, '）');
      const eligibleLineRefs: ({ tokenKeys: Set<string>; labelRefs: Set<string>; spaced: string } | null)[] = [];
      let scanHint = false;
      for (let i = 0; i < lines.length; i++) {
        const rawLine = lines[i];
        const trimmed = rawLine.trim();
        if (/写作提示】/u.test(rawLine)) scanHint = true;
        else if (scanHint && !trimmed) scanHint = false;
        const innerHeading = part === 'body' && rawLine.length <= 100 ? reportHeadingLevel(rawLine) : null;
        if (scanHint || !trimmed || innerHeading || /^【教学模拟数据[^】]*】$/u.test(trimmed)) {
          eligibleLineRefs.push(null);
          continue;
        }
        const tokenKeys = new Set<string>();
        for (const m of rawLine.matchAll(EXHIBIT_TOKEN_RE)) {
          const mappedKind = KIND_MAP[m[1]];
          if (mappedKind) tokenKeys.add(`${mappedKind}:${m[2].trim()}`);
        }
        const spaced = autospace(normalizeAcademicPunctuation(rawLine));
        const labelRefs = new Set<string>();
        for (const m of spaced.matchAll(ANCHOR_XREF_RE)) {
          labelRefs.add(compactRef(m[0]));
        }
        eligibleLineRefs.push({ tokenKeys, labelRefs, spaced });
      }

      for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
        const block = blocks[bIdx];
        if (isExhibitNote(blocks, bIdx)) continue;
        if (block.kind !== 'table' && block.kind !== 'chart' && block.kind !== 'formula') continue;
        const expectedKind = block.kind === 'chart' ? 'figure' : block.kind === 'table' ? 'table' : 'equation';
        const tokenKey = `${expectedKind}:${block.id}`;
        const label = blockLabel(labels, s.id, block.id);
        const refCompact = label ? compactRef(label.reference) : '';
        let anchorIdx = -1;
        for (let i = 0; i < eligibleLineRefs.length; i++) {
          const refs = eligibleLineRefs[i];
          if (!refs) continue;
          if (
            refs.tokenKeys.has(tokenKey) ||
            (refCompact && refs.labelRefs.has(refCompact)) ||
            (expectedKind === 'equation' && label && refs.spaced.includes(label.reference))
          ) {
            anchorIdx = i;
            break;
          }
        }
        if (anchorIdx >= 0) {
          const list = anchoredByLine.get(anchorIdx) ?? [];
          list.push(bIdx);
          anchoredIndices.add(bIdx);
          if (isExhibitNote(blocks, bIdx + 1)) {
            list.push(bIdx + 1);
            anchoredIndices.add(bIdx + 1);
          }
          anchoredByLine.set(anchorIdx, list);
        }
      }
    }

    const lastWritten = lines.findLastIndex(l => l.trim().length > 0);
    let hint = false;
    lines.forEach((line, i) => {
      const trimmedLine = line.trim();
      if (/^【教学模拟数据[^】]*】$/u.test(trimmedLine)) {
        if (simulatedMarkShown) return;
        simulatedMarkShown = true;
        out.push({
          ...base,
          key: `p:${s.id}:${i}`,
          kind: 'small',
          split: 'lines',
          render: () => <p className={css.small}>{autospace(normalizeAcademicPunctuation(trimmedLine))}</p>,
        });
        return;
      }
      if (/写作提示】/u.test(line)) hint = true;
      else if (hint && !line.trim()) hint = false;
      const inHint = hint;
      const isLastTypingLine = !!typing && i === lastWritten;
      const lineStyle = isLastTypingLine && typeof typing.lineRatio === 'number'
        ? { '--type-progress': `${Math.max(4, Math.min(98, Math.round(typing.lineRatio * 100)))}%` } as CSSProperties
        : undefined;
      const caret = (pageFlag: boolean) => pageFlag && isLastTypingLine ? (
        <span
          data-typing-caret="true"
          data-strike={typing.strikeTick !== undefined ? typing.strikeTick % 2 : undefined}
          className={css.caret}
          aria-hidden="true"
        />
      ) : null;
      const inner = part === 'body' && line.length <= 100 ? reportHeadingLevel(line) : null;
      if (inner) {
        out.push({
          ...base, key: `h:${s.id}:${i}`, anchor: `h:${s.id}:${i}`, kind: 'heading', keepNext: true,
          ...headingSpacing(inner),
          hasHighlight: hasTextHighlight(line) || undefined,
          render: ({ onPage: pFlag }) => (
            <p
              className={css[`h${Math.min(inner, 3)}`]}
              data-typing-line={pFlag && isLastTypingLine ? 'true' : undefined}
              data-returning={pFlag && isLastTypingLine && typing.returning ? 'true' : undefined}
              style={pFlag ? lineStyle : undefined}
            >
              {normalizeAcademicPunctuation(line)}{caret(pFlag)}
            </p>
          ),
        });
        return;
      }
      const keywords = (part === 'abstract' || /^关键词[:：]/u.test(line.trimStart())) ? /^(关键词[:：])\s*/u.exec(line.trimStart()) : null;
      out.push({
        ...base, key: `p:${s.id}:${i}`, kind: 'para', split: 'lines',
        ...textMeta(line),
        render: ({ onPage: pFlag }) => (
          <p
            className={`${part === 'references' ? css.flush : css.para} ${inHint ? css.hint : ''} ${line.trim() ? '' : css.blank}`}
            data-hint={inHint || undefined}
            data-typing-line={pFlag && isLastTypingLine ? 'true' : undefined}
            data-returning={pFlag && isLastTypingLine && typing.returning ? 'true' : undefined}
            style={pFlag ? lineStyle : undefined}
          >
            {keywords ? <><b className={css.keywords}>{keywords[1]}</b>{rich(line.trimStart().slice(keywords[0].length))}</> : line.trim() ? rich(line) : null}
            {caret(pFlag)}
          </p>
        ),
      });
      const anchored = anchoredByLine.get(i);
      if (anchored) {
        for (const bIdx of anchored) emitBlock(blocks[bIdx], bIdx);
      }
    });
    if (part === 'references') cited.order.forEach((ref, n) => {
      const citeNo = String(citations.get(ref.id) ?? n + 1);
      const formattedRef = unfinishedReference(ref) ? '' : formatReference(ref);
      out.push({
        ...base, key: `r:${s.id}:${ref.id}`, kind: 'ref', split: 'lines',
        citeTargetId: citeNo,
        hasHighlight: (formattedRef && hasTextHighlight(formattedRef)) || undefined,
        render: ({ onPage }) => <p className={css.ref} data-cite-target={onPage ? citeNo : undefined}><span className={css.refNo}>[{n + 1}]</span>{unfinishedReference(ref) ? <em className={css.unfinished}>尚未填写题名</em> : autospace(normalizeAcademicPunctuation(formattedRef))}</p>,
      });
    });

    blocks.forEach((block, index) => {
      if (!anchoredIndices.has(index)) emitBlock(block, index);
    });
    const notes = sectionNotes(used);
    if (notes) out.push({ ...base, advisor: exhibitOwner, key: `sn:${s.id}`, kind: 'note', ...textMeta(notes), render: () => <p className={css.note}>{rich(notes)}</p> });
    if (s.source) out.push({ ...base, key: `src:${s.id}`, kind: 'small', hasHighlight: hasTextHighlight(s.source) || undefined, render: () => <p className={css.small}>来源 / 说明：{autospace(normalizeAcademicPunctuation(s.source))}</p> });
    if (live.review?.sectionId === s.id) {
      const review = live.review;
      out.push({
        ...base, key: `rv:${s.id}`, kind: 'review', hasHighlight: true,
        render: ({ onPage }) => (
          <div className={css.review} data-step={review.step} role={onPage ? 'status' : undefined} aria-live={onPage ? 'polite' : undefined}>
            <b>{review.step === 'flag' ? '审阅批注' : review.step === 'rewrite' ? '正在修订' : '修订完成'}</b>
            <span>{richReview(review.reason)}</span>
            <p><del>{richReview(review.badPhrase)}</del>{review.step !== 'flag' && <> → <ins>{richReview(review.step === 'done' ? review.goodPhrase : review.typedGood, review.step !== 'done')}</ins></>}{onPage && review.step !== 'done' && <span data-typing-caret="true" className={css.caret} aria-hidden="true" />}</p>
          </div>
        ),
      });
    } else {
      const sectionDiff = live.diffs?.get(s.id);
      if (sectionDiff) {
        out.push({
          ...base,
          key: `df:${s.id}`,
          kind: 'review',
          hasHighlight: true,
          render: ctx => renderDiffCard(sectionDiff, ctx, live, richReview),
        });
      }
    }
    return out;
  };

  const cover = (isAppendix = false): Item => {
    const accent = figureInk(content);
    const sub = isAppendix ? (content.subtitle || '问卷量表、抽样参数与模型技术附录') : content.subtitle;
    const hasCoverArt = !!content.coverImage;
    const embeddedCoverTitle =
      hasCoverArt && (coverHasEmbeddedTitle(content.coverImage!) || /(?:封面技能|题名字形在图中|图文一体)/u.test(content.coverImage!.note));
    const displayTitle = content.title || '未命名研究';
    const edition = content.reportFormat?.edition?.trim() || '第十七届';
    const eyebrow = isAppendix
      ? `${edition}全国大学生市场调查与分析大赛 · 独立附录卷`
      : edition === '第十七届'
        ? DEFAULT_COVER_COMPETITION_NAME
        : `${edition}全国大学生市场调查与分析大赛`;
    const teamName = deriveBlindSafeTeamName(displayTitle);
    const editionYear = edition === '第十六届' ? '2025 年' : '2026 年';
    const scopeParts = [
      content.reportFormat?.group?.trim(),
      content.reportFormat?.region?.trim(),
    ].filter(Boolean);
    const teamDateLine = scopeParts.length
      ? `参赛团队：${teamName} · ${scopeParts.join(' · ')} · ${editionYear}`
      : `参赛团队：${teamName} · ${isAppendix ? '附录卷' : '正文卷'} · ${editionYear}`;
    return {
      key: isAppendix ? 'a:cover' : 'cover',
      kind: 'cover',
      style: 'cover',
      breakBefore: true,
      render: () => embeddedCoverTitle ? <div /> : hasCoverArt ? (
        <div className={css.cover} data-has-art="true" style={{ '--cover-accent': accent } as CSSProperties}>
          <div className={css.coverArtScrim}>
            <div className={css.coverTop}>
              <span className={css.coverRule} aria-hidden="true" />
              <p className={css.coverEyebrow}>{autospace(normalizeAcademicPunctuation(eyebrow))}</p>
            </div>
            <div className={css.coverCenter}>
              <p className={css.coverTitle}>{autospace(normalizeAcademicPunctuation(displayTitle))}</p>
              {sub && <p className={css.coverSubtitle}>{autospace(normalizeAcademicPunctuation(sub))}</p>}
              <span className={css.coverDivider} aria-hidden="true" />
            </div>
          </div>
          <p className={css.coverArtPill}>{autospace(normalizeAcademicPunctuation(teamDateLine))}</p>
        </div>
      ) : (
        <div className={css.cover} style={{ '--cover-accent': accent } as CSSProperties}>
          <div className={css.coverTop}>
            <span className={css.coverRule} aria-hidden="true" />
            <p className={css.coverEyebrow}>{autospace(normalizeAcademicPunctuation(eyebrow))}</p>
          </div>
          <div className={css.coverCenter}>
            <p className={css.coverTitle}>{autospace(normalizeAcademicPunctuation(displayTitle))}</p>
            {sub && <p className={css.coverSubtitle}>{autospace(normalizeAcademicPunctuation(sub))}</p>}
            <span className={css.coverDivider} aria-hidden="true" />
          </div>
          <p className={css.coverArtPill}>{autospace(normalizeAcademicPunctuation(teamDateLine))}</p>
        </div>
      ),
    };
  };
  if (options.includeCover) items.push(cover());
  let bodyStarted = false;
  for (const s of main) {
    const part = reportPart(s.title), preliminary = part === 'abstract' && !bodyStarted;
    if (!preliminary) mainToc();
    const style: PageStyle = preliminary ? 'front' : 'body';
    const breakBefore = preliminary || !(part === 'body' && bodyStarted);
    const flow = sectionFlow(s, style);
    if (!options.includeCover && !items.length) flow.unshift({ key: 'title', kind: 'title', style, sectionId: s.id, render: () => <p className={css.title}>{autospace(normalizeAcademicPunctuation(content.title || '未命名研究'))}</p> });
    flow[0].breakBefore = breakBefore;
    items.push(...flow);
    if (!preliminary) bodyStarted = true;
  }
  if (!bodyStarted) mainToc();
  if (live.diffs?.size) {
    const presentIds = new Set(content.report.map(s => s.id));
    for (const diff of live.diffs.values()) {
      if (presentIds.has(diff.sectionId)) continue;
      items.push({
        key: `df:orphan:${diff.sectionId}`,
        kind: 'review',
        style: 'body',
        sectionId: diff.sectionId,
        render: ctx => renderDiffCard(diff, ctx, live, richReview),
      });
    }
  }
  // The appendix as Word exports it on its own: a cover, its contents, then each appendix on a new page from page 1.
  if (appendix.length) {
    const from = items.length;
    if (options.includeCover) items.push(cover(true));
    toc(listingOf(appendix), 'a:');
    for (const s of appendix) {
      const flow = sectionFlow(s, 'body');
      flow[0].breakBefore = true;
      items.push(...flow);
    }
    for (let k = from; k < items.length; k++) items[k] = { ...items[k], doc: 'appendix' };
  }
  return withGaps(items);
}

/** A measurement and the boxes it measured: pages always draw the boxes their breaks were found for. */
type Layout = { items: Item[]; tops: number[]; heights: number[]; pages: PageSlice[] };
const sameLayout = (a: Layout | null, b: Layout) => !!a && a.items === b.items && a.pages.length === b.pages.length && a.tops.length === b.tops.length
  && a.pages.every((p, i) => Math.abs(p.start - b.pages[i].start) < 0.5 && Math.abs(p.end - b.pages[i].end) < 0.5 && p.first === b.pages[i].first && p.last === b.pages[i].last)
  && a.tops.every((t, i) => Math.abs(t - b.tops[i]) < 0.5 && Math.abs(a.heights[i] - b.heights[i]) < 0.5);

/**
 * Where a paragraph's lines end, from its box's top: the midpoint between one line's ink and the next line's. Only the
 * visible text is read: a range over the box would also return the paragraph's own block rectangle, one "line" as tall
 * as the paragraph, and a paragraph read as one line could never end a page.
 */
function lineBreaks(el: HTMLElement): number[] {
  const box = el.getBoundingClientRect();
  const range = document.createRange();
  const rects: DOMRect[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    // A formula's hidden MathML copy (for screen readers) is laid out in a math font whose line box spans several
    // lines of text; read as text it would merge those lines into one.
    if (node.parentElement?.closest('.katex-mathml, math')) continue;
    range.selectNodeContents(node);
    rects.push(...Array.from(range.getClientRects()));
  }
  const lines: { top: number; bottom: number }[] = [];
  for (const r of rects.filter(r => r.width > 0.5 && r.height > 0.5).sort((a, b) => a.top - b.top)) {
    const line = lines.find(l => r.top < l.bottom - 1 && r.bottom > l.top + 1);
    if (line) { line.top = Math.min(line.top, r.top); line.bottom = Math.max(line.bottom, r.bottom); }
    else lines.push({ top: r.top, bottom: r.bottom });
  }
  lines.sort((a, b) => a.top - b.top);
  return lineSplits(lines.map((l, k) => (k + 1 < lines.length ? (l.bottom + lines[k + 1].top) / 2 : box.bottom) - box.top));
}
/**
 * What a paragraph's line spacing adds below its last line's text, which Word lets hang past the page's last line. An
 * empty paragraph's line is the Latin font's (1.15 em), a line with Chinese text 1.296 em.
 */
function lineTail(el: HTMLElement): number {
  const p = el.firstElementChild;
  if (!(p instanceof HTMLParagraphElement)) return 0;
  const style = getComputedStyle(p), line = parseFloat(style.lineHeight), size = parseFloat(style.fontSize);
  const single = p.textContent?.trim() ? WORD_SINGLE : WORD_LATIN_SINGLE;
  return Number.isFinite(line) && Number.isFinite(size) ? Math.max(0, line - size * single) : 0;
}
/** Where a long table may end a page: after any body row but the last, the header staying with the first row. */
function rowBreaks(el: HTMLElement): number[] {
  const top = el.getBoundingClientRect().top;
  const rows = Array.from(el.querySelectorAll('tbody tr')).map(tr => tr.getBoundingClientRect().bottom - top);
  return rows.slice(0, -1);
}

const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5];
const subscribeNever = () => () => undefined;
/** The space between two pages on screen, in CSS pixels at full size. */
const PAGE_GAP = 18;

export type PageAdvisorSegment = {
  advisor: string;
  sectionId?: string;
  y0: number;
  y1: number;
  head: boolean;
  pending: boolean;
};

export type WorkTelemetry = {
  lineRatio?: number;
  strikeTick?: number;
  returning?: boolean;
  activePhrase: string;
};

const EMPTY_ADVISOR_SEGMENTS: readonly PageAdvisorSegment[] = Object.freeze([]);

export type PaperFlowItem = Item;
export { buildFlow as buildPaperFlow };

export type PaperPageSheetProps = {
  pageIndex: number;
  sliceStart: number;
  sliceEnd: number;
  firstTop: number;
  pageItems: readonly Item[];
  pageStyle: PageStyle;
  folioLabel: string;
  runningHeader?: string;
  isActivePage: boolean;
  hasHighlight: boolean;
  coverSrc: string;
  coverAlt: string;
  frameSrc: string;
  watermarkText: string | null;
  workState: ReportWorkState | null;
  workTop: number | null;
  workTelemetry?: WorkTelemetry;
  pageActiveSectionId: string | null;
  pageScanSectionId: string | null;
  pageNoteSummary: string;
  openNoteCounts: ReadonlyMap<string, number>;
  segments: readonly PageAdvisorSegment[];
  focus: string | null;
  writingSection: string | null;
  writingAdvisor: string | null;
  writingActive: boolean;
  pageCtx: RenderCtx;
  hasOnPick: boolean;
  onPickSection?: (sectionId: string) => void;
};

export function arePaperPageSheetPropsEqual(
  prev: PaperPageSheetProps,
  next: PaperPageSheetProps,
): boolean {
  if (
    prev.pageIndex !== next.pageIndex ||
    Math.abs(prev.sliceStart - next.sliceStart) >= 0.5 ||
    Math.abs(prev.sliceEnd - next.sliceEnd) >= 0.5 ||
    Math.abs(prev.firstTop - next.firstTop) >= 0.5 ||
    prev.pageItems !== next.pageItems ||
    prev.pageStyle !== next.pageStyle ||
    prev.folioLabel !== next.folioLabel ||
    prev.runningHeader !== next.runningHeader ||
    prev.isActivePage !== next.isActivePage ||
    prev.hasHighlight !== next.hasHighlight ||
    prev.coverSrc !== next.coverSrc ||
    prev.coverAlt !== next.coverAlt ||
    prev.frameSrc !== next.frameSrc ||
    prev.watermarkText !== next.watermarkText ||
    prev.workState !== next.workState ||
    prev.workTop !== next.workTop ||
    prev.workTelemetry !== next.workTelemetry ||
    prev.pageActiveSectionId !== next.pageActiveSectionId ||
    prev.pageScanSectionId !== next.pageScanSectionId ||
    prev.pageNoteSummary !== next.pageNoteSummary ||
    prev.focus !== next.focus ||
    prev.pageCtx !== next.pageCtx ||
    prev.hasOnPick !== next.hasOnPick
  ) {
    return false;
  }
  if (prev.segments !== next.segments) return false;
  if (next.segments.length > 0) {
    if (prev.writingActive !== next.writingActive) return false;
    const prevHasLiveSeg = next.segments.some(
      seg => seg.sectionId === prev.writingSection && seg.advisor === prev.writingAdvisor,
    );
    const nextHasLiveSeg = next.segments.some(
      seg => seg.sectionId === next.writingSection && seg.advisor === next.writingAdvisor,
    );
    if (prevHasLiveSeg || nextHasLiveSeg) {
      if (prev.writingSection !== next.writingSection || prev.writingAdvisor !== next.writingAdvisor) {
        return false;
      }
    }
  }
  return true;
}

export const PaperPageSheet = memo(function PaperPageSheet({
  pageIndex,
  sliceStart,
  sliceEnd,
  firstTop,
  pageItems,
  pageStyle,
  folioLabel,
  runningHeader,
  isActivePage,
  hasHighlight,
  coverSrc,
  coverAlt,
  frameSrc,
  watermarkText,
  workState,
  workTop,
  workTelemetry,
  pageActiveSectionId,
  pageScanSectionId,
  openNoteCounts,
  segments,
  focus,
  writingSection,
  writingAdvisor,
  writingActive,
  pageCtx,
  hasOnPick,
  onPickSection,
}: PaperPageSheetProps) {
  const shift = sliceStart - firstTop;
  const firstItem = pageItems[0];
  const firstItemLeadPx = firstItem ? (firstItem.gap ?? 0) * (96 / 72) : 0;
  const isTableContinuation = firstItem?.kind === 'table' && shift > firstItemLeadPx + 2;
  const continuationCue = isTableContinuation
    ? (firstItem.continuationLabel ? `续${firstItem.continuationLabel}` : '续表')
    : '';
  return (
    <article
      className={css.page}
      data-page-style={pageStyle}
      data-page-index={pageIndex + 1}
      data-active-page={isActivePage ? 'true' : undefined}
      data-has-highlight={hasHighlight ? 'true' : undefined}
      aria-label={folioLabel ? `第 ${folioLabel} 页` : '封面'}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the draft's own data URL; an image optimizer cannot serve it. */}
      {coverSrc && <img className={css.pageArt} src={coverSrc} alt={coverAlt} draggable={false} />}
      {/* eslint-disable-next-line @next/next/no-img-element -- the draft's own data URL; an image optimizer cannot serve it. */}
      {frameSrc && <img className={css.pageArt} src={frameSrc} alt="" aria-hidden="true" draggable={false} />}
      {pageStyle === 'body' && runningHeader && (
        <div className={css.runningHeader} aria-hidden="true">
          {runningHeader}
        </div>
      )}
      {isTableContinuation && (
        <div className={css.tableContinuationCue} aria-hidden="true">
          {continuationCue}
        </div>
      )}
      {watermarkText && (
        <div className={css.watermark} data-screen-only="true" aria-hidden="true">
          <span>{watermarkText}</span>
          <span>{watermarkText}</span>
        </div>
      )}
      {workState && workTop !== null && (
        <aside
          className={css.workOverlay}
          data-screen-only="true"
          aria-label="报告生成状态"
          style={{ top: `calc(${PAGE.topMm}mm + ${workTop}px)` }}
        >
          <ReportWorkstation state={workState} telemetry={workTelemetry} compact />
        </aside>
      )}
      <div
        className={`${css.flow} ${css.body}`}
        data-table-continuation={isTableContinuation ? 'true' : undefined}
        style={{ height: sliceEnd - sliceStart }}
      >
        <div className={css.slice} style={{ transform: `translateY(${-shift}px)` }}>
          {pageItems.map(item => {
            const cls = `${css.box} ${item.sectionId && item.sectionId === pageActiveSectionId ? css.active : ''} ${item.sectionId && item.sectionId === pageScanSectionId ? css.scan : ''}`;
            const noteCount = item.kind === 'heading' && item.sectionId ? (openNoteCounts.get(item.sectionId) ?? 0) : 0;
            return (
              <div
                key={item.key}
                className={cls}
                style={item.gap ? { paddingTop: `${item.gap}pt` } : undefined}
                data-report-section={item.sectionId ?? undefined}
                data-advisor={item.advisor ?? undefined}
                data-dim={focus && item.advisor !== focus ? 'true' : undefined}
                onClick={hasOnPick && onPickSection && item.sectionId && item.kind !== 'entry' ? () => onPickSection(item.sectionId!) : undefined}
              >
                {item.render(pageCtx)}
                {noteCount > 0 && (
                  <span className={css.noteBadge} data-screen-only="true">{noteCount} 条批注</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {segments.map((seg, i) => {
        const advisor = ADVISORS.find(a => a.id === seg.advisor)!;
        const live = writingSection === seg.sectionId && seg.advisor === writingAdvisor;
        return (
          <div
            key={i}
            className={css.mark}
            style={{ '--tone': ADVISOR_TONES[seg.advisor], top: `calc(${PAGE.topMm}mm + ${seg.y0}px)`, height: seg.y1 - seg.y0 } as CSSProperties}
            data-live={live || undefined}
            data-dim={focus && focus !== seg.advisor ? 'true' : undefined}
            aria-hidden="true"
          >
            {seg.head && (
              <span className={css.markTag} data-pending={seg.pending || undefined}>
                <i>{advisor.glyph}</i>
                {live ? '撰写中' : seg.pending ? (writingActive ? '排队撰写' : '待撰写') : advisor.name.replace(/顾问$/u, '')}
              </span>
            )}
          </div>
        );
      })}
      {folioLabel && <div className={css.folio}>{folioLabel}</div>}
    </article>
  );
}, arePaperPageSheetPropsEqual);

export type PaperPagesProps = {
  content: EditorContent;
  label: string;
  docFormat: 'latex' | 'word';
  activeSectionId?: string | null;
  writingActive?: boolean;
  workState?: ReportWorkState | null;
  typingState?: LiveTypingState | null;
  reviewState?: LiveReviewState | null;
  formatScanSectionId?: string | null;
  activeCatalogKey?: string | null;
  onPick?: (sectionId: string) => void;
  onCatalogHover?: (attr: 'xref' | 'cite', id: string) => void;
  onCatalogClick?: (attr: 'xref' | 'cite', id: string) => void;
  sectionDiffs?: readonly PaperSectionDiff[];
  onToggleDiffLock?: (sectionId: string) => void;
  onApplyRevisionDiff?: () => void;
  onKeepRevisionDiff?: () => void;
  highlightTerms?: readonly string[];
  annotations?: readonly PaperAnnotation[];
  onSelectionAction?: (selection: PaperSelectionAction) => void;
  watermarkText?: string | null;
};

/**
 * The report on A4 pages in the competition layout, page-numbered as the Word export prints them. The pages scale to
 * the space they have; their content does not change with the scale. Advisors' shares are marked in the margin, on
 * screen only, and can be hidden to see the bare page.
 */
const PaperPages = memo(function PaperPages({
  content, label, docFormat, activeSectionId = null, writingActive = false, typingState = null, reviewState = null,
  formatScanSectionId = null, activeCatalogKey = null, onPick, onCatalogHover, onCatalogClick,
  workState = null,
  sectionDiffs,
  onToggleDiffLock,
  onApplyRevisionDiff,
  onKeepRevisionDiff,
  highlightTerms,
  annotations,
  onSelectionAction,
  watermarkText = null,
}: PaperPagesProps) {
  const handlersRef = useRef<{
    onPick?: (sectionId: string) => void;
    onCatalogHover?: (attr: 'xref' | 'cite', id: string) => void;
    onCatalogClick?: (attr: 'xref' | 'cite', id: string) => void;
    onToggleDiffLock?: (sectionId: string) => void;
    onApplyRevisionDiff?: () => void;
    onKeepRevisionDiff?: () => void;
  }>({});
  useLayoutEffect(() => {
    handlersRef.current = {
      onPick,
      onCatalogHover,
      onCatalogClick,
      onToggleDiffLock,
      onApplyRevisionDiff,
      onKeepRevisionDiff,
    };
  });
  const stableOnPick = useCallback((sectionId: string) => {
    handlersRef.current.onPick?.(sectionId);
  }, []);
  const stableCatalogHover = useCallback((attr: 'xref' | 'cite', id: string) => {
    handlersRef.current.onCatalogHover?.(attr, id);
  }, []);
  const stableCatalogClick = useCallback((attr: 'xref' | 'cite', id: string) => {
    handlersRef.current.onCatalogClick?.(attr, id);
  }, []);
  const stableToggleDiffLock = useCallback((sectionId: string) => {
    handlersRef.current.onToggleDiffLock?.(sectionId);
  }, []);
  const stableApplyRevisionDiff = useCallback(() => {
    handlersRef.current.onApplyRevisionDiff?.();
  }, []);
  const stableKeepRevisionDiff = useCallback(() => {
    handlersRef.current.onKeepRevisionDiff?.();
  }, []);

  const diffMap = useMemo(() => {
    if (!sectionDiffs?.length) return undefined;
    return new Map(sectionDiffs.map(item => [item.sectionId, item]));
  }, [sectionDiffs]);
  const diffSectionIds = useMemo(() => {
    if (!diffMap?.size) return undefined;
    return new Set(diffMap.keys());
  }, [diffMap]);
  const highlightSignature = useMemo(() => {
    const out: string[] = [];
    for (const term of highlightTerms ?? []) {
      const clean = term.trim();
      if (clean.length >= 2 && !out.includes(clean)) out.push(clean);
    }
    for (const note of annotations ?? []) {
      if (note.status !== 'open') continue;
      const snippet = note.quote.trim().slice(0, 48);
      if (snippet.length >= 4 && !out.includes(snippet)) out.push(snippet);
    }
    return out.join('\u0001');
  }, [highlightTerms, annotations]);
  const combinedHighlights = useMemo(
    () => (highlightSignature ? highlightSignature.split('\u0001') : []),
    [highlightSignature],
  );
  const hasOnPick = !!onPick;
  const hasToggleDiffLock = !!onToggleDiffLock;
  const hasApplyRevisionDiff = !!onApplyRevisionDiff;
  const hasKeepRevisionDiff = !!onKeepRevisionDiff;
  const items = useMemo(
    () => buildFlow(content, {
      typing: typingState,
      review: reviewState,
      writingActive,
      highlightTerms: combinedHighlights,
      diffs: diffMap,
      hasToggleDiffLock,
      hasApplyRevisionDiff,
      hasKeepRevisionDiff,
    }),
    [content, typingState, reviewState, writingActive, combinedHighlights, diffMap, hasToggleDiffLock, hasApplyRevisionDiff, hasKeepRevisionDiff],
  );
  const indent = (content.reportFormat?.options ?? DEFAULT_REPORT_OPTIONS).firstLineChars === 2 ? '24pt' : '0pt';

  // The measured copy lives outside the report container, so a lookup in the report never finds it.
  const mounted = useSyncExternalStore(subscribeNever, () => true, () => false);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [remeasure, setRemeasure] = useState(0);
  const indentKey = indent;
  useLayoutEffect(() => {
    const root = measureRef.current;
    if (!root) return;
    const boxes = Array.from(root.children) as HTMLElement[];
    if (boxes.length !== items.length) return;
    const origin = root.getBoundingClientRect().top;
    const tops: number[] = [], heights: number[] = [];
    for (const el of boxes) { const r = el.getBoundingClientRect(); tops.push(r.top - origin); heights.push(r.height); }
    const flow: FlowBox[] = items.map((item, k) => ({
      top: tops[k], height: heights[k], breakBefore: !!item.breakBefore, keepNext: !!item.keepNext, hardBreak: !!item.hardBreak,
      lead: (item.gap ?? 0) * (96 / 72), tail: lineTail(boxes[k]),
      splits: item.split ? () => (item.split === 'rows' ? rowBreaks(boxes[k]) : lineBreaks(boxes[k])) : undefined,
    }));
    const next = { items, tops, heights, pages: paginate(flow, PAGE.contentHeight) };
    setLayout(prev => (sameLayout(prev, next) ? prev : next));
  }, [items, remeasure, indentKey, mounted]);
  // Figures arrive after their first paint and fonts can load late: either changes the flow's height, so measure again.
  useEffect(() => {
    const root = measureRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setRemeasure(n => n + 1));
    observer.observe(root);
    document.fonts?.ready.then(() => setRemeasure(n => n + 1)).catch(() => undefined);
    return () => observer.disconnect();
  }, [mounted]);

  // Page numbers: none on the cover, Roman in the front matter, Arabic from the body's first page; the appendix restarts.
  const shown = layout?.items ?? [];
  const folios = useMemo(() => {
    if (!layout) return [];
    const counts = new Map<string, number>();
    return layout.pages.map(p => {
      const item = layout.items[p.first], style = item?.style ?? 'body', key = `${item?.doc ?? 'main'}:${style}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return folio(style, counts.get(key)!);
    });
  }, [layout]);
  const anchorPages = useMemo(() => {
    const map = new Map<string, string>();
    if (layout) layout.items.forEach((item, k) => {
      if (!item.anchor) return;
      // The first page that ends below the box's top holds its first line. (A page that opens with the box after a
      // break starts below the box's top, where its dropped space before would have been.)
      const at = layout.pages.findIndex(p => layout.tops[k] < p.end - 0.5);
      if (at >= 0) map.set(item.anchor, folios[at]);
    });
    return map;
  }, [layout, folios]);

  const sharedDiffActions = useMemo<DiffActions>(
    () => ({
      onToggleDiffLock: stableToggleDiffLock,
      onApplyRevisionDiff: stableApplyRevisionDiff,
      onKeepRevisionDiff: stableKeepRevisionDiff,
    }),
    [stableToggleDiffLock, stableApplyRevisionDiff, stableKeepRevisionDiff],
  );
  const bodyPageCtx = useMemo<RenderCtx>(
    () => ({
      onPage: true,
      folioOf: anchor => anchorPages.get(anchor) ?? '',
      catalog: { activeKey: null, onHover: stableCatalogHover, onClick: stableCatalogClick, onPick: stableOnPick },
      diffActions: sharedDiffActions,
    }),
    [anchorPages, stableCatalogHover, stableCatalogClick, stableOnPick, sharedDiffActions],
  );
  const directoryPageCtx = useMemo<RenderCtx>(
    () => ({
      onPage: true,
      folioOf: anchor => anchorPages.get(anchor) ?? '',
      catalog: { activeKey: activeCatalogKey, onHover: stableCatalogHover, onClick: stableCatalogClick, onPick: stableOnPick },
      diffActions: sharedDiffActions,
    }),
    [anchorPages, activeCatalogKey, stableCatalogHover, stableCatalogClick, stableOnPick, sharedDiffActions],
  );

  const pageDescriptors = useMemo(() => {
    if (!layout) return [];
    return layout.pages.map(p => {
      const pageItems = layout.items.slice(p.first, p.last + 1);
      const firstItem = pageItems[0];
      const pageStyle: PageStyle = firstItem?.style ?? 'body';
      const pageArea: 'body' | 'cover' | 'appendix' =
        pageStyle === 'cover' ? 'cover' : firstItem?.doc === 'appendix' ? 'appendix' : 'body';
      const sectionIds = new Set<string>();
      const headingSectionIds: string[] = [];
      let hasDirectoryEntry = false;
      for (const it of pageItems) {
        if (it.sectionId) sectionIds.add(it.sectionId);
        if (it.kind === 'heading' && it.sectionId && !headingSectionIds.includes(it.sectionId)) {
          headingSectionIds.push(it.sectionId);
        }
        if (it.kind === 'entry') hasDirectoryEntry = true;
      }
      return {
        slice: p,
        firstTop: layout.tops[p.first],
        pageItems,
        pageStyle,
        pageArea,
        sectionIds,
        headingSectionIds,
        hasDirectoryEntry,
      };
    });
  }, [layout]);

  const viewerRef = useRef<HTMLDivElement | null>(null);
  const [zoomChoice, setZoomChoice] = useState<'fit' | number>('fit');
  const [fit, setFit] = useState(1);
  useEffect(() => {
    const el = viewerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setFit(Math.max(0.35, Math.min(1.5, (entry.contentRect.width - 16) / PAGE.width))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const zoom = zoomChoice === 'fit' ? fit : zoomChoice;
  // The apparatus is a sibling of the measured flow. It can only occupy verified
  // empty space below all page content; narrow/full pages use a separate dock.
  const workPlacement = useMemo(() => {
    if (!workState || !layout || zoom < 0.72 || !activeSectionId) return null;
    const item = layout.items.findIndex(item => item.sectionId === activeSectionId);
    const page = item < 0 ? -1 : layout.pages.findIndex(page => layout.tops[item] < page.end - 0.5);
    return page < 0 ? null : reportWorkPlacement(layout.pages, layout.tops, layout.heights,
      layout.items.map(item => item.style), PAGE.contentHeight, 260, page);
  }, [workState, layout, zoom, activeSectionId]);
  const step = (by: 1 | -1) => {
    const now = zoom, list = by > 0 ? ZOOMS.filter(z => z > now + 0.001) : ZOOMS.filter(z => z < now - 0.001).reverse();
    if (list.length) setZoomChoice(list[0]);
  };

  const workTelemetry = useMemo<WorkTelemetry | undefined>(() => {
    if (!typingState && !reviewState) return undefined;
    if (reviewState && reviewState.step !== 'done') {
      const typedLen = reviewState.typedGood.length;
      const totalLen = Math.max(1, reviewState.goodPhrase.length);
      return {
        lineRatio: Math.min(0.96, 0.08 + (typedLen / totalLen) * 0.88),
        strikeTick: typedLen,
        returning: false,
        activePhrase: reviewState.typedGood || reviewState.badPhrase,
      };
    }
    if (!typingState) return undefined;
    const activeLine = typingState.visibleBody.split('\n').findLast(l => l.trim().length > 0)?.trim() ?? '';
    return {
      lineRatio: typingState.lineRatio,
      strikeTick: typingState.strikeTick,
      returning: typingState.returning,
      activePhrase: activeLine.slice(-24),
    };
  }, [typingState, reviewState]);

  const [marks, setMarks] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [selectionMenu, setSelectionMenu] = useState<{ sectionId: string; text: string; top: number; left: number } | null>(null);
  const handlePaperMouseUp = () => {
    if (!onSelectionAction) return;
    const sel = window.getSelection();
    const text = sel?.toString().trim() ?? '';
    if (!sel || sel.isCollapsed || text.length < 4 || text.length > 500 || !viewerRef.current) {
      setSelectionMenu(null);
      return;
    }
    const anchorEl = sel.anchorNode instanceof HTMLElement ? sel.anchorNode : sel.anchorNode?.parentElement;
    const sectionEl = anchorEl?.closest<HTMLElement>('[data-report-section]');
    const sectionId = sectionEl?.dataset.reportSection;
    if (!sectionId) {
      setSelectionMenu(null);
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const host = viewerRef.current.getBoundingClientRect();
    setSelectionMenu({
      sectionId,
      text,
      top: Math.max(8, rect.top - host.top - 42),
      left: Math.max(16, Math.min(host.width - 360, rect.left - host.left + rect.width / 2 - 170)),
    });
  };
  const openNoteCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of annotations ?? []) {
      if (note.status === 'open') counts.set(note.sectionId, (counts.get(note.sectionId) ?? 0) + 1);
    }
    return counts;
  }, [annotations]);
  const advisorSegmentsByPage = useMemo<readonly (readonly PageAdvisorSegment[])[]>(() => {
    if (!layout) return [];
    if (!marks) return layout.pages.map(() => EMPTY_ADVISOR_SEGMENTS);
    return layout.pages.map(p => {
      const segments: PageAdvisorSegment[] = [];
      for (let k = p.first; k <= p.last; k++) {
        const item = layout.items[k];
        if (!item?.advisor) continue;
        const y0 = Math.max(layout.tops[k], p.start) - p.start;
        const y1 = Math.min(layout.tops[k] + layout.heights[k], p.end) - p.start;
        if (y1 - y0 < 1) continue;
        const prev = segments[segments.length - 1];
        if (prev && prev.advisor === item.advisor && prev.sectionId === item.sectionId && y0 - prev.y1 < 30) {
          prev.y1 = y1;
        } else {
          segments.push({
            advisor: item.advisor,
            sectionId: item.sectionId,
            y0,
            y1,
            pending: !!item.pending,
            head:
              item.kind === 'heading' ||
              item.kind === 'special' ||
              item.kind === 'figure' ||
              (item.kind === 'caption' && !segments.some(s => s.sectionId === item.sectionId && s.advisor === item.advisor)),
          });
        }
      }
      return segments.length > 0 ? segments : EMPTY_ADVISOR_SEGMENTS;
    });
  }, [layout, marks]);
  const writingSection = typingState?.sectionId ?? (writingActive ? activeSectionId : null);
  const writingAdvisor = writingSection ? items.find(i => i.sectionId === writingSection && i.kind !== 'figure' && i.kind !== 'table' && i.kind !== 'caption')?.advisor ?? null : null;
  const shares = useMemo(() => {
    const count = new Map<string, Set<string>>();
    for (const item of items) if (item.advisor && item.sectionId) {
      const key = item.kind === 'figure' || item.kind === 'table' ? `${item.key}` : item.sectionId;
      count.set(item.advisor, (count.get(item.advisor) ?? new Set()).add(key));
    }
    return count;
  }, [items]);

  const coverSrc = useMemo(() => (content.coverImage ? pageArtDataUrl(content.coverImage) : ''), [content.coverImage]);
  const runningHeaderText = useMemo(() => {
    const clean = autospace(normalizeAcademicPunctuation((content.title || '').trim()));
    if (!clean) return '';
    return clean.length > 38 ? `${clean.slice(0, 38)}…` : clean;
  }, [content.title]);
  const coverAlt = useMemo(
    () =>
      content.subtitle
        ? `${normalizeAcademicPunctuation(content.title)}（${normalizeAcademicPunctuation(content.subtitle)}）封面`
        : `${normalizeAcademicPunctuation(content.title)}封面`,
    [content.title, content.subtitle],
  );
  const frameSrc = useMemo(() => {
    if (content.frameImage) return pageArtDataUrl(content.frameImage);
    const frame = content.reportFrame;
    if (!frame || frame.layout === 'none' || frame.status === 'concept') return '';
    try {
      return `data:image/svg+xml;utf8,${encodeURIComponent(frameSVG(frame))}`;
    } catch {
      return '';
    }
  }, [content.frameImage, content.reportFrame]);
  const framed = Math.max(1, layout?.pages.length ?? 1) * (PAGE.height + PAGE_GAP) - PAGE_GAP;
  const mainPages = layout ? layout.pages.filter(p => shown[p.first]?.doc !== 'appendix').length : 0;
  const appendixPages = layout ? layout.pages.length - mainPages : 0;
  const over = mainPages > MAIN_PAGE_LIMIT;

  // The contents are measured with the page numbers they will print: a number one digit wider can wrap a line. The
  // numbers come from the body's pages, which the contents' own length never moves, so a second pass settles them.
  const measureCtx = useMemo<RenderCtx>(() => ({ ...MEASURE, folioOf: anchor => anchorPages.get(anchor) || '00' }), [anchorPages]);
  const measurer = mounted ? createPortal(
    <div ref={measureRef} className={`${css.flow} ${css.measure}`} style={{ '--indent': indent } as CSSProperties} aria-hidden="true">
      {items.map(item => <div key={item.key} className={css.box} style={item.gap ? { paddingTop: `${item.gap}pt` } : undefined}>{item.render(measureCtx)}</div>)}
    </div>,
    document.body,
  ) : null;

  return (
    <div ref={viewerRef} className={css.viewer} data-doc-format={docFormat} role="document" aria-label={label}>
      <div className={css.dock} data-expanded={marks || undefined} role="toolbar" aria-label="顾问审阅与版面缩放">
        {marks && ADVISORS.map(a => {
          const n = shares.get(a.id)?.size ?? 0;
          return (
            <button
              key={a.id}
              type="button"
              className={css.plugin}
              style={{ '--tone': ADVISOR_TONES[a.id] } as CSSProperties}
              data-active={writingAdvisor === a.id || undefined}
              aria-pressed={focus === a.id}
              title={`${a.name}\n${a.line}`}
              onClick={() => setFocus(f => (f === a.id ? null : a.id))}
            >
              <i aria-hidden="true">{a.glyph}</i>
              <span>{a.name.replace(/顾问$/u, '')}</span>
              {(writingAdvisor === a.id || n > 0) && (
                <small>{writingAdvisor === a.id ? '撰写中' : `${n} 处`}</small>
              )}
            </button>
          );
        })}
        {marks && <span className={css.dockGap} />}
        <div className={css.status} data-over={over || undefined}>
          <span>{docFormat === 'word' ? 'Word' : '学术排版'} · {mainPages}{over ? ` > ${MAIN_PAGE_LIMIT}` : `/${MAIN_PAGE_LIMIT}`} 页{appendixPages ? ` +${appendixPages}` : ''}</span>
          <span className={css.zoom}>
            <button type="button" onClick={() => step(-1)} aria-label="缩小页面比例">−</button>
            <button type="button" onClick={() => setZoomChoice('fit')} aria-pressed={zoomChoice === 'fit'} aria-label={`适合页面宽度（当前 ${Math.round(zoom * 100)}%）`} title="适合宽度">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => step(1)} aria-label="放大页面比例">+</button>
          </span>
        </div>
        <label className={css.markToggle}>
          <input
            type="checkbox"
            aria-label="显示顾问写作分工标记"
            checked={marks}
            onChange={e => {
              const next = e.target.checked;
              setMarks(next);
              if (!next) setFocus(null);
            }}
          />
          分工
        </label>
      </div>

      {workState && !workPlacement && <aside className={css.workDock} data-screen-only="true" aria-label="报告生成状态">
        <ReportWorkstation state={workState} telemetry={workTelemetry} compact />
      </aside>}

      {/* Pages are laid out at their true size and only drawn smaller or larger: a transform never re-flows the text, so
          each page shows exactly what was measured; the frame takes the scaled size so the scroll extent is right. */}
      {selectionMenu && onSelectionAction && (
        <div className={css.selBar} role="toolbar" aria-label="选中文本操作" style={{ top: selectionMenu.top, left: selectionMenu.left }}>
          <button type="button" aria-label="对选中文本添加标红批注" onClick={() => { onSelectionAction({ sectionId: selectionMenu.sectionId, text: selectionMenu.text, action: 'annotate' }); setSelectionMenu(null); window.getSelection()?.removeAllRanges(); }}>
            <PaperSelectionGlyph kind="annotate" />
            <span>标红批注</span>
          </button>
          <button type="button" aria-label="按想法重写选中段落" onClick={() => { onSelectionAction({ sectionId: selectionMenu.sectionId, text: selectionMenu.text, action: 'rewrite' }); setSelectionMenu(null); window.getSelection()?.removeAllRanges(); }}>
            <PaperSelectionGlyph kind="rewrite" />
            <span>按想法重写</span>
          </button>
          <button type="button" aria-label="去除选中段落模板套话并锁死数字重铸" onClick={() => { onSelectionAction({ sectionId: selectionMenu.sectionId, text: selectionMenu.text, action: 'deai' }); setSelectionMenu(null); window.getSelection()?.removeAllRanges(); }}>
            <PaperSelectionGlyph kind="deai" />
            <span>去套话重铸</span>
          </button>
          <button type="button" aria-label="对选中文本执行问辩核查" onClick={() => { onSelectionAction({ sectionId: selectionMenu.sectionId, text: selectionMenu.text, action: 'qa' }); setSelectionMenu(null); window.getSelection()?.removeAllRanges(); }}>
            <PaperSelectionGlyph kind="qa" />
            <span>问辩核查</span>
          </button>
        </div>
      )}
      <div className={css.pagesFrame} style={{ width: PAGE.width * zoom, height: framed * zoom }} onMouseUp={handlePaperMouseUp}>
      <div className={css.pages} data-manual-zoom={zoomChoice !== 'fit' ? 'true' : undefined} style={{ transform: `scale(${zoom})`, '--indent': indent } as CSSProperties} data-focus={focus ?? undefined}>
        {pageDescriptors.map((desc, index) => {
          const { slice: p, firstTop, pageItems, pageStyle, pageArea, sectionIds, headingSectionIds, hasDirectoryEntry } = desc;
          const isCoverWithArt = pageStyle === 'cover' && !!coverSrc;
          const showFrame = !!frameSrc && (content.reportFrame ? content.reportFrame.appliesTo.includes(pageArea) : pageStyle !== 'cover');
          const { isActivePage, hasHighlight } = resolvePageVirtualizationFlags({
            pageIndex: index,
            pageItems,
            activeSectionId,
            typingSectionId: typingState?.sectionId ?? null,
            reviewSectionId: reviewState?.sectionId ?? null,
            formatScanSectionId,
            selectionSectionId: selectionMenu?.sectionId ?? null,
            workPlacementPage: workState && workPlacement ? workPlacement.page : null,
            activeCatalogKey,
            openNoteCounts,
            diffSectionIds,
          });
          const hasWorkOverlay = !!workState && workPlacement?.page === index;
          const pageActiveSectionId = activeSectionId && sectionIds.has(activeSectionId) ? activeSectionId : null;
          const pageScanSectionId = formatScanSectionId && sectionIds.has(formatScanSectionId) ? formatScanSectionId : null;
          let pageNoteSummary = '';
          if (openNoteCounts.size > 0 && headingSectionIds.length > 0) {
            for (const secId of headingSectionIds) {
              const cnt = openNoteCounts.get(secId) ?? 0;
              if (cnt > 0) pageNoteSummary += `${secId}:${cnt}|`;
            }
          }
          return (
            <PaperPageSheet
              key={index}
              pageIndex={index}
              sliceStart={p.start}
              sliceEnd={p.end}
              firstTop={firstTop}
              pageItems={pageItems}
              pageStyle={pageStyle}
              folioLabel={folios[index] ?? ''}
              runningHeader={pageStyle === 'body' ? runningHeaderText : undefined}
              isActivePage={isActivePage}
              hasHighlight={hasHighlight}
              coverSrc={isCoverWithArt ? coverSrc : ''}
              coverAlt={isCoverWithArt ? coverAlt : ''}
              frameSrc={showFrame && !isCoverWithArt ? frameSrc : ''}
              watermarkText={watermarkText}
              workState={hasWorkOverlay ? workState : null}
              workTop={hasWorkOverlay && workPlacement ? workPlacement.top : null}
              workTelemetry={hasWorkOverlay ? workTelemetry : undefined}
              pageActiveSectionId={pageActiveSectionId}
              pageScanSectionId={pageScanSectionId}
              pageNoteSummary={pageNoteSummary}
              openNoteCounts={openNoteCounts}
              segments={advisorSegmentsByPage[index] ?? EMPTY_ADVISOR_SEGMENTS}
              focus={focus}
              writingSection={writingSection}
              writingAdvisor={writingAdvisor}
              writingActive={writingActive}
              pageCtx={hasDirectoryEntry ? directoryPageCtx : bodyPageCtx}
              hasOnPick={hasOnPick}
              onPickSection={hasOnPick ? stableOnPick : undefined}
            />
          );
        })}
        {!layout && <article className={css.page} aria-busy="true" />}
      </div>
      </div>

      {measurer}
    </div>
  );
});

export default PaperPages;
