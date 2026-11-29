'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import type { AiBlindComplianceLedger } from '@/lib/blind-and-ai-compliance-ledger';
import type { CitationProvenanceLedger } from '@/lib/citation-provenance-ledger';
import type { CrossChapterConsistencyLedger } from '@/lib/cross-chapter-consistency-ledger';
import type { EditorContent } from '@/lib/editor-model';
import type { FdrAndTriangulationPreflightAudit } from '@/lib/fdr-and-triangulation-weaver';
import type { PageBudgetAndDensityPlan } from '@/lib/page-budget-and-density-planner';
import { useHostedSession } from '../hosted/HostedSession';
import { useThemePreference, ThemeToggle } from '../workbench/shell-kit';
import { normalizeIdentityTerms, type PreflightReport } from '../../lib/submission-preflight-schema';
import { preflightFormat, uploadTemporaryPreflight, validatePreflightFile } from '../../lib/preflight-upload';
import styles from './SubmissionPreflight.module.css';

type BlindComplianceLedgerModule = typeof import('@/lib/blind-and-ai-compliance-ledger');
type FdrTriangulationModule = typeof import('@/lib/fdr-and-triangulation-weaver');
type CrossChapterConsistencyModule = typeof import('@/lib/cross-chapter-consistency-ledger');
type PageBudgetPlannerModule = typeof import('@/lib/page-budget-and-density-planner');
type CitationProvenanceModule = typeof import('@/lib/citation-provenance-ledger');

let cachedPreflightLedgerPromise: Promise<BlindComplianceLedgerModule | null> | null = null;
function loadPreflightComplianceLedger(): Promise<BlindComplianceLedgerModule | null> {
  if (!cachedPreflightLedgerPromise) {
    cachedPreflightLedgerPromise = import('@/lib/blind-and-ai-compliance-ledger').catch(() => null);
  }
  return cachedPreflightLedgerPromise;
}

let cachedPreflightFdrTriPromise: Promise<FdrTriangulationModule | null> | null = null;
function loadPreflightFdrTriangulation(): Promise<FdrTriangulationModule | null> {
  if (!cachedPreflightFdrTriPromise) {
    cachedPreflightFdrTriPromise = import('@/lib/fdr-and-triangulation-weaver').catch(() => null);
  }
  return cachedPreflightFdrTriPromise;
}

let cachedPreflightConsistencyPromise: Promise<CrossChapterConsistencyModule | null> | null = null;
function loadPreflightConsistencyLedger(): Promise<CrossChapterConsistencyModule | null> {
  if (!cachedPreflightConsistencyPromise) {
    cachedPreflightConsistencyPromise = import('@/lib/cross-chapter-consistency-ledger').catch(
      () => null,
    );
  }
  return cachedPreflightConsistencyPromise;
}

let cachedPreflightPageBudgetPromise: Promise<PageBudgetPlannerModule | null> | null = null;
function loadPreflightPageBudgetPlanner(): Promise<PageBudgetPlannerModule | null> {
  if (!cachedPreflightPageBudgetPromise) {
    cachedPreflightPageBudgetPromise = import('@/lib/page-budget-and-density-planner').catch(
      () => null,
    );
  }
  return cachedPreflightPageBudgetPromise;
}

let cachedPreflightCitationPromise: Promise<CitationProvenanceModule | null> | null = null;
function loadPreflightCitationProvenance(): Promise<CitationProvenanceModule | null> {
  if (!cachedPreflightCitationPromise) {
    cachedPreflightCitationPromise = import('@/lib/citation-provenance-ledger').catch(
      () => null,
    );
  }
  return cachedPreflightCitationPromise;
}

const STATIC_SIX_PILLAR_PREVIEW: ReadonlyArray<{
  id: string;
  label: string;
  estimatedPagesText: string;
  sharePctText: string;
  goldenRangeText: string;
  statusLabel: string;
}> = [
  {
    id: 'front_and_abstract',
    label: '01 前置封面目录、摘要与参考文献',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '4%–18%（约 3–8 页）',
    statusLabel: '待载入核验',
  },
  {
    id: 'intro_and_literature',
    label: '02 绪论背景与文献综述',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '<= 16%（精炼切题不堆砌背景）',
    statusLabel: '待载入核验',
  },
  {
    id: 'design_and_sampling',
    label: '03 调查方案设计与抽样实施',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '5%–18%（抽样框与分配清晰）',
    statusLabel: '待载入核验',
  },
  {
    id: 'qc_and_measurement',
    label: '04 数据清洗质控与信效度检验',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '6%–22%（四阶清洗与效度扎实）',
    statusLabel: '待载入核验',
  },
  {
    id: 'empirical_and_diagnosis',
    label: '05 实证建模、异质性分群与问题诊断',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '>= 42%（国一核心实证黄金重心）',
    statusLabel: '待载入核验',
  },
  {
    id: 'action_and_conclusion',
    label: '06 四要素对策矩阵、试点评估与研究结论',
    estimatedPagesText: '—',
    sharePctText: '—',
    goldenRangeText: '6%–24%（四要素对策闭环）',
    statusLabel: '待载入核验',
  },
];

const STATIC_FIVE_STAGE_PREVIEW: ReadonlyArray<{
  id: string;
  stageLabel: string;
  toolBoundary: string;
  humanVerificationDuty: string;
  complianceStatus: string;
}> = [
  {
    id: 'topic_and_literature',
    stageLabel: '（1）选题界定与文献脉络梳理',
    toolBoundary: '仅限公开学术文献检索线索汇总与结构化笔记归纳，不直接生成未核实引文',
    humanVerificationDuty: '团队逐篇核对原始期刊与统计公报出处，确认顺序编码序号与正文引用一一对应',
    complianceStatus: '合规受控',
  },
  {
    id: 'instrument_and_operationalization',
    stageLabel: '（2）问卷设计与量表构念操作化',
    toolBoundary: '辅助检查题干双管提问、引导性措辞及跳答条件完备性，量表构念由研究团队独立定义',
    humanVerificationDuty: "开展小样本预调查实测 Cronbach's α 与题项区分度，人工审定 9 列变量编码簿",
    complianceStatus: '合规受控',
  },
  {
    id: 'sampling_and_field_collection',
    stageLabel: '（3）实地抽样与原始数据采集',
    toolBoundary: '智能辅助工具零介入答卷填报；仅用于整理抽样框分配表格式与清洗规则脚本结构',
    humanVerificationDuty: '强制声明 100% 由真实受访者独立作答回收，执行时长、注意力题、直线作答与游程四阶清洗',
    complianceStatus: '合规受控',
  },
  {
    id: 'statistical_modeling_and_verification',
    stageLabel: '（4）统计建模与参数自由度核验',
    toolBoundary: '辅助检查分析脚本语法与前提检验清单，全部参数估计由确定性统计计算引擎独立输出',
    humanVerificationDuty: '双人交叉复核全部样本分母、检验统计量、自由度、p 值与 95% 置信区间',
    complianceStatus: '合规受控',
  },
  {
    id: 'prose_polishing_and_exhibit_typesetting',
    stageLabel: '（5）正文学术润色与三线表排版',
    toolBoundary: '辅助排查语病错字、规范化三线表边框格式及压缩路演口播字数配速',
    humanVerificationDuty: '人工审校横截面非强因果措辞、清零 12 维双盲身份线索并确认正本控制在 65 页内',
    complianceStatus: '合规受控',
  },
];

export const EDITION17_MAIN_PAGE_LIMIT = 65;

export type DualVolumeCheckState = 'ready' | 'attention' | 'pending';

export type Edition17DualVolumeCheckItem = {
  id:
    | 'main_page_cap'
    | 'appendix_separate_volume'
    | 'roadshow_ten_slides'
    | 'blind_review_zero_leak';
  title: string;
  state: DualVolumeCheckState;
  badgeLabel: string;
  ruleSummary: string;
  matchedFileName: string | null;
};

export type Edition17DualVolumePreflightInput = {
  name: string;
  format: 'docx' | 'pptx' | 'pdf';
  bytes: number;
  checked: boolean;
  errorCount: number;
};

export type Edition17DualVolumePreflightSummary = {
  mainPageLimit: number;
  hasMainVolume: boolean;
  hasAppendixVolume: boolean;
  hasRoadshowDeck: boolean;
  dualVolumeSeparated: boolean;
  items: Edition17DualVolumeCheckItem[];
};

const APPENDIX_FILENAME_RE = /附录|附件|可复现|编码簿|清洗台账|appendix|codebook|supplement/iu;

/**
 * 核对第十七届全国大学生市场调查与分析大赛“正本 <= 65 页 + 独立附录单独成册 + 10 页路演答辩稿 + 双盲零泄露”提交前对照状态。
 */
export function evaluateEdition17DualVolumePreflightRows(
  files: readonly Edition17DualVolumePreflightInput[],
): Edition17DualVolumePreflightSummary {
  const docFiles = files.filter((f) => f.format === 'docx' || f.format === 'pdf');
  const appendixDoc = docFiles.find((f) => APPENDIX_FILENAME_RE.test(f.name)) ?? null;
  const mainDoc = docFiles.find((f) => !APPENDIX_FILENAME_RE.test(f.name)) ?? null;
  const roadshowDoc = files.find((f) => f.format === 'pptx') ?? null;

  const totalErrors = files.reduce((acc, f) => acc + f.errorCount, 0);
  const allChecked = files.length > 0 && files.every((f) => f.checked);

  const mainState: DualVolumeCheckState = !mainDoc
    ? 'pending'
    : mainDoc.errorCount > 0
      ? 'attention'
      : mainDoc.checked
        ? 'ready'
        : 'pending';

  const appendixState: DualVolumeCheckState =
    mainDoc && appendixDoc
      ? appendixDoc.errorCount > 0
        ? 'attention'
        : 'ready'
      : appendixDoc
        ? 'pending'
        : 'pending';

  const roadshowState: DualVolumeCheckState = !roadshowDoc
    ? 'pending'
    : roadshowDoc.errorCount > 0
      ? 'attention'
      : roadshowDoc.checked
        ? 'ready'
        : 'pending';

  const blindState: DualVolumeCheckState =
    totalErrors > 0 ? 'attention' : allChecked ? 'ready' : 'pending';

  const items: Edition17DualVolumeCheckItem[] = [
    {
      id: 'main_page_cap',
      title: `参赛报告正本卷（严格 <= ${EDITION17_MAIN_PAGE_LIMIT} 页）`,
      state: mainState,
      badgeLabel:
        mainState === 'ready'
          ? '初检通过'
          : mainState === 'attention'
            ? '需清理残留'
            : mainDoc
              ? '待点检核验'
              : '待拖入正本',
      ruleSummary: mainDoc
        ? `已关联正本“${mainDoc.name}”。请确认含封面、摘要、目录、正文与参考文献总页数不超过 ${EDITION17_MAIN_PAGE_LIMIT} 页（A4 纵向，小四宋体 1.25 倍行距）。`
        : `标题页、摘要页、目录页、正文与参考文献均计入正本页数，总页数不得超过 ${EDITION17_MAIN_PAGE_LIMIT} 页。`,
      matchedFileName: mainDoc?.name ?? null,
    },
    {
      id: 'appendix_separate_volume',
      title: '独立附录与可复现材料卷（单独成册提交）',
      state: appendixState,
      badgeLabel:
        appendixState === 'ready'
          ? '双卷已分离'
          : appendixState === 'attention'
            ? '附录需脱敏'
            : appendixDoc
              ? '待配齐正本'
              : '待拆出附录卷',
      ruleSummary:
        mainDoc && appendixDoc
          ? `已识别正附双卷独立文件（附录卷“${appendixDoc.name}”），单独计页不挤占正本 ${EDITION17_MAIN_PAGE_LIMIT} 页上限。`
          : '完整调查问卷题本、变量编码簿、四阶数据清洗台账与智能辅助透明披露须独立成册提交，严禁混排挤占正本页数预算。',
      matchedFileName: appendixDoc?.name ?? null,
    },
    {
      id: 'roadshow_ten_slides',
      title: '总决赛 10 页路演答辩演示稿',
      state: roadshowState,
      badgeLabel:
        roadshowState === 'ready'
          ? '初检通过'
          : roadshowState === 'attention'
            ? '备注需清理'
            : roadshowDoc
              ? '待点检核验'
              : '可选核验',
      ruleSummary: roadshowDoc
        ? `已关联演示稿“${roadshowDoc.name}”，重点核查母版作者属性、隐藏幻灯片及演讲者防守备注中的身份残留。`
        : '建议采用 10 页结论先行结构，拖入演示文稿可一并核查隐藏页、批注及演讲者备注中的敏感署名。',
      matchedFileName: roadshowDoc?.name ?? null,
    },
    {
      id: 'blind_review_zero_leak',
      title: '双盲评审全套文稿零身份泄露核验',
      state: blindState,
      badgeLabel:
        blindState === 'ready'
          ? '零报错通过'
          : blindState === 'attention'
            ? `发现 ${totalErrors} 处需处理`
            : '待完成体检',
      ruleSummary:
        blindState === 'attention'
          ? `当前已检文件共定位到 ${totalErrors} 处高风险身份或属性残留，请在导出终稿前逐一定位清除。`
          : '正本卷、独立附录卷与路演稿的文档元数据、页眉页脚及截图水印均须隐去院校、院系、指导教师与团队成员姓名。',
      matchedFileName: null,
    },
  ];

  return {
    mainPageLimit: EDITION17_MAIN_PAGE_LIMIT,
    hasMainVolume: Boolean(mainDoc),
    hasAppendixVolume: Boolean(appendixDoc),
    hasRoadshowDeck: Boolean(roadshowDoc),
    dualVolumeSeparated: Boolean(mainDoc && appendixDoc),
    items,
  };
}

type FileRow = { id: string; file: File; phase: string; running?: boolean; report?: PreflightReport; error?: string; settingsKey?: string };
const phaseLabels: Record<string, string> = { idle: '待检查', fingerprint: '计算文件指纹', preflight: '核对文件结构', decompress: '读取文件部件', parse: '解析文件内容', inspect: '检查身份与编辑残留', request: '上传并检查', receipt: '接收检查回执', verify: '核对文件与清理回执', cancelled: '已取消', done: '检查完成', failed: '检查未完成' };
function saveReport(report: PreflightReport) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = '提交前检查记录.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function localCheck(file: File, terms: string[], signal: AbortSignal, phase: (value: string) => void): Promise<PreflightReport> {
  return new Promise((resolve, reject) => {
    let worker: Worker | null = null; let settled = false;
    const finish = (result?: PreflightReport, error?: Error) => {
      if (settled) return; settled = true; clearTimeout(timeout); signal.removeEventListener('abort', cancelled); worker?.terminate();
      if (error) reject(error); else resolve(result!);
    };
    const cancelled = () => finish(undefined, new DOMException('已取消本次检查。', 'AbortError'));
    const timeout = setTimeout(() => finish(undefined, Error('本地读取超过 30 秒，请拆分文件或进行完整检查。')), 30_000);
    signal.addEventListener('abort', cancelled, { once: true });
    if (signal.aborted) { cancelled(); return; }
    phase('fingerprint');
    void file.arrayBuffer().then(buffer => {
      if (settled) return;
      try {
        worker = new Worker(new URL('../../lib/submission-preflight.worker.ts', import.meta.url), { type: 'module' });
        const id = crypto.randomUUID();
        worker.onmessage = event => {
          const value = event.data;
          if (settled || value?.id !== id) return;
          if (typeof value.phase === 'string') phase(value.phase);
          else if (value.result) finish(value.result as PreflightReport);
          else if (value.error) finish(undefined, Error(typeof value.error === 'string' ? value.error : '文件结构无法读取。'));
        };
        worker.onerror = () => finish(undefined, Error('本地检查未完成，请重新检查此文件。'));
        worker.postMessage({ id, buffer, name: file.name, terms }, [buffer]);
      } catch (error) { finish(undefined, error instanceof Error ? error : Error('无法启动本地检查。')); }
    }).catch(error => finish(undefined, error instanceof Error ? error : Error('无法读取所选文件。')));
  });
}
export default function SubmissionPreflight({
  standalone = false,
  content = null,
  onUpdateReport,
}: {
  standalone?: boolean;
  content?: EditorContent | null;
  onUpdateReport?: (next: EditorContent, message?: string) => void;
}) {
  const auth = useHostedSession(), theme = useThemePreference();
  const [rows, setRows] = useState<FileRow[]>([]), [selected, setSelected] = useState<string | null>(null);
  const [termsInput, setTermsInput] = useState(''), [notice, setNotice] = useState(''), [dragOver, setDragOver] = useState(false);
  const [confirmation, setConfirmation] = useState<string | null>(null), [filter, setFilter] = useState<'all' | 'error' | 'warning'>('all');
  const [ledgerMod, setLedgerMod] = useState<BlindComplianceLedgerModule | null>(null);
  const [fdrTriMod, setFdrTriMod] = useState<FdrTriangulationModule | null>(null);
  const [consistencyMod, setConsistencyMod] = useState<CrossChapterConsistencyModule | null>(null);
  const [pageBudgetMod, setPageBudgetMod] = useState<PageBudgetPlannerModule | null>(null);
  const [citationMod, setCitationMod] = useState<CitationProvenanceModule | null>(null);
  const [complianceNotice, setComplianceNotice] = useState('');
  const [consistencyNotice, setConsistencyNotice] = useState('');
  const [pageBudgetNotice, setPageBudgetNotice] = useState('');
  const [citationNotice, setCitationNotice] = useState('');
  const controllers = useRef(new Map<string, AbortController>()), generations = useRef(new Map<string, string>()), fileInput = useRef<HTMLInputElement>(null), dialog = useRef<HTMLDialogElement>(null), dialogReturn = useRef<HTMLElement | null>(null);
  const parsedTerms = useMemo(() => {
    try {
      return { terms: normalizeIdentityTerms(termsInput.split(/[\n,，;；]/u)), error: '' };
    } catch (error) {
      return {
        terms: [] as string[],
        error: error instanceof Error ? error.message : '身份词配置无法读取。',
      };
    }
  }, [termsInput]);
  const terms = parsedTerms.terms, termsError = parsedTerms.error;
  const settingsKey = JSON.stringify(terms);
  const termsTooLong = !!termsError || terms.length > 128 || terms.some(term => term.length > 64) || new TextEncoder().encode(settingsKey).byteLength > 4096;
  const row = rows.find(value => value.id === selected) || rows[0], report = row?.report;
  const stale = !!report && (row?.settingsKey !== settingsKey || termsTooLong);
  const busy = !!row?.running;
  const dualVolumeSummary = evaluateEdition17DualVolumePreflightRows(
    rows.map((item) => ({
      name: item.file.name,
      format: preflightFormat(item.file.name),
      bytes: item.file.size,
      checked: Boolean(item.report) && item.settingsKey === settingsKey && !termsTooLong,
      errorCount: item.report?.findings.filter((f) => f.level === 'error').length ?? 0,
    })),
  );
  const standaloneScanCorpus = useMemo(
    () =>
      rows
        .map((item) =>
          [
            item.file.name,
            ...(item.report?.findings ?? []).map(
              (f) => `${f.message} ${f.location} ${f.field ?? ''}`,
            ),
          ].join('\n'),
        )
        .join('\n'),
    [rows],
  );
  const complianceLedger = useMemo<AiBlindComplianceLedger | null>(() => {
    if (!ledgerMod) return null;
    return ledgerMod.buildBlindAndAiComplianceLedger(
      content ?? standaloneScanCorpus,
      null,
      { identityTerms: terms },
    );
  }, [ledgerMod, content, standaloneScanCorpus, terms]);
  const fdrTriangulationAudit = useMemo<FdrAndTriangulationPreflightAudit | null>(() => {
    if (!fdrTriMod) return null;
    return fdrTriMod.auditFdrAndTriangulationReadiness(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
    );
  }, [fdrTriMod, content, standaloneScanCorpus]);
  const consistencyLedger = useMemo<CrossChapterConsistencyLedger | null>(() => {
    if (!consistencyMod) return null;
    return consistencyMod.buildCrossChapterConsistencyLedger(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  }, [consistencyMod, content, standaloneScanCorpus, terms]);
  const pageBudgetPlan = useMemo<PageBudgetAndDensityPlan | null>(() => {
    if (!pageBudgetMod) return null;
    return pageBudgetMod.buildPageBudgetAndDensityPlan(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  }, [pageBudgetMod, content, standaloneScanCorpus, terms]);
  const citationLedger = useMemo<CitationProvenanceLedger | null>(() => {
    if (!citationMod) return null;
    return citationMod.buildCitationProvenanceLedger(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  }, [citationMod, content, standaloneScanCorpus, terms]);
  useEffect(() => {
    let cancelled = false;
    void loadPreflightComplianceLedger().then((mod) => {
      if (!cancelled && mod) {
        setLedgerMod(() => mod);
      }
    });
    void loadPreflightFdrTriangulation().then((mod) => {
      if (!cancelled && mod) {
        setFdrTriMod(() => mod);
      }
    });
    void loadPreflightConsistencyLedger().then((mod) => {
      if (!cancelled && mod) {
        setConsistencyMod(() => mod);
      }
    });
    void loadPreflightPageBudgetPlanner().then((mod) => {
      if (!cancelled && mod) {
        setPageBudgetMod(() => mod);
      }
    });
    void loadPreflightCitationProvenance().then((mod) => {
      if (!cancelled && mod) {
        setCitationMod(() => mod);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    const current = controllers.current, tokens = generations.current;
    return () => { for (const controller of current.values()) controller.abort(); current.clear(); tokens.clear(); };
  }, [auth.identityEpoch]);
  useEffect(() => {
    if (!confirmation || !dialog.current) return;
    const element = dialog.current, previous = dialogReturn.current;
    element.showModal();
    return () => { element.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, [confirmation]);
  const resolveLedgerNow = async (): Promise<AiBlindComplianceLedger | null> => {
    if (complianceLedger) return complianceLedger;
    const mod = await loadPreflightComplianceLedger();
    if (!mod) return null;
    setLedgerMod(() => mod);
    return mod.buildBlindAndAiComplianceLedger(content ?? standaloneScanCorpus, null, {
      identityTerms: terms,
    });
  };
  const copyComplianceMarkdown = async () => {
    const current = await resolveLedgerNow();
    if (!current) {
      setComplianceNotice('披露台账模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setComplianceNotice(`已复制《${current.ledgerFileName}》全文，可直接粘贴至独立附录卷。`);
      } else {
        setComplianceNotice(
          `当前环境暂不支持直接写入剪贴板，请点击“下载披露台账 .md”保存《${current.ledgerFileName}》。`,
        );
      }
    } catch {
      setComplianceNotice(
        `当前环境暂不支持直接写入剪贴板，请点击“下载披露台账 .md”保存《${current.ledgerFileName}》。`,
      );
    }
  };
  const downloadComplianceMarkdown = async () => {
    const current = await resolveLedgerNow();
    if (!current) {
      setComplianceNotice('披露台账模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setComplianceNotice('当前环境不支持直接下载文件，请点击“复制披露台账 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.ledgerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setComplianceNotice(`已下载《${current.ledgerFileName}》，可随独立附录卷一并归档提交。`);
  };
  const resolveConsistencyNow = async (): Promise<CrossChapterConsistencyLedger | null> => {
    if (consistencyLedger) return consistencyLedger;
    const mod = await loadPreflightConsistencyLedger();
    if (!mod) return null;
    setConsistencyMod(() => mod);
    return mod.buildCrossChapterConsistencyLedger(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  };
  const copyConsistencyMarkdown = async () => {
    const current = await resolveConsistencyNow();
    if (!current) {
      setConsistencyNotice('跨章一致性对账模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setConsistencyNotice(`已复制《${current.ledgerFileName}》全文。`);
      } else {
        setConsistencyNotice(
          `当前环境暂不支持直接写入剪贴板，请点击“下载一致性对账单 .md”保存《${current.ledgerFileName}》。`,
        );
      }
    } catch {
      setConsistencyNotice(
        `当前环境暂不支持直接写入剪贴板，请点击“下载一致性对账单 .md”保存《${current.ledgerFileName}》。`,
      );
    }
  };
  const downloadConsistencyMarkdown = async () => {
    const current = await resolveConsistencyNow();
    if (!current) {
      setConsistencyNotice('跨章一致性对账模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setConsistencyNotice('当前环境不支持直接下载文件，请点击“复制一致性对账单 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.ledgerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setConsistencyNotice(`已下载《${current.ledgerFileName}》，可随独立附录卷一并归档提交。`);
  };
  const resolvePageBudgetNow = async (): Promise<PageBudgetAndDensityPlan | null> => {
    if (pageBudgetPlan) return pageBudgetPlan;
    const mod = await loadPreflightPageBudgetPlanner();
    if (!mod) return null;
    setPageBudgetMod(() => mod);
    return mod.buildPageBudgetAndDensityPlan(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  };
  const copyPageBudgetMarkdown = async () => {
    const current = await resolvePageBudgetNow();
    if (!current) {
      setPageBudgetNotice('篇幅精算模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setPageBudgetNotice(`已复制《${current.plannerFileName}》全文。`);
      } else {
        setPageBudgetNotice(
          `当前环境暂不支持直接写入剪贴板，请点击“下载篇幅精算单 .md”保存《${current.plannerFileName}》。`,
        );
      }
    } catch {
      setPageBudgetNotice(
        `当前环境暂不支持直接写入剪贴板，请点击“下载篇幅精算单 .md”保存《${current.plannerFileName}》。`,
      );
    }
  };
  const downloadPageBudgetMarkdown = async () => {
    const current = await resolvePageBudgetNow();
    if (!current) {
      setPageBudgetNotice('篇幅精算模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setPageBudgetNotice('当前环境不支持直接下载文件，请点击“复制篇幅精算单 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.plannerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setPageBudgetNotice(`已下载《${current.plannerFileName}》，可随独立附录卷一并归档提交。`);
  };
  const writePageBudgetAppendix = async () => {
    if (!content || !onUpdateReport) return;
    const mod = pageBudgetMod ?? (await loadPreflightPageBudgetPlanner());
    if (!mod) {
      setPageBudgetNotice('篇幅精算模块暂未就绪，请稍后重试。');
      return;
    }
    if (!pageBudgetMod) setPageBudgetMod(() => mod);
    const nextContent = mod.upsertPageBudgetDensityAppendix(content, null, {
      identityTerms: terms,
    });
    onUpdateReport(nextContent, '已生成并更新《附录 正本篇幅配比与图表密度核验台账》。');
    setPageBudgetNotice('已将《附录 正本篇幅配比与图表密度核验台账》写入独立附录卷。');
  };
  const resolveCitationNow = async (): Promise<CitationProvenanceLedger | null> => {
    if (citationLedger) return citationLedger;
    const mod = await loadPreflightCitationProvenance();
    if (!mod) return null;
    setCitationMod(() => mod);
    return mod.buildCitationProvenanceLedger(
      content ?? (standaloneScanCorpus.trim() ? standaloneScanCorpus : null),
      null,
      { identityTerms: terms },
    );
  };
  const copyCitationMarkdown = async () => {
    const current = await resolveCitationNow();
    if (!current) {
      setCitationNotice('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(current.markdown);
        setCitationNotice(`已复制《${current.ledgerFileName}》全文。`);
      } else {
        setCitationNotice(
          `当前环境暂不支持直接写入剪贴板，请点击“下载引文溯源台账 .md”保存《${current.ledgerFileName}》。`,
        );
      }
    } catch {
      setCitationNotice(
        `当前环境暂不支持直接写入剪贴板，请点击“下载引文溯源台账 .md”保存《${current.ledgerFileName}》。`,
      );
    }
  };
  const downloadCitationMarkdown = async () => {
    const current = await resolveCitationNow();
    if (!current) {
      setCitationNotice('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    if (
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function' ||
      typeof document === 'undefined' ||
      typeof document.createElement !== 'function'
    ) {
      setCitationNotice('当前环境不支持直接下载文件，请点击“复制引文溯源台账 .md”复制全文。');
      return;
    }
    const url = URL.createObjectURL(
      new Blob([current.markdown], { type: 'text/markdown;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = current.ledgerFileName;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCitationNotice(`已下载《${current.ledgerFileName}》，可随独立附录卷一并归档提交。`);
  };
  const handleReorderReferences = async () => {
    if (!content || !onUpdateReport) {
      setCitationNotice('当前为独立文件预检模式，进入研究工作台绑定草稿后可一键重排参考文献。');
      return;
    }
    const mod = citationMod ?? (await loadPreflightCitationProvenance());
    if (!mod) {
      setCitationNotice('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    if (!citationMod) setCitationMod(() => mod);
    const nextContent = mod.reorderReferencesByFirstAppearance(content);
    onUpdateReport(nextContent, '已按正文首次引用顺序一键重排参考文献著录表。');
    setCitationNotice('已按正文首次引用顺序一键重排参考文献著录表。');
  };
  const writeCitationAppendix = async () => {
    if (!content || !onUpdateReport) return;
    const mod = citationMod ?? (await loadPreflightCitationProvenance());
    if (!mod) {
      setCitationNotice('引文溯源核验模块暂未就绪，请稍后重试。');
      return;
    }
    if (!citationMod) setCitationMod(() => mod);
    const nextContent = mod.upsertCitationProvenanceAppendix(content, null, {
      identityTerms: terms,
    });
    onUpdateReport(nextContent, '已生成并更新《附录 参考文献著录规范与引文溯源核验台账》。');
    setCitationNotice('已将《附录 参考文献著录规范与引文溯源核验台账》写入独立附录卷。');
  };
  const pillarRows = pageBudgetPlan
    ? pageBudgetPlan.pillars.map((pillar) => ({
        id: pillar.id,
        label: `${String(pillar.index).padStart(2, '0')} ${pillar.label}`,
        estimatedPagesText: `${pillar.estimatedPages.toFixed(1)} 页`,
        sharePctText: `${pillar.sharePct.toFixed(1)}%`,
        goldenRangeText: pillar.goldenRangeText,
        statusLabel: pillar.statusLabel,
      }))
    : STATIC_SIX_PILLAR_PREVIEW;
  const boundaryRows = complianceLedger
    ? complianceLedger.fiveStageBoundaryRows.map((stage) => ({
        id: stage.id,
        stageLabel: `（${stage.stageNumber}）${stage.stageLabel}`,
        toolBoundary: stage.toolBoundary,
        humanVerificationDuty: stage.humanVerificationDuty,
        complianceStatus: stage.complianceStatus,
      }))
    : STATIC_FIVE_STAGE_PREVIEW;
  const update = (id: string, patch: Partial<FileRow>) => setRows(current => current.map(value => value.id === id ? { ...value, ...patch } : value));
  const cancel = (id: string) => {
    generations.current.delete(id); controllers.current.get(id)?.abort(); controllers.current.delete(id);
    update(id, { phase: 'cancelled', running: false }); setConfirmation(null);
  };
  const addFiles = (list: FileList | File[]) => {
    if (auth.loading) { setNotice('正在核对登录状态，请稍后选择文件。'); return; }
    const added: FileRow[] = []; const problems: string[] = []; let bytes = rows.reduce((sum, value) => sum + value.file.size, 0);
    for (const file of Array.from(list)) {
      try { validatePreflightFile(file); } catch (error) { problems.push(error instanceof Error ? error.message : '无法选择文件。'); continue; }
      if (rows.length + added.length >= 5 || bytes + file.size > 50 * 1024 * 1024) { problems.push('每批最多 5 个文件，总计 50 MB。'); break; }
      if (rows.some(value => value.file.name === file.name && value.file.size === file.size && value.file.lastModified === file.lastModified) || added.some(value => value.file.name === file.name && value.file.size === file.size && value.file.lastModified === file.lastModified)) { problems.push('相同文件已在列表中。'); continue; }
      bytes += file.size; added.push({ id: crypto.randomUUID(), file, phase: 'idle' });
    }
    setRows(current => [...current, ...added]); if (added.length) { setSelected(added[0].id); setFilter('all'); }
    setNotice([...new Set(problems)].join(' '));
  };
  const run = async (target: FileRow, scope: 'local' | 'server') => {
    if (termsTooLong) { setNotice('最多 128 个身份词，每词 64 字符，配置总计 4 KB。'); return; }
    if (controllers.current.size >= 2 && !controllers.current.has(target.id)) { setNotice('已有两个文件正在检查，请完成或取消后继续。'); return; }
    cancel(target.id);
    const controller = new AbortController(), token = crypto.randomUUID(), inputTerms = [...terms], key = settingsKey;
    generations.current.set(target.id, token); controllers.current.set(target.id, controller);
    update(target.id, { phase: 'fingerprint', running: true, error: undefined, report: undefined, settingsKey: key }); setNotice(''); setFilter('all');
    const current = () => generations.current.get(target.id) === token && !controller.signal.aborted;
    const phase = (value: string) => { if (current()) update(target.id, { phase: value }); };
    let timedOut = false;
    const timeout = scope === 'server' ? setTimeout(() => { timedOut = true; controller.abort(); }, 75_000) : null;
    try {
      const result = scope === 'local' ? await localCheck(target.file, inputTerms, controller.signal, phase) :
        await uploadTemporaryPreflight(target.file, inputTerms, auth.session?.csrfToken || '', controller.signal, phase);
      if (current()) update(target.id, { report: result, phase: 'done', settingsKey: key });
    } catch (error) {
      if (generations.current.get(target.id) === token) update(target.id, { phase: timedOut ? 'failed' : controller.signal.aborted ? 'cancelled' : 'failed', error: timedOut ? '检查等待超时，请稍后手动重试。' : controller.signal.aborted ? undefined : error instanceof Error ? error.message : '检查未完成，请重试。' });
    } finally {
      if (timeout) clearTimeout(timeout);
      if (generations.current.get(target.id) === token) { controllers.current.delete(target.id); generations.current.delete(target.id); update(target.id, { running: false }); }
    }
  };
  const remove = (target: FileRow) => { cancel(target.id); setRows(value => value.filter(item => item.id !== target.id)); if (selected === target.id) setSelected(null); };
  const drop = (event: DragEvent) => { event.preventDefault(); setDragOver(false); if (event.dataTransfer.files.length) addFiles(event.dataTransfer.files); };
  const issueCount = report?.findings.length || 0;
  const errorCount = report?.findings.filter(item => item.level === 'error').length || 0;
  const warningCount = report?.findings.filter(item => item.level === 'warning').length || 0;
  const manualCount = report?.coverage.filter(item => item.status !== 'checked').length || 0;
  return <div className={styles.root + (standalone ? ' ' + styles.standalone : '')} data-theme={theme}>
    {standalone && <a className="skip-link" href="#preflight-main">跳到主要内容</a>}
    {standalone && <header className={styles.siteNav}><Link className={styles.brand} href="/">证见 <span>EVI-X</span></Link><nav aria-label="页面导航"><Link href="/workspace">研究工作台 ↗</Link><ThemeToggle theme={theme}/></nav></header>}
    {standalone && <div className={styles.intro}><div><p className={styles.eyebrow}>提交准备 · 文稿体检</p><h1>提交前体检<span>。</span></h1><p className={styles.subtitle}>检查作者信息、批注、隐藏页与身份残留，核对第十七届正本 65 页与独立附录分卷规范。</p></div><div className={styles.introTag}><span aria-hidden="true">↗</span> 本地检查 · 免费使用</div></div>}
    <div className={styles.layout}>
      <aside className={styles.inputs}>
        <section className={styles.card}><div className={styles.cardHeading}><h2>待提交文件</h2><span>{rows.length} / 5</span></div>
          <div className={styles.drop + (dragOver ? ' ' + styles.dropActive : '')} onDragOver={event => { event.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={drop}>
            <div className={styles.fileIcon} aria-hidden="true">↥</div><strong>拖入正本卷、独立附录卷或路演稿</strong><span>支持报告文稿、演示文稿与版式文档 · 单份上限 20 MB</span>
            <button type="button" className={styles.primary} disabled={auth.loading} onClick={() => fileInput.current?.click()}>选择文件</button>
            <input ref={fileInput} type="file" multiple accept=".docx,.pptx,.pdf" disabled={auth.loading} aria-label="选择待检查文件" className={styles.hiddenInput} onChange={event => { if (event.target.files) addFiles(event.target.files); event.target.value = ''; }}/>
            {auth.loading && <span role="status">正在核对登录状态…</span>}
          </div>
          {notice && <p className={styles.error} role="alert">{notice}</p>}
          <div className={styles.fileList}>{rows.map(item => <div className={styles.fileItem + (item.id === row?.id ? ' ' + styles.selected : '')} key={item.id}>
            <button type="button" className={styles.fileSelect} aria-pressed={item.id === row?.id} onClick={() => { setSelected(item.id); setFilter('all'); }}><span className={styles.fileType}>{preflightFormat(item.file.name).toUpperCase()}</span><span><strong title={item.file.name}>{item.file.name}</strong><small>{(item.file.size / 1024).toFixed(1)} KB · {phaseLabels[item.phase] || '正在检查'}</small></span></button>
            <button type="button" aria-label={'移除 ' + item.file.name} className={styles.remove} onClick={() => remove(item)}>×</button>
          </div>)}</div>
        </section>
        <section className={styles.card}><div className={styles.cardHeading}><h2>身份词检查</h2><span>可选</span></div><label className={styles.label} htmlFor="preflight-terms">学校、成员、教师或团队名称</label>
          <textarea id="preflight-terms" aria-label="学校、成员、教师或团队名称" value={termsInput} rows={3} maxLength={9000} placeholder={'每行一个，例如\n学校全称、指导教师姓名'} onChange={event => { setTermsInput(event.target.value); setConfirmation(null); }}/>
          {termsError && <p className={styles.error} role="alert">{termsError}</p>}
          <div className={styles.termTools}><span className={termsTooLong ? styles.error : ''}>{terms.length} / 128 个词{termsTooLong ? ' · 超过配置上限' : ''}</span><button type="button" onClick={() => setTermsInput(value => [value, '证见', 'EVI-X', '獬见'].filter(Boolean).join('\n'))}>加入工具品牌词</button></div>
        </section>
        <section className={styles.card} aria-label="第十七届正本65页与独立附录单独成册合规对照卡">
          <div className={styles.cardHeading}>
            <h2>第十七届双卷成册对照</h2>
            <span>{dualVolumeSummary.dualVolumeSeparated ? '正附双卷已就位' : `正本 <= ${dualVolumeSummary.mainPageLimit} 页`}</span>
          </div>
          {dualVolumeSummary.items.map((item) => (
            <div className={styles.coverageItem} key={item.id}>
              <span
                className={
                  item.state === 'ready'
                    ? styles.checked
                    : item.state === 'attention'
                      ? styles.errorBadge
                      : styles.manual
                }
              >
                {item.badgeLabel}
              </span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.ruleSummary}</p>
              </div>
            </div>
          ))}
        </section>
        <details className={styles.localNote}><summary>本地与完整检查</summary><p>本地检查在当前浏览器完成。完整检查由你确认后临时上传，回执包含文件清理记录。</p></details>
      </aside>
      <main id="preflight-main" className={styles.results} tabIndex={-1}>
        {!row ? <section className={styles.empty}><div className={styles.emptyOrbit} aria-hidden="true"><span>文</span><span>页</span><span>注</span><i>检</i></div><h2>提交之前，检查一遍。</h2><p>支持同时拖入参赛调查报告正本卷（不超过 65 页）、独立附录卷与 10 页路演答辩稿开展盲审体检。</p><div className={styles.emptyChecks}><span>作者与修改者</span><span>批注与修订</span><span>隐藏页与备注</span><span>正本 65 页与附录分卷</span></div></section> :
          <><section className={styles.resultHeader}><div><p className={styles.eyebrow}>{preflightFormat(row.file.name).toUpperCase()} · {(row.file.size / 1024).toFixed(1)} KB</p><h2>{row.file.name}</h2></div><div className={styles.actions}>
            {busy ? <button className={styles.secondary} type="button" onClick={() => cancel(row.id)}>取消检查</button> : <button className={styles.primary} type="button" disabled={termsTooLong} onClick={() => void run(row, 'local')}>本地检查</button>}
            <button className={styles.secondary} type="button" disabled={busy || termsTooLong} onClick={event => { dialogReturn.current = event.currentTarget; setConfirmation(row.id); }}>完整文件检查</button>
          </div></section>
          {busy && <div className={styles.running} role="status"><span className={styles.activity} aria-hidden="true"/>{phaseLabels[row.phase] || '正在检查文件'}</div>}
          {row.error && <div className={styles.failure} role="alert"><strong>检查未完成</strong><p>{row.error}</p><button type="button" onClick={() => void run(row, 'local')}>重新本地检查 ↗</button></div>}
          {row.phase === 'cancelled' && !row.report && <p className={styles.softStatus} role="status">已取消本次检查。文件保留，可重新开始。</p>}
          {stale && <p className={styles.stale} role="status">身份词已修改。请重新检查，以生成当前配置的记录。</p>}
          {report && <div className={styles.report + (stale ? ' ' + styles.staleReport : '')}>
            <section className={styles.summary}><div><span className={styles.summaryIcon} aria-hidden="true">{report.status === 'incomplete' ? '…' : issueCount ? '!' : '✓'}</span><div><p className={styles.eyebrow}>{report.scope === 'local-initial' ? '本地初检' : '完整文件检查'}</p><h3>{report.status === 'incomplete' ? '有待完成的检查' : issueCount ? '发现 ' + issueCount + ' 个待处理项' : '已检查范围未发现问题'}</h3></div></div><button type="button" disabled={stale || busy} className={styles.secondary} onClick={() => saveReport(report)}>下载检查记录</button></section>
            <div className={styles.resultStats} aria-label="检查结果概览"><span><strong>{errorCount}</strong>需处理</span><span><strong>{warningCount}</strong>需要核对</span><span><strong>{manualCount}</strong>人工或待检查项</span></div>
            <section className={styles.issues}><div className={styles.sectionTitle}><h3>问题定位</h3><div className={styles.filters}>{(['all', 'error', 'warning'] as const).map(value => <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? '全部' : value === 'error' ? '需处理' : '核对'}</button>)}</div></div>
              {report.findings.filter(item => filter === 'all' || item.level === filter).map((item, index) => <article className={styles.issue} key={item.code + item.location + index}><span className={item.level === 'error' ? styles.errorBadge : styles.warningBadge}>{item.level === 'error' ? '需处理' : '核对'}</span><div><h4>{item.message}</h4><code>{item.location}</code>{item.field && <small>所在字段 · {item.field}</small>}</div></article>)}
              {!report.findings.filter(item => filter === 'all' || item.level === filter).length && <p className={styles.noIssues} role="status">当前筛选下没有问题记录。</p>}
            </section>
            <section className={styles.coverage}><div className={styles.sectionTitle}><h3>检查覆盖与人工核对</h3><span>按当前文件</span></div>{report.coverage.map(item => <div className={styles.coverageItem} key={item.id}><span className={item.status === 'checked' ? styles.checked : styles.manual}>{item.status === 'checked' ? '已检查' : item.status === 'manual' ? '人工核对' : '待检查'}</span><div><strong>{item.label}</strong><p>{item.detail}</p></div></div>)}</section>
            <details className={styles.fingerprint}><summary>文件指纹与检查范围</summary><dl><dt>SHA-256</dt><dd>{report.sha256}</dd><dt>检查配置</dt><dd>{report.termsHash}</dd><dt>文件大小</dt><dd>{report.bytes} 字节</dd>{report.scope === 'server-deep' && <><dt>临时文件</dt><dd>已清理 · 回执确认</dd></>}</dl></details>
          </div>}
          {!report && !busy && !row.error && <section className={styles.ready}><span aria-hidden="true">↗</span><h3>文件已就绪</h3><p>{preflightFormat(row.file.name) === 'pdf' ? 'PDF 的对象、附件和历史版本在完整文件检查中读取。' : '点击本地检查，读取当前文件的内容与包内信息。'}</p></section>}
          </>}
        <section
          className={styles.card}
          data-testid="page-budget-density-card"
          aria-label="第十七届正本 65 页篇幅配比与图表密度精算卡"
        >
          <div className={styles.cardHeading}>
            <h2>第十七届正本 65 页篇幅配比与图表密度精算</h2>
            <span data-testid="page-budget-status-badge">
              {pageBudgetPlan ? pageBudgetPlan.statusLabel : '65 页精算就绪'}
            </span>
          </div>
          <div className={styles.coverageItem}>
            <span
              className={
                pageBudgetPlan
                  ? pageBudgetPlan.passed
                    ? styles.checked
                    : styles.errorBadge
                  : styles.checked
              }
            >
              {pageBudgetPlan
                ? pageBudgetPlan.withinPageLimit
                  ? pageBudgetPlan.passed
                    ? '黄金配比达标'
                    : '待调优结构'
                  : '超 65 页红线'
                : '按需精算就绪'}
            </span>
            <div>
              <strong>
                正本水位：
                {pageBudgetPlan
                  ? `${pageBudgetPlan.mainEstimatedPages} / ${pageBudgetPlan.mainPageLimit} 页（安全余量 ${pageBudgetPlan.safetyMarginPages >= 0 ? `+${pageBudgetPlan.safetyMarginPages}` : pageBudgetPlan.safetyMarginPages} 页 · 核心实证 ${pageBudgetPlan.empiricalCoreSharePct.toFixed(1)}% · 绪论 ${pageBudgetPlan.introSharePct.toFixed(1)}%）`
                  : `目标 <= ${EDITION17_MAIN_PAGE_LIMIT} 页（安全余量 >= 2 页 · 核心实证 >= 42% · 绪论 <= 16%）`}
              </strong>
              <div>
                <progress
                  data-testid="page-budget-water-bar"
                  aria-label="正本 65 页容量水位条"
                  max={pageBudgetPlan ? pageBudgetPlan.mainPageLimit : EDITION17_MAIN_PAGE_LIMIT}
                  value={
                    pageBudgetPlan
                      ? Math.min(pageBudgetPlan.mainEstimatedPages, pageBudgetPlan.mainPageLimit)
                      : 0
                  }
                />
              </div>
              <p>
                {pageBudgetPlan
                  ? pageBudgetPlan.summaryText
                  : '按 A4 标准版心折算正本总页数、六大板块黄金占比及图文交替呼吸密度，拦截连排裸表无解读与纯文字长墙。'}
              </p>
            </div>
          </div>
          {pageBudgetPlan && pageBudgetPlan.warnings.length > 0 && (
            <div data-testid="page-budget-warning-list">
              {pageBudgetPlan.warnings.slice(0, 8).map((warn, idx) => (
                <div className={styles.coverageItem} key={`${warn.code}-${warn.location}-${idx}`}>
                  <span className={styles.errorBadge}>
                    {warn.code === 'consecutive_bare_tables'
                      ? '连表无述预警'
                      : warn.code === 'pure_text_wall'
                        ? '纯文过长预警'
                        : '篇幅配比预警'}
                  </span>
                  <div>
                    <strong>
                      {warn.location} · {warn.detail}
                    </strong>
                    <p>整改建议：{warn.remediation}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className={styles.coverageItem}>
            <span className={styles.checked}>板块配比</span>
            <div>
              <strong>正本六大板块篇幅黄金配比对照表</strong>
              <table aria-label="正本六大板块篇幅黄金配比对照表">
                <thead>
                  <tr>
                    <th scope="col">正本六大结构板块</th>
                    <th scope="col">折算页数</th>
                    <th scope="col">实际占比</th>
                    <th scope="col">国一黄金配比基准</th>
                    <th scope="col">配比状态</th>
                  </tr>
                </thead>
                <tbody>
                  {pillarRows.map((pillar) => (
                    <tr key={pillar.id}>
                      <td>{pillar.label}</td>
                      <td>{pillar.estimatedPagesText}</td>
                      <td>{pillar.sharePctText}</td>
                      <td>{pillar.goldenRangeText}</td>
                      <td>{pillar.statusLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void copyPageBudgetMarkdown()}
            >
              复制篇幅精算单 .md
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void downloadPageBudgetMarkdown()}
            >
              下载篇幅精算单 .md
            </button>
            {content && onUpdateReport && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void writePageBudgetAppendix()}
              >
                写入独立附录卷
              </button>
            )}
          </div>
          {pageBudgetNotice && (
            <p className={styles.softStatus} role="status">
              {pageBudgetNotice}
            </p>
          )}
        </section>
        <section
          className={styles.card}
          data-testid="citation-provenance-card"
          aria-label="参考文献 GB/T 7714—2015 著录与引文溯源核验卡"
        >
          <div className={styles.cardHeading}>
            <h2>参考文献 GB/T 7714—2015 著录与引文溯源核验</h2>
            <span data-testid="citation-provenance-status-badge">
              {citationLedger ? citationLedger.statusLabel : 'GB/T 7714 核验就绪'}
            </span>
          </div>
          <div className={styles.coverageItem}>
            <span
              className={
                citationLedger
                  ? citationLedger.passed
                    ? styles.checked
                    : styles.errorBadge
                  : styles.checked
              }
            >
              {citationLedger
                ? citationLedger.passed
                  ? citationLedger.bibliographyEvaluated
                    ? '1:1 溯源合规'
                    : '暂未录文献'
                  : `待整改 ${citationLedger.warnings.length} 项`
                : '按需核验就绪'}
            </span>
            <div>
              <strong>
                <span data-testid="citation-coverage-pill">
                  {citationLedger
                    ? citationLedger.bibliographyEvaluated
                      ? `引文 1:1 覆盖 ${citationLedger.citedCount}/${citationLedger.referenceCount} 篇（${citationLedger.coveragePct.toFixed(1)}%）`
                      : '暂未录入参考文献条目'
                    : '引文 1:1 闭环覆盖核验就绪'}
                </span>
                {' · '}
                <span data-testid="citation-order-pill">
                  {citationLedger
                    ? citationLedger.orderCompliant
                      ? citationLedger.storedOrderAligned
                        ? '首次引用顺序编码单调对齐'
                        : '成稿顺次合规（底层顺序可一键对齐）'
                      : `顺序编码乱序 ${citationLedger.orderViolations.length} 处`
                    : '顺序编码单调核验就绪'}
                </span>
                {' · '}
                <span data-testid="citation-gbt-pill">
                  {citationLedger
                    ? `GB/T 7714 要素齐备 ${citationLedger.gbtCompletenessPct.toFixed(1)}% · 伪引文 ${citationLedger.fabricatedCount} 处`
                    : 'GB/T 7714—2015 要素核验就绪'}
                </span>
              </strong>
              <p>
                {citationLedger
                  ? citationLedger.summaryText
                  : '逐篇核对正文行内引文与参考文献表 1:1 闭环、首次出现顺序编码单调递增、GB/T 7714—2015 文献类型标识与必填要素，并拦截编造占位伪引文。'}
              </p>
            </div>
          </div>
          {citationLedger && citationLedger.warnings.length > 0 && (
            <div data-testid="citation-warning-list">
              {citationLedger.warnings.slice(0, 8).map((warn, idx) => (
                <div className={styles.coverageItem} key={`${warn.code}-${warn.location}-${idx}`}>
                  <span className={styles.errorBadge}>
                    {warn.code === 'orphan_uncited_reference'
                      ? '孤儿文献预警'
                      : warn.code === 'dangling_missing_citation'
                        ? '悬空引文预警'
                        : warn.code === 'numeric_order_violation'
                          ? '顺序乱序预警'
                          : warn.code === 'fabricated_placeholder_citation'
                            ? '占位伪引文阻断'
                            : '著录缺项预警'}
                  </span>
                  <div>
                    <strong>
                      {warn.location} · {warn.detail}
                    </strong>
                    <p>整改建议：{warn.remediation}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
          {citationLedger && citationLedger.entryRows.length > 0 && (
            <div className={styles.coverageItem}>
              <span className={styles.checked}>引文台账</span>
              <div>
                <strong>参考文献 GB/T 7714—2015 溯源核验明细表</strong>
                <table aria-label="参考文献 GB/T 7714—2015 溯源核验明细表">
                  <thead>
                    <tr>
                      <th scope="col">顺序编码</th>
                      <th scope="col">文献标识与类型</th>
                      <th scope="col">责任者与题名摘录</th>
                      <th scope="col">首次引用章节</th>
                      <th scope="col">GB/T 7714 要素核验</th>
                      <th scope="col">溯源状态</th>
                    </tr>
                  </thead>
                  <tbody>
                    {citationLedger.entryRows.slice(0, 10).map((entry) => (
                      <tr key={`${entry.id}-${entry.number}`}>
                        <td>{entry.numberLabel}</td>
                        <td>{entry.typeTag}</td>
                        <td>{entry.authorTitleExcerpt}</td>
                        <td>{entry.firstSectionTitle}</td>
                        <td>{entry.gbtStatusText}</td>
                        <td>{entry.statusLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              data-testid="reorder-references-btn"
              disabled={!content || !onUpdateReport}
              onClick={() => void handleReorderReferences()}
            >
              按首次引用顺序重排文献
            </button>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void copyCitationMarkdown()}
            >
              复制引文溯源台账 .md
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void downloadCitationMarkdown()}
            >
              下载引文溯源台账 .md
            </button>
            {content && onUpdateReport && (
              <button
                type="button"
                className={styles.secondary}
                onClick={() => void writeCitationAppendix()}
              >
                写入引文核验附录
              </button>
            )}
          </div>
          {citationNotice && (
            <p className={styles.softStatus} role="status">
              {citationNotice}
            </p>
          )}
        </section>
        <section
          className={styles.card}
          data-testid="cross-chapter-consistency-card"
          aria-label="全卷五载体统计分母与核心参数一致性对账卡"
        >
          <div className={styles.cardHeading}>
            <h2>全卷五载体统计分母与核心参数一致性对账</h2>
            <span data-testid="consistency-status-badge">
              {consistencyLedger ? consistencyLedger.statusLabel : '5 载体对账就绪'}
            </span>
          </div>
          <div className={styles.coverageItem}>
            <span
              className={
                consistencyLedger
                  ? consistencyLedger.passed
                    ? styles.checked
                    : styles.errorBadge
                  : styles.checked
              }
            >
              {consistencyLedger
                ? consistencyLedger.passed
                  ? `5/${consistencyLedger.checkedCarrierCount} 载体零冲突`
                  : `检出冲突 ${consistencyLedger.conflictCount} 处`
                : '按需对账就绪'}
            </span>
            <div>
              <strong>
                {consistencyLedger
                  ? consistencyLedger.carrierSummaries
                      .map((c) => `${c.carrierLabel}（${c.passed ? '一致' : `冲突 ${c.conflictCount}`}）`)
                      .join(' · ')
                  : '报告摘要 · 正本各章 · 独立附录卷 · 10 页路演幻灯片 · 一页纸政策内参'}
              </strong>
              <p>
                {consistencyLedger
                  ? consistencyLedger.summaryText
                  : '自动交叉比对五类提交载体中的样本分母链、信效度系数、模型拟合度与核心结论方向，杜绝跨章或跨载体数值前后打架。'}
              </p>
            </div>
          </div>
          {consistencyLedger && consistencyLedger.conflicts.length > 0 && (
            <div data-testid="cross-chapter-conflict-list">
              {consistencyLedger.conflicts.slice(0, 8).map((conflict, idx) => (
                <div
                  className={styles.coverageItem}
                  key={`${conflict.metricId}-${conflict.conflictingCarrier}-${idx}`}
                >
                  <span className={styles.errorBadge}>数值冲突</span>
                  <div>
                    <strong>
                      {conflict.metricLabel} · {conflict.conflictingLocation}
                    </strong>
                    <p>
                      当前记录为“{conflict.observedValue}”（正本基准值为“{conflict.canonicalValue}”）。修复建议：
                      {conflict.suggestedFix}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void copyConsistencyMarkdown()}
            >
              复制一致性对账单 .md
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void downloadConsistencyMarkdown()}
            >
              下载一致性对账单 .md
            </button>
          </div>
          {consistencyNotice && (
            <p className={styles.softStatus} role="status">
              {consistencyNotice}
            </p>
          )}
        </section>
        <section
          className={styles.card}
          data-testid="fdr-triangulation-preflight-pill"
          aria-label="多重检验校正与定性定量互证完备度核验"
        >
          <div className={styles.cardHeading}>
            <h2>多重检验校正与定性定量三角互证核验</h2>
            <span data-testid="fdr-triangulation-status-badge">
              {fdrTriangulationAudit
                ? fdrTriangulationAudit.overallReady
                  ? '双重方法核验通过'
                  : '检出方法衔接缺口'
                : '按需核验就绪'}
            </span>
          </div>
          <div className={styles.coverageItem}>
            <span
              className={
                fdrTriangulationAudit
                  ? fdrTriangulationAudit.overallReady
                    ? styles.checked
                    : styles.errorBadge
                  : styles.checked
              }
            >
              {fdrTriangulationAudit
                ? fdrTriangulationAudit.pillLabel
                : '多重校正与质性定量互证就绪'}
            </span>
            <div>
              <strong>
                <span data-testid="fdr-readiness-tag">
                  BH-FDR 族误差控制：
                  {fdrTriangulationAudit
                    ? fdrTriangulationAudit.fdrReady
                      ? '已就绪'
                      : '待补校正'
                    : '按需核验'}
                </span>
                {' · '}
                <span data-testid="triangulation-readiness-tag">
                  质性定量 1:1 互证：
                  {fdrTriangulationAudit
                    ? fdrTriangulationAudit.triangulationReady
                      ? '已衔接'
                      : '待建矩阵'
                    : '按需核验'}
                </span>
              </strong>
              <p>
                {fdrTriangulationAudit
                  ? fdrTriangulationAudit.detailText
                  : '待载入正式报告草稿后自动核验 Benjamini–Hochberg FDR 多重比较校正与三级编码三角互证完备度。'}
              </p>
            </div>
          </div>
        </section>
        <section
          className={styles.card}
          data-testid="blind-ai-compliance-card"
          aria-label="双盲零泄露 12 维深扫与智能辅助责任边界核定卡"
        >
          <div className={styles.cardHeading}>
            <h2>双盲零泄露 12 维深扫与智能辅助责任边界核定卡</h2>
            <span data-testid="blind-scan-pass-badge">
              {complianceLedger
                ? `${complianceLedger.blindScanSummary.passedDimensionCount} / ${complianceLedger.blindScanSummary.totalDimensions} 维通过`
                : '12 / 12 维核验就绪'}
            </span>
          </div>
          <div className={styles.coverageItem}>
            <span
              className={
                complianceLedger
                  ? complianceLedger.overallCompliant
                    ? styles.checked
                    : styles.errorBadge
                  : styles.checked
              }
            >
              {complianceLedger
                ? complianceLedger.overallCompliant
                  ? '双盲与权责达标'
                  : '检出待处理项'
                : '五阶段核定就绪'}
            </span>
            <div>
              <strong>
                {complianceLedger
                  ? complianceLedger.headline
                  : '第十七届 12 维双盲匿名深扫与五阶段智能辅助工具使用权责边界核定已就绪。'}
              </strong>
              <p>
                可一键复制或下载《06_双盲匿名核验与智能辅助工具规范披露台账.md》，随独立附录与可复现材料卷一并成册提交。
              </p>
            </div>
          </div>
          {complianceLedger && complianceLedger.blindScanSummary.hits.length > 0 && (
            <div data-testid="blind-leak-hit-list">
              {complianceLedger.blindScanSummary.hits.slice(0, 8).map((hit, idx) => (
                <div className={styles.coverageItem} key={`${hit.dimensionId}-${hit.location}-${idx}`}>
                  <span className={styles.errorBadge}>待脱敏</span>
                  <div>
                    <strong>
                      {hit.dimensionLabel} · {hit.location}
                    </strong>
                    <p>
                      检出片段“{hit.matchedSnippet}”，建议替换为“{hit.replacementSuggestion}”。
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
          {complianceLedger && complianceLedger.integrityDeclaration.violationFlags.length > 0 && (
            <div data-testid="ai-boundary-violation-list">
              {complianceLedger.integrityDeclaration.violationFlags.map((flag) => (
                <div className={styles.coverageItem} key={flag.code}>
                  <span className={styles.errorBadge}>红线复核</span>
                  <div>
                    <strong>{flag.title}</strong>
                    <p>
                      {flag.detail} 整改要求：{flag.remediation}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className={styles.coverageItem}>
            <span className={styles.checked}>权责边界</span>
            <div>
              <strong>五阶段人机权责边界核定表</strong>
              <table aria-label="五阶段人机权责边界核定表">
                <thead>
                  <tr>
                    <th scope="col">研究阶段</th>
                    <th scope="col">智能辅助工具参与边界</th>
                    <th scope="col">研究团队主导职责与人工核验动作</th>
                    <th scope="col">红线合规状态</th>
                  </tr>
                </thead>
                <tbody>
                  {boundaryRows.map((stage) => (
                    <tr key={stage.id}>
                      <td>{stage.stageLabel}</td>
                      <td>{stage.toolBoundary}</td>
                      <td>{stage.humanVerificationDuty}</td>
                      <td>{stage.complianceStatus}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.secondary}
              onClick={() => void copyComplianceMarkdown()}
            >
              复制披露台账 .md
            </button>
            <button
              type="button"
              className={styles.primary}
              onClick={() => void downloadComplianceMarkdown()}
            >
              下载披露台账 .md
            </button>
          </div>
          {complianceNotice && (
            <p className={styles.softStatus} role="status">
              {complianceNotice}
            </p>
          )}
        </section>
      </main>
    </div>
    {confirmation && row?.id === confirmation && <dialog ref={dialog} className={styles.dialog} aria-labelledby="preflight-consent-title" onCancel={event => { event.preventDefault(); setConfirmation(null); }}>
      <p className={styles.eyebrow}>完整文件检查</p><h2 id="preflight-consent-title">临时上传这份文件</h2><p className={styles.consentFile}>{row.file.name}</p><p>读取包内图像元数据、嵌入对象，以及 PDF 的附件、对象和历史记录。文件仅用于本次检查，完成后清理。</p>
      <div className={styles.dialogActions}><button type="button" autoFocus className={styles.secondary} onClick={() => setConfirmation(null)}>取消</button>{auth.session?.authenticated ? <button type="button" className={styles.primary} onClick={() => { setConfirmation(null); void run(row, 'server'); }}>确认上传并检查</button> : <Link className={styles.primary} href="/login" target="_blank" rel="noopener">登录后完整检查 ↗</Link>}</div>
    </dialog>}
  </div>;
}
