'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useHostedSession } from '@/components/hosted/HostedSession';
import { useKnowledge } from '@/components/knowledge/KnowledgeProvider';
import { useWorkbenchModules } from '@/components/useWorkbenchModules';
import { WorkbenchNavProvider, type WorkbenchNav } from '@/components/workbench/nav-context';
import {
  switchTheme,
  ThemeProvider,
  useThemePreference,
  type Section,
} from '@/components/workbench/shell-kit';
import {
  attachmentsFromFiles,
  getStashedAttachmentFile,
  type EvixChatAttachment,
} from '@/lib/agent/chat-attachments';
import type { ResearchStageId } from '@/lib/agent/research-stages';
import type { DatasetValue } from '@/lib/canvas/execute';
import { createEditorContent, sectionProseText, type EditorContent } from '@/lib/editor-model';
import {
  runIdeAgentWorkflow,
  type IdeAgentInputFile,
  type IdeAgentStepTrace,
} from '@/lib/ide/ide-agent-runner';
import {
  buildCommandPaletteItems,
  type CommandPaletteItem,
} from '@/lib/ide/ide-commands';
import {
  applySingleFileChangeToSnapshot,
  projectToVirtualTree,
  renameVirtualFileNode,
  VIRTUAL_FILE_PATHS,
  type IdeProjectSnapshot,
  type VirtualFileKind,
  type VirtualFileNode,
  type WorkspaceChangeSet,
} from '@/lib/ide/project-fs';
import {
  closeTab,
  createInitialTabsState,
  focusGroup,
  openTab,
  pinTab,
  setTabAnchor,
  syncTabNames,
  toggleSplitPane,
  type IdeTabGroupId,
  type IdeTabsState,
} from '@/lib/ide/workspace-tabs';
import { MAIN_PAGE_LIMIT } from '@/lib/paper-layout';
import type { Questionnaire } from '@/lib/questionnaire';
import {
  BENCHMARK_DIMENSIONS,
  benchmarkReport,
  type BenchmarkDimension,
} from '@/lib/report-benchmark';
import { reportPart } from '@/lib/report-format';
import { verifyResearchQuality, type ResearchQuality } from '@/lib/research-quality';
import IdeActivityBar, { type LeftDockView } from './IdeActivityBar';
import IdeAgentPane, { type IdeChatMessage } from './IdeAgentPane';
import IdeCommandPalette from './IdeCommandPalette';
import IdeEditorCanvas from './IdeEditorCanvas';
import IdeExplorerPane from './IdeExplorerPane';
import IdeProblemsDrawer, { type IdeProblemItem } from './IdeProblemsDrawer';
import IdeStatusBar, { type IdeExportKind } from './IdeStatusBar';
import styles from './IdeWorkbench.module.css';

const DIFF_REVIEW_PATH = '__ide__/diff-review';
const SERVICES_PATH = '__ide__/services';
const PROJECTS_PATH = '__ide__/projects';

function readProjectIdFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('project');
    return id && /^[A-Za-z0-9_-]{1,128}$/u.test(id) ? id : null;
  } catch {
    return null;
  }
}

function estimateMainMetrics(report: EditorContent): { mainChars: number; estimatedPages: number } {
  let mainChars = 0;
  let exhibits = 0;
  let formulas = 0;
  let hasAbstract = false;
  let abstractChars = 0;
  for (const sec of report.report) {
    const part = reportPart(sec.title);
    if (part === 'appendix' || /^(?:s-appendix|appendix)/iu.test(sec.id)) continue;
    const text = sectionProseText(sec).replace(/\s+/gu, '');
    const chars = text.length;
    mainChars += chars;
    if (part === 'abstract') {
      hasAbstract = true;
      abstractChars += chars;
    }
    for (const block of sec.blocks ?? []) {
      if (block.kind === 'chart' || block.kind === 'table') exhibits += 1;
      if (block.kind === 'formula') formulas += 1;
    }
  }
  const frontMatter = 2;
  const abstractPages = hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0;
  const bodyChars = Math.max(0, mainChars - abstractChars);
  const flow = bodyChars / 1050 + exhibits * 0.32 + formulas * 0.1;
  const estimatedPages = mainChars === 0 ? 1 : Math.max(1, Math.ceil(frontMatter + abstractPages + flow));
  return { mainChars, estimatedPages };
}

function targetPathForDimension(dim: BenchmarkDimension): string {
  switch (dim) {
    case 'design':
      return VIRTUAL_FILE_PATHS.questionnaire;
    case 'data':
      return VIRTUAL_FILE_PATHS.dataset;
    case 'analysis':
      return VIRTUAL_FILE_PATHS.models;
    case 'actions':
      return VIRTUAL_FILE_PATHS.findings;
    case 'compliance':
      return VIRTUAL_FILE_PATHS.exportBundle;
    default:
      return VIRTUAL_FILE_PATHS.report;
  }
}

function targetAnchorForDimension(dim: BenchmarkDimension, report: EditorContent): string | undefined {
  if (dim === 'structure') return report.report[0]?.id;
  if (dim === 'figures') {
    return report.report.find(s => /数据|分析|实证/u.test(s.title))?.id ?? report.report[0]?.id;
  }
  return undefined;
}

export default function IdeWorkbenchShell() {
  const { session } = useHostedSession();
  const knowledge = useKnowledge();
  const theme = useThemePreference('light');
  const [projectId] = useState<string | null>(() => readProjectIdFromUrl());
  const [requestedStage, setRequestedStage] = useState<ResearchStageId | null>(null);
  const [stageVisit, setStageVisit] = useState(0);

  const {
    panels,
    reportSource,
    setLiveReport,
    applyCandidate,
  } = useWorkbenchModules(true, projectId, requestedStage, stageVisit);

  // Local synchronized dataset/design overrides when accepted via ChangeSet
  const [acceptedDataset, setAcceptedDataset] = useState<DatasetValue | null>(null);
  const [acceptedDesign, setAcceptedDesign] = useState<Questionnaire | null>(null);

  const report = useMemo(
    () => reportSource.report ?? createEditorContent(),
    [reportSource.report],
  );
  const design = reportSource.design ?? acceptedDesign;
  const dataset = reportSource.dataset ?? acceptedDataset;

  const [customNames, setCustomNames] = useState<Record<string, string>>({});
  const [leftDockOpen, setLeftDockOpen] = useState(true);
  const [leftDockView, setLeftDockView] = useState<LeftDockView>('agent');
  const [leftDockWidth, setLeftDockWidth] = useState(360);
  const [resizingDock, setResizingDock] = useState(false);
  const [dualDockOpen, setDualDockOpen] = useState(false);
  const [problemsOpen, setProblemsOpen] = useState(false);
  const [tabsState, setTabsState] = useState<IdeTabsState>(() => createInitialTabsState());

  // Command palette state
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteInitialQuery, setPaletteInitialQuery] = useState('');

  // Agent stream & staged ChangeSet state
  const [messages, setMessages] = useState<IdeChatMessage[]>([]);
  const [running, setRunning] = useState(false);
  const [liveStep, setLiveStep] = useState<IdeAgentStepTrace | null>(null);
  const [composerAttachments, setComposerAttachments] = useState<EvixChatAttachment[]>([]);
  const [stagedChange, setStagedChange] = useState<{
    messageId: string;
    changeSet: WorkspaceChangeSet;
    candidate: IdeProjectSnapshot;
    acceptedPaths: Set<string>;
    focusPath?: string;
  } | null>(null);

  const [integrityCheck, setIntegrityCheck] = useState<{
    quality: ResearchQuality;
    error: string | null;
  } | null>(null);
  const [exportingLabel, setExportingLabel] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const abortRunRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastText(null), 3600);
  }, []);

  const currentSnapshot = useMemo<IdeProjectSnapshot>(
    () => ({
      projectTitle: report.title || '未命名实证项目',
      report,
      design,
      dataset,
      customNames,
    }),
    [report, design, dataset, customNames],
  );

  const tree = useMemo(() => projectToVirtualTree(currentSnapshot), [currentSnapshot]);
  const nodeByPath = useMemo(() => new Map(tree.files.map(f => [f.path, f])), [tree.files]);

  // Verify SHA-256 research quality fingerprints asynchronously
  useEffect(() => {
    const quality = report.quality;
    if (!quality) return;
    let alive = true;
    void verifyResearchQuality(quality)
      .then(() => {
        if (alive) setIntegrityCheck({ quality, error: null });
      })
      .catch(err => {
        if (alive) {
          setIntegrityCheck({
            quality,
            error: err instanceof Error ? err.message : '分析结果指纹核验异常',
          });
        }
      });
    return () => {
      alive = false;
    };
  }, [report.quality]);

  const qualityIntegrityError =
    report.quality && integrityCheck?.quality === report.quality
      ? integrityCheck.error
      : null;

  // Benchmark & page metrics
  const benchmark = useMemo(() => benchmarkReport(report), [report]);
  const { mainChars, estimatedPages } = useMemo(() => estimateMainMetrics(report), [report]);

  const problems = useMemo<IdeProblemItem[]>(() => {
    const items: IdeProblemItem[] = [];
    if (qualityIntegrityError) {
      items.push({
        id: 'integrity-hash',
        severity: 'error',
        label: '统计结果校验指纹不一致',
        detail: qualityIntegrityError,
        dimensionLabel: '数据完整性',
        targetPath: VIRTUAL_FILE_PATHS.models,
      });
    }
    if (estimatedPages > MAIN_PAGE_LIMIT) {
      items.push({
        id: 'page-redline',
        severity: 'error',
        label: `正本卷超出 ${MAIN_PAGE_LIMIT} 页红线`,
        detail: `当前预估 ${estimatedPages} 页，请将详表与过程说明迁移至 appendices.doc 独立附录卷。`,
        dimensionLabel: '双卷页数',
        targetPath: VIRTUAL_FILE_PATHS.appendices,
      });
    }
    for (const check of benchmark.checks) {
      if (check.status !== 'fail' && check.status !== 'partial') continue;
      items.push({
        id: check.id,
        severity: check.status === 'fail' ? 'error' : 'warning',
        label: check.label,
        detail: check.detail,
        dimensionLabel: BENCHMARK_DIMENSIONS[check.dimension],
        targetPath: targetPathForDimension(check.dimension),
        targetAnchor: targetAnchorForDimension(check.dimension, report),
      });
    }
    return items;
  }, [benchmark.checks, qualityIntegrityError, estimatedPages, report]);

  const errorCount = problems.filter(p => p.severity === 'error').length;
  const warningCount = problems.filter(p => p.severity === 'warning').length;
  const passedChecks = benchmark.checks.filter(c => c.status === 'pass').length;
  const totalChecks = benchmark.checks.filter(c => c.status !== 'na').length;

  const openVirtualNode = useCallback(
    (
      node: VirtualFileNode,
      options?: { pin?: boolean; splitRight?: boolean; anchor?: string },
    ) => {
      if (node.kind === 'findings') {
        setRequestedStage('findings');
        setStageVisit(v => v + 1);
      } else if (node.kind === 'dataset') {
        setRequestedStage('quality');
        setStageVisit(v => v + 1);
      } else if (node.kind === 'models') {
        setRequestedStage('analysis');
        setStageVisit(v => v + 1);
      } else if (node.kind === 'report') {
        setRequestedStage('report');
        setStageVisit(v => v + 1);
      } else if (node.kind === 'slides') {
        setRequestedStage('export');
        setStageVisit(v => v + 1);
      }

      setTabsState(prev =>
        openTab(
          prev,
          {
            path: node.path,
            name: node.name,
            kind: node.kind,
            badge: node.badge,
            anchor: options?.anchor,
          },
          {
            pin: options?.pin,
            group: options?.splitRight ? 'secondary' : undefined,
          },
        ),
      );
    },
    [],
  );

  const openPath = useCallback(
    (path: string, options?: { pin?: boolean; splitRight?: boolean; anchor?: string }) => {
      const node = nodeByPath.get(path);
      if (node) {
        openVirtualNode(node, options);
      }
    },
    [nodeByPath, openVirtualNode],
  );

  const openSystemTab = useCallback((kind: 'services' | 'projects') => {
    setTabsState(prev =>
      openTab(
        prev,
        kind === 'services'
          ? { path: SERVICES_PATH, name: '算力与账号服务', kind: 'services' }
          : { path: PROJECTS_PATH, name: '云端项目管理', kind: 'projects' },
        { pin: true },
      ),
    );
  }, []);

  // Sync URL hash deep links (#services, #workspace, #research/<stage>, #editor, #analysis, etc.)
  useEffect(() => {
    const syncHash = () => {
      const hash = window.location.hash;
      if (!hash) return;
      if (hash === '#services') {
        openSystemTab('services');
        return;
      }
      if (hash === '#workspace' || hash.startsWith('#workspace/')) {
        openSystemTab('projects');
        return;
      }
      const routeMap: Record<string, string> = {
        '#editor': VIRTUAL_FILE_PATHS.report,
        '#analysis': VIRTUAL_FILE_PATHS.dataset,
        '#design': VIRTUAL_FILE_PATHS.questionnaire,
        '#sampling': VIRTUAL_FILE_PATHS.sampling,
        '#defense': VIRTUAL_FILE_PATHS.defense,
        '#preflight': VIRTUAL_FILE_PATHS.exportBundle,
        '#diagnose': VIRTUAL_FILE_PATHS.references,
        '#research/topic': VIRTUAL_FILE_PATHS.references,
        '#research/diagnosis': VIRTUAL_FILE_PATHS.references,
        '#research/literature': VIRTUAL_FILE_PATHS.references,
        '#research/questionnaire': VIRTUAL_FILE_PATHS.questionnaire,
        '#research/sampling': VIRTUAL_FILE_PATHS.sampling,
        '#research/quality': VIRTUAL_FILE_PATHS.dataset,
        '#research/analysis': VIRTUAL_FILE_PATHS.models,
        '#research/findings': VIRTUAL_FILE_PATHS.findings,
        '#research/report': VIRTUAL_FILE_PATHS.report,
        '#research/review': VIRTUAL_FILE_PATHS.exportBundle,
        '#research/export': VIRTUAL_FILE_PATHS.latex,
        '#research/defense': VIRTUAL_FILE_PATHS.defense,
      };
      const target = routeMap[hash];
      if (target) openPath(target, { pin: true });
    };
    syncHash();
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, [openPath, openSystemTab]);

  // Export actions (lazy-loaded on click!)
  const handleExport = useCallback(
    async (kind: IdeExportKind) => {
      if (exportingLabel) return;
      const labels: Record<IdeExportKind, string> = {
        'export-main-docx': 'Word 正本卷',
        'export-appendix-docx': '独立附录卷',
        'export-pptx': '路演演示稿',
        'export-latex': 'LaTeX 源码包',
        'export-bundle-zip': '第十七届双卷交付包',
        'export-backup-json': '工程备份',
      };
      setExportingLabel(labels[kind]);
      try {
        if (kind === 'export-backup-json') {
          const { downloadBlob, fileName } = await import('@/lib/editor-export');
          const blob = new Blob([JSON.stringify(report, null, 2)], {
            type: 'application/json;charset=utf-8',
          });
          downloadBlob(blob, `${fileName(report.title || '研究项目')}_备份.json`);
          showToast('已导出工程 JSON 备份。');
          return;
        }
        if (kind === 'export-main-docx' || kind === 'export-appendix-docx') {
          const { buildDualVolumeDocx, downloadBlob } = await import('@/lib/editor-export');
          const dual = await buildDualVolumeDocx(report, report);
          if (kind === 'export-main-docx') {
            downloadBlob(dual.mainDocx, dual.mainFilename);
            showToast(`已导出 ${dual.mainFilename}`);
          } else {
            downloadBlob(dual.appendixDocx, dual.appendixFilename);
            showToast(`已导出 ${dual.appendixFilename}`);
          }
          return;
        }
        if (kind === 'export-pptx') {
          const { buildPptx, downloadBlob, fileName } = await import('@/lib/editor-export');
          const pptx = await buildPptx(report);
          downloadBlob(pptx, `${fileName(report.title || '研究路演')}.pptx`);
          showToast('已导出路演演示文稿 (.pptx)。');
          return;
        }
        if (kind === 'export-latex') {
          const [{ generateLatexBody, latexCompileInput, previewLatexSource }, { default: JSZip }, { downloadBlob, fileName }] =
            await Promise.all([
              import('@/lib/latex-report'),
              import('jszip'),
              import('@/lib/editor-export'),
            ]);
          const withTex: EditorContent = report.latex
            ? report
            : { ...report, latex: { version: 1, body: generateLatexBody(report), reportHash: '0'.repeat(64) } };
          const compiled = previewLatexSource(latexCompileInput(withTex));
          const zip = new JSZip();
          const safe = fileName(report.title || '研究报告');
          zip.file(`${safe}.tex`, compiled.source);
          const blob = await zip.generateAsync({ type: 'blob' });
          downloadBlob(blob, `${safe}-LaTeX.zip`);
          showToast('已导出 LaTeX 源码压缩包 (.zip)。');
          return;
        }
        if (kind === 'export-bundle-zip') {
          const { downloadCompetitionSubmissionZip } = await import(
            '@/lib/competition-submission-bundle'
          );
          await downloadCompetitionSubmissionZip(report, { questionnaire: design });
          showToast('已打包下载第十七届双卷交付包 (.zip)。');
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : '导出未完成，请先在体检面板核对报告内容。');
      } finally {
        setExportingLabel(null);
      }
    },
    [exportingLabel, report, design, showToast],
  );

  // Command palette items & handler
  const paletteItems = useMemo(
    () => buildCommandPaletteItems(tree.files, report.report),
    [tree.files, report.report],
  );

  const focusAgentComposer = useCallback(() => {
    setLeftDockOpen(true);
    setLeftDockView('agent');
    window.requestAnimationFrame(() => {
      composerRef.current?.focus();
    });
  }, []);

  const handleSelectCommand = useCallback(
    (item: CommandPaletteItem) => {
      switch (item.action) {
        case 'open-file':
          if (item.path) openPath(item.path, { pin: true, anchor: item.anchor });
          break;
        case 'run-audit':
          setProblemsOpen(true);
          showToast(`体检完成：${passedChecks}/${totalChecks} 项通过，基准分 ${benchmark.score}/100。`);
          break;
        case 'toggle-split':
          setTabsState(prev => toggleSplitPane(prev));
          break;
        case 'toggle-dual-dock':
          setDualDockOpen(v => !v);
          break;
        case 'toggle-problems':
          setProblemsOpen(v => !v);
          break;
        case 'focus-agent':
          focusAgentComposer();
          break;
        case 'toggle-theme':
          // Fall back to direct saveTheme via button event isn't available from keyboard
          void import('@/components/workbench/shell-kit').then(m =>
            m.saveTheme(theme === 'dark' ? 'light' : 'dark'),
          );
          break;
        case 'open-projects':
          openSystemTab('projects');
          break;
        case 'open-services':
          openSystemTab('services');
          break;
        case 'export-main-docx':
        case 'export-appendix-docx':
        case 'export-pptx':
        case 'export-latex':
        case 'export-bundle-zip':
        case 'export-backup-json':
          void handleExport(item.action);
          break;
      }
    },
    [openPath, passedChecks, totalChecks, benchmark.score, showToast, focusAgentComposer, theme, openSystemTab, handleExport],
  );

  // Global VS Code keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();

      if (key === 'p') {
        event.preventDefault();
        setPaletteInitialQuery(event.shiftKey ? '>' : '');
        setPaletteOpen(true);
        return;
      }
      if (key === 'b' && !event.shiftKey) {
        event.preventDefault();
        setLeftDockOpen(v => !v);
        return;
      }
      if (key === 'l' && !event.shiftKey) {
        event.preventDefault();
        focusAgentComposer();
        return;
      }
      if (key === 'j' && !event.shiftKey) {
        event.preventDefault();
        setProblemsOpen(v => !v);
        return;
      }
      if (key === '\\') {
        event.preventDefault();
        setTabsState(prev => toggleSplitPane(prev));
        return;
      }
      if (key === 'w' && event.altKey) {
        event.preventDefault();
        setTabsState(prev => {
          const activeGroup = prev[prev.focusedGroup];
          return activeGroup.activePath ? closeTab(prev, activeGroup.activePath, prev.focusedGroup) : prev;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [focusAgentComposer]);

  // Left Dock resize drag
  const handleResizePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = leftDockWidth;
    setResizingDock(true);

    const onMove = (moveEvent: PointerEvent) => {
      const next = Math.max(280, Math.min(460, startWidth + (moveEvent.clientX - startX)));
      setLeftDockWidth(next);
    };
    const onUp = () => {
      setResizingDock(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Commit candidate snapshot to project
  const commitSnapshotToWorkspace = useCallback(
    (next: IdeProjectSnapshot) => {
      if (next.dataset !== dataset) {
        setAcceptedDataset(next.dataset);
      }
      if (next.design !== design) {
        setAcceptedDesign(next.design);
      }
      if (next.design && reportSource.report) {
        const applied = applyCandidate(
          {
            blueprint: {
              id: 'ide-sync',
              slug: 'ide-sync',
              domainLabel: '实证调研',
              title: next.report.title,
              shortTitle: next.report.title,
              subtitle: next.report.subtitle,
              region: '',
              groupConstruct: '',
              groupA: '',
              groupB: '',
              statusConstruct: '',
              statusCategories: ['', '', '', ''],
              scaleConstruct: '',
              dimensions: [
                { code: 'Q3', short: '', question: '' },
                { code: 'Q4', short: '', question: '' },
                { code: 'Q5', short: '', question: '' },
                { code: 'Q6', short: '', question: '' },
                { code: 'Q7', short: '', question: '' },
              ],
              mechanismConstruct: '',
              mechanismQuestion: '',
              overallSatConstruct: '',
              overallSatQuestion: '',
              conversionConstruct: '',
              conversionQuestion: '',
              tierConstruct: '',
              tierQuestion: '',
              tierChoices: ['', '', '', ''],
              keywords: [],
              context: '',
            },
            design: next.design,
            dataset: next.dataset,
            report: next.report,
          },
          reportSource,
        );
        if (applied === 'applied') {
          return;
        }
      }
      setLiveReport(next.report);
    },
    [applyCandidate, dataset, design, reportSource, setLiveReport],
  );

  const isSignedIn = Boolean(session?.authenticated);
  const csrfToken = session?.csrfToken ?? null;

  // Send message to autonomous Agent workflow
  const handleSendMessage = useCallback(
    async (prompt: string, attachments: readonly EvixChatAttachment[]) => {
      const userMsgId = `u-${Date.now().toString(36)}`;
      setMessages(prev => [
        ...prev,
        {
          id: userMsgId,
          role: 'user',
          text: prompt || `已附加 ${attachments.length} 个文件，请解析并生成工作区候选变更。`,
          attachments: [...attachments],
        },
      ]);

      // Read text of stashed local CSV/JSON files
      const inputFiles: IdeAgentInputFile[] = [];
      for (const att of attachments) {
        const file = getStashedAttachmentFile(att.id);
        if (file && /\.(?:csv|tsv|json|txt|md)$/iu.test(file.name)) {
          try {
            const text = await file.text();
            inputFiles.push({ name: file.name, text });
          } catch {
            /* Skip unreadable local file */
          }
        }
      }

      const ctl = new AbortController();
      abortRunRef.current = ctl;
      setRunning(true);
      setLiveStep({
        stepIndex: 1,
        totalSteps: 1,
        label: '正在分析研究指令与附件',
        detail: '准备执行计划',
        elapsedMs: 1,
        status: 'running',
      });

      try {
        const result = await runIdeAgentWorkflow({
          prompt,
          snapshot: currentSnapshot,
          files: inputFiles,
          projectId,
          canCallBackendPlan: Boolean(isSignedIn && projectId),
          csrfToken,
          onProgress: step => setLiveStep(step),
          signal: ctl.signal,
        });

        const assistantId = `a-${Date.now().toString(36)}`;
        setMessages(prev => [
          ...prev,
          {
            id: assistantId,
            role: 'assistant',
            text: result.assistantSummary,
            steps: result.steps,
            elapsedMs: result.elapsedMs,
            changeSet: result.changeSet,
            changeSetStatus: result.changeSet && result.changeSet.totalChanged > 0 ? 'pending' : undefined,
          },
        ]);

        if (result.candidate && result.changeSet && result.changeSet.totalChanged > 0) {
          setStagedChange({
            messageId: assistantId,
            changeSet: result.changeSet,
            candidate: result.candidate,
            acceptedPaths: new Set(),
            focusPath: result.changeSet.files[0]?.path,
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : '执行未完成，请核对输入文件或重试。';
        setMessages(prev => [
          ...prev,
          {
            id: `err-${Date.now().toString(36)}`,
            role: 'assistant',
            text: message,
          },
        ]);
      } finally {
        setRunning(false);
        setLiveStep(null);
        abortRunRef.current = null;
      }
    },
    [currentSnapshot, projectId, isSignedIn, csrfToken],
  );

  const handleUploadLocalFiles = useCallback(
    async (files: FileList) => {
      const added = await attachmentsFromFiles(files, '本地上传');
      if (!added.length) return;
      setComposerAttachments(prev => [...prev, ...added].slice(0, 12));
      focusAgentComposer();
      showToast(`已导入 ${added.length} 个文件至对话区，点击发送或输入 @全流程成稿 即可开始。`);
    },
    [focusAgentComposer, showToast],
  );

  const handleRenameFile = useCallback((node: VirtualFileNode, nextName: string) => {
    setCustomNames(prev => {
      const updated = renameVirtualFileNode(prev, node.path, nextName, node.name);
      setTabsState(tabPrev => syncTabNames(tabPrev, updated));
      return updated;
    });
  }, []);

  const handleAttachNodeToAgent = useCallback(
    (node: VirtualFileNode) => {
      setComposerAttachments(prev =>
        [
          ...prev,
          {
            id: `node-${node.path}-${Date.now().toString(36)}`,
            name: node.name,
            category: (node.kind === 'dataset' ? 'dataset' : 'document') as EvixChatAttachment['category'],
            mime: 'application/json',
            origin: node.folderLabel,
            artifactId: node.path,
            excerpt: node.description,
          },
        ].slice(0, 12),
      );
      focusAgentComposer();
    },
    [focusAgentComposer],
  );

  const handleReviewChangeSet = useCallback((messageId: string, focusPath?: string) => {
    setStagedChange(prev =>
      prev && prev.messageId === messageId ? { ...prev, focusPath: focusPath ?? prev.focusPath } : prev,
    );
    setTabsState(prev =>
      openTab(
        prev,
        {
          path: DIFF_REVIEW_PATH,
          name: '变更审阅 (Diff)',
          kind: 'diff-review',
        },
        { pin: true },
      ),
    );
  }, []);

  const handleAcceptAllChangeSet = useCallback(
    (messageId?: string) => {
      if (!stagedChange || (messageId && stagedChange.messageId !== messageId)) return;
      commitSnapshotToWorkspace(stagedChange.candidate);
      const targetMsgId = stagedChange.messageId;
      setMessages(prev =>
        prev.map(m => (m.id === targetMsgId ? { ...m, changeSetStatus: 'accepted' } : m)),
      );
      setStagedChange(null);
      setTabsState(prev => closeTab(prev, DIFF_REVIEW_PATH, 'primary'));
      showToast('已全部采纳变更并写入当前项目。');
    },
    [stagedChange, commitSnapshotToWorkspace, showToast],
  );

  const handleAcceptSingleDiff = useCallback(
    (kind: VirtualFileKind, path: string) => {
      if (!stagedChange) return;
      const merged = applySingleFileChangeToSnapshot(
        currentSnapshot,
        stagedChange.candidate,
        kind,
      );
      commitSnapshotToWorkspace(merged);
      const nextAccepted = new Set(stagedChange.acceptedPaths);
      nextAccepted.add(path);
      const allDone = stagedChange.changeSet.files.every(f => nextAccepted.has(f.path));
      if (allDone) {
        const targetMsgId = stagedChange.messageId;
        setMessages(prev =>
          prev.map(m => (m.id === targetMsgId ? { ...m, changeSetStatus: 'accepted' } : m)),
        );
        setStagedChange(null);
        setTabsState(prev => closeTab(prev, DIFF_REVIEW_PATH, 'primary'));
        showToast('全部候选文件均已采纳写入。');
      } else {
        setStagedChange({ ...stagedChange, acceptedPaths: nextAccepted });
        showToast('已采纳当前文件变更。');
      }
    },
    [stagedChange, currentSnapshot, commitSnapshotToWorkspace, showToast],
  );

  const handleDiscardDiff = useCallback(() => {
    if (!stagedChange) return;
    const targetMsgId = stagedChange.messageId;
    setMessages(prev =>
      prev.map(m => (m.id === targetMsgId ? { ...m, changeSetStatus: 'discarded' } : m)),
    );
    setStagedChange(null);
    setTabsState(prev => closeTab(prev, DIFF_REVIEW_PATH, 'primary'));
    showToast('已放弃本次候选变更，当前项目保持不变。');
  }, [stagedChange, showToast]);

  const modifiedPaths = useMemo(() => {
    const set = new Set<string>();
    if (stagedChange) {
      for (const f of stagedChange.changeSet.files) {
        if (!stagedChange.acceptedPaths.has(f.path)) set.add(f.path);
      }
    }
    return set;
  }, [stagedChange]);

  const activePrimaryPath = tabsState.primary.activePath;

  const navValue = useMemo<WorkbenchNav>(
    () => ({
      section: 'editor',
      openFromCanvas: (target: Section) => {
        const map: Partial<Record<Section, string>> = {
          editor: VIRTUAL_FILE_PATHS.report,
          analysis: VIRTUAL_FILE_PATHS.dataset,
          design: VIRTUAL_FILE_PATHS.questionnaire,
          sampling: VIRTUAL_FILE_PATHS.sampling,
          defense: VIRTUAL_FILE_PATHS.defense,
          preflight: VIRTUAL_FILE_PATHS.exportBundle,
          diagnose: VIRTUAL_FILE_PATHS.references,
        };
        const path = map[target];
        if (path) openPath(path, { pin: true });
      },
      showWorkbench: () => {
        openPath(VIRTUAL_FILE_PATHS.report, { pin: true });
      },
      canvasFocus: null,
    }),
    [openPath],
  );

  const reviewerName = session?.authenticated && session.user?.email
    ? session.user.email
    : '课题组本地成员';

  const handleToggleTheme = (event: ReactMouseEvent<HTMLButtonElement>) => {
    switchTheme(theme === 'dark' ? 'light' : 'dark', event);
  };

  return (
    <ThemeProvider value={theme}>
      <WorkbenchNavProvider value={navValue}>
        <div className={styles.ideRoot} data-theme={theme} data-testid="evix-research-ide">
          <div className={styles.ideMain}>
            <IdeActivityBar
              leftDockOpen={leftDockOpen}
              leftDockView={leftDockView}
              dualDockOpen={dualDockOpen}
              problemsOpen={problemsOpen}
              problemCount={errorCount}
              theme={theme}
              onSelectLeftView={view => {
                if (leftDockOpen && leftDockView === view) {
                  setLeftDockOpen(false);
                } else {
                  setLeftDockOpen(true);
                  setLeftDockView(view);
                }
              }}
              onOpenKnowledge={() => knowledge.openSearch()}
              onOpenAnalysis={() => openPath(VIRTUAL_FILE_PATHS.dataset, { pin: true })}
              onToggleProblems={() => setProblemsOpen(v => !v)}
              onToggleDualDock={() => setDualDockOpen(v => !v)}
              onToggleTheme={handleToggleTheme}
              onOpenServices={() => openSystemTab('services')}
            />

            {leftDockOpen && (
              <aside
                className={styles.leftDock}
                style={{ width: leftDockWidth }}
                aria-label={leftDockView === 'agent' ? '研究助手侧栏' : '项目资源管理器'}
              >
                {leftDockView === 'agent' ? (
                  <IdeAgentPane
                    projectTitle={tree.projectTitle}
                    messages={messages}
                    running={running}
                    liveStep={liveStep}
                    nodes={tree.files}
                    reportSections={report.report}
                    composerRef={composerRef}
                    attachments={composerAttachments}
                    onAttachmentsChange={setComposerAttachments}
                    onSendMessage={(p, atts) => {
                      void handleSendMessage(p, atts);
                    }}
                    onStopRun={() => abortRunRef.current?.abort()}
                    onNewThread={() => {
                      abortRunRef.current?.abort();
                      setMessages([]);
                      setStagedChange(null);
                    }}
                    onOpenProjects={() => openSystemTab('projects')}
                    onReviewChangeSet={handleReviewChangeSet}
                    onAcceptAllChangeSet={handleAcceptAllChangeSet}
                  />
                ) : (
                  <IdeExplorerPane
                    tree={tree}
                    activePath={activePrimaryPath}
                    modifiedPaths={modifiedPaths}
                    onOpenFile={openVirtualNode}
                    onRenameFile={handleRenameFile}
                    onAttachToAgent={handleAttachNodeToAgent}
                    onUploadLocalFiles={files => {
                      void handleUploadLocalFiles(files);
                    }}
                    onOpenProjects={() => openSystemTab('projects')}
                  />
                )}
                <div
                  className={`${styles.resizeHandle} ${resizingDock ? styles.resizeHandleActive : ''}`}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="拖动调整左侧栏宽度"
                  onPointerDown={handleResizePointerDown}
                />
              </aside>
            )}

            <main className={styles.centerColumn} aria-label="中央实证编辑画布">
              <IdeEditorCanvas
                tabsState={tabsState}
                panels={panels}
                report={report}
                design={design}
                projectId={projectId}
                reviewerName={reviewerName}
                currentSnapshot={currentSnapshot}
                pendingChangeSet={stagedChange?.changeSet ?? null}
                pendingCandidate={stagedChange?.candidate ?? null}
                diffFocusPath={stagedChange?.focusPath}
                acceptedDiffPaths={stagedChange?.acceptedPaths ?? new Set()}
                onSelectTab={(path, group: IdeTabGroupId) => {
                  setTabsState(prev => {
                    const target = prev[group];
                    return {
                      ...prev,
                      focusedGroup: group,
                      [group]: { ...target, activePath: path },
                    };
                  });
                }}
                onPinTab={(path, group) => setTabsState(prev => pinTab(prev, path, group))}
                onCloseTab={(path, group) => setTabsState(prev => closeTab(prev, path, group))}
                onFocusGroup={group => setTabsState(prev => focusGroup(prev, group))}
                onToggleSplit={() => setTabsState(prev => toggleSplitPane(prev))}
                onSelectAnchor={(path, anchor) => setTabsState(prev => setTabAnchor(prev, path, anchor))}
                onUpdateReport={setLiveReport}
                onFocusAgent={focusAgentComposer}
                onOpenQuickOpen={() => {
                  setPaletteInitialQuery('');
                  setPaletteOpen(true);
                }}
                onOpenCommandPalette={() => {
                  setPaletteInitialQuery('>');
                  setPaletteOpen(true);
                }}
                onDropLocalFiles={files => {
                  void handleUploadLocalFiles(files);
                }}
                onAcceptAllDiff={() => handleAcceptAllChangeSet()}
                onAcceptSingleDiff={handleAcceptSingleDiff}
                onDiscardDiff={handleDiscardDiff}
              />

              {problemsOpen && (
                <IdeProblemsDrawer
                  problems={problems}
                  onSelectProblem={problem => {
                    openPath(problem.targetPath, {
                      pin: true,
                      anchor: problem.targetAnchor,
                    });
                  }}
                  onClose={() => setProblemsOpen(false)}
                />
              )}
            </main>

            {dualDockOpen && (
              <aside className={styles.rightDock} aria-label="右侧项目文件树与章节大纲">
                <IdeExplorerPane
                  tree={tree}
                  activePath={activePrimaryPath}
                  modifiedPaths={modifiedPaths}
                  onOpenFile={openVirtualNode}
                  onRenameFile={handleRenameFile}
                  onAttachToAgent={handleAttachNodeToAgent}
                  onUploadLocalFiles={files => {
                    void handleUploadLocalFiles(files);
                  }}
                  onOpenProjects={() => openSystemTab('projects')}
                />
              </aside>
            )}
          </div>

          <IdeStatusBar
            isCloudSynced={Boolean(session?.authenticated && projectId)}
            errorCount={errorCount}
            warningCount={warningCount}
            passedChecks={passedChecks}
            totalChecks={totalChecks}
            juryScore={benchmark.score}
            mainChars={mainChars}
            estimatedPages={estimatedPages}
            pageLimit={MAIN_PAGE_LIMIT}
            exportingLabel={exportingLabel}
            onToggleProblems={() => setProblemsOpen(v => !v)}
            onOpenPreflight={() => openPath(VIRTUAL_FILE_PATHS.exportBundle, { pin: true })}
            onOpenServices={() => openSystemTab('services')}
            onExport={kind => {
              void handleExport(kind);
            }}
          />

          {paletteOpen && (
            <IdeCommandPalette
              key={paletteInitialQuery}
              initialQuery={paletteInitialQuery}
              items={paletteItems}
              onClose={() => setPaletteOpen(false)}
              onSelect={handleSelectCommand}
            />
          )}

          {toastText && (
            <div className={styles.toastBanner} role="status" aria-live="polite">
              {toastText}
            </div>
          )}
        </div>
      </WorkbenchNavProvider>
    </ThemeProvider>
  );
}
