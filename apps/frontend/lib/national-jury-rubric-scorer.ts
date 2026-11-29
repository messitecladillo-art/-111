/**
 * Seventeenth National Market Survey & Statistical Analysis Competition ("正大杯"第十七届国赛)
 * Official 100-Point Five-Dimension Jury Rubric Simulator & Gap Prescription Engine.
 *
 * Five Official Dimensions (15 + 20 + 30 + 20 + 15 = 100 points):
 *  1. `topic_framing`            — 选题价值与问题界定 (15 pts)
 *  2. `sampling_and_qc`          — 方案设计与抽样质控 (20 pts)
 *  3. `modeling_and_depth`       — 统计建模与实证深度 (30 pts)
 *  4. `action_and_pilot`         — 对策落地与试行闭环 (20 pts)
 *  5. `formatting_and_compliance`— 学术排版与双卷合规 (15 pts)
 *
 * Also enforces three One-Vote Veto (`一票否决硬伤`) gates:
 *  - `blind_review_leak`         — 盲审身份泄露
 *  - `main_volume_page_overflow` — 正本卷超出 65 页红线
 *  - `severe_method_fabrication` — 未披露模拟数据或伪造实证样本/失真检验值
 */

import {
  sectionProseText,
  type EditorContent,
} from './editor-model.ts';
import { extractInlineBoldAnchors } from './inline-emphasis.ts';
import { MAIN_PAGE_LIMIT } from './paper-layout.ts';
import type { Questionnaire } from './questionnaire.ts';
import { referenceNumbers } from './references.ts';
import {
  benchmarkReport,
  type BenchmarkCheck,
  type BenchmarkResult,
} from './report-benchmark.ts';
import type { BlueprintModule } from './report-blueprint.ts';
import { reportPart } from './report-format.ts';
import {
  DEFENSE_NOTE_SECTIONS,
  ROADSHOW_SLIDE_COUNT,
  ROADSHOW_STAGE_BLUEPRINTS,
  type RoadshowStageId,
} from './slide-deck-forger.ts';
import { normalizePaperProse } from './typography.ts';

export const NATIONAL_JURY_RUBRIC_SCHEMA = 'NationalJuryRubricScore/v1' as const;
export const JURY_EDITION = '第十七届' as const;
export const JURY_TOTAL_MAX_POINTS = 100 as const;
export const JURY_FIRST_PRIZE_BENCHMARK = 92 as const;
export const JURY_MAIN_PAGE_LIMIT = MAIN_PAGE_LIMIT;

export const JURY_RUBRIC_DIMENSION_IDS = [
  'topic_framing',
  'sampling_and_qc',
  'modeling_and_depth',
  'action_and_pilot',
  'formatting_and_compliance',
] as const;

export type JuryRubricDimensionId = (typeof JURY_RUBRIC_DIMENSION_IDS)[number];

export type JuryAdvisorId =
  | 'design'
  | 'evidence'
  | 'modeling'
  | 'figures'
  | 'writing'
  | 'delivery';

export const JURY_VETO_RULE_CODES = [
  'blind_review_leak',
  'main_volume_page_overflow',
  'severe_method_fabrication',
] as const;

export type JuryVetoRuleCode = (typeof JURY_VETO_RULE_CODES)[number];

export const JURY_AWARD_TIER_IDS = [
  'national_first_contender',
  'national_first_ready',
  'national_second',
  'national_third',
  'needs_remediation',
] as const;

export type JuryAwardTierId = (typeof JURY_AWARD_TIER_IDS)[number];

export type JuryAwardTierSpec = {
  readonly id: JuryAwardTierId;
  readonly label: string;
  readonly minScore: number;
  readonly maxScore: number;
  readonly summary: string;
};

export const JURY_AWARD_TIERS: readonly JuryAwardTierSpec[] = Object.freeze([
  {
    id: 'national_first_contender',
    label: '国一冲冠基准',
    minScore: 92,
    maxScore: 100,
    summary: '五维证据链、计量前提核验、分群靶向闭环与双卷盲审排版均达到全国一等奖暨总决赛冲冠水准。',
  },
  {
    id: 'national_first_ready',
    label: '国一稳健区间',
    minScore: 85,
    maxScore: 91.99,
    summary: '主体实证与抽样逻辑扎实，具备冲击全国一等奖实力，建议针对前列短板做精细化补强。',
  },
  {
    id: 'national_second',
    label: '国二竞争力区间',
    minScore: 75,
    maxScore: 84.99,
    summary: '调查框架与统计分析基本完整，但进阶机制核验、对策四要素量化或版面细节尚存扣分点。',
  },
  {
    id: 'national_third',
    label: '国三达标区间',
    minScore: 60,
    maxScore: 74.99,
    summary: '具备基础调查结构，需重点补齐抽样设计效应校准、构念信效度及可落地分群对策。',
  },
  {
    id: 'needs_remediation',
    label: '待整改补强',
    minScore: 0,
    maxScore: 59.99,
    summary: '存在一票否决硬伤或多项核心实证模块缺失，须优先清零合规红线并补齐基础证据链。',
  },
]);

export type JuryRubricSubCriterionSpec = {
  readonly id: string;
  readonly dimensionId: JuryRubricDimensionId;
  readonly label: string;
  readonly maxPoints: number;
  readonly effortCost: number;
  readonly advisorId: JuryAdvisorId;
  readonly checkIds: readonly string[];
  readonly blueprintNode?: string;
  readonly workspaceModule?: BlueprintModule;
  readonly prescriptionTitle: string;
  readonly prescriptionAction: string;
};

export type JuryRubricDimensionSpec = {
  readonly id: JuryRubricDimensionId;
  readonly index: number;
  readonly title: string;
  readonly shortLabel: string;
  readonly maxPoints: number;
  readonly advisorId: JuryAdvisorId;
  readonly description: string;
};

export const JURY_RUBRIC_DIMENSIONS: readonly JuryRubricDimensionSpec[] = Object.freeze([
  {
    id: 'topic_framing',
    index: 1,
    title: '选题价值与问题界定',
    shortLabel: '选题与界定',
    maxPoints: 15,
    advisorId: 'design',
    description: '考察现实决策张力、目标受众边界、文献演进切口及前哨预研向正式问卷构念的映射严密性。',
  },
  {
    id: 'sampling_and_qc',
    index: 2,
    title: '方案设计与抽样质控',
    shortLabel: '抽样与质控',
    maxPoints: 20,
    advisorId: 'evidence',
    description: '考察多阶段抽样框、样本量与设计效应 Deff 校准、预调查纯化、四阶清洗漏斗与分母对账。',
  },
  {
    id: 'modeling_and_depth',
    index: 3,
    title: '统计建模与实证深度',
    shortLabel: '建模与实证',
    maxPoints: 30,
    advisorId: 'modeling',
    description: '考察信效度与共同方法偏差、机制回归与前提诊断、异质性分群外生核验及出版级图表支撑。',
  },
  {
    id: 'action_and_pilot',
    index: 4,
    title: '对策落地与试行闭环',
    shortLabel: '对策与闭环',
    maxPoints: 20,
    advisorId: 'writing',
    description: '考察母洞察跨章贯通、靶向客群分群施策、四要素行动矩阵、试行止损指标与截面推论克制。',
  },
  {
    id: 'formatting_and_compliance',
    index: 5,
    title: '学术排版与双卷合规',
    shortLabel: '排版与合规',
    maxPoints: 15,
    advisorId: 'delivery',
    description: '考察单页黄金摘要、三线表与图表编号规范、正本 65 页红线、独立附录成册与双盲匿名零泄露。',
  },
]);

export type RoadshowSlideRubricMapping = {
  readonly slideIndex: number;
  readonly stageId: RoadshowStageId;
  readonly stageLabel: string;
  readonly dimensionId: JuryRubricDimensionId;
  readonly dimensionTitle: string;
  readonly dimensionMaxPoints: number;
  readonly slideRubricPoints: number;
  readonly badgeLabel: string;
};

export const ROADSHOW_SLIDE_RUBRIC_MAP: readonly RoadshowSlideRubricMapping[] = Object.freeze([
  {
    slideIndex: 1,
    stageId: 'cover_proposition',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[0].stageLabel,
    dimensionId: 'topic_framing',
    dimensionTitle: '选题价值与问题界定',
    dimensionMaxPoints: 15,
    slideRubricPoints: 7,
    badgeLabel: '选题价值与问题界定 · 7/15 分',
  },
  {
    slideIndex: 2,
    stageId: 'decision_tension',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[1].stageLabel,
    dimensionId: 'topic_framing',
    dimensionTitle: '选题价值与问题界定',
    dimensionMaxPoints: 15,
    slideRubricPoints: 8,
    badgeLabel: '选题价值与问题界定 · 8/15 分',
  },
  {
    slideIndex: 3,
    stageId: 'sampling_and_cleaning',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[2].stageLabel,
    dimensionId: 'sampling_and_qc',
    dimensionTitle: '方案设计与抽样质控',
    dimensionMaxPoints: 20,
    slideRubricPoints: 11,
    badgeLabel: '方案设计与抽样质控 · 11/20 分',
  },
  {
    slideIndex: 4,
    stageId: 'reliability_and_cmb',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[3].stageLabel,
    dimensionId: 'sampling_and_qc',
    dimensionTitle: '方案设计与抽样质控',
    dimensionMaxPoints: 20,
    slideRubricPoints: 9,
    badgeLabel: '方案设计与抽样质控 · 9/20 分',
  },
  {
    slideIndex: 5,
    stageId: 'attribution_and_model_pk',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[4].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionTitle: '统计建模与实证深度',
    dimensionMaxPoints: 30,
    slideRubricPoints: 12,
    badgeLabel: '统计建模与实证深度 · 12/30 分',
  },
  {
    slideIndex: 6,
    stageId: 'heterogeneity_segments',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[5].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionTitle: '统计建模与实证深度',
    dimensionMaxPoints: 30,
    slideRubricPoints: 10,
    badgeLabel: '统计建模与实证深度 · 10/30 分',
  },
  {
    slideIndex: 7,
    stageId: 'ipa_kano_priority',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[6].stageLabel,
    dimensionId: 'modeling_and_depth',
    dimensionTitle: '统计建模与实证深度',
    dimensionMaxPoints: 30,
    slideRubricPoints: 8,
    badgeLabel: '统计建模与实证深度 · 8/30 分',
  },
  {
    slideIndex: 8,
    stageId: 'four_element_action_matrix',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[7].stageLabel,
    dimensionId: 'action_and_pilot',
    dimensionTitle: '对策落地与试行闭环',
    dimensionMaxPoints: 20,
    slideRubricPoints: 11,
    badgeLabel: '对策落地与试行闭环 · 11/20 分',
  },
  {
    slideIndex: 9,
    stageId: 'pilot_and_stop_loss',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[8].stageLabel,
    dimensionId: 'action_and_pilot',
    dimensionTitle: '对策落地与试行闭环',
    dimensionMaxPoints: 20,
    slideRubricPoints: 9,
    badgeLabel: '对策落地与试行闭环 · 9/20 分',
  },
  {
    slideIndex: 10,
    stageId: 'inference_boundaries',
    stageLabel: ROADSHOW_STAGE_BLUEPRINTS[9].stageLabel,
    dimensionId: 'formatting_and_compliance',
    dimensionTitle: '学术排版与双卷合规',
    dimensionMaxPoints: 15,
    slideRubricPoints: 15,
    badgeLabel: '学术排版与双卷合规 · 15/15 分',
  },
]);

export function resolveRoadshowSlideRubric(
  slideIndexOrStageId: number | RoadshowStageId,
): RoadshowSlideRubricMapping {
  if (typeof slideIndexOrStageId === 'string') {
    const byStage = ROADSHOW_SLIDE_RUBRIC_MAP.find(m => m.stageId === slideIndexOrStageId);
    if (byStage) return byStage;
  }
  const idx =
    typeof slideIndexOrStageId === 'number' && Number.isFinite(slideIndexOrStageId)
      ? Math.max(0, Math.min(ROADSHOW_SLIDE_RUBRIC_MAP.length - 1, Math.floor(slideIndexOrStageId)))
      : 0;
  return ROADSHOW_SLIDE_RUBRIC_MAP[idx];
}

export const JURY_SUB_CRITERIA: readonly JuryRubricSubCriterionSpec[] = Object.freeze([
  // Dimension 1: topic_framing (5 + 5 + 5 = 15)
  {
    id: 'tf_decision_problem',
    dimensionId: 'topic_framing',
    label: '现实决策张力与目标对象锚定',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'design',
    checkIds: ['objectives'],
    blueprintNode: 'intro.background',
    prescriptionTitle: '聚焦现实决策张力并锁定具体服务主体与人群边界',
    prescriptionAction: '在绪论开篇交代宏观背景下微观受众的具体痛点反差，明确调查结果服务的决策部门或经营主体及纳入排除条件。',
  },
  {
    id: 'tf_literature_gap',
    dimensionId: 'topic_framing',
    label: '文献演进脉络与研究切口耦合',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'evidence',
    checkIds: ['references', 'citations', 'referenceVerification'],
    blueprintNode: 'intro.literature',
    prescriptionTitle: '补齐已核验文献述评并凝练本研究一手增量切口',
    prescriptionAction: '按主题脉络归纳既有文献共识与方法空白，确保正文顺序编码引用与参考文献表一一对应且逐条核实原文内容。',
  },
  {
    id: 'tf_outpost_construct_map',
    dimensionId: 'topic_framing',
    label: '前哨探索与正式问卷构念映射',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'design',
    checkIds: ['questionnaire', 'orphanNlpOrWordcloud'],
    workspaceModule: 'design',
    prescriptionTitle: '打通前哨访谈或公开文本高频议题向正式问卷题项的映射表',
    prescriptionAction: '将探索性访谈或公开文本提取的核心痛点显式映射为正式问卷潜变量构念与具体题号，杜绝孤立凑页的词云章节。',
  },

  // Dimension 2: sampling_and_qc (7 + 6 + 7 = 20)
  {
    id: 'sq_sampling_deff',
    dimensionId: 'sampling_and_qc',
    label: '多阶段抽样框与设计效应 Deff 校准',
    maxPoints: 7,
    effortCost: 1.0,
    advisorId: 'design',
    checkIds: ['sampling', 'sampleSize', 'samplingWording'],
    blueprintNode: 'design.sampling',
    prescriptionTitle: '规范推导样本量公式并交代设计效应 Deff 与抽样框边界',
    prescriptionAction: '列明置信水平、最大允许误差与设计效应 Deff 折算过程；非概率或配额样本如实陈述抽样方式，不混用简单随机抽样术语。',
  },
  {
    id: 'sq_instrument_pilot',
    dimensionId: 'sampling_and_qc',
    label: '量表操作化与预调查信效度纯化',
    maxPoints: 6,
    effortCost: 1.0,
    advisorId: 'design',
    checkIds: ['pilot', 'kanoUnpairedMeanMisuse', 'conjointFatigueOrNoOptout'],
    blueprintNode: 'data.pilot',
    workspaceModule: 'design',
    prescriptionTitle: '补充预调查小样本信效度纯化记录与特种题型防偏设计',
    prescriptionAction: '交代预调查样本量、Cronbach α 与 CITC 题项删改依据；如含 KANO 或联合分析，确保正反双向配对或设置无选择退出项。',
  },
  {
    id: 'sq_cleaning_denominators',
    dimensionId: 'sampling_and_qc',
    label: '四阶清洗漏斗与有效样本分母对账',
    maxPoints: 7,
    effortCost: 1.0,
    advisorId: 'evidence',
    checkIds: ['validRate', 'qualityControl', 'cleaning', 'denominators'],
    blueprintNode: 'data.cleaning',
    prescriptionTitle: '补全四阶答卷质量清洗漏斗、游程随机性检验与跨表分母对账',
    prescriptionAction: '完整披露初始回收量、时长与注意力核验剔除量、直线作答 SD = 0 筛查量、游程检验随机性结论及跳答子样本有效分母。',
  },

  // Dimension 3: modeling_and_depth (8 + 12 + 10 = 30)
  {
    id: 'md_psychometrics_baseline',
    dimensionId: 'modeling_and_depth',
    label: '信效度核验与测量尺度统计适配',
    maxPoints: 8,
    effortCost: 1.0,
    advisorId: 'modeling',
    checkIds: ['reliability', 'validity', 'tests', 'rankMedian', 'likertMeanImpute'],
    blueprintNode: 'data.testing',
    workspaceModule: 'analysis',
    prescriptionTitle: '夯实量表信效度、共同方法偏差核验与定序非参数检验适配',
    prescriptionAction: '报告 Cronbach α、CR/AVE 区分效度与同源偏差检验；定序或偏态分布数据优先配合中位数四分位距与非参数稳健检验，零均值插补。',
  },
  {
    id: 'md_attribution_diagnostics',
    dimensionId: 'modeling_and_depth',
    label: '进阶归因机制建模与计量前提核验',
    maxPoints: 12,
    effortCost: 1.0,
    advisorId: 'modeling',
    checkIds: [
      'methods',
      'models',
      'diagnostics',
      'oddsRatio',
      'nullResult',
      'heywoodAndSemFit',
      'completeSeparation',
      'moderationUncenteredVif',
      'didMissingParallelTrend',
      'ordinalMissingParallelTest',
    ],
    blueprintNode: 'drivers.model',
    workspaceModule: 'analysis',
    prescriptionTitle: '深化归因机制建模并补齐共线性、平行线或平行趋势等前提核验',
    prescriptionAction: '结合研究假设配置回归、结构方程、Bootstrap 中介或均值中心化调节简单斜率，如实报告效应量、95% 置信区间及模型前提检验。',
  },
  {
    id: 'md_heterogeneity_exhibits',
    dimensionId: 'modeling_and_depth',
    label: '异质性分群外生核验与出版级图表矩阵',
    maxPoints: 10,
    effortCost: 1.0,
    advisorId: 'figures',
    checkIds: [
      'clusterCircular',
      'fsqcaLowPriOrCausal',
      'psmCausalOrImbalance',
      'lpaLowEntropyOrTinyClass',
      'ipaCeilingCollapse',
      'figureCount',
      'tableCount',
      'traceable',
    ],
    blueprintNode: 'segments.cluster',
    workspaceModule: 'analysis',
    prescriptionTitle: '强化异质性客群外生行为交叉核验与高信息密度学术图表支撑',
    prescriptionAction: '聚类或潜在剖面须报告轮廓系数或 BIC/Entropy（>= 0.80 且最小类 >= 5%）并用未入模外生变量交叉印证，配齐代码绑定的三线表与矢量图。',
  },

  // Dimension 4: action_and_pilot (7 + 8 + 5 = 20)
  {
    id: 'ap_segment_targeting',
    dimensionId: 'action_and_pilot',
    label: '母洞察跨章贯通与靶向分群精准施策',
    maxPoints: 7,
    effortCost: 1.0,
    advisorId: 'writing',
    checkIds: ['findings', 'findingEvidence', 'segmentActionDisconnect', 'roboticChapterBridge'],
    prescriptionTitle: '贯通核心母洞察并紧扣前文异质性客群展开分群靶向施策',
    prescriptionAction: '消除机械报幕式章节过渡，将摘要与实证锁定的关键断点逐一对应至各细分人群，杜绝分群画像与对策建议两张皮。',
  },
  {
    id: 'ap_four_element_matrix',
    dimensionId: 'action_and_pilot',
    label: '四要素可执行行动矩阵与量化考核',
    maxPoints: 8,
    effortCost: 1.0,
    advisorId: 'writing',
    checkIds: ['findingActions', 'executable'],
    blueprintNode: 'conclusion.suggestions',
    prescriptionTitle: '按实证依据、具名主体、具体动作与量化指标四要素重构建议矩阵',
    prescriptionAction: '每条改进建议明确由哪类执行主体在何种场景采取何项具体举措，并给出可追踪的转化率、满意度或成本效益量化考核指标。',
  },
  {
    id: 'ap_boundary_restraint',
    dimensionId: 'action_and_pilot',
    label: '试行止损机制与横截面非强因果边界',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'writing',
    checkIds: ['limitations', 'causal', 'dynamicClaim', 'sampleExtrapolation', 'simulationRobust'],
    blueprintNode: 'conclusion.limits',
    prescriptionTitle: '审慎收束横截面统计关联表述并补齐小范围试行止损与局限声明',
    prescriptionAction: '将全篇强因果决定词软化为条件统计关联，明确样本抽样框外推边界、潜在遗漏变量局限及对策分阶段试行止损阈值。',
  },

  // Dimension 5: formatting_and_compliance (5 + 5 + 5 = 15)
  {
    id: 'fc_gold_abstract',
    dimensionId: 'formatting_and_compliance',
    label: '单页黄金摘要、扫视锚点与分号关键词',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'writing',
    checkIds: ['abstract', 'abstractPageLock', 'keywords'],
    blueprintNode: 'abstract',
    prescriptionTitle: '校准单页黄金摘要（900–1,020 字）并配置关键统计加粗扫视锚点',
    prescriptionAction: '按背景张力、抽样质控、建模发现与量化对策五步压缩摘要至单页黄金带，提炼 10–14 处核心结论加粗锚点与 3–5 个分号关键词。',
  },
  {
    id: 'fc_exhibits_and_refs',
    dimensionId: 'formatting_and_compliance',
    label: '三线表图题规范、公式编号与去代码残留',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'figures',
    checkIds: ['captions', 'figureReferences', 'formulas', 'numeric', 'referenceFormat', 'rawSoftwareToken'],
    prescriptionTitle: '统一表题在上图题在下编号规范并清零软件原始变量名残留',
    prescriptionAction: '核对全部三线表（顶底 1.5pt、栏目 0.75pt）与图表正文交叉引用，将 Cluster_1、VAR00001 等原始符号替换为中文学术构念名称。',
  },
  {
    id: 'fc_dual_volume_anonymity',
    dimensionId: 'formatting_and_compliance',
    label: '正本 65 页红线、独立附录成册与双盲零泄露',
    maxPoints: 5,
    effortCost: 1.0,
    advisorId: 'delivery',
    checkIds: [
      'length',
      'chapters',
      'unwritten',
      'paragraphs',
      'aiDisclosure',
      'reproducible',
      'simulated',
      'rawAppendixInMainBody',
    ],
    blueprintNode: 'appendix.ai',
    prescriptionTitle: '落实第十七届正本 65 页预算硬锁、独立附录分卷与双盲零泄露核验',
    prescriptionAction: '将原始问卷、变量编码簿、四阶清洗台账与智能辅助透明声明全部剥离至《独立附录与可复现材料卷》，清零校名与姓名身份线索。',
  },
]);

export type JuryVetoFlag = {
  code: JuryVetoRuleCode;
  title: string;
  detail: string;
  remedy: string;
  advisorId: JuryAdvisorId;
};

export type JurySubCriterionScore = {
  id: string;
  dimensionId: JuryRubricDimensionId;
  label: string;
  score: number;
  maxPoints: number;
  lostPoints: number;
  completionRate: number;
  failedCheckLabels: string[];
};

export type JuryDimensionScore = {
  id: JuryRubricDimensionId;
  index: number;
  title: string;
  shortLabel: string;
  advisorId: JuryAdvisorId;
  score: number;
  maxPoints: number;
  lostPoints: number;
  percentage: number;
  level: 'strong' | 'fair' | 'weak';
  summary: string;
  subCriteria: JurySubCriterionScore[];
};

export type JuryGapPrescription = {
  rank: number;
  id: string;
  dimensionId: JuryRubricDimensionId;
  dimensionTitle: string;
  advisorId: JuryAdvisorId;
  title: string;
  gapDetail: string;
  action: string;
  potentialGain: number;
  effortCost: number;
  leverageRate: number;
  isVetoFix: boolean;
  consultPrompt: string;
  blueprintNode?: string;
  workspaceModule?: BlueprintModule;
};

export type NationalJuryRubricResult = {
  schema: typeof NATIONAL_JURY_RUBRIC_SCHEMA;
  edition: typeof JURY_EDITION;
  rawTotalScore: number;
  totalScore: number;
  maxTotalScore: typeof JURY_TOTAL_MAX_POINTS;
  firstPrizeBenchmark: typeof JURY_FIRST_PRIZE_BENCHMARK;
  gapToFirstPrize: number;
  firstPrizeReady: boolean;
  vetoTriggered: boolean;
  vetoFlags: JuryVetoFlag[];
  tierId: JuryAwardTierId;
  tierLabel: string;
  tierSummary: string;
  dimensions: JuryDimensionScore[];
  topPrescriptions: JuryGapPrescription[];
  slideRubricMap: readonly RoadshowSlideRubricMapping[];
  headline: string;
};

export type ScoreJuryRubricOptions = {
  identityTerms?: readonly string[];
  mainPageLimit?: number;
};

const EXPLICIT_IDENTITY_RE =
  /(?:指导教师|指导老师|参赛队员|团队成员|成员姓名|作者姓名|参赛院校|所在高校|所属院校|学校名称|院系名称|联系邮箱|联系电话)\s*[:：]\s*(?!参赛调研团队|匿名脱敏|已匿名脱敏)[^\n，。；]{2,40}/u;

const STUDENT_ID_LEAK_RE = /(?:学号|工号|参赛编号)\s*[:：]?\s*(?!匿名脱敏)[A-Za-z0-9-]{6,18}/u;

const EDU_EMAIL_LEAK_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.edu(?:\.cn)?\b/iu;

const NAMED_UNIV_LEAK_RE =
  /(?:北京大学|清华大学|中国人民大学|复旦大学|上海交通大学|浙江大学|南京大学|武汉大学|中山大学|南开大学|天津大学|厦门大学|山东大学|四川大学|吉林大学|同济大学|东南大学|华中科技大学|西安交通大学|哈尔滨工业大学|北京师范大学|华东师范大学|中央财经大学|上海财经大学|对外经济贸易大学|中南财经政法大学|西南财经大学|东北财经大学|江西财经大学|首都经济贸易大学|浙江工商大学|北京工商大学|安徽工程大学|广东外语外贸大学|南京审计大学|浙江财经大学|山东财经大学|天津财经大学|山西财经大学|安徽财经大学|云南财经大学|贵州财经大学|河北经贸大学|重庆工商大学|湖南工商大学)/u;

const DEPT_LEAK_RE =
  /(?:(?:本校|我校|本院|我院|所在|所属|参赛)[\u4e00-\u9fa5]{0,6}(?:统计与数学学院|数学与统计学院|经济与管理学院|统计学院|经济学院|管理学院|商学院|数据科学学院|金融学院|会计学院|教务处|校团委)|(?<!受访|普通|同类|样本|全国|各地|省内|市内|高校)(?:统计与数学学院|数学与统计学院|经济与管理学院|数据科学学院))/u;

const AI_SAMPLE_FABRICATION_RE =
  /(?:利用|使用|通过|借助|调用)\s*(?:AI|人工智能|生成式工具|语言模型|智能工具|ChatGPT|DeepSeek)[^\n。；]{0,20}(?:生成|模拟|虚构|伪造|扮演|充当|合成)\s*(?:受访者|调查样本|问卷答卷|原始数据|实地样本)/iu;

const NEGATION_EXEMPTION_RE =
  /严禁|禁止|不得|切勿|杜绝|未曾|未使用|未出现|不存在|并未|均未|没有|不以|绝不|不可|防范|避免/u;

const IMPOSSIBLE_METRIC_RE =
  /(?:(?:Cronbach['’]?s?\s*(?:α|\\alpha|alpha)|信度系数)\s*[=＝]\s*(?:1(?:\.0+)?|0\.99[6-9])\b|\bR\s*(?:\^2|²)\s*[=＝]\s*1\.0+\b)/iu;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

function cleanRubricText(raw: string): string {
  return normalizePaperProse(raw)
    .replace(/\u3010([^\u3011]+)\u3011/gu, '（$1）')
    .replace(/[\u300c\u300e]/gu, '“')
    .replace(/[\u300d\u300f]/gu, '”')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/#[0-9A-Fa-f]{3,8}\b/gu, '')
    .replace(/\bQ\/A\b/gu, '问辩')
    .replace(/\bp\s*=\s*0\.000+\b/giu, 'p < 0.0001');
}

function estimateMainPagesQuick(content: EditorContent): number {
  const mainSections = content.report.filter(s => reportPart(s.title) !== 'appendix');
  if (mainSections.length === 0) return 0;
  let visibleChars = 0;
  let hasAbstract = false;
  let abstractChars = 0;
  let bodyChars = 0;
  let refSectionChars = 0;
  let exhibits = 0;
  let formulas = 0;

  for (const sec of mainSections) {
    const part = reportPart(sec.title);
    const chars = sectionProseText(sec)
      .replace(/\[\[引:[^\]]+\]\]/gu, '[1]')
      .replace(/\*\*([^*]+)\*\*/gu, '$1')
      .replace(/\s+/gu, '').length;
    const blocks = sec.blocks ?? [];
    exhibits += blocks.filter(b => b.kind === 'chart' || b.kind === 'table').length;
    formulas += blocks.filter(b => b.kind === 'formula').length;
    visibleChars += chars;
    if (part === 'abstract') {
      hasAbstract = true;
      abstractChars += chars;
    } else {
      if (part === 'references') refSectionChars += chars;
      bodyChars += chars;
    }
  }
  const citedCount = referenceNumbers(content).order.length;
  if (refSectionChars === 0 && citedCount > 0) {
    const refChars = citedCount * 58;
    visibleChars += refChars;
    bodyChars += refChars;
  }
  if (visibleChars === 0 && exhibits === 0 && formulas === 0) return 1;
  const frontPages = 2;
  const absPages = hasAbstract ? Math.max(1, Math.ceil(abstractChars / 1050)) : 0;
  const flowPages = bodyChars / 1050 + exhibits * 0.32 + formulas * 0.1;
  return Math.max(1, Math.ceil(frontPages + absPages + flowPages));
}

function detectContentBlindLeaks(
  content: EditorContent,
  customTerms: readonly string[] = [],
): string[] {
  const leaks: string[] = [];
  const checkStr = (where: string, text: string) => {
    if (!text) return;
    if (
      EXPLICIT_IDENTITY_RE.test(text) ||
      STUDENT_ID_LEAK_RE.test(text) ||
      EDU_EMAIL_LEAK_RE.test(text) ||
      NAMED_UNIV_LEAK_RE.test(text) ||
      DEPT_LEAK_RE.test(text) ||
      customTerms.some(t => t.trim().length >= 2 && text.includes(t.trim()))
    ) {
      leaks.push(where);
    }
  };
  checkStr('报告标题与副标题', `${content.title}\n${content.subtitle}`);
  for (const sec of content.report) {
    checkStr(`章节“${sec.title}”`, `${sec.title}\n${sectionProseText(sec)}\n${sec.source}`);
  }
  for (const [idx, slide] of content.slides.entries()) {
    const objTxt = (slide.objects ?? []).map(o => o.text).join('\n');
    checkStr(`路演第 ${idx + 1} 页`, `${slide.title}\n${slide.body}\n${slide.aside}\n${slide.notes}\n${objTxt}`);
  }
  return leaks;
}

function detectFabricationIssues(
  content: EditorContent | null,
  checkMap: ReadonlyMap<string, BenchmarkCheck>,
): string[] {
  const issues: string[] = [];
  const simCheck = checkMap.get('simulated');
  if (simCheck && simCheck.status === 'fail') {
    issues.push('分析快照含合成或教学模拟数据，但正文与附录未如实披露模拟数据边界');
  }
  if (!content) return issues;

  const results = content.quality?.results ?? [];
  const hasSim = results.some(r => r.classification === 'simulated');
  const fullText = content.report
    .map(s => `${s.title}\n${sectionProseText(s)}\n${s.source}`)
    .join('\n');
  if (hasSim && !/模拟数据|合成数据|教学模拟/u.test(fullText) && issues.length === 0) {
    issues.push('已登记模拟数据结果快照，但报告全文缺失模拟数据诚实声明');
  }

  for (const sentence of fullText.split(/[。\n！？!?；;]/u)) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (AI_SAMPLE_FABRICATION_RE.test(trimmed) && !NEGATION_EXEMPTION_RE.test(trimmed)) {
      issues.push('正文出现以生成式工具模拟或虚构受访者答卷样本的违规表述');
      break;
    }
    if (IMPOSSIBLE_METRIC_RE.test(trimmed) && !NEGATION_EXEMPTION_RE.test(trimmed)) {
      issues.push('正文出现信度系数 α >= 0.996 或 R² = 1.000 等违背实证常识的失真统计值');
      break;
    }
  }
  return issues;
}

function resolveTier(effectiveScore: number, vetoTriggered: boolean): JuryAwardTierSpec {
  if (vetoTriggered) {
    return JURY_AWARD_TIERS[JURY_AWARD_TIERS.length - 1];
  }
  for (const tier of JURY_AWARD_TIERS) {
    if (effectiveScore >= tier.minScore) return tier;
  }
  return JURY_AWARD_TIERS[JURY_AWARD_TIERS.length - 1];
}

function buildConsultPrompt(
  advisorName: string,
  dimensionTitle: string,
  prescriptionTitle: string,
  gapDetail: string,
  action: string,
): string {
  return cleanRubricText(
    `请以“${advisorName}”视角，针对第十七届国赛“${dimensionTitle}”评审维度中的待补强项“${prescriptionTitle}”（当前诊断：${gapDetail}），结合当前报告内容给出可直接落稿的修订方案：${action}`,
  );
}

const ADVISOR_DISPLAY_NAMES: Readonly<Record<JuryAdvisorId, string>> = {
  design: '调查设计顾问',
  evidence: '证据与引用顾问',
  modeling: '统计建模顾问',
  figures: '科研图表顾问',
  writing: '报告写作顾问',
  delivery: '成果交付顾问',
};

function computeJuryRubricCore(
  benchmark: BenchmarkResult | null,
  content: EditorContent | null,
  questionnaire: Questionnaire | null | undefined,
  options: ScoreJuryRubricOptions = {},
): NationalJuryRubricResult {
  const pageLimit = options.mainPageLimit ?? JURY_MAIN_PAGE_LIMIT;
  const checks = benchmark?.checks ?? [];
  const checkMap = new Map<string, BenchmarkCheck>(checks.map(c => [c.id, c]));

  // Detect One-Vote Veto flags
  const vetoFlags: JuryVetoFlag[] = [];
  if (content) {
    const blindLeaks = detectContentBlindLeaks(content, options.identityTerms ?? []);
    if (blindLeaks.length > 0) {
      vetoFlags.push({
        code: 'blind_review_leak',
        title: '双盲评审身份信息泄露',
        detail: `在${blindLeaks.slice(0, 3).join('、')}等 ${blindLeaks.length} 处检测到具名高校、院系、指导教师或学号邮箱线索。`,
        remedy: '导出前执行全文与独立附录卷盲审脱敏，并置空文档属性作者与单位字段。',
        advisorId: 'delivery',
      });
    }
    const mainPages = estimateMainPagesQuick(content);
    if (mainPages > pageLimit) {
      vetoFlags.push({
        code: 'main_volume_page_overflow',
        title: `正本卷预估超出 ${pageLimit} 页上限`,
        detail: `当前正本卷预估约 ${mainPages} 页，超出第十七届正本 ${pageLimit} 页硬红线（超约 ${mainPages - pageLimit} 页）。`,
        remedy: '使用双卷拆分引擎将完整调查问卷、变量编码簿、四阶清洗详表及补充检验剥离至《独立附录与可复现材料卷》。',
        advisorId: 'delivery',
      });
    }
  } else {
    const lenCheck = checkMap.get('length');
    if (lenCheck && lenCheck.status === 'fail' && /超过\s*65|超出/u.test(lenCheck.detail)) {
      vetoFlags.push({
        code: 'main_volume_page_overflow',
        title: `正本卷超出 ${pageLimit} 页上限`,
        detail: cleanRubricText(lenCheck.detail),
        remedy: '将原始问卷、变量编码簿与清洗台账拆入《独立附录与可复现材料卷》。',
        advisorId: 'delivery',
      });
    }
  }

  const fabIssues = detectFabricationIssues(content, checkMap);
  if (fabIssues.length > 0) {
    vetoFlags.push({
      code: 'severe_method_fabrication',
      title: '实证数据真实性或合成披露违规',
      detail: fabIssues.join('；'),
      remedy: '严格基于一手调查或公开统计数据重新登记分析快照；若含教学演示合成数据须在正文与附录显式诚实标注。',
      advisorId: 'evidence',
    });
  }

  // Score all 15 sub-criteria
  const subScoresById = new Map<string, JurySubCriterionScore>();
  const candidatePrescriptions: Omit<JuryGapPrescription, 'rank'>[] = [];

  // Prepend veto fixes as top-priority prescriptions
  for (const veto of vetoFlags) {
    const dimSpec = JURY_RUBRIC_DIMENSIONS.find(d =>
      veto.code === 'severe_method_fabrication'
        ? d.id === 'sampling_and_qc'
        : d.id === 'formatting_and_compliance',
    )!;
    const gain = veto.code === 'severe_method_fabrication' ? 15 : 10;
    candidatePrescriptions.push({
      id: `veto_${veto.code}`,
      dimensionId: dimSpec.id,
      dimensionTitle: dimSpec.title,
      advisorId: veto.advisorId,
      title: `清零一票否决项：${veto.title}`,
      gapDetail: veto.detail,
      action: veto.remedy,
      potentialGain: gain,
      effortCost: 0.5,
      leverageRate: round2(gain / 0.5),
      isVetoFix: true,
      consultPrompt: buildConsultPrompt(
        ADVISOR_DISPLAY_NAMES[veto.advisorId],
        dimSpec.title,
        veto.title,
        veto.detail,
        veto.remedy,
      ),
      blueprintNode: veto.code === 'main_volume_page_overflow' ? 'appendix.questionnaire' : undefined,
    });
  }

  for (const sub of JURY_SUB_CRITERIA) {
    const matchedChecks = sub.checkIds
      .map(id => checkMap.get(id))
      .filter((c): c is BenchmarkCheck => c !== undefined);
    const applicable = matchedChecks.filter(c => c.status !== 'na');

    let ratio = 0;
    const failedLabels: string[] = [];
    const failedDetails: string[] = [];

    if (checks.length === 0 && !content) {
      ratio = 0;
      failedLabels.push('尚未载入报告体检结果');
    } else if (applicable.length > 0) {
      const sum = applicable.reduce((acc, c) => acc + c.score, 0);
      ratio = sum / applicable.length;
      for (const c of applicable) {
        if (c.status === 'fail' || c.status === 'partial') {
          failedLabels.push(cleanRubricText(c.label));
          failedDetails.push(`${cleanRubricText(c.label)}（${cleanRubricText(c.detail)}）`);
        }
      }
    } else if (content) {
      // Fallback structural signal when all mapped checks are 'na' (e.g. lightweight custom draft)
      const totalChars = content.report.reduce((n, s) => n + sectionProseText(s).trim().length, 0);
      ratio = totalChars >= 4000 ? 0.85 : totalChars >= 1200 ? 0.55 : 0.2;
    }

    // Fine-grained content bonuses/penalties when full EditorContent is available
    if (content) {
      if (sub.id === 'sq_instrument_pilot' && questionnaire && questionnaire.questions.length >= 8) {
        ratio = Math.min(1, ratio + 0.06);
      }
      if (sub.id === 'fc_gold_abstract') {
        const absSec = content.report.find(s => reportPart(s.title) === 'abstract');
        if (absSec) {
          const anchors = extractInlineBoldAnchors(sectionProseText(absSec));
          if (anchors.length >= 8 && anchors.length <= 16) {
            ratio = Math.min(1, ratio + 0.04);
          } else if (ratio >= 0.95 && anchors.length === 0) {
            ratio = 0.88;
            failedLabels.push('摘要缺少关键发现加粗扫视锚点');
            failedDetails.push('摘要尚未配置 10–14 处关键统计量与结论加粗扫视锚点');
          }
        }
      }
      if (sub.id === 'fc_dual_volume_anonymity') {
        if (vetoFlags.some(v => v.code === 'blind_review_leak' || v.code === 'main_volume_page_overflow')) {
          ratio = Math.min(ratio, 0.25);
        }
      }
      if (sub.id === 'sq_cleaning_denominators') {
        if (vetoFlags.some(v => v.code === 'severe_method_fabrication')) {
          ratio = Math.min(ratio, 0.2);
        }
      }
    }

    ratio = Math.max(0, Math.min(1, ratio));
    const earned = round1(sub.maxPoints * ratio);
    const lost = round1(Math.max(0, sub.maxPoints - earned));

    subScoresById.set(sub.id, {
      id: sub.id,
      dimensionId: sub.dimensionId,
      label: sub.label,
      score: earned,
      maxPoints: sub.maxPoints,
      lostPoints: lost,
      completionRate: round2(ratio),
      failedCheckLabels: failedLabels,
    });

    if (lost >= 0.4) {
      const dimSpec = JURY_RUBRIC_DIMENSIONS.find(d => d.id === sub.dimensionId)!;
      const gapDetail =
        failedDetails.length > 0
          ? failedDetails.slice(0, 2).join('；')
          : `“${sub.label}”当前得分 ${earned}/${sub.maxPoints} 分，存在 ${lost} 分可提分空间`;
      candidatePrescriptions.push({
        id: sub.id,
        dimensionId: sub.dimensionId,
        dimensionTitle: dimSpec.title,
        advisorId: sub.advisorId,
        title: sub.prescriptionTitle,
        gapDetail,
        action: sub.prescriptionAction,
        potentialGain: lost,
        effortCost: sub.effortCost,
        leverageRate: round2(lost / sub.effortCost),
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES[sub.advisorId],
          dimSpec.title,
          sub.prescriptionTitle,
          gapDetail,
          sub.prescriptionAction,
        ),
        blueprintNode: sub.blueprintNode,
        workspaceModule: sub.workspaceModule,
      });
    }
  }

  // Build 5 dimension summaries
  const dimensions: JuryDimensionScore[] = JURY_RUBRIC_DIMENSIONS.map(dim => {
    const subs = JURY_SUB_CRITERIA.filter(s => s.dimensionId === dim.id).map(
      s => subScoresById.get(s.id)!,
    );
    const score = round1(
      Math.min(dim.maxPoints, subs.reduce((acc, item) => acc + item.score, 0)),
    );
    const lostPoints = round1(Math.max(0, dim.maxPoints - score));
    const percentage = Math.round((score / dim.maxPoints) * 100);
    const level: JuryDimensionScore['level'] =
      percentage >= 88 ? 'strong' : percentage >= 68 ? 'fair' : 'weak';
    const openIssues = subs.flatMap(s => s.failedCheckLabels);
    const summary =
      openIssues.length === 0
        ? `${dim.title}各项采分要素齐备（${score}/${dim.maxPoints} 分）。`
        : `待补强：${openIssues.slice(0, 3).join('、')}（可提 ${lostPoints} 分）。`;

    return {
      id: dim.id,
      index: dim.index,
      title: dim.title,
      shortLabel: dim.shortLabel,
      advisorId: dim.advisorId,
      score,
      maxPoints: dim.maxPoints,
      lostPoints,
      percentage,
      level,
      summary,
      subCriteria: subs,
    };
  });

  // If the report itself is near-perfect (>= 96), offer high-value Grand-Finals defense/roadshow polish prescriptions
  if (candidatePrescriptions.length < 5 && content) {
    const hasTenRoadshow =
      content.slides.length === ROADSHOW_SLIDE_COUNT &&
      content.slides.every(s => DEFENSE_NOTE_SECTIONS.every(h => s.notes.includes(h)));
    if (!hasTenRoadshow) {
      candidatePrescriptions.push({
        id: 'polish_roadshow_10_slides',
        dimensionId: 'formatting_and_compliance',
        dimensionTitle: '学术排版与双卷合规',
        advisorId: 'delivery',
        title: '锻造总决赛 10 页结论先行路演稿与四段式问辩手卡',
        gapDetail: `当前幻灯片共 ${content.slides.length} 页，尚未配齐标准 10 阶段路演分镜与逐页四段式评委追问备注`,
        action: '在报告分镜面板一键生成 10 页标准路演草案并导出第十七届双卷四件套交付压缩包，完成终审答辩预演。',
        potentialGain: 1.5,
        effortCost: 1.0,
        leverageRate: 1.5,
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES.delivery,
          '学术排版与双卷合规',
          '锻造总决赛 10 页路演稿与问辩手卡',
          '尚未同步 10 页标准路演与四段式防守备注',
          '依据当前正本十章实证结论提炼每页结论先行主标题、双栏对照要点及预判评委追问应答话术。',
        ),
      });
    }
    const hasAppendix = content.report.some(s => reportPart(s.title) === 'appendix');
    if (!hasAppendix) {
      candidatePrescriptions.push({
        id: 'polish_standalone_appendix_volume',
        dimensionId: 'formatting_and_compliance',
        dimensionTitle: '学术排版与双卷合规',
        advisorId: 'delivery',
        title: '汇编《独立附录与可复现材料卷》四柱支撑附件',
        gapDetail: '当前草稿尚未显式挂载独立附录章节，提交时需单独成册提供问卷、9 列编码簿与四阶清洗台账',
        action: '通过双卷四件套打包引擎自动剥离并汇编调查问卷、变量编码簿、四阶数据清洗台账与智能辅助透明披露。',
        potentialGain: 1.2,
        effortCost: 1.0,
        leverageRate: 1.2,
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES.delivery,
          '学术排版与双卷合规',
          '汇编独立附录与可复现材料卷',
          '缺少显式独立附录分卷章节',
          '生成符合第十七届盲审要求的问卷跳答说明、9 列变量编码簿、四阶清洗剔除台账与透明披露声明。',
        ),
        blueprintNode: 'appendix.questionnaire',
      });
    }
  }

  // Always provide Grand-Finals oral defense polish cards when fewer than 3 gap prescriptions remain
  if (candidatePrescriptions.length < 3) {
    const grandFinalsRehearsalCards: Omit<JuryGapPrescription, 'rank'>[] = [
      {
        id: 'polish_rehearsal_oral_boundary',
        dimensionId: 'action_and_pilot',
        dimensionTitle: '对策落地与试行闭环',
        advisorId: 'writing',
        title: '精炼总决赛现场问辩口径与横截面推论边界应答卡',
        gapDetail: '书面五维要素已达冲冠基准，现场问辩需严防口播滑向强因果决定词或优势比误读为发生概率倍数',
        action: '围绕内生性边界、非概率样本事后分层加权折算及对策试行止损阈值，逐题演练 90 秒定量防守应答话术。',
        potentialGain: 0.9,
        effortCost: 1.0,
        leverageRate: 0.9,
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES.writing,
          '对策落地与试行闭环',
          '精炼总决赛现场问辩口径与截面推论边界应答卡',
          '书面五维已达国一冲冠基准，需加固现场问辩高危红线防守',
          '针对评委高频追问的内生性、抽样代表性与对策投入产出测算，拟定三组严谨克制的定量防守应答话术。',
        ),
        blueprintNode: 'conclusion.limits',
      },
      {
        id: 'polish_rehearsal_model_robustness',
        dimensionId: 'modeling_and_depth',
        dimensionTitle: '统计建模与实证深度',
        advisorId: 'modeling',
        title: '复核主回归与分群模型替代设定敏感性备询表',
        gapDetail: '终审评委常追问控制变量增减、分群数 K 邻域切换或非参数替代检验下的核心结论稳健程度',
        action: '整理主效应在增减人口学控制项、异方差稳健标准误及子样本切分下的系数方向一致性备询摘要。',
        potentialGain: 0.7,
        effortCost: 1.0,
        leverageRate: 0.7,
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES.modeling,
          '统计建模与实证深度',
          '复核主回归与分群模型替代设定敏感性备询表',
          '书面模型前提齐备，可提前备妥替代设定敏感性口播摘要',
          '梳理当前核心实证模型在替代控制变量与子样本切分下的稳健性口径，供总决赛现场评委追问时即时援引。',
        ),
        blueprintNode: 'drivers.model',
        workspaceModule: 'analysis',
      },
      {
        id: 'polish_rehearsal_pilot_ledger',
        dimensionId: 'action_and_pilot',
        dimensionTitle: '对策落地与试行闭环',
        advisorId: 'delivery',
        title: '压实小范围试行 30 天监测台账与触发止损预案',
        gapDetail: '总决赛冲冠阶段高度看重对策建议在真实业务或治理场景中的最小可行试行成本与动态纠偏闭环',
        action: '按前两周基线摸底、中段双周过程核查与满月阈值复盘三阶段细化执行部门协同流程及止损回退条件。',
        potentialGain: 0.5,
        effortCost: 1.0,
        leverageRate: 0.5,
        isVetoFix: false,
        consultPrompt: buildConsultPrompt(
          ADVISOR_DISPLAY_NAMES.delivery,
          '对策落地与试行闭环',
          '压实小范围试行 30 天监测台账与触发止损预案',
          '建议矩阵已具四要素，可进一步细化试行期里程碑复盘节点',
          '结合报告分群靶向建议，拟定一份 30 天小范围试行监测里程碑与未达预期时的低成本止损调整方案。',
        ),
        blueprintNode: 'conclusion.suggestions',
      },
    ];
    for (const card of grandFinalsRehearsalCards) {
      if (candidatePrescriptions.length >= 3) break;
      if (!candidatePrescriptions.some(p => p.id === card.id)) {
        candidatePrescriptions.push(card);
      }
    }
  }

  // Sort prescriptions strictly descending: veto fixes first, then leverageRate desc, then potentialGain desc
  candidatePrescriptions.sort((a, b) => {
    if (a.isVetoFix !== b.isVetoFix) return a.isVetoFix ? -1 : 1;
    if (Math.abs(b.leverageRate - a.leverageRate) > 1e-6) return b.leverageRate - a.leverageRate;
    if (Math.abs(b.potentialGain - a.potentialGain) > 1e-6) return b.potentialGain - a.potentialGain;
    return a.id.localeCompare(b.id);
  });

  const topPrescriptions: JuryGapPrescription[] = candidatePrescriptions
    .slice(0, 5)
    .map((item, idx) => ({
      ...item,
      rank: idx + 1,
    }));

  const rawTotalScore = round1(
    Math.min(
      JURY_TOTAL_MAX_POINTS,
      dimensions.reduce((acc, d) => acc + d.score, 0),
    ),
  );
  const vetoTriggered = vetoFlags.length > 0;
  const totalScore = vetoTriggered ? round1(Math.min(rawTotalScore, 59.0)) : rawTotalScore;
  const tier = resolveTier(totalScore, vetoTriggered);
  const gapToFirstPrize = round1(Math.max(0, JURY_FIRST_PRIZE_BENCHMARK - totalScore));
  const firstPrizeReady = !vetoTriggered && totalScore >= JURY_FIRST_PRIZE_BENCHMARK;

  const headline = vetoTriggered
    ? `第十七届五维评审仿真：原始实力 ${rawTotalScore} 分，因触发 ${vetoFlags.length} 项一票否决硬伤降档为“${tier.label}”（${totalScore}/100 分），请优先执行第 1 条清零处方。`
    : firstPrizeReady
      ? `第十七届五维评审仿真：${totalScore}/100 分（达“${tier.label}” >= ${JURY_FIRST_PRIZE_BENCHMARK} 分基准），五维证据链与双卷合规齐备。`
      : `第十七届五维评审仿真：${totalScore}/100 分（拟评“${tier.label}”，距国一冲冠基准 ${JURY_FIRST_PRIZE_BENCHMARK} 分尚差 ${gapToFirstPrize} 分），优先落实前 ${topPrescriptions.length} 项高杠杆处方。`;

  return {
    schema: NATIONAL_JURY_RUBRIC_SCHEMA,
    edition: JURY_EDITION,
    rawTotalScore,
    totalScore,
    maxTotalScore: JURY_TOTAL_MAX_POINTS,
    firstPrizeBenchmark: JURY_FIRST_PRIZE_BENCHMARK,
    gapToFirstPrize,
    firstPrizeReady,
    vetoTriggered,
    vetoFlags,
    tierId: tier.id,
    tierLabel: tier.label,
    tierSummary: tier.summary,
    dimensions,
    topPrescriptions,
    slideRubricMap: ROADSHOW_SLIDE_RUBRIC_MAP,
    headline,
  };
}

/**
 * Primary deterministic 100-point five-dimension jury rubric scorer for `EditorContent` (+ optional `Questionnaire`).
 */
export function scoreNationalJuryRubric(
  content: EditorContent,
  questionnaire?: Questionnaire | null,
  options: ScoreJuryRubricOptions = {},
): NationalJuryRubricResult {
  const benchmark = benchmarkReport(content);
  return computeJuryRubricCore(benchmark, content, questionnaire, options);
}

/**
 * Lightweight companion scorer when a UI surface (e.g. `Advisors.tsx` fallback) holds only `BenchmarkResult | null`.
 */
export function scoreNationalJuryRubricFromBenchmark(
  benchmark: BenchmarkResult | null,
): NationalJuryRubricResult {
  return computeJuryRubricCore(benchmark, null, null, {});
}
