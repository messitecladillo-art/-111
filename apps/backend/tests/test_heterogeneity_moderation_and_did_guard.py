"""Permanent CI guard #49 (CI-BE-49) for Moderated Simple Slopes, Multi-Subgroup Heterogeneity & Quasi-Experimental DID.

Locks deterministic closed-form mathematics, listwise missing-row deletion (zero imputation), HC1/OLS covariance
estimators, diagnostic flags, autonomous research snapshot registration (`moderation-slopes`, `subgroup-forest`,
`did-quasi-exp`), pure-Chinese non-causal prose hygiene, and 1:1 cross-stack numerical parity with
`apps/frontend/lib/heterogeneity-moderation-did.ts` across:
1. `compute_moderated_simple_slopes` (Aiken & West, 1991):
   - Mandatory mean-centering (`Xc = X - mean(X)`, `Wc = W - mean(W)`), pre/post centering VIF comparison;
   - Hierarchical `delta_r2` & incremental F-test; `-1 SD / Mean / +1 SD` simple slopes, HC1/OLS SE, exact t-distribution 95% CI.
2. `compute_subgroup_heterogeneity`:
   - Stratified subgroup slopes `beta_g`, `95% CI`, `n_g`, `n_g < 30` small-sample warning, `< 5` sparse stratum suppression;
   - Pooled omnibus cross-group interaction F-test `p_interaction`, Cochran's Q, and `I^2`.
3. `compute_did_parallel_trend`:
   - `Treat x Post` net conditional association `did_estimate`, HC1 robust SE, exact t-distribution `95% CI`, 2x2 cell means;
   - Hard single-period cross-section rejection, pre-treatment Wald parallel trend joint test `p_pre`, and fake-period / in-space placebo check.
"""
from __future__ import annotations

import asyncio
from functools import lru_cache
import json
import math
from pathlib import Path
import random
import re
import shutil
import subprocess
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
    synthesize_national_award_recommendations,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    _t_critical_two_tailed,
    _t_p_two_tailed,
    compute_did_parallel_trend,
    compute_moderated_simple_slopes,
    compute_subgroup_heterogeneity,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"
PII_CANARY = "受访者加密电话13900139999_张某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"导致|直接驱动|证明因果|彻底消除内生性")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK)\b|沙盒|算子|有向图|有向无环图|大语言模型|大模型|Q/A",
    re.IGNORECASE,
)


def _assert_mechanism_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


def _make_moderation_sandbox(
    *,
    n: int = 120,
    b0: float = 3.2,
    bx: float = 0.45,
    bw: float = 0.25,
    bxw: float = 0.38,
    bc: float = 0.18,
    x_shift: float = 8.0,
    w_shift: float = 10.0,
    noise_sd: float = 0.22,
    missing_count: int = 0,
    seed: int = 20263701,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    questions = [
        {"id": "y", "variable": "y", "text": "持续复购意愿得分", "type": "number"},
        {"id": "x", "variable": "x", "text": "适老配餐体验感知", "type": "number"},
        {"id": "w", "variable": "w", "text": "社区规则透明信任", "type": "number"},
        {"id": "cov", "variable": "cov", "text": "受访长者月均收入分档", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放式补充访谈记录", "type": "text"},
    ]
    xs_raw = [x_shift + rng.gauss(0.0, 1.15) for _ in range(n)]
    ws_raw = [w_shift + rng.gauss(0.0, 1.05) for _ in range(n)]
    cs_raw = [3.0 + rng.gauss(0.0, 0.90) for _ in range(n)]
    mx = sum(xs_raw) / n
    mw = sum(ws_raw) / n
    rows: list[dict[str, Any]] = []
    vis = {q["id"]: True for q in questions}
    for i in range(n):
        yv = (
            b0
            + bx * (xs_raw[i] - mx)
            + bw * (ws_raw[i] - mw)
            + bxw * (xs_raw[i] - mx) * (ws_raw[i] - mw)
            + bc * (cs_raw[i] - 3.0)
            + rng.gauss(0.0, noise_sd)
        )
        ans: dict[str, Any] = {
            "y": None if i < missing_count else round(yv, 5),
            "x": round(xs_raw[i], 5),
            "w": round(ws_raw[i], 5),
            "cov": round(cs_raw[i], 5),
            "open_note": f"{PII_CANARY}_{i}",
        }
        rows.append({"answers": ans, "visibility": dict(vis)})
    return build_inline_sandbox(
        title="调节效应与简单斜率验证集",
        questions=questions,
        rows=rows,
        classification=classification,
    )


# ==============================================================================
# 1. Mean-Centered Moderated Simple Slopes (25 cases)
# ==============================================================================


@pytest.mark.parametrize(
    "df_val",
    (5.0, 10.0, 18.0, 29.0, 60.0, 120.0, 500.0, 2000.0),
    ids=[f"t_crit_df_{int(d)}" for d in (5, 10, 18, 29, 60, 120, 500, 2000)],
)
def test_student_t_critical_quantile_inverts_two_tailed_p_exactly(df_val: float) -> None:
    q95 = _t_critical_two_tailed(0.05, df_val)
    assert q95 > 1.9599
    assert _t_p_two_tailed(q95, df_val) == pytest.approx(0.05, abs=1e-10)
    if df_val >= 2000.0:
        assert q95 == pytest.approx(1.9599639845, abs=2e-3)


@pytest.mark.parametrize(
    ("scenario_id", "bx", "bxw", "x_shift", "w_shift", "cov_mode", "missing_cnt", "with_cov"),
    (
        ("amplifying_positive_hc1", 0.50, 0.36, 9.0, 11.0, "hc1", 0, False),
        ("buffering_negative_hc1", 0.55, -0.34, 8.5, 9.5, "hc1", 0, False),
        ("crossover_sign_reversal", 0.02, 0.62, 7.0, 8.0, "hc1", 0, False),
        ("null_interaction_honesty", 0.42, 0.0, 6.0, 6.5, "hc1", 0, False),
        ("high_uncentered_vif_collapse", 0.48, 0.32, 22.0, 25.0, "hc1", 0, False),
        ("covariate_adjusted_hc1", 0.46, 0.35, 10.0, 12.0, "hc1", 0, True),
        ("classical_ols_se_mode", 0.48, 0.33, 8.0, 9.0, "ols", 0, True),
        ("listwise_missing_6_rows", 0.52, 0.36, 9.0, 10.0, "hc1", 6, True),
        ("extreme_signal_p_lt_0001", 0.85, 0.75, 10.0, 10.0, "hc1", 0, False),
        ("module_level_raw_dicts", 0.44, 0.30, 7.5, 8.5, "hc1", 2, True),
    ),
)
def test_compute_moderated_simple_slopes_mathematics_and_diagnostics(
    scenario_id: str,
    bx: float,
    bxw: float,
    x_shift: float,
    w_shift: float,
    cov_mode: str,
    missing_cnt: int,
    with_cov: bool,
) -> None:
    noise = 0.09 if scenario_id == "extreme_signal_p_lt_0001" else 0.20
    sb = _make_moderation_sandbox(
        n=130,
        bx=bx,
        bxw=bxw,
        x_shift=x_shift,
        w_shift=w_shift,
        noise_sd=noise,
        missing_count=missing_cnt,
        seed=20263710 + len(scenario_id),
    )
    cov_list = ["cov"] if with_cov else None
    if scenario_id == "module_level_raw_dicts":
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        data = compute_moderated_simple_slopes(
            raw_dicts,
            "y",
            "x",
            "w",
            cov_list,
            cov_type=cov_mode,
        )
    else:
        data = sb.compute_moderated_simple_slopes(
            "y",
            "x",
            "w",
            cov_list,
            cov_type=cov_mode,
        ).data

    assert data["operator"] == "compute_moderated_simple_slopes"
    assert data["n_effective"] == 130 - missing_cnt
    assert data["missing_rows_excluded"] == missing_cnt
    assert "MODERATION_MEAN_CENTERED_APPLIED" in data["diagnostics"]
    assert data["max_vif_uncentered"] > 10.0
    assert data["max_vif_centered"] < 2.5
    assert "UNCENTERED_VIF_COLLINEARITY_RESOLVED" in data["diagnostics"]

    slopes = data["simple_slopes"]
    assert len(slopes) == 3
    assert [s["level_id"] for s in slopes] == ["low_minus_1sd", "mean", "high_plus_1sd"]
    # Mean slope equals b_xc, and (-1 SD + +1 SD) / 2 equals Mean slope
    assert 0.5 * (slopes[0]["slope"] + slopes[2]["slope"]) == pytest.approx(slopes[1]["slope"], abs=2e-4)

    if scenario_id == "crossover_sign_reversal":
        assert slopes[0]["slope"] < -0.35
        assert slopes[2]["slope"] > 0.35
        assert "SIMPLE_SLOPE_SIGN_REVERSAL" in data["diagnostics"]
        assert "SIGNIFICANT_INTERACTION_DETECTED" in data["diagnostics"]
    elif scenario_id == "null_interaction_honesty":
        assert abs(data["interaction_term"]["b"]) < 0.12
        assert data["delta_r2"] < 0.03
    elif scenario_id == "extreme_signal_p_lt_0001":
        assert data["interaction_term"]["formatted_p"] == "p < 0.0001"
        assert "p < 0.0001" in data["summary"]
    elif scenario_id == "classical_ols_se_mode":
        assert data["cov_estimator"] == "OLS"
        for tier in slopes:
            assert tier["se"] == tier["ols_se"]

    _assert_mechanism_prose_hygiene(data["summary"])
    _assert_mechanism_prose_hygiene(data["non_causal_note"])


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("dup_predictor_moderator", "moderation_variables_must_be_distinct"),
        ("dup_outcome_covariate", "moderation_variables_must_be_distinct"),
        ("invalid_cov_estimator", "cov_type_must_be_hc1_or_ols"),
        ("open_text_moderator", "open_text_withheld_by_privacy_guard"),
        ("open_text_covariate", "open_text_withheld_by_privacy_guard"),
        ("tiny_sample_rows", "insufficient_rows_for_moderation"),
        ("constant_moderator_col", "zero_variance_in_moderation_variables"),
    ),
)
def test_compute_moderated_simple_slopes_fast_fail_guards(bad_case: str, expected_err: str) -> None:
    if bad_case == "tiny_sample_rows":
        sb = _make_moderation_sandbox(n=8)
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_moderated_simple_slopes("y", "x", "w")
        return
    if bad_case == "constant_moderator_col":
        sb = _make_moderation_sandbox(n=30)
        for r in sb.active_rows:
            r.answers["w"] = 3.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_moderated_simple_slopes("y", "x", "w")
        return

    sb = _make_moderation_sandbox(n=40)
    with pytest.raises(ValueError, match=expected_err):
        if bad_case == "dup_predictor_moderator":
            sb.compute_moderated_simple_slopes("y", "x", "x")
        elif bad_case == "dup_outcome_covariate":
            sb.compute_moderated_simple_slopes("y", "x", "w", ["y"])
        elif bad_case == "invalid_cov_estimator":
            sb.compute_moderated_simple_slopes("y", "x", "w", cov_type="hc99")
        elif bad_case == "open_text_moderator":
            sb.compute_moderated_simple_slopes("y", "x", "open_note")
        elif bad_case == "open_text_covariate":
            sb.compute_moderated_simple_slopes("y", "x", "w", ["open_note"])


# ==============================================================================
# 2. Multi-Subgroup Heterogeneity Forest & Omnibus Interaction (24 cases)
# ==============================================================================


def _make_subgroup_sandbox(
    *,
    group_specs: list[tuple[str, str, int, float]],
    noise_sd: float = 0.22,
    missing_count: int = 0,
    continuous_group: bool = False,
    seed: int = 20263720,
    classification: str = "actual",
) -> StatisticalSandbox:
    rng = random.Random(seed)
    grp_q: dict[str, Any] = (
        {"id": "grp", "variable": "grp", "text": "连续年龄评分", "type": "number"}
        if continuous_group
        else {
            "id": "grp",
            "variable": "grp",
            "text": "社区居住类型",
            "type": "single",
            "choices": [{"code": code, "label": lbl} for code, lbl, _, _ in group_specs if len(code) > 0],
        }
    )
    questions = [
        {"id": "y", "variable": "y", "text": "智慧助餐服务满意度", "type": "number"},
        {"id": "x", "variable": "x", "text": "热链准点履约评分", "type": "number"},
        grp_q,
        {"id": "cov", "variable": "cov", "text": "社区步行距离分档", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放建议", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    idx = 0
    for g_idx, (code, _lbl, count, true_slope) in enumerate(group_specs):
        for k in range(count):
            xv = 3.0 + rng.gauss(0.0, 1.1)
            cv = 2.5 + rng.gauss(0.0, 0.8)
            yv = 2.2 + 0.25 * g_idx + true_slope * (xv - 3.0) + 0.15 * cv + rng.gauss(0.0, noise_sd)
            g_val: Any = round(55.0 + idx * 0.45, 2) if continuous_group else code
            rows.append({
                "answers": {
                    "y": None if idx < missing_count else round(yv, 5),
                    "x": round(xv, 5),
                    "grp": g_val,
                    "cov": round(cv, 5),
                    "open_note": f"{PII_CANARY}_{idx}",
                },
                "visibility": dict(vis),
            })
            idx += 1
    return build_inline_sandbox(
        title="多亚组异质性森林验证集",
        questions=questions,
        rows=rows,
        classification=classification,
    )


@pytest.mark.parametrize(
    "scenario_id",
    (
        "two_group_homogeneous",
        "two_group_simpson_sign_reversal",
        "three_group_urban_suburban_rural",
        "four_group_with_covariate",
        "small_sample_lt_30_warning",
        "custom_threshold_20",
        "sparse_stratum_lt_5_suppressed",
        "continuous_group_median_split",
        "ols_covariance_mode",
        "module_level_raw_dicts",
    ),
)
def test_compute_subgroup_heterogeneity_mathematics_and_diagnostics(scenario_id: str) -> None:
    if scenario_id == "two_group_homogeneous":
        sb = _make_subgroup_sandbox(group_specs=[("g1", "城区街道", 45, 0.50), ("g2", "近郊社区", 45, 0.49)])
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert res["p_interaction"] >= 0.05
        assert "SUBGROUP_INTERACTION_NONSIGNIFICANT" in res["diagnostics"]
    elif scenario_id == "two_group_simpson_sign_reversal":
        sb = _make_subgroup_sandbox(group_specs=[("solo", "高龄独居", 50, -0.65), ("cohabit", "亲属共居", 50, 0.70)])
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert res["p_interaction"] < 0.001
        assert "SUBGROUP_INTERACTION_SIGNIFICANT" in res["diagnostics"]
        assert "SUBGROUP_SIGN_REVERSAL:grp" in res["diagnostics"]
        assert res["i2_pct"] > 80.0
    elif scenario_id == "three_group_urban_suburban_rural":
        sb = _make_subgroup_sandbox(
            group_specs=[("u", "核心城区", 40, 0.72), ("s", "近郊片区", 40, 0.35), ("r", "远郊乡镇", 40, 0.05)]
        )
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert len(res["subgroups"]) == 3
        assert res["df_interaction"][0] == 2
        assert res["p_interaction"] < 0.01
    elif scenario_id == "four_group_with_covariate":
        sb = _make_subgroup_sandbox(
            group_specs=[("a", "第一片区", 34, 0.60), ("b", "第二片区", 34, 0.45), ("c", "第三片区", 34, 0.20), ("d", "第四片区", 34, -0.10)],
            missing_count=4,
        )
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp", ["cov"]).data
        assert res["n_effective"] == 132
        assert res["missing_rows_excluded"] == 4
        assert len(res["subgroups"]) == 4
    elif scenario_id == "small_sample_lt_30_warning":
        sb = _make_subgroup_sandbox(group_specs=[("main", "主力城区样本", 45, 0.55), ("tiny", "高龄特困小样本", 18, 0.48)])
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert any(d.startswith("SUBGROUP_SMALL_SAMPLE_LT_30:") for d in res["diagnostics"])
        assert res["subgroups"][1]["small_sample_warning"] is True
    elif scenario_id == "custom_threshold_20":
        sb = _make_subgroup_sandbox(group_specs=[("g1", "第一组", 25, 0.50), ("g2", "第二组", 16, 0.40)])
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp", small_sample_threshold=20).data
        assert any(d.startswith("SUBGROUP_SMALL_SAMPLE_LT_20:") for d in res["diagnostics"])
        assert res["subgroups"][0]["small_sample_warning"] is False
        assert res["subgroups"][1]["small_sample_warning"] is True
    elif scenario_id == "sparse_stratum_lt_5_suppressed":
        sb = _make_subgroup_sandbox(
            group_specs=[("g1", "城区组", 38, 0.55), ("g2", "乡镇组", 36, 0.25), ("g3", "极少样本组", 3, 0.10)]
        )
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert len(res["subgroups"]) == 2
        assert len(res["suppressed_subgroups"]) == 1
        assert res["overall"]["n"] == 74
        assert any(d.startswith("SUBGROUP_TOO_SMALL_SKIPPED:") for d in res["diagnostics"])
    elif scenario_id == "continuous_group_median_split":
        sb = _make_subgroup_sandbox(
            group_specs=[("a", "低龄段", 40, 0.60), ("b", "高龄段", 40, 0.20)],
            continuous_group=True,
        )
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp").data
        assert len(res["subgroups"]) == 2
    elif scenario_id == "ols_covariance_mode":
        sb = _make_subgroup_sandbox(group_specs=[("g1", "甲组", 40, 0.55), ("g2", "乙组", 40, 0.20)])
        res = sb.compute_subgroup_heterogeneity("y", "x", "grp", cov_type="ols").data
        assert res["cov_estimator"] == "OLS"
        assert res["subgroups"][0]["se"] == res["subgroups"][0]["ols_se"]
    else:
        sb = _make_subgroup_sandbox(group_specs=[("g1", "城区", 35, 0.62), ("g2", "乡镇", 35, 0.18)])
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        res = compute_subgroup_heterogeneity(raw_dicts, "y", "x", "grp", ["cov"])
        assert len(res["subgroups"]) == 2

    _assert_mechanism_prose_hygiene(res["summary"])
    _assert_mechanism_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("dup_predictor_group", "subgroup_variables_must_be_distinct"),
        ("invalid_cov_mode", "cov_type_must_be_hc1_or_ols"),
        ("open_text_group", "open_text_withheld_by_privacy_guard"),
        ("open_text_outcome", "open_text_withheld_by_privacy_guard"),
        ("open_text_covariate", "open_text_withheld_by_privacy_guard"),
        ("only_one_valid_stratum", "need_at_least_two_valid_subgroups"),
        ("insufficient_total_rows", "insufficient_rows_for_subgroup_heterogeneity"),
    ),
)
def test_compute_subgroup_heterogeneity_fast_fail_guards(bad_case: str, expected_err: str) -> None:
    if bad_case == "only_one_valid_stratum":
        sb = _make_subgroup_sandbox(group_specs=[("g1", "唯一有效组", 35, 0.50), ("g2", "稀疏组", 2, 0.20)])
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_subgroup_heterogeneity("y", "x", "grp")
        return
    if bad_case == "insufficient_total_rows":
        sb = _make_subgroup_sandbox(group_specs=[("g1", "甲", 4, 0.5), ("g2", "乙", 4, 0.3)])
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_subgroup_heterogeneity("y", "x", "grp")
        return

    sb = _make_subgroup_sandbox(group_specs=[("g1", "甲组", 25, 0.5), ("g2", "乙组", 25, 0.3)])
    with pytest.raises(ValueError, match=expected_err):
        if bad_case == "dup_predictor_group":
            sb.compute_subgroup_heterogeneity("y", "grp", "grp")
        elif bad_case == "invalid_cov_mode":
            sb.compute_subgroup_heterogeneity("y", "x", "grp", cov_type="invalid")
        elif bad_case == "open_text_group":
            sb.compute_subgroup_heterogeneity("y", "x", "open_note")
        elif bad_case == "open_text_outcome":
            sb.compute_subgroup_heterogeneity("open_note", "x", "grp")
        elif bad_case == "open_text_covariate":
            sb.compute_subgroup_heterogeneity("y", "x", "grp", ["open_note"])


@pytest.mark.parametrize(
    "cls_mode",
    ("actual", "simulated", "repeat_determinism", "headers_check", "metrics_check", "vars_check", "prose_check"),
)
def test_subgroup_heterogeneity_snapshot_export_contract(cls_mode: str) -> None:
    sb = _make_subgroup_sandbox(
        group_specs=[("solo", "高龄独居", 36, -0.52), ("cohabit", "亲属共居", 38, 0.61)],
        classification="simulated" if cls_mode == "simulated" else "actual",
    )
    r1 = sb.compute_subgroup_heterogeneity("y", "x", "grp", ["cov"]).data
    exported = export_registered_results(sb)
    assert len(exported) == 1
    snap = exported[0]
    if cls_mode == "actual":
        assert snap["classification"] == "user_provided"
    elif cls_mode == "simulated":
        assert snap["classification"] == "simulated"
    elif cls_mode == "repeat_determinism":
        sb2 = _make_subgroup_sandbox(group_specs=[("solo", "高龄独居", 36, -0.52), ("cohabit", "亲属共居", 38, 0.61)])
        r2 = sb2.compute_subgroup_heterogeneity("y", "x", "grp", ["cov"]).data
        assert r1["result_hash"] == r2["result_hash"]
    elif cls_mode == "headers_check":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 3
    elif cls_mode == "metrics_check":
        assert len(snap["metrics"]) >= 5 and snap["method"] == "subgroup-forest"
    elif cls_mode == "vars_check":
        assert snap["variables"][:3] == ["y", "x", "grp"]
    else:
        _assert_mechanism_prose_hygiene(snap["nonCausalInterpretation"])


# ==============================================================================
# 3. Quasi-Natural Experiment DID, Parallel Trend & Placebo (25 cases)
# ==============================================================================


def _make_did_sandbox(
    *,
    periods: list[int | str] = [2022, 2023, 2024, 2025],
    n_per_arm_period: int = 22,
    true_did: float = 0.78,
    pre_trend_drift: float = 0.0,
    fake_pre_jump: float = 0.0,
    post_cutoff_idx: int = 2,
    use_string_labels: bool = False,
    missing_count: int = 0,
    seed: int = 20263730,
) -> StatisticalSandbox:
    rng = random.Random(seed)
    questions = [
        {"id": "y", "variable": "y", "text": "社区助餐月均复购频次", "type": "number"},
        {"id": "treat", "variable": "treat", "text": "试点分组", "type": "single"},
        {"id": "period", "variable": "period", "text": "调查期次", "type": "single" if use_string_labels else "number"},
        {"id": "cov", "variable": "cov", "text": "网点餐位数规模", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放备注", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    idx = 0
    for p_idx, p_val in enumerate(periods):
        is_post = 1 if p_idx >= post_cutoff_idx else 0
        for arm in (0, 1):
            last_eps = 0.0
            last_cov_off = 0.0
            for k in range(n_per_arm_period):
                if k % 2 == 0:
                    last_cov_off = rng.gauss(0.0, 0.75)
                    last_eps = rng.gauss(0.0, 0.16)
                    cov_off = last_cov_off
                    eps = last_eps
                else:
                    cov_off = -last_cov_off
                    eps = -last_eps
                cov_v = 3.0 + cov_off
                base_time = 2.5 + 0.22 * p_idx
                pre_div = (arm * pre_trend_drift * p_idx) if not is_post else (arm * pre_trend_drift * post_cutoff_idx)
                fake_shift = (arm * fake_pre_jump) if (not is_post and p_idx >= max(1, post_cutoff_idx // 2)) else 0.0
                yv = (
                    base_time
                    + 0.35 * arm
                    + pre_div
                    + fake_shift
                    + (true_did if (arm == 1 and is_post == 1) else 0.0)
                    + 0.16 * (cov_v - 3.0)
                    + eps
                )
                tr_cell: Any = ("试点组" if arm == 1 else "对照组") if use_string_labels else arm
                rows.append({
                    "answers": {
                        "y": None if idx < missing_count else round(yv, 5),
                        "treat": tr_cell,
                        "period": p_val,
                        "cov": round(cov_v, 5),
                        "open_note": f"{PII_CANARY}_{idx}",
                    },
                    "visibility": dict(vis),
                })
                idx += 1
    return build_inline_sandbox(title="准自然实验双重差分验证集", questions=questions, rows=rows)


@pytest.mark.parametrize(
    "scenario_id",
    (
        "four_period_clean_parallel_trend",
        "four_period_violated_pre_trend",
        "five_period_multi_lead_event_study",
        "four_period_placebo_jump_detected",
        "two_period_pre_post_limitation",
        "chinese_string_treat_and_period_labels",
        "explicit_post_period_cutoff",
        "custom_positive_treatment_code",
        "unadjusted_did_matches_raw_2x2",
        "null_did_honesty",
        "ols_se_estimator_mode",
        "module_level_raw_dicts_did",
    ),
)
def test_compute_did_parallel_trend_mathematics_and_diagnostics(scenario_id: str) -> None:
    if scenario_id == "four_period_clean_parallel_trend":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.82, pre_trend_drift=0.0)
        res = sb.compute_did_parallel_trend("y", "treat", "period", covariates=["cov"]).data
        assert res["did_estimate"] == pytest.approx(0.82, abs=0.12)
        assert res["pre_trend_testable"] is True
        assert res["parallel_trend_passed"] is True
        assert "PARALLEL_TREND_PRETEST_PASSED" in res["diagnostics"]
        assert "DID_NET_ASSOCIATION_SIGNIFICANT" in res["diagnostics"]
    elif scenario_id == "four_period_violated_pre_trend":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.65, pre_trend_drift=0.75)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert res["pre_trend_p"] < 0.05
        assert res["parallel_trend_passed"] is False
        assert "DID_PARALLEL_TREND_VIOLATED_P_LT_005" in res["diagnostics"]
    elif scenario_id == "five_period_multi_lead_event_study":
        sb = _make_did_sandbox(periods=[2021, 2022, 2023, 2024, 2025], post_cutoff_idx=3, true_did=0.75)
        res = sb.compute_did_parallel_trend("y", "treat", "period", post_period=2024).data
        assert len(res["pre_periods"]) == 3 and len(res["post_periods"]) == 2
        assert len(res["pre_trend_leads"]) == 2
        assert res["placebo_mode"] == "in_time_fake_cutoff"
    elif scenario_id == "four_period_placebo_jump_detected":
        sb = _make_did_sandbox(periods=[1, 2, 3, 4], true_did=0.70, fake_pre_jump=0.75)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert res["placebo_p"] < 0.05
        assert "DID_PLACEBO_TEST_FAILED_P_LT_005" in res["diagnostics"]
    elif scenario_id == "two_period_pre_post_limitation":
        sb = _make_did_sandbox(periods=[0, 1], post_cutoff_idx=1, true_did=0.68)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert res["pre_trend_testable"] is False
        assert res["pre_trend_p"] is None
        assert "DID_TWO_PERIOD_NO_PRETREND_DF" in res["diagnostics"]
        assert res["placebo_mode"] == "in_space_control_split"
    elif scenario_id == "chinese_string_treat_and_period_labels":
        sb = _make_did_sandbox(periods=["政策前", "政策后"], post_cutoff_idx=1, true_did=0.74, use_string_labels=True)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert res["did_estimate"] == pytest.approx(0.74, abs=0.14)
    elif scenario_id == "explicit_post_period_cutoff":
        sb = _make_did_sandbox(periods=[2021, 2022, 2023, 2024], post_cutoff_idx=3, true_did=0.80)
        res = sb.compute_did_parallel_trend("y", "treat", "period", post_period=2024).data
        assert res["pre_periods"] == ["2021", "2022", "2023"]
        assert res["post_periods"] == ["2024"]
    elif scenario_id == "custom_positive_treatment_code":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.72)
        for r in sb.active_rows:
            r.answers["treat"] = "PILOT_A" if r.answers["treat"] == 1 else "BASE_B"
        res = sb.compute_did_parallel_trend("y", "treat", "period", positive_treatment_code="PILOT_A").data
        assert res["did_estimate"] > 0.55
    elif scenario_id == "unadjusted_did_matches_raw_2x2":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.76)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert res["did_estimate"] == pytest.approx(res["raw_did"], abs=1e-4)
    elif scenario_id == "null_did_honesty":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.0)
        res = sb.compute_did_parallel_trend("y", "treat", "period").data
        assert abs(res["did_estimate"]) < 0.16
    elif scenario_id == "ols_se_estimator_mode":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.75)
        res = sb.compute_did_parallel_trend("y", "treat", "period", cov_type="ols").data
        assert res["cov_estimator"] == "OLS"
        assert res["se"] == res["ols_se"]
    else:
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.80, missing_count=4)
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        res = compute_did_parallel_trend(raw_dicts, "y", "treat", "period", covariates=["cov"])
        assert res["missing_rows_excluded"] == 4

    _assert_mechanism_prose_hygiene(res["summary"])
    _assert_mechanism_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("single_period_cross_section", "did_requires_at_least_two_time_periods"),
        ("non_binary_treatment_values", "did_requires_binary_treatment"),
        ("post_cutoff_leaves_empty_pre", "invalid_did_post_period_cutoff"),
        ("post_cutoff_leaves_empty_post", "invalid_did_post_period_cutoff"),
        ("empty_2x2_cell", "insufficient_cell_counts_for_did"),
        ("open_text_time_var", "open_text_withheld_by_privacy_guard"),
        ("open_text_treatment", "open_text_withheld_by_privacy_guard"),
        ("duplicate_variables", "did_variables_must_be_distinct"),
    ),
)
def test_compute_did_parallel_trend_fast_fail_guards(bad_case: str, expected_err: str) -> None:
    if bad_case == "single_period_cross_section":
        sb = _make_did_sandbox(periods=[2025], post_cutoff_idx=0, n_per_arm_period=20)
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "period")
        return
    sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], n_per_arm_period=12)
    if bad_case == "non_binary_treatment_values":
        sb.active_rows[0].answers["treat"] = 2
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "period")
    elif bad_case == "post_cutoff_leaves_empty_pre":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "period", post_period=2020)
    elif bad_case == "post_cutoff_leaves_empty_post":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "period", post_period=2030)
    elif bad_case == "empty_2x2_cell":
        for r in sb.active_rows:
            if r.answers["treat"] == 1 and r.answers["period"] in (2024, 2025):
                r.answers["treat"] = 0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "period")
    elif bad_case == "open_text_time_var":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "open_note")
    elif bad_case == "open_text_treatment":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "open_note", "period")
    elif bad_case == "duplicate_variables":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_did_parallel_trend("y", "treat", "treat")


@pytest.mark.parametrize(
    "check_key",
    ("method_slug", "deterministic_hash", "table_structure", "non_causal_prose", "variables_order"),
)
def test_did_snapshot_export_contract(check_key: str) -> None:
    sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.80)
    r1 = sb.compute_did_parallel_trend("y", "treat", "period", covariates=["cov"]).data
    reg = export_registered_results(sb)[0]
    if check_key == "method_slug":
        assert reg["method"] == "did-quasi-exp"
    elif check_key == "deterministic_hash":
        sb2 = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.80)
        r2 = sb2.compute_did_parallel_trend("y", "treat", "period", covariates=["cov"]).data
        assert r1["result_hash"] == r2["result_hash"] == reg["resultHash"]
    elif check_key == "table_structure":
        assert len(reg["headers"]) == 7 and len(reg["rows"]) == 5
    elif check_key == "non_causal_prose":
        _assert_mechanism_prose_hygiene(reg["nonCausalInterpretation"])
    else:
        assert reg["variables"] == ["y", "period", "treat", "cov"]


# ==============================================================================
# 4. Autonomous Orchestration, Empirical Suite, Milestones & Recommendations (10 cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("method_slug", "exhibit_key"),
    (
        ("moderation-slopes", "moderation_slopes"),
        ("subgroup-forest", "subgroup_forest"),
        ("did-quasi-exp", "did_quasi_exp"),
    ),
)
def test_grand_finals_empirical_suite_registers_wave37_mechanism_snapshots(
    method_slug: str,
    exhibit_key: str,
) -> None:
    rng = random.Random(20263740)
    questions = [
        {"id": "y", "variable": "y", "text": "助餐复购意愿得分", "type": "number"},
        {"id": "x", "variable": "x", "text": "热链准点体验", "type": "number"},
        {"id": "w", "variable": "w", "text": "补贴规则透明信任", "type": "number"},
        {
            "id": "grp",
            "variable": "grp",
            "text": "居住片区",
            "type": "single",
            "choices": [{"code": "u", "label": "城区街道"}, {"code": "r", "label": "乡镇社区"}],
        },
        {"id": "treat", "variable": "treat", "text": "智慧助餐试点", "type": "single"},
        {"id": "period", "variable": "period", "text": "调研年度", "type": "number"},
        {"id": "cov", "variable": "cov", "text": "步行可达距离", "type": "number"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    for p_idx, yr in enumerate((2022, 2023, 2024, 2025)):
        is_post = 1 if yr >= 2024 else 0
        for arm in (0, 1):
            for k in range(18):
                xv = 6.0 + rng.gauss(0.0, 1.0)
                wv = 5.0 + rng.gauss(0.0, 1.0)
                cv = 3.0 + rng.gauss(0.0, 0.7)
                grp_c = "u" if k % 2 == 0 else "r"
                yv = (
                    2.5
                    + (0.55 if grp_c == "u" else 0.15) * (xv - 6.0)
                    + 0.28 * (wv - 5.0)
                    + 0.34 * (xv - 6.0) * (wv - 5.0)
                    + 0.70 * (arm * is_post)
                    + 0.15 * cv
                    + rng.gauss(0.0, 0.20)
                )
                rows.append({
                    "answers": {
                        "y": round(yv, 5),
                        "x": round(xv, 5),
                        "w": round(wv, 5),
                        "grp": grp_c,
                        "treat": arm,
                        "period": yr,
                        "cov": round(cv, 5),
                    },
                    "visibility": dict(vis),
                })

    sb = build_inline_sandbox(title="全栈机制套件数据集", questions=questions, rows=rows)
    suite = run_grand_finals_empirical_suite(
        sb,
        moderation_outcome="y",
        moderation_predictor="x",
        moderation_moderator="w",
        moderation_covariates=["cov"],
        subgroup_outcome="y",
        subgroup_predictor="x",
        subgroup_var="grp",
        subgroup_covariates=["cov"],
        did_outcome="y",
        did_treatment="treat",
        did_time_var="period",
        did_covariates=["cov"],
    )
    assert len(suite["executed_snapshots"]) == 3
    ex = suite["exhibits"][exhibit_key]
    assert ex is not None and ex["method"] == method_slug
    _assert_mechanism_prose_hygiene(ex["non_causal_interpretation"])

    reg_map = {r["method"]: r for r in suite["registered_results"]}
    assert method_slug in reg_map
    assert reg_map[method_slug]["id"] == ex["snapshot_id"]
    _assert_mechanism_prose_hygiene(reg_map[method_slug]["nonCausalInterpretation"])
    assert len( SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
    assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_moderated_simple_slopes"] == "moderation-slopes"
    assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_subgroup_heterogeneity"] == "subgroup-forest"
    assert MECHANISM_SNAPSHOT_METHOD_MAP["compute_did_parallel_trend"] == "did-quasi-exp"


@pytest.mark.parametrize(
    "alert_code",
    (
        "MODERATION_HIGH_CENTERED_VIF",
        "SIMPLE_SLOPE_SIGN_REVERSAL",
        "DID_PARALLEL_TREND_VIOLATED_P_LT_005",
        "DID_PLACEBO_TEST_FAILED_P_LT_005",
    ),
)
def test_wave37_milestone_diagnostic_alerts_and_prescriptions(alert_code: str) -> None:
    assert alert_code in MILESTONE_DIAGNOSTIC_PREFIXES
    assert _is_milestone_diagnostic(alert_code) is True
    advice = _propose_milestone_action([alert_code])
    _assert_mechanism_prose_hygiene(advice)


@pytest.mark.parametrize("did_mode", ("clean_significant_did", "violated_or_null_did_isolated"))
def test_recommendations_integrate_clean_did_and_block_violated_or_null_did(did_mode: str) -> None:
    if did_mode == "clean_significant_did":
        sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.85, pre_trend_drift=0.0)
        sb.compute_did_parallel_trend("y", "treat", "period", covariates=["cov"])
        rec = synthesize_national_award_recommendations(sb, geography="浙江省杭州市", goal="社区老年助餐网点提质调研")
        assert len(rec["actionable_recommendations"]) == 1
        assert rec["actionable_recommendations"][0]["target_variable"] == "treat"
        _assert_mechanism_prose_hygiene(rec["actionable_recommendations"][0]["full_statement"])
    else:
        sb_viol = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.80, pre_trend_drift=0.85)
        sb_viol.compute_did_parallel_trend("y", "treat", "period")
        rec_viol = synthesize_national_award_recommendations(sb_viol, geography="浙江省", goal="社区养老调研")
        assert rec_viol["actionable_recommendations"] == []

        sb_null = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.0, pre_trend_drift=0.0)
        sb_null.compute_did_parallel_trend("y", "treat", "period")
        rec_null = synthesize_national_award_recommendations(sb_null, geography="浙江省", goal="社区养老调研")
        assert rec_null["actionable_recommendations"] == []
        assert len(rec_null["isolated_nonsignificant_predictors"]) == 1


def test_autonomous_research_core_executes_and_replays_wave37_mechanism_tools() -> None:
    sb = _make_did_sandbox(periods=[2022, 2023, 2024, 2025], true_did=0.80, n_per_arm_period=16)

    class _MockMechanismProvider:
        def __init__(self) -> None:
            self.step = 0

        async def agent_step(self, _cfg: Any, _key: str, messages: list[dict[str, Any]], *, tools: Any, tool_choice: str, **_: Any) -> Any:
            self.step += 1
            if self.step == 1 and tool_choice != "none":
                return SimpleNamespace(
                    reasoning="执行调节简单斜率、分亚组森林与准自然实验双重差分验证。",
                    text="",
                    tool_calls=[
                        SimpleNamespace(
                            id="tc_mod",
                            name="compute_moderated_simple_slopes",
                            arguments={"outcome": "y", "predictor": "cov", "moderator": "period"},
                        ),
                        SimpleNamespace(
                            id="tc_sub",
                            name="compute_subgroup_heterogeneity",
                            arguments={"outcome": "y", "predictor": "cov", "group_var": "treat"},
                        ),
                        SimpleNamespace(
                            id="tc_did",
                            name="compute_did_parallel_trend",
                            arguments={"outcome": "y", "treatment": "treat", "time_var": "period"},
                        ),
                    ],
                )
            if any("falsification" in str(m.get("content") or "") or "独立方法学审稿人" in str(m.get("content") or "") for m in messages):
                return SimpleNamespace(
                    reasoning="审稿核验通过。",
                    text=json.dumps({
                        "decision": "approve",
                        "audit_summary": "三大机制检验与快照哈希全部复核一致。",
                        "required_fixes": [],
                    }, ensure_ascii=False),
                    tool_calls=[],
                )
            return SimpleNamespace(
                reasoning="汇总实证证据。",
                text=json.dumps({
                    "final": {
                        "mother_insight": "社区助餐试点在平行趋势通过前提下显著提升复购频次。",
                        "summary": "已完成调节简单斜率、亚组异质性与双重差分综合检验。",
                    }
                }, ensure_ascii=False),
                tool_calls=[],
            )

    view = asyncio.run(
        execute_autonomous_research_core(
            project_id="00000000-0000-4000-8000-000000000049",
            goal="社区助餐政策效应与调节机制研究",
            geography="江苏省苏州市",
            dataset_mode="inline_dataset",
            lease_mode="full_autonomous",
            max_tool_calls=20,
            sandbox=sb,
            dataset_title="苏州社区助餐面板数据",
            provider=_MockMechanismProvider(),
        )
    )
    assert view["status"] == "completed"
    methods = {r["method"] for r in view["registeredResults"]}
    assert {"moderation-slopes", "subgroup-forest", "did-quasi-exp"}.issubset(methods)
    assert view["deliverable"]["grand_finals_exhibits"]["moderation_slopes"] is not None
    assert view["deliverable"]["grand_finals_exhibits"]["subgroup_forest"] is not None
    assert view["deliverable"]["grand_finals_exhibits"]["did_quasi_exp"] is not None


# ==============================================================================
# 5. Cross-Stack Numerical Isomorphism Bridge against Frontend TS Engine (6 cases)
# ==============================================================================


@lru_cache(maxsize=1)
def _run_cross_stack_mechanism_parity_bridge() -> dict[str, Any]:
    rng = random.Random(20263799)
    n = 128
    y_arr: list[float | None] = []
    x_arr: list[float] = []
    w_arr: list[float] = []
    cov_arr: list[float] = []
    grp_arr: list[str] = []
    treat_arr: list[int] = []
    time_arr: list[int] = []

    for i in range(n):
        yr = 2022 + (i % 4)
        is_post = 1 if yr >= 2024 else 0
        tr = 1 if (i // 4) % 2 == 1 else 0
        grp = "城区街道" if i % 3 == 0 else ("近郊片区" if i % 3 == 1 else "远郊乡镇")
        xv = round(6.5 + rng.gauss(0.0, 1.15), 5)
        wv = round(8.0 + rng.gauss(0.0, 1.05), 5)
        cv = round(3.0 + rng.gauss(0.0, 0.85), 5)
        g_slope = 0.62 if grp == "城区街道" else (0.28 if grp == "近郊片区" else -0.22)
        yv = round(
            2.4
            + g_slope * (xv - 6.5)
            + 0.31 * (wv - 8.0)
            + 0.39 * (xv - 6.5) * (wv - 8.0)
            + 0.24 * yr * 0.01
            + 0.76 * (tr * is_post)
            + 0.19 * (cv - 3.0)
            + rng.gauss(0.0, 0.21),
            5,
        )
        y_arr.append(None if i in (3, 47, 91) else yv)
        x_arr.append(xv)
        w_arr.append(wv)
        cov_arr.append(cv)
        grp_arr.append(grp)
        treat_arr.append(tr)
        time_arr.append(yr)

    raw_rows = [
        {
            "y": y_arr[i],
            "x": x_arr[i],
            "w": w_arr[i],
            "cov": cov_arr[i],
            "grp": grp_arr[i],
            "treat": treat_arr[i],
            "period": time_arr[i],
        }
        for i in range(n)
    ]

    py_out = {
        "mod_hc1": compute_moderated_simple_slopes(raw_rows, "y", "x", "w", ["cov"], cov_type="hc1"),
        "mod_ols": compute_moderated_simple_slopes(raw_rows, "y", "x", "w", ["cov"], cov_type="ols"),
        "sub_hc1": compute_subgroup_heterogeneity(raw_rows, "y", "x", "grp", ["cov"], cov_type="hc1"),
        "sub_ols": compute_subgroup_heterogeneity(raw_rows, "y", "x", "grp", ["cov"], cov_type="ols"),
        "did_hc1": compute_did_parallel_trend(raw_rows, "y", "treat", "period", covariates=["cov"], cov_type="hc1"),
        "did_ols": compute_did_parallel_trend(raw_rows, "y", "treat", "period", covariates=["cov"], cov_type="ols"),
    }

    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js required for cross-stack TS parity verification"
    ts_script = """
import fs from 'node:fs';
import {
  computeModeratedSimpleSlopes,
  computeSubgroupHeterogeneity,
  computeDidQuasiExperiment,
} from './lib/heterogeneity-moderation-did.ts';

const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = {
  mod_hc1: computeModeratedSimpleSlopes({
    outcome: payload.y, predictor: payload.x, moderator: payload.w, covariates: [payload.cov], seType: 'hc1'
  }),
  mod_ols: computeModeratedSimpleSlopes({
    outcome: payload.y, predictor: payload.x, moderator: payload.w, covariates: [payload.cov], seType: 'ols'
  }),
  sub_hc1: computeSubgroupHeterogeneity({
    outcome: payload.y, predictor: payload.x, subgroup: payload.grp, covariates: [payload.cov], seType: 'hc1'
  }),
  sub_ols: computeSubgroupHeterogeneity({
    outcome: payload.y, predictor: payload.x, subgroup: payload.grp, covariates: [payload.cov], seType: 'ols'
  }),
  did_hc1: computeDidQuasiExperiment({
    outcome: payload.y, treatment: payload.treat, time: payload.period, covariates: [payload.cov], seType: 'hc1'
  }),
  did_ols: computeDidQuasiExperiment({
    outcome: payload.y, treatment: payload.treat, time: payload.period, covariates: [payload.cov], seType: 'ols'
  }),
};
process.stdout.write(JSON.stringify(out));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", ts_script],
        cwd=str(FRONTEND_DIR),
        input=json.dumps({
            "y": y_arr,
            "x": x_arr,
            "w": w_arr,
            "cov": cov_arr,
            "grp": grp_arr,
            "treat": treat_arr,
            "period": time_arr,
        }),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return {"py": py_out, "ts": json.loads(proc.stdout)}


@pytest.mark.parametrize(
    "parity_case",
    ("mod_hc1", "mod_ols", "sub_hc1", "sub_ols", "did_hc1", "did_ols"),
)
def test_wave37_python_and_typescript_mechanism_engines_numerical_parity(parity_case: str) -> None:
    bridge = _run_cross_stack_mechanism_parity_bridge()
    py_res = bridge["py"][parity_case]
    ts_res = bridge["ts"][parity_case]

    if parity_case.startswith("mod_"):
        assert py_res["n_effective"] == ts_res["n"] == 125
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"] == 3
        assert py_res["max_vif_uncentered"] == pytest.approx(ts_res["vifBeforeCentering"]["maxVif"], abs=1e-2)
        assert py_res["max_vif_centered"] == pytest.approx(ts_res["vifAfterCentering"]["maxVif"], abs=1e-2)
        assert py_res["delta_r2"] == pytest.approx(ts_res["deltaRSquared"], abs=2e-4)
        assert py_res["f_change"] == pytest.approx(ts_res["fDeltaRSquared"], abs=2e-3)
        assert py_res["interaction_term"]["b"] == pytest.approx(ts_res["interactionTerm"]["estimate"], abs=2e-4)
        assert py_res["interaction_term"]["se"] == pytest.approx(ts_res["interactionTerm"]["se"], abs=2e-4)
        for idx in range(3):
            assert py_res["simple_slopes"][idx]["slope"] == pytest.approx(ts_res["simpleSlopes"][idx]["slope"], abs=2e-4)
            assert py_res["simple_slopes"][idx]["se"] == pytest.approx(ts_res["simpleSlopes"][idx]["se"], abs=2e-4)
            assert py_res["simple_slopes"][idx]["ci_lower"] == pytest.approx(ts_res["simpleSlopes"][idx]["ciLower"], abs=2e-4)
            assert py_res["simple_slopes"][idx]["ci_upper"] == pytest.approx(ts_res["simpleSlopes"][idx]["ciUpper"], abs=2e-4)
    elif parity_case.startswith("sub_"):
        assert py_res["n_effective"] == ts_res["n"] == 125
        assert py_res["overall"]["beta"] == pytest.approx(ts_res["overall"]["beta"], abs=2e-4)
        assert py_res["overall"]["se"] == pytest.approx(ts_res["overall"]["se"], abs=2e-4)
        assert py_res["f_interaction"] == pytest.approx(ts_res["fInteraction"], abs=2e-3)
        assert py_res["p_interaction"] == pytest.approx(ts_res["pInteraction"], abs=2e-5)
        assert py_res["cochran_q"] == pytest.approx(ts_res["cochranQ"], abs=5e-3)
        assert py_res["i2_pct"] == pytest.approx(ts_res["iSquaredPct"], abs=5e-2)
        ts_by_grp = {g["group"]: g for g in ts_res["subgroups"]}
        for py_g in py_res["subgroups"]:
            tg = ts_by_grp[py_g["group"]]
            assert py_g["n"] == tg["n"]
            assert py_g["beta"] == pytest.approx(tg["beta"], abs=2e-4)
            assert py_g["se"] == pytest.approx(tg["se"], abs=2e-4)
            assert py_g["ci_lower"] == pytest.approx(tg["ciLower"], abs=2e-4)
            assert py_g["ci_upper"] == pytest.approx(tg["ciUpper"], abs=2e-4)
    else:
        assert py_res["n_effective"] == ts_res["n"] == 125
        assert py_res["raw_did"] == pytest.approx(ts_res["cellMeans"]["rawDid"], abs=2e-4)
        assert py_res["did_estimate"] == pytest.approx(ts_res["deltaDid"], abs=2e-4)
        assert py_res["se"] == pytest.approx(ts_res["seRobust"], abs=2e-4)
        assert py_res["ci_lower"] == pytest.approx(ts_res["ciLower"], abs=2e-4)
        assert py_res["ci_upper"] == pytest.approx(ts_res["ciUpper"], abs=2e-4)
        assert py_res["pre_trend_f"] == pytest.approx(ts_res["parallelTrend"]["fStat"], abs=2e-3)
        assert py_res["pre_trend_p"] == pytest.approx(ts_res["parallelTrend"]["pPre"], abs=2e-5)
        assert py_res["placebo_estimate"] == pytest.approx(ts_res["placebo"]["estimate"], abs=2e-4)
        assert py_res["placebo_p"] == pytest.approx(ts_res["placebo"]["pValue"], abs=2e-5)
