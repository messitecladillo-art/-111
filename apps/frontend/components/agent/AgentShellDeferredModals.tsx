'use client';

import dynamic from 'next/dynamic';
import BrandMark from '@/components/brand/BrandMark';
import { thousands, type TokenUsage } from '@/lib/agent/chat';
import type { AgentModelConfigModalProps } from './AgentModelConfigModal';
import { EvixIcon, Icon } from './icons';
import styles from './AgentShell.module.css';

const AgentModelConfigModal = dynamic(
  () => import('./AgentModelConfigModal').then(m => m.AgentModelConfigModal),
  { ssr: false, loading: () => <p role="status">正在准备模型连接设置</p> },
);

export type AgentModelConfigModalMountProps = AgentModelConfigModalProps;

export function AgentModelConfigModalMount(props: AgentModelConfigModalMountProps) {
  return <AgentModelConfigModal {...props} />;
}

export type AgentTopMoreMenuBodyProps = {
  chatMode: 'command' | 'model';
  chatService: { label: string; model: string } | null | undefined;
  spent: TokenUsage;
  showCode: boolean;
  onToggleShowCode: () => void;
  onExportThread: (() => void) | null;
};

export function AgentTopMoreMenuBody({
  chatMode,
  chatService,
  spent,
  showCode,
  onToggleShowCode,
  onExportThread,
}: AgentTopMoreMenuBodyProps) {
  return (
    <div className={styles.topMenu}>
      <p>
        {chatMode === 'model'
          ? chatService
            ? `${chatService.label} · ${chatService.model}`
            : '未选模型'
          : '指令模式'}
      </p>
      {(spent.inputTokens > 0 || spent.outputTokens > 0) && (
        <p>
          本次对话 {thousands(spent.inputTokens + spent.outputTokens)} 词元
          <br />
          输入 {thousands(spent.inputTokens)} · 输出 {thousands(spent.outputTokens)}
        </p>
      )}
      <button
        type="button"
        aria-pressed={showCode}
        onClick={event => {
          onToggleShowCode();
          event.currentTarget.closest('details')?.removeAttribute('open');
        }}
      >
        <Icon name="code" />
        {showCode ? '隐藏代码' : '显示代码'}
      </button>
      {onExportThread && (
        <button
          type="button"
          onClick={event => {
            onExportThread();
            event.currentTarget.closest('details')?.removeAttribute('open');
          }}
        >
          <Icon name="download" />
          导出对话记录
        </button>
      )}
    </div>
  );
}

export type AgentResearchDrawerChromeProps = {
  projectLabel: string | undefined;
  projectId: string | null;
  projects: readonly { id: string; label: string }[];
  hasUserSource: boolean;
  heroTopicDraft: string;
  setHeroTopicDraft: (next: string) => void;
  liveWritingActive: boolean;
  onSelectProject: (nextId: string | null) => void;
  onInstantForge: (topic: string) => void;
  onStartFullReport: (topic: string) => void;
};

export function AgentResearchDrawerChrome({
  projectLabel,
  projectId,
  projects,
  hasUserSource,
  heroTopicDraft,
  setHeroTopicDraft,
  liveWritingActive,
  onSelectProject,
  onInstantForge,
  onStartFullReport,
}: AgentResearchDrawerChromeProps) {
  return (
    <>
      <div className={styles.researchDrawerHead}>
        <h1>{projectLabel || '研究案卷'}</h1>
        <div className={styles.researchProject}>
          {projects.length > 0 && (
            <select
              aria-label="当前研究项目"
              value={projectId ?? ''}
              onChange={event => onSelectProject(event.target.value || null)}
            >
              <option value="">本地研究</option>
              {projects.map(project => (
                <option key={project.id} value={project.id}>
                  {project.label}
                </option>
              ))}
            </select>
          )}
          <a href={projectId ? '/projects/' + encodeURIComponent(projectId) : '/projects'}>
            {projectId ? '项目资料' : '团队项目'}
          </a>
        </div>
      </div>
      {!hasUserSource && (
        <div className={styles.heroQuickStart} role="region" aria-label="一句话课题快速生成">
          <input
            className={styles.heroQuickInput}
            aria-label="研究课题名称"
            maxLength={160}
            value={heroTopicDraft}
            onChange={e => setHeroTopicDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                onInstantForge(heroTopicDraft.trim() || 'current');
              }
            }}
            placeholder="输入一句话研究课题（如：大学生人工智能学习工具采纳机制调查），即刻生成问卷、样本与 28 节报告…"
          />
          <button
            type="button"
            className={styles.heroQuickPrimary}
            disabled={liveWritingActive}
            onClick={() => onInstantForge(heroTopicDraft.trim() || 'current')}
          >
            <EvixIcon name="page-grid" tone="on-dark" size={15} />
            <span>秒级装入样板全案</span>
          </button>
          <button
            type="button"
            className={styles.heroQuickSecondary}
            disabled={liveWritingActive}
            onClick={() => onStartFullReport(heroTopicDraft.trim())}
          >
            <EvixIcon name="prism" size={15} />
            <span>智能起草整稿</span>
          </button>
        </div>
      )}
    </>
  );
}

export type AgentCanvasReturnBarProps = {
  title: string;
  onBackToCanvas: () => void;
  onDismiss: () => void;
};

export function AgentCanvasReturnBar({
  title,
  onBackToCanvas,
  onDismiss,
}: AgentCanvasReturnBarProps) {
  return (
    <div className={styles.canvasReturn} role="region" aria-label="画布返回">
      <button type="button" onClick={onBackToCanvas}>
        ⟲ 返回画布{title ? ` · ${title}` : ''}
      </button>
      <button type="button" aria-label="不再显示返回画布" onClick={onDismiss}>
        ×
      </button>
    </div>
  );
}

export type AgentOverlayMiniBarProps = {
  researchOpen: boolean;
  busy: boolean;
  messageCount: number;
  onPromptFocus: () => void;
  onExpandCopilot: () => void;
};

export function AgentOverlayMiniBar({
  researchOpen,
  busy,
  messageCount,
  onPromptFocus,
  onExpandCopilot,
}: AgentOverlayMiniBarProps) {
  return (
    <div className={styles.overlayMiniBar} role="region" aria-label="证见快捷对话副驾">
      <button type="button" className={styles.overlayMiniPrompt} onClick={onPromptFocus}>
        <BrandMark size={15} />
        <span>
          {researchOpen ? '继续对话、添加资料或下达指令' : '向证见提问、下达指令或改写本节…'}
        </span>
        <kbd>/</kbd>
      </button>
      <button
        type="button"
        className={styles.overlayMiniExpand}
        onClick={onExpandCopilot}
        aria-label={messageCount ? `展开对话记录 (${messageCount})` : '展开对话抽屉'}
      >
        {busy ? (
          <>
            <i aria-label="工作中" />
            思考中…
          </>
        ) : messageCount ? (
          `对话 (${messageCount}) ▴`
        ) : (
          '展开对话抽屉 ▴'
        )}
      </button>
    </div>
  );
}

export type AgentCopilotHeaderProps = {
  threadTitle: string;
  onReturnToChat: () => void;
  onCollapse: () => void;
};

export function AgentCopilotHeader({
  threadTitle,
  onReturnToChat,
  onCollapse,
}: AgentCopilotHeaderProps) {
  return (
    <div className={styles.copilotHead}>
      <BrandMark size={16} />
      <b>证见研究助手</b>
      <small>{threadTitle}</small>
      <span className={styles.spacer} />
      <button type="button" className={styles.chip} onClick={onReturnToChat}>
        回到对话
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label="收起对话抽屉"
        title="收起"
        onClick={onCollapse}
      >
        <Icon name="down" />
      </button>
    </div>
  );
}
