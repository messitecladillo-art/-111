'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { serializeEvixDragAsset } from '@/lib/agent/chat-attachments';
import {
  buildVirtualFileDragPayload,
  type VirtualFileNode,
  type VirtualTree,
} from '@/lib/ide/project-fs';
import styles from './IdeWorkbench.module.css';

type Props = {
  tree: VirtualTree;
  activePath: string | null;
  modifiedPaths: ReadonlySet<string>;
  onOpenFile: (node: VirtualFileNode, options?: { pin?: boolean; splitRight?: boolean; anchor?: string }) => void;
  onRenameFile: (node: VirtualFileNode, nextName: string) => void;
  onAttachToAgent: (node: VirtualFileNode) => void;
  onUploadLocalFiles: (files: FileList) => void;
  onOpenProjects: () => void;
};

export default function IdeExplorerPane({
  tree,
  activePath,
  modifiedPaths,
  onOpenFile,
  onRenameFile,
  onAttachToAgent,
  onUploadLocalFiles,
  onOpenProjects,
}: Props) {
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [expandedChapters, setExpandedChapters] = useState<Record<string, boolean>>({
    '04_报告与排版/report.doc': true,
  });
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleFolder = (folderId: string) => {
    setCollapsedFolders(prev => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const startRename = (node: VirtualFileNode) => {
    setRenamingPath(node.path);
    setRenameDraft(node.name);
  };

  const commitRename = (node: VirtualFileNode) => {
    const draft = renameDraft.trim();
    setRenamingPath(null);
    if (draft && draft !== node.name) {
      onRenameFile(node, draft);
    }
  };

  const handleRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, node: VirtualFileNode) => {
    if (event.key === 'F2') {
      event.preventDefault();
      startRename(node);
    }
  };

  return (
    <>
      <header className={styles.dockHeader}>
        <button
          type="button"
          className={styles.dockTitleBtn}
          onClick={onOpenProjects}
          title={`项目：${tree.projectTitle}（点击管理项目）`}
        >
          <span className={styles.dockTitleText}>{tree.projectTitle}</span>
        </button>

        <div className={styles.dockActions}>
          <button
            type="button"
            className={styles.iconBtn}
            title="导入 .csv 问卷数据或恢复 .json 工程备份"
            onClick={() => fileInputRef.current?.click()}
          >
            导入
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.json"
            multiple
            hidden
            onChange={e => {
              if (e.target.files && e.target.files.length > 0) {
                onUploadLocalFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </div>
      </header>

      <div className={styles.explorerScroll} role="tree" aria-label="项目文件树">
        {tree.folders.map(folder => {
          const isOpen = !collapsedFolders[folder.id];
          return (
            <div key={folder.id} className={styles.folderGroup} role="treeitem" aria-expanded={isOpen} aria-selected={false}>
              <button
                type="button"
                className={styles.folderRow}
                onClick={() => toggleFolder(folder.id)}
              >
                <svg
                  className={`${styles.chevron} ${isOpen ? styles.chevronOpen : ''}`}
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  aria-hidden="true"
                >
                  <path d="M6 4l4 4-4 4" />
                </svg>
                <span className={styles.dockTitleText}>{folder.label}</span>
              </button>

              {isOpen && (
                <div role="group">
                  {folder.files.map(node => {
                    const isActive = activePath === node.path;
                    const isModified = modifiedPaths.has(node.path);
                    const isRenaming = renamingPath === node.path;
                    const hasChapters = Boolean(node.chapters && node.chapters.length > 0);
                    const chaptersOpen = Boolean(expandedChapters[node.path]);

                    return (
                      <div key={node.path}>
                        <div
                          className={`${styles.fileRow} ${isActive ? styles.fileRowActive : ''}`}
                          draggable={!isRenaming}
                          onDragStart={e => {
                            serializeEvixDragAsset(e.dataTransfer, buildVirtualFileDragPayload(node));
                          }}
                          onKeyDown={e => handleRowKeyDown(e, node)}
                          title={`${node.description}（单击预览，双击固定，F2 重命名，拖入对话区即可引用）`}
                        >
                          {isRenaming ? (
                            <input
                              className={styles.renameInput}
                              aria-label="重命名文件"
                              autoFocus
                              value={renameDraft}
                              onChange={e => setRenameDraft(e.target.value)}
                              onBlur={() => commitRename(node)}
                              onKeyDown={e => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitRename(node);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setRenamingPath(null);
                                }
                              }}
                            />
                          ) : (
                            <>
                              <button
                                type="button"
                                className={styles.fileRowBtn}
                                onClick={() => onOpenFile(node, { pin: false })}
                                onDoubleClick={() => onOpenFile(node, { pin: true })}
                              >
                                <span className={styles.fileName}>{node.name}</span>
                              </button>

                              {isModified && (
                                <span className={styles.fileModifiedTag} title="待审阅变更">
                                  M
                                </span>
                              )}

                              <span className={styles.fileBadge}>{node.badge}</span>

                              <div className={styles.fileHoverActions}>
                                {hasChapters && (
                                  <button
                                    type="button"
                                    className={styles.fileMiniBtn}
                                    aria-label={chaptersOpen ? '收起章节大纲' : '展开章节大纲'}
                                    title={chaptersOpen ? '收起章节大纲' : '展开章节大纲'}
                                    onClick={e => {
                                      e.stopPropagation();
                                      setExpandedChapters(prev => ({ ...prev, [node.path]: !prev[node.path] }));
                                    }}
                                  >
                                    {chaptersOpen ? '▾' : '▸'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className={styles.fileMiniBtn}
                                  aria-label={`在右侧分屏打开 ${node.name}`}
                                  title="分屏在右侧打开"
                                  onClick={e => {
                                    e.stopPropagation();
                                    onOpenFile(node, { pin: true, splitRight: true });
                                  }}
                                >
                                  ◫
                                </button>
                                <button
                                  type="button"
                                  className={styles.fileMiniBtn}
                                  aria-label={`将 ${node.name} 附加到对话`}
                                  title="引用到助手对话"
                                  onClick={e => {
                                    e.stopPropagation();
                                    onAttachToAgent(node);
                                  }}
                                >
                                  @
                                </button>
                                <button
                                  type="button"
                                  className={styles.fileMiniBtn}
                                  aria-label={`重命名 ${node.name}`}
                                  title="重命名 (F2)"
                                  onClick={e => {
                                    e.stopPropagation();
                                    startRename(node);
                                  }}
                                >
                                  ✎
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        {hasChapters && chaptersOpen && (
                          <div className={styles.chapterList}>
                            {node.chapters!.map(ch => (
                              <button
                                key={ch.id}
                                type="button"
                                className={styles.chapterBtn}
                                title={`跳转至 ${ch.title}`}
                                onClick={() => onOpenFile(node, { pin: false, anchor: ch.id })}
                              >
                                <span aria-hidden="true">#</span>
                                <span className={styles.chapterLabel}>{ch.title}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
