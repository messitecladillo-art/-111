'use client';

import dynamic from 'next/dynamic';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from 'react';
import type { ThreadAttachment } from '@/lib/agent/chat-attachments';
import type { Project, Service } from '@evix/shared';
import type { AgentQuestionnaireProposal } from '@/lib/agent-questionnaire-proposal';
import type { ArtifactRecord, ArtifactSeed } from '@/lib/agent/artifact-library';
import type { ArtifactImportMeta } from '@/lib/agent/artifact-library-ops';
import type { RoomId } from '@/lib/agent/rooms';
import type { AgentAction, AgentTurn, Line, Mark, Span } from '@/lib/agent/router';
import type { SectionRevisionProposal } from '@/lib/agent/section-revision';
import type { EditorContent } from '@/lib/editor-model';
import type { InsertItem } from '@/lib/report-insert';
import {
  BRIEF_LIMIT,
  GenerationProvider,
  useGeneration,
  type Generation,
} from './generation';
import {
  sectionRevisionArtifact,
  useArtifactLibrary,
  type ArtifactImportOutcome,
} from './useArtifactLibrary';
import { createKeyedListMotion } from '@/lib/workspace-motion';
import { STAGE_ORDER, useIlluminationPulse, type StageDirection, type StageOrderKey } from './useEvixMotion';
import type {
  BrainComposerMenuInfo,
  ComposerChoice,
  ComposerMenuName,
} from './ComposerMenus';

const ArtifactLibraryDrawer = dynamic(() => import('./ArtifactLibraryDrawer'), {
  ssr: false,
  loading: () => <p role="status">正在载入素材架…</p>,
});

const LazyComposerAttachmentBar = dynamic(() => import('./ComposerAttachmentBar'), {
  ssr: false,
});

const EVIX_ASSET_DRAG_MIME_LOCAL = 'application/x-evix-asset';
const EVIX_COMPOSER_CHIP_MIME_LOCAL = 'application/x-evix-composer-chip';
const EVIX_ATTACH_TO_CHAT_EVENT_LOCAL = 'evix:attach-to-chat';

type ChatAttachmentsModule = typeof import('@/lib/agent/chat-attachments');
let chatAttachmentsPromise: Promise<ChatAttachmentsModule> | null = null;
function loadChatAttachments(): Promise<ChatAttachmentsModule> {
  chatAttachmentsPromise ??= import('@/lib/agent/chat-attachments').catch(err => {
    chatAttachmentsPromise = null;
    throw err;
  });
  return chatAttachmentsPromise;
}

function hasComposerChipDragQuick(dt: DataTransfer | null | undefined): boolean {
  if (!dt?.types) return false;
  return Array.from(dt.types).includes(EVIX_COMPOSER_CHIP_MIME_LOCAL);
}

function hasEvixOrFileDragQuick(dt: DataTransfer | null | undefined): boolean {
  if (!dt || hasComposerChipDragQuick(dt)) return false;
  if (dt.files && dt.files.length > 0) return true;
  const types = dt.types ? Array.from(dt.types) : [];
  return types.includes('Files') || types.includes(EVIX_ASSET_DRAG_MIME_LOCAL);
}

type ComposerMenusModule = typeof import('./ComposerMenus');

let cachedMenus: ComposerMenusModule | null = null;
let menusPromise: Promise<ComposerMenusModule> | null = null;

export function preloadComposerMenus(): Promise<ComposerMenusModule> {
  menusPromise ??= import('./ComposerMenus')
    .then(loaded => {
      cachedMenus = loaded;
      return loaded;
    })
    .catch(err => {
      menusPromise = null;
      throw err;
    });
  return menusPromise;
}

export function peekComposerMenus(): ComposerMenusModule | null {
  return cachedMenus;
}

export type SlashCommandOption = ReturnType<ComposerMenusModule['matchCommands']>[number];

export function matchSlashCommandsIfLoaded(
  word: string | null,
  dismissed: string,
  value: string,
  menusMod: ComposerMenusModule | null,
): SlashCommandOption[] {
  const activeMenus = menusMod ?? cachedMenus;
  if (word === null || dismissed === value || !activeMenus) return [];
  return activeMenus.matchCommands(word);
}

export function completeSlashCommand(params: {
  options: readonly SlashCommandOption[];
  index: number;
  run: boolean;
  word: string | null;
  onSend: (text: string) => void;
  onChange: (next: string) => void;
}): void {
  const command = params.options[params.index];
  if (!command) return;
  if (params.run && (!command.args || params.word === command.name)) {
    params.onSend(`/${command.name}`);
  } else {
    params.onChange(`/${command.name} `);
  }
}

export function handleComposerDeferredKeyDown(params: {
  event: KeyboardEvent<HTMLTextAreaElement>;
  value: string;
  word: string | null;
  options: readonly SlashCommandOption[];
  selected: number;
  history: readonly string[];
  recall: number;
  setActive: (next: number) => void;
  setDismissed: (val: string) => void;
  setValue: (val: string) => void;
  setRecall: (idx: number) => void;
  onSend: (text: string) => void;
  onChange: (next: string) => void;
}): boolean {
  const {
    event,
    value,
    word,
    options,
    selected,
    history,
    recall,
    setActive,
    setDismissed,
    setValue,
    setRecall,
    onSend,
    onChange,
  } = params;

  if (options.length > 0) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((selected + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
      return true;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      completeSlashCommand({ options, index: selected, run: false, word, onSend, onChange });
      return true;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      completeSlashCommand({ options, index: selected, run: true, word, onSend, onChange });
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      setDismissed(value);
      return true;
    }
  }

  const browsing = value === '' || (recall >= 0 && value === history[recall]);
  if (browsing && history.length > 0 && (event.key === 'ArrowUp' || (event.key === 'ArrowDown' && recall >= 0))) {
    event.preventDefault();
    const next =
      event.key === 'ArrowUp'
        ? recall < 0
          ? history.length - 1
          : Math.max(0, recall - 1)
        : recall + 1;
    if (next >= history.length) {
      setValue('');
      setRecall(-1);
    } else {
      setValue(history[next]);
      setRecall(next);
    }
    return true;
  }

  return false;
}

export type ComposerProps = {
  onSend: (t: string) => void;
  onSendWithAttachments?: (t: string, attachments: ThreadAttachment[]) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  account: 'loading' | 'guest' | 'ready';
  onNeedLists: () => void;
  projects: ComposerChoice[];
  projectId: string | null;
  onProject: (id: string | null) => void;
  services: ComposerChoice[];
  serviceId: string;
  onService: (id: string) => void;
  mode: 'command' | 'model';
  onMode: (m: 'command' | 'model') => void;
  chatLabel: string;
  onOpen: (r: RoomId) => void;
  onDraftWriter?: (w: (t: string) => boolean) => () => void;
  brainInfo?: BrainComposerMenuInfo;
};

export type ComposerTopOverlaysProps = {
  menusMod: ComposerMenusModule | null;
  menu: ComposerMenuName;
  setMenu: (next: ComposerMenuName) => void;
  selected: number;
  options: SlashCommandOption[];
  setActive: (idx: number) => void;
  onPickCommand: (idx: number) => void;
  wrapRef: RefObject<HTMLDivElement | null>;
  projectBtnRef: RefObject<HTMLButtonElement | null>;
  attachBtnRef: RefObject<HTMLButtonElement | null>;
  modelBtnRef: RefObject<HTMLButtonElement | null>;
  account: 'loading' | 'guest' | 'ready';
  projects: ComposerChoice[];
  projectId: string | null;
  onProject: (id: string | null) => void;
  onCloseMenu: () => void;
};

export function ComposerTopOverlays({
  menusMod,
  menu,
  setMenu,
  selected,
  options,
  setActive,
  onPickCommand,
  wrapRef,
  projectBtnRef,
  attachBtnRef,
  modelBtnRef,
  account,
  projects,
  projectId,
  onProject,
  onCloseMenu,
}: ComposerTopOverlaysProps) {
  const activeMenus = menusMod ?? cachedMenus;
  if (!activeMenus) return null;
  return (
    <>
      {(menu !== null || selected >= 0) && (
        <activeMenus.ComposerMenuBehavior
          menu={menu}
          setMenu={setMenu}
          selected={selected}
          wrapRef={wrapRef}
          projectBtnRef={projectBtnRef}
          attachBtnRef={attachBtnRef}
          modelBtnRef={modelBtnRef}
        />
      )}
      {menu === 'project' && (
        <activeMenus.ProjectPopupMenu
          account={account}
          projects={projects}
          projectId={projectId}
          onProject={onProject}
          onClose={onCloseMenu}
        />
      )}
      {options.length > 0 && (
        <activeMenus.CommandPopupList
          options={options}
          selected={selected}
          onHover={setActive}
          onPick={onPickCommand}
        />
      )}
    </>
  );
}

export function ComposerAttachMenuMount({
  menusMod,
  onOpen,
  onPickFiles,
  onClose,
}: {
  menusMod: ComposerMenusModule | null;
  onOpen: (room: RoomId) => void;
  onPickFiles?: () => void;
  onClose: () => void;
}) {
  const activeMenus = menusMod ?? cachedMenus;
  if (!activeMenus) return null;
  return <activeMenus.AttachPopupMenu onOpen={onOpen} onPickFiles={onPickFiles} onClose={onClose} />;
}

const COMPOSER_FILE_ACCEPT =
  'image/png,image/jpeg,image/webp,image/svg+xml,.csv,.tsv,.xlsx,.sav,.pdf,.docx,.pptx,.txt,.md,.json';

function mergeAttachments(
  prev: ThreadAttachment[],
  incoming: readonly ThreadAttachment[],
): ThreadAttachment[] {
  if (!incoming.length) return prev;
  const seen = new Set(prev.map(item => item.id));
  const next = [...prev];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    next.push(item);
  }
  return next.slice(-12);
}

export function onComposerDragOver(
  event: DragEvent<HTMLElement>,
  setDragging: (next: boolean) => void,
): boolean {
  if (!hasEvixOrFileDragQuick(event.dataTransfer)) return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
  setDragging(true);
  return true;
}

export function onComposerDragLeave(
  event: DragEvent<HTMLElement>,
  setDragging: (next: boolean) => void,
): void {
  const related = event.relatedTarget as Node | null;
  if (related && event.currentTarget.contains(related)) return;
  setDragging(false);
}

export async function onComposerDrop(
  dt: DataTransfer | null,
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>,
): Promise<void> {
  if (hasComposerChipDragQuick(dt)) return;
  const mod = await loadChatAttachments();
  const items = await mod.extractDroppedChatAttachments(dt);
  if (!items.length) return;
  setAttachments(prev => mergeAttachments(prev, items));
}

export async function onComposerDropPayload(
  rawAssetJson: string,
  files: readonly File[],
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>,
  isChipDrop = false,
): Promise<void> {
  if (isChipDrop) return;
  const mod = await loadChatAttachments();
  if (rawAssetJson) {
    const fakeDt = {
      getData: (type: string) => (type === EVIX_ASSET_DRAG_MIME_LOCAL ? rawAssetJson : ''),
      files: [] as unknown as FileList,
    } as DataTransfer;
    const items = await mod.extractDroppedChatAttachments(fakeDt);
    if (items.length) {
      setAttachments(prev => mergeAttachments(prev, items));
      return;
    }
  }
  if (files.length) {
    const items = await mod.attachmentsFromFiles(files, '拖入文件');
    if (items.length) setAttachments(prev => mergeAttachments(prev, items));
  }
}

export async function onComposerPasteFiles(
  files: Iterable<File>,
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>,
  origin = '粘贴文件',
): Promise<void> {
  const mod = await loadChatAttachments();
  const items = await mod.attachmentsFromFiles(files, origin);
  if (!items.length) return;
  setAttachments(prev => mergeAttachments(prev, items));
}

export function triggerComposerFilePicker(
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>,
): void {
  if (typeof document === 'undefined') return;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.multiple = true;
  picker.accept = COMPOSER_FILE_ACCEPT;
  picker.onchange = () => {
    const picked = Array.from(picker.files ?? []);
    picker.value = '';
    if (picked.length) {
      void onComposerPasteFiles(picked, setAttachments, '本地选取');
    }
  };
  picker.click();
}

export function ComposerAttachmentBar(props: {
  attachments: readonly ThreadAttachment[];
  dragging: boolean;
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>;
  onPickFiles: () => void;
}) {
  return <LazyComposerAttachmentBar {...props} />;
}

export function ComposerModelMenuMount({
  menusMod,
  account,
  mode,
  onMode,
  chatLabel,
  services,
  serviceId,
  onService,
  brainInfo,
  onOpen,
  onClose,
}: {
  menusMod: ComposerMenusModule | null;
  account: 'loading' | 'guest' | 'ready';
  mode: 'command' | 'model';
  onMode: (mode: 'command' | 'model') => void;
  chatLabel: string;
  services: ComposerChoice[];
  serviceId: string;
  onService: (id: string) => void;
  brainInfo?: BrainComposerMenuInfo;
  onOpen: (room: RoomId) => void;
  onClose: () => void;
}) {
  const activeMenus = menusMod ?? cachedMenus;
  if (!activeMenus) return null;
  return (
    <activeMenus.ModelPopupMenu
      account={account}
      mode={mode}
      onMode={onMode}
      chatLabel={chatLabel}
      services={services}
      serviceId={serviceId}
      onService={onService}
      brainInfo={brainInfo}
      onOpen={onOpen}
      onClose={onClose}
    />
  );
}

// ============================================================================
// Zero-Hydration-Loop Lazy Generation Bridge & Context Scope
// ============================================================================

const NOOP = () => {};
const span = (text: string, mark?: Mark): Span => (mark ? { text, mark } : { text });

export type SerializableGenerationLists = {
  state: 'idle' | 'loading' | 'ready' | 'error';
  projects: Project[];
  services: Service[];
  error: string;
  busy: boolean;
  preferences: Generation['preferences'];
};

export type GenerationImperativeMethods = Pick<
  Generation,
  'prefer' | 'load' | 'start' | 'submit' | 'cancel' | 'reconcile' | 'bring'
>;

export const IDLE_GENERATION_LISTS: SerializableGenerationLists = {
  state: 'idle',
  projects: [],
  services: [],
  error: '',
  busy: false,
  preferences: {},
};

export function buildFallbackGenerationStartTurn(
  account: 'loading' | 'guest' | 'ready',
  brief: string,
  projectId?: string,
): AgentTurn {
  if (account === 'guest') {
    return {
      lines: [
        [span('起草问卷需要使用你绑定的生成服务并将草案存入项目，请先登录账号。')],
        [span('登录后再次发起即可，发送前我会先请你核对研究需求。', 'dim')],
      ],
      chips: [{ label: '邮箱登录 ↗', action: { type: 'href', href: '/login' }, primary: true }],
    };
  }
  return {
    lines: [
      [span('可以。我会先读取项目当前的问卷版本，再用你选定的服务起草一份问卷建议。')],
      [
        span(
          '发送给服务商的仅有下方这段研究需求，费用按所选服务商实际账单结算。生成结果存为项目内的待审草案，不会直接改动现有问卷。',
          'dim',
        ),
      ],
    ],
    cards: [
      {
        kind: 'consent',
        brief: brief.slice(0, BRIEF_LIMIT),
        state: 'open',
        ...(projectId ? { projectId } : {}),
      },
    ],
  };
}

export const IDLE_GENERATION_METHODS: GenerationImperativeMethods = {
  prefer: NOOP,
  load: NOOP,
  start: (brief: string, projectId?: string) =>
    buildFallbackGenerationStartTurn('guest', brief, projectId),
  submit: NOOP,
  cancel: NOOP,
  reconcile: NOOP,
  bring: NOOP,
};

export function extractGenerationSnapshot(
  gen: Pick<Generation, 'lists' | 'busy' | 'preferences'>,
): SerializableGenerationLists {
  return {
    state: gen.lists.state,
    projects: gen.lists.projects,
    services: gen.lists.services,
    error: gen.lists.error,
    busy: gen.busy,
    preferences: {
      research: gen.preferences.research,
      questionnaire: gen.preferences.questionnaire,
      report: gen.preferences.report,
    },
  };
}

export function computeGenerationStateSignature(snap: SerializableGenerationLists): string {
  const projPart = snap.projects.map(p => `${p.id}:${p.title}`).join('\u001e');
  const svcPart = snap.services
    .map(s => `${s.id}:${s.revision}:${s.label}:${s.model}:${s.capabilities.join(',')}`)
    .join('\u001e');
  const prefPart = `${snap.preferences.research ?? ''},${snap.preferences.questionnaire ?? ''},${snap.preferences.report ?? ''}`;
  return [snap.state, snap.busy ? '1' : '0', snap.error, prefPart, projPart, svcPart].join('\u001f');
}

export const IDLE_GENERATION_SIGNATURE: string =
  computeGenerationStateSignature(IDLE_GENERATION_LISTS);

export function LazyGenerationBridge({
  publishProposal,
  onOpenRoom,
  projectId,
  autoLoadWhenReady,
  onBindMethods,
  onSync,
}: {
  publishProposal: (proposal: AgentQuestionnaireProposal) => void;
  onOpenRoom: (room: RoomId) => void;
  projectId: string | null;
  autoLoadWhenReady: boolean;
  onBindMethods: (methods: GenerationImperativeMethods) => void;
  onSync: (snap: SerializableGenerationLists, sig: string) => void;
}) {
  const gen = useGeneration(publishProposal, onOpenRoom, projectId);
  const { account, load } = gen;
  const lastSigRef = useRef<string>(IDLE_GENERATION_SIGNATURE);

  useEffect(() => {
    if (autoLoadWhenReady && account === 'ready') {
      load();
    }
  }, [autoLoadWhenReady, account, load]);

  useLayoutEffect(() => {
    onBindMethods({
      prefer: gen.prefer,
      load: gen.load,
      start: gen.start,
      submit: gen.submit,
      cancel: gen.cancel,
      reconcile: gen.reconcile,
      bring: gen.bring,
    });
    const snap = extractGenerationSnapshot(gen);
    const nextSig = computeGenerationStateSignature(snap);
    if (lastSigRef.current === nextSig) return;
    lastSigRef.current = nextSig;
    onSync(snap, nextSig);
  });

  useEffect(
    () => () => {
      onBindMethods(IDLE_GENERATION_METHODS);
    },
    [onBindMethods],
  );

  return null;
}

export function LazyGenerationProviderScope({
  value,
  children,
}: {
  value: Generation;
  children: ReactNode;
}) {
  return <GenerationProvider value={value}>{children}</GenerationProvider>;
}

// ============================================================================
// Zero-Hydration-Loop Lazy Artifact Library Bridge & Drawer Host
// ============================================================================

export type ArtifactImperativeHandle = {
  onProduced: (seed: ArtifactSeed) => void;
  onImport: (
    file: File,
    kind: 'cover' | 'diagram' | 'file',
    meta?: ArtifactImportMeta,
    expectedScope?: string | null,
    onDeferredOutcome?: (outcome: ArtifactImportOutcome) => void,
  ) => Promise<ArtifactImportOutcome> | ArtifactImportOutcome;
  readScope?: () => string | null;
};

export const IDLE_ARTIFACT_HANDLE: ArtifactImperativeHandle = {
  onProduced: NOOP,
  onImport: () => Promise.resolve('rejected'),
};

const PENDING_TEMP_SHELF_SYMBOL = Symbol.for('evix.pending-temp-shelf.v1');
function consumePendingTempShelf(): boolean {
  const host = globalThis as Record<symbol, unknown>;
  if (!host[PENDING_TEMP_SHELF_SYMBOL]) return false;
  delete host[PENDING_TEMP_SHELF_SYMBOL];
  return true;
}

export function LazyArtifactLibraryBridge({
  owner,
  projectId,
  content,
  candidate,
  rawSectionCandidate,
  selectedSectionId,
  canCommitScope,
  readCurrent,
  apply,
  onSay,
  onBindHandle,
  onSyncCount,
  artifactOpen,
  artifactNotice,
  setArtifactNotice,
  paperContent,
  paperRef,
  stage,
  setStage,
  setPickedSection,
  pickSection,
  triggerXrefSynapse,
  onCloseDrawer,
}: {
  owner: string | null;
  projectId: string | null;
  content: EditorContent | null;
  candidate: { id: string; report: EditorContent } | null;
  rawSectionCandidate: { id: string; anchor: SectionRevisionProposal['anchor']; paragraphs: string[] } | null;
  selectedSectionId: string | null;
  canCommitScope?: (scope: string) => boolean;
  readCurrent: () => {
    scope: string | null;
    content: EditorContent | null;
    sectionId: string | null;
    blocked: boolean;
  };
  apply: (record: ArtifactRecord, sectionId: string | null) => { ok: boolean; reason?: string };
  onSay: (text: string) => void;
  onBindHandle: (handle: ArtifactImperativeHandle | null) => void;
  onSyncCount: (count: number) => void;
  artifactOpen: boolean;
  artifactNotice: string | null;
  setArtifactNotice: (msg: string | null) => void;
  paperContent: EditorContent;
  paperRef: RefObject<HTMLDivElement | null>;
  stage: 'chat' | 'paper' | 'advisors' | 'library';
  setStage: (next: 'chat' | 'paper' | 'advisors' | 'library') => void;
  setPickedSection: (id: string | null) => void;
  pickSection: (id: string) => void;
  triggerXrefSynapse: (kind: 'xref' | 'cite', id: string, scroll: boolean) => void;
  onCloseDrawer: () => void;
}) {
  const liveScope = readCurrent().scope;
  const isLocalGuest = owner === 'guest' && projectId === null;
  const offlineDisconnected = isLocalGuest && liveScope === null;
  const [shelfMode, setShelfMode] = useState<{
    consented: boolean;
    viewingOffline: boolean;
    prevIsLocalGuest: boolean;
    prevDisconnected: boolean;
    prevOpen: boolean;
  }>(() => {
    const wantsTemp = artifactOpen && consumePendingTempShelf();
    return {
      consented: isLocalGuest && wantsTemp,
      viewingOffline: isLocalGuest && wantsTemp,
      prevIsLocalGuest: isLocalGuest,
      prevDisconnected: offlineDisconnected,
      prevOpen: artifactOpen,
    };
  });
  const identityOrLinkChanged =
    shelfMode.prevIsLocalGuest !== isLocalGuest ||
    shelfMode.prevDisconnected !== offlineDisconnected;
  if (identityOrLinkChanged || shelfMode.prevOpen !== artifactOpen) {
    const wantsTemp = artifactOpen && consumePendingTempShelf();
    const closedWhileConnected = !artifactOpen && !offlineDisconnected;
    setShelfMode({
      consented: !isLocalGuest
        ? false
        : wantsTemp
          ? true
          : identityOrLinkChanged && offlineDisconnected
            ? false
            : shelfMode.consented,
      viewingOffline: !isLocalGuest
        ? false
        : wantsTemp
          ? true
          : identityOrLinkChanged || closedWhileConnected
            ? false
            : shelfMode.viewingOffline,
      prevIsLocalGuest: isLocalGuest,
      prevDisconnected: offlineDisconnected,
      prevOpen: artifactOpen,
    });
  }
  const isLocalGuestRef = useRef(isLocalGuest);
  useLayoutEffect(() => {
    isLocalGuestRef.current = isLocalGuest;
  }, [isLocalGuest]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onOpenTempShelf = () => {
      consumePendingTempShelf();
      if (!isLocalGuestRef.current) return;
      setShelfMode(prev => (prev.consented && prev.viewingOffline ? prev : { ...prev, consented: true, viewingOffline: true }));
    };
    window.addEventListener('evix:open-temp-shelf', onOpenTempShelf);
    return () => window.removeEventListener('evix:open-temp-shelf', onOpenTempShelf);
  }, []);
  const offlineGuestActive = isLocalGuest && shelfMode.consented && shelfMode.viewingOffline;

  const sectionCandidate = useMemo(
    () =>
      rawSectionCandidate
        ? {
            id: rawSectionCandidate.id,
            seed: sectionRevisionArtifact(rawSectionCandidate as SectionRevisionProposal),
          }
        : null,
    [rawSectionCandidate],
  );

  const artifacts = useArtifactLibrary({
    owner,
    projectId,
    content,
    candidate,
    sectionCandidate,
    selectedSectionId,
    offlineGuestEnabled: offlineGuestActive,
    canCommitScope,
    readCurrent,
    apply,
    onSay,
  });

  const lastCountRef = useRef<number>(0);

  useLayoutEffect(() => {
    onBindHandle({
      onProduced: artifacts.onProduced,
      onImport: artifacts.onImport,
      readScope: artifacts.readScope,
    });
    if (lastCountRef.current !== artifacts.count) {
      lastCountRef.current = artifacts.count;
      onSyncCount(artifacts.count);
    }
  });

  useEffect(
    () => () => {
      onBindHandle(null);
    },
    [onBindHandle],
  );

  if (!artifactOpen) return null;

  return (
    <ArtifactLibraryDrawer
      artifacts={artifacts}
      artifactNotice={artifactNotice}
      setArtifactNotice={setArtifactNotice}
      readCurrentScope={() => artifacts.readScope?.() ?? readCurrent().scope}
      offlineGuestActive={offlineGuestActive}
      onEnableOfflineGuest={
        offlineDisconnected && !offlineGuestActive && Boolean(artifacts.unavailableReason)
          ? () => setShelfMode(prev => ({ ...prev, consented: true, viewingOffline: true }))
          : undefined
      }
      onToggleOfflineShelf={
        isLocalGuest && !offlineDisconnected && (shelfMode.consented || Boolean(artifacts.hasOfflineData))
          ? () => setShelfMode(prev => ({ ...prev, consented: true, viewingOffline: !prev.viewingOffline }))
          : undefined
      }
      paperContent={paperContent}
      paperRef={paperRef}
      stage={stage}
      setStage={setStage}
      setPickedSection={setPickedSection}
      pickSection={pickSection}
      triggerXrefSynapse={triggerXrefSynapse}
      onClose={onCloseDrawer}
    />
  );
}

// ============================================================================
// Zero-Hydration-Loop Lazy Shell Motion & Illumination Pulse Bridge
// ============================================================================

export function computeStageDirection(
  prevKey: string,
  nextKey: string,
  reducedMotion: boolean,
): StageDirection {
  if (reducedMotion || prevKey === nextKey) return 'forward';
  const prevRank = prevKey in STAGE_ORDER ? STAGE_ORDER[prevKey as StageOrderKey] : 0;
  const nextRank = nextKey in STAGE_ORDER ? STAGE_ORDER[nextKey as StageOrderKey] : 0;
  return nextRank < prevRank ? 'backward' : 'forward';
}

export function LazyShellMotionBridge({
  stageSwitchRef,
  ids,
  activeId,
  lightScore,
  onSyncPulse,
  artifactOpen,
  artifactPanelRef,
  focusInput,
  currentPanel,
  readHotkeyTarget,
  onDismissRailMenu,
  onExpandCopilot,
}: {
  stageSwitchRef: RefObject<HTMLElement | null>;
  ids: readonly string[];
  activeId: string | null;
  lightScore: number;
  onSyncPulse: (pulsing: boolean) => void;
  artifactOpen?: boolean;
  artifactPanelRef?: RefObject<HTMLElement | null>;
  focusInput?: () => void;
  currentPanel?: () => RoomId | null;
  readHotkeyTarget?: () => {
    toggleSide: () => void;
    lastPanel: { room: RoomId; hash: string } | null;
    stepSection: (by: number) => void;
  };
  onDismissRailMenu?: () => void;
  onExpandCopilot?: () => void;
}) {
  const motionRef = useRef<{
    node: HTMLElement;
    motion: ReturnType<typeof createKeyedListMotion>;
  } | null>(null);
  const pulsing = useIlluminationPulse(lightScore);
  const lastPulseRef = useRef<boolean>(false);
  const handlersRef = useRef({ focusInput, currentPanel, readHotkeyTarget, onDismissRailMenu, onExpandCopilot });

  useLayoutEffect(() => {
    handlersRef.current = { focusInput, currentPanel, readHotkeyTarget, onDismissRailMenu, onExpandCopilot };
    const node = stageSwitchRef.current;
    if (motionRef.current?.node !== node) {
      motionRef.current?.motion.dispose();
      motionRef.current = node ? { node, motion: createKeyedListMotion(node) } : null;
    }
    motionRef.current?.motion.update(ids, activeId, 'horizontal', true);
    if (lastPulseRef.current !== pulsing) {
      lastPulseRef.current = pulsing;
      onSyncPulse(pulsing);
    }
  });

  useEffect(() => {
    if (!focusInput || typeof window === 'undefined') return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      const h = handlersRef.current;
      const target = event.target as HTMLElement | null;
      const typing = !!target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
      if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) h.focusInput?.();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        h.readHotkeyTarget?.().toggleSide();
      }
      if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
        event.preventDefault();
        const reopen = h.readHotkeyTarget?.().lastPanel ?? null;
        if (h.currentPanel?.()) window.location.hash = '';
        else if (reopen) window.location.hash = reopen.hash;
      }
      if (event.key === 'Escape') h.onDismissRailMenu?.();
      if (!typing && (event.key === '[' || event.key === ']') && !event.ctrlKey && !event.metaKey && !event.altKey) {
        h.readHotkeyTarget?.().stepSection(event.key === ']' ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusInput]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let activeZone: HTMLElement | null = null;
    const clearZone = () => {
      if (activeZone) {
        activeZone.removeAttribute('data-drop-active');
        activeZone = null;
      }
    };
    const resolveZone = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof HTMLElement)) return null;
      if (target.closest('[data-composer-dropzone="true"]')) return null;
      return target.closest<HTMLElement>('[data-chat-dropzone="true"]');
    };
    const onDragOver = (event: globalThis.DragEvent) => {
      const zone = resolveZone(event.target);
      if (!zone || !hasEvixOrFileDragQuick(event.dataTransfer)) {
        clearZone();
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      if (activeZone !== zone) {
        clearZone();
        activeZone = zone;
        zone.setAttribute('data-drop-active', 'true');
      }
    };
    const onDragLeave = (event: globalThis.DragEvent) => {
      if (!activeZone) return;
      const related = event.relatedTarget as Node | null;
      if (!related || !activeZone.contains(related)) clearZone();
    };
    const onDrop = (event: globalThis.DragEvent) => {
      const zone = resolveZone(event.target);
      clearZone();
      if (!zone || !hasEvixOrFileDragQuick(event.dataTransfer)) return;
      event.preventDefault();
      const rawAssetJson = (() => {
        try {
          return event.dataTransfer?.getData(EVIX_ASSET_DRAG_MIME_LOCAL) || '';
        } catch {
          return '';
        }
      })();
      const droppedFiles = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
      handlersRef.current.onExpandCopilot?.();
      void loadChatAttachments().then(async mod => {
        const items = rawAssetJson
          ? await mod.extractDroppedChatAttachments({
              getData: (type: string) => (type === EVIX_ASSET_DRAG_MIME_LOCAL ? rawAssetJson : ''),
              files: [] as unknown as FileList,
            } as DataTransfer)
          : droppedFiles.length
            ? await mod.attachmentsFromFiles(droppedFiles, '拖入文件')
            : [];
        if (items.length) mod.dispatchAttachToChat(items);
      });
    };
    const onAttachIncoming = () => {
      handlersRef.current.onExpandCopilot?.();
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', clearZone);
    window.addEventListener(EVIX_ATTACH_TO_CHAT_EVENT_LOCAL, onAttachIncoming);
    return () => {
      clearZone();
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', clearZone);
      window.removeEventListener(EVIX_ATTACH_TO_CHAT_EVENT_LOCAL, onAttachIncoming);
    };
  }, []);

  useEffect(() => {
    if (!artifactOpen || !artifactPanelRef || typeof document === 'undefined') return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panelElement = artifactPanelRef.current;
    const frame = requestAnimationFrame(() =>
      panelElement?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true }),
    );
    return () => {
      cancelAnimationFrame(frame);
      if (
        previous?.isConnected &&
        (document.activeElement === document.body || panelElement?.contains(document.activeElement))
      ) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [artifactOpen, artifactPanelRef]);

  useEffect(
    () => () => {
      motionRef.current?.motion.dispose();
      motionRef.current = null;
    },
    [],
  );

  return null;
}

export function dispatchStudioInsertAction(
  action: Extract<AgentAction, { type: 'insertStudioBlock' | 'insertReference' | 'insertFinding' }>,
  deps: {
    sendToReport: (payload: { id: string; node: string; source: string; items: InsertItem[] }) => void;
    setStage: (next: 'chat' | 'paper' | 'advisors' | 'library') => void;
    closePanel: () => void;
    say: (line: Line) => void;
  },
): void {
  if (action.type === 'insertStudioBlock') {
    const cleanParagraphs = action.paragraphs.filter(p => typeof p === 'string' && p.trim()).slice(0, 12);
    const items: InsertItem[] = [
      ...(action.tableResult
        ? [
            {
              kind: 'table' as const,
              result: action.tableResult,
              caption: (action.tableCaption ?? `${action.title}结果汇总`).trim().slice(0, 160),
            },
          ]
        : []),
      ...cleanParagraphs.map(text => ({ kind: 'paragraph' as const, text })),
    ];
    if (!items.length) return;
    deps.sendToReport({ id: crypto.randomUUID(), node: action.node, source: '证见工坊', items });
    deps.setStage('paper');
    deps.closePanel();
    deps.say([span(`已将“${action.title}”写入报告对应章节，可随时在编辑器顶部撤销。`, 'dim')]);
    return;
  }
  if (action.type === 'insertReference') {
    deps.sendToReport({
      id: crypto.randomUUID(),
      node: 'references',
      source: '文献核验',
      items: [{ kind: 'reference', entry: action.entry }],
    });
    deps.setStage('paper');
    deps.closePanel();
    deps.say([span(`已核验并登记参考文献“${action.entry.title.slice(0, 32)}”至目录，可随时在编辑器顶部撤销。`, 'dim')]);
    return;
  }
  const items: InsertItem[] = [
    { kind: 'finding', finding: action.finding, ...(action.result ? { result: action.result } : {}) },
    ...(action.paragraph && action.paragraph.trim()
      ? [{ kind: 'paragraph' as const, text: action.paragraph.trim() }]
      : []),
  ];
  deps.sendToReport({
    id: crypto.randomUUID(),
    node: action.node || 'conclusion.findings',
    source: '研究发现登记',
    items,
  });
  deps.setStage('paper');
  deps.closePanel();
  deps.say([span(`已登记研究发现“${action.finding.title.slice(0, 32)}”并同步至报告，可随时在编辑器顶部撤销。`, 'dim')]);
}

export function beginShellPanelResizeDrag(params: {
  startX: number;
  startWidth: number;
  sideReserve: number;
  panelKey: string;
  panelEl?: HTMLElement | null;
  shellEl?: HTMLElement | null;
  handleEl?: HTMLElement | null;
  pointerId?: number;
  setDragging: (v: boolean) => void;
  setPanelWidth: (updater: number | ((prev: number | null) => number | null)) => void;
}): void {
  const { startX, startWidth, sideReserve, panelKey, panelEl, shellEl, handleEl, pointerId, setDragging, setPanelWidth } = params;
  const resolvedShell = shellEl ?? panelEl?.parentElement ?? null;
  const limit = () => Math.max(480, window.innerWidth - 52 - 24 - sideReserve - 360);
  let latestWidth = startWidth;
  let moved = false;
  let rafId = 0;
  setDragging(true);
  const syncDomWidth = (width: number) => {
    if (panelEl) panelEl.style.setProperty('--panel-w', `${width}px`);
    if (resolvedShell) resolvedShell.style.setProperty('--dock-panel', `${width + 8}px`);
  };
  const applyWidth = () => {
    rafId = 0;
    if (panelEl) syncDomWidth(latestWidth);
    else setPanelWidth(latestWidth);
  };
  const move = (e: PointerEvent) => {
    const next = Math.round(Math.min(limit(), Math.max(480, startWidth + startX - e.clientX)));
    if (next === latestWidth) return;
    moved = true;
    latestWidth = next;
    if (!rafId) rafId = window.requestAnimationFrame(applyWidth);
  };
  const finish = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (moved) syncDomWidth(latestWidth);
    if (handleEl && typeof pointerId === 'number') {
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) handleEl.releasePointerCapture(pointerId);
      } catch {
        /* ignore */
      }
    }
    setDragging(false);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    if (!moved) return;
    setPanelWidth(latestWidth);
    try {
      window.localStorage.setItem(panelKey, String(latestWidth));
    } catch {
      /* ignore */
    }
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}

export function resetShellPanelResizeWidth(params: {
  panelEl?: HTMLElement | null;
  shellEl?: HTMLElement | null;
  panelKey: string;
  defaultWidth?: number;
  setPanelWidth: (updater: number | null) => void;
}): void {
  const { panelEl, shellEl, panelKey, defaultWidth, setPanelWidth } = params;
  const resolvedShell = shellEl ?? panelEl?.parentElement ?? null;
  try {
    window.localStorage.removeItem(panelKey);
  } catch {
    /* ignore */
  }
  if (typeof defaultWidth === 'number') {
    setPanelWidth(defaultWidth);
    if (panelEl) panelEl.style.setProperty('--panel-w', `${defaultWidth}px`);
    if (resolvedShell) resolvedShell.style.setProperty('--dock-panel', `${defaultWidth + 8}px`);
  } else {
    setPanelWidth(null);
    panelEl?.style.removeProperty('--panel-w');
    resolvedShell?.style.removeProperty('--dock-panel');
  }
}

export function ShelfLauncherBtn({
  count,
  open,
  className,
  onClick,
}: {
  count: number;
  open: boolean;
  className?: string;
  onClick: () => void;
}) {
  const label = `${open ? '收起' : '打开'}素材架${count > 0 ? `，${count} 项素材` : ''}`;
  return (
    <button
      type="button"
      className={className}
      data-open={open}
      aria-expanded={open}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{
        position: 'relative',
        width: 34,
        height: 34,
        borderRadius: 10,
        border: open ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
        background: open ? 'var(--c-accent-soft)' : 'var(--c-raise)',
        color: 'var(--c-accent)',
      }}
    >
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        style={{ width: 20, height: 20 }}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        aria-hidden="true"
      >
        <rect x="6" y="2" width="11" height="13" rx="2" opacity="0.55" />
        <rect x="3" y="5" width="11" height="13" rx="2" fill="var(--c-raise)" />
        <path d="M5.5 9.5h6M5.5 12.5h4.5" />
      </svg>
      {count > 0 && (
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: -4,
            right: -5,
            display: 'grid',
            minWidth: 18,
            height: 18,
            padding: '0 4px',
            placeItems: 'center',
            border: '2px solid var(--c-bg)',
            borderRadius: 10,
            color: 'var(--c-fg)',
            background: 'var(--c-side)',
            fontSize: 10,
            fontWeight: 650,
            lineHeight: 1,
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}
