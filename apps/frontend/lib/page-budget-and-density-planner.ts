/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * Main-Volume 65-Page Chapter Allocation & Exhibit Breathing Density Actuarial Engine
 * (`PageBudgetPlanner/v1`).
 *
 * Calibrated to official A4 layout geometry (`210 × 297 mm`, `宋体 12pt`, `1.25x` line spacing):
 *  - Evaluates exact main-volume page consumption (`<= 65` pages, safety margin `>= 2` pages)
 *  - Audits six structural pillars against National First-Prize golden allocation bands
 *    (`intro_and_literature <= 16%`, `empirical_and_diagnosis >= 42%`)
 *  - Audits per-section visual-prose breathing density (catching `>= 3` consecutive bare tables
 *    without narrative interpretation and `>= 2,800`-char pure-text walls without exhibits)
 */

import {
  EDITOR_LIMITS,
  sectionProseText,
  type EditorContent,
  type ReportSection,
} from './editor-model.ts';
import { sanitizeExecutiveBriefText } from './executive-policy-brief.ts';
import { stripInlineBold } from './inline-emphasis.ts';
import { MAIN_PAGE_LIMIT } from './paper-layout.ts';
import type { Questionnaire } from './questionnaire.ts';
import { referenceNumbers } from './references.ts';
import { reportPart } from './report-format.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const PAGE_BUDGET_PLANNER_SCHEMA = 'PageBudgetPlanner/v1' as const;
export const PAGE_BUDGET_PLANNER_EDITION = '第十七届' as const;
export const PAGE_BUDGET_MAIN_LIMIT = MAIN_PAGE_LIMIT;
export const PAGE_BUDGET_MIN_SAFETY_MARGIN = 2 as const;
export const PAGE_BUDGET_EMPIRICAL_MIN_PCT = 42 as const;
export const PAGE_BUDGET_INTRO_MAX_PCT = 16 as const;
export const PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT = 2800 as const;
export const PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT = 3 as const;

export const PAGE_BUDGET_PLANNER_FILENAME =
  '09_正本65页篇幅配比与图表密度精算单.md' as const;
export const PAGE_BUDGET_APPENDIX_SECTION_ID =
  'appendix-page-budget-density' as const;
export const PAGE_BUDGET_PLANNER_APPENDIX_SECTION_ID = PAGE_BUDGET_APPENDIX_SECTION_ID;
export const PAGE_BUDGET_APPENDIX_TITLE =
  '附录 正本篇幅配比与图表密度核验台账' as const;
export const PAGE_BUDGET_PLANNER_APPENDIX_TITLE = PAGE_BUDGET_APPENDIX_TITLE;

export const PAGE_BUDGET_PILLAR_IDS = [
  'front_and_abstract',
  'intro_and_literature',
  'design_and_sampling',
  'qc_and_measurement',
  'empirical_and_diagnosis',
  'action_and_conclusion',
] as const;

export type PageBudgetPillarId = (typeof PAGE_BUDGET_PILLAR_IDS)[number];

export const PAGE_BUDGET_PILLAR_LABELS: Record<PageBudgetPillarId, string> = {
  front_and_abstract: '前置封面目录、摘要与参考文献',
  intro_and_literature: '绪论背景与文献综述',
  design_and_sampling: '调查方案设计与抽样实施',
  qc_and_measurement: '数据清洗质控与信效度检验',
  empirical_and_diagnosis: '实证建模、异质性分群与问题诊断',
  action_and_conclusion: '四要素对策矩阵、试点评估与研究结论',
};

export const PAGE_BUDGET_GOLDEN_RANGES: Record<
  PageBudgetPillarId,
  { minPct: number; maxPct: number; targetText: string }
> = {
  front_and_abstract: { minPct: 4, maxPct: 18, targetText: '4%–18%（约 3–8 页）' },
  intro_and_literature: { minPct: 4, maxPct: 16, targetText: '<= 16%（精炼切题不堆砌背景）' },
  design_and_sampling: { minPct: 5, maxPct: 18, targetText: '5%–18%（抽样框与分配清晰）' },
  qc_and_measurement: { minPct: 6, maxPct: 22, targetText: '6%–22%（四阶清洗与效度扎实）' },
  empirical_and_diagnosis: {
    minPct: 42,
    maxPct: 72,
    targetText: '>= 42%（国一核心实证黄金重心）',
  },
  action_and_conclusion: { minPct: 6, maxPct: 24, targetText: '6%–24%（四要素对策闭环）' },
};

export const PAGE_BUDGET_TABLE_HEADERS = [
  '正本六大结构板块',
  '归属章节数',
  '折算页数',
  '实际占比',
  '国一黄金配比基准',
  '配比状态',
] as const;

export type PageBudgetPillarSummary = {
  id: PageBudgetPillarId;
  index: number;
  label: string;
  sectionCount: number;
  visibleChars: number;
  tableCount: number;
  chartCount: number;
  formulaCount: number;
  estimatedPages: number;
  sharePct: number;
  goldenRangeText: string;
  minRecommendedPct: number;
  maxRecommendedPct: number;
  status: 'optimal' | 'over_weight' | 'under_weight' | 'not_applicable';
  statusLabel: string;
  advice: string;
};

export type SectionDensityWarningKind =
  | 'consecutive_bare_tables'
  | 'pure_text_wall';

export type SectionDensityDiagnostic = {
  sectionId: string;
  sectionTitle: string;
  pillarId: PageBudgetPillarId;
  visibleChars: number;
  narrativeChars: number;
  tableCount: number;
  chartCount: number;
  formulaCount: number;
  maxConsecutiveTables: number;
  estimatedPages: number;
  warningKind: SectionDensityWarningKind | null;
  passed: boolean;
  detail: string;
  remediation: string;
};

export type PageBudgetWarningItem = {
  code:
    | 'main_page_limit_exceeded'
    | 'safety_margin_tight'
    | 'intro_front_heavy'
    | 'empirical_core_starved'
    | 'consecutive_bare_tables'
    | 'pure_text_wall';
  severity: 'error' | 'warning';
  location: string;
  detail: string;
  remediation: string;
};

export type PageBudgetAndDensityPlan = {
  schema: typeof PAGE_BUDGET_PLANNER_SCHEMA;
  edition: typeof PAGE_BUDGET_PLANNER_EDITION;
  reportTitle: string;
  plannerFileName: typeof PAGE_BUDGET_PLANNER_FILENAME;
  passed: boolean;
  budgetPassed: boolean;
  withinPageLimit: boolean;
  hasSafetyMargin: boolean;
  allocationBalanced: boolean;
  densityBalanced: boolean;
  allocationEvaluated: boolean;
  mainPageLimit: number;
  minSafetyMarginPages: number;
  mainEstimatedPages: number;
  appendixEstimatedPages: number;
  safetyMarginPages: number;
  utilizationPct: number;
  empiricalCoreSharePct: number;
  introSharePct: number;
  totalMainChars: number;
  totalMainTables: number;
  totalMainCharts: number;
  totalMainFormulas: number;
  consecutiveBareTableSectionCount: number;
  consecutiveBareTableSections: string[];
  pureTextWallSectionCount: number;
  pureTextWallSections: string[];
  pillars: PageBudgetPillarSummary[];
  sectionDiagnostics: SectionDensityDiagnostic[];
  warnings: PageBudgetWarningItem[];
  statusLabel: string;
  summaryText: string;
  headline: string;
  tableHeaders: readonly string[];
  booktabsMarkdown: string;
  markdown: string;
  appendixSection: ReportSection;
};

export type BuildPageBudgetOptions = {
  questionnaire?: Questionnaire | null;
  mainPageLimit?: number;
  identityTerms?: readonly string[];
  sanitizeBlindLeaks?: boolean;
};

const JARGON_LLM_RE = /\u5927\u6a21\u578b/gu;
const JARGON_PROMPT_CN_RE = /\u63d0\u793a\u8bcd/gu;
const JARGON_PROMPT_EN_RE = /\bP[r]ompts?\b/giu;
const JARGON_SANDBOX_RE = /\u6c99\u76d2/gu;
const JARGON_OPERATOR_RE = /\u7b97\u5b50/gu;
const JARGON_FALLBACK_RE = /\u515c\u5e95/gu;

function cleanBudgetProse(raw: string): string {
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

function isMajorChapterHeading(title: string): boolean {
  const t = title.trim();
  return /^(?:第[一二三四五六七八九十\d]+章|[一二三四五六七八九十]{1,3}、|\d{1,2}[.、．]\s*[^\d])/u.test(
    t,
  );
}

function inferExplicitPillar(title: string): PageBudgetPillarId | null {
  const part = reportPart(title);
  if (part === 'abstract' || part === 'references') {
    return 'front_and_abstract';
  }
  const t = title.trim();
  if (/对策|建议|措施|治理方案|方案设计|可行性|结论|总结|研究局限|未来展望|政策启示/u.test(t)) {
    return 'action_and_conclusion';
  }
  if (
    /预调查|数据清洗|数据处理|数据检验|信度|效度|共同方法偏差|质量检验|同源偏差/u.test(t) &&
    !/回归|聚类|分群|影响因素/u.test(t)
  ) {
    return 'qc_and_measurement';
  }
  if (
    /调查方案|抽样设计|抽样方案|调查目的|调查对象|调查单位|问卷结构|问卷设计|调查方法|任务安排|质量控制|实施流程/u.test(
      t,
    )
  ) {
    return 'design_and_sampling';
  }
  if (
    /实证|样本特征|描述性|差异检验|相关分析|群体差异|关联分析|影响因素|回归|结构方程|中介|调节|断点回归|倾向得分|熵平衡|合成控制|聚类|人群细分|分群|画像|满意度|绩效评价|问题诊断|现存问题|IPA|KANO/iu.test(
      t,
    )
  ) {
    return 'empirical_and_diagnosis';
  }
  if (/绪论|引言|前言|研究背景|现实背景|研究意义|文献综述|国内外研究|研究思路|技术路线|研究创新/u.test(t)) {
    return 'intro_and_literature';
  }
  return null;
}

function measureSectionMetrics(sec: ReportSection): {
  visibleChars: number;
  narrativeChars: number;
  tableCount: number;
  chartCount: number;
  formulaCount: number;
  maxConsecutiveTables: number;
} {
  const fullProse = sectionProseText(sec)
    .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
    .replace(/\*\*([^*]+)\*\*/gu, '$1');
  const visibleChars = fullProse.replace(/\s+/gu, '').length;

  const blocks = sec.blocks ?? [];
  const blockTables = blocks.filter(b => b.kind === 'table').length;
  const blockCharts = blocks.filter(b => b.kind === 'chart').length;
  const blockFormulas = blocks.filter(b => b.kind === 'formula').length;

  // Also detect inline Markdown tables (`| col | col |\n| --- | --- |`) and display math (`$$...$$`) in `sec.body`
  const bodyRaw = sec.body ?? '';
  const mdTableMatches = [
    ...bodyRaw.matchAll(/(?:^[ \t]*\|[^\n]+\|[ \t]*\r?\n){2,}/gmu),
  ];
  const inlineMathBlocks = [...bodyRaw.matchAll(/\$\$[\s\S]+?\$\$/gu)].length;

  const bodyWithoutMdTables = bodyRaw
    .replace(/(?:^[ \t]*\|[^\n]+\|[ \t]*\r?\n){2,}/gmu, '\n')
    .replace(/\$\$[\s\S]+?\$\$/gu, ' ')
    .replace(/\[\[(?:引|图|表|式):[^\]]+\]\]/gu, '')
    .replace(/\s+/gu, '');

  const paragraphBlockChars = blocks
    .filter(b => b.kind === 'paragraph')
    .map(b => (b.text ?? '').replace(/\s+/gu, ''))
    .join('').length;

  const narrativeChars = bodyWithoutMdTables.length + paragraphBlockChars;
  const tableCount = blockTables + mdTableMatches.length;
  const chartCount = blockCharts;
  const formulaCount = blockFormulas + inlineMathBlocks;

  // Count max consecutive bare tables in `blocks` without narrative paragraph (`>= 12` chars) in between
  let maxBlockStreak = 0;
  let curBlockStreak = 0;
  for (const blk of blocks) {
    if (blk.kind === 'table') {
      curBlockStreak += 1;
      if (curBlockStreak > maxBlockStreak) maxBlockStreak = curBlockStreak;
    } else if (blk.kind === 'paragraph' && (blk.text ?? '').replace(/\s+/gu, '').length >= 12) {
      curBlockStreak = 0;
    } else if (blk.kind === 'chart') {
      curBlockStreak = 0;
    }
  }

  // Also count consecutive Markdown tables in `sec.body` with `< 15` CJK/prose chars between them
  let maxMdStreak = 0;
  if (mdTableMatches.length >= 2) {
    let curMdStreak = 1;
    maxMdStreak = 1;
    for (let i = 1; i < mdTableMatches.length; i += 1) {
      const prevEnd = (mdTableMatches[i - 1].index ?? 0) + mdTableMatches[i - 1][0].length;
      const curStart = mdTableMatches[i].index ?? 0;
      const between = bodyRaw
        .slice(prevEnd, curStart)
        .replace(/[#*\->`\s]/gu, '');
      if (between.length < 15) {
        curMdStreak += 1;
        if (curMdStreak > maxMdStreak) maxMdStreak = curMdStreak;
      } else {
        curMdStreak = 1;
      }
    }
  }

  const maxConsecutiveTables = Math.max(maxBlockStreak, maxMdStreak);

  return {
    visibleChars,
    narrativeChars,
    tableCount,
    chartCount,
    formulaCount,
    maxConsecutiveTables,
  };
}

function resolveOptions(
  questionnaireOrOptions?: Questionnaire | BuildPageBudgetOptions | null,
  explicitOptions: BuildPageBudgetOptions = {},
): { questionnaire: Questionnaire | null | undefined; options: BuildPageBudgetOptions } {
  if (!questionnaireOrOptions) {
    return { questionnaire: explicitOptions.questionnaire ?? null, options: explicitOptions };
  }
  if (
    typeof questionnaireOrOptions === 'object' &&
    !Array.isArray((questionnaireOrOptions as Questionnaire).questions) &&
    ('questionnaire' in questionnaireOrOptions ||
      'mainPageLimit' in questionnaireOrOptions ||
      'identityTerms' in questionnaireOrOptions ||
      'sanitizeBlindLeaks' in questionnaireOrOptions)
  ) {
    const merged = { ...(questionnaireOrOptions as BuildPageBudgetOptions), ...explicitOptions };
    return { questionnaire: merged.questionnaire ?? null, options: merged };
  }
  return {
    questionnaire: questionnaireOrOptions as Questionnaire,
    options: explicitOptions,
  };
}

export function formatPageBudgetPlannerMarkdown(params: {
  reportTitle: string;
  edition: string;
  passed: boolean;
  mainEstimatedPages: number;
  appendixEstimatedPages: number;
  mainPageLimit: number;
  safetyMarginPages: number;
  empiricalCoreSharePct: number;
  introSharePct: number;
  pillars: readonly PageBudgetPillarSummary[];
  warnings: readonly PageBudgetWarningItem[];
}): string {
  const {
    reportTitle,
    edition,
    passed,
    mainEstimatedPages,
    appendixEstimatedPages,
    mainPageLimit,
    safetyMarginPages,
    empiricalCoreSharePct,
    introSharePct,
    pillars,
    warnings,
  } = params;

  const lines: string[] = [
    `# ${reportTitle} — 正本 ${mainPageLimit} 页篇幅配比与图表密度精算单`,
    '',
    `- 适用规范：全国大学生市场调查与分析大赛（${edition}）A4 版心（宋体小四号 12pt、1.25 倍行距）正本不超过 ${mainPageLimit} 页硬性红线`,
    `- 正本折算水位：预估 ${mainEstimatedPages} / ${mainPageLimit} 页（安全余量 ${safetyMarginPages >= 0 ? `+${safetyMarginPages}` : safetyMarginPages} 页；独立附录卷另册约 ${appendixEstimatedPages} 页，零占用正本预算）`,
    `- 核心重心核验：实证建模与问题诊断占比 ${empiricalCoreSharePct.toFixed(1)}%（国一基准 >= ${PAGE_BUDGET_EMPIRICAL_MIN_PCT}%），绪论与文献占比 ${introSharePct.toFixed(1)}%（国一上限 <= ${PAGE_BUDGET_INTRO_MAX_PCT}%）`,
    `- 综合精算结论：${
      passed
        ? '正本页数安全余量充沛、六大板块呈国一纺锤形黄金配比、各节图文表交替呼吸均衡'
        : `检出篇幅配比或图文密度待调优项 ${warnings.length} 处，请按下方精算建议微调`
    }`,
    '',
    '## 一、正本六大板块篇幅配比精算三线表',
    '',
    `| ${PAGE_BUDGET_TABLE_HEADERS.join(' | ')} |`,
    '| --- | --- | --- | --- | --- | --- |',
    ...pillars.map(
      p =>
        `| ${String(p.index).padStart(2, '0')} ${p.label} | ${p.sectionCount} 节 | ${p.estimatedPages.toFixed(1)} 页 | ${p.sharePct.toFixed(1)}% | ${p.goldenRangeText} | ${p.statusLabel} |`,
    ),
    '',
  ];

  if (warnings.length > 0) {
    lines.push('## 二、篇幅超限、结构失衡与图表呼吸密度调优清单');
    lines.push('');
    warnings.forEach((w, idx) => {
      lines.push(
        `${idx + 1}. **${w.location}**（${w.severity === 'error' ? '红线阻断' : '结构预警'}）：${w.detail}；调优建议：${w.remediation}`,
      );
    });
    lines.push('');
  }

  lines.push('## 三、国赛一等奖正本版心与图文呼吸排版准则');
  lines.push('');
  lines.push(
    `- 版心折算口径：按正本每页约 1,050 个可见中文字符、三线表与统计图每项折算 0.32 页、独立编号公式每项折算 0.10 页、封面与目录固定 2 页联合精算，建议定稿预留至少 ${PAGE_BUDGET_MIN_SAFETY_MARGIN} 页排版浮动安全余量。`,
  );
  lines.push(
    '- 图文交替准则：遵循“先引出问题与指标、再呈现三线表或统计图、紧跟定量解读与业务含义”三段式编排，杜绝连续三张及以上无解读裸表堆砌或数千字纯文字无图表疲劳阅读。',
  );
  lines.push('');

  return lines.join('\n');
}

/**
 * Primary deterministic builder for `PageBudgetPlanner/v1`.
 */
export function buildPageBudgetAndDensityPlan(
  input?: EditorContent | string | null,
  questionnaireOrOptions?: Questionnaire | BuildPageBudgetOptions | null,
  explicitOptions: BuildPageBudgetOptions = {},
): PageBudgetAndDensityPlan {
  const { options } = resolveOptions(questionnaireOrOptions, explicitOptions);
  const pageLimit = options.mainPageLimit ?? PAGE_BUDGET_MAIN_LIMIT;
  const customTerms = options.identityTerms ?? [];
  const shouldSanitize = options.sanitizeBlindLeaks !== false;

  const sections: ReportSection[] =
    typeof input === 'string'
      ? input.trim().length > 0
        ? [{ id: 'sec-inline-1', title: '一、正文待检草稿', body: input, source: '' }]
        : []
      : input && typeof input === 'object'
        ? (input.report ?? [])
        : [];

  const citedCount =
    input && typeof input === 'object' ? referenceNumbers(input).order.length : 0;

  const mainSections = sections.filter(s => reportPart(s.title) !== 'appendix');
  const appendixSections = sections.filter(s => reportPart(s.title) === 'appendix');

  // Stateful pillar assignment across main sections
  let currentMajorPillar: PageBudgetPillarId = 'intro_and_literature';
  const assignedMain: { sec: ReportSection; pillar: PageBudgetPillarId }[] = [];

  for (const sec of mainSections) {
    const explicit = inferExplicitPillar(sec.title);
    if (isMajorChapterHeading(sec.title)) {
      if (explicit && explicit !== 'front_and_abstract') {
        currentMajorPillar = explicit;
      }
      assignedMain.push({ sec, pillar: explicit ?? currentMajorPillar });
    } else if (explicit === 'front_and_abstract') {
      assignedMain.push({ sec, pillar: 'front_and_abstract' });
    } else {
      assignedMain.push({ sec, pillar: explicit ?? currentMajorPillar });
    }
  }

  // Accumulate pillar stats and per-section diagnostics
  const pillarAcc = new Map<
    PageBudgetPillarId,
    {
      sectionCount: number;
      visibleChars: number;
      tableCount: number;
      chartCount: number;
      formulaCount: number;
      rawPages: number;
    }
  >();
  for (const pid of PAGE_BUDGET_PILLAR_IDS) {
    pillarAcc.set(pid, {
      sectionCount: 0,
      visibleChars: 0,
      tableCount: 0,
      chartCount: 0,
      formulaCount: 0,
      rawPages: 0,
    });
  }

  let hasAbstract = false;
  let abstractChars = 0;
  let bodyChars = 0;
  let refSectionChars = 0;
  let totalMainTables = 0;
  let totalMainCharts = 0;
  let totalMainFormulas = 0;
  let bodySectionCount = 0;

  const sectionDiagnostics: SectionDensityDiagnostic[] = [];
  const warnings: PageBudgetWarningItem[] = [];

  for (const { sec, pillar } of assignedMain) {
    const part = reportPart(sec.title);
    const m = measureSectionMetrics(sec);
    const exhibitCount = m.tableCount + m.chartCount;
    const secPages =
      part === 'abstract'
        ? Math.max(1, Math.ceil(m.visibleChars / 1050))
        : m.visibleChars / 1050 + exhibitCount * 0.32 + m.formulaCount * 0.1;

    totalMainTables += m.tableCount;
    totalMainCharts += m.chartCount;
    totalMainFormulas += m.formulaCount;

    if (part === 'abstract') {
      hasAbstract = true;
      abstractChars += m.visibleChars;
    } else {
      if (part === 'references') refSectionChars += m.visibleChars;
      else bodySectionCount += 1;
      bodyChars += m.visibleChars;
    }

    const bucket = pillarAcc.get(pillar)!;
    bucket.sectionCount += 1;
    bucket.visibleChars += m.visibleChars;
    bucket.tableCount += m.tableCount;
    bucket.chartCount += m.chartCount;
    bucket.formulaCount += m.formulaCount;
    bucket.rawPages += secPages;

    // Density checks on body sections
    const cleanTitle = cleanBudgetProse(sec.title || '未命名章节');
    let warningKind: SectionDensityWarningKind | null = null;
    let detail = '图文表节奏均衡';
    let remediation = '保持“先引出指标、再排图表、后写定量解读”节奏。';

    const hasTableStacking =
      part === 'body' &&
      (m.maxConsecutiveTables >= PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT ||
        (m.tableCount >= PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT && m.narrativeChars < 45));

    const hasTextWall =
      part === 'body' &&
      m.visibleChars >= PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT &&
      m.tableCount === 0 &&
      m.chartCount === 0 &&
      m.formulaCount === 0;

    if (hasTableStacking) {
      warningKind = 'consecutive_bare_tables';
      detail = `单节连续排布 ${Math.max(m.maxConsecutiveTables, m.tableCount)} 张统计表而缺乏过渡解读文字（“堆表无述”）`;
      remediation =
        '在相邻三线表之间增补至少 1 段定量解读（交代核心效应量、组间差异与业务含义），或将次要明细表移入独立附录卷。';
      warnings.push({
        code: 'consecutive_bare_tables',
        severity: 'error',
        location: `章节“${cleanTitle}”`,
        detail,
        remediation,
      });
    } else if (hasTextWall) {
      warningKind = 'pure_text_wall';
      detail = `单节连续纯文字达 ${m.visibleChars} 字（约 ${(m.visibleChars / 1050).toFixed(1)} 页）且无任何三线表、统计图或公式支撑`;
      remediation =
        '提炼关键对比结构转为标准三线表、技术路线图或实证可视化图，增强版面视觉锚点与可扫读性。';
      warnings.push({
        code: 'pure_text_wall',
        severity: 'warning',
        location: `章节“${cleanTitle}”`,
        detail,
        remediation,
      });
    }

    sectionDiagnostics.push({
      sectionId: sec.id,
      sectionTitle: cleanTitle,
      pillarId: pillar,
      visibleChars: m.visibleChars,
      narrativeChars: m.narrativeChars,
      tableCount: m.tableCount,
      chartCount: m.chartCount,
      formulaCount: m.formulaCount,
      maxConsecutiveTables: m.maxConsecutiveTables,
      estimatedPages: Number(secPages.toFixed(2)),
      warningKind,
      passed: warningKind === null,
      detail,
      remediation,
    });
  }

  // Add Cover + TOC (2 pages) and uncited structured references to `front_and_abstract`
  const frontBucket = pillarAcc.get('front_and_abstract')!;
  if (mainSections.length > 0) {
    frontBucket.rawPages += 2;
  }
  if (refSectionChars === 0 && citedCount > 0) {
    const refChars = citedCount * 58;
    bodyChars += refChars;
    frontBucket.visibleChars += refChars;
    frontBucket.rawPages += refChars / 1050;
  }

  const totalMainChars = abstractChars + bodyChars;
  const totalMainExhibits = totalMainTables + totalMainCharts;

  const mainEstimatedPages =
    mainSections.length === 0
      ? 0
      : totalMainChars === 0 && totalMainExhibits === 0 && totalMainFormulas === 0
        ? 1
        : Math.max(
            1,
            Math.ceil(
              2 +
                (hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0) +
                bodyChars / 1050 +
                totalMainExhibits * 0.32 +
                totalMainFormulas * 0.1,
            ),
          );

  // Estimate standalone appendix volume pages
  let appChars = 0;
  let appExhibits = 0;
  let appFormulas = 0;
  for (const aSec of appendixSections) {
    const m = measureSectionMetrics(aSec);
    appChars += m.visibleChars;
    appExhibits += m.tableCount + m.chartCount;
    appFormulas += m.formulaCount;
  }
  const appendixEstimatedPages =
    appendixSections.length === 0
      ? 0
      : Math.max(1, Math.ceil(2 + appChars / 1050 + appExhibits * 0.32 + appFormulas * 0.1));

  const safetyMarginPages = pageLimit - mainEstimatedPages;
  const utilizationPct =
    pageLimit > 0 ? Number(((mainEstimatedPages / pageLimit) * 100).toFixed(1)) : 0;

  const withinPageLimit = mainEstimatedPages <= pageLimit;
  const hasSafetyMargin = safetyMarginPages >= PAGE_BUDGET_MIN_SAFETY_MARGIN;

  if (!withinPageLimit) {
    warnings.unshift({
      code: 'main_page_limit_exceeded',
      severity: 'error',
      location: '正本总页数红线',
      detail: `正本预估达 ${mainEstimatedPages} 页，超出第十七届 ${pageLimit} 页硬性上限 ${mainEstimatedPages - pageLimit} 页`,
      remediation:
        '将原始调查问卷、变量编码簿、清洗明细表与补充稳健性检验剥离至《独立附录与可复现材料卷》。',
    });
  } else if (!hasSafetyMargin && mainEstimatedPages > 0) {
    warnings.unshift({
      code: 'safety_margin_tight',
      severity: 'warning',
      location: '正本排版安全余量',
      detail: `正本预估 ${mainEstimatedPages} / ${pageLimit} 页，仅剩 ${safetyMarginPages} 页余量（低于推荐 ${PAGE_BUDGET_MIN_SAFETY_MARGIN} 页安全缓冲）`,
      remediation: '适度精简绪论背景段或将次要交叉列联表迁入独立附录卷，避免导出换页微调越界。',
    });
  }

  const rawTotalPillarPages = [...pillarAcc.values()].reduce((acc, b) => acc + b.rawPages, 0);
  const allocationEvaluated = bodySectionCount >= 2 && totalMainChars >= 3200;

  const pillars: PageBudgetPillarSummary[] = PAGE_BUDGET_PILLAR_IDS.map((pid, idx) => {
    const b = pillarAcc.get(pid)!;
    const sharePct =
      rawTotalPillarPages > 0
        ? Number(((b.rawPages / rawTotalPillarPages) * 100).toFixed(1))
        : 0;
    const scaledPages =
      rawTotalPillarPages > 0
        ? Number(((b.rawPages / rawTotalPillarPages) * mainEstimatedPages).toFixed(1))
        : 0;
    const golden = PAGE_BUDGET_GOLDEN_RANGES[pid];

    let status: PageBudgetPillarSummary['status'] = 'optimal';
    let statusLabel = '黄金区间';
    let advice = '篇幅占比符合国赛一等奖标准节奏。';

    if (!allocationEvaluated) {
      status = 'not_applicable';
      statusLabel = '待成稿精算';
      advice = '当前为精简草稿或单节片段，待正本多章扩充后自动激活六大板块配比核验。';
    } else if (pid === 'intro_and_literature' && sharePct > PAGE_BUDGET_INTRO_MAX_PCT) {
      status = 'over_weight';
      statusLabel = '头重脚轻预警';
      advice = `绪论与文献占比 ${sharePct.toFixed(1)}% 超出 ${PAGE_BUDGET_INTRO_MAX_PCT}% 上限，建议压缩泛泛行业套话，快速切入抽样与实证核心。`;
    } else if (pid === 'empirical_and_diagnosis' && sharePct < PAGE_BUDGET_EMPIRICAL_MIN_PCT) {
      status = 'under_weight';
      statusLabel = '核心实证偏薄';
      advice = `实证建模与分群诊断占比 ${sharePct.toFixed(1)}% 低于 ${PAGE_BUDGET_EMPIRICAL_MIN_PCT}% 基准，建议充实多模型机制检验、异质性画像与诊断深度。`;
    } else if (sharePct > golden.maxPct + 6) {
      status = 'over_weight';
      statusLabel = '占比偏高';
      advice = `该板块占比 ${sharePct.toFixed(1)}% 略高于推荐带（${golden.targetText}），可将流程性细目移入独立附录卷。`;
    }

    return {
      id: pid,
      index: idx + 1,
      label: PAGE_BUDGET_PILLAR_LABELS[pid],
      sectionCount: b.sectionCount,
      visibleChars: b.visibleChars,
      tableCount: b.tableCount,
      chartCount: b.chartCount,
      formulaCount: b.formulaCount,
      estimatedPages: scaledPages,
      sharePct,
      goldenRangeText: golden.targetText,
      minRecommendedPct: golden.minPct,
      maxRecommendedPct: golden.maxPct,
      status,
      statusLabel,
      advice,
    };
  });

  const introSharePct = pillars.find(p => p.id === 'intro_and_literature')?.sharePct ?? 0;
  const empiricalCoreSharePct =
    pillars.find(p => p.id === 'empirical_and_diagnosis')?.sharePct ?? 0;

  let allocationBalanced = true;
  if (allocationEvaluated) {
    if (introSharePct > PAGE_BUDGET_INTRO_MAX_PCT) {
      allocationBalanced = false;
      warnings.push({
        code: 'intro_front_heavy',
        severity: 'error',
        location: '正本绪论与文献板块',
        detail: `绪论与文献篇幅占比达 ${introSharePct.toFixed(1)}%（超出国一 <= ${PAGE_BUDGET_INTRO_MAX_PCT}% 上限），存在“头重脚轻”扣分风险`,
        remediation:
          '将宏观背景与文献述评控制在全文 16% 以内，把版面重心让位于实证建模、异质性分群与四要素对策。',
      });
    }
    if (empiricalCoreSharePct < PAGE_BUDGET_EMPIRICAL_MIN_PCT) {
      allocationBalanced = false;
      warnings.push({
        code: 'empirical_core_starved',
        severity: 'error',
        location: '正本实证建模与分群诊断板块',
        detail: `核心实证与问题诊断篇幅占比仅 ${empiricalCoreSharePct.toFixed(1)}%（低于国一 >= ${PAGE_BUDGET_EMPIRICAL_MIN_PCT}% 黄金重心）`,
        remediation:
          '扩充描述探索、参数/非参数检验、多元回归机制、聚类画像及重要度绩效诊断的图文实证厚度。',
      });
    }
  }

  const consecutiveBareTableSections = sectionDiagnostics
    .filter(d => d.warningKind === 'consecutive_bare_tables')
    .map(d => d.sectionTitle);
  const pureTextWallSections = sectionDiagnostics
    .filter(d => d.warningKind === 'pure_text_wall')
    .map(d => d.sectionTitle);

  const densityBalanced =
    consecutiveBareTableSections.length === 0 && pureTextWallSections.length === 0;
  const passed = withinPageLimit && hasSafetyMargin && allocationBalanced && densityBalanced;

  const rawTitle =
    input && typeof input === 'object' && input.title
      ? cleanBudgetProse(input.title)
      : '参赛市场调查与统计分析报告';
  const safeTitle = shouldSanitize
    ? sanitizeExecutiveBriefText(rawTitle, customTerms).text
    : rawTitle;

  const booktabsMarkdown = [
    `| ${PAGE_BUDGET_TABLE_HEADERS.join(' | ')} |`,
    '| --- | --- | --- | --- | --- | --- |',
    ...pillars.map(
      p =>
        `| ${String(p.index).padStart(2, '0')} ${p.label} | ${p.sectionCount} 节 | ${p.estimatedPages.toFixed(1)} 页 | ${p.sharePct.toFixed(1)}% | ${p.goldenRangeText} | ${p.statusLabel} |`,
    ),
  ].join('\n');

  const rawMarkdown = formatPageBudgetPlannerMarkdown({
    reportTitle: safeTitle,
    edition: PAGE_BUDGET_PLANNER_EDITION,
    passed,
    mainEstimatedPages,
    appendixEstimatedPages,
    mainPageLimit: pageLimit,
    safetyMarginPages,
    empiricalCoreSharePct,
    introSharePct,
    pillars,
    warnings,
  });

  const markdown = shouldSanitize
    ? sanitizeExecutiveBriefText(rawMarkdown, customTerms).text
    : rawMarkdown;

  const statusLabel = !withinPageLimit
    ? `正本超限预警（${mainEstimatedPages}/${pageLimit} 页）`
    : passed
      ? `正本 ${mainEstimatedPages}/${pageLimit} 页 · 黄金配比达标`
      : `正本 ${mainEstimatedPages}/${pageLimit} 页 · 待调优 ${warnings.length} 项`;

  const summaryText = passed
    ? `正本预估 ${mainEstimatedPages}/${pageLimit} 页（安全余量 +${safetyMarginPages} 页），核心实证占比 ${empiricalCoreSharePct.toFixed(1)}%、绪论占比 ${introSharePct.toFixed(1)}%，全卷零连表无述与零纯文疲劳墙。`
    : warnings
        .slice(0, 3)
        .map(w => `${w.location}：${w.detail}`)
        .join('；');

  const appendixSection: ReportSection = {
    id: PAGE_BUDGET_APPENDIX_SECTION_ID,
    title: PAGE_BUDGET_APPENDIX_TITLE,
    body: markdown.slice(0, EDITOR_LIMITS.body - 120),
    source: '正本 65 页版心折算与六大板块图文密度精算台账',
  };

  return {
    schema: PAGE_BUDGET_PLANNER_SCHEMA,
    edition: PAGE_BUDGET_PLANNER_EDITION,
    reportTitle: safeTitle,
    plannerFileName: PAGE_BUDGET_PLANNER_FILENAME,
    passed,
    budgetPassed: passed,
    withinPageLimit,
    hasSafetyMargin,
    allocationBalanced,
    densityBalanced,
    allocationEvaluated,
    mainPageLimit: pageLimit,
    minSafetyMarginPages: PAGE_BUDGET_MIN_SAFETY_MARGIN,
    mainEstimatedPages,
    appendixEstimatedPages,
    safetyMarginPages,
    utilizationPct,
    empiricalCoreSharePct,
    introSharePct,
    totalMainChars,
    totalMainTables,
    totalMainCharts,
    totalMainFormulas,
    consecutiveBareTableSectionCount: consecutiveBareTableSections.length,
    consecutiveBareTableSections,
    pureTextWallSectionCount: pureTextWallSections.length,
    pureTextWallSections,
    pillars,
    sectionDiagnostics,
    warnings,
    statusLabel,
    summaryText,
    headline: summaryText,
    tableHeaders: PAGE_BUDGET_TABLE_HEADERS,
    booktabsMarkdown,
    markdown,
    appendixSection,
  };
}

/** Alias matching schema prefix for ergonomic cross-module imports. */
export const buildPageBudgetPlanner = buildPageBudgetAndDensityPlan;

/**
 * Returns a standalone `ReportSection` (`appendix-page-budget-density`) ready to insert into the appendix volume.
 */
export function buildPageBudgetAppendixSection(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildPageBudgetOptions | null,
  options: BuildPageBudgetOptions = {},
): ReportSection {
  const plan = buildPageBudgetAndDensityPlan(content, questionnaireOrOptions, options);
  return structuredClone(plan.appendixSection);
}

export const buildPageBudgetDensityAppendixSection = buildPageBudgetAppendixSection;

/**
 * Idempotently appends or updates `附录 正本篇幅配比与图表密度核验台账` (`appendix-page-budget-density`) on `EditorContent`.
 */
export function upsertPageBudgetDensityAppendix(
  content: EditorContent,
  questionnaireOrOptions?: Questionnaire | BuildPageBudgetOptions | null,
  options: BuildPageBudgetOptions = {},
): EditorContent {
  const nextSection = buildPageBudgetAppendixSection(
    content,
    questionnaireOrOptions,
    options,
  );
  const existingIdx = content.report.findIndex(
    s =>
      s.id === PAGE_BUDGET_APPENDIX_SECTION_ID ||
      (reportPart(s.title) === 'appendix' && /篇幅配比与图表密度|版心精算/u.test(s.title)),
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

export const upsertPageBudgetAppendix = upsertPageBudgetDensityAppendix;
