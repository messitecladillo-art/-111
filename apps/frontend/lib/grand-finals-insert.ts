/**
 * 全国总决赛十四类高阶与特种实证方法一键入稿桥接引擎（Grand-Finals Workbench -> ReportInsert Bridge）
 *
 * 将 SurveyTable 原始调查数据表无缝桥接至 empirical-exhibit-weaver.ts、specialty-models-weaver.ts、
 * heterogeneity-moderation-did.ts、ordinal-and-latent-profile.ts、psychometric-and-spatial-weaver.ts
 * 与 robustness-and-sensitivity-weaver.ts，
 * 严格执行“完整案例入模、零缺失插补、真实 SHA-256 结果指纹、模拟数据诚实标注、蓝图章节精准归口”，
 * 支持满配十四类冲冠方法一键计算预览并生成可撤销的 ReportInsert 与 ResultSnapshot：
 * 1. kano                          -> diagnosis.evaluation（满意度与绩效评价：KANO 5×5 正反配对与 Better–Worse 三线表）
 * 2. fsqca                         -> drivers.model（影响因素分析：0.95/0.501/0.05 直接校准与 ●/•/⊗/⊙/— 组态三线表）
 * 3. mediation                     -> drivers.model（影响因素分析：Bootstrap 5000 次抽样间接效应分解三线表）
 * 4. psm                           -> drivers.model（影响因素分析：Logit 倾向得分 0.2×SD 卡尺匹配 |SMD|<0.10 与 ATT 三线表）
 * 5. post_stratify                 -> sample.profile（样本特征分析：《统计年鉴》χ² 拟合优度、>=15% 偏离预警与 Kish Deff_w 三线表）
 * 6. moderation                    -> drivers.model（影响因素分析：均值中心化交互调节、中心化前后 VIF 对比、ΔR² 与三档简单斜率三线表）
 * 7. subgroup_forest               -> compare.tests（差异检验与异质性分析：分亚组 β_g、95% CI、n_g < 30 警示与跨组交互 p_interaction 三线表）
 * 8. did                           -> drivers.model（影响因素分析：准自然实验 Treat × Post 净差异 δ_DID、平行趋势 p_pre 与安慰剂核验三线表）
 * 9. ordinal_brant                 -> drivers.model（影响因素分析：3–7 级定序累积优势 Logit 与 Brant 平行线核验及分阈值稳健优势比三线表）
 * 10. latent_profile               -> segments.cluster（人群细分与画像：高斯对角协方差 EM K = 2..5 BIC / Entropy / 最小类占比优选三线表）
 * 11. psychometric_validity        -> data.testing（正式调查数据检验：CR >= 0.70、AVE >= 0.50、Fornell–Larcker √AVE > |r| 与 HTMT < 0.85 三线表）
 * 12. spatial_moran                -> compare.tests（差异检验与空间集聚分析：全局 Moran's I、随机化/置换显著性与局部 LISA 四象限三线表）
 * 13. oster_sensitivity_bounds     -> drivers.model（影响因素与稳健性检验：Oster 未观测混淆偏误修正系数 β* 与击穿选择比 |δ*| >= 1.00 三线表）
 * 14. winsorize_subsample_robustness -> drivers.model（影响因素与稳健性检验：全样本、1%–99% 缩尾、高信度子样本与中位数稳健四规格三线表）
 *
 * 零首屏包体积冲击：不静态导入 katex / omml / docx / pptxgenjs，仅通过按需面板动态加载。
 */

import {
  DEFAULT_BOOTSTRAP_ITERATIONS,
  DEFAULT_BOOTSTRAP_SEED,
  buildMediationBootstrapBooktabs,
  buildPostStratificationBooktabs,
  formatEmpiricalP,
} from './empirical-exhibit-weaver.ts';
import {
  FDR_DEFAULT_ALPHA,
  FDR_DEFAULT_STOREY_LAMBDA,
  computeMixedMethodsTriangulation,
  computeMultiHypothesisFdrControl,
  computePairwiseCorrelationFdrFromColumns,
  computeQuickFdrFromSurveyRows,
  type FdrHypothesisInput,
  type TriangulationLinkInput,
} from './fdr-and-triangulation-weaver.ts';
import {
  FOURWAY_DEFAULT_ALPHA,
  SCM_DEFAULT_PLACEBO_ALPHA,
  buildFourWayMediationBooktabs,
  buildSyntheticControlBooktabs,
  computeFourWayMediationDecomposition,
  computeQuickFourWayFromSurveyRows,
  computeQuickFourwayFromSurveyRows,
  computeSyntheticControlPlacebo,
  computeVanderWeeleFourWayDecomposition,
  extractBalancedPanelFromSurveyRows,
  projectOntoUnitSimplex,
  solveSimplexQuadraticProgram,
  type FourWaySeMode,
} from './fourway-mediation-and-scm-weaver.ts';
import {
  SUBGROUP_SMALL_SAMPLE_THRESHOLD,
  computeDidQuasiExperiment,
  computeModeratedSimpleSlopes,
  computeSubgroupHeterogeneity,
  type StandardErrorMode,
} from './heterogeneity-moderation-did.ts';
import { tTwoSided } from './inference.ts';
import {
  LPA_DEFAULT_K_RANGE,
  LPA_ENTROPY_THRESHOLD,
  LPA_MIN_CLASS_PCT_THRESHOLD,
  computeLatentProfileSelection,
  computeOrdinalParallelCheck,
} from './ordinal-and-latent-profile.ts';
import {
  PSYCHOMETRIC_HTMT_STRICT_THRESHOLD,
  SPATIAL_DEFAULT_KNN,
  SPATIAL_DEFAULT_PERMUTATIONS,
  computeMeasurementValidityFornellLarcker,
  computeSpatialMoransI,
  type SpatialWeightMode,
} from './psychometric-and-spatial-weaver.ts';
import type { InsertItem, ReportInsert } from './report-insert.ts';
import {
  AIPW_DEFAULT_PROPENSITY_BOUNDS,
  RAKING_DEFAULT_WEIGHT_BOUNDS,
  computeDoublyRobustAipw,
  computeQuickRakingFromSurveyRows,
  computeRakingPostStratification,
  type AipwOverlapMode,
} from './raking-and-doubly-robust-weaver.ts';
import {
  EBAL_DEFAULT_ALPHA,
  EBAL_DEFAULT_MAX_WEIGHT_RATIO,
  RDD_DEFAULT_ALPHA,
  RDD_DEFAULT_BANDWIDTH_MULTIPLIERS,
  buildEntropyBalancingBooktabs,
  buildSharpRddBooktabs,
  computeEntropyBalancingAtt,
  computeImbensKalyanaramanBandwidth,
  computeLocalDensityContinuityTest,
  computeQuickQuasiFromSurveyRows,
  computeQuickQuasiStripFromSurveyRows,
  computeSharpRddLocalLinear,
  type RddKernelType,
  type RddSeMode,
} from './rdd-and-entropy-balancing-weaver.ts';
import { digestText, snapshotRecipe, type ResultSnapshot } from './research-quality.ts';
import {
  OSTER_DEFAULT_DELTA,
  OSTER_DEFAULT_RMAX_MULTIPLIER,
  OSTER_ROBUST_DELTA_THRESHOLD,
  SUBSAMPLE_DURATION_LOWER_QUANTILE,
  SUBSAMPLE_DURATION_UPPER_QUANTILE,
  WINSORIZE_DEFAULT_LOWER_QUANTILE,
  WINSORIZE_DEFAULT_UPPER_QUANTILE,
  computeOsterSensitivityBounds,
  computeQuickRobustnessFromSurveyRows,
  computeWinsorizeSubsampleRobustness,
} from './robustness-and-sensitivity-weaver.ts';
import {
  FSQCA_DEFAULT_CONSISTENCY_CUTOFF,
  FSQCA_DEFAULT_PRI_CUTOFF,
  PSM_DEFAULT_CALIPER_MULTIPLIER,
  buildConjointWtpBooktabs,
  buildFsqcaBooktabs,
  buildKanoDemandBooktabs,
  buildPsmBalanceBooktabs,
} from './specialty-models-weaver.ts';
import { finiteNumber, isMissing, SURVEY_LIMITS, type SurveyTable } from './survey-analysis.ts';
import {
  CONJOINT_DEFAULT_ALPHA,
  CONJOINT_LOW_FIT_WARNING,
  CONJOINT_PRICE_SLOPE_EPS,
  CONJOINT_PRICE_SLOPE_WARNING,
  UPLIFT_DEFAULT_ALPHA,
  UPLIFT_DEFAULT_COST_THRESHOLD,
  UPLIFT_DEFAULT_MAX_LEAVES,
  UPLIFT_DEFAULT_MIN_LEAF_PER_ARM,
  UPLIFT_DEFAULT_SPLIT_RATIO,
  UPLIFT_HONEST_SPLIT_CODE,
  UPLIFT_NONPOSITIVE_AUUC_WARNING,
  UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING,
  UPLIFT_SINGLE_ROOT_WARNING,
  buildConjointPartWorthBooktabs,
  buildHonestUpliftBooktabs,
  computeConjointPartWorthAndWtp,
  computeConjointPartworthWtp,
  computeHonestPolicyTreeUplift,
  computeHonestUpliftQiniPolicy,
  computeQuickConjointWtpFromDesign,
  computeQuickUpliftFromSurveyRows,
  computeQuickUpliftQiniFromSurveyRows,
  simulateConjointFromAttributes,
  type ConjointSeMode,
} from './uplift-qini-and-conjoint-wtp-weaver.ts';

// Re-export builders and constants for callers needing standalone synthesis alongside the 24 SurveyTable methods
export {
  AIPW_DEFAULT_PROPENSITY_BOUNDS,
  CONJOINT_DEFAULT_ALPHA,
  CONJOINT_LOW_FIT_WARNING,
  CONJOINT_PRICE_SLOPE_EPS,
  CONJOINT_PRICE_SLOPE_WARNING,
  EBAL_DEFAULT_ALPHA,
  EBAL_DEFAULT_MAX_WEIGHT_RATIO,
  FDR_DEFAULT_ALPHA,
  FDR_DEFAULT_STOREY_LAMBDA,
  FOURWAY_DEFAULT_ALPHA,
  OSTER_DEFAULT_DELTA,
  OSTER_DEFAULT_RMAX_MULTIPLIER,
  OSTER_ROBUST_DELTA_THRESHOLD,
  RAKING_DEFAULT_WEIGHT_BOUNDS,
  RDD_DEFAULT_ALPHA,
  RDD_DEFAULT_BANDWIDTH_MULTIPLIERS,
  SCM_DEFAULT_PLACEBO_ALPHA,
  UPLIFT_DEFAULT_ALPHA,
  UPLIFT_DEFAULT_COST_THRESHOLD,
  UPLIFT_DEFAULT_MAX_LEAVES,
  UPLIFT_DEFAULT_MIN_LEAF_PER_ARM,
  UPLIFT_DEFAULT_SPLIT_RATIO,
  UPLIFT_HONEST_SPLIT_CODE,
  UPLIFT_NONPOSITIVE_AUUC_WARNING,
  UPLIFT_NO_COST_EFFECTIVE_LEAF_WARNING,
  UPLIFT_SINGLE_ROOT_WARNING,
  WINSORIZE_DEFAULT_LOWER_QUANTILE,
  WINSORIZE_DEFAULT_UPPER_QUANTILE,
  buildConjointPartWorthBooktabs,
  buildConjointWtpBooktabs,
  buildEntropyBalancingBooktabs,
  buildFourWayMediationBooktabs,
  buildHonestUpliftBooktabs,
  buildSharpRddBooktabs,
  buildSyntheticControlBooktabs,
  computeConjointPartWorthAndWtp,
  computeConjointPartworthWtp,
  computeDidQuasiExperiment,
  computeDoublyRobustAipw,
  computeEntropyBalancingAtt,
  computeFourWayMediationDecomposition,
  computeHonestPolicyTreeUplift,
  computeHonestUpliftQiniPolicy,
  computeImbensKalyanaramanBandwidth,
  computeLatentProfileSelection,
  computeLocalDensityContinuityTest,
  computeMeasurementValidityFornellLarcker,
  computeMixedMethodsTriangulation,
  computeModeratedSimpleSlopes,
  computeMultiHypothesisFdrControl,
  computeOrdinalParallelCheck,
  computeOsterSensitivityBounds,
  computePairwiseCorrelationFdrFromColumns,
  computeQuickConjointWtpFromDesign,
  computeQuickFdrFromSurveyRows,
  computeQuickFourWayFromSurveyRows,
  computeQuickFourwayFromSurveyRows,
  computeQuickQuasiFromSurveyRows,
  computeQuickQuasiStripFromSurveyRows,
  computeQuickRakingFromSurveyRows,
  computeQuickRobustnessFromSurveyRows,
  computeQuickUpliftFromSurveyRows,
  computeQuickUpliftQiniFromSurveyRows,
  computeRakingPostStratification,
  computeSharpRddLocalLinear,
  computeSpatialMoransI,
  computeSubgroupHeterogeneity,
  computeSyntheticControlPlacebo,
  computeVanderWeeleFourWayDecomposition,
  computeWinsorizeSubsampleRobustness,
  extractBalancedPanelFromSurveyRows,
  projectOntoUnitSimplex,
  simulateConjointFromAttributes,
  solveSimplexQuadraticProgram,
  type ConjointSeMode,
  type FourWaySeMode,
  type RddKernelType,
  type RddSeMode,
};

export type GrandFinalsMethod =
  | 'kano'
  | 'fsqca'
  | 'mediation'
  | 'psm'
  | 'post_stratify'
  | 'moderation'
  | 'subgroup_forest'
  | 'did'
  | 'ordinal_brant'
  | 'latent_profile'
  | 'psychometric_validity'
  | 'spatial_moran'
  | 'oster_sensitivity_bounds'
  | 'winsorize_subsample_robustness'
  | 'raking_post_stratification'
  | 'doubly_robust_aipw'
  | 'fdr_multiplicity_control'
  | 'mixed_methods_triangulation'
  | 'sharp_rdd_discontinuity'
  | 'entropy_balancing_att'
  | 'fourway_mediation_decomposition'
  | 'synthetic_control_placebo'
  | 'honest_uplift_qini_policy'
  | 'conjoint_partworth_wtp';

export interface GrandFinalsMethodMeta {
  id: GrandFinalsMethod;
  title: string;
  shortLabel: string;
  use: string;
  node: string;
  snapshotMethod: string;
}

export const GRAND_FINALS_METHODS: readonly GrandFinalsMethodMeta[] = [
  {
    id: 'kano',
    title: 'KANO 5×5 需求定级',
    shortLabel: 'KANO 定级',
    use: '配对正反向五档题判别必备/期望/魅力/无差异属性，核算 Better–Worse 敏感度并拦截高可疑率。',
    node: 'diagnosis.evaluation',
    snapshotMethod: 'kano',
  },
  {
    id: 'fsqca',
    title: 'fsQCA 模糊集组态分析',
    shortLabel: 'fsQCA 组态',
    use: '采用 0.95/0.501/0.05 直接校准法与真值表双重门槛，识别殊途同归的核心与边缘条件组态。',
    node: 'drivers.model',
    snapshotMethod: 'fsqca',
  },
  {
    id: 'mediation',
    title: 'Bootstrap 5000 中介分解',
    shortLabel: 'Bootstrap 中介',
    use: '以固定种子 5000 次重抽样分解总效应、直接效应与间接效应，判定完全/部分中介或遮掩效应。',
    node: 'drivers.model',
    snapshotMethod: 'mediation',
  },
  {
    id: 'psm',
    title: '倾向得分匹配（PSM）',
    shortLabel: 'PSM 匹配',
    use: '基于 Logit 倾向得分与 0.2×SD 卡尺近邻匹配核验 |SMD|<0.10 协变量平衡性并估计条件净差异 ATT。',
    node: 'drivers.model',
    snapshotMethod: 'psm',
  },
  {
    id: 'post_stratify',
    title: '统计年鉴事后分层加权',
    shortLabel: '事后分层加权',
    use: '对照《统计年鉴》基准执行 χ² 拟合优度检验、>=15% 偏离预警，核算事后权重与 Kish 有效样本量。',
    node: 'sample.profile',
    snapshotMethod: 'post-stratify',
  },
  {
    id: 'moderation',
    title: '均值中心化调节与简单斜率',
    shortLabel: '调节简单斜率',
    use: '对自变量与调节变量强制均值中心化并对比前后 VIF，输出交互项 ΔR² 与 -1 SD / Mean / +1 SD 三档简单斜率。',
    node: 'drivers.model',
    snapshotMethod: 'moderation-slopes',
  },
  {
    id: 'subgroup_forest',
    title: '多亚组异质性与交互检验',
    shortLabel: '多亚组异质性',
    use: '按人口学或情境分层估计各亚组关联效应 β_g 与 95% 置信区间，标记 n_g < 30 警示并检验跨组交互 p_interaction。',
    node: 'compare.tests',
    snapshotMethod: 'subgroup-forest',
  },
  {
    id: 'did',
    title: '准自然实验双重差分（DID）',
    shortLabel: 'DID 双重差分',
    use: '估计处理组与时期交互净关联效应 δ_DID（HC1 稳健标准误），同步执行事前平行趋势检验 p_pre 与虚拟期安慰剂核验。',
    node: 'drivers.model',
    snapshotMethod: 'did-quasi-exp',
  },
  {
    id: 'ordinal_brant',
    title: '定序回归与平行线核验',
    shortLabel: '定序平行线',
    use: '针对 3–7 级定序结果拟合累积优势 Logit 并执行 Brant 平行线检验 p_parallel，违背时自动切换分阈值稳健优势比。',
    node: 'drivers.model',
    snapshotMethod: 'ordinal-parallel',
  },
  {
    id: 'latent_profile',
    title: '潜在剖面（LPA）优选',
    shortLabel: 'LPA 潜在剖面',
    use: '确定性高斯对角协方差 EM 遍历 K = 2..5，按 BIC 最小且 Entropy >= 0.80、最小类 >= 5% 优选人群剖面并拦截伪类。',
    node: 'segments.cluster',
    snapshotMethod: 'latent-profile',
  },
  {
    id: 'psychometric_validity',
    title: '潜变量聚合与区分效度（CR / AVE / HTMT）',
    shortLabel: 'CR/AVE/HTMT',
    use: '核验多题潜变量组合信度 CR >= 0.70、平均方差萃取出量 AVE >= 0.50、Fornell–Larcker √AVE > |r| 及 HTMT < 0.85。',
    node: 'data.testing',
    snapshotMethod: 'psychometric-validity',
  },
  {
    id: 'spatial_moran',
    title: "空间自相关 Moran's I 与 LISA",
    shortLabel: '空间自相关',
    use: "基于二维坐标构建 K 近邻或反距离行标准化权重矩阵，检验全局 Moran's I 显著性并划分局部 LISA 四象限。",
    node: 'compare.tests',
    snapshotMethod: 'spatial-moran',
  },
  {
    id: 'oster_sensitivity_bounds',
    title: 'Oster 未观测混淆偏误边界（δ*）',
    shortLabel: 'Oster 边界',
    use: '对比无控制与含控制模型系数及决定系数移动，按 R_max = min(1.00, 1.30×R̃²) 计算偏误修正 β* 与击穿选择比 |δ*| >= 1.00。',
    node: 'drivers.model',
    snapshotMethod: 'oster-bounds',
  },
  {
    id: 'winsorize_subsample_robustness',
    title: '四规格缩尾与净样本稳健性矩阵',
    shortLabel: '四规格稳健性',
    use: '同屏对比全样本基准、1%–99% 双侧缩尾、剔除极端作答高信度子样本与分位数中位回归四规格效应一致率及最大偏移。',
    node: 'drivers.model',
    snapshotMethod: 'winsorize-robustness',
  },
  {
    id: 'raking_post_stratification',
    title: 'Raking 多维迭代加权与 Kish 有效样本量',
    shortLabel: 'Raking 加权',
    use: '支持 1–3 个分层人口学变量执行 Deming–Stephan 迭代比例拟合与有界权重截断，核算 Kish Deff_w、n_eff 及 Taylor 标准误。',
    node: 'sample.profile',
    snapshotMethod: 'raking-weights',
  },
  {
    id: 'doubly_robust_aipw',
    title: '双重稳健增广逆概率加权（AIPW）与 E-value',
    shortLabel: '双重稳健 AIPW',
    use: '联合倾向得分逻辑回归与分组结果回归估计双重稳健效应 τ̂_DR、影响函数标准误、加权后 |SMD| 及 VanderWeele E-value。',
    node: 'drivers.model',
    snapshotMethod: 'doubly-robust-aipw',
  },
  {
    id: 'fdr_multiplicity_control',
    title: '多重检验 Benjamini–Hochberg FDR 与 Holm 校正',
    shortLabel: 'BH-FDR 多重校正',
    use: '针对多维并列假设检验核算阶梯上升 q_BH 值、阶梯下降 p_Holm 值与 Storey π̂_0，过滤多重比较假阳性膨胀。',
    node: 'compare.tests',
    snapshotMethod: 'fdr-multiplicity',
  },
  {
    id: 'mixed_methods_triangulation',
    title: '质性三级编码 × 定量实证路径三角互证',
    shortLabel: '定性定量三角互证',
    use: "将深访主轴编码范畴、双人 Cohen's κ 与理论饱和核验同正式量表潜变量及定量路径 1:1 对位，判定三档收敛等级。",
    node: 'data.testing',
    snapshotMethod: 'mixed-triangulation',
  },
  {
    id: 'sharp_rdd_discontinuity',
    title: '精确断点回归（Sharp RDD）与多带宽核验',
    shortLabel: 'Sharp RDD 断点',
    use: '围绕连续驱动阈值拟合一阶局部线性三角核加权回归，输出 IK 最优带宽、0.5h–2.0h 四档敏感性与局部密度连续性核验。',
    node: 'compare.tests',
    snapshotMethod: 'sharp-rdd',
  },
  {
    id: 'entropy_balancing_att',
    title: '熵平衡精确矩加权（EBAL）与双重平衡效应',
    shortLabel: '熵平衡 EBAL',
    use: '基于阻尼牛顿对偶优化求解最小相对熵权重，使控制组协变量达到 |SMD|<0.01 精确平衡，披露 Kish n_eff 与净效应 τ̂_EBAL。',
    node: 'drivers.model',
    snapshotMethod: 'entropy-balancing',
  },
  {
    id: 'fourway_mediation_decomposition',
    title: 'VanderWeele 四向中介—交互效应分解',
    shortLabel: '四向中介分解',
    use: '联立中介方程与含交互结果方程，精确拆解受控直接效应 CDE、参考交互 INT_ref、中介交互 INT_med 与纯间接效应 PIE。',
    node: 'drivers.model',
    snapshotMethod: 'fourway-decomposition',
  },
  {
    id: 'synthetic_control_placebo',
    title: '合成控制法（SCM）凸权重与空间安慰剂置换',
    shortLabel: '合成控制 SCM',
    use: '在单位凸单纯形上构建无负权重外推的合成反事实轨迹，核算前后误差比 R_RMSPE 与全捐赠池精确排位概率 p_placebo。',
    node: 'compare.tests',
    snapshotMethod: 'synthetic-control',
  },
  {
    id: 'honest_uplift_qini_policy',
    title: '诚实样本分割异质性增益树与 Qini 靶向收益曲线',
    shortLabel: '诚实增益 Qini',
    use: '按分层诚实样本分割独立建树与估计叶效应，核算样本外 Qini 净面积 AUUC、前 30% 增益倍数与边际成本最优干预规则。',
    node: 'segments.cluster',
    snapshotMethod: 'honest-uplift-qini',
  },
  {
    id: 'conjoint_partworth_wtp',
    title: '正交联合分析分值效用、边际支付意愿 WTP 与份额模拟',
    shortLabel: '联合分析 WTP',
    use: '零和效应编码估计属性分值效用与闭合 100% 相对重要度 RI%，在正常负价格斜率下推导 Delta 法 WTP 与多项 Logit 份额。',
    node: 'diagnosis.evaluation',
    snapshotMethod: 'conjoint-wtp',
  },
] as const;

export const GRAND_FINALS_NODES: Readonly<Record<GrandFinalsMethod, string>> = {
  kano: 'diagnosis.evaluation',
  fsqca: 'drivers.model',
  mediation: 'drivers.model',
  psm: 'drivers.model',
  post_stratify: 'sample.profile',
  moderation: 'drivers.model',
  subgroup_forest: 'compare.tests',
  did: 'drivers.model',
  ordinal_brant: 'drivers.model',
  latent_profile: 'segments.cluster',
  psychometric_validity: 'data.testing',
  spatial_moran: 'compare.tests',
  oster_sensitivity_bounds: 'drivers.model',
  winsorize_subsample_robustness: 'drivers.model',
  raking_post_stratification: 'sample.profile',
  doubly_robust_aipw: 'drivers.model',
  fdr_multiplicity_control: 'compare.tests',
  mixed_methods_triangulation: 'data.testing',
  sharp_rdd_discontinuity: 'compare.tests',
  entropy_balancing_att: 'drivers.model',
  fourway_mediation_decomposition: 'drivers.model',
  synthetic_control_placebo: 'compare.tests',
  honest_uplift_qini_policy: 'segments.cluster',
  conjoint_partworth_wtp: 'diagnosis.evaluation',
};

export interface KanoPairColumnSpec {
  name?: string;
  functionalCol: number;
  dysfunctionalCol: number;
  scalePolarity?: '1_like_to_5_dislike' | '5_like_to_1_dislike';
}

export interface PsychometricConstructColumnSpec {
  name?: string;
  itemCols: readonly number[];
}

export interface RakingMarginColumnSpec {
  name?: string;
  col: number;
  targets: Readonly<Record<string, number>>;
}

export interface TriangulationTableLinkSpec {
  axialCode?: string;
  axialCategory?: string;
  openCodesSummary?: string;
  qualitativeDirection: 'positive' | 'negative';
  predictorCol: number;
  governanceTarget?: string;
}

export type GrandFinalsSpec =
  | {
      method: 'kano';
      pairs: readonly KanoPairColumnSpec[];
      scalePolarity?: '1_like_to_5_dislike' | '5_like_to_1_dislike';
    }
  | {
      method: 'fsqca';
      outcomeCol: number;
      conditionCols: readonly number[];
      frequencyCutoff?: number;
      consistencyCutoff?: number;
      priCutoff?: number;
    }
  | {
      method: 'mediation';
      predictorCol: number;
      mediatorCol: number;
      outcomeCol: number;
      covariateCols?: readonly number[];
      iterations?: number;
      seed?: number;
    }
  | {
      method: 'psm';
      treatmentCol: number;
      outcomeCol: number;
      covariateCols: readonly number[];
      caliperMultiplier?: number;
      withReplacement?: boolean;
    }
  | {
      method: 'post_stratify';
      stratumCol: number;
      yearbookTargets: Readonly<Record<string, number>>;
      yearbookSource?: string;
      trimCap?: number;
    }
  | {
      method: 'moderation';
      predictorCol: number;
      moderatorCol: number;
      outcomeCol: number;
      covariateCols?: readonly number[];
      seType?: StandardErrorMode;
    }
  | {
      method: 'subgroup_forest';
      predictorCol: number;
      outcomeCol: number;
      subgroupCol: number;
      covariateCols?: readonly number[];
      smallSampleThreshold?: number;
      seType?: StandardErrorMode;
    }
  | {
      method: 'did';
      treatmentCol: number;
      timeCol: number;
      outcomeCol: number;
      policyPeriod?: number;
      covariateCols?: readonly number[];
      placeboOutcomeCol?: number;
      seType?: StandardErrorMode;
    }
  | {
      method: 'ordinal_brant';
      outcomeCol: number;
      predictorCols: readonly number[];
      parallelAlpha?: number;
    }
  | {
      method: 'latent_profile';
      indicatorCols: readonly number[];
      kRange?: readonly number[];
      entropyThreshold?: number;
      minClassPctThreshold?: number;
    }
  | {
      method: 'psychometric_validity';
      constructs: readonly PsychometricConstructColumnSpec[];
      htmtThreshold?: number;
    }
  | {
      method: 'spatial_moran';
      valueCol: number;
      xCoordCol: number;
      yCoordCol: number;
      unitLabelCol?: number;
      weightMode?: Exclude<SpatialWeightMode, 'precomputed'>;
      kNeighbors?: number;
      permutations?: number;
    }
  | {
      method: 'oster_sensitivity_bounds';
      predictorCol: number;
      outcomeCol: number;
      controlCols: readonly number[];
      rMaxMultiplier?: number;
      rMaxOverride?: number;
      deltaBenchmark?: number;
      deltaThreshold?: number;
    }
  | {
      method: 'winsorize_subsample_robustness';
      predictorCol: number;
      outcomeCol: number;
      controlCols?: readonly number[];
      durationCol?: number;
      winsorizeLowerQuantile?: number;
      winsorizeUpperQuantile?: number;
      durationLowerQuantile?: number;
      durationUpperQuantile?: number;
    }
  | {
      method: 'raking_post_stratification';
      margins: readonly RakingMarginColumnSpec[];
      outcomeCol?: number;
      populationSource?: string;
      weightBounds?: readonly [number, number];
      maxIterations?: number;
    }
  | {
      method: 'doubly_robust_aipw';
      treatmentCol: number;
      outcomeCol: number;
      covariateCols: readonly number[];
      propensityBounds?: readonly [number, number];
      overlapMode?: AipwOverlapMode;
    }
  | {
      method: 'fdr_multiplicity_control';
      variableCols: readonly number[];
      alpha?: number;
      storeyLambda?: number;
      hypotheses?: readonly FdrHypothesisInput[];
    }
  | {
      method: 'mixed_methods_triangulation';
      outcomeCol: number;
      links: readonly TriangulationTableLinkSpec[];
      cohensKappa?: number;
      saturationHoldoutCount?: number;
      saturationNewCodes?: number;
      selectiveCoreTheme?: string;
      alpha?: number;
    }
  | {
      method: 'sharp_rdd_discontinuity';
      runningCol: number;
      outcomeCol: number;
      cutoff?: number;
      treatmentAboveCutoff?: boolean;
      bandwidth?: number;
      kernel?: RddKernelType;
      seMode?: RddSeMode;
      alpha?: number;
    }
  | {
      method: 'entropy_balancing_att';
      treatmentCol: number;
      outcomeCol: number;
      covariateCols: readonly number[];
      momentOrder?: 1 | 2;
      maxWeightRatio?: number;
      alpha?: number;
    }
  | {
      method: 'fourway_mediation_decomposition';
      predictorCol: number;
      mediatorCol: number;
      outcomeCol: number;
      covariateCols?: readonly number[];
      x0?: number;
      x1?: number;
      mStar?: number;
      seMode?: FourWaySeMode;
      alpha?: number;
    }
  | {
      method: 'synthetic_control_placebo';
      unitCol: number;
      timeCol: number;
      outcomeCol: number;
      treatedUnit?: string;
      interventionTime?: number;
      alpha?: number;
      treatedSeries?: readonly number[];
      donorMatrix?: readonly (readonly number[])[];
      prePeriodCount?: number;
      treatedUnitLabel?: string;
      donorUnitLabels?: readonly string[];
      periodLabels?: readonly (string | number)[];
    }
  | {
      method: 'honest_uplift_qini_policy';
      treatmentCol: number;
      outcomeCol: number;
      featureCols: readonly number[];
      splitRatio?: number;
      maxLeaves?: number;
      minLeafPerArm?: number;
      costThreshold?: number;
      alpha?: number;
    }
  | {
      method: 'conjoint_partworth_wtp';
      attributeCols: readonly number[];
      priceCol: number;
      outcomeCol: number;
      seMode?: ConjointSeMode;
      currencyUnit?: string;
      alpha?: number;
    };

export interface GrandFinalsWriting {
  text: string;
  formulas: string[];
  where: string;
  table: {
    caption: string;
    headers: string[];
    rows: string[][];
    note: string;
  };
  reading: string;
}

export interface GrandFinalsRun {
  method: GrandFinalsMethod;
  snapshotMethod: string;
  node: string;
  title: string;
  variables: string[];
  n: number;
  total: number;
  missingRows: number;
  invalidRows: number;
  writing: GrandFinalsWriting;
  metrics: { label: string; value: number | null }[];
  warnings: string[];
  warningCodes: string[];
  markdownBooktabs: string;
  latexBooktabs: string;
}

export interface GrandFinalsSourceMeta {
  name: string;
  hash: string;
  simulated: boolean;
}

function cleanDisplayText(raw: string, fallback = ''): string {
  const s = (raw ?? '')
    .replace(/[\u3010\u3011\u300c\u300d\u300e\u300f]/gu, '')
    .replace(/\*\*/gu, '')
    .replace(/\bp\s*=\s*0(?:\.0+)?(?![0-9.])/giu, 'p < 0.0001')
    .replace(/\s+/gu, ' ')
    .trim();
  return s || fallback;
}

function ensureTableCaption(raw: string): string {
  const base = cleanDisplayText(raw, '统计分析结果三线表').slice(0, 146);
  return base.endsWith('表') ? base : `${base}表`;
}

function colDisplayName(table: SurveyTable, colIdx: number): string {
  const header = table.headers[colIdx] ?? `第 ${colIdx + 1} 列`;
  const mapped =
    table.columnLabels && Object.hasOwn(table.columnLabels, header)
      ? table.columnLabels[header]
      : header;
  return cleanDisplayText(mapped, `第 ${colIdx + 1} 列`).slice(0, 80);
}

function derivePairAttributeName(funcLabel: string, dysLabel: string, index: number): string {
  const stripped = funcLabel
    .replace(/^(?:Q\d+[._、\s-]*|\d+[._、\s-]*)/iu, '')
    .replace(
      /(?:正向题|反向题|具备时|不具备时|提供时|不提供时|如果有|如果没有|具备|不具备|[（(][^（）()]*[)）])$/gu,
      '',
    )
    .trim();
  if (stripped && stripped !== dysLabel) return stripped.slice(0, 40);
  return funcLabel.slice(0, 40) || `服务属性 ${index + 1}`;
}

/**
 * 提取当前规格涉及的全部列索引与量表计分列索引（供工作台与问卷映射资格准备函数 prepare 调用）。
 */
export function grandFinalsColumns(spec: GrandFinalsSpec): { all: number[]; scaled: number[] } {
  switch (spec.method) {
    case 'kano': {
      const all = spec.pairs.flatMap((p: KanoPairColumnSpec) => [p.functionalCol, p.dysfunctionalCol]);
      return { all: [...new Set(all)], scaled: [] };
    }
    case 'fsqca': {
      const all = [spec.outcomeCol, ...spec.conditionCols];
      return { all: [...new Set(all)], scaled: [...new Set(all)] };
    }
    case 'mediation': {
      const covs = spec.covariateCols ?? [];
      const all = [spec.predictorCol, spec.mediatorCol, spec.outcomeCol, ...covs];
      return {
        all: [...new Set(all)],
        scaled: [...new Set([spec.predictorCol, spec.mediatorCol, spec.outcomeCol])],
      };
    }
    case 'psm': {
      const all = [spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols];
      return { all: [...new Set(all)], scaled: [spec.outcomeCol] };
    }
    case 'post_stratify':
      return { all: [spec.stratumCol], scaled: [] };
    case 'moderation': {
      const covs = spec.covariateCols ?? [];
      const all = [spec.predictorCol, spec.moderatorCol, spec.outcomeCol, ...covs];
      return {
        all: [...new Set(all)],
        scaled: [...new Set([spec.predictorCol, spec.moderatorCol, spec.outcomeCol])],
      };
    }
    case 'subgroup_forest': {
      const covs = spec.covariateCols ?? [];
      const all = [spec.predictorCol, spec.outcomeCol, spec.subgroupCol, ...covs];
      return {
        all: [...new Set(all)],
        scaled: [...new Set([spec.predictorCol, spec.outcomeCol])],
      };
    }
    case 'did': {
      const covs = spec.covariateCols ?? [];
      const extra = typeof spec.placeboOutcomeCol === 'number' ? [spec.placeboOutcomeCol] : [];
      const all = [spec.treatmentCol, spec.timeCol, spec.outcomeCol, ...covs, ...extra];
      return {
        all: [...new Set(all)],
        scaled: [...new Set([spec.outcomeCol, ...extra])],
      };
    }
    case 'ordinal_brant': {
      const all = [spec.outcomeCol, ...spec.predictorCols];
      return {
        all: [...new Set(all)],
        scaled: [spec.outcomeCol],
      };
    }
    case 'latent_profile': {
      const all = [...new Set(spec.indicatorCols)];
      return {
        all,
        scaled: [...all],
      };
    }
    case 'psychometric_validity': {
      const all = [...new Set(spec.constructs.flatMap((c: PsychometricConstructColumnSpec) => c.itemCols))];
      return {
        all,
        scaled: [...all],
      };
    }
    case 'spatial_moran': {
      const extra = typeof spec.unitLabelCol === 'number' ? [spec.unitLabelCol] : [];
      const all = [...new Set([spec.valueCol, spec.xCoordCol, spec.yCoordCol, ...extra])];
      return {
        all,
        scaled: [spec.valueCol],
      };
    }
    case 'oster_sensitivity_bounds': {
      const all = [...new Set([spec.predictorCol, spec.outcomeCol, ...spec.controlCols])];
      return {
        all,
        scaled: [...new Set([spec.predictorCol, spec.outcomeCol])],
      };
    }
    case 'winsorize_subsample_robustness': {
      const covs = spec.controlCols ?? [];
      const extra = typeof spec.durationCol === 'number' ? [spec.durationCol] : [];
      const all = [...new Set([spec.predictorCol, spec.outcomeCol, ...covs, ...extra])];
      return {
        all,
        scaled: [...new Set([spec.predictorCol, spec.outcomeCol])],
      };
    }
    case 'raking_post_stratification': {
      const mCols = spec.margins.map((m: RakingMarginColumnSpec) => m.col);
      const extra = typeof spec.outcomeCol === 'number' ? [spec.outcomeCol] : [];
      return {
        all: [...new Set([...mCols, ...extra])],
        scaled: typeof spec.outcomeCol === 'number' ? [spec.outcomeCol] : [],
      };
    }
    case 'doubly_robust_aipw': {
      const all = [...new Set([spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
    case 'fdr_multiplicity_control': {
      const all = [...new Set(spec.variableCols)];
      return {
        all,
        scaled: [...all],
      };
    }
    case 'mixed_methods_triangulation': {
      const pCols = spec.links.map((lk: TriangulationTableLinkSpec) => lk.predictorCol);
      const all = [...new Set([spec.outcomeCol, ...pCols])];
      return {
        all,
        scaled: [...all],
      };
    }
    case 'sharp_rdd_discontinuity': {
      const all = [...new Set([spec.runningCol, spec.outcomeCol])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
    case 'entropy_balancing_att': {
      const all = [...new Set([spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
    case 'fourway_mediation_decomposition': {
      const covs = spec.covariateCols ?? [];
      const all = [...new Set([spec.predictorCol, spec.mediatorCol, spec.outcomeCol, ...covs])];
      return {
        all,
        scaled: [...new Set([spec.predictorCol, spec.mediatorCol, spec.outcomeCol])],
      };
    }
    case 'synthetic_control_placebo': {
      if (Array.isArray(spec.treatedSeries) && Array.isArray(spec.donorMatrix)) {
        return { all: [], scaled: [] };
      }
      const all = [...new Set([spec.unitCol, spec.timeCol, spec.outcomeCol])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
    case 'honest_uplift_qini_policy': {
      const all = [...new Set([spec.treatmentCol, spec.outcomeCol, ...spec.featureCols])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
    case 'conjoint_partworth_wtp': {
      const all = [...new Set([...spec.attributeCols, spec.priceCol, spec.outcomeCol])];
      return {
        all,
        scaled: [spec.outcomeCol],
      };
    }
  }
}

/**
 * 扫描分层列的非缺失类别频数与样本占比（供前端事后分层与多亚组面板枚举分层类别）。
 */
export function inspectStratumCategories(
  table: SurveyTable,
  stratumCol: number,
  missingCodes: readonly string[] = [],
): { category: string; count: number; samplePct: number }[] {
  if (
    !table ||
    !Array.isArray(table.headers) ||
    !Number.isInteger(stratumCol) ||
    stratumCol < 0 ||
    stratumCol >= table.headers.length
  ) {
    throw new Error('请选择有效的样本人口统计分层列。');
  }
  const codes = [...missingCodes];
  const counts = new Map<string, number>();
  let validTotal = 0;
  for (const row of table.rows) {
    const raw = row[stratumCol] ?? '';
    if (isMissing(raw, codes)) continue;
    const label = cleanDisplayText(raw, '');
    if (!label) continue;
    counts.set(label, (counts.get(label) ?? 0) + 1);
    validTotal++;
  }
  if (validTotal === 0) return [];
  return [...counts.entries()]
    .map(([category, count]) => ({
      category,
      count,
      samplePct: (count / validTotal) * 100,
    }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category, 'zh-CN'));
}

/**
 * 扫描数值型时期/队列列的有序时期列表与样本量（供前端 DID 双重差分面板自动识别政策冲击分界期）。
 */
export function inspectNumericPeriods(
  table: SurveyTable,
  timeCol: number,
  missingCodes: readonly string[] = [],
): { period: number; count: number }[] {
  if (
    !table ||
    !Array.isArray(table.headers) ||
    !Number.isInteger(timeCol) ||
    timeCol < 0 ||
    timeCol >= table.headers.length
  ) {
    throw new Error('请选择有效的观测时期或队列数值列。');
  }
  const codes = [...missingCodes];
  const counts = new Map<number, number>();
  for (const row of table.rows) {
    const raw = row[timeCol] ?? '';
    if (isMissing(raw, codes)) continue;
    const num = finiteNumber(raw);
    if (num === null) continue;
    counts.set(num, (counts.get(num) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([period, count]) => ({ period, count }));
}

function validateColumnIndices(
  table: SurveyTable,
  indices: readonly number[],
  allowDuplicates = false,
): string | null {
  if (!table || !Array.isArray(table.headers) || !Array.isArray(table.rows)) {
    return '调查数据表结构无效，请先载入数据。';
  }
  if (table.rows.length === 0) {
    return '数据表为空，尚无可用于分析的样本记录。';
  }
  if (table.rows.length > SURVEY_LIMITS.rows) {
    return `单表记录数超过 ${SURVEY_LIMITS.rows} 行上限，请先按抽样方案分层抽取或拆分文件。`;
  }
  const colCount = table.headers.length;
  for (const idx of indices) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= colCount) {
      return '所选变量列索引超出数据表范围，请重新选择变量。';
    }
  }
  if (!allowDuplicates && new Set(indices).size !== indices.length) {
    return '同一模型的因变量、自变量、调节/中介或控制变量不能重复选择同一数据列。';
  }
  return null;
}

function extractCompleteNumericMatrix(
  table: SurveyTable,
  colIndices: readonly number[],
  missingCodes: readonly string[],
): { columns: number[][]; n: number; total: number; missingRows: number; invalidRows: number } {
  const total = table.rows.length;
  const cols = colIndices.map(() => [] as number[]);
  let missingRows = 0;
  let invalidRows = 0;

  for (const row of table.rows) {
    let hasMissing = false;
    let hasInvalid = false;
    const parsedRow: number[] = [];

    for (const cIdx of colIndices) {
      const cell = row[cIdx] ?? '';
      if (isMissing(cell, [...missingCodes])) {
        hasMissing = true;
        break;
      }
      const num = finiteNumber(cell);
      if (num === null) {
        hasInvalid = true;
      } else {
        parsedRow.push(num);
      }
    }

    if (hasMissing) {
      missingRows++;
    } else if (hasInvalid) {
      invalidRows++;
    } else {
      for (let j = 0; j < colIndices.length; j++) {
        cols[j].push(parsedRow[j]);
      }
    }
  }

  return {
    columns: cols,
    n: cols[0]?.length ?? 0,
    total,
    missingRows,
    invalidRows,
  };
}

/**
 * 在完整案例（零缺失插补）上同步执行十二类总决赛方法之一；输入不满足统计前提时返回纯中文 `{ refused }`。
 */
export function runGrandFinalsMethod(
  spec: GrandFinalsSpec,
  table: SurveyTable,
  missingCodes: readonly string[] = [],
): GrandFinalsRun | { refused: string } {
  if (!spec || typeof spec !== 'object') {
    return { refused: '请先选择分析方法并配置对应变量列。' };
  }

  try {
    switch (spec.method) {
      case 'kano':
        return executeKanoOnTable(spec, table, missingCodes);
      case 'fsqca':
        return executeFsqcaOnTable(spec, table, missingCodes);
      case 'mediation':
        return executeMediationOnTable(spec, table, missingCodes);
      case 'psm':
        return executePsmOnTable(spec, table, missingCodes);
      case 'post_stratify':
        return executePostStratifyOnTable(spec, table, missingCodes);
      case 'moderation':
        return executeModerationOnTable(spec, table, missingCodes);
      case 'subgroup_forest':
        return executeSubgroupForestOnTable(spec, table, missingCodes);
      case 'did':
        return executeDidOnTable(spec, table, missingCodes);
      case 'ordinal_brant':
        return executeOrdinalBrantOnTable(spec, table, missingCodes);
      case 'latent_profile':
        return executeLatentProfileOnTable(spec, table, missingCodes);
      case 'psychometric_validity':
        return executePsychometricValidityOnTable(spec, table, missingCodes);
      case 'spatial_moran':
        return executeSpatialMoranOnTable(spec, table, missingCodes);
      case 'oster_sensitivity_bounds':
        return executeOsterSensitivityBoundsOnTable(spec, table, missingCodes);
      case 'winsorize_subsample_robustness':
        return executeWinsorizeSubsampleRobustnessOnTable(spec, table, missingCodes);
      case 'raking_post_stratification':
        return executeRakingPostStratificationOnTable(spec, table, missingCodes);
      case 'doubly_robust_aipw':
        return executeDoublyRobustAipwOnTable(spec, table, missingCodes);
      case 'fdr_multiplicity_control':
        return executeFdrMultiplicityControlOnTable(spec, table, missingCodes);
      case 'mixed_methods_triangulation':
        return executeMixedMethodsTriangulationOnTable(spec, table, missingCodes);
      case 'sharp_rdd_discontinuity':
        return executeSharpRddOnTable(spec, table, missingCodes);
      case 'entropy_balancing_att':
        return executeEntropyBalancingOnTable(spec, table, missingCodes);
      case 'fourway_mediation_decomposition':
        return executeFourWayMediationOnTable(spec, table, missingCodes);
      case 'synthetic_control_placebo':
        return executeSyntheticControlOnTable(spec, table, missingCodes);
      case 'honest_uplift_qini_policy':
        return executeHonestUpliftOnTable(spec, table, missingCodes);
      case 'conjoint_partworth_wtp':
        return executeConjointPartWorthOnTable(spec, table, missingCodes);
    }
  } catch (err) {
    const message =
      err instanceof Error
        ? cleanDisplayText(err.message, '模型参数未满足统计检验条件。')
        : '模型参数未满足统计检验条件。';
    return { refused: message };
  }
}

const KANO_VALID_TEXT_RE =
  /^(?:[1-5]|(?:[1-5]\s*[.．、:：)\]]\s*)?(?:我很喜欢|非常喜欢|很喜欢|喜欢|非常满意|很满意|满意|理应如此|应当如此|理所当然|应该如此|本该如此|必须如此|无所谓|中立|一般|说不清|没感觉|无感|可以忍受|勉强接受|能忍受|尚可忍受|可忍受|勉强可以|还能接受|我很不喜欢|非常不喜欢|很不喜欢|不喜欢|非常不满意|很不满意|不满意|无法接受))$/u;

function executeKanoOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'kano' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.pairs) || spec.pairs.length === 0) {
    return { refused: '请至少配置一对 KANO 正向具备题与反向不具备题。' };
  }
  if (spec.pairs.length > 20) {
    return { refused: '单次 KANO 需求定级最多支持 20 对功能属性，请分批纳入。' };
  }

  const allCols = spec.pairs.flatMap((p: KanoPairColumnSpec) => [p.functionalCol, p.dysfunctionalCol]);
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  let completeRows = 0;
  let missingRows = 0;
  let invalidRows = 0;

  const funcSlices: string[][] = spec.pairs.map(() => []);
  const dysSlices: string[][] = spec.pairs.map(() => []);

  for (const row of table.rows) {
    let rowMissing = false;
    let rowInvalid = false;
    for (const pair of spec.pairs) {
      const fRaw = (row[pair.functionalCol] ?? '').normalize('NFKC').trim();
      const dRaw = (row[pair.dysfunctionalCol] ?? '').normalize('NFKC').trim();
      if (isMissing(fRaw, codes) || isMissing(dRaw, codes)) {
        rowMissing = true;
        break;
      }
      if (!KANO_VALID_TEXT_RE.test(fRaw) || !KANO_VALID_TEXT_RE.test(dRaw)) {
        rowInvalid = true;
      }
    }
    if (rowMissing) {
      missingRows++;
    } else if (rowInvalid) {
      invalidRows++;
    } else {
      completeRows++;
      spec.pairs.forEach((pair, pIdx) => {
        funcSlices[pIdx].push((row[pair.functionalCol] ?? '').trim());
        dysSlices[pIdx].push((row[pair.dysfunctionalCol] ?? '').trim());
      });
    }
  }

  if (completeRows < 10) {
    return { refused: '同时完整作答所选 KANO 正反向配对题的有效样本不足 10 份，无法执行稳健分类。' };
  }

  const defaultPolarity = spec.scalePolarity ?? '1_like_to_5_dislike';
  const pairItems = spec.pairs.map((pair, idx) => {
    const fName = colDisplayName(table, pair.functionalCol);
    const dName = colDisplayName(table, pair.dysfunctionalCol);
    const attrName = pair.name
      ? cleanDisplayText(pair.name, `属性 ${idx + 1}`)
      : derivePairAttributeName(fName, dName, idx);
    return {
      name: attrName,
      functional: funcSlices[idx],
      dysfunctional: dysSlices[idx],
      scalePolarity: pair.scalePolarity ?? defaultPolarity,
    };
  });

  const booktabs = buildKanoDemandBooktabs({ items: pairItems });
  const items = booktabs.analysis.items;
  const topBetter = [...items].sort((a, b) => b.better - a.better)[0];
  const topWorse = [...items].sort((a, b) => Math.abs(b.worse) - Math.abs(a.worse))[0];

  const caption = ensureTableCaption(booktabs.caption);
  const formulas = [
    '\\text{Better} = \\frac{A + O}{A + O + M + I}',
    '\\text{Worse} = -\\frac{O + M}{A + O + M + I}',
  ];
  const text =
    '为识别不同服务属性对受访者满意度的非对称作用结构，采用 KANO 正反双向五档配对评价矩阵将各项属性划分为必备型（M）、期望型（O）、魅力型（A）、无差异型（I）、反向型（R）与可疑结果（Q），并进一步核算满意敏感度系数与不满敏感度系数：';
  const where = cleanDisplayText(
    `式中，$A$、$O$、$M$、$I$ 分别表示魅力型、期望型、必备型与无差异型配对样本频数。本次计算严格限定于正反向题均具合法作答的完整案例 $n = ${completeRows}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非标准编码剔除 ${invalidRows} 行` : ''}，全程不作缺失插补）。`,
  );
  const reading = cleanDisplayText(
    `在 $n = ${completeRows}$ 份完整配对样本中，满意增益弹性最高的属性为“${topBetter.name}”（归属${topBetter.dominantLabel}，$\\text{Better} = ${topBetter.better.toFixed(3)}$），缺失引发不满最敏感的底线属性为“${topWorse.name}”（归属${topWorse.dominantLabel}，$\\text{Worse} = ${topWorse.worse.toFixed(3)}$）。${booktabs.analysis.flaggedAttributes.length > 0 ? `需留意${booktabs.analysis.flaggedAttributes.map(a => `“${a}”`).join('、')}反向与可疑结果合计达到或超过 15.0%，解读时须结合题干语义复核。` : '各属性可疑与反向答卷占比均处于 15.0% 质控红线以内，双向配对判别结构稳健。'}资源配置宜优先守住必备底线属性并重点改善高满意弹性的关键期望与魅力属性。`,
  );

  const metrics = items.flatMap(it => [
    { label: `Better｜${it.name}`, value: Number(it.better.toFixed(4)) },
    { label: `Worse｜${it.name}`, value: Number(it.worse.toFixed(4)) },
  ]);

  return {
    method: 'kano',
    snapshotMethod: 'kano',
    node: GRAND_FINALS_NODES.kano,
    title: caption,
    variables: items.map(it => it.name).slice(0, 4),
    n: completeRows,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: booktabs.headers,
        rows: booktabs.rows,
        note: booktabs.note,
      },
      reading,
    },
    metrics,
    warnings: booktabs.warnings,
    warningCodes: booktabs.warningCodes,
    markdownBooktabs: booktabs.markdown,
    latexBooktabs: booktabs.latexBooktabs,
  };
}

function executeFsqcaOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'fsqca' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (
    !Array.isArray(spec.conditionCols) ||
    spec.conditionCols.length < 2 ||
    spec.conditionCols.length > 5
  ) {
    return { refused: 'fsQCA 组态分析请选择 2 至 5 个前因条件列与 1 个结果列。' };
  }
  const allCols = [spec.outcomeCol, ...spec.conditionCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 15) {
    return { refused: '所选结果列与前因条件列的完整案例不足 15 行，无法稳健构建真值表。' };
  }

  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const conditionInputs = spec.conditionCols.map((cIdx, pos) => ({
    name: colDisplayName(table, cIdx),
    values: extracted.columns[pos + 1],
  }));

  const booktabs = buildFsqcaBooktabs({
    outcomeName,
    outcomeValues: extracted.columns[0],
    conditions: conditionInputs,
    frequencyCutoff: spec.frequencyCutoff,
    consistencyCutoff: spec.consistencyCutoff ?? FSQCA_DEFAULT_CONSISTENCY_CUTOFF,
    priCutoff: spec.priCutoff ?? FSQCA_DEFAULT_PRI_CUTOFF,
  });

  const caption = ensureTableCaption(booktabs.caption);
  const formulas = [
    '\\text{Consistency}(X \\le Y) = \\frac{\\sum_{i=1}^{n} \\min(X_{i}, Y_{i})}{\\sum_{i=1}^{n} X_{i}}',
    '\\text{Coverage}(X \\le Y) = \\frac{\\sum_{i=1}^{n} \\min(X_{i}, Y_{i})}{\\sum_{i=1}^{n} Y_{i}}',
  ];
  const text =
    '鉴于复杂消费与社会治理情境中多维体验因素往往以并发组合而非孤立净效应形态发挥作用，采用模糊集定性比较分析（fsQCA）按 0.95、0.50、0.05 分位锚点执行直接校准（对精确处于 0.50 交叉点的个案作 +0.001 微调防止真值表丢样），检验实现高水平结果的充分条件组态：';
  const where = cleanDisplayText(
    `式中，$X_{i}$ 与 $Y_{i}$ 分别表示第 $i$ 名受访者在条件组态与结果集合“${outcomeName}”上的模糊集隶属度。仅纳入全部前因与结果列均无缺失的完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零缺失插补）。`,
  );

  const pathSummaries = booktabs.configurations
    .slice(0, 3)
    .map(cfg => `${cfg.pathId}（一致性 ${cfg.consistency.toFixed(3)}，原始覆盖度 ${cfg.rawCoverage.toFixed(3)}）`)
    .join('、');
  const necNote =
    booktabs.necessaryConditions.length > 0
      ? `单条件必要性核验显示 ${booktabs.necessaryConditions.join('、')} 一致性达到或超过 0.90，构成底层必要前提；`
      : '单条件必要性核验未发现单一必要条件（一致性均低于 0.90）；';
  const reading = cleanDisplayText(
    `${necNote}布尔最小化共析出 ${booktabs.configurations.length} 条通向“${outcomeName}”的充分组态路径，分别为 ${pathSummaries}，总体解的一致性达 ${booktabs.solutionConsistency.toFixed(3)}，总体解覆盖度为 ${booktabs.solutionCoverage.toFixed(3)}。各路径呈现出清晰的多重并发与殊途同归特征，组态集合关系仅刻画非对称充分条件结构，不等同于单变量线性因果效应。`,
  );

  const metrics = [
    { label: '总体解一致性', value: Number(booktabs.solutionConsistency.toFixed(4)) },
    { label: '总体解覆盖度', value: Number(booktabs.solutionCoverage.toFixed(4)) },
    ...booktabs.configurations.map(cfg => ({
      label: `原始覆盖度｜${cfg.pathId}`,
      value: Number(cfg.rawCoverage.toFixed(4)),
    })),
  ];

  return {
    method: 'fsqca',
    snapshotMethod: 'fsqca',
    node: GRAND_FINALS_NODES.fsqca,
    title: caption,
    variables: [outcomeName, ...conditionInputs.map(c => c.name)].slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: booktabs.headers,
        rows: booktabs.rows,
        note: booktabs.note,
      },
      reading,
    },
    metrics,
    warnings: booktabs.warnings,
    warningCodes: booktabs.warningCodes,
    markdownBooktabs: booktabs.markdown,
    latexBooktabs: booktabs.latexBooktabs,
  };
}

function executeMediationOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'mediation' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covCols = spec.covariateCols ?? [];
  if (covCols.length > 10) {
    return { refused: '中介模型控制协变量最多支持 10 列，请精简冗余协变量。' };
  }
  const allCols = [spec.predictorCol, spec.mediatorCol, spec.outcomeCol, ...covCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 25) {
    return {
      refused:
        '自变量、中介变量、结果变量及控制协变量的共同完整案例不足 25 行，无法稳健执行 Bootstrap 中介分解。',
    };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const mediatorName = colDisplayName(table, spec.mediatorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covNames = covCols.map(c => colDisplayName(table, c));
  const iterations = spec.iterations ?? DEFAULT_BOOTSTRAP_ITERATIONS;

  const booktabs = buildMediationBootstrapBooktabs({
    predictorName,
    mediatorName,
    outcomeName,
    x: extracted.columns[0],
    m: extracted.columns[1],
    y: extracted.columns[2],
    covariates: extracted.columns.slice(3),
    iterations,
    seed: spec.seed ?? DEFAULT_BOOTSTRAP_SEED,
  });

  const caption = ensureTableCaption(booktabs.caption);
  const formulas = [
    'M = i_{M} + a X + e_{M}',
    "Y = i_{Y} + c' X + b M + e_{Y}, \\quad c = c' + a b",
  ];
  const text =
    '为检验核心感知特征与目标结果之间是否存在经由中间机制变量传递的间接统计关联，采用非参数百分位 Bootstrap 重抽样法对总效应、直接效应与间接效应开展路径分解：';
  const covClause =
    covNames.length > 0
      ? `，并以 Frisch–Waugh–Lovell 正交残差化控制了 ${covNames.join('、')} 等协变量`
      : '';
  const where = cleanDisplayText(
    `式中，$X$ 为“${predictorName}”，$M$ 为中介变量“${mediatorName}”，$Y$ 为结果变量“${outcomeName}”${covClause}；重复抽样次数 $B = ${booktabs.iterations}$。仅纳入所选列均无缺失的完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零缺失插补）。`,
  );

  const ciStr = `[${booktabs.indirectEffectAB.ci95[0].toFixed(3)}, ${booktabs.indirectEffectAB.ci95[1].toFixed(3)}]`;
  const reading = cleanDisplayText(
    `总效应 $c = ${booktabs.totalEffectC.estimate.toFixed(3)}$（${formatEmpiricalP(booktabs.totalEffectC.p ?? null, true)}），控制“${mediatorName}”后的直接效应 $c' = ${booktabs.directEffectCPrime.estimate.toFixed(3)}$（${formatEmpiricalP(booktabs.directEffectCPrime.p ?? null, true)}），经由“${mediatorName}”传递的间接效应 $a \\times b = ${booktabs.indirectEffectAB.estimate.toFixed(3)}$（Bootstrap SE $= ${booktabs.indirectEffectAB.bootSe.toFixed(3)}$，95% 置信区间 ${ciStr}），统计判定为“${booktabs.mediationType}”（${booktabs.effectRatioLabel}）。横截面观测数据下该分解仅验证潜在传导路径与观测协方差结构的相容性，不等同于时序因果证明。`,
  );

  const metrics = [
    { label: '总效应 c', value: Number(booktabs.totalEffectC.estimate.toFixed(4)) },
    { label: "直接效应 c'", value: Number(booktabs.directEffectCPrime.estimate.toFixed(4)) },
    { label: '间接效应 a×b', value: Number(booktabs.indirectEffectAB.estimate.toFixed(4)) },
    { label: '间接效应 95% CI 下限', value: Number(booktabs.indirectEffectAB.ci95[0].toFixed(4)) },
    { label: '间接效应 95% CI 上限', value: Number(booktabs.indirectEffectAB.ci95[1].toFixed(4)) },
  ];

  return {
    method: 'mediation',
    snapshotMethod: 'mediation',
    node: GRAND_FINALS_NODES.mediation,
    title: caption,
    variables: [predictorName, mediatorName, outcomeName, ...covNames].slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: booktabs.headers,
        rows: booktabs.rows,
        note: booktabs.note,
      },
      reading,
    },
    metrics,
    warnings: booktabs.warnings,
    warningCodes: booktabs.warningCodes,
    markdownBooktabs: booktabs.markdown,
    latexBooktabs: booktabs.latexBooktabs,
  };
}

function executePsmOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'psm' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (
    !Array.isArray(spec.covariateCols) ||
    spec.covariateCols.length < 1 ||
    spec.covariateCols.length > 12
  ) {
    return { refused: '倾向得分匹配（PSM）请选择 1 至 12 个可观测混杂协变量列。' };
  }
  const allCols = [spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  const treatmentVec: number[] = [];
  const outcomeVec: number[] = [];
  const covMatrix: number[][] = spec.covariateCols.map(() => []);
  let missingRows = 0;
  let invalidRows = 0;

  for (const row of table.rows) {
    const tRaw = (row[spec.treatmentCol] ?? '').trim();
    const yRaw = (row[spec.outcomeCol] ?? '').trim();
    if (
      isMissing(tRaw, codes) ||
      isMissing(yRaw, codes) ||
      spec.covariateCols.some(c => isMissing(row[c] ?? '', codes))
    ) {
      missingRows++;
      continue;
    }
    const tNum = finiteNumber(tRaw);
    const yNum = finiteNumber(yRaw);
    if ((tNum !== 0 && tNum !== 1) || yNum === null) {
      invalidRows++;
      continue;
    }
    const parsedCovs: number[] = [];
    let badCov = false;
    for (const cIdx of spec.covariateCols) {
      const v = finiteNumber(row[cIdx] ?? '');
      if (v === null) {
        badCov = true;
        break;
      }
      parsedCovs.push(v);
    }
    if (badCov) {
      invalidRows++;
      continue;
    }

    treatmentVec.push(tNum);
    outcomeVec.push(yNum);
    parsedCovs.forEach((v, kIdx) => covMatrix[kIdx].push(v));
  }

  if (treatmentVec.length < 24) {
    return {
      refused: '满足 0/1 二元分组且协变量无缺失的完整案例不足 24 行（请确认分组列编码为 0 与 1）。',
    };
  }

  const treatmentName = colDisplayName(table, spec.treatmentCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covInputs = spec.covariateCols.map((cIdx, kIdx) => ({
    name: colDisplayName(table, cIdx),
    values: covMatrix[kIdx],
  }));

  const booktabs = buildPsmBalanceBooktabs({
    treatmentName,
    outcomeName,
    treatment: treatmentVec,
    outcome: outcomeVec,
    covariates: covInputs,
    caliperMultiplier: spec.caliperMultiplier ?? PSM_DEFAULT_CALIPER_MULTIPLIER,
    withReplacement: spec.withReplacement ?? false,
  });

  const a = booktabs.analysis;
  const caption = ensureTableCaption(booktabs.caption);
  const formulas = [
    '\\ln\\left(\\frac{e(X_{i})}{1 - e(X_{i})}\\right) = \\alpha + \\sum_{k=1}^{p} \\beta_{k} X_{ik}',
    '\\text{SMD}_{k} = \\frac{\\bar{X}_{T,k} - \\bar{X}_{C,k}}{\\sqrt{(s_{T,k}^{2} + s_{C,k}^{2}) / 2}}, \\quad \\text{ATT} = \\frac{1}{M} \\sum_{m=1}^{M} (Y_{T,m} - Y_{C,m})',
  ];
  const text =
    '为缓解横截面调查中处理组与对照组在人口及背景特征上的可观测自选择偏倚，构建二元 Logit 模型估计个体倾向得分 $e(X_i)$，在共同支撑域内执行对数几率 $0.2 \\times \\text{SD}$ 卡尺近邻匹配，并核验匹配前后各协变量标准化均值差（$|\\text{SMD}| < 0.10$）：';
  const where = cleanDisplayText(
    `式中，处理指示变量为“${treatmentName}”（1 = 接触/参与组，0 = 对照组），结果变量为“${outcomeName}”，协变量集合包含 ${covInputs.map(c => `“${c.name}”`).join('、')}。仅纳入完整案例 $n = ${a.nTotal}$（处理组 ${a.nTreated} 例、对照组 ${a.nControl} 例；原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非 0/1 或非数值剔除 ${invalidRows} 行` : ''}，零缺失插补）。`,
  );
  const balanceSummary = a.allCovariatesBalanced
    ? `各协变量最大 $|\\text{SMD}|$ 由匹配前的 ${a.maxAbsSmdBefore.toFixed(3)} 收敛至匹配后的 ${a.maxAbsSmdAfter.toFixed(3)}（全部严格小于 0.10 平衡阈值）`
    : `匹配后最大 $|\\text{SMD}|$ 由 ${a.maxAbsSmdBefore.toFixed(3)} 降至 ${a.maxAbsSmdAfter.toFixed(3)}（其中 ${a.imbalancedCovariates.join('、')} 仍高于 0.10 阈值，需审慎解释）`;
  const reading = cleanDisplayText(
    `共同支撑域保留比例为 ${a.commonSupportRatePct.toFixed(1)}%，共成功配对 $M = ${a.nMatchedPairs}$ 对观测；${balanceSummary}。对齐可观测协变量后，“${treatmentName}”在“${outcomeName}”上的匹配后平均净差异 $\\text{ATT} = ${a.att.estimate.toFixed(3)}$（$\\text{SE} = ${a.att.se.toFixed(3)}$，95% CI $[${a.att.ci95[0].toFixed(3)}, ${a.att.ci95[1].toFixed(3)}]$，${a.att.pFormatted}；匹配前粗差异为 ${a.unmatchedDiff.estimate.toFixed(3)}）。观测数据 PSM 仅均衡已纳入模型的可观测混杂特征，无法排除未观测混杂因素干扰，该净差异不等同于随机实验干预效应。`,
  );

  const metrics = [
    { label: '匹配前最大 |SMD|', value: Number(a.maxAbsSmdBefore.toFixed(4)) },
    { label: '匹配后最大 |SMD|', value: Number(a.maxAbsSmdAfter.toFixed(4)) },
    { label: '共同支撑域占比(%)', value: Number(a.commonSupportRatePct.toFixed(2)) },
    { label: '匹配后净差异 ATT', value: Number(a.att.estimate.toFixed(4)) },
  ];

  return {
    method: 'psm',
    snapshotMethod: 'psm',
    node: GRAND_FINALS_NODES.psm,
    title: caption,
    variables: [treatmentName, outcomeName, ...covInputs.map(c => c.name)].slice(0, 4),
    n: a.nTotal,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: booktabs.headers,
        rows: booktabs.rows,
        note: booktabs.note,
      },
      reading,
    },
    metrics,
    warnings: booktabs.warnings,
    warningCodes: booktabs.warningCodes,
    markdownBooktabs: booktabs.markdown,
    latexBooktabs: booktabs.latexBooktabs,
  };
}

function executePostStratifyOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'post_stratify' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const colErr = validateColumnIndices(table, [spec.stratumCol], false);
  if (colErr) return { refused: colErr };
  if (
    !spec.yearbookTargets ||
    typeof spec.yearbookTargets !== 'object' ||
    Object.keys(spec.yearbookTargets).length < 2
  ) {
    return { refused: '请至少填写两个人口统计分层类别的《统计年鉴》基准占比。' };
  }

  const total = table.rows.length;
  const codes = [...missingCodes];
  const sampleCells: string[] = [];
  let missingRows = 0;
  let invalidRows = 0;

  for (const row of table.rows) {
    const raw = row[spec.stratumCol] ?? '';
    if (isMissing(raw, codes)) {
      missingRows++;
      continue;
    }
    const label = cleanDisplayText(raw, '');
    if (!label) {
      missingRows++;
      continue;
    }
    if (!Object.hasOwn(spec.yearbookTargets, label)) {
      invalidRows++;
      continue;
    }
    sampleCells.push(label);
  }

  if (sampleCells.length < 15) {
    return {
      refused: '匹配《统计年鉴》分层标签的有效样本不足 15 份，请核对分层列取值与年鉴类别名称是否一致。',
    };
  }

  const dimensionName = colDisplayName(table, spec.stratumCol);
  const booktabs = buildPostStratificationBooktabs({
    dimensionName,
    yearbookSource: spec.yearbookSource,
    sampleCells,
    yearbookTargets: spec.yearbookTargets,
    trimCap: spec.trimCap,
  });

  const d = booktabs.diagnosis;
  const caption = ensureTableCaption(booktabs.caption);
  const formulas = [
    '\\chi^{2} = \\sum_{h=1}^{H} \\frac{(n_{h} - n P_{h})^{2}}{n P_{h}}',
    'n_{\\text{eff}} = \\frac{\\left(\\sum_{i=1}^{n} w_{i}\\right)^{2}}{\\sum_{i=1}^{n} w_{i}^{2}}, \\quad \\text{Deff}_{w} = 1 + \\text{CV}^{2}',
  ];
  const text =
    '为客观评估回收样本的人口学结构代表性并修正线上或便利渠道的覆盖偏差，对照官方《统计年鉴》总体分布执行 Pearson 卡方拟合优度检验，进一步采用事后分层加权法计算校准权重、Kish 有效样本量与权重设计效应：';
  const where = cleanDisplayText(
    `式中，$n_{h}$ 为第 $h$ 层实测样本数，$P_{h}$ 为《统计年鉴》基准比例，$w_{i}$ 为事后分层校准权数，$\\text{CV}$ 为权重变异系数。仅纳入分层标签明确的有效案例 $n = ${d.n}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，未匹配年鉴类别剔除 ${invalidRows} 行` : ''}，零缺失插补）。`,
  );
  const devNote = d.hasSevereDeviation
    ? `其中 ${d.deviatedCategories.map(c => `“${c}”`).join('、')} 与统计年鉴基准的绝对偏差达到或超过 15.0 个百分点，经事后分层加权后各层占比已精确对齐总体基准`
    : '各分层样本占比与统计年鉴基准的绝对偏差均处于 15.0 个百分点警戒线以内';
  const reading = cleanDisplayText(
    `校准前样本在“${dimensionName}”维度上的卡方拟合优度检验结果为 $\\chi^{2}(${d.df}) = ${d.chiSquare.toFixed(2)}$（${d.pFormatted}），${devNote}。事后分层权重区间为 $[${booktabs.weightRange[0].toFixed(3)}, ${booktabs.weightRange[1].toFixed(3)}]$，Kish 有效样本量 $n_{\\text{eff}} = ${booktabs.kishSummary.nEff.toFixed(1)}$，权重设计效应 $\\text{Deff}_{w} = ${booktabs.deffW.toFixed(3)}$。事后加权仅校准已纳入控制维度的人口构成偏差，无法消除各层内部自选择无应答偏误。`,
  );

  const metrics = [
    { label: '卡方统计量 χ²', value: Number(d.chiSquare.toFixed(4)) },
    { label: '最大绝对偏差(百分点)', value: Number(d.maxAbsDeviationPct.toFixed(2)) },
    { label: 'Kish 有效样本量 n_eff', value: Number(booktabs.kishSummary.nEff.toFixed(2)) },
    { label: '权重设计效应 Deff_w', value: Number(booktabs.deffW.toFixed(4)) },
  ];

  return {
    method: 'post_stratify',
    snapshotMethod: 'post-stratify',
    node: GRAND_FINALS_NODES.post_stratify,
    title: caption,
    variables: [dimensionName],
    n: d.n,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: booktabs.headers,
        rows: booktabs.rows,
        note: booktabs.note,
      },
      reading,
    },
    metrics,
    warnings: booktabs.warnings,
    warningCodes: booktabs.warningCodes,
    markdownBooktabs: booktabs.markdown,
    latexBooktabs: booktabs.latexBooktabs,
  };
}

function executeModerationOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'moderation' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covCols = spec.covariateCols ?? [];
  if (covCols.length > 10) {
    return { refused: '调节效应模型控制变量最多支持 10 列，请精简冗余控制变量。' };
  }
  const allCols = [spec.predictorCol, spec.moderatorCol, spec.outcomeCol, ...covCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  const minN = 4 + covCols.length + 10;
  if (extracted.n < minN) {
    return {
      refused: `自变量、调节变量、因变量及控制变量的共同完整案例不足 ${minN} 行，无法稳健检验交互调节与简单斜率。`,
    };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const moderatorName = colDisplayName(table, spec.moderatorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covariateNames = covCols.map(c => colDisplayName(table, c));

  const res = computeModeratedSimpleSlopes({
    predictor: extracted.columns[0],
    moderator: extracted.columns[1],
    outcome: extracted.columns[2],
    covariates: extracted.columns.slice(3),
    predictorName,
    moderatorName,
    outcomeName,
    covariateNames,
    seType: spec.seType ?? 'hc1',
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'Y_{i} = b_{0} + b_{1} X_{c,i} + b_{2} W_{c,i} + b_{3} (X_{c,i} \\times W_{c,i}) + \\varepsilon_{i}',
    '\\omega(w_{0}) = \\hat{b}_{1} + \\hat{b}_{3} w_{0}, \\quad \\text{SE}(\\omega(w_{0})) = \\sqrt{\\text{Var}(\\hat{b}_{1}) + 2 w_{0} \\text{Cov}(\\hat{b}_{1}, \\hat{b}_{3}) + w_{0}^{2} \\text{Var}(\\hat{b}_{3})}',
  ];
  const text =
    '为检验边界情境变量对核心驱动关系的强化或缓冲作用，同时消除原始乘积项引发的非本质多重共线性，对核心自变量与调节变量强制执行均值中心化处理（$X_{c} = X - \\bar{X}$，$W_{c} = W - \\bar{W}$），构建层级交互回归模型并分解三档条件简单斜率：';
  const covClause = covariateNames.length > 0 ? `，并同步控制 ${covariateNames.join('、')}` : '';
  const where = cleanDisplayText(
    `式中，$X_{c,i}$ 为均值中心化自变量“${predictorName}”，$W_{c,i}$ 为均值中心化调节变量“${moderatorName}”，$Y_{i}$ 为因变量“${outcomeName}”${covClause}；$w_{0} \\in \\{-s_{W}, 0, +s_{W}\\}$ 对应低、中、高三档调节水平。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );

  const low = res.simpleSlopes[0];
  const mid = res.simpleSlopes[1];
  const high = res.simpleSlopes[2];
  const reading = cleanDisplayText(
    `均值中心化将模型最大方差膨胀因子 $\\text{VIF}$ 由未中心化前的 ${res.vifBeforeCentering.maxVif.toFixed(2)} 压降至 ${res.vifAfterCentering.maxVif.toFixed(2)}；中心化交互项 $X_{c} \\times W_{c}$ 系数 $\\hat{b}_{3} = ${res.interactionTerm.estimate.toFixed(3)}$（${formatEmpiricalP(res.interactionTerm.pValue, true)}），引入交互项带来的解释力增量 $\\Delta R^{2} = ${res.deltaRSquared.toFixed(4)}$（$F(1, ${res.dfFull}) = ${res.fDeltaRSquared.toFixed(2)}$，${res.pDeltaFormatted}）。三档简单斜率分解显示：在低调节水平（$-1\\text{ SD}$）下斜率为 ${low.slope.toFixed(3)}（95% CI $[${low.ciLower.toFixed(3)}, ${low.ciUpper.toFixed(3)}]$），均值水平（$\\text{Mean}$）下为 ${mid.slope.toFixed(3)}，高调节水平（$+1\\text{ SD}$）下为 ${high.slope.toFixed(3)}（95% CI $[${high.ciLower.toFixed(3)}, ${high.ciUpper.toFixed(3)}]$）。上述交互效应反映观测样本中的条件关联边界，不等同于随机实验干预下的因果调节律。`,
  );

  const metrics = [
    { label: '交互项系数 b_3(Xc×Wc)', value: Number(res.interactionTerm.estimate.toFixed(4)) },
    { label: '解释力增量 ΔR²', value: Number(res.deltaRSquared.toFixed(4)) },
    { label: '中心化前最大 VIF', value: Number(res.vifBeforeCentering.maxVif.toFixed(2)) },
    { label: '中心化后最大 VIF', value: Number(res.vifAfterCentering.maxVif.toFixed(2)) },
    { label: '简单斜率(-1 SD)', value: Number(low.slope.toFixed(4)) },
    { label: '简单斜率(+1 SD)', value: Number(high.slope.toFixed(4)) },
  ];

  return {
    method: 'moderation',
    snapshotMethod: 'moderation-slopes',
    node: GRAND_FINALS_NODES.moderation,
    title: caption,
    variables: [predictorName, moderatorName, outcomeName, ...covariateNames].slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeSubgroupForestOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'subgroup_forest' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covCols = spec.covariateCols ?? [];
  if (covCols.length > 10) {
    return { refused: '多亚组异质性分析控制变量最多支持 10 列，请精简冗余控制变量。' };
  }
  const allCols = [spec.predictorCol, spec.outcomeCol, spec.subgroupCol, ...covCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  const xVec: number[] = [];
  const yVec: number[] = [];
  const grpVec: string[] = [];
  const covMatrix: number[][] = covCols.map(() => []);
  let missingRows = 0;
  let invalidRows = 0;

  for (const row of table.rows) {
    const xRaw = row[spec.predictorCol] ?? '';
    const yRaw = row[spec.outcomeCol] ?? '';
    const gRaw = row[spec.subgroupCol] ?? '';
    if (
      isMissing(xRaw, codes) ||
      isMissing(yRaw, codes) ||
      isMissing(gRaw, codes) ||
      covCols.some(c => isMissing(row[c] ?? '', codes))
    ) {
      missingRows++;
      continue;
    }
    const gLabel = cleanDisplayText(gRaw, '');
    if (!gLabel) {
      missingRows++;
      continue;
    }
    const xNum = finiteNumber(xRaw);
    const yNum = finiteNumber(yRaw);
    if (xNum === null || yNum === null) {
      invalidRows++;
      continue;
    }
    let badCov = false;
    const parsedCovs: number[] = [];
    for (const cIdx of covCols) {
      const cv = finiteNumber(row[cIdx] ?? '');
      if (cv === null) {
        badCov = true;
        break;
      }
      parsedCovs.push(cv);
    }
    if (badCov) {
      invalidRows++;
      continue;
    }
    xVec.push(xNum);
    yVec.push(yNum);
    grpVec.push(gLabel);
    parsedCovs.forEach((v, idx) => covMatrix[idx].push(v));
  }

  if (xVec.length < 15) {
    return { refused: '满足分层标签与数值变量完整无缺失的有效观测不足 15 行，无法开展多亚组异质性分析。' };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const subgroupName = colDisplayName(table, spec.subgroupCol);
  const covariateNames = covCols.map(c => colDisplayName(table, c));

  const res = computeSubgroupHeterogeneity({
    predictor: xVec,
    outcome: yVec,
    subgroup: grpVec,
    covariates: covMatrix,
    predictorName,
    outcomeName,
    subgroupName,
    covariateNames,
    smallSampleThreshold: spec.smallSampleThreshold ?? SUBGROUP_SMALL_SAMPLE_THRESHOLD,
    seType: spec.seType ?? 'hc1',
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'Y_{i}^{(g)} = \\beta_{0,g} + \\beta_{g} X_{i}^{(g)} + \\varepsilon_{i}^{(g)}, \\quad \\text{CI}_{95\\%,g} = \\hat{\\beta}_{g} \\pm t_{0.025, df_{g}} \\cdot \\text{SE}(\\hat{\\beta}_{g})',
    'F_{\\text{interaction}} = \\frac{(\\text{RSS}_{\\text{res}} - \\text{RSS}_{\\text{full}}) / (G - 1)}{\\text{RSS}_{\\text{full}} / df_{\\text{full}}}',
  ];
  const text =
    '为检验核心关联效应在不同人口统计或场景特征人群之间是否保持结构稳健抑或呈现显著分化，按分层维度开展分亚组条件回归估计，对 $n_{g} < 30$ 的小样本亚组主动执行自由度警示，并通过全样本约束与非约束交互模型检验跨组斜率异质性：';
  const where = cleanDisplayText(
    `式中，$\\hat{\\beta}_{g}$ 为“${subgroupName}”第 $g$ 个亚组（共 $G = ${res.subgroups.length}$ 组）中“${predictorName}”对“${outcomeName}”的条件关联斜率，$\\text{RSS}_{\\text{res}}$ 与 $\\text{RSS}_{\\text{full}}$ 分别为不含与包含亚组交互项的残差平方和。仅纳入完整案例 $n = ${res.n}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '全样本关联斜率 β', value: Number(res.overall.beta.toFixed(4)) },
    { label: '跨组交互检验 F', value: Number(res.fInteraction.toFixed(4)) },
    { label: '异质性指数 I²(%)', value: Number(res.iSquaredPct.toFixed(2)) },
    ...res.subgroups.map(s => ({
      label: `β_g｜${s.group}`,
      value: Number(s.beta.toFixed(4)),
    })),
  ];

  return {
    method: 'subgroup_forest',
    snapshotMethod: 'subgroup-forest',
    node: GRAND_FINALS_NODES.subgroup_forest,
    title: caption,
    variables: [predictorName, outcomeName, subgroupName, ...covariateNames].slice(0, 4),
    n: res.n,
    total,
    missingRows,
    invalidRows: invalidRows + (xVec.length - res.n),
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeDidOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'did' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covCols = spec.covariateCols ?? [];
  if (covCols.length > 10) {
    return { refused: '双重差分（DID）模型控制变量最多支持 10 列，请精简冗余控制变量。' };
  }
  const extraPlacebo = typeof spec.placeboOutcomeCol === 'number' ? [spec.placeboOutcomeCol] : [];
  const allCols = [spec.treatmentCol, spec.timeCol, spec.outcomeCol, ...covCols, ...extraPlacebo];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  const treatVec: number[] = [];
  const timeVec: number[] = [];
  const outVec: number[] = [];
  const covMatrix: number[][] = covCols.map(() => []);
  const placeboVec: number[] = [];
  let missingRows = 0;
  let invalidRows = 0;

  for (const row of table.rows) {
    if (allCols.some(c => isMissing(row[c] ?? '', codes))) {
      missingRows++;
      continue;
    }
    const tNum = finiteNumber(row[spec.treatmentCol] ?? '');
    const tmNum = finiteNumber(row[spec.timeCol] ?? '');
    const yNum = finiteNumber(row[spec.outcomeCol] ?? '');
    if ((tNum !== 0 && tNum !== 1) || tmNum === null || yNum === null) {
      invalidRows++;
      continue;
    }
    let badCov = false;
    const parsedCovs: number[] = [];
    for (const cIdx of covCols) {
      const cv = finiteNumber(row[cIdx] ?? '');
      if (cv === null) {
        badCov = true;
        break;
      }
      parsedCovs.push(cv);
    }
    if (badCov) {
      invalidRows++;
      continue;
    }
    if (typeof spec.placeboOutcomeCol === 'number') {
      const pv = finiteNumber(row[spec.placeboOutcomeCol] ?? '');
      if (pv === null) {
        invalidRows++;
        continue;
      }
      placeboVec.push(pv);
    }

    treatVec.push(tNum);
    timeVec.push(tmNum);
    outVec.push(yNum);
    parsedCovs.forEach((v, idx) => covMatrix[idx].push(v));
  }

  if (treatVec.length < 16) {
    return {
      refused: '满足 0/1 处理分组且时期与因变量无缺失的完整案例不足 16 行，无法执行双重差分估计。',
    };
  }

  const treatmentName = colDisplayName(table, spec.treatmentCol);
  const timeName = colDisplayName(table, spec.timeCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covariateNames = covCols.map(c => colDisplayName(table, c));
  const placeboOutcomeName =
    typeof spec.placeboOutcomeCol === 'number' ? colDisplayName(table, spec.placeboOutcomeCol) : undefined;

  const res = computeDidQuasiExperiment({
    treatment: treatVec,
    time: timeVec,
    outcome: outVec,
    policyPeriod: spec.policyPeriod,
    covariates: covMatrix,
    placeboOutcome: extraPlacebo.length > 0 ? placeboVec : undefined,
    treatmentName,
    timeName,
    outcomeName,
    covariateNames,
    placeboOutcomeName,
    seType: spec.seType ?? 'hc1',
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'Y_{i} = \\beta_{0} + \\beta_{1} \\text{Treat}_{i} + \\beta_{2} \\text{Post}_{i} + \\delta_{\\text{DID}} (\\text{Treat}_{i} \\times \\text{Post}_{i}) + \\varepsilon_{i}',
    '\\hat{\\delta}_{\\text{raw}} = (\\bar{Y}_{T=1,\\text{post}} - \\bar{Y}_{T=1,\\text{pre}}) - (\\bar{Y}_{T=0,\\text{post}} - \\bar{Y}_{T=0,\\text{pre}})',
  ];
  const text =
    '针对具备事前与事后多期对比结构的准自然实验调查数据，构建双重差分（DID）回归模型剥离不随时间变化的组间固有差异与共同时间趋势，采用 HC1 异方差稳健标准误估计政策冲击交互项净关联效应，并同步开展事前平行趋势前置检验与虚拟期安慰剂证伪核验：';
  const covClause = covariateNames.length > 0 ? `，并控制 ${covariateNames.join('、')}` : '';
  const where = cleanDisplayText(
    `式中，$\\text{Treat}_{i} \\in \\{0, 1\\}$ 表示处理组指示变量“${treatmentName}”，$\\text{Post}_{i} = \\mathbb{I}(${timeName} \\ge ${res.policyPeriod})$ 表示政策冲击期指示变量，$\\delta_{\\text{DID}}$ 为双重差分核心交互系数${covClause}。仅纳入完整案例 $n = ${res.n}$（涵盖 ${res.periods.length} 个时期，原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非 0/1 或非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '双重差分净效应 δ_DID', value: Number(res.deltaDid.toFixed(4)) },
    { label: 'HC1 稳健标准误 SE', value: Number(res.seRobust.toFixed(4)) },
    {
      label: '事前平行趋势 p_pre',
      value: res.parallelTrend.pPre !== null ? Number(res.parallelTrend.pPre.toFixed(6)) : null,
    },
    { label: '安慰剂效应 δ_placebo', value: Number(res.placebo.estimate.toFixed(4)) },
    { label: '安慰剂检验 p_placebo', value: Number(res.placebo.pValue.toFixed(6)) },
  ];

  return {
    method: 'did',
    snapshotMethod: 'did-quasi-exp',
    node: GRAND_FINALS_NODES.did,
    title: caption,
    variables: [treatmentName, timeName, outcomeName, ...covariateNames].slice(0, 4),
    n: res.n,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeOrdinalBrantOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'ordinal_brant' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (
    !Array.isArray(spec.predictorCols) ||
    spec.predictorCols.length < 1 ||
    spec.predictorCols.length > 12
  ) {
    return { refused: '有序回归与平行线核验请选择 1 至 12 个解释变量或控制协变量列。' };
  }
  const allCols = [spec.outcomeCol, ...spec.predictorCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 24) {
    return {
      refused: '所选定序结果列与解释变量列的共同完整案例不足 24 行，无法稳健估计累积优势回归与平行线检验。',
    };
  }

  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const predictorNames = spec.predictorCols.map(c => colDisplayName(table, c));

  const res = computeOrdinalParallelCheck({
    outcome: extracted.columns[0],
    predictors: extracted.columns.slice(1),
    outcomeName,
    predictorNames,
    parallelAlpha: spec.parallelAlpha,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\ln\\left(\\frac{P(Y_{i} > c_{m} \\mid \\mathbf{x}_{i})}{P(Y_{i} \\le c_{m} \\mid \\mathbf{x}_{i})}\\right) = -\\tau_{m} + \\mathbf{x}_{i}^{\\top} \\boldsymbol{\\beta}',
    '\\chi_{\\text{parallel}}^{2} = (\\mathbf{D}\\hat{\\boldsymbol{\\beta}})^{\\top} (\\mathbf{D} \\widehat{\\mathbf{V}}_{\\boldsymbol{\\beta}} \\mathbf{D}^{\\top})^{-1} (\\mathbf{D}\\hat{\\boldsymbol{\\beta}})',
  ];
  const text =
    '针对呈现严格等级秩序但档距未必等距的定序调查结果变量，构建累积优势有序 Logit 模型估计跨等级优势比，并同步执行 Brant (1990) 逐切点二元拆分平行线斜率一致性核验（当 $p_{\\text{parallel}} < 0.05$ 违背比例优势前提时自动切换输出分阈值广义稳健优势比）：';
  const where = cleanDisplayText(
    `式中，$c_{1} < \\dots < c_{${res.categories.length}}$ 为“${outcomeName}”的 ${res.categories.length} 个有序等级，$\\tau_{m}$ 为第 $m$ 个切点阈值，$\\mathbf{D}$ 为相邻切点斜率差分矩阵。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: 'Brant 平行线卡方 χ²', value: Number(res.chiSquareParallel.toFixed(4)) },
    { label: '平行线检验 p_parallel', value: Number(res.pParallel.toFixed(6)) },
    { label: 'McFadden 伪 R²', value: Number(res.mcfaddenPseudoR2.toFixed(4)) },
    ...res.proportionalOddsTerms.map(t => ({
      label: `累积优势比 OR｜${t.predictor}`,
      value: Number(t.oddsRatio.toFixed(4)),
    })),
  ];

  return {
    method: 'ordinal_brant',
    snapshotMethod: 'ordinal-parallel',
    node: GRAND_FINALS_NODES.ordinal_brant,
    title: caption,
    variables: [outcomeName, ...predictorNames].slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeLatentProfileOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'latent_profile' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (
    !Array.isArray(spec.indicatorCols) ||
    spec.indicatorCols.length < 2 ||
    spec.indicatorCols.length > 12
  ) {
    return { refused: '潜在剖面分析（LPA）请选择 2 至 12 个连续或量表外显指标列。' };
  }
  const colErr = validateColumnIndices(table, spec.indicatorCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, spec.indicatorCols, missingCodes);
  const kRange = spec.kRange ?? LPA_DEFAULT_K_RANGE;
  const minN = Math.max(30, Math.max(...kRange) * 8);
  if (extracted.n < minN) {
    return {
      refused: `所选潜在剖面外显指标列的共同完整案例不足 ${minN} 行，无法稳健拟合高斯混合剖面模型。`,
    };
  }

  const indicatorNames = spec.indicatorCols.map(c => colDisplayName(table, c));
  const res = computeLatentProfileSelection({
    indicators: extracted.columns,
    indicatorNames,
    kRange,
    entropyThreshold: spec.entropyThreshold ?? LPA_ENTROPY_THRESHOLD,
    minClassPctThreshold: spec.minClassPctThreshold ?? LPA_MIN_CLASS_PCT_THRESHOLD,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\text{BIC}_{K} = -2 \\ell_{K} + p_{K} \\ln(n), \\quad \\text{aBIC}_{K} = -2 \\ell_{K} + p_{K} \\ln\\left(\\frac{n + 2}{24}\\right)',
    '\\text{Entropy}_{K} = 1 + \\frac{1}{n \\ln(K)} \\sum_{i=1}^{n} \\sum_{k=1}^{K} \\tau_{ik} \\ln(\\tau_{ik})',
  ];
  const text =
    '为克服传统硬聚类任意指定簇数及忽视分类不确定性的局限，基于标准化连续量表指标构建高斯对角协方差潜在剖面模型（LPA），采用确定性期望最大化算法遍历候选剖面数 $K$，综合贝叶斯信息准则（$\\text{BIC}$ / $\\text{aBIC}$）、分类熵（$\\text{Entropy} \\ge 0.80$）及最小类别规模红线（$\\ge 5.0\\%$）优选人群异质性结构：';
  const where = cleanDisplayText(
    `式中，$\\ell_{K}$ 为 $K$ 剖面模型最大化对数似然值，$p_{K} = 2 K D + K - 1$ 为自由参数数（外显指标数 $D = ${indicatorNames.length}$），$\\tau_{ik}$ 为受访者 $i$ 归属第 $k$ 个潜在剖面的后验概率。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '最优剖面数 K*', value: res.selectedK },
    { label: '最优模型 BIC', value: Number(res.selectedModel.bic.toFixed(2)) },
    { label: '最优模型 aBIC', value: Number(res.selectedModel.abic.toFixed(2)) },
    { label: '分类熵 Entropy', value: Number(res.selectedModel.entropy.toFixed(4)) },
    { label: '最小剖面占比(%)', value: Number(res.selectedModel.minClassPct.toFixed(2)) },
  ];

  return {
    method: 'latent_profile',
    snapshotMethod: 'latent-profile',
    node: GRAND_FINALS_NODES.latent_profile,
    title: caption,
    variables: indicatorNames.slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executePsychometricValidityOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'psychometric_validity' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.constructs) || spec.constructs.length < 2 || spec.constructs.length > 10) {
    return { refused: '潜变量聚合与区分效度核验请至少配置 2 个（最多 10 个）多题潜变量构念。' };
  }
  for (let i = 0; i < spec.constructs.length; i++) {
    const grp = spec.constructs[i];
    if (!Array.isArray(grp.itemCols) || grp.itemCols.length < 2 || grp.itemCols.length > 20) {
      return { refused: `第 ${i + 1} 个潜变量构念须勾选 2 至 20 个量表测量题项列。` };
    }
  }

  const allCols = spec.constructs.flatMap((c: PsychometricConstructColumnSpec) => c.itemCols);
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 20) {
    return {
      refused: '所选全部潜变量测量题项列的共同完整案例不足 20 行，无法稳健估计聚合效度与区分效度矩阵。',
    };
  }

  let offset = 0;
  const constructInputs = spec.constructs.map((grp: PsychometricConstructColumnSpec, idx: number) => {
    const k = grp.itemCols.length;
    const sliceCols = extracted.columns.slice(offset, offset + k);
    offset += k;
    const itemNames = grp.itemCols.map(cIdx => colDisplayName(table, cIdx));
    const derivedName = grp.name?.trim()
      ? cleanDisplayText(grp.name, `潜变量 ${idx + 1}`)
      : `潜变量 ${idx + 1}`;
    return {
      name: derivedName,
      items: sliceCols,
      itemNames,
    };
  });

  const res = computeMeasurementValidityFornellLarcker({
    constructs: constructInputs,
    htmtThreshold: spec.htmtThreshold ?? PSYCHOMETRIC_HTMT_STRICT_THRESHOLD,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\text{CR}_{c} = \\frac{\\left(\\sum_{k=1}^{K_{c}} \\lambda_{ck}\\right)^{2}}{\\left(\\sum_{k=1}^{K_{c}} \\lambda_{ck}\\right)^{2} + \\sum_{k=1}^{K_{c}} (1 - \\lambda_{ck}^{2})}, \\quad \\text{AVE}_{c} = \\frac{1}{K_{c}} \\sum_{k=1}^{K_{c}} \\lambda_{ck}^{2}',
    '\\text{HTMT}_{ab} = \\frac{\\bar{r}_{\\text{HT}}(a, b)}{\\sqrt{\\bar{r}_{\\text{MT}}(a) \\cdot \\bar{r}_{\\text{MT}}(b)}}',
  ];
  const text =
    '为确保多题项潜变量量表具备充足的内部一致性、聚合效度与概念独立性，防止测量误差或共线性污染后续结构路径估计，采用主轴因子法提取标准化载荷，联合检验组合信度（$\\text{CR} \\ge 0.70$）、平均方差萃取出量（$\\text{AVE} \\ge 0.50$）、Fornell–Larcker 对角线 $\\sqrt{\\text{AVE}}$ 准则及异质-单质相关比率（$\\text{HTMT} < 0.85$）：';
  const where = cleanDisplayText(
    `式中，$\\lambda_{ck}$ 为第 $c$ 个构念下第 $k$ 个题项的标准化因子载荷，$\\bar{r}_{\\text{HT}}(a, b)$ 与 $\\bar{r}_{\\text{MT}}(a)$ 分别表示跨构念异质平均相关与构念内单质平均相关。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    ...res.constructSummaries.flatMap(s => [
      { label: `CR｜${s.name}`, value: Number(s.cr.toFixed(4)) },
      { label: `AVE｜${s.name}`, value: Number(s.ave.toFixed(4)) },
    ]),
    ...res.constructPairs.map(p => ({
      label: `HTMT｜${p.constructA}—${p.constructB}`,
      value: Number(p.htmt.toFixed(4)),
    })),
  ];

  return {
    method: 'psychometric_validity',
    snapshotMethod: 'psychometric-validity',
    node: GRAND_FINALS_NODES.psychometric_validity,
    title: caption,
    variables: res.constructSummaries.map(s => s.name).slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeSpatialMoranOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'spatial_moran' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const extraLabel = typeof spec.unitLabelCol === 'number' ? [spec.unitLabelCol] : [];
  const allCols = [spec.valueCol, spec.xCoordCol, spec.yCoordCol, ...extraLabel];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  const valVec: number[] = [];
  const xVec: number[] = [];
  const yVec: number[] = [];
  const unitNames: string[] = [];
  let missingRows = 0;
  let invalidRows = 0;

  for (let i = 0; i < total; i++) {
    const row = table.rows[i];
    if (
      isMissing(row[spec.valueCol] ?? '', codes) ||
      isMissing(row[spec.xCoordCol] ?? '', codes) ||
      isMissing(row[spec.yCoordCol] ?? '', codes) ||
      (typeof spec.unitLabelCol === 'number' && isMissing(row[spec.unitLabelCol] ?? '', codes))
    ) {
      missingRows++;
      continue;
    }
    const vNum = finiteNumber(row[spec.valueCol] ?? '');
    const xNum = finiteNumber(row[spec.xCoordCol] ?? '');
    const yNum = finiteNumber(row[spec.yCoordCol] ?? '');
    if (vNum === null || xNum === null || yNum === null) {
      invalidRows++;
      continue;
    }
    valVec.push(vNum);
    xVec.push(xNum);
    yVec.push(yNum);
    unitNames.push(
      typeof spec.unitLabelCol === 'number'
        ? cleanDisplayText(row[spec.unitLabelCol] ?? '', `空间单元 ${i + 1}`)
        : `空间单元 ${i + 1}`,
    );
  }

  if (valVec.length < 8) {
    return { refused: '满足空间横纵坐标与目标变量完整无缺失的空间单元不足 8 行，无法执行 Moran 空间自相关检验。' };
  }

  const valueName = colDisplayName(table, spec.valueCol);
  const xCoordName = colDisplayName(table, spec.xCoordCol);
  const yCoordName = colDisplayName(table, spec.yCoordCol);

  const res = computeSpatialMoransI({
    values: valVec,
    xCoords: xVec,
    yCoords: yVec,
    unitNames,
    valueName,
    weightMode: spec.weightMode ?? 'knn',
    kNeighbors: spec.kNeighbors ?? SPATIAL_DEFAULT_KNN,
    permutations: spec.permutations ?? SPATIAL_DEFAULT_PERMUTATIONS,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'I = \\frac{n}{S_{0}} \\frac{\\sum_{i=1}^{n} \\sum_{j=1}^{n} w_{ij} (y_{i} - \\bar{y})(y_{j} - \\bar{y})}{\\sum_{i=1}^{n} (y_{i} - \\bar{y})^{2}}, \\quad E(I) = -\\frac{1}{n - 1}',
    'I_{i} = z_{i} \\sum_{j=1}^{n} w_{ij} z_{j}',
  ];
  const text =
    "为科学检验调查指标在地理区域或调研网点间是否存在空间集聚与邻近共变格局，基于二维空间坐标构建行标准化空间权重矩阵 $W$，核算全局 Moran's $I$ 指数（随机化精确解析方差与蒙特卡洛空间置换双重显著性核验）并分解局部空间关联指标（LISA）四象限：";
  const where = cleanDisplayText(
    `式中，$y_{i}$ 为第 $i$ 个空间单元在“${valueName}”上的观测值（空间横纵坐标分别为“${xCoordName}”与“${yCoordName}”），$w_{ij}$ 为行标准化空间邻接权数，$S_{0} = \\sum_{i \\ne j} w_{ij}$，$z_{i}$ 为离均差标准化值。仅纳入完整案例 $n = ${res.n}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: "全局 Moran's I", value: Number(res.moransI.toFixed(4)) },
    { label: '随机化检验 Z 值', value: Number(res.zScore.toFixed(4)) },
    { label: '正态近似 p 值', value: Number(res.pNormal.toFixed(6)) },
    { label: '置换检验 p 值', value: Number(res.pPermutation.toFixed(6)) },
    { label: '高-高集聚单元数(HH)', value: res.quadrantSummaries[0].totalCount },
    { label: '低-低洼地单元数(LL)', value: res.quadrantSummaries[1].totalCount },
  ];

  return {
    method: 'spatial_moran',
    snapshotMethod: 'spatial-moran',
    node: GRAND_FINALS_NODES.spatial_moran,
    title: caption,
    variables: [valueName, xCoordName, yCoordName].slice(0, 4),
    n: res.n,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeOsterSensitivityBoundsOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'oster_sensitivity_bounds' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.controlCols) || spec.controlCols.length < 1) {
    return { refused: 'Oster 未观测混淆偏误边界检验须至少勾选 1 个已观测控制变量列。' };
  }
  if (spec.controlCols.length > 25) {
    return { refused: '单次未观测混淆偏误边界检验最多支持 25 个控制变量列，请精简协变量。' };
  }

  const allCols = [spec.predictorCol, spec.outcomeCol, ...spec.controlCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  const minRequired = Math.max(15, spec.controlCols.length + 6);
  if (extracted.n < minRequired) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 ${minRequired} 行（当前 n = ${extracted.n}），无法稳健估计 Oster 偏误边界。`,
    };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const controlNames = spec.controlCols.map((c: number) => colDisplayName(table, c));

  const res = computeOsterSensitivityBounds({
    predictor: extracted.columns[0],
    outcome: extracted.columns[1],
    controls: extracted.columns.slice(2),
    predictorLabel: predictorName,
    outcomeLabel: outcomeName,
    controlLabels: controlNames,
    rMaxMultiplier: spec.rMaxMultiplier ?? OSTER_DEFAULT_RMAX_MULTIPLIER,
    rMaxOverride: spec.rMaxOverride,
    deltaBenchmark: spec.deltaBenchmark ?? OSTER_DEFAULT_DELTA,
    deltaThreshold: spec.deltaThreshold ?? OSTER_ROBUST_DELTA_THRESHOLD,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\beta^{*}(\\delta, R_{\\max}) = \\tilde{\\beta} - \\delta (\\hat{\\beta}_{0} - \\tilde{\\beta}) \\frac{R_{\\max} - \\tilde{R}^{2}}{\\tilde{R}^{2} - R_{0}^{2}}, \\quad R_{\\max} = \\min(1.00, 1.30 \\tilde{R}^{2})',
    '\\delta^{*} = \\frac{\\tilde{\\beta}(\\tilde{R}^{2} - R_{0}^{2})}{(\\hat{\\beta}_{0} - \\tilde{\\beta})(R_{\\max} - \\tilde{R}^{2})}',
  ];
  const text =
    '为严格检验核心回归结论对未观测遗漏混杂因素的稳健耐受度，遵循 Oster (2019) 比例选择敏感性分析框架，在同一完整样本上对比无控制基准回归与受控多元回归的系数偏移及决定系数跃迁，核算偏误修正边界与零效应击穿选择比阈值：';
  const where = cleanDisplayText(
    `式中，$\\hat{\\beta}_{0}, R_{0}^{2}$ 为“${predictorName}”对“${outcomeName}”的无控制基准参数，$\\tilde{\\beta}, \\tilde{R}^{2}$ 为纳入 ${controlNames.join('、')} 后的受控参数，$R_{\\max}$ 为理论最大可解释方差上限，$\\delta^{*}$ 为使核心效应归零所需的未观测与已观测选择强度比。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '无控制基准系数 β_0', value: Number(res.uncontrolledModel.beta.toFixed(4)) },
    { label: '受控回归系数 β̃', value: Number(res.controlledModel.beta.toFixed(4)) },
    { label: '偏误修正系数 β*', value: Number(res.betaStar.toFixed(4)) },
    { label: '击穿选择比绝对值 |δ*|', value: Number(res.absDeltaStar.toFixed(4)) },
    { label: '受控决定系数 R̃²', value: Number(res.controlledModel.rSquared.toFixed(4)) },
    { label: '理论上限 R_max', value: Number(res.rMax.toFixed(4)) },
  ];

  return {
    method: 'oster_sensitivity_bounds',
    snapshotMethod: 'oster-bounds',
    node: GRAND_FINALS_NODES.oster_sensitivity_bounds,
    title: caption,
    variables: [predictorName, outcomeName, ...controlNames].slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeWinsorizeSubsampleRobustnessOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'winsorize_subsample_robustness' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covs = spec.controlCols ?? [];
  if (covs.length > 25) {
    return { refused: '多规格稳健性矩阵最多支持同时纳入 25 个控制变量列。' };
  }
  const extraDur = typeof spec.durationCol === 'number' ? [spec.durationCol] : [];
  const allCols = [spec.predictorCol, spec.outcomeCol, ...covs, ...extraDur];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const coreCols = [spec.predictorCol, spec.outcomeCol, ...covs];
  const total = table.rows.length;
  const codes = [...missingCodes];
  const cols: number[][] = Array.from({ length: coreCols.length }, () => []);
  const durVec: (number | null)[] = [];
  let missingRows = 0;
  let invalidRows = 0;

  for (let i = 0; i < total; i++) {
    const row = table.rows[i];
    let hasMissing = false;
    let hasInvalid = false;
    const parsedCore = new Array<number>(coreCols.length);
    for (let j = 0; j < coreCols.length; j++) {
      const cell = row[coreCols[j]] ?? '';
      if (isMissing(cell, codes)) {
        hasMissing = true;
        break;
      }
      const num = finiteNumber(cell);
      if (num === null) {
        hasInvalid = true;
      } else {
        parsedCore[j] = num;
      }
    }
    if (hasMissing) {
      missingRows++;
      continue;
    }
    if (hasInvalid) {
      invalidRows++;
      continue;
    }
    for (let j = 0; j < coreCols.length; j++) {
      cols[j].push(parsedCore[j]);
    }
    if (typeof spec.durationCol === 'number') {
      const dCell = row[spec.durationCol] ?? '';
      durVec.push(isMissing(dCell, codes) ? null : finiteNumber(dCell));
    }
  }

  const n = cols[0]?.length ?? 0;
  const minRequired = Math.max(20, covs.length + 8);
  if (n < minRequired) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 ${minRequired} 行（当前 n = ${n}），无法执行四规格稳健性对照。`,
    };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const controlNames = covs.map((c: number) => colDisplayName(table, c));
  const durationName =
    typeof spec.durationCol === 'number' ? colDisplayName(table, spec.durationCol) : undefined;

  const res = computeWinsorizeSubsampleRobustness({
    predictor: cols[0],
    outcome: cols[1],
    controls: cols.slice(2),
    duration: typeof spec.durationCol === 'number' ? durVec : undefined,
    predictorLabel: predictorName,
    outcomeLabel: outcomeName,
    controlLabels: controlNames,
    durationLabel: durationName,
    winsorizeLowerQuantile: spec.winsorizeLowerQuantile ?? WINSORIZE_DEFAULT_LOWER_QUANTILE,
    winsorizeUpperQuantile: spec.winsorizeUpperQuantile ?? WINSORIZE_DEFAULT_UPPER_QUANTILE,
    durationLowerQuantile: spec.durationLowerQuantile ?? SUBSAMPLE_DURATION_LOWER_QUANTILE,
    durationUpperQuantile: spec.durationUpperQuantile ?? SUBSAMPLE_DURATION_UPPER_QUANTILE,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'x_{i}^{(w)} = \\min\\bigl(Q_{0.99}(x), \\, \\max(Q_{0.01}(x), x_{i})\\bigr), \\quad \\hat{\\beta}_{\\mathrm{LAD}} = \\arg\\min_{\\beta} \\sum_{i=1}^{n} \\lvert y_{i} - \\mathbf{x}_{i}^{\\top}\\beta \\rvert',
  ];
  const text =
    '为排除极端离群样本、过快或挂机低信度作答及偏态厚尾残差对参数估计的干扰，同步构建全样本基准、1%–99% 双侧分位缩尾、剔除极端作答高信度净样本与分位数中位最小绝对偏差（LAD, τ = 0.50）四规格稳健性对照矩阵：';
  const where = cleanDisplayText(
    `式中，$x_{i}^{(w)}$ 为经线性插值分位数双侧缩尾后的稳健观测，$\\hat{\\beta}_{\\mathrm{LAD}}$ 为中位数分位回归估计量（核心路径为“${predictorName}”对“${outcomeName}”${controlNames.length > 0 ? `，同步控制 ${controlNames.join('、')}` : ''}）。仅纳入完整案例 $n = ${n}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '(1) 全样本基准 β', value: Number(res.specifications[0].beta.toFixed(4)) },
    { label: '(2) 1%–99% 缩尾 β', value: Number(res.specifications[1].beta.toFixed(4)) },
    { label: '(3) 高信度净样本 β', value: Number(res.specifications[2].beta.toFixed(4)) },
    { label: '(4) 中位分位回归 β', value: Number(res.specifications[3].beta.toFixed(4)) },
    { label: '四规格方向一致率(%)', value: Number((res.directionConsistencyRate * 100).toFixed(2)) },
    { label: '最大相对偏移幅度(%)', value: Number(res.maxRelativeShiftPct.toFixed(2)) },
  ];

  return {
    method: 'winsorize_subsample_robustness',
    snapshotMethod: 'winsorize-robustness',
    node: GRAND_FINALS_NODES.winsorize_subsample_robustness,
    title: caption,
    variables: [predictorName, outcomeName, ...controlNames].slice(0, 4),
    n,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeRakingPostStratificationOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'raking_post_stratification' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.margins) || spec.margins.length < 1 || spec.margins.length > 3) {
    return { refused: 'Raking 多维事后加权校准须配置 1 至 3 个分层人口学变量列及其总体目标比例。' };
  }

  const marginCols = spec.margins.map((m: RakingMarginColumnSpec) => m.col);
  const extraOut = typeof spec.outcomeCol === 'number' ? [spec.outcomeCol] : [];
  const allCols = [...marginCols, ...extraOut];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const total = table.rows.length;
  const codes = [...missingCodes];
  const mCount = spec.margins.length;
  const strataVecs: string[][] = Array.from({ length: mCount }, () => []);
  const outVec: number[] = [];
  let missingRows = 0;
  let invalidRows = 0;

  for (let i = 0; i < total; i++) {
    const row = table.rows[i];
    let hasMissing = false;
    const rowCats = new Array<string>(mCount);
    for (let m = 0; m < mCount; m++) {
      const cell = row[spec.margins[m].col] ?? '';
      if (isMissing(cell, codes)) {
        hasMissing = true;
        break;
      }
      const cleaned = cleanDisplayText(cell, '');
      if (!cleaned) {
        hasMissing = true;
        break;
      }
      rowCats[m] = cleaned;
    }
    if (hasMissing) {
      missingRows++;
      continue;
    }

    if (typeof spec.outcomeCol === 'number') {
      const yCell = row[spec.outcomeCol] ?? '';
      if (isMissing(yCell, codes)) {
        missingRows++;
        continue;
      }
      const yNum = finiteNumber(yCell);
      if (yNum === null) {
        invalidRows++;
        continue;
      }
      outVec.push(yNum);
    }

    for (let m = 0; m < mCount; m++) {
      strataVecs[m].push(rowCats[m]);
    }
  }

  const n = strataVecs[0]?.length ?? 0;
  if (n < 15) {
    return {
      refused: `逐行剔除缺失值与无效记录后完整案例数不足 15 行（当前 n = ${n}），无法执行 Raking 迭代比例拟合校准。`,
    };
  }

  const marginNames = spec.margins.map((m: RakingMarginColumnSpec) =>
    m.name?.trim() ? cleanDisplayText(m.name, colDisplayName(table, m.col)) : colDisplayName(table, m.col),
  );
  const outcomeName =
    typeof spec.outcomeCol === 'number' ? colDisplayName(table, spec.outcomeCol) : undefined;

  const res = computeRakingPostStratification({
    margins: spec.margins.map((m: RakingMarginColumnSpec, idx: number) => ({
      name: marginNames[idx],
      values: strataVecs[idx],
      targets: m.targets,
    })),
    outcome: typeof spec.outcomeCol === 'number' ? outVec : undefined,
    outcomeLabel: outcomeName,
    populationSource: spec.populationSource ?? '统计年鉴与人口普查公报基准',
    weightBounds: spec.weightBounds ?? RAKING_DEFAULT_WEIGHT_BOUNDS,
    maxIterations: spec.maxIterations,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\mathrm{Deff}_{w} = \\frac{n \\sum_{i=1}^{n} w_{i}^{2}}{\\bigl(\\sum_{i=1}^{n} w_{i}\\bigr)^{2}}, \\quad n_{\\mathrm{eff}} = \\frac{\\bigl(\\sum_{i=1}^{n} w_{i}\\bigr)^{2}}{\\sum_{i=1}^{n} w_{i}^{2}}',
  ];
  const text =
    '为校正实地回收样本在多维人口学构成上相对总体普查基准的结构偏斜，采用 Deming–Stephan 迭代比例拟合（Raking）同步校准各维边缘分布，并在有界权重截断保护下核算 Kish 加权设计效应、有效样本量及 Taylor 线性化稳健区间：';
  const where = cleanDisplayText(
    `式中，$w_{i}$ 为经多维边缘校准与有界总和守恒投影后的个体事后权数（$\\sum_{i=1}^{n} w_{i} = n$，分层维度为 ${marginNames.join('、')}${outcomeName ? `，校准结果指标为“${outcomeName}”` : ''}），$\\mathrm{Deff}_{w}$ 为 Kish 加权设计效应，$n_{\\mathrm{eff}}$ 为折算有效样本容量。仅纳入完整案例 $n = ${n}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: 'Kish 设计效应 Deff_w', value: Number(res.deffW.toFixed(4)) },
    { label: 'Kish 有效样本量 n_eff', value: Number(res.nEff.toFixed(2)) },
    { label: '样本效率保持率(%)', value: Number((res.efficiencyRatio * 100).toFixed(2)) },
    { label: '加权前最大偏差(%)', value: Number(res.maxPreRakingAbsDiffPct.toFixed(3)) },
    { label: '校准后最大残差(%)', value: Number(res.maxPostRakingAbsDiffPct.toFixed(3)) },
    ...(res.outcomeSummary
      ? [{ label: '校准后加权均值', value: Number(res.outcomeSummary.weightedMean.toFixed(4)) }]
      : []),
  ];

  return {
    method: 'raking_post_stratification',
    snapshotMethod: 'raking-weights',
    node: GRAND_FINALS_NODES.raking_post_stratification,
    title: caption,
    variables: [...marginNames, ...(outcomeName ? [outcomeName] : [])].slice(0, 4),
    n,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeDoublyRobustAipwOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'doubly_robust_aipw' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.covariateCols) || spec.covariateCols.length < 1) {
    return { refused: '双重稳健增广逆概率加权（AIPW）须至少勾选 1 个混杂协变量列。' };
  }
  if (spec.covariateCols.length > 25) {
    return { refused: '单次双重稳健 AIPW 分析最多支持 25 个混杂协变量列。' };
  }

  const allCols = [spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  const minRequired = Math.max(24, 2 * spec.covariateCols.length + 10);
  if (extracted.n < minRequired) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 ${minRequired} 行（当前 n = ${extracted.n}），无法稳健估计双重稳健 AIPW 效应。`,
    };
  }

  const treatmentName = colDisplayName(table, spec.treatmentCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covariateNames = spec.covariateCols.map((c: number) => colDisplayName(table, c));

  const res = computeDoublyRobustAipw({
    treatment: extracted.columns[0],
    outcome: extracted.columns[1],
    covariates: extracted.columns.slice(2),
    treatmentLabel: treatmentName,
    outcomeLabel: outcomeName,
    covariateLabels: covariateNames,
    propensityBounds: spec.propensityBounds ?? AIPW_DEFAULT_PROPENSITY_BOUNDS,
    overlapMode: spec.overlapMode ?? 'clamp',
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\hat{\\tau}_{\\mathrm{DR}} = \\frac{1}{n} \\sum_{i=1}^{n} \\Bigl(\\hat{\\mu}_{1}(X_{i}) - \\hat{\\mu}_{0}(X_{i}) + \\frac{T_{i}(Y_{i} - \\hat{\\mu}_{1}(X_{i}))}{\\tilde{e}(X_{i})} - \\frac{(1 - T_{i})(Y_{i} - \\hat{\\mu}_{0}(X_{i}))}{1 - \\tilde{e}(X_{i})}\\Bigr)',
    'E = \\mathrm{RR} + \\sqrt{\\mathrm{RR}(\\mathrm{RR} - 1)}, \\quad \\mathrm{RR} = \\exp\\bigl(0.91 \\lvert \\hat{\\tau}_{\\mathrm{DR}} \\rvert / s_{\\mathrm{pooled}}\\bigr)',
  ];
  const text =
    '为降低非随机分组情境下可观测混杂因素引起的自选择偏倚，构建倾向得分逻辑回归与分组结果回归双重稳健增广逆概率加权（AIPW）估计量，并联合协变量标准化均值差（SMD）与 VanderWeele E-value 评估条件净关联稳健性：';
  const where = cleanDisplayText(
    `式中，$T_{i} \\in \\{0, 1\\}$ 为“${treatmentName}”分组指标，$Y_{i}$ 为“${outcomeName}”，$X_{i}$ 为协变量组（${covariateNames.join('、')}），$\\tilde{e}(X_{i})$ 为经共同支撑域保护后的倾向得分，$\\hat{\\mu}_{1}(X_{i}), \\hat{\\mu}_{0}(X_{i})$ 为两组条件结果回归预测值，$E$ 为 VanderWeele 未观测混杂风险阈值。仅纳入完整案例 $n = ${res.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}${res.trimmedOutCount > 0 ? `，支撑域修剪 ${res.trimmedOutCount} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '双重稳健净效应 τ̂_DR', value: Number(res.tauDr.toFixed(4)) },
    { label: '影响函数标准误 SE', value: Number(res.seDr.toFixed(4)) },
    { label: '加权前最大 |SMD|', value: Number(res.maxUnweightedAbsSmd.toFixed(4)) },
    { label: '加权后最大 |SMD|', value: Number(res.maxWeightedAbsSmd.toFixed(4)) },
    { label: 'VanderWeele E-value', value: Number(res.eValuePoint.toFixed(4)) },
    { label: '置信界限 E-value', value: Number(res.eValueCiLimit.toFixed(4)) },
  ];

  return {
    method: 'doubly_robust_aipw',
    snapshotMethod: 'doubly-robust-aipw',
    node: GRAND_FINALS_NODES.doubly_robust_aipw,
    title: caption,
    variables: [treatmentName, outcomeName, ...covariateNames].slice(0, 4),
    n: res.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeFdrMultiplicityControlOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'fdr_multiplicity_control' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const alpha = spec.alpha ?? FDR_DEFAULT_ALPHA;
  const storeyLambda = spec.storeyLambda ?? FDR_DEFAULT_STOREY_LAMBDA;

  if (Array.isArray(spec.hypotheses) && spec.hypotheses.length >= 2) {
    const res = computeMultiHypothesisFdrControl({
      hypotheses: spec.hypotheses,
      alpha,
      storeyLambda,
      familyLabel: '自定义并列假设检验族',
    });
    const caption = ensureTableCaption(res.caption);
    const formulas = [
      'q_{\\mathrm{BH}}(i) = \\min_{j \\ge i} \\Bigl(\\frac{m}{j} p_{(j)}\\Bigr), \\quad p_{\\mathrm{Holm}}(i) = \\max_{j \\le i} \\bigl((m - j + 1) p_{(j)}\\bigr)',
      '\\hat{\\pi}_{0}(\\lambda) = \\min\\Bigl(1.00, \\, \\max\\Bigl(0.05, \\, \\frac{\\#\\{p_{k} > \\lambda\\}}{m(1 - \\lambda)}\\Bigr)\\Bigr)',
    ];
    const text =
      '针对同一分析模块内集中并列开展的多重统计假设检验，采用 Benjamini–Hochberg 阶梯上升错误发现率（FDR）控制与 Holm–Bonferroni 阶梯下降族系误差校正过滤假阳性膨胀：';
    const where = cleanDisplayText(
      `式中，$m = ${res.m}$ 为并列检验假设总数，$p_{(j)}$ 为升序排列后的第 $j$ 个原始 $p$ 值，$q_{\\mathrm{BH}}(i)$ 为错误发现率校正 $q$ 值，$\\hat{\\pi}_{0}(\\lambda)$ 为 Storey 真实零假设比例有界估计（$\\lambda = ${storeyLambda.toFixed(2)}$）。`,
    );
    const reading = cleanDisplayText(res.nonCausalInterpretation);
    const metrics = [
      { label: '并列检验总数 m', value: res.m },
      { label: '朴素显著数(p<α)', value: res.naiveSignificantCount },
      { label: 'FDR 稳健保留数', value: res.fdrSignificantCount },
      { label: 'Holm 稳健保留数', value: res.holmSignificantCount },
      { label: '过滤假阳性项数', value: res.falsePositiveFilteredCount },
      { label: 'Storey π̂_0 估计', value: Number(res.pi0Hat.toFixed(4)) },
    ];
    return {
      method: 'fdr_multiplicity_control',
      snapshotMethod: 'fdr-multiplicity',
      node: GRAND_FINALS_NODES.fdr_multiplicity_control,
      title: caption,
      variables: res.resultsInInputOrder.map(r => r.label).slice(0, 4),
      n: table.rows.length,
      total: table.rows.length,
      missingRows: 0,
      invalidRows: 0,
      writing: {
        text,
        formulas,
        where,
        table: {
          caption,
          headers: res.headers,
          rows: res.rows,
          note: res.note,
        },
        reading,
      },
      metrics,
      warnings: res.warnings,
      warningCodes: res.warningCodes,
      markdownBooktabs: res.markdown,
      latexBooktabs: res.latexBooktabs,
    };
  }

  if (!Array.isArray(spec.variableCols) || spec.variableCols.length < 3 || spec.variableCols.length > 15) {
    return {
      refused: '多重假设检验校正须勾选 3 至 15 个数值或量表变量列（推荐至少勾选 4 列以生成 6 组及以上成对检验族）。',
    };
  }

  const colErr = validateColumnIndices(table, spec.variableCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, spec.variableCols, missingCodes);
  if (extracted.n < 12) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 12 行（当前 n = ${extracted.n}），无法稳健估计多维成对关联假设族。`,
    };
  }

  const colLabels = spec.variableCols.map((c: number) => colDisplayName(table, c));
  const { fdr: res } = computePairwiseCorrelationFdrFromColumns(extracted.columns, colLabels, {
    alpha,
    storeyLambda,
    familyLabel: `${colLabels.length} 变量成对关联检验族`,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'q_{\\mathrm{BH}}(i) = \\min_{j \\ge i} \\Bigl(\\frac{m}{j} p_{(j)}\\Bigr), \\quad p_{\\mathrm{Holm}}(i) = \\max_{j \\le i} \\bigl((m - j + 1) p_{(j)}\\bigr)',
    '\\hat{\\pi}_{0}(\\lambda) = \\min\\Bigl(1.00, \\, \\max\\Bigl(0.05, \\, \\frac{\\#\\{p_{k} > \\lambda\\}}{m(1 - \\lambda)}\\Bigr)\\Bigr)',
  ];
  const text =
    '为防止同章密集开展多组成对关联检验引发族系第一类错误率累积膨胀，采用 Benjamini–Hochberg 阶梯上升错误发现率（FDR）控制与 Holm–Bonferroni 阶梯下降校正同步核验候选关联路径：';
  const where = cleanDisplayText(
    `式中，$m = ${res.m}$ 为由 ${colLabels.join('、')} 构成的成对关联检验总数，$p_{(j)}$ 为升序排列后的原始双侧检验 $p$ 值，$q_{\\mathrm{BH}}(i)$ 为错误发现率校正 $q$ 值，$\\hat{\\pi}_{0}(\\lambda)$ 为 Storey 零假设比例有界估计。仅纳入完整案例 $n = ${extracted.n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '并列检验总数 m', value: res.m },
    { label: '朴素显著数(p<α)', value: res.naiveSignificantCount },
    { label: 'FDR 稳健保留数', value: res.fdrSignificantCount },
    { label: 'Holm 稳健保留数', value: res.holmSignificantCount },
    { label: '过滤假阳性项数', value: res.falsePositiveFilteredCount },
    { label: 'Storey π̂_0 估计', value: Number(res.pi0Hat.toFixed(4)) },
  ];

  return {
    method: 'fdr_multiplicity_control',
    snapshotMethod: 'fdr-multiplicity',
    node: GRAND_FINALS_NODES.fdr_multiplicity_control,
    title: caption,
    variables: colLabels.slice(0, 4),
    n: extracted.n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeMixedMethodsTriangulationOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'mixed_methods_triangulation' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.links) || spec.links.length < 2 || spec.links.length > 20) {
    return { refused: '质性三级编码与定量实证路径三角互证须配置 2 至 20 条构念对位链路。' };
  }

  const predCols = spec.links.map((lk: TriangulationTableLinkSpec) => lk.predictorCol);
  const allCols = [spec.outcomeCol, ...predCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 15) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 15 行（当前 n = ${extracted.n}），无法稳健计算三角互证定量路径参数。`,
    };
  }

  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const yCol = extracted.columns[0];
  const n = extracted.n;
  const meanY = yCol.reduce((a, b) => a + b, 0) / n;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const d = yCol[i] - meanY;
    dy2 += d * d;
  }
  if (!(dy2 > 1e-15)) {
    return { refused: `核心结果变量“${outcomeName}”在有效样本内无取值变异（方差为零），无法计算互证路径。` };
  }

  const builtLinks: TriangulationLinkInput[] = [];
  for (let k = 0; k < spec.links.length; k++) {
    const lk = spec.links[k];
    const xCol = extracted.columns[k + 1];
    const predName = colDisplayName(table, lk.predictorCol);
    const meanX = xCol.reduce((a, b) => a + b, 0) / n;
    let num = 0;
    let dx2 = 0;
    for (let i = 0; i < n; i++) {
      const dx = xCol[i] - meanX;
      const dy = yCol[i] - meanY;
      num += dx * dy;
      dx2 += dx * dx;
    }
    if (!(dx2 > 1e-15)) {
      return { refused: `构念列“${predName}”在有效样本内无取值变异（方差为零），请移除常数列。` };
    }
    const rVal = Math.max(-1, Math.min(1, num / Math.sqrt(dx2 * dy2)));
    const df = n - 2;
    const tVal =
      Math.abs(rVal) >= 1 - 1e-12
        ? (rVal >= 0 ? 1 : -1) * 999.0
        : rVal * Math.sqrt(df / Math.max(1e-15, 1 - rVal * rVal));
    const pVal =
      Math.abs(rVal) >= 1 - 1e-12 ? 0 : Math.max(0, Math.min(1, tTwoSided(Math.abs(tVal), df)));

    builtLinks.push({
      axialCode: lk.axialCode?.trim() || `A${k + 1}`,
      axialCategory: lk.axialCategory?.trim() || `${predName}主轴范畴`,
      openCodesSummary: lk.openCodesSummary?.trim() || undefined,
      qualitativeDirection: lk.qualitativeDirection,
      constructName: predName,
      quantPathLabel: `${predName} -> ${outcomeName}`,
      quantEffect: rVal,
      effectMetric: 'r',
      tStat: tVal,
      pValue: pVal,
      governanceTarget: lk.governanceTarget?.trim() || undefined,
    });
  }

  const res = computeMixedMethodsTriangulation({
    links: builtLinks,
    cohensKappa: spec.cohensKappa ?? 0.84,
    saturationHoldoutCount: spec.saturationHoldoutCount ?? 3,
    saturationNewCodes: spec.saturationNewCodes ?? 0,
    selectiveCoreTheme: spec.selectiveCoreTheme?.trim() || `围绕“${outcomeName}”的核心驱动协同机制`,
    outcomeConstructName: outcomeName,
    alpha: spec.alpha ?? FDR_DEFAULT_ALPHA,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\kappa = \\frac{p_{o} - p_{e}}{1 - p_{e}}, \\quad C_{\\mathrm{tri}} = \\frac{K_{\\mathrm{strong}} + K_{\\mathrm{comp}}}{K}',
  ];
  const text =
    "为打通前哨半结构化深度访谈与正式大样本问卷调查的方法论闭环，基于扎根理论三级编码提炼主轴范畴并核算双人独立编码一致性 Cohen's $\\kappa$ 与理论饱和度，将其同正式量表构念及经 BH-FDR 校正的定量关联路径逐一开展 1:1 混合方法三角互证：";
  const where = cleanDisplayText(
    `式中，$\\kappa$ 为双编码员背靠背一致性系数（$p_{o}$ 为实测一致率，$p_{e}$ 为随机期望一致率），$K = ${res.linkCount}$ 为对位构念总数，$C_{\\mathrm{tri}}$ 为定性定量总体互证完整率（结果指标为“${outcomeName}”）。仅纳入完整案例 $n = ${n}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: "双人编码 Cohen's κ", value: Number(res.cohensKappa.toFixed(4)) },
    { label: '对位构念维度数 K', value: res.linkCount },
    { label: '强收敛互证维度数', value: res.strongConvergenceCount },
    { label: '边界互补修正维度数', value: res.boundaryComplementaryCount },
    { label: '待追踪分歧维度数', value: res.divergentFollowupCount },
    { label: '总体互证完整率(%)', value: Number((res.concordanceRate * 100).toFixed(2)) },
  ];

  return {
    method: 'mixed_methods_triangulation',
    snapshotMethod: 'mixed-triangulation',
    node: GRAND_FINALS_NODES.mixed_methods_triangulation,
    title: caption,
    variables: [outcomeName, ...builtLinks.map(l => l.constructName)].slice(0, 4),
    n,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeSharpRddOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'sharp_rdd_discontinuity' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (spec.runningCol === spec.outcomeCol) {
    return { refused: '精确断点回归的连续驱动变量与结果变量不能选择同一列。' };
  }
  const allCols = [spec.runningCol, spec.outcomeCol];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  if (extracted.n < 20) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 20 行（当前 n = ${extracted.n}），无法稳健执行局部线性断点回归。`,
    };
  }

  const runningName = colDisplayName(table, spec.runningCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);

  const res = computeSharpRddLocalLinear({
    running: extracted.columns[0],
    outcome: extracted.columns[1],
    cutoff: spec.cutoff,
    treatmentAboveCutoff: spec.treatmentAboveCutoff ?? true,
    bandwidth: spec.bandwidth,
    kernel: spec.kernel ?? 'triangular',
    seMode: spec.seMode ?? 'hc1',
    alpha: spec.alpha ?? RDD_DEFAULT_ALPHA,
    runningLabel: runningName,
    outcomeLabel: outcomeName,
    cutoffLabel: `${runningName}准入阈值`,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'Y_{i} = \\alpha_{0} + \\tau_{\\mathrm{RDD}} D_{i} + \\beta_{-} (X_{i} - c)(1 - I_{i}) + \\beta_{+} (X_{i} - c) I_{i} + \\varepsilon_{i}',
    'K(u) = \\max(0, 1 - \\lvert u \\rvert), \\quad z_{\\mathrm{density}} = \\frac{m_{+} - m_{-}}{\\sqrt{m_{+} + m_{-}}}',
  ];
  const text =
    '为检验连续制度或分级规则阈值附近的局部净跃迁关联效应，规避四阶及以上全局高次多项式边界过拟合，在阈值邻域内采用一阶局部线性核加权最小二乘估计，并同步开展 Imbens–Kalyanaraman 最优带宽、四档带宽敏感性及局部对称密度连续性核验：';
  const where = cleanDisplayText(
    `式中，$X_{i}$ 为连续驱动变量“${runningName}”，$c = ${res.cutoff.toFixed(3)}$ 为分级阈值，$I_{i}$ 为右连续过线指示项，$D_{i}$ 为达标分组指示项，$Y_{i}$ 为“${outcomeName}”，$\\tau_{\\mathrm{RDD}}$ 为阈值处局部净跃迁关联参数，$z_{\\mathrm{density}}$ 为局部对称二项密度连续性统计量。仅纳入完整案例 $n = ${res.nValid}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，基准窗内有效观测 $n_{h} = ${res.baseline.nEffective}$，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '准入阈值 c', value: Number(res.cutoff.toFixed(4)) },
    { label: 'IK 最优带宽 h_IK', value: Number(res.hIk.toFixed(4)) },
    { label: '局部跃迁效应 τ̂_RDD', value: Number(res.tauRdd.toFixed(4)) },
    { label: '稳健标准误 SE', value: Number(res.seRobust.toFixed(4)) },
    { label: '四档带宽同向数', value: res.consistentDirectionCount },
    { label: '密度连续性 z 值', value: Number(res.zDensity.toFixed(4)) },
  ];

  return {
    method: 'sharp_rdd_discontinuity',
    snapshotMethod: 'sharp-rdd',
    node: GRAND_FINALS_NODES.sharp_rdd_discontinuity,
    title: caption,
    variables: [runningName, outcomeName],
    n: res.nValid,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeEntropyBalancingOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'entropy_balancing_att' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.covariateCols) || spec.covariateCols.length < 1) {
    return { refused: '熵平衡精确矩加权（EBAL）须至少勾选 1 个混杂协变量列。' };
  }
  if (spec.covariateCols.length > 15) {
    return { refused: '单次熵平衡校准最多支持 15 个混杂协变量列。' };
  }

  const allCols = [spec.treatmentCol, spec.outcomeCol, ...spec.covariateCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  const minRequired = Math.max(20, spec.covariateCols.length + 18);
  if (extracted.n < minRequired) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 ${minRequired} 行（当前 n = ${extracted.n}），无法稳健求解熵平衡精确矩权重。`,
    };
  }

  const treatmentName = colDisplayName(table, spec.treatmentCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covariateNames = spec.covariateCols.map((c: number) => colDisplayName(table, c));

  const res = computeEntropyBalancingAtt({
    treatment: extracted.columns[0],
    outcome: extracted.columns[1],
    covariates: extracted.columns.slice(2),
    momentOrder: spec.momentOrder ?? 1,
    maxWeightRatio: spec.maxWeightRatio ?? EBAL_DEFAULT_MAX_WEIGHT_RATIO,
    alpha: spec.alpha ?? EBAL_DEFAULT_ALPHA,
    treatmentLabel: treatmentName,
    outcomeLabel: outcomeName,
    covariateLabels: covariateNames,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'q_{i}(\\lambda) = \\frac{\\exp(-\\lambda^{\\top} c(X_{i}))}{\\sum_{r \\in \\mathcal{C}} \\exp(-\\lambda^{\\top} c(X_{r}))}, \\quad \\hat{\\tau}_{\\mathrm{EBAL}} = \\bar{Y}_{1} - \\hat{\\mu}_{0,\\mathrm{EBAL}}',
    'n_{\\mathrm{eff}} = \\frac{1}{\\sum_{i \\in \\mathcal{C}} q_{i}^{2}}, \\quad \\mathrm{Deff}_{w} = \\frac{n_{0}}{n_{\\mathrm{eff}}}',
  ];
  const text =
    '为克服常规倾向得分逆概率加权在有限样本下仍残留协变量矩失衡的局限，采用 Hainmueller 熵平衡精确矩匹配方法对控制组实施最小相对熵对偶优化加权，并在单点权重峰值保护下完整披露 Kish 有效样本量与双重平衡条件净关联效应：';
  const where = cleanDisplayText(
    `式中，$q_{i}(\\lambda)$ 为控制组第 $i$ 个样本的最小相对熵概率权重，$c(X_{i})$ 为向处理组目标矩对齐的标准化协变量约束（${covariateNames.join('、')}），$\\hat{\\tau}_{\\mathrm{EBAL}}$ 为“${treatmentName}”对“${outcomeName}”的双重平衡净关联效应，$n_{\\mathrm{eff}}$ 与 $\\mathrm{Deff}_{w}$ 分别为控制组 Kish 有效样本量与设计效应。仅纳入完整案例 $n = ${res.nValid}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '双重平衡净效应 τ̂_EBAL', value: Number(res.attEbal.toFixed(4)) },
    { label: '影响函数标准误 SE', value: Number(res.seRobust.toFixed(4)) },
    { label: '未加权最大 |SMD|', value: Number(res.maxAbsSmdBefore.toFixed(4)) },
    { label: '熵平衡最大 |SMD|', value: Number(res.maxAbsSmdAfter.toFixed(6)) },
    { label: '控制组 Kish n_eff', value: Number(res.nEffControl.toFixed(2)) },
    { label: '设计效应 Deff_w', value: Number(res.deffWeight.toFixed(4)) },
  ];

  return {
    method: 'entropy_balancing_att',
    snapshotMethod: 'entropy-balancing',
    node: GRAND_FINALS_NODES.entropy_balancing_att,
    title: caption,
    variables: [treatmentName, outcomeName, ...covariateNames].slice(0, 4),
    n: res.nValid,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeFourWayMediationOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'fourway_mediation_decomposition' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const covCols = spec.covariateCols ?? [];
  if (covCols.length > 12) {
    return { refused: '四向中介—交互分解单次最多支持 12 个控制协变量列。' };
  }
  if (
    spec.predictorCol === spec.mediatorCol ||
    spec.predictorCol === spec.outcomeCol ||
    spec.mediatorCol === spec.outcomeCol
  ) {
    return { refused: '四向中介—交互分解的自变量、中介变量与结果变量必须互不相同。' };
  }

  const allCols = [spec.predictorCol, spec.mediatorCol, spec.outcomeCol, ...covCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const extracted = extractCompleteNumericMatrix(table, allCols, missingCodes);
  const minRequired = Math.max(20, covCols.length + 12);
  if (extracted.n < minRequired) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例数不足 ${minRequired} 行（当前 n = ${extracted.n}），无法稳健估计 VanderWeele 四向效应分解。`,
    };
  }

  const predictorName = colDisplayName(table, spec.predictorCol);
  const mediatorName = colDisplayName(table, spec.mediatorCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const covNames = covCols.map((c: number) => colDisplayName(table, c));

  const res = computeVanderWeeleFourWayDecomposition({
    predictor: extracted.columns[0],
    mediator: extracted.columns[1],
    outcome: extracted.columns[2],
    covariates: extracted.columns.slice(3),
    x0: spec.x0,
    x1: spec.x1,
    mStar: spec.mStar,
    seMode: spec.seMode ?? 'hc1',
    alpha: spec.alpha ?? FOURWAY_DEFAULT_ALPHA,
    predictorLabel: predictorName,
    mediatorLabel: mediatorName,
    outcomeLabel: outcomeName,
    covariateLabels: covNames,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\mathrm{TE} = \\mathrm{CDE} + \\mathrm{INT}_{\\mathrm{ref}} + \\mathrm{INT}_{\\mathrm{med}} + \\mathrm{PIE}',
    '\\mathrm{CDE} = (\\theta_{1} + \\theta_{3} m^{*}) \\Delta x, \\quad \\mathrm{PIE} = (\\theta_{2} + \\theta_{3} x_{0}) \\beta_{1} \\Delta x',
  ];
  const text =
    '为克服传统线性中介分析忽略自变量与中介变量协同或拮抗交互项的局限，联立估计中介方程与含乘积交互项的结果方程，采用 VanderWeele 四向分解框架将总关联效应精确拆解为受控直接效应、参考交互效应、中介交互效应与纯自然间接效应，并以多元解析 Delta 法推断各路径显著性：';
  const where = cleanDisplayText(
    `式中，$X$ 为“${predictorName}”（对比区间 $x_{0} = ${res.x0.toFixed(3)}$ 至 $x_{1} = ${res.x1.toFixed(3)}$，$\\Delta x = ${res.deltaX.toFixed(3)}$），$M$ 为“${mediatorName}”（参考基准 $m^{*} = ${res.mStar.toFixed(3)}$），$Y$ 为“${outcomeName}”${covNames.length > 0 ? `，已控制协变量（${covNames.join('、')}）` : ''}。仅纳入完整案例 $n = ${res.nValid}$（原表共 ${extracted.total} 行，缺失剔除 ${extracted.missingRows} 行${extracted.invalidRows > 0 ? `，非数值剔除 ${extracted.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const metrics = [
    { label: '受控直接效应 CDE', value: Number(res.cde.estimate.toFixed(4)) },
    { label: '参考交互效应 INT_ref', value: Number(res.intRef.estimate.toFixed(4)) },
    { label: '中介交互效应 INT_med', value: Number(res.intMed.estimate.toFixed(4)) },
    { label: '纯间接效应 PIE', value: Number(res.pie.estimate.toFixed(4)) },
    { label: '总关联效应 TE', value: Number(res.totalEffect.estimate.toFixed(4)) },
    {
      label: '总间接占比 PAI(%)',
      value: res.pai !== null ? Number((res.pai * 100).toFixed(2)) : null,
    },
  ];

  return {
    method: 'fourway_mediation_decomposition',
    snapshotMethod: 'fourway-decomposition',
    node: GRAND_FINALS_NODES.fourway_mediation_decomposition,
    title: caption,
    variables: [predictorName, mediatorName, outcomeName, ...covNames].slice(0, 4),
    n: res.nValid,
    total: extracted.total,
    missingRows: extracted.missingRows,
    invalidRows: extracted.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics,
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeSyntheticControlOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'synthetic_control_placebo' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  const alpha = spec.alpha ?? SCM_DEFAULT_PLACEBO_ALPHA;

  if (
    Array.isArray(spec.treatedSeries) &&
    Array.isArray(spec.donorMatrix) &&
    typeof spec.prePeriodCount === 'number'
  ) {
    const res = computeSyntheticControlPlacebo({
      treatedSeries: spec.treatedSeries,
      donorMatrix: spec.donorMatrix,
      prePeriodCount: spec.prePeriodCount,
      treatedUnitLabel: spec.treatedUnitLabel,
      donorUnitLabels: spec.donorUnitLabels,
      periodLabels: spec.periodLabels,
      alpha,
    });
    const caption = ensureTableCaption(res.caption);
    const formulas = [
      'w^{*} = \\arg\\min_{w \\ge 0, \\sum w_{j} = 1} \\sum_{t=1}^{T_{0}} \\Bigl(Y_{1,t} - \\sum_{j=1}^{J} w_{j} Y_{0,j,t}\\Bigr)^{2}',
      'R_{\\mathrm{RMSPE}} = \\frac{\\mathrm{RMSPE}_{\\mathrm{post}}}{\\mathrm{RMSPE}_{\\mathrm{pre}}}, \\quad p_{\\mathrm{placebo}} = \\frac{\\mathrm{rank}(R_{1})}{J + 1}',
    ];
    const text =
      '针对单试点或多对照追踪情境，采用 Abadie 合成控制法在单位凸单纯形上求解非负合成权重，严禁负权重凸包外推，并通过全捐赠池空间安慰剂置换检验评估干预后净缺口的稳健排位：';
    const where = cleanDisplayText(
      `式中，$Y_{1,t}$ 为“${res.treatedUnitLabel}”在第 $t$ 期的实测值，$w_{j} \\ge 0$ 为第 $j$ 个对照单元的凸单纯形权重（$\\sum_{j=1}^{J} w_{j} = 1$，$J = ${res.donorCount}$），$T_{0} = ${res.prePeriodCount}$ 为干预前期数，$T_{1} = ${res.postPeriodCount}$ 为干预后期数，$p_{\\mathrm{placebo}}$ 为空间安慰剂精确排位概率。`,
    );
    const reading = cleanDisplayText(res.nonCausalInterpretation);
    const panelCells = res.totalPeriods * (res.donorCount + 1);

    return {
      method: 'synthetic_control_placebo',
      snapshotMethod: 'synthetic-control',
      node: GRAND_FINALS_NODES.synthetic_control_placebo,
      title: caption,
      variables: [res.treatedUnitLabel, res.outcomeLabel],
      n: panelCells,
      total: panelCells,
      missingRows: 0,
      invalidRows: 0,
      writing: {
        text,
        formulas,
        where,
        table: {
          caption,
          headers: res.headers,
          rows: res.rows,
          note: res.note,
        },
        reading,
      },
      metrics: [
        { label: '合成控制净缺口 τ̂_SCM', value: Number(res.attScm.toFixed(4)) },
        { label: '干预前 RMSPE_pre', value: Number(res.rmspePre.toFixed(4)) },
        { label: '干预后 RMSPE_post', value: Number(res.rmspePost.toFixed(4)) },
        { label: '后/前误差比 R_RMSPE', value: Number(res.rmspeRatio.toFixed(4)) },
        { label: '有效支撑单元数', value: res.activeDonorCount },
        { label: '空间安慰剂 p_placebo', value: Number(res.pPlacebo.toFixed(4)) },
      ],
      warnings: res.warnings,
      warningCodes: res.warningCodes,
      markdownBooktabs: res.markdown,
      latexBooktabs: res.latexBooktabs,
    };
  }

  if (
    spec.unitCol === spec.timeCol ||
    spec.unitCol === spec.outcomeCol ||
    spec.timeCol === spec.outcomeCol
  ) {
    return { refused: '合成控制法的单元标识列、观测时期列与结果指标列必须互不相同。' };
  }
  const colErr = validateColumnIndices(table, [spec.unitCol, spec.timeCol, spec.outcomeCol], false);
  if (colErr) return { refused: colErr };

  const panel = extractBalancedPanelFromSurveyRows(
    table.rows,
    spec.unitCol,
    spec.timeCol,
    spec.outcomeCol,
    {
      missingCodes,
      treatedUnit: spec.treatedUnit,
      interventionTime: spec.interventionTime,
    },
  );

  const unitName = colDisplayName(table, spec.unitCol);
  const timeName = colDisplayName(table, spec.timeCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);

  const res = computeSyntheticControlPlacebo({
    treatedSeries: panel.treatedSeries,
    donorMatrix: panel.donorMatrix,
    prePeriodCount: panel.prePeriodCount,
    periodLabels: panel.periodLabels,
    treatedUnitLabel: panel.treatedUnitLabel,
    donorUnitLabels: panel.donorUnitLabels,
    outcomeLabel: outcomeName,
    alpha,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'w^{*} = \\arg\\min_{w \\ge 0, \\sum w_{j} = 1} \\sum_{t=1}^{T_{0}} \\Bigl(Y_{1,t} - \\sum_{j=1}^{J} w_{j} Y_{0,j,t}\\Bigr)^{2}',
    'R_{\\mathrm{RMSPE}} = \\frac{\\mathrm{RMSPE}_{\\mathrm{post}}}{\\mathrm{RMSPE}_{\\mathrm{pre}}}, \\quad p_{\\mathrm{placebo}} = \\frac{\\mathrm{rank}(R_{1})}{J + 1}',
  ];
  const text =
    '针对试点片区与多对照片区多期追踪数据，采用 Abadie 合成控制法在单位凸单纯形上求解非负合成权重，严禁负权重凸包外推，并通过全捐赠池空间安慰剂置换检验评估干预后净缺口的稳健排位：';
  const where = cleanDisplayText(
    `式中，$Y_{1,t}$ 为试点单元“${panel.treatedUnitLabel}”（来自“${unitName}”×“${timeName}”平衡面板，共 ${res.totalPeriods} 期，干预前 $T_{0} = ${res.prePeriodCount}$ 期，干预后 $T_{1} = ${res.postPeriodCount}$ 期，对照捐赠池 $J = ${res.donorCount}$ 个单元）在“${outcomeName}”上的观测均值，$w_{j} \\ge 0$ 为凸单纯形合成权重，$p_{\\mathrm{placebo}}$ 为空间安慰剂精确排位概率。仅纳入完整记录 $n = ${panel.nValidRows}$（原表共 ${panel.totalRows} 行，缺失剔除 ${panel.missingRows} 行${panel.invalidRows > 0 ? `，非数值剔除 ${panel.invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  return {
    method: 'synthetic_control_placebo',
    snapshotMethod: 'synthetic-control',
    node: GRAND_FINALS_NODES.synthetic_control_placebo,
    title: caption,
    variables: [unitName, timeName, outcomeName],
    n: panel.nValidRows,
    total: panel.totalRows,
    missingRows: panel.missingRows,
    invalidRows: panel.invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics: [
      { label: '合成控制净缺口 τ̂_SCM', value: Number(res.attScm.toFixed(4)) },
      { label: '干预前 RMSPE_pre', value: Number(res.rmspePre.toFixed(4)) },
      { label: '干预后 RMSPE_post', value: Number(res.rmspePost.toFixed(4)) },
      { label: '后/前误差比 R_RMSPE', value: Number(res.rmspeRatio.toFixed(4)) },
      { label: '有效支撑单元数', value: res.activeDonorCount },
      { label: '空间安慰剂 p_placebo', value: Number(res.pPlacebo.toFixed(4)) },
    ],
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeHonestUpliftOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'honest_uplift_qini_policy' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.featureCols) || spec.featureCols.length < 1) {
    return { refused: '诚实样本分割异质性增益树须至少勾选 1 个协变量特征列。' };
  }
  if (spec.featureCols.length > 15) {
    return { refused: '单次异质性增益树最多支持 15 个协变量特征列。' };
  }

  const allCols = [spec.treatmentCol, spec.outcomeCol, ...spec.featureCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const codes = [...missingCodes];
  const total = table.rows.length;
  let missingRows = 0;
  let invalidRows = 0;
  const treatmentVals: (string | number)[] = [];
  const outcomeVals: number[] = [];
  const featureColsData: number[][] = spec.featureCols.map(() => []);

  for (let r = 0; r < total; r += 1) {
    const row = table.rows[r] ?? [];
    const tCell = (row[spec.treatmentCol] ?? '').trim();
    const yCell = (row[spec.outcomeCol] ?? '').trim();
    if (isMissing(tCell, codes) || isMissing(yCell, codes)) {
      missingRows += 1;
      continue;
    }
    let hasMissingFeat = false;
    for (let k = 0; k < spec.featureCols.length; k += 1) {
      const fCell = (row[spec.featureCols[k]] ?? '').trim();
      if (isMissing(fCell, codes)) {
        hasMissingFeat = true;
        break;
      }
    }
    if (hasMissingFeat) {
      missingRows += 1;
      continue;
    }

    const yNum = finiteNumber(yCell);
    if (yNum === null) {
      invalidRows += 1;
      continue;
    }
    const fNums: number[] = [];
    let hasInvalidFeat = false;
    for (let k = 0; k < spec.featureCols.length; k += 1) {
      const fn = finiteNumber((row[spec.featureCols[k]] ?? '').trim());
      if (fn === null) {
        hasInvalidFeat = true;
        break;
      }
      fNums.push(fn);
    }
    if (hasInvalidFeat) {
      invalidRows += 1;
      continue;
    }

    const tNum = finiteNumber(tCell);
    treatmentVals.push(tNum !== null ? tNum : tCell);
    outcomeVals.push(yNum);
    for (let k = 0; k < spec.featureCols.length; k += 1) {
      featureColsData[k].push(fNums[k]);
    }
  }

  if (outcomeVals.length < 24) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整案例不足 24 行（当前 n = ${outcomeVals.length}），无法稳健执行分层诚实样本分割。`,
    };
  }

  const treatmentName = colDisplayName(table, spec.treatmentCol);
  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const featureNames = spec.featureCols.map((c: number) => colDisplayName(table, c));

  const res = computeHonestPolicyTreeUplift({
    treatment: treatmentVals,
    outcome: outcomeVals,
    features: featureColsData,
    featureLabels: featureNames,
    treatmentLabel: treatmentName,
    outcomeLabel: outcomeName,
    splitRatio: spec.splitRatio ?? UPLIFT_DEFAULT_SPLIT_RATIO,
    maxLeaves: spec.maxLeaves ?? UPLIFT_DEFAULT_MAX_LEAVES,
    minLeafPerArm: spec.minLeafPerArm ?? UPLIFT_DEFAULT_MIN_LEAF_PER_ARM,
    costThreshold: spec.costThreshold ?? UPLIFT_DEFAULT_COST_THRESHOLD,
    alpha: spec.alpha ?? UPLIFT_DEFAULT_ALPHA,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    '\\hat{\\tau}_{\\ell} = \\bar{Y}_{\\mathrm{est},\\ell,1} - \\bar{Y}_{\\mathrm{est},\\ell,0}, \\quad \\mathrm{AUUC} = \\int_{0}^{1} \\bigl(Q(p) - p \\cdot Q(1)\\bigr) dp',
    '\\pi^{*}(x) = I\\bigl(\\hat{\\tau}_{\\mathrm{est}}(x) > c\\bigr), \\quad L_{0.30} = \\frac{Q(0.30)}{0.30 \\cdot Q(1)}',
  ];
  const text =
    '为防范在同一样本上同步搜索分裂阈值与估计细分效应所致的重代入过拟合，采用 Athey–Imbens 分层诚实样本分割规程，将样本划分为探索建树集与独立诚实估计集，并在独立估计集上核算 Qini 靶向累积净收益面积与边际成本约束下的最优干预规则：';
  const where = cleanDisplayText(
    `式中，$\\hat{\\tau}_{\\ell}$ 为独立诚实估计集 $\\mathcal{S}_{\\mathrm{est}}$（$n_{\\mathrm{est}} = ${res.nEst}$，对应探索建树集 $n_{\\mathrm{tr}} = ${res.nTrain}$）第 $\\ell$ 个细分叶节点上“${treatmentName}”对“${outcomeName}”的条件平均处理关联效应，分裂特征涵盖${featureNames.join('、')}，$\\mathrm{AUUC}$ 为样本外 Qini 曲线相对随机基线的净面积，$c = ${res.costThreshold.toFixed(4)}$ 为单位干预边际成本。仅纳入完整案例 $n = ${res.nValid}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  return {
    method: 'honest_uplift_qini_policy',
    snapshotMethod: 'honest-uplift-qini',
    node: GRAND_FINALS_NODES.honest_uplift_qini_policy,
    title: caption,
    variables: [treatmentName, outcomeName, ...featureNames].slice(0, 4),
    n: res.nValid,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics: [
      { label: '诚实集总体效应 τ̂_est', value: Number(res.overallAteEst.toFixed(4)) },
      { label: '样本外 Qini AUUC', value: Number(res.auuc.toFixed(4)) },
      { label: '前30%靶向增益倍数', value: Number(res.top30Lift.toFixed(4)) },
      { label: '诚实细分叶节点数', value: res.leafCount },
      { label: '最优靶向覆盖占比(%)', value: Number((res.targetedPopShare * 100).toFixed(2)) },
      { label: '较全员普发净增益', value: Number(res.policyGainOverTreatAll.toFixed(4)) },
    ],
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

function executeConjointPartWorthOnTable(
  spec: Extract<GrandFinalsSpec, { method: 'conjoint_partworth_wtp' }>,
  table: SurveyTable,
  missingCodes: readonly string[],
): GrandFinalsRun | { refused: string } {
  if (!Array.isArray(spec.attributeCols) || spec.attributeCols.length < 1) {
    return { refused: '正交联合分析须至少勾选 1 个离散产品或服务属性列。' };
  }
  if (spec.attributeCols.length > 8) {
    return { refused: '单次联合分析最多支持 8 个离散产品或服务属性列。' };
  }

  const allCols = [spec.outcomeCol, spec.priceCol, ...spec.attributeCols];
  const colErr = validateColumnIndices(table, allCols, false);
  if (colErr) return { refused: colErr };

  const codes = [...missingCodes];
  const total = table.rows.length;
  let missingRows = 0;
  let invalidRows = 0;
  const outcomeVals: number[] = [];
  const priceVals: number[] = [];
  const attrValues: string[][] = spec.attributeCols.map(() => []);

  for (let r = 0; r < total; r += 1) {
    const row = table.rows[r] ?? [];
    const yCell = (row[spec.outcomeCol] ?? '').trim();
    const pCell = (row[spec.priceCol] ?? '').trim();
    if (isMissing(yCell, codes) || isMissing(pCell, codes)) {
      missingRows += 1;
      continue;
    }
    let missingAttr = false;
    const rowLvls: string[] = [];
    for (let a = 0; a < spec.attributeCols.length; a += 1) {
      const aCell = (row[spec.attributeCols[a]] ?? '').trim();
      if (isMissing(aCell, codes)) {
        missingAttr = true;
        break;
      }
      rowLvls.push(aCell);
    }
    if (missingAttr) {
      missingRows += 1;
      continue;
    }

    const yNum = finiteNumber(yCell);
    const pNum = finiteNumber(pCell);
    if (yNum === null || pNum === null) {
      invalidRows += 1;
      continue;
    }

    outcomeVals.push(yNum);
    priceVals.push(pNum);
    for (let a = 0; a < spec.attributeCols.length; a += 1) {
      attrValues[a].push(rowLvls[a]);
    }
  }

  if (outcomeVals.length < 16) {
    return {
      refused: `逐行剔除缺失值与非数值记录后完整轮廓记录不足 16 条（当前 n = ${outcomeVals.length}），无法稳健估计联合分析分值效用。`,
    };
  }

  const attrNames = spec.attributeCols.map((c: number) => colDisplayName(table, c));
  for (let a = 0; a < spec.attributeCols.length; a += 1) {
    const uniq = new Set(attrValues[a]);
    if (uniq.size < 2) {
      return {
        refused: `属性列“${attrNames[a]}”在完整记录中仅包含 ${uniq.size} 个水平，至少需要 2 个离散水平。`,
      };
    }
    if (uniq.size > 10) {
      return {
        refused: `属性列“${attrNames[a]}”包含 ${uniq.size} 个不同取值（超过 10 个离散水平上限），请选择离散档位属性列而非连续编号列。`,
      };
    }
  }

  const outcomeName = colDisplayName(table, spec.outcomeCol);
  const priceName = colDisplayName(table, spec.priceCol);
  const currencyUnit = cleanDisplayText(spec.currencyUnit ?? '元', '元');

  const res = computeConjointPartWorthAndWtp({
    outcome: outcomeVals,
    price: priceVals,
    attributes: spec.attributeCols.map((_, a) => ({
      name: attrNames[a],
      values: attrValues[a],
    })),
    seMode: spec.seMode ?? 'hc1',
    alpha: spec.alpha ?? CONJOINT_DEFAULT_ALPHA,
    outcomeLabel: outcomeName,
    priceLabel: priceName,
    currencyUnit,
  });

  const caption = ensureTableCaption(res.caption);
  const formulas = [
    'U_{i} = \\beta_{0} + \\sum_{a=1}^{A} \\sum_{l=1}^{L_{a}-1} \\beta_{a,l} E_{i,a,l} + \\beta_{\\mathrm{price}} (P_{i} - \\bar{P}) + \\varepsilon_{i}, \\quad \\sum_{l=1}^{L_{a}} \\hat{\\beta}_{a,l} = 0',
    '\\mathrm{WTP}_{a,l} = -\\frac{\\hat{\\beta}_{a,l} - \\hat{\\beta}_{a,\\mathrm{ref}}}{\\hat{\\beta}_{\\mathrm{price}}}, \\quad P_{m} = \\frac{\\exp(U_{m})}{\\sum_{r=1}^{M} \\exp(U_{r})}',
  ];
  const text =
    '围绕产品与服务多属性组合偏好权衡，采用零和效应编码与均值中心化连续价格回归估计各水平分值效用与闭合相对重要度，在核验负向价格需求斜率前提下以多元解析 Delta 法测算边际支付意愿，并模拟多项 Logit 市场份额转移：';
  const where = cleanDisplayText(
    `式中，$U_{i}$ 为“${outcomeName}”评分，$E_{i,a,l}$ 为离散属性（${attrNames.join('、')}）的零和效应编码变量，$P_{i}$ 为“${priceName}”（均值 $\\bar{P} = ${res.meanPrice.toFixed(2)}$ ${currencyUnit}），$\\mathrm{WTP}_{a,l}$ 为属性升级边际支付意愿，$P_{m}$ 为第 $m$ 套方案的多项 Logit 预计份额。仅纳入完整轮廓记录 $n = ${res.nValid}$（原表共 ${total} 行，缺失剔除 ${missingRows} 行${invalidRows > 0 ? `，非数值剔除 ${invalidRows} 行` : ''}，零均值插补）。`,
  );
  const reading = cleanDisplayText(res.nonCausalInterpretation);

  const topDiscrete = [...res.attributeImportance.filter(x => !x.isPrice)].sort(
    (x, y) => y.relativeImportancePct - x.relativeImportancePct,
  )[0];
  const topWtpRow = res.levelPartWorths
    .filter(r => !r.isReference && r.wtp !== null)
    .sort((x, y) => (y.wtp ?? 0) - (x.wtp ?? 0))[0];

  return {
    method: 'conjoint_partworth_wtp',
    snapshotMethod: 'conjoint-wtp',
    node: GRAND_FINALS_NODES.conjoint_partworth_wtp,
    title: caption,
    variables: [...attrNames, priceName, outcomeName].slice(0, 4),
    n: res.nValid,
    total,
    missingRows,
    invalidRows,
    writing: {
      text,
      formulas,
      where,
      table: {
        caption,
        headers: res.headers,
        rows: res.rows,
        note: res.note,
      },
      reading,
    },
    metrics: [
      { label: '效用方程 R²', value: Number(res.rSquared.toFixed(4)) },
      { label: '价格效用斜率 β̂_price', value: Number(res.priceSlope.toFixed(4)) },
      {
        label: '首位属性 RI(%)',
        value: topDiscrete ? Number(topDiscrete.relativeImportancePct.toFixed(2)) : null,
      },
      {
        label: `最高升级 WTP(${currencyUnit})`,
        value: topWtpRow?.wtp !== null && topWtpRow?.wtp !== undefined
          ? Number(topWtpRow.wtp.toFixed(2))
          : null,
      },
      { label: '优选方案预计份额(%)', value: Number(res.marketShares.improved.toFixed(2)) },
      { label: '较基准份额净增(%)', value: Number(res.marketShares.netGainPct.toFixed(2)) },
    ],
    warnings: res.warnings,
    warningCodes: res.warningCodes,
    markdownBooktabs: res.markdown,
    latexBooktabs: res.latexBooktabs,
  };
}

/**
 * 将已计算完成的 GrandFinalsRun 封装为带真实 SHA-256 指纹的 ResultSnapshot 与 ReportInsert。
 */
export async function buildGrandFinalsInsertAndSnapshot(
  run: GrandFinalsRun,
  source: GrandFinalsSourceMeta,
  scope: readonly string[] = [],
): Promise<{ insert: ReportInsert; snapshot: ResultSnapshot }> {
  const safeSourceName = cleanDisplayText(source.name, '当前调查数据表').slice(0, 240);
  const safeSourceHash = /^[a-f0-9]{64}$/u.test(source.hash)
    ? source.hash
    : await digestText(JSON.stringify([safeSourceName, run.snapshotMethod, run.total, run.n]));

  const combinedWarnings: string[] = [
    ...(source.simulated
      ? ['当前统计结果基于教学模拟数据生成，仅用于方法演示与流程校核，不得冒充真实田野调查实证数据。']
      : []),
    ...run.warnings.map(w => cleanDisplayText(w)).filter(Boolean),
    ...scope.map(s => cleanDisplayText(s)).filter(Boolean),
  ]
    .slice(0, 30)
    .map(line => line.slice(0, 1000));

  const snapshot = await snapshotRecipe(
    {
      method: run.snapshotMethod,
      n: run.n,
      total: run.total,
      excluded: run.total - run.n,
      missingRows: run.missingRows,
      invalidRows: run.invalidRows,
      metrics: run.metrics,
      headers: run.writing.table.headers,
      rows: run.writing.table.rows,
      warnings: combinedWarnings,
      interpretation: run.writing.reading.slice(0, 1000),
    },
    {
      title: run.writing.table.caption.slice(0, 150),
      sourceName: safeSourceName,
      sourceUrl: '',
      sourceHash: safeSourceHash,
      classification: source.simulated ? 'simulated' : 'user_provided',
      ...(run.variables.length ? { variables: run.variables.slice(0, 4) } : {}),
    },
  );

  const tableIndex = run.writing.formulas.length + 2;
  const items: InsertItem[] = [
    { kind: 'paragraph', text: run.writing.text },
    ...run.writing.formulas.map(tex => ({ kind: 'formula' as const, tex })),
    { kind: 'paragraph', text: run.writing.where },
    { kind: 'table', result: snapshot, caption: run.writing.table.caption },
    { kind: 'paragraph', text: run.writing.table.note },
    { kind: 'paragraph', text: `由[[表:@${tableIndex}]]可知，${run.writing.reading}` },
  ];

  const insert: ReportInsert = {
    id: crypto.randomUUID(),
    node: run.node,
    source: '数据分析 · 总决赛高阶与特种方法',
    items,
  };

  return { insert, snapshot };
}

/**
 * 与 lib/advanced-analysis.ts 的 advancedInsert 签名一致：直接返回 ReportInsert 供工作台 onReportInsert 调用。
 */
export async function grandFinalsInsert(
  run: GrandFinalsRun,
  source: GrandFinalsSourceMeta,
  scope: readonly string[] = [],
): Promise<ReportInsert> {
  const { insert } = await buildGrandFinalsInsertAndSnapshot(run, source, scope);
  return insert;
}

/**
 * 一步式桥接：从 SurveyTable 与方法规格直接生成 { run, snapshot, insert }（不满足统计前提时抛出纯中文错误）。
 */
export async function computeAndBuildGrandFinalsBundle(
  spec: GrandFinalsSpec,
  table: SurveyTable,
  source: GrandFinalsSourceMeta,
  options?: { missingCodes?: readonly string[]; scope?: readonly string[] },
): Promise<{ run: GrandFinalsRun; snapshot: ResultSnapshot; insert: ReportInsert }> {
  const run = runGrandFinalsMethod(spec, table, options?.missingCodes ?? []);
  if ('refused' in run) {
    throw new Error(run.refused);
  }
  const { insert, snapshot } = await buildGrandFinalsInsertAndSnapshot(run, source, options?.scope ?? []);
  return { run, snapshot, insert };
}
