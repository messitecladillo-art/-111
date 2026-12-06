'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import type { Service } from '@evix/shared';
import type { WorkKind } from '@/components/figures/report-workstation/ReportWorkstationLazy';
import type { Questionnaire } from '@/lib/questionnaire';
import type { BrainPresetId, BrainStatus, CustomBrainOverride } from '@/lib/agent/brain-client';
import type { ArtifactImportMeta } from '@/lib/agent/artifact-library-ops';
import type { ThreadAttachment } from '@/lib/agent/chat-attachments';
import type { RoomId } from '@/lib/agent/rooms';
import type { AgentTurn, Line } from '@/lib/agent/router';
import type { EffectiveBrainSummary } from './AgentModelConfigModal';

const AgentModelConfigModal = dynamic(
  () => import('./AgentModelConfigModal').then(m => m.AgentModelConfigModal),
  { ssr: false, loading: () => <p role="status">正在准备模型连接设置</p> },
);

const AgentEmptyWorkbenchInner = dynamic(
  () => import('./AgentShellSecondaryPanels').then(m => m.AgentEmptyWorkbench),
  { ssr: false, loading: () => <p role="status">正在准备智能研究工作台</p> },
);

const AgentTheaterOverlayInner = dynamic(
  () => import('./AgentShellSecondaryPanels').then(m => m.AgentTheaterOverlay),
  { ssr: false, loading: () => <p role="status">正在准备硅基样本预演</p> },
);

export type AgentColdBrainModalProps = {
  chatService: Service | null;
  effectiveBrain: EffectiveBrainSummary;
  brainStatus: BrainStatus | null;
  customBrain: CustomBrainOverride | null;
  setCustomBrain: (next: CustomBrainOverride | null) => void;
  onOpenServices?: () => void;
  onClose: () => void;
};

export function AgentColdBrainModal({
  chatService,
  effectiveBrain,
  brainStatus,
  customBrain,
  setCustomBrain,
  onOpenServices,
  onClose,
}: AgentColdBrainModalProps) {
  const [brainPresetDraft, setBrainPresetDraft] = useState<BrainPresetId>('deepseek');
  const [brainModelDraft, setBrainModelDraft] = useState('');
  const [brainKeyDraft, setBrainKeyDraft] = useState('');

  return (
    <AgentModelConfigModal
      chatService={chatService}
      effectiveBrain={effectiveBrain}
      brainStatus={brainStatus}
      brainPresetDraft={brainPresetDraft}
      setBrainPresetDraft={setBrainPresetDraft}
      brainModelDraft={brainModelDraft}
      setBrainModelDraft={setBrainModelDraft}
      brainKeyDraft={brainKeyDraft}
      setBrainKeyDraft={setBrainKeyDraft}
      customBrain={customBrain}
      setCustomBrain={setCustomBrain}
      onOpenServices={onOpenServices}
      onClose={onClose}
    />
  );
}

type FullEmptyProps = ComponentProps<typeof import('./AgentShellSecondaryPanels')['AgentEmptyWorkbench']>;
export type AgentColdEmptyWorkbenchProps = Omit<FullEmptyProps, 'benchStation' | 'setBenchStation'>;

export function AgentColdEmptyWorkbench(props: AgentColdEmptyWorkbenchProps) {
  const [benchStation, setBenchStation] = useState<WorkKind>('survey');
  return <AgentEmptyWorkbenchInner {...props} benchStation={benchStation} setBenchStation={setBenchStation} />;
}

type FullTheaterProps = ComponentProps<typeof import('./AgentShellSecondaryPanels')['AgentTheaterOverlay']>;
export type AgentColdTheaterOverlayProps = Omit<
  FullTheaterProps,
  'theaterTopicDesign' | 'ensureTheaterTopicDesign'
>;

export function AgentColdTheaterOverlay(props: AgentColdTheaterOverlayProps) {
  const [theaterTopicDesign, setTheaterTopicDesign] = useState<{ topic: string; design: Questionnaire } | null>(null);
  const ensureTheaterTopicDesign = useCallback((rawTopic: string) => {
    void import('@/lib/agent/agent-shell-cold-bridge').then(m =>
      m.executeEnsureTheaterTopicDesignCold(rawTopic, built =>
        setTheaterTopicDesign(prev => (prev?.topic === built.topic ? prev : built)),
      ),
    );
  }, []);
  const { open, topic } = props.theaterConfig;
  useEffect(() => {
    if (open && topic) ensureTheaterTopicDesign(topic);
  }, [open, topic, ensureTheaterTopicDesign]);

  return (
    <AgentTheaterOverlayInner
      {...props}
      theaterTopicDesign={theaterTopicDesign}
      ensureTheaterTopicDesign={ensureTheaterTopicDesign}
    />
  );
}

const SECRET_KEY_RE = /^[/／]密钥(?:\s|$)|\bsk-[A-Za-z0-9_-]{12,}/u;
const CHAT_ATTACH_DECORATE_TTL_MS = 15_000;

export type SendWithAttachmentsColdDeps = {
  text: string;
  attachments: ThreadAttachment[];
  chatMode: 'command' | 'model';
  canDispatchModel: boolean;
  owner?: string | null;
  say?: (line: Line, chips?: AgentTurn['chips']) => void;
  go?: (room: RoomId) => void;
  isStillSameScope?: () => boolean;
  onArtifactImport: (file: File, kind: 'cover' | 'diagram' | 'file', meta?: ArtifactImportMeta) => void;
  dispatchPrompt: (prompt: string) => void | Promise<void>;
  openCopilot: () => void;
};

export async function executeSendWithAttachmentsCold(deps: SendWithAttachmentsColdDeps): Promise<void> {
  const {
    text,
    attachments,
    chatMode,
    canDispatchModel,
    owner,
    say,
    go,
    isStillSameScope,
    onArtifactImport,
    dispatchPrompt,
    openCopilot,
  } = deps;
  if (!attachments.length) return;
  const scopeOk = () => (isStillSameScope ? isStillSameScope() : true);
  if (!scopeOk()) return;

  const cleanText = text.trim();
  if (SECRET_KEY_RE.test(cleanText)) {
    const warningLine: Line = [
      {
        text: '检测到可能的服务密钥，本条内容与附件均未写入对话。请在模型设置中接入服务。',
        mark: 'dim',
      },
    ];
    say?.(warningLine);
    go?.('services');
    return;
  }

  openCopilot();

  const [attMod, threadMod] = await Promise.all([
    import('@/lib/agent/chat-attachments'),
    import('./threads'),
  ]);
  if (!scopeOk()) return;

  let archivedImageCount = 0;
  for (const att of attachments) {
    if (att.category !== 'image') continue;
    const stashed = attMod.getStashedAttachmentFile(att.id);
    if (!stashed) continue;
    const aligned =
      stashed.name === att.name
        ? stashed
        : attMod.renameStashedAttachmentFile(att.id, att.name) ?? stashed;
    if (!scopeOk()) return;
    onArtifactImport(aligned, 'file', { origin: '对话拖入', classification: 'user_provided' });
    archivedImageCount += 1;
  }

  const chips: NonNullable<AgentTurn['chips']> = [];
  let hasDatasetOrPdf = false;
  let addedEditorChip = false;
  let addedPreflightChip = false;
  let addedAnalysisNavChip = false;
  let addedDiagnoseNavChip = false;
  let addedShelfNavChip = false;
  let addedPreflightNavChip = false;
  let metadataOnlyCount = 0;

  for (const att of attachments) {
    const ext = attMod.splitFileStemAndExt(att.name).ext.toLowerCase();
    const encodedId = encodeURIComponent(att.id);
    const hasLiveFile = Boolean(attMod.getStashedAttachmentFile(att.id));

    if (att.category === 'dataset' || ext === '.csv' || ext === '.tsv' || ext === '.xlsx' || ext === '.sav') {
      if (hasLiveFile) {
        hasDatasetOrPdf = true;
        chips.push({
          label: `在数据分析中载入“${att.name}”`,
          action: { type: 'href', href: `#evix-file/analysis/${encodedId}` },
          primary: true,
        });
      } else {
        metadataOnlyCount += 1;
        if (!addedAnalysisNavChip) {
          addedAnalysisNavChip = true;
          chips.push({
            label: '打开数据分析',
            action: { type: 'open', room: 'analysis' },
            ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
          });
        }
      }
    } else if (ext === '.pdf' || att.mime === 'application/pdf') {
      if (hasLiveFile) {
        hasDatasetOrPdf = true;
        chips.push({
          label: `在文献研究中解析“${att.name}”`,
          action: { type: 'href', href: `#evix-file/diagnose/${encodedId}` },
          primary: true,
        });
      } else {
        metadataOnlyCount += 1;
        if (!addedDiagnoseNavChip) {
          addedDiagnoseNavChip = true;
          chips.push({
            label: '打开文献研究',
            action: { type: 'open', room: 'diagnose' },
            ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
          });
        }
      }
    } else if (
      att.category === 'image' ||
      att.category === 'cover' ||
      att.category === 'frame' ||
      att.category === 'diagram' ||
      att.category === 'chart'
    ) {
      if (hasLiveFile) {
        chips.push({
          label: `在素材架中查看“${att.name}”`,
          action: { type: 'href', href: `#evix-file/shelf/${encodedId}` },
          ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
        });
      } else {
        metadataOnlyCount += 1;
        if (!addedShelfNavChip) {
          addedShelfNavChip = true;
          chips.push({
            label: '打开素材架',
            action: { type: 'href', href: `#evix-file/shelf/${encodedId}` },
            ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
          });
        }
      }
      if (!addedEditorChip) {
        addedEditorChip = true;
        chips.push({
          label: '用于报告封面/配图',
          action: { type: 'open', room: 'editor' },
        });
      }
    } else if (ext === '.docx' || ext === '.pptx') {
      if (hasLiveFile) {
        chips.push({
          label: `送入提交体检“${att.name}”`,
          action: { type: 'href', href: `#evix-file/preflight/${encodedId}` },
          ...(!hasDatasetOrPdf && !addedPreflightChip ? { primary: true as const } : {}),
        });
        addedPreflightChip = true;
      } else {
        metadataOnlyCount += 1;
        if (!addedPreflightNavChip) {
          addedPreflightNavChip = true;
          chips.push({
            label: '打开提交体检',
            action: { type: 'open', room: 'preflight' },
            ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
          });
        }
      }
    } else if (!hasLiveFile) {
      metadataOnlyCount += 1;
    }
  }

  const namesSummary =
    attachments
      .slice(0, 3)
      .map(a => `“${a.name}”`)
      .join('、') + (attachments.length > 3 ? ` 等 ${attachments.length} 项文件` : '');

  const guidanceText =
    metadataOnlyCount === attachments.length
      ? '以上为工作台内引用记录，未携带本地文件实体；可点击上方文件名重命名，或从下方直接切换至对应模块继续操作。'
      : metadataOnlyCount > 0
        ? '本地实体文件可通过下方入口直接载入对应模块，工作台引用项可直接切换至对应模块查看；点击上方文件名均可重命名。'
        : '随时可点击上方消息卡片中的文件名直接重命名，或通过下方快捷入口一键送入对应模块处理。';

  const lines: AgentTurn['lines'] = [
    [
      { text: `已接收 ${namesSummary}。` },
      ...(archivedImageCount > 0
        ? [{ text: `其中 ${archivedImageCount} 张图片已按当前文件名收存至素材架。`, mark: 'dim' as const }]
        : []),
    ],
    [{ text: guidanceText, mark: 'dim' }],
  ];

  const receiptTurn: AgentTurn = {
    lines,
    ...(chips.length ? { chips: chips.slice(0, 6), chipsLabel: '快捷去向' } : {}),
  };

  if (!scopeOk()) return;

  if (!cleanText) {
    threadMod.threads.append([
      {
        ...threadMod.stamp(),
        role: 'user',
        text: `已随附 ${attachments.length} 项研究文件`,
        attachments,
      },
      {
        ...threadMod.stamp(),
        role: 'agent',
        turn: receiptTurn,
      },
    ]);
    return;
  }

  const useModelPrompt = !/^[/／]/u.test(cleanText) && chatMode === 'model' && canDispatchModel;
  const forwarded = useModelPrompt
    ? attMod.formatAttachmentMessagePrompt(cleanText, attachments)
    : cleanText;

  const scopeOwner = owner ?? null;
  const beforeBook = threadMod.threads.view(scopeOwner);
  const beforeActiveId = beforeBook.active;
  const beforeThreadIds = new Set(beforeBook.threads.map(t => t.id));
  const beforeActiveThread = beforeBook.threads.find(t => t.id === beforeActiveId) ?? null;
  const beforeMessageIds = new Set((beforeActiveThread?.messages ?? []).map(m => m.id));

  let handled = false;
  let unsubscribe = () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    unsubscribe();
    unsubscribe = () => {};
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const tryDecorate = () => {
    if (handled) return;
    const liveBook = threadMod.threads.view(scopeOwner);
    const targetThread =
      beforeActiveId !== null
        ? liveBook.threads.find(t => t.id === beforeActiveId) ?? null
        : liveBook.threads.find(t => !beforeThreadIds.has(t.id) && t.projectId === beforeBook.draftProject) ?? null;
    if (!targetThread) return;

    for (let i = targetThread.messages.length - 1; i >= 0; i -= 1) {
      const msg = targetThread.messages[i];
      if (msg.role !== 'user' || beforeMessageIds.has(msg.id)) continue;
      if (msg.text.trim() !== forwarded && msg.text.trim() !== cleanText) continue;
      handled = true;
      cleanup();
      const matchedId = msg.id;
      queueMicrotask(() => {
        const liveMsg = threadMod.threads.find(matchedId);
        if (!liveMsg || liveMsg.role !== 'user') return;
        if (!liveMsg.attachments?.length) {
          threadMod.threads.patch(matchedId, cur =>
            cur.role === 'user' && !cur.attachments?.length ? { ...cur, attachments } : cur,
          );
        }
        if (threadMod.threads.find(matchedId)) {
          threadMod.threads.appendAfter(matchedId, {
            ...threadMod.stamp(),
            role: 'agent',
            turn: receiptTurn,
          });
        }
      });
      return;
    }
  };

  unsubscribe = threadMod.threads.subscribe(tryDecorate);
  timer = setTimeout(cleanup, CHAT_ATTACH_DECORATE_TTL_MS);
  if (typeof (timer as { unref?: () => void }).unref === 'function') {
    (timer as { unref: () => void }).unref();
  }

  if (!scopeOk()) {
    cleanup();
    return;
  }

  try {
    const maybePending = dispatchPrompt(forwarded);
    if (maybePending && typeof (maybePending as Promise<unknown>).then === 'function') {
      await maybePending;
    }
  } catch (err) {
    cleanup();
    throw err;
  }

  tryDecorate();
  if (handled) {
    await Promise.resolve();
  }
}

export async function executeOpenChatFileActionCold(
  href: string,
  deps: {
    go: (room: RoomId) => void;
    openArtifactShelf: () => void;
    setStage: (stage: 'chat' | 'paper' | 'advisors' | 'library') => void;
    say?: (line: Line, chips?: AgentTurn['chips']) => void;
  },
): Promise<boolean> {
  const match = /^#evix-file\/(analysis|diagnose|preflight|design|shelf|editor)\/(.+)$/u.exec(href);
  if (!match) return false;
  const target = match[1];
  let attachmentId: string;
  try {
    attachmentId = decodeURIComponent(match[2]);
  } catch {
    return false;
  }
  if (target === 'shelf') {
    deps.openArtifactShelf();
    return true;
  }
  if (target === 'editor') {
    deps.go('editor');
    return true;
  }
  const room = target as 'analysis' | 'diagnose' | 'preflight' | 'design';
  const attMod = await import('@/lib/agent/chat-attachments');
  const file = attMod.getStashedAttachmentFile(attachmentId);
  if (!file) {
    const noticeLine: Line = [
      {
        text: '该本地文件句柄在刷新后已释放，请重新将该文件拖入对话框或在模块内选择原文件。',
        mark: 'dim',
      },
    ];
    if (deps.say) {
      deps.say(noticeLine);
    } else {
      const threadMod = await import('./threads');
      threadMod.threads.append([
        { ...threadMod.stamp(), role: 'agent', turn: { lines: [noticeLine] } },
      ]);
    }
    return true;
  }
  attMod.dispatchOpenFileInModule({ room, attachmentId, file });
  deps.go(room);
  return true;
}
