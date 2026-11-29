'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { usageText } from '@/lib/agent/chat';
import type { AgentAction, Line } from '@/lib/agent/router';
import { Spans } from './Glyphs';
import { Icon } from './icons';
import type { WritingModelStatus } from './StudioCards';
import ReportWorkstation from '@/components/figures/report-workstation/ReportWorkstationLazy';
import type { Message, ModelCall } from './threads';
import styles from './AgentShell.module.css';

type Handlers = {
  onAction: (action: AgentAction) => void;
  onAnswer: (id: string, answer: 'confirmed' | 'cancelled', action?: AgentAction) => void;
  writingModelStatus?: WritingModelStatus;
};

type TranscriptExtrasModule = typeof import('./TranscriptExtras');

let cachedExtras: TranscriptExtrasModule | null = null;
let extrasPromise: Promise<TranscriptExtrasModule> | null = null;

function useTranscriptExtras(needed: boolean): TranscriptExtrasModule | null {
  const [mod, setMod] = useState<TranscriptExtrasModule | null>(() => cachedExtras);
  useEffect(() => {
    if (!needed || cachedExtras) return;
    let cancelled = false;
    extrasPromise ??= import('./TranscriptExtras')
      .then((loaded) => {
        cachedExtras = loaded;
        return loaded;
      })
      .catch((err) => {
        extrasPromise = null;
        throw err;
      });
    void extrasPromise.then((loaded) => {
      if (!cancelled) setMod(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [needed]);
  return mod ?? cachedExtras;
}

const CleanText = ({ text }: { text: string }) => <Spans line={[{ text }]} at={0} />;
const plainLineText = (line: Line) => line.map((s) => s.text).join('');
const stripHeadingLine = (line: Line, prefixLen: number): Line => {
  const copy = [...line];
  if (!copy.length) return copy;
  copy[0] = { ...copy[0], text: copy[0].text.slice(prefixLen) };
  return copy.filter((s) => s.text.length > 0);
};

function hasRichReplyBlocks(lines: Line[]): boolean {
  for (let i = 0; i < lines.length; i++) {
    const raw = plainLineText(lines[i]).trim();
    if (!raw) continue;
    if (raw === '$$' || (raw.startsWith('$$') && raw.endsWith('$$') && raw.length > 4)) return true;
    if (/^\|.*\|$/u.test(raw)) return true;
  }
  return false;
}

function PlainReplyBlocks({ lines, at }: { lines: Line[]; at: number }) {
  const nodes: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const full = plainLineText(line);
    const raw = full.trim();
    if (!raw || /^---+$/.test(raw)) continue;

    const headingMatch = /^(#{1,4})\s+/u.exec(full);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const trimmedLine = stripHeadingLine(line, headingMatch[0].length);
      if (level <= 2) nodes.push(<h3 key={`h-${i}`} className={styles.replyH2}><Spans line={trimmedLine} at={at} /></h3>);
      else nodes.push(<h4 key={`h-${i}`} className={styles.replyH3}><Spans line={trimmedLine} at={at} /></h4>);
      continue;
    }

    if (/^>\s?/u.test(raw)) {
      const prefixMatch = /^>\s?/u.exec(full);
      const trimmedLine = prefixMatch ? stripHeadingLine(line, prefixMatch[0].length) : line;
      nodes.push(<blockquote key={`bq-${i}`} className={styles.replyQuote}><Spans line={trimmedLine} at={at} /></blockquote>);
      continue;
    }

    nodes.push(<p key={`p-${i}`}><Spans line={line} at={at} /></p>);
  }
  return <>{nodes}</>;
}

/**
 * One conversation, in a centred column inside the shell's scroll area. It follows new replies unless the reader has
 * scrolled back to read; sending always brings the reader back down. Its handlers are stable, so it re-renders only
 * when the conversation does.
 */
export default memo(function Transcript({ messages, scrollRef, activeCallIds, workInPaper = false, ...handlers }: {
  messages: Message[]; scrollRef: RefObject<HTMLDivElement | null>; activeCallIds: ReadonlySet<string>; workInPaper?: boolean;
} & Handlers) {
  const pinned = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => { pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [scrollRef]);
  useLayoutEffect(() => {
    const el = scrollRef.current, last = messages.at(-1);
    if (el && (pinned.current || last?.role === 'user' || last?.role === 'pending')) { el.scrollTop = el.scrollHeight; pinned.current = true; }
  }, [messages, scrollRef]);
  return <div className={styles.column} role="log" aria-label="对话记录" aria-live="polite" aria-relevant="additions">
    {messages.map(message => <MessageView key={message.id} message={message}
      active={activeCallIds.has(message.id)} showWork={!workInPaper && (message === messages.at(-1))} {...handlers} />)}
  </div>;
});

function MessageView({ message, active, showWork, onAction, onAnswer, writingModelStatus }: { message: Message; active: boolean; showWork: boolean } & Handlers) {
  const isAgent = message.role === 'agent';
  const hasTools = isAgent && !!message.toolCalls?.length;
  const hasCards = isAgent && !!message.turn.cards?.length;
  const hasRichReply = isAgent && hasRichReplyBlocks(message.turn.lines);
  const extras = useTranscriptExtras(hasTools || hasCards || hasRichReply);

  if (message.role === 'user') return <div className={`${styles.message} ${styles.user}`}><p>{message.text}</p></div>;
  if (message.role === 'pending') return <div className={styles.message} data-role="agent" data-live="true"><div className={styles.reply}>
    {showWork ? <ReportWorkstation inline kind="research" heading="正在查询知识镜"
      state={{ phase: 'writing', detail: message.query, completed: 0, total: 0 }} />
      : <p>正在查知识镜“<CleanText text={message.query} />”</p>}
  </div></div>;

  const { turn } = message;
  const isLive = active || message.model?.status === 'running';
  return <div className={styles.message} data-role="agent" data-live={isLive ? 'true' : undefined}>
    {message.model && <StepHead model={message.model} at={message.at} active={active} />}
    <div className={styles.reply}>
      {message.reasoning && <details className={styles.reasoningBox}>
        <summary className={styles.reasoningSummary}>
          <span>思维链与研判依据</span>
          <small>{message.reasoning.length} 字</small>
        </summary>
        <div className={styles.reasoningBody}><CleanText text={message.reasoning} /></div>
      </details>}
      {hasTools && (extras
        ? <extras.ToolCallLedger items={message.toolCalls!} onAction={onAction} />
        : <p className={styles.fieldNote} role="status" aria-live="polite">正在载入工具协同记录…</p>)}
      {showWork && active && message.model?.status === 'running' && !hasTools && <ReportWorkstation inline
        heading="正在等待模型返回" state={{ phase: 'writing', detail: message.model.service, completed: 0, total: 0 }} />}
      {hasRichReply && extras
        ? <extras.RichReplyBlocks lines={turn.lines} at={message.at} />
        : <PlainReplyBlocks lines={turn.lines} at={message.at} />}
      {hasCards && (extras
        ? turn.cards!.map((card, i) => <extras.TurnCard key={i} card={card} message={message} onAction={onAction} onAnswer={onAnswer} writingModelStatus={writingModelStatus} />)
        : <p className={styles.fieldNote} role="status" aria-live="polite">正在载入对话交互卡片…</p>)}
      {!!turn.chips?.length && <div className={styles.chips}>
        {turn.chipsLabel && <span className={styles.chipsLabel}><CleanText text={turn.chipsLabel} /></span>}
        {turn.chips.map((chip, i) => <button key={i} type="button" className={`${styles.chip} ${chip.primary ? styles.chipPrimary : ''}`} onClick={() => onAction(chip.action)}><CleanText text={chip.label} /></button>)}
      </div>}
    </div>
  </div>;
}

const STEP_STATE: Record<NonNullable<ModelCall['status']>, string> = { running: '进行中', ready: '完成', failed: '未完成', unknown: '待核对', refused: '未发出' };
/**
 * A model call as a step of the work: what it is doing, through which service, how long it has run and, once settled,
 * what it cost in tokens as the provider reported them.
 */
function StepHead({ model, at, active }: { model: ModelCall; at: number; active: boolean }) {
  const status = model.status === 'running' && !active ? 'unknown' : model.status ?? 'ready';
  return <div className={styles.stepHead} data-status={status}>
    <span className={styles.stepIcon} aria-hidden="true">{status === 'running' ? <i /> : status === 'ready' ? <Icon name="check" /> : '!'}</span>
    <span className={styles.stepText}>第 {model.step} 步 · {model.service}{model.modelName ? <small>{model.modelName}</small> : null}</span>
    <span className={styles.spacer} />
    <span className={styles.stepStatePill}>
      {status === 'running' ? <Elapsed since={at} /> : <span>{STEP_STATE[status]}{model.latencyMs ? ` · ${(model.latencyMs / 1000).toFixed(1)}s` : ''}</span>}
    </span>
    {model.usage && <span className={styles.stepCost} title="服务商返回的输入与输出词元用量">{usageText(model.usage)}</span>}
  </div>;
}
/** Seconds since a call was sent, while it is still running in this visit; a stale one from an earlier visit just says so. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const seconds = Math.max(0, Math.round((now - since) / 1000));
  return <span aria-live="off">{seconds > 600 ? '等待回执' : `已用 ${seconds} 秒`}</span>;
}
