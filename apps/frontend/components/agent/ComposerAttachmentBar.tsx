'use client';

import { useState, type Dispatch, type SetStateAction } from 'react';
import {
  applySafeFileRename,
  assetCategoryLabel,
  formatBytesCompact,
  isSafeLocalImageDataUrl,
  renameStashedAttachmentFile,
  splitFileStemAndExt,
  type ThreadAttachment,
} from '@/lib/agent/chat-attachments';
import styles from './AgentShell.module.css';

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
    <div className={styles.attachmentTray} role="region" aria-label="已附带文件，点击文件名可直接重命名">
      {dragging && (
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
              <div key={att.id} className={styles.attachmentChip} data-editing={isEditing ? 'true' : undefined}>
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
                      title={`${att.name}（点击直接重命名）`}
                      onClick={() => startRename(att)}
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
