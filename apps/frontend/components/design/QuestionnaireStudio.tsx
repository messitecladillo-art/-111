"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ANALYSIS_PLANS, DESIGN_LIMITS, QUESTION_TYPES, designDictionary, exampleQuestionnaire, newQuestion, newQuestionnaire, nextVariable, parseBoundDraft, parseQuestionnaire, questionDirectory, questionIsMapped, questionnaireIssues, questionnaireText, routeDependencies, visibleQuestionIds, type DesignQuestion, type Questionnaire, type QuestionType, type QuestionFilter } from "@/lib/questionnaire";
import styles from "./QuestionnaireStudio.module.css";
import QuestionBlocks from "./QuestionBlocks";
import QuestionnairePlatformExport from "./QuestionnairePlatformExport";
import ResearchMaterialLibrary from "../research/ResearchMaterialLibrary";
import { appendMaterialQuestionGroup } from "@/lib/research-materials";
import {canonical,type DesignSnapshot} from '@/lib/questionnaire-mapping';
import DiagnosisBriefProposal from './DiagnosisBriefProposal';
import type { DiagnosisBriefSource } from '@/lib/diagnosis-actions';
import QuestionnaireLibrary from './QuestionnaireLibrary';
import type {QuestionnaireRepairOrigin} from '@/lib/questionnaire-library';
import {parseQuestionnaireLibraryContent} from '@/lib/questionnaire-library';
import {initialRevisionHistory,commitQuestionnaireRevision,commitTopicQuestionnaireRevision,revisionSnapshot,travelQuestionnaireRevision,type QuestionnaireRevisionHistory} from '@/lib/questionnaire-revision';
import type {TopicQuestionnaireBinding} from '@/lib/topic-questionnaire';
import type {TopicBindingRestoreOrigin} from '@/lib/topic-questionnaire-api';
import type {AgentQuestionnaireProposal} from '@/lib/agent-questionnaire-proposal';
import type {EditorContent} from '@/lib/editor-model';
import type {MixedMethodsTriangulationResult} from '@/lib/fdr-and-triangulation-weaver';
import type {QuestionnaireCodebook} from '@/lib/questionnaire-codebook';
import type {QuestionnaireRedTeamResult} from '@/lib/questionnaire-redteam';
import {useHostedSession} from '../hosted/HostedSession';
import {useContentReveal,useKeyedListMotion} from '@/components/motion/useWorkspaceMotion';

type TriangulationBuildFn = typeof import('@/lib/fdr-and-triangulation-weaver')['buildStudyTriangulationMatrix'];
type TriangulationUpsertFn = typeof import('@/lib/fdr-and-triangulation-weaver')['upsertMixedTriangulationAppendix'];
let cachedRedTeamAudit: ((value: unknown) => QuestionnaireRedTeamResult) | null = null;
let cachedCodebookBuilder: ((value: Questionnaire) => QuestionnaireCodebook) | null = null;
let cachedTriangulationBuilder: TriangulationBuildFn | null = null;
let cachedTriangulationUpsert: TriangulationUpsertFn | null = null;

type History = QuestionnaireRevisionHistory;
const initial = (): History => initialRevisionHistory(newQuestionnaire());
const cleanDisplay = (value: string) => value.replace(/[「『]/gu, "“").replace(/[」』]/gu, "”").replace(/^【([^】]+)】\s*/u, "$1，").replace(/【([^】]*)】/gu, "$1").replace(/[【】{}]/gu, "");

function isBlankInitialQuestionnaire(d: Questionnaire): boolean {
  if (d.questions.length > 1) return false;
  const first = d.questions[0];
  if (first && (first.text.trim() || first.construct.trim())) return false;
  const title = d.title.trim();
  return !title || title === "未命名问卷设计";
}

function hasSubstantiveReportContent(c: EditorContent | null | undefined): boolean {
  if (!c) return false;
  if (
    c.coverImage ||
    c.frameImage ||
    (c.illustrations?.length ?? 0) > 0 ||
    (c.quality?.results?.length ?? 0) > 0 ||
    (c.quality?.findings?.length ?? 0) > 0 ||
    (c.references?.length ?? 0) > 0
  ) {
    return true;
  }
  const title = (c.title ?? "").trim();
  const proseChars = (c.report ?? []).reduce(
    (sum, sec) =>
      sum +
      (sec.body ?? "").trim().length +
      (sec.blocks ?? []).reduce((n, b) => n + (b.text ?? "").trim().length, 0),
    0,
  );
  if (title && title !== "我的市场调查研究" && proseChars > 0) return true;
  return proseChars >= 500;
}

function synthesizeStudyQuestionnaireFromReport(
  c: EditorContent,
  hintConstructs?: readonly string[],
): Questionnaire {
  const base = newQuestionnaire();
  const cleanTitle = cleanDisplay((c.title ?? "").trim()) || "专题市场调查研究";
  base.title = cleanTitle.endsWith("问卷")
    ? cleanTitle.slice(0, 150)
    : cleanTitle.endsWith("调查")
      ? `${cleanTitle.slice(0, 146)}问卷`
      : `${cleanTitle.slice(0, 140)}调查问卷`;
  base.objective = `围绕“${cleanTitle.slice(0, 80)}”开展多维构念测量、关键驱动路径识别与分群治理诊断`;
  base.population = "符合研究界定范围的目标受访群体及潜在参与对象";
  base.geography = "研究方案抽样框覆盖街道社区与目标样本采集区域";
  base.period = "近 6 个月内的真实接触体验与持续参与意愿";
  base.recruitment = "采用分层多阶段概率抽样与线上线下结构化拦截采集相结合";
  base.introduction = "您好，我们是匿名参赛调研团队。本问卷旨在了解真实服务体验与改进需求，全程匿名填写，数据仅作统计建模分析，预计耗时 5 至 8 分钟，您可随时自愿退出。";
  base.pilotNotes = "已完成前哨半结构化访谈三级扎根构念提炼与小样本预调查信效度纯化核验。";

  const skipVarRe = /^(?:样本编号|编号|序号|性别|年龄|学历|收入|职业|月均|地区|城市|时长|耗时)$/u;
  const constructs: string[] = [];
  const pushConstruct = (raw: string | undefined) => {
    const cleaned = cleanDisplay((raw ?? "").trim())
      .replace(/^(?:Q\d+[._、\s-]*|\d+[._、\s-]*)/iu, "")
      .split(/[：:—–-]/u)[0]
      .trim()
      .slice(0, 18);
    if (cleaned.length >= 2 && !skipVarRe.test(cleaned) && !constructs.includes(cleaned)) {
      constructs.push(cleaned);
    }
  };
  for (const hc of hintConstructs ?? []) {
    pushConstruct(hc);
    if (constructs.length >= 4) break;
  }
  if (constructs.length < 4) {
    for (const snap of c.quality?.results ?? []) {
      for (const v of snap.variables ?? []) {
        pushConstruct(v);
        if (constructs.length >= 4) break;
      }
      if (constructs.length >= 4) break;
    }
  }
  for (const fallback of ["服务流程便捷感知", "信息与价格透明度", "履约响应可靠感知", "场景制度信任保障"]) {
    if (constructs.length >= 4) break;
    pushConstruct(fallback);
  }
  const selectedConstructs = constructs.slice(0, 4);

  const questions: DesignQuestion[] = [
    {
      ...newQuestion("sync-q1", "Q1"),
      text: "近半年内您是否实际接触、使用或体验过本研究关注的目标服务或场景",
      type: "single",
      required: true,
      purpose: "screening",
      researchQuestion: "",
      construct: "目标人群甄别",
      analysis: "routing",
      decisionUse: "区分核心体验样本与潜在观望群体并执行跳题路由",
      source: "依据研究范围界定自编",
      choices: [
        { code: "1", label: "近半年内多次实际体验" },
        { code: "2", label: "近半年内偶尔体验过 1 至 2 次" },
        { code: "3", label: "知晓相关服务但尚未实际体验" },
      ],
    },
    {
      ...newQuestion("sync-q2", "Q2"),
      text: "您的周岁年龄段分布",
      type: "single",
      required: true,
      purpose: "background",
      researchQuestion: "核验样本年龄结构代表性",
      construct: "人口学特征",
      analysis: "description",
      decisionUse: "用于事后分层权重校准与代际异质性分组对比",
      source: "人口统计标准分段",
      choices: [
        { code: "1", label: "18至29岁" },
        { code: "2", label: "30至44岁" },
        { code: "3", label: "45至59岁" },
        { code: "4", label: "60岁及以上" },
      ],
    },
    {
      ...newQuestion("sync-q3", "Q3"),
      text: "您的月均可支配收入或常规月度支出区间",
      type: "single",
      required: true,
      purpose: "background",
      researchQuestion: "评估支付承受力与消费分层差异",
      construct: "人口学特征",
      analysis: "comparison",
      decisionUse: "支撑多亚组异质性检验与梯度定价方案设计",
      source: "居民收支调查通用口径",
      choices: [
        { code: "1", label: "3000元以下" },
        { code: "2", label: "3000至6000元（不含6000）" },
        { code: "3", label: "6000至10000元（不含10000）" },
        { code: "4", label: "10000元及以上" },
      ],
    },
  ];

  const facetTemplates = [
    (dim: string) => `在实际接触过程中，“${dim}”的整体表现能够较好满足您的预期需求`,
    (dim: string) => `从日常使用细节来看，“${dim}”具有清晰稳定且易于感知的服务水准`,
    (dim: string, isRev: boolean) =>
      isRev
        ? `在日常体验中，“${dim}”经常出现流程繁琐或衔接不畅的困扰`
        : `对比同类替代选择，“${dim}”展现出值得持续信赖的竞争优势`,
  ];

  let qNum = 4;
  selectedConstructs.forEach((dim, cIdx) => {
    for (let itemIdx = 0; itemIdx < 3; itemIdx += 1) {
      const isRev = cIdx === 0 && itemIdx === 2;
      questions.push({
        ...newQuestion(`sync-q${qNum}`, `Q${qNum}`),
        text: facetTemplates[itemIdx](dim, isRev),
        type: "likert",
        required: true,
        purpose: "research",
        researchQuestion: `测量潜变量“${dim}”的操作化表现及内部一致性`,
        construct: dim,
        analysis: "measurement",
        decisionUse: `纳入验证性因子分析、结构路径检验与优先改进矩阵诊断`,
        source: "结合前哨深访主轴编码与成熟量表跨情境改编",
        choices: [],
        min: 1,
        max: 5,
        minLabel: "非常不同意",
        maxLabel: "非常同意",
        reverse: isRev,
      });
      qNum += 1;
    }
  });

  questions.push({
    ...newQuestion(`sync-q${qNum}`, `Q${qNum}`),
    text: "综合各项感知维度，您对目标服务的总体满意度及未来持续参与推荐意愿",
    type: "likert",
    required: true,
    purpose: "research",
    researchQuestion: "评估总体满意度与持续参与意愿核心结果水平",
    construct: "综合满意与持续意愿",
    analysis: "association",
    decisionUse: "作为多元回归、四向中介分解与准实验效应评估的核心因变量",
    source: "顾客满意度经典量表改编",
    choices: [],
    min: 1,
    max: 5,
    minLabel: "非常不满意",
    maxLabel: "非常满意",
    reverse: false,
  });

  base.questions = questions;
  return parseQuestionnaire(JSON.stringify(base));
}
function download(value: string, name: string, mime: string) {
  const url = URL.createObjectURL(new Blob([value], { type: mime }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type NumericDrafts=Record<string,{questionId:string;field:'min'|'max';raw:string;error:string}>;
type SessionDesignDraft={history:History;numericDrafts:NumericDrafts;activeId:string;editRevision?:number};
export type HostedDesignLoad = {id:string;design:Questionnaire;topicBinding?:TopicQuestionnaireBinding|null;topicRestoreOrigin?:TopicBindingRestoreOrigin|null;expectedEditRevision?:number;expectedBefore?:string;applicationVersionId?:string;metadataOnly?:boolean};
export type HostedDesignBridge = { initialDesign: Questionnaire; initialBinding?:TopicQuestionnaireBinding|null; initialRestoreOrigin?:TopicBindingRestoreOrigin|null; writable?:boolean; cacheKey?:string; load?:HostedDesignLoad; savedFingerprint?:string; savedBinding?:TopicQuestionnaireBinding|null; onLoaded?:(id:string,accepted:boolean)=>void; onEdit?:()=>void; onDetachProposal?: () => void };
function cachedHistory(value:History|undefined):History|undefined {try{if(!value)return;const copy=(r:History['present'])=>revisionSnapshot(r.content,r.repairOrigin,r.topicBinding??null,r.topicRestoreOrigin??null);return{past:value.past.slice(-DESIGN_LIMITS.history).map(copy),present:copy(value.present),future:value.future.slice(0,DESIGN_LIMITS.history).map(copy)};}catch{return;}}
export default function QuestionnaireStudio({onSnapshot,onAnalyze,briefSource,onBriefHandled,agentProposal,onAgentHandled,onAgentApplied,localOnly=false,hosted,initialDesign=null,content=null,onUpdateReport}:{initialDesign?:Questionnaire|null;content?:EditorContent|null;onUpdateReport?:(next:EditorContent,message?:string)=>void;onSnapshot?:(value:DesignSnapshot)=>void;onAnalyze?:(value:DesignSnapshot)=>void;briefSource?:DiagnosisBriefSource|null;onBriefHandled?:()=>void;agentProposal?:AgentQuestionnaireProposal|null;onAgentHandled?:()=>void;onAgentApplied?:(value:AgentQuestionnaireProposal)=>void;localOnly?:boolean;hosted?:HostedDesignBridge}={}) {
  const session=useHostedSession();
  // Read once at mount; state rather than a ref so the initializers below may use it during render.
  const [cached]=useState(()=>(hosted?.cacheKey?session.getDraft(hosted.cacheKey):undefined) as SessionDesignDraft|undefined);
  const [history, setHistory] = useState<History>(()=>cachedHistory(cached?.history)||(hosted?initialRevisionHistory(hosted.initialDesign,hosted.initialBinding??null,hosted.initialRestoreOrigin??null):initialDesign?initialRevisionHistory(initialDesign):initial()));
  const [activeId, setActiveId] = useState(()=>cached?.activeId||hosted?.initialDesign.questions[0]?.id || initialDesign?.questions[0]?.id || "initial-question");
  const [reading, setReading] = useState(false);
  const [composing,setComposing]=useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [view, setView] = useState<"assemble" | "edit" | "review">("edit");
  const [preview, setPreview] = useState<"current" | "all" | "route">("current");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<QuestionFilter>("all");
  const [reviewFilter, setReviewFilter] = useState<"all" | "blocker" | "review">("all");
  const [mobilePane, setMobilePane] = useState<"edit" | "preview">("edit");
  const [focusRequest, setFocusRequest] = useState<{questionId: string; code: string; sequence: number} | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null), cancelConfirm = useRef<HTMLButtonElement>(null);
  const confirmOperation = useRef<{resolve: (answer: boolean)=>void; revision: number; returnFocus: HTMLElement | null} | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const {setUnsaved,cacheDraft}=session, isHosted=!!hosted, userId=session.session?.user?.id;
  const cacheKey=hosted?.cacheKey, savedFingerprint=hosted?.savedFingerprint, hostedLoad=hosted?.load, onLoaded=hosted?.onLoaded;
  useEffect(()=>{if(localOnly&&!isHosted)setUnsaved('local-questionnaire',dirty);return()=>{if(!isHosted)setUnsaved('local-questionnaire',false);};},[dirty,localOnly,isHosted,setUnsaved]);
  const [previewRevision,setPreviewRevision]=useState(cached?.editRevision??0);
  const [libraryResetKey,setLibraryResetKey]=useState(0);
  const libraryIdentity=useRef(0);
  function detachLibrary(){libraryIdentity.current++;setLibraryResetKey(libraryIdentity.current);}
  const [numericDrafts, setNumericDrafts] = useState<NumericDrafts>(()=>cached?.numericDrafts||{});
  const editRevision = useRef(cached?.editRevision??0), readEpoch = useRef(0);
  const liveHosted=useRef(hosted),liveHistory=useRef(history),inputPending=useRef(false);
  useLayoutEffect(()=>{liveHosted.current=hosted;liveHistory.current=history;},[hosted,history]);
  const agentProposalRef=useRef(agentProposal);
  useLayoutEffect(()=>{agentProposalRef.current=agentProposal;},[agentProposal]);
  function markEdit(){const revision=editRevision.current+1;editRevision.current=revision;liveHosted.current?.onEdit?.();setPreviewRevision(revision);}
  const input = useRef<HTMLInputElement>(null);
  const variableInput = useRef<HTMLInputElement>(null), pendingFocus = useRef(false);
  const editorRef = useRef<HTMLDivElement>(null), briefRef = useRef<HTMLDetailsElement>(null);
  // Dropdown menus are <details>; close them once an item is chosen, on an outside click and on Escape.
  const closeMenuAfterAction = (event: React.MouseEvent<HTMLDivElement>) => { if ((event.target as HTMLElement).closest('button')) event.currentTarget.closest('details')?.removeAttribute('open'); };
  useEffect(() => {
    const close = (keep: EventTarget | null) => document.querySelectorAll<HTMLDetailsElement>('details[data-menu][open]').forEach(menu => { if (!(keep instanceof Node && menu.contains(keep))) menu.open = false; });
    const onPointer = (event: PointerEvent) => close(event.target);
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(null); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, []);
  const design = history.present.content;
  const repairOrigin = history.present.repairOrigin;
  const topicBinding=history.present.topicBinding??null,topicRestoreOrigin=history.present.topicRestoreOrigin??null;
  const active = design.questions.find(q => q.id === activeId) || design.questions[0];
  const activeIndex = active ? design.questions.findIndex(q => q.id === active.id) : -1;
  const issues = useMemo(() => questionnaireIssues(design), [design]);
  const visible = useMemo(() => new Set(visibleQuestionIds(design, answers)), [design, answers]);
  const blockers = issues.filter(i => i.level === "blocker");
  const pendingNumbers = Object.entries(numericDrafts).filter(([,draft])=>draft.error);
  const hasPendingNumbers=pendingNumbers.length>0;
  const pendingInput=hasPendingNumbers||reading||!!confirmation||composing;
  useLayoutEffect(()=>{inputPending.current=pendingInput;},[pendingInput]);
  useLayoutEffect(()=>{if(cacheKey&&userId)cacheDraft(cacheKey,{history,numericDrafts,activeId,editRevision:previewRevision},pendingInput||savedFingerprint!==parseQuestionnaireLibraryContent(design).serialized||canonical(hosted?.savedBinding??null)!==canonical(topicBinding),userId);},[history,numericDrafts,activeId,pendingInput,design,topicBinding,previewRevision,cacheKey,savedFingerprint,userId,cacheDraft,hosted?.savedBinding]);
  useLayoutEffect(()=>{onSnapshot?.(isHosted?{design,pending:pendingInput,topicBinding,topicRestoreOrigin,editRevision:previewRevision}:{design,pending:pendingInput});},[design,pendingInput,topicBinding,topicRestoreOrigin,previewRevision,onSnapshot,isHosted]);
  const publicationAck=useRef<{id:string;signature:string;editRevision:number}|null>(null);
  // Positive acknowledgement follows this render's history cache and paired snapshot publication.
  useLayoutEffect(()=>{
    const pending=publicationAck.current;if(!pending)return;
    publicationAck.current=null;
    const accepted=liveHosted.current?.writable!==false&&!pendingInput&&editRevision.current===pending.editRevision&&canonical(history.present)===pending.signature;
    if(!accepted)setError('载入后又出现新编辑或未完成输入，已保留当前内容，请核对保存结果。');
    liveHosted.current?.onLoaded?.(pending.id,accepted);
  },[history,previewRevision,pendingInput]);
  const loadedIntent=useRef('');
  useEffect(()=>{
    if(!hostedLoad || hostedLoad.id===loadedIntent.current)return;
    loadedIntent.current=hostedLoad.id;
    const live=liveHistory.current;
    if(liveHosted.current?.writable===false||inputPending.current||hostedLoad.expectedEditRevision!==undefined&&hostedLoad.expectedEditRevision!==editRevision.current||hostedLoad.expectedBefore!==undefined&&hostedLoad.expectedBefore!==canonical({design:live.present.content,binding:live.present.topicBinding??null})){
      setError('载入前已有新编辑或未完成输入，已保留当前内容，请重新核对保存结果。');onLoaded?.(hostedLoad.id,false);return;
    }
    try{
      const safe=parseQuestionnaire(JSON.stringify(hostedLoad.design));
      const binding=hostedLoad.topicBinding===undefined?live.present.topicBinding??null:hostedLoad.topicBinding,origin=hostedLoad.topicRestoreOrigin===undefined?live.present.topicRestoreOrigin??null:hostedLoad.topicRestoreOrigin;
      const next=hostedLoad.metadataOnly?{...live,present:revisionSnapshot(live.present.content,live.present.repairOrigin,binding,origin)}:hostedLoad.applicationVersionId&&binding?commitTopicQuestionnaireRevision(live,safe,binding,hostedLoad.applicationVersionId):commitQuestionnaireRevision(live,safe,null,binding,origin);
      publicationAck.current={id:hostedLoad.id,signature:canonical(next.present),editRevision:editRevision.current+1};
      setHistory(next);markEdit();setNumericDrafts({});setAnswers({});setDirty(true);setActiveId(safe.questions[0]?.id||'');setNotice('已载入内容与来源绑定；可一起撤销恢复。');
    }catch(cause){setError(cause instanceof Error?cause.message:'载入未完成，当前设计已保留。');onLoaded?.(hostedLoad.id,false);}
  },[hostedLoad,onLoaded]);
  // When the design comes back to the saved version, it is clean again (adjusted during render, not in an effect).
  const savedMatch=useMemo(()=>!!hosted&&hosted.savedFingerprint===parseQuestionnaireLibraryContent(design).serialized&&canonical(hosted.savedBinding??null)===canonical(topicBinding)&&!pendingInput,[hosted,design,topicBinding,pendingInput]);
  const [lastSavedMatch,setLastSavedMatch]=useState(savedMatch);
  if(savedMatch!==lastSavedMatch){setLastSavedMatch(savedMatch);if(savedMatch)setDirty(false);}
  const activeIssueId = active ? `design-${active.id}-issues` : undefined;
  const hasIssue = (...codes: string[]) => issues.some(i=>i.questionId===active?.id && codes.includes(i.code));
  const mapped = design.questions.filter(questionIsMapped).length;
  const directory = questionDirectory(design, query, filter, pendingNumbers.map(([,d])=>d.questionId));
  const directoryMotion = useKeyedListMotion<HTMLDivElement>({ids:directory.map(entry=>entry.question.id),activeId:active?.id,enabled:view==='edit'});
  const viewMotion = useKeyedListMotion<HTMLDivElement>({ids:['edit','assemble','review'],activeId:view,markerAxis:'horizontal'});
  const agentPreviewMotion = useContentReveal<HTMLOListElement>({token:agentProposal?.id??null});
  const reviewIssues = issues.filter(issue=>reviewFilter==='all'||issue.level===reviewFilter);
  const briefIssues = issues.filter(issue=>issue.questionId===null);
  const [redTeamReady,setRedTeamReady]=useState(()=>cachedRedTeamAudit!==null);
  useEffect(()=>{
    if(view!=='review'||cachedRedTeamAudit)return;
    let cancelled=false;
    import('@/lib/questionnaire-redteam').then(mod=>{cachedRedTeamAudit=mod.auditQuestionnaireRedTeam;if(!cancelled)setRedTeamReady(true);}).catch(()=>{});
    return()=>{cancelled=true;};
  },[view]);
  const redTeam=useMemo(()=>{
    if(view!=='review'||!redTeamReady||!cachedRedTeamAudit)return null;
    try{return cachedRedTeamAudit(design);}catch{return null;}
  },[view,redTeamReady,design]);
  const [codebookReady,setCodebookReady]=useState(()=>cachedCodebookBuilder!==null);
  const [copiedCodebookKind,setCopiedCodebookKind]=useState<'markdown'|'appendix'|null>(null);
  useEffect(()=>{
    if(view!=='review'||cachedCodebookBuilder)return;
    let cancelled=false;
    import('@/lib/questionnaire-codebook').then(mod=>{cachedCodebookBuilder=mod.buildQuestionnaireCodebook;if(!cancelled)setCodebookReady(true);}).catch(()=>{});
    return()=>{cancelled=true;};
  },[view]);
  const codebook=useMemo(()=>{
    if(view!=='review'||!codebookReady||!cachedCodebookBuilder)return null;
    try{return cachedCodebookBuilder(design);}catch{return null;}
  },[view,codebookReady,design]);
  async function copyCodebook(kind:'markdown'|'appendix'){
    if(!codebook)return;
    const payload=kind==='markdown'?codebook.markdownBooktabs:codebook.blindSafeAppendixBlock;
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(payload);
        setCopiedCodebookKind(kind);
        setNotice(kind==='markdown'?'已复制 9 列变量编码簿三线表 Markdown。':'已复制第十七届盲审安全编码簿附录块。');
      }
    }catch{}
  }
  const [triangulationReady,setTriangulationReady]=useState(()=>cachedTriangulationBuilder!==null);
  const [copiedTriangulationSig,setCopiedTriangulationSig]=useState<string|null>(null);
  const [appendedTriangulationSig,setAppendedTriangulationSig]=useState<string|null>(null);
  useEffect(()=>{
    if(view!=='review'||(cachedTriangulationBuilder&&cachedTriangulationUpsert))return;
    let cancelled=false;
    import('@/lib/fdr-and-triangulation-weaver').then(mod=>{
      cachedTriangulationBuilder=mod.buildStudyTriangulationMatrix;
      cachedTriangulationUpsert=mod.upsertMixedTriangulationAppendix;
      if(!cancelled)setTriangulationReady(true);
    }).catch(()=>{});
    return()=>{cancelled=true;};
  },[view]);
  const triangulation=useMemo<MixedMethodsTriangulationResult|null>(()=>{
    if(view!=='review'||!triangulationReady||!cachedTriangulationBuilder)return null;
    const effectiveQ=isBlankInitialQuestionnaire(design)&&hasSubstantiveReportContent(content)?null:design;
    try{return cachedTriangulationBuilder(content,effectiveQ);}catch{return null;}
  },[view,triangulationReady,content,design]);
  const studySyncCandidate=useMemo<{sourceLabel:string;targetDesign:Questionnaire;questionCount:number;constructCount:number}|null>(()=>{
    if(!isBlankInitialQuestionnaire(design))return null;
    let target:Questionnaire|null=null;
    let sourceLabel='';
    if(initialDesign&&initialDesign.questions.length>1){
      target=initialDesign;
      sourceLabel='工作台已持久化全案问卷';
    }else if(hasSubstantiveReportContent(content)){
      try{
        target=synthesizeStudyQuestionnaireFromReport(
          content!,
          triangulation?.evaluatedLinks.map(l=>l.constructName),
        );
        sourceLabel='当前报告全案构念结构';
      }catch{
        target=null;
      }
    }
    if(!target)return null;
    const constructSet=new Set(
      target.questions
        .filter(q=>q.type==='likert'&&q.construct.trim().length>0)
        .map(q=>q.construct.trim()),
    );
    return{
      sourceLabel,
      targetDesign:target,
      questionCount:target.questions.length,
      constructCount:constructSet.size,
    };
  },[design,initialDesign,content,triangulation]);
  function syncStudyConstructs(){
    if(!studySyncCandidate||reading||hasPendingNumbers||confirmation)return;
    if(commit(studySyncCandidate.targetDesign,`已从${studySyncCandidate.sourceLabel}同步 ${studySyncCandidate.questionCount} 道题与 ${studySyncCandidate.constructCount} 个量表构念，可随时撤销恢复。`,null)){
      setNumericDrafts({});
      setActiveId(studySyncCandidate.targetDesign.questions[0]?.id||'');
    }
  }
  const triangulationSig=useMemo(()=>triangulation?JSON.stringify([design.title,triangulation.evaluatedLinks.map(l=>[l.axialCode,l.constructName,l.quantEffect]),content?.report?.length??0]):'',[design.title,triangulation,content?.report?.length]);
  async function copyTriangulationMarkdown(){
    if(!triangulation)return;
    try{
      if(typeof navigator!=='undefined'&&navigator.clipboard?.writeText){
        await navigator.clipboard.writeText(triangulation.markdown);
        setCopiedTriangulationSig(triangulationSig);
        setNotice('已复制前哨深访主轴范畴与正式量表构念 1:1 三角互证三线表。');
      }else{
        setNotice('当前环境未开启剪贴板权限，可使用一键写入报告附录保存互证对照表。');
      }
    }catch{}
  }
  async function writeTriangulationAppendix(){
    try{
      let upsertFn=cachedTriangulationUpsert;
      if(!upsertFn){
        const mod=await import('@/lib/fdr-and-triangulation-weaver');
        cachedTriangulationBuilder=mod.buildStudyTriangulationMatrix;
        cachedTriangulationUpsert=mod.upsertMixedTriangulationAppendix;
        upsertFn=mod.upsertMixedTriangulationAppendix;
      }
      if(onUpdateReport){
        const baseContent=content??(await import('@/lib/editor-model')).createEditorContent();
        const nextContent=upsertFn(baseContent,design);
        onUpdateReport(nextContent,'已更新附录质性深访三级编码与定量实证路径三角互证对照表。');
        setAppendedTriangulationSig(triangulationSig);
        setNotice('已将前哨深访主轴范畴与正式量表构念 1:1 三角互证对照表写入报告独立附录。');
        return;
      }
      const [draftMod,editorMod]=await Promise.all([import('@/lib/agent/report-draft'),import('@/lib/editor-model')]);
      const owner=session.session?.authenticated&&session.session.user?.id?session.session.user.id:'guest';
      const baseContent=content??draftMod.readReportDraft(owner,null)??editorMod.createEditorContent();
      const nextContent=upsertFn(baseContent,design);
      draftMod.saveReportDraft(owner,nextContent,null);
      draftMod.flushReportDraft();
      setAppendedTriangulationSig(triangulationSig);
      setNotice('已将前哨深访主轴范畴与正式量表构念 1:1 三角互证对照表写入报告独立附录草稿。');
    }catch{
      setError('写入报告三角互证附录未完成，请稍后重试或先复制三线表。');
    }
  }

  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (dirty) { event.preventDefault(); event.returnValue = ""; } };
    window.addEventListener("beforeunload", unload); return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
  useEffect(() => () => { readEpoch.current++;publicationAck.current=null; confirmOperation.current?.resolve(false); confirmOperation.current=null; }, []);
  useEffect(() => {
    const dialog = confirmDialog.current;
    if (!confirmation || !dialog) return;
    dialog.showModal(); cancelConfirm.current?.focus();
    return () => { dialog.close(); };
  }, [confirmation]);
  useEffect(() => { if (pendingFocus.current && view === "edit" && mobilePane === "edit") { const details = variableInput.current?.closest('details'); if (details) details.open = true; variableInput.current?.focus(); pendingFocus.current=false; } }, [activeId,view,mobilePane]);
  useEffect(() => {
    if (!focusRequest || view !== "edit" || focusRequest.questionId !== activeId) return;
    const code = focusRequest.code;
    const field = code==='pending_min' ? 'min' : code==='pending_max' ? 'max' : code.startsWith('variable') ? 'variable' : code.startsWith('choice') ? 'choices' :
      code.startsWith('route_') ? 'condition' : code==='scale_bounds'||code==='number_bounds' ? 'bounds' :
      code==='scale_anchors' ? 'anchors' : code==='text_missing'||code==='leading_possible'||code==='double_possible' ? 'text' :
      code.startsWith('reverse') ? 'reverse' : code==='required_text' ? 'required' : 'mapping';
    const selector = field==='bounds' ? '[data-design-field="min"]' : `[data-design-field="${field}"]`;
    const target = editorRef.current?.querySelector<HTMLElement>(selector);
    const details = target?.closest('details');
    if (details) details.open = true;
    const input = target?.matches('input,textarea,select') ? target : target?.querySelector<HTMLElement>('input,textarea,select');
    (input || variableInput.current)?.focus();
  }, [focusRequest,view,activeId,mobilePane]);

  function confirmChange(message: string): Promise<boolean> {
    if (confirmOperation.current) return Promise.resolve(false);
    return new Promise(resolve=>{
      confirmOperation.current={resolve,revision:editRevision.current,returnFocus:document.activeElement instanceof HTMLElement?document.activeElement:null};
      setConfirmation(message);
    });
  }
  function finishConfirmation(accepted: boolean) {
    const pending = confirmOperation.current;
    confirmOperation.current=null;
    confirmDialog.current?.close(); setConfirmation(null);
    if (!pending) return;
    pending.returnFocus?.focus({preventScroll:true});
    const current = pending.revision===editRevision.current;
    if (accepted && !current) setError('确认期间设计已变化，已保留最新编辑。请重新发起操作。');
    pending.resolve(accepted && current);
  }

  function selectQuestion(id: string, code?: string) {
    pendingFocus.current=true; setActiveId(id); setView("edit"); setMobilePane("edit");
    setFocusRequest(previous=>code?{questionId:id,code,sequence:(previous?.sequence ?? 0)+1}:null);
    if (view==='edit' && mobilePane==='edit' && active?.id===id) { variableInput.current?.focus(); pendingFocus.current=false; }
  }
  function openBrief(code = '') {
    const brief = briefRef.current;
    if (!brief) return;
    brief.open = true;
    const field = code.startsWith('brief_') ? code.slice(6) : code==='pilot_missing' ? 'pilotNotes' : 'title';
    brief.querySelector<HTMLElement>(`[data-brief-field="${field}"]`)?.focus();
  }
  function showReview(level: typeof reviewFilter = 'all') { setReviewFilter(level); setView('review'); }
  function clearFilters() { setQuery(''); setFilter('all'); }
  function clearNumericDraft(key: string) { setNumericDrafts(d=>Object.fromEntries(Object.entries(d).filter(([k])=>k!==key))); }
  function previewAnswer(id: string, value: string) {
    const next={...answers,[id]:value}, shown=new Set(visibleQuestionIds(design,next));
    setAnswers(Object.fromEntries(Object.entries(next).filter(([key])=>shown.has(key))));
  }
  function boundInput(field: "min" | "max", label: string) {
    if (!active) return null;
    const key=`${active.id}-${field}`, draft=numericDrafts[key], errorId=`design-${key}-error`;
    return <label>{label}<input data-design-field={field} aria-label={label} type="text" inputMode="decimal" maxLength={64} value={draft?.raw ?? active[field] ?? ''} aria-invalid={!!draft?.error || hasIssue('scale_bounds','number_bounds')} aria-describedby={draft?.error?errorId:hasIssue('scale_bounds','number_bounds')?activeIssueId:undefined}
      onChange={e=>{
        const raw=e.target.value, parsed=parseBoundDraft(raw);
        markEdit(); setDirty(true);
        setNumericDrafts(d=>({...d,[key]:{questionId:active.id,field,raw,error:parsed.error}}));
        if (!parsed.error) updateQuestion({[field]:parsed.value});
      }} onBlur={()=>{if(draft && !draft.error)clearNumericDraft(key);}}/>
      {draft?.error&&<span className={styles.fieldError} id={errorId} role="alert">{draft.error} 当前生效值为 {active[field]??'不限 / 未填'}。</span>}
    </label>;
  }

  function commit(next: Questionnaire, message = "", origin?:QuestionnaireRepairOrigin|null) {
    if(liveHosted.current?.writable===false)return false;
    try {
      const safe = parseQuestionnaire(JSON.stringify(next));
      markEdit(); setDirty(true); setAnswers({}); setError(""); setNotice(message);
      setHistory(h => commitQuestionnaireRevision(h,safe,origin===undefined?h.present.repairOrigin:origin));
      return true;
    } catch (e) { setError((e as Error).message); return false; }
  }
  function updateQuestion(patch: Partial<DesignQuestion>) {
    if (active) commit({ ...design, questions: design.questions.map(q => q.id === active.id ? { ...q, ...patch } : q) });
  }
  function travel(back: boolean) {
    if(liveHosted.current?.writable===false||inputPending.current)return;
    const target = back ? history.past.at(-1) : history.future[0]; if (!target) return;
    markEdit(); setDirty(true); setAnswers({}); setNumericDrafts({}); setError(""); setNotice(`${back ? "已撤销。" : "已重做。"}${pendingNumbers.length?'未应用的数值输入也已清除。':''}`);
    setHistory(travelQuestionnaireRevision(history,back));detachLibrary();hosted?.onDetachProposal?.();
    if (!target.content.questions.some(q=>q.id===activeId)) setActiveId(target.content.questions[0]?.id || "");
  }
  async function replace(next: Questionnaire, message: string) {
    if (!await confirmChange(`替换当前问卷设计？当前已应用内容可撤销恢复，但刷新后不会保留。请先下载需要的备份。${pendingNumbers.length?'这也会放弃尚未应用的数值输入。':''}`)) return;
    readEpoch.current++; setReading(false); setNumericDrafts({}); if(commit(next, message,null)){detachLibrary();hosted?.onDetachProposal?.();} setActiveId(next.questions[0]?.id || "");
  }
  async function applyAgentProposal() {
    if(reading||hasPendingNumbers||confirmation){setError('请先完成文件读取或修正暂存的数值输入，再应用草案。');return;}
    const current=agentProposalRef.current;if(!current)return;
    let safe:Questionnaire;let fingerprint:string;
    try{safe=parseQuestionnaire(JSON.stringify(current.design));fingerprint=JSON.stringify(current);}
    catch{setError('草案格式已变化或不完整，未修改当前设计。');return;}
    if(!await confirmChange('将这份问卷草案作为当前设计？现有设计会进入撤销历史，草案内容仍需人工核验。'))return;
    if(!agentProposalRef.current||JSON.stringify(agentProposalRef.current)!==fingerprint){setError('确认期间问卷草案已更新，已保留当前设计。请预览新草案后再确认。');return;}
    if(!commit(safe,'已应用拟议问卷草案，可随时撤销。',null))return;
    setNumericDrafts({});detachLibrary();setActiveId(safe.questions[0]?.id||'');setView('review');onAgentApplied?.(current);onAgentHandled?.();
  }
  function add(copy = false) {
    if (design.questions.length >= DESIGN_LIMITS.questions) { setError("最多 80 道题，请拆分设计。"); return; }
    const id = crypto.randomUUID(), variable = nextVariable(design);
    const q = copy && active ? { ...structuredClone(active), id, variable } : newQuestion(id, variable);
    const questions = [...design.questions]; questions.splice(copy ? activeIndex + 1 : questions.length, 0, q);
    commit({ ...design, questions }); selectQuestion(id);
  }
  async function remove() {
    if (!active) return;
    const dependencies = routeDependencies(design, active.id);
    if (dependencies.length) { setError(`本题被 ${dependencies.map(q=>q.variable || '未编码题').join('、')} 的显示条件引用。请先调整这些条件，再删除。`); return; }
    if (!await confirmChange(`移除题目 ${activeIndex + 1}？已应用内容可以撤销恢复。${pendingNumbers.some(([,d])=>d.questionId===active.id)?'这会放弃本题尚未应用的数值输入。':''}`)) return;
    commit({ ...design, questions: design.questions.filter(q=>q.id!==active.id) }); setNumericDrafts(d=>Object.fromEntries(Object.entries(d).filter(([,v])=>v.questionId!==active.id))); selectQuestion(design.questions[activeIndex-1]?.id || design.questions[activeIndex+1]?.id || "");
  }
  function move(direction: number) {
    const target = activeIndex + direction; if (target < 0 || target >= design.questions.length) return;
    const questions = [...design.questions]; [questions[activeIndex],questions[target]]=[questions[target],questions[activeIndex]];
    const next = { ...design, questions }, oldRoutes = new Set(issues.filter(i=>i.code==='route_source').map(i=>i.questionId));
    if (questionnaireIssues(next).some(i=>i.code==='route_source' && !oldRoutes.has(i.questionId))) { setError("移动后会让显示条件引用后面的题目。请先调整条件或题序。"); return; }
    commit(next);
  }
  function changeType(type: QuestionType) {
    if (!active) return;
    if (pendingNumbers.some(([,d])=>d.questionId===active.id)) { setError("请先完成或恢复本题暂存的数值输入，再修改题型。"); return; }
    if (active.type === "single" && type !== "single" && routeDependencies(design,active.id).length) { setError("其他题的显示条件依赖本单选题，请先解除引用，再修改题型。"); return; }
    updateQuestion({ type, reverse: type === "likert" ? active.reverse : false, ...(type === "number" ? {min:null,max:null} : {}) });
  }
  function changeChoice(index: number, field: "code" | "label", value: string) {
    if (!active) return;
    if (field === "code" && routeDependencies(design,active.id,active.choices[index].code).length) { setError("这个编码正被显示条件引用，请先解除引用再改编码；选项文字仍可编辑。"); return; }
    updateQuestion({ choices: active.choices.map((c,i)=>i===index?{...c,[field]:value}:c) });
  }
  function removeChoice(index: number) {
    if (!active) return;
    if (routeDependencies(design,active.id,active.choices[index].code).length) { setError("这个选项正被显示条件引用，请先解除引用再移除。"); return; }
    updateQuestion({ choices: active.choices.filter((_,i)=>i!==index) });
  }
  async function importFile(file: File) {
    if (reading) return;
    markEdit();
    const epoch=++readEpoch.current, revision=editRevision.current; setReading(true); setError(""); setNotice("");
    try {
      if (file.size > DESIGN_LIMITS.bytes) throw new Error("备份超过 300 KB，未读取。");
      const raw = await file.arrayBuffer();
      const next = parseQuestionnaire(new TextDecoder("utf-8",{fatal:true}).decode(raw));
      if (epoch !== readEpoch.current) return;
      if (revision !== editRevision.current) throw new Error("读取期间你修改了设计，已保留新编辑。请重新选择备份后再导入。");
      if (!await confirmChange(`已校验备份“${next.title || '未命名问卷'}”，含 ${next.questions.length} 道题。替换当前设计？已应用内容可撤销恢复。${pendingNumbers.length?'这会放弃尚未应用的数值输入。':''}`)) return;
      if (epoch !== readEpoch.current) return;
      if (revision !== editRevision.current) throw new Error('确认期间设计已变化，已保留最新编辑。请重新导入。');
      setNumericDrafts({}); if(commit(next,"已恢复备份；来源、预试与内容质量仍需人工核验。",null)){detachLibrary();hosted?.onDetachProposal?.();} setActiveId(next.questions[0]?.id || "");
    } catch(e) { if(epoch===readEpoch.current) setError(`导入未完成，原设计保留。${e instanceof Error?e.message:'请核对备份格式。'}`); }
    finally { if(epoch===readEpoch.current) setReading(false); }
  }
  function exportFile(kind: "backup" | "text" | "dictionary") {
    try {
      if (pendingNumbers.length) throw new Error("有未应用的数值输入，未生成下载。请先完成输入，或点击提示中的恢复按钮。");
      const safe = parseQuestionnaire(JSON.stringify(design));
      if (kind === "backup") download(JSON.stringify(safe,null,2),"问卷设计备份.json","application/json");
      else if(kind === "text") download(questionnaireText(safe),"问卷设计草稿.txt","text/plain;charset=utf-8");
      else download(JSON.stringify(designDictionary(safe),null,2),"问卷变量与分析字典.json","application/json");
      setNotice("已生成下载文件，导出的备份文件可用于恢复编辑。");
    } catch(e) { setError((e as Error).message); }
  }
  function sendToAnalysis(){
    try{
      if(pendingNumbers.length)throw Error('请先完成或恢复尚未应用的数值输入，再发送问卷快照。');
      onAnalyze?.({design:parseQuestionnaire(JSON.stringify(design)),pending:false});
      setNotice('已将本版快照发送到分析页，请核对数据列并确认对应；实际施测版本仍需另行核验。');
      window.location.hash='analysis';
    }catch(e){setError((e as Error).message);}
  }

  return <section className={styles.studio} id="design" aria-label="问卷设计工作台" onCompositionStart={()=>{inputPending.current=true;markEdit();setComposing(true);}} onCompositionEnd={()=>{markEdit();setComposing(false);}}>
    {agentProposal&&<div role="region" aria-label="模型问卷草案预览" className={styles.notice}><strong>待确认的问卷草案“{cleanDisplay(agentProposal.design.title)}”</strong><p>{cleanDisplay(agentProposal.model)} · 服务版本 v{agentProposal.serviceRevision} · {agentProposal.design.questions.length} 道拟议题项。应用后仍需完成结构复核与预试。</p><ol ref={agentPreviewMotion}>{agentProposal.design.questions.map(q=><li key={q.id}>{cleanDisplay(q.text)}</li>)}</ol><button type="button" disabled={reading||hasPendingNumbers||!!confirmation} onClick={applyAgentProposal}>确认应用草案</button><button type="button" disabled={!!confirmation} onClick={()=>onAgentHandled?.()}>保留现有设计</button></div>}
    <header className={styles.heading}>
      <div className={styles.documentTitle}><div className={styles.documentState}><span>问卷设计</span><small>待实施草稿</small><small>{hosted?(savedMatch?'已保存到项目':'有未保存修改'):'本页编辑 · 不自动保存'}</small></div><h2>{cleanDisplay(design.title) || '未命名问卷设计'}</h2></div>
      <div className={styles.toolbar} role="group" aria-label="问卷文件与编辑操作">
        <div className={styles.toolGroup}><button type="button" disabled={!history.past.length} onClick={()=>travel(true)}>撤销</button><button type="button" disabled={!history.future.length} onClick={()=>travel(false)}>重做</button></div>
        <details className={styles.fileMenu} data-menu><summary>文件</summary><div onClick={closeMenuAfterAction}>
          <button type="button" onClick={()=>replace(newQuestionnaire(),"已新建空白设计，可撤销恢复上一版。")}>新建空白问卷</button>
          <button type="button" onClick={()=>replace(exampleQuestionnaire(),"已载入自编教学示例，使用前需修改与预试。")}>载入教学示例</button>
          <button type="button" disabled={reading} onClick={()=>input.current?.click()}>{reading?"正在读取…":"恢复备份"}</button>
          <hr/><button type="button" onClick={()=>exportFile('text')}>导出问卷草稿</button><button type="button" onClick={()=>exportFile('dictionary')}>导出变量字典</button>
        </div></details>
        <QuestionnairePlatformExport design={design} revision={previewRevision} blocked={reading||hasPendingNumbers||!!confirmation}/>
        <button type="button" onClick={()=>exportFile('backup')}>下载备份</button>
        {onAnalyze&&<button type="button" className={styles.primary} disabled={reading||hasPendingNumbers} onClick={sendToAnalysis}>用于数据分析 →</button>}
      </div>
      <input type="file" hidden aria-label="恢复问卷备份文件" ref={input} accept=".json,application/json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importFile(file);}}/>
    </header>
    {briefSource&&<DiagnosisBriefProposal key={briefSource.id} source={briefSource} design={design} revision={previewRevision} pending={hasPendingNumbers||reading||!!confirmation} onCancel={()=>{onBriefHandled?.();setNotice('已取消诊断提案，问卷没有改变。');}} onApply={(next,expectedRevision)=>{
      if(expectedRevision!==editRevision.current||hasPendingNumbers||reading||confirmation)throw Error('当前设计或输入状态已变化，请重新预览。');
      if(!commit(next,'已应用所选简介字段，题目与预试记录保留。请检查研究映射与设计问题；可用撤销恢复，记得导出问卷备份。'))throw Error('简介未应用，请检查设计格式。');
      onBriefHandled?.();showReview();if(briefRef.current)briefRef.current.open=true;
    }}/>} 
    {!(localOnly||hosted)&&<QuestionnaireLibrary design={design} repairOrigin={repairOrigin} editRevision={previewRevision} blocked={hasPendingNumbers||reading||!!confirmation} resetKey={libraryResetKey} isCurrent={revision=>revision===editRevision.current} getIdentity={()=>libraryIdentity.current} onCopySaved={expectedIdentity=>{
      if(expectedIdentity!==libraryIdentity.current)return false;
      // A copy is a new project, even if its request resolved after ordinary edits.
      // Keep all current content, but never carry A's repair origin into project B.
      markEdit();setHistory(h=>h.present.repairOrigin?commitQuestionnaireRevision(h,h.present.content,null):h);
      return true;
    }} onLoad={(content,expectedRevision,target,origin)=>{
      if(expectedRevision!==editRevision.current||hasPendingNumbers||reading||confirmation)return false;
      if(target&&!questionnaireIssues(content).some(i=>i.questionId===target.questionId&&i.code===target.code))return false;
      if(!commit(content,'已载入保存版本。结构与来源仍需复核；可一次撤销回原设计。',origin??null))return false;
      readEpoch.current++;setActiveId(content.questions[0]?.id||'');setNumericDrafts({});clearFilters();showReview();onBriefHandled?.();
      if(target?.questionId)selectQuestion(target.questionId,target.code);
      else if(target&&target.code!=='empty')openBrief(target.code);
      return true;
    }}/>}
    {error && <p className={styles.error} role="alert">{error}</p>}{notice && <p className={styles.notice} role="status">{notice}</p>}
    {pendingNumbers.length>0&&<div className={styles.pendingNumbers} role="alert"><strong>有 {pendingNumbers.length} 处数值尚未应用，暂不能导出。</strong><p>临时输入保留在本页，预览仍显示上次有效值。请完成输入或明确恢复；不会把不完整数值当作空值。</p>{pendingNumbers.map(([key,draft])=><div key={key}><button type="button" onClick={()=>selectQuestion(draft.questionId,`pending_${draft.field}`)}>定位 {design.questions.find(q=>q.id===draft.questionId)?.variable || '未编码题'} {draft.field==='min'?'下限':'上限'}</button><code>{draft.raw}</code><button type="button" onClick={()=>{clearNumericDraft(key);setNotice('已明确恢复上次有效数值，清除了这处未应用输入。');}}>恢复上次有效值</button></div>)}</div>}
    <div className={styles.supportTools}><details className={styles.brief} ref={briefRef}><summary>研究设置与预试 <small>{briefIssues.length?`${briefIssues.length} 项待补充 / 复核`:'记录已填写，仍需人工核验'}</small></summary><div className={styles.briefGrid}>
      {([["title","问卷名称",160],["population","调查对象与纳入条件",160],["geography","调查地域",160],["period","问题参照期",160]] as const).map(([key,label,max])=><label key={key}>{label}<input aria-label={label} data-brief-field={key} value={design[key]} maxLength={max} onChange={e=>commit({...design,[key]:e.target.value})}/></label>)}
      {([["objective","决策目标",600],["recruitment","招募与抽样方案",600],["introduction","告知与自愿参与说明",2000],["pilotNotes","预试计划 / 已完成预试的证据与修改",2000]] as const).map(([key,label,max])=><label key={key}>{label}<textarea aria-label={label} data-brief-field={key} rows={3} value={design[key]} maxLength={max} onChange={e=>commit({...design,[key]:e.target.value})}/></label>)}
    </div><p>说明研究目的、预计时长、退出与拒答权利、数据用途和咨询渠道；按实际要求完成伦理审查。填写预试记录不等于系统已验证预试。</p></details>
    <ResearchMaterialLibrary context="questionnaire" appendDisabled={reading||hasPendingNumbers||!!confirmation} onAppendGroup={id=>{
      if(reading||hasPendingNumbers||confirmation){setError('请先完成读取或数值输入，再追加题组。');return false;}
      try{const next=appendMaterialQuestionGroup(design,id,()=>crypto.randomUUID());const first=next.questions[design.questions.length];
        if(!commit(next,`已追加 ${next.questions.length-design.questions.length} 道题，可整批撤销。`))return false;
        clearFilters();if(first)selectQuestion(first.id);return true;
      }catch(e){setError(e instanceof Error?e.message:'题组未加入，请检查设计。');return false;}
    }}/></div>
    <div className={styles.workspaceBar}><div className={styles.viewTabs} ref={viewMotion} role="group" aria-label="问卷工作区视图"><span className={styles.motionMarker} data-motion-marker aria-hidden="true" hidden/><button type="button" data-motion-id="edit" aria-pressed={view==='edit'} onClick={()=>{setView('edit');setMobilePane('edit');}}>题目编辑</button><button type="button" data-motion-id="assemble" aria-pressed={view==='assemble'} onClick={()=>setView('assemble')}>模块拼装</button><button type="button" data-motion-id="review" aria-pressed={view==='review'} onClick={()=>showReview()}>映射与检查</button></div>
      <div className={styles.summary} aria-label="设计检查概况"><button type="button" onClick={()=>{clearFilters();setView('edit');setMobilePane('edit');}} ><b>{design.questions.length}</b><span>题</span><span className="sr-only">，上限 80 题</span></button><button type="button" onClick={()=>{setQuery('');setFilter('unmapped');setView('edit');setMobilePane('edit');}} ><b>{mapped}/{design.questions.length}</b><span>已映射</span><span className="sr-only">，查看未映射题目</span></button><button type="button" data-tone={blockers.length?'risk':undefined} onClick={()=>showReview('blocker')}><b>{blockers.length}</b><span>结构问题</span></button><button type="button" onClick={()=>showReview('review')}><b>{issues.length-blockers.length}</b><span>待复核</span></button></div>
    </div>
    <div hidden={view!=='assemble'}><QuestionBlocks design={design} onAppend={next=>{const first=next.questions[design.questions.length];commit(next,`已追加 ${next.questions.length-design.questions.length} 道自编草稿题；研究用途、选项与显示条件需继续核对。`);clearFilters();if(first)selectQuestion(first.id);}}/></div>
    {view==='assemble'?null:view==='edit'?<><div className={styles.mobileTabs} role="group" aria-label="小屏工作区"><button type="button" aria-pressed={mobilePane==='edit'} onClick={()=>setMobilePane('edit')}>编辑题目</button><button type="button" aria-pressed={mobilePane==='preview'} onClick={()=>setMobilePane('preview')}>查看预览</button></div><div className={styles.workspace} data-mobile-pane={mobilePane}>
      <nav className={styles.outline} aria-label="问卷题目目录"><h3><span>题目 <small>{directory.length} / {design.questions.length}</small></span><button type="button" aria-label="添加题目" disabled={design.questions.length>=80} onClick={()=>{clearFilters();add();}}>＋</button></h3><details className={styles.directoryFilters}><summary>查找与筛选{query||filter!=='all'?' · 已启用':''}</summary><label className={styles.searchLabel}>查找题目<input aria-label="查找题目" type="search" value={query} maxLength={160} onChange={e=>setQuery(e.target.value)} placeholder="搜索题干、变量或构念"/></label><label className={styles.filterLabel}>筛选题目<select aria-label="筛选题目" value={filter} onChange={e=>setFilter(e.target.value as QuestionFilter)}><option value="all">全部题目</option><option value="blocker">有结构问题</option><option value="unmapped">研究用途未映射</option><option value="conditional">有显示条件</option><option value="pending">有未应用数值</option></select></label></details><div className={styles.questionList} ref={directoryMotion}><span className={styles.motionMarker} data-motion-marker aria-hidden="true" hidden/>{directory.map(({question:q,number,blockers:count,pending})=><button type="button" key={q.id} data-motion-id={q.id} aria-current={q.id===active?.id?'true':undefined} onClick={()=>{setActiveId(q.id);setError('');}}><span>{String(number).padStart(2,'0')} · {q.variable || '未编码'}{pending?<em>数值待应用</em>:count>0?<em>{count} 项结构问题</em>:null}</span><strong>{cleanDisplay(q.text) || '填写题干'}</strong><small>{QUESTION_TYPES[q.type]}{q.condition?' · 条件显示':''}</small></button>)}</div>{!directory.length&&<p className={styles.noResults} role="status">没有匹配的题目，请调整搜索或筛选。</p>}{(query||filter!=='all')&&<button type="button" className={styles.clearFilter} onClick={clearFilters}>清除搜索与筛选</button>}</nav>
      <div className={`${styles.card} ${styles.editorCard}`} ref={editorRef} aria-label="当前题项编辑">{active?<>
        {!directory.some(entry=>entry.question.id===active.id)&&<p className={styles.filteredActive} role="status">当前题目不在筛选结果中，编辑内容仍保留。<button type="button" onClick={clearFilters}>显示全部</button></p>}
        <div className={styles.cardHeading}><h3>第 {activeIndex+1} 题 <small>/ {design.questions.length}</small></h3><details className={styles.fileMenu} data-menu><summary>题目操作</summary><div onClick={closeMenuAfterAction}><button type="button" disabled={activeIndex===0} onClick={()=>move(-1)}>上移</button><button type="button" disabled={activeIndex===design.questions.length-1} onClick={()=>move(1)}>下移</button><button type="button" onClick={()=>add(true)}>复制</button><button type="button" onClick={remove}>移除</button></div></details></div>
        <div className={styles.questionType}><label>题型<select aria-label="题型" value={active.type} onChange={e=>changeType(e.target.value as QuestionType)}>{Object.entries(QUESTION_TYPES).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label className={styles.check}><input aria-label="拟设为必答" data-design-field="required" type="checkbox" checked={active.required} onChange={e=>updateQuestion({required:e.target.checked})}/>拟设为必答</label></div>
        <label>题干<textarea aria-label="题干" data-design-field="text" aria-invalid={hasIssue('text_missing')} aria-describedby={hasIssue('text_missing')?activeIssueId:undefined} rows={3} value={active.text} maxLength={600} placeholder="一次只询问一个明确的问题" onChange={e=>updateQuestion({text:e.target.value})}/></label>
        {(active.type==='single'||active.type==='multi')&&<fieldset className={styles.choices} data-design-field="choices"><legend>选项编码与文字</legend>{active.choices.map((c,i)=><div key={i}><input aria-label={`选项 ${i+1} 编码`} aria-invalid={hasIssue('choice_codes')} aria-describedby={hasIssue('choice_codes')?activeIssueId:undefined} value={c.code} maxLength={16} onChange={e=>changeChoice(i,'code',e.target.value)}/><input aria-label={`选项 ${i+1} 文字`} aria-invalid={hasIssue('choice_labels')} aria-describedby={hasIssue('choice_labels')?activeIssueId:undefined} value={c.label} maxLength={160} onChange={e=>changeChoice(i,'label',e.target.value)}/><button type="button" aria-label={`移除选项 ${i+1}`} onClick={()=>removeChoice(i)}>×</button></div>)}<button type="button" disabled={active.choices.length>=30} onClick={()=>{let n=1;while(active.choices.some(c=>c.code===String(n)))n++;updateQuestion({choices:[...active.choices,{code:String(n),label:''}]});}}>＋ 添加选项</button><p>选项须互斥、完整。“不知道 / 不适用 / 拒答”单独编码，不视为 0 或未作答。</p></fieldset>}
        {(active.type==='likert'||active.type==='number')&&<><div className={styles.fields}>{boundInput('min',active.type==='likert'?'计分下限':'允许最小值')}{boundInput('max',active.type==='likert'?'计分上限':'允许最大值')}</div>{active.type==='likert'&&<><div className={styles.fields}><label>下限锚点<input aria-label="下限锚点" data-design-field="anchors" aria-invalid={!active.minLabel.trim()} aria-describedby={!active.minLabel.trim()?activeIssueId:undefined} value={active.minLabel} maxLength={120} onChange={e=>updateQuestion({minLabel:e.target.value})}/></label><label>上限锚点<input aria-label="上限锚点" aria-invalid={!active.maxLabel.trim()} aria-describedby={!active.maxLabel.trim()?activeIssueId:undefined} value={active.maxLabel} maxLength={120} onChange={e=>updateQuestion({maxLabel:e.target.value})}/></label></div><label className={styles.check}><input aria-label="反向计分" data-design-field="reverse" type="checkbox" checked={active.reverse} onChange={e=>updateQuestion({reverse:e.target.checked})}/>分析时按“下限 + 上限 − 原值”反向计分</label><p>默认 1–5，需按原量表核对范围与反向题；不会自动修改题干。</p></>}</>}
        <details className={styles.mapping}><summary>编码与题目角色 <small>{active.variable || '未编码'} · {active.purpose==='screening'?'筛选 / 路由题':active.purpose==='background'?'背景信息题':'研究题'}</small></summary><div className={styles.fields}><label>变量编码<input aria-label="变量编码" data-design-field="variable" ref={variableInput} aria-invalid={hasIssue('variable_invalid','variable_duplicate')} aria-describedby={hasIssue('variable_invalid','variable_duplicate')?activeIssueId:undefined} value={active.variable} maxLength={32} onChange={e=>updateQuestion({variable:e.target.value})}/></label><label>题目角色<select aria-label="题目角色" value={active.purpose} onChange={e=>updateQuestion({purpose:e.target.value as DesignQuestion['purpose']})}><option value="research">研究题</option><option value="screening">筛选 / 路由题</option><option value="background">背景信息题</option></select></label></div></details>
        <details className={styles.mapping} data-design-field="mapping"><summary>研究用途与来源</summary><label>回答哪个研究问题？<textarea aria-label="回答的研究问题" rows={2} value={active.researchQuestion} maxLength={500} onChange={e=>updateQuestion({researchQuestion:e.target.value})}/></label><label>构念 / 维度<input aria-label="构念或维度" value={active.construct} maxLength={120} onChange={e=>updateQuestion({construct:e.target.value})}/></label><label>计划分析用途<select aria-label="计划分析用途" value={active.analysis} onChange={e=>updateQuestion({analysis:e.target.value as DesignQuestion['analysis']})}>{Object.entries(ANALYSIS_PLANS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><label>如何影响决策 / 筛选？<textarea aria-label="如何影响决策或筛选" rows={2} value={active.decisionUse} maxLength={500} onChange={e=>updateQuestion({decisionUse:e.target.value})}/></label><label>来源、改编或自编依据<textarea aria-label="来源、改编或自编依据" rows={2} value={active.source} maxLength={500} onChange={e=>updateQuestion({source:e.target.value})}/></label><p>设计意图仍需核验方法、来源与效度。</p></details>
        <details className={styles.mapping} data-design-field="condition"><summary>显示条件 {active.condition?'· 已配置':'· 始终显示'}</summary><label>只有此前单选题满足条件时显示<select aria-label="显示条件来源题" value={active.condition?.questionId || ''} onChange={e=>updateQuestion({condition:e.target.value?{questionId:e.target.value,codes:[]}:null})}><option value="">始终显示</option>{active.condition && !design.questions.slice(0,activeIndex).some(q=>q.id===active.condition?.questionId&&q.type==='single')&&<option value={active.condition.questionId}>失效来源 · 请重新选择</option>}{design.questions.slice(0,activeIndex).filter(q=>q.type==='single').map(q=><option key={q.id} value={q.id}>{q.variable} · {cleanDisplay(q.text).slice(0,35)||'未填写题干'}</option>)}</select></label>{active.condition&&<fieldset className={styles.branchChoices}><legend>符合任一选项时显示（须主动勾选）</legend>{design.questions.find(q=>q.id===active.condition?.questionId)?.choices.map((c,i)=><label key={i} className={styles.check}><input aria-label={`显示条件选项 ${c.code || i+1}`} type="checkbox" checked={active.condition!.codes.includes(c.code)} onChange={e=>updateQuestion({condition:{questionId:active.condition!.questionId,codes:e.target.checked?[...active.condition!.codes,c.code]:active.condition!.codes.filter(x=>x!==c.code)}})}/>{c.code || '未编码'} · {cleanDisplay(c.label) || '选项待填写'}</label>)}</fieldset>}<p>来源题隐藏或未作答时，本题也隐藏。不支持任意表达式、多源条件和跳往指定题。</p></details>
        {issues.filter(i=>i.questionId===active.id).length>0&&<div className={styles.inlineIssues} id={activeIssueId} role={issues.some(i=>i.questionId===active.id&&i.level==='blocker')?'alert':'status'}><h4>本题待处理</h4><ul>{issues.filter(i=>i.questionId===active.id).map(i=><li key={i.code} data-level={i.level}>{i.level==='blocker'?'结构问题 · ':'人工复核 · '}{cleanDisplay(i.message)}</li>)}</ul></div>}
      </>:<div className={styles.empty}><h3>添加第一道题</h3><p>也可在“文件”中载入教学示例。</p><button type="button" onClick={()=>add()}>添加题目</button></div>}</div>
      <aside className={styles.preview} aria-label="问卷实时预览"><div className={styles.previewHeading}><h3>预览</h3><select aria-label="预览方式" title="当前题与全部题目不执行跳题；跳题预演可模拟单选题路径。" value={preview} onChange={e=>setPreview(e.target.value as typeof preview)}><option value="current">当前题</option><option value="all">全部题目</option><option value="route">跳题预演</option></select></div>{preview==='route'&&<p>仅模拟单选题跳题，不保存答卷、不替代预试。修改设计会清空选择。</p>}{preview==='route'&&<button type="button" onClick={()=>setAnswers({})}>重置选择</button>}
        <div className={styles.paper}><span className={styles.draftBadge}>待实施草稿</span>{preview==='current'?<p className={styles.previewPosition}>第 {activeIndex+1} / {design.questions.length} 题</p>:<><h4>{cleanDisplay(design.title) || '未命名问卷'}</h4><p>{cleanDisplay(design.introduction) || '请补充告知、自愿参与与数据使用说明。'}</p></>}{design.questions.map((q,i)=>{
          if(preview==='current'&&q.id!==active?.id)return null;
          if(preview==='route'&&!visible.has(q.id))return null;
          return <article key={q.id}><h5>{i+1}. {cleanDisplay(q.text) || '（题干待填写）'}{q.required&&<small>拟必答</small>}</h5><small>{QUESTION_TYPES[q.type]} · {q.variable || '未编码'}</small>{q.condition&&<p className={styles.routeNote}>仅当 {design.questions.find(p=>p.id===q.condition?.questionId)?.variable || '（来源题缺失）'} 回答编码为 {q.condition.codes.join(' / ') || '（尚未选择）'} 时显示</p>}
            {q.type==='single'&&preview==='route'?<label>模拟第 {i+1} 题选择<select aria-label={`模拟第 ${i+1} 题选择`} value={answers[q.id] || ''} onChange={e=>previewAnswer(q.id,e.target.value)}><option value="">未作答</option>{q.choices.map((c,j)=><option key={j} value={c.code}>{cleanDisplay(c.label) || '（选项待填写）'} ({c.code})</option>)}</select></label>:(q.type==='single'||q.type==='multi')?<ul className={styles.answerChoices}>{q.choices.map((c,j)=><li key={j}><i aria-hidden="true">{q.type==='single'?'○':'□'}</i>{cleanDisplay(c.label) || '（选项待填写）'} <small>{c.code}</small></li>)}</ul>:q.type==='likert'?<div className={styles.scalePreview}><span>{q.min??'?'} · {cleanDisplay(q.minLabel) || '（下限锚点）'}</span><span>至</span><span>{q.max??'?'} · {cleanDisplay(q.maxLabel) || '（上限锚点）'}</span></div>:<div className={styles.answerSpace}>{q.type==='number'?`数值范围 ${q.min??'不限'} 至 ${q.max??'不限'}`:'开放回答区域 · 此处不收集答卷'}</div>}
          </article>;
        })}{preview==='current'&&!active&&<p>暂无题目，请返回编辑区添加。</p>}{preview==='route'&&<p className={styles.routeNote}>当前显示 {visible.size} / {design.questions.length} 题。无效条件不会展示下游题，请在“映射与检查”修复。</p>}</div>
      </aside>
    </div></>:<div className={styles.review}>
      <div className={styles.card}><h3>研究用途映射</h3><div className={styles.tableScroll} tabIndex={0} aria-label="研究用途映射表，可横向滚动"><table><thead><tr><th>变量 / 题型</th><th>研究问题</th><th>构念</th><th>拟分析</th><th>决策用途</th><th>来源 / 改编</th></tr></thead><tbody>{design.questions.map(q=><tr key={q.id}><th><button type="button" onClick={()=>selectQuestion(q.id,'question_unmapped')}>{q.variable || '未编码'}</button><small>{QUESTION_TYPES[q.type]}</small></th><td>{cleanDisplay(q.researchQuestion) || (q.purpose==='screening'?'筛选 / 路由':'待补充')}</td><td>{cleanDisplay(q.construct) || '未填写'}</td><td>{ANALYSIS_PLANS[q.analysis]}</td><td>{cleanDisplay(q.decisionUse) || '待补充'}</td><td>{cleanDisplay(q.source) || '待补充'}</td></tr>)}</tbody></table></div></div>
      <div className={styles.card}><h3>检查结果</h3><div className={styles.reviewFilters} role="group" aria-label="检查项筛选">{([['all','全部'],['blocker','结构问题'],['review','人工复核']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={reviewFilter===value} onClick={()=>setReviewFilter(value)}>{label}</button>)}</div>{reviewIssues.length?<ul className={styles.issueList}>{reviewIssues.map(i=><li key={`${i.questionId}-${i.code}`} data-level={i.level}><span>{i.level==='blocker'?'结构问题':'人工复核'}</span><div><button type="button" onClick={()=>i.questionId?selectQuestion(i.questionId,i.code):i.code==='empty'?add():openBrief(i.code)}>{i.questionId?`定位 ${design.questions.find(q=>q.id===i.questionId)?.variable || '未编码题'}`:i.code==='empty'?'添加第一道题':'补充研究简介'}</button><p>{cleanDisplay(i.message)}</p></div></li>)}</ul>:<p className={styles.notice} role="status">{issues.length?'此分类下没有检查项，可切换至其他分类。':'当前规则未发现问题，仍须专家审查与预试。'}</p>}</div>
      <div className={styles.card}><details aria-label="国奖问卷 12 维源头防偏实时诊断" open={Boolean(redTeam&&!redTeam.clean)}><summary><strong>国奖问卷 12 维源头防偏实时诊断</strong> · {redTeam?`${redTeam.summary.blockers} 项红线阻断 · ${redTeam.summary.warnings} 项防偏预警 · ${redTeam.summary.passedRules} / ${redTeam.summary.totalRules} 维通过`:'正在载入防偏规则…'}</summary><p>对照正大杯国奖问卷高频失分项实时核查当前草稿；不替代上方结构检查与认知访谈预试。</p>{redTeam&&(redTeam.findings.length?<ul className={styles.issueList}>{redTeam.findings.map(item=>{const targetQ=item.questionId?design.questions.find(q=>q.id===item.questionId):undefined;const focusCode=item.code==='scale_polarity_inversion'&&targetQ?.type==='likert'?'scale_anchors':item.code==='numeric_bracket_overlap'||item.code==='option_code_sequence_gap'||item.code==='unpaired_kano_item'?'choice_labels':item.code==='multi_choice_routing_or_exclusive_conflict'&&targetQ?.condition?'route_source':item.code==='multi_choice_routing_or_exclusive_conflict'?'choice_labels':item.code==='missing_or_late_screening'?'variable':'text_missing';return <li key={item.id} data-level={item.level==='blocker'?'blocker':'review'}><span>{item.level==='blocker'?'红线阻断':'防偏预警'}</span><div><button type="button" onClick={()=>item.questionId?selectQuestion(item.questionId,focusCode):openBrief('brief_introduction')}>{item.questionId?`定位第 ${item.questionNumber} 题 ${item.variable || '未编码题'}`:'定位研究简介与导语'}</button><p><strong>{item.title}</strong> · {cleanDisplay(item.message)}</p><p>修订建议：{cleanDisplay(item.suggestion)}</p></div></li>;})}</ul>:<p className={styles.notice} role="status">当前草稿未检出 12 类常见源头偏误（12 / 12 维通过），正式发放前仍须完成预试与伦理核验。</p>)}</details></div>
      <div className={styles.card}><details aria-label="调查问卷变量编码簿与构念操作化对照表" data-testid="questionnaire-codebook-preview" open={studySyncCandidate?true:undefined}><summary><strong>调查问卷变量编码簿与构念操作化对照表</strong> · {codebook?`${codebook.summary.totalQuestions} 题 · ${codebook.summary.constructCount} 个构念 · ${codebook.summary.reverseCount} 道反向题${studySyncCandidate?` · 可同步全案 ${studySyncCandidate.questionCount} 题 / ${studySyncCandidate.constructCount} 个构念`:''}`:'正在载入变量编码簿…'}</summary><p>按第十七届独立附录标准实时推导 9 列变量编码簿（统一约定 -99 为跳题或系统缺失、-98 为拒答或不确定缺失，反向李克特题按 (min + max) - x 如 6 - x 重编码，同步核验潜变量 CFA 自由度）。</p>{studySyncCandidate&&<div className={styles.notice} role="status" data-testid="codebook-study-sync-banner"><p>检测到当前问卷仍为 1 题空白初始模板，而已关联{studySyncCandidate.sourceLabel}“{cleanDisplay(studySyncCandidate.targetDesign.title)}”（含 {studySyncCandidate.questionCount} 题 · {studySyncCandidate.constructCount} 个量表构念）。可一键同步构念结构以刷新 9 列编码簿与三角互证表，并支持撤销恢复。</p><div className={styles.toolbar}><button type="button" className={styles.primary} data-testid="sync-study-constructs-btn" disabled={reading||hasPendingNumbers||!!confirmation} onClick={syncStudyConstructs}>一键同步当前全案构念结构</button></div></div>}{codebook&&<><div className={styles.toolbar}><button type="button" onClick={()=>copyCodebook('markdown')}>{copiedCodebookKind==='markdown'?'已复制三线表 Markdown':'复制三线表 Markdown'}</button><button type="button" onClick={()=>copyCodebook('appendix')}>{copiedCodebookKind==='appendix'?'已复制盲审安全附录块':'复制盲审安全附录块'}</button></div>{codebook.constructs.length>0&&<p>潜变量 CFA 就绪核查：{codebook.constructs.map(c=>`${c.construct}（${c.cfaReadinessLabel}）`).join('；')}</p>}<div className={styles.tableScroll} tabIndex={0} aria-label="调查问卷变量编码簿 9 列对照表，可横向滚动"><table><thead><tr>{codebook.headers.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{codebook.rows.map((row,rIdx)=><tr key={codebook.entries[rIdx]?.questionId??rIdx}>{row.map((cell,cIdx)=>cIdx===0?<th key={cIdx} scope="row">{cell}</th>:<td key={cIdx}>{cell}</td>)}</tr>)}</tbody></table></div><p>{codebook.note}</p></>}</details></div>
      <div className={styles.card}><details aria-label="前哨深访三级编码与正式量表定量路径三角互证" data-testid="mixed-triangulation-strip"><summary><strong>前哨深访主轴范畴与正式量表定量路径 1:1 三角互证</strong> · {triangulation?`对位 ${triangulation.linkCount} 组 · 互证完整率 ${(triangulation.concordanceRate*100).toFixed(0)}% · Cohen's κ = ${triangulation.cohensKappa.toFixed(3)}（${triangulation.kappaPassed?'双人背靠背高信度':'一致性待复核'}） · ${triangulation.triangulationPassed?'收敛达标':'待补互证'}`:'正在按需加载混合方法三角互证矩阵…'}</summary><p>按混合方法探索性序列设计规范，将前哨半结构化深访提炼的主轴范畴与当前问卷正式量表潜变量构念执行 1:1 三角互证核验，同步报告双人背靠背独立编码一致性系数与理论饱和度。</p>{triangulation&&<><div className={styles.toolbar}><button type="button" className={styles.primary} onClick={writeTriangulationAppendix}>{appendedTriangulationSig===triangulationSig?'已写入报告三角互证附录（点击同步刷新）':'一键写入报告三角互证附录'}</button><button type="button" onClick={copyTriangulationMarkdown}>{copiedTriangulationSig===triangulationSig?'已复制三角互证三线表':'复制三角互证三线表'}</button></div><p>统领核心范畴：{cleanDisplay(triangulation.selectiveCoreTheme)} · 强收敛互证 {triangulation.strongConvergenceCount}/{triangulation.linkCount} · 边界互补修正 {triangulation.boundaryComplementaryCount}/{triangulation.linkCount} · 理论饱和预留 {triangulation.saturationHoldoutCount} 份 · 新范畴 {triangulation.saturationNewCodes}</p><div className={styles.tableScroll} tabIndex={0} aria-label="前哨深访主轴范畴与正式量表构念 1:1 三角互证表，可横向滚动"><table><thead><tr>{triangulation.headers.map(h=><th key={h} scope="col">{h}</th>)}</tr></thead><tbody>{triangulation.rows.map((row,rIdx)=><tr key={triangulation.evaluatedLinks[rIdx]?.axialCode??`summary-${rIdx}`}>{row.map((cell,cIdx)=>cIdx===0?<th key={cIdx} scope="row">{cell}</th>:<td key={cIdx}>{cell}</td>)}</tr>)}</tbody></table></div><p>{triangulation.note}</p></>}</details></div>
    </div>}
    <details className={styles.sources}><summary>保存说明与设计依据</summary><p className={styles.storage}>编辑保留在本页，本页不收集受访者答卷。{hosted?'云端保存与历史版本见项目工作台；请明确保存当前设计。':localOnly?'请下载本地备份；也可到“我的项目”编辑并保存云端版本。':'可下载本地备份，或在问卷库中明确保存。'}刷新会丢失未保存编辑和暂存输入。最多 80 题，支持最近 40 步撤销。</p><p>自动检查只核对结构与少量措辞线索；合理选项是否齐全、题意是否被正确理解、量表是否适用，都需要实际研究。</p><ul><li><a href="https://aapor.org/standards-and-ethics/best-practices/" target="_blank" rel="noopener noreferrer">AAPOR · 调查设计与预试</a></li><li><a href="https://www.pewresearch.org/writing-survey-questions/" target="_blank" rel="noopener noreferrer">Pew Research Center · 题目措辞与顺序</a></li><li><a href="https://www.census.gov/about/policies/quality/standards/standarda2.html" target="_blank" rel="noopener noreferrer">U.S. Census · 工具预试与功能测试参考</a></li></ul><p>最近核查于 2026-09-27。</p></details>
    <dialog className={styles.confirmDialog} ref={confirmDialog} aria-labelledby="design-confirm-title" aria-describedby="design-confirm-description" onCancel={event=>{event.preventDefault();finishConfirmation(false);}}>
      <span className={styles.confirmEyebrow}>保护当前设计</span><h3 id="design-confirm-title">确认这次更改？</h3><p id="design-confirm-description">{confirmation}</p>
      <div><button type="button" ref={cancelConfirm} onClick={()=>finishConfirmation(false)}>取消，保留当前设计</button><button type="button" className={styles.primary} onClick={()=>finishConfirmation(true)}>确认更改</button></div>
    </dialog>
  </section>;
}
