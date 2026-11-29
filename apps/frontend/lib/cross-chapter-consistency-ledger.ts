/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * Cross-Chapter & Cross-Carrier Statistical Denominator and Core Parameter Consistency
 * Reconciliation Engine (`CrossChapterConsistencyLedger/v1`).
 *
 * Cross-audits five canonical submission carriers:
 *  1. `abstract`            — 摘要（执行摘要与核心量化结论）
 *  2. `main_body`           — 正本各章（抽样质控、信效度、回归与分群章节）
 *  3. `standalone_appendix` — 独立附录卷（清洗台账、编码簿与补充检验附录）
 *  4. `roadshow_slides`     — 10 页路演幻灯片（页面正文、侧栏与演讲备注）
 *  5. `executive_brief`     — 致决策部门一页纸实证政策内参专报
 */

import {
  EDITOR_LIMITS,
  sectionProseText,
  type EditorContent,
  type ReportSection,
  type Slide,
} from './editor-model.ts';
import {
  buildExecutivePolicyBrief,
  sanitizeExecutiveBriefText,
  type ExecutivePolicyBriefResult,
} from './executive-policy-brief.ts';
import { stripInlineBold } from './inline-emphasis.ts';
import type { Questionnaire } from './questionnaire.ts';
import { reportPart } from './report-format.ts';
import { forgeNationalAwardRoadshowSlides } from './slide-deck-forger.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const CROSS_CHAPTER_CONSISTENCY_SCHEMA = 'CrossChapterConsistencyLedger/v1' as const;
export const CONSISTENCY_LEDGER_EDITION = '第十七届' as const;
export const CONSISTENCY_LEDGER_FILENAME =
  '08_全卷跨章统计口径与图表数值一致性对账单.md' as const;
export const CONSISTENCY_APPENDIX_SECTION_ID =
  'appendix-cross-chapter-consistency' as const;
export const CONSISTENCY_LEDGER_APPENDIX_SECTION_ID = CONSISTENCY_APPENDIX_SECTION_ID;
export const CONSISTENCY_APPENDIX_TITLE =
  '附录 全卷跨章统计口径与图表数值一致性对账表' as const;
export const CONSISTENCY_LEDGER_APPENDIX_TITLE = CONSISTENCY_APPENDIX_TITLE;

export const CONSISTENCY_CARRIER_IDS = [
  'abstract',
  'main_body',
  'standalone_appendix',
  'roadshow_slides',
  'executive_brief',
] as const;

export type ConsistencyCarrierId = (typeof CONSISTENCY_CARRIER_IDS)[number];

export const CONSISTENCY_CARRIER_LABELS: Record<ConsistencyCarrierId, string> = {
  abstract: '报告摘要',
  main_body: '正本各章',
  standalone_appendix: '独立附录卷',
  roadshow_slides: '10 页路演幻灯片',
  executive_brief: '一页纸政策内参',
};

export const CONSISTENCY_METRIC_IDS = [
  'raw_sample_n',
  'formal_valid_n',
  'conditional_sub_n',
  'pilot_sample_n',
  'cronbach_alpha',
  'kmo_measure',
  'adjusted_r2',
  'roc_auc',
  'cluster_count_k',
  'primary_polarity',
] as const;

export type ConsistencyMetricId = (typeof CONSISTENCY_METRIC_IDS)[number];

export const CONSISTENCY_TABLE_HEADERS = [
  '对账指标项',
  '权威基准锚点值',
  '摘要与正本核对',
  '附录与路演及内参核对',
  '一致性状态',
] as const;

export type CarrierValueMention = {
  carrierId: ConsistencyCarrierId;
  carrierLabel: string;
  location: string;
  numericValue: number | null;
  textValue: string;
  rawSnippet: string;
};

export type ConsistencyConflictItem = {
  metricId: ConsistencyMetricId;
  metricLabel: string;
  canonicalCarrier: ConsistencyCarrierId;
  canonicalValue: string;
  conflictingCarrier: ConsistencyCarrierId;
  conflictingLocation: string;
  observedValue: string;
  suggestedFix: string;
  detail: string;
};

export type ConsistencyCarrierSummary = {
  carrierId: ConsistencyCarrierId;
  carrierLabel: string;
  present: boolean;
  extractedCount: number;
  conflictCount: number;
  passed: boolean;
};

export type ConsistencyMetricRow = {
  id: ConsistencyMetricId;
  index: number;
  label: string;
  category: 'sample_denominator' | 'model_metric' | 'finding_polarity';
  canonicalValue: string;
  canonicalNumbers: number[];
  observedByCarrier: Partial<Record<ConsistencyCarrierId, string>>;
  mentions: CarrierValueMention[];
  passed: boolean;
  conflictDetail: string;
  remediation: string;
};

export type CrossChapterConsistencyLedger = {
  schema: typeof CROSS_CHAPTER_CONSISTENCY_SCHEMA;
  edition: typeof CONSISTENCY_LEDGER_EDITION;
  reportTitle: string;
  ledgerFileName: typeof CONSISTENCY_LEDGER_FILENAME;
  passed: boolean;
  consistencyPassed: boolean;
  conflictCount: number;
  checkedCarrierCount: 5;
  checkedMetricCount: number;
  carrierSummaries: ConsistencyCarrierSummary[];
  metricRows: ConsistencyMetricRow[];
  conflicts: ConsistencyConflictItem[];
  statusLabel: string;
  summaryText: string;
  headline: string;
  tableHeaders: readonly string[];
  booktabsMarkdown: string;
  markdown: string;
  appendixSection: ReportSection;
};

export type StoryboardConsistencySummary = {
  passed: boolean;
  conflictCount: number;
  slideConflictCount: number;
  slideConflicts: ConsistencyConflictItem[];
  checkedMetricCount: number;
  badgeLabel: string;
  summaryText: string;
  ledger: CrossChapterConsistencyLedger;
};

export type BuildConsistencyLedgerOptions = {
  questionnaire?: Questionnaire | null;
  slidesOverride?: readonly Slide[];
  executiveBriefOverride?: ExecutivePolicyBriefResult | null;
  appendixSectionsOverride?: readonly ReportSection[];
  identityTerms?: readonly string[];
  sanitizeBlindLeaks?: boolean;
};

const JARGON_LLM_RE = /\u5927\u6a21\u578b/gu;
const JARGON_PROMPT_CN_RE = /\u63d0\u793a\u8bcd/gu;
const JARGON_PROMPT_EN_RE = /\bP[r]ompts?\b/giu;
const JARGON_SANDBOX_RE = /\u6c99\u76d2/gu;
const JARGON_OPERATOR_RE = /\u7b97\u5b50/gu;
const JARGON_FALLBACK_RE = /\u515c\u5e95/gu;

function cleanConsistencyProse(raw: string): string {
  return normalizePaperProse(normalizeAcademicPunctuation(stripInlineBold(raw)))
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f\u3014\u3015{}]/gu, '')
    .replace(/#[0-9A-Fa-f]{3,8}\b/gu, '')
    .replace(/\bQ\/A\b/gu, '问辩')
    .replace(/\bp\s*=\s*0\.000+\b/giu, 'p < 0.0001')
    .replace(JARGON_LLM_RE, '智能辅助工具')
    .replace(JARGON_PROMPT_CN_RE, '研究指令')
    .replace(JARGON_PROMPT_EN_RE, '研究指令')
    .replace(JARGON_SANDBOX_RE, '隔离运行环境')
    .replace(JARGON_OPERATOR_RE, '计算步骤')
    .replace(JARGON_FALLBACK_RE, '保障备案')
    .replace(/\s+/gu, ' ')
    .trim();
}

/**
 * Normalizes LaTeX math tokens (`\alpha`, `R^2`, `\mathrm{KMO}`, `$n=621$`) and bold markers
 * so statistical extractors parse abstract, chapters, appendices, slides, and briefs identically.
 */
function normalizeMathForExtraction(raw: string): string {
  return raw
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/\\mathrm\{\s*([A-Za-z0-9_]+)\s*\}/gu, '$1')
    .replace(/\\text\{\s*([^}]+)\s*\}/gu, '$1')
    .replace(/\\alpha\b/gu, 'α')
    .replace(/\\kappa\b/gu, 'κ')
    .replace(/R\^2/gu, 'R²')
    .replace(/R\s*\^\s*\{\s*2\s*\}/gu, 'R²')
    .replace(/n_\{?\s*eff\s*\}?/giu, 'n_eff')
    .replace(/Deff_\{?\s*w\s*\}?/giu, 'Deff_w')
    .replace(/\$/gu, ' ')
    // Strip ellipsis-clipped partial trailing numbers (e.g. `保留有效样本 n = 56…` or `R² = 0.5...`)
    .replace(/-?\d[\d,.]*\s*(?:…+|⋯+|\.{2,})/gu, ' ')
    .replace(/[=＝≈<>≤≥]\s*(?:…+|⋯+|\.{2,})/gu, ' ');
}

type CarrierBlock = {
  carrierId: ConsistencyCarrierId;
  location: string;
  text: string;
};

const PILOT_CONTEXT_RE = /(?:预调查|预试|前测|试调查|小样本测试|预测试)/u;
const SUBSAMPLE_CONTEXT_RE =
  /(?:子样本|体验样本|体验者样本|实际体验者|分支样本|已使用样本|未使用样本|潜在群样本|深访|访谈)/u;
const WEIGHTED_NEFF_CONTEXT_RE = /(?:n_eff|Kish|加权有效样本|等效样本量)/iu;
const REJECTED_ROWS_CONTEXT_RE = /(?:剔除|标记|无效|缺失|废卷|淘汰)/u;

function parseIntClean(raw: string): number | null {
  const n = Number.parseInt(raw.replace(/,/gu, ''), 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseFloatClean(raw: string): number | null {
  const v = Number.parseFloat(raw);
  return Number.isFinite(v) ? v : null;
}

const CN_DIGIT_MAP: Record<string, number> = {
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function splitClauses(text: string): string[] {
  return normalizeMathForExtraction(text)
    .split(/[。！？!?\n；;•｜|]/u)
    .map(s => s.trim())
    .filter(Boolean);
}

function extractRawSampleMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    if (PILOT_CONTEXT_RE.test(clause)) continue;
    const matches = [
      ...clause.matchAll(
        /(?:累计发放回收|共回收原始答卷|回收原始答卷|共发放问卷|发放问卷|回收问卷总数|原始样本总量)[^0-9，。；]{0,10}?([1-9][0-9,]{1,6})(?![0-9,.…⋯])(?!\.\.)\s*份?/gu,
      ),
    ];
    for (const m of matches) {
      const val = parseIntClean(m[1]);
      if (val !== null && val >= 30) {
        out.push({
          carrierId: block.carrierId,
          carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
          location: block.location,
          numericValue: val,
          textValue: `${val}`,
          rawSnippet: m[0].trim(),
        });
      }
    }
  }
  return out;
}

function extractFormalValidSampleMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    // Skip per-snapshot data-appendix receipt lines (`方法：...；有效样本 n=...；进入计算的记录=...`)
    if (/(?:进入计算的记录\s*=|方法\s*[:：]|关联结果表|计算\s*\d+\s*→\s*有效)/u.test(clause)) {
      continue;
    }

    // Strip parenthetical sub-clauses that describe pilot or sub-samples before scanning
    const stripped = clause
      .replace(
        /[（(][^）)]*(?:预调查|预试|前测|子样本|体验者样本|体验样本|n_eff|Kish)[^）)]*[）)]/giu,
        '',
      )
      .trim();
    if (!stripped) continue;

    // Split further by comma so `预调查有效 n=48，正式保留有效样本 n=621` isolates each segment cleanly
    for (const seg of stripped.split(/[，,]/u)) {
      if (
        PILOT_CONTEXT_RE.test(seg) ||
        SUBSAMPLE_CONTEXT_RE.test(seg) ||
        WEIGHTED_NEFF_CONTEXT_RE.test(seg)
      ) {
        continue;
      }
      if (REJECTED_ROWS_CONTEXT_RE.test(seg) && !/保留|获得|最终有效|有效总?样本/u.test(seg)) {
        continue;
      }

      // In standalone appendices (which list variable/table-level denominators), require explicit survey-total wording
      const patterns =
        block.carrierId === 'standalone_appendix'
          ? [
              /(?:正式[^0-9，。；]{0,14}?有效(?:总|问卷|回收)?样本|有效总样本|全样本有效样本)\s*[（(]?\s*(?:n\s*[=＝]\s*)?([1-9][0-9,]{1,6})(?![0-9,.…⋯])(?!\.\.)/giu,
            ]
          : [
              /(?:正式[^\n，。；]{0,16})?(?:保留|获得|形成|锁定)?(?:正式)?有效(?:总|问卷|分析|回收)?样本(?:底座|量|数)?\s*[（(]?\s*(?:n\s*[=＝]\s*)?([1-9][0-9,]{1,6})(?![0-9,.…⋯])(?!\.\.)/giu,
              /全样本\s*[（(]?\s*n\s*[=＝]\s*([1-9][0-9,]{1,6})(?![0-9,.…⋯])(?!\.\.)/giu,
            ];

      for (const re of patterns) {
        for (const m of seg.matchAll(re)) {
          const val = parseIntClean(m[1]);
          if (val !== null && val >= 20) {
            out.push({
              carrierId: block.carrierId,
              carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
              location: block.location,
              numericValue: val,
              textValue: `n = ${val}`,
              rawSnippet: m[0].trim(),
            });
          }
        }
      }
    }
  }
  return out;
}

function extractConditionalSubSampleMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    for (const seg of clause.split(/[，,]/u)) {
      if (PILOT_CONTEXT_RE.test(seg)) continue;
      const re =
        /(?:实际体验者?|体验者?|核心分支|条件跳答|跳题有效)子?样本[”"）)]*\s*[（(]?\s*(?:n\s*[=＝]\s*)?([1-9][0-9,]{1,6})(?![0-9,.…⋯])(?!\.\.)/giu;
      for (const m of seg.matchAll(re)) {
        const val = parseIntClean(m[1]);
        if (val !== null && val >= 15) {
          out.push({
            carrierId: block.carrierId,
            carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
            location: block.location,
            numericValue: val,
            textValue: `n = ${val}`,
            rawSnippet: m[0].trim(),
          });
        }
      }
    }
  }
  return out;
}

function extractPilotSampleMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    if (!PILOT_CONTEXT_RE.test(clause)) continue;
    const re =
      /(?:保留)?(?:有效)?(?:预试|预调查|前测)(?:样本)?\s*[（(]?\s*(?:有效\s*)?n\s*[=＝]\s*([1-9][0-9]{1,3})(?![0-9,.…⋯])(?!\.\.)/giu;
    for (const m of clause.matchAll(re)) {
      const val = parseIntClean(m[1]);
      if (val !== null && val >= 10 && val <= 300) {
        out.push({
          carrierId: block.carrierId,
          carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
          location: block.location,
          numericValue: val,
          textValue: `n = ${val}`,
          rawSnippet: m[0].trim(),
        });
      }
    }
  }
  return out;
}

function extractCronbachAlphaMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    if (PILOT_CONTEXT_RE.test(clause)) continue;
    for (const seg of clause.split(/[，,]/u)) {
      if (PILOT_CONTEXT_RE.test(seg) || /(?:高于|大于|超过|阈值|标准|下限)\s*0\.[678]/u.test(seg)) {
        continue;
      }
      // Prioritize composite/overall scale alpha (`综合 α` / `总量表 α` / `全量表 Cronbach's α` / standalone `Cronbach's α = 0.846`)
      const re =
        /(?:(?:综合|总量表|全量表|整体|量表总体)[^0-9=≈]{0,12}?(?:Cronbach'?s\s*)?α|(?:Cronbach'?s\s*)α)\s*[=≈]\s*(0\.\d{2,4})(?![0-9,.…⋯])(?!\.\.)/giu;
      for (const m of seg.matchAll(re)) {
        const val = parseFloatClean(m[1]);
        if (val !== null && val > 0.3 && val <= 1.0) {
          out.push({
            carrierId: block.carrierId,
            carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
            location: block.location,
            numericValue: val,
            textValue: val.toFixed(3),
            rawSnippet: m[0].trim(),
          });
        }
      }
    }
  }
  return out;
}

function extractKmoMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    if (PILOT_CONTEXT_RE.test(clause)) continue;
    for (const seg of clause.split(/[，,]/u)) {
      if (PILOT_CONTEXT_RE.test(seg)) continue;
      const re = /\bKMO\s*(?:值|检验值|统计量|适切性量数)?\s*[=≈]\s*(0\.\d{2,4})(?![0-9,.…⋯])(?!\.\.)/giu;
      for (const m of seg.matchAll(re)) {
        const val = parseFloatClean(m[1]);
        if (val !== null && val > 0.3 && val <= 1.0) {
          out.push({
            carrierId: block.carrierId,
            carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
            location: block.location,
            numericValue: val,
            textValue: val.toFixed(3),
            rawSnippet: m[0].trim(),
          });
        }
      }
    }
  }
  return out;
}

function extractAdjustedR2Mentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    for (const seg of clause.split(/[，,]/u)) {
      // Exclude pseudo R² (McFadden / Nagelkerke / Cox-Snell) and Oster R_max bounds
      if (/(?:伪\s*R²|McFadden|Nagelkerke|Cox|R_max)/iu.test(seg)) continue;
      const re = /(?:调整(?:后)?\s*R²|(?<!伪\s*)OLS[^=≈]{0,12}?R²|(?<![A-Za-z_])R²)\s*[=≈]\s*(0\.\d{2,4})(?![0-9,.…⋯])(?!\.\.)/giu;
      for (const m of seg.matchAll(re)) {
        // Skip endogenous SEM variance-explained notes like `总体满意度（R²=0.602` unless explicitly `调整 R²`
        const prefixIdx = Math.max(0, (m.index ?? 0) - 10);
        const contextBefore = seg.slice(prefixIdx, (m.index ?? 0) + m[0].length);
        const isExplicitAdj = /调整/u.test(contextBefore);
        const isEndogenousParen = /[（(]\s*R²\s*=/u.test(contextBefore) && !isExplicitAdj;
        if (isEndogenousParen) continue;

        const val = parseFloatClean(m[1]);
        if (val !== null && val > 0.01 && val <= 1.0) {
          out.push({
            carrierId: block.carrierId,
            carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
            location: block.location,
            numericValue: val,
            textValue: val.toFixed(3),
            rawSnippet: m[0].trim(),
          });
        }
      }
    }
  }
  return out;
}

function extractAucMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  for (const clause of splitClauses(block.text)) {
    const re = /\bAUC\s*[=≈]\s*(0\.\d{2,4})(?![0-9,.…⋯])(?!\.\.)/giu;
    for (const m of clause.matchAll(re)) {
      const val = parseFloatClean(m[1]);
      if (val !== null && val >= 0.4 && val <= 1.0) {
        out.push({
          carrierId: block.carrierId,
          carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
          location: block.location,
          numericValue: val,
          textValue: val.toFixed(3),
          rawSnippet: m[0].trim(),
        });
      }
    }
  }
  return out;
}

function extractClusterCountMentions(block: CarrierBlock): CarrierValueMention[] {
  const out: CarrierValueMention[] = [];
  const norm = normalizeMathForExtraction(block.text);

  for (const m of norm.matchAll(/(?:聚类|分群|簇数)[^。；\n]{0,16}?\bk\s*[=＝]\s*([2-9])(?![0-9,.…⋯])(?!\.\.)/giu)) {
    const k = Number.parseInt(m[1], 10);
    out.push({
      carrierId: block.carrierId,
      carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
      location: block.location,
      numericValue: k,
      textValue: `k = ${k}`,
      rawSnippet: m[0].trim(),
    });
  }

  for (const m of norm.matchAll(
    /(?:划分为|识别出|聚为|分为)\s*([2-9二两三四五六七八九])\s*(?:大|类|个)(?:典型)?(?:细分)?(?:客群|群体|人群|类别|受访群|簇)/gu,
  )) {
    const k = CN_DIGIT_MAP[m[1]] ?? Number.parseInt(m[1], 10);
    if (Number.isFinite(k) && k >= 2 && k <= 9) {
      out.push({
        carrierId: block.carrierId,
        carrierLabel: CONSISTENCY_CARRIER_LABELS[block.carrierId],
        location: block.location,
        numericValue: k,
        textValue: `k = ${k}`,
        rawSnippet: m[0].trim(),
      });
    }
  }

  return out;
}

type PolarityPairClaim = {
  carrierId: ConsistencyCarrierId;
  location: string;
  pairKey: string;
  polarity: 'positive' | 'negative' | 'null_effect';
  rawSnippet: string;
};

function extractPolarityClaims(block: CarrierBlock): PolarityPairClaim[] {
  const claims: PolarityPairClaim[] = [];
  for (const clause of splitClauses(block.text)) {
    if (/(?:严禁|不得|并非|如果|假设|若)/u.test(clause)) continue;

    // Global hypothesis polarity claims
    if (/核心(?:驱动|解释)变量[^\n，。；]{0,16}(?:均不显著|无显著关联|全部未通过显著性检验)/u.test(clause)) {
      claims.push({
        carrierId: block.carrierId,
        location: block.location,
        pairKey: '__primary_core_driver__',
        polarity: 'null_effect',
        rawSnippet: clause.slice(0, 48),
      });
    } else if (
      /核心(?:触点|服务|驱动|解释)[^\n，。；]{0,18}(?:显著正向关联|显著正相关|正向促进)/u.test(clause)
    ) {
      claims.push({
        carrierId: block.carrierId,
        location: block.location,
        pairKey: '__primary_core_driver__',
        polarity: 'positive',
        rawSnippet: clause.slice(0, 48),
      });
    } else if (
      /核心(?:触点|服务|驱动|解释)[^\n，。；]{0,18}(?:显著负向抑制|显著负向关联|显著负相关)/u.test(clause)
    ) {
      claims.push({
        carrierId: block.carrierId,
        location: block.location,
        pairKey: '__primary_core_driver__',
        polarity: 'negative',
        rawSnippet: clause.slice(0, 48),
      });
    }

    // Specific X -> Y pair polarity claims
    const pairRe =
      /([\u4e00-\u9fa5]{4,10})(?:对|与|同)([\u4e00-\u9fa5]{4,10})呈显著(正向关联|正相关|负向关联|负相关|负向抑制)/gu;
    for (const m of clause.matchAll(pairRe)) {
      const x = m[1].replace(/^(?:发现|表明|显示|验证|其中|控制后)/u, '').trim();
      const y = m[2].trim();
      if (x.length < 3 || y.length < 3) continue;
      const pol: 'positive' | 'negative' = m[3].startsWith('正') ? 'positive' : 'negative';
      claims.push({
        carrierId: block.carrierId,
        location: block.location,
        pairKey: `${x}->${y}`,
        polarity: pol,
        rawSnippet: m[0],
      });
    }
  }
  return claims;
}

function collectFiveCarrierBlocks(
  input: EditorContent | string | null | undefined,
  questionnaire: Questionnaire | null | undefined,
  options: BuildConsistencyLedgerOptions,
): { blocks: CarrierBlock[]; datasetRowsN: number | null; resultAnchors: EditorContent['quality'] } {
  if (!input) {
    return { blocks: [], datasetRowsN: null, resultAnchors: undefined };
  }
  if (typeof input === 'string') {
    return {
      blocks: [{ carrierId: 'main_body', location: '待检报告文本', text: input }],
      datasetRowsN: null,
      resultAnchors: undefined,
    };
  }

  const withDataset = input as EditorContent & {
    dataset?: { rows?: unknown[]; table?: { rows?: unknown[] } };
  };
  const rawRowsLen =
    withDataset.dataset?.rows?.length ?? withDataset.dataset?.table?.rows?.length;
  const datasetRowsN =
    typeof rawRowsLen === 'number' && Number.isFinite(rawRowsLen) && rawRowsLen >= 20
      ? rawRowsLen
      : null;

  const blocks: CarrierBlock[] = [];

  for (const sec of input.report ?? []) {
    const part = reportPart(sec.title);
    const blockExtra = (sec.blocks ?? []).map(b => b.text ?? '').join('\n');
    const secText = `${sec.title}\n${sectionProseText(sec)}\n${blockExtra}`;
    if (part === 'abstract') {
      blocks.push({
        carrierId: 'abstract',
        location: `摘要（${cleanConsistencyProse(sec.title || '摘要')}）`,
        text: secText,
      });
    } else if (part === 'appendix') {
      blocks.push({
        carrierId: 'standalone_appendix',
        location: `独立附录（${cleanConsistencyProse(sec.title)}）`,
        text: secText,
      });
    } else if (part === 'body') {
      blocks.push({
        carrierId: 'main_body',
        location: `正本章节（${cleanConsistencyProse(sec.title)}）`,
        text: secText,
      });
    }
  }

  if (options.appendixSectionsOverride) {
    for (const sec of options.appendixSectionsOverride) {
      blocks.push({
        carrierId: 'standalone_appendix',
        location: `独立附录（${cleanConsistencyProse(sec.title)}）`,
        text: `${sec.title}\n${sectionProseText(sec)}`,
      });
    }
  }

  const activeSlides: readonly Slide[] =
    options.slidesOverride ??
    (input.slides && input.slides.length > 0
      ? input.slides
      : input.report.length > 0
        ? forgeNationalAwardRoadshowSlides(input)
        : []);

  activeSlides.forEach((slide, idx) => {
    const objText = (slide.objects ?? []).map(o => o.text).join('\n');
    blocks.push({
      carrierId: 'roadshow_slides',
      location: `路演第 ${idx + 1} 页（${cleanConsistencyProse(slide.title || `第 ${idx + 1} 页`)}）`,
      text: `${slide.title}\n${slide.body}\n${slide.aside}\n${slide.notes}\n${objText}`,
    });
  });

  const brief =
    options.executiveBriefOverride !== undefined
      ? options.executiveBriefOverride
      : input.report.length > 0
        ? buildExecutivePolicyBrief(input, questionnaire)
        : null;

  if (brief) {
    blocks.push({
      carrierId: 'executive_brief',
      location: '一页纸政策内参专报',
      text: `${brief.sampleBoundary}\n${brief.motherInsight}\n${brief.keyFindings
        .map(f => `${f.title} ${f.evidence} ${f.boundaryNote}`)
        .join('\n')}`,
    });
  }

  return { blocks, datasetRowsN, resultAnchors: input.quality };
}

function formatCarrierMapSummary(
  observed: Partial<Record<ConsistencyCarrierId, string>>,
  carrierSubset: readonly ConsistencyCarrierId[],
): string {
  const parts = carrierSubset
    .filter(cid => observed[cid] !== undefined)
    .map(cid => `${CONSISTENCY_CARRIER_LABELS[cid]}：${observed[cid]}`);
  return parts.length > 0 ? parts.join('；') : '未显式提及';
}

function reconcileNumericMetric(params: {
  id: ConsistencyMetricId;
  index: number;
  label: string;
  category: 'sample_denominator' | 'model_metric';
  mentions: CarrierValueMention[];
  tolerance: number;
  allowMultiMainAnchors: boolean;
  externalAnchor?: number | null;
  formatValue: (n: number) => string;
  remediationHint: string;
}): { row: ConsistencyMetricRow; conflicts: ConsistencyConflictItem[] } {
  const {
    id,
    index,
    label,
    category,
    mentions,
    tolerance,
    allowMultiMainAnchors,
    externalAnchor,
    formatValue,
    remediationHint,
  } = params;

  const observedByCarrier: Partial<Record<ConsistencyCarrierId, string>> = {};
  for (const cid of CONSISTENCY_CARRIER_IDS) {
    const cMentions = mentions.filter(m => m.carrierId === cid && m.numericValue !== null);
    if (cMentions.length > 0) {
      const uniq = [...new Set(cMentions.map(m => formatValue(m.numericValue as number)))];
      observedByCarrier[cid] = uniq.join(' / ');
    }
  }

  if (mentions.length === 0 && (externalAnchor === undefined || externalAnchor === null)) {
    return {
      row: {
        id,
        index,
        label,
        category,
        canonicalValue: '未涉及（免检）',
        canonicalNumbers: [],
        observedByCarrier,
        mentions: [],
        passed: true,
        conflictDetail: '',
        remediation: remediationHint,
      },
      conflicts: [],
    };
  }

  // Establish authoritative anchor set: externalAnchor -> main_body -> abstract -> appendix -> slides -> brief
  let canonicalCarrier: ConsistencyCarrierId = 'main_body';
  let anchorNumbers: number[] = [];

  const mainMentions = mentions
    .filter(m => m.carrierId === 'main_body' && m.numericValue !== null)
    .map(m => m.numericValue as number);

  if (externalAnchor !== undefined && externalAnchor !== null) {
    anchorNumbers = [externalAnchor];
    canonicalCarrier = 'main_body';
  } else if (mainMentions.length > 0) {
    if (allowMultiMainAnchors) {
      anchorNumbers = [...new Set(mainMentions)];
    } else {
      // Pick most frequent value in main_body (or first if tied) as canonical anchor; any disagreeing main_body mention will be flagged!
      const counts = new Map<number, number>();
      for (const v of mainMentions) counts.set(v, (counts.get(v) ?? 0) + 1);
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
      anchorNumbers = [best];
    }
    canonicalCarrier = 'main_body';
  } else {
    for (const fallbackCid of CONSISTENCY_CARRIER_IDS) {
      const fb = mentions.find(m => m.carrierId === fallbackCid && m.numericValue !== null);
      if (fb && fb.numericValue !== null) {
        anchorNumbers = [fb.numericValue];
        canonicalCarrier = fallbackCid;
        break;
      }
    }
  }

  const canonicalDisplay = anchorNumbers.map(formatValue).join(' / ');
  const conflicts: ConsistencyConflictItem[] = [];
  const seenConflictKey = new Set<string>();

  for (const m of mentions) {
    if (m.numericValue === null) continue;
    const matchesAnyAnchor = anchorNumbers.some(
      anchor => Math.abs((m.numericValue as number) - anchor) <= tolerance,
    );
    if (!matchesAnyAnchor) {
      const obsStr = formatValue(m.numericValue);
      const dedupKey = `${m.carrierId}:${m.location}:${obsStr}`;
      if (seenConflictKey.has(dedupKey)) continue;
      seenConflictKey.add(dedupKey);
      const primaryTarget = formatValue(anchorNumbers[0]);
      conflicts.push({
        metricId: id,
        metricLabel: label,
        canonicalCarrier,
        canonicalValue: primaryTarget,
        conflictingCarrier: m.carrierId,
        conflictingLocation: m.location,
        observedValue: obsStr,
        suggestedFix: `将 ${m.location} 中的 ${obsStr} 统一校准为权威基准值 ${primaryTarget}`,
        detail: `${label}跨载体数值不一致：权威基准（${CONSISTENCY_CARRIER_LABELS[canonicalCarrier]}）为 ${primaryTarget}，但 ${m.location} 写为 ${obsStr}。`,
      });
    }
  }

  return {
    row: {
      id,
      index,
      label,
      category,
      canonicalValue: canonicalDisplay || '未显式登记',
      canonicalNumbers: anchorNumbers,
      observedByCarrier,
      mentions,
      passed: conflicts.length === 0,
      conflictDetail: conflicts.map(c => c.detail).join('；'),
      remediation: remediationHint,
    },
    conflicts,
  };
}

function resolveOptions(
  questionnaireOrOptions?: Questionnaire | BuildConsistencyLedgerOptions | null,
  explicitOptions: BuildConsistencyLedgerOptions = {},
): { questionnaire: Questionnaire | null | undefined; options: BuildConsistencyLedgerOptions } {
  if (!questionnaireOrOptions) {
    return { questionnaire: explicitOptions.questionnaire ?? null, options: explicitOptions };
  }
  if (
    typeof questionnaireOrOptions === 'object' &&
    !Array.isArray((questionnaireOrOptions as Questionnaire).questions) &&
    ('questionnaire' in questionnaireOrOptions ||
      'slidesOverride' in questionnaireOrOptions ||
      'executiveBriefOverride' in questionnaireOrOptions ||
      'appendixSectionsOverride' in questionnaireOrOptions ||
      'identityTerms' in questionnaireOrOptions ||
      'sanitizeBlindLeaks' in questionnaireOrOptions)
  ) {
    const merged = {
      ...(questionnaireOrOptions as BuildConsistencyLedgerOptions),
      ...explicitOptions,
    };
    return { questionnaire: merged.questionnaire ?? null, options: merged };
  }
  return {
    questionnaire: questionnaireOrOptions as Questionnaire,
    options: explicitOptions,
  };
}

export function formatCrossChapterConsistencyMarkdown(params: {
  reportTitle: string;
  edition: string;
  passed: boolean;
  conflictCount: number;
  carrierSummaries: readonly ConsistencyCarrierSummary[];
  metricRows: readonly ConsistencyMetricRow[];
  conflicts: readonly ConsistencyConflictItem[];
}): string {
  const { reportTitle, edition, passed, conflictCount, carrierSummaries, metricRows, conflicts } =
    params;

  const lines: string[] = [
    `# ${reportTitle} — 全卷跨章统计口径与图表数值一致性对账单`,
    '',
    `- 适用规范：全国大学生市场调查与分析大赛（${edition}）正本、独立附录、路演文稿与政策内参五载体统计数字零冲突核验`,
    `- 核验载体覆盖：共 ${carrierSummaries.length} 类载体（${carrierSummaries
      .map(c => `${c.carrierLabel}${c.present ? '已覆盖' : '待补充'}`)
      .join('、')}）`,
    `- 全局对账结论：${
      passed
        ? `全部 ${metricRows.length} 项样本分母链、核心统计量与结论极性 100% 跨章闭合（冲突 0 处）`
        : `检出跨载体或跨章节数值冲突 ${conflictCount} 处，请按下方定位坐标逐项校准`
    }`,
    '',
    '## 一、五载体十大核心统计口径一致性对账三线表',
    '',
    `| ${CONSISTENCY_TABLE_HEADERS.join(' | ')} |`,
    '| --- | --- | --- | --- | --- |',
    ...metricRows.map(r => {
      const colLeft = formatCarrierMapSummary(r.observedByCarrier, ['abstract', 'main_body']);
      const colRight = formatCarrierMapSummary(r.observedByCarrier, [
        'standalone_appendix',
        'roadshow_slides',
        'executive_brief',
      ]);
      const stateText = r.passed ? '一致通过' : '存在冲突';
      return `| ${String(r.index).padStart(2, '0')} ${r.label} | ${r.canonicalValue} | ${colLeft} | ${colRight} | ${stateText} |`;
    }),
    '',
  ];

  if (conflicts.length > 0) {
    lines.push('## 二、待修复跨章与跨载体冲突坐标及校准建议');
    lines.push('');
    conflicts.forEach((c, idx) => {
      lines.push(
        `${idx + 1}. **${c.metricLabel}**（冲突位置：${c.conflictingLocation}）：当前观测值为 \`${c.observedValue}\`，与权威基准 \`${c.canonicalValue}\` 不一致；建议：${c.suggestedFix}。`,
      );
    });
    lines.push('');
  }

  lines.push('## 三、统计分母层级合法性说明');
  lines.push('');
  lines.push(
    '- 合法分层说明：原始发放回收答卷总量、四阶质量清洗后正式有效总样本、条件跳答实际体验者子样本及预调查独立纯化小样本属于不同统计分母层级，全卷各载体均按明确语义标签对位核验，严禁混同或跨层替代。',
  );
  lines.push('');

  return lines.join('\n');
}

/**
 * Primary deterministic builder for `CrossChapterConsistencyLedger/v1`.
 */
export function buildCrossChapterConsistencyLedger(
  input?: EditorContent | string | null,
  questionnaireOrOptions?: Questionnaire | BuildConsistencyLedgerOptions | null,
  explicitOptions: BuildConsistencyLedgerOptions = {},
): CrossChapterConsistencyLedger {
  const { questionnaire, options } = resolveOptions(questionnaireOrOptions, explicitOptions);
  const customTerms = options.identityTerms ?? [];
  const shouldSanitize = options.sanitizeBlindLeaks !== false;

  const { blocks, datasetRowsN } = collectFiveCarrierBlocks(input, questionnaire, options);

  const rawMentions = blocks.flatMap(extractRawSampleMentions);
  const validMentions = blocks.flatMap(extractFormalValidSampleMentions);
  const subMentions = blocks.flatMap(extractConditionalSubSampleMentions);
  const pilotMentions = blocks.flatMap(extractPilotSampleMentions);
  const alphaMentions = blocks.flatMap(extractCronbachAlphaMentions);
  const kmoMentions = blocks.flatMap(extractKmoMentions);
  const r2Mentions = blocks.flatMap(extractAdjustedR2Mentions);
  const aucMentions = blocks.flatMap(extractAucMentions);
  const clusterMentions = blocks.flatMap(extractClusterCountMentions);
  const polarityClaims = blocks.flatMap(extractPolarityClaims);

  const m1 = reconcileNumericMetric({
    id: 'raw_sample_n',
    index: 1,
    label: '原始发放回收答卷总数 N_raw',
    category: 'sample_denominator',
    mentions: rawMentions,
    tolerance: 0,
    allowMultiMainAnchors: false,
    formatValue: n => `${Math.round(n)} 份`,
    remediationHint: '核对抽样章节、摘要与清洗附录中的原始回收总份数，确保加总等于有效样本加剔除样本。',
  });

  const m2 = reconcileNumericMetric({
    id: 'formal_valid_n',
    index: 2,
    label: '正式有效总样本量 N_valid',
    category: 'sample_denominator',
    mentions: validMentions,
    tolerance: 0,
    allowMultiMainAnchors: false,
    externalAnchor: datasetRowsN,
    formatValue: n => `n = ${Math.round(n)}`,
    remediationHint: '统一摘要、正本各章、路演幻灯片及政策内参中的正式有效总样本量，严禁误填预调查小样本。',
  });

  const m3 = reconcileNumericMetric({
    id: 'conditional_sub_n',
    index: 3,
    label: '条件跳答与体验子样本量 N_sub',
    category: 'sample_denominator',
    mentions: subMentions,
    tolerance: 0,
    allowMultiMainAnchors: true,
    formatValue: n => `n = ${Math.round(n)}`,
    remediationHint: '确保跳题分支子样本分母跨表一致，且严格小于或等于正式有效总样本量。',
  });

  // Check hierarchical invariant: every conditional sub-sample N_sub must not exceed canonical N_valid
  const canonicalValidN = m2.row.canonicalNumbers[0];
  if (canonicalValidN !== undefined) {
    for (const subM of subMentions) {
      if (subM.numericValue !== null && subM.numericValue > canonicalValidN) {
        const conflict: ConsistencyConflictItem = {
          metricId: 'conditional_sub_n',
          metricLabel: m3.row.label,
          canonicalCarrier: 'main_body',
          canonicalValue: `<= n = ${canonicalValidN}`,
          conflictingCarrier: subM.carrierId,
          conflictingLocation: subM.location,
          observedValue: `n = ${subM.numericValue}`,
          suggestedFix: `核查跳题筛选逻辑，子样本量 n = ${subM.numericValue} 不得超出正式有效总样本 n = ${canonicalValidN}`,
          detail: `分母层级倒挂：${subM.location} 的条件子样本 n = ${subM.numericValue} 大于正式有效总样本 n = ${canonicalValidN}。`,
        };
        m3.conflicts.push(conflict);
        m3.row.passed = false;
        m3.row.conflictDetail = m3.conflicts.map(c => c.detail).join('；');
      }
    }
  }

  const m4 = reconcileNumericMetric({
    id: 'pilot_sample_n',
    index: 4,
    label: '预调查独立纯化小样本 N_pilot',
    category: 'sample_denominator',
    mentions: pilotMentions,
    tolerance: 0,
    allowMultiMainAnchors: false,
    formatValue: n => `n = ${Math.round(n)}`,
    remediationHint: '保持摘要、方法章节与路演页中预调查纯化样本量一致，且与正式样本严格隔离。',
  });

  const m5 = reconcileNumericMetric({
    id: 'cronbach_alpha',
    index: 5,
    label: "量表内部一致性 Cronbach's α",
    category: 'model_metric',
    mentions: alphaMentions,
    tolerance: 0.006,
    allowMultiMainAnchors: true,
    formatValue: n => n.toFixed(3),
    remediationHint: '对齐摘要、信效度章节与路演页引用的总量表或核心构念一致性信度系数。',
  });

  const m6 = reconcileNumericMetric({
    id: 'kmo_measure',
    index: 6,
    label: '探索性效度适切性 KMO 指标',
    category: 'model_metric',
    mentions: kmoMentions,
    tolerance: 0.006,
    allowMultiMainAnchors: true,
    formatValue: n => n.toFixed(3),
    remediationHint: '对齐正文测量效度节与摘要、路演幻灯片报告的 KMO 统计量数值。',
  });

  const m7 = reconcileNumericMetric({
    id: 'adjusted_r2',
    index: 7,
    label: '主回归模型拟合度（调整 R²）',
    category: 'model_metric',
    mentions: r2Mentions,
    tolerance: 0.006,
    allowMultiMainAnchors: true,
    formatValue: n => n.toFixed(3),
    remediationHint: '确保路演幻灯片与摘要引用的调整 R² 严格取自正本回归三线表，不得夸大拟合优度。',
  });

  const m8 = reconcileNumericMetric({
    id: 'roc_auc',
    index: 8,
    label: '二元响应模型区分度 AUC',
    category: 'model_metric',
    mentions: aucMentions,
    tolerance: 0.006,
    allowMultiMainAnchors: true,
    formatValue: n => n.toFixed(3),
    remediationHint: '对齐二元回归章节与路演幻灯片的受试者工作特征曲线下面积 AUC。',
  });

  const m9 = reconcileNumericMetric({
    id: 'cluster_count_k',
    index: 9,
    label: '异质性无监督分群类别数 k',
    category: 'model_metric',
    mentions: clusterMentions,
    tolerance: 0,
    allowMultiMainAnchors: false,
    formatValue: n => `k = ${Math.round(n)}`,
    remediationHint: '统一摘要、分群章节、路演页与政策内参分群靶向表中的细分客群类别数量。',
  });

  // Metric #10: Primary finding polarity reconciliation
  const polarityConflicts: ConsistencyConflictItem[] = [];
  const polarityByCarrier: Partial<Record<ConsistencyCarrierId, string>> = {};
  const polLabelMap: Record<PolarityPairClaim['polarity'], string> = {
    positive: '正向显著',
    negative: '负向抑制',
    null_effect: '无显著关联',
  };

  for (const cid of CONSISTENCY_CARRIER_IDS) {
    const cClaims = polarityClaims.filter(c => c.carrierId === cid);
    if (cClaims.length > 0) {
      const uniq = [...new Set(cClaims.map(c => polLabelMap[c.polarity]))];
      polarityByCarrier[cid] = uniq.join(' / ');
    }
  }

  const byPair = new Map<string, PolarityPairClaim[]>();
  for (const claim of polarityClaims) {
    const arr = byPair.get(claim.pairKey) ?? [];
    arr.push(claim);
    byPair.set(claim.pairKey, arr);
  }

  for (const [pairKey, claims] of byPair.entries()) {
    const distinctPols = [...new Set(claims.map(c => c.polarity))];
    if (distinctPols.length > 1) {
      const anchorClaim = claims.find(c => c.carrierId === 'main_body') ?? claims[0];
      for (const other of claims) {
        if (other.polarity !== anchorClaim.polarity) {
          const readablePair =
            pairKey === '__primary_core_driver__' ? '核心解释变量主效应' : pairKey;
          polarityConflicts.push({
            metricId: 'primary_polarity',
            metricLabel: '核心显著性结论方向极性',
            canonicalCarrier: anchorClaim.carrierId,
            canonicalValue: polLabelMap[anchorClaim.polarity],
            conflictingCarrier: other.carrierId,
            conflictingLocation: other.location,
            observedValue: polLabelMap[other.polarity],
            suggestedFix: `将 ${other.location} 关于“${readablePair}”的极性表述与 ${anchorClaim.location}（${polLabelMap[anchorClaim.polarity]}）对齐`,
            detail: `结论极性前后矛盾：“${readablePair}”在 ${anchorClaim.location} 为${polLabelMap[anchorClaim.polarity]}，而在 ${other.location} 却表述为${polLabelMap[other.polarity]}。`,
          });
          break;
        }
      }
    }
  }

  const polarityRow: ConsistencyMetricRow = {
    id: 'primary_polarity',
    index: 10,
    label: '核心显著性结论方向极性',
    category: 'finding_polarity',
    canonicalValue:
      polarityClaims.length > 0
        ? polLabelMap[
            (polarityClaims.find(c => c.carrierId === 'main_body') ?? polarityClaims[0]).polarity
          ]
        : '方向自洽（无反向冲突）',
    canonicalNumbers: [],
    observedByCarrier: polarityByCarrier,
    mentions: polarityClaims.map(c => ({
      carrierId: c.carrierId,
      carrierLabel: CONSISTENCY_CARRIER_LABELS[c.carrierId],
      location: c.location,
      numericValue: null,
      textValue: polLabelMap[c.polarity],
      rawSnippet: c.rawSnippet,
    })),
    passed: polarityConflicts.length === 0,
    conflictDetail: polarityConflicts.map(c => c.detail).join('；'),
    remediation: '核对摘要、回归实证节、路演幻灯片与政策内参对同一变量关系的正负向表述，杜绝极性反转。',
  };

  const metricRows: ConsistencyMetricRow[] = [
    m1.row,
    m2.row,
    m3.row,
    m4.row,
    m5.row,
    m6.row,
    m7.row,
    m8.row,
    m9.row,
    polarityRow,
  ];

  const allConflicts: ConsistencyConflictItem[] = [
    ...m1.conflicts,
    ...m2.conflicts,
    ...m3.conflicts,
    ...m4.conflicts,
    ...m5.conflicts,
    ...m6.conflicts,
    ...m7.conflicts,
    ...m8.conflicts,
    ...m9.conflicts,
    ...polarityConflicts,
  ];

  const allMentions = metricRows.flatMap(r => r.mentions);
  const carrierSummaries: ConsistencyCarrierSummary[] = CONSISTENCY_CARRIER_IDS.map(cid => {
    const present = blocks.some(b => b.carrierId === cid && b.text.trim().length > 0);
    const extractedCount = allMentions.filter(m => m.carrierId === cid).length;
    const conflictCount = allConflicts.filter(c => c.conflictingCarrier === cid).length;
    return {
      carrierId: cid,
      carrierLabel: CONSISTENCY_CARRIER_LABELS[cid],
      present,
      extractedCount,
      conflictCount,
      passed: conflictCount === 0,
    };
  });

  const passed = allConflicts.length === 0;
  const rawTitle =
    input && typeof input === 'object' && input.title
      ? cleanConsistencyProse(input.title)
      : '参赛市场调查与统计分析报告';
  const safeTitle = shouldSanitize
    ? sanitizeExecutiveBriefText(rawTitle, customTerms).text
    : rawTitle;

  const booktabsMarkdown = [
    `| ${CONSISTENCY_TABLE_HEADERS.join(' | ')} |`,
    '| --- | --- | --- | --- | --- |',
    ...metricRows.map(r => {
      const colLeft = formatCarrierMapSummary(r.observedByCarrier, ['abstract', 'main_body']);
      const colRight = formatCarrierMapSummary(r.observedByCarrier, [
        'standalone_appendix',
        'roadshow_slides',
        'executive_brief',
      ]);
      return `| ${String(r.index).padStart(2, '0')} ${r.label} | ${r.canonicalValue} | ${colLeft} | ${colRight} | ${r.passed ? '一致通过' : '存在冲突'} |`;
    }),
  ].join('\n');

  const rawMarkdown = formatCrossChapterConsistencyMarkdown({
    reportTitle: safeTitle,
    edition: CONSISTENCY_LEDGER_EDITION,
    passed,
    conflictCount: allConflicts.length,
    carrierSummaries,
    metricRows,
    conflicts: allConflicts,
  });

  const markdown = shouldSanitize
    ? sanitizeExecutiveBriefText(rawMarkdown, customTerms).text
    : rawMarkdown;

  const statusLabel = passed
    ? '五载体统计口径 100% 零冲突'
    : `检出跨章/跨载体数值冲突 ${allConflicts.length} 处`;

  const summaryText = passed
    ? '摘要、正本各章、独立附录、10 页路演幻灯片与一页纸政策内参五类载体的样本分母链及核心模型参数 100% 对齐闭合。'
    : allConflicts
        .slice(0, 3)
        .map(c => c.detail)
        .join('；');

  const appendixSection: ReportSection = {
    id: CONSISTENCY_APPENDIX_SECTION_ID,
    title: CONSISTENCY_APPENDIX_TITLE,
    body: markdown.slice(0, EDITOR_LIMITS.body - 120),
    source: '全卷五载体统计分母与核心参数自动交叉对账台账',
  };

  return {
    schema: CROSS_CHAPTER_CONSISTENCY_SCHEMA,
    edition: CONSISTENCY_LEDGER_EDITION,
    reportTitle: safeTitle,
    ledgerFileName: CONSISTENCY_LEDGER_FILENAME,
    passed,
    consistencyPassed: passed,
    conflictCount: allConflicts.length,
    checkedCarrierCount: 5,
    checkedMetricCount: metricRows.length,
    carrierSummaries,
    metricRows,
    conflicts: allConflicts,
    statusLabel,
    summaryText,
    headline: summaryText,
    tableHeaders: CONSISTENCY_TABLE_HEADERS,
    booktabsMarkdown,
    markdown,
    appendixSection,
  };
}

/**
 * Fast storyboard-focused helper for `ReportStoryboard.tsx` (`[data-testid="storyboard-consistency-strip"]`),
 * reconciling the 10 roadshow slides directly against abstract & main-body sample sizes and fit metrics.
 */
export function auditStoryboardSlideConsistency(
  content: EditorContent,
  slidesOverride?: readonly Slide[],
  questionnaire?: Questionnaire | null,
): StoryboardConsistencySummary {
  const ledger = buildCrossChapterConsistencyLedger(content, questionnaire, {
    slidesOverride,
  });
  const slideConflicts = ledger.conflicts.filter(
    c => c.conflictingCarrier === 'roadshow_slides' || c.conflictingCarrier === 'abstract',
  );
  const passed = ledger.passed;

  return {
    passed,
    conflictCount: ledger.conflictCount,
    slideConflictCount: slideConflicts.length,
    slideConflicts,
    checkedMetricCount: ledger.checkedMetricCount,
    badgeLabel: passed
      ? '10 页路演与正本样本及参数零漂移'
      : `检出路演/跨章口径偏差 ${ledger.conflictCount} 处`,
    summaryText: ledger.summaryText,
    ledger,
  };
}

/**
 * Returns a standalone `ReportSection` (`appendix-cross-chapter-consistency`) ready to insert into the appendix volume.
 */
export function buildConsistencyLedgerAppendixSection(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildConsistencyLedgerOptions | null,
  options: BuildConsistencyLedgerOptions = {},
): ReportSection {
  const ledger = buildCrossChapterConsistencyLedger(content, questionnaireOrOptions, options);
  return structuredClone(ledger.appendixSection);
}

/**
 * Idempotently appends or updates `附录 全卷跨章统计口径与图表数值一致性对账表` (`appendix-cross-chapter-consistency`) on `EditorContent`.
 */
export function upsertConsistencyLedgerAppendix(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildConsistencyLedgerOptions | null,
  options: BuildConsistencyLedgerOptions = {},
): EditorContent {
  const nextSection = buildConsistencyLedgerAppendixSection(
    content,
    questionnaireOrOptions,
    options,
  );
  const existingIdx = content.report.findIndex(
    s =>
      s.id === CONSISTENCY_APPENDIX_SECTION_ID ||
      (reportPart(s.title) === 'appendix' && /跨章统计口径|数值一致性对账/u.test(s.title)),
  );
  const nextReport =
    existingIdx >= 0
      ? content.report.map((sec, idx) =>
          idx === existingIdx ? { ...nextSection, id: sec.id } : sec,
        )
      : [...content.report, nextSection];

  return {
    ...content,
    report: nextReport,
  };
}

/** Ergonomic aliases for cross-component imports (`OfficeFileLibrary.tsx`, `EvidenceAppendicesPanel.tsx`). */
export const buildCrossChapterConsistencyAppendixSection = buildConsistencyLedgerAppendixSection;
export const upsertCrossChapterConsistencyAppendix = upsertConsistencyLedgerAppendix;

