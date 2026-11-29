import { parseEditorContent, type EditorContent } from '../editor-model.ts';

export type SerializedVersionEntry = {
  savedAt: string;
  serialized: string;
};

export type ReportVersionSummary = {
  savedAt: string;
  title: string;
  sectionCount: number;
  figureCount: number;
  resultCount: number;
  proseChars: number;
  hasHeavyArt: boolean;
};

export type ReportVersionDiff = {
  titleChanged: boolean;
  addedSectionIds: string[];
  removedSectionIds: string[];
  modifiedSectionIds: string[];
  figureDelta: number;
};

export function hasHeavyReportArt(content: EditorContent): boolean {
  return Boolean(content.coverImage || content.frameImage || content.illustrations?.length);
}

export function stripHeavyReportArt(content: EditorContent): EditorContent {
  const rest: EditorContent = { ...content };
  delete rest.coverImage;
  delete rest.frameImage;
  delete rest.illustrations;
  return rest;
}

export function isStorageQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: string; code?: number };
  return (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    candidate.code === 22 ||
    candidate.code === 1014
  );
}

export function evictStoredVersionKeys(target: Storage, keepKey?: string): void {
  try {
    if (typeof target.length !== 'number' || typeof target.key !== 'function') return;
    const keys: string[] = [];
    for (let i = 0; i < target.length; i++) {
      const key = target.key(i);
      if (key && key !== keepKey && key.startsWith('evix.agent.report-draft.') && key.endsWith(':versions')) {
        keys.push(key);
      }
    }
    for (const key of keys) target.removeItem(key);
  } catch {
    /* Ignore restricted Web Storage key enumeration errors. */
  }
}

/** Attempt multi-stage quota compaction when a large multi-illustration report exceeds Web Storage limits. */
export function compactQuotaDraftToStorage(
  target: Storage,
  storageKey: string,
  content: EditorContent,
  serialized: string,
): boolean {
  try {
    target.removeItem(`${storageKey}:versions`);
    evictStoredVersionKeys(target);
    if (serialized.length < 4_200_000) {
      target.setItem(storageKey, serialized);
      return true;
    }
  } catch {
    /* Proceed to lightweight text-and-evidence fallback below. */
  }
  if (hasHeavyReportArt(content)) {
    try {
      target.setItem(storageKey, JSON.stringify(stripHeavyReportArt(content)));
      return true;
    } catch (retryErr) {
      return isStorageQuotaError(retryErr);
    }
  }
  return true;
}

/** Compact historical version snapshots by stripping heavy page art and evicting stale project version keys. */
export function compactArchivedVersionsToStorage(
  target: Storage,
  versionsKey: string,
  entries: readonly SerializedVersionEntry[],
  latestContent: EditorContent,
  initialErr: unknown,
): boolean {
  try {
    evictStoredVersionKeys(target, versionsKey);
    const compactList = entries
      .map(entry => {
        try {
          const parsed = JSON.parse(entry.serialized) as EditorContent;
          return {
            savedAt: entry.savedAt,
            content: hasHeavyReportArt(parsed) ? stripHeavyReportArt(parsed) : parsed,
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    target.setItem(versionsKey, JSON.stringify(compactList));
    return true;
  } catch (retryErr) {
    if (isStorageQuotaError(retryErr) || isStorageQuotaError(initialErr) || hasHeavyReportArt(latestContent)) {
      try {
        target.removeItem(versionsKey);
      } catch {
        /* Ignore storage cleanup failure when keeping in-memory snapshots. */
      }
      return true;
    }
    return false;
  }
}

/** Parse and summarize archived report snapshots on demand for version history inspection. */
export function summarizeReportVersionHistory(
  entries: readonly SerializedVersionEntry[],
): ReportVersionSummary[] {
  return entries
    .flatMap(entry => {
      try {
        const parsed = parseEditorContent(JSON.parse(entry.serialized));
        const proseChars = parsed.report.reduce(
          (sum, section) =>
            sum
            + section.body.trim().length
            + (section.blocks ?? []).reduce((acc, block) => acc + block.text.trim().length, 0),
          0,
        );
        return [
          {
            savedAt: entry.savedAt,
            title: parsed.title,
            sectionCount: parsed.report.length,
            figureCount: parsed.figures?.length ?? 0,
            resultCount: parsed.quality?.results?.length ?? 0,
            proseChars,
            hasHeavyArt: hasHeavyReportArt(parsed),
          },
        ];
      } catch {
        return [];
      }
    })
    .slice(-3);
}

/** Compute structural section-level delta between two report snapshots without full text duplication. */
export function diffReportVersionSections(before: EditorContent, after: EditorContent): ReportVersionDiff {
  const beforeMap = new Map(before.report.map(section => [section.id, section]));
  const afterMap = new Map(after.report.map(section => [section.id, section]));
  const addedSectionIds: string[] = [];
  const removedSectionIds: string[] = [];
  const modifiedSectionIds: string[] = [];

  for (const [id, nextSec] of afterMap) {
    const prevSec = beforeMap.get(id);
    if (!prevSec) {
      addedSectionIds.push(id);
    } else if (
      prevSec.title !== nextSec.title ||
      prevSec.body !== nextSec.body ||
      JSON.stringify(prevSec.blocks ?? []) !== JSON.stringify(nextSec.blocks ?? [])
    ) {
      modifiedSectionIds.push(id);
    }
  }
  for (const id of beforeMap.keys()) {
    if (!afterMap.has(id)) removedSectionIds.push(id);
  }

  return {
    titleChanged: before.title !== after.title || before.subtitle !== after.subtitle,
    addedSectionIds,
    removedSectionIds,
    modifiedSectionIds,
    figureDelta: (after.figures?.length ?? 0) - (before.figures?.length ?? 0),
  };
}
