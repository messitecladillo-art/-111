'use client';

import Link from 'next/link';
import { useEffect, type ReactNode, type RefObject } from 'react';
import { matchCommands, type Command } from '@/lib/agent/commands';
import type { RoomId } from '@/lib/agent/rooms';
import styles from './AgentShell.module.css';

export { matchCommands, type Command };

export type BrainComposerMenuInfo = {
  available: boolean;
  provider: string;
  model: string;
  source: 'env' | 'custom' | 'offline';
  toolsCount: number;
  onConfigureBrain?: () => void;
  onToggleTools?: () => void;
};

export type ComposerChoice = { id: string; label: string; detail?: string };
export type ComposerMenuName = 'project' | 'model' | 'attach' | null;

function renderMenuItem(
  key: string,
  label: ReactNode,
  onClick: () => void,
  onClose: () => void,
  extra: { checked?: boolean; note?: string } = {},
) {
  return (
    <button
      key={key}
      type="button"
      role={extra.checked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={extra.checked}
      className={styles.menuItem}
      onClick={() => {
        onClick();
        onClose();
      }}
    >
      {label}
      {extra.note && <small>{extra.note}</small>}
    </button>
  );
}

export function ComposerMenuBehavior({
  menu,
  setMenu,
  selected,
  wrapRef,
  projectBtnRef,
  attachBtnRef,
  modelBtnRef,
}: {
  menu: ComposerMenuName;
  setMenu: (next: ComposerMenuName) => void;
  selected: number;
  wrapRef: RefObject<HTMLDivElement | null>;
  projectBtnRef: RefObject<HTMLButtonElement | null>;
  attachBtnRef: RefObject<HTMLButtonElement | null>;
  modelBtnRef: RefObject<HTMLButtonElement | null>;
}) {
  useEffect(() => {
    if (selected >= 0) {
      document.getElementById(`agent-command-${selected}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [selected]);

  useEffect(() => {
    if (!menu) return;
    const away = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setMenu(null);
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const opened = menu;
      setMenu(null);
      if (opened === 'project') projectBtnRef.current?.focus();
      else if (opened === 'attach') attachBtnRef.current?.focus();
      else if (opened === 'model') modelBtnRef.current?.focus();
    };
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', escape);
    };
  }, [menu, setMenu, wrapRef, projectBtnRef, attachBtnRef, modelBtnRef]);

  return null;
}

export function ProjectPopupMenu({
  account,
  projects,
  projectId,
  onProject,
  onClose,
}: {
  account: 'loading' | 'guest' | 'ready';
  projects: ComposerChoice[];
  projectId: string | null;
  onProject: (id: string | null) => void;
  onClose: () => void;
}) {
  return (
    <div
      className={styles.menu}
      data-place="above"
      role="menu"
      aria-label="选择项目"
      aria-describedby={account !== 'ready' ? 'agent-project-note' : undefined}
      style={{ left: 10 }}
    >
      {account !== 'ready' ? (
        <>
          <p id="agent-project-note" className={styles.menuNote} aria-hidden="true">
            登录后可将对话归入云端项目，研究提案也会保存在项目内。
          </p>
          <Link role="menuitem" className={styles.menuItem} href="/login">
            邮箱登录 ↗
          </Link>
        </>
      ) : (
        <>
          <div role="group" aria-label="归入项目">
            <p className={styles.menuLabel} aria-hidden="true">
              归入项目
            </p>
            {renderMenuItem('none', '不归入项目', () => onProject(null), onClose, {
              checked: !projectId,
              note: '本地草稿',
            })}
            {projects.map((p) =>
              renderMenuItem(p.id, p.label, () => onProject(p.id), onClose, {
                checked: p.id === projectId,
              }),
            )}
            {!projects.length && <p className={styles.menuNote}>还没有项目。</p>}
          </div>
          <Link role="menuitem" className={styles.menuItem} href="/projects">
            新建或管理项目 ↗
          </Link>
        </>
      )}
    </div>
  );
}

export function CommandPopupList({
  options,
  selected,
  onHover,
  onPick,
}: {
  options: readonly Command[];
  selected: number;
  onHover: (index: number) => void;
  onPick: (index: number) => void;
}) {
  return (
    <div
      className={styles.menu}
      data-place="above"
      id="agent-commands"
      role="listbox"
      aria-label="命令"
      style={{ left: 8, right: 8, maxWidth: 'none' }}
    >
      {options.map((command, i) => (
        <div
          key={command.name}
          id={`agent-command-${i}`}
          role="option"
          aria-selected={i === selected}
          className={styles.option}
          onPointerDown={(event) => event.preventDefault()}
          onPointerEnter={() => onHover(i)}
          onClick={() => onPick(i)}
        >
          <code>
            /{command.name}
            {command.args && <small> ‹{command.args}›</small>}
          </code>
          <span>{command.line}</span>
        </div>
      ))}
    </div>
  );
}

export function AttachPopupMenu({
  onOpen,
  onClose,
}: {
  onOpen: (room: RoomId) => void;
  onClose: () => void;
}) {
  return (
    <div
      className={styles.menu}
      data-place="above"
      role="menu"
      aria-label="在右侧打开对应模块添加文件或数据"
      style={{ left: 0 }}
    >
      <p className={styles.menuLabel} aria-hidden="true">
        在右侧打开对应模块添加
      </p>
      {renderMenuItem('analysis', '导入调查数据', () => onOpen('analysis'), onClose, { note: '数据分析' })}
      {renderMenuItem('design', '导入或编辑问卷', () => onOpen('design'), onClose, { note: '问卷设计' })}
      {renderMenuItem('preflight', '检查要提交的文件', () => onOpen('preflight'), onClose, { note: '提交前体检' })}
    </div>
  );
}

export function ModelPopupMenu({
  account,
  mode,
  onMode,
  chatLabel,
  services,
  serviceId,
  onService,
  brainInfo,
  onOpen,
  onClose,
}: {
  account: 'loading' | 'guest' | 'ready';
  mode: 'command' | 'model';
  onMode: (mode: 'command' | 'model') => void;
  chatLabel: string;
  services: ComposerChoice[];
  serviceId: string;
  onService: (id: string) => void;
  brainInfo?: BrainComposerMenuInfo;
  onOpen: (room: RoomId) => void;
  onClose: () => void;
}) {
  return (
    <div
      className={styles.menu}
      data-place="above"
      role="menu"
      aria-label="对话与连接服务"
      aria-describedby="agent-model-note"
      style={{ right: 0 }}
    >
      <p id="agent-model-note" className={styles.menuLabel} aria-hidden="true">
        对话与服务连接
      </p>
      {account !== 'ready' ? (
        <>
          <div role="group" aria-label="对话方式">
            <p className={styles.menuLabel} aria-hidden="true">
              对话方式
            </p>
            {renderMenuItem('command', '快捷指令', () => onMode('command'), onClose, {
              checked: mode === 'command',
              note: '按内置向导与 / 指令响应',
            })}
            {renderMenuItem('model', '智能对话', () => onMode('model'), onClose, {
              checked: mode === 'model',
              note: brainInfo?.available ? `${brainInfo.provider} · ${brainInfo.model}` : '可连接在线服务',
            })}
          </div>
          {brainInfo && (
            <p className={styles.menuNote} aria-hidden="true">
              {brainInfo.available
                ? `已连接 ${brainInfo.provider}（${brainInfo.model}），可直接协助研究与写作。`
                : '支持连接 DeepSeek、OpenAI 或通义千问在线服务。'}
            </p>
          )}
          {brainInfo?.onConfigureBrain &&
            renderMenuItem(
              'session-service',
              brainInfo.source === 'custom' ? '调整或断开当前连接…' : '连接在线对话服务…',
              () => {
                brainInfo.onConfigureBrain?.();
              },
              onClose,
            )}
          <Link role="menuitem" className={styles.menuItem} href="/login">
            登录托管工作区 ↗
          </Link>
          {renderMenuItem('manage', '查看全站服务分工 →', () => onOpen('services'), onClose)}
        </>
      ) : (
        <>
          <div role="group" aria-label="对话方式">
            <p className={styles.menuLabel} aria-hidden="true">
              对话方式
            </p>
            {renderMenuItem('command', '快捷指令', () => onMode('command'), onClose, {
              checked: mode === 'command',
              note: '按内置向导响应',
            })}
            {renderMenuItem('model', '智能对话', () => onMode('model'), onClose, {
              checked: mode === 'model',
              note: chatLabel ? '先确认再发送' : brainInfo?.available ? `${brainInfo.provider} 已连接` : '需接入在线服务',
            })}
          </div>
          <div role="group" aria-label="当前对话服务">
            {services.map((s) =>
              renderMenuItem(s.id, s.label, () => onService(s.id), onClose, {
                checked: s.id === serviceId,
                note: s.detail,
              }),
            )}
            {!services.length && (
              <p className={styles.menuNote}>
                尚未添加云端对话服务，可在“服务连接设置”中启用当前会话服务。
              </p>
            )}
          </div>
          {brainInfo?.onConfigureBrain &&
            renderMenuItem(
              'session-service',
              brainInfo.source === 'custom' ? '调整或断开当前连接…' : '连接当前会话服务…',
              () => {
                brainInfo.onConfigureBrain?.();
              },
              onClose,
            )}
          {renderMenuItem('manage', '服务设置与任务分工 →', () => onOpen('services'), onClose)}
        </>
      )}
    </div>
  );
}
