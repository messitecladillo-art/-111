'use client';

import { figureInk, type FigureInk } from '@/lib/figure-palette';
import { Fragment, memo, useEffect, useState, type ReactNode } from 'react';
import type { EditorContent, ReportSection } from '@/lib/editor-model';
import {figureFor,reportFigureSVG,defaultProjectVisualStyle,type ReportFigure,type ProjectVisualStyle} from '@/lib/report-figure';
import { resultFor, type ResultSnapshot } from '@/lib/research-quality';
import { blockLabel, INLINE_XREF_RE, numberedCaption, referenceSegments, type BlockLabel } from '@/lib/report-numbering';
import { columnWeights, isExhibitNote, isLongProseColumn, isShortNumericColumn, presentResult, sectionNotes, tableSpans } from '@/lib/report-tables';
import { currentSectionIllustration, sectionIllustrationDataUrl, type SectionIllustration } from '@/lib/page-art';
import { splitInlineBold } from '@/lib/inline-emphasis';
import { splitInlineMath } from '@/lib/inline-math';
import { autospace } from '@/lib/paper-layout';
import { normalizeAcademicPunctuation, normalizePaperProse } from '@/lib/typography';
import { FormulaLazy as Formula, TexLazy as Tex } from '../math/TexLazy';
import styles from './PaperBlocks.module.css';
import AmosDiagramDownload from './AmosDiagramDownload';

type Labels = Map<string, BlockLabel>;
export const ACCENT: Record<EditorContent["accent"], string> = { teal: '#0F766E', blue: '#234E80', burgundy: '#8A3449' };

type Citations = ReadonlyMap<string, number>;

function highlightPlainText(
  text: string,
  terms: readonly string[] | undefined,
  keyBase: string,
): ReactNode {
  if (!terms?.length) return text;
  const escaped = terms
    .map(t => t.trim())
    .filter(t => t.length >= 2)
    .slice(0, 12)
    .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return text;
  const re = new RegExp(`(${escaped.join('|')})`, 'giu');
  const pieces = text.split(re);
  if (pieces.length === 1) return text;
  return pieces.map((chunk, idx) =>
    idx % 2 === 1 ? (
      <mark
        key={`${keyBase}-hl-${idx}`}
        data-qa-hit="true"
        style={{ background: 'rgba(220, 38, 38, 0.16)', color: '#991b1b', boxShadow: 'inset 0 -1.5px 0 #dc2626', borderRadius: '2px' }}
      >
        {chunk}
      </mark>
    ) : (
      chunk
    ),
  );
}

function renderPlainInlineTokens(
  text: string,
  keyPrefix: string,
  labelToBlockId: ReadonlyMap<string, string>,
  highlightTerms?: readonly string[],
): ReactNode[] {
  const parts: ReactNode[] = [];
  let last = 0;
  let idx = 0;
  for (const m of text.matchAll(INLINE_XREF_RE)) {
    const start = m.index ?? 0;
    if (start > last) {
      parts.push(<span key={`${keyPrefix}-t-${idx++}`}>{highlightPlainText(text.slice(last, start), highlightTerms, `${keyPrefix}-${idx}`)}</span>);
    }
    const token = m[0];
    if (token.startsWith('[')) {
      const firstNum = /\d+/u.exec(token)?.[0] ?? '1';
      parts.push(
        <sup
          key={`${keyPrefix}-c-${idx++}`}
          className={styles.cite}
          data-cite-source={firstNum}
          data-xref-kind="citation"
          title={`交叉引用：参考文献 [${firstNum}]（悬停或点击查看双端连线）`}
        >
          {token}
        </sup>,
      );
    } else {
      const normalized = token.replace(/\s+/gu, ' ').trim();
      const compact = token.replace(/\s+/gu, '');
      const matchedId = labelToBlockId.get(normalized) ?? labelToBlockId.get(compact) ?? normalized;
      parts.push(
        <span
          key={`${keyPrefix}-x-${idx++}`}
          className={styles.xrefPill}
          data-xref-source={matchedId}
          data-xref-label={normalized}
          title={`交叉引用：${normalized}（悬停或点击查看图表双端连线）`}
        >
          {token}
        </span>,
      );
    }
    last = start + token.length;
  }
  if (last < text.length) {
    parts.push(<span key={`${keyPrefix}-t-${idx++}`}>{highlightPlainText(text.slice(last), highlightTerms, `${keyPrefix}-${idx}`)}</span>);
  }
  return parts;
}

function renderRichPlainRun(
  source: string,
  keyPrefix: string,
  labelToBlockId: ReadonlyMap<string, string>,
  highlightTerms?: readonly string[],
) {
  // Normalize prose first, then split balanced `**...**` scan anchors while preserving statistical stars,
  // CJK-Latin autospacing across bold boundaries, cross-reference pills, and QA highlights.
  const normalized = normalizePaperProse(source);
  const emphasisSpans = splitInlineBold(normalized);
  const out: ReactNode[] = [];
  for (let sIdx = 0; sIdx < emphasisSpans.length; sIdx++) {
    const span = emphasisSpans[sIdx];
    const prevLast = sIdx > 0 ? emphasisSpans[sIdx - 1].text.slice(-1) : '';
    const currFirst = span.text.charAt(0);
    if (prevLast && currFirst && autospace(prevLast + currFirst).length > 2) {
      out.push(' ');
    }
    const spaced = autospace(span.text);
    const children = renderPlainInlineTokens(spaced, `${keyPrefix}-s${sIdx}`, labelToBlockId, highlightTerms);
    if (span.bold) {
      out.push(
        <strong key={`${keyPrefix}-b-${sIdx}`} data-scan-anchor="true">
          {children}
        </strong>,
      );
    } else {
      out.push(...children);
    }
  }
  return out;
}

export type PaperTextProps = {
  text: string;
  labels: Labels;
  citations?: Citations;
  highlightTerms?: readonly string[];
};

function sameHighlightTerms(a?: readonly string[], b?: readonly string[]): boolean {
  if (a === b) return true;
  const lenA = a?.length ?? 0;
  const lenB = b?.length ?? 0;
  if (lenA === 0 && lenB === 0) return true;
  if (!a || !b || lenA !== lenB) return false;
  for (let i = 0; i < lenA; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function arePaperTextPropsEqual(prev: PaperTextProps, next: PaperTextProps): boolean {
  return (
    prev.text === next.text &&
    prev.labels === next.labels &&
    prev.citations === next.citations &&
    sameHighlightTerms(prev.highlightTerms, next.highlightTerms)
  );
}

/** Running text as the export prints it: references resolved, citations as superscripts, `$…$` typeset, broken references marked. */
export const PaperText = memo(function PaperText({
  text,
  labels,
  citations,
  highlightTerms,
}: PaperTextProps) {
  const labelToBlockId = new Map<string, string>();
  for (const [k, v] of labels.entries()) {
    if (!k.includes('\u0000')) {
      labelToBlockId.set(v.reference, k);
      labelToBlockId.set(v.reference.replace(/\s+/gu, ''), k);
      labelToBlockId.set(v.label, k);
      labelToBlockId.set(v.label.replace(/\s+/gu, ''), k);
    }
  }
  const segments = referenceSegments(text, labels, citations);
  return <>{segments.map((segment, i) => {
    if (segment.missing) {
      return <mark key={i} className={styles.broken} title={segment.cite ? '对应的参考文献已删除，导出前请重新插入引用' : '对应的图、表或公式已删除或类型不符，导出前请重新插入引用'}>{segment.text}</mark>;
    }
    if (segment.cite) {
      const firstNum = /\d+/u.exec(segment.text)?.[0] ?? '1';
      return <sup key={i} className={styles.cite} data-cite-source={firstNum} data-xref-kind="citation">{segment.text}</sup>;
    }
    const directBlockId = labelToBlockId.get(segment.text) ?? labelToBlockId.get(segment.text.replace(/\s+/gu, ''));
    if (directBlockId) {
      // Word's space between the reference's number and the Chinese text after it ("图 4-3 可知").
      const spaced = autospace(segment.text.slice(-1) + (segments[i + 1]?.text.charAt(0) ?? '')).length > 2;
      return (
        <Fragment key={i}>
          <span
            className={styles.xrefPill}
            data-xref-source={directBlockId}
            data-xref-label={segment.text}
            title={`交叉引用：${segment.text}（悬停或点击查看图表双端连线）`}
          >
            {segment.text}
          </span>
          {spaced ? ' ' : null}
        </Fragment>
      );
    }
    return splitInlineMath(segment.text).map((part, j) =>
      part.math ? <Tex key={`${i}-${j}`} tex={part.text}/> : renderRichPlainRun(part.text, `${i}-${j}`, labelToBlockId, highlightTerms),
    );
  })}</>;
}, arePaperTextPropsEqual);

export type FigureProps = {
  result: ResultSnapshot;
  column: number;
  accent: FigureInk;
  figure?: ReportFigure;
  visualStyle?: ProjectVisualStyle;
  illustration?: SectionIllustration;
  alt?: string;
  /** Suppress duplicate SVG header title when an external caption/figcaption is shown (default: true). */
  omitTitle?: boolean;
};

/** The same server-style SVG figure (or bound Track-2 SectionIllustration) the Word export embeds. */
export const Figure = memo(function Figure({ result, column, accent, figure, visualStyle, illustration, alt, omitTitle = true }: FigureProps) {
  const [state, setState] = useState<{ key: string; svg?: string; error?: string }>({ key: '' });
  const key = `${result.resultHash}:${column}:${JSON.stringify(accent)}:${JSON.stringify(figure)}:${JSON.stringify(visualStyle)}:${illustration?.id ?? ''}:${omitTitle ? '1' : '0'}`;
  useEffect(() => {
    if (illustration && !figure) return;
    let alive = true;
    import('@/lib/report-figures')
      .then(({ figureSVG }) => figure ? reportFigureSVG(figure, visualStyle ?? defaultProjectVisualStyle(), accent, omitTitle ? { omitTitle: true } : undefined) : figureSVG(result, column, accent))
      .then(svg => { if (alive) setState({ key, svg }); }, (error: Error) => { if (alive) setState({ key, error: error.message }); });
    return () => { alive = false; };
  }, [key, result, column, accent, figure, visualStyle, illustration, omitTitle]);
  if (illustration && !figure) {
    return (
      <div className={styles.figure}>
        {/* eslint-disable-next-line @next/next/no-img-element -- verified base64 SectionIllustration data URL */}
        <img
          src={sectionIllustrationDataUrl(illustration)}
          alt={alt || result.title}
          width={illustration.widthPx}
          height={illustration.heightPx}
          style={{ width: '100%', height: 'auto', borderRadius: '4px', display: 'block' }}
          draggable={false}
        />
      </div>
    );
  }
  if (state.key !== key) return <div className={styles.figure} aria-busy="true"/>;
  // The SVG is generated locally and has passed the vector-asset check (no scripts, styles or references).
  return state.error ? <p className={styles.error}>{state.error}</p> : <div className={styles.figure} role="img" aria-label={result.title} dangerouslySetInnerHTML={{ __html: state.svg! }}/>;
});

const EMPTY_LABELS: Labels = new Map();
const hasRichTableToken = (text: string): boolean => text.includes('$') || text.includes('**');

export type ResultTableProps = {
  result: ResultSnapshot;
  figure?: ReportFigure;
  /** Columns as wide as the Word export sets them, so cells wrap where they wrap in Word. */
  wordColumns?: boolean;
  /** The caller sets the table's note as a paragraph of its own, as the Word export does. */
  noteApart?: boolean;
  labels?: Labels;
};

export const ResultTable = memo(function ResultTable({
  result,
  figure,
  wordColumns = false,
  noteApart = false,
  labels = EMPTY_LABELS,
}: ResultTableProps) {
  const table = figure ? {headers:figure.table.headers,rows:figure.table.rows.map(row=>row.map(cell=>typeof cell==='number'?String(Number(cell.toFixed(figure.style.decimals))):cell??'—')),note:figure.note} : presentResult(result), spans = figure ? null : tableSpans(result, table);
  // Merged cells (a sampling frame's parent units) span their children's rows, as in Word.
  const span = (r: number, c: number) => spans ? spans[r][c] : 1;
  const cols = table.headers.length;
  const numericCol = table.headers.map((_, c) => isShortNumericColumn(table, c));
  const proseCol = table.headers.map((_, c) => isLongProseColumn(table, c));
  const weights = wordColumns ? columnWeights(table) : null, total = weights?.reduce((a, w) => a + w, 0) ?? 1;
  const renderCell = (raw: string): ReactNode =>
    hasRichTableToken(raw)
      ? <PaperText text={raw} labels={labels} />
      : autospace(normalizeAcademicPunctuation(raw));
  return <>
    {/* Cells keep one line; a table wider than the preview scrolls sideways instead of breaking every cell. */}
    <div className={styles.tableScroll} tabIndex={0} role="region" aria-label={result.title}>
      <table
        className={styles.table}
        data-wide={cols >= 8 ? 'true' : undefined}
        data-dense={cols === 7 ? 'true' : undefined}
        style={weights ? { tableLayout: 'fixed' } : undefined}
      >
        {weights && <colgroup>{weights.map((w, i) => <col key={i} style={{ width: `${(100 * w / total).toFixed(3)}%` }} />)}</colgroup>}
        <thead><tr>{table.headers.map((h, i) => <th key={i} scope="col">{renderCell(h)}</th>)}</tr></thead>
        <tbody>{table.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => !span(r, c) ? null : c === 0 ? <th key={c} scope="row" rowSpan={span(r, c)} data-prose={proseCol[c] ? 'true' : undefined}>{renderCell(String(cell))}</th> : <td key={c} rowSpan={span(r, c)} data-num={numericCol[c] ? 'true' : undefined} data-prose={proseCol[c] ? 'true' : undefined}>{renderCell(String(cell))}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {table.note && !noteApart && <p className={styles.small}>{renderCell(table.note)}</p>}
  </>;
});

export type PaperBlocksProps = {
  section: ReportSection;
  content: EditorContent;
  labels: Labels;
  citations?: Citations;
};

export function arePaperBlocksPropsEqual(prev: PaperBlocksProps, next: PaperBlocksProps): boolean {
  return (
    prev.section === next.section &&
    prev.labels === next.labels &&
    prev.citations === next.citations &&
    prev.content.quality === next.content.quality &&
    prev.content.figures === next.content.figures &&
    prev.content.illustrations === next.content.illustrations &&
    prev.content.visualStyle === next.content.visualStyle &&
    prev.content.accent === next.content.accent &&
    prev.content.figurePalette === next.content.figurePalette &&
    prev.content.reportFrame === next.content.reportFrame &&
    prev.content.frameImage === next.content.frameImage
  );
}

/** A section's content blocks laid out like the Word export: numbered captions, one source per result, one note per section. */
const PaperBlocks = memo(function PaperBlocks({ section, content, labels, citations }: PaperBlocksProps) {
  const blocks = section.blocks ?? [];
  if (!blocks.length) return null;
  const used: ResultSnapshot[] = [];
  const items = blocks.map((block, index) => {
    const bLabel = blockLabel(labels, section.id, block.id);
    if (block.kind === 'formula') return <div key={block.id} className={styles.equation} data-xref-target={block.id} data-xref-label={bLabel?.reference ?? ''}><Formula tex={block.text || '\\text{（空公式）}'} number={bLabel?.number} copyable={false} compact/></div>;
    if (isExhibitNote(blocks, index)) {
      return <p key={block.id} className={styles.small}><PaperText text={block.text} labels={labels} citations={citations}/></p>;
    }
    if (block.kind !== 'chart' && block.kind !== 'table') return <p key={block.id} className={block.kind === 'callout' ? styles.callout : undefined}><PaperText text={block.text} labels={labels} citations={citations}/></p>;
    let result: ResultSnapshot,figure:ReportFigure|undefined;
    try { result = resultFor(content.quality, block.evidenceId);if(block.figureId){figure=figureFor(content,block.figureId,block.evidenceId);if((block.kind==='table')!==(figure.kind==='table'))throw Error('图形与内容块类型不一致。');} } catch (error) { return <p key={block.id} className={styles.error}>{(error as Error).message}</p>; }
    if (!used.includes(result)) used.push(result);
    const caption = numberedCaption(bLabel, block.text || result.title);
    const illustration = !figure ? currentSectionIllustration(content.illustrations, result) : undefined;
    return <figure key={block.id} className={styles.block} data-xref-target={block.id} data-xref-label={bLabel?.reference ?? ''} data-xref-caption={caption}>
      {block.kind === 'table' && <figcaption className={styles.caption}><PaperText text={caption} labels={labels}/></figcaption>}
      {block.kind === 'chart' ? <Figure result={result} column={block.valueColumn} accent={figureInk(content)} figure={figure} visualStyle={content.visualStyle} illustration={illustration} alt={block.text || result.title}/> : <ResultTable result={result} figure={figure} labels={labels}/>}
      {block.kind === 'chart' && <figcaption className={styles.caption}><PaperText text={caption} labels={labels}/></figcaption>}
      {block.kind === 'chart' && !figure && result.method === 'diagram' && result.rows[0]?.[5]?.toString().includes('RamSemModel/v1') && <AmosDiagramDownload result={result} ink={figureInk(content)}/>}
      {block.kind==='chart'&&figure?.note&&<p className={styles.small}><PaperText text={figure.note} labels={labels} citations={citations}/></p>}
    </figure>;
  });
  const notes = sectionNotes(used);
  return <>{items}{notes && <p className={styles.small}><PaperText text={notes} labels={labels} citations={citations}/></p>}</>;
}, arePaperBlocksPropsEqual);

export default PaperBlocks;
