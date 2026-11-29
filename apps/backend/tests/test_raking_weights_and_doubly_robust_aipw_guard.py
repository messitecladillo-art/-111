"""Permanent CI guard #61 (CI-BE-61) for Deming-Stephan IPF Raking & Doubly Robust AIPW (VanderWeele E-value).

Locks 6-decimal-place cross-stack numerical isomorphism with `apps/frontend/lib/raking-and-doubly-robust-weaver.ts`,
listwise missing-row deletion (zero imputation), water-filling sum-to-n bounded weight projection, Kish (1965)
effective sample size `n_eff` & `Deff_w`, Woodruff-Taylor linearized standard errors, doubly-robust AIPW consistency
under misspecified propensity or outcome models, VanderWeele & Ding (2017) E-value sensitivity thresholds, built-in
vector SVG plot roundtrip (`#17` & `#18`), tiered `12 / 14 / 16 / 18`-key exhibit backward compatibility, and strict
Chinese academic non-causal prose & de-tech hygiene.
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
from multi_agent.plot_sandbox import (
    build_snapshot_plot_script,
    execute_sandbox_plot,
    plot_propensity_overlap_and_aipw_evalue,
    plot_raking_weight_calibration,
)
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    compute_doubly_robust_aipw,
    compute_raking_post_stratification,
    compute_vanderweele_evalue_from_d,
    project_bounded_sum_weights,
    run_doubly_robust_aipw,
    run_raking_post_stratification,
)

PII_CANARY = "受访者保密身份证号330502199605188888_沈某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_CURLY_BRACE_RE = re.compile(r"[{}]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"必然导致|直接驱动|证明因果|彻底消除选择偏误|确立因果")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK|Bento|Prompt)\b|Track\s*[12]|沙盒|算子|有向图|有向无环图|大语言模型|大模型|提示词|兜底|Q/A",
    re.IGNORECASE,
)


def _assert_wave41_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _CURLY_BRACE_RE.search(text), f"Forbidden non-math curly brace in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


def _make_raking_sandbox(
    *,
    n: int = 150,
    skew_mode: str = "moderate",
    missing_count: int = 0,
    seed: int = 20264101,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    questions: list[dict[str, Any]] = [
        {
            "id": "age_grp",
            "variable": "age_grp",
            "text": "受访者年龄分层",
            "type": "single",
            "choices": [
                {"code": "youth", "label": "青年群体"},
                {"code": "middle", "label": "中年群体"},
                {"code": "senior", "label": "银发群体"},
            ],
        },
        {
            "id": "gender_grp",
            "variable": "gender_grp",
            "text": "受访者性别构成",
            "type": "single",
            "choices": [
                {"code": "male", "label": "男性"},
                {"code": "female", "label": "女性"},
            ],
        },
        {
            "id": "edu_grp",
            "variable": "edu_grp",
            "text": "受教育程度层级",
            "type": "single",
            "choices": [
                {"code": "basic", "label": "高中及以下"},
                {"code": "college", "label": "大专及本科"},
                {"code": "grad", "label": "研究生及以上"},
            ],
        },
        {"id": "spend_score", "variable": "spend_score", "text": "年度社区养老助餐支出评分", "type": "number"},
        {"id": "open_memo", "variable": "open_memo", "text": "受访者隐私开放题备注", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []

    for i in range(n):
        if skew_mode == "balanced":
            age = "youth" if (i % 10 < 3) else ("middle" if (i % 10 < 7) else "senior")
            gender = "male" if (i % 2 == 0) else "female"
            edu = "basic" if (i % 10 < 4) else ("college" if (i % 10 < 8) else "grad")
        elif skew_mode == "extreme":
            # Online convenience sample heavily oversampling youth & college, undersampling seniors & basic edu
            age = "senior" if i < max(6, n // 16) else ("middle" if i < max(20, n // 4) else "youth")
            gender = "female" if ((i * 3 + i // 4) % 5 != 0) else "male"
            edu = "basic" if ((i * 7 + 2) % 13 < 2) else ("grad" if ((i * 5 + 1) % 7 == 0) else "college")
        else:
            age = "youth" if (i % 10 < 5) else ("middle" if (i % 10 < 8) else "senior")
            gender = "female" if ((i // 3 + i) % 10 < 6) else "male"
            edu = "college" if ((i * 3 + i // 5) % 11 < 6) else ("basic" if ((i * 3 + i // 5) % 11 < 9) else "grad")

        age_eff = 1.65 if age == "senior" else (0.55 if age == "middle" else -0.45)
        edu_eff = 0.40 if edu == "grad" else (0.15 if edu == "college" else -0.25)
        gen_eff = 0.20 if gender == "female" else 0.0
        y_val = round(3.20 + age_eff + edu_eff + gen_eff + rng.gauss(0.0, 0.38), 6)

        miss_start = n - missing_count
        miss_mid = miss_start + (missing_count // 2)
        age_ans: Any = None if (miss_start <= i < miss_mid) else age
        y_ans: Any = None if (i >= miss_mid and missing_count > 0) else y_val
        rows.append({
            "answers": {
                "age_grp": age_ans,
                "gender_grp": gender,
                "edu_grp": edu,
                "spend_score": y_ans,
                "open_memo": f"{PII_CANARY}_row_{i}",
            },
            "visibility": dict(vis),
        })

    return build_inline_sandbox(
        title="湖州县域养老服务样本代表性校准调查",
        questions=questions,
        rows=rows,
        classification=classification,
        ref="inline:wave41-raking-guard",
    )


def _make_aipw_sandbox(
    *,
    n: int = 200,
    true_ate: float = 1.50,
    propensity_strength: float = 0.85,
    nonlinear_propensity: bool = False,
    nonlinear_outcome: bool = False,
    noise_sd: float = 0.45,
    missing_count: int = 0,
    seed: int = 20264151,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    questions: list[dict[str, Any]] = [
        {"id": "treat_prog", "variable": "treat_prog", "text": "社区智慧助餐补贴参与状态", "type": "number"},
        {"id": "wellbeing_y", "variable": "wellbeing_y", "text": "老年营养健康综合指数", "type": "number"},
        {"id": "cov_age", "variable": "cov_age", "text": "标准化年龄分值", "type": "number"},
        {"id": "cov_income", "variable": "cov_income", "text": "家庭月均可支配收入分值", "type": "number"},
        {"id": "cov_chronic", "variable": "cov_chronic", "text": "慢性病日常照护负担分值", "type": "number"},
        {"id": "open_memo", "variable": "open_memo", "text": "受访者隐私访谈记录", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []

    for i in range(n):
        c1 = round(rng.gauss(0.0, 1.0), 6)
        c2 = round(rng.gauss(0.0, 1.0), 6)
        c3 = round(rng.gauss(0.0, 1.0), 6)

        if nonlinear_propensity:
            eta = -0.15 + propensity_strength * (0.85 * (c1 * c1 - 1.0) - 0.70 * c1 * c2 + 0.35 * c3)
        else:
            eta = -0.10 + propensity_strength * (0.75 * c1 - 0.55 * c2 + 0.45 * c3)
        prob_t = 1.0 / (1.0 + math.exp(-max(-20.0, min(20.0, eta))))
        t_val = 1 if rng.random() < prob_t else 0

        if nonlinear_outcome:
            base_y = 2.50 + 0.90 * (c1 * c1) - 0.75 * math.sin(c2) + 0.55 * c1 * c3
        else:
            base_y = 2.50 + 1.15 * c1 - 0.85 * c2 + 0.65 * c3

        y_val = round(base_y + true_ate * float(t_val) + rng.gauss(0.0, noise_sd), 6)

        t_ans: Any = None if i < (missing_count // 2) else t_val
        y_ans: Any = None if (missing_count // 2 <= i < missing_count) else y_val
        rows.append({
            "answers": {
                "treat_prog": t_ans,
                "wellbeing_y": y_ans,
                "cov_age": c1,
                "cov_income": c2,
                "cov_chronic": c3,
                "open_memo": f"{PII_CANARY}_aipw_{i}",
            },
            "visibility": dict(vis),
        })

    return build_inline_sandbox(
        title="湖州智慧助餐准实验观察评估调查",
        questions=questions,
        rows=rows,
        classification=classification,
        ref="inline:wave41-aipw-guard",
    )


# ==============================================================================
# 1. Deming-Stephan IPF Raking & Kish Effective Sample Size — 48 cases
# ==============================================================================


@pytest.mark.parametrize(
    "proj_case",
    (
        "empty_weights_returns_empty_zero_counts",
        "already_interior_weights_unchanged_and_sum_n",
        "low_tail_clipped_to_wmin_and_sum_preserved",
        "high_tail_clipped_to_wmax_and_sum_preserved",
        "simultaneous_two_sided_waterfilling_exact_sum_n",
        "custom_tight_bounds_050_200_respected",
        "invalid_bounds_fast_fail",
        "nonpositive_or_nan_raw_weights_fast_fail",
    ),
)
def test_project_bounded_sum_weights_waterfilling_invariants(proj_case: str) -> None:
    if proj_case == "empty_weights_returns_empty_zero_counts":
        res = project_bounded_sum_weights([], 0.25, 4.0)
        assert res == {"weights": [], "trimmed_low_count": 0, "trimmed_high_count": 0}
    elif proj_case == "already_interior_weights_unchanged_and_sum_n":
        raw = [0.6, 1.4, 0.8, 1.2, 1.0]
        res = project_bounded_sum_weights(raw, 0.25, 4.0)
        assert res["trimmed_low_count"] == 0 and res["trimmed_high_count"] == 0
        assert sum(res["weights"]) == pytest.approx(5.0, abs=1e-10)
        for pv, rv in zip(res["weights"], raw):
            assert pv == pytest.approx(rv, abs=1e-10)
    elif proj_case == "low_tail_clipped_to_wmin_and_sum_preserved":
        raw = [0.05, 0.08, 1.45, 1.42, 2.00]
        res = project_bounded_sum_weights(raw, 0.25, 4.0)
        assert res["trimmed_low_count"] == 2 and res["trimmed_high_count"] == 0
        assert sum(res["weights"]) == pytest.approx(5.0, abs=1e-9)
        assert all(0.25 - 1e-12 <= w <= 4.0 + 1e-12 for w in res["weights"])
    elif proj_case == "high_tail_clipped_to_wmax_and_sum_preserved":
        raw = [6.8, 0.55, 0.55, 0.55, 0.55, 0.50, 0.50, 0.50, 0.50, 0.50]
        raw = [v * 10.0 / sum(raw) for v in raw]
        res = project_bounded_sum_weights(raw, 0.25, 4.0)
        assert res["trimmed_high_count"] == 1
        assert max(res["weights"]) == pytest.approx(4.0, abs=1e-9)
        assert sum(res["weights"]) == pytest.approx(10.0, abs=1e-9)
    elif proj_case == "simultaneous_two_sided_waterfilling_exact_sum_n":
        raw = [0.04, 0.09, 7.50, 0.85, 0.90, 0.95, 1.00, 0.67]
        raw = [v * 8.0 / sum(raw) for v in raw]
        res = project_bounded_sum_weights(raw, 0.25, 4.0)
        assert res["trimmed_low_count"] >= 2 and res["trimmed_high_count"] == 1
        assert sum(res["weights"]) == pytest.approx(8.0, abs=1e-9)
        assert min(res["weights"]) >= 0.25 - 1e-12 and max(res["weights"]) <= 4.0 + 1e-12
    elif proj_case == "custom_tight_bounds_050_200_respected":
        raw = [0.15, 3.20, 0.85, 0.90, 0.90, 1.00]
        raw = [v * 6.0 / sum(raw) for v in raw]
        res = project_bounded_sum_weights(raw, 0.50, 2.00)
        assert sum(res["weights"]) == pytest.approx(6.0, abs=1e-9)
        assert min(res["weights"]) == pytest.approx(0.50, abs=1e-9)
        assert max(res["weights"]) == pytest.approx(2.00, abs=1e-9)
    elif proj_case == "invalid_bounds_fast_fail":
        for bad_lo, bad_hi in ((0.0, 4.0), (1.2, 4.0), (0.25, 0.9), (0.5, 0.5), (0.25, 25.0)):
            with pytest.raises(ValueError, match="invalid_raking_weight_bounds"):
                project_bounded_sum_weights([1.0, 1.0], bad_lo, bad_hi)
    else:
        with pytest.raises(ValueError, match="raw_weights_must_be_positive_finite"):
            project_bounded_sum_weights([1.0, 0.0, 2.0], 0.25, 4.0)
        with pytest.raises(ValueError, match="raw_weights_must_be_positive_finite"):
            project_bounded_sum_weights([1.0, float("nan"), 1.0], 0.25, 4.0)


@pytest.mark.parametrize(
    "raking_case",
    (
        "one_margin_exact_calibration_closed_form",
        "two_margin_ipf_converges_both_margins_to_targets",
        "three_margin_ipf_converges_and_preserves_sum_n",
        "dict_margin_shorthand_matches_list_spec_hash",
        "percentage_targets_match_proportion_targets_exactly",
        "choice_label_targets_resolved_automatically",
        "balanced_sample_yields_unit_deff_and_full_neff",
        "extreme_skew_triggers_deff_exceeds_150_and_trimming",
        "tight_cap_triggers_post_trim_margin_gap_warning",
        "woodruff_taylor_outcome_weighted_mean_and_shift_test",
        "omitted_outcome_returns_none_outcome_summary",
        "listwise_complete_case_deletion_zero_imputation",
        "derived_weight_stored_in_sandbox_zero_raw_row_leak",
        "module_wrapper_include_weights_returns_exact_vector",
        "deterministic_snapshot_id_and_result_hash",
        "builtin_svg_plot_17_renders_raking_receipt_zero_overlap",
    ),
)
def test_compute_raking_post_stratification_mathematical_properties(raking_case: str) -> None:
    age_t = {"youth": 0.30, "middle": 0.45, "senior": 0.25}
    gen_t = {"male": 0.50, "female": 0.50}
    edu_t = {"basic": 0.35, "college": 0.45, "grad": 0.20}

    if raking_case == "one_margin_exact_calibration_closed_form":
        sb = _make_raking_sandbox(n=120, skew_mode="moderate")
        res = sb.compute_raking_post_stratification([{"variable": "age_grp", "targets": age_t}]).data
        assert res["margin_count"] == 1 and res["ipf_converged"] is True
        assert res["max_post_raking_abs_diff_pct"] < 1e-4
        assert res["calibration_passed"] is True
    elif raking_case == "two_margin_ipf_converges_both_margins_to_targets":
        sb = _make_raking_sandbox(n=150, skew_mode="moderate")
        res = sb.compute_raking_post_stratification(
            [{"variable": "age_grp", "targets": age_t}, {"variable": "gender_grp", "targets": gen_t}]
        ).data
        assert res["margin_count"] == 2 and res["ipf_converged"] is True
        assert res["max_post_raking_abs_diff_pct"] < 1e-3
        assert "RAKING_CALIBRATION_PASSED" in res["diagnostics"]
    elif raking_case == "three_margin_ipf_converges_and_preserves_sum_n":
        sb = _make_raking_sandbox(n=180, skew_mode="moderate")
        res = sb.compute_raking_post_stratification(
            [
                {"variable": "age_grp", "targets": age_t},
                {"variable": "gender_grp", "targets": gen_t},
                {"variable": "edu_grp", "targets": edu_t},
            ],
            outcome="spend_score",
        ).data
        assert res["margin_count"] == 3 and res["ipf_converged"] is True
        assert res["weight_sum"] == pytest.approx(180.0, abs=1e-5)
        assert res["deff_w"] >= 1.0 and res["n_eff"] <= 180.0
        assert res["deff_w"] * res["n_eff"] == pytest.approx(180.0, abs=1e-3)
    elif raking_case == "dict_margin_shorthand_matches_list_spec_hash":
        sb1 = _make_raking_sandbox(n=120)
        sb2 = _make_raking_sandbox(n=120)
        r1 = sb1.compute_raking_post_stratification({"age_grp": age_t, "gender_grp": gen_t}, outcome="spend_score").data
        r2 = sb2.compute_raking_post_stratification(
            [{"variable": "age_grp", "targets": age_t}, {"variable": "gender_grp", "targets": gen_t}],
            outcome="spend_score",
        ).data
        assert r1["result_hash"] == r2["result_hash"]
    elif raking_case == "percentage_targets_match_proportion_targets_exactly":
        sb1 = _make_raking_sandbox(n=120)
        sb2 = _make_raking_sandbox(n=120)
        r1 = sb1.compute_raking_post_stratification({"age_grp": {"youth": 30.0, "middle": 45.0, "senior": 25.0}}).data
        r2 = sb2.compute_raking_post_stratification({"age_grp": age_t}).data
        assert r1["deff_w"] == r2["deff_w"] and r1["n_eff"] == r2["n_eff"]
    elif raking_case == "choice_label_targets_resolved_automatically":
        sb = _make_raking_sandbox(n=120)
        res = sb.compute_raking_post_stratification(
            {"age_grp": {"青年群体": 30.0, "中年群体": 45.0, "银发群体": 25.0}}
        ).data
        assert res["calibration_passed"] is True
        cats = [c["category"] for c in res["margin_summaries"][0]["categories"]]
        assert cats == ["青年群体", "中年群体", "银发群体"]
    elif raking_case == "balanced_sample_yields_unit_deff_and_full_neff":
        sb = _make_raking_sandbox(n=120, skew_mode="balanced")
        res = sb.compute_raking_post_stratification(
            {"age_grp": {"youth": 0.30, "middle": 0.40, "senior": 0.30}, "gender_grp": {"male": 0.50, "female": 0.50}}
        ).data
        assert res["deff_w"] == pytest.approx(1.0, abs=1e-6)
        assert res["n_eff"] == pytest.approx(120.0, abs=1e-5)
        assert res["trimmed_total_count"] == 0
    elif raking_case == "extreme_skew_triggers_deff_exceeds_150_and_trimming":
        sb = _make_raking_sandbox(n=160, skew_mode="extreme")
        res = sb.compute_raking_post_stratification(
            {"age_grp": {"youth": 0.20, "middle": 0.35, "senior": 0.45}, "edu_grp": {"basic": 0.45, "college": 0.40, "grad": 0.15}},
            outcome="spend_score",
        ).data
        assert res["deff_w"] > 1.50
        assert "RAKING_DEFF_EXCEEDS_150" in res["diagnostics"]
        assert res["trimmed_total_count"] > 0
        assert "RAKING_EXTREME_WEIGHTS_TRIMMED" in res["diagnostics"]
    elif raking_case == "tight_cap_triggers_post_trim_margin_gap_warning":
        sb = _make_raking_sandbox(n=160, skew_mode="extreme")
        res = sb.compute_raking_post_stratification(
            {"age_grp": {"youth": 0.20, "middle": 0.35, "senior": 0.45}},
            weight_bounds=(0.60, 1.35),
        ).data
        assert res["max_post_raking_abs_diff_pct"] >= 2.0
        assert res["calibration_passed"] is False
        assert "RAKING_POST_TRIM_MARGIN_GAP" in res["diagnostics"]
    elif raking_case == "woodruff_taylor_outcome_weighted_mean_and_shift_test":
        sb = _make_raking_sandbox(n=160, skew_mode="extreme")
        res = sb.compute_raking_post_stratification(
            {"age_grp": {"youth": 0.25, "middle": 0.35, "senior": 0.40}},
            outcome="spend_score",
        ).data
        os_d = res["outcome_summary"]
        assert os_d is not None
        assert os_d["weighted_mean"] > os_d["unweighted_mean"]
        assert os_d["taylor_se"] > 0.0
        assert os_d["weighted_ci_lower"] < os_d["weighted_mean"] < os_d["weighted_ci_upper"]
        assert os_d["p_value_shift_vs_unweighted"] < 0.05
    elif raking_case == "omitted_outcome_returns_none_outcome_summary":
        sb = _make_raking_sandbox(n=100)
        res = sb.compute_raking_post_stratification({"age_grp": age_t}).data
        assert res["outcome_summary"] is None
        assert len(res["margin_summaries"]) == 1
    elif raking_case == "listwise_complete_case_deletion_zero_imputation":
        sb = _make_raking_sandbox(n=130, missing_count=10)
        res = sb.compute_raking_post_stratification({"age_grp": age_t}, outcome="spend_score").data
        assert res["total_count"] == 130
        assert res["n"] == 120 and res["excluded_count"] == 10
    elif raking_case == "derived_weight_stored_in_sandbox_zero_raw_row_leak":
        sb = _make_raking_sandbox(n=120)
        res = sb.compute_raking_post_stratification({"age_grp": age_t}).data
        assert "weights" not in res
        w_var = res["derived_weight_variable"]
        assert w_var in sb.derived_variables
        stored_w = [r.answers[w_var] for r in sb.active_rows]
        assert sum(stored_w) == pytest.approx(120.0, abs=1e-4)
    elif raking_case == "module_wrapper_include_weights_returns_exact_vector":
        sb = _make_raking_sandbox(n=100)
        raw_rows = [{k: v for k, v in r.answers.items() if k != "open_memo"} for r in sb.active_rows]
        res = run_raking_post_stratification(raw_rows, {"age_grp": age_t}, outcome="spend_score", include_weights=True)
        assert len(res["weights"]) == 100
        assert sum(res["weights"]) == pytest.approx(100.0, abs=1e-5)
    elif raking_case == "deterministic_snapshot_id_and_result_hash":
        sb1 = _make_raking_sandbox(n=110, seed=9991)
        sb2 = _make_raking_sandbox(n=110, seed=9991)
        r1 = sb1.run_raking_post_stratification({"age_grp": age_t, "gender_grp": gen_t}, outcome="spend_score").data
        r2 = sb2.compute_raking_post_stratification({"age_grp": age_t, "gender_grp": gen_t}, outcome="spend_score").data
        assert r1["snapshot_id"] == r2["snapshot_id"] and r1["result_hash"] == r2["result_hash"]
    else:
        sb = _make_raking_sandbox(n=140, skew_mode="moderate")
        rec = sb.compute_raking_post_stratification({"age_grp": age_t, "gender_grp": gen_t}, outcome="spend_score").data
        svg_res = plot_raking_weight_calibration(rec)
        assert svg_res["audit"]["passed"] is True
        assert svg_res["audit"]["overlapCount"] == 0
        script, data_payload = build_snapshot_plot_script(rec)
        snap_svg = execute_sandbox_plot(script, data_payload)
        assert snap_svg["audit"]["passed"] is True


@pytest.mark.parametrize(
    "err_case",
    (
        "zero_margins_rejected",
        "more_than_three_margins_rejected",
        "unknown_margin_variable_rejected",
        "duplicate_margin_variables_rejected",
        "outcome_colliding_with_margin_rejected",
        "single_category_target_rejected",
        "nonpositive_target_share_rejected",
        "sample_category_missing_from_targets_rejected",
        "empty_sample_cell_for_target_category_rejected",
        "insufficient_complete_rows_under_15_rejected",
        "invalid_iterations_or_tolerance_rejected",
        "open_text_variable_blocked_by_privacy_guard",
    ),
)
def test_raking_fast_fail_and_privacy_guards(err_case: str) -> None:
    sb = _make_raking_sandbox(n=80)
    age_t = {"youth": 0.30, "middle": 0.45, "senior": 0.25}
    if err_case == "zero_margins_rejected":
        with pytest.raises(ValueError, match="raking_margins_must_be_1_to_3_dimensions"):
            sb.compute_raking_post_stratification([])
    elif err_case == "more_than_three_margins_rejected":
        with pytest.raises(ValueError, match="raking_margins_must_be_1_to_3_dimensions"):
            sb.compute_raking_post_stratification([
                {"variable": "age_grp", "targets": age_t},
                {"variable": "gender_grp", "targets": {"male": 0.5, "female": 0.5}},
                {"variable": "edu_grp", "targets": {"basic": 0.4, "college": 0.4, "grad": 0.2}},
                {"variable": "age_grp", "targets": age_t},
            ])
    elif err_case == "unknown_margin_variable_rejected":
        with pytest.raises(ValueError, match="unknown_variable"):
            sb.compute_raking_post_stratification({"ghost_strata": {"A": 0.5, "B": 0.5}})
    elif err_case == "duplicate_margin_variables_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_raking"):
            sb.compute_raking_post_stratification([
                {"variable": "age_grp", "targets": age_t},
                {"variable": "age_grp", "targets": age_t},
            ])
    elif err_case == "outcome_colliding_with_margin_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_raking"):
            sb.compute_raking_post_stratification({"age_grp": age_t}, outcome="age_grp")
    elif err_case == "single_category_target_rejected":
        with pytest.raises(ValueError, match="raking_margin_requires_at_least_two_target_categories"):
            sb.compute_raking_post_stratification({"age_grp": {"youth": 1.0}})
    elif err_case == "nonpositive_target_share_rejected":
        with pytest.raises(ValueError, match="raking_target_share_must_be_positive"):
            sb.compute_raking_post_stratification({"age_grp": {"youth": 0.5, "middle": 0.0, "senior": 0.5}})
    elif err_case == "sample_category_missing_from_targets_rejected":
        with pytest.raises(ValueError, match="raking_unmatched_sample_category"):
            sb.compute_raking_post_stratification({"age_grp": {"youth": 0.50, "middle": 0.50}})
    elif err_case == "empty_sample_cell_for_target_category_rejected":
        with pytest.raises(ValueError, match="raking_empty_sample_cell"):
            sb.compute_raking_post_stratification({"age_grp": {**age_t, "centenarian": 0.05}})
    elif err_case == "insufficient_complete_rows_under_15_rejected":
        sb_tiny = _make_raking_sandbox(n=14)
        with pytest.raises(ValueError, match="insufficient_rows_for_raking"):
            sb_tiny.compute_raking_post_stratification({"age_grp": age_t})
    elif err_case == "invalid_iterations_or_tolerance_rejected":
        with pytest.raises(ValueError, match="invalid_raking_max_iterations"):
            sb.compute_raking_post_stratification({"age_grp": age_t}, max_iterations=2)
        with pytest.raises(ValueError, match="invalid_raking_tolerance"):
            sb.compute_raking_post_stratification({"age_grp": age_t}, tolerance=0.2)
    else:
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_raking_post_stratification({"open_memo": {"A": 0.5, "B": 0.5}})
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_raking_post_stratification({"age_grp": age_t}, outcome="open_memo")


@pytest.mark.parametrize(
    "hygiene_check",
    (
        "snapshot_method_slug_is_raking_weights",
        "user_provided_vs_simulated_classification_preserved",
        "booktabs_headers_and_rows_complete",
        "six_numeric_metrics_exported",
        "variables_populated_from_outcome_and_margins",
        "summary_chinese_prose_clean",
        "non_causal_interpretation_enriched_clean",
        "extreme_skew_warning_prose_clean",
        "no_zero_p_truncation_in_outcome_shift",
        "zero_tech_jargon_across_serialized_receipt",
        "zero_forbidden_brackets_or_curly_in_table_cells",
        "zero_pii_canary_leak_anywhere",
    ),
)
def test_raking_snapshot_and_prose_hygiene(hygiene_check: str) -> None:
    skew = "extreme" if hygiene_check == "extreme_skew_warning_prose_clean" else "moderate"
    cls_mode = "simulated" if hygiene_check == "user_provided_vs_simulated_classification_preserved" else "actual"
    sb = _make_raking_sandbox(n=150, skew_mode=skew, classification=cls_mode)
    rec = sb.compute_raking_post_stratification(
        {"age_grp": {"youth": 0.25, "middle": 0.40, "senior": 0.35}, "gender_grp": {"male": 0.50, "female": 0.50}},
        outcome="spend_score",
    ).data
    snaps = export_registered_results(sb)
    assert len(snaps) == 1
    snap = snaps[0]

    if hygiene_check == "snapshot_method_slug_is_raking_weights":
        assert snap["method"] == "raking-weights"
        assert sb.export_registered_results()[0]["method"] == "raking-weights"
    elif hygiene_check == "user_provided_vs_simulated_classification_preserved":
        assert snap["classification"] == "simulated"
    elif hygiene_check == "booktabs_headers_and_rows_complete":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 7
    elif hygiene_check == "six_numeric_metrics_exported":
        assert len(snap["metrics"]) == 6
        assert all(isinstance(m["value"], (int, float)) for m in snap["metrics"])
    elif hygiene_check == "variables_populated_from_outcome_and_margins":
        assert snap["variables"] == ["spend_score", "age_grp", "gender_grp"]
    elif hygiene_check == "summary_chinese_prose_clean":
        _assert_wave41_prose_hygiene(rec["summary"])
    elif hygiene_check in ("non_causal_interpretation_enriched_clean", "extreme_skew_warning_prose_clean"):
        _assert_wave41_prose_hygiene(snap["nonCausalInterpretation"])
    elif hygiene_check == "no_zero_p_truncation_in_outcome_shift":
        p_fmt = rec["outcome_summary"]["p_formatted_shift"]
        assert not _ZERO_P_RE.search(p_fmt)
    elif hygiene_check == "zero_tech_jargon_across_serialized_receipt":
        blob = json.dumps(snap, ensure_ascii=False)
        assert not _TECH_JARGON_RE.search(blob)
    elif hygiene_check == "zero_forbidden_brackets_or_curly_in_table_cells":
        for row in snap["rows"]:
            for cell in row:
                s_cell = str(cell)
                assert not _FORBIDDEN_BRACKET_RE.search(s_cell)
                assert not _CURLY_BRACE_RE.search(s_cell)
    else:
        assert PII_CANARY not in json.dumps(rec, ensure_ascii=False)
        assert PII_CANARY not in json.dumps(snap, ensure_ascii=False)


# ==============================================================================
# 2. Doubly Robust AIPW & VanderWeele (2017) E-Value — 48 cases
# ==============================================================================


@pytest.mark.parametrize(
    "ev_case",
    (
        "zero_d_returns_unit_rr_and_evalue",
        "negative_or_nan_d_returns_unit_evalue",
        "tiny_subthreshold_d_returns_unit_evalue",
        "d_020_exact_vanderweele_formula",
        "d_050_exact_vanderweele_formula",
        "d_080_exact_vanderweele_formula",
        "d_120_exact_vanderweele_formula",
        "strict_monotonicity_across_effect_sizes",
    ),
)
def test_compute_vanderweele_evalue_from_d_formula(ev_case: str) -> None:
    if ev_case == "zero_d_returns_unit_rr_and_evalue":
        assert compute_vanderweele_evalue_from_d(0.0) == {"approx_risk_ratio": 1.0, "e_value": 1.0}
    elif ev_case == "negative_or_nan_d_returns_unit_evalue":
        assert compute_vanderweele_evalue_from_d(-0.5)["e_value"] == 1.0
        assert compute_vanderweele_evalue_from_d(float("nan"))["e_value"] == 1.0
    elif ev_case == "tiny_subthreshold_d_returns_unit_evalue":
        assert compute_vanderweele_evalue_from_d(1e-14)["e_value"] == 1.0
    elif ev_case.startswith("d_"):
        d_map = {
            "d_020_exact_vanderweele_formula": 0.20,
            "d_050_exact_vanderweele_formula": 0.50,
            "d_080_exact_vanderweele_formula": 0.80,
            "d_120_exact_vanderweele_formula": 1.20,
        }
        d_val = d_map[ev_case]
        expected_rr = math.exp(0.91 * d_val)
        expected_ev = expected_rr + math.sqrt(expected_rr * (expected_rr - 1.0))
        got = compute_vanderweele_evalue_from_d(d_val)
        assert got["approx_risk_ratio"] == pytest.approx(expected_rr, abs=1e-12)
        assert got["e_value"] == pytest.approx(expected_ev, abs=1e-12)
    else:
        evs = [compute_vanderweele_evalue_from_d(dv)["e_value"] for dv in (0.0, 0.15, 0.35, 0.65, 1.0, 1.5)]
        for idx in range(len(evs) - 1):
            assert evs[idx + 1] > evs[idx]


@pytest.mark.parametrize(
    "aipw_case",
    (
        "well_specified_linear_dgp_recovers_true_ate_beats_naive",
        "double_robustness_propensity_misspecified_outcome_linear_consistent",
        "double_robustness_outcome_nonlinear_propensity_logit_consistent",
        "negative_ate_recovered_with_positive_evalue",
        "null_ate_ci_crosses_zero_and_ci_evalue_equals_one",
        "clamp_vs_trim_overlap_modes_sample_accounting",
        "severe_overlap_violation_emits_propensity_overlap_warning",
        "nonlinear_confounding_imbalance_emits_weighted_smd_warning",
        "small_significant_effect_emits_low_evalue_warning",
        "clean_strong_effect_emits_doubly_robust_passed",
        "three_estimators_table_and_influence_function_se",
        "propensity_ten_bin_histogram_densities_sum_to_one",
        "austin_covariate_smd_reduced_after_ipw_weighting",
        "planted_trap_benchmark_categorical_treatment_code_supported",
        "listwise_complete_case_deletion_and_hash_determinism",
        "builtin_svg_plot_18_renders_aipw_receipt_zero_overlap",
    ),
)
def test_compute_doubly_robust_aipw_mathematical_properties(aipw_case: str) -> None:
    covs = ["cov_age", "cov_income", "cov_chronic"]
    if aipw_case == "well_specified_linear_dgp_recovers_true_ate_beats_naive":
        sb = _make_aipw_sandbox(n=260, true_ate=1.50, propensity_strength=0.95, seed=20264160)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert abs(res["tau_dr"] - 1.50) < 0.18
        assert abs(res["tau_dr"] - 1.50) < abs(res["naive_diff"] - 1.50)
        assert res["logit_converged"] is True
    elif aipw_case == "double_robustness_propensity_misspecified_outcome_linear_consistent":
        sb = _make_aipw_sandbox(
            n=320, true_ate=1.60, propensity_strength=1.25, nonlinear_propensity=True, nonlinear_outcome=False, noise_sd=0.35, seed=20264161
        )
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert abs(res["tau_dr"] - 1.60) < 0.12
    elif aipw_case == "double_robustness_outcome_nonlinear_propensity_logit_consistent":
        sb = _make_aipw_sandbox(
            n=360, true_ate=1.60, propensity_strength=0.65, nonlinear_propensity=False, nonlinear_outcome=True, noise_sd=0.35, seed=20264162
        )
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert abs(res["tau_dr"] - 1.60) < 0.25
    elif aipw_case == "negative_ate_recovered_with_positive_evalue":
        sb = _make_aipw_sandbox(n=220, true_ate=-1.45, propensity_strength=0.70, seed=20264163)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["tau_dr"] < -1.10 and res["t_stat"] < -5.0
        assert res["standardized_effect_d"] > 0.5 and res["e_value_point"] > 1.8
    elif aipw_case == "null_ate_ci_crosses_zero_and_ci_evalue_equals_one":
        sb = _make_aipw_sandbox(n=220, true_ate=0.0, propensity_strength=0.55, noise_sd=0.80, seed=20264164)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["ci_lower"] <= 0.0 <= res["ci_upper"]
        assert res["e_value_ci_limit"] == pytest.approx(1.0, abs=1e-6)
    elif aipw_case == "clamp_vs_trim_overlap_modes_sample_accounting":
        sb = _make_aipw_sandbox(n=220, true_ate=1.40, propensity_strength=2.20, seed=20264165)
        r_clamp = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs, overlap_mode="clamp").data
        r_trim = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs, overlap_mode="trim").data
        assert r_clamp["n"] == 220 and r_clamp["trimmed_out_count"] == 0
        viol = r_clamp["propensity_summary"]["overlap_violated_count"]
        assert viol > 0
        assert r_trim["trimmed_out_count"] == viol
        assert r_trim["n"] == 220 - viol
    elif aipw_case == "severe_overlap_violation_emits_propensity_overlap_warning":
        sb = _make_aipw_sandbox(n=220, true_ate=1.40, propensity_strength=2.60, seed=20264166)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["common_support_passed"] is False
        assert "AIPW_PROPENSITY_OVERLAP_VIOLATION" in res["diagnostics"]
    elif aipw_case == "nonlinear_confounding_imbalance_emits_weighted_smd_warning":
        # Construct covariate c_quad where treated concentrates at +/-2.5 (mean 0) and control at 0, plus shifted linear covariate
        rng = random.Random(20264167)
        rows_imb: list[dict[str, Any]] = []
        for i in range(180):
            t_i = 1 if i < 90 else 0
            x_imb = (2.2 + rng.gauss(0.0, 0.25)) if (t_i == 1 and i < 72) else ((-0.5 + rng.gauss(0.0, 0.25)) if t_i == 1 else rng.gauss(0.0, 0.35))
            x_aux = rng.gauss(0.0, 1.0)
            y_i = 2.0 + 1.1 * t_i + 0.5 * x_imb + rng.gauss(0.0, 0.4)
            rows_imb.append({"t": t_i, "y": y_i, "x1": x_imb, "x2": x_aux})
        res = compute_doubly_robust_aipw(rows_imb, "y", "t", ["x1", "x2"], propensity_bounds=(0.24, 0.76))
        assert res["max_weighted_abs_smd"] >= 0.10
        assert res["balance_passed"] is False
        assert "AIPW_WEIGHTED_SMD_EXCEEDS_010" in res["diagnostics"]
    elif aipw_case == "small_significant_effect_emits_low_evalue_warning":
        sb = _make_aipw_sandbox(n=280, true_ate=0.14, propensity_strength=0.35, noise_sd=0.18, seed=20264168)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["p_value"] < 0.05 and res["e_value_point"] < 1.50
        assert "AIPW_EVALUE_SENSITIVE_TO_CONFOUNDING" in res["diagnostics"]
    elif aipw_case == "clean_strong_effect_emits_doubly_robust_passed":
        sb = _make_aipw_sandbox(n=260, true_ate=1.65, propensity_strength=0.55, noise_sd=0.45, seed=20264169)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["balance_passed"] is True and res["common_support_passed"] is True
        assert res["e_value_point"] >= 1.50 and res["robustness_passed"] is True
        assert "AIPW_DOUBLY_ROBUST_PASSED" in res["diagnostics"]
    elif aipw_case == "three_estimators_table_and_influence_function_se":
        sb = _make_aipw_sandbox(n=200, true_ate=1.30, seed=20264170)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        ests = res["estimators"]
        assert [e["id"] for e in ests] == ["naive_diff", "hajek_ipw", "doubly_robust_aipw"]
        assert ests[2]["effect"] == res["tau_dr"] and ests[2]["se"] == res["se_dr"]
    elif aipw_case == "propensity_ten_bin_histogram_densities_sum_to_one":
        sb = _make_aipw_sandbox(n=200, seed=20264171)
        hist = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data["propensity_summary"]["histogram"]
        assert len(hist) == 10
        assert sum(b["treated_density"] for b in hist) == pytest.approx(1.0, abs=1e-4)
        assert sum(b["control_density"] for b in hist) == pytest.approx(1.0, abs=1e-4)
    elif aipw_case == "austin_covariate_smd_reduced_after_ipw_weighting":
        sb = _make_aipw_sandbox(n=240, propensity_strength=0.80, seed=20264172)
        res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert res["max_weighted_abs_smd"] < res["max_unweighted_abs_smd"]
    elif aipw_case == "planted_trap_benchmark_categorical_treatment_code_supported":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb_bench = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        res = sb_bench.compute_doubly_robust_aipw(
            "adopt_intention", "living_mode", ["tech_ease", "subsidy_support"], positive_treatment_code="cohabit"
        ).data
        assert res["n"] == 240 and res["treated_count"] > 50 and res["control_count"] > 50
    elif aipw_case == "listwise_complete_case_deletion_and_hash_determinism":
        sb1 = _make_aipw_sandbox(n=210, missing_count=12, seed=20264174)
        sb2 = _make_aipw_sandbox(n=210, missing_count=12, seed=20264174)
        r1 = sb1.run_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        r2 = sb2.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        assert r1["complete_count"] == 198 and r1["excluded_count"] == 12
        assert r1["snapshot_id"] == r2["snapshot_id"] and r1["result_hash"] == r2["result_hash"]
    else:
        sb = _make_aipw_sandbox(n=220, true_ate=1.45, seed=20264175)
        rec = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs).data
        svg_res = plot_propensity_overlap_and_aipw_evalue(rec)
        assert svg_res["audit"]["passed"] is True
        assert svg_res["audit"]["overlapCount"] == 0
        script, data_payload = build_snapshot_plot_script(rec)
        snap_svg = execute_sandbox_plot(script, data_payload)
        assert snap_svg["audit"]["passed"] is True


@pytest.mark.parametrize(
    "aipw_err",
    (
        "empty_covariates_rejected",
        "more_than_25_covariates_rejected",
        "duplicate_covariates_rejected",
        "outcome_equals_treatment_rejected",
        "covariate_colliding_with_outcome_or_treatment_rejected",
        "nonbinary_numeric_treatment_rejected",
        "unrecognized_string_treatment_without_positive_code_rejected",
        "invalid_propensity_bounds_rejected",
        "invalid_overlap_mode_rejected",
        "insufficient_complete_rows_rejected",
        "zero_variance_outcome_or_covariate_rejected",
        "open_text_variable_blocked_by_privacy_guard",
    ),
)
def test_aipw_fast_fail_and_privacy_guards(aipw_err: str) -> None:
    sb = _make_aipw_sandbox(n=120)
    if aipw_err == "empty_covariates_rejected":
        with pytest.raises(ValueError, match="aipw_requires_1_to_25_covariates"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", [])
    elif aipw_err == "more_than_25_covariates_rejected":
        with pytest.raises(ValueError, match="aipw_requires_1_to_25_covariates"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", [f"c_{i}" for i in range(26)])
    elif aipw_err == "duplicate_covariates_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_aipw"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age", "cov_age"])
    elif aipw_err == "outcome_equals_treatment_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_aipw"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "wellbeing_y", ["cov_age"])
    elif aipw_err == "covariate_colliding_with_outcome_or_treatment_rejected":
        with pytest.raises(ValueError, match="distinct_variables_required_for_aipw"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age", "wellbeing_y"])
    elif aipw_err == "nonbinary_numeric_treatment_rejected":
        bad_rows = [{"y": float(i), "t": 2 if i % 3 == 0 else (1 if i % 2 == 0 else 0), "x": float(i) * 0.2} for i in range(40)]
        with pytest.raises(ValueError, match="binary_0_1_treatment_required_for_aipw"):
            compute_doubly_robust_aipw(bad_rows, "y", "t", ["x"])
    elif aipw_err == "unrecognized_string_treatment_without_positive_code_rejected":
        bad_rows = [{"y": float(i), "t": "alpha" if i % 2 == 0 else "beta", "x": float(i) * 0.2} for i in range(40)]
        with pytest.raises(ValueError, match="binary_0_1_treatment_required_for_aipw"):
            run_doubly_robust_aipw(bad_rows, "y", "t", ["x"])
    elif aipw_err == "invalid_propensity_bounds_rejected":
        for lo, hi in ((0.001, 0.95), (0.30, 0.95), (0.05, 0.70), (0.05, 0.999)):
            with pytest.raises(ValueError, match="invalid_aipw_propensity_bounds"):
                sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age"], propensity_bounds=(lo, hi))
    elif aipw_err == "invalid_overlap_mode_rejected":
        with pytest.raises(ValueError, match="invalid_aipw_overlap_mode"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age"], overlap_mode="winsor")
    elif aipw_err == "insufficient_complete_rows_rejected":
        sb_small = _make_aipw_sandbox(n=20)
        with pytest.raises(ValueError, match="insufficient_rows_for_aipw"):
            sb_small.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age"])
    elif aipw_err == "zero_variance_outcome_or_covariate_rejected":
        const_y = [{"y": 5.0, "t": i % 2, "x": float(i)} for i in range(40)]
        with pytest.raises(ValueError, match="zero_variance_outcome_in_aipw"):
            compute_doubly_robust_aipw(const_y, "y", "t", ["x"])
        const_x = [{"y": float(i), "t": i % 2, "x": 1.0} for i in range(40)]
        with pytest.raises(ValueError, match="zero_variance_covariate_in_aipw"):
            compute_doubly_robust_aipw(const_x, "y", "t", ["x"])
    else:
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_doubly_robust_aipw("open_memo", "treat_prog", ["cov_age"])
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["open_memo"])


@pytest.mark.parametrize(
    "aipw_hygiene",
    (
        "snapshot_method_slug_is_doubly_robust_aipw",
        "classification_mapping_preserved",
        "five_row_booktabs_table_structure",
        "spaced_students_t_in_table_and_summary",
        "six_numeric_metrics_exported",
        "variables_include_outcome_treatment_and_covariates",
        "summary_chinese_prose_clean",
        "non_causal_interpretation_robust_clean",
        "non_causal_interpretation_warning_clean",
        "extreme_p_formatted_as_lt_0001_never_zero",
        "zero_tech_jargon_across_serialized_snapshot",
        "zero_pii_canary_leak_anywhere",
    ),
)
def test_aipw_snapshot_and_prose_hygiene(aipw_hygiene: str) -> None:
    prop_s = 2.65 if aipw_hygiene == "non_causal_interpretation_warning_clean" else 0.60
    cls_m = "simulated" if aipw_hygiene == "classification_mapping_preserved" else "actual"
    sb = _make_aipw_sandbox(n=220, true_ate=1.60, propensity_strength=prop_s, classification=cls_m)
    rec = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age", "cov_income", "cov_chronic"]).data
    snaps = export_registered_results(sb)
    assert len(snaps) == 1
    snap = snaps[0]

    if aipw_hygiene == "snapshot_method_slug_is_doubly_robust_aipw":
        assert snap["method"] == "doubly-robust-aipw"
        assert sb.export_registered_results()[0]["method"] == "doubly-robust-aipw"
    elif aipw_hygiene == "classification_mapping_preserved":
        assert snap["classification"] == "simulated"
    elif aipw_hygiene == "five_row_booktabs_table_structure":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 5
    elif aipw_hygiene == "spaced_students_t_in_table_and_summary":
        assert "Student's t = " in rec["summary"]
        assert "Student's t = " in str(snap["rows"][2][5])
    elif aipw_hygiene == "six_numeric_metrics_exported":
        assert len(snap["metrics"]) == 6
        assert all(isinstance(m["value"], (int, float)) for m in snap["metrics"])
    elif aipw_hygiene == "variables_include_outcome_treatment_and_covariates":
        assert snap["variables"] == ["wellbeing_y", "treat_prog", "cov_age", "cov_income"]
    elif aipw_hygiene == "summary_chinese_prose_clean":
        _assert_wave41_prose_hygiene(rec["summary"])
    elif aipw_hygiene in ("non_causal_interpretation_robust_clean", "non_causal_interpretation_warning_clean"):
        _assert_wave41_prose_hygiene(snap["nonCausalInterpretation"])
    elif aipw_hygiene == "extreme_p_formatted_as_lt_0001_never_zero":
        assert rec["p_formatted"] == "p < 0.0001"
        assert not _ZERO_P_RE.search(rec["summary"])
    elif aipw_hygiene == "zero_tech_jargon_across_serialized_snapshot":
        assert not _TECH_JARGON_RE.search(json.dumps(snap, ensure_ascii=False))
    else:
        assert PII_CANARY not in json.dumps(rec, ensure_ascii=False)
        assert PII_CANARY not in json.dumps(snap, ensure_ascii=False)


# ==============================================================================
# 3. Autonomous Suite, Milestone Gate, Checkpoint Replay & 12/14/16/18 Tiers — 28 cases
# ==============================================================================


class _ScriptedWave41Provider:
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
                    reasoning="已完成全部统计快照哈希复核。",
                    text=json.dumps(
                        {
                            "decision": "approve",
                            "summary": "事后分层 Raking 加权校准与双重稳健 AIPW 估计均通过独立哈希核验。",
                            "findings": ["边缘收敛与 E-value 阈值诚实披露。"],
                        },
                        ensure_ascii=False,
                    ),
                    tool_calls=(),
                )
            ctx_m = re.search(r"<reviewer-context>\s*(\{.*?\})\s*</reviewer-context>", str(messages[1].get("content") or ""), re.S)
            snaps = json.loads(ctx_m.group(1)).get("snapshots", []) if ctx_m else []
            return SimpleNamespace(
                reasoning="核验统计快照指纹。",
                text="",
                tool_calls=(
                    SimpleNamespace(
                        id="rev_verify_w41",
                        name="verify_evidence_hashes",
                        arguments={"snapshot_ids": snaps},
                    ),
                ),
            )

        if self._p2_idx < len(self._phase2) and tool_choice != "none":
            batch = self._phase2[self._p2_idx]
            self._p2_idx += 1
            return SimpleNamespace(
                reasoning="执行样本人口学 Raking 校准与双重稳健 AIPW 条件净关联估计。",
                text="",
                tool_calls=tuple(
                    SimpleNamespace(id=f"tc_w41_{self._p2_idx}_{j}", name=c["name"], arguments=c["args"])
                    for j, c in enumerate(batch)
                ),
            )
        return SimpleNamespace(
            reasoning="完成阶段探索总结。",
            text=json.dumps(
                {
                    "headline": "多维事后加权与双重稳健估计联合锚定养老助餐持续采纳净关联",
                    "mechanism": "校准人口学结构偏斜并平衡基线混杂后，核心补贴政策关联保持稳健。",
                    "paradoxDetail": "未加权朴素均值差高估政策关联，双重稳健估计有效剥离基线自选择偏倚。",
                    "scopeBoundary": "横截面观测样本条件净关联，不等同于随机对照实验外生因果识别。",
                },
                ensure_ascii=False,
            ),
            tool_calls=(),
        )

    async def complete(self, cfg: dict[str, Any], key: str, messages: list[dict[str, Any]], limit: int = 65536, **_: Any) -> str:
        return json.dumps(
            {
                "headline": "湖州养老助餐服务代表性校准与双重稳健评估核心发现",
                "mechanism": "经 Deming–Stephan Raking 校准与双重稳健 AIPW 控制协变量后净关联显著。",
                "paradoxDetail": "加权前后均值偏移与倾向得分平衡共同界定了外推适用边界。",
                "scopeBoundary": "非实验观测条件关联，已同步报告 Kish 有效样本量与 VanderWeele E-value。",
            },
            ensure_ascii=False,
        )


@pytest.mark.parametrize(
    "orch_case",
    (
        "sandbox_tool_registry_locked_at_exact_21_keys",
        "all_five_snapshot_method_maps_preserve_exact_sizes",
        "raking_deff_exceeds_150_is_milestone_diagnostic",
        "raking_post_trim_gap_is_milestone_diagnostic",
        "aipw_overlap_violation_is_milestone_diagnostic",
        "aipw_weighted_smd_exceeds_010_is_milestone_diagnostic",
        "milestone_action_for_raking_alerts_clean_chinese",
        "milestone_action_for_aipw_alerts_clean_chinese",
        "grand_finals_suite_executes_raking_and_aipw_together",
        "grand_finals_suite_combines_wave40_and_wave41_four_models",
        "autonomous_core_executes_raking_and_aipw_and_records_pivots",
        "milestone_gated_pauses_on_raking_deff_and_replays_cleanly",
        "milestone_gated_pauses_on_aipw_overlap_and_replays_cleanly",
        "planted_trap_benchmark_end_to_end_raking_plus_aipw_suite",
    ),
)
def test_autonomous_orchestration_milestone_and_replay_wave41(orch_case: str) -> None:
    if orch_case == "sandbox_tool_registry_locked_at_exact_21_keys":
        sb = _make_raking_sandbox(n=60)
        assert len(sb.tool_registry()) == 21
    elif orch_case == "all_five_snapshot_method_maps_preserve_exact_sizes":
        assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
        assert len(MECHANISM_SNAPSHOT_METHOD_MAP) == 5
        assert len(PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP) == 2
        assert len(ROBUSTNESS_SNAPSHOT_METHOD_MAP) == 2
        assert RAKING_AIPW_SNAPSHOT_METHOD_MAP == {
            "compute_raking_post_stratification": "raking-weights",
            "compute_doubly_robust_aipw": "doubly-robust-aipw",
        }
    elif orch_case == "raking_deff_exceeds_150_is_milestone_diagnostic":
        assert "RAKING_DEFF_EXCEEDS_150" in MILESTONE_DIAGNOSTIC_PREFIXES
        assert _is_milestone_diagnostic("RAKING_DEFF_EXCEEDS_150")
    elif orch_case == "raking_post_trim_gap_is_milestone_diagnostic":
        assert "RAKING_POST_TRIM_MARGIN_GAP" in MILESTONE_DIAGNOSTIC_PREFIXES
        assert _is_milestone_diagnostic("RAKING_POST_TRIM_MARGIN_GAP")
    elif orch_case == "aipw_overlap_violation_is_milestone_diagnostic":
        assert "AIPW_PROPENSITY_OVERLAP_VIOLATION" in MILESTONE_DIAGNOSTIC_PREFIXES
        assert _is_milestone_diagnostic("AIPW_PROPENSITY_OVERLAP_VIOLATION")
    elif orch_case == "aipw_weighted_smd_exceeds_010_is_milestone_diagnostic":
        assert "AIPW_WEIGHTED_SMD_EXCEEDS_010" in MILESTONE_DIAGNOSTIC_PREFIXES
        assert _is_milestone_diagnostic("AIPW_WEIGHTED_SMD_EXCEEDS_010")
    elif orch_case == "milestone_action_for_raking_alerts_clean_chinese":
        act = _propose_milestone_action(["RAKING_DEFF_EXCEEDS_150"])
        _assert_wave41_prose_hygiene(act)
        assert "Taylor" in act and "Deff_w" in act
    elif orch_case == "milestone_action_for_aipw_alerts_clean_chinese":
        act = _propose_milestone_action(["AIPW_PROPENSITY_OVERLAP_VIOLATION"])
        _assert_wave41_prose_hygiene(act)
        assert "AIPW" in act and "支撑域" in act
    elif orch_case == "grand_finals_suite_executes_raking_and_aipw_together":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        suite = run_grand_finals_empirical_suite(
            sb,
            raking_margins={"living_mode": {"solo": 0.40, "cohabit": 0.60}, "region_tier": {"county_center": 0.45, "township": 0.55}},
            raking_outcome="adopt_intention",
            aipw_outcome="adopt_intention",
            aipw_treatment="living_mode",
            aipw_covariates=["tech_ease", "subsidy_support"],
            aipw_positive_code="cohabit",
        )
        assert len(suite["executed_snapshots"]) == 2
        assert len(suite["exhibits"]) == 18
        assert suite["exhibits"]["raking_weights"] is not None
        assert suite["exhibits"]["doubly_robust_aipw"] is not None
    elif orch_case == "grand_finals_suite_combines_wave40_and_wave41_four_models":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        suite = run_grand_finals_empirical_suite(
            sb,
            oster_outcome="adopt_intention",
            oster_predictor="tech_ease",
            oster_controls=["subsidy_support"],
            winsorize_outcome="adopt_intention",
            winsorize_predictor="tech_ease",
            winsorize_controls=["subsidy_support"],
            raking_margins={"region_tier": {"county_center": 0.45, "township": 0.55}},
            aipw_outcome="adopt_intention",
            aipw_treatment="living_mode",
            aipw_covariates=["tech_ease", "subsidy_support"],
            aipw_positive_code="cohabit",
        )
        assert len(suite["executed_snapshots"]) == 4
        methods = {r["method"] for r in suite["registered_results"]}
        assert {"oster-bounds", "winsorize-robustness", "raking-weights", "doubly-robust-aipw"}.issubset(methods)
    elif orch_case == "autonomous_core_executes_raking_and_aipw_and_records_pivots":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        prov = _ScriptedWave41Provider([
            [
                {
                    "name": "compute_raking_post_stratification",
                    "args": {
                        "margins": {"region_tier": {"county_center": 0.45, "township": 0.55}},
                        "outcome": "adopt_intention",
                    },
                },
                {
                    "name": "compute_doubly_robust_aipw",
                    "args": {
                        "outcome": "adopt_intention",
                        "treatment": "living_mode",
                        "covariates": ["tech_ease", "subsidy_support"],
                        "positive_treatment_code": "cohabit",
                    },
                },
            ]
        ])
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w41-auto",
                goal="县域老年智慧助餐样本代表性与政策净关联探索",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title=ds_title,
                provider=prov,
            )
        )
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"raking-weights", "doubly-robust-aipw"}.issubset(methods)
        pivots = [t["pivotTaken"] for t in view["reasoningTrace"] if t.get("pivotTaken")]
        assert any("Raking" in p for p in pivots) and any("双重稳健" in p for p in pivots)
    elif orch_case == "milestone_gated_pauses_on_raking_deff_and_replays_cleanly":
        sb_skew = _make_raking_sandbox(n=160, skew_mode="extreme")
        saved_cps: list[dict[str, Any]] = []
        prov1 = _ScriptedWave41Provider([
            [
                {
                    "name": "compute_raking_post_stratification",
                    "args": {
                        "margins": {"age_grp": {"youth": 0.20, "middle": 0.35, "senior": 0.45}},
                        "outcome": "spend_score",
                    },
                }
            ]
        ])
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w41-ms-rak",
                goal="样本偏斜事后加权校准审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_skew,
                dataset_title="湖州养老代表性校准调查",
                provider=prov1,
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "RAKING_DEFF_EXCEEDS_150" in paused["pendingMilestone"]["detectedDiagnostics"]

        sb_replay = _make_raking_sandbox(n=160, skew_mode="extreme")
        prov2 = _ScriptedWave41Provider([])
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w41-ms-rak",
                goal="样本偏斜事后加权校准审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_replay,
                dataset_title="湖州养老代表性校准调查",
                provider=prov2,
                resume_state=saved_cps[-1],
                steering_note="采用 Taylor 线性化稳健标准误报告加权均值。",
            )
        )
        assert done["status"] == "completed"
        assert any(r["method"] == "raking-weights" for r in done["registeredResults"])
    elif orch_case == "milestone_gated_pauses_on_aipw_overlap_and_replays_cleanly":
        sb_ov = _make_aipw_sandbox(n=220, true_ate=1.40, propensity_strength=2.60, seed=20264188)
        saved_cps = []
        prov1 = _ScriptedWave41Provider([
            [
                {
                    "name": "compute_doubly_robust_aipw",
                    "args": {
                        "outcome": "wellbeing_y",
                        "treatment": "treat_prog",
                        "covariates": ["cov_age", "cov_income", "cov_chronic"],
                    },
                }
            ]
        ])
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w41-ms-aipw",
                goal="双重稳健共同支撑域审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_ov,
                dataset_title="湖州助餐准实验调查",
                provider=prov1,
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "AIPW_PROPENSITY_OVERLAP_VIOLATION" in paused["pendingMilestone"]["detectedDiagnostics"]

        sb_replay = _make_aipw_sandbox(n=220, true_ate=1.40, propensity_strength=2.60, seed=20264188)
        prov2 = _ScriptedWave41Provider([
            [
                {
                    "name": "compute_doubly_robust_aipw",
                    "args": {
                        "outcome": "wellbeing_y",
                        "treatment": "treat_prog",
                        "covariates": ["cov_age", "cov_income", "cov_chronic"],
                        "overlap_mode": "trim",
                    },
                }
            ]
        ])
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w41-ms-aipw",
                goal="双重稳健共同支撑域审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_replay,
                dataset_title="湖州助餐准实验调查",
                provider=prov2,
                resume_state=saved_cps[-1],
                steering_note="对越界样本补充支撑域修剪对照模型。",
            )
        )
        assert done["status"] == "completed"
        aipw_snaps = [r for r in done["registeredResults"] if r["method"] == "doubly-robust-aipw"]
        assert len(aipw_snaps) == 2
    else:
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        sb.apply_cleaning_pipeline(drop_straightliners=True)
        suite = run_grand_finals_empirical_suite(
            sb,
            raking_margins={"living_mode": {"solo": 0.45, "cohabit": 0.55}},
            raking_outcome="adopt_intention",
            aipw_outcome="adopt_intention",
            aipw_treatment="renew_tier",
            aipw_covariates=["tech_ease", "subsidy_support"],
            aipw_positive_code="1",
        )
        assert suite["exhibits"]["raking_weights"]["n"] == 226
        assert suite["exhibits"]["doubly_robust_aipw"]["n"] == 226


@pytest.mark.parametrize(
    "tier_case",
    (
        "empty_sandbox_preserves_exact_12_keys",
        "wave39_flag_preserves_exact_14_keys",
        "wave40_flag_preserves_exact_16_keys",
        "wave41_flag_exposes_exact_18_keys_with_none",
        "executing_raking_auto_exposes_18_keys",
        "executing_aipw_auto_exposes_18_keys",
        "executing_only_oster_still_preserves_16_keys",
        "executing_only_moran_still_preserves_14_keys",
        "raking_exhibit_dictionary_fields_complete",
        "aipw_exhibit_dictionary_fields_complete",
        "wave40_oster_and_winsorize_preserved_inside_18_keys",
        "wave39_psychometric_and_spatial_preserved_inside_18_keys",
        "wave38_ordinal_and_lpa_preserved_inside_18_keys",
        "wave34_to_36_specialty_exhibits_preserved_inside_18_keys",
    ),
)
def test_summarize_grand_finals_exhibits_12_14_16_18_tiered_compat(tier_case: str) -> None:
    if tier_case == "empty_sandbox_preserves_exact_12_keys":
        sb = _make_raking_sandbox(n=60)
        assert len(summarize_grand_finals_exhibits(sb)) == 12
    elif tier_case == "wave39_flag_preserves_exact_14_keys":
        sb = _make_raking_sandbox(n=60)
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
    elif tier_case == "wave40_flag_preserves_exact_16_keys":
        sb = _make_raking_sandbox(n=60)
        assert len(summarize_grand_finals_exhibits(sb, include_robustness=True)) == 16
    elif tier_case == "wave41_flag_exposes_exact_18_keys_with_none":
        sb = _make_raking_sandbox(n=60)
        ex18 = summarize_grand_finals_exhibits(sb, include_raking_aipw=True)
        assert len(ex18) == 18
        assert ex18["raking_weights"] is None and ex18["doubly_robust_aipw"] is None
    elif tier_case == "executing_raking_auto_exposes_18_keys":
        sb = _make_raking_sandbox(n=80)
        sb.compute_raking_post_stratification({"age_grp": {"youth": 0.30, "middle": 0.45, "senior": 0.25}})
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 18 and ex["raking_weights"] is not None
    elif tier_case == "executing_aipw_auto_exposes_18_keys":
        sb = _make_aipw_sandbox(n=120)
        sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age", "cov_income"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 18 and ex["doubly_robust_aipw"] is not None
    elif tier_case == "executing_only_oster_still_preserves_16_keys":
        sb = _make_aipw_sandbox(n=120)
        sb.compute_oster_sensitivity_bounds("wellbeing_y", "cov_age", ["cov_income"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 16 and "raking_weights" not in ex
    elif tier_case == "executing_only_moran_still_preserves_14_keys":
        sb = _make_aipw_sandbox(n=60)
        sb.compute_spatial_morans_i("wellbeing_y", x_coord="cov_age", y_coord="cov_income", permutations=99)
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 14 and "oster_bounds" not in ex and "raking_weights" not in ex
    elif tier_case == "raking_exhibit_dictionary_fields_complete":
        sb = _make_raking_sandbox(n=100)
        sb.compute_raking_post_stratification(
            {"age_grp": {"youth": 0.30, "middle": 0.45, "senior": 0.25}}, outcome="spend_score"
        )
        rw = summarize_grand_finals_exhibits(sb)["raking_weights"]
        assert rw["method"] == "raking-weights" and rw["calibration_passed"] is True
        assert rw["outcome_summary"] is not None and _CJK_RE.search(rw["non_causal_interpretation"])
    elif tier_case == "aipw_exhibit_dictionary_fields_complete":
        sb = _make_aipw_sandbox(n=160)
        sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", ["cov_age", "cov_income"])
        dr = summarize_grand_finals_exhibits(sb)["doubly_robust_aipw"]
        assert dr["method"] == "doubly-robust-aipw" and len(dr["estimators"]) == 3
        assert dr["e_value_point"] >= 1.0 and _CJK_RE.search(dr["non_causal_interpretation"])
    elif tier_case == "wave40_oster_and_winsorize_preserved_inside_18_keys":
        ex18 = summarize_grand_finals_exhibits(_make_raking_sandbox(n=60), include_raking_aipw=True)
        assert {"oster_bounds", "winsorize_robustness"}.issubset(ex18.keys())
    elif tier_case == "wave39_psychometric_and_spatial_preserved_inside_18_keys":
        ex18 = summarize_grand_finals_exhibits(_make_raking_sandbox(n=60), include_raking_aipw=True)
        assert {"psychometric_validity", "spatial_moran"}.issubset(ex18.keys())
    elif tier_case == "wave38_ordinal_and_lpa_preserved_inside_18_keys":
        ex18 = summarize_grand_finals_exhibits(_make_raking_sandbox(n=60), include_raking_aipw=True)
        assert {"ordinal_parallel", "latent_profile"}.issubset(ex18.keys())
    else:
        ex18 = summarize_grand_finals_exhibits(_make_raking_sandbox(n=60), include_raking_aipw=True)
        assert {"post_stratification", "bootstrap_mediation", "multimodel_pk", "kano_demand", "fsqca_config", "conjoint_wtp", "psm_balance"}.issubset(
            ex18.keys()
        )


# ==============================================================================
# 4. Live Node x Python 6-Decimal Cross-Stack Parity Bridge — 10 cases
# ==============================================================================


def _run_frontend_raking_aipw_ts(payload: dict[str, Any]) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[3]
    fe_mod = (repo_root / "apps" / "frontend" / "lib" / "raking-and-doubly-robust-weaver.ts").as_uri()
    node_bin = shutil.which("node")
    assert node_bin is not None
    js_code = f"""
import {{
  computeDoublyRobustAipw,
  computeRakingPostStratification,
  computeVanderWeeleEValueFromD,
  projectBoundedSumWeights,
}} from {json.dumps(fe_mod)};
const payload = JSON.parse(process.argv[1]);
let out;
if (payload.mode === 'raking') {{
  out = computeRakingPostStratification(payload.input);
}} else if (payload.mode === 'aipw') {{
  out = computeDoublyRobustAipw(payload.input);
}} else if (payload.mode === 'project') {{
  out = projectBoundedSumWeights(payload.rawWeights, payload.wMin, payload.wMax);
}} else {{
  out = {{ items: payload.ds.map(d => computeVanderWeeleEValueFromD(d)) }};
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
        "project_bounded_sum_weights_direct_9_decimal_parity",
        "vanderweele_evalue_from_d_direct_9_decimal_parity",
        "raking_1_margin_with_outcome_6_decimal_parity",
        "raking_2_margins_extreme_skew_and_trim_6_decimal_parity",
        "raking_3_margins_missing_rows_and_tight_bounds_6_decimal_parity",
        "aipw_clamp_well_specified_3_estimators_6_decimal_parity",
        "aipw_trim_mode_common_support_filtering_6_decimal_parity",
        "aipw_negative_ate_with_missing_rows_6_decimal_parity",
        "aipw_null_ate_ci_crosses_zero_evalue_limit_one_6_decimal_parity",
        "aipw_overlap_violation_and_warning_codes_6_decimal_parity",
    ),
)
def test_live_cross_stack_6_decimal_parity_with_frontend_weaver_ts(parity_case: str) -> None:
    if parity_case == "project_bounded_sum_weights_direct_9_decimal_parity":
        rng = random.Random(20264191)
        raw = [max(0.03, rng.expovariate(1.0) * 1.6) for _ in range(95)]
        raw = [v * 95.0 / sum(raw) for v in raw]
        py_p = project_bounded_sum_weights(raw, 0.25, 4.0)
        ts_p = _run_frontend_raking_aipw_ts({"mode": "project", "rawWeights": raw, "wMin": 0.25, "wMax": 4.0})
        assert py_p["trimmed_low_count"] == ts_p["trimmedLowCount"]
        assert py_p["trimmed_high_count"] == ts_p["trimmedHighCount"]
        for pw, tw in zip(py_p["weights"], ts_p["weights"]):
            assert pw == pytest.approx(tw, abs=1e-9)
        return

    if parity_case == "vanderweele_evalue_from_d_direct_9_decimal_parity":
        ds = [0.0, 1e-13, 0.12, 0.35, 0.68, 1.05, 1.75]
        ts_ev = _run_frontend_raking_aipw_ts({"mode": "evalue", "ds": ds})["items"]
        for d_v, t_item in zip(ds, ts_ev):
            p_item = compute_vanderweele_evalue_from_d(d_v)
            assert p_item["approx_risk_ratio"] == pytest.approx(t_item["approxRiskRatio"], abs=1e-9)
            assert p_item["e_value"] == pytest.approx(t_item["eValue"], abs=1e-9)
        return

    if parity_case.startswith("raking_"):
        age_t = {"youth": 0.30, "middle": 0.45, "senior": 0.25}
        gen_t = {"male": 0.50, "female": 0.50}
        edu_t = {"basic": 0.35, "college": 0.45, "grad": 0.20}
        if parity_case == "raking_1_margin_with_outcome_6_decimal_parity":
            sb = _make_raking_sandbox(n=135, skew_mode="moderate", seed=20264192)
            m_specs = [{"variable": "age_grp", "name": "年龄分层", "targets": age_t}]
            w_bounds = (0.25, 4.0)
        elif parity_case == "raking_2_margins_extreme_skew_and_trim_6_decimal_parity":
            sb = _make_raking_sandbox(n=165, skew_mode="extreme", seed=20264193)
            m_specs = [
                {"variable": "age_grp", "name": "年龄分层", "targets": {"youth": 0.20, "middle": 0.35, "senior": 0.45}},
                {"variable": "edu_grp", "name": "学历分层", "targets": {"basic": 0.45, "college": 0.40, "grad": 0.15}},
            ]
            w_bounds = (0.25, 4.0)
        else:
            sb = _make_raking_sandbox(n=170, skew_mode="extreme", missing_count=8, seed=20264194)
            m_specs = [
                {"variable": "age_grp", "name": "年龄分层", "targets": age_t},
                {"variable": "gender_grp", "name": "性别分层", "targets": gen_t},
                {"variable": "edu_grp", "name": "学历分层", "targets": edu_t},
            ]
            w_bounds = (0.40, 2.20)

        raw_rows = [{k: v for k, v in r.answers.items() if k != "open_memo"} for r in sb.active_rows]
        py_res = compute_raking_post_stratification(
            raw_rows, m_specs, outcome="spend_score", weight_bounds=w_bounds, include_weights=True
        )
        ts_res = _run_frontend_raking_aipw_ts({
            "mode": "raking",
            "input": {
                "margins": [
                    {
                        "name": ms["name"],
                        "values": [r.answers.get(ms["variable"]) for r in sb.active_rows],
                        "targets": ms["targets"],
                    }
                    for ms in m_specs
                ],
                "outcome": [r.answers.get("spend_score") for r in sb.active_rows],
                "outcomeLabel": "spend_score",
                "weightBounds": list(w_bounds),
            },
        })

        assert py_res["n"] == ts_res["n"] and py_res["excluded_count"] == ts_res["excludedCount"]
        assert py_res["ipf_iterations"] == ts_res["ipfIterations"]
        assert py_res["ipf_converged"] is ts_res["ipfConverged"]
        assert py_res["trimmed_low_count"] == ts_res["trimmedLowCount"]
        assert py_res["trimmed_high_count"] == ts_res["trimmedHighCount"]
        assert py_res["calibration_passed"] is ts_res["calibrationPassed"]
        assert py_res["deff_w"] == pytest.approx(ts_res["deffW"], abs=1e-6)
        assert py_res["n_eff"] == pytest.approx(ts_res["nEff"], abs=1e-6)
        assert py_res["weight_cv_squared"] == pytest.approx(ts_res["weightCvSquared"], abs=1e-6)
        assert py_res["max_pre_raking_abs_diff_pct"] == pytest.approx(ts_res["maxPreRakingAbsDiffPct"], abs=1e-6)
        assert py_res["max_post_raking_abs_diff_pct"] == pytest.approx(ts_res["maxPostRakingAbsDiffPct"], abs=1e-6)
        for q_key in ("min", "q25", "median", "q75", "max"):
            assert py_res["weight_quantiles"][q_key] == pytest.approx(ts_res["weightQuantiles"][q_key], abs=1e-6)
        for pw, tw in zip(py_res["weights"], ts_res["weights"]):
            assert pw == pytest.approx(tw, abs=1e-6)

        py_os = py_res["outcome_summary"]
        ts_os = ts_res["outcomeSummary"]
        assert py_os["unweighted_mean"] == pytest.approx(ts_os["unweightedMean"], abs=1e-6)
        assert py_os["weighted_mean"] == pytest.approx(ts_os["weightedMean"], abs=1e-6)
        assert py_os["taylor_se"] == pytest.approx(ts_os["taylorSe"], abs=1e-6)
        assert py_os["weighted_ci_lower"] == pytest.approx(ts_os["weightedCiLower"], abs=1e-6)
        assert py_os["weighted_ci_upper"] == pytest.approx(ts_os["weightedCiUpper"], abs=1e-6)
        assert py_os["p_value_shift_vs_unweighted"] == pytest.approx(ts_os["pValueShiftVsUnweighted"], abs=1e-6)
        for wc in ts_res["warningCodes"]:
            assert wc in py_res["diagnostics"]
        return

    covs = ["cov_age", "cov_income", "cov_chronic"]
    ov_mode = "clamp"
    if parity_case == "aipw_clamp_well_specified_3_estimators_6_decimal_parity":
        sb = _make_aipw_sandbox(n=210, true_ate=1.55, propensity_strength=0.75, seed=20264195)
    elif parity_case == "aipw_trim_mode_common_support_filtering_6_decimal_parity":
        sb = _make_aipw_sandbox(n=230, true_ate=1.40, propensity_strength=2.15, seed=20264196)
        ov_mode = "trim"
    elif parity_case == "aipw_negative_ate_with_missing_rows_6_decimal_parity":
        sb = _make_aipw_sandbox(n=205, true_ate=-1.35, propensity_strength=0.70, missing_count=10, seed=20264197)
    elif parity_case == "aipw_null_ate_ci_crosses_zero_evalue_limit_one_6_decimal_parity":
        sb = _make_aipw_sandbox(n=200, true_ate=0.0, propensity_strength=0.55, noise_sd=0.80, seed=20264198)
    else:
        sb = _make_aipw_sandbox(n=220, true_ate=1.30, propensity_strength=2.65, seed=20264199)

    py_res = sb.compute_doubly_robust_aipw("wellbeing_y", "treat_prog", covs, overlap_mode=ov_mode).data
    ts_res = _run_frontend_raking_aipw_ts({
        "mode": "aipw",
        "input": {
            "treatment": [r.answers.get("treat_prog") for r in sb.active_rows],
            "outcome": [r.answers.get("wellbeing_y") for r in sb.active_rows],
            "covariates": [[r.answers.get(c) for r in sb.active_rows] for c in covs],
            "overlapMode": ov_mode,
        },
    })

    assert py_res["complete_count"] == ts_res["completeCount"]
    assert py_res["n"] == ts_res["n"] and py_res["trimmed_out_count"] == ts_res["trimmedOutCount"]
    assert py_res["treated_count"] == ts_res["treatedCount"] and py_res["control_count"] == ts_res["controlCount"]
    assert py_res["logit_iterations"] == ts_res["logitIterations"]
    assert py_res["logit_converged"] is ts_res["logitConverged"]
    assert py_res["mu1_dr"] == pytest.approx(ts_res["mu1Dr"], abs=1e-6)
    assert py_res["mu0_dr"] == pytest.approx(ts_res["mu0Dr"], abs=1e-6)
    assert py_res["tau_dr"] == pytest.approx(ts_res["tauDr"], abs=1e-6)
    assert py_res["se_dr"] == pytest.approx(ts_res["seDr"], abs=1e-6)
    assert py_res["ci_lower"] == pytest.approx(ts_res["ciLower"], abs=1e-6)
    assert py_res["ci_upper"] == pytest.approx(ts_res["ciUpper"], abs=1e-6)
    assert py_res["t_stat"] == pytest.approx(ts_res["tStat"], abs=1e-6)
    assert py_res["p_value"] == pytest.approx(ts_res["pValue"], abs=1e-6)
    assert py_res["naive_diff"] == pytest.approx(ts_res["naiveDiff"], abs=1e-6)
    assert py_res["ipw_ate"] == pytest.approx(ts_res["ipwAte"], abs=1e-6)
    assert py_res["max_unweighted_abs_smd"] == pytest.approx(ts_res["maxUnweightedAbsSmd"], abs=1e-6)
    assert py_res["max_weighted_abs_smd"] == pytest.approx(ts_res["maxWeightedAbsSmd"], abs=1e-6)
    assert py_res["pooled_outcome_sd"] == pytest.approx(ts_res["pooledOutcomeSd"], abs=1e-6)
    assert py_res["standardized_effect_d"] == pytest.approx(ts_res["standardizedEffectD"], abs=1e-6)
    assert py_res["approx_risk_ratio"] == pytest.approx(ts_res["approxRiskRatio"], abs=1e-6)
    assert py_res["e_value_point"] == pytest.approx(ts_res["eValuePoint"], abs=1e-6)
    assert py_res["e_value_ci_limit"] == pytest.approx(ts_res["eValueCiLimit"], abs=1e-6)
    assert py_res["robustness_passed"] is ts_res["robustnessPassed"]

    for p_est, t_est in zip(py_res["estimators"], ts_res["estimators"]):
        assert p_est["effect"] == pytest.approx(t_est["effect"], abs=1e-6)
        assert p_est["se"] == pytest.approx(t_est["se"], abs=1e-6)
        assert p_est["ci_lower"] == pytest.approx(t_est["ciLower"], abs=1e-6)
        assert p_est["ci_upper"] == pytest.approx(t_est["ciUpper"], abs=1e-6)
        assert p_est["p_value"] == pytest.approx(t_est["pValue"], abs=1e-6)

    for p_cb, t_cb in zip(py_res["covariate_balance"], ts_res["covariateBalance"]):
        assert p_cb["unweighted_abs_smd"] == pytest.approx(t_cb["unweightedAbsSmd"], abs=1e-6)
        assert p_cb["weighted_abs_smd"] == pytest.approx(t_cb["weightedAbsSmd"], abs=1e-6)

    for wc in ts_res["warningCodes"]:
        assert wc in py_res["diagnostics"]
