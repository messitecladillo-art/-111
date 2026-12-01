"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type {
  ClaimGuestDraftResult,
  CloudClaimMutateFn,
  CloudClaimReadFn,
} from "@/lib/agent/cloud-project-claim";
import type { AiBlindComplianceLedger } from "@/lib/blind-and-ai-compliance-ledger";
import type { CitationProvenanceLedger } from "@/lib/citation-provenance-ledger";
import type { CompetitionSubmissionManifest } from "@/lib/competition-submission-bundle";
import type { CrossChapterConsistencyLedger } from "@/lib/cross-chapter-consistency-ledger";
import type { DefenseRehearsalPack } from "@/lib/defense-rehearsal-simulator";
import type { Draft, DraftSummary, EditorContent } from "@/lib/editor-model";
import { EDITOR_RECOVERY_EVENT } from "@/lib/editor-recovery";
import type { ExecutivePolicyBriefResult } from "@/lib/executive-policy-brief";
import type { MixedMethodsTriangulationResult } from "@/lib/fdr-and-triangulation-weaver";
import { parseOfficeFilename, parseOfficeLabel } from "@/lib/office-model";
import type { PageBudgetAndDensityPlan } from "@/lib/page-budget-and-density-planner";
import type { Questionnaire } from "@/lib/questionnaire";
import { useKeyedListMotion } from "../motion/useWorkspaceMotion";
import styles from "./OfficeFileLibrary.module.css";
import OnlyOfficeEditor from "./OnlyOfficeEditor";

export const EDITION17_SUBMISSION_BUNDLE_PIECES = [
  {
    code: "01",
    filename: "01_参赛调查报告正本卷.docx",
    badge: "正本卷",
    summary: "含封面、摘要、目录、正文与参考文献，总页数严控在 65 页以内",
  },
  {
    code: "02",
    filename: "02_独立附录与可复现材料卷.docx",
    badge: "附录卷",
    summary: "单独成册承载脱敏调查问卷、变量编码簿、四阶清洗台账与智能辅助透明声明",
  },
  {
    code: "03",
    filename: "03_总决赛10页路演答辩稿.pptx",
    badge: "路演稿",
    summary: "10 页结论先行宽屏幻灯片，逐页附四段式评委追问防守演讲备注",
  },
  {
    code: "04",
    filename: "04_评委追问防守手卡与合规自检清单.md",
    badge: "手卡与清单",
    summary: "含四大问辩口径红线核对表及 submission-manifest.json 逐文件指纹账本",
  },
] as const;

export type CloudProjectOption = {
  id: string;
  title: string;
  revision?: number;
};

export type OfficeFileLibraryProps = {
  content?: EditorContent | null;
  questionnaire?: Questionnaire | null;
  onUpdateContent?: (next: EditorContent) => boolean;
  projectId?: string | null;
  projects?: readonly CloudProjectOption[];
  mutate?: CloudClaimMutateFn;
  read?: CloudClaimReadFn;
  onClaimedToCloud?: (result: ClaimGuestDraftResult) => void;
};

type ExecutiveBriefModuleType = typeof import("@/lib/executive-policy-brief");
type DefenseRehearsalModuleType = typeof import("@/lib/defense-rehearsal-simulator");
type ComplianceLedgerModuleType = typeof import("@/lib/blind-and-ai-compliance-ledger");
type FdrTriangulationModuleType = typeof import("@/lib/fdr-and-triangulation-weaver");
type ConsistencyLedgerModuleType = typeof import("@/lib/cross-chapter-consistency-ledger");
type PageBudgetModuleType = typeof import("@/lib/page-budget-and-density-planner");
type CitationProvenanceModuleType = typeof import("@/lib/citation-provenance-ledger");
type CloudProjectClaimModuleType = typeof import("@/lib/agent/cloud-project-claim");

type TriangulationAppendixBundle = {
  section: EditorContent["report"][number];
  appendixSection: EditorContent["report"][number];
  triangulation: MixedMethodsTriangulationResult;
  markdown: string;
  booktabsMarkdown: string;
};

let rehearsalModulePromise: Promise<DefenseRehearsalModuleType> | null = null;
function loadDefenseRehearsalModule(): Promise<DefenseRehearsalModuleType> {
  if (!rehearsalModulePromise) {
    rehearsalModulePromise = import("@/lib/defense-rehearsal-simulator");
  }
  return rehearsalModulePromise;
}

let complianceModulePromise: Promise<ComplianceLedgerModuleType> | null = null;
function loadComplianceLedgerModule(): Promise<ComplianceLedgerModuleType> {
  if (!complianceModulePromise) {
    complianceModulePromise = import("@/lib/blind-and-ai-compliance-ledger");
  }
  return complianceModulePromise;
}

let triangulationModulePromise: Promise<FdrTriangulationModuleType> | null = null;
function loadTriangulationModule(): Promise<FdrTriangulationModuleType> {
  if (!triangulationModulePromise) {
    triangulationModulePromise = import("@/lib/fdr-and-triangulation-weaver");
  }
  return triangulationModulePromise;
}

let consistencyModulePromise: Promise<ConsistencyLedgerModuleType> | null = null;
function loadConsistencyLedgerModule(): Promise<ConsistencyLedgerModuleType> {
  if (!consistencyModulePromise) {
    consistencyModulePromise = import("@/lib/cross-chapter-consistency-ledger");
  }
  return consistencyModulePromise;
}

let pageBudgetModulePromise: Promise<PageBudgetModuleType> | null = null;
function loadPageBudgetModule(): Promise<PageBudgetModuleType> {
  if (!pageBudgetModulePromise) {
    pageBudgetModulePromise = import("@/lib/page-budget-and-density-planner");
  }
  return pageBudgetModulePromise;
}

let citationModulePromise: Promise<CitationProvenanceModuleType> | null = null;
function loadCitationProvenanceModule(): Promise<CitationProvenanceModuleType> {
  if (!citationModulePromise) {
    citationModulePromise = import("@/lib/citation-provenance-ledger");
  }
  return citationModulePromise;
}

let cloudProjectClaimModulePromise: Promise<CloudProjectClaimModuleType> | null = null;
function loadCloudProjectClaimModule(): Promise<CloudProjectClaimModuleType> {
  if (!cloudProjectClaimModulePromise) {
    cloudProjectClaimModulePromise = import("@/lib/agent/cloud-project-claim");
  }
  return cloudProjectClaimModulePromise;
}

type BundleReceipt = {
  zipFilename: string;
  zipBytes: number;
  zipSha256: string;
  manifest: CompetitionSubmissionManifest;
};

type OfficeKind = "docx" | "pptx";
type OfficeFile = { id: string; filename: string; kind: OfficeKind; revision: number; sha256: string; size: number; updatedAt: string };
type OfficeVersion = { id: string; fileId: string; revision: number; filename: string; kind: OfficeKind; size: number; sha256: string; label: string; createdAt: string };
type Limits = { bytes: number; files: number; versions: number };
type Library = { files: OfficeFile[]; scope: string; storage: "local-r2" | "r2"; available: boolean; limits: Limits };
type Detail = { file: OfficeFile; versions: OfficeVersion[] };
type Task = { controller: AbortController; epoch: number; kind: "refresh" | "open" | "upload" | "download" };
type Attempt = { key: string; fileId: string; versionId: string; target: string | null; baseRevision: number | null };
type RecoveryItem = { key: string; fileId: string; filename: string; kind: OfficeKind; sha256: string; size: number; expiresAt: string | null; recoveryUrl: string };
const MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_LIMITS: Limits = { bytes: MAX_BYTES, files: 20, versions: 20 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[a-f0-9]{64}$/;
const NATIVE_KEY = /^ne_[A-Za-z0-9_-]{43}$/;

class FileServiceError extends Error {
  constructor(message: string, readonly status = 0, readonly code = "") { super(message); }
}
function isFile(value: unknown): value is OfficeFile {
  if (!value || typeof value !== "object") return false;
  const f = value as OfficeFile;
  return UUID.test(f.id) && typeof f.filename === "string" && f.filename.length > 0 && ["docx", "pptx"].includes(f.kind) && Number.isInteger(f.revision) && f.revision > 0 && SHA.test(f.sha256) && Number.isInteger(f.size) && f.size > 0 && f.size <= MAX_BYTES && typeof f.updatedAt === "string";
}
function readLibrary(value: unknown): Library {
  const r = value as Library;
  if (!r || !Array.isArray(r.files) || !r.files.every(isFile) || typeof r.scope !== "string" || !r.scope || !["local-r2", "r2"].includes(r.storage) || typeof r.available !== "boolean" || !r.limits || ![r.limits.bytes, r.limits.files, r.limits.versions].every(n => Number.isInteger(n) && n > 0)) throw new FileServiceError("文件库返回格式异常，未替换当前选择。");
  return r;
}
function readDetail(value: unknown, id: string): Detail {
  const r = value as Detail;
  if (!r || !isFile(r.file) || r.file.id !== id || !Array.isArray(r.versions) || !r.versions.every(v => v && UUID.test(v.id) && v.fileId === id && Number.isInteger(v.revision) && v.revision > 0 && v.revision <= r.file.revision && ["docx", "pptx"].includes(v.kind) && v.kind === r.file.kind && SHA.test(v.sha256) && Number.isInteger(v.size) && v.size > 0 && v.size <= MAX_BYTES && typeof v.filename === "string" && typeof v.label === "string" && typeof v.createdAt === "string")) throw new FileServiceError("版本信息不完整，未替换当前文件。");
  return r;
}
function readRecoveries(value: unknown): RecoveryItem[] {
  const items = (value as { items?: unknown })?.items;
  if (!Array.isArray(items) || items.length > 20 || !items.every((item: unknown) => {
    if (!item || typeof item !== "object") return false;
    const r = item as RecoveryItem;
    return NATIVE_KEY.test(r.key) && UUID.test(r.fileId) && typeof r.filename === "string" && r.filename.length > 0 && r.filename.length <= 255 &&
      ["docx", "pptx"].includes(r.kind) && SHA.test(r.sha256) && Number.isInteger(r.size) && r.size > 0 && r.size <= MAX_BYTES &&
      (r.expiresAt === null || (typeof r.expiresAt === "string" && Number.isFinite(Date.parse(r.expiresAt)))) &&
      r.recoveryUrl === `/api/drafts/native/sessions/${r.key}/recovery`;
  })) throw new FileServiceError("冲突副本列表格式异常，未覆盖当前记录。");
  return items as RecoveryItem[];
}
async function responseError(response: Response): Promise<FileServiceError> {
  let message = `文件服务返回 ${response.status}，请重试。`, code = "";
  try { const body = await response.json() as { error?: { message?: unknown; code?: unknown } }; if (typeof body?.error?.message === "string") message = body.error.message; if (typeof body?.error?.code === "string") code = body.error.code; } catch { /* Preserve a useful error even for a proxy HTML response. */ }
  return new FileServiceError(message, response.status, code);
}
async function jsonRequest(url: string, signal: AbortSignal, init?: RequestInit): Promise<{ value: unknown; status: number }> {
  const response = await fetch(url, { ...init, credentials: "same-origin", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]) });
  if (!response.ok) throw await responseError(response);
  try { return { value: await response.json(), status: response.status }; } catch { throw new FileServiceError("文件服务没有返回完整确认，不能视为已保存。请使用相同文件重试。", response.status); }
}
async function ensureSession(signal: AbortSignal) {
  const establish = async () => { signal.throwIfAborted(); await jsonRequest("/api/drafts/session", signal, { method: "POST" }); };
  if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request("evix-editor-session-v1", { signal }, establish);
  else await establish();
}
function isScopeError(error: unknown) { return error instanceof FileServiceError && ([401, 403].includes(error.status) || /scope_changed|scope_mismatch/.test(error.code)); }
function sizeLabel(size: number) { return size < 1024 * 1024 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1024 / 1024).toFixed(2)} MB`; }
function timeLabel(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "时间待核验" : date.toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }); }
function recoveryDeadline(value: string | null, now: number) {
  if (!value) return { text: "当前不自动清理", urgent: false, expired: false };
  const remaining = Date.parse(value) - now;
  if (remaining <= 0) return { text: "已到期，请刷新核对", urgent: true, expired: true };
  return { text: remaining <= 48 * 60 * 60 * 1000 ? `即将到期，请尽快下载 · ${timeLabel(value)}` : `保留至 ${timeLabel(value)}`, urgent: remaining <= 48 * 60 * 60 * 1000, expired: false };
}
function recoveryExpiredNow(value: string | null) { return value !== null && Date.parse(value) <= Date.now(); }
async function digest(bytes: ArrayBuffer) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(n => n.toString(16).padStart(2, "0")).join(""); }

export default function OfficeFileLibrary({
  content = null,
  questionnaire = null,
  onUpdateContent,
  projectId = null,
  projects,
  mutate: externalMutate,
  read: externalRead,
  onClaimedToCloud,
}: OfficeFileLibraryProps = {}) {
  const inputId = useId();
  const [files, setFiles] = useState<OfficeFile[]>([]);
  const [active, setActive] = useState<OfficeFile | null>(null);
  const [versions, setVersions] = useState<OfficeVersion[]>([]);
  const [picked, setPicked] = useState<File | null>(null);
  const [mode, setMode] = useState<"new" | "version">("new");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState<Task["kind"] | null>(null);
  const [bundleBusy, setBundleBusy] = useState(false);
  const [bundleReceipt, setBundleReceipt] = useState<BundleReceipt | null>(null);
  const [includeExecutivePolicyBrief, setIncludeExecutivePolicyBrief] = useState(false);
  const [briefMod, setBriefMod] = useState<ExecutiveBriefModuleType | null>(null);
  const [remoteBrief, setRemoteBrief] = useState<ExecutivePolicyBriefResult | null>(null);
  const [briefBusy, setBriefBusy] = useState<"preview" | "append" | null>(null);
  const [briefCopyStatus, setBriefCopyStatus] = useState("");
  const [includeRehearsalGuide, setIncludeRehearsalGuide] = useState(false);
  const [rehearsalMod, setRehearsalMod] = useState<DefenseRehearsalModuleType | null>(null);
  const [remoteRehearsal, setRemoteRehearsal] = useState<DefenseRehearsalPack | null>(null);
  const [rehearsalBusy, setRehearsalBusy] = useState(false);
  const [rehearsalCopyStatus, setRehearsalCopyStatus] = useState("");
  const [includeComplianceLedger, setIncludeComplianceLedger] = useState(false);
  const [complianceMod, setComplianceMod] = useState<ComplianceLedgerModuleType | null>(null);
  const [remoteCompliance, setRemoteCompliance] = useState<AiBlindComplianceLedger | null>(null);
  const [complianceBusy, setComplianceBusy] = useState(false);
  const [complianceCopyStatus, setComplianceCopyStatus] = useState("");
  const [triangulationMod, setTriangulationMod] = useState<FdrTriangulationModuleType | null>(null);
  const [remoteTriangulation, setRemoteTriangulation] = useState<TriangulationAppendixBundle | null>(null);
  const [triangulationBusy, setTriangulationBusy] = useState<"preview" | "append" | null>(null);
  const [triangulationCopyStatus, setTriangulationCopyStatus] = useState("");
  const [includeConsistencyLedger, setIncludeConsistencyLedger] = useState(false);
  const [consistencyMod, setConsistencyMod] = useState<ConsistencyLedgerModuleType | null>(null);
  const [remoteConsistency, setRemoteConsistency] = useState<CrossChapterConsistencyLedger | null>(null);
  const [consistencyBusy, setConsistencyBusy] = useState<"preview" | "append" | null>(null);
  const [consistencyCopyStatus, setConsistencyCopyStatus] = useState("");
  const [includePageBudgetPlanner, setIncludePageBudgetPlanner] = useState(false);
  const [pageBudgetMod, setPageBudgetMod] = useState<PageBudgetModuleType | null>(null);
  const [remotePageBudget, setRemotePageBudget] = useState<PageBudgetAndDensityPlan | null>(null);
  const [pageBudgetBusy, setPageBudgetBusy] = useState<"preview" | "append" | null>(null);
  const [pageBudgetCopyStatus, setPageBudgetCopyStatus] = useState("");
  const [includeCitationProvenanceLedger, setIncludeCitationProvenanceLedger] = useState(false);
  const [citationMod, setCitationMod] = useState<CitationProvenanceModuleType | null>(null);
  const [remoteCitation, setRemoteCitation] = useState<CitationProvenanceLedger | null>(null);
  const [citationBusy, setCitationBusy] = useState<"preview" | "append" | "reorder" | null>(null);
  const [citationCopyStatus, setCitationCopyStatus] = useState("");
  const [cloudProjects, setCloudProjects] = useState<CloudProjectOption[]>(() =>
    projects ? [...projects] : [],
  );
  const [cloudClaimProjectId, setCloudClaimProjectId] = useState<string>(
    () => (projectId ?? projects?.[0]?.id ?? "").trim(),
  );
  const [allowSectionMergeOpt, setAllowSectionMergeOpt] = useState<boolean>(true);
  const [cloudClaimBusy, setCloudClaimBusy] = useState<"projects" | "claim" | null>(null);
  const [cloudClaimReceipt, setCloudClaimReceipt] = useState<ClaimGuestDraftResult | null>(null);
  const [cloudClaimError, setCloudClaimError] = useState<string>("");
  const [connection, setConnection] = useState<"loading" | "ready" | "unavailable" | "error" | "scope-blocked">("loading");
  const [storage, setStorage] = useState<Library["storage"] | null>(null);
  const [limits, setLimits] = useState<Limits>(DEFAULT_LIMITS);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [conflictStep, setConflictStep] = useState<"none" | "refresh" | "reselect">("none");
  const alive = useRef(false), epoch = useRef(0), operation = useRef<Task | null>(null);
  const bundleController = useRef<AbortController | null>(null);
  const briefController = useRef<AbortController | null>(null);
  const rehearsalController = useRef<AbortController | null>(null);
  const complianceController = useRef<AbortController | null>(null);
  const triangulationController = useRef<AbortController | null>(null);
  const consistencyController = useRef<AbortController | null>(null);
  const pageBudgetController = useRef<AbortController | null>(null);
  const citationController = useRef<AbortController | null>(null);
  const cloudClaimController = useRef<AbortController | null>(null);
  const scope = useRef(""), scopeBlocked = useRef(false), available = useRef(false);
  const identityTransition = useRef(false);
  const [identityFrozen, setIdentityFrozen] = useState(false);
  const [nativeConfigured, setNativeConfigured] = useState(false);
  const [nativeStatus, setNativeStatus] = useState<"checking" | "ready" | "not-configured" | "error">("checking");
  const [nativeEditing, setNativeEditing] = useState<{ file: OfficeFile; scope: string } | null>(null);
  const [recoveries, setRecoveries] = useState<RecoveryItem[]>([]);
  const [recoveryStatus, setRecoveryStatus] = useState<"loading" | "ready" | "error">("loading");
  const [recoveryBusy, setRecoveryBusy] = useState<string | null>(null);
  const [recoveryClock, setRecoveryClock] = useState(() => Date.now());
  const activeRef = useRef<OfficeFile | null>(null), pickedRef = useRef<File | null>(null);
  const modeRef = useRef<"new" | "version">("new"), limitsRef = useRef(DEFAULT_LIMITS);
  const pending = useRef<Attempt | null>(null), conflict = useRef<"none" | "refresh" | "reselect">("none");
  const blobUrls = useRef(new Set<string>());
  const recoveryEpoch = useRef(0);
  const recoveryListController = useRef<AbortController | null>(null);
  const recoveryDownloadController = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const begin = useCallback((kind: Task["kind"]) => {
    if (!alive.current || identityTransition.current || operation.current) return null;
    const task: Task = { kind, epoch: ++epoch.current, controller: new AbortController() };
    operation.current = task; setBusy(kind); setError(""); setNotice(""); return task;
  }, []);
  const current = useCallback((task: Task) => alive.current && operation.current === task && epoch.current === task.epoch && !task.controller.signal.aborted, []);
  const finish = useCallback((task: Task) => { if (operation.current === task) { operation.current = null; if (alive.current) setBusy(null); } }, []);
  const freezeScope = useCallback(() => {
    scopeBlocked.current = true; available.current = false; setConnection("scope-blocked");
    setError("当前身份或文件库归属已改变。已保留本页选择，上传和下载已暂停；不会自动把文件保存到另一身份。");
  }, []);
  const scopeHeaders = useCallback((): Record<string, string> => scope.current ? { "x-editor-scope": scope.current } : {}, []);
  const acceptLibrary = useCallback((library: Library) => {
    if (scope.current && library.scope !== scope.current) { freezeScope(); throw new FileServiceError("文件库归属已改变。", 409, "editor_scope_changed"); }
    if (scopeBlocked.current) throw new FileServiceError("请先明确重新连接当前身份。", 409, "editor_scope_changed");
    if (!scope.current) scope.current = library.scope;
    if (!library.available) throw new FileServiceError("文件存储服务尚未就绪。已选本地文件仍保留，请稍后刷新。", 503);
    const bounded = { bytes: Math.min(MAX_BYTES, library.limits.bytes), files: Math.min(20, library.limits.files), versions: Math.min(20, library.limits.versions) };
    available.current = true; limitsRef.current = bounded; setLimits(bounded); setFiles(library.files); setStorage(library.storage); setConnection("ready");
  }, [freezeScope]);
  const showFailure = useCallback((failure: unknown, fallback: string) => {
    if (isScopeError(failure)) { freezeScope(); return; }
    if (failure instanceof FileServiceError && failure.status === 503) { available.current = false; setConnection("unavailable"); }
    setError(failure instanceof Error ? failure.message : fallback);
  }, [freezeScope]);

  const loadLibrary = useCallback(async () => {
    if (scopeBlocked.current) return;
    const task = begin("refresh"); if (!task) return;
    try {
      await ensureSession(task.controller.signal);
      if (!current(task)) return;
      const response = await jsonRequest("/api/drafts/files", task.controller.signal, { headers: scopeHeaders() });
      if (!current(task)) return;
      const library = readLibrary(response.value); acceptLibrary(library);
      const selected = activeRef.current;
      if (selected) {
        if (library.files.some(f => f.id === selected.id)) {
          const detail = await jsonRequest(`/api/drafts/files/${selected.id}`, task.controller.signal, { headers: scopeHeaders() });
          if (!current(task)) return;
          const value = readDetail(detail.value, selected.id); activeRef.current = value.file; setActive(value.file); setVersions(value.versions);
        } else { activeRef.current = null; setActive(null); setVersions([]); }
      }
      if (conflict.current !== "none") { conflict.current = "reselect"; setConflictStep("reselect"); setNotice("已刷新服务器版本。请重新选择本地文件，并核对上传目标后再提交。"); }
      else setNotice("文件列表已刷新。选择本地文件不会自动上传。");
    } catch (failure) { if (current(task)) { if (!(failure instanceof FileServiceError && failure.status === 503) && !isScopeError(failure)) { available.current = false; setConnection("error"); } showFailure(failure, "无法连接文件库；本地选择未清空。"); } }
    finally { finish(task); }
  }, [acceptLibrary, begin, current, finish, scopeHeaders, showFailure]);

  const loadRecoveries = useCallback(async () => {
    if (!scope.current || scopeBlocked.current || identityTransition.current) return;
    recoveryListController.current?.abort();
    const controller = new AbortController(), expectedScope = scope.current, expectedEpoch = recoveryEpoch.current;
    recoveryListController.current = controller;
    const currentRecovery = () => alive.current && !controller.signal.aborted && !scopeBlocked.current && !identityTransition.current && scope.current === expectedScope && recoveryEpoch.current === expectedEpoch;
    try {
      const response = await fetch("/api/drafts/native/recoveries", { credentials: "same-origin", cache: "no-store", headers: { "x-editor-scope": expectedScope }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
      if (!response.ok) throw await responseError(response);
      const list = readRecoveries(await response.json());
      if (!currentRecovery()) return;
      setRecoveries(list); setRecoveryClock(Date.now()); setRecoveryStatus("ready");
    } catch { if (currentRecovery()) setRecoveryStatus("error"); }
    finally { if (recoveryListController.current === controller) recoveryListController.current = null; }
  }, []);

  useEffect(() => {
    let cancelled = false; alive.current = true;
    Promise.resolve().then(() => { if (!cancelled) void loadLibrary(); });
    const urls = blobUrls.current;
    return () => { cancelled = true; alive.current = false; operation.current?.controller.abort(); operation.current = null; bundleController.current?.abort(); bundleController.current = null; briefController.current?.abort(); briefController.current = null; rehearsalController.current?.abort(); rehearsalController.current = null; complianceController.current?.abort(); complianceController.current = null; triangulationController.current?.abort(); triangulationController.current = null; consistencyController.current?.abort(); consistencyController.current = null; pageBudgetController.current?.abort(); pageBudgetController.current = null; citationController.current?.abort(); citationController.current = null; cloudClaimController.current?.abort(); cloudClaimController.current = null; recoveryListController.current?.abort(); recoveryDownloadController.current?.abort(); urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); };
  }, [loadLibrary]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (pickedRef.current || operation.current?.kind === "upload") { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", warn); return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    const freeze = () => {
      identityTransition.current = true; scopeBlocked.current = true; available.current = false;
      epoch.current += 1; operation.current?.controller.abort(); operation.current = null;
      bundleController.current?.abort(); bundleController.current = null;
      briefController.current?.abort(); briefController.current = null;
      rehearsalController.current?.abort(); rehearsalController.current = null;
      complianceController.current?.abort(); complianceController.current = null;
      triangulationController.current?.abort(); triangulationController.current = null;
      consistencyController.current?.abort(); consistencyController.current = null;
      pageBudgetController.current?.abort(); pageBudgetController.current = null;
      citationController.current?.abort(); citationController.current = null;
      cloudClaimController.current?.abort(); cloudClaimController.current = null;
      recoveryEpoch.current += 1; recoveryListController.current?.abort(); recoveryDownloadController.current?.abort();
      setIdentityFrozen(true); setBusy(null); setBundleBusy(false); setBriefBusy(null); setRehearsalBusy(false); setComplianceBusy(false); setTriangulationBusy(null); setConsistencyBusy(null); setPageBudgetBusy(null); setCitationBusy(null); setCloudClaimBusy(null); setConnection("scope-blocked");
      setRecoveryBusy(null);
      setError("身份恢复已启动，当前文件选择保留，所有文件请求已暂停。请先处理未保存内容，再手动刷新页面；不会自动切换文件归属。");
    };
    window.addEventListener(EDITOR_RECOVERY_EVENT, freeze);
    return () => window.removeEventListener(EDITOR_RECOVERY_EVENT, freeze);
  }, []);
  useEffect(() => {
    if (connection !== "ready" || identityFrozen || !scope.current) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/drafts/native/status", { credentials: "same-origin", cache: "no-store", headers: scopeHeaders(), signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]) });
        if (!response.ok) throw await responseError(response);
        const result = await response.json() as { configured?: unknown };
        if (controller.signal.aborted || !alive.current) return;
        setNativeConfigured(result?.configured === true);
        setNativeStatus(result?.configured === true ? "ready" : "not-configured");
      } catch {
        if (controller.signal.aborted || !alive.current) return;
        setNativeConfigured(false); setNativeStatus("error");
      }
    })();
    return () => controller.abort();
  }, [connection, identityFrozen, scopeHeaders]);
  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled && connection === "ready" && !identityFrozen) void loadRecoveries(); });
    return () => { cancelled = true; };
  }, [connection, identityFrozen, loadRecoveries]);
  useEffect(() => {
    if (!recoveries.length) return;
    const timer = window.setInterval(() => setRecoveryClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [recoveries.length]);

  function chooseFile(file: File | undefined) {
    if (!file || operation.current || scopeBlocked.current || conflict.current === "refresh") return;
    try { parseOfficeFilename(file.name); } catch (failure) { setError(failure instanceof Error ? failure.message : "文件名或格式无效，原有选择未改变。"); return; }
    if (file.size <= 0 || file.size > limitsRef.current.bytes) { setError(`请选择非空报告或演示文稿文件，单个不超过 ${sizeLabel(limitsRef.current.bytes)}。原有选择未改变。`); return; }
    if (modeRef.current === "version" && activeRef.current && !file.name.toLowerCase().endsWith(`.${activeRef.current.kind}`)) { setError("新版本必须与所选文件保持同一格式；DOCX 和 PPTX 请分别建立文件。"); return; }
    pickedRef.current = file; setPicked(file); setError(""); setNotice("已选择本地文件，尚未上传。请核对目标与版本备注。");
    if (conflict.current === "reselect") { conflict.current = "none"; setConflictStep("none"); }
  }
  function switchMode(next: "new" | "version") {
    if (operation.current || scopeBlocked.current || (next === "version" && !activeRef.current)) return;
    modeRef.current = next; setMode(next); pickedRef.current = null; setPicked(null); pending.current = null;
    if (input.current) input.current.value = "";
    setNotice("上传目标已切换，请重新选择本地文件。"); setError("");
  }
  async function openFile(id: string) {
    if (scopeBlocked.current || !scope.current) return;
    const task = begin("open"); if (!task) return;
    try {
      const result = await jsonRequest(`/api/drafts/files/${id}`, task.controller.signal, { headers: scopeHeaders() });
      if (!current(task)) return;
      const detail = readDetail(result.value, id); activeRef.current = detail.file; setActive(detail.file); setVersions(detail.versions);
      if (modeRef.current === "version") { pickedRef.current = null; setPicked(null); pending.current = null; setNotice("版本目标已更新，请重新选择要上传的本地文件。"); }
    } catch (failure) { if (current(task)) showFailure(failure, "无法读取版本列表。"); }
    finally { finish(task); }
  }
  async function upload() {
    const file = pickedRef.current, selected = modeRef.current === "version" ? activeRef.current : null;
    if (!file || !available.current || !scope.current || scopeBlocked.current || conflict.current !== "none" || (modeRef.current === "version" && !selected)) return;
    const task = begin("upload"); if (!task) return;
    const scopeSnapshot = scope.current;
    try {
      const labelSnapshot = parseOfficeLabel(label), expectedKind = parseOfficeFilename(file.name).kind;
      if (file.size > limitsRef.current.bytes || !/\.(docx|pptx)$/i.test(file.name)) throw new FileServiceError("文件超出当前格式或大小限制。");
      // IDs are bound to exact bytes and metadata, not name/mtime heuristics.
      const hash = await digest(await file.arrayBuffer());
      if (!current(task) || file !== pickedRef.current) return;
      // A list refresh may show an already-committed ambiguous attempt. Retain its
      // original base revision and UUIDs until success or an explicit conflict.
      const key = JSON.stringify({ scope: scopeSnapshot, target: selected?.id || null, name: file.name, sha256: hash, label: labelSnapshot });
      if (pending.current?.key !== key) pending.current = { key, fileId: selected?.id || crypto.randomUUID(), versionId: crypto.randomUUID(), target: selected?.id || null, baseRevision: selected?.revision || null };
      const attempt = pending.current;
      // Reconfirm availability and ownership immediately before the explicit write.
      const check = await jsonRequest("/api/drafts/files", task.controller.signal, { headers: scopeHeaders() });
      if (!current(task)) return;
      const library = readLibrary(check.value); acceptLibrary(library);
      if (scope.current !== scopeSnapshot) throw new FileServiceError("上传前身份发生变化。", 409, "editor_scope_changed");
      if (!selected && library.files.length >= limitsRef.current.files && !library.files.some(f => f.id === attempt.fileId)) throw new FileServiceError("文件数量已达上限；本地文件未上传。请先核对现有文件。");
      const headers: Record<string, string> = { "Content-Type": "application/octet-stream", "x-editor-scope": scopeSnapshot, "x-office-version-id": attempt.versionId, "x-office-name": encodeURIComponent(file.name), "x-office-label": encodeURIComponent(labelSnapshot) };
      if (attempt.target) headers["x-office-base-revision"] = String(attempt.baseRevision);
      else headers["x-office-file-id"] = attempt.fileId;
      const result = await jsonRequest(attempt.target ? `/api/drafts/files/${attempt.target}` : "/api/drafts/files", task.controller.signal, { method: "POST", headers, body: file });
      if (!current(task)) return;
      const saved = result.value as { file: OfficeFile; version: OfficeVersion };
      if (result.status !== 201 || !isFile(saved?.file) || saved.file.id !== attempt.fileId || saved.file.kind !== expectedKind || !saved.version || saved.version.id !== attempt.versionId || saved.version.fileId !== attempt.fileId || saved.version.kind !== expectedKind || saved.version.sha256 !== hash || saved.version.size !== file.size || saved.version.filename !== file.name || saved.version.label !== labelSnapshot || saved.version.revision !== (attempt.baseRevision ?? 0) + 1) throw new FileServiceError("没有收到与本次文件完全匹配的保存确认。结果不确定，请保留相同文件与备注重试；不会重新生成重试编号。");
      activeRef.current = saved.file; setActive(saved.file); setFiles(list => [saved.file, ...list.filter(f => f.id !== saved.file.id)]);
      setVersions(list => [saved.version, ...list.filter(v => v.fileId === saved.file.id && v.id !== saved.version.id)]);
      pickedRef.current = null; setPicked(null); pending.current = null; setLabel("");
      setNotice(`服务器已确认保存：${saved.version.filename} · 第 ${saved.version.revision} 版。已校验上传文件字节。`);
    } catch (failure) {
      if (current(task)) {
        if (failure instanceof FileServiceError && failure.status === 409 && !isScopeError(failure)) { conflict.current = "refresh"; setConflictStep("refresh"); pending.current = null; setError("版本或重试状态发生冲突，未覆盖已有版本。请先刷新，再重新选择本地文件并核对目标版本。"); }
        else showFailure(failure, "上传未确认，本地文件仍保留。可以使用相同文件与备注重试。");
      }
    } finally { finish(task); }
  }
  async function download(version: OfficeVersion) {
    if (scopeBlocked.current || !scope.current) return;
    const task = begin("download"); if (!task) return;
    try {
      const response = await fetch(`/api/drafts/files/${version.fileId}/versions/${version.id}`, { credentials: "same-origin", cache: "no-store", headers: scopeHeaders(), signal: AbortSignal.any([task.controller.signal, AbortSignal.timeout(60_000)]) });
      if (!response.ok) throw await responseError(response);
      if (/json|text\/html/i.test(response.headers.get("Content-Type") || "")) throw new FileServiceError("服务返回了提示信息而非 Office 文件，未生成下载。");
      const blob = await response.blob();
      if (blob.size !== version.size || blob.size > MAX_BYTES || await digest(await blob.arrayBuffer()) !== version.sha256) throw new FileServiceError("下载内容的大小或 SHA-256 与版本记录不符，已阻止保存，请刷新后重试。");
      if (!current(task)) return;
      const url = URL.createObjectURL(blob); blobUrls.current.add(url);
      const link = document.createElement("a"); link.href = url; link.download = version.filename; link.click();
      setTimeout(() => { URL.revokeObjectURL(url); blobUrls.current.delete(url); }, 60_000);
      setNotice(`第 ${version.revision} 版文件校验通过，已交给浏览器下载。请在下载列表确认；未转换文件格式。`);
    } catch (failure) { if (current(task)) showFailure(failure, "下载失败，没有生成文件。"); }
    finally { finish(task); }
  }
  async function downloadRecoveryItem(item: RecoveryItem) {
    if (scopeBlocked.current || !scope.current || recoveryBusy || recoveryDownloadController.current) return;
    if (recoveryExpiredNow(item.expiresAt)) { setError("冲突副本已到期，不能再下载；请刷新列表核对正式文件版本。"); return; }
    const controller = new AbortController(), expectedScope = scope.current, expectedEpoch = recoveryEpoch.current;
    recoveryDownloadController.current = controller;
    const currentRecovery = () => alive.current && !controller.signal.aborted && !scopeBlocked.current && !identityTransition.current && scope.current === expectedScope && recoveryEpoch.current === expectedEpoch;
    setRecoveryBusy(item.key); setError("");
    try {
      const response = await fetch(item.recoveryUrl, { credentials: "same-origin", cache: "no-store", headers: { "x-editor-scope": expectedScope }, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]) });
      if (!response.ok) throw await responseError(response);
      if (/json|text\/html/i.test(response.headers.get("content-type") || "")) throw new FileServiceError("恢复接口没有返回 Office 文件。");
      const blob = await response.blob();
      if (blob.size !== item.size || blob.size > MAX_BYTES || await digest(await blob.arrayBuffer()) !== item.sha256) throw new FileServiceError("冲突副本校验失败，未生成下载。请重试或联系管理员。");
      if (!currentRecovery()) return;
      const url = URL.createObjectURL(blob); blobUrls.current.add(url);
      const link = document.createElement("a"); link.href = url;
      link.download = `${item.filename.replace(/\.(docx|pptx)$/i, "").slice(0, 96)}-冲突编辑副本-${item.key.slice(3, 11)}.${item.kind}`;
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => { URL.revokeObjectURL(url); blobUrls.current.delete(url); }, 60_000);
      setNotice("冲突编辑副本已校验并交给浏览器下载。请在下载列表确认并打开核对；它尚未合并入原文件。");
    } catch (failure) { if (currentRecovery()) showFailure(failure, "冲突副本下载失败，服务器记录未改变。"); }
    finally { if (recoveryDownloadController.current === controller) recoveryDownloadController.current = null; if (alive.current && recoveryEpoch.current === expectedEpoch) setRecoveryBusy(null); }
  }
  async function resolveActiveDraft(
    signal: AbortSignal,
  ): Promise<{ content: EditorContent; draftId: string | null; draftTitle: string | null } | null> {
    if (content) {
      return { content, draftId: null, draftTitle: null };
    }
    const editorModel = await import("@/lib/editor-model");
    if (signal.aborted) return null;
    let resolvedContent: EditorContent | null = null;
    let draftId: string | null = null;
    let draftTitle: string | null = null;
    try {
      await ensureSession(signal);
      const listRes = await jsonRequest("/api/drafts", signal, { headers: scopeHeaders() });
      const drafts = (listRes.value as { drafts?: DraftSummary[]; scope?: string })?.drafts ?? [];
      const listScope = (listRes.value as { scope?: string })?.scope;
      if (scope.current && listScope && listScope !== scope.current) {
        freezeScope();
        return null;
      }
      if (drafts.length > 0) {
        const detailRes = await jsonRequest(`/api/drafts/${drafts[0].id}`, signal, { headers: scopeHeaders() });
        const rawDraft = (detailRes.value as { draft?: Draft })?.draft;
        if (rawDraft?.content) {
          resolvedContent = editorModel.parseEditorContent(rawDraft.content);
          draftId = rawDraft.id ?? drafts[0].id;
          draftTitle = typeof rawDraft.title === "string" ? rawDraft.title : null;
        }
      }
    } catch (draftErr) {
      if (isScopeError(draftErr)) {
        freezeScope();
        return null;
      }
    }
    if (!resolvedContent) {
      resolvedContent = editorModel.createEditorContent();
    }
    return { content: resolvedContent, draftId, draftTitle };
  }
  async function exportDualVolumeSubmissionBundle() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current || citationController.current) return;
    const controller = new AbortController();
    bundleController.current = controller;
    setBundleBusy(true); setError(""); setNotice("");
    try {
      const resolved = await resolveActiveDraft(controller.signal);
      if (!resolved) return;
      const targetContent = resolved.content;

      const bundleMod = await import("@/lib/competition-submission-bundle");
      if (controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = await bundleMod.buildCompetitionSubmissionZip(targetContent, {
        questionnaire,
        includeExecutivePolicyBrief: includeExecutivePolicyBrief,
        includeDefenseRehearsalGuide: includeRehearsalGuide,
        includeComplianceLedger: includeComplianceLedger,
        includeConsistencyLedger: includeConsistencyLedger,
        includePageBudgetPlanner: includePageBudgetPlanner,
        includeCitationProvenanceLedger: includeCitationProvenanceLedger,
      });
      if (controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;

      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function" && typeof document !== "undefined") {
        const url = URL.createObjectURL(built.zipBlob);
        blobUrls.current.add(url);
        const link = document.createElement("a");
        link.href = url;
        link.download = built.zipFilename;
        link.click();
        setTimeout(() => { URL.revokeObjectURL(url); blobUrls.current.delete(url); }, 60_000);
      }

      setBundleReceipt({
        zipFilename: built.zipFilename,
        zipBytes: built.zipBytes.byteLength,
        zipSha256: built.zipSha256,
        manifest: built.manifest,
      });
      setNotice(
        `已生成第十七届国赛双卷交付压缩包：${built.zipFilename}（正本约 ${built.manifest.pageLedger.mainEstimatedPages} / ${built.manifest.pageLedger.mainPageLimit} 页，独立附录 ${built.manifest.pageLedger.appendixSectionCount} 节，路演 ${built.manifest.pageLedger.roadshowSlideCount} 页${includeExecutivePolicyBrief ? "，已附带致决策部门一页纸实证政策内参专报" : ""}${includeRehearsalGuide ? "，已附带 10 分钟陈述计时与二阶追问预案" : ""}${includeComplianceLedger ? "，已附带双盲核验与智能辅助工具规范披露台账" : ""}${includeConsistencyLedger ? "，已附带全卷跨章统计口径与图表数值一致性对账单" : ""}${includePageBudgetPlanner ? "，已附带正本 65 页篇幅配比与图表密度精算单" : ""}${includeCitationProvenanceLedger ? "，已附带参考文献 GB/T 7714 著录与引文溯源核验台账" : ""}）。`,
      );
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "双卷四件套打包未完成，请核对当前报告草稿后重试。");
      }
    } finally {
      if (bundleController.current === controller) bundleController.current = null;
      if (alive.current) setBundleBusy(false);
    }
  }
  async function previewExecutivePolicyBrief() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current) return;
    const controller = new AbortController();
    briefController.current = controller;
    setBriefBusy("preview"); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        briefMod ?? import("@/lib/executive-policy-brief"),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildExecutivePolicyBrief(resolved.content, questionnaire);
      if (alive.current) {
        setBriefMod(loadedMod);
        setRemoteBrief(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "政策内参专报预览生成未完成，请稍后重试。");
      }
    } finally {
      if (briefController.current === controller) briefController.current = null;
      if (alive.current) setBriefBusy(null);
    }
  }
  async function copyExecutivePolicyBriefMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentBrief = content && briefMod
      ? briefMod.buildExecutivePolicyBrief(content, questionnaire)
      : remoteBrief;
    if (!currentBrief) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          briefMod ?? import("@/lib/executive-policy-brief"),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentBrief = loadedMod.buildExecutivePolicyBrief(resolved.content, questionnaire);
        if (alive.current) {
          setBriefMod(loadedMod);
          setRemoteBrief(currentBrief);
        }
      } catch (failure) {
        showFailure(failure, "读取政策内参文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentBrief.markdown);
        if (alive.current) {
          setBriefCopyStatus(`已复制单页内参 Markdown（共 ${currentBrief.charCount} 字）。`);
        }
      } else if (alive.current) {
        setBriefCopyStatus("当前环境不支持自动写入剪贴板，请展开下方单页内参全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setBriefCopyStatus("剪贴板写入未获授权，请展开下方单页内参全文手动复制。");
      }
    }
  }
  async function appendExecutivePolicyBriefToVolume() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current) return;
    const controller = new AbortController();
    briefController.current = controller;
    setBriefBusy("append"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        briefMod ?? import("@/lib/executive-policy-brief"),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildExecutivePolicyBrief(resolved.content, questionnaire);
      const nextContent = loadedMod.upsertExecutivePolicyBriefAppendix(resolved.content, questionnaire);
      if (onUpdateContent) {
        if (!onUpdateContent(nextContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || built.briefTitle,
            content: nextContent,
          }),
        });
      }
      if (alive.current) {
        setBriefMod(loadedMod);
        setRemoteBrief(loadedMod.buildExecutivePolicyBrief(nextContent, questionnaire));
        setNotice(`已将“${built.appendixSection.title}”写入独立附录章节，不挤占正本 65 页上限。`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "政策内参专报写入独立附录未完成，请核对保存状态后重试。");
      }
    } finally {
      if (briefController.current === controller) briefController.current = null;
      if (alive.current) setBriefBusy(null);
    }
  }
  async function previewDefenseRehearsalPack() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current) return;
    const controller = new AbortController();
    rehearsalController.current = controller;
    setRehearsalBusy(true); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        rehearsalMod ?? loadDefenseRehearsalModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildDefenseRehearsalPack(resolved.content, questionnaire);
      if (alive.current) {
        setRehearsalMod(loadedMod);
        setRemoteRehearsal(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "陈述计时手卡与二阶追问预览生成未完成，请稍后重试。");
      }
    } finally {
      if (rehearsalController.current === controller) rehearsalController.current = null;
      if (alive.current) setRehearsalBusy(false);
    }
  }
  async function copyDefenseRehearsalMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentPack = content && rehearsalMod
      ? rehearsalMod.buildDefenseRehearsalPack(content, questionnaire)
      : remoteRehearsal;
    if (!currentPack) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          rehearsalMod ?? loadDefenseRehearsalModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentPack = loadedMod.buildDefenseRehearsalPack(resolved.content, questionnaire);
        if (alive.current) {
          setRehearsalMod(loadedMod);
          setRemoteRehearsal(currentPack);
        }
      } catch (failure) {
        showFailure(failure, "读取陈述计时手卡与二阶追问文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentPack.markdown);
        if (alive.current) {
          setRehearsalCopyStatus(
            `已复制《${currentPack.handcardFileName}》全文（10 页共 ${currentPack.totalAllocatedSeconds} 秒 · ${currentPack.crossExamChains.length} 组二阶追问）。`,
          );
        }
      } else if (alive.current) {
        setRehearsalCopyStatus("当前环境不支持自动写入剪贴板，请展开下方手卡全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setRehearsalCopyStatus("剪贴板写入未获授权，请展开下方手卡全文手动复制。");
      }
    }
  }
  async function previewComplianceLedger() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current) return;
    const controller = new AbortController();
    complianceController.current = controller;
    setComplianceBusy(true); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        complianceMod ?? loadComplianceLedgerModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildBlindAndAiComplianceLedger(resolved.content, questionnaire);
      if (alive.current) {
        setComplianceMod(loadedMod);
        setRemoteCompliance(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "双盲核验与智能辅助工具规范披露台账生成未完成，请稍后重试。");
      }
    } finally {
      if (complianceController.current === controller) complianceController.current = null;
      if (alive.current) setComplianceBusy(false);
    }
  }
  async function copyComplianceLedgerMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentLedger = content && complianceMod
      ? complianceMod.buildBlindAndAiComplianceLedger(content, questionnaire)
      : remoteCompliance;
    if (!currentLedger) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          complianceMod ?? loadComplianceLedgerModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentLedger = loadedMod.buildBlindAndAiComplianceLedger(resolved.content, questionnaire);
        if (alive.current) {
          setComplianceMod(loadedMod);
          setRemoteCompliance(currentLedger);
        }
      } catch (failure) {
        showFailure(failure, "读取双盲核验与规范披露台账文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentLedger.markdown);
        if (alive.current) {
          setComplianceCopyStatus(
            `已复制《${currentLedger.ledgerFileName}》全文（12 维通过 ${currentLedger.blindScanSummary.passedDimensions}/${currentLedger.blindScanSummary.totalDimensions} · 5 阶段权责核定）。`,
          );
        }
      } else if (alive.current) {
        setComplianceCopyStatus("当前环境不支持自动写入剪贴板，请展开下方披露台账全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setComplianceCopyStatus("剪贴板写入未获授权，请展开下方披露台账全文手动复制。");
      }
    }
  }
  async function previewMixedTriangulationAppendix() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current) return;
    const controller = new AbortController();
    triangulationController.current = controller;
    setTriangulationBusy("preview"); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        triangulationMod ?? loadTriangulationModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildMixedTriangulationAppendixFromContent(resolved.content, questionnaire);
      if (alive.current) {
        setTriangulationMod(loadedMod);
        setRemoteTriangulation(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "质性定量三角互证对照表预览生成未完成，请稍后重试。");
      }
    } finally {
      if (triangulationController.current === controller) triangulationController.current = null;
      if (alive.current) setTriangulationBusy(null);
    }
  }
  async function copyMixedTriangulationMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentBundle = content && triangulationMod
      ? triangulationMod.buildMixedTriangulationAppendixFromContent(content, questionnaire)
      : remoteTriangulation;
    if (!currentBundle) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          triangulationMod ?? loadTriangulationModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentBundle = loadedMod.buildMixedTriangulationAppendixFromContent(resolved.content, questionnaire);
        if (alive.current) {
          setTriangulationMod(loadedMod);
          setRemoteTriangulation(currentBundle);
        }
      } catch (failure) {
        showFailure(failure, "读取质性定量三角互证对照表文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentBundle.markdown);
        if (alive.current) {
          setTriangulationCopyStatus(
            `已复制《${currentBundle.appendixSection.title}》标准三线表与方法学说明（Cohen's κ = ${currentBundle.triangulation.cohensKappa.toFixed(3)} · 互证完整率 ${(currentBundle.triangulation.concordanceRate * 100).toFixed(1)}%）。`,
          );
        }
      } else if (alive.current) {
        setTriangulationCopyStatus("当前环境不支持自动写入剪贴板，请展开下方三角互证说明全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setTriangulationCopyStatus("剪贴板写入未获授权，请展开下方三角互证说明全文手动复制。");
      }
    }
  }
  async function upsertMixedTriangulationToVolume() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current) return;
    const controller = new AbortController();
    triangulationController.current = controller;
    setTriangulationBusy("append"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        triangulationMod ?? loadTriangulationModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildMixedTriangulationAppendixFromContent(resolved.content, questionnaire);
      const nextContent = loadedMod.upsertMixedTriangulationAppendix(resolved.content, questionnaire);
      if (onUpdateContent) {
        if (!onUpdateContent(nextContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || nextContent.title,
            content: nextContent,
          }),
        });
      }
      if (alive.current) {
        setTriangulationMod(loadedMod);
        setRemoteTriangulation(loadedMod.buildMixedTriangulationAppendixFromContent(nextContent, questionnaire));
        setNotice(`已将“${built.appendixSection.title}”（${built.appendixSection.id}）生成/更新至独立附录卷，不挤占正本 65 页上限。`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "质性定量三角互证附录写入未完成，请核对保存状态后重试。");
      }
    } finally {
      if (triangulationController.current === controller) triangulationController.current = null;
      if (alive.current) setTriangulationBusy(null);
    }
  }
  async function previewCrossChapterConsistencyLedger() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current) return;
    const controller = new AbortController();
    consistencyController.current = controller;
    setConsistencyBusy("preview"); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        consistencyMod ?? loadConsistencyLedgerModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildCrossChapterConsistencyLedger(resolved.content, questionnaire);
      if (alive.current) {
        setConsistencyMod(loadedMod);
        setRemoteConsistency(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "全卷跨章统计口径一致性对账表预览生成未完成，请稍后重试。");
      }
    } finally {
      if (consistencyController.current === controller) consistencyController.current = null;
      if (alive.current) setConsistencyBusy(null);
    }
  }
  async function copyCrossChapterConsistencyMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentLedger = content && consistencyMod
      ? consistencyMod.buildCrossChapterConsistencyLedger(content, questionnaire)
      : remoteConsistency;
    if (!currentLedger) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          consistencyMod ?? loadConsistencyLedgerModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentLedger = loadedMod.buildCrossChapterConsistencyLedger(resolved.content, questionnaire);
        if (alive.current) {
          setConsistencyMod(loadedMod);
          setRemoteConsistency(currentLedger);
        }
      } catch (failure) {
        showFailure(failure, "读取全卷跨章统计口径一致性对账单文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentLedger.markdown);
        if (alive.current) {
          setConsistencyCopyStatus(
            `已复制《${currentLedger.ledgerFileName}》全文（5 类载体 · ${currentLedger.checkedMetricCount} 项指标 · ${currentLedger.statusLabel}）。`,
          );
        }
      } else if (alive.current) {
        setConsistencyCopyStatus("当前环境不支持自动写入剪贴板，请展开下方对账单全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setConsistencyCopyStatus("剪贴板写入未获授权，请展开下方对账单全文手动复制。");
      }
    }
  }
  async function upsertCrossChapterConsistencyToVolume() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current) return;
    const controller = new AbortController();
    consistencyController.current = controller;
    setConsistencyBusy("append"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        consistencyMod ?? loadConsistencyLedgerModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildCrossChapterConsistencyLedger(resolved.content, questionnaire);
      const nextContent = loadedMod.upsertCrossChapterConsistencyAppendix(resolved.content, questionnaire);
      if (onUpdateContent) {
        if (!onUpdateContent(nextContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || nextContent.title,
            content: nextContent,
          }),
        });
      }
      if (alive.current) {
        setConsistencyMod(loadedMod);
        setRemoteConsistency(loadedMod.buildCrossChapterConsistencyLedger(nextContent, questionnaire));
        setNotice(`已将“${built.appendixSection.title}”（${built.appendixSection.id}）生成/更新至独立附录卷，不挤占正本 65 页上限。`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "全卷跨章统计口径对账附录写入未完成，请核对保存状态后重试。");
      }
    } finally {
      if (consistencyController.current === controller) consistencyController.current = null;
      if (alive.current) setConsistencyBusy(null);
    }
  }
  async function previewPageBudgetPlanner() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current) return;
    const controller = new AbortController();
    pageBudgetController.current = controller;
    setPageBudgetBusy("preview"); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        pageBudgetMod ?? loadPageBudgetModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildPageBudgetAndDensityPlan(resolved.content, questionnaire);
      if (alive.current) {
        setPageBudgetMod(loadedMod);
        setRemotePageBudget(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "正本 65 页篇幅配比与图表密度精算预览生成未完成，请稍后重试。");
      }
    } finally {
      if (pageBudgetController.current === controller) pageBudgetController.current = null;
      if (alive.current) setPageBudgetBusy(null);
    }
  }
  async function copyPageBudgetPlannerMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentPlan = content && pageBudgetMod
      ? pageBudgetMod.buildPageBudgetAndDensityPlan(content, questionnaire)
      : remotePageBudget;
    if (!currentPlan) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          pageBudgetMod ?? loadPageBudgetModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentPlan = loadedMod.buildPageBudgetAndDensityPlan(resolved.content, questionnaire);
        if (alive.current) {
          setPageBudgetMod(loadedMod);
          setRemotePageBudget(currentPlan);
        }
      } catch (failure) {
        showFailure(failure, "读取正本 65 页篇幅配比与图表密度精算单文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentPlan.markdown);
        if (alive.current) {
          setPageBudgetCopyStatus(
            `已复制《${currentPlan.plannerFileName}》全文（${currentPlan.statusLabel} · 核心实证 ${currentPlan.empiricalCoreSharePct.toFixed(1)}%）。`,
          );
        }
      } else if (alive.current) {
        setPageBudgetCopyStatus("当前环境不支持自动写入剪贴板，请展开下方精算单全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setPageBudgetCopyStatus("剪贴板写入未获授权，请展开下方精算单全文手动复制。");
      }
    }
  }
  async function upsertPageBudgetAppendixToVolume() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current) return;
    const controller = new AbortController();
    pageBudgetController.current = controller;
    setPageBudgetBusy("append"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        pageBudgetMod ?? loadPageBudgetModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildPageBudgetAndDensityPlan(resolved.content, questionnaire);
      const nextContent = loadedMod.upsertPageBudgetDensityAppendix(resolved.content, questionnaire);
      if (onUpdateContent) {
        if (!onUpdateContent(nextContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || nextContent.title,
            content: nextContent,
          }),
        });
      }
      if (alive.current) {
        setPageBudgetMod(loadedMod);
        setRemotePageBudget(loadedMod.buildPageBudgetAndDensityPlan(nextContent, questionnaire));
        setNotice(`已将“${built.appendixSection.title}”（${built.appendixSection.id}）生成/更新至独立附录卷，不挤占正本 65 页上限。`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "正本篇幅配比与图表密度附录写入未完成，请核对保存状态后重试。");
      }
    } finally {
      if (pageBudgetController.current === controller) pageBudgetController.current = null;
      if (alive.current) setPageBudgetBusy(null);
    }
  }
  async function previewCitationProvenanceLedger() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current || citationController.current) return;
    const controller = new AbortController();
    citationController.current = controller;
    setCitationBusy("preview"); setError("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        citationMod ?? loadCitationProvenanceModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildCitationProvenanceLedger(resolved.content, questionnaire);
      if (alive.current) {
        setCitationMod(loadedMod);
        setRemoteCitation(built);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "参考文献著录规范与引文溯源核验台账预览生成未完成，请稍后重试。");
      }
    } finally {
      if (citationController.current === controller) citationController.current = null;
      if (alive.current) setCitationBusy(null);
    }
  }
  async function copyCitationProvenanceMarkdown() {
    if (identityTransition.current || scopeBlocked.current) return;
    let currentLedger = content && citationMod
      ? citationMod.buildCitationProvenanceLedger(content, questionnaire)
      : remoteCitation;
    if (!currentLedger) {
      const controller = new AbortController();
      try {
        const [resolved, loadedMod] = await Promise.all([
          resolveActiveDraft(controller.signal),
          citationMod ?? loadCitationProvenanceModule(),
        ]);
        if (!resolved || controller.signal.aborted) return;
        currentLedger = loadedMod.buildCitationProvenanceLedger(resolved.content, questionnaire);
        if (alive.current) {
          setCitationMod(loadedMod);
          setRemoteCitation(currentLedger);
        }
      } catch (failure) {
        showFailure(failure, "读取参考文献引文溯源核验台账文本失败，请稍后重试。");
        return;
      }
    }
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(currentLedger.markdown);
        if (alive.current) {
          setCitationCopyStatus(
            `已复制《${currentLedger.ledgerFileName}》全文（1:1 覆盖 ${currentLedger.citedCount}/${currentLedger.referenceCount} · GB/T 7714 齐备 ${currentLedger.gbtCompletenessPct.toFixed(1)}%）。`,
          );
        }
      } else if (alive.current) {
        setCitationCopyStatus("当前环境不支持自动写入剪贴板，请展开下方引文溯源台账全文手动复制。");
      }
    } catch {
      if (alive.current) {
        setCitationCopyStatus("剪贴板写入未获授权，请展开下方引文溯源台账全文手动复制。");
      }
    }
  }
  async function reorderDraftReferencesByAppearance() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current || citationController.current) return;
    const controller = new AbortController();
    citationController.current = controller;
    setCitationBusy("reorder"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        citationMod ?? loadCitationProvenanceModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const reorderedContent = loadedMod.reorderReferencesByFirstAppearance(resolved.content);
      if (onUpdateContent) {
        if (!onUpdateContent(reorderedContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可重排写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || reorderedContent.title,
            content: reorderedContent,
          }),
        });
      }
      if (alive.current) {
        setCitationMod(loadedMod);
        setRemoteCitation(loadedMod.buildCitationProvenanceLedger(reorderedContent, questionnaire));
        setNotice("已按正文首次引用顺序同步重排参考文献著录表，成稿标号与存储顺序 100% 单调对齐。");
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "参考文献顺序重排未完成，请核对保存状态后重试。");
      }
    } finally {
      if (citationController.current === controller) citationController.current = null;
      if (alive.current) setCitationBusy(null);
    }
  }
  async function upsertCitationProvenanceToVolume() {
    if (identityTransition.current || scopeBlocked.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current || citationController.current) return;
    const controller = new AbortController();
    citationController.current = controller;
    setCitationBusy("append"); setError(""); setNotice("");
    try {
      const [resolved, loadedMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        citationMod ?? loadCitationProvenanceModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) return;
      const built = loadedMod.buildCitationProvenanceLedger(resolved.content, questionnaire);
      const nextContent = loadedMod.upsertCitationProvenanceAppendix(resolved.content, questionnaire);
      if (onUpdateContent) {
        if (!onUpdateContent(nextContent)) {
          if (alive.current) {
            setError("当前报告草稿正在变更或暂不可写入，请核对保存状态后重试。");
          }
          return;
        }
      } else if (resolved.draftId) {
        await jsonRequest(`/api/drafts/${resolved.draftId}`, controller.signal, {
          method: "PUT",
          headers: { ...scopeHeaders(), "Content-Type": "application/json" },
          body: JSON.stringify({
            title: resolved.draftTitle || nextContent.title,
            content: nextContent,
          }),
        });
      }
      if (alive.current) {
        setCitationMod(loadedMod);
        setRemoteCitation(loadedMod.buildCitationProvenanceLedger(nextContent, questionnaire));
        setNotice(`已将“${built.appendixSection.title}”（${built.appendixSection.id}）生成/更新至独立附录卷，不挤占正本 65 页上限。`);
      }
    } catch (failure) {
      if (!controller.signal.aborted) {
        showFailure(failure, "参考文献引文溯源附录写入未完成，请核对保存状态后重试。");
      }
    } finally {
      if (citationController.current === controller) citationController.current = null;
      if (alive.current) setCitationBusy(null);
    }
  }
  async function loadCloudProjectsForClaim() {
    if (
      identityTransition.current ||
      scopeBlocked.current ||
      operation.current ||
      cloudClaimController.current
    ) {
      return;
    }
    const controller = new AbortController();
    cloudClaimController.current = controller;
    setCloudClaimBusy("projects");
    setCloudClaimError("");
    try {
      const res = await jsonRequest("/api/projects", controller.signal);
      if (controller.signal.aborted || !alive.current) return;
      const rawProjects = Array.isArray((res.value as { projects?: unknown })?.projects)
        ? ((res.value as { projects: unknown[] }).projects ?? [])
        : [];
      const parsed: CloudProjectOption[] = [];
      for (const item of rawProjects) {
        if (!item || typeof item !== "object") continue;
        const rec = item as Record<string, unknown>;
        if (typeof rec.id === "string" && rec.id.trim() && typeof rec.title === "string" && rec.title.trim()) {
          parsed.push({
            id: rec.id.trim(),
            title: rec.title.trim(),
            ...(typeof rec.revision === "number" ? { revision: rec.revision } : {}),
          });
        }
      }
      setCloudProjects(parsed);
      if (parsed.length > 0 && !cloudClaimProjectId.trim()) {
        setCloudClaimProjectId(parsed[0].id);
      }
      setNotice(
        parsed.length > 0
          ? `已读取 ${parsed.length} 个团队云端项目，可选择目标项目一键升舱同步本地草稿。`
          : "当前账号下暂无已创建的团队云项目，请先前往项目页创建团队项目后再执行升舱。",
      );
    } catch (failure) {
      if (!controller.signal.aborted && alive.current) {
        const msg =
          failure instanceof FileServiceError && (failure.status === 401 || failure.status === 403)
            ? "请先完成团队邮箱登录（支持高校 .edu.cn 邮箱自助验证），再读取团队云项目列表。"
            : failure instanceof Error
              ? failure.message
              : "暂时无法读取团队云项目列表，请核对登录状态后重试。";
        setCloudClaimError(msg);
      }
    } finally {
      if (cloudClaimController.current === controller) cloudClaimController.current = null;
      if (alive.current) setCloudClaimBusy(null);
    }
  }
  async function claimLocalDraftToCloudProject() {
    if (
      identityTransition.current ||
      scopeBlocked.current ||
      operation.current ||
      bundleController.current ||
      cloudClaimController.current
    ) {
      return;
    }
    const targetProjectId = (cloudClaimProjectId || projectId || "").trim();
    if (!targetProjectId) {
      setCloudClaimError("请先选择或输入目标团队云项目编号后再执行本地草稿升舱。");
      return;
    }
    const controller = new AbortController();
    cloudClaimController.current = controller;
    setCloudClaimBusy("claim");
    setCloudClaimError("");
    setError("");
    try {
      const [resolved, loadedClaimMod] = await Promise.all([
        resolveActiveDraft(controller.signal),
        loadCloudProjectClaimModule(),
      ]);
      if (!resolved || controller.signal.aborted || identityTransition.current || scopeBlocked.current) {
        return;
      }

      let activeMutate: CloudClaimMutateFn;
      let activeRead: CloudClaimReadFn | undefined = externalRead;

      if (externalMutate) {
        activeMutate = externalMutate;
      } else {
        const sessionRes = await jsonRequest("/api/session", controller.signal);
        const sessionObj = sessionRes.value as { authenticated?: unknown; csrfToken?: unknown };
        if (!sessionObj?.authenticated || typeof sessionObj.csrfToken !== "string" || !sessionObj.csrfToken.trim()) {
          if (alive.current) {
            setCloudClaimError("请先完成团队邮箱登录（支持高校 .edu.cn 邮箱自助验证），再将本地草稿升舱至团队云项目。");
          }
          return;
        }
        const csrfToken = sessionObj.csrfToken.trim();
        activeRead = async (path: string) => {
          const r = await jsonRequest(path, controller.signal);
          return r.value;
        };
        activeMutate = async (path: string, bodyPayload?: unknown, method = "POST") => {
          const headers: Record<string, string> = {
            Accept: "application/json",
            "X-CSRF-Token": csrfToken,
          };
          if (bodyPayload !== undefined) {
            headers["Content-Type"] = "application/json";
          }
          const r = await jsonRequest(path, controller.signal, {
            method,
            headers,
            ...(bodyPayload === undefined ? {} : { body: JSON.stringify(bodyPayload) }),
          });
          return r.value;
        };
      }

      const result = await loadedClaimMod.claimGuestDraftIntoCloudProject({
        projectId: targetProjectId,
        mutate: activeMutate,
        ...(activeRead ? { read: activeRead } : {}),
        questionnaire,
        report: resolved.content,
        allowSectionMerge: allowSectionMergeOpt,
      });

      if (controller.signal.aborted || !alive.current) return;
      setCloudClaimReceipt(result);
      setNotice(result.message);
      onClaimedToCloud?.(result);
    } catch (failure) {
      if (!controller.signal.aborted && alive.current) {
        setCloudClaimError(
          failure instanceof Error
            ? failure.message
            : "本地草稿升舱同步未完成，本地草稿已完整保留，请核对目标项目权限或章节版本状态后重试。",
        );
      }
    } finally {
      if (cloudClaimController.current === controller) cloudClaimController.current = null;
      if (alive.current) setCloudClaimBusy(null);
    }
  }
  function reconnectIdentity() {
    if (identityTransition.current || operation.current || bundleController.current || briefController.current || rehearsalController.current || complianceController.current || triangulationController.current || consistencyController.current || pageBudgetController.current || citationController.current || cloudClaimController.current || !window.confirm("清空本页的文件选择，并重新连接当前身份？不会删除本地原件或已保存版本。请勿将未确认归属的材料上传到新身份。")) return;
    recoveryEpoch.current += 1; recoveryListController.current?.abort(); recoveryDownloadController.current?.abort();
    scope.current = ""; scopeBlocked.current = false; available.current = false; pending.current = null; activeRef.current = null; pickedRef.current = null; conflict.current = "none"; modeRef.current = "new";
    setFiles([]); setActive(null); setVersions([]); setRecoveries([]); setRecoveryStatus("loading"); setRecoveryBusy(null); setPicked(null); setMode("new"); setLabel(""); setConflictStep("none"); setStorage(null); setConnection("loading"); setBundleReceipt(null); setRemoteBrief(null); setBriefCopyStatus(""); setRemoteRehearsal(null); setRehearsalCopyStatus(""); setRemoteCompliance(null); setComplianceCopyStatus(""); setRemoteTriangulation(null); setTriangulationCopyStatus(""); setRemoteConsistency(null); setConsistencyCopyStatus(""); setRemotePageBudget(null); setPageBudgetCopyStatus(""); setRemoteCitation(null); setCitationCopyStatus(""); setCloudClaimReceipt(null); setCloudClaimError("");
    void loadLibrary();
  }

  const unavailable = connection !== "ready", blocked = connection === "scope-blocked";
  const activePolicyBrief = content && briefMod
    ? briefMod.buildExecutivePolicyBrief(content, questionnaire)
    : remoteBrief;
  const activeRehearsalPack = content && rehearsalMod
    ? rehearsalMod.buildDefenseRehearsalPack(content, questionnaire)
    : remoteRehearsal;
  const activeComplianceLedger = content && complianceMod
    ? complianceMod.buildBlindAndAiComplianceLedger(content, questionnaire)
    : remoteCompliance;
  const activeTriangulationBundle = content && triangulationMod
    ? triangulationMod.buildMixedTriangulationAppendixFromContent(content, questionnaire)
    : remoteTriangulation;
  const activeConsistencyLedger = content && consistencyMod
    ? consistencyMod.buildCrossChapterConsistencyLedger(content, questionnaire)
    : remoteConsistency;
  const activePageBudgetPlan = content && pageBudgetMod
    ? pageBudgetMod.buildPageBudgetAndDensityPlan(content, questionnaire)
    : remotePageBudget;
  const activeCitationLedger = content && citationMod
    ? citationMod.buildCitationProvenanceLedger(content, questionnaire)
    : remoteCitation;
  const canUpload = !!picked && !!label.trim() && !busy && !bundleBusy && briefBusy === null && !rehearsalBusy && !complianceBusy && triangulationBusy === null && consistencyBusy === null && pageBudgetBusy === null && citationBusy === null && !unavailable && !blocked && conflictStep === "none" && (mode === "new" || !!active);
  const fileMotion=useKeyedListMotion<HTMLUListElement>({ids:files.map(file=>file.id),activeId:active?.id??null});
  const versionMotion=useKeyedListMotion<HTMLOListElement>({ids:[...versions].sort((a,b)=>b.revision-a.revision).map(version=>version.id)});
  return <section className={styles.library} aria-label="Office 原文件库">
    <header className={styles.heading}><div><span className={styles.kicker}>原始文稿 · 版本留存</span><h2>原文件，按版本保留。</h2><p>独立保存完整报告或演示文稿文件，与文本草稿分开管理。</p></div><span className={styles.storage} role="status" aria-live="polite" data-ready={connection === "ready"}>{connection === "loading" ? "正在连接存储" : connection === "ready" ? storage === "local-r2" ? "本机文档存储" : "云端文件库已连接" : "存储连接待恢复"}</span></header>
    <div className={styles.engineNote} data-configured={nativeConfigured}><strong>{nativeStatus === "ready" ? "在线协同编辑服务已就绪" : "浏览器在线协同编辑尚未连接"}</strong><p>{nativeStatus === "ready" ? "选择报告或演示文稿文件即可开始编辑。文档服务需保持运行；关闭编辑器后，服务器同步确认保存结果才会生成新版本。" : nativeStatus === "checking" ? "正在检查在线协同编辑接入状态；原文件上传和下载不受影响。" : "可先上传、下载和保存版本。浏览器内协同编辑需部署并连接在线文档服务。"}</p></div>
    <section className={styles.uploadPanel} style={{ marginTop: 0, marginBottom: "20px" }} aria-label="第十七届国赛双卷四件套交付包">
      <div className={styles.uploadIntro}>
        <span className={styles.kicker}>第十七届参赛交付 · 正附分卷</span>
        <h3>第十七届国赛双卷四件套交付包</h3>
        <p>遵循正本不超过 65 页与附录单独成册硬规，按需拆分导出正本卷 .docx、独立附录卷 .docx、10 页路演 .pptx 与问辩手卡 .zip。</p>
      </div>
      <div className={styles.uploadControls}>
        <div style={{ display: "grid", gap: "8px" }}>
          {EDITION17_SUBMISSION_BUNDLE_PIECES.map(piece => (
            <div
              key={piece.code}
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px 12px",
                padding: "8px 10px",
                border: "1px solid var(--wb-line)",
                borderRadius: "7px",
                background: "var(--wb-well)",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span className={styles.format}>{piece.badge}</span>
                <strong style={{ fontSize: "13px" }}>{piece.filename}</strong>
              </div>
              <span style={{ fontSize: "12px", color: "var(--wb-muted)" }}>{piece.summary}</span>
            </div>
          ))}
        </div>
        {bundleReceipt && (
          <div className={styles.selection} role="status">
            <div>
              <strong>{bundleReceipt.zipFilename}</strong>
              <span>
                {sizeLabel(bundleReceipt.zipBytes)} · 正本约 {bundleReceipt.manifest.pageLedger.mainEstimatedPages} /{" "}
                {bundleReceipt.manifest.pageLedger.mainPageLimit} 页 · 独立附录{" "}
                {bundleReceipt.manifest.pageLedger.appendixSectionCount} 节（约{" "}
                {bundleReceipt.manifest.pageLedger.appendixEstimatedPages} 页） ·{" "}
                {bundleReceipt.manifest.blindReview.passed ? "双盲匿名核验通过" : "含待人工复核身份线索"}
              </span>
              <details>
                <summary>查看压缩包 SHA-256</summary>
                <code>{bundleReceipt.zipSha256}</code>
              </details>
            </div>
          </div>
        )}
        <details
          aria-label="致决策部门一页纸实证政策内参专报"
          data-testid="office-policy-brief-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>致决策部门一页纸实证政策内参专报（政企采纳备查件）</strong>
            <span style={{ fontSize: "12px", color: "var(--wb-accent)" }}>
              {activePolicyBrief
                ? `${activePolicyBrief.documentNumber} · 共 ${activePolicyBrief.charCount} 字 · ${activePolicyBrief.blindSafety.passed ? "双盲匿名通过" : "待复核脱敏"}`
                : "按需提炼主送部门 · 三条定量发现 · 30 天对照试点 · 止损红线"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 07_致决策部门一页纸实证政策内参专报.md"
                checked={includeExecutivePolicyBrief}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludeExecutivePolicyBrief(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《07_致决策部门一页纸实证政策内参专报.md》（主送部门、三条定量发现与 30 天对照止损红线）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activePolicyBrief && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || blocked || identityFrozen}
                  onClick={() => void previewExecutivePolicyBrief()}
                >
                  {briefBusy === "preview" ? "正在提炼政策内参…" : "生成一页纸政策内参预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyExecutivePolicyBriefMarkdown()}
              >
                复制单页内参 Markdown
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy || bundleBusy || briefBusy !== null || blocked || identityFrozen}
                onClick={() => void appendExecutivePolicyBriefToVolume()}
              >
                {briefBusy === "append" ? "正在写入独立附录…" : "一键写入独立附录章节"}
              </button>
            </div>
            {briefCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {briefCopyStatus}
              </p>
            )}
            {activePolicyBrief && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>专报标题：</strong>
                    {activePolicyBrief.briefTitle}（{activePolicyBrief.documentNumber}）
                  </div>
                  <div>
                    <strong>主送部门：</strong>
                    {activePolicyBrief.recipientDepartment}
                  </div>
                  <div>
                    <strong>核心母洞察：</strong>
                    {activePolicyBrief.motherInsight}
                  </div>
                  <div>
                    <strong>30 天对照试点与止损红线：</strong>
                    {activePolicyBrief.budgetAndStopLoss.stopLossRedline}
                  </div>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看单页内参 Markdown 全文（{activePolicyBrief.charCount} 字）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activePolicyBrief.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="总决赛10分钟陈述计时手卡与二阶追问预案"
          data-testid="office-defense-rehearsal-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>总决赛 10 分钟陈述计时手卡与二阶追问预案（现场演练件）</strong>
            <span style={{ fontSize: "12px", color: "var(--wb-accent)" }}>
              {activeRehearsalPack
                ? `总计 ${activeRehearsalPack.totalAllocatedSeconds} 秒 · 均速 ${activeRehearsalPack.pacingSummary.overallCpm} 字/分 · ${activeRehearsalPack.pacingSummary.pacingReady ? "10 页配速合规" : "含配速预警页"} · ${activeRehearsalPack.crossExamChains.length} 组二阶追问`
                : "按需核算 10 页 600 秒黄金配速 · 210–240 字/分舒适带 · 6 组二阶连环追问"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 05_总决赛10分钟陈述计时手卡与二阶追问预案.md"
                checked={includeRehearsalGuide}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludeRehearsalGuide(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《05_总决赛10分钟陈述计时手卡与二阶追问预案.md》（含 10 页 600 秒配速表与 6 组二阶追问预案）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activeRehearsalPack && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || blocked || identityFrozen}
                  onClick={() => void previewDefenseRehearsalPack()}
                >
                  {rehearsalBusy ? "正在生成演练手卡…" : "生成 10 分钟计时手卡与追问预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyDefenseRehearsalMarkdown()}
              >
                复制计时与二阶追问手卡（.md）
              </button>
            </div>
            {rehearsalCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {rehearsalCopyStatus}
              </p>
            )}
            {activeRehearsalPack && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>配速核验汇总：</strong>
                    {activeRehearsalPack.pacingSummary.headline}
                  </div>
                  <div>
                    <strong>二阶连环追问防线：</strong>
                    已生成 {activeRehearsalPack.crossExamChains.length} 组一阶质询与二阶深挖应答口径（
                    {activeRehearsalPack.crossExamChains.map(c => c.dimensionLabel).join("、")}）
                  </div>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看手卡 Markdown 全文（{activeRehearsalPack.handcardFileName}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activeRehearsalPack.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="双盲匿名核验与智能辅助工具规范披露台账"
          data-testid="office-compliance-ledger-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>双盲匿名核验与智能辅助工具规范披露台账（第 06 件合规备查件）</strong>
            <span style={{ fontSize: "12px", color: activeComplianceLedger && !activeComplianceLedger.compliancePassed ? "var(--wb-risk)" : "var(--wb-accent)" }}>
              {activeComplianceLedger
                ? `12 维通过 ${activeComplianceLedger.blindScanSummary.passedDimensions}/${activeComplianceLedger.blindScanSummary.totalDimensions} · 5 阶段权责核定 · ${activeComplianceLedger.compliancePassed ? "双盲与责任合规" : "含待整改线索"}`
                : "按需执行 12 维双盲深扫 · 五阶段智能辅助工具权责边界核定"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 06_双盲匿名核验与智能辅助工具规范披露台账.md"
                checked={includeComplianceLedger}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludeComplianceLedger(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《06_双盲匿名核验与智能辅助工具规范披露台账.md》（含 12 维双盲核验记录与五阶段人机权责标准三线表）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activeComplianceLedger && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || blocked || identityFrozen}
                  onClick={() => void previewComplianceLedger()}
                >
                  {complianceBusy ? "正在扫描双盲与责任边界…" : "生成双盲与规范披露台账预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyComplianceLedgerMarkdown()}
              >
                复制规范披露台账（.md）
              </button>
            </div>
            {complianceCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {complianceCopyStatus}
              </p>
            )}
            {activeComplianceLedger && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>12 维双盲核验摘要：</strong>
                    {activeComplianceLedger.headline}
                  </div>
                  <div>
                    <strong>五阶段权责承诺：</strong>
                    {activeComplianceLedger.dataIntegrityPledge.pledgeStatement}
                  </div>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看披露台账 Markdown 全文（{activeComplianceLedger.ledgerFileName}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activeComplianceLedger.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="附录 质性深访三级编码与定量实证路径三角互证对照表"
          data-testid="office-mixed-triangulation-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>附录 质性深访三级编码与定量实证路径三角互证对照表（混合互证附录件）</strong>
            <span style={{ fontSize: "12px", color: activeTriangulationBundle && !activeTriangulationBundle.triangulation.triangulationPassed ? "var(--wb-risk)" : "var(--wb-accent)" }}>
              {activeTriangulationBundle
                ? `Cohen's κ = ${activeTriangulationBundle.triangulation.cohensKappa.toFixed(3)} · 互证完整率 ${(activeTriangulationBundle.triangulation.concordanceRate * 100).toFixed(1)}% · ${activeTriangulationBundle.triangulation.triangulationPassed ? "定性定量闭环互证" : "含待追踪分歧"}`
                : "按需编织三级扎根编码 · Cohen's κ 信度与 BH-FDR 定量路径 1:1 互证三线表"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activeTriangulationBundle && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || blocked || identityFrozen}
                  onClick={() => void previewMixedTriangulationAppendix()}
                >
                  {triangulationBusy === "preview" ? "正在编织三角互证矩阵…" : "生成质性定量三角互证三线表预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyMixedTriangulationMarkdown()}
              >
                复制三角互证三线表与方法说明（.md）
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || blocked || identityFrozen}
                onClick={() => void upsertMixedTriangulationToVolume()}
              >
                {triangulationBusy === "append" ? "正在更新独立附录…" : "一键生成/更新三角互证附录节"}
              </button>
            </div>
            {triangulationCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {triangulationCopyStatus}
              </p>
            )}
            {activeTriangulationBundle && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>核心选择性范畴：</strong>
                    {activeTriangulationBundle.triangulation.selectiveCoreTheme}（章节标识：{activeTriangulationBundle.appendixSection.id}）
                  </div>
                  <div>
                    <strong>方法学互证说明：</strong>
                    {activeTriangulationBundle.triangulation.nonCausalInterpretation}
                  </div>
                </div>
                <div
                  style={{
                    overflowX: "auto",
                    padding: "8px 10px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <table
                    aria-label="质性三级编码与定量路径三角互证标准三线表"
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      borderTop: "2px solid var(--wb-text)",
                      borderBottom: "2px solid var(--wb-text)",
                      fontSize: "11px",
                    }}
                  >
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--wb-text)", textAlign: "left" }}>
                        {activeTriangulationBundle.triangulation.headers.map((headerText, colIdx) => (
                          <th key={colIdx} style={{ padding: "6px 8px", fontWeight: 600 }}>
                            {headerText}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeTriangulationBundle.triangulation.rows.map((rowCells, rowIdx) => (
                        <tr
                          key={rowIdx}
                          style={
                            rowIdx === activeTriangulationBundle.triangulation.rows.length - 1
                              ? { borderTop: "1px solid var(--wb-line)", fontWeight: 600 }
                              : undefined
                          }
                        >
                          {rowCells.map((cellText, cellIdx) => (
                            <td key={cellIdx} style={{ padding: "6px 8px", verticalAlign: "top" }}>
                              {cellText}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看完整附录 Markdown 原文（{activeTriangulationBundle.appendixSection.title}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activeTriangulationBundle.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="附录 全卷跨章统计口径与图表数值一致性对账表"
          data-testid="office-consistency-ledger-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>附录 全卷跨章统计口径与图表数值一致性对账表（第 08 件与独立附录件）</strong>
            <span style={{ fontSize: "12px", color: activeConsistencyLedger && !activeConsistencyLedger.passed ? "var(--wb-risk)" : "var(--wb-accent)" }}>
              {activeConsistencyLedger
                ? `5 类载体 · ${activeConsistencyLedger.checkedMetricCount} 项指标 · ${activeConsistencyLedger.statusLabel}`
                : "按需交叉比对摘要、正本、附录、10 页路演与政策内参的样本分母链及 Cronbach's α / KMO / R²"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 08_全卷跨章统计口径与图表数值一致性对账单.md"
                checked={includeConsistencyLedger}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludeConsistencyLedger(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《08_全卷跨章统计口径与图表数值一致性对账单.md》（含五载体样本分母链与核心参数交叉对账标准三线表）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activeConsistencyLedger && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || blocked || identityFrozen}
                  onClick={() => void previewCrossChapterConsistencyLedger()}
                >
                  {consistencyBusy === "preview" ? "正在交叉对账五类载体…" : "生成全卷跨章一致性对账表预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyCrossChapterConsistencyMarkdown()}
              >
                复制跨章一致性对账单（.md）
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || blocked || identityFrozen}
                onClick={() => void upsertCrossChapterConsistencyToVolume()}
              >
                {consistencyBusy === "append" ? "正在更新独立附录…" : "一键生成/更新跨章对账附录节"}
              </button>
            </div>
            {consistencyCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {consistencyCopyStatus}
              </p>
            )}
            {activeConsistencyLedger && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>五载体核验结论：</strong>
                    {activeConsistencyLedger.statusLabel}（章节标识：{activeConsistencyLedger.appendixSection.id}）
                  </div>
                  <div>
                    <strong>跨章口径说明：</strong>
                    {activeConsistencyLedger.summaryText}
                  </div>
                </div>
                {activeConsistencyLedger.conflicts.length > 0 && (
                  <div
                    role="alert"
                    aria-label="跨载体数值冲突清单"
                    style={{
                      display: "grid",
                      gap: "4px",
                      padding: "8px 10px",
                      border: "1px solid var(--wb-risk)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      color: "var(--wb-risk)",
                    }}
                  >
                    {activeConsistencyLedger.conflicts.map((item, idx) => (
                      <div key={`${item.metricId}-${idx}`}>
                        <strong>{item.metricLabel}（{item.conflictingLocation}）：</strong>
                        {item.detail} 建议修复：{item.suggestedFix}。
                      </div>
                    ))}
                  </div>
                )}
                <div
                  style={{
                    overflowX: "auto",
                    padding: "8px 10px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <table
                    aria-label="全卷跨章统计口径与图表数值一致性标准三线表"
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      borderTop: "2px solid var(--wb-text)",
                      borderBottom: "2px solid var(--wb-text)",
                      fontSize: "11px",
                    }}
                  >
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--wb-text)", textAlign: "left" }}>
                        {activeConsistencyLedger.tableHeaders.map((headerText, colIdx) => (
                          <th key={colIdx} style={{ padding: "6px 8px", fontWeight: 600 }}>
                            {headerText}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeConsistencyLedger.metricRows.map(row => (
                        <tr key={row.id} style={{ borderTop: "1px solid var(--wb-line)" }}>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {String(row.index).padStart(2, "0")} {row.label}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top", fontWeight: 600 }}>
                            {row.canonicalValue}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {[row.observedByCarrier.abstract, row.observedByCarrier.main_body]
                              .filter(Boolean)
                              .join(" / ") || "同基准一致"}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {[
                              row.observedByCarrier.standalone_appendix,
                              row.observedByCarrier.roadshow_slides,
                              row.observedByCarrier.executive_brief,
                            ]
                              .filter(Boolean)
                              .join(" / ") || "同基准一致"}
                          </td>
                          <td
                            style={{
                              padding: "6px 8px",
                              verticalAlign: "top",
                              fontWeight: 600,
                              color: row.passed ? "var(--wb-accent)" : "var(--wb-risk)",
                            }}
                          >
                            {row.passed ? "一致通过" : "存在冲突"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看对账单 Markdown 原文（{activeConsistencyLedger.ledgerFileName}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activeConsistencyLedger.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="附录 正本篇幅配比与图表密度核验台账"
          data-testid="office-page-budget-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>附录 正本篇幅配比与图表密度核验台账（第 09 件精算单与独立附录件）</strong>
            <span
              style={{
                fontSize: "12px",
                color: activePageBudgetPlan && !activePageBudgetPlan.passed ? "var(--wb-risk)" : "var(--wb-accent)",
              }}
            >
              {activePageBudgetPlan
                ? `${activePageBudgetPlan.statusLabel} · 核心实证 ${activePageBudgetPlan.empiricalCoreSharePct.toFixed(1)}% · 绪论 ${activePageBudgetPlan.introSharePct.toFixed(1)}%`
                : "按需精算正本 65 页版心折算、六大板块黄金占比与连表无述/纯文密度"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 09_正本65页篇幅配比与图表密度精算单.md"
                checked={includePageBudgetPlanner}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludePageBudgetPlanner(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《09_正本65页篇幅配比与图表密度精算单.md》（含正本 65 页折算水位、六大板块黄金配比三线表与图文呼吸密度诊断）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activePageBudgetPlan && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || blocked || identityFrozen}
                  onClick={() => void previewPageBudgetPlanner()}
                >
                  {pageBudgetBusy === "preview" ? "正在精算版心与密度…" : "生成正本 65 页篇幅与密度精算预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyPageBudgetPlannerMarkdown()}
              >
                复制篇幅与密度精算单（.md）
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || blocked || identityFrozen}
                onClick={() => void upsertPageBudgetAppendixToVolume()}
              >
                {pageBudgetBusy === "append" ? "正在更新独立附录…" : "一键生成/更新篇幅密度附录节"}
              </button>
            </div>
            {pageBudgetCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {pageBudgetCopyStatus}
              </p>
            )}
            {activePageBudgetPlan && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>正本 65 页精算结论：</strong>
                    {activePageBudgetPlan.statusLabel}（安全余量{" "}
                    {activePageBudgetPlan.safetyMarginPages >= 0
                      ? `+${activePageBudgetPlan.safetyMarginPages}`
                      : activePageBudgetPlan.safetyMarginPages}{" "}
                    页 · 独立附录约 {activePageBudgetPlan.appendixEstimatedPages} 页 · 章节标识：
                    {activePageBudgetPlan.appendixSection.id}）
                  </div>
                  <div>
                    <strong>版心与密度说明：</strong>
                    {activePageBudgetPlan.summaryText}
                  </div>
                </div>
                {activePageBudgetPlan.warnings.length > 0 && (
                  <div
                    role="alert"
                    aria-label="篇幅配比与密度预警清单"
                    style={{
                      display: "grid",
                      gap: "4px",
                      padding: "8px 10px",
                      border: "1px solid var(--wb-risk)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      color: "var(--wb-risk)",
                    }}
                  >
                    {activePageBudgetPlan.warnings.map((item, idx) => (
                      <div key={`${item.code}-${idx}`}>
                        <strong>{item.location}：</strong>
                        {item.detail}（调优建议：{item.remediation}）
                      </div>
                    ))}
                  </div>
                )}
                <div
                  style={{
                    overflowX: "auto",
                    padding: "8px 10px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <table
                    aria-label="正本六大板块篇幅配比与图表密度标准三线表"
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      borderTop: "2px solid var(--wb-text)",
                      borderBottom: "2px solid var(--wb-text)",
                      fontSize: "11px",
                    }}
                  >
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--wb-text)", textAlign: "left" }}>
                        {activePageBudgetPlan.tableHeaders.map((headerText, colIdx) => (
                          <th key={colIdx} style={{ padding: "6px 8px", fontWeight: 600 }}>
                            {headerText}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activePageBudgetPlan.pillars.map(pillar => (
                        <tr key={pillar.id} style={{ borderTop: "1px solid var(--wb-line)" }}>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {String(pillar.index).padStart(2, "0")} {pillar.label}
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {pillar.sectionCount} 节
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top", fontWeight: 600 }}>
                            {pillar.estimatedPages.toFixed(1)} 页
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {pillar.sharePct.toFixed(1)}%
                          </td>
                          <td style={{ padding: "6px 8px", verticalAlign: "top" }}>
                            {pillar.goldenRangeText}
                          </td>
                          <td
                            style={{
                              padding: "6px 8px",
                              verticalAlign: "top",
                              fontWeight: 600,
                              color:
                                pillar.status === "optimal"
                                  ? "var(--wb-accent)"
                                  : pillar.status === "not_applicable"
                                    ? "var(--wb-muted)"
                                    : "var(--wb-risk)",
                            }}
                          >
                            {pillar.statusLabel}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看精算单 Markdown 原文（{activePageBudgetPlan.plannerFileName}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activePageBudgetPlan.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="附录 参考文献著录规范与引文溯源核验台账"
          data-testid="office-citation-provenance-panel"
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>附录 参考文献著录规范与引文溯源核验台账（第 10 件整十收官件与独立附录件）</strong>
            <span
              style={{
                fontSize: "12px",
                color: activeCitationLedger && !activeCitationLedger.passed ? "var(--wb-risk)" : "var(--wb-accent)",
              }}
            >
              {activeCitationLedger
                ? `1:1 引用 ${activeCitationLedger.citedCount}/${activeCitationLedger.referenceCount}（${activeCitationLedger.coveragePct.toFixed(1)}%） · GB/T 7714 齐备 ${activeCitationLedger.gbtCompletenessPct.toFixed(1)}% · ${activeCitationLedger.statusLabel}`
                : "按需核验 GB/T 7714—2015 文献要素、1:1 引用闭环、顺序编码单调递增与防伪造占位引文"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                aria-label="打包时附带 10_参考文献GB7714著录与引文溯源核验台账.md"
                checked={includeCitationProvenanceLedger}
                disabled={!!busy || bundleBusy || blocked || identityFrozen}
                onChange={event => setIncludeCitationProvenanceLedger(event.target.checked)}
              />
              <span>
                打包交付压缩包时同步附带《10_参考文献GB7714著录与引文溯源核验台账.md》（集齐 01..10 整十件旗舰竞赛交付包）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {!activeCitationLedger && (
                <button
                  type="button"
                  disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || citationBusy !== null || blocked || identityFrozen}
                  onClick={() => void previewCitationProvenanceLedger()}
                >
                  {citationBusy === "preview" ? "正在核验引文溯源…" : "生成参考文献引文溯源预览"}
                </button>
              )}
              <button
                type="button"
                disabled={blocked || identityFrozen}
                onClick={() => void copyCitationProvenanceMarkdown()}
              >
                复制引文溯源核验台账（.md）
              </button>
              <button
                type="button"
                disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || citationBusy !== null || blocked || identityFrozen}
                onClick={() => void reorderDraftReferencesByAppearance()}
              >
                {citationBusy === "reorder" ? "正在按首次引用重排…" : "按首次引用顺序重排文献"}
              </button>
              <button
                type="button"
                className={styles.primary}
                disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || citationBusy !== null || blocked || identityFrozen}
                onClick={() => void upsertCitationProvenanceToVolume()}
              >
                {citationBusy === "append" ? "正在更新独立附录…" : "一键生成/更新引文溯源附录节"}
              </button>
            </div>
            {citationCopyStatus && (
              <p className={styles.notice} role="status" style={{ margin: 0 }}>
                {citationCopyStatus}
              </p>
            )}
            {activeCitationLedger && (
              <div style={{ display: "grid", gap: "8px", fontSize: "12px", lineHeight: 1.7 }}>
                <div
                  style={{
                    padding: "10px 12px",
                    border: "1px solid var(--wb-line)",
                    borderRadius: "7px",
                    background: "var(--wb-solid)",
                  }}
                >
                  <div>
                    <strong>GB/T 7714—2015 核验结论：</strong>
                    {activeCitationLedger.statusLabel}（底层存储顺序：
                    {activeCitationLedger.storedOrderAligned ? "已与正文首引对齐" : "可一键按首引重排"} · 章节标识：
                    {activeCitationLedger.appendixSection.id}）
                  </div>
                  <div>
                    <strong>引文溯源与闭环说明：</strong>
                    {activeCitationLedger.summaryText}
                  </div>
                </div>
                {activeCitationLedger.warnings.length > 0 && (
                  <div
                    role="alert"
                    aria-label="参考文献溯源与著录预警清单"
                    style={{
                      display: "grid",
                      gap: "4px",
                      padding: "8px 10px",
                      border: "1px solid var(--wb-risk)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      color: "var(--wb-risk)",
                    }}
                  >
                    {activeCitationLedger.warnings.map((item, idx) => (
                      <div key={`${item.code}-${idx}`}>
                        <strong>{item.location}：</strong>
                        {item.message}（整改建议：{item.suggestion}）
                      </div>
                    ))}
                  </div>
                )}
                {activeCitationLedger.rows.length > 0 && (
                  <div
                    style={{
                      overflowX: "auto",
                      padding: "8px 10px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                    }}
                  >
                    <table
                      aria-label="参考文献GB7714著录与引文溯源标准三线表"
                      style={{
                        width: "100%",
                        borderCollapse: "collapse",
                        borderTop: "2px solid var(--wb-text)",
                        borderBottom: "2px solid var(--wb-text)",
                        fontSize: "11px",
                      }}
                    >
                      <thead>
                        <tr style={{ borderBottom: "1px solid var(--wb-text)", textAlign: "left" }}>
                          {activeCitationLedger.tableHeaders.map((headerText, colIdx) => (
                            <th key={colIdx} style={{ padding: "6px 8px", fontWeight: 600 }}>
                              {headerText}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {activeCitationLedger.rows.map((rowCells, rowIdx) => (
                          <tr key={rowIdx} style={{ borderTop: "1px solid var(--wb-line)" }}>
                            {rowCells.map((cellText, cellIdx) => (
                              <td
                                key={cellIdx}
                                style={{
                                  padding: "6px 8px",
                                  verticalAlign: "top",
                                  fontWeight: cellIdx === 0 || cellIdx === 6 ? 600 : 400,
                                  color:
                                    cellIdx === 6
                                      ? cellText === "合规闭环"
                                        ? "var(--wb-accent)"
                                        : "var(--wb-risk)"
                                      : undefined,
                                }}
                              >
                                {cellText}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <details>
                  <summary style={{ cursor: "pointer", color: "var(--wb-accent)" }}>
                    展开查看核验台账 Markdown 原文（{activeCitationLedger.ledgerFileName}）
                  </summary>
                  <pre
                    style={{
                      margin: "8px 0 0",
                      padding: "10px 12px",
                      border: "1px solid var(--wb-line)",
                      borderRadius: "7px",
                      background: "var(--wb-solid)",
                      whiteSpace: "pre-wrap",
                      overflowWrap: "anywhere",
                      fontFamily: "inherit",
                      lineHeight: 1.7,
                    }}
                  >
                    {activeCitationLedger.markdown}
                  </pre>
                </details>
              </div>
            )}
          </div>
        </details>
        <details
          aria-label="本地访客草稿一键升舱与分章无冲突合并面板"
          data-testid="guest-cloud-claim-card"
          open={Boolean(cloudClaimReceipt || cloudClaimError)}
          style={{
            padding: "10px 12px",
            border: "1px solid var(--wb-line)",
            borderRadius: "7px",
            background: "var(--wb-well)",
          }}
        >
          <summary
            style={{
              cursor: "pointer",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              fontSize: "13px",
            }}
          >
            <strong>本地访客草稿一键升舱至团队云项目（多人分章无冲突协同）</strong>
            <span style={{ fontSize: "12px", color: "var(--wb-accent)" }}>
              {cloudClaimReceipt
                ? `${cloudClaimReceipt.status === "claimed" ? "已升舱入库" : cloudClaimReceipt.status === "already_synced" ? "已与云端对齐" : "暂无可升舱草稿"} · 项目 ${cloudClaimReceipt.projectId}`
                : "支持问卷与报告原子同步 · 单章节乐观无冲突合并"}
            </span>
          </summary>
          <div style={{ display: "grid", gap: "10px", marginTop: "10px" }}>
            <div
              data-testid="section-cas-merge-guide"
              style={{
                padding: "10px 12px",
                border: "1px solid var(--wb-line)",
                borderRadius: "7px",
                background: "var(--wb-solid)",
                fontSize: "12px",
                lineHeight: 1.7,
              }}
            >
              <div>
                <strong>赛队多人分章无冲突合并机制说明：</strong>
                可将单机访客态试玩生成的调查问卷与研究报告草稿一键幂等同步至团队云项目版本库。报告提交默认启用单章节乐观无冲突合并（allowSectionMerge）：当多名队员分别修订互不重叠的报告章节（如队员甲完善抽样设计章、队员乙撰写计量实证章）时，云端基于共同基准版本自动合并非重叠章节修订并生成新版本；若同一章节被多人同时修改，则自动触发版本冲突保护以防覆盖丢稿，并可衔接指导教师分章审阅批注协同定稿。
              </div>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
              {cloudProjects.length > 0 && (
                <select
                  data-testid="guest-cloud-project-select"
                  aria-label="选择目标团队云项目"
                  value={cloudClaimProjectId}
                  disabled={!!busy || bundleBusy || cloudClaimBusy !== null || blocked || identityFrozen}
                  onChange={event => setCloudClaimProjectId(event.target.value)}
                  style={{
                    flex: "1 1 220px",
                    padding: "7px 10px",
                    borderRadius: "6px",
                    border: "1px solid var(--wb-line)",
                    background: "var(--wb-solid)",
                    color: "var(--wb-text)",
                    fontSize: "12px",
                  }}
                >
                  {cloudProjects.map(proj => (
                    <option key={proj.id} value={proj.id}>
                      {proj.title}（{proj.id}）
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                data-testid="guest-cloud-project-id-input"
                aria-label="输入目标团队云项目编号"
                value={cloudClaimProjectId}
                disabled={!!busy || bundleBusy || cloudClaimBusy !== null || blocked || identityFrozen}
                onChange={event => setCloudClaimProjectId(event.target.value)}
                placeholder="输入或选择目标团队云项目编号"
                style={{
                  flex: "1 1 200px",
                  padding: "7px 10px",
                  borderRadius: "6px",
                  border: "1px solid var(--wb-line)",
                  background: "var(--wb-solid)",
                  color: "var(--wb-text)",
                  fontSize: "12px",
                }}
              />
              <button
                type="button"
                data-testid="guest-cloud-load-projects-btn"
                disabled={!!busy || bundleBusy || cloudClaimBusy !== null || blocked || identityFrozen}
                onClick={() => void loadCloudProjectsForClaim()}
              >
                {cloudClaimBusy === "projects" ? "正在读取云项目…" : "读取我的团队云项目"}
              </button>
            </div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                fontSize: "12px",
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                border: "1px solid var(--wb-line)",
                background: "var(--wb-solid)",
              }}
            >
              <input
                type="checkbox"
                data-testid="guest-cloud-section-merge-checkbox"
                aria-label="启用报告单章节乐观无冲突合并"
                checked={allowSectionMergeOpt}
                disabled={!!busy || bundleBusy || cloudClaimBusy !== null || blocked || identityFrozen}
                onChange={event => setAllowSectionMergeOpt(event.target.checked)}
              />
              <span>
                启用报告单章节乐观无冲突合并（不同队员修改互不重叠章节时自动合并入库，同一章节并发修改自动拦截保护）
              </span>
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
              <button
                type="button"
                className={styles.primary}
                data-testid="claim-guest-draft-btn"
                disabled={!!busy || bundleBusy || cloudClaimBusy !== null || blocked || identityFrozen}
                onClick={() => void claimLocalDraftToCloudProject()}
              >
                {cloudClaimBusy === "claim" ? "正在原子同步至云项目…" : "一键将本地草稿升舱至团队云项目"}
              </button>
            </div>
            {cloudClaimError && (
              <div
                role="alert"
                data-testid="guest-cloud-claim-error"
                style={{
                  padding: "8px 10px",
                  border: "1px solid var(--wb-risk)",
                  borderRadius: "7px",
                  background: "var(--wb-solid)",
                  color: "var(--wb-risk)",
                  fontSize: "12px",
                }}
              >
                {cloudClaimError}
              </div>
            )}
            {cloudClaimReceipt && (
              <div
                role="status"
                data-testid="guest-cloud-claim-receipt"
                style={{
                  padding: "10px 12px",
                  border: "1px solid var(--wb-line)",
                  borderRadius: "7px",
                  background: "var(--wb-solid)",
                  fontSize: "12px",
                  lineHeight: 1.7,
                }}
              >
                <div>
                  <strong>云项目升舱回执：</strong>
                  {cloudClaimReceipt.message}
                </div>
                <div style={{ color: "var(--wb-muted)" }}>
                  目标项目：{cloudClaimReceipt.projectId} · 问卷状态：
                  {cloudClaimReceipt.questionnaireStatus === "saved"
                    ? `已写入 v${cloudClaimReceipt.questionnaireRevision}`
                    : cloudClaimReceipt.questionnaireStatus === "already_synced"
                      ? `已对齐 v${cloudClaimReceipt.questionnaireRevision}`
                      : "未含待同步问卷"}{" "}
                  · 报告状态：
                  {cloudClaimReceipt.reportStatus === "saved"
                    ? `已写入 v${cloudClaimReceipt.reportRevision}`
                    : cloudClaimReceipt.reportStatus === "already_synced"
                      ? `已对齐 v${cloudClaimReceipt.reportRevision}`
                      : "未含待同步报告"}
                  {cloudClaimReceipt.mergedSectionIds.length > 0
                    ? ` · 已无冲突合并 ${cloudClaimReceipt.mergedSectionIds.length} 个章节（${cloudClaimReceipt.mergedSectionIds.join("、")}）`
                    : ""}
                </div>
              </div>
            )}
          </div>
        </details>
        <div className={styles.submitRow}>
          <button
            type="button"
            className={styles.primary}
            disabled={!!busy || bundleBusy || briefBusy !== null || rehearsalBusy || complianceBusy || triangulationBusy !== null || consistencyBusy !== null || pageBudgetBusy !== null || citationBusy !== null || blocked || identityFrozen}
            onClick={() => void exportDualVolumeSubmissionBundle()}
          >
            {bundleBusy ? "正在拆分双卷并打包四件套…" : "一键打包双卷四件套（.zip）"}
          </button>
          <span>
            {content
              ? `已绑定当前报告草稿（共 ${content.report.length} 节），点击即可按双卷规范拆分打包下载。`
              : "按需动态加载双卷打包组件，不占用首屏资源；自动读取当前保存草稿并生成逐文件指纹清单。"}
          </span>
        </div>
      </div>
    </section>
    {storage === "local-r2" && <p className={styles.localNote}>当前使用本机文档存储。请提前在上方“身份与恢复”保存恢复密钥，才能在 Cookie 丢失后恢复同一草稿与文件库。密钥不是文件备份；请同时保留本地原件和下载备份。未提前设置密钥且会话丢失时，无法凭文件名找回身份。</p>}
    {error && <div className={styles.error} role="alert"><p>{error}</p>{blocked && !identityFrozen && <button type="button" disabled={!!busy} onClick={reconnectIdentity}>清空选择并连接当前身份</button>}</div>}
    {notice && <p className={styles.notice} role="status" aria-live="polite">{notice}</p>}
    <div className={styles.workspace}>
      <div className={styles.catalog} aria-busy={busy === "refresh" || busy === "open"}>
        <div className={styles.paneHeading}><div><h3>文件</h3><span>{files.length} / {limits.files} 个</span></div><button type="button" disabled={!!busy || blocked} onClick={() => void loadLibrary()}>{busy === "refresh" ? "刷新中…" : "刷新列表"}</button></div>
        {files.length ? <ul ref={fileMotion} className={styles.fileList}><li role="presentation" className={styles.motionMarker} data-motion-marker aria-hidden="true"/>{files.map(file => <li key={file.id} data-motion-id={file.id}><button type="button" className={styles.fileButton} aria-label={`查看文件 ${file.filename}（第 ${file.revision} 版）`} aria-pressed={active?.id === file.id} disabled={!!busy || blocked} onClick={() => void openFile(file.id)}><span className={styles.format}>{file.kind === "docx" ? "报告文稿" : "演示文稿"}</span><span className={styles.fileInfo}><strong>{file.filename}</strong><small>第 {file.revision} 版 · {sizeLabel(file.size)} · {timeLabel(file.updatedAt)}</small></span><span aria-hidden="true" className={styles.arrow}>↗</span></button></li>)}</ul> : <div className={styles.empty}><span>01 · 原文件列表</span><h4>{unavailable ? "文件库尚未就绪" : "还没有原文件"}</h4><p>{unavailable ? "可先选择本地文件；待存储恢复后再主动上传。连接失败不会清空选择。" : "上传一份报告或演示文稿文件，保留完整排版、图表与文件内容。"}</p></div>}
        <p className={styles.catalogNote}>列表按当前身份隔离。此处不提供删除、覆盖或自动导入。</p>
      </div>
      <div className={styles.versionPane} aria-busy={busy === "open" || busy === "download"}>
        <div className={styles.paneHeading}><div><h3>不可变版本</h3><span>{active ? `${versions.length} / ${limits.versions} 个` : "选择左侧文件查看"}</span></div>{active && <span className={styles.format}>{active.kind === "docx" ? "报告文稿" : "演示文稿"}</span>}</div>
        {active ? <><div className={styles.activeFile}><strong>{active.filename}</strong><span>当前记录 第 {active.revision} 版 · {sizeLabel(active.size)}</span><div className={styles.nativeAction}><button type="button" className={styles.primary} disabled={!!busy || blocked || !nativeConfigured || identityFrozen} onClick={() => setNativeEditing({ file: active, scope: scope.current })}>{nativeConfigured ? `在线协同编辑 ${active.filename}` : "在线协同编辑尚未连接"}</button><small>仅当前版本可编辑；完成后服务器新增版本，不覆盖旧稿。</small></div><details><summary>查看当前 SHA-256</summary><code>{active.sha256}</code></details></div><ol ref={versionMotion} className={styles.versionList}>{[...versions].sort((a,b) => b.revision - a.revision).map(version => <li key={version.id} data-motion-id={version.id}><span className={styles.versionNumber}>第 {version.revision} 版</span><div><strong>{version.label || "未填写版本备注"}</strong><span>{version.filename}</span><small>{timeLabel(version.createdAt)} · {sizeLabel(version.size)}</small><details><summary>SHA-256</summary><code>{version.sha256}</code></details></div><button type="button" disabled={!!busy || blocked} onClick={() => void download(version)} aria-label={`下载版本 ${version.revision}：${version.filename}`}>{busy === "download" ? "处理中…" : "下载原文件"}</button></li>)}</ol>{!versions.length && <p className={styles.muted}>点击刷新列表，载入历史版本。</p>}</> : <div className={styles.empty}><span>02 · 版本记录</span><h4>每次提交，都保留一个版本</h4><p>下载原始文件字节，并校验版本 SHA-256。新版本需要你主动选择文件和确认上传。</p></div>}
      </div>
    </div>
    <div className={styles.uploadPanel}>
      <div className={styles.uploadIntro}><span className={styles.kicker}>新增版本提交</span><h3>选择文件，再确认提交</h3><p>支持报告或演示文稿文件，单个上限 {sizeLabel(limits.bytes)}。</p></div>
      <div className={styles.uploadControls}>
        <fieldset className={styles.mode}><legend>上传目标</legend><label><input type="radio" aria-label="建立独立文件" name={`${inputId}-mode`} checked={mode === "new"} disabled={!!busy || blocked} onChange={() => switchMode("new")}/>建立独立文件</label><label><input type="radio" aria-label="作为所选文件的新版本上传" name={`${inputId}-mode`} checked={mode === "version"} disabled={!!busy || blocked || !active} onChange={() => switchMode("version")}/>所选文件的新版本</label></fieldset>
        <p className={styles.target}>{mode === "new" ? "将创建一个独立文件及首个版本。" : active ? `目标：${active.filename} · 基于第 ${active.revision} 版，已有版本不会覆盖。` : "请先在文件列表选择版本目标。"}</p>
        <label className={styles.fileInput} htmlFor={inputId}>选择报告或演示文稿文件<input ref={input} id={inputId} aria-label="选择要上传的文档或演示文稿原文件" type="file" accept=".docx,.pptx" disabled={!!busy || blocked || conflictStep === "refresh"} onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; chooseFile(file); }}/></label>
        {picked && <div className={styles.selection}><div><strong>{picked.name}</strong><span>{sizeLabel(picked.size)} · 仅已选择，尚未确认保存</span></div><button type="button" aria-label={`取消选择本地文件 ${picked.name}`} disabled={!!busy} onClick={() => { pickedRef.current = null; setPicked(null); setNotice("已取消本页选择，本地原件未改变。"); }}>取消选择</button></div>}
        <label className={styles.labelField}>版本备注<span>必填，1–80 字</span><input aria-label="版本备注" value={label} required maxLength={80} disabled={!!busy || blocked} onChange={event => setLabel(event.target.value)} placeholder="例如：补充样本说明，提交前复核版"/></label>
        {conflictStep !== "none" && <p className={styles.conflict} role="alert">{conflictStep === "refresh" ? "先点击“刷新列表”，再重新选择文件。不会自动把本次提交套用到其他版本。" : "服务器版本已刷新。请重新选择文件，以确认使用当前目标版本。"}</p>}
        <div className={styles.submitRow}><button type="button" className={styles.primary} disabled={!canUpload} onClick={() => void upload()}>{busy === "upload" ? "正在校验并上传…" : mode === "new" ? "确认上传为新文件" : "确认上传新版本"}</button><span>{unavailable ? "存储未就绪，已选文件仍保留。" : "只有服务器返回保存确认，才会显示已保存。"}</span></div>
      </div>
    </div>
    <section className={styles.recoverySection} aria-label="原生编辑冲突副本">
      <div className={styles.paneHeading}><div><h3>冲突编辑副本</h3><span>未合并入正式文件；请及时下载核对</span></div><button type="button" disabled={blocked || recoveryStatus === "loading"} onClick={() => { setRecoveryStatus("loading"); void loadRecoveries(); }}>刷新副本</button></div>
      {recoveryStatus === "loading" && <p role="status">正在核对当前身份的冲突副本…</p>}
      {recoveryStatus === "error" && <p role="alert">暂时无法核对冲突副本列表。已有文件版本仍可下载；请稍后重试，勿将未确认的编辑当作已保存。</p>}
      {recoveryStatus === "ready" && !recoveries.length && <p role="status">当前身份没有仍在有效期内的冲突编辑副本。</p>}
      {recoveryStatus === "ready" && recoveries.length > 0 && <ul>{recoveries.map(item => { const deadline = recoveryDeadline(item.expiresAt, recoveryClock); return <li key={item.key} data-urgent={deadline.urgent}><div><strong>{item.filename}</strong><small>{item.kind.toUpperCase()} · {sizeLabel(item.size)} · {deadline.text}</small></div><button type="button" aria-label={`下载 ${item.filename} 的冲突编辑副本`} disabled={blocked || recoveryBusy !== null || deadline.expired} onClick={() => void downloadRecoveryItem(item)}>{recoveryBusy === item.key ? "校验中…" : "下载冲突副本"}</button></li>; })}</ul>}
    </section>
    {nativeEditing && <OnlyOfficeEditor file={nativeEditing.file} scope={nativeEditing.scope} frozen={identityFrozen || blocked} onClose={() => { setNativeEditing(null); void loadRecoveries(); }} onSaved={() => { void loadLibrary(); }}/>} 
  </section>;
}
