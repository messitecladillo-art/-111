/**
 * Ultra-lightweight pure leaf shared by `chat.ts`, `draft-lite.ts`, `AgentShell.tsx`, and `router.ts`
 * so `/agent`'s initial synchronous bundle never pulls `lib/agent/router.ts` (`65.2 KB`) or
 * `lib/agent/studios.ts` (`50.7 KB` + `report-tables.ts` + `sampling-selection.ts` + `inference.ts`).
 */

import { METHOD_LABELS } from './report-eval-lite.ts';
import { findingNeedsReview, type ResearchFinding, type ResultSnapshot } from '../research-quality.ts';

/** What the report holds of registered work, or null before the report has been seen in this visit. */
export type ResultsView = {
  results: readonly ResultSnapshot[];
  findings: readonly ResearchFinding[];
  pending: boolean;
  /** The results the report already shows. */
  placed: readonly string[];
} | null;

/** A statistic as the record shows it: whole numbers as they are, others to four significant digits. */
export const figure = (value: number): string =>
  Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(Math.abs(value) >= 1000 ? 7 : 4)));

/** A sampling frame inserted from 抽样设计 is registered like a result, but it is a plan, not an analysis. */
export const isFrame = (result: ResultSnapshot): boolean => result.method === 'sampling-frame';

export const methodName = (r: ResultSnapshot): string =>
  Object.hasOwn(METHOD_LABELS, r.method) ? METHOD_LABELS[r.method] : r.method;

/** Findings that still stand: confirmed, and every result they rest on unchanged since. */
export const standingFindings = (held: NonNullable<ResultsView>) =>
  held.findings.filter(f => !findingNeedsReview(f, { version: 1, results: [...held.results], findings: [...held.findings] }));

export const CHART_KIND_LABEL_ZH: Readonly<Record<'auto' | 'bar' | 'line' | 'forest' | 'dumbbell', string>> = {
  auto: '自动适配',
  bar: '柱状对比图',
  line: '折线趋势图',
  forest: '效应对比图',
  dumbbell: '差异对比图',
};
