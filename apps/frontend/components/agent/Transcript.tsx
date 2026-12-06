'use client';

import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { usageText } from '@/lib/agent/chat';
import type { AgentAction, Line } from '@/lib/agent/router';
import { Spans } from './Glyphs';
import { Icon } from './icons';
import type { WritingModelStatus } from './StudioCards';
import ReportWorkstation from '@/components/figures/report-workstation/ReportWorkstationLazy';
import type { ThreadAttachment } from '@/lib/agent/chat-attachments';
import type { Message, ModelCall } from './threads';
import styles from './AgentShell.module.css';

const SAFE_IMG_DATA_RE = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/u;
const KNOWN_FILE_EXT_RE = /\.(png|jpe?g|webp|svg|csv|tsv|xlsx|sav|pdf|docx|pptx|txt|md|json)$/iu;
const FORBIDDEN_FILE_CHARS_RE = /[<>:"/\\|?*\u0000-\u001f\u3010\u3011\u300c\u300d\u300e\u300f]/gu;
const ATT_CAT_LABELS: Record<string, string> = {
  image: '图片', dataset: '数据表', document: '文档', chart: '图表', table: '三线表',
  cover: '封面', frame: '页框', diagram: '示意图', text: '文稿', file: '文件',
};

function splitAttStemExt(name: string): { stem: string; ext: string } {
  const m = KNOWN_FILE_EXT_RE.exec(name.trim());
  if (!m || m.index === 0) return { stem: name.trim(), ext: '' };
  return { stem: name.trim().slice(0, m.index), ext: name.trim().slice(m.index) };
}

function safeRenameAtt(current: string, raw: string): string {
  const clean = raw.replace(FORBIDDEN_FILE_CHARS_RE, '').replace(/\s+/gu, ' ').trim();
  if (!clean) return current;
  const orig = splitAttStemExt(current), next = splitAttStemExt(clean);
  const stem = (next.ext ? next.stem : clean).replace(/^\.+|\.+$/gu, '').trim();
  if (!stem) return current;
  const ext = next.ext || orig.ext;
  return `${stem.slice(0, Math.max(1, 140 - ext.length)).trimEnd()}${ext}`;
}

function compactSize(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type Handlers = {
  onAction: (action: AgentAction) => void;
  onAnswer: (id: string, answer: 'confirmed' | 'cancelled', action?: AgentAction) => void;
  onRenameAttachment?: (messageId: string, attachmentId: string, nextName: string) => void;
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

function UserAttachmentChip({
  messageId,
  att,
  onRenameAttachment,
}: {
  messageId: string;
  att: ThreadAttachment;
  onRenameAttachment?: (messageId: string, attachmentId: string, nextName: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(att.name);
  const safeThumb =
    typeof att.previewDataUrl === 'string' &&
    att.previewDataUrl.length <= 4_000_000 &&
    SAFE_IMG_DATA_RE.test(att.previewDataUrl)
      ? att.previewDataUrl
      : null;
  const size = compactSize(att.sizeBytes);
  const sub = [ATT_CAT_LABELS[att.category] ?? '文件', size, att.origin].filter(Boolean).join(' · ');

  const startEdit = () => {
    setDraft(att.name);
    setEditing(true);
  };

  const commit = (raw: string) => {
    setEditing(false);
    const next = safeRenameAtt(att.name, raw);
    if (next === att.name) return;
    onRenameAttachment?.(messageId, att.id, next);
    void import('@/lib/agent/chat-attachments').then(m => m.renameStashedAttachmentFile(att.id, next)).catch(() => {});
  };

  return (
    <div
      className={styles.msgAttachmentChip}
      role="listitem"
      data-editing={editing ? 'true' : undefined}
      onKeyDown={e => {
        if (e.key === 'F2' && onRenameAttachment && !editing) {
          e.preventDefault();
          startEdit();
        }
      }}
    >
      {safeThumb ? (
        // eslint-disable-next-line @next/next/no-img-element -- validated local base64 image thumbnail
        <img src={safeThumb} alt="" className={styles.attachmentThumb} width={28} height={28} />
      ) : (
        <span className={styles.attachmentKindTag} aria-hidden="true">
          {ATT_CAT_LABELS[att.category] ?? '文件'}
        </span>
      )}
      <div className={styles.attachmentMeta}>
        {editing ? (
          <input
            type="text"
            className={styles.attachmentRenameInput}
            autoFocus
            value={draft}
            maxLength={140}
            aria-label={`重命名文件 ${att.name}（回车保存，退出键取消）`}
            onFocus={e => {
              const { stem } = splitAttStemExt(e.currentTarget.value);
              e.currentTarget.setSelectionRange(0, stem.length);
            }}
            onChange={e => setDraft(e.target.value)}
            onBlur={e => commit(e.currentTarget.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commit(e.currentTarget.value);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className={styles.attachmentNameBtn}
            title={`${att.name}（点击或按 F2 重命名）`}
            onClick={startEdit}
            onKeyDown={e => {
              if (e.key === 'F2' && onRenameAttachment && !editing) {
                e.preventDefault();
                e.stopPropagation();
                startEdit();
              }
            }}
          >
            {att.name}
          </button>
        )}
        <span className={styles.attachmentSub}>{sub}</span>
      </div>
    </div>
  );
}

function MessageView({ message, active, showWork, onAction, onAnswer, onRenameAttachment, writingModelStatus }: { message: Message; active: boolean; showWork: boolean } & Handlers) {
  const isAgent = message.role === 'agent';
  const hasTools = isAgent && !!message.toolCalls?.length;
  const hasCards = isAgent && !!message.turn.cards?.length;
  const hasRichReply = isAgent && hasRichReplyBlocks(message.turn.lines);
  const extras = useTranscriptExtras(hasTools || hasCards || hasRichReply);

  if (message.role === 'user') return <div className={`${styles.message} ${styles.user}`}>
    {!!message.attachments?.length && <div className={styles.msgAttachments} role="list" aria-label="随附研究文件，点击文件名可重命名">
      {message.attachments.map(att => <UserAttachmentChip key={att.id} messageId={message.id} att={att} onRenameAttachment={onRenameAttachment} />)}
    </div>}
    {message.text && <p>{message.text}</p>}
  </div>;
  if (message.role === 'pending') return <div className={styles.message} data-role="agent" data-live="true"><div className={styles.reply}>
    {showWork ? <ReportWorkstation inline kind="research" heading="正在查询方法知识库"
      state={{ phase: 'writing', detail: message.query, completed: 0, total: 0 }} />
      : <p>正在查方法知识库“<CleanText text={message.query} />”</p>}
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
