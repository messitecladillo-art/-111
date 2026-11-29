/**
 * Smart fieldwork column-mapping advisor, CFA construct readiness checker, and
 * 4-stage data cleaning funnel auditor for SPSS `.sav` & survey platform `.csv` files.
 *
 * Pure deterministic functions only. All suggested column bindings carry explicit
 * confidence tiers and `requiresHumanConfirmation: true` — they never silently bypass
 * human confirmation in `questionnaire-mapping.ts`.
 */
import { likertCandidates } from './data-quality.ts';
import type { SavColumn } from './platform-data-mapping.ts';
import type { DesignQuestion, Questionnaire } from './questionnaire.ts';
import type { Assignment, DatasetIdentity } from './questionnaire-mapping.ts';
import { finiteNumber, isMissing, type SurveyTable } from './survey-analysis.ts';
import type { ImportMetadata } from './survey-import-metadata.ts';

export const SAV_HANDOFF_SCHEMA = 'sav-fieldwork-handoff/v1' as const;

export type FieldworkMatchConfidence = 'exact' | 'high' | 'medium' | 'ambiguous' | 'unmatched';

export type FieldworkMatchBasis =
  | 'exact-variable'
  | 'casefold-variable'
  | 'sav-label-exact'
  | 'prefixed-variable-stem'
  | 'platform-number-stem'
  | 'stem-similarity'
  | 'multi-split-columns'
  | 'ambiguous-candidates'
  | 'none';

export type FieldworkDatasetInput =
  | Pick<DatasetIdentity, 'headers' | 'importMetadata'>
  | {
      headers: readonly string[];
      columnLabels?: Readonly<Record<string, string>>;
      importMetadata?: ImportMetadata | null;
    };

export type FieldworkQuestionSuggestion = {
  questionId: string;
  variable: string;
  questionType: DesignQuestion['type'];
  confidence: FieldworkMatchConfidence;
  score: number;
  basis: FieldworkMatchBasis;
  ambiguous: boolean;
  confirmedByHuman: false;
  recommendedColumn: string | null;
  candidateColumns: string[];
  splitColumns: string[];
  suggestedRepresentation: 'code' | 'label';
  recommendedAssignment: Assignment | null;
  reason: string;
};

export type SmartFieldworkHandoffPlan = {
  schema: typeof SAV_HANDOFF_SCHEMA;
  requiresHumanConfirmation: true;
  items: FieldworkQuestionSuggestion[];
  unambiguousAssignments: Assignment[];
  unmatchedQuestionIds: string[];
  unmappedHeaders: string[];
  summary: string;
};

export type LabelPolarity =
  | 'ascending_positive'
  | 'descending_negative'
  | 'neutral_or_custom'
  | 'missing_labels';

export type ReverseRecodeItemPlan = {
  questionId: string;
  variable: string;
  column: string | null;
  explicitReverseFlag: boolean;
  implicitNegativeWording: boolean;
  savPolarityInverted: boolean;
  needsReverseRecode: boolean;
  min: number;
  max: number;
  formula: string;
  mappingPairs: { from: number; to: number }[];
  polarity: LabelPolarity;
  note: string;
};

export type ConstructReadinessEntry = {
  construct: string;
  itemCount: number;
  questionIds: string[];
  variables: string[];
  cfaIdentifiable: boolean;
  identificationStatus: 'over_identified' | 'just_identified' | 'under_identified' | 'single_item';
  degreesOfFreedom: number;
  mixedScaleBounds: boolean;
  nominalSavColumns: string[];
  reverseItems: ReverseRecodeItemPlan[];
  guidance: string;
};

export type SavConstructReadinessReport = {
  schema: 'sav-construct-readiness/v1';
  constructCount: number;
  cfaReadyCount: number;
  underIdentifiedConstructs: string[];
  reverseRecodeCount: number;
  constructs: ConstructReadinessEntry[];
  warnings: string[];
  summary: string;
};

export type CleaningStageId =
  | 'stage1_completeness'
  | 'stage2_duration_and_attention'
  | 'stage3_straightlining'
  | 'stage4_out_of_range';

export type CleaningStageRecord = {
  stage: 1 | 2 | 3 | 4;
  id: CleaningStageId;
  title: string;
  configured: boolean;
  flaggedRows: number;
  incrementalRemovedRows: number;
  retainedRowsAfterStage: number;
  ratePct: number;
  detail: string;
};

export type EffectiveRecoveryBand = 'excellent' | 'acceptable' | 'caution' | 'critical' | 'empty';

export type FourStageCleaningOptions = {
  missingCodes?: readonly string[];
  likertColumns?: readonly number[];
  boundsByColumn?: Readonly<Record<number, { min: number; max: number }>>;
  maxRowMissingRate?: number;
  durationColumn?: number | null;
  minDurationSeconds?: number | null;
  attentionCheck?: { column: number; expected: string } | null;
  issuedCount?: number | null;
};

export type FourStageCleaningAudit = {
  schema: 'four-stage-cleaning-audit/v1';
  totalRows: number;
  issuedCount: number | null;
  grossResponseRatePct: number | null;
  overallCellMissingRatePct: number;
  highMissingColumns: { columnIndex: number; header: string; missingRatePct: number }[];
  straightliningCount: number;
  straightliningRatePct: number;
  likertColumnsEvaluated: number[];
  outOfRangeCellCount: number;
  outOfRangeRowCount: number;
  flaggedRowCount: number;
  cleanRowCount: number;
  effectiveRatePct: number;
  effectiveRecoveryBand: EffectiveRecoveryBand;
  stages: [CleaningStageRecord, CleaningStageRecord, CleaningStageRecord, CleaningStageRecord];
  warnings: string[];
  summary: string;
};

const NEGATIVE_STEM_RE =
  /很少|难以|无法|不愿|不满意|不同意|繁琐|复杂难懂|担忧|顾虑|阻碍|排斥|形同虚设|流于形式|负担过重|缺乏|不足|滞后|拖延|抗拒/u;
const POSITIVE_ANCHOR_RE = /非常满意|十分满意|非常同意|完全同意|极高|总是|非常愿意|完全符合|非常好|极力推荐/u;
const NEGATIVE_ANCHOR_RE = /非常不满意|十分不满意|非常不同意|完全不同意|极低|从不|非常不愿意|完全不符合|非常差|绝不推荐/u;

const QUESTION_PREFIX_RE =
  /^\s*(?:第\s*(\d{1,3})\s*题\s*[:：.、_\-\s]*|([A-Za-z]{1,4}\d{1,3}(?:_\d{1,2})?)\s*[:：.、_\-\s]+|(?:题\s*)?(\d{1,3})\s*[.、:：_\-\s]+)/u;

function normalizeToken(raw: string): string {
  return raw
    .normalize('NFKC')
    .toLocaleLowerCase('zh-CN')
    .replace(/[\s\p{P}\p{S}_-]+/gu, '');
}

function normalizeVariableCode(raw: string): string {
  return raw
    .normalize('NFKC')
    .trim()
    .toLocaleLowerCase('en-US')
    .replace(/[\s_.-]+/gu, '');
}

function stripLeadingQuestionPrefix(raw: string): {
  questionNumber: number | null;
  variablePrefix: string | null;
  stemRest: string;
} {
  const normalized = raw.normalize('NFKC').trim();
  const match = QUESTION_PREFIX_RE.exec(normalized);
  if (!match) {
    return { questionNumber: null, variablePrefix: null, stemRest: normalized };
  }
  const numStr = match[1] ?? match[3] ?? null;
  const varPrefix = match[2] ?? null;
  const parsedNum = numStr !== null ? Number.parseInt(numStr, 10) : null;
  return {
    questionNumber: parsedNum !== null && Number.isSafeInteger(parsedNum) ? parsedNum : null,
    variablePrefix: varPrefix,
    stemRest: normalized.slice(match[0].length).trim(),
  };
}

function charBigrams(cleanText: string): Set<string> {
  const chars = [...cleanText];
  if (chars.length === 0) return new Set();
  if (chars.length === 1) return new Set(chars);
  const out = new Set<string>();
  for (let i = 0; i < chars.length - 1; i += 1) {
    out.add(chars[i] + chars[i + 1]);
  }
  return out;
}

function stemOverlapScore(a: string, b: string): number {
  const ca = normalizeToken(a);
  const cb = normalizeToken(b);
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  if (ca.length >= 2 && cb.length >= 2 && (ca.includes(cb) || cb.includes(ca))) {
    const shorter = Math.min(ca.length, cb.length);
    const longer = Math.max(ca.length, cb.length);
    return Math.min(0.95, 0.72 + (shorter / longer) * 0.23);
  }
  const ga = charBigrams(ca);
  const gb = charBigrams(cb);
  let inter = 0;
  for (const gram of ga) {
    if (gb.has(gram)) inter += 1;
  }
  const denom = ga.size + gb.size;
  return denom === 0 ? 0 : (2 * inter) / denom;
}

type ColumnDescriptor = {
  header: string;
  label: string;
  savCol: SavColumn | null;
  questionNumber: number | null;
  variablePrefix: string | null;
  cleanStem: string;
};

function buildColumnDescriptors(
  dataset: FieldworkDatasetInput,
  savColumns?: readonly SavColumn[] | null,
): ColumnDescriptor[] {
  const metaByHeader = new Map<string, { label: string; questionNumber: string | null; variableName?: string }>();
  if (dataset.importMetadata?.columns) {
    for (const col of dataset.importMetadata.columns) {
      metaByHeader.set(col.id, col);
    }
  }
  const savByName = new Map<string, SavColumn>();
  if (savColumns) {
    for (const sc of savColumns) {
      savByName.set(sc.name, sc);
    }
  }
  const extraLabels = 'columnLabels' in dataset && dataset.columnLabels ? dataset.columnLabels : {};

  return dataset.headers.map((header) => {
    const meta = metaByHeader.get(header);
    const savCol = savByName.get(header) ?? null;
    const rawLabel = savCol?.label?.trim() || meta?.label?.trim() || extraLabels[header]?.trim() || header;
    const fromHeader = stripLeadingQuestionPrefix(header);
    const fromLabel = stripLeadingQuestionPrefix(rawLabel);
    const metaQNum =
      meta?.questionNumber !== null && meta?.questionNumber !== undefined
        ? Number.parseInt(meta.questionNumber, 10)
        : null;
    const qNum =
      metaQNum !== null && Number.isSafeInteger(metaQNum)
        ? metaQNum
        : (fromHeader.questionNumber ?? fromLabel.questionNumber);
    const varPrefix = meta?.variableName || fromHeader.variablePrefix || fromLabel.variablePrefix;
    const cleanStem = fromLabel.stemRest || fromHeader.stemRest || rawLabel;
    return {
      header,
      label: rawLabel,
      savCol,
      questionNumber: qNum,
      variablePrefix: varPrefix ?? null,
      cleanStem,
    };
  });
}

function inferRepresentation(question: DesignQuestion, desc: ColumnDescriptor | undefined): 'code' | 'label' {
  if (!desc) return 'code';
  if (desc.savCol) return 'code';
  if (question.type !== 'single') return 'code';
  return 'code';
}

/**
 * Generates confidence-graded column mapping candidates across SPSS `.sav` metadata and
 * domestic survey platform CSV headers (`问卷星` / `见数` / `Credamo` numbered prefixes).
 * Never mutates or replaces `suggestAssignments` in `questionnaire-mapping.ts`.
 */
export function suggestSmartFieldworkAssignments(
  design: Questionnaire,
  dataset: FieldworkDatasetInput,
  savColumns: readonly SavColumn[] | null = null,
): SmartFieldworkHandoffPlan {
  const descriptors = buildColumnDescriptors(dataset, savColumns);

  const rawItems = design.questions.map((question, qIndex) => {
    const qVarNorm = normalizeVariableCode(question.variable);
    const qStemNorm = normalizeToken(question.text);
    const expectedOrdinalNumber = qIndex + 1;

    if (question.type === 'multi') {
      const splitMatches = descriptors.filter((d) => {
        const hdrNorm = normalizeVariableCode(d.header);
        const pfxNorm = d.variablePrefix ? normalizeVariableCode(d.variablePrefix) : '';
        if (
          qVarNorm &&
          (hdrNorm.startsWith(qVarNorm) && hdrNorm.length > qVarNorm.length)
        ) {
          return true;
        }
        if (pfxNorm && pfxNorm.startsWith(qVarNorm) && pfxNorm.length > qVarNorm.length) {
          return true;
        }
        if (d.questionNumber === expectedOrdinalNumber && question.choices.length > 0) {
          return question.choices.some((c) => {
            const cNorm = normalizeToken(c.label);
            return cNorm.length >= 1 && normalizeToken(d.label).includes(cNorm);
          });
        }
        return false;
      });
      if (splitMatches.length > 0) {
        return {
          question,
          confidence: 'high' as FieldworkMatchConfidence,
          score: 0.9,
          basis: 'multi-split-columns' as FieldworkMatchBasis,
          candidates: [] as string[],
          splitColumns: splitMatches.map((m) => m.header),
          reason: `识别到 ${splitMatches.length} 列多选二元拆列候选，请在平台编码映射中核对各选项列后确认。`,
        };
      }
    }

    // Tier 1: Exact variable header match
    const exactMatches = descriptors.filter((d) => d.header === question.variable);
    if (exactMatches.length === 1) {
      return {
        question,
        confidence: 'exact' as FieldworkMatchConfidence,
        score: 1.0,
        basis: 'exact-variable' as FieldworkMatchBasis,
        candidates: [exactMatches[0].header],
        splitColumns: [] as string[],
        reason: `数据列名与问卷变量名 ${question.variable} 完全一致，待人工确认。`,
      };
    }

    // Tier 2a: Case-insensitive / separator-normalized variable code match (e.g. q5 / Q_5 -> Q5)
    const casefoldMatches = descriptors.filter(
      (d) =>
        qVarNorm.length > 0 &&
        (normalizeVariableCode(d.header) === qVarNorm ||
          (d.variablePrefix !== null && normalizeVariableCode(d.variablePrefix) === qVarNorm)),
    );
    if (casefoldMatches.length === 1) {
      const hit = casefoldMatches[0];
      const stemCheck = qStemNorm ? stemOverlapScore(question.text, hit.cleanStem) : 1;
      return {
        question,
        confidence: 'high' as FieldworkMatchConfidence,
        score: stemCheck >= 0.4 ? 0.94 : 0.9,
        basis: (hit.variablePrefix && hit.header !== question.variable
          ? 'prefixed-variable-stem'
          : 'casefold-variable') as FieldworkMatchBasis,
        candidates: [hit.header],
        splitColumns: [] as string[],
        reason: `列名或题号前缀与变量 ${question.variable} 归一匹配（列：${hit.header}），请核对题干后确认。`,
      };
    }
    if (casefoldMatches.length > 1) {
      return {
        question,
        confidence: 'ambiguous' as FieldworkMatchConfidence,
        score: 0.5,
        basis: 'ambiguous-candidates' as FieldworkMatchBasis,
        candidates: casefoldMatches.map((m) => m.header),
        splitColumns: [] as string[],
        reason: `存在 ${casefoldMatches.length} 个同名或同前缀候选列，需人工指定唯一对应列。`,
      };
    }

    // Tier 2b: Exact normalized SAV / platform label match against question stem
    if (qStemNorm.length >= 2) {
      const exactLabelMatches = descriptors.filter((d) => normalizeToken(d.cleanStem) === qStemNorm);
      if (exactLabelMatches.length === 1) {
        return {
          question,
          confidence: 'high' as FieldworkMatchConfidence,
          score: 0.92,
          basis: 'sav-label-exact' as FieldworkMatchBasis,
          candidates: [exactLabelMatches[0].header],
          splitColumns: [] as string[],
          reason: `变量标签或去题号表头与题干文字完全吻合（列：${exactLabelMatches[0].header}），待人工确认。`,
        };
      }
      if (exactLabelMatches.length > 1) {
        return {
          question,
          confidence: 'ambiguous' as FieldworkMatchConfidence,
          score: 0.5,
          basis: 'ambiguous-candidates' as FieldworkMatchBasis,
          candidates: exactLabelMatches.map((m) => m.header),
          splitColumns: [] as string[],
          reason: `多列标签与本题题干完全相同，请人工核对区分。`,
        };
      }
    }

    // Tier 3a: Numbered prefix matches ordinal index + stem overlap (e.g. "1.您的年龄" -> Q1)
    const numberedCandidates = descriptors.filter((d) => d.questionNumber === expectedOrdinalNumber);
    if (numberedCandidates.length === 1 && qStemNorm.length >= 2) {
      const sim = stemOverlapScore(question.text, numberedCandidates[0].cleanStem);
      if (sim >= 0.45) {
        return {
          question,
          confidence: 'medium' as FieldworkMatchConfidence,
          score: Number((0.75 + Math.min(0.14, sim * 0.14)).toFixed(2)),
          basis: 'platform-number-stem' as FieldworkMatchBasis,
          candidates: [numberedCandidates[0].header],
          splitColumns: [] as string[],
          reason: `平台题号第 ${expectedOrdinalNumber} 题且题干语义重合（列：${numberedCandidates[0].header}），请核对后确认。`,
        };
      }
    }

    // Tier 3b: High stem similarity across remaining headers/labels
    if (qStemNorm.length >= 3) {
      const scored = descriptors
        .map((d) => ({ desc: d, sim: stemOverlapScore(question.text, d.cleanStem) }))
        .filter((entry) => entry.sim >= 0.65)
        .sort((a, b) => b.sim - a.sim);
      if (scored.length === 1 || (scored.length > 1 && scored[0].sim - scored[1].sim >= 0.2)) {
        const winner = scored[0];
        return {
          question,
          confidence: 'medium' as FieldworkMatchConfidence,
          score: Number(Math.min(0.86, winner.sim).toFixed(2)),
          basis: 'stem-similarity' as FieldworkMatchBasis,
          candidates: [winner.desc.header],
          splitColumns: [] as string[],
          reason: `表头或变量标签与题干高度相似（列：${winner.desc.header}），请人工复核选项编码后确认。`,
        };
      }
      if (scored.length > 1) {
        return {
          question,
          confidence: 'ambiguous' as FieldworkMatchConfidence,
          score: 0.45,
          basis: 'ambiguous-candidates' as FieldworkMatchBasis,
          candidates: scored.map((s) => s.desc.header),
          splitColumns: [] as string[],
          reason: `检测到 ${scored.length} 个相近题干列，为防错配已标记待人工裁定。`,
        };
      }
    }

    return {
      question,
      confidence: 'unmatched' as FieldworkMatchConfidence,
      score: 0,
      basis: 'none' as FieldworkMatchBasis,
      candidates: [] as string[],
      splitColumns: [] as string[],
      reason: '未找到高置信度匹配列，请手动指定对应数据列。',
    };
  });

  // Cross-question collision detection: one single-value column cannot be auto-recommended to two questions
  const columnClaimCounts = new Map<string, number>();
  for (const item of rawItems) {
    if (item.candidates.length === 1) {
      const col = item.candidates[0];
      columnClaimCounts.set(col, (columnClaimCounts.get(col) ?? 0) + 1);
    }
  }

  const descByHeader = new Map(descriptors.map((d) => [d.header, d]));
  const claimedHeaders = new Set<string>();

  const items: FieldworkQuestionSuggestion[] = rawItems.map((entry) => {
    const singleCandidate = entry.candidates.length === 1 ? entry.candidates[0] : null;
    const hasCollision = singleCandidate !== null && (columnClaimCounts.get(singleCandidate) ?? 0) > 1;

    if (hasCollision) {
      return {
        questionId: entry.question.id,
        variable: entry.question.variable,
        questionType: entry.question.type,
        confidence: 'ambiguous',
        score: 0.4,
        basis: 'ambiguous-candidates',
        ambiguous: true,
        confirmedByHuman: false,
        recommendedColumn: null,
        candidateColumns: entry.candidates,
        splitColumns: entry.splitColumns,
        suggestedRepresentation: 'code',
        recommendedAssignment: null,
        reason: `数据列 ${singleCandidate} 同时被多道题目命中，需人工消解一对多冲突。`,
      };
    }

    const isAmbiguous = entry.confidence === 'ambiguous' || entry.candidates.length > 1;
    const canAssignSingle =
      !isAmbiguous &&
      entry.question.type !== 'multi' &&
      singleCandidate !== null &&
      (entry.confidence === 'exact' || entry.confidence === 'high' || entry.confidence === 'medium');

    const rep = inferRepresentation(entry.question, singleCandidate ? descByHeader.get(singleCandidate) : undefined);
    if (canAssignSingle && singleCandidate) {
      claimedHeaders.add(singleCandidate);
    }
    for (const sc of entry.splitColumns) {
      claimedHeaders.add(sc);
    }

    const assignment: Assignment | null =
      canAssignSingle && singleCandidate
        ? {
            questionId: entry.question.id,
            column: singleCandidate,
            representation: rep,
          }
        : null;

    return {
      questionId: entry.question.id,
      variable: entry.question.variable,
      questionType: entry.question.type,
      confidence: entry.confidence,
      score: entry.score,
      basis: entry.basis,
      ambiguous: isAmbiguous,
      confirmedByHuman: false,
      recommendedColumn: canAssignSingle ? singleCandidate : null,
      candidateColumns: entry.candidates,
      splitColumns: entry.splitColumns,
      suggestedRepresentation: rep,
      recommendedAssignment: assignment,
      reason: entry.reason,
    };
  });

  const unambiguousAssignments = items
    .map((item) => item.recommendedAssignment)
    .filter((a): a is Assignment => a !== null);
  const unmatchedQuestionIds = items
    .filter((item) => item.confidence === 'unmatched' || item.confidence === 'ambiguous')
    .map((item) => item.questionId);
  const unmappedHeaders = dataset.headers.filter((h) => !claimedHeaders.has(h));

  const exactOrHigh = items.filter((i) => i.confidence === 'exact' || i.confidence === 'high').length;
  const mediumCount = items.filter((i) => i.confidence === 'medium').length;
  const ambigCount = items.filter((i) => i.ambiguous).length;

  const summary =
    `共扫描 ${design.questions.length} 道问卷题与 ${dataset.headers.length} 个数据列：` +
    `高置信匹配 ${exactOrHigh} 题，中置信候选 ${mediumCount} 题，待消歧 ${ambigCount} 题，` +
    `未匹配 ${items.filter((i) => i.confidence === 'unmatched').length} 题；全部建议须经人工核对确认后生效。`;

  return {
    schema: SAV_HANDOFF_SCHEMA,
    requiresHumanConfirmation: true,
    items,
    unambiguousAssignments,
    unmatchedQuestionIds,
    unmappedHeaders,
    summary,
  };
}

function detectSavPolarity(savCol: SavColumn | null, min: number, max: number): LabelPolarity {
  if (!savCol || savCol.valueLabels.length < 2) {
    return 'missing_labels';
  }
  const numericEntries = savCol.valueLabels
    .filter((entry): entry is { value: number; label: string } => typeof entry.value === 'number' && entry.value >= min && entry.value <= max)
    .sort((a, b) => a.value - b.value);
  if (numericEntries.length < 2) {
    return 'missing_labels';
  }
  const lowest = numericEntries[0].label;
  const highest = numericEntries[numericEntries.length - 1].label;
  if (NEGATIVE_ANCHOR_RE.test(lowest) && POSITIVE_ANCHOR_RE.test(highest)) {
    return 'ascending_positive';
  }
  if (POSITIVE_ANCHOR_RE.test(lowest) && NEGATIVE_ANCHOR_RE.test(highest)) {
    return 'descending_negative';
  }
  return 'neutral_or_custom';
}

/**
 * Evaluates latent construct readiness for CFA / SEM (`>= 3` items per factor identification rule),
 * flags reverse-worded or inverted-polarity Likert items with exact `(min + max) - X` (`k + 1 - X`)
 * recoding formulas, and checks `.sav` measurement level hygiene.
 */
export function summarizeSavConstructReadiness(
  design: Questionnaire,
  savColumns: readonly SavColumn[] | null = null,
  assignments: readonly Assignment[] | null = null,
): SavConstructReadinessReport {
  const savByName = new Map<string, SavColumn>();
  if (savColumns) {
    for (const col of savColumns) savByName.set(col.name, col);
  }
  const colByQuestionId = new Map<string, string>();
  if (assignments) {
    for (const a of assignments) colByQuestionId.set(a.questionId, a.column);
  }

  const grouped = new Map<string, DesignQuestion[]>();
  for (const q of design.questions) {
    if (q.type !== 'likert') continue;
    const constructName = q.construct.trim();
    if (!constructName) continue;
    const list = grouped.get(constructName) ?? [];
    list.push(q);
    grouped.set(constructName, list);
  }

  const warnings: string[] = [];
  let reverseRecodeCount = 0;

  const constructs: ConstructReadinessEntry[] = [...grouped.entries()].map(([construct, questions]) => {
    const itemCount = questions.length;
    // Single-factor CFA degrees of freedom: p(p + 1)/2 - 2p = p(p - 3)/2
    const df = Math.trunc((itemCount * (itemCount - 3)) / 2);
    const identificationStatus: ConstructReadinessEntry['identificationStatus'] =
      itemCount >= 4
        ? 'over_identified'
        : itemCount === 3
          ? 'just_identified'
          : itemCount === 2
            ? 'under_identified'
            : 'single_item';
    const cfaIdentifiable = itemCount >= 3;

    const boundsSet = new Set(questions.map((q) => `${q.min ?? 1}..${q.max ?? 5}`));
    const mixedScaleBounds = boundsSet.size > 1;
    if (mixedScaleBounds) {
      warnings.push(`潜变量“${construct}”混用了不同级数的量表范围，合成或验证性因子分析前须先统一量纲。`);
    }

    const nominalSavColumns: string[] = [];
    const reverseItems: ReverseRecodeItemPlan[] = [];

    for (const q of questions) {
      const min = q.min ?? 1;
      const max = q.max ?? 5;
      const mappedCol = colByQuestionId.get(q.id) ?? (savByName.has(q.variable) ? q.variable : null);
      const savCol = mappedCol ? (savByName.get(mappedCol) ?? null) : null;
      if (savCol && savCol.measurement === 'nominal') {
        nominalSavColumns.push(savCol.name);
      }
      const polarity = detectSavPolarity(savCol, min, max);
      const savPolarityInverted = polarity === 'descending_negative';
      const minPosMaxNeg = POSITIVE_ANCHOR_RE.test(q.minLabel) && NEGATIVE_ANCHOR_RE.test(q.maxLabel);
      const implicitNegativeWording = !q.reverse && NEGATIVE_STEM_RE.test(q.text);
      const needsReverseRecode = q.reverse || savPolarityInverted || minPosMaxNeg || implicitNegativeWording;

      const pivotSum = min + max;
      const formula = min === 1 ? `X_rev = ${max + 1} - X` : `X_rev = ${pivotSum} - X`;
      const mappingPairs: { from: number; to: number }[] = [];
      if (Number.isInteger(min) && Number.isInteger(max) && max > min && max - min <= 20) {
        for (let score = min; score <= max; score += 1) {
          mappingPairs.push({ from: score, to: pivotSum - score });
        }
      }

      if (needsReverseRecode) {
        reverseRecodeCount += 1;
        const reasons: string[] = [];
        if (q.reverse) reasons.push('问卷设计已标记反向题');
        if (savPolarityInverted || minPosMaxNeg) reasons.push(`值标签呈“${min}=正向、${max}=负向”倒置极性`);
        if (implicitNegativeWording) reasons.push('题干含否定或障碍语义');
        reverseItems.push({
          questionId: q.id,
          variable: q.variable,
          column: mappedCol,
          explicitReverseFlag: q.reverse,
          implicitNegativeWording,
          savPolarityInverted: savPolarityInverted || minPosMaxNeg,
          needsReverseRecode: true,
          min,
          max,
          formula,
          mappingPairs,
          polarity,
          note: `${q.variable}（${reasons.join('；')}）需在信度与因子分析前按 ${formula} 反向重编码。`,
        });
      }
    }

    if (nominalSavColumns.length > 0) {
      warnings.push(
        `潜变量“${construct}”关联列 ${nominalSavColumns.join('、')} 在 SAV 中登记为名义尺度，分析时应按定序量表处理且缺失值严禁算术均值插补。`,
      );
    }
    if (!cfaIdentifiable) {
      warnings.push(
        itemCount === 2
          ? `潜变量“${construct}”仅有 2 道量表题（自由度 df = -1），独立单因子 CFA 欠识别，建议增补至至少 3 题或改报双题相关系数。`
          : `潜变量“${construct}”仅有 1 道观测题，无法分离随机测量误差，不可单独构建潜变量因子模型。`,
      );
    }

    const guidance =
      identificationStatus === 'over_identified'
        ? `含 ${itemCount} 道题项（单因子 df = ${df}），满足 CFA 过识别与内部一致性检验条件。`
        : identificationStatus === 'just_identified'
          ? `含 3 道题项（单因子恰好识别 df = 0），与其余潜变量联立进入多因子 CFA 或 SEM 时可正常估计模型拟合度。`
          : identificationStatus === 'under_identified'
            ? `仅 2 道题项，单因子 CFA 欠识别，需施加等载荷约束或扩充至 3 题以上。`
            : `仅 1 道单题指标，仅可作为显变量纳入回归或组间比较。`;

    return {
      construct,
      itemCount,
      questionIds: questions.map((q) => q.id),
      variables: questions.map((q) => q.variable),
      cfaIdentifiable,
      identificationStatus,
      degreesOfFreedom: df,
      mixedScaleBounds,
      nominalSavColumns,
      reverseItems,
      guidance,
    };
  });

  const cfaReadyCount = constructs.filter((c) => c.cfaIdentifiable).length;
  const underIdentifiedConstructs = constructs.filter((c) => !c.cfaIdentifiable).map((c) => c.construct);
  const summary =
    constructs.length === 0
      ? '当前问卷尚未设置带构念归属的李克特量表题。'
      : `共诊断 ${constructs.length} 个潜变量构念：${cfaReadyCount} 个满足 CFA 至少 3 题识别条件，` +
        `${underIdentifiedConstructs.length} 个题数不足，识别出 ${reverseRecodeCount} 道需按 k + 1 - X 反向重编码题项。`;

  return {
    schema: 'sav-construct-readiness/v1',
    constructCount: constructs.length,
    cfaReadyCount,
    underIdentifiedConstructs,
    reverseRecodeCount,
    constructs,
    warnings,
    summary,
  };
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

/**
 * Runs a deterministic 4-stage fieldwork data-cleaning funnel audit:
 * Stage 1: Completeness & high row/column missingness
 * Stage 2: Response duration floor & attention-trap accuracy
 * Stage 3: Row-wise straightlining (`SD = 0` across `>= 3` Likert items)
 * Stage 4: Out-of-bounds / non-numeric scale violations & effective recovery band
 */
export function auditFourStageCleaningReadiness(
  table: SurveyTable,
  options: FourStageCleaningOptions = {},
): FourStageCleaningAudit {
  const missingCodes = [...(options.missingCodes ?? [])];
  const maxRowMissingRate = options.maxRowMissingRate ?? 0.2;
  const totalRows = table.rows.length;
  const colCount = table.headers.length;

  const likertCols =
    options.likertColumns !== undefined
      ? [...options.likertColumns].filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < colCount)
      : likertCandidates(table, missingCodes);

  if (totalRows === 0 || colCount === 0) {
    const emptyStages: [CleaningStageRecord, CleaningStageRecord, CleaningStageRecord, CleaningStageRecord] = [
      {
        stage: 1,
        id: 'stage1_completeness',
        title: '第一阶：答卷完整性与缺失筛查',
        configured: true,
        flaggedRows: 0,
        incrementalRemovedRows: 0,
        retainedRowsAfterStage: 0,
        ratePct: 0,
        detail: '当前数据表为空，尚无答卷记录。',
      },
      {
        stage: 2,
        id: 'stage2_duration_and_attention',
        title: '第二阶：作答时长与注意力核验',
        configured: false,
        flaggedRows: 0,
        incrementalRemovedRows: 0,
        retainedRowsAfterStage: 0,
        ratePct: 0,
        detail: '当前数据表为空。',
      },
      {
        stage: 3,
        id: 'stage3_straightlining',
        title: '第三阶：量表同行同分直线作答筛查',
        configured: false,
        flaggedRows: 0,
        incrementalRemovedRows: 0,
        retainedRowsAfterStage: 0,
        ratePct: 0,
        detail: '当前数据表为空。',
      },
      {
        stage: 4,
        id: 'stage4_out_of_range',
        title: '第四阶：计分越界与格式异常筛查',
        configured: false,
        flaggedRows: 0,
        incrementalRemovedRows: 0,
        retainedRowsAfterStage: 0,
        ratePct: 0,
        detail: '当前数据表为空。',
      },
    ];
    return {
      schema: 'four-stage-cleaning-audit/v1',
      totalRows: 0,
      issuedCount: options.issuedCount ?? null,
      grossResponseRatePct: null,
      overallCellMissingRatePct: 0,
      highMissingColumns: [],
      straightliningCount: 0,
      straightliningRatePct: 0,
      likertColumnsEvaluated: likertCols,
      outOfRangeCellCount: 0,
      outOfRangeRowCount: 0,
      flaggedRowCount: 0,
      cleanRowCount: 0,
      effectiveRatePct: 0,
      effectiveRecoveryBand: 'empty',
      stages: emptyStages,
      warnings: ['数据表尚未载入有效行。'],
      summary: '数据表为空，待导入原始答卷后执行四阶清洗诊断。',
    };
  }

  let totalMissingCells = 0;
  const colMissingCounts = new Array<number>(colCount).fill(0);

  const stage1Set = new Set<number>();
  const stage2Set = new Set<number>();
  const stage3Set = new Set<number>();
  const stage4Set = new Set<number>();
  let outOfRangeCellCount = 0;

  // Infer default Likert bounds when boundsByColumn is not explicitly supplied
  const effectiveBounds = new Map<number, { min: number; max: number }>();
  if (options.boundsByColumn) {
    for (const [k, v] of Object.entries(options.boundsByColumn)) {
      const colIdx = Number(k);
      if (Number.isInteger(colIdx) && colIdx >= 0 && colIdx < colCount) {
        effectiveBounds.set(colIdx, v);
      }
    }
  } else {
    for (const colIdx of likertCols) {
      effectiveBounds.set(colIdx, { min: 1, max: 7 });
    }
  }

  const hasDurationRule =
    options.durationColumn !== null &&
    options.durationColumn !== undefined &&
    Number.isInteger(options.durationColumn) &&
    options.durationColumn >= 0 &&
    options.durationColumn < colCount &&
    typeof options.minDurationSeconds === 'number' &&
    options.minDurationSeconds > 0;

  const hasAttentionRule =
    options.attentionCheck !== null &&
    options.attentionCheck !== undefined &&
    Number.isInteger(options.attentionCheck.column) &&
    options.attentionCheck.column >= 0 &&
    options.attentionCheck.column < colCount &&
    options.attentionCheck.expected.trim().length > 0;

  for (let r = 0; r < totalRows; r += 1) {
    const row = table.rows[r];
    let rowMissing = 0;
    for (let c = 0; c < colCount; c += 1) {
      const cell = row[c] ?? '';
      if (isMissing(cell, missingCodes)) {
        rowMissing += 1;
        colMissingCounts[c] += 1;
        totalMissingCells += 1;
      }
    }
    if (rowMissing === colCount || rowMissing / colCount > maxRowMissingRate) {
      stage1Set.add(r);
    }

    if (hasDurationRule) {
      const rawDur = row[options.durationColumn!] ?? '';
      const durVal = finiteNumber(rawDur);
      if (durVal !== null && durVal < options.minDurationSeconds!) {
        stage2Set.add(r);
      }
    }
    if (hasAttentionRule) {
      const rawAtt = (row[options.attentionCheck!.column] ?? '').trim();
      if (!rawAtt || isMissing(rawAtt, missingCodes) || rawAtt !== options.attentionCheck!.expected.trim()) {
        stage2Set.add(r);
      }
    }

    if (likertCols.length >= 3) {
      const observedScores: number[] = [];
      for (const c of likertCols) {
        const cell = row[c] ?? '';
        if (isMissing(cell, missingCodes)) continue;
        const val = finiteNumber(cell);
        if (val !== null) observedScores.push(val);
      }
      if (observedScores.length >= 3) {
        const first = observedScores[0];
        if (observedScores.every((v) => v === first)) {
          stage3Set.add(r);
        }
      }
    }

    for (const [colIdx, bounds] of effectiveBounds.entries()) {
      const cell = row[colIdx] ?? '';
      if (isMissing(cell, missingCodes)) continue;
      const val = finiteNumber(cell);
      if (val === null || val < bounds.min || val > bounds.max) {
        outOfRangeCellCount += 1;
        stage4Set.add(r);
      }
    }
  }

  const cumulative = new Set<number>();
  const consumeStage = (set: Set<number>): { inc: number; retained: number } => {
    let inc = 0;
    for (const idx of set) {
      if (!cumulative.has(idx)) {
        cumulative.add(idx);
        inc += 1;
      }
    }
    return { inc, retained: totalRows - cumulative.size };
  };

  const s1 = consumeStage(stage1Set);
  const s2 = consumeStage(stage2Set);
  const s3 = consumeStage(stage3Set);
  const s4 = consumeStage(stage4Set);

  const stages: [CleaningStageRecord, CleaningStageRecord, CleaningStageRecord, CleaningStageRecord] = [
    {
      stage: 1,
      id: 'stage1_completeness',
      title: '第一阶：答卷完整性与高缺失筛查',
      configured: true,
      flaggedRows: stage1Set.size,
      incrementalRemovedRows: s1.inc,
      retainedRowsAfterStage: s1.retained,
      ratePct: roundPct(stage1Set.size, totalRows),
      detail: `筛查全空或单份缺失率超过 ${Math.round(maxRowMissingRate * 100)}% 的答卷，标记 ${stage1Set.size} 份。`,
    },
    {
      stage: 2,
      id: 'stage2_duration_and_attention',
      title: '第二阶：作答时长与注意力题筛查',
      configured: hasDurationRule || hasAttentionRule,
      flaggedRows: stage2Set.size,
      incrementalRemovedRows: s2.inc,
      retainedRowsAfterStage: s2.retained,
      ratePct: roundPct(stage2Set.size, totalRows),
      detail:
        hasDurationRule || hasAttentionRule
          ? `按最短合理时长或注意力核验题筛查，标记 ${stage2Set.size} 份（新增剔除候选 ${s2.inc} 份）。`
          : '未指定时长列或注意力题，本阶保留原样本并在质量控制面板按需启用。',
    },
    {
      stage: 3,
      id: 'stage3_straightlining',
      title: '第三阶：量表同行同分直线作答筛查',
      configured: likertCols.length >= 3,
      flaggedRows: stage3Set.size,
      incrementalRemovedRows: s3.inc,
      retainedRowsAfterStage: s3.retained,
      ratePct: roundPct(stage3Set.size, totalRows),
      detail:
        likertCols.length >= 3
          ? `跨 ${likertCols.length} 道量表题核验行内标准差 SD = 0，检出机械直线作答 ${stage3Set.size} 份（新增剔除候选 ${s3.inc} 份）。`
          : '量表候选列少于 3 列，暂不执行跨题直线作答筛查。',
    },
    {
      stage: 4,
      id: 'stage4_out_of_range',
      title: '第四阶：计分越界与异常取值筛查',
      configured: effectiveBounds.size > 0,
      flaggedRows: stage4Set.size,
      incrementalRemovedRows: s4.inc,
      retainedRowsAfterStage: s4.retained,
      ratePct: roundPct(stage4Set.size, totalRows),
      detail:
        effectiveBounds.size > 0
          ? `核验 ${effectiveBounds.size} 列计分上下界与数值合法性，检出越界单元格 ${outOfRangeCellCount} 处（涉及 ${stage4Set.size} 份答卷）。`
          : '未配置数值边界列，未检出越界项。',
    },
  ];

  const overallCellMissingRatePct = roundPct(totalMissingCells, totalRows * colCount);
  const highMissingColumns = colMissingCounts
    .map((cnt, idx) => ({
      columnIndex: idx,
      header: table.columnLabels?.[table.headers[idx]] ?? table.headers[idx],
      missingRatePct: roundPct(cnt, totalRows),
    }))
    .filter((item) => item.missingRatePct >= 15);

  const flaggedRowCount = cumulative.size;
  const cleanRowCount = totalRows - flaggedRowCount;
  const effectiveRatePct = roundPct(cleanRowCount, totalRows);

  const effectiveRecoveryBand: EffectiveRecoveryBand =
    effectiveRatePct >= 85
      ? 'excellent'
      : effectiveRatePct >= 70
        ? 'acceptable'
        : effectiveRatePct >= 50
          ? 'caution'
          : 'critical';

  const grossResponseRatePct =
    typeof options.issuedCount === 'number' && options.issuedCount >= totalRows && options.issuedCount > 0
      ? roundPct(totalRows, options.issuedCount)
      : null;

  const warnings: string[] = [];
  if (highMissingColumns.length > 0) {
    warnings.push(
      `存在 ${highMissingColumns.length} 个缺失率不低于 15% 的变量，定序李克特量表缺失值严禁使用算术均值或邻近点均值硬插补，建议核查跳题口径或报告完整案例分析范围。`,
    );
  }
  if (stage3Set.size > 0 && roundPct(stage3Set.size, totalRows) >= 10) {
    warnings.push(
      `量表同行同分直线作答（SD = 0）占比达 ${roundPct(stage3Set.size, totalRows)}%，建议结合反向计分题与游程检验进一步核验随机性。`,
    );
  }
  if (outOfRangeCellCount > 0) {
    warnings.push(`检出 ${outOfRangeCellCount} 处超出题目合法计分区间或非数值混入的异常记录，须在正式建模前核实修正。`);
  }
  if (effectiveRecoveryBand === 'caution' || effectiveRecoveryBand === 'critical') {
    warnings.push(
      `四阶筛查后净有效率为 ${effectiveRatePct}%，损耗偏高，建议在报告数据清洗章节披露各阶剔除依据并检验样本结构偏差。`,
    );
  }

  const bandLabel =
    effectiveRecoveryBand === 'excellent'
      ? '优质高有效率区间'
      : effectiveRecoveryBand === 'acceptable'
        ? '常规合格区间'
        : effectiveRecoveryBand === 'caution'
          ? '损耗偏高需关注区间'
          : '高损耗阻断预警区间';

  const summary =
    `原始回收 ${totalRows} 份，经四阶清洗漏斗（缺失筛查 → 时长与注意力 → 量表直线作答 SD = 0 → 越界异常）共标记 ${flaggedRowCount} 份，` +
    `净有效样本 ${cleanRowCount} 份（有效率 ${effectiveRatePct}%，处于${bandLabel}）。`;

  return {
    schema: 'four-stage-cleaning-audit/v1',
    totalRows,
    issuedCount: options.issuedCount ?? null,
    grossResponseRatePct,
    overallCellMissingRatePct,
    highMissingColumns,
    straightliningCount: stage3Set.size,
    straightliningRatePct: roundPct(stage3Set.size, totalRows),
    likertColumnsEvaluated: likertCols,
    outOfRangeCellCount,
    outOfRangeRowCount: stage4Set.size,
    flaggedRowCount,
    cleanRowCount,
    effectiveRatePct,
    effectiveRecoveryBand,
    stages,
    warnings,
    summary,
  };
}
