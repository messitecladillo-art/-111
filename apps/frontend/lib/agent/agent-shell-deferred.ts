import type { AutonomousRunView } from './autonomous-agent.ts';
import type { BrainStatus, CustomBrainOverride } from './brain-client.ts';
import type { ChatLine } from './chat.ts';
import { AGENT_HANDOFF_KEY, parseHandoffPayload } from './dock.ts';
import type { FullReportPack } from './full-report-pipeline.ts';
import { canPublishStudioResult, type StudioPublicationIdentity, type WorkspaceIdentity } from './integration-safety.ts';
import type { ReportRunSource } from './report-run.ts';
import type { AgentAction, AgentTurn, Mark, Span } from './router.ts';
import {
  decomposeShellTopicAsync,
  inferSiliconTemplate,
  seedTopicBlueprint,
  type SiliconTemplateKey,
} from './studios-topic-seed.ts';
import type { RecordThread } from './transcript-export.ts';
import type { EditorContent } from '../editor-model.ts';
import { newQuestionnaire, type Questionnaire } from '../questionnaire.ts';
import { matchBlueprintNode } from '../report-blueprint.ts';

export const AGENT_HANDOFF_STORAGE_KEY = AGENT_HANDOFF_KEY;

const span = (text: string, mark?: Mark): Span => (mark ? { text, mark } : { text });

type AutonomousAgentModule = typeof import('./autonomous-agent.ts');
let autonomousAgentPromise: Promise<AutonomousAgentModule> | null = null;
export function loadAutonomousAgentModule(): Promise<AutonomousAgentModule> {
  if (!autonomousAgentPromise) {
    autonomousAgentPromise = import('./autonomous-agent.ts').catch(err => {
      autonomousAgentPromise = null;
      throw err;
    });
  }
  return autonomousAgentPromise;
}

type ShellChatExecutorsModule = typeof import('./shell-chat-executors.ts');
let shellChatExecutorsPromise: Promise<ShellChatExecutorsModule> | null = null;
export function loadShellChatExecutorsModule(): Promise<ShellChatExecutorsModule> {
  if (!shellChatExecutorsPromise) {
    shellChatExecutorsPromise = import('./shell-chat-executors.ts').catch(err => {
      shellChatExecutorsPromise = null;
      throw err;
    });
  }
  return shellChatExecutorsPromise;
}

type TranscriptExportModule = typeof import('./transcript-export.ts');
let transcriptExportPromise: Promise<TranscriptExportModule> | null = null;
export function loadTranscriptExportModule(): Promise<TranscriptExportModule> {
  if (!transcriptExportPromise) {
    transcriptExportPromise = import('./transcript-export.ts').catch(err => {
      transcriptExportPromise = null;
      throw err;
    });
  }
  return transcriptExportPromise;
}

export async function readBrainStatusDeferred(): Promise<BrainStatus> {
  return (await loadShellChatExecutorsModule()).readBrainStatusOnce();
}

export async function executeLocalQuestionnaireDraftDeferred(
  ...args: Parameters<ShellChatExecutorsModule['executeLocalQuestionnaireDraft']>
): Promise<void> {
  return (await loadShellChatExecutorsModule()).executeLocalQuestionnaireDraft(...args);
}

export type ExecuteBrainConversationParams = Parameters<
  ShellChatExecutorsModule['executeBrainConversationTurn']
>[0];

export async function executeBrainConversationDeferred(
  params: ExecuteBrainConversationParams,
): Promise<void> {
  const mod = await loadShellChatExecutorsModule();
  await mod.executeBrainConversationTurn(params);
}

export function consumeAgentHandoffRaw(raw: string | null, now = Date.now()): string | null {
  return parseHandoffPayload(raw, now);
}

export function buildGuestDraftGateTurn(brief: string, provider: string, model: string): AgentTurn {
  return {
    lines: [[span('起草本地研究问卷前，请先核对以下安排。', 'dim')]],
    cards: [
      {
        kind: 'confirm',
        title: `起草本地研究问卷 · ${brief.slice(0, 30)}`,
        lines: [
          [span('本次围绕“'), span(brief.slice(0, 140)), span('”梳理研究目标与测量维度。', 'dim')],
          [
            span('确认后将由当前连接的“'),
            span(`${provider} · ${model}`, 'strong'),
            span('”生成含甄别题、人口学变量与测量量表的结构化题库，并直接写入右侧“问卷设计”本地草稿。'),
          ],
        ],
        confirm: {
          label: '确认生成本地问卷',
          action: { type: 'draftLocalQuestionnaire', brief },
          primary: true,
        },
        cancel: '暂不生成',
      },
    ],
  };
}

export function inferTheaterSiliconTemplate(hint: string): SiliconTemplateKey {
  return inferSiliconTemplate(hint);
}

export async function resolveTheaterTopicDesignDeferred(
  rawTopic: string,
): Promise<{ topic: string; design: Questionnaire } | null> {
  const trimmed = rawTopic.trim();
  if (!trimmed) return null;
  const [{ buildDemoQuestionnaire }, bp] = await Promise.all([
    import('./demo-study.ts'),
    decomposeShellTopicAsync(trimmed),
  ]);
  return { topic: trimmed, design: buildDemoQuestionnaire(bp) };
}

export type ApplyReportCandidateFn = (
  pack: FullReportPack,
  expected: ReportRunSource,
) => 'applied' | 'conflict' | 'storage_failed';

export async function commitAutonomousRunDeferred(params: {
  run: AutonomousRunView;
  expected: ReportRunSource;
  blankReport: EditorContent;
  applyCandidate: ApplyReportCandidateFn;
}): Promise<{
  applied: boolean;
  notice?: string;
  agentTurn?: AgentTurn;
}> {
  const { run, expected, blankReport, applyCandidate } = params;
  const {
    buildAlignedDatasetValue,
    hydrateAutonomousRunToQuality,
    hasReviewedAutonomousCandidate,
    autonomousReviewLabel,
  } = await loadAutonomousAgentModule();
  const mergedQuality = await hydrateAutonomousRunToQuality(run, expected.report?.quality);
  const alignedDataset = buildAlignedDatasetValue(run, expected.dataset ?? null);
  const baseReport = expected.report ?? blankReport;
  const nextReport: EditorContent = {
    ...baseReport,
    title:
      baseReport.title.trim() && baseReport.title !== blankReport.title
        ? baseReport.title
        : run.datasetSummary.title,
    quality: mergedQuality,
  };
  const nextDesign = expected.design ?? newQuestionnaire();
  const blueprint = await decomposeShellTopicAsync(
    nextReport.title || run.datasetSummary.title,
    nextDesign,
  );
  const outcome = applyCandidate(
    {
      design: nextDesign,
      dataset: alignedDataset,
      report: nextReport,
      blueprint,
    },
    expected,
  );
  if (outcome !== 'applied') return { applied: false };
  const reviewed = await hasReviewedAutonomousCandidate(run);
  const label = autonomousReviewLabel(run, reviewed);
  const notice = `已同步 ${run.registeredResults.length} 项统计结果。${label}（有效样本 ${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount}）。`;
  const agentTurn: AgentTurn = {
    lines: [
      [
        span(
          `已完成深度分析，并同步 ${run.registeredResults.length} 项统计结果（有效样本 ${run.datasetSummary.cleanedRowCount}/${run.datasetSummary.rawRowCount}）。`,
          'gold',
        ),
      ],
      [span(label)],
      ...(reviewed ? [[span(run.motherInsight.headline)]] : []),
    ],
    chips: [
      {
        label: '一键按分析结果起草报告',
        action: { type: 'generateFullReport', topic: nextReport.title },
        primary: true,
      },
    ],
  };
  return { applied: true, notice, agentTurn };
}

export function verifyStudioPublicationCurrent(
  expected: StudioPublicationIdentity,
  latestIdentity: StudioPublicationIdentity,
  workspaceIdentity: WorkspaceIdentity,
  latestSourceKey: string,
): boolean {
  return canPublishStudioResult(expected, {
    ...latestIdentity,
    ...workspaceIdentity,
    sourceKey: latestSourceKey,
  });
}

export function commitStudioReportDeferred(params: {
  isCurrent: boolean;
  hasSettledCandidate: boolean;
  nextContent: EditorContent;
  message: string;
  nextDesign?: Questionnaire | null;
  reportSource: ReportRunSource;
  applyCandidate: ApplyReportCandidateFn;
}):
  | { status: 'stale'; notice: string }
  | { status: 'candidate'; notice: string }
  | { status: 'applied'; notice: string; agentTurn: AgentTurn }
  | { status: 'busy'; notice: string } {
  const {
    isCurrent,
    hasSettledCandidate,
    nextContent,
    message,
    nextDesign,
    reportSource,
    applyCandidate,
  } = params;
  if (!isCurrent) {
    return {
      status: 'stale',
      notice: '原稿、候选稿或所在项目已变化，请根据当前材料重新生成这项成果。',
    };
  }
  if (hasSettledCandidate) {
    return {
      status: 'candidate',
      notice: `${message}（已同步至当前候选稿预览，采纳后永久落盘）`,
    };
  }
  const resolvedDesign = nextDesign ?? reportSource.design ?? newQuestionnaire();
  const outcome = applyCandidate(
    {
      design: resolvedDesign,
      dataset: reportSource.dataset ?? null,
      report: nextContent,
      blueprint: seedTopicBlueprint(
        nextContent.title || resolvedDesign.title || '专题实证调研',
        resolvedDesign,
      ),
    },
    reportSource,
  );
  if (outcome === 'applied') {
    return {
      status: 'applied',
      notice: message,
      agentTurn: { lines: [[span(message, 'dim')]] },
    };
  }
  return {
    status: 'busy',
    notice: '工作区资料正在同步中，请稍候片刻重试写入。',
  };
}

export function buildStudioSvgArtifactFile(params: {
  isCurrent: boolean;
  title: string;
  svg: string;
}): { file: File; cleanName: string } | null {
  if (!params.isCurrent) return null;
  const cleanName =
    params.title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 60) || 'evix-studio-asset';
  const file = new File(
    [new Blob([params.svg], { type: 'image/svg+xml;charset=utf-8' })],
    `${cleanName}.svg`,
    { type: 'image/svg+xml' },
  );
  return { file, cleanName };
}

export function resolveSectionInsertNodeId(sectionTitle: string): string {
  return matchBlueprintNode(sectionTitle)?.id ?? '';
}

export function downloadMarkdownText(name: string, text: string): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportConversationMarkdownDownload(
  thread: RecordThread,
  now = Date.now(),
): Promise<{ fileName: string; markdown: string }> {
  const { conversationMarkdown, recordName } = await loadTranscriptExportModule();
  const fileName = recordName(thread, now);
  const markdown = conversationMarkdown(thread, now);
  downloadMarkdownText(fileName, markdown);
  return { fileName, markdown };
}

export type { CustomBrainOverride, ChatLine, AgentAction };
