"use client";
import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {AiBlindComplianceLedger} from '@/lib/blind-and-ai-compliance-ledger';
import type {CitationProvenanceLedger} from '@/lib/citation-provenance-ledger';
import type {EditorContent,ReportSection} from '@/lib/editor-model';
import {APPENDIX_LABELS,createEvidenceAppendixProposal,parseAiUsageLedger,type AiUsageLedger,type AppendixKind,type EvidenceAppendixProposal} from '@/lib/evidence-appendices';
import type {ExecutivePolicyBriefResult} from '@/lib/executive-policy-brief';
import type {MixedMethodsTriangulationResult} from '@/lib/fdr-and-triangulation-weaver';
import type {Questionnaire} from '@/lib/questionnaire';
import {useContentReveal} from '../motion/useWorkspaceMotion';
import {computeEdition17AppendixVolumeBudget} from './AppendixHelper';
import styles from './EvidenceAppendicesPanel.module.css';

type ExecutiveBriefModuleType = typeof import('@/lib/executive-policy-brief');
type ComplianceLedgerModuleType = typeof import('@/lib/blind-and-ai-compliance-ledger');
type FdrTriangulationModuleType = typeof import('@/lib/fdr-and-triangulation-weaver');

let complianceModulePromise: Promise<ComplianceLedgerModuleType> | null = null;
function loadComplianceLedgerModule(): Promise<ComplianceLedgerModuleType> {
  if (!complianceModulePromise) {
    complianceModulePromise = import('@/lib/blind-and-ai-compliance-ledger');
  }
  return complianceModulePromise;
}

let triangulationModulePromise: Promise<FdrTriangulationModuleType> | null = null;
function loadTriangulationModule(): Promise<FdrTriangulationModuleType> {
  if (!triangulationModulePromise) {
    triangulationModulePromise = import('@/lib/fdr-and-triangulation-weaver');
  }
  return triangulationModulePromise;
}

type CitationProvenanceModuleType = typeof import('@/lib/citation-provenance-ledger');
let citationModulePromise: Promise<CitationProvenanceModuleType> | null = null;
function loadCitationProvenanceModule(): Promise<CitationProvenanceModuleType> {
  if (!citationModulePromise) {
    citationModulePromise = import('@/lib/citation-provenance-ledger');
  }
  return citationModulePromise;
}

async function computeSha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const kinds:AppendixKind[]=['data','ai','claims'];

function inputSignature(base:string,projectId:string|undefined,aiLedger:unknown):string{
  try{return JSON.stringify({base,projectId,aiLedger});}catch{return 'invalid-ledger';}
}

function appendixDisplayLabel(kind:AppendixKind):string{
  return kind==='ai'?'智能辅助使用记录':APPENDIX_LABELS[kind];
}

function cleanPreviewText(raw:string):string{
  return raw
    .replace(/[\u300c\u300e]/gu,'“')
    .replace(/[\u300d\u300f]/gu,'”')
    .replace(/\u3010([^\u3011]+)\u3011/gu,'（$1）')
    .replace(/[{}]/gu,'')
    .replace(/\btokens?\b/giu,'词元')
    .replace(/AI\s*使用记录/gu,'智能辅助使用记录')
    .replace(/AI\s*使用凭据/gu,'智能辅助使用凭据')
    .replace(/使用过\s*AI/gu,'使用过智能辅助工具')
    .replace(/未使用\s*AI/gu,'未使用智能辅助工具')
    .replace(/\bPPT\b/gu,'演示文稿');
}

function cleanPreviewBody(raw:string):string{
  return cleanPreviewText(raw)
    .replace(/区间\s*\[([^\]]+)\]/gu,'置信区间（$1）')
    .replace(/\[([^\]]+)\]/gu,'（$1）')
    .replace(/SHA-256[：:]\s*/gu,'校验码 ')
    .replace(/(^|\n|；)([\u4e00-\u9fffA-Za-z0-9\s（）()/－-]{1,18})：/gu,'$1$2 · ');
}

export default function EvidenceAppendicesPanel({content,questionnaire=null,projectId,aiLedger,disabled=false,onApply,onAppendPolicyBrief,onAppendComplianceLedger,onAppendTriangulation,onAppendCitationProvenance,onRefreshAi,aiLoading=false}:{
  content:EditorContent;questionnaire?:Questionnaire|null;projectId?:string;aiLedger?:unknown;disabled?:boolean;
  onRefreshAi?:()=>void;aiLoading?:boolean;
  onApply:(sections:ReportSection[],base:string)=>boolean;
  onAppendPolicyBrief?:(section:ReportSection,base:string)=>boolean;
  onAppendComplianceLedger?:(section:ReportSection,base:string)=>boolean;
  onAppendTriangulation?:(section:ReportSection,base:string)=>boolean;
  onAppendCitationProvenance?:(section:ReportSection,base:string)=>boolean;
}){
  const [proposal,setProposal]=useState<{signature:string;value:EvidenceAppendixProposal}|null>(null);
  const [selected,setSelected]=useState<AppendixKind[]>([...kinds]),[active,setActive]=useState<AppendixKind>('data');
  const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [briefMod,setBriefMod]=useState<ExecutiveBriefModuleType|null>(null);
  const [briefLoading,setBriefLoading]=useState(false);
  const [briefCopyStatus,setBriefCopyStatus]=useState('');
  const [briefWriting,setBriefWriting]=useState(false);
  const [complianceMod,setComplianceMod]=useState<ComplianceLedgerModuleType|null>(null);
  const [complianceLoading,setComplianceLoading]=useState(false);
  const [complianceCopyStatus,setComplianceCopyStatus]=useState('');
  const [complianceWriting,setComplianceWriting]=useState(false);
  const [triangulationMod,setTriangulationMod]=useState<FdrTriangulationModuleType|null>(null);
  const [triangulationLoading,setTriangulationLoading]=useState(false);
  const [triangulationCopyStatus,setTriangulationCopyStatus]=useState('');
  const [triangulationWriting,setTriangulationWriting]=useState(false);
  const [citationMod,setCitationMod]=useState<CitationProvenanceModuleType|null>(null);
  const [citationLoading,setCitationLoading]=useState(false);
  const [citationCopyStatus,setCitationCopyStatus]=useState('');
  const [citationWriting,setCitationWriting]=useState(false);
  const alive=useRef(true),operation=useRef(false),generation=useRef(0);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const signature=useMemo(()=>inputSignature(JSON.stringify(content),projectId,aiLedger),[content,projectId,aiLedger]);
  const current=proposal?.signature===signature;
  const aiSummary=useMemo<AiUsageLedger|null>(()=>{
    try{return parseAiUsageLedger(aiLedger,projectId);}catch{return null;}
  },[aiLedger,projectId]);
  const volumeBudget=useMemo(()=>computeEdition17AppendixVolumeBudget(content),[content]);
  const policyBrief=useMemo<ExecutivePolicyBriefResult|null>(()=>{
    if(!briefMod)return null;
    return briefMod.buildExecutivePolicyBrief(content,questionnaire);
  },[briefMod,content,questionnaire]);
  const complianceLedger=useMemo<AiBlindComplianceLedger|null>(()=>{
    if(!complianceMod)return null;
    return complianceMod.buildBlindAndAiComplianceLedger(content,questionnaire,{projectId,aiLedger});
  },[complianceMod,content,questionnaire,projectId,aiLedger]);
  const triangulationBundle=useMemo<{section:ReportSection;appendixSection:ReportSection;triangulation:MixedMethodsTriangulationResult;markdown:string}|null>(()=>{
    if(!triangulationMod)return null;
    return triangulationMod.buildMixedTriangulationAppendixFromContent(content,questionnaire);
  },[triangulationMod,content,questionnaire]);
  const citationLedger=useMemo<CitationProvenanceLedger|null>(()=>{
    if(!citationMod)return null;
    return citationMod.buildCitationProvenanceLedger(content,questionnaire);
  },[citationMod,content,questionnaire]);
  const previewReveal=useContentReveal<HTMLDivElement>({token:proposal?.signature??null});
  const sections=proposal?.value.sections.filter(s=>selected.some(kind=>proposal.value.groups[kind].includes(s.id)))??[];
  const newCount=sections.filter(s=>!content.report.some(r=>r.id===s.id)).length;
  const live={signature,proposal,selected,confirmed,busy,disabled,aiLoading,onApply,onRefreshAi,sections,newCount};
  const latest=useRef<typeof live|null>(null);
  // Only callbacks from the latest committed render may use its confirmation.
  useLayoutEffect(()=>{latest.current=live;return()=>{if(latest.current===live)latest.current=null;};});
  async function loadExecutiveBriefEngine(){
    if(briefLoading||briefMod)return;
    setBriefLoading(true);setError('');
    try{
      const loaded=await import('@/lib/executive-policy-brief');
      if(alive.current)setBriefMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setBriefLoading(false);
    }
  }
  async function copyPolicyBriefMarkdown(){
    let currentBrief=policyBrief;
    if(!currentBrief){
      const loaded=briefMod??(await import('@/lib/executive-policy-brief'));
      if(alive.current)setBriefMod(loaded);
      currentBrief=loaded.buildExecutivePolicyBrief(content,questionnaire);
    }
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(currentBrief.markdown);
        if(alive.current)setBriefCopyStatus(`已复制单页内参 Markdown（共 ${currentBrief.charCount} 字）。`);
      }else if(alive.current){
        setBriefCopyStatus('当前环境不支持自动写入剪贴板，请展开下方单页内参全文手动复制。');
      }
    }catch{
      if(alive.current)setBriefCopyStatus('剪贴板写入未获授权，请展开下方单页内参全文手动复制。');
    }
  }
  async function writePolicyBriefToAppendix(){
    if(disabled||busy||aiLoading||briefWriting||operation.current)return;
    const baseSnapshot=JSON.stringify(content);
    setBriefWriting(true);setError('');setMessage('');
    try{
      const loaded=briefMod??(await import('@/lib/executive-policy-brief'));
      if(alive.current)setBriefMod(loaded);
      const built=loaded.buildExecutivePolicyBrief(content,questionnaire);
      if(!alive.current)return;
      if(onAppendPolicyBrief){
        if(!onAppendPolicyBrief(structuredClone(built.appendixSection),baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }else{
        const body=built.appendixSection.body.slice(0,11800);
        const title=built.appendixSection.title;
        const hash=await computeSha256Hex(JSON.stringify({kind:'claims',title,body}));
        if(!alive.current)return;
        const compatibleSection:ReportSection={
          id:`appendix-claims-${hash}`,
          title,
          body,
          source:`${built.appendixSection.source} · 内容记录 SHA-256：${hash}`,
        };
        if(!onApply([compatibleSection],baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }
      setMessage(`已将“${built.appendixSection.title}”写入独立附录章节，不占用主文档 65 页上限。`);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setBriefWriting(false);
    }
  }
  async function activateComplianceLedger(){
    if(complianceLoading||complianceMod)return;
    setComplianceLoading(true);setError('');
    try{
      const loaded=await loadComplianceLedgerModule();
      if(alive.current)setComplianceMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setComplianceLoading(false);
    }
  }
  async function copyComplianceLedgerMarkdown(){
    let currentLedger=complianceLedger;
    if(!currentLedger){
      const loaded=complianceMod??(await loadComplianceLedgerModule());
      if(alive.current)setComplianceMod(loaded);
      currentLedger=loaded.buildBlindAndAiComplianceLedger(content,questionnaire,{projectId,aiLedger});
    }
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(currentLedger.markdown);
        if(alive.current){
          setComplianceCopyStatus(
            `已复制《${currentLedger.ledgerFileName}》标准三线表与核验台账（12 维通过 ${currentLedger.blindScanSummary.passedDimensions}/${currentLedger.blindScanSummary.totalDimensions}）。`,
          );
        }
      }else if(alive.current){
        setComplianceCopyStatus('当前环境不支持自动写入剪贴板，请展开下方披露台账全文手动复制。');
      }
    }catch{
      if(alive.current)setComplianceCopyStatus('剪贴板写入未获授权，请展开下方披露台账全文手动复制。');
    }
  }
  async function writeComplianceLedgerToAppendix(){
    if(disabled||busy||aiLoading||briefWriting||complianceWriting||operation.current)return;
    const baseSnapshot=JSON.stringify(content);
    setComplianceWriting(true);setError('');setMessage('');
    try{
      const loaded=complianceMod??(await loadComplianceLedgerModule());
      if(alive.current)setComplianceMod(loaded);
      const built=loaded.buildBlindAndAiComplianceLedger(content,questionnaire,{projectId,aiLedger});
      if(!alive.current)return;
      if(onAppendComplianceLedger){
        if(!onAppendComplianceLedger(structuredClone(built.appendixSection),baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }else{
        const body=built.appendixSection.body.slice(0,11800);
        const title=built.appendixSection.title;
        const hash=await computeSha256Hex(JSON.stringify({kind:'ai',title,body}));
        if(!alive.current)return;
        const compatibleSection:ReportSection={
          id:`appendix-ai-${hash}`,
          title,
          body,
          source:`${built.appendixSection.source} · 内容记录 SHA-256：${hash}`,
        };
        if(!onApply([compatibleSection],baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }
      setMessage(`已将“${built.appendixSection.title}”标准三线表写入独立附录章节，不占用主文档 65 页上限。`);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setComplianceWriting(false);
    }
  }
  async function activateTriangulationPreview(){
    if(triangulationLoading||triangulationMod)return;
    setTriangulationLoading(true);setError('');
    try{
      const loaded=await loadTriangulationModule();
      if(alive.current)setTriangulationMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setTriangulationLoading(false);
    }
  }
  async function copyTriangulationMarkdown(){
    let currentBundle=triangulationBundle;
    if(!currentBundle){
      const loaded=triangulationMod??(await loadTriangulationModule());
      if(alive.current)setTriangulationMod(loaded);
      currentBundle=loaded.buildMixedTriangulationAppendixFromContent(content,questionnaire);
    }
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(currentBundle.markdown);
        if(alive.current){
          setTriangulationCopyStatus(
            `已复制《${currentBundle.appendixSection.title}》标准三线表与方法学说明（Cohen's κ = ${currentBundle.triangulation.cohensKappa.toFixed(3)} · 互证完整率 ${(currentBundle.triangulation.concordanceRate*100).toFixed(1)}%）。`,
          );
        }
      }else if(alive.current){
        setTriangulationCopyStatus('当前环境不支持自动写入剪贴板，请展开下方三角互证说明全文手动复制。');
      }
    }catch{
      if(alive.current)setTriangulationCopyStatus('剪贴板写入未获授权，请展开下方三角互证说明全文手动复制。');
    }
  }
  async function writeTriangulationToAppendix(){
    if(disabled||busy||aiLoading||briefWriting||complianceWriting||triangulationWriting||operation.current)return;
    const baseSnapshot=JSON.stringify(content);
    setTriangulationWriting(true);setError('');setMessage('');
    try{
      const loaded=triangulationMod??(await loadTriangulationModule());
      if(alive.current)setTriangulationMod(loaded);
      const built=loaded.buildMixedTriangulationAppendixFromContent(content,questionnaire);
      if(!alive.current)return;
      if(onAppendTriangulation){
        if(!onAppendTriangulation(structuredClone(built.appendixSection),baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }else{
        const body=built.appendixSection.body.slice(0,11800);
        const title=built.appendixSection.title;
        const hash=await computeSha256Hex(JSON.stringify({kind:'claims',title,body}));
        if(!alive.current)return;
        const compatibleSection:ReportSection={
          id:`appendix-claims-${hash}`,
          title,
          body,
          source:`${built.appendixSection.source} · 内容记录 SHA-256：${hash}`,
        };
        if(!onApply([compatibleSection],baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }
      setMessage(`已将“${built.appendixSection.title}”标准三线表与方法学说明写入独立附录章节，不占用主文档 65 页上限。`);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setTriangulationWriting(false);
    }
  }
  async function activateCitationProvenance(){
    if(citationLoading||citationMod)return;
    setCitationLoading(true);setError('');
    try{
      const loaded=await loadCitationProvenanceModule();
      if(alive.current)setCitationMod(loaded);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setCitationLoading(false);
    }
  }
  async function copyCitationProvenanceMarkdown(){
    let currentLedger=citationLedger;
    if(!currentLedger){
      const loaded=citationMod??(await loadCitationProvenanceModule());
      if(alive.current)setCitationMod(loaded);
      currentLedger=loaded.buildCitationProvenanceLedger(content,questionnaire);
    }
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(currentLedger.markdown);
        if(alive.current){
          setCitationCopyStatus(
            `已复制《${currentLedger.ledgerFileName}》标准三线表与核验台账（引用覆盖 ${currentLedger.citedCount}/${currentLedger.referenceCount} · GB/T 7714 齐备率 ${currentLedger.gbtCompletenessPct.toFixed(1)}%）。`,
          );
        }
      }else if(alive.current){
        setCitationCopyStatus('当前环境不支持自动写入剪贴板，请展开下方引文溯源台账全文手动复制。');
      }
    }catch{
      if(alive.current)setCitationCopyStatus('剪贴板写入未获授权，请展开下方引文溯源台账全文手动复制。');
    }
  }
  async function writeCitationProvenanceToAppendix(){
    if(disabled||busy||aiLoading||briefWriting||complianceWriting||triangulationWriting||citationWriting||operation.current)return;
    const baseSnapshot=JSON.stringify(content);
    setCitationWriting(true);setError('');setMessage('');
    try{
      const loaded=citationMod??(await loadCitationProvenanceModule());
      if(alive.current)setCitationMod(loaded);
      const built=loaded.buildCitationProvenanceLedger(content,questionnaire);
      if(!alive.current)return;
      if(onAppendCitationProvenance){
        if(!onAppendCitationProvenance(structuredClone(built.appendixSection),baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }else{
        const body=built.appendixSection.body.slice(0,11800);
        const title=built.appendixSection.title;
        const hash=await computeSha256Hex(JSON.stringify({kind:'claims',title,body}));
        if(!alive.current)return;
        const compatibleSection:ReportSection={
          id:`appendix-claims-${hash}`,
          title,
          body,
          source:`${built.appendixSection.source} · 内容记录 SHA-256：${hash}`,
        };
        if(!onApply([compatibleSection],baseSnapshot)){
          setError('作品已变化或暂不可写入，请核对保存状态后重试。');
          return;
        }
      }
      setMessage(`已将“${built.appendixSection.title}”写入独立附录章节，不占用主文档 65 页上限。`);
    }catch(e){
      if(alive.current)setError((e as Error).message);
    }finally{
      if(alive.current)setCitationWriting(false);
    }
  }
  async function prepare(){
    const gate=latest.current;
    if(!alive.current||gate!==live||operation.current||gate.disabled||gate.aiLoading||gate.busy)return;
    latest.current=null;operation.current=true;const request=++generation.current;
    setBusy(true);setError('');setMessage('');setConfirmed(false);
    try{const value=await createEvidenceAppendixProposal(content,{projectId,aiLedger});if(alive.current&&generation.current===request)setProposal({signature,value});}
    catch(e){if(alive.current&&generation.current===request)setError((e as Error).message);}
    finally{operation.current=false;if(alive.current&&generation.current===request)setBusy(false);}
  }
  function toggle(kind:AppendixKind){
    const gate=latest.current;if(gate!==live||gate.disabled||gate.busy||gate.aiLoading)return;
    latest.current=null;setSelected(value=>value.includes(kind)?value.filter(k=>k!==kind):[...value,kind]);setConfirmed(false);setMessage('');
  }
  function confirm(value:boolean){
    const gate=latest.current;if(gate!==live||gate.disabled||gate.busy||gate.aiLoading||!gate.sections.length)return;
    latest.current=null;setConfirmed(value);
  }
  function refresh(){
    const gate=latest.current;if(gate!==live||gate.disabled||gate.busy||gate.aiLoading||!gate.onRefreshAi)return;
    latest.current=null;setConfirmed(false);gate.onRefreshAi();
  }
  function apply(){
    const gate=latest.current;
    if(!alive.current||gate!==live||operation.current||gate.signature!==signature||gate.proposal!==proposal||gate.selected!==selected||!gate.confirmed||gate.disabled||gate.busy||gate.aiLoading||!gate.sections.length||!gate.proposal||gate.proposal.signature!==gate.signature)return;
    // Consume before entering a parent callback, including a same-event replay.
    latest.current=null;
    try{
      if(!gate.onApply(structuredClone(gate.sections),gate.proposal.value.base)){setError('作品已变化或暂不可写入，请重新生成预览。');return;}
      setMessage(gate.newCount?`已添加 ${gate.newCount} 节附录。`:'所选附录已在报告中，保留现有内容。');setProposal(null);setConfirmed(false);setError('');
    }catch(e){setError((e as Error).message);}
  }
  const meterFillVar=volumeBudget.status==='exceeded'?'var(--wb-risk)':'var(--wb-accent)';
  return <details className={styles.panel}>
    <summary><span className={styles.mark} aria-hidden="true">≡</span><span><strong>证据附录</strong><small>来源与口径 · 智能辅助记录 · 政策内参专报 · 正附分卷核查</small></span><span className={styles.summaryAction}>整理成提案</span></summary>
    <div className={styles.body}>
      <header><div><span className={styles.kicker}>研究记录 · 随稿留存</span><h4>把依据随作品交代清楚</h4><p>根据当前保存的分析与发现整理。先核对，再选择加入哪些附录；原有章节保持完整。</p></div><div className={styles.headerActions}>{onRefreshAi&&<button type="button" disabled={disabled||busy||aiLoading} onClick={refresh}>{aiLoading?'正在更新辅助记录…':'更新辅助记录'}</button>}<button type="button" className={styles.primary} disabled={disabled||busy||aiLoading} onClick={()=>void prepare()}>{busy?'正在核对记录…':proposal?'重新生成预览':'生成附录预览'}</button></div></header>
      <div className={styles.coverage} aria-label="当前记录概况"><div><span>分析结果</span><b>{content.quality?.results.length??0}</b><small>按保存版本登记</small></div><div><span>研究发现</span><b>{content.quality?.findings.length??0}</b><small>保留确认与复核状态</small></div><div><span>智能辅助记录</span><b>{aiLoading?'…':aiSummary?.coverage==='partial'?aiSummary.records.length:'—'}</b><small>{aiLoading?'正在更新本人记录…':aiSummary?.coverage==='partial'?(aiSummary.scope?'仅含本人问卷提案最近 200 条，其他模块、队友与外部工具未覆盖':'仅含部分凭据，完整覆盖范围尚未核验'):'项目级使用凭据尚未接入'}</small></div></div>
      <div role="region" aria-label="第十七届正文65页上限与独立分卷附录合规核查" style={{marginTop:'14px',padding:'12px 14px',borderRadius:'9px',border:'1px solid var(--wb-line)',background:'var(--wb-surface)',display:'grid',gap:'8px'}}>
        <div style={{display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px'}}>
          <strong style={{fontSize:'12px'}}>第十七届正文 65 页上限与独立分卷附录合规核查</strong>
          <span style={{fontSize:'11px',color:volumeBudget.status==='exceeded'?'var(--wb-risk)':'var(--wb-accent)',fontVariantNumeric:'tabular-nums'}}>
            {volumeBudget.statusLabel} · 主文档正文约 {volumeBudget.mainEstimatedPages} / {volumeBudget.mainPageLimit} 页（{volumeBudget.mainUsagePct}%） · 独立附录分卷 {volumeBudget.appendixSectionCount} 节（约 {volumeBudget.appendixEstimatedPages} 页）
          </span>
        </div>
        <div aria-hidden="true" style={{height:'6px',borderRadius:'999px',background:'var(--wb-line)',overflow:'hidden'}}>
          <div style={{height:'100%',width:`${Math.min(100,Math.max(2,volumeBudget.mainUsagePct))}%`,background:meterFillVar}}/>
        </div>
        <p className={styles.footnote} style={{margin:0}}>{volumeBudget.splitAdvice}</p>
      </div>
      <details aria-label="致决策部门一页纸实证政策内参专报" style={{marginTop:'12px',padding:'12px 14px',borderRadius:'9px',border:'1px solid var(--wb-line)',background:'var(--wb-surface)'}}>
        <summary style={{cursor:'pointer',display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px',fontSize:'12px'}}>
          <strong>致决策部门一页纸实证政策内参专报（政企采纳备查件）</strong>
          <span style={{color:'var(--wb-accent)',fontSize:'11px'}}>
            {policyBrief?`${policyBrief.documentNumber} · 共 ${policyBrief.charCount} 字 · ${policyBrief.blindSafety.passed?'双盲匿名通过':'待核验脱敏'}`:'按需提炼主送部门 · 三条定量发现 · 30 天对照试点 · 止损红线'}
          </span>
        </summary>
        <div style={{display:'grid',gap:'10px',marginTop:'12px'}}>
          <div className={styles.headerActions} style={{justifyContent:'flex-start'}}>
            {!policyBrief&&(
              <button type="button" disabled={briefLoading} onClick={()=>void loadExecutiveBriefEngine()}>
                {briefLoading?'正在锻造政策内参…':'生成一页纸政策内参预览'}
              </button>
            )}
            <button type="button" onClick={()=>void copyPolicyBriefMarkdown()}>
              复制单页内参 Markdown
            </button>
            <button type="button" className={styles.primary} disabled={disabled||busy||aiLoading||briefWriting} onClick={()=>void writePolicyBriefToAppendix()}>
              {briefWriting?'正在写入独立附录…':'一键写入独立附录章节'}
            </button>
          </div>
          {briefCopyStatus&&<p role="status" className={styles.message} style={{margin:0}}>{briefCopyStatus}</p>}
          {policyBrief&&(
            <div style={{display:'grid',gap:'8px'}}>
              <div style={{padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',fontSize:'12px',lineHeight:1.75}}>
                <div><strong>专报标题：</strong>{cleanPreviewText(policyBrief.briefTitle)}（{policyBrief.documentNumber}）</div>
                <div><strong>主送部门：</strong>{cleanPreviewText(policyBrief.recipientDepartment)}</div>
                <div><strong>核心母洞察：</strong>{cleanPreviewText(policyBrief.motherInsight)}</div>
                <div><strong>30 天对照试点与止损红线：</strong>{cleanPreviewText(policyBrief.budgetAndStopLoss.stopLossRedline)}</div>
              </div>
              <details style={{fontSize:'12px'}}>
                <summary style={{cursor:'pointer',color:'var(--wb-accent)'}}>展开查看单页内参 Markdown 全文（{policyBrief.charCount} 字）</summary>
                <pre style={{margin:'8px 0 0',padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontFamily:'inherit',lineHeight:1.7}}>
                  {policyBrief.markdown}
                </pre>
              </details>
            </div>
          )}
        </div>
      </details>
      <details aria-label="双盲匿名核验与智能辅助工具规范使用说明" data-testid="evidence-blind-ai-compliance-panel" style={{marginTop:'12px',padding:'12px 14px',borderRadius:'9px',border:'1px solid var(--wb-line)',background:'var(--wb-surface)'}}>
        <summary style={{cursor:'pointer',display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px',fontSize:'12px'}}>
          <strong>双盲匿名核验与智能辅助工具规范使用说明（12 维深扫 · 五阶段标准三线表）</strong>
          <span style={{color:complianceLedger&&!complianceLedger.compliancePassed?'var(--wb-risk)':'var(--wb-accent)',fontSize:'11px'}}>
            {complianceLedger
              ? `12 维通过 ${complianceLedger.blindScanSummary.passedDimensions}/${complianceLedger.blindScanSummary.totalDimensions} · 5 阶段权责核定 · ${complianceLedger.compliancePassed?'合规受控':'含待复核项'}`
              : '按需执行 12 维双盲零泄露扫描 · 生成五阶段人机权责标准三线表'}
          </span>
        </summary>
        <div style={{display:'grid',gap:'10px',marginTop:'12px'}}>
          <div className={styles.headerActions} style={{justifyContent:'flex-start'}}>
            {!complianceLedger&&(
              <button type="button" disabled={complianceLoading} onClick={()=>void activateComplianceLedger()}>
                {complianceLoading?'正在核验双盲与权责台账…':'生成双盲与规范说明三线表预览'}
              </button>
            )}
            <button type="button" onClick={()=>void copyComplianceLedgerMarkdown()}>
              复制标准三线表与披露台账（.md）
            </button>
            <button type="button" className={styles.primary} disabled={disabled||busy||aiLoading||briefWriting||complianceWriting} onClick={()=>void writeComplianceLedgerToAppendix()}>
              {complianceWriting?'正在写入独立附录…':'一键写入独立附录卷'}
            </button>
          </div>
          {complianceCopyStatus&&<p role="status" className={styles.message} style={{margin:0}}>{complianceCopyStatus}</p>}
          {complianceLedger&&(
            <div style={{display:'grid',gap:'10px',fontSize:'12px',lineHeight:1.7}}>
              <div style={{padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)'}}>
                <div><strong>12 维双盲核验结论：</strong>{cleanPreviewText(complianceLedger.headline)}</div>
                <div><strong>数据与复核承诺：</strong>{cleanPreviewText(complianceLedger.dataIntegrityPledge.pledgeStatement)}</div>
              </div>
              <div style={{overflowX:'auto',background:'var(--wb-solid)',padding:'8px 10px',borderRadius:'7px',border:'1px solid var(--wb-line)'}}>
                <table aria-label="五阶段智能辅助工具权责边界标准三线表" style={{width:'100%',borderCollapse:'collapse',borderTop:'2px solid var(--wb-text)',borderBottom:'2px solid var(--wb-text)',fontSize:'11px'}}>
                  <thead>
                    <tr style={{borderBottom:'1px solid var(--wb-text)',textAlign:'left'}}>
                      {complianceLedger.boundaryTableHeaders.map((headerText,colIdx)=>(
                        <th key={colIdx} style={{padding:'6px 8px',fontWeight:600}}>{headerText}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {complianceLedger.responsibilityStages.map(stage=>(
                      <tr key={stage.id}>
                        <td style={{padding:'6px 8px',verticalAlign:'top',fontWeight:600}}>{stage.stageNumber}. {stage.stageLabel}</td>
                        <td style={{padding:'6px 8px',verticalAlign:'top'}}>{stage.toolBoundary}</td>
                        <td style={{padding:'6px 8px',verticalAlign:'top'}}>{stage.humanVerificationDuty}</td>
                        <td style={{padding:'6px 8px',verticalAlign:'top',color:stage.complianceStatus==='合规受控'?'var(--wb-accent)':'var(--wb-risk)'}}>{stage.complianceStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details style={{fontSize:'12px'}}>
                <summary style={{cursor:'pointer',color:'var(--wb-accent)'}}>展开查看完整披露台账 Markdown 原文（{complianceLedger.ledgerFileName}）</summary>
                <pre style={{margin:'8px 0 0',padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontFamily:'inherit',lineHeight:1.7}}>
                  {complianceLedger.markdown}
                </pre>
              </details>
            </div>
          )}
        </div>
      </details>
      <details aria-label="附录 质性深访三级编码与定量实证路径三角互证对照表" data-testid="evidence-mixed-triangulation-panel" style={{marginTop:'12px',padding:'12px 14px',borderRadius:'9px',border:'1px solid var(--wb-line)',background:'var(--wb-surface)'}}>
        <summary style={{cursor:'pointer',display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px',fontSize:'12px'}}>
          <strong>附录 质性深访三级编码与定量实证路径三角互证对照表（1:1 混合互证）</strong>
          <span style={{color:triangulationBundle&&!triangulationBundle.triangulation.triangulationPassed?'var(--wb-risk)':'var(--wb-accent)',fontSize:'11px'}}>
            {triangulationBundle
              ? `Cohen's κ = ${triangulationBundle.triangulation.cohensKappa.toFixed(3)} · 互证完整率 ${(triangulationBundle.triangulation.concordanceRate*100).toFixed(1)}% · ${triangulationBundle.triangulation.triangulationPassed?'混合互证闭环达标':'含待追踪分歧'}`
              : "按需提炼开放/主轴/选择性三级编码 · Cohen's κ 信度与 BH-FDR 定量路径 1:1 互证三线表"}
          </span>
        </summary>
        <div style={{display:'grid',gap:'10px',marginTop:'12px'}}>
          <div className={styles.headerActions} style={{justifyContent:'flex-start'}}>
            {!triangulationBundle&&(
              <button type="button" disabled={triangulationLoading} onClick={()=>void activateTriangulationPreview()}>
                {triangulationLoading?'正在编织三角互证矩阵…':'生成质性定量三角互证三线表预览'}
              </button>
            )}
            <button type="button" onClick={()=>void copyTriangulationMarkdown()}>
              复制三角互证三线表与方法说明（.md）
            </button>
            <button type="button" className={styles.primary} disabled={disabled||busy||aiLoading||briefWriting||complianceWriting||triangulationWriting} onClick={()=>void writeTriangulationToAppendix()}>
              {triangulationWriting?'正在写入独立附录…':'一键生成/更新三角互证附录节'}
            </button>
          </div>
          {triangulationCopyStatus&&<p role="status" className={styles.message} style={{margin:0}}>{triangulationCopyStatus}</p>}
          {triangulationBundle&&(
            <div style={{display:'grid',gap:'10px',fontSize:'12px',lineHeight:1.7}}>
              <div style={{padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)'}}>
                <div><strong>核心选择性范畴：</strong>{cleanPreviewText(triangulationBundle.triangulation.selectiveCoreTheme)}（章节标识：{triangulationBundle.appendixSection.id}）</div>
                <div><strong>方法学互证说明：</strong>{cleanPreviewText(triangulationBundle.triangulation.nonCausalInterpretation)}</div>
              </div>
              <div style={{overflowX:'auto',background:'var(--wb-solid)',padding:'8px 10px',borderRadius:'7px',border:'1px solid var(--wb-line)'}}>
                <table aria-label="质性三级编码与定量路径三角互证标准三线表" style={{width:'100%',borderCollapse:'collapse',borderTop:'2px solid var(--wb-text)',borderBottom:'2px solid var(--wb-text)',fontSize:'11px'}}>
                  <thead>
                    <tr style={{borderBottom:'1px solid var(--wb-text)',textAlign:'left'}}>
                      {triangulationBundle.triangulation.headers.map((headerText,colIdx)=>(
                        <th key={colIdx} style={{padding:'6px 8px',fontWeight:600}}>{headerText}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {triangulationBundle.triangulation.rows.map((rowCells,rowIdx)=>(
                      <tr key={rowIdx} style={rowIdx===triangulationBundle.triangulation.rows.length-1?{borderTop:'1px solid var(--wb-line)',fontWeight:600}:undefined}>
                        {rowCells.map((cellText,cellIdx)=>(
                          <td key={cellIdx} style={{padding:'6px 8px',verticalAlign:'top'}}>{cellText}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details style={{fontSize:'12px'}}>
                <summary style={{cursor:'pointer',color:'var(--wb-accent)'}}>展开查看完整附录 Markdown 原文（{triangulationBundle.appendixSection.title}）</summary>
                <pre style={{margin:'8px 0 0',padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontFamily:'inherit',lineHeight:1.7}}>
                  {triangulationBundle.markdown}
                </pre>
              </details>
            </div>
          )}
        </div>
      </details>
      <details aria-label="附录 参考文献著录规范与引文溯源核验台账" data-testid="evidence-citation-provenance-panel" style={{marginTop:'12px',padding:'12px 14px',borderRadius:'9px',border:'1px solid var(--wb-line)',background:'var(--wb-surface)'}}>
        <summary style={{cursor:'pointer',display:'flex',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:'8px',fontSize:'12px'}}>
          <strong>附录 参考文献著录规范与引文溯源核验台账（GB/T 7714—2015 · 零孤儿闭环）</strong>
          <span style={{color:citationLedger&&!citationLedger.passed?'var(--wb-risk)':'var(--wb-accent)',fontSize:'11px'}}>
            {citationLedger
              ? `1:1 引用 ${citationLedger.citedCount}/${citationLedger.referenceCount}（${citationLedger.coveragePct.toFixed(1)}%） · GB/T 7714 齐备 ${citationLedger.gbtCompletenessPct.toFixed(1)}% · ${citationLedger.statusLabel}`
              : '按需核验行内引文与著录表 1:1 闭环、顺序编码单调递增、GB/T 7714 要素与防伪造占位引文'}
          </span>
        </summary>
        <div style={{display:'grid',gap:'10px',marginTop:'12px'}}>
          <div className={styles.headerActions} style={{justifyContent:'flex-start'}}>
            {!citationLedger&&(
              <button type="button" disabled={citationLoading} onClick={()=>void activateCitationProvenance()}>
                {citationLoading?'正在核验引文溯源…':'生成参考文献引文溯源三线表预览'}
              </button>
            )}
            <button type="button" onClick={()=>void copyCitationProvenanceMarkdown()}>
              复制引文溯源三线表与核验台账（.md）
            </button>
            <button type="button" className={styles.primary} disabled={disabled||busy||aiLoading||briefWriting||complianceWriting||triangulationWriting||citationWriting} onClick={()=>void writeCitationProvenanceToAppendix()}>
              {citationWriting?'正在写入独立附录…':'一键生成/更新引文溯源附录节'}
            </button>
          </div>
          {citationCopyStatus&&<p role="status" className={styles.message} style={{margin:0}}>{citationCopyStatus}</p>}
          {citationLedger&&(
            <div style={{display:'grid',gap:'10px',fontSize:'12px',lineHeight:1.7}}>
              <div style={{padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)'}}>
                <div><strong>GB/T 7714—2015 核验结论：</strong>{cleanPreviewText(citationLedger.statusLabel)}（章节标识：{citationLedger.appendixSection.id}）</div>
                <div><strong>引文闭环与排序摘要：</strong>{cleanPreviewText(citationLedger.summaryText)}</div>
              </div>
              {citationLedger.warnings.length>0&&(
                <div role="alert" aria-label="引文溯源与著录规范预警清单" style={{display:'grid',gap:'4px',padding:'8px 10px',borderRadius:'7px',border:'1px solid var(--wb-risk)',background:'var(--wb-solid)',color:'var(--wb-risk)'}}>
                  {citationLedger.warnings.map((warnItem,idx)=>(
                    <div key={`${warnItem.code}-${idx}`}>
                      <strong>{cleanPreviewText(warnItem.location)}：</strong>
                      {cleanPreviewText(warnItem.message)} 建议：{cleanPreviewText(warnItem.suggestion)}
                    </div>
                  ))}
                </div>
              )}
              {citationLedger.rows.length>0&&(
                <div style={{overflowX:'auto',background:'var(--wb-solid)',padding:'8px 10px',borderRadius:'7px',border:'1px solid var(--wb-line)'}}>
                  <table aria-label="参考文献GB7714著录与引文溯源标准三线表" style={{width:'100%',borderCollapse:'collapse',borderTop:'2px solid var(--wb-text)',borderBottom:'2px solid var(--wb-text)',fontSize:'11px'}}>
                    <thead>
                      <tr style={{borderBottom:'1px solid var(--wb-text)',textAlign:'left'}}>
                        {citationLedger.tableHeaders.map((headerText,colIdx)=>(
                          <th key={colIdx} style={{padding:'6px 8px',fontWeight:600}}>{headerText}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {citationLedger.rows.map((rowCells,rowIdx)=>(
                        <tr key={rowIdx} style={{borderTop:'1px solid var(--wb-line)'}}>
                          {rowCells.map((cellText,cellIdx)=>(
                            <td key={cellIdx} style={{padding:'6px 8px',verticalAlign:'top',fontWeight:cellIdx===0||cellIdx===6?600:400,color:cellIdx===6?(cellText==='合规闭环'?'var(--wb-accent)':'var(--wb-risk)'):undefined}}>
                              {cellText}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <details style={{fontSize:'12px'}}>
                <summary style={{cursor:'pointer',color:'var(--wb-accent)'}}>展开查看完整核验台账 Markdown 原文（{citationLedger.ledgerFileName}）</summary>
                <pre style={{margin:'8px 0 0',padding:'10px 12px',borderRadius:'7px',border:'1px solid var(--wb-line)',background:'var(--wb-solid)',whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontFamily:'inherit',lineHeight:1.7}}>
                  {citationLedger.markdown}
                </pre>
              </details>
            </div>
          )}
        </div>
      </details>
      {error&&<p role="alert" className={styles.error}>{cleanPreviewBody(error)}</p>}
      {message&&<p role="status" aria-live="polite" className={styles.message}>{message}</p>}
      {proposal&&<div ref={previewReveal} className={styles.preview}>
        {!current?<p role="status" className={styles.stale}>作品或记录已变化，请重新生成后确认。</p>:<>
          <fieldset className={styles.choices} disabled={disabled||busy||aiLoading}><legend>加入报告的内容</legend>{kinds.map((kind,index)=><label key={kind} data-selected={selected.includes(kind)}><input type="checkbox" aria-label={`选择将“${appendixDisplayLabel(kind)}”加入报告`} checked={selected.includes(kind)} onChange={()=>toggle(kind)}/><span><b>{String(index+1).padStart(2,'0')}</b><strong>{appendixDisplayLabel(kind)}</strong><small>{proposal.value.groups[kind].length} 节</small></span></label>)}</fieldset>
          <div className={styles.reader}><nav aria-label="附录预览类别">{kinds.map(kind=><button key={kind} type="button" aria-label={`预览${appendixDisplayLabel(kind)}`} aria-pressed={active===kind} onClick={()=>setActive(kind)}>{appendixDisplayLabel(kind)}</button>)}</nav><div className={styles.pages}>{proposal.value.sections.filter(s=>proposal.value.groups[active].includes(s.id)).map(s=><article key={s.id}><h5>{cleanPreviewText(s.title)}</h5><p>{cleanPreviewBody(s.body)}</p><footer>{cleanPreviewBody(s.source)}</footer></article>)}</div></div>
          {proposal.value.coverage.legacyReceiptCount>0&&<p role="status" className={styles.gap}>{proposal.value.coverage.legacyReceiptCount} 项历史结果缺少计算凭据，附录已标出未登记项。</p>}
          <div className={styles.apply}><label><input type="checkbox" aria-label={`确认已核对所选 ${sections.length} 节附录并追加到报告`} checked={confirmed} disabled={disabled||busy||aiLoading||!sections.length} onChange={e=>confirm(e.target.checked)}/><span>我已核对所选 {sections.length} 节，确认追加到报告。</span></label><button type="button" className={styles.primary} disabled={!confirmed||disabled||busy||aiLoading||!sections.length} onClick={apply}>{newCount?`添加 ${newCount} 节附录`:'核对已添加附录'}</button></div>
          <p className={styles.footnote}>相同版本会识别为已添加；修改过的同名记录保留原文。应用后可在报告中自由调整与撤销。</p>
        </>}
      </div>}
    </div>
  </details>;
}
