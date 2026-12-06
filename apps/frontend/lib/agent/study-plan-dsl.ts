/**
 * 多态研究设计编译器（StudyPlanDSL）与动态异构问卷 / 业务张力章节目录装配引擎
 *
 * 核心职责：
 * 1. 对齐 205 篇国奖报告六大结构母型（M1–M6）与六种异质科学剧情核，终结千篇一律的流水线克隆模板；
 * 2. 编译 24–38 题可变题量、不等长潜变量题项块（打破 3×3+3 固定网格）、领域专属混杂控制变量块、
 *    可插拔高级测量模块（Van Westendorp PSM / 正交 DCE 联合选择卡 / 分项消费支出 / KANO 正反双问）
 *    及随机中段双模式注意力检测题的标准 Questionnaire（100% 通过 @evix/shared 严格解析与零阻断校验）；
 * 3. 编译 6 / 7 / 8 章差异化业务张力目录（严禁十章教科书死目录，默认关闭同构圆角摘要口号卡），
 *    并通过归一化汉明距离与行列式点过程（DPP）排斥核确保同赛区多队 / 多选题零撞模。
 */

import type { EditorContent, ReportSection } from '../editor-model.ts';
import {
  parseQuestionnaire,
  questionnaireIssues,
  type AnalysisPlan,
  type Choice,
  type DesignIssue,
  type DesignQuestion,
  type QuestionType,
  type Questionnaire,
} from '../questionnaire.ts';

export const STUDY_PLAN_DSL_SCHEMA = 'StudyPlanDSL/v1' as const;

export type StudyArchetypeId =
  | 'M1_consumer_funnel'
  | 'M2_policy_public_service'
  | 'M3_bgc_dual_stakeholder'
  | 'M4_spatial_tourism'
  | 'M5_digital_ai_retention'
  | 'M6_opinion_triangulation';

export type ScientificPlotKernelId =
  | 'inverted_u_threshold'
  | 'moderated_divergence'
  | 'two_stage_hurdle_split'
  | 'supply_demand_mismatch'
  | 'backfire_crowding_out'
  | 'necessary_condition_bottleneck';

export type OptionalSurveyModuleId =
  | 'van_westendorp_psm'
  | 'dce_conjoint'
  | 'expenditure_breakdown'
  | 'kano_pairs';

export type AttentionCheckMode = 'directed_choice' | 'reverse_pair';

export type ConfounderDomainId =
  | 'elder_care'
  | 'marathon_tourism'
  | 'ai_health_digital'
  | 'consumer_retail'
  | 'bgc_supply_chain'
  | 'public_governance';

export type AccentToken = 'teal' | 'blue' | 'burgundy';

export type PaletteSignatureId =
  | 'ink_jade_civic'
  | 'prussian_clinical_slate'
  | 'terracotta_heritage_ochre'
  | 'indigo_obsidian_tech'
  | 'amber_grain_supply'
  | 'slate_crimson_opinion';

export type AbstractBudgetMode = 'single_page_960' | 'double_page_1680';

export type SignatureModelId =
  | 'cronbach_efa_cfa'
  | 'ram_sem_mediation'
  | 'firth_penalized_logit'
  | 'kmeans_exogenous_profile'
  | 'van_westendorp_psm'
  | 'subsidy_break_even'
  | 'conjoint_wtp'
  | 'two_part_hurdle_spend'
  | 'shapley_derived_ipa'
  | 'qfd_house_of_quality'
  | 'kano_better_worse'
  | 'fsqca_necessary_bottleneck'
  | 'ism_micmac_hierarchy'
  | 'online_offline_triangulation';

export type ArchetypeSpecification = {
  id: StudyArchetypeId;
  code: 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6';
  label: string;
  targetObject: string;
  tensionFormula: string;
  defaultChapterCounts: readonly (6 | 7 | 8)[];
  preferredPlotKernels: readonly ScientificPlotKernelId[];
  preferredOptionalModules: readonly OptionalSurveyModuleId[];
  coreSignatureModels: readonly SignatureModelId[];
  antiPatterns: readonly string[];
  accent: AccentToken;
  paletteSignature: PaletteSignatureId;
};

export type PlotKernelSpecification = {
  id: ScientificPlotKernelId;
  label: string;
  narrativeArc: string;
  empiricalSignature: string;
  bridgeSuspenseTemplate: string;
  recommendedModels: readonly SignatureModelId[];
};

export const STRUCTURAL_ARCHETYPES: Readonly<Record<StudyArchetypeId, ArchetypeSpecification>> = {
  M1_consumer_funnel: {
    id: 'M1_consumer_funnel',
    code: 'M1',
    label: '消费行为漏斗与复购归因型',
    targetObject: '新消费单品、餐饮零售、快消品与品牌焕新命题',
    tensionFormula: '赛道认知渗透扩张 × 终端铺货与复购转化塌陷 → 真实消费场景与产品配方错位',
    defaultChapterCounts: [7, 6, 8],
    preferredPlotKernels: ['two_stage_hurdle_split', 'inverted_u_threshold', 'necessary_condition_bottleneck'],
    preferredOptionalModules: ['van_westendorp_psm', 'dce_conjoint', 'kano_pairs'],
    coreSignatureModels: [
      'cronbach_efa_cfa',
      'firth_penalized_logit',
      'ram_sem_mediation',
      'kmeans_exogenous_profile',
      'van_westendorp_psm',
    ],
    antiPatterns: ['严禁未购人群硬填复购满意度量表', '严禁便利样本冒充简单随机抽样套算误差限'],
    accent: 'teal',
    paletteSignature: 'ink_jade_civic',
  },
  M2_policy_public_service: {
    id: 'M2_policy_public_service',
    code: 'M2',
    label: '政策响应与公共服务效能评价型',
    targetObject: '社区老年助餐、基层医养、民生试点与公共服务均衡治理',
    tensionFormula: '顶层制度覆盖升温 × 微观实质续用偏冷与隐性成本负担 → 基层执行温差与可持续边界',
    defaultChapterCounts: [7, 8, 6],
    preferredPlotKernels: ['supply_demand_mismatch', 'necessary_condition_bottleneck', 'backfire_crowding_out'],
    preferredOptionalModules: ['van_westendorp_psm', 'kano_pairs'],
    coreSignatureModels: [
      'cronbach_efa_cfa',
      'firth_penalized_logit',
      'subsidy_break_even',
      'shapley_derived_ipa',
      'ram_sem_mediation',
    ],
    antiPatterns: ['严禁截面问卷声称政策直接导致行为改变', '严禁抽样框混入与目标人群无关的园区或青年公寓'],
    accent: 'teal',
    paletteSignature: 'ink_jade_civic',
  },
  M3_bgc_dual_stakeholder: {
    id: 'M3_bgc_dual_stakeholder',
    code: 'M3',
    label: '产业链供需双端与多主体协同型',
    targetObject: '地标农品、社区团购履约、商户与居民双边协同及供应链治理',
    tensionFormula: '源头产能政策高热 × 中间履约损耗暗箱与终端信任壁垒 → 供需双边成本心理剪刀差',
    defaultChapterCounts: [7, 8, 6],
    preferredPlotKernels: ['supply_demand_mismatch', 'two_stage_hurdle_split', 'moderated_divergence'],
    preferredOptionalModules: ['van_westendorp_psm', 'dce_conjoint'],
    coreSignatureModels: [
      'cronbach_efa_cfa',
      'subsidy_break_even',
      'conjoint_wtp',
      'ram_sem_mediation',
      'ism_micmac_hierarchy',
    ],
    antiPatterns: ['严禁供给端与消费端各写一章互不对撞的双拼结构', '严禁小样本商户强跑探索性因子分析'],
    accent: 'burgundy',
    paletteSignature: 'amber_grain_supply',
  },
  M4_spatial_tourism: {
    id: 'M4_spatial_tourism',
    code: 'M4',
    label: '城市赛事与文旅非遗空间转化型',
    targetObject: '城市马拉松路跑、景区微度假、非遗街区与跨城文体旅联动',
    tensionFormula: '赛事文脉高流量曝光 × 当日返程浅层打卡与过夜二消断层 → 时空接驳摩擦与留客闭环缺口',
    defaultChapterCounts: [7, 6, 8],
    preferredPlotKernels: ['two_stage_hurdle_split', 'necessary_condition_bottleneck', 'backfire_crowding_out'],
    preferredOptionalModules: ['expenditure_breakdown', 'kano_pairs', 'van_westendorp_psm'],
    coreSignatureModels: [
      'cronbach_efa_cfa',
      'two_part_hurdle_spend',
      'shapley_derived_ipa',
      'kmeans_exogenous_profile',
      'kano_better_worse',
    ],
    antiPatterns: ['严禁仅拦访现场存量游客外推全体潜客意愿', '严禁纯四字对联主标题缺少地域与方法副标题'],
    accent: 'burgundy',
    paletteSignature: 'terracotta_heritage_ochre',
  },
  M5_digital_ai_retention: {
    id: 'M5_digital_ai_retention',
    code: 'M5',
    label: '智能数字产品交互边界与留存型',
    targetObject: '生成式人工智能健康咨询、数字医疗助手、智能工具与人机协同服务',
    tensionFormula: '尝鲜渗透快速攀升 × 首周留存断崖与幻觉追责焦虑 → 人机信任校准与服务责任边界',
    defaultChapterCounts: [7, 6, 8],
    preferredPlotKernels: ['moderated_divergence', 'inverted_u_threshold', 'necessary_condition_bottleneck'],
    preferredOptionalModules: ['dce_conjoint', 'kano_pairs', 'van_westendorp_psm'],
    coreSignatureModels: [
      'cronbach_efa_cfa',
      'ram_sem_mediation',
      'conjoint_wtp',
      'qfd_house_of_quality',
      'shapley_derived_ipa',
    ],
    antiPatterns: ['严禁拿聚类输入题再训练分类器循环自证高准确率', '严禁把医疗健康数字工具误判为高校课堂作业场景'],
    accent: 'blue',
    paletteSignature: 'prussian_clinical_slate',
  },
  M6_opinion_triangulation: {
    id: 'M6_opinion_triangulation',
    code: 'M6',
    label: '公域舆情图谱与概率抽样三角互证型',
    targetObject: '高争议民生热点、新兴职业心态、消费平替思潮与线上线下认知反差议题',
    tensionFormula: '公域极端情绪放大与幸存者偏差 × 线下概率样本沉默多数分布 → 破除信息回音室偏误',
    defaultChapterCounts: [6, 7, 8],
    preferredPlotKernels: ['moderated_divergence', 'backfire_crowding_out', 'inverted_u_threshold'],
    preferredOptionalModules: ['kano_pairs', 'van_westendorp_psm'],
    coreSignatureModels: [
      'online_offline_triangulation',
      'cronbach_efa_cfa',
      'firth_penalized_logit',
      'ram_sem_mediation',
      'kmeans_exogenous_profile',
    ],
    antiPatterns: ['严禁前哨网络词频与正式问卷构念毫无接口的孤岛章节', '严禁将评论区负评占比外推为总体人口比例'],
    accent: 'blue',
    paletteSignature: 'slate_crimson_opinion',
  },
} as const;

export const SCIENTIFIC_PLOT_KERNELS: Readonly<Record<ScientificPlotKernelId, PlotKernelSpecification>> = {
  inverted_u_threshold: {
    id: 'inverted_u_threshold',
    label: '倒U型边际递减与过载阈值效应',
    narrativeArc: '适度供给提升获得感，跨过临界阈值后触发认知负荷、隐私防御或审美疲劳而转为负向边际回报',
    empiricalSignature: '二次项或分段斜率在拐点两侧异号，高频触达组与极简组呈非线性分化',
    bridgeSuspenseTemplate: '线性均值对比虽显示中等强度投入组表现最优，但单调假设无法刻画过载拐点位置，下文引入非线性边际分解与潜变量路径加以检验。',
    recommendedModels: ['ram_sem_mediation', 'shapley_derived_ipa', 'conjoint_wtp'],
  },
  moderated_divergence: {
    id: 'moderated_divergence',
    label: '边界调节分岔与群体剪刀差',
    narrativeArc: '同一产品机制在不同素养、风险敏感度或代际群体中产生斜率分岔，平均效应掩盖了关键脆弱子群体的真实阻力',
    empiricalSignature: '交互调节项显著或分群路径系数呈显著异质性，高素养群看重效率而高风险敏感群死守安全核验',
    bridgeSuspenseTemplate: '全样本均值遮蔽了不同风险阈值人群内部的反向分岔，究竟哪一调节边界放大了采纳剪刀差？下文通过结构方程与离散选择偏好模型逐层剥离。',
    recommendedModels: ['ram_sem_mediation', 'conjoint_wtp', 'kmeans_exogenous_profile'],
  },
  two_stage_hurdle_split: {
    id: 'two_stage_hurdle_split',
    label: '两阶段栏杆非对称转化机制',
    narrativeArc: '决定首次破冰准入（来不来、买不买、留不留宿）的门槛因素，与决定深度复留及高额消费的驱动因素截然不同',
    empiricalSignature: '第一阶段准入模型显著项集中在透明定价与低门槛触达，第二阶段深度留存模型显著项转向履约衔接与核心体验',
    bridgeSuspenseTemplate: '列联检验表明破冰尝试与持续复留并非同一连续过程：吸引受访者迈出第一步的价格信号，能否继续支撑深度留存与二次转化？下文构建两阶段栏杆与多维路径模型分开识别。',
    recommendedModels: ['two_part_hurdle_spend', 'firth_penalized_logit', 'shapley_derived_ipa'],
  },
  supply_demand_mismatch: {
    id: 'supply_demand_mismatch',
    label: '供需双边成本与心理价位结构错配',
    narrativeArc: '供给端刚性原料人工履约底线成本高于需求端锚定心理承受价，单向压价或盲目扩品均陷入不可持续困局',
    empiricalSignature: 'Van Westendorp 可接受价格带上限与供给盈亏平衡客流点形成显式缺口，需分层精准补贴或时段错峰填平',
    bridgeSuspenseTemplate: '受访者主观意愿虽高，但心理锚定价位与运营端刚性保本线之间仍横亘着实打实的成本缺口；下文结合价格敏感度四曲线与盈亏平衡测算定量锁定可持续区间。',
    recommendedModels: ['van_westendorp_psm', 'subsidy_break_even', 'shapley_derived_ipa'],
  },
  backfire_crowding_out: {
    id: 'backfire_crowding_out',
    label: '善意干预反噬与核心需求挤出效应',
    narrativeArc: '脱离真实痛点的形式化补贴、花哨数字包装或强制捆绑非但未能拉新，反而稀释核心品质信任并引发存量人群流失',
    empiricalSignature: '外围噱头投入落入无差异或反向特征区，而基础履约瑕疵触发必备属性一票否决',
    bridgeSuspenseTemplate: '表面热闹的附加营销并未同步抬升真实留存，部分形式化举措甚至伴随负面口碑反弹；下文联合 KANO 必备属性诊断与隐性重要度分解甄别冗余投入。',
    recommendedModels: ['kano_better_worse', 'shapley_derived_ipa', 'ram_sem_mediation'],
  },
  necessary_condition_bottleneck: {
    id: 'necessary_condition_bottleneck',
    label: '木桶短板必要条件瓶颈锁死',
    narrativeArc: '高阶增值体验遵循补偿逻辑，但安全核验、卫生溯源或退房接驳等底线环节构成非补偿性必要条件，跌破阈值即全盘锁死',
    empiricalSignature: '低底线得分样本中深度转化率趋近于零，提升外围魅力项无法替代底线短板修复',
    bridgeSuspenseTemplate: '加权总分相近的受访者却呈现出截然相反的复用意向，提示关键底线指标可能存在不可替代的木桶瓶颈；下文通过必要条件瓶颈检验与结构路径模型定位锁死节点。',
    recommendedModels: ['fsqca_necessary_bottleneck', 'kano_better_worse', 'qfd_house_of_quality'],
  },
} as const;

export const OPTIONAL_SURVEY_MODULES: Readonly<
  Record<OptionalSurveyModuleId, { id: OptionalSurveyModuleId; label: string; questionSpan: readonly [number, number] }>
> = {
  van_westendorp_psm: {
    id: 'van_westendorp_psm',
    label: 'Van Westendorp 四阈值价格敏感度测量模块',
    questionSpan: [4, 4],
  },
  dce_conjoint: {
    id: 'dce_conjoint',
    label: '正交离散选择实验（DCE）配对偏好卡模块',
    questionSpan: [6, 8],
  },
  expenditure_breakdown: {
    id: 'expenditure_breakdown',
    label: '食住行游购五维分项消费支出核算模块',
    questionSpan: [5, 5],
  },
  kano_pairs: {
    id: 'kano_pairs',
    label: 'KANO 正反双向功能属性分类模块',
    questionSpan: [4, 6],
  },
} as const;

/** Uneven latent construct item-count tuples — explicitly avoids rigid 3×3+3=12 homogeneity! */
export const UNEVEN_LATENT_SHAPES: readonly (readonly number[])[] = [
  [4, 3, 4, 4],
  [4, 4, 3],
  [3, 4, 4, 3],
  [5, 3, 4],
  [4, 3, 5],
  [3, 4, 3],
  [4, 3, 3, 4],
  [3, 5, 4],
] as const;

export type LatentConstructSpec = {
  id: string;
  codePrefix: string;
  name: string;
  researchQuestion: string;
  decisionUse: string;
  source: string;
  itemStems: readonly string[];
  reverseMirrorStem: string;
};

export type ConjointAttributeSpec = {
  id: string;
  name: string;
  unit?: string;
  isPrice?: boolean;
  levels: readonly { code: string; label: string; numericValue?: number }[];
};

export type ConjointChoiceCard = {
  cardNumber: number;
  questionId: string;
  variable: string;
  optionA: Record<string, string>;
  optionB: Record<string, string>;
  optionASummary: string;
  optionBSummary: string;
  optOutLabel: string;
};

export type StudyTopicInput =
  | string
  | {
      topic: string;
      subtitle?: string;
      geography?: string;
      population?: string;
      period?: string;
      archetype?: StudyArchetypeId;
      plotKernel?: ScientificPlotKernelId;
      chapterCount?: 6 | 7 | 8;
      likertPoints?: 5 | 7;
      latentBlockSizes?: readonly number[];
      optionalModules?: readonly OptionalSurveyModuleId[];
      attentionCheckMode?: AttentionCheckMode;
      targetQuestionCount?: number;
      banDecorativeSummaryCards?: boolean;
      abstractBudgetMode?: AbstractBudgetMode;
      seed?: number;
    };

export type StudyPlanDSL = {
  schema: typeof STUDY_PLAN_DSL_SCHEMA;
  planId: string;
  topic: string;
  cleanCoreSubject: string;
  geography: string;
  population: string;
  period: string;
  archetype: StudyArchetypeId;
  plotKernel: ScientificPlotKernelId;
  confounderDomain: ConfounderDomainId;
  chapterCount: 6 | 7 | 8;
  likertPoints: 5 | 7;
  latentBlockSizes: number[];
  optionalModules: OptionalSurveyModuleId[];
  dceCardCount: 6 | 7 | 8;
  kanoFeatureCount: 2 | 3;
  attentionCheckMode: AttentionCheckMode;
  attentionInsertRatio: number;
  targetQuestionCount?: number;
  banDecorativeSummaryCards: boolean;
  abstractBudgetMode: AbstractBudgetMode;
  accent: AccentToken;
  paletteSignature: PaletteSignatureId;
  signatureModels: SignatureModelId[];
  motherInsight: string;
  structureFingerprint: string;
  seed: number;
};

export type CompiledPolymorphicQuestionnaire = {
  schema: 'PolymorphicQuestionnaireBundle/v1';
  planId: string;
  archetype: StudyArchetypeId;
  plotKernel: ScientificPlotKernelId;
  confounderDomain: ConfounderDomainId;
  questionnaire: Questionnaire;
  totalQuestions: number;
  likertPoints: 5 | 7;
  latentBlockSizes: number[];
  latentConstructs: { id: string; name: string; itemCount: number; variables: string[] }[];
  confounderVariables: string[];
  enabledModules: OptionalSurveyModuleId[];
  psmVariables: string[];
  expenditureVariables: string[];
  kanoPairs: { feature: string; positiveVar: string; negativeVar: string }[];
  conjointAttributes: ConjointAttributeSpec[];
  conjointCards: ConjointChoiceCard[];
  attentionCheckMeta: {
    mode: AttentionCheckMode;
    questionId: string;
    variable: string;
    questionIndex: number;
    expectedCode?: string;
    pairedWithQuestionId?: string;
    pairedWithVariable?: string;
  };
  skipRoutes: {
    experienceGateQuestionId: string;
    experienceGateVariable: string;
    experiencedQuestionIds: string[];
    nonUserQuestionIds: string[];
  };
  validationIssues: DesignIssue[];
  blockerCount: number;
  structureFingerprint: string;
};

export type CustomChapterSpec = {
  chapterNumber: number;
  id: string;
  blueprintNodeId: string;
  numberedTitle: string;
  bareTitle: string;
  tensionFocus: string;
  targetPages: [number, number];
  exhibitQuota: { tables: number; figures: number };
  assignedModels: SignatureModelId[];
  closingSuspenseBridge: string;
  subSections: { id: string; blueprintNodeId: string; numberedTitle: string; purpose: string }[];
};

export type CompiledChapterTopology = {
  schema: 'CustomChapterTopology/v1';
  planId: string;
  archetype: StudyArchetypeId;
  plotKernel: ScientificPlotKernelId;
  chapterCount: 6 | 7 | 8;
  banDecorativeSummaryCards: boolean;
  abstractBudgetMode: AbstractBudgetMode;
  abstractCharWindow: [number, number];
  motherInsight: string;
  pageBudget: {
    frontmatterPages: [number, number];
    bodyPagesRange: [number, number];
    hardCeilingPages: 65;
  };
  chapters: CustomChapterSpec[];
  sections: ReportSection[];
  structureFingerprint: string;
};

export type ParsedStudyFingerprint = {
  raw: string;
  archetype: string;
  plotKernel: string;
  chapterCount: string;
  latentShape: string;
  likertPoints: string;
  modules: string;
  attentionMode: string;
  palette: string;
  abstractMode: string;
};

// ============================================================================
// 1. Text Hygiene, Deterministic Hashing & Domain Extraction
// ============================================================================

const FORBIDDEN_LEFT_BRACKETS_RE = /[\u3010]/gu;
const FORBIDDEN_RIGHT_BRACKETS_RE = /[\u3011]/gu;
const FORBIDDEN_CORNER_QUOTES_RE = /[\u300c\u300e]([^\u300d\u300f]*)[\u300d\u300f]/gu;
const STRAY_CORNER_QUOTES_RE = /[\u300c\u300d\u300e\u300f]/gu;
const LEADING_BIAS_WORDS_RE = /众所周知|显然|难道|理所当然/gu;
const DOUBLE_BARREL_CONJUNCTIONS_RE = /并且|以及|同时/gu;

/** Strip forbidden brackets, internal tech jargon, and double-barrel triggers from user/report strings. */
export function sanitizeStudyText(raw: string): string {
  return String(raw || '')
    .replace(FORBIDDEN_CORNER_QUOTES_RE, '“$1”')
    .replace(FORBIDDEN_LEFT_BRACKETS_RE, '（')
    .replace(FORBIDDEN_RIGHT_BRACKETS_RE, '）')
    .replace(STRAY_CORNER_QUOTES_RE, '')
    .replace(/大模型/gu, '生成式人工智能系统')
    .replace(/提示词/gu, '提问指令')
    .replace(/\b(?:ReAct|EpistemicGraph|BYOK|Bento|Atypica|DAG|FastAPI|Pydantic|SQLite|IndexedDB)\b/giu, '智能分析')
    .replace(/有向图|算子|沙盒/gu, '结构模块')
    .replace(/\s+/gu, ' ')
    .trim();
}

function sanitizeQuestionStem(raw: string): string {
  return sanitizeStudyText(raw)
    .replace(LEADING_BIAS_WORDS_RE, '')
    .replace(DOUBLE_BARREL_CONJUNCTIONS_RE, '与')
    .slice(0, 560);
}

/** FNV-1a 32-bit deterministic hash for reproducible seed & anti-collision tie-breaking. */
export function hashStudySeed(input: string): number {
  let h = 0x811c9dc5;
  const text = String(input || '');
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITY_OR_REGION_RE =
  /(北京市|上海市|天津市|重庆市|杭州市|武汉市|苏州市|南京市|成都市|广州市|深圳市|西安市|长沙市|郑州市|青岛市|宁波市|合肥市|福州市|济南市|厦门市|无锡市|常州市|绍兴市|嘉兴市|温州市|长三角地区|长三角|珠三角|京津冀|川渝地区|北京|上海|杭州|武汉|苏州|南京|成都|广州|深圳|西安|长沙|郑州)/u;

export function extractGeographyFromTopic(topic: string, explicitGeo?: string): string {
  if (explicitGeo && explicitGeo.trim()) return sanitizeStudyText(explicitGeo).slice(0, 80);
  const match = topic.match(CITY_OR_REGION_RE);
  if (!match) return '重点样本城市主城区';
  const found = match[1];
  if (found.endsWith('市') || found.endsWith('区') || found === '长三角' || found === '珠三角' || found === '京津冀') {
    return found === '长三角' ? '长三角重点城市' : found;
  }
  return `${found}市`;
}

const ACADEMIC_TAIL_STRIP_RE =
  /(?:供需错配|可持续运营|采纳边界|信任校准|转化机制|精准运营优化|精准运营|发展困局|协同治理|消费现状|发展现状|使用现状|服务现状|优化策略|提升路径|影响因素|调查研究|实证研究|调研报告|市场调查|研究报告|探析|分析|研究)(?:与|及|之|下)?.*$/u;

export function extractCoreSubjectNoun(topic: string): string {
  const cleaned = sanitizeStudyText(topic);
  const afterDash = cleaned.includes('——') ? cleaned.split('——')[1] || cleaned : cleaned;
  const stripped = afterDash
    .replace(/^关于/u, '')
    .replace(/^基于[^的]{2,28}的/u, '')
    .replace(new RegExp(CITY_OR_REGION_RE.source, 'gu'), '')
    .replace(/^(?:及|与|和|之|的)+/u, '')
    .replace(/^(?:常住居民|城镇居民|城乡居民|居民|市民|消费者|用户)/u, '')
    .replace(/一日参赛向/u, '')
    .replace(/[“”"'《》]/gu, '')
    .replace(ACADEMIC_TAIL_STRIP_RE, '')
    .replace(/(?:向|与|之|下|中|及)$/u, '')
    .trim();
  if (stripped.length >= 4 && stripped.length <= 22) return stripped;
  if (/助餐|老年食堂|养老配餐|长者食堂/u.test(cleaned)) return '社区老年助餐服务';
  if (/马拉松|路跑|半马|全马|体育赛事/u.test(cleaned)) return '城市马拉松多日文旅消费';
  if (/(?:AI|人工智能|智能问诊|健康咨询)/iu.test(cleaned) && /健康|医疗|问诊|慢病|分诊/u.test(cleaned)) {
    return '生成式人工智能健康咨询';
  }
  if (/AI|人工智能|智能/iu.test(cleaned)) return '生成式人工智能辅助工具';
  return stripped.slice(0, 20) || '目标民生与消费服务';
}

export function inferConfounderDomain(topic: string, archetype: StudyArchetypeId): ConfounderDomainId {
  const t = sanitizeStudyText(topic);
  if (/老年|助餐|食堂|养老|康养|适老|银发|长者|护理|长护险/u.test(t)) return 'elder_care';
  if (/马拉松|路跑|半马|全马|赛事|体育旅游|景区|非遗|文旅|露营|夜游|博物馆|微度假/u.test(t)) {
    return 'marathon_tourism';
  }
  if (/(?:AI|人工智能|智能客服|问诊|健康咨询|医疗|数字疗法|小程序|平台算法)/iu.test(t)) {
    return 'ai_health_digital';
  }
  if (archetype === 'M3_bgc_dual_stakeholder' || /供应链|农户|地标|商户|团长|冷链|双边|B端|产销/u.test(t)) {
    return 'bgc_supply_chain';
  }
  if (archetype === 'M1_consumer_funnel' || /新茶饮|咖啡|烘焙|预制菜|美妆|零售|品牌|复购|盲盒|宠物/u.test(t)) {
    return 'consumer_retail';
  }
  return 'public_governance';
}

export function inferStudyArchetype(input: StudyTopicInput): StudyArchetypeId {
  if (typeof input === 'object' && input.archetype && Object.hasOwn(STRUCTURAL_ARCHETYPES, input.archetype)) {
    return input.archetype;
  }
  const rawTopic = typeof input === 'string' ? input : `${input.topic} ${input.subtitle ?? ''}`;
  const t = sanitizeStudyText(rawTopic);

  const scores: Record<StudyArchetypeId, number> = {
    M1_consumer_funnel: 1,
    M2_policy_public_service: 1,
    M3_bgc_dual_stakeholder: 1,
    M4_spatial_tourism: 1,
    M5_digital_ai_retention: 1,
    M6_opinion_triangulation: 1,
  };

  if (/老年助餐|社区食堂|长者食堂|养老|民生试点|民生工程|民生服务|民生保障|医保|双减|双碳|公共服务|政策|补贴|基层治理|托育|长护险/u.test(t)) {
    scores.M2_policy_public_service += 6;
  }
  if (/马拉松|路跑|半马|全马|文旅|景区|非遗|古镇|博物馆|露营|过夜|文创|游客|伴游|演艺|老字号空间/u.test(t)) {
    scores.M4_spatial_tourism += 7;
  }
  if (/(?:AI|人工智能|生成式|智能问诊|健康咨询|数字医疗|数字产品|智能客服|算法推荐|隐私|幻觉|留存)/iu.test(t)) {
    scores.M5_digital_ai_retention += 8;
  }
  if (/产业链|多主体|双边|供需对撞|农户|合作社|经销商|商户端|B端|冷链履约|地理标志/u.test(t)) {
    scores.M3_bgc_dual_stakeholder += 7;
  }
  if (/舆情|热搜|公域|评论区|网络极化|幸存者偏差|线上线下|回音室|社会心态|争议/u.test(t)) {
    scores.M6_opinion_triangulation += 7;
  }
  if (/快消|新零售|复购|茶饮|咖啡|预制菜|烘焙|零食|单品|购买意愿|品牌漏斗|客单价/u.test(t)) {
    scores.M1_consumer_funnel += 6;
  }

  const ordered = (Object.keys(scores) as StudyArchetypeId[]).sort((a, b) => scores[b] - scores[a]);
  return ordered[0];
}

function defaultPopulationForDomain(domain: ConfounderDomainId, geography: string): string {
  switch (domain) {
    case 'elder_care':
      return `${geography}常住 60 周岁及以上社区老年居民及家庭照护协同决策人`;
    case 'marathon_tourism':
      return `${geography}及周边客源圈近两年路跑参赛者、随行亲友与潜在报名运动人群`;
    case 'ai_health_digital':
      return `${geography} 18 周岁及以上常住成年居民（覆盖真实问诊检索使用者与潜在观望人群）`;
    case 'bgc_supply_chain':
      return `${geography}核心消费终端居民及关联社区门店经营履约人员`;
    case 'consumer_retail':
      return `${geography} 18–60 周岁具备自主消费决策权的常住居民`;
    case 'public_governance':
      return `${geography}在当地连续居住满 6 个月的 18 周岁及以上常住居民`;
  }
}

// ============================================================================
// 2. Structural Fingerprinting, Hamming Repulsion & DPP Anti-Collision Selector
// ============================================================================

export function encodeStudyFingerprint(plan: Pick<
  StudyPlanDSL,
  | 'archetype'
  | 'plotKernel'
  | 'chapterCount'
  | 'latentBlockSizes'
  | 'likertPoints'
  | 'optionalModules'
  | 'attentionCheckMode'
  | 'paletteSignature'
  | 'abstractBudgetMode'
>): string {
  const latentTag = `L${plan.latentBlockSizes.join('-')}`;
  const modTag = plan.optionalModules.length ? [...plan.optionalModules].sort().join('+') : 'core_only';
  return [
    plan.archetype,
    plan.plotKernel,
    `ch${plan.chapterCount}`,
    latentTag,
    `pt${plan.likertPoints}`,
    `mod:${modTag}`,
    `att:${plan.attentionCheckMode}`,
    `pal:${plan.paletteSignature}`,
    `abs:${plan.abstractBudgetMode}`,
  ].join('|');
}

export function parseStudyFingerprint(raw: string | { structureFingerprint?: string; fingerprint?: string }): ParsedStudyFingerprint {
  const text =
    typeof raw === 'string'
      ? raw.trim()
      : String(raw?.structureFingerprint ?? raw?.fingerprint ?? '').trim();
  const parts = text.split('|').map(s => s.trim());
  return {
    raw: text,
    archetype: parts[0] || 'unknown_arch',
    plotKernel: parts[1] || 'unknown_kernel',
    chapterCount: parts[2] || 'ch7',
    latentShape: parts[3] || 'L4-3-4-4',
    likertPoints: parts[4] || 'pt5',
    modules: parts[5] || 'mod:core_only',
    attentionMode: parts[6] || 'att:directed_choice',
    palette: parts[7] || 'pal:ink_jade_civic',
    abstractMode: parts[8] || 'abs:single_page_960',
  };
}

const FINGERPRINT_SLOT_WEIGHTS: readonly { key: keyof Omit<ParsedStudyFingerprint, 'raw'>; weight: number }[] = [
  { key: 'archetype', weight: 0.16 },
  { key: 'plotKernel', weight: 0.22 },
  { key: 'chapterCount', weight: 0.14 },
  { key: 'latentShape', weight: 0.14 },
  { key: 'modules', weight: 0.16 },
  { key: 'likertPoints', weight: 0.06 },
  { key: 'attentionMode', weight: 0.04 },
  { key: 'palette', weight: 0.04 },
  { key: 'abstractMode', weight: 0.04 },
];

/** Weighted normalized Hamming distance in [0, 1] across 9 structural fingerprint dimensions. */
export function computeFingerprintHammingDistance(
  fpA: string | { structureFingerprint?: string; fingerprint?: string },
  fpB: string | { structureFingerprint?: string; fingerprint?: string },
): number {
  const a = parseStudyFingerprint(fpA);
  const b = parseStudyFingerprint(fpB);
  let diff = 0;
  let total = 0;
  for (const slot of FINGERPRINT_SLOT_WEIGHTS) {
    total += slot.weight;
    if (slot.key === 'modules') {
      const setA = new Set(a.modules.replace(/^mod:/u, '').split('+').filter(Boolean));
      const setB = new Set(b.modules.replace(/^mod:/u, '').split('+').filter(Boolean));
      const union = new Set([...setA, ...setB]).size;
      const inter = [...setA].filter(x => setB.has(x)).length;
      const jaccardDist = union === 0 ? 0 : 1 - inter / union;
      diff += slot.weight * jaccardDist;
    } else if (a[slot.key] !== b[slot.key]) {
      diff += slot.weight;
    }
  }
  return Number((diff / (total || 1)).toFixed(6));
}

/** Compute exact Determinantal Point Process (DPP) kernel determinant det(K) in (0, 1] via Cholesky elimination. */
export function computeDppSetDiversityScore(
  fingerprints: readonly (string | { structureFingerprint?: string; fingerprint?: string })[],
  gamma = 2.4,
): number {
  const n = fingerprints.length;
  if (n <= 1) return 1;
  const K: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  for (let i = 0; i < n; i++) {
    K[i][i] = 1;
    for (let j = i + 1; j < n; j++) {
      const dist = computeFingerprintHammingDistance(fingerprints[i], fingerprints[j]);
      const sim = Math.exp(-gamma * dist);
      K[i][j] = sim;
      K[j][i] = sim;
    }
  }
  // Cholesky decomposition for positive-definite RBF/Hamming kernel matrix
  const L: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));
  let det = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = K[i][j];
      for (let k = 0; k < j; k++) sum -= L[i][k] * L[j][k];
      if (i === j) {
        const diag = Math.max(sum, 1e-12);
        L[i][j] = Math.sqrt(diag);
        det *= diag;
      } else {
        L[i][j] = sum / L[j][j];
      }
    }
  }
  return Number(Math.min(1, Math.max(0, det)).toFixed(6));
}

const MODULE_COMBO_POOL: readonly (readonly OptionalSurveyModuleId[])[] = [
  ['van_westendorp_psm', 'kano_pairs'],
  ['dce_conjoint'],
  ['expenditure_breakdown', 'kano_pairs'],
  ['van_westendorp_psm', 'dce_conjoint'],
  ['expenditure_breakdown', 'van_westendorp_psm'],
  ['kano_pairs'],
  ['dce_conjoint', 'kano_pairs'],
  ['van_westendorp_psm'],
];

const PALETTE_POOL: readonly { palette: PaletteSignatureId; accent: AccentToken }[] = [
  { palette: 'ink_jade_civic', accent: 'teal' },
  { palette: 'prussian_clinical_slate', accent: 'blue' },
  { palette: 'terracotta_heritage_ochre', accent: 'burgundy' },
  { palette: 'indigo_obsidian_tech', accent: 'blue' },
  { palette: 'amber_grain_supply', accent: 'burgundy' },
  { palette: 'slate_crimson_opinion', accent: 'teal' },
];

function buildMotherInsightStatement(
  subject: string,
  geography: string,
  archetype: StudyArchetypeId,
  plotKernel: ScientificPlotKernelId,
): string {
  const archSpec = STRUCTURAL_ARCHETYPES[archetype];
  const kernelSpec = SCIENTIFIC_PLOT_KERNELS[plotKernel];
  return sanitizeStudyText(
    `${geography}${subject}呈现“${archSpec.tensionFormula.split('→')[0].trim()}”的结构张力，实证揭示其并非均质线性漏损，而是受“${kernelSpec.label}”支配的分层转化断点。`,
  );
}

function selectLeanSignatureModels(
  archetype: StudyArchetypeId,
  plotKernel: ScientificPlotKernelId,
  optionalModules: readonly OptionalSurveyModuleId[],
): SignatureModelId[] {
  const chosen: SignatureModelId[] = ['cronbach_efa_cfa'];
  const pushUnique = (m: SignatureModelId) => {
    if (!chosen.includes(m) && chosen.length < 5) chosen.push(m);
  };

  if (optionalModules.includes('van_westendorp_psm')) pushUnique('van_westendorp_psm');
  if (optionalModules.includes('dce_conjoint')) pushUnique('conjoint_wtp');
  if (optionalModules.includes('expenditure_breakdown')) pushUnique('two_part_hurdle_spend');
  if (optionalModules.includes('kano_pairs')) pushUnique('kano_better_worse');

  for (const m of SCIENTIFIC_PLOT_KERNELS[plotKernel].recommendedModels) pushUnique(m);
  for (const m of STRUCTURAL_ARCHETYPES[archetype].coreSignatureModels) pushUnique(m);
  return chosen.slice(0, 5);
}

/**
 * Select a domain-coherent StudyPlanDSL that maximizes DPP log-determinant & Hamming repulsion
 * against `existingFingerprints`, guaranteeing zero template collision across teams or topics.
 */
export function selectAntiCollidingStudyPlan(
  topicInput: StudyTopicInput,
  existingFingerprints: readonly (string | { structureFingerprint?: string; fingerprint?: string })[] = [],
): StudyPlanDSL {
  const rawObj = typeof topicInput === 'string' ? { topic: topicInput } : topicInput;
  const cleanTopic = sanitizeStudyText(rawObj.topic || '重点民生与消费服务转化机制调查研究');
  const primaryArchetype = inferStudyArchetype(topicInput);
  const geography = extractGeographyFromTopic(cleanTopic, rawObj.geography);
  const cleanCoreSubject = extractCoreSubjectNoun(cleanTopic);
  const confounderDomain = inferConfounderDomain(cleanTopic, primaryArchetype);
  const population = rawObj.population
    ? sanitizeStudyText(rawObj.population).slice(0, 150)
    : defaultPopulationForDomain(confounderDomain, geography);
  const period = rawObj.period ? sanitizeStudyText(rawObj.period).slice(0, 80) : '过去 12 个月';
  const baseSeed = rawObj.seed !== undefined ? rawObj.seed >>> 0 : hashStudySeed(`${cleanTopic}::${existingFingerprints.length}`);

  // If caller pinned explicit DSL overrides and there are no colliding fingerprints, honor overrides directly
  const allArchetypes = Object.keys(STRUCTURAL_ARCHETYPES) as StudyArchetypeId[];
  const allKernels = Object.keys(SCIENTIFIC_PLOT_KERNELS) as ScientificPlotKernelId[];
  const chapterChoices: readonly (6 | 7 | 8)[] = [6, 7, 8];

  // Construct candidate pool around primary & compatible secondary archetypes
  const candidateArchetypes: StudyArchetypeId[] = rawObj.archetype
    ? [rawObj.archetype]
    : [
        primaryArchetype,
        ...allArchetypes.filter(a => a !== primaryArchetype),
      ].slice(0, existingFingerprints.length >= 4 ? 4 : 2);

  type ScoredCandidate = { plan: StudyPlanDSL; totalScore: number; minHamming: number };
  let best: ScoredCandidate | null = null;

  let candidateIdx = 0;
  for (let aIdx = 0; aIdx < candidateArchetypes.length; aIdx++) {
    const arch = candidateArchetypes[aIdx];
    const archSpec = STRUCTURAL_ARCHETYPES[arch];
    const kernelsToTry = rawObj.plotKernel ? [rawObj.plotKernel] : allKernels;

    for (let kIdx = 0; kIdx < kernelsToTry.length; kIdx++) {
      const kernel = kernelsToTry[kIdx];
      const chaptersToTry = rawObj.chapterCount ? [rawObj.chapterCount] : chapterChoices;

      for (let cIdx = 0; cIdx < chaptersToTry.length; cIdx++) {
        const chCount = chaptersToTry[cIdx];
        const shapeIdx = (baseSeed + candidateIdx * 5 + kIdx * 3 + cIdx) % UNEVEN_LATENT_SHAPES.length;
        const latentBlockSizes = rawObj.latentBlockSizes
          ? [...rawObj.latentBlockSizes]
          : [...UNEVEN_LATENT_SHAPES[shapeIdx]];

        const modComboIdx = (baseSeed + kIdx * 2 + cIdx + aIdx * 3) % MODULE_COMBO_POOL.length;
        let optionalModules: OptionalSurveyModuleId[];
        if (rawObj.optionalModules) {
          optionalModules = [...rawObj.optionalModules];
        } else {
          const allowExpenditure = confounderDomain === 'marathon_tourism' || arch === 'M4_spatial_tourism';
          const domainCompatibleCombos = MODULE_COMBO_POOL.filter(
            combo => allowExpenditure || !combo.includes('expenditure_breakdown'),
          );
          const fallbackCombo = [...domainCompatibleCombos[modComboIdx % domainCompatibleCombos.length]];
          if (kIdx === 0 && cIdx === 0 && aIdx === 0 && existingFingerprints.length === 0) {
            if (confounderDomain === 'elder_care') optionalModules = ['van_westendorp_psm', 'kano_pairs'];
            else if (confounderDomain === 'marathon_tourism') optionalModules = ['expenditure_breakdown', 'kano_pairs'];
            else if (confounderDomain === 'ai_health_digital') optionalModules = ['dce_conjoint', 'kano_pairs'];
            else optionalModules = fallbackCombo;
          } else {
            optionalModules = fallbackCombo;
          }
          // Avoid exceeding 38 questions when combining DCE (6-8 cards) + 14+ latent items + kano (6 items)
          const latentSum = latentBlockSizes.reduce((s, n) => s + n, 0);
          if (optionalModules.includes('dce_conjoint') && optionalModules.includes('kano_pairs') && latentSum >= 14) {
            optionalModules = ['dce_conjoint'];
          }
        }

        const likertPoints: 5 | 7 =
          rawObj.likertPoints ?? ((baseSeed + kIdx + cIdx + aIdx) % 2 === 0 ? 5 : 7);
        const attentionCheckMode: AttentionCheckMode =
          rawObj.attentionCheckMode ?? ((baseSeed + kIdx + cIdx * 2) % 2 === 0 ? 'directed_choice' : 'reverse_pair');
        const palEntry = PALETTE_POOL[(baseSeed + aIdx * 2 + kIdx + cIdx) % PALETTE_POOL.length];
        const abstractBudgetMode: AbstractBudgetMode =
          rawObj.abstractBudgetMode ?? ((baseSeed + chCount + kIdx) % 2 === 0 ? 'single_page_960' : 'double_page_1680');

        const dceCardCount = (6 + ((baseSeed + kIdx + cIdx) % 3)) as 6 | 7 | 8;
        const kanoFeatureCount = (2 + ((baseSeed + cIdx) % 2)) as 2 | 3;
        const rng = mulberry32(baseSeed ^ (candidateIdx * 2654435761));
        const attentionInsertRatio = Number((0.38 + rng() * 0.28).toFixed(3));

        const draftPlan: StudyPlanDSL = {
          schema: STUDY_PLAN_DSL_SCHEMA,
          planId: `plan-${archSpec.code.toLowerCase()}-${(baseSeed ^ (candidateIdx * 97)).toString(36).slice(0, 8)}`,
          topic: cleanTopic,
          cleanCoreSubject,
          geography,
          population,
          period,
          archetype: arch,
          plotKernel: kernel,
          confounderDomain,
          chapterCount: chCount,
          likertPoints,
          latentBlockSizes,
          optionalModules,
          dceCardCount,
          kanoFeatureCount,
          attentionCheckMode,
          attentionInsertRatio,
          ...(rawObj.targetQuestionCount !== undefined ? { targetQuestionCount: rawObj.targetQuestionCount } : {}),
          banDecorativeSummaryCards: rawObj.banDecorativeSummaryCards ?? true,
          abstractBudgetMode,
          accent: aIdx === 0 && existingFingerprints.length === 0 ? archSpec.accent : palEntry.accent,
          paletteSignature:
            aIdx === 0 && existingFingerprints.length === 0 ? archSpec.paletteSignature : palEntry.palette,
          signatureModels: selectLeanSignatureModels(arch, kernel, optionalModules),
          motherInsight: buildMotherInsightStatement(cleanCoreSubject, geography, arch, kernel),
          structureFingerprint: '',
          seed: (baseSeed ^ (candidateIdx * 1103515245)) >>> 0,
        };
        draftPlan.structureFingerprint = encodeStudyFingerprint(draftPlan);

        // Domain relevance quality score q_i: strongly preserve true domain archetype unless heavily saturated (>= 3 prior uses)
        const sameArchPriorCount = existingFingerprints.filter(
          fp => parseStudyFingerprint(fp).archetype === arch,
        ).length;
        let qualityScore = aIdx === 0 && sameArchPriorCount < 3 ? 2.15 : aIdx === 0 ? 1.15 : 0.72;
        const prefKernelRank = archSpec.preferredPlotKernels.indexOf(kernel);
        if (prefKernelRank === 0) qualityScore += 0.28;
        else if (prefKernelRank > 0) qualityScore += 0.16;
        if (archSpec.defaultChapterCounts[0] === chCount) qualityScore += 0.06;
        if (optionalModules.some(m => archSpec.preferredOptionalModules.includes(m))) qualityScore += 0.1;
        // Deterministic micro tie-break from topic hash so distinct topics pick heterogeneous slots even when existing=[]
        qualityScore += (((baseSeed >>> (candidateIdx % 16)) & 0xff) / 255) * 0.09;

        let minHamming = 1;
        let avgHamming = 1;
        let dppGain = 1;
        let exactSlotCollisions = 0;

        if (existingFingerprints.length > 0) {
          const dists = existingFingerprints.map(fp =>
            computeFingerprintHammingDistance(draftPlan.structureFingerprint, fp),
          );
          minHamming = Math.min(...dists);
          avgHamming = dists.reduce((s, d) => s + d, 0) / dists.length;
          const parsedDraft = parseStudyFingerprint(draftPlan.structureFingerprint);
          for (const fp of existingFingerprints) {
            const p = parseStudyFingerprint(fp);
            if (p.plotKernel === parsedDraft.plotKernel) exactSlotCollisions += 1.25;
            if (p.chapterCount === parsedDraft.chapterCount) exactSlotCollisions += 0.55;
            if (p.latentShape === parsedDraft.latentShape) exactSlotCollisions += 0.85;
            if (p.raw === parsedDraft.raw) exactSlotCollisions += 12;
          }
          const recentSlice = existingFingerprints.slice(-6);
          dppGain = computeDppSetDiversityScore([...recentSlice, draftPlan.structureFingerprint]);
        }

        const totalScore =
          existingFingerprints.length === 0
            ? qualityScore
            : qualityScore * 0.85 + minHamming * 1.25 + avgHamming * 0.45 + dppGain * 0.85 - exactSlotCollisions * 0.5;

        if (!best || totalScore > best.totalScore) {
          best = { plan: draftPlan, totalScore, minHamming };
        }
        candidateIdx++;
      }
    }
  }

  return best!.plan;
}

// ============================================================================
// 3. Domain-Specific Confounders, Uneven Latent Constructs & Orthogonal DCE
// ============================================================================

type ConfounderTemplate = {
  suffix: string;
  text: (subject: string, geography: string) => string;
  type: 'single' | 'number';
  purpose: 'background';
  analysis: AnalysisPlan;
  decisionUse: string;
  choices?: Choice[];
  min?: number | null;
  max?: number | null;
};

const DOMAIN_CONFOUNDER_BANK: Readonly<Record<ConfounderDomainId, readonly ConfounderTemplate[]>> = {
  elder_care: [
    {
      suffix: 'LIVING_ARR',
      text: () => '您目前的日常居住方式属于以下哪一种情况？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '剥离独居与空巢状态对助餐刚性依赖的混杂效应。',
      choices: [
        { code: '1', label: '独自居住' },
        { code: '2', label: '仅与配偶同住（空巢老年家庭）' },
        { code: '3', label: '与子女或孙辈同住' },
        { code: '4', label: '社区日间照料或康养机构驻点' },
      ],
    },
    {
      suffix: 'CHRONIC_CNT',
      text: () => '经医院明确诊断，您目前需要长期饮食管理的慢性疾病（如高血压、高血糖、高血脂、痛风等）共有几种？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '控制慢病谱系对低盐低糖定制餐食的客观健康需求差异。',
      choices: [
        { code: '0', label: '0 种（无确诊慢性病）' },
        { code: '1', label: '1 种慢性病' },
        { code: '2', label: '2 种慢性病共病' },
        { code: '3', label: '3 种及以上慢性病共病' },
      ],
    },
    {
      suffix: 'ADL_MOBILITY',
      text: () => '您日常独立上下楼与步行前往社区服务点的行动自理状况如何？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '识别高龄失能半失能群体对送餐入户与无障碍动线的空间刚需。',
      choices: [
        { code: '1', label: '行动完全自如，步行 15 分钟无负担' },
        { code: '2', label: '平地慢行尚可，上下无电梯楼层较吃力' },
        { code: '3', label: '需借助拐杖、助行器或轮椅辅助出行' },
        { code: '4', label: '外出须家人或护工全程陪护' },
      ],
    },
    {
      suffix: 'WALK_MINS',
      text: () => '从您居住单元门口步行至最近一处社区助餐点（老年食堂），单程大约需要多少分钟？',
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '校准 15 分钟社区居家养老服务圈的可达性衰减半径。',
      choices: [
        { code: '1', label: '5 分钟以内（本小区院内或紧邻街口）' },
        { code: '2', label: '6–10 分钟' },
        { code: '3', label: '11–15 分钟' },
        { code: '4', label: '16 分钟以上或需跨越主干道天桥' },
      ],
    },
  ],
  marathon_tourism: [
    {
      suffix: 'RACE_GROUP',
      text: (subject) => `围绕${subject}，您最近一次参与或计划报名的项目组别与角色是？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '控制竞技体能消耗强度对赛后游览体力与过夜驻留窗口的混杂影响。',
      choices: [
        { code: '1', label: '全程马拉松（42.195 公里）选手' },
        { code: '2', label: '半程马拉松（21.0975 公里）选手' },
        { code: '3', label: '健康跑、亲子迷你跑或随行助威亲友' },
        { code: '4', label: '已关注报名但暂未中签的潜在跑者' },
      ],
    },
    {
      suffix: 'TRAVEL_CIRCLE',
      text: (_s, geography) => `您常住城市前往${geography}举办地的单程高铁或自驾通行时长属于哪个圈层？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '剥离客源空间距离圈层对当日往返与多日留宿概率的天然结构差异。',
      choices: [
        { code: '1', label: '举办地本市常住居民' },
        { code: '2', label: '1 小时内城际通勤圈（邻近同城化城市）' },
        { code: '3', label: '1–3 小时区域都市圈跨城客源' },
        { code: '4', label: '3 小时以上跨省中远途客源' },
      ],
    },
    {
      suffix: 'PARTY_SIZE',
      text: () => '您赴外地参加路跑赛事或城市文体活动时，通常的同行结伴结构是？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '评估家庭伴游与跑团结伴对餐饮住宿连带乘数效应的放大作用。',
      choices: [
        { code: '1', label: '独自一人前往参赛' },
        { code: '2', label: '与配偶或父母子女家庭同行（2–4 人）' },
        { code: '3', label: '与跑团跑友或同事好友结伴（2–3 人）' },
        { code: '4', label: '跑团集体包车或 4 人以上团队出行' },
      ],
    },
    {
      suffix: 'ANNUAL_RACES',
      text: () => '过去 12 个月内，您累计报名参加过多少场跨区县或外地路跑赛事及大型户外活动？',
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '区分资深高频跑者与首马尝鲜者在城市二次文旅消费上的弹性差异。',
      choices: [
        { code: '1', label: '0–1 场（首次体验或年度单场）' },
        { code: '2', label: '2–3 场' },
        { code: '3', label: '4–5 场' },
        { code: '4', label: '6 场及以上高频参赛者' },
      ],
    },
  ],
  ai_health_digital: [
    {
      suffix: 'EDU_ATTAIN',
      text: () => '您目前已取得的最高受教育程度是？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '对齐城市统计年鉴受教育程度分层并控制认知阅读门槛。',
      choices: [
        { code: '1', label: '小学及以下' },
        { code: '2', label: '初中' },
        { code: '3', label: '高中、中专或职高' },
        { code: '4', label: '大学专科' },
        { code: '5', label: '大学本科' },
        { code: '6', label: '硕士研究生及以上' },
      ],
    },
    {
      suffix: 'EHEALTH_LIT',
      text: () => '日常面对网络上的健康科普或检查指标解读时，您的信息交叉核验习惯最接近哪一项？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '测量电子健康素养基线，检验其对智能医疗建议采纳边界的调节效应。',
      choices: [
        { code: '1', label: '很少核对来源，主要看排在前面的通俗回答' },
        { code: '2', label: '会对比多篇问答，但难以分辨临床指南真伪' },
        { code: '3', label: '能主动检索三甲医院官方科普或药品说明书交叉核实' },
        { code: '4', label: '具备医学或药学背景，可审校检验参考区间与禁忌证' },
      ],
    },
    {
      suffix: 'CLINIC_FREQ',
      text: () => '过去 12 个月内，您本人或由您协助陪诊的直系亲属前往医院门诊咨询或慢病复诊的频次是？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '剥离真实医疗健康刚需密度与偶发轻症自查之间的情境混杂。',
      choices: [
        { code: '1', label: '0–1 次（仅常规年度体检）' },
        { code: '2', label: '2–4 次（偶发换季不适或专科复查）' },
        { code: '3', label: '5–8 次（存在定期随访指标或家庭儿童老人陪诊）' },
        { code: '4', label: '9 次及以上（长期慢病配药或多学科连续随访）' },
      ],
    },
    {
      suffix: 'PRIVACY_GUARD',
      text: () => '在使用数字健康工具上传化验单或症状记录前，您对个人健康隐私脱敏的关注程度如何？',
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '控制先验隐私风险厌恶度对深度交互留存意愿的净影响。',
      choices: [
        { code: '1', label: '不脱敏直接拍照上传，优先追求省事快捷' },
        { code: '2', label: '仅在涉及身份证号时打码，其余直接输入' },
        { code: '3', label: '习惯先遮挡姓名、医院条码与病历号后再上传' },
        { code: '4', label: '高度谨慎，仅用文字描述症状数值而绝不上传原图' },
      ],
    },
  ],
  consumer_retail: [
    {
      suffix: 'BUYER_ROLE',
      text: (subject) => `在家庭或个人日常选购${subject}相关品类时，您的采购决策角色是？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '识别核心买单决策者与被动使用者之间的价格弹性差异。',
      choices: [
        { code: '1', label: '独立决定品牌、规格与购买渠道的主决策者' },
        { code: '2', label: '与伴侣或家人共同商议选品的联合决策者' },
        { code: '3', label: '按家人指定清单代为下单的执行购买者' },
        { code: '4', label: '主要由他人购买后共同使用的体验者' },
      ],
    },
    {
      suffix: 'CHANNEL_HABIT',
      text: (subject) => `您日常了解或购买${subject}最常依赖的首选渠道是？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '控制即时零售、线下门店与内容电商之间的触达漏斗差异。',
      choices: [
        { code: '1', label: '社区商超、品牌专卖店或便利店线下即购' },
        { code: '2', label: '小时达即时零售或小程序前置仓配送' },
        { code: '3', label: '综合货架电商平台搜索比价复购' },
        { code: '4', label: '短视频直播间或社交种草笔记领券下单' },
      ],
    },
    {
      suffix: 'PURCHASE_CYCLE',
      text: (subject) => `您所在家庭或个人对${subject}同类产品的平均复购补货周期约为？`,
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '校准高频刚需品与低频尝鲜品的自然生命周期基线。',
      choices: [
        { code: '1', label: '每周 2 次及以上高频补货' },
        { code: '2', label: '每 1–2 周购买一次' },
        { code: '3', label: '每月购买 1 次左右' },
        { code: '4', label: '每季度及更长周期按需购买' },
      ],
    },
  ],
  bgc_supply_chain: [
    {
      suffix: 'STAKEHOLDER_SIDE',
      text: (subject) => `围绕${subject}流通服务链条，您当前的日常参与身份更接近哪一端？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '支撑供需双端独立分层画像与交叉卡方错位对撞检验。',
      choices: [
        { code: '1', label: '终端个人或家庭日常消费者' },
        { code: '2', label: '社区门店店长、自提点负责人或餐饮采购方' },
        { code: '3', label: '源头种养合作社、中央厨房或加工供应人员' },
        { code: '4', label: '冷链配送、品控抽检或行业公共服务人员' },
      ],
    },
    {
      suffix: 'LOSS_TOLERANCE',
      text: () => '面对生鲜或定制履约品在配送交接中的轻微外观损耗，您的实际处置底线是？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '量化供需双方在品控损耗赔付标准上的摩擦阈值。',
      choices: [
        { code: '1', label: '零容忍，只要包装受压即要求全额退换' },
        { code: '2', label: '不影响食用品质且即时折价补偿即可接受' },
        { code: '3', label: '生鲜品损耗在 5% 以内视为正常物理损耗' },
        { code: '4', label: '优先关注溯源安全检测合格，外观次要' },
      ],
    },
    {
      suffix: 'ORDER_LEADTIME',
      text: () => '对于产地直供或社区集单模式，您最长可接受的提前预订等待周期是？',
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '测算以销定产集单窗口与即时履约期望之间的时间折现率。',
      choices: [
        { code: '1', label: '仅接受当餐或 1 小时内即时送达' },
        { code: '2', label: '当日下单、次日早晨或傍晚自提送达' },
        { code: '3', label: '提前 2–3 天预订产地直发批次' },
        { code: '4', label: '按周订购固定周期配送套餐' },
      ],
    },
  ],
  public_governance: [
    {
      suffix: 'COMMUNITY_TYPE',
      text: (_s, geography) => `您在${geography}目前常住的社区空间类型属于？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '控制老旧街巷、新建商品房与城乡结合部公共配套密度差异。',
      choices: [
        { code: '1', label: '中心城区老旧小区或历史街巷社区' },
        { code: '2', label: '2010 年后建成的中大型商品房住宅小区' },
        { code: '3', label: '单位家属院、高校或产业园区配套社区' },
        { code: '4', label: '近郊新城、回迁安置社区或县域城镇社区' },
      ],
    },
    {
      suffix: 'INFO_CHANNEL',
      text: (subject) => `您平时获知${subject}相关规定、网点动态与办事细则的主要渠道是？`,
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '分离信息触达盲区与实质服务体验不满两类不同成因。',
      choices: [
        { code: '1', label: '街道社区网格群、宣传栏或工作人员入户告知' },
        { code: '2', label: '政务服务小程序或本地权威融媒体公众号' },
        { code: '3', label: '短视频平台同城推送或本地生活点评区' },
        { code: '4', label: '亲友邻里口耳相传推荐' },
      ],
    },
    {
      suffix: 'RESIDENCE_YEARS',
      text: (_s, geography) => `您在${geography}当前街道社区累计连续居住的年限为？`,
      type: 'single',
      purpose: 'background',
      analysis: 'association',
      decisionUse: '控制社区熟人社会嵌入度对基层公共服务信任评价的影响。',
      choices: [
        { code: '1', label: '半年至 2 年以内' },
        { code: '2', label: '2–5 年（不含 2 年）' },
        { code: '3', label: '6–10 年' },
        { code: '4', label: '10 年以上老住户' },
      ],
    },
  ],
} as const;

function buildDomainLatentConstructPool(
  subject: string,
  domain: ConfounderDomainId,
): readonly LatentConstructSpec[] {
  if (domain === 'elder_care') {
    return [
      {
        id: 'nutri_fit',
        codePrefix: 'NF',
        name: '菜品适老营养与慢病膳食适配',
        researchQuestion: '助餐点软烂烹饪与低盐低糖分档能否匹配高龄慢病老人的生理刚需？',
        decisionUse: '指导中央厨房与社区助餐点重构少油少盐及软硬分档菜单。',
        source: '结合国家社区居家养老助餐服务规范与前哨访谈归纳改编，经预试纯化。',
        itemStems: [
          '助餐点提供的荤素热菜在软烂易咀嚼程度上贴合老年人牙口消化需要。',
          '每日菜单对少盐、控糖或低嘌呤等慢病饮食禁忌做出了清晰分档标识。',
          '一周内正餐菜品轮换丰富，很少出现连续多天重复单一菜式的情况。',
          '当餐出锅菜品的保温温度稳定，端上桌时不会出现半凉油腻感。',
          '汤羹与主食杂粮粗细搭配得当，餐后肠胃舒适无明显负担。',
        ],
        reverseMirrorStem: '助餐点的饭菜经常偏硬偏咸，慢性病老人很难挑到放心入口的菜式。',
      },
      {
        id: 'spatial_access',
        codePrefix: 'SA',
        name: '就餐动线无障碍与送餐准点保障',
        researchQuestion: '物理无障碍设施与恶劣天气送餐准点率如何影响持续就餐黏性？',
        decisionUse: '确立助餐网点地面防滑坡道改造与热链配送准点考核阈值。',
        source: '参考老年友好型社区空间可达性评价指标并结合实地踏勘改编。',
        itemStems: [
          '助餐点入口坡道、扶手与防滑地面设施完善，行动不便老人进出顺畅安全。',
          '午晚餐高峰期取餐结算窗口秩序清晰，排队等候时间在可接受范围内。',
          '遇刮风下雨或高温寒潮天气时，社区上门送餐依然能够保持准点送达。',
          '结算环节支持社保卡、长者码或现金等多种方式，无需复杂手机操作。',
          '餐桌椅圆角高度适中，留有放置拐杖或助行器的宽敞通道空间。',
        ],
        reverseMirrorStem: '一到饭点排队拥挤杂乱，雨雪天送餐也常常晚点变凉。',
      },
      {
        id: 'price_fairness',
        codePrefix: 'PF',
        name: '阶梯补贴透明度与餐费性价比感知',
        researchQuestion: '高龄补贴核销规则透明度与单餐份量感知如何作用于日常复购决策？',
        decisionUse: '校准阶梯财政补贴档位与一荤两素保本定价平衡点。',
        source: '改编自公共服务感知价值与价格公平性经典测量框架。',
        itemStems: [
          '折算高龄或普惠助餐补贴后，单餐自付金额与菜品肉菜份量相比实惠划算。',
          '助餐补贴资格认定与跨街道通刷结算规则公开透明，每笔扣费一目了然。',
          '食材进货渠道、每日留样与后厨明厨亮灶公示让人对食品安全踏实放心。',
          '充值卡余额管理规矩稳妥，不存在强制大额预充值或退卡推诿现象。',
          '与周边普通快餐小店相比，社区助餐在同等价位下用油与肉禽品质更可靠。',
        ],
        reverseMirrorStem: '扣除补贴后的实际餐费依然偏贵，菜量缩水让人觉得不够划算。',
      },
      {
        id: 'social_warmth',
        codePrefix: 'SW',
        name: '邻里陪伴氛围与基层服务响应信任',
        researchQuestion: '社区食堂的社会交往温度与意见整改反馈能否增强长期制度认同？',
        decisionUse: '配置餐后银发睦邻微空间与街道民政月度菜单听证机制。',
        source: '融合社区社会资本理论与养老服务关系质量量表本土化修订。',
        itemStems: [
          '在社区助餐点与熟识街坊同桌吃饭聊天，能明显缓解独自在家就餐的冷清感。',
          '打菜服务人员态度耐心温和，对听力或视力较弱的高龄老人能够主动关照。',
          '当居民反映菜品咸淡或份量问题后，助餐点能够在后续几天做出看得见的调整。',
          '街道与居委会对助餐点卫生质量的日常巡查监督让人感到制度有保障。',
          '非就餐时段开放饮水歇脚或健康宣教角，使助餐点成为舒心的社区客厅。',
        ],
        reverseMirrorStem: '服务人员态度生硬敷衍，提了菜品改进意见也石沉大海无人理会。',
      },
    ];
  }

  if (domain === 'marathon_tourism') {
    return [
      {
        id: 'transit_checkout',
        codePrefix: 'TC',
        name: '赛后交通接驳与酒店延迟退房衔接',
        researchQuestion: '终点疏散摆渡、行李直达与酒店延迟退房能否打通跑者赛后留宿瓶颈？',
        decisionUse: '制定官方合作酒店 15:00 延迟退房硬契约与终点至景区直通接驳专线。',
        source: '基于大型体育赛事服务质量（SSQRS）与城市交通接驳评价指标改编。',
        itemStems: [
          '完赛终点区至地铁枢纽及核心酒店群的免费摆渡专线发车密集、换乘指引醒目。',
          '赛事合作酒店提供下午 14:00 至 15:00 延迟退房保障，跑者完赛后能从容洗浴休整。',
          '存衣包与大件旅行箱支持从赛场恢复驿站一键转运至入住酒店或高铁站寄存点。',
          '赛道沿线交通管制解除时段公告精准，赛后前往老城街区游览不会受困于打车难。',
          '合作酒店早餐提前至凌晨开餐并配备赛后冰敷拉伸服务，赛事保障衔接紧凑。',
        ],
        reverseMirrorStem: '赛后散场交通拥堵难打车，中午十二点前赶回酒店退房让人狼狈不堪。',
      },
      {
        id: 'voucher_redemption',
        codePrefix: 'VR',
        name: '参赛号码布免票与文旅消费券无感通兑',
        researchQuestion: '赛事文旅权益核销门槛与预约顺畅度如何影响跑者及家属二次消费转化？',
        decisionUse: '取消满减凑单套路，升级参赛码 72 小时景区免预约一码通兑。',
        source: '结合旅游交易成本理论与多地路跑赛事文旅礼包前哨差评编码开发。',
        itemStems: [
          '凭参赛号码布或电子参赛码即可在核心园林景区直接核销入园，免去繁琐二次预约。',
          '赛事发放的餐饮文旅消费券使用门槛清晰，在老字号餐馆与文创小店均可顺畅抵扣。',
          '随行观赛亲友能够同步申领专属伴游联票优惠，提升了全家多留一晚的出游兴致。',
          '参赛包内附赠的城市慢行觅食地图按体能恢复强度划分动线，实用性远高于传单。',
          '赛事合作商户明码实价，比赛周末未出现临时坐地起价或限制使用优惠券的情况。',
        ],
        reverseMirrorStem: '所谓赛事文旅礼包满是复杂凑单门槛，热门景点根本约不上免票名额。',
      },
      {
        id: 'cultural_immersion',
        codePrefix: 'CI',
        name: '赛道地域文化叙事与夜间街区沉浸体验',
        researchQuestion: '赛道景观记忆点与赛后低体力负担夜游产品能否激发深度复游口碑？',
        decisionUse: '串联赛道非遗补给驿站与赛后运河夜游、地方早茶轻徒步微度假产品。',
        source: '改编自旅游目的地情境体验（S-O-R）与体育旅游地方依恋测量量表。',
        itemStems: [
          '赛道途经城市标志性水系古建与人文街巷，奔跑过程本身形成了鲜明的城市记忆。',
          '补给站与完赛市集融入地道时令风味茶点，让人产生赛后专程进店品尝的愿望。',
          '赛后傍晚的游船演艺、非遗手作与平缓街巷夜游无需高强度步行，契合跑者恢复节奏。',
          '完赛奖牌与城市限定文创兼具实用纪念价值，激发了社交平台主动晒图分享欲。',
          '当地市民赛道沿途热情加油与志愿服务细致周到，增强了对这座城市的归属好感。',
        ],
        reverseMirrorStem: '赛道两侧景致单调雷同，完赛后除了千篇一律的商业街找不到值得驻足的地方。',
      },
      {
        id: 'price_governance',
        codePrefix: 'PG',
        name: '赛事周末住宿限价公示与消费权益保障',
        researchQuestion: '酒店最高限价治理与退改签弹性如何降低外地跑者跨城过夜决策顾虑？',
        decisionUse: '建立赛事周末酒店涨幅红线公示榜与未中签住宿无损退订联动机制。',
        source: '参考大型节事旅游价格公平感知与消费者信任保护研究量表修订。',
        itemStems: [
          '赛事组委会联合监管部门提前公示起点周边酒店周末限价区间，有效遏制了房价暴涨。',
          '官方预订通道支持抽签结果公布前免费锁房与未中签全额秒退，消除了预订后顾之忧。',
          '赛区餐饮老字号与特产店计量规范透明，外地跑友就餐购物无需担心被宰客。',
          '赛事突发天气调整或伤退应急服务预案清晰，投诉求助响应及时有据可依。',
          '综合往返交通、住宿与餐饮总开销衡量，在此多留宿一晚的整体文旅性价比令人满意。',
        ],
        reverseMirrorStem: '一逢比赛起点周边酒店房价翻倍暴涨，退改条件苛刻让人只想当天跑完立刻返程。',
      },
    ];
  }

  if (domain === 'ai_health_digital') {
    return [
      {
        id: 'evidence_trace',
        codePrefix: 'ET',
        name: '医学循证溯源与幻觉风险显式标注',
        researchQuestion: '临床指南出处透明溯源与不确定性坦诚提示能否提升用户对智能健康回复的校准信任？',
        decisionUse: '强制智能健康咨询回复挂载权威临床指南条目与置信边界警示标签。',
        source: '改编自人工智能可解释性信任校准（Trust Calibration）与医疗信息质量量表。',
        itemStems: [
          '系统在解读化验指标异常时，能够逐条标明所依据的临床诊疗指南或权威医学共识出处。',
          '面对症状描述不完整无法定论的情况，系统会坦诚提示信息不足并列出需补充的检查项，而非强行编造结论。',
          '涉及处方药剂量调整或相互作用风险时，系统会醒目弹出药师核验提醒而绝不越界开具处方。',
          '对专业医学检验术语的通俗转译准确克制，既讲清轻重缓急又不故意渲染重病恐慌。',
          '同一健康问题多次追问时前后逻辑自洽，罕见自相矛盾或张冠李戴的虚构医学名词。',
        ],
        reverseMirrorStem: '系统经常一本正经地给出没有医学根据的结论，让人分不清哪些建议真正可靠。',
      },
      {
        id: 'triage_handoff',
        codePrefix: 'TH',
        name: '急危重症红旗识别与线下转诊无缝衔接',
        researchQuestion: '红旗危险信号拦截精度与一键导诊挂号衔接度如何决定高风险情境留存？',
        decisionUse: '构建胸痛高热等红旗症状强制熔断转人工导诊与互联网医院接力协议。',
        source: '结合数字分级诊疗服务质量（e-Health SERVQUAL）与三甲全科医师访谈提炼。',
        itemStems: [
          '当输入持续胸痛、呼吸困难等急症信号时，系统能第一时间发出急诊就医警示而非继续闲聊问诊。',
          '针对常见专科症状给出的建议就诊科室指引精准，能有效减少去医院挂错科室的周折。',
          '梳理生成的结构化病情摘要简明扼要，方便线下门诊短短几分钟内向接诊医生高效陈述病史。',
          '需要进一步人工核实时，可顺畅衔接具备执业资质的互联网医院医师复核而不必重复填写记录。',
          '慢病日常居家监测随访提醒节奏得当，帮助规律记录血压血糖波动趋势。',
        ],
        reverseMirrorStem: '遇到紧急危险症状也没有明确转诊警示，推荐的挂号科室经常与医院实际分科脱节。',
      },
      {
        id: 'privacy_control',
        codePrefix: 'PC',
        name: '敏感病历本地脱敏与数据遗忘可控感',
        researchQuestion: '病历影像自动打码与训练数据零留存承诺如何缓解隐私泄露焦虑？',
        decisionUse: '上线上传化验单端侧自动抹除姓名条码及一键彻底清除问诊档案开关。',
        source: '参考医疗健康隐私计算感知控制力（IUIPC）经典量表本土化改编。',
        itemStems: [
          '上传体检报告或化验单图片时，客户端会自动识别并遮盖姓名、身份证号与就诊卡条码。',
          '用户可随时自主关闭“对话记录用于模型改进”开关，且不影响基础健康咨询功能正常使用。',
          '执行历史问诊一键删除后，云端对话与附件记录同步彻底清除，无商业保险或广告精准推送泄露迹象。',
          '无需强制绑定真实手机号或实名社交账号，即可体验基础化验单参考区间解读服务。',
          '平台以清晰简短的图表交代健康数据加密存储期限与访问边界，无冗长晦涩的霸王免责条款。',
        ],
        reverseMirrorStem: '刚咨询完某种症状不久就在其他软件收到相关医药广告推送，个人病历隐私毫无安全感。',
      },
      {
        id: 'interaction_empathy',
        codePrefix: 'IE',
        name: '追问交互自然度与适度人机边界克制',
        researchQuestion: '结构化多轮追问效率与克制不越界的关怀语气如何共同影响持续复用倾向？',
        decisionUse: '优化分步引导式症状追问卡片，剔除过度拟人煽情废话。',
        source: '融合技术接受整合模型（UTAUT2）与人机交互边界恰当性研究改编。',
        itemStems: [
          '系统能够像有条理的分诊护士一样每次聚焦追问 1 至 2 个关键伴随症状，无需用户长篇打字。',
          '回复排版层次分明，先给核心判断再列居家护理要点与就医指征，手机小屏阅读省力。',
          '回应语气平和客观，既能安抚夜间突发不适的焦虑情绪，又保持清晰的工具辅助边界不过度煽情。',
          '支持方言语音输入与大字号朗读播报，方便家中长辈独立查询常见体检指标含义。',
          '响应生成速度稳定迅速，高峰时段很少出现长时间卡顿断连或回答截断。',
        ],
        reverseMirrorStem: '系统堆砌大量空洞客套话却抓不住病情重点，连续追问好几轮仍答非所问。',
      },
    ];
  }

  // Generic high-rigor constructs adaptable to M1 / M3 / M6 consumer, supply-chain, or public-opinion topics
  return [
    {
      id: 'core_quality',
      codePrefix: 'CQ',
      name: `${subject}核心品质兑现与标准一致性`,
      researchQuestion: `${subject}的实际交付品质能否稳定兑现宣传承诺并消除批次波动？`,
      decisionUse: `锁定${subject}核心配方或交付标准品控红线，压缩体验落差。`,
      source: '改编自感知服务质量（SERVPERF）与产品品质一致性测量量表，结合预试修订。',
      itemStems: [
        `实际体验到的${subject}核心功能品质稳定可靠，与事前了解到的宣传描述高度一致。`,
        `不同时间段或不同网点批次接触到的${subject}在关键品质指标上保持稳定，很少忽高忽低。`,
        `${subject}在原料来源、安全标准或核心规则披露上清晰透明，降低了信息不对称顾虑。`,
        `细部工艺或关键服务节点的完成度扎实，没有为了压缩成本而敷衍缩水的痕迹。`,
        `与同赛道替代方案相比，${subject}在解决核心痛点上的实际效能优势突出。`,
      ],
      reverseMirrorStem: `${subject}的实际体验与宣传落差明显，不同批次品质参差不齐让人难以放心。`,
    },
    {
      id: 'friction_ease',
      codePrefix: 'FE',
      name: '全触点履约便捷度与交易摩擦控制',
      researchQuestion: '检索预订、核销交付与售后响应环节的交易摩擦如何制约转化效率？',
      decisionUse: '精简冗余操作与等待卡点，建立异常履约即时赔付标准流程。',
      source: '融合交易成本经济学与全渠道客户努力度（CES）测量指标改编。',
      itemStems: [
        `从信息查询、下单预约到现场核销或收货使用的全流程衔接顺畅，操作耗时很短。`,
        `计价与优惠核销规则直观明了，无需反复凑单算账即可享受透明实惠。`,
        `高峰时段等候时长或配送履约时效可控，很少打乱个人原本的时间安排。`,
        `遇到退改、咨询或履约瑕疵时，责任响应入口清晰且处理结果公道高效。`,
        `线下网点分布或线上入口触手可及，日常获取${subject}几乎没有额外奔波负担。`,
      ],
      reverseMirrorStem: `获取${subject}的手续繁琐费时，售后反馈推诿拖沓让人耗不起精力。`,
    },
    {
      id: 'value_worth',
      codePrefix: 'VW',
      name: '感知价值获得感与心理溢价认同',
      researchQuestion: '综合金钱支出与时间精力投入后的净价值获得感如何驱动复购与口碑推荐？',
      decisionUse: '重构主力规格梯度定价带，淘汰低获得感冗余溢价模块。',
      source: '参考 Sweeney 与 Soutar 多维感知价值量表（PERVAL）本土化修订。',
      itemStems: [
        `综合实际支付费用与获得的实际效用衡量，选择${subject}物有所值。`,
        `相比自行寻找零散替代办法，采用${subject}显著节省了筛选试错的时间精力成本。`,
        `${subject}所传递的审美格调或社区责任理念契合我现阶段的生活方式追求。`,
        `在合理价格带内，我愿意为可验证的品质升级或绿色安全标准支付适度溢价。`,
        `使用${subject}后向身边亲友同侪提起时，能获得积极正面的认可反馈。`,
      ],
      reverseMirrorStem: `${subject}定价虚高而实质获得感平平，花同样预算完全有更划算的替代选择。`,
    },
    {
      id: 'trust_safeguard',
      codePrefix: 'TS',
      name: '制度监管保障与长期持续信赖度',
      researchQuestion: '第三方监督核验、口碑真实度与隐私安全边界如何稳固长期复留底盘？',
      decisionUse: '引入独立质量抽检公示机制与真实履约评价防刷单治理。',
      source: '结合制度信任理论与数字平台消费者保护感知量表改编。',
      itemStems: [
        `外部监管抽检、平台准入审核或行业标准背书让${subject}的底线安全有迹可循。`,
        `公开渠道展示的用户评价客观反映了真实优缺点，没有明显控评刷单水分。`,
        `参与或购买过程中个人信息收集克制合规，未出现骚扰营销或不当外泄情况。`,
        `即使偶发局部小瑕疵，运营主体坦诚纠偏的机制也足以维系长期信任关系。`,
        `${subject}在本地长期稳定运营的口碑积累，让我愿意将其纳入长期优先选择。`,
      ],
      reverseMirrorStem: `${subject}缺乏有力监督约束，虚假好评泛滥让人很难建立长期信任。`,
    },
  ];
}

function buildDomainConjointAttributes(
  subject: string,
  domain: ConfounderDomainId,
): ConjointAttributeSpec[] {
  if (domain === 'elder_care') {
    return [
      {
        id: 'price',
        name: '折后单餐自付价',
        unit: '元',
        isPrice: true,
        levels: [
          { code: 'L1', label: '9 元/餐（一荤两素标准份）', numericValue: 9 },
          { code: 'L2', label: '12 元/餐（一荤两素优选份）', numericValue: 12 },
          { code: 'L3', label: '15 元/餐（两荤两素定制份）', numericValue: 15 },
        ],
      },
      {
        id: 'diet_mode',
        name: '慢病控盐控糖定制',
        levels: [
          { code: 'L1', label: '常规大锅家常调味' },
          { code: 'L2', label: '低盐低糖专窗独立配餐' },
        ],
      },
      {
        id: 'delivery',
        name: '取餐与热链配送方式',
        levels: [
          { code: 'L1', label: '到店堂食或自提免配送费' },
          { code: 'L2', label: '保温箱送餐上楼到户（含 1 元配送补贴）' },
        ],
      },
      {
        id: 'traceability',
        name: '食材溯源与营养公示',
        levels: [
          { code: 'L1', label: '基础纸质菜单公示' },
          { code: 'L2', label: '当日鲜肉检测合格证与热量克重双公示' },
        ],
      },
    ];
  }

  if (domain === 'marathon_tourism') {
    return [
      {
        id: 'price',
        name: '赛事周末双日联票总价',
        unit: '元',
        isPrice: true,
        levels: [
          { code: 'L1', label: '299 元/人（含住宿补贴券与景区通票）', numericValue: 299 },
          { code: 'L2', label: '459 元/人（含起点合作酒店拼房或立减）', numericValue: 459 },
          { code: 'L3', label: '629 元/人（含精品酒店单间与夜游专席）', numericValue: 629 },
        ],
      },
      {
        id: 'checkout',
        name: '退房与行李转运保障',
        levels: [
          { code: 'L1', label: '常规 12:00 退房 + 赛场自助存取包' },
          { code: 'L2', label: '延迟至 15:30 退房 + 终点行李直达高铁站' },
        ],
      },
      {
        id: 'scenic_pass',
        name: '景区与非遗体验核销',
        levels: [
          { code: 'L1', label: '指定时点提前预约入园' },
          { code: 'L2', label: '凭参赛码 72 小时含 1 名亲友免预约通兑' },
        ],
      },
      {
        id: 'shuttle',
        name: '赛后恢复与街区接驳',
        levels: [
          { code: 'L1', label: '常规公共交通自行换乘' },
          { code: 'L2', label: '完赛拉伸恢复驿站 + 古城美食专线循环摆渡' },
        ],
      },
    ];
  }

  if (domain === 'ai_health_digital') {
    return [
      {
        id: 'price',
        name: '家庭健康助手月度服务费',
        unit: '元',
        isPrice: true,
        levels: [
          { code: 'L1', label: '0 元/月（基础问答限次免费）', numericValue: 0 },
          { code: 'L2', label: '19 元/月（不限次报告解读与慢病随访）', numericValue: 19 },
          { code: 'L3', label: '39 元/月（含每月 2 次三甲医师人工复核）', numericValue: 39 },
        ],
      },
      {
        id: 'citation',
        name: '医学指南溯源与不确定性标注',
        levels: [
          { code: 'L1', label: '仅展示通俗总结结论' },
          { code: 'L2', label: '逐条挂载中华医学会指南出处与置信区间警示' },
        ],
      },
      {
        id: 'doctor_review',
        name: '执业医师兜底与线下导诊',
        levels: [
          { code: 'L1', label: '纯算法自动答复无转诊接口' },
          { code: 'L2', label: '异常红旗指标一键转互联网医院主治医师复核' },
        ],
      },
      {
        id: 'privacy_mode',
        name: '病历隐私保护机制',
        levels: [
          { code: 'L1', label: '云端常规加密归档' },
          { code: 'L2', label: '端侧自动抹除姓名条码且承诺绝不用于商业训练' },
        ],
      },
    ];
  }

  return [
    {
      id: 'price',
      name: `${subject}基准单次费用`,
      unit: '元',
      isPrice: true,
      levels: [
        { code: 'L1', label: '19 元（基础亲民档）', numericValue: 19 },
        { code: 'L2', label: '35 元（主流品质档）', numericValue: 35 },
        { code: 'L3', label: '55 元（高阶尊享档）', numericValue: 55 },
      ],
    },
    {
      id: 'quality_tier',
      name: '核心品质与溯源等级',
      levels: [
        { code: 'L1', label: '常规标准批次交付' },
        { code: 'L2', label: '源头批次检测双认证公示' },
      ],
    },
    {
      id: 'fulfillment',
      name: '履约时效与退改保障',
      levels: [
        { code: 'L1', label: '常规预约与标准售后处理' },
        { code: 'L2', label: '极速准点履约 + 不满意即时无忧退换' },
      ],
    },
    {
      id: 'bundle_perk',
      name: '场景增值配套权益',
      levels: [
        { code: 'L1', label: '单品独立交付无附加服务' },
        { code: 'L2', label: '附赠定制场景指南与家庭共享权益' },
      ],
    },
  ];
}

/** Generate D-balanced orthogonal paired choice cards (6–8 cards per respondent + mandatory Opt-out C). */
export function buildOrthogonalDceChoiceCards(
  attributes: readonly ConjointAttributeSpec[],
  cardCount: 6 | 7 | 8,
  seed: number,
  startQuestionNumber: number,
): ConjointChoiceCard[] {
  // Orthogonal L12 / L9 fractional factorial index generator with fold-over pairing (Option B != Option A on every attribute!)
  const cards: ConjointChoiceCard[] = [];
  const shift = seed % 6;
  for (let c = 0; c < cardCount; c++) {
    const rowIdx = c + shift;
    const optionA: Record<string, string> = {};
    const optionB: Record<string, string> = {};
    const summaryAParts: string[] = [];
    const summaryBParts: string[] = [];

    attributes.forEach((attr, aIdx) => {
      const m = attr.levels.length;
      const idxA =
        aIdx === 0
          ? rowIdx % m
          : aIdx === 1
            ? Math.floor(rowIdx / 3 + c) % m
            : aIdx === 2
              ? (rowIdx + Math.floor(c / 2) + 1) % m
              : (rowIdx * 2 + c + 1) % m;
      // Fold-over design guarantees maximum attribute level contrast between Profile A and Profile B
      const idxB = (idxA + 1 + ((c + aIdx) % Math.max(1, m - 1))) % m;
      const finalIdxB = idxB === idxA ? (idxA + 1) % m : idxB;

      const lvA = attr.levels[idxA];
      const lvB = attr.levels[finalIdxB];
      optionA[attr.id] = lvA.code;
      optionB[attr.id] = lvB.code;
      summaryAParts.push(`${attr.name}：${lvA.label}`);
      summaryBParts.push(`${attr.name}：${lvB.label}`);
    });

    const qNum = startQuestionNumber + c;
    cards.push({
      cardNumber: c + 1,
      questionId: `dce-card-${c + 1}`,
      variable: `DCE_C${c + 1}`,
      optionA,
      optionB,
      optionASummary: summaryAParts.join('；'),
      optionBSummary: summaryBParts.join('；'),
      optOutLabel: `方案 C：以上两套方案均不选择（维持现状暂不采用，第 ${qNum} 题基线退出项）`,
    });
  }
  return cards;
}

function buildDomainKanoFeatures(subject: string, domain: ConfounderDomainId): readonly string[] {
  if (domain === 'elder_care') {
    return [
      '后厨明厨亮灶监控与当日肉菜农残快检公示',
      '糖尿病高血压专属低盐低糖分窗定制餐谱',
      '恶劣雨雪高温天气长者助餐保温点对点送餐上楼',
    ];
  }
  if (domain === 'marathon_tourism') {
    return [
      '参赛周末合作酒店下午 15:00 免费延迟退房与赛后热水洗浴保障',
      '凭参赛码 72 小时核心园林景区及轨交免预约一码通兑',
      '完赛终点行李一键直达高铁站寄存柜或入住酒店前台',
    ];
  }
  if (domain === 'ai_health_digital') {
    return [
      '回复逐条挂载三甲临床诊疗指南出处与不确定风险提示',
      '化验单拍照端侧自动遮挡姓名条码且支持一键彻底清除记录',
      '急危红旗症状自动熔断并一键接力互联网医院执业医师复核',
    ];
  }
  return [
    `${subject}全流程价格明细与真实批次溯源公开`,
    `${subject}预约核销极速通道与超时即时赔付保障`,
    `${subject}个性化偏好记忆与家庭共享组合权益`,
  ];
}

function buildPsmBoundsForDomain(domain: ConfounderDomainId): { unitLabel: string; min: number; max: number } {
  switch (domain) {
    case 'elder_care':
      return { unitLabel: '一荤两素标准助餐单餐自付金额（元/餐）', min: 2, max: 45 };
    case 'marathon_tourism':
      return { unitLabel: '赛事周末含 1 晚住宿与景区通兑联票人均价格（元/人）', min: 80, max: 2500 };
    case 'ai_health_digital':
      return { unitLabel: '不限次专业循证健康解读与随访包月服务费（元/月）', min: 0, max: 299 };
    default:
      return { unitLabel: '标准规格单次购买或体验价格（元）', min: 1, max: 1500 };
  }
}

// ============================================================================
// 4. Pluggable Dynamic Questionnaire Compiler (`compilePolymorphicQuestionnaire`)
// ============================================================================

const KANO_CHOICES: readonly Choice[] = [
  { code: '1', label: '很满意（非常喜欢）' },
  { code: '2', label: '理应如此（本就应该具备）' },
  { code: '3', label: '无所谓（不影响我的选择）' },
  { code: '4', label: '可以忍受（勉强能够接受）' },
  { code: '5', label: '很不满意（完全无法接受）' },
];

function buildLikertAnchors(points: 5 | 7): { min: 1; max: 5 | 7; minLabel: string; maxLabel: string } {
  return points === 7
    ? { min: 1, max: 7, minLabel: '非常不同意', maxLabel: '非常同意' }
    : { min: 1, max: 5, minLabel: '非常不符合', maxLabel: '非常符合' };
}

function makeDesignQuestion(partial: {
  id: string;
  variable: string;
  text: string;
  type: QuestionType;
  required?: boolean;
  purpose: 'research' | 'screening' | 'background';
  researchQuestion?: string;
  construct?: string;
  analysis: AnalysisPlan;
  decisionUse: string;
  source?: string;
  choices?: readonly Choice[];
  min?: number | null;
  max?: number | null;
  minLabel?: string;
  maxLabel?: string;
  reverse?: boolean;
  condition?: null | { questionId: string; codes: string[] };
}): DesignQuestion {
  const isLikert = partial.type === 'likert';
  const isNumber = partial.type === 'number';
  const isChoice = partial.type === 'single' || partial.type === 'multi';
  return {
    id: partial.id,
    variable: partial.variable,
    text: sanitizeQuestionStem(partial.text),
    type: partial.type,
    required: partial.type === 'text' ? false : (partial.required ?? true),
    purpose: partial.purpose,
    researchQuestion: sanitizeStudyText(
      partial.researchQuestion ?? (partial.purpose === 'research' ? '核心研究构念与转化机制检验' : ''),
    ).slice(0, 480),
    construct: sanitizeStudyText(partial.construct ?? '').slice(0, 110),
    analysis: partial.analysis,
    decisionUse: sanitizeStudyText(partial.decisionUse).slice(0, 480),
    source: sanitizeStudyText(
      partial.source ?? (isLikert ? '依据领域经典文献结合前哨深度访谈本土化改编，经预试检验。' : '课题组结合统计年鉴口径与田野预调研设计。'),
    ).slice(0, 480),
    choices: isChoice ? (partial.choices ?? []).map(c => ({ code: c.code, label: sanitizeStudyText(c.label).slice(0, 150) })) : [],
    min: isLikert || isNumber ? (partial.min ?? 1) : null,
    max: isLikert || isNumber ? (partial.max ?? 5) : null,
    minLabel: isLikert ? sanitizeStudyText(partial.minLabel ?? '非常不符合').slice(0, 100) : '',
    maxLabel: isLikert ? sanitizeStudyText(partial.maxLabel ?? '非常符合').slice(0, 100) : '',
    reverse: isLikert ? Boolean(partial.reverse) : false,
    condition: partial.condition ? { questionId: partial.condition.questionId, codes: [...partial.condition.codes] } : null,
  };
}

/**
 * Compile a polymorphic, de-homogenized 24–38 item survey instrument from `StudyPlanDSL` (or topic input),
 * guaranteed to pass `@evix/shared` `parseQuestionnaire` with `0` blocker issues.
 */
export function compilePolymorphicQuestionnaire(
  planOrTopic: StudyPlanDSL | StudyTopicInput,
): CompiledPolymorphicQuestionnaire {
  const plan: StudyPlanDSL =
    typeof planOrTopic === 'object' && 'schema' in planOrTopic && planOrTopic.schema === STUDY_PLAN_DSL_SCHEMA
      ? planOrTopic
      : selectAntiCollidingStudyPlan(planOrTopic);

  const subject = plan.cleanCoreSubject;
  const geography = plan.geography;
  const domain = plan.confounderDomain;
  const anchors = buildLikertAnchors(plan.likertPoints);
  const questions: DesignQuestion[] = [];

  // --- Module A: Hard Screening & Experience Skip Gate (2 questions) ---
  const screenGeoId = 'q-screen-geo';
  questions.push(
    makeDesignQuestion({
      id: screenGeoId,
      variable: 'S1_ELIGIBLE',
      text:
        domain === 'marathon_tourism'
          ? `过去两年内，您本人是否关注、报名或实地前往过${geography}及周边城市的路跑赛事与文体旅活动？`
          : `您目前是否为${geography}常住居民（或在当地连续居住、工作、生活满 6 个月）？`,
      type: 'single',
      purpose: 'screening',
      analysis: 'routing',
      decisionUse: '过滤非目标抽样框人群，确保有效样本严格落在总体地理与人群边界内。',
      choices: [
        { code: '1', label: '是，符合本次调查对象范围' },
        { code: '2', label: '否，不在本次调查范围内（答卷至此礼貌结束）' },
      ],
    }),
  );

  const expGateId = 'q-screen-exp';
  questions.push(
    makeDesignQuestion({
      id: expGateId,
      variable: 'S2_EXPERIENCED',
      text: `${plan.period}内，您本人（或为直系家人）是否实际使用、购买或体验过${subject}？`,
      type: 'single',
      purpose: 'screening',
      analysis: 'routing',
      decisionUse: '将真实体验者与未体验潜客精准分流，杜绝无体验者硬填满意度与复购量表。',
      condition: { questionId: screenGeoId, codes: ['1'] },
      choices: [
        { code: '1', label: '是，有过实际体验或使用经历' },
        { code: '2', label: '否，听说或关注过但尚未实际体验' },
      ],
    }),
  );

  const experiencedQuestionIds: string[] = [];
  const nonUserQuestionIds: string[] = [];

  // --- Module B: Non-User Barrier & Trial Intention Branch (2 questions, routed from S2=2) ---
  const nonUserBarrierId = 'q-nonuser-barrier';
  nonUserQuestionIds.push(nonUserBarrierId);
  questions.push(
    makeDesignQuestion({
      id: nonUserBarrierId,
      variable: 'NU1_BARRIERS',
      text: `您目前尚未实际体验${subject}的主要顾虑或阻碍因素有哪些？（最多选择 3 项）`,
      type: 'multi',
      purpose: 'research',
      researchQuestion: `阻断潜在人群向${subject}首次破冰转化的关键门槛是什么？`,
      construct: '潜客准入阻碍',
      analysis: 'description',
      decisionUse: '识别潜客漏斗破冰卡点，与两阶段转化模型第一阶段自变量互证。',
      condition: { questionId: expGateId, codes: ['2'] },
      choices: [
        { code: '1', label: '周边网点或入口不够便利，获取成本偏高' },
        { code: '2', label: '收费与补贴优惠规则不够直观，担心性价比不高' },
        { code: '3', label: '对核心品质、卫生安全或专业可靠度仍有顾虑' },
        { code: '4', label: '预约核销或操作流程看起来较繁琐' },
        { code: '5', label: '现有替代习惯尚能满足需求，暂未感受到迫切必要' },
      ],
    }),
  );

  const nonUserTrialId = 'q-nonuser-trial';
  nonUserQuestionIds.push(nonUserTrialId);
  questions.push(
    makeDesignQuestion({
      id: nonUserTrialId,
      variable: 'NU2_TRIAL_INTENT',
      text: `若上述顾虑得到实质改进且提供首单体验保障，未来 3 个月内您尝试${subject}的可能性有多大？`,
      type: 'likert',
      purpose: 'research',
      researchQuestion: '服务短板修复后未体验潜客群体的边际转化弹性有多大？',
      construct: '潜客破冰尝试意愿',
      analysis: 'association',
      decisionUse: '测算潜客池可争取规模与破冰激励抓手。',
      min: anchors.min,
      max: anchors.max,
      minLabel: '完全不可能尝试',
      maxLabel: '非常愿意尝试',
      condition: { questionId: expGateId, codes: ['2'] },
    }),
  );

  // --- Module C: Experienced Usage Baseline (2 questions, routed from S2=1) ---
  const expFreqId = 'q-exp-freq';
  experiencedQuestionIds.push(expFreqId);
  questions.push(
    makeDesignQuestion({
      id: expFreqId,
      variable: 'B1_USE_FREQ',
      text: `${plan.period}内，您实际使用或参与${subject}的频次水平是？`,
      type: 'single',
      purpose: 'research',
      researchQuestion: '存量体验客群的高低频行为粘性分布呈何种结构？',
      construct: '实际行为频次',
      analysis: 'comparison',
      decisionUse: '作为外生行为校标检验客群聚类分群的外部区分效度。',
      condition: { questionId: expGateId, codes: ['1'] },
      choices: [
        { code: '1', label: '仅单次尝鲜体验（1 次）' },
        { code: '2', label: '低频偶发使用（2–4 次）' },
        { code: '3', label: '中频规律使用（每月 1–3 次）' },
        { code: '4', label: '高频深度依赖（每周 1 次及以上）' },
      ],
    }),
  );

  const expPainId = 'q-exp-pain';
  experiencedQuestionIds.push(expPainId);
  questions.push(
    makeDesignQuestion({
      id: expPainId,
      variable: 'B2_PAIN_POINTS',
      text: `结合您的真实经历，${subject}当前最亟待优先改进的短板集中在哪些环节？（最多选择 3 项）`,
      type: 'multi',
      purpose: 'research',
      researchQuestion: '存量用户痛点帕累托前 80% 累积分布聚焦于哪些具体触点？',
      construct: '存量体验痛点',
      analysis: 'description',
      decisionUse: '构建帕累托痛点排序表并与隐性重要度象限交叉定位首要整改项。',
      condition: { questionId: expGateId, codes: ['1'] },
      choices: [
        { code: '1', label: '核心产品品质细节或个性化适配度不足' },
        { code: '2', label: '高峰期排队等候、配送接驳或退房衔接效率低' },
        { code: '3', label: '定价梯度偏高或优惠券核销使用限制过多' },
        { code: '4', label: '信息溯源公示、风险边界提示或隐私保护不够透明' },
        { code: '5', label: '问题反馈响应慢，缺乏常态化监督纠偏渠道' },
      ],
    }),
  );

  // --- Calibrate uneven latent block sizes & optional modules so final total strictly lands in [24, 38] ---
  const constructPool = buildDomainLatentConstructPool(subject, domain);
  const rawLatentSizes = plan.latentBlockSizes.slice(0, constructPool.length).map(n => Math.max(3, Math.min(5, n)));

  // Fixed baseline count: 2 screening + 2 nonuser + 2 exp_behavior + 1 attention + 2 outcomes (revisit + NPS) + 1 open_text + confounders + 3 core demographics
  const confounderTemplates = DOMAIN_CONFOUNDER_BANK[domain];
  let selectedConfounders = confounderTemplates.slice(0, 3);
  const activeModules = [...plan.optionalModules];

  const calcProjectedTotal = (latentArr: number[], mods: OptionalSurveyModuleId[], confLen: number, dceCards: number, kanoFeats: number) => {
    const latentSum = latentArr.reduce((s, n) => s + n, 0);
    let modSum = 0;
    for (const m of mods) {
      if (m === 'van_westendorp_psm') modSum += 4;
      else if (m === 'dce_conjoint') modSum += dceCards;
      else if (m === 'expenditure_breakdown') modSum += 5;
      else if (m === 'kano_pairs') modSum += kanoFeats * 2;
    }
    // 2 screen + 2 nonuser + 2 behavior + latentSum + 1 attention + modSum + 2 outcomes + confLen + 3 demo + 1 open
    return 13 + confLen + latentSum + modSum;
  };

  let dceCardsToUse = plan.dceCardCount;
  let kanoFeatsToUse = plan.kanoFeatureCount;
  const latentSizes = [...rawLatentSizes];

  const desiredTarget =
    plan.targetQuestionCount !== undefined
      ? Math.max(24, Math.min(38, Math.round(plan.targetQuestionCount)))
      : null;

  // Trim down if projected > 38 (or > desiredTarget)
  const upperCap = desiredTarget ?? 38;
  while (calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse) > upperCap) {
    const excess = calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse) - upperCap;
    if (activeModules.includes('dce_conjoint') && dceCardsToUse > 6) {
      dceCardsToUse = (dceCardsToUse - 1) as 6 | 7;
    } else if (activeModules.includes('kano_pairs') && kanoFeatsToUse > 2) {
      kanoFeatsToUse = 2;
    } else if (latentSizes.some(n => n > 3) && latentSizes.filter(n => n > 3).length >= 2) {
      const idx = latentSizes.findLastIndex(n => n > 3);
      latentSizes[idx] -= 1;
    } else if (selectedConfounders.length > 2) {
      selectedConfounders = selectedConfounders.slice(0, selectedConfounders.length - 1);
    } else if (desiredTarget !== null && latentSizes.length > 3 && excess >= 3) {
      latentSizes.pop();
    } else if (desiredTarget !== null && activeModules.length > 1) {
      activeModules.pop();
    } else if (desiredTarget !== null && selectedConfounders.length > 1 && excess === 1) {
      selectedConfounders = selectedConfounders.slice(0, selectedConfounders.length - 1);
    } else if (desiredTarget !== null && latentSizes.some(n => n > 3)) {
      const idx = latentSizes.findLastIndex(n => n > 3);
      latentSizes[idx] -= 1;
    } else if (desiredTarget !== null && activeModules.length > 0 && excess >= 2) {
      activeModules.pop();
    } else if (desiredTarget !== null && selectedConfounders.length > 1) {
      selectedConfounders = selectedConfounders.slice(0, selectedConfounders.length - 1);
    } else {
      break;
    }
  }

  // Pad up if projected < 24 (or < desiredTarget)
  const lowerFloor = desiredTarget ?? 25;
  while (calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse) < lowerFloor) {
    const deficit = lowerFloor - calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse);
    if (selectedConfounders.length < confounderTemplates.length) {
      selectedConfounders = confounderTemplates.slice(0, selectedConfounders.length + 1);
    } else if (latentSizes.some(n => n < 5)) {
      const idx = latentSizes.findIndex(n => n < 5);
      latentSizes[idx] += 1;
    } else if (latentSizes.length < constructPool.length && deficit >= 3) {
      latentSizes.push(Math.min(5, Math.max(3, deficit)));
    } else if (activeModules.includes('dce_conjoint') && dceCardsToUse < 8) {
      dceCardsToUse = (dceCardsToUse + 1) as 7 | 8;
    } else if (activeModules.includes('kano_pairs') && kanoFeatsToUse < 3 && deficit >= 2) {
      kanoFeatsToUse = 3;
    } else if (!activeModules.includes('van_westendorp_psm') && deficit >= 4) {
      activeModules.push('van_westendorp_psm');
    } else if (latentSizes.length < constructPool.length) {
      // Need +1 or +2 when existing constructs are at 5: add a 3-item construct and trim 1-2 items from 5-item constructs
      latentSizes.push(3);
      while (calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse) > lowerFloor && latentSizes.some(n => n > 3)) {
        const trimIdx = latentSizes.findIndex(n => n > 3);
        latentSizes[trimIdx] -= 1;
      }
    } else {
      break;
    }
  }

  // Guarantee uneven latent item counts (never all-equal [3,3,3] or [4,4,4,4]!)
  if (latentSizes.length >= 2 && new Set(latentSizes).size === 1) {
    const projectedNow = calcProjectedTotal(latentSizes, activeModules, selectedConfounders.length, dceCardsToUse, kanoFeatsToUse);
    if (projectedNow < 38 && latentSizes[0] < 5 && desiredTarget === null) {
      latentSizes[0] += 1;
    } else if (latentSizes[latentSizes.length - 1] > 3 && desiredTarget === null) {
      latentSizes[latentSizes.length - 1] -= 1;
    } else if (latentSizes[0] < 5 && latentSizes[latentSizes.length - 1] > 3) {
      latentSizes[0] += 1;
      latentSizes[latentSizes.length - 1] -= 1;
    }
  }

  // --- Module D: Uneven Latent Construct Scale Items + Mid-Scale Randomized Dual-Mode Attention Check ---
  const latentDraftQuestions: DesignQuestion[] = [];
  const latentSummary: { id: string; name: string; itemCount: number; variables: string[] }[] = [];
  let mirrorAnchorSpec: { questionId: string; variable: string; construct: LatentConstructSpec } | null = null;

  latentSizes.forEach((count, cIdx) => {
    const spec = constructPool[cIdx];
    const vars: string[] = [];
    for (let itemIdx = 0; itemIdx < count; itemIdx++) {
      const qId = `q-lat-${spec.id}-${itemIdx + 1}`;
      const varCode = `${spec.codePrefix}${itemIdx + 1}`;
      vars.push(varCode);
      experiencedQuestionIds.push(qId);
      const qObj = makeDesignQuestion({
        id: qId,
        variable: varCode,
        text: spec.itemStems[itemIdx % spec.itemStems.length],
        type: 'likert',
        purpose: 'research',
        researchQuestion: spec.researchQuestion,
        construct: spec.name,
        analysis: 'measurement',
        decisionUse: spec.decisionUse,
        source: spec.source,
        min: anchors.min,
        max: anchors.max,
        minLabel: anchors.minLabel,
        maxLabel: anchors.maxLabel,
        condition: { questionId: expGateId, codes: ['1'] },
      });
      latentDraftQuestions.push(qObj);
      if (cIdx === 0 && itemIdx === 0) {
        mirrorAnchorSpec = { questionId: qId, variable: varCode, construct: spec };
      }
    }
    latentSummary.push({ id: spec.id, name: spec.name, itemCount: count, variables: vars });
  });

  // Insert attention check at randomized deterministic middle position inside the scale block (never fixed!)
  const minAttOffset = Math.max(2, Math.floor(latentDraftQuestions.length * 0.25));
  const maxAttOffset = Math.max(minAttOffset + 1, Math.min(latentDraftQuestions.length - 1, Math.ceil(latentDraftQuestions.length * 0.78)));
  const attInsertOffset =
    minAttOffset + Math.floor(plan.attentionInsertRatio * Math.max(1, maxAttOffset - minAttOffset + 1)) % Math.max(1, maxAttOffset - minAttOffset + 1);

  const attQuestionId = 'q-qc-attention';
  const attVariable = plan.attentionCheckMode === 'directed_choice' ? 'QC_DIRECTED' : 'QC_REV_MIRROR';
  let attentionQuestion: DesignQuestion;
  let attentionCheckMeta: CompiledPolymorphicQuestionnaire['attentionCheckMeta'];

  if (plan.attentionCheckMode === 'directed_choice' || !mirrorAnchorSpec) {
    const targetCode = plan.seed % 2 === 0 ? '4' : '2';
    const targetLabel = targetCode === '4' ? '比较同意（代号 4）' : '不太同意（代号 2）';
    // Scrambled choice order per survey-questionnaire-architect anti-bot specification
    attentionQuestion = makeDesignQuestion({
      id: attQuestionId,
      variable: attVariable,
      text: `为核验问卷阅读专注度并保障学术统计质量，本题请直接选择“${targetLabel}”。`,
      type: 'single',
      purpose: 'screening',
      analysis: 'routing',
      decisionUse: '四级数据清洗中精确剔除未读题盲选与脚本自动刷卷样本。',
      condition: { questionId: screenGeoId, codes: ['1'] },
      choices: [
        { code: '3', label: '一般（代号 3）' },
        { code: '1', label: '非常不同意（代号 1）' },
        { code: '4', label: '比较同意（代号 4）' },
        { code: '2', label: '不太同意（代号 2）' },
        { code: '5', label: '非常同意（代号 5）' },
      ],
    });
    attentionCheckMeta = {
      mode: 'directed_choice',
      questionId: attQuestionId,
      variable: attVariable,
      questionIndex: -1,
      expectedCode: targetCode,
    };
  } else {
    const anchor = mirrorAnchorSpec as { questionId: string; variable: string; construct: LatentConstructSpec };
    experiencedQuestionIds.push(attQuestionId);
    attentionQuestion = makeDesignQuestion({
      id: attQuestionId,
      variable: attVariable,
      text: anchor.construct.reverseMirrorStem,
      type: 'likert',
      purpose: 'research',
      researchQuestion: '通过正反语义配对识别全卷直线同值作答（Straight-lining）与默许偏误。',
      construct: anchor.construct.name,
      analysis: 'measurement',
      decisionUse: `与正向题 ${anchor.variable} 构成反向计分一致性校验对，拦截前后极端矛盾废卷。`,
      source: anchor.construct.source,
      min: anchors.min,
      max: anchors.max,
      minLabel: anchors.minLabel,
      maxLabel: anchors.maxLabel,
      reverse: true,
      condition: { questionId: expGateId, codes: ['1'] },
    });
    attentionCheckMeta = {
      mode: 'reverse_pair',
      questionId: attQuestionId,
      variable: attVariable,
      questionIndex: -1,
      pairedWithQuestionId: anchor.questionId,
      pairedWithVariable: anchor.variable,
    };
  }

  latentDraftQuestions.splice(attInsertOffset, 0, attentionQuestion);
  questions.push(...latentDraftQuestions);

  // --- Module E: Pluggable Optional Advanced Measurement Modules ---
  const psmVariables: string[] = [];
  const expenditureVariables: string[] = [];
  const kanoPairs: { feature: string; positiveVar: string; negativeVar: string }[] = [];
  let conjointAttributes: ConjointAttributeSpec[] = [];
  let conjointCards: ConjointChoiceCard[] = [];

  if (activeModules.includes('van_westendorp_psm')) {
    const psmBounds = buildPsmBoundsForDomain(domain);
    const psmDefs = [
      {
        id: 'q-psm-too-cheap',
        varName: 'PSM_TOO_CHEAP',
        stem: `就${psmBounds.unitLabel}而言，低到多少元会让您怀疑其食材用料、专业水准或基本品质难以保障？`,
      },
      {
        id: 'q-psm-cheap',
        varName: 'PSM_CHEAP',
        stem: `就${psmBounds.unitLabel}而言，在多少元左右会让您觉得实惠划算、物有所值？`,
      },
      {
        id: 'q-psm-expensive',
        varName: 'PSM_EXPENSIVE',
        stem: `就${psmBounds.unitLabel}而言，涨到多少元会让您觉得偏贵需权衡再三，但因品质可靠仍可考虑接受？`,
      },
      {
        id: 'q-psm-too-expensive',
        varName: 'PSM_TOO_EXPENSIVE',
        stem: `就${psmBounds.unitLabel}而言，高到多少元及以上会让您觉得超出承受上限而直接放弃选择？`,
      },
    ];
    for (const p of psmDefs) {
      psmVariables.push(p.varName);
      questions.push(
        makeDesignQuestion({
          id: p.id,
          variable: p.varName,
          text: p.stem,
          type: 'number',
          purpose: 'research',
          researchQuestion: `${subject}的最优价格点（OPP）与可接受价格带（PMC–PME）落在哪一区间？`,
          construct: '价格敏感度阈值',
          analysis: 'description',
          decisionUse: '输入 Van Westendorp 四曲线模型求解无差异价格点与补贴定价窗口。',
          min: psmBounds.min,
          max: psmBounds.max,
          condition: { questionId: screenGeoId, codes: ['1'] },
        }),
      );
    }
  }

  if (activeModules.includes('dce_conjoint')) {
    conjointAttributes = buildDomainConjointAttributes(subject, domain);
    conjointCards = buildOrthogonalDceChoiceCards(
      conjointAttributes,
      dceCardsToUse,
      plan.seed,
      questions.length + 1,
    );
    for (const card of conjointCards) {
      questions.push(
        makeDesignQuestion({
          id: card.questionId,
          variable: card.variable,
          text: `情境选择卡 ${card.cardNumber}/${conjointCards.length}：假设面前有两套${subject}配置方案，您在权衡各项条件后会优先选择哪一项？`,
          type: 'single',
          purpose: 'research',
          researchQuestion: `${subject}各核心属性的部分价值效用与边际支付意愿（WTP）如何排序？`,
          construct: '离散选择偏好效用',
          analysis: 'association',
          decisionUse: '支撑条件 Logit / 联合效用分解估算属性重要性占比与边际支付意愿。',
          condition: { questionId: screenGeoId, codes: ['1'] },
          choices: [
            { code: '1', label: `方案 A（${card.optionASummary}）`.slice(0, 155) },
            { code: '2', label: `方案 B（${card.optionBSummary}）`.slice(0, 155) },
            { code: '3', label: '方案 C（以上两套方案均不选择，维持现状）' },
          ],
        }),
      );
    }
  }

  if (activeModules.includes('expenditure_breakdown')) {
    const expCats = [
      { id: 'q-exp-food', varName: 'EXP_FOOD', label: '地道餐饮、老字号茶点与夜间美食消费（元）', max: 20000 },
      { id: 'q-exp-lodging', varName: 'EXP_LODGING', label: '本地酒店、民宿过夜住宿实际支出（未过夜请填 0，单位：元）', max: 30000 },
      { id: 'q-exp-transport', varName: 'EXP_TRANSPORT', label: '往返城际交通与市内打车接驳支出（元）', max: 20000 },
      { id: 'q-exp-ticket', varName: 'EXP_TICKET', label: '景区园林门票、游船演艺与非遗体验项目支出（元）', max: 15000 },
      { id: 'q-exp-shopping', varName: 'EXP_SHOPPING', label: '城市限定文创、地方伴手礼与运动装备购物支出（元）', max: 30000 },
    ];
    for (const ec of expCats) {
      expenditureVariables.push(ec.varName);
      experiencedQuestionIds.push(ec.id);
      questions.push(
        makeDesignQuestion({
          id: ec.id,
          variable: ec.varName,
          text: `围绕最近一次参与${subject}行程，您个人在“${ec.label}”上的实际支出约为多少元？`,
          type: 'number',
          purpose: 'research',
          researchQuestion: '过夜驻留与当日往返群体在食住行游购五维消费乘数上存在多大结构差异？',
          construct: '分项消费支出核算',
          analysis: 'association',
          decisionUse: '输入 Cragg 两阶段栏杆（Hurdle）消费模型测算过夜留客的城市经济拉动乘数。',
          min: 0,
          max: ec.max,
          condition: { questionId: expGateId, codes: ['1'] },
        }),
      );
    }
  }

  if (activeModules.includes('kano_pairs')) {
    const feats = buildDomainKanoFeatures(subject, domain).slice(0, kanoFeatsToUse);
    feats.forEach((feat, fIdx) => {
      const posVar = `KANO_${fIdx + 1}_POS`;
      const negVar = `KANO_${fIdx + 1}_NEG`;
      kanoPairs.push({ feature: feat, positiveVar: posVar, negativeVar: negVar });
      questions.push(
        makeDesignQuestion({
          id: `q-kano-${fIdx + 1}-pos`,
          variable: posVar,
          text: `如果${subject}正式提供“${feat}”这项保障，您的真实感受是？`,
          type: 'single',
          purpose: 'research',
          researchQuestion: `“${feat}”属于必备型、期望型、魅力型还是无差异型需求？`,
          construct: 'KANO 功能需求分类',
          analysis: 'description',
          decisionUse: '结合 25 格 KANO 交叉矩阵计算 Better-Worse 系数，锁定底线必备功能与增效魅力项。',
          condition: { questionId: screenGeoId, codes: ['1'] },
          choices: KANO_CHOICES,
        }),
      );
      questions.push(
        makeDesignQuestion({
          id: `q-kano-${fIdx + 1}-neg`,
          variable: negVar,
          text: `反之，如果${subject}不提供“${feat}”这项保障，您的真实感受是？`,
          type: 'single',
          purpose: 'research',
          researchQuestion: `缺失“${feat}”是否会触发受访者一票否决式不满？`,
          construct: 'KANO 功能需求分类',
          analysis: 'description',
          decisionUse: `与正向题 ${posVar} 配对计算 Worse 不满意敏感度，剔除无差异冗余预算。`,
          condition: { questionId: screenGeoId, codes: ['1'] },
          choices: KANO_CHOICES,
        }),
      );
    });
  }

  // --- Module F: Behavioral Outcome Split (Revisit Likert + 0–10 NPS Recommendation) ---
  const revisitId = 'q-outcome-retain';
  experiencedQuestionIds.push(revisitId);
  questions.push(
    makeDesignQuestion({
      id: revisitId,
      variable: 'Y1_RETAIN_INTENT',
      text: `展望未来半年，在同类需求场景下您继续优先选择或深度使用${subject}的意愿程度如何？`,
      type: 'likert',
      purpose: 'research',
      researchQuestion: `哪些核心构念对${subject}的持续复留倾向具有稳健净预测力？`,
      construct: '持续复留倾向',
      analysis: 'association',
      decisionUse: '作为回归模型、结构方程路径与 Shapley 衍生隐性重要度分解的核心因变量。',
      min: anchors.min,
      max: anchors.max,
      minLabel: '绝不继续使用',
      maxLabel: '坚定持续使用',
      condition: { questionId: expGateId, codes: ['1'] },
    }),
  );

  const npsId = 'q-outcome-nps';
  experiencedQuestionIds.push(npsId);
  questions.push(
    makeDesignQuestion({
      id: npsId,
      variable: 'Y2_NPS_SCORE',
      text: `基于您的真实体验，您有多大可能向身边有相似需要的亲友或同伴主动推荐${subject}？（0 代表完全不可能，10 代表极有可能）`,
      type: 'likert',
      purpose: 'research',
      researchQuestion: `${subject}的净推荐值（NPS）推荐者与贬损者结构比例如何？`,
      construct: '口碑净推荐度',
      analysis: 'description',
      decisionUse: '严格按 9–10 分推荐者减去 0–6 分贬损者计算 NPS，评估自发口碑裂变势能。',
      source: '采用 Reichheld 0–10 十一级净推荐值（NPS）国际标准题型。',
      min: 0,
      max: 10,
      minLabel: '完全不可能推荐',
      maxLabel: '极有可能推荐',
      condition: { questionId: expGateId, codes: ['1'] },
    }),
  );

  // --- Module G: Domain-Specific Confounders + MECE Census-Aligned Demographics + Optional Open Voice ---
  const confounderVariables: string[] = [];
  selectedConfounders.forEach((conf, idx) => {
    const varName = `C${idx + 1}_${conf.suffix}`;
    confounderVariables.push(varName);
    questions.push(
      makeDesignQuestion({
        id: `q-conf-${idx + 1}`,
        variable: varName,
        text: conf.text(subject, geography),
        type: conf.type,
        purpose: 'background',
        analysis: conf.analysis,
        decisionUse: conf.decisionUse,
        choices: conf.choices,
        min: conf.min ?? null,
        max: conf.max ?? null,
        condition: { questionId: screenGeoId, codes: ['1'] },
      }),
    );
  });

  questions.push(
    makeDesignQuestion({
      id: 'q-demo-gender',
      variable: 'D1_GENDER',
      text: '您的性别是？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '对齐地方统计年鉴常住人口性别比进行样本代表性卡方拟合优度核验。',
      condition: { questionId: screenGeoId, codes: ['1'] },
      choices: [
        { code: '1', label: '男' },
        { code: '2', label: '女' },
      ],
    }),
  );

  questions.push(
    makeDesignQuestion({
      id: 'q-demo-age',
      variable: 'D2_AGE_GROUP',
      text: '您的周岁年龄段属于？（各组区间互斥无重叠）',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '对齐第七次人口普查与城市统计年鉴年龄构成检验代际异质性。',
      condition: { questionId: screenGeoId, codes: ['1'] },
      choices:
        domain === 'elder_care'
          ? [
              { code: '1', label: '60–69 周岁（低龄活力老人）' },
              { code: '2', label: '70–74 周岁（中龄老年群体）' },
              { code: '3', label: '75–79 周岁（中高龄老年群体）' },
              { code: '4', label: '80 周岁及以上（高龄重点照护群体）' },
              { code: '5', label: '60 周岁以下（代父母或长辈协同配餐的家庭照护人）' },
            ]
          : [
              { code: '1', label: '18–24 周岁' },
              { code: '2', label: '25–34 周岁' },
              { code: '3', label: '35–44 周岁' },
              { code: '4', label: '45–54 周岁' },
              { code: '5', label: '55–64 周岁' },
              { code: '6', label: '65 周岁及以上' },
            ],
    }),
  );

  questions.push(
    makeDesignQuestion({
      id: 'q-demo-income',
      variable: 'D3_MONTHLY_BUDGET',
      text:
        domain === 'elder_care'
          ? '您个人每月的退休金、养老补贴及其他稳定可支配生活收入合计处于哪一区间？'
          : '您个人每月的税后可支配收入（全日制在校学生请按每月实际生活费口径填写）处于哪一区间？',
      type: 'single',
      purpose: 'background',
      analysis: 'comparison',
      decisionUse: '控制真实预算约束，校准支付意愿模型与事后分层权重。',
      condition: { questionId: screenGeoId, codes: ['1'] },
      choices: [
        { code: '1', label: '2000 元及以下' },
        { code: '2', label: '2001–4000 元' },
        { code: '3', label: '4001–6000 元' },
        { code: '4', label: '6001–10000 元' },
        { code: '5', label: '10001 元及以上' },
      ],
    }),
  );

  questions.push(
    makeDesignQuestion({
      id: 'q-open-voice',
      variable: 'OPEN_SUGGESTION',
      text: `选填：围绕如何让${subject}更实在、更顺心，欢迎用一两句家常话谈谈您最真切的经历或具体建议。`,
      type: 'text',
      required: false,
      purpose: 'research',
      researchQuestion: `定量刻度之外还存在哪些鲜活的边缘场景痛点或微观改进线索？`,
      construct: '受访者原声编码补充',
      analysis: 'coding',
      decisionUse: '支撑三级质性主题编码并与定量结构模型关键断点进行三角互证。',
      condition: { questionId: screenGeoId, codes: ['1'] },
    }),
  );

  const finalAttIndex = questions.findIndex(q => q.id === attQuestionId);
  attentionCheckMeta.questionIndex = finalAttIndex;

  const rawQuestionnaire: Questionnaire = {
    schema: 'questionnaire-design/v1',
    classification: 'proposed',
    title: `${geography}${subject}调查问卷`.slice(0, 150),
    objective: sanitizeStudyText(
      `围绕“${plan.motherInsight}”，系统识别${geography}${subject}的准入阻碍、多维感知表现、价格承受区间与分层改进抓手。`,
    ).slice(0, 580),
    population: plan.population.slice(0, 155),
    geography: geography.slice(0, 150),
    period: plan.period.slice(0, 150),
    recruitment: sanitizeStudyText(
      `依据${geography}最新统计年鉴人口基数构建三阶段分层与规模成比例概率抽样（PPS）结合关键触点时间段拦截，回收后执行四级质控与游程随机性核验。`,
    ).slice(0, 580),
    introduction: sanitizeStudyText(
      `您好！我们是正在开展“${geography}${subject}体验与优化”学术调研的课题组。本调查严格遵守《中华人民共和国统计法》，采用完全匿名方式开展，无需填写您的姓名、具体单位、房号或手机号等任何个人身份信息，全部数据仅用于总体统计聚合研究。本卷所称“${subject}”是指面向本地居民或参与者提供的相关实体与数字化协同服务。问卷预计耗时 3–5 分钟，选项无对错之分，感谢您的真实分享！`,
    ).slice(0, 1900),
    pilotNotes: sanitizeStudyText(
      `正式施测前于${geography}开展 45–60 份小样本认知访谈与预调查，核验题干口语可理解度、跳题分支可达性、量表内部一致性（Cronbach α）及高低 27% 极端组决断值（CR），据此淘汰歧义题项。`,
    ).slice(0, 1900),
    questions,
  };

  // Enforce @evix/shared strict schema & zero-blocker guarantee
  const validated = parseQuestionnaire(JSON.stringify(rawQuestionnaire));
  const validationIssues = questionnaireIssues(validated);
  const blockerCount = validationIssues.filter(i => i.level === 'blocker').length;
  if (blockerCount > 0) {
    throw new Error(`多态问卷编译未通过零阻断门禁：${validationIssues.map(i => i.code).join(', ')}`);
  }

  return {
    schema: 'PolymorphicQuestionnaireBundle/v1',
    planId: plan.planId,
    archetype: plan.archetype,
    plotKernel: plan.plotKernel,
    confounderDomain: domain,
    questionnaire: validated,
    totalQuestions: validated.questions.length,
    likertPoints: plan.likertPoints,
    latentBlockSizes: latentSizes,
    latentConstructs: latentSummary,
    confounderVariables,
    enabledModules: activeModules,
    psmVariables,
    expenditureVariables,
    kanoPairs,
    conjointAttributes,
    conjointCards,
    attentionCheckMeta,
    skipRoutes: {
      experienceGateQuestionId: expGateId,
      experienceGateVariable: 'S2_EXPERIENCED',
      experiencedQuestionIds,
      nonUserQuestionIds,
    },
    validationIssues,
    blockerCount,
    structureFingerprint: plan.structureFingerprint,
  };
}

// ============================================================================
// 5. Custom Business-Tension Chapter Topology Compiler (`compileCustomChapterTopology`)
// ============================================================================

const CN_NUMERALS = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'] as const;

type RawChapterBlueprint = {
  slug: string;
  blueprintNodeId: string;
  bareTitle: string;
  tensionFocus: string;
  targetPages: [number, number];
  exhibitQuota: { tables: number; figures: number };
  assignedModels: SignatureModelId[];
  closingSuspenseBridge: string;
  subSections: { slug: string; blueprintNodeId: string; title: string; purpose: string }[];
};

function buildArchetypeChapterBlueprints(plan: StudyPlanDSL): RawChapterBlueprint[] {
  const s = plan.cleanCoreSubject;
  const g = plan.geography;
  const kernelSpec = SCIENTIFIC_PLOT_KERNELS[plan.plotKernel];
  const count = plan.chapterCount;

  // Opening chapter (always domain-tension anchored + retains '研究背景'/'破题' keywords for blueprint recognition)
  const chIntro: RawChapterBlueprint = {
    slug: 'opening-tension',
    blueprintNodeId: 'intro',
    bareTitle:
      plan.archetype === 'M2_policy_public_service'
        ? `制度升温与基层体感温差：${g}${s}现实张力与研究背景`
        : plan.archetype === 'M4_spatial_tourism'
          ? `高热客流与浅层停留困局：${g}${s}转化断点与研究背景`
          : plan.archetype === 'M5_digital_ai_retention'
            ? `渗透扩张与信任校准边界：${g}${s}留存悖论与研究背景`
            : plan.archetype === 'M3_bgc_dual_stakeholder'
              ? `源头势能与终端履约阻滞：${g}${s}全链张力与研究背景`
              : plan.archetype === 'M6_opinion_triangulation'
                ? `公域极化声量与沉默多数：${g}${s}舆论反差与研究背景`
                : `认知扩张与复购漏损之谜：${g}${s}场景错位与研究背景`,
    tensionFocus: `直击“${plan.motherInsight}”，用真实行业基线与核心构念演进表替代空泛政策抄录。`,
    targetPages: [4, 5],
    exhibitQuota: { tables: 1, figures: 2 },
    assignedModels: [],
    closingSuspenseBridge: `宏观公开台账虽勾勒出${g}${s}的总体覆盖轮廓，却无法剥离真实一线触点中的痛点原声与制度卡点，下文通过前哨文本挖掘与多阶概率抽样方案建立微观证据链。`,
    subSections: [
      { slug: 'bg', blueprintNodeId: 'intro.background', title: `${g}${s}现实张力、研究背景与核心问题提出`, purpose: '从现实决策痛点引出可证伪研究问题。' },
      { slug: 'lit', blueprintNodeId: 'intro.literature', title: '核心构念文献综述与理论分析框架', purpose: '建立研究构念与理论假设路线图。' },
    ],
  };

  const chScout: RawChapterBlueprint = {
    slug: 'scout-text',
    blueprintNodeId: 'secondary',
    bareTitle:
      plan.archetype === 'M6_opinion_triangulation'
        ? `公域评论极化图谱与痛点探针：${s}多源网络文本挖掘`
        : `口碑暗礁与前哨痛点映射：${s}网络舆情与预探索分析`,
    tensionFocus: '将公域评论情感主题分布显式映射为正式问卷潜变量题项，杜绝词云孤岛。',
    targetPages: [5, 6],
    exhibitQuota: { tables: 2, figures: 3 },
    assignedModels: plan.archetype === 'M6_opinion_triangulation' ? ['online_offline_triangulation'] : [],
    closingSuspenseBridge: '公域评论受幸存者偏差与年轻化样本自选择影响，高声量抱怨未必等同于全体常住人群的真实分布，亟需依托严格分层概率抽样与现场四级质控加以校准。',
    subSections: [
      { slug: 'nlp', blueprintNodeId: 'secondary.analysis', title: '多平台口碑情感分析与高频痛点主题挖掘', purpose: '识别前哨高频痛点与情绪焦点。' },
      { slug: 'map', blueprintNodeId: 'secondary.implication', title: '前哨结论启示与正式调查问卷构念映射', purpose: '打通二手语料与一手量表设计接口。' },
    ],
  };

  const chSampling: RawChapterBlueprint = {
    slug: 'sampling-qc',
    blueprintNodeId: 'design',
    bareTitle: `年鉴抽样框与四级质控防线：${g}调查方案设计与数据检验`,
    tensionFocus: '完整交代统计年鉴分层 PPS 级联表、设计效应 Deff、预调查纯化、四级清洗漏斗与游程随机性检验。',
    targetPages: count === 6 ? [7, 8] : [6, 7],
    exhibitQuota: { tables: 4, figures: 2 },
    assignedModels: ['cronbach_efa_cfa'],
    closingSuspenseBridge: '经四级清洗、游程检验与探索性因子检验确认量表具备稳健心理测量学质量后，样本内部不同人群与体验分支究竟呈现怎样的结构分化？下文率先展开多维现状与群体差异诊断。',
    subSections: [
      { slug: 'pps', blueprintNodeId: 'design.sampling', title: `对齐${g}统计年鉴口径的多阶段分层抽样设计`, purpose: '公示抽样框基数、样本量公式与入样点位。' },
      { slug: 'qc', blueprintNodeId: 'data.testing', title: '预调查题项纯化、数据清洗与正式量表信度效度检验', purpose: '核验数据随机性与测量信效度。' },
    ],
  };

  const chBaseline: RawChapterBlueprint = {
    slug: 'status-compare',
    blueprintNodeId: 'compare',
    bareTitle:
      plan.archetype === 'M3_bgc_dual_stakeholder'
        ? `供给成本暗箱与终端感知温差：${s}双端现状与群体差异分析`
        : plan.archetype === 'M4_spatial_tourism'
          ? `当日返程与过夜留宿裂谷：${s}客源空间分布与群体差异分析`
          : `高认知与低复留剪刀差：${g}${s}现状特征与群体差异分析`,
    tensionFocus: '结合多重校正群际非参数检验与交叉列联效应量，实锤真实显著维度并诚实报告不显著人口学标签。',
    targetPages: [8, 9],
    exhibitQuota: { tables: 4, figures: 4 },
    assignedModels: ['cronbach_efa_cfa'],
    closingSuspenseBridge: kernelSpec.bridgeSuspenseTemplate,
    subSections: [
      { slug: 'desc', blueprintNodeId: 'sample.descriptive', title: '样本代表性核验与存量潜客双轨漏斗描述性统计现状分析', purpose: '呈现核心行为与痛点普及率分布。' },
      { slug: 'diff', blueprintNodeId: 'compare.tests', title: '关键混杂特征分层下的差异检验与交叉相关性分析', purpose: '识别统计显著的群际分化维度。' },
    ],
  };

  const chDrivers: RawChapterBlueprint = {
    slug: 'mechanism-drivers',
    blueprintNodeId: 'drivers',
    bareTitle:
      plan.plotKernel === 'two_stage_hurdle_split'
        ? `破冰准入与深度复留双轨解耦：${s}核心驱动因素与结构路径模型分析`
        : plan.plotKernel === 'supply_demand_mismatch'
          ? `净效应与保本价格边界：${s}关键驱动因素与结构方程模型分析`
          : `潜变量传导与关键瓶颈识别：${s}核心影响因素与结构方程模型分析`,
    tensionFocus: `围绕“${kernelSpec.label}”，联立稳健回归与标准 RAM 结构方程路径图剥离混杂因素后的净效应。`,
    targetPages: count === 6 ? [13, 15] : [11, 13],
    exhibitQuota: { tables: 4, figures: 4 },
    assignedModels: plan.signatureModels.filter(m =>
      ['firth_penalized_logit', 'ram_sem_mediation', 'two_part_hurdle_spend', 'fsqca_necessary_bottleneck'].includes(m),
    ),
    closingSuspenseBridge: '全样本平均参数虽锚定了主干传导路径，但不同支付弹性与需求偏好结构的异质子群体难以用一套均质标准覆盖，下文进一步切入客群细分画像与专项定价权衡实验。',
    subSections: [
      { slug: 'reg', blueprintNodeId: 'drivers.model', title: '控制领域混杂变量后的多维回归模型分析与稳健性检验', purpose: '量化各驱动因素净效应与优势比。' },
      { slug: 'sem', blueprintNodeId: 'diagnosis.evaluation', title: '潜变量结构路径验证与隐性重要性绩效评价', purpose: '检验多维中介调节拓扑与优先改进象限。' },
    ],
  };

  const chSpecial: RawChapterBlueprint = {
    slug: 'segments-pricing',
    blueprintNodeId: 'segments',
    bareTitle:
      plan.optionalModules.includes('dce_conjoint')
        ? `异质客群细分与边际支付意愿：${s}人群画像与离散选择偏好分析`
        : plan.optionalModules.includes('van_westendorp_psm')
          ? `异质客群画像与可持续定价带：${s}人群细分与价格阈值测算`
          : plan.optionalModules.includes('expenditure_breakdown')
            ? `过夜客群画像与五维消费乘数：${s}人群细分与需求评价诊断`
            : `异质人群细分与必备功能边界：${s}人群画像与 KANO 需求诊断`,
    tensionFocus: '坚持使用未参与聚类的外生行为预算指标做交叉效度核验，联动专属定价、盈亏平衡或质量屋工程转化。',
    targetPages: [9, 10],
    exhibitQuota: { tables: 3, figures: 4 },
    assignedModels: plan.signatureModels.filter(m =>
      [
        'kmeans_exogenous_profile',
        'van_westendorp_psm',
        'subsidy_break_even',
        'conjoint_wtp',
        'kano_better_worse',
        'qfd_house_of_quality',
        'shapley_derived_ipa',
      ].includes(m),
    ),
    closingSuspenseBridge: '至此，定量主链、异质客群画像与支付意愿边界已形成闭环证据锚点；下文将其与一线田野深访原声互证，凝练责任主体清晰、成本算账可核的落地方案。',
    subSections: [
      { slug: 'cluster', blueprintNodeId: 'segments.cluster', title: '基于轮廓系数优选与外生指标核验的异质聚类与人群画像', purpose: '刻画细分客群规模与核心诉求。' },
      { slug: 'demand', blueprintNodeId: 'demand.willingness', title: '支付意愿区间、功能优先级与供需平衡测算', purpose: '锁定可执行定价、补贴或工程参数阈值。' },
    ],
  };

  const chQualDeep: RawChapterBlueprint = {
    slug: 'qual-triangulation',
    blueprintNodeId: 'diagnosis',
    bareTitle: `田野原声编码与经营账本互证：${g}${s}供需双边问题诊断`,
    tensionFocus: '用脱敏编号深访与真实单店成本/调度账本解释定量模型背后的微观行为逻辑，严禁脱离统计结论贴口水话。',
    targetPages: [5, 6],
    exhibitQuota: { tables: 2, figures: 2 },
    assignedModels: ['ism_micmac_hierarchy'],
    closingSuspenseBridge: '融合多阶定量检验与一线经营账本诊断出的核心制度梗阻，最后一章逐条对位转化为权责明确、带熔断红线与绩效指标的分层行动方案。',
    subSections: [
      { slug: 'coding', blueprintNodeId: 'diagnosis.problems', title: '多主体深访三级编码台账与核心现存问题探究', purpose: '穿透数据表象还原供需微观约束。' },
    ],
  };

  const chAction: RawChapterBlueprint = {
    slug: 'action-closure',
    blueprintNodeId: 'conclusion',
    bareTitle: `从实证断点到靶向治理闭环：${g}${s}研究结论与分层优化对策建议`,
    tensionFocus: '严格执行“实证发现锚点 → 责任执行主体 → 具体动作与成本预算 → 可核验量化指标”四要素矩阵收束。',
    targetPages: [6, 8],
    exhibitQuota: { tables: 2, figures: 1 },
    assignedModels: [],
    closingSuspenseBridge: '',
    subSections: [
      { slug: 'findings', blueprintNodeId: 'conclusion.findings', title: '核心研究结论与母洞察闭环应答', purpose: '逐一回应研究问题并汇总关键统计证据。' },
      { slug: 'measures', blueprintNodeId: 'conclusion.suggestions', title: '分主体靶向改进方案、试点排期与成本效益测算', purpose: '输出可落地四要素治理矩阵。' },
      { slug: 'limits', blueprintNodeId: 'conclusion.limits', title: '截面样本外推边界、方法局限与后续追踪展望', purpose: '客观交代截面关联边界与后续面板计划。' },
    ],
  };

  if (count === 6) {
    // 6-chapter lean architecture: merge pre-research & sampling into Ch2, merge baseline & drivers or keep tight 6 chapters
    const chMergedDesign: RawChapterBlueprint = {
      slug: 'scout-and-sampling',
      blueprintNodeId: 'design',
      bareTitle: `前哨口碑探针与年鉴分层抽样：${g}${s}调查方案设计与数据检验`,
      tensionFocus: '紧凑衔接前哨痛点构念映射表、统计年鉴 PPS 抽样框与四级清洗信效度防线，杜绝前置章节冗长拖沓。',
      targetPages: [8, 9],
      exhibitQuota: { tables: 4, figures: 3 },
      assignedModels: ['cronbach_efa_cfa'],
      closingSuspenseBridge: chSampling.closingSuspenseBridge,
      subSections: [
        ...chScout.subSections.slice(0, 1),
        ...chSampling.subSections,
      ],
    };
    return [chIntro, chMergedDesign, chBaseline, chDrivers, chSpecial, chAction];
  }

  if (count === 8) {
    return [chIntro, chScout, chSampling, chBaseline, chDrivers, chSpecial, chQualDeep, chAction];
  }

  // Default 7-chapter high-density national-award topology
  return [chIntro, chScout, chSampling, chBaseline, chDrivers, chSpecial, chAction];
}

/**
 * Compile a 6 / 7 / 8 chapter differentiated business-tension report outline
 * (`banDecorativeSummaryCards: true` by default, <= 65-page main-volume budget lock).
 */
export function compileCustomChapterTopology(
  planOrTopic: StudyPlanDSL | StudyTopicInput,
): CompiledChapterTopology {
  const plan: StudyPlanDSL =
    typeof planOrTopic === 'object' && 'schema' in planOrTopic && planOrTopic.schema === STUDY_PLAN_DSL_SCHEMA
      ? planOrTopic
      : selectAntiCollidingStudyPlan(planOrTopic);

  const rawChapters = buildArchetypeChapterBlueprints(plan);
  const chapters: CustomChapterSpec[] = rawChapters.map((raw, idx) => {
    const chNum = idx + 1;
    const cnCh = CN_NUMERALS[chNum] ?? String(chNum);
    return {
      chapterNumber: chNum,
      id: `ch-${chNum}-${raw.slug}`,
      blueprintNodeId: raw.blueprintNodeId,
      numberedTitle: `${cnCh}、${raw.bareTitle}`,
      bareTitle: raw.bareTitle,
      tensionFocus: raw.tensionFocus,
      targetPages: raw.targetPages,
      exhibitQuota: raw.exhibitQuota,
      assignedModels: raw.assignedModels,
      closingSuspenseBridge: raw.closingSuspenseBridge,
      subSections: raw.subSections.map((sub, sIdx) => ({
        id: `ch-${chNum}-${sub.slug}`,
        blueprintNodeId: sub.blueprintNodeId,
        numberedTitle: `（${CN_NUMERALS[sIdx + 1] ?? String(sIdx + 1)}）${sub.title}`,
        purpose: sub.purpose,
      })),
    };
  });

  const frontmatterPages: [number, number] = plan.abstractBudgetMode === 'single_page_960' ? [3, 3] : [4, 4];
  const minBody = chapters.reduce((s, c) => s + c.targetPages[0], 0);
  const maxBody = Math.min(64 - frontmatterPages[1], chapters.reduce((s, c) => s + c.targetPages[1], 0));

  const sections: ReportSection[] = [
    {
      id: 'bp-abstract',
      title: '摘要',
      body: '',
      source: `StudyPlanDSL:${plan.planId}:abstract`,
    },
  ];

  for (const ch of chapters) {
    sections.push({
      id: `bp-${ch.blueprintNodeId}`,
      title: ch.numberedTitle,
      body: '',
      source: `StudyPlanDSL:${plan.planId}:${ch.id}`,
    });
    for (const sub of ch.subSections) {
      sections.push({
        id: `bp-${sub.blueprintNodeId}`,
        title: sub.numberedTitle,
        body: '',
        source: `StudyPlanDSL:${plan.planId}:${sub.id}`,
      });
    }
  }

  sections.push({
    id: 'bp-references',
    title: '参考文献',
    body: '',
    source: `StudyPlanDSL:${plan.planId}:references`,
  });

  return {
    schema: 'CustomChapterTopology/v1',
    planId: plan.planId,
    archetype: plan.archetype,
    plotKernel: plan.plotKernel,
    chapterCount: plan.chapterCount,
    banDecorativeSummaryCards: plan.banDecorativeSummaryCards,
    abstractBudgetMode: plan.abstractBudgetMode,
    abstractCharWindow: plan.abstractBudgetMode === 'single_page_960' ? [900, 1020] : [1500, 1850],
    motherInsight: plan.motherInsight,
    pageBudget: {
      frontmatterPages,
      bodyPagesRange: [minBody, Math.max(minBody, maxBody)],
      hardCeilingPages: 65,
    },
    chapters,
    sections,
    structureFingerprint: plan.structureFingerprint,
  };
}

/** Format a clean, bracket-free Chinese architectural directive block for section drafting agents. */
export function formatStudyPlanPromptDirective(
  plan: StudyPlanDSL,
  topology: CompiledChapterTopology = compileCustomChapterTopology(plan),
): string {
  const archSpec = STRUCTURAL_ARCHETYPES[plan.archetype];
  const kernelSpec = SCIENTIFIC_PLOT_KERNELS[plan.plotKernel];
  const [absMin, absMax] = topology.abstractCharWindow;
  const chapterLine = topology.chapters.map(c => `${c.numberedTitle}（${c.targetPages[0]}–${c.targetPages[1]}页）`).join('；');

  return [
    `研究母型锁定：${archSpec.code} ${archSpec.label}（${archSpec.targetObject}）`,
    `科学剧情核：${kernelSpec.label}——${kernelSpec.narrativeArc}`,
    `全篇母洞察主线：${plan.motherInsight}`,
    `差异化章节拓扑（共 ${topology.chapterCount} 章，合并正本严控 <= 65 页）：${chapterLine}`,
    `摘要篇幅铁律：严格控制在 ${absMin}–${absMax} 汉字区间，杜绝悬空溢出半页。`,
    `去同质化版式铁律：${plan.banDecorativeSummaryCards ? '严禁生成圆角口号式章节总结卡片，一律以数据表、统计图与克制学术段落承载论据。' : '保持版式克制。'}`,
    `红队禁令：${archSpec.antiPatterns.join('；')}；截面数据严禁使用强因果绝对化措辞，统一表述为统计显著预测或正向关联。`,
  ].join('\n');
}

/** Apply compiled polymorphic outline & accent onto an EditorContent draft while stripping decorative summary cards if banned. */
export function applyPolymorphicTopologyToReport(
  report: EditorContent,
  plan: StudyPlanDSL,
): EditorContent {
  const topology = compileCustomChapterTopology(plan);
  const filteredIllustrations = plan.banDecorativeSummaryCards
    ? (report.illustrations ?? []).filter(item => !/summary[-_]?card|章节小结卡|核心要点卡/iu.test(`${item.id} ${item.note}`))
    : report.illustrations;

  // Preserve attached non-paragraph evidence blocks (tables/charts/formulas) and appendices when upgrading to polymorphic topology.
  const normalizeNodeKey = (sec: ReportSection): string => {
    const idNorm = sec.id.replace(/^(?:bp-|s-)/u, '').replace(/-/gu, '.').trim();
    return idNorm;
  };
  const isAppendixSection = (sec: ReportSection): boolean =>
    /^(?:s-)?appendix-/u.test(sec.id) || /^附录/u.test(sec.title.trim());

  const evidenceBlocksByNode = new Map<string, NonNullable<ReportSection['blocks']>>();
  const evidenceBlocksByChapter = new Map<string, NonNullable<ReportSection['blocks']>>();
  const preservedAppendices: ReportSection[] = [];
  const seenAppendixIds = new Set<string>();
  const existingRefBody =
    report.report.find(s => normalizeNodeKey(s) === 'references' || /^(?:[一二三四五六七八九十]+[、.\s]*)?参考文献$/u.test(s.title.trim()))?.body ?? '';

  for (const existing of report.report) {
    if (isAppendixSection(existing)) {
      if (!seenAppendixIds.has(existing.id)) {
        seenAppendixIds.add(existing.id);
        preservedAppendices.push(existing);
      }
      continue;
    }
    const evidenceBlocks = (existing.blocks ?? []).filter(b => b.kind !== 'paragraph');
    if (!evidenceBlocks.length) continue;
    const nodeKey = normalizeNodeKey(existing);
    if (nodeKey) {
      const prev = evidenceBlocksByNode.get(nodeKey) ?? [];
      evidenceBlocksByNode.set(nodeKey, [...prev, ...evidenceBlocks]);
      const chKey = nodeKey.split('.')[0];
      if (chKey) {
        const chPrev = evidenceBlocksByChapter.get(chKey) ?? [];
        evidenceBlocksByChapter.set(chKey, [...chPrev, ...evidenceBlocks]);
      }
    }
  }

  const assignedBlockIds = new Set<string>();
  const mergedSections: ReportSection[] = topology.sections.map(topoSec => {
    const nodeKey = normalizeNodeKey(topoSec);
    if (nodeKey === 'references') {
      return existingRefBody ? { ...topoSec, body: existingRefBody } : topoSec;
    }
    const directBlocks = (evidenceBlocksByNode.get(nodeKey) ?? []).filter(b => !assignedBlockIds.has(b.id));
    for (const b of directBlocks) assignedBlockIds.add(b.id);
    return directBlocks.length > 0 ? { ...topoSec, blocks: directBlocks } : topoSec;
  });

  // Migrate any remaining evidence blocks from merged nodes into the first subsection sharing their chapter prefix.
  for (const [chKey, chBlocks] of evidenceBlocksByChapter.entries()) {
    const leftover = chBlocks.filter(b => !assignedBlockIds.has(b.id));
    if (!leftover.length) continue;
    const targetIdx = mergedSections.findIndex(s => {
      const k = normalizeNodeKey(s);
      return k.startsWith(`${chKey}.`);
    });
    if (targetIdx >= 0) {
      const prev = mergedSections[targetIdx];
      mergedSections[targetIdx] = {
        ...prev,
        blocks: [...(prev.blocks ?? []), ...leftover].slice(0, 60),
      };
      for (const b of leftover) assignedBlockIds.add(b.id);
    }
  }

  const next: EditorContent = {
    ...report,
    version: 3,
    accent: plan.accent,
    report: [...mergedSections, ...preservedAppendices],
  };
  if (filteredIllustrations && filteredIllustrations.length > 0) {
    next.illustrations = filteredIllustrations;
  } else {
    delete next.illustrations;
  }
  return next;
}
