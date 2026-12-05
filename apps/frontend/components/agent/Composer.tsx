'use client';

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { RoomId } from '@/lib/agent/rooms';
import type { BrainComposerMenuInfo, ComposerChoice, ComposerMenuName } from './ComposerMenus';
import styles from './AgentShell.module.css';

type Glyph = 'folder' | 'down' | 'cloud' | 'monitor' | 'plus' | 'info' | 'bolt' | 'up';
const PATHS: Record<Glyph, string> = {
  folder: 'M3.5 7V6a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7Z', down: 'm7 10 5 5 5-5',
  cloud: 'M7.2 18.2a4.2 4.2 0 0 1-.5-8.36A5.6 5.6 0 0 1 17.6 9a3.8 3.8 0 0 1-.4 9.2H7.2ZM9.8 13.1a2.5 2.5 0 0 1 4.1-.7M14.2 14.9a2.5 2.5 0 0 1-4.1.7',
  monitor: 'M5.5 4.5h13a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-7.5a2 2 0 0 1 2-2ZM9 20h6M12 16v4',
  plus: 'M12 5v14M5 12h14', info: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 1 0 0-17ZM12 11v5M12 8h.01',
  bolt: 'M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z', up: 'M12 19V5M6 11l6-6 6 6',
};
const G = ({ n }: { n: Glyph }) => <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true"><path d={PATHS[n]} /></svg>;

type Props = {
  onSend: (text: string) => void; inputRef: RefObject<HTMLTextAreaElement | null>;
  account: 'loading' | 'guest' | 'ready'; onNeedLists: () => void;
  projects: ComposerChoice[]; projectId: string | null; onProject: (id: string | null) => void;
  services: ComposerChoice[]; serviceId: string; onService: (id: string) => void;
  mode: 'command' | 'model'; onMode: (mode: 'command' | 'model') => void; chatLabel: string;
  onOpen: (room: RoomId) => void; onDraftWriter?: (write: (text: string) => boolean) => () => void;
  brainInfo?: BrainComposerMenuInfo;
};
type DefMod = typeof import('./ComposerDeferredControls');
type MenusMod = typeof import('./ComposerMenus');
let cachedDef: DefMod | null = null, defProm: Promise<[DefMod, MenusMod]> | null = null;
function preloadDef(): Promise<[DefMod, MenusMod]> {
  defProm ??= import('./ComposerDeferredControls').then(async c => { cachedDef = c; return [c, await c.preloadComposerMenus()] as [DefMod, MenusMod]; }).catch(e => { defProm = null; throw e; });
  return defProm;
}

export default function Composer({ onSend, inputRef, account, onNeedLists, projects, projectId, onProject, services, serviceId, onService, mode, onMode, chatLabel, onOpen, onDraftWriter, brainInfo }: Props) {
  const [value, setValue] = useState('');
  const draftValue = useRef(value), composing = useRef(false), queued = useRef<string[]>([]), draftEpoch = useRef(0);
  useLayoutEffect(() => { draftValue.current = value; }, [value]);
  useLayoutEffect(() => {
    const epoch = ++draftEpoch.current;
    if (!onDraftWriter) return;
    const insert = (text: string) => {
      if (!text.trim() || draftValue.current.length + queued.current.join('\n\n').length + text.length > 6000) return false;
      if (composing.current) { queued.current.push(text); return true; }
      const next = [draftValue.current, text].filter(Boolean).join('\n\n');
      draftValue.current = next; setValue(next); inputRef.current?.focus(); return true;
    };
    const unregister = onDraftWriter(insert);
    return () => { draftEpoch.current = epoch + 1; queued.current = []; unregister(); };
  }, [onDraftWriter, inputRef]);

  const [active, setActive] = useState(0), [dismissed, setDismissed] = useState('');
  const [history, setHistory] = useState<string[]>([]), [recall, setRecall] = useState(-1);
  const [menu, setMenu] = useState<ComposerMenuName>(null);
  const [loadedPair, setLoadedPair] = useState<[DefMod, MenusMod] | null>(() => {
    const m = cachedDef?.peekComposerMenus() ?? null;
    return cachedDef && m ? [cachedDef, m] : null;
  });
  const wrap = useRef<HTMLDivElement>(null), projectBtnRef = useRef<HTMLButtonElement>(null), attachBtnRef = useRef<HTMLButtonElement>(null), modelBtnRef = useRef<HTMLButtonElement>(null);
  const word = /^[/／]\S*$/u.test(value) ? value.slice(1) : null;
  const needDeferred = menu !== null || word !== null;
  const controlsMod = loadedPair?.[0] ?? cachedDef, menusMod = loadedPair?.[1] ?? controlsMod?.peekComposerMenus() ?? null;
  const options = controlsMod ? controlsMod.matchSlashCommandsIfLoaded(word, dismissed, value, menusMod) : [];
  const selected = options.length ? Math.min(active, options.length - 1) : -1;
  const project = projects.find(p => p.id === projectId) ?? null;

  useLayoutEffect(() => {
    const input = inputRef.current; if (!input) return;
    input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
  }, [value, inputRef]);
  useEffect(() => {
    if (!needDeferred || loadedPair) return;
    let dead = false;
    void preloadDef().then(pair => { if (!dead) setLoadedPair(pair); });
    return () => { dead = true; };
  }, [needDeferred, loadedPair]);

  const warmDeferred = () => { if (!loadedPair) void preloadDef().then(pair => setLoadedPair(prev => prev ?? pair)); };
  const closeMenu = () => setMenu(null);
  const toggle = (name: ComposerMenuName) => { warmDeferred(); if (name !== 'attach') onNeedLists(); setMenu(menu === name ? null : name); };
  const change = (next: string) => { if (/^[/／]/u.test(next)) warmDeferred(); draftValue.current = next; setValue(next); setActive(0); setRecall(-1); };
  const send = (text: string) => { if (!text.trim()) return; onSend(text); setHistory(list => [...list.filter(item => item !== text), text].slice(-50)); change(''); };
  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (controlsMod?.handleComposerDeferredKeyDown({ event, value, word, options, selected, history, recall, setActive, setDismissed, setValue, setRecall, onSend: send, onChange: change })) return;
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(value); return; }
    if (event.key === 'Escape') event.currentTarget.blur();
  };

  const onlineModel = mode === 'model' && Boolean(chatLabel || brainInfo?.available);
  const compactTierLabel = chatLabel ? (/旗舰|精修/u.test(chatLabel) ? '旗舰精修' : /标准|极速/u.test(chatLabel) ? '标准算力' : chatLabel) : '';
  const modeDesc = mode === 'model' ? (compactTierLabel ? `${compactTierLabel}对话` : brainInfo?.available ? '智能研究协作' : '智能对话') : '快捷指令';
  const modeChipLabel = mode === 'model' ? (compactTierLabel || '智能对话') : '快捷指令';

  return <div ref={wrap} className={styles.composerWrap} onPointerEnter={warmDeferred}>
    {controlsMod && (menu !== null || selected >= 0) && (
      <controlsMod.ComposerTopOverlays menusMod={menusMod} menu={menu} setMenu={setMenu} selected={selected} options={options} setActive={setActive}
        onPickCommand={i => controlsMod.completeSlashCommand({ options, index: i, run: true, word, onSend: send, onChange: change })}
        wrapRef={wrap} projectBtnRef={projectBtnRef} attachBtnRef={attachBtnRef} modelBtnRef={modelBtnRef} account={account} projects={projects} projectId={projectId} onProject={onProject} onCloseMenu={closeMenu} />
    )}
    <form className={styles.composer} onSubmit={e => { e.preventDefault(); send(value); }}>
      <div className={styles.composerContextBar}>
        <button ref={projectBtnRef} type="button" className={styles.contextInlineBtn} aria-label={project ? `当前归属项目 ${project.label}，点击切换项目` : '选择对话归属项目'} aria-haspopup="menu" aria-expanded={menu === 'project'} onClick={() => toggle('project')}><G n="folder" /><span>{project ? project.label : '选择项目'}</span><G n="down" /></button>
        <span className={styles.contextDivider} aria-hidden="true">·</span>
        <span className={styles.contextBadge} role="status" title={project ? '当前对话已归入云端项目，研究提案同步保存在项目内' : '当前对话与草稿保存在本机浏览器中'}><G n={project ? 'cloud' : 'monitor'} />{project ? '云端项目' : '本地草稿'}</span>
        <span className={styles.spacer} />{!(value.length > 20 && !/^[/／]/u.test(value)) && <span className={styles.slashInlineHint}>键入 <kbd>/</kbd> 呼出指令</span>}
      </div>
      <textarea ref={inputRef} id="agent-command-line" rows={1} value={value} spellCheck={false} enterKeyHint="send" onFocus={warmDeferred}
        onCompositionStart={() => { composing.current = true; }}
        onCompositionEnd={() => { composing.current = false; if (queued.current.length) { const add = queued.current.splice(0), ep = draftEpoch.current; window.setTimeout(() => { if (ep !== draftEpoch.current) return; const next = [draftValue.current, ...add].filter(Boolean).join('\n\n'); draftValue.current = next; setValue(next); }, 0); } }}
        placeholder="用自然语言交流研究思路、核查数据或调度模块" aria-label="对证见说" aria-autocomplete="list"
        aria-controls={options.length ? 'agent-commands' : undefined} aria-activedescendant={selected >= 0 ? `agent-command-${selected}` : undefined}
        onChange={e => change(e.target.value)} onKeyDown={key} />
      <div className={styles.toolbar}>
        <span style={{ position: 'relative' }}>
          <button ref={attachBtnRef} type="button" className={styles.toolButton} aria-label="添加文件或数据" title="添加文件或数据" aria-haspopup="menu" aria-expanded={menu === 'attach'} onClick={() => toggle('attach')}><G n="plus" /></button>
          {menu === 'attach' && controlsMod && <controlsMod.ComposerAttachMenuMount menusMod={menusMod} onOpen={onOpen} onClose={closeMenu} />}
        </span>
        <span className={styles.modeChip} role="note" title="读取与统计计算直接执行；在生成候选稿、写入报告或修改项目前均会先请你确认。"><G n="info" />改动前确认</span>
        {brainInfo?.onToggleTools && (
          <button type="button" className={styles.toolsChip} aria-label={`查看算力与助手能力（${onlineModel ? '平台算力已就绪' : '免积分向导模式'}）`} onClick={() => { setMenu(null); brainInfo.onToggleTools?.(); }} title="查看算力积分、计费说明与研究助手能力"><span className={styles.toolsDot} data-online={onlineModel ? 'true' : 'false'} aria-hidden="true" />算力与能力</button>
        )}
        <span className={styles.spacer} />
        <span className={styles.chipSlot}>
          <button ref={modelBtnRef} type="button" className={styles.modelChip} data-online={onlineModel ? 'true' : 'false'} aria-label={`切换对话方式与连接服务（当前为${modeDesc}）`} aria-haspopup="menu" aria-expanded={menu === 'model'} onClick={() => toggle('model')}><G n="bolt" /><span className={styles.chipText}>{modeChipLabel}</span><G n="down" /></button>
          {menu === 'model' && controlsMod && <controlsMod.ComposerModelMenuMount menusMod={menusMod} account={account} mode={mode} onMode={onMode} chatLabel={chatLabel} services={services} serviceId={serviceId} onService={onService} brainInfo={brainInfo} onOpen={onOpen} onClose={closeMenu} />}
        </span>
        <button type="submit" className={styles.send} disabled={!value.trim()} aria-label="发送"><G n="up" /></button>
      </div>
    </form>
  </div>;
}
