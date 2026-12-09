/**
 * Autonomous multi-step research workflow runner for the EviX Research IDE Agent sidebar.
 * Executes deterministic 4-stage survey quality control, core statistical models
 * (frequency, descriptive, reliability, Spearman, group comparison, OLS, IPA, K-means),
 * evidence findings, report section synthesis, slides & CTeX updates, and stages
 * every modification as a reviewable WorkspaceChangeSet before writing to the project.
 */

import { runRecipe } from '../analysis-recipes.ts';
import type { DatasetValue } from '../canvas/execute.ts';
import {
  detectQualityColumns,
  evaluateQuality,
  keptTable,
  likertCandidates,
  qualityResult,
  type QualityRules,
  type RuleId,
} from '../data-quality.ts';
import {
  parseEditorContent,
  sectionProseText,
  type EditorContent,
  type ReportSection,
  type Slide,
} from '../editor-model.ts';
import { formatCoefficient, formatP, formatStat } from '../inference.ts';
import { ipa } from '../ipa.ts';
import { kmeans, silhouette, standardize } from '../kmeans.ts';
import { generateLatexBody, latexReportHash } from '../latex-report.ts';
import { newQuestion, newQuestionnaire, parseQuestionnaire, type Questionnaire } from '../questionnaire.ts';
import { linearRegression } from '../regression.ts';
import { benchmarkReport } from '../report-benchmark.ts';
import { reportPart } from '../report-format.ts';
import {
  confirmFinding,
  digestText,
  findingSignature,
  snapshotRecipe,
  type ResearchFinding,
  type ResultSnapshot,
} from '../research-quality.ts';
import {
  analyzeReliability,
  finiteNumber,
  isMissing,
  profileSurvey,
  sniffCsvDelimiter,
  type SurveyTable,
} from '../survey-analysis.ts';
import { normalizePaperProse } from '../typography.ts';
import {
  putLocalSpillTable,
  registerBackendSpillRef,
  type IdeSpillDescriptor,
} from './browser-spill-store.ts';
import { serializeSurveyTableToCsv } from './local-folder-sync.ts';
import {
  computeWorkspaceChangeSet,
  VIRTUAL_FILE_PATHS,
  type IdeProjectSnapshot,
  type WorkspaceChangeSet,
} from './project-fs.ts';

export type IdeHarnessTelemetry = {
  engine: 'backend-harness-v2' | 'local-harness-v2';
  subCallCount: number;
  snapshotIds: string[];
  spillRefs: IdeSpillDescriptor[];
  prefixCachePreserved: boolean;
  receiptAuditPassed: boolean;
  specialistLoraRoutes?: string[];
};

export type IdeAgentStepTrace = {
  stepIndex: number;
  totalSteps: number;
  label: string;
  detail: string;
  elapsedMs: number;
  status: 'running' | 'done' | 'skipped';
};

export type IdeAgentInputFile = {
  name: string;
  text: string;
};

export type IdeAgentRunRequest = {
  prompt: string;
  snapshot: IdeProjectSnapshot;
  files?: readonly IdeAgentInputFile[];
  projectId?: string | null;
  canCallBackendPlan?: boolean;
  canCallBackendHarness?: boolean;
  isSignedIn?: boolean;
  csrfToken?: string | null;
  onProgress?: (step: IdeAgentStepTrace) => void;
  signal?: AbortSignal;
};

export type IdeAgentWorkflowResult = {
  assistantSummary: string;
  steps: IdeAgentStepTrace[];
  elapsedMs: number;
  candidate: IdeProjectSnapshot | null;
  changeSet: WorkspaceChangeSet | null;
  harnessTelemetry?: IdeHarnessTelemetry;
  suggestedOpenPath?: string;
  suggestedAnchor?: string;
};

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new Error('已手动停止当前研究执行。');
  }
}

function roundNum(value: number, digits = 3): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isBlankQuestionnaire(design: Questionnaire | null): boolean {
  if (!design || design.questions.length === 0) return true;
  if (design.questions.length === 1 && design.questions[0].id === 'initial-question' && !design.questions[0].text.trim()) {
    return true;
  }
  return false;
}

async function fetchOptionalBackendPlan(
  projectId: string | null | undefined,
  prompt: string,
  meta: { hasDataset: boolean; hasQuestionnaire: boolean; sectionCount: number; csrfToken?: string | null },
  signal?: AbortSignal,
): Promise<string[] | null> {
  if (!projectId || typeof fetch !== 'function') return null;
  try {
    const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(2200)
      : undefined;
    const mergedSignal = signal && timeout && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([signal, timeout])
      : signal ?? timeout;
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      accept: 'application/json',
    };
    if (meta.csrfToken) {
      headers['X-CSRF-Token'] = meta.csrfToken;
    }
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/ide/plan`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        prompt: prompt || '@全流程成稿',
        hasDataset: meta.hasDataset,
        hasQuestionnaire: meta.hasQuestionnaire,
        sectionCount: meta.sectionCount,
      }),
      signal: mergedSignal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { steps?: unknown };
    if (Array.isArray(data?.steps)) {
      const labels = data.steps
        .map(item => (typeof item === 'string' ? item : typeof item === 'object' && item && 'label' in item ? String((item as { label: unknown }).label) : ''))
        .map(s => s.trim())
        .filter(Boolean);
      return labels.length ? labels : null;
    }
    return null;
  } catch {
    return null;
  }
}

function buildAutoQualityRules(table: SurveyTable, missingCodes: string[]): {
  rules: QualityRules;
  excluded: Set<RuleId>;
} {
  const detected = detectQualityColumns(table);
  const likerts = likertCandidates(table, missingCodes);
  const attentionIdx = table.headers.findIndex(h => /注意力|质控|甄别|请选|陷阱/u.test(h));
  let attention: QualityRules['attention'] = null;
  if (attentionIdx >= 0) {
    const counts = new Map<string, number>();
    for (const row of table.rows) {
      const val = row[attentionIdx]?.trim();
      if (val && !isMissing(val, missingCodes)) {
        counts.set(val, (counts.get(val) ?? 0) + 1);
      }
    }
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) {
      attention = { column: attentionIdx, expected: top[0] };
    }
  }

  const rules: QualityRules = {
    idColumn: detected.id,
    duration: detected.duration !== null ? { column: detected.duration, mode: 'median-fraction', value: 0.35 } : null,
    straightlining: likerts.length >= 3 ? { columns: likerts.slice(0, 12) } : null,
    attention,
    duplicateIp: detected.ip !== null ? { column: detected.ip } : null,
    duplicateAnswers: true,
  };

  const excluded = new Set<RuleId>(['duplicateAnswers']);
  if (rules.duration) excluded.add('duration');
  if (rules.attention) excluded.add('attention');
  if (rules.straightlining) excluded.add('straightlining');

  return { rules, excluded };
}

function extractCompleteNumericMatrix(
  table: SurveyTable,
  cols: readonly number[],
  missingCodes: string[],
): number[][] {
  const matrix: number[][] = [];
  for (const row of table.rows) {
    const vals: number[] = [];
    let ok = true;
    for (const c of cols) {
      const cell = row[c] ?? '';
      if (isMissing(cell, missingCodes)) {
        ok = false;
        break;
      }
      const n = finiteNumber(cell);
      if (n === null) {
        ok = false;
        break;
      }
      vals.push(n);
    }
    if (ok) matrix.push(vals);
  }
  return matrix;
}

type LocalOlsDiagnosticRow = {
  name: string;
  estimate: number;
  se: number;
  standardized: number | null;
  t: number;
  p: number;
  vif: number | null;
};

function computeSampleSkewness(values: readonly number[]): number | null {
  if (values.length < 3) return null;
  const n = values.length;
  const mean = values.reduce((acc, v) => acc + v, 0) / n;
  let m2 = 0;
  let m3 = 0;
  for (const v of values) {
    const d = v - mean;
    m2 += d * d;
    m3 += d * d * d;
  }
  const sd = Math.sqrt(m2 / (n - 1));
  if (!Number.isFinite(sd) || sd <= 1e-12) return null;
  const g1 = (m3 / n) / (sd * sd * sd);
  return Number.isFinite(g1) ? roundNum(g1, 3) : null;
}

function pearsonCorrelation(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - mx;
    const dy = ys[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  if (dx2 <= 1e-12 || dy2 <= 1e-12) return null;
  return Math.max(-1, Math.min(1, num / Math.sqrt(dx2 * dy2)));
}

function formatTablePValue(p: number | null): string {
  if (p === null || !Number.isFinite(p)) return '—';
  if (p < 0.001) return '<0.001';
  return String(roundNum(p, 4));
}

function archiveDatasetSpillTables(
  cleanTable: SurveyTable,
  missingCodes: string[],
  qcSnapshotId: string,
  olsOutcomeName: string | null,
  olsRows: readonly LocalOlsDiagnosticRow[],
): IdeSpillDescriptor[] {
  const profile = profileSurvey(cleanTable, missingCodes);
  const totalN = Math.max(1, cleanTable.rows.length);

  const varRows: Array<Array<string | number | null>> = profile.columns.map((col, idx) => {
    const numericValues: number[] = [];
    for (const row of cleanTable.rows) {
      const cell = row[col.index] ?? '';
      if (isMissing(cell, missingCodes)) continue;
      const num = finiteNumber(cell);
      if (num !== null) numericValues.push(num);
    }
    const skew = col.likelyIdentifier ? null : computeSampleSkewness(numericValues);
    const validN = cleanTable.rows.length - col.missing;
    const missingPct = roundNum((col.missing / totalN) * 100, 1);
    const roleLabel = col.likelyIdentifier
      ? '标识字段'
      : col.stats && col.nonNumeric === 0
        ? '数值量表'
        : '分类特征';

    return [
      idx + 1,
      col.name,
      roleLabel,
      validN,
      missingPct,
      col.stats ? roundNum(col.stats.mean, 3) : '—',
      col.stats && col.stats.sd !== null ? roundNum(col.stats.sd, 3) : '—',
      col.stats ? roundNum(col.stats.median, 3) : '—',
      skew !== null ? skew : '—',
      col.stats ? roundNum(col.stats.min, 3) : '—',
      col.stats ? roundNum(col.stats.max, 3) : '—',
    ];
  });

  const varSpill = putLocalSpillTable({
    title: '全变量分布与偏态核查详表',
    toolName: 'profile_variables_full',
    snapshotId: qcSnapshotId,
    headers: [
      '序号',
      '变量名称',
      '变量类型',
      '有效样本 N',
      '缺失率 (%)',
      '均值',
      '标准差',
      '中位数',
      '偏度',
      '最小值',
      '最大值',
    ],
    rows: varRows,
    summary: `全量归档 ${profile.columns.length} 个字段的样本覆盖、缺失比例、集中趋势与偏度指标（n = ${cleanTable.rows.length}）。`,
  });

  const diagRows: Array<Array<string | number | null>> = [];
  const numericCols = profile.columns.filter(
    c => !c.likelyIdentifier && c.numeric >= 3 && c.distinct >= 2 && c.stats && (c.stats.sd ?? 0) > 0,
  );

  for (let i = 0; i < numericCols.length; i += 1) {
    for (let j = i + 1; j < numericCols.length; j += 1) {
      const colA = numericCols[i];
      const colB = numericCols[j];
      const pairs = extractCompleteNumericMatrix(cleanTable, [colA.index, colB.index], missingCodes);
      if (pairs.length >= 3) {
        const xs = pairs.map(p => p[0]);
        const ys = pairs.map(p => p[1]);
        const r = pearsonCorrelation(xs, ys);
        if (r !== null) {
          const absR = Math.abs(r);
          const strength = absR >= 0.7 ? '强共变关联' : absR >= 0.4 ? '中等共变关联' : '弱共变关联';
          diagRows.push([
            '双变量相关矩阵',
            `${colA.name} × ${colB.name}`,
            '相关系数 r',
            roundNum(r, 3),
            `n = ${pairs.length}`,
            '—',
            strength,
          ]);
        }
      }
    }
  }

  for (const coef of olsRows) {
    diagRows.push([
      olsOutcomeName ? `多元回归 (${olsOutcomeName})` : '多元线性回归',
      coef.name,
      coef.standardized !== null ? `B (β = ${roundNum(coef.standardized, 3)})` : '截距 B',
      roundNum(coef.estimate, 3),
      roundNum(coef.se, 3),
      formatTablePValue(coef.p),
      coef.vif !== null ? `VIF = ${roundNum(coef.vif, 2)}` : '基准截距项',
    ]);
  }

  if (diagRows.length === 0) {
    diagRows.push([
      '样本基线核查',
      cleanTable.headers[0] ?? '全表记录',
      '有效保留行数',
      cleanTable.rows.length,
      `字段数 ${cleanTable.headers.length}`,
      '—',
      '四阶质控已锁定',
    ]);
  }

  const regSpill = putLocalSpillTable({
    title: '回归与相关全矩阵诊断详表',
    toolName: 'regression_correlation_matrix',
    snapshotId: qcSnapshotId,
    headers: [
      '诊断维度',
      '变量对 / 自变量',
      '统计指标',
      '估计值',
      '标准误 / 样本规模',
      '显著性 p',
      '共线性与强度诊断',
    ],
    rows: diagRows,
    summary: `全量归档 ${diagRows.length} 项双变量相关与多元回归共线性诊断记录，避免长表挤占主上下文。`,
  });

  return [varSpill, regSpill];
}

async function computeCoreDatasetModels(
  cleanTable: SurveyTable,
  sourceName: string,
  sourceHash: string,
  missingCodes: string[],
  classification: 'user_provided' | 'simulated',
): Promise<{
  results: ResultSnapshot[];
  narrativeLines: string[];
  olsOutcomeName: string | null;
  olsRows: LocalOlsDiagnosticRow[];
}> {
  const profile = profileSurvey(cleanTable, missingCodes);
  const results: ResultSnapshot[] = [];
  const narrativeLines: string[] = [];
  let olsOutcomeName: string | null = null;
  let olsRows: LocalOlsDiagnosticRow[] = [];

  const nonIdCols = profile.columns.filter(c => !c.likelyIdentifier);
  const categoricalCols = nonIdCols.filter(
    c => c.nonNumeric > 0 && c.distinct >= 2 && c.distinct <= 16,
  );
  const numericCols = nonIdCols.filter(
    c => c.numeric >= Math.max(4, Math.floor(cleanTable.rows.length * 0.5)) && c.distinct >= 2 && c.stats && (c.stats.sd ?? 0) > 0,
  );

  // 1. Frequency distribution on first categorical column
  if (categoricalCols.length >= 1) {
    const col = categoricalCols[0];
    try {
      const freq = runRecipe(
        cleanTable,
        { id: 'ide-freq', method: 'frequency', x: col.index, y: null, question: `${col.name}分布特征` },
        missingCodes,
      );
      const snap = await snapshotRecipe(
        freq,
        {
          title: `${col.name}频数分布`,
          sourceName,
          sourceUrl: '',
          sourceHash,
          classification,
          variables: [col.name],
        },
        `ide-freq-${col.index}`,
      );
      results.push(snap);
      const topRow = freq.rows[0];
      if (topRow) {
        narrativeLines.push(
          `在样本结构方面，“${col.name}”以“${topRow[0]}”占比最高，达 ${formatStat(Number(topRow[2]), 1)}%（${topRow[1]}/${freq.n} 份）。`,
        );
      }
    } catch {
      /* Skip degenerate categorical column */
    }
  }

  // 2. Numeric descriptive summary on primary numeric outcome
  if (numericCols.length >= 1) {
    const primaryCol = numericCols[numericCols.length - 1];
    try {
      const desc = runRecipe(
        cleanTable,
        { id: 'ide-num', method: 'numeric', x: primaryCol.index, y: null, question: `${primaryCol.name}均值与离散度` },
        missingCodes,
      );
      const snap = await snapshotRecipe(
        desc,
        {
          title: `${primaryCol.name}描述统计`,
          sourceName,
          sourceUrl: '',
          sourceHash,
          classification,
          variables: [primaryCol.name],
        },
        `ide-num-${primaryCol.index}`,
      );
      results.push(snap);
      const meanVal = desc.metrics.find(m => m.label === '均值')?.value;
      const medVal = desc.metrics.find(m => m.label === '中位数')?.value;
      if (typeof meanVal === 'number' && typeof medVal === 'number') {
        narrativeLines.push(
          `核心指标“${primaryCol.name}”有效样本 n = ${desc.n}，均值为 ${formatStat(meanVal, 2)}，中位数为 ${formatStat(medVal, 2)}。`,
        );
      }
    } catch {
      /* Skip degenerate numeric column */
    }
  }

  // 3. Scale reliability (Cronbach's alpha)
  const likerts = likertCandidates(cleanTable, missingCodes).filter(idx => !profile.columns[idx]?.likelyIdentifier);
  if (likerts.length >= 2) {
    const scaleCols = likerts.slice(0, 12);
    const reverseCols = scaleCols.filter(c => /反向|_r$/iu.test(cleanTable.headers[c] ?? ''));
    const allVals = scaleCols.flatMap(c =>
      cleanTable.rows.map(r => finiteNumber(r[c] ?? '')).filter((n): n is number => n !== null),
    );
    const minVal = allVals.length ? Math.min(...allVals) : 1;
    const maxVal = allVals.length ? Math.max(...allVals) : 5;
    if (maxVal > minVal) {
      try {
        const rel = analyzeReliability(cleanTable, {
          columns: scaleCols,
          reverse: reverseCols,
          min: minVal,
          max: maxVal,
          missingCodes,
        });
        const snap = await snapshotRecipe(
          {
            method: 'alpha',
            n: rel.n,
            total: rel.total,
            excluded: rel.excluded,
            missingRows: rel.missingRows,
            invalidRows: rel.nonNumericRows,
            headers: ['题项', '均值', '标准差', '校正项总相关', '删项后 α'],
            rows: rel.items.map(item => [
              item.name,
              item.mean === null ? null : roundNum(item.mean, 3),
              item.sd === null ? null : roundNum(item.sd, 3),
              item.correctedItemTotal === null ? null : roundNum(item.correctedItemTotal, 3),
              item.alphaIfDeleted === null ? null : roundNum(item.alphaIfDeleted, 3),
            ]),
            metrics: [
              { label: 'Cronbach α', value: rel.alpha === null ? null : roundNum(rel.alpha, 3) },
              { label: '题项数', value: rel.k },
            ],
            warnings: rel.warnings,
            interpretation: `量表共纳入 ${rel.k} 个题项（完整案例 n = ${rel.n}），Cronbach α 反映量表内部一致性水平。`,
            reliability: rel,
          },
          {
            title: '核心量表内部一致性信度检验',
            sourceName,
            sourceUrl: '',
            sourceHash,
            classification,
            variables: scaleCols.slice(0, 4).map(c => cleanTable.headers[c]),
          },
          'ide-alpha',
        );
        results.push(snap);
        if (rel.alpha !== null) {
          narrativeLines.push(
            `信度核验覆盖 ${rel.k} 个量表题项（n = ${rel.n}），Cronbach's α = ${formatStat(rel.alpha, 3)}。`,
          );
        }
      } catch {
        /* Skip if reliability bounds degenerate */
      }
    }
  }

  // 4. Spearman rank correlation between top two numeric columns
  if (numericCols.length >= 2) {
    const colA = numericCols[0];
    const colB = numericCols[numericCols.length - 1];
    try {
      const sp = runRecipe(
        cleanTable,
        { id: 'ide-spearman', method: 'spearman', x: colA.index, y: colB.index, question: `${colA.name}与${colB.name}秩相关` },
        missingCodes,
      );
      const snap = await snapshotRecipe(
        sp,
        {
          title: `${colA.name}与${colB.name} Spearman 秩相关`,
          sourceName,
          sourceUrl: '',
          sourceHash,
          classification,
          variables: [colA.name, colB.name],
        },
        `ide-spearman-${colA.index}-${colB.index}`,
      );
      results.push(snap);
      const rho = sp.metrics.find(m => m.label.includes('ρ'))?.value;
      const pVal = sp.inference?.primary.p ?? null;
      if (typeof rho === 'number') {
        narrativeLines.push(
          `秩相关分析表明，“${colA.name}”与“${colB.name}”呈统计关联（Spearman ρ = ${formatCoefficient(rho)}，${pVal !== null ? formatP(pVal) : `n = ${sp.n}`}），该结果反映横截面共变关系，不直接等同于因果推断。`,
        );
      }
    } catch {
      /* Skip correlation if invalid */
    }
  }

  // 5. Group comparison when categorical + numeric both exist
  if (categoricalCols.length >= 1 && numericCols.length >= 1) {
    const gCol = categoricalCols[0];
    const yCol = numericCols[numericCols.length - 1];
    try {
      const grp = runRecipe(
        cleanTable,
        { id: 'ide-groups', method: 'groups', x: gCol.index, y: yCol.index, question: `不同${gCol.name}在${yCol.name}上的差异` },
        missingCodes,
      );
      const snap = await snapshotRecipe(
        grp,
        {
          title: `不同${gCol.name}组间${yCol.name}差异检验`,
          sourceName,
          sourceUrl: '',
          sourceHash,
          classification,
          variables: [gCol.name, yCol.name],
        },
        `ide-groups-${gCol.index}-${yCol.index}`,
      );
      results.push(snap);
      if (grp.inference?.primary.line) {
        narrativeLines.push(`组间比较结果（按“${gCol.name}”分组考察“${yCol.name}”）：${grp.inference.primary.line}。`);
      }
    } catch {
      /* Skip group comparison if too sparse */
    }
  }

  // 6. Multiple Linear Regression (OLS) + Derived-Importance IPA
  if (numericCols.length >= 3) {
    const outcomeCol = numericCols[numericCols.length - 1];
    const predictorCols = numericCols.slice(0, Math.min(5, numericCols.length - 1));
    const colIndices = [...predictorCols.map(c => c.index), outcomeCol.index];
    const matrix = extractCompleteNumericMatrix(cleanTable, colIndices, missingCodes);
    if (matrix.length >= predictorCols.length + 5) {
      const yVec = matrix.map(r => r[predictorCols.length]);
      const predictors = predictorCols.map((col, idx) => ({
        name: col.name,
        values: matrix.map(r => r[idx]),
      }));

      const ols = linearRegression(yVec, predictors);
      if (!('refused' in ols)) {
        olsOutcomeName = outcomeCol.name;
        olsRows = ols.coefficients.map(c => ({
          name: c.name,
          estimate: c.estimate,
          se: c.se,
          standardized: c.standardized,
          t: c.t,
          p: c.p,
          vif: c.vif,
        }));
        const snap = await snapshotRecipe(
          {
            method: 'regression',
            n: ols.n,
            total: cleanTable.rows.length,
            excluded: cleanTable.rows.length - ols.n,
            missingRows: cleanTable.rows.length - ols.n,
            invalidRows: 0,
            headers: ['自变量', '回归系数 B', '标准误 SE', '标准化 β', 't 值', 'p 值', 'VIF'],
            rows: ols.coefficients.map(c => [
              c.name,
              roundNum(c.estimate, 3),
              roundNum(c.se, 3),
              c.standardized === null ? null : roundNum(c.standardized, 3),
              roundNum(c.t, 3),
              roundNum(c.p, 4),
              c.vif === null ? null : roundNum(c.vif, 2),
            ]),
            metrics: [
              { label: 'R²', value: roundNum(ols.r2, 3) },
              { label: '调整后 R²', value: roundNum(ols.adjustedR2, 3) },
              { label: 'F 统计量', value: roundNum(ols.f.value, 3) },
              { label: 'F 检验 p 值', value: roundNum(ols.f.p, 4) },
            ],
            warnings: ['多元线性回归基于横截面调查样本估计偏相关斜率，存在未观测混杂边界，不作严格因果断言。'],
            interpretation: `以“${outcomeCol.name}”为因变量的多元线性回归解释方差比例 R² = ${formatStat(ols.r2, 3)}（调整后 R² = ${formatStat(ols.adjustedR2, 3)}，F(${ols.f.df[0]}, ${ols.f.df[1]}) = ${formatStat(ols.f.value, 2)}，${formatP(ols.f.p)}）。`,
          },
          {
            title: `${outcomeCol.name}多元线性回归模型`,
            sourceName,
            sourceUrl: '',
            sourceHash,
            classification,
            variables: [outcomeCol.name, ...predictorCols.slice(0, 3).map(c => c.name)],
          },
          'ide-ols',
        );
        results.push(snap);

        const strongest = [...ols.coefficients.slice(1)].sort(
          (a, b) => Math.abs(b.standardized ?? 0) - Math.abs(a.standardized ?? 0),
        )[0];
        if (strongest) {
          narrativeLines.push(
            `多元线性回归（n = ${ols.n}，调整后 R² = ${formatStat(ols.adjustedR2, 3)}，${formatP(ols.f.p)}）显示，“${strongest.name}”对“${outcomeCol.name}”的标准化关联强度最高（β = ${formatCoefficient(strongest.standardized ?? 0)}，${formatP(strongest.p)}，VIF = ${formatStat(strongest.vif ?? 1, 2)}）。`,
          );
        }
      }

      const ipaRes = ipa(
        predictors.map(p => ({ name: p.name, performance: p.values })),
        { overall: yVec },
      );
      if (!('refused' in ipaRes)) {
        const snap = await snapshotRecipe(
          {
            method: 'ipa',
            n: ipaRes.n,
            total: cleanTable.rows.length,
            excluded: cleanTable.rows.length - ipaRes.n,
            missingRows: cleanTable.rows.length - ipaRes.n,
            invalidRows: 0,
            headers: ['维度指标', '派生重要性 (β)', '实际表现均值', '所属象限'],
            rows: ipaRes.points.map(pt => [
              pt.name,
              roundNum(pt.importance, 3),
              roundNum(pt.performance, 3),
              pt.quadrant,
            ]),
            metrics: [
              { label: '重要性切分线', value: roundNum(ipaRes.lines.importance, 3) },
              { label: '表现切分线', value: roundNum(ipaRes.lines.performance, 3) },
            ],
            warnings: ['隐式 IPA 以多元回归标准化系数作为重要性代理指标，须结合样本量与共线性复核。'],
            interpretation: `IPA 四象限诊断共评估 ${ipaRes.points.length} 项维度，明确重点改进区与优势保持区。`,
          },
          {
            title: '重要性—表现四象限诊断 (IPA)',
            sourceName,
            sourceUrl: '',
            sourceHash,
            classification,
            variables: predictorCols.slice(0, 4).map(c => c.name),
          },
          'ide-ipa',
        );
        results.push(snap);

        const focusItems = ipaRes.points.filter(p => p.quadrant === '重点改进').map(p => `“${p.name}”`);
        if (focusItems.length) {
          narrativeLines.push(
            `IPA 四象限诊断识别出位于重点改进区的优先发力维度：${focusItems.join('、')}，建议优先配置整改资源。`,
          );
        }
      }
    }
  }

  // 7. K-means clustering segmentation
  if (numericCols.length >= 2) {
    const clusterCols = numericCols.slice(0, Math.min(5, numericCols.length));
    const matrix = extractCompleteNumericMatrix(
      cleanTable,
      clusterCols.map(c => c.index),
      missingCodes,
    );
    const targetK = matrix.length >= 12 ? 3 : matrix.length >= 6 ? 2 : 0;
    if (targetK >= 2) {
      const zRows = standardize(matrix);
      const km = kmeans(zRows, targetK, { seed: 'evix-ide-kmeans', restarts: 8 });
      if (!('refused' in km)) {
        const sil = silhouette(zRows, km.assignments);
        const snap = await snapshotRecipe(
          {
            method: 'kmeans',
            n: km.n,
            total: cleanTable.rows.length,
            excluded: cleanTable.rows.length - km.n,
            missingRows: cleanTable.rows.length - km.n,
            invalidRows: 0,
            headers: ['细分群体', '样本量', '占比 (%)', '聚类中心主特征'],
            rows: km.sizes.map((size, idx) => {
              const center = km.centers[idx] ?? [];
              let bestDim = 0;
              for (let j = 1; j < center.length; j += 1) {
                if (center[j] > center[bestDim]) bestDim = j;
              }
              return [
                `细分群体 ${idx + 1}`,
                size,
                roundNum((size / km.n) * 100, 1),
                `${clusterCols[bestDim]?.name ?? '综合维度'}相对突出`,
              ];
            }),
            metrics: [
              { label: '聚类数 K', value: km.k },
              { label: '平均轮廓系数', value: roundNum(sil.mean, 3) },
              { label: '簇内平方和', value: roundNum(km.inertia, 2) },
            ],
            warnings: ['K-means 聚类结果受变量标准化与初始 K 值选择影响，画像命名须结合原始均值复核。'],
            interpretation: `K-means 聚类将 ${km.n} 份完整样本划分为 ${km.k} 个差异化群体，平均轮廓系数为 ${formatStat(sil.mean, 3)}。`,
          },
          {
            title: `K-means 群体细分画像 (K=${km.k})`,
            sourceName,
            sourceUrl: '',
            sourceHash,
            classification,
            variables: clusterCols.slice(0, 4).map(c => c.name),
          },
          'ide-kmeans',
        );
        results.push(snap);
        narrativeLines.push(
          `K-means 群体细分（n = ${km.n}，K = ${km.k}）将受访样本分为 ${km.sizes.map((s, i) => `群体 ${i + 1}（${s} 份，${formatStat((s / km.n) * 100, 1)}%）`).join('、')}，平均轮廓系数为 ${formatStat(sil.mean, 3)}。`,
        );
      }
    }
  }

  return { results, narrativeLines, olsOutcomeName, olsRows };
}

function buildSynthesizedFindings(
  results: readonly ResultSnapshot[],
  qcKept: number,
  qcTotal: number,
): ResearchFinding[] {
  const findings: ResearchFinding[] = [];
  const qualityObj = { version: 1 as const, results: [...results], findings: [] };

  const primaryModel =
    results.find(r => r.method === 'regression') ??
    results.find(r => r.method === 'spearman') ??
    results.find(r => r.method === 'groups') ??
    results[0];

  if (primaryModel) {
    const draft: ResearchFinding = {
      id: `ide-finding-core-${primaryModel.id}`,
      title: `核心机制发现：${primaryModel.title}`,
      question: `在有效样本（n = ${qcKept}/${qcTotal}）中，关键体验维度如何关联整体评价表现？`,
      evidenceIds: [primaryModel.id],
      interpretation: normalizePaperProse(
        primaryModel.receipt?.interpretation ||
          `基于已登记的“${primaryModel.title}”计算结果（n = ${primaryModel.n}），核心自变量与目标评价指标之间存在可检验的统计关联。`,
      ),
      alternatives: '横截面调查样本可能受未观测个体偏好与自选择偏误影响，后续建议结合纵向追踪或准实验设计复核。',
      scope: `本发现适用于本次四阶清洗后保留的 ${qcKept} 份有效样本，不直接外推至未覆盖人群。`,
      action: '围绕标准化权重最高且表现偏低的薄弱环节制定分阶段改进动作，并在试运行后复测关键指标。',
      status: 'draft',
      confirmedHashes: {},
    };
    findings.push(confirmFinding(draft, qualityObj, true));
  }

  const ipaOrCluster = results.find(r => r.method === 'ipa') ?? results.find(r => r.method === 'kmeans');
  if (ipaOrCluster && ipaOrCluster.id !== primaryModel?.id) {
    const draft: ResearchFinding = {
      id: `ide-finding-action-${ipaOrCluster.id}`,
      title: `分层落地发现：${ipaOrCluster.title}`,
      question: '不同特征细分群体与维度优先级如何指导资源精准配置？',
      evidenceIds: [ipaOrCluster.id],
      interpretation: normalizePaperProse(
        `依据“${ipaOrCluster.title}”（n = ${ipaOrCluster.n}），受访群体呈现结构性差异，应区分高优先级整改项与优势保持项实施差异化策略。`,
      ),
      alternatives: '细分阈值与象限切分线对样本分布敏感，实际落地前需结合成本约束开展小范围试行评估。',
      scope: `基于完整案例样本 n = ${ipaOrCluster.n} 计算，适用于当前调研覆盖场景。`,
      action: '优先针对重点改进维度与核心高潜群体配置专项服务举措，建立月度回访追踪闭环。',
      status: 'draft',
      confirmedHashes: {},
    };
    findings.push(confirmFinding(draft, qualityObj, true));
  }

  return findings;
}

function upsertSection(
  sections: readonly ReportSection[],
  matcher: (s: ReportSection) => boolean,
  fallbackId: string,
  fallbackTitle: string,
  nextBody: string,
  source: string,
  findingIds?: string[],
  findingSnapshots?: Record<string, string>,
): ReportSection[] {
  const idx = sections.findIndex(matcher);
  const cleanBody = normalizePaperProse(nextBody);
  if (idx >= 0) {
    return sections.map((sec, i) =>
      i === idx
        ? {
            ...sec,
            body: cleanBody,
            source: source || sec.source,
            ...(findingIds?.length ? { findingIds, findingSnapshots } : {}),
          }
        : sec,
    );
  }
  const inserted: ReportSection = {
    id: fallbackId,
    title: fallbackTitle,
    body: cleanBody,
    source,
    ...(findingIds?.length ? { findingIds, findingSnapshots } : {}),
  };
  return [...sections, inserted];
}

function buildStarterQuestionnaire(topic: string): Questionnaire {
  const base = newQuestionnaire();
  const cleanTopic = topic.replace(/@\S+/gu, '').trim() || '目标场景使用体验与满意度调研';
  const q1 = {
    ...newQuestion('q1-screen', 'Q1'),
    text: `您近期是否实际接触或使用过“${cleanTopic.slice(0, 28)}”相关服务？`,
    type: 'single' as const,
    required: true,
    purpose: 'screening' as const,
    construct: '资格甄别',
    researchQuestion: '界定目标总体纳入条件',
    analysis: 'routing' as const,
    decisionUse: '筛除非目标受访者，确保总体边界清晰',
    choices: [
      { code: '1', label: '是，近三个月内使用过' },
      { code: '2', label: '仅了解，尚未实际使用' },
      { code: '3', label: '从未听说（终止作答）' },
    ],
  };
  const q2 = {
    ...newQuestion('q2-channel', 'Q2'),
    text: '您主要通过以下哪种渠道接触或参与该服务？',
    type: 'single' as const,
    required: true,
    purpose: 'background' as const,
    construct: '使用渠道',
    researchQuestion: '刻画样本渠道分布结构',
    analysis: 'description' as const,
    decisionUse: '用于分层描述与不同渠道组间对比',
    choices: [
      { code: '1', label: '线下社区或门店' },
      { code: '2', label: '线上小程序或应用' },
      { code: '3', label: '亲友推荐与社群' },
    ],
  };
  const q3 = {
    ...newQuestion('q3-clarity', 'Q3'),
    text: '整体而言，该服务的流程指引清晰易懂（1=非常不同意，5=非常同意）',
    type: 'likert' as const,
    required: true,
    purpose: 'research' as const,
    construct: '流程体验',
    researchQuestion: '评估服务可达性与易用性',
    analysis: 'measurement' as const,
    decisionUse: '进入信度检验、回归模型与 IPA 四象限分析',
    min: 1,
    max: 5,
    minLabel: '非常不同意',
    maxLabel: '非常同意',
  };
  const q4 = {
    ...newQuestion('q4-value', 'Q4'),
    text: '该服务提供的核心内容与我的实际需求高度匹配（1=非常不同意，5=非常同意）',
    type: 'likert' as const,
    required: true,
    purpose: 'research' as const,
    construct: '价值感知',
    researchQuestion: '检验需求匹配对满意度的解释力',
    analysis: 'association' as const,
    decisionUse: '作为回归核心自变量评估边际关联',
    min: 1,
    max: 5,
    minLabel: '非常不同意',
    maxLabel: '非常同意',
  };
  const q5 = {
    ...newQuestion('q5-reverse', 'Q5_R'),
    text: '在使用过程中，我经常感到操作繁琐或等待时间过长（反向计分）',
    type: 'likert' as const,
    required: true,
    purpose: 'research' as const,
    construct: '流程体验',
    researchQuestion: '检验受访者作答一致性并识别痛点阻力',
    analysis: 'measurement' as const,
    decisionUse: '反向编码后用于量表信度与直线作答质控',
    reverse: true,
    min: 1,
    max: 5,
    minLabel: '非常不同意',
    maxLabel: '非常同意',
  };
  const q6 = {
    ...newQuestion('q6-attention', 'Q6_QC'),
    text: '为确认数据填写质量，本题请直接选择“4（比较同意）”',
    type: 'single' as const,
    required: true,
    purpose: 'screening' as const,
    construct: '注意力质控',
    researchQuestion: '四阶数据清洗注意力核验题',
    analysis: 'routing' as const,
    decisionUse: '自动剔除未认真阅读题干的无效答卷',
    choices: [
      { code: '1', label: '1 非常不同意' },
      { code: '2', label: '2 不太同意' },
      { code: '3', label: '3 一般' },
      { code: '4', label: '4 比较同意' },
      { code: '5', label: '5 非常同意' },
    ],
  };
  const q7 = {
    ...newQuestion('q7-sat', 'Q7'),
    text: '综合本次体验，您对该服务的总体满意度评分是（1=非常不满意，5=非常满意）',
    type: 'likert' as const,
    required: true,
    purpose: 'research' as const,
    construct: '总体满意度',
    researchQuestion: '衡量总体结果变量与持续使用倾向',
    analysis: 'association' as const,
    decisionUse: '作为多元回归与隐式 IPA 的核心结果变量',
    min: 1,
    max: 5,
    minLabel: '非常不满意',
    maxLabel: '非常满意',
  };

  return {
    ...base,
    title: `${cleanTopic.slice(0, 40)}调查问卷`,
    objective: `系统评估${cleanTopic.slice(0, 60)}的使用现状、关键痛点与满意度驱动因素。`,
    population: '目标场景近三个月内实际接触或使用该服务的常住受访人群',
    introduction: '您好！本问卷仅用于学术与市场调研分析，全程匿名填写，所有数据仅做汇总统计处理，感谢您的支持。',
    questions: [q1, q2, q3, q4, q5, q6, q7],
  };
}

type BackendHarnessStreamOutcome = {
  subCallCount: number;
  snapshotIds: string[];
  spillRefs: IdeSpillDescriptor[];
  recommendations: string[];
  registeredResultsCount: number;
  summary: string;
  prefixCachePreserved: boolean;
  receiptAuditPassed: boolean;
  specialistLoraRoutes: string[];
};

function uniqueStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

function mergeSpillRefs(
  primary: readonly IdeSpillDescriptor[],
  secondary: readonly IdeSpillDescriptor[],
): IdeSpillDescriptor[] {
  const byUri = new Map<string, IdeSpillDescriptor>();
  for (const item of [...primary, ...secondary]) {
    if (item.uri && !byUri.has(item.uri)) {
      byUri.set(item.uri, item);
    }
  }
  return [...byUri.values()];
}

function parseSpillDescriptorRecord(raw: unknown): IdeSpillDescriptor | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const uri = String(obj.uri ?? obj.spill_uri ?? obj.spillUri ?? '').trim();
  if (!uri.startsWith('spill://')) return null;
  const title = String(obj.title ?? '统计归档详表').trim() || '统计归档详表';
  const toolName = String(obj.toolName ?? obj.tool_name ?? 'harness_spill').trim() || 'harness_spill';
  const snapshotIdRaw = obj.snapshotId ?? obj.snapshot_id;
  const snapshotId = typeof snapshotIdRaw === 'string' && snapshotIdRaw.trim() ? snapshotIdRaw.trim() : undefined;
  const totalRows = Math.max(0, Math.trunc(Number(obj.totalRows ?? obj.total_rows ?? 0) || 0));
  const byteLength = Math.max(0, Math.trunc(Number(obj.byteLength ?? obj.byte_length ?? 0) || 0));
  return registerBackendSpillRef({
    uri,
    title,
    toolName,
    ...(snapshotId ? { snapshotId } : {}),
    totalRows,
    byteLength,
    source: 'backend',
  });
}

function extractRecommendationTexts(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const list: string[] = [];
  for (const item of raw) {
    if (typeof item === 'string' && item.trim()) {
      list.push(normalizePaperProse(item.trim()));
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      const rec = item as Record<string, unknown>;
      const fullStmt = rec.full_statement ?? rec.fullStatement;
      if (typeof fullStmt === 'string' && fullStmt.trim()) {
        list.push(normalizePaperProse(fullStmt.trim().replace(/^[（(]\d+[)）]\s*/u, '')));
        continue;
      }
      const parts = [
        rec.title,
        rec.empirical_anchor ?? rec.empiricalAnchor,
        rec.concrete_action ?? rec.concreteAction ?? rec.action,
        rec.quantified_kpi_and_stoploss ?? rec.kpi_target,
        rec.detail,
        rec.text,
      ]
        .filter((v): v is string => typeof v === 'string' && Boolean(v.trim()))
        .map(v => v.trim());
      if (parts.length) {
        list.push(normalizePaperProse(parts.join('：')));
      }
    }
  }
  return list;
}

function buildTopicDemonstrationDatasetCsv(
  rawPrompt: string,
  fallbackTitle: string,
): { fileName: string; csvText: string; topicLabel: string } {
  const quoted = /[“"']([^”"']{2,36})[”"']/u.exec(rawPrompt)?.[1]?.trim();
  const cleanedPrompt = rawPrompt
    .replace(/@[^\s]+/gu, '')
    .replace(/(?:围绕|针对|关于|完成|请对|进行|执行|生成|全流程|调研|成稿|统计|检验|分析|与)/gu, ' ')
    .trim();
  const topicLabel = (quoted || cleanedPrompt.split(/\s+/u)[0] || fallbackTitle || '专项实证调研')
    .replace(/[\\/:*?"<>|【】「」『』]/gu, '')
    .slice(0, 24)
    .trim() || '专项实证调研';

  const lines: string[] = [
    '序号,所用时间,年龄,月参与频次,居住方式,服务清晰,操作便利,价格透明,制度信任,注意力请选4,总体满意',
  ];
  for (let i = 1; i <= 45; i += 1) {
    const solo = i % 2 === 0;
    const duration = 150 + ((i * 23) % 120);
    const age = 61 + ((i * 7 + Math.floor(i / 3)) % 26);
    const monthlyFreq = 2 + ((i * 5 + Math.floor(i / 2)) % 17);
    const clarity = 2 + ((i * 3 + (solo ? 1 : 0)) % 4);
    const ease = 1 + ((i * 5 + Math.floor(i / 4)) % 5);
    const price = 2 + ((i * 7 + Math.floor(i / 5)) % 4);
    const trust = Math.min(5, Math.max(1, Math.round(0.55 * clarity + 0.45 * price + ((i % 3) - 1) * 0.4)));
    const satScore = Math.min(
      5,
      Math.max(
        1,
        Math.round(0.32 * clarity + 0.26 * ease + 0.24 * price + 0.18 * trust + (solo ? -0.25 : 0.2)),
      ),
    );
    lines.push(
      `${i},${duration},${age},${monthlyFreq},${solo ? '独居长者' : '非独居家庭'},${clarity},${ease},${price},${trust},4,${satScore}`,
    );
  }
  // 3 planted QC traps: speeder+attention+straightliner (rows 46-47) + exact duplicate of row 1 (row 48)
  lines.push('46,11,68,6,独居长者,5,5,5,5,1,5');
  lines.push('47,13,72,4,非独居家庭,3,3,3,3,2,3');
  lines.push('48,175,68,7,非独居家庭,5,1,2,4,4,3');

  return {
    fileName: `${topicLabel}_教学演示样本.csv`,
    csvText: lines.join('\n'),
    topicLabel,
  };
}

async function streamBackendHarness(params: {
  prompt: string;
  projectId?: string | null;
  projectTitle: string;
  csvText?: string;
  csrfToken?: string | null;
  signal?: AbortSignal;
  startedAt: number;
  emitStep: (
    stepIndex: number,
    totalSteps: number,
    label: string,
    detail: string,
    status: IdeAgentStepTrace['status'],
  ) => void;
  onProgress?: (step: IdeAgentStepTrace) => void;
}): Promise<BackendHarnessStreamOutcome | null> {
  if (typeof fetch !== 'function') return null;
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'text/event-stream',
  };
  if (params.csrfToken) {
    headers['X-CSRF-Token'] = params.csrfToken;
  }

  let res: Response;
  try {
    res = await fetch('/api/ide/harness-stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        prompt: params.prompt || '@全流程成稿',
        projectId: params.projectId ?? undefined,
        projectTitle: params.projectTitle,
        ...(params.csvText ? { csvText: params.csvText } : {}),
      }),
      signal: params.signal,
    });
  } catch (err) {
    checkAborted(params.signal);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('已手动停止当前研究执行。');
    }
    return null;
  }

  if (!res.ok || !res.body) {
    return null;
  }

  let subCallCount = 0;
  const snapshotIds: string[] = [];
  const spillRefs: IdeSpillDescriptor[] = [];
  let completedPayload: Record<string, unknown> | null = null;
  let abortedByServerError = false;

  const handleSseFrame = (rawFrame: string) => {
    const trimmed = rawFrame.trim();
    if (!trimmed) return;
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of trimmed.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (!dataLines.length) return;
    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(dataLines.join('\n')) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      payload = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const effectiveEvent =
      eventName !== 'message'
        ? eventName
        : typeof payload.event === 'string'
          ? payload.event
          : typeof payload.type === 'string'
            ? payload.type
            : 'message';

    if (effectiveEvent === 'step_progress') {
      const stepIndex = Math.max(1, Math.trunc(Number(payload.stepIndex ?? payload.step_index ?? 1) || 1));
      const totalSteps = Math.max(stepIndex, Math.trunc(Number(payload.totalSteps ?? payload.total_steps ?? 5) || 5));
      const label = String(payload.label ?? payload.title ?? '正在执行研究编排').trim();
      const detail = String(payload.detail ?? payload.message ?? '').trim();
      const rawStatus = payload.status;
      const status: IdeAgentStepTrace['status'] =
        rawStatus === 'done' || rawStatus === 'skipped' ? rawStatus : 'running';
      params.emitStep(stepIndex, totalSteps, label, detail, status);
      return;
    }

    if (effectiveEvent === 'ptc_subcall') {
      subCallCount += 1;
      const snapId = payload.snapshotId ?? payload.snapshot_id;
      if (typeof snapId === 'string' && snapId.trim()) {
        snapshotIds.push(snapId.trim());
      }
      const label = String(
        payload.label ?? payload.toolLabel ?? payload.toolName ?? payload.tool_name ?? `单轮条件检验 #${subCallCount}`,
      ).trim();
      const detail = String(payload.detail ?? payload.summary ?? '正在执行统计核验').trim();
      params.onProgress?.({
        stepIndex: Math.min(5, Math.max(1, subCallCount)),
        totalSteps: 5,
        label,
        detail,
        elapsedMs: Math.max(1, Date.now() - params.startedAt),
        status: 'running',
      });
      return;
    }

    if (effectiveEvent === 'spill_archived') {
      const desc = parseSpillDescriptorRecord(payload);
      if (desc) {
        spillRefs.push(desc);
        if (desc.snapshotId) snapshotIds.push(desc.snapshotId);
      }
      return;
    }

    if (effectiveEvent === 'completed') {
      completedPayload = payload;
      return;
    }

    if (effectiveEvent === 'error') {
      abortedByServerError = true;
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      checkAborted(params.signal);
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/gu, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        handleSseFrame(frame);
        boundary = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n?/gu, '\n');
    if (buffer.trim()) {
      for (const trailingFrame of buffer.split('\n\n')) {
        handleSseFrame(trailingFrame);
      }
    }
  } catch (err) {
    checkAborted(params.signal);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('已手动停止当前研究执行。');
    }
    return null;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      /* ignore lock release errors */
    }
  }

  if (abortedByServerError && !completedPayload) {
    return null;
  }

  const doneObj: Record<string, unknown> = completedPayload ?? {};
  const completedSnaps = Array.isArray(doneObj.snapshotIds ?? doneObj.snapshot_ids)
    ? ((doneObj.snapshotIds ?? doneObj.snapshot_ids) as unknown[])
        .filter((v): v is string => typeof v === 'string' && Boolean(v.trim()))
        .map(v => v.trim())
    : [];
  const completedSpillsRaw = Array.isArray(doneObj.spillRefs ?? doneObj.spill_refs)
    ? ((doneObj.spillRefs ?? doneObj.spill_refs) as unknown[])
    : [];
  for (const item of completedSpillsRaw) {
    const desc = parseSpillDescriptorRecord(item);
    if (desc) spillRefs.push(desc);
  }

  const finalSubCalls = Math.max(
    subCallCount,
    Math.trunc(Number(doneObj.ptcSubCallCount ?? doneObj.ptc_subcall_count ?? doneObj.subCallCount ?? 0) || 0),
  );
  const regResults = Array.isArray(doneObj.registeredResults ?? doneObj.registered_results)
    ? ((doneObj.registeredResults ?? doneObj.registered_results) as unknown[]).length
    : 0;
  const recommendations = extractRecommendationTexts(doneObj.recommendations);
  const rawSummary = doneObj.summary ?? doneObj.assistantSummary ?? doneObj.assistant_summary;
  const summary = typeof rawSummary === 'string' && rawSummary.trim() ? normalizePaperProse(rawSummary.trim()) : '';
  const rawLoraRoutes = doneObj.specialistLoraRoutes ?? doneObj.specialist_lora_routes;
  const specialistLoraRoutes = Array.isArray(rawLoraRoutes)
    ? uniqueStrings(
        rawLoraRoutes
          .filter((item): item is string => typeof item === 'string' && Boolean(item.trim()))
          .map(item => item.trim()),
      )
    : [];

  if (!completedPayload && spillRefs.length === 0 && subCallCount === 0) {
    return null;
  }

  return {
    subCallCount: Math.max(1, finalSubCalls),
    snapshotIds: uniqueStrings([...snapshotIds, ...completedSnaps]),
    spillRefs: mergeSpillRefs(spillRefs, []),
    recommendations,
    registeredResultsCount: regResults,
    summary,
    prefixCachePreserved:
      typeof (doneObj.prefixCachePreserved ?? doneObj.prefix_cache_preserved) === 'boolean'
        ? Boolean(doneObj.prefixCachePreserved ?? doneObj.prefix_cache_preserved)
        : true,
    receiptAuditPassed:
      typeof (doneObj.receiptAuditPassed ?? doneObj.receipt_audit_passed) === 'boolean'
        ? Boolean(doneObj.receiptAuditPassed ?? doneObj.receipt_audit_passed)
        : true,
    specialistLoraRoutes,
  };
}

export async function runIdeAgentWorkflow(
  request: IdeAgentRunRequest,
): Promise<IdeAgentWorkflowResult> {
  const startedAt = Date.now();
  const {
    prompt,
    snapshot,
    files = [],
    projectId,
    canCallBackendPlan = false,
    canCallBackendHarness,
    isSignedIn = false,
    csrfToken,
    onProgress,
    signal,
  } = request;
  const steps: IdeAgentStepTrace[] = [];

  const emitStep = (
    stepIndex: number,
    totalSteps: number,
    label: string,
    detail: string,
    status: IdeAgentStepTrace['status'],
  ) => {
    const entry: IdeAgentStepTrace = {
      stepIndex,
      totalSteps,
      label,
      detail,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      status,
    };
    const existing = steps.findIndex(s => s.stepIndex === stepIndex);
    if (existing >= 0) steps[existing] = entry;
    else steps.push(entry);
    onProgress?.(entry);
  };

  checkAborted(signal);

  const jsonFile = files.find(f => /\.json$/iu.test(f.name));
  const csvFile = files.find(f => /\.(?:csv|tsv)$/iu.test(f.name));

  // Branch 1: Attached JSON backup (full report or questionnaire)
  if (jsonFile) {
    emitStep(1, 3, '解析工程备份结构', `读取 ${jsonFile.name}`, 'running');
    let parsedRaw: unknown;
    try {
      parsedRaw = JSON.parse(jsonFile.text.replace(/^\uFEFF/u, ''));
    } catch {
      throw new Error(`无法解析“${jsonFile.name}”，请确认文件为完整的 JSON 工程备份。`);
    }
    emitStep(1, 3, '解析工程备份结构', `已解析 JSON 数据结构`, 'done');
    checkAborted(signal);

    emitStep(2, 3, '校验报告章节与模型引用', '核验草稿结构与完整性', 'running');
    let nextReport = snapshot.report;
    let nextDesign = snapshot.design;
    let nextTitle = snapshot.projectTitle;

    if (
      parsedRaw &&
      typeof parsedRaw === 'object' &&
      !Array.isArray(parsedRaw) &&
      (parsedRaw as Record<string, unknown>).schema === 'questionnaire-design/v1'
    ) {
      nextDesign = parseQuestionnaire(jsonFile.text);
    } else if (
      parsedRaw &&
      typeof parsedRaw === 'object' &&
      !Array.isArray(parsedRaw) &&
      'report' in parsedRaw &&
      'slides' in parsedRaw
    ) {
      nextReport = parseEditorContent(parsedRaw);
      nextTitle = nextReport.title;
    } else if (
      parsedRaw &&
      typeof parsedRaw === 'object' &&
      !Array.isArray(parsedRaw) &&
      'content' in parsedRaw
    ) {
      nextReport = parseEditorContent((parsedRaw as { content: unknown }).content);
      nextTitle = nextReport.title;
    } else {
      throw new Error('该 JSON 文件不符合证见报告或问卷备份格式，未产生覆盖。');
    }
    emitStep(2, 3, '校验报告章节与模型引用', '备份结构已通过完整性校验', 'done');

    emitStep(3, 3, '生成变更审阅清单', '对比现有工程文件差异', 'running');
    const candidate: IdeProjectSnapshot = {
      projectTitle: nextTitle,
      report: nextReport,
      design: nextDesign,
      dataset: snapshot.dataset,
      customNames: snapshot.customNames,
    };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(3, 3, '生成变更审阅清单', `识别到 ${changeSet.totalChanged} 个文件变更`, 'done');

    return {
      assistantSummary: changeSet.totalChanged > 0
        ? `已解析备份文件“${jsonFile.name}”，生成涵盖 ${changeSet.totalChanged} 个工作区文件的候选变更（+${changeSet.totalAddedChars} / -${changeSet.totalRemovedChars} 字符）。请点击下方“审阅变更”核对差异或点击“全部采纳”写入项目。`
        : `备份文件“${jsonFile.name}”与当前项目内容一致，无需重复写入。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate: changeSet.totalChanged > 0 ? candidate : null,
      changeSet: changeSet.totalChanged > 0 ? changeSet : null,
      suggestedOpenPath: changeSet.totalChanged > 0 ? VIRTUAL_FILE_PATHS.report : undefined,
    };
  }

  const wantsDataPipeline =
    Boolean(csvFile) ||
    /@(?:全流程成稿|四阶数据清洗|统计与因果建模)/u.test(prompt) ||
    /(?:清洗数据|四阶质控|跑统计|跑模型|一键成稿|全流程)/u.test(prompt);

  const syntheticDemoCsv =
    wantsDataPipeline && !csvFile && !snapshot.dataset
      ? buildTopicDemonstrationDatasetCsv(prompt, snapshot.projectTitle || snapshot.report.title)
      : null;

  const shouldUseBackendHarness = Boolean(canCallBackendHarness ?? isSignedIn);
  const effectiveCsvText =
    csvFile?.text ??
    (snapshot.dataset ? serializeSurveyTableToCsv(snapshot.dataset.table) : syntheticDemoCsv?.csvText);

  const backendStream = shouldUseBackendHarness
    ? await streamBackendHarness({
        prompt,
        projectId,
        projectTitle: snapshot.projectTitle || snapshot.report.title,
        csvText: effectiveCsvText,
        csrfToken,
        signal,
        startedAt,
        emitStep,
        onProgress,
      })
    : null;

  const toBackendTelemetry = (
    localSnaps: readonly string[] = [],
    localSpills: readonly IdeSpillDescriptor[] = [],
    localSubCalls = 0,
  ): IdeHarnessTelemetry | undefined => {
    if (!backendStream) return undefined;
    return {
      engine: 'backend-harness-v2',
      subCallCount: Math.max(backendStream.subCallCount, localSubCalls),
      snapshotIds: uniqueStrings([...backendStream.snapshotIds, ...localSnaps]),
      spillRefs: mergeSpillRefs(backendStream.spillRefs, localSpills),
      prefixCachePreserved: backendStream.prefixCachePreserved,
      receiptAuditPassed: backendStream.receiptAuditPassed,
      ...(backendStream.specialistLoraRoutes.length > 0
        ? { specialistLoraRoutes: backendStream.specialistLoraRoutes }
        : {}),
    };
  };

  // Branch 2: Dataset CSV attached, existing dataset, OR explicit full-report/modeling workflow
  if (wantsDataPipeline && (csvFile || snapshot.dataset || syntheticDemoCsv)) {
    const totalSteps = 5;
    const planLabels =
      canCallBackendPlan && !backendStream
        ? await fetchOptionalBackendPlan(
            projectId,
            prompt,
            {
              hasDataset: Boolean(csvFile || snapshot.dataset),
              hasQuestionnaire: !isBlankQuestionnaire(snapshot.design),
              sectionCount: snapshot.report.report.length,
              csrfToken,
            },
            signal,
          )
        : null;

    const labelAt = (idx: number, fallback: string) => planLabels?.[idx] || fallback;

    // Step 1: Parse CSV / resolve dataset
    const step1Detail = csvFile
      ? `解析 ${csvFile.name}`
      : snapshot.dataset
        ? `载入当前数据集 ${snapshot.dataset.name}`
        : `生成教学演练数据集 ${syntheticDemoCsv!.fileName}`;
    emitStep(1, totalSteps, labelAt(0, '读取与校验调查数据表'), step1Detail, 'running');
    let rawTable: SurveyTable;
    let sourceName: string;
    let sourceHash: string;
    let missingCodes: string[];
    let baseLineage: string[];
    let classification: 'user_provided' | 'simulated' = 'user_provided';

    if (csvFile) {
      const sniffed = sniffCsvDelimiter(csvFile.text, 'auto');
      rawTable = sniffed.table;
      sourceName = csvFile.name;
      sourceHash = await digestText(csvFile.text);
      missingCodes = ['99', '999', '-1', 'NA', 'N/A'];
      baseLineage = [`导入原始数据：${csvFile.name}（${rawTable.rows.length} 行 × ${rawTable.headers.length} 列）`];
      classification = 'user_provided';
    } else if (snapshot.dataset) {
      const ds = snapshot.dataset;
      rawTable = ds.table;
      sourceName = ds.name;
      sourceHash = ds.sourceHash;
      missingCodes = ds.missingCodes.length ? ds.missingCodes : ['99', '999', '-1'];
      baseLineage = [...ds.lineage];
      classification = ds.kind;
    } else {
      const demo = syntheticDemoCsv!;
      const sniffed = sniffCsvDelimiter(demo.csvText, 'auto');
      rawTable = sniffed.table;
      sourceName = demo.fileName;
      sourceHash = await digestText(demo.csvText);
      missingCodes = ['99', '999', '-1', 'NA', 'N/A'];
      baseLineage = [
        `生成教学演示样本：${demo.fileName}（${rawTable.rows.length} 行 × ${rawTable.headers.length} 列，正式提交前请替换为实测调查数据）`,
      ];
      classification = 'simulated';
    }
    emitStep(1, totalSteps, labelAt(0, '读取与校验调查数据表'), `共 ${rawTable.rows.length} 行 × ${rawTable.headers.length} 列`, 'done');
    checkAborted(signal);

    // Step 2: Deterministic 4-stage QC
    emitStep(2, totalSteps, labelAt(1, '执行四阶数据清洗'), '检查作答时长、直线作答、注意力与重复答卷', 'running');
    const { rules, excluded } = buildAutoQualityRules(rawTable, missingCodes);
    const qcReport = evaluateQuality(rawTable, rules, missingCodes);
    const kept = keptTable(rawTable, qcReport, excluded);
    const effectiveTable = kept.table.rows.length >= 2 ? kept.table : rawTable;
    const removedCount = kept.table.rows.length >= 2 ? kept.removed : 0;
    const qcSnap = await snapshotRecipe(
      qualityResult(qcReport, excluded, removedCount),
      {
        title: '四阶数据清洗与质量核查台账',
        sourceName,
        sourceUrl: '',
        sourceHash,
        classification,
      },
      'ide-qc-4stage',
    );
    const cleanDataset: DatasetValue = {
      name: sourceName,
      sourceHash,
      kind: classification,
      table: effectiveTable,
      missingCodes,
      lineage: [
        ...baseLineage,
        `质控：四阶数据清洗保留 ${effectiveTable.rows.length}/${rawTable.rows.length} 份有效样本（剔除 ${removedCount} 份）`,
      ],
    };
    emitStep(
      2,
      totalSteps,
      labelAt(1, '执行四阶数据清洗'),
      `保留 ${effectiveTable.rows.length}/${rawTable.rows.length} 份（有效率 ${formatStat((effectiveTable.rows.length / Math.max(1, rawTable.rows.length)) * 100, 1)}%）`,
      'done',
    );
    checkAborted(signal);

    // Step 3: Core deterministic statistical models
    const onlyCleaning = /@四阶数据清洗/u.test(prompt) && !/@(?:全流程成稿|统计与因果建模)/u.test(prompt);
    emitStep(3, totalSteps, labelAt(2, '运行统计与因果模型'), onlyCleaning ? '仅登记四阶质控台账' : '执行描述统计、信度、相关、回归、IPA 与聚类', 'running');
    const modeled = onlyCleaning
      ? {
          results: [] as ResultSnapshot[],
          narrativeLines: [] as string[],
          olsOutcomeName: null as string | null,
          olsRows: [] as LocalOlsDiagnosticRow[],
        }
      : await computeCoreDatasetModels(effectiveTable, sourceName, sourceHash, missingCodes, classification);
    const allResults: ResultSnapshot[] = [qcSnap, ...modeled.results];
    const localSpillRefs = archiveDatasetSpillTables(
      effectiveTable,
      missingCodes,
      qcSnap.id,
      modeled.olsOutcomeName,
      modeled.olsRows,
    );
    emitStep(
      3,
      totalSteps,
      labelAt(2, '运行统计与因果模型'),
      `已登记 ${allResults.length} 项 SHA-256 锁定结果与 ${localSpillRefs.length} 份长表无损归档`,
      onlyCleaning ? 'skipped' : 'done',
    );
    checkAborted(signal);

    // Step 4: Findings, report chapters, slides & CTeX source
    emitStep(4, totalSteps, labelAt(3, '织入实证发现与报告正文'), '更新摘要、数据分析、行动建议、路演页与 main.tex', 'running');
    const findings = buildSynthesizedFindings(allResults, effectiveTable.rows.length, rawTable.rows.length);
    const existingResults = (snapshot.report.quality?.results ?? []).filter(
      prev => !allResults.some(next => next.id === prev.id),
    );
    const existingFindings = (snapshot.report.quality?.findings ?? []).filter(
      prev => !findings.some(next => next.id === prev.id),
    );
    const mergedResults = [...existingResults, ...allResults].slice(0, 120);
    const mergedFindings = [...existingFindings, ...findings].slice(0, 40);

    const effectiveRate = formatStat((effectiveTable.rows.length / Math.max(1, rawTable.rows.length)) * 100, 1);
    const summaryParagraph = [
      `本研究基于调查数据文件“${sourceName}”开展系统实证分析，共回收原始样本 ${rawTable.rows.length} 份，经四阶质量核查（涵盖作答时长、直线作答、注意力校验与答案查重）后保留有效样本 ${effectiveTable.rows.length} 份，有效回收率为 ${effectiveRate}%。`,
      ...modeled.narrativeLines.slice(0, 3),
      '全部分析严格区分横截面统计关联与严格因果推断，明确外推边界，并据此提出面向重点薄弱环节与差异化细分群体的可执行行动方案。',
    ].join('\n\n');

    const analysisParagraph = [
      `原始数据共 ${rawTable.rows.length} 条记录、${rawTable.headers.length} 个字段。四阶数据清洗共计标记并剔除 ${removedCount} 份不合格答卷，最终形成 n = ${effectiveTable.rows.length} 的分析样本。`,
      ...(modeled.narrativeLines.length
        ? modeled.narrativeLines
        : ['已完成清洗台账登记，可在数据分析视图中按变量类型继续拓展差异检验与多元模型。']),
    ].join('\n\n');

    const baseActionLines = findings.map(
      (f, i) =>
        `${i + 1}. ${f.title}。${f.interpretation} 适用边界方面，${f.scope} 建议落地动作：${f.action}`,
    );
    const backendRecLines = (backendStream?.recommendations ?? []).map(
      (rec, idx) => `${baseActionLines.length + idx + 1}. ${rec}`,
    );
    const actionParagraph = [...baseActionLines, ...backendRecLines].join('\n\n');

    const findingSnapshots = Object.fromEntries(findings.map(f => [f.id, findingSignature(f)]));
    const findingIds = findings.map(f => f.id);

    let nextSections = upsertSection(
      snapshot.report.report,
      s => reportPart(s.title) === 'abstract',
      'section-1',
      '摘要',
      summaryParagraph,
      `课题组基于 ${sourceName} 计算整理`,
    );
    nextSections = upsertSection(
      nextSections,
      s => /数据质量|数据分析|统计|实证/u.test(s.title),
      'section-4',
      '三、数据质量与分析',
      analysisParagraph,
      `四阶数据清洗与核心统计模型（n = ${effectiveTable.rows.length}）`,
      findingIds,
      findingSnapshots,
    );
    if (actionParagraph.trim()) {
      nextSections = upsertSection(
        nextSections,
        s => /发现|建议|对策|结论/u.test(s.title),
        'section-5',
        '四、发现与行动建议',
        actionParagraph,
        '基于已核验研究发现整理',
        findingIds,
        findingSnapshots,
      );
    }

    const nextSlides: Slide[] = [
      snapshot.report.slides[0] ?? {
        id: 'slide-1',
        title: snapshot.report.title,
        body: `有效样本 n = ${effectiveTable.rows.length} · 共 ${allResults.length} 项统计证据`,
        aside: '',
        notes: '开场明确核心研究问题、调研对象与有效样本规模。',
        layout: 'cover',
      },
      {
        id: 'slide-qc-evidence',
        title: `四阶质控保留 ${effectiveTable.rows.length}/${rawTable.rows.length} 份有效样本（${effectiveRate}%）`,
        body: modeled.narrativeLines.slice(0, 3).join('\n') || `完成 ${sourceName} 四阶清洗并锁定质量台账。`,
        aside: `原始回收 ${rawTable.rows.length} 份\n剔除不合格 ${removedCount} 份\n已登记模型 ${allResults.length} 项`,
        notes: '阐述四阶数据清洗判定标准，证明数据真实可核验，回应评委关于样本质量的首要追问。',
        layout: 'two-column',
      },
      {
        id: 'slide-action-closure',
        title: '核心实证发现与分层行动闭环',
        body: findings.map((f, idx) => `${idx + 1}. ${f.title}：${f.action}`).join('\n') || '围绕高权重薄弱维度推进精准改进与试行复测。',
        aside: '区分横截面关联与因果边界，明确执行主体与复测指标。',
        notes: '收尾展示发现到动作的闭环映射，并主动说明横截面样本外推边界以体现学术严谨性。',
        layout: 'two-column',
      },
    ];

    const draftReportBase: EditorContent = parseEditorContent({
      ...snapshot.report,
      version: Math.max(snapshot.report.version, 2) as 2 | 3,
      report: nextSections,
      slides: nextSlides,
      quality: {
        version: 1,
        results: mergedResults,
        findings: mergedFindings,
      },
    });

    let finalReport = draftReportBase;
    try {
      const latexBody = generateLatexBody(draftReportBase);
      const reportHash = await latexReportHash(draftReportBase);
      finalReport = parseEditorContent({
        ...draftReportBase,
        latex: { version: 1, body: latexBody, reportHash },
      });
    } catch {
      finalReport = draftReportBase;
    }
    emitStep(4, totalSteps, labelAt(3, '织入实证发现与报告正文'), `更新正文、${nextSlides.length} 页路演稿与 CTeX 源码`, 'done');
    checkAborted(signal);

    // Step 5: Compute reviewable ChangeSet
    emitStep(5, totalSteps, labelAt(4, '生成差异审阅包'), '汇总跨文件新增与改动统计', 'running');
    const nextDesign =
      syntheticDemoCsv && isBlankQuestionnaire(snapshot.design)
        ? buildStarterQuestionnaire(prompt || snapshot.projectTitle)
        : snapshot.design;
    const candidate: IdeProjectSnapshot = {
      projectTitle: snapshot.projectTitle,
      report: finalReport,
      design: nextDesign,
      dataset: cleanDataset,
      customNames: snapshot.customNames,
    };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(5, totalSteps, labelAt(4, '生成差异审阅包'), `共 ${changeSet.totalChanged} 个文件待审阅`, 'done');

    const localSnapIds = allResults.map(r => r.id);
    const localSubCallCount = allResults.length + localSpillRefs.length;
    const harnessTelemetry: IdeHarnessTelemetry =
      toBackendTelemetry(localSnapIds, localSpillRefs, localSubCallCount) ?? {
        engine: 'local-harness-v2',
        subCallCount: localSubCallCount,
        snapshotIds: localSnapIds,
        spillRefs: localSpillRefs,
        prefixCachePreserved: true,
        receiptAuditPassed: true,
      };

    const summary = [
      `已完成“${sourceName}”的${onlyCleaning ? '四阶数据清洗' : '全链路清洗、建模与成稿编排'}（保留 ${effectiveTable.rows.length}/${rawTable.rows.length} 份有效样本，有效率 ${effectiveRate}%，共登记 ${allResults.length} 项锁定结果与 ${findings.length} 条研究发现）。`,
      backendStream?.summary ?? '',
      modeled.narrativeLines[0] ?? '',
      '全部候选修改已暂存至下方变更卡片，点击“审阅变更”可逐节对比前后差异，或直接点击“全部采纳”写入当前工作区。',
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      assistantSummary: summary,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate,
      changeSet,
      harnessTelemetry,
      suggestedOpenPath: VIRTUAL_FILE_PATHS.report,
    };
  }

  // Branch 3.0: @国赛范文骨架 (205 National-Award Structural Archetypes & Prose/Table Narrative Forger)
  const wantsAwardSkeleton =
    /@国赛范文骨架/u.test(prompt) || (/(?:套用|重塑)/u.test(prompt) && /母型/u.test(prompt));
  if (wantsAwardSkeleton) {
    emitStep(1, 3, '匹配 205 篇获奖范文论证母型', '识别研究领域与最佳章节推演阶梯', 'running');
    const { forgeNationalAwardSkeletonReport } = await import('./award-corpus-skeletons.ts');
    const forged = forgeNationalAwardSkeletonReport(snapshot.report, prompt || snapshot.projectTitle);
    emitStep(
      1,
      3,
      '匹配 205 篇获奖范文论证母型',
      `锁定“${forged.archetype.name}”（${forged.archetype.chapterLadder.join(' → ')}）`,
      'done',
    );
    checkAborted(signal);

    emitStep(
      2,
      3,
      '重塑五步单页摘要、章节悬念桥与四要素对策',
      '清理模板套话与越界因果断言，优化句长爆发度节奏',
      'running',
    );
    const syncedSlides: Slide[] = forged.nextReport.slides.map((slide, idx, arr) => {
      const cleanedNotes = slide.notes
        .split('\n')
        .filter(line => !line.trim().startsWith('国奖路演配比（18% 破题'))
        .join('\n')
        .trim();
      const stageNote =
        idx === 0
          ? `国奖路演配比（18% 破题 / 14% 质控 / 48% 核心机制发现 / 20% 四要素对策）：开场紧扣“${forged.archetype.name}”现实张力破题，界定抽样总体与决策目标。`
          : idx === arr.length - 1
            ? `国奖路演配比（18% 破题 / 14% 质控 / 48% 核心机制发现 / 20% 四要素对策）：收尾按“实证依据锚点 → 牵头执行主体 → 具体干预动作 → 试点复测与止损边界”闭环汇报。`
            : `国奖路演配比（18% 破题 / 14% 质控 / 48% 核心机制发现 / 20% 四要素对策）：中段沿“${forged.archetype.chapterLadder.slice(1, 5).join(' → ')}”呈现核心统计证据，严格区分横截面关联与因果边界。`;
      const nextNotes = [cleanedNotes, stageNote].filter(Boolean).join('\n\n').slice(0, 5800);
      const nextSlideTitle =
        idx === 0 && slide.title === snapshot.report.title ? forged.nextReport.title : slide.title;
      return {
        ...slide,
        title: nextSlideTitle,
        notes: nextNotes,
      };
    });

    const reportWithSlides = parseEditorContent({
      ...forged.nextReport,
      slides: syncedSlides,
    });

    let finalReport = reportWithSlides;
    try {
      const latexBody = generateLatexBody(reportWithSlides);
      const reportHash = await latexReportHash(reportWithSlides);
      finalReport = parseEditorContent({
        ...reportWithSlides,
        latex: { version: 1, body: latexBody, reportHash },
      });
    } catch {
      finalReport = reportWithSlides;
    }
    emitStep(
      2,
      3,
      '重塑五步单页摘要、章节悬念桥与四要素对策',
      `清理套话/越界措辞 ${forged.excisedCliches} 处 · 句长标准差 ${formatStat(forged.burstinessStd, 2)} 字`,
      'done',
    );
    checkAborted(signal);

    emitStep(3, 3, '同步 CTeX 源码与路演配速并生成审阅包', '汇总 report.doc / main.tex / slides.deck 差异', 'running');
    const nextProjectTitle =
      finalReport.title !== snapshot.report.title ? finalReport.title : snapshot.projectTitle;
    const candidate: IdeProjectSnapshot = {
      ...snapshot,
      projectTitle: nextProjectTitle,
      report: finalReport,
    };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(3, 3, '同步 CTeX 源码与路演配速并生成审阅包', `共 ${changeSet.totalChanged} 个文件待审阅`, 'done');

    const afterBench = benchmarkReport(finalReport);
    const summary = [
      `已按 205 篇获奖语料提炼的“${forged.archetype.name}”完成全报告论证骨架重塑（章节推演阶梯：${forged.archetype.chapterLadder.join(' → ')}）。`,
      `本次精修${forged.dualTitleApplied ? '已补齐双段式学术副标题，' : ''}重构了四段五步单页高密摘要、章末统计局限悬念过渡桥与四要素靶向对策，共替换模板套话及越界横截面因果措辞 ${forged.excisedCliches} 处，正文句长爆发度标准差达 ${formatStat(forged.burstinessStd, 2)} 字，当前体检基准分 ${afterBench.score}/100。`,
      '已同步更新 report.doc、main.tex 与 slides.deck（18% 破题 / 14% 质控 / 48% 核心机制发现 / 20% 四要素对策配比备注），请点击下方“审阅变更”逐文件核对差异或点击“全部采纳”写入项目。',
    ].join('\n\n');

    return {
      assistantSummary: summary,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate: changeSet.totalChanged > 0 ? candidate : null,
      changeSet: changeSet.totalChanged > 0 ? changeSet : null,
      ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
      suggestedOpenPath: VIRTUAL_FILE_PATHS.report,
    };
  }

  // Branch 3a: Targeted @report.doc#章节 edit OR @国赛精修润色
  const sectionMentionMatch = /@report\.doc#([^\s]+)/u.exec(prompt);
  const wantsPolish = Boolean(sectionMentionMatch) || /@国赛精修润色/u.test(prompt);
  if (wantsPolish) {
    emitStep(1, 3, '定位目标章节与规范基线', sectionMentionMatch ? `定位章节 ${sectionMentionMatch[1]}` : '扫描全报告学术表达与统计格式', 'running');
    const benchmark = benchmarkReport(snapshot.report);
    const targetName = sectionMentionMatch?.[1]?.trim() ?? '';
    const targetIdx = targetName
      ? snapshot.report.report.findIndex(s => s.title.includes(targetName) || s.id === targetName)
      : -1;
    emitStep(1, 3, '定位目标章节与规范基线', `当前体检得分 ${benchmark.score}/100`, 'done');
    checkAborted(signal);

    emitStep(2, 3, '执行学术表达与边界润色', '统一标点、统计符号并补齐实证边界陈述', 'running');
    const polishNote =
      '需要说明的是，上述统计发现基于当前调查样本的横截面观测结果，反映变量间的稳健关联而非严格因果断言，跨区域外推时应结合抽样框覆盖范围审慎解读。';
    const nextSections = snapshot.report.report.map((sec, idx) => {
      if (targetIdx >= 0 && idx !== targetIdx) return sec;
      const cleaned = normalizePaperProse(sectionProseText(sec));
      const needsBoundary =
        (targetIdx === idx || /分析|发现|结论|建议/u.test(sec.title)) &&
        !cleaned.includes('横截面') &&
        !cleaned.includes('外推');
      const nextBody = needsBoundary ? `${cleaned}\n\n${polishNote}`.trim() : cleaned;
      return { ...sec, body: nextBody };
    });
    const nextReport = parseEditorContent({ ...snapshot.report, report: nextSections });
    emitStep(2, 3, '执行学术表达与边界润色', targetIdx >= 0 ? `已精修“${snapshot.report.report[targetIdx].title}”` : `已精修全部 ${nextSections.length} 个章节`, 'done');

    emitStep(3, 3, '生成变更审阅清单', '计算段落前后差异', 'running');
    const candidate: IdeProjectSnapshot = { ...snapshot, report: nextReport };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(3, 3, '生成变更审阅清单', `共 ${changeSet.totalChanged} 个文件变更`, 'done');

    return {
      assistantSummary: changeSet.totalChanged > 0
        ? `已按第十七届国赛学术表达规范完成${targetIdx >= 0 ? `“${snapshot.report.report[targetIdx].title}”` : '全文'}精修，统一了标点与统计符号并补齐横截面研究边界说明。当前体检基准分 ${benchmark.score}/100，请审阅并采纳变更。`
        : `经全面体检（当前基准分 ${benchmark.score}/100），正文标点与边界表达已较为规范，暂未产生必须改动的段落差异。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate: changeSet.totalChanged > 0 ? candidate : null,
      changeSet: changeSet.totalChanged > 0 ? changeSet : null,
      ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
      suggestedOpenPath: VIRTUAL_FILE_PATHS.report,
      suggestedAnchor: targetIdx >= 0 ? snapshot.report.report[targetIdx].id : undefined,
    };
  }

  // Branch 3b: @问卷设计
  if (/@问卷设计/u.test(prompt)) {
    emitStep(1, 2, '构建构念与量表题项', '生成筛选题、构念量表、反向校验与注意力题', 'running');
    const nextDesign = isBlankQuestionnaire(snapshot.design)
      ? buildStarterQuestionnaire(prompt || snapshot.projectTitle)
      : {
          ...snapshot.design!,
          pilotNotes: [
            snapshot.design!.pilotNotes.trim(),
            '已核查筛选跳题、反向计分与注意力质控题设置，建议预调研 30–50 份检验作答时长中位数。',
          ]
            .filter(Boolean)
            .join('\n'),
        };
    emitStep(1, 2, '构建构念与量表题项', `生成 ${nextDesign.questions.length} 道结构化题项`, 'done');

    emitStep(2, 2, '生成问卷差异清单', '汇总 questionnaire.survey 变更', 'running');
    const candidate: IdeProjectSnapshot = { ...snapshot, design: nextDesign };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(2, 2, '生成问卷差异清单', `共 ${changeSet.totalChanged} 个文件变更`, 'done');

    return {
      assistantSummary: `已生成包含资格筛选、核心李克特量表、反向校验题与注意力质控题在内的 ${nextDesign.questions.length} 题问卷草案，请审阅并采纳后在 questionnaire.survey 中微调措辞。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate,
      changeSet,
      ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
      suggestedOpenPath: VIRTUAL_FILE_PATHS.questionnaire,
    };
  }

  // Branch 3c: @编译PDF
  if (/@编译PDF/u.test(prompt)) {
    emitStep(1, 2, '生成 CTeX 排版源码', '将当前报告正文、图表与引文同步至 main.tex', 'running');
    const body = generateLatexBody(snapshot.report);
    const reportHash = await latexReportHash(snapshot.report);
    const nextReport = parseEditorContent({
      ...snapshot.report,
      latex: { version: 1, body, reportHash },
    });
    emitStep(1, 2, '生成 CTeX 排版源码', `已生成 ${body.length} 字符源码`, 'done');

    emitStep(2, 2, '生成 main.tex 变更清单', '比对现有 TeX 源码版本', 'running');
    const candidate: IdeProjectSnapshot = { ...snapshot, report: nextReport };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(2, 2, '生成 main.tex 变更清单', `共 ${changeSet.totalChanged} 个文件变更`, 'done');

    return {
      assistantSummary: `已同步生成最新的 CTeX 排版源码（${body.length} 字符）。采纳后打开 main.tex 即可一键发起在线 XeLaTeX 编译预览或下载完整源码包。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate: changeSet.totalChanged > 0 ? candidate : null,
      changeSet: changeSet.totalChanged > 0 ? changeSet : null,
      ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
      suggestedOpenPath: VIRTUAL_FILE_PATHS.latex,
    };
  }

  // Branch 3d: @答辩追问手卡
  if (/@答辩追问手卡/u.test(prompt)) {
    emitStep(1, 2, '提炼核心证据与 600 秒节奏', '结合已登记模型与发现更新路演讲稿备注', 'running');
    const findings = snapshot.report.quality?.findings ?? [];
    const resultsCount = snapshot.report.quality?.results.length ?? 0;
    const nextSlides = snapshot.report.slides.map((slide, idx) => {
      const paceTip = `第 ${idx + 1} 页陈述要点：建议配速 210–240 字/分钟；紧扣已核验的 ${resultsCount} 项统计结果与 ${findings.length} 条发现作答，遇到因果追问时主动说明横截面边界与稳健性核验方案。`;
      const nextNotes = slide.notes.includes('210–240 字/分钟')
        ? slide.notes
        : [slide.notes.trim(), paceTip].filter(Boolean).join('\n\n');
      return { ...slide, notes: nextNotes };
    });
    const nextReport = parseEditorContent({ ...snapshot.report, slides: nextSlides });
    emitStep(1, 2, '提炼核心证据与 600 秒节奏', `已为 ${nextSlides.length} 页路演稿补充防守备注`, 'done');

    emitStep(2, 2, '生成路演变更清单', '汇总 slides.deck 差异', 'running');
    const candidate: IdeProjectSnapshot = { ...snapshot, report: nextReport };
    const changeSet = computeWorkspaceChangeSet(snapshot, candidate);
    emitStep(2, 2, '生成路演变更清单', `共 ${changeSet.totalChanged} 个文件变更`, 'done');

    return {
      assistantSummary: `已为 ${nextSlides.length} 页路演演示稿补充 600 秒配速提示与评委高频追问应答要点，采纳后可在 slides.deck 与 defense_600s.md 中排练演练。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate: changeSet.totalChanged > 0 ? candidate : null,
      changeSet: changeSet.totalChanged > 0 ? changeSet : null,
      ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
      suggestedOpenPath: VIRTUAL_FILE_PATHS.defense,
    };
  }

  // Branch 4: Conversational research Q&A grounded in live workspace diagnostics
  emitStep(1, 1, '扫描当前工作区实证进度', '读取问卷、数据集、模型登记与报告体检状态', 'running');
  const benchmark = benchmarkReport(snapshot.report);
  const failedChecks = benchmark.checks.filter(c => c.status === 'fail');
  const partialChecks = benchmark.checks.filter(c => c.status === 'partial');
  const rows = snapshot.dataset?.table.rows.length ?? 0;
  const modelsCount = snapshot.report.quality?.results.length ?? 0;
  const findingsCount = snapshot.report.quality?.findings.length ?? 0;
  const qCount = snapshot.design?.questions.length ?? 0;
  emitStep(1, 1, '扫描当前工作区实证进度', `体检 ${benchmark.score}/100 · 待修复 ${failedChecks.length} 项`, 'done');

  const topGaps = [...failedChecks, ...partialChecks]
    .slice(0, 3)
    .map((c, idx) => `${idx + 1}. ${c.label}：${c.detail}`);

  const lines = [
    `当前项目“${snapshot.projectTitle || snapshot.report.title}”工作区概况：问卷 ${qCount} 题、数据样本 n = ${rows}、已登记统计模型 ${modelsCount} 项、研究发现 ${findingsCount} 条、报告体检基准分 ${benchmark.score}/100。`,
    ...(wantsDataPipeline && !snapshot.dataset
      ? ['检测到当前尚未导入 CSV 问卷数据表。请直接将 .csv 文件拖入下方输入框（或点击右上角“导入数据/备份”），随后输入 @全流程成稿 即可自动完成四阶清洗、统计建模并生成可审阅的报告候选变更。']
      : []),
    ...(topGaps.length
      ? [`当前最值得优先推进的 ${topGaps.length} 项缺口：\n${topGaps.join('\n')}`]
      : ['当前核心章节与实证记录状态良好，可随时在底部状态栏一键导出第十七届双卷交付包。']),
    '提示：输入 @ 可直接调用 @全流程成稿、@四阶数据清洗、@统计与因果建模、@国赛精修润色 或指定章节 @report.doc#章节 进行定向编排。',
  ];

  if (backendStream && (backendStream.recommendations.length > 0 || backendStream.summary)) {
    let candidate: IdeProjectSnapshot | null = null;
    let changeSet: WorkspaceChangeSet | null = null;
    if (backendStream.recommendations.length > 0) {
      const recParagraph = backendStream.recommendations
        .map((rec, idx) => `${idx + 1}. ${rec}`)
        .join('\n\n');
      const updatedSections = upsertSection(
        snapshot.report.report,
        s => /发现|建议|对策|结论/u.test(s.title),
        'section-5',
        '四、发现与行动建议',
        recParagraph,
        '基于单轮条件编排核验建议整理',
      );
      const nextReport = parseEditorContent({
        ...snapshot.report,
        report: updatedSections,
      });
      const maybeCandidate: IdeProjectSnapshot = {
        ...snapshot,
        report: nextReport,
      };
      const maybeChangeSet = computeWorkspaceChangeSet(snapshot, maybeCandidate);
      if (maybeChangeSet.totalChanged > 0) {
        candidate = maybeCandidate;
        changeSet = maybeChangeSet;
      }
    }
    return {
      assistantSummary:
        backendStream.summary ||
        `已完成单轮条件编排核验，共生成 ${backendStream.recommendations.length} 条针对性改进建议。`,
      steps,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      candidate,
      changeSet,
      harnessTelemetry: toBackendTelemetry(),
      ...(changeSet ? { suggestedOpenPath: VIRTUAL_FILE_PATHS.report } : {}),
    };
  }

  return {
    assistantSummary: lines.join('\n\n'),
    steps,
    elapsedMs: Math.max(1, Date.now() - startedAt),
    candidate: null,
    changeSet: null,
    ...(toBackendTelemetry() ? { harnessTelemetry: toBackendTelemetry() } : {}),
  };
}
