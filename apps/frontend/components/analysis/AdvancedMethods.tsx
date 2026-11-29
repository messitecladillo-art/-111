'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Formula, Tex } from '@/components/math/Tex';
import { advancedColumns, reverseScored, ADVANCED_METHODS, advancedInsert, runAdvanced, type AdvancedMethod, type AdvancedRun, type AdvancedSpec } from '@/lib/advanced-analysis';
import { splitInlineMath } from '@/lib/inline-math';
import { planSVG } from '@/lib/report-figures';
import type { ReportInsert } from '@/lib/report-insert';
import type { QuickQuasiStripSummary } from '@/lib/rdd-and-entropy-balancing-weaver';
import type { QuickRobustnessSurveySummary } from '@/lib/robustness-and-sensitivity-weaver';
import type { SurveyProfile, SurveyTable } from '@/lib/survey-analysis';
import type { QuickUpliftSurveySummary } from '@/lib/uplift-qini-and-conjoint-wtp-weaver';
import { literalText } from '@/lib/report-templates';
import styles from './AdvancedMethods.module.css';

type AdvQuickRobustnessFn = typeof import('@/lib/robustness-and-sensitivity-weaver')['computeQuickRobustnessFromSurveyRows'];
type AdvQuickQuasiFn = typeof import('@/lib/rdd-and-entropy-balancing-weaver')['computeQuickQuasiStripFromSurveyRows'];
type AdvQuickUpliftFn = typeof import('@/lib/uplift-qini-and-conjoint-wtp-weaver')['computeQuickUpliftQiniFromSurveyRows'];
let cachedAdvQuickRobustness: AdvQuickRobustnessFn | null = null;
let cachedAdvQuickQuasi: AdvQuickQuasiFn | null = null;
let cachedAdvQuickUplift: AdvQuickUpliftFn | null = null;

const GrandFinalsMethodsLazy = dynamic(() => import('./GrandFinalsMethodsPanel'), {
  ssr: false,
  loading: () => <p className={styles.note} role="status">正在按需加载总决赛高阶与特种方法面板…</p>,
});

type Props = {
  table: SurveyTable; profile: SurveyProfile; missingCodes: string[]; simulated: boolean; sourceName: string; sourceHash: string;
  /** Hands the write-up to the report, which applies it as one undoable step in the method's blueprint section. */
  onReportInsert?: (insert: ReportInsert) => void;
  /**
   * The rows a method may read, as the other analyses get them: with a linked questionnaire, the confirmed eligible
   * rows of current, valid columns, or the problems that stop it. Without one, the table as loaded.
   */
  /** The analysis context `prepare` reads (questionnaire mapping, its confirmation, the skip-logic policy): a result
   * computed under another context is hidden until computed again. */
  context?: string;
  prepare?: (columns: number[], scaled: number[]) => { table: SurveyTable; problems: string[]; reverse?: { column: number; min: number; max: number; name: string }[]; scope?: string[] };
};

/** Text with inline $…$ formulas, as the report preview sets it. */
function Prose({ text }: { text: string }) {
  return <>{splitInlineMath(text).map((part, i) => (part.math ? <Tex key={i} tex={part.text} /> : <span key={i}>{part.text.replace(/\[\[(表|图):[^\]]+\]\]/gu, '$1')}</span>))}</>;
}

/**
 * The advanced methods on the loaded table: choose a method and its variables, compute on complete cases, read the
 * write-up as the report will print it (method, formulas, table, figure, reading), then write it into the report.
 */
export default function AdvancedMethods({ table, profile, missingCodes, simulated, sourceName, sourceHash, onReportInsert, prepare, context = '' }: Props) {
  const numeric = useMemo(() => profile.columns.filter(c => c.numeric > 0 && !c.likelyIdentifier), [profile]);
  // A grouping column is any category, numbered or named.
  const categories = useMemo(() => profile.columns.filter(c => !c.likelyIdentifier), [profile]);
  const name = (index: number) => table.columnLabels?.[table.headers[index]] ?? table.headers[index] ?? `第 ${index + 1} 列`;
  const [method, setMethod] = useState<AdvancedMethod>('validity');
  const [grandFinalsOpen, setGrandFinalsOpen] = useState(false);
  const [robustnessReady, setRobustnessReady] = useState(() => cachedAdvQuickRobustness !== null);
  const [robustPredictor, setRobustPredictor] = useState<number | null>(null);
  const [robustOutcome, setRobustOutcome] = useState<number | null>(null);
  const [insertedWinsorizeSig, setInsertedWinsorizeSig] = useState<string | null>(null);
  const [insertedOsterSig, setInsertedOsterSig] = useState<string | null>(null);
  const [robustStripNotice, setRobustStripNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [quasiReady, setQuasiReady] = useState(() => cachedAdvQuickQuasi !== null);
  const [quasiRunningCol, setQuasiRunningCol] = useState<number | null>(null);
  const [quasiOutcomeCol, setQuasiOutcomeCol] = useState<number | null>(null);
  const [quasiView, setQuasiView] = useState<'ebal' | 'rdd'>('ebal');
  const [insertedEbalSig, setInsertedEbalSig] = useState<string | null>(null);
  const [insertedRddSig, setInsertedRddSig] = useState<string | null>(null);
  const [copiedQuasiKey, setCopiedQuasiKey] = useState<string | null>(null);
  const [quasiStripNotice, setQuasiStripNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [upliftReady, setUpliftReady] = useState(() => cachedAdvQuickUplift !== null);
  const [upliftTreatmentCol, setUpliftTreatmentCol] = useState<number | null>(null);
  const [upliftOutcomeCol, setUpliftOutcomeCol] = useState<number | null>(null);
  const [insertedUpliftSig, setInsertedUpliftSig] = useState<string | null>(null);
  const [copiedUpliftKey, setCopiedUpliftKey] = useState<string | null>(null);
  const [upliftStripNotice, setUpliftStripNotice] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!cachedAdvQuickRobustness) {
      import('@/lib/robustness-and-sensitivity-weaver')
        .then(mod => {
          cachedAdvQuickRobustness = mod.computeQuickRobustnessFromSurveyRows;
          if (!cancelled) setRobustnessReady(true);
        })
        .catch(() => {});
    }
    if (!cachedAdvQuickQuasi) {
      import('@/lib/rdd-and-entropy-balancing-weaver')
        .then(mod => {
          cachedAdvQuickQuasi = mod.computeQuickQuasiStripFromSurveyRows;
          if (!cancelled) setQuasiReady(true);
        })
        .catch(() => {});
    }
    if (!cachedAdvQuickUplift) {
      import('@/lib/uplift-qini-and-conjoint-wtp-weaver')
        .then(mod => {
          cachedAdvQuickUplift = mod.computeQuickUpliftQiniFromSurveyRows;
          if (!cancelled) setUpliftReady(true);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);
  const [picked, setPicked] = useState<number[]>([]), [outcome, setOutcome] = useState<number | null>(null);
  const [importanceMode, setImportanceMode] = useState<'stated' | 'derived'>('derived'), [importance, setImportance] = useState<Record<number, number>>({}), [overall, setOverall] = useState<number | null>(null);
  const [k, setK] = useState(3), [criteria, setCriteria] = useState('安全\n便利\n价格'), [judgements, setJudgements] = useState<Record<string, number>>({});
  const names = criteria.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 15);
  // A result belongs to the settings it was computed from; changing any of them hides it until computed again.
  const settings = JSON.stringify([method, picked, outcome, importanceMode, importance, overall, k, criteria, judgements, missingCodes, sourceHash, table.rows.length, context]);
  const [computed, setComputed] = useState<{ settings: string; run: AdvancedRun | { refused: string }; figure: string | null; notice: string; scope: string[]; written?: boolean } | null>(null);
  const current = computed?.settings === settings ? computed : null, run = current?.run ?? null, figure = current?.figure ?? null, notice = current?.notice ?? '';

  const toggle = (c: number) => setPicked(list => (list.includes(c) ? list.filter(x => x !== c) : [...list, c]));
  const spec = (): AdvancedSpec | null => {
    switch (method) {
      case 'validity': return { method, items: picked };
      case 'regression': case 'logistic': return outcome === null ? null : { method, outcome, predictors: picked };
      case 'cluster': return { method, variables: picked, k };
      case 'ipa': return importanceMode === 'stated'
        ? (picked.every(c => importance[c] !== undefined) ? { method, performance: picked, importance: picked.map(c => importance[c]), overall: null } : null)
        : (overall === null ? null : { method, performance: picked, importance: null, overall });
      case 'profile': return outcome === null ? null : { method, group: outcome, dimensions: picked };
      case 'likert': return { method, items: picked };
      case 'correlation': return { method, variables: picked };
      case 'ahp': return { method, criteria: names, matrix: names.map((_, i) => names.map((__, j) => (i === j ? 1 : i < j ? judgements[`${i}-${j}`] ?? 1 : 1 / (judgements[`${j}-${i}`] ?? 1)))) };
    }
  };
  const compute = async () => {
    const s = spec(), columns = s ? advancedColumns(s) : null;
    // A linked questionnaire decides the rows and checks the columns first; its problems stop the calculation.
    const prepared = s && columns && columns.all.length && prepare ? prepare(columns.all, columns.scaled) : { table, problems: [] };
    // Items the questionnaire scores in reverse are turned before the calculation; the table note says which.
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [], reversed = reverse.map(r => r.name);
    const next = !s ? { refused: '请先完成左侧的设置。' } : prepared.problems.length ? { refused: prepared.problems.join('') } : runAdvanced(s, reverseScored(prepared.table, reverse, missingCodes), missingCodes);
    if (!('refused' in next) && reversed.length) next.writing.table.note = next.writing.table.note.replace(/。$/u, `；${reversed.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`);
    // The figure is the report's own SVG, already checked to carry no script, reference or raster.
    const svg = 'refused' in next || !next.figure ? null : await planSVG(next.figure).catch(() => null);
    // The scope the result was computed under travels with it into the report, as the basic analyses' does.
    const scope = 'refused' in next ? [] : [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行，有效计算 ${next.n} 行${next.invalid ? `（${next.invalid} 行含无效值）` : ''}。`,
      ...(reversed.length ? [`${reversed.join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    setComputed({ settings, run: next, figure: svg, notice: '', scope });
  };
  const setNotice = (text: string) => setComputed(c => (c ? { ...c, notice: text } : c));
  // A write still being prepared when the dataset or a setting changes (the panel remounts per dataset) is dropped,
  // never handed to the report under the new data.
  const live = useRef({ mounted: false, settings });
  useEffect(() => { live.current.settings = settings; }, [settings]);
  useEffect(() => { const current = live.current; current.mounted = true; return () => { current.mounted = false; }; }, []);
  const write = async () => {
    if (!run || 'refused' in run || !onReportInsert || current?.written) return;
    const captured = settings;
    try {
      const insert = await advancedInsert(run, { name: sourceName, hash: sourceHash, simulated }, current?.scope ?? []);
      if (!live.current.mounted || live.current.settings !== captured) return;
      // One result is written once: a second click would register a second result and repeat its table and figure.
      onReportInsert(insert); setComputed(c => (c ? { ...c, written: true, notice: '已交给报告与 PPT，写入对应的蓝图章节；可在编辑器里撤销。' } : c));
    }
    catch (error) { setNotice(`未能写入报告，${(error as Error).message}`); }
  };
  const columnChecks = (label: string, exclude: number | null = null) => <fieldset className={styles.columns}><legend>{label}</legend>
    {numeric.filter(c => c.index !== exclude).map(c => <label key={c.index}><input type="checkbox" aria-label={`${label.replace(/（.*$/u, '')} ${name(c.index)}`} checked={picked.includes(c.index)} onChange={() => toggle(c.index)} />{name(c.index)}</label>)}
  </fieldset>;
  const columnSelect = (label: string, value: number | null, set: (v: number | null) => void, among = numeric) => <label className={styles.field}>{label}
    <select aria-label={label} value={value ?? ''} onChange={e => set(e.target.value === '' ? null : Number(e.target.value))}><option value="">请选择</option>{among.map(c => <option key={c.index} value={c.index}>{name(c.index)}</option>)}</select>
  </label>;

  const effectiveRobustX =
    robustPredictor ?? ((method === 'regression' || method === 'logistic') && picked.length >= 1 ? picked[0] : undefined);
  const effectiveRobustY =
    robustOutcome ?? ((method === 'regression' || method === 'logistic') && outcome !== null ? outcome : undefined);
  const effectiveRobustControls = useMemo(() => {
    if ((method === 'regression' || method === 'logistic') && picked.length >= 2 && effectiveRobustX !== undefined) {
      return picked.filter(c => c !== effectiveRobustX && c !== effectiveRobustY);
    }
    return undefined;
  }, [method, picked, effectiveRobustX, effectiveRobustY]);
  const robustnessSummary = useMemo<QuickRobustnessSurveySummary | null>(() => {
    if (!robustnessReady || !cachedAdvQuickRobustness || table.rows.length < 20 || table.headers.length < 2) {
      return null;
    }
    try {
      return cachedAdvQuickRobustness(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        predictorCol: effectiveRobustX,
        outcomeCol: effectiveRobustY,
        controlCols: effectiveRobustControls,
      });
    } catch {
      return null;
    }
  }, [
    robustnessReady,
    table.rows,
    table.headers,
    table.columnLabels,
    missingCodes,
    effectiveRobustX,
    effectiveRobustY,
    effectiveRobustControls,
  ]);
  const robustSignature = robustnessSummary
    ? JSON.stringify([
        robustnessSummary.predictorCol,
        robustnessSummary.outcomeCol,
        robustnessSummary.controlCols,
        robustnessSummary.durationCol,
        missingCodes,
        sourceHash,
        table.rows.length,
        context,
      ])
    : '';
  const insertWinsorizeFromStrip = async () => {
    if (!robustnessSummary || !onReportInsert || insertedWinsorizeSig === robustSignature) return;
    const captured = robustSignature;
    const colsAll = [
      robustnessSummary.predictorCol,
      robustnessSummary.outcomeCol,
      ...robustnessSummary.controlCols,
      ...(robustnessSummary.durationCol !== null ? [robustnessSummary.durationCol] : []),
    ];
    const colsScaled = [robustnessSummary.predictorCol, robustnessSummary.outcomeCol];
    const prepared = prepare ? prepare(colsAll, colsScaled) : { table, problems: [] as string[] };
    if (prepared.problems.length) {
      setRobustStripNotice({ tone: 'error', text: prepared.problems.join('') });
      return;
    }
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [];
    const reversedNames = reverse.map(r => r.name);
    const workingTable = reverseScored(prepared.table, reverse, missingCodes);
    const scopeLines = [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行。`,
      ...(reversedNames.length ? [`${reversedNames.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    try {
      const gfMod = await import('@/lib/grand-finals-insert');
      const { insert } = await gfMod.computeAndBuildGrandFinalsBundle(
        {
          method: 'winsorize_subsample_robustness',
          predictorCol: robustnessSummary.predictorCol,
          outcomeCol: robustnessSummary.outcomeCol,
          controlCols: robustnessSummary.controlCols,
          ...(robustnessSummary.durationCol !== null ? { durationCol: robustnessSummary.durationCol } : {}),
        },
        workingTable,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes, scope: scopeLines },
      );
      if (!live.current.mounted) return;
      onReportInsert(insert);
      setInsertedWinsorizeSig(captured);
      setRobustStripNotice({
        tone: 'info',
        text: '已将四规格缩尾稳健性三线表写入报告影响因素章节，可在编辑器中撤销。',
      });
    } catch (err) {
      setRobustStripNotice({ tone: 'error', text: `未能写入稳健性三线表，${(err as Error).message}` });
    }
  };
  const insertOsterFromStrip = async () => {
    if (
      !robustnessSummary ||
      !robustnessSummary.oster ||
      robustnessSummary.controlCols.length < 1 ||
      !onReportInsert ||
      insertedOsterSig === robustSignature
    ) {
      return;
    }
    const captured = robustSignature;
    const colsAll = [
      robustnessSummary.predictorCol,
      robustnessSummary.outcomeCol,
      ...robustnessSummary.controlCols,
    ];
    const colsScaled = [robustnessSummary.predictorCol, robustnessSummary.outcomeCol];
    const prepared = prepare ? prepare(colsAll, colsScaled) : { table, problems: [] as string[] };
    if (prepared.problems.length) {
      setRobustStripNotice({ tone: 'error', text: prepared.problems.join('') });
      return;
    }
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [];
    const reversedNames = reverse.map(r => r.name);
    const workingTable = reverseScored(prepared.table, reverse, missingCodes);
    const scopeLines = [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行。`,
      ...(reversedNames.length ? [`${reversedNames.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    try {
      const gfMod = await import('@/lib/grand-finals-insert');
      const { insert } = await gfMod.computeAndBuildGrandFinalsBundle(
        {
          method: 'oster_sensitivity_bounds',
          predictorCol: robustnessSummary.predictorCol,
          outcomeCol: robustnessSummary.outcomeCol,
          controlCols: robustnessSummary.controlCols,
        },
        workingTable,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes, scope: scopeLines },
      );
      if (!live.current.mounted) return;
      onReportInsert(insert);
      setInsertedOsterSig(captured);
      setRobustStripNotice({
        tone: 'info',
        text: '已将未观测混淆边界三线表写入报告影响因素章节，可在编辑器中撤销。',
      });
    } catch (err) {
      setRobustStripNotice({ tone: 'error', text: `未能写入混淆边界三线表，${(err as Error).message}` });
    }
  };

  const effectiveQuasiRunning =
    quasiRunningCol ?? ((method === 'regression' || method === 'logistic') && picked.length >= 1 ? picked[0] : undefined);
  const effectiveQuasiOutcome =
    quasiOutcomeCol ?? ((method === 'regression' || method === 'logistic') && outcome !== null ? outcome : undefined);
  const quasiSummary = useMemo<QuickQuasiStripSummary | null>(() => {
    if (!quasiReady || !cachedAdvQuickQuasi || table.rows.length < 24 || table.headers.length < 2) {
      return null;
    }
    try {
      return cachedAdvQuickQuasi(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        runningCol: effectiveQuasiRunning,
        outcomeCol: effectiveQuasiOutcome,
      });
    } catch {
      return null;
    }
  }, [
    quasiReady,
    table.rows,
    table.headers,
    table.columnLabels,
    missingCodes,
    effectiveQuasiRunning,
    effectiveQuasiOutcome,
  ]);
  const quasiSignature = quasiSummary
    ? JSON.stringify([
        quasiSummary.runningCol,
        quasiSummary.outcomeCol,
        quasiSummary.treatmentCol,
        quasiSummary.covariateCols,
        missingCodes,
        sourceHash,
        table.rows.length,
        context,
      ])
    : '';
  const activeQuasiExhibit =
    quasiSummary === null
      ? null
      : quasiView === 'ebal'
        ? (quasiSummary.ebal ?? quasiSummary.rdd)
        : (quasiSummary.rdd ?? quasiSummary.ebal);
  const copyQuasiTable = async (kind: 'ebal' | 'rdd') => {
    if (!quasiSummary) return;
    const md = kind === 'ebal' ? quasiSummary.ebalBooktabsMarkdown : quasiSummary.rddBooktabsMarkdown;
    if (!md) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
        setCopiedQuasiKey(`${kind}:${quasiSignature}`);
        setQuasiStripNotice({
          tone: 'info',
          text: kind === 'ebal' ? '已复制熵平衡协变量校准三线表 Markdown。' : '已复制断点回归多带宽敏感性三线表 Markdown。',
        });
      } else {
        setQuasiStripNotice({
          tone: 'info',
          text: '当前环境未开启剪贴板权限，请使用一键插入报告按钮写入章节。',
        });
      }
    } catch {}
  };
  const insertEbalFromStrip = async () => {
    if (!quasiSummary || !quasiSummary.ebal || !onReportInsert || insertedEbalSig === quasiSignature) {
      return;
    }
    const captured = quasiSignature;
    const colsAll = [
      quasiSummary.treatmentCol,
      quasiSummary.outcomeCol,
      ...quasiSummary.covariateCols,
    ];
    const colsScaled = [quasiSummary.outcomeCol, ...quasiSummary.covariateCols];
    const prepared = prepare ? prepare(colsAll, colsScaled) : { table, problems: [] as string[] };
    if (prepared.problems.length) {
      setQuasiStripNotice({ tone: 'error', text: prepared.problems.join('') });
      return;
    }
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [];
    const reversedNames = reverse.map(r => r.name);
    const baseWorking = reverseScored(prepared.table, reverse, missingCodes);
    const missingSet = new Set(missingCodes.map(c => String(c).trim()));
    const tCol = quasiSummary.treatmentCol;
    const finiteT: number[] = [];
    for (const r of baseWorking.rows) {
      const raw = String(r[tCol] ?? '').trim();
      if (!raw || missingSet.has(raw)) continue;
      const num = Number(raw);
      if (Number.isFinite(num)) finiteT.push(num);
    }
    const uniqT = [...new Set(finiteT)].sort((a, b) => a - b);
    let workingTable = baseWorking;
    if (!(uniqT.length === 2 && uniqT[0] === 0 && uniqT[1] === 1) && finiteT.length >= 2) {
      const sortedT = [...finiteT].sort((a, b) => a - b);
      const midPos = 0.5 * (sortedT.length - 1);
      const med =
        sortedT[Math.floor(midPos)] * (1 - (midPos - Math.floor(midPos))) +
        sortedT[Math.ceil(midPos)] * (midPos - Math.floor(midPos));
      workingTable = {
        ...baseWorking,
        rows: baseWorking.rows.map(r => {
          const raw = String(r[tCol] ?? '').trim();
          if (!raw || missingSet.has(raw)) return r;
          const num = Number(raw);
          if (!Number.isFinite(num)) return r;
          const bin = uniqT.length === 2 ? (num === uniqT[1] ? '1' : '0') : num >= med ? '1' : '0';
          const copy = [...r];
          copy[tCol] = bin;
          return copy;
        }),
      };
    }
    const scopeLines = [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行。`,
      ...(reversedNames.length ? [`${reversedNames.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    try {
      const gfMod = await import('@/lib/grand-finals-insert');
      const { insert } = await gfMod.computeAndBuildGrandFinalsBundle(
        {
          method: 'entropy_balancing_att',
          treatmentCol: quasiSummary.treatmentCol,
          outcomeCol: quasiSummary.outcomeCol,
          covariateCols: quasiSummary.covariateCols,
        },
        workingTable,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes, scope: scopeLines },
      );
      if (!live.current.mounted) return;
      onReportInsert(insert);
      setInsertedEbalSig(captured);
      setQuasiStripNotice({
        tone: 'info',
        text: '已将熵平衡协变量校准与净关联效应三线表写入报告影响因素章节，可在编辑器中撤销。',
      });
    } catch (err) {
      setQuasiStripNotice({ tone: 'error', text: `未能写入熵平衡三线表，${(err as Error).message}` });
    }
  };
  const insertRddFromStrip = async () => {
    if (!quasiSummary || !quasiSummary.rdd || !onReportInsert || insertedRddSig === quasiSignature) {
      return;
    }
    const captured = quasiSignature;
    const colsAll = [quasiSummary.runningCol, quasiSummary.outcomeCol];
    const colsScaled = [quasiSummary.runningCol, quasiSummary.outcomeCol];
    const prepared = prepare ? prepare(colsAll, colsScaled) : { table, problems: [] as string[] };
    if (prepared.problems.length) {
      setQuasiStripNotice({ tone: 'error', text: prepared.problems.join('') });
      return;
    }
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [];
    const reversedNames = reverse.map(r => r.name);
    const workingTable = reverseScored(prepared.table, reverse, missingCodes);
    const scopeLines = [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行。`,
      ...(reversedNames.length ? [`${reversedNames.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    try {
      const gfMod = await import('@/lib/grand-finals-insert');
      const { insert } = await gfMod.computeAndBuildGrandFinalsBundle(
        {
          method: 'sharp_rdd_discontinuity',
          runningCol: quasiSummary.runningCol,
          outcomeCol: quasiSummary.outcomeCol,
        },
        workingTable,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes, scope: scopeLines },
      );
      if (!live.current.mounted) return;
      onReportInsert(insert);
      setInsertedRddSig(captured);
      setQuasiStripNotice({
        tone: 'info',
        text: '已将局部线性断点回归与多带宽敏感性三线表写入报告差异检验章节，可在编辑器中撤销。',
      });
    } catch (err) {
      setQuasiStripNotice({ tone: 'error', text: `未能写入断点回归三线表，${(err as Error).message}` });
    }
  };

  const effectiveUpliftTreatment = upliftTreatmentCol ?? undefined;
  const effectiveUpliftOutcome =
    upliftOutcomeCol ?? ((method === 'regression' || method === 'logistic') && outcome !== null ? outcome : undefined);
  const upliftSummary = useMemo<QuickUpliftSurveySummary | null>(() => {
    if (!upliftReady || !cachedAdvQuickUplift || table.rows.length < 24 || table.headers.length < 3) {
      return null;
    }
    try {
      return cachedAdvQuickUplift(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        treatmentCol: effectiveUpliftTreatment,
        outcomeCol: effectiveUpliftOutcome,
      });
    } catch {
      return null;
    }
  }, [
    upliftReady,
    table.rows,
    table.headers,
    table.columnLabels,
    missingCodes,
    effectiveUpliftTreatment,
    effectiveUpliftOutcome,
  ]);
  const upliftSignature = upliftSummary
    ? JSON.stringify([
        upliftSummary.treatmentCol,
        upliftSummary.outcomeCol,
        upliftSummary.featureCols,
        missingCodes,
        sourceHash,
        table.rows.length,
        context,
      ])
    : '';
  const copyUpliftTable = async () => {
    if (!upliftSummary) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(upliftSummary.booktabsMarkdown);
        setCopiedUpliftKey(upliftSignature);
        setUpliftStripNotice({
          tone: 'info',
          text: '已复制诚实样本分割异质增益与 Qini 靶向收益三线表 Markdown。',
        });
      } else {
        setUpliftStripNotice({
          tone: 'info',
          text: '当前环境未开启剪贴板权限，请使用一键插入报告按钮写入章节。',
        });
      }
    } catch {}
  };
  const insertUpliftFromStrip = async () => {
    if (!upliftSummary || !onReportInsert || insertedUpliftSig === upliftSignature) {
      return;
    }
    const captured = upliftSignature;
    const colsAll = [
      upliftSummary.treatmentCol,
      upliftSummary.outcomeCol,
      ...upliftSummary.featureCols,
    ];
    const colsScaled = [upliftSummary.outcomeCol, ...upliftSummary.featureCols];
    const prepared = prepare ? prepare(colsAll, colsScaled) : { table, problems: [] as string[] };
    if (prepared.problems.length) {
      setUpliftStripNotice({ tone: 'error', text: prepared.problems.join('') });
      return;
    }
    const reverse = 'reverse' in prepared ? prepared.reverse ?? [] : [];
    const reversedNames = reverse.map(r => r.name);
    const baseWorking = reverseScored(prepared.table, reverse, missingCodes);
    const missingSet = new Set(missingCodes.map(c => String(c).trim()));
    const tCol = upliftSummary.treatmentCol;
    const finiteT: number[] = [];
    for (const r of baseWorking.rows) {
      const raw = String(r[tCol] ?? '').trim();
      if (!raw || missingSet.has(raw)) continue;
      const num = Number(raw);
      if (Number.isFinite(num)) finiteT.push(num);
    }
    const uniqT = [...new Set(finiteT)].sort((a, b) => a - b);
    let workingTable = baseWorking;
    let dichotomizedOnInsert = false;
    if (uniqT.length > 2 && finiteT.length >= 24) {
      dichotomizedOnInsert = true;
      const sortedT = [...finiteT].sort((a, b) => a - b);
      const med = sortedT[Math.floor(sortedT.length / 2)];
      workingTable = {
        ...baseWorking,
        rows: baseWorking.rows.map(r => {
          const raw = String(r[tCol] ?? '').trim();
          if (!raw || missingSet.has(raw)) return r;
          const num = Number(raw);
          if (!Number.isFinite(num)) return r;
          const copy = [...r];
          copy[tCol] = num >= med ? '1' : '0';
          return copy;
        }),
      };
    }
    const scopeLines = [
      `原表 ${table.rows.length} 行，共同应答范围 ${prepared.table.rows.length} 行。`,
      ...(dichotomizedOnInsert
        ? [`“${literalText(name(tCol))}”为多水平数值列，已按样本中位数切分为高低两档对照。`]
        : []),
      ...(reversedNames.length ? [`${reversedNames.map(n => `“${literalText(n)}”`).join('、')}已按问卷反向计分。`] : []),
      ...('scope' in prepared ? prepared.scope ?? [] : [`缺失编码：${missingCodes.join('、') || '空白'}`]),
    ];
    try {
      const gfMod = await import('@/lib/grand-finals-insert');
      const { insert } = await gfMod.computeAndBuildGrandFinalsBundle(
        {
          method: 'honest_uplift_qini_policy',
          treatmentCol: upliftSummary.treatmentCol,
          outcomeCol: upliftSummary.outcomeCol,
          featureCols: upliftSummary.featureCols,
        },
        workingTable,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes, scope: scopeLines },
      );
      if (!live.current.mounted) return;
      onReportInsert(insert);
      setInsertedUpliftSig(captured);
      setUpliftStripNotice({
        tone: 'info',
        text: '已将诚实样本分割异质增益与 Qini 靶向收益三线表写入报告人群细分章节，可在编辑器中撤销。',
      });
    } catch (err) {
      setUpliftStripNotice({ tone: 'error', text: `未能写入靶向增益三线表，${(err as Error).message}` });
    }
  };

  return <section className={styles.panel} aria-label="高级方法">
    <div className={styles.methods} role="radiogroup" aria-label="方法">
      {ADVANCED_METHODS.map(m => <button key={m.id} type="button" role="radio" aria-checked={method === m.id} className={styles.method} onClick={() => { setMethod(m.id); setPicked([]); setOutcome(null); }}>
        <b>{m.title}</b><span>{m.use}</span>
      </button>)}
    </div>
    <div className={styles.body}>
      <div className={styles.setup}>
        {method === 'validity' && columnChecks('量表题项（至少 3 个）')}
        {(method === 'regression' || method === 'logistic') && <>{columnSelect(method === 'logistic' ? '因变量（0 / 1 编码，1 = 事件发生）' : '因变量', outcome, setOutcome)}{columnChecks('自变量', outcome)}</>}
        {method === 'cluster' && <>{columnChecks('聚类变量（2–7 个，自动标准化）')}<label className={styles.field}>类别数 k<input type="number" aria-label="聚类类别数 k" min={2} max={8} value={k} onChange={e => setK(Math.max(2, Math.min(8, Number(e.target.value) || 2)))} /></label></>}
        {method === 'ipa' && <>{columnChecks('各属性的表现评分')}
          <fieldset className={styles.inline}><legend>重要性来自</legend>
            <label><input type="radio" name="ipa-importance-mode" aria-label="总体满意度推导（隐性）" checked={importanceMode === 'derived'} onChange={() => setImportanceMode('derived')} />总体满意度推导（隐性）</label>
            <label><input type="radio" name="ipa-importance-mode" aria-label="受访者评定" checked={importanceMode === 'stated'} onChange={() => setImportanceMode('stated')} />受访者评定</label>
          </fieldset>
          {importanceMode === 'derived' ? columnSelect('总体满意度', overall, setOverall)
            : picked.map(c => <label key={c} className={styles.field}>{name(c)} 的重要性<select aria-label={`${name(c)} 的重要性`} value={importance[c] ?? ''} onChange={e => setImportance({ ...importance, [c]: Number(e.target.value) })}><option value="">请选择</option>{numeric.map(o => <option key={o.index} value={o.index}>{name(o.index)}</option>)}</select></label>)}</>}
        {method === 'profile' && <>{columnSelect('分组变量（2–6 组）', outcome, setOutcome, categories)}{columnChecks('评价维度（2–8 个）', outcome)}</>}
        {method === 'likert' && columnChecks('同一量表的评分题（至少 2 个）')}
        {method === 'correlation' && columnChecks('变量（3–9 个）')}
        {method === 'ahp' && <>
          <label className={styles.field}>准则（每行一个）<textarea aria-label="层次分析准则（每行一个）" rows={4} value={criteria} onChange={e => setCriteria(e.target.value)} /></label>
          <fieldset className={styles.matrix}><legend>两两比较（按 1～9 标度填写行准则相对列准则的重要程度，小于 1 可填小数如 0.333）</legend>
            {names.flatMap((a, i) => names.slice(i + 1).map((b, d) => { const key = `${i}-${i + d + 1}`; return <label key={key}>{a} 对 {b}<input type="number" aria-label={`${a} 相对 ${b} 的重要程度标度`} min={0.111} max={9} step="any" value={judgements[key] ?? 1} onChange={e => setJudgements({ ...judgements, [key]: Number(e.target.value) || 1 })} /></label>; }))}
          </fieldset></>}
        <button type="button" className={styles.primary} onClick={() => void compute()}>计算</button>
        <p className={styles.note}>只纳入所选变量都有有效数值的案例，缺失代码不计入，也不插补。{simulated ? '当前是教学模拟数据，写进报告时会标注。' : ''}</p>
      </div>
      <div className={styles.result} aria-live="polite">
        {!run ? <p className={styles.empty}>选好方法与变量后计算，这里会按报告的样子显示方法说明、公式、结果表、图与读数。</p>
          : 'refused' in run ? <p className={styles.error} role="alert">{run.refused}</p>
            : <>
              <p><Prose text={run.writing.text} /></p>
              {run.writing.formulas.map((tex, i) => <Formula key={i} tex={tex} copyable={false} compact />)}
              <p className={styles.where}><Prose text={run.writing.where} /></p>
              <p className={styles.caption}>{run.writing.table.caption}</p>
              <div className={styles.tableWrap}><table><thead><tr>{run.writing.table.headers.map(h => { const n = /（n = \d+）$/u.exec(h)?.[0]; return <th key={h} scope="col">{n ? <>{h.slice(0, -n.length)}<span className={styles.headN}>{n}</span></> : h}</th>; })}</tr></thead>
                <tbody>{run.writing.table.rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>
              <p className={styles.tableNote}><Prose text={run.writing.table.note} /></p>
              {figure && <div className={styles.figure} role="img" aria-label={`${run.title}的图`} dangerouslySetInnerHTML={{ __html: figure }} />}
              <p><Prose text={`由表可知，${run.writing.reading}`} /></p>
              <div className={styles.actions}>
                <span>n = {run.n}（共 {run.total}）</span>
                {onReportInsert && <button type="button" className={styles.primary} disabled={!!current?.written} onClick={write}>{current?.written ? '已写进报告' : '写进报告'}</button>}
              </div>
              {notice && <p className={styles.notice} role="status">{notice}</p>}
            </>}
      </div>
    </div>
    <details
      className={styles.setup}
      data-testid="robustness-sensitivity-strip"
      aria-label="核心结论稳健性与未观测混淆耐受度速览"
    >
      <summary>
        核心结论稳健性与未观测混淆耐受度速览（
        {robustnessSummary
          ? `${robustnessSummary.osterBadgeText} · ${robustnessSummary.winsorizeBadgeText} · n = ${robustnessSummary.n}`
          : '待识别至少 2 列数值变量与 20 份有效记录'}
        ）
      </summary>
      {!robustnessSummary ? (
        <p className={styles.note}>
          当已载入数据包含至少 2 列可解析数值变量且有效样本不少于 20 行时，此处实时核算 Oster |δ*| 未观测混淆安全裕度与 1%–99% 缩尾四规格方向一致率，并提供一键插入稳健性三线表入口。
        </p>
      ) : (
        <>
          <p className={styles.note}>{robustnessSummary.summaryText}</p>
          <div className={styles.actions}>
            <span>{robustnessSummary.osterBadgeText}</span>
            <span>{robustnessSummary.winsorizeBadgeText}</span>
            <span>最大相对偏移 {robustnessSummary.winsorize.maxRelativeShiftPct.toFixed(1)}%</span>
          </div>
          {numeric.length >= 2 && (
            <div className={styles.actions}>
              <label className={styles.field}>
                稳健性核验自变量
                <select
                  aria-label="稳健性核验自变量"
                  value={robustnessSummary.predictorCol}
                  onChange={e => {
                    setRobustPredictor(e.target.value === '' ? null : Number(e.target.value));
                    setRobustStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== robustnessSummary.outcomeCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
              <label className={styles.field}>
                稳健性核验因变量
                <select
                  aria-label="稳健性核验因变量"
                  value={robustnessSummary.outcomeCol}
                  onChange={e => {
                    setRobustOutcome(e.target.value === '' ? null : Number(e.target.value));
                    setRobustStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== robustnessSummary.predictorCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}
          <p className={styles.caption}>{robustnessSummary.winsorize.caption}</p>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  {robustnessSummary.winsorize.headers.map(h => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {robustnessSummary.winsorize.rows.map((row, rIdx) => (
                  <tr key={robustnessSummary.winsorize.specifications[rIdx]?.id ?? rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.tableNote}>{robustnessSummary.winsorize.note}</p>
          {onReportInsert && (
            <div className={styles.actions}>
              <button
                type="button"
                className={styles.primary}
                disabled={insertedWinsorizeSig === robustSignature}
                onClick={insertWinsorizeFromStrip}
              >
                {insertedWinsorizeSig === robustSignature ? '已插入四规格稳健性三线表' : '一键插入四规格稳健性三线表'}
              </button>
              {robustnessSummary.oster && robustnessSummary.controlCols.length >= 1 && (
                <button
                  type="button"
                  className={styles.primary}
                  disabled={insertedOsterSig === robustSignature}
                  onClick={insertOsterFromStrip}
                >
                  {insertedOsterSig === robustSignature ? '已插入混淆边界三线表' : '一键插入混淆边界三线表'}
                </button>
              )}
            </div>
          )}
          {robustStripNotice && (
            <p
              className={robustStripNotice.tone === 'error' ? styles.error : styles.notice}
              role={robustStripNotice.tone === 'error' ? 'alert' : 'status'}
            >
              {robustStripNotice.text}
            </p>
          )}
        </>
      )}
    </details>
    <details
      className={styles.setup}
      data-testid="ebal-rdd-quasi-strip"
      aria-label="熵平衡协变量校准与断点回归带宽稳健速览"
    >
      <summary>
        熵平衡协变量校准与断点回归带宽稳健速览（
        {quasiSummary
          ? `${quasiSummary.ebalBadgeText} · ${quasiSummary.rddBadgeText}`
          : '待识别至少 2 列数值变量与 24 份有效记录'}
        ）
      </summary>
      {!quasiSummary ? (
        <p className={styles.note}>
          当已载入数据包含至少 2 列可解析数值变量且有效样本不少于 24 行时，此处实时核算 Hainmueller 熵平衡加权前后 max |SMD| 收敛指标与精确断点回归 Sharp RDD 多档带宽及密度连续性检验，并提供一键插入准实验三线表入口。
        </p>
      ) : (
        <>
          <p className={styles.note}>
            分析对位：{quasiSummary.runningLabel} → {quasiSummary.outcomeLabel}；{quasiSummary.summaryText}
          </p>
          <div className={styles.actions}>
            <span>{quasiSummary.ebalBadgeText}</span>
            <span>{quasiSummary.rddBadgeText}</span>
            <span>
              {quasiSummary.overallPassed ? '准实验诊断核验达标' : '检出敏感或集中度边界提示'}
            </span>
          </div>
          {numeric.length >= 2 && (
            <div className={styles.actions}>
              <label className={styles.field}>
                准实验驱动或处理列
                <select
                  aria-label="准实验驱动或处理列"
                  value={quasiSummary.runningCol}
                  onChange={e => {
                    setQuasiRunningCol(e.target.value === '' ? null : Number(e.target.value));
                    setQuasiStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== quasiSummary.outcomeCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
              <label className={styles.field}>
                准实验结果变量
                <select
                  aria-label="准实验结果变量"
                  value={quasiSummary.outcomeCol}
                  onChange={e => {
                    setQuasiOutcomeCol(e.target.value === '' ? null : Number(e.target.value));
                    setQuasiStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== quasiSummary.runningCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}
          {quasiSummary.ebal && quasiSummary.rdd && (
            <div className={styles.actions} role="group" aria-label="准实验预览表切换">
              <button
                type="button"
                className={quasiView === 'ebal' ? styles.primary : undefined}
                aria-pressed={quasiView === 'ebal'}
                onClick={() => setQuasiView('ebal')}
              >
                熵平衡协变量校准表
              </button>
              <button
                type="button"
                className={quasiView === 'rdd' ? styles.primary : undefined}
                aria-pressed={quasiView === 'rdd'}
                onClick={() => setQuasiView('rdd')}
              >
                断点回归带宽敏感性表
              </button>
            </div>
          )}
          {activeQuasiExhibit && (
            <>
              <p className={styles.caption}>{activeQuasiExhibit.caption}</p>
              <div className={styles.tableWrap}>
                <table>
                  <thead>
                    <tr>
                      {activeQuasiExhibit.headers.map(h => (
                        <th key={h} scope="col">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {activeQuasiExhibit.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className={styles.tableNote}>{activeQuasiExhibit.note}</p>
            </>
          )}
          <div className={styles.actions}>
            {onReportInsert && quasiSummary.ebal && (
              <button
                type="button"
                className={styles.primary}
                disabled={insertedEbalSig === quasiSignature}
                onClick={insertEbalFromStrip}
              >
                {insertedEbalSig === quasiSignature ? '已插入熵平衡三线表' : '一键插入熵平衡三线表'}
              </button>
            )}
            {onReportInsert && quasiSummary.rdd && (
              <button
                type="button"
                className={styles.primary}
                disabled={insertedRddSig === quasiSignature}
                onClick={insertRddFromStrip}
              >
                {insertedRddSig === quasiSignature ? '已插入断点回归三线表' : '一键插入断点回归三线表'}
              </button>
            )}
            {quasiSummary.ebalBooktabsMarkdown && (
              <button type="button" onClick={() => copyQuasiTable('ebal')}>
                {copiedQuasiKey === `ebal:${quasiSignature}` ? '已复制熵平衡三线表' : '复制熵平衡三线表'}
              </button>
            )}
            {quasiSummary.rddBooktabsMarkdown && (
              <button type="button" onClick={() => copyQuasiTable('rdd')}>
                {copiedQuasiKey === `rdd:${quasiSignature}` ? '已复制断点回归三线表' : '复制断点回归三线表'}
              </button>
            )}
          </div>
          {quasiStripNotice && (
            <p
              className={quasiStripNotice.tone === 'error' ? styles.error : styles.notice}
              role={quasiStripNotice.tone === 'error' ? 'alert' : 'status'}
            >
              {quasiStripNotice.text}
            </p>
          )}
        </>
      )}
    </details>
    <details
      className={styles.setup}
      data-testid="uplift-qini-targeting-strip"
      aria-label="诚实样本分割异质增益与 Qini 靶向收益速览"
    >
      <summary>
        诚实样本分割异质增益与 Qini 靶向收益速览（
        {upliftSummary
          ? `${upliftSummary.auucBadgeText} · ${upliftSummary.top30BadgeText} · 探索集/诚实集 ${upliftSummary.uplift.nTrain}/${upliftSummary.uplift.nEst}`
          : '待识别至少 3 列数值变量与 24 份有效记录'}
        ）
      </summary>
      {!upliftSummary ? (
        <p className={styles.note}>
          当已载入数据包含至少 3 列可解析数值变量且有效完整样本不少于 24 行时，此处按 Athey–Imbens 分层诚实样本分割规程实时核算样本外 Qini 曲线净面积 AUUC、前 30% 优先预算靶向增益倍数与细分叶节点条件关联效应，并提供一键插入人群细分三线表入口。
        </p>
      ) : (
        <>
          <p className={styles.note}>
            分析对位：{upliftSummary.treatmentLabel} → {upliftSummary.outcomeLabel}（分裂特征：
            {upliftSummary.featureLabels.join('、')}）；{upliftSummary.summaryText}
          </p>
          <div className={styles.actions}>
            <span>{upliftSummary.auucBadgeText}</span>
            <span>{upliftSummary.top30BadgeText}</span>
            <span>
              诚实估计集 n_est = {upliftSummary.uplift.nEst} · 最优覆盖{' '}
              {(upliftSummary.uplift.targetedPopShare * 100).toFixed(1)}%（
              {upliftSummary.uplift.targetedLeafCount}/{upliftSummary.uplift.leafCount} 叶）
            </span>
          </div>
          {numeric.length >= 3 && (
            <div className={styles.actions}>
              <label className={styles.field}>
                靶向干预或高低分组列
                <select
                  aria-label="靶向干预或高低分组列"
                  value={upliftSummary.treatmentCol}
                  onChange={e => {
                    setUpliftTreatmentCol(e.target.value === '' ? null : Number(e.target.value));
                    setUpliftStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== upliftSummary.outcomeCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
              <label className={styles.field}>
                靶向评估结果变量
                <select
                  aria-label="靶向评估结果变量"
                  value={upliftSummary.outcomeCol}
                  onChange={e => {
                    setUpliftOutcomeCol(e.target.value === '' ? null : Number(e.target.value));
                    setUpliftStripNotice(null);
                  }}
                >
                  {numeric
                    .filter(c => c.index !== upliftSummary.treatmentCol)
                    .map(c => (
                      <option key={c.index} value={c.index}>
                        {name(c.index)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          )}
          <p className={styles.caption}>{upliftSummary.uplift.caption}</p>
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  {upliftSummary.uplift.headers.map(h => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {upliftSummary.uplift.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={styles.tableNote}>{upliftSummary.uplift.note}</p>
          <div className={styles.actions}>
            {onReportInsert && (
              <button
                type="button"
                className={styles.primary}
                disabled={insertedUpliftSig === upliftSignature}
                onClick={insertUpliftFromStrip}
              >
                {insertedUpliftSig === upliftSignature ? '已插入靶向增益三线表' : '一键插入靶向增益三线表'}
              </button>
            )}
            <button type="button" onClick={copyUpliftTable}>
              {copiedUpliftKey === upliftSignature ? '已复制靶向增益三线表' : '复制靶向增益三线表'}
            </button>
          </div>
          {upliftStripNotice && (
            <p
              className={upliftStripNotice.tone === 'error' ? styles.error : styles.notice}
              role={upliftStripNotice.tone === 'error' ? 'alert' : 'status'}
            >
              {upliftStripNotice.text}
            </p>
          )}
        </>
      )}
    </details>
    <details
      className={styles.setup}
      data-testid="grand-finals-methods-disclosure"
      open={grandFinalsOpen}
      onToggle={e => setGrandFinalsOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>总决赛冲冠高阶与特种方法（KANO · fsQCA · Bootstrap 中介 · PSM · 事后加权）</summary>
      {grandFinalsOpen && (
        <GrandFinalsMethodsLazy
          table={table}
          profile={profile}
          missingCodes={missingCodes}
          simulated={simulated}
          sourceName={sourceName}
          sourceHash={sourceHash}
          onReportInsert={onReportInsert}
          prepare={prepare}
          context={context}
        />
      )}
    </details>
  </section>;
}
