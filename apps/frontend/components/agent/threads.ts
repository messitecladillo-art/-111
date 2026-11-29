'use client';

import type { AgentTurn } from '@/lib/agent/router';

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
  | { id: string; at: number; role: 'user'; text: string }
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

const validMessage = (m: unknown): m is Message =>
  !!m
  && typeof m === 'object'
  && typeof (m as Message).id === 'string'
  && typeof (m as Message).at === 'number'
  && (((m as Message).role === 'user' && typeof (m as { text?: unknown }).text === 'string')
    || ((m as Message).role === 'agent' && Array.isArray((m as { turn?: { lines?: unknown } }).turn?.lines)));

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
    messages: v.messages.filter(validMessage).slice(-MESSAGE_LIMIT),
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

function kept(thread: Thread): Thread {
  const pruned = thread.messages
    .filter(m => m.role !== 'pending')
    .map(m => (m.role === 'agent' && m.model?.reportRunId && m.model.status === 'running' ? { ...m, model: { ...m.model, status: 'unknown' as const } } : m));
  let keptPreviews = 0;
  for (let i = pruned.length - 1; i >= 0; i--) {
    const msg = pruned[i];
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

const titleOf = (messages: Message[]) => {
  const first = messages.find(m => m.role === 'user');
  return first && first.role === 'user' ? first.text.replace(/\s+/gu, ' ').trim().slice(0, 30) || '新对话' : '新对话';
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
    const carried = new Map([...(visited?.threads ?? []), ...(earlier ? [earlier] : []), ...unbound.threads].map(t => [t.id, t]));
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
