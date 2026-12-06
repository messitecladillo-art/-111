'use client';

import type { AgentTurn } from '@/lib/agent/router';
import type { ThreadAttachment } from '@/lib/agent/chat-attachments';

export type ToolExecution = {
  id: string;
  tool: string;
  label: string;
  args?: Record<string, unknown>;
  status: 'running' | 'done' | 'awaiting_confirm' | 'error';
  durationMs?: number;
  summary?: string;
  resultText?: string;
  action?: NonNullable<AgentTurn['chips']>[number]['action'];
};

export type Message = (
  | { id: string; at: number; role: 'user'; text: string; attachments?: ThreadAttachment[] }
  | {
      id: string;
      at: number;
      role: 'agent';
      turn: AgentTurn;
      answered?: 'confirmed' | 'cancelled';
      model?: ModelCall;
      toolCalls?: ToolExecution[];
      reasoning?: string;
    }
  | { id: string; at: number; role: 'pending'; query: string; explicit: boolean }
) & { rev?: number };

export type ModelCall = {
  service: string;
  step: number;
  status?: 'running' | 'ready' | 'failed' | 'unknown' | 'refused';
  serviceId?: string;
  serviceRevision?: number;
  provider?: string;
  modelName?: string;
  reportRunId?: string;
  usage?: { inputTokens: number; outputTokens: number };
  latencyMs?: number;
};

export type Thread = {
  id: string;
  title: string;
  titledAt?: number;
  projectId: string | null;
  filedAt?: number;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
};

export type Book = { threads: Thread[]; active: string | null; draftProject: string | null };
type Stored = { threads: Thread[]; active: string | null; removed: string[] };

const PREFIX = 'evix.agent.threads.v1:';
const TRANSCRIPT = 'evix.agent.transcript.v2';
const LEGACY = ['evix.agent.transcript.v1', TRANSCRIPT];
const DRAFT_PROJECT_PREFIX = 'evix.agent.draft-project.v1:';
const MESSAGE_LIMIT = 160;
const THREAD_LIMIT = 60;
const REMOVED_LIMIT = 200;
const MAX_KEPT_PREVIEW_MESSAGES = 4;
const MAX_KEPT_PREVIEW_URI_CHARS = 60_000;
const EMPTY: Book = { threads: [], active: null, draftProject: null };

let owner: string | null = null;
let book: Book = EMPTY;
let removed: string[] = [];
let listening = false;
const listeners = new Set<() => void>();

const SAFE_ATTACHMENT_IMG_RE = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+=*$/u;
const CLEAN_ATTACHMENT_NAME_RE = /[<>:"/\\|?*\u0000-\u001f\u3010\u3011\u300c\u300d\u300e\u300f]/gu;

function cleanAttachments(raw: unknown, allowPreview: boolean): ThreadAttachment[] | undefined {
  if (!Array.isArray(raw) || !raw.length) return undefined;
  const out: ThreadAttachment[] = [];
  for (const item of raw.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Partial<ThreadAttachment>;
    if (typeof a.id !== 'string' || !a.id || typeof a.name !== 'string' || !a.name.trim()) continue;
    const preview =
      allowPreview &&
      !a.ephemeral &&
      typeof a.previewDataUrl === 'string' &&
      a.previewDataUrl.length <= MAX_KEPT_PREVIEW_URI_CHARS &&
      SAFE_ATTACHMENT_IMG_RE.test(a.previewDataUrl)
        ? a.previewDataUrl
        : undefined;
    out.push({
      id: a.id.slice(0, 100),
      name: a.name.replace(CLEAN_ATTACHMENT_NAME_RE, '').trim().slice(0, 140) || '未命名文件',
      category: typeof a.category === 'string' ? (a.category as ThreadAttachment['category']) : 'file',
      mime: typeof a.mime === 'string' && a.mime ? a.mime.slice(0, 80) : 'application/octet-stream',
      ...(typeof a.sizeBytes === 'number' && Number.isFinite(a.sizeBytes) ? { sizeBytes: a.sizeBytes } : {}),
      origin: typeof a.origin === 'string' && a.origin ? a.origin.slice(0, 60) : '本地文件',
      ...(typeof a.artifactId === 'string' ? { artifactId: a.artifactId } : {}),
      ...(typeof a.artifactVersion === 'number' ? { artifactVersion: a.artifactVersion } : {}),
      ...(typeof a.artifactHash === 'string' ? { artifactHash: a.artifactHash } : {}),
      ...(preview ? { previewDataUrl: preview } : {}),
      ...(typeof a.excerpt === 'string' && a.excerpt.trim() ? { excerpt: a.excerpt.slice(0, 160) } : {}),
      ...(a.ephemeral === true ? { ephemeral: true } : {}),
    });
  }
  return out.length ? out : undefined;
}

const validMessage = (m: unknown): m is Message =>
  !!m
  && typeof m === 'object'
  && typeof (m as Message).id === 'string'
  && typeof (m as Message).at === 'number'
  && (((m as Message).role === 'user' && typeof (m as { text?: unknown }).text === 'string')
    || ((m as Message).role === 'agent' && Array.isArray((m as { turn?: { lines?: unknown } }).turn?.lines)));

function sanitizeMessage(m: Message): Message {
  if (m.role !== 'user' || !m.attachments) return m;
  const cleaned = cleanAttachments(m.attachments, true);
  if (!cleaned) {
    const rest = { ...m };
    delete rest.attachments;
    return rest;
  }
  return { ...m, attachments: cleaned };
}

function validThread(t: unknown): Thread | null {
  const v = t as Partial<Thread> | null;
  if (!v || typeof v.id !== 'string' || typeof v.title !== 'string' || !Array.isArray(v.messages) || typeof v.createdAt !== 'number' || typeof v.updatedAt !== 'number') return null;
  return {
    id: v.id,
    title: v.title.slice(0, 80),
    ...(typeof v.titledAt === 'number' ? { titledAt: v.titledAt } : {}),
    projectId: typeof v.projectId === 'string' ? v.projectId : null,
    ...(typeof v.filedAt === 'number' ? { filedAt: v.filedAt } : {}),
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
    messages: v.messages.filter(validMessage).slice(-MESSAGE_LIMIT).map(sanitizeMessage),
  };
}

const storage = (id: string): Storage | null => {
  try { return id === 'guest' ? window.sessionStorage : window.localStorage; } catch { return null; }
};

function read(id: string): Stored {
  try {
    const value = JSON.parse(storage(id)?.getItem(PREFIX + id) ?? 'null') as { threads?: unknown; active?: unknown; removed?: unknown } | null;
    const list = Array.isArray(value?.threads) ? value.threads.map(validThread).filter((t): t is Thread => !!t) : [];
    const active = typeof value?.active === 'string' && list.some(t => t.id === value.active) ? value.active : null;
    const gone = Array.isArray(value?.removed) ? value.removed.filter((r): r is string => typeof r === 'string') : [];
    return { threads: list, active, removed: gone };
  } catch {
    return { threads: [], active: null, removed: [] };
  }
}

const PENDING_ARCHIVAL_SPAN_RE = /^正在将 \d+ 张图片核验并同步至素材架…$/u;
const EPHEMERAL_MEMORY_SPAN_RE =
  /^其中 \d+ 张图片已(?:暂存在本页内存中，打开素材架启用临时空间后将自动导入|收存至本页临时素材架（关闭或刷新页面后清空）)。$/u;

function collectEphemeralAttachmentIds(messages: readonly Message[]): Set<string> {
  const ids = new Set<string>();
  for (const m of messages) {
    if (m.role !== 'user' || !m.attachments?.length) continue;
    for (const a of m.attachments) {
      if (a.ephemeral) ids.add(a.id);
    }
  }
  return ids;
}

function shelfChipTarget(href: string): { id: string; temp: boolean } | null {
  if (href.startsWith('#evix-file/shelf-temp/')) {
    const raw = href.slice('#evix-file/shelf-temp/'.length);
    try { return { id: decodeURIComponent(raw), temp: true }; } catch { return { id: raw, temp: true }; }
  }
  if (href.startsWith('#evix-file/shelf/')) {
    const raw = href.slice('#evix-file/shelf/'.length);
    try { return { id: decodeURIComponent(raw), temp: false }; } catch { return { id: raw, temp: false }; }
  }
  return null;
}

function settlePendingArchivalForStorage(m: Message, ephemeralIds?: ReadonlySet<string>): Message {
  if (m.role !== 'agent') return m;
  let changed = false;
  let hadStatusSpan = false;
  const lines = m.turn.lines.map(line =>
    line.map(span => {
      if (PENDING_ARCHIVAL_SPAN_RE.test(span.text)) {
        changed = true;
        hadStatusSpan = true;
        return { ...span, text: '页面刷新时图片同步未完成，请打开素材架确认或重新导入。' };
      }
      if (EPHEMERAL_MEMORY_SPAN_RE.test(span.text)) {
        changed = true;
        hadStatusSpan = true;
        return { ...span, text: '本页临时内存中的图片随页面刷新已清空，如需使用请重新拖入或导入。' };
      }
      return span;
    }),
  );
  let removedEphemeralChip = false;
  let keptChips = m.turn.chips;
  if (m.turn.chips?.length) {
    const filtered = m.turn.chips.filter(c => {
      if (c.action.type !== 'href') return true;
      const target = shelfChipTarget(c.action.href);
      if (!target) return true;
      if (target.temp || ephemeralIds?.has(target.id)) {
        removedEphemeralChip = true;
        return false;
      }
      return true;
    });
    if (filtered.length !== m.turn.chips.length) {
      changed = true;
      keptChips = filtered;
    }
  }
  if (!changed) return m;
  const nextLines =
    removedEphemeralChip && !hadStatusSpan
      ? [...lines, [{ text: '本页临时素材架中的图片引用随页面刷新已失效，如需使用请重新导入。', mark: 'dim' as const }]]
      : lines;
  const nextTurn = { ...m.turn, lines: nextLines };
  if (keptChips && keptChips.length) nextTurn.chips = keptChips;
  else {
    delete nextTurn.chips;
    delete nextTurn.chipsLabel;
  }
  return { ...m, turn: nextTurn };
}

function kept(thread: Thread): Thread {
  const ephemeralIds = collectEphemeralAttachmentIds(thread.messages);
  const pruned = thread.messages
    .filter(m => m.role !== 'pending')
    .map(m => {
      const next = m.role === 'agent' && m.model?.reportRunId && m.model.status === 'running' ? { ...m, model: { ...m.model, status: 'unknown' as const } } : m;
      return settlePendingArchivalForStorage(next, ephemeralIds);
    });
  let keptPreviews = 0;
  let keptUserAttachmentPreviews = 0;
  for (let i = pruned.length - 1; i >= 0; i--) {
    const msg = pruned[i];
    if (msg.role === 'user' && msg.attachments?.length) {
      const allowUserPreview = keptUserAttachmentPreviews < MAX_KEPT_PREVIEW_MESSAGES;
      const cleaned = cleanAttachments(msg.attachments, allowUserPreview);
      if (cleaned?.some(a => a.previewDataUrl)) keptUserAttachmentPreviews += 1;
      pruned[i] = cleaned ? { ...msg, attachments: cleaned } : { ...msg, attachments: undefined };
      continue;
    }
    if (msg.role !== 'agent' || !msg.turn.cards?.some(c => c.kind === 'tool' && typeof c.previewSvgDataUri === 'string')) continue;
    const allow = keptPreviews < MAX_KEPT_PREVIEW_MESSAGES;
    let keptHere = false;
    const cards = msg.turn.cards.map(card => {
      if (card.kind !== 'tool' || !card.previewSvgDataUri) return card;
      if (allow && card.previewSvgDataUri.length <= MAX_KEPT_PREVIEW_URI_CHARS) {
        keptHere = true;
        return card;
      }
      const rest = { ...card };
      delete rest.previewSvgDataUri;
      delete rest.previewAlt;
      return rest;
    });
    if (keptHere) keptPreviews += 1;
    pruned[i] = { ...msg, turn: { ...msg.turn, cards } };
  }
  return { ...thread, messages: pruned };
}

const readDraftProject = (id: string): string | null => {
  try { return window.sessionStorage.getItem(DRAFT_PROJECT_PREFIX + id); } catch { return null; }
};

function persist() {
  if (owner === null) return;
  try {
    const key = DRAFT_PROJECT_PREFIX + owner;
    if (book.draftProject) window.sessionStorage.setItem(key, book.draftProject);
    else window.sessionStorage.removeItem(key);
  } catch { /* Tab storage unavailable. */ }
  try {
    storage(owner)?.setItem(PREFIX + owner, JSON.stringify({ threads: book.threads.map(kept), active: book.active, removed }));
  } catch { /* Persistent storage unavailable. */ }
}

const notify = () => { for (const fn of listeners) fn(); };
const version = (m: Message) => m.rev ?? m.at;

function mergeThread(mine: Thread, theirs: Thread): Thread {
  const messages = [...mine.messages], shared = new Set(theirs.messages.map(m => m.id));
  let after = -1;
  for (const m of theirs.messages) {
    const at = messages.findIndex(item => item.id === m.id);
    if (at >= 0) {
      if (version(m) > version(messages[at])) messages[at] = m;
      after = at;
      continue;
    }
    let slot = after + 1;
    while (slot < messages.length && !shared.has(messages[slot].id) && messages[slot].at <= m.at) slot++;
    messages.splice(slot, 0, m);
    after = slot;
  }
  const filed = (theirs.filedAt ?? 0) > (mine.filedAt ?? 0) ? theirs : mine;
  const titled = (theirs.titledAt ?? 0) > (mine.titledAt ?? 0) ? theirs : mine;
  return {
    ...mine,
    title: titled.title,
    ...(titled.titledAt !== undefined ? { titledAt: titled.titledAt } : {}),
    projectId: filed.projectId,
    ...(filed.filedAt !== undefined ? { filedAt: filed.filedAt } : {}),
    createdAt: Math.min(mine.createdAt, theirs.createdAt),
    updatedAt: Math.max(mine.updatedAt, theirs.updatedAt),
    messages: messages.slice(-MESSAGE_LIMIT),
  };
}

function reconcile(mine: Book, stored: Stored): { book: Book; removed: string[] } {
  const gone = new Set([...stored.removed, ...removed]);
  const theirs = new Map(stored.threads.map(t => [t.id, t]));
  const own = new Set(mine.threads.map(t => t.id));
  const merged = [
    ...mine.threads.filter(t => !gone.has(t.id)).map(t => { const o = theirs.get(t.id); return o ? mergeThread(t, o) : t; }),
    ...stored.threads.filter(t => !own.has(t.id) && !gone.has(t.id)),
  ].sort((a, b) => b.createdAt - a.createdAt).slice(0, THREAD_LIMIT);
  return {
    book: { threads: merged, active: merged.some(t => t.id === mine.active) ? mine.active : null, draftProject: mine.draftProject },
    removed: [...gone].slice(-REMOVED_LIMIT),
  };
}

function holdsMore(stored: Stored): boolean {
  if (removed.some(id => !stored.removed.includes(id))) return true;
  const theirs = new Map(stored.threads.map(t => [t.id, t]));
  return book.threads.some(t => {
    const other = theirs.get(t.id);
    if (!other || (t.filedAt ?? 0) > (other.filedAt ?? 0) || (t.titledAt ?? 0) > (other.titledAt ?? 0)) return true;
    const versions = new Map(other.messages.map(m => [m.id, version(m)]));
    return kept(t).messages.some(m => !versions.has(m.id) || version(m) > versions.get(m.id)!);
  });
}

function commit(next: Book) {
  if (owner === null) book = next;
  else ({ book, removed } = reconcile(next, read(owner)));
  persist();
  notify();
}

function adopt(event: StorageEvent) {
  if (owner === null || owner === 'guest' || event.key !== PREFIX + owner) return;
  const stored = read(owner);
  ({ book, removed } = reconcile(book, stored));
  if (holdsMore(stored)) persist();
  notify();
}

const SLASH_TITLE_LABELS: Readonly<Record<string, string>> = {
  硅基推演: '硅基预演会话',
  silicon: '硅基预演会话',
  theater: '硅基预演会话',
  全报告: '整稿起草会话',
  fullreport: '整稿起草会话',
  铸造: '教学模拟研究',
  demo: '教学模拟研究',
  绘图: '图表创作会话',
  chart: '图表创作会话',
  编程: '统计脚本会话',
  code: '统计脚本会话',
  撰稿: '章节撰稿会话',
  compose: '章节撰稿会话',
  自主探索: '深度数据探索',
  autonomous: '深度数据探索',
  照度: '证据完备度核查',
  status: '证据完备度核查',
  盲区: '实证盲区排查',
  blind: '实证盲区排查',
  来处: '图表证据溯源',
  trace: '图表证据溯源',
  印鉴: '循证核验印鉴',
  备赛: '备赛进度规划',
  结果: '分析结果核对',
  写入: '结果写入报告',
  写报告: '报告进度规划',
  起草: '章节起草会话',
  生成: '问卷生成会话',
  查: '方法词条检索',
  帮助: '工作台使用指南',
};
const TITLE_MAX = 24;
const TITLE_MIN_CUT = 10;
const TITLE_SENTENCE_END_RE = /[。！？!?]/u;
const TITLE_BOUNDARY_RE = /[。！？!?；;，,、：:\s]/u;

function formatSmartTitle(rawText: string): string {
  let text = rawText.replace(/\s+/gu, ' ').trim();
  if (!text) return '新对话';
  const slashMatch = /^[/／]([^\s]+)(?:\s+(.*))?$/u.exec(text);
  if (slashMatch) {
    const cmd = slashMatch[1];
    const arg = (slashMatch[2] ?? '').trim();
    const mapped = SLASH_TITLE_LABELS[cmd] ?? SLASH_TITLE_LABELS[cmd.toLowerCase()];
    if (!arg) text = mapped ?? cmd;
    else if (arg.length >= 4) text = arg;
    else text = `${mapped ? mapped.replace(/会话$/u, '') : cmd} · ${arg}`;
  }
  if (text.length <= TITLE_MAX) return text;
  const head = text.slice(0, TITLE_MAX);
  for (let i = head.length - 1; i >= TITLE_MIN_CUT; i--) {
    const ch = head[i];
    if (!TITLE_BOUNDARY_RE.test(ch)) continue;
    const trimmed = head.slice(0, i).replace(/[，,、：:；;\s]+$/u, '').trim();
    if (!trimmed) continue;
    return TITLE_SENTENCE_END_RE.test(ch) ? `${trimmed}${ch}` : `${trimmed}…`;
  }
  return `${text.slice(0, TITLE_MAX - 1).trimEnd()}…`;
}

const titleOf = (messages: Message[]) => {
  const first = messages.find(m => m.role === 'user');
  if (!first || first.role !== 'user') return '新对话';
  if (first.text.trim()) return formatSmartTitle(first.text);
  const attName = first.attachments?.[0]?.name;
  return attName ? formatSmartTitle(attName) : '新对话';
};

function carriedOver(id: string): Thread | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(TRANSCRIPT) ?? 'null') as { owner?: unknown; messages?: unknown } | null;
    const messages = value?.owner === id && Array.isArray(value.messages) ? value.messages.filter(validMessage).slice(-MESSAGE_LIMIT) : [];
    return messages.length
      ? { id: crypto.randomUUID(), title: titleOf(messages), projectId: null, createdAt: messages[0].at, updatedAt: messages[messages.length - 1].at, messages }
      : null;
  } catch {
    return null;
  }
}

const inThread = (messageId: string) => book.threads.find(t => t.messages.some(m => m.id === messageId));
const withThread = (thread: Thread, messages: Message[]): Book => ({
  ...book,
  threads: book.threads.map(t => (t.id === thread.id ? { ...thread, messages: messages.slice(-MESSAGE_LIMIT), updatedAt: Date.now() } : t)),
});
const filing = (thread: Thread, projectId: string | null): Thread => ({ ...thread, projectId, filedAt: Date.now() });

export const threads = {
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  view: (id: string | null): Book => (id === owner ? book : EMPTY),
  serverSnapshot: () => EMPTY,
  bind(id: string) {
    if (!listening) { window.addEventListener('storage', adopt); listening = true; }
    if (owner === id) return;
    const restored = read(id), earlier = carriedOver(id);
    const unbound = owner === null || (owner === 'guest' && id !== 'guest') ? book : EMPTY;
    const visited = id === 'guest' ? null : read('guest');
    owner = id;
    removed = restored.removed;
    for (const key of [...LEGACY, ...(visited?.threads.length ? [PREFIX + 'guest'] : [])]) {
      try { window.sessionStorage.removeItem(key); } catch { /* Ignore */ }
    }
    const stripGuestEphemeral = (t: Thread): Thread => {
      if (id === 'guest') return t;
      const ephemeralIds = collectEphemeralAttachmentIds(t.messages);
      return {
        ...t,
        messages: t.messages.map(m => {
          if (m.role === 'user' && m.attachments?.some(a => a.ephemeral && a.previewDataUrl)) {
            return { ...m, attachments: cleanAttachments(m.attachments, true) };
          }
          return settlePendingArchivalForStorage(m, ephemeralIds);
        }),
      };
    };
    const carried = new Map(
      [...(visited?.threads ?? []), ...(earlier ? [earlier] : []), ...unbound.threads]
        .map(stripGuestEphemeral)
        .map(t => [t.id, t]),
    );
    const wanted = [unbound.active, earlier?.id, visited?.active, restored.active];
    commit({ threads: [...carried.values()], active: wanted.find(Boolean) ?? null, draftProject: readDraftProject(id) });
    const open = wanted.find(t => t && book.threads.some(held => held.id === t)) ?? null;
    if (open !== book.active) commit({ ...book, active: open });
  },
  draft(projectId: string | null = null) { commit({ ...book, active: null, draftProject: projectId }); },
  select(id: string) { if (book.threads.some(t => t.id === id)) commit({ ...book, active: id }); },
  remove(id: string) {
    const target = book.threads.find(t => t.id === id);
    removed = [...removed.filter(r => r !== id), id].slice(-REMOVED_LIMIT);
    commit({
      ...book,
      threads: book.threads.filter(t => t.id !== id),
      active: book.active === id ? null : book.active,
      draftProject: book.active === id ? (target?.projectId ?? book.draftProject) : book.draftProject,
    });
  },
  rename(id: string, title: string) {
    const name = tidyTitle(title);
    if (name && book.threads.some(t => t.id === id && t.title !== name)) {
      commit({ ...book, threads: book.threads.map(t => (t.id === id ? { ...t, title: name, titledAt: Date.now() } : t)) });
    }
  },
  setProject(projectId: string | null) {
    const active = book.threads.find(t => t.id === book.active);
    if (projectId === null) {
      commit(active ? { ...book, threads: book.threads.map(t => (t.id === active.id ? filing(t, null) : t)), draftProject: null } : { ...book, draftProject: null });
      return;
    }
    if (active?.projectId === projectId) {
      if (book.draftProject !== null) commit({ ...book, draftProject: null });
      return;
    }
    const latest = [...book.threads].filter(t => t.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    commit(latest ? { ...book, active: latest.id, draftProject: null } : { ...book, active: null, draftProject: projectId });
  },
  append(messages: Message[]) {
    const active = book.threads.find(t => t.id === book.active);
    if (active) { commit(withThread(active, [...active.messages, ...messages])); return; }
    const now = Date.now();
    const thread: Thread = { id: crypto.randomUUID(), title: titleOf(messages), projectId: book.draftProject, filedAt: now, createdAt: now, updatedAt: now, messages: messages.slice(-MESSAGE_LIMIT) };
    commit({ threads: [thread, ...book.threads], active: thread.id, draftProject: null });
  },
  appendAfter(messageId: string, message: Message) {
    const thread = inThread(messageId);
    if (thread) commit(withThread(thread, [...thread.messages, message]));
  },
  patch(messageId: string, change: (message: Message) => Message) {
    const thread = inThread(messageId);
    if (thread) commit(withThread(thread, thread.messages.map(m => (m.id === messageId ? { ...change(m), rev: Date.now() } : m))));
  },
  renameAttachment(messageId: string, attachmentId: string, nextName: string) {
    const clean = nextName.replace(CLEAN_ATTACHMENT_NAME_RE, '').replace(/\s+/gu, ' ').trim().slice(0, 140);
    if (!clean) return;
    const thread = inThread(messageId);
    if (!thread) return;
    let changed = false;
    const updatedMessages = thread.messages.map(m => {
      if (m.id !== messageId || m.role !== 'user' || !m.attachments?.length) return m;
      const nextAtts = m.attachments.map(att => {
        if (att.id !== attachmentId || att.name === clean) return att;
        changed = true;
        return { ...att, name: clean };
      });
      return changed ? { ...m, attachments: nextAtts, rev: Date.now() } : m;
    });
    if (changed) commit(withThread(thread, updatedMessages));
  },
  find: (messageId: string): Message | undefined => inThread(messageId)?.messages.find(m => m.id === messageId),
  threadOf: (messageId: string): Thread | undefined => inThread(messageId),
  projectOf: (messageId: string): string | null => inThread(messageId)?.projectId ?? null,
  file(messageId: string, projectId: string) {
    const thread = inThread(messageId);
    if (thread && !thread.projectId) commit({ ...book, threads: book.threads.map(t => (t.id === thread.id ? filing(t, projectId) : t)) });
  },
};

export const tidyTitle = (title: string) => title.replace(/\s+/gu, ' ').trim().slice(0, 80);
export const stamp = () => ({ id: crypto.randomUUID(), at: Date.now() });
