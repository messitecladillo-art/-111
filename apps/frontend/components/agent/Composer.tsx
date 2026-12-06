'use client';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import type { RoomId } from '@/lib/agent/rooms';
import type { BrainComposerMenuInfo, ComposerChoice, ComposerMenuName } from './ComposerMenus';
import s from './AgentShell.module.css';

type Glyph = 'folder' | 'down' | 'cloud' | 'monitor' | 'plus' | 'info' | 'bolt' | 'up';
const TF = 'var(--evix-icon-teal-fill,rgba(15,118,110,.22))', TS = 'var(--evix-icon-teal,currentColor)', GD = 'var(--evix-icon-gold,currentColor)';
const SPECS: Record<Glyph, [string, string, string, number, number, number]> = {
  folder: ['M3.5 6.5a2 2 0 0 1 2-2h3.8l1.8 2.2h7.4a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6.5Z', 'M3.5 6.8h4.2v12.7H5.5a2 2 0 0 1-2-2V6.8Z', 'M7.7 6.8v12.7M11 11.4h5.6', 16.6, 15.2, 1.25],
  cloud: ['M7.2 18.2a4.2 4.2 0 0 1-.5-8.36A5.6 5.6 0 0 1 17.6 9a3.8 3.8 0 0 1-.4 9.2H7.2Z', '=', 'M9.8 13.1a2.5 2.5 0 0 1 4.1-.7M14.2 14.9a2.5 2.5 0 0 1-4.1.7', 16.8, 10.2, 1.05],
  monitor: ['M4.5 4.8h15a1.8 1.8 0 0 1 1.8 1.8v7.8a1.8 1.8 0 0 1-1.8 1.8h-15a1.8 1.8 0 0 1-1.8-1.8V6.6a1.8 1.8 0 0 1 1.8-1.8ZM8.8 19.6h6.4M12 16.2v3.4', 'M6.4 7h8.2v6.6H6.4Z', 'M6.8 9.2h6M6.8 11.8h4.2', 17.2, 10.5, 1.2],
  plus: ['M12 6.8v10.4M6.8 12h10.4', 'M12 4.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 1 0 0-15Z', 'M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16Z', 12, 12, 1.15],
  info: ['M8.5 3.8h7l4.7 4.7v7l-4.7 4.7h-7l-4.7-4.7v-7l4.7-4.7Z', '=', 'M12 11.4v4.8', 12, 8.2, 1.15],
  bolt: ['M7.4 4.5h9.2l3.6 5.1L12 20 3.8 9.6l3.6-5.1ZM3.8 9.6h16.4', 'M14.4 9.6h5.8L12 20 14.4 9.6Z', 'M7.4 4.5 9.6 9.6 12 20l2.4-10.4 2.2-5.1', 12, 12.2, 1.2],
  up: ['M12 4.2 17.4 12.6 12 15.8 6.6 12.6 12 4.2ZM12 15.8V20', 'M12 4.2 17.4 12.6 12 15.8 6.6 12.6 12 4.2Z', 'M12 4.2v7.2', 12, 11.8, 1.15],
  down: ['m6.8 9.4 5.2 5.4 5.2-5.4', 'M7.2 9.4h9.6L12 15 7.2 9.4Z', '', 12, 9.2, 0.95],
};
const G = ({ n }: { n: Glyph }) => {
  const [ink, tf, ts, cx, cy, r] = SPECS[n];
  return <svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" focusable="false" aria-hidden="true"><path d={tf === '=' ? ink : tf} fill={TF} stroke="none" /><path d={ink} />{ts && <path d={ts} stroke={TS} />}<circle cx={cx} cy={cy} r={r} fill={GD} stroke="none" /></svg>;
};

type Props = {
  onSend: (t: string) => void; inputRef: RefObject<HTMLTextAreaElement | null>; account: 'loading' | 'guest' | 'ready'; onNeedLists: () => void;
  projects: ComposerChoice[]; projectId: string | null; onProject: (id: string | null) => void; services: ComposerChoice[]; serviceId: string; onService: (id: string) => void;
  mode: 'command' | 'model'; onMode: (m: 'command' | 'model') => void; chatLabel: string; onOpen: (r: RoomId) => void; onDraftWriter?: (w: (t: string) => boolean) => () => void; brainInfo?: BrainComposerMenuInfo;
};
type DefMod = typeof import('./ComposerDeferredControls');
type MenusMod = typeof import('./ComposerMenus');
let cDef: DefMod | null = null, dProm: Promise<[DefMod, MenusMod]> | null = null;
const loadDef = (): Promise<[DefMod, MenusMod]> => (dProm ??= import('./ComposerDeferredControls').then(async c => { cDef = c; return [c, await c.preloadComposerMenus()] as [DefMod, MenusMod]; }).catch(e => { dProm = null; throw e; }));

export default function Composer(p: Props) {
  const { onSend, inputRef, projects, projectId, mode, chatLabel, brainInfo, onDraftWriter } = p;
  const [value, setValue] = useState('');
  const dv = useRef(value), cmp = useRef(false), q = useRef<string[]>([]), epRef = useRef(0);
  useLayoutEffect(() => { dv.current = value; }, [value]);
  useLayoutEffect(() => {
    const ep = ++epRef.current;
    if (!onDraftWriter) return;
    const off = onDraftWriter((t: string) => {
      if (!t.trim() || dv.current.length + q.current.join('\n\n').length + t.length > 6000) return false;
      if (cmp.current) { q.current.push(t); return true; }
      const next = [dv.current, t].filter(Boolean).join('\n\n');
      dv.current = next; setValue(next); inputRef.current?.focus(); return true;
    });
    return () => { epRef.current = ep + 1; q.current = []; off(); };
  }, [onDraftWriter, inputRef]);

  const [active, setActive] = useState(0), [dismissed, setDismissed] = useState(''), [history, setHistory] = useState<string[]>([]), [recall, setRecall] = useState(-1), [menu, setMenu] = useState<ComposerMenuName>(null);
  const [pair, setPair] = useState<[DefMod, MenusMod] | null>(() => { const m = cDef?.peekComposerMenus() ?? null; return cDef && m ? [cDef, m] : null; });
  const wrap = useRef<HTMLDivElement>(null), pRef = useRef<HTMLButtonElement>(null), aRef = useRef<HTMLButtonElement>(null), mRef = useRef<HTMLButtonElement>(null);
  const word = /^[/／]\S*$/u.test(value) ? value.slice(1) : null, need = menu !== null || word !== null;
  const cMod = pair?.[0] ?? cDef, mMod = pair?.[1] ?? cMod?.peekComposerMenus() ?? null;
  const options = cMod ? cMod.matchSlashCommandsIfLoaded(word, dismissed, value, mMod) : [], selected = options.length ? Math.min(active, options.length - 1) : -1;
  const project = projects.find(x => x.id === projectId) ?? null;

  useLayoutEffect(() => { const el = inputRef.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px`; }, [value, inputRef]);
  useEffect(() => { if (!need || pair) return; let dead = false; void loadDef().then(x => { if (!dead) setPair(x); }); return () => { dead = true; }; }, [need, pair]);

  const warm = () => { if (!pair) void loadDef().then(x => setPair(prev => prev ?? x)); }, close = () => setMenu(null);
  const tog = (n: ComposerMenuName) => { warm(); if (n !== 'attach') p.onNeedLists(); setMenu(menu === n ? null : n); };
  const change = (next: string) => { if (/^[/／]/u.test(next)) warm(); dv.current = next; setValue(next); setActive(0); setRecall(-1); };
  const send = (t: string) => { if (!t.trim()) return; onSend(t); setHistory(list => [...list.filter(item => item !== t), t].slice(-50)); change(''); };
  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (cMod?.handleComposerDeferredKeyDown({ event, value, word, options, selected, history, recall, setActive, setDismissed, setValue, setRecall, onSend: send, onChange: change })) return;
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(value); return; }
    if (event.key === 'Escape') event.currentTarget.blur();
  };

  const online = mode === 'model' && Boolean(chatLabel || brainInfo?.available);
  const tier = chatLabel ? (/旗舰|精修/u.test(chatLabel) ? '旗舰精修' : /标准|极速/u.test(chatLabel) ? '标准算力' : chatLabel) : '';
  const modeDesc = mode === 'model' ? (tier ? `${tier}对话` : brainInfo?.available ? '智能研究协作' : '智能对话') : '快捷指令';
  const chip = mode === 'model' ? (tier || '智能对话') : '快捷指令', armed = Boolean(value.trim());

  return <div ref={wrap} className={s.composerWrap} onPointerEnter={warm}>
    {cMod && (menu !== null || selected >= 0) && <cMod.ComposerTopOverlays menusMod={mMod} menu={menu} setMenu={setMenu} selected={selected} options={options} setActive={setActive} onPickCommand={i => cMod.completeSlashCommand({ options, index: i, run: true, word, onSend: send, onChange: change })} wrapRef={wrap} projectBtnRef={pRef} attachBtnRef={aRef} modelBtnRef={mRef} account={p.account} projects={projects} projectId={projectId} onProject={p.onProject} onCloseMenu={close} />}
    <form className={s.composer} onSubmit={e => { e.preventDefault(); send(value); }}>
      <div className={s.composerContextBar}>
        <button ref={pRef} type="button" className={s.contextInlineBtn} aria-label={project ? `当前归属项目 ${project.label}，点击切换项目` : '选择对话归属项目'} aria-haspopup="menu" aria-expanded={menu === 'project'} onClick={() => tog('project')}><G n="folder" /><span>{project ? project.label : '选择项目'}</span><G n="down" /></button>
        <span className={s.contextDivider} aria-hidden="true">·</span>
        <span className={s.contextBadge} role="status" title={project ? '当前对话已归入云端项目，研究提案同步保存在项目内' : '当前对话与草稿保存在本机浏览器中'}><G n={project ? 'cloud' : 'monitor'} />{project ? '云端项目' : '本地草稿'}</span>
        <span className={s.spacer} />{!(value.length > 20 && !/^[/／]/u.test(value)) && <span className={s.slashInlineHint}>键入 <kbd>/</kbd> 呼出指令</span>}
      </div>
      <textarea ref={inputRef} id="agent-command-line" rows={1} value={value} spellCheck={false} enterKeyHint="send" onFocus={warm}
        onCompositionStart={() => { cmp.current = true; }}
        onCompositionEnd={() => { cmp.current = false; if (q.current.length) { const add = q.current.splice(0), ep = epRef.current; window.setTimeout(() => { if (ep !== epRef.current) return; const next = [dv.current, ...add].filter(Boolean).join('\n\n'); dv.current = next; setValue(next); }, 0); } }}
        placeholder="用自然语言交流研究思路、核查数据或调度模块" aria-label="对证见说" aria-autocomplete="list" aria-controls={options.length ? 'agent-commands' : undefined} aria-activedescendant={selected >= 0 ? `agent-command-${selected}` : undefined} onChange={e => change(e.target.value)} onKeyDown={key} />
      <div className={s.toolbar}>
        <span style={{ position: 'relative' }}>
          <button ref={aRef} type="button" className={s.toolButton} aria-label="添加文件或数据" title="添加文件或数据" aria-haspopup="menu" aria-expanded={menu === 'attach'} onClick={() => tog('attach')}><G n="plus" /></button>
          {menu === 'attach' && cMod && <cMod.ComposerAttachMenuMount menusMod={mMod} onOpen={p.onOpen} onClose={close} />}
        </span>
        <span className={s.modeChip} role="note" title="读取与统计计算直接执行；在生成候选稿、写入报告或修改项目前均会先请你确认。"><G n="info" />改动前确认</span>
        {brainInfo?.onToggleTools && <button type="button" className={s.toolsChip} aria-label={`查看算力与助手能力（${online ? '平台算力已就绪' : '免积分向导模式'}）`} onClick={() => { setMenu(null); brainInfo.onToggleTools?.(); }} title="查看算力积分、计费说明与研究助手能力"><span className={s.toolsDot} data-online={`${online}`} aria-hidden="true" />算力与能力</button>}
        <span className={s.spacer} />
        <span className={s.chipSlot}>
          <button ref={mRef} type="button" className={s.modelChip} data-online={`${online}`} aria-label={`切换对话方式与连接服务（当前为${modeDesc}）`} aria-haspopup="menu" aria-expanded={menu === 'model'} onClick={() => tog('model')}><G n="bolt" /><span className={s.chipText}>{chip}</span><G n="down" /></button>
          {menu === 'model' && cMod && <cMod.ComposerModelMenuMount menusMod={mMod} account={p.account} mode={mode} onMode={p.onMode} chatLabel={chatLabel} services={p.services} serviceId={p.serviceId} onService={p.onService} brainInfo={brainInfo} onOpen={p.onOpen} onClose={close} />}
        </span>
        <button type="submit" className={s.send} data-armed={`${armed}`} disabled={!armed} aria-label="发送"><G n="up" /></button>
      </div>
    </form>
  </div>;
}
