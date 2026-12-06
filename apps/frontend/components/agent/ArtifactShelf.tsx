'use client';

import { useId, useMemo, useRef, useState, type DragEvent, type FormEvent, type ReactNode } from 'react';
import { Icon } from './icons';
import styles from './ArtifactShelf.module.css';

export type ArtifactShelfItem = {
  id: string;
  familyId: string;
  title: string;
  kind: 'cover' | 'frame' | 'diagram' | 'chart' | 'table' | 'formula' | 'text' | 'file';
  version: number;
  status: 'candidate' | 'adopted' | 'stored';
  origin: string;
  detail: string;
  updatedAt: string;
  canUse: boolean;
  canEdit: boolean;
  canExport: boolean;
  useLabel?: string;
  useAction?: 'apply' | 'download';
  /** Validated local image bytes from the artifact controller; never a remote URL. */
  thumbnailUrl?: string;
  fingerprint?: string;
};

export type ArtifactShelfProps = {
  items: readonly ArtifactShelfItem[];
  selectedId: string | null;
  preview: ReactNode;
  busy: boolean;
  error: string | null;
  unavailableReason?: string;
  offlineGuestActive?: boolean;
  onEnableOfflineGuest?: () => void;
  onToggleOfflineShelf?: () => void;
  onSelect: (id: string) => void;
  onClose: () => void;
  onUse: (id: string) => void;
  onEdit: (id: string) => void;
  onRename?: (id: string, nextTitle: string) => void;
  onSendToChat?: (item: ArtifactShelfItem) => void;
  onExport: (id: string) => void;
  onArchive: (id: string) => void;
  onCommand: (id: string, text: string) => void;
  onImport: (file: File, kind: 'cover' | 'diagram' | 'file') => void;
  onCapture: () => void;
  onExample?: () => void;
  onLocate?: (id: string) => void;
};

type Kind = ArtifactShelfItem['kind'];
type ImportKind = Parameters<ArtifactShelfProps['onImport']>[1];
const KINDS: readonly Kind[] = ['cover', 'frame', 'diagram', 'chart', 'table', 'formula', 'text', 'file'];
const KIND_LABELS: Record<Kind, string> = {
  cover: '封面', frame: '页框', diagram: '示意图', chart: '图表', table: '表格', formula: '公式', text: '文字', file: '文件',
};
const STATUS_LABELS: Record<ArtifactShelfItem['status'], string> = { candidate: '候选', adopted: '已采用', stored: '已收存' };

function KindIcon({ kind }: { kind: Kind }) {
  const paths: Record<Kind, ReactNode> = {
    cover: <><rect x="5" y="3.5" width="14" height="17" rx="2" /><path d="M8 7h8M8 10h5M8 16l2.5-3 2.5 2 2-1.5 1 2.5" /></>,
    frame: <><rect x="4" y="3.5" width="16" height="17" rx="1.5" /><path d="M7.5 7h9v10h-9z" /></>,
    diagram: <><rect x="8" y="3" width="8" height="5" rx="1" /><rect x="2.5" y="16" width="7" height="5" rx="1" /><rect x="14.5" y="16" width="7" height="5" rx="1" /><path d="M12 8v4M6 16v-4h12v4" /></>,
    chart: <><path d="M4 4v16h16M8 16v-4M12 16V7M16 16v-6" /></>,
    table: <><rect x="3.5" y="4.5" width="17" height="15" rx="1.5" /><path d="M3.5 9.5h17M3.5 14.5h17M9 4.5v15M14.5 4.5v15" /></>,
    formula: <><path d="M19 5H9l6 7-6 7h10M3 10h3M3 14h3" /></>,
    text: <><path d="M5 5h14M12 5v14M9 19h6M5 5v3M19 5v3" /></>,
    file: <><path d="M14 3.5H6a1.5 1.5 0 0 0-1.5 1.5v14A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5V9L14 3.5Z" /><path d="M14 3.5V9h5.5M8 13h8M8 16.5h6" /></>,
  };
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[kind]}</svg>;
}

function StackMark() {
  return <span className={styles.stackMark} aria-hidden="true"><i /><i /><i /></span>;
}

function ArtifactThumbnail({ item }: { item: ArtifactShelfItem }) {
  const [failed, setFailed] = useState(false);
  const source = !failed && item.thumbnailUrl && /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/u.test(item.thumbnailUrl) ? item.thumbnailUrl : null;
  return <span className={styles.itemIcon} data-thumbnail={!!source}>
    {source
      // Validated private bytes are rendered in image context, never inline SVG or a remote request.
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={source} alt="" loading="lazy" decoding="async" width={56} height={64} onError={() => setFailed(true)} />
      : <KindIcon kind={item.kind} />}
  </span>;
}

/** A compact, non-modal entry point. The shell owns placement and the open state. */
export function ArtifactShelfLauncher({ count, onClick, open }: { count: number; onClick: () => void; open: boolean }) {
  const label = `${open ? '收起' : '打开'}素材架${count > 0 ? `，${count} 项素材` : ''}`;
  return <button type="button" className={styles.launcher} data-open={open} aria-expanded={open} aria-label={label} title={label} onClick={onClick}>
    <StackMark />
    {count > 0 && <span className={styles.launcherCount} aria-hidden="true">{count > 99 ? '99+' : count}</span>}
  </button>;
}

function newerFirst(a: ArtifactShelfItem, b: ArtifactShelfItem) {
  return b.version - a.version || b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
}

function updatedLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '时间未记录' : new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai',
  }).format(date);
}

function cleanShelfText(raw: string | undefined | null): string {
  if (!raw) return '';
  return raw
    .replace(/\u300c([^\u300d]*)\u300d/gu, '“$1”')
    .replace(/\u300e([^\u300f]*)\u300f/gu, '‘$1’')
    .replace(/\u3010([^\u3011]*)\u3011/gu, '（$1）');
}

const SAFE_THUMB_RE = /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/u;
const SHELF_EXT_RE = /\.(png|jpe?g|webp|svg|csv|tsv|xlsx|sav|pdf|docx|pptx|txt|md|json)$/iu;

function shelfStemLength(name: string): number {
  const m = SHELF_EXT_RE.exec(name.trim());
  return m && m.index > 0 ? m.index : name.length;
}

function shelfItemDragPayload(item: ArtifactShelfItem, ephemeral = false) {
  const thumb = item.thumbnailUrl && SAFE_THUMB_RE.test(item.thumbnailUrl) && item.thumbnailUrl.length <= 120_000
    ? item.thumbnailUrl
    : undefined;
  const category = item.kind === 'file' && thumb ? 'image' : item.kind === 'formula' ? 'text' : item.kind;
  const mime = thumb?.startsWith('data:image/svg+xml')
    ? 'image/svg+xml'
    : thumb?.startsWith('data:image/jpeg')
      ? 'image/jpeg'
      : thumb?.startsWith('data:image/webp')
        ? 'image/webp'
        : thumb
          ? 'image/png'
          : 'application/octet-stream';
  return {
    name: cleanShelfText(item.title),
    category,
    mime,
    origin: '素材架',
    artifactId: item.id,
    artifactVersion: item.version,
    ...(item.fingerprint ? { artifactHash: item.fingerprint } : {}),
    ...(thumb ? { previewDataUrl: thumb } : {}),
    ...(item.detail ? { excerpt: cleanShelfText(item.detail) } : {}),
    ...(ephemeral ? { ephemeral: true } : {}),
  };
}

function handleShelfDragStart(event: DragEvent<HTMLElement>, item: ArtifactShelfItem, ephemeral = false) {
  const dt = event.dataTransfer;
  if (!dt) return;
  const payload = shelfItemDragPayload(item, ephemeral);
  try {
    dt.effectAllowed = 'copy';
    dt.setData('application/x-evix-asset', JSON.stringify(payload));
    dt.setData('text/plain', payload.name);
  } catch {
    /* DataTransfer restricted */
  }
}

/** Presentation only: supplied objects and callbacks remain owned by the active workspace. */
export default function ArtifactShelf({ items, selectedId, preview, busy, error, unavailableReason, offlineGuestActive, onEnableOfflineGuest, onToggleOfflineShelf, onSelect, onClose, onUse, onEdit, onRename, onSendToChat, onExport, onArchive, onCommand, onImport, onCapture, onExample, onLocate }: ArtifactShelfProps) {
  const headingId = useId();
  const searchId = useId();
  const versionId = useId();
  const commandId = useId();
  const importKindId = useId();
  const blocked = busy || !!unavailableReason;
  const fileInput = useRef<HTMLInputElement>(null);
  const enlargeBtn = useRef<HTMLButtonElement>(null);
  const imageViewer = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [showHistory, setShowHistory] = useState(false);
  const [importKind, setImportKind] = useState<ImportKind>('cover');
  const [commands, setCommands] = useState<Record<string, string>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const selected = items.find(item => item.id === selectedId) ?? null;
  const families = useMemo(() => {
    const grouped = new Map<string, ArtifactShelfItem[]>();
    for (const item of items) {
      const family = grouped.get(item.familyId) ?? [];
      family.push(item);
      grouped.set(item.familyId, family);
    }
    return [...grouped.values()].map(family => family.sort(newerFirst)).sort((a, b) => b[0].updatedAt.localeCompare(a[0].updatedAt));
  }, [items]);
  const visibleFamilies = useMemo(() => {
    const term = query.trim().toLocaleLowerCase();
    return families.map(family => family.filter(item => (kind === 'all' || item.kind === kind) && (!term || [item.title, item.origin, item.detail, KIND_LABELS[item.kind]].join(' ').toLocaleLowerCase().includes(term)))).filter(family => family.length > 0);
  }, [families, kind, query]);
  const selectedVersions = selected ? families.find(family => family[0].familyId === selected.familyId) ?? [] : [];
  const selectedImage = selected?.thumbnailUrl && /^data:image\/(?:png|jpeg|webp|svg\+xml);base64,/u.test(selected.thumbnailUrl) ? selected.thumbnailUrl : null;
  const command = selected ? commands[selected.id] ?? '' : '';
  const latestByFamily = new Map(families.map(family => [family[0].familyId, family[0].id]));
  const kindCounts = new Map(KINDS.map(type => [type, families.filter(family => family.some(item => item.kind === type)).length]));
  const selectedVisible = !selected || visibleFamilies.some(family => (showHistory ? family : family.slice(0, 1)).some(item => item.id === selected.id));

  function sendCommand(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || blocked || !command.trim()) return;
    onCommand(selected.id, command.trim());
  }

  function beginRename(item: ArtifactShelfItem) {
    if (!onRename || blocked) return;
    setRenamingId(item.id);
    setRenameDraft(item.title);
  }

  function commitRename(item: ArtifactShelfItem, raw: string) {
    setRenamingId(null);
    const next = raw.trim();
    if (!onRename || blocked || !next || next === item.title) return;
    onRename(item.id, next);
  }

  function dispatchItemToChat(item: ArtifactShelfItem) {
    if (blocked) return;
    if (onSendToChat) {
      onSendToChat(item);
      return;
    }
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
      const payload = shelfItemDragPayload(item, Boolean(offlineGuestActive));
      window.dispatchEvent(new CustomEvent('evix:attach-to-chat', {
        detail: [{ id: `artifact-${item.id}`, ...payload }],
      }));
    }
  }

  return <aside className={styles.shelf} aria-labelledby={headingId}>
    <header className={styles.header}>
      <div className={styles.heading}>
        <span className={styles.headingMark}><StackMark /></span>
        <div>
          <h2 id={headingId} style={offlineGuestActive ? { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } : undefined}>
            素材架
            {offlineGuestActive && <span className={styles.offlineBadge}>本地临时空间</span>}
          </h2>
          <p>{items.length ? `${families.length} 项素材 · ${items.length} 个版本` : '留在手边，随时取用'}</p>
        </div>
      </div>
      <button type="button" className={styles.iconButton} onClick={onClose} aria-label="收起素材架" title="收起素材架"><Icon name="panel" /></button>
    </header>

    <div className={styles.filters}>
      <label className={styles.search} htmlFor={searchId}><Icon name="search" /><span className={styles.srOnly}>搜索素材</span><input id={searchId} type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索名称、来源或内容" /></label>
      <div className={styles.filterRow}>
        <span className={styles.resultCount} role="status">{query.trim() || kind !== 'all' ? `找到 ${visibleFamilies.length} 项` : `${families.length} 项素材`}</span>
        {onToggleOfflineShelf && (
          <button type="button" className={styles.historyToggle} onClick={onToggleOfflineShelf}>
            {offlineGuestActive ? '返回正式素材架' : '查看本页临时素材'}
          </button>
        )}
        <button type="button" className={styles.historyToggle} aria-pressed={showHistory} onClick={() => setShowHistory(value => !value)}><Icon name="book" />历史版本</button>
      </div>
      {families.length > 0 && <div className={styles.kindFilters} role="group" aria-label="素材分类">
        <button type="button" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>全部 <span>{families.length}</span></button>
        {KINDS.filter(type => kindCounts.get(type)! > 0 || kind === type).map(type => <button type="button" key={type} aria-pressed={kind === type} onClick={() => setKind(type)}>{KIND_LABELS[type]} <span>{kindCounts.get(type)}</span></button>)}
      </div>}
    </div>

    <div className={styles.content}>
      {error && <p className={styles.error} role="alert"><Icon name="info" /><span>{error}</span></p>}
      {unavailableReason && (
        <div className={styles.error} role="status">
          <Icon name="info" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <span>{unavailableReason}</span>
            {onEnableOfflineGuest && (
              <div className={styles.offlineGuestAction}>
                <button type="button" className={styles.offlineGuestBtn} onClick={onEnableOfflineGuest}>
                  启用本页本地临时素材架
                </button>
                <small>仅保存在当前标签页内存中，关闭页面自动清空，不与登录账号混用</small>
              </div>
            )}
          </div>
        </div>
      )}
      {busy && <p className={styles.busy} role="status">正在处理素材…</p>}
      <section className={styles.library} aria-label="素材列表">
        {visibleFamilies.length > 0 ? <ul className={styles.families}>
          {visibleFamilies.map(family => <li className={styles.family} key={family[0].familyId}>
            {showHistory && family.length > 1 && <div className={styles.familyLabel}><span>{cleanShelfText(family[0].title)}</span><span>{family.length} 个版本</span></div>}
            <ul className={styles.items}>
              {(showHistory ? family : family.slice(0, 1)).map(item => <li key={item.id}>
                <button
                  type="button"
                  className={styles.item}
                  aria-pressed={selectedId === item.id}
                  draggable
                  onDragStart={event => handleShelfDragStart(event, item, Boolean(offlineGuestActive))}
                  onClick={() => onSelect(item.id)}
                  onDoubleClick={() => { onSelect(item.id); beginRename(item); }}
                  onKeyDown={event => {
                    if (event.key === 'F2' && onRename && !blocked) {
                      event.preventDefault();
                      onSelect(item.id);
                      beginRename(item);
                    }
                  }}
                >
                  <ArtifactThumbnail item={item} />
                  <span className={styles.itemContent}><strong title={`${cleanShelfText(item.title)}（可拖入对话框${onRename ? ' · 双击或按 F2 重命名' : ''}）`}>{cleanShelfText(item.title)}</strong><span className={styles.itemMeta}><span>{KIND_LABELS[item.kind]}</span><span>第 {item.version} 版{!showHistory && latestByFamily.get(item.familyId) !== item.id ? ' · 历史匹配' : !showHistory && family.length > 1 ? ` · 共 ${family.length} 版` : ''}</span></span></span>
                  <span className={styles.status} data-status={item.status}>{STATUS_LABELS[item.status]}</span>
                </button>
              </li>)}
            </ul>
          </li>)}
        </ul> : <div className={styles.empty}>
          <span className={styles.emptyMark}><StackMark /></span>
          <strong>{items.length ? '没有找到匹配的素材' : '素材会留在这里'}</strong>
          <p>{items.length ? '试试其他关键词，或切换素材类型。' : '生成的封面、图表和文字可以独立预览，也可以导入已有素材。'}</p>
          {items.length > 0 && (query || kind !== 'all') && <button type="button" className={styles.textButton} onClick={() => { setQuery(''); setKind('all'); }}>清除筛选</button>}
        </div>}
      </section>

      {selected ? <section className={styles.selection} aria-label={`当前选中素材 ${cleanShelfText(selected.title)}`}>
        <div className={styles.selectionHeader}>
          {renamingId === selected.id && onRename && !blocked ? (
            <input
              type="text"
              className={styles.titleRenameInput}
              autoFocus
              value={renameDraft}
              maxLength={150}
              aria-label={`重命名素材 ${cleanShelfText(selected.title)}（回车保存，退出键取消）`}
              onFocus={event => {
                const len = shelfStemLength(event.currentTarget.value);
                event.currentTarget.setSelectionRange(0, len);
              }}
              onChange={event => setRenameDraft(event.target.value)}
              onBlur={event => commitRename(selected, event.currentTarget.value)}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  commitRename(selected, event.currentTarget.value);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setRenamingId(null);
                }
              }}
            />
          ) : onRename && !blocked ? (
            <h3 className={styles.renamableTitle}>
              <button
                type="button"
                className={styles.titleRenameButton}
                title="点击或按 F2 直接重命名（图片自动保留扩展名）"
                onClick={() => beginRename(selected)}
                onKeyDown={event => {
                  if (event.key === 'F2') {
                    event.preventDefault();
                    beginRename(selected);
                  }
                }}
              >
                <span>{cleanShelfText(selected.title)}</span>
                <Icon name="edit" />
              </button>
            </h3>
          ) : (
            <h3>{cleanShelfText(selected.title)}</h3>
          )}
          <label className={styles.versionPicker} htmlFor={versionId}><span className={styles.srOnly}>选择素材版本</span><select id={versionId} value={selected.id} onChange={event => onSelect(event.target.value)}>{selectedVersions.map(item => <option key={item.id} value={item.id}>第 {item.version} 版{item.id === selectedVersions[0]?.id ? ' · 最新' : ''} · {STATUS_LABELS[item.status]}</option>)}</select></label>
        </div>
        {!selectedVisible && <p className={styles.filteredSelection} role="status">所选素材不在当前列表中。<button type="button" onClick={() => { setQuery(''); setKind('all'); setShowHistory(true); }}>显示所选版本</button></p>}
        <div className={styles.previewShell} draggable onDragStart={event => handleShelfDragStart(event, selected, Boolean(offlineGuestActive))}>
          <div className={styles.preview} aria-label={`${cleanShelfText(selected.title)}预览`} aria-busy={busy}>{preview == null ? <div className={styles.previewEmpty}><KindIcon kind={selected.kind} /><span>此素材暂无可用预览</span></div> : preview}</div>
          {selectedImage && <button ref={enlargeBtn} type="button" className={styles.enlarge} onClick={() => { if (!imageViewer.current?.open) imageViewer.current?.showModal(); }}><Icon name="expand" />放大查看</button>}
        </div>
        {selectedImage && <dialog ref={imageViewer} className={styles.imageViewer} aria-label={`${cleanShelfText(selected.title)} · 第 ${selected.version} 版预览`} onClose={() => enlargeBtn.current?.focus()} onKeyDown={event => { if (event.key === 'Escape') event.stopPropagation(); }}>
          <header><h3>{cleanShelfText(selected.title)}<small>第 {selected.version} 版</small></h3><button type="button" autoFocus className={styles.iconButton} aria-label="关闭图片预览" onClick={() => imageViewer.current?.close()}><Icon name="close" /></button></header>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={selectedImage} alt={cleanShelfText(selected.title)} />
        </dialog>}
        <div className={styles.actions} aria-label="选中素材操作" data-download={selected.useAction === 'download' && selected.canUse}>
          <button type="button" className={styles.primaryButton} disabled={blocked || !selected.canUse} onClick={() => onUse(selected.id)}><Icon name={selected.useAction === 'download' ? 'download' : 'check'} />{selected.useLabel??(selected.kind==='frame'?'预览并应用':'用于报告')}</button>
          <button type="button" disabled={blocked} onClick={() => dispatchItemToChat(selected)} title="将当前素材附带至对话框，或直接拖拽到对话框">拖入/发往对话</button>
          {onLocate && <button type="button" disabled={blocked} onClick={() => onLocate(selected.id)}>定位正文</button>}
          <button type="button" disabled={blocked || !selected.canEdit} onClick={() => onEdit(selected.id)}><Icon name="edit" />编辑</button>
          {(selected.useAction !== 'download' || !selected.canUse) && <button type="button" disabled={blocked || !selected.canExport} onClick={() => onExport(selected.id)}><Icon name="download" />导出</button>}
          <button type="button" disabled={blocked || selected.status === 'stored'} onClick={() => onArchive(selected.id)}><Icon name="folder" />{selected.status === 'stored' ? '已收存' : '收存'}</button>
        </div>
        <details className={styles.metadata}><summary>来源与版本</summary><dl className={styles.details}>
          <div><dt>来源</dt><dd>{cleanShelfText(selected.origin) || '未记录'}</dd></div>
          <div><dt>内容</dt><dd>{cleanShelfText(selected.detail) || KIND_LABELS[selected.kind]}</dd></div>
          <div><dt>更新</dt><dd><time dateTime={Number.isNaN(Date.parse(selected.updatedAt)) ? undefined : selected.updatedAt} title="北京时间">{updatedLabel(selected.updatedAt)}</time></dd></div>
          {selected.fingerprint && <div><dt>校验码</dt><dd><code>{selected.fingerprint}</code></dd></div>}
        </dl></details>
        <form className={styles.command} onSubmit={sendCommand}>
          <label htmlFor={commandId}>对这项素材说一句</label>
          <div className={styles.commandInput}><textarea id={commandId} value={command} rows={2} maxLength={2000} placeholder="可描述修改方向，如缩短标题并保留当前配色" onChange={event => setCommands(value => ({ ...value, [selected.id]: event.target.value }))} disabled={blocked} /><button type="submit" disabled={blocked || !command.trim()} aria-label={`向“${cleanShelfText(selected.title)}”发送指令`} title="发送指令"><Icon name="up" /></button></div>
        </form>
      </section> : items.length > 0 && <div className={styles.chooseHint}><Icon name="grid" /><p>选择一项素材，在这里预览和继续编辑。</p></div>}

      <details className={styles.importSection} open={items.length === 0}>
        <summary>添加与收录 <Icon name="plus" /></summary>
        <div className={styles.importRow}><label htmlFor={importKindId} className={styles.srOnly}>导入素材类别</label><select id={importKindId} value={importKind} onChange={event => setImportKind(event.target.value as ImportKind)} disabled={blocked}><option value="cover">作为封面</option><option value="diagram">作为示意图</option><option value="file">作为文件</option></select><button type="button" onClick={() => fileInput.current?.click()} disabled={blocked}><Icon name="plus" />导入素材</button></div>
        <input ref={fileInput} type="file" hidden accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg" onChange={event => { const file = event.currentTarget.files?.[0]; if (file && !blocked) onImport(file, importKind); event.currentTarget.value = ''; }} />
        <p>支持导入高清位图或矢量图形文件</p>
        <button type="button" className={styles.captureButton} onClick={onCapture} disabled={blocked}><Icon name="book" />收录当前报告素材</button>
        {onExample && <button type="button" className={styles.captureButton} onClick={onExample} disabled={blocked}><Icon name="grid" />添加信息图示例</button>}
      </details>
    </div>
  </aside>;
}
