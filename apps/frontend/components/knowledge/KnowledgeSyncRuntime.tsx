'use client';

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject,
} from 'react';
import type { KnowledgeContext, KnowledgeEntry, KnowledgeModule, KnowledgeSearchHit } from '@/lib/knowledge/types';
import useKnowledgeAccount from './useKnowledgeAccount';
import type { KnowledgeBundle } from './knowledge-bundle';
import type { KnowledgeGuideSelection } from './KnowledgeDrawerPortal';

const KnowledgeDrawerPortal = lazy(() => import('./KnowledgeDrawerPortal'));

const FALLBACK_DOMAINS: Readonly<Record<string, string>> = {
  stats: '统计与抽样',
  math: '数学',
  computing: '计算机与数据',
  ml: '机器学习',
  research: '调查与研究',
  philosophy: '哲学与论证',
  geography: '地理与空间',
  social: '经济与社会',
};

const MODULE_LABELS: Record<KnowledgeModule, string> = {
  overview: '研究准备',
  design: '问卷设计',
  sampling: '抽样设计',
  analysis: '数据分析',
  editor: '报告与演示',
  defense: '答辩',
  silicon: '样本预演',
  canvas: '研究画布',
  cases: '案例阅读',
  diagnose: '研究诊断',
  exam: '知识赛备考',
  rules: '规则与核验',
  preflight: '提交前体检',
  knowledge: '知识索引',
};

export type FocusSnapshot = {
  element: HTMLElement | null;
  start?: number | null;
  end?: number | null;
  direction?: 'forward' | 'backward' | 'none' | null;
  range?: Range;
};

export function captureKnowledgeFocus(): FocusSnapshot {
  const element = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const editable = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).cloneRange() : undefined;
  return {
    element,
    ...(editable
      ? { start: element.selectionStart, end: element.selectionEnd, direction: element.selectionDirection }
      : {}),
    range,
  };
}

function restoreFocus(snapshot: FocusSnapshot | null) {
  if (!snapshot?.element?.isConnected || snapshot.element.closest('[hidden]')) return;
  snapshot.element.focus({ preventScroll: true });
  if (
    (snapshot.element instanceof HTMLInputElement || snapshot.element instanceof HTMLTextAreaElement)
    && snapshot.start != null
  ) {
    try {
      snapshot.element.setSelectionRange(snapshot.start, snapshot.end ?? snapshot.start, snapshot.direction ?? undefined);
    } catch {
      /* Numeric controls do not expose text selection. */
    }
  } else if (snapshot.range?.startContainer.isConnected && snapshot.range.endContainer.isConnected) {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(snapshot.range);
  }
}

export function resolveFullKnowledgeContext(
  pathname: string,
  hash = '',
  helpTags: readonly string[] = [],
): KnowledgeContext {
  let section = hash.replace(/^#/, '').split(/[?&]/)[0];
  if (pathname === '/knowledge') section = 'knowledge';
  if (pathname.startsWith('/examples/')) {
    section = section && Object.hasOwn(MODULE_LABELS, section) ? section : 'analysis';
  }
  const activeModule: KnowledgeModule = Object.hasOwn(MODULE_LABELS, section)
    ? (section as KnowledgeModule)
    : 'overview';
  const explicit = helpTags.filter(tag => typeof tag === 'string' && tag.length <= 100).slice(0, 10);
  const projectId = pathname.match(/^\/projects\/([a-f0-9-]{16,64})(?:\/|$)/i)?.[1];
  return {
    module: activeModule,
    label: MODULE_LABELS[activeModule],
    helpTags: explicit,
    ...(projectId ? { projectId } : {}),
  };
}

function subscribeHash(callback: () => void) {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

function scopeSnapshot() {
  const element = [...document.querySelectorAll('[data-knowledge-context="active"]')].find(
    node => !node.closest('[hidden]'),
  );
  return element
    ? `${element.getAttribute('data-knowledge-module') ?? ''}|${element.getAttribute('data-knowledge-tags') ?? ''}`
    : '';
}

function subscribeScope(callback: () => void) {
  const observer = new MutationObserver(callback);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['hidden', 'data-knowledge-context', 'data-knowledge-module', 'data-knowledge-tags'],
  });
  return () => observer.disconnect();
}

export type KnowledgeQueuedAction =
  | { type: 'open'; entryId?: string; focusSearch?: boolean; focus: FocusSnapshot | null }
  | { type: 'openSearch'; focus: FocusSnapshot | null }
  | { type: 'favorite'; entryId: string }
  | { type: 'visit'; entry: Pick<KnowledgeEntry, 'id' | 'version'> };

export type KnowledgeRuntimeApi = {
  open: (entryId?: string, focusSearch?: boolean) => void;
  openSearch: () => void;
  toggleCommand: () => void;
  toggleFavorite: (entryId: string) => void;
  recordVisit: (entry: Pick<KnowledgeEntry, 'id' | 'version'>) => void;
};

export type KnowledgeSyncRuntimeProps = {
  pathname: string;
  visible: boolean;
  ready: boolean;
  bundle: KnowledgeBundle | null;
  entries: KnowledgeEntry[];
  loadBundle: () => Promise<KnowledgeBundle>;
  ensureSearchClient: () => Promise<ReturnType<KnowledgeBundle['createSearchClient']> | null>;
  search: (query: string) => Promise<KnowledgeSearchHit[]>;
  runtimeRef: MutableRefObject<KnowledgeRuntimeApi | null>;
  pendingQueueRef: MutableRefObject<KnowledgeQueuedAction[]>;
  onShownChange: (shown: boolean) => void;
  onFavoritesChange: (favorites: string[]) => void;
  onContextChange: (context: KnowledgeContext) => void;
};

export default function KnowledgeSyncRuntime({
  pathname,
  visible,
  ready,
  bundle,
  entries,
  loadBundle,
  ensureSearchClient,
  search,
  runtimeRef,
  pendingQueueRef,
  onShownChange,
  onFavoritesChange,
  onContextChange,
}: KnowledgeSyncRuntimeProps) {
  const account = useKnowledgeAccount();
  const { recordVisit, setFavorite } = account;
  const hash = useSyncExternalStore(subscribeHash, () => location.hash, () => '');
  const scope = useSyncExternalStore(subscribeScope, scopeSnapshot, () => '');
  const context = useMemo(() => {
    const [activeModule, tags] = scope.split('|');
    return resolveFullKnowledgeContext(pathname, activeModule ? `#${activeModule}` : hash, tags?.split(',') ?? []);
  }, [pathname, hash, scope]);

  const [shown, setShown] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [obscured, setObscured] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [guide, setGuide] = useState<KnowledgeGuideSelection | null>(null);
  const [focusSearchToken, setFocusSearchToken] = useState(0);

  const originalFocus = useRef<FocusSnapshot | null>(null);
  const commandFocus = useRef<FocusSnapshot | null>(null);
  const composition = useRef(false);
  const deferredAction = useRef<(() => void) | null>(null);
  const lastFavoritesSig = useRef<string | null>(null);
  const lastContextSig = useRef<string | null>(null);

  const domains = bundle?.domains ?? FALLBACK_DOMAINS;

  const favorites = useMemo(
    () =>
      account.state.favorites
        .filter(reference =>
          entries.length === 0
            ? true
            : entries.some(entry => entry.id === reference.entryId && entry.version === reference.entryVersion),
        )
        .map(reference => reference.entryId),
    [account.state.favorites, entries],
  );

  const favoritesSig = favorites.join('\u0000');
  useEffect(() => {
    if (lastFavoritesSig.current === favoritesSig) return;
    lastFavoritesSig.current = favoritesSig;
    onFavoritesChange(favorites);
  }, [favorites, favoritesSig, onFavoritesChange]);

  const contextSig = `${context.module}|${context.label}|${context.projectId ?? ''}|${context.helpTags.join(',')}`;
  useEffect(() => {
    if (lastContextSig.current === contextSig) return;
    lastContextSig.current = contextSig;
    onContextChange(context);
  }, [context, contextSig, onContextChange]);

  useEffect(() => {
    onShownChange(shown);
  }, [shown, onShownChange]);

  const afterComposition = useCallback((action: () => void) => {
    if (composition.current) deferredAction.current = action;
    else action();
  }, []);

  const isComposing = useCallback(() => composition.current, []);

  useEffect(() => {
    const start = () => {
      composition.current = true;
    };
    const end = () => {
      composition.current = false;
      const pending = deferredAction.current;
      deferredAction.current = null;
      if (pending) queueMicrotask(pending);
    };
    document.addEventListener('compositionstart', start, true);
    document.addEventListener('compositionend', end, true);
    return () => {
      deferredAction.current = null;
      document.removeEventListener('compositionstart', start, true);
      document.removeEventListener('compositionend', end, true);
    };
  }, []);

  const recognize = useCallback(
    async (text: string) => {
      const client = await ensureSearchClient();
      return client ? client.recognize(text, { limit: 8, context }) : [];
    },
    [context, ensureSearchClient],
  );

  const choose = useCallback(
    (id: string) => {
      setGuide(null);
      setSelectedId(id);
      void loadBundle().then(loaded => {
        const entry = loaded.entries.find(item => item.id === id);
        if (entry) recordVisit(entry);
      });
    },
    [loadBundle, recordVisit],
  );

  const openWithSnapshot = useCallback(
    (entryId?: string, focusSearch = true, presetFocus?: FocusSnapshot | null) =>
      afterComposition(() => {
        if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
        originalFocus.current ??= presetFocus ?? captureKnowledgeFocus();
        void ensureSearchClient().then(() => {
          if (!entryId) return;
          void loadBundle().then(loaded => {
            const entry = loaded.entries.find(item => item.id === entryId);
            if (entry) recordVisit(entry);
          });
        });
        if (entryId) {
          setGuide(null);
          setSelectedId(entryId);
        }
        setShown(true);
        if (focusSearch) setFocusSearchToken(token => token + 1);
      }),
    [afterComposition, ensureSearchClient, loadBundle, recordVisit],
  );

  const open = useCallback(
    (entryId?: string, focusSearch = true) => {
      openWithSnapshot(entryId, focusSearch);
    },
    [openWithSnapshot],
  );

  const close = useCallback(
    () =>
      afterComposition(() => {
        setShown(false);
        restoreFocus(originalFocus.current);
        originalFocus.current = null;
      }),
    [afterComposition],
  );

  const openSearchWithSnapshot = useCallback(
    (presetFocus?: FocusSnapshot | null) =>
      afterComposition(() => {
        if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
        void ensureSearchClient();
        commandFocus.current = presetFocus ?? captureKnowledgeFocus();
        setCommandOpen(true);
      }),
    [afterComposition, ensureSearchClient],
  );

  const openSearch = useCallback(() => {
    openSearchWithSnapshot();
  }, [openSearchWithSnapshot]);

  const toggleCommand = useCallback(() => {
    setCommandOpen(current => {
      if (current) return false;
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return false;
      void ensureSearchClient();
      commandFocus.current = captureKnowledgeFocus();
      return true;
    });
  }, [ensureSearchClient]);

  const closeCommand = useCallback(() => {
    setCommandOpen(false);
  }, []);

  const restoreCommandFocus = useCallback(() => {
    restoreFocus(commandFocus.current);
    commandFocus.current = null;
  }, []);

  const pickEntryFromCommand = useCallback(
    (entryId: string) => {
      setCommandOpen(false);
      originalFocus.current = commandFocus.current;
      restoreFocus(commandFocus.current);
      commandFocus.current = null;
      choose(entryId);
      setShown(true);
    },
    [choose],
  );

  const pickGuideFromCommand = useCallback((kind: 'method' | 'material', id: string) => {
    setCommandOpen(false);
    originalFocus.current = commandFocus.current;
    restoreFocus(commandFocus.current);
    commandFocus.current = null;
    setGuide({ kind, id });
    setShown(true);
  }, []);

  const captureExternalFocus = useCallback((active: HTMLElement, rootClassName: string) => {
    if (!active.closest(`.${rootClassName}`)) {
      originalFocus.current = captureKnowledgeFocus();
    }
  }, []);

  const clearSelectedEntry = useCallback(() => {
    setSelectedId('');
  }, []);

  const clearGuide = useCallback(() => {
    setGuide(null);
  }, []);

  const toggleFavorite = useCallback(
    (entryId: string) => {
      void loadBundle().then(loaded => {
        const entry = loaded.entries.find(item => item.id === entryId);
        if (entry) setFavorite(entry);
      });
    },
    [loadBundle, setFavorite],
  );

  useEffect(() => {
    runtimeRef.current = {
      open,
      openSearch,
      toggleCommand,
      toggleFavorite,
      recordVisit,
    };
    if (pendingQueueRef.current.length > 0) {
      const queued = pendingQueueRef.current.splice(0);
      queueMicrotask(() => {
        for (const item of queued) {
          if (item.type === 'open') openWithSnapshot(item.entryId, item.focusSearch, item.focus);
          else if (item.type === 'openSearch') openSearchWithSnapshot(item.focus);
          else if (item.type === 'favorite') toggleFavorite(item.entryId);
          else recordVisit(item.entry);
        }
      });
    }
    return () => {
      runtimeRef.current = null;
    };
  }, [open, openSearch, openSearchWithSnapshot, openWithSnapshot, pendingQueueRef, recordVisit, runtimeRef, toggleCommand, toggleFavorite]);

  useEffect(() => {
    if (!shown || commandOpen) return;
    const onEscape = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape'
        && !event.isComposing
        && !document.querySelector('dialog[open], [aria-modal="true"]')
      ) {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [shown, commandOpen, close]);

  useEffect(() => {
    if (!shown && !commandOpen) return;
    const detect = () => {
      setObscured(Boolean(document.querySelector('dialog[open]:not([data-knowledge-dialog]), [aria-modal="true"]')));
    };
    const observer = new MutationObserver(detect);
    observer.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal'],
      childList: true,
    });
    detect();
    return () => observer.disconnect();
  }, [shown, commandOpen]);

  if (!shown && !commandOpen) return null;

  return (
    <Suspense fallback={null}>
      <KnowledgeDrawerPortal
        pathname={pathname}
        visible={visible}
        shown={shown}
        obscured={obscured}
        commandOpen={commandOpen}
        focusSearchToken={focusSearchToken}
        ready={ready}
        bundle={bundle}
        entries={entries}
        domains={domains}
        context={context}
        favorites={favorites}
        selectedId={selectedId}
        guide={guide}
        account={account}
        loadBundle={loadBundle}
        search={search}
        recognize={recognize}
        toggleFavorite={toggleFavorite}
        onSelectEntry={choose}
        onClearSelectedEntry={clearSelectedEntry}
        onClearGuide={clearGuide}
        onCloseDrawer={close}
        onCloseCommand={closeCommand}
        onRestoreCommandFocus={restoreCommandFocus}
        onPickEntryFromCommand={pickEntryFromCommand}
        onPickGuideFromCommand={pickGuideFromCommand}
        onCaptureExternalFocus={captureExternalFocus}
        afterComposition={afterComposition}
        isComposing={isComposing}
      />
    </Suspense>
  );
}
