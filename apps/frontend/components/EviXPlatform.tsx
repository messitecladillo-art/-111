"use client";
import type { ChartThemeId } from '@/lib/chart-types';
import {
  FormEvent,
  cloneElement,
  useLayoutEffect,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import type { GateName, ProjectStage } from "@/data/control-plane-contract.generated";
import { useWorkbenchNav, type WorkbenchPanel } from "@/components/workbench/nav-context";
import { useWorkbenchTheme } from "@/components/workbench/shell-kit";
import type { EditorContent } from "@/lib/editor-model";
import type { Questionnaire } from "@/lib/questionnaire";
import type { ProjectView } from "@/lib/agent/illumination";
import type { EditingStudioHandle } from '@/components/editors/EditingStudio';
import type { SectionRevisionProposal, RevisionApplyResult } from '@/lib/agent/section-revision';
import type { ArtifactRecord } from '@/lib/agent/artifact-library';
import type { ReportRunScope } from '@/lib/agent/report-work';
import type { DemoPack } from "@/lib/agent/demo-study";
import type { AgentQuestionnaireProposal } from "@/lib/agent-questionnaire-proposal";
import dynamic from 'next/dynamic';
import Link from 'next/link';

const ChoiceGroup = dynamic(() => import('@/components/ChoiceGroup'), { loading: () => <p role="status">正在载入证据选项…</p> });
const WorkbenchShell = dynamic(() => import('@/components/WorkbenchShell'));
const CaseLibrary = dynamic(() => import('@/components/cases/ReportCaseLibrary'), { ssr: false, loading: () => <p role="status">正在载入案例研究库</p> });
const ProjectPortal = dynamic(() => import('@/components/workspace/ProjectPortal'), { ssr: false, loading: () => <p role="status">正在载入项目门户</p> });
const DiagnosisActions = dynamic(() => import('@/components/DiagnosisActions'), { ssr: false, loading: () => <p role="status">正在载入诊断建议面板</p> });
const EditingStudio = dynamic(() => import('@/components/editors/EditingStudio'));
const SurveyLab = dynamic(() => import('@/components/analysis/SurveyLab'));
const QuestionnaireStudio = dynamic(() => import('@/components/design/QuestionnaireStudio'));
const NetExamStudio = dynamic(() => import('@/components/exam/NetExamStudio'), { ssr: false, loading: () => <p role="status">正在载入网赛题库…</p> });
const SamplingWorkbench = dynamic(() => import('@/components/sampling/SamplingWorkbench'), { ssr: false, loading: () => <p role="status">正在载入抽样设计…</p> });
const SubmissionPreflight = dynamic(() => import('@/components/preflight/SubmissionPreflight'), { ssr: false, loading: () => <p role="status">正在载入提交前体检…</p> });
const DefenseStudio = dynamic(() => import('@/components/defense/DefenseStudio'));
const SiliconLab = dynamic(() => import('@/components/silicon/SiliconLab'));
const ResearchCanvas = dynamic(() => import('@/components/canvas/ResearchCanvas'), { ssr: false, loading: () => <p className="wb-canvas-loading" role="status">正在载入研究画布…</p> });
const TopicLab = dynamic(() => import('@/components/topic-lab/TopicLab'), { ssr: false, loading: () => <p className="topic-lab-loading" role="status">正在载入词云与选题…</p> });
const TopicAdvisor = dynamic(() => import('@/components/topic-advisor/TopicAdvisor'), { ssr: false, loading: () => <p role="status">正在载入选题顾问…</p> });
const TopicModelProposalLazy = dynamic(() => import('@/components/topic-advisor/TopicModelProposalLazy'), { ssr: false, loading: () => <p role="status">正在载入研究提案面板</p> });
const HostedServices = dynamic(() => import('@/components/hosted/HostedServices'), { loading: () => <p role="status">正在载入个人服务面板</p> });
const WorkbenchOverviewStack = dynamic(() => import('@/components/overview/WorkbenchOverviewStack'), { loading: () => <p role="status">正在载入研究概览…</p> });
const RuleWorkbenchLazy = dynamic(() => import('@/components/workbench/RuleWorkbenchPanel'), { loading: () => <p role="status">正在载入五维赛事规则…</p> });
export const RuleWorkbench = RuleWorkbenchLazy;

import { useHostedSession } from '@/components/hosted/HostedSession';
import { anonymousCanvasIdentity, LOCAL_CANVAS_WORKSPACE, type CanvasIdentity } from '@/lib/canvas/scope';
import { useHandoffAcknowledgement, useWorkbenchHandoffs } from '@/components/workbench/useWorkbenchHandoffs';
import { parseDiagnosisBriefSource, type DiagnosisBriefInput, type DiagnosisBriefSource } from '@/lib/diagnosis-brief-source';
import type { DesignSnapshot } from '@/lib/questionnaire-mapping';
import type { DatasetValue } from '@/lib/canvas/execute';
import type { ReportRunSource } from '@/lib/agent/report-run';
import type { FullReportPack } from '@/lib/agent/full-report-pipeline';
import type { FigureTweak } from '@/lib/agent/figure-tweak';
import type { LiteratureWorkspaceSnapshot } from '@/lib/topic-lab/workspace';
import { literatureEvidenceReference, parseLiteratureEvidenceReference, literatureEvidenceReferencesEqual, type LiteratureEvidenceReference } from '@/lib/topic-lab/evidence-reference';
import type { ResearchStageId } from '@/lib/agent/research-stages';

const researchStageHash = (stage: ResearchStageId): string => `#research/${stage}`;

type UnknownRecord = Record<string, unknown>;
type DiagnosisResult = {
  score: number | null; verdict: string; summary: string; risks: string[]; nextActions: string[]; actionCodes: string[];
  dimensions: Array<{ label: string; score: number }>;
  transitionPlan: { currentStage: ProjectStage; nextStage: ProjectStage | null; requiredGates: GateName[]; requiredArtifacts: string[]; note: string } | null;
};

type DraftRuntime = {
  draft: typeof import('@/lib/agent/report-draft');
  model: typeof import('@/lib/editor-model');
};
let cachedDraftRuntime: DraftRuntime | null = null;
let draftRuntimePromise: Promise<DraftRuntime> | null = null;
const loadDraftRuntime = () =>
  (draftRuntimePromise ??= Promise.all([import('@/lib/agent/report-draft'), import('@/lib/editor-model')])
    .then(([draft, model]) => (cachedDraftRuntime = { draft, model }))
    .catch(err => { draftRuntimePromise = null; throw err; }));

type ResultRegMod = typeof import('@/lib/result-registration');
let cachedResultReg: ResultRegMod | null = null;
let resultRegPromise: Promise<ResultRegMod> | null = null;
const loadResultReg = () =>
  (resultRegPromise ??= import('@/lib/result-registration')
    .then(m => (cachedResultReg = m))
    .catch(err => { resultRegPromise = null; throw err; }));

function createBlankReportFallback(): EditorContent {
  return {
    version: 1,
    title: "我的市场调查研究",
    subtitle: "研究报告 · 写作草稿",
    accent: "teal",
    report: [{ id: "section-1", title: "摘要", body: "摘要写作提示\n概括研究问题、调查方式、核心发现与行动建议。", source: "" }],
    slides: [{ id: "slide-1", title: "我的市场调查研究", body: "从真实问题到可执行的建议", aside: "", notes: "先介绍研究对象和核心问题。", layout: "cover" }],
  };
}

const GATE_LABELS: Record<GateName, string> = { rule: "规则", problem: "问题", design: "设计", fieldwork: "田野", data: "数据", inference: "推断", action: "行动", visual: "视觉", submission: "提交" };
const STAGE_LABELS: Record<ProjectStage, string> = { intake: "项目接入", rule_lock: "规则锁定", problem_framing: "问题定义", exploratory_research: "探索研究", survey_design: "调研设计", fieldwork: "田野执行", data_analysis: "数据分析", insight_action: "洞察行动", report_visual: "报告视觉", defense: "答辩准备", submission_ready: "提交就绪", closed: "已封存" };
const GATE_NAME_IDS = Object.keys(GATE_LABELS) as GateName[];
const PROJECT_STAGE_IDS = Object.keys(STAGE_LABELS) as ProjectStage[];
const STAGES = PROJECT_STAGE_IDS.map(stage => [stage, STAGE_LABELS[stage]] as const);

const isRecord = (v: unknown): v is UnknownRecord => typeof v === "object" && v !== null && !Array.isArray(v);
function readString(r: UnknownRecord, keys: string[], fallback = "未知") {
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
    if (Array.isArray(v)) {
      const t = v.filter((x): x is string => typeof x === "string" && Boolean(x.trim())).map(x => x.trim()).join("、");
      if (t) return t;
    }
  }
  return fallback;
}
function readStringArray(r: UnknownRecord, keys: string[]) {
  for (const k of keys) {
    const v = r[k];
    if (Array.isArray(v)) return v.map(x => (typeof x === "string" ? x : isRecord(x) ? readString(x, ["text", "title", "action", "message"], "") : "")).filter(Boolean);
  }
  return [];
}
const safeScore = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v <= 1 ? v * 100 : v))) : null);

function normalizeDiagnosis(payload: unknown): DiagnosisResult {
  const root = isRecord(payload) && isRecord(payload.diagnosis) ? payload.diagnosis : isRecord(payload) && isRecord(payload.data) ? payload.data : payload;
  const r = isRecord(root) ? root : {};
  const dimensions: Array<{ label: string; score: number }> = [];
  const rawDim = r.dimensions ?? r.dimensionScores ?? r.dimension_scores;
  const rawScores = isRecord(r.scores) ? r.scores : {};
  const rawPlan = isRecord(r.transitionPlan) ? r.transitionPlan : null;
  if (Array.isArray(rawDim)) {
    for (const item of rawDim) {
      if (!isRecord(item)) continue;
      const s = safeScore(item.score ?? item.value);
      if (s !== null) dimensions.push({ label: readString(item, ["label", "name", "dimension"], "维度"), score: s });
    }
  } else if (isRecord(rawDim)) {
    for (const [label, val] of Object.entries(rawDim)) {
      const s = safeScore(isRecord(val) ? val.score : val) ?? (typeof rawScores[label] === "number" ? Math.min(100, Number(rawScores[label]) * 4) : null);
      if (s !== null) dimensions.push({ label: typeof val === "string" ? val : label, score: s });
    }
  }
  return {
    score: safeScore(r.score ?? r.readiness ?? r.overallScore ?? r.overall_score),
    verdict: readString(r, ["verdict", "level", "rating"], "项目准备度"),
    summary: readString(r, ["summary", "analysis", "message", "disclaimer"], "接口已返回诊断结果，请结合风险和下一步执行。"),
    risks: readStringArray(r, ["risks", "riskItems", "risk_items", "blockers"]),
    nextActions: readStringArray(r, ["nextSteps", "nextActions", "next_actions", "recommendations", "actions"]),
    actionCodes: Array.isArray(r.nextSteps) ? [...new Set(r.nextSteps.filter(isRecord).map(x => x.code).filter((c): c is string => typeof c === 'string' && c.length <= 100))].slice(0, 10) : [],
    dimensions,
    transitionPlan: rawPlan && (PROJECT_STAGE_IDS as readonly string[]).includes(String(rawPlan.currentStage))
      ? {
          currentStage: rawPlan.currentStage as ProjectStage,
          nextStage: (PROJECT_STAGE_IDS as readonly string[]).includes(String(rawPlan.nextStage)) ? (rawPlan.nextStage as ProjectStage) : null,
          requiredGates: readStringArray(rawPlan, ["requiredGates"]).filter((g): g is GateName => (GATE_NAME_IDS as readonly string[]).includes(g)),
          requiredArtifacts: readStringArray(rawPlan, ["requiredArtifacts"]),
          note: readString(rawPlan, ["note"], "只读材料清单不代表质量门禁已通过。"),
        }
      : null,
  };
}

async function apiRequest(path: string, init?: RequestInit) {
  const ctl = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => { timedOut = true; ctl.abort(); }, 10_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, ctl.signal]) : ctl.signal;
  try {
    const res = await fetch(path, { ...init, signal, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}), ...init?.headers } });
    const payload = (res.headers.get("content-type") ?? "").includes("application/json") ? await res.json() : null;
    if (!res.ok) {
      const detail = isRecord(payload) ? (isRecord(payload.error) ? readString(payload.error, ["message", "detail"], "") : readString(payload, ["message", "detail"], "")) : "";
      throw new Error(detail || `服务暂时不可用（${res.status}）`);
    }
    return payload;
  } catch (error) {
    if (timedOut) throw new Error("请求超过 10 秒仍未完成，请重试");
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    if (error instanceof Error && error.message !== "Failed to fetch") throw error;
    throw new Error("无法连接服务，请检查网络后重试");
  } finally {
    window.clearTimeout(timeout);
  }
}

export function DiagnosisPanel({onBriefSource,incomingSource,requestedMode,literature,onLiterature,projectPaletteId}:{onBriefSource?:(source:DiagnosisBriefSource|null)=>void;incomingSource?:DiagnosisBriefSource|null;requestedMode?:{id:string;mode:'advisor'|'readiness'|'topics'};literature?:LiteratureWorkspaceSnapshot|null;onLiterature?:(snapshot:LiteratureWorkspaceSnapshot|null)=>void;projectPaletteId?:ChartThemeId}={}) {
  const theme = useWorkbenchTheme();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DiagnosisResult | null>(null);
  const [resultSource,setResultSource]=useState<DiagnosisBriefSource|null>(null);
  const [topicEvidence,setTopicEvidence]=useState<LiteratureEvidenceReference|null>(null);
  const liveLiterature=useRef(literature);
  useLayoutEffect(()=>{liveLiterature.current=literature;},[literature]);
  const evidenceCurrent=useCallback((evidence:LiteratureEvidenceReference)=>!!liveLiterature.current&&literatureEvidenceReferencesEqual(evidence,literatureEvidenceReference(liveLiterature.current)),[]);
  const [mode,setMode]=useState<"advisor"|"readiness"|"topics">("advisor");
  const [topicsOpened,setTopicsOpened]=useState(false);
  const requestEpoch=useRef(0);
  const manualEdit=useRef(false),pendingIncoming=useRef<DiagnosisBriefSource|null>(null);
  const [pendingSource,setPendingSource]=useState<DiagnosisBriefSource|null>(null);
  const [form, setForm] = useState({
    title: "",
    decisionOwner: "",
    population: "",
    geography: "",
    stage: "intake",
    problem: "",
    evidenceStatus: "",
  });
  const loadIncoming=useCallback((source:DiagnosisBriefSource)=>{
    if(source.schemaVersion===2&&!evidenceCurrent(source.literature)){pendingIncoming.current=null;setPendingSource(null);setError('文献语料或参数已变化，请重新选择文献方案。');return false;}
    requestEpoch.current++;setSubmitting(false);setError('');setResult(null);setResultSource(null);
    manualEdit.current=false;pendingIncoming.current=null;setPendingSource(null);
    setForm({...source.input});setTopicEvidence(source.schemaVersion===2?source.literature:null);setMode(current=>current==='topics'?'topics':'readiness');
    return true;
  },[evidenceCurrent]);
  /* eslint-disable react-hooks/set-state-in-effect -- Consume scoped host commands without remounting this editor; revoke only a changed evidence version. */
  useEffect(()=>{
    if(!incomingSource){pendingIncoming.current=null;setPendingSource(null);return;}
    if(incomingSource.schemaVersion===2&&!evidenceCurrent(incomingSource.literature)){pendingIncoming.current=null;setPendingSource(null);setError('文献语料或参数已变化，请重新选择文献方案。');return;}
    const source=parseDiagnosisBriefSource(incomingSource);
    if(manualEdit.current){pendingIncoming.current=source;setPendingSource(source);return;}
    loadIncoming(source);
  },[incomingSource,evidenceCurrent,loadIncoming]);
  useEffect(()=>{if(requestedMode){setMode(requestedMode.mode);if(requestedMode.mode==='topics')setTopicsOpened(true);}},[requestedMode]);
  useEffect(()=>{if(topicEvidence&&!evidenceCurrent(topicEvidence)){requestEpoch.current++;setSubmitting(false);setTopicEvidence(null);setResult(null);setResultSource(null);onBriefSource?.(null);setError('文献语料或参数已变化，请重新核对基于文献的选题。');}},[literature,topicEvidence,onBriefSource,evidenceCurrent]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const update = (field: keyof typeof form, value: string) => {
    manualEdit.current=true;
    requestEpoch.current++;setSubmitting(false);setResult(null);setResultSource(null);setTopicEvidence(null);setError('');onBriefSource?.(null);
    setForm((current) => ({ ...current, [field]: value }));
  };
  useEffect(()=>()=>{requestEpoch.current++;},[]);
  const openMode = (next: 'advisor' | 'readiness' | 'topics') => {
    setMode(next);
    if (next === 'topics') setTopicsOpened(true);
    if (requestedMode && requestedMode.mode !== next) {
      window.location.assign(researchStageHash(next === 'topics' ? 'literature' : next === 'readiness' ? 'diagnosis' : 'topic'));
    }
  };
  const applyTopic=(topic:{title:string;decisionOwner:string;population?:string;geography?:string;problem?:string;evidence?:LiteratureEvidenceReference})=>{
    let evidence:LiteratureEvidenceReference|null=null;
    try{if(topic.evidence){evidence=parseLiteratureEvidenceReference(topic.evidence);if(!evidenceCurrent(evidence))throw Error('文献语料或参数已变化，请重新生成选题画像。');}}
    catch(failure){setError(failure instanceof Error?failure.message:'文献证据无效。');return;}
    manualEdit.current=false;pendingIncoming.current=null;setPendingSource(null);
    requestEpoch.current++;setSubmitting(false);setResult(null);setResultSource(null);setError('');onBriefSource?.(null);
    setTopicEvidence(evidence);
    setForm(current=>({...current,title:topic.title,decisionOwner:topic.decisionOwner||current.decisionOwner,population:topic.population??current.population,geography:topic.geography??current.geography,problem:topic.problem??current.problem,evidenceStatus:"proposed"}));
    setMode("readiness");
    requestAnimationFrame(()=>document.getElementById("diagnose")?.scrollIntoView({behavior:"smooth",block:"start"}));
  };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    manualEdit.current=true;
    setSubmitting(true);
    setError("");
    setResult(null);
    setResultSource(null);onBriefSource?.(null);
    const epoch=++requestEpoch.current;
    const input={...form,title:form.title.trim(),problem:form.problem.trim(),decisionOwner:form.decisionOwner.trim(),population:form.population.trim(),geography:form.geography.trim()};
    try {
      const payload = await apiRequest("/api/diagnose", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if(epoch!==requestEpoch.current||topicEvidence&&!evidenceCurrent(topicEvidence))return;
      setResult(normalizeDiagnosis(payload));
      setResultSource(parseDiagnosisBriefSource({id:crypto.randomUUID(),input:input as DiagnosisBriefInput,...(topicEvidence?{schemaVersion:2,literature:topicEvidence}:{})}));
    } catch (requestError) {
      if(epoch===requestEpoch.current)setError(requestError instanceof Error ? requestError.message : "诊断服务暂时不可用");
    } finally {
      if(epoch===requestEpoch.current)setSubmitting(false);
    }
  }

  return (
    <section className="section section-diagnose" id="diagnose" aria-labelledby="diagnose-title">
      <div className="section-heading inverted">
        <div><span className="eyebrow">选题与诊断</span><h2 id="diagnose-title">{mode==="advisor"?"从身边的变化，找到值得研究的问题":mode==="topics"?"从文献里找方向，用证据筛选题目":"先暴露证据缺口，再安排最短修复路径"}</h2></div>
        <p>{mode==="advisor"?"把热点、地区与团队资源放在一起，找到一个能做深、能落地的研究切口。":mode==="topics"?"导入文献，看清领域结构、前沿与空白，再为候选题目生成逐项可追溯的证据画像。":"填写当前项目状态，缺失信息可标为未知。"}</p>
      </div>
      <div className="diagnose-modes" role="tablist" aria-label="诊断类型">
        {([["advisor","选题顾问","热点线索 · 地区资源 · 研究切口"],["readiness","项目诊断","检查证据缺口与下一步"],["topics","文献图谱","领域结构 · 研究空白 · 证据画像"]] as const).map(([id,label,hint])=><button key={id} type="button" role="tab" id={`dg-tab-${id}`} aria-selected={mode===id} aria-controls={`dg-panel-${id}`} tabIndex={mode===id?0:-1} onClick={()=>openMode(id)} onKeyDown={event=>{if(!["ArrowRight","ArrowLeft","Home","End"].includes(event.key))return;event.preventDefault();const order=["advisor","readiness","topics"] as const;const index=order.indexOf(id);const next=event.key==="Home"?order[0]:event.key==="End"?order[2]:order[(index+(event.key==="ArrowRight"?1:2))%3];openMode(next);document.getElementById(`dg-tab-${next}`)?.focus();}}><strong>{label}</strong><small>{hint}</small></button>)}
      </div>
      {pendingSource&&<div className="hosted-notice" role="status"><p>有新的研究简介。载入后将替换当前表单。</p><button type="button" className="secondary-button" onClick={()=>{const source=pendingIncoming.current;if(source)loadIncoming(source);}}>载入新研究简介</button></div>}
      <div role="tabpanel" id="dg-panel-advisor" aria-labelledby="dg-tab-advisor" hidden={mode!=="advisor"}><TopicAdvisor onUseTopic={applyTopic} renderEnhancement={context=><TopicModelProposalLazy {...context} onUseTopic={applyTopic}/>}/></div>
      <div role="tabpanel" id="dg-panel-topics" aria-labelledby="dg-tab-topics" hidden={mode!=="topics"}>{topicsOpened&&<TopicLab onUseTopic={applyTopic} initialSnapshot={literature} onSnapshot={onLiterature} projectPaletteId={projectPaletteId}/>}</div>
      <div role="tabpanel" id="dg-panel-readiness" aria-labelledby="dg-tab-readiness" hidden={mode!=="readiness"}>
      <div className="diagnose-grid">
        <form className="diagnose-form" onSubmit={submit} onCompositionStart={()=>{manualEdit.current=true;}} aria-busy={submitting}>
          <fieldset disabled={submitting}>
            <div className="form-grid two-cols">
              <label><span>项目名称</span><input required value={form.title} onChange={(event) => update("title", event.target.value)} placeholder="银发人群智能出行与社区适老化研究" /></label>
              <label><span>决策主体</span><input required value={form.decisionOwner} onChange={(event) => update("decisionOwner", event.target.value)} placeholder="明确到组织或职能角色" /></label>
              <label><span>目标人群</span><input required value={form.population} onChange={(event) => update("population", event.target.value)} placeholder="写清纳入、排除边界" /></label>
              <label><span>地理范围</span><input required value={form.geography} onChange={(event) => update("geography", event.target.value)} placeholder="城市、区县或具体场景" /></label>
              <label className="diagnosis-stage"><span>自报工作阶段 <small>仅用于准备度诊断</small></span><select value={form.stage} onChange={(event) => update("stage", event.target.value)}>{STAGES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
              <div className="diagnosis-evidence-options">
              <ChoiceGroup legend="证据成熟度（请选择真实状态）" name="diagnosis-evidence" value={form.evidenceStatus} onChange={(value) => update("evidenceStatus", value)} tone={theme} required options={[
                { value: "none", label: "尚无证据" },
                { value: "proposed", label: "仅有拟议方案" },
                { value: "partial", label: "已有部分证据" },
                { value: "verified", label: "来源与口径已核验" },
              ]} />
              </div>
            </div>
            <label><span>真实决策问题</span><textarea required rows={4} value={form.problem} onChange={(event) => update("problem", event.target.value)} placeholder="谁要在什么期限内，依据哪些证据，在什么选项间作何取舍？" /></label>
            <button className="primary-button gold-button" type="submit">{submitting ? "正在检查…" : "检查缺口与下一步"}</button>
          </fieldset>
        </form>
        <div className="diagnosis-result" aria-live="polite" aria-busy={submitting}>
          {submitting && <div className="result-placeholder" role="status"><span className="evidence-orbit" aria-hidden="true">…</span><h3>正在检查研究准备度</h3></div>}
          {!submitting && !result && !error && <div className="result-placeholder"><span className="evidence-orbit" aria-hidden="true">Q</span><h3>等待真实输入</h3><p>诊断结果将按“分数—风险—下一步”呈现，并保留未知项。</p></div>}
          {!submitting && error && <div className="result-placeholder error-state" role="alert"><span className="evidence-orbit">!</span><h3>暂时无法完成诊断</h3><p>{error}。表单内容仍保留，可稍后重试。</p></div>}
          {!submitting && result && <>
            <div className="result-overview">
              <div className="score-ring" style={{ "--score": result.score ?? 0 } as React.CSSProperties} aria-label={result.score === null ? "综合分数未返回" : `综合分数 ${result.score} 分`}>
                <strong>{result.score ?? "—"}</strong><span>/ 100</span>
              </div>
              <div><span className="result-label">自报信息 · 启发式指标</span><h3>优先处理下面的证据缺口</h3><p>{result.summary}</p></div>
            </div>
            {result.dimensions.length > 0 && <div className="dimension-list">{result.dimensions.map((item) => <div className="dimension-row" key={item.label}><span>{item.label}</span><div className="meter"><i style={{ width: `${item.score}%` }} /></div><strong>{item.score}</strong></div>)}</div>}
            <div className="result-columns">
              <div><h4>主要风险</h4>{result.risks.length ? <ul className="risk-list">{result.risks.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="muted">接口未返回风险项，不能据此视为无风险。</p>}</div>
              <div><h4>下一步</h4>{result.nextActions.length ? <ol className="action-list">{result.nextActions.map((item) => <li key={item}>{item}</li>)}</ol> : <p className="muted">接口未返回行动项，请补充输入后复诊。</p>}</div>
            </div>
            {result.transitionPlan && <div className="diagnosis-materials">
              <div><span className="result-label">权威工作流材料清单</span><h4>{STAGE_LABELS[result.transitionPlan.currentStage]} → {result.transitionPlan.nextStage ? STAGE_LABELS[result.transitionPlan.nextStage] : "无下一阶段"}</h4></div>
              <dl>
                <div><dt>需就绪的质量门禁</dt><dd>{result.transitionPlan.requiredGates.length ? result.transitionPlan.requiredGates.map((gate) => GATE_LABELS[gate]).join("、") : "本次阶段衔接无前置门禁"}</dd></div>
                <div><dt>需准备的产物</dt><dd>{result.transitionPlan.requiredArtifacts.length ? result.transitionPlan.requiredArtifacts.join("、") : "无新增产物"}</dd></div>
              </dl>
              <p>{result.transitionPlan.note}</p>
            </div>}
            {resultSource&&<DiagnosisActions codes={result.actionCodes} source={resultSource} onPrepare={source=>{onBriefSource?.(source);window.location.hash=requestedMode ? researchStageHash('questionnaire') : 'design';}}/>}
          </>}
        </div>
      </div>
      </div>
    </section>
  );
}

function CanvasPanel({ dataset, design, projectId }: { dataset: DatasetValue | null; design: DesignSnapshot | null; projectId: string | null }) {
  const nav = useWorkbenchNav(), auth = useHostedSession(), mounted = useRef(true);
  useLayoutEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [guest] = useState<CanvasIdentity>(() => {
    let storage: Storage | null = null;
    try { storage = typeof window === 'undefined' ? null : window.sessionStorage; } catch { /* Ephemeral guest scope */ }
    return anonymousCanvasIdentity(storage, () => crypto.randomUUID());
  });
  if (auth.loading || !auth.session) return <p className="wb-canvas-loading" role="status">{auth.error ? '账号状态暂未就绪，请重新连接。' : '正在核对画布归属…'}</p>;
  const ownerId = auth.session.authenticated ? auth.session.user?.id ?? null : null;
  if (auth.session.authenticated && !ownerId) return <p className="wb-canvas-loading" role="alert">画布归属未确定，请重新登录。</p>;
  return <ResearchCanvas storageScope={{ identity: ownerId ? { kind: 'account', id: ownerId } : guest, projectId: projectId ?? LOCAL_CANVAS_WORKSPACE }} identityEpoch={auth.identityEpoch} isCurrentScope={() => mounted.current && auth.isCurrentIdentity(ownerId, auth.identityEpoch)} workspaceDataset={dataset} design={design} onOpen={nav.openFromCanvas} onShowWorkbench={nav.showWorkbench} focus={nav.canvasFocus} active={nav.section === 'canvas'} />;
}

function canonicalSourceKey(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalSourceKey).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonicalSourceKey((value as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function isBlankDefaultReportTemplate(content: EditorContent | null | undefined): boolean {
  if (!content) return true;
  if (content.coverImage || content.frameImage || content.illustrations?.length || content.quality?.results?.length || content.quality?.findings?.length || content.references?.length) return false;
  const proseChars = content.report.reduce((sum, s) => sum + s.body.trim().length + (s.blocks ?? []).reduce((n, b) => n + b.text.trim().length, 0), 0);
  return proseChars < 500 && (content.title.trim() === "我的市场调查研究" || !content.title.trim() || proseChars === 0);
}

export function useWorkbenchModules(observeReport = false, projectId: string | null = null, requestedResearchStage: ResearchStageId | null = null, researchStageVisit = 0) {
  const { session, identityEpoch, loading, isCurrentAccount, isCurrentIdentity } = useHostedSession();
  const draftOwner = observeReport && !loading ? (session?.authenticated && session.user?.id ? session.user.id : 'guest') : null;
  const identityScope = JSON.stringify(['workspace', session?.user?.id ?? null, identityEpoch]);
  const workspaceScope = JSON.stringify([identityScope, projectId]);
  const scopeTicket = useMemo(() => ({ scope: workspaceScope }), [workspaceScope]);
  const activeScope = useRef<typeof scopeTicket | null>(scopeTicket);

  const [benchmarkEpoch, setBenchmarkEpoch] = useState(0);
  const [draftRt, setDraftRt] = useState<DraftRuntime | null>(() => cachedDraftRuntime);
  const draftOwnerRef = useRef(draftOwner);
  useLayoutEffect(() => { draftOwnerRef.current = draftOwner; }, [draftOwner]);
  useEffect(() => {
    if (!observeReport || cachedDraftRuntime) return;
    let alive = true;
    void loadDraftRuntime().then(rt => {
      if (!alive) return;
      setDraftRt(rt);
      if (draftOwnerRef.current && typeof window !== 'undefined' && rt.draft.readReportDraft(draftOwnerRef.current, projectId)) {
        setBenchmarkEpoch(e => e + 1);
      }
    }, () => {});
    return () => { alive = false; };
  }, [observeReport, projectId]);
  const activeDraftRt = draftRt ?? cachedDraftRuntime;
  const activeDraftRtRef = useRef<DraftRuntime | null>(activeDraftRt);
  useLayoutEffect(() => { activeDraftRtRef.current = activeDraftRt; }, [activeDraftRt]);

  useLayoutEffect(() => {
    activeScope.current = scopeTicket;
    return () => {
      activeScope.current = null;
      activeDraftRtRef.current?.draft.flushReportDraft();
    };
  }, [scopeTicket]);

  const currentScope = useCallback(() => activeScope.current === scopeTicket, [scopeTicket]);
  const revisionEditor = useRef<EditingStudioHandle | null>(null);
  const readRevisionSnapshot = useCallback(() => (currentScope() ? revisionEditor.current?.readRevisionSnapshot() ?? null : null), [currentScope]);
  const reviseSection = useCallback((proposal: SectionRevisionProposal, scope: ReportRunScope): RevisionApplyResult => {
    if (!currentScope() || loading || !scope.owner || !isCurrentAccount(scope.owner, scope.epoch) || scope.project !== projectId) return { ok: false, reason: '登录或项目已变化，请重新确认。' };
    return revisionEditor.current?.reviseSection(proposal, scope) ?? { ok: false, reason: '编辑器尚未就绪。' };
  }, [currentScope, loading, isCurrentAccount, projectId]);
  const applyArtifact = useCallback((record: ArtifactRecord, targetSection: string | null): RevisionApplyResult => {
    if (!currentScope() || loading || !session || !isCurrentIdentity(session.authenticated ? session.user?.id ?? null : null, identityEpoch)) return { ok: false, reason: '登录或项目已变化，请重新选择成果。' };
    return revisionEditor.current?.applyArtifact(record, targetSection) ?? { ok: false, reason: '编辑器尚未就绪，请打开报告。' };
  }, [currentScope, loading, session, isCurrentIdentity, identityEpoch]);

  const storedDraft = useMemo(
    () => (draftOwner && activeDraftRt && typeof window !== 'undefined' ? activeDraftRt.draft.readReportDraft(draftOwner, projectId) : null),
    [draftOwner, projectId, activeDraftRt],
  );
  const { store: handoffs, snapshot: exchange } = useWorkbenchHandoffs(workspaceScope, identityScope);

  const hasPendingResult = Boolean(exchange.pending.result);
  const [regMod, setRegMod] = useState<ResultRegMod | null>(() => cachedResultReg);
  useEffect(() => {
    if (!hasPendingResult || cachedResultReg) return;
    let alive = true;
    void loadResultReg().then(mod => { if (alive) setRegMod(mod); }, () => {});
    return () => { alive = false; };
  }, [hasPendingResult]);
  const activeRegMod = regMod ?? cachedResultReg;

  const [topicInput, setTopicInput] = useState<{ scope: string; source: DiagnosisBriefSource } | null>(null);
  const routedDiagnosis = useMemo(() => {
    const mode = requestedResearchStage === 'topic' ? 'advisor' : requestedResearchStage === 'diagnosis' ? 'readiness' : requestedResearchStage === 'literature' ? 'topics' : null;
    return mode ? ({ id: ['research', requestedResearchStage, researchStageVisit].join('/'), mode } as const) : undefined;
  }, [requestedResearchStage, researchStageVisit]);
  const receiveTopic = useCallback((source: DiagnosisBriefSource) => {
    if (!currentScope()) return;
    const parsed = parseDiagnosisBriefSource(source), live = handoffs.getSnapshot().literature;
    if (parsed.schemaVersion === 2 && (!live || !literatureEvidenceReferencesEqual(parsed.literature, literatureEvidenceReference(live)))) throw Error('文献证据版本已变化，请重新核对研究简介。');
    setTopicInput({ scope: workspaceScope, source: parsed }); handoffs.publish('brief', parsed);
  }, [currentScope, handoffs, workspaceScope]);
  const retractTopic = useCallback((sourceId: string) => {
    if (!currentScope()) return;
    const pending = handoffs.getSnapshot().pending.brief;
    if (pending?.payload.id === sourceId) handoffs.acknowledge('brief', pending.deliveryId);
    setTopicInput(value => (value?.scope === workspaceScope && value.source.id === sourceId ? null : value));
  }, [currentScope, handoffs, workspaceScope]);
  const receiveLiterature = useCallback((snapshot: LiteratureWorkspaceSnapshot | null) => {
    if (!currentScope()) return;
    const pending = handoffs.getSnapshot().pending.brief;
    if (pending?.payload.schemaVersion === 2 && (!snapshot || !literatureEvidenceReferencesEqual(pending.payload.literature, literatureEvidenceReference(snapshot)))) handoffs.acknowledge('brief', pending.deliveryId);
    handoffs.setLiterature(snapshot);
  }, [currentScope, handoffs]);
  const research = useMemo(() => ({ topic: receiveTopic, retractTopic, literature: exchange.literature, setLiterature: receiveLiterature }), [receiveTopic, retractTopic, exchange.literature, receiveLiterature]);
  const datasetChanged = useCallback((value: DatasetValue | null) => { if (currentScope()) handoffs.setDataset(value); }, [handoffs, currentScope]);
  const designChanged = useCallback((snapshot: DesignSnapshot) => { if (currentScope()) handoffs.setDesign(snapshot); }, [handoffs, currentScope]);
  const revisionInputVersion = useMemo(() => ({ dataset: exchange.dataset, design: exchange.design, pending: [exchange.pending.design, exchange.pending.dataset, exchange.pending.result], token: crypto.randomUUID() }), [exchange.dataset, exchange.design, exchange.pending.design, exchange.pending.dataset, exchange.pending.result]);
  const resultHandled = useHandoffAcknowledgement(handoffs, 'result', exchange.pending.result?.deliveryId);
  const datasetHandled = useHandoffAcknowledgement(handoffs, 'dataset', exchange.pending.dataset?.deliveryId);
  const datasetDelivery = useMemo(() => (exchange.pending.dataset ? { ...exchange.pending.dataset.payload, id: exchange.pending.dataset.deliveryId } : null), [exchange.pending.dataset]);
  const briefHandled = useHandoffAcknowledgement(handoffs, 'brief', exchange.pending.brief?.deliveryId);
  const proposalHandled = useHandoffAcknowledgement(handoffs, 'questionnaire', exchange.pending.questionnaire?.deliveryId);
  const publishProposal = useCallback((proposal: AgentQuestionnaireProposal) => { if (currentScope()) handoffs.publish('questionnaire', proposal); }, [handoffs, currentScope]);
  const [pendingInsert, setPendingInsert] = useState<{ scope: string; value: import("@/lib/report-insert").ReportInsert } | null>(null);
  const reportInsert = pendingInsert?.scope === workspaceScope ? pendingInsert.value : null;
  const setReportInsert = useCallback((value: import("@/lib/report-insert").ReportInsert | null) => { if (currentScope()) setPendingInsert(value ? { scope: workspaceScope, value } : null); }, [workspaceScope, currentScope]);
  const [pendingTweak, setPendingTweak] = useState<{ scope: string; value: FigureTweak } | null>(null);
  const figureTweak = pendingTweak?.scope === workspaceScope ? pendingTweak.value : null;
  const tweakFigure = useCallback((value: FigureTweak) => { if (currentScope()) setPendingTweak({ scope: workspaceScope, value }); }, [workspaceScope, currentScope]);
  const figureTweakHandled = useCallback(() => { if (currentScope()) setPendingTweak(null); }, [currentScope]);
  const [edited, setReport] = useState<{ scope: string; content: EditorContent } | null>(null);
  const userEditedScopes = useRef(new Set<string>());
  const hydratedScopes = useRef(new Set<string>());
  const emptyReport = useMemo(() => (activeDraftRt ? activeDraftRt.model.createEditorContent() : createBlankReportFallback()), [activeDraftRt]);
  const report = edited?.scope === workspaceScope ? edited.content : (storedDraft ?? (observeReport ? emptyReport : null));
  const reportRef = useRef(report);
  useLayoutEffect(() => { reportRef.current = report; }, [report]);
  const reportChanged = useCallback((content: EditorContent) => {
    if (!currentScope()) return;
    if (!isBlankDefaultReportTemplate(content) || hydratedScopes.current.has(workspaceScope)) userEditedScopes.current.add(workspaceScope);
    setReport({ scope: workspaceScope, content });
    if (draftOwner) activeDraftRtRef.current?.draft.saveReportDraft(draftOwner, content, projectId);
  }, [draftOwner, projectId, workspaceScope, currentScope]);
  const reportSource = useMemo<ReportRunSource>(() => ({ design: exchange.design?.design ?? null, dataset: exchange.dataset, report, inputPending: !!exchange.design?.pending || !!exchange.pending.result || !!exchange.pending.dataset || !!reportInsert || !!figureTweak }), [exchange.design, exchange.dataset, exchange.pending.result, exchange.pending.dataset, report, reportInsert, figureTweak]);
  const sourceRef = useRef(reportSource);
  useLayoutEffect(() => { sourceRef.current = reportSource; }, [reportSource]);

  useEffect(() => {
    if (!observeReport || loading || !session?.authenticated || !session.user?.id || !projectId || typeof fetch !== 'function') return;
    if (hydratedScopes.current.has(workspaceScope) || userEditedScopes.current.has(workspaceScope)) return;
    const needReport = isBlankDefaultReportTemplate(reportRef.current), needDesign = !handoffs.getSnapshot().design?.design;
    if (!needReport && !needDesign) { hydratedScopes.current.add(workspaceScope); return; }
    let aborted = false;
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const encodedId = encodeURIComponent(projectId);
    const getJson = async (url: string) => {
      const res = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' }, signal: ctl?.signal });
      return res.ok ? res.json() : null;
    };
    void (async () => {
      let remount = false;
      await Promise.allSettled([
        needReport ? (async () => {
          const [raw, rt] = await Promise.all([getJson(`/api/projects/${encodedId}/report`), loadDraftRuntime()]);
          if (!raw || aborted || !currentScope() || userEditedScopes.current.has(workspaceScope)) return;
          const rawContent = isRecord(raw) && isRecord(raw.report) ? raw.report.content : isRecord(raw) && 'content' in raw ? raw.content : null;
          if (!rawContent) return;
          const cloudReport = rt.model.parseEditorContent(rawContent);
          if (aborted || !currentScope() || userEditedScopes.current.has(workspaceScope)) return;
          if (draftOwner) { rt.draft.saveReportDraft(draftOwner, cloudReport, projectId); rt.draft.flushReportDraft(); }
          sourceRef.current = { ...sourceRef.current, report: cloudReport };
          setReport({ scope: workspaceScope, content: cloudReport });
          remount = true;
        })() : Promise.resolve(),
        needDesign ? (async () => {
          const raw: unknown = await getJson(`/api/projects/${encodedId}/questionnaire`);
          if (!raw || aborted || !currentScope() || handoffs.getSnapshot().design?.design) return;
          const rawDesign = isRecord(raw) && isRecord(raw.questionnaire) ? raw.questionnaire.design : isRecord(raw) && isRecord(raw.design) ? raw.design : null;
          if (!rawDesign) return;
          const qMod = await import("@/lib/questionnaire");
          const cloudDesign = typeof qMod.parseQuestionnaire === 'function' ? qMod.parseQuestionnaire(JSON.stringify(rawDesign)) : (rawDesign as Questionnaire);
          if (aborted || !currentScope() || handoffs.getSnapshot().design?.design) return;
          sourceRef.current = { ...sourceRef.current, design: cloudDesign };
          handoffs.setDesign({ design: cloudDesign, pending: false });
          remount = true;
        })() : Promise.resolve(),
      ]);
      if (!aborted && currentScope()) { hydratedScopes.current.add(workspaceScope); if (remount) setBenchmarkEpoch(e => e + 1); }
    })().catch(() => {});
    return () => { aborted = true; ctl?.abort(); };
  }, [observeReport, loading, session?.authenticated, session?.user?.id, projectId, workspaceScope, draftOwner, currentScope, handoffs]);

  const sourceMatches = useCallback((expected: ReportRunSource) => {
    if (!currentScope()) return false;
    const live = handoffs.getSnapshot();
    const source = { ...sourceRef.current, report: revisionEditor.current?.readRevisionSnapshot().content ?? sourceRef.current.report, design: live.design?.design ?? null, dataset: live.dataset, inputPending: !!sourceRef.current.inputPending || !!live.design?.pending || !!live.pending.result || !!live.pending.dataset };
    return !source.inputPending && canonicalSourceKey(source) === canonicalSourceKey(expected);
  }, [currentScope, handoffs]);

  const applyCandidate = useCallback((pack: FullReportPack, expected: ReportRunSource): 'applied' | 'conflict' | 'storage_failed' => {
    if (!sourceMatches(expected)) return 'conflict';
    const rt = activeDraftRtRef.current;
    if (!draftOwner || !rt || !rt.draft.archiveReportDraft(draftOwner, projectId, expected.report ?? rt.model.createEditorContent())) return 'storage_failed';
    rt.draft.saveReportDraft(draftOwner, pack.report, projectId);
    if (!rt.draft.flushReportDraft()) return 'storage_failed';
    userEditedScopes.current.add(workspaceScope);
    sourceRef.current = { design: pack.design, dataset: pack.dataset, report: pack.report, inputPending: false };
    handoffs.setDesign({ design: pack.design, pending: false }); handoffs.setDataset(pack.dataset);
    setReport({ scope: workspaceScope, content: pack.report }); setBenchmarkEpoch(e => e + 1);
    return 'applied';
  }, [sourceMatches, draftOwner, projectId, handoffs, workspaceScope]);

  const reportVersions = useMemo(
    () => { void benchmarkEpoch; return draftOwner && activeDraftRt ? activeDraftRt.draft.readReportVersions(draftOwner, projectId) : []; },
    [draftOwner, projectId, benchmarkEpoch, activeDraftRt],
  );

  const restoreReportVersion = useCallback((content: EditorContent, expected: ReportRunSource): 'applied' | 'conflict' | 'storage_failed' => {
    if (!sourceMatches(expected)) return 'conflict';
    const rt = activeDraftRtRef.current;
    if (!draftOwner || !rt || !rt.draft.archiveReportDraft(draftOwner, projectId, expected.report ?? rt.model.createEditorContent())) return 'storage_failed';
    rt.draft.saveReportDraft(draftOwner, content, projectId);
    if (!rt.draft.flushReportDraft()) return 'storage_failed';
    userEditedScopes.current.add(workspaceScope);
    sourceRef.current = { ...expected, report: content }; setReport({ scope: workspaceScope, content }); setBenchmarkEpoch(e => e + 1); return 'applied';
  }, [sourceMatches, draftOwner, projectId, workspaceScope]);

  const loadBenchmark = useCallback(async (id: string, customPack?: DemoPack) => {
    const expected = sourceRef.current;
    if (!currentScope()) return false;
    let pack: DemoPack;
    try {
      const [{ hasUserResearchSource }] = await Promise.all([import('@/lib/agent/report-run'), loadDraftRuntime()]);
      if (!currentScope() || hasUserResearchSource(expected)) return false;
      if (customPack) pack = customPack;
      else if (!expected.design) pack = await (await import('@/lib/agent/rich-study')).buildRichDemoPack(id === 'current' ? undefined : id, null, { classification: 'simulated' });
      else pack = await (await import('@/lib/agent/demo-study')).buildDemoPack(id === 'current' ? undefined : id, expected.design);
    } catch { return false; }
    return applyCandidate(pack, expected) === 'applied';
  }, [currentScope, applyCandidate]);

  const sendSiliconToAnalysis = useCallback((handoff: { id: string; name: string; csv: string }) => { if (!currentScope()) return; handoffs.publish('dataset', handoff); window.location.hash = 'analysis'; }, [currentScope, handoffs]);
  const dataset = exchange.dataset;
  const view = useMemo<ProjectView>(() => ({ design: exchange.design?.design ?? null, dataset: dataset ? { name: dataset.name, rows: dataset.table.rows.length, simulated: dataset.kind === 'simulated', hash: dataset.sourceHash, screened: dataset.lineage.some(step => step.startsWith('质控')) } : null, report, resultPending: !!exchange.pending.result }), [exchange.design, dataset, report, exchange.pending.result]);
  const panels = useMemo<Record<WorkbenchPanel, ReactNode>>(() => {
    const registration = exchange.pending.result && activeRegMod ? activeRegMod.normalizeResultRegistration(exchange.pending.result.payload) : null;
    const entries: Record<WorkbenchPanel, ReactNode> = {
      overview: observeReport ? <div hidden /> : <WorkbenchOverviewStack />,
      exam: <NetExamStudio />,
      preflight: <SubmissionPreflight />,
      sampling: <SamplingWorkbench dataset={exchange.dataset} onReportInsert={insert => { setReportInsert(insert); window.location.hash = "editor"; }} />,
      cases: <CaseLibrary />,
      editor: <EditingStudio requestedResearchStage={requestedResearchStage} researchStageVisit={researchStageVisit} controllerRef={revisionEditor} revisionInputVersion={revisionInputVersion.token} localOnly resultProposal={registration?.result} resultFigures={registration?.figures} resultVisualStyle={registration?.visualStyle} onResultHandled={resultHandled} reportInsert={reportInsert} onReportInsertHandled={() => setReportInsert(null)} questionnaire={exchange.design?.design ?? null} onContentChange={observeReport ? reportChanged : undefined} figureTweak={figureTweak} onFigureTweakHandled={figureTweakHandled} key={`${workspaceScope}:${benchmarkEpoch}`} initialContent={report ?? storedDraft} savedInBrowser={!!draftOwner} />,
      defense: <DefenseStudio />,
      analysis: <SurveyLab requestedResearchStage={requestedResearchStage} researchStageVisit={researchStageVisit} key={`${workspaceScope}:${benchmarkEpoch}`} initialDataset={exchange.dataset} onReportInsert={insert => { setReportInsert(insert); window.location.hash = "editor"; }} onResultSnapshot={(result, figures, visualStyle) => { if (!currentScope()) return; handoffs.publish('result', { result, figures, visualStyle }); window.location.hash = "editor"; }} designSnapshot={exchange.design} designTransfer={exchange.pending.design?.payload} datasetTransfer={datasetDelivery} onDatasetTransferHandled={datasetHandled} onDatasetChange={datasetChanged} />,
      canvas: <CanvasPanel dataset={exchange.dataset} design={exchange.design} projectId={projectId} />,
      silicon: <SiliconLab designSnapshot={exchange.design} onSendToAnalysis={sendSiliconToAnalysis} />,
      design: <QuestionnaireStudio key={`${workspaceScope}:${benchmarkEpoch}`} initialDesign={exchange.design?.design ?? null} localOnly agentProposal={exchange.pending.questionnaire?.payload ?? null} onAgentHandled={proposalHandled} briefSource={exchange.pending.brief?.payload} onBriefHandled={briefHandled} onSnapshot={designChanged} onAnalyze={snapshot => { if (!currentScope()) return; handoffs.setDesign(snapshot); handoffs.publish('design', { id: crypto.randomUUID(), snapshot }); }} />,
      diagnose: <DiagnosisPanel projectPaletteId={report?.visualStyle?.paletteId} incomingSource={topicInput?.scope === workspaceScope ? topicInput.source : null} requestedMode={routedDiagnosis} literature={exchange.literature} onLiterature={receiveLiterature} onBriefSource={source => { if (!currentScope()) return; if (source) handoffs.publish('brief', source); else briefHandled(); }} />,
      workspace: <ProjectPortal />,
      rules: <RuleWorkbenchLazy />,
      services: <><p className="hosted-notice"><Link href="/services">打开个人模型服务页面 →</Link></p><HostedServices /></>,
    };
    return Object.fromEntries(Object.entries(entries).map(([key, panel]) => [key, cloneElement(panel as ReactElement, { key: `${workspaceScope}:${(panel as ReactElement).key ?? key}` })])) as Record<WorkbenchPanel, ReactNode>;
  }, [exchange, activeRegMod, handoffs, resultHandled, briefHandled, proposalHandled, reportInsert, observeReport, reportChanged, draftOwner, storedDraft, report, benchmarkEpoch, figureTweak, figureTweakHandled, workspaceScope, projectId, currentScope, setReportInsert, datasetChanged, designChanged, datasetDelivery, datasetHandled, revisionInputVersion, topicInput, receiveLiterature, requestedResearchStage, researchStageVisit, routedDiagnosis, sendSiliconToAnalysis]);
  return { panels, view, research, publishProposal, sendToReport: setReportInsert, tweakFigure, loadBenchmark, setLiveReport: reportChanged, reportSource, applyCandidate, reportVersions, restoreReportVersion, readRevisionSnapshot, reviseSection, applyArtifact, sendSiliconToAnalysis };
}

export default function EviXPlatform() {
  return <WorkbenchShell panels={useWorkbenchModules().panels} />;
}
