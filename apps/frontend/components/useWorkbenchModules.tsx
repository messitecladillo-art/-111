'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  cloneElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { useWorkbenchNav, type WorkbenchPanel } from '@/components/workbench/nav-context';
import { useHandoffAcknowledgement, useWorkbenchHandoffs } from '@/components/workbench/useWorkbenchHandoffs';
import type { EditingStudioHandle } from '@/components/editors/EditingStudio';
import type { AgentQuestionnaireProposal } from '@/lib/agent-questionnaire-proposal';
import type { ArtifactRecord } from '@/lib/agent/artifact-library';
import type { DemoPack } from '@/lib/agent/demo-study';
import type { FigureTweak } from '@/lib/agent/figure-tweak';
import type { FullReportPack } from '@/lib/agent/full-report-pipeline';
import type { ProjectView } from '@/lib/agent/illumination';
import type { ReportRunSource } from '@/lib/agent/report-run';
import type { ReportRunScope } from '@/lib/agent/report-work';
import type { ResearchStageId } from '@/lib/agent/research-stages';
import type { RevisionApplyResult, SectionRevisionProposal } from '@/lib/agent/section-revision';
import type { DatasetValue } from '@/lib/canvas/execute';
import { anonymousCanvasIdentity, LOCAL_CANVAS_WORKSPACE, type CanvasIdentity } from '@/lib/canvas/scope';
import { parseDiagnosisBriefSource, type DiagnosisBriefSource } from '@/lib/diagnosis-brief-source';
import { createEditorContent, parseEditorContent, type EditorContent } from '@/lib/editor-model';
import type { Questionnaire } from '@/lib/questionnaire';
import type { DesignSnapshot } from '@/lib/questionnaire-mapping';
import { literatureEvidenceReference, literatureEvidenceReferencesEqual } from '@/lib/topic-lab/evidence-reference';
import type { LiteratureWorkspaceSnapshot } from '@/lib/topic-lab/workspace';

type ReportContentBridgeProps = {
  content?: EditorContent | null;
  onUpdateReport?: (next: EditorContent, message?: string) => void;
};

const CaseLibrary = dynamic(() => import('@/components/cases/ReportCaseLibrary'), { ssr: false, loading: () => <p role="status">正在载入案例研究库</p> });
const ProjectPortal = dynamic(() => import('@/components/workspace/ProjectPortal'), { ssr: false, loading: () => <p role="status">正在载入项目门户</p> });
const EditingStudio = dynamic(() => import('@/components/editors/EditingStudio'));
const SurveyLab = dynamic(() => import('@/components/analysis/SurveyLab'));
const QuestionnaireStudio = dynamic(() => import('@/components/design/QuestionnaireStudio'));
const NetExamStudio = dynamic(() => import('@/components/exam/NetExamStudio'), { ssr: false, loading: () => <p role="status">正在载入网赛题库…</p> });
const SamplingWorkbench = dynamic(() => import('@/components/sampling/SamplingWorkbench'), { ssr: false, loading: () => <p role="status">正在载入抽样设计…</p> });
const SubmissionPreflight = dynamic<{ standalone?: boolean } & ReportContentBridgeProps>(
  () => import('@/components/preflight/SubmissionPreflight'),
  { ssr: false, loading: () => <p role="status">正在载入提交前体检…</p> },
);
const DefenseStudio = dynamic<{ customSlideScripts?: readonly string[]; testId?: string } & ReportContentBridgeProps>(
  () => import('@/components/defense/DefenseStudio'),
);
const SiliconLab = dynamic(() => import('@/components/silicon/SiliconLab'));
const ResearchCanvas = dynamic(() => import('@/components/canvas/ResearchCanvas'), { ssr: false, loading: () => <p className="wb-canvas-loading" role="status">正在载入研究画布…</p> });
const HostedServices = dynamic(() => import('@/components/hosted/HostedServices'), { loading: () => <p role="status">正在载入个人服务面板</p> });
const WorkbenchOverviewStack = dynamic(() => import('@/components/overview/WorkbenchOverviewStack'), { loading: () => <p role="status">正在载入研究概览…</p> });
const DiagnosisPanelLazy = dynamic(() => import('@/components/EviXPlatform').then(m => m.DiagnosisPanel), { loading: () => <p role="status">正在载入选题与诊断面板…</p> });
const RuleWorkbenchLazy = dynamic(() => import('@/components/workbench/RuleWorkbenchPanel'), { loading: () => <p role="status">正在载入五维赛事规则…</p> });

type UnknownRecord = Record<string, unknown>;
const isRecord = (v: unknown): v is UnknownRecord => typeof v === 'object' && v !== null && !Array.isArray(v);

const QUESTIONNAIRE_DRAFT_LIMIT_BYTES = 300_000;
const questionnaireMemoryCache = new Map<string, string>();

export function questionnaireStorageKey(owner: string, projectId: string | null): string {
  return projectId
    ? `evix.agent.questionnaire-draft.v1:${encodeURIComponent(owner)}:${encodeURIComponent(projectId)}`
    : `evix.agent.questionnaire-draft.v1:${encodeURIComponent(owner)}`;
}

function questionnaireMemoryKey(owner: string, projectId: string | null): string {
  return `${owner === 'guest' ? 'session' : 'local'}:${questionnaireStorageKey(owner, projectId)}`;
}

function resolveDraftStorage(owner: string): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return owner === 'guest' ? (window.sessionStorage ?? null) : (window.localStorage ?? null);
  } catch {
    return null;
  }
}

export function isBlankDefaultQuestionnaire(design: Questionnaire | null | undefined): boolean {
  if (!design || design.schema !== 'questionnaire-design/v1') return true;
  if (design.title.trim() !== '未命名问卷设计' && design.title.trim() !== '') return false;
  if (
    design.objective.trim() ||
    design.population.trim() ||
    design.geography.trim() ||
    design.period.trim() ||
    design.recruitment.trim() ||
    design.introduction.trim() ||
    design.pilotNotes.trim()
  ) {
    return false;
  }
  if (design.questions.length === 0) return true;
  if (design.questions.length > 1) return false;
  const q = design.questions[0];
  return (
    q.id === 'initial-question' &&
    !q.text.trim() &&
    !q.construct.trim() &&
    !q.researchQuestion.trim() &&
    !q.decisionUse.trim() &&
    !q.source.trim()
  );
}

function parseStoredQuestionnaireJson(serialized: string): Questionnaire | null {
  if (!serialized || serialized.length > QUESTIONNAIRE_DRAFT_LIMIT_BYTES) return null;
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (!isRecord(parsed)) return null;
    if (parsed.schema !== 'questionnaire-design/v1' || parsed.classification !== 'proposed') return null;
    if (typeof parsed.title !== 'string' || typeof parsed.objective !== 'string') return null;
    if (
      typeof parsed.population !== 'string' ||
      typeof parsed.geography !== 'string' ||
      typeof parsed.period !== 'string' ||
      typeof parsed.recruitment !== 'string' ||
      typeof parsed.introduction !== 'string' ||
      typeof parsed.pilotNotes !== 'string'
    ) {
      return null;
    }
    if (!Array.isArray(parsed.questions) || parsed.questions.length < 1 || parsed.questions.length > 80) return null;
    const ids = new Set<string>();
    for (const q of parsed.questions) {
      if (!isRecord(q)) return null;
      if (typeof q.id !== 'string' || !q.id.trim() || ids.has(q.id)) return null;
      ids.add(q.id);
      if (typeof q.variable !== 'string' || typeof q.text !== 'string' || typeof q.type !== 'string') return null;
      if (typeof q.construct !== 'string' || typeof q.researchQuestion !== 'string' || !Array.isArray(q.choices)) return null;
    }
    return parsed as unknown as Questionnaire;
  } catch {
    return null;
  }
}

export function readStoredQuestionnaire(owner: string, projectId: string | null): Questionnaire | null {
  const sKey = questionnaireStorageKey(owner, projectId);
  const mKey = questionnaireMemoryKey(owner, projectId);
  const target = resolveDraftStorage(owner);
  if (target) {
    try {
      const raw = target.getItem(sKey);
      if (raw !== null) {
        const valid = parseStoredQuestionnaireJson(raw);
        if (valid) {
          questionnaireMemoryCache.set(mKey, raw);
          return valid;
        }
        return null;
      }
    } catch {
      // Fall back to in-memory cache when browser storage is restricted
    }
  }
  const mem = questionnaireMemoryCache.get(mKey);
  return mem ? parseStoredQuestionnaireJson(mem) : null;
}

export function writeStoredQuestionnaire(owner: string, projectId: string | null, design: Questionnaire): boolean {
  let serialized: string;
  try {
    serialized = JSON.stringify(design);
  } catch {
    return false;
  }
  if (!parseStoredQuestionnaireJson(serialized)) return false;
  const sKey = questionnaireStorageKey(owner, projectId);
  const mKey = questionnaireMemoryKey(owner, projectId);
  questionnaireMemoryCache.set(mKey, serialized);
  const target = resolveDraftStorage(owner);
  if (!target) return false;
  try {
    target.setItem(sKey, serialized);
    void import('@/lib/questionnaire')
      .then(qMod => {
        if (typeof qMod.parseQuestionnaire === 'function') qMod.parseQuestionnaire(serialized);
      })
      .catch(() => {});
    return true;
  } catch {
    return false;
  }
}

type ReportDraftMod = typeof import('@/lib/agent/report-draft');
let cachedReportDraftMod: ReportDraftMod | null = null;
let reportDraftPromise: Promise<ReportDraftMod> | null = null;
const loadReportDraftMod = () =>
  (reportDraftPromise ??= import('@/lib/agent/report-draft')
    .then(m => (cachedReportDraftMod = m))
    .catch(err => {
      reportDraftPromise = null;
      throw err;
    }));

type ResultRegMod = typeof import('@/lib/result-registration');
let cachedResultRegMod: ResultRegMod | null = null;
let resultRegPromise: Promise<ResultRegMod> | null = null;
const loadResultRegMod = () =>
  (resultRegPromise ??= import('@/lib/result-registration')
    .then(m => (cachedResultRegMod = m))
    .catch(err => {
      resultRegPromise = null;
      throw err;
    }));

function canonicalSourceKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalSourceKey).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalSourceKey((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function CanvasPanel({ dataset, design, projectId }: { dataset: DatasetValue | null; design: DesignSnapshot | null; projectId: string | null }) {
  const nav = useWorkbenchNav(), auth = useHostedSession(), mounted = useRef(true);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [guest] = useState<CanvasIdentity>(() => {
    let storage: Storage | null = null;
    try { storage = typeof window === 'undefined' ? null : window.sessionStorage; } catch { /* Ephemeral guest scope */ }
    return anonymousCanvasIdentity(storage, () => crypto.randomUUID());
  });
  if (auth.loading || !auth.session) return <p className="wb-canvas-loading" role="status">{auth.error ? '账号状态暂未就绪，请重新连接。' : '正在核对画布归属…'}</p>;
  const ownerId = auth.session.authenticated ? auth.session.user?.id ?? null : null;
  if (auth.session.authenticated && !ownerId) return <p className="wb-canvas-loading" role="alert">画布归属未确定，请重新登录。</p>;
  return <ResearchCanvas storageScope={{ identity: ownerId ? { kind: 'account', id: ownerId } : guest, projectId: projectId ?? LOCAL_CANVAS_WORKSPACE }} identityEpoch={auth.identityEpoch} isCurrentScope={() => mounted.current && auth.isCurrentIdentity(ownerId, auth.identityEpoch)} workspaceDataset={dataset} design={design} onOpen={nav.openFromCanvas} onShowWorkbench={nav.showWorkbench} focus={nav.canvasFocus} active={nav.section === 'canvas'} />;
}

function isBlankDefaultReportTemplate(content: EditorContent | null | undefined): boolean {
  if (!content) return true;
  if (content.coverImage || content.frameImage || content.illustrations?.length || content.quality?.results?.length || content.quality?.findings?.length || content.references?.length) return false;
  const proseChars = content.report.reduce((sum, s) => sum + s.body.trim().length + (s.blocks ?? []).reduce((n, b) => n + b.text.trim().length, 0), 0);
  return proseChars < 500 && (content.title.trim() === '我的市场调查研究' || !content.title.trim() || proseChars === 0);
}

export function useWorkbenchModules(
  observeReport = false,
  projectId: string | null = null,
  requestedResearchStage: ResearchStageId | null = null,
  researchStageVisit = 0,
) {
  const { session, identityEpoch, loading, isCurrentAccount, isCurrentIdentity } = useHostedSession();
  const draftOwner = observeReport && !loading ? (session?.authenticated && session.user?.id ? session.user.id : 'guest') : null;
  const identityScope = JSON.stringify(['workspace', session?.user?.id ?? null, identityEpoch]);
  const workspaceScope = JSON.stringify([identityScope, projectId]);
  const scopeTicket = useMemo(() => ({ scope: workspaceScope }), [workspaceScope]);
  const activeScope = useRef<typeof scopeTicket | null>(scopeTicket);
  const [benchmarkEpoch, setBenchmarkEpoch] = useState(0);
  const [draftMod, setDraftMod] = useState<ReportDraftMod | null>(() => cachedReportDraftMod);
  const draftOwnerRef = useRef(draftOwner);
  useLayoutEffect(() => { draftOwnerRef.current = draftOwner; }, [draftOwner]);
  useEffect(() => {
    if (!observeReport || cachedReportDraftMod) return;
    let alive = true;
    void loadReportDraftMod().then(mod => {
      if (!alive) return;
      setDraftMod(mod);
      if (draftOwnerRef.current && typeof window !== 'undefined' && mod.readReportDraft(draftOwnerRef.current, projectId)) {
        setBenchmarkEpoch(e => e + 1);
      }
    }, () => {});
    return () => { alive = false; };
  }, [observeReport, projectId]);
  const activeDraftMod = draftMod ?? cachedReportDraftMod;
  const activeDraftModRef = useRef<ReportDraftMod | null>(activeDraftMod);
  useLayoutEffect(() => { activeDraftModRef.current = activeDraftMod; }, [activeDraftMod]);

  useLayoutEffect(() => { activeScope.current = scopeTicket; return () => { activeScope.current = null; activeDraftModRef.current?.flushReportDraft(); }; }, [scopeTicket]);
  const currentScope = useCallback(() => activeScope.current === scopeTicket, [scopeTicket]);
  const revisionEditor = useRef<EditingStudioHandle | null>(null);
  const readRevisionSnapshot = useCallback(() => (currentScope() ? revisionEditor.current?.readRevisionSnapshot() ?? null : null), [currentScope]);
  const reviseSection = useCallback((proposal: SectionRevisionProposal, scope: ReportRunScope): RevisionApplyResult => {
    if (!currentScope() || loading || !scope.owner || !isCurrentAccount(scope.owner, scope.epoch) || scope.project !== projectId) return { ok: false, reason: '登录或项目已变化，请重新确认。' };
    return revisionEditor.current?.reviseSection(proposal, scope) ?? { ok: false, reason: '编辑器尚未就绪。' };
  }, [currentScope, loading, isCurrentAccount, projectId]);
  const applyArtifact = useCallback((record: ArtifactRecord, targetSection: string | null): RevisionApplyResult => {
    if (!currentScope() || loading || !session || !isCurrentIdentity(session.authenticated ? session.user?.id ?? null : null, identityEpoch)) return { ok: false, reason: '登录或项目已变化，请重新选择成果。' };
    return revisionEditor.current?.applyArtifact(record, targetSection) ?? { ok: false, reason: '编辑器尚未就绪，请打开报告。' };
  }, [currentScope, loading, session, isCurrentIdentity, identityEpoch]);

  const storedDraft = useMemo(() => (draftOwner && activeDraftMod && typeof window !== 'undefined' ? activeDraftMod.readReportDraft(draftOwner, projectId) : null), [draftOwner, projectId, activeDraftMod]);
  const storedDesign = useMemo(() => (draftOwner ? readStoredQuestionnaire(draftOwner, projectId) : null), [draftOwner, projectId]);
  const storedDesignRef = useRef<Questionnaire | null>(storedDesign);
  useLayoutEffect(() => { storedDesignRef.current = storedDesign; }, [storedDesign]);

  const { store: handoffs, snapshot: exchange } = useWorkbenchHandoffs(workspaceScope, identityScope);
  const userEditedDesignScopes = useRef(new Set<string>());
  const [editedDesignScopes, setEditedDesignScopes] = useState<Record<string, true>>({});
  const hasUserEditedDesign = Boolean(editedDesignScopes[workspaceScope]);
  const markDesignScopeEdited = useCallback((scope: string) => {
    userEditedDesignScopes.current.add(scope);
    setEditedDesignScopes(prev => (prev[scope] ? prev : { ...prev, [scope]: true }));
  }, []);

  useEffect(() => {
    if (!observeReport || !draftOwner || !storedDesign || !currentScope()) return;
    const liveDesign = handoffs.getSnapshot().design?.design;
    if (!liveDesign || (!userEditedDesignScopes.current.has(workspaceScope) && isBlankDefaultQuestionnaire(liveDesign))) {
      handoffs.setDesign({ design: storedDesign, pending: false });
    }
  }, [observeReport, draftOwner, storedDesign, workspaceScope, currentScope, handoffs]);

  const effectiveDesignSnapshot = useMemo<DesignSnapshot | null>(() => {
    if (exchange.design) {
      if (
        observeReport &&
        storedDesign &&
        !hasUserEditedDesign &&
        isBlankDefaultQuestionnaire(exchange.design.design)
      ) {
        return { design: storedDesign, pending: false };
      }
      return exchange.design;
    }
    if (observeReport && storedDesign) {
      return { design: storedDesign, pending: false };
    }
    return null;
  }, [exchange.design, observeReport, storedDesign, hasUserEditedDesign]);
  const effectiveDesign = effectiveDesignSnapshot?.design ?? null;

  const hasPendingResult = Boolean(exchange.pending.result);
  const [regMod, setRegMod] = useState<ResultRegMod | null>(() => cachedResultRegMod);
  useEffect(() => {
    if (!hasPendingResult || cachedResultRegMod) return;
    let alive = true;
    void loadResultRegMod().then(mod => { if (alive) setRegMod(mod); }, () => {});
    return () => { alive = false; };
  }, [hasPendingResult]);
  const activeRegMod = regMod ?? cachedResultRegMod;

  const [topicInput, setTopicInput] = useState<{ scope: string; source: DiagnosisBriefSource } | null>(null);
  const routedDiagnosis = useMemo(() => {
    const mode = requestedResearchStage === 'topic' ? 'advisor' : requestedResearchStage === 'diagnosis' ? 'readiness' : requestedResearchStage === 'literature' ? 'topics' : null;
    return mode ? ({ id: ['research', requestedResearchStage, researchStageVisit].join('/'), mode } as const) : undefined;
  }, [requestedResearchStage, researchStageVisit]);
  const receiveTopic = useCallback((source: DiagnosisBriefSource) => {
    if (!currentScope()) return;
    const parsed = parseDiagnosisBriefSource(source), live = handoffs.getSnapshot().literature;
    if (parsed.schemaVersion === 2 && (!live || !literatureEvidenceReferencesEqual(parsed.literature, literatureEvidenceReference(live)))) throw Error('文献证据版本已变化，请重新核对研究简介。');
    setTopicInput({ scope: workspaceScope, source: parsed }); handoffs.publish('brief', parsed);
  }, [currentScope, handoffs, workspaceScope]);
  const retractTopic = useCallback((sourceId: string) => {
    if (!currentScope()) return;
    const pending = handoffs.getSnapshot().pending.brief;
    if (pending?.payload.id === sourceId) handoffs.acknowledge('brief', pending.deliveryId);
    setTopicInput(v => (v?.scope === workspaceScope && v.source.id === sourceId ? null : v));
  }, [currentScope, handoffs, workspaceScope]);
  const receiveLiterature = useCallback((snapshot: LiteratureWorkspaceSnapshot | null) => {
    if (!currentScope()) return;
    const pending = handoffs.getSnapshot().pending.brief;
    if (pending?.payload.schemaVersion === 2 && (!snapshot || !literatureEvidenceReferencesEqual(pending.payload.literature, literatureEvidenceReference(snapshot)))) handoffs.acknowledge('brief', pending.deliveryId);
    handoffs.setLiterature(snapshot);
  }, [currentScope, handoffs]);
  const research = useMemo(() => ({ topic: receiveTopic, retractTopic, literature: exchange.literature, setLiterature: receiveLiterature }), [receiveTopic, retractTopic, exchange.literature, receiveLiterature]);
  const datasetChanged = useCallback((value: DatasetValue | null) => { if (currentScope()) handoffs.setDataset(value); }, [handoffs, currentScope]);
  const designChanged = useCallback((snapshot: DesignSnapshot) => {
    if (!currentScope()) return;
    const isBlank = isBlankDefaultQuestionnaire(snapshot.design);
    if (observeReport && isBlank && storedDesignRef.current && !userEditedDesignScopes.current.has(workspaceScope)) {
      return;
    }
    handoffs.setDesign(snapshot);
    if (!isBlank) {
      markDesignScopeEdited(workspaceScope);
      if (draftOwnerRef.current) {
        storedDesignRef.current = snapshot.design;
        writeStoredQuestionnaire(draftOwnerRef.current, projectId, snapshot.design);
      }
    }
  }, [handoffs, currentScope, observeReport, workspaceScope, projectId, markDesignScopeEdited]);
  const revisionInputVersion = useMemo(() => ({ dataset: exchange.dataset, design: effectiveDesignSnapshot, pending: [exchange.pending.design, exchange.pending.dataset, exchange.pending.result], token: crypto.randomUUID() }), [exchange.dataset, effectiveDesignSnapshot, exchange.pending.design, exchange.pending.dataset, exchange.pending.result]);
  const resultHandled = useHandoffAcknowledgement(handoffs, 'result', exchange.pending.result?.deliveryId);
  const datasetHandled = useHandoffAcknowledgement(handoffs, 'dataset', exchange.pending.dataset?.deliveryId);
  const datasetDelivery = useMemo(() => (exchange.pending.dataset ? { ...exchange.pending.dataset.payload, id: exchange.pending.dataset.deliveryId } : null), [exchange.pending.dataset]);
  const briefHandled = useHandoffAcknowledgement(handoffs, 'brief', exchange.pending.brief?.deliveryId);
  const proposalHandled = useHandoffAcknowledgement(handoffs, 'questionnaire', exchange.pending.questionnaire?.deliveryId);
  const publishProposal = useCallback((proposal: AgentQuestionnaireProposal) => { if (currentScope()) handoffs.publish('questionnaire', proposal); }, [handoffs, currentScope]);
  const [pendingInsert, setPendingInsert] = useState<{ scope: string; value: import('@/lib/report-insert').ReportInsert } | null>(null);
  const reportInsert = pendingInsert?.scope === workspaceScope ? pendingInsert.value : null;
  const setReportInsert = useCallback((value: import('@/lib/report-insert').ReportInsert | null) => { if (currentScope()) setPendingInsert(value ? { scope: workspaceScope, value } : null); }, [workspaceScope, currentScope]);
  const [pendingTweak, setPendingTweak] = useState<{ scope: string; value: FigureTweak } | null>(null);
  const figureTweak = pendingTweak?.scope === workspaceScope ? pendingTweak.value : null;
  const tweakFigure = useCallback((value: FigureTweak) => { if (currentScope()) setPendingTweak({ scope: workspaceScope, value }); }, [workspaceScope, currentScope]);
  const figureTweakHandled = useCallback(() => { if (currentScope()) setPendingTweak(null); }, [currentScope]);
  const [edited, setReport] = useState<{ scope: string; content: EditorContent } | null>(null);
  const userEditedScopes = useRef(new Set<string>());
  const hydratedScopes = useRef(new Set<string>());
  const emptyReport = useMemo(() => createEditorContent(), []);
  const report = edited?.scope === workspaceScope ? edited.content : storedDraft ?? (observeReport ? emptyReport : null);
  const reportRef = useRef(report);
  useLayoutEffect(() => { reportRef.current = report; }, [report]);
  const reportChanged = useCallback((content: EditorContent) => {
    if (!currentScope()) return;
    if (!isBlankDefaultReportTemplate(content) || hydratedScopes.current.has(workspaceScope)) userEditedScopes.current.add(workspaceScope);
    setReport({ scope: workspaceScope, content });
    if (draftOwner) {
      if (activeDraftModRef.current) activeDraftModRef.current.saveReportDraft(draftOwner, content, projectId);
      else void loadReportDraftMod().then(mod => { if (currentScope()) mod.saveReportDraft(draftOwner, content, projectId); }, () => {});
    }
  }, [draftOwner, projectId, workspaceScope, currentScope]);
  const reportSource = useMemo<ReportRunSource>(() => ({ design: effectiveDesign, dataset: exchange.dataset, report, inputPending: !!effectiveDesignSnapshot?.pending || !!exchange.pending.result || !!exchange.pending.dataset || !!reportInsert || !!figureTweak }), [effectiveDesign, effectiveDesignSnapshot?.pending, exchange.dataset, exchange.pending.result, exchange.pending.dataset, report, reportInsert, figureTweak]);
  const sourceRef = useRef(reportSource);
  useLayoutEffect(() => { sourceRef.current = reportSource; }, [reportSource]);

  useEffect(() => {
    if (!observeReport || loading || !session?.authenticated || !session.user?.id || !projectId || typeof fetch !== 'function') return;
    if (hydratedScopes.current.has(workspaceScope) || userEditedScopes.current.has(workspaceScope)) return;
    const needReport = isBlankDefaultReportTemplate(reportRef.current);
    const needDesign = !handoffs.getSnapshot().design?.design && !storedDesignRef.current;
    if (!needReport && !needDesign) { hydratedScopes.current.add(workspaceScope); return; }
    let aborted = false;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const encodedId = encodeURIComponent(projectId);
    const getJson = async (url: string) => {
      const res = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: ctl?.signal });
      return res.ok ? res.json() : null;
    };
    void (async () => {
      let remount = false;
      await Promise.allSettled([
        needReport ? (async () => {
          const [raw, dMod] = await Promise.all([getJson(`/api/projects/${encodedId}/report`), loadReportDraftMod()]);
          if (!raw || aborted || !currentScope() || userEditedScopes.current.has(workspaceScope)) return;
          const rawContent = isRecord(raw) && isRecord(raw.report) ? raw.report.content : isRecord(raw) && 'content' in raw ? raw.content : null;
          if (!rawContent) return;
          const cloudReport = parseEditorContent(rawContent);
          if (aborted || !currentScope() || userEditedScopes.current.has(workspaceScope)) return;
          if (draftOwner) { dMod.saveReportDraft(draftOwner, cloudReport, projectId); dMod.flushReportDraft(); }
          sourceRef.current = { ...sourceRef.current, report: cloudReport };
          setReport({ scope: workspaceScope, content: cloudReport });
          remount = true;
        })() : Promise.resolve(),
        needDesign ? (async () => {
          const raw: unknown = await getJson(`/api/projects/${encodedId}/questionnaire`);
          if (!raw || aborted || !currentScope() || handoffs.getSnapshot().design?.design || storedDesignRef.current) return;
          const rawDesign = isRecord(raw) && isRecord(raw.questionnaire) ? raw.questionnaire.design : isRecord(raw) && isRecord(raw.design) ? raw.design : null;
          if (!rawDesign) return;
          const qMod = await import('@/lib/questionnaire');
          const cloudDesign = typeof qMod.parseQuestionnaire === 'function' ? qMod.parseQuestionnaire(JSON.stringify(rawDesign)) : (rawDesign as Questionnaire);
          if (aborted || !currentScope() || handoffs.getSnapshot().design?.design || storedDesignRef.current) return;
          if (draftOwner) {
            storedDesignRef.current = cloudDesign;
            writeStoredQuestionnaire(draftOwner, projectId, cloudDesign);
          }
          sourceRef.current = { ...sourceRef.current, design: cloudDesign };
          handoffs.setDesign({ design: cloudDesign, pending: false });
          remount = true;
        })() : Promise.resolve(),
      ]);
      if (!aborted && currentScope()) { hydratedScopes.current.add(workspaceScope); if (remount) setBenchmarkEpoch(e => e + 1); }
    })().catch(() => {});
    return () => { aborted = true; ctl?.abort(); };
  }, [observeReport, loading, session?.authenticated, session?.user?.id, projectId, workspaceScope, draftOwner, currentScope, handoffs]);

  const sourceMatches = useCallback((expected: ReportRunSource) => {
    if (!currentScope()) return false;
    const live = handoffs.getSnapshot();
    const resolvedLiveDesign =
      live.design?.design && !(!userEditedDesignScopes.current.has(workspaceScope) && storedDesignRef.current && isBlankDefaultQuestionnaire(live.design.design))
        ? live.design.design
        : (observeReport ? storedDesignRef.current : null);
    const source = { ...sourceRef.current, report: revisionEditor.current?.readRevisionSnapshot().content ?? sourceRef.current.report, design: resolvedLiveDesign, dataset: live.dataset, inputPending: !!sourceRef.current.inputPending || !!live.design?.pending || !!live.pending.result || !!live.pending.dataset };
    return !source.inputPending && canonicalSourceKey(source) === canonicalSourceKey(expected);
  }, [currentScope, handoffs, observeReport, workspaceScope]);

  const applyCandidate = useCallback((pack: FullReportPack, expected: ReportRunSource): 'applied' | 'conflict' | 'storage_failed' => {
    if (!sourceMatches(expected)) return 'conflict';
    const dMod = activeDraftModRef.current;
    if (!draftOwner || !dMod || !dMod.archiveReportDraft(draftOwner, projectId, expected.report ?? createEditorContent())) return 'storage_failed';
    dMod.saveReportDraft(draftOwner, pack.report, projectId);
    if (!dMod.flushReportDraft()) return 'storage_failed';
    storedDesignRef.current = pack.design;
    writeStoredQuestionnaire(draftOwner, projectId, pack.design);
    userEditedScopes.current.add(workspaceScope);
    markDesignScopeEdited(workspaceScope);
    sourceRef.current = { design: pack.design, dataset: pack.dataset, report: pack.report, inputPending: false };
    handoffs.setDesign({ design: pack.design, pending: false }); handoffs.setDataset(pack.dataset);
    setReport({ scope: workspaceScope, content: pack.report }); setBenchmarkEpoch(e => e + 1);
    return 'applied';
  }, [sourceMatches, draftOwner, projectId, handoffs, workspaceScope, markDesignScopeEdited]);

  const reportVersions = useMemo(() => { void benchmarkEpoch; return draftOwner && activeDraftMod ? activeDraftMod.readReportVersions(draftOwner, projectId) : []; }, [draftOwner, projectId, benchmarkEpoch, activeDraftMod]);

  const restoreReportVersion = useCallback((content: EditorContent, expected: ReportRunSource): 'applied' | 'conflict' | 'storage_failed' => {
    if (!sourceMatches(expected)) return 'conflict';
    const dMod = activeDraftModRef.current;
    if (!draftOwner || !dMod || !dMod.archiveReportDraft(draftOwner, projectId, expected.report ?? createEditorContent())) return 'storage_failed';
    dMod.saveReportDraft(draftOwner, content, projectId); if (!dMod.flushReportDraft()) return 'storage_failed';
    userEditedScopes.current.add(workspaceScope);
    sourceRef.current = { ...expected, report: content }; setReport({ scope: workspaceScope, content }); setBenchmarkEpoch(e => e + 1); return 'applied';
  }, [sourceMatches, draftOwner, projectId, workspaceScope]);

  const loadBenchmark = useCallback(async (id: string, customPack?: DemoPack) => {
    const expected = sourceRef.current;
    if (!currentScope()) return false;
    let pack: DemoPack;
    try {
      const [{ hasUserResearchSource }] = await Promise.all([import('@/lib/agent/report-run'), loadReportDraftMod()]);
      if (!currentScope() || hasUserResearchSource(expected)) return false;
      if (customPack) pack = customPack;
      else if (!expected.design) pack = await (await import('@/lib/agent/rich-study')).buildRichDemoPack(id === 'current' ? undefined : id, null, { classification: 'simulated' });
      else pack = await (await import('@/lib/agent/demo-study')).buildDemoPack(id === 'current' ? undefined : id, expected.design);
    } catch { return false; }
    return applyCandidate(pack, expected) === 'applied';
  }, [currentScope, applyCandidate]);

  const sendSiliconToAnalysis = useCallback((handoff: { id: string; name: string; csv: string }) => {
    if (!currentScope()) return;
    handoffs.publish('dataset', handoff);
    window.location.hash = 'analysis';
  }, [currentScope, handoffs]);

  const dataset = exchange.dataset;
  const view = useMemo<ProjectView>(() => ({
    design: effectiveDesign,
    dataset: dataset ? { name: dataset.name, rows: dataset.table.rows.length, simulated: dataset.kind === 'simulated', hash: dataset.sourceHash, screened: dataset.lineage.some(s => s.startsWith('质控')) } : null,
    report,
    resultPending: !!exchange.pending.result,
  }), [effectiveDesign, dataset, report, exchange.pending.result]);

  const panels = useMemo<Record<WorkbenchPanel, ReactNode>>(() => {
    const registration = exchange.pending.result && activeRegMod ? activeRegMod.normalizeResultRegistration(exchange.pending.result.payload) : null;
    const sharedContent = report ?? storedDraft;
    const sharedUpdateReport = observeReport ? reportChanged : undefined;
    const entries: Record<WorkbenchPanel, ReactNode> = {
      overview: observeReport ? <div hidden /> : <WorkbenchOverviewStack />,
      exam: <NetExamStudio />,
      preflight: <SubmissionPreflight content={sharedContent} onUpdateReport={sharedUpdateReport} />,
      sampling: <SamplingWorkbench dataset={exchange.dataset} onReportInsert={insert => { setReportInsert(insert); window.location.hash = 'editor'; }} />,
      cases: <CaseLibrary />,
      editor: <EditingStudio requestedResearchStage={requestedResearchStage} researchStageVisit={researchStageVisit} controllerRef={revisionEditor} revisionInputVersion={revisionInputVersion.token} localOnly resultProposal={registration?.result} resultFigures={registration?.figures} resultVisualStyle={registration?.visualStyle} onResultHandled={resultHandled} reportInsert={reportInsert} onReportInsertHandled={() => setReportInsert(null)} questionnaire={effectiveDesign} onContentChange={sharedUpdateReport} figureTweak={figureTweak} onFigureTweakHandled={figureTweakHandled} key={`${workspaceScope}:${benchmarkEpoch}`} initialContent={sharedContent} savedInBrowser={!!draftOwner} />,
      defense: <DefenseStudio content={sharedContent} onUpdateReport={sharedUpdateReport} />,
      analysis: <SurveyLab requestedResearchStage={requestedResearchStage} researchStageVisit={researchStageVisit} key={`${workspaceScope}:${benchmarkEpoch}`} initialDataset={exchange.dataset} onReportInsert={insert => { setReportInsert(insert); window.location.hash = 'editor'; }} onResultSnapshot={(result, figures, visualStyle) => { if (!currentScope()) return; handoffs.publish('result', { result, figures, visualStyle }); window.location.hash = 'editor'; }} designSnapshot={effectiveDesignSnapshot} designTransfer={exchange.pending.design?.payload} datasetTransfer={datasetDelivery} onDatasetTransferHandled={datasetHandled} onDatasetChange={datasetChanged} />,
      canvas: <CanvasPanel dataset={exchange.dataset} design={effectiveDesignSnapshot} projectId={projectId} />,
      silicon: <SiliconLab designSnapshot={effectiveDesignSnapshot} onSendToAnalysis={sendSiliconToAnalysis} />,
      design: <QuestionnaireStudio key={`${workspaceScope}:${benchmarkEpoch}:${Boolean(storedDesign)}`} initialDesign={effectiveDesign} content={sharedContent} onUpdateReport={sharedUpdateReport} localOnly agentProposal={exchange.pending.questionnaire?.payload ?? null} onAgentHandled={proposalHandled} briefSource={exchange.pending.brief?.payload} onBriefHandled={briefHandled} onSnapshot={designChanged} onAnalyze={snapshot => { if (!currentScope()) return; handoffs.setDesign(snapshot); if (!isBlankDefaultQuestionnaire(snapshot.design)) { markDesignScopeEdited(workspaceScope); if (draftOwner) { storedDesignRef.current = snapshot.design; writeStoredQuestionnaire(draftOwner, projectId, snapshot.design); } } handoffs.publish('design', { id: crypto.randomUUID(), snapshot }); }} />,
      diagnose: <DiagnosisPanelLazy projectPaletteId={report?.visualStyle?.paletteId} incomingSource={topicInput?.scope === workspaceScope ? topicInput.source : null} requestedMode={routedDiagnosis} literature={exchange.literature} onLiterature={receiveLiterature} onBriefSource={source => { if (!currentScope()) return; if (source) handoffs.publish('brief', source); else briefHandled(); }} />,
      workspace: <ProjectPortal />,
      rules: <RuleWorkbenchLazy />,
      services: <><p className="hosted-notice"><Link href="/services">打开个人模型服务页面 →</Link></p><HostedServices /></>,
    };
    return Object.fromEntries(Object.entries(entries).map(([key, panel]) => [key, cloneElement(panel as ReactElement, { key: `${workspaceScope}:${(panel as ReactElement).key ?? key}` })])) as Record<WorkbenchPanel, ReactNode>;
  }, [exchange, activeRegMod, handoffs, resultHandled, briefHandled, proposalHandled, reportInsert, observeReport, reportChanged, draftOwner, storedDraft, storedDesign, effectiveDesign, effectiveDesignSnapshot, report, benchmarkEpoch, figureTweak, figureTweakHandled, workspaceScope, projectId, currentScope, setReportInsert, datasetChanged, designChanged, markDesignScopeEdited, datasetDelivery, datasetHandled, revisionInputVersion, topicInput, receiveLiterature, requestedResearchStage, researchStageVisit, routedDiagnosis, sendSiliconToAnalysis]);

  return { panels, view, research, publishProposal, sendToReport: setReportInsert, tweakFigure, loadBenchmark, setLiveReport: reportChanged, reportSource, applyCandidate, reportVersions, restoreReportVersion, readRevisionSnapshot, reviseSection, applyArtifact, sendSiliconToAnalysis };
}
