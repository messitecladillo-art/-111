'use client';

import { useState } from 'react';
import type {
  IdeProjectSnapshot,
  VirtualFileKind,
  WorkspaceChangeSet,
} from '@/lib/ide/project-fs';
import styles from './IdeWorkbench.module.css';

type Props = {
  changeSet: WorkspaceChangeSet | null;
  candidate: IdeProjectSnapshot | null;
  current: IdeProjectSnapshot;
  initialFocusPath?: string;
  acceptedPaths: ReadonlySet<string>;
  onAcceptAll: () => void;
  onAcceptSingleFile: (kind: VirtualFileKind, path: string) => void;
  onDiscard: () => void;
};

export default function IdeDiffReviewTab({
  changeSet,
  candidate,
  current,
  initialFocusPath,
  acceptedPaths,
  onAcceptAll,
  onAcceptSingleFile,
  onDiscard,
}: Props) {
  const [selectedPath, setSelectedPath] = useState<string>(
    initialFocusPath || changeSet?.files[0]?.path || '',
  );

  if (!changeSet || !candidate || changeSet.files.length === 0) {
    return (
      <div className={styles.emptyCanvas}>
        <h2 className={styles.emptyTitle}>当前暂无待审阅的候选变更</h2>
        <p>在左侧研究助手对话中运行任务或导入备份文件后，跨文件差异会集中展示在此处。</p>
      </div>
    );
  }

  const activeFile =
    changeSet.files.find(f => f.path === selectedPath) ?? changeSet.files[0];
  const isFileAccepted = acceptedPaths.has(activeFile.path);

  return (
    <div className={styles.diffLayout}>
      <header className={styles.diffToolbar}>
        <div className={styles.changeSetStats}>
          <span>待审阅变更：{changeSet.totalChanged} 个文件</span>
          <span className={styles.statAdd}>+{changeSet.totalAddedChars}</span>
          <span className={styles.statDel}>-{changeSet.totalRemovedChars}</span>
        </div>
        <div className={styles.dockActions}>
          <button type="button" className={styles.btnSecondary} onClick={onDiscard}>
            放弃候选变更
          </button>
          <button type="button" className={styles.btnPrimary} onClick={onAcceptAll}>
            全部采纳写入项目
          </button>
        </div>
      </header>

      <div className={styles.diffBody}>
        <aside className={styles.diffSidebar} aria-label="变更文件列表">
          {changeSet.files.map(file => {
            const active = file.path === activeFile.path;
            const done = acceptedPaths.has(file.path);
            return (
              <button
                key={file.path}
                type="button"
                className={`${styles.changeSetFileBtn} ${active ? styles.fileRowActive : ''}`}
                style={{ width: '100%' }}
                onClick={() => setSelectedPath(file.path)}
              >
                <span className={styles.fileName}>
                  {file.name}
                  {done ? ' · 已采纳' : ''}
                </span>
                <span>
                  <span className={styles.statAdd}>+{file.addedChars}</span>
                  {file.removedChars > 0 ? (
                    <span className={styles.statDel}> -{file.removedChars}</span>
                  ) : null}
                </span>
              </button>
            );
          })}
        </aside>

        <section className={styles.diffDetail} aria-label="文件差异详情">
          <div className={styles.diffToolbar} style={{ borderRadius: 8, border: '1px solid var(--ide-border)' }}>
            <div>
              <strong>{activeFile.name}</strong>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'var(--ide-text-muted)' }}>
                {activeFile.summary}
              </p>
            </div>
            <button
              type="button"
              className={styles.btnPrimary}
              disabled={isFileAccepted}
              onClick={() => onAcceptSingleFile(activeFile.kind, activeFile.path)}
            >
              {isFileAccepted ? '当前文件已采纳' : '仅采纳当前文件'}
            </button>
          </div>

          {activeFile.sectionDiffs && activeFile.sectionDiffs.length > 0 ? (
            activeFile.sectionDiffs.map(sec => (
              <article key={sec.id} className={styles.diffSectionCard}>
                <header className={styles.diffSectionTitle}>{sec.title}</header>
                <div className={styles.diffGrid}>
                  <div className={styles.diffBefore}>
                    <strong>修改前</strong>
                    {'\n'}
                    {sec.before || '（原版本无此章节）'}
                  </div>
                  <div className={styles.diffAfter}>
                    <strong>候选版本</strong>
                    {'\n'}
                    {sec.after || '（候选版本移除此章节）'}
                  </div>
                </div>
              </article>
            ))
          ) : (
            <article className={styles.diffSectionCard}>
              <header className={styles.diffSectionTitle}>结构化变更摘要</header>
              <div className={styles.diffGrid}>
                <div className={styles.diffBefore}>
                  <strong>当前项目状态</strong>
                  {'\n'}
                  {activeFile.kind === 'dataset'
                    ? current.dataset
                      ? `${current.dataset.name} · ${current.dataset.table.rows.length} 行 × ${current.dataset.table.headers.length} 列`
                      : '尚未导入调查数据表'
                    : activeFile.kind === 'models'
                      ? `已登记 ${current.report.quality?.results.length ?? 0} 项统计结果`
                      : activeFile.kind === 'findings'
                        ? `已记录 ${current.report.quality?.findings.length ?? 0} 条研究发现`
                        : activeFile.kind === 'questionnaire'
                          ? `当前问卷 ${current.design?.questions.length ?? 0} 题`
                          : activeFile.kind === 'latex'
                            ? `当前 CTeX 源码 ${current.report.latex?.body.length ?? 0} 字符`
                            : '当前版本内容'}
                </div>
                <div className={styles.diffAfter}>
                  <strong>候选写入状态</strong>
                  {'\n'}
                  {activeFile.kind === 'dataset'
                    ? candidate.dataset
                      ? `${candidate.dataset.name} · ${candidate.dataset.table.rows.length} 行 × ${candidate.dataset.table.headers.length} 列\n${candidate.dataset.lineage.slice(-2).join('\n')}`
                      : '无数据集变更'
                    : activeFile.kind === 'models'
                      ? (candidate.report.quality?.results ?? [])
                          .map((r, i) => `${i + 1}. ${r.title}（${r.method}，n=${r.n}）`)
                          .join('\n') || '无模型结果'
                      : activeFile.kind === 'findings'
                        ? (candidate.report.quality?.findings ?? [])
                            .map((f, i) => `${i + 1}. ${f.title}：${f.interpretation}`)
                            .join('\n\n') || '无研究发现'
                        : activeFile.kind === 'questionnaire'
                          ? (candidate.design?.questions ?? [])
                              .map((q, i) => `${i + 1}. ${q.variable} ${q.text}`)
                              .join('\n') || '无问卷题项'
                          : activeFile.kind === 'latex'
                            ? `${(candidate.report.latex?.body ?? '').slice(0, 1400)}${(candidate.report.latex?.body.length ?? 0) > 1400 ? '\n…' : ''}`
                            : activeFile.summary}
                </div>
              </div>
            </article>
          )}
        </section>
      </div>
    </div>
  );
}
