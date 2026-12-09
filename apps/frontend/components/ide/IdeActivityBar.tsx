'use client';

import type { MouseEvent } from 'react';
import type { Theme } from '@/components/workbench/shell-kit';
import styles from './IdeWorkbench.module.css';

export type LeftDockView = 'agent' | 'explorer';

type Props = {
  leftDockOpen: boolean;
  leftDockView: LeftDockView;
  dualDockOpen: boolean;
  problemsOpen: boolean;
  problemCount: number;
  theme: Theme;
  onSelectLeftView: (view: LeftDockView) => void;
  onOpenKnowledge: () => void;
  onOpenAnalysis: () => void;
  onToggleProblems: () => void;
  onToggleDualDock: () => void;
  onToggleTheme: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenServices: () => void;
};

function Icon({ d, extra }: { d: string; extra?: React.ReactNode }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
      {extra}
    </svg>
  );
}

export default function IdeActivityBar({
  leftDockOpen,
  leftDockView,
  dualDockOpen,
  problemsOpen,
  problemCount,
  theme,
  onSelectLeftView,
  onOpenKnowledge,
  onOpenAnalysis,
  onToggleProblems,
  onToggleDualDock,
  onToggleTheme,
  onOpenServices,
}: Props) {
  return (
    <aside
      className={styles.activityBar}
      role="toolbar"
      aria-orientation="vertical"
      aria-label="工作台活动栏"
    >
      <div className={styles.activityGroup}>
        <button
          type="button"
          className={`${styles.activityBtn} ${leftDockOpen && leftDockView === 'agent' ? styles.activityBtnActive : ''}`}
          aria-label="研究助手对话"
          aria-pressed={leftDockOpen && leftDockView === 'agent'}
          title="研究助手对话 (Ctrl+L)"
          onClick={() => onSelectLeftView('agent')}
        >
          <Icon d="M21 12a8 8 0 0 1-8 8H7l-4 3v-6a8 8 0 1 1 18-5Z" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${leftDockOpen && leftDockView === 'explorer' ? styles.activityBtnActive : ''}`}
          aria-label="项目资源管理器"
          aria-pressed={leftDockOpen && leftDockView === 'explorer'}
          title="资源管理器 (Ctrl+B)"
          onClick={() => onSelectLeftView('explorer')}
        >
          <Icon d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="知识检索"
          title="检索方法与术语知识库"
          onClick={onOpenKnowledge}
        >
          <Icon
            d="m21 21-4.35-4.35"
            extra={<circle cx="11" cy="11" r="7" />}
          />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="数据与模型"
          title="打开数据表与统计模型视图"
          onClick={onOpenAnalysis}
        >
          <Icon d="M4 19h16M7 15V9m5 6V5m5 10v-3" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${problemsOpen ? styles.activityBtnActive : ''}`}
          aria-label="体检问题列表"
          aria-pressed={problemsOpen}
          title="切换底部体检问题抽屉 (Ctrl+J)"
          onClick={onToggleProblems}
        >
          <Icon
            d="M12 9v4m0 4h.01"
            extra={<path d="M10.3 3.9 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />}
          />
          {problemCount > 0 && (
            <span className={styles.activityBadge} aria-hidden="true">
              {problemCount > 99 ? '99' : problemCount}
            </span>
          )}
        </button>
      </div>

      <div className={styles.activityGroup}>
        <button
          type="button"
          className={`${styles.activityBtn} ${dualDockOpen ? styles.activityBtnActive : ''}`}
          aria-label="双侧栏同开"
          aria-pressed={dualDockOpen}
          title="双侧栏同开：左侧对话 + 中央画布 + 右侧文件树"
          onClick={onToggleDualDock}
        >
          <Icon
            d="M9 4v16M15 4v16"
            extra={<rect x="3" y="4" width="18" height="16" rx="2" />}
          />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          onClick={onToggleTheme}
        >
          {theme === 'dark' ? (
            <Icon
              d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"
              extra={<circle cx="12" cy="12" r="4" />}
            />
          ) : (
            <Icon d="M20.5 14A8.5 8.5 0 0 1 10 3.5 8.5 8.5 0 1 0 20.5 14Z" />
          )}
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="算力与账号服务"
          title="算力余额、账单与账号管理"
          onClick={onOpenServices}
        >
          <Icon
            d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"
            extra={<circle cx="12" cy="7" r="4" />}
          />
        </button>
      </div>
    </aside>
  );
}
