'use client';

import { useCallback, useMemo } from 'react';
import ArtifactShelf, { type ArtifactShelfItem } from '@/components/agent/ArtifactShelf';
import { artifactScope, useArtifactLibrary } from '@/components/agent/useArtifactLibrary';
import type { ArtifactRecord } from '@/lib/agent/artifact-library';
import {
  dispatchAttachToChat,
  isSafeLocalImageDataUrl,
  type EvixAssetCategory,
} from '@/lib/agent/chat-attachments';
import {
  applyReportFrame,
  parseEditorContent,
  type EditorContent,
} from '@/lib/editor-model';
import styles from './IdeWorkbench.module.css';

export type IdeArtifactShelfTabProps = {
  owner: string;
  projectId: string | null;
  report: EditorContent;
  pendingCandidateReport: EditorContent | null;
  pendingChangeSetId?: string;
  activeSectionId: string | null;
  onApplyArtifact: (
    record: ArtifactRecord,
    sectionId: string | null,
  ) => { ok: boolean; reason?: string };
  onCommitReport: (next: EditorContent, message?: string) => void;
  onSendPrompt: (prompt: string) => void;
  onFocusAgent: () => void;
  onCloseTab: () => void;
};

function mapShelfKindToCategory(
  kind: ArtifactShelfItem['kind'],
  hasImageThumb: boolean,
): EvixAssetCategory {
  if (kind === 'file' && hasImageThumb) return 'image';
  if (kind === 'formula') return 'text';
  return kind;
}

export default function IdeArtifactShelfTab({
  owner,
  projectId,
  report,
  pendingCandidateReport,
  pendingChangeSetId,
  activeSectionId,
  onApplyArtifact,
  onCommitReport,
  onSendPrompt,
  onFocusAgent,
  onCloseTab,
}: IdeArtifactShelfTabProps) {
  const normalizedOwner = owner || 'guest';
  const isGuestOffline = normalizedOwner === 'guest' && projectId === null;
  const resolvedSectionId = activeSectionId ?? report.report[0]?.id ?? null;

  const liveScope = useMemo(
    () => (isGuestOffline ? null : artifactScope(normalizedOwner, projectId)),
    [isGuestOffline, normalizedOwner, projectId],
  );

  const readCurrent = useCallback(
    () => ({
      scope: liveScope,
      content: report,
      sectionId: resolvedSectionId,
      blocked: false,
    }),
    [liveScope, report, resolvedSectionId],
  );

  const handleApplyRecord = useCallback(
    (record: ArtifactRecord, sectionId: string | null): { ok: boolean; reason?: string } => {
      const delegated = onApplyArtifact(record, sectionId);
      if (delegated.ok) return delegated;

      try {
        if (record.value.type === 'cover') {
          const next = parseEditorContent({
            ...report,
            title: record.value.title,
            subtitle: record.value.subtitle,
            accent: record.value.accent,
          });
          onCommitReport(next, `已应用封面标题“${record.title}”。`);
          return { ok: true };
        }
        if (record.value.type === 'frame') {
          const next = applyReportFrame(report, record.value.frame);
          onCommitReport(next, `已应用页框方案“${record.title}”。`);
          return { ok: true };
        }
        if (record.value.type === 'text') {
          const targetId = sectionId ?? record.value.section.id;
          const exists = report.report.some(s => s.id === targetId);
          const nextSections = exists
            ? report.report.map(s =>
                s.id === targetId
                  ? { ...s, body: record.value.type === 'text' ? record.value.section.body : s.body }
                  : s,
              )
            : [...report.report, record.value.section];
          const next = parseEditorContent({ ...report, report: nextSections });
          onCommitReport(next, `已将段落素材“${record.title}”写入报告章节。`);
          return { ok: true };
        }
      } catch (err) {
        return {
          ok: false,
          reason: err instanceof Error ? err.message : '当前报告暂未接收该素材。',
        };
      }

      return delegated;
    },
    [onApplyArtifact, onCommitReport, report],
  );

  const candidateArg = useMemo(
    () =>
      pendingCandidateReport
        ? { id: pendingChangeSetId ?? 'ide-candidate', report: pendingCandidateReport }
        : null,
    [pendingCandidateReport, pendingChangeSetId],
  );

  const shelf = useArtifactLibrary({
    owner: normalizedOwner,
    projectId,
    content: report,
    candidate: candidateArg,
    selectedSectionId: resolvedSectionId,
    offlineGuestEnabled: isGuestOffline,
    readCurrent,
    apply: handleApplyRecord,
    onSay: onSendPrompt,
  });

  const handleSendToChat = useCallback(
    (item: ArtifactShelfItem) => {
      const safeThumb =
        item.thumbnailUrl &&
        isSafeLocalImageDataUrl(item.thumbnailUrl) &&
        item.thumbnailUrl.length <= 120_000
          ? item.thumbnailUrl
          : undefined;
      const mime = safeThumb?.startsWith('data:image/svg+xml')
        ? 'image/svg+xml'
        : safeThumb?.startsWith('data:image/jpeg')
          ? 'image/jpeg'
          : safeThumb?.startsWith('data:image/webp')
            ? 'image/webp'
            : safeThumb
              ? 'image/png'
              : 'application/octet-stream';
      dispatchAttachToChat([
        {
          id: `artifact-${item.id}-${Date.now().toString(36)}`,
          name: item.title,
          category: mapShelfKindToCategory(item.kind, Boolean(safeThumb)),
          mime,
          origin: '素材架',
          artifactId: item.id,
          artifactVersion: item.version,
          ...(item.fingerprint ? { artifactHash: item.fingerprint } : {}),
          ...(safeThumb ? { previewDataUrl: safeThumb } : {}),
          ...(item.detail ? { excerpt: item.detail } : {}),
          ...(isGuestOffline ? { ephemeral: true } : {}),
        },
      ]);
      onFocusAgent();
    },
    [isGuestOffline, onFocusAgent],
  );

  return (
    <div className={styles.artifactShelfTabHost} data-testid="ide-artifact-shelf">
      <ArtifactShelf
        items={shelf.items}
        selectedId={shelf.selectedId}
        preview={shelf.preview}
        busy={shelf.busy}
        error={shelf.error}
        unavailableReason={shelf.unavailableReason}
        offlineGuestActive={isGuestOffline}
        onSelect={shelf.onSelect}
        onClose={onCloseTab}
        onUse={shelf.onUse}
        onEdit={shelf.onEdit}
        onRename={shelf.onRename}
        onSendToChat={handleSendToChat}
        onExport={shelf.onExport}
        onArchive={shelf.onArchive}
        onCommand={shelf.onCommand}
        onImport={(file, kind) => {
          void shelf.onImport(file, kind);
        }}
        onCapture={shelf.onCapture}
      />
    </div>
  );
}
