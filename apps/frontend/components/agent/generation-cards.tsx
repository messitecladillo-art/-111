'use client';

import Link from 'next/link';
import { useContext, useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { downloadQuestionnaire } from '@/components/hosted/api-client';
import type { AgentCard } from '@/lib/agent/router';
import {
  getServerStageModelPreferences,
  getStageModelPreferences,
  resolveStageModelRoute,
  setStageModelPreference,
  subscribeModelPreferences,
} from '@/lib/agent/model-routing';
import { QUESTION_TYPES } from '@/lib/questionnaire';
import { BRIEF_LIMIT, GenerationContext } from './generation';
import { threads } from './threads';
import styles from './AgentShell.module.css';

type Consent = Extract<AgentCard, { kind: 'consent' }>;
type Job = Extract<AgentCard, { kind: 'job' }>;
type ProposalCard = Extract<AgentCard, { kind: 'proposal' }>;

/** The double frame: what is sent, where it is saved, and which service runs it. Nothing runs until 起草 (y). */
export function ConsentCard({ messageId, card, at }: { messageId: string; card: Consent; at: number }) {
  const g = useContext(GenerationContext);
  const auth = useHostedSession();
  const routeOwner = auth.session?.authenticated ? auth.session.user?.id ?? null : null;
  const routePreferences = useSyncExternalStore(
    subscribeModelPreferences,
    () => getStageModelPreferences(routeOwner),
    getServerStageModelPreferences,
  );
  const [brief, setBrief] = useState(card.brief);
  const [projectId, setProjectId] = useState('');
  // The conversation's project is followed as it changes, so filing it elsewhere moves the default with it.
  const filed = useSyncExternalStore(threads.subscribe, () => threads.projectOf(messageId), () => null);
  const ref = useRef<HTMLDivElement>(null), open = card.state === 'open';
  const load = g?.load;
  useEffect(() => { if (open) load?.(); }, [open, load]);
  useEffect(() => { if (open && Date.now() - at < 1500) ref.current?.focus(); }, [open, at]);
  if (!g) return null;
  const { projects } = g.lists, services = g.lists.services.filter(s => s.capabilities.includes('questionnaire'));
  // The conversation's own project comes first, as the preferred service does.
  const project = card.projectId
    ? projects.find(p => p.id === card.projectId)?.id ?? ''
    : [projectId, filed].find(id => projects.some(p => p.id === id)) ?? projects[0]?.id ?? '';
  const service = resolveStageModelRoute('survey.questionnaire', services, routePreferences).service?.id ?? '';
  const ready = open && g.account === 'ready' && g.lists.state === 'ready' && !!brief.trim() && brief.length <= BRIEF_LIMIT && !!project && !!service && !g.busy;
  const submit = () => { if (ready) g.submit(messageId, { brief, projectId: project, serviceId: service }); };
  const key = (event: KeyboardEvent) => {
    if (!open || event.target !== event.currentTarget) return;
    if (event.key === 'y' || event.key === 'Y') { event.preventDefault(); submit(); }
    if (event.key === 'n' || event.key === 'N' || event.key === 'Escape') { event.preventDefault(); g.cancel(messageId); }
  };
  return <div ref={ref} className={`${styles.card} ${styles.confirm}`} role="group" aria-label="需要你确认起草问卷请求" tabIndex={open ? 0 : -1} onKeyDown={key}>
    <span className={styles.cardTitle}>待确认 · 起草研究问卷</span>
    {open ? <div className={styles.consentForm}>
      <label className={styles.field}><span>研究需求</span>
        <textarea value={brief} maxLength={BRIEF_LIMIT} rows={3} placeholder="例如了解某城区居民对社区体育设施的使用频率与满意度，为改造优先级排序。" onChange={event => setBrief(event.target.value)} />
        <small>{brief.length} / {BRIEF_LIMIT}</small>
      </label>
      {g.account !== 'ready' ? <p className={styles.fieldNote}>正在核对登录状态…</p>
        : g.lists.state === 'error' ? <p className={styles.fieldError}>读取项目与服务配置未成功（{g.lists.error}） <button type="button" className={styles.chip} onClick={() => g.load(true)}>重试</button></p>
        : g.lists.state !== 'ready' ? <p className={styles.fieldNote}>正在读取你的项目与服务配置…</p>
        : <>
          <label className={styles.field}><span>保存到项目</span>
            {projects.length ? <select value={project} disabled={!!card.projectId} onChange={event => setProjectId(event.target.value)}>
              {!project && <option value="">当前项目不可用</option>}
              {projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select>
              : <span className={styles.fieldNote}>还没有项目。<Link href="/projects">新建项目 ↗</Link></span>}
          </label>
          <label className={styles.field}><span>起草服务</span>
            {services.length ? <select value={service} onChange={event => setStageModelPreference(routeOwner, 'survey.questionnaire', event.target.value || null)}><option value="" disabled>请选择问卷起草模型</option>{services.map(s => <option key={s.id} value={s.id}>{s.label} · {s.model} · v{s.revision}</option>)}</select>
              : <span className={styles.fieldNote}>还没有可用于起草问卷的服务配置。<Link href="/services">前往配置 ↗</Link></span>}
          </label>
        </>}
      <p className={styles.scope}>本次仅发送上方这段研究需求，生成结果存为项目内的待审草案，不会改动现有问卷。</p>
      <div className={styles.cardLinks}>
        <button type="button" className={`${styles.chip} ${styles.chipPrimary}`} disabled={!ready} onClick={submit}>起草（y）</button>
        <button type="button" className={styles.chip} onClick={() => g.cancel(messageId)}>取消（n）</button>
      </div>
    </div> : <p className={styles.answered}>{card.state === 'submitted' ? `已确认起草并保存至“${card.projectTitle ?? '当前项目'}”（由 ${card.serviceLabel ?? '所选服务'} 处理）。` : '已取消，未发起生成请求。'}</p>}
  </div>;
}

const JOB_MARK: Record<Job['status'], string> = { running: '◌', done: '✓', failed: '✕', unknown: '?' };
/** A model call as it happens. An unknown outcome offers a check that replays the original request. */
export function JobCard({ messageId, card }: { messageId: string; card: Job }) {
  const g = useContext(GenerationContext);
  return <div className={`${styles.card} ${styles.job}`} data-status={card.status}>
    <span className={styles.cardTitle}>进度 · 起草问卷 · {card.serviceLabel}</span>
    <p className={styles.jobLine}><b aria-hidden="true">{JOB_MARK[card.status]}</b><span>{card.detail}</span></p>
    {card.status === 'unknown' && card.request && <div className={styles.cardLinks}>
      <button type="button" className={styles.chip} disabled={!g || g.busy} onClick={() => g?.reconcile(messageId)}>核对原请求</button>
    </div>}
  </div>;
}

/** The model's questionnaire as proposed: its stems in cyan, since nothing in it is verified until 问卷设计 applies it. */
export function ProposalView({ card }: { card: ProposalCard }) {
  const g = useContext(GenerationContext), d = card.design;
  return <div className={`${styles.card} ${styles.proposal}`}>
    <span className={styles.cardTitle}>问卷草案 · 待审阅</span>
    <p className={styles.proposalTitle}>{d.title || '未命名问卷'}</p>
    {!!d.objective.trim() && <p className={styles.proposalMeta}>{d.objective}</p>}
    {!!d.population.trim() && <p className={styles.proposalMeta}>面向人群为{d.population}</p>}
    <ol className={styles.proposalItems}>{d.questions.map(q => <li key={q.id}><span>{q.text}</span><small>{QUESTION_TYPES[q.type]}</small></li>)}</ol>
    <p className={styles.proposalFoot}>智能起草建议 · 尚未预测试 · {card.serviceLabel}（{card.model}）· 基于问卷第 {card.inputRevision} 版</p>
    <div className={styles.cardLinks}>
      <button type="button" className={`${styles.chip} ${styles.chipPrimary}`} disabled={g?.activeProjectId !== card.projectId} onClick={() => g?.bring(card)}>带入问卷设计审阅 →</button>
      <Link className={styles.chip} href={`/projects/${encodeURIComponent(card.projectId)}`}>在项目中打开 ↗</Link>
      <button type="button" className={styles.chip} onClick={() => downloadQuestionnaire(d, `${(d.title || '问卷提案').replace(/[\\/:*?"<>|]/g, '-')}.json`)}>导出问卷结构文件</button>
    </div>
  </div>;
}
