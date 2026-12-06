'use client';

import Link from 'next/link';
import { useEffect, type ReactNode, type RefObject } from 'react';
import { matchCommands, type Command } from '@/lib/agent/commands';
import type { RoomId } from '@/lib/agent/rooms';
import { EvixIcon, Icon } from './icons';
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
  extra: { checked?: boolean; note?: string; icon?: ReactNode } = {},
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
      {extra.icon}
      <span className={styles.menuItemLabel}>{label}</span>
      {extra.note && <small>{extra.note}</small>}
    </button>
  );
}

function renderModeCard(
  key: string,
  title: string,
  desc: string,
  badge: string,
  checked: boolean,
  onClick: () => void,
  onClose: () => void,
  icon?: ReactNode,
) {
  return (
    <button
      key={key}
      type="button"
      role="menuitemradio"
      aria-checked={checked}
      className={styles.menuCardItem}
      data-selected={checked ? 'true' : 'false'}
      onClick={() => {
        onClick();
        onClose();
      }}
    >
      <span className={styles.menuCardBody}>
        <span className={styles.menuCardTop}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            {icon}
            <strong className={styles.menuCardTitle}>{title}</strong>
          </span>
          <span className={styles.menuCardCost}>{badge}</span>
        </span>
        <span className={styles.menuCardDesc}>{desc}</span>
      </span>
      <span className={styles.menuCardCheck} aria-hidden="true">
        {checked ? <Icon name="check" size={12} variant="outline" /> : null}
      </span>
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
      <div className={styles.menuHead}>
        <span>归属研究项目</span>
        <span className={styles.menuStatusPill} data-online={account === 'ready' ? 'true' : 'false'}>
          {account === 'ready' ? '云端同步' : '本地模式'}
        </span>
      </div>
      {account !== 'ready' ? (
        <>
          <p id="agent-project-note" className={styles.menuNote} aria-hidden="true">
            邮箱登录后自动同步课题、问卷与报告版本，并立赠 200 算力体验积分。
          </p>
          <div className={styles.menuDivider} role="separator" />
          <div className={styles.menuFooter}>
            <Link role="menuitem" className={styles.menuFooterAction} href="/login?next=/agent" onClick={onClose}>
              <span>邮箱登录领取 200 积分</span>
              <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
                <Icon name="arrow-up-right" size={13} variant="outline" />
              </span>
            </Link>
          </div>
        </>
      ) : (
        <>
          <div role="group" aria-label="归入项目" className={styles.menuGroup}>
            {renderMenuItem('none', '不归入项目', () => onProject(null), onClose, {
              checked: !projectId,
              note: '本地草稿',
            })}
            {projects.map((p) =>
              renderMenuItem(p.id, p.label, () => onProject(p.id), onClose, {
                checked: p.id === projectId,
              }),
            )}
            {!projects.length && <p className={styles.menuNote}>还没有云端项目，可先新建一个研究项目。</p>}
          </div>
          <div className={styles.menuDivider} role="separator" />
          <div className={styles.menuFooter}>
            <button
              type="button"
              role="menuitem"
              className={styles.menuFooterAction}
              onClick={() => {
                onClose();
                window.location.hash = 'workspace';
              }}
            >
              <span>新建或管理研究项目</span>
              <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
                <Icon name="arrow-right" size={13} variant="outline" />
              </span>
            </button>
          </div>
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
  onPickFiles,
  onClose,
}: {
  onOpen: (room: RoomId) => void;
  onPickFiles?: () => void;
  onClose: () => void;
}) {
  return (
    <div
      className={styles.menu}
      data-place="above"
      role="menu"
      aria-label="添加本地文件或在右侧打开对应模块"
      style={{ left: 0 }}
    >
      <div className={styles.menuHead}>
        <span>导入研究素材与数据</span>
        <span className={styles.menuStatusPill} data-online="true">0 积分</span>
      </div>
      {onPickFiles && (
        <>
          <div className={styles.menuGroup}>
            {renderMenuItem('local-files', '选择本地图片或各类文件', onPickFiles, onClose, {
              note: '支持直接拖入 · 点击可重命名',
              icon: <Icon name="plus" size={15} />,
            })}
          </div>
          <div className={styles.menuDivider} role="separator" />
        </>
      )}
      <div className={styles.menuGroup}>
        {renderMenuItem('analysis', '导入调查数据表格', () => onOpen('analysis'), onClose, {
          note: '数据分析',
          icon: <EvixIcon name="modeling" size={15} />,
        })}
        {renderMenuItem('design', '导入或编排调查问卷', () => onOpen('design'), onClose, {
          note: '问卷设计',
          icon: <EvixIcon name="questionnaire" size={15} />,
        })}
        {renderMenuItem('preflight', '检查待提交参赛文件', () => onOpen('preflight'), onClose, {
          note: '提交体检',
          icon: <EvixIcon name="blind-mask" size={15} />,
        })}
      </div>
    </div>
  );
}

function formatServiceTierTitle(label: string): string {
  return label.replace(/\s*·\s*v\d+$/iu, '').trim();
}

function formatServiceTierNote(label: string, detail?: string): string {
  if (/旗舰|精修/u.test(label) || /flagship/iu.test(detail ?? '')) return '2 积分/轮';
  if (/标准|极速|托管/u.test(label) || /standard/iu.test(detail ?? '')) return '1 积分/轮';
  return '专属节点';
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
  const computeReady = Boolean(chatLabel || brainInfo?.available || services.length > 0);

  return (
    <div
      className={`${styles.menu} ${styles.modelMenu}`}
      data-place="above"
      role="menu"
      aria-label="对话模式与研究算力"
      aria-describedby="agent-model-note"
      style={{ right: 0 }}
    >
      <div className={styles.menuHead}>
        <span id="agent-model-note">研究对话模式</span>
        <span className={styles.menuStatusPill} data-online={computeReady ? 'true' : 'false'}>
          {computeReady ? '平台算力就绪' : '免积分向导'}
        </span>
      </div>

      <div role="group" aria-label="选择对话方式" className={styles.menuCardGroup}>
        {renderModeCard(
          'model',
          '智能研究协作',
          computeReady
            ? '由平台统一算力驱动，理解课题、核查统计并联动右侧模块'
            : '登录领取 200 体验积分即可启用，免配置第三方密钥',
          '1 积分/轮',
          mode === 'model',
          () => onMode('model'),
          onClose,
          <EvixIcon name="prism" size={15} />,
        )}
        {renderModeCard(
          'command',
          '内置快捷指令',
          '按本地研究向导与 / 指令即时响应，不消耗赛队积分',
          '0 积分',
          mode === 'command',
          () => onMode('command'),
          onClose,
          <Icon name="code" size={15} />,
        )}
      </div>

      {account === 'ready' && mode === 'model' && services.length > 0 && (
        <>
          <div className={styles.menuDivider} role="separator" />
          <div role="group" aria-label="算力档位选择" className={styles.menuGroup}>
            <p className={styles.menuLabel} aria-hidden="true">
              算力档位
            </p>
            {services.map((s) =>
              renderMenuItem(s.id, formatServiceTierTitle(s.label), () => onService(s.id), onClose, {
                checked: s.id === serviceId,
                note: formatServiceTierNote(s.label, s.detail),
              }),
            )}
          </div>
        </>
      )}

      <div className={styles.menuDivider} role="separator" />
      <div className={styles.menuFooter}>
        {brainInfo?.onConfigureBrain && (
          <button
            type="button"
            role="menuitem"
            className={styles.menuFooterAction}
            onClick={() => {
              brainInfo.onConfigureBrain?.();
              onClose();
            }}
          >
            <span>算力积分与充值兑换</span>
            <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
              <Icon name="arrow-right" size={13} variant="outline" />
            </span>
          </button>
        )}
        {account !== 'ready' && (
          <Link role="menuitem" className={styles.menuFooterAction} href="/login?next=/agent" onClick={onClose}>
            <span>邮箱登录领 200 体验积分</span>
            <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
              <Icon name="arrow-up-right" size={13} variant="outline" />
            </span>
          </Link>
        )}
        <button
          type="button"
          role="menuitem"
          className={styles.menuFooterAction}
          onClick={() => {
            onOpen('services');
            onClose();
          }}
        >
          <span>查看赛队账单与额度明细</span>
          <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center' }}>
            <Icon name="arrow-right" size={13} variant="outline" />
          </span>
        </button>
      </div>
    </div>
  );
}
