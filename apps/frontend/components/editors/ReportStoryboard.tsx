"use client";
import {useEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import type {StoryboardConsistencySummary} from '@/lib/cross-chapter-consistency-ledger';
import type {DefensePacingSummary,DefenseSlideTiming} from '@/lib/defense-rehearsal-simulator';
import {EDITOR_LIMITS,sectionProseText,type EditorContent,type Slide} from '@/lib/editor-model';
import {splitInlineBold} from '@/lib/inline-emphasis';
import {blankStoryCard,buildStoryboard,defaultSlideExcerptForSection,formatSlideInlineMath,LINK_LABELS,reportLinkState,selectMainSources,STORY_CLASSES,STORY_JOBS,type LinkState,type StoryCard,type StorySourceSelection} from '@/lib/report-storyboard';
import {enrichDeckDefenseNotes,forgeNationalAwardRoadshowSlides,ROADSHOW_SLIDE_COUNT,ROADSHOW_STAGE_BLUEPRINTS,type RoadshowStageId} from '@/lib/slide-deck-forger';
import {QualitySlidePreview} from './QualityStudio';
import styles from './ReportStoryboard.module.css';
import {useContentReveal,useKeyedListMotion} from '../motion/useWorkspaceMotion';

export type JuryRubricDimensionId =
  | 'topic_framing'
  | 'sampling_and_qc'
  | 'modeling_and_depth'
  | 'action_and_pilot'
  | 'formatting_and_compliance';

export type RoadshowSlideRubricMapping = {
  readonly slideNumber: number;
  readonly stageId: RoadshowStageId;
  readonly stageLabel: string;
  readonly dimensionId: JuryRubricDimensionId;
  readonly dimensionLabel: string;
  readonly dimensionWeight: number;
  readonly slideWeight: number;
  readonly scoringFocus: string;
};

export const ROADSHOW_JURY_DIMENSIONS = [
  { id: 'topic_framing' as const, label: '选题价值与问题界定', weight: 15, slideRange: '第 01–02 页' },
  { id: 'sampling_and_qc' as const, label: '方案设计与抽样质控', weight: 20, slideRange: '第 03–04 页' },
  { id: 'modeling_and_depth' as const, label: '统计建模与实证深度', weight: 30, slideRange: '第 05–07 页' },
  { id: 'action_and_pilot' as const, label: '对策落地与试行验证', weight: 20, slideRange: '第 08–09 页' },
  { id: 'formatting_and_compliance' as const, label: '学术排版与双卷合规', weight: 15, slideRange: '第 10 页及全稿规范' },
] as const;

export const ROADSHOW_GOLDEN_600S_SECONDS = [35, 50, 65, 55, 85, 65, 60, 75, 65, 45] as const;

type DefenseRehearsalModuleType = typeof import('@/lib/defense-rehearsal-simulator');
let rehearsalModulePromise: Promise<DefenseRehearsalModuleType> | null = null;
function loadDefenseRehearsalModule(): Promise<DefenseRehearsalModuleType> {
  if (!rehearsalModulePromise) {
    rehearsalModulePromise = import('@/lib/defense-rehearsal-simulator');
  }
  return rehearsalModulePromise;
}

type ConsistencyLedgerModuleType = typeof import('@/lib/cross-chapter-consistency-ledger');
let consistencyModulePromise: Promise<ConsistencyLedgerModuleType> | null = null;
function loadConsistencyLedgerModule(): Promise<ConsistencyLedgerModuleType> {
  if (!consistencyModulePromise) {
    consistencyModulePromise = import('@/lib/cross-chapter-consistency-ledger');
  }
  return consistencyModulePromise;
}

export const ROADSHOW_SLIDE_RUBRIC_MAPPINGS: readonly RoadshowSlideRubricMapping[] = [
  {
    slideNumber: 1,
    stageId: 'cover_proposition',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[0].stageLabel,
    dimensionId: 'topic_framing',
    dimensionLabel: '选题价值与问题界定',
    dimensionWeight: 15,
    slideWeight: 7,
    scoringFocus: '双段式标题凝练度、具体决策服务对象与不可替代一手实证增量',
  },
  {
    slideNumber: 2,
    stageId: 'decision_tension',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[1].stageLabel,
    dimensionId: 'topic_framing',
    dimensionLabel: '选题价值与问题界定',
    dimensionWeight: 15,
    slideWeight: 8,
    scoringFocus: '宏观现实痛点向微观调查问题收敛，前哨访谈向正式问卷构念映射',
  },
  {
    slideNumber: 3,
    stageId: 'sampling_and_cleaning',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[2].stageLabel,
    dimensionId: 'sampling_and_qc',
    dimensionLabel: '方案设计与抽样质控',
    dimensionWeight: 20,
    slideWeight: 11,
    scoringFocus: '多阶段抽样框界定、设计效应校准、四阶清洗漏斗与游程随机性核验',
  },
  {
    slideNumber: 4,
    stageId: 'reliability_and_cmb',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[3].stageLabel,
    dimensionId: 'sampling_and_qc',
    dimensionLabel: '方案设计与抽样质控',
    dimensionWeight: 20,
    slideWeight: 9,
    scoringFocus: '潜变量内部一致性、收敛与区分效度检验及共同方法偏差控制',
  },
  {
    slideNumber: 5,
    stageId: 'attribution_and_model_pk',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[4].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionLabel: '统计建模与实证深度',
    dimensionWeight: 30,
    slideWeight: 12,
    scoringFocus: '稳健标准误回归估计、机制传导路径检验与多模型交叉印证',
  },
  {
    slideNumber: 6,
    stageId: 'heterogeneity_segments',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[5].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionLabel: '统计建模与实证深度',
    dimensionWeight: 30,
    slideWeight: 10,
    scoringFocus: '分群信息准则或轮廓优选、具名客群画像及未入模外生变量独立核验',
  },
  {
    slideNumber: 7,
    stageId: 'ipa_kano_priority',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[6].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionLabel: '统计建模与实证深度',
    dimensionWeight: 30,
    slideWeight: 8,
    scoringFocus: '衍生重要度绩效象限、需求属性定级及非显著项不强配资源纪律',
  },
  {
    slideNumber: 8,
    stageId: 'four_element_action_matrix',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[7].stageLabel,
    dimensionId: 'action_and_pilot',
    dimensionLabel: '对策落地与试行验证',
    dimensionWeight: 20,
    slideWeight: 11,
    scoringFocus: '执行主体、分群靶向动作、量化成本测算与预期边际改善四要素对位',
  },
  {
    slideNumber: 9,
    stageId: 'pilot_and_stop_loss',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[8].stageLabel,
    dimensionId: 'action_and_pilot',
    dimensionLabel: '对策落地与试行验证',
    dimensionWeight: 20,
    slideWeight: 9,
    scoringFocus: '小范围平行对照试行方案、投入产出比情景测算与量化止损回调红线',
  },
  {
    slideNumber: 10,
    stageId: 'inference_boundaries',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[9].stageLabel,
    dimensionId: 'formatting_and_compliance',
    dimensionLabel: '学术排版与双卷合规',
    dimensionWeight: 15,
    slideWeight: 15,
    scoringFocus: '横截面推论边界坦诚披露、图表规范、双盲脱敏与问辩防守严密性',
  },
] as const;

export function resolveSlideJuryRubricMapping(
  slide: Pick<Slide, 'title' | 'layout'>,
  slideIndex: number,
  totalSlides: number,
): RoadshowSlideRubricMapping {
  if (totalSlides === ROADSHOW_SLIDE_COUNT && slideIndex >= 0 && slideIndex < ROADSHOW_SLIDE_RUBRIC_MAPPINGS.length) {
    return ROADSHOW_SLIDE_RUBRIC_MAPPINGS[slideIndex];
  }
  const title = slide.title ?? '';
  let bestIdx = -1;
  let bestHits = 0;
  for (let i = 0; i < ROADSHOW_STAGE_BLUEPRINTS.length; i += 1) {
    const bp = ROADSHOW_STAGE_BLUEPRINTS[i];
    const hits = bp.sectionKeywords.filter((kw) => title.includes(kw)).length;
    if (hits > bestHits) {
      bestHits = hits;
      bestIdx = i;
    }
  }
  if (bestIdx >= 0) {
    return ROADSHOW_SLIDE_RUBRIC_MAPPINGS[bestIdx];
  }
  if (slide.layout === 'cover' || slideIndex === 0) {
    return ROADSHOW_SLIDE_RUBRIC_MAPPINGS[0];
  }
  const clampedIdx = Math.min(
    ROADSHOW_SLIDE_RUBRIC_MAPPINGS.length - 1,
    Math.max(0, Math.floor((slideIndex / Math.max(1, totalSlides)) * ROADSHOW_SLIDE_RUBRIC_MAPPINGS.length)),
  );
  return ROADSHOW_SLIDE_RUBRIC_MAPPINGS[clampedIdx];
}

function renderSlidePreviewEmphasis(text:string):ReactNode{
  if(!text)return text;
  const spans=splitInlineBold(text);
  if(!spans.some(s=>s.bold))return text;
  return spans.map((span,idx)=>span.bold?<strong key={idx} data-scan-anchor="true">{span.text}</strong>:span.text);
}

export function ReportLinkNotice({content,slide}:{content:EditorContent;slide:Slide}){
  const signature=useMemo(
    ()=>JSON.stringify({report:content.report,quality:content.quality,figures:content.figures,visualStyle:content.visualStyle,slide}),
    [content.report,content.quality,content.figures,content.visualStyle,slide],
  );
  const [result,setResult]=useState<{signature:string;state:LinkState}|null>(null);
  useEffect(()=>{let live=true;reportLinkState(content,slide).then(state=>{if(live)setResult({signature,state});}).catch(()=>{if(live)setResult(null);});return()=>{live=false;};},[content,slide,signature]);
  if(!slide.reportLink)return null;
  const state=result?.signature===signature?result.state:null;
  return <p role="status" aria-live="polite" className={styles.linkNotice} data-warning={state!=='current'}>{state?LINK_LABELS[state]:'正在核对报告关联状态…'}。关联记录只检查编辑变化，不判断事实真假；不会自动覆盖报告或演示文稿。</p>;
}

const blockLabels={paragraph:'段落',callout:'重点说明',citation:'引用',chart:'图表',table:'表格',formula:'公式'};
function visualCount(content:EditorContent,sources:StorySourceSelection[]){
  return sources.reduce((count,ref)=>count+ref.blockIds.filter(id=>content.report.find(s=>s.id===ref.sectionId)?.blocks?.some(b=>b.id===id&&['chart','table'].includes(b.kind))).length,0);
}
function SourcePicker({content,card,onChange}:{content:EditorContent;card:StoryCard;onChange:(sources:StorySourceSelection[])=>void}){
  const [query,setQuery]=useState('');
  const sources=card.sources??[],count=visualCount(content,sources),needle=query.trim().toLocaleLowerCase();
  function toggleSection(sectionId:string,checked:boolean){onChange(checked?[...sources,{sectionId,blockIds:[]}]:sources.filter(s=>s.sectionId!==sectionId));}
  function toggleBlock(sectionId:string,blockId:string,checked:boolean){onChange(sources.map(s=>s.sectionId===sectionId?{...s,blockIds:checked?[...s.blockIds,blockId]:s.blockIds.filter(id=>id!==blockId)}:s));}
  return <section className={styles.sourcePicker} aria-label="本页多来源选择">
    <div className={styles.selectionHeading}><strong>组合本页证据</strong><span>{sources.length} / 12 个来源 <b>{count} / 2 幅图表</b></span></div>
    <p className={styles.selectionHelp}>复用报告中的图表及其数据版本。段落可加入摘要，章节也可仅作为背景来源。</p>
    <label className={styles.sourceSearch}><span>查找章节</span><input aria-label="查找来源章节" value={query} onChange={e=>setQuery(e.target.value)} placeholder="输入章节标题"/></label>
    <div className={styles.chapterChoices} aria-label="来源章节">
      {content.report.filter(s=>!needle||s.title.toLocaleLowerCase().includes(needle)).map(s=>{
        const checked=sources.some(ref=>ref.sectionId===s.id);
        return <label key={s.id}><input type="checkbox" aria-label={`纳入章节“${s.title||'未命名章节'}”作为本页来源`} checked={checked} disabled={s.id===card.sectionId||(!checked&&sources.length>=12)} onChange={e=>toggleSection(s.id,e.target.checked)}/><span>{s.title||'未命名章节'}{s.id===card.sectionId&&<small>主讲章节</small>}</span></label>;
      })}
    </div>
    <div className={styles.selectedSources}>
      {sources.map(ref=>{const section=content.report.find(s=>s.id===ref.sectionId);return <details key={ref.sectionId} open>
        <summary>{section?.title||'来源章节已移除'}<span>{ref.blockIds.length} 个内容块</span></summary>
        {ref.sectionId!==card.sectionId&&<button type="button" className={styles.clearSelection} aria-label={`移除来源章节“${section?.title||'失效来源'}”`} onClick={()=>toggleSection(ref.sectionId,false)}>移除此来源</button>}
        {!section?<p className={styles.selectionHelp}>请移除失效来源后重新选择。</p>:<>
          <div className={styles.blockChoices}>{section.blocks?.filter(b=>b.kind!=='formula').map(block=>{
            const checked=ref.blockIds.includes(block.id),visual=['chart','table'].includes(block.kind);
            const blockTitle=block.text||content.figures?.find(f=>f.id===block.figureId)?.title||'未命名内容块';
            return <label key={block.id} data-selected={checked}><input type="checkbox" aria-label={`选用“${section.title||'未命名章节'}”中的${blockLabels[block.kind]} ${blockTitle.slice(0, 40)}`} checked={checked} disabled={!checked&&visual&&count>=2} onChange={e=>toggleBlock(section.id,block.id,e.target.checked)}/><span><small>{blockLabels[block.kind]}{block.figureId?' · 共享图形':''}</small><span className={styles.blockText}>{blockTitle}</span></span></label>;
          })}</div>
          {!section.blocks?.some(b=>b.kind!=='formula')&&<p className={styles.selectionHelp}>此章以正文作为背景。可先在报告中添加图表或内容块，再回到这里选择。</p>}
          {!!ref.blockIds.length&&<button type="button" className={styles.clearSelection} aria-label={`清空“${section.title||'未命名章节'}”已选内容块`} onClick={()=>onChange(sources.map(s=>s.sectionId===ref.sectionId?{...s,blockIds:[]}:s))}>清空本章内容块</button>}
        </>}
      </details>;})}
    </div>
    <p className={styles.selectionHelp}>一页保留最多两幅图表。预览若提示拥挤，请改为单图或拆页；应用后仍可自由调整对象。</p>
  </section>;
}

type StoryboardPreviewState={
  kind:'cards'|'roadshow'|'defense';
  signature:string;
  base:string;
  slides:Slide[];
  visibleSlides:Slide[];
  heading:string;
  effectiveMode:'append'|'replace';
  contentVersion?:3;
};

export default function ReportStoryboard({content,disabled,onApply,onClose}:{content:EditorContent;disabled:boolean;onApply:(slides:Slide[],base:string,contentVersion?:3)=>boolean;onClose:()=>void}){
  const [cards,setCards]=useState<StoryCard[]>(()=>[blankStoryCard(content.report[0].id)]);
  const [mode,setMode]=useState<'append'|'replace'>('append'),[selected,setSelected]=useState(0),[minutes,setMinutes]=useState(10);
  const [preview,setPreview]=useState<StoryboardPreviewState|null>(null),[confirmed,setConfirmed]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [rehearsalMod,setRehearsalMod]=useState<DefenseRehearsalModuleType|null>(null);
  const [rehearsalLoading,setRehearsalLoading]=useState(false);
  const [consistencyMod,setConsistencyMod]=useState<ConsistencyLedgerModuleType|null>(null);
  const [consistencyLoading,setConsistencyLoading]=useState(false);
  const alive=useRef(true),operation=useRef(false),sourceDrafts=useRef(new Map<string,StorySourceSelection[]>());
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const pacingCheck=useMemo<{slideTimings:DefenseSlideTiming[];pacingSummary:DefensePacingSummary}|null>(()=>{
    if(!rehearsalMod)return null;
    if(preview&&preview.visibleSlides.length>0){
      return rehearsalMod.evaluateDeckPacing(preview.visibleSlides);
    }
    if(content.slides.length>=ROADSHOW_SLIDE_COUNT){
      return rehearsalMod.evaluateDeckPacing(content.slides);
    }
    const built=rehearsalMod.buildDefenseRehearsalPack(content);
    return {slideTimings:built.slideTimings,pacingSummary:built.pacingSummary};
  },[rehearsalMod,preview,content]);
  const consistencyCheck=useMemo<StoryboardConsistencySummary|null>(()=>{
    if(!consistencyMod)return null;
    const slidesOverride=preview&&preview.visibleSlides.length>0?preview.visibleSlides:undefined;
    return consistencyMod.auditStoryboardSlideConsistency(content,slidesOverride);
  },[consistencyMod,preview,content]);
  async function activatePacingCheck(){
    if(rehearsalLoading||rehearsalMod)return;
    setRehearsalLoading(true);setError('');
    try{
      const loaded=await loadDefenseRehearsalModule();
      if(alive.current)setRehearsalMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setRehearsalLoading(false);
    }
  }
  async function activateConsistencyCheck(){
    if(consistencyLoading||consistencyMod)return;
    setConsistencyLoading(true);setError('');
    try{
      const loaded=await loadConsistencyLedgerModule();
      if(alive.current)setConsistencyMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setConsistencyLoading(false);
    }
  }
  const card=cards[selected],source=content.report.find(s=>s.id===card.sectionId),multi=Boolean(card.sources);
  const base=JSON.stringify(content);
  const cardsSignature=JSON.stringify({kind:'cards',base,cards,mode});
  const roadshowSignature=JSON.stringify({kind:'roadshow',base,mode});
  const defenseSignature=JSON.stringify({kind:'defense',base});
  const expectedSignature=preview?.kind==='roadshow'?roadshowSignature:preview?.kind==='defense'?defenseSignature:cardsSignature;
  const current=Boolean(preview&&preview.signature===expectedSignature);
  function change(next:StoryCard[]){setCards(next);setConfirmed(false);setError('');}
  function patch(p:Partial<StoryCard>){change(cards.map((c,i)=>i===selected?{...c,...p}:c));}
  function selectMain(sectionId:string){try{const sources=card.sources?selectMainSources(card.sources,sectionId):undefined;patch({sectionId,excerpt:'',locator:'',...(sources?{sources}:{})});}catch(e){setError((e as Error).message);}}
  function sourceMode(combine:boolean){if(combine===Boolean(card.sources))return;const next={...card};if(combine){const previous=sourceDrafts.current.get(card.id);next.sources=previous?.[0]?.sectionId===card.sectionId?structuredClone(previous):[{sectionId:card.sectionId,blockIds:[]}];}else{sourceDrafts.current.set(card.id,structuredClone(card.sources!));delete next.sources;}change(cards.map((c,i)=>i===selected?next:c));}
  function move(delta:number){const to=selected+delta;if(to<0||to>=cards.length)return;const next=[...cards];[next[selected],next[to]]=[next[to],next[selected]];change(next);setSelected(to);}
  async function prepare(){
    if(operation.current||disabled)return;operation.current=true;setBusy(true);setError('');setConfirmed(false);
    const normalizedCards=cards.some(c=>c.excerpt.includes('$'))?cards.map(c=>c.excerpt.includes('$')?{...c,excerpt:formatSlideInlineMath(c.excerpt)}:c):cards;
    if(normalizedCards!==cards)setCards(normalizedCards);
    const nextSig=JSON.stringify({kind:'cards',base,cards:normalizedCards,mode});
    try{
      const slides=await buildStoryboard(content,normalizedCards,mode);
      const visibleSlides=slides.slice(mode==='append'?content.slides.length:0);
      if(alive.current)setPreview({kind:'cards',signature:nextSig,base,slides,visibleSlides,heading:`${mode==='append'?'追加':'替换为'} ${normalizedCards.length} 页`,effectiveMode:mode,...(normalizedCards.some(c=>c.sources)?{contentVersion:3 as const}:{})});
    }
    catch(e){if(alive.current)setError((e as Error).message);}finally{operation.current=false;if(alive.current)setBusy(false);}
  }
  function prepareRoadshowDraft(){
    if(operation.current||disabled)return;
    setError('');setConfirmed(false);
    if(mode==='append'&&content.slides.length+ROADSHOW_SLIDE_COUNT>EDITOR_LIMITS.slides){
      setPreview(null);
      setError(`当前演示文稿已有 ${content.slides.length} 页，追加 ${ROADSHOW_SLIDE_COUNT} 页标准路演草案将超过 ${EDITOR_LIMITS.slides} 页上限；请切换为替换现有全部幻灯片或先精简页面。`);
      return;
    }
    let idPrefix='roadshow',attempt=2;
    const usedIds=new Set(mode==='append'?content.slides.map(s=>s.id):[]);
    while([...usedIds].some(id=>id.startsWith(`${idPrefix}-`))){idPrefix=`roadshow${attempt++}`;}
    try{
      const forged=forgeNationalAwardRoadshowSlides(content,{idPrefix});
      const slides=mode==='append'?[...structuredClone(content.slides),...forged]:forged;
      setPreview({
        kind:'roadshow',
        signature:roadshowSignature,
        base,
        slides,
        visibleSlides:forged,
        heading:`${mode==='append'?'追加':'替换为'} ${forged.length} 页标准路演草案`,
        effectiveMode:mode,
      });
    }catch(e){setError((e as Error).message);}
  }
  function prepareDefenseNotesEnrichment(){
    if(operation.current||disabled)return;
    setError('');setConfirmed(false);
    try{
      const enriched=enrichDeckDefenseNotes(content,{preserveExistingNotes:true});
      setPreview({
        kind:'defense',
        signature:defenseSignature,
        base,
        slides:enriched,
        visibleSlides:enriched,
        heading:`更新现有 ${enriched.length} 页讲稿防守备注`,
        effectiveMode:'replace',
      });
    }catch(e){setError((e as Error).message);}
  }
  const total=cards.reduce((sum,c)=>sum+(Number.isFinite(c.seconds)?c.seconds:0),0);
  const directoryMotion=useKeyedListMotion<HTMLElement>({ids:cards.map(c=>c.id),activeId:card.id});
  const previewReveal=useContentReveal<HTMLDivElement>({token:preview?.signature??null});
  const sourceReveal=useContentReveal<HTMLElement>({token:card.sectionId});
  const applyMode=preview?.effectiveMode??mode;
  return <section className={styles.board} aria-label="报告分镜工作台">
    <header><div><span className={styles.kicker}>报告依据 · 逐页重组</span><h3>组织一页要讲清的内容</h3><p>从报告中选择原文与图表，保留各自来源。页序、讲法和对象位置由你决定。</p></div><button type="button" onClick={onClose} disabled={busy}>收起分镜</button></header>
    <div className={styles.topbar}><label>写入方式<select aria-label="分镜写入方式" value={mode} disabled={disabled||busy} onChange={e=>{setMode(e.target.value as 'append'|'replace');setConfirmed(false);}}><option value="append">追加，保留现有 {content.slides.length} 页</option><option value="replace">替换现有全部幻灯片</option></select></label><label>排练目标（分钟）<input aria-label="排练目标时长（分钟）" type="number" min={1} max={60} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/></label><span role="status" aria-live="polite">{cards.length} 张分镜 · 预计 {Math.floor(total/60)} 分 {total%60} 秒{Number.isFinite(minutes)&&total>minutes*60?'，超过排练目标':''}</span></div>
    <div className={styles.notice} role="region" aria-label="第十七届国赛100分制10页路演采分权重对照">
      <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px'}}>
        <strong style={{color:'var(--wb-text)',fontSize:'13px'}}>第十七届国赛 100 分制五维评审与 10 页路演采分权重映射</strong>
        <span style={{fontSize:'12px'}}>总分 100 分 = 15 + 20 + 30 + 20 + 15</span>
      </div>
      <div style={{display:'flex',flexWrap:'wrap',gap:'6px 10px',marginTop:'8px'}}>
        {ROADSHOW_JURY_DIMENSIONS.map(dim=>(
          <span key={dim.id} style={{fontSize:'12px',padding:'3px 8px',borderRadius:'6px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',color:'var(--wb-text)'}}>
            {dim.label} <b>{dim.weight} 分</b>（{dim.slideRange}）
          </span>
        ))}
      </div>
    </div>
    <div className={styles.notice} role="region" aria-label="10页600秒路演配速核验条" data-testid="storyboard-600s-pacing-strip" style={{marginTop:'8px'}}>
      <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px'}}>
        <div>
          <strong style={{color:'var(--wb-text)',fontSize:'13px'}}>总决赛 10 页 600 秒路演配速核验条</strong>
          <span style={{marginLeft:'10px',fontSize:'12px',color:pacingCheck&&!pacingCheck.pacingSummary.pacingReady?'var(--wb-risk)':'var(--wb-muted)'}}>
            {pacingCheck
              ? `${pacingCheck.pacingSummary.pacingReady?'配速合规（零超速/零偏疏）':'含配速预警页'} · 总计 ${pacingCheck.pacingSummary.totalAllocatedSeconds} 秒 · 均速 ${pacingCheck.pacingSummary.overallCpm} 字/分钟`
              : '标准 10 分钟（600 秒）黄金配速 · 舒适语速 210–240 字/分钟（超速 > 260 或偏疏 < 150 自动预警）'}
          </span>
        </div>
        {!pacingCheck&&(
          <button type="button" disabled={disabled||busy||rehearsalLoading} onClick={()=>void activatePacingCheck()}>
            {rehearsalLoading?'正在核算逐页配速…':'核验 10 页 600 秒配速'}
          </button>
        )}
      </div>
      {pacingCheck?(
        <div style={{display:'grid',gap:'8px',marginTop:'8px'}}>
          <p style={{margin:0,fontSize:'12px',color:'var(--wb-text)'}}>{pacingCheck.pacingSummary.headline}</p>
          <div aria-label="10页逐页配速明细" style={{display:'flex',flexWrap:'wrap',gap:'6px 8px'}}>
            {pacingCheck.slideTimings.map(item=>(
              <span
                key={item.slideIndex}
                data-pacing-status={item.pacingStatus}
                title={item.coachingTip}
                style={{
                  fontSize:'11px',
                  padding:'3px 8px',
                  borderRadius:'6px',
                  border:`1px solid ${item.pacingStatus==='optimal'?'var(--wb-line)':'var(--wb-risk)'}`,
                  background:'var(--wb-solid)',
                  color:item.pacingStatus==='optimal'?'var(--wb-text)':'var(--wb-risk)',
                  fontVariantNumeric:'tabular-nums',
                }}
              >
                第 {String(item.slideIndex).padStart(2,'0')} 页 · {item.allocatedSeconds}秒 · {item.estimatedCpm}字/分 · {item.statusLabel}
              </span>
            ))}
          </div>
        </div>
      ):(
        <div aria-label="600秒黄金分配静态概览" style={{display:'flex',flexWrap:'wrap',gap:'6px 8px',marginTop:'8px',fontSize:'11px',color:'var(--wb-muted)',fontVariantNumeric:'tabular-nums'}}>
          {ROADSHOW_GOLDEN_600S_SECONDS.map((sec,idx)=>(
            <span key={idx} style={{padding:'2px 7px',borderRadius:'5px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)'}}>
              第 {String(idx+1).padStart(2,'0')} 页 {sec} 秒
            </span>
          ))}
        </div>
      )}
    </div>
    <div className={styles.notice} role="region" aria-label="10页路演与正本统计口径一致性对账条" data-testid="storyboard-consistency-strip" style={{marginTop:'8px'}}>
      <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px'}}>
        <div>
          <strong style={{color:'var(--wb-text)',fontSize:'13px'}}>10 页路演与正本跨章统计口径实时对账条</strong>
          <span style={{marginLeft:'10px',fontSize:'12px',color:consistencyCheck&&!consistencyCheck.passed?'var(--wb-risk)':'var(--wb-muted)'}}>
            {consistencyCheck
              ? `${consistencyCheck.badgeLabel} · 5 类载体 · ${consistencyCheck.checkedMetricCount} 项核心统计指标`
              : "按需交叉核对 10 页路演稿与报告摘要、正本章节的样本分母链及 Cronbach's α、KMO、调整 R² 零漂移"}
          </span>
        </div>
        {!consistencyCheck&&(
          <button type="button" disabled={disabled||busy||consistencyLoading} onClick={()=>void activateConsistencyCheck()}>
            {consistencyLoading?'正在核对跨章统计口径…':'核对路演与正本统计口径'}
          </button>
        )}
      </div>
      {consistencyCheck&&(
        <div style={{display:'grid',gap:'8px',marginTop:'8px'}}>
          <p style={{margin:0,fontSize:'12px',color:consistencyCheck.passed?'var(--wb-text)':'var(--wb-risk)'}}>{consistencyCheck.summaryText}</p>
          <div aria-label="跨载体关键统计锚点速览" style={{display:'flex',flexWrap:'wrap',gap:'6px 8px'}}>
            {consistencyCheck.ledger.metricRows.map(row=>(
              <span
                key={row.id}
                data-metric-id={row.id}
                data-metric-passed={String(row.passed)}
                style={{
                  fontSize:'11px',
                  padding:'3px 8px',
                  borderRadius:'6px',
                  border:`1px solid ${row.passed?'var(--wb-line)':'var(--wb-risk)'}`,
                  background:'var(--wb-solid)',
                  color:row.passed?'var(--wb-text)':'var(--wb-risk)',
                  fontVariantNumeric:'tabular-nums',
                }}
              >
                {row.label}：{row.canonicalValue} · {row.passed?'一致':'冲突'}
              </span>
            ))}
          </div>
          {consistencyCheck.ledger.conflicts.length>0&&(
            <div role="alert" aria-label="跨章口径冲突明细" style={{display:'grid',gap:'4px',padding:'8px 10px',borderRadius:'6px',border:'1px solid var(--wb-risk)',background:'var(--wb-solid)',fontSize:'12px',color:'var(--wb-risk)'}}>
              {consistencyCheck.ledger.conflicts.map((conflict,idx)=>(
                <div key={`${conflict.metricId}-${idx}`}>
                  <strong>{conflict.metricLabel}（{conflict.conflictingLocation}）：</strong>
                  {conflict.detail} 建议修复：{conflict.suggestedFix}。
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
    <div className={styles.grid}><nav ref={directoryMotion} aria-label="分镜顺序"><span className={styles.motionMarker} data-motion-marker aria-hidden="true"/>{cards.map((c,i)=><button type="button" key={c.id} data-motion-id={c.id} aria-label={`第 ${i+1} 页分镜 ${c.title||'尚未填写标题'}（${STORY_JOBS[c.job]}，${c.seconds} 秒）`} aria-current={selected===i?'step':undefined} onClick={()=>setSelected(i)}><b>{String(i+1).padStart(2,'0')}</b><span>{c.title||'尚未填写标题'}<small>{STORY_JOBS[c.job]} · {c.seconds} 秒</small></span></button>)}<button type="button" disabled={disabled||busy||cards.length>=40} onClick={()=>{change([...cards,blankStoryCard(source?.id||content.report[0].id)]);setSelected(cards.length);}}>添加一页分镜</button></nav>
    <fieldset disabled={disabled||busy} className={styles.fields}><legend>第 {selected+1} 页</legend><div className={styles.actions}><button type="button" aria-label={`将第 ${selected+1} 页分镜上移`} disabled={selected===0} onClick={()=>move(-1)}>分镜上移</button><button type="button" aria-label={`将第 ${selected+1} 页分镜下移`} disabled={selected===cards.length-1} onClick={()=>move(1)}>分镜下移</button><button type="button" aria-label={`移除第 ${selected+1} 页分镜`} disabled={cards.length===1} onClick={()=>{change(cards.filter((_,i)=>i!==selected));setSelected(Math.max(0,selected-1));}}>移除此分镜</button></div>
      <div className={styles.sourceModes} role="group" aria-label="分镜来源方式"><button type="button" aria-pressed={!multi} onClick={()=>sourceMode(false)}>单章讲述</button><button type="button" aria-pressed={multi} onClick={()=>sourceMode(true)}>多证据组合</button></div>
      <label>主讲章节<select aria-label="本页主讲章节" value={card.sectionId} onChange={e=>selectMain(e.target.value)}>{!source&&<option value={card.sectionId}>原章节已移除</option>}{content.report.map(s=><option value={s.id} key={s.id} disabled={Boolean(card.sources&&card.sources.length>=12&&!card.sources.some(ref=>ref.sectionId===s.id))}>{s.title||'未命名章节'}</option>)}</select></label>
      {multi&&<SourcePicker key={card.id} content={content} card={card} onChange={sources=>patch({sources})}/>}
      <div className={styles.pair}><label>本页任务<select aria-label="本页任务" value={card.job} onChange={e=>patch({job:e.target.value as StoryCard['job']})}>{Object.entries(STORY_JOBS).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label><label>内容类别<select aria-label="本页内容类别" value={card.classification} onChange={e=>patch({classification:e.target.value as StoryCard['classification']})}>{Object.entries(STORY_CLASSES).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select></label></div>
      <label>页面标题 / 本页判断<input aria-label="页面标题与本页判断" value={card.title} maxLength={120} placeholder="根据材料填写，不自动生成结论" onChange={e=>patch({title:e.target.value})}/></label>
      <label>报告原文节选<textarea aria-label="报告原文节选" value={card.excerpt} rows={4} maxLength={400} placeholder="从右侧原文复制一段完整表述，最多 400 字" onChange={e=>patch({excerpt:e.target.value})}/></label>
      {source&&!card.excerpt&&<button type="button" className={styles.clearSelection} onClick={()=>patch({excerpt:defaultSlideExcerptForSection(source,content,360)})}>一键填入本节推荐节选</button>}
      <label>适用边界<textarea aria-label="本页证据适用边界" value={card.limitation} rows={2} maxLength={220} placeholder="适用人群、时间、分母与不能推出什么" onChange={e=>patch({limitation:e.target.value})}/></label>
      <label>意义或下一步<textarea aria-label="证据意义或下一步行动" value={card.implication} rows={2} maxLength={220} placeholder="这条证据影响什么判断或行动？" onChange={e=>patch({implication:e.target.value})}/></label>
      <div className={styles.pair}><label>版本 / 页表定位<input aria-label="版本与页表定位" value={card.locator} maxLength={160} placeholder="第 3 版修订稿，第三章表 2（自行核对）" onChange={e=>patch({locator:e.target.value})}/></label><label>预计讲述（秒）<input aria-label="本页预计讲述秒数" type="number" min={10} max={300} value={card.seconds} onChange={e=>patch({seconds:Number(e.target.value)})}/></label></div>
    </fieldset><aside ref={sourceReveal} className={styles.source}><span className={styles.kicker}>当前章节原文 · 不截断</span><h4>{source?.title||'请重新选择章节'}</h4><div style={{whiteSpace:'pre-wrap'}}>{source?formatSlideInlineMath(sectionProseText(source)):''}</div><h4>来源与说明</h4><div>{source?.source||'本章尚未填写来源，不能据此判定已核验。'}</div><p>来源全文会保留在新页面的讲稿备注中。草稿导出含备注，匿名提交前须另行审查，不能直接视为提交版。</p></aside></div>
    <footer>
      <button type="button" disabled={disabled||busy} onClick={()=>void prepare()}>{busy?'正在核对…':'检查并预览分镜'}</button>
      <button type="button" disabled={disabled||busy} onClick={prepareRoadshowDraft}>生成 10 页标准路演草案预览</button>
      <button type="button" disabled={disabled||busy} onClick={prepareDefenseNotesEnrichment}>补齐现有幻灯片防守备注预览</button>
      <span>按所选原文或章节结构组装预览，须人工逐页核对确认后方可写入，不依赖外部服务。</span>
    </footer>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    {preview&&<div className={styles.preview} aria-label="分镜写入预览">{!current?<p role="status" className={styles.error}>报告、页面或分镜已变化。请重新检查预览，旧预览不可写入。</p>:<>
      <h4>{preview.heading}</h4>
      <div ref={previewReveal} className={styles.previews}>{preview.visibleSlides.map((s,slideIdx)=>{
        const rubric=resolveSlideJuryRubricMapping(s,slideIdx,preview.visibleSlides.length);
        const slideTiming=pacingCheck?.slideTimings[slideIdx]??null;
        return <article key={s.id} className={s.objects?styles.composedPreview:undefined}>
          <div data-slide-rubric={rubric.dimensionId} data-slide-pacing={slideTiming?.pacingStatus} style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'6px 10px',marginBottom:'10px',padding:'6px 10px',borderRadius:'6px',border:'1px solid var(--wb-line)',background:'var(--wb-well)',fontSize:'12px'}}>
            <span>
              <strong style={{color:'var(--wb-accent)'}}>第 {String(slideIdx+1).padStart(2,'0')} 页 · {rubric.dimensionLabel}</strong>
              <span style={{marginLeft:'8px',color:'var(--wb-text)'}}>维度满分 {rubric.dimensionWeight} 分 · 本页采分权重 {rubric.slideWeight} 分{slideTiming?` · 配速 ${slideTiming.allocatedSeconds} 秒（约 ${slideTiming.estimatedCpm} 字/分 · ${slideTiming.statusLabel}）`:''}</span>
            </span>
            <span style={{color:'var(--wb-muted)'}}>评审焦点：{rubric.scoringFocus}</span>
          </div>
          {s.objects?<QualitySlidePreview slide={s} quality={content.quality} figures={content.figures} visualStyle={content.visualStyle} content={content} label={s.title}/>:<><h4>{s.title}</h4><p>{renderSlidePreviewEmphasis(s.body)}</p>{s.aside&&<blockquote>{renderSlidePreviewEmphasis(s.aside)}</blockquote>}</>}
          <details><summary>本页文字与完整来源</summary><p>{renderSlidePreviewEmphasis(s.body)}</p>{s.aside&&<p>{renderSlidePreviewEmphasis(s.aside)}</p>}<p>{s.notes}</p></details>
        </article>;
      })}</div>
      <label className={styles.confirm}><input type="checkbox" aria-label="确认已核对本页内容、适用范围与来源" checked={confirmed} disabled={disabled||busy} onChange={e=>setConfirmed(e.target.checked)}/><span>我已核对本页内容、适用范围和来源，确认{applyMode==='append'?'追加新页面并保留原有幻灯片':'替换现有全部幻灯片'}。</span></label>
      <button type="button" disabled={!confirmed||disabled||busy} onClick={()=>{if(current&&confirmed&&onApply(preview.slides,preview.base,preview.contentVersion)){setPreview(null);setConfirmed(false);}else setError('作品已变化或暂不可写入，请重新检查预览。');}}>确认{applyMode==='append'?'追加':'替换'}至演示文稿</button>
    </>}</div>}
  </section>;
}
