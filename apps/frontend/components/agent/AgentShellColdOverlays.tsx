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
import type { ArtifactImportOutcome } from './useArtifactLibrary';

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
  expectedScope?: string | null;
  isBatchAlive?: () => boolean;
  say?: (line: Line, chips?: AgentTurn['chips']) => void;
  go?: (room: RoomId) => void;
  isStillSameScope?: () => boolean;
  onArtifactImport: (
    file: File,
    kind: 'cover' | 'diagram' | 'file',
    meta?: ArtifactImportMeta,
    expectedScope?: string | null,
    onDeferredOutcome?: (outcome: ArtifactImportOutcome) => void,
  ) => Promise<ArtifactImportOutcome | void> | ArtifactImportOutcome | void;
  dispatchPrompt: (prompt: string) => void | Promise<void>;
  openCopilot: () => void;
};

const PENDING_TEMP_SHELF_SYMBOL = Symbol.for('evix.pending-temp-shelf.v1');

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

  const imageJobs: Array<{ id: string; file: File }> = [];
  for (const att of attachments) {
    if (att.category !== 'image') continue;
    const stashed = attMod.getStashedAttachmentFile(att.id);
    if (!stashed) continue;
    const aligned =
      stashed.name === att.name
        ? stashed
        : attMod.renameStashedAttachmentFile(att.id, att.name) ?? stashed;
    imageJobs.push({ id: att.id, file: aligned });
  }

  const namesSummary =
    attachments
      .slice(0, 3)
      .map(a => `“${a.name}”`)
      .join('、') + (attachments.length > 3 ? ` 等 ${attachments.length} 项文件` : '');

  const buildReceiptTurn = (
    outcomes: ReadonlyMap<string, ArtifactImportOutcome>,
    pendingImages: number,
  ): AgentTurn => {
    let archivedImageCount = 0;
    let queuedOfflineImageCount = 0;
    let overflowOfflineImageCount = 0;
    let invalidFileImageCount = 0;
    let storageFailedImageCount = 0;
    let rejectedImageCount = 0;
    for (const outcome of outcomes.values()) {
      if (outcome === 'queued-offline') queuedOfflineImageCount += 1;
      else if (outcome === 'overflow-offline') overflowOfflineImageCount += 1;
      else if (outcome === 'invalid-file') invalidFileImageCount += 1;
      else if (outcome === 'storage-failed') storageFailedImageCount += 1;
      else if (outcome === 'rejected') rejectedImageCount += 1;
      else archivedImageCount += 1;
    }

    const chips: NonNullable<AgentTurn['chips']> = [];
    let hasDatasetOrPdf = false;
    let addedEditorChip = false;
    let addedPreflightChip = false;
    let addedAnalysisNavChip = false;
    let addedDiagnoseNavChip = false;
    let addedShelfNavChip = false;
    let addedEphemeralShelfChip = false;
    let addedPreflightNavChip = false;
    let metadataOnlyCount = 0;

    const isMemoryOnlyTarget =
      deps.expectedScope === 'offline-guest' || Boolean(deps.expectedScope?.includes('"offline-guest:'));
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
        const imgOutcome = outcomes.get(att.id);
        if (hasLiveFile) {
          if (pendingImages === 0 && (imgOutcome === 'accepted' || imgOutcome === 'queued-offline')) {
            const tempRoute = isMemoryOnlyTarget || imgOutcome === 'queued-offline';
            chips.push({
              label: `在素材架中查看“${att.name}”`,
              action: { type: 'href', href: `#evix-file/${tempRoute ? 'shelf-temp' : 'shelf'}/${encodedId}` },
              ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
            });
          }
        } else {
          metadataOnlyCount += 1;
          if (att.ephemeral) {
            if (!addedEphemeralShelfChip) {
              addedEphemeralShelfChip = true;
              chips.push({
                label: `在临时素材架中查看“${att.name}”`,
                action: { type: 'href', href: `#evix-file/shelf-temp/${encodedId}` },
                ...(!hasDatasetOrPdf && chips.length === 0 ? { primary: true as const } : {}),
              });
            }
          } else if (!addedShelfNavChip) {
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

    const guidanceText =
      metadataOnlyCount === attachments.length
        ? '以上为工作台内引用记录，未携带本地文件实体；可点击上方文件名重命名，或从下方直接切换至对应模块继续操作。'
        : metadataOnlyCount > 0
          ? '本地实体文件可通过下方入口直接载入对应模块，工作台引用项可直接切换至对应模块查看；点击上方文件名均可重命名。'
          : '随时可点击上方消息卡片中的文件名直接重命名，或通过下方快捷入口一键送入对应模块处理。';

    const lines: AgentTurn['lines'] = [
      [
        { text: `已接收 ${namesSummary}。` },
        ...(pendingImages > 0
          ? [{ text: `正在将 ${pendingImages} 张图片核验并同步至素材架…`, mark: 'dim' as const }]
          : []),
        ...(archivedImageCount > 0
          ? [
              {
                text: isMemoryOnlyTarget
                  ? `其中 ${archivedImageCount} 张图片已收存至本页临时素材架（关闭或刷新页面后清空）。`
                  : `其中 ${archivedImageCount} 张图片已按当前文件名收存至素材架。`,
                mark: 'dim' as const,
              },
            ]
          : []),
        ...(queuedOfflineImageCount > 0
          ? [
              {
                text: `其中 ${queuedOfflineImageCount} 张图片已暂存在本页内存中，打开素材架启用临时空间后将自动导入。`,
                mark: 'dim' as const,
              },
            ]
          : []),
        ...(overflowOfflineImageCount > 0
          ? [
              {
                text: `另有 ${overflowOfflineImageCount} 张图片超出离线暂存上限（16 张）未能暂存，请先启用本地临时素材架或重新连接后再导入。`,
                mark: 'dim' as const,
              },
            ]
          : []),
        ...(invalidFileImageCount > 0
          ? [
              {
                text: `其中 ${invalidFileImageCount} 张图片为空或超过 6 MB 单文件上限，未写入素材架。`,
                mark: 'dim' as const,
              },
            ]
          : []),
        ...(storageFailedImageCount > 0
          ? [
              {
                text: `其中 ${storageFailedImageCount} 张图片因格式校验或素材架容量限制未能保存，请打开素材架查看具体提示。`,
                mark: 'dim' as const,
              },
            ]
          : []),
        ...(rejectedImageCount > 0
          ? [{ text: `其中 ${rejectedImageCount} 张图片暂未写入素材架（当前账号或项目未确认）。`, mark: 'dim' as const }]
          : []),
      ],
      [{ text: guidanceText, mark: 'dim' }],
    ];

    return {
      lines,
      ...(chips.length ? { chips: chips.slice(0, 6), chipsLabel: '快捷去向' } : {}),
    };
  };

  const isMemoryOnlyTarget =
    deps.expectedScope === 'offline-guest' || Boolean(deps.expectedScope?.includes('"offline-guest:'));
  const imageJobIdSet = new Set(imageJobs.map(j => j.id));
  const initialAttachments: ThreadAttachment[] = attachments.map(att =>
    att.previewDataUrl && (isMemoryOnlyTarget || deps.expectedScope === null || imageJobIdSet.has(att.id))
      ? { ...att, ephemeral: true }
      : att,
  );
  const imageOutcomes = new Map<string, ArtifactImportOutcome>();
  const receiptId = crypto.randomUUID();
  let boundUserMsgId: string | null = null;
  const patchReceiptIfPresent = () => {
    if (!threadMod.threads.find(receiptId)) return;
    threadMod.threads.patch(receiptId, cur =>
      cur.role === 'agent' ? { ...cur, turn: buildReceiptTurn(imageOutcomes, 0) } : cur,
    );
  };
  const promoteDurableAttachmentPreviews = () => {
    if (isMemoryOnlyTarget || !boundUserMsgId) return;
    const liveUser = threadMod.threads.find(boundUserMsgId);
    if (!liveUser || liveUser.role !== 'user' || !liveUser.attachments?.length) return;
    const origEphemeralIds = new Set(attachments.filter(a => a.ephemeral).map(a => a.id));
    const durableAccepted = new Set(
      [...imageOutcomes.entries()]
        .filter(([id, out]) => out === 'accepted' && !origEphemeralIds.has(id))
        .map(([id]) => id),
    );
    if (!durableAccepted.size) return;
    if (!liveUser.attachments.some(a => durableAccepted.has(a.id) && a.ephemeral)) return;
    threadMod.threads.patch(boundUserMsgId, cur => {
      if (cur.role !== 'user' || !cur.attachments?.length) return cur;
      return {
        ...cur,
        attachments: cur.attachments.map(a => {
          if (!durableAccepted.has(a.id) || !a.ephemeral) return a;
          const rest = { ...a };
          delete rest.ephemeral;
          return rest;
        }),
      };
    });
  };

  const runImageArchival = async () => {
    for (const job of imageJobs) {
      if (deps.isBatchAlive && !deps.isBatchAlive()) {
        imageOutcomes.set(job.id, 'rejected');
        continue;
      }
      if (deps.expectedScope === null) {
        imageOutcomes.set(job.id, job.file.size > 0 && job.file.size <= 6_000_000 ? 'rejected' : 'invalid-file');
        continue;
      }
      const rawOutcome = await onArtifactImport(
        job.file,
        'file',
        {
          origin: '对话拖入',
          classification: 'user_provided',
        },
        deps.expectedScope,
        settledOutcome => {
          imageOutcomes.set(job.id, settledOutcome);
          patchReceiptIfPresent();
        },
      );
      imageOutcomes.set(job.id, rawOutcome ?? 'accepted');
    }
  };

  if (!scopeOk()) return;

  if (!cleanText) {
    // Record the user turn and initial receipt BEFORE awaiting image archival so a fast follow-up
    // in a brand-new conversation can never drop the user's attachments.
    const userMsgId = crypto.randomUUID();
    boundUserMsgId = userMsgId;
    threadMod.threads.append([
      {
        id: userMsgId,
        at: Date.now(),
        role: 'user',
        text: `已随附 ${attachments.length} 项研究文件`,
        attachments: initialAttachments,
      },
      {
        id: receiptId,
        at: Date.now(),
        role: 'agent',
        turn: buildReceiptTurn(imageOutcomes, imageJobs.length),
      },
    ]);
    if (imageJobs.length > 0) {
      await runImageArchival();
      promoteDurableAttachmentPreviews();
      patchReceiptIfPresent();
    }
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
  let receiptCommitted = false;
  let archivalDone = imageJobs.length === 0;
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
      boundUserMsgId = matchedId;
      queueMicrotask(() => {
        const liveMsg = threadMod.threads.find(matchedId);
        if (!liveMsg || liveMsg.role !== 'user') return;
        if (!liveMsg.attachments?.length) {
          threadMod.threads.patch(matchedId, cur =>
            cur.role === 'user' && !cur.attachments?.length ? { ...cur, attachments: initialAttachments } : cur,
          );
        }
        if (archivalDone) promoteDurableAttachmentPreviews();
        if (threadMod.threads.find(matchedId)) {
          receiptCommitted = true;
          threadMod.threads.appendAfter(matchedId, {
            id: receiptId,
            at: Date.now(),
            role: 'agent',
            turn: buildReceiptTurn(imageOutcomes, archivalDone ? 0 : imageJobs.length),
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

  const archivalPromise = imageJobs.length > 0 ? runImageArchival() : Promise.resolve();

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

  if (imageJobs.length > 0) {
    await archivalPromise;
    archivalDone = true;
    if (receiptCommitted) {
      promoteDurableAttachmentPreviews();
      patchReceiptIfPresent();
    }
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
  const match = /^#evix-file\/(analysis|diagnose|preflight|design|shelf|shelf-temp|editor)\/(.+)$/u.exec(href);
  if (!match) return false;
  const target = match[1];
  let attachmentId: string;
  try {
    attachmentId = decodeURIComponent(match[2]);
  } catch {
    return false;
  }
  if (target === 'shelf' || target === 'shelf-temp') {
    if (target === 'shelf-temp') {
      (globalThis as Record<symbol, unknown>)[PENDING_TEMP_SHELF_SYMBOL] = true;
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('evix:open-temp-shelf'));
      }
    }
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
