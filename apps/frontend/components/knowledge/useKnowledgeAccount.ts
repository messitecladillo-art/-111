'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useHostedSession } from '@/components/hosted/HostedSession';
import {
  emptyKnowledgeAccount,
  isFavoriteReference,
  recordGuestVisitSnapshot,
  toggleGuestFavoriteSnapshot,
  updateGuestPreferencesSnapshot,
  type KnowledgeAccountSnapshot,
  type KnowledgePreferencesWire,
} from '@/lib/knowledge/account-empty';
import type { createKnowledgeAccountSync } from '@/lib/knowledge/account-sync';
import type { KnowledgeEntry } from '@/lib/knowledge/types';

type KnowledgeAccountSyncController = ReturnType<typeof createKnowledgeAccountSync>;

let accountSyncModulePromise: Promise<typeof import('@/lib/knowledge/account-sync')> | null = null;

function loadAccountSyncModule() {
  return (accountSyncModulePromise ??= import('@/lib/knowledge/account-sync').catch(error => {
    accountSyncModulePromise = null;
    throw error;
  }));
}

export function accountBoundRecoveryStorage(
  actual: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
  accountId: string | null,
  capturedEpoch: number,
  isCurrentAccount: (id: string, epoch: number) => boolean,
) {
  const active = () => !!accountId && isCurrentAccount(accountId, capturedEpoch);
  return {
    getItem: (key: string) => (active() ? actual.getItem(key) : null),
    setItem: (key: string, value: string) => {
      if (active()) actual.setItem(key, value);
    },
    removeItem: (key: string) => {
      if (active()) actual.removeItem(key);
    },
  };
}

/** Mount once in the shared knowledge host. Identity changes clear all visible private state. */
export default function useKnowledgeAccount() {
  const auth = useHostedSession();
  const accountId = auth.session?.authenticated ? auth.session.user?.id ?? null : null;
  const identity = useRef(accountId);
  const mutate = auth.mutate;
  const isCurrentAccount = auth.isCurrentAccount;
  const identityEpoch = auth.identityEpoch;

  useLayoutEffect(() => {
    identity.current = accountId;
  }, [accountId]);

  const sync = useRef<KnowledgeAccountSyncController | null>(null);
  const pendingOps = useRef<Array<(controller: KnowledgeAccountSyncController) => void>>([]);
  const [snapshot, setSnapshot] = useState<KnowledgeAccountSnapshot>(() => emptyKnowledgeAccount());

  useEffect(() => {
    pendingOps.current = [];
    if (!accountId) {
      sync.current = null;
      return;
    }

    let cancelled = false;
    let disposeController: (() => void) | null = null;

    void loadAccountSyncModule()
      .then(({ createKnowledgeAccountSync: createSync }) => {
        if (cancelled) return;
        let storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null = null;
        try {
          const actual = sessionStorage;
          storage = accountBoundRecoveryStorage(actual, accountId, identityEpoch, isCurrentAccount);
        } catch {
          /* Optional account-scoped draft cache. */
        }
        const controller = createSync({
          storage,
          debounceMs: 800,
          read: signal => mutate('/api/me/knowledge-state', undefined, 'GET', { signal, maxBytes: 100000 }),
          write: (payload, signal) => mutate('/api/me/knowledge-state', payload, 'PUT', { signal, maxBytes: 100000 }),
        });
        sync.current = controller;
        const unsubscribe = controller.subscribe(() => {
          if (!cancelled) setSnapshot(controller.getSnapshot());
        });
        disposeController = () => {
          unsubscribe();
          controller.dispose(identity.current !== accountId);
          if (sync.current === controller) sync.current = null;
        };
        void controller.setIdentity(accountId).then(() => {
          if (cancelled || sync.current !== controller) return;
          const queued = pendingOps.current;
          pendingOps.current = [];
          for (const op of queued) op(controller);
        });
      })
      .catch(() => {
        if (!cancelled) {
          setSnapshot({
            ...emptyKnowledgeAccount(accountId),
            status: 'error',
            notice: '收藏读取未完成，请重试。',
          });
        }
      });

    return () => {
      cancelled = true;
      pendingOps.current = [];
      disposeController?.();
    };
  }, [accountId, identityEpoch, mutate, isCurrentAccount]);

  const setFavorite = useCallback((entry: Pick<KnowledgeEntry, 'id' | 'version'>, enabled?: boolean) => {
    if (sync.current) {
      sync.current.setFavorite(entry, enabled);
      return;
    }
    if (identity.current) {
      pendingOps.current.push(controller => controller.setFavorite(entry, enabled));
      return;
    }
    setSnapshot(prev => toggleGuestFavoriteSnapshot(prev.accountId === null ? prev : emptyKnowledgeAccount(null), entry, enabled));
  }, []);

  const recordVisit = useCallback((entry: Pick<KnowledgeEntry, 'id' | 'version'>) => {
    if (sync.current) {
      sync.current.recordVisit(entry);
      return;
    }
    if (identity.current) {
      pendingOps.current.push(controller => controller.recordVisit(entry));
      return;
    }
    setSnapshot(prev => recordGuestVisitSnapshot(prev.accountId === null ? prev : emptyKnowledgeAccount(null), entry));
  }, []);

  const updatePrefs = useCallback((patch: KnowledgePreferencesWire) => {
    if (sync.current) {
      sync.current.updatePrefs(patch);
      return;
    }
    if (identity.current) {
      pendingOps.current.push(controller => controller.updatePrefs(patch));
      return;
    }
    setSnapshot(prev => updateGuestPreferencesSnapshot(prev.accountId === null ? prev : emptyKnowledgeAccount(null), patch));
  }, []);

  const reload = useCallback(async () => {
    await sync.current?.reload();
  }, []);

  const reconcile = useCallback(async () => {
    await sync.current?.reconcile();
  }, []);

  const discardLocalAndReload = useCallback(async () => {
    await sync.current?.discardLocalAndReload();
  }, []);

  // This render guard precedes effect cleanup, so even a single frame cannot show another account.
  const current = snapshot.accountId === accountId ? snapshot : emptyKnowledgeAccount(accountId);
  return {
    ...current,
    setFavorite,
    recordVisit,
    updatePrefs,
    reload,
    reconcile,
    discardLocalAndReload,
    isFavorite: (entry: Pick<KnowledgeEntry, 'id' | 'version'>) => isFavoriteReference(current.state.favorites, entry),
  };
}
