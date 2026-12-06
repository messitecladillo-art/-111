/**
 * On-demand asynchronous chat-tool executors, local questionnaire draft builder,
 * and multi-step Brain conversation runner extracted from `AgentShell.tsx` so `/agent`'s
 * initial synchronous bundle stays well below 1,300 KB.
 */

import {
  TEXT_LIMIT,
  chatContext,
  chatHistory,
  replyLines,
  turnText,
  type ChatLine,
  type TokenUsage,
} from './chat.ts';
import {
  fetchBrainStatus,
  sendBrainTurn,
  type BrainPresetId,
  type BrainStatus,
  type BrainStepTrace,
  type CustomBrainOverride,
} from './brain-client.ts';
import {
  CHART_KIND_LABEL_ZH,
  lookupTurn,
  toolTurn,
  type AgentAction,
  type AgentCard,
  type AgentLink,
  type AgentTurn,
  type Line,
  type Mark,
  type ResultsView,
  type Span,
} from './router.ts';
import {
  buildSiliconTheaterCardData,
  decomposeStudioTopic,
  inferSiliconTemplate,
  type SiliconTemplateKey,
} from './studios-lite.ts';
import { captionText } from './report-eval-lite.ts';
import { sameWorkspaceIdentity, type WorkspaceIdentity } from './integration-safety.ts';
import type { Illumination } from './illumination.ts';
import type { Trace } from './provenance.ts';
import type { ReportPlan } from './report-plan.ts';
import type { RoomId } from './rooms.ts';
import type { AgentToolSpec } from './tools-schema.ts';
import type {
  AutonomousRunView,
  StatSandboxPresetId,
  runProjectStatSandbox,
  serializeDatasetForAutonomousSandbox,
} from './autonomous-agent.ts';
import { blueprintNode } from '../report-blueprint.ts';
import type { EditorContent } from '../editor-model.ts';
import {
  newQuestion,
  newQuestionnaire,
  type AnalysisPlan,
  type DesignQuestion,
  type QuestionType,
  type Questionnaire,
} from '../questionnaire.ts';
import { emptyReference, type ReferenceEntry } from '../references.ts';
import type { ResultSnapshot } from '../research-quality.ts';
import type { DemoBlueprint } from './demo-study.ts';
import type { ReportRunSource } from './report-run.ts';
import { stamp, threads, type Message, type ToolExecution } from '../../components/agent/threads.ts';

const span = (text: string, mark?: Mark): Span => (mark ? { text, mark } : { text });

type AutonomousAgentModule = typeof import('./autonomous-agent.ts');
let autonomousAgentPromise: Promise<AutonomousAgentModule> | null = null;
function loadAutonomousAgent(): Promise<AutonomousAgentModule> {
  if (!autonomousAgentPromise) {
    autonomousAgentPromise = import('./autonomous-agent.ts').catch(err => {
      autonomousAgentPromise = null;
      throw err;
    });
  }
  return autonomousAgentPromise;
}

type ReportAppendicesModule = typeof import('../report-appendices.ts');
let reportAppendicesPromise: Promise<ReportAppendicesModule> | null = null;
function loadReportAppendices(): Promise<ReportAppendicesModule> {
  if (!reportAppendicesPromise) {
    reportAppendicesPromise = import('../report-appendices.ts').catch(err => {
      reportAppendicesPromise = null;
      throw err;
    });
  }
  return reportAppendicesPromise;
}

type ToolsSchemaModule = typeof import('./tools-schema.ts');
let loadedToolsSchemaMod: ToolsSchemaModule | null = null;
let toolsSchemaPromise: Promise<ToolsSchemaModule> | null = null;
function loadToolsSchema(): Promise<ToolsSchemaModule> {
  if (loadedToolsSchemaMod) return Promise.resolve(loadedToolsSchemaMod);
  if (!toolsSchemaPromise) {
    toolsSchemaPromise = import('./tools-schema.ts')
      .then(mod => {
        loadedToolsSchemaMod = mod;
        return mod;
      })
      .catch(err => {
        toolsSchemaPromise = null;
        throw err;
      });
  }
  return toolsSchemaPromise;
}

let brainStatusProbe: Promise<BrainStatus> | null = null;
export function readBrainStatusOnce(): Promise<BrainStatus> {
  if (!brainStatusProbe) {
    brainStatusProbe = fetchBrainStatus().catch(err => {
      brainStatusProbe = null;
      throw err;
    });
  }
  return brainStatusProbe;
}

export { sendBrainTurn };

export function buildGuestDraftGateTurn(brief: string, provider: string, model: string): AgentTurn {
  return {
    lines: [[span('起草本地研究问卷前，请先核对以下安排。', 'dim')]],
    cards: [
      {
        kind: 'confirm',
        title: `起草本地研究问卷 · ${brief.slice(0, 30)}`,
        lines: [
          [span('本次围绕“'), span(brief.slice(0, 140)), span('”梳理研究目标与测量维度。', 'dim')],
          [span('确认后将由当前连接的“'), span(`${provider} · ${model}`, 'strong'), span('”生成含甄别题、人口学变量与测量量表的结构化题库，并直接写入右侧“问卷设计”本地草稿。')],
        ],
        confirm: { label: '确认生成本地问卷', action: { type: 'draftLocalQuestionnaire', brief }, primary: true },
        cancel: '暂不生成',
      },
    ],
  };
}

export type ChatToolExecOutcome = {
  cards: AgentCard[];
  chips: AgentLink[];
  replyLinesList: Line[];
  execStatus: 'done' | 'error';
  execAction: AgentAction;
  resultSummary: string;
  toolOutputText: string;
};

export async function executeChatCitationLookup(params: {
  projectId: string;
  csrfToken: string | undefined;
  signal: AbortSignal;
  rawDoi?: string;
  rawQuery?: string;
}): Promise<ChatToolExecOutcome> {
  const cleanDoi = (params.rawDoi ?? '').replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '').replace(/^doi:\s*/i, '').trim();
  const cleanQuery = (params.rawQuery ?? '').trim();
  if (!cleanQuery && !cleanDoi) {
    return {
      cards: [],
      chips: [],
      replyLinesList: [[span('请提供待核验的 DOI（如 10.1016/j.jeconom.2020.12.001）或方法学文献关键词。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'stage', stage: 'paper' },
      resultSummary: '请提供 DOI 或文献关键词',
      toolOutputText: '未提供待核验的 DOI 或文献关键词。请向用户确认具体 DOI（如 10.1016/j.jeconom.2020.12.001）或方法学/作者关键词，也可提示前往“文献交叉引用”面板检索。',
    };
  }
  const { verifyProjectCitation } = await loadAutonomousAgent();
  const res = await verifyProjectCitation(
    params.projectId,
    { ...(cleanQuery ? { query: cleanQuery } : {}), ...(cleanDoi ? { doi: cleanDoi } : {}) },
    { csrfToken: params.csrfToken, signal: params.signal },
  );
  if (res.verified && res.citation) {
    const cite = res.citation;
    const authorsText = cite.authors.slice(0, 4).join(', ') + (cite.authors.length > 4 ? ' et al.' : '');
    const yearText = cite.year ? String(cite.year) : '年份未详';
    const venueText = cite.venue || '期刊未详';
    const doiValue = (cite.doi || res.doi || '').trim();
    const doiText = doiValue || '无 DOI';
    const refEntry: ReferenceEntry = {
      ...emptyReference('J'),
      id: crypto.randomUUID(),
      authors: cite.authors.map(a => a.trim()).filter(Boolean).slice(0, 30),
      title: (cite.title || doiText).trim().slice(0, 400),
      source: (cite.venue || '').trim().slice(0, 200),
      year: cite.year ? String(cite.year).slice(0, 20) : '',
      doi: doiValue.slice(0, 200),
      url: (cite.url || (doiValue ? `https://doi.org/${doiValue}` : '')).trim().slice(0, 1000),
      verification: 'metadata_only',
    };
    const cards: AgentCard[] = [{
      kind: 'tool',
      title: '文献核验通过',
      lines: [
        [span('题名 ', 'teal'), span(cite.title || doiText, 'strong')],
        [span('作者与出处 ', 'teal'), span([authorsText || '未知作者', yearText, venueText].filter(Boolean).join(' · '))],
        [span('DOI ', 'teal'), span(doiText, 'gold')],
        ...(res.matches.length > 1 ? [[span('候选记录 ', 'dim'), span(`共核验命中 ${res.matches.length} 条可核实文献`, 'dim')]] : []),
      ],
      links: [
        { label: '一键加入参考文献', action: { type: 'insertReference', entry: refEntry }, primary: true },
        { label: '在文献交叉引用中插引', action: { type: 'stage', stage: 'paper' } },
      ],
    }];
    const chips: AgentLink[] = [
      { label: '一键加入参考文献', action: { type: 'insertReference', entry: refEntry }, primary: true },
      { label: '打开文献交叉引用核对插引', action: { type: 'stage', stage: 'paper' } },
    ];
    const topMatches = res.matches.slice(0, 3).map((m, idx) =>
      `${idx + 1}. DOI=${m.doi || '无'} | 题名=${m.title} | 作者=${m.authors.join(', ') || '未知'} | 年份=${m.year ?? '未知'} | 期刊=${m.venue || '未知'} | URL=${m.url || '无'}`,
    ).join('\n');
    return {
      cards,
      chips,
      replyLinesList: [[span('已完成文献核验，检索到可核实的学术文献记录。')]],
      execStatus: 'done',
      execAction: { type: 'stage', stage: 'paper' },
      resultSummary: `已核验 ${(cite.title || doiText).slice(0, 28)}`,
      toolOutputText: [
        '已完成文献核验，元数据信息如下。',
        `主文献 DOI=${doiText} | 题名=${cite.title} | 作者=${authorsText || '未知'} | 年份=${yearText} | 期刊=${venueText} | URL=${cite.url || '无'}`,
        ...(res.matches.length > 1 ? [`候选文献共 ${res.matches.length} 条\n${topMatches}`] : []),
        '请在回答中如实给出以上核验元数据，并提醒用户插入正文前在“文献交叉引用”面板核对原文页码与支持位置。',
      ].join('\n'),
    };
  }
  return {
    cards: [{
      kind: 'tool',
      title: '未检索到该文献',
      lines: [
        [span('检索目标 ', 'teal'), span(cleanDoi || cleanQuery)],
        [span('核验说明 ', 'error'), span('未在文献核验库或学术索引中查到匹配记录，暂不自动生成引用。', 'dim')],
      ],
      links: [{ label: '在文献交叉引用中手动录入核对', action: { type: 'stage', stage: 'paper' } }],
    }],
    chips: [{ label: '前往文献交叉引用核对', action: { type: 'stage', stage: 'paper' } }],
    replyLinesList: [[span('暂未在可信文献库中找到该条文献，请核对 DOI 或作者关键词后再试。', 'dim')]],
    execStatus: 'done',
    execAction: { type: 'stage', stage: 'paper' },
    resultSummary: '未检索到匹配文献',
    toolOutputText: `文献核验未命中（verified=false, reason=${res.reason || 'not_found'}）。仅采纳可核实文献，绝不编造 DOI、作者、年份或期刊，请如实告知用户未查到并建议核对检索词或在“文献交叉引用”面板手动确认。`,
  };
}

export async function executeChatSandboxPlot(params: {
  projectId: string;
  csrfToken: string | undefined;
  signal: AbortSignal;
  availableResults: readonly ResultSnapshot[];
  requestedSnapId?: string;
  targetHint?: string;
  chartKind: 'auto' | 'bar' | 'line' | 'forest' | 'dumbbell';
  saveArtifact: (title: string, svg: string) => void;
}): Promise<ChatToolExecOutcome> {
  const {
    fetchAutonomousRuns,
    prepareSandboxSvgForArtifact,
    runProjectPlotSandbox,
    sandboxSvgToDataUri,
    sanitizeAdvisorDisplayText,
  } = await loadAutonomousAgent();
  const cleanRequestedId = (params.requestedSnapId ?? '').trim();
  const cleanHint = (params.targetHint ?? '').trim().toLowerCase();
  type PlotCandidate = Record<string, unknown> & { id: string; title: string; n: number; method: string; summary?: string };
  const matchesTitleHint = (item: PlotCandidate): boolean => {
    if (!cleanHint) return false;
    const rawTitle = String(item.title ?? '');
    const cleanTitle = sanitizeAdvisorDisplayText(rawTitle);
    return `${cleanTitle} ${rawTitle}`.toLowerCase().includes(cleanHint);
  };
  const matchesBroadHint = (item: PlotCandidate): boolean => {
    if (!cleanHint) return false;
    if (matchesTitleHint(item)) return true;
    const summaryText = typeof item.summary === 'string' ? sanitizeAdvisorDisplayText(item.summary) : '';
    const methodLabel = String(item.method ?? '');
    return `${summaryText} ${methodLabel}`.toLowerCase().includes(cleanHint);
  };
  const pickByMatcher = <T extends PlotCandidate>(items: readonly T[], matcher: (item: T) => boolean): T | null => {
    const rev = [...items].reverse();
    return (
      rev.find(r => r.method !== 'quality-control' && r.method !== 'sampling-frame' && matcher(r))
      ?? rev.find(r => matcher(r))
      ?? null
    );
  };
  const pickLatest = <T extends PlotCandidate>(items: readonly T[]): T | null =>
    cleanRequestedId
      ? items.find(r => r.id === cleanRequestedId) ?? null
      : [...items].reverse().find(r => r.method !== 'quality-control' && r.method !== 'sampling-frame')
        ?? [...items].reverse().find(r => r.method !== 'quality-control')
        ?? items.at(-1)
        ?? null;

  const localCandidates = params.availableResults as unknown as readonly PlotCandidate[];
  let targetSnap: PlotCandidate | null = cleanRequestedId ? pickLatest(localCandidates) : null;
  let resolvedRunId = '';
  let cloudRunsCache: AutonomousRunView[] | null = null;
  const loadCloudRuns = async (): Promise<AutonomousRunView[]> => {
    if (cloudRunsCache) return cloudRunsCache;
    cloudRunsCache = await fetchAutonomousRuns(params.projectId, { signal: params.signal }).catch(() => []);
    return cloudRunsCache;
  };

  if (!targetSnap && !cleanRequestedId && cleanHint) {
    targetSnap = pickByMatcher(localCandidates, matchesTitleHint);
    if (!targetSnap) {
      const cloudRuns = await loadCloudRuns();
      for (const runItem of cloudRuns) {
        if (runItem.status === 'failed' || runItem.status === 'cancelled' || runItem.registeredResults.length === 0) continue;
        const picked = pickByMatcher(runItem.registeredResults as unknown as readonly PlotCandidate[], matchesTitleHint);
        if (picked) {
          targetSnap = picked;
          resolvedRunId = runItem.runId;
          break;
        }
      }
    }
    if (!targetSnap) {
      targetSnap = pickByMatcher(localCandidates, matchesBroadHint);
    }
    if (!targetSnap) {
      const cloudRuns = await loadCloudRuns();
      for (const runItem of cloudRuns) {
        if (runItem.status === 'failed' || runItem.status === 'cancelled' || runItem.registeredResults.length === 0) continue;
        const picked = pickByMatcher(runItem.registeredResults as unknown as readonly PlotCandidate[], matchesBroadHint);
        if (picked) {
          targetSnap = picked;
          resolvedRunId = runItem.runId;
          break;
        }
      }
    }
  } else if (!targetSnap && !cleanRequestedId) {
    targetSnap = pickLatest(localCandidates);
  }

  if (!targetSnap) {
    const cloudRuns = await loadCloudRuns();
    for (const runItem of cloudRuns) {
      if (runItem.status === 'failed' || runItem.status === 'cancelled' || runItem.registeredResults.length === 0) continue;
      const picked = pickLatest(runItem.registeredResults as unknown as readonly PlotCandidate[]);
      if (picked) {
        targetSnap = picked;
        resolvedRunId = runItem.runId;
        break;
      }
    }
  }

  if (!targetSnap && !cleanRequestedId && cleanHint) {
    targetSnap = pickLatest(localCandidates);
  }

  if (!targetSnap) {
    const existingList = params.availableResults.slice(-5).map(r => r.title).join('、');
    return {
      cards: [{
        kind: 'tool',
        title: '暂无可用于制图的统计结果',
        lines: [
          [span('提示 ', 'teal'), span('当前项目尚未检测到已登记的分析结果，请先在“深度数据分析与发现”运行分析后再生成配图。', 'dim')],
        ],
        links: [{ label: '前往数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
      }],
      chips: [
        { label: '前往数据分析生成统计结果', action: { type: 'href', href: '#research/analysis' }, primary: true },
        { label: '打开数据分析模块', action: { type: 'open', room: 'analysis' } },
      ],
      replyLinesList: [[span('当前项目尚未发现可用于出图的统计结果，请先在数据分析模块完成计算。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'href', href: '#research/analysis' },
      resultSummary: cleanRequestedId ? '未找到对应统计结果' : '尚无可用统计结果',
      toolOutputText: cleanRequestedId
        ? `未在当前项目中找到对应统计结果（${cleanRequestedId}），当前可用结果包括${existingList || '暂无'}。请先核对或运行分析后再出图。`
        : '当前项目尚无可用于绘制配图的统计结果。请引导用户先在“数据与分析”模块完成分析后再生成配图。',
    };
  }

  let plotRes;
  if (resolvedRunId) {
    try {
      plotRes = await runProjectPlotSandbox(
        params.projectId,
        { runId: resolvedRunId, snapshotId: targetSnap.id, chartKind: params.chartKind, autoRepair: true },
        { csrfToken: params.csrfToken, signal: params.signal },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!/404|not[_\s-]?found|未找到/i.test(msg)) throw err;
      plotRes = await runProjectPlotSandbox(
        params.projectId,
        { snapshot: targetSnap, chartKind: params.chartKind, autoRepair: true },
        { csrfToken: params.csrfToken, signal: params.signal },
      );
    }
  } else {
    plotRes = await runProjectPlotSandbox(
      params.projectId,
      { snapshot: targetSnap, chartKind: params.chartKind, autoRepair: true },
      { csrfToken: params.csrfToken, signal: params.signal },
    );
  }

  const cleanSnapTitle = sanitizeAdvisorDisplayText(String(targetSnap.title || '统计分析配图').replace(/^\[\d+\]\s*/u, '')) || '统计分析配图';
  const kindLabel = CHART_KIND_LABEL_ZH[params.chartKind] ?? '自动适配';
  const cleanSvg = prepareSandboxSvgForArtifact(plotRes.svg);
  const previewSvgDataUri = sandboxSvgToDataUri(cleanSvg);
  params.saveArtifact(cleanSnapTitle, cleanSvg);
  const layoutStatus = plotRes.audit.passed
    ? '版面清晰，已自动收存至右侧素材架'
    : '局部标签较紧凑，建议下载或切换图表样式复核';
  const altStyleChips: AgentLink[] = (['forest', 'dumbbell', 'bar', 'line'] as const)
    .filter(k => k !== params.chartKind)
    .slice(0, 2)
    .map(k => ({
      label: `切换为${CHART_KIND_LABEL_ZH[k]}`,
      action: { type: 'say', text: `生成${CHART_KIND_LABEL_ZH[k]}` },
    }));
  const resultLineText = /\bn\s*=\s*\d+/i.test(cleanSnapTitle)
    ? cleanSnapTitle
    : `${cleanSnapTitle}（n=${targetSnap.n}）`;
  return {
    cards: [{
      kind: 'tool',
      title: `已生成高清配图 · ${cleanSnapTitle}`,
      lines: [
        [span('对应结果 ', 'teal'), span(resultLineText, 'strong')],
        [span('图表样式 ', 'teal'), span(kindLabel, 'gold')],
        [span('配图状态 ', 'teal'), span(layoutStatus, plotRes.audit.passed ? 'dim' : 'error')],
      ],
      previewSvgDataUri,
      previewAlt: cleanSnapTitle,
      links: [
        { label: '前往成文视图', action: { type: 'stage', stage: 'paper' }, primary: true },
        { label: '查看配图面板', action: { type: 'href', href: '#research/analysis' } },
      ],
    }],
    chips: [
      ...altStyleChips,
      { label: '查看配图面板', action: { type: 'href', href: '#research/analysis' } },
      { label: '前往成文视图', action: { type: 'stage', stage: 'paper' } },
    ],
    replyLinesList: [[span(`已基于最新统计结果生成“${kindLabel}”矢量配图，并自动收入右上角“素材架”。`)]],
    execStatus: 'done',
    execAction: { type: 'href', href: '#research/analysis' },
    resultSummary: '已生成高清配图并存入素材架',
    toolOutputText: [
      `已根据统计结果“${cleanSnapTitle}”（n=${targetSnap.n}）生成高清矢量配图（${kindLabel}），并存入项目素材架。`,
      `当前版面状态为${layoutStatus}。`,
      '可提示用户打开右上角“素材架”预览、下载或直接插入报告正文。',
    ].join('\n'),
  };
}

export async function executeChatCountyLookup(params: {
  projectId: string;
  signal: AbortSignal;
  query: string;
}): Promise<ChatToolExecOutcome> {
  const cleanQuery = params.query.trim();
  if (!cleanQuery) {
    return {
      cards: [],
      chips: [{ label: '打开资料库县域风物志', action: { type: 'stage', stage: 'library' }, primary: true }],
      replyLinesList: [[span('请提供省市县区名称或 6 位行政区划代码，例如“义乌市”或“330782”。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'stage', stage: 'library' },
      resultSummary: '请提供地区名称或区划代码',
      toolOutputText: '未提供具体区县名称或行政区划代码，请引导用户在提问中写明地区名称或前往“资料库 → 中国县域风物志”检索。',
    };
  }
  const { queryProjectCountyGazetteer } = await loadAutonomousAgent();
  const res = await queryProjectCountyGazetteer(params.projectId, cleanQuery, { limit: 5, signal: params.signal });
  if (res.matches.length === 0) {
    return {
      cards: [{
        kind: 'tool',
        title: '未检索到匹配区县名录',
        lines: [
          [span('检索关键词 ', 'teal'), span(cleanQuery)],
          [span('说明 ', 'error'), span('未在行政区划与县域风物名录中找到精确对应项，可核对地名全称或在资料库浏览。', 'dim')],
        ],
        links: [{ label: '打开资料库县域风物志', action: { type: 'stage', stage: 'library' }, primary: true }],
      }],
      chips: [{ label: '打开资料库县域风物志', action: { type: 'stage', stage: 'library' } }],
      replyLinesList: [[span(`暂未在名录中找到与“${cleanQuery}”精确匹配的区县记录。`, 'dim')]],
      execStatus: 'done',
      execAction: { type: 'stage', stage: 'library' },
      resultSummary: '未检索到匹配区县',
      toolOutputText: `未能检索到“${cleanQuery}”对应的行政区划或区县风物记录。请如实告知用户并建议检查地名全称或前往资料库查看。`,
    };
  }
  const matchLines: Line[] = res.matches.slice(0, 3).map((m) => [
    span(`${m.name || m.code} `, 'strong'),
    ...(m.code ? [span(`· ${m.code} `, 'gold')] : []),
    span([m.provinceName, m.prefectureName].filter(Boolean).join(' · ') || '行政区划名录', 'dim'),
  ]);
  if (res.matchedPatterns.length > 0) {
    matchLines.push([
      span('关联研究话题 ', 'teal'),
      span(res.matchedPatterns.slice(0, 2).map(p => p.title).join('；')),
    ]);
  }
  if (res.caveats.length > 0) {
    matchLines.push([span('名录说明 ', 'teal'), span(res.caveats[0], 'dim')]);
  }
  const primaryMatch = res.matches[0];
  const topLabel = [primaryMatch.provinceName, primaryMatch.prefectureName, primaryMatch.name].filter(Boolean).join(' · ');
  const regionFull = [primaryMatch.provinceName, primaryMatch.prefectureName, primaryMatch.name].filter(Boolean).join('');
  const codeText = primaryMatch.code ? `（行政区划代码 ${primaryMatch.code}）` : '';
  const topicText = res.matchedPatterns.length > 0
    ? `结合县域风物名录与主题关联线索，相关调研可重点围绕${res.matchedPatterns.slice(0, 2).map(p => `“${p.title}”`).join('与')}展开实地访谈与抽样布点。`
    : '结合行政区划层级与区域特征，可作为本研究空间分层抽样与实地调查的区域背景依据。';
  const caveatText = res.caveats.length > 0 ? res.caveats[0].replace(/[。；\s]+$/u, '') : '';
  const countyParagraph = `${regionFull || primaryMatch.name || cleanQuery}${codeText}纳入本研究区域考察范围。${topicText}${caveatText ? `需要说明的是，${caveatText}。` : ''}`;
  const insertCountyAction: AgentAction = {
    type: 'insertStudioBlock',
    node: 'intro.background',
    title: `${primaryMatch.name || cleanQuery}区域背景`,
    paragraphs: [countyParagraph],
  };
  return {
    cards: [{
      kind: 'tool',
      title: '区县风物与行政区划核验',
      lines: matchLines,
      links: [
        { label: '一键写入研究背景', action: insertCountyAction, primary: true },
        { label: '打开资料库县域风物志', action: { type: 'stage', stage: 'library' } },
      ],
    }],
    chips: [
      { label: '一键写入研究背景', action: insertCountyAction, primary: true },
      { label: '打开资料库县域风物志', action: { type: 'stage', stage: 'library' } },
    ],
    replyLinesList: [[span(`已核验行政区划名录，命中“${topLabel || cleanQuery}”等 ${res.matches.length} 条记录。`)]],
    execStatus: 'done',
    execAction: { type: 'stage', stage: 'library' },
    resultSummary: `核验命中 ${res.matches[0].name || res.matches[0].code}`,
    toolOutputText: [
      `已完成“${cleanQuery}”区县风物与行政区划核验。`,
      ...res.matches.slice(0, 5).map((m, idx) => `${idx + 1}. ${m.name} (${m.code}) · ${[m.provinceName, m.prefectureName].filter(Boolean).join(' · ')}`),
      ...(res.matchedPatterns.length > 0 ? [`相关研究话题包括${res.matchedPatterns.slice(0, 3).map(p => p.title).join('、')}。`] : []),
      ...(res.caveats.length > 0 ? [`需要留意${res.caveats[0]}`] : []),
    ].join('\n'),
  };
}

function formatMemoryKindZh(kind: string): string {
  const k = kind.trim().toLowerCase();
  if (k === 'mother_insight') return '核心结论';
  if (/warning|risk|caveat/i.test(k)) return '风险警示';
  if (/pivot|reversal/i.test(k)) return '方向修正';
  return '实证记忆';
}

export async function executeChatMemoryRecall(params: {
  projectId: string;
  signal: AbortSignal;
}): Promise<ChatToolExecOutcome> {
  const { fetchProjectEpistemicMemory, sanitizeAdvisorDisplayText } = await loadAutonomousAgent();
  const items = await fetchProjectEpistemicMemory(params.projectId, { signal: params.signal });
  const activeItems = items.filter(i => i.status === 'active');
  const displayItems = (activeItems.length > 0 ? activeItems : items).slice(0, 6);
  if (displayItems.length === 0) {
    return {
      cards: [{
        kind: 'tool',
        title: '暂无已积累的研究记忆',
        lines: [
          [span('说明 ', 'teal'), span('当前项目尚未沉淀持久化的研究结论与风险记忆，完成一轮深度数据分析后会自动沉淀关键结论。', 'dim')],
        ],
        links: [{ label: '前往深度数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
      }],
      chips: [{ label: '前往深度数据分析', action: { type: 'href', href: '#research/analysis' } }],
      replyLinesList: [[span('当前项目暂未查询到历史研究记忆记录。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'href', href: '#research/analysis' },
      resultSummary: '暂无研究记忆',
      toolOutputText: '当前项目尚无跨会话研究记忆。可引导用户前往“深度数据分析与发现”运行分析以自动沉淀核心结论。',
    };
  }
  const lines: Line[] = displayItems.map((item) => {
    const cleanText = sanitizeAdvisorDisplayText(item.summary) || '已记录核心发现';
    return [span(`${formatMemoryKindZh(item.kind)} `, 'teal'), span(cleanText)];
  });
  return {
    cards: [{
      kind: 'tool',
      title: '本项目已积累的研究记忆',
      lines,
      links: [{ label: '前往深度数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
    }],
    chips: [{ label: '前往深度数据分析', action: { type: 'href', href: '#research/analysis' } }],
    replyLinesList: [[span(`已为您调取本项目积累的 ${displayItems.length} 条核心研究记忆。`)]],
    execStatus: 'done',
    execAction: { type: 'href', href: '#research/analysis' },
    resultSummary: `已调取 ${displayItems.length} 条研究记忆`,
    toolOutputText: displayItems.map((item, idx) => `${idx + 1}. （${formatMemoryKindZh(item.kind)}）${sanitizeAdvisorDisplayText(item.summary)}`).join('\n'),
  };
}

type StatPresetPlotSpec = {
  categories: string[];
  values: number[];
  chartKind: 'forest' | 'dumbbell' | 'bar';
  title: string;
};

function buildStatPresetPlotSpec(
  presetId: StatSandboxPresetId,
  presetLabel: string,
  res: Awaited<ReturnType<typeof runProjectStatSandbox>>,
  sanitizeAdvisorDisplayText: (raw: string) => string,
): StatPresetPlotSpec | null {
  const tbl = res.table && typeof res.table === 'object' ? (res.table as { rows?: unknown }) : null;
  const rows = Array.isArray(tbl?.rows) ? tbl.rows.filter((r): r is unknown[] => Array.isArray(r)) : [];
  if (presetId === 'mann_whitney_cliff' && rows.length >= 2) {
    const r0 = rows[0];
    const r1 = rows[1];
    const m0 = Number(r0[2]);
    const m1 = Number(r1[2]);
    const md0 = Number(r0[3]);
    const md1 = Number(r1[3]);
    if ([m0, m1, md0, md1].every(Number.isFinite)) {
      const g0 = (sanitizeAdvisorDisplayText(String(r0[0] ?? '分组一')) || '分组一').slice(0, 10);
      const g1 = (sanitizeAdvisorDisplayText(String(r1[0] ?? '分组二')) || '分组二').slice(0, 10);
      return {
        categories: [`${g0} 均值`, `${g1} 均值`, `${g0} 中位数`, `${g1} 中位数`],
        values: [m0, m1, md0, md1],
        chartKind: 'dumbbell',
        title: `${presetLabel} 分组均值与中位数对比`,
      };
    }
  }
  if (presetId === 'spearman_matrix' && rows.length > 0) {
    const cleanPairTerm = (raw: unknown, fallback: string): string => {
      let s = sanitizeAdvisorDisplayText(String(raw ?? fallback)) || fallback;
      s = s.replace(/^(?:未反向重编码陷阱题|开放题)[：:]\s*/u, '');
      const parenIdx = s.search(/[（(]/u);
      if (parenIdx >= 4) s = s.slice(0, parenIdx).trim();
      return s.slice(0, 8).replace(/[与及和的：:、\s]+$/u, '') || s.slice(0, 8) || fallback;
    };
    const pairs = rows
      .slice(0, 6)
      .map((r) => ({
        label: `${cleanPairTerm(r[0], '指标A')}×${cleanPairTerm(r[1], '指标B')}`,
        rho: Number(r[2]),
      }))
      .filter(p => Number.isFinite(p.rho));
    if (pairs.length > 0) {
      return {
        categories: pairs.map(p => p.label),
        values: pairs.map(p => p.rho),
        chartKind: 'forest',
        title: `${presetLabel} 核心相关系数分布`,
      };
    }
  }
  if (presetId === 'bootstrap_ci') {
    const m = res.metrics ?? {};
    const entries: Array<[string, unknown]> = [
      ['均值', m.mean],
      ['95%置信下限', m.ci_95_low ?? m.ci_low],
      ['95%置信上限', m.ci_95_high ?? m.ci_high],
      ['标准差', m.sd ?? m.std],
    ];
    const valid = entries
      .map(([lbl, v]) => [lbl, Number(v)] as const)
      .filter(([, num]) => Number.isFinite(num));
    if (valid.length >= 2) {
      return {
        categories: valid.map(([lbl]) => lbl),
        values: valid.map(([, num]) => num),
        chartKind: 'forest',
        title: `${presetLabel} 核心估计分布`,
      };
    }
  }
  return null;
}

export async function executeChatStatPreset(params: {
  projectId: string;
  csrfToken: string | undefined;
  signal: AbortSignal;
  presetId: StatSandboxPresetId;
  design: Questionnaire | null;
  dataset: Parameters<typeof serializeDatasetForAutonomousSandbox>[1];
  saveArtifact: (title: string, svg: string) => void;
}): Promise<ChatToolExecOutcome> {
  const {
    STAT_METRIC_LABEL_ZH,
    STAT_SANDBOX_PRESETS,
    buildStatPresetFinding,
    buildStatPresetResultSnapshot,
    fetchAutonomousRuns,
    prepareSandboxSvgForArtifact,
    runProjectPlotSandbox,
    runProjectStatSandbox,
    sandboxSvgToDataUri,
    sanitizeAdvisorDisplayText,
    serializeDatasetForAutonomousSandbox,
  } = await loadAutonomousAgent();
  const preset = STAT_SANDBOX_PRESETS.find(p => p.id === params.presetId);
  if (!preset) {
    return {
      cards: [],
      chips: [{ label: '前往深度数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
      replyLinesList: [[span('未识别该项稳健统计检验方案，可前往“深度数据分析与发现”选择预设方案。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'href', href: '#research/analysis' },
      resultSummary: '未找到对应统计方案',
      toolOutputText: '未找到指定的专项稳健统计检验方案，请引导用户前往“深度数据分析与发现”面板选择执行。',
    };
  }
  const cloudRuns = await fetchAutonomousRuns(params.projectId, { signal: params.signal }).catch(() => []);
  const targetRun = cloudRuns.find(r => r.status !== 'failed' && r.status !== 'cancelled');
  const serialized = !targetRun && params.dataset && params.dataset.table.rows.length >= 10
    ? serializeDatasetForAutonomousSandbox(params.design, params.dataset)
    : null;
  if (!targetRun && !serialized) {
    return {
      cards: [{
        kind: 'tool',
        title: '暂无可用样本数据',
        lines: [
          [span('说明 ', 'teal'), span('当前项目尚未上传数据表或运行云端分析，请先在“数据与分析”加载数据后再发起专项稳健检验。', 'dim')],
        ],
        links: [{ label: '前往数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
      }],
      chips: [{ label: '前往数据分析', action: { type: 'href', href: '#research/analysis' }, primary: true }],
      replyLinesList: [[span('当前项目尚未检测到可用于统计检验的样本数据。', 'dim')]],
      execStatus: 'done',
      execAction: { type: 'href', href: '#research/analysis' },
      resultSummary: '尚无可用样本数据',
      toolOutputText: '当前项目尚无可用数据集或历史分析运行记录，无法执行稳健统计检验。',
    };
  }

  const res = await runProjectStatSandbox(
    params.projectId,
    targetRun
      ? { script: preset.script, runId: targetRun.runId }
      : {
          script: preset.script,
          questions: serialized!.questions,
          rows: serialized!.rows,
          classification: serialized!.classification === 'user_provided' ? 'actual' : 'simulated',
        },
    { csrfToken: params.csrfToken, signal: params.signal },
  );
  const cleanSummary = sanitizeAdvisorDisplayText(res.summary) || `${preset.label}已完成`;
  const metricPairs = Object.entries(res.metrics ?? {})
    .filter(([, val]) => typeof val === 'number' || typeof val === 'string')
    .slice(0, 4)
    .map(([k, val]) => {
      const label = STAT_METRIC_LABEL_ZH[k] ?? k;
      let numText: string;
      if (typeof val === 'number' && Number.isFinite(val)) {
        if (k === 'p_value' || k === 'top_p') {
          numText = val < 0.0001 ? '< 0.0001' : val.toFixed(4);
        } else if (Math.abs(val) < 0.0001 && val !== 0) {
          numText = val.toExponential(2);
        } else {
          numText = Number(val.toPrecision(4)).toString();
        }
      } else {
        numText = String(val);
      }
      return `${label} ${numText}`;
    });
  const metricLine = metricPairs.join(' · ');

  let previewSvgDataUri: string | undefined;
  let previewAlt: string | undefined;
  let plotAttached = false;
  const plotSpec = buildStatPresetPlotSpec(params.presetId, preset.label, res, sanitizeAdvisorDisplayText);
  if (plotSpec) {
    try {
      const plotRes = await runProjectPlotSandbox(
        params.projectId,
        {
          snapshot: {
            id: res.snapshotId || `stat_${params.presetId}`,
            title: plotSpec.title,
            n: res.nEffective ?? 0,
            chart: {
              title: plotSpec.title,
              categories: plotSpec.categories,
              values: plotSpec.values,
            },
          },
          chartKind: plotSpec.chartKind,
          autoRepair: true,
        },
        { csrfToken: params.csrfToken, signal: params.signal },
      );
      const cleanSvg = prepareSandboxSvgForArtifact(plotRes.svg);
      previewSvgDataUri = sandboxSvgToDataUri(cleanSvg);
      previewAlt = plotSpec.title;
      params.saveArtifact(plotSpec.title, cleanSvg);
      plotAttached = true;
    } catch (chainErr) {
      if ((chainErr as Error)?.name === 'AbortError' || params.signal.aborted) throw chainErr;
    }
  }

  const targetNode = params.presetId === 'bootstrap_ci' ? 'sample.descriptive' : 'compare.tests';
  const statSnapshot = await buildStatPresetResultSnapshot(params.presetId, preset.label, res).catch(() => null);
  const hasSampleCount = !!res.nEffective && new RegExp(`n\\s*=\\s*${res.nEffective}\\b`, 'u').test(cleanSummary);
  const tableCaption = statSnapshot ? captionText(`${preset.label}结果汇总`) : undefined;
  const introRef = statSnapshot ? '如[[表:@0]]所示，' : '';
  const cleanBody = cleanSummary.replace(/[。；\s]+$/u, '');
  const methodMentioned = /Spearman|Bootstrap|Mann-Whitney/iu.test(cleanBody);
  const sampleClause = !hasSampleCount && res.nEffective ? `（有效样本 n=${res.nEffective}）` : '';
  const reportParagraph = methodMentioned
    ? `${introRef}${cleanBody}${sampleClause}。`
    : `${introRef}采用${preset.label}检验，${cleanBody}${sampleClause}。`;
  const insertAction: AgentAction = {
    type: 'insertStudioBlock',
    node: targetNode,
    title: preset.label,
    paragraphs: [reportParagraph],
    ...(statSnapshot ? { tableResult: statSnapshot, tableCaption } : {}),
  };

  const statFinding = statSnapshot
    ? buildStatPresetFinding(params.presetId, preset.label, res, statSnapshot)
    : null;
  const registerFindingAction: AgentAction | null = statFinding && statSnapshot
    ? (() => {
        const cleanInterp = statFinding.interpretation.replace(/[。；\s]+$/u, '');
        const cleanScope = statFinding.scope.replace(/[。；\s]+$/u, '');
        return {
          type: 'insertFinding' as const,
          finding: statFinding,
          result: statSnapshot,
          node: 'conclusion.findings',
          paragraph: `${cleanInterp}；需要说明的是，该结论${cleanScope}。`,
        };
      })()
    : null;
  const findingBtnLabel = '登记为待确认发现';

  const lines: Line[] = [
    [span('核心结论 ', 'teal'), span(cleanSummary, 'strong')],
    ...(res.nEffective ? [[span('有效样本 ', 'teal'), span(`n=${res.nEffective}`, 'gold')]] : []),
    ...(metricLine ? [[span('关键指标 ', 'teal'), span(metricLine, 'gold')]] : []),
    ...(plotAttached ? [[span('配图状态 ', 'teal'), span('已自动生成配套矢量配图并收存至右侧素材架', 'dim')]] : []),
  ];
  return {
    cards: [{
      kind: 'tool',
      title: `专项稳健统计检验完成 · ${preset.label}`,
      lines,
      ...(previewSvgDataUri ? { previewSvgDataUri, previewAlt } : {}),
      links: [
        { label: '一键写入报告对应章节', action: insertAction, primary: true },
        ...(registerFindingAction ? [{ label: findingBtnLabel, action: registerFindingAction }] : []),
        { label: '前往数据分析', action: { type: 'href', href: '#research/analysis' } },
        { label: '一键生成差异对比图', action: { type: 'say', text: '生成差异对比图' } },
      ],
    }],
    chips: [
      { label: '一键写入报告对应章节', action: insertAction, primary: true },
      ...(registerFindingAction ? [{ label: findingBtnLabel, action: registerFindingAction }] : []),
      { label: '一键生成差异对比图', action: { type: 'say', text: '生成差异对比图' } },
      { label: '前往数据分析', action: { type: 'href', href: '#research/analysis' } },
    ],
    replyLinesList: [[span(
      plotAttached
        ? `已完成“${preset.label}”实证复核检验，并自动生成配套矢量配图收入“素材架”。`
        : `已完成“${preset.label}”实证复核检验，主要统计指标汇总如下。`,
    )]],
    execStatus: 'done',
    execAction: { type: 'href', href: '#research/analysis' },
    resultSummary: plotAttached ? `已完成检验并生成配图 · ${preset.label}` : `已完成检验 · ${preset.label}`,
    toolOutputText: [
      `已完成专项稳健统计检验（${preset.label}）。`,
      cleanSummary,
      ...(res.nEffective ? [`有效样本为 n=${res.nEffective}。`] : []),
      ...(metricLine ? [`主要统计指标包括 ${metricLine}。`] : []),
      ...(plotAttached ? ['已自动绘制配套矢量配图并收存至素材架。'] : []),
    ].join('\n'),
  };
}

export async function executeChatAutonomousAudit(params: {
  projectId: string;
  csrfToken: string | undefined;
  signal: AbortSignal;
  design: Questionnaire | null;
  dataset: Parameters<typeof serializeDatasetForAutonomousSandbox>[1];
  forceFresh: boolean;
  serviceId?: string | null;
  serviceRevision?: number | null;
  commitAutonomousRun?: (run: AutonomousRunView) => Promise<boolean> | boolean;
}): Promise<ChatToolExecOutcome> {
  const {
    autonomousReviewLabel,
    hasReviewedAutonomousCandidate,
    fetchAutonomousRuns,
    runAutonomousResearch,
    sanitizeAdvisorDisplayText,
    serializeDatasetForAutonomousSandbox,
  } = await loadAutonomousAgent();
  let run: AutonomousRunView | null = null;
  let reusedLatest = false;
  if (!params.forceFresh) {
    const history = await fetchAutonomousRuns(params.projectId, { signal: params.signal }).catch(() => []);
    const reusable = history.find(item => item.projectId === params.projectId && item.status === 'completed' && item.registeredResults.length > 0);
    if (reusable) {
      run = reusable;
      reusedLatest = true;
    }
  }
  if (!run) {
    const canInline = Boolean(params.dataset && params.dataset.table.rows.length >= 10);
    const inlineDataset = canInline ? serializeDatasetForAutonomousSandbox(params.design, params.dataset) : null;
    const goalTitle = (params.design?.title || '').trim();
    const cleanServiceId = params.serviceId?.trim() || '';
    run = await runAutonomousResearch(
      {
        goal: (goalTitle || '调研数据质量核查与核心机制检验').slice(0, 120),
        geography: params.design?.geography?.trim() || '目标调研区域',
        design: params.design,
        datasetMode: inlineDataset ? 'inline_dataset' : 'planted_trap_benchmark',
        leaseMode: 'pi_autonomous',
        maxToolCalls: 28,
        projectId: params.projectId,
        ...(cleanServiceId ? { serviceId: cleanServiceId } : {}),
        ...(cleanServiceId && typeof params.serviceRevision === 'number' ? { serviceRevision: params.serviceRevision } : {}),
        inlineDataset,
      },
      {
        authenticated: true,
        projectId: params.projectId,
        csrfToken: params.csrfToken,
      },
      params.signal,
    );
  }
  const reviewed = await hasReviewedAutonomousCandidate(run);
  const reviewLabel = autonomousReviewLabel(run, reviewed);
  const committed = params.commitAutonomousRun ? Boolean(await params.commitAutonomousRun(run)) : false;
  const cleanHeadline = reviewed ? run.motherInsight.headline : reviewLabel;
  const cleanMechanism = reviewed ? run.motherInsight.mechanism : '';
  const cleanPivots = (run.epistemicGraph?.pivot_log ?? [])
    .map(p => sanitizeAdvisorDisplayText(p.reason))
    .filter(Boolean);
  const pivotCount = run.epistemicGraph?.completeness?.pivotCount ?? cleanPivots.length;
  const topSnapTitles = run.registeredResults
    .filter(r => reviewed && run.motherInsight.supportingSnapshots.includes(r.id))
    .slice(0, 2)
    .map(r => sanitizeAdvisorDisplayText(r.title))
    .filter(Boolean)
    .join('、');

  return {
    cards: [{
      kind: 'tool',
      title: reusedLatest ? '深度数据分析与风险核查结论（最近一次分析）' : '深度数据分析与风险核查结论',
      lines: [
        [
          span('有效样本 ', 'teal'),
          span(`${run.datasetSummary.cleanedRowCount} / ${run.datasetSummary.rawRowCount}`, 'gold'),
          span(' · 统计纠偏 ', 'dim'),
          span(`${pivotCount} 处`, 'gold'),
          span(' · 登记结果 ', 'dim'),
          span(`${run.registeredResults.length} 项`, 'gold'),
        ],
        [span('候选发现 ', 'teal'), span(cleanHeadline, 'strong')],
        ...(cleanMechanism ? [[span('解释 ', 'teal'), span(cleanMechanism.slice(0, 140))]] : []),
        ...(topSnapTitles ? [[span('主要证据 ', 'teal'), span(topSnapTitles, 'dim')]] : []),
        [span('质量门禁 ', 'teal'), span(`${reviewLabel}${committed ? ' · 已同步到项目报告' : ''}`, 'dim')],
      ],
      links: [
        { label: '一键生成效应对比图', action: { type: 'say', text: '生成效应对比图' } },
        { label: '进入深度数据分析工作台', action: { type: 'href', href: '#research/analysis' } },
      ],
    }],
    chips: [
      { label: '一键生成效应对比图', action: { type: 'say', text: '生成效应对比图' } },
      { label: '进入深度数据分析工作台', action: { type: 'href', href: '#research/analysis' } },
    ],
    replyLinesList: [[span(
      reusedLatest
        ? `已调取本项目最近一次分析结果（有效样本 n=${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount}）。`
        : `已读取本轮分析回执（有效样本 n=${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount}）。`,
    )]],
    execStatus: 'done',
    execAction: { type: 'href', href: '#research/analysis' },
    resultSummary: `样本 ${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount} · ${run.registeredResults.length} 项结果`,
    toolOutputText: [
      `已读取深度分析回执（有效样本 ${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount}，统计纠偏 ${pivotCount} 处）。`,
      cleanHeadline,
      ...(cleanMechanism ? [cleanMechanism] : []),
      `复核状态为${reviewLabel}。`,
    ].join('\n'),
  };
}

export async function executeChatGroundedAbstract(params: {
  projectId: string;
  signal: AbortSignal;
  projectTitle?: string;
  report?: EditorContent | null;
  design?: Questionnaire | null;
  dataset: Parameters<typeof serializeDatasetForAutonomousSandbox>[1];
}): Promise<ChatToolExecOutcome> {
  const { buildGroundedAbstractDraft, fetchAutonomousRuns } = await loadAutonomousAgent();
  const history = await fetchAutonomousRuns(params.projectId, { signal: params.signal }).catch(() => []);
  const latestRun = history.find(item => item.projectId === params.projectId && item.status === 'completed' && item.registeredResults.length > 0) ?? null;
  const draft = buildGroundedAbstractDraft({
    projectTitle: params.projectTitle,
    report: params.report,
    design: params.design,
    dataset: params.dataset,
    latestRun,
  });
  const writeAbstractAction: AgentAction = {
    type: 'insertStudioBlock',
    node: 'abstract',
    title: '执行摘要',
    paragraphs: draft.paragraphs,
  };
  const previewSnippet = draft.paragraphs[2] || draft.paragraphs[0] || '';
  return {
    cards: [{
      kind: 'tool',
      title: '基于项目材料的执行摘要草稿',
      lines: [
        [span('事实依据 ', 'teal'), span(draft.evidenceSummary, 'gold')],
        [span('核心预览 ', 'teal'), span(previewSnippet.slice(0, 130) + (previewSnippet.length > 130 ? '…' : ''))],
        [span('关键词 ', 'teal'), span(draft.keywords.join('；'), 'dim')],
        ...(draft.isSimulated ? [[span('口径声明 ', 'teal'), span('含教学模拟数据，写入后将自动标注模拟说明', 'dim')]] : []),
      ],
      links: [
        { label: '一键写入报告摘要', action: writeAbstractAction, primary: true },
        { label: '前往报告查看排版', action: { type: 'stage', stage: 'paper' } },
      ],
    }],
    chips: [
      { label: '一键写入报告摘要', action: writeAbstractAction, primary: true },
      { label: '前往报告查看排版', action: { type: 'stage', stage: 'paper' } },
    ],
    replyLinesList: [[span(`已汇总${draft.evidenceSummary}，为您整理出执行摘要草稿。`)]],
    execStatus: 'done',
    execAction: { type: 'stage', stage: 'paper' },
    resultSummary: `已整理执行摘要草稿（${draft.keywords.length} 个关键词）`,
    toolOutputText: [
      `已基于${draft.evidenceSummary}整理出执行摘要草稿。`,
      ...draft.paragraphs,
    ].join('\n\n'),
  };
}

export async function executeChatPreSubmissionAudit(
  report: EditorContent,
  design?: Questionnaire | null,
): Promise<ChatToolExecOutcome> {
  const { buildPreSubmissionAuditSummary } = await loadAutonomousAgent();
  const audit = buildPreSubmissionAuditSummary(report);
  const gapLines: Line[] = audit.topGaps.slice(0, 2).map(g => [
    span(`${g.status === 'fail' ? '待补关键项 ' : '建议完善 '} `, g.status === 'fail' ? 'error' : 'teal'),
    span(`${g.label}，${g.detail}`, 'dim'),
  ]);
  const lines: Line[] = [
    [span('完整度评分 ', 'teal'), span(`${audit.score} / 100（适用项通过 ${audit.passedChecks}/${audit.totalChecks}）`, 'strong')],
    [
      span('引用与文献 ', 'teal'),
      span(
        `${audit.danglingCount === 0 ? '无失效交叉引用' : `发现 ${audit.danglingCount} 处失效引用（${audit.danglingTitles.slice(0, 2).join('、')}）`} · 参考文献 ${audit.referenceCount} 篇${audit.metadataOnlyRefs > 0 ? `（其中 ${audit.metadataOnlyRefs} 篇建议核对正文支持页码）` : ''}`,
        audit.danglingCount > 0 ? 'error' : 'dim',
      ),
    ],
    [
      span('盲审匿名核查 ', 'teal'),
      span(
        audit.blindLeakHits.length === 0
          ? '未检出院校名称、导师姓名或学号等匿名泄密线索'
          : `疑似包含匿名敏感信息（${audit.blindLeakHits.join('、')}），提交盲审前请做匿名化处理`,
        audit.blindLeakHits.length > 0 ? 'error' : 'dim',
      ),
    ],
    ...(audit.formatNotices.length > 0 ? [[span('格式提醒 ', 'teal'), span(audit.formatNotices[0], 'dim')]] : []),
    ...gapLines,
  ];

  const actionPool: AgentLink[] = [];
  if (
    (audit.needsQuestionnaireAppendix && design && design.questions.length > 0) ||
    audit.needsDataAppendix
  ) {
    const { dataAppendix, questionnaireAppendix } = await loadReportAppendices();
    if (audit.needsQuestionnaireAppendix && design && design.questions.length > 0) {
      const qLines = questionnaireAppendix(design);
      if (qLines.length > 0) {
        actionPool.push({
          label: '一键补齐问卷附录',
          action: {
            type: 'insertStudioBlock',
            node: 'appendix.questionnaire',
            title: '调查问卷附录',
            paragraphs: [qLines.join('\n')],
          },
        });
      }
    }
    if (audit.needsDataAppendix) {
      const dLines = dataAppendix(report);
      if (dLines.length > 0) {
        actionPool.push({
          label: '一键补齐数据处理说明附录',
          action: {
            type: 'insertStudioBlock',
            node: 'appendix.data',
            title: '数据与处理说明附录',
            paragraphs: [dLines.join('\n')],
          },
        });
      }
    }
  }
  if (audit.needsAbstract) {
    actionPool.push({ label: '一键汇总执行摘要', action: { type: 'say', text: '汇总当前结果生成执行摘要' } });
  }
  if (audit.needsResults) {
    actionPool.push({ label: '执行数据质量与稳健分析', action: { type: 'say', text: '自动核查数据质量' } });
  } else if (audit.needsFindings) {
    actionPool.push({ label: '运行 Mann-Whitney 检验并登记发现', action: { type: 'say', text: '运行 Mann-Whitney 秩和检验' } });
  }
  if (audit.needsReferences) {
    actionPool.push({ label: '打开文献核验工作台', action: { type: 'stage', stage: 'paper' } });
  }
  actionPool.push({ label: '打开提交前体检工作台', action: { type: 'open', room: 'preflight' } });
  actionPool.push({ label: '前往报告查看细节', action: { type: 'stage', stage: 'paper' } });

  const dedupedLinks: AgentLink[] = [];
  for (const item of actionPool) {
    if (!dedupedLinks.some(existing => existing.label === item.label)) {
      dedupedLinks.push(dedupedLinks.length === 0 ? { ...item, primary: true } : item);
    }
  }

  return {
    cards: [{
      kind: 'tool',
      title: '交稿前合规与证据完整性体检报告',
      lines,
      links: dedupedLinks.slice(0, 4),
    }],
    chips: dedupedLinks.slice(0, 4),
    replyLinesList: [[span(`已完成交稿前综合体检（证据完整度 ${audit.score}/100，适用项通过 ${audit.passedChecks}/${audit.totalChecks}）。`)]],
    execStatus: 'done',
    execAction: { type: 'open', room: 'preflight' },
    resultSummary: `合规体检 ${audit.score}/100 · 通过 ${audit.passedChecks}/${audit.totalChecks}`,
    toolOutputText: [
      `已完成交稿前综合体检，完整度 ${audit.score}/100，适用检查通过 ${audit.passedChecks}/${audit.totalChecks}。`,
      `交叉引用失效 ${audit.danglingCount} 处，参考文献 ${audit.referenceCount} 篇，盲审敏感词命中 ${audit.blindLeakHits.length} 处。`,
    ].join('\n'),
  };
}

function parseJsonObjectFromReply(raw: string): Record<string, unknown> | null {
  const cleaned = raw.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/iu);
  const candidates = [fenced?.[1]?.trim(), cleaned];
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  for (const item of candidates) {
    if (!item) continue;
    try {
      const parsed = JSON.parse(item) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { /* try next candidate */ }
  }
  return null;
}

export function buildLocalQuestionnaireFromReply(brief: string, rawReply: string): Questionnaire {
  const base = newQuestionnaire();
  const parsed = parseJsonObjectFromReply(rawReply);
  const shortTopic = brief.replace(/^课题[：:]\s*/u, '').split(/[。；\n]/u)[0]?.trim().slice(0, 32) || '专题调研';
  const title = typeof parsed?.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 60) : `${shortTopic}调查问卷`;
  const objective = typeof parsed?.objective === 'string' && parsed.objective.trim() ? parsed.objective.trim() : `围绕“${brief.slice(0, 100)}”评估核心构念、消费偏好与改进驱动路径。`;
  const population = typeof parsed?.population === 'string' && parsed.population.trim() ? parsed.population.trim() : '目标受众及潜在消费群体';
  const introduction = typeof parsed?.introduction === 'string' && parsed.introduction.trim()
    ? parsed.introduction.trim()
    : '您好！我们正在开展一项学术市场调查，所有作答严格匿名且仅用于统计分析，预计占用您 3~5 分钟，衷心感谢您的配合！';
  const rawQuestions = Array.isArray(parsed?.questions) ? parsed.questions : [];
  const validTypes = new Set<QuestionType>(['single', 'multi', 'likert', 'number', 'text']);
  const validAnalyses = new Set<AnalysisPlan>(['undecided', 'description', 'comparison', 'association', 'measurement', 'coding', 'routing']);
  const questions: DesignQuestion[] = rawQuestions
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && typeof item.text === 'string' && item.text.trim().length > 0)
    .slice(0, 20)
    .map((item, idx) => {
      const varCode = `Q${idx + 1}`;
      const q = newQuestion(`ai-draft-${Date.now().toString(36)}-${idx + 1}`, varCode);
      const qType = typeof item.type === 'string' && validTypes.has(item.type as QuestionType) ? (item.type as QuestionType) : 'single';
      const purpose = item.purpose === 'screening' || item.purpose === 'background' ? item.purpose : 'research';
      const analysis = typeof item.analysis === 'string' && validAnalyses.has(item.analysis as AnalysisPlan) ? (item.analysis as AnalysisPlan) : (qType === 'likert' ? 'measurement' : qType === 'text' ? 'coding' : purpose === 'screening' ? 'routing' : 'description');
      const rawChoices = Array.isArray(item.choices) ? item.choices : [];
      const choices = rawChoices
        .map((c, ci) => {
          if (typeof c === 'string' && c.trim()) return { code: String(ci + 1), label: c.trim() };
          if (c && typeof c === 'object' && typeof (c as { label?: unknown }).label === 'string') {
            return { code: String((c as { code?: unknown }).code ?? ci + 1), label: String((c as { label: string }).label).trim() };
          }
          return null;
        })
        .filter((c): c is { code: string; label: string } => !!c && c.label.length > 0);
      return {
        ...q,
        variable: varCode,
        text: String(item.text).trim(),
        type: qType,
        required: true,
        purpose,
        researchQuestion: typeof item.researchQuestion === 'string' ? item.researchQuestion.trim() : brief.slice(0, 48),
        construct: typeof item.construct === 'string' && item.construct.trim() ? item.construct.trim() : (purpose === 'screening' ? '样本甄别' : purpose === 'background' ? '人口学特征' : '核心测量构念'),
        analysis,
        decisionUse: typeof item.decisionUse === 'string' && item.decisionUse.trim() ? item.decisionUse.trim() : '用于核心群体对比与回归/聚类分析',
        source: '智能助手起草',
        choices: qType === 'single' || qType === 'multi' ? (choices.length >= 2 ? choices : q.choices) : [],
        min: qType === 'likert' ? 1 : qType === 'number' ? 0 : null,
        max: qType === 'likert' ? 5 : null,
        minLabel: qType === 'likert' ? (typeof item.minLabel === 'string' && item.minLabel.trim() ? item.minLabel.trim() : '非常不同意') : '',
        maxLabel: qType === 'likert' ? (typeof item.maxLabel === 'string' && item.maxLabel.trim() ? item.maxLabel.trim() : '非常同意') : '',
      };
    });

  if (!questions.length) {
    const q1 = { ...newQuestion('draft-q1', 'Q1'), text: `请问您近期是否接触或消费过“${brief.slice(0, 24)}”相关产品或服务？`, type: 'single' as const, purpose: 'screening' as const, construct: '准入甄别', analysis: 'routing' as const, decisionUse: '过滤非目标受访者，保证样本口径纯净', choices: [{ code: '1', label: '是，近半年内有过体验' }, { code: '2', label: '曾了解但未实际体验' }, { code: '3', label: '从未听说（终止作答）' }], required: true };
    const q2 = { ...newQuestion('draft-q2', 'Q2'), text: '您的年龄段属于？', type: 'single' as const, purpose: 'background' as const, construct: '人口统计学基线', analysis: 'description' as const, decisionUse: '与统计年鉴人口结构核对加权', choices: [{ code: '1', label: '18~25 岁' }, { code: '2', label: '26~35 岁' }, { code: '3', label: '36~45 岁' }, { code: '4', label: '46 岁及以上' }], required: true };
    const q3 = { ...newQuestion('draft-q3', 'Q3'), text: '整体而言，该品类或服务的核心品质与性价比达到我的预期。', type: 'likert' as const, purpose: 'research' as const, construct: '感知价值与品质', researchQuestion: brief.slice(0, 40), analysis: 'measurement' as const, decisionUse: 'CFA/SEM 潜变量测度与满意度归因', min: 1, max: 5, minLabel: '非常不同意', maxLabel: '非常同意', choices: [], required: true };
    const q4 = { ...newQuestion('draft-q4', 'Q4'), text: '如果身边亲友询问类似消费选择，我愿意主动推荐该产品或品牌。', type: 'likert' as const, purpose: 'research' as const, construct: '口碑推荐意愿', researchQuestion: brief.slice(0, 40), analysis: 'association' as const, decisionUse: '复购与推荐转化路径预测', min: 1, max: 5, minLabel: '非常不愿意', maxLabel: '非常愿意', choices: [], required: true };
    const q5 = { ...newQuestion('draft-q5', 'Q5'), text: '针对现有体验中您最不满意的一个细节，您希望品牌方如何改进？', type: 'text' as const, purpose: 'research' as const, construct: '开放性痛点洞察', researchQuestion: brief.slice(0, 40), analysis: 'coding' as const, decisionUse: '质性主题聚类补全量表盲区', choices: [], required: false };
    questions.push(q1, q2, q3, q4, q5);
  }

  const screenIdx = questions.findIndex(
    q =>
      q.purpose === 'screening'
      && q.type === 'single'
      && q.choices.length >= 2
      && q.choices.every(c => /^[A-Za-z0-9_-]{1,16}$/u.test(c.code))
      && new Set(q.choices.map(c => c.code)).size === q.choices.length,
  );
  if (screenIdx >= 0) {
    const screenQ = questions[screenIdx];
    const disqualifyRe = /终止|结束作答|跳过|从未|没有|未曾|否|不是|不符合|不使用|未体验|无经验|不了解|不参与/u;
    const qualifying = screenQ.choices.filter(c => !disqualifyRe.test(c.label));
    const validCodes =
      qualifying.length > 0 && qualifying.length < screenQ.choices.length
        ? qualifying.map(c => c.code)
        : screenQ.choices.slice(0, -1).map(c => c.code);
    if (validCodes.length > 0) {
      const screenId = screenQ.id;
      for (let i = screenIdx + 1; i < questions.length; i += 1) {
        if (!questions[i].condition) {
          questions[i] = {
            ...questions[i],
            condition: { questionId: screenId, codes: [...validCodes] },
          };
        }
      }
    }
  }
  return { ...base, title, objective, population, introduction, questions };
}

export type LocalQuestionnaireLatestSnapshot = {
  panel: RoomId | null;
  light: Illumination;
  traces: readonly Trace[];
  held: ResultsView;
  effectiveBrain: { provider: string; preset: BrainPresetId; model: string };
  customBrain: CustomBrainOverride | null;
  reportSource: ReportRunSource;
  blankReport: EditorContent;
  applyCandidate: (
    pack: { design: Questionnaire; dataset: ReportRunSource['dataset']; report: EditorContent; blueprint: DemoBlueprint },
    expected: ReportRunSource,
  ) => string;
};

export async function executeLocalQuestionnaireDraft(params: {
  brief: string;
  readLatest: () => LocalQuestionnaireLatestSnapshot;
  go: (room: RoomId) => void;
}): Promise<void> {
  const snap = params.readLatest();
  const waitingMsg: Message = {
    ...stamp(),
    role: 'agent',
    model: {
      service: snap.effectiveBrain.provider,
      provider: snap.effectiveBrain.preset,
      modelName: snap.effectiveBrain.model,
      step: 1,
      status: 'running',
    },
    turn: { lines: [[span(`已确认请求，正在连接“${snap.effectiveBrain.provider}”起草“${params.brief.slice(0, 28)}”结构化问卷初稿…`, 'dim')]] },
  };
  threads.append([waitingMsg]);
  const jsonPrompt = [
    `请围绕调研主题“${params.brief}”设计一份可直接用于全国大学生市场调查与分析大赛的高信效度问卷，仅输出纯 JSON 对象，字段依次包含 title（问卷主标题）、objective（一句研究目的）、population（目标总体说明）、introduction（匿名卷首语）以及 questions 数组。`,
    '每道题目对象包含 text（题干）、type（single、multi、likert 或 text）、purpose（screening、background 或 research）、construct（构念名称）、analysis（routing、description、comparison、association、measurement 或 coding）、decisionUse（统计用途）及 choices（文字选项列表）。',
    '问卷须在首题设置准入甄别题，配置 2 道互斥穷尽的人口学特征题，围绕核心构念拆解 4 至 6 道五级李克特量表题，并在末尾设置 1 道开放建议题，总题量控制在 8 至 10 题。',
  ].join('\n');
  try {
    const resp = await sendBrainTurn({
      message: jsonPrompt,
      history: [],
      context: chatContext(snap.panel, snap.light, [...snap.traces], snap.held),
      step: 1,
      noTools: true,
      ...(snap.customBrain ? { custom: snap.customBrain } : {}),
    });
    const cur = params.readLatest();
    const built = buildLocalQuestionnaireFromReply(params.brief, resp.reply);
    const src = cur.reportSource;
    cur.applyCandidate({
      design: built,
      dataset: src.dataset ?? null,
      report: src.report ?? cur.blankReport,
      blueprint: decomposeStudioTopic(built.title, built),
    }, src);
    params.go('design');
    threads.patch(waitingMsg.id, m => m.role === 'agent' ? {
      ...m,
      model: {
        service: resp.provider,
        provider: cur.effectiveBrain.preset,
        modelName: resp.model,
        step: 1,
        status: 'ready',
        usage: resp.usage ?? undefined,
        latencyMs: resp.latencyMs,
      },
      turn: {
        lines: [
          [span('已为你生成本地研究问卷 '), span(`“${built.title}”`, 'strong'), span(`（共 ${built.questions.length} 题），并同步打开右侧“问卷设计”面板。`)],
          [span('你可以直接在右侧逐题微调量表构念与跳题条件，再切回“对话”继续规划抽样方案。', 'dim')],
        ],
        cards: [{
          kind: 'tool',
          title: `本地问卷草案已落盘 · ${built.questions.length} 题`,
          columns: true,
          lines: built.questions.slice(0, 6).map(q => [span(`${q.variable} · ${q.construct}`, 'teal'), span(q.text)]),
          links: [
            { label: '定位到问卷设计器', action: { type: 'open', room: 'design' }, primary: true },
            {
              label: '用硅基样本预测试',
              action: {
                type: 'siliconTheater',
                topic: built.title,
                templateKey: inferSiliconTemplate(`${built.title} ${built.population}`),
                size: 24,
                autoPlay: true,
                design: built,
              },
            },
          ],
        }],
        chips: [
          {
            label: '启动内置硅基预测试',
            action: {
              type: 'siliconTheater',
              topic: built.title,
              templateKey: inferSiliconTemplate(`${built.title} ${built.population}`),
              size: 24,
              autoPlay: true,
              design: built,
            },
            primary: true,
          },
        ],
      },
    } : m);
  } catch (error) {
    const cur = params.readLatest();
    const built = buildLocalQuestionnaireFromReply(params.brief, '');
    const src = cur.reportSource;
    cur.applyCandidate({
      design: built,
      dataset: src.dataset ?? null,
      report: src.report ?? cur.blankReport,
      blueprint: decomposeStudioTopic(built.title, built),
    }, src);
    params.go('design');
    threads.patch(waitingMsg.id, m => m.role === 'agent' ? {
      ...m,
      model: { service: cur.effectiveBrain.provider, provider: cur.effectiveBrain.preset, modelName: cur.effectiveBrain.model, step: 1, status: 'ready' },
      turn: {
        lines: [
          [span('在线服务响应超时，已启用内置结构化模板生成 '), span(`“${built.title}”`, 'strong'), span(`（共 ${built.questions.length} 题，${(error as Error)?.message ?? '连接超时'}），可直接编辑。`, 'dim')],
        ],
        chips: [
          { label: '查看问卷设计', action: { type: 'open', room: 'design' }, primary: true },
          {
            label: '用硅基样本预测试',
            action: {
              type: 'siliconTheater',
              topic: built.title,
              templateKey: inferSiliconTemplate(`${built.title} ${built.population}`),
              size: 24,
              autoPlay: true,
              design: built,
            },
          },
        ],
      },
    } : m);
  }
}

export type BrainSnapshot = {
  owner: string | null;
  identityEpoch: number;
  projectId: string | null;
  csrfToken: string | undefined;
  serviceId?: string | null;
  serviceRevision?: number | null;
  panel: RoomId | null;
  light: Illumination;
  theme: 'light' | 'dark';
  traces: Trace[];
  held: ResultsView;
  plan: ReportPlan | null;
  report: EditorContent | null;
  design: Questionnaire | null;
  dataset: { name: string } | null;
  blankReport: EditorContent;
  reportSource: ReportRunSource;
  generation: { account: 'loading' | 'guest' | 'ready'; start: (brief: string) => AgentTurn };
  knowledge: { ready: boolean; search: (query: string) => Promise<Parameters<typeof lookupTurn>[1]> };
};

export async function executeBrainConversationTurn(params: {
  rawText: string;
  effectiveBrain: { provider: string; preset: BrainPresetId; model: string };
  customBrain: CustomBrainOverride | null;
  readLatest: () => BrainSnapshot;
  readWorkspaceIdentity: () => WorkspaceIdentity;
  chatLine: (m: Message) => ChatLine[];
  abortPrevAndAssign: (controller: AbortController) => void;
  clearControllerIfSame: (controller: AbortController) => void;
  startCall: (id: string, owner: string, epoch: number) => void;
  finishCall: (id: string) => void;
  commitAutonomousRun: (run: AutonomousRunView) => Promise<boolean>;
  saveStudioSvgArtifact: (title: string, svg: string) => void;
  performAgentAction: (action: AgentAction) => unknown;
  setCopilotOpen: (open: boolean) => void;
  launchSiliconTheater: (opts?: { topic?: string; templateKey?: SiliconTemplateKey; size?: number }) => void;
}): Promise<void> {
  const { rawText, effectiveBrain, customBrain } = params;
  const initialSnap = params.readLatest();
  const currentOwner = initialSnap.owner;
  if (!currentOwner) return;
  if (rawText.length > TEXT_LIMIT) {
    threads.append([
      { ...stamp(), role: 'user', text: rawText },
      { ...stamp(), role: 'agent', turn: { lines: [[span(`单次提问最多 ${TEXT_LIMIT} 字，当前已有 ${rawText.length} 字；请精简或分段发送。`, 'error')]] } },
    ]);
    return;
  }

  const controller = new AbortController();
  params.abortPrevAndAssign(controller);

  const currentBook = threads.view(currentOwner);
  const activeThread = currentBook.threads.find(t => t.id === currentBook.active) ?? null;
  const historyLines = chatHistory((activeThread?.messages ?? []).flatMap(params.chatLine));

  const userMsg: Message = { ...stamp(), role: 'user', text: rawText };
  const pendingMsg: Message = {
    ...stamp(),
    role: 'agent',
    model: {
      service: effectiveBrain.provider,
      provider: effectiveBrain.preset,
      modelName: effectiveBrain.model,
      step: 1,
      status: 'running',
    },
    turn: { lines: [[span(`正在连接“${effectiveBrain.provider}”梳理研究意图…`, 'dim')]] },
  };
  threads.append([userMsg, pendingMsg]);
  const homeThread = threads.threadOf(pendingMsg.id);
  const homeThreadId = homeThread?.id ?? null;
  const requestScope: WorkspaceIdentity = {
    owner: currentOwner,
    epoch: initialSnap.identityEpoch,
    thread: homeThreadId,
    project: homeThread?.projectId ?? null,
  };
  params.startCall(pendingMsg.id, currentOwner, requestScope.epoch);

  const stillCurrent = () =>
    !controller.signal.aborted &&
    sameWorkspaceIdentity(requestScope, params.readWorkspaceIdentity()) &&
    threads.threadOf(pendingMsg.id)?.id === homeThreadId &&
    Boolean(threads.find(pendingMsg.id));

  const ledger: ToolExecution[] = [];
  const stepTraces: BrainStepTrace[] = [];
  const reasoningParts: string[] = [];
  const collectedCards: NonNullable<AgentTurn['cards']> = [];
  const collectedChips: NonNullable<AgentTurn['chips']> = [];
  const usageTotals: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let hasUsage = false;
  let totalLatency = 0;
  let finalReply = '';
  let finalProvider = effectiveBrain.provider;
  let finalModel = effectiveBrain.model;
  let settledStep = 1;
  let lastToolTexts: string[] = [];

  const BRAIN_MAX_STEPS = 6;
  try {
    for (let step = 1; step <= BRAIN_MAX_STEPS; step++) {
      if (!stillCurrent()) return;
      settledStep = step;
      const snap = params.readLatest();
      if (step > 1) {
        threads.patch(pendingMsg.id, m =>
          m.role === 'agent'
            ? {
                ...m,
                model: m.model ? { ...m.model, step, status: 'running' } : m.model,
                toolCalls: [...ledger],
                turn: { lines: [[span(`已汇总 ${ledger.length} 项证见工具结果，正在完成第 ${step} 步综合研判…`, 'dim')]] },
              }
            : m,
        );
      }

      const resp = await sendBrainTurn(
        {
          message: rawText,
          history: historyLines,
          context: chatContext(snap.panel, snap.light, snap.traces, snap.held),
          step,
          ...(stepTraces.length ? { steps: stepTraces } : {}),
          ...(customBrain ? { custom: customBrain } : {}),
        },
        controller.signal,
      );
      if (!stillCurrent()) return;

      finalProvider = resp.provider;
      finalModel = resp.model;
      totalLatency += resp.latencyMs;
      if (resp.usage) {
        hasUsage = true;
        usageTotals.inputTokens += resp.usage.inputTokens;
        usageTotals.outputTokens += resp.usage.outputTokens;
      }
      if (resp.reasoning) reasoningParts.push(resp.reasoning);

      if (!resp.toolCalls.length || step >= BRAIN_MAX_STEPS) {
        finalReply = resp.reply || (lastToolTexts.length ? lastToolTexts.join('\n\n') : '已完成核查与工具调度。');
        break;
      }

      const toolsSchemaMod = await loadToolsSchema();
      if (!stillCurrent()) return;
      const stepOutputs: BrainStepTrace['toolOutputs'] = [];
      const seenKeys = new Set<string>();
      for (const tc of resp.toolCalls) {
        if (!stillCurrent()) return;
        const toolKey = `${tc.action.tool}:${JSON.stringify(tc.action.args)}`;
        const spec: AgentToolSpec | undefined = toolsSchemaMod.toolSpecById(tc.action.tool);
        const execItem: ToolExecution = {
          id: tc.id,
          tool: tc.action.tool,
          label: spec?.zhLabel ?? tc.action.tool,
          args: tc.action.args as Record<string, unknown>,
          status: 'running',
        };
        ledger.push(execItem);
        threads.patch(pendingMsg.id, m =>
          m.role === 'agent'
            ? {
                ...m,
                toolCalls: [...ledger],
                turn: { lines: [[span(resp.reply || `正在调度“${execItem.label}”…`, 'dim')]] },
              }
            : m,
        );

        const startedToolAt = performance.now();
        if (seenKeys.has(toolKey)) {
          execItem.status = 'done';
          execItem.durationMs = 0;
          execItem.summary = '复用同一步查询结果';
          execItem.resultText = '同一步已执行过相同参数调用，直接复用观察结果。';
          stepOutputs.push({ toolCallId: tc.id, tool: tc.action.tool, text: execItem.resultText });
          continue;
        }
        seenKeys.add(toolKey);

        const cur = params.readLatest();
        let resultSummary = '';
        let toolOutputText = '';
        if (tc.action.tool === 'run_autonomous_research') {
          try {
            const usableTitle = (value?: string | null) => {
              const text = (value ?? '').trim();
              return text && text !== cur.blankReport.title ? text : '';
            };
            const sourceDataset = cur.reportSource.dataset ?? null;
            const sourceDesign = cur.reportSource.design ?? null;
            const goal = tc.action.args.goal?.trim()
              || usableTitle(cur.reportSource.report?.title)
              || usableTitle(cur.report?.title)
              || usableTitle(sourceDesign?.title)
              || usableTitle(cur.design?.title)
              || rawText.slice(0, 120);
            const {
              runAutonomousResearch,
              hasReviewedAutonomousCandidate,
              autonomousReviewLabel,
              serializeDatasetForAutonomousSandbox,
            } = await loadAutonomousAgent();
            const canUseInline = Boolean(sourceDataset && sourceDataset.table.rows.length >= 10);
            const wantInline = tc.action.args.datasetMode !== 'planted_trap_benchmark' && canUseInline;
            const inlineDataset = wantInline ? serializeDatasetForAutonomousSandbox(sourceDesign, sourceDataset) : null;
            const effectiveMode = wantInline && inlineDataset ? 'inline_dataset' : 'planted_trap_benchmark';
            const activeDesign = sourceDesign ?? cur.design;
            const cleanServiceId = cur.serviceId?.trim() || '';
            const run = await runAutonomousResearch(
              {
                goal,
                geography: activeDesign?.geography?.trim() || '目标调研区域',
                design: activeDesign,
                datasetMode: effectiveMode,
                leaseMode: 'pi_autonomous',
                maxToolCalls: 28,
                projectId: cur.projectId ?? 'local-studio',
                ...(cleanServiceId ? { serviceId: cleanServiceId } : {}),
                ...(cleanServiceId && typeof cur.serviceRevision === 'number' ? { serviceRevision: cur.serviceRevision } : {}),
                inlineDataset,
              },
              {
                authenticated: cur.generation.account === 'ready',
                projectId: cur.projectId,
                csrfToken: cur.csrfToken,
              },
              controller.signal,
            );
            if (!stillCurrent()) return;
            const reviewed = await hasReviewedAutonomousCandidate(run);
            if (!stillCurrent()) return;
            const reviewLabel = autonomousReviewLabel(run, reviewed);
            const committed = await params.commitAutonomousRun(run);
            if (!stillCurrent()) return;
            const pivotCount = run.epistemicGraph.completeness.pivotCount;
            const pivotReasons = run.epistemicGraph.pivot_log.length
              ? run.epistemicGraph.pivot_log.map((p, idx) => `${idx + 1}. ${p.reason}`).join('；')
              : run.reasoningTrace.filter(s => s.pivotTaken).map((s, idx) => `${idx + 1}. ${s.pivotTaken}`).join('；') || '无';
            const snapshotTitles = run.registeredResults.map(r => `${r.title} (n=${r.n})`).join('；');
            collectedCards.push({
              kind: 'tool',
              title: '深度数据分析摘要',
              lines: [
                [
                  span('有效样本 ', 'teal'),
                  span(`${run.datasetSummary.cleanedRowCount} / ${run.datasetSummary.rawRowCount}`, 'gold'),
                  span(' · 方法调整 ', 'dim'),
                  span(`${pivotCount}`, 'gold'),
                  span(' 次 · 产出结果 ', 'dim'),
                  span(`${run.registeredResults.length}`, 'gold'),
                  span(' 项', 'dim'),
                ],
                ...(reviewed ? [[span('候选发现 ', 'teal'), span(run.motherInsight.headline, 'strong')]] : []),
                [span('复核状态 ', 'teal'), span(`${reviewLabel}${committed ? ' · 已同步到项目报告' : ''}`, 'dim')],
              ],
              links: [{ label: '查看完整分析与风险提醒', action: { type: 'href', href: '#research/analysis' }, primary: true }],
            });
            const theaterChip = { label: '查看完整分析与风险提醒', action: { type: 'href' as const, href: '#research/analysis' } };
            if (!collectedChips.some(existing => existing.label === theaterChip.label)) {
              collectedChips.push(theaterChip);
            }
            execItem.status = 'done';
            execItem.action = { type: 'href', href: '#research/analysis' };
            resultSummary = `${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount} 样本 · ${run.registeredResults.length} 项结果`;
            toolOutputText = [
              `样本规模 cleaned=${run.datasetSummary.cleanedRowCount}，raw=${run.datasetSummary.rawRowCount}，variables=${run.datasetSummary.variables}`,
              `方法调整共 ${pivotCount} 次（${pivotReasons}）`,
              ...(reviewed ? [`候选发现：${run.motherInsight.headline}`] : []),
              reviewLabel,
              `已登记结果共 ${run.registeredResults.length} 项（${snapshotTitles || '无'}）`,
            ].join('\n');
          } catch (autoErr) {
            if ((autoErr as Error)?.name === 'AbortError' || controller.signal.aborted) throw autoErr;
            const autoMsg = (autoErr as Error)?.message || '深度数据分析未能顺利完成。';
            execItem.status = 'error';
            execItem.action = { type: 'href', href: '#research/analysis' };
            resultSummary = `分析未完成 · ${autoMsg.slice(0, 30)}`;
            toolOutputText = `深度数据分析未能顺利完成（${autoMsg}）。请向用户如实说明原因并建议前往“数据与分析”模块手动重试，绝不编造统计量。`;
          }
        } else if (tc.action.tool === 'verify_citation') {
          const isCloudProject = cur.generation.account === 'ready' && Boolean(cur.projectId && !/^(?:local|demo)/i.test(cur.projectId));
          if (!isCloudProject) {
            collectedCards.push({
              kind: 'tool',
              title: '文献核验 · 请先登录项目',
              lines: [
                [span('当前状态 ', 'teal'), span('处于未登录或本地演示模式，自动文献核验需登录并打开项目后启用。', 'dim')],
                [span('替代操作 ', 'teal'), span('可前往邮箱登录，或打开“文献交叉引用”面板手动核对原文与页码后再引用。', 'dim')],
              ],
              links: [
                { label: '邮箱登录 ↗', action: { type: 'href', href: '/login?next=/agent' }, primary: true },
                { label: '前往成文与文献交叉引用', action: { type: 'stage', stage: 'paper' } },
              ],
            });
            for (const chip of [
              { label: '邮箱登录 ↗', action: { type: 'href' as const, href: '/login?next=/agent' }, primary: true as const },
              { label: '打开文献交叉引用工作台', action: { type: 'stage' as const, stage: 'paper' as const } },
            ]) {
              if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
            }
            execItem.status = 'done';
            execItem.action = { type: 'stage', stage: 'paper' };
            resultSummary = '请登录项目后核验文献';
            toolOutputText = '当前处于未登录或本地模式，未执行自动文献核验。请提示用户先登录并选择项目，或打开“文献交叉引用”面板手动核对原文后再引用，绝不编造文献或 DOI。';
          } else {
            try {
              const outcome = await executeChatCitationLookup({
                projectId: cur.projectId!,
                csrfToken: cur.csrfToken,
                signal: controller.signal,
                rawDoi: tc.action.args.doi,
                rawQuery: tc.action.args.query,
              });
              if (!stillCurrent()) return;
              collectedCards.push(...outcome.cards);
              for (const chip of outcome.chips) {
                if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
              }
              execItem.status = outcome.execStatus;
              execItem.action = outcome.execAction;
              resultSummary = outcome.resultSummary;
              toolOutputText = outcome.toolOutputText;
            } catch (citeErr) {
              if ((citeErr as Error)?.name === 'AbortError' || controller.signal.aborted) throw citeErr;
              const citeMsg = (citeErr as Error)?.message || '文献核验请求失败。';
              execItem.status = 'error';
              execItem.action = { type: 'stage', stage: 'paper' };
              resultSummary = `核验未完成 · ${citeMsg.slice(0, 28)}`;
              toolOutputText = `文献核验请求未能完成（${citeMsg}）。请向用户如实说明原因并建议前往“文献交叉引用”面板手动查证，绝不编造任何参考文献。`;
            }
          }
        } else if (tc.action.tool === 'render_sandbox_plot') {
          const isCloudProject = cur.generation.account === 'ready' && Boolean(cur.projectId && !/^(?:local|demo)/i.test(cur.projectId));
          if (!isCloudProject) {
            execItem.status = 'done';
            execItem.action = { type: 'href', href: '#research/analysis' };
            for (const chip of [
              { label: '邮箱登录 ↗', action: { type: 'href' as const, href: '/login?next=/agent' }, primary: true as const },
              { label: '打开交互绘图工坊', action: { type: 'say' as const, text: '/绘图' } },
            ]) {
              if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
            }
            resultSummary = '请登录项目后生成高清配图';
            toolOutputText = '当前处于未登录或本地模式，高清图表生成服务需要登录并打开项目后使用。请建议用户先登录，或直接调用交互绘图工坊（/绘图）绘制图表。';
          } else {
            try {
              const outcome = await executeChatSandboxPlot({
                projectId: cur.projectId!,
                csrfToken: cur.csrfToken,
                signal: controller.signal,
                availableResults: cur.reportSource.report?.quality?.results ?? cur.report?.quality?.results ?? [],
                requestedSnapId: tc.action.args.snapshotId,
                chartKind: tc.action.args.chartKind ?? 'auto',
                saveArtifact: params.saveStudioSvgArtifact,
              });
              if (!stillCurrent()) return;
              collectedCards.push(...outcome.cards);
              for (const chip of outcome.chips) {
                if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
              }
              execItem.status = outcome.execStatus;
              execItem.action = outcome.execAction;
              resultSummary = outcome.resultSummary;
              toolOutputText = outcome.toolOutputText;
            } catch (plotErr) {
              if ((plotErr as Error)?.name === 'AbortError' || controller.signal.aborted) throw plotErr;
              const plotMsg = (plotErr as Error)?.message || '生成高清配图失败。';
              execItem.status = 'error';
              execItem.action = { type: 'href', href: '#research/analysis' };
              resultSummary = `配图未完成 · ${plotMsg.slice(0, 28)}`;
              toolOutputText = `高清配图未能生成（${plotMsg}）。请向用户如实说明原因并建议前往“数据与分析”或“交互绘图工坊”重试。`;
            }
          }
        } else if (tc.action.tool === 'lookup_county' && cur.generation.account === 'ready' && Boolean(cur.projectId && !/^(?:local|demo)/i.test(cur.projectId))) {
          try {
            const outcome = await executeChatCountyLookup({
              projectId: cur.projectId!,
              signal: controller.signal,
              query: tc.action.args.query ?? '',
            });
            if (!stillCurrent()) return;
            collectedCards.push(...outcome.cards);
            for (const chip of outcome.chips) {
              if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
            }
            execItem.status = outcome.execStatus;
            execItem.action = outcome.execAction;
            resultSummary = outcome.resultSummary;
            toolOutputText = outcome.toolOutputText;
          } catch (countyErr) {
            if ((countyErr as Error)?.name === 'AbortError' || controller.signal.aborted) throw countyErr;
            const countyMsg = (countyErr as Error)?.message || '检索区县名录失败。';
            execItem.status = 'error';
            execItem.action = { type: 'stage', stage: 'library' };
            resultSummary = `区县检索未完成 · ${countyMsg.slice(0, 28)}`;
            toolOutputText = `区县风物检索未能完成（${countyMsg}）。请向用户如实说明原因并建议前往“资料库 → 中国县域风物志”手动查找。`;
          }
        } else {
          const routed = toolTurn(tc.action, {
            room: cur.panel,
            light: cur.light,
            theme: cur.theme,
            traces: cur.traces,
            results: cur.held,
            plan: cur.plan,
            projectTitle: cur.report?.title || cur.design?.title,
            design: cur.design,
            datasetName: cur.dataset?.name,
          });
          if ('draft' in routed) {
            const secTitle = blueprintNode(routed.draft).title;
            if (cur.generation.account === 'ready') {
              params.performAgentAction({ type: 'draftSection', node: routed.draft });
              execItem.status = 'awaiting_confirm';
              resultSummary = `已呼出“${secTitle}”起草门控`;
              toolOutputText = `已弹出“${secTitle}”托管起草确认门控，等待用户确认后拟稿。`;
            } else {
              params.performAgentAction({ type: 'open', room: 'editor' });
              collectedCards.push({
                kind: 'tool',
                title: `章节共创起草 · ${secTitle}`,
                lines: [
                  [span('当前处于免登录体验模式，已为您打开写作工作台；请在下方审阅结构化初稿并手动保存。', 'dim')],
                ],
                links: [
                  { label: '切入写作润色工坊', action: { type: 'say', text: '/撰稿' } },
                  { label: '定位到报告与 PPT', action: { type: 'open', room: 'editor' } },
                ],
              });
              execItem.status = 'done';
              execItem.summary = `已就绪“${secTitle}”共创起草`;
              execItem.action = { type: 'open', room: 'editor' };
              toolOutputText = `当前处于免登录体验模式，未触发云端登录门控；已在右侧打开“${secTitle}”章节与报告编辑器，请直接在当前回复中给出符合实证口径的结构化章节草稿。`;
            }
          } else if ('generate' in routed) {
            if (cur.generation.account === 'ready') {
              threads.appendAfter(pendingMsg.id, { ...stamp(), role: 'agent', turn: cur.generation.start(routed.generate) });
              execItem.status = 'awaiting_confirm';
              resultSummary = '已生成问卷草案确认卡';
              toolOutputText = `已在对话下方弹出问卷草案生成确认卡片：${routed.generate.slice(0, 100)}。`;
            } else {
              const gateTurn = buildGuestDraftGateTurn(routed.generate, effectiveBrain.provider, effectiveBrain.model);
              threads.appendAfter(pendingMsg.id, { ...stamp(), role: 'agent', turn: gateTurn });
              execItem.status = 'awaiting_confirm';
              resultSummary = '已生成本地问卷确认卡';
              execItem.action = { type: 'open', room: 'design' };
              toolOutputText = '已在对话下方弹出本地问卷生成确认卡片（需用户点击“确认生成本地问卷”后才会调用模型写入“问卷设计”面板）。请向用户简要说明本问卷将拆解的关键构念维度、甄别逻辑与量表设计思路，不要要求用户登录。';
            }
          } else if ('lookup' in routed) {
            for (const s = Date.now(); stillCurrent() && !params.readLatest().knowledge.ready && Date.now() - s < 8000;) {
              await new Promise(resolve => setTimeout(resolve, 200));
            }
            if (!stillCurrent()) return;
            let found: AgentTurn;
            const kSnap = params.readLatest();
            if (!kSnap.knowledge.ready) {
              found = { lines: [[span('知识镜词条目录正在准备，请稍后再试。', 'dim')]] };
              execItem.status = 'error';
              resultSummary = '知识镜词条准备中';
            } else {
              try {
                found = lookupTurn(routed.lookup, await kSnap.knowledge.search(routed.lookup), routed.explicit);
                execItem.status = 'done';
                resultSummary = found.cards?.length ? `命中“${routed.lookup}”词条` : '完成知识镜检索';
              } catch {
                found = { lines: [[span('知识镜检索暂时无响应。', 'error')]] };
                execItem.status = 'error';
                resultSummary = '知识镜检索失败';
              }
            }
            if (found.cards?.length) collectedCards.push(...found.cards);
            toolOutputText = turnText(found);
            execItem.action = found.cards?.[0]?.kind === 'entry' ? { type: 'entry', id: found.cards[0].id } : { type: 'search' };
          } else {
            let turnOut: AgentTurn;
            let heavyError = false;
            if ('lookupCounty' in routed || 'recommendResource' in routed) {
              try {
                const { resolveHeavyRouted } = await import('./router-heavy-actions.ts');
                turnOut = await resolveHeavyRouted(routed);
              } catch {
                heavyError = true;
                turnOut = { lines: [[span('资料库检索暂时无响应。', 'error')]] };
              }
              if (!stillCurrent()) return;
            } else {
              turnOut = routed.turn;
            }
            const hasGateCard = Boolean(turnOut.cards?.some(c => c.kind === 'confirm' || c.kind === 'consent' || c.kind === 'job' || c.kind === 'proposal'));
            if (hasGateCard) {
              threads.appendAfter(pendingMsg.id, { ...stamp(), role: 'agent', turn: turnOut });
              execItem.status = 'awaiting_confirm';
            } else {
              execItem.status = heavyError ? 'error' : 'done';
              if (turnOut.cards?.length) collectedCards.push(...turnOut.cards);
              if (turnOut.chips?.length) {
                for (const chip of turnOut.chips) {
                  if (!collectedChips.some(existing => existing.label === chip.label)) collectedChips.push(chip);
                }
              }
            }
            if (turnOut.act) {
              params.performAgentAction(turnOut.act);
              if ((turnOut.act.type === 'stage' && turnOut.act.stage !== 'chat') || turnOut.act.type === 'loadBenchmark') {
                params.setCopilotOpen(true);
              }
            }
            toolOutputText = turnText(turnOut);
            const preview = toolOutputText.replace(/\s+/gu, ' ').trim();
            resultSummary = preview.slice(0, 40) + (preview.length > 40 ? '…' : '');
            if (tc.action.tool === 'open') {
              execItem.action = { type: 'open', room: tc.action.args.room };
              if (tc.action.args.room === 'silicon' && !collectedCards.some(c => c.kind === 'silicon-theater')) {
                const latestSnap = params.readLatest();
                const studio = buildSiliconTheaterCardData(
                  {
                    room: latestSnap.panel,
                    light: latestSnap.light,
                    theme: latestSnap.theme,
                    traces: latestSnap.traces,
                    results: latestSnap.held,
                    plan: latestSnap.plan,
                    projectTitle: latestSnap.report?.title || latestSnap.design?.title,
                    design: latestSnap.design,
                    datasetName: latestSnap.dataset?.name,
                  },
                  rawText,
                );
                collectedCards.push({
                  kind: 'silicon-theater',
                  title: `硅基预测试推演 · 《${studio.shortTitle}》`,
                  studio,
                });
                if (!collectedChips.some(ch => ch.action.type === 'siliconTheater')) {
                  collectedChips.unshift({
                    label: '启动内置硅基推演',
                    action: {
                      type: 'siliconTheater',
                      topic: studio.topic,
                      templateKey: studio.templateKey,
                      size: studio.size,
                      autoPlay: true,
                    },
                    primary: true,
                  });
                }
                if (/(\u0061typica|推演|剧场|深访|焦点小组|1[:：]1)/iu.test(rawText)) {
                  params.launchSiliconTheater({
                    topic: studio.topic,
                    templateKey: studio.templateKey,
                    size: studio.size,
                  });
                }
              }
            } else if (tc.action.tool === 'simulate') {
              execItem.action = {
                type: 'siliconTheater',
                topic: tc.action.args.topic || params.readLatest().design?.title || rawText,
                autoPlay: true,
              };
            } else if (tc.action.tool === 'stage') execItem.action = { type: 'stage', stage: tc.action.args.view };
            else if (tc.action.tool === 'light' || tc.action.tool === 'blind' || tc.action.tool === 'next') execItem.action = { type: 'open', room: 'overview' };
            else if (tc.action.tool === 'results') execItem.action = { type: 'open', room: 'analysis' };
            else if (tc.action.tool === 'trace') execItem.action = { type: 'open', room: 'editor' };
            else if (tc.action.tool === 'recommend_resource' || tc.action.tool === 'lookup_county') execItem.action = { type: 'stage', stage: 'library' };
          }
        }

        execItem.durationMs = Math.max(1, Math.round(performance.now() - startedToolAt));
        execItem.summary = resultSummary || execItem.label;
        execItem.resultText = toolOutputText.slice(0, 1200);
        stepOutputs.push({ toolCallId: tc.id, tool: tc.action.tool, text: toolOutputText.slice(0, 1800) });
      }

      if (!stillCurrent()) return;
      lastToolTexts = stepOutputs.map(o => o.text);
      threads.patch(pendingMsg.id, m => m.role === 'agent' ? { ...m, toolCalls: [...ledger] } : m);
      stepTraces.push({
        assistantContent: resp.reply,
        assistantToolCalls: resp.rawToolCalls,
        toolOutputs: stepOutputs,
      });
    }

    if (!stillCurrent()) return;
    const totalUsage = hasUsage ? { ...usageTotals } : null;
    const renderedReplyLines = replyLines(finalReply);
    threads.patch(pendingMsg.id, m =>
      m.role === 'agent'
        ? {
            ...m,
            model: {
              service: finalProvider,
              provider: effectiveBrain.preset,
              modelName: finalModel,
              step: settledStep,
              status: 'ready',
              usage: totalUsage ?? undefined,
              latencyMs: totalLatency,
            },
            ...(reasoningParts.length ? { reasoning: reasoningParts.join('\n\n') } : {}),
            ...(ledger.length ? { toolCalls: [...ledger] } : {}),
            turn: {
              lines: renderedReplyLines.length
                ? renderedReplyLines
                : [[span(`${finalProvider} · 已完成工具协同调度。`, 'dim')]],
              ...(collectedCards.length ? { cards: collectedCards.slice(0, 3) } : {}),
              ...(collectedChips.length ? { chips: collectedChips.slice(0, 5) } : {}),
            },
          }
        : m,
    );
  } catch (error) {
    if ((error as Error)?.name === 'AbortError' || controller.signal.aborted) return;
    if (!stillCurrent()) return;
    const errMsg = (error as Error)?.message || '对话服务请求未完成。';
    threads.patch(pendingMsg.id, m =>
      m.role === 'agent'
        ? {
            ...m,
            model: {
              service: effectiveBrain.provider,
              provider: effectiveBrain.preset,
              modelName: effectiveBrain.model,
              step: settledStep,
              status: 'failed',
            },
            ...(ledger.length ? { toolCalls: [...ledger] } : {}),
            turn: {
              lines: [[span('本轮回复未能完成，', 'error'), span(errMsg)]],
              chips: [
                { label: '重试这一句', action: { type: 'say', text: rawText }, primary: true },
                { label: '检查服务配置', action: { type: 'open', room: 'services' } },
              ],
            },
          }
        : m,
    );
  } finally {
    params.finishCall(pendingMsg.id);
    params.clearControllerIfSame(controller);
  }
}
