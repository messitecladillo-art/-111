"""Permanent CI guard #51 (CI-BE-51) for Proportional-Odds Ordinal Parallel-Lines Check & Latent Profile Selection.

Locks deterministic closed-form / EM / Fisher-scoring mathematics, listwise missing-row deletion (zero imputation),
diagnostic flags, autonomous research snapshot registration (`ordinal-parallel`, `latent-profile`), pure-Chinese
non-causal academic prose hygiene, and cross-stack numerical parity readiness across:
1. `compute_ordinal_parallel_check` (McCullagh 1980; Brant 1990):
   - 3..7 ordered category cumulative-odds logistic MLE (`P(Y <= c_m | x) = sigma(tau_m - x'beta)`, `OR = exp(beta)`);
   - Exact Brant (1990) cross-cutpoint joint Wald chi-square `p_parallel` (`df = (J - 2) * p`) across `J - 1` binary splits;
   - `p_parallel < 0.05` triggers `ORDINAL_PARALLEL_LINES_VIOLATED` and emits per-threshold binary split robust OR rows.
2. `compute_latent_profile_selection` (Diagonal-Covariance Gaussian Mixture EM, K = 2..5):
   - Deterministic quantile-slice + Gonzalez farthest-point dual-start EM on Z-standardized indicators (`p_K = (K-1) + 2KD`);
   - Exact `LL`, `AIC`, `BIC`, `aBIC`, normalized classification `Entropy`, and modal `min_class_pct`;
   - Selects minimum-BIC `K*` among admissible candidates (`Entropy >= 0.80` and `min_class_pct >= 5.0%`), rejecting `<5%`
     spurious tiny profiles and sanitizing all profile names into semantic Chinese labels (zero raw `Class_0` / `Profile_1`).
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
    compute_latent_profile_selection,
    compute_ordinal_parallel_check,
)

PII_CANARY = "受访者加密身份证号330106199901018888_李某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"导致|直接驱动|证明因果|彻底消除内生性")
_RAW_CLUSTER_TOKEN_RE = re.compile(r"\b(?:Class|Profile|Cluster)[\s_\-]*\d+\b", re.IGNORECASE)
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK)\b|沙盒|算子|有向图|有向无环图|大语言模型|大模型|Q/A",
    re.IGNORECASE,
)


def _assert_finale_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _RAW_CLUSTER_TOKEN_RE.search(text), f"Raw software cluster token in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


# ==============================================================================
# 1. Proportional-Odds Ordinal Logit & Brant Parallel-Lines Test (38 cases)
# ==============================================================================


def _logistic_inv(u: float) -> float:
    return 1.0 / (1.0 + math.exp(-u))


def _make_ordinal_sandbox(
    *,
    n: int = 180,
    n_cats: int = 5,
    beta1: float = 0.85,
    beta2: float = -0.45,
    violate_parallel: bool = False,
    use_choice_labels: bool = False,
    missing_count: int = 0,
    seed: int = 20263801,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    codes = [f"L{c + 1}" if use_choice_labels else (c + 1) for c in range(n_cats)]
    out_q: dict[str, Any] = (
        {
            "id": "ord_y",
            "variable": "ord_y",
            "text": "助餐满意度定序评价",
            "type": "single",
            "choices": [{"code": f"L{c + 1}", "label": f"第{c + 1}档等级"} for c in range(n_cats)],
        }
        if use_choice_labels
        else {"id": "ord_y", "variable": "ord_y", "text": "助餐满意度定序等级", "type": "likert"}
    )
    questions = [
        out_q,
        {"id": "x1", "variable": "x1", "text": "热链准点感知", "type": "number"},
        {"id": "x2", "variable": "x2", "text": "自付价格负担", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放访谈隐私备注", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    # Equally spaced latent logistic cutpoints around 0
    taus = [-1.8 + 3.6 * m / max(1, n_cats - 2) for m in range(n_cats - 1)] if n_cats > 2 else [0.0]
    rows: list[dict[str, Any]] = []
    for i in range(n):
        x1 = rng.gauss(3.0, 1.15)
        x2 = rng.gauss(3.0, 1.05)
        u_unif = min(0.9999, max(0.0001, rng.random()))
        logistic_eps = math.log(u_unif / (1.0 - u_unif))
        if violate_parallel:
            # Non-proportional DGP populating ALL n_cats levels:
            # High x1 polarizes toward extreme top (n_cats - 1) OR extreme bottom (0),
            # while lower x1 populates all interior levels 1 .. n_cats - 2,
            # producing strongly positive slope at highest cutpoint and negative slope at lowest cutpoint!
            if x1 > 3.15:
                cat_i = (n_cats - 1) if rng.random() < 0.72 else 0
            else:
                interior_span = max(1, n_cats - 2)
                cat_i = 1 + ((i + rng.randrange(interior_span)) % interior_span)
        else:
            latent_y = beta1 * (x1 - 3.0) + beta2 * (x2 - 3.0) + logistic_eps
            cat_i = sum(1 for t_cut in taus if latent_y > t_cut)

        rows.append({
            "answers": {
                "ord_y": None if i < missing_count else codes[cat_i],
                "x1": round(x1, 5),
                "x2": round(x2, 5),
                "open_note": f"{PII_CANARY}_{i}",
            },
            "visibility": dict(vis),
        })
    return build_inline_sandbox(
        title="定序累积优势与平行线核验数据集",
        questions=questions,
        rows=rows,
        classification=classification,
    )


@pytest.mark.parametrize(
    ("n_cats", "violate_parallel", "use_labels", "missing_cnt"),
    (
        (3, False, False, 0),
        (4, False, False, 0),
        (5, False, False, 0),
        (6, False, False, 0),
        (7, False, False, 0),
        (4, True, False, 0),
        (5, True, False, 0),
        (5, False, True, 0),
        (5, True, True, 6),
        (3, False, True, 4),
        (6, True, False, 3),
        (4, False, False, 5),
    ),
    ids=[
        "ord_3cat_parallel_pass",
        "ord_4cat_parallel_pass",
        "ord_5cat_parallel_pass",
        "ord_6cat_parallel_pass",
        "ord_7cat_parallel_pass",
        "ord_4cat_parallel_violated",
        "ord_5cat_parallel_violated",
        "ord_5cat_choice_labels_pass",
        "ord_5cat_choice_labels_violated_missing6",
        "ord_3cat_choice_labels_missing4",
        "ord_6cat_violated_missing3",
        "ord_4cat_missing5",
    ],
)
def test_compute_ordinal_parallel_check_categories_3_to_7_and_brant_test(
    n_cats: int,
    violate_parallel: bool,
    use_labels: bool,
    missing_cnt: int,
) -> None:
    sb = _make_ordinal_sandbox(
        n=240,
        n_cats=n_cats,
        violate_parallel=violate_parallel,
        use_choice_labels=use_labels,
        missing_count=missing_cnt,
        seed=20263810 + n_cats * 7 + (1 if violate_parallel else 0),
    )
    res = sb.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data

    assert res["operator"] == "compute_ordinal_parallel_check"
    assert res["n_effective"] == 240 - missing_cnt
    assert res["missing_rows_excluded"] == missing_cnt
    assert res["n_categories"] == n_cats
    assert len(res["thresholds"]) == n_cats - 1
    # Strictly increasing estimated cutpoints tau_1 < tau_2 < ... < tau_{J-1}
    for m in range(1, len(res["thresholds"])):
        assert res["thresholds"][m] > res["thresholds"][m - 1]
    assert res["brant_df"] == (n_cats - 2) * 2
    assert len(res["threshold_binary_models"]) == n_cats - 1

    if violate_parallel:
        assert res["p_parallel"] < 0.05
        assert res["parallel_assumption_passed"] is False
        assert "ORDINAL_PARALLEL_LINES_VIOLATED" in res["diagnostics"]
        # Table includes 2 common coefs + 1 Brant row + (n_cats - 1) * 2 per-threshold robust OR rows
        assert len(res["table"]["rows"]) == 2 + 1 + (n_cats - 1) * 2
    else:
        assert res["p_parallel"] >= 0.05
        assert res["parallel_assumption_passed"] is True
        assert "ORDINAL_PARALLEL_ASSUMPTION_PASSED" in res["diagnostics"]
        coefs = res["proportional_odds_coefficients"]
        assert coefs[0]["beta"] > 0.35 and coefs[0]["or_value"] > 1.40
        assert coefs[1]["beta"] < -0.15 and coefs[1]["or_value"] < 0.90
        assert len(res["table"]["rows"]) == 3

    _assert_finale_prose_hygiene(res["summary"])
    _assert_finale_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    "slope_case",
    (
        "single_predictor_strong_positive",
        "single_predictor_strong_negative",
        "null_slopes_honest_nonsig",
        "large_scale_predictors_invariance",
        "module_level_raw_dicts_ordinal",
        "deterministic_repeat_hash",
    ),
)
def test_ordinal_parameter_recovery_scale_invariance_and_module_wrapper(slope_case: str) -> None:
    if slope_case == "single_predictor_strong_positive":
        sb = _make_ordinal_sandbox(n=220, n_cats=5, beta1=1.15, beta2=0.0, seed=20263830)
        res = sb.compute_ordinal_parallel_check("ord_y", ["x1"]).data
        c0 = res["proportional_odds_coefficients"][0]
        assert c0["beta"] == pytest.approx(1.15, abs=0.30)
        assert c0["or_value"] == pytest.approx(math.exp(c0["beta"]), abs=1e-3)
        assert c0["formatted_p"] == "p < 0.0001"
    elif slope_case == "single_predictor_strong_negative":
        sb = _make_ordinal_sandbox(n=220, n_cats=4, beta1=-1.05, beta2=0.0, seed=20263831)
        res = sb.compute_ordinal_parallel_check("ord_y", ["x1"]).data
        c0 = res["proportional_odds_coefficients"][0]
        assert c0["beta"] < -0.70 and c0["or_value"] < 0.55
    elif slope_case == "null_slopes_honest_nonsig":
        sb = _make_ordinal_sandbox(n=180, n_cats=4, beta1=0.0, beta2=0.0, seed=20263832)
        res = sb.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        assert res["mcfadden_r2"] < 0.04
    elif slope_case == "large_scale_predictors_invariance":
        sb1 = _make_ordinal_sandbox(n=200, n_cats=5, beta1=0.80, beta2=-0.40, seed=20263833)
        r1 = sb1.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        sb2 = _make_ordinal_sandbox(n=200, n_cats=5, beta1=0.80, beta2=-0.40, seed=20263833)
        for row in sb2.active_rows:
            row.answers["x1"] = float(row.answers["x1"]) * 1000.0 + 5000.0
        r2 = sb2.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        # Log-likelihood and Brant chi2 are strictly scale-invariant!
        assert r1["log_likelihood_full"] == pytest.approx(r2["log_likelihood_full"], abs=1e-2)
        assert r1["brant_chi2"] == pytest.approx(r2["brant_chi2"], abs=1e-2)
    elif slope_case == "module_level_raw_dicts_ordinal":
        sb = _make_ordinal_sandbox(n=190, n_cats=5, missing_count=5, seed=20263834)
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        res = compute_ordinal_parallel_check(raw_dicts, "ord_y", ["x1", "x2"])
        assert res["n_effective"] == 185 and res["missing_rows_excluded"] == 5
    else:
        sb_a = _make_ordinal_sandbox(n=160, n_cats=4, seed=20263835)
        sb_b = _make_ordinal_sandbox(n=160, n_cats=4, seed=20263835)
        ra = sb_a.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        rb = sb_b.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        assert ra["result_hash"] == rb["result_hash"]


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("empty_predictors", "predictors_required_for_ordinal"),
        ("duplicate_predictors", "ordinal_variables_must_be_distinct"),
        ("outcome_in_predictors", "ordinal_variables_must_be_distinct"),
        ("binary_2_categories_rejected", "ordinal_requires_3_to_7_ordered_categories"),
        ("eight_categories_rejected", "ordinal_requires_3_to_7_ordered_categories"),
        ("singleton_category_lt_2", "sparse_ordinal_category_lt_2"),
        ("open_text_outcome_blocked", "open_text_withheld_by_privacy_guard"),
        ("open_text_predictor_blocked", "open_text_withheld_by_privacy_guard"),
        ("zero_variance_predictor", "zero_variance_predictor_in_ordinal"),
        ("insufficient_rows_lt_18", "insufficient_rows_for_ordinal_logit"),
    ),
)
def test_compute_ordinal_parallel_check_fast_fail_guards(bad_case: str, expected_err: str) -> None:
    if bad_case == "binary_2_categories_rejected":
        sb = _make_ordinal_sandbox(n=60, n_cats=2)
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1"])
        return
    if bad_case == "eight_categories_rejected":
        sb = _make_ordinal_sandbox(n=90, n_cats=8)
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1"])
        return
    if bad_case == "insufficient_rows_lt_18":
        sb = _make_ordinal_sandbox(n=12, n_cats=3)
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1"])
        return

    sb = _make_ordinal_sandbox(n=60, n_cats=4)
    if bad_case == "singleton_category_lt_2":
        for i, r in enumerate(sb.active_rows):
            r.answers["ord_y"] = 4 if i == 0 else (1 + (i % 3))
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1"])
    elif bad_case == "zero_variance_predictor":
        for r in sb.active_rows:
            r.answers["x2"] = 2.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1", "x2"])
    elif bad_case == "empty_predictors":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", [])
    elif bad_case == "duplicate_predictors":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["x1", "x1"])
    elif bad_case == "outcome_in_predictors":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["ord_y", "x1"])
    elif bad_case == "open_text_outcome_blocked":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("open_note", ["x1"])
    elif bad_case == "open_text_predictor_blocked":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_ordinal_parallel_check("ord_y", ["open_note"])


@pytest.mark.parametrize(
    "export_aspect",
    (
        "method_slug_ordinal_parallel",
        "actual_vs_simulated_classification",
        "headers_and_rows_shape",
        "metrics_numeric_purity",
        "variables_extraction",
        "chinese_non_causal_note_violated",
        "chinese_non_causal_note_passed",
        "no_or_as_probability_multiple",
        "no_zero_p_truncation",
        "receipt_evidence_ref_match",
    ),
)
def test_ordinal_parallel_snapshot_export_contract(export_aspect: str) -> None:
    viol = export_aspect == "chinese_non_causal_note_violated"
    cls_tag = "simulated" if export_aspect == "actual_vs_simulated_classification" else "actual"
    sb = _make_ordinal_sandbox(n=200, n_cats=5, beta1=1.10, violate_parallel=viol, classification=cls_tag)
    tr = sb.compute_ordinal_parallel_check("ord_y", ["x1", "x2"])
    snaps = export_registered_results(sb)
    assert len(snaps) == 1
    snap = snaps[0]

    if export_aspect == "method_slug_ordinal_parallel":
        assert snap["method"] == "ordinal-parallel"
    elif export_aspect == "actual_vs_simulated_classification":
        assert snap["classification"] == "simulated"
    elif export_aspect == "headers_and_rows_shape":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) >= 3
    elif export_aspect == "metrics_numeric_purity":
        assert all(isinstance(m["value"], (int, float)) for m in snap["metrics"])
    elif export_aspect == "variables_extraction":
        assert snap["variables"] == ["ord_y", "x1", "x2"]
    elif export_aspect in ("chinese_non_causal_note_violated", "chinese_non_causal_note_passed"):
        _assert_finale_prose_hygiene(snap["nonCausalInterpretation"])
    elif export_aspect == "no_or_as_probability_multiple":
        assert "不等同于发生概率倍数" in snap["nonCausalInterpretation"]
    elif export_aspect == "no_zero_p_truncation":
        assert not _ZERO_P_RE.search(snap["summary"])
    else:
        assert tr.evidence_refs == [snap["id"]]


# ==============================================================================
# 2. Latent Profile Selection: Diagonal Gaussian EM, BIC/aBIC/Entropy (38 cases)
# ==============================================================================


def _make_lpa_sandbox(
    *,
    centers: list[tuple[int, tuple[float, ...]]],
    cluster_sd: float = 0.35,
    missing_count: int = 0,
    seed: int = 20263850,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    d_dim = len(centers[0][1])
    dim_names = ["助餐准点感知", "膳食营养满意度", "补贴透明信任", "社工响应速度", "终端适老便利度"]
    questions = [
        {
            "id": f"ind_{d + 1}",
            "variable": f"ind_{d + 1}",
            "text": dim_names[d % len(dim_names)],
            "type": "number",
        }
        for d in range(d_dim)
    ]
    questions.append({"id": "open_note", "variable": "open_note", "text": "开放隐私备注", "type": "text"})
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    idx = 0
    for count, mu_vec in centers:
        for _ in range(count):
            ans: dict[str, Any] = {
                f"ind_{d + 1}": (
                    None
                    if (idx < missing_count and d == 0)
                    else round(mu_vec[d] + rng.gauss(0.0, cluster_sd), 5)
                )
                for d in range(d_dim)
            }
            ans["open_note"] = f"{PII_CANARY}_{idx}"
            rows.append({"answers": ans, "visibility": dict(vis)})
            idx += 1
    return build_inline_sandbox(
        title="潜在剖面高斯混合优选数据集",
        questions=questions,
        rows=rows,
        classification=classification,
    )


@pytest.mark.parametrize(
    ("scenario_id", "expected_k"),
    (
        ("well_separated_2_profiles", 2),
        ("well_separated_3_profiles", 3),
        ("well_separated_4_profiles", 4),
        ("non_collinear_crossed_3_profiles_gonzalez", 3),
        ("spurious_3_outlier_rows_rejected_picks_k2", 2),
        ("five_dimensional_3_profiles_with_missing", 3),
        ("fuzzy_overlapping_low_entropy_flagged", 2),
        ("custom_seed_exploration_consistency", 3),
        ("module_level_raw_dicts_lpa", 3),
        ("four_profiles_chinese_semantic_labels", 4),
        ("two_indicators_minimal_d2", 2),
        ("k_range_2_to_6_elbow_monotonic_params", 3),
    ),
)
def test_compute_latent_profile_selection_em_bic_entropy_and_spurious_rejection(
    scenario_id: str,
    expected_k: int,
) -> None:
    if scenario_id == "well_separated_2_profiles":
        sb = _make_lpa_sandbox(centers=[(65, (1.5, 1.6, 1.4)), (65, (4.5, 4.4, 4.6))], cluster_sd=0.32)
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert res["optimal_k"] == 2
        assert res["optimal_entropy"] >= 0.90
        assert "LPA_OPTIMAL_PROFILE_SELECTED" in res["diagnostics"]
    elif scenario_id == "well_separated_3_profiles":
        sb = _make_lpa_sandbox(
            centers=[(50, (1.2, 1.3, 1.2)), (50, (3.0, 3.1, 2.9)), (50, (4.8, 4.7, 4.9))],
            cluster_sd=0.28,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert res["optimal_k"] == 3
        assert res["optimal_entropy"] >= 0.88
    elif scenario_id == "well_separated_4_profiles":
        sb = _make_lpa_sandbox(
            centers=[
                (40, (1.0, 1.0, 1.0)),
                (40, (2.4, 4.6, 1.2)),
                (40, (4.6, 2.2, 4.5)),
                (40, (4.9, 4.9, 4.9)),
            ],
            cluster_sd=0.24,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert res["optimal_k"] == 4
        assert res["optimal_min_class_pct"] >= 20.0
    elif scenario_id == "non_collinear_crossed_3_profiles_gonzalez":
        # Profiles (1, 5, 3) and (5, 1, 3) have identical row sum = 9, testing Gonzalez start!
        sb = _make_lpa_sandbox(
            centers=[(48, (1.0, 5.0, 3.0)), (48, (5.0, 1.0, 3.0)), (48, (3.0, 3.0, 5.2))],
            cluster_sd=0.26,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert res["optimal_k"] == 3
        assert res["optimal_entropy"] >= 0.90
    elif scenario_id == "spurious_3_outlier_rows_rejected_picks_k2":
        # 2 true profiles (70 + 70) plus 3 extreme outlier rows (3 / 143 = 2.1% < 5.0%!)
        sb = _make_lpa_sandbox(
            centers=[(70, (1.8, 1.8, 1.8)), (70, (4.2, 4.2, 4.2)), (3, (11.5, 11.5, 11.5))],
            cluster_sd=0.28,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert res["optimal_k"] == 2
        assert 3 in res["spurious_k_candidates"]
        assert "LPA_SPURIOUS_OR_FUZZY_CANDIDATE_REJECTED" in res["diagnostics"]
    elif scenario_id == "five_dimensional_3_profiles_with_missing":
        sb = _make_lpa_sandbox(
            centers=[
                (45, (1.2, 1.3, 1.1, 1.4, 1.2)),
                (45, (3.0, 3.0, 3.1, 2.9, 3.0)),
                (45, (4.8, 4.7, 4.9, 4.8, 4.7)),
            ],
            cluster_sd=0.30,
            missing_count=5,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3", "ind_4", "ind_5"]).data
        assert res["n_effective"] == 130 and res["missing_rows_excluded"] == 5
        assert res["optimal_k"] == 3
    elif scenario_id == "fuzzy_overlapping_low_entropy_flagged":
        sb = _make_lpa_sandbox(centers=[(60, (2.9, 3.0, 3.0)), (60, (3.1, 3.0, 3.0))], cluster_sd=1.40)
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        assert "LPA_LOW_ENTROPY_LT_080" in res["diagnostics"]
        assert res["optimal_admissible"] is False
    elif scenario_id == "custom_seed_exploration_consistency":
        sb = _make_lpa_sandbox(
            centers=[(45, (1.2, 1.2, 1.2)), (45, (3.0, 3.0, 3.0)), (45, (4.8, 4.8, 4.8))],
            cluster_sd=0.28,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"], seed=99).data
        assert res["optimal_k"] == 3
    elif scenario_id == "module_level_raw_dicts_lpa":
        sb = _make_lpa_sandbox(
            centers=[(42, (1.3, 1.3, 1.3)), (42, (3.0, 3.0, 3.0)), (42, (4.7, 4.7, 4.7))],
            cluster_sd=0.27,
        )
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        res = compute_latent_profile_selection(raw_dicts, ["ind_1", "ind_2", "ind_3"])
        assert res["optimal_k"] == 3
    elif scenario_id == "four_profiles_chinese_semantic_labels":
        sb = _make_lpa_sandbox(
            centers=[(35, (1.1, 1.1, 1.1)), (35, (2.3, 2.3, 2.3)), (35, (3.6, 3.6, 3.6)), (35, (4.9, 4.9, 4.9))],
            cluster_sd=0.20,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"]).data
        labels = [p["label"] for p in res["optimal_profiles"]]
        assert len(set(labels)) == 4
        for lbl in labels:
            _assert_finale_prose_hygiene(lbl)
    elif scenario_id == "two_indicators_minimal_d2":
        sb = _make_lpa_sandbox(centers=[(55, (1.4, 1.5)), (55, (4.5, 4.6))], cluster_sd=0.30)
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2"]).data
        assert res["optimal_k"] == 2
    else:
        sb = _make_lpa_sandbox(
            centers=[(50, (1.2, 1.2, 1.2)), (50, (3.0, 3.0, 3.0)), (50, (4.8, 4.8, 4.8))],
            cluster_sd=0.28,
        )
        res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"], k_min=2, k_max=6).data
        assert len(res["candidates"]) == 5
        # Verify exact free parameter count p_K = (K - 1) + 2 * K * D
        for cand in res["candidates"]:
            k_v = cand["k"]
            assert cand["n_params"] == (k_v - 1) + 2 * k_v * 3

    _assert_finale_prose_hygiene(res["summary"])
    _assert_finale_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize("k_check", (2, 3, 4, 5))
def test_lpa_information_criteria_exact_identities_per_k(k_check: int) -> None:
    sb = _make_lpa_sandbox(
        centers=[(48, (1.2, 1.3, 1.2, 1.4)), (48, (3.0, 3.0, 3.0, 3.0)), (48, (4.8, 4.7, 4.9, 4.8))],
        cluster_sd=0.30,
    )
    res = sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3", "ind_4"]).data
    cand = next(c for c in res["candidates"] if c["k"] == k_check)
    n = res["n_effective"]
    p_k = cand["n_params"]
    ll = cand["log_likelihood"]
    assert p_k == (k_check - 1) + 2 * k_check * 4
    assert cand["aic"] == pytest.approx(-2.0 * ll + 2.0 * p_k, abs=1e-2)
    assert cand["bic"] == pytest.approx(-2.0 * ll + p_k * math.log(n), abs=1e-2)
    assert cand["abic"] == pytest.approx(-2.0 * ll + p_k * math.log((n + 2.0) / 24.0), abs=1e-2)
    assert 0.0 <= cand["entropy"] <= 1.0


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("single_indicator_rejected", "need_at_least_2_indicators_for_lpa"),
        ("empty_indicators_rejected", "need_at_least_2_indicators_for_lpa"),
        ("duplicate_indicators_rejected", "lpa_indicators_must_be_distinct"),
        ("open_text_indicator_blocked", "open_text_withheld_by_privacy_guard"),
        ("insufficient_rows_lt_25", "insufficient_rows_for_lpa"),
        ("zero_variance_indicator", "zero_variance_indicator_in_lpa"),
    ),
)
def test_compute_latent_profile_selection_fast_fail_guards(bad_case: str, expected_err: str) -> None:
    if bad_case == "insufficient_rows_lt_25":
        sb = _make_lpa_sandbox(centers=[(8, (1.5, 1.5)), (8, (4.5, 4.5))])
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection(["ind_1", "ind_2"])
        return

    sb = _make_lpa_sandbox(centers=[(30, (1.5, 1.5, 1.5)), (30, (4.5, 4.5, 4.5))])
    if bad_case == "zero_variance_indicator":
        for r in sb.active_rows:
            r.answers["ind_2"] = 3.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"])
    elif bad_case == "single_indicator_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection(["ind_1"])
    elif bad_case == "empty_indicators_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection([])
    elif bad_case == "duplicate_indicators_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection(["ind_1", "ind_2", "ind_1"])
    elif bad_case == "open_text_indicator_blocked":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_latent_profile_selection(["ind_1", "open_note"])


@pytest.mark.parametrize(
    "export_check",
    (
        "method_slug_latent_profile",
        "simulated_classification_flag",
        "nine_column_booktabs_table",
        "profile_shares_sum_to_100",
        "raw_means_monotonic_in_z",
        "deterministic_repeat_sha256",
        "variables_capped_at_4",
        "chinese_non_causal_interpretation",
        "zero_raw_cluster_tokens_in_profiles",
        "chart_bic_series_length",
        "custom_entropy_threshold_095",
        "custom_min_class_pct_threshold_20",
        "missing_rows_zero_imputation",
        "evidence_ref_matches_snapshot_id",
        "metrics_six_items_complete",
        "abic_between_aic_and_bic_for_n120",
    ),
)
def test_latent_profile_snapshot_and_structural_invariants(export_check: str) -> None:
    cls_tag = "simulated" if export_check == "simulated_classification_flag" else "actual"
    miss_n = 4 if export_check == "missing_rows_zero_imputation" else 0
    sb = _make_lpa_sandbox(
        centers=[(40, (1.2, 1.3, 1.1, 1.2, 1.3)), (40, (3.0, 3.1, 2.9, 3.0, 3.0)), (40, (4.8, 4.7, 4.9, 4.8, 4.7))],
        cluster_sd=0.28,
        missing_count=miss_n,
        classification=cls_tag,
    )
    inds = ["ind_1", "ind_2", "ind_3", "ind_4", "ind_5"]
    if export_check == "custom_entropy_threshold_095":
        sb_fuzzy = _make_lpa_sandbox(
            centers=[(45, (1.8, 1.9, 1.8)), (45, (3.2, 3.1, 3.2))],
            cluster_sd=0.82,
        )
        tr = sb_fuzzy.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"], entropy_threshold=0.98)
        assert "LPA_LOW_ENTROPY_LT_080" in tr.data["diagnostics"]
        return
    if export_check == "custom_min_class_pct_threshold_20":
        sb_unbal = _make_lpa_sandbox(
            centers=[(50, (1.2, 1.2, 1.3)), (50, (3.1, 3.0, 3.1)), (20, (4.9, 4.8, 4.9))],
            cluster_sd=0.25,
        )
        tr = sb_unbal.compute_latent_profile_selection(["ind_1", "ind_2", "ind_3"], min_class_pct_threshold=25.0)
        assert tr.data["optimal_k"] == 2
        assert "LPA_SPURIOUS_OR_FUZZY_CANDIDATE_REJECTED" in tr.data["diagnostics"]
        return

    tr = sb.compute_latent_profile_selection(inds)
    data = tr.data
    snap = export_registered_results(sb)[0]

    if export_check == "method_slug_latent_profile":
        assert snap["method"] == "latent-profile"
    elif export_check == "simulated_classification_flag":
        assert snap["classification"] == "simulated"
    elif export_check == "nine_column_booktabs_table":
        assert len(snap["headers"]) == 9 and len(snap["rows"]) == 4
    elif export_check == "profile_shares_sum_to_100":
        tot_n = sum(p["modal_n"] for p in data["optimal_profiles"])
        assert tot_n == data["n_effective"]
    elif export_check == "raw_means_monotonic_in_z":
        zs = [p["overall_mean_z"] for p in data["optimal_profiles"]]
        assert zs == sorted(zs)
    elif export_check == "deterministic_repeat_sha256":
        sb2 = _make_lpa_sandbox(
            centers=[(40, (1.2, 1.3, 1.1, 1.2, 1.3)), (40, (3.0, 3.1, 2.9, 3.0, 3.0)), (40, (4.8, 4.7, 4.9, 4.8, 4.7))],
            cluster_sd=0.28,
        )
        r2 = sb2.compute_latent_profile_selection(inds).data
        assert data["result_hash"] == r2["result_hash"]
    elif export_check == "variables_capped_at_4":
        assert snap["variables"] == ["ind_1", "ind_2", "ind_3", "ind_4"]
    elif export_check == "chinese_non_causal_interpretation":
        _assert_finale_prose_hygiene(snap["nonCausalInterpretation"])
    elif export_check == "zero_raw_cluster_tokens_in_profiles":
        for p in data["optimal_profiles"]:
            assert not _RAW_CLUSTER_TOKEN_RE.search(p["label"])
    elif export_check == "chart_bic_series_length":
        assert len(data["chart"]["categories"]) == 4
    elif export_check == "missing_rows_zero_imputation":
        assert data["n_effective"] == 116 and data["missing_rows_excluded"] == 4
    elif export_check == "evidence_ref_matches_snapshot_id":
        assert tr.evidence_refs == [snap["id"]]
    elif export_check == "metrics_six_items_complete":
        assert len(snap["metrics"]) == 6
    elif export_check == "abic_between_aic_and_bic_for_n120":
        # For n = 120: ln((120+2)/24) = 1.626 < 2.0 < ln(120) = 4.787, so aBIC < AIC < BIC!
        for c in data["candidates"]:
            assert c["abic"] < c["aic"] < c["bic"]


# ==============================================================================
# 3. Autonomous Suite, Milestones & Full-Loop Orchestration (16 cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_slug", "exhibit_key"),
    (
        ("ordinal-parallel", "ordinal_parallel"),
        ("latent-profile", "latent_profile"),
    ),
)
def test_grand_finals_empirical_suite_registers_wave38_finale_snapshots(
    method_slug: str,
    exhibit_key: str,
) -> None:
    rng = random.Random(20263880)
    questions = [
        {"id": "ord_y", "variable": "ord_y", "text": "助餐服务综合满意度定序等级", "type": "likert"},
        {"id": "ind_1", "variable": "ind_1", "text": "热链准点体验", "type": "number"},
        {"id": "ind_2", "variable": "ind_2", "text": "膳食营养评价", "type": "number"},
        {"id": "ind_3", "variable": "ind_3", "text": "规则透明信任", "type": "number"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    for c_idx, mu in enumerate((1.3, 3.0, 4.7)):
        for _ in range(48):
            i1 = mu + rng.gauss(0.0, 0.28)
            i2 = mu + rng.gauss(0.0, 0.28)
            i3 = mu + rng.gauss(0.0, 0.28)
            ord_v = min(5, max(1, int(round(0.5 * i1 + 0.5 * i2 + rng.gauss(0.0, 0.35)))))
            rows.append({
                "answers": {
                    "ord_y": ord_v,
                    "ind_1": round(i1, 5),
                    "ind_2": round(i2, 5),
                    "ind_3": round(i3, 5),
                },
                "visibility": dict(vis),
            })

    sb = build_inline_sandbox(title="总决赛十全方法综合数据集", questions=questions, rows=rows)
    suite = run_grand_finals_empirical_suite(
        sb,
        ordinal_outcome="ord_y",
        ordinal_predictors=["ind_1", "ind_2"],
        lpa_indicators=["ind_1", "ind_2", "ind_3"],
    )
    assert len(suite["executed_snapshots"]) == 2
    ex = suite["exhibits"][exhibit_key]
    assert ex is not None and ex["method"] == method_slug
    _assert_finale_prose_hygiene(ex["non_causal_interpretation"])

    reg_by_method = {r["method"]: r for r in suite["registered_results"]}
    assert method_slug in reg_by_method
    assert reg_by_method[method_slug]["id"] == ex["snapshot_id"]
    _assert_finale_prose_hygiene(reg_by_method[method_slug]["nonCausalInterpretation"])

    # Backward compatibility lock with Wave 36 & Wave 37 maps
    assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
    assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_ordinal_parallel_check"] == "ordinal-parallel"
    assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_latent_profile_selection"] == "latent-profile"


@pytest.mark.parametrize(
    ("diag_code", "expected_milestone", "expected_substr"),
    (
        ("ORDINAL_PARALLEL_LINES_VIOLATED", True, "分阈值稳健优势比"),
        ("LPA_LOW_ENTROPY_LT_080", True, "Entropy<0.80"),
        ("LPA_TINY_SPURIOUS_CLASS_LT_5PCT", True, "伪类"),
        ("ORDINAL_PARALLEL_ASSUMPTION_PASSED", False, "基础分布审计"),
        ("LPA_OPTIMAL_PROFILE_SELECTED", False, "基础分布审计"),
    ),
)
def test_wave38_milestone_diagnostics_and_prescriptions(
    diag_code: str,
    expected_milestone: bool,
    expected_substr: str,
) -> None:
    assert _is_milestone_diagnostic(diag_code) is expected_milestone
    if expected_milestone:
        assert diag_code in MILESTONE_DIAGNOSTIC_PREFIXES
        msg = _propose_milestone_action([diag_code])
        assert expected_substr in msg
        _assert_finale_prose_hygiene(msg)
    else:
        msg = _propose_milestone_action([])
        assert expected_substr in msg


@pytest.mark.parametrize(
    "loop_mode",
    (
        "full_autonomous_ordinal_and_lpa",
        "milestone_pause_on_violated_parallel_and_resume_replay",
    ),
)
def test_autonomous_research_core_executes_and_replays_wave38_finale_tools(loop_mode: str) -> None:
    viol = loop_mode == "milestone_pause_on_violated_parallel_and_resume_replay"
    sb = _make_ordinal_sandbox(n=180, n_cats=5, violate_parallel=viol, seed=20263890)

    class _MockFinaleProvider:
        def __init__(self) -> None:
            self.calls = 0

        async def agent_step(self, _cfg: Any, _key: str, messages: list[dict[str, Any]], *, tools: Any, tool_choice: str, **_: Any) -> Any:
            self.calls += 1
            if self.calls == 1 and tool_choice != "none":
                return SimpleNamespace(
                    reasoning="执行定序累积优势平行线核验与潜在剖面模型优选。",
                    text="",
                    tool_calls=[
                        SimpleNamespace(
                            id="tc_ord",
                            name="compute_ordinal_parallel_check",
                            arguments={"outcome": "ord_y", "predictors": ["x1", "x2"]},
                        ),
                        SimpleNamespace(
                            id="tc_lpa",
                            name="compute_latent_profile_selection",
                            arguments={"indicators": ["x1", "x2"]},
                        ),
                    ],
                )
            if any("独立方法学审稿人" in str(m.get("content") or "") or "falsification" in str(m.get("content") or "") for m in messages):
                return SimpleNamespace(
                    reasoning="审稿复核通过。",
                    text=json.dumps({
                        "decision": "approve",
                        "audit_summary": "定序平行线检验与潜在剖面优选结果哈希一致。",
                        "required_fixes": [],
                    }, ensure_ascii=False),
                    tool_calls=[],
                )
            return SimpleNamespace(
                reasoning="收束结论。",
                text=json.dumps({
                    "final": {
                        "mother_insight": "助餐满意度定序响应与受访者潜在剖面结构检验完成。",
                        "summary": "已完成定序累积优势平行线核验与潜在剖面模型优选。",
                    }
                }, ensure_ascii=False),
                tool_calls=[],
            )

    saved_cps: list[dict[str, Any]] = []

    def _save_cp(cp: dict[str, Any], _graph: dict[str, Any], status: str, _used: int) -> None:
        if status == "awaiting_milestone":
            saved_cps.append(cp)

    if loop_mode == "full_autonomous_ordinal_and_lpa":
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="00000000-0000-4000-8000-000000000051",
                goal="社区助餐定序满意度与潜在人群分型研究",
                geography="浙江省宁波市",
                dataset_mode="inline_dataset",
                lease_mode="full_autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="宁波助餐定序调查数据",
                provider=_MockFinaleProvider(),
            )
        )
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"ordinal-parallel", "latent-profile"}.issubset(methods)
        assert view["deliverable"]["grand_finals_exhibits"]["ordinal_parallel"] is not None
        assert view["deliverable"]["grand_finals_exhibits"]["latent_profile"] is not None
    else:
        paused_view = asyncio.run(
            execute_autonomous_research_core(
                project_id="00000000-0000-4000-8000-000000000051",
                goal="社区助餐定序满意度分阈值稳健性研究",
                geography="浙江省宁波市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="宁波助餐定序调查数据",
                provider=_MockFinaleProvider(),
                save_checkpoint=_save_cp,
            )
        )
        assert paused_view["status"] == "awaiting_milestone"
        assert "ORDINAL_PARALLEL_LINES_VIOLATED" in paused_view["pendingMilestone"]["detectedDiagnostics"]
        assert saved_cps

        sb_fresh = _make_ordinal_sandbox(n=180, n_cats=5, violate_parallel=True, seed=20263890)
        resumed_prov = _MockFinaleProvider()
        resumed_prov.calls = 1
        final_view = asyncio.run(
            execute_autonomous_research_core(
                project_id="00000000-0000-4000-8000-000000000051",
                goal="社区助餐定序满意度分阈值稳健性研究",
                geography="浙江省宁波市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_fresh,
                dataset_title="宁波助餐定序调查数据",
                provider=resumed_prov,
                resume_state=saved_cps[-1],
                steering_note="采用分阈值稳健优势比口径收束结论。",
            )
        )
        assert final_view["status"] == "completed"
        methods = {r["method"] for r in final_view["registeredResults"]}
        assert {"ordinal-parallel", "latent-profile"}.issubset(methods)


@pytest.mark.parametrize(
    "all_ten_key",
    (
        "post_stratification",
        "bootstrap_mediation",
        "multimodel_pk",
        "kano_demand",
        "fsqca_config",
        "conjoint_wtp",
        "psm_balance",
    ),
)
def test_summarize_grand_finals_exhibits_preserves_all_12_keys_default_none(all_ten_key: str) -> None:
    sb = _make_ordinal_sandbox(n=60, n_cats=4)
    exhibits = summarize_grand_finals_exhibits(sb)
    expected_12 = {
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
    }
    assert set(exhibits.keys()) == expected_12
    assert exhibits[all_ten_key] is None


# ==============================================================================
# 4. Cross-Stack Numerical Parity with Frontend ordinal-and-latent-profile.ts (4 cases)
# ==============================================================================


def _run_frontend_ts_eval(payload: dict[str, Any]) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[3]
    fe_mod = (repo_root / "apps" / "frontend" / "lib" / "ordinal-and-latent-profile.ts").as_uri()
    node_bin = shutil.which("node")
    assert node_bin is not None
    js_code = f"""
import {{ computeOrdinalParallelCheck, computeLatentProfileSelection }} from {json.dumps(fe_mod)};
const payload = JSON.parse(process.argv[1]);
const out = payload.mode === 'ordinal'
  ? computeOrdinalParallelCheck(payload.input)
  : computeLatentProfileSelection(payload.input);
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
        "ordinal_parallel_passed_parity",
        "ordinal_parallel_violated_parity",
        "lpa_k3_clean_bic_entropy_parity",
        "lpa_tiny_spurious_class_rejected_parity",
    ),
)
def test_cross_stack_numerical_parity_with_frontend_ts_engine(parity_case: str) -> None:
    if parity_case.startswith("ordinal_"):
        violate = parity_case == "ordinal_parallel_violated_parity"
        if violate:
            rng_v = random.Random(20263891)
            v_rows: list[dict[str, Any]] = []
            base_taus = [-2.8, -0.9, 0.9, 2.8]
            betas_m = [-0.45, 0.30, 1.15, 2.05]
            for i in range(200):
                x1_v = rng_v.uniform(-0.85, 0.85)
                x2_v = rng_v.uniform(-0.85, 0.85)
                u_v = min(0.9999, max(0.0001, rng_v.random()))
                eps_v = math.log(u_v / (1.0 - u_v))
                cuts_i = sorted(base_taus[m] - betas_m[m] * x1_v + 0.45 * x2_v for m in range(4))
                cat_v = sum(1 for c_cut in cuts_i if eps_v > c_cut) + 1
                v_rows.append({
                    "answers": {"ord_y": None if i < 4 else cat_v, "x1": round(x1_v, 5), "x2": round(x2_v, 5)},
                    "visibility": {"ord_y": True, "x1": True, "x2": True},
                })
            sb = build_inline_sandbox(
                title="定序平行线违背跨栈同构核验集",
                questions=[
                    {"id": "ord_y", "variable": "ord_y", "text": "助餐满意度定序等级", "type": "likert"},
                    {"id": "x1", "variable": "x1", "text": "热链准点感知", "type": "number"},
                    {"id": "x2", "variable": "x2", "text": "自付价格负担", "type": "number"},
                ],
                rows=v_rows,
                classification="actual",
            )
        else:
            sb = _make_ordinal_sandbox(
                n=200,
                n_cats=5,
                beta1=0.90,
                beta2=-0.50,
                violate_parallel=False,
                missing_count=4,
                seed=20263890,
            )
        py_res = sb.compute_ordinal_parallel_check("ord_y", ["x1", "x2"]).data
        outcome_col = [r.answers.get("ord_y") for r in sb.active_rows]
        x1_col = [r.answers.get("x1") for r in sb.active_rows]
        x2_col = [r.answers.get("x2") for r in sb.active_rows]
        ts_res = _run_frontend_ts_eval(
            {
                "mode": "ordinal",
                "input": {
                    "outcome": outcome_col,
                    "predictors": [x1_col, x2_col],
                    "outcomeName": "助餐满意度定序等级",
                    "predictorNames": ["热链准点感知", "自付价格负担"],
                },
            }
        )
        assert py_res["n_effective"] == ts_res["n"] == 196
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"] == 4
        assert py_res["parallel_assumption_passed"] is ts_res["parallelPassed"]
        assert py_res["log_likelihood_full"] == pytest.approx(ts_res["logLikelihood"], abs=1e-3)
        assert py_res["lr_chi2"] == pytest.approx(ts_res["lrChiSquare"], abs=1e-2)
        assert py_res["mcfadden_r2"] == pytest.approx(ts_res["mcfaddenPseudoR2"], abs=1e-3)
        assert py_res["brant_chi2"] == pytest.approx(ts_res["chiSquareParallel"], abs=2e-2)
        assert py_res["p_parallel"] == pytest.approx(ts_res["pParallel"], abs=2e-3)
        for j in range(2):
            assert py_res["proportional_odds_coefficients"][j]["beta"] == pytest.approx(
                ts_res["proportionalOddsTerms"][j]["beta"], abs=2e-3
            )
            assert py_res["proportional_odds_coefficients"][j]["or_value"] == pytest.approx(
                ts_res["proportionalOddsTerms"][j]["oddsRatio"], abs=5e-3
            )
    else:
        has_tiny = parity_case == "lpa_tiny_spurious_class_rejected_parity"
        centers = (
            [(42, (1.2, 1.3, 1.2, 1.1)), (42, (3.0, 3.0, 3.1, 2.9)), (33, (4.7, 4.8, 4.6, 4.7)), (3, (9.5, 9.6, 9.4, 9.5))]
            if has_tiny
            else [(40, (1.2, 1.3, 1.1, 1.2)), (40, (3.0, 3.1, 2.9, 3.0)), (40, (4.8, 4.7, 4.9, 4.8))]
        )
        sb = _make_lpa_sandbox(centers=centers, cluster_sd=0.25, missing_count=2, seed=20263895)
        inds = ["ind_1", "ind_2", "ind_3", "ind_4"]
        py_res = sb.compute_latent_profile_selection(inds).data
        ind_cols = [[r.answers.get(col) for r in sb.active_rows] for col in inds]
        ts_res = _run_frontend_ts_eval(
            {
                "mode": "lpa",
                "input": {
                    "indicators": ind_cols,
                    "indicatorNames": ["外显维度1", "外显维度2", "外显维度3", "外显维度4"],
                    "kRange": [2, 3, 4, 5],
                },
            }
        )
        assert py_res["n_effective"] == ts_res["n"] == 118
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"] == 2
        assert py_res["optimal_k"] == ts_res["selectedK"] == 3
        if not has_tiny:
            py_k3 = next(c for c in py_res["candidates"] if c["k"] == 3)
            ts_k3 = next(c for c in ts_res["candidates"] if c["k"] == 3)
            assert py_k3["n_params"] == ts_k3["numParams"]
            assert py_k3["entropy"] == pytest.approx(ts_k3["entropy"], abs=1e-2)
            assert py_k3["min_class_pct"] == pytest.approx(ts_k3["minClassPct"], abs=1.0)

