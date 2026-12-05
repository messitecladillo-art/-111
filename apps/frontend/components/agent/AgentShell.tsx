'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { flushSync } from 'react-dom';
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useWorkbenchModules } from '@/components/useWorkbenchModules';
import { WorkbenchNavProvider, type WorkbenchNav, type WorkbenchPanel } from '@/components/workbench/nav-context';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { errorMessage, HostedApiError } from '@/components/hosted/api-client';
import type { ChatAction, ChatLine, ChatReceipt, ChatRequest, TokenUsage, ToolResult } from '@/lib/agent/chat';
import { useKnowledge } from '@/components/knowledge/KnowledgeProvider';
import type { Section, Theme } from '@/components/workbench/shell-kit';
import type { DraftReceipt, DraftRequest, Fact } from '@/lib/agent/draft-lite';
import type { Illumination, RoomLight } from '@/lib/agent/illumination';
import type { RoomId } from '@/lib/agent/rooms';
import type { ResultsView } from '@/lib/agent/router-exec';
import type { AgentAction, AgentTurn, DirectChatToolIntent, Line, Mark, Routed, Span } from '@/lib/agent/router';
import type { ArtifactSeed } from '@/lib/agent/artifact-library';
import type { ArtifactImportMeta } from '@/lib/agent/artifact-library-ops';
import type { ReportRunScope, ReportWorkState } from '@/lib/agent/report-work';
import { findingNeedsReview } from '@/lib/research-quality';
import type { Generation } from './generation';
import type { ArtifactImperativeHandle, GenerationImperativeMethods, SerializableGenerationLists } from './ComposerDeferredControls';
import type { DocFormatMode, PaperAnnotation } from '@/components/editors/ReportPaper';
import type { LiveWritingStatus } from './ReportWorkspace';
import type { ChoreoController, ChoreoImperativeMethods, ChoreoVisualState, RevisionImperativeActions, SerializableRevisionSnapshot } from './AgentShellSecondaryPanels';
import type { SectionRevisionProps } from './SectionRevision';
import type { InsertItem } from '@/lib/report-insert';
import type { BenchmarkResult } from '@/lib/report-benchmark';
import { createEditorContent, type EditorContent } from '@/lib/editor-model';
import type { Questionnaire } from '@/lib/questionnaire';
import type { WritingModelStatus } from './StudioCards';
import type { StudioTabId } from './studios/studio-hubs-meta';
import type { Book, Message, ModelCall, Thread } from './threads';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { Service } from '@evix/shared';
import type { ModelConsentBinding, ModelTask, StageModelPreferences, StageModelRoute } from '@/lib/agent/model-routing';
import type { ModelCallId, ResearchStageId } from '@/lib/agent/research-stages';
import type { JourneyModelRoute } from './ResearchJourney';
import type { AutonomousRunView } from '@/lib/agent/autonomous-agent';
type Chain = { step: number; results: ToolResult[]; seen: Set<string>; service: Service; after: string; owner: string; epoch: number };
import styles from './AgentShell.module.css';
import type { FullReportGenerationResult, FullReportPack, ProjectResearchMode } from '@/lib/agent/full-report-pipeline';
import type { SiliconTemplateKey } from '@/lib/agent/studios-topic-seed';
import type { ReportChange, ReportRunSource } from '@/lib/agent/report-run';
import type { StudioPublicationIdentity, WorkspaceIdentity } from '@/lib/agent/integration-safety';
import type { PaperSectionDiff } from '@/lib/agent/paper-diff';
import type { ReportStreamEvent } from './full-report-client';
const UNRECORDED_SERVICE = '未记录的服务';
const DEFAULT_AGENT_TOOLS_COUNT = 19;
const EMPTY_PAPER_SECTION_DIFFS: PaperSectionDiff[] = [];
const EMPTY_REPORT_CHANGES: ReportChange[] = [];
const STAGE_SWITCH_IDS = ['chat', 'paper', 'advisors', 'library'] as const;
const STAGE_ORDER_MAP: Record<string, number> = { overview: -1, chat: 0, advisors: 1, library: 2, paper: 3 };
const ABOUT_FIGURE_RE = /图|配色|颜色|色系|小数|数值|标签|网格|格线|边框|字号|字体/u;
const HANDOFF_STORAGE_KEY = 'evix.agent.handoff.v1';
function canonicalJson(v: unknown): string { return Array.isArray(v) ? `[${v.map(canonicalJson).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`).join(',')}}` : JSON.stringify(v); }
function reportSourceKey(s: ReportRunSource): string { return canonicalJson(s); }
type ShellGlyphName = 'judge-qa' | 'overview' | 'ipa' | 'literature' | 'editorial' | 'causal-scale' | 'page-grid' | 'home' | 'sun' | 'moon' | 'sidebar' | 'more' | 'panel' | 'edit' | 'shrink' | 'expand' | 'close';
const MONO_GLYPHS: Partial<Record<ShellGlyphName, string>> = {
  home: 'M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5ZM9.5 20.5v-6h5v6', moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z', edit: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4',
  expand: 'M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5', shrink: 'M4 14h6v6M20 10h-6V4M20 4l-6 6M4 20l6-6', close: 'm6 6 12 12M18 6 6 18',
};
function ShellGlyph({ name, size = 16, variant = 'duotone' }: { name: ShellGlyphName; size?: number; variant?: 'outline' | 'duotone' }) {
  const mono = MONO_GLYPHS[name];
  if (mono) return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={size <= 16 ? 1.85 : 1.75} strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true"><path d={mono} /></svg>;
  const ink = variant === 'outline' ? 'currentColor' : 'var(--evix-icon-ink, currentColor)';
  const tf = variant === 'outline' ? 'none' : 'var(--evix-icon-teal-fill, rgba(15, 118, 110, 0.22))';
  const ts = variant === 'outline' ? 'currentColor' : 'var(--evix-icon-teal, var(--c-accent))';
  const gd = variant === 'outline' ? 'currentColor' : 'var(--evix-icon-gold, var(--c-warn, currentColor))';
  let body: ReactNode;
  switch (name) {
    case 'judge-qa': body = <><path d="M4.2 9.4a4.8 4.8 0 0 1 5.2-4.6h2a4.8 4.8 0 0 1 4.8 4.6 4.6 4.6 0 0 1-4.8 4.5H8.2l-3 2.3v-2.8a4.5 4.5 0 0 1-1-4Z" fill={tf} stroke={ink} /><path d="M9.4 8.2a1.3 1.3 0 0 1 2.4.6c0 .9-1.2 1.1-1.2 1.9" stroke={ts} /><circle cx="10.6" cy="12.2" r="0.65" fill={ts} stroke="none" /><path d="M13 14.2h3a3.8 3.8 0 0 1 3.8 3.6c0 1.2-.5 2.2-1.4 2.9v1.8l-2.3-1.5h-3.1a3.6 3.6 0 0 1-3.4-2.5" stroke={ink} /><path d="m13.8 16.5 1.3 1.3 2.4-2.5" stroke={gd} /></>; break;
    case 'overview': body = <><rect x="4.2" y="4.2" width="6.6" height="6.6" rx="1.6" stroke={ink} /><rect x="13.2" y="4.2" width="6.6" height="6.6" rx="1.6" fill={tf} stroke={ts} /><rect x="4.2" y="13.2" width="6.6" height="6.6" rx="1.6" stroke={ink} /><rect x="13.2" y="13.2" width="6.6" height="6.6" rx="1.6" stroke={ink} /><circle cx="7.5" cy="7.5" r="1" fill={gd} stroke="none" /><circle cx="16.5" cy="16.5" r="1" fill={gd} stroke="none" /></>; break;
    case 'ipa': body = <><rect x="12" y="4.5" width="7.5" height="7.5" rx="1" fill={tf} stroke="none" /><path d="M12 4.5v15M4.5 12h15" stroke={ink} /><circle cx="7.2" cy="7.2" r="1.5" fill={gd} stroke="none" /><circle cx="15.8" cy="8.2" r="1.35" fill={ts} stroke="none" /><circle cx="8.4" cy="15.6" r="1.15" fill={ink} stroke="none" /><circle cx="15.4" cy="15.6" r="1.2" fill={ts} stroke="none" /></>; break;
    case 'literature': body = <><path d="M12 6.2c2.5-1.5 5.3-1.5 8-.7v12.6c-2.7-.8-5.5-.8-8 .7V6.2Z" fill={tf} stroke="none" /><path d="M12 6.2c-2.5-1.5-5.3-1.5-8-.7v12.6c2.7-.8 5.5-.8 8 .7 2.5-1.5 5.3-1.5 8-.7V5.5c-2.7-.8-5.5-.8-8 .7Z" stroke={ink} /><path d="M12 6.2v12.6M6.5 9.5h3.2M6.5 12.5h3.2" stroke={ink} /><path d="M16 9.2l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7.7-1.8Z" fill={gd} stroke={ts} strokeWidth="1.2" /></>; break;
    case 'editorial': body = <><path d="M6 4.2h7.6l3.8 3.8v11.3a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5V5.7A1.5 1.5 0 0 1 6 4.2Z" stroke={ink} /><path d="M13.5 4.2V8h3.9" stroke={ink} /><path d="M7.5 17h3.2" stroke={ts} /><path d="m12.8 16.6 1.8-4.2 4-4 2.1 2.1-4 4-3.9 2.1Z" fill={tf} stroke={ink} /><circle cx="14.2" cy="15" r="0.95" fill={gd} stroke="none" /></>; break;
    case 'causal-scale': body = <><path d="M12 5.4v13.8M8.6 19.2h6.8M6 8h12" stroke={ink} /><path d="m6 8-2.2 4.8h4.4L6 8ZM18 8l-2.2 4.8h4.4L18 8Z" stroke={ts} /><path d="M3.8 12.8a2.2 2.2 0 0 0 4.4 0H3.8ZM15.8 12.8a2.2 2.2 0 0 0 4.4 0h-4.4Z" fill={tf} stroke={ts} /><circle cx="12" cy="6.6" r="1.25" fill={gd} stroke="none" /></>; break;
    case 'page-grid': body = <><rect x="4" y="4.2" width="4.4" height="6.8" rx="0.9" fill={tf} stroke={ts} /><rect x="9.8" y="4.2" width="4.4" height="6.8" rx="0.9" stroke={ink} /><rect x="15.6" y="4.2" width="4.4" height="6.8" rx="0.9" stroke={ink} /><rect x="4" y="13" width="4.4" height="6.8" rx="0.9" stroke={ink} /><rect x="9.8" y="13" width="4.4" height="6.8" rx="0.9" stroke={ink} /><rect x="15.6" y="13" width="4.4" height="6.8" rx="0.9" stroke={ink} /><circle cx="17.8" cy="16.4" r="0.95" fill={gd} stroke="none" /></>; break;
    case 'sun': body = <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>; break;
    case 'sidebar': case 'panel': body = <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d={name === 'sidebar' ? 'M9.5 4.5v15' : 'M14.5 4.5v15'} /></>; break;
    default: body = <><circle cx="6" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18" cy="12" r="1.2" /></>; break;
  }
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={size <= 16 ? 1.85 : 1.75} strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true">{body}</svg>;
}
function cachedLoader<T>(factory: () => Promise<T>, onLoad?: (mod: T) => void): () => Promise<T> {
  let resolved: T | null = null, pending: Promise<T> | null = null;
  return () => {
    if (resolved) return Promise.resolve(resolved);
    if (!pending) pending = factory().then(mod => { resolved = mod; onLoad?.(mod); return mod; }, err => { pending = null; throw err; });
    return pending;
  };
}
type ColdBridgeModule = typeof import('@/lib/agent/agent-shell-cold-bridge');
let loadedColdBridgeMod: ColdBridgeModule | null = null;
const loadColdBridge = cachedLoader(() => import('@/lib/agent/agent-shell-cold-bridge'), mod => { loadedColdBridgeMod = mod; });
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
function lightBar(score: number, cells = 4): string {
  const v = clamp01(score);
  if (v >= 1) return '█'.repeat(cells);
  return Array.from({ length: cells }, (_, i) => {
    const f = Math.max(0, Math.min(1, v * cells - i));
    return f >= 0.875 ? '▓' : f >= 0.5 ? '▒' : f > 0 ? '░' : '·';
  }).join('');
}
const percent = (score: number) => `${Math.round(clamp01(score) * 100)}%`;
const sameReportRunScope = (a: ReportRunScope, b: ReportRunScope) =>
  a.owner === b.owner && a.epoch === b.epoch && a.thread === b.thread && a.project === b.project;
function reportWorkState(live: LiveWritingStatus | null): ReportWorkState | null {
  if (!live || live.phase === 'done' || (!live.active && live.phase !== 'error' && live.phase !== 'failed')) return null;
  const safe = (n: number) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
  const total = live.phase === 'contract' ? 0 : safe(live.total), completed = total ? Math.min(safe(live.completed), total) : 0;
  if (live.phase === 'error' || live.phase === 'failed') return { phase: 'error', detail: '当前内容已保留，可在对话中查看原因。', completed, total };
  if (live.phase === 'contract') return { phase: 'preparing', detail: '等待接收章节计划与研究材料', completed: 0, total: 0 };
  if (live.phase === 'repair') return { phase: 'reviewing', detail: '正在核对表述与已登记的研究结果', completed, total };
  return { phase: 'writing', detail: live.lastSectionId ? `最近写入：${live.lastSectionTitle}` : '等待章节返回，内容到达后会写入纸面', completed, total };
}
const EMPTY_BENCHMARK_RESULT: BenchmarkResult = { score: 0, dimensions: [], checks: [] };
const coldCheck = (id: string, room: RoomId) => ({ id, room, go: room, label: '', passed: false, detail: '' });
const EMPTY_COLD_ROOMS: RoomLight[] = [{ room: 'design', score: 0, summary: '', checks: [coldCheck('design.questions', 'design')] }, { room: 'sampling', score: 0, summary: '', checks: [coldCheck('sampling.frame', 'sampling')] }, { room: 'analysis', score: 0, summary: '', checks: [coldCheck('analysis.data', 'analysis'), coldCheck('analysis.results', 'analysis'), coldCheck('analysis.findings', 'analysis')] }, { room: 'editor', score: 0, summary: '', checks: [coldCheck('report.body', 'editor')] }];
const EMPTY_COLD_LIGHT: Illumination = { rooms: EMPTY_COLD_ROOMS, benchmark: null, overall: 0, blind: EMPTY_COLD_ROOMS.flatMap(r => r.checks) };
const findRoomLight = (l: Illumination, room: RoomId) => l.rooms.find(r => r.room === room) ?? null;
const HISTORY_LIMIT = 12, MAX_STEPS = 3, TEXT_LIMIT = 1200;
const RESULT_TOOL_SET: ReadonlySet<string> = new Set(['next', 'light', 'blind', 'trace', 'lookup', 'results', 'recommend_resource', 'lookup_county', 'verify_citation', 'render_sandbox_plot']);
const isResultTool = (tool: ChatAction['tool']): tool is ToolResult['tool'] => RESULT_TOOL_SET.has(tool);
const spanText = (s: Span): string => (s.mark === 'tex' ? `$${s.text}$` : s.mark === 'math' ? `$$${s.text}$$` : s.text);
const fmtK = (n: number) => (n < 1000 ? String(n) : `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`);
const usageText = (u: TokenUsage) => (loadedColdBridgeMod ? loadedColdBridgeMod.usageText(u) : `↑${fmtK(u.inputTokens)} ↓${fmtK(u.outputTokens)} tokens`);
const clipText = (v: string, lim: number) => (v.length > lim ? `${v.slice(0, lim - 1)}…` : v);
const turnText = (turn: AgentTurn, limit = TEXT_LIMIT): string => (loadedColdBridgeMod ? loadedColdBridgeMod.turnText(turn, limit) : clipText(turn.lines.map(l => l.map(spanText).join('')).filter(Boolean).join('\n'), limit));
const standingFindings = (held: NonNullable<ResultsView>) =>
  loadedColdBridgeMod ? loadedColdBridgeMod.standingFindings(held) : held.findings.filter(f => !findingNeedsReview(f, { version: 1, results: [...held.results], findings: [...held.findings] }));
const ROOM_INFO: Readonly<Record<RoomId, readonly [string, string]>> = {
  overview: ['项目全景', '全'], diagnose: ['选题诊断', '选'], rules: ['规则门禁', '规'], design: ['问卷设计', '问'],
  sampling: ['抽样设计', '抽'], analysis: ['数据分析', '析'], canvas: ['研究画布', '画'], editor: ['报告与 PPT', '报'],
  defense: ['路演答辩', '答'], cases: ['获奖案例', '案'], silicon: ['硅基样本', '硅'], exam: ['网赛刷题', '网'],
  preflight: ['提交前体检', '提'], workspace: ['项目门户', '项'], services: ['模型服务', '模'],
};
const roomById = (id: RoomId) => ({ id, name: ROOM_INFO[id][0], glyph: ROOM_INFO[id][1] });
const STAGE_LABELS: Readonly<Record<ResearchStageId, string>> = {
  topic: '方向与题目', diagnosis: '选题诊断', literature: '资料与文献', questionnaire: '问卷设计', sampling: '抽样方案',
  pilot: '预测试', collection: '调查收集', quality: '数据质量', analysis: '统计分析', findings: '发现与建议',
  report: '报告写作', review: '一致性审查', export: '成果导出', defense: '答辩准备',
};
const RESEARCH_OVERVIEW_HASH = '#research';
const STAGE_TO_ROOM: Readonly<Record<ResearchStageId, RoomId | null>> = {
  topic: 'diagnose', diagnosis: 'diagnose', literature: 'diagnose', questionnaire: 'design', sampling: 'sampling',
  pilot: 'silicon', collection: 'workspace', quality: 'analysis', analysis: 'analysis', findings: 'editor',
  report: null, review: 'editor', export: 'editor', defense: 'defense',
};
const ROOM_TO_STAGE: Readonly<Partial<Record<RoomId, ResearchStageId>>> = {
  diagnose: 'diagnosis', design: 'questionnaire', sampling: 'sampling', silicon: 'pilot', analysis: 'analysis', editor: 'report', defense: 'defense',
};
const defaultResearchStage = (r: RoomId): ResearchStageId | null => ROOM_TO_STAGE[r] ?? null;
const researchStageHash = (s: ResearchStageId): string => `#research/${s}`;
const researchStageFromHash = (h: string): ResearchStageId | null => {
  if (!h.startsWith('#research/')) return null;
  const k = h.slice(10) as ResearchStageId;
  return Object.hasOwn(STAGE_LABELS, k) ? k : null;
};
const agentPanelFromHash = (h: string): RoomId | null => {
  const st = researchStageFromHash(h);
  if (st) return STAGE_TO_ROOM[st];
  const r = h.slice(1);
  return r === 'lifecycle' ? 'workspace' : Object.hasOwn(ROOM_INFO, r) ? (r as RoomId) : null;
};
const EMPTY_BOOK: Book = { threads: [], active: null, draftProject: null };
const stamp = () => ({ id: crypto.randomUUID(), at: Date.now() });
const withThreads = (fn: (t: ColdBridgeModule['threads']) => void) => { if (loadedColdBridgeMod) fn(loadedColdBridgeMod.threads); else void loadColdBridge().then(m => fn(m.threads)); };
const threads = {
  subscribe: (cb: () => void) => (loadedColdBridgeMod ? loadedColdBridgeMod.threads.subscribe(cb) : () => {}),
  view: (id: string | null): Book => (loadedColdBridgeMod ? loadedColdBridgeMod.threads.view(id) : EMPTY_BOOK),
  serverSnapshot: (): Book => EMPTY_BOOK,
  bind: (id: string) => withThreads(t => t.bind(id)),
  draft: (pid: string | null = null) => withThreads(t => t.draft(pid)),
  select: (id: string) => withThreads(t => t.select(id)),
  remove: (id: string) => withThreads(t => t.remove(id)),
  rename: (id: string, s: string) => withThreads(t => t.rename(id, s)),
  setProject: (pid: string | null) => withThreads(t => t.setProject(pid)),
  append: (ms: Message[]) => withThreads(t => t.append(ms)),
  appendAfter: (mid: string, m: Message) => withThreads(t => t.appendAfter(mid, m)),
  patch: (mid: string, fn: (m: Message) => Message) => withThreads(t => t.patch(mid, fn)),
  find: (mid: string): Message | undefined => loadedColdBridgeMod?.threads.find(mid),
  threadOf: (mid: string): Thread | undefined => loadedColdBridgeMod?.threads.threadOf(mid),
};
const EMPTY_STAGE_PREFS: StageModelPreferences = Object.freeze({ schemaVersion: 2, tasks: Object.freeze({}), steps: Object.freeze({}) });
const getServerStageModelPreferences = (): StageModelPreferences => EMPTY_STAGE_PREFS;
const getStageModelPreferences = (o: string | null): StageModelPreferences => (loadedColdBridgeMod ? loadedColdBridgeMod.getStageModelPreferences(o) : EMPTY_STAGE_PREFS);
const CALL_CAP: Readonly<Record<ModelCallId, ModelTask>> = { 'research.conversation': 'research', 'research.topic': 'research', 'survey.questionnaire': 'questionnaire', 'report.draft': 'report', 'report.revision': 'report', 'report.full': 'report' };
const eligibleModelServices = (task: ModelTask, svcs: readonly Service[]): Service[] => (loadedColdBridgeMod ? loadedColdBridgeMod.eligibleModelServices(task, svcs) : svcs.filter(s => s.capabilities.includes(task)));
function resolveStageModelRoute(stepId: ModelCallId, svcs: readonly Service[], prefs: StageModelPreferences): StageModelRoute {
  if (loadedColdBridgeMod) return loadedColdBridgeMod.resolveStageModelRoute(stepId, svcs, prefs);
  const task = CALL_CAP[stepId];
  return { task, capability: task, stepId, service: svcs.length === 1 && svcs[0].capabilities.includes(task) ? svcs[0] : null, reason: svcs.length === 1 && svcs[0].capabilities.includes(task) ? 'only_eligible' : svcs.length ? 'unselected' : 'no_eligible', selectionSource: 'implicit' };
}
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const matchesModelConsent = (b: ModelConsentBinding | undefined, o: string | null, ep: number, s: Service | null): boolean =>
  loadedColdBridgeMod ? loadedColdBridgeMod.matchesModelConsent(b, o, ep, s) : Boolean(b && s && o && UUID_RE.test(o) && UUID_RE.test(s.id) && Number.isSafeInteger(ep) && ep >= 0 && Number.isSafeInteger(s.revision) && s.revision >= 1 && b.owner === o && b.identityEpoch === ep && b.serviceId === s.id && b.serviceRevision === s.revision);
const setDefaultModelPreference = (o: string | null, id: string | null) => { void loadColdBridge().then(m => m.setDefaultModelPreference(o, id)); };
const setStageModelPreference = (o: string | null, call: ModelCallId, id: string | null) => { void loadColdBridge().then(m => m.setStageModelPreference(o, call, id)); };
const chatHistory = (lines: readonly ChatLine[]): ChatLine[] =>
  loadedColdBridgeMod ? loadedColdBridgeMod.chatHistory(lines) : lines.filter(l => l.text.trim()).slice(-HISTORY_LIMIT).map(l => ({ role: l.role, text: clipText(l.text.trim(), TEXT_LIMIT) }));
function chatContext(room: RoomId | null, light: Illumination, traces: readonly { reference: string; title: string }[], held: ResultsView = null) {
  if (loadedColdBridgeMod) return loadedColdBridgeMod.chatContext(room, light, traces, held);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { room, overall: r2(light.overall), rooms: light.rooms.map(r => ({ room: r.room, name: roomById(r.room).name, score: r2(r.score), summary: clipText(r.summary, 80), blind: r.checks.filter(c => !c.passed).slice(0, 6).map(c => clipText(c.label, 80)) })), traces: traces.slice(0, 20).map(t => ({ reference: clipText(t.reference, 20), title: clipText(t.title, 80) })), results: held && { registered: held.results.filter(r => r.method !== 'sampling-frame').length, simulated: held.results.filter(r => r.method !== 'sampling-frame' && r.classification === 'simulated').length, frames: held.results.filter(r => r.method === 'sampling-frame').length, confirmedFindings: standingFindings(held).length },
  };
}
const replyLines = (reply: string): Line[] => (loadedColdBridgeMod ? loadedColdBridgeMod.replyLines(reply) : reply.split(/\n+/u).map(p => p.trim()).filter(Boolean).map(text => [{ text }]));
const CHAT_ERRORS: Record<string, string> = new Proxy({}, { get: (_t, key: string) => loadedColdBridgeMod?.CHAT_ERRORS[key] ?? '' });
function blueprintNode(id: string): { id: string; title: string } {
  if (!loadedColdBridgeMod) throw Error('报告蓝图中没有这一节。');
  return loadedColdBridgeMod.blueprintNode(id);
}
function LightBar({ score }: { score: number }) {
  return <span className={styles.bar4} aria-hidden="true">{[...lightBar(score, 4)].map((cell, i) => <span key={i} data-cell={cell === '·' ? 'dark' : 'lit'} aria-hidden="true">{cell}</span>)}</span>;
}
type ChatClientModule = typeof import('./chat-client');
const loadChatClient = cachedLoader(() => import('./chat-client'));
type ChatMutate = Parameters<ChatClientModule['sendChatTurn']>[0];
const sendChatTurn = async (m: ChatMutate, r: ChatRequest): Promise<ChatReceipt> => (await Promise.all([loadChatClient(), loadColdBridge()]))[0].sendChatTurn(m, r);
const readChatTurn = async (id: string): Promise<ChatReceipt> => (await Promise.all([loadChatClient(), loadColdBridge()]))[0].readChatTurn(id);
type DraftLiteModule = typeof import('@/lib/agent/draft-lite');
let loadedDraftLiteMod: DraftLiteModule | null = null;
const loadDraftLite = cachedLoader(() => Promise.all([import('@/lib/agent/draft-lite'), loadColdBridge()]).then(([m]) => m), m => { loadedDraftLiteMod = m; });
const SYNTHESIS_NODES: ReadonlySet<string> = new Set(['abstract', 'conclusion.findings', 'conclusion.suggestions', 'conclusion.limits']);
const draftFacts = (...a: Parameters<DraftLiteModule['draftFacts']>): Fact[] | Promise<Fact[]> => loadedDraftLiteMod ? loadedDraftLiteMod.draftFacts(...a) : loadDraftLite().then(m => m.draftFacts(...a));
const sectionText = (...a: Parameters<DraftLiteModule['sectionText']>): string | Promise<string> => loadedDraftLiteMod ? loadedDraftLiteMod.sectionText(...a) : loadDraftLite().then(m => m.sectionText(...a));
const reportOutline = (...a: Parameters<DraftLiteModule['reportOutline']>): ReturnType<DraftLiteModule['reportOutline']> | Promise<ReturnType<DraftLiteModule['reportOutline']>> => loadedDraftLiteMod ? loadedDraftLiteMod.reportOutline(...a) : loadDraftLite().then(m => m.reportOutline(...a));
const draftRequest = (...a: Parameters<DraftLiteModule['draftRequest']>): ReturnType<DraftLiteModule['draftRequest']> | Promise<ReturnType<DraftLiteModule['draftRequest']>> => loadedDraftLiteMod ? loadedDraftLiteMod.draftRequest(...a) : loadDraftLite().then(m => m.draftRequest(...a));
type ShellKitModule = typeof import('@/components/workbench/shell-kit');
let loadedShellKitMod: ShellKitModule | null = null;
const loadShellKit = cachedLoader(() => import('@/components/workbench/shell-kit'), m => { loadedShellKitMod = m; });
const THEME_KEY = 'evix.workbench.theme.v1', THEME_EVENT = 'evix:theme-change';
let memTheme: Theme | null = null;
const readAgentTheme = (): Theme => {
  if (memTheme) return memTheme;
  try { const s = window.localStorage.getItem(THEME_KEY); if (s === 'light' || s === 'dark') return s; } catch {}
  return 'light';
};
function subscribeAgentTheme(cb: () => void) {
  const m = window.matchMedia('(prefers-color-scheme: dark)');
  const onSt = (e: StorageEvent) => { if (e.key === THEME_KEY || e.key === null) { memTheme = null; cb(); } };
  window.addEventListener('storage', onSt); window.addEventListener(THEME_EVENT, cb); m.addEventListener('change', cb);
  return () => { window.removeEventListener('storage', onSt); window.removeEventListener(THEME_EVENT, cb); m.removeEventListener('change', cb); };
}
function saveTheme(v: Theme) {
  memTheme = v;
  if (loadedShellKitMod) { loadedShellKitMod.saveTheme(v); return; }
  try { window.localStorage.setItem(THEME_KEY, v); } catch {}
  window.dispatchEvent(new Event(THEME_EVENT));
}
function switchTheme(next: Theme, ev: ReactMouseEvent<HTMLButtonElement>) {
  if (loadedShellKitMod) { loadedShellKitMod.switchTheme(next, ev); return; }
  saveTheme(next);
  void loadShellKit();
}
type AgentShellDeferredModule = typeof import('@/lib/agent/agent-shell-deferred');
const loadAgentShellDeferred = cachedLoader(() => import('@/lib/agent/agent-shell-deferred'));
type DraftClientModule = typeof import('./draft-client');
const loadDraftClient = cachedLoader<DraftClientModule>(() => import('./draft-client'));
type DraftMutate = (path: string, body?: unknown, method?: string, options?: { maxBytes?: number; timeoutMs?: number }) => Promise<unknown>;
const sendDraft = async (m: DraftMutate, r: DraftRequest): Promise<DraftReceipt> => (await Promise.all([loadDraftClient(), loadColdBridge()]))[0].sendDraft(m, r);
const readDraft = async (id: string, f: ReadonlySet<string>): Promise<DraftReceipt> => (await Promise.all([loadDraftClient(), loadColdBridge()]))[0].readDraft(id, f);
type FullReportRequestModule = typeof import('@/lib/agent/full-report-request');
const loadFullReportRequest = cachedLoader<FullReportRequestModule>(() => import('@/lib/agent/full-report-request'));
const fullReportInputRevision = async (...a: Parameters<FullReportRequestModule['fullReportInputRevision']>): Promise<string> => (await loadFullReportRequest()).fullReportInputRevision(...a);
type ReportBenchmarkModule = typeof import('@/lib/report-benchmark');
let loadedReportBenchmarkMod: ReportBenchmarkModule | null = null;
const loadReportBenchmark = cachedLoader(() => import('@/lib/report-benchmark'), mod => { loadedReportBenchmarkMod = mod; });
type ReportPlacementModule = typeof import('@/lib/report-placement');
let loadedReportPlacementMod: ReportPlacementModule | null = null;
const loadReportPlacement = cachedLoader(() => import('@/lib/report-placement'), mod => { loadedReportPlacementMod = mod; });
type PaperDiffModule = typeof import('@/lib/agent/paper-diff');
let loadedPaperDiffMod: PaperDiffModule | null = null;
const loadPaperDiff = cachedLoader(() => import('@/lib/agent/paper-diff'), mod => { loadedPaperDiffMod = mod; });
type ReportRunModule = typeof import('@/lib/agent/report-run');
let loadedReportRunMod: ReportRunModule | null = null;
const loadReportRun = cachedLoader(() => import('@/lib/agent/report-run'), mod => { loadedReportRunMod = mod; });
function hasUserResearchSource(source: ReportRunSource): boolean {
  if (loadedReportRunMod) return loadedReportRunMod.hasUserResearchSource(source);
  const results = source.report?.quality?.results ?? [];
  if (source.inputPending || source.dataset?.kind === 'user_provided' || results.some(r => r.classification !== 'simulated')) return true;
  if (source.dataset?.kind === 'simulated') return false;
  if (!source.design && !source.dataset && !source.report) return false;
  if ((source.design?.questions?.length ?? 0) > 0) return true;
  if (!source.report) return false;
  return Boolean(source.report.coverImage || source.report.frameImage || source.report.figurePalette || source.report.reportFrame || source.report.visualStyle || source.report.reportFormat || source.report.latex?.body.trim() || source.report.figures?.length || source.report.references?.length || source.report.report.some(s => Boolean(s.source.trim() || s.blocks?.length)));
}
type FigureTweakModule = typeof import('@/lib/agent/figure-tweak');
let loadedFigureTweakMod: FigureTweakModule | null = null;
const loadFigureTweak = cachedLoader(() => import('@/lib/agent/figure-tweak'), mod => { loadedFigureTweakMod = mod; });
type RouterModule = typeof import('@/lib/agent/router');
let loadedRouterMod: RouterModule | null = null;
const loadRouter = cachedLoader(() => Promise.all([import('@/lib/agent/router'), loadColdBridge()]).then(([m]) => m), m => { loadedRouterMod = m; });
const parseDirectChatToolIntent = (...a: Parameters<RouterModule['parseDirectChatToolIntent']>): DirectChatToolIntent | null | Promise<DirectChatToolIntent | null> => loadedRouterMod ? loadedRouterMod.parseDirectChatToolIntent(...a) : loadRouter().then(m => m.parseDirectChatToolIntent(...a));
const route = (...a: Parameters<RouterModule['route']>): Routed | Promise<Routed> => loadedRouterMod ? loadedRouterMod.route(...a) : loadRouter().then(m => m.route(...a));
const toolTurn = (...a: Parameters<RouterModule['toolTurn']>): Routed | Promise<Routed> => loadedRouterMod ? loadedRouterMod.toolTurn(...a) : loadRouter().then(m => m.toolTurn(...a));
const lookupTurn = (...a: Parameters<RouterModule['lookupTurn']>): AgentTurn | Promise<AgentTurn> => loadedRouterMod ? loadedRouterMod.lookupTurn(...a) : loadRouter().then(m => m.lookupTurn(...a));
async function readBrainStatusOnce(): Promise<BrainStatus> {
  return (await loadAgentShellDeferred()).readBrainStatusDeferred();
}
async function executeLocalQuestionnaireDraft(...args: Parameters<AgentShellDeferredModule['executeLocalQuestionnaireDraftDeferred']>): Promise<void> {
  return (await loadAgentShellDeferred()).executeLocalQuestionnaireDraftDeferred(...args);
}
type FullReportClientModule = typeof import('./full-report-client');
let loadedFullReportClientMod: FullReportClientModule | null = null;
const loadFullReportClient = cachedLoader(() => import('./full-report-client'), mod => { loadedFullReportClientMod = mod; });
const loadSecondaryPanels = cachedLoader(() => import('./AgentShellSecondaryPanels'));
const loadDeferredModals = cachedLoader(() => import('./AgentShellDeferredModals'));
const loadComposerDeferred = cachedLoader(() => import('./ComposerDeferredControls'));
const ARTIFACT_GUEST_SYM = Symbol.for('evix.artifact-guest.v1');
function computeArtifactScope(owner: string, project: string | null): string {
  let scopedOwner = owner;
  if (owner === 'guest' && typeof window !== 'undefined') {
    const h = globalThis as Record<symbol, string | undefined>;
    if (!h[ARTIFACT_GUEST_SYM]) {
      try { h[ARTIFACT_GUEST_SYM] = window.sessionStorage.getItem('evix.artifact-guest.v1') ?? undefined; if (!h[ARTIFACT_GUEST_SYM]) { h[ARTIFACT_GUEST_SYM] = crypto.randomUUID(); window.sessionStorage.setItem('evix.artifact-guest.v1', h[ARTIFACT_GUEST_SYM]); } }
      catch { h[ARTIFACT_GUEST_SYM] = crypto.randomUUID(); }
    }
    scopedOwner = `guest:${h[ARTIFACT_GUEST_SYM]}`;
  }
  return JSON.stringify(['artifact-library/v1', scopedOwner, project]);
}
const NOOP = () => {};
const IDLE_GEN_LISTS: SerializableGenerationLists = { state: 'idle', projects: [], services: [], error: '', busy: false, preferences: {} };
const IDLE_GEN_SIG = 'idle\u001f0\u001f\u001f,,\u001f\u001f';
const IDLE_GEN_METHODS: GenerationImperativeMethods = { prefer: NOOP, load: NOOP, start: () => ({ lines: [] }), submit: NOOP, cancel: NOOP, reconcile: NOOP, bring: NOOP };
const IDLE_CHOREO_VISUAL: ChoreoVisualState = { typingState: null, reviewState: null, formatScanSectionId: null, robotRole: 'writer', robotStatusText: '', robotVisible: false, workState: null, forgePod: null, beams: [], activeTargetKey: null };
const IDLE_CHOREO_METHODS: ChoreoImperativeMethods = { triggerXrefSynapse: NOOP, sweepAllXrefs: NOOP, animateIncomingSection: NOOP, runReviewAndFormatChoreography: (_s, _r, onFinish) => { onFinish?.(); }, playChaptersTypewriter: NOOP, playFullTheaterShowcase: NOOP, setRobotVisible: NOOP, stop: NOOP };
const IDLE_CHOREO_SIG = '\u001f\u001f\u001fwriter\u001f\u001f0\u001f\u001f\u001f\u001f';
const IDLE_REVISION_ACTS: RevisionImperativeActions = { onPrepare: NOOP, onConfirm: NOOP, onApply: NOOP, onKeep: NOOP, onCheck: NOOP, onOpenSettings: NOOP };
const IDLE_REVISION_SNAP: SerializableRevisionSnapshot = { section: null, phase: 'idle', original: [], proposed: [], evidence: [], serviceLabel: null, reason: null, staleReason: null, canStart: false, composing: false, usageLabel: null, artifactCandidate: null };
const IDLE_REVISION_SIG = 'idle\u001f\u001f\u001f\u001f0\u001f0\u001f\u001f\u001f\u001f\u001f\u001f\u001f';
const CursorTrail = dynamic(() => import('./CursorTrail'), { ssr: false });
const Composer = dynamic(() => import('./Composer'), { ssr: false,
  loading: () => <div role="status">正在准备对话输入框</div> });
const Sidebar = dynamic(() => import('./Sidebar'), { ssr: false,
  loading: () => <aside role="status">正在准备项目栏</aside> });
const ResearchRouteBar = dynamic(() => import('./ResearchRouteBar'), { ssr: false,
  loading: () => <div role="status">正在准备研究路线</div> });
const Transcript = dynamic(() => import('./Transcript'), { ssr: false,
  loading: () => <p role="status">正在准备对话记录</p> });
const LazyArtifactLibraryBridge = dynamic(() => loadComposerDeferred().then(m => m.LazyArtifactLibraryBridge), { ssr: false,
  loading: () => <p role="status">正在载入素材架…</p> });
const ResearchWorkspace = dynamic(() => import('./ResearchWorkspace'), { ssr: false,
  loading: () => <p role="status">正在载入研究案卷</p> });
const AgentPaperStageMount = dynamic(() => loadSecondaryPanels().then(m => m.AgentPaperStageMount), { ssr: false,
  loading: () => <p role="status">正在展开报告成稿纸面</p> });
const LiveChoreographyBridge = dynamic(() => loadSecondaryPanels().then(m => m.LiveChoreographyBridge), { ssr: false });
const LazySectionRevisionBridge = dynamic(() => loadSecondaryPanels().then(m => m.LazySectionRevisionBridge), { ssr: false });
const AgentRailMenus = dynamic(() => loadSecondaryPanels().then(m => m.AgentRailMenus), { ssr: false });
const loadColdOverlays = cachedLoader(() => import('./AgentShellColdOverlays'));
const AgentEmptyWorkbench = dynamic(() => loadColdOverlays().then(m => m.AgentColdEmptyWorkbench), { ssr: false,
  loading: () => <p role="status">正在准备智能研究工作台</p> });
const AgentSidebarStudioMount = dynamic(() => loadSecondaryPanels().then(m => m.AgentSidebarStudioMount), { ssr: false,
  loading: () => <p role="status">正在载入创作工坊</p> });
const AgentSidebarReportNavMount = dynamic(() => loadSecondaryPanels().then(m => m.AgentSidebarReportNavMount), { ssr: false,
  loading: () => <p role="status">正在载入章节目录</p> });
const AgentStageSecondaryView = dynamic(() => loadSecondaryPanels().then(m => m.AgentStageSecondaryView), { ssr: false,
  loading: () => <p role="status">正在载入研究视图</p> });
const AgentInspectorPanelMount = dynamic(() => loadSecondaryPanels().then(m => m.AgentInspectorPanelMount), { ssr: false,
  loading: () => <p role="status">正在载入写作检查器</p> });
const AgentOutputPanelMount = dynamic(() => loadSecondaryPanels().then(m => m.AgentOutputPanelMount), { ssr: false,
  loading: () => <p role="status">正在载入统计结果详情</p> });
const AgentPanelBodyExtras = dynamic(() => loadSecondaryPanels().then(m => m.AgentPanelBodyExtras), { ssr: false });
const AgentTheaterOverlay = dynamic(() => loadColdOverlays().then(m => m.AgentColdTheaterOverlay), { ssr: false });
const AgentColdBrainModal = dynamic(() => loadColdOverlays().then(m => m.AgentColdBrainModal), { ssr: false,
  loading: () => <p role="status">正在准备模型连接面板</p> });
const AgentTopMoreMenuBody = dynamic(() => loadDeferredModals().then(m => m.AgentTopMoreMenuBody), { ssr: false });
const AgentResearchDrawerChrome = dynamic(() => loadDeferredModals().then(m => m.AgentResearchDrawerChrome), { ssr: false,
  loading: () => <p role="status">正在准备研究课题导航</p> });
const AgentCanvasReturnBar = dynamic(() => loadDeferredModals().then(m => m.AgentCanvasReturnBar), { ssr: false });
const AgentOverlayMiniBar = dynamic(() => loadDeferredModals().then(m => m.AgentOverlayMiniBar), { ssr: false });
const AgentCopilotHeader = dynamic(() => loadDeferredModals().then(m => m.AgentCopilotHeader), { ssr: false });
const LazyGenerationBridge = dynamic(() => loadComposerDeferred().then(m => m.LazyGenerationBridge), { ssr: false });
const LazyShellMotionBridge = dynamic(() => loadComposerDeferred().then(m => m.LazyShellMotionBridge), { ssr: false });
const ShelfLauncherBtn = dynamic(() => loadComposerDeferred().then(m => m.ShelfLauncherBtn), { ssr: false,
  loading: () => <span role="status" aria-label="正在准备素材架入口" /> });
const LazyGenerationProviderScope = dynamic(() => loadComposerDeferred().then(m => m.LazyGenerationProviderScope), { ssr: false,
  loading: () => <p role="status">正在准备生成上下文</p> });
type ReportCandidate = { runId: string; scope: string; threadId: string | null; sourceKey: string; source: ReportRunSource; mode: ProjectResearchMode; before: EditorContent; preview: EditorContent; pack?: FullReportPack; result?: FullReportGenerationResult; pending: boolean; failed?: string; receipts: { id: string; nodeId: string; status: string }[] };
type ReportRunHandle = { runId: string; scope: ReportRunScope; threadId: string | null; owner: string; epoch: number; messageId: string; controller: AbortController };
const REPORT_MODES: Record<ProjectResearchMode, string> = { plan: '研究方案', demonstration: '教学模拟', empirical: '真实资料' };
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
const ROOMS_ARE_PANELS: Same<RoomId, WorkbenchPanel> = true;
void ROOMS_ARE_PANELS;
function subscribeHash(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}
function currentPanel(): RoomId | null {
  return agentPanelFromHash(window.location.hash);
}
const CHAT_HASH = '#chat';
const currentHash = () => window.location.hash;
const serverHash = () => '';
function currentOutput(): string | null {
  const match = /^#output\/(.{1,400})$/.exec(window.location.hash);
  try { return match ? decodeURIComponent(match[1]) : null; } catch { return null; }
}
const STAGES: RoomId[] = ['diagnose', 'design', 'sampling', 'analysis', 'editor', 'defense'];
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const subscribeNothing = () => () => {};
const platformModKey = (): '⌘' | 'Ctrl' => (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl');
const EMPTY_MESSAGES: Message[] = [];
const PANEL_KEY = 'evix.agent.panel-width.v1';
const RAIL = 52, SIDEBAR = 264, GUTTERS = 24, MIN_PANEL = 480, MIN_TALK = 360, INSPECTOR = 264;
type ChatMode = 'command' | 'model';
const MODE_KEY = 'evix.agent.chat-mode.v1:', modeListeners = new Set<() => void>();
const modeStorage = (owner: string) => owner === 'guest' ? window.sessionStorage : window.localStorage;
function subscribeMode(listener: () => void) { modeListeners.add(listener); return () => { modeListeners.delete(listener); }; }
function readMode(owner: string | null): ChatMode {
  if (!owner) return 'model';
  try { return modeStorage(owner).getItem(MODE_KEY + owner) === 'command' ? 'command' : 'model'; } catch { return 'model'; }
}
function writeMode(owner: string | null, mode: ChatMode) {
  if (!owner) return;
  try { modeStorage(owner).setItem(MODE_KEY + owner, mode); } catch {}
  for (const listener of modeListeners) listener();
}
type StageView = 'chat' | 'paper' | 'advisors' | 'library';
function useStoredChoice<T extends string>(owner: string | null, prefix: string, allowed: readonly T[], fallback: T): [T, (next: T) => void] {
  const val = useSyncExternalStore(subscribeMode, () => {
    if (!owner) return fallback;
    try { const v = modeStorage(owner).getItem(prefix + owner); return allowed.includes(v as T) ? (v as T) : fallback; } catch { return fallback; }
  }, () => fallback);
  const set = useCallback((next: T) => {
    if (!owner) return;
    try { modeStorage(owner).setItem(prefix + owner, next); } catch {}
    for (const fn of modeListeners) fn();
  }, [owner, prefix]);
  return [val, set];
}
function useShowCode(owner: string | null): [boolean, (on: boolean) => void] {
  const [v, set] = useStoredChoice(owner, 'evix.agent.show-code.v1:', ['1', '0'] as const, '0');
  return [v === '1', useCallback((on: boolean) => set(on ? '1' : '0'), [set])];
}
const useStage = (owner: string | null) => useStoredChoice<StageView>(owner, 'evix.agent.stage.v1:', STAGE_SWITCH_IDS, 'chat');
function useHired(owner: string | null): [string[], (ids: string[]) => void] {
  const raw = useSyncExternalStore(subscribeMode, () => {
    if (!owner) return '';
    try { return modeStorage(owner).getItem('evix.agent.advisors.v1:' + owner) ?? ''; } catch { return ''; }
  }, () => '');
  const set = useCallback((ids: string[]) => {
    if (!owner) return;
    try { modeStorage(owner).setItem('evix.agent.advisors.v1:' + owner, ids.join(',')); } catch {}
    for (const fn of modeListeners) fn();
  }, [owner]);
  return [raw ? raw.split(',').filter(Boolean) : [], set];
}
function savedPanelWidth(): number | null {
  try { const saved = Number(window.localStorage.getItem(PANEL_KEY)); if (saved >= 480 && saved <= 1800) return saved; } catch {}
  return null;
}
export default function AgentShell() {
  const knowledge = useKnowledge();
  const theme = useSyncExternalStore(subscribeAgentTheme, readAgentTheme, () => 'light' as Theme);
  const [shellKit, setShellKit] = useState<ShellKitModule | null>(() => loadedShellKitMod);
  const { session: account, loading: accountLoading, error: sessionError, logout, refresh, mutate, identityEpoch, isCurrentAccount, isCurrentIdentity } = useHostedSession();
  const [accountNotice, setAccountNotice] = useState('');
  const owner = accountLoading ? null : account?.authenticated && account.user?.id ? account.user.id : 'guest';
  const [coldBridge, setColdBridge] = useState<ColdBridgeModule | null>(() => loadedColdBridgeMod);
  useEffect(() => {
    if (coldBridge) return;
    let alive = true;
    void loadColdBridge().then(mod => { if (alive) setColdBridge(() => mod); }).catch(() => {});
    return () => { alive = false; };
  }, [coldBridge]);
  const activeColdBridge = coldBridge ?? loadedColdBridgeMod;
  useEffect(() => { if (owner) { if (activeColdBridge) activeColdBridge.threads.bind(owner); else void loadColdBridge().then(m => m.threads.bind(owner)); } }, [owner, activeColdBridge]);
  const subscribeThreads = useCallback((cb: () => void) => (activeColdBridge ? activeColdBridge.threads.subscribe(cb) : () => {}), [activeColdBridge]);
  const book = useSyncExternalStore(subscribeThreads, () => (activeColdBridge ? activeColdBridge.threads.view(owner) : EMPTY_BOOK), threads.serverSnapshot);
  const thread = book.threads.find(t => t.id === book.active) ?? null;
  const projectId = thread ? thread.projectId : book.draftProject;
  const displayScope: ReportRunScope = { owner: owner === 'guest' ? null : owner, epoch: identityEpoch, thread: thread?.id ?? null, project: projectId };
  const readReportScope = useCallback((): ReportRunScope => {
    const live = threads.view(owner), selected = live.threads.find(item => item.id === live.active);
    return { owner: owner && owner !== 'guest' && isCurrentAccount(owner, identityEpoch) ? owner : null, epoch: identityEpoch, thread: selected?.id ?? null, project: selected ? selected.projectId : live.draftProject };
  }, [owner, identityEpoch, isCurrentAccount]);
  const readWorkspaceIdentity = useCallback((): WorkspaceIdentity => {
    const live = threads.view(owner), selected = live.threads.find(item => item.id === live.active);
    return { owner: owner && isCurrentIdentity(owner === 'guest' ? null : owner, identityEpoch) ? owner : null, epoch: identityEpoch, thread: selected?.id ?? null, project: selected ? selected.projectId : live.draftProject };
  }, [owner, identityEpoch, isCurrentIdentity]);
  const agentHash = useSyncExternalStore(subscribeHash, currentHash, serverHash);
  const researchStage = researchStageFromHash(agentHash);
  const [researchStageVisit, setResearchStageVisit] = useState(0);
  const researchOverview = agentHash === RESEARCH_OVERVIEW_HASH;
  const explicitChat = agentHash === CHAT_HASH;
  const { panels, view, reportSource, publishProposal, sendToReport, tweakFigure, loadBenchmark, applyCandidate, reportVersions, restoreReportVersion, readRevisionSnapshot, reviseSection, applyArtifact, research, sendSiliconToAnalysis } = useWorkbenchModules(true, projectId, researchStage, researchStageVisit);
  const reportScope = `${owner ?? 'loading'}:${identityEpoch}:${projectId ?? 'local'}`;
  const activeReportRun = useRef<ReportRunHandle | null>(null);
  const preparingReport = useRef<{ id: string; scope: ReportRunScope } | null>(null);
  const [candidate, setCandidate] = useState<ReportCandidate | null>(null);
  const [lockedSections, setLockedSections] = useState<{ runId: string; ids: string[] }>({ runId: '', ids: [] });
  const [reviewNotice, setReviewNotice] = useState('');
  const visibleCandidate = candidate?.scope === reportScope && candidate.threadId === book.active ? candidate : null;
  const sourceKey = useMemo(() => reportSourceKey(reportSource), [reportSource]);
  const candidateConflict = !!visibleCandidate && (visibleCandidate.sourceKey !== sourceKey || !!reportSource.inputPending);
  const [reportRunMod, setReportRunMod] = useState<ReportRunModule | null>(() => loadedReportRunMod);
  const needsReportRun = Boolean(visibleCandidate || reportSource.design || reportSource.dataset || reportSource.report || reportSource.inputPending);
  useEffect(() => {
    if (!needsReportRun || reportRunMod) return;
    let active = true;
    void loadReportRun().then(mod => { if (active) setReportRunMod(() => mod); }).catch(() => {});
    return () => { active = false; };
  }, [needsReportRun, reportRunMod]);
  const activeReportRunMod = reportRunMod ?? loadedReportRunMod;
  const candidateChanges = useMemo<ReportChange[]>( () => (visibleCandidate && activeReportRunMod ? activeReportRunMod.reportChanges(visibleCandidate.before, visibleCandidate.preview) : EMPTY_REPORT_CHANGES), [visibleCandidate, activeReportRunMod],
  );
  const lockedSectionIds = useMemo(() => (lockedSections.runId === visibleCandidate?.runId ? lockedSections.ids : []), [lockedSections, visibleCandidate]);
  useEffect(() => { try { window.sessionStorage.removeItem('evix.agent.direct-api-key.v1'); } catch { /* no browser storage */ } }, []);
  const messages = thread?.messages ?? EMPTY_MESSAGES;
  const panel = useSyncExternalStore(subscribeHash, currentPanel, () => null);
  const outputId = useSyncExternalStore(subscribeHash, currentOutput, () => null);
  const [showCode, setShowCode] = useShowCode(owner);
  const [preferredStage, setPreferredStage] = useStage(owner);
  const stage = researchStage === 'report' ? 'paper' : researchOverview || explicitChat ? 'chat' : preferredStage;
  const setStage = useCallback((next: typeof preferredStage) => {
    const hash = window.location.hash;
    if (((hash === RESEARCH_OVERVIEW_HASH || hash === CHAT_HASH) && next !== 'chat') || (researchStageFromHash(hash) === 'report' && next !== 'paper')) {
    window.location.hash = '';
    }
    setPreferredStage(next);
  }, [setPreferredStage]);
  const [hired, setHired] = useHired(owner);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const researchOpen = researchOverview || (!agentHash && !messages.length && stage === 'chat');
  const displayedResearchStage = researchStage ?? (panel ? defaultResearchStage(panel) : stage === 'paper' ? 'report' : null);
  const [theaterConfig, setTheaterConfig] = useState<{ open: boolean; topic: string; templateKey: SiliconTemplateKey; size: number; seed: number; customDesign: Questionnaire | null; playKey: number }>({ open: false, topic: '', templateKey: 'residents', size: 24, seed: 2026, customDesign: null, playKey: 0 });
  const [pickedSection, setPickedSection] = useState<string | null>(null);
  const [docFormat, setDocFormat] = useState<DocFormatMode>('latex');
  const [activeStudio, setActiveStudio] = useState<StudioTabId | null>(null);
  const [steeringNotes, setSteeringNotes] = useState<string[]>([]);
  const [quickSteeringDraft, setQuickSteeringDraft] = useState('');
  const [heroTopicDraft, setHeroTopicDraft] = useState('');
  const [annotations, setAnnotations] = useState<PaperAnnotation[]>([]);
  const [qaHighlightTerms, setQaHighlightTerms] = useState<string[]>([]);
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [brainStatus, setBrainStatus] = useState<BrainStatus | null>(null);
  const [customBrain, setCustomBrain] = useState<CustomBrainOverride | null>(null);
  const [brainModalOpen, setBrainModalOpen] = useState(false), [topMoreOpen, setTopMoreOpen] = useState(false);
  const brainAbortRef = useRef<AbortController | null>(null);
  const [idleReady, setIdleReady] = useState(false);
  useEffect(() => {
    if (idleReady) return;
    let dead = false;
    const mark = () => { if (!dead) setIdleReady(true); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (typeof w.requestIdleCallback === 'function') { const id = w.requestIdleCallback(mark, { timeout: 2200 }); return () => { dead = true; w.cancelIdleCallback?.(id); }; }
    const t = window.setTimeout(mark, 500); return () => { dead = true; window.clearTimeout(t); };
  }, [idleReady]);
  useEffect(() => {
    if ((!idleReady && !brainModalOpen && !copilotOpen) || brainStatus !== null) return;
    let alive = true;
    readBrainStatusOnce().then(status => { if (alive) setBrainStatus(status); }).catch(() => {});
    return () => { alive = false; };
  }, [idleReady, brainModalOpen, copilotOpen, brainStatus]);
  useEffect(() => () => { brainAbortRef.current?.abort(); }, []);
  const effectiveBrain = useMemo(() => (activeColdBridge ? activeColdBridge.resolveEffectiveBrainState(brainStatus, customBrain) : { available: false, preset: 'deepseek' as BrainPresetId, provider: '基础模式', model: '内置向导', source: 'offline' as const }), [activeColdBridge, brainStatus, customBrain]);
  const [activeCalls, setActiveCalls] = useState<{ id: string; owner: string; epoch: number }[]>([]);
  const startCall = useCallback((id: string, owner: string, epoch: number) => {
    setActiveCalls(calls => [...calls.filter(call => call.id !== id), { id, owner, epoch }]);
  }, []);
  const finishCall = useCallback((id: string) => setActiveCalls(calls => calls.filter(call => call.id !== id)), []);
  const [writingEnvelope, setWritingEnvelope] = useState<{ scope: ReportRunScope; status: LiveWritingStatus } | null>(null);
  const [workflowWorkState, setWorkflowWorkState] = useState<ReportWorkState | null>(null);
  const liveWriting = writingEnvelope && sameReportRunScope(writingEnvelope.scope, displayScope) ? writingEnvelope.status : null;
  const setReportWriting = useCallback((scope: ReportRunScope, update: LiveWritingStatus | null | ((previous: LiveWritingStatus) => LiveWritingStatus)) => {
    setWritingEnvelope(previous => {
    if (typeof update === 'function') return previous && sameReportRunScope(previous.scope, scope) ? { ...previous, status: update(previous.status) } : previous;
    return update ? { scope: { ...scope }, status: update } : previous && sameReportRunScope(previous.scope, scope) ? null : previous;
    });
  }, []);
  const autoFollowRef = useRef(true);
  const toggleAutoFollow = useCallback(() => {
    autoFollowRef.current = !autoFollowRef.current;
    setReportWriting(readReportScope(), previous => ({ ...previous, autoFollow: autoFollowRef.current }));
  }, [readReportScope, setReportWriting]);
  const pauseAutoFollowOnUserScroll = useCallback(() => {
    if (!liveWriting?.active || !autoFollowRef.current) return;
    autoFollowRef.current = false;
    setReportWriting(readReportScope(), previous => ({ ...previous, autoFollow: false }));
  }, [liveWriting?.active, readReportScope, setReportWriting]);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    document.documentElement.dataset.evixPickedSection = pickedSection ?? '';
    window.dispatchEvent(new CustomEvent('evix:picked-section', { detail: pickedSection }));
  }, [pickedSection]);
  const [blankReport] = useState(createEditorContent);
  const modKey = useSyncExternalStore(subscribeNothing, platformModKey, () => 'Ctrl' as const);
  const shortcut = `${modKey} K`;
  const [expanded, setExpanded] = useState(false);
  const [artifactOpen, setArtifactOpen] = useState(false), [artifactNotice, setArtifactNotice] = useState<string | null>(null);
  const go = useCallback((id: RoomId) => {
    if (id === 'services') { setArtifactOpen(false); setExpanded(true); }
    if (currentPanel() !== id) window.location.hash = id;
  }, [setExpanded]);
  const closePanel = useCallback(() => { window.location.hash = ''; }, []);
  const generationAccount: Generation['account'] = accountLoading ? 'loading' : account?.authenticated && account.user?.id ? 'ready' : 'guest';
  const [needGenBridge, setNeedGenBridge] = useState(false);
  const [genEnvelope, setGenEnvelope] = useState<{ state: SerializableGenerationLists; sig: string }>({ state: IDLE_GEN_LISTS, sig: IDLE_GEN_SIG });
  const genMethodsRef = useRef<GenerationImperativeMethods>(IDLE_GEN_METHODS);
  const bindGenMethods = useCallback((methods: GenerationImperativeMethods) => { genMethodsRef.current = methods; }, []);
  const syncGenState = useCallback((nextState: SerializableGenerationLists, nextSig: string) => {
    setGenEnvelope(prev => (prev.sig === nextSig ? prev : { state: nextState, sig: nextSig }));
  }, []);
  const loadLists = useCallback((retry?: boolean) => { setNeedGenBridge(true); genMethodsRef.current.load(retry); }, []);
  const startGen = useCallback((brief: string, targetProjectId?: string): AgentTurn => {
    setNeedGenBridge(true);
    if (activeColdBridge) return activeColdBridge.buildStartGenerationTurnCold(generationAccount, brief, targetProjectId);
    return generationAccount === 'guest' ? { lines: [[span('请先登录账号再起草问卷。')]], chips: [{ label: '邮箱登录 ↗', action: { type: 'href', href: '/login' }, primary: true }] } : { lines: [[span('请确认本次问卷起草需求。')]], cards: [{ kind: 'consent', brief: brief.slice(0, 6000), state: 'open', ...(targetProjectId ? { projectId: targetProjectId } : {}) }] };
  }, [activeColdBridge, generationAccount]);
  const activeGenSnap = generationAccount === 'ready' ? genEnvelope.state : IDLE_GEN_LISTS;
  const lists = useMemo(() => ({ state: activeGenSnap.state, projects: activeGenSnap.projects, services: activeGenSnap.services, error: activeGenSnap.error }), [activeGenSnap]);
  const genMethods = useMemo(() => ({ prefer: (task: ModelTask, sid: string | null) => genMethodsRef.current.prefer(task, sid), submit: (mId: string, inp: Parameters<Generation['submit']>[1]) => genMethodsRef.current.submit(mId, inp), cancel: (mId: string) => genMethodsRef.current.cancel(mId), reconcile: (mId: string) => genMethodsRef.current.reconcile(mId), bring: (card: Parameters<Generation['bring']>[0]) => genMethodsRef.current.bring(card),
  }), []);
  const genProjectId = projectId == null ? null : `${projectId}`;
  const generation = useMemo<Generation>(() => ({ account: generationAccount, activeProjectId: genProjectId, lists, busy: activeGenSnap.busy, preferences: activeGenSnap.preferences, ...genMethods, load: loadLists, start: startGen,
  }), [generationAccount, genProjectId, lists, activeGenSnap, genMethods, loadLists, startGen]);
  const projects = useMemo(() => (activeColdBridge ? activeColdBridge.dedupeProjectChoices(lists.projects) : lists.projects.map(p => ({ id: p.id, label: p.title, rawTitle: p.title }))), [activeColdBridge, lists.projects]);
  const activeProject = projects.find(p => p.id === projectId);
  const projectLabel = activeProject ? `${activeProject.label}` : undefined;
  const deferredView = useDeferredValue(view);
  const [benchmarkMod, setBenchmarkMod] = useState<ReportBenchmarkModule | null>(() => loadedReportBenchmarkMod);
  const needsBenchmark = stage === 'paper' || stage === 'advisors' || Boolean(activeColdBridge && deferredView.report !== null && activeColdBridge.reportWritten(deferredView.report));
  useEffect(() => {
    if (!needsBenchmark || benchmarkMod) return;
    let alive = true;
    void loadReportBenchmark().then(mod => { if (alive) setBenchmarkMod(mod); }).catch(() => {});
    return () => { alive = false; };
  }, [needsBenchmark, benchmarkMod]);
  const [placementMod, setPlacementMod] = useState<ReportPlacementModule | null>(() => loadedReportPlacementMod);
  const hasRegisteredResults = (deferredView.report?.quality?.results.length ?? 0) > 0;
  useEffect(() => {
    if (!hasRegisteredResults || placementMod) return;
    let alive = true;
    void loadReportPlacement().then(mod => { if (alive) setPlacementMod(mod); }).catch(() => {});
    return () => { alive = false; };
  }, [hasRegisteredResults, placementMod]);
  const light = useMemo(() => (activeColdBridge ? activeColdBridge.illuminateLite(deferredView, benchmarkMod?.benchmarkReport ?? null) : EMPTY_COLD_LIGHT), [activeColdBridge, deferredView, benchmarkMod]);
  const basePaperContent = visibleCandidate?.preview ?? view.report ?? blankReport;
  const paperContent = useMemo(() => {
    if (projectLabel && (!basePaperContent.title.trim() || basePaperContent.title === blankReport.title)) {
    return { ...basePaperContent, title: projectLabel };
    }
    return basePaperContent;
  }, [basePaperContent, blankReport.title, projectLabel]);
  const paperRef = useRef<HTMLDivElement>(null);
  const stageMotionKey = stage === 'chat' && researchOpen ? 'overview' : stage;
  const [stageTracker, setStageTracker] = useState<{ key: string; dir: 'forward' | 'backward' }>({ key: stageMotionKey, dir: 'forward' });
  if (stageTracker.key !== stageMotionKey) {
    const prevR = STAGE_ORDER_MAP[stageTracker.key] ?? 0, nextR = STAGE_ORDER_MAP[stageMotionKey] ?? 0;
    setStageTracker({ key: stageMotionKey, dir: nextR < prevR ? 'backward' : 'forward' });
  }
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, readReducedMotion, () => false);
  const stageDirection = reducedMotion ? 'forward' : stageTracker.dir;
  const [lightPulsing, setLightPulsing] = useState(false);
  const syncLightPulse = useCallback((p: boolean) => setLightPulsing(prev => (prev === p ? prev : p)), []);
  const stageSwitchRef = useRef<HTMLSpanElement>(null);
  const paperBenchmark = useMemo<BenchmarkResult>(() => benchmarkMod ? benchmarkMod.benchmarkReport(paperContent) : EMPTY_BENCHMARK_RESULT, [benchmarkMod, paperContent]);
  const rawInspecting = stage === 'paper' && !panel && !outputId;
  const pickSection = useCallback((id: string) => {
    setPickedSection(id);
    void loadColdBridge().then(m => m.scrollPickedPaperSection(paperRef.current, id));
  }, []);
  const [choreoEnvelope, setChoreoEnvelope] = useState<{ state: ChoreoVisualState; sig: string }>({ state: IDLE_CHOREO_VISUAL, sig: IDLE_CHOREO_SIG });
  const choreoRef = useRef<ChoreoImperativeMethods>(IDLE_CHOREO_METHODS);
  const bindChoreoController = useCallback((ctrl: ChoreoImperativeMethods) => { choreoRef.current = ctrl; }, []);
  const syncChoreo = useCallback((nextState: ChoreoVisualState, nextSig: string) => {
    setChoreoEnvelope(prev => (prev.sig === nextSig ? prev : { state: nextState, sig: nextSig }));
  }, []);
  const stopChoreoRef = useCallback(() => { choreoRef.current.stop(); }, []);
  const choreo = useMemo<ChoreoController>(() => ({ ...choreoEnvelope.state, triggerXrefSynapse: (...args) => choreoRef.current.triggerXrefSynapse(...args), sweepAllXrefs: () => choreoRef.current.sweepAllXrefs(), animateIncomingSection: (...args) => choreoRef.current.animateIncomingSection(...args), runReviewAndFormatChoreography: (...args) => choreoRef.current.runReviewAndFormatChoreography(...args), playChaptersTypewriter: (...args) => choreoRef.current.playChaptersTypewriter(...args), playFullTheaterShowcase: (...args) => choreoRef.current.playFullTheaterShowcase(...args), setRobotVisible: (...args) => choreoRef.current.setRobotVisible(...args), stop: stopChoreoRef,
  }), [choreoEnvelope.state, stopChoreoRef]);
  const stepSection = useCallback((by: number) => {
    if (stage !== 'paper') return;
    const list = paperContent.report; if (!list.length) return;
    const at = list.findIndex(sec => sec.id === pickedSection);
    const next = list[Math.max(0, Math.min(list.length - 1, at < 0 ? (by > 0 ? 0 : list.length - 1) : at + by))];
    pickSection(next.id);
  }, [stage, paperContent, pickedSection, pickSection]);
  const traces = useMemo(() => (activeColdBridge ? activeColdBridge.traceExhibitsLite(deferredView.report, deferredView.design) : []), [activeColdBridge, deferredView]);
  const plan = useMemo(() => (activeColdBridge && deferredView.report ? activeColdBridge.reportPlanLite(deferredView.report, light.benchmark, (deferredView.report.quality?.results ?? []).map(activeColdBridge.suggestedNode)) : null), [activeColdBridge, deferredView, light]);
  const held = useMemo<ResultsView>(() => {
    const report = deferredView.report, results = report?.quality?.results ?? [];
    return report ? { results, findings: report.quality?.findings ?? [], pending: deferredView.resultPending, placed: results.filter(r => (activeColdBridge ? activeColdBridge.resultPlacedLite(report, r, placementMod?.resultPlaced ?? null) : (report.report ?? []).some(s => (s.blocks ?? []).some(b => (b.kind === 'chart' || b.kind === 'table') && b.evidenceId === r.id)))).map(r => r.id) } : null;
  }, [activeColdBridge, deferredView, placementMod]);
  const output = !panel && outputId ? held?.results.find(r => r.id === outputId) ?? null : null;
  const [visited, setVisited] = useState<RoomId[]>([]);
  if (stage === 'paper' && !visited.includes('editor')) setVisited([...visited, 'editor']);
  if (panel && panel !== 'overview' && !visited.includes(panel)) setVisited([...visited, panel]);
  const needsShellKit = visited.length > 0 || stage === 'paper';
  useEffect(() => {
    if (!needsShellKit || shellKit) return;
    let alive = true;
    void loadShellKit().then(mod => { if (alive) setShellKit(() => mod); }).catch(() => {});
    return () => { alive = false; };
  }, [needsShellKit, shellKit]);
  const activeShellKit = shellKit ?? loadedShellKitMod;
  const [railMenu, setRailMenu] = useState<'modules' | 'account' | null>(null);
  const viewport = useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1440);
  const crowded = viewport < 960 || ((!!panel || !!output || artifactOpen) && viewport < 1680) || (rawInspecting && viewport < (activeStudio ? 1680 : 1480));
  const [sideAlone, setSideAlone] = useState(true), [sideBeside, setSideBeside] = useState(false), [sideMounted, setSideMounted] = useState(false), [researchVisited, setResearchVisited] = useState(false);
  const sideOpen = crowded ? sideBeside : sideAlone;
  if (sideOpen && !sideMounted) setSideMounted(true);
  if (researchOpen && !researchVisited) setResearchVisited(true);
  const setSideOpen = crowded ? setSideBeside : setSideAlone;
  const inspecting = rawInspecting && !(sideOpen && !!activeStudio && viewport < 1600);
  const savedWidth = useSyncExternalStore(subscribeNothing, savedPanelWidth, () => null);
  const [draggedWidth, setPanelWidth] = useState<number | null>(null);
  const room = viewport - RAIL - GUTTERS - (sideOpen ? (activeStudio ? 412 : SIDEBAR) : 0);
  const available = Math.max(MIN_PANEL, room - MIN_TALK);
  const defPanelW = Math.min(available, Math.round(Math.min(1240, Math.max(MIN_PANEL, room * 0.7))));
  const panelWidth = Math.min(available, draggedWidth ?? savedWidth ?? defPanelW);
  const [dragging, setDragging] = useState(false);
  const [lastPanel, setLastPanel] = useState<{ room: RoomId; hash: string } | null>(null);
  const [lastModule, setLastModule] = useState('#overview');
  const [shownHash, setShownHash] = useState(serverHash);
  const [canvasReturn, setCanvasReturn] = useState<{ nodeId: string; title: string } | null>(null);
  const [canvasFocus, setCanvasFocus] = useState<{ nodeId: string; token: number } | null>(null);
  if (shownHash !== agentHash) {
    setShownHash(agentHash);
    if (panel) setLastPanel({ room: panel, hash: agentHash });
    if (panel && panel !== 'canvas') setLastModule(agentHash);
    if (researchStage) setExpanded(!!panel);
    else if (!panel || (panel !== 'services' && researchStageFromHash(shownHash))) setExpanded(false);
  }
  const inputRef = useRef<HTMLTextAreaElement>(null), scrollRef = useRef<HTMLDivElement>(null), headingRef = useRef<HTMLHeadingElement>(null);
  const railRef = useRef<HTMLElement>(null), modulesRef = useRef<HTMLButtonElement>(null);
  const focusPicked = useRef(false);
  useEffect(() => {
    if (railMenu || !focusPicked.current || !panel) return;
    focusPicked.current = false;
    headingRef.current?.focus();
  }, [railMenu, panel]);
  useEffect(() => {
    if (!railMenu) return;
    const away = (event: PointerEvent) => { if (!railRef.current?.contains(event.target as Node)) setRailMenu(null); };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [railMenu]);
  const focusInput = useCallback(() => {
    if (!inputRef.current || inputRef.current.offsetParent === null) flushSync(() => { setExpanded(false); setCopilotOpen(true); });
    if (inputRef.current) inputRef.current.focus(); else requestAnimationFrame(() => inputRef.current?.focus());
  }, [setExpanded, setCopilotOpen]);
  const pick = (id: RoomId) => { focusPicked.current = true; setRailMenu(null); go(id); };
  const [modeHere, setModeHere] = useState<{ owner: string | null; mode: ChatMode } | null>(null);
  const storedMode = useSyncExternalStore(subscribeMode, () => readMode(owner), () => 'command' as ChatMode);
  const chatMode = modeHere && modeHere.owner === owner ? modeHere.mode : storedMode;
  const setChatMode = useCallback((mode: ChatMode) => { setModeHere({ owner, mode }); writeMode(owner, mode); }, [owner]);
  const consented = useRef(new Set<string>());
  const subscribeModelPrefs = useCallback((cb: () => void) => (activeColdBridge ? activeColdBridge.subscribeModelPreferences(cb) : () => {}), [activeColdBridge]);
  const stagePreferences = useSyncExternalStore(subscribeModelPrefs, () => (activeColdBridge ? activeColdBridge.getStageModelPreferences(owner) : EMPTY_STAGE_PREFS), getServerStageModelPreferences);
  const chatService = resolveStageModelRoute('research.conversation', lists.services, stagePreferences).service;
  const reportService = resolveStageModelRoute('report.revision', lists.services, stagePreferences).service;
  const writingModelStatus = useMemo<WritingModelStatus>(() => ({ offline: !!sessionError, authenticated: generationAccount === 'ready', reportServiceLabel: reportService ? `${reportService.label}（${reportService.model}）` : null }), [sessionError, generationAccount, reportService]);
  const journeyModelRoutes = useMemo<Partial<Record<ModelCallId, JourneyModelRoute>>>(() => (activeColdBridge ? activeColdBridge.buildJourneyModelRoutes(lists.services, stagePreferences) : {}), [activeColdBridge, lists.services, stagePreferences]);
  const openResearchStage = useCallback((id: ResearchStageId) => {
    setArtifactOpen(false); setRailMenu(null);
    const hash = researchStageHash(id);
    if (window.location.hash === hash) setResearchStageVisit(visit => visit + 1);
    else window.location.hash = hash;
  }, []);
  const openChat = () => { if (!panel && !outputId) { if (!explicitChat) window.location.assign(CHAT_HASH); } else setStage('chat'); };
  const openResearchOverview = useCallback(() => {
    setArtifactOpen(false); setCopilotOpen(false); setExpanded(false); setRailMenu(null);
    if (window.location.hash !== RESEARCH_OVERVIEW_HASH) window.location.hash = RESEARCH_OVERVIEW_HASH;
    else scrollRef.current?.scrollTo({ top: 0 });
  }, [setExpanded, setCopilotOpen]);
  useEffect(() => { if (researchOverview) scrollRef.current?.scrollTo({ top: 0 }); }, [researchOverview]);
  const revisionScope = useCallback((): ReportRunScope => {
    const b = threads.view(owner), t = b.threads.find(item => item.id === b.active);
    if (!owner || owner === 'guest' || !isCurrentAccount(owner, identityEpoch)) return { owner: null, epoch: identityEpoch, thread: t?.id ?? null, project: t ? t.projectId : b.draftProject };
    return { owner, epoch: identityEpoch, thread: t?.id ?? null, project: t ? t.projectId : b.draftProject };
  }, [owner, identityEpoch, isCurrentAccount]);
  const openRevisionSettings = useCallback(() => go('services'), [go]);
  const [revisionEnvelope, setRevisionEnvelope] = useState<{ state: SerializableRevisionSnapshot; sig: string }>({ state: IDLE_REVISION_SNAP, sig: IDLE_REVISION_SIG });
  const revisionActionsRef = useRef<RevisionImperativeActions>(IDLE_REVISION_ACTS);
  const bindRevisionActions = useCallback((actions: RevisionImperativeActions) => { revisionActionsRef.current = actions; }, []);
  const syncRevision = useCallback((nextSnap: SerializableRevisionSnapshot, nextSig: string) => {
    setRevisionEnvelope(prev => (prev.sig === nextSig ? prev : { state: nextSnap, sig: nextSig }));
  }, []);
  const revisionActions = useMemo<RevisionImperativeActions>(() => ({ onPrepare: () => revisionActionsRef.current.onPrepare(), onConfirm: () => revisionActionsRef.current.onConfirm(), onApply: () => revisionActionsRef.current.onApply(), onKeep: () => revisionActionsRef.current.onKeep(), onCheck: () => revisionActionsRef.current.onCheck(), onOpenSettings: () => revisionActionsRef.current.onOpenSettings(),
  }), []);
  const revision = revisionEnvelope.state;
  const revisionFullProps = useMemo<SectionRevisionProps>(() => ({ ...revision, ...revisionActions }), [revision, revisionActions]);
  const draftWriter=useRef<{scope:string;write:(text:string)=>boolean}|null>(null);
  const artifactThreadId=`${thread?.id??''}`;
  const artifactProjectId=projectId==null?null:`${projectId}`;
  const composerScope=useMemo(()=>JSON.stringify([owner,identityEpoch,artifactThreadId,artifactProjectId]),[owner,identityEpoch,artifactThreadId,artifactProjectId]);
  const registerDraftWriter=useCallback((write:(text:string)=>boolean)=>{
    const registration={scope:composerScope,write};draftWriter.current=registration;
    return()=>{if(draftWriter.current===registration)draftWriter.current=null;};
  },[composerScope]);
  const readArtifactCurrent=useCallback(()=>{
    const b=threads.view(owner),t=b.threads.find(item=>item.id===b.active),actualProject=t?t.projectId:b.draftProject;
    const fresh=!!owner&&isCurrentIdentity(owner==='guest'?null:owner,identityEpoch)&&(b.active??'')===artifactThreadId&&actualProject===artifactProjectId;
    return {scope:fresh?computeArtifactScope(owner!,artifactProjectId):null,content:readRevisionSnapshot()?.content??view.report,sectionId:pickedSection,blocked:!!activeReportRun.current||!!preparingReport.current||!!visibleCandidate};
  },[owner,identityEpoch,isCurrentIdentity,artifactThreadId,artifactProjectId,readRevisionSnapshot,view.report,pickedSection,visibleCandidate]);
  const prefillArtifactCommand = useCallback((text: string) => {
    void loadColdBridge().then(m => m.executePrefillArtifactCommandCold({ text, composerScope, readScope: () => readArtifactCurrent().scope, readWriter: () => draftWriter.current, prepareUi: () => { setArtifactNotice(null); setCopilotOpen(true); if (stage === 'advisors' || stage === 'library') setStage('chat'); }, onConflictNotice: setArtifactNotice }));
  }, [readArtifactCurrent, stage, setStage, composerScope, setCopilotOpen]);
  const stableArtifactCandidate=useMemo(()=>visibleCandidate?.result&&!visibleCandidate.pending&&!visibleCandidate.failed?{id:visibleCandidate.runId,report:visibleCandidate.preview}:null,[visibleCandidate]);
  const [artifactCount, setArtifactCount] = useState(0), [artifactNeeded, setArtifactNeeded] = useState(false);
  const artifactHandleRef = useRef<ArtifactImperativeHandle | null>(null);
  const queuedArtifactOpsRef = useRef<((h: ArtifactImperativeHandle) => void)[]>([]);
  const bindArtifactHandle = useCallback((handle: ArtifactImperativeHandle | null) => {
    artifactHandleRef.current = handle;
    if (handle && queuedArtifactOpsRef.current.length) for (const fn of queuedArtifactOpsRef.current.splice(0)) fn(handle);
  }, []);
  const syncArtifactCount = useCallback((n: number) => setArtifactCount(prev => (prev === n ? prev : n)), []);
  const onArtifactProduced = useCallback((seed: ArtifactSeed) => {
    if (artifactHandleRef.current) artifactHandleRef.current.onProduced(seed);
    else { queuedArtifactOpsRef.current.push(h => h.onProduced(seed)); setArtifactNeeded(true); }
  }, []);
  const onArtifactImport = useCallback((file: File, kind: 'cover' | 'diagram' | 'file', meta?: ArtifactImportMeta) => {
    if (artifactHandleRef.current) artifactHandleRef.current.onImport(file, kind, meta);
    else { queuedArtifactOpsRef.current.push(h => h.onImport(file, kind, meta)); setArtifactNeeded(true); }
  }, []);
  const openArtifactShelf=()=>{setArtifactNeeded(true);setVisited(v=>v.includes('editor')?v:[...v,'editor']);setArtifactOpen(v=>!v);};
  const hasActiveDiffInputs = Boolean(visibleCandidate && candidateChanges.length > 0) || Boolean(revision.phase === 'ready' && revision.section);
  const [paperDiffMod, setPaperDiffMod] = useState<PaperDiffModule | null>(() => loadedPaperDiffMod);
  useEffect(() => {
    if (!hasActiveDiffInputs || paperDiffMod) return;
    let active = true;
    void loadPaperDiff().then(mod => { if (active) setPaperDiffMod(() => mod); }).catch(() => {});
    return () => { active = false; };
  }, [hasActiveDiffInputs, paperDiffMod]);
  useEffect(() => { if (!outputId || loadedFigureTweakMod) return; void loadFigureTweak().catch(() => {}); }, [outputId]);
  const activePaperDiffMod = paperDiffMod ?? loadedPaperDiffMod;
  const paperSectionDiffs = useMemo(() => {
    if (!hasActiveDiffInputs || !activePaperDiffMod) return EMPTY_PAPER_SECTION_DIFFS;
    return activePaperDiffMod.buildPaperSectionDiffs({ changes: visibleCandidate ? candidateChanges : [], lockedSectionIds, revision: revision.phase === 'ready' && revision.section ? { active: true, sectionId: revision.section.id, title: revision.section.title, original: revision.original, proposed: revision.proposed } : null,
    });
  }, [hasActiveDiffInputs, activePaperDiffMod, visibleCandidate, candidateChanges, lockedSectionIds, revision.phase, revision.section, revision.original, revision.proposed]);
  const artifactPanelRef = useRef<HTMLElement>(null);
  const openFromCanvas = useCallback((target: Section, nodeId: string, title: string) => { setCanvasReturn({ nodeId, title }); window.location.hash = target; }, [setCanvasReturn]);
  const showWorkbench = useCallback(() => { window.location.hash = lastModule; }, [lastModule]);
  const nav = useMemo<WorkbenchNav>(() => ({ section: panel ?? 'overview', openFromCanvas, showWorkbench, canvasFocus }), [panel, openFromCanvas, showWorkbench, canvasFocus]);
  const backToCanvas = () => {
    if (canvasReturn) setCanvasFocus({ nodeId: canvasReturn.nodeId, token: Date.now() });
    setCanvasReturn(null); window.location.hash = 'canvas';
  };
  const lastFocusPanel = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (panel !== currentPanel()) return;
    const destination = researchStage ?? panel;
    if (lastFocusPanel.current === undefined || lastFocusPanel.current === destination) { lastFocusPanel.current = destination; return; }
    lastFocusPanel.current = destination;
    if (!panel || panel === 'canvas' || document.activeElement === inputRef.current) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [panel, researchStage]);
  const toggleSide = () => setSideOpen(!sideOpen);
  const report = deferredView.report, design = deferredView.design, dataset = deferredView.dataset, liveReport = view.report;
  const mountEditor = useCallback(() => setVisited(v => v.includes('editor') ? v : [...v, 'editor']), []);
  const latestSnap = { projectId, reportScope, reportSource, csrfToken: account?.csrfToken, sessionError, panel, light, theme, knowledge, traces, held, plan, report, liveReport, design, dataset, generation, owner, identityEpoch, isCurrentAccount, lastPanel, toggleSide, chatMode, chatService, reportService, mutate, outputId, tweakFigure, mountEditor, stepSection, steeringNotes, stage, expanded, effectiveBrain, customBrain, applyCandidate, blankReport };
  const latest = useRef(latestSnap);
  useLayoutEffect(() => { latest.current = latestSnap; });
  const saveStudioSvgArtifactRef = useRef<(title: string, svg: string) => void>(() => {});
  const commitAutonomousRun = useCallback(async (run: AutonomousRunView): Promise<boolean> => (await loadColdBridge()).executeAutonomousCommitCold({ run, readExpected: () => latest.current.reportSource, blankReport, applyCandidate, setReviewNotice }), [applyCandidate, blankReport]);
  const claimGuestDraftToCloud = useCallback((targetProjectId?: string | null) => {
    const snap = latest.current;
    void loadColdBridge().then(m => m.executeShellCloudProjectClaimCold({ projectId: targetProjectId ?? snap.projectId, hostedAuthenticated: snap.generation.account === 'ready', mutate: snap.mutate, questionnaire: snap.design, report: snap.liveReport ?? snap.report, onNotice: setReviewNotice }));
  }, []);
  useEffect(() => {
    const onClaim = (ev: Event) => claimGuestDraftToCloud((ev as CustomEvent<{ projectId?: string | null }>).detail?.projectId);
    window.addEventListener('evix:claim-guest-draft', onClaim);
    return () => window.removeEventListener('evix:claim-guest-draft', onClaim);
  }, [claimGuestDraftToCloud]);
  const launchSiliconTheater = useCallback((opts?: { topic?: string; templateKey?: SiliconTemplateKey; size?: number; seed?: number; design?: Questionnaire | null; openCopilot?: boolean }) => {
    const snap = latest.current;
    void loadColdBridge().then(m => m.executeSiliconTheaterLaunchCold({ opts, snapDesign: snap.design, snapReportTitle: snap.liveReport?.title, loadSiliconRuntime: () => { void loadSecondaryPanels().then(s => s.loadSiliconRuntime()); }, ensureTopicDesign: NOOP, updateConfig: setTheaterConfig, setCopilotOpen }));
  }, [setCopilotOpen, setTheaterConfig]);
  const closeSiliconTheater = useCallback(() => setTheaterConfig(prev => (prev.open ? { ...prev, open: false } : prev)), [setTheaterConfig]);
  const stopChoreography = choreo.stop;
  const stopReportRun = useCallback((reason = '已取消运行；原稿已保留。已发出的调用可能仍计费，请核对回执。') => {
    preparingReport.current = null;
    const run = activeReportRun.current;
    if (run) {
    activeReportRun.current = null; run.controller.abort();
    finishCall(run.messageId);
    threads.patch(run.messageId, message => message.role === 'agent' ? { ...message, model: message.model ? { ...message.model, status: 'unknown' } : undefined, turn: { lines: [[span(reason, 'dim')]], chips: [{ label: '核对本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${run.runId}` } }] } } : message);
    setCandidate(previous => previous?.runId === run.runId ? { ...previous, pending: false, failed: reason } : previous);
    setReportWriting(run.scope, previous => ({ ...previous, active: false, phase: 'cancelled' }));
    }
    stopChoreography();
  }, [stopChoreography, finishCall, setReportWriting]);
  useLayoutEffect(() => {
    const scope: ReportRunScope = { owner: owner === 'guest' ? null : owner, epoch: identityEpoch, thread: thread?.id ?? null, project: projectId };
    const run = activeReportRun.current;
    if (run && !sameReportRunScope(run.scope, readReportScope())) stopReportRun('账号、项目或对话已切换。本次运行已停止接收，请核对原对话中的调用回执。');
    else stopChoreography();
    return () => {
    const current = activeReportRun.current;
    if (current && sameReportRunScope(current.scope, scope)) stopReportRun('账号、项目或对话已切换。本次运行已停止接收，请核对原对话中的调用回执。');
    if (preparingReport.current && sameReportRunScope(preparingReport.current.scope, scope)) preparingReport.current = null;
    setReportWriting(scope, null);
    };
  }, [owner, identityEpoch, thread?.id, projectId, readReportScope, stopReportRun, stopChoreography, setReportWriting]);
  useEffect(() => () => { activeReportRun.current?.controller.abort(); activeReportRun.current = null; preparingReport.current = null; }, []);
  const agent = useMemo(() => {
    const currentService = (task: ModelTask, call?:ModelCallId) => resolveStageModelRoute(call??(task==='research'?'research.conversation':task==='questionnaire'?'survey.questionnaire':'report.draft'), latest.current.generation.lists.services, getStageModelPreferences(latest.current.owner)).service;
    const send = (raw: string) => {
    const text = raw.trim(); if (!text) return;
    if (/^[/／]密钥(?:\s|$)|\bsk-[A-Za-z0-9_-]{12,}/u.test(text)) {
    say([span('检测到可能的服务密钥，本条内容未写入对话。请在模型设置中接入服务。', 'dim')]); go('services'); return;
    }
    if (restyle(text)) return;
    if (latest.current.chatMode === 'model' && !/^[/／]/u.test(text)) ask(text); else local(text);
    };
    const restyle = (text: string) => {
    const { outputId, liveReport } = latest.current;
    if (!outputId || !liveReport || !ABOUT_FIGURE_RE.test(text.trim()) || /^[/／]/u.test(text.trim())) return false;
    const exec = (tweakMod: FigureTweakModule, bridgeMod: ColdBridgeModule) =>
    bridgeMod.executeShellFigureRestyle(tweakMod, text, latest.current, turn => threads.append([{ ...stamp(), role: 'user', text }, { ...stamp(), role: 'agent', turn }]));
    if (loadedFigureTweakMod && loadedColdBridgeMod) return exec(loadedFigureTweakMod, loadedColdBridgeMod);
    void Promise.all([loadFigureTweak(), loadColdBridge()]).then(([tm, bm]) => { if (!exec(tm, bm)) { if (latest.current.chatMode === 'model' && !/^[/／]/u.test(text)) ask(text); else local(text); } });
    return true;
    };
    const isAsync = <T,>(v: T | Promise<T>): v is Promise<T> => Boolean(v && typeof (v as Promise<T>).then === 'function');
    const canHandleDirectIntent = (intent: DirectChatToolIntent): boolean => {
    if (intent.kind === 'audit_report_readiness' || intent.kind === 'run_autonomous_audit') return true;
    const { generation: g, projectId: pid } = latest.current;
    return g.account === 'ready' && Boolean(pid && !/^(?:local|demo)/i.test(pid));
    };
    const finishLocal = (text: string, directIntent: DirectChatToolIntent | null, preRouted?: Routed): boolean => {
    const { report, reportSource, design, generation, projectId: activeProjectId, csrfToken: activeCsrf, owner: activeOwner, identityEpoch: activeEpoch, isCurrentAccount: stillSameAccount, blankReport: fallbackBlank } = latest.current;
    const user: Message = { ...stamp(), role: 'user', text };
    if (directIntent) {
      const dispatchDirect = () => void loadSecondaryPanels().then(mod => mod.dispatchDirectChatToolIntent({ user, directIntent, report, blankReport: fallbackBlank, reportSource, design, accountState: generation.account, projects: generation.lists?.projects, activeProjectId, activeCsrf, activeOwner, activeEpoch, stillSameAccount, readLatestProjectId: () => latest.current.projectId, saveArtifact: (title, svg) => saveStudioSvgArtifactRef.current(title, svg), replaceMessage: replace }));
      if (directIntent.kind === 'run_autonomous_audit' && typeof loadColdBridge === 'function') {
        void loadColdBridge().then(m => m.guardPublicAutonomous503Cold({ projectId: activeProjectId, hostedAuthenticated: generation.account === 'ready' })).then(g => { if (g.allowed) dispatchDirect(); else if (g.blockedTurn) threads.append([user, { ...stamp(), role: 'agent', turn: g.blockedTurn }]); });
        return true;
      }
      dispatchDirect();
      return true;
    }
    const routed = preRouted!;
    if ('draft' in routed) { threads.append([user]); askDraft(routed.draft); return false; }
    if ('generate' in routed) {
    const brain = latest.current.effectiveBrain;
    if (generation.account !== 'ready' && brain?.available) {
    const activeThreadId = threads.view(activeOwner).active;
    void loadColdBridge().then(m => m.executeGuestDraftGateCold({ user, brief: routed.generate, provider: brain.provider, model: brain.model, callOwner: activeOwner, callEpoch: activeEpoch, activeThreadId, readLatest: () => latest.current }));
    return false;
    }
    threads.append([user, { ...stamp(), role: 'agent', turn: generation.start(routed.generate) }]);
    return false;
    }
    if ('lookup' in routed) { threads.append([user, { ...stamp(), role: 'pending', query: routed.lookup, explicit: routed.explicit }]); return false; }
    if ('lookupCounty' in routed || 'recommendResource' in routed) {
    const activeThreadId = threads.view(activeOwner).active;
    void loadColdBridge().then(m => m.executeHeavyRoutedLocal({ user, routed, callOwner: activeOwner, callEpoch: activeEpoch, activeThreadId, stillSameAccount, replace, perform }));
    return true;
    }
    threads.append([user, { ...stamp(), role: 'agent', turn: routed.turn }]);
    if (routed.turn.act) perform(routed.turn.act);
    return false;
    };
    const local = (text: string, onSettled?: (handledDirect: boolean) => void): boolean => {
    const routeCtx = () => {
    const { panel, light, theme, traces, held, plan, report, design, dataset } = latest.current;
    return { room: panel, light, theme, traces, results: held, plan, projectTitle: report?.title || design?.title, design, datasetName: dataset?.name };
    };
    const maybeIntent = parseDirectChatToolIntent(text);
    if (isAsync(maybeIntent)) {
    void maybeIntent.then(resolvedIntent => {
    if (resolvedIntent && canHandleDirectIntent(resolvedIntent)) { onSettled?.(finishLocal(text, resolvedIntent)); return; }
    const maybeRouted = route(text, routeCtx());
    if (isAsync(maybeRouted)) void maybeRouted.then(r => { onSettled?.(finishLocal(text, null, r)); });
    else onSettled?.(finishLocal(text, null, maybeRouted));
    });
    return true;
    }
    if (maybeIntent && canHandleDirectIntent(maybeIntent)) { const h = finishLocal(text, maybeIntent); onSettled?.(h); return h; }
    const maybeRouted = route(text, routeCtx());
    if (isAsync(maybeRouted)) { void maybeRouted.then(r => { onSettled?.(finishLocal(text, null, r)); }); return true; }
    const h = finishLocal(text, null, maybeRouted); onSettled?.(h); return h;
    };
    const ask = (text: string) => {
    const { generation, owner, identityEpoch } = latest.current;
    const chatService = currentService('research');
    if (generation.account !== 'ready' || !chatService) {
      local(text, handledDirect => {
        if (handledDirect) return;
        const { generation: curGen, sessionError } = latest.current;
        if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeAskFallbackNoticeCold({ account: curGen.account, sessionError, say }));
      });
      return;
    }
    threads.append([{ ...stamp(), role: 'user', text }]);
    if (text.length > TEXT_LIMIT) { say([span(`模型对话一次最多 ${TEXT_LIMIT} 字，这一句有 ${text.length} 字；请分开发送。`, 'error')]); return; }
    const thread = threads.view(owner).active;
    if (thread && consented.current.has(`${owner}:${identityEpoch}:${thread}:${chatService.id}:${chatService.revision}`)) { turn(text); return; }
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[span('发送给对话服务前请先确认。')]], cards: [{ kind: 'confirm', title: `用“${chatService.label} · ${chatService.model} · v${chatService.revision}”回答`, lines: [[span('本次将发送当前提问、这段对话最近的 '), span(String(HISTORY_LIMIT), 'gold'), span(' 条记录，以及项目照度、盲区、可回溯图表与已登记结果数量的摘要；涉及结果核对时，还会附上已登记结果的标题、方法、有效样本、主要统计量与提醒，以及已确认研究发现的标题与解释。')], [span('问卷原题、原始逐行数据与报告全文均不会外发；服务无法直接改动项目，所有请求的操作仍由本地执行并在改动前向你确认。', 'dim')], [span(`服务读完核查结果后可能继续补充回答，单句提问最多调用 ${MAX_STEPS} 次，费用按所选服务商计费；本段对话后续提问不再重复询问。`, 'dim')]], confirm: { label: '发送', action: { type: 'chat', text, modelBinding: { owner: owner!, identityEpoch, serviceId: chatService.id, serviceRevision: chatService.revision } } }, cancel: '不发送' }] } }]);
    };
    const say = (line: Line, chips?: AgentTurn['chips']) => threads.append([{ ...stamp(), role: 'agent', turn: { lines: [line], chips } }]);
    const turn = (text: string, next?: Chain, selectedService?: Service) => {
    const { panel, light, traces, held, owner, mutate, identityEpoch, isCurrentAccount } = latest.current;
    const callOwner = next?.owner ?? owner, callEpoch = next?.epoch ?? identityEpoch;
    if (!callOwner || !isCurrentAccount(callOwner, callEpoch)) return false;
    const chatService = next?.service ?? selectedService ?? currentService('research');
    if (!chatService) return false;
    const book = threads.view(owner), home = next ? threads.threadOf(next.after) : book.threads.find(t => t.id === book.active);
    if (next && !home) return false;
    const messages = home?.messages ?? [];
    const asked = messages.map(m => m.role === 'user' && m.text === text).lastIndexOf(true);
    const declined = new Set(messages.flatMap((m, i) => m.role === 'agent' && m.answered !== 'confirmed' && m.turn.cards?.some(card => card.kind === 'confirm' && card.confirm.action.type === 'chat') ? [i - 1] : []));
    const said = (next ? messages : messages.slice(0, asked < 0 ? messages.length : asked)).filter((_, i) => !declined.has(i));
    const request: ChatRequest = { schemaVersion: 1, idempotencyKey: crypto.randomUUID(), message: text, history: chatHistory(said.flatMap(chatLine)), context: chatContext(panel, light, traces, held), serviceId: chatService.id, serviceRevision: chatService.revision, consent: true, ...(next ? { step: next.step, toolResults: next.results } : {}) };
    const waiting: Message = { ...stamp(), role: 'agent', model: { service: chatService.label, serviceId: chatService.id, serviceRevision: chatService.revision, provider: chatService.provider, modelName: chatService.model, step: next?.step ?? 1, status: 'running' }, turn: { lines: next ? [[span('正在根据工具结果接着回答…', 'dim')]] : [[span('正在请'), span(`“${chatService.label}”`, 'strong'), span('回答…', 'dim')]] } };
    if (next) threads.appendAfter(next.after, waiting); else threads.append([waiting]);
    const seen = next?.seen ?? new Set<string>();
    startCall(waiting.id, callOwner, callEpoch);
    sendChatTurn(mutate, request).then(receipt => { if (isCurrentAccount(callOwner, callEpoch)) settle(waiting.id, receipt, chatService.label, seen, chatService, callOwner, callEpoch); }, failure => { if (isCurrentAccount(callOwner, callEpoch)) fail(waiting.id, failure, request.idempotencyKey, text); }).finally(() => finishCall(waiting.id));
    return true;
    };
    const mark = (messageId: string, status: NonNullable<ModelCall['status']>, service?: string, step?: number, usage?: TokenUsage | null) =>
    threads.patch(messageId, m => m.role === 'agent' && m.model ? { ...m, model: { ...m.model, ...(service ? { service } : {}), ...(step ? { step } : {}), ...(usage ? { usage } : {}), status } } : m);
    const spent = (usage: TokenUsage | null) => (usage ? [span(' · ', 'dim'), span(usageText(usage), 'dim')] : []);
    const replace = (messageId: string, next: AgentTurn) => threads.patch(messageId, m => m.role === 'agent' ? { ...m, turn: next } : m);
    const settle = (messageId: string, receipt: ChatReceipt, label: string, seen = new Set<string>(), service?: Service, callOwner?: string, callEpoch?: number) => {
    if (receipt.status === 'ready' && receipt.reply) {
    mark(messageId, 'ready', label, receipt.step, receipt.usage);
    replace(messageId, { lines: [...replyLines(receipt.reply), [span('◆ ', 'cyan'), span(`${label} 的回答，未经核实；项目里的数字以工具读到的为准。`, 'dim'), ...spent(receipt.usage)]] });
    const asked = receipt.message;
    if (receipt.droppedActions) threads.appendAfter(messageId, { ...stamp(), role: 'agent', turn: { lines: [[span(`模型还请求了 ${receipt.droppedActions} 个不在清单里的操作，没有执行。`, 'dim')]] } });
    const fresh = receipt.actions.filter(action => { const key = action.tool + JSON.stringify(action.args); return !seen.has(key) && !!seen.add(key); });
    const current = () => !!callOwner && callEpoch !== undefined && latest.current.isCurrentAccount(callOwner, callEpoch) && !!threads.threadOf(messageId);
    void Promise.all(fresh.map(action => run(messageId, action, current))).then(found => {
    if (!current()) return;
    const results = found.filter((r): r is ToolResult => !!r).slice(0, 4);
    if (results.length && asked && service && callOwner && callEpoch !== undefined && receipt.step < MAX_STEPS) turn(asked, { step: receipt.step + 1, results, seen, service, after: messageId, owner: callOwner, epoch: callEpoch });
    });
    } else if (receipt.status === 'failed') {
    mark(messageId, 'failed', label, receipt.step, receipt.usage);
    replace(messageId, { lines: [[span('本轮回复未能完成，', 'error'), span(CHAT_ERRORS[receipt.errorCode ?? ''] ?? '模型服务出错了。'), ...spent(receipt.usage)]], chips: receipt.message ? [{ label: '再问一次', action: { type: 'say', text: receipt.message } }] : undefined });
    } else {
    mark(messageId, 'unknown', label, receipt.step);
    replace(messageId, { lines: [[span('本轮回执状态待核对，', 'error'), span('请求已记下；核对只读取回执，不会再次发起调用。')]], chips: [{ label: '核对回执', action: { type: 'check', turn: receipt.id, message: messageId }, primary: true }] });
    }
    };
    const fail = (messageId: string, failure: unknown, turnId: string, text: string) => {
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeChatFailCold({ messageId, failure, turnId, text, mark: (id, st) => mark(id, st), replace }));
    };
    const check = (turnId: string, messageId: string) => {
    const { owner, identityEpoch, isCurrentAccount } = latest.current;
    const current = () => !!owner && isCurrentAccount(owner, identityEpoch) && !!threads.threadOf(messageId);
    if (!current()) return;
    const sent = threads.find(messageId);
    const label = sent?.role === 'agent' && sent.model ? sent.model.service : UNRECORDED_SERVICE;
    if (sent?.role === 'agent' && !sent.model) threads.patch(messageId, m => m.role === 'agent' ? { ...m, model: { service: label, step: 1, status: 'unknown' } } : m);
    replace(messageId, { lines: [[span('正在核对回执…', 'dim')]] });
    readChatTurn(turnId).then(receipt => { if (current()) settle(messageId, receipt, label, new Set(), undefined, owner!, identityEpoch); }, failure => !current() ? undefined : failure instanceof HostedApiError && failure.status === 404
    ? (mark(messageId, 'refused'), replace(messageId, { lines: [[span('这一轮没有发出，', 'error'), span('没有产生费用，可以再问一次。')]] }))
    : fail(messageId, failure, turnId, ''));
    };
    const askDraft = (nodeId: string, existingOverride?: string) => {
    if (typeof loadedColdBridgeMod !== 'undefined' && !loadedColdBridgeMod && typeof loadColdBridge === 'function') { void loadColdBridge().then(() => askDraft(nodeId, existingOverride)); return; }
    const { generation, held, report, owner, identityEpoch, sessionError } = latest.current;
    const reportService = currentService('report'), title = blueprintNode(nodeId).title;
    if (generation.account !== 'ready' || !held || !report || !reportService) {
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeAskDraftBlockedNoticeCold({ account: generation.account, sessionError, hasHeldAndReport: Boolean(held && report), title, say }));
      return;
    }
    const trimmedOverride = existingOverride?.trim() ? existingOverride.trim().slice(0, 3000) : undefined;
    const appendDraftConsent = (factsCount: number, existingLen: number, outlineLen: number) => {
    const findingsCount = standingFindings(held).length;
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[span('起草本节之前请先确认。')]], cards: [{ kind: 'confirm', title: `用“${reportService.label} · ${reportService.model} · v${reportService.revision}”起草“${title}”`, lines: [ [span('本次将发送本节在报告蓝图里的写作要求（目的、步骤与必备要素）、课题名称与研究目的、'), span(String(factsCount), 'gold'), span(' 条事实（已登记结果的方法、有效样本、统计量与表中数字）、'), span(String(findingsCount), 'gold'), span(` 条已确认研究发现的标题与解释${existingLen ? `、本节已有的 ${existingLen} 字正文` : ''}${outlineLen ? `，以及报告其他 ${outlineLen} 个章节的标题与开头摘录（每节至多 400 字），供这一节概括` : ''}。`)], [span(outlineLen ? '问卷原题、原始逐行数据，以及其他章节超出摘录范围的正文均不会外发。' : '问卷原题、原始逐行数据与报告其他章节的正文均不会外发。', 'dim')], [span('服务只能用事实编号引用数字，自行编造数字的段落将整段丢弃；数字由本地按登记结果填入。拟稿未经核实，经你确认后才写进报告。费用按所选服务商计费。', 'dim')],
    ], confirm: { label: '起草', action: { type: 'draft', node: nodeId, ...(trimmedOverride ? { existingText: trimmedOverride } : {}), modelBinding: { owner: owner!, identityEpoch, serviceId: reportService.id, serviceRevision: reportService.revision } } }, cancel: '不起草' }] } }]);
    };
    const maybeFacts = draftFacts(held, nodeId);
    if (isAsync(maybeFacts)) {
    void Promise.all([ maybeFacts, trimmedOverride ? Promise.resolve(trimmedOverride) : Promise.resolve(sectionText(report, nodeId)), SYNTHESIS_NODES.has(nodeId) ? Promise.resolve(reportOutline(report, nodeId)) : Promise.resolve([]),
    ]).then(([resolvedFacts, resolvedExisting, resolvedOutline]) => {
    if (!owner || !latest.current.isCurrentAccount(owner, identityEpoch)) return;
    appendDraftConsent(resolvedFacts.length, resolvedExisting.length, resolvedOutline.length);
    });
    return;
    }
    const existingVal = trimmedOverride ?? (sectionText(report, nodeId) as string);
    const outlineVal = SYNTHESIS_NODES.has(nodeId) ? (reportOutline(report, nodeId) as { title: string; excerpt: string }[]) : [];
    appendDraftConsent(maybeFacts.length, existingVal.length, outlineVal.length);
    };
    const draftNow = (nodeId: string, binding?: ModelConsentBinding, existingText?: string) => {
    const { held, report, design, mutate, owner, identityEpoch, isCurrentAccount } = latest.current;
    if (!owner || !isCurrentAccount(owner, identityEpoch)) return false;
    const reportService = currentService('report');
    if (!matchesModelConsent(binding, owner, identityEpoch, reportService)) { say([span('模型配置或登录状态已变化，请重新确认本次拟稿。', 'dim')]); askDraft(nodeId, existingText); return false; }
    if (!reportService || !held || !report) { askDraft(nodeId, existingText); return false; }
    const title = blueprintNode(nodeId).title;
    const waiting: Message = { ...stamp(), role: 'agent', model: { service: reportService.label, serviceId: reportService.id, serviceRevision: reportService.revision, provider: reportService.provider, modelName: reportService.model, step: 1, status: 'running' }, turn: { lines: [[span('正在请'), span(`“${reportService.label}”`, 'strong'), span(`起草“${title}”…`, 'dim')]] } };
    threads.append([waiting]);
    startCall(waiting.id, owner, identityEpoch);
    const dispatchBuilt = (built: { request: DraftRequest; facts: Fact[] }) => {
    sendDraft(mutate, built.request).then(receipt => { if (owner && isCurrentAccount(owner, identityEpoch)) settleDraft(waiting.id, receipt, reportService.label, nodeId, built.facts); }, failure => { if (owner && isCurrentAccount(owner, identityEpoch)) failDraft(waiting.id, failure, built.request.idempotencyKey, nodeId, built.facts); }).finally(() => finishCall(waiting.id));
    };
    const maybeBuilt = draftRequest({ nodeId, held, content: report, design, service: reportService, existingText });
    if (isAsync(maybeBuilt)) {
    void maybeBuilt.then(built => {
    if (!owner || !isCurrentAccount(owner, identityEpoch)) { finishCall(waiting.id); return; }
    dispatchBuilt(built);
    }, failure => {
    if (owner && isCurrentAccount(owner, identityEpoch)) failDraft(waiting.id, failure, crypto.randomUUID(), nodeId, []);
    finishCall(waiting.id);
    });
    return true;
    }
    dispatchBuilt(maybeBuilt);
    return true;
    };
    const settleDraft = (messageId: string, receipt: DraftReceipt, label: string, nodeId: string, facts: Fact[]) => {
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeSettleDraftCold({ messageId, receipt, label, nodeId, facts, mark, replace }));
    };
    const failDraft = (messageId: string, failure: unknown, draftId: string, nodeId: string, facts: Fact[]) => {
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeDraftFailCold({ messageId, failure, draftId, nodeId, facts, mark: (id, st) => mark(id, st), replace }));
    };
    const checkDraft = (draftId: string, messageId: string, nodeId: string, facts: Fact[]) => {
      const { owner, identityEpoch, isCurrentAccount } = latest.current;
      const current = () => !!owner && isCurrentAccount(owner, identityEpoch) && !!threads.threadOf(messageId);
      const findLabel = () => { const sent = threads.find(messageId); return sent?.role === 'agent' && sent.model ? sent.model.service : UNRECORDED_SERVICE; };
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeCheckDraftCold({ draftId, messageId, nodeId, facts, isCurrent: current, findLabel, readDraft, mark, replace }));
    };
    const knowledgeReady = async (current: () => boolean, limit = 10_000) => {
    for (const started = Date.now(); current() && !latest.current.knowledge.ready && Date.now() - started < limit;) await new Promise(resolve => setTimeout(resolve, 250));
    return current() && latest.current.knowledge.ready;
    };
    const run = async (afterId: string, action: ChatAction, current: () => boolean): Promise<ToolResult | null> => {
    if (!current()) return null;
    const { panel, light, theme, traces, held, plan, report, design, dataset, generation, knowledge } = latest.current;
    const rawRouted = toolTurn(action, { room: panel, light, theme, traces, results: held, plan, projectTitle: report?.title || design?.title, design, datasetName: dataset?.name });
    const routed = isAsync(rawRouted) ? await rawRouted : rawRouted;
    if ('draft' in routed) { askDraft(routed.draft); return null; }
    if ('generate' in routed) { threads.appendAfter(afterId, { ...stamp(), role: 'agent', turn: generation.start(routed.generate) }); return null; }
    if ('lookup' in routed) {
    let found: AgentTurn;
    if (!(knowledge.ready || await knowledgeReady(current))) found = { lines: [[span('知识镜还在加载，这次没有查到“', 'dim'), span(routed.lookup, 'strong'), span('”，稍后可以再问。', 'dim')]] };
    else {
    if (!current()) return null;
    try {
    const hits = await latest.current.knowledge.search(routed.lookup);
    const rawFound = lookupTurn(routed.lookup, hits, routed.explicit);
    found = isAsync(rawFound) ? await rawFound : rawFound;
    }
    catch { found = { lines: [[span('知识镜暂时没有回应，请稍后再问。', 'error')]] }; }
    }
    if (!current()) return null;
    threads.appendAfter(afterId, { ...stamp(), role: 'agent', turn: found });
    return { tool: 'lookup', text: turnText(found) };
    }
    if ('lookupCounty' in routed || 'recommendResource' in routed) {
    const turnOut = await (await loadColdBridge()).executeHeavyRoutedTurn(routed, '资料库检索暂时没有回应，请稍后再试。');
    if (!current()) return null;
    threads.appendAfter(afterId, { ...stamp(), role: 'agent', turn: turnOut });
    if (turnOut.act) perform(turnOut.act);
    return isResultTool(action.tool) ? { tool: action.tool, text: turnText(turnOut) } : null;
    }
    threads.appendAfter(afterId, { ...stamp(), role: 'agent', turn: routed.turn });
    if (routed.turn.act) perform(routed.turn.act);
    return isResultTool(action.tool) ? { tool: action.tool, text: turnText(routed.turn) } : null;
    };
    const perform = (action: AgentAction) => {
    switch (action.type) {
    case 'open': go(action.room); break;
    case 'stage': setStage(action.stage); break;
    case 'theme': saveTheme(action.theme); break;
    case 'search': latest.current.knowledge.openSearch(); break;
    case 'entry': latest.current.knowledge.open(action.id); break;
    case 'clear': { const active = threads.view(latest.current.owner).active; if (active) threads.remove(active); focusInput(); break; }
    case 'href':
    if (action.href.startsWith('#')) {
    window.location.assign(action.href);
    } else if (/^\/(?!\/)/.test(action.href)) {
    if (action.href.startsWith('/api/')) window.open(action.href, '_blank', 'noopener,noreferrer');
    else window.location.assign(action.href);
    }
    break;
    case 'say': send(action.text); break;
    case 'chat': {
    const { owner, identityEpoch } = latest.current, thread = threads.view(owner).active;
    const chatService = currentService('research');
    if (!matchesModelConsent(action.modelBinding, owner, identityEpoch, chatService)) { say([span('模型配置或登录状态已变化，请重新确认发送。', 'dim')]); ask(action.text); return false; }
    const started = turn(action.text, undefined, chatService ?? undefined);
    if (started && thread && chatService) consented.current.add(`${owner}:${identityEpoch}:${thread}:${chatService.id}:${chatService.revision}`);
    return started;
    }
    case 'check': check(action.turn, action.message); break;
    case 'draft': return draftNow(action.node, action.modelBinding, action.existingText);
    case 'draftSection': { askDraft(action.node, action.draft); break; }
    case 'checkDraft': checkDraft(action.draft, action.message, action.node, action.facts); break;
    case 'adopt': {
      const { liveReport, owner: adoptOwner, identityEpoch: adoptEpoch, isCurrentAccount: adoptSame } = latest.current;
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeAdoptSectionCold({ node: action.node, paragraphs: action.paragraphs, cited: action.cited, liveReport, isStillSame: () => !adoptOwner || adoptSame(adoptOwner, adoptEpoch), readFacts: typeof draftFacts === 'function' ? draftFacts : undefined, sendToReport, goEditor: () => go('editor'), say }));
      break;
    }
    case 'place':
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executePlaceResultsCold({ results: action.results, sendToReport, goEditor: () => go('editor'), say }));
      break;
    case 'setApiKey':
      if (typeof loadColdBridge === 'function') void loadColdBridge().then(m => m.executeSetApiKeyNoticeCold({ say, goServices: () => go('services') }));
      break;
    case 'generateFullReport': {
    if (activeReportRun.current || preparingReport.current) { say([span('当前已有候选稿任务在准备或生成，请等待完成或取消运行。', 'dim')]); break; }
    const current = latest.current;
    const service = currentService('report','report.full');
    if (!current.owner || current.owner === 'guest' || current.generation.account !== 'ready' || !service || !current.csrfToken) {
    const unauthed = !current.owner || current.owner === 'guest' || current.generation.account !== 'ready' || !current.csrfToken;
    if (unauthed) {
    const userSource = hasUserResearchSource(current.reportSource);
    const alreadyDemo = current.reportSource.dataset?.kind === 'simulated';
    say( [span(alreadyDemo
    ? '当前工作区已生成完整教学样板成稿，可直接查阅右侧排版并导出可编辑文档或学术排版稿；如需在线服务逐章精修改写，请先登录并在“模型设置”中启用写作服务。'
    : '在线逐章扩写需先登录并在“模型设置”中启用写作服务；若暂不连接在线服务，也可先使用“教学模拟研究”生成完整定量教学样板。', 'dim')], [ ...(!alreadyDemo && !userSource ? [{ label: '生成教学模拟样板', action: { type: 'loadBenchmark' as const, benchmarkId: 'current' }, primary: true as const }] : []), { label: '邮箱登录 ↗', action: { type: 'href' as const, href: '/login?next=/agent' }, ...((alreadyDemo || userSource) ? { primary: true as const } : {}) }, { label: '打开模型设置', action: { type: 'open' as const, room: 'services' as const } },
    ],
    );
    } else {
    say([span('请在“模型设置”选择或启用支持报告生成的模型服务。', 'dim')], [{ label: '打开模型设置', action: { type: 'open', room: 'services' }, primary: true }]);
    go('services');
    }
    break;
    }
    const requestScope = readReportScope();
    if (requestScope.owner !== current.owner || requestScope.epoch !== current.identityEpoch || requestScope.project !== current.projectId) {
    say([span('登录或项目已变化，请等待当前资料就绪后重新生成。', 'dim')]); break;
    }
    const source = current.reportSource;
    if (source.inputPending) { say([span('原稿或研究资料仍在载入，请等待载入完成后再生成。', 'dim')]); break; }
    const mode = action.mode ?? (source.dataset?.kind === 'simulated' ? 'demonstration' : source.dataset ? 'empirical' : 'plan');
    if (mode === 'demonstration' && hasUserResearchSource(source)) {
    say([span('当前工作区已有用户资料。请新建空白项目载入教学模拟，避免混用研究来源。', 'dim')]); go('workspace'); break;
    }
    if (mode !== 'demonstration' && !source.design) {
    say([span('先完成调查设计，再以当前资料生成研究方案或实证候选稿。空白工作区也可明确载入教学模拟。', 'dim')], [{ label: '打开调查设计', action: { type: 'open', room: 'design' }, primary: true }, { label: '教学模拟', action: { type: 'generateFullReport', topic: action.topic, mode: 'demonstration' } }]); break;
    }
    if (mode === 'empirical' && !current.projectId) { say([span('真实资料报告需要先关联一个项目，以便核对调用归属和资料版本。', 'dim')]); go('workspace'); break; }
    const placeholderTitle = blankReport.title;
    const usable = (value?: string | null) => { const v = (value ?? '').trim(); return v && v !== placeholderTitle ? v : ''; };
    const projectTitle = current.generation.lists?.projects?.find(p => p.id === current.projectId)?.title;
    const topic = (usable(action.topic) || usable(source.design?.title) || usable(projectTitle) || usable(source.report?.title) || '当前研究课题').slice(0, 160);
    const before = source.report ?? blankReport;
    const base = source.design && (mode !== 'demonstration' || source.dataset?.kind === 'simulated') ? { design: source.design, dataset: source.dataset, report: before } : undefined;
    const sourceKey = reportSourceKey(source), scope = current.reportScope, callOwner = current.owner, callEpoch = current.identityEpoch;
    const preparation = { id: crypto.randomUUID(), scope: { ...requestScope } };
    preparingReport.current = preparation;
    setCopilotOpen(true);
    void (async () => {
    let handle: ReportRunHandle | null = null;
    try {
    const activeSteering = latest.current.steeringNotes ?? [];
    const inputRevision = await fullReportInputRevision({ topic, mode, base, ...(activeSteering.length ? { steeringNotes: activeSteering } : {}) });
    if (preparingReport.current !== preparation || !sameReportRunScope(requestScope, readReportScope()) || reportSourceKey(latest.current.reportSource) !== sourceKey) return;
    const selected = currentService('report','report.full');
    if (!selected || selected.id !== service.id || selected.revision !== service.revision) { say([span('报告模型配置已变化，请重新点击生成并核对服务。', 'dim')]); return; }
    if (!matchesModelConsent(action.modelBinding, callOwner, callEpoch, service) || action.inputRevision !== inputRevision) {
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[span('生成独立候选稿前请先核对本次范围。')]], cards: [{ kind: 'confirm', title: `${REPORT_MODES[mode]} · ${service.label} · ${service.model} · v${service.revision}`, lines: [ [span(`本次围绕“${topic}”生成独立候选稿，审阅差异后再决定是否采纳。`)], [span(`纳入依据包括${base ? `当前调查设计、${source.dataset ? `${source.dataset.table.rows.length} 行${source.dataset.kind === 'simulated' ? '模拟' : '用户'}数据的本地统计结果` : '无采集数据'}、原稿正文与已登记证据` : '由课题构建并明确标注的教学模拟资料'}。`)], [span('系统会核对问卷、数据指纹及登记结果；写作服务仅接收研究设计、章节上下文和证据摘要，原始逐行作答不会外发。', 'dim')], [span('全篇共覆盖 28 个核心章节节点，支持并发起草与自动校验返修。用量按服务商实际回执显示，费用以服务商账单为准。', 'dim')], [span('资料、问卷或模型配置变更后会自动要求重新确认，确保候选稿与当前研究口径一致。', 'dim')],
    ], confirm: { label: '确认并生成候选稿', action: { ...action, topic, mode, inputRevision, modelBinding: { owner: callOwner, identityEpoch: callEpoch, serviceId: service.id, serviceRevision: service.revision } } }, cancel: '暂不发送' }] } }]);
    return;
    }
    const runId = crypto.randomUUID(), controller = new AbortController();
    const waiting: Message = { ...stamp(), role: 'agent', model: { service: service.label, serviceId: service.id, serviceRevision: service.revision, provider: service.provider, modelName: service.model, reportRunId: runId, step: 1, status: 'running' }, turn: { lines: [[span(`正在生成“${topic}”的独立候选稿。原稿保持在编辑器中。`, 'dim')]], chips: [{ label: '查看本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${runId}` } }] } };
    threads.append([waiting]);
    const runScope = { ...requestScope, thread: threads.threadOf(waiting.id)?.id ?? null };
    handle = { runId, scope: runScope, owner: callOwner, epoch: callEpoch, threadId: runScope.thread, messageId: waiting.id, controller };
    activeReportRun.current = handle;
    startCall(waiting.id, callOwner, callEpoch);
    const run = handle;
    const stillCurrent = () => activeReportRun.current === run && !controller.signal.aborted && sameReportRunScope(run.scope, readReportScope()) && !!threads.threadOf(waiting.id);
    if (!stillCurrent()) { mark(waiting.id, 'refused'); replace(waiting.id, { lines: [[span('项目或对话已变化，本次尚未发送模型请求。', 'dim')]] }); return; }
    setCandidate({ runId, scope, threadId: handle.threadId, sourceKey, source, mode, before, preview: before, pending: true, receipts: [] });
    setLockedSections({ runId, ids: [] }); setReviewNotice('');
    setStage('paper'); closePanel(); setCopilotOpen(false); choreo.stop();
    setReportWriting(run.scope, { active: true, phase: 'contract', completed: 0, total: 0, paragraphs: 0, facts: 0, lastSectionId: null, lastSectionTitle: '', topicTitle: topic, autoFollow: autoFollowRef.current });
    const seenSections = new Map<string, { paragraphs: number; facts: string[] }>();
    const hostFullReport = globalThis as { requestFullReport?: FullReportClientModule['requestFullReport'];
    };
    let dispatchFullReport = hostFullReport.requestFullReport;
    if (!dispatchFullReport) {
    dispatchFullReport = (await loadFullReportClient()).requestFullReport;
    if (!stillCurrent()) return;
    }
    const result = await dispatchFullReport({ schemaVersion: 1, runId, projectId: current.projectId, inputRevision, serviceId: service.id, serviceRevision: service.revision, consent: true, topic, mode, base, ...(activeSteering.length ? { steeringNotes: activeSteering } : {}), stream: true, concurrency: 3 }, { csrfToken: current.csrfToken!, signal: controller.signal, onEvent: (event: ReportStreamEvent) => {
    if (!stillCurrent()) return;
    if (event.type === 'receipt') {
    setCandidate(previous => previous?.runId === runId ? { ...previous, receipts: [...previous.receipts.filter(receipt => receipt.id !== event.id), { id: event.id, nodeId: event.nodeId, status: event.status }] } : previous);
    return;
    }
    if (event.type === 'evidence_gap') {
    const gapMsg = event.phase === 'gap_detected'
    ? `检测到 ${Math.max(1, event.count ?? 1)} 处待补充的数据分析项，正在自动补跑统计结果…`
    : event.phase === 'gap_supplemented'
    ? `已自动补充 ${event.count ?? 0} 项统计结果，继续按实证数据撰写章节…`
    : '已基于现有统计结果继续撰写报告章节…';
    replace(waiting.id, { lines: [[span(gapMsg, 'dim')]], chips: [{ label: '查看本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${runId}` } }] });
    return;
    }
    if (event.report || event.pack) setCandidate(previous => previous?.runId === runId ? { ...previous, preview: event.report ?? event.pack!.report } : previous);
    if (event.sectionId && event.trace) seenSections.set(event.sectionId, { paragraphs: event.trace.status === 'llm_generated' ? event.trace.keptParagraphs : 0, facts: event.trace.status === 'llm_generated' ? event.trace.citedFacts : [] });
    const sections = [...seenSections.values()];
    setReportWriting(run.scope, previous => ({ ...previous, phase: event.phase, completed: event.completed, total: event.total, paragraphs: sections.reduce((sum, section) => sum + section.paragraphs, 0), facts: new Set(sections.flatMap(section => section.facts)).size, lastSectionId: event.sectionId ?? previous.lastSectionId, lastSectionTitle: event.title ?? previous.lastSectionTitle, autoFollow: autoFollowRef.current }));
    if (event.type === 'section' && event.report && event.sectionId) {
    const section = event.report.report.find(item => item.id === event.sectionId);
    if (section && event.trace?.status === 'llm_generated') choreo.animateIncomingSection(section, event.report);
    if (autoFollowRef.current) pickSection(event.sectionId);
    }
    if (event.type === 'repair' && event.report && event.revisions?.length) choreo.runReviewAndFormatChoreography(event.report, event.revisions);
    replace(waiting.id, { lines: [[span(`候选稿已处理 ${event.completed}/${event.total} 节；所有内容仍待完整检查与审阅。`, 'dim')]], chips: [{ label: '查看本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${runId}` } }] });
    },
    });
    if (!stillCurrent()) return;
    setCandidate(previous => previous?.runId === runId ? { ...previous, preview: result.report, pack: result.pack, result, pending: false } : previous);
    setReportWriting(run.scope, previous => ({ ...previous, active: false, phase: 'done', completed: result.summary.totalSectionsGenerated, total: result.summary.totalSectionsGenerated, paragraphs: result.summary.totalParagraphsWritten, facts: result.summary.totalFactsCited }));
    mark(waiting.id, result.summary.llmSuccessCount > 0 ? 'ready' : 'failed', undefined, undefined, result.summary.usageReported ? { inputTokens: result.summary.promptTokens, outputTokens: result.summary.completionTokens } : undefined);
    replace(waiting.id, { lines: [[span(`本轮模型写成 ${result.summary.llmSuccessCount}/${result.summary.totalSectionsGenerated} 节，${result.summary.fallbackCount} 节待补写。`, 'strong')], [span(result.quality.status === 'blocked' ? '存在阻断项，暂不能采纳。请查看候选稿审阅工作台。' : '候选稿已就绪，请检查证据、实际修订和原稿差异后采纳。', 'dim')], [span(result.summary.usageReported ? `服务商报告输入 ${result.summary.promptTokens} / 输出 ${result.summary.completionTokens} 词元。` : '服务商未完整报告用量；未推算词元或费用。', 'dim')]], chips: [{ label: '查看本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${runId}` } }] });
    if (result.revisions.length) choreo.runReviewAndFormatChoreography(result.report, result.revisions); else choreo.stop();
    } catch (error) {
    if (!handle) { if (sameReportRunScope(requestScope, readReportScope())) say([span('无法核对本次资料版本，尚未启动生成。请重新检查资料。', 'error')]); return; }
    if (activeReportRun.current !== handle || handle.controller.signal.aborted || !sameReportRunScope(handle.scope, readReportScope()) || !threads.threadOf(handle.messageId)) return;
    const notice = error instanceof HostedApiError ? error.message : '连接或结果校验未完成，原稿已保留。请先核对本轮调用回执。';
    setCandidate(previous => previous?.runId === handle!.runId ? { ...previous, pending: false, failed: notice } : previous);
    setReportWriting(handle.scope, previous => ({ ...previous, active: false, phase: 'failed' })); choreo.stop();
    const resolveFailureStatus = (globalThis as { fullReportFailureStatus?: FullReportClientModule['fullReportFailureStatus'] }).fullReportFailureStatus ?? (typeof loadedFullReportClientMod !== 'undefined' && loadedFullReportClientMod ? loadedFullReportClientMod.fullReportFailureStatus : (err: unknown): 'refused' | 'unknown' => err instanceof HostedApiError && err.status >= 400 && err.status < 500 ? 'refused' : 'unknown');
    mark(handle.messageId, resolveFailureStatus(error));
    replace(handle.messageId, { lines: [[span(notice, 'error')]], chips: [{ label: '核对本轮运行回执', action: { type: 'href', href: `/api/agent/report-runs/${handle.runId}` } }] });
    } finally {
    if (handle) finishCall(handle.messageId);
    if (handle && activeReportRun.current === handle) activeReportRun.current = null;
    if (preparingReport.current === preparation) preparingReport.current = null;
    }
    })();
    break;
    }
    case 'loadBenchmark': {
    const snap = latest.current, busyOrUser = Boolean(activeReportRun.current || hasUserResearchSource(snap.reportSource));
    const activeThread = threads.view(snap.owner).active;
    void loadColdBridge().then(m => m.executeLoadBenchmarkCold({ benchmarkId: action.benchmarkId, busyOrHasUserSource: busyOrUser, scope: snap.reportScope, activeThread, readLatestScope: () => ({ reportScope: latest.current.reportScope, owner: latest.current.owner }), setStagePaperAndClose: () => { setStage('paper'); closePanel(); }, loadBenchmark, onLoadedClearCandidate: () => { setCandidate(null); choreo.stop(); }, say }));
    break;
    }
    case 'insertStudioBlock':
    case 'insertReference':
    case 'insertFinding': {
    void loadComposerDeferred().then(mod => mod.dispatchStudioInsertAction(action, { sendToReport, setStage, closePanel, say: line => say(line) }));
    break;
    }
    case 'draftLocalQuestionnaire': { void executeLocalQuestionnaireDraft({ brief: action.brief, readLatest: () => latest.current, go }); break; }
    case 'siliconTheater': { launchSiliconTheater({ topic: action.topic, templateKey: action.templateKey, size: action.size, design: action.design, openCopilot: false }); break; }
    }
    };
    const answer = (id: string, answered: 'confirmed' | 'cancelled', action?: AgentAction) => {
    if (answered === 'confirmed' && action && (action.type === 'chat' || action.type === 'draft')) {
    const accepted = perform(action);
    threads.patch(id, m => m.role === 'agent' ? { ...m, answered: accepted === false ? 'cancelled' : 'confirmed' } : m);
    return;
    }
    threads.patch(id, m => m.role === 'agent' ? { ...m, answered } : m);
    if (answered === 'confirmed' && action) perform(action); else focusInput();
    };
    return { send, perform, answer };
  }, [go, closePanel, setStage, pickSection, focusInput, sendToReport, loadBenchmark, choreo, blankReport, readReportScope, setReportWriting, startCall, finishCall, launchSiliconTheater]);
  const runBrainConversation = useCallback(async (rawText: string) => {
    const mod = await loadAgentShellDeferred();
    await mod.executeBrainConversationDeferred({ rawText, effectiveBrain, customBrain, readLatest: () => latest.current, readWorkspaceIdentity, chatLine, abortPrevAndAssign: c => { brainAbortRef.current?.abort(); brainAbortRef.current = c; }, clearControllerIfSame: c => { if (brainAbortRef.current === c) brainAbortRef.current = null; }, startCall, finishCall, commitAutonomousRun, saveStudioSvgArtifact: (t, svg) => saveStudioSvgArtifactRef.current(t, svg), performAgentAction: act => agent.perform(act), setCopilotOpen, launchSiliconTheater });
  }, [agent, commitAutonomousRun, customBrain, effectiveBrain, finishCall, launchSiliconTheater, readWorkspaceIdentity, setCopilotOpen, startCall]);
  const dispatchUserMessage = useCallback((raw: string) => {
    const text = raw.trim(); if (!text) return;
    const snap = latest.current;
    if (snap.stage !== 'chat' || snap.expanded) setCopilotOpen(true);
    if (/^[/／]密钥(?:\s|$)|\bsk-[A-Za-z0-9_-]{12,}/u.test(text) || /^[/／]/u.test(text) || snap.chatMode === 'command' || (snap.generation.account === 'ready' && snap.chatService)) { agent.send(text); return; }
    const openResult = snap.outputId && snap.liveReport ? snap.liveReport.quality?.results.find(r => r.id === snap.outputId) : undefined;
    if (openResult && ABOUT_FIGURE_RE.test(text)) {
      if (loadedFigureTweakMod) { if (loadedFigureTweakMod.parseFigureRequest(text)) { agent.send(text); return; } }
      else { void loadFigureTweak().then(m => { if (m.parseFigureRequest(text)) agent.send(text); else if (effectiveBrain.available) void runBrainConversation(text); else agent.send(text); }); return; }
    }
    if (effectiveBrain.available) void runBrainConversation(text); else agent.send(text);
  }, [agent, effectiveBrain.available, runBrainConversation, setCopilotOpen]);
  const performAction = useCallback((a: AgentAction) => { if (a.type === 'say') dispatchUserMessage(a.text); else agent.perform(a); }, [agent, dispatchUserMessage]);
  const sendRef = useRef(dispatchUserMessage);
  useLayoutEffect(() => { sendRef.current = dispatchUserMessage; }, [dispatchUserMessage]);
  const handoffTextRef = useRef<string | null>(null);
  useEffect(() => {
    if (!owner) return;
    let dispose: (() => void) | null = null, alive = true;
    void loadColdBridge().then(m => { if (alive) dispose = m.consumeInitialAgentHandoffCold({ storageKey: HANDOFF_STORAGE_KEY, readBuffered: () => handoffTextRef.current, writeBuffered: v => { handoffTextRef.current = v; }, onDispatch: t => { setStage('chat'); sendRef.current(t); } }); });
    return () => { alive = false; dispose?.(); };
  }, [owner, setStage]);
  const insertIntoSection = useCallback((items: InsertItem[]) => { void loadColdBridge().then(m => m.executeInsertIntoSectionCold({ visibleCandidateBusy: !!visibleCandidate, sections: paperContent.report, pickedSection, items, sendToReport })); }, [paperContent.report, pickedSection, sendToReport, visibleCandidate]);
  const sayFromTool = useCallback((t: string) => { setCopilotOpen(true); dispatchUserMessage(t); }, [dispatchUserMessage, setCopilotOpen]);
  const sendFromDock = useCallback((t: string) => dispatchUserMessage(t), [dispatchUserMessage]);
  const pendingLookup = useMemo(() => book.threads.flatMap(t => t.messages).find(m => m.role === 'pending'), [book]);
  const { ready: knowledgeReady, search } = knowledge;
  useEffect(() => {
    if (pendingLookup?.role !== 'pending' || !knowledgeReady) return;
    let live = true;
    void loadColdBridge().then(m => m.executePendingKnowledgeLookupCold({ id: pendingLookup.id, query: pendingLookup.query, explicit: pendingLookup.explicit, search, isLive: () => live }));
    return () => { live = false; };
  }, [pendingLookup, knowledgeReady, search]);
  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault(); const h = e.currentTarget, pid = e.pointerId; try { h.setPointerCapture?.(pid); } catch {}
    void loadComposerDeferred().then(m => m.beginShellPanelResizeDrag({ startX: e.clientX, startWidth: Math.min(panelWidth, available), sideReserve: sideOpen ? (activeStudio ? 412 : SIDEBAR) : 0, panelKey: PANEL_KEY, panelEl: artifactPanelRef.current, handleEl: h, pointerId: pid, setDragging, setPanelWidth }));
  };
  const resetResize = () => { void loadComposerDeferred().then(m => m.resetShellPanelResizeWidth({ panelEl: artifactPanelRef.current, panelKey: PANEL_KEY, defaultWidth: defPanelW, setPanelWidth })); };
  const services = eligibleModelServices('research', lists.services).map(s => ({ id: s.id, label: s.label, detail: `${s.model} · v${s.revision}` }));
  const email = account?.user?.email ?? '';
  const here = panel ? roomById(panel) : null, lit = panel ? findRoomLight(light, panel) : null;
  const outputs = [...(held?.results ?? [])].reverse().map(r => ({ id: r.id, title: r.title, detail: `${activeColdBridge?.METHOD_LABELS[r.method] ?? r.method} · 有效样本 ${r.n}` }));
  const stages = STAGES.map(id => ({ id, name: roomById(id).name, glyph: roomById(id).glyph, score: findRoomLight(light, id)?.score ?? null }));
  const running = messages.find(m => m.role === 'agent' && m.model?.status === 'running') as Extract<Message, { role: 'agent' }> | undefined;
  const looking = messages.some(m => m.role === 'pending');
  const spent = messages.reduce((sum, m) => m.role === 'agent' && m.model?.usage ? { inputTokens: sum.inputTokens + m.model.usage.inputTokens, outputTokens: sum.outputTokens + m.model.usage.outputTokens } : sum, { inputTokens: 0, outputTokens: 0 });
  const today = useSyncExternalStore(subscribeNothing, startOfToday, () => 0);
  const todayTokens = book.threads.reduce((total, t) => total + t.messages.reduce((sum, m) => m.role === 'agent' && m.at >= today && m.model?.usage ? sum + m.model.usage.inputTokens + m.model.usage.outputTokens : sum, 0), 0);
  const exportThread = thread && messages.length > 0 ? () => { void loadAgentShellDeferred().then(mod => mod.exportConversationMarkdownDownload(thread)); } : null;
  const studioPreviewKey = useMemo(() => JSON.stringify([visibleCandidate?.runId ?? null, paperContent]), [visibleCandidate?.runId, paperContent]);
  const studioIdentity = useMemo<StudioPublicationIdentity>(() => ({ owner, epoch: identityEpoch, thread: artifactThreadId || null, project: artifactProjectId, sourceKey, previewKey: studioPreviewKey, pending: !!reportSource.inputPending || !!visibleCandidate?.pending || !!liveWriting?.active }), [owner, identityEpoch, artifactThreadId, artifactProjectId, sourceKey, studioPreviewKey, reportSource.inputPending, visibleCandidate?.pending, liveWriting?.active]);
  const latestStudioIdentity = useRef(studioIdentity);
  useLayoutEffect(() => { latestStudioIdentity.current = studioIdentity; }, [studioIdentity]);
  const commitStudioReport = useCallback((nextContent: EditorContent, message: string, nextDesign?: Questionnaire | null) => {
    const capturedIdentity = studioIdentity, capturedCandidate = visibleCandidate, capturedSource = reportSource;
    void loadColdBridge().then(m => m.executeStudioReportCommitCold({ capturedIdentity, latestIdentity: () => latestStudioIdentity.current, readWorkspaceIdentity, readLatestSourceKey: () => reportSourceKey(latest.current.reportSource), capturedCandidate, capturedSource, nextContent, message, nextDesign, applyCandidate, setReviewNotice, setStagePaper: () => setStage('paper'), patchCandidatePreview: (cand, next) => setCandidate(prev => prev?.runId === cand.runId && prev.preview === cand.preview ? { ...prev, preview: next, ...(prev.pack ? { pack: { ...prev.pack, report: next } } : {}) } : prev) }));
  }, [applyCandidate, readWorkspaceIdentity, reportSource, setStage, studioIdentity, visibleCandidate]);
  const saveStudioSvgArtifact = useCallback((title: string, svg: string) => {
    const capturedIdentity = studioIdentity;
    void loadColdBridge().then(m => m.executeStudioSvgSaveCold({ capturedIdentity, latestIdentity: () => latestStudioIdentity.current, readWorkspaceIdentity, readLatestSourceKey: () => reportSourceKey(latest.current.reportSource), title, svg, onImport: file => onArtifactImport(file, 'diagram', { origin: '证见创作工坊', classification: 'simulated' }) }));
  }, [onArtifactImport, readWorkspaceIdentity, studioIdentity]);
  useLayoutEffect(() => { saveStudioSvgArtifactRef.current = saveStudioSvgArtifact; });
  const addSteeringNote = useCallback((raw: string) => { const clean = raw.trim(); if (clean) setSteeringNotes(prev => (prev.includes(clean) ? prev : [...prev.slice(-7), clean])); }, []);
  const rewriteSectionWithIdea = useCallback((sectionId: string, quote: string, idea: string) => {
    void loadColdBridge().then(m => m.executeRewriteSectionWithIdeaCold({ sections: paperContent.report, sectionId, quote, idea, addSteeringNote, markAnnotationApplied: (sid, n) => setAnnotations(prev => prev.map(a => a.sectionId === sid && a.note === n ? { ...a, status: 'applied' } : a)), sayFromTool }));
  }, [paperContent.report, addSteeringNote, sayFromTool]);
  const handlePaperEdit = useCallback(() => {
    void loadColdBridge().then(m => m.executePaperEditGuardCold({ hasVisibleCandidate: !!visibleCandidate, scrollTopPaper: () => paperRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), setReviewNotice, goEditor: () => go('editor') }));
  }, [visibleCandidate, go]);
  const mountChoreoBridge = visited.includes('editor') || stage === 'paper' || !!liveWriting?.active || artifactOpen;
  const mountRevisionBridge = visited.includes('editor') || stage === 'paper';
  const mountGenBridge = generationAccount === 'ready' || needGenBridge || messages.length > 0;
  const hideChatColumn = stage !== 'chat' || (expanded && !!panel);
  const overlayDock = hideChatColumn || researchOpen;
  const hasRightSidePanel = !(expanded && panel) && (panel || output || inspecting || artifactOpen);
  const dockPanelReserve = hasRightSidePanel ? (artifactOpen ? 360 : inspecting ? INSPECTOR : panelWidth) + 8 : 0;
  const composerElement = <Composer key="persistent-agent-composer" onDraftWriter={registerDraftWriter} onSend={sendFromDock} inputRef={inputRef} account={generationAccount} onNeedLists={() => loadLists(true)} projects={projects} projectId={projectId} onProject={threads.setProject} services={services} serviceId={chatService?.id ?? ''} onService={id => setStageModelPreference(owner, 'research.conversation', id || null)} mode={chatMode} onMode={setChatMode} chatLabel={chatService?.label ?? ''} onOpen={go} brainInfo={{ available: effectiveBrain.available, provider: effectiveBrain.provider, model: effectiveBrain.model, source: effectiveBrain.source, toolsCount: DEFAULT_AGENT_TOOLS_COUNT, onConfigureBrain: () => setBrainModalOpen(true), onToggleTools: () => setBrainModalOpen(true) }} />;
  return <WorkbenchNavProvider value={nav}>
    <div className={`workbench ${styles.shell}`} data-theme={theme} data-side={sideOpen ? 'open' : 'closed'} data-panel={panel ?? (output ? 'output' : 'none')} data-expanded={expanded && !!panel} data-studio-open={activeStudio ? 'true' : undefined} data-dragging={dragging ? 'true' : undefined} style={dockPanelReserve ? { ['--dock-panel' as string]: `${dockPanelReserve}px` } : undefined}>
      {idleReady && !reducedMotion && <CursorTrail />}
      {idleReady && <LazyShellMotionBridge stageSwitchRef={stageSwitchRef} ids={STAGE_SWITCH_IDS} activeId={stage === 'chat' ? (researchOpen ? null : 'chat') : stage} lightScore={light.overall} onSyncPulse={syncLightPulse} artifactOpen={artifactOpen} artifactPanelRef={artifactPanelRef} focusInput={focusInput} currentPanel={currentPanel} readHotkeyTarget={() => ({ toggleSide: latest.current.toggleSide, lastPanel: latest.current.lastPanel, stepSection: latest.current.stepSection })} onDismissRailMenu={() => setRailMenu(null)} />}
      {mountGenBridge && <LazyGenerationBridge publishProposal={publishProposal} onOpenRoom={go} projectId={projectId} autoLoadWhenReady={generationAccount === 'ready'} onBindMethods={bindGenMethods} onSync={syncGenState} />}
      {mountChoreoBridge && <LiveChoreographyBridge paperRef={paperRef} paperContent={paperContent} pickSection={pickSection} onBindController={bindChoreoController} onSync={syncChoreo} />}
      {mountRevisionBridge && (
        <LazySectionRevisionBridge preload={stage === 'paper'} sectionId={pickedSection} scope={{ owner: owner === 'guest' ? null : owner, epoch: identityEpoch, thread: thread?.id ?? null, project: projectId }} service={reportService} design={view.design} readScope={revisionScope} readSnapshot={readRevisionSnapshot} apply={reviseSection} onMountEditor={() => setVisited(v => (v.includes('editor') ? v : [...v, 'editor']))} onOpenSettings={openRevisionSettings} mutate={mutate} disabled={!!liveWriting?.active || !!visibleCandidate} disabledReason={visibleCandidate ? '请先采纳或关闭整稿候选，再修订当前报告。' : undefined} onCheckBusy={() => !!activeReportRun.current || !!preparingReport.current} onBindActions={bindRevisionActions} onSync={syncRevision} />
      )}
      <a className={styles.skip} href="#agent-command-line" onClick={event => { event.preventDefault(); focusInput(); }}>跳到输入框</a>
      <nav ref={railRef} className={styles.rail} aria-label="工具" style={{ position: 'relative' }}>
        <button type="button" className={styles.railButton} aria-label="对话" title="对话" aria-pressed={!panel} onClick={() => { if (!expanded) closePanel(); focusInput(); }}><ShellGlyph name="judge-qa" size={18} variant={!panel ? 'duotone' : 'outline'} /></button>
        <button ref={modulesRef} type="button" className={styles.railButton} aria-label="模块" title="模块" aria-haspopup="dialog" aria-expanded={railMenu === 'modules'} aria-pressed={!!panel && panel !== 'overview'} onClick={() => setRailMenu(railMenu === 'modules' ? null : 'modules')}><ShellGlyph name="overview" size={18} variant={!!panel && panel !== 'overview' ? 'duotone' : 'outline'} /></button>
        <button type="button" className={styles.railButton} aria-label="项目全景" title="项目全景" aria-pressed={panel === 'overview'} onClick={() => panel === 'overview' ? closePanel() : go('overview')}><ShellGlyph name="ipa" size={18} variant={panel === 'overview' ? 'duotone' : 'outline'} /></button>
        <button type="button" className={styles.railButton} aria-label={`知识镜搜索（${shortcut}）`} title={`知识镜搜索（${shortcut}）`} onClick={knowledge.openSearch}><ShellGlyph name="literature" size={18} variant="duotone" /></button>
        <Link href="/workspace" className={styles.railButton} aria-label="返回研究工作台" title="返回经典工作台"><ShellGlyph name="home" size={18} /></Link>
        <span className={styles.spacer} />
        <button type="button" className={styles.railButton} aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'} title={theme === 'dark' ? '浅色' : '深色'} onClick={event => switchTheme(theme === 'dark' ? 'light' : 'dark', event)}><ShellGlyph name={theme === 'dark' ? 'sun' : 'moon'} /></button>
        {owner && owner !== 'guest'
          ? <button type="button" className={styles.avatar} aria-label={`当前登录账号 ${email}`} title={email} aria-haspopup="menu" aria-expanded={railMenu === 'account'} onClick={() => setRailMenu(railMenu === 'account' ? null : 'account')}>{(email[0] ?? '?').toUpperCase()}</button>
          : <Link className={styles.avatar} data-guest="true" href="/login?next=/agent" aria-label="邮箱登录" title="邮箱登录">访</Link>}
        {railMenu && (
          <AgentRailMenus railMenu={railMenu} email={email} panel={panel} light={light} modulesRef={modulesRef} setRailMenu={setRailMenu} go={go} pick={pick} openResearchOverview={openResearchOverview} onLogout={() => { setRailMenu(null); setAccountNotice(''); logout().catch(error => setAccountNotice(errorMessage(error))); }} />
        )}
      </nav>
      {(sideOpen || sideMounted) && <Sidebar book={book} projectId={projectId} projects={projects} account={generationAccount} email={email} notice={accountNotice} failed={!!sessionError} onRetry={() => { setAccountNotice(''); refresh().catch(error => setAccountNotice(errorMessage(error))); }} onNew={id => { threads.draft(id); focusInput(); }} onSelect={threads.select} onRemove={threads.remove} onRename={threads.rename} onCollapse={() => setSideOpen(false)} stages={stages} openRoom={panel} onRoom={go} outputs={outputs} openOutput={output?.id ?? null} onOutput={id => { window.location.hash = `output/${encodeURIComponent(id)}`; }} todayTokens={todayTokens} onModels={() => go('services')} onExport={exportThread} onLogout={() => { setAccountNotice(''); logout().catch(error => setAccountNotice(errorMessage(error))); }} activeStudio={activeStudio} onOpenStudio={tab => { if (tab === 'library') { setActiveStudio(null); setStage('library'); return; } if (tab) { setSideAlone(true); setSideBeside(true); } setActiveStudio(tab); }} steeringCount={steeringNotes.length} brainStatus={effectiveBrain} studioContent={activeStudio ? (
          <AgentSidebarStudioMount composerScope={composerScope} activeStudio={activeStudio} setActiveStudio={setActiveStudio} setStage={setStage} paperContent={paperContent} design={design ?? null} commitStudioReport={commitStudioReport} saveStudioSvgArtifact={saveStudioSvgArtifact} pickSection={pickSection} qaHighlightTerms={qaHighlightTerms} setQaHighlightTerms={setQaHighlightTerms} openKnowledgeSearch={knowledge.openSearch} sayFromTool={sayFromTool} steeringNotes={steeringNotes} addSteeringNote={addSteeringNote} setSteeringNotes={setSteeringNotes} annotations={annotations} setAnnotations={setAnnotations} rewriteSectionWithIdea={rewriteSectionWithIdea} launchSiliconTheater={launchSiliconTheater} signedIn={!!account?.authenticated} currentUserEmail={email} csrfToken={account?.csrfToken} projectId={activeProject?.id ?? null} />
        ) : null} nav={stage === 'paper' ? (
          <AgentSidebarReportNavMount paperContent={paperContent} pickedSection={pickedSection} onPick={pickSection} onSay={sayFromTool} onStartFullReport={topic => agent.perform({ type: 'generateFullReport', topic: topic ?? '' })} liveWriting={liveWriting} />
        ) : undefined} />}
      <main className={styles.main} aria-label={stage === 'paper' ? '报告' : stage === 'advisors' ? '专家顾问' : stage === 'library' ? '资料库' : '对话'} data-stage={stage} data-stage-dir={stageDirection} data-dialog-background>
        <header className={styles.top}>
          {!sideOpen && <button type="button" className={styles.iconButton} aria-label={`展开侧栏（${modKey} B）`} title={`展开侧栏（${modKey} B）`} onClick={() => setSideOpen(true)}><ShellGlyph name="sidebar" /></button>}
          {(!sideOpen || expanded) && <Link href="/workspace" className={styles.backWorkbench} aria-label="返回研究工作台">← 工作台</Link>}
          {(() => {
            const primaryTitle = stage === 'paper' ? paperContent.title : thread?.title ?? '新对话';
            const showSubProject = !!projectLabel && primaryTitle.trim() !== projectLabel.trim() && primaryTitle.trim() !== (activeProject?.rawTitle?.trim() ?? '');
            return <span className={styles.topTitle} title={showSubProject ? `${primaryTitle} · ${projectLabel}` : primaryTitle}>{primaryTitle}{showSubProject && <small>{projectLabel}</small>}</span>;
          })()}
          <span ref={stageSwitchRef} className={styles.stageSwitch} role="group" aria-label="中间显示">
            <span data-motion-marker data-motion-variant="pill" className={styles.stageActivePill} aria-hidden="true" />
            <button type="button" data-motion-id="chat" aria-pressed={stage === 'chat' && !researchOpen} onClick={openChat}><ShellGlyph name="judge-qa" size={14} />对话</button>
            <button type="button" data-motion-id="paper" aria-pressed={stage === 'paper'} onClick={() => setStage('paper')}><ShellGlyph name="editorial" size={14} />报告</button>
            <button type="button" data-motion-id="advisors" aria-pressed={stage === 'advisors'} onClick={() => setStage('advisors')}><ShellGlyph name="causal-scale" size={14} />顾问{hired.length ? <small>{hired.length}</small> : null}</button>
            <button type="button" data-motion-id="library" aria-pressed={stage === 'library'} onClick={() => setStage('library')}><ShellGlyph name="page-grid" size={14} />资料库</button>
          </span>
          {(!!running || looking || !!liveWriting?.active) && (
            <span className={styles.workState} data-busy="true" role="status">
              <i aria-hidden="true" />{liveWriting?.active ? `实时撰稿中 · ${liveWriting.completed}/${liveWriting.total} 节` : running?.model ? `推理中 · 第 ${running.model.step} 步 · ${running.model.service}` : '查阅知识镜'}
            </span>
          )}
          <button type="button" className={styles.lightGaugePill} data-illuminating={lightPulsing ? 'true' : undefined} aria-pressed={panel === 'overview'} onClick={() => panel === 'overview' ? closePanel() : go('overview')} aria-label={`查看全站证据照度与盲区全景（当前照度 ${percent(light.overall)}）`} title="查看全站证据照度与盲区全景">
            <LightBar score={light.overall} /><span>照度 {percent(light.overall)}</span>{light.blind.length > 0 && !(light.overall === 0 && messages.length === 0 && !projectId) && <em>盲区 {light.blind.length}</em>}
          </button>
          <button type="button" className={styles.enginePill} data-online={effectiveBrain.available ? 'true' : 'false'} onClick={() => setBrainModalOpen(true)} aria-label="打开模型连接与助手设置" title="模型连接与助手设置">
            <i aria-hidden="true" /><span>{chatService ? `${chatService.label}` : effectiveBrain.available ? `${effectiveBrain.provider} · ${effectiveBrain.model}` : brainStatus === null ? '连接中…' : '基础模式'}</span>
          </button>
          {idleReady || artifactOpen || artifactCount > 0 ? <ShelfLauncherBtn count={artifactCount} open={artifactOpen} className={styles.iconButton} onClick={openArtifactShelf} /> : <button type="button" className={styles.iconButton} aria-label="展开研究素材架" aria-expanded={artifactOpen} title="研究素材架" onClick={openArtifactShelf}><ShellGlyph name="page-grid" size={16} /></button>}
          <span className={styles.spacer} />
          {!accountLoading && !account?.authenticated && <Link href="/login?next=/agent" className={`${styles.chip} ${styles.chipPrimary} ${styles.topLoginBtn}`}>邮箱登录</Link>}
          <button type="button" className={`${styles.chip} ${styles.topConfigBtn}`} aria-pressed={panel === 'services'} onClick={() => panel === 'services' ? closePanel() : go('services')} aria-label="模型配置">模型配置</button>
          <details className={styles.topMore} onToggle={event => setTopMoreOpen(event.currentTarget.open)} onKeyDown={event => {
            if (event.key === 'Escape') { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); }
          }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) event.currentTarget.open = false; }}>
            <summary aria-label="更多对话操作" title="更多对话操作"><ShellGlyph name="more" /></summary>
            {topMoreOpen && <AgentTopMoreMenuBody chatMode={chatMode} chatService={chatService} spent={spent} showCode={showCode} onToggleShowCode={() => setShowCode(!showCode)} onExportThread={exportThread} />}
          </details>
          {!panel && lastPanel && <button type="button" className={styles.iconButton} aria-label={`重新打开${roomById(lastPanel.room).name}（${modKey} \\）`} title={`重新打开${roomById(lastPanel.room).name}（${modKey} \\）`} onClick={() => { window.location.hash = lastPanel.hash; }}><ShellGlyph name="panel" /></button>}
        </header>
        {(!panel || artifactOpen) && <ResearchRouteBar current={displayedResearchStage} overviewActive={researchOpen && !artifactOpen} onSelect={openResearchStage} onOverview={openResearchOverview} />}
        {(stage === 'advisors' || stage === 'library') && (
          <AgentStageSecondaryView stage={stage} paperBenchmark={paperBenchmark} paperContent={paperContent} design={design ?? null} hired={hired} setHired={setHired} setStage={setStage} sendFromDock={sendFromDock} commitStudioReport={commitStudioReport} saveStudioSvgArtifact={saveStudioSvgArtifact} pickSection={pickSection} />
        )}
        {stage === 'paper' && (
          <AgentPaperStageMount paperRef={paperRef} onPauseAutoFollow={pauseAutoFollowOnUserScroll} paperContent={paperContent} pickedSection={pickedSection} onPickSection={pickSection} onInsertIntoSection={insertIntoSection} onEditPaper={handlePaperEdit} onStartFullReport={topic => agent.perform({ type: 'generateFullReport', topic: topic ?? '' })} onInstantForge={topic => agent.perform({ type: 'loadBenchmark', benchmarkId: topic || 'current' })} visibleCandidate={visibleCandidate} candidateConflict={candidateConflict} candidateChanges={candidateChanges} lockedSectionIds={lockedSectionIds} setLockedSections={setLockedSections} onStopReportRun={() => stopReportRun()} setCandidate={setCandidate} readReportScope={readReportScope} setReportWriting={setReportWriting} setReviewNotice={setReviewNotice} readCurrentReportSource={() => latest.current.reportSource} blankReport={blankReport} applyCandidate={applyCandidate} choreo={choreo} reportService={reportService} sendToReport={sendToReport} onOpenPreflightPanel={() => go('preflight')} reportVersions={reportVersions} owner={owner} identityEpoch={identityEpoch} projectId={projectId} restoreReportVersion={restoreReportVersion} versionsDisabled={!!liveWriting?.active || !!reportSource.inputPending} steeringNotesCount={steeringNotes.length} quickSteeringDraft={quickSteeringDraft} setQuickSteeringDraft={setQuickSteeringDraft} addSteeringNote={addSteeringNote} setSideOpen={setSideOpen} activeStudio={activeStudio} setActiveStudio={setActiveStudio} qaHighlightTerms={qaHighlightTerms} setQaHighlightTerms={setQaHighlightTerms} watermarkEnabled={watermarkEnabled} setWatermarkEnabled={setWatermarkEnabled} reviewNotice={reviewNotice} liveWriting={liveWriting} onToggleAutoFollow={toggleAutoFollow} docFormat={docFormat} onChangeDocFormat={setDocFormat} signedIn={!!account?.authenticated} workflowWorkState={workflowWorkState} paperSectionDiffs={paperSectionDiffs} onApplyRevisionDiff={revisionActions.onApply} onKeepRevisionDiff={revisionActions.onKeep} annotations={annotations} setAnnotations={setAnnotations} rewriteSectionWithIdea={rewriteSectionWithIdea} email={email} />
        )}
        <div className={styles.chatColumn} hidden={hideChatColumn}>
        <div ref={scrollRef} className={styles.scroll}>
          {!messages.length && !researchOpen && (
            <AgentEmptyWorkbench effectiveBrain={effectiveBrain} chatService={chatService ?? null} brainStatus={brainStatus} light={light} heroTopicDraft={heroTopicDraft} setHeroTopicDraft={setHeroTopicDraft} liveWritingActive={!!liveWriting?.active} busy={!!running || looking} onOpenBrainModal={() => setBrainModalOpen(true)} onOpenResearchOverview={openResearchOverview} onInstantForge={topic => agent.perform({ type: 'loadBenchmark', benchmarkId: topic || 'current' })} onGenerateFullReport={topic => agent.perform({ type: 'generateFullReport', topic })} onSendPrompt={sendFromDock} />
          )}
          <section className={styles.researchDrawer} aria-label="研究路线" hidden={!researchOpen}>
            {researchOpen && (
              <AgentResearchDrawerChrome projectLabel={projectLabel} projectId={projectId} projects={projects} hasUserSource={hasUserResearchSource(reportSource)} heroTopicDraft={heroTopicDraft} setHeroTopicDraft={setHeroTopicDraft} liveWritingActive={!!liveWriting?.active} onSelectProject={next => { if (next) threads.setProject(next); else threads.draft(null); }} onInstantForge={topic => agent.perform({ type: 'loadBenchmark', benchmarkId: topic || 'current' })} onStartFullReport={topic => agent.perform({ type: 'generateFullReport', topic })} />
            )}
            {(researchOpen || researchVisited) && (
              <ResearchWorkspace key={`${owner ?? 'loading'}:${identityEpoch}:${projectId ?? 'local'}`} owner={owner} projectId={projectId} identityEpoch={identityEpoch} services={lists.services} execution={{ mutate, isCurrent: () => !!owner && owner !== 'guest' && isCurrentAccount(owner, identityEpoch), onProduced: onArtifactProduced }} modelRoutes={journeyModelRoutes} defaultServiceId={stagePreferences.defaultServiceId ?? null} onDefaultServiceChange={id => setDefaultModelPreference(owner, id)} onModelCallChange={(call, id) => setStageModelPreference(owner, call, id)} onOpenSettings={() => go('services')} onOpenStage={openResearchStage} onTopic={research.topic} onRetractTopic={research.retractTopic} literature={research.literature} onLiterature={research.setLiterature} onLiteratureToReport={lines => { sendToReport({ id: crypto.randomUUID(), node: 'appendix.data', source: '选题研读资料', items: lines.map(text => ({ kind: 'paragraph', text })) }); go('editor'); }} onDraftQuestionnaire={({ input }, destination) => { if (destination !== readReportScope().project) return; const brief = [input.title, input.problem, `围绕${input.decisionOwner}的决策需求`, `面向${input.population}`, `聚焦${input.geography}地区`].join('\n'); threads.append([{ ...stamp(), role: 'agent', turn: generation.start(brief, destination) }]); }} simulation={{ source: reportSource, apply: applyCandidate, openReport: () => go('editor'), startWriting: title => agent.perform({ type: 'generateFullReport', topic: title, mode: 'demonstration' }), openTheater: (simDesign, brief) => launchSiliconTheater({ topic: brief.title, design: simDesign }) }} onOpenSiliconFlow={() => launchSiliconTheater()} onWorkflowWorkState={setWorkflowWorkState} />
            )}
          </section>
          {!!messages.length && (
            <LazyGenerationProviderScope value={generation}>
              <Transcript activeCallIds={new Set(activeCalls.filter(c => c.owner === owner && c.epoch === identityEpoch).map(c => c.id))} messages={messages} scrollRef={scrollRef} workInPaper={false} writingModelStatus={writingModelStatus} onAction={performAction} onAnswer={agent.answer} />
            </LazyGenerationProviderScope>
          )}
        </div>
        </div>
      </main>
      <section ref={artifactPanelRef} className={styles.panel} hidden={!panel && !output && !inspecting && !artifactOpen} aria-label={artifactOpen ? '成果架' : here ? here.name : output ? '产出' : inspecting ? '写作检查器' : '模块'} data-dialog-background onKeyDown={event => { if (artifactOpen && event.key === 'Escape') { event.stopPropagation(); setArtifactOpen(false); } }} data-inspector={inspecting || artifactOpen || undefined} style={{ ['--panel-w' as string]: `${artifactOpen ? 360 : inspecting ? INSPECTOR : panelWidth}px` }}>
        {(artifactOpen || artifactNeeded || (Boolean(owner) && idleReady)) && (
          <LazyArtifactLibraryBridge owner={owner} projectId={projectId} content={view.report} candidate={stableArtifactCandidate} rawSectionCandidate={revision.artifactCandidate} selectedSectionId={pickedSection} readCurrent={readArtifactCurrent} apply={applyArtifact} onSay={prefillArtifactCommand} onBindHandle={bindArtifactHandle} onSyncCount={syncArtifactCount} artifactOpen={artifactOpen} artifactNotice={artifactNotice} setArtifactNotice={setArtifactNotice} paperContent={paperContent} paperRef={paperRef} stage={stage} setStage={setStage} setPickedSection={setPickedSection} pickSection={pickSection} triggerXrefSynapse={choreo.triggerXrefSynapse} onCloseDrawer={() => setArtifactOpen(false)} />
        )}
        {!artifactOpen && inspecting && (
          <AgentInspectorPanelMount paperContent={paperContent} pickedSection={pickedSection} paperBenchmark={paperBenchmark} hired={hired} authenticated={!!account?.authenticated} reportService={reportService} effectiveBrain={effectiveBrain} visibleCandidateExists={!!visibleCandidate} panel={panel} light={light} traces={traces} held={held} customBrain={customBrain} readReportScope={readReportScope} design={design ?? null} commitStudioReport={commitStudioReport} sayFromTool={sayFromTool} handlePaperEdit={handlePaperEdit} setStage={setStage} stage={stage} pickSection={pickSection} revisionProps={revisionFullProps} />
        )}
        {!artifactOpen && !inspecting && <div className={styles.resize} data-dragging={dragging} role="separator" aria-orientation="vertical" aria-label="拖动调整面板宽度（双击恢复默认宽度）" title="拖动调整宽度，双击恢复默认" onPointerDown={startResize} onDoubleClick={resetResize} />}
        {!artifactOpen && here && <header className={styles.panelHead}>
          <h2 ref={headingRef} tabIndex={-1}>{researchStage ? STAGE_LABELS[researchStage] : here.name}</h2>
          {lit && <span className={styles.panelLight}><LightBar score={lit.score} /><b>{percent(lit.score)}</b>{lit.summary}</span>}
          <span className={styles.spacer} />
          {panel !== 'overview' && !expanded && <button type="button" className={styles.codeToggle} onClick={() => setExpanded(true)}><ShellGlyph name="edit" />展开编辑</button>}
          <button type="button" className={styles.iconButton} aria-pressed={expanded} aria-label={expanded ? '还原，显示对话' : '铺满，暂时收起对话'} title={expanded ? '还原，显示对话' : '铺满，暂时收起对话'} onClick={() => setExpanded(!expanded)}><ShellGlyph name={expanded ? 'shrink' : 'expand'} /></button>
          <button type="button" className={styles.iconButton} aria-label={`关闭面板（${modKey} \\）`} title={`关闭面板（${modKey} \\）`} onClick={closePanel}><ShellGlyph name="close" /></button>
        </header>}
        {panel && (!artifactOpen || expanded) && <ResearchRouteBar current={displayedResearchStage} overviewActive={researchOpen && !artifactOpen} onSelect={openResearchStage} onOverview={openResearchOverview} />}
        {!artifactOpen && output && (
          <AgentOutputPanelMount output={output} report={deferredView.report} showCode={showCode} onClose={closePanel} onOpenAnalysis={() => go('analysis')} onSay={sendFromDock} />
        )}
        <div className={styles.panelBody} data-room={panel ?? undefined} hidden={!panel || artifactOpen}>
          {panel && !artifactOpen && (
            <AgentPanelBodyExtras researchStage={researchStage} panel={panel} projectLabel={projectLabel} projectId={projectId} paperTitle={paperContent.title} authenticated={account?.authenticated === true} csrfToken={account?.csrfToken ?? null} design={view.design} dataset={reportSource.dataset ?? null} light={light} deferredView={deferredView} tracesCount={traces.length} go={go} sendFromDock={sendFromDock} launchSiliconTheater={opts => launchSiliconTheater({ design: opts?.design ?? latest.current.design ?? null })} commitAutonomousRun={commitAutonomousRun} saveStudioSvgArtifact={saveStudioSvgArtifact} openReviewStage={() => openResearchStage('review')} setStage={setStage} />
          )}
          {activeShellKit && <activeShellKit.ThemeProvider value={theme}>{(Object.keys(panels) as WorkbenchPanel[]).filter(id => id !== 'overview' && (visited.includes(id) || (id === 'editor' && stage === 'paper'))).map(id =>
            <div key={id} className={styles.pane} data-workbench-panel={id} hidden={panel !== id || (id === 'workspace' && researchStage === 'collection')}>{panels[id]}</div>)}</activeShellKit.ThemeProvider>}
        </div>
        {canvasReturn && panel && panel !== 'canvas' && <AgentCanvasReturnBar title={canvasReturn.title} onBackToCanvas={backToCanvas} onDismiss={() => setCanvasReturn(null)} />}
      </section>
      <div className={styles.floatingDock} data-overlay={overlayDock || undefined} data-folded={overlayDock && !copilotOpen ? 'true' : undefined} data-dialog-background>
        {overlayDock && !copilotOpen && <AgentOverlayMiniBar researchOpen={researchOpen} busy={!!running || looking} messageCount={messages.length} onPromptFocus={() => { setCopilotOpen(true); requestAnimationFrame(() => focusInput()); }} onExpandCopilot={() => setCopilotOpen(true)} />}
        {overlayDock && copilotOpen && (
          <section className={styles.copilot} aria-label="证见对话抽屉">
            <AgentCopilotHeader threadTitle={thread?.title ?? '新对话'} onReturnToChat={() => { setExpanded(false); openChat(); }} onCollapse={() => setCopilotOpen(false)} />
            <div ref={scrollRef} className={styles.scroll}>
              {messages.length ? <LazyGenerationProviderScope value={generation}><Transcript activeCallIds={new Set(activeCalls.filter(c => c.owner === owner && c.epoch === identityEpoch).map(c => c.id))} messages={messages} scrollRef={scrollRef} workInPaper={stage === 'paper' && !!reportWorkState(liveWriting)} writingModelStatus={writingModelStatus} onAction={performAction} onAnswer={agent.answer} /></LazyGenerationProviderScope> : <div className={styles.copilotEmpty}>直接在下方输入框描述研究问题或任务，报告、问卷、图表与分析模块会按需在此协同呼出。</div>}
            </div>
          </section>
        )}
        <div className={styles.dockComposerWrap} data-overlay={overlayDock || undefined} hidden={overlayDock && !copilotOpen}>{(!overlayDock || copilotOpen || artifactOpen || idleReady) && composerElement}</div>
      </div>
      {brainModalOpen && <AgentColdBrainModal chatService={chatService ?? null} effectiveBrain={effectiveBrain} brainStatus={brainStatus} customBrain={customBrain} setCustomBrain={setCustomBrain} onClose={() => setBrainModalOpen(false)} />}
      {theaterConfig.open && <AgentTheaterOverlay theaterConfig={theaterConfig} setTheaterConfig={setTheaterConfig} design={design ?? null} projectId={projectId} effectiveBrainAvailable={effectiveBrain.available} paperContent={paperContent} closeSiliconTheater={closeSiliconTheater} sendSiliconToAnalysis={sendSiliconToAnalysis} commitStudioReport={commitStudioReport} pickSection={pickSection} />}
    </div>
  </WorkbenchNavProvider>;
}
const subscribeResize = (l: () => void) => { window.addEventListener('resize', l); return () => window.removeEventListener('resize', l); };
const readReducedMotion = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function subscribeReducedMotion(l: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
  const m = window.matchMedia('(prefers-reduced-motion: reduce)'); m.addEventListener('change', l); return () => m.removeEventListener('change', l);
}
const span = (text: string, mark?: Mark): Span => mark ? { text, mark } : { text };
function chatLine(message: Message): ChatLine[] {
  if (message.role === 'user') return [{ role: 'user', text: message.text }];
  if (message.role !== 'agent' || message.turn.cards?.some(card => card.kind === 'confirm' || card.kind === 'consent')) return [];
  const text = message.turn.lines.map(line => line.map(spanText).join('')).join('\n').trim();
  return text ? [{ role: 'agent', text }] : [];
}
