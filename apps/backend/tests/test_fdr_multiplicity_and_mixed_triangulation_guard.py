"""Permanent CI guard #65 (CI-BE-65) for Benjamini-Hochberg FDR Multiplicity Control & Mixed-Methods Triangulation.

Locks 6-to-9-decimal cross-stack numerical isomorphism with `apps/frontend/lib/fdr-and-triangulation-weaver.ts`
(including exact tie-equalized step-up `q_BH`, step-down `p_Holm`, bounded Storey `pi_0` in `[0.05, 1.00]`, pairwise
Pearson correlation family extraction, dual-coder `Cohen's kappa`, and 3-tier qualitative-quantitative triangulation
concordance), autonomous research `12 / 14 / 16 / 18 / 20`-key 5-tier exhibit backward compatibility, and strict
Chinese non-causal academic prose & de-tech hygiene.
"""
from __future__ import annotations

import asyncio
import json
import math
import random
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest

import multi_agent.plot_sandbox as plot_sandbox_mod
from application.services.autonomous_research import (
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    _is_milestone_diagnostic,
    _propose_milestone_action,
    build_planted_trap_benchmark,
    execute_autonomous_research_core,
    export_registered_results,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.plot_sandbox import build_snapshot_plot_script, execute_sandbox_plot
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    classify_triangulation_concordance,
    compute_bh_and_holm_adjusted_values,
    compute_cohens_kappa_from_ratings,
    compute_mixed_methods_triangulation,
    compute_multi_hypothesis_fdr_control,
    compute_pairwise_correlation_fdr_from_columns,
    run_mixed_methods_triangulation,
    run_multi_hypothesis_fdr_control,
)

PII_CANARY = "受访者加密电话13800138999_身份证330102199801016666_周某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_CURLY_BRACE_RE = re.compile(r"[{}]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"必然导致|直接驱动|证明因果|彻底消除选择偏误|确立因果")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK|Bento|Prompt)\b|Track\s*[12]|沙盒|算子|有向图|有向无环图|大语言模型|大模型|提示词|兜底|Q/A",
    re.IGNORECASE,
)


def _assert_wave42_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _CURLY_BRACE_RE.search(text), f"Forbidden non-math curly brace in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


def _make_wave42_sandbox(
    *,
    n: int = 120,
    missing_count: int = 0,
    seed: int = 20264201,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    questions: list[dict[str, Any]] = [
        {"id": "respondent_id", "variable": "respondent_id", "text": "受访者样本编号", "type": "number"},
        {"id": "duration_sec", "variable": "duration_sec", "text": "问卷作答耗时秒数", "type": "number"},
        {"id": "dim_ease", "variable": "dim_ease", "text": "适老交互便捷感知", "type": "likert", "min": 1, "max": 5},
        {"id": "dim_price", "variable": "dim_price", "text": "阶梯餐补价格透明", "type": "likert", "min": 1, "max": 5},
        {"id": "dim_delivery", "variable": "dim_delivery", "text": "热链准点履约质量", "type": "likert", "min": 1, "max": 5},
        {"id": "dim_noise", "variable": "dim_noise", "text": "外围弱相关背景指标", "type": "number"},
        {"id": "repurchase_y", "variable": "repurchase_y", "text": "持续复购意愿评分", "type": "number"},
        {"id": "open_interview", "variable": "open_interview", "text": "半结构化访谈原话记录", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    miss_start = n - missing_count

    for i in range(n):
        latent = rng.gauss(0.0, 1.0)
        d_ease = round(3.2 + 0.80 * latent + rng.gauss(0.0, 0.45), 4)
        d_price = round(3.1 + 0.70 * latent + rng.gauss(0.0, 0.50), 4)
        d_deliv = round(3.3 + 0.75 * latent + rng.gauss(0.0, 0.48), 4)
        d_noise = round(3.0 + rng.gauss(0.0, 1.0), 4)
        y_rep = round(2.5 + 0.42 * d_ease + 0.35 * d_price + 0.38 * d_deliv + rng.gauss(0.0, 0.40), 4)

        rows.append({
            "answers": {
                "respondent_id": i + 1,
                "duration_sec": round(195.0 + rng.gauss(0.0, 25.0), 2),
                "dim_ease": None if i >= miss_start else d_ease,
                "dim_price": d_price,
                "dim_delivery": d_deliv,
                "dim_noise": d_noise,
                "repurchase_y": y_rep,
                "open_interview": f"{PII_CANARY}_quote_{i}",
            },
            "visibility": dict(vis),
        })

    return build_inline_sandbox(
        title="湖州社区老年助餐混合方法与多重检验调查",
        questions=questions,
        rows=rows,
        classification=classification,
        ref="inline:wave42-fdr-triangulation",
    )


def _sample_triangulation_links(*, include_divergence: bool = False) -> list[dict[str, Any]]:
    return [
        {
            "axial_code": "A1",
            "open_codes_summary": "字体放大、语音播报免繁琐绑定",
            "axial_category": "适老交互零门槛感知",
            "selective_core": "低摩擦信任—准点品质—持续复购协同机制",
            "interview_mention_count": 16,
            "interview_total_count": 18,
            "qualitative_direction": "positive",
            "construct_name": "适老交互便捷感知",
            "quant_path_label": "适老交互便捷感知 -> 持续复购意愿",
            "quant_effect": 0.384,
            "effect_metric": "beta",
            "t_stat": 6.52,
            "p_value": 0.00001,
            "governance_target": "由民政养老科牵头上线社区大字极简终端与人工代办窗口",
        },
        {
            "axial_code": "A2",
            "open_codes_summary": "补贴档位清晰、扣费账单当场可查",
            "axial_category": "阶梯餐补规则透明度",
            "selective_core": "低摩擦信任—准点品质—持续复购协同机制",
            "interview_mention_count": 15,
            "interview_total_count": 18,
            "qualitative_direction": "positive",
            "construct_name": "阶梯餐补价格透明",
            "quant_path_label": "阶梯餐补价格透明 -> 持续复购意愿",
            "quant_effect": 0.296,
            "effect_metric": "beta",
            "t_stat": 5.14,
            "p_value": 0.00008,
            "governance_target": "在社区长者食堂张贴分龄餐补水牌并附每餐明细小票",
        },
        {
            "axial_code": "A3",
            "open_codes_summary": "阴雨天送餐保温盒不凉、准点送达",
            "axial_category": "热链准点履约可靠性",
            "selective_core": "低摩擦信任—准点品质—持续复购协同机制",
            "interview_mention_count": 14,
            "interview_total_count": 18,
            "qualitative_direction": "positive",
            "construct_name": "热链准点履约质量",
            "quant_path_label": "热链准点履约质量 -> 持续复购意愿",
            "quant_effect": 0.092 if include_divergence else 0.245,
            "effect_metric": "beta",
            "t_stat": 1.78 if include_divergence else 4.28,
            "p_value": 0.078 if include_divergence else 0.00024,
            "governance_target": "配置片区保温骑手网格与超时 15 分钟预警复盘机制",
        },
        {
            "axial_code": "A4",
            "open_codes_summary": "高自付金额引发节俭老人犹豫退订",
            "axial_category": "自付经济负担顾虑",
            "selective_core": "低摩擦信任—准点品质—持续复购协同机制",
            "interview_mention_count": 12,
            "interview_total_count": 18,
            "qualitative_direction": "negative",
            "construct_name": "自付餐费敏感度",
            "quant_path_label": "自付餐费敏感度 -> 持续复购意愿",
            "quant_effect": 0.140 if include_divergence else -0.218,
            "effect_metric": "beta",
            "t_stat": 2.15 if include_divergence else -3.76,
            "p_value": 0.034 if include_divergence else 0.00042,
            "governance_target": "面向高龄低保对象设立每餐自付封顶保护线",
        },
    ]


# ==============================================================================
# 1. Benjamini-Hochberg FDR q-value, Holm & Storey pi_0 — 52 cases
# ==============================================================================


@pytest.mark.parametrize(
    "adj_case",
    (
        "textbook_six_hypothesis_stepup_bh_and_stepdown_holm",
        "monotonicity_along_sorted_ranks_guaranteed",
        "dominance_chain_praw_le_qbh_le_pholm_le_pbonf",
        "exact_tied_pvalues_receive_identical_qbh_and_pholm",
        "stable_tie_breaking_by_original_index",
        "storey_pi0_exact_formula_interior_value",
        "storey_pi0_clamped_at_lower_bound_005",
        "storey_pi0_clamped_at_upper_bound_100",
        "storey_qvalue_weakly_sharper_than_bh_when_pi0_lt_1",
        "boundary_zero_and_one_pvalues_handled_exact",
        "custom_storey_lambda_and_pi0_bounds_respected",
        "invalid_inputs_fast_fail_cleanly",
    ),
)
def test_compute_bh_and_holm_adjusted_values_invariants(adj_case: str) -> None:
    if adj_case == "textbook_six_hypothesis_stepup_bh_and_stepdown_holm":
        p_in = [0.001, 0.008, 0.039, 0.041, 0.240, 0.720]
        res = compute_bh_and_holm_adjusted_values(p_in)
        # Rank 1..6: m=6 -> raw BH: [0.006, 0.024, 0.078, 0.0615, 0.288, 0.720] -> step-up min gives q[2]=q[3]=0.0615!
        assert res["q_values_bh"][0] == pytest.approx(0.006, abs=1e-12)
        assert res["q_values_bh"][1] == pytest.approx(0.024, abs=1e-12)
        assert res["q_values_bh"][2] == pytest.approx(0.0615, abs=1e-12)
        assert res["q_values_bh"][3] == pytest.approx(0.0615, abs=1e-12)
        assert res["p_values_holm"][0] == pytest.approx(0.006, abs=1e-12)
        assert res["p_values_holm"][1] == pytest.approx(0.040, abs=1e-12)
        assert res["p_values_holm"][2] == pytest.approx(0.156, abs=1e-12)
        assert res["p_values_holm"][3] == pytest.approx(0.156, abs=1e-12)
    elif adj_case == "monotonicity_along_sorted_ranks_guaranteed":
        rng = random.Random(20264210)
        p_in = [rng.random() ** 2 for _ in range(25)]
        res = compute_bh_and_holm_adjusted_values(p_in)
        s_idx = res["sorted_indices"]
        q_seq = [res["q_values_bh"][i] for i in s_idx]
        h_seq = [res["p_values_holm"][i] for i in s_idx]
        for k in range(len(s_idx) - 1):
            assert q_seq[k] <= q_seq[k + 1] + 1e-15
            assert h_seq[k] <= h_seq[k + 1] + 1e-15
    elif adj_case == "dominance_chain_praw_le_qbh_le_pholm_le_pbonf":
        p_in = [0.0004, 0.012, 0.028, 0.047, 0.19, 0.55, 0.88]
        res = compute_bh_and_holm_adjusted_values(p_in)
        for i, pv in enumerate(p_in):
            assert pv <= res["q_values_bh"][i] + 1e-15
            assert res["q_values_bh"][i] <= res["p_values_holm"][i] + 1e-15
            assert res["p_values_holm"][i] <= res["p_values_bonferroni"][i] + 1e-15
            assert res["p_values_bonferroni"][i] <= 1.0
    elif adj_case == "exact_tied_pvalues_receive_identical_qbh_and_pholm":
        p_in = [0.020, 0.020, 0.020, 0.350, 0.800]
        res = compute_bh_and_holm_adjusted_values(p_in)
        assert res["q_values_bh"][0] == res["q_values_bh"][1] == res["q_values_bh"][2]
        assert res["p_values_holm"][0] == res["p_values_holm"][1] == res["p_values_holm"][2]
    elif adj_case == "stable_tie_breaking_by_original_index":
        p_in = [0.05, 0.01, 0.05, 0.01]
        res = compute_bh_and_holm_adjusted_values(p_in)
        assert res["sorted_indices"] == [1, 3, 0, 2]
        assert res["ranks"] == [3, 1, 4, 2]
    elif adj_case == "storey_pi0_exact_formula_interior_value":
        # 2 out of 8 strictly > 0.5 -> pi0_raw = 2 / (8 * 0.5) = 0.50
        p_in = [0.001, 0.005, 0.02, 0.10, 0.25, 0.45, 0.62, 0.84]
        res = compute_bh_and_holm_adjusted_values(p_in, storey_lambda=0.50)
        assert res["pi0_raw"] == pytest.approx(0.50, abs=1e-12)
        assert res["pi0_hat"] == pytest.approx(0.50, abs=1e-12)
    elif adj_case == "storey_pi0_clamped_at_lower_bound_005":
        p_in = [0.001, 0.002, 0.004, 0.01, 0.03, 0.12]
        res = compute_bh_and_holm_adjusted_values(p_in, storey_lambda=0.50)
        assert res["pi0_raw"] == 0.0 and res["pi0_hat"] == pytest.approx(0.05, abs=1e-12)
    elif adj_case == "storey_pi0_clamped_at_upper_bound_100":
        p_in = [0.60, 0.70, 0.80, 0.90, 0.95, 0.99]
        res = compute_bh_and_holm_adjusted_values(p_in, storey_lambda=0.50)
        assert res["pi0_raw"] > 1.0 and res["pi0_hat"] == pytest.approx(1.0, abs=1e-12)
    elif adj_case == "storey_qvalue_weakly_sharper_than_bh_when_pi0_lt_1":
        p_in = [0.002, 0.015, 0.040, 0.120, 0.250, 0.750]
        res = compute_bh_and_holm_adjusted_values(p_in)
        assert res["pi0_hat"] < 1.0
        for q_st, q_bh in zip(res["q_values_storey"], res["q_values_bh"]):
            assert q_st == pytest.approx(res["pi0_hat"] * q_bh, abs=1e-12)
            assert q_st <= q_bh + 1e-15
    elif adj_case == "boundary_zero_and_one_pvalues_handled_exact":
        res = compute_bh_and_holm_adjusted_values([0.0, 0.5, 1.0])
        assert res["q_values_bh"][0] == 0.0 and res["p_values_holm"][0] == 0.0
        assert res["q_values_bh"][2] == 1.0 and res["p_values_holm"][2] == 1.0
    elif adj_case == "custom_storey_lambda_and_pi0_bounds_respected":
        res = compute_bh_and_holm_adjusted_values([0.001, 0.01, 0.02, 0.03], storey_lambda=0.40, pi0_bounds=(0.15, 0.92))
        assert res["pi0_hat"] == pytest.approx(0.15, abs=1e-12)
    else:
        with pytest.raises(ValueError, match="fdr_requires_at_least_two_hypotheses"):
            compute_bh_and_holm_adjusted_values([0.04])
        with pytest.raises(ValueError, match="invalid_fdr_raw_p_value"):
            compute_bh_and_holm_adjusted_values([0.02, 1.2])
        with pytest.raises(ValueError, match="invalid_fdr_storey_lambda"):
            compute_bh_and_holm_adjusted_values([0.02, 0.4], storey_lambda=0.95)
        with pytest.raises(ValueError, match="invalid_fdr_pi0_bounds"):
            compute_bh_and_holm_adjusted_values([0.02, 0.4], pi0_bounds=(0.8, 0.3))


@pytest.mark.parametrize(
    "fdr_case",
    (
        "marginal_false_positives_filtered_with_warning_code",
        "pure_null_family_emits_no_survived_and_high_pi0_warnings",
        "strong_signal_family_emits_multiplicity_robust_passed",
        "pairwise_4_columns_generates_exact_6_hypotheses",
        "pairwise_5_columns_generates_exact_10_hypotheses",
        "auto_variable_selection_skips_id_and_duration_columns",
        "listwise_complete_case_deletion_excludes_missing_rows",
        "module_wrapper_accepts_direct_hypothesis_list",
        "module_wrapper_accepts_raw_rows_with_variables",
        "module_wrapper_accepts_sandbox_instance",
        "volcano_points_ordered_by_rank_with_thresholds",
        "bh_largest_rejected_rank_and_critical_max_p_exact",
        "perfect_collinear_pair_caps_t_at_999_without_div_zero",
        "custom_alpha_010_expands_fdr_rejection_set",
        "deterministic_snapshot_id_and_result_hash",
        "snapshot_plot_roundtrip_renders_valid_svg",
    ),
)
def test_compute_multi_hypothesis_fdr_control_properties(fdr_case: str) -> None:
    if fdr_case == "marginal_false_positives_filtered_with_warning_code":
        hyps = [
            {"label": "核心路径1", "p_value": 0.0002, "effect_size": 0.42, "stat_value": 5.8},
            {"label": "核心路径2", "p_value": 0.0015, "effect_size": 0.33, "stat_value": 4.2},
            {"label": "边缘噪声1", "p_value": 0.038, "effect_size": 0.14, "stat_value": 2.1},
            {"label": "边缘噪声2", "p_value": 0.046, "effect_size": 0.12, "stat_value": 2.0},
            {"label": "无关路径1", "p_value": 0.32, "effect_size": 0.05, "stat_value": 1.0},
            {"label": "无关路径2", "p_value": 0.68, "effect_size": 0.02, "stat_value": 0.4},
            {"label": "无关路径3", "p_value": 0.81, "effect_size": -0.01, "stat_value": -0.2},
            {"label": "无关路径4", "p_value": 0.92, "effect_size": 0.005, "stat_value": 0.1},
        ]
        res = compute_multi_hypothesis_fdr_control(hyps)
        assert res["naive_significant_count"] == 4
        assert res["fdr_significant_count"] == 2
        assert res["false_positive_filtered_count"] == 2
        assert "FDR_NAIVE_SIGNIFICANCE_FILTERED" in res["diagnostics"]
    elif fdr_case == "pure_null_family_emits_no_survived_and_high_pi0_warnings":
        hyps = [{"label": f"零假设_{i}", "p_value": 0.55 + 0.06 * i} for i in range(6)]
        res = compute_multi_hypothesis_fdr_control(hyps)
        assert res["fdr_significant_count"] == 0 and res["pi0_hat"] == pytest.approx(1.0)
        assert "FDR_NO_HYPOTHESIS_SURVIVED_BH" in res["diagnostics"]
        assert "FDR_HIGH_PI0_NULL_PROPORTION" in res["diagnostics"]
    elif fdr_case == "strong_signal_family_emits_multiplicity_robust_passed":
        hyps = [{"label": f"强信号_{i}", "p_value": 0.0001 * (i + 1), "effect_size": 0.40} for i in range(6)]
        res = compute_multi_hypothesis_fdr_control(hyps)
        assert res["naive_significant_count"] == 6 and res["fdr_significant_count"] == 6
        assert "FDR_MULTIPLICITY_ROBUST_PASSED" in res["diagnostics"]
    elif fdr_case == "pairwise_4_columns_generates_exact_6_hypotheses":
        sb = _make_wave42_sandbox(n=100)
        res = sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]).data
        assert res["m"] == 6 and res["fdr_significant_count"] == 6
    elif fdr_case == "pairwise_5_columns_generates_exact_10_hypotheses":
        sb = _make_wave42_sandbox(n=120)
        res = sb.compute_multi_hypothesis_fdr_control(
            variables=["dim_ease", "dim_price", "dim_delivery", "dim_noise", "repurchase_y"]
        ).data
        assert res["m"] == 10 and res["fdr_significant_count"] >= 6
    elif fdr_case == "auto_variable_selection_skips_id_and_duration_columns":
        sb = _make_wave42_sandbox(n=90)
        res = sb.compute_multi_hypothesis_fdr_control().data
        assert res["params"]["variables"] == ["dim_ease", "dim_price", "dim_delivery", "dim_noise", "repurchase_y"]
        assert res["m"] == 10
    elif fdr_case == "listwise_complete_case_deletion_excludes_missing_rows":
        sb = _make_wave42_sandbox(n=100, missing_count=12)
        res = sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "repurchase_y"]).data
        assert res["n_effective"] == 88 and res["excluded_count"] == 12
    elif fdr_case == "module_wrapper_accepts_direct_hypothesis_list":
        res = run_multi_hypothesis_fdr_control([{"label": "A", "p_value": 0.002}, {"label": "B", "p_value": 0.04}])
        assert res["m"] == 2 and res["fdr_significant_count"] == 2
    elif fdr_case == "module_wrapper_accepts_raw_rows_with_variables":
        sb = _make_wave42_sandbox(n=80)
        raw_rows = [{k: v for k, v in r.answers.items() if k != "open_interview"} for r in sb.active_rows]
        res = compute_multi_hypothesis_fdr_control(raw_rows, variables=["dim_ease", "dim_price", "repurchase_y"])
        assert res["m"] == 3 and res["n_effective"] == 80
    elif fdr_case == "module_wrapper_accepts_sandbox_instance":
        sb = _make_wave42_sandbox(n=80)
        res = compute_multi_hypothesis_fdr_control(sb, variables=["dim_ease", "dim_price", "repurchase_y"])
        assert len(sb.receipts) == 1 and res["m"] == 3
    elif fdr_case == "volcano_points_ordered_by_rank_with_thresholds":
        sb = _make_wave42_sandbox(n=90)
        pts = sb.compute_multi_hypothesis_fdr_control().data["step_up_volcano_points"]
        assert [p["rank"] for p in pts] == list(range(1, 11))
        assert all(p["bh_critical_threshold"] >= p["bonferroni_threshold"] - 1e-12 for p in pts)
    elif fdr_case == "bh_largest_rejected_rank_and_critical_max_p_exact":
        hyps = [
            {"label": "H1", "p_value": 0.005},
            {"label": "H2", "p_value": 0.018},
            {"label": "H3", "p_value": 0.029},
            {"label": "H4", "p_value": 0.250},
        ]
        res = compute_multi_hypothesis_fdr_control(hyps, alpha=0.05)
        assert res["bh_largest_rejected_rank"] == 3
        assert res["bh_critical_max_p"] == pytest.approx(0.0375, abs=1e-9)
    elif fdr_case == "perfect_collinear_pair_caps_t_at_999_without_div_zero":
        cols = [[float(i) for i in range(20)], [2.0 * float(i) + 1.0 for i in range(20)], [float(i % 5) for i in range(20)]]
        out = compute_pairwise_correlation_fdr_from_columns(cols, ["X1", "X2", "X3"])
        assert out["hypotheses"][0]["stat_value"] == pytest.approx(999.0)
        assert out["hypotheses"][0]["p_value"] == 0.0
    elif fdr_case == "custom_alpha_010_expands_fdr_rejection_set":
        hyps = [{"label": "H1", "p_value": 0.002}, {"label": "H2", "p_value": 0.045}, {"label": "H3", "p_value": 0.062}]
        r05 = compute_multi_hypothesis_fdr_control(hyps, alpha=0.05)
        r10 = compute_multi_hypothesis_fdr_control(hyps, alpha=0.10)
        assert r10["fdr_significant_count"] > r05["fdr_significant_count"]
    elif fdr_case == "deterministic_snapshot_id_and_result_hash":
        sb1 = _make_wave42_sandbox(n=85, seed=777)
        sb2 = _make_wave42_sandbox(n=85, seed=777)
        r1 = sb1.run_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "repurchase_y"]).data
        r2 = sb2.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "repurchase_y"]).data
        assert r1["snapshot_id"] == r2["snapshot_id"] and r1["result_hash"] == r2["result_hash"]
    else:
        sb = _make_wave42_sandbox(n=95)
        rec = sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]).data
        script, data_payload = build_snapshot_plot_script(rec)
        svg_res = execute_sandbox_plot(script, data_payload)
        assert svg_res["audit"]["passed"] is True
        if hasattr(plot_sandbox_mod, "plot_fdr_bh_stepup_volcano"):
            direct_svg = plot_sandbox_mod.plot_fdr_bh_stepup_volcano(rec)
            assert direct_svg["audit"]["passed"] is True and direct_svg["audit"]["overlapCount"] == 0


@pytest.mark.parametrize(
    "fdr_err",
    (
        "fewer_than_2_hypotheses_rejected",
        "more_than_200_hypotheses_rejected",
        "non_dict_hypothesis_rejected",
        "invalid_alpha_rejected",
        "fewer_than_3_columns_rejected",
        "more_than_15_columns_rejected",
        "duplicate_variables_rejected",
        "unknown_variable_rejected",
        "insufficient_complete_rows_under_12_rejected",
        "zero_variance_column_rejected",
        "open_text_column_blocked_by_privacy_guard",
        "mismatched_column_lengths_rejected",
    ),
)
def test_fdr_fast_fail_and_privacy_guards(fdr_err: str) -> None:
    sb = _make_wave42_sandbox(n=60)
    if fdr_err == "fewer_than_2_hypotheses_rejected":
        with pytest.raises(ValueError, match="fdr_hypotheses_must_be_2_to_200_items"):
            sb.compute_multi_hypothesis_fdr_control([{"label": "H1", "p_value": 0.02}])
    elif fdr_err == "more_than_200_hypotheses_rejected":
        with pytest.raises(ValueError, match="fdr_hypotheses_must_be_2_to_200_items"):
            sb.compute_multi_hypothesis_fdr_control([{"label": f"H{i}", "p_value": 0.1} for i in range(201)])
    elif fdr_err == "non_dict_hypothesis_rejected":
        with pytest.raises(ValueError, match="fdr_hypothesis_must_be_dict"):
            sb.compute_multi_hypothesis_fdr_control([{"label": "H1", "p_value": 0.01}, "bad"])  # type: ignore[list-item]
    elif fdr_err == "invalid_alpha_rejected":
        with pytest.raises(ValueError, match="invalid_fdr_alpha"):
            sb.compute_multi_hypothesis_fdr_control([{"label": "H1", "p_value": 0.01}, {"label": "H2", "p_value": 0.2}], alpha=0.5)
    elif fdr_err == "fewer_than_3_columns_rejected":
        with pytest.raises(ValueError, match="fdr_columns_must_be_3_to_15_variables"):
            sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price"])
    elif fdr_err == "more_than_15_columns_rejected":
        with pytest.raises(ValueError, match="fdr_columns_must_be_3_to_15_variables"):
            sb.compute_multi_hypothesis_fdr_control(variables=[f"v{i}" for i in range(16)])
    elif fdr_err == "duplicate_variables_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_fdr"):
            sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_ease", "dim_price"])
    elif fdr_err == "unknown_variable_rejected":
        with pytest.raises(ValueError, match="unknown_variable"):
            sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "ghost_col"])
    elif fdr_err == "insufficient_complete_rows_under_12_rejected":
        sb_tiny = _make_wave42_sandbox(n=11)
        with pytest.raises(ValueError, match="insufficient_rows_for_fdr_columns"):
            sb_tiny.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "repurchase_y"])
    elif fdr_err == "zero_variance_column_rejected":
        const_cols = [[1.0] * 20, [float(i) for i in range(20)], [float(i * 2) for i in range(20)]]
        with pytest.raises(ValueError, match="zero_variance_column_in_fdr"):
            compute_pairwise_correlation_fdr_from_columns(const_cols)
    elif fdr_err == "open_text_column_blocked_by_privacy_guard":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "open_interview"])
    else:
        with pytest.raises(ValueError, match="fdr_column_length_mismatch"):
            compute_pairwise_correlation_fdr_from_columns([[1.0, 2.0], [1.0, 2.0, 3.0], [1.0, 2.0]])


@pytest.mark.parametrize(
    "fdr_hyg",
    (
        "snapshot_method_slug_is_fdr_multiplicity",
        "classification_mapping_preserved",
        "seven_column_booktabs_table_with_summary_row",
        "spaced_students_t_in_pairwise_table_rows",
        "six_numeric_metrics_exported",
        "variables_populated_in_snapshot",
        "summary_chinese_prose_clean",
        "non_causal_interpretation_filtered_clean",
        "non_causal_interpretation_unfiltered_clean",
        "extreme_p_and_q_formatted_as_lt_0001_never_zero",
        "zero_tech_jargon_or_brackets_across_snapshot",
        "zero_pii_canary_leak_anywhere",
    ),
)
def test_fdr_snapshot_and_prose_hygiene(fdr_hyg: str) -> None:
    cls_m = "simulated" if fdr_hyg == "classification_mapping_preserved" else "actual"
    sb = _make_wave42_sandbox(n=110, classification=cls_m)
    if fdr_hyg == "non_causal_interpretation_filtered_clean":
        rec = sb.compute_multi_hypothesis_fdr_control([
            {"label": "强关联", "p_value": 0.00001, "effect_size": 0.45, "stat_value": 6.1},
            {"label": "假阳性边缘项", "p_value": 0.044, "effect_size": 0.13, "stat_value": 2.03},
            {"label": "背景噪声A", "p_value": 0.52, "effect_size": 0.04, "stat_value": 0.65},
            {"label": "背景噪声B", "p_value": 0.78, "effect_size": 0.02, "stat_value": 0.28},
        ]).data
    else:
        rec = sb.compute_multi_hypothesis_fdr_control(
            variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]
        ).data
    snaps = export_registered_results(sb)
    snap = snaps[0]

    if fdr_hyg == "snapshot_method_slug_is_fdr_multiplicity":
        assert snap["method"] == "fdr-multiplicity"
        assert sb.export_registered_results()[0]["method"] == "fdr-multiplicity"
    elif fdr_hyg == "classification_mapping_preserved":
        assert snap["classification"] == "simulated"
    elif fdr_hyg == "seven_column_booktabs_table_with_summary_row":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 7
    elif fdr_hyg == "spaced_students_t_in_pairwise_table_rows":
        assert "Student's t = " in str(snap["rows"][0][1])
    elif fdr_hyg == "six_numeric_metrics_exported":
        assert len(snap["metrics"]) == 6
    elif fdr_hyg == "variables_populated_in_snapshot":
        assert snap["variables"] == ["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]
    elif fdr_hyg == "summary_chinese_prose_clean":
        _assert_wave42_prose_hygiene(rec["summary"])
    elif fdr_hyg in ("non_causal_interpretation_filtered_clean", "non_causal_interpretation_unfiltered_clean"):
        _assert_wave42_prose_hygiene(snap["nonCausalInterpretation"])
    elif fdr_hyg == "extreme_p_and_q_formatted_as_lt_0001_never_zero":
        assert rec["results_by_rank"][0]["p_formatted"] == "p < 0.0001"
        assert rec["results_by_rank"][0]["q_formatted_bh"] == "p < 0.0001"
    elif fdr_hyg == "zero_tech_jargon_or_brackets_across_snapshot":
        blob = json.dumps(snap, ensure_ascii=False)
        assert not _TECH_JARGON_RE.search(blob)
        assert not _FORBIDDEN_BRACKET_RE.search(blob)
    else:
        assert PII_CANARY not in json.dumps(rec, ensure_ascii=False)
        assert PII_CANARY not in json.dumps(snap, ensure_ascii=False)


# ==============================================================================
# 2. Qualitative 3-Level Coding x Quantitative Path Triangulation — 50 cases
# ==============================================================================


@pytest.mark.parametrize(
    "unit_case",
    (
        "cohens_kappa_perfect_agreement_returns_one",
        "cohens_kappa_known_2x2_hand_calculation",
        "cohens_kappa_known_4_category_axial_coding",
        "cohens_kappa_worse_than_chance_negative",
        "cohens_kappa_invalid_inputs_fast_fail",
        "concordance_strong_convergence_positive",
        "concordance_strong_convergence_negative",
        "concordance_boundary_complementary_marginal_fdr",
        "concordance_boundary_complementary_moderate_effect_nonsig_p",
        "concordance_divergent_opposite_direction_despite_tiny_q",
        "concordance_divergent_null_tiny_effect",
        "concordance_exact_zero_effect_is_divergent",
    ),
)
def test_cohens_kappa_and_concordance_classifier_invariants(unit_case: str) -> None:
    if unit_case == "cohens_kappa_perfect_agreement_returns_one":
        r = compute_cohens_kappa_from_ratings(["A1", "A2", "A3", "A1", "A4", "A2"], ["A1", "A2", "A3", "A1", "A4", "A2"])
        assert r["kappa"] == pytest.approx(1.0, abs=1e-12) and r["category_count"] == 4
    elif unit_case == "cohens_kappa_known_2x2_hand_calculation":
        # n=10: 4 (A,A), 4 (B,B), 1 (A,B), 1 (B,A) -> p_o = 0.8, p_e = 0.5*0.5 + 0.5*0.5 = 0.5 -> kappa = 0.60
        ca = ["A", "A", "A", "A", "B", "B", "B", "B", "A", "B"]
        cb = ["A", "A", "A", "A", "B", "B", "B", "B", "B", "A"]
        r = compute_cohens_kappa_from_ratings(ca, cb)
        assert r["observed_agreement"] == pytest.approx(0.80, abs=1e-12)
        assert r["expected_agreement"] == pytest.approx(0.50, abs=1e-12)
        assert r["kappa"] == pytest.approx(0.60, abs=1e-12)
    elif unit_case == "cohens_kappa_known_4_category_axial_coding":
        ca = ["A1", "A1", "A2", "A2", "A3", "A3", "A4", "A4", "A1", "A2"]
        cb = ["A1", "A1", "A2", "A2", "A3", "A3", "A4", "A4", "A1", "A3"]
        r = compute_cohens_kappa_from_ratings(ca, cb)
        assert 0.85 < r["kappa"] < 0.90
    elif unit_case == "cohens_kappa_worse_than_chance_negative":
        ca = ["A", "A", "A", "B", "B", "B"]
        cb = ["B", "B", "B", "A", "A", "A"]
        assert compute_cohens_kappa_from_ratings(ca, cb)["kappa"] < 0.0
    elif unit_case == "cohens_kappa_invalid_inputs_fast_fail":
        with pytest.raises(ValueError, match="cohens_kappa_requires_equal_lists_at_least_5"):
            compute_cohens_kappa_from_ratings(["A", "B"], ["A", "B"])
        with pytest.raises(ValueError, match="cohens_kappa_blank_category_not_allowed"):
            compute_cohens_kappa_from_ratings(["A", "", "B", "A", "B"], ["A", "B", "B", "A", "B"])
        with pytest.raises(ValueError, match="cohens_kappa_requires_at_least_2_categories"):
            compute_cohens_kappa_from_ratings(["A"] * 6, ["A"] * 6)
    elif unit_case == "concordance_strong_convergence_positive":
        c = classify_triangulation_concordance("positive", 0.28, 0.0004, 0.0016)
        assert c["concordance_code"] == "strong_convergence" and c["concordance_label"] == "强收敛互证"
    elif unit_case == "concordance_strong_convergence_negative":
        c = classify_triangulation_concordance("negative", -0.22, 0.001, 0.003)
        assert c["concordance_code"] == "strong_convergence" and c["direction_matched"] is True
    elif unit_case == "concordance_boundary_complementary_marginal_fdr":
        c = classify_triangulation_concordance("positive", 0.14, 0.032, 0.068)
        assert c["concordance_code"] == "boundary_complementary" and c["concordance_label"] == "边界互补修正"
    elif unit_case == "concordance_boundary_complementary_moderate_effect_nonsig_p":
        c = classify_triangulation_concordance("positive", 0.095, 0.082, 0.140)
        assert c["concordance_code"] == "boundary_complementary"
    elif unit_case == "concordance_divergent_opposite_direction_despite_tiny_q":
        c = classify_triangulation_concordance("negative", 0.35, 0.0001, 0.0002)
        assert c["direction_matched"] is False and c["concordance_code"] == "divergent_followup"
    elif unit_case == "concordance_divergent_null_tiny_effect":
        c = classify_triangulation_concordance("positive", 0.03, 0.54, 0.68)
        assert c["concordance_code"] == "divergent_followup" and c["concordance_label"] == "待追踪分歧"
    else:
        c = classify_triangulation_concordance("positive", 0.0, 0.99, 0.99)
        assert c["direction_matched"] is False and c["concordance_code"] == "divergent_followup"


@pytest.mark.parametrize(
    "tri_case",
    (
        "four_strong_links_achieve_100pct_concordance_and_pass",
        "mixed_links_classify_strong_complementary_and_divergent",
        "live_dual_coder_ratings_compute_kappa_and_low_kappa_warning",
        "unsaturated_holdout_new_codes_emits_unsaturation_warning",
        "auto_bh_qvalue_computed_when_omitted_vs_explicit_honored",
        "live_sandbox_predictor_outcome_pairs_auto_compute_r_t_p",
        "all_three_effect_metrics_r_beta_cohens_d_formatted",
        "interview_mention_share_formatting_variants",
        "module_wrapper_accepts_direct_links_without_rows",
        "module_wrapper_accepts_raw_rows_for_live_pairs",
        "module_wrapper_accepts_sandbox_instance",
        "planted_trap_benchmark_live_triangulation_integration",
        "deterministic_snapshot_id_and_result_hash",
        "snapshot_plot_roundtrip_renders_valid_svg",
    ),
)
def test_compute_mixed_methods_triangulation_properties(tri_case: str) -> None:
    if tri_case == "four_strong_links_achieve_100pct_concordance_and_pass":
        res = compute_mixed_methods_triangulation(_sample_triangulation_links(include_divergence=False), cohens_kappa=0.86)
        assert res["strong_convergence_count"] == 4
        assert res["concordance_rate"] == pytest.approx(1.0)
        assert res["triangulation_passed"] is True
        assert "TRIANGULATION_CONCORDANCE_PASSED" in res["diagnostics"]
    elif tri_case == "mixed_links_classify_strong_complementary_and_divergent":
        res = compute_mixed_methods_triangulation(_sample_triangulation_links(include_divergence=True), cohens_kappa=0.84)
        assert res["strong_convergence_count"] == 2
        assert res["boundary_complementary_count"] == 1
        assert res["divergent_followup_count"] == 1
        assert res["concordance_rate"] == pytest.approx(0.75)
        assert "TRIANGULATION_QUAL_QUANT_DIVERGENCE" in res["diagnostics"]
    elif tri_case == "live_dual_coder_ratings_compute_kappa_and_low_kappa_warning":
        ca = ["A1", "A2", "A3", "A4", "A1", "A2", "A3", "A4", "A1", "A2"]
        cb = ["A1", "A2", "A1", "A3", "A1", "A4", "A3", "A2", "A1", "A2"]
        res = compute_mixed_methods_triangulation(
            _sample_triangulation_links(), coder_a_ratings=ca, coder_b_ratings=cb
        )
        assert res["cohens_kappa"] < 0.75 and res["kappa_passed"] is False
        assert "TRIANGULATION_COHENS_KAPPA_BELOW_075" in res["diagnostics"]
    elif tri_case == "unsaturated_holdout_new_codes_emits_unsaturation_warning":
        res = compute_mixed_methods_triangulation(
            _sample_triangulation_links(), saturation_holdout_count=4, saturation_new_codes=2
        )
        assert res["theoretical_saturation_passed"] is False
        assert res["triangulation_passed"] is False
        assert "TRIANGULATION_THEORETICAL_UNSATURATED" in res["diagnostics"]
    elif tri_case == "auto_bh_qvalue_computed_when_omitted_vs_explicit_honored":
        links = _sample_triangulation_links()
        links[0]["q_value_bh"] = 0.012345
        res = compute_mixed_methods_triangulation(links)
        assert res["evaluated_links"][0]["q_value_bh"] == pytest.approx(0.012345, abs=1e-9)
        assert res["evaluated_links"][1]["q_value_bh"] > 0.0
    elif tri_case == "live_sandbox_predictor_outcome_pairs_auto_compute_r_t_p":
        sb = _make_wave42_sandbox(n=110)
        live_links = [
            {
                "axial_code": "A1",
                "axial_category": "适老交互便捷",
                "qualitative_direction": "positive",
                "construct_name": "适老交互便捷感知",
                "predictor": "dim_ease",
                "outcome": "repurchase_y",
            },
            {
                "axial_code": "A2",
                "axial_category": "阶梯餐补透明",
                "qualitative_direction": "positive",
                "construct_name": "阶梯餐补价格透明",
                "predictor": "dim_price",
                "outcome": "repurchase_y",
            },
            {
                "axial_code": "A3",
                "axial_category": "热链履约准点",
                "qualitative_direction": "positive",
                "construct_name": "热链准点履约质量",
                "predictor": "dim_delivery",
                "outcome": "repurchase_y",
            },
        ]
        res = sb.compute_mixed_methods_triangulation(live_links).data
        assert res["strong_convergence_count"] == 3 and res["triangulation_passed"] is True
    elif tri_case == "all_three_effect_metrics_r_beta_cohens_d_formatted":
        links = _sample_triangulation_links()[:3]
        links[0]["effect_metric"] = "r"
        links[1]["effect_metric"] = "beta"
        links[2]["effect_metric"] = "d"
        res = compute_mixed_methods_triangulation(links)
        rows_txt = "\n".join(str(r[3]) for r in res["table"]["rows"][:3])
        assert "r = " in rows_txt and "β = " in rows_txt and "Cohen's d = " in rows_txt
    elif tri_case == "interview_mention_share_formatting_variants":
        links = _sample_triangulation_links()[:3]
        links[1].pop("interview_total_count")
        links[2].pop("interview_mention_count")
        links[2].pop("interview_total_count")
        res = compute_mixed_methods_triangulation(links)
        assert "88.9%" in res["evaluated_links"][0]["mention_share_text"]
        assert "提及 15 人次" == res["evaluated_links"][1]["mention_share_text"]
        assert "高频核心范畴" == res["evaluated_links"][2]["mention_share_text"]
    elif tri_case == "module_wrapper_accepts_direct_links_without_rows":
        res = run_mixed_methods_triangulation(_sample_triangulation_links())
        assert res["link_count"] == 4 and res["triangulation_passed"] is True
    elif tri_case == "module_wrapper_accepts_raw_rows_for_live_pairs":
        sb = _make_wave42_sandbox(n=80)
        raw_rows = [{k: v for k, v in r.answers.items() if k != "open_interview"} for r in sb.active_rows]
        res = compute_mixed_methods_triangulation(
            raw_rows,
            [
                {"axial_category": "便捷性", "qualitative_direction": "positive", "construct_name": "便捷感知", "predictor": "dim_ease", "outcome": "repurchase_y"},
                {"axial_category": "价格透明", "qualitative_direction": "positive", "construct_name": "价格透明", "predictor": "dim_price", "outcome": "repurchase_y"},
            ],
        )
        assert res["strong_convergence_count"] == 2
    elif tri_case == "module_wrapper_accepts_sandbox_instance":
        sb = _make_wave42_sandbox(n=80)
        res = compute_mixed_methods_triangulation(sb, _sample_triangulation_links())
        assert len(sb.receipts) == 1 and res["link_count"] == 4
    elif tri_case == "planted_trap_benchmark_live_triangulation_integration":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        res = sb.compute_mixed_methods_triangulation([
            {"axial_category": "适老易用性", "qualitative_direction": "positive", "construct_name": "语音易用度", "predictor": "tech_ease", "outcome": "adopt_intention"},
            {"axial_category": "财政餐补支持", "qualitative_direction": "positive", "construct_name": "补贴覆盖感", "predictor": "subsidy_support", "outcome": "adopt_intention"},
        ]).data
        assert res["strong_convergence_count"] == 2
    elif tri_case == "deterministic_snapshot_id_and_result_hash":
        sb1 = _make_wave42_sandbox(n=70, seed=888)
        sb2 = _make_wave42_sandbox(n=70, seed=888)
        r1 = sb1.run_mixed_methods_triangulation(_sample_triangulation_links()).data
        r2 = sb2.compute_mixed_methods_triangulation(_sample_triangulation_links()).data
        assert r1["snapshot_id"] == r2["snapshot_id"] and r1["result_hash"] == r2["result_hash"]
    else:
        sb = _make_wave42_sandbox(n=80)
        rec = sb.compute_mixed_methods_triangulation(_sample_triangulation_links()).data
        script, data_payload = build_snapshot_plot_script(rec)
        svg_res = execute_sandbox_plot(script, data_payload)
        assert svg_res["audit"]["passed"] is True
        if hasattr(plot_sandbox_mod, "plot_mixed_methods_triangulation_concordance"):
            direct_svg = plot_sandbox_mod.plot_mixed_methods_triangulation_concordance(rec)
            assert direct_svg["audit"]["passed"] is True and direct_svg["audit"]["overlapCount"] == 0


@pytest.mark.parametrize(
    "tri_err",
    (
        "fewer_than_2_links_rejected",
        "more_than_20_links_rejected",
        "non_dict_link_rejected",
        "invalid_qualitative_direction_rejected",
        "missing_or_nan_quant_effect_rejected",
        "out_of_range_p_value_rejected",
        "invalid_alpha_rejected",
        "out_of_range_cohens_kappa_rejected",
        "invalid_holdout_count_rejected",
        "negative_saturation_new_codes_rejected",
        "colliding_predictor_and_outcome_rejected",
        "open_text_variable_blocked_by_privacy_guard",
    ),
)
def test_triangulation_fast_fail_and_privacy_guards(tri_err: str) -> None:
    sb = _make_wave42_sandbox(n=60)
    base = _sample_triangulation_links()[:2]
    if tri_err == "fewer_than_2_links_rejected":
        with pytest.raises(ValueError, match="triangulation_requires_2_to_20_links"):
            sb.compute_mixed_methods_triangulation(base[:1])
    elif tri_err == "more_than_20_links_rejected":
        with pytest.raises(ValueError, match="triangulation_requires_2_to_20_links"):
            sb.compute_mixed_methods_triangulation(base * 11)
    elif tri_err == "non_dict_link_rejected":
        with pytest.raises(ValueError, match="triangulation_link_must_be_dict"):
            sb.compute_mixed_methods_triangulation([base[0], "invalid"])  # type: ignore[list-item]
    elif tri_err == "invalid_qualitative_direction_rejected":
        bad = [dict(base[0], qualitative_direction="neutral"), base[1]]
        with pytest.raises(ValueError, match="invalid_triangulation_qualitative_direction"):
            sb.compute_mixed_methods_triangulation(bad)
    elif tri_err == "missing_or_nan_quant_effect_rejected":
        bad = [dict(base[0], quant_effect=float("nan")), base[1]]
        with pytest.raises(ValueError, match="invalid_triangulation_quant_effect"):
            sb.compute_mixed_methods_triangulation(bad)
    elif tri_err == "out_of_range_p_value_rejected":
        bad = [dict(base[0], p_value=1.5), base[1]]
        with pytest.raises(ValueError, match="invalid_triangulation_p_value"):
            sb.compute_mixed_methods_triangulation(bad)
    elif tri_err == "invalid_alpha_rejected":
        with pytest.raises(ValueError, match="invalid_triangulation_alpha"):
            sb.compute_mixed_methods_triangulation(base, alpha=0.0)
    elif tri_err == "out_of_range_cohens_kappa_rejected":
        with pytest.raises(ValueError, match="invalid_triangulation_cohens_kappa"):
            sb.compute_mixed_methods_triangulation(base, cohens_kappa=1.2)
    elif tri_err == "invalid_holdout_count_rejected":
        with pytest.raises(ValueError, match="invalid_triangulation_holdout_count"):
            sb.compute_mixed_methods_triangulation(base, saturation_holdout_count=0)
    elif tri_err == "negative_saturation_new_codes_rejected":
        with pytest.raises(ValueError, match="invalid_triangulation_new_codes"):
            sb.compute_mixed_methods_triangulation(base, saturation_new_codes=-1)
    elif tri_err == "colliding_predictor_and_outcome_rejected":
        bad_live = [
            {"axial_category": "A", "qualitative_direction": "positive", "construct_name": "C1", "predictor": "dim_ease", "outcome": "dim_ease"},
            base[1],
        ]
        with pytest.raises(ValueError, match="distinct_variables_required_for_triangulation"):
            sb.compute_mixed_methods_triangulation(bad_live)
    else:
        bad_txt = [
            {"axial_category": "A", "qualitative_direction": "positive", "construct_name": "C1", "predictor": "open_interview", "outcome": "repurchase_y"},
            base[1],
        ]
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_mixed_methods_triangulation(bad_txt)


@pytest.mark.parametrize(
    "tri_hyg",
    (
        "snapshot_method_slug_is_mixed_triangulation",
        "classification_mapping_preserved",
        "seven_column_booktabs_table_structure",
        "spaced_cohens_kappa_and_students_t",
        "six_numeric_metrics_exported",
        "construct_variables_recorded_in_snapshot",
        "summary_chinese_prose_clean",
        "non_causal_interpretation_passed_clean",
        "non_causal_interpretation_divergent_clean",
        "extreme_q_formatted_as_lt_0001_never_zero",
        "zero_tech_jargon_or_brackets_across_snapshot",
        "zero_pii_canary_leak_anywhere",
    ),
)
def test_triangulation_snapshot_and_prose_hygiene(tri_hyg: str) -> None:
    cls_m = "simulated" if tri_hyg == "classification_mapping_preserved" else "actual"
    div_flag = tri_hyg == "non_causal_interpretation_divergent_clean"
    sb = _make_wave42_sandbox(n=90, classification=cls_m)
    rec = sb.compute_mixed_methods_triangulation(_sample_triangulation_links(include_divergence=div_flag)).data
    snaps = export_registered_results(sb)
    snap = snaps[0]

    if tri_hyg == "snapshot_method_slug_is_mixed_triangulation":
        assert snap["method"] == "mixed-triangulation"
        assert sb.export_registered_results()[0]["method"] == "mixed-triangulation"
    elif tri_hyg == "classification_mapping_preserved":
        assert snap["classification"] == "simulated"
    elif tri_hyg == "seven_column_booktabs_table_structure":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 5
    elif tri_hyg == "spaced_cohens_kappa_and_students_t":
        assert "Cohen's κ = " in rec["summary"]
        assert "Student's t = " in str(snap["rows"][0][3])
    elif tri_hyg == "six_numeric_metrics_exported":
        assert len(snap["metrics"]) == 6
    elif tri_hyg == "construct_variables_recorded_in_snapshot":
        assert len(snap["variables"]) == 4
    elif tri_hyg == "summary_chinese_prose_clean":
        _assert_wave42_prose_hygiene(rec["summary"])
    elif tri_hyg in ("non_causal_interpretation_passed_clean", "non_causal_interpretation_divergent_clean"):
        _assert_wave42_prose_hygiene(snap["nonCausalInterpretation"])
    elif tri_hyg == "extreme_q_formatted_as_lt_0001_never_zero":
        assert rec["evaluated_links"][0]["q_formatted_bh"] == "p < 0.0001"
    elif tri_hyg == "zero_tech_jargon_or_brackets_across_snapshot":
        blob = json.dumps(snap, ensure_ascii=False)
        assert not _TECH_JARGON_RE.search(blob)
        assert not _FORBIDDEN_BRACKET_RE.search(blob)
        assert not _CURLY_BRACE_RE.search(rec["summary"])
    else:
        assert PII_CANARY not in json.dumps(rec, ensure_ascii=False)
        assert PII_CANARY not in json.dumps(snap, ensure_ascii=False)


# ==============================================================================
# 3. Autonomous Suite, Milestone Gate, Replay & 12/14/16/18/20 Tiers — 30 cases
# ==============================================================================


class _ScriptedWave42Provider:
    def __init__(self, phase2_tool_calls: list[list[dict[str, Any]]]) -> None:
        self._phase2 = list(phase2_tool_calls)
        self._p2_idx = 0

    async def agent_step(
        self,
        cfg: dict[str, Any],
        key: str,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]],
        tool_choice: str = "auto",
        limit: int = 196608,
        timeout: int = 45,
    ) -> Any:
        sys_txt = str(messages[0].get("content") or "") if messages else ""
        if "Adversarial Reviewer" in sys_txt:
            if any(m.get("role") == "tool" for m in messages) or tool_choice == "none":
                return SimpleNamespace(
                    reasoning="已完成多重检验校正与混合方法三角互证快照复核。",
                    text=json.dumps(
                        {
                            "decision": "approve",
                            "summary": "BH-FDR 族系校正与质性定量 1:1 三角互证全部通过独立哈希核验。",
                            "findings": ["边缘假阳性已剥离，三级编码与量表路径收敛一致。"],
                        },
                        ensure_ascii=False,
                    ),
                    tool_calls=(),
                )
            ctx_m = re.search(r"<reviewer-context>\s*(\{.*?\})\s*</reviewer-context>", str(messages[1].get("content") or ""), re.S)
            snaps = json.loads(ctx_m.group(1)).get("snapshots", []) if ctx_m else []
            return SimpleNamespace(
                reasoning="核验统计快照哈希。",
                text="",
                tool_calls=(
                    SimpleNamespace(
                        id="rev_verify_w42",
                        name="verify_evidence_hashes",
                        arguments={"snapshot_ids": snaps},
                    ),
                ),
            )

        if self._p2_idx < len(self._phase2) and tool_choice != "none":
            batch = self._phase2[self._p2_idx]
            self._p2_idx += 1
            return SimpleNamespace(
                reasoning="执行多重比较 BH-FDR 校正与质性定量混合方法三角互证。",
                text="",
                tool_calls=tuple(
                    SimpleNamespace(id=f"tc_w42_{self._p2_idx}_{j}", name=c["name"], arguments=c["args"])
                    for j, c in enumerate(batch)
                ),
            )
        return SimpleNamespace(
            reasoning="收束实证探索结论。",
            text=json.dumps(
                {
                    "headline": "多重比较稳健校正与混合方法三角互证共同锁定老年助餐复购主驱机制",
                    "mechanism": "经 BH-FDR 控制假阳性并与深访三级编码互证后，适老便捷与价格透明核心路径高度收敛。",
                    "paradoxDetail": "外围噪声指标经多重校正剔除，避免伪显著结论误导资源投放。",
                    "scopeBoundary": "横截面观测样本条件统计关联，不构成随机对照实验外生因果识别。",
                },
                ensure_ascii=False,
            ),
            tool_calls=(),
        )

    async def complete(self, cfg: dict[str, Any], key: str, messages: list[dict[str, Any]], limit: int = 65536, **_: Any) -> str:
        return json.dumps(
            {
                "headline": "湖州社区老年助餐多重校正与混合方法互证核心发现",
                "mechanism": "定性主轴范畴与大样本 BH-FDR 稳健路径达成 1:1 互证。",
                "paradoxDetail": "多重检验校正有效过滤偶然显著噪声，聚焦稳健主效应。",
                "scopeBoundary": "非实验横截面条件关联，已同步报告 Storey π̂_0 与 Cohen's κ。",
            },
            ensure_ascii=False,
        )


@pytest.mark.parametrize(
    "orch_case",
    (
        "sandbox_tool_registry_remains_locked_at_21_keys",
        "all_six_snapshot_method_maps_preserve_exact_sizes",
        "fdr_filtered_and_no_survived_are_milestone_diagnostics",
        "triangulation_kappa_unsat_and_divergence_are_milestone_diagnostics",
        "milestone_action_for_fdr_alerts_clean_chinese",
        "milestone_action_for_triangulation_alerts_clean_chinese",
        "grand_finals_suite_executes_fdr_and_triangulation_together",
        "grand_finals_suite_combines_wave41_and_wave42_four_models",
        "autonomous_core_executes_fdr_and_triangulation_with_pivots",
        "milestone_gated_pauses_on_fdr_filtered_and_replays_cleanly",
        "milestone_gated_pauses_on_triangulation_divergence_and_replays_cleanly",
        "milestone_gated_pauses_on_low_kappa_and_replays_cleanly",
        "planted_trap_benchmark_end_to_end_fdr_and_triangulation_suite",
        "registered_results_combine_all_18_autonomous_method_slugs",
        "zero_raw_row_exfiltration_across_fdr_and_triangulation_receipts",
    ),
)
def test_autonomous_orchestration_milestone_and_replay_wave42(orch_case: str) -> None:
    if orch_case == "sandbox_tool_registry_remains_locked_at_21_keys":
        assert len(_make_wave42_sandbox(n=40).tool_registry()) == 21
    elif orch_case == "all_six_snapshot_method_maps_preserve_exact_sizes":
        assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
        assert len(MECHANISM_SNAPSHOT_METHOD_MAP) == 5
        assert len(PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP) == 2
        assert len(ROBUSTNESS_SNAPSHOT_METHOD_MAP) == 2
        assert len(RAKING_AIPW_SNAPSHOT_METHOD_MAP) == 2
        assert FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP == {
            "compute_multi_hypothesis_fdr_control": "fdr-multiplicity",
            "compute_mixed_methods_triangulation": "mixed-triangulation",
        }
    elif orch_case == "fdr_filtered_and_no_survived_are_milestone_diagnostics":
        for code in ("FDR_NAIVE_SIGNIFICANCE_FILTERED", "FDR_NO_HYPOTHESIS_SURVIVED_BH"):
            assert code in MILESTONE_DIAGNOSTIC_PREFIXES and _is_milestone_diagnostic(code)
    elif orch_case == "triangulation_kappa_unsat_and_divergence_are_milestone_diagnostics":
        for code in (
            "TRIANGULATION_COHENS_KAPPA_BELOW_075",
            "TRIANGULATION_THEORETICAL_UNSATURATED",
            "TRIANGULATION_QUAL_QUANT_DIVERGENCE",
        ):
            assert code in MILESTONE_DIAGNOSTIC_PREFIXES and _is_milestone_diagnostic(code)
    elif orch_case == "milestone_action_for_fdr_alerts_clean_chinese":
        act = _propose_milestone_action(["FDR_NAIVE_SIGNIFICANCE_FILTERED"])
        _assert_wave42_prose_hygiene(act)
        assert "FDR" in act and "Holm" in act
    elif orch_case == "milestone_action_for_triangulation_alerts_clean_chinese":
        act = _propose_milestone_action(["TRIANGULATION_COHENS_KAPPA_BELOW_075"])
        _assert_wave42_prose_hygiene(act)
        assert "Cohen's κ" in act and "三角互证" in act
    elif orch_case == "grand_finals_suite_executes_fdr_and_triangulation_together":
        sb = _make_wave42_sandbox(n=100)
        suite = run_grand_finals_empirical_suite(
            sb,
            fdr_variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"],
            triangulation_links=_sample_triangulation_links(),
        )
        assert len(suite["executed_snapshots"]) == 2
        assert len(suite["exhibits"]) == 20
        assert suite["exhibits"]["fdr_multiplicity"] is not None
        assert suite["exhibits"]["mixed_triangulation"] is not None
    elif orch_case == "grand_finals_suite_combines_wave41_and_wave42_four_models":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        suite = run_grand_finals_empirical_suite(
            sb,
            raking_margins={"region_tier": {"county_center": 0.45, "township": 0.55}},
            aipw_outcome="adopt_intention",
            aipw_treatment="living_mode",
            aipw_covariates=["tech_ease", "subsidy_support"],
            aipw_positive_code="cohabit",
            fdr_variables=["trust_1", "trust_2", "tech_ease", "adopt_intention"],
            triangulation_links=_sample_triangulation_links(),
        )
        assert len(suite["executed_snapshots"]) == 4
        methods = {r["method"] for r in suite["registered_results"]}
        assert {"raking-weights", "doubly-robust-aipw", "fdr-multiplicity", "mixed-triangulation"}.issubset(methods)
    elif orch_case == "autonomous_core_executes_fdr_and_triangulation_with_pivots":
        sb = _make_wave42_sandbox(n=100)
        prov = _ScriptedWave42Provider([
            [
                {
                    "name": "compute_multi_hypothesis_fdr_control",
                    "args": {"variables": ["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]},
                },
                {
                    "name": "compute_mixed_methods_triangulation",
                    "args": {"links": _sample_triangulation_links()},
                },
            ]
        ])
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-auto",
                goal="社区老年助餐多重比较校正与混合方法三角互证",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州老年助餐调查",
                provider=prov,
            )
        )
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"fdr-multiplicity", "mixed-triangulation"}.issubset(methods)
        pivots = [t["pivotTaken"] for t in view["reasoningTrace"] if t.get("pivotTaken")]
        assert any("FDR" in p for p in pivots) and any("三角互证" in p for p in pivots)
    elif orch_case == "milestone_gated_pauses_on_fdr_filtered_and_replays_cleanly":
        sb1 = _make_wave42_sandbox(n=90)
        saved_cps: list[dict[str, Any]] = []
        hyps_fp = [
            {"label": "主路径", "p_value": 0.0002},
            {"label": "边缘假阳性", "p_value": 0.043},
            {"label": "噪声1", "p_value": 0.45},
            {"label": "噪声2", "p_value": 0.78},
        ]
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-ms-fdr",
                goal="多重假设假阳性过滤审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州调查",
                provider=_ScriptedWave42Provider([[{"name": "compute_multi_hypothesis_fdr_control", "args": {"hypotheses": hyps_fp}}]]),
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "FDR_NAIVE_SIGNIFICANCE_FILTERED" in paused["pendingMilestone"]["detectedDiagnostics"]

        sb2 = _make_wave42_sandbox(n=90)
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-ms-fdr",
                goal="多重假设假阳性过滤审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb2,
                dataset_title="湖州调查",
                provider=_ScriptedWave42Provider([]),
                resume_state=saved_cps[-1],
                steering_note="严格剔除未通过 BH-FDR 校正的边缘路径。",
            )
        )
        assert done["status"] == "completed"
        assert any(r["method"] == "fdr-multiplicity" for r in done["registeredResults"])
    elif orch_case == "milestone_gated_pauses_on_triangulation_divergence_and_replays_cleanly":
        sb1 = _make_wave42_sandbox(n=90)
        saved_cps = []
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-ms-tri",
                goal="定性定量分歧审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州调查",
                provider=_ScriptedWave42Provider([
                    [{"name": "compute_mixed_methods_triangulation", "args": {"links": _sample_triangulation_links(include_divergence=True)}}]
                ]),
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "TRIANGULATION_QUAL_QUANT_DIVERGENCE" in paused["pendingMilestone"]["detectedDiagnostics"]

        sb2 = _make_wave42_sandbox(n=90)
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-ms-tri",
                goal="定性定量分歧审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb2,
                dataset_title="湖州调查",
                provider=_ScriptedWave42Provider([]),
                resume_state=saved_cps[-1],
                steering_note="补充高龄低保亚组调节说明解释分歧链路。",
            )
        )
        assert done["status"] == "completed"
        assert any(r["method"] == "mixed-triangulation" for r in done["registeredResults"])
    elif orch_case == "milestone_gated_pauses_on_low_kappa_and_replays_cleanly":
        sb1 = _make_wave42_sandbox(n=90)
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w42-ms-kap",
                goal="双人编码信度审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州调查",
                provider=_ScriptedWave42Provider([
                    [{"name": "compute_mixed_methods_triangulation", "args": {"links": _sample_triangulation_links(), "cohens_kappa": 0.66}}]
                ]),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "TRIANGULATION_COHENS_KAPPA_BELOW_075" in paused["pendingMilestone"]["detectedDiagnostics"]
    elif orch_case == "planted_trap_benchmark_end_to_end_fdr_and_triangulation_suite":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        sb.apply_cleaning_pipeline(drop_straightliners=True)
        suite = run_grand_finals_empirical_suite(
            sb,
            fdr_variables=["trust_1", "trust_2", "trust_3", "tech_ease", "subsidy_support", "adopt_intention"],
            triangulation_links=[
                {"axial_category": "适老易用", "qualitative_direction": "positive", "construct_name": "语音易用度", "predictor": "tech_ease", "outcome": "adopt_intention"},
                {"axial_category": "补贴激励", "qualitative_direction": "positive", "construct_name": "财政补贴支持度", "predictor": "subsidy_support", "outcome": "adopt_intention"},
                {"axial_category": "界面表层信任", "qualitative_direction": "positive", "construct_name": "终端表层信任", "predictor": "trust_1", "outcome": "adopt_intention"},
            ],
        )
        assert suite["exhibits"]["fdr_multiplicity"]["m"] == 15
        assert suite["exhibits"]["mixed_triangulation"]["strong_convergence_count"] == 2
        assert suite["exhibits"]["mixed_triangulation"]["divergent_followup_count"] == 1
    elif orch_case == "registered_results_combine_all_18_autonomous_method_slugs":
        combined = {
            **SPECIALTY_SNAPSHOT_METHOD_MAP,
            **MECHANISM_SNAPSHOT_METHOD_MAP,
            **PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
            **ROBUSTNESS_SNAPSHOT_METHOD_MAP,
            **RAKING_AIPW_SNAPSHOT_METHOD_MAP,
            **FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
        }
        assert len(combined) == 17  # 4 + 5 + 2 + 2 + 2 + 2 = 17 specialty/mechanism/validity/robustness/raking-aipw/fdr-triangulation ops
    else:
        sb = _make_wave42_sandbox(n=150)
        r_fdr = sb.compute_multi_hypothesis_fdr_control().data
        r_tri = sb.compute_mixed_methods_triangulation(_sample_triangulation_links()).data
        for rec in (r_fdr, r_tri):
            for val in rec.values():
                if isinstance(val, list):
                    assert len(val) < 75  # Strictly bounded hypothesis/link summaries, never n=150 respondent vectors!


@pytest.mark.parametrize(
    "tier_case",
    (
        "tier1_empty_sandbox_preserves_exact_12_keys",
        "tier2_wave39_flag_preserves_exact_14_keys",
        "tier3_wave40_flag_preserves_exact_16_keys",
        "tier4_wave41_flag_preserves_exact_18_keys",
        "tier5_wave42_flag_exposes_exact_20_keys_with_none",
        "executing_fdr_auto_exposes_20_keys",
        "executing_triangulation_auto_exposes_20_keys",
        "executing_only_raking_still_preserves_exact_18_keys",
        "executing_only_oster_still_preserves_exact_16_keys",
        "executing_only_moran_still_preserves_exact_14_keys",
        "fdr_exhibit_dictionary_fields_complete",
        "triangulation_exhibit_dictionary_fields_complete",
        "wave41_raking_and_aipw_preserved_inside_20_keys",
        "wave40_oster_and_winsorize_preserved_inside_20_keys",
        "wave34_to_39_all_14_exhibits_preserved_inside_20_keys",
    ),
)
def test_summarize_grand_finals_exhibits_5_tier_12_14_16_18_20_compat(tier_case: str) -> None:
    sb = _make_wave42_sandbox(n=80)
    if tier_case == "tier1_empty_sandbox_preserves_exact_12_keys":
        assert len(summarize_grand_finals_exhibits(sb)) == 12
    elif tier_case == "tier2_wave39_flag_preserves_exact_14_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
    elif tier_case == "tier3_wave40_flag_preserves_exact_16_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_robustness=True)) == 16
    elif tier_case == "tier4_wave41_flag_preserves_exact_18_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_raking_aipw=True)) == 18
    elif tier_case == "tier5_wave42_flag_exposes_exact_20_keys_with_none":
        ex20 = summarize_grand_finals_exhibits(sb, include_fdr_triangulation=True)
        assert len(ex20) == 20
        assert ex20["fdr_multiplicity"] is None and ex20["mixed_triangulation"] is None
    elif tier_case == "executing_fdr_auto_exposes_20_keys":
        sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "repurchase_y"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 20 and ex["fdr_multiplicity"] is not None
    elif tier_case == "executing_triangulation_auto_exposes_20_keys":
        sb.compute_mixed_methods_triangulation(_sample_triangulation_links())
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 20 and ex["mixed_triangulation"] is not None
    elif tier_case == "executing_only_raking_still_preserves_exact_18_keys":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb_b = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        sb_b.compute_raking_post_stratification({"region_tier": {"county_center": 0.45, "township": 0.55}})
        ex = summarize_grand_finals_exhibits(sb_b)
        assert len(ex) == 18 and "fdr_multiplicity" not in ex
    elif tier_case == "executing_only_oster_still_preserves_exact_16_keys":
        sb.compute_oster_sensitivity_bounds("repurchase_y", "dim_ease", ["dim_price"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 16 and "raking_weights" not in ex and "fdr_multiplicity" not in ex
    elif tier_case == "executing_only_moran_still_preserves_exact_14_keys":
        sb.compute_spatial_morans_i("repurchase_y", x_coord="dim_ease", y_coord="dim_price", permutations=49)
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 14 and "oster_bounds" not in ex and "fdr_multiplicity" not in ex
    elif tier_case == "fdr_exhibit_dictionary_fields_complete":
        sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"])
        fm = summarize_grand_finals_exhibits(sb)["fdr_multiplicity"]
        assert fm["method"] == "fdr-multiplicity" and fm["m"] == 6 and len(fm["step_up_volcano_points"]) == 6
        _assert_wave42_prose_hygiene(fm["non_causal_interpretation"])
    elif tier_case == "triangulation_exhibit_dictionary_fields_complete":
        sb.compute_mixed_methods_triangulation(_sample_triangulation_links())
        mt = summarize_grand_finals_exhibits(sb)["mixed_triangulation"]
        assert mt["method"] == "mixed-triangulation" and mt["triangulation_passed"] is True
        _assert_wave42_prose_hygiene(mt["non_causal_interpretation"])
    elif tier_case == "wave41_raking_and_aipw_preserved_inside_20_keys":
        ex20 = summarize_grand_finals_exhibits(sb, include_fdr_triangulation=True)
        assert {"raking_weights", "doubly_robust_aipw"}.issubset(ex20.keys())
    elif tier_case == "wave40_oster_and_winsorize_preserved_inside_20_keys":
        ex20 = summarize_grand_finals_exhibits(sb, include_fdr_triangulation=True)
        assert {"oster_bounds", "winsorize_robustness"}.issubset(ex20.keys())
    else:
        ex20 = summarize_grand_finals_exhibits(sb, include_fdr_triangulation=True)
        assert {
            "post_stratification",
            "bootstrap_mediation",
            "multimodel_pk",
            "kano_demand",
            "fsqca_config",
            "conjoint_wtp",
            "psm_balance",
            "moderation_slopes",
            "subgroup_forest",
            "did_quasi_exp",
            "ordinal_parallel",
            "latent_profile",
            "psychometric_validity",
            "spatial_moran",
        }.issubset(ex20.keys())


# ==============================================================================
# 4. Live Node x Python 9-Decimal Cross-Stack Parity Bridge — 12 cases
# ==============================================================================


def _run_frontend_fdr_triangulation_ts(payload: dict[str, Any]) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[3]
    fe_mod = (repo_root / "apps" / "frontend" / "lib" / "fdr-and-triangulation-weaver.ts").as_uri()
    node_bin = shutil.which("node")
    assert node_bin is not None
    js_code = f"""
import {{
  auditFdrAndTriangulationReadiness,
  classifyTriangulationConcordance,
  computeBhAndHolmAdjustedValues,
  computeCohensKappaFromRatings,
  computeMixedMethodsTriangulation,
  computeMultiHypothesisFdrControl,
  computePairwiseCorrelationFdrFromColumns,
}} from {json.dumps(fe_mod)};
const payload = JSON.parse(process.argv[1]);
let out;
if (payload.mode === 'adj') {{
  out = computeBhAndHolmAdjustedValues(payload.pValues, payload.storeyLambda, payload.pi0Bounds);
}} else if (payload.mode === 'kappa') {{
  out = computeCohensKappaFromRatings(payload.coderA, payload.coderB);
}} else if (payload.mode === 'classify_grid') {{
  out = {{ items: payload.cases.map(c => classifyTriangulationConcordance(c.dir, c.eff, c.p, c.q, c.alpha)) }};
}} else if (payload.mode === 'fdr') {{
  out = computeMultiHypothesisFdrControl(payload.input);
}} else if (payload.mode === 'fdr_cols') {{
  out = computePairwiseCorrelationFdrFromColumns(payload.columns, payload.labels, payload.options);
}} else if (payload.mode === 'triangulation') {{
  out = computeMixedMethodsTriangulation(payload.input);
}} else {{
  out = auditFdrAndTriangulationReadiness(payload.editorContent);
}}
process.stdout.write(JSON.stringify(out));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", js_code, json.dumps(payload)],
        capture_output=True,
        text=True,
        check=True,
        timeout=25,
    )
    return json.loads(proc.stdout)


@pytest.mark.parametrize(
    "parity_case",
    (
        "bh_holm_storey_15_pvalues_with_ties_9_decimal_parity",
        "bh_holm_storey_extreme_pi0_lower_and_upper_clamps_9_decimal_parity",
        "cohens_kappa_dual_coder_ratings_9_decimal_parity",
        "classify_triangulation_concordance_18_point_boundary_grid_exact_parity",
        "fdr_control_mixed_signals_and_filtered_fp_9_decimal_parity",
        "fdr_control_pure_null_warnings_9_decimal_parity",
        "pairwise_correlation_5_columns_with_missing_rows_6_decimal_parity",
        "triangulation_4_strong_links_9_decimal_parity",
        "triangulation_mixed_tiers_live_coders_and_unsaturation_9_decimal_parity",
        "triangulation_explicit_qbh_and_multi_metrics_9_decimal_parity",
        "preflight_readiness_recognizes_backend_registered_snapshots",
        "cross_stack_volcano_and_concordance_plot_payload_parity",
    ),
)
def test_live_cross_stack_parity_with_frontend_fdr_triangulation_ts(parity_case: str) -> None:
    if parity_case == "bh_holm_storey_15_pvalues_with_ties_9_decimal_parity":
        p_vals = [0.042, 0.0003, 0.015, 0.015, 0.28, 0.004, 0.049, 0.62, 0.85, 0.015, 0.11, 0.50, 0.501, 0.94, 0.0]
        py_adj = compute_bh_and_holm_adjusted_values(p_vals, 0.50, (0.05, 1.0))
        ts_adj = _run_frontend_fdr_triangulation_ts(
            {"mode": "adj", "pValues": p_vals, "storeyLambda": 0.50, "pi0Bounds": [0.05, 1.0]}
        )
        assert py_adj["ranks"] == ts_adj["ranks"]
        assert py_adj["sorted_indices"] == ts_adj["sortedIndices"]
        assert py_adj["pi0_raw"] == pytest.approx(ts_adj["pi0Raw"], abs=1e-9)
        assert py_adj["pi0_hat"] == pytest.approx(ts_adj["pi0Hat"], abs=1e-9)
        for key_py, key_ts in (
            ("q_values_bh", "qValuesBh"),
            ("p_values_holm", "pValuesHolm"),
            ("p_values_bonferroni", "pValuesBonferroni"),
            ("q_values_storey", "qValuesStorey"),
        ):
            for pv, tv in zip(py_adj[key_py], ts_adj[key_ts]):
                assert pv == pytest.approx(tv, abs=1e-9)
        return

    if parity_case == "bh_holm_storey_extreme_pi0_lower_and_upper_clamps_9_decimal_parity":
        for p_vec in ([0.001, 0.005, 0.012, 0.030, 0.150], [0.55, 0.66, 0.77, 0.88, 0.99]):
            py_adj = compute_bh_and_holm_adjusted_values(p_vec, 0.50, (0.05, 1.0))
            ts_adj = _run_frontend_fdr_triangulation_ts(
                {"mode": "adj", "pValues": p_vec, "storeyLambda": 0.50, "pi0Bounds": [0.05, 1.0]}
            )
            assert py_adj["pi0_hat"] == pytest.approx(ts_adj["pi0Hat"], abs=1e-9)
            for pv, tv in zip(py_adj["q_values_storey"], ts_adj["qValuesStorey"]):
                assert pv == pytest.approx(tv, abs=1e-9)
        return

    if parity_case == "cohens_kappa_dual_coder_ratings_9_decimal_parity":
        ca = ["A1", "A1", "A2", "A3", "A4", "A2", "A1", "A3", "A4", "A2", "A1", "A4"]
        cb = ["A1", "A2", "A2", "A3", "A4", "A2", "A1", "A1", "A4", "A2", "A1", "A3"]
        py_k = compute_cohens_kappa_from_ratings(ca, cb)
        ts_k = _run_frontend_fdr_triangulation_ts({"mode": "kappa", "coderA": ca, "coderB": cb})
        assert py_k["kappa"] == pytest.approx(ts_k["kappa"], abs=1e-9)
        assert py_k["observed_agreement"] == pytest.approx(ts_k["observedAgreement"], abs=1e-9)
        assert py_k["expected_agreement"] == pytest.approx(ts_k["expectedAgreement"], abs=1e-9)
        assert py_k["category_count"] == ts_k["categoryCount"]
        return

    if parity_case == "classify_triangulation_concordance_18_point_boundary_grid_exact_parity":
        grid: list[dict[str, Any]] = []
        for d_str in ("positive", "negative"):
            for eff in (-0.25, -0.10, -0.08, -0.03, 0.0, 0.04, 0.08, 0.10, 0.32):
                p_v = 0.004 if abs(eff) >= 0.10 else (0.042 if abs(eff) == 0.08 else 0.22)
                q_v = 0.012 if abs(eff) >= 0.10 else 0.075
                grid.append({"dir": d_str, "eff": eff, "p": p_v, "q": q_v, "alpha": 0.05})
        ts_grid = _run_frontend_fdr_triangulation_ts({"mode": "classify_grid", "cases": grid})["items"]
        for g_in, t_out in zip(grid, ts_grid):
            p_out = classify_triangulation_concordance(g_in["dir"], g_in["eff"], g_in["p"], g_in["q"], g_in["alpha"])
            assert p_out["direction_matched"] is t_out["directionMatched"]
            assert p_out["concordance_code"] == t_out["concordanceCode"]
            assert p_out["concordance_label"] == t_out["concordanceLabel"]
        return

    if parity_case in ("fdr_control_mixed_signals_and_filtered_fp_9_decimal_parity", "fdr_control_pure_null_warnings_9_decimal_parity"):
        if parity_case == "fdr_control_mixed_signals_and_filtered_fp_9_decimal_parity":
            hyps_py = [
                {"id": "H1", "label": "便捷 -> 复购", "p_value": 0.00012, "effect_size": 0.39, "stat_value": 5.4},
                {"id": "H2", "label": "透明 -> 复购", "p_value": 0.0018, "effect_size": 0.28, "stat_value": 3.9},
                {"id": "H3", "label": "边缘关联A", "p_value": 0.037, "effect_size": 0.15, "stat_value": 2.1},
                {"id": "H4", "label": "边缘关联B", "p_value": 0.048, "effect_size": 0.13, "stat_value": 1.99},
                {"id": "H5", "label": "无关项A", "p_value": 0.34, "effect_size": 0.06, "stat_value": 0.95},
                {"id": "H6", "label": "无关项B", "p_value": 0.71, "effect_size": -0.02, "stat_value": -0.37},
                {"id": "H7", "label": "无关项C", "p_value": 0.89, "effect_size": 0.01, "stat_value": 0.14},
            ]
        else:
            hyps_py = [
                {"id": f"N{i + 1}", "label": f"随机背景比较{i + 1}", "p_value": 0.52 + i * 0.07, "effect_size": 0.02}
                for i in range(6)
            ]
        hyps_ts = [
            {
                "id": h["id"],
                "label": h["label"],
                "pValue": h["p_value"],
                "effectSize": h["effect_size"],
                "statValue": h.get("stat_value"),
            }
            for h in hyps_py
        ]
        py_res = compute_multi_hypothesis_fdr_control(hyps_py, alpha=0.05)
        ts_res = _run_frontend_fdr_triangulation_ts({"mode": "fdr", "input": {"hypotheses": hyps_ts, "alpha": 0.05}})

        assert py_res["m"] == ts_res["m"]
        assert py_res["naive_significant_count"] == ts_res["naiveSignificantCount"]
        assert py_res["fdr_significant_count"] == ts_res["fdrSignificantCount"]
        assert py_res["holm_significant_count"] == ts_res["holmSignificantCount"]
        assert py_res["bonferroni_significant_count"] == ts_res["bonferroniSignificantCount"]
        assert py_res["false_positive_filtered_count"] == ts_res["falsePositiveFilteredCount"]
        assert py_res["pi0_hat"] == pytest.approx(ts_res["pi0Hat"], abs=1e-9)
        assert py_res["bh_largest_rejected_rank"] == ts_res["bhLargestRejectedRank"]
        assert py_res["bh_critical_max_p"] == pytest.approx(ts_res["bhCriticalMaxP"], abs=1e-9)
        for pr, tr in zip(py_res["results_in_input_order"], ts_res["resultsInInputOrder"]):
            assert pr["rank"] == tr["rank"]
            assert pr["q_value_bh"] == pytest.approx(tr["qValueBh"], abs=1e-9)
            assert pr["p_value_holm"] == pytest.approx(tr["pValueHolm"], abs=1e-9)
            assert pr["q_value_storey"] == pytest.approx(tr["qValueStorey"], abs=1e-9)
            assert pr["neg_log10_q_bh"] == pytest.approx(tr["negLog10QBh"], abs=1e-8)
            assert pr["filtered_false_positive"] is tr["filteredFalsePositive"]
        for wc in ts_res["warningCodes"]:
            assert wc in py_res["diagnostics"]
        return

    if parity_case == "pairwise_correlation_5_columns_with_missing_rows_6_decimal_parity":
        sb = _make_wave42_sandbox(n=115, missing_count=9, seed=20264291)
        cols_v = ["dim_ease", "dim_price", "dim_delivery", "dim_noise", "repurchase_y"]
        py_res = sb.compute_multi_hypothesis_fdr_control(variables=cols_v).data
        ts_out = _run_frontend_fdr_triangulation_ts({
            "mode": "fdr_cols",
            "columns": [[r.answers.get(c) for r in sb.active_rows] for c in cols_v],
            "labels": cols_v,
            "options": {"alpha": 0.05},
        })
        ts_res = ts_out["fdr"]
        assert py_res["n_effective"] == ts_out["n"] and py_res["excluded_count"] == ts_out["excludedCount"]
        assert py_res["m"] == ts_res["m"] == 10
        assert py_res["pi0_hat"] == pytest.approx(ts_res["pi0Hat"], abs=1e-6)
        for pr, tr in zip(py_res["results_in_input_order"], ts_res["resultsInInputOrder"]):
            assert pr["effect_size"] == pytest.approx(tr["effectSize"], abs=1e-6)
            assert pr["stat_value"] == pytest.approx(tr["statValue"], abs=1e-6)
            assert pr["p_value"] == pytest.approx(tr["pValue"], abs=1e-6)
            assert pr["q_value_bh"] == pytest.approx(tr["qValueBh"], abs=1e-6)
            assert pr["p_value_holm"] == pytest.approx(tr["pValueHolm"], abs=1e-6)
        return

    if parity_case.startswith("triangulation_"):
        div = parity_case == "triangulation_mixed_tiers_live_coders_and_unsaturation_9_decimal_parity"
        py_links = _sample_triangulation_links(include_divergence=div)
        if parity_case == "triangulation_explicit_qbh_and_multi_metrics_9_decimal_parity":
            py_links[0]["q_value_bh"] = 0.0025
            py_links[0]["effect_metric"] = "r"
            py_links[1]["effect_metric"] = "d"

        ts_links = [
            {
                "axialCode": lk["axial_code"],
                "openCodesSummary": lk["open_codes_summary"],
                "axialCategory": lk["axial_category"],
                "selectiveCore": lk["selective_core"],
                "interviewMentionCount": lk["interview_mention_count"],
                "interviewTotalCount": lk["interview_total_count"],
                "qualitativeDirection": lk["qualitative_direction"],
                "constructName": lk["construct_name"],
                "quantPathLabel": lk["quant_path_label"],
                "quantEffect": lk["quant_effect"],
                "effectMetric": lk["effect_metric"],
                "tStat": lk["t_stat"],
                "pValue": lk["p_value"],
                **({"qValueBh": lk["q_value_bh"]} if "q_value_bh" in lk else {}),
                "governanceTarget": lk["governance_target"],
            }
            for lk in py_links
        ]

        ca = ["A1", "A2", "A3", "A4", "A1", "A2", "A3", "A4"] if div else None
        cb = ["A1", "A2", "A1", "A4", "A1", "A3", "A3", "A4"] if div else None
        new_c = 1 if div else 0

        py_res = compute_mixed_methods_triangulation(
            py_links,
            cohens_kappa=0.86,
            coder_a_ratings=ca,
            coder_b_ratings=cb,
            saturation_holdout_count=3,
            saturation_new_codes=new_c,
        )
        ts_in: dict[str, Any] = {
            "links": ts_links,
            "cohensKappa": 0.86,
            "saturationHoldoutCount": 3,
            "saturationNewCodes": new_c,
        }
        if ca is not None and cb is not None:
            ts_in["coderARatings"] = ca
            ts_in["coderBRatings"] = cb
        ts_res = _run_frontend_fdr_triangulation_ts({"mode": "triangulation", "input": ts_in})

        assert py_res["cohens_kappa"] == pytest.approx(ts_res["cohensKappa"], abs=1e-9)
        assert py_res["kappa_passed"] is ts_res["kappaPassed"]
        assert py_res["theoretical_saturation_passed"] is ts_res["theoreticalSaturationPassed"]
        assert py_res["strong_convergence_count"] == ts_res["strongConvergenceCount"]
        assert py_res["boundary_complementary_count"] == ts_res["boundaryComplementaryCount"]
        assert py_res["divergent_followup_count"] == ts_res["divergentFollowupCount"]
        assert py_res["concordance_rate"] == pytest.approx(ts_res["concordanceRate"], abs=1e-9)
        assert py_res["strict_convergence_rate"] == pytest.approx(ts_res["strictConvergenceRate"], abs=1e-9)
        assert py_res["triangulation_passed"] is ts_res["triangulationPassed"]
        for pl, tl in zip(py_res["evaluated_links"], ts_res["evaluatedLinks"]):
            assert pl["q_value_bh"] == pytest.approx(tl["qValueBh"], abs=1e-9)
            assert pl["concordance_code"] == tl["concordanceCode"]
            assert pl["concordance_label"] == tl["concordanceLabel"]
        for wc in ts_res["warningCodes"]:
            assert wc in py_res["diagnostics"]
        return

    if parity_case == "preflight_readiness_recognizes_backend_registered_snapshots":
        sb = _make_wave42_sandbox(n=90)
        sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"])
        sb.compute_mixed_methods_triangulation(_sample_triangulation_links())
        snaps = export_registered_results(sb)
        audit = _run_frontend_fdr_triangulation_ts({
            "mode": "preflight",
            "editorContent": {
                "report": [
                    {
                        "id": "s1",
                        "title": "实证检验与深度访谈编码",
                        "body": "半结构化访谈与六组比较：p = 0.001, p = 0.002, p = 0.004, p = 0.012, p = 0.018, p = 0.025。",
                    }
                ],
                "quality": {"results": snaps},
            },
        })
        assert audit["fdrReady"] is True and audit["triangulationReady"] is True and audit["overallReady"] is True
        assert audit["fdrSnapshotCount"] == 1 and audit["triangulationSnapshotOrAppendix"] is True
        return

    sb = _make_wave42_sandbox(n=100, seed=20264299)
    fdr_py = sb.compute_multi_hypothesis_fdr_control(variables=["dim_ease", "dim_price", "dim_delivery", "repurchase_y"]).data
    fdr_ts = _run_frontend_fdr_triangulation_ts({
        "mode": "fdr_cols",
        "columns": [[r.answers.get(c) for r in sb.active_rows] for c in ("dim_ease", "dim_price", "dim_delivery", "repurchase_y")],
        "labels": ["适老交互便捷感知", "阶梯餐补价格透明", "热链准点履约质量", "持续复购意愿评分"],
    })["fdr"]
    for pp, tp in zip(fdr_py["stepUpVolcanoPoints"], fdr_ts["stepUpVolcanoPoints"]):
        assert pp["rank"] == tp["rank"]
        assert pp["bhCriticalThreshold"] == pytest.approx(tp["bhCriticalThreshold"], abs=1e-6)
        assert pp["negLog10QBh"] == pytest.approx(tp["negLog10QBh"], abs=1e-6)
        assert pp["effectSize"] == pytest.approx(tp["effectSize"], abs=1e-6)
