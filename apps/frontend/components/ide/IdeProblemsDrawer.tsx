'use client';

import { useState } from 'react';
import styles from './IdeWorkbench.module.css';

export type IdeProblemItem = {
  id: string;
  severity: 'error' | 'warning';
  label: string;
  detail: string;
  dimensionLabel: string;
  targetPath: string;
  targetAnchor?: string;
};

type Props = {
  problems: readonly IdeProblemItem[];
  onSelectProblem: (problem: IdeProblemItem) => void;
  onClose: () => void;
};

export default function IdeProblemsDrawer({ problems, onSelectProblem, onClose }: Props) {
  const [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all');

  const errorCount = problems.filter(p => p.severity === 'error').length;
  const warningCount = problems.filter(p => p.severity === 'warning').length;
  const visible =
    filter === 'all' ? problems : problems.filter(p => p.severity === filter);

  return (
    <section className={styles.problemsDrawer} aria-label="报告体检与合规问题面板">
      <header className={styles.problemsHeader}>
        <div className={styles.problemsTabs} role="tablist" aria-label="问题筛选">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={`${styles.problemsFilterBtn} ${filter === 'all' ? styles.problemsFilterActive : ''}`}
            onClick={() => setFilter('all')}
          >
            全部 ({problems.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'error'}
            className={`${styles.problemsFilterBtn} ${filter === 'error' ? styles.problemsFilterActive : ''}`}
            onClick={() => setFilter('error')}
          >
            需修复 ({errorCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'warning'}
            className={`${styles.problemsFilterBtn} ${filter === 'warning' ? styles.problemsFilterActive : ''}`}
            onClick={() => setFilter('warning')}
          >
            待完善 ({warningCount})
          </button>
        </div>

        <button
          type="button"
          className={styles.iconBtn}
          aria-label="关闭体检问题抽屉"
          title="收起面板 (Ctrl+J)"
          onClick={onClose}
        >
          ×
        </button>
      </header>

      <div className={styles.problemsList}>
        {visible.length === 0 ? (
          <div style={{ padding: 16, fontSize: 12, color: 'var(--ide-text-soft)' }}>
            当前筛选条件下未检测到异常项，可继续完善报告或进入双卷提交前体检。
          </div>
        ) : (
          visible.map(item => (
            <button
              key={item.id}
              type="button"
              className={styles.problemRow}
              onClick={() => onSelectProblem(item)}
            >
              <span
                className={item.severity === 'error' ? styles.problemErr : styles.problemWarn}
                aria-hidden="true"
              >
                {item.severity === 'error' ? '⊗' : '⚠'}
              </span>
              <span className={styles.problemText} style={{ fontWeight: 500 }}>
                {item.label}
              </span>
              <span className={styles.problemText} style={{ color: 'var(--ide-text-muted)' }}>
                {item.detail}
              </span>
              <span className={styles.fileBadge}>{item.dimensionLabel}</span>
            </button>
          ))
        )}
      </div>
    </section>
  );
}
