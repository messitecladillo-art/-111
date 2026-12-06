'use client';

import { useRef, useState, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import {
  EVIX_COMPOSER_CHIP_MIME,
  applySafeFileRename,
  assetCategoryLabel,
  formatBytesCompact,
  isSafeLocalImageDataUrl,
  renameStashedAttachmentFile,
  reorderChatAttachments,
  serializeEvixDragAsset,
  splitFileStemAndExt,
  type ThreadAttachment,
} from '@/lib/agent/chat-attachments';
import styles from './ComposerAttachmentBar.module.css';

export type ComposerAttachmentBarProps = {
  attachments: readonly ThreadAttachment[];
  dragging: boolean;
  setAttachments: Dispatch<SetStateAction<ThreadAttachment[]>>;
  onPickFiles: () => void;
};

export default function ComposerAttachmentBar({
  attachments,
  dragging,
  setAttachments,
  onPickFiles,
}: ComposerAttachmentBarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const dragChipId = useRef<string | null>(null);
  const chipRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [draggingChipId, setDraggingChipId] = useState<string | null>(null);
  const [sortOver, setSortOver] = useState<{ id: string; side: 'before' | 'after' } | null>(null);

  const isChipReorderDrag = (e: DragEvent<HTMLElement>): boolean => {
    if (dragChipId.current) return true;
    const types = e.dataTransfer?.types;
    return !!types && Array.from(types).includes(EVIX_COMPOSER_CHIP_MIME);
  };

  const clearChipDrag = () => {
    dragChipId.current = null;
    setDraggingChipId(null);
    setSortOver(null);
  };

  const moveChipByKey = (attId: string, direction: -1 | 1) => {
    const idx = attachments.findIndex(item => item.id === attId);
    if (idx < 0) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= attachments.length) return;
    const targetId = attachments[targetIdx].id;
    setAttachments(prev => reorderChatAttachments(prev, attId, targetId, direction > 0));
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => chipRefs.current.get(attId)?.focus());
    }
  };

  const startRename = (att: ThreadAttachment) => {
    setEditingId(att.id);
    setDraftName(att.name);
  };

  const commitRename = (att: ThreadAttachment, raw: string) => {
    setEditingId(null);
    const nextName = applySafeFileRename(att.name, raw);
    if (nextName === att.name) return;
    renameStashedAttachmentFile(att.id, nextName);
    setAttachments(prev =>
      prev.map(item => (item.id === att.id ? { ...item, name: nextName } : item)),
    );
  };

  const removeItem = (id: string) => {
    if (editingId === id) setEditingId(null);
    setAttachments(prev => prev.filter(item => item.id !== id));
  };

  return (
    <div
      className={styles.attachmentTray}
      role="region"
      aria-label="已附带文件，点击或按 F2 重命名，拖动或按 Alt 加左右方向键调整顺序"
      onDragEnter={e => {
        if (!isChipReorderDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onDragOver={e => {
        if (!isChipReorderDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
      }}
      onDrop={e => {
        if (!isChipReorderDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        clearChipDrag();
      }}
    >
      {dragging && !draggingChipId && (
        <div className={styles.chatDropBanner} role="status">
          松开即可将图片或研究文件加入对话 · 加入后点击文件名可直接重命名
        </div>
      )}
      {attachments.length > 0 && (
        <div className={styles.attachmentList}>
          {attachments.map(att => {
            const safeThumb = isSafeLocalImageDataUrl(att.previewDataUrl) ? att.previewDataUrl : null;
            const sizeLabel = formatBytesCompact(att.sizeBytes);
            const isEditing = editingId === att.id;
            return (
              <div
                key={att.id}
                ref={el => {
                  if (el) chipRefs.current.set(att.id, el);
                  else chipRefs.current.delete(att.id);
                }}
                tabIndex={isEditing ? -1 : 0}
                className={styles.attachmentChip}
                draggable={!isEditing}
                data-editing={isEditing ? 'true' : undefined}
                data-dragging={draggingChipId === att.id ? 'true' : undefined}
                data-sort-over={sortOver?.id === att.id ? sortOver.side : undefined}
                onKeyDown={e => {
                  if (isEditing) return;
                  if (e.key === 'F2') {
                    e.preventDefault();
                    startRename(att);
                  } else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
                    e.preventDefault();
                    moveChipByKey(att.id, -1);
                  } else if (e.altKey && (e.key === 'ArrowRight' || e.key === 'ArrowDown')) {
                    e.preventDefault();
                    moveChipByKey(att.id, 1);
                  }
                }}
                onDragStart={e => {
                  if (isEditing) {
                    e.preventDefault();
                    return;
                  }
                  dragChipId.current = att.id;
                  setDraggingChipId(att.id);
                  const dt = e.dataTransfer;
                  if (dt) {
                    serializeEvixDragAsset(dt, {
                      name: att.name,
                      category: att.category,
                      mime: att.mime,
                      sizeBytes: att.sizeBytes,
                      origin: att.origin,
                      artifactId: att.artifactId,
                      artifactVersion: att.artifactVersion,
                      artifactHash: att.artifactHash,
                      previewDataUrl: att.previewDataUrl,
                      excerpt: att.excerpt,
                    });
                    try {
                      dt.effectAllowed = 'copyMove';
                      dt.setData(EVIX_COMPOSER_CHIP_MIME, att.id);
                    } catch {
                      /* DataTransfer restricted */
                    }
                  }
                }}
                onDragEnter={e => {
                  if (!isChipReorderDrag(e)) return;
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDragOver={e => {
                  if (!isChipReorderDrag(e)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  if (dragChipId.current === att.id) {
                    if (sortOver !== null) setSortOver(null);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side: 'before' | 'after' = e.clientX - rect.left > rect.width / 2 ? 'after' : 'before';
                  setSortOver(prev => (prev && prev.id === att.id && prev.side === side ? prev : { id: att.id, side }));
                }}
                onDragLeave={e => {
                  const related = e.relatedTarget as Node | null;
                  if (related && e.currentTarget.contains(related)) return;
                  setSortOver(prev => (prev?.id === att.id ? null : prev));
                }}
                onDrop={e => {
                  const fromId =
                    dragChipId.current ||
                    (() => {
                      try {
                        return e.dataTransfer?.getData(EVIX_COMPOSER_CHIP_MIME) || '';
                      } catch {
                        return '';
                      }
                    })();
                  if (!fromId) return;
                  e.preventDefault();
                  e.stopPropagation();
                  const rect = e.currentTarget.getBoundingClientRect();
                  const side: 'before' | 'after' =
                    sortOver?.id === att.id
                      ? sortOver.side
                      : e.clientX - rect.left > rect.width / 2
                        ? 'after'
                        : 'before';
                  clearChipDrag();
                  if (fromId !== att.id) {
                    setAttachments(prev => reorderChatAttachments(prev, fromId, att.id, side === 'after'));
                  }
                }}
                onDragEnd={clearChipDrag}
              >
                {safeThumb ? (
                  // eslint-disable-next-line @next/next/no-img-element -- validated local base64 image thumbnail
                  <img src={safeThumb} alt="" className={styles.attachmentThumb} width={28} height={28} />
                ) : (
                  <span className={styles.attachmentKindTag} aria-hidden="true">
                    {assetCategoryLabel(att.category)}
                  </span>
                )}
                <div className={styles.attachmentMeta}>
                  {isEditing ? (
                    <input
                      type="text"
                      className={styles.attachmentRenameInput}
                      autoFocus
                      value={draftName}
                      maxLength={140}
                      aria-label={`重命名附件 ${att.name}（回车保存，退出键取消）`}
                      onFocus={e => {
                        const { stem } = splitFileStemAndExt(e.currentTarget.value);
                        e.currentTarget.setSelectionRange(0, stem.length);
                      }}
                      onChange={e => setDraftName(e.target.value)}
                      onBlur={e => commitRename(att, e.currentTarget.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          commitRename(att, e.currentTarget.value);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingId(null);
                        }
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className={styles.attachmentNameBtn}
                      title={`${att.name}（点击或按 F2 重命名，拖动或按 Alt+方向键排序）`}
                      onClick={() => startRename(att)}
                      onKeyDown={e => {
                        if (e.key === 'F2' && !isEditing) {
                          e.preventDefault();
                          e.stopPropagation();
                          startRename(att);
                        }
                      }}
                    >
                      {att.name}
                    </button>
                  )}
                  <span className={styles.attachmentSub}>
                    {[assetCategoryLabel(att.category), sizeLabel, att.origin].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.attachmentRemoveBtn}
                  aria-label={`移除附件 ${att.name}`}
                  title="移除"
                  onClick={() => removeItem(att.id)}
                >
                  ×
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className={styles.attachmentAddMoreBtn}
            onClick={onPickFiles}
            title="继续选择图片或研究文件"
          >
            ＋ 添加文件
          </button>
        </div>
      )}
    </div>
  );
}
