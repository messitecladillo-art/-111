"""Autonomous research diagnostic registries, milestone guidance, and Phase 2 pivot resolution."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timezone
from typing import Any

AUTONOMOUS_SCOPE = "autonomous-research-run/v1"
MAX_TOOL_BUDGET = 32
MAX_ITERATIONS = 10
MILESTONE_DIAGNOSTIC_PREFIXES = (
    "NEGATIVE_CITC_ITEM:",
    "LOW_CITC_ITEM:",
    "HIGH_VIF_COLLINEARITY:",
    "SEPARATION_DETECTED:",
    "SUBGROUP_SIGN_REVERSAL:",
    "TWFE_NEGATIVE_WEIGHT_DISTORTION",
    "WEAK_INSTRUMENT_F_LT_10",
    "AB_SRM_DETECTED_P_LT_001",
    "SURVIVAL_HEAVY_CENSORING_GT_50PCT",
    "META_HIGH_HETEROGENEITY_I2_GE_50",
    "SAMPLE_YEARBOOK_DEVIATION_HIGH",
    "BOOTSTRAP_MEDIATION:SUPPRESSOR",
    "OVERFITTING_OR_LEAKAGE_AUDIT_RECOMMENDED",
    "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE",
    "FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED",
    "CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY",
    "CONJOINT_MISSING_OPTOUT_BASELINE",
    "PSM_RESIDUAL_IMBALANCE_SMD_GE_010",
    "PSM_SEVERE_IMBALANCE_SMD_GT_020",
    "MODERATION_HIGH_CENTERED_VIF",
    "SIMPLE_SLOPE_SIGN_REVERSAL",
    "DID_PARALLEL_TREND_VIOLATED_P_LT_005",
    "DID_PLACEBO_TEST_FAILED_P_LT_005",
    "ORDINAL_PARALLEL_LINES_VIOLATED",
    "LPA_LOW_ENTROPY_LT_080",
    "LPA_TINY_SPURIOUS_CLASS_LT_5PCT",
    "PSYCHOMETRIC_AVE_BELOW_050",
    "PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED",
    "PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD",
    "SPATIAL_POSITIVE_CLUSTERING_DETECTED",
    "OSTER_BREAKDOWN_DELTA_BELOW_ONE",
    "OSTER_IDENTIFIED_SET_INCLUDES_ZERO",
    "ROBUSTNESS_SPEC_DIRECTION_FLIP",
    "ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT",
    "RAKING_DEFF_EXCEEDS_150",
    "RAKING_POST_TRIM_MARGIN_GAP",
    "AIPW_PROPENSITY_OVERLAP_VIOLATION",
    "AIPW_WEIGHTED_SMD_EXCEEDS_010",
    "FDR_NAIVE_SIGNIFICANCE_FILTERED",
    "FDR_NO_HYPOTHESIS_SURVIVED_BH",
    "TRIANGULATION_COHENS_KAPPA_BELOW_075",
    "TRIANGULATION_THEORETICAL_UNSATURATED",
    "TRIANGULATION_QUAL_QUANT_DIVERGENCE",
    "RDD_DENSITY_MANIPULATION_DETECTED",
    "RDD_BANDWIDTH_FRAGILE",
    "EBAL_EXTREME_WEIGHT_CONCENTRATION",
    "UNREPORTED_KISH_NEFF_COLLAPSE",
    "EBAL_RESIDUAL_IMBALANCE",
    "EBAL_OPTIMIZATION_NONCONVERGENT",
    "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN",
    "FOURWAY_XM_INTERACTION_SIGNIFICANT",
    "SCM_OUTSIDE_CONVEX_HULL",
    "SCM_POOR_PRE_TREATMENT_FIT",
    "SCM_PLACEBO_RANK_NOT_SIGNIFICANT",
    "UPLIFT_QINI_AUUC_NONPOSITIVE",
    "UPLIFT_NO_LEAF_EXCEEDS_COST",
    "UPLIFT_SINGLE_ROOT_NO_SPLIT",
    "CONJOINT_PRICE_SLOPE_NONNEGATIVE",
    "CONJOINT_LOW_EXPLANATORY_FIT",
)

SPECIALTY_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "run_kano_demand_analysis": "kano-demand",
    "run_fsqca_configuration_analysis": "fsqca-config",
    "run_conjoint_wtp_analysis": "conjoint-wtp",
    "run_psm_balance_analysis": "psm-balance",
}

MECHANISM_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_moderated_simple_slopes": "moderation-slopes",
    "compute_subgroup_heterogeneity": "subgroup-forest",
    "compute_did_parallel_trend": "did-quasi-exp",
    "compute_ordinal_parallel_check": "ordinal-parallel",
    "compute_latent_profile_selection": "latent-profile",
}

PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_measurement_validity_fornell_larcker": "psychometric-validity",
    "compute_spatial_morans_i": "spatial-moran",
}

ROBUSTNESS_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_oster_sensitivity_bounds": "oster-bounds",
    "compute_winsorize_robustness_matrix": "winsorize-robustness",
}

RAKING_AIPW_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_raking_post_stratification": "raking-weights",
    "compute_doubly_robust_aipw": "doubly-robust-aipw",
}

FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_multi_hypothesis_fdr_control": "fdr-multiplicity",
    "compute_mixed_methods_triangulation": "mixed-triangulation",
}

RDD_EBAL_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_sharp_rdd_local_linear": "sharp-rdd",
    "compute_entropy_balancing_att": "entropy-balancing",
}

FOURWAY_SCM_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_vanderweele_four_way_decomposition": "fourway-decomposition",
    "compute_synthetic_control_placebo": "synthetic-control",
}

UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP: dict[str, str] = {
    "compute_honest_policy_tree_uplift": "honest-uplift-qini",
    "compute_conjoint_part_worth_and_wtp": "conjoint-wtp",
}


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _is_milestone_diagnostic(diag: str) -> bool:
    return any(diag.startswith(prefix) for prefix in MILESTONE_DIAGNOSTIC_PREFIXES)


def _propose_milestone_action(alerts: list[str]) -> str:
    if any(a.startswith(("NEGATIVE_CITC_ITEM:", "LOW_CITC_ITEM:")) for a in alerts):
        return "建议剔除负向或低 CITC 异常题项重算构念信度后，继续主效应建模与子群扫描。"
    if any(a.startswith(("HIGH_VIF_COLLINEARITY:", "SEPARATION_DETECTED:")) for a in alerts):
        return "建议切换 Ridge 收缩回归或 L2 惩罚 Logistic 稳定参数后，继续异质性反证。"
    if any(a.startswith("SUBGROUP_SIGN_REVERSAL:") for a in alerts):
        return "样本分层斜率方向相反，建议确认分层口径后进入对抗式审稿核验。"
    if "SAMPLE_YEARBOOK_DEVIATION_HIGH" in alerts:
        return "检出调查样本较统计年鉴基准偏离达 15% 及以上，建议启用事后分层加权与极值截尾后再解读总体比例。"
    if "BOOTSTRAP_MEDIATION:SUPPRESSOR" in alerts:
        return "检出竞争性遮掩效应（间接关联与直接关联方向相反），建议按非因果协变传导口径分别报告直接与间接路径。"
    if "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" in alerts:
        return "检出 KANO 配对问答中反向与可疑占比达 15% 及以上，建议核查正反向题干是否存在双重否定歧义并剔除矛盾样本后重估。"
    if "FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED" in alerts:
        return "检出模糊集真值表存在同时子集低 PRI 行（PRI<0.70），已自动剔除矛盾组态并保留高一致性充分路径。"
    if "CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY" in alerts or "CONJOINT_MISSING_OPTOUT_BASELINE" in alerts:
        return "联合分析检出价格斜率非负异常或缺失退出基线，建议熔断失真支付意愿换算并仅报告组内相对偏好。"
    if "PSM_SEVERE_IMBALANCE_SMD_GT_020" in alerts or "PSM_RESIDUAL_IMBALANCE_SMD_GE_010" in alerts:
        return "倾向得分匹配后仍有协变量 |SMD|≥0.10，建议收紧卡尺宽度或补充高阶协变量后再评估条件净差异。"
    if "DID_PARALLEL_TREND_VIOLATED_P_LT_005" in alerts or "DID_PLACEBO_TEST_FAILED_P_LT_005" in alerts:
        return "双重差分检出事前平行趋势偏离或虚拟期安慰剂显著异动，建议熔断净政策效应解读并结合倾向得分匹配重新收缩可比样本。"
    if "MODERATION_HIGH_CENTERED_VIF" in alerts:
        return "均值中心化后交互回归仍检出 VIF>10 共线性信号，建议精简高度重叠协变量或改用正则化估计稳定简单斜率。"
    if "SIMPLE_SLOPE_SIGN_REVERSAL" in alerts:
        return "调节简单斜率在高水平(+1 SD)与低水平(-1 SD)间呈现显著方向反转，建议按条件调节分档设计差异化行动条款。"
    if "ORDINAL_PARALLEL_LINES_VIOLATED" in alerts:
        return "有序回归检出违反平行线比例优势假定（p_parallel<0.05），建议改按分阈值稳健优势比或广义有序模型报告异质切点弹性。"
    if "LPA_LOW_ENTROPY_LT_080" in alerts or "LPA_TINY_SPURIOUS_CLASS_LT_5PCT" in alerts:
        return "潜在剖面检出分类精确度 Entropy<0.80 或最小类低于 5% 伪类风险，建议退回更精简剖面数并补充外生变量交叉验证。"
    if any(
        a in alerts
        for a in (
            "PSYCHOMETRIC_AVE_BELOW_050",
            "PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED",
            "PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD",
        )
    ):
        return "潜变量测量核验检出 AVE<0.50、Fornell–Larcker 未通过或 HTMT≥0.85 区分效度重叠，建议先剔除低载荷或跨载荷题项后再开展结构路径建模。"
    if "SPATIAL_POSITIVE_CLUSTERING_DETECTED" in alerts:
        return "空间自相关检验检出显著正向地理集聚（Moran's I 显著高于理论期望），建议控制空间滞后误差并结合局部 LISA 热点与冷点分象限差异化施策。"
    if "OSTER_BREAKDOWN_DELTA_BELOW_ONE" in alerts or "OSTER_IDENTIFIED_SET_INCLUDES_ZERO" in alerts:
        return "Oster 未观测混淆敏感性核验检出击穿选择比 |δ*|<1.00 或识别区间跨零，建议补充关键遗漏协变量并在正文诚实界定横截面混杂偏误边界。"
    if "ROBUSTNESS_SPEC_DIRECTION_FLIP" in alerts or "ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT" in alerts:
        return "四规格稳健性矩阵检出缩尾或中位数回归下效应符号反转或偏移超过 50%，建议优先报告对尾部极端值不敏感的缩尾与中位数稳健估计。"
    if "RAKING_DEFF_EXCEEDS_150" in alerts or "RAKING_POST_TRIM_MARGIN_GAP" in alerts:
        return "多维事后分层 Raking 校准检出加权设计效应 Deff_w>1.50 或边缘残余偏差≥2.0%，建议合并稀疏人口学细分层并采用 Taylor 线性化稳健标准误收敛推断。"
    if "AIPW_PROPENSITY_OVERLAP_VIOLATION" in alerts or "AIPW_WEIGHTED_SMD_EXCEEDS_010" in alerts:
        return "双重稳健 AIPW 检出倾向得分越界占比偏高或加权后协变量 |SMD|≥0.10，建议收紧共同支撑域保护区间并按受限重叠样本审慎解读条件净关联。"
    if "FDR_NAIVE_SIGNIFICANCE_FILTERED" in alerts or "FDR_NO_HYPOTHESIS_SURVIVED_BH" in alerts:
        return "多重假设检验经 Benjamini–Hochberg FDR 校正后剥离边缘假阳性或全族未达显著门槛，建议仅围绕通过 q_BH<0.05 与 Holm 核验的稳健路径展开对策推导。"
    if any(
        a in alerts
        for a in (
            "TRIANGULATION_COHENS_KAPPA_BELOW_075",
            "TRIANGULATION_THEORETICAL_UNSATURATED",
            "TRIANGULATION_QUAL_QUANT_DIVERGENCE",
        )
    ):
        return "质性三级编码与定量路径三角互证检出编码一致性 Cohen's κ<0.75、理论未完全饱和或方向分歧，建议复核范畴边界并补充异质情境调节说明。"
    if "RDD_DENSITY_MANIPULATION_DETECTED" in alerts or "RDD_BANDWIDTH_FRAGILE" in alerts:
        return "精确断点回归检出阈值两侧局部密度连续性偏离（p_density<0.05）或四档带宽估计敏感波动，建议退守阈值邻域描述性分组对照并核查是否存在跨线择优偏差。"
    if any(
        a in alerts
        for a in (
            "EBAL_EXTREME_WEIGHT_CONCENTRATION",
            "UNREPORTED_KISH_NEFF_COLLAPSE",
            "EBAL_RESIDUAL_IMBALANCE",
            "EBAL_OPTIMIZATION_NONCONVERGENT",
        )
    ):
        return "熵平衡精确矩加权检出控制组单样本权重集中度超 10 倍或 Kish 有效样本量跌破 50%，建议启用有界权重上界投影截断并如实报告 Deff_w 与有效样本折损边界。"
    if "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN" in alerts or "FOURWAY_XM_INTERACTION_SIGNIFICANT" in alerts:
        return "四向中介—交互效应分解检出自变量×中介交互项显著或正负路径遮掩抵消，建议弃用传统无交互乘积占比公式并按 CDE、INT_ref、INT_med、PIE 四分项独立报告。"
    if any(
        a in alerts
        for a in (
            "SCM_OUTSIDE_CONVEX_HULL",
            "SCM_POOR_PRE_TREATMENT_FIT",
            "SCM_PLACEBO_RANK_NOT_SIGNIFICANT",
        )
    ):
        return "合成控制法检出处理单元超出对照池凸包、干预前 RMSPE 拟合偏差偏大或空间安慰剂排位 p_placebo≥0.10，建议扩充同质对照捐赠池并退守面板轨迹对比解读。"
    if any(
        a in alerts
        for a in (
            "UPLIFT_QINI_AUUC_NONPOSITIVE",
            "UPLIFT_NO_LEAF_EXCEEDS_COST",
            "UPLIFT_SINGLE_ROOT_NO_SPLIT",
        )
    ):
        return "诚实样本分割异质增益树检出独立估计集 Qini AUUC≤0、全叶净增益低于边际成本阈值或未分裂单根群组，建议暂缓高补贴差异化扩面并优化服务触点后再验证。"
    if "CONJOINT_PRICE_SLOPE_NONNEGATIVE" in alerts or "CONJOINT_LOW_EXPLANATORY_FIT" in alerts:
        return "正交联合分析检出价格效用斜率非负异常或解释优度偏低，已熔断边际支付意愿货币外推并仅保留零和分值效用与相对份额对比。"
    if alerts:
        return f"检测到专项统计预警（{alerts[0]}），建议确认纠偏方案后继续执行稳健估计与审阅。"
    return "已完成前两轮基础分布审计与量表初筛，可批准续跑或注入研究纠偏指令。"


_PivotHandler = Callable[[Mapping[str, Any], Mapping[str, Any], Sequence[str]], tuple[str, str]]


def _pivot_mutate_epistemic_graph(
    op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    _diags: Sequence[str],
) -> tuple[str, str]:
    return ("h1", f"已同步更新核心分析结论（{op_args.get('label') or op_args.get('node_id')}）")


def _pivot_purify_scale_reliability(
    op_args: Mapping[str, Any],
    obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    if op_args.get("drop_negative_or_low_citc") and obs.get("dropped_items"):
        return (
            "construct",
            f"完成自主量表净化，剔除异常题项 {', '.join(obs.get('dropped_items') or [])} 并重构综合构念 {obs.get('construct_variable')}",
        )
    if "HIGH_ALPHA_REDUNDANCY" in diags:
        return ("construct", "检出量表 Cronbach's α 高于 0.95，提示存在同义复述冗余题项，已标记精简合并复核")
    return ("h1", "")


def _pivot_fit_linear_regression(
    op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    if float(op_args.get("ridge_lambda") or 0) > 0:
        return ("h2", f"针对多重共线性自动由基准 OLS 切换为 Ridge 收缩估计（λ={op_args.get('ridge_lambda')}）")
    if "HETEROSCEDASTICITY_BP_DETECTED:HC3_APPLIED" in diags:
        return ("h2", "经 Breusch-Pagan 检验检出异方差后，已自动切换为 HC3 杠杆校正稳健标准误")
    return ("h1", "")


def _pivot_test_group_difference(
    _op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    if "NONPARAMETRIC_AUTO_FALLBACK:SKEWED_OUTCOME" in diags:
        return ("h1", "鉴于连续结果变量呈强偏态分布，已自动切换为 Mann-Whitney U 或 Kruskal-Wallis H 非参数检验")
    if "SPARSE_EXPECTED_CELLS" in diags:
        return ("h1", "列联表检出稀疏期望频数，已同步启用双侧 Fisher 精确概率并提示合并稀疏类别")
    return ("h1", "")


def _pivot_compute_correlation_matrix(
    _op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    if any(d.startswith("HIGH_PAIRWISE_CORRELATION:") for d in diags):
        return ("h2", "双变量相关分析显示配对变量高度共线（|r|≥0.80），后续回归模型切换为 Ridge 正则化估计")
    return ("h1", "")


def _pivot_fit_logistic_regression(
    op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    _diags: Sequence[str],
) -> tuple[str, str]:
    if float(op_args.get("l2_penalty") or 0) > 0:
        return ("h2", f"针对准完全分离风险自动由标准 Logit 切换为 L2 惩罚稳健估计（λ={op_args.get('l2_penalty')}）")
    return ("h1", "")


def _pivot_compute_subgroup_heterogeneity(
    _op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    return (
        "h1",
        "多亚组分层森林检验识别出跨组显著方向反转，已按受众结构分化重构分析主线"
        if any(d.startswith("SUBGROUP_SIGN_REVERSAL:") for d in diags)
        else "完成多亚组关联效应估计与跨组交互检验，明确人群边界条件",
    )


def _pivot_run_custom_stat_script(
    _op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    _diags: Sequence[str],
) -> tuple[str, str]:
    return ("h1", "已完成定制非参数与自助抽样稳健统计补充检验，并将可复核结果纳入证据链")


def _pivot_scan_subgroup_heterogeneity(
    _op_args: Mapping[str, Any],
    _obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    if any(d.startswith("SUBGROUP_SIGN_REVERSAL:") for d in diags):
        return ("h1", "分层扫描发现两组斜率方向相反，已列为待独立审阅的样本内关联")
    return ("h1", "")


_PHASE2_PIVOT_HANDLERS: dict[str, _PivotHandler] = {
    "mutate_epistemic_graph": _pivot_mutate_epistemic_graph,
    "purify_scale_reliability": _pivot_purify_scale_reliability,
    "fit_linear_regression": _pivot_fit_linear_regression,
    "test_group_difference": _pivot_test_group_difference,
    "compute_correlation_matrix": _pivot_compute_correlation_matrix,
    "fit_logistic_regression": _pivot_fit_logistic_regression,
    "compute_subgroup_heterogeneity": _pivot_compute_subgroup_heterogeneity,
    "run_custom_stat_script": _pivot_run_custom_stat_script,
    "scan_subgroup_heterogeneity": _pivot_scan_subgroup_heterogeneity,
}

# Operators that emit a pivot note only when at least one trigger diagnostic is present.
_PHASE2_TRIGGER_PIVOT_RULES: dict[str, tuple[str, tuple[str, ...], str]] = {
    "check_common_method_bias": (
        "construct",
        ("COMMON_METHOD_BIAS_RISK_GE_40PCT", "NON_RANDOM_RUNS_SEQUENCE"),
        "数据质量核查检出 Harman 共同方法偏差或游程非随机聚集信号，已启用稳健检验控制",
    ),
    "estimate_staggered_did_att": (
        "h2",
        ("TWFE_NEGATIVE_WEIGHT_DISTORTION",),
        "因静态 TWFE 存在已处理组负权重偏误，已切换为 Callaway-Sant'Anna 交错动态 ATT 估计",
    ),
    "compute_conformal_prediction_band": (
        "h2",
        ("CONFORMAL_WIDE_INTERVAL_HIGH_UNCERTAINTY",),
        "针对个体预测波动偏高情形，已启用 Split Conformal 分布自由预测区间并标注高不确定性样本带",
    ),
    "run_kano_better_worse": (
        "construct",
        ("KANO_HIGH_REVERSE_OR_QUESTIONABLE",),
        "鉴于 Kano 分类检出较高比例反向或可疑作答（>15%），已隔离反向异常项并重新测算 Better-Worse 优先级",
    ),
    "estimate_rdd_sharp_local": (
        "h2",
        ("RDD_DENSITY_MANIPULATION_WARNING", "RDD_BANDWIDTH_SENSITIVE"),
        "鉴于断点附近检出密度聚集或带宽敏感信号，已启用多带宽三角核局部线性稳健估计",
    ),
    "run_psm_balance_att": (
        "h2",
        ("PSM_RESIDUAL_IMBALANCE_SMD_GE_01", "PSM_COMMON_SUPPORT_DROPPED"),
        "鉴于倾向得分匹配后仍有部分协变量残余 |SMD|≥0.10 或共同支撑域受限，已标注匹配边界并审慎收敛外推结论",
    ),
    "compute_entropy_topsis_rank": (
        "construct",
        ("TOPSIS_LOW_DISPERSION_INDICATOR",),
        "熵权 TOPSIS 综合评价识别出低区分度趋同指标，已自动下调冗余指标权重并重新计算贴近度排序",
    ),
    "estimate_iv_2sls": (
        "h2",
        ("WEAK_INSTRUMENT_F_LT_10",),
        "鉴于工具变量 IV-2SLS 第一阶段 F<10，已明确标注弱工具偏误边界并补充 Anderson-Rubin 稳健说明",
    ),
    "run_ab_sequential_test": (
        "h2",
        ("AB_SRM_DETECTED_P_LT_001", "AB_GUARDRAIL_DEGRADATION"),
        "鉴于序贯 A/B 实验检出样本比例失衡（SRM）或安全护栏显著劣化，已熔断全量推广建议并提示优先排查分流偏差",
    ),
    "estimate_kaplan_meier_logrank": (
        "h2",
        ("SURVIVAL_HEAVY_CENSORING_GT_50PCT",),
        "鉴于样本右删失率超过 50% 且尚未触达中位留存期，已改用共同随访上限 RMST 均差作为稳健度量",
    ),
    "run_meta_random_effects": (
        "h2",
        ("META_HIGH_HETEROGENEITY_I2_GE_50", "META_EGGER_BIAS_P_LT_010"),
        "鉴于跨研究合并检出高度异质性（I²≥50%）或 Egger 发表偏倚风险，已启用 DerSimonian-Laird 随机效应保守合并",
    ),
    "run_post_stratification_audit": (
        "construct",
        ("SAMPLE_YEARBOOK_DEVIATION_HIGH",),
        "检出样本代表性较统计年鉴基准偏离达 15% 及以上，已启用事后分层加权校准与极值截尾修正",
    ),
    "run_bootstrap_mediation_analysis": (
        "h1",
        ("BOOTSTRAP_MEDIATION:SUPPRESSOR",),
        "Bootstrap 中介分解识别出竞争性遮掩效应，已按非因果双向协变口径拆分直接与间接关联",
    ),
    "run_multimodel_pk_benchmark": (
        "h2",
        ("NONLINEAR_GAIN_OVER_LOGIT",),
        "分层交叉验证显示树集成判别力显著优于参数基线，提示存在非线性交互或阈值拐点结构",
    ),
    "run_kano_demand_analysis": (
        "construct",
        ("KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE",),
        "KANO 五乘五配对核查检出可疑与反向占比达 15% 及以上，已标注排查题干双重否定歧义",
    ),
    "run_fsqca_configuration_analysis": (
        "h1",
        ("FSQCA_SUFFICIENT_CONFIGURATIONS_FOUND", "FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED"),
        "模糊集组态分析完成 0.501 交叉点防丢样校准与 PRI 门限筛选，提炼非对称充分条件组态",
    ),
    "run_conjoint_wtp_analysis": (
        "h2",
        ("CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY", "CONJOINT_MISSING_OPTOUT_BASELINE"),
        "联合分析检出价格斜率反常或缺失退出基线，已按陈述性偏好边界限制外推解读",
    ),
}

# Operators that always emit a pivot note, selecting `matched_note` when any trigger diagnostic is present.
_PHASE2_BINARY_PIVOT_RULES: dict[str, tuple[str, tuple[str, ...], str, str]] = {
    "run_psm_balance_analysis": (
        "h2",
        ("PSM_COVARIATE_BALANCE_ACHIEVED",),
        "倾向得分 0.2×SD 卡尺匹配后全部协变量 |SMD|<0.10，已按非因果条件净差异更新证据链",
        "倾向得分匹配后仍检出残余协变量失衡或共同支撑受限，已收敛观察性净差异外推边界",
    ),
    "compute_moderated_simple_slopes": (
        "h1",
        ("SIMPLE_SLOPE_SIGN_REVERSAL",),
        "均值中心化调节检验捕获高低调节水平间简单斜率方向反转，已升级为条件异质性母洞察",
        "完成强制均值中心化调节与三档简单斜率分解，消除原始交互项共线性干扰",
    ),
    "compute_did_parallel_trend": (
        "h2",
        ("DID_PARALLEL_TREND_VIOLATED_P_LT_005", "DID_PLACEBO_TEST_FAILED_P_LT_005"),
        "双重差分检出事前平行趋势发散或虚拟期安慰剂异动，已收敛政策前后条件差分解读",
        "双重差分通过事前平行趋势与安慰剂核验，已按准自然实验条件净关联纳入证据链",
    ),
    "compute_ordinal_parallel_check": (
        "h2",
        ("ORDINAL_PARALLEL_LINES_VIOLATED",),
        "定序累积优势回归检出违反 Brant 平行线假定，已自动切换分阈值二元拆分稳健优势比",
        "定序累积优势回归通过 Brant 平行线核验，比例优势公共斜率稳健成立",
    ),
    "compute_latent_profile_selection": (
        "construct",
        ("LPA_OPTIMAL_PROFILE_SELECTED",),
        "潜在剖面模型完成 BIC 与分类精确度 Entropy 双重优选并剔除极小伪类候选",
        "潜在剖面识别出分类熵偏低或极小剖面警示，已标注群体边界不确定性",
    ),
    "compute_measurement_validity_fornell_larcker": (
        "construct",
        ("PSYCHOMETRIC_VALIDITY_PASSED",),
        "潜变量测量模型通过 CR、AVE、Fornell–Larcker 与 HTMT 聚合及区分效度双重核验",
        "潜变量测量模型检出低 AVE 或跨构念区分度重叠，已生成低载荷题项净化处方",
    ),
    "compute_spatial_morans_i": (
        "h2",
        ("SPATIAL_POSITIVE_CLUSTERING_DETECTED",),
        "全局 Moran's I 与局部 LISA 检验识别出显著空间集聚热点与冷点，已纳入区域差异化治理证据链",
        "完成空间自相关 Moran's I 与局部 LISA 四象限核验，界定地理空间共变边界",
    ),
    "compute_oster_sensitivity_bounds": (
        "h2",
        ("OSTER_ROBUSTNESS_PASSED",),
        "Oster 未观测混淆敏感性核验确认 |δ*|≥1.00 且识别区间排斥零值，遗漏变量耐受度达标",
        "Oster 敏感性检验提示核心估计对未观测混杂较敏感，已收敛横截面外推边界",
    ),
    "compute_winsorize_robustness_matrix": (
        "h2",
        ("WINSORIZE_FOUR_SPEC_ROBUST_PASSED",),
        "四规格双侧缩尾、净子样本与中位数稳健对照确认效应方向 100% 一致，排除尾部离群值干扰",
        "四规格稳健性矩阵检出尾部离群值影响系数偏移，已切换缩尾与中位数稳健口径",
    ),
    "compute_raking_post_stratification": (
        "construct",
        ("RAKING_CALIBRATION_PASSED",),
        "多维 Deming–Stephan Raking 事后加权完成人口学边缘校准并核算 Kish 有效样本量与 Taylor 标准误",
        "多维事后加权检出权重设计效应偏高或边缘残余偏差，已启用截断保护与 Taylor 稳健推断",
    ),
    "compute_doubly_robust_aipw": (
        "h2",
        ("AIPW_DOUBLY_ROBUST_PASSED",),
        "双重稳健增广逆概率加权确认协变量加权平衡达标且 VanderWeele E-value 具备未观测混杂耐受裕度",
        "双重稳健 AIPW 检出共同支撑受限或残余失衡信号，已按受限重叠样本收敛条件净关联边界",
    ),
    "compute_multi_hypothesis_fdr_control": (
        "h2",
        ("FDR_NAIVE_SIGNIFICANCE_FILTERED",),
        "多重假设检验经 Benjamini–Hochberg FDR 与 Holm 校正剥离边缘假阳性，仅保留稳健显著路径",
        "完成同族并列检验 Benjamini–Hochberg FDR q 值与 Storey 零假设比例核验",
    ),
    "compute_mixed_methods_triangulation": (
        "construct",
        ("TRIANGULATION_CONCORDANCE_PASSED",),
        "质性三级扎根编码与正式量表定量路径达成高一致性三角互证并确认理论饱和",
        "混合方法三角互证识别出质性与定量边界分歧，已纳入异质情境调节解释",
    ),
    "compute_sharp_rdd_local_linear": (
        "h2",
        ("RDD_VALID_DISCONTINUITY_PASSED",),
        "精确断点回归局部线性估计通过密度连续性与四档带宽敏感核验，确认阈值邻域稳健差异",
        "精确断点回归检出阈值两侧密度偏离或带宽敏感信号，已退守阈值邻域条件分组解读",
    ),
    "compute_entropy_balancing_att": (
        "h2",
        ("EBAL_EXACT_BALANCE_PASSED",),
        "Hainmueller 熵平衡精确矩加权将协变量 |SMD| 压降至零残余水平并核算 Kish 有效样本量",
        "熵平衡精确矩加权检出高权重集中或有效样本折损，已启用有界截断保护并收敛推断边界",
    ),
    "compute_vanderweele_four_way_decomposition": (
        "h1",
        ("FOURWAY_SUPPRESSOR_OPPOSITE_SIGN",),
        "VanderWeele 四向分解识别出直接与间接或交互分项正负反向抵消，已隐去无界占比并按四分项绝对值汇报",
        "完成 VanderWeele 四向中介—交互精确分解，剥离受控直接、参考交互、中介交互与纯间接效应",
    ),
    "compute_synthetic_control_placebo": (
        "h2",
        ("SCM_VALID_TRAJECTORY_PASSED",),
        "Abadie 合成控制通过干预前凸组合拟合与空间安慰剂排位检验，确认反事实轨迹净差异稳健",
        "合成控制检出凸包外推、前测拟合偏弱或空间安慰剂排位未显著信号，已退守描述性轨迹对照",
    ),
    "compute_honest_policy_tree_uplift": (
        "h1",
        ("UPLIFT_QINI_TARGETING_PASSED",),
        "分层诚实样本分割异质增益树确认独立估计集 Qini AUUC>0 并锁定正净收益优先靶向群体",
        "分层诚实样本分割异质增益树检出样本外排序增益有限或低于边际成本阈值，已暂缓差异化补贴扩面",
    ),
    "compute_conjoint_part_worth_and_wtp": (
        "h2",
        ("CONJOINT_WTP_VALID_PASSED",),
        "正交联合分析零和效应编码回归确认负向价格弹性并测算属性升级边际支付意愿与多项 Logit 份额增益",
        "正交联合分析检出价格效用斜率非负异常或解释度偏低，已熔断边际支付意愿外推",
    ),
}


def resolve_phase2_pivot_note(
    op_name: str,
    op_args: Mapping[str, Any],
    obs: Mapping[str, Any],
    diags: Sequence[str],
) -> tuple[str, str]:
    """Return `(pivot_bucket, pivot_note)` for a completed Phase 2 statistical operator call."""
    handler = _PHASE2_PIVOT_HANDLERS.get(op_name)
    if handler is not None:
        return handler(op_args, obs, diags)

    trigger_rule = _PHASE2_TRIGGER_PIVOT_RULES.get(op_name)
    if trigger_rule is not None:
        bucket, triggers, note = trigger_rule
        if any(t in diags for t in triggers):
            return (bucket, note)
        return ("h1", "")

    binary_rule = _PHASE2_BINARY_PIVOT_RULES.get(op_name)
    if binary_rule is not None:
        bucket, triggers, matched_note, fallback_note = binary_rule
        return (bucket, matched_note if any(t in diags for t in triggers) else fallback_note)

    return ("h1", "")
