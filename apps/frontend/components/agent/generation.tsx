'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { parseCollection, parseProject, parseService, type Project, type Proposal, type Service } from '@evix/shared';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { hostedRequest, HostedApiError } from '@/components/hosted/api-client';
import type { AgentQuestionnaireProposal } from '@/lib/agent-questionnaire-proposal';
import type { AgentCard, AgentTurn, Mark, Span } from '@/lib/agent/router';
import type { RoomId } from '@/lib/agent/rooms';
import type { QuestionnaireGenerationRequest } from '@/lib/questionnaire-proposals';
import { stamp, threads } from './threads';
import {
  getModelPreferences,
  getServerModelPreferences,
  getStageModelPreferences,
  getServerStageModelPreferences,
  resolveStageModelRoute,
  setModelPreference,
  setStageModelPreference,
  subscribeModelPreferences,
  MODEL_SERVICES_UPDATED,
  type ModelPreferences,
  type ModelTask,
} from '@/lib/agent/model-routing';

/**
 * 起草问卷: the agent's first tool that calls a model — the user's own service, through the hosted project API.
 * Nothing is sent before the user confirms the brief, the project and the service in a double frame. The call is
 * idempotent: when its outcome is unknown the original request is kept, and checking it replays that request exactly,
 * so no second charge arises. The result is a proposal saved in the project; it changes nothing until the user applies
 * it in 问卷设计.
 */
type Consent = Extract<AgentCard, { kind: 'consent' }>;
type Job = Extract<AgentCard, { kind: 'job' }>;
type ProposalCard = Extract<AgentCard, { kind: 'proposal' }>;
type Lists = { state: 'idle' | 'loading' | 'ready' | 'error'; projects: Project[]; services: Service[]; error: string };
export type Generation = {
  account: 'loading' | 'guest' | 'ready';
  activeProjectId: string | null;
  lists: Lists;
  busy: boolean;
  /** Separate destinations for each existing model task; stores service references only. */
  preferences: ModelPreferences;
  prefer: (task: ModelTask, serviceId: string | null) => void;
  /** Reads the account's projects and services once. After a failure only a retry, asked for by the user, reads again. */
  load: (retry?: boolean) => void;
  start: (brief: string, projectId?: string) => AgentTurn;
  submit: (messageId: string, input: { brief: string; projectId: string; serviceId: string }) => void;
  cancel: (messageId: string) => void;
  reconcile: (messageId: string) => void;
  bring: (card: ProposalCard) => void;
};

export const BRIEF_LIMIT = 6000;
const EMPTY: Lists = { state: 'idle', projects: [], services: [], error: '' };
const t = (text: string, mark?: Mark): Span => mark ? { text, mark } : { text };
const reason = (failure: unknown) => failure instanceof Error ? failure.message : '生成请求未完成。';

function patchCard<K extends AgentCard['kind']>(messageId: string, kind: K, change: (card: Extract<AgentCard, { kind: K }>) => Extract<AgentCard, { kind: K }>) {
  threads.patch(messageId, m => m.role === 'agent' && m.turn.cards
    ? { ...m, turn: { ...m.turn, cards: m.turn.cards.map(c => c.kind === kind ? change(c as Extract<AgentCard, { kind: K }>) : c) } } : m);
}
/** A finished or failed call drops its request; only an unknown outcome keeps it for an exact replay. */
function setJob(messageId: string, status: Job['status'], detail: string, request?: QuestionnaireGenerationRequest) {
  patchCard(messageId, 'job', card => {
    const next: Job = { ...card, status, detail };
    if (request) next.request = request; else delete next.request;
    delete next.noCall;
    return next;
  });
}
/** A draft that ended before any model ran; the conversation record does not count it as a model call. */
function notStarted(messageId: string, detail: string) {
  patchCard(messageId, 'job', card => {
    const next: Job = { ...card, status: 'failed', detail, noCall: true };
    delete next.request;
    return next;
  });
}
/** A reply goes to the conversation the call came from, even if the user has opened another one since. */
const reply = (afterId: string, turn: AgentTurn) => threads.appendAfter(afterId, { ...stamp(), role: 'agent', turn });

export const GenerationContext = createContext<Generation | null>(null);
export const GenerationProvider = GenerationContext.Provider;

export function useGeneration(onProposal: (proposal: AgentQuestionnaireProposal) => void, openRoom: (room: RoomId) => void, activeProjectId: string | null = null): Generation {
  const { session, loading, identityEpoch, isCurrentAccount, mutate } = useHostedSession();
  const owner = session?.authenticated ? session.user?.id ?? '' : '';
  const account: Generation['account'] = loading ? 'loading' : owner ? 'ready' : 'guest';
  const [lists, setLists] = useState<Lists>(EMPTY);
  const liveRouting=useRef({owner,identityEpoch,lists});
  useLayoutEffect(()=>{liveRouting.current={owner,identityEpoch,lists};},[owner,identityEpoch,lists]);
  const preferences = useSyncExternalStore(subscribeModelPreferences, () => getModelPreferences(owner), getServerModelPreferences);
  const prefer = useCallback((task: ModelTask, serviceId: string | null) => setModelPreference(owner, task, serviceId), [owner]);
  // Another account never sees the previous account's projects or services, nor its choice of service.
  const [listsFor, setListsFor] = useState(`${owner}:${identityEpoch}`);
  if (listsFor !== `${owner}:${identityEpoch}`) { setListsFor(`${owner}:${identityEpoch}`); setLists(EMPTY); }
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const release = useCallback(() => { lock.current = false; setBusy(false); }, []);
  const transport = useMemo(() => ({ read: hostedRequest, mutate }), [mutate]);

  // Effects call this whenever it changes, and it changes with the state; so it starts only from idle, or from an
  // error when the user asks, and a failing request is never retried in a loop. Calls made before the state catches
  // up (two effects in one commit) share the read already under way.
  const reading = useRef(false);
  const queuedRefresh=useRef(false), latestLoad=useRef<(retry?:boolean)=>void>(()=>{});
  const managedProvisionScope = useRef('');
  const load = useCallback((retry = false) => {
    if (!owner || (!retry && lists.state !== 'idle')) return;
    if(reading.current){queuedRefresh.current=true;return;}
    const epoch = identityEpoch, current = () => isCurrentAccount(owner, epoch);
    reading.current = true;
    setLists(value => ({ ...value, state: 'loading', error: '' }));
    Promise.all([hostedRequest('/api/projects'), hostedRequest('/api/services')])
      .then(async ([projects, services]) => {
        if (!current()) return;
        const parsedProjects = parseCollection(projects, 'projects', parseProject);
        let parsedServices = parseCollection(services, 'services', parseService, 8).filter(s => s.capabilities.includes('questionnaire') || s.capabilities.includes('research') || s.capabilities.includes('report'));
        const scopeKey = `${owner}:${epoch}`;
        if (parsedServices.length === 0 && managedProvisionScope.current !== scopeKey) {
          managedProvisionScope.current = scopeKey;
          try {
            const provisioned = await mutate('/api/services/managed-provision', {});
            if (current() && provisioned && typeof provisioned === 'object' && Array.isArray((provisioned as { services?: unknown }).services)) {
              parsedServices = parseCollection(provisioned, 'services', parseService, 8).filter(s => s.capabilities.includes('questionnaire') || s.capabilities.includes('research') || s.capabilities.includes('report'));
            }
          } catch {
            // Optional endpoint on older servers or mocked tests; fall back cleanly.
          }
        }
        if (current()) setLists({ state: 'ready', projects: parsedProjects, services: parsedServices, error: '' });
      })
      .catch(failure => { if (current()) setLists(value => ({ ...value, state: 'error', error: reason(failure) })); })
      .finally(() => { reading.current = false;if(queuedRefresh.current){queuedRefresh.current=false;latestLoad.current(true);} });
  }, [owner, identityEpoch, isCurrentAccount, lists.state, mutate]);
  useLayoutEffect(()=>{latestLoad.current=load;},[load]);
  useEffect(()=>{
    if(typeof window==='undefined'||!owner)return;
    const refresh=(event:Event)=>{const scope=(event as CustomEvent<{ownerId?:string;identityEpoch?:number}>).detail;if(scope?.ownerId===owner&&scope.identityEpoch===identityEpoch)load(true);};
    window.addEventListener(MODEL_SERVICES_UPDATED,refresh);
    return()=>window.removeEventListener(MODEL_SERVICES_UPDATED,refresh);
  },[owner,identityEpoch,load]);

  const start = useCallback((brief: string, projectId?: string): AgentTurn => account === 'guest'
    ? { lines: [[t('起草问卷需要使用你绑定的生成服务并将草案存入项目，请先登录账号。')], [t('登录后再次发起即可，发送前我会先请你核对研究需求。', 'dim')]],
      chips: [{ label: '邮箱登录 ↗', action: { type: 'href', href: '/login' }, primary: true }] }
    : { lines: [[t('可以。我会先读取项目当前的问卷版本，再用你选定的服务起草一份问卷建议。')],
        [t('发送给服务商的仅有下方这段研究需求，费用按所选服务商实际账单结算。生成结果存为项目内的待审草案，不会直接改动现有问卷。', 'dim')]],
      cards: [{ kind: 'consent', brief: brief.slice(0, BRIEF_LIMIT), state: 'open', ...(projectId ? { projectId } : {}) }] }, [account]);

  const finish = useCallback((jobId: string, projectId: string, proposal: Proposal, request: QuestionnaireGenerationRequest, service: { label: string; model: string }) => {
    if (proposal.status === 'ready' && proposal.design) {
      const design = proposal.design, n = design.questions.length;
      setJob(jobId, 'done', `已起草“${design.title || '未命名问卷'}” · 共 ${n} 题 · 基于问卷第 ${proposal.inputRevision} 版`);
      reply(jobId, {
        lines: [[t(`已拟定 ${n} 道题。`), t('当前仍为待审建议，带入问卷设计核对并确认应用后才会写入正式问卷。', 'dim')]],
        cards: [{ kind: 'proposal', projectId, proposalId: proposal.id, serviceId: proposal.serviceId, serviceRevision: proposal.serviceRevision, serviceLabel: service.label, model: service.model, inputRevision: proposal.inputRevision, design }],
      });
    } else if (proposal.status === 'failed') {
      setJob(jobId, 'failed', `本次未能完成起草${proposal.errorCode ? `（${proposal.errorCode}）` : ''}，项目问卷未发生改动。`);
    } else {
      setJob(jobId, 'unknown', '服务仍在处理或结果尚未明确。原请求已保留，稍后核对只会重放同一请求，不会产生额外费用。', request);
    }
  }, []);

  const run = useCallback(async (jobId: string, projectId: string, request: QuestionnaireGenerationRequest, service: { label: string; model: string }, current: () => boolean) => {
    const [{ createQuestionnaireProposalRepository, QuestionnaireProposalError }, { isDefiniteGenerationRejection }] =
      await Promise.all([
        import('@/components/hosted/questionnaire-proposal-repository'),
        import('@/lib/questionnaire-proposals'),
      ]);
    try {
      const proposal = await createQuestionnaireProposalRepository(projectId, transport).generate(request, current);
      if (current() && proposal) finish(jobId, projectId, proposal, request, service);
    } catch (failure) {
      if (!current()) return;
      const definite =
        failure instanceof QuestionnaireProposalError &&
        failure.phase === 'request' &&
        failure.cause instanceof HostedApiError &&
        isDefiniteGenerationRejection(failure.cause.status, failure.cause.code);
      if (definite) notStarted(jobId, `本次起草未能启动，${reason(failure)}`);
      else setJob(jobId, 'unknown', `调用结果尚未明确，${reason(failure)} 原请求已保留，核对只重放同一请求，不会产生额外费用。`, request);
    } finally { release(); }
  }, [transport, finish, release]);

  const submit = useCallback((messageId: string, input: { brief: string; projectId: string; serviceId: string }) => {
    const brief = input.brief.trim(), project = lists.projects.find(p => p.id === input.projectId), service = lists.services.find(s => s.id === input.serviceId);
    if (lock.current || !owner || !brief || brief.length > BRIEF_LIMIT || !project || !service) return;
    const message = threads.find(messageId);
    const consent = message?.role === 'agent' ? message.turn.cards?.find(card => card.kind === 'consent') : undefined;
    if (consent?.state !== 'open' || (consent.projectId && consent.projectId !== project.id)) return;
    const routeStillConfirmed=()=>{
      const live=liveRouting.current;
      const selected=resolveStageModelRoute('survey.questionnaire',live.lists.services,getStageModelPreferences(owner)).service;
      return live.owner===owner&&live.identityEpoch===identityEpoch&&live.lists.state==='ready'&&selected?.id===service.id&&selected.revision===service.revision;
    };
    if(!routeStillConfirmed())return;
    lock.current = true;
    setBusy(true);
    const epoch = identityEpoch, current = () => isCurrentAccount(owner, epoch);
    patchCard(messageId, 'consent', card => ({ ...card, state: 'submitted', brief, projectId: project.id, projectTitle: project.title, serviceId: service.id, serviceLabel: service.label }));
    const job = { ...stamp(), role: 'agent' as const, turn: { lines: [[t('开始起草。')]], cards: [{ kind: 'job' as const, status: 'running' as const, detail: '正在读取项目当前的问卷版本…', projectId: project.id, serviceLabel: service.label, model: service.model }] } };
    threads.appendAfter(messageId, job);
    threads.file(messageId, project.id);
    void (async () => {
      let revision: number;
      try {
        const { createQuestionnaireRepository } = await import('@/components/hosted/questionnaire-repository');
        const head = await createQuestionnaireRepository(project.id, transport).head(current);
        if (head === undefined || !current()) { release(); return; }
        revision = head?.revision ?? 0;
      } catch (failure) {
        if (current()) notStarted(job.id, `无法读取项目当前的问卷版本，本次未发起生成请求（${reason(failure)}）`);
        release();
        return;
      }
      if(!routeStillConfirmed()) { if(current())notStarted(job.id,'起草服务或配置版本已变化，请重新确认后再起草，本次未发起请求。');release();return; }
      let request: QuestionnaireGenerationRequest;
      try {
        const { prepareQuestionnaireGeneration } = await import('@/lib/questionnaire-proposals');
        request = prepareQuestionnaireGeneration(service, brief, revision, true);
      }
      catch (failure) { if (current()) notStarted(job.id, reason(failure)); release(); return; }
      setJob(job.id, 'running', '正在生成问卷草案…', request);
      await run(job.id, project.id, request, { label: service.label, model: service.model }, current);
    })();
  }, [lists, owner, identityEpoch, isCurrentAccount, transport, run, release]);

  const reconcile = useCallback((messageId: string) => {
    const message = threads.find(messageId);
    const job = message?.role === 'agent' ? message.turn.cards?.find((c): c is Job => c.kind === 'job') : undefined;
    if (lock.current || !owner || !job?.request) return;
    lock.current = true;
    setBusy(true);
    const epoch = identityEpoch, current = () => isCurrentAccount(owner, epoch);
    setJob(messageId, 'running', '正在核对原请求…', job.request);
    void run(messageId, job.projectId, job.request, { label: job.serviceLabel, model: job.model }, current);
  }, [owner, identityEpoch, isCurrentAccount, run]);

  const cancel = useCallback((messageId: string) => patchCard(messageId, 'consent', card => ({ ...card, state: 'cancelled' })), []);
  const bring = useCallback((card: ProposalCard) => {
    if (!owner || !isCurrentAccount(owner, identityEpoch)) return;
    const book = threads.view(owner);
    const active = book.threads.find(thread => thread.id === book.active);
    if ((active ? active.projectId : book.draftProject) !== card.projectId) return;
    onProposal({ id: card.proposalId, serviceId: card.serviceId, serviceRevision: card.serviceRevision, model: card.model, design: card.design });
    openRoom('design');
  }, [onProposal, openRoom, owner, identityEpoch, isCurrentAccount]);

  return useMemo(() => ({ account, activeProjectId, lists, busy, preferences, prefer, load, start, submit, cancel, reconcile, bring }), [account, activeProjectId, lists, busy, preferences, prefer, load, start, submit, cancel, reconcile, bring]);
}

/**
 * Headless-compatible consent view kept as an unused harmony export for standalone VM routing tests
 * (`TranscriptExtras.tsx` imports the styled card views from `./generation-cards`, so bundlers tree-shake this out of `/agent`).
 */
export function ConsentCard({ messageId, card, at }: { messageId: string; card: Consent; at: number }) {
  const g = useContext(GenerationContext);
  const auth = useHostedSession();
  const routeOwner = auth.session?.authenticated ? auth.session.user?.id ?? null : null;
  const routePreferences = useSyncExternalStore(subscribeModelPreferences, () => getStageModelPreferences(routeOwner), getServerStageModelPreferences);
  const [brief, setBrief] = useState(card.brief);
  const [projectId, setProjectId] = useState('');
  const filed = useSyncExternalStore(threads.subscribe, () => threads.projectOf(messageId), () => null);
  const ref = useRef<HTMLDivElement>(null), open = card.state === 'open';
  const load = g?.load;
  useEffect(() => { if (open) load?.(); }, [open, load]);
  useEffect(() => { if (open && Date.now() - at < 1500) ref.current?.focus(); }, [open, at]);
  if (!g || !open) return null;
  const { projects } = g.lists, services = g.lists.services.filter(s => s.capabilities.includes('questionnaire'));
  const project = card.projectId
    ? projects.find(p => p.id === card.projectId)?.id ?? ''
    : [projectId, filed].find(id => projects.some(p => p.id === id)) ?? projects[0]?.id ?? '';
  const service = resolveStageModelRoute('survey.questionnaire', services, routePreferences).service?.id ?? '';
  const ready = g.account === 'ready' && g.lists.state === 'ready' && !!brief.trim() && brief.length <= BRIEF_LIMIT && !!project && !!service && !g.busy;
  return <div ref={ref} role="group" aria-label="需要你确认起草问卷请求" tabIndex={0}>
    <label><span>研究需求</span><textarea value={brief} maxLength={BRIEF_LIMIT} rows={3} onChange={e => setBrief(e.target.value)} /></label>
    {g.account === 'ready' && g.lists.state === 'ready' && <>
      <label><span>保存到项目</span><select value={project} disabled={!!card.projectId} onChange={e => setProjectId(e.target.value)}>{projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
      <label><span>起草服务</span><select value={service} onChange={e => setStageModelPreference(routeOwner, 'survey.questionnaire', e.target.value || null)}><option value="" disabled>请选择问卷起草模型</option>{services.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
    </>}
    <button type="button" disabled={!ready} onClick={() => { if (ready) g.submit(messageId, { brief, projectId: project, serviceId: service }); }}>起草（y）</button>
    <button type="button" onClick={() => g.cancel(messageId)}>取消（n）</button>
  </div>;
}
