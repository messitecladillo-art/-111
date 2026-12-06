'use client';

import dynamic from 'next/dynamic';
import { useState, type ComponentProps, type RefObject } from 'react';
import type { DocFormatMode, PaperAnnotation, PaperSelectionAction } from '@/components/editors/ReportPaper';
import type { EditorContent } from '@/lib/editor-model';
import type { InsertItem } from '@/lib/report-insert';
import { blueprintNode } from '@/lib/report-blueprint';
import { detectAiFlavor } from '@/lib/agent/interview-corpus-deai';
import { reportWorkState, type LiveWritingStatus, type ReportWorkState } from '@/lib/agent/report-work';
import type { PaperSectionDiff } from '@/lib/agent/paper-diff';
import type { FullReportGenerationResult, FullReportPack, ProjectResearchMode } from '@/lib/agent/full-report-pipeline';
import type { reportChanges } from '@/lib/agent/report-run';
import type { useLiveReportChoreography } from './useLiveReportChoreography';
import styles from './AgentShell.module.css';
import pStyles from './AgentPaperStage.module.css';

const AgentRunReview = dynamic(() => import('./AgentRunReview'), {
  ssr: false,
  loading: () => <p role="status">正在载入候选稿审阅台</p>,
});
const ReportPaper = dynamic(() => import('@/components/editors/ReportPaper'), {
  ssr: false,
  loading: () => <p role="status">正在展开报告成稿纸面</p>,
});
const ReportLiveTheater = dynamic(
  () => import('./ReportLiveTheater').then(m => m.ReportLiveTheater),
  { ssr: false },
);
const PaperToolbar = dynamic(
  () => import('./ReportWorkspace').then(m => m.PaperToolbar),
  { ssr: false, loading: () => <p role="status">正在准备成稿工具栏</p> },
);

type PaperToolbarProps = ComponentProps<typeof import('./ReportWorkspace').PaperToolbar>;
type ChoreoController = ReturnType<typeof useLiveReportChoreography>;

export type VisibleReportCandidateView = {
  runId: string;
  mode: ProjectResearchMode;
  before: EditorContent;
  preview: EditorContent;
  pack?: FullReportPack;
  result?: FullReportGenerationResult;
  pending: boolean;
  failed?: string;
  receipts: { id: string; nodeId: string; status: string }[];
};

const RECEIPT_STATUS_LABELS: Readonly<Record<string, string>> = {
  dispatched: '已发出 · 待核对',
  ready: '已返回',
  failed: '失败',
  unknown: '结果待核对',
  running: '处理中',
};

export type AgentPaperStageProps = {
  paperRef: RefObject<HTMLDivElement | null>;
  onPauseAutoFollow: () => void;
  paperContent: EditorContent;
  pickedSection: string | null;
  onPickSection: (sectionId: string) => void;
  onInsertIntoSection: (items: InsertItem[]) => void;
  onEditPaper: () => void;
  onStartFullReport: (topic?: string) => void;
  onInstantForge: (topic?: string) => void;
  visibleCandidate: VisibleReportCandidateView | null;
  candidateConflict: boolean;
  candidateChanges: ReturnType<typeof reportChanges>;
  lockedSectionIds: string[];
  onToggleSectionLock: (sectionId: string) => void;
  onCancelCandidate: () => void;
  onDiscardCandidate: () => void;
  onApplyCandidate: () => void;
  fullReportSummary: PaperToolbarProps['fullReportSummary'];
  onWriteAiAppendix: (lines: string[]) => void;
  onOpenPreflightPanel: () => void;
  versions: PaperToolbarProps['versions'];
  versionsDisabled: boolean;
  steeringControls: PaperToolbarProps['steeringControls'];
  reviewNotice: string;
  choreo: ChoreoController;
  liveWriting: LiveWritingStatus | null;
  onToggleAutoFollow: () => void;
  docFormat: DocFormatMode;
  onChangeDocFormat: (mode: DocFormatMode) => void;
  projectId: string | null;
  signedIn: boolean;
  workflowWorkState: ReportWorkState | null;
  paperSectionDiffs: PaperSectionDiff[];
  onApplyRevisionDiff: () => void;
  onKeepRevisionDiff: () => void;
  qaHighlightTerms: string[];
  annotations: PaperAnnotation[];
  onSelectionAction: (sel: PaperSelectionAction) => void;
  onHumanizeSection?: (sectionId: string, quote: string, hitLabels: string) => void;
  watermarkText: string | null;
};

function pickDeaiCandidate(
  sections: EditorContent['report'],
  pickedSection: string | null,
  dismissedKeys: readonly string[],
) {
  const ordered = pickedSection
    ? [
        ...sections.filter(s => s.id === pickedSection),
        ...sections.filter(s => s.id !== pickedSection),
      ]
    : sections;
  for (const sec of ordered) {
    const body = sec.body.trim();
    if (body.length < 24) continue;
    const key = `${sec.id}:${body.length}`;
    if (dismissedKeys.includes(key)) continue;
    const report = detectAiFlavor(body);
    if (report.score >= 18 && report.hits.length > 0) {
      const hitLabels = report.hits.slice(0, 3).map(h => `“${h.phrase}”`).join('、');
      const firstPhrase = report.hits[0].phrase;
      const idx = body.indexOf(firstPhrase);
      const quote = idx >= 0 ? body.slice(Math.max(0, idx - 12), Math.min(body.length, idx + 48)) : body.slice(0, 60);
      return { key, section: sec, report, hitLabels, quote };
    }
  }
  return null;
}

export default function AgentPaperStage({
  paperRef,
  onPauseAutoFollow,
  paperContent,
  pickedSection,
  onPickSection,
  onInsertIntoSection,
  onEditPaper,
  onStartFullReport,
  onInstantForge,
  visibleCandidate,
  candidateConflict,
  candidateChanges,
  lockedSectionIds,
  onToggleSectionLock,
  onCancelCandidate,
  onDiscardCandidate,
  onApplyCandidate,
  fullReportSummary,
  onWriteAiAppendix,
  onOpenPreflightPanel,
  versions,
  versionsDisabled,
  steeringControls,
  reviewNotice,
  choreo,
  liveWriting,
  onToggleAutoFollow,
  docFormat,
  onChangeDocFormat,
  projectId,
  signedIn,
  workflowWorkState,
  paperSectionDiffs,
  onApplyRevisionDiff,
  onKeepRevisionDiff,
  qaHighlightTerms,
  annotations,
  onSelectionAction,
  onHumanizeSection,
  watermarkText,
}: AgentPaperStageProps) {
  const [dismissedDeaiKeys, setDismissedDeaiKeys] = useState<string[]>([]);
  const deaiCandidate =
    visibleCandidate || liveWriting?.active || paperSectionDiffs.length > 0 || !onHumanizeSection
      ? null
      : pickDeaiCandidate(paperContent.report, pickedSection, dismissedDeaiKeys);

  return (
    <div
      ref={paperRef}
      className={styles.paperStage}
      role="region"
      aria-label="报告实时排版"
      onWheel={onPauseAutoFollow}
      onTouchMove={onPauseAutoFollow}
    >
      <PaperToolbar
        content={paperContent}
        section={paperContent.report.find(s => s.id === pickedSection) ?? null}
        results={paperContent.quality?.results ?? []}
        onInsert={onInsertIntoSection}
        onEdit={onEditPaper}
        onStartFullReport={onStartFullReport}
        onInstantForge={onInstantForge}
        previewOnly={!!visibleCandidate}
        candidateReady={!!visibleCandidate && !visibleCandidate.pending && !visibleCandidate.failed}
        onReviewCandidate={() => paperRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
        canWriteCandidateAppendix={!!visibleCandidate && !visibleCandidate.pending && !visibleCandidate.failed}
        onPlayChoreography={() => choreo.playFullTheaterShowcase(paperContent, visibleCandidate?.result?.revisions ?? [])}
        liveWriting={liveWriting}
        onToggleAutoFollow={onToggleAutoFollow}
        onJumpToSection={onPickSection}
        docFormat={docFormat}
        onChangeDocFormat={onChangeDocFormat}
        projectId={projectId}
        signedIn={signedIn}
        fullReportSummary={fullReportSummary}
        onWriteAiAppendix={onWriteAiAppendix}
        onOpenPreflightPanel={onOpenPreflightPanel}
        versions={versions}
        versionsDisabled={versionsDisabled}
        steeringControls={steeringControls}
      />
      {reviewNotice && <p className={styles.reviewNotice} role="status">{reviewNotice}</p>}
      {deaiCandidate && onHumanizeSection && (
        <aside className={pStyles.deaiNudge} data-testid="paper-deai-nudge" aria-label="实证学术语感提示">
          <div className={pStyles.deaiBody}>
            <span className={pStyles.deaiBadge}>
              <svg
                viewBox="0 0 16 16"
                width={13}
                height={13}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                focusable="false"
                aria-hidden="true"
              >
                <path
                  d="M8 1.75 13.5 8 8 14.25 2.5 8 8 1.75Z"
                  fill="currentColor"
                  fillOpacity="0.14"
                />
                <path d="M8 4.4v7.2M4.9 8h6.2" strokeOpacity="0.88" />
                <circle cx="8" cy="8" r="1.25" fill="currentColor" stroke="none" />
              </svg>
              <span>语感提示</span>
            </span>
            <span className={pStyles.deaiText}>
              《{deaiCandidate.section.title}》检出 {deaiCandidate.hitLabels} 等 {deaiCandidate.report.hits.length} 处套话痕迹
              <small>可按国奖实证语感重铸并锁死原统计数字</small>
            </span>
          </div>
          <div className={pStyles.deaiActions}>
            <button
              type="button"
              className={pStyles.deaiPrimary}
              onClick={() => {
                onPickSection(deaiCandidate.section.id);
                onHumanizeSection(deaiCandidate.section.id, deaiCandidate.quote, deaiCandidate.hitLabels);
              }}
            >
              一键锁数重铸本节
            </button>
            <button
              type="button"
              className={pStyles.deaiDismiss}
              onClick={() => setDismissedDeaiKeys(prev => [...prev, deaiCandidate.key])}
            >
              忽略
            </button>
          </div>
        </aside>
      )}
      {visibleCandidate && (
        <>
          <AgentRunReview
            quality={visibleCandidate.result?.quality}
            revisions={visibleCandidate.result?.revisions}
            summary={visibleCandidate.result?.summary}
            mode={visibleCandidate.mode}
            conflict={candidateConflict}
            pending={visibleCandidate.pending}
            failed={visibleCandidate.failed}
            changes={candidateChanges}
            lockedSectionIds={lockedSectionIds}
            before={visibleCandidate.before}
            preview={visibleCandidate.preview}
            onCancel={onCancelCandidate}
            onDiscard={onDiscardCandidate}
            onSelectSection={onPickSection}
            onToggleSectionLock={onToggleSectionLock}
            onApply={onApplyCandidate}
          />
          <details className={styles.receipts}>
            <summary>本轮调用记录 · {visibleCandidate.receipts.length} 条</summary>
            <a href={`/api/agent/report-runs/${visibleCandidate.runId}`} target="_blank" rel="noreferrer">核对运行回执 ↗</a>
            <p>“已发出”表示等待回执核对。取消或断流不会自动撤销已发出的服务商调用。</p>
            <ul>
              {visibleCandidate.receipts.map(receipt => (
                <li key={receipt.id}>
                  <a href={`/api/agent/report-sections/${encodeURIComponent(receipt.id)}`} target="_blank" rel="noreferrer">
                    {blueprintNode(receipt.nodeId)?.title ?? receipt.nodeId} ↗
                  </a>
                  <span>{RECEIPT_STATUS_LABELS[receipt.status] ?? '待核对'}</span>
                </li>
              ))}
            </ul>
          </details>
        </>
      )}
      <ReportLiveTheater
        paperRef={paperRef}
        robotRole={choreo.robotRole}
        robotStatusText={choreo.robotStatusText}
        robotVisible={choreo.robotVisible}
        forgePod={choreo.forgePod}
        beams={choreo.beams}
      />
      <ReportPaper
        content={paperContent}
        activeSectionId={pickedSection}
        onPick={onPickSection}
        label="报告实时排版"
        writingActive={!!liveWriting?.active || !!choreo.typingState || !!choreo.reviewState || !!workflowWorkState}
        workState={reportWorkState(liveWriting) ?? workflowWorkState ?? choreo.workState ?? null}
        typingState={choreo.typingState}
        reviewState={choreo.reviewState}
        formatScanSectionId={choreo.formatScanSectionId}
        activeCatalogKey={choreo.activeTargetKey}
        onCatalogHover={(attr, id) => choreo.triggerXrefSynapse(attr, id, false)}
        onCatalogClick={(attr, id) => choreo.triggerXrefSynapse(attr, id, true)}
        docFormat={docFormat}
        sectionDiffs={paperSectionDiffs}
        onToggleDiffLock={visibleCandidate ? onToggleSectionLock : undefined}
        onApplyRevisionDiff={onApplyRevisionDiff}
        onKeepRevisionDiff={onKeepRevisionDiff}
        highlightTerms={qaHighlightTerms}
        annotations={annotations}
        onSelectionAction={onSelectionAction}
        watermarkText={watermarkText}
      />
    </div>
  );
}
