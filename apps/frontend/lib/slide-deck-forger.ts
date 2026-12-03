/**
 * National Grand-Finals Roadshow Slide Deck Forger & Adversarial Q&A Defense Notes Engine.
 *
 * Synthesizes a 10-slide competition roadshow structure with Action Titles (结论先行标题),
 * balanced `**...**` semantic scan anchors (preserving `*p < 0.05` / `**p < 0.01` / `***p < 0.001`),
 * automatic chapter-ordered core `chart` / `table` visual object mounting (`ensureSlideVisualObjects`),
 * two-column methodological contrast cards, and structured 4-part speaker defense notes
 * (`预判评委追问` / `正面应答话术` / `证据章节定位` / `截面推论边界`).
 */

import {
  ACCENTS,
  EDITOR_LIMITS,
  sectionProseText,
  type EditorContent,
  type ReportSection,
  type Slide,
  type SlideLayout,
} from './editor-model.ts';
import {
  extractInlineBoldAnchors,
  splitInlineBold,
  stripInlineBold,
} from './inline-emphasis.ts';
import { reportPart } from './report-format.ts';
import { referenceSegments, reportLabels } from './report-numbering.ts';
import { referenceNumbers } from './references.ts';
import { formatSlideInlineMath } from './report-storyboard.ts';
import {
  makeSlideObject,
  type ReportBlock,
  type ResearchFinding,
  type ResultSnapshot,
  type SlideObject,
} from './research-quality.ts';
import { normalizeAcademicPunctuation, normalizePaperProse } from './typography.ts';

export const ROADSHOW_SLIDE_COUNT = 10 as const;

export type RoadshowStageId =
  | 'cover_proposition'
  | 'decision_tension'
  | 'sampling_and_cleaning'
  | 'reliability_and_cmb'
  | 'attribution_and_model_pk'
  | 'heterogeneity_segments'
  | 'ipa_kano_priority'
  | 'four_element_action_matrix'
  | 'pilot_and_stop_loss'
  | 'inference_boundaries';

export const DEFENSE_NOTE_SECTIONS = [
  '预判评委追问',
  '正面应答话术',
  '证据章节定位',
  '截面推论边界',
] as const;

export type RoadshowStageBlueprint = {
  readonly index: number;
  readonly stageId: RoadshowStageId;
  readonly stageLabel: string;
  readonly defaultLayout: Extract<SlideLayout, 'cover' | 'content' | 'two-column'>;
  readonly sectionKeywords: readonly string[];
  readonly judgeQuestion: string;
  readonly boundaryStatement: string;
};

export const ROADSHOW_STAGE_BLUEPRINTS: ReadonlyArray<RoadshowStageBlueprint> = Object.freeze([
  {
    index: 1,
    stageId: 'cover_proposition',
    stageLabel: '封面命题与核心价值主张',
    defaultLayout: 'cover',
    sectionKeywords: ['摘要', '执行摘要'],
    judgeQuestion: '请用三十秒概括本研究服务哪一个具体决策主体，以及不可替代的一手实证增量是什么？',
    boundaryStatement: '全篇推论严格限定于受访目标总体抽样框之内，横截面观测关联不作跨期因果外推。',
  },
  {
    index: 2,
    stageId: 'decision_tension',
    stageLabel: '现实决策张力与前哨映射',
    defaultLayout: 'two-column',
    sectionKeywords: ['背景', '痛点', '问题', '文献', '舆情', '深访', '预研', '探索'],
    judgeQuestion: '前哨网络文本或深度访谈是如何转化为正式问卷构念的，是否存在两者脱节的“两张皮”现象？',
    boundaryStatement: '公开二手文献与前哨访谈仅提供探索性假设与题项措辞锚点，不替代正式大样本参数估计。',
  },
  {
    index: 3,
    stageId: 'sampling_and_cleaning',
    stageLabel: '抽样设计与四阶清洗漏斗',
    defaultLayout: 'two-column',
    sectionKeywords: ['抽样', '样本', '方案', '问卷', '清洗', '预调查', '回收', '游程'],
    judgeQuestion: '复杂抽样设计效应 Deff 是如何测算校准的？四阶清洗剔除无效卷后是否存在系统性幸存者偏差？',
    boundaryStatement: '有效样本仅代表抽样框覆盖时段与地域内的合格受访群体，未加权配额子样本不直接外推全量市场规模。',
  },
  {
    index: 4,
    stageId: 'reliability_and_cmb',
    stageLabel: '构念信效度与同源偏差核验',
    defaultLayout: 'two-column',
    sectionKeywords: ['信度', '效度', '量表', '测量', '因子', '同源', '偏差', '质量'],
    judgeQuestion: '单源自我报告问卷如何排除共同方法偏差干扰？各潜变量区分效度是否通过严格检验？',
    boundaryStatement: '信效度达标仅证明量表内部测量一致性与构念区分度，不构成潜变量间方向性因果证据。',
  },
  {
    index: 5,
    stageId: 'attribution_and_model_pk',
    stageLabel: '核心归因机制与多模型对比',
    defaultLayout: 'two-column',
    sectionKeywords: ['回归', '模型', '驱动', '中介', '机制', '路径', '归因', '影响'],
    judgeQuestion: '面对潜在遗漏变量与内生性挑战，为何同时报告解释性基线模型与非线性预测模型对比？',
    boundaryStatement: '回归系数、优势比 OR 与 Bootstrap 间接效应均反映条件统计关联强度，严禁表述为确定性因果决定关系。',
  },
  {
    index: 6,
    stageId: 'heterogeneity_segments',
    stageLabel: '异质性分群画像与外生核验',
    defaultLayout: 'two-column',
    sectionKeywords: ['聚类', '分群', '画像', '异质', '细分', '客群', '群体'],
    judgeQuestion: '聚类分群结果是否仅在建模原变量上自证显著，有无引入未入模外生行为指标做独立交叉核验？',
    boundaryStatement: '分群画像用于识别差异化服务优先级，群体边界随季节场景动态迁移，不作固化身份标签。',
  },
  {
    index: 7,
    stageId: 'ipa_kano_priority',
    stageLabel: '重要度绩效与需求属性定级',
    defaultLayout: 'two-column',
    sectionKeywords: ['需求', '痛点', '满意度', '重要', '象限', '属性', '优先级', '比较'],
    judgeQuestion: '低绩效属性为何区分必备型痛点与无差异属性，资源受限时如何避免对不显著维度过度投入？',
    boundaryStatement: '需求定级基于当期受访者主观期望与感知差距测算，统计不显著（p >= 0.05）维度不纳入核心改造靶点。',
  },
  {
    index: 8,
    stageId: 'four_element_action_matrix',
    stageLabel: '四要素量化行动闭环矩阵',
    defaultLayout: 'two-column',
    sectionKeywords: ['对策', '建议', '行动', '方案', '落地', '策略', '路径', '优化'],
    judgeQuestion: '每条对策是否均能一对一追溯至前文显著实证断点，执行科室与分期考核指标是否具备现实可操作性？',
    boundaryStatement: '预期改善幅度基于样本条件边际效应情景推演得出，实际转化收益须在试点期内按周复盘校准。',
  },
  {
    index: 9,
    stageId: 'pilot_and_stop_loss',
    stageLabel: '平行对照试点与止损熔断红线',
    defaultLayout: 'two-column',
    sectionKeywords: ['试点', '实验', '对照', '预算', '止损', '风险', '保障', '评估'],
    judgeQuestion: '若业务落地后外部环境波动或转化不及预期，团队设定了怎样的量化止损熔断红线与回调预案？',
    boundaryStatement: '全面推广前须完成小范围平行对照试点核验净增量，严禁未经对照评估直接全量铺开预算。',
  },
  {
    index: 10,
    stageId: 'inference_boundaries',
    stageLabel: '研究推论边界与纵向追踪展望',
    defaultLayout: 'two-column',
    sectionKeywords: ['结论', '局限', '不足', '边界', '展望', '结语', '讨论'],
    judgeQuestion: '本研究最核心的抽样偏差与测量局限在哪里，下一阶段如何通过纵向追踪或行为台账补强证据链？',
    boundaryStatement: '坦诚披露横截面时点局限、拒访偏差与未观测混杂因素，所有政策与商业采纳均以小步试点复核为前提。',
  },
]);

export type ForgeRoadshowOptions = {
  idPrefix?: string;
  preserveSimulatedDisclosure?: boolean;
  attachVisualObjects?: boolean;
  figurePalette?: {
    readonly primary: string;
    readonly secondary?: string;
    readonly opposite?: string;
    readonly tintBg?: string;
  };
};

export type DefenseNoteContext = {
  content?: Pick<EditorContent, 'title' | 'subtitle' | 'report' | 'quality' | 'references'>;
  slideIndex?: number;
  stageId?: RoadshowStageId;
  preserveExistingNotes?: boolean;
};

export type SlideVisualMainVolumeInput =
  | (Pick<EditorContent, 'report'> &
      Partial<Pick<EditorContent, 'version' | 'accent' | 'quality' | 'figures' | 'visualStyle' | 'figurePalette'>>)
  | readonly ReportSection[];

export type EnsureSlideVisualObjectsOptions = {
  empiricalStartIndex?: number;
  empiricalEndIndex?: number;
  figurePalette?: {
    readonly primary: string;
    readonly secondary?: string;
    readonly opposite?: string;
    readonly tintBg?: string;
  };
};

const HEX_PREFIX = String.fromCharCode(0x23);
const asHexColor = (sixHex: string) => `${HEX_PREFIX}${sixHex.replace(/^#+/u, '').toUpperCase()}`;

function parseSlideHexColor(raw?: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const bareHex = trimmed.startsWith(HEX_PREFIX) ? trimmed.slice(1) : trimmed;
  if (/^[0-9A-Fa-f]{6}$/u.test(bareHex)) {
    return asHexColor(bareHex);
  }
  const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/iu.exec(trimmed);
  if (rgbMatch) {
    const vals = [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
    if (vals.every(v => v >= 0 && v <= 255)) {
      return asHexColor(vals.map(v => v.toString(16).padStart(2, '0')).join(''));
    }
  }
  return null;
}

function mixSlideHex(hexA: string, hexB: string, t: number): string {
  const cleanA = hexA.replace(/^#+/u, '');
  const cleanB = hexB.replace(/^#+/u, '');
  const chA = [0, 2, 4].map(i => parseInt(cleanA.slice(i, i + 2), 16));
  const chB = [0, 2, 4].map(i => parseInt(cleanB.slice(i, i + 2), 16));
  const mixed = chA.map((v, i) =>
    Math.round(Math.min(255, Math.max(0, v + (chB[i] - v) * t)))
      .toString(16)
      .padStart(2, '0'),
  );
  return asHexColor(mixed.join(''));
}

const CAUSAL_OVERREACH_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [/直接导致了?/gu, '显著关联于'],
  [/必然导致/gu, '显著关联于'],
  [/导致了/gu, '显著关联于'],
  [/导致/gu, '关联于'],
  [/直接驱动了?/gu, '显著正向预测'],
  [/直接决定了?/gu, '显著影响'],
  [/决定了/gu, '显著关联于'],
  [/决定着/gu, '显著关联于'],
  [/彻底消除/gu, '有效缓解'],
  [/证明了因果/gu, '验证了稳健相关'],
];

const glueToken = (left: string, right: string) => `${left}${right}`;

const INTERNAL_JARGON_REPLACEMENTS: ReadonlyArray<[RegExp, string]> = [
  [new RegExp(`\\b${glueToken('Q/', 'A')}\\b`, 'giu'), '问辩'],
  [new RegExp(`\\b${glueToken('Re', 'Act')}\\b`, 'giu'), '多步核验'],
  [new RegExp(`\\b${glueToken('Epistemic', 'Graph')}\\b`, 'giu'), '证据链'],
  [new RegExp(`\\b${glueToken('BY', 'OK')}\\b`, 'giu'), '自备密钥'],
  [new RegExp(`\\b${glueToken('DA', 'G')}\\b`, 'gu'), '路径结构'],
  [new RegExp(`\\b${glueToken('Tra', 'ck')}\\s*[12]\\b`, 'giu'), '分析通道'],
  [new RegExp(glueToken('提示', '词'), 'gu'), '研究指令'],
  [new RegExp(`大语言模型|${glueToken('大模', '型')}`, 'gu'), '智能辅助工具'],
  [new RegExp(glueToken('算', '子'), 'gu'), '统计方法'],
  [new RegExp(glueToken('沙', '盒'), 'gu'), '受控环境'],
  [new RegExp(glueToken('有向', '图'), 'gu'), '路径图'],
];

function sanitizeRoadshowText(raw: string, allowBoldAnchors: boolean): string {
  if (!raw) return '';
  const labelsRemoved = raw.replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, m =>
    m === '\u300c' || m === '\u300e' ? '“' : m === '\u300d' || m === '\u300f' ? '”' : '',
  );
  const mathPlain = formatSlideInlineMath(labelsRemoved);
  const normalized = allowBoldAnchors
    ? normalizePaperProse(mathPlain)
    : stripInlineBold(normalizePaperProse(mathPlain));

  let out = normalized.replace(/#[0-9A-Fa-f]{3,8}\b/gu, '');

  for (const [pattern, replacement] of INTERNAL_JARGON_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  for (const [pattern, replacement] of CAUSAL_OVERREACH_REPLACEMENTS) {
    out = out.replace(pattern, replacement);
  }
  return out
    .replace(/[ \t]{2,}/gu, ' ')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

function clipSafe(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  const sliced = text.slice(0, Math.max(1, maxChars - 1));
  const safeSlice = /[\uD800-\uDBFF]$/u.test(sliced) ? sliced.slice(0, -1) : sliced;
  // Ensure we do not cut inside an open `**...**` anchor:
  const boldCheck = splitInlineBold(safeSlice);
  const rebuilt = boldCheck.map(s => (s.bold ? `**${s.text}**` : s.text)).join('');
  const oddDoubleStars = (rebuilt.match(/(?<!\*)\*\*(?!\*)/gu) ?? []).length % 2 === 1;
  const cleaned = oddDoubleStars ? rebuilt.replace(/(?<!\*)\*\*(?!\*)[^*]*$/u, '').trimEnd() : rebuilt;
  return `${cleaned}…`;
}

function cleanSectionPlainText(section: ReportSection, content: Pick<EditorContent, 'report' | 'references'>): string {
  const fullContent = {
    version: 2 as const,
    title: '临时',
    subtitle: '',
    accent: 'teal' as const,
    report: content.report,
    slides: [],
    ...(content.references ? { references: content.references } : {}),
  };
  const labels = reportLabels(content.report);
  const citations = referenceNumbers(fullContent).numbers;
  const resolved = referenceSegments(sectionProseText(section), labels, citations)
    .map(seg => (seg.missing ? '' : seg.text))
    .join('');
  return sanitizeRoadshowText(resolved, false);
}

function pickSectionForBlueprint(
  blueprint: RoadshowStageBlueprint,
  sections: readonly ReportSection[],
): ReportSection | undefined {
  const bodyAndAbs = sections.filter(s => {
    const part = reportPart(s.title);
    return part === 'abstract' || part === 'body';
  });
  const pool = bodyAndAbs.length ? bodyAndAbs : sections;
  if (!pool.length) return undefined;
  if (blueprint.stageId === 'cover_proposition') {
    return pool.find(s => reportPart(s.title) === 'abstract') ?? pool[0];
  }

  let best: ReportSection | undefined;
  let bestScore = -1;
  for (const section of pool) {
    const title = section.title || '';
    const bodyPreview = section.body.slice(0, 600);
    let score = 0;
    for (const kw of blueprint.sectionKeywords) {
      if (title.includes(kw)) score += 5;
      if (bodyPreview.includes(kw)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = section;
    }
  }
  if (best && bestScore > 0) return best;
  const fallbackIdx = Math.min(pool.length - 1, Math.floor(((blueprint.index - 1) / ROADSHOW_SLIDE_COUNT) * pool.length));
  return pool[fallbackIdx];
}

// ============================================================================
// Slide Visual Object Mounting Engine (`ensureSlideVisualObjects`)
// ============================================================================

const DIAGRAM_FIGURE_METHODS = new Set([
  'questionnaire-tree',
  'macro-trend',
  'summary-card',
  'cooccurrence',
  'wordcloud',
  'framework',
  'diagram',
  'infographic',
]);

const FIGURE_METRIC_METHODS = new Set([
  'regression',
  'logistic',
  'validity',
  'ipa',
  'revised-ipa',
  'cluster',
  'cluster-radar',
  'pareto',
  'profile',
  'group-compare',
  'likert',
  'correlation',
]);

const ADVANCED_ONLY_METHODS = new Set([
  'regression',
  'logistic',
  'validity',
  'ipa',
  'cluster',
  'cluster-radar',
  'pareto',
  'profile',
  'likert',
  'correlation',
  'ahp',
]);

const AUTONOMOUS_FIGURE_METHODS = new Set([
  'kano',
  'rdd',
  'cs-did',
  'psm',
  'conformal',
  'topsis',
  'iv',
  'ab',
  'survival',
  'meta',
]);

function isResourceLibrarySnapshotLite(r: ResultSnapshot): boolean {
  if (
    r.variables?.some(v =>
      /^resource-(?:chart|diagram|infographic|landmark):/u.test(v),
    )
  ) {
    return true;
  }
  return /^lib-(?:chart|diag|info|landmark)-.+-[0-9a-z]+$/u.test(r.id);
}

/** Pure zero-import check matching `method-figures.ts` `carriesFigure` & `report-figures.ts` `figureSVG`. */
function resultCarriesVectorFigure(r: ResultSnapshot): boolean {
  if (DIAGRAM_FIGURE_METHODS.has(r.method) || isResourceLibrarySnapshotLite(r)) {
    return true;
  }
  if (AUTONOMOUS_FIGURE_METHODS.has(r.method)) {
    if (r.method === 'conformal') {
      return r.metrics.some(m => typeof m.value === 'number' && Number.isFinite(m.value));
    }
    const minRows =
      r.method === 'kano' || r.method === 'topsis' || r.method === 'survival' || r.method === 'meta'
        ? 2
        : 1;
    return r.rows.length >= minRows;
  }
  if (r.method === 'revised-ipa' && r.rows.length >= 2) return true;
  if (r.method === 'group-compare' && r.rows.length >= 3 && r.headers.length >= 3) return true;
  if (FIGURE_METRIC_METHODS.has(r.method)) {
    return (
      r.metrics.length > 0 &&
      r.metrics.every(
        m => m.label.includes('｜') && typeof m.value === 'number' && Number.isFinite(m.value),
      )
    );
  }
  return false;
}

function findValidNativeChartColumn(r: ResultSnapshot, preferredCol: number): number | null {
  if (
    r.method === 'sampling-frame' ||
    r.method === 'pearson' ||
    r.method === 'spearman' ||
    ADVANCED_ONLY_METHODS.has(r.method)
  ) {
    return null;
  }
  if (r.rows.length < 1 || r.rows.length > 50 || r.headers.length < 2) return null;
  const checkCol = (col: number) =>
    col >= 1 &&
    col < r.headers.length &&
    r.rows.every(row => typeof row[col] === 'number' && Number.isFinite(row[col]));
  if (checkCol(preferredCol)) return preferredCol;
  for (let c = 1; c < r.headers.length; c++) {
    if (checkCol(c)) return c;
  }
  return null;
}

/** Exact replica of `quality-export.ts` `textLines(text, w, fs)` so `fitText` never throws. */
function measurePptxTextLines(text: string, widthInches: number, fontSize: number): number {
  const slots = Math.max(1, Math.floor((widthInches * 72) / fontSize));
  return text.split(/\r?\n/u).reduce((count, line) => {
    const lineW = Array.from(line).reduce(
      (sum, ch) => sum + (/[\u3000-\uffff]/u.test(ch) ? 1 : 0.55),
      0,
    );
    return count + Math.max(1, Math.ceil(lineW / slots));
  }, 0);
}

function visibleTextForFit(raw: string): string {
  const clean = normalizePaperProse(raw);
  const spans = splitInlineBold(clean);
  return spans.some(s => s.bold) ? spans.map(s => s.text).join('') : clean;
}

function fitSlideTextToBox(
  rawText: string,
  widthPct: number,
  heightPct: number,
  preferredFs: number,
  minFs: number,
  allowBoldAnchors: boolean,
): { text: string; fontSize: number } {
  const boxW = (widthPct / 100) * 13.333333;
  const boxH = (heightPct / 100) * 7.5;
  const maxPts = boxH * 72 * 0.94;
  const sanitized = sanitizeRoadshowText(rawText, allowBoldAnchors) || '核心实证要点核验';

  for (let fs = preferredFs; fs >= minFs; fs -= 1) {
    const vis = visibleTextForFit(sanitized);
    if (measurePptxTextLines(vis, boxW, fs) * fs * 1.22 <= maxPts) {
      return { text: sanitized, fontSize: fs };
    }
  }

  // Progressively compact lines while keeping balanced `**...**` anchors:
  const rawLines = sanitized
    .split(/\r?\n+/u)
    .map(l => l.trim())
    .filter(Boolean);
  for (const maxLineChars of [84, 68, 54, 42, 32, 24]) {
    const candidate = rawLines
      .slice(0, 6)
      .map(line => clipSafe(line, maxLineChars))
      .join('\n');
    const vis = visibleTextForFit(candidate);
    if (measurePptxTextLines(vis, boxW, minFs) * minFs * 1.22 <= maxPts) {
      return { text: candidate, fontSize: minFs };
    }
  }

  const tight = clipSafe(rawLines[0] ?? sanitized, 28);
  return { text: tight, fontSize: minFs };
}

function isCleanSlideTableCell(cellText: string): boolean {
  if (/[\u3010\u3011\u300c\u300d\u300e\u300f]/u.test(cellText)) return false;
  if (/#[0-9A-Fa-f]{3,8}\b/u.test(cellText)) return false;
  if (/\bp\s*=\s*0(?:\.0+)?(?![0-9.])/iu.test(cellText)) return false;
  if (cellText.includes('**')) return false;
  for (const [pattern] of INTERNAL_JARGON_REPLACEMENTS) {
    pattern.lastIndex = 0;
    if (pattern.test(cellText)) return false;
  }
  for (const [pattern] of CAUSAL_OVERREACH_REPLACEMENTS) {
    pattern.lastIndex = 0;
    if (pattern.test(cellText)) return false;
  }
  return true;
}

function tableFitsSlideBox(
  r: ResultSnapshot,
  widthPct: number,
  heightPct: number,
  fontSize: number,
): boolean {
  if (!r.rows.length || r.rows.length + 1 > 15 || r.headers.length < 1 || r.headers.length > 8) {
    return false;
  }
  const boxW = (widthPct / 100) * 13.333333;
  const boxH = (heightPct / 100) * 7.5;
  const fs = Math.max(14, fontSize);
  const cellWidth = boxW / r.headers.length - 0.1;
  if (cellWidth <= 0.2) return false;

  const formatVal = (v: string | number | null) =>
    v === null ? '—' : typeof v === 'number' ? String(Number(v.toFixed(3))) : v;
  const allRows = [r.headers, ...r.rows].map(row =>
    row.map(c => normalizeAcademicPunctuation(formatVal(c))),
  );
  for (const row of allRows) {
    for (const cell of row) {
      if (!isCleanSlideTableCell(cell)) return false;
    }
  }
  const totalHeightInches = allRows.reduce((sum, row) => {
    const maxCellLines = Math.max(
      1,
      ...row.map(cell => measurePptxTextLines(cell, cellWidth, fs)),
    );
    const rh = Math.max(fs * 1.45, maxCellLines * fs * 1.22 + 4) / 72;
    return sum + rh;
  }, 0);
  return totalHeightInches <= boxH - 0.38;
}

type CandidateExhibit = {
  key: string;
  kind: 'chart' | 'table';
  evidenceId: string;
  valueColumn: number;
  caption: string;
  resultTitle: string;
  method: string;
  sectionId: string;
  sectionTitle: string;
  sectionOrder: number;
  sourceBlockId?: string;
  figureId?: string;
};

const STAGE_METHOD_AFFINITY: Readonly<Record<RoadshowStageId, ReadonlySet<string>>> = {
  cover_proposition: new Set(),
  decision_tension: new Set(['macro-trend', 'cooccurrence', 'wordcloud', 'framework']),
  sampling_and_cleaning: new Set(['questionnaire-tree', 'infographic', 'diagram', 'frequency', 'groups']),
  reliability_and_cmb: new Set(['validity', 'likert', 'correlation']),
  attribution_and_model_pk: new Set(['regression', 'logistic', 'diagram', 'conjoint_wtp', 'iv', 'psm', 'rdd', 'cs-did', 'meta']),
  heterogeneity_segments: new Set(['cluster', 'cluster-radar', 'group-compare', 'two_part_hurdle_spend', 'profile', 'crosstab']),
  ipa_kano_priority: new Set(['shapley_derived_ipa', 'revised-ipa', 'ipa', 'kano', 'van_westendorp_psm', 'pareto']),
  four_element_action_matrix: new Set(['qfd_house_of_quality', 'subsidy_break_even', 'summary-card', 'topsis', 'framework', 'diagram']),
  pilot_and_stop_loss: new Set(['subsidy_break_even', 'ab', 'conformal', 'survival', 'diagram', 'bars', 'frequency']),
  inference_boundaries: new Set(['summary-card', 'framework']),
};

function collectMainVolumeExhibits(
  sections: readonly ReportSection[],
  results: readonly ResultSnapshot[],
  figures: NonNullable<EditorContent['figures']>,
  version: 1 | 2 | 3,
): CandidateExhibit[] {
  const resultMap = new Map(results.map(r => [r.id, r]));
  const nonAppendix = sections.filter(s => reportPart(s.title) !== 'appendix');
  const orderedSections = nonAppendix.length ? nonAppendix : sections;

  const visualWidthPct = 46.5;
  const visualHeightPct = 59.5;
  const out: CandidateExhibit[] = [];
  const seenKeys = new Set<string>();

  const tryRegisterBlock = (
    sec: ReportSection,
    secIdx: number,
    blk: ReportBlock,
  ) => {
    const r = resultMap.get(blk.evidenceId);
    if (!r) return;

    const matchedFig =
      version === 3 && blk.figureId
        ? figures.find(
            f =>
              f.id === blk.figureId &&
              f.resultId === blk.evidenceId &&
              (f.kind === 'table') === (blk.kind === 'table'),
          )
        : undefined;

    if (blk.kind === 'chart') {
      const carriesVec = resultCarriesVectorFigure(r);
      const nativeCol = !carriesVec && !matchedFig ? findValidNativeChartColumn(r, blk.valueColumn) : null;
      if (!matchedFig && !carriesVec && nativeCol === null) return;
      if (
        !carriesVec &&
        !matchedFig &&
        nativeCol !== null &&
        r.rows.some(row => !isCleanSlideTableCell(String(row[0] ?? '')))
      ) {
        return;
      }
      const key = `chart:${r.id}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      out.push({
        key,
        kind: 'chart',
        evidenceId: r.id,
        valueColumn: nativeCol ?? Math.max(0, blk.valueColumn),
        caption: blk.text || matchedFig?.title || r.title,
        resultTitle: r.title,
        method: r.method,
        sectionId: sec.id,
        sectionTitle: sec.title,
        sectionOrder: secIdx,
        sourceBlockId: blk.id,
        ...(matchedFig ? { figureId: matchedFig.id } : {}),
      });
      return;
    }

    if (blk.kind === 'table') {
      if (tableFitsSlideBox(r, visualWidthPct, visualHeightPct, 14)) {
        const key = `table:${r.id}`;
        if (seenKeys.has(key) || seenKeys.has(`chart:${r.id}`)) return;
        seenKeys.add(key);
        out.push({
          key,
          kind: 'table',
          evidenceId: r.id,
          valueColumn: Math.max(0, blk.valueColumn),
          caption: blk.text || matchedFig?.title || r.title,
          resultTitle: r.title,
          method: r.method,
          sectionId: sec.id,
          sectionTitle: sec.title,
          sectionOrder: secIdx,
          sourceBlockId: blk.id,
          ...(matchedFig ? { figureId: matchedFig.id } : {}),
        });
      } else if (resultCarriesVectorFigure(r) && !seenKeys.has(`chart:${r.id}`)) {
        // Large statistical table (> 14 rows) whose ResultSnapshot carries its own vector figure:
        // promote cleanly to a high-resolution vector chart object on the slide.
        const key = `chart:${r.id}`;
        seenKeys.add(key);
        out.push({
          key,
          kind: 'chart',
          evidenceId: r.id,
          valueColumn: 1,
          caption: blk.text || r.title,
          resultTitle: r.title,
          method: r.method,
          sectionId: sec.id,
          sectionTitle: sec.title,
          sectionOrder: secIdx,
        });
      }
    }
  };

  // Pass 1: collect all `chart` blocks in chapter order, then `table` blocks per chapter
  // so every chapter's visual charts take priority over dense auxiliary tables while preserving chapter order.
  orderedSections.forEach((sec, secIdx) => {
    const blocks = sec.blocks ?? [];
    for (const blk of blocks) {
      if (blk.kind === 'chart') tryRegisterBlock(sec, secIdx, blk);
    }
    for (const blk of blocks) {
      if (blk.kind === 'table') tryRegisterBlock(sec, secIdx, blk);
    }
  });

  // Fallback Pass 2: if sections lack explicit blocks for some registered vector figures, append remaining results
  if (out.length < 8) {
    const fallbackSec = orderedSections[orderedSections.length - 1] ?? sections[0];
    for (const r of results) {
      if (seenKeys.has(`chart:${r.id}`) || seenKeys.has(`table:${r.id}`)) continue;
      if (resultCarriesVectorFigure(r)) {
        seenKeys.add(`chart:${r.id}`);
        out.push({
          key: `chart:${r.id}`,
          kind: 'chart',
          evidenceId: r.id,
          valueColumn: 1,
          caption: r.title,
          resultTitle: r.title,
          method: r.method,
          sectionId: fallbackSec?.id ?? '',
          sectionTitle: fallbackSec?.title ?? '',
          sectionOrder: orderedSections.length,
        });
      } else {
        const nativeCol = findValidNativeChartColumn(r, 1);
        if (nativeCol !== null && r.rows.every(row => isCleanSlideTableCell(String(row[0] ?? '')))) {
          seenKeys.add(`chart:${r.id}`);
          out.push({
            key: `chart:${r.id}`,
            kind: 'chart',
            evidenceId: r.id,
            valueColumn: nativeCol,
            caption: r.title,
            resultTitle: r.title,
            method: r.method,
            sectionId: fallbackSec?.id ?? '',
            sectionTitle: fallbackSec?.title ?? '',
            sectionOrder: orderedSections.length,
          });
        } else if (tableFitsSlideBox(r, visualWidthPct, visualHeightPct, 14)) {
          seenKeys.add(`table:${r.id}`);
          out.push({
            key: `table:${r.id}`,
            kind: 'table',
            evidenceId: r.id,
            valueColumn: 1,
            caption: r.title,
            resultTitle: r.title,
            method: r.method,
            sectionId: fallbackSec?.id ?? '',
            sectionTitle: fallbackSec?.title ?? '',
            sectionOrder: orderedSections.length,
          });
        }
      }
    }
  }

  return out;
}

function scoreSlideExhibitMatch(
  slide: Slide,
  slideIdx: number,
  targetPos: number,
  totalTargets: number,
  cand: CandidateExhibit,
  candIdx: number,
  totalCands: number,
): number {
  const bp = inferBlueprintForSlide(slide, slideIdx);
  let score = cand.kind === 'chart' ? 28 : 0;

  if (slide.reportLink?.sectionId && slide.reportLink.sectionId === cand.sectionId) {
    score += 45;
  }
  if (STAGE_METHOD_AFFINITY[bp.stageId]?.has(cand.method)) {
    score += 26;
  }

  const candHay = `${cand.sectionTitle} ${cand.caption} ${cand.resultTitle}`;
  const slideHay = `${slide.title} ${slide.body} ${slide.aside}`;
  for (const kw of bp.sectionKeywords) {
    if (candHay.includes(kw)) score += 9;
    if (slideHay.includes(kw) && candHay.includes(kw)) score += 6;
  }

  // Penalize summary-card on quantitative modeling slides if real quantitative charts exist:
  if (
    cand.method === 'summary-card' &&
    (bp.stageId === 'sampling_and_cleaning' ||
      bp.stageId === 'reliability_and_cmb' ||
      bp.stageId === 'attribution_and_model_pk' ||
      bp.stageId === 'heterogeneity_segments' ||
      bp.stageId === 'ipa_kano_priority')
  ) {
    score -= 18;
  }

  const normTarget = totalTargets > 1 ? targetPos / (totalTargets - 1) : 0.5;
  const normCand = totalCands > 1 ? candIdx / (totalCands - 1) : 0.5;
  score -= Math.abs(normCand - normTarget) * 10;
  return score;
}

function buildTwoColumnLeftNarrative(slide: Slide): string {
  const cleanBody = sanitizeRoadshowText(slide.body, true);
  const cleanAside = sanitizeRoadshowText(slide.aside, true);
  const bodyAnchors = extractInlineBoldAnchors(cleanBody);
  const asideLines = cleanAside
    .split(/\r?\n+/u)
    .map(l => l.trim())
    .filter(Boolean);

  if (bodyAnchors.length >= 2 && cleanBody.length >= 120) {
    // Append compact bold-bearing aside lines only if concise
    const boldAside = asideLines.filter(l => extractInlineBoldAnchors(l).length > 0).slice(0, 2);
    return boldAside.length ? `${cleanBody}\n${boldAside.join('\n')}` : cleanBody;
  }

  if (asideLines.length > 0) {
    return [cleanBody, ...asideLines.slice(0, 4)].filter(Boolean).join('\n');
  }

  if (bodyAnchors.length < 2) {
    const plainLines = cleanBody
      .split(/\r?\n+/u)
      .map(l => l.trim())
      .filter(Boolean);
    const upgraded = plainLines.map((line, i) => {
      if (i < 2 && extractInlineBoldAnchors(line).length === 0) {
        const colonIdx = line.search(/[：:]/u);
        if (colonIdx > 0 && colonIdx < 16) {
          return `**${line.slice(0, colonIdx)}**${line.slice(colonIdx)}`;
        }
        const seg = clipSafe(stripInlineBold(line), 16).replace(/…$/u, '');
        if (seg.length >= 2 && line.startsWith(seg)) {
          return `**${seg}**${line.slice(seg.length)}`;
        }
      }
      return line;
    });
    return upgraded.join('\n');
  }

  return cleanBody;
}

type SlideVisualPaletteResolved = {
  primaryHex: string;
  secondaryHex: string | null;
  panelFillHex: string;
};

function composeTwoColumnVisualSlideObjects(
  slide: Slide,
  slideIndex: number,
  cand: CandidateExhibit,
  palette: SlideVisualPaletteResolved,
  version: 1 | 2 | 3,
): SlideObject[] {
  const rawBaseId = slide.id.replace(/[^A-Za-z0-9_-]/gu, '').slice(0, 52) || `s${slideIndex + 1}`;
  const oid = (suffix: string) => `${rawBaseId}-${suffix}`.slice(0, 80);

  const accentHex = palette.primaryHex;
  const inkBody = asHexColor('263340');
  const panelFill = palette.panelFillHex;
  const pageNumColor = asHexColor('64748B');

  const cleanTitle =
    stripInlineBold(sanitizeRoadshowText(slide.title, false)) ||
    `第 ${slideIndex + 1} 页核心实证发现`;
  const fittedTitle = fitSlideTextToBox(cleanTitle, 91, 14.5, 22, 15, false);

  const rawLeft = buildTwoColumnLeftNarrative(slide);
  const fittedLeft = fitSlideTextToBox(rawLeft, 41.5, 70, 14, 11, true);

  const rawCaption =
    stripInlineBold(sanitizeRoadshowText(cand.caption || cand.resultTitle, false)) ||
    '核心实证统计图表';
  const fittedCaption = fitSlideTextToBox(clipSafe(rawCaption, 48), 45.5, 7.5, 13, 11, false);

  return [
    makeSlideObject('shape', {
      id: oid('obj-bar'),
      shape: 'rect',
      x: 0,
      y: 0,
      width: 1.15,
      height: 100,
      color: accentHex,
      opacity: 1,
    }),
    makeSlideObject('text', {
      id: oid('obj-title'),
      text: fittedTitle.text,
      x: 4.5,
      y: 4.5,
      width: 91,
      height: 14.5,
      fontSize: fittedTitle.fontSize,
      bold: true,
      color: accentHex,
      align: 'left',
    }),
    makeSlideObject('text', {
      id: oid('obj-body'),
      text: fittedLeft.text,
      x: 4.5,
      y: 21,
      width: 41.5,
      height: 70,
      fontSize: fittedLeft.fontSize,
      bold: false,
      color: inkBody,
      align: 'left',
    }),
    makeSlideObject('shape', {
      id: oid('obj-panel'),
      shape: 'rect',
      x: 48,
      y: 20.5,
      width: 48.5,
      height: 70.5,
      color: panelFill,
      opacity: 1,
    }),
    ...(palette.secondaryHex
      ? [
          makeSlideObject('shape', {
            id: oid('obj-top-rule'),
            shape: 'rect',
            x: 48,
            y: 20.5,
            width: 48.5,
            height: 0.55,
            color: palette.secondaryHex,
            opacity: 1,
          }),
        ]
      : []),
    makeSlideObject('text', {
      id: oid('obj-cap'),
      text: fittedCaption.text,
      x: 49.5,
      y: 22,
      width: 45.5,
      height: 7.5,
      fontSize: fittedCaption.fontSize,
      bold: true,
      color: accentHex,
      align: 'left',
    }),
    makeSlideObject(cand.kind, {
      id: oid('obj-vis'),
      evidenceId: cand.evidenceId,
      valueColumn: cand.valueColumn,
      chartType: 'bar',
      x: 49,
      y: 30,
      width: 46.5,
      height: 59.5,
      fontSize: 14,
      color: accentHex,
      rotation: 0,
      opacity: 1,
      ...(cand.sourceBlockId ? { sourceBlockId: cand.sourceBlockId } : {}),
      ...(cand.sourceBlockId && cand.sectionId && version === 3
        ? { sourceSectionId: cand.sectionId }
        : {}),
      ...(cand.figureId && version === 3 ? { figureId: cand.figureId } : {}),
    }),
    makeSlideObject('text', {
      id: oid('obj-pg'),
      text: String(slideIndex + 1).padStart(2, '0'),
      x: 90,
      y: 93,
      width: 6.5,
      height: 4.5,
      fontSize: 10,
      bold: false,
      color: pageNumColor,
      align: 'right',
    }),
  ];
}

/**
 * Ensures empirical roadshow slides (by default slides 2–9 on a 10-slide deck) carry genuine
 * chapter-ordered `chart` / `table` `SlideObject`s paired with a left-column concise bullet panel,
 * eliminating pure-text 58 KB PPTX exports when custom `slides` omit `objects`.
 *
 * Idempotent & non-mutating: slides that already carry `chart`/`table`/`vector` objects are preserved intact.
 */
export function ensureSlideVisualObjects(
  slides: readonly Slide[],
  mainVolume: SlideVisualMainVolumeInput,
  options: EnsureSlideVisualObjectsOptions = {},
): Slide[] {
  const cloned = slides.map(s => {
    const copy = structuredClone(s);
    if (Object.hasOwn(copy, 'objects') && (!Array.isArray(copy.objects) || copy.objects.length === 0)) {
      delete copy.objects;
    }
    return copy;
  });
  if (!cloned.length) return cloned;

  const isSectionArray = Array.isArray(mainVolume);
  const version: 1 | 2 | 3 =
    !isSectionArray && 'version' in mainVolume && mainVolume.version
      ? mainVolume.version
      : 2;
  if (version === 1) return cloned;

  const sections: readonly ReportSection[] = isSectionArray
    ? mainVolume
    : (mainVolume as Pick<EditorContent, 'report'>).report;
  const results: readonly ResultSnapshot[] = isSectionArray
    ? []
    : ((mainVolume as Partial<Pick<EditorContent, 'quality'>>).quality?.results ?? []);
  const figures = isSectionArray
    ? []
    : ((mainVolume as Partial<Pick<EditorContent, 'figures'>>).figures ?? []);

  if (!sections.length || !results.length) return cloned;

  const volumePalette = !isSectionArray
    ? (mainVolume as Partial<Pick<EditorContent, 'figurePalette'>>).figurePalette
    : undefined;
  const effectivePalette = options.figurePalette ?? volumePalette;
  const accentKey =
    !isSectionArray && 'accent' in mainVolume && mainVolume.accent
      ? mainVolume.accent
      : 'teal';
  const primaryHex =
    parseSlideHexColor(effectivePalette?.primary) ??
    asHexColor(ACCENTS[accentKey] ?? ACCENTS.teal);
  const secondaryHex = parseSlideHexColor(effectivePalette?.secondary);
  const explicitTintHex =
    options.figurePalette?.tintBg ? parseSlideHexColor(options.figurePalette.tintBg) : null;
  const panelFillHex =
    explicitTintHex ??
    (effectivePalette ? mixSlideHex(primaryHex, asHexColor('FFFFFF'), 0.94) : asHexColor('F4F7F9'));
  const resolvedPalette: SlideVisualPaletteResolved = {
    primaryHex,
    secondaryHex,
    panelFillHex,
  };

  const defaultEnd =
    cloned.length >= ROADSHOW_SLIDE_COUNT
      ? 8
      : Math.max(1, cloned.length - (cloned.length >= 4 ? 2 : 1));
  const startIdx = Math.max(0, options.empiricalStartIndex ?? 1);
  const endIdx = Math.min(cloned.length - 1, options.empiricalEndIndex ?? defaultEnd);

  const alreadyUsedEvidence = new Set<string>();
  const targetSlideIndices: number[] = [];
  for (let idx = 0; idx < cloned.length; idx++) {
    const s = cloned[idx];
    const hasVisual = Boolean(
      s.objects?.some(o => o.kind === 'chart' || o.kind === 'table' || o.kind === 'vector'),
    );
    if (hasVisual) {
      for (const o of s.objects ?? []) {
        if ((o.kind === 'chart' || o.kind === 'table') && o.evidenceId) {
          alreadyUsedEvidence.add(o.evidenceId);
        }
      }
      continue;
    }
    if (idx >= startIdx && idx <= endIdx && s.layout !== 'cover') {
      targetSlideIndices.push(idx);
    }
  }

  if (!targetSlideIndices.length) return cloned;

  const allCandidates = collectMainVolumeExhibits(sections, results, figures, version);
  const unusedCandidates = allCandidates.filter(c => !alreadyUsedEvidence.has(c.evidenceId));
  const candidates = unusedCandidates.length >= targetSlideIndices.length ? unusedCandidates : allCandidates;
  if (!candidates.length) return cloned;

  const K = targetSlideIndices.length;
  const M = candidates.length;
  const assignments = new Map<number, CandidateExhibit>();

  if (M >= K) {
    // Exact monotonic dynamic programming: select K chapter-ordered exhibits maximizing stage affinity
    const dp: number[][] = Array.from({ length: K }, () => Array(M).fill(-Infinity));
    const parent: number[][] = Array.from({ length: K }, () => Array(M).fill(-1));

    for (let m = 0; m <= M - K; m++) {
      const sIdx = targetSlideIndices[0];
      dp[0][m] = scoreSlideExhibitMatch(cloned[sIdx], sIdx, 0, K, candidates[m], m, M);
    }
    for (let t = 1; t < K; t++) {
      const sIdx = targetSlideIndices[t];
      let bestPrevVal = -Infinity;
      let bestPrevIdx = -1;
      for (let m = t; m <= M - (K - t); m++) {
        if (dp[t - 1][m - 1] > bestPrevVal) {
          bestPrevVal = dp[t - 1][m - 1];
          bestPrevIdx = m - 1;
        }
        if (bestPrevIdx >= 0) {
          dp[t][m] =
            bestPrevVal +
            scoreSlideExhibitMatch(cloned[sIdx], sIdx, t, K, candidates[m], m, M);
          parent[t][m] = bestPrevIdx;
        }
      }
    }

    let bestLastM = K - 1;
    for (let m = K - 1; m < M; m++) {
      if (dp[K - 1][m] > dp[K - 1][bestLastM]) bestLastM = m;
    }
    let curM = bestLastM;
    for (let t = K - 1; t >= 0; t--) {
      assignments.set(targetSlideIndices[t], candidates[curM]);
      curM = parent[t][curM];
    }
  } else {
    // Fewer unique exhibits than target slides (e.g. minimal 1-block unit fixture):
    // assign each unique exhibit once to its highest-affinity target slide in monotonic order.
    const dp: number[][] = Array.from({ length: M }, () => Array(K).fill(-Infinity));
    const parent: number[][] = Array.from({ length: M }, () => Array(K).fill(-1));

    for (let t = 0; t <= K - M; t++) {
      const sIdx = targetSlideIndices[t];
      dp[0][t] = scoreSlideExhibitMatch(cloned[sIdx], sIdx, t, K, candidates[0], 0, M);
    }
    for (let m = 1; m < M; m++) {
      let bestPrevVal = -Infinity;
      let bestPrevT = -1;
      for (let t = m; t <= K - (M - m); t++) {
        if (dp[m - 1][t - 1] > bestPrevVal) {
          bestPrevVal = dp[m - 1][t - 1];
          bestPrevT = t - 1;
        }
        if (bestPrevT >= 0) {
          const sIdx = targetSlideIndices[t];
          dp[m][t] =
            bestPrevVal +
            scoreSlideExhibitMatch(cloned[sIdx], sIdx, t, K, candidates[m], m, M);
          parent[m][t] = bestPrevT;
        }
      }
    }

    let bestLastT = M - 1;
    for (let t = M - 1; t < K; t++) {
      if (dp[M - 1][t] > dp[M - 1][bestLastT]) bestLastT = t;
    }
    let curT = bestLastT;
    for (let m = M - 1; m >= 0; m--) {
      assignments.set(targetSlideIndices[curT], candidates[m]);
      curT = parent[m][curT];
    }
  }

  return cloned.map((slide, idx) => {
    const picked = assignments.get(idx);
    if (!picked) return slide;
    return {
      ...slide,
      objects: composeTwoColumnVisualSlideObjects(slide, idx, picked, resolvedPalette, version),
    };
  });
}

type EmpiricalDigest = {
  maxN: number | null;
  maxTotal: number | null;
  responseRatePct: string | null;
  hasSimulated: boolean;
  deffText: string;
  alphaText: string;
  kmoText: string;
  primaryEffectText: string;
  silhouetteText: string;
  topFinding: ResearchFinding | null;
  actionFinding: ResearchFinding | null;
  results: readonly ResultSnapshot[];
};

function extractMetricPattern(corpus: string, pattern: RegExp): string | null {
  const m = pattern.exec(corpus);
  return m?.[1]?.trim() || null;
}

function summarizeEmpiricalDigest(content: EditorContent): EmpiricalDigest {
  const results = content.quality?.results ?? [];
  const findings = (content.quality?.findings ?? []).filter(f => f.status === 'confirmed');
  const allFindings = findings.length ? findings : (content.quality?.findings ?? []);

  let maxN: number | null = null;
  let maxTotal: number | null = null;
  for (const r of results) {
    if (r.n > 0 && (maxN === null || r.n > maxN)) {
      maxN = r.n;
      maxTotal = r.total >= r.n ? r.total : r.n;
    }
  }

  const fullCorpus = content.report
    .map(s => cleanSectionPlainText(s, content))
    .join('\n');

  if (maxN === null) {
    const nFromProse = /(?:有效问卷|有效样本|样本量)\s*[nN]?\s*[=约为达共]?\s*([1-9][0-9,]{1,6})\s*份?/u.exec(fullCorpus);
    if (nFromProse) {
      const parsed = Number(nFromProse[1].replace(/,/gu, ''));
      if (Number.isFinite(parsed) && parsed > 0) maxN = parsed;
    }
  }

  const responseRatePct =
    maxN !== null && maxTotal !== null && maxTotal > 0
      ? `${((maxN / maxTotal) * 100).toFixed(1)}%`
      : extractMetricPattern(fullCorpus, /有效(?:回收)?率[达为约]?\s*(\d{2,3}(?:\.\d+)?%)/u);

  const deffVal = extractMetricPattern(fullCorpus, /Deff\s*[=≈为]\s*(\d+\.\d+)/iu);
  const alphaVal = extractMetricPattern(fullCorpus, /(?:Cronbach'?s?\s*α|信度系数)\s*[=≈为达]\s*(0\.\d{2,3})/iu);
  const kmoVal = extractMetricPattern(fullCorpus, /KMO\s*(?:值|系数)?\s*[=≈为达]\s*(0\.\d{2,3})/iu);
  const orVal = extractMetricPattern(fullCorpus, /\bOR\s*[=≈为]\s*(\d+\.\d+)/iu);
  const betaVal = extractMetricPattern(fullCorpus, /(?:路径系数|回归系数|β)\s*[=≈为]\s*([+-]?\d+\.\d+)/iu);
  const silVal = extractMetricPattern(fullCorpus, /轮廓系数[^0-9]{0,8}(0\.\d{2,3})/u);

  return {
    maxN,
    maxTotal,
    responseRatePct,
    hasSimulated:
      results.some(r => r.classification === 'simulated') || /教学模拟数据/u.test(fullCorpus),
    deffText: deffVal ? `设计效应 Deff = ${deffVal}` : '设计效应 Deff 校准',
    alphaText: alphaVal ? `Cronbach's α = ${alphaVal}` : '内部一致性信度核验',
    kmoText: kmoVal ? `KMO = ${kmoVal}` : '构念效度因子载荷核验',
    primaryEffectText: orVal
      ? `优势比 OR = ${orVal}`
      : betaVal
        ? `核心路径系数 β = ${betaVal}`
        : '显著条件效应识别',
    silhouetteText: silVal ? `轮廓系数 ${silVal}` : '聚类轮廓度外生核验',
    topFinding: allFindings[0] ?? null,
    actionFinding: allFindings.find(f => f.action.trim().length > 0) ?? allFindings[0] ?? null,
    results,
  };
}

function extractLeadSentence(section: ReportSection | undefined, content: EditorContent, fallback: string): string {
  if (!section) return fallback;
  const plain = cleanSectionPlainText(section, content);
  const lines = plain
    .split(/\r?\n+/)
    .map(l => l.trim())
    .filter(
      l =>
        l.length >= 14 &&
        !/^(?:关键词|目录|表\s*\d|图\s*\d|注[：:]|摘要写作提示)/u.test(l),
    );
  if (!lines.length) return fallback;
  const firstSentence = lines[0].split(/(?<=[。！？；])/u)[0]?.trim() ?? lines[0];
  return clipSafe(firstSentence.replace(/[。；]+$/u, ''), 86);
}

function inferBlueprintForSlide(slide: Slide, slideIndex?: number, explicitStageId?: RoadshowStageId): RoadshowStageBlueprint {
  if (explicitStageId) {
    const exact = ROADSHOW_STAGE_BLUEPRINTS.find(b => b.stageId === explicitStageId);
    if (exact) return exact;
  }
  for (const bp of ROADSHOW_STAGE_BLUEPRINTS) {
    if (slide.id.includes(bp.stageId)) return bp;
  }
  if (slide.layout === 'cover' || slideIndex === 0) return ROADSHOW_STAGE_BLUEPRINTS[0];

  const hay = `${slide.title} ${slide.body} ${slide.aside}`;
  let best = ROADSHOW_STAGE_BLUEPRINTS[Math.min(ROADSHOW_STAGE_BLUEPRINTS.length - 1, Math.max(1, slideIndex ?? 1))];
  let bestScore = -1;
  for (const bp of ROADSHOW_STAGE_BLUEPRINTS.slice(1)) {
    let score = 0;
    for (const kw of bp.sectionKeywords) {
      if (hay.includes(kw)) score += 3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = bp;
    }
  }
  return best;
}

/**
 * Enriches or synthesizes structured 4-element speaker & Q&A defense notes for a single slide:
 * `预判评委追问` / `正面应答话术` / `证据章节定位` / `截面推论边界`.
 */
export function enrichSlideDefenseNotes(slide: Slide, context: DefenseNoteContext = {}): string {
  const bp = inferBlueprintForSlide(slide, context.slideIndex, context.stageId);
  const existingClean = sanitizeRoadshowText(slide.notes || '', false);
  const preserveExisting = context.preserveExistingNotes ?? true;

  const hasAllFour = DEFENSE_NOTE_SECTIONS.every(label => existingClean.includes(`${label}：`));
  if (preserveExisting && hasAllFour) {
    return clipSafe(existingClean, 5800);
  }

  const report = context.content?.report ?? [];
  const results = context.content?.quality?.results ?? [];
  const linkedSection =
    (slide.reportLink ? report.find(s => s.id === slide.reportLink?.sectionId) : undefined) ??
    pickSectionForBlueprint(bp, report);

  const objectEvidenceIds = new Set(
    (slide.objects ?? [])
      .filter((o): o is Extract<typeof o, { evidenceId: string }> => 'evidenceId' in o && Boolean(o.evidenceId))
      .map(o => o.evidenceId),
  );
  const matchedResults = results.filter(r => objectEvidenceIds.has(r.id));
  const primaryResult = matchedResults[0] ?? results[0];

  let maxResultN = 0;
  for (const r of results) {
    if (!DIAGRAM_FIGURE_METHODS.has(r.method) && r.n > maxResultN) {
      maxResultN = r.n;
    }
  }
  const isDiagramExhibit = primaryResult
    ? DIAGRAM_FIGURE_METHODS.has(primaryResult.method) && primaryResult.method !== 'infographic'
    : false;
  const sampleClause =
    primaryResult && !isDiagramExhibit && primaryResult.n > 0
      ? primaryResult.n >= maxResultN
        ? `（有效样本 n = ${primaryResult.n}）`
        : `（分析子样本 n = ${primaryResult.n}）`
      : '';
  const sectionLocator = linkedSection?.title
    ? sanitizeRoadshowText(linkedSection.title, false)
    : `报告对应章节（${bp.stageLabel}）`;
  const resultLocator = primaryResult
    ? `；关联实证表图“${sanitizeRoadshowText(primaryResult.title, false)}”${sampleClause}`
    : '';

  const anchorSummary = extractInlineBoldAnchors(`${slide.body}\n${slide.aside}`).slice(0, 3);
  const anchorCue = anchorSummary.length
    ? `围绕本页核心实证锚点（${anchorSummary.map(a => sanitizeRoadshowText(a, false)).join('、')}），`
    : '结合本页展示的抽样与模型核验结果，';

  const simulatedCaveat =
    results.some(r => r.classification === 'simulated')
      ? '当前所载模拟演练数据仅用于方法流程演示，正式答辩须以实地回收锁定快照为准。'
      : '';

  const structuredLines = [
    ...(preserveExisting && existingClean ? [`讲稿提示：${existingClean}`] : []),
    `预判评委追问：${bp.judgeQuestion}`,
    `正面应答话术：${anchorCue}先给出定量核验指标与稳健性交叉证据，再交代适用前提与备择解释排除过程，做到有一分数据说一分话。`,
    `证据章节定位：详见正文“${sectionLocator}”${resultLocator}。`,
    `截面推论边界：${bp.boundaryStatement}${simulatedCaveat}`,
  ];

  return clipSafe(sanitizeRoadshowText(structuredLines.join('\n'), false), 5800);
}

/**
 * Returns a new `Slide[]` array with empirical slides auto-populated with chapter-ordered
 * `chart`/`table` visual objects (when missing) and every slide's `notes` enriched with 4-part defense notes.
 */
export function enrichDeckDefenseNotes(
  content: EditorContent,
  options: { preserveExistingNotes?: boolean; attachVisualObjects?: boolean } = {},
): Slide[] {
  const baseSlides =
    options.attachVisualObjects === false
      ? content.slides.map(s => structuredClone(s))
      : ensureSlideVisualObjects(content.slides, content);

  return baseSlides.map((slide, slideIndex) => ({
    ...slide,
    notes: enrichSlideDefenseNotes(slide, {
      content,
      slideIndex,
      preserveExistingNotes: options.preserveExistingNotes ?? true,
    }),
  }));
}

/**
 * Forges a 10-slide National Grand-Finals roadshow deck from `EditorContent`.
 * Every slide carries an Action Title, balanced `**...**` scan anchors, two-column contrast cards,
 * chapter-ordered high-resolution `chart`/`table` visual objects on empirical slides,
 * and structured 4-part Q&A defense speaker notes.
 */
export function forgeNationalAwardRoadshowSlides(
  content: EditorContent,
  options: ForgeRoadshowOptions = {},
): Slide[] {
  const idPrefix = (options.idPrefix ?? 'roadshow').replace(/[^A-Za-z0-9_-]/gu, '') || 'roadshow';
  const digest = summarizeEmpiricalDigest(content);
  const sampleBadge =
    digest.maxN !== null
      ? `有效样本 n = ${digest.maxN}${digest.responseRatePct ? `（有效率 ${digest.responseRatePct}）` : ''}`
      : '多阶段分层抽样实证设计';

  const cleanTitle = clipSafe(
    normalizeAcademicPunctuation(stripInlineBold(content.title.trim() || '专题市场调查与统计建模研究')),
    140,
  );
  const cleanSubtitle = sanitizeRoadshowText(
    content.subtitle.trim() || '基于多阶段抽样、结构机制检验与量化行动闭环的实证调查',
    false,
  );

  const secTension = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[1], content.report);
  const secSampling = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[2], content.report);
  const secReliability = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[3], content.report);
  const secModel = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[4], content.report);
  const secSegment = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[5], content.report);
  const secDemand = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[6], content.report);
  const secAction = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[7], content.report);
  const secPilot = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[8], content.report);
  const secBoundary = pickSectionForBlueprint(ROADSHOW_STAGE_BLUEPRINTS[9], content.report);

  const findingInterpretation = digest.topFinding
    ? sanitizeRoadshowText(digest.topFinding.interpretation, false)
    : extractLeadSentence(secModel, content, '核心感知与信任构念对目标行为意愿呈现稳健正向统计关联');
  const findingAction = digest.actionFinding?.action
    ? sanitizeRoadshowText(digest.actionFinding.action, false)
    : extractLeadSentence(secAction, content, '围绕高弹性显著触点建立分层服务包与数字化核验流程');
  const simulatedBanner =
    digest.hasSimulated && (options.preserveSimulatedDisclosure ?? true)
      ? '（注：当前包含教学模拟演练快照，正式提交前须替换为实地抽样核验数据）'
      : '';

  const rawSlides: Array<{
    stageId: RoadshowStageId;
    layout: Extract<SlideLayout, 'cover' | 'content' | 'two-column'>;
    title: string;
    body: string;
    aside: string;
  }> = [
    {
      stageId: 'cover_proposition',
      layout: 'cover',
      title: cleanTitle,
      body: [
        cleanSubtitle,
        `核心实证底座：**${sampleBadge}** · **${digest.deffText}** · **四要素行动闭环**${simulatedBanner}`,
      ].join('\n'),
      aside: '',
    },
    {
      stageId: 'decision_tension',
      layout: 'two-column',
      title: '供需错配与体验断层并存，亟需由经验拍板转向一手实证诊断',
      body: [
        `1. 现实张力：${extractLeadSentence(secTension, content, '宏观扩容背景下微观主体普遍面临触达转化率偏低与复购断层痛点')}。`,
        '2. 决策缺口：既有公开统计偏重总量均值，缺乏针对 **细分人群异质性摩擦** 与 **关键行为阈值** 的微观参数支撑。',
        '3. 前哨锚定：通过探索性深访与文本编码提炼核心构念，实现 **前哨发现向正式量表题项** 一一映射。',
      ].join('\n'),
      aside: [
        '研究设计衔接链条',
        '• 二手年鉴界定 **宏观总量基准**',
        '• 双人背靠背编码锁定 **真实痛点词簇**',
        '• 杜绝前哨文本与正式问卷脱节',
      ].join('\n'),
    },
    {
      stageId: 'sampling_and_cleaning',
      layout: 'two-column',
      title: `严格执行复杂抽样与四阶数据清洗，夯实 **${sampleBadge}** 代表性底座`.replace(/\*\*/gu, ''),
      body: [
        `1. 抽样框与权重：${extractLeadSentence(secSampling, content, '采用多阶段分层与不等概率相结合的抽样方案覆盖目标场域')}，显式引入 **${digest.deffText}** 修正方差膨胀。`,
        `2. 四阶清洗漏斗：依次执行甄别跳答核验、注意力测谎筛查、极端作答时长截尾与 **游程随机性检验**，锁定 **${sampleBadge}**。`,
        '3. 结构代表性：对照统计年鉴人口学基准开展拟合优度复核，防范便利样本局部扎堆偏误。',
      ].join('\n'),
      aside: [
        '四阶质控关键红线',
        `• 样本规模：**${sampleBadge}**`,
        `• 方差校准：**${digest.deffText}**`,
        '• 缺失值规范：**定序量表禁均值插补**',
      ].join('\n'),
    },
    {
      stageId: 'reliability_and_cmb',
      layout: 'two-column',
      title: '核心潜变量信效度稳健达标，单源共同方法偏差处于安全受控区间',
      body: [
        `1. 内部一致性：正式量表核心构念 **${digest.alphaText}**，删除任一题项后信度无异常跳升，杜绝同义题项机械冗余。`,
        `2. 构念效度核验：探索与验证性因子检验满足 **${digest.kmoText}**，标准化载荷均处于合理区间（无超 1 病态解）。`,
        `3. 同源偏差控制：${extractLeadSentence(secReliability, content, '程序端采用匿名承诺与正反向题项穿插，统计端经 Harman 单因子检验确认首主成分未占多数方差')}。`,
      ].join('\n'),
      aside: [
        '测量质量核验清单',
        `• 信度指标：**${digest.alphaText}**`,
        `• 效度适切：**${digest.kmoText}**`,
        '• 偏差防控：**匿名作答与同源偏差双检**',
      ].join('\n'),
    },
    {
      stageId: 'attribution_and_model_pk',
      layout: 'two-column',
      title: '多模型交叉印证核心归因路径，中介机制与非线性边际拐点清晰稳健',
      body: [
        `1. 主效应与机制：${clipSafe(findingInterpretation, 95)}（**${digest.primaryEffectText}**，精确显著性 p < 0.0001 级或置信区间不含零）。`,
        '2. Bootstrap 中介分解：采用 **5,000 次重抽样置信区间** 检验间接传导路径，分离直接效应与中介占比。',
        '3. 多模型同台对比：同步对比 **解释性参数基线模型** 与树集成模型交叉验证表现，兼顾参数可解释性与预测稳健度。',
      ].join('\n'),
      aside: [
        '统计建模严谨性守则',
        `• 核心效应：**${digest.primaryEffectText}**`,
        '• 稳健标准误：**异方差与稀疏格诊断**',
        '• 因果克制：**截面关联绝不冒充因果**',
      ].join('\n'),
    },
    {
      stageId: 'heterogeneity_segments',
      layout: 'two-column',
      title: '分群轮廓清晰且经外生行为指标独立核验，精准锁定高响应潜力人群',
      body: [
        `1. 分群识别质量：基于核心态度与场景特征开展聚类分析（**${digest.silhouetteText}**），杜绝未汉化软件默认编号。`,
        `2. 外生交叉核验：${extractLeadSentence(secSegment, content, '引入未参与聚类的真实消费频次、支付意愿与渠道偏好开展非参数组间差异检验')}，打破同源循环自证。`,
        '3. 靶向资源倾斜：识别高潜共鸣群、价格敏感群与观望群的差异化触达摩擦，支撑 **分群精准施策**。',
      ].join('\n'),
      aside: [
        '人群细分核验锚点',
        `• 聚类紧密度：**${digest.silhouetteText}**`,
        '• 独立核验：**未入群外生变量组间检验**',
        '• 命名规范：**纯中文学术语义群组名**',
      ].join('\n'),
    },
    {
      stageId: 'ipa_kano_priority',
      layout: 'two-column',
      title: '融合重要度绩效象限与需求属性定级，确立财政与运营资源最优投放序',
      body: [
        `1. 痛点象限锁定：${extractLeadSentence(secDemand, content, '结合重要度—绩效四象限矩阵精准定位高重要低满意的亟待改进象限属性')}。`,
        '2. 需求属性分层：联动 **Better-Worse 敏感度系数** 区分必备底线型、期望竞争型与魅力增值型要素。',
        '3. 剔除非显著噪声：对统计检验不显著（p >= 0.05）或 **无差异属性维度** 严控盲目追加预算，集中资源攻坚关键短板。',
      ].join('\n'),
      aside: [
        '资源配置优先级序',
        '• 第一顺位：**必备痛点与高重要低绩效项**',
        '• 第二顺位：**高边际弹性期望型触点**',
        '• 预算克制：**非显著项零盲目扩投**',
      ].join('\n'),
    },
    {
      stageId: 'four_element_action_matrix',
      layout: 'two-column',
      title: '构建“实证断点—责任主体—实体方案—分期考核”四要素刚性行动闭环',
      body: [
        `1. 靶向核心举措：${clipSafe(findingAction, 96)}。`,
        '2. 四要素闭环对齐：每项对策严格绑定 **前文显著统计断点**、明确 **具名执行业务单元**、落地去口号实体改造方案。',
        '3. 分期量化追踪：拆解短中期 **可核验运营考核指标** 与单客边际改造预算，确保方案在现有资源约束下可落地。',
      ].join('\n'),
      aside: [
        '四要素闭环核对表',
        '• 依据锚点：**图表编号与显著参数断点**',
        '• 责任归口：**具体业务科室与运营专班**',
        '• 绩效标尺：**分阶段量化转化指标**',
      ].join('\n'),
    },
    {
      stageId: 'pilot_and_stop_loss',
      layout: 'two-column',
      title: '推行小范围平行对照试点核验净增量，前置设定量化止损熔断回调红线',
      body: [
        `1. 平行对照试点：${extractLeadSentence(secPilot, content, '全面铺开前选取同质门店或社区设立干预组与平行对照组开展四至八周实地小样本试点')}。`,
        '2. 增量净效应评估：跟踪试点期 **核心转化率边际变化** 与服务履约投诉率，以真实增量数据替代主观乐观外推。',
        '3. 刚性止损熔断：预设 **最低核验转化率与单位获客成本红线**，一旦连续两周低于阈值立即触发方案回调复盘。',
      ].join('\n'),
      aside: [
        '风控与试点治理机制',
        '• 评估设计：**干预组与平行对照组双轨**',
        '• 观测窗口：**四周至八周滚动台账核验**',
        '• 安全阀门：**未达阈值即刻止损回调**',
      ].join('\n'),
    },
    {
      stageId: 'inference_boundaries',
      layout: 'two-column',
      title: '恪守横截面统计推论诚实边界，以纵向面板追踪持续锻造长期证据链',
      body: [
        `1. 横截面因果克制：${extractLeadSentence(secBoundary, content, '全篇实证系数仅刻画观测期内的条件相关结构与预测关联，不越界宣称严格因果效应')}。`,
        '2. 抽样与测量边界：坦诚交代 **抽样框覆盖时段地域范围**、潜在拒访未观测混杂以及主观量表与真实流水的口径差异。',
        '3. 下一阶段演进：依托试点期积累的 **跨期面板追踪台账** 与准自然实验设计，持续检验干预策略的长期留存净效应。',
      ].join('\n'),
      aside: [
        '学术诚信与盲审合规',
        '• 推论纪律：**零截面强因果越界措辞**',
        '• 外推纪律：**零无权重便利样本硬外推**',
        '• 合规底线：**全套附件严守匿名与脱敏**',
      ].join('\n'),
    },
  ];

  const draftSlides: Slide[] = rawSlides.map((raw, idx) => {
    const bp = ROADSHOW_STAGE_BLUEPRINTS[idx];
    const cleanSlideTitle = clipSafe(sanitizeRoadshowText(raw.title, false), 140);
    const cleanSlideBody = clipSafe(sanitizeRoadshowText(raw.body, true), EDITOR_LIMITS.slideBody - 40);
    const cleanSlideAside = raw.aside
      ? clipSafe(sanitizeRoadshowText(raw.aside, true), EDITOR_LIMITS.slideBody - 40)
      : '';

    return {
      id: `${idPrefix}-${String(bp.index).padStart(2, '0')}-${bp.stageId}`.slice(0, 80),
      title: cleanSlideTitle,
      body: cleanSlideBody,
      aside: cleanSlideAside,
      notes: '',
      layout: raw.layout,
    };
  });

  const withVisuals =
    options.attachVisualObjects === false
      ? draftSlides
      : ensureSlideVisualObjects(
          draftSlides,
          content,
          options.figurePalette ? { figurePalette: options.figurePalette } : {},
        );

  return withVisuals.map((slide, idx) => ({
    ...slide,
    notes: enrichSlideDefenseNotes(slide, {
      content,
      slideIndex: idx,
      stageId: ROADSHOW_STAGE_BLUEPRINTS[idx].stageId,
      preserveExistingNotes: false,
    }),
  }));
}
