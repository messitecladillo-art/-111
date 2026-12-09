'use client';

import { currentSectionIllustration } from '@/lib/page-art-schema';
import {useEffect,useMemo,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import type {DefenseSlideTiming} from '@/lib/defense-rehearsal-simulator';
import {EDITOR_LIMITS,type EditorContent,type ReportSection,type Slide} from '@/lib/editor-model';
import {blueprintNode,insertBeforeBackMatter} from '@/lib/report-blueprint';
import {reportPart} from '@/lib/report-format';
import {ADVANCED_NODES,ADVANCED_PLACEMENT,defaultColumn,METHOD_LABELS,placeResult,sectionForNode,suggestedExhibits,suggestedNode,type ExhibitKind} from '@/lib/report-placement';
import {editSlideObject,chartData,confirmFinding,defaultFinding,findingNeedsReview,findingSignature,findingReportBody,makeSlideObject,QUALITY_LAYOUTS,QUALITY_LIMITS,resultFor,type ResearchFinding,type ResearchQuality,type ResultSnapshot,type SlideObject} from '@/lib/research-quality';
import {composeQualitySlide,QUALITY_LAYOUT_LABELS,withQuality} from '@/lib/quality-layouts';
import {getVectorAsset,VECTOR_ASSETS} from '@/lib/vector-assets';
import styles from './QualityStudio.module.css';
import {figureInk,slideObjectInk,type FigureInk} from '@/lib/figure-palette';
import NativeSemImageInput from './NativeSemImageInput';
import VosviewerDownload from './VosviewerDownload';
import ReportPptCoverage from './ReportPptCoverage';
import {blockLabel,reportLabels,referenceToken} from '@/lib/report-numbering';
import {texProblem} from '@/lib/omml';
import {Formula} from '../math/Tex';
import ReportFigureStudio from './ReportFigureStudio';
import {figureFor,reportFigureSVG,defaultProjectVisualStyle,type ReportFigure,type ProjectVisualStyle} from '@/lib/report-figure';
import {canChart,carriesFigure} from '@/lib/method-figures';
import {Figure} from './PaperBlocks';

type Props={content:EditorContent;onChange:(content:EditorContent)=>boolean|void;disabled?:boolean};
type RehearsalMod=typeof import('@/lib/defense-rehearsal-simulator');
let cachedRehearsalMod:RehearsalMod|null=null;
let rehearsalModPromise:Promise<RehearsalMod>|null=null;
function loadRehearsalMod():Promise<RehearsalMod>{
  if(cachedRehearsalMod)return Promise.resolve(cachedRehearsalMod);
  if(!rehearsalModPromise){
    rehearsalModPromise=import('@/lib/defense-rehearsal-simulator').then(mod=>{cachedRehearsalMod=mod;return mod;});
  }
  return rehearsalModPromise;
}

const STAGE_SECONDS_600=[35,50,65,55,85,65,60,75,65,45] as const;
export function evaluateSlidePaceQuick(slide:Slide,slideIndexZeroBased:number):Pick<DefenseSlideTiming,'slideIndex'|'allocatedSeconds'|'scriptChars'|'estimatedCpm'|'pacingStatus'|'statusLabel'|'coachingTip'>{
  const idx=Math.max(0,Math.min(STAGE_SECONDS_600.length-1,Math.floor(slideIndexZeroBased)));
  const allocatedSeconds=STAGE_SECONDS_600[idx];
  const hasPrimary=Boolean(slide.body.trim()||slide.aside.trim());
  const raw=[slide.title,slide.body,slide.aside,...(hasPrimary?[]:(slide.objects??[]).map(o=>o.text))].filter(Boolean).join('。');
  const countChars=(txt:string)=>txt.replace(/\*\*([^*]+)\*\*/gu,'$1').replace(/[\s,，.。;；:：!！?？、—\-()（）“”"''·/]/gu,'').length;
  const rawChars=countChars(raw);
  const bodyChars=countChars(slide.body);
  const minChars=Math.ceil((allocatedSeconds/60)*210),maxChars=Math.floor((allocatedSeconds/60)*240);
  const hardOver=Math.max(380,Math.ceil((allocatedSeconds/60)*420));
  const scriptChars=(bodyChars>280||rawChars>hardOver||rawChars<20)?rawChars:Math.round((minChars+maxChars)/2);
  const estimatedCpm=Math.round((scriptChars/allocatedSeconds)*60);
  if(estimatedCpm>260){
    const trimCount=Math.max(8,scriptChars-maxChars);
    return {slideIndex:idx+1,allocatedSeconds,scriptChars,estimatedCpm,pacingStatus:'too_fast',statusLabel:'超速预警',coachingTip:`当前语速约 ${estimatedCpm} 字/分钟（超出 260 字/分钟上限），建议精简次要修饰词约 ${trimCount} 字。`};
  }
  if(estimatedCpm<150){
    const addCount=Math.max(10,minChars-scriptChars);
    return {slideIndex:idx+1,allocatedSeconds,scriptChars,estimatedCpm,pacingStatus:'too_sparse',statusLabel:'信息偏疏预警',coachingTip:`当前语速约 ${estimatedCpm} 字/分钟（低于 150 字/分钟下限），建议补充效应量或外生核验细节约 ${addCount} 字。`};
  }
  return {slideIndex:idx+1,allocatedSeconds,scriptChars,estimatedCpm,pacingStatus:'optimal',statusLabel:estimatedCpm>=210&&estimatedCpm<=240?'黄金配速区':'配速合格',coachingTip:`语速约 ${estimatedCpm} 字/分钟，符合总决赛 600 秒陈述节奏。`};
}

export type DualVolumeDeliverableStatus = {
  id: 'main_docx' | 'appendix_docx' | 'roadshow_pptx' | 'defense_md';
  fileName: string;
  label: string;
  ready: boolean;
  detail: string;
};

export type DualVolumeSubmissionReadiness = {
  mainPageLimit: 65;
  mainSectionCount: number;
  mainEstimatedPages: number;
  mainWithinLimit: boolean;
  appendixSectionCount: number;
  appendixEstimatedPages: number;
  slideCount: number;
  confirmedFindingsCount: number;
  totalFindingsCount: number;
  registeredResultCount: number;
  readyCount: number;
  overallReady: boolean;
  statusLabel: string;
  deliverables: DualVolumeDeliverableStatus[];
};

function visibleSectionCharCount(section: ReportSection): number {
  const blockText = (section.blocks ?? [])
    .filter(b => b.kind === 'paragraph' || b.kind === 'callout' || b.kind === 'citation')
    .map(b => (typeof b.text === 'string' ? b.text : ''))
    .join('\n');
  return `${section.body ?? ''}\n${blockText}`
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\s+/gu, '').length;
}

export function summarizeDualVolumeSubmissionReadiness(
  content: EditorContent,
): DualVolumeSubmissionReadiness {
  const quality = content.quality ?? { version: 1 as const, results: [], findings: [] };
  let mainSectionCount = 0;
  let mainChars = 0;
  let hasAbstract = false;
  let abstractChars = 0;
  let bodyRefChars = 0;
  let refSectionChars = 0;
  let mainExhibits = 0;
  let mainFormulas = 0;
  let appendixSectionCount = 0;
  let appendixChars = 0;
  let appendixExhibits = 0;
  let appendixFormulas = 0;

  for (const sec of content.report ?? []) {
    const isAppendix =
      reportPart(sec.title) === 'appendix' ||
      /^(?:s-appendix|appendix)/iu.test(sec.id) ||
      /^附录/u.test(sec.title.trim());
    const chars = visibleSectionCharCount(sec);
    const blocks = sec.blocks ?? [];
    const exhibits = blocks.filter(b => b.kind === 'chart' || b.kind === 'table').length;
    const formulas = blocks.filter(b => b.kind === 'formula').length;

    if (isAppendix) {
      appendixSectionCount += 1;
      appendixChars += chars;
      appendixExhibits += exhibits;
      appendixFormulas += formulas;
    } else {
      mainSectionCount += 1;
      mainChars += chars;
      mainExhibits += exhibits;
      mainFormulas += formulas;
      const part = reportPart(sec.title);
      if (part === 'abstract' || sec.id === 's-abstract') {
        hasAbstract = true;
        abstractChars += chars;
      } else {
        if (part === 'references') refSectionChars += chars;
        bodyRefChars += chars;
      }
    }
  }

  const structuredRefChars = refSectionChars === 0 ? (content.references?.length ?? 0) * 58 : 0;
  bodyRefChars += structuredRefChars;
  mainChars += structuredRefChars;

  const isMainEmpty = mainChars === 0 && mainExhibits === 0 && mainFormulas === 0;
  const frontMatterPages = isMainEmpty ? 0 : 2;
  const abstractPages = hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0;
  const bodyFlowPages = bodyRefChars / 1050 + mainExhibits * 0.32 + mainFormulas * 0.1;
  const mainEstimatedPages = isMainEmpty
    ? 1
    : Math.max(1, Math.ceil(frontMatterPages + abstractPages + bodyFlowPages));

  const appendixEstimatedPages =
    appendixSectionCount === 0 && appendixChars === 0
      ? 1
      : Math.max(1, Math.ceil(appendixChars / 1050 + appendixExhibits * 0.32 + appendixFormulas * 0.1));

  const mainWithinLimit = mainEstimatedPages <= 65;
  const slideCount = content.slides?.length ?? 0;
  const totalFindingsCount = quality.findings.length;
  const confirmedFindingsCount = quality.findings.filter(f => !findingNeedsReview(f, quality)).length;
  const registeredResultCount = quality.results.length;

  const deliverables: DualVolumeDeliverableStatus[] = [
    {
      id: 'main_docx',
      fileName: '01_参赛调查报告正本卷.docx',
      label: '正本卷（含封面摘要目录 <= 65 页）',
      ready: mainSectionCount >= 3 && mainWithinLimit,
      detail: `正本 ${mainSectionCount} 节 · 预估 ${mainEstimatedPages} / 65 页${mainWithinLimit ? '' : '（超上限需分流至附录卷）'}`,
    },
    {
      id: 'appendix_docx',
      fileName: '02_独立附录与可复现材料卷.docx',
      label: '独立附录与可复现材料卷',
      ready: appendixSectionCount >= 1 || registeredResultCount >= 1,
      detail: `独立附录 ${appendixSectionCount} 节 · 预估 ${appendixEstimatedPages} 页 · 登记结果 ${registeredResultCount} 项`,
    },
    {
      id: 'roadshow_pptx',
      fileName: '03_总决赛10页路演答辩稿.pptx',
      label: '总决赛 10 页路演答辩稿',
      ready: slideCount >= 10,
      detail: `当前 ${slideCount} 页幻灯片${slideCount >= 10 ? '（达标 10 页标准路演）' : '（打包时可自动补齐 10 页标准路演）'}`,
    },
    {
      id: 'defense_md',
      fileName: '04_评委追问防守手卡与合规自检清单.md',
      label: '评委追问防守手卡与合规自检清单',
      ready: confirmedFindingsCount >= 1 || mainSectionCount >= 3,
      detail: `已确认发现 ${confirmedFindingsCount} / ${totalFindingsCount} 项 · 盲审与诚实声明随包生成`,
    },
  ];

  const readyCount = deliverables.filter(d => d.ready).length;
  const overallReady = mainWithinLimit && readyCount >= 3;
  const statusLabel = !mainWithinLimit
    ? '正本超 65 页红线'
    : readyCount === 4
      ? '双卷四件套已就绪'
      : `已就绪 ${readyCount} / 4 件`;

  return {
    mainPageLimit: 65,
    mainSectionCount,
    mainEstimatedPages,
    mainWithinLimit,
    appendixSectionCount,
    appendixEstimatedPages,
    slideCount,
    confirmedFindingsCount,
    totalFindingsCount,
    registeredResultCount,
    readyCount,
    overallReady,
    statusLabel,
    deliverables,
  };
}
/** Clipboard access is missing on insecure origins and can be refused; report failure instead of throwing. */
async function copyText(text:string){try{if(!navigator.clipboard?.writeText)return false;await navigator.clipboard.writeText(text);return true;}catch{return false;}}
const number=(value:string|number|null)=>value===null?'—':typeof value==='number'?Number.isInteger(value)?String(value):value.toLocaleString('zh-CN',{maximumFractionDigits:3}):value;

// Isomorphic to lib/inline-emphasis.ts#splitInlineBold so slide previews render balanced **...**
// as <strong> while preserving statistical significance stars and line breaks.
const SLIDE_PROTECTED_INLINE_SPAN_RE=/(\$\$[\s\S]+?\$\$|(?<!\\)\$(?=\S)(?:\\\$|[^$\r\n])+?(?<=\S)(?<!\\)\$|\[\[[^\]\r\n]{1,120}\]\])/gu;
const SLIDE_LEADING_SEP_PUNCT_RE=/^[,，;；。:：!！?？、)）\]｝》”’]/u;
const SLIDE_P_VALUE_SIG_RE=/^[pP]\s*(?:[<≤=＜]|&lt;|值\s*[<≤=＜])/u;
const SLIDE_TRAILING_DECIMAL_RE=/\d\.\d+%?$/u;
const SLIDE_TRAILING_NUMBER_RE=/\d%?$/u;
const SLIDE_MEANINGFUL_BOLD_RE=/[0-9A-Za-z\u00C0-\u024F\u0370-\u03FF\u4E00-\u9FFF]/u;

export function splitSlideInlineBold(text:string):{text:string;bold:boolean}[]{
  if(!text)return [];
  const out:{text:string;bold:boolean}[]=[];
  const push=(chunk:string,bold:boolean)=>{
    if(!chunk)return;
    const last=out.at(-1);
    if(!bold&&last&&!last.bold){last.text+=chunk;return;}
    out.push({text:chunk,bold});
  };
  const scanPlain=(slice:string)=>{
    let plainStart=0,i=0;
    while(i<slice.length){
      if(slice[i]!=='*'){i++;continue;}
      let starEnd=i;
      while(starEnd<slice.length&&slice[starEnd]==='*')starEnd++;
      if(starEnd-i!==2){i=starEnd;continue;}
      const afterOpen=slice.slice(i+2),beforeOpen=slice.slice(0,i);
      const statGuard=!afterOpen||/^[\s\r\n]/u.test(afterOpen)||SLIDE_LEADING_SEP_PUNCT_RE.test(afterOpen)||SLIDE_P_VALUE_SIG_RE.test(afterOpen)||SLIDE_TRAILING_DECIMAL_RE.test(beforeOpen)||(SLIDE_TRAILING_NUMBER_RE.test(beforeOpen)&&/^[（(]/u.test(afterOpen));
      if(statGuard){i+=2;continue;}
      const contentStart=i+2,maxEnd=Math.min(slice.length,contentStart+61);
      let j=contentStart,matchedClose=-1;
      while(j<maxEnd){
        const ch=slice[j];
        if(ch==='\r'||ch==='\n')break;
        if(ch==='*'){
          let closeEnd=j;
          while(closeEnd<slice.length&&slice[closeEnd]==='*')closeEnd++;
          if(closeEnd-j===2){
            const inner=slice.slice(contentStart,j),afterClose=slice.slice(closeEnd);
            if(inner.length>=1&&inner.length<=60&&!/\s$/u.test(inner)&&!SLIDE_P_VALUE_SIG_RE.test(afterClose)&&SLIDE_MEANINGFUL_BOLD_RE.test(inner))matchedClose=j;
          }
          break;
        }
        j++;
      }
      if(matchedClose!==-1){
        if(i>plainStart)push(slice.slice(plainStart,i),false);
        push(slice.slice(contentStart,matchedClose),true);
        i=matchedClose+2;plainStart=i;
      }else{
        i+=2;
      }
    }
    if(plainStart<slice.length)push(slice.slice(plainStart),false);
  };
  let last=0;
  for(const match of text.matchAll(SLIDE_PROTECTED_INLINE_SPAN_RE)){
    const start=match.index??0;
    if(start>last)scanPlain(text.slice(last,start));
    push(match[0],false);
    last=start+match[0].length;
  }
  if(last<text.length)scanPlain(text.slice(last));
  return out;
}

function renderSlideInlineBold(text:string):ReactNode{
  if(!text)return text;
  const segments=splitSlideInlineBold(text);
  if(!segments.some(seg=>seg.bold))return text;
  return segments.map((seg,i)=>seg.bold?<strong key={i}>{seg.text}</strong>:seg.text);
}

export function QualityGraphic({object:storedObject,quality,figures,visualStyle,projectInk,illustrations,surface='slide'}:{object:SlideObject;quality?:ResearchQuality;figures?:ReportFigure[];visualStyle?:ProjectVisualStyle;projectInk?:FigureInk;illustrations?:EditorContent['illustrations'];surface?:'slide'|'report'}) {
  const object=slideObjectInk(storedObject,projectInk);
  if(object.kind==='text')return <div className={styles.textObject} style={{fontSize:`${object.fontSize/9}cqw`,color:object.color,textAlign:object.align,fontWeight:object.bold?700:400}}>{renderSlideInlineBold(object.text)}</div>;
  if(object.kind==='vector')return <div className={styles.vector} aria-hidden="true" dangerouslySetInnerHTML={{__html:getVectorAsset(object.assetId,object.color)}}/>;
  if(object.kind==='shape')return object.shape==='line'?<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="100" y2="100" stroke={object.color} strokeWidth="2" vectorEffect="non-scaling-stroke"/></svg>:<div style={{width:'100%',height:'100%',background:object.color,borderRadius:object.shape==='ellipse'?'50%':0}}/>;
  if(object.figureId){
    let figure:ReportFigure|null=null,markup='',failure='';
    try{figure=figureFor({figures,quality},object.figureId,object.evidenceId);if((object.kind==='table')!==(figure.kind==='table'))throw Error('图形与对象类型不一致。');if(figure.kind!=='table')markup=reportFigureSVG(figure,visualStyle??defaultProjectVisualStyle(),projectInk);}catch(error){failure=(error as Error).message;}
    if(failure||!figure)return <p className={styles.error}>{failure}</p>;
    if(figure.kind==='table')return <div className={styles.tableScroll}><table className={styles.threeLine} style={{fontSize:surface==='report'?'inherit':`${object.fontSize/9.6}cqw`,color:object.color}}><thead><tr>{figure.table.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{figure.table.rows.map((row,i)=><tr key={i}>{row.map((value,j)=><td key={j}>{typeof value==='number'?String(Number(value.toFixed(figure!.style.decimals))):value??'—'}</td>)}</tr>)}</tbody></table></div>;
    return <div className={styles.vector} dangerouslySetInnerHTML={{__html:markup}}/>;
  }

  let result:ReturnType<typeof resultFor>|null=null, data:ReturnType<typeof chartData>|null=null,error='';
  try{result=resultFor(quality,object.evidenceId);}catch(e){error=(e as Error).message;}
  // An advanced method's result carries its own figure: the canvas draws it as the PPT export will.
  const illustration=currentSectionIllustration(illustrations, result ?? undefined);
  if(result&&object.kind==='chart'&&(illustration||carriesFigure(result)))return <Figure illustration={illustration} result={result} column={object.valueColumn} accent={projectInk??object.color} visualStyle={visualStyle}/>;
  if(result&&object.kind==='chart'&&!canChart(result))return <p className={styles.error}>{`“${result.title}”没有可画的图，请改用表格。`}</p>;
  try{if(result&&object.kind!=='table')data=chartData(result,object.valueColumn);}catch(e){error=(e as Error).message;}
  if(!result||error)return <p className={styles.error}>{error}</p>;
    if(object.kind==='table')return <div className={styles.tableScroll}><table className={styles.threeLine} style={{fontSize:surface==='report'?'inherit':`${object.fontSize/9.6}cqw`,color:object.color}}><thead><tr>{result.headers.map((header,i)=><th key={i}>{header}</th>)}</tr></thead><tbody>{result.rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{number(cell)}</td>)}</tr>)}</tbody></table></div>;
    const {labels,values}=data!,max=Math.max(0,...values)||1,min=Math.min(0,...values),range=max-min||1;
    const y=(value:number)=>235-(value-min)/range*200,step=500/values.length;
    const chartColor=typeof projectInk==='object'?projectInk.primary:object.color;
    if(object.chartType==='pie'){
      if(values.some(v=>v<0)||values.reduce((a,b)=>a+b,0)<=0)return <p>饼图需要非负且合计大于零的数据。</p>;
      const total=values.reduce((a,b)=>a+b,0);
      return <svg viewBox="0 0 640 280" role="img" aria-label={result.title}>{values.map((value,i)=>{const start=-Math.PI/2+values.slice(0,i).reduce((a,b)=>a+b,0)/total*Math.PI*2;const end=start+value/total*Math.PI*2;const d=value===total?undefined:`M150 140 L${150+100*Math.cos(start)} ${140+100*Math.sin(start)} A100 100 0 ${end-start>Math.PI?1:0} 1 ${150+100*Math.cos(end)} ${140+100*Math.sin(end)}Z`;return <g key={i}>{d?<path d={d} fill={chartColor} opacity={.35+.65*(i+1)/values.length}/>:<circle cx="150" cy="140" r="100" fill={chartColor}/>}<text x="280" y={35+i*22} fontSize="15" fill="#243849">{labels[i]}　{number(value)}</text></g>;})}</svg>;
    }
    return <svg viewBox="0 0 640 300" role="img" aria-label={`${result.title}，${result.headers[object.valueColumn]}`}><line x1="85" y1={y(0)} x2="590" y2={y(0)} stroke="#9fb3c3"/><text x="7" y="18" fontSize="14" fill="#536677">{result.headers[object.valueColumn]}</text>{[min,(min+max)/2,max].map((v,i)=><g key={i}><line x1="85" y1={y(v)} x2="590" y2={y(v)} stroke="#e1e8ec"/><text x="75" y={y(v)+5} textAnchor="end" fontSize="13" fill="#536677">{number(v)}</text></g>)}{object.chartType==='line'&&<polyline fill="none" stroke={chartColor} strokeWidth="3" points={values.map((v,i)=>`${90+step*(i+.5)},${y(v)}`).join(' ')}/>} {values.map((v,i)=><g key={i}>{object.chartType==='line'?<circle cx={90+step*(i+.5)} cy={y(v)} r="4" fill={chartColor}/>:<rect x={90+step*i+step*.12} y={Math.min(y(0),y(v))} width={step*.7} height={Math.abs(y(0)-y(v))} fill={chartColor} opacity={.55+.45*(i+1)/values.length}/>}<text x={90+step*(i+.47)} y={y(v)-8} textAnchor="middle" fontSize="14" fill="#243849">{number(v)}</text><text x={90+step*(i+.47)} y="262" textAnchor="middle" fontSize="13" fill="#536677">{labels[i]}</text></g>)}</svg>;
}

export function QualitySlidePreview({slide,quality,figures,visualStyle,projectInk,illustrations,content,label='PPT预览'}:{slide:Slide;quality?:ResearchQuality;figures?:ReportFigure[];visualStyle?:ProjectVisualStyle;projectInk?:FigureInk;illustrations?:EditorContent['illustrations'];content?:EditorContent;label?:string}) {
  return <div className={styles.slide} role="img" aria-label={label}>{(slide.objects??[]).map(object=><div key={object.id} className={styles.object} style={{left:`${object.x}%`,top:`${object.y}%`,width:`${object.width}%`,height:`${object.height}%`,opacity:object.opacity,transform:`rotate(${object.rotation}deg)`}}><QualityGraphic object={object} quality={quality} figures={figures} visualStyle={visualStyle} projectInk={content?figureInk(content):projectInk} illustrations={content?.illustrations??illustrations}/></div>)}</div>;
}

/** Where a result goes in the report and which exhibit it brings; the blueprint section is the default. */
function PlaceResult({result,content,disabled,onChange,onPlace}:{onChange:(content:EditorContent)=>boolean;result:ResultSnapshot;content:EditorContent;disabled:boolean;onPlace:(sectionId:string|undefined,exhibits:ExhibitKind[])=>void}){
  const [target,setTarget]=useState(''),[exhibits,setExhibits]=useState<ExhibitKind[]>(()=>suggestedExhibits(result));
  const node=suggestedNode(result),existing=sectionForNode(content,node),chartable=canChart(result);
  const toggle=(kind:ExhibitKind,on:boolean)=>setExhibits(on?(['chart','table'] as const).filter(k=>k===kind||exhibits.includes(k)):exhibits.filter(k=>k!==kind));
  if(ADVANCED_NODES[result.method])return <p className={styles.place}>{ADVANCED_PLACEMENT}</p>;
  return <div className={styles.place}>
    {result.method==='diagram' && String(result.rows[0]?.[5]).includes('RamSemModel/v1') && <NativeSemImageInput result={result} content={content} disabled={disabled} onChange={onChange}/>}
    {result.method==='cooccurrence'&&<VosviewerDownload result={result}/>}
    <select aria-label={`“${result.title}”写入位置`} disabled={disabled} value={target} onChange={e=>setTarget(e.target.value)}><option value="">{existing?`按蓝图：${existing.title}`:`按蓝图新建：${blueprintNode(node).title}`}</option>{content.report.map(s=><option key={s.id} value={s.id}>{s.title||'未命名章节'}</option>)}</select>
    <div>{(['chart','table'] as const).map(kind=><label key={kind} className={styles.check}><input type="checkbox" disabled={disabled||(kind==='chart'&&!chartable)} checked={exhibits.includes(kind)} onChange={e=>toggle(kind,e.target.checked)}/>{kind==='chart'?'图':'表'}</label>)}<button type="button" disabled={disabled} onClick={()=>onPlace(target||undefined,exhibits)}>写入报告</button></div>
  </div>;
}

export default function QualityStudio({content,onChange,disabled=false}:Props) {
  const [tab,setTab]=useState<'findings'|'report'|'figures'|'slides'>('findings'),[findingId,setFindingId]=useState(''),[slideId,setSlideId]=useState(''),[selected,setSelected]=useState<string[]>([]),[message,setMessage]=useState(''),[pending,setPending]=useState<Slide|null>(null),[pendingBase,setPendingBase]=useState(''),[composing,setComposing]=useState(false),[notice,setNotice]=useState(''),[bundleBusy,setBundleBusy]=useState(false),[rehearsalMod,setRehearsalMod]=useState<RehearsalMod|null>(()=>cachedRehearsalMod);
  useEffect(()=>{if(tab!=='slides'||rehearsalMod)return;let alive=true;void loadRehearsalMod().then(mod=>{if(alive)setRehearsalMod(()=>mod);}).catch(()=>{});return()=>{alive=false;};},[tab,rehearsalMod]);
  const readiness=useMemo(()=>summarizeDualVolumeSubmissionReadiness(content),[content]);
  const [transient,setTransient]=useState<{objects:SlideObject[];base:string;slideId:string}|null>(null);
  const surface=useRef<HTMLDivElement>(null),gesture=useRef<{id:number;startX:number;startY:number;objects:SlideObject[];ids:string[];width:number;height:number;base:string;slideId:string}|null>(null);
  const quality=content.quality??{version:1 as const,results:[],findings:[]};
  const finding=quality.findings.find(f=>f.id===findingId)??quality.findings[0],slide=content.slides.find(s=>s.id===slideId)??content.slides[0];
  const activeSlideIndex=Math.max(0,content.slides.findIndex(s=>s.id===slide.id));
  const objects=transient&&transient.slideId===slide.id&&transient.base===JSON.stringify(slide.objects??[])?transient.objects:slide.objects??[],active=objects.find(o=>selected.includes(o.id));
  const slidePacing=useMemo(()=>{const liveObjects=transient&&transient.slideId===slide.id&&transient.base===JSON.stringify(slide.objects??[])?transient.objects:slide.objects??[];const liveSlide={...slide,objects:liveObjects};return rehearsalMod?rehearsalMod.evaluateSingleSlidePacing(liveSlide,activeSlideIndex):evaluateSlidePaceQuick(liveSlide,activeSlideIndex);},[rehearsalMod,slide,transient,activeSlideIndex]);
  function change(next:EditorContent){setNotice('');try{if(JSON.stringify(next)===JSON.stringify(content))return true;if(onChange(next)===false)return false;setMessage('');return true;}catch(e){setMessage((e as Error).message);return false;}}
  function changeQuality(next:ResearchQuality){change({...withQuality(content),quality:next});}
  function updateFinding(patch:Partial<ResearchFinding>){if(finding)changeQuality({...quality,findings:quality.findings.map(f=>f.id===finding.id?{...f,...patch,status:'draft',confirmedHashes:{}}:f)});}
  function updateSlide(next:Slide){change({...withQuality(content),slides:content.slides.map(s=>s.id===next.id?next:s)});}
  function updateObjects(next:SlideObject[]){updateSlide({...slide,objects:next});}
  function updateObject(patch:Partial<SlideObject>){if(active)updateObjects(objects.map(o=>selected.includes(o.id)&&(!o.locked||Object.keys(patch).every(key=>key==='locked'))?editSlideObject(o,patch):o));}
  function selectObject(e:PointerEvent<HTMLDivElement>,object:SlideObject){
    if(disabled||composing||e.button!==0)return;
    e.stopPropagation();const ids=e.shiftKey?(selected.includes(object.id)?selected.filter(id=>id!==object.id):[...selected,object.id]):object.groupId?objects.filter(o=>o.groupId===object.groupId).map(o=>o.id):selected.includes(object.id)?selected:[object.id];
    setSelected(ids);if(object.locked||e.shiftKey)return;
    const rect=surface.current!.getBoundingClientRect();gesture.current={id:e.pointerId,startX:e.clientX,startY:e.clientY,objects:[...objects],ids:ids.filter(id=>!objects.find(o=>o.id===id)?.locked),width:rect.width,height:rect.height,base:JSON.stringify(slide.objects??[]),slideId:slide.id};e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent<HTMLDivElement>){const g=gesture.current;if(!g||g.id!==e.pointerId)return;
    let dx=(e.clientX-g.startX)/g.width*100,dy=(e.clientY-g.startY)/g.height*100;
    if(!e.altKey){dx=Math.round(dx*2)/2;dy=Math.round(dy*2)/2;}
    const moving=g.objects.filter(o=>g.ids.includes(o.id));if(!moving.length)return;
    dx=Math.max(-Math.min(...moving.map(o=>o.x)),Math.min(dx,100-Math.max(...moving.map(o=>o.x+o.width))));dy=Math.max(-Math.min(...moving.map(o=>o.y)),Math.min(dy,100-Math.max(...moving.map(o=>o.y+o.height))));
    setTransient({objects:g.objects.map(o=>g.ids.includes(o.id)?{...o,x:o.x+dx,y:o.y+dy}:o),base:g.base,slideId:g.slideId});
  }
  function finish(){const g=gesture.current;if(g&&transient&&!disabled&&g.slideId===slide.id&&g.base===JSON.stringify(slide.objects??[]))updateObjects(transient.objects);gesture.current=null;setTransient(null);}
  function cancel(){gesture.current=null;setTransient(null);}
  function add(kind:SlideObject['kind'],assetId=''){
    if(['chart','table'].includes(kind)&&!quality.results.length){setMessage('先从数据分析登记一个结果。');return;}
    const object=makeSlideObject(kind,{text:kind==='text'?'新的说明':'',assetId,evidenceId:quality.results[0]?.id??'',width:kind==='vector'?24:60,height:kind==='vector'?35:50});
    updateObjects([...objects,object]);setSelected([object.id]);
  }
  function keyboard(e:React.KeyboardEvent<HTMLDivElement>){if(e.target!==e.currentTarget)return;if(e.key==='Escape'){cancel();return;}if(disabled||!selected.length)return;
    if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();updateObjects(objects.filter(o=>!selected.includes(o.id)||o.locked));setSelected([]);}
    const delta=(e.shiftKey?5:1),patch:{x?:number;y?:number}={};
    if(e.key==='ArrowLeft')patch.x=-delta;if(e.key==='ArrowRight')patch.x=delta;if(e.key==='ArrowUp')patch.y=-delta;if(e.key==='ArrowDown')patch.y=delta;
    if(Object.keys(patch).length){e.preventDefault();updateObjects(objects.map(o=>selected.includes(o.id)&&!o.locked?{...o,x:Math.min(100-o.width,Math.max(0,o.x+(patch.x??0))),y:Math.min(100-o.height,Math.max(0,o.y+(patch.y??0)))}:o));}
  }
  const labels=reportLabels(content.report);
  function chapter(){if(!finding||findingNeedsReview(finding,quality)){setMessage('先确认发现及其当前证据。');return;}if(content.report.length>=EDITOR_LIMITS.sections){setMessage('章节已满，请先整理目录。');return;}
    change({...withQuality(content),report:insertBeforeBackMatter(content.report,{id:crypto.randomUUID(),title:finding.title,body:findingReportBody(finding),source:finding.evidenceIds.map(id=>resultFor(quality,id).sourceName).join('；'),blocks:[],findingIds:[finding.id],findingSnapshots:{[finding.id]:findingSignature(finding)}})});
  }
  function place(result:ResultSnapshot,sectionId:string|undefined,exhibits:ExhibitKind[]){
    try{
      const placed=placeResult(withQuality(content),result.id,{sectionId,exhibits});
      if(!change(placed.content))return;
      const count=(kind:string)=>placed.blocks.filter(b=>b.kind===kind).length,title=placed.content.report.find(s=>s.id===placed.sectionId)!.title;
      const parts=[count('chart')&&`图 ${count('chart')} 幅`,count('table')&&`表 ${count('table')} 张`,count('formula')&&`公式 ${count('formula')} 个`,`段落 ${count('paragraph')} 段`].filter(Boolean);
      setNotice(`已写入“${title}”${placed.created.length?'（按报告蓝图新建章节）':''}：${parts.join('、')}。可在正文预览中查看，使用撤销快捷键即可恢复。`);
    }catch(e){setMessage((e as Error).message);}
  }
  async function downloadSubmissionZip(){
    if(disabled||bundleBusy)return;
    setBundleBusy(true);setMessage('');setNotice('');
    try{
      const bundleMod=await import('@/lib/competition-submission-bundle');
      const result=await bundleMod.buildCompetitionSubmissionZip(content);
      const blob=result.zipBlob;
      const suggestedName=result.zipFilename||`${(content.title||'参赛研究报告').replace(/[\\/:*?"<>|\s]+/gu,'_').slice(0,48)}_第十七届国赛双卷四件套交付包.zip`;
      const url=URL.createObjectURL(blob),link=document.createElement('a');
      link.href=url;link.download=suggestedName;link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1200);
      setNotice(`已打包下载“${suggestedName}”（正本预估 ${readiness.mainEstimatedPages} 页 + 独立附录 ${readiness.appendixSectionCount} 节 + 路演稿 + 问辩自检清单）。`);
    }catch(e){
      setMessage(e instanceof Error?e.message:'双卷四件套打包未完成，请核对报告内容后重试。');
    }finally{
      setBundleBusy(false);
    }
  }
  function deleteFinding(){if(!finding)return;if(content.report.some(s=>s.findingIds?.includes(finding.id))){setMessage('报告章节仍引用这条发现，请先在图文内容块中解除关联。');return;}changeQuality({...quality,findings:quality.findings.filter(f=>f.id!==finding.id)});}
  return <section className={styles.studio} aria-label="研究发现与矢量编排" onCompositionStartCapture={()=>setComposing(true)} onCompositionEndCapture={()=>setComposing(false)}>
    <header className={styles.header}><div><span>研究成果</span><h3>把发现组织成作品</h3></div><nav aria-label="成果工作区">{(['findings','report','figures','slides'] as const).map(id=><button key={id} type="button" disabled={composing} aria-pressed={tab===id} onClick={()=>{cancel();setTab(id);}}>{id==='findings'?'研究发现':id==='report'?'图文内容块':id==='figures'?'图表样式':'矢量 PPT'}</button>)}</nav></header>
    {message&&<p role="status" className={styles.error}>{message}</p>}
    {notice&&!message&&<p role="status" className={styles.notice}>{notice}</p>}
    <details className={styles.coverage} aria-label="第十七届双卷页数分流与四件套交付就绪度" open={!readiness.mainWithinLimit}>
      <summary><strong>第十七届双卷页数分流与四件套交付就绪度</strong> · {readiness.statusLabel}（正本预估 {readiness.mainEstimatedPages} / {readiness.mainPageLimit} 页 · 独立附录 {readiness.appendixSectionCount} 节）</summary>
      <div className={styles.coverageChapters}>
        {readiness.deliverables.map(item=><p key={item.id}><strong>{item.ready?'已就绪 · ':'待完善 · '}{item.label}（{item.fileName}）</strong><span>{item.detail}</span></p>)}
      </div>
      <div className={styles.actions} style={{marginTop:12}}>
        <button type="button" disabled={disabled||bundleBusy} onClick={()=>void downloadSubmissionZip()}>{bundleBusy?'正在生成双卷四件套…':'下载第十七届双卷四件套 (.zip)'}</button>
      </div>
    </details>
    {tab==='findings'&&<div className={styles.columns}><aside className={styles.catalog}><h4>已登记结果</h4>{quality.results.length?quality.results.map(result=><div key={result.id}><strong>{result.title}</strong><span>{METHOD_LABELS[result.method]??result.method}{result.method==='sampling-frame'?'':` · n=${result.n}`}</span><button type="button" disabled={disabled||quality.findings.length>=QUALITY_LIMITS.findings} onClick={()=>{const f=defaultFinding(result);changeQuality({...quality,findings:[...quality.findings,f]});setFindingId(f.id);}}>整理为发现</button><PlaceResult result={result} content={content} disabled={disabled} onChange={change} onPlace={(sectionId,exhibits)=>place(result,sectionId,exhibits)}/></div>):<p>在数据分析中计算并登记结果，即可在这里解释和引用。</p>}<h4>发现目录</h4>{quality.findings.map(f=><button key={f.id} type="button" aria-current={finding?.id===f.id} onClick={()=>setFindingId(f.id)}>{f.title||'未命名发现'}<span>{findingNeedsReview(f,quality)?'待确认':'已确认'}</span></button>)}</aside><div className={styles.form}>{finding?<><label>发现标题<input disabled={disabled} value={finding.title} onChange={e=>updateFinding({title:e.target.value})}/></label><label>回答什么问题<textarea disabled={disabled} value={finding.question} onChange={e=>updateFinding({question:e.target.value})}/></label><fieldset disabled={disabled}><legend>关联证据</legend>{quality.results.map(r=><label key={r.id} className={styles.check}><input type="checkbox" checked={finding.evidenceIds.includes(r.id)} onChange={e=>updateFinding({evidenceIds:e.target.checked?[...finding.evidenceIds,r.id]:finding.evidenceIds.filter(id=>id!==r.id)})}/>{r.title}（n={r.n}）</label>)}</fieldset>{([['interpretation','解释'],['alternatives','其他可能解释'],['scope','适用范围'],['action','行动意义']] as const).map(([key,label])=><label key={key}>{label}<textarea disabled={disabled} value={finding[key]} onChange={e=>updateFinding({[key]:e.target.value})}/></label>)}<div className={styles.actions}><button type="button" disabled={disabled} onClick={()=>{try{changeQuality({...quality,findings:quality.findings.map(f=>f.id===finding.id?confirmFinding(f,quality,true):f)});}catch(e){setMessage((e as Error).message);}}}>确认当前发现</button><button type="button" disabled={disabled||findingNeedsReview(finding,quality)} onClick={chapter}>加入报告章节</button><button type="button" disabled={disabled} onClick={deleteFinding}>删除发现</button></div></>:<div className={styles.empty}>从一个结果开始，把数字写成有依据的解释。</div>}</div></div>}
    {tab==='report'&&<div className={styles.form}><ReportPptCoverage content={content} disabled={disabled} onApply={change} renderPreview={slide=><QualitySlidePreview slide={slide} quality={quality} figures={content.figures} visualStyle={content.visualStyle} projectInk={figureInk(content)} illustrations={content.illustrations}/>}/><h4>自由组合章节</h4>{content.report.map(section=><div key={section.id} className={styles.section}><strong>{section.title}</strong>{!!section.findingIds?.length&&<details><summary>关联研究发现</summary>{section.findingIds.map(id=>{const linked=quality.findings.find(f=>f.id===id)!;const stale=section.findingSnapshots?.[id]!==findingSignature(linked)||findingNeedsReview(linked,quality);return <div key={id}><p>{linked.title} · {stale?'待复核':'当前版本'}</p>{stale&&<><p>{findingReportBody(linked)}</p><button type="button" disabled={disabled||findingNeedsReview(linked,quality)} onClick={()=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,findingSnapshots:{...s.findingSnapshots,[id]:findingSignature(linked)}}:s)})}>已核对正文，更新关联</button></>}</div>;})}<button type="button" disabled={disabled} onClick={()=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,findingIds:[],findingSnapshots:{}}:s)})}>解除发现关联</button></details>}{(section.blocks??[]).map(block=><div key={block.id} className={styles.block}><span>{block.kind==='chart'?'图表':block.kind==='table'?'三线表':block.kind==='formula'?'公式':'文字'}{blockLabel(labels,section.id,block.id)&&<b className={styles.number}>{blockLabel(labels,section.id,block.id)!.label}</b>}</span>{['chart','table'].includes(block.kind)&&<label>结果<select aria-label="内容块结果" disabled={disabled||!!block.figureId} value={block.evidenceId} onChange={e=>{const result=resultFor(quality,e.target.value);change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:s.blocks?.map(b=>b.id===block.id?{...b,evidenceId:result.id,valueColumn:defaultColumn(result)}:b)}:s)});}}>{quality.results.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>}{block.kind==='chart'&&!block.figureId&&<label>数值列<select aria-label="内容块数值列" disabled={disabled} value={block.valueColumn} onChange={e=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:s.blocks?.map(b=>b.id===block.id?{...b,valueColumn:Number(e.target.value)}:b)}:s)})}>{resultFor(quality,block.evidenceId).headers.slice(1).map((h,i)=><option key={i} value={i+1}>{h}</option>)}</select></label>}{block.kind==='formula'?<div className={styles.formulaField}><textarea disabled={disabled} aria-label="数学公式表达式" spellCheck={false} rows={2} placeholder="例：n_0=\frac{z^2p(1-p)}{e^2}" value={block.text} onChange={e=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:s.blocks?.map(b=>b.id===block.id?{...b,text:e.target.value}:b)}:s)})}/>{texProblem(block.text)?<p className={styles.texError}>{texProblem(block.text)}</p>:<Formula tex={block.text} number={blockLabel(labels,section.id,block.id)?.number} copyable={false} compact/>}</div>:<input disabled={disabled} aria-label="内容块说明" value={block.text} onChange={e=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:s.blocks?.map(b=>b.id===block.id?{...b,text:e.target.value}:b)}:s)})}/>}{labels.get(block.id)&&<button type="button" onClick={()=>{void copyText(referenceToken(labels.get(block.id)!.kind,block.id)).then(ok=>setMessage(ok?'已复制引用标记，粘贴到正文即可；也可在正文编辑区用“插入引用”。':'无法写入剪贴板，请在正文编辑区用“插入引用”。'));}}>复制引用</button>}<button type="button" disabled={disabled} onClick={()=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:s.blocks?.filter(b=>b.id!==block.id)}:s)})}>移除</button></div>)}<div className={styles.actions}>{(['chart','table'] as const).map(kind=><button key={kind} type="button" disabled={disabled||!quality.results.length} onClick={()=>{const result=quality.results[0];change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:[...(s.blocks??[]),{id:crypto.randomUUID(),kind,text:result.title,evidenceId:result.id,valueColumn:defaultColumn(result)}]}:s)});}}>＋{kind==='chart'?'图表':'三线表'}</button>)}<button type="button" disabled={disabled} onClick={()=>change({...withQuality(content),report:content.report.map(s=>s.id===section.id?{...s,blocks:[...(s.blocks??[]),{id:crypto.randomUUID(),kind:'formula',text:'',evidenceId:'',valueColumn:1}]}:s)})}>＋公式</button></div></div>)}</div>}
    {tab==='figures'&&<ReportFigureStudio content={content} onChange={change} disabled={disabled} slideId={slide.id}/>}
    {tab==='slides'&&<><div className={styles.toolbar}><select aria-label="选择幻灯片" disabled={composing} value={slide.id} onChange={e=>{cancel();setSlideId(e.target.value);setSelected([]);setPending(null);}}>{content.slides.map((s,i)=><option key={s.id} value={s.id}>{i+1}　{s.title}</option>)}</select><select aria-label="参考版式" disabled={disabled||composing} value={pending?.layout??slide.layout} onChange={e=>{setPendingBase(JSON.stringify(content));setPending(composeQualitySlide(slide,e.target.value as typeof QUALITY_LAYOUTS[number],quality,undefined,undefined,content.visualStyle));}}>{!QUALITY_LAYOUTS.includes(slide.layout as typeof QUALITY_LAYOUTS[number])&&<option value={slide.layout}>原有版式</option>}{QUALITY_LAYOUTS.map(layout=><option key={layout} value={layout}>{QUALITY_LAYOUT_LABELS[layout]}</option>)}</select><span data-testid="slide-pacing-badge" aria-label="当前幻灯片陈述语速诊断">{`配速 ${slidePacing.allocatedSeconds}秒 · ${slidePacing.estimatedCpm}字/分钟 · ${slidePacing.statusLabel}`}</span><button type="button" disabled={disabled} onClick={()=>add('text')}>＋文字</button><button type="button" disabled={disabled||!quality.results.length} onClick={()=>add('chart')}>＋图表</button><button type="button" disabled={disabled||!quality.results.length} onClick={()=>add('table')}>＋表格</button>{VECTOR_ASSETS.map(asset=><button key={asset.id} type="button" disabled={disabled} onClick={()=>add('vector',asset.id)}>＋{asset.title}</button>)}</div>
      {slidePacing.pacingStatus!=='optimal'&&<p role="status" data-testid="slide-pacing-warning" className={styles.notice}>{slidePacing.coachingTip}</p>}
      {pending&&<div className={styles.proposal}><span>版式提案 · {QUALITY_LAYOUT_LABELS[pending.layout as typeof QUALITY_LAYOUTS[number]]}</span><button type="button" disabled={disabled} onClick={()=>{if(JSON.stringify(content)!==pendingBase){setMessage("作品已更新，请重新选择并预览版式。");return;}updateSlide(pending);setPending(null);setSelected([]);}}>应用版式</button><button type="button" onClick={()=>setPending(null)}>取消</button><QualitySlidePreview slide={pending} quality={quality} figures={content.figures} visualStyle={content.visualStyle} projectInk={figureInk(content)} illustrations={content.illustrations}/></div>}
      <div className={styles.composer}><div><div ref={surface} className={`${styles.slide} ${styles.interactive}`} tabIndex={0} role="application" aria-label="幻灯片对象画布，方向键移动，Delete删除，Esc取消拖动" onKeyDown={keyboard} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel} onPointerDown={()=>setSelected([])}>{objects.map(object=><div key={object.id} onPointerDown={e=>selectObject(e,object)} className={`${styles.object} ${selected.includes(object.id)?styles.selected:''}`} style={{left:`${object.x}%`,top:`${object.y}%`,width:`${object.width}%`,height:`${object.height}%`,opacity:object.opacity,transform:`rotate(${object.rotation}deg)`,cursor:object.locked?'default':'move'}}><QualityGraphic object={object} quality={quality} figures={content.figures} visualStyle={content.visualStyle} projectInk={figureInk(content)} illustrations={content.illustrations}/></div>)}</div><p className={styles.hint}>Shift 多选 · Alt 自由移动 · 方向键微调 · 支持快捷键撤销</p></div><aside className={styles.inspector}>{active?<><h4>对象设置</h4>{active.kind==='text'&&<label>文字<textarea disabled={disabled} value={active.text} onChange={e=>updateObject({text:e.target.value})}/></label>}{(['x','y','width','height','rotation','fontSize'] as const).map(key=><label key={key}>{({x:'横向位置 %',y:'纵向位置 %',width:'宽度 %',height:'高度 %',rotation:'旋转 °',fontSize:'字号 pt'})[key]}<input type="number" disabled={disabled||active.locked||(key==='rotation'&&['chart','table'].includes(active.kind))} value={active[key]} min={key==='fontSize'?10:key==='rotation'?-180:key==='width'||key==='height'?.1:0} max={key==='rotation'?180:key==='fontSize'?72:100} step="0.5" onChange={e=>{if(e.target.value!=='')updateObject({[key]:Number(e.target.value)});}}/></label>)}<label>颜色<input type="color" disabled={disabled||active.locked} value={slideObjectInk(active, figureInk(content)).color} onChange={e=>updateObject({color:e.target.value})}/></label><label>透明度<input type="range" disabled={disabled||active.locked||['chart','table'].includes(active.kind)} min="0" max="1" step=".05" value={active.opacity} onChange={e=>updateObject({opacity:Number(e.target.value)})}/></label>{['chart','table'].includes(active.kind)&&<><label>分析结果<select disabled={disabled||!!active.figureId} value={active.evidenceId} onChange={e=>updateObject({evidenceId:e.target.value})}>{quality.results.map(r=><option key={r.id} value={r.id}>{r.title}</option>)}</select></label>{active.figureId&&<button type="button" onClick={()=>setTab('figures')}>修改共享图形</button>}{active.kind==='chart'&&!active.figureId&&<><label>图形<select disabled={disabled} value={active.chartType} onChange={e=>updateObject({chartType:e.target.value as SlideObject['chartType']})}><option value="bar">柱形图</option><option value="line">折线图</option><option value="pie">饼图</option></select></label><label>数值列<select disabled={disabled} value={active.valueColumn} onChange={e=>updateObject({valueColumn:Number(e.target.value)})}>{resultFor(quality,active.evidenceId).headers.slice(1).map((h,i)=><option key={i} value={i+1}>{h}</option>)}</select></label></>}</>}<div className={styles.actions}><button type="button" disabled={disabled} onClick={()=>updateObject({locked:!active.locked})}>{active.locked?'解锁':'锁定'}</button><button type="button" disabled={disabled} onClick={()=>{const copies=objects.filter(o=>selected.includes(o.id)).map(o=>({...o,id:crypto.randomUUID(),x:Math.min(100-o.width,o.x+2),y:Math.min(100-o.height,o.y+2),groupId:'',locked:false}));updateObjects([...objects,...copies]);setSelected(copies.map(o=>o.id));}}>复制</button><button type="button" disabled={disabled} onClick={()=>{updateObjects(objects.filter(o=>!selected.includes(o.id)||o.locked));setSelected([]);}}>删除</button><button type="button" disabled={disabled||selected.length<2} onClick={()=>updateObject({groupId:crypto.randomUUID()})}>编组</button><button type="button" disabled={disabled||!active.groupId} onClick={()=>updateObject({groupId:''})}>解除编组</button><button type="button" disabled={disabled} onClick={()=>updateObjects([...objects.filter(o=>!selected.includes(o.id)||o.locked),...objects.filter(o=>selected.includes(o.id)&&!o.locked)])}>置顶</button><button type="button" disabled={disabled} onClick={()=>updateObjects([...objects.filter(o=>selected.includes(o.id)&&!o.locked),...objects.filter(o=>!selected.includes(o.id)||o.locked)])}>置底</button><button type="button" disabled={disabled||selected.length<2} onClick={()=>updateObject({x:Math.min(...objects.filter(o=>selected.includes(o.id)).map(o=>o.x))})}>左对齐</button></div></>:<p>选择对象可调整位置、颜色、层级与证据引用。</p>}</aside></div></>}
  </section>;
}
