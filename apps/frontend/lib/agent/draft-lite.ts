/**
 * Lightweight section-draft request & placeholder resolver matching frozen `lib/agent/draft.ts`
 * byte-for-byte without pulling `lib/report-benchmark.ts`, `lib/report-templates.ts`, or `lib/report-placement.ts`
 * into the initial synchronous `/agent` bundle.
 */

import { parseUsage, type TokenUsage } from './chat.ts';
import { createEditorContent, type EditorContent } from '../editor-model.ts';
import type { Questionnaire } from '../questionnaire.ts';
import { blueprintNode, matchBlueprintNode } from '../report-blueprint.ts';
import type { ResultSnapshot } from '../research-quality.ts';
import { isFrame, methodName, standingFindings, type ResultsView } from './router-exec.ts';
import type { Line, Span } from './router.ts';
import { literalText, suggestedNode, writtenLines } from './report-eval-lite.ts';

export type Fact = { id: string; text: string; value: string };
export type DraftSection = { node: string; title: string; purpose: string; moves: string[]; needs: string[]; length: [number, number] | null };
export type DraftRequest = {
  schemaVersion: 1; idempotencyKey: string; section: DraftSection;
  project: { title: string; objective: string; population: string };
  facts: { id: string; text: string }[];
  findings: { title: string; interpretation: string; scope: string; action: string }[];
  existing: string; serviceId: string; serviceRevision: number; consent: true;
  outline?: { title: string; excerpt: string }[];
};
export type DraftStatus = 'running' | 'ready' | 'failed' | 'outcome_unknown';
export type DraftParagraph = { text: string; facts: string[] };
export type DraftReceipt = { id: string; status: DraftStatus; node: string; paragraphs: DraftParagraph[]; droppedParagraphs: number; errorCode: string | null; usage: TokenUsage | null };

export const MAX_FACTS = 140;
const MAX_ROW_STATS = 7;
const MAX_MODEL_ROWS = 16;
const MAX_METRICS = 6;
const L_QUOTE = '\u300c';
const R_QUOTE = '\u300d';

function factNumber(label: string, value: number): string {
  if (Number.isInteger(value)) return String(value);
  if (/(^|[^a-z])p(\s*值|$|[^a-z])|显著性|sig/iu.test(label) && Math.abs(value) < 0.001) return '<0.001';
  const fixed = Math.abs(value) < 1 ? value.toFixed(3) : value.toFixed(2);
  return fixed.replace(/(\.\d*?)0+$/u, '$1').replace(/\.$/u, '');
}

const PLACEHOLDER = /\{(F[1-9][0-9]{0,2})\}/gu;
const DIGIT = /[0-9０-９]/u;
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u;
// Mirrors apps/backend/src/multi_agent/agents/writing_agent/services/section_draft.py::_STRUCTURAL_DIGIT_TOKEN exactly.
// Uses \u0007 (BEL, guaranteed absent by CONTROL and non-whitespace in both Python and JS) as placeholder sentinel
// to block placeholder smuggling (e.g. 第{F1}1类, 5{F1}级量表, Q{F1}5) identically across backend and frontend.
const STRUCTURAL_DIGIT_TOKEN = new RegExp(
  '(?<![A-Za-z0-9０-９_.\\u0007])[Qq](?:0?[1-9]|[1-9]\\d)(?![A-Za-z0-9０-９_.%％\\u0007])'
  + '|(?<![0-9０-９.\\u0007])[357]\\s*(?:级|点)(?:李克特)?量表'
  + '|第\\s*[1-9]\\s*(?:章|节|类|组|步|维度|阶段)'
  + '|(?<![0-9０-９.\\u0007])9[059]\\s*[%％]\\s*(?:置信区间|[Cc][Ii](?![A-Za-z0-9]))',
  'gu',
);
const clip = (text: string, limit: number) => text.length > limit ? `${text.slice(0, limit - 1)}…` : text;
const tidy = (text: string) => text.replace(/\s+/gu, ' ').trim();

function draftSection(nodeId: string): DraftSection {
  const node = blueprintNode(nodeId);
  return {
    node: node.id,
    title: clip(node.title, 80),
    purpose: clip(node.purpose, 200),
    moves: node.moves.slice(0, 8).map(m => clip(m, 200)),
    needs: node.needs.slice(0, 8).map(n => clip(n.label, 40)),
    length: node.length ? [node.length[0], node.length[1]] : null,
  };
}

const PRINTED_NUMBER = /^[<>＜＞≤≥]?\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\*{0,3}$/u;
const CI_HEADER = /\bCI\b|置信区间|区间估计/iu;
const P_HEADER = /(?:^|[^a-z])p(?:\s*值|$|[^a-z])|显著性|\bsig\b/iu;
const PRINTED_CI = /^[\[(（]\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\s*[,，~～–—-]\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\s*[\])）]$/u;
const PRINTED_CI_RANGE = /^[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\s*(?:[,，]|[~～–—-])\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?$/u;
const PRINTED_POINT_CI = /^[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\*{0,3}\s*[\[(（]\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\s*[,，~～–—-]\s*[−+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[%％]?\s*[\])）]$/u;
const PRINTED_P_EXPR = /^p\s*[=<>＜＞≤≥]\s*(?:\d+(?:\.\d+)?|\.\d+)\*{0,3}$/iu;
const EMPTY_CELL = /^[—–-]?$/u;
const isPercentHeader = (header: string) => /[%％]/u.test(header.replace(/9[059]\s*[%％]/gu, ''));

function cellValue(header: string, cell: unknown): string | null {
  const share = isPercentHeader(header);
  if (typeof cell === 'number') return Number.isFinite(cell) ? `${factNumber(header, cell)}${share ? '%' : ''}` : null;
  if (typeof cell !== 'string') return null;
  const raw = cell.trim();
  if (!raw || EMPTY_CELL.test(raw)) return null;
  if (CI_HEADER.test(header) && (PRINTED_CI.test(raw) || PRINTED_CI_RANGE.test(raw) || PRINTED_POINT_CI.test(raw))) {
    return tidy(raw);
  }
  if (P_HEADER.test(header) && PRINTED_P_EXPR.test(raw)) {
    return tidy(raw);
  }
  const text = raw.replace(/\s+/gu, '');
  if (!PRINTED_NUMBER.test(text)) return null;
  if (/^[<>＜＞≤≥]/u.test(text) || /[−%％*]/u.test(text) || /^\./u.test(text)) return text;
  const n = Number(text);
  return Number.isFinite(n) ? `${factNumber(header, n)}${share ? '%' : ''}` : null;
}

const ABSTRACT_STAGE_ORDER = [
  'secondary', 'design', 'data', 'sample', 'compare', 'demand', 'drivers', 'segments', 'diagnosis', 'plan',
] as const;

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
  if (!isFrame(r)) add(`${L_QUOTE}${title}${R_QUOTE}：${methodName(r)}，有效样本 ${r.n}（共 ${r.total}）${r.classification === 'simulated' ? '，教学模拟数据' : ''}`, String(r.n));
  for (const m of r.metrics.slice(0, MAX_METRICS)) if (m.value !== null && Number.isFinite(m.value)) {
    const share = isPercentHeader(m.label), name = m.label.replace(/\s*[（(]\s*[%％]\s*[)）]/gu, '').trim(), value = `${factNumber(m.label, m.value)}${share ? '%' : ''}`;
    add(`${L_QUOTE}${title}${R_QUOTE}的${name}为 ${value}`, value);
  }
}

function rowFacts(r: ResultSnapshot, row: ResultSnapshot['rows'][number], title: string, add: (text: string, value: string) => void) {
  const words = row.flatMap((cell, i) => typeof cell === 'string' && !EMPTY_CELL.test(cell.trim()) && cellValue(r.headers[i] ?? '', cell) === null ? [{ cell: tidy(cell), header: r.headers[i] ?? '' }] : []);
  if (!words.length) return;
  const notes = words.slice(1).map(w => `${w.header ? `${tidy(w.header)}：` : ''}${clip(w.cell, 16)}`);
  const label = notes.length ? `${clip(words[0].cell, 24)}（${notes.join('；')}）` : clip(words[0].cell, 30);
  let shown = 0;
  row.forEach((cell, i) => {
    const header = r.headers[i] ?? '', value = header ? cellValue(header, cell) : null;
    if (value === null || shown >= MAX_ROW_STATS) return;
    shown++;
    const name = header.replace(/\s*[（(]\s*[%％]\s*[)）]/gu, '').trim();
    add(`${L_QUOTE}${title}${R_QUOTE}中${L_QUOTE}${label}${R_QUOTE}的${name}为 ${value}`, value);
  });
}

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
        for (const row of r.rows.slice(2, MAX_MODEL_ROWS)) rowFacts(r, row, title, add);
      }
    }
    return facts.map((f, i) => ({ id: `F${i + 1}`, ...f }));
  }
  const ordered = [...held.results].reverse().sort((a, b) => Number(suggestedNode(b) === nodeId) - Number(suggestedNode(a) === nodeId));
  for (const r of ordered) {
    const title = clip(r.title, 40);
    addResultHeadlineFacts(r, title, add);
    if (!isFrame(r)) for (const row of r.rows.slice(0, MAX_MODEL_ROWS)) rowFacts(r, row, title, add);
  }
  return facts.map((f, i) => ({ id: `F${i + 1}`, ...f }));
}

const TEMPLATE = new Set(createEditorContent().report.map(s => s.body.trim()).filter(Boolean));
export const SYNTHESIS_NODES: ReadonlySet<string> = new Set(['abstract', 'conclusion.findings', 'conclusion.suggestions', 'conclusion.limits']);
const OUTLINE_CHARS = 6000, EXCERPT_CHARS = 400, EXCERPT_FLOOR = 80;
const REQUEST_BYTES = 34000;
const PROSE = new Set(['paragraph', 'callout', 'citation']);
const prose = (s: EditorContent['report'][number], body: string) => [...writtenLines(body), ...(s.blocks ?? []).filter(b => PROSE.has(b.kind)).flatMap(b => writtenLines(b.text))];
const MAX_OUTLINE = 60;
const OUTLINE_HEAD = 20;

export function reportOutline(content: EditorContent, nodeId: string, budget = OUTLINE_CHARS): { title: string; excerpt: string }[] {
  const written = content.report.flatMap(s => {
    const node = matchBlueprintNode(s.title);
    if (node?.id === nodeId || node?.kind === 'references' || node?.kind === 'appendix') return [];
    const body = TEMPLATE.has(s.body.trim()) ? '' : s.body;
    const text = prose(s, body).join(' ').replace(/\s+/gu, ' ').trim();
    return text ? [{ title: clip(tidy(s.title), 80) || '未命名章节', text }] : [];
  });
  const kept = written.length > MAX_OUTLINE ? [...written.slice(0, OUTLINE_HEAD), ...written.slice(written.length - (MAX_OUTLINE - OUTLINE_HEAD))] : written;
  const share = Math.floor(budget / Math.max(1, kept.length)), limit = Math.min(EXCERPT_CHARS, Math.max(Math.min(EXCERPT_FLOOR, budget), share));
  return kept.map(({ title, text }) => ({ title, excerpt: limit > 0 ? clip(text, limit) : '' }));
}

export function sectionText(content: EditorContent, nodeId: string): string {
  const sections = content.report.filter(s => matchBlueprintNode(s.title)?.id === nodeId);
  const lines = sections.flatMap(s => prose(s, s.body));
  return clip(lines.join('\n'), 3000);
}

export function draftRequest(input: { nodeId: string; held: NonNullable<ResultsView>; content: EditorContent; design: Questionnaire | null; service: { id: string; revision: number }; existingText?: string }): { request: DraftRequest; facts: Fact[] } {
  let facts = draftFacts(input.held, input.nodeId);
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
  const bytes = (request: DraftRequest) => new TextEncoder().encode(JSON.stringify(request)).length;
  let current: DraftRequest = base;
  while (facts.length > 80 && bytes(current) > REQUEST_BYTES) {
    facts = facts.slice(0, Math.max(80, facts.length - 10));
    current = { ...base, facts: facts.map(({ id, text }) => ({ id, text })) };
  }
  if (!SYNTHESIS_NODES.has(input.nodeId)) return { facts, request: current };
  let budget = OUTLINE_CHARS, request: DraftRequest = { ...current, outline: reportOutline(input.content, input.nodeId, budget) };
  while (budget > 0 && bytes(request) > REQUEST_BYTES) {
    budget = budget > 400 ? Math.floor(budget / 2) : 0;
    request = { ...current, outline: reportOutline(input.content, input.nodeId, budget) };
  }
  return { facts, request };
}

/**
 * A receipt from the backend, checked with exact parity to `section_draft.py::parse_draft`:
 * structural digit labels (`Q12`, `5级量表`, `第1类`, `95% CI`) are permitted while fabricated
 * empirical digits, unknown fact placeholders, control characters, and placeholder smuggling are dropped.
 */
export function parseDraftReceipt(value: unknown, factIds?: ReadonlySet<string>): DraftReceipt {
  const v = value as Record<string, unknown> | null;
  if (!v || typeof v !== 'object' || typeof v.id !== 'string' || !['running', 'ready', 'failed', 'outcome_unknown'].includes(v.status as string)) {
    throw Error('拟稿回执格式无效。');
  }
  let dropped = typeof v.droppedParagraphs === 'number' ? v.droppedParagraphs : 0;
  const paragraphs = (Array.isArray(v.paragraphs) ? v.paragraphs : []).flatMap((row: unknown) => {
    const text = (row as { text?: unknown } | null)?.text;
    if (typeof text !== 'string' || !text.trim() || CONTROL.test(text)) { dropped++; return []; }
    const cited = [...text.matchAll(PLACEHOLDER)].map(m => m[1]);
    const scrubbed = text.replace(PLACEHOLDER, '\u0007').replace(STRUCTURAL_DIGIT_TOKEN, '');
    if (DIGIT.test(scrubbed) || (factIds && cited.some(id => !factIds.has(id)))) { dropped++; return []; }
    return [{ text, facts: [...new Set(cited)] }];
  });
  return {
    id: v.id,
    status: v.status as DraftStatus,
    node: typeof v.node === 'string' ? v.node : '',
    paragraphs: paragraphs.slice(0, 8),
    droppedParagraphs: dropped,
    errorCode: typeof v.errorCode === 'string' ? v.errorCode : null,
    usage: parseUsage(v.usage),
  };
}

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

export function draftText(paragraph: DraftParagraph, facts: readonly Fact[]): string {
  const byId = new Map(facts.map(f => [f.id, f]));
  return paragraph.text.split(PLACEHOLDER).map((part, i) => i % 2 ? literalText(byId.get(part)?.value ?? '') : literalText(part)).join('');
}
