/**
 * Deferred cold-path bridge for `AgentShell.tsx` (`/agent`).
 * Keeps `report-blueprint.ts`, `questionnaire.ts`, `report-eval-lite.ts`, `chat.ts`,
 * `report-numbering.ts`, `router-exec.ts`, `report-work.ts`, `glyphs.ts`, `threads.ts`,
 * `model-routing.ts`, `rooms.ts`, `research-stages.ts`, `research-navigation.ts`, and
 * `code-view.ts` out of `/agent`'s synchronous initial bundle while warming after first paint.
 */

import type { Service } from '@evix/shared';
import { HostedApiError, errorMessage } from '../../components/hosted/api-client.ts';
import type { JourneyModelRoute } from '../../components/agent/ResearchJourney.tsx';
import { stamp, threads, type Message } from '../../components/agent/threads.ts';
import type {
  CoverFrameFamilyId,
  LockedCoverFrameDesignSystem,
} from '../cover-frame-design-system.ts';
import type {
  AnySignatureModelResult,
  SignatureModelId as DomainSignatureModelKey,
  SignatureSnapshotBuildOptions,
} from '../domain-signature-models.ts';
import type { EditorContent } from '../editor-model.ts';
import type { FigureInk } from '../figure-palette.ts';
import type { KnowledgeSearchHit } from '../knowledge/types.ts';
import type { Questionnaire } from '../questionnaire.ts';
import type { RamSemSpec } from '../ram-sem-figure.ts';
import { blueprintNode } from '../report-blueprint.ts';
import type { InsertItem } from '../report-insert.ts';
import type { ResultSnapshot } from '../research-quality.ts';
import type { ApplyReportCandidateFn } from './agent-shell-deferred.ts';
import type { AutonomousRunView } from './autonomous-agent.ts';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from './brain-client.ts';
import { CHAT_ERRORS, isDefiniteChatRejection, usageText, type TokenUsage } from './chat.ts';
import type { DraftReceipt, Fact } from './draft-lite.ts';
import type { FigureChange, FigureRequest } from './figure-tweak.ts';
import type { StudioPublicationIdentity, WorkspaceIdentity } from './integration-safety.ts';
import { resolveStageModelRoute, type StageModelPreferences } from './model-routing.ts';
import type { ReportRunSource } from './report-run.ts';
import { MODEL_CALL_IDS, type ModelCallId } from './research-stages.ts';
import type { AgentAction, AgentTurn, Line, Mark, Routed, Span } from './router.ts';
import type { SiliconTemplateKey } from './studios-topic-seed.ts';
import type {
  CompiledChapterTopology,
  CompiledPolymorphicQuestionnaire,
  StudyPlanDSL,
  StudyTopicInput,
} from './study-plan-dsl.ts';

export {
  EMPTY_BENCHMARK_RESULT,
  METHOD_LABELS,
  illuminateLite,
  reportPlanLite,
  reportWritten,
  resultPlacedLite,
  roomLight,
  suggestedNode,
  traceExhibitsLite,
} from './report-eval-lite.ts';

export {
  BLUEPRINT,
  blueprintNode,
} from '../report-blueprint.ts';

export {
  CHAT_ERRORS,
  HISTORY_LIMIT,
  MAX_STEPS,
  TEXT_LIMIT,
  chatContext,
  chatHistory,
  isDefiniteChatRejection,
  isResultTool,
  replyLines,
  spanText,
  turnText,
  usageText,
} from './chat.ts';

export {
  standingFindings,
} from './router-exec.ts';

export {
  eligibleModelServices,
  getServerStageModelPreferences,
  getStageModelPreferences,
  matchesModelConsent,
  resolveStageModelRoute,
  setDefaultModelPreference,
  setStageModelPreference,
  subscribeModelPreferences,
} from './model-routing.ts';

export {
  stamp,
  threads,
  tidyTitle,
} from '../../components/agent/threads.ts';

export {
  CLOUD_PROJECT_CLAIM_SCHEMA,
  LOCAL_AUTONOMOUS_GATEWAY_ENDPOINT,
  LOOPBACK_HOSTNAMES,
  canonicalClaimJson,
  claimGuestDraftIntoCloudProject,
  deriveClaimIdempotencyKey,
  hasClaimableGuestDraft,
  isClaimableQuestionnaire,
  isClaimableReport,
  isLoopbackHostname,
  isRealCloudProjectId,
  resolveAutonomousDispatchTarget,
  summarizeGuestDraftForClaim,
  type AutonomousDispatchMode,
  type AutonomousDispatchReasonCode,
  type AutonomousDispatchTarget,
  type AutonomousDispatchTargetInput,
  type ClaimGuestDraftParams,
  type ClaimGuestDraftResult,
  type CloudClaimMutateFn,
  type GuestDraftSummary,
} from './cloud-project-claim.ts';

type FigureTweakApi = {
  parseFigureRequest: (text: string) => FigureRequest | null;
  applyFigureChange: (content: EditorContent, resultId: string, change: FigureChange) => { content: EditorContent; changes: string[] };
};

export type HeavyLookupOrRecommendRouted = Extract<Routed, { lookupCounty: unknown } | { recommendResource: unknown }>;

const mkSpan = (text: string, mark?: Mark): Span => (mark ? { text, mark } : { text });

export function executeShellFigureRestyle(
  mod: FigureTweakApi,
  text: string,
  snap: {
    outputId: string | null;
    liveReport: EditorContent | null;
    mountEditor: () => void;
    tweakFigure: (payload: { id: string; resultId: string; change: FigureChange }) => void;
  },
  appendMessages: (turn: AgentTurn) => void,
): boolean {
  const { outputId, liveReport, tweakFigure, mountEditor } = snap;
  const result = outputId && liveReport ? liveReport.quality?.results.find(r => r.id === outputId) : undefined;
  const request = result ? mod.parseFigureRequest(text) : null;
  if (!result || !liveReport || !request) return false;
  const lines: Line[] = [];
  let changed = false;
  if (Object.keys(request.change).length) {
    try {
      const preview = mod.applyFigureChange(liveReport, result.id, request.change);
      if (preview.changes.length) {
        mountEditor();
        tweakFigure({ id: crypto.randomUUID(), resultId: result.id, change: request.change });
        lines.push(
          [mkSpan('已调整“'), mkSpan(result.title, 'strong'), mkSpan('”的图表样式。')],
          ...preview.changes.map((c): Line => [mkSpan('· ', 'dim'), mkSpan(c, 'teal')]),
        );
        changed = true;
      } else {
        lines.push([mkSpan('图已经是这样了，没有改动。', 'dim')]);
      }
    } catch (error) {
      lines.push([mkSpan('未能调整图表样式，', 'error'), mkSpan((error as Error).message)]);
    }
  }
  for (const note of request.unsupported) lines.push([mkSpan(note, 'dim')]);
  if (changed) lines.push([mkSpan('◆ ', 'cyan'), mkSpan('改动写进了报告，在“报告与 PPT”里可以撤销。', 'dim')]);
  appendMessages({ lines });
  return true;
}

export function buildJourneyModelRoutes(
  services: readonly Service[],
  stagePreferences: StageModelPreferences,
): Partial<Record<ModelCallId, JourneyModelRoute>> {
  return Object.fromEntries(
    MODEL_CALL_IDS.map(call => {
      const selected = resolveStageModelRoute(call, services, stagePreferences);
      const source: JourneyModelRoute['source'] =
        selected.reason === 'stale_selection' || selected.reason === 'no_eligible' || selected.reason === 'unselected'
          ? selected.reason
          : selected.selectionSource === 'step'
            ? 'step'
            : selected.selectionSource === 'capability'
              ? 'task'
              : selected.selectionSource === 'default'
                ? 'default'
                : 'only_eligible';
      return [
        call,
        {
          selectedServiceId: stagePreferences.steps[call] ?? null,
          effectiveServiceId: selected.service?.id ?? null,
          source,
        },
      ];
    }),
  );
}

export function scrollPickedPaperSection(box: HTMLDivElement | null, sectionId: string): void {
  if (typeof window !== 'undefined' && window.getSelection()?.toString().trim()) return;
  const target = box?.querySelector<HTMLElement>(`[data-report-section="${CSS.escape(sectionId)}"]`);
  if (!box || !target) return;
  const bounds = box.getBoundingClientRect();
  const toolbar = box.querySelector<HTMLElement>('[data-report-toolbar]');
  const inset = Math.max(24, (toolbar?.getBoundingClientRect().bottom ?? bounds.top) - bounds.top + 16);
  box.scrollTo({
    top: Math.max(0, box.scrollTop + target.getBoundingClientRect().top - bounds.top - inset),
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  });
}

export function resolveEffectiveBrainState(
  brainStatus: BrainStatus | null,
  customBrain: CustomBrainOverride | null,
): { available: boolean; preset: BrainPresetId; provider: string; model: string; source: 'custom' | 'env' | 'offline' } {
  if (customBrain?.apiKey?.trim()) {
    const p = customBrain.preset;
    return {
      available: true,
      preset: p,
      provider: p === 'openai' ? 'OpenAI' : p === 'qwen' ? '通义千问' : 'DeepSeek',
      model: customBrain.model?.trim() || (p === 'openai' ? 'gpt-4o-mini' : p === 'qwen' ? 'qwen-plus' : 'deepseek-chat'),
      source: 'custom',
    };
  }
  if (brainStatus?.available) {
    return {
      available: true,
      preset: 'deepseek',
      provider: brainStatus.provider,
      model: customBrain?.model?.trim() || brainStatus.model,
      source: customBrain?.model?.trim() ? 'custom' : 'env',
    };
  }
  return { available: false, preset: 'deepseek', provider: '基础模式', model: '内置向导', source: 'offline' };
}

export function dedupeProjectChoices(
  projects: readonly { id: string; title: string }[],
): { id: string; label: string; rawTitle: string }[] {
  const counts = new Map<string, number>();
  for (const p of projects) {
    const key = p.title.trim();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return projects.map(p => {
    const key = p.title.trim();
    if ((counts.get(key) ?? 0) <= 1) return { id: p.id, label: p.title, rawTitle: p.title };
    const shortId = p.id.replace(/-/g, '').slice(0, 4) || p.id.slice(0, 4);
    return { id: p.id, label: `${p.title} #${shortId}`, rawTitle: p.title };
  });
}

export async function executeHeavyRoutedTurn(
  routed: HeavyLookupOrRecommendRouted,
  fallbackErrorText?: string,
): Promise<AgentTurn> {
  try {
    const { resolveHeavyRouted } = await import('./router-heavy-actions.ts');
    return await resolveHeavyRouted(routed);
  } catch (err) {
    return {
      lines: [
        [
          mkSpan(
            fallbackErrorText ??
              `资源检索暂时未能完成（${err instanceof Error ? err.message : '检索未能完成，请稍后重试。'}）。`,
            'error',
          ),
        ],
      ],
    };
  }
}

export function executeHeavyRoutedLocal(params: {
  user: Message;
  routed: HeavyLookupOrRecommendRouted;
  callOwner: string | null;
  callEpoch: number;
  activeThreadId: string | null;
  stillSameAccount: (owner: string, epoch: number) => boolean;
  replace: (messageId: string, next: AgentTurn) => void;
  perform: (action: AgentAction) => void;
}): void {
  const { user, routed, callOwner, callEpoch, activeThreadId, stillSameAccount, replace, perform } = params;
  const waitText = 'lookupCounty' in routed ? '正在检索区县风物与行政区划名录…' : '正在匹配适配当前课题的图表与研究资源…';
  const waiting: Message = { ...stamp(), role: 'agent', turn: { lines: [[mkSpan(waitText, 'dim')]] } };
  threads.append([user, waiting]);
  void executeHeavyRoutedTurn(routed).then(turnOut => {
    if (!callOwner || !stillSameAccount(callOwner, callEpoch) || threads.view(callOwner).active !== activeThreadId) return;
    replace(waiting.id, turnOut);
    if (turnOut.act) perform(turnOut.act);
  });
}

export async function executeGuestDraftGateCold(params: {
  user: Message;
  brief: string;
  provider: string;
  model: string;
  callOwner: string | null;
  callEpoch: number;
  activeThreadId: string | null;
  readLatest: () => { owner: string | null; identityEpoch: number };
}): Promise<void> {
  const mod = await import('./agent-shell-deferred.ts');
  const cur = params.readLatest();
  if (cur.owner !== params.callOwner || cur.identityEpoch !== params.callEpoch || threads.view(params.callOwner).active !== params.activeThreadId) return;
  threads.append([
    params.user,
    { ...stamp(), role: 'agent', turn: mod.buildGuestDraftGateTurn(params.brief, params.provider, params.model) },
  ]);
}

export function executeLoadBenchmarkCold(params: {
  benchmarkId: string;
  busyOrHasUserSource: boolean;
  scope: string;
  activeThread: string | null;
  readLatestScope: () => { reportScope: string; owner: string | null };
  setStagePaperAndClose: () => void;
  loadBenchmark: (id: string) => Promise<boolean>;
  onLoadedClearCandidate: () => void;
  say: (line: Line, chips?: AgentTurn['chips']) => void;
}): void {
  if (params.busyOrHasUserSource) {
    params.say([mkSpan('当前已有生成任务或用户资料。请先完成任务，或切换到空白项目再载入教学模拟。', 'dim')]);
    return;
  }
  params.setStagePaperAndClose();
  void params.loadBenchmark(params.benchmarkId).then(loaded => {
    const latestSnap = params.readLatestScope();
    if (latestSnap.reportScope !== params.scope || threads.view(latestSnap.owner).active !== params.activeThread) return;
    if (!loaded) {
      params.say([mkSpan('教学模拟未载入，当前工作区已保留。请核对资料来源。', 'dim')]);
      return;
    }
    params.onLoadedClearCandidate();
    params.say(
      [mkSpan('已载入明确标注的教学模拟研究。模拟结果由分析引擎计算，不能作为真实调研证据；叙述性章节可另行生成候选稿。', 'dim')],
      [{ label: '生成模拟候选稿', action: { type: 'generateFullReport', topic: '', mode: 'demonstration' }, primary: true }],
    );
  });
}

export async function executeStudioReportCommitCold<TCandidate extends { runId: string; pending: boolean; preview: EditorContent; pack?: { report: EditorContent } }>(params: {
  capturedIdentity: StudioPublicationIdentity;
  latestIdentity: () => StudioPublicationIdentity;
  readWorkspaceIdentity: () => WorkspaceIdentity;
  readLatestSourceKey: () => string;
  capturedCandidate: TCandidate | null;
  capturedSource: ReportRunSource;
  nextContent: EditorContent;
  message: string;
  nextDesign?: Questionnaire | null;
  applyCandidate: ApplyReportCandidateFn;
  setReviewNotice: (notice: string) => void;
  setStagePaper: () => void;
  patchCandidatePreview: (cand: TCandidate, nextContent: EditorContent) => void;
}): Promise<void> {
  const mod = await import('./agent-shell-deferred.ts');
  const isCurrent = mod.verifyStudioPublicationCurrent(
    params.capturedIdentity,
    params.latestIdentity(),
    params.readWorkspaceIdentity(),
    params.readLatestSourceKey(),
  );
  const outcome = mod.commitStudioReportDeferred({
    isCurrent,
    hasSettledCandidate: Boolean(params.capturedCandidate && !params.capturedCandidate.pending),
    nextContent: params.nextContent,
    message: params.message,
    nextDesign: params.nextDesign,
    reportSource: params.capturedSource,
    applyCandidate: params.applyCandidate,
  });
  if (outcome.status === 'stale') {
    params.setReviewNotice(outcome.notice);
    return;
  }
  if (outcome.status === 'candidate' && params.capturedCandidate) {
    params.patchCandidatePreview(params.capturedCandidate, params.nextContent);
    params.setStagePaper();
    params.setReviewNotice(outcome.notice);
    return;
  }
  params.setStagePaper();
  params.setReviewNotice(outcome.notice);
  if (outcome.status === 'applied') threads.append([{ ...stamp(), role: 'agent', turn: outcome.agentTurn }]);
}

export async function executeStudioSvgSaveCold(params: {
  capturedIdentity: StudioPublicationIdentity;
  latestIdentity: () => StudioPublicationIdentity;
  readWorkspaceIdentity: () => WorkspaceIdentity;
  readLatestSourceKey: () => string;
  title: string;
  svg: string;
  onImport: (file: File) => void;
}): Promise<void> {
  const mod = await import('./agent-shell-deferred.ts');
  const isCurrent = mod.verifyStudioPublicationCurrent(
    params.capturedIdentity,
    params.latestIdentity(),
    params.readWorkspaceIdentity(),
    params.readLatestSourceKey(),
  );
  const built = mod.buildStudioSvgArtifactFile({ isCurrent, title: params.title, svg: params.svg });
  if (built) params.onImport(built.file);
}

export async function executeSiliconTheaterLaunchCold(params: {
  opts?: { topic?: string; templateKey?: SiliconTemplateKey; size?: number; seed?: number; design?: Questionnaire | null; openCopilot?: boolean };
  snapDesign: Questionnaire | null | undefined;
  snapReportTitle: string | undefined;
  loadSiliconRuntime: () => void;
  ensureTopicDesign: (topic: string) => void;
  updateConfig: (updater: (prev: { open: boolean; topic: string; templateKey: SiliconTemplateKey; size: number; seed: number; customDesign: Questionnaire | null; playKey: number }) => { open: boolean; topic: string; templateKey: SiliconTemplateKey; size: number; seed: number; customDesign: Questionnaire | null; playKey: number }) => void;
  setCopilotOpen: (open: boolean) => void;
}): Promise<void> {
  const { opts, snapDesign, snapReportTitle } = params;
  const topicHint = opts?.topic?.trim() || opts?.design?.title || snapDesign?.title || snapReportTitle || '';
  const popHint = opts?.design?.population || snapDesign?.population || '';
  params.loadSiliconRuntime();
  if (opts?.design === undefined && !snapDesign && topicHint) params.ensureTopicDesign(topicHint);
  const hintText = `${topicHint} ${popHint}`.trim();
  const deferredMod = !opts?.templateKey && hintText ? await import('./agent-shell-deferred.ts') : null;
  const inferred = opts?.templateKey ?? (deferredMod && hintText ? deferredMod.inferTheaterSiliconTemplate(hintText) : undefined);
  params.updateConfig(prev => ({
    open: true,
    topic: topicHint,
    templateKey: inferred ?? prev.templateKey,
    size: opts?.size ?? prev.size,
    seed: opts?.seed ?? prev.seed,
    customDesign: opts?.design !== undefined ? opts.design : prev.customDesign,
    playKey: prev.playKey + 1,
  }));
  if (opts?.openCopilot !== undefined) params.setCopilotOpen(Boolean(opts.openCopilot));
}

export async function executeAutonomousCommitCold(params: {
  run: AutonomousRunView;
  readExpected: () => ReportRunSource;
  blankReport: EditorContent;
  applyCandidate: ApplyReportCandidateFn;
  setReviewNotice: (notice: string) => void;
}): Promise<boolean> {
  const mod = await import('./agent-shell-deferred.ts');
  const res = await mod.commitAutonomousRunDeferred({
    run: params.run,
    expected: params.readExpected(),
    blankReport: params.blankReport,
    applyCandidate: params.applyCandidate,
  });
  if (!res.applied) return false;
  if (res.notice) params.setReviewNotice(res.notice);
  if (res.agentTurn) threads.append([{ ...stamp(), role: 'agent', turn: res.agentTurn }]);
  return true;
}

export async function executePendingKnowledgeLookupCold(params: {
  id: string;
  query: string;
  explicit: boolean;
  search: (q: string) => Promise<KnowledgeSearchHit[]>;
  isLive: () => boolean;
}): Promise<void> {
  const settle = (turn: AgentTurn) =>
    threads.patch(params.id, () => ({ id: params.id, at: Date.now(), role: 'agent', turn }));
  try {
    const [hits, routerMod] = await Promise.all([params.search(params.query), import('./router.ts')]);
    if (params.isLive()) settle(routerMod.lookupTurn(params.query, hits, params.explicit));
  } catch {
    if (params.isLive()) settle({ lines: [[{ text: '知识镜暂时没有回应，请稍后再问。', mark: 'error' }]] });
  }
}

export function buildStartGenerationTurnCold(
  account: 'loading' | 'ready' | 'guest',
  brief: string,
  targetProjectId?: string,
): AgentTurn {
  return account === 'guest'
    ? {
        lines: [
          [mkSpan('起草问卷需要使用你绑定的生成服务并将草案存入项目，请先登录账号。')],
          [mkSpan('登录后再次发起即可，发送前我会先请你核对研究需求。', 'dim')],
        ],
        chips: [{ label: '邮箱登录 ↗', action: { type: 'href', href: '/login' }, primary: true }],
      }
    : {
        lines: [
          [mkSpan('可以。我会先读取项目当前的问卷版本，再用你选定的服务起草一份问卷建议。')],
          [mkSpan('发送给服务商的仅有下方这段研究需求，费用按所选服务商实际账单结算。生成结果存为项目内的待审草案，不会直接改动现有问卷。', 'dim')],
        ],
        cards: [{ kind: 'consent', brief: brief.slice(0, 6000), state: 'open', ...(targetProjectId ? { projectId: targetProjectId } : {}) }],
      };
}

export function draftErrorTextCold(code: string | null): string {
  return code === 'capability_unavailable' ? '这个模型服务没有启用“报告”能力。' : CHAT_ERRORS[code ?? ''] ?? '模型服务出错了。';
}

const spentSpans = (usage?: TokenUsage | null): Span[] =>
  usage ? [mkSpan(' · ', 'dim'), mkSpan(usageText(usage), 'dim')] : [];

export function executeChatFailCold(params: {
  messageId: string;
  failure: unknown;
  turnId: string;
  text: string;
  mark: (id: string, status: 'refused' | 'unknown') => void;
  replace: (id: string, turn: AgentTurn) => void;
}): void {
  const { messageId, failure, turnId, text, mark, replace } = params;
  if (failure instanceof HostedApiError && isDefiniteChatRejection(failure.status, failure.code)) {
    mark(messageId, 'refused');
    replace(messageId, {
      lines: [[mkSpan('本轮请求未能发出，', 'error'), mkSpan(CHAT_ERRORS[failure.code] ?? errorMessage(failure))]],
      chips: [{ label: '再问一次', action: { type: 'say', text } }],
    });
  } else {
    mark(messageId, 'unknown');
    replace(messageId, {
      lines: [[mkSpan('本轮回执状态待核对，', 'error'), mkSpan(`${errorMessage(failure)} 请求可能已经记下；核对只读取回执，不会再次发起调用。`)]],
      chips: [{ label: '核对回执', action: { type: 'check', turn: turnId, message: messageId }, primary: true }],
    });
  }
}

export async function executeSettleDraftCold(params: {
  messageId: string;
  receipt: DraftReceipt;
  label: string;
  nodeId: string;
  facts: Fact[];
  mark: (id: string, status: 'ready' | 'failed' | 'unknown', label: string, step: number, usage?: TokenUsage | null) => void;
  replace: (id: string, turn: AgentTurn) => void;
}): Promise<void> {
  const { messageId, receipt, label, nodeId, facts, mark, replace } = params;
  const title = blueprintNode(nodeId).title;
  const again = { label: '重新起草', action: { type: 'draftSection' as const, node: nodeId } };
  if (receipt.status === 'ready' && receipt.paragraphs.length) {
    const draftLite = await import('./draft-lite.ts');
    mark(messageId, 'ready', label, 1, receipt.usage);
    replace(messageId, {
      lines: [
        [mkSpan(`“${title}”共拟出 `), mkSpan(String(receipt.paragraphs.length), 'gold'), mkSpan(' 段初稿。')],
        ...receipt.paragraphs.map(p => draftLite.draftLine(p, facts)),
        ...(receipt.droppedParagraphs ? [[mkSpan(`另有 ${receipt.droppedParagraphs} 段因含自造数字或引用未登记事实已自动剔除。`, 'dim')]] : []),
        [mkSpan('◆ ', 'cyan'), mkSpan(`${label} 的拟稿，未经核实；金色数字由登记结果填入。`, 'dim'), ...spentSpans(receipt.usage)],
      ],
      chips: [
        {
          label: `写进“${title}”`.slice(0, 26),
          action: {
            type: 'adopt',
            node: nodeId,
            paragraphs: receipt.paragraphs.map(p => draftLite.draftText(p, facts)),
            cited: [...new Set(receipt.paragraphs.flatMap(p => p.facts))].flatMap(id => facts.filter(f => f.id === id).map(f => f.text)),
          },
          primary: true,
        },
        again,
      ],
    });
  } else if (receipt.status === 'failed' || receipt.status === 'ready') {
    mark(messageId, 'failed', label, 1, receipt.usage);
    replace(messageId, {
      lines: [[mkSpan('本次起草未能完成，', 'error'), mkSpan(draftErrorTextCold(receipt.errorCode)), ...spentSpans(receipt.usage)]],
      chips: [again],
    });
  } else {
    mark(messageId, 'unknown', label, 1);
    replace(messageId, {
      lines: [[mkSpan('本次起草状态待核对，', 'error'), mkSpan('请求已记下；核对只读取回执，不会再次发起调用。')]],
      chips: [{ label: '核对回执', action: { type: 'checkDraft', draft: receipt.id, message: messageId, node: nodeId, facts }, primary: true }],
    });
  }
}

export function executeDraftFailCold(params: {
  messageId: string;
  failure: unknown;
  draftId: string;
  nodeId: string;
  facts: Fact[];
  mark: (id: string, status: 'refused' | 'unknown') => void;
  replace: (id: string, turn: AgentTurn) => void;
}): void {
  const { messageId, failure, draftId, nodeId, facts, mark, replace } = params;
  const again = { label: '重新起草', action: { type: 'draftSection' as const, node: nodeId } };
  if (failure instanceof HostedApiError && isDefiniteChatRejection(failure.status, failure.code)) {
    mark(messageId, 'refused');
    replace(messageId, {
      lines: [[mkSpan('本次起草请求未能发出，', 'error'), mkSpan(failure.code === 'capability_unavailable' ? draftErrorTextCold(failure.code) : CHAT_ERRORS[failure.code] ?? errorMessage(failure))]],
      chips: [again],
    });
  } else {
    mark(messageId, 'unknown');
    replace(messageId, {
      lines: [[mkSpan('本次起草状态待核对，', 'error'), mkSpan(`${errorMessage(failure)} 请求可能已经记下；核对只读取回执，不会再次发起调用。`)]],
      chips: [{ label: '核对回执', action: { type: 'checkDraft', draft: draftId, message: messageId, node: nodeId, facts }, primary: true }],
    });
  }
}

export async function executeCheckDraftCold(params: {
  draftId: string;
  messageId: string;
  nodeId: string;
  facts: Fact[];
  isCurrent: () => boolean;
  findLabel: () => string;
  readDraft: (id: string, factIds: ReadonlySet<string>) => Promise<DraftReceipt>;
  mark: (id: string, status: 'ready' | 'failed' | 'unknown' | 'refused', label?: string, step?: number, usage?: TokenUsage | null) => void;
  replace: (id: string, turn: AgentTurn) => void;
}): Promise<void> {
  if (!params.isCurrent()) return;
  const label = params.findLabel();
  params.replace(params.messageId, { lines: [[mkSpan('正在核对回执…', 'dim')]] });
  try {
    const receipt = await params.readDraft(params.draftId, new Set(params.facts.map(f => f.id)));
    if (params.isCurrent()) {
      await executeSettleDraftCold({
        messageId: params.messageId,
        receipt,
        label,
        nodeId: params.nodeId,
        facts: params.facts,
        mark: params.mark,
        replace: params.replace,
      });
    }
  } catch (failure) {
    if (!params.isCurrent()) return;
    if (failure instanceof HostedApiError && failure.status === 404) {
      params.mark(params.messageId, 'refused');
      params.replace(params.messageId, { lines: [[mkSpan('这次起草没有发出，', 'error'), mkSpan('没有产生费用，可以重新起草。')]] });
    } else {
      executeDraftFailCold({
        messageId: params.messageId,
        failure,
        draftId: params.draftId,
        nodeId: params.nodeId,
        facts: params.facts,
        mark: params.mark,
        replace: params.replace,
      });
    }
  }
}

export async function executeAdoptSectionCold(params: {
  node: string;
  paragraphs: readonly string[];
  cited: readonly string[];
  liveReport: EditorContent | null;
  isStillSame: () => boolean;
  readFacts?: (held: { results: NonNullable<EditorContent['quality']>['results']; findings: never[]; pending: false; placed: never[] }, node: string) => Fact[] | Promise<Fact[]>;
  sendToReport: (payload: { id: string; node: string; source: string; items: { kind: 'paragraph'; text: string }[] }) => void;
  goEditor: () => void;
  say: (line: Line, chips?: AgentTurn['chips']) => void;
}): Promise<void> {
  let title: string;
  try {
    title = blueprintNode(params.node).title;
  } catch {
    return;
  }
  const paragraphs = params.paragraphs.filter(p => typeof p === 'string' && p.trim()).slice(0, 8).map(p => p.slice(0, 2000));
  if (!paragraphs.length) return;
  const finishAdopt = (factItems: Fact[] | null) => {
    const current = factItems ? new Set(factItems.map(f => f.text)) : null;
    if (!current || !Array.isArray(params.cited) || params.cited.some(text => typeof text !== 'string' || !current.has(text))) {
      params.say(
        [mkSpan(current ? '登记结果在起草之后变了，拟稿里的数字可能已经过时，没有写入。' : '要先读到报告与登记结果才能核对拟稿里的数字；打开报告与 PPT 后再写入。', 'error')],
        [
          current
            ? { label: '重新起草', action: { type: 'draftSection', node: params.node }, primary: true }
            : { label: '打开报告与 PPT', action: { type: 'open', room: 'editor' }, primary: true },
        ],
      );
      return;
    }
    params.sendToReport({
      id: crypto.randomUUID(),
      node: params.node,
      source: '证见 Agent 拟稿',
      items: paragraphs.map(text => ({ kind: 'paragraph', text })),
    });
    params.goEditor();
    params.say([mkSpan(`已把拟稿交给报告与 PPT，写进“${title}”；可以在编辑器里修改或撤销。`, 'dim')]);
  };
  if (!params.liveReport) {
    finishAdopt(null);
    return;
  }
  const factsFn = params.readFacts ?? (await import('./draft-lite.ts')).draftFacts;
  const items = await factsFn({ results: params.liveReport.quality?.results ?? [], findings: [], pending: false, placed: [] }, params.node);
  if (!params.isStillSame()) return;
  finishAdopt(items);
}

export function executePlaceResultsCold(params: {
  results: readonly string[];
  sendToReport: (payload: { id: string; node: string; source: string; items: { kind: 'result'; resultId: string }[] }) => void;
  goEditor: () => void;
  say: (line: Line) => void;
}): void {
  params.sendToReport({
    id: crypto.randomUUID(),
    node: '',
    source: '证见 Agent',
    items: params.results.map(resultId => ({ kind: 'result', resultId })),
  });
  params.goEditor();
  params.say([mkSpan('已交给右侧的报告与 PPT 写入；写了哪些内容会显示在编辑器顶部，可以撤销。', 'dim')]);
}

export function executeSetApiKeyNoticeCold(params: {
  say: (line: Line, chips?: AgentTurn['chips']) => void;
  goServices: () => void;
}): void {
  params.say(
    [mkSpan('请在“模型设置”中保存服务密钥。对话框不会保存或使用直接粘贴的密钥。', 'dim')],
    [{ label: '打开模型设置', action: { type: 'open', room: 'services' } }],
  );
  params.goServices();
}

export function consumeInitialAgentHandoffCold(params: {
  storageKey: string;
  readBuffered: () => string | null;
  writeBuffered: (v: string | null) => void;
  onDispatch: (text: string) => void;
}): () => void {
  let cancelled = false;
  let timer = 0;
  const flush = (text: string) => {
    params.writeBuffered(text);
    timer = window.setTimeout(() => {
      if (cancelled || params.readBuffered() !== text) return;
      params.writeBuffered(null);
      params.onDispatch(text);
    }, 0);
  };
  const buffered = params.readBuffered();
  if (buffered) {
    flush(buffered);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }
  try {
    const raw = window.sessionStorage.getItem(params.storageKey);
    if (raw) {
      window.sessionStorage.removeItem(params.storageKey);
      void import('./agent-shell-deferred.ts').then(mod => {
        if (!cancelled) {
          const text = mod.consumeAgentHandoffRaw(raw);
          if (text) flush(text);
        }
      });
    }
  } catch {
    /* ignore restricted storage */
  }
  return () => {
    cancelled = true;
    if (timer) window.clearTimeout(timer);
  };
}

export function executePrefillArtifactCommandCold(params: {
  text: string;
  composerScope: string;
  readScope: () => string | null;
  readWriter: () => { scope: string; write: (text: string) => boolean } | null;
  prepareUi: () => void;
  onConflictNotice: (msg: string) => void;
}): void {
  const captured = params.readScope();
  const registration = params.readWriter();
  if (!captured || !registration) return;
  params.prepareUi();
  window.requestAnimationFrame(() => {
    if (params.readScope() !== captured || params.readWriter() !== registration) return;
    if (registration.scope !== params.composerScope || !registration.write(params.text)) {
      params.onConflictNotice('输入框暂时无法加入指令，请保留现有草稿后重试。');
    }
  });
}

export async function executeInsertIntoSectionCold(params: {
  visibleCandidateBusy: boolean;
  sections: readonly { id: string; title: string }[];
  pickedSection: string | null;
  items: InsertItem[];
  sendToReport: (payload: { id: string; node: string; source: string; items: InsertItem[]; sectionId: string }) => void;
}): Promise<void> {
  if (params.visibleCandidateBusy) return;
  const section = params.sections.find(s => s.id === params.pickedSection);
  if (!section) return;
  const mod = await import('./agent-shell-deferred.ts');
  params.sendToReport({
    id: crypto.randomUUID(),
    node: mod.resolveSectionInsertNodeId(section.title),
    source: '报告工具栏',
    items: params.items,
    sectionId: section.id,
  });
}

export function executeRewriteSectionWithIdeaCold(params: {
  sections: readonly { id: string; title: string }[];
  sectionId: string;
  quote: string;
  idea: string;
  addSteeringNote: (note: string) => void;
  markAnnotationApplied: (sectionId: string, idea: string) => void;
  sayFromTool: (prompt: string) => void;
}): void {
  const secTitle = params.sections.find(s => s.id === params.sectionId)?.title ?? params.sectionId;
  params.addSteeringNote(`${secTitle} · ${params.idea}`);
  params.markAnnotationApplied(params.sectionId, params.idea);
  params.sayFromTool(`请起草“${secTitle}”：结合选段“${params.quote.slice(0, 48)}”，按“${params.idea}”精修重写`);
}

export function executePaperEditGuardCold(params: {
  hasVisibleCandidate: boolean;
  scrollTopPaper: () => void;
  setReviewNotice: (msg: string) => void;
  goEditor: () => void;
}): void {
  if (params.hasVisibleCandidate) {
    params.scrollTopPaper();
    params.setReviewNotice('当前正在预览独立候选稿，请先在上方审阅工作台点击“采纳候选稿”写入编辑器后再编辑，或点击“丢弃候选稿”返回原稿。');
    return;
  }
  params.goEditor();
}

export async function executeEnsureTheaterTopicDesignCold(
  rawTopic: string,
  onResolved: (built: { topic: string; design: Questionnaire }) => void,
): Promise<void> {
  const trimmed = rawTopic.trim();
  if (!trimmed) return;
  const mod = await import('./agent-shell-deferred.ts');
  const built = await mod.resolveTheaterTopicDesignDeferred(trimmed);
  if (built) onResolved(built);
}

export function executeAskFallbackNoticeCold(params: {
  account: 'loading' | 'ready' | 'guest';
  sessionError: unknown;
  say: (line: Line, chips?: AgentTurn['chips']) => void;
}): void {
  if (params.account !== 'ready') {
    params.say(
      [mkSpan(params.sessionError ? '当前未连接在线模型，已先用内置向导为你响应；连接模型并登录后即可自由对话。' : '开启智能自由对话需先邮箱登录并在“模型设置”中启用对话服务，这一句已先由内置向导处理。', 'dim')],
      params.sessionError
        ? [{ label: '打开模型设置', action: { type: 'open', room: 'services' } }]
        : [
            { label: '邮箱登录 ↗', action: { type: 'href', href: '/login?next=/agent' }, primary: true },
            { label: '打开模型设置', action: { type: 'open', room: 'services' } },
          ],
    );
  } else {
    params.say(
      [mkSpan('请在输入框选择对话模型，或到“模型设置”启用模型服务，这一句已先由内置向导处理。', 'dim')],
      [{ label: '打开模型设置', action: { type: 'open', room: 'services' }, primary: true }],
    );
  }
}

export function executeAskDraftBlockedNoticeCold(params: {
  account: 'loading' | 'ready' | 'guest';
  sessionError: unknown;
  hasHeldAndReport: boolean;
  title: string;
  say: (line: Line, chips?: AgentTurn['chips']) => void;
}): void {
  if (params.account !== 'ready') {
    params.say(
      [mkSpan(params.sessionError ? '云端撰稿服务当前离线，暂无法按事实起草；请检查服务连接或前往“模型设置”核对。' : '按事实起草需使用你接入的撰稿服务，请先邮箱登录并在“模型设置”保存个人配置。', 'dim')],
      params.sessionError
        ? [
            { label: '打开模型设置', action: { type: 'open', room: 'services' }, primary: true },
            { label: '邮箱登录 ↗', action: { type: 'href', href: '/login?next=/agent' } },
          ]
        : [
            { label: '邮箱登录 ↗', action: { type: 'href', href: '/login' }, primary: true },
            { label: '打开模型设置', action: { type: 'open', room: 'services' } },
          ],
    );
    return;
  }
  if (!params.hasHeldAndReport) {
    params.say(
      [mkSpan(`起草“${params.title}”要先读到报告与登记结果；这次访问还没有打开报告与 PPT。`, 'dim')],
      [{ label: '打开报告与 PPT', action: { type: 'open', room: 'editor' }, primary: true }],
    );
    return;
  }
  params.say(
    [mkSpan('请到模型设置的“任务分工”选择报告拟稿服务；服务需启用报告能力。', 'dim')],
    [{ label: '打开模型设置', action: { type: 'open', room: 'services' }, primary: true }],
  );
}

export async function guardPublicAutonomous503Cold(params: {
  projectId: string | null;
  hostedAuthenticated: boolean;
  hostname?: string | null;
}): Promise<{ allowed: boolean; targetEndpoint: string | null; blockedTurn: AgentTurn | null }> {
  const { resolveAutonomousDispatchTarget: resolveTarget } = await import('./cloud-project-claim.ts');
  const target = resolveTarget({
    projectId: params.projectId,
    hostedAuthenticated: params.hostedAuthenticated,
    hostname: params.hostname,
  });
  if (target.canDispatch) {
    return { allowed: true, targetEndpoint: target.createEndpoint, blockedTurn: null };
  }
  return {
    allowed: false,
    targetEndpoint: target.createEndpoint,
    blockedTurn: {
      lines: [[mkSpan(target.guidanceMessage, 'dim')]],
      chips: target.authenticated
        ? [{ label: '打开项目门户', action: { type: 'open', room: 'workspace' }, primary: true }]
        : [
            { label: '邮箱登录 ↗', action: { type: 'href', href: '/login?next=/agent' }, primary: true },
            { label: '打开项目门户', action: { type: 'open', room: 'workspace' } },
          ],
    },
  };
}

export async function executeShellCloudProjectClaimCold(params: {
  projectId: string | null;
  hostedAuthenticated: boolean;
  mutate: (path: string, body?: unknown, method?: string, options?: { maxBytes?: number; timeoutMs?: number }) => Promise<unknown>;
  questionnaire?: Questionnaire | null;
  report?: EditorContent | null;
  onNotice?: (message: string) => void;
}): Promise<import('./cloud-project-claim.ts').ClaimGuestDraftResult | null> {
  if (!params.hostedAuthenticated) {
    const msg = '请先完成邮箱登录，再将本地问卷与报告草稿升舱同步至云端项目。';
    params.onNotice?.(msg);
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[mkSpan(msg, 'dim')]], chips: [{ label: '邮箱登录 ↗', action: { type: 'href', href: '/login?next=/agent' }, primary: true }] } }]);
    return null;
  }
  const { isRealCloudProjectId: isRealId, claimGuestDraftIntoCloudProject: claimFn } = await import('./cloud-project-claim.ts');
  if (!isRealId(params.projectId)) {
    const msg = '请先在项目栏选择或新建云端团队项目，再执行本地草稿升舱。';
    params.onNotice?.(msg);
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[mkSpan(msg, 'dim')]], chips: [{ label: '打开项目门户', action: { type: 'open', room: 'workspace' }, primary: true }] } }]);
    return null;
  }
  try {
    const out = await claimFn({
      projectId: params.projectId!,
      mutate: params.mutate,
      questionnaire: params.questionnaire,
      report: params.report,
      allowSectionMerge: true,
    });
    params.onNotice?.(out.message);
    if (out.ok) {
      threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[mkSpan(out.message, 'teal')]] } }]);
    }
    return out;
  } catch (err) {
    const msg = `本地草稿升舱未能完成：${errorMessage(err)}`;
    params.onNotice?.(msg);
    threads.append([{ ...stamp(), role: 'agent', turn: { lines: [[mkSpan(msg, 'error')]] } }]);
    return null;
  }
}

// ============================================================================
// Wave 47 Lazy Cold-Path Bridges: StudyPlanDSL / RAM-SEM / Domain Signature Models
// Strictly dynamic `await import(...)` — 0.0 KB synchronous impact on `/agent`.
// ============================================================================

let studyPlanDslPromise: Promise<typeof import('./study-plan-dsl.ts')> | null = null;
let ramSemFigurePromise: Promise<typeof import('../ram-sem-figure.ts')> | null = null;
let domainSignatureModelsPromise: Promise<typeof import('../domain-signature-models.ts')> | null = null;
let coverFrameDesignSystemPromise: Promise<typeof import('../cover-frame-design-system.ts')> | null = null;

export function loadCoverFrameDesignSystemCold(): Promise<typeof import('../cover-frame-design-system.ts')> {
  if (!coverFrameDesignSystemPromise) {
    coverFrameDesignSystemPromise = import('../cover-frame-design-system.ts').catch(err => {
      coverFrameDesignSystemPromise = null;
      throw err;
    });
  }
  return coverFrameDesignSystemPromise;
}

export function loadStudyPlanDslCold(): Promise<typeof import('./study-plan-dsl.ts')> {
  if (!studyPlanDslPromise) {
    studyPlanDslPromise = import('./study-plan-dsl.ts').catch(err => {
      studyPlanDslPromise = null;
      throw err;
    });
  }
  return studyPlanDslPromise;
}

export function loadRamSemFigureCold(): Promise<typeof import('../ram-sem-figure.ts')> {
  if (!ramSemFigurePromise) {
    ramSemFigurePromise = import('../ram-sem-figure.ts').catch(err => {
      ramSemFigurePromise = null;
      throw err;
    });
  }
  return ramSemFigurePromise;
}

export function loadDomainSignatureModelsCold(): Promise<typeof import('../domain-signature-models.ts')> {
  if (!domainSignatureModelsPromise) {
    domainSignatureModelsPromise = import('../domain-signature-models.ts').catch(err => {
      domainSignatureModelsPromise = null;
      throw err;
    });
  }
  return domainSignatureModelsPromise;
}

export async function compilePolymorphicStudyPlanCold(params: {
  topicInput: string | StudyTopicInput;
  existingFingerprints?: readonly string[];
  baseReport?: EditorContent | null;
}): Promise<{
  plan: StudyPlanDSL;
  questionnaire: CompiledPolymorphicQuestionnaire;
  topology: CompiledChapterTopology;
  promptDirective: string;
  upgradedReport?: EditorContent;
}> {
  const dsl = await loadStudyPlanDslCold();
  const normalizedTopic: StudyTopicInput =
    typeof params.topicInput === 'string'
      ? { topic: params.topicInput }
      : params.topicInput;
  const plan = dsl.selectAntiCollidingStudyPlan(
    normalizedTopic,
    params.existingFingerprints ?? [],
  );
  const questionnaire = dsl.compilePolymorphicQuestionnaire(plan);
  const topology = dsl.compileCustomChapterTopology(plan);
  const promptDirective = dsl.formatStudyPlanPromptDirective(plan, topology);
  const upgradedReport = params.baseReport
    ? dsl.applyPolymorphicTopologyToReport(params.baseReport, plan)
    : undefined;
  return {
    plan,
    questionnaire,
    topology,
    promptDirective,
    ...(upgradedReport ? { upgradedReport } : {}),
  };
}

export async function executePolymorphicStudyPlanTurnCold(params: {
  topic: string;
  existingFingerprints?: readonly string[];
  onApplyDesign?: (
    questionnaire: Questionnaire,
    plan: StudyPlanDSL,
    topology: CompiledChapterTopology,
  ) => void;
}): Promise<{
  plan: StudyPlanDSL;
  questionnaire: CompiledPolymorphicQuestionnaire;
  topology: CompiledChapterTopology;
  turn: AgentTurn;
}> {
  const dsl = await loadStudyPlanDslCold();
  const plan = dsl.selectAntiCollidingStudyPlan(
    { topic: params.topic },
    params.existingFingerprints ?? [],
  );
  const questionnaire = dsl.compilePolymorphicQuestionnaire(plan);
  const topology = dsl.compileCustomChapterTopology(plan);
  const archSpec = dsl.STRUCTURAL_ARCHETYPES[plan.archetype];
  const kernelSpec = dsl.SCIENTIFIC_PLOT_KERNELS[plan.plotKernel];
  params.onApplyDesign?.(questionnaire.questionnaire, plan, topology);

  const turn: AgentTurn = {
    lines: [
      [
        mkSpan('已编译反同质化研究方案（母型 '),
        mkSpan(`${archSpec.code} ${archSpec.label}`, 'strong'),
        mkSpan(' · 剧情核 '),
        mkSpan(kernelSpec.label, 'teal'),
        mkSpan('）。'),
      ],
      [
        mkSpan(
          `动态装配 ${questionnaire.questionnaire.questions.length} 道异构题项与 ${topology.chapterCount} 章业务张力目录，指纹签名 ${plan.structureFingerprint}。`,
          'dim',
        ),
      ],
    ],
  };

  return { plan, questionnaire, topology, turn };
}

export async function buildRamSemExhibitAndScriptsCold(params: {
  spec: RamSemSpec;
  ink?: FigureInk;
  datasetPath?: string;
}): Promise<{
  snapshot: ResultSnapshot;
  svg: string;
  stataDoScript: string;
  rLavaanScript: string;
}> {
  const ram = await loadRamSemFigureCold();
  const snapshot = await ram.buildRamSemResultSnapshot(params.spec);
  const svg = ram.renderRamSemSvg(params.spec, params.ink);
  const stataDoScript = ram.buildStataSemDoScript(params.spec, params.datasetPath);
  const rLavaanScript = ram.buildRLavaanSemScript(params.spec, params.datasetPath);
  return { snapshot, svg, stataDoScript, rLavaanScript };
}

export async function exportReportRamSemScriptsCold(
  report: EditorContent,
  datasetPath = 'survey_clean_valid.csv',
): Promise<
  {
    resultId: string;
    title: string;
    stataDoScript: string;
    rLavaanScript: string;
  }[]
> {
  const results = report.quality?.results ?? [];
  if (!results.length) return [];
  const ram = await loadRamSemFigureCold();
  const out: {
    resultId: string;
    title: string;
    stataDoScript: string;
    rLavaanScript: string;
  }[] = [];
  for (const r of results) {
    if (!ram.hasRamSemSpec(r)) continue;
    const spec = ram.extractRamSemSpec(r);
    if (!spec) continue;
    out.push({
      resultId: r.id,
      title: r.title,
      stataDoScript: ram.buildStataSemDoScript(spec, datasetPath),
      rLavaanScript: ram.buildRLavaanSemScript(spec, datasetPath),
    });
  }
  return out;
}

export async function buildDomainSignatureSnapshotCold(params: {
  analysis: AnySignatureModelResult;
  options?: SignatureSnapshotBuildOptions;
}): Promise<{
  modelId: DomainSignatureModelKey;
  snapshot: ResultSnapshot;
  svg: string;
  markdownTable: string;
  academicSummary: string;
}> {
  const sigMod = await loadDomainSignatureModelsCold();
  const snapshot = await sigMod.buildSignatureModelResultSnapshot(
    params.analysis,
    params.options,
  );
  return {
    modelId: params.analysis.modelId,
    snapshot,
    svg: params.analysis.svg,
    markdownTable: params.analysis.markdownTable,
    academicSummary: params.analysis.academicSummary,
  };
}

export async function polishReportDraftCold(params: {
  report: EditorContent;
  mode?: import('./full-report-pipeline.ts').ProjectResearchMode;
  preferredAbstractBand?: 'auto' | 'single_page' | 'double_page';
}): Promise<import('./full-report-pipeline.ts').RedTeamPolishResult> {
  const { polishReportAgainstRedTeamRules } = await import('./full-report-pipeline.ts');
  return polishReportAgainstRedTeamRules(params.report, {
    ...(params.mode ? { mode: params.mode } : {}),
    ...(params.preferredAbstractBand
      ? { preferredAbstractBand: params.preferredAbstractBand }
      : {}),
  });
}

export async function lockReportCoverFrameSystemCold(params: {
  report: EditorContent;
  topicText?: string;
  preferredFamilyId?: CoverFrameFamilyId;
}): Promise<{
  report: EditorContent;
  system: LockedCoverFrameDesignSystem | null;
}> {
  if (!params.report.coverImage) {
    return { report: params.report, system: null };
  }
  const cfs = await loadCoverFrameDesignSystemCold();
  const seedFamily =
    params.preferredFamilyId ??
    cfs.inferCoverFrameFamilyFromTopic(params.topicText || params.report.title || '');
  const approvedFrame =
    params.report.reportFrame &&
    params.report.reportFrame.status === 'approved' &&
    params.report.reportFrame.layout !== 'none'
      ? params.report.reportFrame
      : await cfs.buildMatchedApprovedReportFrame(
          params.report.figurePalette ?? seedFamily,
        );
  const system = cfs.lockCoverAndFrameDesignSystem({
    coverImage: params.report.coverImage,
    reportFrame: approvedFrame,
    ...(params.preferredFamilyId ? { systemId: params.preferredFamilyId } : {}),
    ...(params.report.figurePalette ? { figurePalette: params.report.figurePalette } : {}),
  });
  const nextReport: EditorContent = {
    ...params.report,
    figurePalette: system.figurePalette,
    ...(!params.report.frameImage && !params.report.reportFrame
      ? { reportFrame: approvedFrame }
      : {}),
  };
  return { report: nextReport, system };
}
