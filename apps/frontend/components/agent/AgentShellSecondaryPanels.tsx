'use client';

import dynamic from 'next/dynamic';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { Service } from '@evix/shared';
import type { WorkKind } from '@/components/figures/report-workstation/ReportWorkstationLazy';
import { HostedApiError, errorMessage } from '@/components/hosted/api-client';
import { chatContext, isDefiniteChatRejection, usageText, type TokenUsage } from '@/lib/agent/chat';
import type { DraftReceipt } from '@/lib/agent/draft-lite';
import { percent } from '@/lib/agent/glyphs';
import type { Illumination } from '@/lib/agent/illumination';
import type { Trace } from '@/lib/agent/provenance';
import { revisionProseLite as revisionProse, roomLight } from '@/lib/agent/report-eval-lite';
import { sameReportRunScope, type LiveWritingStatus, type ReportRunScope, type ReportWorkState } from '@/lib/agent/report-work';
import { ROOM_GROUPS, ROOMS, type RoomGroup, type RoomId } from '@/lib/agent/rooms';
import type { AgentTurn, DirectChatToolIntent, Mark, Span } from '@/lib/agent/router';
import type { ResultsView } from '@/lib/agent/router-exec';
import type {
  PreparedRevision,
  RevisionApplyResult,
  RevisionSnapshot,
  SectionRevisionProposal,
} from '@/lib/agent/section-revision';
import type { BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { FullReportGenerationResult, FullReportPack, ProjectResearchMode } from '@/lib/agent/full-report-pipeline';
import type { PaperSectionDiff } from '@/lib/agent/paper-diff';
import { canAcceptReportCandidate, mergeReportCandidate, type ReportRunSource, type reportChanges } from '@/lib/agent/report-run';
import type { SiliconTemplateKey } from '@/lib/agent/studios-topic-seed';
import type { DocFormatMode, PaperAnnotation, PaperSelectionAction } from '@/components/editors/ReportPaper';
import type { DatasetHandoff } from '@/components/silicon/ResultsBoard';
import type { EditorContent } from '@/lib/editor-model';
import type { BenchmarkResult } from '@/lib/report-benchmark';
import type { InsertItem } from '@/lib/report-insert';
import type { Questionnaire } from '@/lib/questionnaire';
import type { ResultSnapshot } from '@/lib/research-quality';
import type { AtypicaFlowBlueprint } from '@/lib/silicon/live-flow';
import type { EffectiveBrainSummary, SiliconTheaterModalConfig } from './AgentModelConfigModal';
import { LightBar } from './Glyphs';
import { EvixIcon, Icon, ROOM_EVIX_ICON, type EvixIconId } from './icons';
import type { LocalBrainSectionRevision } from './ReportWorkspace';
import type { SectionRevisionProps } from './SectionRevision';
import type { StudioTabId } from './studios/studio-hubs-meta';
import { stamp, threads, type Message } from './threads';
import { useLiveReportChoreography } from './useLiveReportChoreography';
import styles from './AgentShell.module.css';
import prismStyles from './AgentEmptyPrism.module.css';

const Lobby = dynamic(() => import('./Lobby'), {
  ssr: false,
  loading: () => <p role="status">正在载入项目全景照度图</p>,
});
const AnatomyStageCard = dynamic(() => import('@/components/figures/report-workstation/AnatomyStageCard'), {
  ssr: false,
  loading: () => <p role="status">正在载入实证照度罗盘</p>,
});
const StudioPanel = dynamic(() => import('./studios/StudioPanel'), {
  ssr: false,
  loading: () => <p role="status">正在载入创作工坊</p>,
});
const ResourceLibraryStudio = dynamic(() => import('./studios/ResourceLibraryStudio'), {
  ssr: false,
  loading: () => <p role="status">正在载入学术图表与资料库</p>,
});
const AutonomousAgentTheater = dynamic(() => import('./AutonomousAgentTheater'), {
  ssr: false,
  loading: () => <p role="status">正在载入自主实证分析台</p>,
});
const Advisors = dynamic(() => import('./Advisors'), {
  ssr: false,
  loading: () => <p role="status">正在载入专家顾问团</p>,
});
const ReportInspector = dynamic(
  () => import('./ReportWorkspace').then(m => m.ReportInspector),
  { ssr: false, loading: () => <p role="status">正在载入写作检查器</p> },
);
const ReportNav = dynamic(
  () => import('./ReportWorkspace').then(m => m.ReportNav),
  { ssr: false, loading: () => <p role="status">正在载入章节目录</p> },
);
const SectionRevision = dynamic(() => import('./SectionRevision'), {
  ssr: false,
  loading: () => <p role="status">正在载入本节修订对照</p>,
});
const OutputPanel = dynamic(() => import('./OutputPanel'), {
  ssr: false,
  loading: () => <p role="status">正在载入统计结果详情</p>,
});
const AgentSiliconTheaterModal = dynamic(
  () => import('./AgentModelConfigModal').then(m => m.AgentSiliconTheaterModal),
  { ssr: false },
);
const AgentPaperStage = dynamic(() => import('./AgentPaperStage'), {
  ssr: false,
  loading: () => <p role="status">正在展开报告成稿纸面</p>,
});

const REPORT_MODES_LABEL: Record<ProjectResearchMode, string> = {
  plan: '研究方案',
  demonstration: '教学模拟',
  empirical: '真实资料',
};

type ReportAppendicesModule = typeof import('@/lib/report-appendices');
let reportAppendicesPromise: Promise<ReportAppendicesModule> | null = null;
function loadReportAppendices(): Promise<ReportAppendicesModule> {
  if (!reportAppendicesPromise) {
    reportAppendicesPromise = import('@/lib/report-appendices').catch(err => {
      reportAppendicesPromise = null;
      throw err;
    });
  }
  return reportAppendicesPromise;
}

const GROUPS = (Object.keys(ROOM_GROUPS) as RoomGroup[]).filter(g => g !== 'lobby');
const span = (text: string, mark?: Mark): Span => (mark ? { text, mark } : { text });

type SectionRevisionModule = typeof import('@/lib/agent/section-revision');
let loadedSectionRevisionMod: SectionRevisionModule | null = null;
let sectionRevisionPromise: Promise<SectionRevisionModule> | null = null;
function loadSectionRevision(): Promise<SectionRevisionModule> {
  if (loadedSectionRevisionMod) return Promise.resolve(loadedSectionRevisionMod);
  if (!sectionRevisionPromise) {
    sectionRevisionPromise = import('@/lib/agent/section-revision')
      .then(mod => {
        loadedSectionRevisionMod = mod;
        return mod;
      })
      .catch(err => {
        sectionRevisionPromise = null;
        throw err;
      });
  }
  return sectionRevisionPromise;
}

type DraftClientModule = typeof import('./draft-client');
let draftClientPromise: Promise<DraftClientModule> | null = null;
function loadDraftClient(): Promise<DraftClientModule> {
  if (!draftClientPromise) {
    draftClientPromise = import('./draft-client').catch(err => {
      draftClientPromise = null;
      throw err;
    });
  }
  return draftClientPromise;
}

type ShellChatExecutorsModule = typeof import('@/lib/agent/shell-chat-executors');
let shellChatExecutorsPromise: Promise<ShellChatExecutorsModule> | null = null;
function loadShellChatExecutors(): Promise<ShellChatExecutorsModule> {
  if (!shellChatExecutorsPromise) {
    shellChatExecutorsPromise = import('@/lib/agent/shell-chat-executors').catch(err => {
      shellChatExecutorsPromise = null;
      throw err;
    });
  }
  return shellChatExecutorsPromise;
}

type AdvisorsModule = typeof import('@/lib/agent/advisors');
let loadedAdvisorsMod: AdvisorsModule | null = null;
let advisorsPromise: Promise<AdvisorsModule> | null = null;
function loadAdvisors(): Promise<AdvisorsModule> {
  if (loadedAdvisorsMod) return Promise.resolve(loadedAdvisorsMod);
  if (!advisorsPromise) {
    advisorsPromise = import('@/lib/agent/advisors')
      .then(mod => {
        loadedAdvisorsMod = mod;
        return mod;
      })
      .catch(err => {
        advisorsPromise = null;
        throw err;
      });
  }
  return advisorsPromise;
}

type SiliconRuntimeBundle = {
  siliconExampleQuestionnaire: typeof import('@/lib/silicon/example').siliconExampleQuestionnaire;
  generatePanel: typeof import('@/lib/silicon/persona').generatePanel;
  PANEL_TEMPLATES: typeof import('@/lib/silicon/persona').PANEL_TEMPLATES;
  demoRun: typeof import('@/lib/silicon/run').demoRun;
  NO_SCENARIO: typeof import('@/lib/silicon/run').NO_SCENARIO;
};
let cachedSiliconRuntime: SiliconRuntimeBundle | null = null;
let pendingSiliconRuntime: Promise<SiliconRuntimeBundle> | null = null;
export function loadSiliconRuntime(): Promise<SiliconRuntimeBundle> {
  if (cachedSiliconRuntime) return Promise.resolve(cachedSiliconRuntime);
  if (!pendingSiliconRuntime) {
    pendingSiliconRuntime = Promise.all([
      import('@/lib/silicon/example'),
      import('@/lib/silicon/persona'),
      import('@/lib/silicon/run'),
    ]).then(([exampleMod, personaMod, runMod]) => {
      cachedSiliconRuntime = {
        siliconExampleQuestionnaire: exampleMod.siliconExampleQuestionnaire,
        generatePanel: personaMod.generatePanel,
        PANEL_TEMPLATES: personaMod.PANEL_TEMPLATES,
        demoRun: runMod.demoRun,
        NO_SCENARIO: runMod.NO_SCENARIO,
      };
      return cachedSiliconRuntime;
    });
  }
  return pendingSiliconRuntime;
}

export type ChoreoController = ReturnType<typeof useLiveReportChoreography>;

export type ChoreoVisualState = Pick<
  ChoreoController,
  | 'typingState'
  | 'reviewState'
  | 'formatScanSectionId'
  | 'robotRole'
  | 'robotStatusText'
  | 'robotVisible'
  | 'workState'
  | 'forgePod'
  | 'beams'
  | 'activeTargetKey'
>;

export type ChoreoImperativeMethods = Omit<ChoreoController, keyof ChoreoVisualState>;

const NOOP = () => {};

export const IDLE_CHOREO_VISUAL_STATE: ChoreoVisualState = {
  typingState: null,
  reviewState: null,
  formatScanSectionId: null,
  robotRole: 'writer',
  robotStatusText: '',
  robotVisible: false,
  workState: null,
  forgePod: null,
  beams: [],
  activeTargetKey: null,
};

export const IDLE_CHOREO_METHODS: ChoreoImperativeMethods = {
  triggerXrefSynapse: NOOP,
  sweepAllXrefs: NOOP,
  animateIncomingSection: NOOP,
  runReviewAndFormatChoreography: (_s, _r, onFinish) => {
    onFinish?.();
  },
  playChaptersTypewriter: NOOP,
  playFullTheaterShowcase: NOOP,
  setRobotVisible: NOOP,
  stop: NOOP,
};

export function extractChoreoVisualState(choreo: ChoreoVisualState): ChoreoVisualState {
  return {
    typingState: choreo.typingState,
    reviewState: choreo.reviewState,
    formatScanSectionId: choreo.formatScanSectionId,
    robotRole: choreo.robotRole,
    robotStatusText: choreo.robotStatusText,
    robotVisible: choreo.robotVisible,
    workState: choreo.workState,
    forgePod: choreo.forgePod,
    beams: choreo.beams,
    activeTargetKey: choreo.activeTargetKey,
  };
}

export function computeChoreoStateSignature(state: ChoreoVisualState): string {
  const t = state.typingState
    ? `${state.typingState.sectionId}|${state.typingState.visibleBody.length}|${state.typingState.visibleBody.slice(-16)}|${state.typingState.lineRatio ?? ''}|${state.typingState.strikeTick ?? ''}|${state.typingState.returning ? 1 : 0}`
    : '';
  const r = state.reviewState
    ? `${state.reviewState.sectionId}|${state.reviewState.step}|${state.reviewState.typedGood}|${state.reviewState.reason}`
    : '';
  const w = state.workState
    ? `${state.workState.phase}|${state.workState.completed}|${state.workState.total}|${state.workState.detail ?? ''}`
    : '';
  const p = state.forgePod
    ? `${state.forgePod.kind}|${state.forgePod.phase}|${state.forgePod.label}|${state.forgePod.caption}|${state.forgePod.result?.id ?? ''}|${state.forgePod.flyX ?? ''}|${state.forgePod.flyY ?? ''}`
    : '';
  const b = state.beams.length
    ? state.beams
        .map(item => `${item.id}:${Math.round(item.x1)},${Math.round(item.y1)}-${Math.round(item.x2)},${Math.round(item.y2)}`)
        .join(';')
    : '';
  return [
    t,
    r,
    state.formatScanSectionId ?? '',
    state.robotRole,
    state.robotStatusText,
    state.robotVisible ? '1' : '0',
    w,
    p,
    b,
    state.activeTargetKey ?? '',
  ].join('\u001f');
}

export const IDLE_CHOREO_SIGNATURE = computeChoreoStateSignature(IDLE_CHOREO_VISUAL_STATE);

export function LiveChoreographyBridge({
  paperRef,
  paperContent,
  pickSection,
  onBindController,
  onSync,
}: {
  paperRef: RefObject<HTMLDivElement | null>;
  paperContent: EditorContent;
  pickSection: (id: string) => void;
  onBindController: (ctrl: ChoreoImperativeMethods) => void;
  onSync: (state: ChoreoVisualState, signature: string) => void;
}) {
  const choreo = useLiveReportChoreography(paperRef, paperContent, pickSection);
  const lastSigRef = useRef<string>(IDLE_CHOREO_SIGNATURE);
  useLayoutEffect(() => {
    onBindController(choreo);
    const nextSig = computeChoreoStateSignature(choreo);
    if (lastSigRef.current === nextSig) return;
    lastSigRef.current = nextSig;
    onSync(extractChoreoVisualState(choreo), nextSig);
  });
  useEffect(
    () => () => {
      onBindController(IDLE_CHOREO_METHODS);
    },
    [onBindController],
  );
  return null;
}

type DraftMutate = (
  path: string,
  body?: unknown,
  method?: string,
  options?: { maxBytes?: number; timeoutMs?: number },
) => Promise<unknown>;

export type LazySectionRevisionOptions = {
  preload: boolean;
  sectionId: string | null;
  scope: ReportRunScope;
  service: Service | null;
  design: Questionnaire | null;
  readScope: () => ReportRunScope;
  readSnapshot: () => RevisionSnapshot | null;
  apply: (proposal: SectionRevisionProposal, scope: ReportRunScope) => RevisionApplyResult;
  mountEditor: () => void;
  openSettings: () => void;
  mutate: DraftMutate;
  disabled?: boolean;
  disabledReason?: string;
  readDisabled?: () => boolean;
};

type LazyRevisionState = {
  phase: SectionRevisionProps['phase'];
  prepared: PreparedRevision | null;
  proposal: SectionRevisionProposal | null;
  reason: string | null;
  usage: TokenUsage | null;
  epoch: number;
  serviceLabel: string | null;
};

const emptyLazyRevision = (epoch: number): LazyRevisionState => ({
  phase: 'idle',
  prepared: null,
  proposal: null,
  reason: null,
  usage: null,
  epoch,
  serviceLabel: null,
});

function useLazySectionRevisionInternal(
  options: LazySectionRevisionOptions,
): SectionRevisionProps & { artifactCandidate: SectionRevisionProposal | null } {
  const env = useRef(options);
  const epoch = useRef(0);
  const wait = useRef(0);
  const busy = useRef(false);
  const composingRef = useRef(false);
  const [revMod, setRevMod] = useState<SectionRevisionModule | null>(() => loadedSectionRevisionMod);
  const scopeKey = JSON.stringify(options.scope);
  const [scopeState, setScopeState] = useState({ key: scopeKey, epoch: 0 });
  if (scopeState.key !== scopeKey) setScopeState({ key: scopeKey, epoch: scopeState.epoch + 1 });
  const [state, setState] = useState<LazyRevisionState>(() => emptyLazyRevision(0));
  const stateRef = useRef(state);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    if (!options.preload || revMod) return;
    let alive = true;
    void loadSectionRevision()
      .then(mod => {
        if (alive) setRevMod(mod);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [options.preload, revMod]);

  useLayoutEffect(() => {
    env.current = options;
    stateRef.current = state;
  });

  useLayoutEffect(() => {
    epoch.current = scopeState.epoch;
    wait.current++;
    busy.current = false;
    const invalidate = () => {
      epoch.current = -1;
      wait.current++;
      busy.current = false;
    };
    return invalidate;
  }, [scopeState]);

  useLayoutEffect(() => {
    const start = () => {
      composingRef.current = true;
      setComposing(true);
    };
    const end = () => {
      composingRef.current = false;
      setComposing(false);
    };
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', end, true);
    return () => {
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', end, true);
    };
  }, []);

  const visible =
    state.epoch === scopeState.epoch &&
    (!state.prepared || sameReportRunScope(state.prepared.anchor.scope, options.scope));
  const shown = visible ? state : emptyLazyRevision(scopeState.epoch);
  const snapshot = options.readSnapshot();
  const section = snapshot?.content.report.find(s => s.id === options.sectionId) ?? null;
  const activeMod = revMod ?? loadedSectionRevisionMod;
  const staleReason =
    options.disabled && shown.prepared
      ? options.disabledReason ?? '报告任务正在执行，请等待结束后重新核对候选。'
      : shown.prepared && snapshot && activeMod
        ? activeMod.revisionProblem(shown.prepared.anchor, snapshot, options.design, options.readScope())
        : shown.prepared && !snapshot
          ? '编辑器尚未就绪。'
          : null;
  const baseReason = !options.scope.owner
    ? '登录后使用自己的报告模型服务。'
    : !options.service
      ? '请在模型设置中选择报告拟稿服务。'
      : options.disabled
        ? options.disabledReason ?? '请等待当前报告任务结束。'
        : !section
          ? '请先在报告中选择章节。'
          : null;

  const update = (next: LazyRevisionState) => {
    stateRef.current = next;
    setState(next);
  };
  const current = (s: LazyRevisionState) =>
    s.epoch === epoch.current && !!s.prepared && sameReportRunScope(s.prepared.anchor.scope, env.current.readScope());
  const problem = (s: LazyRevisionState, mod: SectionRevisionModule) => {
    const live = env.current.readSnapshot();
    return !current(s)
      ? '研究会话已变化，请重新选择章节。'
      : !live
        ? '编辑器尚未就绪。'
        : mod.revisionProblem(s.prepared!.anchor, live, env.current.design, env.current.readScope());
  };
  const runPrepareWithMod = (mod: SectionRevisionModule) => {
    const e = env.current;
    e.mountEditor();
    const live = e.readSnapshot();
    try {
      if (e.disabled) throw Error('请等待当前报告任务结束。');
      if (!live || !e.sectionId) throw Error('编辑器正在准备，请稍后重试。');
      if (!e.service) throw Error('请先选择报告拟稿服务。');
      const prepared = mod.prepareSectionRevision(live, e.sectionId, e.design, e.readScope(), e.service);
      update({
        ...emptyLazyRevision(epoch.current),
        phase: 'confirm',
        prepared,
        serviceLabel: `${e.service.label} · ${e.service.model} · v${e.service.revision}`,
      });
    } catch (error) {
      update({ ...emptyLazyRevision(epoch.current), phase: 'error', reason: errorMessage(error) });
    }
  };
  const prepare = () => {
    if (
      busy.current ||
      composingRef.current ||
      (stateRef.current.epoch === epoch.current && ['running', 'unknown'].includes(stateRef.current.phase))
    ) {
      return;
    }
    if (activeMod) {
      runPrepareWithMod(activeMod);
      return;
    }
    const startEpoch = epoch.current;
    void loadSectionRevision().then(
      mod => {
        setRevMod(mod);
        if (epoch.current === startEpoch) runPrepareWithMod(mod);
      },
      error => {
        if (epoch.current === startEpoch) {
          update({ ...emptyLazyRevision(epoch.current), phase: 'error', reason: errorMessage(error) });
        }
      },
    );
  };
  const receive = (s: LazyRevisionState, receipt: DraftReceipt, mod: SectionRevisionModule) => {
    if (receipt.id !== s.prepared!.request.idempotencyKey || receipt.node !== 'section.revision') {
      update({ ...s, phase: 'unknown', reason: '回执与本次请求不一致，请核对原请求回执。' });
      return;
    }
    if (receipt.status === 'ready' && receipt.paragraphs.length) {
      update({
        ...s,
        phase: 'ready',
        proposal: mod.proposalFromReceipt(s.prepared!, receipt),
        usage: receipt.usage,
        reason: receipt.droppedParagraphs ? `已丢弃 ${receipt.droppedParagraphs} 段无效数字或引用；候选仍需人工复核。` : null,
      });
    } else if (receipt.status === 'failed' || receipt.status === 'ready') {
      update({ ...s, phase: 'error', usage: receipt.usage, reason: '未返回可用正文，原文已保留。' });
    } else {
      update({ ...s, phase: 'unknown', reason: '结果尚未明确。核对只读取原请求回执，不会重新调用模型。' });
    }
  };
  const dispatch = async (readOnly: boolean) => {
    const s = stateRef.current;
    const e = env.current;
    if (
      busy.current ||
      composingRef.current ||
      !s.prepared ||
      !current(s) ||
      (readOnly ? s.phase !== 'unknown' : s.phase !== 'confirm')
    ) {
      return;
    }
    const mod = activeMod ?? (await loadSectionRevision());
    setRevMod(mod);
    const changed = problem(s, mod);
    if (
      !readOnly &&
      (changed ||
        e.disabled ||
        e.readDisabled?.() ||
        !e.service ||
        s.prepared.request.serviceId !== e.service.id ||
        s.prepared.request.serviceRevision !== e.service.revision)
    ) {
      update({ ...s, phase: 'error', reason: changed ?? '任务或模型配置已变化，请重新确认本次发送。' });
      return;
    }
    busy.current = true;
    const ticket = ++wait.current;
    update({ ...s, phase: 'running', reason: readOnly ? '正在核对原请求回执…' : null });
    try {
      const draftClient = await loadDraftClient();
      const receipt = readOnly
        ? await draftClient.readDraft(
            s.prepared.request.idempotencyKey,
            new Set(s.prepared.facts.map(f => f.id)),
          )
        : await draftClient.sendDraft(e.mutate, s.prepared.request);
      if (wait.current === ticket && current(s)) receive(s, receipt, mod);
    } catch (error) {
      if (wait.current !== ticket || !current(s)) return;
      const definite =
        error instanceof HostedApiError &&
        (readOnly ? error.status === 404 : isDefiniteChatRejection(error.status, error.code));
      update({
        ...s,
        phase: definite ? 'error' : 'unknown',
        reason: definite ? `本次未得到可用结果：${errorMessage(error)}` : '调用结果未知，请核对原请求回执；不要重复生成。',
      });
    } finally {
      if (wait.current === ticket) busy.current = false;
    }
  };

  return {
    artifactCandidate: shown.phase === 'ready' || shown.phase === 'applied' ? shown.proposal : null,
    section: shown.prepared
      ? { id: shown.prepared.anchor.sectionId, title: (JSON.parse(shown.prepared.anchor.section) as { title: string }).title }
      : section
        ? { id: section.id, title: section.title }
        : null,
    phase: shown.phase,
    original: shown.prepared?.original ?? (section ? revisionProse(section) : []),
    proposed: shown.proposal?.paragraphs ?? [],
    evidence: shown.prepared?.evidence ?? [],
    serviceLabel:
      shown.serviceLabel ??
      (options.service ? `${options.service.label} · ${options.service.model} · v${options.service.revision}` : null),
    reason: shown.reason ?? (shown.phase === 'idle' ? baseReason : null),
    staleReason,
    canStart: !baseReason && !options.disabled,
    composing,
    usageLabel: shown.usage ? usageText(shown.usage) : null,
    onPrepare: prepare,
    onConfirm: () => void dispatch(false),
    onCheck: () => void dispatch(true),
    onOpenSettings: options.openSettings,
    onKeep: () => {
      const s = stateRef.current;
      wait.current++;
      busy.current = false;
      if (s.phase === 'running' || s.phase === 'unknown') {
        update({
          ...s,
          phase: 'unknown',
          reason: '已停止等待，原文保留。远端调用可能仍在执行；可稍后核对回执。',
        });
      } else {
        update(emptyLazyRevision(epoch.current));
      }
    },
    onApply: () => {
      const s = stateRef.current;
      if (s.phase !== 'ready' || !s.proposal || composingRef.current || !activeMod) return;
      if (env.current.disabled || env.current.readDisabled?.()) {
        update({ ...s, reason: '报告任务正在执行，暂时不能采纳修订。' });
        return;
      }
      const changed = problem(s, activeMod);
      if (changed) {
        update({ ...s, reason: changed });
        return;
      }
      const result = env.current.apply(s.proposal, env.current.readScope());
      update(
        result.ok
          ? { ...s, phase: 'applied', reason: '已采纳本节修订，可在编辑器中撤销；写作检查已按当前正文更新。' }
          : { ...s, reason: result.reason },
      );
    },
  };
}

export type RevisionImperativeActions = Pick<
  SectionRevisionProps,
  'onPrepare' | 'onConfirm' | 'onApply' | 'onKeep' | 'onCheck' | 'onOpenSettings'
>;

export type SerializableRevisionSnapshot = {
  section: { id: string; title: string } | null;
  phase: SectionRevisionProps['phase'];
  original: string[];
  proposed: string[];
  evidence: readonly { id: string; text: string }[];
  serviceLabel: string | null;
  reason: string | null;
  staleReason: string | null;
  canStart: boolean;
  composing: boolean;
  usageLabel: string | null;
  artifactCandidate: SectionRevisionProposal | null;
};

export const IDLE_REVISION_ACTIONS: RevisionImperativeActions = {
  onPrepare: NOOP,
  onConfirm: NOOP,
  onApply: NOOP,
  onKeep: NOOP,
  onCheck: NOOP,
  onOpenSettings: NOOP,
};

export const IDLE_REVISION_SNAPSHOT: SerializableRevisionSnapshot = {
  section: null,
  phase: 'idle',
  original: [],
  proposed: [],
  evidence: [],
  serviceLabel: null,
  reason: null,
  staleReason: null,
  canStart: false,
  composing: false,
  usageLabel: null,
  artifactCandidate: null,
};

export function extractRevisionSnapshot(
  rev: SectionRevisionProps & { artifactCandidate: SectionRevisionProposal | null },
): SerializableRevisionSnapshot {
  return {
    section: rev.section,
    phase: rev.phase,
    original: rev.original,
    proposed: rev.proposed,
    evidence: rev.evidence,
    serviceLabel: rev.serviceLabel,
    reason: rev.reason,
    staleReason: rev.staleReason,
    canStart: rev.canStart,
    composing: rev.composing,
    usageLabel: rev.usageLabel ?? null,
    artifactCandidate: rev.artifactCandidate,
  };
}

export function computeRevisionStateSignature(snap: SerializableRevisionSnapshot): string {
  return [
    snap.phase,
    snap.section?.id ?? '',
    snap.section?.title ?? '',
    snap.artifactCandidate?.id ?? '',
    snap.canStart ? '1' : '0',
    snap.composing ? '1' : '0',
    snap.serviceLabel ?? '',
    snap.reason ?? '',
    snap.staleReason ?? '',
    snap.usageLabel ?? '',
    snap.original.join('\u001e'),
    snap.proposed.join('\u001e'),
    snap.evidence.map(item => `${item.id}:${item.text}`).join('\u001e'),
  ].join('\u001f');
}

export const IDLE_REVISION_SIGNATURE = computeRevisionStateSignature(IDLE_REVISION_SNAPSHOT);

export type SyncedRevisionSummary = {
  phase: SectionRevisionProps['phase'];
  section: SectionRevisionProps['section'];
  original: string[];
  proposed: string[];
  artifactCandidate: SectionRevisionProposal | null;
  onApply: () => void;
  onKeep: () => void;
  fullProps: SectionRevisionProps | null;
};

export type LazySectionRevisionBridgeProps = {
  preload: boolean;
  sectionId: string | null;
  scope: ReportRunScope;
  service: Service | null;
  design: Questionnaire | null;
  readScope: () => ReportRunScope;
  readSnapshot: () => RevisionSnapshot | null;
  apply: (proposal: SectionRevisionProposal, scope: ReportRunScope) => RevisionApplyResult;
  onMountEditor: () => void;
  onOpenSettings: () => void;
  mutate: DraftMutate;
  disabled?: boolean;
  disabledReason?: string;
  onCheckBusy?: () => boolean;
  onBindActions: (actions: RevisionImperativeActions) => void;
  onSync: (snapshot: SerializableRevisionSnapshot, signature: string) => void;
};

export function LazySectionRevisionBridge(props: LazySectionRevisionBridgeProps) {
  const { onSync, onBindActions, onMountEditor, onOpenSettings, onCheckBusy, ...rest } = props;
  const rev = useLazySectionRevisionInternal({
    ...rest,
    mountEditor: onMountEditor,
    openSettings: onOpenSettings,
    readDisabled: onCheckBusy,
  });
  const lastSigRef = useRef<string>(IDLE_REVISION_SIGNATURE);
  useLayoutEffect(() => {
    onBindActions({
      onPrepare: rev.onPrepare,
      onConfirm: rev.onConfirm,
      onApply: rev.onApply,
      onKeep: rev.onKeep,
      onCheck: rev.onCheck,
      onOpenSettings: rev.onOpenSettings,
    });
    const snap = extractRevisionSnapshot(rev);
    const nextSig = computeRevisionStateSignature(snap);
    if (lastSigRef.current === nextSig) return;
    lastSigRef.current = nextSig;
    onSync(snap, nextSig);
  });
  useEffect(
    () => () => {
      onBindActions(IDLE_REVISION_ACTIONS);
    },
    [onBindActions],
  );
  return null;
}

function findReportFigure(content: EditorContent, result: ResultSnapshot) {
  const figures = (content.figures ?? []).filter(
    f => f.resultId === result.id && f.resultHash === result.resultHash && f.kind !== 'table',
  );
  const used = new Set(content.report.flatMap(s => s.blocks ?? []).flatMap(b => (b.figureId ? [b.figureId] : [])));
  return figures.find(f => used.has(f.id)) ?? figures[0] ?? null;
}

export function AgentRailMenus({
  railMenu,
  email,
  panel,
  light,
  modulesRef,
  setRailMenu,
  go,
  pick,
  openResearchOverview,
  onLogout,
}: {
  railMenu: 'modules' | 'account';
  email: string;
  panel: RoomId | null;
  light: Illumination;
  modulesRef: RefObject<HTMLButtonElement | null>;
  setRailMenu: (menu: 'modules' | 'account' | null) => void;
  go: (id: RoomId) => void;
  pick: (id: RoomId) => void;
  openResearchOverview: () => void;
  onLogout: () => void;
}) {
  const launcherRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (railMenu !== 'modules') return;
    const launcher = launcherRef.current;
    (launcher?.querySelector<HTMLButtonElement>('button[aria-current="true"]') ??
      launcher?.querySelector<HTMLButtonElement>('button'))?.focus();
  }, [railMenu]);

  if (railMenu === 'account') {
    return (
      <div
        className={styles.menu}
        role="menu"
        aria-label="账号"
        aria-describedby="agent-account-note"
        style={{ left: 50, bottom: 10, zIndex: 60 }}
      >
        <p id="agent-account-note" className={styles.menuNote} aria-hidden="true">
          {email}
        </p>
        <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { go('workspace'); setRailMenu(null); }}>
          项目门户
        </button>
        <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { go('services'); setRailMenu(null); }}>
          算力与积分
        </button>
        <button type="button" role="menuitem" className={styles.menuItem} onClick={openResearchOverview}>
          研究路线
        </button>
        <button type="button" role="menuitem" className={styles.menuItem} onClick={onLogout}>
          退出登录
        </button>
      </div>
    );
  }

  return (
    <div
      ref={launcherRef}
      className={styles.launcher}
      role="dialog"
      aria-modal="true"
      aria-label="模块"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          setRailMenu(null);
          modulesRef.current?.focus();
          return;
        }
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        if (!step) return;
        const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button')];
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();
        buttons[(at + step + buttons.length) % buttons.length]?.focus();
      }}
    >
      <div className={styles.launcherHead}>
        <b>模块</b>
        <small>
          在右侧面板打开；也可以在输入框输入 <kbd>/</kbd> 调出隐藏命令菜单
        </small>
      </div>
      <p className={styles.launcherLabel}>{ROOM_GROUPS.path}</p>
      <div className={styles.steps}>
        {ROOMS.filter(r => r.group === 'path').map((r, i) => {
          const lightOf = roomLight(light, r.id);
          return (
            <button
              key={r.id}
              type="button"
              className={styles.step}
              aria-current={panel === r.id ? 'true' : undefined}
              onClick={() => pick(r.id)}
            >
              <span className={styles.glyph} aria-hidden="true">
                <EvixIcon name={ROOM_EVIX_ICON[r.id]} size={15} />
              </span>
              <b>
                <small>{String(i + 1).padStart(2, '0')}</small>
                {r.name}
              </b>
              <span className={styles.stepLight}>
                {panel === r.id ? (
                  <em>已打开</em>
                ) : (
                  lightOf &&
                  (lightOf.score > 0 ? (
                    <>
                      <LightBar score={lightOf.score} />
                      照度 {percent(lightOf.score)}
                    </>
                  ) : (
                    <i>尚无证据</i>
                  ))
                )}
              </span>
              <span className={styles.stepLine}>{r.line}</span>
            </button>
          );
        })}
      </div>
      {GROUPS.filter(group => group !== 'path').map(group => (
        <div key={group}>
          <p className={styles.launcherLabel}>{ROOM_GROUPS[group]}</p>
          <div className={styles.extras}>
            {ROOMS.filter(r => r.group === group).map(r => (
              <button
                key={r.id}
                type="button"
                className={styles.extra}
                aria-current={panel === r.id ? 'true' : undefined}
                title={r.line}
                onClick={() => pick(r.id)}
              >
                <span className={styles.glyph} aria-hidden="true">
                  <EvixIcon name={ROOM_EVIX_ICON[r.id]} size={14} />
                </span>
                {r.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const EMPTY_WORKBENCH_CARDS: ReadonlyArray<{
  kind: WorkKind;
  icon: EvixIconId;
  tag: string;
  title: string;
  desc: string;
  prompt: string;
}> = [
  {
    kind: 'survey',
    icon: 'questionnaire',
    tag: '01 · 照度巡检',
    title: '全站证据体检与问卷构念校准',
    desc: '扫描四象限照度、定位尚未补全的研究盲区并规划问卷构念。',
    prompt: '帮我扫描当前项目各模块的证据照度，目前还缺哪些核心证据？下一步该优先完善哪一块？',
  },
  {
    kind: 'analysis',
    icon: 'modeling',
    tag: '02 · 统计绘图',
    title: '多维统计检验与交互绘图工坊',
    desc: '推导卡方、回归、结构方程等方案，在对话内直接呼出统计绘图工坊。',
    prompt: '我想研究青年群体人工智能消费满意度的群体差异，帮我设计实证检验思路并打开统计绘图工坊。',
  },
  {
    kind: 'research',
    icon: 'formula',
    tag: '03 · 公式溯源',
    title: '抽样设计效应与样本量校验',
    desc: '检索知识镜已审核词条，核对精确统计公式与抽样框边界。',
    prompt: '什么是抽样设计效应（DEFF）？请用知识镜查一下公式，并说说多阶段分层抽样里怎么设定它。',
  },
  {
    kind: 'report',
    icon: 'editorial',
    tag: '04 · 样板全案',
    title: '铸造社区助餐教学模拟全案',
    desc: '生成完整问卷、模拟样本与实测结果，直接切入 A4 成文镜台。',
    prompt: '请围绕“社区养老助餐服务满意度与优化路径”生成一套教学模拟研究样板，并切到报告视图讲讲结构。',
  },
  {
    kind: 'survey',
    icon: 'silicon',
    tag: '05 · 硅基预测试',
    title: '分层硅基受访者预测试与焦点深访',
    desc: '按需呼出内置硅基预测试演播室，运行分层模拟试答、3 轮访谈与焦点圆桌排查题干盲区。',
    prompt: '/硅基推演',
  },
];

function clearPrismCardTilt(card: HTMLButtonElement | null) {
  if (!card) return;
  card.style.removeProperty('--card-rx');
  card.style.removeProperty('--card-ry');
}

export function AgentEmptyWorkbench({
  effectiveBrain,
  chatService,
  brainStatus,
  light,
  heroTopicDraft,
  setHeroTopicDraft,
  liveWritingActive,
  benchStation,
  setBenchStation,
  busy,
  onOpenBrainModal,
  onOpenResearchOverview,
  onInstantForge,
  onGenerateFullReport,
  onSendPrompt,
}: {
  effectiveBrain: EffectiveBrainSummary;
  chatService: Service | null;
  brainStatus: BrainStatus | null;
  light: Illumination;
  heroTopicDraft: string;
  setHeroTopicDraft: (draft: string) => void;
  liveWritingActive: boolean;
  benchStation: WorkKind;
  setBenchStation: (kind: WorkKind) => void;
  busy: boolean;
  onOpenBrainModal: () => void;
  onOpenResearchOverview: () => void;
  onInstantForge: (topic: string) => void;
  onGenerateFullReport: (topic: string) => void;
  onSendPrompt: (prompt: string) => void;
}) {
  const fieldRef = useRef<HTMLElement | null>(null);
  const rafRef = useRef<number>(0);
  const activeCardRef = useRef<HTMLButtonElement | null>(null);
  const pendingPointerRef = useRef<{ clientX: number; clientY: number; card: HTMLButtonElement | null } | null>(null);

  useEffect(() => () => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const handlePrismPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch') return;
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const card = event.target instanceof Element
      ? event.target.closest<HTMLButtonElement>('button[data-prism-card="true"]')
      : null;
    pendingPointerRef.current = { clientX: event.clientX, clientY: event.clientY, card };
    if (rafRef.current) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      const field = fieldRef.current;
      const sample = pendingPointerRef.current;
      pendingPointerRef.current = null;
      if (!field || !sample) return;
      const fieldRect = field.getBoundingClientRect();
      if (fieldRect.width > 0 && fieldRect.height > 0) {
        const px = Math.max(0, Math.min(fieldRect.width, sample.clientX - fieldRect.left));
        const py = Math.max(0, Math.min(fieldRect.height, sample.clientY - fieldRect.top));
        field.style.setProperty('--prism-x', `${px.toFixed(1)}px`);
        field.style.setProperty('--prism-y', `${py.toFixed(1)}px`);
        field.dataset.prismLive = 'true';
      }
      if (activeCardRef.current && activeCardRef.current !== sample.card) {
        clearPrismCardTilt(activeCardRef.current);
      }
      activeCardRef.current = sample.card;
      if (sample.card) {
        const rect = sample.card.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const cx = Math.max(0, Math.min(rect.width, sample.clientX - rect.left));
          const cy = Math.max(0, Math.min(rect.height, sample.clientY - rect.top));
          const nx = (cx / rect.width) * 2 - 1;
          const ny = (cy / rect.height) * 2 - 1;
          const rx = Math.max(-1.8, Math.min(1.8, -ny * 1.8));
          const ry = Math.max(-1.8, Math.min(1.8, nx * 1.8));
          sample.card.style.setProperty('--card-x', `${cx.toFixed(1)}px`);
          sample.card.style.setProperty('--card-y', `${cy.toFixed(1)}px`);
          sample.card.style.setProperty('--card-rx', `${rx.toFixed(2)}deg`);
          sample.card.style.setProperty('--card-ry', `${ry.toFixed(2)}deg`);
        }
      }
    });
  };

  const handlePrismPointerLeave = () => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    pendingPointerRef.current = null;
    clearPrismCardTilt(activeCardRef.current);
    activeCardRef.current = null;
    if (fieldRef.current) {
      delete fieldRef.current.dataset.prismLive;
    }
  };

  return (
    <section
      ref={fieldRef}
      className={`${styles.empty} ${prismStyles.prismField}`}
      aria-label="证见智能研究工作台"
      onPointerMove={handlePrismPointerMove}
      onPointerLeave={handlePrismPointerLeave}
    >
      <header className={styles.emptyHeaderBar}>
        <div className={styles.emptyTitleBlock}>
          <div className={styles.emptyEyebrow}>
            <span className={styles.livePulse} data-online={effectiveBrain.available ? 'true' : 'false'} aria-hidden="true" />
            证见 · 智能实证调研工作台
          </div>
          <h1 tabIndex={-1}>以对话为中枢，按需唤醒整座实证研究工坊</h1>
          <p className={styles.emptyLead}>
            {chatService
              ? `平台统一托管算力已就绪；当前课题证据照度 ${percent(light.overall)}，随时协助选题推演、统计核查与学术成文。`
              : effectiveBrain.available
                ? '证见智能研究算力在线，随时协作推进选题、分析与成文。'
                : brainStatus === null
                  ? `正在连接研究工作台；当前证据照度 ${percent(light.overall)}。`
                  : `当前证据照度 ${percent(light.overall)}；本地统计与向导永久 0 积分，邮箱登录即赠 200 算力体验积分。`}
          </p>
        </div>
        <div className={styles.emptyHeaderActions}>
          {!effectiveBrain.available && (
            <button type="button" className={styles.brainSecondaryBtn} onClick={onOpenBrainModal}>
              <Icon name="bolt" />
              <span>算力与积分</span>
            </button>
          )}
          <button type="button" className={styles.brainSecondaryBtn} onClick={onOpenResearchOverview}>
            <Icon name="spark" />
            <span>研究路线</span>
          </button>
        </div>
      </header>

      <div className={`${styles.heroQuickStart} ${prismStyles.prismQuickStart}`} role="region" aria-label="一句话课题快速启动">
        <input
          className={styles.heroQuickInput}
          aria-label="输入一句话研究课题"
          maxLength={160}
          value={heroTopicDraft}
          onChange={e => setHeroTopicDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onInstantForge(heroTopicDraft.trim() || 'current');
            }
          }}
          placeholder="输入一句话研究课题（如：城市社区老年助餐服务满意度与优化路径研究）…"
        />
        <button
          type="button"
          className={`${styles.heroQuickPrimary} ${prismStyles.prismPrimaryBtn}`}
          disabled={liveWritingActive}
          onClick={() => onInstantForge(heroTopicDraft.trim() || 'current')}
        >
          <EvixIcon name="page-grid" tone="on-dark" size={15} />
          <span>秒级装入 28 节样板全案</span>
        </button>
        <button
          type="button"
          className={styles.heroQuickSecondary}
          disabled={liveWritingActive}
          onClick={() => onGenerateFullReport(heroTopicDraft.trim())}
        >
          <EvixIcon name="prism" size={15} />
          <span>生成独立候选稿</span>
        </button>
      </div>

      <div className={styles.opticalBenchGrid}>
        <div className={styles.benchInstrumentCol}>
          <AnatomyStageCard
            overallScore={light.overall}
            blindCount={light.blind.length}
            litCount={light.rooms.filter(r => r.score > 0).length}
            totalRooms={light.rooms.length}
            activeKind={benchStation}
            onKindChange={setBenchStation}
            busy={busy}
          />
        </div>

        <div className={styles.bentoGrid} role="group" aria-label="典型研究调度情境">
          {EMPTY_WORKBENCH_CARDS.map((card, index) => (
            <button
              key={card.title}
              type="button"
              className={`${styles.bentoCard} ${prismStyles.prismBentoCard}`}
              style={{ '--stagger-i': Math.min(index, 10) } as CSSProperties}
              data-prism-card="true"
              data-active={benchStation === card.kind ? 'true' : undefined}
              onMouseEnter={() => setBenchStation(card.kind)}
              onFocus={() => setBenchStation(card.kind)}
              onClick={() => onSendPrompt(card.prompt)}
            >
              <div className={styles.bentoTop}>
                <span className={prismStyles.bentoLeadMeta}>
                  <span className={prismStyles.bentoIconTile} aria-hidden="true">
                    <EvixIcon name={card.icon} size={16} />
                  </span>
                  <span className={styles.bentoTag}>{card.tag}</span>
                </span>
                <span className={`${styles.bentoArrow} ${prismStyles.prismBentoArrow}`} aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    width={14}
                    height={14}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.9"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    focusable="false"
                    aria-hidden="true"
                  >
                    <path d="M7 17 17 7M9 7h8v8" />
                  </svg>
                </span>
              </div>
              <strong className={styles.bentoTitle}>{card.title}</strong>
              <span className={styles.bentoDesc}>{card.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AgentSidebarStudioMount({
  composerScope,
  activeStudio,
  setActiveStudio,
  setStage,
  paperContent,
  design,
  commitStudioReport,
  saveStudioSvgArtifact,
  pickSection,
  qaHighlightTerms,
  setQaHighlightTerms,
  openKnowledgeSearch,
  sayFromTool,
  steeringNotes,
  addSteeringNote,
  setSteeringNotes,
  annotations,
  setAnnotations,
  rewriteSectionWithIdea,
  launchSiliconTheater,
  signedIn,
  currentUserEmail,
  csrfToken,
  projectId,
}: {
  composerScope: string;
  activeStudio: StudioTabId;
  setActiveStudio: (tab: StudioTabId | null) => void;
  setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
  paperContent: EditorContent;
  design: Questionnaire | null;
  commitStudioReport: (next: EditorContent, message: string, nextDesign?: Questionnaire | null) => void;
  saveStudioSvgArtifact: (title: string, svg: string) => void;
  pickSection: (sectionId: string) => void;
  qaHighlightTerms: string[];
  setQaHighlightTerms: Dispatch<SetStateAction<string[]>>;
  openKnowledgeSearch: () => void;
  sayFromTool: (text: string) => void;
  steeringNotes: string[];
  addSteeringNote: (note: string) => void;
  setSteeringNotes: Dispatch<SetStateAction<string[]>>;
  annotations: PaperAnnotation[];
  setAnnotations: Dispatch<SetStateAction<PaperAnnotation[]>>;
  rewriteSectionWithIdea: (sectionId: string, quote: string, idea: string) => void;
  launchSiliconTheater: (opts?: {
    topic?: string;
    templateKey?: SiliconTemplateKey;
    size?: number;
    seed?: number;
    design?: Questionnaire | null;
    openCopilot?: boolean;
  }) => void;
  signedIn: boolean;
  currentUserEmail: string;
  csrfToken: string | undefined;
  projectId: string | null;
}) {
  return (
    <StudioPanel
      key={composerScope}
      activeTab={activeStudio}
      onSelectTab={tab => {
        if (tab === 'library') {
          setActiveStudio(null);
          setStage('library');
          return;
        }
        setActiveStudio(tab);
      }}
      onClose={() => setActiveStudio(null)}
      content={paperContent}
      design={design}
      onSaveDesign={nextDesign => {
        const merged = { ...paperContent, design: nextDesign };
        commitStudioReport(merged, '已同步极简问卷结构到研究工作台。', nextDesign);
      }}
      onUpdateReport={(next, msg, nextDesign) => commitStudioReport(next, msg, nextDesign)}
      onSaveArtifact={saveStudioSvgArtifact}
      onJumpToSection={sectionId => {
        setStage('paper');
        requestAnimationFrame(() => pickSection(sectionId));
      }}
      highlightTerms={qaHighlightTerms}
      onHighlightChange={setQaHighlightTerms}
      onOpenKnowledge={openKnowledgeSearch}
      onAskExternalAi={q => sayFromTool(q)}
      steeringNotes={steeringNotes}
      onAddSteering={addSteeringNote}
      onRemoveSteering={idx => setSteeringNotes(prev => prev.filter((_, i) => i !== idx))}
      annotations={annotations}
      onAddAnnotation={ann => setAnnotations(prev => [{ id: `ann-${Date.now().toString(36)}`, status: 'open', ...ann }, ...prev])}
      onToggleAnnotationStatus={id =>
        setAnnotations(prev => prev.map(a => (a.id === id ? { ...a, status: a.status === 'applied' ? 'open' : 'applied' } : a)))
      }
      onRemoveAnnotation={id => setAnnotations(prev => prev.filter(a => a.id !== id))}
      onRewriteWithIdea={rewriteSectionWithIdea}
      onOpenMainTheater={payload =>
        launchSiliconTheater({
          topic: payload.design.title,
          templateKey: payload.templateKey,
          seed: payload.seed,
          design: payload.design,
          openCopilot: false,
        })
      }
      signedIn={signedIn}
      currentUserEmail={currentUserEmail}
      csrfToken={csrfToken}
      projectId={projectId}
    />
  );
}

export function AgentSidebarReportNavMount({
  paperContent,
  pickedSection,
  onPick,
  onSay,
  onStartFullReport,
  liveWriting,
}: {
  paperContent: EditorContent;
  pickedSection: string | null;
  onPick: (sectionId: string) => void;
  onSay: (text: string) => void;
  onStartFullReport: (topic?: string) => void;
  liveWriting: LiveWritingStatus | null;
}) {
  return (
    <ReportNav
      content={paperContent}
      picked={pickedSection}
      onPick={onPick}
      onSay={onSay}
      onDraftSection={sec => onSay(`起草“${sec}”`)}
      onStartFullReport={onStartFullReport}
      liveWriting={liveWriting}
    />
  );
}

export function AgentStageSecondaryView({
  stage,
  paperBenchmark,
  paperContent,
  design,
  hired,
  setHired,
  setStage,
  sendFromDock,
  commitStudioReport,
  saveStudioSvgArtifact,
  pickSection,
}: {
  stage: 'advisors' | 'library';
  paperBenchmark: BenchmarkResult;
  paperContent: EditorContent;
  design: Questionnaire | null;
  hired: string[];
  setHired: (ids: string[]) => void;
  setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
  sendFromDock: (text: string) => void;
  commitStudioReport: (next: EditorContent, message: string) => void;
  saveStudioSvgArtifact: (title: string, svg: string) => void;
  pickSection: (sectionId: string) => void;
}) {
  if (stage === 'advisors') {
    return (
      <Advisors
        benchmark={paperBenchmark}
        content={paperContent}
        questionnaire={design}
        hired={hired}
        onHire={setHired}
        onConsult={(_advisor, prompt) => {
          setStage('chat');
          sendFromDock(prompt);
        }}
      />
    );
  }
  return (
    <ResourceLibraryStudio
      content={paperContent}
      onUpdateReport={(next, msg) => commitStudioReport(next, msg)}
      onSaveArtifact={art => saveStudioSvgArtifact(art.title, art.svg)}
      onJumpToSection={sectionId => {
        setStage('paper');
        requestAnimationFrame(() => pickSection(sectionId));
      }}
      onSendPrompt={prompt => {
        setStage('chat');
        sendFromDock(prompt);
      }}
    />
  );
}

export function AgentInspectorPanelMount({
  paperContent,
  pickedSection,
  paperBenchmark,
  hired,
  authenticated,
  reportService,
  effectiveBrain,
  visibleCandidateExists,
  panel,
  light,
  traces,
  held,
  customBrain,
  readReportScope,
  design,
  commitStudioReport,
  sayFromTool,
  handlePaperEdit,
  setStage,
  stage,
  pickSection,
  revisionProps,
}: {
  paperContent: EditorContent;
  pickedSection: string | null;
  paperBenchmark: BenchmarkResult;
  hired: string[];
  authenticated: boolean;
  reportService: Service | null;
  effectiveBrain: EffectiveBrainSummary;
  visibleCandidateExists: boolean;
  panel: RoomId | null;
  light: Illumination;
  traces: Trace[];
  held: ResultsView;
  customBrain: CustomBrainOverride | null;
  readReportScope: () => ReportRunScope;
  design: Questionnaire | null;
  commitStudioReport: (next: EditorContent, message: string) => void;
  sayFromTool: (text: string) => void;
  handlePaperEdit: () => void;
  setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
  stage: 'chat' | 'paper' | 'advisors' | 'library';
  pickSection: (sectionId: string) => void;
  revisionProps: SectionRevisionProps | null;
}) {
  const [advisorsMod, setAdvisorsMod] = useState<AdvisorsModule | null>(() => loadedAdvisorsMod);
  useEffect(() => {
    if (advisorsMod) return;
    let alive = true;
    void loadAdvisors()
      .then(mod => {
        if (alive) setAdvisorsMod(mod);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [advisorsMod]);

  const localBrainRevision = useMemo<LocalBrainSectionRevision | null>(() => {
    const hostedReady = authenticated && !!reportService;
    if (hostedReady || !effectiveBrain.available) return null;
    return {
      available: true,
      providerLabel: `${effectiveBrain.provider} · ${effectiveBrain.model}`,
      previewOnly: visibleCandidateExists,
      onRevise: async (targetSec, instruction) => {
        await loadSectionRevision();
        const existingParagraphs = revisionProse(targetSec);
        const existing = existingParagraphs.join('\n\n');
        const protectedTokens = [...new Set(existing.match(/\[\[[^\]]+\]\]|\$[^$\n]+\$/gu) ?? [])];
        const factSummary = (paperContent.quality?.results ?? [])
          .slice(0, 8)
          .map(
            r =>
              `- ${r.title}（n=${r.n}，主要指标为 ${r.metrics
                .slice(0, 3)
                .map(m => `${m.label}=${m.value}`)
                .join('，') || r.method}）`,
          )
          .join('\n');
        const promptLines = [
          `你正在协助修订市场调查实证报告“${paperContent.title}”中的章节“${targetSec.title}”。`,
          existing
            ? `以下是当前章节待修订的正文草稿。\n${existing}`
            : '当前章节尚无正文，请根据研究课题与已登记结果起草 2–3 段严谨学术实证正文。',
          factSummary ? `以下为本项目已登记的统计结果，请严格核对且不得编造未登记数字。\n${factSummary}` : '',
          protectedTokens.length
            ? `请在修订后的正文中原样保留以下全部行内公式与引用标记，一个都不能少。\n${protectedTokens.join('  ')}`
            : '',
          instruction ||
            '请采用严谨计量实证学术句式理顺论证，去除“综上所述、值得注意的是、赋能、抓手”等套话，禁止出现把方法名或指标名放在句首加冒号作词典式解释的写法，须将方法与指标自然融入连贯段落，严禁输出标题符号、列表符号、方头括号或直角引号，只输出纯正文自然段（段与段之间空一行）。',
        ].filter(Boolean);
        const { sendBrainTurn } = await loadShellChatExecutors();
        const res = await sendBrainTurn({
          message: promptLines.join('\n\n'),
          history: [],
          context: chatContext(panel, light, traces, held),
          step: 1,
          custom: customBrain ?? undefined,
          noTools: true,
        });
        const cleaned = res.reply
          .replace(/^```[\s\S]*?\n|```$/gmu, '')
          .split(/\r?\n\s*\r?\n|\r?\n/)
          .map(line => line.replace(/^#{1,6}\s+/u, '').trim())
          .filter(line => line.length > 0 && !/^\u3010教学模拟数据|^注[：:]/u.test(line))
          .slice(0, 12);
        if (!cleaned.length) throw new Error('模型未返回有效段落，请重试。');
        return { paragraphs: cleaned };
      },
      onApply: (targetSec, paragraphs) => {
        try {
          const existingParagraphs = revisionProse(targetSec);
          let nextReportContent: EditorContent;
          if (existingParagraphs.length > 0) {
            const scope = readReportScope();
            const snapshot = { content: paperContent, version: 0, inputVersion: 'local' };
            const basis = JSON.stringify({
              title: paperContent.title,
              subtitle: paperContent.subtitle,
              quality: paperContent.quality ?? null,
              references: paperContent.references ?? null,
              design: design ?? null,
            });
            if (!loadedSectionRevisionMod) {
              throw new Error('修订校验模块正在准备，请稍后重试。');
            }
            nextReportContent = loadedSectionRevisionMod.applySectionRevision(snapshot, design ?? null, scope, {
              id: `local-${crypto.randomUUID()}`,
              anchor: {
                scope,
                editorVersion: 0,
                inputVersion: 'local',
                sectionId: targetSec.id,
                section: JSON.stringify(targetSec),
                basis,
              },
              paragraphs,
            });
          } else {
            nextReportContent = {
              ...paperContent,
              report: paperContent.report.map(s =>
                s.id === targetSec.id ? { ...s, body: paragraphs.join('\n') } : s,
              ),
            };
          }
          commitStudioReport(nextReportContent, `已完成章节“${targetSec.title}”的修订润色。`);
          return { ok: true as const };
        } catch (err) {
          return {
            ok: false as const,
            reason: err instanceof Error ? err.message : '本节修订校验未通过，请在编辑器中人工修改。',
          };
        }
      },
    };
  }, [
    authenticated,
    commitStudioReport,
    customBrain,
    design,
    effectiveBrain,
    held,
    light,
    panel,
    paperContent,
    readReportScope,
    reportService,
    traces,
    visibleCandidateExists,
  ]);

  return (
    <ReportInspector
      content={paperContent}
      picked={pickedSection}
      benchmark={paperBenchmark}
      advisors={
        advisorsMod
          ? advisorsMod.ADVISORS.filter(a => hired.includes(a.id)).map(a =>
              advisorsMod.advisorReading(a, paperBenchmark),
            )
          : []
      }
      onSay={sayFromTool}
      onDraftSection={sec => sayFromTool(`起草“${sec}”`)}
      onEdit={handlePaperEdit}
      onAdvisors={() => setStage('advisors')}
      localBrainRevision={localBrainRevision}
      onJumpToIssue={sectionId => {
        if (stage !== 'paper') {
          setStage('paper');
          requestAnimationFrame(() => pickSection(sectionId));
        } else {
          pickSection(sectionId);
        }
      }}
      revision={revisionProps ? <SectionRevision {...revisionProps} content={paperContent} /> : null}
    />
  );
}

export function AgentOutputPanelMount({
  output,
  report,
  showCode,
  onClose,
  onOpenAnalysis,
  onSay,
}: {
  output: ResultSnapshot;
  report: EditorContent | null;
  showCode: boolean;
  onClose: () => void;
  onOpenAnalysis: () => void;
  onSay: (text: string) => void;
}) {
  return (
    <OutputPanel
      key={output.id}
      result={output}
      showCode={showCode}
      onClose={onClose}
      onOpenAnalysis={onOpenAnalysis}
      onSay={onSay}
      figure={report ? findReportFigure(report, output) : null}
      visualStyle={report?.visualStyle}
    />
  );
}

export function AgentPanelBodyExtras({
  researchStage,
  panel,
  projectLabel,
  projectId,
  paperTitle,
  authenticated,
  csrfToken,
  design,
  dataset,
  light,
  deferredView,
  tracesCount,
  go,
  sendFromDock,
  launchSiliconTheater,
  commitAutonomousRun,
  saveStudioSvgArtifact,
  openReviewStage,
  setStage,
}: {
  researchStage: string | null;
  panel: RoomId | null;
  projectLabel: string | undefined;
  projectId: string | null;
  paperTitle: string;
  authenticated: boolean;
  csrfToken: string | null;
  design: Questionnaire | null;
  dataset: ReportRunSource['dataset'];
  light: Illumination;
  deferredView: Parameters<typeof import('./Lobby').default>[0]['view'];
  tracesCount: number;
  go: (id: RoomId) => void;
  sendFromDock: (text: string) => void;
  launchSiliconTheater: (opts?: { design?: Questionnaire | null }) => void;
  commitAutonomousRun: Parameters<typeof import('./AutonomousAgentTheater').default>[0]['onCommitRun'];
  saveStudioSvgArtifact: (title: string, svg: string) => void;
  openReviewStage: () => void;
  setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
}) {
  return (
    <>
      {researchStage === 'collection' && (
        <section className={styles.routeLanding} aria-label="调查收集安排">
          <h3>{projectLabel || '准备发布问卷'}</h3>
          <p>{projectId ? '在项目里选择已保存的问卷版本，创建发布链接并查看回收进度。' : '先选择有已保存问卷的团队项目。'}</p>
          <a href={projectId ? '/projects/' + encodeURIComponent(projectId) + '#collection' : '/projects'}>
            {projectId ? '打开发布与回收' : '前往团队项目'} <span aria-hidden="true">↗</span>
          </a>
        </section>
      )}
      {researchStage === 'pilot' && (
        <section className={styles.routeLanding} aria-label="预测试入口">
          <h3>试答与访谈推演</h3>
          <p>用当前问卷检查题目理解、选项覆盖和跳题，再记录修订。</p>
          <button type="button" onClick={() => launchSiliconTheater({ design })}>
            打开硅基推演 <span aria-hidden="true">↗</span>
          </button>
        </section>
      )}
      {researchStage === 'review' && (
        <div className={styles.routeSecondary}>
          <button type="button" onClick={() => go('preflight')}>
            检查提交文件与匿名信息 ↗
          </button>
        </div>
      )}
      {(researchStage === 'analysis' || researchStage === 'quality' || researchStage === 'findings') && (
        <AutonomousAgentTheater
          projectId={projectId}
          projectTitle={projectLabel || paperTitle}
          authenticated={authenticated}
          csrfToken={csrfToken}
          design={design}
          dataset={dataset}
          onCommitRun={commitAutonomousRun}
          onSavePlotArtifact={saveStudioSvgArtifact}
          onJumpReview={openReviewStage}
          onJumpPaper={() => setStage('paper')}
        />
      )}
      {panel === 'overview' && (
        <Lobby light={light} view={deferredView} traces={tracesCount} onOpen={go} onSay={sendFromDock} headingRef={null} />
      )}
    </>
  );
}

export function AgentTheaterOverlay({
  theaterConfig,
  setTheaterConfig,
  theaterTopicDesign,
  design,
  projectId,
  effectiveBrainAvailable,
  paperContent,
  ensureTheaterTopicDesign,
  closeSiliconTheater,
  sendSiliconToAnalysis,
  commitStudioReport,
  pickSection,
}: {
  theaterConfig: SiliconTheaterModalConfig;
  setTheaterConfig: Dispatch<SetStateAction<SiliconTheaterModalConfig>>;
  theaterTopicDesign: { topic: string; design: Questionnaire } | null;
  design: Questionnaire | null;
  projectId: string | null;
  effectiveBrainAvailable: boolean;
  paperContent: EditorContent;
  ensureTheaterTopicDesign: (topic: string) => void;
  closeSiliconTheater: () => void;
  sendSiliconToAnalysis: (handoff: DatasetHandoff) => void;
  commitStudioReport: (next: EditorContent, message: string, nextDesign?: Questionnaire | null) => void;
  pickSection: (sectionId: string) => void;
}) {
  const [siliconRuntime, setSiliconRuntime] = useState<SiliconRuntimeBundle | null>(() => cachedSiliconRuntime);
  useEffect(() => {
    if (siliconRuntime) return;
    let alive = true;
    void loadSiliconRuntime().then(loaded => {
      if (alive) setSiliconRuntime(loaded);
    });
    return () => {
      alive = false;
    };
  }, [siliconRuntime]);

  const liveTheaterBundle = useMemo(() => {
    if (!theaterConfig.open || !siliconRuntime) return null;
    const trimmedTopic = theaterConfig.topic.trim();
    const resolvedTopicDesign =
      trimmedTopic && theaterTopicDesign?.topic === trimmedTopic ? theaterTopicDesign.design : null;
    if (!theaterConfig.customDesign && !design && trimmedTopic && !resolvedTopicDesign) {
      return null;
    }
    const activeDesign =
      theaterConfig.customDesign ??
      design ??
      resolvedTopicDesign ??
      siliconRuntime.siliconExampleQuestionnaire();
    const sourceLabel = theaterConfig.customDesign
      ? '工坊定制问卷'
      : design
        ? '当前项目问卷'
        : trimmedTopic
          ? '按课题自动构念'
          : '内置示例问卷';
    const attrs =
      siliconRuntime.PANEL_TEMPLATES[theaterConfig.templateKey]?.attributes ??
      siliconRuntime.PANEL_TEMPLATES.residents.attributes;
    const panel = siliconRuntime.generatePanel({
      attributes: attrs,
      size: theaterConfig.size,
      allocation: 'quota',
      seed: theaterConfig.seed,
      background: activeDesign.population || theaterConfig.topic || '分层硅基预测试受访人群',
    });
    const runSettings = {
      engine: 'demo' as const,
      memory: 'carry' as const,
      shuffleOptions: false,
      scenarios: [siliconRuntime.NO_SCENARIO],
      models: [],
    };
    const run = siliconRuntime.demoRun(activeDesign, attrs, panel, runSettings);
    return { design: activeDesign, sourceLabel, attrs, panel, runSettings, run };
  }, [theaterConfig, design, theaterTopicDesign, siliconRuntime]);

  return (
    <AgentSiliconTheaterModal
      theaterConfig={theaterConfig}
      setTheaterConfig={setTheaterConfig}
      liveTheaterBundle={liveTheaterBundle}
      design={design}
      projectId={projectId}
      effectiveBrainAvailable={effectiveBrainAvailable}
      ensureTheaterTopicDesign={ensureTheaterTopicDesign}
      closeSiliconTheater={closeSiliconTheater}
      onSendDatasetToAnalysis={(handoff: DatasetHandoff, responseCount: number) => {
        sendSiliconToAnalysis(handoff);
        closeSiliconTheater();
        threads.append([
          {
            ...stamp(),
            role: 'agent',
            turn: {
              lines: [
                [
                  span('已将硅基预测试数据集 '),
                  span(`“${handoff.name}”`, 'strong'),
                  span(`（${responseCount} 条硅基模拟作答，含“硅基模拟”溯源列）导入右侧“数据分析”面板。`),
                ],
                [span('可直接在右侧运行卡方/信效度/回归，或在对话中生成可编辑三线表与矢量图。', 'dim')],
              ],
              chips: [
                { label: '打开图表工坊', action: { type: 'say', text: '打开图表工坊' }, primary: true },
                { label: '定位数据分析', action: { type: 'open', room: 'analysis' } },
              ],
            },
          },
        ]);
      }}
      onApplyTheaterReport={(bp: AtypicaFlowBlueprint, activeDesign: Questionnaire) => {
        const summaryBlock = [
          `本研究组织 ${bp.enrichedPersonas.length} 位分层硅基受访者开展问卷预测试推演，共识别出 ${bp.report.metrics.blockers} 项阻断问题与 ${bp.report.metrics.warnings} 项预警提示（模拟作答仅用于题干质控），据此梳理了以下修订要点。`,
          ...bp.report.actionChecklist,
          bp.discussionSummary ? `焦点小组讨论进一步反映，${bp.discussionSummary}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        const targetSec =
          paperContent.report.find(sec => sec.id === 'design.questionnaire') ??
          paperContent.report.find(sec => /调查方案|问卷/u.test(sec.title)) ??
          paperContent.report[2] ??
          paperContent.report[1] ??
          paperContent.report[0];
        const targetSecId = targetSec?.id;
        const nextReport = paperContent.report.map(sec =>
          sec.id === targetSecId
            ? {
                ...sec,
                body: sec.body.trim() ? `${sec.body.trim()}\n\n${summaryBlock}` : summaryBlock,
              }
            : sec,
        );
        commitStudioReport(
          { ...paperContent, report: nextReport },
          '已将硅基预测试洞察与焦点小组结论写入报告，并切至成文视图。',
          activeDesign,
        );
        closeSiliconTheater();
        if (targetSecId) requestAnimationFrame(() => pickSection(targetSecId));
        threads.append([
          {
            ...stamp(),
            role: 'agent',
            turn: {
              lines: [[span('已将预测试阻断提示与焦点小组分歧写入报告正文，并切换至报告视图。')]],
              chips: [
                {
                  label: '按预测试发现精修问卷',
                  action: {
                    type: 'say',
                    text: `请结合刚才 ${bp.enrichedPersonas.length} 位硅基受访者的预测试阻断（${bp.report.metrics.blockers}项）和焦点小组意见，优化“${activeDesign.title}”的题干与选项设计。`,
                  },
                  primary: true,
                },
                { label: '打开撰稿工坊', action: { type: 'say', text: '打开撰稿工坊' } },
              ],
            },
          },
        ]);
      }}
    />
  );
}

export async function dispatchDirectChatToolIntent(params: {
  user: Message;
  directIntent: DirectChatToolIntent;
  report: EditorContent | null;
  blankReport: EditorContent;
  reportSource: ReportRunSource;
  design: Questionnaire | null;
  accountState: 'loading' | 'guest' | 'ready';
  projects: readonly { id: string; title: string }[] | undefined;
  activeProjectId: string | null;
  activeCsrf: string | undefined;
  activeOwner: string | null;
  activeEpoch: number;
  stillSameAccount: (owner: string, epoch: number) => boolean;
  readLatestProjectId: () => string | null;
  saveArtifact: (title: string, svg: string) => void;
  replaceMessage: (id: string, turn: AgentTurn) => void;
}): Promise<boolean> {
  const {
    user,
    directIntent,
    report,
    blankReport,
    reportSource,
    design,
    accountState,
    projects,
    activeProjectId,
    activeCsrf,
    activeOwner,
    activeEpoch,
    stillSameAccount,
    readLatestProjectId,
    saveArtifact,
    replaceMessage,
  } = params;

  const execMod = await loadShellChatExecutors();

  if (directIntent.kind === 'audit_report_readiness') {
    const auditReport = reportSource.report ?? report ?? blankReport;
    const auditDesign = reportSource.design ?? design ?? null;
    const waiting: Message = {
      ...stamp(),
      role: 'agent',
      turn: { lines: [[span('正在执行交稿前合规与证据完整性核查…', 'dim')]] },
    };
    threads.append([user, waiting]);
    const activeThreadId = threads.view(activeOwner).active;
    try {
      const outcome = await execMod.executeChatPreSubmissionAudit(auditReport, auditDesign);
      if (
        (activeOwner && !stillSameAccount(activeOwner, activeEpoch)) ||
        threads.view(activeOwner).active !== activeThreadId
      ) {
        return true;
      }
      replaceMessage(waiting.id, {
        lines: outcome.replyLinesList,
        ...(outcome.cards.length ? { cards: outcome.cards } : {}),
        ...(outcome.chips.length ? { chips: outcome.chips } : {}),
      });
    } catch (err) {
      if (
        (activeOwner && !stillSameAccount(activeOwner, activeEpoch)) ||
        threads.view(activeOwner).active !== activeThreadId
      ) {
        return true;
      }
      const errMsg = err instanceof Error ? err.message : '合规核查暂时未能完成，请稍后重试。';
      replaceMessage(waiting.id, {
        lines: [[span(`合规核查暂时未能完成（${errMsg}）。`, 'error')]],
      });
    }
    return true;
  }

  const isCloudProject = accountState === 'ready' && Boolean(activeProjectId && !/^(?:local|demo)/i.test(activeProjectId));
  if (!isCloudProject || !activeProjectId) {
    return false;
  }

  const waitText =
    directIntent.kind === 'verify_citation'
      ? '正在检索文献核验库核查该文献元数据…'
      : directIntent.kind === 'lookup_county'
        ? '正在检索区县风物与行政区划名录…'
        : directIntent.kind === 'recall_memory'
          ? '正在读取本项目已积累的研究记忆…'
          : directIntent.kind === 'run_stat_preset'
            ? '正在执行专项稳健统计检验并核验数据…'
            : directIntent.kind === 'run_autonomous_audit'
              ? '正在自动核查数据质量、统计风险与核心结论…'
              : directIntent.kind === 'compose_grounded_abstract'
                ? '正在汇总已核验结果与文献整理执行摘要草稿…'
                : '正在为您生成高清矢量统计配图…';

  const waiting: Message = { ...stamp(), role: 'agent', turn: { lines: [[span(waitText, 'dim')]] } };
  threads.append([user, waiting]);
  const availResults = reportSource.report?.quality?.results ?? report?.quality?.results ?? [];
  const ac = new AbortController();

  try {
    const outcome =
      directIntent.kind === 'verify_citation'
        ? await execMod.executeChatCitationLookup({
            projectId: activeProjectId,
            csrfToken: activeCsrf,
            signal: ac.signal,
            rawDoi: directIntent.doi,
            rawQuery: directIntent.query,
          })
        : directIntent.kind === 'lookup_county'
          ? await execMod.executeChatCountyLookup({
              projectId: activeProjectId,
              signal: ac.signal,
              query: directIntent.query,
            })
          : directIntent.kind === 'recall_memory'
            ? await execMod.executeChatMemoryRecall({
                projectId: activeProjectId,
                signal: ac.signal,
              })
            : directIntent.kind === 'run_stat_preset'
              ? await execMod.executeChatStatPreset({
                  projectId: activeProjectId,
                  csrfToken: activeCsrf,
                  signal: ac.signal,
                  presetId: directIntent.presetId,
                  design: reportSource.design ?? design ?? null,
                  dataset: reportSource.dataset ?? null,
                  saveArtifact,
                })
              : directIntent.kind === 'run_autonomous_audit'
                ? await execMod.executeChatAutonomousAudit({
                    projectId: activeProjectId,
                    csrfToken: activeCsrf,
                    signal: ac.signal,
                    design: reportSource.design ?? design ?? null,
                    dataset: reportSource.dataset ?? null,
                    forceFresh: directIntent.forceFresh,
                  })
                : directIntent.kind === 'compose_grounded_abstract'
                  ? await execMod.executeChatGroundedAbstract({
                      projectId: activeProjectId,
                      signal: ac.signal,
                      projectTitle:
                        projects?.find(p => p.id === activeProjectId)?.title ||
                        reportSource.report?.title ||
                        report?.title ||
                        design?.title,
                      report: reportSource.report ?? report ?? null,
                      design: reportSource.design ?? design ?? null,
                      dataset: reportSource.dataset ?? null,
                    })
                  : await execMod.executeChatSandboxPlot({
                      projectId: activeProjectId,
                      csrfToken: activeCsrf,
                      signal: ac.signal,
                      availableResults: availResults,
                      targetHint: directIntent.targetHint,
                      chartKind: directIntent.chartKind,
                      saveArtifact,
                    });

    if (!activeOwner || !stillSameAccount(activeOwner, activeEpoch) || readLatestProjectId() !== activeProjectId) {
      return true;
    }
    replaceMessage(waiting.id, {
      lines: outcome.replyLinesList,
      ...(outcome.cards.length ? { cards: outcome.cards } : {}),
      ...(outcome.chips.length ? { chips: outcome.chips } : {}),
    });
  } catch (err) {
    if (!activeOwner || !stillSameAccount(activeOwner, activeEpoch) || readLatestProjectId() !== activeProjectId) {
      return true;
    }
    const errMsg = err instanceof Error ? err.message : '操作执行失败，请稍后重试。';
    replaceMessage(waiting.id, {
      lines: [[span(`未能完成该项处理（${errMsg}）。`, 'error')]],
    });
  }
  return true;
}

export type ReportCandidateRecord = {
  runId: string;
  scope: string;
  threadId: string | null;
  sourceKey: string;
  source: ReportRunSource;
  mode: ProjectResearchMode;
  before: EditorContent;
  preview: EditorContent;
  pack?: FullReportPack;
  result?: FullReportGenerationResult;
  pending: boolean;
  failed?: string;
  receipts: { id: string; nodeId: string; status: string }[];
};

export function AgentPaperStageMount({
  paperRef,
  onPauseAutoFollow,
  paperContent,
  pickedSection,
  onPickSection,
  onInsertIntoSection,
  onEditPaper,
  onStartFullReport,
  onInstantForge,
  visibleCandidate,
  candidateConflict,
  candidateChanges,
  lockedSectionIds,
  setLockedSections,
  onStopReportRun,
  setCandidate,
  readReportScope,
  setReportWriting,
  setReviewNotice,
  readCurrentReportSource,
  blankReport,
  applyCandidate,
  choreo,
  reportService,
  sendToReport,
  onOpenPreflightPanel,
  reportVersions,
  owner,
  identityEpoch,
  projectId,
  restoreReportVersion,
  versionsDisabled,
  steeringNotesCount,
  quickSteeringDraft,
  setQuickSteeringDraft,
  addSteeringNote,
  setSideOpen,
  activeStudio,
  setActiveStudio,
  qaHighlightTerms,
  setQaHighlightTerms,
  watermarkEnabled,
  setWatermarkEnabled,
  reviewNotice,
  liveWriting,
  onToggleAutoFollow,
  docFormat,
  onChangeDocFormat,
  signedIn,
  workflowWorkState,
  paperSectionDiffs,
  onApplyRevisionDiff,
  onKeepRevisionDiff,
  annotations,
  setAnnotations,
  rewriteSectionWithIdea,
  email,
}: {
  paperRef: RefObject<HTMLDivElement | null>;
  onPauseAutoFollow: () => void;
  paperContent: EditorContent;
  pickedSection: string | null;
  onPickSection: (sectionId: string) => void;
  onInsertIntoSection: (items: InsertItem[]) => void;
  onEditPaper: () => void;
  onStartFullReport: (topic?: string) => void;
  onInstantForge: (topic?: string) => void;
  visibleCandidate: ReportCandidateRecord | null;
  candidateConflict: boolean;
  candidateChanges: ReturnType<typeof reportChanges>;
  lockedSectionIds: string[];
  setLockedSections: Dispatch<SetStateAction<{ runId: string; ids: string[] }>>;
  onStopReportRun: () => void;
  setCandidate: Dispatch<SetStateAction<ReportCandidateRecord | null>>;
  readReportScope: () => ReportRunScope;
  setReportWriting: (
    scope: ReportRunScope,
    update: LiveWritingStatus | null | ((previous: LiveWritingStatus) => LiveWritingStatus),
  ) => void;
  setReviewNotice: (notice: string) => void;
  readCurrentReportSource: () => ReportRunSource;
  blankReport: EditorContent;
  applyCandidate: (pack: FullReportPack, expected: ReportRunSource) => 'applied' | 'conflict' | 'storage_failed';
  choreo: ChoreoController;
  reportService: Service | null;
  sendToReport: (payload: {
    id: string;
    node: string;
    source: string;
    items: InsertItem[];
    sectionId?: string;
  }) => void;
  onOpenPreflightPanel: () => void;
  reportVersions: readonly { savedAt: string; content: EditorContent }[];
  owner: string | null;
  identityEpoch: number;
  projectId: string | null;
  restoreReportVersion: (
    content: EditorContent,
    expected: ReportRunSource,
  ) => 'applied' | 'conflict' | 'storage_failed';
  versionsDisabled: boolean;
  steeringNotesCount: number;
  quickSteeringDraft: string;
  setQuickSteeringDraft: (draft: string) => void;
  addSteeringNote: (note: string) => void;
  setSideOpen: (open: boolean) => void;
  activeStudio: StudioTabId | null;
  setActiveStudio: (tab: StudioTabId | null) => void;
  qaHighlightTerms: string[];
  setQaHighlightTerms: Dispatch<SetStateAction<string[]>>;
  watermarkEnabled: boolean;
  setWatermarkEnabled: Dispatch<SetStateAction<boolean>>;
  reviewNotice: string;
  liveWriting: LiveWritingStatus | null;
  onToggleAutoFollow: () => void;
  docFormat: DocFormatMode;
  onChangeDocFormat: (mode: DocFormatMode) => void;
  signedIn: boolean;
  workflowWorkState: ReportWorkState | null;
  paperSectionDiffs: PaperSectionDiff[];
  onApplyRevisionDiff: () => void;
  onKeepRevisionDiff: () => void;
  annotations: PaperAnnotation[];
  setAnnotations: Dispatch<SetStateAction<PaperAnnotation[]>>;
  rewriteSectionWithIdea: (sectionId: string, quote: string, idea: string) => void;
  email: string;
}) {
  const toggleSectionLock = useCallback(
    (id: string) => {
      if (!visibleCandidate) return;
      setLockedSections(previous => {
        const ids = previous.runId === visibleCandidate.runId ? previous.ids : [];
        return {
          runId: visibleCandidate.runId,
          ids: ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id],
        };
      });
    },
    [setLockedSections, visibleCandidate],
  );

  const handleSelectionAction = useCallback(
    (sel: PaperSelectionAction) => {
      if (sel.action === 'qa') {
        const tokens = sel.text
          .split(/[\s，。、；！？（）()]+/u)
          .filter(t => t.length >= 2)
          .slice(0, 6);
        setQaHighlightTerms(tokens.length ? tokens : [sel.text.slice(0, 12)]);
        setSideOpen(true);
        setActiveStudio('qa');
        onPickSection(sel.sectionId);
        return;
      }
      const isRewrite = sel.action === 'rewrite' || sel.action === 'deai';
      const idea =
        sel.action === 'deai'
          ? '清除模板套话与空泛过渡词，恢复平实严谨的实证学术语感，严格锁死原段落全部统计数字不变'
          : quickSteeringDraft.trim() ||
            (sel.action === 'rewrite' ? '增强因果分析密度与数据佐证，精简空泛套话' : '待复核论据与统计口径');
      setAnnotations(prev => [
        {
          id: `ann-${Date.now().toString(36)}`,
          sectionId: sel.sectionId,
          quote: sel.text,
          note: idea,
          status: isRewrite ? 'applied' : 'open',
        },
        ...prev.slice(0, 29),
      ]);
      setSideOpen(true);
      setActiveStudio('steering');
      if (isRewrite) {
        if (sel.action === 'rewrite') setQuickSteeringDraft('');
        rewriteSectionWithIdea(sel.sectionId, sel.text, idea);
      }
    },
    [
      onPickSection,
      quickSteeringDraft,
      rewriteSectionWithIdea,
      setActiveStudio,
      setAnnotations,
      setQaHighlightTerms,
      setQuickSteeringDraft,
      setSideOpen,
    ],
  );

  return (
    <AgentPaperStage
      paperRef={paperRef}
      onPauseAutoFollow={onPauseAutoFollow}
      paperContent={paperContent}
      pickedSection={pickedSection}
      onPickSection={onPickSection}
      onInsertIntoSection={onInsertIntoSection}
      onEditPaper={onEditPaper}
      onStartFullReport={onStartFullReport}
      onInstantForge={onInstantForge}
      visibleCandidate={visibleCandidate}
      candidateConflict={candidateConflict}
      candidateChanges={candidateChanges}
      lockedSectionIds={lockedSectionIds}
      onToggleSectionLock={toggleSectionLock}
      onCancelCandidate={onStopReportRun}
      onDiscardCandidate={() => {
        onStopReportRun();
        setCandidate(null);
        setReportWriting(readReportScope(), null);
        setReviewNotice('候选稿已丢弃，原稿保留。');
      }}
      onApplyCandidate={() => {
        if (!visibleCandidate) return;
        const result = visibleCandidate.result;
        const pack = visibleCandidate.pack;
        const scope = readReportScope();
        if (
          !scope.owner ||
          visibleCandidate.scope !== `${scope.owner}:${scope.epoch}:${scope.project ?? 'local'}` ||
          visibleCandidate.threadId !== scope.thread
        ) {
          setReviewNotice('登录、项目或对话已变化，请重新核对候选稿。');
          return;
        }
        const currentSource = readCurrentReportSource();
        if (
          !result ||
          !pack ||
          visibleCandidate.failed ||
          !canAcceptReportCandidate({
            sourceKey: visibleCandidate.sourceKey,
            currentSource,
            status: result.quality.status,
            pending: visibleCandidate.pending,
          })
        ) {
          setReviewNotice('原稿或资料已变化，当前候选稿不能采纳。请重新核对输入。');
          return;
        }
        const merged = mergeReportCandidate(currentSource.report ?? blankReport, pack.report, lockedSectionIds);
        const outcome = applyCandidate({ ...pack, report: merged }, visibleCandidate.source);
        if (outcome === 'applied') {
          choreo.stop();
          setCandidate(null);
          setReportWriting(scope, null);
          setReviewNotice('已采纳所选变更，采纳前的原稿可从最近版本中恢复。');
        } else {
          setReviewNotice(
            outcome === 'conflict' ? '原稿或研究资料已修改，没有覆盖当前版本。' : '无法保存原稿快照，本次没有采纳。请检查浏览器可用存储。',
          );
        }
      }}
      fullReportSummary={
        visibleCandidate
          ? {
              used: true,
              modelLabel: reportService ? `${reportService.label}（${reportService.model}）` : null,
              sectionCount: visibleCandidate.receipts.length || visibleCandidate.preview.report.length,
              note: `当前采用${REPORT_MODES_LABEL[visibleCandidate.mode]}口径，共记录回执 ${visibleCandidate.receipts.length} 条`,
            }
          : null
      }
      onWriteAiAppendix={lines => {
        if (visibleCandidate && !visibleCandidate.pending && !visibleCandidate.failed) {
          const candidateRunId = visibleCandidate.runId;
          const candidatePreview = visibleCandidate.preview;
          void loadReportAppendices().then(({ writeAppendix }) => {
            const updated = writeAppendix(candidatePreview, 'appendix.ai', lines).content;
            setCandidate(prev =>
              prev && prev.runId === candidateRunId
                ? {
                    ...prev,
                    preview: updated,
                    ...(prev.pack ? { pack: { ...prev.pack, report: updated } } : {}),
                    ...(prev.result
                      ? {
                          result: {
                            ...prev.result,
                            report: updated,
                            ...(prev.result.pack ? { pack: { ...prev.result.pack, report: updated } } : {}),
                          },
                        }
                      : {}),
                  }
                : prev,
            );
            setReviewNotice('已将《AI 工具使用情况说明》写入当前候选稿附录，点击“采纳候选稿”后将一并保存。');
          });
          return;
        }
        sendToReport({
          id: crypto.randomUUID(),
          node: 'appendix.ai',
          source: 'AI 使用说明',
          items: lines.map(text => ({ kind: 'paragraph', text })),
        });
      }}
      onOpenPreflightPanel={onOpenPreflightPanel}
      versions={reportVersions.slice(0, 3).map((version, index) => ({
        key: `${version.savedAt}-${index}`,
        title: version.content.title,
        savedAt: version.savedAt,
        sectionCount: version.content.report.length,
        onRestore: () => {
          const scope = readReportScope();
          if (scope.owner !== owner || scope.epoch !== identityEpoch || scope.project !== projectId) {
            setReviewNotice('登录或项目已变化，请重新核对版本。');
            return;
          }
          const outcome = restoreReportVersion(version.content, readCurrentReportSource());
          if (outcome === 'applied') {
            choreo.stop();
            setCandidate(null);
            setReviewNotice('已恢复所选原稿版本，恢复前的版本也已保留。');
          } else {
            setReviewNotice(
              outcome === 'conflict' ? '原稿正在更新，请等待资料载入完成后再恢复。' : '无法保存版本，当前原稿未被替换。',
            );
          }
        },
      }))}
      versionsDisabled={versionsDisabled}
      steeringControls={{
        notesCount: steeringNotesCount,
        quickDraft: quickSteeringDraft,
        onQuickDraftChange: setQuickSteeringDraft,
        onSubmitNote: openStudio => {
          addSteeringNote(quickSteeringDraft);
          setQuickSteeringDraft('');
          if (openStudio) {
            setSideOpen(true);
            setActiveStudio('steering');
          }
        },
        qaActive: activeStudio === 'qa',
        qaCount: qaHighlightTerms.length,
        onToggleQa: () => {
          setSideOpen(true);
          setActiveStudio(activeStudio === 'qa' ? null : 'qa');
        },
        watermarkEnabled,
        onToggleWatermark: () => setWatermarkEnabled(v => !v),
      }}
      reviewNotice={reviewNotice}
      choreo={choreo}
      liveWriting={liveWriting}
      onToggleAutoFollow={onToggleAutoFollow}
      docFormat={docFormat}
      onChangeDocFormat={onChangeDocFormat}
      projectId={projectId}
      signedIn={signedIn}
      workflowWorkState={workflowWorkState}
      paperSectionDiffs={paperSectionDiffs}
      onApplyRevisionDiff={onApplyRevisionDiff}
      onKeepRevisionDiff={onKeepRevisionDiff}
      qaHighlightTerms={qaHighlightTerms}
      annotations={annotations}
      onSelectionAction={handleSelectionAction}
      onHumanizeSection={(sectionId, quote, hitLabels) => {
        rewriteSectionWithIdea(
          sectionId,
          quote,
          `清除${hitLabels}等模板套话，按国奖实证学术语感重写，严格锁死全部样本量与统计数字不变`,
        );
      }}
      watermarkText={watermarkEnabled ? `证见 EVI-X · ${email || '内部审阅副本'} · 防未授权摘抄与外传` : null}
    />
  );
}

export default AgentEmptyWorkbench;
