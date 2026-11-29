export type KnowledgeEntryReferenceWire = { entryId: string; entryVersion: number };

export type KnowledgePreferencesWire = {
  mode?: 'float' | 'pinned';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  query?: string;
  scrollEntryId?: string;
  scrollTop?: number;
};

export type KnowledgeUserStateWire = {
  revision: number;
  favorites: KnowledgeEntryReferenceWire[];
  recent: KnowledgeEntryReferenceWire[];
  preferences: KnowledgePreferencesWire;
};

export type KnowledgeAccountStatus =
  | 'guest'
  | 'loading'
  | 'ready'
  | 'saving'
  | 'unknown'
  | 'conflict'
  | 'error';

export type KnowledgeAccountSnapshot = {
  accountId: string | null;
  state: KnowledgeUserStateWire;
  serverRevision: number;
  status: KnowledgeAccountStatus;
  notice: string;
  dirty: boolean;
};

export type KnowledgeEntryIdentity = { id: string; version: number };

export function emptyKnowledgeAccount(accountId: string | null = null): KnowledgeAccountSnapshot {
  return {
    accountId,
    state: { revision: 0, favorites: [], recent: [], preferences: {} },
    serverRevision: 0,
    status: accountId ? 'loading' : 'guest',
    notice: '',
    dirty: false,
  };
}

export function isFavoriteReference(
  favorites: readonly KnowledgeEntryReferenceWire[],
  entry: KnowledgeEntryIdentity,
): boolean {
  return favorites.some(item => item.entryId === entry.id && item.entryVersion === entry.version);
}

export function toggleGuestFavoriteSnapshot(
  snapshot: KnowledgeAccountSnapshot,
  entry: KnowledgeEntryIdentity,
  enabled?: boolean,
): KnowledgeAccountSnapshot {
  const exists = isFavoriteReference(snapshot.state.favorites, entry);
  const next = enabled ?? !exists;
  if (exists === next) return snapshot;
  const favorites = snapshot.state.favorites.filter(
    item => item.entryId !== entry.id || item.entryVersion !== entry.version,
  );
  if (next) favorites.push({ entryId: entry.id, entryVersion: entry.version });
  return { ...snapshot, state: { ...snapshot.state, favorites } };
}

export function recordGuestVisitSnapshot(
  snapshot: KnowledgeAccountSnapshot,
  entry: KnowledgeEntryIdentity,
): KnowledgeAccountSnapshot {
  const recent = [
    { entryId: entry.id, entryVersion: entry.version },
    ...snapshot.state.recent.filter(
      item => item.entryId !== entry.id || item.entryVersion !== entry.version,
    ),
  ].slice(0, 50);
  return { ...snapshot, state: { ...snapshot.state, recent } };
}

export function updateGuestPreferencesSnapshot(
  snapshot: KnowledgeAccountSnapshot,
  patch: KnowledgePreferencesWire,
): KnowledgeAccountSnapshot {
  return {
    ...snapshot,
    state: {
      ...snapshot.state,
      preferences: { ...snapshot.state.preferences, ...patch },
    },
  };
}
