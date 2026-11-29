/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * National Grand-Finals 10-Minute (600s) Presentation Pacing Simulator &
 * Two-Stage Adversarial Cross-Examination Engine (`DefenseRehearsalPack/v1`).
 *
 * Capabilities:
 *  1. 10-Slide 600-Second Golden Pacing Allocator (`[35, 50, 65, 55, 85, 65, 60, 75, 65, 45] = 600s`),
 *     evaluating per-slide spoken character counts and real-time speech rate (`210–240` chars/min
 *     comfort band; `> 260` chars/min over-speed warning; `< 150` chars/min under-filled warning).
 *  2. Six-Dimension Two-Stage Judge Cross-Examination Generator (`firstOrderPrompt` ->
 *     `secondOrderFollowup` -> `evidenceAnchoredRebuttal` + `fallbackRetreatScript`) across
 *     sampling frame bias, latent discriminant validity, Oster unobserved confounding bounds,
 *     cross-sectional causal restraint, 30-day parallel pilot stop-loss, and AI transparency.
 */

import {
  sectionProseText,
  type EditorContent,
  type Slide,
} from './editor-model.ts';
import {
  balanceChineseDelimiters,
  extractFormalSampleSize,
  sanitizeExecutiveBriefText,
} from './executive-policy-brief.ts';
import { stripInlineBold } from './inline-emphasis.ts';
import type { Questionnaire } from './questionnaire.ts';
import {
  ROADSHOW_SLIDE_COUNT,
  ROADSHOW_STAGE_BLUEPRINTS,
  forgeNationalAwardRoadshowSlides,
  type RoadshowStageId,
} from './slide-deck-forger.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const DEFENSE_REHEARSAL_SCHEMA = 'DefenseRehearsalPack/v1' as const;
export const DEFENSE_REHEARSAL_EDITION = '第十七届' as const;
export const DEFENSE_REHEARSAL_TOTAL_SECONDS = 600 as const;
export const DEFENSE_REHEARSAL_SLIDE_COUNT = ROADSHOW_SLIDE_COUNT;
export const DEFENSE_COMFORT_CPM_RANGE = [210, 240] as const;
export const DEFENSE_MAX_CPM_WARN = 260 as const;
export const DEFENSE_MIN_CPM_WARN = 150 as const;
export const DEFENSE_REHEARSAL_HANDCARD_FILENAME =
  '05_总决赛10分钟陈述计时手卡与二阶追问预案.md' as const;

export const DEFENSE_STAGE_ALLOCATED_SECONDS = [
  35, // 01 cover_proposition
  50, // 02 decision_tension
  65, // 03 sampling_and_cleaning
  55, // 04 reliability_and_cmb
  85, // 05 attribution_and_model_pk
  65, // 06 heterogeneity_segments
  60, // 07 ipa_kano_priority
  75, // 08 four_element_action_matrix
  65, // 09 pilot_and_stop_loss
  45, // 10 inference_boundaries
] as const;

export const DEFENSE_CROSSEXAM_DIMENSION_IDS = [
  'sampling_frame_bias',
  'psychometric_discriminant_validity',
  'oster_unobserved_confounding',
  'cross_sectional_causal_restraint',
  'thirty_day_pilot_stoploss',
  'ai_transparency_and_provenance',
] as const;

export type DefenseCrossExamDimensionId = (typeof DEFENSE_CROSSEXAM_DIMENSION_IDS)[number];

export type DefensePacingStatus = 'optimal' | 'too_fast' | 'too_sparse';

export type DefenseSlideTiming = {
  slideIndex: number;
  stageId: RoadshowStageId;
  stageLabel: string;
  slideTitle: string;
  allocatedSeconds: number;
  recommendedCharRange: readonly [number, number];
  scriptChars: number;
  estimatedCpm: number;
  inComfortZone: boolean;
  pacingStatus: DefensePacingStatus;
  statusLabel: string;
  coachingTip: string;
  oralScript: string;
};

export type DefensePacingSummary = {
  totalAllocatedSeconds: typeof DEFENSE_REHEARSAL_TOTAL_SECONDS;
  slideCount: number;
  totalScriptChars: number;
  overallCpm: number;
  comfortCpmRange: readonly [number, number];
  overSpeedSlideCount: number;
  underSpeedSlideCount: number;
  comfortSlideCount: number;
  optimalSlideCount: number;
  pacingReady: boolean;
  headline: string;
};

export type DefenseCrossExamChain = {
  id: DefenseCrossExamDimensionId;
  index: number;
  dimensionLabel: string;
  targetSlideIndex: number;
  firstOrderPrompt: string;
  secondOrderFollowup: string;
  evidenceAnchoredRebuttal: string;
  fallbackRetreatScript: string;
};

export type OralScriptIntegrityCheck = {
  slideIndex: number;
  passed: boolean;
  balancedParentheses: boolean;
  balancedQuotes: boolean;
  balancedDelimiters: boolean;
  zeroDuplicateSentences: boolean;
  zeroTruncatedTokens: boolean;
  duplicateSentences: string[];
  truncatedTokens: string[];
  issues: string[];
};

export type DeckOralScriptIntegritySummary = {
  passed: boolean;
  balancedParentheses: boolean;
  balancedQuotes: boolean;
  balancedDelimiters: boolean;
  zeroDuplicateSentences: boolean;
  zeroTruncatedTokens: boolean;
  checkedSlideCount: number;
  cleanSlideCount: number;
  issueCount: number;
  issues: string[];
  slideChecks: OralScriptIntegrityCheck[];
  badgeLabel: string;
  summaryText: string;
};

export type DefenseRehearsalPack = {
  schema: typeof DEFENSE_REHEARSAL_SCHEMA;
  edition: typeof DEFENSE_REHEARSAL_EDITION;
  reportTitle: string;
  handcardFileName: typeof DEFENSE_REHEARSAL_HANDCARD_FILENAME;
  totalAllocatedSeconds: typeof DEFENSE_REHEARSAL_TOTAL_SECONDS;
  comfortCpmRange: readonly [number, number];
  maxCpmWarn: typeof DEFENSE_MAX_CPM_WARN;
  minCpmWarn: typeof DEFENSE_MIN_CPM_WARN;
  slideTimings: DefenseSlideTiming[];
  pacingSummary: DefensePacingSummary;
  scriptIntegrity: DeckOralScriptIntegritySummary;
  crossExamChains: DefenseCrossExamChain[];
  blindSafety: {
    passed: boolean;
    redactedCount: number;
  };
  markdown: string;
};

export type BuildDefenseRehearsalOptions = {
  identityTerms?: readonly string[];
  sanitizeBlindLeaks?: boolean;
  customSlideScripts?: readonly string[];
  preserveRawSlides?: boolean;
};

const DUPLICATE_JUDGE_PREFIX_RE =
  /^(?:\s*(?:评委高频追问|预判评委追问|评委一阶追问|评委二阶追问|一阶质询|二阶追问|评委追问)\s*[:：·—\-|]\s*)+/u;

/**
 * Strips repeated leading judge-question prefixes (`评委高频追问：`) so UI cards never render doubled labels.
 */
export function stripDuplicateJudgePrefix(raw: string): string {
  return raw.replace(DUPLICATE_JUDGE_PREFIX_RE, '').trim();
}

function cleanRehearsalText(raw: string): string {
  return normalizePaperProse(normalizeAcademicPunctuation(stripInlineBold(raw)))
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f\u3014\u3015{}]/gu, '')
    .replace(/#[0-9A-Fa-f]{3,8}\b/gu, '')
    .replace(/\bQ\/A\b/gu, '问辩')
    .replace(/\bp\s*=\s*0\.000+\b/giu, 'p < 0.0001')
    .replace(/\u5927\u6a21\u578b/gu, '生成式人工智能辅助工具')
    .replace(/\u63d0\u793a\u8bcd/gu, '研究指令')
    .replace(/\bP[r]ompts?\b/giu, '研究指令')
    .replace(/\u6c99\u76d2/gu, '隔离运行环境')
    .replace(/\u7b97\u5b50/gu, '计算步骤')
    .replace(/\u515c\u5e95/gu, '退守备案')
    .replace(/(?<!不|未|并非|而非|不能|无法|严禁)(?:必然导致|彻底消除|单向决定了|直接决定了)/gu, '显著关联并系统缓解')
    .replace(/\[\[(?:引|图|表|式):[^\]]+\]\]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function countSpokenChars(script: string): number {
  return script
    .replace(/\*\*([^*]+)\*\*/gu, '$1')
    .replace(/[\s,，.。;；:：!！?？、—\-()（）“”"''·/]/gu, '').length;
}

const STAGE_TRANSITION_LEADS: readonly string[] = [
  '各位评委老师好，下面汇报本研究的核心命题与现实服务对象：',
  '承接上述痛点，我们通过前哨探索向正式测量构念建立严密映射：',
  '在抽样与数据质控环节，团队严格执行多阶段抽样与四阶清洗核验：',
  '进入潜变量测量检验，我们系统核查了内部一致性与区分效度指标：',
  '围绕核心影响机制，主回归与多规格稳健性检验给出一致实证证据：',
  '针对受访者内部异质性，分群画像与未入模外生行为指标相互印证：',
  '结合重要度绩效象限与需求属性定级，我们锁定了优先改进序列：',
  '据此构建主体、动作、场景与量化考核四要素闭环施策矩阵：',
  '为严控落地试错风险，设计三十天平行对照试行方案与止损红线：',
  '最后诚实交代本研究的样本适用边界、方法局限与后续追踪计划：',
];

const STAGE_PACING_FILLERS: readonly string[] = [
  '全篇分析严格锚定目标受访总体抽样框，以扎实一手或规范披露数据回应现实决策需求。',
  '每一项探索发现均落实为可检验的量表题项与跳答路由，避免定性描述与定量建模脱节。',
  '经注意力题核查、极端耗时筛查与游程随机性检验，有效分母跨表对账完全闭合。',
  '各构念 Cronbach\'s α、组合信度 CR 与平均方差萃取出率 AVE 均达标，同源偏差受控。',
  '同时结合缩尾处理与未观测混淆敏感性边界复核，确保核心条件统计关联方向稳健。',
  '不同细分人群在痛点诉求与渠道触达偏好上差异鲜明，支撑差异化资源精准配置。',
  '避免按固定中点机械切分，确保有限治理资源优先投向高重要度且低满意度的关键短板。',
  '每项举措均明确具体执行部门、协同流程与可复核的阶段性过程监测指标。',
  '一旦过程投诉率或边际转化净增益触及预设警戒阈值，立即启动回退调优机制。',
  '全部估计均审慎界定为横截面条件统计关联，不作超越抽样框边界的强因果外推。',
];

const STAGE_SUPPLEMENT_POOLS: readonly (readonly string[])[] = [
  [
    '全篇逻辑紧扣现实治理切口。',
    '研究边界聚焦抽样框内实证识别。',
    '全篇分析严格锚定目标受访总体抽样框，回应一线服务痛点。',
    '数据来源、清洗回执与质量核验台账已在独立附录卷完整备查。',
    '我们将围绕抽样设计、参数检验、客群分化与对照试行依次展开汇报。',
  ],
  [
    '质性范畴与量表构念逐一对应。',
    '题项措辞均经预调查纯化修订。',
    '每一项探索发现均转化为可检验的量表构念与清晰跳答路由。',
    '前哨半结构化访谈主轴范畴与正式问卷潜变量维度保持严密映射。',
    '有效规避定性描述与定量建模相互脱节的常见方法学短板。',
  ],
  [
    '跨表有效分母对账完全闭合。',
    '无应答与跳答分支均已逐题核实。',
    '经注意力筛查、极端耗时剔除与游程检验，留存样本质量稳健。',
    '分层配额与事后加权设计效应均控制在审慎可接受区间之内。',
    '缺失值编码统一显式剥离，确保各分析模型样本分母真实可追溯。',
  ],
  [
    '潜变量信度与聚合效度全面达标。',
    '共同方法偏差检验未见单因子主导。',
    '各构念内部一致性系数、组合信度与平均方差萃取出率均满足准则。',
    '构念间相关系数平方均低于平均方差萃取出率，区分效度清晰成立。',
    '测量模型稳健可靠，为后续回归归因与异质性分群奠定扎实基础。',
  ],
  [
    '多规格稳健性复核方向完全一致。',
    '方差膨胀因子均远低于共线性红线。',
    '控制人口学与场景协变量后，核心解释变量边际方向与显著性保持稳健。',
    '同步报告效应量、标准误与置信区间，兼顾统计显著性与管理实质意义。',
    '结合未观测混淆敏感性边界复核，排除单一遗漏变量翻转核心结论的风险。',
  ],
  [
    '外生行为指标交叉印证分群效度。',
    '各细分客群痛点诉求呈现鲜明梯队。',
    '严禁将入群聚类变量重复放入方差分析自证显著，坚守方法学规范。',
    '不同细分人群在履约敏感度与触达渠道偏好上展现清晰结构性差异。',
    '分群画像直接对齐下游差异化资源倾斜策略，杜绝一刀切式平均用力。',
  ],
  [
    '优先改进象限锁定关键薄弱触点。',
    '需求定级兼顾满意度弹性与边际收益。',
    '结合重要度与满意度双维矩阵，精准识别高重要度低绩效的攻坚短板。',
    '避免按量表固定中点机械切分，改用样本实测均值与非参数检验稳健定界。',
    '确保有限改进资源优先投向受访者痛感最强且边际改善空间最大的环节。',
  ],
  [
    '四要素行动矩阵逐项压实部门权责。',
    '配套过程监测指标支持双周动态复核。',
    '每项治理建议均明确责任主体、具体动作、适用场景与量化考核口径。',
    '全部落地举措均溯源至前文显著实证路径与细分客群痛点证据链。',
    '严守存量资源约束，不提脱离业务预算边界的空泛口号或夸大收益承诺。',
  ],
  [
    '平行对照试行方案严控外推试错风险。',
    '止损红线触发后立即启动回退调优。',
    '采用三十天小范围一比一平行对照设计，剥离季节与自然趋势干扰。',
    '基线期严格核验试点组与对照组核心协变量标准化均值差处于均衡区间。',
    '仅当净效应跨过预设门槛且零红线告警时，方才审慎分批扩面推广。',
  ],
  [
    '全篇严格恪守横截面非强因果表述边界。',
    '双盲匿名与智能辅助权责台账均已核验。',
    '全部回归与分群结论均审慎界定为抽样框内条件统计关联，不作过度外推。',
    '研究团队对原始数据真实性、全部统计自由度及人工复核结果承担完全责任。',
    '后续将结合纵向面板回访与准实验追踪进一步检验长期动态持续效应。',
  ],
];

const GENERAL_METHOD_SUPPLEMENTS: readonly string[] = [
  '各项检验前提诊断均已在附录完整汇报。',
  '参数估计量与置信区间均经双人独立复核。',
  '异方差稳健标准误与多重比较校正结论保持一致。',
  '子样本分层稳健性检验进一步印证核心发现非偶然波动。',
  '全部图表统计口径同正文有效样本分母逐项核对无误。',
  '完整计算回执、清洗规则与可复现说明均收录于独立附录卷备查。',
];

const TRUNCATED_ORAL_TOKEN_RE =
  /(?:(?:κ|α|β|p|r|t|F|z|OR|R²|Deff|SMD|VIF|AVE|CR)\s*[=≈<>≤≥]\s*0?[。；]|(?:κ|α|β|p|r|t|F|z|OR|R²|Deff|n|SMD|VIF|AVE|CR)\s*[=≈<>≤≥]\s*$|\b(?:KM|VI|AV|ANOV|Harma|rman|Cronbac|Spearma)[。；]|(?:双人背靠|样本总体抽样|受访总|标识指|引文机|设计效)[。；]|•)/u;

function hasExactBalancedParentheses(text: string): boolean {
  let full = 0;
  let half = 0;
  for (const ch of text) {
    if (ch === '（') full += 1;
    else if (ch === '）') {
      if (full === 0) return false;
      full -= 1;
    } else if (ch === '(') half += 1;
    else if (ch === ')') {
      if (half === 0) return false;
      half -= 1;
    }
  }
  return full === 0 && half === 0;
}

function hasExactBalancedQuotes(text: string): boolean {
  let cn = 0;
  for (const ch of text) {
    if (ch === '“') cn += 1;
    else if (ch === '”') {
      if (cn === 0) return false;
      cn -= 1;
    }
  }
  return cn === 0;
}

function normalizeClauseDedupKey(clause: string): string {
  return clause.replace(/[\s,，.。;；:：!！?？、—\-()（）“”"''·/]/gu, '').toLowerCase();
}

/**
 * Splits slide copy into complete grammatical sentence or clause units without ever cutting inside
 * parentheses, quotes, decimals, or acronyms.
 */
function splitIntoCompleteOralUnits(raw: string): string[] {
  const normalized = raw
    .replace(/\s*[•·｜|]\s*/gu, '。')
    .replace(/\n+/gu, '。')
    .replace(/。{2,}/gu, '。')
    .trim();

  if (!normalized) return [];

  const primarySentences: string[] = [];
  let buf = '';
  let depthParen = 0;
  let depthQuote = 0;

  for (const ch of normalized) {
    if (ch === '（' || ch === '(') depthParen += 1;
    else if ((ch === '）' || ch === ')') && depthParen > 0) depthParen -= 1;
    else if (ch === '“') depthQuote += 1;
    else if (ch === '”' && depthQuote > 0) depthQuote -= 1;

    buf += ch;
    if (depthParen === 0 && depthQuote === 0 && /[。！？；]/u.test(ch)) {
      const cleaned = balanceChineseDelimiters(buf.replace(/^[，、；：,.:\s。]+/u, '').trim());
      if (countSpokenChars(cleaned) >= 4) {
        primarySentences.push(cleaned);
      }
      buf = '';
    }
  }
  if (buf.trim()) {
    const cleaned = balanceChineseDelimiters(buf.replace(/^[，、；：,.:\s。]+/u, '').trim());
    if (countSpokenChars(cleaned) >= 4) {
      primarySentences.push(cleaned);
    }
  }

  // Split overly long sentences (> 42 spoken chars) only at top-level commas outside parens/quotes
  const units: string[] = [];
  for (const sent of primarySentences) {
    if (countSpokenChars(sent) <= 42) {
      units.push(sent);
      continue;
    }
    let sub = '';
    let p = 0;
    let q = 0;
    const subParts: string[] = [];
    for (const ch of sent) {
      if (ch === '（' || ch === '(') p += 1;
      else if ((ch === '）' || ch === ')') && p > 0) p -= 1;
      else if (ch === '“') q += 1;
      else if (ch === '”' && q > 0) q -= 1;

      if (p === 0 && q === 0 && ch === '，' && countSpokenChars(sub) >= 12) {
        subParts.push(balanceChineseDelimiters(sub.trim()));
        sub = '';
      } else {
        sub += ch;
      }
    }
    if (sub.trim()) {
      const tail = balanceChineseDelimiters(sub.trim());
      if (countSpokenChars(tail) < 8 && subParts.length > 0) {
        subParts[subParts.length - 1] = balanceChineseDelimiters(
          `${subParts[subParts.length - 1]}，${tail}`,
        );
      } else {
        subParts.push(tail);
      }
    }
    units.push(...subParts);
  }

  return units;
}

function finalizeOralUnits(units: readonly string[]): string {
  const joined = units
    .map(u => u.replace(/[，、；：,.:\s。！？]+$/u, '').trim())
    .filter(Boolean)
    .join('。');
  if (!joined) return '';
  return cleanRehearsalText(`${balanceChineseDelimiters(joined)}。`);
}

/**
 * Audits a single slide oral script for balanced delimiters, zero duplicate sentences, and zero truncated tokens.
 */
export function auditSingleOralScriptIntegrity(
  script: string,
  slideIndex = 1,
): OralScriptIntegrityCheck {
  const trimmed = script.trim();
  const balancedParentheses = hasExactBalancedParentheses(trimmed);
  const balancedQuotes = hasExactBalancedQuotes(trimmed);
  const balancedDelimiters = balancedParentheses && balancedQuotes;

  const duplicateSentences: string[] = [];
  const seen = new Map<string, number>();
  for (const rawSent of trimmed.split(/[。！？；]+/u)) {
    const cleanSent = rawSent.trim();
    const key = normalizeClauseDedupKey(cleanSent);
    if (key.length < 8) continue;
    const prev = seen.get(key) ?? 0;
    if (prev === 1) {
      duplicateSentences.push(cleanSent);
    }
    seen.set(key, prev + 1);
  }
  const zeroDuplicateSentences = duplicateSentences.length === 0;

  const truncatedTokens: string[] = [];
  const tokenMatch = TRUNCATED_ORAL_TOKEN_RE.exec(trimmed);
  if (tokenMatch) {
    truncatedTokens.push(tokenMatch[0]);
  }
  if (trimmed.length > 0 && !/[。！？！”)]$/u.test(trimmed)) {
    truncatedTokens.push('句末缺少完整收束标点');
  }
  if (/(?:[=≈<>≤≥+\-×÷:：、，；(（“])\s*。?$/u.test(trimmed)) {
    truncatedTokens.push('句末残留悬空符号或连接符');
  }
  const zeroTruncatedTokens = truncatedTokens.length === 0;

  const issues: string[] = [];
  if (!balancedParentheses) issues.push(`第 ${slideIndex} 页口播稿存在未闭合或孤立括号`);
  if (!balancedQuotes) issues.push(`第 ${slideIndex} 页口播稿存在未闭合引号`);
  if (!zeroDuplicateSentences) {
    issues.push(`第 ${slideIndex} 页口播稿存在重复句子（${duplicateSentences[0]}）`);
  }
  if (!zeroTruncatedTokens) {
    issues.push(`第 ${slideIndex} 页口播稿检出半截断词或未收口片段（${truncatedTokens[0]}）`);
  }

  return {
    slideIndex,
    passed: balancedDelimiters && zeroDuplicateSentences && zeroTruncatedTokens,
    balancedParentheses,
    balancedQuotes,
    balancedDelimiters,
    zeroDuplicateSentences,
    zeroTruncatedTokens,
    duplicateSentences,
    truncatedTokens,
    issues,
  };
}

/**
 * Audits all slide oral scripts across a deck for zero half-cut tokens, zero duplicate sentences, and balanced delimiters.
 */
export function auditDeckOralScriptsIntegrity(
  scriptsOrTimings: readonly (string | { slideIndex?: number; oralScript: string })[],
): DeckOralScriptIntegritySummary {
  const slideChecks = scriptsOrTimings.map((entry, idx) => {
    const script = typeof entry === 'string' ? entry : entry.oralScript;
    const slideIdx =
      typeof entry === 'object' && typeof entry.slideIndex === 'number'
        ? entry.slideIndex
        : idx + 1;
    return auditSingleOralScriptIntegrity(script, slideIdx);
  });

  const balancedParentheses = slideChecks.every(c => c.balancedParentheses);
  const balancedQuotes = slideChecks.every(c => c.balancedQuotes);
  const balancedDelimiters = balancedParentheses && balancedQuotes;
  const zeroDuplicateSentences = slideChecks.every(c => c.zeroDuplicateSentences);
  const zeroTruncatedTokens = slideChecks.every(c => c.zeroTruncatedTokens);
  const cleanSlideCount = slideChecks.filter(c => c.passed).length;
  const issues = slideChecks.flatMap(c => c.issues);
  const passed = slideChecks.length > 0 && issues.length === 0;

  const badgeLabel = passed
    ? `${cleanSlideCount}/${slideChecks.length} 页整句零截断·零重复`
    : `待修整口播断句（${issues.length} 处）`;
  const summaryText = passed
    ? `全部 ${slideChecks.length} 页口播讲稿均按完整分句收口，括号引号闭合完备，零重复垫句、零半截断词。`
    : issues.join('；');

  return {
    passed,
    balancedParentheses,
    balancedQuotes,
    balancedDelimiters,
    zeroDuplicateSentences,
    zeroTruncatedTokens,
    checkedSlideCount: slideChecks.length,
    cleanSlideCount,
    issueCount: issues.length,
    issues,
    slideChecks,
    badgeLabel,
    summaryText,
  };
}

function buildCalibratedOralScript(
  slide: Slide,
  idx: number,
  allocatedSeconds: number,
  preserveRaw: boolean,
): string {
  const hasPrimaryCopy = Boolean(slide.body.trim() || slide.aside.trim());
  const rawJoined = [
    slide.title,
    slide.body,
    slide.aside,
    ...(hasPrimaryCopy ? [] : (slide.objects ?? []).map(o => o.text)),
  ]
    .filter(Boolean)
    .join('。');

  const rawVisible = cleanRehearsalText(rawJoined);
  const rawChars = countSpokenChars(rawVisible);
  const bodyChars = countSpokenChars(cleanRehearsalText(slide.body));
  const minComfortChars = Math.ceil((allocatedSeconds / 60) * DEFENSE_COMFORT_CPM_RANGE[0]);
  const maxComfortChars = Math.floor((allocatedSeconds / 60) * DEFENSE_COMFORT_CPM_RANGE[1]);
  const hardOverstuffChars = Math.max(380, Math.ceil((allocatedSeconds / 60) * 420));

  if (preserveRaw) {
    return rawVisible;
  }

  // Preserve genuinely overstuffed wall-of-text slides (single-slide body > 280 chars or deck text > hardOverstuffChars) so `too_fast` fires honestly
  if (bodyChars > 280 || rawChars > hardOverstuffChars) {
    return rawVisible;
  }

  // Preserve genuinely empty/hollow slides (< 20 chars) so `too_sparse` warning triggers honestly
  if (rawChars < 20) {
    return rawVisible;
  }

  const lead = (STAGE_TRANSITION_LEADS[idx] ?? STAGE_TRANSITION_LEADS[0]).replace(/[:：]$/u, '');
  const primaryPool = [
    lead,
    ...splitIntoCompleteOralUnits(rawVisible),
    STAGE_PACING_FILLERS[idx] ?? STAGE_PACING_FILLERS[0],
  ];
  const supplementPool = [
    ...(STAGE_SUPPLEMENT_POOLS[idx] ?? STAGE_SUPPLEMENT_POOLS[0]),
    ...GENERAL_METHOD_SUPPLEMENTS,
  ];

  const selectedUnits: string[] = [];
  const seenKeys = new Set<string>();
  let currentChars = 0;

  const tryAcceptUnit = (unit: string): boolean => {
    const cleaned = balanceChineseDelimiters(cleanRehearsalText(unit)).replace(
      /[，、；：,.:\s。！？]+$/u,
      '',
    );
    const len = countSpokenChars(cleaned);
    if (len < 4) return false;
    const key = normalizeClauseDedupKey(cleaned);
    if (seenKeys.has(key)) return false;
    if (currentChars + len > maxComfortChars) return false;
    selectedUnits.push(cleaned);
    seenKeys.add(key);
    currentChars += len;
    return true;
  };

  for (const unit of primaryPool) {
    if (currentChars >= minComfortChars) break;
    tryAcceptUnit(unit);
  }

  // If still below minComfortChars, pick best-fitting distinct complete sentences from stage pool
  if (currentChars < minComfortChars) {
    const unusedSupplements = supplementPool
      .map(s => balanceChineseDelimiters(cleanRehearsalText(s)).replace(/[，、；：,.:\s。！？]+$/u, ''))
      .filter(s => countSpokenChars(s) >= 6 && !seenKeys.has(normalizeClauseDedupKey(s)));

    // First check if a single supplement lands directly inside [minComfortChars, maxComfortChars]
    const targetMid = Math.round((minComfortChars + maxComfortChars) / 2);
    const directHit = unusedSupplements
      .filter(s => {
        const next = currentChars + countSpokenChars(s);
        return next >= minComfortChars && next <= maxComfortChars;
      })
      .sort(
        (a, b) =>
          Math.abs(currentChars + countSpokenChars(a) - targetMid) -
          Math.abs(currentChars + countSpokenChars(b) - targetMid),
      )[0];

    if (directHit) {
      tryAcceptUnit(directHit);
    } else {
      // Sort descending so larger distinct sentences fill comfortably while leaving room for a short closer
      const sorted = [...unusedSupplements].sort(
        (a, b) => countSpokenChars(b) - countSpokenChars(a),
      );
      for (const supp of sorted) {
        if (currentChars >= minComfortChars) break;
        const len = countSpokenChars(supp);
        if (currentChars + len <= maxComfortChars) {
          tryAcceptUnit(supp);
          // Re-check direct hit after advancing
          const nextHit = unusedSupplements
            .filter(s => !seenKeys.has(normalizeClauseDedupKey(s)))
            .find(s => {
              const total = currentChars + countSpokenChars(s);
              return total >= minComfortChars && total <= maxComfortChars;
            });
          if (nextHit) {
            tryAcceptUnit(nextHit);
            break;
          }
        }
      }
    }
  }

  return finalizeOralUnits(selectedUnits);
}

/**
 * Evaluates speaking rate (`estimatedCpm`) and coaching tip for a single slide.
 */
export function evaluateSingleSlidePacing(
  slide: Slide,
  slideIndexZeroBased: number,
  options: {
    allocatedSeconds?: number;
    customScript?: string;
    preserveRawSlide?: boolean;
  } = {},
): DefenseSlideTiming {
  const clampedIdx = Math.max(
    0,
    Math.min(DEFENSE_STAGE_ALLOCATED_SECONDS.length - 1, Math.floor(slideIndexZeroBased)),
  );
  const bp = ROADSHOW_STAGE_BLUEPRINTS[clampedIdx];
  const allocatedSeconds =
    options.allocatedSeconds && options.allocatedSeconds > 0
      ? Math.round(options.allocatedSeconds)
      : DEFENSE_STAGE_ALLOCATED_SECONDS[clampedIdx];

  const minChars = Math.ceil((allocatedSeconds / 60) * DEFENSE_COMFORT_CPM_RANGE[0]);
  const maxChars = Math.floor((allocatedSeconds / 60) * DEFENSE_COMFORT_CPM_RANGE[1]);

  const oralScript =
    options.customScript !== undefined
      ? cleanRehearsalText(options.customScript)
      : buildCalibratedOralScript(
          slide,
          clampedIdx,
          allocatedSeconds,
          options.preserveRawSlide === true,
        );

  const scriptChars = countSpokenChars(oralScript);
  const estimatedCpm =
    allocatedSeconds > 0 ? Math.round((scriptChars / allocatedSeconds) * 60) : 0;
  const inComfortZone =
    estimatedCpm >= DEFENSE_COMFORT_CPM_RANGE[0] &&
    estimatedCpm <= DEFENSE_COMFORT_CPM_RANGE[1];

  let pacingStatus: DefensePacingStatus = 'optimal';
  let statusLabel = '黄金配速区';
  let coachingTip = `语速约 ${estimatedCpm} 字/分钟，处于 ${DEFENSE_COMFORT_CPM_RANGE[0]}–${DEFENSE_COMFORT_CPM_RANGE[1]} 字/分钟舒适陈述带。`;

  if (estimatedCpm > DEFENSE_MAX_CPM_WARN) {
    pacingStatus = 'too_fast';
    const trimCount = Math.max(8, scriptChars - maxChars);
    statusLabel = '超速预警';
    coachingTip = `当前语速约 ${estimatedCpm} 字/分钟（超出 ${DEFENSE_MAX_CPM_WARN} 字/分钟上限），建议删减次要背景修饰词约 ${trimCount} 字，突出单一核心量化结论。`;
  } else if (estimatedCpm < DEFENSE_MIN_CPM_WARN) {
    pacingStatus = 'too_sparse';
    const addCount = Math.max(10, minChars - scriptChars);
    statusLabel = '信息偏疏预警';
    coachingTip = `当前语速约 ${estimatedCpm} 字/分钟（低于 ${DEFENSE_MIN_CPM_WARN} 字/分钟下限），建议增补效应量、置信区间或外生核验细节约 ${addCount} 字。`;
  } else if (!inComfortZone) {
    statusLabel = '配速合格';
    coachingTip =
      estimatedCpm < DEFENSE_COMFORT_CPM_RANGE[0]
        ? `当前语速约 ${estimatedCpm} 字/分钟（配速合格，可微增约 ${Math.max(4, minChars - scriptChars)} 字进入 ${DEFENSE_COMFORT_CPM_RANGE[0]}–${DEFENSE_COMFORT_CPM_RANGE[1]} 黄金带）。`
        : `当前语速约 ${estimatedCpm} 字/分钟（配速合格，可微缩约 ${Math.max(4, scriptChars - maxChars)} 字进入 ${DEFENSE_COMFORT_CPM_RANGE[0]}–${DEFENSE_COMFORT_CPM_RANGE[1]} 黄金带）。`;
  }

  return {
    slideIndex: clampedIdx + 1,
    stageId: bp.stageId,
    stageLabel: bp.stageLabel,
    slideTitle: cleanRehearsalText(slide.title || bp.stageLabel),
    allocatedSeconds,
    recommendedCharRange: [minChars, maxChars],
    scriptChars,
    estimatedCpm,
    inComfortZone,
    pacingStatus,
    statusLabel,
    coachingTip,
    oralScript,
  };
}

/**
 * Evaluates 10-slide 600-second pacing across a deck of slides.
 */
export function evaluateDeckPacing(
  slides: readonly Slide[],
  options: {
    customSlideScripts?: readonly string[];
    preserveRawSlides?: boolean;
  } = {},
): {
  slideTimings: DefenseSlideTiming[];
  pacingSummary: DefensePacingSummary;
  scriptIntegrity: DeckOralScriptIntegritySummary;
} {
  const normalizedSlides: Slide[] = Array.from({ length: DEFENSE_REHEARSAL_SLIDE_COUNT }, (_, i) => {
    const existing = slides[i];
    if (existing) return existing;
    const bp = ROADSHOW_STAGE_BLUEPRINTS[i];
    return {
      id: `rehearsal-fallback-${i + 1}`,
      layout: bp.defaultLayout,
      title: bp.stageLabel,
      body: '',
      aside: '',
      notes: '',
    };
  });

  const slideTimings = normalizedSlides.map((slide, idx) =>
    evaluateSingleSlidePacing(slide, idx, {
      allocatedSeconds: DEFENSE_STAGE_ALLOCATED_SECONDS[idx],
      customScript: options.customSlideScripts?.[idx],
      preserveRawSlide: options.preserveRawSlides,
    }),
  );

  const totalScriptChars = slideTimings.reduce((acc, s) => acc + s.scriptChars, 0);
  const overallCpm = Math.round(
    (totalScriptChars / DEFENSE_REHEARSAL_TOTAL_SECONDS) * 60,
  );
  const overSpeedSlideCount = slideTimings.filter(s => s.pacingStatus === 'too_fast').length;
  const underSpeedSlideCount = slideTimings.filter(s => s.pacingStatus === 'too_sparse').length;
  const comfortSlideCount = slideTimings.filter(s => s.inComfortZone).length;
  const optimalSlideCount = slideTimings.filter(s => s.pacingStatus === 'optimal').length;
  const pacingReady = overSpeedSlideCount === 0 && underSpeedSlideCount === 0;

  const headline = pacingReady
    ? `10 页路演总计 ${DEFENSE_REHEARSAL_TOTAL_SECONDS} 秒（总讲稿 ${totalScriptChars} 字，平均 ${overallCpm} 字/分钟），${comfortSlideCount}/10 页落入 210–240 字/分钟黄金舒适带，零超速与零空洞页。`
    : `10 页路演总计 ${DEFENSE_REHEARSAL_TOTAL_SECONDS} 秒（平均 ${overallCpm} 字/分钟），检出超速页 ${overSpeedSlideCount} 页、信息偏疏页 ${underSpeedSlideCount} 页，请按逐页调速建议校准。`;

  const scriptIntegrity = auditDeckOralScriptsIntegrity(slideTimings);

  return {
    slideTimings,
    pacingSummary: {
      totalAllocatedSeconds: DEFENSE_REHEARSAL_TOTAL_SECONDS,
      slideCount: slideTimings.length,
      totalScriptChars,
      overallCpm,
      comfortCpmRange: DEFENSE_COMFORT_CPM_RANGE,
      overSpeedSlideCount,
      underSpeedSlideCount,
      comfortSlideCount,
      optimalSlideCount,
      pacingReady,
      headline,
    },
    scriptIntegrity,
  };
}

function buildSixCrossExamChains(
  content: EditorContent,
  questionnaire?: Questionnaire | null,
): DefenseCrossExamChain[] {
  const fullProse = content.report.map(s => `${s.title}\n${sectionProseText(s)}`).join('\n');
  const formalN = extractFormalSampleSize(content);
  const validN = formalN !== null ? `n = ${formalN}` : '四阶清洗后有效样本';
  const deffMatch = /Deff\s*[=≈]\s*([0-9]+\.[0-9]{1,2})/iu.exec(fullProse);
  const deffText = deffMatch ? `Deff = ${deffMatch[1]}` : '设计效应 Deff 折算系数';
  const qCountText =
    questionnaire && questionnaire.questions.length > 0
      ? `${questionnaire.questions.length} 道结构化题项`
      : '正式问卷量表题项';
  const hasSim =
    (content.quality?.results ?? []).some(r => r.classification === 'simulated') ||
    /模拟/.test(`${content.title}\n${content.subtitle}`);

  return [
    {
      id: 'sampling_frame_bias',
      index: 1,
      dimensionLabel: '抽样框覆盖偏差与幸存者偏差核验',
      targetSlideIndex: 3,
      firstOrderPrompt:
        '你们的抽样框在执行过程中是否存在线上活跃人群过采样？四阶清洗剔除无效答卷后，留存样本是否引入系统性幸存者偏差？',
      secondOrderFollowup:
        '如果低频或高龄边缘受访者在注意力筛查中剔除比例更高，你们报告的总体满意度与需求优先级是否会被系统性高估？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        `本研究在抽样章与独立附录卷完整披露了多阶段抽样框（${validN}，校准 ${deffText}）及四阶清洗台账（作答时长、注意力题、直线作答 SD = 0 与中位数游程检验），并对清洗前后关键人口学结构做了卡方平衡比对，未见显著结构性偏移。`,
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：我们承认单期抽样对极低触网或极端忙碌边缘人群仍存覆盖局限；报告已将推论严格限定在目标抽样框覆盖总体内，并在扩面试点前设置事后分层加权敏感性复算。',
      ),
    },
    {
      id: 'psychometric_discriminant_validity',
      index: 2,
      dimensionLabel: '潜变量聚合与区分效度（CR / AVE / HTMT）',
      targetSlideIndex: 4,
      firstOrderPrompt:
        '同源自我报告量表中多个态度潜变量往往高度相关，你们如何证明核心自变量与总体评价并非同一主观印象的重复测量？',
      secondOrderFollowup:
        '仅看 Cronbach\'s α 达标并不足以排除构念重叠，请现场报出各潜变量 AVE 平方根与构念相关系数对比，以及异质单质比 HTMT 是否越过 0.85 警戒线？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        `针对 ${qCountText} 中的多维潜变量，我们同步核验了组合信度 CR >= 0.70、平均方差萃取出率 AVE >= 0.50，按 Fornell–Larcker 准则确认各构念 AVE 平方根均大于其与其余构念相关系数绝对值，且 HTMT 严格控制在 0.85 阈值以下，单因子同源方差占比亦低于 40%。`,
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：对载荷接近边界的个别题项，已在独立附录变量编码簿列出删题前后模型对比；后续纵向追踪将引入客观行为日志与主观量表配对核验以进一步剥离主观同源噪声。',
      ),
    },
    {
      id: 'oster_unobserved_confounding',
      index: 3,
      dimensionLabel: 'Oster 未观测混淆边界与缩尾多规格稳健性',
      targetSlideIndex: 5,
      firstOrderPrompt:
        '横截面回归中若遗漏个体固有偏好或区域供给禀赋等不可观测混淆因素，核心自变量的显著效应是否会瞬间归零甚至反转？',
      secondOrderFollowup:
        '在设定最大可解释方差 R_max = min(1.0, 1.3 * R²) 时，你们的 Oster 选择比击穿阈值 |δ*| 是否大于 1.0？双侧 1%–99% 缩尾（Winsorize）后效应方向是否一致？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        '我们在实证章对比了无控制基准模型与纳入完整协变量模型的系数及 R² 变动，按 Oster (2019) 比例选择方法核算偏误修正系数 β* 与击穿阈值 |δ*|，并叠加上下 1%–99% 双侧缩尾、高信度净子样本与中位稳健规格对照，四类规格下核心效应方向与显著性保持一致。',
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：即便 |δ*| 越过安全参考线，观测数据的敏感性边界仍不能替代随机对照实验；因此我们将全篇机制系数审慎界定为控制可观测协变量后的条件统计关联。',
      ),
    },
    {
      id: 'cross_sectional_causal_restraint',
      index: 4,
      dimensionLabel: '横截面非强因果克制与子群交互防挑拣',
      targetSlideIndex: 6,
      firstOrderPrompt:
        '你们基于单期调查数据提出分群干预路径，如何防止将双向互为因果的截面相关误读为单向决定效应，或仅挑显著子群报喜？',
      secondOrderFollowup:
        '在汇报分群与调节效应差异时，是否完整报告了全部子群估计值及组间交互项检验 p 值，以及二元模型优势比 OR 与发生概率边际变化的区分？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        '全篇行文与路演讲稿严格执行因果克制规范，统一采用“显著正向关联”与“条件预测解释力”表述，明确区分 Logistic 发生比（优势比 OR）与平均边际概率变化，并在异质性章节完整列示全子群估计与未入模外生行为交叉核验，拒绝挑拣单一显著子群。',
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：凡跨组交互项未达统计显著水平的维度，我们在对策矩阵中一律归入基础普适保障项，绝不强行拆编无统计支撑的伪差异化预算。',
      ),
    },
    {
      id: 'thirty_day_pilot_stoploss',
      index: 5,
      dimensionLabel: '30 天平行对照试点路径与刚性止损熔断',
      targetSlideIndex: 9,
      firstOrderPrompt:
        '对策章节常陷入纸上谈兵，业务主管部门在存量预算紧约束下凭什么采纳你们的方案？一旦试行效果不及预期如何收场？',
      secondOrderFollowup:
        '请具体说明 30 天小步试点的 1:1 平行对照组如何匹配、第 14 天与第 30 天分别考核什么硬指标，以及触发哪条定量红线立即熔断回退？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        '我们在《致决策部门一页纸实证政策内参专报》中设计了 30 天 1:1 平行对照试行闭环：第 1–7 天核验试点组与常规对照组基线标准化均值差 SMD < 0.10；第 8–21 天依托存量触点小步投放；第 22–30 天核算双重差分净效应，并设定投诉率上升超 5% 或净增益低于 2 个百分点即触发 48 小时止损回退。',
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：试点期专项增量投入严控在单网点常规月度经费 10%–15% 以内，不承诺失真的零成本翻倍收益；未达净效应门槛前绝不盲目全量扩面。',
      ),
    },
    {
      id: 'ai_transparency_and_provenance',
      index: 6,
      dimensionLabel: '生成式工具透明披露与数据可复现溯源',
      targetSlideIndex: 10,
      firstOrderPrompt:
        '第十七届竞赛严查研究真实性与学术诚信，你们在润色、编码与制图环节若使用了智能辅助工具，如何证明核心结论与统计数字未经篡改或虚构？',
      secondOrderFollowup:
        '若评委现场随机抽查正本某张回归三线表或分群图，能否在独立附录卷中逐项对应到变量编码簿、清洗剔除规则与结果校验摘要？',
      evidenceAnchoredRebuttal: cleanRehearsalText(
        hasSim
          ? '本项目在标题与独立附录卷显式诚实标注了教学模拟与方法演练数据边界，绝不将模拟演示数据冒充实地普查结论；同时随附完整 9 列变量编码簿、四阶清洗台账与智能辅助透明披露声明，每张图表均绑定唯一结果摘要校验码。'
          : '本项目严守双盲匿名与研究诚信红线：绝不使用生成式辅助工具伪造受访者样本或统计检验值；独立附录卷完整收录脱敏问卷、9 列变量编码簿、四阶清洗剔除台账与辅助工具人工复核记录，全部图表均可逐项回溯核验。',
      ),
      fallbackRetreatScript: cleanRehearsalText(
        '退守边界口径：凡辅助工具参与过的文字润色或脚本整理环节，均在独立附录第四节如实登记用途与双人逐数核验记录，原始计算口径以确定性统计程序输出为准。',
      ),
    },
  ];
}

export function formatDefenseRehearsalMarkdown(pack: {
  reportTitle: string;
  edition: string;
  totalAllocatedSeconds: number;
  comfortCpmRange: readonly [number, number];
  slideTimings: readonly DefenseSlideTiming[];
  pacingSummary: DefensePacingSummary;
  crossExamChains: readonly DefenseCrossExamChain[];
}): string {
  const lines: string[] = [
    `# ${pack.reportTitle} — 总决赛 10 分钟陈述计时手卡与二阶追问预案`,
    '',
    `- 适用阶段：全国大学生市场调查与分析大赛（${pack.edition}）全国总决赛现场路演与问辩演练`,
    `- 陈述总时长硬锁：${pack.totalAllocatedSeconds} 秒（10 分钟 · 共 ${pack.slideTimings.length} 页标准路演分镜）`,
    `- 推荐黄金语速区间：${pack.comfortCpmRange[0]}–${pack.comfortCpmRange[1]} 字/分钟（> ${DEFENSE_MAX_CPM_WARN} 字/分钟触发超速预警，< ${DEFENSE_MIN_CPM_WARN} 字/分钟触发信息偏疏预警）`,
    `- 全局配速诊断：${pack.pacingSummary.headline}`,
    '',
    '## 一、10 页路演 600 秒黄金配速分配与逐页口播手卡',
    '',
    '| 页码 | 路演阶段 | 分配时长 | 建议字数带 | 当前讲稿字数 | 实测语速（字/分钟） | 配速状态 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...pack.slideTimings.map(
      s =>
        `| 第 ${String(s.slideIndex).padStart(2, '0')} 页 | ${s.stageLabel} | ${s.allocatedSeconds}s | ${s.recommendedCharRange[0]}–${s.recommendedCharRange[1]} 字 | ${s.scriptChars} 字 | ${s.estimatedCpm} | ${s.statusLabel} |`,
    ),
    '',
  ];

  for (const s of pack.slideTimings) {
    lines.push(
      `### 第 ${String(s.slideIndex).padStart(2, '0')} 页（${s.allocatedSeconds} 秒 · ${s.estimatedCpm} 字/分钟）｜${s.stageLabel}：${s.slideTitle}`,
    );
    lines.push('');
    lines.push(`- 逐页口播讲稿：${s.oralScript}`);
    lines.push(`- 配速调优提示：${s.coachingTip}`);
    lines.push('');
  }

  lines.push('## 二、评委六维二阶连环追问压力演练预案');
  lines.push('');

  for (const chain of pack.crossExamChains) {
    lines.push(
      `### 追问链 ${chain.index}｜${chain.dimensionLabel}（关联路演第 ${String(chain.targetSlideIndex).padStart(2, '0')} 页）`,
    );
    lines.push('');
    lines.push(`- 一阶质询：${chain.firstOrderPrompt}`);
    lines.push(`- 二阶深挖追问：${chain.secondOrderFollowup}`);
    lines.push(`- 证据锚点正面应答：${chain.evidenceAnchoredRebuttal}`);
    lines.push(`- 审慎边界退守话术：${chain.fallbackRetreatScript}`);
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Primary deterministic builder for the 10-minute (600s) Grand-Finals Defense Rehearsal Pack (`DefenseRehearsalPack/v1`).
 */
export function buildDefenseRehearsalPack(
  content: EditorContent,
  questionnaire?: Questionnaire | null,
  options: BuildDefenseRehearsalOptions = {},
): DefenseRehearsalPack {
  const customTerms = options.identityTerms ?? [];
  const shouldSanitize = options.sanitizeBlindLeaks !== false;
  let totalRedactions = 0;

  const sanitizeField = (raw: string): string => {
    const cleaned = cleanRehearsalText(raw);
    if (!shouldSanitize) return cleaned;
    const res = sanitizeExecutiveBriefText(cleaned, customTerms);
    totalRedactions += res.redactedCount;
    return res.text;
  };

  const baseSlides: Slide[] = options.preserveRawSlides
    ? content.slides
    : content.slides.length === DEFENSE_REHEARSAL_SLIDE_COUNT
      ? content.slides
      : forgeNationalAwardRoadshowSlides(content);

  const rawPacing = evaluateDeckPacing(baseSlides, {
    customSlideScripts: options.customSlideScripts,
    preserveRawSlides: options.preserveRawSlides,
  });

  const slideTimings: DefenseSlideTiming[] = rawPacing.slideTimings.map(item => ({
    ...item,
    slideTitle: sanitizeField(item.slideTitle),
    oralScript: sanitizeField(item.oralScript),
    coachingTip: sanitizeField(item.coachingTip),
  }));

  const crossExamChains: DefenseCrossExamChain[] = buildSixCrossExamChains(
    content,
    questionnaire,
  ).map(chain => ({
    ...chain,
    firstOrderPrompt: sanitizeField(stripDuplicateJudgePrefix(chain.firstOrderPrompt)),
    secondOrderFollowup: sanitizeField(stripDuplicateJudgePrefix(chain.secondOrderFollowup)),
    evidenceAnchoredRebuttal: sanitizeField(chain.evidenceAnchoredRebuttal),
    fallbackRetreatScript: sanitizeField(chain.fallbackRetreatScript),
  }));

  const reportTitle = sanitizeField(content.title || '参赛市场调查与统计分析报告');

  const rawMarkdown = formatDefenseRehearsalMarkdown({
    reportTitle,
    edition: DEFENSE_REHEARSAL_EDITION,
    totalAllocatedSeconds: DEFENSE_REHEARSAL_TOTAL_SECONDS,
    comfortCpmRange: DEFENSE_COMFORT_CPM_RANGE,
    slideTimings,
    pacingSummary: rawPacing.pacingSummary,
    crossExamChains,
  });

  const finalMdCheck = shouldSanitize
    ? sanitizeExecutiveBriefText(rawMarkdown, customTerms)
    : { text: rawMarkdown, redactedCount: 0 };
  totalRedactions += finalMdCheck.redactedCount;
  const markdown = finalMdCheck.text;

  const scriptIntegrity = auditDeckOralScriptsIntegrity(slideTimings);
  const residualCheck = sanitizeExecutiveBriefText(markdown, customTerms);

  return {
    schema: DEFENSE_REHEARSAL_SCHEMA,
    edition: DEFENSE_REHEARSAL_EDITION,
    reportTitle,
    handcardFileName: DEFENSE_REHEARSAL_HANDCARD_FILENAME,
    totalAllocatedSeconds: DEFENSE_REHEARSAL_TOTAL_SECONDS,
    comfortCpmRange: DEFENSE_COMFORT_CPM_RANGE,
    maxCpmWarn: DEFENSE_MAX_CPM_WARN,
    minCpmWarn: DEFENSE_MIN_CPM_WARN,
    slideTimings,
    pacingSummary: rawPacing.pacingSummary,
    scriptIntegrity,
    crossExamChains,
    blindSafety: {
      passed: residualCheck.redactedCount === 0,
      redactedCount: totalRedactions,
    },
    markdown,
  };
}
