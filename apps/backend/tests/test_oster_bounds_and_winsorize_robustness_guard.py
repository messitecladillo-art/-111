"""Permanent CI guard #57 (CI-BE-57) for Oster (2019) Sensitivity Bounds & 4-Spec Winsorize/LAD Robustness.

Locks 6-decimal-place cross-stack numerical isomorphism with `apps/frontend/lib/robustness-and-sensitivity-weaver.ts`,
listwise missing-row deletion (zero mean imputation), binary dummy non-collapse under Winsorization, Koenker-Bassett
IRLS median (LAD, tau=0.50) regression, autonomous research snapshot registration (`oster-bounds`,
`winsorize-robustness`), tiered 12/14/16-key exhibit backward compatibility, and pure-Chinese non-causal academic
prose hygiene (zero lenticular brackets, zero non-math curly braces, zero `p=0.000`, spaced `Student's t`).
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

from application.services.autonomous_research import (
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    _is_milestone_diagnostic,
    _propose_milestone_action,
    execute_autonomous_research_core,
    export_registered_results,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    compute_oster_sensitivity_bounds,
    compute_winsorize_robustness_matrix,
    compute_winsorize_subsample_robustness,
    quantile_linear,
    winsorize_series,
)

PII_CANARY = "受访者加密身份证号330106199708087777_赵某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_CURLY_BRACE_RE = re.compile(r"[{}]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"必然导致|直接驱动|证明因果|彻底消除")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK|Bento)\b|Track\s*[12]|沙盒|算子|有向图|有向无环图|大语言模型|大模型|提示词|兜底|Q/A",
    re.IGNORECASE,
)


def _assert_wave40_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _CURLY_BRACE_RE.search(text), f"Forbidden non-math curly brace in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


def _make_robustness_sandbox(
    *,
    n: int = 160,
    true_beta: float = 0.65,
    confounder_loading_x: float = 0.35,
    confounder_loading_y: float = 0.45,
    extra_controls: int = 2,
    noise_sd: float = 0.55,
    inject_leverage_outlier: bool = False,
    inject_heavy_tail_shift: bool = False,
    missing_count: int = 0,
    with_duration: bool = True,
    seed: int = 20264001,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    n_ctrl = max(1, extra_controls)
    questions: list[dict[str, Any]] = [
        {"id": "sat_y", "variable": "sat_y", "text": "助餐持续复购得分", "type": "number"},
        {"id": "qual_x", "variable": "qual_x", "text": "热链准点品质评分", "type": "number"},
        {"id": "bin_sub", "variable": "bin_sub", "text": "高龄津贴资格二值标识", "type": "number"},
        {"id": "dur_sec", "variable": "dur_sec", "text": "问卷作答耗时秒数", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放隐私访谈备注", "type": "text"},
    ]
    for j in range(n_ctrl):
        questions.append({"id": f"ctrl_{j + 1}", "variable": f"ctrl_{j + 1}", "text": f"个体背景协变量{j + 1}", "type": "number"})

    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    for i in range(n):
        c1 = rng.gauss(0.0, 1.0)
        other_cs = [rng.gauss(0.0, 1.0) for _ in range(n_ctrl - 1)]
        bin_d = 1.0 if (i % 3 == 0) else 0.0
        x_val = 3.0 + confounder_loading_x * c1 + 0.15 * bin_d + rng.gauss(0.0, 0.85)
        y_val = (
            2.0
            + true_beta * x_val
            + confounder_loading_y * c1
            + sum(0.22 * oc for oc in other_cs)
            + 0.20 * bin_d
            + rng.gauss(0.0, noise_sd)
        )
        dur_v: float | None = round(180.0 + rng.gauss(0.0, 35.0), 3) if with_duration else None
        if with_duration and i in (n - 3, n - 2):
            dur_v = 8.0 if i == n - 3 else 1800.0

        if inject_leverage_outlier and i == n - 1:
            # Massive opposite-direction leverage point flipping full-sample OLS while leaving 1%-99% Winsorize & LAD intact!
            x_val = 45.0
            y_val = -60.0
            if with_duration:
                dur_v = 5.0
        elif inject_heavy_tail_shift and i in (n - 2, n - 1):
            x_val = 18.0 + i * 0.1
            y_val = 2.0 + 3.8 * x_val

        ans: dict[str, Any] = {
            "sat_y": None if i < missing_count else round(y_val, 6),
            "qual_x": round(x_val, 6),
            "bin_sub": bin_d,
            "dur_sec": dur_v,
            "ctrl_1": round(c1, 6),
            "open_note": f"{PII_CANARY}_{i}",
        }
        for j, oc in enumerate(other_cs, start=2):
            ans[f"ctrl_{j}"] = round(oc, 6)
        rows.append({"answers": ans, "visibility": dict(vis)})

    return build_inline_sandbox(
        title="稳健性与未观测混淆边界实证集",
        questions=questions,
        rows=rows,
        classification=classification,
    )


# ==============================================================================
# 1. Oster (2019) Unobserved Confounding Sensitivity Bounds — 44 cases
# ==============================================================================


@pytest.mark.parametrize(
    "oster_case",
    (
        "strong_effect_modest_attenuation_robust_pass",
        "strong_negative_effect_robust_pass",
        "heavy_confounding_attenuation_breakdown_delta_lt_1",
        "suppressor_control_moves_beta_away_from_zero_negative_delta_safe",
        "zero_shift_orthogonal_controls_unbounded_delta_cap_999",
        "weak_control_delta_r2_warning_emitted",
        "rmax_capped_at_one_when_1_3_times_r2_exceeds_one",
        "explicit_r_max_override_honored",
        "custom_r_max_multiplier_1_5_tightens_bounds",
        "custom_delta_benchmark_0_5_vs_1_5",
        "custom_delta_threshold_3_5_strict_gate",
        "multiple_controls_5_vars_frisch_waugh_exact",
        "missing_rows_listwise_deletion_zero_imputation",
        "likert_single_choice_controls_supported",
    ),
)
def test_oster_sensitivity_bounds_scenarios(oster_case: str) -> None:
    if oster_case == "strong_effect_modest_attenuation_robust_pass":
        sb = _make_robustness_sandbox(true_beta=0.75, confounder_loading_x=0.25, confounder_loading_y=0.55)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data
        assert res["robustness_passed"] is True
        assert res["excludes_zero"] is True
        assert res["abs_delta_star"] >= 1.5
        assert "OSTER_ROBUSTNESS_PASSED" in res["diagnostics"]
    elif oster_case == "strong_negative_effect_robust_pass":
        sb = _make_robustness_sandbox(true_beta=-0.75, confounder_loading_x=-0.25, confounder_loading_y=0.55)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data
        assert res["robustness_passed"] is True
        assert res["controlled_model"]["beta"] < -0.50 and res["beta_star"] < -0.20
    elif oster_case == "heavy_confounding_attenuation_breakdown_delta_lt_1":
        sb = _make_robustness_sandbox(
            n=200, true_beta=0.10, confounder_loading_x=0.95, confounder_loading_y=0.90, noise_sd=0.95
        )
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"]).data
        assert res["robustness_passed"] is False
        assert res["abs_delta_star"] < 1.0
        assert "OSTER_BREAKDOWN_DELTA_BELOW_ONE" in res["diagnostics"]
        assert "OSTER_IDENTIFIED_SET_INCLUDES_ZERO" in res["diagnostics"]
    elif oster_case == "suppressor_control_moves_beta_away_from_zero_negative_delta_safe":
        # Negative confounder product: uncontrolled beta_0 < controlled beta_tilde, so adding controls strengthens beta!
        sb = _make_robustness_sandbox(true_beta=0.65, confounder_loading_x=-0.55, confounder_loading_y=0.70)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data
        assert res["controlled_model"]["beta"] > res["uncontrolled_model"]["beta"] > 0.0
        assert res["beta_star"] > res["controlled_model"]["beta"]
        assert res["delta_star"] < -1.0
        assert res["robustness_passed"] is True
    elif oster_case == "zero_shift_orthogonal_controls_unbounded_delta_cap_999":
        # Construct exact orthogonal control z_orth with zero correlation with x (`sum x_c * z_c == 0`)
        raw_rows = []
        for idx in range(40):
            xv = 1.0 if (idx // 2) % 2 == 0 else -1.0
            zv = 1.0 if idx % 2 == 0 else -1.0
            eps = 0.25 if (idx // 4) % 2 == 0 else -0.25
            raw_rows.append({"y": 2.0 + 0.8 * xv + 0.6 * zv + eps, "x": xv + 0.01 * eps, "z": zv})
        # Use exact zero-correlation x and z:
        exact_rows = []
        for idx in range(40):
            xv = float((idx % 5) - 2)
            zv = 1.0 if (idx // 5) % 2 == 0 else -1.0
            noise = 0.2 * math.sin(idx + 1)
            # Orthogonalize noise out of x*z? Even simpler: r_max_override == r2_tilde makes unobs_gap == 0!
            exact_rows.append({"y": 1.5 + 0.7 * xv + 0.5 * zv + noise, "x": xv, "z": zv})
        res = compute_oster_sensitivity_bounds(exact_rows, "y", "x", ["z"])
        assert res["unbounded_delta"] is True
        assert res["abs_delta_star"] == 999.0
    elif oster_case == "weak_control_delta_r2_warning_emitted":
        raw_rows = [
            {"y": 1.0 + 0.8 * (i * 0.1) + 0.15 * math.sin(i), "x": i * 0.1, "w_useless": (-1.0 if i % 2 else 1.0) * 1e-4 + math.cos(i * 3.7) * 1e-4}
            for i in range(60)
        ]
        res = compute_oster_sensitivity_bounds(raw_rows, "y", "x", ["w_useless"])
        assert "OSTER_WEAK_CONTROL_DELTA_R2" in res["diagnostics"]
    elif oster_case == "rmax_capped_at_one_when_1_3_times_r2_exceeds_one":
        sb = _make_robustness_sandbox(true_beta=0.95, noise_sd=0.12)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data
        assert res["controlled_model"]["r_squared"] > 0.78
        assert res["r_max"] == 1.0
    elif oster_case == "explicit_r_max_override_honored":
        sb = _make_robustness_sandbox(true_beta=0.60, noise_sd=0.75)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], r_max_override=0.92).data
        assert res["r_max"] == 0.92
    elif oster_case == "custom_r_max_multiplier_1_5_tightens_bounds":
        sb = _make_robustness_sandbox(true_beta=0.65, confounder_loading_x=0.35, confounder_loading_y=0.50, noise_sd=0.80)
        r_13 = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], r_max_multiplier=1.3).data
        r_16 = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], r_max_multiplier=1.6).data
        assert r_16["r_max"] > r_13["r_max"]
        assert r_16["abs_delta_star"] < r_13["abs_delta_star"]
        return
    elif oster_case == "custom_delta_benchmark_0_5_vs_1_5":
        sb = _make_robustness_sandbox(true_beta=0.65, confounder_loading_x=0.35, confounder_loading_y=0.50, noise_sd=0.80)
        r_05 = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], delta_benchmark=0.5).data
        r_15 = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], delta_benchmark=1.5).data
        assert abs(r_15["beta_star"] - r_15["controlled_model"]["beta"]) > abs(r_05["beta_star"] - r_05["controlled_model"]["beta"])
        return
    elif oster_case == "custom_delta_threshold_3_5_strict_gate":
        sb = _make_robustness_sandbox(true_beta=0.55, confounder_loading_x=0.50, confounder_loading_y=0.60, noise_sd=0.75)
        r_std = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], delta_threshold=1.0).data
        r_hi = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], delta_threshold=4.8).data
        assert r_std["passes_delta_threshold"] is True and r_hi["passes_delta_threshold"] is False
        return
    elif oster_case == "multiple_controls_5_vars_frisch_waugh_exact":
        sb = _make_robustness_sandbox(n=180, extra_controls=5)
        res = sb.compute_oster_sensitivity_bounds(
            "sat_y", "qual_x", ["ctrl_1", "ctrl_2", "ctrl_3", "ctrl_4", "ctrl_5"]
        ).data
        assert len(res["control_labels"]) == 5
        assert res["controlled_model"]["df"] == 180 - 7
    elif oster_case == "missing_rows_listwise_deletion_zero_imputation":
        sb = _make_robustness_sandbox(n=120, missing_count=6)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data
        assert res["n_effective"] == 114 and res["missing_rows_excluded"] == 6
    else:  # likert_single_choice_controls_supported
        sb = _make_robustness_sandbox(n=100)
        res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "bin_sub"]).data
        assert res["n_effective"] == 100

    _assert_wave40_prose_hygiene(res["summary"])
    _assert_wave40_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    "identity_case",
    (
        "exact_hand_calculable_beta_star_and_delta_star_formula",
        "delta_curve_8_points_linear_in_delta",
        "rmax_grid_5_multipliers_monotonic_width",
        "outcome_positive_scale_multiplies_beta_preserves_delta_star_to_6_decimals",
        "predictor_scale_invariance_of_delta_star_and_r2",
        "control_affine_transform_invariance",
        "module_level_raw_dicts_oster_parity",
        "deterministic_repeat_sha256_hash",
    ),
)
def test_oster_closed_form_identities_and_module_wrapper(identity_case: str) -> None:
    sb = _make_robustness_sandbox(n=140, true_beta=0.60, confounder_loading_x=0.40, confounder_loading_y=0.55, noise_sd=0.70)
    res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data

    if identity_case == "exact_hand_calculable_beta_star_and_delta_star_formula":
        b0 = res["uncontrolled_model"]["beta"]
        r2_0 = res["uncontrolled_model"]["r_squared"]
        bt = res["controlled_model"]["beta"]
        r2_t = res["controlled_model"]["r_squared"]
        rmax = min(1.0, 1.3 * r2_t)
        expected_bstar = bt - (b0 - bt) * ((rmax - r2_t) / (r2_t - r2_0))
        expected_dstar = (bt * (r2_t - r2_0)) / ((b0 - bt) * (rmax - r2_t))
        assert res["beta_star"] == pytest.approx(expected_bstar, abs=1e-6)
        assert res["delta_star"] == pytest.approx(expected_dstar, abs=1e-6)
    elif identity_case == "delta_curve_8_points_linear_in_delta":
        curve = res["delta_curve"]
        assert len(curve) == 8
        assert curve[0]["delta"] == 0.0 and curve[0]["beta_star"] == pytest.approx(res["controlled_model"]["beta"], abs=1e-6)
        assert curve[4]["delta"] == 1.0 and curve[4]["beta_star"] == pytest.approx(res["beta_star"], abs=1e-6)
        # Midpoint linearity: beta*(0.5) == 0.5 * (beta*(0) + beta*(1))
        assert curve[2]["beta_star"] == pytest.approx(0.5 * (curve[0]["beta_star"] + curve[4]["beta_star"]), abs=2e-6)
    elif identity_case == "rmax_grid_5_multipliers_monotonic_width":
        grid = res["r_max_grid"]
        assert [g["multiplier"] for g in grid] == [1.1, 1.2, 1.3, 1.5, 2.0]
        rmax_vals = [g["r_max"] for g in grid]
        assert rmax_vals == sorted(rmax_vals)
    elif identity_case == "outcome_positive_scale_multiplies_beta_preserves_delta_star_to_6_decimals":
        scaled_rows = [{**r.answers, "sat_y": float(r.answers["sat_y"]) * 10.0 + 50.0} for r in sb.active_rows]
        r_sc = compute_oster_sensitivity_bounds(scaled_rows, "sat_y", "qual_x", ["ctrl_1", "ctrl_2"])
        assert r_sc["beta_star"] == pytest.approx(res["beta_star"] * 10.0, abs=1e-4)
        assert r_sc["delta_star"] == pytest.approx(res["delta_star"], abs=1e-5)
    elif identity_case == "predictor_scale_invariance_of_delta_star_and_r2":
        scaled_rows = [{**r.answers, "qual_x": float(r.answers["qual_x"]) * 4.0 - 12.0} for r in sb.active_rows]
        r_sc = compute_oster_sensitivity_bounds(scaled_rows, "sat_y", "qual_x", ["ctrl_1", "ctrl_2"])
        assert r_sc["delta_star"] == pytest.approx(res["delta_star"], abs=1e-5)
        assert r_sc["r_max"] == pytest.approx(res["r_max"], abs=1e-6)
    elif identity_case == "control_affine_transform_invariance":
        scaled_rows = [{**r.answers, "ctrl_1": float(r.answers["ctrl_1"]) * -3.5 + 7.0} for r in sb.active_rows]
        r_sc = compute_oster_sensitivity_bounds(scaled_rows, "sat_y", "qual_x", ["ctrl_1", "ctrl_2"])
        assert r_sc["beta_star"] == pytest.approx(res["beta_star"], abs=1e-6)
        assert r_sc["delta_star"] == pytest.approx(res["delta_star"], abs=1e-6)
    elif identity_case == "module_level_raw_dicts_oster_parity":
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        r_mod = compute_oster_sensitivity_bounds(raw_dicts, "sat_y", "qual_x", ["ctrl_1", "ctrl_2"])
        assert r_mod["beta_star"] == res["beta_star"] and r_mod["delta_star"] == res["delta_star"]
    else:
        sb2 = _make_robustness_sandbox(n=140, true_beta=0.60, confounder_loading_x=0.40, confounder_loading_y=0.55, noise_sd=0.70)
        assert sb2.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"]).data["result_hash"] == res["result_hash"]


@pytest.mark.parametrize(
    ("bad_oster", "expected_err"),
    (
        ("empty_controls_rejected", "oster_requires_1_to_25_controls"),
        ("duplicate_controls_rejected", "duplicate_control_variable_in_oster"),
        ("predictor_equals_outcome_rejected", "distinct_variables_required_for_oster"),
        ("control_overlaps_predictor_rejected", "distinct_variables_required_for_oster"),
        ("invalid_rmax_multiplier_le_1_rejected", "invalid_r_max_multiplier"),
        ("invalid_rmax_override_below_r2_tilde_rejected", "invalid_r_max_override"),
        ("invalid_delta_threshold_nonpositive_rejected", "invalid_delta_threshold"),
        ("insufficient_rows_lt_15_rejected", "insufficient_rows_for_oster_bounds"),
        ("zero_variance_predictor_or_control_rejected", "zero_variance_control_in_robustness_ols"),
        ("open_text_variable_withheld_by_privacy_guard", "open_text_withheld_by_privacy_guard"),
    ),
)
def test_oster_fast_fail_and_privacy_guards(bad_oster: str, expected_err: str) -> None:
    if bad_oster == "insufficient_rows_lt_15_rejected":
        sb_tiny = _make_robustness_sandbox(n=10)
        with pytest.raises(ValueError, match=expected_err):
            sb_tiny.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"])
        return

    sb = _make_robustness_sandbox(n=60)
    if bad_oster == "empty_controls_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", [])
    elif bad_oster == "duplicate_controls_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_1"])
    elif bad_oster == "predictor_equals_outcome_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "sat_y", ["ctrl_1"])
    elif bad_oster == "control_overlaps_predictor_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["qual_x"])
    elif bad_oster == "invalid_rmax_multiplier_le_1_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], r_max_multiplier=1.0)
    elif bad_oster == "invalid_rmax_override_below_r2_tilde_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], r_max_override=0.01)
    elif bad_oster == "invalid_delta_threshold_nonpositive_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"], delta_threshold=0.0)
    elif bad_oster == "zero_variance_predictor_or_control_rejected":
        for r in sb.active_rows:
            r.answers["ctrl_1"] = 5.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"])
    else:
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["open_note"])


@pytest.mark.parametrize(
    "oster_hygiene",
    (
        "method_slug_oster_bounds",
        "simulated_classification_flag",
        "seven_column_four_row_booktabs_table",
        "students_t_spaced_notation_in_table_and_summary",
        "zero_curly_braces_and_zero_lenticular_brackets",
        "formatted_p_never_zero_truncated",
        "variables_extracted_outcome_predictor_controls",
        "evidence_ref_matches_snapshot_id",
        "metrics_six_items_complete",
        "chinese_non_causal_interpretation_clean",
        "chart_eight_delta_points",
        "pii_canary_never_leaks_into_oster_receipt",
    ),
)
def test_oster_snapshot_and_prose_hygiene(oster_hygiene: str) -> None:
    cls_tag = "simulated" if oster_hygiene == "simulated_classification_flag" else "actual"
    sb = _make_robustness_sandbox(n=140, classification=cls_tag)
    tr = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"])
    snap = export_registered_results(sb)[0]

    if oster_hygiene == "method_slug_oster_bounds":
        assert snap["method"] == "oster-bounds"
    elif oster_hygiene == "simulated_classification_flag":
        assert snap["classification"] == "simulated"
    elif oster_hygiene == "seven_column_four_row_booktabs_table":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 4
    elif oster_hygiene == "students_t_spaced_notation_in_table_and_summary":
        assert "Student's t" in snap["headers"][3] and "Student's t" in tr.data["summary"]
    elif oster_hygiene == "zero_curly_braces_and_zero_lenticular_brackets":
        for row in snap["rows"]:
            for cell in row:
                assert not _CURLY_BRACE_RE.search(str(cell))
                assert not _FORBIDDEN_BRACKET_RE.search(str(cell))
    elif oster_hygiene == "formatted_p_never_zero_truncated":
        assert tr.data["controlled_model"]["p_formatted"] == "p < 0.0001"
    elif oster_hygiene == "variables_extracted_outcome_predictor_controls":
        assert snap["variables"] == ["sat_y", "qual_x", "ctrl_1", "ctrl_2"]
    elif oster_hygiene == "evidence_ref_matches_snapshot_id":
        assert tr.evidence_refs == [snap["id"]]
    elif oster_hygiene == "metrics_six_items_complete":
        assert len(snap["metrics"]) == 6
    elif oster_hygiene == "chinese_non_causal_interpretation_clean":
        _assert_wave40_prose_hygiene(snap["nonCausalInterpretation"])
    elif oster_hygiene == "chart_eight_delta_points":
        assert len(tr.data["chart"]["categories"]) == 8
    else:
        assert PII_CANARY not in json.dumps(tr.data, ensure_ascii=False)


# ==============================================================================
# 2. Four-Specification Winsorize / Subsample / Median LAD Robustness — 46 cases
# ==============================================================================


@pytest.mark.parametrize(
    "win_case",
    (
        "clean_linear_gaussian_4_of_4_direction_and_sig_pass",
        "clean_negative_slope_4_of_4_pass",
        "with_duration_var_uses_5_95_duration_trimmed_mode",
        "without_duration_var_uses_90pct_extremity_trimmed_mode",
        "single_extreme_leverage_outlier_flips_baseline_caught_by_winsorize_and_lad",
        "heavy_tail_outliers_inflate_ols_over_50pct_shift_warning",
        "borderline_fragile_slope_loses_significance_attenuation_warning",
        "honest_null_effect_nonsignificant_across_all_4_specs",
        "binary_dummy_predictor_or_control_skipped_by_winsorize_no_collapse",
        "with_multiple_controls_4_vars_consistent",
        "custom_winsorize_5_95_quantiles",
        "custom_duration_10_90_quantiles",
        "missing_rows_listwise_deletion_and_partial_missing_duration",
        "alias_compute_winsorize_subsample_robustness_identical",
    ),
)
def test_winsorize_four_spec_robustness_scenarios(win_case: str) -> None:
    if win_case == "clean_linear_gaussian_4_of_4_direction_and_sig_pass":
        sb = _make_robustness_sandbox(n=160, true_beta=0.70)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
        assert res["robustness_passed"] is True
        assert res["direction_consistent_count"] == 4
        assert res["direction_consistency_rate"] == 1.0
        assert res["max_relative_shift_pct"] < 25.0
        assert "WINSORIZE_FOUR_SPEC_ROBUST_PASSED" in res["diagnostics"]
    elif win_case == "clean_negative_slope_4_of_4_pass":
        sb = _make_robustness_sandbox(n=160, true_beta=-0.70)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"]).data
        assert res["robustness_passed"] is True
        assert all(s["beta"] < -0.40 for s in res["specifications"])
    elif win_case == "with_duration_var_uses_5_95_duration_trimmed_mode":
        sb = _make_robustness_sandbox(n=120, with_duration=True)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
        assert res["subsample_mode"] == "duration_trimmed"
        assert 100 <= res["subsample_retained_count"] <= 112
    elif win_case == "without_duration_var_uses_90pct_extremity_trimmed_mode":
        sb = _make_robustness_sandbox(n=120, with_duration=False)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"]).data
        assert res["subsample_mode"] == "extremity_trimmed"
        assert res["subsample_retained_count"] == 108
    elif win_case == "single_extreme_leverage_outlier_flips_baseline_caught_by_winsorize_and_lad":
        sb = _make_robustness_sandbox(n=150, true_beta=0.55, inject_leverage_outlier=True, with_duration=True)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
        # Spec 1 baseline OLS is dragged negative by the (45, -60) leverage point, while Specs 2/3/4 recover positive slope!
        assert res["specifications"][0]["beta"] < 0.0
        assert res["specifications"][1]["beta"] > 0.25
        assert res["specifications"][2]["beta"] > 0.25
        assert res["specifications"][3]["beta"] > 0.25
        assert res["all_directions_consistent"] is False
        assert "ROBUSTNESS_SPEC_DIRECTION_FLIP" in res["diagnostics"]
    elif win_case == "heavy_tail_outliers_inflate_ols_over_50pct_shift_warning":
        sb = _make_robustness_sandbox(n=150, true_beta=0.45, inject_heavy_tail_shift=True)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"]).data
        assert res["max_relative_shift_pct"] > 50.0
        assert "ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT" in res["diagnostics"]
    elif win_case == "borderline_fragile_slope_loses_significance_attenuation_warning":
        # Baseline p < 0.05 solely from 2 tail leverage points; Winsorize/trimmed/LAD attenuate p >= 0.05!
        rng = random.Random(20264028)
        raw_rows = []
        for i in range(120):
            xv = rng.gauss(0.0, 1.0)
            yv = 0.01 * xv + rng.gauss(0.0, 1.0)
            dur = 200.0 + rng.gauss(0.0, 20.0)
            if i == 119:
                xv = 9.5
                yv = 6.5
                dur = 4.0
            raw_rows.append({"y": yv, "x": xv, "dur": dur})
        res = compute_winsorize_robustness_matrix(raw_rows, "y", "x", duration_var="dur")
        assert res["specifications"][0]["significant_at_005"] is True
        assert "ROBUSTNESS_SPEC_SIGNIFICANCE_ATTENUATED" in res["diagnostics"]
    elif win_case == "honest_null_effect_nonsignificant_across_all_4_specs":
        sb = _make_robustness_sandbox(n=140, true_beta=0.0, confounder_loading_x=0.0, confounder_loading_y=0.3, seed=20264033)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"]).data
        assert all(not s["significant_at_005"] for s in res["specifications"])
    elif win_case == "binary_dummy_predictor_or_control_skipped_by_winsorize_no_collapse":
        sb = _make_robustness_sandbox(n=140, true_beta=0.65)
        res = sb.compute_winsorize_robustness_matrix("sat_y", "bin_sub", ["ctrl_1", "qual_x"]).data
        assert res["clipped_summary"]["predictor_clipped_low"] == 0
        assert res["clipped_summary"]["predictor_clipped_high"] == 0
    elif win_case == "with_multiple_controls_4_vars_consistent":
        sb = _make_robustness_sandbox(n=180, extra_controls=4)
        res = sb.compute_winsorize_robustness_matrix(
            "sat_y", "qual_x", ["ctrl_1", "ctrl_2", "ctrl_3", "ctrl_4"], duration_var="dur_sec"
        ).data
        assert len(res["control_labels"]) == 4 and res["robustness_passed"] is True
    elif win_case == "custom_winsorize_5_95_quantiles":
        sb = _make_robustness_sandbox(n=140)
        res = sb.compute_winsorize_robustness_matrix(
            "sat_y", "qual_x", ["ctrl_1"], winsorize_lower_quantile=0.05, winsorize_upper_quantile=0.95
        ).data
        assert res["specifications"][1]["label"] == "5%–95% 双侧缩尾规格"
        assert res["clipped_summary"]["predictor_clipped_low"] >= 6
    elif win_case == "custom_duration_10_90_quantiles":
        sb = _make_robustness_sandbox(n=120, with_duration=True)
        res = sb.compute_winsorize_robustness_matrix(
            "sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec", duration_lower_quantile=0.10, duration_upper_quantile=0.90
        ).data
        assert 94 <= res["subsample_retained_count"] <= 98
    elif win_case == "missing_rows_listwise_deletion_and_partial_missing_duration":
        sb = _make_robustness_sandbox(n=120, missing_count=5, with_duration=True)
        for r in sb.active_rows[10:15]:
            r.answers["dur_sec"] = None
        res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
        assert res["n_effective"] == 115 and res["missing_rows_excluded"] == 5
        assert res["subsample_mode"] == "duration_trimmed"
    else:  # alias_compute_winsorize_subsample_robustness_identical
        sb = _make_robustness_sandbox(n=100)
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        r1 = compute_winsorize_robustness_matrix(raw_dicts, "sat_y", "qual_x", ["ctrl_1"])
        r2 = compute_winsorize_subsample_robustness(raw_dicts, "sat_y", "qual_x", ["ctrl_1"])
        assert r1["result_hash"] == r2["result_hash"]
        return

    _assert_wave40_prose_hygiene(res["summary"])
    _assert_wave40_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    "math_win_case",
    (
        "quantile_linear_exact_endpoints_quartiles_and_interpolation",
        "winsorize_series_clips_exact_tail_counts",
        "winsorize_series_binary_guard_preserves_0_1",
        "lad_median_regression_exact_collinear_noiseless_line",
        "lad_median_immune_to_single_vertical_y_outlier",
        "outcome_location_shift_preserves_all_4_slopes_to_6_decimals",
        "positive_rescaling_scales_betas_preserves_t_p_and_shift_pct",
        "spec1_relative_shift_always_zero",
        "module_level_raw_dicts_winsorize_parity",
        "deterministic_repeat_sha256_hash_winsorize",
    ),
)
def test_quantile_winsorize_and_lad_median_identities(math_win_case: str) -> None:
    if math_win_case == "quantile_linear_exact_endpoints_quartiles_and_interpolation":
        arr = [10.0, 20.0, 30.0, 40.0, 50.0]
        assert quantile_linear(arr, 0.0) == 10.0
        assert quantile_linear(arr, 1.0) == 50.0
        assert quantile_linear(arr, 0.25) == 20.0
        assert quantile_linear(arr, 0.10) == pytest.approx(14.0, abs=1e-9)
        assert quantile_linear([42.0], 0.50) == 42.0
    elif math_win_case == "winsorize_series_clips_exact_tail_counts":
        vals = [float(i) for i in range(101)]  # 0..100: q01 == 1.0, q99 == 99.0
        w = winsorize_series(vals, 0.01, 0.99)
        assert w["skipped_binary"] is False
        assert w["lower_bound"] == pytest.approx(1.0, abs=1e-9)
        assert w["upper_bound"] == pytest.approx(99.0, abs=1e-9)
        assert w["clipped_low_count"] == 1 and w["clipped_high_count"] == 1
    elif math_win_case == "winsorize_series_binary_guard_preserves_0_1":
        # Even if 1 occurs only once in 200 rows (0.5% < 1%), binary guard prevents collapsing to all-zero!
        vals = [0.0] * 199 + [1.0]
        w = winsorize_series(vals, 0.01, 0.99)
        assert w["skipped_binary"] is True
        assert w["values"][-1] == 1.0
    elif math_win_case == "lad_median_regression_exact_collinear_noiseless_line":
        rows = [{"x": float(i), "y": 3.5 + 1.25 * float(i) + (1e-5 if i % 2 == 0 else -1e-5)} for i in range(40)]
        res = compute_winsorize_robustness_matrix(rows, "y", "x")
        assert res["specifications"][3]["beta"] == pytest.approx(1.25, abs=1e-4)
    elif math_win_case == "lad_median_immune_to_single_vertical_y_outlier":
        rows = [{"x": float(i - 25), "y": 2.0 + 0.80 * float(i - 25) + (0.05 if i % 2 == 0 else -0.05)} for i in range(50)]
        rows[25]["y"] = 5000.0  # Huge vertical spike at x = 0!
        res = compute_winsorize_robustness_matrix(rows, "y", "x")
        assert res["specifications"][3]["beta"] == pytest.approx(0.80, abs=2e-2)
    else:
        sb = _make_robustness_sandbox(n=120, true_beta=0.65, seed=20264060)
        r_base = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
        if math_win_case == "outcome_location_shift_preserves_all_4_slopes_to_6_decimals":
            shifted = [{**r.answers, "sat_y": float(r.answers["sat_y"]) + 250.0} for r in sb.active_rows]
            r_sh = compute_winsorize_robustness_matrix(shifted, "sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec")
            for idx_s in range(4):
                assert r_sh["specifications"][idx_s]["beta"] == pytest.approx(
                    r_base["specifications"][idx_s]["beta"], abs=1e-5
                )
        elif math_win_case == "positive_rescaling_scales_betas_preserves_t_p_and_shift_pct":
            scaled = [{**r.answers, "sat_y": float(r.answers["sat_y"]) * 5.0} for r in sb.active_rows]
            r_sc = compute_winsorize_robustness_matrix(scaled, "sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec")
            assert r_sc["max_relative_shift_pct"] == pytest.approx(r_base["max_relative_shift_pct"], abs=1e-4)
            for idx_s in range(4):
                assert r_sc["specifications"][idx_s]["beta"] == pytest.approx(
                    r_base["specifications"][idx_s]["beta"] * 5.0, abs=1e-4
                )
        elif math_win_case == "spec1_relative_shift_always_zero":
            assert r_base["specifications"][0]["relative_shift_pct"] == 0.0
        elif math_win_case == "module_level_raw_dicts_winsorize_parity":
            raw_dicts = [dict(r.answers) for r in sb.active_rows]
            r_mod = compute_winsorize_robustness_matrix(raw_dicts, "sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec")
            assert r_mod["max_relative_shift_pct"] == r_base["max_relative_shift_pct"]
        else:
            sb2 = _make_robustness_sandbox(n=120, true_beta=0.65, seed=20264060)
            r2 = sb2.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec").data
            assert r2["result_hash"] == r_base["result_hash"]


@pytest.mark.parametrize(
    ("bad_win", "expected_err"),
    (
        ("predictor_equals_outcome_rejected", "distinct_variables_required_for_winsorize"),
        ("duplicate_or_overlapping_control_rejected", "distinct_variables_required_for_winsorize"),
        ("winsorize_lower_quantile_zero_or_gt_020_rejected", "invalid_winsorize_quantiles"),
        ("winsorize_upper_quantile_lt_080_or_one_rejected", "invalid_winsorize_quantiles"),
        ("duration_quantiles_inverted_or_out_of_bounds_rejected", "invalid_duration_quantiles"),
        ("insufficient_rows_lt_20_rejected", "insufficient_rows_for_winsorize_robustness"),
        ("zero_variance_outcome_rejected", "zero_variance_outcome_in_robustness_ols"),
        ("zero_variance_predictor_rejected", "zero_variance_predictor_in_robustness_ols"),
        ("perfect_collinear_control_rejected", "collinear_design_matrix_in_robustness_ols"),
        ("open_text_duration_or_outcome_privacy_blocked", "open_text_withheld_by_privacy_guard"),
    ),
)
def test_winsorize_fast_fail_and_privacy_guards(bad_win: str, expected_err: str) -> None:
    if bad_win == "insufficient_rows_lt_20_rejected":
        sb_tiny = _make_robustness_sandbox(n=14)
        with pytest.raises(ValueError, match=expected_err):
            sb_tiny.compute_winsorize_robustness_matrix("sat_y", "qual_x")
        return

    sb = _make_robustness_sandbox(n=60)
    if bad_win == "predictor_equals_outcome_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "sat_y")
    elif bad_win == "duplicate_or_overlapping_control_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1", "qual_x"])
    elif bad_win == "winsorize_lower_quantile_zero_or_gt_020_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", winsorize_lower_quantile=0.0)
    elif bad_win == "winsorize_upper_quantile_lt_080_or_one_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", winsorize_upper_quantile=1.0)
    elif bad_win == "duration_quantiles_inverted_or_out_of_bounds_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", duration_lower_quantile=0.35)
    elif bad_win == "zero_variance_outcome_rejected":
        for r in sb.active_rows:
            r.answers["sat_y"] = 3.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x")
    elif bad_win == "zero_variance_predictor_rejected":
        for r in sb.active_rows:
            r.answers["qual_x"] = 3.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x")
    elif bad_win == "perfect_collinear_control_rejected":
        for r in sb.active_rows:
            r.answers["ctrl_1"] = 2.0 * float(r.answers["qual_x"]) + 1.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"])
    else:
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", duration_var="open_note")


@pytest.mark.parametrize(
    "win_hygiene",
    (
        "method_slug_winsorize_robustness",
        "simulated_classification_flag",
        "seven_column_four_row_booktabs_table",
        "spec_ids_exact_four_canonical_order",
        "students_t_header_and_summary_spaced",
        "zero_curly_braces_and_zero_lenticular_brackets",
        "formatted_p_never_zero_truncated",
        "variables_include_outcome_predictor_duration_control",
        "evidence_ref_matches_snapshot_id",
        "metrics_six_items_complete",
        "chinese_non_causal_interpretation_clean",
        "pii_canary_never_leaks_into_winsorize_receipt",
    ),
)
def test_winsorize_snapshot_and_prose_hygiene(win_hygiene: str) -> None:
    cls_tag = "simulated" if win_hygiene == "simulated_classification_flag" else "actual"
    sb = _make_robustness_sandbox(n=140, classification=cls_tag)
    tr = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec")
    snap = export_registered_results(sb)[0]

    if win_hygiene == "method_slug_winsorize_robustness":
        assert snap["method"] == "winsorize-robustness"
    elif win_hygiene == "simulated_classification_flag":
        assert snap["classification"] == "simulated"
    elif win_hygiene == "seven_column_four_row_booktabs_table":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 4
    elif win_hygiene == "spec_ids_exact_four_canonical_order":
        assert [s["id"] for s in tr.data["specifications"]] == [
            "baseline_full",
            "winsorized_1_99",
            "trimmed_high_reliability_subsample",
            "median_lad_regression",
        ]
    elif win_hygiene == "students_t_header_and_summary_spaced":
        assert snap["headers"][4] == "Student's t" and "Student's t" in tr.data["summary"]
    elif win_hygiene == "zero_curly_braces_and_zero_lenticular_brackets":
        for row in snap["rows"]:
            for cell in row:
                assert not _CURLY_BRACE_RE.search(str(cell))
                assert not _FORBIDDEN_BRACKET_RE.search(str(cell))
    elif win_hygiene == "formatted_p_never_zero_truncated":
        assert all(s["p_formatted"] == "p < 0.0001" for s in tr.data["specifications"])
    elif win_hygiene == "variables_include_outcome_predictor_duration_control":
        assert snap["variables"] == ["sat_y", "qual_x", "dur_sec", "ctrl_1"]
    elif win_hygiene == "evidence_ref_matches_snapshot_id":
        assert tr.evidence_refs == [snap["id"]]
    elif win_hygiene == "metrics_six_items_complete":
        assert len(snap["metrics"]) == 6
    elif win_hygiene == "chinese_non_causal_interpretation_clean":
        _assert_wave40_prose_hygiene(snap["nonCausalInterpretation"])
    else:
        assert PII_CANARY not in json.dumps(tr.data, ensure_ascii=False)


# ==============================================================================
# 3. Autonomous Suite, Milestones, Replay & 12/14/16-Key Exhibit Contract — 22 cases
# ==============================================================================


@pytest.mark.parametrize(
    ("method_slug", "exhibit_key"),
    (
        ("oster-bounds", "oster_bounds"),
        ("winsorize-robustness", "winsorize_robustness"),
    ),
)
def test_grand_finals_empirical_suite_registers_wave40_snapshots(
    method_slug: str,
    exhibit_key: str,
) -> None:
    sb = _make_robustness_sandbox(n=140, true_beta=0.70)
    suite = run_grand_finals_empirical_suite(
        sb,
        oster_outcome="sat_y",
        oster_predictor="qual_x",
        oster_controls=["ctrl_1", "ctrl_2"],
        winsorize_outcome="sat_y",
        winsorize_predictor="qual_x",
        winsorize_controls=["ctrl_1", "ctrl_2"],
        winsorize_duration_var="dur_sec",
    )
    assert len(suite["executed_snapshots"]) == 2
    assert len(suite["exhibits"]) == 16
    ex = suite["exhibits"][exhibit_key]
    assert ex is not None and ex["method"] == method_slug
    _assert_wave40_prose_hygiene(ex["non_causal_interpretation"])

    reg_by_method = {r["method"]: r for r in suite["registered_results"]}
    assert method_slug in reg_by_method
    assert reg_by_method[method_slug]["id"] == ex["snapshot_id"]
    _assert_wave40_prose_hygiene(reg_by_method[method_slug]["nonCausalInterpretation"])

    # Historical map size invariants across CI-BE-38 & CI-BE-12
    assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
    assert len(MECHANISM_SNAPSHOT_METHOD_MAP) == 5
    assert len(PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP) == 2
    assert ROBUSTNESS_SNAPSHOT_METHOD_MAP == {
        "compute_oster_sensitivity_bounds": "oster-bounds",
        "compute_winsorize_robustness_matrix": "winsorize-robustness",
    }


@pytest.mark.parametrize(
    ("diag_code", "expected_milestone", "expected_substr"),
    (
        ("OSTER_BREAKDOWN_DELTA_BELOW_ONE", True, "|δ*|<1.00"),
        ("OSTER_IDENTIFIED_SET_INCLUDES_ZERO", True, "识别区间跨零"),
        ("ROBUSTNESS_SPEC_DIRECTION_FLIP", True, "符号反转"),
        ("ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT", True, "50%"),
        ("OSTER_ROBUSTNESS_PASSED", False, "基础分布审计"),
        ("WINSORIZE_FOUR_SPEC_ROBUST_PASSED", False, "基础分布审计"),
        ("OSTER_WEAK_CONTROL_DELTA_R2", False, "基础分布审计"),
        ("ROBUSTNESS_SPEC_SIGNIFICANCE_ATTENUATED", False, "基础分布审计"),
    ),
)
def test_wave40_milestone_diagnostics_and_prescriptions(
    diag_code: str,
    expected_milestone: bool,
    expected_substr: str,
) -> None:
    assert _is_milestone_diagnostic(diag_code) is expected_milestone
    if expected_milestone:
        assert diag_code in MILESTONE_DIAGNOSTIC_PREFIXES
        msg = _propose_milestone_action([diag_code])
        assert expected_substr in msg
        _assert_wave40_prose_hygiene(msg)
    else:
        msg = _propose_milestone_action([])
        assert expected_substr in msg


@pytest.mark.parametrize(
    "loop_mode",
    (
        "full_autonomous_oster_and_winsorize",
        "milestone_pause_on_oster_breakdown_and_resume_replay",
    ),
)
def test_autonomous_research_core_executes_and_replays_wave40_tools(loop_mode: str) -> None:
    fragile = loop_mode == "milestone_pause_on_oster_breakdown_and_resume_replay"
    sb = _make_robustness_sandbox(
        n=150,
        true_beta=0.08 if fragile else 0.72,
        confounder_loading_x=0.92 if fragile else 0.25,
        confounder_loading_y=0.88 if fragile else 0.45,
        noise_sd=0.90 if fragile else 0.50,
        seed=20264088,
    )

    class _MockTenKProvider:
        def __init__(self) -> None:
            self.calls = 0

        async def agent_step(self, _cfg: Any, _key: str, messages: list[dict[str, Any]], *, tools: Any, tool_choice: str, **_: Any) -> Any:
            self.calls += 1
            if self.calls == 1 and tool_choice != "none":
                return SimpleNamespace(
                    reasoning="执行 Oster 未观测混淆偏误边界与四规格双侧缩尾稳健性核验。",
                    text="",
                    tool_calls=[
                        SimpleNamespace(
                            id="tc_ost",
                            name="compute_oster_sensitivity_bounds",
                            arguments={"outcome": "sat_y", "predictor": "qual_x", "controls": ["ctrl_1", "ctrl_2"]},
                        ),
                        SimpleNamespace(
                            id="tc_win",
                            name="compute_winsorize_robustness_matrix",
                            arguments={
                                "outcome": "sat_y",
                                "predictor": "qual_x",
                                "controls": ["ctrl_1", "ctrl_2"],
                                "duration_var": "dur_sec",
                            },
                        ),
                    ],
                )
            if any("独立方法学审稿人" in str(m.get("content") or "") or "falsification" in str(m.get("content") or "") for m in messages):
                return SimpleNamespace(
                    reasoning="审稿复核通过。",
                    text=json.dumps({"decision": "approve", "audit_summary": "稳健性与混淆边界核验一致。", "required_fixes": []}, ensure_ascii=False),
                    tool_calls=[],
                )
            return SimpleNamespace(
                reasoning="收束结论。",
                text=json.dumps({"final": {"mother_insight": "助餐品质关联经受四规格缩尾与混淆边界检验。", "summary": "已完成全部稳健性检验。"}}, ensure_ascii=False),
                tool_calls=[],
            )

    saved_cps: list[dict[str, Any]] = []

    def _save_cp(cp: dict[str, Any], _graph: dict[str, Any], status: str, _used: int) -> None:
        if status == "awaiting_milestone":
            saved_cps.append(cp)

    view = asyncio.run(
        execute_autonomous_research_core(
            project_id="00000000-0000-4000-8000-000000000057",
            goal="社区助餐核心结论稳健性与未观测混淆边界研究",
            geography="浙江省湖州市",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated" if fragile else "full_autonomous",
            max_tool_calls=16,
            sandbox=sb,
            dataset_title="湖州助餐稳健性调查数据",
            provider=_MockTenKProvider(),
            save_checkpoint=_save_cp,
        )
    )
    if not fragile:
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"oster-bounds", "winsorize-robustness"}.issubset(methods)
    else:
        assert view["status"] == "awaiting_milestone"
        assert "OSTER_BREAKDOWN_DELTA_BELOW_ONE" in view["pendingMilestone"]["detectedDiagnostics"]
        assert saved_cps
        sb_fresh = _make_robustness_sandbox(
            n=150,
            true_beta=0.08,
            confounder_loading_x=0.92,
            confounder_loading_y=0.88,
            noise_sd=0.90,
            seed=20264088,
        )
        resumed = _MockTenKProvider()
        resumed.calls = 1
        final_view = asyncio.run(
            execute_autonomous_research_core(
                project_id="00000000-0000-4000-8000-000000000057",
                goal="社区助餐核心结论稳健性与未观测混淆边界研究",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_fresh,
                dataset_title="湖州助餐稳健性调查数据",
                provider=resumed,
                resume_state=saved_cps[-1],
                steering_note="诚实披露遗漏混杂敏感边界并采用缩尾稳健估计。",
            )
        )
        assert final_view["status"] == "completed"
        methods = {r["method"] for r in final_view["registeredResults"]}
        assert {"oster-bounds", "winsorize-robustness"}.issubset(methods)


@pytest.mark.parametrize(
    "tier_check",
    (
        "default_empty_sandbox_preserves_12_keys",
        "wave39_flag_exposes_14_keys",
        "wave40_flag_exposes_16_keys_with_none",
        "executing_oster_auto_exposes_16_keys",
        "executing_winsorize_auto_exposes_16_keys",
        "oster_exhibit_fields_complete",
        "winsorize_exhibit_fields_complete",
        "wave39_keys_preserved_in_wave40_exhibits",
        "wave38_ordinal_lpa_keys_preserved_in_wave40",
        "wave36_specialty_keys_preserved_in_wave40",
    ),
)
def test_summarize_grand_finals_exhibits_12_14_16_key_tiered_compat(tier_check: str) -> None:
    sb = _make_robustness_sandbox(n=80)
    if tier_check == "default_empty_sandbox_preserves_12_keys":
        assert len(summarize_grand_finals_exhibits(sb)) == 12
    elif tier_check == "wave39_flag_exposes_14_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
    elif tier_check == "wave40_flag_exposes_16_keys_with_none":
        ex16 = summarize_grand_finals_exhibits(sb, include_robustness=True)
        assert len(ex16) == 16
        assert ex16["oster_bounds"] is None and ex16["winsorize_robustness"] is None
    elif tier_check == "executing_oster_auto_exposes_16_keys":
        sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 16 and ex["oster_bounds"] is not None
    elif tier_check == "executing_winsorize_auto_exposes_16_keys":
        sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 16 and ex["winsorize_robustness"] is not None
    elif tier_check == "oster_exhibit_fields_complete":
        sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1"])
        ob = summarize_grand_finals_exhibits(sb)["oster_bounds"]
        assert ob["robustness_passed"] is True and len(ob["delta_curve"]) == 8
    elif tier_check == "winsorize_exhibit_fields_complete":
        sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ["ctrl_1"], duration_var="dur_sec")
        wr = summarize_grand_finals_exhibits(sb)["winsorize_robustness"]
        assert wr["direction_consistent_count"] == 4 and len(wr["specifications"]) == 4
    elif tier_check == "wave39_keys_preserved_in_wave40_exhibits":
        ex16 = summarize_grand_finals_exhibits(sb, include_robustness=True)
        assert {"psychometric_validity", "spatial_moran"}.issubset(ex16.keys())
    elif tier_check == "wave38_ordinal_lpa_keys_preserved_in_wave40":
        ex16 = summarize_grand_finals_exhibits(sb, include_robustness=True)
        assert {"ordinal_parallel", "latent_profile"}.issubset(ex16.keys())
    else:
        ex16 = summarize_grand_finals_exhibits(sb, include_robustness=True)
        assert {"kano_demand", "fsqca_config", "conjoint_wtp", "psm_balance"}.issubset(ex16.keys())


# ==============================================================================
# 4. Live Cross-Stack 6-Decimal Numerical Parity with Frontend TS Engine — 8 cases
# ==============================================================================


def _run_frontend_robustness_ts(payload: dict[str, Any]) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[3]
    fe_mod = (repo_root / "apps" / "frontend" / "lib" / "robustness-and-sensitivity-weaver.ts").as_uri()
    node_bin = shutil.which("node")
    assert node_bin is not None
    js_code = f"""
import {{
  computeOsterSensitivityBounds,
  computeWinsorizeSubsampleRobustness,
  quantileLinear,
  winsorizeSeries,
}} from {json.dumps(fe_mod)};
const payload = JSON.parse(process.argv[1]);
let out;
if (payload.mode === 'oster') {{
  out = computeOsterSensitivityBounds(payload.input);
}} else if (payload.mode === 'winsorize') {{
  out = computeWinsorizeSubsampleRobustness(payload.input);
}} else {{
  out = {{
    quantiles: payload.qs.map(q => quantileLinear(payload.sortedValues, q)),
    winsorized: winsorizeSeries(payload.rawValues, payload.lowerQ, payload.upperQ),
  }};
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
        "oster_robust_pass_6_decimal_parity",
        "oster_breakdown_crosses_zero_6_decimal_parity",
        "oster_suppressor_and_explicit_rmax_override_6_decimal_parity",
        "oster_high_r2_cap_at_one_and_missing_rows_6_decimal_parity",
        "winsorize_with_duration_trimmed_all_4_specs_6_decimal_parity",
        "winsorize_extremity_trimmed_and_binary_control_skip_6_decimal_parity",
        "winsorize_outlier_direction_flip_and_warnings_6_decimal_parity",
        "quantile_linear_and_winsorize_series_direct_6_decimal_parity",
    ),
)
def test_cross_stack_6_decimal_parity_with_frontend_weaver_ts(parity_case: str) -> None:
    if parity_case == "quantile_linear_and_winsorize_series_direct_6_decimal_parity":
        rng = random.Random(20264099)
        raw_vals = [round(rng.gauss(10.0, 4.5), 6) for _ in range(137)]
        sorted_vals = sorted(raw_vals)
        qs = [0.0, 0.01, 0.05, 0.25, 0.50, 0.75, 0.90, 0.95, 0.99, 1.0]
        ts_out = _run_frontend_robustness_ts({
            "mode": "primitives",
            "sortedValues": sorted_vals,
            "qs": qs,
            "rawValues": raw_vals,
            "lowerQ": 0.01,
            "upperQ": 0.99,
        })
        for idx_q, q in enumerate(qs):
            assert quantile_linear(sorted_vals, q) == pytest.approx(ts_out["quantiles"][idx_q], abs=1e-9)
        py_w = winsorize_series(raw_vals, 0.01, 0.99)
        assert py_w["lower_bound"] == pytest.approx(ts_out["winsorized"]["lowerBound"], abs=1e-9)
        assert py_w["upper_bound"] == pytest.approx(ts_out["winsorized"]["upperBound"], abs=1e-9)
        assert py_w["clipped_low_count"] == ts_out["winsorized"]["clippedLowCount"]
        assert py_w["clipped_high_count"] == ts_out["winsorized"]["clippedHighCount"]
        for pv, tv in zip(py_w["values"], ts_out["winsorized"]["values"]):
            assert pv == pytest.approx(tv, abs=1e-9)
        return

    if parity_case.startswith("oster_"):
        if parity_case == "oster_robust_pass_6_decimal_parity":
            sb = _make_robustness_sandbox(n=150, true_beta=0.72, confounder_loading_x=0.30, confounder_loading_y=0.50, seed=20264091)
            ovr = None
        elif parity_case == "oster_breakdown_crosses_zero_6_decimal_parity":
            sb = _make_robustness_sandbox(
                n=160, true_beta=0.09, confounder_loading_x=0.92, confounder_loading_y=0.88, noise_sd=0.92, seed=20264092
            )
            ovr = None
        elif parity_case == "oster_suppressor_and_explicit_rmax_override_6_decimal_parity":
            sb = _make_robustness_sandbox(
                n=140, true_beta=0.62, confounder_loading_x=-0.50, confounder_loading_y=0.65, noise_sd=0.75, seed=20264093
            )
            ovr = 0.88
        else:
            sb = _make_robustness_sandbox(n=135, true_beta=0.92, noise_sd=0.14, missing_count=4, seed=20264094)
            ovr = None

        py_res = sb.compute_oster_sensitivity_bounds("sat_y", "qual_x", ["ctrl_1", "ctrl_2"], r_max_override=ovr).data
        ts_input: dict[str, Any] = {
            "predictor": [r.answers.get("qual_x") for r in sb.active_rows],
            "outcome": [r.answers.get("sat_y") for r in sb.active_rows],
            "controls": [
                [r.answers.get("ctrl_1") for r in sb.active_rows],
                [r.answers.get("ctrl_2") for r in sb.active_rows],
            ],
        }
        if ovr is not None:
            ts_input["rMaxOverride"] = ovr
        ts_res = _run_frontend_robustness_ts({"mode": "oster", "input": ts_input})

        assert py_res["n_effective"] == ts_res["n"]
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"]
        assert py_res["robustness_passed"] is ts_res["robustnessPassed"]
        assert py_res["excludes_zero"] is ts_res["excludesZero"]
        assert py_res["uncontrolled_model"]["beta"] == pytest.approx(ts_res["uncontrolledModel"]["beta"], abs=1e-6)
        assert py_res["uncontrolled_model"]["r_squared"] == pytest.approx(ts_res["uncontrolledModel"]["rSquared"], abs=1e-6)
        assert py_res["controlled_model"]["beta"] == pytest.approx(ts_res["controlledModel"]["beta"], abs=1e-6)
        assert py_res["controlled_model"]["r_squared"] == pytest.approx(ts_res["controlledModel"]["rSquared"], abs=1e-6)
        assert py_res["r_max"] == pytest.approx(ts_res["rMax"], abs=1e-6)
        assert py_res["beta_star"] == pytest.approx(ts_res["betaStar"], abs=1e-6)
        assert py_res["delta_star"] == pytest.approx(ts_res["deltaStar"], abs=1e-6)
        for p_pt, t_pt in zip(py_res["delta_curve"], ts_res["deltaCurve"]):
            assert p_pt["beta_star"] == pytest.approx(t_pt["betaStar"], abs=1e-6)
        for p_gr, t_gr in zip(py_res["r_max_grid"], ts_res["rMaxGrid"]):
            assert p_gr["beta_star_at_delta_one"] == pytest.approx(t_gr["betaStarAtDeltaOne"], abs=1e-6)
            assert p_gr["delta_star"] == pytest.approx(t_gr["deltaStar"], abs=1e-6)
    else:
        if parity_case == "winsorize_with_duration_trimmed_all_4_specs_6_decimal_parity":
            sb = _make_robustness_sandbox(n=145, true_beta=0.68, with_duration=True, missing_count=3, seed=20264095)
            ctrls = ["ctrl_1", "ctrl_2"]
            dur_var: str | None = "dur_sec"
        elif parity_case == "winsorize_extremity_trimmed_and_binary_control_skip_6_decimal_parity":
            sb = _make_robustness_sandbox(n=130, true_beta=-0.64, with_duration=False, seed=20264096)
            ctrls = ["ctrl_1", "bin_sub"]
            dur_var = None
        else:
            sb = _make_robustness_sandbox(n=140, true_beta=0.55, inject_leverage_outlier=True, with_duration=True, seed=20264097)
            ctrls = ["ctrl_1"]
            dur_var = "dur_sec"

        py_res = sb.compute_winsorize_robustness_matrix("sat_y", "qual_x", ctrls, duration_var=dur_var).data
        ts_input = {
            "predictor": [r.answers.get("qual_x") for r in sb.active_rows],
            "outcome": [r.answers.get("sat_y") for r in sb.active_rows],
            "controls": [[r.answers.get(c) for r in sb.active_rows] for c in ctrls],
        }
        if dur_var is not None:
            ts_input["duration"] = [r.answers.get(dur_var) for r in sb.active_rows]
        ts_res = _run_frontend_robustness_ts({"mode": "winsorize", "input": ts_input})

        assert py_res["n_effective"] == ts_res["n"]
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"]
        assert py_res["subsample_mode"] == ts_res["subsampleMode"]
        assert py_res["subsample_retained_count"] == ts_res["subsampleRetainedCount"]
        assert py_res["direction_consistent_count"] == ts_res["directionConsistentCount"]
        assert py_res["robustness_passed"] is ts_res["robustnessPassed"]
        assert py_res["max_relative_shift_pct"] == pytest.approx(ts_res["maxRelativeShiftPct"], abs=1e-6)
        for s_idx in range(4):
            ps = py_res["specifications"][s_idx]
            ts_s = ts_res["specifications"][s_idx]
            assert ps["sample_size"] == ts_s["sampleSize"]
            assert ps["beta"] == pytest.approx(ts_s["beta"], abs=1e-6)
            assert ps["se"] == pytest.approx(ts_s["se"], abs=1e-6)
            assert ps["t_stat"] == pytest.approx(ts_s["tStat"], abs=1e-5)
            assert ps["p_value"] == pytest.approx(ts_s["pValue"], abs=1e-5)
            assert ps["fit_statistic"] == pytest.approx(ts_s["fitStatistic"], abs=1e-6)
            assert ps["relative_shift_pct"] == pytest.approx(ts_s["relativeShiftPct"], abs=1e-6)
