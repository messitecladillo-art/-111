"use client";

import {useEffect,useMemo,useRef,useState} from 'react';
import type {DefenseRehearsalPack} from '@/lib/defense-rehearsal-simulator';
import type {EditorContent} from '@/lib/editor-model';
import corpus from '@/data/defense-corpus.json';
import {allocatePitch,defenseExport,DEFENSE_FIELDS,DEFENSE_SCAFFOLDS,EMPTY_DEFENSE_DRAFT,formatDuration,hasDefenseDraftChanges,PITCH_BLOCKS,reviewDefenseDraft,type DefenseDraft,type EvidenceState} from '@/lib/defense-training';
import {MAX_DEFENSE_IMPORT_BYTES,mergeDefenseImport,parseDefenseImport} from '@/lib/defense-import';
import styles from './DefenseStudio.module.css';
import PitchRehearsal from './PitchRehearsal';
import ResearchMaterialLibrary from '../research/ResearchMaterialLibrary';
import ActionEvidence from './ActionEvidence';
import {useContentReveal,useKeyedListMotion} from '../motion/useWorkspaceMotion';

type DefenseRehearsalSimulatorMod = typeof import('@/lib/defense-rehearsal-simulator');
type EditorModelMod = typeof import('@/lib/editor-model');

let cachedRehearsalSimulatorMod: DefenseRehearsalSimulatorMod | null = null;
let rehearsalSimulatorPromise: Promise<DefenseRehearsalSimulatorMod | null> | null = null;
let cachedEditorModelMod: EditorModelMod | null = null;
let editorModelPromise: Promise<EditorModelMod | null> | null = null;

function loadRehearsalSimulatorMod(): Promise<DefenseRehearsalSimulatorMod | null> {
  if (cachedRehearsalSimulatorMod) return Promise.resolve(cachedRehearsalSimulatorMod);
  if (!rehearsalSimulatorPromise) {
    rehearsalSimulatorPromise = import('@/lib/defense-rehearsal-simulator')
      .then(mod => {
        cachedRehearsalSimulatorMod = mod;
        return mod;
      })
      .catch(() => null);
  }
  return rehearsalSimulatorPromise;
}

function loadEditorModelFallbackMod(): Promise<EditorModelMod | null> {
  if (cachedEditorModelMod) return Promise.resolve(cachedEditorModelMod);
  if (!editorModelPromise) {
    editorModelPromise = import('@/lib/editor-model')
      .then(mod => {
        cachedEditorModelMod = mod;
        return mod;
      })
      .catch(() => null);
  }
  return editorModelPromise;
}

function resolveStoredOrStarterReport(editorMod: EditorModelMod): EditorContent {
  try {
    if (typeof window !== 'undefined') {
      for (const store of [window.sessionStorage, window.localStorage]) {
        if (!store) continue;
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          if (!key || !key.startsWith('evix.agent.report-draft.')) continue;
          const raw = store.getItem(key);
          if (!raw) continue;
          return editorMod.parseEditorContent(JSON.parse(raw));
        }
      }
    }
  } catch {
    // Ignore restricted storage or unparsed draft and fall back to clean starter content
  }
  return editorMod.createEditorContent();
}

export default function DefenseStudio({
  content = null,
  customSlideScripts,
  testId,
}: {
  content?: EditorContent | null;
  customSlideScripts?: readonly string[];
  testId?: string;
} = {}){
  const normalizedTestId = testId && testId.trim() ? testId.trim() : undefined;
  const [category,setCategory]=useState('全部主题');
  const [selected,setSelected]=useState(corpus.cards[0].id);
  const [drafts,setDrafts]=useState<Record<string,DefenseDraft>>({});
  const [total,setTotal]=useState('600'),[reserve,setReserve]=useState('30');
  const [weights,setWeights]=useState<string[]>(PITCH_BLOCKS.map(b=>String(b.weight)));
  const [feedback,setFeedback]=useState('');
  const [importError,setImportError]=useState('');
  const [reading,setReading]=useState(false);
  const [pending,setPending]=useState<{name:string;revision:number;data:ReturnType<typeof parseDefenseImport>}|null>(null);
  const [includeTiming,setIncludeTiming]=useState(true);
  const [versionAcknowledged,setVersionAcknowledged]=useState(false);
  const [rehearsalMod,setRehearsalMod]=useState<DefenseRehearsalSimulatorMod|null>(()=>cachedRehearsalSimulatorMod);
  const [fallbackContent,setFallbackContent]=useState<EditorContent|null>(()=>cachedEditorModelMod?resolveStoredOrStarterReport(cachedEditorModelMod):null);
  const fileInput=useRef<HTMLInputElement>(null),importButton=useRef<HTMLButtonElement>(null),preview=useRef<HTMLElement>(null);
  const readToken=useRef(0),contentRevision=useRef(0);
  const workspaceRef=useRef<HTMLDivElement>(null),timingRef=useRef<HTMLElement>(null),actionRef=useRef<HTMLDivElement>(null),rehearsalRef=useRef<HTMLDivElement>(null),simulatorRef=useRef<HTMLElement>(null);
  const restoreImportFocus=useRef(false);
  useEffect(()=>()=>{readToken.current++;},[]);
  useEffect(()=>{
    let alive=true;
    if(!rehearsalMod){
      void loadRehearsalSimulatorMod().then(mod=>{if(alive&&mod)setRehearsalMod(()=>mod);});
    }
    if(!content&&!fallbackContent){
      void loadEditorModelFallbackMod().then(mod=>{if(alive&&mod)setFallbackContent(()=>resolveStoredOrStarterReport(mod));});
    }
    return ()=>{alive=false;};
  },[rehearsalMod,content,fallbackContent]);
  useEffect(()=>{if(pending)preview.current?.focus();},[pending]);
  useEffect(()=>{if(!reading&&!pending&&restoreImportFocus.current){restoreImportFocus.current=false;importButton.current?.focus();}},[reading,pending]);
  const cards=corpus.cards.filter(card=>category==='全部主题'||card.category===category);
  const card=cards.find(c=>c.id===selected)||cards[0];
  const draft=drafts[card.id]||EMPTY_DEFENSE_DRAFT;
  const check=reviewDefenseDraft(draft);
  const scaffold=DEFENSE_SCAFFOLDS[draft.evidenceState];
  const filled=corpus.cards.filter(c=>hasDefenseDraftChanges(drafts[c.id])).length;
  let plan:ReturnType<typeof allocatePitch>=[],planError='';
  try{plan=allocatePitch(total.trim()?Number(total):NaN,reserve.trim()?Number(reserve):NaN,weights.map(w=>w.trim()?Number(w):NaN));}catch(error){planError=error instanceof Error?error.message:'请检查时间设置。';}
  const invalidateImport=()=>{
    readToken.current++;contentRevision.current++;
    setPending(null);setReading(false);setImportError('');
    setFeedback(pending||reading?'内容已修改，导入预览已取消。请重新选择文件，确认最新替换范围。':'');
  };
  const patch=(update:Partial<DefenseDraft>)=>{invalidateImport();setDrafts(current=>({...current,[card.id]:{...(current[card.id]||EMPTY_DEFENSE_DRAFT),...update}}));};
  const cancelImport=()=>{readToken.current++;restoreImportFocus.current=true;setPending(null);setReading(false);setImportError('');setFeedback('已取消导入，当前笔记与时间设置未变。');};
  const readImport=async(file:File)=>{
    const token=++readToken.current,revision=contentRevision.current;
    setPending(null);setReading(true);setImportError('');setFeedback('');
    try{
      if(file.size>MAX_DEFENSE_IMPORT_BYTES)throw new Error('文件超过大小上限，请选择本系统导出的练习笔记文件。');
      const data=parseDefenseImport(new Uint8Array(await file.arrayBuffer()),corpus.cards,corpus.version);
      if(token!==readToken.current||revision!==contentRevision.current)return;
      setIncludeTiming(true);setVersionAcknowledged(false);setPending({name:file.name,revision,data});
    }catch(error){if(token===readToken.current)setImportError(error instanceof Error?error.message:'文件读取失败，当前内容未变，请重新选择文件。');}
    finally{if(token===readToken.current)setReading(false);}
  };
  const replaced=pending?.data.cardIds.filter(id=>Object.hasOwn(drafts,id))||[];
  const confirmImport=()=>{
    if(!pending||pending.revision!==contentRevision.current||(pending.data.corpusMismatch&&!versionAcknowledged))return;
    setDrafts(current=>mergeDefenseImport(current,pending.data.drafts));
    if(includeTiming){setTotal(String(pending.data.total));setReserve(String(pending.data.reserve));setWeights(pending.data.weights.map(String));}
    setCategory('全部主题');setSelected(pending.data.cardIds[0]);
    setFeedback(`已导入 ${pending.data.cardIds.length} 题，替换 ${replaced.length} 题，其余笔记保留。${includeTiming?'已恢复文件中的练习时间。':'保留当前练习时间。'}结构检查已重新计算，证据仍未核验。`);
    readToken.current++;contentRevision.current++;setPending(null);setImportError('');importButton.current?.focus();
  };
  const exportNotes=()=>{
    if(!filled||planError)return;
    try{
      const content=defenseExport(corpus.cards,drafts,plan,Number(total),Number(reserve),corpus.version);
      const url=URL.createObjectURL(new Blob([JSON.stringify(content,null,2)],{type:'application/json;charset=utf-8'}));
      const link=document.createElement('a');link.href=url;link.download='EVI-X-答辩练习-未核验.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      setFeedback('已发起下载，请确认练习包已保存后再刷新。依据状态由你声明，仍需人工核验。');
    }catch{setFeedback('导出失败，当前页面内容仍在，请稍后重试。');}
  };
  const bankMotion=useKeyedListMotion<HTMLDivElement>({ids:cards.map(c=>c.id),activeId:card.id});
  const questionReveal=useContentReveal<HTMLDivElement>({token:card.id});
  const scaffoldReveal=useContentReveal<HTMLDivElement>({token:draft.evidenceState});
  const importReveal=useContentReveal<HTMLUListElement>({token:pending?`${pending.name}:${pending.revision}`:null});
  const reviewReveal=useContentReveal<HTMLDivElement>({token:JSON.stringify([check.status,check.missing,check.warnings])});
  const effectiveReportContent=content??fallbackContent;
  const rehearsalPack=useMemo<DefenseRehearsalPack|null>(()=>{
    if(!rehearsalMod||!effectiveReportContent)return null;
    return rehearsalMod.buildDefenseRehearsalPack(
      effectiveReportContent,
      null,
      customSlideScripts?{customSlideScripts}:undefined,
    );
  },[rehearsalMod,effectiveReportContent,customSlideScripts]);
  const copyRehearsalHandcard=async()=>{
    if(!rehearsalPack)return;
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(rehearsalPack.markdown);
        setFeedback(`已复制《${rehearsalPack.handcardFileName}》全套 Markdown。`);
      }else{
        setFeedback(`当前环境暂不支持直接写入剪贴板，请点击“下载计时与追问手卡 .md”保存《${rehearsalPack.handcardFileName}》。`);
      }
    }catch{
      setFeedback(`当前环境暂不支持直接写入剪贴板，请点击“下载计时与追问手卡 .md”保存《${rehearsalPack.handcardFileName}》。`);
    }
  };
  const downloadRehearsalHandcard=()=>{
    if(!rehearsalPack)return;
    try{
      const url=URL.createObjectURL(new Blob([rehearsalPack.markdown],{type:'text/markdown;charset=utf-8'}));
      const link=document.createElement('a');
      link.href=url;
      link.download=rehearsalPack.handcardFileName;
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
      setFeedback(`已下载《${rehearsalPack.handcardFileName}》。`);
    }catch{
      setFeedback('演练手卡导出失败，请稍后重试或复制 Markdown 全文。');
    }
  };
  return <section className={styles.studio} id="defense" aria-labelledby="defense-title" data-testid={normalizedTestId}>
    <header className={styles.heading}>
      <div><h2 id="defense-title">答辩练习</h2></div>
      <div className={styles.export}><span>{filled} / {corpus.cards.length} 题已记笔记</span><button ref={importButton} className={styles.secondary} type="button" onClick={()=>fileInput.current?.click()} disabled={reading}>导入练习笔记</button><button type="button" onClick={exportNotes} disabled={!filled||!!planError}>导出练习笔记</button></div>
    </header>
    <div className={styles.workspaceTools}>
      <nav className={styles.jumpNav} aria-label="答辩工作区导航">
        {[{label:'问题练习',target:workspaceRef},{label:'演练与追问',target:simulatorRef},{label:'时间编排',target:timingRef},{label:'计时彩排',target:rehearsalRef},{label:'行动证据',target:actionRef}].map(({label,target})=><button key={label} type="button" onClick={()=>{const element=target.current;element?.scrollIntoView({block:'start'});element?.focus({preventScroll:true});}}>{label}</button>)}
      </nav>
      <span className={styles.localNotice}>本页草稿 · 下载后保留</span>
    </div>
    <ResearchMaterialLibrary context="defense"/>
    <input ref={fileInput} className={styles.fileInput} type="file" accept=".json,application/json" aria-label="选择答辩练习备份文件" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void readImport(file);}}/>
    {reading&&<div className={styles.reading}><p role="status">正在本地检查文件，尚未更改任何笔记…</p><button type="button" onClick={cancelImport}>取消读取</button></div>}
    {importError&&<p className={styles.error} role="alert">{importError} 当前笔记与时间设置未变。</p>}
    {pending&&<section ref={preview} tabIndex={-1} className={styles.importPreview} aria-labelledby="defense-import-title">
      <div className={styles.previewHeading}><div><span className={styles.eyebrow}>本地恢复 · 确认后生效</span><h3 id="defense-import-title">检查这次导入</h3></div><span className={styles.badge}>证据未核验</span></div>
      <p className={styles.filename}>{pending.name}</p>
      <p>本次共导入 {pending.data.cardIds.length} 题，其中新增 {pending.data.cardIds.length-replaced.length} 题、替换 {replaced.length} 题。未列出的现有笔记保留；替换会覆盖该题的全部回答字段，建议先导出备份。</p>
      <ul ref={importReveal} className={styles.importList}>{pending.data.cardIds.map(id=><li key={id}><span>{corpus.cards.find(c=>c.id===id)!.title}</span><strong>{replaced.includes(id)?'替换现有笔记':'新增笔记'}</strong></li>)}</ul>
      <label className={styles.checkbox}><input type="checkbox" checked={includeTiming} onChange={e=>setIncludeTiming(e.target.checked)}/><span>同时恢复文件的时间编排（总时长 {formatDuration(pending.data.total)}，预留 {formatDuration(pending.data.reserve)}；当前总时长 {planError?'设置待修正':formatDuration(Number(total))}）</span></label>
      {pending.data.corpusMismatch&&<div className={styles.versionWarning}><p>文件题库版本 {pending.data.corpusVersion} 与当前版本 {corpus.version} 不同。问题编号可识别，但请按当前题意重新检查回答。</p><label className={styles.checkbox}><input type="checkbox" checked={versionAcknowledged} onChange={e=>setVersionAcknowledged(e.target.checked)}/><span>我会复核版本差异，按当前题库继续练习</span></label></div>}
      <div className={styles.importActions}><button type="button" className={styles.secondary} onClick={cancelImport}>取消，保留当前内容</button><button type="button" onClick={confirmImport} disabled={pending.data.corpusMismatch&&!versionAcknowledged}>{replaced.length?`确认导入并替换 ${replaced.length} 题`:`确认导入 ${pending.data.cardIds.length} 题`}</button></div>
    </section>}
    <p className={styles.feedback} role="status">{feedback}</p>
    <div ref={workspaceRef} tabIndex={-1} className={styles.workspace} aria-label="问题练习区">
      <aside className={styles.bank} aria-label="答辩练习题库">
        <div className={styles.bankHeader}><strong>问题目录 <span>{cards.length} 题</span></strong><label>主题筛选<select value={category} onChange={e=>{setCategory(e.target.value);setFeedback('');}}>{['全部主题',...new Set(corpus.cards.map(c=>c.category))].map(value=><option key={value}>{value}</option>)}</select></label></div>
        <div ref={bankMotion} className={styles.cards}><span className={styles.motionMarker} data-motion-marker aria-hidden="true"/>{cards.map((item,index)=><button key={item.id} data-motion-id={item.id} type="button" aria-pressed={card.id===item.id} onClick={()=>{setSelected(item.id);setFeedback('');}}><span>{String(index+1).padStart(2,'0')} · {item.category}</span><strong>{item.title}</strong><small>{hasDefenseDraftChanges(drafts[item.id])?'已记笔记 · 未核验':'待练习'}</small></button>)}</div>
      </aside>
      <article className={styles.practice} aria-label="当前问题与回答">
        <div ref={questionReveal} className={styles.question}><span>{card.category}</span><h3>{card.question}</h3></div>
        <div className={styles.form}>
          <label className={styles.evidenceState}>当前依据状态<select value={draft.evidenceState} onChange={e=>patch({evidenceState:e.target.value as EvidenceState})}><option value="missing">缺少证据，暂不能确认</option><option value="documented">有记录可定位，尚待人工核验</option><option value="proposed">仅为计划，尚未执行</option></select></label>
          {DEFENSE_FIELDS.map(field=><label className={field.id==='answer'?styles.answerField:undefined} key={field.id}><span>{field.label}</span>{field.id==='owner'?<input maxLength={120} value={draft[field.id]} placeholder={field.placeholder} onChange={e=>patch({[field.id]:e.target.value})}/>:<textarea rows={field.id==='answer'?5:3} maxLength={1800} value={draft[field.id]} placeholder={field.placeholder} onChange={e=>patch({[field.id]:e.target.value})}/>}</label>)}
        </div>
        <details className={styles.answerHelp}>
          <summary>回答提示与证据清单</summary>
          <p className={styles.followUp}><strong>继续追问</strong>{card.followUp}</p>
          <div className={styles.evidenceChecklist}><h4>查找证据</h4><ul>{card.evidencePrompts.map(prompt=><li key={prompt}>{prompt}</li>)}</ul></div>
          <div ref={scaffoldReveal} className={styles.scaffold} aria-label="按依据状态组织回答"><strong>{scaffold.title}</strong><ol>{scaffold.steps.map(step=><li key={step}>{step}</li>)}</ol><p>切换状态只调整提示，笔记保留；证据需人工核验。</p></div>
          <div className={styles.pitfall}><strong>常见误区</strong><p>{card.pitfall}</p></div>
        </details>
        <div ref={reviewReveal} className={styles.review} aria-label="回答结构检查"><strong>{check.status==='incomplete'?'还有信息需要补齐':'结构已填写，证据待复核'}</strong>{check.missing.length>0&&<p>尚待补齐 {check.missing.join('、')}。</p>}{check.warnings.length>0&&<ul>{check.warnings.map(w=><li key={w}>{w}</li>)}</ul>}</div>
        <details className={styles.sources}><summary>参考资料</summary>{card.sourceRefs.map(ref=>{const source=corpus.sources.find(s=>s.id===ref.id)!;return <p key={ref.id}>{source.label} · 第 {ref.pages.join('、')} 页</p>;})}</details>
      </article>
    </div>
    <section
      ref={simulatorRef}
      tabIndex={-1}
      className={styles.timing}
      data-testid="defense-rehearsal-simulator-card"
      aria-label="总决赛 600 秒陈述配速与二阶追问压力演练舱"
    >
      <div className={styles.timingHeading}>
        <div>
          <span className={styles.eyebrow}>总决赛实战演练</span>
          <h3>总决赛 600 秒陈述配速与二阶追问压力演练舱</h3>
          <p>
            自动核验 10 页路演 600 秒黄金语速带（210–240 字/分钟）、口播整句零截断零重复与 6 组评委一阶及二阶连环追问防守口径。
          </p>
        </div>
        <div className={styles.export}>
          <button
            type="button"
            className={styles.secondary}
            disabled={!rehearsalPack}
            onClick={() => void copyRehearsalHandcard()}
          >
            复制全套演练手卡 .md
          </button>
          <button
            type="button"
            disabled={!rehearsalPack}
            onClick={downloadRehearsalHandcard}
          >
            下载计时与追问手卡 .md
          </button>
        </div>
      </div>

      {!rehearsalPack ? (
        <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
          <div>
            <span className={styles.badge} data-testid="oral-script-integrity-badge">
              讲稿整句与括号质检待载入…
            </span>
          </div>
          <p role="status">
            正在按需载入总决赛 10 页 600 秒陈述配速与 6 组二阶连环追问演练引擎…
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 14, marginTop: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <span className={styles.badge}>
              总配速 {rehearsalPack.totalAllocatedSeconds} 秒 · 全程 {rehearsalPack.pacingSummary.overallCpm} 字/分钟
            </span>
            <span className={styles.badge}>
              舒适带 {rehearsalPack.pacingSummary.comfortSlideCount}/{rehearsalPack.pacingSummary.slideCount} 页（
              {rehearsalPack.comfortCpmRange[0]}–{rehearsalPack.comfortCpmRange[1]} 字/分钟）
            </span>
            <span className={styles.badge}>
              {rehearsalPack.pacingSummary.pacingReady
                ? '配速达标可上场'
                : `超速 ${rehearsalPack.pacingSummary.overSpeedSlideCount} 页 · 偏疏 ${rehearsalPack.pacingSummary.underSpeedSlideCount} 页`}
            </span>
            <span
              className={styles.badge}
              data-testid="oral-script-integrity-badge"
              title={rehearsalPack.scriptIntegrity.summaryText}
            >
              {rehearsalPack.scriptIntegrity.badgeLabel}
            </span>
            <span className={styles.badge}>
              {rehearsalPack.blindSafety.passed ? '演练手卡匿名合规' : '待复核匿名项'}
            </span>
          </div>

          <p>{rehearsalPack.pacingSummary.headline}</p>

          {!rehearsalPack.scriptIntegrity.passed && (
            <ul className={styles.importList} data-testid="oral-script-integrity-issues">
              {rehearsalPack.scriptIntegrity.issues.map((issue, idx) => (
                <li key={`defense-oral-issue-${idx}`}>
                  <span>{issue}</span>
                  <strong>待修整断句</strong>
                </li>
              ))}
            </ul>
          )}

          <details className={styles.answerHelp} open>
            <summary>
              10 页 600 秒黄金语速配速表（共 {rehearsalPack.slideTimings.length} 页）
            </summary>
            <div style={{ overflowX: 'auto', marginTop: 12 }}>
              <table
                aria-label="10 页 600 秒黄金语速配速表"
                style={{ width: '100%', borderCollapse: 'collapse' }}
              >
                <thead>
                  <tr>
                    <th scope="col" style={{ textAlign: 'left', padding: '6px 8px' }}>
                      页序与汇报阶段
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '6px 8px' }}>
                      分配时长
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '6px 8px' }}>
                      口播字数
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '6px 8px' }}>
                      折算语速
                    </th>
                    <th scope="col" style={{ textAlign: 'left', padding: '6px 8px' }}>
                      配速诊断与指导建议
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rehearsalPack.slideTimings.map(st => (
                    <tr key={`defense-pace-${st.slideIndex}`}>
                      <td style={{ padding: '6px 8px', verticalAlign: 'top' }}>
                        第 {st.slideIndex} 页 · {st.stageLabel}
                      </td>
                      <td style={{ padding: '6px 8px', verticalAlign: 'top' }}>
                        {st.allocatedSeconds} 秒
                      </td>
                      <td style={{ padding: '6px 8px', verticalAlign: 'top' }}>
                        {st.scriptChars} 字
                      </td>
                      <td style={{ padding: '6px 8px', verticalAlign: 'top' }}>
                        {st.estimatedCpm} 字/分钟（{st.statusLabel}）
                      </td>
                      <td style={{ padding: '6px 8px', verticalAlign: 'top' }}>
                        {st.coachingTip}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>

          <div aria-label="6 组评委一阶与二阶连环追问折叠卡" style={{ display: 'grid', gap: 8 }}>
            {rehearsalPack.crossExamChains.map(chain => (
              <details
                key={chain.id}
                className={styles.answerHelp}
                data-testid={`crossexam-chain-${chain.id}`}
                style={{ margin: 0 }}
              >
                <summary>
                  追问组 #{chain.index} · {chain.dimensionLabel}（对应第 {chain.targetSlideIndex} 页）
                </summary>
                <div style={{ display: 'grid', gap: 8, marginTop: 10 }}>
                  <p>
                    <strong>一阶质询：</strong>
                    {chain.firstOrderPrompt}
                  </p>
                  <p>
                    <strong>二阶深挖追问：</strong>
                    {chain.secondOrderFollowup}
                  </p>
                  <p>
                    <strong>证据锚点正面应答：</strong>
                    {chain.evidenceAnchoredRebuttal}
                  </p>
                  <p>
                    <strong>退守边界话术：</strong>
                    {chain.fallbackRetreatScript}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </div>
      )}
    </section>
    <div ref={actionRef} tabIndex={-1} className={styles.sectionTarget} aria-label="行动证据区"><ActionEvidence/></div>
    <section ref={timingRef} tabIndex={-1} className={styles.timing} aria-labelledby="pitch-timing-title">
      <div className={styles.timingHeading}><div><span className={styles.eyebrow}>自由编排</span><h3 id="pitch-timing-title">分配讲述时间</h3><p>练习时长可调整；赛事时限请核对适用通知。</p></div><a href="#rules">核对赛事规则</a></div>
      <div className={styles.timeInputs}><label>练习总时长（秒）<input type="number" min={120} max={1800} step={1} value={total} onChange={e=>{invalidateImport();setTotal(e.target.value);}}/></label><label>预留时间（秒）<input type="number" min={0} max={90} step={1} value={reserve} onChange={e=>{invalidateImport();setReserve(e.target.value);}}/></label><p>初始比例只是编排起点。重点可以改变，关键证据和限制不能被压掉。</p></div>
      {planError&&<p className={styles.error} role="alert">{planError}</p>}
      <div className={styles.timeline}>{PITCH_BLOCKS.map((block,i)=><div key={block.id}><span>0{i+1}</span><h4>{block.label}</h4><p>{block.prompt}</p><label>相对权重<input aria-label={`${block.label}权重`} type="number" min={1} max={100} value={weights[i]} onChange={e=>{invalidateImport();setWeights(values=>values.map((value,j)=>j===i?e.target.value:value));}}/></label><strong>{plan[i]?formatDuration(plan[i].seconds):'—'}</strong><small>{plan[i]?`${formatDuration(plan[i].start)} 至 ${formatDuration(plan[i].end)}`:'等待有效设置'}</small></div>)}</div>
      {!planError&&<p className={styles.timeTotal}>讲述 {formatDuration(Number(total)-Number(reserve))} + 预留 {formatDuration(Number(reserve))} = 总时长 {formatDuration(Number(total))}</p>}
    </section>
    <div ref={rehearsalRef} tabIndex={-1} className={styles.sectionTarget} aria-label="计时彩排区"><PitchRehearsal total={total.trim()?Number(total):NaN} reserve={reserve.trim()?Number(reserve):NaN} weights={weights.map(w=>w.trim()?Number(w):NaN)} corpusVersion={corpus.version} planError={planError}/></div>
  </section>;
}
