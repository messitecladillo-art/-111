// A report section drafted with the user's own model service, held to the project's facts. The model sees each fact as
// a short statement carrying its numbers, named F1…Fn, and may write a number only as a placeholder; the browser puts
// the fact's own value in its place, so every number in an adopted draft comes from a registered result. The backend
// holds the same contract (apps/backend …/writing_agent/services/section_draft.py) and checks it again.
import { parseUsage, type TokenUsage } from './chat.ts';
import { createEditorContent, type EditorContent } from '../editor-model.ts';
import type { Questionnaire } from '../questionnaire.ts';
import { writtenLines } from '../report-benchmark.ts';
import { blueprintNode, matchBlueprintNode, type BlueprintNode } from '../report-blueprint.ts';
import { suggestedNode } from '../report-placement.ts';
import { literalText } from '../report-templates.ts';
import type { ResultSnapshot } from '../research-quality.ts';
import { isFrame, methodName, standingFindings, type Line, type ResultsView, type Span } from './router.ts';

/** `text` is what the model reads; `value` is what takes the place of its placeholder in the draft. */
export type Fact = { id: string; text: string; value: string };
export type DraftSection = { node: string; title: string; purpose: string; moves: string[]; needs: string[]; length: [number, number] | null };
export type DraftRequest = {
  schemaVersion: 1; idempotencyKey: string; section: DraftSection;
  project: { title: string; objective: string; population: string };
  facts: { id: string; text: string }[];
  findings: { title: string; interpretation: string; scope: string; action: string }[];
  existing: string; serviceId: string; serviceRevision: number; consent: true;
  /** For a section that summarises the report, the other sections' titles and what they say, in report order. */
  outline?: { title: string; excerpt: string }[];
};
export type DraftStatus = 'running' | 'ready' | 'failed' | 'outcome_unknown';
export type DraftParagraph = { text: string; facts: string[] };
export type DraftReceipt = { id: string; status: DraftStatus; node: string; paragraphs: DraftParagraph[]; droppedParagraphs: number; errorCode: string | null; usage: TokenUsage | null };

export const MAX_FACTS = 80;
/**
 * A number as a report prints it, so a cited fact reads like the readings around it: a p-value below 0.001 as
 * "<0.001", other values under 1 to three decimals, larger ones to two, whole numbers as they are; never in
 * scientific notation.
 */
export function factNumber(label: string, value: number): string {
  if (Number.isInteger(value)) return String(value);
  if (/(^|[^a-z])p(\s*值|$|[^a-z])|显著性|sig/iu.test(label) && Math.abs(value) < 0.001) return '<0.001';
  const fixed = Math.abs(value) < 1 ? value.toFixed(3) : value.toFixed(2);
  return fixed.replace(/(\.\d*?)0+$/u, '$1').replace(/\.$/u, '');
}
const PLACEHOLDER = /\{(F[1-9][0-9]{0,2})\}/gu;
const DIGIT = /[0-9０-９]/u;
const clip = (text: string, limit: number) => text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
const tidy = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The section a sentence names, by its title or the words that recognise it: a section or the abstract, never a chapter heading or back matter. */
export function draftableNode(text: string): BlueprintNode | null {
  const node = matchBlueprintNode(text.trim());
  return node && (node.kind === 'section' || node.kind === 'abstract') ? node : null;
}

/** What the model is told about the section: its purpose, its moves in order, the elements it needs, its length. */
export function draftSection(nodeId: string): DraftSection {
  const node = blueprintNode(nodeId);
  return { node: node.id, title: clip(node.title, 80), purpose: clip(node.purpose, 200), moves: node.moves.slice(0, 8).map(m => clip(m, 200)),
    needs: node.needs.slice(0, 8).map(n => clip(n.label, 40)), length: node.length ? [node.length[0], node.length[1]] : null };
}

// A number as a table prints it: a typographic minus, a bound ("<0.001"), a share ("53.5%").
const PRINTED_NUMBER = /^[<>＜＞≤≥]?\s*[−-]?\d+(?:\.\d+)?\s*[%％]?$/u;
// A cell a table leaves empty.
const EMPTY_CELL = /^[—–-]?$/u;
/** A cell's value as a fact cites it, or null when the cell is not a number. */
function cellValue(header: string, cell: unknown): string | null {
  const share = /[%％]/u.test(header);
  if (typeof cell === 'number') return Number.isFinite(cell) ? `${factNumber(header, cell)}${share ? '%' : ''}` : null;
  if (typeof cell !== 'string') return null;
  const text = cell.trim().replace(/\s+/gu, '');
  if (!PRINTED_NUMBER.test(text)) return null;
  if (/^[<>＜＞≤≥]/u.test(text) || /[−%％]/u.test(text)) return text;
  const n = Number(text);
  return Number.isFinite(n) ? `${factNumber(header, n)}${share ? '%' : ''}` : null;
}

const ABSTRACT_STAGE_ORDER = [
  'secondary', 'design', 'data', 'sample', 'compare', 'demand', 'drivers', 'segments', 'diagnosis', 'plan',
] as const;

/**
 * For the abstract, stratify registered results round-robin across study stages (newest first within each stage)
 * so early sampling/QC facts and late driver/segment/plan facts all appear inside MAX_FACTS.
 */
function orderResultsForAbstract(results: readonly ResultSnapshot[]): ResultSnapshot[] {
  const buckets = new Map<string, ResultSnapshot[]>();
  for (const r of [...results].reverse()) {
    const stage = suggestedNode(r).split('.')[0] || 'other';
    const list = buckets.get(stage);
    if (list) list.push(r);
    else buckets.set(stage, [r]);
  }
  const keys = [
    ...ABSTRACT_STAGE_ORDER.filter(stage => buckets.has(stage)),
    ...[...buckets.keys()].filter(stage => !(ABSTRACT_STAGE_ORDER as readonly string[]).includes(stage)),
  ];
  const ordered: ResultSnapshot[] = [];
  let added = true;
  for (let round = 0; added; round++) {
    added = false;
    for (const key of keys) {
      const item = buckets.get(key)?.[round];
      if (item) {
        ordered.push(item);
        added = true;
      }
    }
  }
  return ordered;
}

function addResultHeadlineFacts(r: ResultSnapshot, title: string, add: (text: string, value: string) => void) {
  if (!isFrame(r)) add(`「${title}」：${methodName(r)}，有效样本 ${r.n}（共 ${r.total}）${r.classification === 'simulated' ? '，教学模拟数据' : ''}`, String(r.n));
  for (const m of r.metrics.slice(0, 4)) if (m.value !== null && Number.isFinite(m.value)) {
    const share = /[%％]/u.test(m.label), name = m.label.replace(/\s*[（(]\s*[%％]\s*[)）]/gu, '').trim(), value = `${factNumber(m.label, m.value)}${share ? '%' : ''}`;
    add(`「${title}」的${name}为 ${value}`, value);
  }
}

/**
 * The facts a draft may cite: for each registered result, its method and effective sample, its statistics and the
 * numbers of its first rows; for each sampling frame, its planned sample. Results that belong in this section come
 * first, so a long project still gives the section its own numbers; for the abstract, results are stratified across
 * the whole report ladder so no stage is starved of headline slots.
 */
export function draftFacts(held: NonNullable<ResultsView>, nodeId: string): Fact[] {
  const facts: Omit<Fact, 'id'>[] = [];
  const add = (text: string, value: string) => { if (facts.length < MAX_FACTS) facts.push({ text: clip(tidy(text), 160), value }); };
  if (nodeId === 'abstract') {
    const ordered = orderResultsForAbstract(held.results);
    for (const r of ordered) {
      const title = clip(r.title, 40);
      addResultHeadlineFacts(r, title, add);
      if (!isFrame(r)) for (const row of r.rows.slice(0, 2)) rowFacts(r, row, title, add);
    }
    for (const r of ordered) {
      if (facts.length >= MAX_FACTS) break;
      if (!isFrame(r)) {
        const title = clip(r.title, 40);
        for (const row of r.rows.slice(2, 6)) rowFacts(r, row, title, add);
      }
    }
    return facts.map((f, i) => ({ id: `F${i + 1}`, ...f }));
  }
  const ordered = [...held.results].reverse().sort((a, b) => Number(suggestedNode(b) === nodeId) - Number(suggestedNode(a) === nodeId));
  for (const r of ordered) {
    const title = clip(r.title, 40);
    addResultHeadlineFacts(r, title, add);
    if (!isFrame(r)) for (const row of r.rows.slice(0, 6)) rowFacts(r, row, title, add);
  }
  return facts.map((f, i) => ({ id: `F${i + 1}`, ...f }));
}

/**
 * A row's numbers as facts, under a label the model can read: the row's name, then its other words each under its
 * column ("答案完全重复（判定标准：…；处理：仅标记）"), so a short column that changes the meaning, such as how a
 * screening rule was applied, is never clipped away behind a long one.
 */
function rowFacts(r: ResultSnapshot, row: ResultSnapshot['rows'][number], title: string, add: (text: string, value: string) => void) {
  const words = row.flatMap((cell, i) => typeof cell === 'string' && !EMPTY_CELL.test(cell.trim()) && cellValue(r.headers[i] ?? '', cell) === null ? [{ cell: tidy(cell), header: r.headers[i] ?? '' }] : []);
  if (!words.length) return;
  const notes = words.slice(1).map(w => `${w.header ? `${tidy(w.header)}：` : ''}${clip(w.cell, 16)}`);
  const label = notes.length ? `${clip(words[0].cell, 24)}（${notes.join('；')}）` : clip(words[0].cell, 30);
  let shown = 0;
  row.forEach((cell, i) => {
    const header = r.headers[i] ?? '', value = header ? cellValue(header, cell) : null;
    if (value === null || shown >= 2) return;
    shown++;
    const name = header.replace(/\s*[（(]\s*[%％]\s*[)）]/gu, '').trim();
    add(`「${title}」中「${label}」的${name}为 ${value}`, value);
  });
}

// The starting template's section bodies, matched by body alone: inserting blueprint sections renumbers its headings.
const TEMPLATE = new Set(createEditorContent().report.map(s => s.body.trim()).filter(Boolean));

/** Sections that summarise the report: they are drafted from what the other sections already say. */
export const SYNTHESIS_NODES: ReadonlySet<string> = new Set(['abstract', 'conclusion.findings', 'conclusion.suggestions', 'conclusion.limits']);

// What all excerpts together may hold: a full report's outline must leave room in the prompt for the facts and findings.
const OUTLINE_CHARS = 6000, EXCERPT_CHARS = 400, EXCERPT_FLOOR = 80;
// The backend refuses a prompt over 40000 bytes, instructions and JSON escaping included; the request stays under this.
const REQUEST_BYTES = 34000;
// The block kinds that carry the author's prose, as the report benchmark counts them.
const PROSE = new Set(['paragraph', 'callout', 'citation']);
const prose = (s: EditorContent['report'][number], body: string) => [...writtenLines(body), ...(s.blocks ?? []).filter(b => PROSE.has(b.kind)).flatMap(b => writtenLines(b.text))];
// The full blueprint has 53 sections. Past this many, the outline keeps the report's opening sections and its last
// ones, where the analyses, findings and suggestions a summary must cover are written.
export const MAX_OUTLINE = 60;
const OUTLINE_HEAD = 20;

/**
 * The report as the summarising sections read it: every other written section, its title and the start of its text.
 * Excerpts share one budget of characters, so a long report sends shorter excerpts rather than failing: at least 80
 * characters each while the budget allows, and titles alone when it is spent.
 */
export function reportOutline(content: EditorContent, nodeId: string, budget = OUTLINE_CHARS): { title: string; excerpt: string }[] {
  const written = content.report.flatMap(s => {
    const node = matchBlueprintNode(s.title);
    if (node?.id === nodeId || node?.kind === 'references' || node?.kind === 'appendix') return [];
    // The starting template's prompts are not the author's writing: a body still holding them counts for nothing.
    const body = TEMPLATE.has(s.body.trim()) ? '' : s.body;
    const text = prose(s, body).join(' ').replace(/\s+/gu, ' ').trim();
    return text ? [{ title: clip(tidy(s.title), 80) || '未命名章节', text }] : [];
  });
  const kept = written.length > MAX_OUTLINE ? [...written.slice(0, OUTLINE_HEAD), ...written.slice(written.length - (MAX_OUTLINE - OUTLINE_HEAD))] : written;
  const share = Math.floor(budget / Math.max(1, kept.length)), limit = Math.min(EXCERPT_CHARS, Math.max(Math.min(EXCERPT_FLOOR, budget), share));
  return kept.map(({ title, text }) => ({ title, excerpt: limit > 0 ? clip(text, limit) : '' }));
}

/** What the section already says, so the draft adds to it rather than repeating it. */
export function sectionText(content: EditorContent, nodeId: string): string {
  const sections = content.report.filter(s => matchBlueprintNode(s.title)?.id === nodeId);
  const lines = sections.flatMap(s => prose(s, s.body));
  return clip(lines.join('\n'), 3000);
}

export function draftRequest(input: { nodeId: string; held: NonNullable<ResultsView>; content: EditorContent; design: Questionnaire | null; service: { id: string; revision: number }; existingText?: string }): { request: DraftRequest; facts: Fact[] } {
  const facts = draftFacts(input.held, input.nodeId);
  const customExisting = typeof input.existingText === 'string'
    ? clip(input.existingText.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/gu, '').trim(), 3000)
    : '';
  const base: DraftRequest = {
    schemaVersion: 1, idempotencyKey: crypto.randomUUID(), section: draftSection(input.nodeId),
    project: { title: clip(tidy(input.content.title || input.design?.title || ''), 80), objective: clip(tidy(input.design?.objective ?? ''), 400), population: clip(tidy(input.design?.population ?? ''), 200) },
    facts: facts.map(({ id, text }) => ({ id, text })),
    findings: standingFindings(input.held).slice(0, 20).map(f => ({ title: clip(tidy(f.title) || '未命名发现', 80), interpretation: clip(tidy(f.interpretation), 600), scope: clip(tidy(f.scope), 300), action: clip(tidy(f.action), 300) })),
    existing: customExisting || sectionText(input.content, input.nodeId), serviceId: input.service.id, serviceRevision: input.service.revision, consent: true,
  };
  if (!SYNTHESIS_NODES.has(input.nodeId)) return { facts, request: base };
  // The outline takes what the facts, findings and existing text leave of the prompt: its excerpts shrink, down to titles alone.
  const bytes = (request: DraftRequest) => new TextEncoder().encode(JSON.stringify(request)).length;
  let budget = OUTLINE_CHARS, request: DraftRequest = { ...base, outline: reportOutline(input.content, input.nodeId, budget) };
  while (budget > 0 && bytes(request) > REQUEST_BYTES) {
    budget = budget > 400 ? Math.floor(budget / 2) : 0;
    request = { ...base, outline: reportOutline(input.content, input.nodeId, budget) };
  }
  return { facts, request };
}

/** A receipt from the backend, checked again: a paragraph with a digit of its own or an unknown fact is dropped here too. */
export function parseDraftReceipt(value: unknown, factIds?: ReadonlySet<string>): DraftReceipt {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !['running', 'ready', 'failed', 'outcome_unknown'].includes(v.status as string)) throw Error('拟稿回执格式无效。');
  let dropped = typeof v.droppedParagraphs === 'number' ? v.droppedParagraphs : 0;
  const paragraphs = (Array.isArray(v.paragraphs) ? v.paragraphs : []).flatMap((row: unknown) => {
    const text = (row as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || !text.trim()) { dropped++; return []; }
    const cited = [...text.matchAll(PLACEHOLDER)].map(m => m[1]);
    if (DIGIT.test(text.replace(PLACEHOLDER, '')) || (factIds && cited.some(id => !factIds.has(id)))) { dropped++; return []; }
    return [{ text, facts: [...new Set(cited)] }];
  });
  return { id: v.id, status: v.status as DraftStatus, node: typeof v.node === 'string' ? v.node : '', paragraphs: paragraphs.slice(0, 8), droppedParagraphs: dropped, errorCode: typeof v.errorCode === 'string' ? v.errorCode : null, usage: parseUsage(v.usage) };
}

/** A paragraph as the conversation shows it: the model's words, and each fact's value in gold where it cited one. */
export function draftLine(paragraph: DraftParagraph, facts: readonly Fact[]): Line {
  const byId = new Map(facts.map(f => [f.id, f])), spans: Span[] = [];
  let at = 0;
  for (const m of paragraph.text.matchAll(PLACEHOLDER)) {
    if (m.index > at) spans.push({ text: paragraph.text.slice(at, m.index), mark: 'cyan' });
    spans.push({ text: byId.get(m[1])?.value ?? '（缺少事实）', mark: 'gold' });
    at = m.index + m[0].length;
  }
  if (at < paragraph.text.length) spans.push({ text: paragraph.text.slice(at), mark: 'cyan' });
  return spans;
}

/** A paragraph as the report receives it: the model's words kept literal (no formulas or references of its own), values filled in. */
export function draftText(paragraph: DraftParagraph, facts: readonly Fact[]): string {
  const byId = new Map(facts.map(f => [f.id, f]));
  return paragraph.text.split(PLACEHOLDER).map((part, i) => i % 2 ? literalText(byId.get(part)?.value ?? '') : literalText(part)).join('');
}
