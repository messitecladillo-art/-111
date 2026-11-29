import { parseEditorContent, type EditorContent } from '../editor-model.ts';
import type { SerializedVersionEntry } from './report-draft-versions.ts';

const PREFIX = 'evix.agent.report-draft.v1:';
const DELAY = 800;

const projectKey = (owner: string, projectId: string | null) =>
  projectId ? `evix.agent.report-draft.v2:${encodeURIComponent(owner)}:${encodeURIComponent(projectId)}` : PREFIX + owner;

const memoryKey = (owner: string, projectId: string | null) =>
  `${owner === 'guest' ? 'session' : 'local'}:${projectKey(owner, projectId)}`;

const memoryCache = new Map<string, string>();
const memoryVersions = new Map<string, SerializedVersionEntry[]>();

type VersionsModule = typeof import('./report-draft-versions.ts');
let loadedVersionsMod: VersionsModule | null = null;
let versionsModPromise: Promise<VersionsModule> | null = null;

function warmVersionsModule(): Promise<VersionsModule> {
  if (loadedVersionsMod) return Promise.resolve(loadedVersionsMod);
  return (versionsModPromise ??= import('./report-draft-versions.ts')
    .then(mod => (loadedVersionsMod = mod))
    .catch(err => {
      versionsModPromise = null;
      throw err;
    }));
}

const storage = (owner: string): Storage | null => {
  try {
    return owner === 'guest' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
};

const isQuotaOrHeavy = (err: unknown, content: EditorContent, serializedLength: number): boolean => {
  const e = err && typeof err === 'object' ? (err as { name?: string; code?: number }) : null;
  return Boolean(
    e?.name === 'QuotaExceededError' ||
    e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e?.code === 22 ||
    e?.code === 1014 ||
    content.coverImage ||
    content.frameImage ||
    content.illustrations?.length ||
    serializedLength > 250_000,
  );
};

export function readReportDraft(owner: string, projectId: string | null = null): EditorContent | null {
  const mKey = memoryKey(owner, projectId);
  const memRaw = memoryCache.get(mKey);
  if (memRaw !== undefined) {
    try {
      return parseEditorContent(JSON.parse(memRaw));
    } catch {
      memoryCache.delete(mKey);
    }
  }
  try {
    const raw = storage(owner)?.getItem(projectKey(owner, projectId));
    return raw ? parseEditorContent(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

let pending: { owner: string; projectId: string | null; content: EditorContent } | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Writes what is pending now; returns whether the browser kept it. */
export function flushReportDraft(): boolean {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!pending) return true;
  const { owner, projectId, content } = pending;
  pending = null;
  let serialized: string;
  try {
    serialized = JSON.stringify(content);
  } catch {
    return false;
  }
  const target = storage(owner);
  if (!target) return false;
  const sKey = projectKey(owner, projectId);
  const mKey = memoryKey(owner, projectId);
  try {
    target.setItem(sKey, serialized);
    memoryCache.set(mKey, serialized);
    return true;
  } catch (err) {
    if (!isQuotaOrHeavy(err, content, serialized.length)) return false;
    memoryCache.set(mKey, serialized);
    if (loadedVersionsMod) {
      loadedVersionsMod.compactQuotaDraftToStorage(target, sKey, content, serialized);
    } else {
      void warmVersionsModule().then(
        mod => { mod.compactQuotaDraftToStorage(target, sKey, content, serialized); },
        () => {},
      );
    }
    return true;
  }
}

export function saveReportDraft(owner: string, content: EditorContent, projectId: string | null = null) {
  if (pending && (pending.owner !== owner || pending.projectId !== projectId)) flushReportDraft();
  pending = { owner, projectId, content };
  if (!timer) timer = setTimeout(flushReportDraft, DELAY);
}

/** The three most recent report snapshots, separate from current questionnaire/data. */
export function archiveReportDraft(owner: string, projectId: string | null, content: EditorContent): boolean {
  let serialized: string;
  try {
    serialized = JSON.stringify(content);
  } catch {
    return false;
  }
  const target = storage(owner);
  if (!target) return false;
  const sKey = `${projectKey(owner, projectId)}:versions`;
  const mKey = memoryKey(owner, projectId);
  const savedAt = new Date().toISOString();

  let existingMem = memoryVersions.get(mKey);
  if (!existingMem) {
    try {
      const parsed: unknown = JSON.parse(target.getItem(sKey) ?? '[]');
      existingMem = Array.isArray(parsed)
        ? parsed.flatMap(item =>
            item && typeof item === 'object' && typeof (item as { savedAt?: unknown }).savedAt === 'string' && 'content' in item
              ? [{ savedAt: (item as { savedAt: string }).savedAt, serialized: JSON.stringify((item as { content: unknown }).content) }]
              : [],
          )
        : [];
    } catch {
      existingMem = [];
    }
  }
  const nextMem = [...existingMem.slice(-2), { savedAt, serialized }];

  try {
    let rawList: unknown;
    try {
      rawList = JSON.parse(target.getItem(sKey) ?? '[]');
    } catch {
      rawList = [];
    }
    const previous = Array.isArray(rawList) ? rawList.slice(-2) : [];
    const storageContent =
      serialized.length > 600_000 && loadedVersionsMod?.hasHeavyReportArt(content)
        ? loadedVersionsMod.stripHeavyReportArt(content)
        : content;
    target.setItem(sKey, JSON.stringify([...previous, { savedAt, content: storageContent }]));
    memoryVersions.set(mKey, nextMem);
    if (!loadedVersionsMod && serialized.length > 250_000) void warmVersionsModule().catch(() => {});
    return true;
  } catch (err) {
    if (!isQuotaOrHeavy(err, content, serialized.length)) return false;
    memoryVersions.set(mKey, nextMem);
    if (loadedVersionsMod) {
      return loadedVersionsMod.compactArchivedVersionsToStorage(target, sKey, nextMem, content, err);
    }
    void warmVersionsModule().then(
      mod => { mod.compactArchivedVersionsToStorage(target, sKey, nextMem, content, err); },
      () => {},
    );
    return true;
  }
}

export function readReportVersions(owner: string, projectId: string | null = null): { savedAt: string; content: EditorContent }[] {
  const mKey = memoryKey(owner, projectId);
  const memList = memoryVersions.get(mKey);
  if (memList && memList.length > 0) {
    return memList
      .flatMap(item => {
        try {
          return [{ savedAt: item.savedAt, content: parseEditorContent(JSON.parse(item.serialized)) }];
        } catch {
          return [];
        }
      })
      .slice(-3);
  }
  try {
    const value: unknown = JSON.parse(storage(owner)?.getItem(`${projectKey(owner, projectId)}:versions`) ?? '[]');
    if (!Array.isArray(value)) return [];
    return value
      .flatMap(item => {
        try {
          return typeof item?.savedAt === 'string' ? [{ savedAt: item.savedAt, content: parseEditorContent(item.content) }] : [];
        } catch {
          return [];
        }
      })
      .slice(-3);
  } catch {
    return [];
  }
}

if (typeof window !== 'undefined') window.addEventListener('pagehide', flushReportDraft);
