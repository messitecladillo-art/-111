'use client';

import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { createPortal } from 'react-dom';
import { useHostedSession } from '@/components/hosted/HostedSession';
import type { KnowledgeContext, KnowledgeEntry, KnowledgeModule, KnowledgeSearchHit } from '@/lib/knowledge/types';
import type { KnowledgeBundle } from './knowledge-bundle';
import type { FocusSnapshot, KnowledgeQueuedAction, KnowledgeRuntimeApi } from './KnowledgeSyncRuntime';

const KnowledgeSyncRuntime = lazy(() => import('./KnowledgeSyncRuntime'));
const EMPTY_ENTRIES: KnowledgeEntry[] = [];
const EMPTY_FAVORITES: string[] = [];
const subscribeHydration = () => () => {};

const LAUNCHER_STYLE: CSSProperties = {
  position: 'fixed',
  right: 28,
  bottom: 30,
  zIndex: 60,
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '12px 18px',
  border: '1px solid var(--wb-line, rgba(15, 23, 42, 0.14))',
  borderRadius: 28,
  background: 'var(--wb-surface, rgb(255, 253, 248))',
  color: 'var(--wb-text, rgb(10, 31, 51))',
  boxShadow: '0 8px 30px rgba(9, 37, 50, 0.14)',
  font: 'inherit',
  fontSize: 14,
  fontWeight: 650,
  lineHeight: 1.7,
  cursor: 'pointer',
};

const LAUNCHER_ICON_STYLE: CSSProperties = { width: 21, height: 21, strokeWidth: 1.5 };

function resolveBaseContext(pathname: string): KnowledgeContext {
  const activeModule: KnowledgeModule =
    pathname === '/knowledge' ? 'knowledge' : pathname.startsWith('/examples/') ? 'analysis' : 'overview';
  const label = activeModule === 'knowledge' ? '知识索引' : activeModule === 'analysis' ? '数据分析' : '研究准备';
  const projectId = pathname.match(/^\/projects\/([a-f0-9-]{16,64})(?:\/|$)/i)?.[1];
  return { module: activeModule, label, helpTags: [], ...(projectId ? { projectId } : {}) };
}

const captureQuickFocus = (): FocusSnapshot => ({
  element: document.activeElement instanceof HTMLElement ? document.activeElement : null,
});

type KnowledgeControl = {
  entries: KnowledgeEntry[];
  context: KnowledgeContext;
  favorites: string[];
  ready: boolean;
  recordVisit: (entry: Pick<KnowledgeEntry, 'id' | 'version'>) => void;
  open: (entryId?: string, focusSearch?: boolean) => void;
  openSearch: () => void;
  search: (query: string) => Promise<KnowledgeSearchHit[]>;
  toggleFavorite: (entryId: string) => void;
};

const KnowledgeControlContext = createContext<KnowledgeControl | null>(null);

export function useKnowledge() {
  const value = useContext(KnowledgeControlContext);
  if (!value) throw Error('缺少知识镜上下文');
  return value;
}

export default function KnowledgeProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { session } = useHostedSession();
  const accountId = session?.authenticated ? session.user?.id ?? null : null;
  const mounted = useSyncExternalStore(subscribeHydration, () => true, () => false);

  const visible =
    ['/workspace', '/agent', '/knowledge', '/services', '/preflight'].includes(pathname)
    || pathname.startsWith('/projects')
    || pathname.startsWith('/examples/');
  const researchPage = visible && pathname !== '/services' && pathname !== '/agent';

  const [bundle, setBundle] = useState<KnowledgeBundle | null>(null);
  const [ready, setReady] = useState(false);
  const [runtimeRequested, setRuntimeRequested] = useState(false);
  const [shown, setShown] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(EMPTY_FAVORITES);
  const [syncedContext, setSyncedContext] = useState<KnowledgeContext | null>(null);
  const [launcherBlocked, setLauncherBlocked] = useState(false);

  const bundleRef = useRef<KnowledgeBundle | null>(null);
  const bundlePromiseRef = useRef<Promise<KnowledgeBundle> | null>(null);
  const searchClient = useRef<ReturnType<KnowledgeBundle['createSearchClient']> | null>(null);
  const clientReadyPromiseRef = useRef<Promise<void> | null>(null);
  const runtimeRef = useRef<KnowledgeRuntimeApi | null>(null);
  const pendingQueueRef = useRef<KnowledgeQueuedAction[]>([]);

  const shouldMountRuntime = mounted && (Boolean(accountId) || pathname === '/knowledge' || runtimeRequested);
  const baseContext = useMemo(() => resolveBaseContext(pathname), [pathname]);
  const context = shouldMountRuntime && syncedContext ? syncedContext : baseContext;
  const entries = bundle ? (bundle.entries as KnowledgeEntry[]) : EMPTY_ENTRIES;
  const activeFavorites = shouldMountRuntime ? favorites : EMPTY_FAVORITES;
  const activeShown = shouldMountRuntime && shown;

  const loadBundle = useCallback((): Promise<KnowledgeBundle> => {
    if (bundleRef.current) return Promise.resolve(bundleRef.current);
    return (bundlePromiseRef.current ??= import('./knowledge-bundle')
      .then(mod => {
        bundleRef.current = mod.KNOWLEDGE_BUNDLE;
        setBundle(mod.KNOWLEDGE_BUNDLE);
        return mod.KNOWLEDGE_BUNDLE;
      })
      .catch(err => {
        bundlePromiseRef.current = null;
        throw err;
      }));
  }, []);

  const ensureSearchClient = useCallback(async () => {
    const loaded = await loadBundle();
    if (!searchClient.current) {
      const client = loaded.createSearchClient(loaded.entries);
      searchClient.current = client;
      clientReadyPromiseRef.current = client.ready.then(() => {
        if (searchClient.current === client) setReady(true);
      });
    }
    if (clientReadyPromiseRef.current) await clientReadyPromiseRef.current;
    return searchClient.current;
  }, [loadBundle]);

  useEffect(() => {
    if (!visible || searchClient.current) return;
    let cancelled = false;
    const warmOnIdle = () => {
      if (!cancelled && !searchClient.current) {
        void ensureSearchClient();
      }
    };
    type IdleWindow = Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    const idleHost = window as IdleWindow;
    if (typeof idleHost.requestIdleCallback === 'function') {
      const handle = idleHost.requestIdleCallback(warmOnIdle, { timeout: 2500 });
      return () => {
        cancelled = true;
        idleHost.cancelIdleCallback?.(handle);
      };
    }
    const timer = window.setTimeout(warmOnIdle, 600);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [visible, ensureSearchClient]);

  useEffect(() => () => {
    searchClient.current?.dispose();
    searchClient.current = null;
    clientReadyPromiseRef.current = null;
  }, []);

  const search = useCallback(
    async (text: string) => {
      const client = searchClient.current ?? (await ensureSearchClient());
      return client ? client.search(text, { limit: 12, context }) : [];
    },
    [context, ensureSearchClient],
  );

  const open = useCallback(
    (entryId?: string, focusSearch = true) => {
      if (runtimeRef.current) { runtimeRef.current.open(entryId, focusSearch); return; }
      if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
      void ensureSearchClient();
      pendingQueueRef.current.push({ type: 'open', entryId, focusSearch, focus: captureQuickFocus() });
      setRuntimeRequested(true);
    },
    [ensureSearchClient],
  );

  const openSearch = useCallback(() => {
    if (runtimeRef.current) { runtimeRef.current.openSearch(); return; }
    if (document.querySelector('dialog[open], [aria-modal="true"]')) return;
    void ensureSearchClient();
    pendingQueueRef.current.push({ type: 'openSearch', focus: captureQuickFocus() });
    setRuntimeRequested(true);
  }, [ensureSearchClient]);

  const toggleFavorite = useCallback((entryId: string) => {
    if (runtimeRef.current) { runtimeRef.current.toggleFavorite(entryId); return; }
    pendingQueueRef.current.push({ type: 'favorite', entryId });
    setRuntimeRequested(true);
  }, []);

  const recordVisit = useCallback((entry: Pick<KnowledgeEntry, 'id' | 'version'>) => {
    if (runtimeRef.current) { runtimeRef.current.recordVisit(entry); return; }
    pendingQueueRef.current.push({ type: 'visit', entry });
    setRuntimeRequested(true);
  }, []);

  const handleFavoritesChange = useCallback((next: string[]) => {
    setFavorites(prev => (prev.length === next.length && prev.every((id, i) => id === next[i]) ? prev : next));
  }, []);

  const handleContextChange = useCallback((next: KnowledgeContext) => {
    setSyncedContext(prev =>
      prev
      && prev.module === next.module
      && prev.label === next.label
      && prev.projectId === next.projectId
      && prev.helpTags.length === next.helpTags.length
      && prev.helpTags.every((tag, i) => tag === next.helpTags[i])
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    if (!visible && !shouldMountRuntime) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k' && !event.isComposing) {
        event.preventDefault();
        if (runtimeRef.current) runtimeRef.current.toggleCommand();
        else openSearch();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [visible, shouldMountRuntime, openSearch]);

  useEffect(() => {
    if (!researchPage) return;
    const detect = () => {
      setLauncherBlocked(
        Boolean(document.querySelector('dialog[open]:not([data-knowledge-dialog]), [aria-modal="true"]'))
        || document.documentElement.dataset.siliconTheater === 'open',
      );
    };
    const observer = new MutationObserver(detect);
    observer.observe(document.documentElement, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'aria-modal', 'data-silicon-theater'],
      childList: true,
    });
    detect();
    return () => observer.disconnect();
  }, [researchPage]);

  const control = useMemo<KnowledgeControl>(
    () => ({ entries, context, favorites: activeFavorites, ready, open, openSearch, search, toggleFavorite, recordVisit }),
    [entries, context, activeFavorites, ready, open, openSearch, search, toggleFavorite, recordVisit],
  );

  return (
    <KnowledgeControlContext.Provider value={control}>
      {children}
      {mounted && researchPage && !activeShown && !launcherBlocked
        && createPortal(
          <button type="button" style={LAUNCHER_STYLE} onPointerDown={e => e.preventDefault()} onClick={() => open()} aria-label="展开知识镜" title="知识镜">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" style={LAUNCHER_ICON_STYLE} aria-hidden="true">
              <circle cx="10" cy="10" r="6" />
              <path d="m14.5 14.5 6 6M7 10h6M10 7v6" />
            </svg>
            <span>知识镜</span>
          </button>,
          document.body,
        )}
      {shouldMountRuntime && (
        <Suspense fallback={null}>
          <KnowledgeSyncRuntime
            pathname={pathname}
            visible={visible}
            ready={ready}
            bundle={bundle}
            entries={entries}
            loadBundle={loadBundle}
            ensureSearchClient={ensureSearchClient}
            search={search}
            runtimeRef={runtimeRef}
            pendingQueueRef={pendingQueueRef}
            onShownChange={setShown}
            onFavoritesChange={handleFavoritesChange}
            onContextChange={handleContextChange}
          />
        </Suspense>
      )}
    </KnowledgeControlContext.Provider>
  );
}
