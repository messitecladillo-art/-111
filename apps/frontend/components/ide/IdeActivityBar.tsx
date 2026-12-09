'use client';

import type { MouseEvent } from 'react';
import { Icon } from '@/components/agent/icons';
import type { Theme } from '@/components/workbench/shell-kit';
import type { VirtualFileKind } from '@/lib/ide/project-fs';
import styles from './IdeWorkbench.module.css';

export type LeftDockView = 'agent' | 'explorer';

type Props = {
  leftDockOpen: boolean;
  leftDockView: LeftDockView;
  activeTabKind?: VirtualFileKind | null;
  dualDockOpen: boolean;
  problemsOpen: boolean;
  problemCount: number;
  theme: Theme;
  onSelectLeftView: (view: LeftDockView) => void;
  onOpenLibrary: () => void;
  onOpenArtifactShelf: () => void;
  onOpenKnowledge: () => void;
  onOpenAnalysis: () => void;
  onToggleProblems: () => void;
  onToggleDualDock: () => void;
  onToggleTheme: (event: MouseEvent<HTMLButtonElement>) => void;
  onOpenServices: () => void;
};

export default function IdeActivityBar({
  leftDockOpen,
  leftDockView,
  activeTabKind,
  dualDockOpen,
  problemsOpen,
  problemCount,
  theme,
  onSelectLeftView,
  onOpenLibrary,
  onOpenArtifactShelf,
  onOpenKnowledge,
  onOpenAnalysis,
  onToggleProblems,
  onToggleDualDock,
  onToggleTheme,
  onOpenServices,
}: Props) {
  const isLibraryActive = activeTabKind === 'library';
  const isShelfActive = activeTabKind === 'artifact-shelf';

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
          <Icon name="chat" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${leftDockOpen && leftDockView === 'explorer' ? styles.activityBtnActive : ''}`}
          aria-label="项目资源管理器"
          aria-pressed={leftDockOpen && leftDockView === 'explorer'}
          title="资源管理器 (Ctrl+B)"
          onClick={() => onSelectLeftView('explorer')}
        >
          <Icon name="folder" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${isLibraryActive ? styles.activityBtnActive : ''}`}
          aria-label="优秀案例与科研资料库"
          aria-pressed={isLibraryActive}
          title="优秀案例范文库、科研图表三线表与 2,845 县域图鉴库"
          onClick={onOpenLibrary}
        >
          <Icon name="page-grid" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${isShelfActive ? styles.activityBtnActive : ''}`}
          aria-label="项目产出物与素材架"
          aria-pressed={isShelfActive}
          title="项目产出物与图表素材架（导入图片、重命名、拖入对话）"
          onClick={onOpenArtifactShelf}
        >
          <Icon name="chart-studio" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="知识检索"
          title="检索方法与术语知识库"
          onClick={onOpenKnowledge}
        >
          <Icon name="literature" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="数据与模型"
          title="打开数据表与统计模型视图"
          onClick={onOpenAnalysis}
        >
          <Icon name="modeling" size={19} variant="duotone" />
        </button>

        <button
          type="button"
          className={`${styles.activityBtn} ${problemsOpen ? styles.activityBtnActive : ''}`}
          aria-label="体检问题列表"
          aria-pressed={problemsOpen}
          title="切换底部体检问题抽屉 (Ctrl+J)"
          onClick={onToggleProblems}
        >
          <Icon name="compliance" size={19} variant="duotone" />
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
          <Icon name="panel" size={18} variant="duotone" />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          title={theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
          onClick={onToggleTheme}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} variant="duotone" />
        </button>

        <button
          type="button"
          className={styles.activityBtn}
          aria-label="算力与账号服务"
          title="算力余额、账单与账号管理"
          onClick={onOpenServices}
        >
          <Icon name="prism" size={18} variant="duotone" />
        </button>
      </div>
    </aside>
  );
}
