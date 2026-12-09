"use client";

import { applyFigureChange, type FigureTweak } from '@/lib/agent/figure-tweak';
import { applyArtifactToReport, type ArtifactRecord } from '@/lib/agent/artifact-library';
import { applySectionRevision, type RevisionSnapshot, type SectionRevisionProposal, type RevisionApplyResult } from '@/lib/agent/section-revision';
import type { ReportRunScope } from '@/lib/agent/report-work';
import type { ResearchStageId } from '@/lib/agent/research-stages';
import { useCallback, useEffect, useLayoutEffect, useImperativeHandle, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import { splitInlineBold, stripInlineBold } from '@/lib/inline-emphasis';
import {figureInk, type FigureInk} from '@/lib/figure-palette';
import { ACCENTS, applyCoverImage, applyFrameImage, applyReportFrame, createEditorContent, draftTextBytes, EDITOR_LIMITS, EDITOR_SIZE_LABEL, PAGE_ART_DRAFT_BYTES, parseEditorContent, parseVersionLabel, sectionProseText, type Draft, type DraftSummary, type DraftVersion, type DraftVersionSummary, type EditorContent, type ReportSection, type Slide } from "@/lib/editor-model";
import { blueprintSections, insertBlueprintNode, LEGACY_SECTION_IDS, matchBlueprintNode, type BlueprintModule } from "@/lib/report-blueprint";
import { writtenLines } from "@/lib/report-benchmark";
import BenchmarkPanel from "./BenchmarkPanel";
import BlueprintGuide from "./BlueprintGuide";
import { useContentReveal, useKeyedListMotion } from '../motion/useWorkspaceMotion';
import ReportStoryboard, { ReportLinkNotice } from './ReportStoryboard';
import * as storyboardModule from '@/lib/report-storyboard';
const { LINK_LABELS, reportExportWarnings } = storyboardModule;
import styles from "./EditingStudio.module.css";
import OfficeFileLibrary from "./OfficeFileLibrary";
import ResearchMaterialLibrary from "../research/ResearchMaterialLibrary";
import EditorRecovery from "./EditorRecovery";
import { EDITOR_RECOVERY_CHANNEL, EDITOR_RECOVERY_EVENT } from "@/lib/editor-recovery";
import { useHostedSession } from '../hosted/HostedSession';
import { DEFAULT_REPORT_SETTINGS, outlineKind, reportFormatNotices, reportPart, reportExportOptions } from '@/lib/report-format';
import ReportFormatPanel from './ReportFormatPanel';
import ReportFramePanel from './ReportFramePanel';
import EvidenceAppendicesPanel from './EvidenceAppendicesPanel';
import {appendEvidenceAppendixSections} from '@/lib/evidence-appendices';
import {appendRegisteredResult} from '@/lib/result-registration';
import type {ProjectVisualStyle,ReportFigure} from '@/lib/report-figure';
import LatexWorkbench from './LatexWorkbench';
import QualityStudio,{QualitySlidePreview} from './QualityStudio';
import { reportLabels, referenceToken } from '@/lib/report-numbering';
import {appendQualityResult,QUALITY_LAYOUT_LABELS} from '@/lib/quality-layouts';
import {type ResultSnapshot} from '@/lib/research-quality';
import { appendEvidenceSection } from '@/lib/project-report';
import { applyReportInsert, insertSummary, type ReportInsert } from '@/lib/report-insert';
import { citationToken, formatReference, referenceNumbers, type ReferenceEntry } from '@/lib/references';
import ReferencesPanel from './ReferencesPanel';
import ReportPaper from './ReportPaper';

const readSectionProse = (s: Pick<ReportSection, "body" | "blocks">): string => sectionProseText(s);
const sectionWritten = (s: ReportSection) => writtenLines(readSectionProse(s)).length > 0 || !!s.blocks?.some(b => b.kind !== "paragraph" || writtenLines(b.text).length > 0);
import AppendixHelper from './AppendixHelper';
import { appendLines } from '@/lib/report-appendices';
import type { Questionnaire } from '@/lib/questionnaire';
import { createReportPermissionGuard } from '@/lib/report-permission';

export type ProjectEditorBinding = { initialContent: EditorContent; status: string; projectId?: string; readOnly?: boolean; onSnapshot: (content: EditorContent) => void; onSave: () => void };
export type EditingStudioHandle = { appendSection: (section: ReportSection) => boolean; appendResult:(result:ResultSnapshot)=>boolean;
  readRevisionSnapshot: () => RevisionSnapshot; reviseSection: (proposal: SectionRevisionProposal, scope: ReportRunScope) => RevisionApplyResult;
  applyArtifact:(record:ArtifactRecord,sectionId:string|null)=>RevisionApplyResult };

export { createReportPermissionGuard } from '@/lib/report-permission';

const SERIALIZED_CONTENT_CACHE = new WeakMap<EditorContent, string>();
function serializeEditorContentCached(value: EditorContent): string {
  const hit = SERIALIZED_CONTENT_CACHE.get(value);
  if (hit !== undefined) return hit;
  const json = JSON.stringify(value);
  SERIALIZED_CONTENT_CACHE.set(value, json);
  return json;
}

type Phase = "loading" | "ready" | "saving" | "saved" | "error" | "conflict";
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...options, headers: { "content-type": "application/json", ...options?.headers }, signal: AbortSignal.timeout(20000) });
  let result: unknown;
  try { result = await response.json(); } catch { throw new Error(`草稿服务返回异常（${response.status}），请重试或导出备份。`); }
  if (!response.ok) {
    const failure = result as { error?: { message?: string; code?: string } };
    throw Object.assign(new Error(failure.error?.message || "草稿服务暂时不可用。"), { status: response.status, code: failure.error?.code });
  }
  return result as T;
}
async function ensureEditorSession() {
  const establish = () => request("/api/drafts/session", { method: "POST" });
  // Coordinate first-time cookie setup across tabs without storing a credential in JS storage.
  return navigator.locks ? navigator.locks.request("evix-editor-session-v1", establish) : establish();
}
function subscribeNarrowScreen(listener: () => void) {
  const media = window.matchMedia("(max-width: 600px)");
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}
const isNarrowScreen = () => window.matchMedia("(max-width: 600px)").matches;

export default function EditingStudio({revisionInputVersion="standalone",localOnly=false,activeProjectId=null,projectBinding,controllerRef,resultProposal,resultFigures,resultVisualStyle,onResultHandled,aiUsageLedger,onRefreshAi,aiLoading,reportInsert,onReportInsertHandled,figureTweak,onFigureTweakHandled,questionnaire=null,onContentChange,initialContent,savedInBrowser=false,requestedResearchStage=null,researchStageVisit=0}:{revisionInputVersion?:string;localOnly?:boolean;activeProjectId?:string|null;projectBinding?:ProjectEditorBinding;controllerRef?:Ref<EditingStudioHandle>;resultProposal?:ResultSnapshot|null;onResultHandled?:()=>void;resultFigures?:ReportFigure[];resultVisualStyle?:ProjectVisualStyle;aiUsageLedger?:unknown;onRefreshAi?:()=>void;aiLoading?:boolean;reportInsert?:ReportInsert|null;onReportInsertHandled?:()=>void;questionnaire?:Questionnaire|null;onContentChange?:(content:EditorContent)=>void;
  /** A local draft to start from; `savedInBrowser` says the caller keeps the draft in this browser as it changes. */
  initialContent?:EditorContent|null;savedInBrowser?:boolean;
  /** A figure changed in the conversation; applied once as an undoable step. */
  figureTweak?:FigureTweak|null;onFigureTweakHandled?:()=>void;
  requestedResearchStage?: ResearchStageId | null; researchStageVisit?: number;
}={}) {
  const hostedSession = useHostedSession();
  const projectBound = !!projectBinding;
  const readOnly = projectBinding?.readOnly === true;
  const permission = useRef(createReportPermissionGuard(readOnly));
  const [permissionVersion, setPermissionVersion] = useState({ readOnly, epoch: 0 });
  // Adjust the render ticket without reading a ref; publish revocation only on commit.
  const permissionEpoch = permissionVersion.epoch + Number(permissionVersion.readOnly !== readOnly);
  if (permissionVersion.readOnly !== readOnly) setPermissionVersion({ readOnly, epoch: permissionEpoch });
  useLayoutEffect(() => { permission.current.update(readOnly); }, [readOnly]);
  const canMutate = useCallback(() => !readOnly && permission.current.allows(permissionEpoch), [readOnly, permissionEpoch]);
  const revisionVersion = useRef(0), consumedRevisions = useRef(new Set<string>()), revisionComposing = useRef(false);
  const [content, setContentState] = useState<EditorContent>(()=>projectBinding?.initialContent ?? initialContent ?? createEditorContent());
  const setContent = useCallback((next: EditorContent) => { revisionVersion.current++; setContentState(next); }, []);
  useEffect(() => {
    const start = () => { revisionComposing.current = true; }, end = () => { revisionComposing.current = false; };
    document.addEventListener('compositionstart', start, true); document.addEventListener('compositionend', end, true);
    return () => { document.removeEventListener('compositionstart', start, true); document.removeEventListener('compositionend', end, true); };
  }, []);
  // The agent shell reads the report it hosts to light the report room; it never writes through this.
  useEffect(() => { onContentChange?.(content); }, [content, onContentChange]);
  const reportSettings = content.reportFormat ?? DEFAULT_REPORT_SETTINGS;
  const reportFormat = reportSettings.options;
  const onSnapshot = projectBinding?.onSnapshot;
  useLayoutEffect(()=>{if(canMutate())onSnapshot?.(content);},[content,onSnapshot,canMutate]);
  const [mode, setMode] = useState<"report" | "slides" | "latex">("report");
  const [view, setView] = useState<"split" | "write" | "preview">("split");
  const [qualityOpen,setQualityOpen]=useState(false);
  const qualityToggleRef = useRef<HTMLButtonElement>(null);
  const [fileLibraryOpen, setFileLibraryOpen] = useState(false);
  const [storyboardOpen, setStoryboardOpen] = useState(false);
  const [blankReportConfirm, setBlankReportConfirm] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const benchmarkRef = useRef<HTMLDivElement>(null);
  const stageRequest = requestedResearchStage ? requestedResearchStage + ':' + researchStageVisit : null;
  const [appliedResearchStage, setAppliedResearchStage] = useState<string | null>(null);
  if (stageRequest !== appliedResearchStage) {
    setAppliedResearchStage(stageRequest);
    if (requestedResearchStage === 'report' || requestedResearchStage === 'findings'
      || requestedResearchStage === 'review' || requestedResearchStage === 'export') {
      setMode('report');
      setFileLibraryOpen(false);
      setQualityOpen(requestedResearchStage === 'findings');
      setToolsOpen(requestedResearchStage === 'review');
      if (requestedResearchStage === 'review') setView('write');
      else if (requestedResearchStage === 'report' || requestedResearchStage === 'export') setView('split');
    }
  }
  useEffect(() => {
    if (requestedResearchStage !== 'review') return;
    const benchmark = benchmarkRef.current?.querySelector('details');
    if (benchmark) benchmark.open = true;
  }, [requestedResearchStage, stageRequest]);
  const [storyboardGeneration, setStoryboardGeneration] = useState(0);
  const [identityFrozen, setIdentityFrozen] = useState(false);
  const identityTransition = useRef(false);
  const recoveryChannel = useRef<BroadcastChannel | null>(null);
  const [sectionId, setSectionId] = useState("section-1");
  const [slideId, setSlideId] = useState("slide-1");
  const [drafts, setDrafts] = useState<DraftSummary[]>([]);
  const [phase, setPhase] = useState<Phase>(localOnly ? "ready" : "loading");
  const [message, setMessage] = useState("");
  const [exporting, setExporting] = useState(false);
  const [past, setPast] = useState<EditorContent[]>([]);
  const [future, setFuture] = useState<EditorContent[]>([]);
  const [saveTime, setSaveTime] = useState("");
  const [connected, setConnected] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [outlineOverride, setOutlineOpen] = useState<boolean | null>(null);
  const narrowScreen = useSyncExternalStore(subscribeNarrowScreen, isNarrowScreen, () => false);
  const outlineOpen = outlineOverride ?? !narrowScreen;
  const [outlineQuery, setOutlineQuery] = useState("");
  const [versions, setVersions] = useState<DraftVersionSummary[]>([]);
  const [versionLabel, setVersionLabel] = useState("");
  const [versionBusy, setVersionBusy] = useState(false);
  const [versionLoading, setVersionLoading] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [presentIndex, setPresentIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(false);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const serializedContent = serializeEditorContentCached(content);
  const [savedSnapshot, setSavedSnapshot] = useState(serializedContent);
  const studioRef = useRef<HTMLElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const presentRef = useRef<HTMLDialogElement>(null);
  const presentationTrigger = useRef<HTMLButtonElement>(null);
  const versionOperation = useRef(false);
  const versionEpoch = useRef(0);
  const pendingVersion = useRef<{ id: string; draftId: string; label: string; revision: number } | null>(null);
  const current = useRef(content);
  const record = useRef<DraftSummary | null>(null);
  const pendingId = useRef<string | null>(null);
  const saved = useRef(savedSnapshot);
  const busy = useRef(false);
  const blocked = useRef(false);
  const scope = useRef("");
  const importInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const section = content.report.find(s => s.id === sectionId) || content.report[0];
  const slide = content.slides.find(s => s.id === slideId) || content.slides[0];
  const dirty = serializedContent !== savedSnapshot;
  const { setUnsaved } = hostedSession;
  useEffect(() => { if(localOnly&&!projectBinding) setUnsaved('local-report',dirty); return () => {if(!projectBinding)setUnsaved('local-report',false);}; },[localOnly,dirty,setUnsaved,projectBinding]);

  const resetVersions = useCallback(() => { versionEpoch.current += 1; setVersions([]); setVersionLoading(false); pendingVersion.current = null; }, []);
  // Refs coordinate async operations; state is the sole source for rendered status.
  const setRecord = useCallback((draft: DraftSummary | null) => { record.current = draft; setActiveDraftId(draft?.id ?? null); }, []);
  const acknowledgeSaved = useCallback((snapshot: string) => { saved.current = snapshot; setSavedSnapshot(snapshot); }, []);

  const adopt = useCallback((draft: Draft) => {
    if (!alive.current || identityTransition.current || permission.current.readOnly) return;
    setStoryboardOpen(false);
    setStoryboardGeneration(value=>value+1);
    resetVersions();
    setOutlineQuery(""); previewRef.current?.scrollTo({ top: 0 });
    setRecord(draft); pendingId.current = null; acknowledgeSaved(JSON.stringify(draft.content));
    current.current = draft.content; setContent(draft.content); setPast([]); setFuture([]);
    setSectionId(draft.content.report[0].id); setSlideId(draft.content.slides[0].id);
    setSaveTime(new Date(draft.updatedAt).toLocaleTimeString("zh-CN")); setPhase("saved"); blocked.current = false; setMessage("");
  }, [resetVersions, setRecord, acknowledgeSaved, setContent]);
  const connect = useCallback(async (sessionEstablished = false) => {
    if(localOnly)return;
    if (identityTransition.current || busy.current || versionOperation.current) return;
    busy.current = true;
    try {
      if (!sessionEstablished) await ensureEditorSession();
      if (!alive.current || identityTransition.current) return;
      const result = await request<{ drafts: DraftSummary[]; scope: string }>("/api/drafts");
      if (!alive.current || identityTransition.current) return;
      if (scope.current && scope.current !== result.scope) {
        blocked.current = true; setPhase("conflict"); setMessage("登录身份已改变。当前内容已保留且暂停保存，请先备份，或点“另存副本”明确保存到当前身份。"); return;
      }
      scope.current = result.scope;
      setDrafts(result.drafts); setConnected(true); blocked.current = false;
      // Never replace locally edited text while reconnecting.
      if (!record.current && JSON.stringify(current.current) === saved.current && result.drafts.length) {
        const value = await request<{ draft: Draft }>(`/api/drafts/${result.drafts[0].id}`, { headers: { "x-editor-scope": scope.current } });
        if (alive.current) adopt(value.draft);
      } else setPhase("ready");
    } catch (e) { if (alive.current && !identityTransition.current) { blocked.current = true; setPhase("error"); setMessage(e instanceof Error ? e.message : "无法连接草稿库。可继续编辑并导出备份。"); } }
    finally { busy.current = false; }
  }, [adopt,localOnly]);

  useEffect(() => {
    let cancelled = false;
    alive.current = true;
    if(localOnly)return()=>{alive.current=false;};
    // Session establishment is external I/O; state updates follow its completion.
    ensureEditorSession().then(() => {
      if (!cancelled) void connect(true);
    }).catch(e => {
      if (cancelled || identityTransition.current) return;
      blocked.current = true; setPhase("error");
      setMessage(e instanceof Error ? e.message : "无法连接草稿库。可继续编辑并导出备份。");
    });
    return () => { cancelled = true; alive.current = false; };
  }, [connect,localOnly]);
  useEffect(() => {
    const freeze = () => {
      identityTransition.current = true; blocked.current = true;
      versionEpoch.current += 1;
      setIdentityFrozen(true); setConnected(false); setPhase("conflict"); setVersionLoading(false);
      setMessage("身份恢复已启动，本页已暂停全部服务器写入。正文和本地文件选择仍保留；请先导出未保存内容，再手动刷新页面。失败或取消也不会自动解锁。");
    };
    window.addEventListener(EDITOR_RECOVERY_EVENT, freeze);
    const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(EDITOR_RECOVERY_CHANNEL);
    recoveryChannel.current = channel;
    if (channel) channel.onmessage = event => { if (event.data?.type === "identity-transition") window.dispatchEvent(new Event(EDITOR_RECOVERY_EVENT)); };
    return () => { window.removeEventListener(EDITOR_RECOVERY_EVENT, freeze); channel?.close(); recoveryChannel.current = null; };
  }, []);
  const beforeRestore = useCallback(() => {
    window.dispatchEvent(new Event(EDITOR_RECOVERY_EVENT));
    recoveryChannel.current?.postMessage({ type: "identity-transition" });
  }, []);
  useEffect(() => {
    if(projectBound)return;
    const warn = (event: BeforeUnloadEvent) => { if (JSON.stringify(current.current) !== saved.current || busy.current || versionOperation.current) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, [projectBound]);

  const save = useCallback(async (copy = false, forVersion = false): Promise<Draft | null> => {
    if(!canMutate())return null;
    if(localOnly){if(projectBinding){projectBinding.onSave();return null;}setMessage(savedInBrowser?'已自动保存在这个浏览器；换设备或清理浏览器数据会丢失，重要进度请下载 JSON 备份。':'当前为本地编辑。请下载 JSON 备份保存进度；可继续导出 Word 和 PPTX。');return null;}
    if (identityTransition.current || busy.current || (versionOperation.current && !forVersion)) return null;
    busy.current = true; setPhase("saving"); setMessage("");
    const snapshot = JSON.stringify(current.current);
    try {
      const data = parseEditorContent(current.current);
      if (forVersion && record.current && saved.current === snapshot) return { ...record.current, content: data };
      if (!connected || copy) {
        await ensureEditorSession();
        if (!alive.current || identityTransition.current || !canMutate()) return null;
        const library = await request<{ drafts: DraftSummary[]; scope: string }>("/api/drafts");
        if (!alive.current || identityTransition.current || !canMutate()) return null;
        if (scope.current && scope.current !== library.scope && !copy) throw Object.assign(new Error("登录身份已改变，请先备份或明确另存副本。"), { code: "editor_scope_changed" });
        scope.current = library.scope; setDrafts(library.drafts);
        setConnected(true);
      }
      if (copy) { setRecord(null); pendingId.current = null; resetVersions(); }
      const active = record.current;
      const id = active?.id || pendingId.current || crypto.randomUUID();
      if (!active) pendingId.current = id;
      const result = await request<{ draft: Draft }>(active ? `/api/drafts/${id}` : "/api/drafts", {
        method: active ? "PUT" : "POST", headers: { "x-editor-scope": scope.current }, body: JSON.stringify(active ? { revision: active.revision, content: data } : { id, content: data }),
      });
      if (!alive.current || identityTransition.current || !canMutate()) return null;
      // Compare server content too: an idempotent POST retry may return an older snapshot.
      setRecord(result.draft); pendingId.current = null; acknowledgeSaved(JSON.stringify(result.draft.content));
      setDrafts(list => [result.draft, ...list.filter(d => d.id !== result.draft.id)]);
      setSaveTime(new Date(result.draft.updatedAt).toLocaleTimeString("zh-CN"));
      blocked.current = false; setPhase(snapshot === JSON.stringify(current.current) && saved.current === snapshot ? "saved" : "ready");
      return result.draft;
    } catch (e) {
      if (!alive.current || identityTransition.current || !canMutate()) return null;
      blocked.current = true;
      setPhase(["draft_conflict", "editor_scope_changed"].includes((e as { code?: string }).code || "") ? "conflict" : "error");
      setMessage(e instanceof Error ? e.message : "保存失败，内容仍在当前页面。请重试或导出备份。");
      return null;
    } finally { busy.current = false; }
  }, [connected, resetVersions, setRecord, acknowledgeSaved,localOnly,projectBinding,canMutate,savedInBrowser]);

  useEffect(() => {
    if (!dirty || blocked.current || busy.current || versionOperation.current || phase === "loading" || !connected) return;
    const timer = setTimeout(() => void save(), 1200);
    return () => clearTimeout(timer);
  }, [content, dirty, phase, connected, save, versionBusy]);

  function edit(next: EditorContent) {
    if (!canMutate() || versionOperation.current) return false;
    const recoverable = next.title.trim() ? next : { ...next, title: "未命名研究" };
    if (draftTextBytes(recoverable) > EDITOR_LIMITS.bytes) {
      setMessage(`此作品已接近 ${EDITOR_SIZE_LABEL} 上限，本次输入未加入。请先导出备份，并将内容拆分为另一作品。`); return false;
    }
    const previous = current.current;
    setPast(items => [...items.slice(-59), previous]); setFuture([]);
    current.current = next; setContent(next);
    if (!blocked.current && !busy.current) setPhase("ready");
    return true;
  }
  useImperativeHandle(controllerRef,()=>({
    readRevisionSnapshot(){ return { content: current.current, version: revisionVersion.current, inputVersion: revisionInputVersion }; },
    applyArtifact(record:ArtifactRecord,targetSection:string|null):RevisionApplyResult {
      if(!canMutate()||identityTransition.current||busy.current||versionOperation.current||phase==='loading'||revisionComposing.current)return {ok:false,reason:'编辑器正在处理其他操作，请稍后再使用成果。'};
      try{
        const next=applyArtifactToReport(current.current,record,targetSection);
        if(next===current.current)return {ok:false,reason:'这件成果已经在本节中。'};
        if(!edit(next))return {ok:false,reason:'本次没有写入，当前报告已保留。'};
        if(targetSection)setSectionId(targetSection);setMode('report');setMessage('已使用成果架中的独立版本，可撤销。');return {ok:true};
      }catch(error){return {ok:false,reason:error instanceof Error?error.message:'未能使用这件成果。'};}
    },
    reviseSection(proposal:SectionRevisionProposal,scope:ReportRunScope):RevisionApplyResult {
      if(!canMutate()||identityTransition.current||busy.current||versionOperation.current||phase==='loading'||revisionComposing.current) return {ok:false,reason:'编辑器正在处理其他操作，请稍后再确认。'};
      if(consumedRevisions.current.has(proposal.id)) return {ok:false,reason:'这份修订已处理，不会重复写入。'};
      try {
        const next=applySectionRevision({content:current.current,version:revisionVersion.current,inputVersion:revisionInputVersion},questionnaire,scope,proposal);
        if(!edit(next))return {ok:false,reason:'编辑器未接受修订，原文已保留。'};
        consumedRevisions.current.add(proposal.id);setSectionId(proposal.anchor.sectionId);setMode('report');
        setMessage('已采纳本节修订，图表与来源保留。可撤销。');return {ok:true};
      }catch(error){return {ok:false,reason:error instanceof Error?error.message:'未采纳修订，原文已保留。'};}
    },
    appendResult(result:ResultSnapshot){
    if(!canMutate()||identityTransition.current||busy.current||versionOperation.current||phase==='loading')return false;
    try{const next=appendQualityResult(current.current,result);if(next!==current.current&&!edit(next))return false;setQualityOpen(true);return true;}catch(error){setMessage((error as Error).message);return false;}
  },appendSection(proposal:ReportSection){
    if(!canMutate())return false;
    try { const next=appendEvidenceSection(current.current,proposal); if(!edit(next))return false; setSectionId(proposal.id);setMode('report');setMessage('已添加统计章节，可撤销。保存后生成云端新版本。');return true; }
    catch(error){setMessage(error instanceof Error?error.message:'未添加提案。');return false;}
  }}));
  useEffect(()=>{
    if(!canMutate()||!resultProposal||phase==='loading'||phase==='saving'||identityFrozen||identityTransition.current)return;
    const timer=window.setTimeout(()=>{
    if(!alive.current||identityTransition.current||!canMutate())return;
    const currentContent=current.current;
    if(busy.current||versionOperation.current)return;
    try{current.current=appendRegisteredResult(currentContent,{result:resultProposal,figures:resultFigures,visualStyle:resultVisualStyle});}
    catch(error){setMessage((error as Error).message);onResultHandled?.();return;}
    if(current.current===currentContent){onResultHandled?.();return;}
    setPast(items=>[...items.slice(-59),currentContent]);setFuture([]);setContent(current.current);if(!blocked.current)setPhase('ready');setQualityOpen(true);onResultHandled?.();
    },0);
    return ()=>window.clearTimeout(timer);
  },[resultProposal,resultFigures,resultVisualStyle,onResultHandled,phase,identityFrozen,canMutate,setContent]);
  // Content sent from a workbench module (sampling design, sample size) lands in its blueprint section as one undoable step.
  useEffect(()=>{
    if(!canMutate()||!reportInsert||phase==='loading'||phase==='saving'||identityFrozen||identityTransition.current)return;
    const timer=window.setTimeout(()=>{
    if(!alive.current||identityTransition.current||!canMutate())return;
    if(busy.current||versionOperation.current)return;
    const currentContent=current.current;
    let applied:ReturnType<typeof applyReportInsert>;
    try{applied=applyReportInsert(currentContent,reportInsert,reportInsert.sectionId);}
    catch(error){setMessage(`未能写入${reportInsert.source}：${(error as Error).message}`);onReportInsertHandled?.();return;}
    const changed = applied.blocks.length > 0 || (applied.referencesAdded ?? 0) > 0 || (applied.findingsAdded ?? 0) > 0 || applied.created.length > 0;
    if (changed) { current.current=applied.content; setPast(items=>[...items.slice(-59),currentContent]);setFuture([]);setContent(applied.content); }
    if(!blocked.current)setPhase('ready');
    setMode('report');setSectionId(applied.sectionId);
    const title=applied.content.report.find(s=>s.id===applied.sectionId)?.title??'';
    const summaryExtra = applied.referencesAdded !== undefined || applied.findingsAdded !== undefined
      ? {
          ...(applied.referencesAdded !== undefined ? { references: applied.referencesAdded } : {}),
          ...(applied.findingsAdded !== undefined ? { findings: applied.findingsAdded } : {}),
        }
      : undefined;
    const summary = insertSummary(applied.blocks, summaryExtra);
    setMessage(changed
      ? `已从${reportInsert.source}写入“${title}”${applied.created.length?'（按报告蓝图新建章节）':''}：${summary}。可撤销。`
      : `已核对${reportInsert.source}“${title}”：${summary}。`);
    onReportInsertHandled?.();
    },0);
    return ()=>window.clearTimeout(timer);
  },[reportInsert,onReportInsertHandled,phase,identityFrozen,canMutate,setContent]);
  useEffect(()=>{
    if(!canMutate()||!figureTweak||phase==='loading'||phase==='saving'||identityFrozen||identityTransition.current)return;
    const timer=window.setTimeout(()=>{
    if(!alive.current||identityTransition.current||!canMutate()||busy.current||versionOperation.current)return;
    const currentContent=current.current;
    let applied:ReturnType<typeof applyFigureChange>;
    try{applied=applyFigureChange(currentContent,figureTweak.resultId,figureTweak.change);}
    catch(error){setMessage(`未能按对话改图：${(error as Error).message}`);onFigureTweakHandled?.();return;}
    if(applied.content!==currentContent){
      current.current=applied.content;
      setPast(items=>[...items.slice(-59),currentContent]);setFuture([]);setContent(applied.content);if(!blocked.current)setPhase('ready');
      setMessage(`已按对话改图“${applied.figure.title}”：${applied.changes.join('；')}。可撤销。`);
    }
    onFigureTweakHandled?.();
    },0);
    return ()=>window.clearTimeout(timer);
  },[figureTweak,onFigureTweakHandled,phase,identityFrozen,canMutate,setContent]);
  function undo() {
    if(!canMutate())return;
    const previous = past[past.length - 1]; if (!previous) return;
    setPast(past.slice(0, -1)); setFuture([current.current, ...future]); current.current = previous; setContent(previous);
  }
  function redo() {
    if(!canMutate())return;
    if (!future[0]) return;
    setPast([...past, current.current]); current.current = future[0]; setContent(future[0]); setFuture(future.slice(1));
  }
  function canReplace() { return canMutate() && !identityTransition.current && !busy.current && !versionOperation.current && (!dirty || window.confirm("当前有尚未保存的修改。确定放弃这些修改并切换？建议先保存或导出备份。")); }
  async function openDraft(id: string) {
    if (!id || !canReplace()) return;
    busy.current = true; setPhase("loading");
    try { const result = await request<{ draft: Draft }>(`/api/drafts/${id}`, { headers: { "x-editor-scope": scope.current } }); if(canMutate())adopt(result.draft); }
    catch (e) { if (!alive.current || identityTransition.current) return; setPhase("error"); blocked.current = true; setMessage(e instanceof Error ? e.message : "读取失败。"); }
    finally { busy.current = false; }
  }
  function newDraft() {
    if (!canReplace()) return;
    setStoryboardOpen(false);
    setStoryboardGeneration(value=>value+1);
    const next = createEditorContent();
    resetVersions();
    setSectionId(next.report[0].id); setSlideId(next.slides[0].id); setOutlineQuery(""); previewRef.current?.scrollTo({ top: 0 });
    setRecord(null); pendingId.current = null; acknowledgeSaved(""); blocked.current = false;
    current.current = next; setContent(next); setPast([]); setFuture([]); setPhase("ready"); setMessage(""); setSaveTime("");
  }
  function patchSection(patch: Partial<ReportSection>) { edit({ ...content, report: content.report.map(s => s.id === section.id ? { ...s, ...patch } : s) }); }
  function patchBlockText(blockId: string, text: string) {
    if (!section.blocks) return;
    patchSection({ blocks: section.blocks.map(b => (b.id === blockId ? { ...b, text } : b)) });
  }
  function startBlankReport() {
    const nextSection: ReportSection = { id: crypto.randomUUID(), title: '正文', body: '', source: '' };
    if (!edit({ ...content, report: [nextSection] })) return;
    setSectionId(nextSection.id); setOutlineQuery(''); setBlankReportConfirm(false);
    setStoryboardOpen(false); setStoryboardGeneration(value => value + 1);
    previewRef.current?.scrollTo({ top: 0 });
  }
  function insertFromBlueprint(nodeId: string) {
    try {
      const { content: next, inserted, renumbered } = insertBlueprintNode(current.current, nodeId);
      if (!inserted.length) { setMessage("报告中已有这一节。"); return; }
      if (!edit(parseEditorContent(next))) return;
      setMode("report"); setSectionId(inserted[inserted.length - 1]); setOutlineQuery("");
      const titles = next.report.filter(s => inserted.includes(s.id)).map(s => `“${s.title}”`).join("、");
      setMessage(`已插入${titles}${renumbered ? `，并重排了 ${renumbered} 个章节序号` : ""}。可撤销。`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "未能插入。"); }
  }
  function applyBlueprint(nodes: readonly string[]) {
    try {
      const before = current.current, replacement = blueprintSections({ nodes });
      // Links to sections the skeleton lacks stay in place, so export flags those slides for re-review rather than hiding their origin.
      const kept = new Set(replacement.map(s => s.id));
      // Slides linked to a section an earlier skeleton named differently follow it to its new ID.
      const slides = before.slides.map(s => s.reportLink && LEGACY_SECTION_IDS[s.reportLink.sectionId] && kept.has(LEGACY_SECTION_IDS[s.reportLink.sectionId]) ? { ...s, reportLink: { ...s.reportLink, sectionId: LEGACY_SECTION_IDS[s.reportLink.sectionId] } } : s);
      const orphaned = slides.filter(s => s.reportLink && !kept.has(s.reportLink.sectionId)).length;
      const next = parseEditorContent({ ...before, report: replacement, slides });
      if (!edit(next)) return;
      setMode("report"); setSectionId(next.report[0].id); setOutlineQuery(""); setBlankReportConfirm(false);
      setStoryboardOpen(false); setStoryboardGeneration(value => value + 1);
      previewRef.current?.scrollTo({ top: 0 });
      setMessage(`已按所选报告类型重建骨架，共 ${next.report.length} 节；选中任一节即可看到写作指引，分析模块可随时增删。可撤销。${orphaned ? `${orphaned} 页 PPT 关联的章节不在骨架中，导出前请重新选择依据。` : ""}`);
    } catch (e) { setMessage(e instanceof Error ? e.message : "未能替换。"); }
  }
  /** Inserts a reference token at the cursor and keeps the caret after it. */
  function insertReference(token: string) {
    const el = bodyRef.current, start = el?.selectionStart ?? section.body.length, end = el?.selectionEnd ?? start;
    patchSection({ body: section.body.slice(0, start) + token + section.body.slice(end) });
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  }
  function patchSlide(patch: Partial<Slide>) { edit({ ...content, slides: content.slides.map(s => s.id === slide.id ? { ...s, ...patch } : s) }); }
  /** New and duplicated items land right after the selected one, not after the appendices. */
  const after = <T extends { id: string }>(items: T[], id: string, item: T) => { const at = items.findIndex(x => x.id === id); return [...items.slice(0, at + 1), item, ...items.slice(at + 1)]; };
  function addItem() {
    if (mode === "report") {
      const item: ReportSection = { id: crypto.randomUUID(), title: "新章节", body: "", source: "" };
      if (edit({ ...content, report: after(content.report, section.id, item) })) setSectionId(item.id);
    } else {
      const item: Slide = { id: crypto.randomUUID(), title: "新的一页", body: "", aside: "", notes: "", layout: "content" };
      if (edit({ ...content, slides: after(content.slides, slide.id, item) })) setSlideId(item.id);
    }
  }
  function moveItem(delta: number) {
    if (mode === "report") {
      const items = [...content.report], index = items.findIndex(s => s.id === section.id), target = index + delta;
      if (target < 0 || target >= items.length) return;
      [items[index], items[target]] = [items[target], items[index]]; edit({ ...content, report: items });
    } else {
      const items = [...content.slides], index = items.findIndex(s => s.id === slide.id), target = index + delta;
      if (target < 0 || target >= items.length) return;
      [items[index], items[target]] = [items[target], items[index]]; edit({ ...content, slides: items });
    }
  }
  function duplicateItem() {
    if (mode === "report") { const item = { ...section, id: crypto.randomUUID(), title: `${section.title.slice(0, 145)} 副本`, ...(section.blocks ? { blocks: section.blocks.map(b => ({ ...b, id: crypto.randomUUID() })) } : {}) }; /* Fresh block IDs keep figure numbers and references unambiguous. */ if (edit({ ...content, report: after(content.report, section.id, item) })) setSectionId(item.id); }
    else { const item = { ...slide, id: crypto.randomUUID(), title: `${slide.title.slice(0, 145)} 副本` }; if (edit({ ...content, slides: after(content.slides, slide.id, item) })) setSlideId(item.id); }
  }
  function removeItem() {
    if(!canMutate())return;
    if (mode === "report") { if (content.report.length < 2) return; const index = content.report.findIndex(s => s.id === section.id); const remaining = content.report.filter(s => s.id !== section.id); edit({ ...content, report: remaining }); setSectionId(remaining[Math.min(index, remaining.length - 1)].id); }
    else { if (content.slides.length < 2) return; const index = content.slides.findIndex(s => s.id === slide.id); const remaining = content.slides.filter(s => s.id !== slide.id); edit({ ...content, slides: remaining }); setSlideId(remaining[Math.min(index, remaining.length - 1)].id); }
    setMessage("已移除，可点“撤销”恢复。");
  }
  async function exportFile(kind: "docx" | "appendix" | "pptx" | "json") {
    setExporting(true); setMessage("");
    try {
      const { buildDocx, buildPptx, downloadBlob, fileName } = await import("@/lib/editor-export");
      // Backup must remain available even while a required title is temporarily blank.
      const data = kind === "json" ? current.current : parseEditorContent(current.current);
      if(kind==="pptx"){
        const warnings=await reportExportWarnings(data);
        if(warnings.length&&!window.confirm(`本次 PPT 草稿有 ${warnings.length} 页需复核报告关联：\n${warnings.map(w=>`第 ${w.page} 页：${w.state==='check_failed'?'关联检查未完成':LINK_LABELS[w.state]}`).join('\n')}\n\n这不判断事实真假，也不会自动覆盖内容。确定仍导出这份草稿？取消后可返回核对。`)){
          setMessage("已取消导出，未修改作品。请核对提示页的报告依据与页面内容。");return;
        }
      }
      const blob = kind === "docx" || kind === "appendix" ? await buildDocx(data,reportExportOptions(reportFormat,kind==='appendix'?'appendix':'main')) : kind === "pptx" ? await buildPptx(data) : new Blob([JSON.stringify(data)], { type: "application/json" });
      downloadBlob(blob, `${fileName(data.title)}${kind==='docx'?'-报告正文':kind==='appendix'?'-附录':''}.${kind==='appendix'?'docx':kind}`);
      setMessage(kind==='docx'||kind==='appendix'?`已生成${kind==='appendix'?'独立附录':'报告正文'}。在本地办公软件中更新目录域后即可查看实际分页。${reportFormatNotices(data.report).join('')}`:"已生成下载文件。");
    } catch (e) { setMessage(e instanceof Error ? e.message : "导出失败，请重试。"); }
    finally { setExporting(false); }
  }
  async function importBackup(file: File | undefined) {
    if (!file || !canReplace()) return;
    busy.current = true; setPhase("loading");
    try {
      if (file.size > EDITOR_LIMITS.bytes + PAGE_ART_DRAFT_BYTES) throw new Error(`备份超过 ${EDITOR_SIZE_LABEL}（另含封面图与页框图）。`);
      const raw: unknown = JSON.parse(await file.text());
      if (!alive.current || identityTransition.current || !canMutate()) return;
      if (raw && typeof raw === "object" && "title" in raw && typeof raw.title === "string" && !raw.title.trim()) raw.title = "未命名研究";
      const next = parseEditorContent(raw);
      setStoryboardOpen(false);
      setStoryboardGeneration(value=>value+1);
      resetVersions();
      setSectionId(next.report[0].id); setSlideId(next.slides[0].id); setOutlineQuery(""); previewRef.current?.scrollTo({ top: 0 });
      setRecord(null); pendingId.current = null; acknowledgeSaved(""); blocked.current = false;
      current.current = next; setContent(next); setPast([]); setFuture([]);
      setMessage("已载入备份，将另存为新草稿，不覆盖原作品。");
    } catch (e) { if (!identityTransition.current) setMessage(e instanceof Error ? e.message : "备份格式不正确。"); }
    finally { busy.current = false; if (!identityTransition.current) setPhase(blocked.current ? "error" : "ready"); }
  }

  const loadVersions = useCallback(async () => {
    if (identityTransition.current) return;
    const active = record.current;
    if (!active) { setVersions([]); return; }
    const epoch = ++versionEpoch.current;
    setVersionLoading(true);
    try {
      const result = await request<{ versions: DraftVersionSummary[] }>(`/api/drafts/${active.id}/versions`, { headers: { "x-editor-scope": scope.current } });
      if (epoch === versionEpoch.current && record.current?.id === active.id) setVersions(result.versions);
    } catch (e) { if (epoch === versionEpoch.current) setMessage(e instanceof Error ? e.message : "版本列表读取失败。"); }
    finally { if (epoch === versionEpoch.current) setVersionLoading(false); }
  }, []);
  useEffect(() => { if (libraryOpen) void loadVersions(); }, [libraryOpen, activeDraftId, loadVersions]);

  async function createVersion() {
    if (!canMutate() || busy.current || versionOperation.current || blocked.current) return;
    let label: string;
    try { label = parseVersionLabel(versionLabel); } catch (e) { setMessage((e as Error).message); return; }
    const requested = JSON.stringify(current.current);
    versionOperation.current = true; setVersionBusy(true);
    try {
      const persisted = await save(false, true);
      if (!persisted || identityTransition.current || !canMutate()) return;
      if (JSON.stringify(persisted.content) !== requested) throw new Error("上次重试返回了先前保存的内容。当前文字仍保留，请先点立即保存，再保存命名版本。");
      const previous = pendingVersion.current;
      const attempt = previous && previous.draftId === persisted.id && previous.label === label && previous.revision === persisted.revision ? previous : { id: crypto.randomUUID(), draftId: persisted.id, label, revision: persisted.revision };
      pendingVersion.current = attempt;
      const result = await request<{ version: DraftVersionSummary }>(`/api/drafts/${persisted.id}/versions`, { method: "POST", headers: { "x-editor-scope": scope.current }, body: JSON.stringify({ id: attempt.id, label, revision: persisted.revision }) });
      if (!alive.current || identityTransition.current || !canMutate()) return;
      pendingVersion.current = null;
      versionEpoch.current += 1; setVersionLoading(false);
      setVersions(list => [result.version, ...list.filter(v => v.id !== result.version.id)]);
      setVersionLabel(""); setMessage(`已保存命名版本“${result.version.label}”。恢复时会创建副本，不覆盖原稿。`);
    } catch (e) {
      if (!alive.current || identityTransition.current || !canMutate()) return;
      if (["draft_conflict", "editor_scope_changed"].includes((e as { code?: string }).code || "")) { blocked.current = true; setPhase("conflict"); }
      setMessage(e instanceof Error ? e.message : "命名版本保存失败，原稿与当前内容未改变。");
    } finally {
      versionOperation.current = false; setVersionBusy(false);
      if (!blocked.current) setPhase(JSON.stringify(current.current) === saved.current ? "saved" : "ready");
    }
  }
  async function restoreVersion(version: DraftVersionSummary) {
    if (!canReplace()) return;
    busy.current = true; setPhase("loading");
    try {
      const result = await request<{ version: DraftVersion }>(`/api/drafts/${version.draftId}/versions/${version.id}`, { headers: { "x-editor-scope": scope.current } });
      if (!alive.current || identityTransition.current || !canMutate()) return;
      const next = parseEditorContent(result.version.content);
      resetVersions(); setRecord(null); pendingId.current = null; acknowledgeSaved(""); blocked.current = false;
      setStoryboardOpen(false);setStoryboardGeneration(value=>value+1);
      setOutlineQuery(""); previewRef.current?.scrollTo({ top: 0 });
      current.current = next; setContent(next); setPast([]); setFuture([]); setSectionId(next.report[0].id); setSlideId(next.slides[0].id); setSaveTime("");
      setMessage(`已将“${version.label}”打开为新作品，自动保存后生成独立草稿。原稿和历史版本均保留。`);
    } catch (e) { if (!identityTransition.current) setMessage(e instanceof Error ? e.message : "读取版本失败，当前内容未改变。"); }
    finally { busy.current = false; if (!identityTransition.current) setPhase(blocked.current ? "error" : "ready"); }
  }

  useEffect(() => {
    if (mode !== "report" || view === "write") return;
    const box = previewRef.current;
    const target = box && [...box.querySelectorAll<HTMLElement>("[data-report-section]")].find(el => el.dataset.reportSection === sectionId);
    if (box && target) box.scrollTo({ top: box.scrollTop + target.getBoundingClientRect().top - box.getBoundingClientRect().top - 24, behavior: "instant" });
  }, [sectionId, mode, view]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (fileLibraryOpen || !studioRef.current?.getClientRects().length || event.isComposing || event.altKey || presenting || document.querySelector('dialog[open]')) return;
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key === "s") { event.preventDefault(); if (phase !== "loading" && !busy.current && !versionOperation.current && !blocked.current) void save(); return; }
      const target = event.target;
      if (target instanceof HTMLElement && (target.closest("input,textarea,select") || target.isContentEditable)) return;
      if (phase === "loading" || versionOperation.current) return;
      if (key === "z" || key === "y") { event.preventDefault(); if (key === "y" || event.shiftKey) redo(); else undo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    const dialog = presentRef.current;
    const studio = studioRef.current;
    const trigger = presentationTrigger.current;
    if (!presenting || !dialog) return;
    dialog.showModal();
    const leave = () => { if (window.location.hash !== "#editor") setPresenting(false); };
    window.addEventListener("hashchange", leave);
    return () => { window.removeEventListener("hashchange", leave); dialog.close(); if (studio?.getClientRects().length) trigger?.focus({ preventScroll: true }); };
  }, [presenting]);
  const items = mode === "report" ? content.report : content.slides;
  const itemLimit = mode === "report" ? EDITOR_LIMITS.sections : EDITOR_LIMITS.slides;
  const navigate = localOnly && !projectBinding ? (module: BlueprintModule) => { window.location.hash = module; } : undefined;
  const guide = mode === "report" ? matchBlueprintNode(section.title) : null;
  const labels = reportLabels(content.report);
  // Citation numbers follow the order of first citation across the whole report.
  const cited = referenceNumbers(content), citations = cited.numbers, uncited = new Set(cited.uncited.map(e => e.id));
  /** Every numbered figure, table and equation, in document order, for the reference picker. */
  const referable = content.report.flatMap(s => (s.blocks ?? []).flatMap(b => { const label = labels.get(b.id); return label ? [{ id: b.id, label, title: b.kind === "formula" ? "" : b.text }] : []; }));
  const selectedId = mode === "report" ? section.id : slide.id;
  const selectedIndex = items.findIndex(s => s.id === selectedId);
  const statusText = versionBusy ? "正在保存命名版本…" : phase === "loading" ? "正在读取草稿…" : phase === "saving" ? "正在保存…" : phase === "conflict" ? "版本冲突 · 已暂停保存" : phase === "error" ? "未保存 · 请重试" : dirty ? "有修改 · 即将保存" : activeDraftId ? `已保存 ${saveTime}` : "模板 · 编辑后自动保存";
  const locked = readOnly || identityFrozen || phase === "loading" || phase === "saving" || versionBusy;
  const hasAuthoredReportForSlides = content.title !== "我的市场调查研究" || content.report.length > 6;
  const hasPlaceholderSlidesOnly = content.slides.length === 3 && content.slides[0]?.title === "我的市场调查研究" && content.slides.every(s => !s.reportLink && !s.objects);
  function syncSlidesFromReport() {
    if (locked || typeof storyboardModule.buildTopicSyncedDeck !== "function") return;
    const synced = storyboardModule.buildTopicSyncedDeck(current.current);
    if (!synced.length || !edit({ ...current.current, slides: synced })) return;
    setSlideId(synced[0].id);
    setMessage("已根据当前报告同步生成答辩幻灯片初稿，可继续编辑或撤销。");
  }
  function openSlidesMode() {
    setMode("slides");
    if (!locked && hasAuthoredReportForSlides && hasPlaceholderSlidesOnly && typeof storyboardModule.buildTopicSyncedDeck === "function") {
      const synced = storyboardModule.buildTopicSyncedDeck(current.current);
      if (synced.length && edit({ ...current.current, slides: synced })) {
        setSlideId(synced[0].id);
        setMessage("已根据当前报告自动生成答辩幻灯片初稿，可编辑或撤销。");
      }
    }
  }
  const visibleItems = items.map((item, index) => ({ item, index })).filter(({ item }) => item.title.toLocaleLowerCase().includes(outlineQuery.trim().toLocaleLowerCase()));
  const presentationSlide = content.slides[presentIndex] || content.slides[0];

  const outlineMotion = useKeyedListMotion<HTMLDivElement>({ ids: visibleItems.map(({item}) => `${mode}:${item.id}`), activeId: `${mode}:${selectedId}` });
  const modeMotion = useKeyedListMotion<HTMLDivElement>({ ids: ['report','slides','latex'], activeId: mode, markerAxis: 'horizontal' });
  const viewMotion = useKeyedListMotion<HTMLDivElement>({ ids: ['write','split','preview'], activeId: view, markerAxis: 'horizontal' });
  const versionMotion = useKeyedListMotion<HTMLDivElement>({ ids: versions.map(v=>v.id), enabled: !localOnly && libraryOpen });

  return <section className={styles.studio} id="editor" ref={studioRef} data-view={view} data-outline={outlineOpen} aria-label="报告与 PPT 实时编辑工作区">
    {!localOnly&&<div className={styles.documentBar} aria-label="选择文档工作区">
      <div className={styles.modeGroup}>
        <button type="button" aria-pressed={!fileLibraryOpen} onClick={() => setFileLibraryOpen(false)}>文本草稿</button>
        {!localOnly&&<button type="button" aria-pressed={fileLibraryOpen} onClick={() => setFileLibraryOpen(true)}>Office 原文件</button>}
      </div>
    </div>}
    {!localOnly&&<EditorRecovery onBeforeRestore={beforeRestore}/>}
    {identityFrozen && <div className={styles.notice} role="alert"><span>身份切换保护已开启：当前页不再读写服务器作品。请先导出未保存内容，再手动刷新；页面不会自动丢弃正文。</span><button type="button" onClick={() => void exportFile("json")} disabled={exporting}>下载当前正文备份</button></div>}
    {!localOnly&&fileLibraryOpen&&<div><OfficeFileLibrary/></div>}
    <div hidden={fileLibraryOpen}>
    <div className={styles.documentBar}>
      <div className={styles.identity}><label><span className={styles.srOnly}>研究作品</span><input aria-label="作品名称" maxLength={120} value={content.title} readOnly={readOnly} disabled={phase === "loading" || versionBusy} onChange={e => edit({ ...content, title: e.target.value })}/></label></div>
      <div className={styles.saveGroup}><span role="status" aria-live="polite" className={styles.saveStatus} data-motion-state={localOnly ? (dirty ? "dirty" : "local") : versionBusy ? "saving" : phase === "saving" || phase === "loading" ? "saving" : phase === "error" || phase === "conflict" ? "warning" : dirty ? "dirty" : activeDraftId ? "saved" : "local"} data-warning={phase === "error" || phase === "conflict"}>{projectBinding?.status ?? (localOnly?(dirty?'本页有未备份修改':'本地编辑模式'):statusText)}</span>{localOnly&&<><button type="button" disabled={exporting} onClick={()=>void exportFile('json')}>下载备份</button><button type="button" disabled={readOnly} onClick={()=>importInput.current?.click()}>恢复备份</button></>}{!localOnly&&<><button type="button" title="保存当前草稿（支持保存快捷键）" onClick={() => void save()} disabled={locked || phase === "conflict"}>立即保存</button><button type="button" aria-expanded={libraryOpen} aria-controls="editor-library" onClick={() => setLibraryOpen(!libraryOpen)}>草稿与版本</button></>}</div>
    </div>
    <div className={styles.libraryPanel} id="editor-library" hidden={localOnly||!libraryOpen}>
    <div className={styles.libraryBar}>
      <label>草稿库<select aria-label="选择已保存草稿" value={activeDraftId || ""} disabled={locked} onChange={e => void openDraft(e.target.value)}><option value="">未保存的新作品</option>{drafts.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
      <button type="button" onClick={newDraft} disabled={locked}>＋ 新建作品</button>
      <button type="button" onClick={() => void save(true)} disabled={locked}>另存副本</button>
      <button type="button" onClick={() => { setPhase("loading"); setMessage(""); void connect(); }} disabled={locked}>刷新草稿库</button>
      <button type="button" onClick={() => void exportFile("json")} disabled={exporting}>下载 JSON 备份</button>
      <button type="button" disabled={locked} onClick={() => importInput.current?.click()}>恢复备份</button>
      <input ref={importInput} aria-label="选择要恢复的报告备份文件" type="file" accept="application/json,.json" hidden onChange={e => { void importBackup(e.target.files?.[0]); e.target.value = ""; }}/>
      <details className={styles.storageNote}><summary>保存与隐私</summary><p>正文与讲稿按账户或私密会话保存。匿名会话可在“身份与恢复”设置恢复密钥；下载 JSON 备份可保存当前作品。</p></details>
    </div>
    <div className={styles.versionManager}>
      <div><strong>命名版本</strong><p>自动保存当前进度；在关键节点保留独立版本。每份作品最多 20 个，不自动删除。</p></div>
      <div className={styles.versionForm}><input aria-label="版本名称" maxLength={80} placeholder="例如：初稿完成、答辩前定稿" value={versionLabel} disabled={locked} onChange={e => setVersionLabel(e.target.value)}/><button type="button" title={phase === "error" ? "请先点立即保存，成功后再保存命名版本" : "保存当前已确认的正文和幻灯片"} onClick={() => void createVersion()} disabled={locked || phase === "conflict" || phase === "error" || !versionLabel.trim()}>保存命名版本</button><button type="button" onClick={() => void loadVersions()} disabled={!activeDraftId || versionLoading || locked}>刷新版本</button></div>
      <div ref={versionMotion} className={styles.versionList} aria-busy={versionLoading}>{versions.map(v => <article key={v.id} data-motion-id={v.id}><div><strong>{v.label}</strong><span>{new Date(v.createdAt).toLocaleString("zh-CN")} · 修订 {v.sourceRevision}</span></div><button type="button" aria-label={`将版本“${v.label}”打开为新作品`} disabled={locked} onClick={() => void restoreVersion(v)}>打开为新作品</button></article>)}{!versions.length && <p role="status">{versionLoading ? "正在读取版本…" : "尚无命名版本。自动保存不会创建历史快照。"}</p>}</div>
    </div></div>
    {message && <div className={styles.notice} role={phase === "error" || phase === "conflict" ? "alert" : "status"}><span>{message}</span>{phase === "conflict" && <button type="button" disabled={locked} onClick={() => void save(true)}>保留当前内容为副本</button>}<button type="button" aria-label="关闭提示" onClick={() => setMessage("")}>×</button></div>}
    <div className={styles.toolbar}>
      <div ref={modeMotion} className={styles.modeGroup} role="group" aria-label="编辑内容类型"><span className={styles.motionMarker} data-motion-marker data-motion-variant="pill" aria-hidden="true"/><button data-motion-id="report" type="button" aria-pressed={mode === "report"} onClick={() => setMode("report")}>报告</button><button data-motion-id="slides" type="button" aria-pressed={mode === "slides"} onClick={openSlidesMode}>PPT 幻灯片</button><button data-motion-id="latex" type="button" aria-pressed={mode === "latex"} onClick={() => setMode("latex")}>LaTeX</button></div>
      <div className={styles.history}><button type="button" onClick={undo} disabled={readOnly || !past.length || phase === "loading" || versionBusy}>↶ 撤销</button><button type="button" onClick={redo} disabled={readOnly || !future.length || phase === "loading" || versionBusy}>↷ 重做</button></div>
      <button type="button" className={styles.toolsToggle} aria-expanded={toolsOpen} aria-controls="editor-tools" onClick={()=>setToolsOpen(value=>!value)}>{mode==='slides'?'创作工具':'报告工具'}<span aria-hidden="true">{toolsOpen?'−':'+'}</span></button>
      <button ref={qualityToggleRef} type="button" aria-pressed={qualityOpen} aria-controls="editor-quality" onClick={()=>setQualityOpen(value=>!value)}>发现与矢量编排</button>
      {mode!=='latex'&&<div className={styles.exports}>{mode === "slides" && <button ref={presentationTrigger} type="button" onClick={() => { setPresentIndex(selectedIndex); setShowNotes(false); setPresenting(true); }}>演示预览</button>}{requestedResearchStage !== 'export' && <button type="button" className={styles.primary} onClick={() => void exportFile(mode === "report" ? "docx" : "pptx")} disabled={exporting}>{exporting ? "正在生成…" : mode === "report" ? "导出 Word 报告正文" : "导出 PPTX 草稿"}</button>}</div>}
    </div>
    {requestedResearchStage === 'export' && <div className={styles.toolbar} role="group" aria-label="成果导出选项" aria-busy={exporting}>
      <button type="button" className={styles.primary} disabled={exporting} onClick={() => void exportFile('docx')}>导出 Word 报告正文</button>
      <button type="button" disabled={exporting || !content.report.some(section => reportPart(section.title) === 'appendix')} onClick={() => void exportFile('appendix')}>单独导出 Word 附录</button>
      <button type="button" disabled={exporting} onClick={() => void exportFile('pptx')}>导出 PPTX 草稿</button>
      {exporting && <span role="status">正在生成…</span>}
    </div>}
    {mode==='report'&&blankReportConfirm&&<div className={styles.notice} role="region" aria-label="空白报告确认"><span>将当前 {content.report.length} 个章节替换为一个空白章节？PPT 和 LaTeX 正文保留，替换后可撤销。</span><button type="button" onClick={()=>setBlankReportConfirm(false)}>取消</button><button type="button" disabled={locked} onClick={startBlankReport}>从空白开始</button></div>}
    <div id="editor-tools" className={styles.toolsPanel} hidden={!toolsOpen} aria-label="报告辅助工具">
      {mode==='report'&&<div className={styles.toolActions}><button type="button" disabled={locked} aria-expanded={blankReportConfirm} onClick={()=>setBlankReportConfirm(value=>!value)}>空白报告</button>{requestedResearchStage !== 'export' && <button type="button" disabled={exporting||!content.report.some(s=>reportPart(s.title)==='appendix')} onClick={()=>void exportFile('appendix')}>单独导出 Word 附录</button>}</div>}
      {mode==='report'&&<div ref={benchmarkRef}><BenchmarkPanel content={content} disabled={locked} onInsert={insertFromBlueprint} onApplyBlueprint={applyBlueprint} onNavigate={navigate} onOpenFindings={()=>{setQualityOpen(true);setToolsOpen(false);qualityToggleRef.current?.focus();}}/></div>}
      <ResearchMaterialLibrary context="report"/>
    {mode!=='slides'&&<ReportFramePanel key={(content.reportFrame?.id??'none')+':'+(content.reportFrame?.review?.definitionSha256??'draft')+':'+JSON.stringify(content.figurePalette??content.frameImage?.palette??null)} frame={content.reportFrame} artwork={content.figurePalette??content.frameImage?.palette} visualStyle={content.visualStyle??{schema:'ProjectVisualStyle/v1',paletteId:content.accent==='burgundy'?'plum':content.accent,version:1}} reviewer={hostedSession.session?.user?.id??'local-user'} disabled={locked} onApply={frame=>{if(!canMutate())return;edit(applyReportFrame(current.current,frame));}} onPalette={visualStyle=>{if(!canMutate())return;const next={...current.current,version:3 as const,visualStyle};if(next.reportFrame)next.reportFrame={...next.reportFrame,status:'vector_draft',review:null};edit(parseEditorContent(next));}}/>}
    {mode==='report'&&<EvidenceAppendicesPanel content={content} projectId={projectBinding?.projectId} aiLedger={aiUsageLedger} onRefreshAi={onRefreshAi} aiLoading={aiLoading} disabled={locked} onApply={(sections,base)=>{
      if(!canMutate()||identityTransition.current||busy.current||versionOperation.current||JSON.stringify(current.current)!==base)return false;
      const next=appendEvidenceAppendixSections(current.current,sections);
      if(!edit(next))return false;
      setMessage('已将所选证据附录加入报告，可继续编辑或撤销。');return true;
    }}/>}
    {mode!=='slides'&&<fieldset disabled={readOnly} style={{border:0,padding:0,margin:0,minWidth:0}} aria-label="报告格式设置"><ReportFormatPanel reportTitle={content.title} reportSubtitle={content.subtitle} accent={content.accent} value={reportSettings} onChange={settings=>edit({...content,reportFormat:settings})} sections={content.report} coverImage={content.coverImage} onCoverImage={(cover,palette)=>{if(!canMutate())return;edit(applyCoverImage(current.current,cover,palette));}} figurePalette={content.figurePalette} frameImage={content.frameImage} onFrameImage={frame=>{if(!canMutate())return;edit(applyFrameImage(current.current,frame));}}/></fieldset> }
    </div>
    <div id="editor-quality" hidden={!qualityOpen}><QualityStudio content={content} onChange={next=>edit(parseEditorContent(next))} disabled={locked}/></div>
    <div hidden={mode!=='latex'}><LatexWorkbench content={content} onChange={next=>{edit(next);}} projectId={projectBinding?.projectId ?? (hostedSession.session?.authenticated && activeProjectId && !/^(?:local|demo)/i.test(activeProjectId) ? activeProjectId : undefined)} onSave={projectBinding ? ()=>{if(canMutate())projectBinding.onSave();} : undefined} disabled={locked}/></div>
    <div hidden={mode==='latex'||qualityOpen}>
    <div hidden={!storyboardOpen}><ReportStoryboard key={storyboardGeneration} content={content} disabled={locked} onClose={()=>setStoryboardOpen(false)} onApply={(slides,base,contentVersion)=>{
      if(!canMutate()||identityTransition.current||busy.current||versionOperation.current||JSON.stringify(current.current)!==base)return false;
      try {
        const next=parseEditorContent({...current.current,...(contentVersion===3?{version:3}:{}),slides});
        const firstNew=slides.find(s=>!current.current.slides.some(old=>old.id===s.id));
        if(!edit(next))return false;
        setMode('slides');setSlideId(firstNew?.id||slides[0].id);setStoryboardOpen(false);
        setMessage('已按确认分镜更新 PPT，报告原文未改变。可在本页撤销；请核对保存状态或下载 JSON 备份。');return true;
      } catch(e){setMessage((e as Error).message);return false;}
    }}/></div>
    <div className={styles.viewBar}><button type="button" aria-pressed={outlineOpen} onClick={() => setOutlineOpen(!outlineOpen)}>{outlineOpen ? "收起目录" : "展开目录"}</button><div ref={viewMotion} role="group" aria-label="工作区视图"><span className={styles.motionMarker} data-motion-marker data-motion-variant="pill" aria-hidden="true"/><button data-motion-id="write" type="button" aria-pressed={view === "write"} onClick={() => setView("write")}>专注写作</button><button data-motion-id="split" type="button" aria-pressed={view === "split"} onClick={() => setView("split")}><span className={styles.wideLabel}>编辑与预览</span><span className={styles.compactLabel}>编辑</span></button><button data-motion-id="preview" type="button" aria-pressed={view === "preview"} onClick={() => setView("preview")}>仅预览</button></div><span>{mode === "report" ? `${content.report.reduce((n,s) => n+readSectionProse(s).length,0).toLocaleString()} 字正文` : `${content.slides.length} 页幻灯片`}</span></div>
    <div className={styles.editorGrid}>
      <aside className={styles.outline} aria-label={mode === "report" ? "报告目录" : "幻灯片列表"}>
        <div className={styles.paneLabel}><strong>{mode === "report" ? "章节目录" : "幻灯片"}</strong><span>{items.length} / {itemLimit}</span></div>
        <input className={styles.outlineSearch} aria-label="搜索目录" placeholder="搜索目录…" value={outlineQuery} onChange={e => setOutlineQuery(e.target.value)}/>
        <div ref={outlineMotion} className={styles.itemList}><span className={styles.motionMarker} data-motion-marker aria-hidden="true"/>{visibleItems.map(({ item, index }) => { const report = mode === "report", written = report && (sectionWritten(item as ReportSection) || (reportPart(item.title) === "references" && cited.order.length > 0)); return <button type="button" key={item.id} data-motion-id={`${mode}:${item.id}`} data-mode={mode} data-kind={report ? outlineKind(item.title) : undefined} data-written={report ? String(written) : undefined} title={report ? item.title || "未命名" : undefined} aria-current={selectedId === item.id ? "true" : undefined} onClick={() => report ? setSectionId(item.id) : setSlideId(item.id)}><span className={styles.itemLabel}>{report ? <span className={styles.statusDot} aria-hidden="true"/> : <span className={styles.number}>{String(index + 1).padStart(2, "0")}</span>}<span className={styles.itemTitle}>{item.title || "未命名"}</span>{report && <span className={styles.srOnly}>{written ? "（已撰写）" : "（待撰写）"}</span>}</span>{mode === "slides" && <span className={styles.thumbnail} aria-hidden="true" style={{ borderColor: `#${ACCENTS[content.accent]}` }}><strong>{typeof stripInlineBold === "function" ? stripInlineBold(item.title) : item.title}</strong><span>{(typeof stripInlineBold === "function" ? stripInlineBold(item.body) : item.body).slice(0, 90)}</span></span>}</button>; })}{!visibleItems.length && <p className={styles.noResults} role="status">没有匹配标题。<button type="button" onClick={() => setOutlineQuery("")}>清除搜索</button></p>}</div>
        <button type="button" className={styles.addItem} disabled={readOnly || items.length >= itemLimit || phase === "loading" || versionBusy} onClick={addItem}>＋ {mode === "report" ? "添加章节" : "添加页面"}</button>
      </aside>
      <fieldset className={styles.fields} disabled={readOnly || phase === "loading" || versionBusy}>
        <legend>{mode === "report" ? "章节编辑" : "页面编辑"}</legend>
        <div className={styles.itemActions}><span>第 {selectedIndex + 1} {mode === "report" ? "章" : "页"}</span><button type="button" disabled={selectedIndex === 0} onClick={() => moveItem(-1)} aria-label={mode === "report" ? `向上移动第 ${selectedIndex + 1} 章` : `向上移动第 ${selectedIndex + 1} 页`}>↑</button><button type="button" disabled={selectedIndex === items.length - 1} onClick={() => moveItem(1)} aria-label={mode === "report" ? `向下移动第 ${selectedIndex + 1} 章` : `向下移动第 ${selectedIndex + 1} 页`}>↓</button><button type="button" disabled={items.length >= itemLimit} onClick={duplicateItem} aria-label={mode === "report" ? `复制第 ${selectedIndex + 1} 章` : `复制第 ${selectedIndex + 1} 页`}>复制</button><button type="button" disabled={items.length < 2} onClick={removeItem} aria-label={mode === "report" ? `移除第 ${selectedIndex + 1} 章` : `移除第 ${selectedIndex + 1} 页`}>移除</button></div>
        {mode === "report" ? <>
          <label>章节标题<input aria-label="章节标题" maxLength={150} value={section.title} onChange={e => patchSection({ title: e.target.value })}/></label>
          {/* Paragraph blocks written into the section (method notes, reading paragraphs) count towards its length. */}
          {guide && <BlueprintGuide node={guide} written={writtenLines(readSectionProse(section)).join("").replace(/\s/g, "").length} open={guideOpen} onToggle={setGuideOpen} onNavigate={navigate}/>}
          {guide?.kind === 'appendix' && <AppendixHelper node={guide.id} content={content} questionnaire={questionnaire} disabled={locked}
            onWrite={(lines, what) => { try { if (!edit({ ...content, report: content.report.map(s => s.id === section.id ? { ...s, body: appendLines(s.body, lines, s.title) } : s) })) return '未能写入，请稍后重试。'; setMessage(`已写入${what}（${lines.length} 段），可撤销。`); return ''; } catch (e) { return (e as Error).message; } }}/>}
          {reportPart(section.title) === 'references' && <ReferencesPanel references={content.references ?? []} numbers={citations} uncited={uncited} legacy={section.body} disabled={locked}
            onChange={(next: ReferenceEntry[]) => edit({ ...content, references: next })}
            onImport={(entries: ReferenceEntry[]) => { if (edit({ ...content, references: [...(content.references ?? []), ...entries], report: content.report.map(s => s.id === section.id ? { ...s, body: '' } : s) })) setMessage(`已把 ${entries.length} 条手写文献转为文献条目，并清空本节正文，可撤销。`); }}/>}
          <div className={styles.bodyTools}><select aria-label="插入图表、公式或文献引用" value="" disabled={!referable.length && !cited.order.length} onChange={e => { const value = e.target.value; if (value.startsWith('ref:')) { insertReference(citationToken(value.slice(4))); return; } const target = referable.find(r => r.id === value); if (target) insertReference(referenceToken(target.label.kind, target.id)); }}><option value="">{referable.length || cited.order.length ? "插入引用…" : "暂无可引用的图表、公式或文献"}</option>{referable.length > 0 && <optgroup label="图、表与公式">{referable.map(r => <option key={r.id} value={r.id}>{r.label.reference}{r.title ? `  ${r.title}` : ""}</option>)}</optgroup>}{cited.order.length > 0 && <optgroup label="参考文献">{cited.order.map(entry => <option key={entry.id} value={`ref:${entry.id}`}>文献 {citations.get(entry.id)} · {formatReference(entry).slice(0, 60)}</option>)}</optgroup>}</select><span>行内公式写作 <code>$…$</code>，例如 <code>$n_0$</code></span></div>
          {(() => {
            const proseBlockCount = (section.blocks ?? []).filter(b => b.kind === "paragraph" || b.kind === "callout" || b.kind === "citation").length;
            let proseIndex = 0;
            return <>
              <label>{proseBlockCount > 0 ? "正文（首段导语）" : "正文"}<textarea ref={bodyRef} aria-label={proseBlockCount > 0 ? "章节首段导语正文" : "章节正文"} className={styles.bodyInput} maxLength={12000} value={section.body} onChange={e => patchSection({ body: e.target.value })} placeholder={guide ? (guide.kind === "chapter" ? "本章导语（可选）" : "写下本节内容…") : "写下本章内容…"}/></label>
              <span className={styles.counter}>{section.body.length.toLocaleString()} / 12,000 字{proseBlockCount > 0 ? ` · 含穿插段落共 ${readSectionProse(section).length.toLocaleString()} 字` : ""}</span>
              {proseBlockCount > 0 && (section.blocks ?? []).map(block => {
                if (block.kind === "paragraph" || block.kind === "callout" || block.kind === "citation") {
                  proseIndex += 1;
                  const kindTag = block.kind === "callout" ? "提示框" : block.kind === "citation" ? "引文块" : `后续段落 ${proseIndex}`;
                  return (
                    <label key={block.id}>
                      {kindTag}
                      <textarea aria-label={`编辑${kindTag}内容`} rows={4} maxLength={12000} value={block.text} onChange={e => patchBlockText(block.id, e.target.value)} placeholder="编辑穿插段落内容…" />
                    </label>
                  );
                }
                const exLabel = labels.get(block.id)?.reference ?? (block.kind === "table" ? "表" : block.kind === "chart" ? "图" : "公式");
                return (
                  <span key={block.id} className={styles.counter}>
                    ↳ 穿插展品：{exLabel}{block.kind === "formula" ? ` · $${block.text}$` : block.text ? ` · ${block.text}` : ""}
                  </span>
                );
              })}
            </>;
          })()}
          <label>来源与说明<textarea aria-label="本章来源与说明" rows={3} maxLength={1500} value={section.source} onChange={e => patchSection({ source: e.target.value })} placeholder="文献、报告页码、访谈编号或尚待核实的依据"/></label>
          <details className={styles.coverSettings}><summary>封面设置</summary><label>报告副标题<input aria-label="报告副标题" maxLength={240} value={content.subtitle} onChange={e => edit({ ...content, subtitle: e.target.value })}/></label></details>
          <button type="button" className={styles.outlineButton} aria-expanded={storyboardOpen} onClick={()=>setStoryboardOpen(!storyboardOpen)}>从报告制作 PPT</button>
        </> : <>
          <ReportLinkNotice content={content} slide={slide}/>
          <div className={styles.toolActions}><button type="button" className={styles.outlineButton} aria-expanded={storyboardOpen} onClick={()=>setStoryboardOpen(!storyboardOpen)}>打开报告分镜</button>{hasAuthoredReportForSlides && typeof storyboardModule.buildTopicSyncedDeck === "function" && <button type="button" className={styles.outlineButton} disabled={locked} onClick={syncSlidesFromReport}>按当前报告同步答辩 PPT</button>}</div>
          <div className={styles.designSettings}><label>版式<select aria-label="页面版式" disabled={!!slide.objects} value={slide.layout} onChange={e => patchSlide({ layout: e.target.value as Slide["layout"] })}>{slide.objects?<option value={slide.layout}>{QUALITY_LAYOUT_LABELS[slide.layout as keyof typeof QUALITY_LAYOUT_LABELS]??"自由对象布局"}</option>:<><option value="cover">封面</option><option value="content">标题与正文</option><option value="two-column">正文与旁注</option></>}</select></label>{slide.objects&&<button type="button" onClick={()=>setQualityOpen(true)}>打开对象编排</button>}
          <label>强调色<select aria-label="演示文稿强调色" value={content.accent} onChange={e => edit({ ...content, accent: e.target.value as EditorContent["accent"] })}><option value="teal">深青</option><option value="blue">学术蓝</option><option value="burgundy">酒红</option></select></label></div>
          <label>页面标题<input aria-label="页面标题" maxLength={150} value={slide.title} onChange={e => patchSlide({ title: e.target.value })}/></label>
          <label>页面正文<textarea aria-label="页面正文" rows={8} maxLength={1800} value={slide.body} onChange={e => patchSlide({ body: e.target.value })}/></label>
          {slide.layout === "two-column" && <label>右侧旁注<textarea aria-label="右侧旁注" rows={4} maxLength={1800} value={slide.aside} onChange={e => patchSlide({ aside: e.target.value })}/></label>}
          <label>演讲备注（不显示在画面中）<textarea aria-label="演讲备注" rows={4} maxLength={6000} value={slide.notes} onChange={e => patchSlide({ notes: e.target.value })}/></label>
          {slide.body.length + (slide.layout === "two-column" ? slide.aside.length : 0) > 420 && <p className={styles.warning} role="status">这一页文字较多，建议拆页。PPTX 导出会尝试缩小字号，实际可读性请在演示软件中复核。</p>}
        </>}
      </fieldset>
      <div className={styles.previewPane}>
        <div className={styles.previewHeading}><div><strong>实时预览</strong><span>{mode === "report" ? "连续正文 · A4 导出" : "16:9 · 可编辑文字"}</span></div>{mode === "report" && <button type="button" onClick={()=>{const box=previewRef.current;const target=box&&[...box.querySelectorAll<HTMLElement>('[data-report-section]')].find(element=>element.dataset.reportSection===section.id);if(box&&target)box.scrollTo({top:box.scrollTop+target.getBoundingClientRect().top-box.getBoundingClientRect().top-24,behavior:'instant'});}}>定位当前章节</button>}</div>
        <div className={styles.previewScroll} ref={previewRef} tabIndex={0} role="region" aria-label="实时预览（可滚动）">
          {view !== "write" && (mode === "report" ? <ReportPaper content={content} activeSectionId={section.id} /> : <SlidePreview slide={slide} accent={content.accent} index={selectedIndex} label="PPT 实时预览" quality={content.quality} figures={content.figures} visualStyle={content.visualStyle} projectInk={figureInk(content)} illustrations={content.illustrations}/>)}
        </div>
        <div className={styles.previewFoot}><span>导出后请复核分页与字体</span></div>
      </div>
    </div>
    <dialog ref={presentRef} className={styles.presentation} aria-label="幻灯片演示预览" onCancel={() => setPresenting(false)} onKeyDown={event => {
      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") { event.preventDefault(); setPresentIndex(i => Math.min(content.slides.length-1,i+1)); }
      if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); setPresentIndex(i => Math.max(0,i-1)); }
    }}><header><span>演示预览 · {presentIndex+1} / {content.slides.length}</span><button type="button" autoFocus onClick={() => setPresenting(false)}>退出演示（Esc）</button></header><div className={styles.presentationStage}><SlidePreview slide={presentationSlide} accent={content.accent} index={presentIndex} label="当前演示页面" quality={content.quality} figures={content.figures} visualStyle={content.visualStyle} projectInk={figureInk(content)} illustrations={content.illustrations}/></div><footer><button type="button" disabled={presentIndex === 0} onClick={() => setPresentIndex(i => i-1)}>上一页</button><button type="button" aria-pressed={showNotes} onClick={() => setShowNotes(!showNotes)}>演讲备注</button><button type="button" disabled={presentIndex >= content.slides.length-1} onClick={() => setPresentIndex(i => i+1)}>下一页</button></footer>{showNotes && <p className={styles.speakerNotes} role="status">{presentationSlide.notes || "此页尚无演讲备注。"}</p>}</dialog>
    </div>
    </div>
  </section>;
}

function renderSlideInlineBold(text: string): ReactNode {
  if (!text || typeof splitInlineBold !== 'function') return text;
  const segments = splitInlineBold(text);
  if (!segments.some(seg => seg.bold)) return text;
  return segments.map((seg, i) => (seg.bold ? <strong key={i}>{seg.text}</strong> : seg.text));
}

function SlidePreview({ slide, accent, index, label,quality,figures,visualStyle,projectInk,illustrations }: { slide: Slide; accent: EditorContent["accent"]; index: number; label: string;quality?:EditorContent['quality'];figures?:ReportFigure[];visualStyle?:ProjectVisualStyle;projectInk?:FigureInk;illustrations?:EditorContent['illustrations'] }) {
  const reveal = useContentReveal<HTMLDivElement>({ token: slide.id });
  if(slide.objects)return <QualitySlidePreview slide={slide} quality={quality} figures={figures} visualStyle={visualStyle} projectInk={projectInk} illustrations={illustrations} label={label}/>;
  return <div ref={reveal} className={styles.slideCanvas} data-layout={slide.layout} style={{ "--slide-accent": `#${ACCENTS[accent]}` } as React.CSSProperties} aria-label={label}><h2>{renderSlideInlineBold(slide.title)}</h2><div className={styles.slideBody}><p>{renderSlideInlineBold(slide.body)}</p>{slide.layout === "two-column" && <aside>{renderSlideInlineBold(slide.aside)}</aside>}</div><span className={styles.slideNumber}>{String(index + 1).padStart(2,"0")}</span></div>;
}
