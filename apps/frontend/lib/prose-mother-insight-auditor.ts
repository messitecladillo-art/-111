/**
 * National-Award single-page gold-zone abstract meter, cross-chapter Mother-Insight threading,
 * orphan NLP/wordcloud detector, segment-to-action closure auditor, and chapter suspense bridge checker.
 * Pure, synchronous, deterministic leaf helper; zero network, clock, storage, or bundle bloat.
 */
import { sectionProseText, type EditorContent, type ReportSection } from './editor-model.ts';
import { extractInlineBoldAnchors, stripInlineBold } from './inline-emphasis.ts';
import { matchBlueprintNode } from './report-blueprint.ts';

export const PROSE_MOTHER_INSIGHT_ENGINE = 'prose-mother-insight-auditor/1' as const;

export const ABSTRACT_GOLD_ZONE_RANGE = Object.freeze([900, 1020] as const);
export const ABSTRACT_TIGHT_BUFFER_MAX = 1050;
export const ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE = Object.freeze([1051, 1450] as const);
export const ABSTRACT_TWO_PAGE_EXEC_RANGE = Object.freeze([1451, 1850] as const);
export const ABSTRACT_BOLD_ANCHOR_RANGE = Object.freeze([10, 14] as const);
export const ABSTRACT_KEYWORD_COUNT_RANGE = Object.freeze([3, 5] as const);

export type AbstractZone =
  | 'missing'
  | 'under_length'
  | 'gold_single_page'
  | 'near_gold_single_page'
  | 'overflow_dead_zone'
  | 'two_page_executive'
  | 'over_length';

export type AuditStatus = 'pass' | 'warn' | 'fail';

export type AbstractFiveStepCheck = {
  step1Tension: boolean;
  step2SamplingQc: boolean;
  step3EmpiricalLadder: boolean;
  step4TargetedActions: boolean;
  step5RestrainedClosure: boolean;
};

export type AbstractGoldZoneIssue = {
  code:
    | 'abstract_missing'
    | 'abstract_under_length'
    | 'abstract_overflow_dead_zone'
    | 'abstract_over_length'
    | 'abstract_anchor_count_out_of_range'
    | 'abstract_unpaired_asterisk'
    | 'abstract_missing_five_steps'
    | 'abstract_keyword_format_or_count'
    | 'abstract_slogan_ending'
    | 'abstract_method_menu_split';
  level: 'blocker' | 'warning';
  message: string;
  suggestion: string;
};

export type AbstractGoldZoneResult = {
  sectionId: string | null;
  sectionTitle: string;
  readableChars: number;
  layoutChars: number;
  paragraphCount: number;
  zone: AbstractZone;
  inGoldZone: boolean;
  inOverflowDeadZone: boolean;
  boldAnchors: string[];
  boldAnchorCount: number;
  anchorInTargetRange: boolean;
  unpairedAsterisk: boolean;
  fiveSteps: AbstractFiveStepCheck;
  passedStepCount: number;
  keywords: string[];
  keywordLinePresent: boolean;
  keywordDelimiterClean: boolean;
  keywordInTargetRange: boolean;
  hasSloganEnding: boolean;
  hasStandaloneMethodMenu: boolean;
  estimatedPageOccupancyPct: number;
  score: number;
  status: AuditStatus;
  issues: AbstractGoldZoneIssue[];
};

export type MotherInsightFinding = {
  code:
    | 'orphan_nlp_or_wordcloud_section'
    | 'recommendation_segment_disconnect'
    | 'mother_insight_empirical_drop'
    | 'mother_insight_action_drop'
    | 'four_element_action_incomplete';
  parityBenchmarkId:
    | 'orphanNlpOrWordcloud'
    | 'segmentActionDisconnect'
    | 'motherInsightEmpiricalDrop'
    | 'motherInsightActionDrop'
    | 'fourElementActionIncomplete';
  level: 'blocker' | 'warning';
  sectionId: string | null;
  sectionTitle: string;
  message: string;
  suggestion: string;
};

export type MotherInsightThreadingResult = {
  coreAnchors: string[];
  empiricalMatchedAnchors: string[];
  actionMatchedAnchors: string[];
  empiricalCoverageRatio: number;
  actionCoverageRatio: number;
  discoveredSegments: string[];
  matchedActionSegments: string[];
  segmentActionConnected: boolean;
  orphanNlpSectionIds: string[];
  fourElementActionComplete: boolean;
  score: number;
  status: AuditStatus;
  findings: MotherInsightFinding[];
};

export type RoboticBridgeHit = {
  sectionId: string;
  sectionTitle: string;
  position: 'opening' | 'closing';
  matchedExcerpt: string;
  suspenseRewriteExample: string;
};

export type ChapterSuspenseBridgeResult = {
  parityBenchmarkId: 'roboticChapterBridge';
  inspectedSections: number;
  roboticBridgeCount: number;
  suspenseBridgeCount: number;
  roboticBridges: RoboticBridgeHit[];
  score: number;
  status: AuditStatus;
  summaryMessage: string;
};

export type ProseMotherInsightJumpItem = {
  id: string;
  sectionId: string | null;
  sectionTitle: string;
  level: 'blocker' | 'warning';
  category: '单页摘要' | '母洞察贯通' | '章间过渡桥';
  message: string;
  suggestion: string;
};

export type ProseMotherInsightSuiteResult = {
  engine: typeof PROSE_MOTHER_INSIGHT_ENGINE;
  overallScore: number;
  status: AuditStatus;
  abstractMeter: AbstractGoldZoneResult;
  motherInsight: MotherInsightThreadingResult;
  chapterBridges: ChapterSuspenseBridgeResult;
  jumpItems: ProseMotherInsightJumpItem[];
};

const TEMPLATE_HINT_LINE_RE = /^(?:摘要写作提示|写作提示\u3011?)$/u;
const SLOGAN_ENDING_RE =
  /(?:借时代春风|绘就[^。！？\n]{0,12}蓝图|谱写[^。！？\n]{0,12}新篇章|共创[^。！？\n]{0,12}未来|焕发勃勃生机|让我们携手|贡献青春力量|迈向更加辉煌)[。！？!\s]*$/u;

const METHOD_MENU_LEAD_RE =
  /(?:综合运用|依次采用|先后采用|先后运用|综合采用|主要采用|依次运用|借助[^。！？\n]{0,20}等(?:多种)?(?:统计|分析|计量)?方法|结合[^。！？\n]{0,48}等(?:多种)?(?:统计|分析|计量)?方法)/u;
const METHOD_MENU_TERM_RE =
  /(?:描述性统计|交叉列联|列联表|卡方检验|相关分析|多元线性回归|多元回归|线性回归|Logistic\s*回归|逻辑回归|结构方程|SEM|K-?means|聚类分析|探索性因子|因子分析|主成分分析|PCA|IPA|KANO|QFD|夏普利|Shapley|PSM|SPSS|Stata|Python|LDA|SnowNLP|XGBoost|随机森林|AHP|TOPSIS)/giu;
const METHOD_MENU_FINDING_SIGNAL_RE =
  /(?:\d|%|％|=|表明|显示|揭示|证实|呈现|高于|低于|显著|占|达|居首|提升|下降|差异|未达|不显著)/u;

function detectStandaloneMethodMenu(preKw: string): boolean {
  const stripped = stripInlineBold(preKw);
  const sentences = stripped
    .split(/[。！？\r\n]+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const sent of sentences) {
    if (!METHOD_MENU_LEAD_RE.test(sent)) continue;
    const distinctMethods = new Set(
      Array.from(sent.matchAll(METHOD_MENU_TERM_RE), (m) => m[0].toLowerCase()),
    );
    if (distinctMethods.size >= 4 && !METHOD_MENU_FINDING_SIGNAL_RE.test(sent)) {
      return true;
    }
  }
  return false;
}

const NON_BODY_TITLE_RE = /^(?:封面|目录|参考文献|致谢)/u;
const APPENDIX_SECTION_RE = /(?:^s-appendix|^appendix|附录)/iu;

const NLP_SCRAPING_HEAVY_RE =
  /(?:网络爬虫|Python\s*爬虫|爬取(?:了)?\s*\d+|网络舆情|二手舆情|舆情挖掘|评论挖掘|小红书评论|微博评论|抖音评论|大众点评评论|高频词云|词云分析|情感极性分析|LDA\s*主题挖掘)/iu;

const NLP_TITLE_RE =
  /(?:网络舆情|爬虫|文本挖掘|词云|高频词|情感分析|二手数据挖掘|评论挖掘)/u;

const CONSTRUCT_WELD_RE =
  /(?:问卷|题项|量表|构念|潜变量|维度设计|指标体系|Q\d+|假设\s*H\d|映射|转化|焊接|纳入正式调查|据此设计|操作化定义|背靠背编码)/iu;

const SURVEY_OPEN_ENDED_EMBED_RE =
  /(?:Q\d+|开放题|受访者|有效样本|\$?n\s*=\s*\d+|\[\[(?:图|表):)/iu;

const CLUSTER_SECTION_RE = /(?:聚类|K-?means|人群画像|受众分群|群体划分|潜剖面|\bLPA\b)/iu;

const EMPIRICAL_NODE_PREFIX_RE = /^(?:data|sample|demand|compare|drivers|segments|diagnosis)\./u;
const EMPIRICAL_TITLE_RE =
  /(?:数据质量|信度|效度|样本|描述|现状|偏好|差异|交叉|相关|回归|模型|因子|结构方程|组态|匹配|聚类|分群|画像|IPA|KANO|实证|诊断|评价)/iu;

const ACTION_NODE_PREFIX_RE = /^(?:plan|conclusion)\./u;
const ACTION_TITLE_RE = /(?:对策|建议|方案|措施|路径|优化|治理|实施|行动|可行性|结论)/u;

const ROBOTIC_OPENING_BRIDGE_RE =
  /(?:^|[。\n]\s*)(?:本章(?:将|则)?(?:主要|重点|首先|旨在|着重|进一步)?(?:分析|探讨|研究|介绍|阐述|围绕|聚焦|考察)[^。！？\n]{2,45}|本节(?:将|则)?(?:主要|重点|首先|旨在|着重|进一步)?(?:分析|探讨|介绍|阐述)[^。！？\n]{2,40}|上一[章节](?:我们)?(?:主要|已经|重点|系统)?(?:分析|探讨|介绍|阐述|研究)了[^。！？\n]{1,36}[，,]\s*本[章节](?:将|则)?(?:进一步|继续|重点|主要|着重|深入)?(?:分析|探讨|介绍|阐述|研究)[^。！？\n]{1,36})/u;

const ROBOTIC_CLOSING_BRIDGE_RE =
  /(?:(?:以上|上文|本章|本节)(?:主要|重点|全面|系统)?(?:分析|探讨|介绍|总结|梳理)了[^。！？\n]{1,42}[，。；]\s*(?:下一[章节]|接下来|下文)(?:我们)?将(?:进一步|继续|重点|着重|深入)?(?:分析|探讨|介绍|阐述|研究|展开|(?:针对[^。！？\n]{1,20})?(?:提出|制定))[^。！？\n]{1,40}|(?:下一[章节]|下文)(?:我们)?将(?:进一步|继续|重点|着重|深入)?(?:分析|探讨|介绍|阐述|研究|对[^。！？\n]{1,24}进行(?:分析|探讨|检验)|(?:针对[^。！？\n]{1,24})?(?:提出|给出|制定)[^。！？\n]{0,24}(?:对策|建议|方案|措施))[^。！？\n]{0,32})/u;

const SUSPENSE_BRIDGE_CUE_RE =
  /(?:之外仍潜藏|难掩|然而|但仅凭|尚未剥离|无法揭示|亟待|需进一步引入|须逐条转化为|在此交叉印证|控制[^，。]{1,18}后|平均斜率之外|表象[^，。]{1,12}难掩)/u;

const STOP_ANCHOR_TERMS = new Set([
  '本研究',
  '调查研究',
  '实证研究',
  '问卷调查',
  '数据分析',
  '统计检验',
  '显著性',
  '置信区间',
  '标准误',
  '相关分析',
  '回归模型',
]);

function resolveSectionNodeId(sec: Pick<ReportSection, 'id' | 'title'>): string {
  const matched = matchBlueprintNode(sec.title)?.id;
  if (matched) return matched;
  return sec.id.replace(/^s-/u, '').replace(/-/gu, '.');
}

function stripTemplateHints(raw: string): string[] {
  if (!raw) return [];
  const lines = raw.split(/\r?\n/u);
  const kept: string[] = [];
  let skipping = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (TEMPLATE_HINT_LINE_RE.test(trimmed) || trimmed.includes('写作提示\u3011')) {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (!trimmed) skipping = false;
      continue;
    }
    if (trimmed) kept.push(trimmed);
  }
  return kept;
}

export function countSpecAReadableChars(preKwText: string): number {
  return stripInlineBold(preKwText)
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\[\[(?:图|表):[^\]]+\]\]/gu, '图1')
    .replace(/\\(?:alpha|beta|chi|ge|le|neq|approx|pm|times|cdot)/gu, 'α')
    .replace(/\\(?:mathrm|bar|text|hat|tilde)/gu, '')
    .replace(/[{}$\\]/gu, '')
    .replace(/\s+/gu, '').length;
}

function findAbstractSection(content: EditorContent): ReportSection | null {
  return (
    content.report.find((s) => s.id === 's-abstract') ??
    content.report.find((s) => resolveSectionNodeId(s) === 'abstract') ??
    content.report.find((s) => /^摘要$|执行摘要|内容摘要/u.test(s.title.trim())) ??
    null
  );
}

export function auditAbstractGoldZone(
  input: EditorContent | ReportSection | string,
): AbstractGoldZoneResult {
  let sectionId: string | null = null;
  let sectionTitle = '摘要';
  let rawText = '';

  if (typeof input === 'string') {
    rawText = input;
  } else if ('report' in input && Array.isArray(input.report)) {
    const found = findAbstractSection(input);
    if (found) {
      sectionId = found.id;
      sectionTitle = found.title || '摘要';
      rawText = sectionProseText(found);
    }
  } else if ('body' in input) {
    sectionId = input.id ?? null;
    sectionTitle = input.title || '摘要';
    rawText = sectionProseText(input);
  }

  const lines = stripTemplateHints(rawText);
  const kwIndex = lines.findIndex((l) => /^关键词[：:]/u.test(l));
  const kwLine = kwIndex >= 0 ? lines[kwIndex] : '';
  const preKwLines = lines.filter((_, idx) => idx !== kwIndex);
  const preKw = preKwLines.join('');

  const readableChars = countSpecAReadableChars(preKw);
  const strippedLayout = stripInlineBold(preKw);
  const layoutChars = strippedLayout.length;
  const paragraphCount = preKwLines.length;

  let zone: AbstractZone = 'missing';
  if (readableChars === 0) {
    zone = 'missing';
  } else if (readableChars < ABSTRACT_GOLD_ZONE_RANGE[0]) {
    zone = 'under_length';
  } else if (
    readableChars >= ABSTRACT_GOLD_ZONE_RANGE[0] &&
    readableChars <= ABSTRACT_GOLD_ZONE_RANGE[1] &&
    layoutChars <= ABSTRACT_TIGHT_BUFFER_MAX
  ) {
    zone = 'gold_single_page';
  } else if (
    readableChars <= ABSTRACT_TIGHT_BUFFER_MAX &&
    layoutChars <= ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE[1] &&
    readableChars <= ABSTRACT_TIGHT_BUFFER_MAX &&
    layoutChars <= ABSTRACT_TIGHT_BUFFER_MAX
  ) {
    zone = 'near_gold_single_page';
  } else if (
    (readableChars >= ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE[0] &&
      readableChars <= ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE[1]) ||
    (readableChars > ABSTRACT_GOLD_ZONE_RANGE[1] &&
      layoutChars >= ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE[0] &&
      layoutChars <= ABSTRACT_OVERFLOW_DEAD_ZONE_RANGE[1])
  ) {
    zone = 'overflow_dead_zone';
  } else if (readableChars <= ABSTRACT_TIGHT_BUFFER_MAX) {
    zone = 'near_gold_single_page';
  } else if (
    readableChars >= ABSTRACT_TWO_PAGE_EXEC_RANGE[0] &&
    readableChars <= ABSTRACT_TWO_PAGE_EXEC_RANGE[1]
  ) {
    zone = 'two_page_executive';
  } else {
    zone = 'over_length';
  }

  const boldAnchors = extractInlineBoldAnchors(preKw);
  const boldAnchorCount = boldAnchors.length;
  const unpairedAsterisk = /(?<![0-9*])\*\*(?!\*|\s*[pP]\s*[<≤=])/u.test(strippedLayout);
  const anchorInTargetRange =
    boldAnchorCount >= ABSTRACT_BOLD_ANCHOR_RANGE[0] &&
    boldAnchorCount <= ABSTRACT_BOLD_ANCHOR_RANGE[1] &&
    !unpairedAsterisk;

  const hasSloganEnding = SLOGAN_ENDING_RE.test(preKw.trim());
  const hasStandaloneMethodMenu = detectStandaloneMethodMenu(preKw);
  const estimatedPageOccupancyPct =
    readableChars === 0
      ? 0
      : Math.min(160, Math.max(0, Math.round((14 + readableChars * 0.077) * 10) / 10));
  const fiveSteps: AbstractFiveStepCheck = {
    step1Tension: /(?:针对|围绕|背景|张力|痛点|矛盾|落差|困境|瓶颈|参差|不足|需求)/u.test(preKw),
    step2SamplingQc:
      /(?:抽样|分层|问卷|发放|有效|回收|预调查|预试|信度|效度|α|\\alpha|KMO|\bn\s*=)/iu.test(preKw),
    step3EmpiricalLadder:
      /(?:回归|模型|检验|因子|聚类|组态|匹配|显著|\bOR\b|β|\\beta|χ²|\\chi|路径|方差|卡方|均值|占比|%)/iu.test(
        preKw,
      ),
    step4TargetedActions:
      /(?:对策|建议|措施|方案|机制|协同|治理|试点|改造|优化|分级|分层|靶向|矩阵|止损|行动)/u.test(
        preKw,
      ),
    step5RestrainedClosure: readableChars >= 120 && !hasSloganEnding,
  };
  const passedStepCount = Object.values(fiveSteps).filter(Boolean).length;

  const kwBody = kwLine.replace(/^关键词[：:]\s*/u, '').trim();
  const keywordDelimiterClean = kwLine.length > 0 && !/[,，、;]/u.test(kwBody);
  const keywords = kwLine
    ? kwBody
        .split(/[；;,，、]+/u)
        .map((k) => k.trim())
        .filter(Boolean)
    : [];
  const uniqueKeywords = new Set(keywords).size === keywords.length;
  const keywordInTargetRange =
    kwLine.length > 0 &&
    keywordDelimiterClean &&
    uniqueKeywords &&
    keywords.length >= ABSTRACT_KEYWORD_COUNT_RANGE[0] &&
    keywords.length <= ABSTRACT_KEYWORD_COUNT_RANGE[1];

  const issues: AbstractGoldZoneIssue[] = [];
  if (zone === 'missing') {
    issues.push({
      code: 'abstract_missing',
      level: 'blocker',
      message: '报告缺少独立摘要正文，评委无法在首屏快速把握研究全貌。',
      suggestion:
        '按“背景张力—抽样质控—阶梯实证—分层对策—审慎边界”五步架构撰写 900 至 1,020 字单页高密摘要。',
    });
  } else if (zone === 'under_length') {
    issues.push({
      code: 'abstract_under_length',
      level: 'warning',
      message: `摘要净可读字数为 ${readableChars} 字，低于 900 至 1,020 字单页黄金带下限，信息密度偏薄。`,
      suggestion:
        '补齐有效样本量与信效度指标、核心回归或分群效应量及量化止损边界，将字数充实至 900 至 1,020 字。',
    });
  } else if (zone === 'overflow_dead_zone') {
    issues.push({
      code: 'abstract_overflow_dead_zone',
      level: 'blocker',
      message: `摘要字数（净可读 ${readableChars} 字，排版 ${layoutChars} 字）落入 1,051 至 1,450 字跨页悬空死区，易导致第二页仅溢出寥寥数行。`,
      suggestion:
        '精简背景铺垫与重复修饰词，将摘要严格收紧至 900 至 1,020 字单页黄金带（或扩充为 1,500 字以上完整双整页执行摘要）。',
    });
  } else if (zone === 'over_length') {
    issues.push({
      code: 'abstract_over_length',
      level: 'warning',
      message: `摘要净可读字数达 ${readableChars} 字，超出 1,850 字上限，挤占 65 页正文配额。`,
      suggestion: '压缩次要描述统计细节，优先锁死 900 至 1,020 字单页紧缩黄金版。',
    });
  }

  if (unpairedAsterisk) {
    issues.push({
      code: 'abstract_unpaired_asterisk',
      level: 'blocker',
      message: '摘要存在未闭合或孤立的双星号标记，导出排版时将暴露原始标记符号。',
      suggestion: '核对摘要中每一处成对加粗标记，确保开闭成对且内部不跨段落。',
    });
  } else if (zone !== 'missing' && !anchorInTargetRange) {
    issues.push({
      code: 'abstract_anchor_count_out_of_range',
      level: 'warning',
      message: `摘要内联加粗扫视锚点当前为 ${boldAnchorCount} 处，未处于 10 至 14 处国奖黄金扫视密度区间。`,
      suggestion:
        '围绕核心研究对象、抽样样本量、关键显著效应值与核心治理工具标定 10 至 14 处成对加粗锚点，便于评委 10 秒定位亮点。',
    });
  }

  if (zone !== 'missing' && passedStepCount < 5) {
    issues.push({
      code: 'abstract_missing_five_steps',
      level: 'warning',
      message: `摘要五步递进要素当前满足 ${passedStepCount} / 5 项，结构链条尚不完整。`,
      suggestion:
        '依次覆盖现实张力、抽样与信效度、阶梯模型核心参数、四要素靶向对策与横截面推论边界五步内容。',
    });
  }

  if (hasSloganEnding) {
    issues.push({
      code: 'abstract_slogan_ending',
      level: 'warning',
      message: '摘要结尾出现抒情口号式升华句，削弱了实证研究报告的客观克制调性。',
      suggestion: '删除口号式尾句，改为交代试点样本量阈值、适用范围或横截面非因果边界。',
    });
  }

  if (zone !== 'missing' && hasStandaloneMethodMenu) {
    issues.push({
      code: 'abstract_method_menu_split',
      level: 'warning',
      message: '摘要存在脱离实证发现、单独罗列多项统计模型或软件名称的“报菜名”句式。',
      suggestion:
        '按认识递进将方法职责、有效分母口径与核心效应量（及反例边界）成对咬合，删除独立模型清单句。',
    });
  }

  if (zone !== 'missing' && !keywordInTargetRange) {
    issues.push({
      code: 'abstract_keyword_format_or_count',
      level: 'warning',
      message: !kwLine
        ? '摘要末行缺少“关键词：”独立行。'
        : !keywordDelimiterClean
          ? '关键词行混用了逗号、顿号或半角分号，未统一使用全角中文分号“；”分隔。'
          : `关键词当前为 ${keywords.length} 个（或存在重复词），建议精炼为 3 至 5 个不重复核心术语。`,
      suggestion: '在摘要最末行使用“关键词：词1；词2；词3；词4；词5”格式设置 3 至 5 个核心术语。',
    });
  }

  let score = 100;
  if (zone === 'missing') score -= 60;
  else if (zone === 'overflow_dead_zone') score -= 35;
  else if (zone === 'under_length' || zone === 'over_length') score -= 20;
  else if (zone === 'near_gold_single_page' || zone === 'two_page_executive') score -= 6;

  if (unpairedAsterisk) score -= 25;
  else if (!anchorInTargetRange) score -= 12;

  score -= (5 - passedStepCount) * 6;
  if (!keywordInTargetRange) score -= 10;
  if (hasSloganEnding) score -= 10;
  if (hasStandaloneMethodMenu) score -= 8;
  score = Math.max(0, Math.min(100, score));

  const hasBlocker = issues.some((i) => i.level === 'blocker');
  const status: AuditStatus = hasBlocker
    ? 'fail'
    : issues.length > 0
      ? 'warn'
      : 'pass';

  return {
    sectionId,
    sectionTitle,
    readableChars,
    layoutChars,
    paragraphCount,
    zone,
    inGoldZone: zone === 'gold_single_page',
    inOverflowDeadZone: zone === 'overflow_dead_zone',
    boldAnchors,
    boldAnchorCount,
    anchorInTargetRange,
    unpairedAsterisk,
    fiveSteps,
    passedStepCount,
    keywords,
    keywordLinePresent: kwLine.length > 0,
    keywordDelimiterClean,
    keywordInTargetRange,
    hasSloganEnding,
    hasStandaloneMethodMenu,
    estimatedPageOccupancyPct,
    score,
    status,
    issues,
  };
}

function extractConceptualAnchors(content: EditorContent): string[] {
  const candidates: string[] = [];
  const absSec = findAbstractSection(content);
  if (absSec) {
    const absText = sectionProseText(absSec);
    for (const anchor of extractInlineBoldAnchors(absText)) {
      const cleaned = anchor.replace(/[0-9.%$<>≤≥=±+\-()（）\s]+/gu, '').trim();
      if (cleaned.length >= 3 && cleaned.length <= 16 && !STOP_ANCHOR_TERMS.has(cleaned)) {
        candidates.push(cleaned);
      }
    }
    const kwMatch = absText.match(/关键词[：:]\s*([^\r\n]+)/u);
    if (kwMatch) {
      for (const kw of kwMatch[1].split(/[；;,，、]+/u)) {
        const cleaned = kw.trim();
        if (cleaned.length >= 2 && cleaned.length <= 14 && !STOP_ANCHOR_TERMS.has(cleaned)) {
          candidates.push(cleaned);
        }
      }
    }
  }

  for (const sec of content.report) {
    const nid = resolveSectionNodeId(sec);
    if (nid.startsWith('intro.') || /^一、|绪论|引言|背景/u.test(sec.title)) {
      const text = stripInlineBold(sectionProseText(sec));
      for (const m of text.matchAll(/“([\u4e00-\u9fa5]{3,12})”/gu)) {
        if (!STOP_ANCHOR_TERMS.has(m[1])) candidates.push(m[1]);
      }
    }
  }

  // Deduplicate while preserving priority order, cap at top 10 conceptual anchors
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of candidates) {
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
      if (out.length >= 10) break;
    }
  }
  return out;
}

function anchorMatchesCorpus(anchor: string, corpus: string): boolean {
  if (corpus.includes(anchor)) return true;
  if (anchor.length >= 4) {
    // Allow 4-char core stem match (e.g. "适老营养配餐" -> "适老营养" or "营养配餐", "社区老年助餐服务" -> "老年助餐")
    for (let i = 0; i <= anchor.length - 4; i += 2) {
      const sub = anchor.slice(i, i + 4);
      if (/^[\u4e00-\u9fa5]{4}$/u.test(sub) && corpus.includes(sub)) return true;
    }
  }
  return false;
}

function extractNamedClusterSegments(
  content: EditorContent,
  clusterSections: ReportSection[],
): string[] {
  const names = new Set<string>();

  for (const res of content.quality?.results ?? []) {
    if (res.method === 'cluster') {
      for (const row of res.rows ?? []) {
        const cell = String(row[0] ?? '').trim();
        if (cell.length >= 2 && cell.length <= 28) {
          names.add(cell);
          const inner = cell.match(/[（(]([\u4e00-\u9fa5]{2,16})[）)]/u);
          if (inner) names.add(inner[1]);
        }
      }
    }
  }

  for (const sec of clusterSections) {
    const prose = stripInlineBold(sectionProseText(sec));
    for (const m of prose.matchAll(/第\s*[1-9一二三四五]\s*类[（(]([\u4e00-\u9fa5]{2,16})[）)]/gu)) {
      names.add(m[0]);
      names.add(m[1]);
    }
    for (const m of prose.matchAll(/“([\u4e00-\u9fa5]{2,14}(?:型|群|组|派|族|人群|群体))”/gu)) {
      if (!/^(?:受访人群|目标人群|调查群体|样本群体|不同群体)$/u.test(m[1])) {
        names.add(m[1]);
      }
    }
  }

  return [...names];
}

export function auditMotherInsightThreading(
  content: EditorContent,
): MotherInsightThreadingResult {
  const bodySections = content.report.filter(
    (s) => !NON_BODY_TITLE_RE.test(s.title.trim()) && !APPENDIX_SECTION_RE.test(s.id) && !APPENDIX_SECTION_RE.test(s.title),
  );

  const empiricalSections = bodySections.filter((s) => {
    const nid = resolveSectionNodeId(s);
    return EMPIRICAL_NODE_PREFIX_RE.test(nid) || EMPIRICAL_TITLE_RE.test(s.title);
  });

  const actionSections = bodySections.filter((s) => {
    const nid = resolveSectionNodeId(s);
    return ACTION_NODE_PREFIX_RE.test(nid) || ACTION_TITLE_RE.test(s.title);
  });

  const designAndEmpiricalText = bodySections
    .filter((s) => {
      const nid = resolveSectionNodeId(s);
      return nid.startsWith('design.') || EMPIRICAL_NODE_PREFIX_RE.test(nid) || EMPIRICAL_TITLE_RE.test(s.title);
    })
    .map((s) => stripInlineBold(sectionProseText(s)))
    .join('\n');

  const empiricalCorpus = empiricalSections.map((s) => stripInlineBold(sectionProseText(s))).join('\n');
  const actionCorpus = actionSections.map((s) => stripInlineBold(sectionProseText(s))).join('\n');

  const coreAnchors = extractConceptualAnchors(content);
  const empiricalMatchedAnchors = coreAnchors.filter((a) => anchorMatchesCorpus(a, empiricalCorpus));
  const actionMatchedAnchors = coreAnchors.filter((a) => anchorMatchesCorpus(a, actionCorpus));

  const empiricalCoverageRatio =
    coreAnchors.length > 0 ? empiricalMatchedAnchors.length / coreAnchors.length : 1;
  const actionCoverageRatio =
    coreAnchors.length > 0 ? actionMatchedAnchors.length / coreAnchors.length : 1;

  const findings: MotherInsightFinding[] = [];

  // 1. Orphan web-crawler / NLP / wordcloud section check
  const orphanNlpSectionIds: string[] = [];
  for (const sec of bodySections) {
    const nid = resolveSectionNodeId(sec);
    if (nid === 'abstract' || sec.id === 's-abstract') continue;
    const prose = stripInlineBold(sectionProseText(sec));
    const isNlpFocused = NLP_TITLE_RE.test(sec.title) || NLP_SCRAPING_HEAVY_RE.test(prose);
    if (!isNlpFocused) continue;

    // Exempt survey open-ended text analysis integrated with structured items (e.g. sample.descriptive)
    const isEmbeddedSurveyText =
      (nid === 'sample.descriptive' || EMPIRICAL_NODE_PREFIX_RE.test(nid)) &&
      SURVEY_OPEN_ENDED_EMBED_RE.test(prose) &&
      !/(?:Python\s*爬虫|网络爬虫|爬取(?:了)?\s*\d+)/iu.test(prose);
    if (isEmbeddedSurveyText) continue;

    const weldedLocally = CONSTRUCT_WELD_RE.test(prose);
    const weldedInDesign =
      /(?:爬虫|网络舆情|二手舆情|高频词|词云|评论挖掘|舆情挖掘)[^。]{0,60}(?:问卷|量表|题项|构念|维度|Q\d+)/u.test(
        designAndEmpiricalText,
      );
    if (!weldedLocally && !weldedInDesign) {
      orphanNlpSectionIds.push(sec.id);
      findings.push({
        code: 'orphan_nlp_or_wordcloud_section',
        parityBenchmarkId: 'orphanNlpOrWordcloud',
        level: 'blocker',
        sectionId: sec.id,
        sectionTitle: sec.title,
        message: `“${sec.title}”铺陈了网络爬虫、舆情情感或词云分析，但未向正式问卷构念、题项编号或后文实证模型建立映射，形成凑页孤岛。`,
        suggestion:
          '明确交代舆情高频痛点如何转化为正式问卷的具体潜变量维度与题号区间，并在后文实证模型中做交叉印证。',
      });
    }
  }

  // 2. Cluster segments -> Action countermeasures disconnect check
  const clusterSections = bodySections.filter((s) => {
    const nid = resolveSectionNodeId(s);
    return (
      nid === 'segments.cluster' ||
      CLUSTER_SECTION_RE.test(s.title) ||
      CLUSTER_SECTION_RE.test(sectionProseText(s))
    );
  });
  const discoveredSegments = extractNamedClusterSegments(content, clusterSections);
  const matchedActionSegments = discoveredSegments.filter((seg) => actionCorpus.includes(seg));
  const segmentActionConnected =
    discoveredSegments.length === 0 || actionSections.length === 0 || matchedActionSegments.length > 0;

  if (!segmentActionConnected) {
    const targetActionSec = actionSections[0] ?? clusterSections[0] ?? null;
    findings.push({
      code: 'recommendation_segment_disconnect',
      parityBenchmarkId: 'segmentActionDisconnect',
      level: 'blocker',
      sectionId: targetActionSec?.id ?? null,
      sectionTitle: targetActionSec?.title ?? '对策建议章节',
      message: `前文分群章节已识别出异质性群体（${discoveredSegments.slice(0, 3).join('、')}），但对策建议章节未点名任何分群开展靶向施策，出现“分群与对策两张皮”。`,
      suggestion:
        '在对策章节按前文锁定的核心受阻分群逐一点名定制差异化触达渠道、服务包与资源倾斜方案。',
    });
  }

  // 3. Core Mother-Insight anchor threading across Ch 4-7 and Ch 8-10
  if (coreAnchors.length >= 2 && empiricalSections.length > 0 && empiricalCoverageRatio < 0.35) {
    const firstEmp = empiricalSections[0];
    findings.push({
      code: 'mother_insight_empirical_drop',
      parityBenchmarkId: 'motherInsightEmpiricalDrop',
      level: 'warning',
      sectionId: firstEmp.id,
      sectionTitle: firstEmp.title,
      message: '摘要与绪论确立的核心议题关键词在实证分析章节复现率偏低，研究问题与统计检验脱节。',
      suggestion: '围绕绪论界定的核心研究构念组织描述统计、差异检验与回归解释，保持术语口径前后统一。',
    });
  }

  if (coreAnchors.length >= 2 && actionSections.length > 0 && actionCoverageRatio < 0.35) {
    const firstAct = actionSections[0];
    findings.push({
      code: 'mother_insight_action_drop',
      parityBenchmarkId: 'motherInsightActionDrop',
      level: 'warning',
      sectionId: firstAct.id,
      sectionTitle: firstAct.title,
      message: '对策建议章节未能紧扣摘要与绪论提出的核心痛点构念，存在泛化空谈倾向。',
      suggestion: '每条对策首句显式锚定前文实证检出的核心短板构念与显著性效应断点。',
    });
  }

  // 4. Four-element action closure check on non-trivial action chapters
  const nonHintActionLength = stripTemplateHints(actionCorpus).join('').length;
  const hasEvidenceAnchor = /(?:图\s*\d|表\s*\d|\[\[(?:图|表):|显著|断点|短板|痛点|OR|β|均值|占比)/iu.test(
    actionCorpus,
  );
  const hasActor = /(?:部门|科室|街道|社区|平台|企业|运营|专班|机构|中心|高校|协会|网格)/u.test(
    actionCorpus,
  );
  const hasMechanism = /(?:规程|流程|标准|机制|试点|补贴|改造|清单|通道|模块|方案|策略)/u.test(
    actionCorpus,
  );
  const hasQuantKpi = /(?:%|\d+\s*(?:天|日|月|周|小时|分钟|元|份)|阈值|红线|止损|指标|KPI|验收)/iu.test(
    actionCorpus,
  );
  const fourElementActionComplete =
    nonHintActionLength < 60 || (hasEvidenceAnchor && hasActor && hasMechanism && hasQuantKpi);

  if (nonHintActionLength >= 60 && !fourElementActionComplete) {
    const firstAct = actionSections[0];
    findings.push({
      code: 'four_element_action_incomplete',
      parityBenchmarkId: 'fourElementActionIncomplete',
      level: 'warning',
      sectionId: firstAct?.id ?? null,
      sectionTitle: firstAct?.title ?? '对策建议章节',
      message: '对策章节尚未完整齐备“实证断点—具名执行主体—具体工程规程—量化验收与止损红线”四要素闭环。',
      suggestion:
        '摒弃“加强监管、提升意识”空泛套话，为每条建议补齐图表证据出处、责任部门、操作载体与量化考核阈值。',
    });
  }

  let score = 100;
  score -= orphanNlpSectionIds.length * 30;
  if (!segmentActionConnected) score -= 30;
  for (const f of findings) {
    if (f.level === 'warning') score -= 12;
  }
  score = Math.max(0, Math.min(100, score));

  const status: AuditStatus = findings.some((f) => f.level === 'blocker')
    ? 'fail'
    : findings.length > 0
      ? 'warn'
      : 'pass';

  return {
    coreAnchors,
    empiricalMatchedAnchors,
    actionMatchedAnchors,
    empiricalCoverageRatio: Number(empiricalCoverageRatio.toFixed(3)),
    actionCoverageRatio: Number(actionCoverageRatio.toFixed(3)),
    discoveredSegments,
    matchedActionSegments,
    segmentActionConnected,
    orphanNlpSectionIds,
    fourElementActionComplete,
    score,
    status,
    findings,
  };
}

function buildSuspenseBridgeExample(sec: ReportSection): string {
  const nid = resolveSectionNodeId(sec);
  const title = sec.title;
  if (nid.startsWith('sample.') || /描述|现状|样本/u.test(title)) {
    return '单维频数与均值勾勒了样本整体轮廓，但表象分差究竟源于随机波动还是群体异质性分化，仍须引入非参数检验与交叉方差分析予以甄别。';
  }
  if (nid.startsWith('compare.') || nid.startsWith('demand.') || /差异|交叉|相关/u.test(title)) {
    return '双变量检验虽识别出显著组间梯度，但多维体验要素之间存在共变混杂；在控制人口学与总体评价基线后孰为核心净关联因子，亟待多元回归模型剥离净效应。';
  }
  if (nid.startsWith('drivers.') || /回归|模型|结构方程|机理/u.test(title)) {
    return '全样本回归斜率锚定了平均意义上的关键约束，然而均值掩盖了不同受众的偏好分化，下文进一步通过无监督聚类与外生变量交叉验证锁定核心受阻人群。';
  }
  if (nid.startsWith('segments.') || nid.startsWith('diagnosis.') || /聚类|分群|画像|诊断/u.test(title)) {
    return '实证诊断已锁定核心短板与重点受阻分群，唯有将统计显著断点逐一映射至具名责任主体、业务规程与量化止损红线，方能转化为可复测的落地行动。';
  }
  return '前文界定了现实张力与理论构念边界，下文依托多阶段分层抽样与四阶数据清洗体系，将抽象构念转化为可复算的微观实证证据。';
}

export function auditChapterSuspenseBridges(
  content: EditorContent,
): ChapterSuspenseBridgeResult {
  const chapters = content.report.filter((s) => {
    const nid = resolveSectionNodeId(s);
    return (
      nid !== 'abstract' &&
      s.id !== 's-abstract' &&
      !NON_BODY_TITLE_RE.test(s.title.trim()) &&
      !APPENDIX_SECTION_RE.test(s.id) &&
      !APPENDIX_SECTION_RE.test(s.title)
    );
  });

  const roboticBridges: RoboticBridgeHit[] = [];
  let suspenseBridgeCount = 0;

  for (const sec of chapters) {
    const lines = stripTemplateHints(stripInlineBold(sectionProseText(sec)));
    if (lines.length === 0) continue;
    const joined = lines.join('\n');

    if (SUSPENSE_BRIDGE_CUE_RE.test(joined)) {
      suspenseBridgeCount += 1;
    }

    const headText = lines.slice(0, 2).join(' ');
    const openMatch = headText.match(ROBOTIC_OPENING_BRIDGE_RE);
    if (openMatch) {
      roboticBridges.push({
        sectionId: sec.id,
        sectionTitle: sec.title,
        position: 'opening',
        matchedExcerpt: openMatch[0].trim().slice(0, 72),
        suspenseRewriteExample: buildSuspenseBridgeExample(sec),
      });
    }

    const tailText = lines.slice(-2).join(' ');
    const closeMatch = tailText.match(ROBOTIC_CLOSING_BRIDGE_RE);
    if (closeMatch && (!openMatch || closeMatch[0].trim() !== openMatch[0].trim())) {
      roboticBridges.push({
        sectionId: sec.id,
        sectionTitle: sec.title,
        position: 'closing',
        matchedExcerpt: closeMatch[0].trim().slice(0, 72),
        suspenseRewriteExample: buildSuspenseBridgeExample(sec),
      });
    }
  }

  const roboticBridgeCount = roboticBridges.length;
  const status: AuditStatus =
    roboticBridgeCount >= 2 ? 'fail' : roboticBridgeCount === 1 ? 'warn' : 'pass';
  const score = Math.max(0, 100 - roboticBridgeCount * 25);

  const summaryMessage =
    roboticBridgeCount === 0
      ? `全篇 ${chapters.length} 个正文章节未检出机械报幕过渡（检出 ${suspenseBridgeCount} 处统计局限悬念衔接）。`
      : `检出 ${roboticBridgeCount} 处“本章分析了…下一章将…”机械报幕式过渡，建议改为“上章方法解释边界 + 下章引入新模型必要性”的统计悬念桥。`;

  return {
    parityBenchmarkId: 'roboticChapterBridge',
    inspectedSections: chapters.length,
    roboticBridgeCount,
    suspenseBridgeCount,
    roboticBridges,
    score,
    status,
    summaryMessage,
  };
}

export function auditProseAndMotherInsight(
  content: EditorContent,
): ProseMotherInsightSuiteResult {
  const abstractMeter = auditAbstractGoldZone(content);
  const motherInsight = auditMotherInsightThreading(content);
  const chapterBridges = auditChapterSuspenseBridges(content);

  const jumpItems: ProseMotherInsightJumpItem[] = [];

  for (const issue of abstractMeter.issues) {
    jumpItems.push({
      id: `abs-${issue.code}`,
      sectionId: abstractMeter.sectionId,
      sectionTitle: abstractMeter.sectionTitle,
      level: issue.level,
      category: '单页摘要',
      message: issue.message,
      suggestion: issue.suggestion,
    });
  }

  for (const finding of motherInsight.findings) {
    jumpItems.push({
      id: `mi-${finding.code}-${finding.sectionId ?? 'global'}`,
      sectionId: finding.sectionId,
      sectionTitle: finding.sectionTitle,
      level: finding.level,
      category: '母洞察贯通',
      message: finding.message,
      suggestion: finding.suggestion,
    });
  }

  for (const hit of chapterBridges.roboticBridges) {
    jumpItems.push({
      id: `br-${hit.sectionId}-${hit.position}`,
      sectionId: hit.sectionId,
      sectionTitle: hit.sectionTitle,
      level: chapterBridges.roboticBridgeCount >= 2 ? 'blocker' : 'warning',
      category: '章间过渡桥',
      message: `${hit.position === 'opening' ? '章首' : '章末'}机械报幕：“${hit.matchedExcerpt}”`,
      suggestion: `改为统计悬念衔接示范：${hit.suspenseRewriteExample}`,
    });
  }

  const overallScore = Math.round(
    abstractMeter.score * 0.4 + motherInsight.score * 0.35 + chapterBridges.score * 0.25,
  );
  const status: AuditStatus =
    abstractMeter.status === 'fail' ||
    motherInsight.status === 'fail' ||
    chapterBridges.status === 'fail'
      ? 'fail'
      : jumpItems.length > 0
        ? 'warn'
        : 'pass';

  return {
    engine: PROSE_MOTHER_INSIGHT_ENGINE,
    overallScore,
    status,
    abstractMeter,
    motherInsight,
    chapterBridges,
    jumpItems,
  };
}
