'use client';
import { useEffect, useMemo, useState } from 'react';
import { detectQualityColumns, likertCandidates, evaluateQuality, exclusionLedger, keptTable, qualityResult, tableCsv, validateRules, type QualityReport, type QualityRules, type RuleId } from '@/lib/data-quality';
import type { QuickFdrSurveySummary } from '@/lib/fdr-and-triangulation-weaver';
import type { FourWaySeMode, QuickFourWaySurveySummary } from '@/lib/fourway-mediation-and-scm-weaver';
import type { MeasurementValidityResult } from '@/lib/psychometric-and-spatial-weaver';
import type { QuickRakingSurveySummary } from '@/lib/raking-and-doubly-robust-weaver';
import type { ReportInsert } from '@/lib/report-insert';
import type { QuickRobustnessSurveySummary } from '@/lib/robustness-and-sensitivity-weaver';
import { auditFourStageCleaningReadiness } from '@/lib/sav-import-handoff';
import type { SurveyTable } from '@/lib/survey-analysis';
import type { CollectionOrigin, QualityOrigin } from '@/lib/survey-collection';
import styles from './QualityPanel.module.css';

type ValidityFromRowsFn = typeof import('@/lib/psychometric-and-spatial-weaver')['computeMeasurementValidityFromSurveyRows'];
type QuickRobustnessFn = typeof import('@/lib/robustness-and-sensitivity-weaver')['computeQuickRobustnessFromSurveyRows'];
type QuickRakingFn = typeof import('@/lib/raking-and-doubly-robust-weaver')['computeQuickRakingFromSurveyRows'];
type QuickFdrFn = typeof import('@/lib/fdr-and-triangulation-weaver')['computeQuickFdrFromSurveyRows'];
type QuickFourWayFn = typeof import('@/lib/fourway-mediation-and-scm-weaver')['computeQuickFourWayFromSurveyRows'];
let cachedValidityFromRows: ValidityFromRowsFn | null = null;
let cachedQuickRobustness: QuickRobustnessFn | null = null;
let cachedQuickRaking: QuickRakingFn | null = null;
let cachedQuickFdr: QuickFdrFn | null = null;
let cachedQuickFourWay: QuickFourWayFn | null = null;

export type QualityConstructGroupSpec = { name: string; colIndices: number[]; itemNames?: string[] };

function inferConstructSpecsFromTable(table: SurveyTable, candidateIndices: readonly number[]): QualityConstructGroupSpec[] {
  const buckets = new Map<string, { colIndices: number[]; itemNames: string[] }>();
  for (const colIdx of candidateIndices) {
    const header = table.headers[colIdx] ?? '';
    const display = (table.columnLabels?.[header] ?? header).trim();
    const subMatch = /^([A-Za-z]+\d+)[_.-]\d+$/u.exec(header.trim());
    const alphaMatch = /^([A-Za-z]{2,16})[_.-]?\d+$/u.exec(header.trim());
    const cjkMatch = /^([\u4e00-\u9fa5]{2,12})[_.-]?\d+$/u.exec(display);
    const prefix = subMatch?.[1] ?? alphaMatch?.[1] ?? cjkMatch?.[1] ?? null;
    if (!prefix) continue;
    const group = buckets.get(prefix) ?? { colIndices: [], itemNames: [] };
    group.colIndices.push(colIdx);
    group.itemNames.push(display || header);
    buckets.set(prefix, group);
  }
  return [...buckets.entries()]
    .filter(([, g]) => g.colIndices.length >= 2)
    .map(([name, g]) => ({ name, colIndices: g.colIndices, itemNames: g.itemNames }));
}

type Props = { table: SurveyTable; sourceName: string; sourceHash: string; simulated: boolean; silicon: boolean; collection?: CollectionOrigin; missingCodes: string[]; continueBlocked?: string; constructGroups?: QualityConstructGroupSpec[]; rakingMarginTargets?: Readonly<Record<number, Readonly<Record<string, number>>>>; fdrSelectedCols?: readonly number[]; fdrAlpha?: number; fourWayCols?: { predictorCol?: number; mediatorCol?: number; outcomeCol?: number; covariateCols?: readonly number[] }; fourWaySeMode?: FourWaySeMode; fourWayAlpha?: number; onApply: (csv: string, name: string, origin: QualityOrigin) => void;
  /** Registers the screening (rules, counts, removal choices) as a report result; absent where there is no report to receive it. */
  onRegister?: (result: ReturnType<typeof qualityResult>) => Promise<boolean>;
  /** Optional report insertion callback for one-click robustness and raking three-line table insertion. */
  onReportInsert?: (insert: ReportInsert) => void };
const DEFAULT_EXCLUDE: RuleId[] = ['duration', 'attention', 'duplicateAnswers'];
// Downloads carry a BOM so spreadsheet software reads UTF-8; the recorded hash covers these exact bytes.
const withBom = (text: string) => '\uFEFF' + text;
function download(text: string, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([withBom(text)], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function sha256(text: string) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** Register rules first, then see which responses they flag; nothing is removed until chosen. */
export default function QualityPanel({ table, sourceName, sourceHash, simulated, silicon, collection, missingCodes, continueBlocked, constructGroups, rakingMarginTargets, fdrSelectedCols, fdrAlpha, fourWayCols, fourWaySeMode, fourWayAlpha, onApply, onRegister, onReportInsert }: Props) {
  const detected = useMemo(() => detectQualityColumns(table), [table]);
  const candidates = useMemo(() => likertCandidates(table, missingCodes), [table, missingCodes]);
  const [validityReady, setValidityReady] = useState(() => cachedValidityFromRows !== null);
  const [robustnessReady, setRobustnessReady] = useState(() => cachedQuickRobustness !== null);
  const [rakingReady, setRakingReady] = useState(() => cachedQuickRaking !== null);
  const [fdrReady, setFdrReady] = useState(() => cachedQuickFdr !== null);
  const [fourWayReady, setFourWayReady] = useState(() => cachedQuickFourWay !== null);
  useEffect(() => {
    let cancelled = false;
    if (!cachedValidityFromRows) {
      import('@/lib/psychometric-and-spatial-weaver')
        .then(mod => {
          cachedValidityFromRows = mod.computeMeasurementValidityFromSurveyRows;
          if (!cancelled) setValidityReady(true);
        })
        .catch(() => {});
    }
    if (!cachedQuickRobustness) {
      import('@/lib/robustness-and-sensitivity-weaver')
        .then(mod => {
          cachedQuickRobustness = mod.computeQuickRobustnessFromSurveyRows;
          if (!cancelled) setRobustnessReady(true);
        })
        .catch(() => {});
    }
    if (!cachedQuickRaking) {
      import('@/lib/raking-and-doubly-robust-weaver')
        .then(mod => {
          cachedQuickRaking = mod.computeQuickRakingFromSurveyRows;
          if (!cancelled) setRakingReady(true);
        })
        .catch(() => {});
    }
    if (!cachedQuickFdr) {
      import('@/lib/fdr-and-triangulation-weaver')
        .then(mod => {
          cachedQuickFdr = mod.computeQuickFdrFromSurveyRows;
          if (!cancelled) setFdrReady(true);
        })
        .catch(() => {});
    }
    if (!cachedQuickFourWay) {
      import('@/lib/fourway-mediation-and-scm-weaver')
        .then(mod => {
          cachedQuickFourWay = mod.computeQuickFourWayFromSurveyRows;
          if (!cancelled) setFourWayReady(true);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, []);
  const [rules, setRules] = useState<QualityRules>(() => ({
    idColumn: detected.id,
    duration: detected.duration === null ? null : { column: detected.duration, mode: 'median-fraction', value: 0.33 },
    straightlining: null, attention: null,
    duplicateIp: null, duplicateAnswers: true,
  }));
  const [likert, setLikert] = useState<number[]>([]);
  const [registered, setRegistered] = useState<{ at: string; key: string; report: QualityReport } | null>(null);
  const [exclude, setExclude] = useState<Set<RuleId>>(new Set(DEFAULT_EXCLUDE));
  const [error, setError] = useState('');
  // The screening registered for the report, keyed by rules and removal choices, so a changed choice can be registered again.
  const [reported, setReported] = useState<string | null>(null), [reporting, setReporting] = useState(false);
  const effective: QualityRules = { ...rules, straightlining: likert.length ? { columns: likert } : null };
  const key = JSON.stringify([effective, missingCodes, sourceHash]);
  const stale = registered !== null && registered.key !== key;
  const issues = validateRules(table, effective);
  const funnelAudit = useMemo(
    () =>
      auditFourStageCleaningReadiness(table, {
        missingCodes,
        likertColumns: likert.length >= 3 ? likert : undefined,
        durationColumn: rules.duration ? rules.duration.column : detected.duration,
        minDurationSeconds: rules.duration?.mode === 'seconds' && rules.duration.value > 0 ? rules.duration.value : null,
        attentionCheck: rules.attention && rules.attention.expected.trim() ? rules.attention : null,
      }),
    [table, missingCodes, likert, rules.duration, rules.attention, detected.duration],
  );
  const resolvedConstructSpecs = useMemo(() => {
    if (constructGroups && constructGroups.filter(g => g.colIndices.length >= 2).length >= 2) {
      return constructGroups.filter(g => g.colIndices.length >= 2);
    }
    return inferConstructSpecsFromTable(table, candidates);
  }, [constructGroups, table, candidates]);
  const validityAudit = useMemo<MeasurementValidityResult | null>(() => {
    if (!validityReady || !cachedValidityFromRows || resolvedConstructSpecs.length < 2 || table.rows.length < 6) {
      return null;
    }
    try {
      return cachedValidityFromRows(table.rows, resolvedConstructSpecs, missingCodes);
    } catch {
      return null;
    }
  }, [validityReady, table.rows, resolvedConstructSpecs, missingCodes]);
  const durationColIndex = rules.duration ? rules.duration.column : detected.duration;
  const robustnessSummary = useMemo<QuickRobustnessSurveySummary | null>(() => {
    if (!robustnessReady || !cachedQuickRobustness || table.rows.length < 20 || table.headers.length < 2) {
      return null;
    }
    try {
      return cachedQuickRobustness(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        ...(durationColIndex !== null ? { durationCol: durationColIndex } : {}),
      });
    } catch {
      return null;
    }
  }, [robustnessReady, table.rows, table.headers, table.columnLabels, missingCodes, durationColIndex]);
  const [insertedWinsorizeSig, setInsertedWinsorizeSig] = useState<string | null>(null);
  const [insertedOsterSig, setInsertedOsterSig] = useState<string | null>(null);
  const [robustCopied, setRobustCopied] = useState(false);
  const [robustNotice, setRobustNotice] = useState('');
  const robustSignature = robustnessSummary
    ? JSON.stringify([
        robustnessSummary.predictorCol,
        robustnessSummary.outcomeCol,
        robustnessSummary.controlCols,
        robustnessSummary.durationCol,
        missingCodes,
        sourceHash,
        table.rows.length,
      ])
    : '';
  const robustnessWarnings = useMemo(
    () => (robustnessSummary ? [...(robustnessSummary.oster?.warnings ?? []), ...robustnessSummary.winsorize.warnings] : []),
    [robustnessSummary],
  );
  async function copyRobustnessMarkdown() {
    if (!robustnessSummary) return;
    const md = robustnessSummary.oster
      ? `${robustnessSummary.oster.markdown}\n\n${robustnessSummary.winsorize.markdown}`
      : robustnessSummary.winsorize.markdown;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
        setRobustCopied(true);
        setRobustNotice('已复制稳健性与未观测混淆核验三线表文本。');
        setTimeout(() => setRobustCopied(false), 1600);
      } else {
        setRobustNotice('当前浏览器环境未开启剪贴板权限，请展开下方表格直接查阅。');
      }
    } catch {
      setRobustCopied(false);
      setRobustNotice('复制稳健性三线表未成功，请重试。');
    }
  }
  async function insertQualityWinsorize() {
    if (!robustnessSummary || !onReportInsert || insertedWinsorizeSig === robustSignature) return;
    const captured = robustSignature;
    try {
      const mod = await import('@/lib/grand-finals-insert');
      const { insert } = await mod.computeAndBuildGrandFinalsBundle(
        {
          method: 'winsorize_subsample_robustness',
          predictorCol: robustnessSummary.predictorCol,
          outcomeCol: robustnessSummary.outcomeCol,
          controlCols: robustnessSummary.controlCols,
          ...(robustnessSummary.durationCol !== null ? { durationCol: robustnessSummary.durationCol } : {}),
        },
        table,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes },
      );
      onReportInsert(insert);
      setInsertedWinsorizeSig(captured);
      setRobustNotice('已插入四规格缩尾稳健性三线表至影响因素章节，可在编辑器中撤销。');
    } catch (e) {
      setRobustNotice(`未能插入稳健性三线表，${(e as Error).message}`);
    }
  }
  async function insertQualityOster() {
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
    try {
      const mod = await import('@/lib/grand-finals-insert');
      const { insert } = await mod.computeAndBuildGrandFinalsBundle(
        {
          method: 'oster_sensitivity_bounds',
          predictorCol: robustnessSummary.predictorCol,
          outcomeCol: robustnessSummary.outcomeCol,
          controlCols: robustnessSummary.controlCols,
        },
        table,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes },
      );
      onReportInsert(insert);
      setInsertedOsterSig(captured);
      setRobustNotice('已插入未观测混淆边界三线表至影响因素章节，可在编辑器中撤销。');
    } catch (e) {
      setRobustNotice(`未能插入混淆边界三线表，${(e as Error).message}`);
    }
  }
  const rakingSummary = useMemo<QuickRakingSurveySummary | null>(() => {
    if (!rakingReady || !cachedQuickRaking || table.rows.length < 15 || table.headers.length < 1) {
      return null;
    }
    try {
      return cachedQuickRaking(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        ...(rakingMarginTargets ? { marginTargets: rakingMarginTargets } : {}),
      });
    } catch {
      return null;
    }
  }, [rakingReady, table.rows, table.headers, table.columnLabels, missingCodes, rakingMarginTargets]);
  const [insertedRakingSig, setInsertedRakingSig] = useState<string | null>(null);
  const [rakingCopied, setRakingCopied] = useState(false);
  const [rakingNotice, setRakingNotice] = useState('');
  const rakingSignature = rakingSummary
    ? JSON.stringify([
        rakingSummary.marginCols,
        rakingSummary.outcomeCol,
        rakingMarginTargets ?? null,
        missingCodes,
        sourceHash,
        table.rows.length,
      ])
    : '';
  async function copyRakingMarkdown() {
    if (!rakingSummary) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rakingSummary.raking.markdown);
        setRakingCopied(true);
        setRakingNotice('已复制事后加权校准与有效样本量三线表文本。');
        setTimeout(() => setRakingCopied(false), 1600);
      } else {
        setRakingNotice('当前浏览器环境未开启剪贴板权限，请展开下方校准表格直接查阅。');
      }
    } catch {
      setRakingCopied(false);
      setRakingNotice('复制事后加权校准三线表未成功，请重试。');
    }
  }
  async function insertQualityRaking() {
    if (!rakingSummary || !onReportInsert || insertedRakingSig === rakingSignature) return;
    const captured = rakingSignature;
    const margins = rakingSummary.marginCols.map((col, idx) => {
      const mSummary = rakingSummary.raking.marginSummaries[idx];
      const targets: Record<string, number> = {};
      for (const catRow of mSummary?.categories ?? []) {
        targets[catRow.category] = Number((catRow.targetShare * 100).toFixed(6));
      }
      return { col, targets };
    });
    try {
      const mod = await import('@/lib/grand-finals-insert');
      const { insert } = await mod.computeAndBuildGrandFinalsBundle(
        {
          method: 'raking_post_stratification',
          margins,
          ...(rakingSummary.outcomeCol !== null ? { outcomeCol: rakingSummary.outcomeCol } : {}),
          populationSource: rakingSummary.raking.populationSource,
          weightBounds: rakingSummary.raking.weightBounds,
        },
        table,
        { name: sourceName, hash: sourceHash, simulated },
        { missingCodes },
      );
      onReportInsert(insert);
      setInsertedRakingSig(captured);
      setRakingNotice('已插入事后加权校准三线表至样本特征章节，可在编辑器中撤销。');
    } catch (e) {
      setRakingNotice(`未能插入事后加权校准三线表，${(e as Error).message}`);
    }
  }
  const fdrSummary = useMemo<QuickFdrSurveySummary | null>(() => {
    if (!fdrReady || !cachedQuickFdr || table.rows.length < 12 || table.headers.length < 3) {
      return null;
    }
    try {
      return cachedQuickFdr(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        ...(fdrSelectedCols ? { selectedCols: fdrSelectedCols } : {}),
        ...(fdrAlpha !== undefined ? { alpha: fdrAlpha } : {}),
      });
    } catch {
      return null;
    }
  }, [fdrReady, table.rows, table.headers, table.columnLabels, missingCodes, fdrSelectedCols, fdrAlpha]);
  const [fdrCopied, setFdrCopied] = useState(false);
  const [fdrNotice, setFdrNotice] = useState('');
  async function copyFdrMarkdown() {
    if (!fdrSummary) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fdrSummary.fdr.markdown);
        setFdrCopied(true);
        setFdrNotice('已复制多重假设检验 FDR 校正三线表文本。');
        setTimeout(() => setFdrCopied(false), 1600);
      } else {
        setFdrNotice('当前浏览器环境未开启剪贴板权限，请展开下方多重校正表格直接查阅。');
      }
    } catch {
      setFdrCopied(false);
      setFdrNotice('复制多重假设检验三线表未成功，请重试。');
    }
  }
  const fourWaySummary = useMemo<QuickFourWaySurveySummary | null>(() => {
    if (!fourWayReady || !cachedQuickFourWay || table.rows.length < 22 || table.headers.length < 3) {
      return null;
    }
    try {
      return cachedQuickFourWay(table.rows, table.headers, {
        columnLabels: table.columnLabels,
        missingCodes,
        ...(fourWayCols ?? {}),
        ...(fourWaySeMode ? { seMode: fourWaySeMode } : {}),
        ...(fourWayAlpha !== undefined ? { alpha: fourWayAlpha } : {}),
      });
    } catch {
      return null;
    }
  }, [fourWayReady, table.rows, table.headers, table.columnLabels, missingCodes, fourWayCols, fourWaySeMode, fourWayAlpha]);
  const [fourWayCopied, setFourWayCopied] = useState(false);
  const [fourWayNotice, setFourWayNotice] = useState('');
  async function copyFourWayMarkdown() {
    if (!fourWaySummary) return;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fourWaySummary.booktabsMarkdown);
        setFourWayCopied(true);
        setFourWayNotice('已复制四向中介与交互分解三线表文本。');
        setTimeout(() => setFourWayCopied(false), 1600);
      } else {
        setFourWayNotice('当前浏览器环境未开启剪贴板权限，请展开下方四向分解表格直接查阅。');
      }
    } catch {
      setFourWayCopied(false);
      setFourWayNotice('复制四向分解三线表未成功，请重试。');
    }
  }
  const columnOptions = table.headers.map((h, i) => <option key={i} value={i}>{table.columnLabels?.[h] ?? h}</option>);

  function run() {
    try { setRegistered({ at: new Date().toISOString(), key, report: evaluateQuality(table, effective, missingCodes) }); setError(''); }
    catch (e) { setError((e as Error).message); }
  }
  const report = registered && !stale ? registered.report : null;
  const kept = report ? keptTable(table, report, exclude) : null;
  async function apply() {
    if (!report || !kept || !registered) return;
    const ledger = exclusionLedger(report, exclude, { sourceName, sourceHash, registeredAt: registered.at, missingCodes });
    onApply(tableCsv(kept.table), `${stem(sourceName)} · 质控后（剔除 ${kept.removed} 行）`, {
      kind: 'quality', parentName: sourceName, parentHash: sourceHash, simulated, silicon, removed: kept.removed, ledgerHash: await sha256(withBom(ledger)),
      rules: report.rules.filter(r => exclude.has(r.id)).map(r => `${r.label}：${r.criterion}`),
      // The rules were evaluated with these codes as missing; the reloaded data keeps them.
      missingCodes: [...missingCodes],
      // Hosted collection data keeps its frozen questionnaire and release identity after QC.
      ...(collection ? { collection } : {}),
    });
  }

  return <section className={styles.panel} aria-label="回收质量控制">
    <header><span className={styles.eyebrow}>数据质量核查</span><h3>回收质量控制</h3><p>先登记规则，再看标记结果。原始数据不变；只有你勾选“剔除”的规则会影响后续分析，剔除台账可下载并放入附录。</p></header>
    <details className={styles.preview} data-testid="four-stage-cleaning-funnel">
      <summary>四阶数据清洗漏斗参考诊断（参考净样本 {funnelAudit.cleanRowCount} / {funnelAudit.totalRows} · 参考有效率 {funnelAudit.effectiveRatePct}%）</summary>
      <div className={styles.report}>
        <p className={styles.registered}>只读参考诊断，不自动剔除或改动任何原始答卷。{funnelAudit.summary}</p>
        <table>
          <thead><tr><th>阶段</th><th>诊断说明</th><th>本阶标记</th><th>新增剔除参考</th><th>阶梯留存参考</th></tr></thead>
          <tbody>
            {funnelAudit.stages.map(s => (
              <tr key={s.id}>
                <td>{s.title}</td>
                <td>{s.detail}</td>
                <td><b>{s.flaggedRows}</b> <small>{s.ratePct}%</small></td>
                <td>{s.incrementalRemovedRows}</td>
                <td>{s.retainedRowsAfterStage}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {funnelAudit.warnings.length > 0 && <ul className={styles.notes}>{funnelAudit.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
      </div>
    </details>
    <details className={styles.preview} data-testid="psychometric-validity-strip" aria-label="潜变量聚合与区分效度实时核验">
      <summary>
        潜变量聚合与区分效度实时核验（CR &gt;= 0.70 · AVE &gt;= 0.50 · Fornell–Larcker · HTMT &lt; 0.85 ·{' '}
        {validityAudit
          ? `${validityAudit.overallValidityPassed ? '全部达标' : '检出效度短板待修正'} · ${validityAudit.constructSummaries.length} 个构念 · n = ${validityAudit.n}`
          : '待识别至少 2 个多题潜变量'}
        ）
      </summary>
      <div className={styles.report}>
        {!validityAudit ? (
          <p className={styles.registered}>
            只读测量效度核验，不改动原始数据。当数据表包含至少 2 个多题量表构念（如前缀分组 SAT1..SAT3、TRU1..TRU3 或在题目对应中完成多构念关联）且有效完整样本不少于 6 份时，此处自动核算组合信度 CR、平均方差萃取出量 AVE、Fornell–Larcker 对角线 √AVE 与异质-单质比率 HTMT。
          </p>
        ) : (
          <>
            <p className={styles.registered}>
              只读测量效度核验（完整有效案例 n = {validityAudit.n}，剔除缺失 {validityAudit.excludedCount} 行）：
              聚合效度 {validityAudit.allConvergentPassed ? '已通过（CR >= 0.70 且 AVE >= 0.50）' : '存在未达标构念'} ·
              Fornell–Larcker {validityAudit.allFornellLarckerPassed ? '已通过（√AVE > |r|）' : '存在跨构念重叠'} ·
              HTMT {validityAudit.allHtmtPassed ? '已通过（HTMT < 0.85）' : '超出 0.85 警戒阈值'}
            </p>
            <table>
              <thead>
                <tr>
                  {validityAudit.headers.map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {validityAudit.rows.map((row, rIdx) => (
                  <tr key={validityAudit.constructSummaries[rIdx]?.name ?? rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {validityAudit.remediationSuggestions.length > 0 && (
              <ul className={styles.notes}>
                {validityAudit.remediationSuggestions.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </details>
    <details className={styles.preview} data-testid="robustness-sensitivity-strip" aria-label="核心结论稳健性与未观测混淆耐受度速览">
      <summary>
        核心结论稳健性与未观测混淆耐受度速览（
        {robustnessSummary
          ? `${robustnessSummary.osterBadgeText} · ${robustnessSummary.winsorizeBadgeText} · n = ${robustnessSummary.n}`
          : '待识别至少 2 列数值变量与 20 份有效记录'}
        ）
      </summary>
      <div className={styles.report}>
        {!robustnessSummary ? (
          <p className={styles.registered}>
            只读稳健性与混淆耐受度速览，不改动原始答卷。当数据表包含至少 2 列可解析数值变量且有效样本不少于 20 行时，此处自动核算 Oster |δ*| 未观测混淆安全裕度与 1%–99% 缩尾四规格方向一致率。
          </p>
        ) : (
          <>
            <p className={styles.registered}>只读稳健性与混淆耐受度核验：{robustnessSummary.summaryText}</p>
            <div className={styles.summary}>
              <div>
                <span>Oster |δ*| 安全裕度</span>
                <strong>
                  {robustnessSummary.oster
                    ? `${robustnessSummary.oster.unboundedDelta ? '>999' : robustnessSummary.oster.absDeltaStar.toFixed(2)} · ${robustnessSummary.oster.robustnessPassed ? '稳健达标' : '敏感待审'}`
                    : '待补控制列'}
                </strong>
              </div>
              <div>
                <span>1%–99% 缩尾四规格方向一致率</span>
                <strong>
                  {(robustnessSummary.winsorize.directionConsistencyRate * 100).toFixed(0)}%（{robustnessSummary.winsorize.directionConsistentCount}/4）
                </strong>
              </div>
              <div>
                <span>最大相对偏移幅度</span>
                <strong>{robustnessSummary.winsorize.maxRelativeShiftPct.toFixed(1)}%</strong>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  {robustnessSummary.winsorize.headers.map(h => (
                    <th key={h}>{h}</th>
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
            {robustnessWarnings.length > 0 && (
              <ul className={styles.notes}>
                {robustnessWarnings.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button type="button" onClick={copyRobustnessMarkdown}>
                {robustCopied ? '已复制稳健性三线表' : '复制稳健性三线表'}
              </button>
              {onReportInsert && (
                <button
                  type="button"
                  className={styles.primary}
                  disabled={insertedWinsorizeSig === robustSignature}
                  onClick={insertQualityWinsorize}
                >
                  {insertedWinsorizeSig === robustSignature ? '已插入稳健性三线表' : '一键插入稳健性三线表'}
                </button>
              )}
              {onReportInsert && robustnessSummary.oster && robustnessSummary.controlCols.length >= 1 && (
                <button
                  type="button"
                  disabled={insertedOsterSig === robustSignature}
                  onClick={insertQualityOster}
                >
                  {insertedOsterSig === robustSignature ? '已插入混淆边界三线表' : '一键插入混淆边界三线表'}
                </button>
              )}
              {robustNotice && <span className={styles.hint} role="status">{robustNotice}</span>}
            </div>
          </>
        )}
      </div>
    </details>
    <details className={styles.preview} data-testid="raking-representativeness-strip" aria-label="样本结构事后加权校准与 Kish 有效样本量速览">
      <summary>
        样本结构事后加权校准与 Kish 有效样本量速览（
        {rakingSummary
          ? `${rakingSummary.deffBadgeText} · ${rakingSummary.nEffBadgeText} · ${rakingSummary.convergenceBadgeText}`
          : '待识别至少 1 列人口学分层变量与 15 份有效记录'}
        ）
      </summary>
      <div className={styles.report}>
        {!rakingSummary ? (
          <p className={styles.registered}>
            只读事后加权校准与代表性损耗速览，不修改原始答卷。当数据表包含至少 1 列分类分层变量（如年龄、性别、学历、片区等 2 至 6 类字段）且有效样本不少于 15 行时，此处实时核算加权设计效应 Deff_w、Kish 有效样本量 n_eff 与最大分层偏差收敛状态。
          </p>
        ) : (
          <>
            <p className={styles.registered}>只读事后加权校准核验：{rakingSummary.summaryText}</p>
            <div className={styles.summary}>
              <div>
                <span>加权设计效应 Deff_w</span>
                <strong>{rakingSummary.raking.deffW.toFixed(3)}</strong>
              </div>
              <div>
                <span>Kish 有效样本量 n_eff</span>
                <strong>
                  {rakingSummary.raking.nEff.toFixed(1)} / {rakingSummary.n}
                </strong>
              </div>
              <div>
                <span>最大分层偏差收敛</span>
                <strong>
                  {rakingSummary.raking.maxPreRakingAbsDiffPct.toFixed(1)}% → {rakingSummary.raking.maxPostRakingAbsDiffPct.toFixed(2)}%
                </strong>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  {rakingSummary.raking.headers.map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rakingSummary.raking.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {rakingSummary.raking.warnings.length > 0 && (
              <ul className={styles.notes}>
                {rakingSummary.raking.warnings.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button type="button" onClick={copyRakingMarkdown}>
                {rakingCopied ? '已复制加权校准三线表' : '复制加权校准三线表'}
              </button>
              {onReportInsert && (
                <button
                  type="button"
                  className={styles.primary}
                  disabled={insertedRakingSig === rakingSignature}
                  onClick={insertQualityRaking}
                >
                  {insertedRakingSig === rakingSignature ? '已插入事后加权校准三线表' : '一键插入事后加权校准三线表'}
                </button>
              )}
              {rakingNotice && <span className={styles.hint} role="status">{rakingNotice}</span>}
            </div>
          </>
        )}
      </div>
    </details>
    <details className={styles.preview} data-testid="fdr-multiplicity-strip" aria-label="多重假设检验族系误差校正速览">
      <summary>
        多重假设检验 Benjamini–Hochberg FDR 校正速览（
        {fdrSummary
          ? `${fdrSummary.naiveVsBhBadgeText} · ${fdrSummary.filterNoticeText} · n = ${fdrSummary.n}`
          : '待识别至少 3 列量表指标与 12 份有效记录'}
        ）
      </summary>
      <div className={styles.report}>
        {!fdrSummary ? (
          <p className={styles.registered}>
            只读多重检验族系误差校正速览，不改动原始答卷。当数据表包含至少 3 列可解析数值量表指标且有效样本不少于 12 行时，此处自动构建成对关联检验族，实时对比朴素 p &lt; 0.05 与 BH FDR q &lt; 0.05 稳健保留数并提示假阳性膨胀过滤情况。
          </p>
        ) : (
          <>
            <p className={styles.registered}>只读多重假设检验族系误差核验：{fdrSummary.summaryText}</p>
            <div className={styles.summary}>
              <div>
                <span>朴素 p &lt; 0.05 显著数</span>
                <strong>
                  {fdrSummary.fdr.naiveSignificantCount} / {fdrSummary.m}
                </strong>
              </div>
              <div>
                <span>BH FDR q &lt; 0.05 稳健保留数</span>
                <strong>
                  {fdrSummary.fdr.fdrSignificantCount} / {fdrSummary.m}
                </strong>
              </div>
              <div>
                <span>假阳性膨胀过滤提示</span>
                <strong>{fdrSummary.fdr.falsePositiveFilteredCount} 项过滤</strong>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  {fdrSummary.fdr.headers.map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fdrSummary.fdr.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {fdrSummary.fdr.warnings.length > 0 && (
              <ul className={styles.notes}>
                {fdrSummary.fdr.warnings.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button type="button" onClick={copyFdrMarkdown}>
                {fdrCopied ? '已复制多重校正三线表' : '复制多重校正三线表'}
              </button>
              {fdrNotice && <span className={styles.hint} role="status">{fdrNotice}</span>}
            </div>
          </>
        )}
      </div>
    </details>
    <details className={styles.preview} data-testid="fourway-mediation-strip" aria-label="核心体验与满意度四向中介交互分解速览">
      <summary>
        核心体验与满意度四向中介交互分解速览（
        {fourWaySummary
          ? `${fourWaySummary.cdeBadgeText} · ${fourWaySummary.intRefBadgeText} · ${fourWaySummary.intMedBadgeText} · ${fourWaySummary.pieBadgeText} · ${fourWaySummary.interactionBadgeText} · n = ${fourWaySummary.nValid}`
          : '待识别至少 3 列量表指标与 22 份有效记录'}
        ）
      </summary>
      <div className={styles.report}>
        {!fourWaySummary ? (
          <p className={styles.registered}>
            只读四向中介与交互分解速览，不改动原始答卷。当数据表包含至少 3 列可解析量表或数值变量且有效样本不少于 22 行时，此处按 VanderWeele 四向分解框架实时核算受控直接效应 CDE、参考交互效应 INT_ref、中介交互效应 INT_med 与纯间接效应 PIE 占比，并核验自变量与中介变量交互显著性及正负遮掩保护。
          </p>
        ) : (
          <>
            <p className={styles.registered}>只读四向中介与交互机制核验：{fourWaySummary.summaryText}</p>
            <div className={styles.summary}>
              <div>
                <span>受控直接效应 CDE</span>
                <strong>{fourWaySummary.fourWay.cde.estimate.toFixed(3)}</strong>
              </div>
              <div>
                <span>参考与中介交互 INT_ref / INT_med</span>
                <strong>
                  {fourWaySummary.fourWay.intRef.estimate.toFixed(3)} / {fourWaySummary.fourWay.intMed.estimate.toFixed(3)}
                </strong>
              </div>
              <div>
                <span>纯间接效应 PIE</span>
                <strong>{fourWaySummary.fourWay.pie.estimate.toFixed(3)}</strong>
              </div>
              <div>
                <span>总间接 / 总交互占比</span>
                <strong>
                  {fourWaySummary.fourWay.proportionReportable &&
                  fourWaySummary.fourWay.pai !== null &&
                  fourWaySummary.fourWay.paInt !== null
                    ? `${(fourWaySummary.fourWay.pai * 100).toFixed(1)}% / ${(fourWaySummary.fourWay.paInt * 100).toFixed(1)}%`
                    : '遮掩抵消保护'}
                </strong>
              </div>
            </div>
            <table>
              <thead>
                <tr>
                  {fourWaySummary.fourWay.headers.map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fourWaySummary.fourWay.rows.map((row, rIdx) => (
                  <tr key={rIdx}>
                    {row.map((cell, cIdx) => (
                      <td key={cIdx}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {fourWaySummary.fourWay.warnings.length > 0 && (
              <ul className={styles.notes}>
                {fourWaySummary.fourWay.warnings.map(item => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            <div className={styles.actions}>
              <button type="button" onClick={copyFourWayMarkdown}>
                {fourWayCopied ? '已复制四向分解三线表' : '复制四向分解三线表'}
              </button>
              {fourWayNotice && <span className={styles.hint} role="status">{fourWayNotice}</span>}
            </div>
          </>
        )}
      </div>
    </details>
    <div className={styles.grid}>
      <label>答卷编号列<select value={rules.idColumn ?? ''} onChange={e => setRules(r => ({ ...r, idColumn: e.target.value === '' ? null : Number(e.target.value) }))}><option value="">无（台账只记行号）</option>{columnOptions}</select></label>
      <fieldset className={styles.rule} data-on={!!rules.duration}>
        <legend><label><input type="checkbox" checked={!!rules.duration} onChange={e => setRules(r => ({ ...r, duration: e.target.checked ? { column: detected.duration ?? 0, mode: 'median-fraction', value: 0.33 } : null }))} />作答过快</label></legend>
        {rules.duration && <div className={styles.fields}>
          <select aria-label="作答时长列" value={rules.duration.column} onChange={e => setRules(r => ({ ...r, duration: { ...r.duration!, column: Number(e.target.value) } }))}>{columnOptions}</select>
          <select aria-label="阈值方式" value={rules.duration.mode} onChange={e => setRules(r => ({ ...r, duration: { ...r.duration!, mode: e.target.value as 'median-fraction' | 'seconds', value: e.target.value === 'seconds' ? 60 : 0.33 } }))}><option value="median-fraction">低于中位数的比例</option><option value="seconds">低于固定秒数</option></select>
          <input aria-label="阈值" inputMode="decimal" key={rules.duration.mode} defaultValue={rules.duration.value} onChange={e => setRules(r => ({ ...r, duration: { ...r.duration!, value: Number(e.target.value) } }))} />
        </div>}
        <small>常用做法是低于中位用时的 1/3 视为未认真作答；阈值请在看到结果前确定。</small>
      </fieldset>
      <fieldset className={styles.rule} data-on={likert.length > 0}>
        <legend>直线作答（选择同一量表的题目）</legend>
        {candidates.length ? <div className={styles.chips}>{candidates.map(i => { const h = table.headers[i]; return <label key={i} data-checked={likert.includes(i)}><input type="checkbox" checked={likert.includes(i)} onChange={e => setLikert(v => e.target.checked ? [...v, i] : v.filter(x => x !== i))} />{table.columnLabels?.[h] ?? h}</label>; })}</div> : <small>没有找到取值为少量数字的题目列；量表题须先编码为数字。</small>}
        <small>至少 3 题，最好 5 题以上且含反向题；全部选同一选项的行会被标记。</small>
      </fieldset>
      <fieldset className={styles.rule} data-on={!!rules.attention}>
        <legend><label><input type="checkbox" checked={!!rules.attention} onChange={e => setRules(r => ({ ...r, attention: e.target.checked ? { column: 0, expected: '' } : null }))} />注意力题</label></legend>
        {rules.attention && <div className={styles.fields}>
          <select aria-label="注意力题" value={rules.attention.column} onChange={e => setRules(r => ({ ...r, attention: { ...r.attention!, column: Number(e.target.value) } }))}>{columnOptions}</select>
          <input aria-label="正确答案" placeholder="正确答案（按数据中的取值）" defaultValue={rules.attention.expected} onChange={e => setRules(r => ({ ...r, attention: { ...r.attention!, expected: e.target.value } }))} />
        </div>}
      </fieldset>
      <fieldset className={styles.rule} data-on={!!rules.duplicateIp}>
        <legend><label><input type="checkbox" checked={!!rules.duplicateIp} onChange={e => setRules(r => ({ ...r, duplicateIp: e.target.checked ? { column: detected.ip ?? 0 } : null }))} />同一 IP 重复提交</label></legend>
        {rules.duplicateIp && <div className={styles.fields}><select aria-label="IP 列" value={rules.duplicateIp.column} onChange={e => setRules(r => ({ ...r, duplicateIp: { column: Number(e.target.value) } }))}>{columnOptions}</select></div>}
      </fieldset>
      <fieldset className={styles.rule} data-on={rules.duplicateAnswers}>
        <legend><label><input type="checkbox" checked={rules.duplicateAnswers} onChange={e => setRules(r => ({ ...r, duplicateAnswers: e.target.checked }))} />答案完全重复</label></legend>
        <small>不比较编号、时间、时长和 IP 列。</small>
      </fieldset>
    </div>
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={!!issues.length} onClick={run}>{registered ? '按当前规则重新核查' : '登记规则并核查'}</button>
      {issues.length > 0 && <span className={styles.hint}>{issues[0]}</span>}
      {stale && <span className={styles.hint}>规则已改动，请重新核查；旧结果不再使用。</span>}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {report && kept && <div className={styles.report}>
      <p className={styles.registered}>规则登记于 {new Date(registered!.at).toLocaleString('zh-CN')} · 共 {report.total} 份 · 被任一规则标记 {report.flagged.length} 份</p>
      <table><thead><tr><th>规则</th><th>判定标准</th><th>标记</th><th>处理</th></tr></thead><tbody>
        {report.rules.map(r => <tr key={r.id}><td>{r.label}</td><td>{r.criterion}{r.unparsed ? `；${r.unparsed} 行无法读取` : ''}</td><td><b>{r.flagged}</b> <small>{report.total ? `${(r.flagged / report.total * 100).toFixed(1)}%` : ''}</small></td>
          <td><label className={styles.toggle}><input type="checkbox" checked={exclude.has(r.id)} onChange={e => setExclude(s => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />{exclude.has(r.id) ? '剔除' : '仅标记'}</label></td></tr>)}
      </tbody></table>
      <div className={styles.summary}><div><span>保留</span><strong>{report.total - kept.removed}</strong></div><div><span>剔除</span><strong>{kept.removed}</strong></div><div><span>有效率</span><strong>{report.total ? `${((report.total - kept.removed) / report.total * 100).toFixed(1)}%` : '—'}</strong></div></div>
      {report.notes.length > 0 && <ul className={styles.notes}>{report.notes.map(n => <li key={n}>{n}</li>)}</ul>}
      {report.flagged.length > 0 && <details className={styles.preview}><summary>查看被标记的答卷（前 50 行）</summary><table><thead><tr><th>原表行号</th><th>答卷编号</th><th>触发规则</th></tr></thead><tbody>{report.flagged.slice(0, 50).map(f => <tr key={f.row}><td>{f.row}</td><td>{f.id || '—'}</td><td>{f.reasons.map(id => report.rules.find(r => r.id === id)?.label).join('、')}</td></tr>)}</tbody></table></details>}
      <div className={styles.actions}>
        <button type="button" onClick={() => download(exclusionLedger(report, exclude, { sourceName, sourceHash, registeredAt: registered!.at, missingCodes }), `${stem(sourceName)}-剔除台账.csv`, 'text/csv;charset=utf-8')}>下载剔除台账</button>
        <button type="button" onClick={() => download(tableCsv(kept.table), `${stem(sourceName)}-质控后.csv`, 'text/csv;charset=utf-8')}>下载质控后数据</button>
        {onRegister && <button type="button" disabled={reporting || reported === `${key}|${[...exclude].sort().join(',')}`} onClick={() => { const choice = `${key}|${[...exclude].sort().join(',')}`; setReporting(true); void onRegister(qualityResult(report, exclude, kept.removed)).then(ok => { if (ok) setReported(choice); }).finally(() => setReporting(false)); }}>{reporting ? '正在登记…' : reported === `${key}|${[...exclude].sort().join(',')}` ? '已登记为报告结果' : '登记为报告结果'}</button>}
        <button type="button" className={styles.primary} disabled={!kept.removed || !kept.table.rows.length || !!continueBlocked} onClick={() => void apply()}>以质控后数据继续分析</button>
      </div>
      {continueBlocked && <p className={styles.hint}>{continueBlocked}</p>}
      {!continueBlocked && kept.removed > 0 && !kept.table.rows.length && <p className={styles.hint}>所选剔除规则会移除全部答卷。请把部分规则改为“仅标记”，或回到阈值设置重新登记。</p>}
    </div>}
  </section>;
}
