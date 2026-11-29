"""CI-BE-77: Permanent guardrail for Wave 45 Grand-Finals Honest Policy Tree Uplift & Conjoint WTP engines.

Covers:
1. Method #23 (`compute_honest_policy_tree_uplift`, slug `'honest-uplift-qini'`):
   - Athey & Imbens (2016) deterministic stratified honest sample-splitting (`S_tr` for greedy tree splits
     maximizing leaf heterogeneity gain subject to per-arm minimum sample guards on both `S_tr` and `S_est`,
     `S_est` strictly reserved for leaf CATE estimation, Welch's t SE, Satterthwaite df, and 95% CI),
     exact zero outcome leakage from `S_est` into tree topology, piecewise-linear Qini curve (`Q(0)=0`,
     `Q(1)=ATE_est`), trapezoidal `AUUC`, `top30_lift`, marginal cost threshold `c` optimal targeting rule
     `pi*(x) = I(tau_est(x) > c)`, and diagnostic guards (`UPLIFT_QINI_AUUC_NONPOSITIVE`,
     `UPLIFT_NO_LEAF_EXCEEDS_COST`, `UPLIFT_SINGLE_ROOT_NO_SPLIT`).
2. Method #24 (`compute_conjoint_part_worth_and_wtp`, slug `'conjoint-wtp'`):
   - Orthogonal conjoint sum-to-zero effect coding (`sum_l beta_{a,l} == 0`), mean-centered continuous price
     OLS (`HC1` & `OLS`), attribute utility ranges & `RI%` summing strictly to `100.0%` (including price
     range `|beta_price| * (P_max - P_min)`), analytical multivariate Delta-method `se_wtp` verified against
     central finite-difference numerical Jacobians, positive/zero price-slope circuit-breaker
     (`CONJOINT_PRICE_SLOPE_NONNEGATIVE`, `wtp_valid == False`, `wtp is None`), low-fit diagnostic
     (`CONJOINT_LOW_EXPLANATORY_FIT`), and Multinomial Logit (MNL) market share simulation.
3. 8-tier `summarize_grand_finals_exhibits` (`12 / 14 / 16 / 18 / 20 / 22 / 24 / 26` keys) backward
   compatibility (preserving base `'conjoint_wtp'` alongside `'conjoint_partworth_wtp'` and
   `'honest_uplift_qini'`), `tool_registry() == 21` invariance, milestone pause/replay, zero respondent
   open-text exfiltration, and strict academic prose / outbound de-tech hygiene.
4. Live Node `--experimental-strip-types` subprocess (via `stdin`) 9-decimal (`<= 1e-9`) cross-stack parity
   against `apps/frontend/lib/uplift-qini-and-conjoint-wtp-weaver.ts`.
5. Pure-vector zero-overlap SVG round-trip verification with `#25` `plot_honest_uplift_qini_policy_curve`
   and `#26` `plot_conjoint_partworth_wtp_market_share`.
"""

from __future__ import annotations

import asyncio
import json
import math
from pathlib import Path
import re
import subprocess
from types import SimpleNamespace
from typing import Any

import pytest

from application.services.autonomous_research import (
    FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
    FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    RDD_EBAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP,
    _build_specialty_non_causal_interpretation,
    _is_milestone_diagnostic,
    _propose_milestone_action,
    build_inline_sandbox,
    build_planted_trap_benchmark,
    execute_autonomous_research_core,
    export_registered_results,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
)
from multi_agent.plot_sandbox import (
    build_snapshot_plot_script,
    execute_sandbox_plot,
    plot_conjoint_partworth_wtp_market_share,
    plot_honest_uplift_qini_policy_curve,
)
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    _compute_conjoint_partworth_from_arrays,
    _compute_honest_uplift_from_arrays,
    _w45_fit_linear_ols,
    _w45_t_critical,
    _w45_t_two_sided,
    compute_conjoint_part_worth_and_wtp,
    compute_honest_policy_tree_uplift,
    run_conjoint_part_worth_and_wtp,
    run_honest_policy_tree_uplift,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
FRONTEND_ROOT = REPO_ROOT / "apps" / "frontend"
WEAVER_TS_REL = "./lib/uplift-qini-and-conjoint-wtp-weaver.ts"

FORBIDDEN_BRACKETS_RE = re.compile(r"[【】「」『』{}]")
RAW_MARKDOWN_BOLD_RE = re.compile(r"\*\*")
HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
ZERO_P_RE = re.compile(r"\bp\s*=\s*0\.0+(?!\d)")
QA_LITERAL_RE = re.compile(r"\bQ/A\b", re.IGNORECASE)
UNSPACED_STAT_RE = re.compile(
    r"(?:Student'st|Welch'st|Cohen'sd|Cohen'sκ|Cramér'sV|Cronbach'sα|Moran'sI)"
)
BANNED_TECH_RE = re.compile(
    r"(?:\bReAct\b|\bDAG\b|\bBento\b|\bBYOK\b|\bPrompt\b|Track\s*[12]|算子|沙盒|大模型|提示词|兜底)",
    re.IGNORECASE,
)
CAUSAL_OVERREACH_RE = re.compile(r"(?:证实了因果|构成了因果证明|直接导致了|决定了结果)")
SVG_STYLE_TAG_RE = re.compile(r"<style[^>]*>.*?</style>", re.DOTALL | re.IGNORECASE)


def _assert_wave45_prose_hygiene(text: str) -> None:
    assert isinstance(text, str) and len(text.strip()) >= 4
    assert FORBIDDEN_BRACKETS_RE.search(text) is None, f"Forbidden bracket in: {text}"
    assert RAW_MARKDOWN_BOLD_RE.search(text) is None, f"Raw markdown bold in: {text}"
    assert HEX_COLOR_RE.search(text) is None, f"Raw hex color in: {text}"
    assert ZERO_P_RE.search(text) is None, f"Zero p-value format in: {text}"
    assert QA_LITERAL_RE.search(text) is None, f"Literal Q/A in: {text}"
    assert UNSPACED_STAT_RE.search(text) is None, f"Unspaced stat symbol in: {text}"
    assert BANNED_TECH_RE.search(text) is None, f"Banned engineering jargon in: {text}"
    assert CAUSAL_OVERREACH_RE.search(text) is None, f"Causal overreach in: {text}"


def _run_node_weaver(js_body: str, payload: dict[str, Any]) -> Any:
    script = (
        "import fs from 'node:fs';\n"
        f"import * as weaver from '{WEAVER_TS_REL}';\n"
        "const payload = JSON.parse(fs.readFileSync(0, 'utf8'));\n"
        f"{js_body}\n"
    )
    proc = subprocess.run(
        ["node", "--experimental-strip-types", "--input-type=module", "-e", script],
        cwd=str(FRONTEND_ROOT),
        input=json.dumps(payload, ensure_ascii=False),
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=30,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"Node weaver failed ({proc.returncode}): {proc.stderr}")
    return json.loads(proc.stdout)


def _make_uplift_rows(
    n: int = 160,
    *,
    heterogeneous: bool = True,
    reverse_est_tau: bool = False,
    constant_tau: float = 0.45,
    noise_scale: float = 0.18,
    string_treatment: bool = False,
    missing_count: int = 0,
) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    tr_idx = 0
    ct_idx = 0
    for i in range(n):
        w_bin = 1 if (i % 2 == 1) else 0
        if w_bin == 1:
            is_est = (tr_idx % 2) == 1
            tr_idx += 1
        else:
            is_est = (ct_idx % 2) == 1
            ct_idx += 1

        age_score = round(18.0 + 42.0 * ((i * 17 + 5) % n) / float(max(1, n - 1)), 3)
        freq_score = round(1.0 + 9.0 * ((i * 29 + 11) % n) / float(max(1, n - 1)), 3)
        tenure_months = round(3.0 + 33.0 * ((i * 13 + 7) % n) / float(max(1, n - 1)), 3)

        if heterogeneous:
            if age_score <= 34.0 and freq_score > 4.5:
                true_tau = 1.65
            elif age_score <= 34.0:
                true_tau = 0.85
            elif freq_score > 6.0:
                true_tau = 0.35
            else:
                true_tau = -0.25
            if reverse_est_tau and is_est:
                true_tau = -true_tau
        else:
            true_tau = constant_tau

        base_y = 3.20 + 0.025 * age_score + 0.11 * freq_score - 0.01 * tenure_months
        eps = noise_scale * math.sin(0.73 * (i + 1)) + 0.5 * noise_scale * math.cos(1.31 * (i + 2))
        y_val: float | None = round(base_y + w_bin * true_tau + eps, 5)
        w_out: Any = ("补贴触达组" if w_bin == 1 else "常规对照组") if string_treatment else w_bin
        f1_out: float | None = age_score
        if i < missing_count:
            if i % 3 == 0:
                y_val = None
            elif i % 3 == 1:
                w_out = None
            else:
                f1_out = None

        rows.append({
            "respondent_id": i + 1,
            "w_treat": w_out,
            "y_repurchase": y_val,
            "age_score": f1_out,
            "freq_score": freq_score,
            "tenure_months": tenure_months,
        })
    return rows


def _make_uplift_sandbox(n: int = 160, **kwargs: Any) -> StatisticalSandbox:
    str_tr = bool(kwargs.get("string_treatment", False))
    rows = _make_uplift_rows(n=n, **kwargs)
    questions = [
        {"id": "respondent_id", "variable": "respondent_id", "text": "受访编号", "type": "number"},
        {
            "id": "w_treat",
            "variable": "w_treat",
            "text": "定向权益干预分组",
            "type": "single" if str_tr else "number",
        },
        {"id": "y_repurchase", "variable": "y_repurchase", "text": "月度复购频次增量", "type": "number"},
        {"id": "age_score", "variable": "age_score", "text": "年龄分层指数", "type": "number"},
        {"id": "freq_score", "variable": "freq_score", "text": "历史活跃消费分", "type": "number"},
        {"id": "tenure_months", "variable": "tenure_months", "text": "入驻时长月数", "type": "number"},
    ]
    vis_all = {q["id"]: True for q in questions}
    return build_inline_sandbox(
        title="诚实样本分割增益树测试样本",
        questions=questions,
        rows=[{"answers": r, "visibility": dict(vis_all)} for r in rows],
        classification="actual",
    )


def _make_conjoint_rows(
    n_reps: int = 4,
    *,
    price_slope_true: float = -0.08,
    noise_scale: float = 0.08,
    missing_count: int = 0,
) -> list[dict[str, Any]]:
    speed_levels = ["次日标准达", "同城半日达", "即时30分钟达"]
    speed_pw = {"次日标准达": -0.70, "同城半日达": 0.15, "即时30分钟达": 0.55}

    trace_levels = ["抽检合格", "扫码溯源", "全额承保"]
    trace_pw = {"抽检合格": -0.45, "扫码溯源": 0.10, "全额承保": 0.35}

    support_levels = ["自助客服", "专属顾问"]
    support_pw = {"自助客服": -0.25, "专属顾问": 0.25}

    prices = [20.0, 30.0, 40.0, 50.0]
    p_mean = 35.0

    rows: list[dict[str, Any]] = []
    idx = 0
    for rep in range(n_reps):
        for s_lv in speed_levels:
            for t_lv in trace_levels:
                for p_idx, p_val in enumerate(prices):
                    sup_lv = support_levels[(idx + rep + p_idx) % 2]
                    eps = noise_scale * math.sin(0.61 * (idx + 1)) + 0.4 * noise_scale * math.cos(1.17 * (idx + 3))
                    y_val: float | None = round(
                        6.00
                        + speed_pw[s_lv]
                        + trace_pw[t_lv]
                        + support_pw[sup_lv]
                        + price_slope_true * (p_val - p_mean)
                        + eps,
                        6,
                    )
                    pr_out: float | None = p_val
                    s_out: str | None = s_lv
                    if idx < missing_count:
                        if idx % 3 == 0:
                            y_val = None
                        elif idx % 3 == 1:
                            pr_out = None
                        else:
                            s_out = None
                    rows.append({
                        "card_id": idx + 1,
                        "delivery_speed": s_out,
                        "quality_trace": t_lv,
                        "service_support": sup_lv,
                        "price_yuan": pr_out,
                        "pref_score": y_val,
                    })
                    idx += 1
    return rows


def _make_conjoint_sandbox(n_reps: int = 4, **kwargs: Any) -> StatisticalSandbox:
    rows = _make_conjoint_rows(n_reps=n_reps, **kwargs)
    questions = [
        {"id": "card_id", "variable": "card_id", "text": "轮廓卡编号", "type": "number"},
        {"id": "delivery_speed", "variable": "delivery_speed", "text": "履约配送时效", "type": "single"},
        {"id": "quality_trace", "variable": "quality_trace", "text": "品质溯源保障", "type": "single"},
        {"id": "service_support", "variable": "service_support", "text": "售后服务模式", "type": "single"},
        {"id": "price_yuan", "variable": "price_yuan", "text": "套餐单价", "type": "number"},
        {"id": "pref_score", "variable": "pref_score", "text": "受访者综合偏好评分", "type": "number"},
    ]
    vis_all = {q["id"]: True for q in questions}
    return build_inline_sandbox(
        title="正交联合分析支付意愿测试样本",
        questions=questions,
        rows=[{"answers": r, "visibility": dict(vis_all)} for r in rows],
        classification="actual",
    )


# ============================================================================
# Section A (~58 cases): Method #23 Honest Policy Tree Uplift & Qini Curve
# ============================================================================


@pytest.mark.parametrize("split_ratio", [0.35, 0.50, 0.65])
def test_honest_uplift_stratified_split_conservation_and_determinism(split_ratio: float) -> None:
    rows = _make_uplift_rows(160, heterogeneous=True)
    res1 = compute_honest_policy_tree_uplift(
        rows,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        split_ratio=split_ratio,
        cost_threshold=0.20,
    )
    res2 = run_honest_policy_tree_uplift(
        rows,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        split_ratio=split_ratio,
        cost_threshold=0.20,
    )
    assert res1["n_valid"] == 160
    assert res1["n_train"] + res1["n_est"] == 160
    assert sum(lf["n_train_total"] for lf in res1["leaves"]) == res1["n_train"]
    assert sum(lf["n_est_total"] for lf in res1["leaves"]) == res1["n_est"]
    assert sum(lf["pop_share_est"] for lf in res1["leaves"]) == pytest.approx(1.0, abs=1e-12)
    assert res1["auuc"] == pytest.approx(res2["auuc"], abs=1e-15)
    assert res1["result_hash"] == res2["result_hash"]


def test_honest_uplift_strict_zero_outcome_leakage_from_estimation_sample() -> None:
    """Perturbing Y strictly on S_est rows must leave tree split conditions and S_tr scores 100% invariant."""
    rows_base = _make_uplift_rows(160, heterogeneous=True)
    rows_perturbed = [dict(r) for r in rows_base]
    tr_seen = 0
    ct_seen = 0
    for r in rows_perturbed:
        if r["w_treat"] == 1:
            if tr_seen % 2 == 1:
                r["y_repurchase"] = float(r["y_repurchase"]) * -3.5 + 42.0
            tr_seen += 1
        else:
            if ct_seen % 2 == 1:
                r["y_repurchase"] = float(r["y_repurchase"]) * 4.2 - 19.0
            ct_seen += 1

    res_a = compute_honest_policy_tree_uplift(
        rows_base, "y_repurchase", "w_treat", ["age_score", "freq_score", "tenure_months"]
    )
    res_b = compute_honest_policy_tree_uplift(
        rows_perturbed, "y_repurchase", "w_treat", ["age_score", "freq_score", "tenure_months"]
    )
    assert res_a["leaf_count"] == res_b["leaf_count"] >= 3
    for la, lb in zip(res_a["leaves"], res_b["leaves"]):
        assert la["rule_label"] == lb["rule_label"]
        assert la["n_train_total"] == lb["n_train_total"]
        assert la["n_est_total"] == lb["n_est_total"]
        assert la["tau_train"] == pytest.approx(lb["tau_train"], abs=1e-12)
    assert abs(res_a["overall_ate_est"] - res_b["overall_ate_est"]) > 1.0


@pytest.mark.parametrize("max_leaves", [2, 3, 4])
def test_honest_uplift_respects_max_leaves_and_min_per_arm_bounds(max_leaves: int) -> None:
    sb = _make_uplift_sandbox(160, heterogeneous=True)
    res = sb.compute_honest_policy_tree_uplift(
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        max_leaves=max_leaves,
        min_leaf_per_arm=5,
    ).data
    assert 2 <= res["leaf_count"] <= max_leaves
    for lf in res["leaves"]:
        assert lf["n_train_treated"] >= 5 and lf["n_train_control"] >= 5
        assert lf["n_est_treated"] >= 5 and lf["n_est_control"] >= 5


def test_honest_uplift_leaves_sorted_descending_by_train_tau_not_est_tau() -> None:
    rows = _make_uplift_rows(160, heterogeneous=True, reverse_est_tau=True)
    res = compute_honest_policy_tree_uplift(
        rows, "y_repurchase", "w_treat", ["age_score", "freq_score"]
    )
    train_taus = [lf["tau_train"] for lf in res["leaves"]]
    for i in range(len(train_taus) - 1):
        assert train_taus[i] >= train_taus[i + 1] - 1e-12
    assert res["auuc"] < 0.0
    assert "UPLIFT_QINI_AUUC_NONPOSITIVE" in res["warning_codes"]
    assert "UPLIFT_QINI_AUUC_NONPOSITIVE" in res["diagnostics"]


@pytest.mark.parametrize("alpha", [0.01, 0.05, 0.10])
def test_honest_uplift_leaf_welch_se_satterthwaite_df_and_ci_identities(alpha: float) -> None:
    sb = _make_uplift_sandbox(160, heterogeneous=True)
    res = sb.compute_honest_policy_tree_uplift(
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        alpha=alpha,
    ).data
    for lf in res["leaves"]:
        tau = lf["tau_est"]
        se = lf["se_welch"]
        df = lf["df_satterthwaite"]
        assert tau == pytest.approx(lf["mean_treated_est"] - lf["mean_control_est"], abs=1e-12)
        assert se > 0.0 and df >= 1.0
        assert lf["t_stat"] == pytest.approx(tau / se, abs=1e-11)
        expected_p = _w45_t_two_sided(abs(lf["t_stat"]), df)
        crit = _w45_t_critical(alpha, df)
        assert lf["p_value"] == pytest.approx(expected_p, abs=1e-11)
        assert lf["ci_lower"] == pytest.approx(tau - crit * se, abs=1e-11)
        assert lf["ci_upper"] == pytest.approx(tau + crit * se, abs=1e-11)
        assert lf["significant"] is (lf["p_value"] < alpha)


def test_honest_uplift_qini_curve_endpoints_monotonicity_and_weighted_ate_closure() -> None:
    res = compute_honest_policy_tree_uplift(
        _make_uplift_rows(180, heterogeneous=True),
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
    )
    curve = res["qini_curve"]
    assert len(curve) >= 11
    assert curve[0]["targeted_fraction"] == pytest.approx(0.0, abs=1e-12)
    assert curve[0]["cumulative_gain"] == pytest.approx(0.0, abs=1e-12)
    assert curve[0]["random_baseline"] == pytest.approx(0.0, abs=1e-12)
    assert curve[-1]["targeted_fraction"] == pytest.approx(1.0, abs=1e-12)
    weighted_ate = sum(lf["pop_share_est"] * lf["tau_est"] for lf in res["leaves"])
    assert curve[-1]["cumulative_gain"] == pytest.approx(weighted_ate, abs=1e-12)
    assert curve[-1]["random_baseline"] == pytest.approx(weighted_ate, abs=1e-12)
    assert curve[-1]["net_over_random"] == pytest.approx(0.0, abs=1e-12)
    for idx in range(len(curve) - 1):
        assert curve[idx + 1]["targeted_fraction"] > curve[idx]["targeted_fraction"]


def test_honest_uplift_homogeneous_noiseless_treatment_effect_has_zero_auuc() -> None:
    """When Y(1) - Y(0) = c identically for all units, Qini curve coincides with random line => AUUC == 0."""
    rows = []
    for i in range(80):
        w = i % 2
        x1 = float((i * 7) % 25)
        x2 = float((i * 11) % 19)
        y = 2.0 + 0.5 * w + (0.001 if (i % 4 == 0 and w == 1 and i < 4) else 0.0)
        rows.append({"w": w, "y": 2.0 + 0.5 * w, "x1": x1, "x2": x2 + 0.01 * i})
    res = compute_honest_policy_tree_uplift(rows, "y", "w", ["x1", "x2"])
    assert res["leaf_count"] == 1
    assert res["auuc"] == pytest.approx(0.0, abs=1e-12)
    assert "UPLIFT_SINGLE_ROOT_NO_SPLIT" in res["warning_codes"]
    assert "UPLIFT_QINI_AUUC_NONPOSITIVE" in res["warning_codes"]


def test_honest_uplift_positive_heterogeneity_yields_positive_auuc_and_top30_lift_gt_1() -> None:
    res = compute_honest_policy_tree_uplift(
        _make_uplift_rows(180, heterogeneous=True),
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        cost_threshold=0.25,
    )
    assert res["auuc"] > 0.12
    assert res["top30_lift"] > 1.25
    assert "UPLIFT_HONEST_SPLIT_VERIFIED" in res["diagnostics"]
    assert "UPLIFT_QINI_TARGETING_PASSED" in res["diagnostics"]
    assert res["warning_codes"] == []


@pytest.mark.parametrize(
    "cost_threshold,expect_zero_target",
    [
        (-0.50, False),
        (0.00, False),
        (0.50, False),
        (1.10, False),
        (8.00, True),
    ],
)
def test_honest_uplift_optimal_policy_threshold_monotonicity_and_gain_over_treat_all(
    cost_threshold: float,
    expect_zero_target: bool,
) -> None:
    rows = _make_uplift_rows(160, heterogeneous=True)
    res = compute_honest_policy_tree_uplift(
        rows,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        cost_threshold=cost_threshold,
    )
    for lf in res["leaves"]:
        assert lf["recommend_target"] is (lf["tau_est"] > cost_threshold)
        assert lf["net_gain_after_cost"] == pytest.approx(lf["tau_est"] - cost_threshold, abs=1e-12)
    assert res["policy_gain_over_treat_all"] >= -1e-12
    if expect_zero_target:
        assert res["targeted_leaf_count"] == 0
        assert res["targeted_pop_share"] == pytest.approx(0.0, abs=1e-12)
        assert res["policy_net_value"] == pytest.approx(0.0, abs=1e-12)
        assert "UPLIFT_NO_LEAF_EXCEEDS_COST" in res["warning_codes"]
    else:
        assert res["targeted_leaf_count"] >= 1
        assert 0.0 < res["targeted_pop_share"] <= 1.0


def test_honest_uplift_marginal_cost_alias_matches_cost_threshold() -> None:
    rows = _make_uplift_rows(120, heterogeneous=True)
    r1 = compute_honest_policy_tree_uplift(
        rows, "y_repurchase", "w_treat", ["age_score", "freq_score"], cost_threshold=0.35
    )
    r2 = compute_honest_policy_tree_uplift(
        rows, "y_repurchase", "w_treat", ["age_score", "freq_score"], marginal_cost=0.35
    )
    assert r1["policy_net_value"] == pytest.approx(r2["policy_net_value"], abs=1e-14)
    assert r1["targeted_pop_share"] == pytest.approx(r2["targeted_pop_share"], abs=1e-14)


def test_honest_uplift_root_min_arm_fallback_from_high_threshold_to_2_on_small_sample() -> None:
    rows = _make_uplift_rows(28, heterogeneous=True)
    res = compute_honest_policy_tree_uplift(
        rows,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        min_leaf_per_arm=6,
    )
    assert res["min_leaf_per_arm_used"] == 2
    assert res["leaf_count"] >= 2


@pytest.mark.parametrize(
    "code_pair,pos_code",
    [
        ((0, 1), None),
        ((-1, 1), None),
        ((10, 20), 20),
        (("常规对照组", "补贴触达组"), "补贴触达组"),
        (("A_ctrl", "B_treat"), None),
    ],
)
def test_honest_uplift_binary_treatment_encodings_produce_identical_estimates(
    code_pair: tuple[Any, Any],
    pos_code: Any,
) -> None:
    base_rows = _make_uplift_rows(120, heterogeneous=True)
    recoded = []
    for r in base_rows:
        rc = dict(r)
        rc["w_treat"] = code_pair[1] if r["w_treat"] == 1 else code_pair[0]
        recoded.append(rc)
    r_base = compute_honest_policy_tree_uplift(
        base_rows, "y_repurchase", "w_treat", ["age_score", "freq_score"]
    )
    r_code = compute_honest_policy_tree_uplift(
        recoded,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        positive_treatment_code=pos_code,
    )
    assert r_base["auuc"] == pytest.approx(r_code["auuc"], abs=1e-12)
    assert r_base["overall_ate_est"] == pytest.approx(r_code["overall_ate_est"], abs=1e-12)


def test_honest_uplift_listwise_missing_deletion_without_imputation() -> None:
    sb = _make_uplift_sandbox(140, heterogeneous=True, missing_count=12)
    res = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"]
    ).data
    assert res["n_total"] == 140
    assert res["n_valid"] == 128
    assert res["excluded_missing_count"] == 12
    assert res["missing_rows_excluded"] == 12


def test_honest_uplift_direct_arrays_mode_matches_sandbox_mode_to_12_decimals() -> None:
    sb = _make_uplift_sandbox(120, heterogeneous=True)
    res_sb = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"], cost_threshold=0.20
    ).data
    res_arr = compute_honest_policy_tree_uplift(
        treatment_vec=[r.answers["w_treat"] for r in sb.active_rows],
        outcome_vec=[r.answers["y_repurchase"] for r in sb.active_rows],
        feature_matrix=[
            [r.answers["age_score"] for r in sb.active_rows],
            [r.answers["freq_score"] for r in sb.active_rows],
        ],
        feature_labels=["年龄分层指数", "历史活跃消费分"],
        cost_threshold=0.20,
    )
    assert res_sb["auuc"] == pytest.approx(res_arr["auuc"], abs=1e-12)
    assert res_sb["top30_lift"] == pytest.approx(res_arr["top30_lift"], abs=1e-12)
    assert res_sb["policy_net_value"] == pytest.approx(res_arr["policy_net_value"], abs=1e-12)


@pytest.mark.parametrize(
    "bad_call,err_match",
    [
        (lambda: compute_honest_policy_tree_uplift(_make_uplift_rows(20), "y_repurchase", "w_treat", ["age_score"]), "24"),
        (lambda: compute_honest_policy_tree_uplift(_make_uplift_rows(60), "y_repurchase", "w_treat", []), "honest_uplift_requires"),
        (lambda: compute_honest_policy_tree_uplift(_make_uplift_rows(60), "y_repurchase", "y_repurchase", ["age_score"]), "distinct"),
        (lambda: compute_honest_policy_tree_uplift(_make_uplift_rows(60), "y_repurchase", "w_treat", ["age_score"], alpha=0.6), "invalid_alpha"),
        (lambda: compute_honest_policy_tree_uplift(_make_uplift_rows(60), "y_repurchase", "w_treat", ["age_score"], alpha=0.0), "invalid_alpha"),
        (
            lambda: compute_honest_policy_tree_uplift(
                [{"w": i % 3, "y": float(i), "x": float(i)} for i in range(45)],
                "y",
                "w",
                ["x"],
            ),
            "binary",
        ),
        (
            lambda: compute_honest_policy_tree_uplift(
                [{"w": 1 if i < 4 else 0, "y": float(i), "x": float(i)} for i in range(40)],
                "y",
                "w",
                ["x"],
            ),
            "8_per_arm",
        ),
        (
            lambda: compute_honest_policy_tree_uplift(
                [{"w": i % 2, "y": 5.0, "x": float(i)} for i in range(40)],
                "y",
                "w",
                ["x"],
            ),
            "zero_variance",
        ),
    ],
)
def test_honest_uplift_input_validation_and_degenerate_refusals(
    bad_call: Any,
    err_match: str,
) -> None:
    with pytest.raises(ValueError, match=err_match):
        bad_call()


@pytest.mark.parametrize("text_slot", ["outcome", "treatment", "feature"])
def test_honest_uplift_blocks_open_text_variables_by_privacy_guard(text_slot: str) -> None:
    rows = _make_uplift_rows(50)
    for idx, r in enumerate(rows):
        r["open_comment"] = f"受访者私密原话_{idx}"
    qs = [
        {"id": "w_treat", "variable": "w_treat", "text": "分组", "type": "number"},
        {"id": "y_repurchase", "variable": "y_repurchase", "text": "复购", "type": "number"},
        {"id": "age_score", "variable": "age_score", "text": "年龄", "type": "number"},
        {"id": "open_comment", "variable": "open_comment", "text": "开放题反馈", "type": "text"},
    ]
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=[{"answers": r, "visibility": {k: True for k in r}} for r in rows],
        dataset_ref="uplift-privacy",
        dataset_sha256="uplift-privacy",
    )
    out_v = "open_comment" if text_slot == "outcome" else "y_repurchase"
    tr_v = "open_comment" if text_slot == "treatment" else "w_treat"
    f_v = ["open_comment"] if text_slot == "feature" else ["age_score"]
    with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
        sb.compute_honest_policy_tree_uplift(out_v, tr_v, f_v)


def test_honest_uplift_20_feature_high_dimensional_grid_search() -> None:
    rows = []
    for i in range(96):
        w = i % 2
        feats = {f"f_{k}": round(math.sin(0.3 * (i + 1) * (k + 1)) + 0.05 * i, 4) for k in range(20)}
        tau = 1.4 if feats["f_0"] > 0.2 else -0.2
        rows.append({"w": w, "y": round(2.0 + w * tau + 0.1 * math.cos(i), 5), **feats})
    res = compute_honest_policy_tree_uplift(rows, "y", "w", [f"f_{k}" for k in range(20)])
    assert res["leaf_count"] >= 2
    assert len(res["feature_names"]) == 20
    with pytest.raises(ValueError, match="20_features"):
        compute_honest_policy_tree_uplift(
            [{**r, "f_20": 1.0} for r in rows],
            "y",
            "w",
            [f"f_{k}" for k in range(21)],
        )


def test_honest_uplift_prose_and_table_cells_pass_strict_hygiene() -> None:
    sb = _make_uplift_sandbox(160, heterogeneous=True, string_treatment=True)
    res = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"], cost_threshold=0.20
    ).data
    _assert_wave45_prose_hygiene(res["summary"])
    _assert_wave45_prose_hygiene(res["non_causal_note"])
    _assert_wave45_prose_hygiene(res["note"])
    assert "Welch's t" in res["non_causal_note"]
    for row in res["rows"]:
        for cell in row:
            assert FORBIDDEN_BRACKETS_RE.search(cell) is None
            assert BANNED_TECH_RE.search(cell) is None


# ============================================================================
# Section B (~58 cases): Method #24 Orthogonal Conjoint Part-Worth, WTP & MNL
# ============================================================================


def test_conjoint_noiseless_exact_recovery_of_zero_sum_partworths_and_price_slope() -> None:
    rows = _make_conjoint_rows(n_reps=3, price_slope_true=-0.08, noise_scale=0.0)
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    assert res["r_squared"] == pytest.approx(1.0, abs=1e-10)
    assert res["price_slope"] == pytest.approx(-0.08, abs=1e-9)
    assert res["intercept_at_mean_price"] == pytest.approx(6.00, abs=1e-9)
    assert res["wtp_valid"] is True

    by_attr_lv = {(r["attribute_name"], r["level_label"]): r for r in res["level_part_worths"]}
    assert by_attr_lv[("delivery_speed", "次日标准达")]["part_worth"] == pytest.approx(-0.70, abs=1e-8)
    assert by_attr_lv[("delivery_speed", "同城半日达")]["part_worth"] == pytest.approx(0.15, abs=1e-8)
    assert by_attr_lv[("delivery_speed", "即时30分钟达")]["part_worth"] == pytest.approx(0.55, abs=1e-8)
    assert by_attr_lv[("delivery_speed", "即时30分钟达")]["wtp"] == pytest.approx(1.25 / 0.08, abs=1e-7)
    assert by_attr_lv[("service_support", "专属顾问")]["wtp"] == pytest.approx(0.50 / 0.08, abs=1e-7)


@pytest.mark.parametrize("n_levels_tuple", [(2, 2), (2, 3, 4), (3, 3, 3, 2), (4, 2, 3)])
def test_conjoint_sum_to_zero_algebraic_identity_across_arbitrary_level_counts(
    n_levels_tuple: tuple[int, ...],
) -> None:
    # Cross every attribute profile with all four prices to identify each part-worth.
    n_rows = 4 * math.prod(n_levels_tuple)
    attr_specs = []
    y_vec = []
    p_vec = []
    stride = 4
    for a_idx, l_cnt in enumerate(n_levels_tuple):
        lv_names = [f"档位{l + 1}" for l in range(l_cnt)]
        vals = [lv_names[(i // stride) % l_cnt] for i in range(n_rows)]
        stride *= l_cnt
        attr_specs.append({"name": f"属性{a_idx + 1}", "values": vals, "levels": lv_names})
    for i in range(n_rows):
        p_v = 15.0 + 10.0 * (i % 4)
        p_vec.append(p_v)
        u_v = 5.0 - 0.06 * (p_v - 30.0) + 0.35 * ((i * 5) % 3 - 1) + 0.12 * math.sin(i + 1)
        y_vec.append(u_v)

    res = compute_conjoint_part_worth_and_wtp(
        outcome_vec=y_vec,
        price_vec=p_vec,
        attributes=attr_specs,
    )
    for a_idx in range(len(n_levels_tuple)):
        attr_pws = [
            r["part_worth"] for r in res["level_part_worths"] if r["attribute_index"] == a_idx
        ]
        assert len(attr_pws) == n_levels_tuple[a_idx]
        assert sum(attr_pws) == pytest.approx(0.0, abs=1e-11)


@pytest.mark.parametrize("alias", ["duplicate_attribute", "price"])
def test_conjoint_refuses_unidentifiable_attributes_on_both_runtimes(alias: str) -> None:
    levels = ["A", "B"] * 10
    prices = [10.0 + i // 2 for i in range(20)]
    attributes = [{"name": "service", "values": levels}]
    if alias == "duplicate_attribute":
        attributes.append({"name": "delivery", "values": levels})
    else:
        prices = [1e8 if level == "A" else 2e8 for level in levels]
    scores = [20 + (4 if level == "A" else 0) - i // 2 for i, level in enumerate(levels)]

    with pytest.raises(ValueError, match="strict_multicollinearity_in_conjoint_design_matrix"):
        compute_conjoint_part_worth_and_wtp(outcome_vec=scores, price_vec=prices, attributes=attributes)
    error = _run_node_weaver(
        """
        let reason = null;
        try { weaver.computeConjointPartWorthAndWtp(payload); }
        catch (error) { reason = error.message; }
        console.log(JSON.stringify(reason));
        """,
        {"outcome": scores, "price": prices, "attributes": attributes},
    )
    assert error and "多重共线性" in error


@pytest.mark.parametrize("se_mode", ["hc1", "ols"])
def test_conjoint_relative_importance_nonnegative_and_sums_strictly_to_100_pct(
    se_mode: str,
) -> None:
    sb = _make_conjoint_sandbox(n_reps=3, price_slope_true=-0.075, noise_scale=0.14)
    res = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score",
        ["delivery_speed", "quality_trace", "service_support"],
        "price_yuan",
        se_mode=se_mode,
    ).data
    imp_list = res["attribute_importance"]
    assert len(imp_list) == 4
    for item in imp_list:
        assert item["utility_range"] >= 0.0
        assert 0.0 <= item["relative_importance_pct"] <= 100.0
    assert sum(item["relative_importance_pct"] for item in imp_list) == pytest.approx(100.0, abs=1e-10)
    assert sum(res["relative_importance"].values()) == pytest.approx(100.0, abs=1e-10)
    non_price_sum = sum(
        item["non_price_importance_pct"] for item in imp_list if not item["is_price"]
    )
    assert non_price_sum == pytest.approx(100.0, abs=1e-10)


@pytest.mark.parametrize("se_mode", ["hc1", "ols"])
def test_conjoint_analytical_delta_se_wtp_matches_central_finite_difference_jacobian(
    se_mode: str,
) -> None:
    """Verify analytical multivariate Delta-method SE(WTP) against numerical central-difference Jacobian."""
    rows = _make_conjoint_rows(n_reps=3, price_slope_true=-0.085, noise_scale=0.19)
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
        se_mode=se_mode,
    )
    # Reconstruct exact design matrix X and Y to obtain OLS beta & cov
    speed_lvs = sorted({r["delivery_speed"] for r in rows})
    trace_lvs = sorted({r["quality_trace"] for r in rows})
    supp_lvs = sorted({r["service_support"] for r in rows})
    attr_lv_lists = [speed_lvs, trace_lvs, supp_lvs]
    attr_cols = ["delivery_speed", "quality_trace", "service_support"]
    offsets = [1, 1 + len(speed_lvs) - 1, 1 + len(speed_lvs) - 1 + len(trace_lvs) - 1]
    price_col = offsets[-1] + len(supp_lvs) - 1
    p_total = price_col + 1
    mean_p = sum(float(r["price_yuan"]) for r in rows) / len(rows)

    design_x = []
    y_vec = [float(r["pref_score"]) for r in rows]
    for r in rows:
        xr = [0.0] * p_total
        xr[0] = 1.0
        for a_i, col_nm in enumerate(attr_cols):
            lvs = attr_lv_lists[a_i]
            off = offsets[a_i]
            val = r[col_nm]
            if val == lvs[-1]:
                for c_i in range(len(lvs) - 1):
                    xr[off + c_i] = -1.0
            else:
                xr[off + lvs.index(val)] = 1.0
        xr[price_col] = float(r["price_yuan"]) - mean_p
        design_x.append(xr)

    ols_fit = _w45_fit_linear_ols(design_x, y_vec, se_mode)
    beta_hat = ols_fit["beta"]
    cov_hat = ols_fit["cov"]

    def _contrast(a_i: int, l_i: int) -> list[float]:
        v = [0.0] * p_total
        lvs = attr_lv_lists[a_i]
        off = offsets[a_i]
        if l_i < len(lvs) - 1:
            v[off + l_i] = 1.0
        else:
            for c_i in range(len(lvs) - 1):
                v[off + c_i] = -1.0
        return v

    h = 1e-7
    for rw in res["level_part_worths"]:
        if rw["is_reference"]:
            assert rw["wtp"] == pytest.approx(0.0, abs=1e-12)
            assert rw["se_wtp"] == pytest.approx(0.0, abs=1e-12)
            continue
        a_i = rw["attribute_index"]
        l_i = rw["level_index"]
        ref_row = next(
            x for x in res["level_part_worths"] if x["attribute_index"] == a_i and x["is_reference"]
        )
        c_lv = _contrast(a_i, l_i)
        c_rf = _contrast(a_i, ref_row["level_index"])

        def _wtp_of_beta(b_vec: list[float]) -> float:
            du = sum((c_lv[j] - c_rf[j]) * b_vec[j] for j in range(p_total))
            return -du / b_vec[price_col]

        num_grad = []
        for j in range(p_total):
            b_plus = list(beta_hat)
            b_minus = list(beta_hat)
            b_plus[j] += h
            b_minus[j] -= h
            num_grad.append((_wtp_of_beta(b_plus) - _wtp_of_beta(b_minus)) / (2.0 * h))
        num_var = sum(
            num_grad[i] * cov_hat[i][j] * num_grad[j]
            for i in range(p_total)
            for j in range(p_total)
        )
        assert rw["se_wtp"] == pytest.approx(math.sqrt(max(0.0, num_var)), abs=1e-8)


@pytest.mark.parametrize(
    "sample_n,feat_subset,kw_style",
    [
        (64, ["age_score"], "positional"),
        (96, ["age_score", "freq_score"], "features_kw"),
        (128, ["age_score", "freq_score", "tenure_months"], "covariates_kw"),
        (144, ["freq_score", "tenure_months"], "feature_vars_kw"),
    ],
)
def test_honest_uplift_kwarg_aliases_and_sample_scaling(
    sample_n: int,
    feat_subset: list[str],
    kw_style: str,
) -> None:
    rows = _make_uplift_rows(sample_n, heterogeneous=True)
    if kw_style == "positional":
        res = compute_honest_policy_tree_uplift(rows, "y_repurchase", "w_treat", feat_subset)
    elif kw_style == "features_kw":
        res = compute_honest_policy_tree_uplift(rows, "y_repurchase", "w_treat", features=feat_subset)
    elif kw_style == "covariates_kw":
        res = compute_honest_policy_tree_uplift(rows, "y_repurchase", "w_treat", covariates=feat_subset)
    else:
        res = compute_honest_policy_tree_uplift(rows, "y_repurchase", "w_treat", feature_vars=feat_subset)
    assert res["n_valid"] == sample_n
    assert len(res["feature_names"]) == len(feat_subset)
    assert res["target_share"] == pytest.approx(res["targeted_pop_share"], abs=1e-15)
    assert res["recommended_target_share"] == pytest.approx(res["targeted_pop_share"], abs=1e-15)


def test_honest_uplift_respects_row_visibility_gating_in_sandbox() -> None:
    qs = [
        {"id": "w_treat", "variable": "w_treat", "text": "分组", "type": "number"},
        {"id": "y_repurchase", "variable": "y_repurchase", "text": "复购", "type": "number"},
        {"id": "age_score", "variable": "age_score", "text": "年龄", "type": "number"},
    ]
    rows = _make_uplift_rows(100, heterogeneous=True)
    raw_resps = []
    for idx, r in enumerate(rows):
        vis = {"w_treat": True, "y_repurchase": idx >= 10, "age_score": True}
        raw_resps.append({"answers": r, "visibility": vis})
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=raw_resps,
        dataset_ref="uplift-vis",
        dataset_sha256="uplift-vis",
    )
    res = sb.compute_honest_policy_tree_uplift("y_repurchase", "w_treat", ["age_score"]).data
    assert res["n_total"] == 100
    assert res["n_valid"] == 90
    assert res["excluded_missing_count"] == 10


def test_honest_uplift_merges_repeated_splits_on_same_feature_into_bounded_interval_label() -> None:
    """When one feature drives multi-way non-linear CATE, repeated splits merge into `lo < X <= hi`."""
    rows = []
    for i in range(160):
        w = i % 2
        x = round(10.0 + 80.0 * (i / 159.0), 3)
        if x <= 32.0:
            tau = -0.4
        elif x <= 64.0:
            tau = 2.1
        else:
            tau = 0.2
        y = round(3.0 + 0.01 * x + w * tau + 0.08 * math.sin(i + 1), 5)
        rows.append({"w": w, "y": y, "x_band": x})
    res = compute_honest_policy_tree_uplift(rows, "y", "w", ["x_band"], max_leaves=3)
    assert res["leaf_count"] == 3
    labels = " | ".join(lf["rule_label"] for lf in res["leaves"])
    assert "< x_band <=" in labels


@pytest.mark.parametrize("bad_slope", [0.0, 5e-7, 0.045, 0.14])
def test_conjoint_nonnegative_price_slope_triggers_wtp_circuit_breaker(bad_slope: float) -> None:
    rows = _make_conjoint_rows(n_reps=3, price_slope_true=bad_slope, noise_scale=0.0)
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    assert res["price_slope"] >= -1e-6
    assert res["price_slope_valid"] is False
    assert res["wtp_valid"] is False
    assert "CONJOINT_PRICE_SLOPE_NONNEGATIVE" in res["warning_codes"]
    assert "CONJOINT_PRICE_SLOPE_NONNEGATIVE" in res["diagnostics"]
    for rw in res["level_part_worths"]:
        assert rw["wtp"] is None
        assert rw["se_wtp"] is None
        assert rw["ci_lower_wtp"] is None
        assert rw["ci_upper_wtp"] is None
    assert res["wtp_rows"] == []
    flat_cells = " ".join(c for r in res["rows"] for c in r)
    assert "斜率异常熔断" in flat_cells
    assert "不予换算" in flat_cells
    _assert_wave45_prose_hygiene(res["non_causal_note"])


def test_conjoint_low_explanatory_fit_emits_diagnostic_warning() -> None:
    rows = _make_conjoint_rows(n_reps=4, price_slope_true=-0.02, noise_scale=5.50)
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    assert res["r_squared"] < 0.10
    assert "CONJOINT_LOW_EXPLANATORY_FIT" in res["warning_codes"]
    assert "CONJOINT_LOW_EXPLANATORY_FIT" in res["diagnostics"]


@pytest.mark.parametrize(
    "ref_speed,expected_wtp",
    [
        ("次日标准达", 1.25 / 0.08),
        ("同城半日达", 0.40 / 0.08),
        ("即时30分钟达", 0.0),
    ],
)
def test_conjoint_custom_reference_levels_shift_wtp_origin_cleanly(
    ref_speed: str,
    expected_wtp: float,
) -> None:
    sb = _make_conjoint_sandbox(n_reps=3, price_slope_true=-0.08, noise_scale=0.0)
    res = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score",
        ["delivery_speed", "quality_trace", "service_support"],
        "price_yuan",
        reference_levels={"delivery_speed": ref_speed},
    ).data
    target = next(
        r
        for r in res["level_part_worths"]
        if r["attribute_index"] == 0 and r["level_label"] == "即时30分钟达"
    )
    ref_row = next(
        r
        for r in res["level_part_worths"]
        if r["attribute_index"] == 0 and r["level_label"] == ref_speed
    )
    assert ref_row["is_reference"] is True
    assert ref_row["wtp"] == pytest.approx(0.0, abs=1e-12)
    assert target["wtp"] == pytest.approx(expected_wtp, abs=1e-7)


def test_conjoint_explicit_levels_preserves_caller_level_ordering_and_zero_sum() -> None:
    sb = _make_conjoint_sandbox(n_reps=3, price_slope_true=-0.08, noise_scale=0.05)
    custom_order = ["即时30分钟达", "同城半日达", "次日标准达"]
    res = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score",
        ["delivery_speed", "quality_trace"],
        "price_yuan",
        explicit_levels={"delivery_speed": custom_order},
    ).data
    speed_rows = [r for r in res["level_part_worths"] if r["attribute_index"] == 0]
    assert [r["level_label"] for r in speed_rows] == custom_order
    assert sum(r["part_worth"] for r in speed_rows) == pytest.approx(0.0, abs=1e-11)


def test_conjoint_mnl_market_shares_sum_to_100_and_improved_dominates_baseline() -> None:
    res = compute_conjoint_part_worth_and_wtp(
        _make_conjoint_rows(n_reps=3, price_slope_true=-0.08, noise_scale=0.06),
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    scenarios = res["market_scenarios"]
    assert len(scenarios) == 3
    assert sum(s["share_pct"] for s in scenarios) == pytest.approx(100.0, abs=1e-10)
    assert sum(s["share_ratio"] for s in scenarios) == pytest.approx(1.0, abs=1e-12)
    ms = res["market_shares"]
    assert ms["improved"] > ms["balanced"] >= ms["baseline"] > 0.0
    assert ms["net_gain_pct"] == pytest.approx(ms["improved"] - ms["baseline"], abs=1e-12)


def test_conjoint_mnl_default_shares_invariant_to_3level_attribute_column_permutation() -> None:
    rows = _make_conjoint_rows(n_reps=3, price_slope_true=-0.08, noise_scale=0.05)
    r_ab = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace"],
        price_var="price_yuan",
    )
    r_ba = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["quality_trace", "delivery_speed"],
        price_var="price_yuan",
    )
    assert r_ab["market_shares"]["baseline"] == pytest.approx(r_ba["market_shares"]["baseline"], abs=1e-9)
    assert r_ab["market_shares"]["balanced"] == pytest.approx(r_ba["market_shares"]["balanced"], abs=1e-9)
    assert r_ab["market_shares"]["improved"] == pytest.approx(r_ba["market_shares"]["improved"], abs=1e-9)


def test_conjoint_custom_mnl_scenarios_reflect_price_hike_tradeoff() -> None:
    rows = _make_conjoint_rows(n_reps=3, price_slope_true=-0.10, noise_scale=0.0)
    custom_sc = [
        {
            "name": "平价基础款",
            "role": "baseline",
            "attributeLevels": {
                "delivery_speed": "次日标准达",
                "quality_trace": "抽检合格",
                "service_support": "自助客服",
            },
            "price": 20.0,
        },
        {
            "name": "高溢价旗舰款",
            "role": "improved",
            "attributeLevels": {
                "delivery_speed": "即时30分钟达",
                "quality_trace": "全额承保",
                "service_support": "专属顾问",
            },
            "price": 35.0,
        },
    ]
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
        scenarios=custom_sc,
    )
    assert len(res["market_scenarios"]) == 2
    assert sum(s["share_pct"] for s in res["market_scenarios"]) == pytest.approx(100.0, abs=1e-10)
    # Utility diff: (+0.55 + 0.35 + 0.25 - 0.10*35) - (-0.70 - 0.45 - 0.25 - 0.10*20) = 2.55 - 1.50 = +1.05
    u_diff = res["market_scenarios"][1]["predicted_utility"] - res["market_scenarios"][0]["predicted_utility"]
    assert u_diff == pytest.approx(1.05, abs=1e-7)


def test_conjoint_questionnaire_choice_codes_map_to_human_labels_in_sandbox() -> None:
    qs = [
        {
            "id": "pkg_tier",
            "variable": "pkg_tier",
            "text": "包装材质等级",
            "type": "single",
            "choices": [
                {"code": 1, "label": "简装纸盒"},
                {"code": 2, "label": "可降解环保盒"},
                {"code": 3, "label": "保温礼盒"},
            ],
        },
        {"id": "price_v", "variable": "price_v", "text": "零售价格", "type": "number"},
        {"id": "score_v", "variable": "score_v", "text": "购买评分", "type": "number"},
    ]
    raw_rows = []
    for i in range(48):
        c_code = (i % 3) + 1
        p_val = 20.0 + 10.0 * (i % 4)
        y_val = 5.0 + 0.6 * (c_code - 2) - 0.07 * (p_val - 35.0) + 0.05 * math.sin(i + 1)
        raw_rows.append({
            "answers": {"pkg_tier": c_code, "price_v": p_val, "score_v": y_val},
            "visibility": {"pkg_tier": True, "price_v": True, "score_v": True},
        })
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=raw_rows,
        dataset_ref="cj-choices",
        dataset_sha256="cj-choices",
    )
    res = sb.compute_conjoint_part_worth_and_wtp("score_v", ["pkg_tier"], "price_v").data
    lv_labels = {r["level_label"] for r in res["level_part_worths"]}
    assert lv_labels == {"简装纸盒", "可降解环保盒", "保温礼盒"}


def test_conjoint_listwise_missing_deletion_and_cov_type_alias() -> None:
    sb = _make_conjoint_sandbox(n_reps=3, missing_count=9)
    r_ols_a = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace"], "price_yuan", se_mode="ols"
    ).data
    r_ols_b = run_conjoint_part_worth_and_wtp(
        sb, "pref_score", ["delivery_speed", "quality_trace"], "price_yuan", cov_type="OLS"
    )
    assert r_ols_a["n_total"] == 108
    assert r_ols_a["n_valid"] == 99
    assert r_ols_a["excluded_missing_count"] == 9
    assert r_ols_a["se_price_slope"] == pytest.approx(r_ols_b["se_price_slope"], abs=1e-14)


@pytest.mark.parametrize(
    "bad_call,err_match",
    [
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                _make_conjoint_rows(n_reps=1)[:12],
                "pref_score",
                attribute_vars=["delivery_speed"],
                price_var="price_yuan",
            ),
            "16",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                _make_conjoint_rows(n_reps=2),
                "pref_score",
                attribute_vars=[],
                price_var="price_yuan",
            ),
            "conjoint_requires",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                _make_conjoint_rows(n_reps=2),
                "pref_score",
                attribute_vars=["delivery_speed"],
                price_var="pref_score",
            ),
            "distinct",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                _make_conjoint_rows(n_reps=2),
                "pref_score",
                attribute_vars=["delivery_speed"],
                price_var="price_yuan",
                se_mode="hc3_invalid",
            ),
            "invalid_se_mode",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                _make_conjoint_rows(n_reps=2),
                "pref_score",
                attribute_vars=["delivery_speed"],
                price_var="price_yuan",
                alpha=0.75,
            ),
            "invalid_alpha",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                [{"a": "固定档", "p": 10.0 + (i % 3) * 5.0, "y": float(i)} for i in range(24)],
                "y",
                attribute_vars=["a"],
                price_var="p",
            ),
            "fewer_than_2_levels",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                [{"a": f"档{i % 2}", "p": 25.0, "y": float(i)} for i in range(24)],
                "y",
                attribute_vars=["a"],
                price_var="p",
            ),
            "zero_range",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                [{"a": f"档{i % 2}", "p": 10.0 + (i % 3) * 5.0, "y": 4.0} for i in range(24)],
                "y",
                attribute_vars=["a"],
                price_var="p",
            ),
            "zero_variance",
        ),
        (
            lambda: compute_conjoint_part_worth_and_wtp(
                outcome_vec=[float(i) for i in range(18)],
                price_vec=[10.0 + float(i % 3) for i in range(18)],
                attributes=[
                    {"name": f"A{k}", "values": [f"L{(i + k) % 3}" for i in range(18)]}
                    for k in range(7)
                ],
            ),
            "insufficient_rows_for_parameters",
        ),
    ],
)
def test_conjoint_input_validation_and_degenerate_refusals(
    bad_call: Any,
    err_match: str,
) -> None:
    with pytest.raises(ValueError, match=err_match):
        bad_call()


@pytest.mark.parametrize("text_slot", ["outcome", "price", "attribute"])
def test_conjoint_blocks_open_text_variables_by_privacy_guard(text_slot: str) -> None:
    rows = _make_conjoint_rows(n_reps=2)
    for idx, r in enumerate(rows):
        r["open_note"] = f"受访者主观备注_{idx}"
    qs = [
        {"id": "delivery_speed", "variable": "delivery_speed", "text": "配送", "type": "single"},
        {"id": "price_yuan", "variable": "price_yuan", "text": "价格", "type": "number"},
        {"id": "pref_score", "variable": "pref_score", "text": "评分", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放备注", "type": "text"},
    ]
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=[{"answers": r, "visibility": {k: True for k in r}} for r in rows],
        dataset_ref="cj-privacy",
        dataset_sha256="cj-privacy",
    )
    out_v = "open_note" if text_slot == "outcome" else "pref_score"
    pr_v = "open_note" if text_slot == "price" else "price_yuan"
    at_v = ["open_note"] if text_slot == "attribute" else ["delivery_speed"]
    with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
        sb.compute_conjoint_part_worth_and_wtp(out_v, at_v, pr_v)


@pytest.mark.parametrize("df_val", [1.5, 4.2, 12.7, 38.0, 145.6])
def test_w45_student_t_critical_inverts_two_sided_cdf_to_machine_precision(df_val: float) -> None:
    crit = _w45_t_critical(0.05, df_val)
    p_back = _w45_t_two_sided(crit, df_val)
    assert p_back == pytest.approx(0.05, abs=1e-13)


# ============================================================================
# Section C (~42 cases): 8-Tier Exhibits (12..26), Registry=21, Milestones
# ============================================================================


def test_statistical_sandbox_tool_registry_stays_strictly_at_21_operators() -> None:
    sb = _make_uplift_sandbox(60)
    reg = sb.tool_registry()
    assert len(reg) == 21
    assert "compute_honest_policy_tree_uplift" not in reg
    assert "compute_conjoint_part_worth_and_wtp" not in reg
    assert hasattr(sb, "compute_honest_policy_tree_uplift")
    assert hasattr(sb, "compute_conjoint_part_worth_and_wtp")


@pytest.mark.parametrize(
    "flags,expected_count",
    [
        ({}, 12),
        ({"include_psychometric_spatial": True}, 14),
        ({"include_robustness": True}, 16),
        ({"include_raking_aipw": True}, 18),
        ({"include_fdr_triangulation": True}, 20),
        ({"include_rdd_ebal": True}, 22),
        ({"include_fourway_scm": True}, 24),
        ({"include_uplift_conjoint": True}, 26),
        ({"include_fourway_scm": True, "include_uplift_conjoint": True}, 26),
        (
            {
                "include_psychometric_spatial": True,
                "include_robustness": True,
                "include_raking_aipw": True,
                "include_fdr_triangulation": True,
                "include_rdd_ebal": True,
                "include_fourway_scm": True,
                "include_uplift_conjoint": True,
            },
            26,
        ),
    ],
)
def test_summarize_grand_finals_exhibits_8_tier_backward_compatibility(
    flags: dict[str, bool],
    expected_count: int,
) -> None:
    sb = _make_uplift_sandbox(40)
    exhibits = summarize_grand_finals_exhibits(sb, **flags)
    assert len(exhibits) == expected_count
    assert "conjoint_wtp" in exhibits
    if expected_count == 26:
        assert "honest_uplift_qini" in exhibits
        assert "conjoint_partworth_wtp" in exhibits
        assert exhibits["honest_uplift_qini"] is None
        assert exhibits["conjoint_partworth_wtp"] is None
    else:
        assert "honest_uplift_qini" not in exhibits
        assert "conjoint_partworth_wtp" not in exhibits


def test_summarize_grand_finals_exhibits_auto_promotes_to_26_keys_on_wave45_receipts() -> None:
    rows = _make_uplift_rows(120, heterogeneous=True)
    speed_lvs = ["次日标准达", "同城半日达", "即时30分钟达"]
    trace_lvs = ["抽检合格", "扫码溯源", "全额承保"]
    prices = [20.0, 30.0, 40.0, 50.0]
    for i, r in enumerate(rows):
        r["delivery_speed"] = speed_lvs[i % 3]
        r["quality_trace"] = trace_lvs[(i // 3) % 3]
        r["price_yuan"] = prices[i % 4]
        r["pref_score"] = round(
            5.5 + 0.55 * ((i % 3) - 1) + 0.35 * (((i // 3) % 3) - 1) - 0.08 * (prices[i % 4] - 35.0) + 0.05 * math.sin(i + 1),
            5,
        )
    qs = [
        {"id": "w_treat", "variable": "w_treat", "text": "分组", "type": "number"},
        {"id": "y_repurchase", "variable": "y_repurchase", "text": "复购", "type": "number"},
        {"id": "age_score", "variable": "age_score", "text": "年龄", "type": "number"},
        {"id": "freq_score", "variable": "freq_score", "text": "活跃分", "type": "number"},
        {"id": "delivery_speed", "variable": "delivery_speed", "text": "配送时效", "type": "single"},
        {"id": "quality_trace", "variable": "quality_trace", "text": "品质溯源", "type": "single"},
        {"id": "price_yuan", "variable": "price_yuan", "text": "套餐价格", "type": "number"},
        {"id": "pref_score", "variable": "pref_score", "text": "偏好评分", "type": "number"},
    ]
    vis_all = {q["id"]: True for q in qs}
    sb = build_inline_sandbox(
        title="Wave45双方法同沙箱核验",
        questions=qs,
        rows=[{"answers": r, "visibility": dict(vis_all)} for r in rows],
    )
    rec_u = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"], cost_threshold=0.15
    ).data
    sb.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace"], "price_yuan"
    )

    exhibits = summarize_grand_finals_exhibits(sb)
    assert len(exhibits) == 26
    assert exhibits["conjoint_wtp"] is None
    up_ex = exhibits["honest_uplift_qini"]
    cj_ex = exhibits["conjoint_partworth_wtp"]
    assert up_ex is not None and up_ex["method"] == "honest-uplift-qini"
    assert up_ex["leaf_count"] >= 2
    assert up_ex["auuc"] == pytest.approx(rec_u["auuc"], abs=1e-12)
    assert up_ex["honest_uplift_passed"] is True
    assert cj_ex is not None and cj_ex["method"] == "conjoint-wtp"
    assert cj_ex["wtp_valid"] is True
    assert cj_ex["ri_sum_pct"] == pytest.approx(100.0, abs=1e-10)
    assert cj_ex["conjoint_wtp_passed"] is True
    _assert_wave45_prose_hygiene(up_ex["non_causal_interpretation"])
    _assert_wave45_prose_hygiene(cj_ex["non_causal_interpretation"])


def test_export_registered_results_maps_wave45_slugs_across_both_sandbox_and_service() -> None:
    assert UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP == {
        "compute_honest_policy_tree_uplift": "honest-uplift-qini",
        "compute_conjoint_part_worth_and_wtp": "conjoint-wtp",
    }
    all_maps = (
        SPECIALTY_SNAPSHOT_METHOD_MAP,
        MECHANISM_SNAPSHOT_METHOD_MAP,
        PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
        ROBUSTNESS_SNAPSHOT_METHOD_MAP,
        RAKING_AIPW_SNAPSHOT_METHOD_MAP,
        FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
        RDD_EBAL_SNAPSHOT_METHOD_MAP,
        FOURWAY_SCM_SNAPSHOT_METHOD_MAP,
        UPLIFT_CONJOINT_SNAPSHOT_METHOD_MAP,
    )
    assert sum(len(m) for m in all_maps) == 23

    sb_u = _make_uplift_sandbox(100, heterogeneous=True)
    sb_u.compute_honest_policy_tree_uplift("y_repurchase", "w_treat", ["age_score", "freq_score"])
    reg_u_sb = sb_u.export_registered_results()
    reg_u_svc = export_registered_results(sb_u)
    assert reg_u_sb[0]["method"] == "honest-uplift-qini"
    assert reg_u_svc[0]["method"] == "honest-uplift-qini"
    assert "y_repurchase" in reg_u_sb[0]["variables"]

    sb_c = _make_conjoint_sandbox(n_reps=3)
    sb_c.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace"], "price_yuan"
    )
    reg_c_sb = sb_c.export_registered_results()
    reg_c_svc = export_registered_results(sb_c)
    assert reg_c_sb[0]["method"] == "conjoint-wtp"
    assert reg_c_svc[0]["method"] == "conjoint-wtp"
    assert "pref_score" in reg_c_sb[0]["variables"]


@pytest.mark.parametrize(
    "diag_code",
    [
        "UPLIFT_QINI_AUUC_NONPOSITIVE",
        "UPLIFT_NO_LEAF_EXCEEDS_COST",
        "UPLIFT_SINGLE_ROOT_NO_SPLIT",
        "CONJOINT_PRICE_SLOPE_NONNEGATIVE",
        "CONJOINT_LOW_EXPLANATORY_FIT",
    ],
)
def test_wave45_diagnostic_codes_registered_in_milestone_prefixes_and_propose_clean_actions(
    diag_code: str,
) -> None:
    assert any(diag_code.startswith(p) for p in MILESTONE_DIAGNOSTIC_PREFIXES)
    assert _is_milestone_diagnostic(diag_code) is True
    action_text = _propose_milestone_action([diag_code])
    _assert_wave45_prose_hygiene(action_text)


@pytest.mark.parametrize(
    "op_name,fake_rec",
    [
        (
            "compute_honest_policy_tree_uplift",
            {"n_train": 60, "n_est": 60, "leaf_count": 4, "auuc": 0.24, "top30_lift": 1.65, "targeted_pop_share": 0.52},
        ),
        (
            "compute_honest_policy_tree_uplift",
            {"n_train": 60, "n_est": 60, "leaf_count": 1, "auuc": -0.02, "top30_lift": 0.85, "targeted_pop_share": 0.0, "diagnostics": ["UPLIFT_QINI_AUUC_NONPOSITIVE", "UPLIFT_NO_LEAF_EXCEEDS_COST"]},
        ),
        (
            "compute_conjoint_part_worth_and_wtp",
            {"n_valid": 108, "r_squared": 0.72, "price_slope": -0.08, "wtp_valid": True, "market_shares": {"baseline": 18.0, "improved": 56.0}},
        ),
        (
            "compute_conjoint_part_worth_and_wtp",
            {"n_valid": 108, "r_squared": 0.06, "price_slope": 0.03, "wtp_valid": False, "diagnostics": ["CONJOINT_PRICE_SLOPE_NONNEGATIVE", "CONJOINT_LOW_EXPLANATORY_FIT"], "market_shares": {"baseline": 28.0, "improved": 42.0}},
        ),
    ],
)
def test_specialty_non_causal_interpretation_for_wave45_operators_passes_hygiene(
    op_name: str,
    fake_rec: dict[str, Any],
) -> None:
    interp = _build_specialty_non_causal_interpretation({"operator": op_name, **fake_rec})
    _assert_wave45_prose_hygiene(interp)


def test_run_grand_finals_empirical_suite_executes_wave45_extra_ops_end_to_end() -> None:
    rows = _make_uplift_rows(120, heterogeneous=True)
    speed_lvs = ["次日标准达", "同城半日达", "即时30分钟达"]
    trace_lvs = ["抽检合格", "扫码溯源", "全额承保"]
    prices = [20.0, 30.0, 40.0, 50.0]
    for i, r in enumerate(rows):
        s_lv = speed_lvs[i % 3]
        t_lv = trace_lvs[(i // 3) % 3]
        p_v = prices[i % 4]
        r["delivery_speed"] = s_lv
        r["quality_trace"] = t_lv
        r["price_yuan"] = p_v
        r["pref_score"] = round(
            5.5 + 0.55 * ((i % 3) - 1) + 0.35 * (((i // 3) % 3) - 1) - 0.08 * (p_v - 35.0) + 0.05 * math.sin(i + 1),
            5,
        )
    qs = [
        {"id": "w_treat", "variable": "w_treat", "text": "分组", "type": "number"},
        {"id": "y_repurchase", "variable": "y_repurchase", "text": "复购", "type": "number"},
        {"id": "age_score", "variable": "age_score", "text": "年龄", "type": "number"},
        {"id": "freq_score", "variable": "freq_score", "text": "活跃分", "type": "number"},
        {"id": "delivery_speed", "variable": "delivery_speed", "text": "配送时效", "type": "single"},
        {"id": "quality_trace", "variable": "quality_trace", "text": "品质溯源", "type": "single"},
        {"id": "price_yuan", "variable": "price_yuan", "text": "套餐价格", "type": "number"},
        {"id": "pref_score", "variable": "pref_score", "text": "偏好评分", "type": "number"},
    ]
    vis_all = {q["id"]: True for q in qs}
    sb = build_inline_sandbox(
        title="Wave45综合演练",
        questions=qs,
        rows=[{"answers": r, "visibility": dict(vis_all)} for r in rows],
    )
    suite = run_grand_finals_empirical_suite(
        sb,
        uplift_outcome="y_repurchase",
        uplift_treatment="w_treat",
        uplift_features=["age_score", "freq_score"],
        uplift_cost_threshold=0.15,
        conjoint_pw_outcome="pref_score",
        conjoint_pw_attributes=["delivery_speed", "quality_trace"],
        conjoint_pw_price="price_yuan",
    )
    assert len(suite["exhibits"]) == 26
    assert suite["exhibits"]["honest_uplift_qini"]["method"] == "honest-uplift-qini"
    assert suite["exhibits"]["conjoint_partworth_wtp"]["method"] == "conjoint-wtp"
    slugs = {r["method"] for r in suite["registered_results"]}
    assert "honest-uplift-qini" in slugs
    assert "conjoint-wtp" in slugs


class _MockWave45MilestoneProvider:
    def __init__(self, tool_call_spec: dict[str, Any] | None) -> None:
        self.tool_call_spec = tool_call_spec
        self._step = 0

    async def agent_step(
        self,
        cfg: Any,
        key: str,
        messages: list[dict[str, Any]],
        *,
        tools: list[dict[str, Any]],
        tool_choice: str = "auto",
        limit: int = 196608,
        timeout: int = 45,
    ) -> SimpleNamespace:
        sys_prompt = str(messages[0].get("content") or "") if messages else ""
        if "Adversarial Reviewer" in sys_prompt:
            if any(m.get("role") == "tool" for m in messages) or tool_choice == "none":
                return SimpleNamespace(
                    reasoning="已完成异质性增益树与正交联合分析快照哈希复核。",
                    text=json.dumps(
                        {
                            "decision": "approve",
                            "summary": "诚实样本分割与零和效应编码快照全部通过密码学哈希核验。",
                            "findings": ["样本外诚实推断与支付意愿斜率门禁核验一致。"],
                        },
                        ensure_ascii=False,
                    ),
                    tool_calls=(),
                )
            ctx_m = re.search(
                r"<reviewer-context>\s*(\{.*?\})\s*</reviewer-context>",
                str(messages[1].get("content") or ""),
                re.S,
            )
            snaps = json.loads(ctx_m.group(1)).get("snapshots", []) if ctx_m else []
            return SimpleNamespace(
                reasoning="校验统计快照哈希。",
                text="",
                tool_calls=(
                    SimpleNamespace(
                        id="rev_verify_w45",
                        name="verify_evidence_hashes",
                        arguments={"snapshot_ids": snaps},
                    ),
                ),
            )

        self._step += 1
        if self._step == 1 and self.tool_call_spec is not None and tool_choice != "none":
            return SimpleNamespace(
                reasoning="执行诚实增益树或联合分析检验。",
                text="",
                tool_calls=(
                    SimpleNamespace(
                        id="tc_w45_1",
                        name=self.tool_call_spec["name"],
                        arguments=dict(self.tool_call_spec["args"]),
                    ),
                ),
            )
        return SimpleNamespace(
            reasoning="完成探索阶段。",
            text=json.dumps(
                {
                    "summary": "已完成异质性增益与联合支付意愿探索并客观披露诊断指标。",
                    "hypotheses_tested": ["异质性靶向增益与价格需求弹性检验"],
                },
                ensure_ascii=False,
            ),
            tool_calls=(),
        )

    async def complete(
        self,
        cfg: Any,
        key: str,
        messages: list[dict[str, Any]],
        limit: int = 65536,
        **_: Any,
    ) -> str:
        return "阶段总结已生成。"


def test_milestone_gated_autonomous_research_pauses_on_wave45_high_cost_uplift_diagnostic() -> None:
    sb = _make_uplift_sandbox(80, heterogeneous=True)
    provider = _MockWave45MilestoneProvider({
        "name": "compute_honest_policy_tree_uplift",
        "args": {
            "outcome": "y_repurchase",
            "treatment": "w_treat",
            "feature_vars": ["age_score", "freq_score"],
            "cost_threshold": 9.50,
        },
    })
    out = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w45-highcost",
            goal="定向补贴异质性增益策略研究",
            geography="浙江省县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb,
            dataset_title="补贴增益调研数据",
            provider=provider,
        )
    )
    assert out["status"] == "awaiting_milestone"
    pending = out["pendingMilestone"]
    assert any("UPLIFT_NO_LEAF_EXCEEDS_COST" in d for d in pending["detectedDiagnostics"])
    _assert_wave45_prose_hygiene(pending["proposedAction"])


def test_raw_statistical_sandbox_with_open_text_never_leaks_respondent_strings_in_wave45() -> None:
    rows_c = _make_conjoint_rows(n_reps=3)
    for idx, r in enumerate(rows_c):
        r["secret_ verbatim"] = f"受访者绝密手机号_1380000{idx:04d}"
    qs = [
        {"id": "delivery_speed", "variable": "delivery_speed", "text": "配送时效", "type": "single"},
        {"id": "quality_trace", "variable": "quality_trace", "text": "品质溯源", "type": "single"},
        {"id": "price_yuan", "variable": "price_yuan", "text": "价格", "type": "number"},
        {"id": "pref_score", "variable": "pref_score", "text": "评分", "type": "number"},
        {"id": "secret_ verbatim", "variable": "secret_ verbatim", "text": "绝密原话", "type": "text"},
    ]
    sb = StatisticalSandbox(
        questions=qs,
        raw_responses=[{"answers": r, "visibility": {k: True for k in r}} for r in rows_c],
        dataset_ref="w45-no-exfil",
        dataset_sha256="w45-no-exfil",
    )
    rec = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace"], "price_yuan"
    ).data
    blob = json.dumps(
        {"rec": rec, "deliverable": sb.build_deliverable(), "reg": export_registered_results(sb)},
        ensure_ascii=False,
    )
    assert "受访者绝密手机号" not in blob


def test_planted_trap_benchmark_remains_intact_alongside_wave45_extensions() -> None:
    title, qs, rows = build_planted_trap_benchmark()
    trap_sb = build_inline_sandbox(
        title=title,
        questions=qs,
        rows=rows,
        classification="simulated",
    )
    assert len(trap_sb.tool_registry()) == 21
    assert len(rows) == 240


# ============================================================================
# Section D (~22 cases): Live Node 9-Decimal (`<= 1e-9`) Cross-Stack Parity
# ============================================================================


@pytest.fixture(scope="module")
def node_wave45_parity_bundle() -> dict[str, Any]:
    uplift_valid = _make_uplift_rows(160, heterogeneous=True)
    uplift_rev = _make_uplift_rows(140, heterogeneous=True, reverse_est_tau=True)
    uplift_str = _make_uplift_rows(120, heterogeneous=True, string_treatment=True, missing_count=8)

    cj_valid = _make_conjoint_rows(n_reps=4, price_slope_true=-0.085, noise_scale=0.14)
    cj_pos = _make_conjoint_rows(n_reps=3, price_slope_true=0.055, noise_scale=0.09)
    cj_miss = _make_conjoint_rows(n_reps=3, price_slope_true=-0.070, noise_scale=0.11, missing_count=6)

    survey_headers = ["id", "w_treat", "y_repurchase", "age_score", "freq_score"]
    survey_str_rows = [
        [
            str(r["respondent_id"]),
            str(r["w_treat"]),
            str(r["y_repurchase"]),
            str(r["age_score"]),
            str(r["freq_score"]),
        ]
        for r in uplift_valid[:96]
    ]

    payload = {
        "uValid": {
            "treatment": [r["w_treat"] for r in uplift_valid],
            "outcome": [r["y_repurchase"] for r in uplift_valid],
            "features": [
                [r["age_score"] for r in uplift_valid],
                [r["freq_score"] for r in uplift_valid],
                [r["tenure_months"] for r in uplift_valid],
            ],
            "featureLabels": ["age_score", "freq_score", "tenure_months"],
        },
        "uRev": {
            "treatment": [r["w_treat"] for r in uplift_rev],
            "outcome": [r["y_repurchase"] for r in uplift_rev],
            "features": [
                [r["age_score"] for r in uplift_rev],
                [r["freq_score"] for r in uplift_rev],
            ],
            "featureLabels": ["age_score", "freq_score"],
        },
        "uStr": {
            "treatment": [r["w_treat"] for r in uplift_str],
            "outcome": [r["y_repurchase"] for r in uplift_str],
            "features": [
                [r["age_score"] for r in uplift_str],
                [r["freq_score"] for r in uplift_str],
            ],
            "featureLabels": ["age_score", "freq_score"],
        },
        "cjValid": {
            "outcome": [r["pref_score"] for r in cj_valid],
            "price": [r["price_yuan"] for r in cj_valid],
            "attributes": [
                {"name": "delivery_speed", "values": [r["delivery_speed"] for r in cj_valid]},
                {"name": "quality_trace", "values": [r["quality_trace"] for r in cj_valid]},
                {"name": "service_support", "values": [r["service_support"] for r in cj_valid]},
            ],
        },
        "cjPos": {
            "outcome": [r["pref_score"] for r in cj_pos],
            "price": [r["price_yuan"] for r in cj_pos],
            "attributes": [
                {"name": "delivery_speed", "values": [r["delivery_speed"] for r in cj_pos]},
                {"name": "quality_trace", "values": [r["quality_trace"] for r in cj_pos]},
            ],
        },
        "cjMiss": {
            "outcome": [r["pref_score"] for r in cj_miss],
            "price": [r["price_yuan"] for r in cj_miss],
            "attributes": [
                {"name": "delivery_speed", "values": [r["delivery_speed"] for r in cj_miss]},
                {"name": "quality_trace", "values": [r["quality_trace"] for r in cj_miss]},
            ],
        },
        "surveyHeaders": survey_headers,
        "surveyRows": survey_str_rows,
    }

    js_code = """
const out = {
  up50: weaver.computeHonestPolicyTreeUplift({ ...payload.uValid, splitRatio: 0.5, maxLeaves: 4, costThreshold: 0.20 }),
  up60Lv3: weaver.computeHonestPolicyTreeUplift({ ...payload.uValid, splitRatio: 0.6, maxLeaves: 3, costThreshold: 0.45 }),
  upHighCost: weaver.computeHonestPolicyTreeUplift({ ...payload.uValid, splitRatio: 0.5, maxLeaves: 4, costThreshold: 7.50 }),
  upRev: weaver.computeHonestPolicyTreeUplift({ ...payload.uRev, splitRatio: 0.5, maxLeaves: 4, costThreshold: 0.10 }),
  upStr: weaver.computeHonestPolicyTreeUplift({ ...payload.uStr, splitRatio: 0.5, maxLeaves: 4, costThreshold: 0.15 }),
  upQuick: weaver.computeQuickUpliftQiniFromSurveyRows(payload.surveyRows, payload.surveyHeaders, {
    treatmentCol: 1, outcomeCol: 2, featureCols: [3, 4], costThreshold: 0.15, maxLeaves: 4,
  }),
  cjHc1: weaver.computeConjointPartWorthAndWtp({ ...payload.cjValid, seMode: 'hc1' }),
  cjOls: weaver.computeConjointPartWorthAndWtp({ ...payload.cjValid, seMode: 'ols' }),
  cjCustomRef: weaver.computeConjointPartWorthAndWtp({
    ...payload.cjValid,
    seMode: 'hc1',
    attributes: payload.cjValid.attributes.map((a, idx) => idx === 0 ? { ...a, referenceLevel: '同城半日达' } : a),
  }),
  cjPos: weaver.computeConjointPartWorthAndWtp({ ...payload.cjPos, seMode: 'hc1' }),
  cjMiss: weaver.computeConjointPartWorthAndWtp({ ...payload.cjMiss, seMode: 'ols', alpha: 0.10 }),
  cjSim: weaver.simulateConjointFromAttributes({ seed: 20261127, respondents: 96 }),
  upBooktabs: weaver.buildHonestUpliftBooktabs({ ...payload.uValid, costThreshold: 0.20 }),
  cjBooktabs: weaver.buildConjointPartWorthBooktabs({ ...payload.cjValid, seMode: 'hc1' }),
};
process.stdout.write(JSON.stringify(out));
"""
    fe_bundle = _run_node_weaver(js_code, payload)
    return {
        "fe": fe_bundle,
        "uplift_valid": uplift_valid,
        "uplift_rev": uplift_rev,
        "uplift_str": uplift_str,
        "cj_valid": cj_valid,
        "cj_pos": cj_pos,
        "cj_miss": cj_miss,
    }


@pytest.mark.parametrize(
    "case_key,rows_key,feats,split_r,max_lv,cost_thr",
    [
        ("up50", "uplift_valid", ["age_score", "freq_score", "tenure_months"], 0.5, 4, 0.20),
        ("up60Lv3", "uplift_valid", ["age_score", "freq_score", "tenure_months"], 0.6, 3, 0.45),
        ("upHighCost", "uplift_valid", ["age_score", "freq_score", "tenure_months"], 0.5, 4, 7.50),
        ("upRev", "uplift_rev", ["age_score", "freq_score"], 0.5, 4, 0.10),
        ("upStr", "uplift_str", ["age_score", "freq_score"], 0.5, 4, 0.15),
    ],
)
def test_live_node_9_decimal_parity_honest_uplift_scalars_and_warnings(
    node_wave45_parity_bundle: dict[str, Any],
    case_key: str,
    rows_key: str,
    feats: list[str],
    split_r: float,
    max_lv: int,
    cost_thr: float,
) -> None:
    fe_u = node_wave45_parity_bundle["fe"][case_key]
    py_u = compute_honest_policy_tree_uplift(
        node_wave45_parity_bundle[rows_key],
        "y_repurchase",
        "w_treat",
        feats,
        split_ratio=split_r,
        max_leaves=max_lv,
        cost_threshold=cost_thr,
    )
    assert py_u["n_valid"] == fe_u["nValid"]
    assert py_u["n_train"] == fe_u["nTrain"]
    assert py_u["n_est"] == fe_u["nEst"]
    assert py_u["leaf_count"] == fe_u["leafCount"]
    assert py_u["warning_codes"] == fe_u["warningCodes"]

    for py_k, fe_k in [
        ("overall_ate_train", "overallAteTrain"),
        ("overall_ate_est", "overallAteEst"),
        ("overall_se_est", "seOverallAteEst"),
        ("auuc", "auuc"),
        ("qini_at_30", "qiniAt30"),
        ("top30_lift", "top30Lift"),
        ("targeted_pop_share", "targetedPopShare"),
        ("policy_net_value", "policyNetValue"),
        ("treat_all_net_value", "treatAllNetValue"),
        ("policy_gain_over_treat_all", "policyGainOverTreatAll"),
    ]:
        assert abs(float(py_u[py_k]) - float(fe_u[fe_k])) <= 1e-9, (
            f"{case_key}:{py_k}: py={py_u[py_k]} fe={fe_u[fe_k]}"
        )


@pytest.mark.parametrize(
    "case_key,rows_key,feats,split_r,max_lv,cost_thr",
    [
        ("up50", "uplift_valid", ["age_score", "freq_score", "tenure_months"], 0.5, 4, 0.20),
        ("up60Lv3", "uplift_valid", ["age_score", "freq_score", "tenure_months"], 0.6, 3, 0.45),
        ("upRev", "uplift_rev", ["age_score", "freq_score"], 0.5, 4, 0.10),
        ("upStr", "uplift_str", ["age_score", "freq_score"], 0.5, 4, 0.15),
    ],
)
def test_live_node_9_decimal_parity_honest_uplift_leaf_welch_and_qini_points(
    node_wave45_parity_bundle: dict[str, Any],
    case_key: str,
    rows_key: str,
    feats: list[str],
    split_r: float,
    max_lv: int,
    cost_thr: float,
) -> None:
    fe_u = node_wave45_parity_bundle["fe"][case_key]
    py_u = compute_honest_policy_tree_uplift(
        node_wave45_parity_bundle[rows_key],
        "y_repurchase",
        "w_treat",
        feats,
        split_ratio=split_r,
        max_leaves=max_lv,
        cost_threshold=cost_thr,
    )
    for pl, fl in zip(py_u["leaves"], fe_u["leaves"]):
        assert pl["leaf_id"] == fl["leafId"]
        assert pl["n_train_total"] == fl["nTrainTotal"]
        assert pl["n_est_total"] == fl["nEstTotal"]
        assert pl["recommend_target"] is fl["recommendTarget"]
        for mk in (
            "tauTrain",
            "popShareEst",
            "tauEst",
            "seWelch",
            "dfSatterthwaite",
            "tStat",
            "pValue",
            "ciLower",
            "ciUpper",
            "netGainAfterCost",
        ):
            assert abs(float(pl[mk]) - float(fl[mk])) <= 1e-9, f"{case_key}:{pl['leaf_id']}:{mk}"

    assert len(py_u["qini_curve"]) == len(fe_u["qiniCurve"])
    for pp, fp in zip(py_u["qini_curve"], fe_u["qiniCurve"]):
        for qk in ("targetedFraction", "cumulativeGain", "randomBaselineGain", "netOverRandom"):
            assert abs(float(pp[qk]) - float(fp[qk])) <= 1e-9, f"{case_key}:qini:{qk}"


def test_live_node_9_decimal_parity_quick_uplift_from_survey_rows(
    node_wave45_parity_bundle: dict[str, Any],
) -> None:
    fe_q = node_wave45_parity_bundle["fe"]["upQuick"]
    py_u = compute_honest_policy_tree_uplift(
        node_wave45_parity_bundle["uplift_valid"][:96],
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        cost_threshold=0.15,
        max_leaves=4,
    )
    assert fe_q is not None
    assert fe_q["nValid"] == py_u["n_valid"] == 96
    assert abs(float(fe_q["auuc"]) - float(py_u["auuc"])) <= 1e-9
    assert abs(float(fe_q["top30Lift"]) - float(py_u["top30_lift"])) <= 1e-9
    _assert_wave45_prose_hygiene(fe_q["summaryText"])


@pytest.mark.parametrize(
    "case_key,rows_key,attrs,se_mode,ref_map,alpha",
    [
        ("cjHc1", "cj_valid", ["delivery_speed", "quality_trace", "service_support"], "hc1", None, 0.05),
        ("cjOls", "cj_valid", ["delivery_speed", "quality_trace", "service_support"], "ols", None, 0.05),
        (
            "cjCustomRef",
            "cj_valid",
            ["delivery_speed", "quality_trace", "service_support"],
            "hc1",
            {"delivery_speed": "同城半日达"},
            0.05,
        ),
        ("cjPos", "cj_pos", ["delivery_speed", "quality_trace"], "hc1", None, 0.05),
        ("cjMiss", "cj_miss", ["delivery_speed", "quality_trace"], "ols", None, 0.10),
    ],
)
def test_live_node_9_decimal_parity_conjoint_fit_importance_and_mnl_shares(
    node_wave45_parity_bundle: dict[str, Any],
    case_key: str,
    rows_key: str,
    attrs: list[str],
    se_mode: str,
    ref_map: dict[str, str] | None,
    alpha: float,
) -> None:
    fe_c = node_wave45_parity_bundle["fe"][case_key]
    py_c = compute_conjoint_part_worth_and_wtp(
        node_wave45_parity_bundle[rows_key],
        "pref_score",
        attribute_vars=attrs,
        price_var="price_yuan",
        se_mode=se_mode,
        reference_levels=ref_map,
        alpha=alpha,
    )
    assert py_c["n_valid"] == fe_c["nValid"]
    assert py_c["excluded_missing_count"] == fe_c["excludedMissingCount"]
    assert py_c["price_slope_valid"] is fe_c["priceSlopeValid"]
    assert py_c["wtp_valid"] is fe_c["wtpValid"]
    assert py_c["warning_codes"] == fe_c["warningCodes"]

    for py_k, fe_k in [
        ("r_squared", "rSquared"),
        ("adj_r_squared", "adjRSquared"),
        ("intercept_at_mean_price", "interceptAtMeanPrice"),
        ("intercept_raw", "interceptRaw"),
        ("price_slope", "priceSlope"),
        ("se_price_slope", "sePriceSlope"),
        ("t_price_slope", "tPriceSlope"),
        ("p_price_slope", "pPriceSlope"),
        ("ci_lower_price_slope", "ciLowerPriceSlope"),
        ("ci_upper_price_slope", "ciUpperPriceSlope"),
        ("total_utility_range", "totalUtilityRange"),
    ]:
        assert abs(float(py_c[py_k]) - float(fe_c[fe_k])) <= 1e-9, (
            f"{case_key}:{py_k}: py={py_c[py_k]} fe={fe_c[fe_k]}"
        )

    for pi, fi in zip(py_c["attribute_importance"], fe_c["attributeImportance"]):
        assert abs(float(pi["utilityRange"]) - float(fi["utilityRange"])) <= 1e-9
        assert abs(float(pi["relativeImportancePct"]) - float(fi["relativeImportancePct"])) <= 1e-9

    for ps, fs in zip(py_c["market_scenarios"], fe_c["marketScenarios"]):
        assert abs(float(ps["predictedUtility"]) - float(fs["predictedUtility"])) <= 1e-9
        assert abs(float(ps["sharePct"]) - float(fs["sharePct"])) <= 1e-9


@pytest.mark.parametrize(
    "case_key,rows_key,attrs,se_mode,ref_map,alpha",
    [
        ("cjHc1", "cj_valid", ["delivery_speed", "quality_trace", "service_support"], "hc1", None, 0.05),
        ("cjOls", "cj_valid", ["delivery_speed", "quality_trace", "service_support"], "ols", None, 0.05),
        (
            "cjCustomRef",
            "cj_valid",
            ["delivery_speed", "quality_trace", "service_support"],
            "hc1",
            {"delivery_speed": "同城半日达"},
            0.05,
        ),
        ("cjPos", "cj_pos", ["delivery_speed", "quality_trace"], "hc1", None, 0.05),
        ("cjMiss", "cj_miss", ["delivery_speed", "quality_trace"], "ols", None, 0.10),
    ],
)
def test_live_node_9_decimal_parity_conjoint_level_partworths_and_delta_wtp(
    node_wave45_parity_bundle: dict[str, Any],
    case_key: str,
    rows_key: str,
    attrs: list[str],
    se_mode: str,
    ref_map: dict[str, str] | None,
    alpha: float,
) -> None:
    fe_c = node_wave45_parity_bundle["fe"][case_key]
    py_c = compute_conjoint_part_worth_and_wtp(
        node_wave45_parity_bundle[rows_key],
        "pref_score",
        attribute_vars=attrs,
        price_var="price_yuan",
        se_mode=se_mode,
        reference_levels=ref_map,
        alpha=alpha,
    )
    assert len(py_c["level_part_worths"]) == len(fe_c["levelPartWorths"])
    for pr, fr in zip(py_c["level_part_worths"], fe_c["levelPartWorths"]):
        assert pr["levelLabel"] == fr["levelLabel"]
        assert pr["isReference"] is fr["isReference"]
        for mk in ("partWorth", "sePartWorth", "tStat", "pValue", "ciLower", "ciUpper", "deltaFromRef"):
            assert abs(float(pr[mk]) - float(fr[mk])) <= 1e-9, f"{case_key}:{pr['levelLabel']}:{mk}"
        if py_c["wtp_valid"]:
            for wk in ("wtp", "seWtp", "ciLowerWtp", "ciUpperWtp"):
                assert abs(float(pr[wk]) - float(fr[wk])) <= 1e-8, f"{case_key}:{pr['levelLabel']}:{wk}"
        else:
            assert pr["wtp"] is None and fr["wtp"] is None


def test_live_node_conjoint_simulation_and_booktabs_builders_hygiene(
    node_wave45_parity_bundle: dict[str, Any],
) -> None:
    fe_sim = node_wave45_parity_bundle["fe"]["cjSim"]
    fe_up_bt = node_wave45_parity_bundle["fe"]["upBooktabs"]
    fe_cj_bt = node_wave45_parity_bundle["fe"]["cjBooktabs"]
    assert fe_sim["simulated"] is True
    assert fe_sim["nProfiles"] == 96
    assert fe_sim["priceSlopeValid"] is True
    assert sum(x["riPct"] for x in fe_sim["relativeImportance"]) == pytest.approx(100.0, abs=1e-9)
    _assert_wave45_prose_hygiene(fe_sim["summaryText"])
    _assert_wave45_prose_hygiene(fe_up_bt["nonCausalInterpretation"])
    _assert_wave45_prose_hygiene(fe_cj_bt["nonCausalInterpretation"])
    assert "\\toprule" in fe_up_bt["latexBooktabs"] and "\\bottomrule" in fe_up_bt["latexBooktabs"]
    assert "\\toprule" in fe_cj_bt["latexBooktabs"] and "\\bottomrule" in fe_cj_bt["latexBooktabs"]


# ============================================================================
# Section E (8 cases): Pure-Vector Zero-Overlap SVG Round-Trip (#25 & #26)
# ============================================================================


def _assert_clean_vector_svg(plot_out: dict[str, Any]) -> None:
    svg = plot_out["svg"]
    assert "<svg" in svg and "</svg>" in svg
    assert "<image" not in svg.lower()
    assert plot_out["audit"]["passed"] is True, f"Plot audit failed: {plot_out['audit']}"
    svg_no_style = SVG_STYLE_TAG_RE.sub("", svg)
    assert FORBIDDEN_BRACKETS_RE.search(svg_no_style) is None
    assert BANNED_TECH_RE.search(svg_no_style) is None


def test_svg_plot_25_honest_uplift_qini_direct_valid_4leaf_receipt() -> None:
    res = compute_honest_policy_tree_uplift(
        _make_uplift_rows(160, heterogeneous=True),
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        cost_threshold=0.20,
    )
    plot_res = plot_honest_uplift_qini_policy_curve(res)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_25_honest_uplift_qini_direct_negative_auuc_and_high_cost() -> None:
    res = compute_honest_policy_tree_uplift(
        _make_uplift_rows(140, heterogeneous=True, reverse_est_tau=True),
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        cost_threshold=5.0,
    )
    plot_res = plot_honest_uplift_qini_policy_curve(res)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_25_snapshot_auto_dispatch_roundtrip_from_registered_result() -> None:
    sb = _make_uplift_sandbox(140, heterogeneous=True)
    rec = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"], cost_threshold=0.20
    ).data
    script, data_payload = build_snapshot_plot_script(rec, chart_kind="auto")
    assert "plot_honest_uplift_qini_policy_curve" in script
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_25_snapshot_explicit_honest_uplift_qini_kind_roundtrip() -> None:
    sb = _make_uplift_sandbox(120, heterogeneous=True)
    rec = sb.compute_honest_policy_tree_uplift(
        "y_repurchase", "w_treat", ["age_score", "freq_score"]
    ).data
    script, data_payload = build_snapshot_plot_script(
        rec, chart_kind="honest_uplift_qini_policy_curve"
    )
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_26_conjoint_partworth_wtp_direct_valid_receipt() -> None:
    res = compute_conjoint_part_worth_and_wtp(
        _make_conjoint_rows(n_reps=3, price_slope_true=-0.08, noise_scale=0.10),
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    plot_res = plot_conjoint_partworth_wtp_market_share(res)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_26_conjoint_partworth_wtp_direct_positive_price_circuit_breaker() -> None:
    res = compute_conjoint_part_worth_and_wtp(
        _make_conjoint_rows(n_reps=3, price_slope_true=0.05, noise_scale=0.08),
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace", "service_support"],
        price_var="price_yuan",
    )
    plot_res = plot_conjoint_partworth_wtp_market_share(res)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_26_snapshot_auto_dispatch_roundtrip_from_conjoint_receipt() -> None:
    sb = _make_conjoint_sandbox(n_reps=3, price_slope_true=-0.08, noise_scale=0.10)
    rec = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace", "service_support"], "price_yuan"
    ).data
    script, data_payload = build_snapshot_plot_script(rec, chart_kind="auto")
    assert "plot_conjoint_partworth_wtp_market_share" in script
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


def test_svg_plot_26_snapshot_explicit_conjoint_partworth_wtp_kind_roundtrip() -> None:
    sb = _make_conjoint_sandbox(n_reps=3, price_slope_true=-0.08, noise_scale=0.10)
    rec = sb.compute_conjoint_part_worth_and_wtp(
        "pref_score", ["delivery_speed", "quality_trace"], "price_yuan"
    ).data
    script, data_payload = build_snapshot_plot_script(
        rec, chart_kind="conjoint_partworth_wtp_market_share"
    )
    plot_res = execute_sandbox_plot(script, data_payload)
    _assert_clean_vector_svg(plot_res)


# ============================================================================
# Section F (+38 cases -> 180 total): Deep Interpolation, Sanitization & Replay
# ============================================================================


@pytest.mark.parametrize("decile", [round(0.1 * k, 1) for k in range(11)])
def test_honest_uplift_qini_grid_contains_every_decile_and_matches_piecewise_knots(
    decile: float,
) -> None:
    res = compute_honest_policy_tree_uplift(
        _make_uplift_rows(160, heterogeneous=True),
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score", "tenure_months"],
        cost_threshold=0.20,
    )
    pt = next(
        (p for p in res["qini_curve"] if abs(p["targeted_fraction"] - decile) <= 1e-9),
        None,
    )
    assert pt is not None
    assert pt["net_over_random"] == pytest.approx(
        pt["cumulative_gain"] - pt["random_baseline"], abs=1e-12
    )
    assert pt["random_baseline"] == pytest.approx(
        decile * res["qini_curve"][-1]["cumulative_gain"], abs=1e-12
    )


@pytest.mark.parametrize(
    "dirty_lbl",
    [
        "【核心指标】月度复购增量",
        "「定向补贴」干预触达",
        "『受访者』活跃评分",
        "{括号清洗}入驻时长",
    ],
)
def test_honest_uplift_sanitizes_forbidden_brackets_from_variable_and_feature_labels(
    dirty_lbl: str,
) -> None:
    rows = _make_uplift_rows(80, heterogeneous=True)
    res = compute_honest_policy_tree_uplift(
        rows,
        "y_repurchase",
        "w_treat",
        ["age_score", "freq_score"],
        outcome_label=dirty_lbl,
        treatment_label=dirty_lbl,
        feature_labels=[dirty_lbl, "活跃度"],
    )
    _assert_wave45_prose_hygiene(res["summary"])
    _assert_wave45_prose_hygiene(res["outcome_label"])
    _assert_wave45_prose_hygiene(res["treatment_label"])
    for fn in res["feature_names"]:
        assert FORBIDDEN_BRACKETS_RE.search(fn) is None


@pytest.mark.parametrize(
    "dirty_lv",
    [
        "【标准档】次日达",
        "「进阶档」半日达",
        "『尊享档』即时达",
        "{特惠档}预约达",
    ],
)
def test_conjoint_sanitizes_forbidden_brackets_from_attribute_and_level_labels(
    dirty_lv: str,
) -> None:
    rows = _make_conjoint_rows(n_reps=2, price_slope_true=-0.08, noise_scale=0.05)
    for r in rows:
        if r["delivery_speed"] == "次日标准达":
            r["delivery_speed"] = dirty_lv
    res = compute_conjoint_part_worth_and_wtp(
        rows,
        "pref_score",
        attribute_vars=["delivery_speed", "quality_trace"],
        price_var="price_yuan",
        outcome_label="【偏好】综合打分",
        price_label="「零售」单价",
    )
    _assert_wave45_prose_hygiene(res["summary"])
    assert FORBIDDEN_BRACKETS_RE.search(res["outcome_label"]) is None
    assert FORBIDDEN_BRACKETS_RE.search(res["price_label"]) is None
    for rw in res["level_part_worths"]:
        assert FORBIDDEN_BRACKETS_RE.search(rw["level_label"]) is None


@pytest.mark.parametrize(
    "levels_in,expected_order",
    [
        (["100", "20", "5"], ["5", "20", "100"]),
        (["2.5", "0.5", "1.5"], ["0.5", "1.5", "2.5"]),
        (["丙档", "甲档", "乙档"], ["丙档", "乙档", "甲档"]),
    ],
)
def test_conjoint_numeric_vs_codepoint_deterministic_level_ordering(
    levels_in: list[str],
    expected_order: list[str],
) -> None:
    y_vec = [round(5.0 - 0.06 * (20.0 + 10.0 * (i % 4) - 35.0) + 0.3 * (i % 3) + 0.05 * math.sin(i), 5) for i in range(48)]
    p_vec = [20.0 + 10.0 * (i % 4) for i in range(48)]
    a_vals = [levels_in[i % 3] for i in range(48)]
    res = compute_conjoint_part_worth_and_wtp(
        outcome_vec=y_vec,
        price_vec=p_vec,
        attributes=[{"name": "测试属性", "values": a_vals}],
    )
    assert [r["level_label"] for r in res["level_part_worths"]] == expected_order


@pytest.mark.parametrize(
    "scenario_kind,expected_diag",
    [
        ("uplift_high_cost", "UPLIFT_NO_LEAF_EXCEEDS_COST"),
        ("uplift_neg_auuc", "UPLIFT_QINI_AUUC_NONPOSITIVE"),
        ("uplift_single_root", "UPLIFT_SINGLE_ROOT_NO_SPLIT"),
        ("conjoint_pos_price", "CONJOINT_PRICE_SLOPE_NONNEGATIVE"),
        ("conjoint_low_r2", "CONJOINT_LOW_EXPLANATORY_FIT"),
    ],
)
def test_autonomous_research_milestone_pause_and_resume_replay_across_all_5_wave45_warnings(
    scenario_kind: str,
    expected_diag: str,
) -> None:
    if scenario_kind == "uplift_high_cost":
        sb_p = _make_uplift_sandbox(80, heterogeneous=True)
        sb_r = _make_uplift_sandbox(80, heterogeneous=True)
        spec = {
            "name": "compute_honest_policy_tree_uplift",
            "args": {"outcome": "y_repurchase", "treatment": "w_treat", "feature_vars": ["age_score", "freq_score"], "cost_threshold": 9.0},
        }
    elif scenario_kind == "uplift_neg_auuc":
        sb_p = _make_uplift_sandbox(120, heterogeneous=True, reverse_est_tau=True)
        sb_r = _make_uplift_sandbox(120, heterogeneous=True, reverse_est_tau=True)
        spec = {
            "name": "compute_honest_policy_tree_uplift",
            "args": {"outcome": "y_repurchase", "treatment": "w_treat", "feature_vars": ["age_score", "freq_score"], "cost_threshold": 0.1},
        }
    elif scenario_kind == "uplift_single_root":
        flat_qs = [
            {"id": "w_treat", "variable": "w_treat", "text": "分组", "type": "number"},
            {"id": "y_repurchase", "variable": "y_repurchase", "text": "复购", "type": "number"},
            {"id": "age_score", "variable": "age_score", "text": "年龄", "type": "number"},
            {"id": "freq_score", "variable": "freq_score", "text": "活跃分", "type": "number"},
        ]
        flat_rows = [
            {
                "answers": {
                    "w_treat": i % 2,
                    "y_repurchase": 3.0 + 0.5 * (i % 2),
                    "age_score": float(20 + (i % 15)),
                    "freq_score": float(1 + (i % 7)),
                },
                "visibility": {"w_treat": True, "y_repurchase": True, "age_score": True, "freq_score": True},
            }
            for i in range(60)
        ]
        sb_p = build_inline_sandbox(title="单根测试P", questions=flat_qs, rows=flat_rows)
        sb_r = build_inline_sandbox(title="单根测试R", questions=flat_qs, rows=flat_rows)
        spec = {
            "name": "compute_honest_policy_tree_uplift",
            "args": {"outcome": "y_repurchase", "treatment": "w_treat", "feature_vars": ["age_score", "freq_score"], "cost_threshold": 0.1},
        }
    elif scenario_kind == "conjoint_pos_price":
        sb_p = _make_conjoint_sandbox(n_reps=3, price_slope_true=0.06, noise_scale=0.05)
        sb_r = _make_conjoint_sandbox(n_reps=3, price_slope_true=0.06, noise_scale=0.05)
        spec = {
            "name": "compute_conjoint_part_worth_and_wtp",
            "args": {"outcome": "pref_score", "attribute_vars": ["delivery_speed", "quality_trace"], "price_var": "price_yuan"},
        }
    else:
        sb_p = _make_conjoint_sandbox(n_reps=4, price_slope_true=-0.02, noise_scale=5.50)
        sb_r = _make_conjoint_sandbox(n_reps=4, price_slope_true=-0.02, noise_scale=5.50)
        spec = {
            "name": "compute_conjoint_part_worth_and_wtp",
            "args": {"outcome": "pref_score", "attribute_vars": ["delivery_speed", "quality_trace"], "price_var": "price_yuan"},
        }

    saved: dict[str, Any] = {}

    def _save_cp(state: dict[str, Any], milestone: dict[str, Any], phase: str, iteration: int) -> None:
        saved["state"] = state

    paused = asyncio.run(
        execute_autonomous_research_core(
            project_id=f"proj-{scenario_kind}",
            goal="核验异质性靶向与联合定价诊断门禁",
            geography="华东县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb_p,
            dataset_title="诊断门禁样本",
            provider=_MockWave45MilestoneProvider(spec),
            save_checkpoint=_save_cp,
        )
    )
    assert paused["status"] == "awaiting_milestone"
    assert expected_diag in paused["pendingMilestone"]["detectedDiagnostics"]

    resumed = asyncio.run(
        execute_autonomous_research_core(
            project_id=f"proj-{scenario_kind}",
            goal="核验异质性靶向与联合定价诊断门禁",
            geography="华东县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated",
            max_tool_calls=18,
            sandbox=sb_r,
            dataset_title="诊断门禁样本",
            provider=_MockWave45MilestoneProvider(None),
            resume_state=saved["state"],
            steering_note="已审阅诊断预警，按稳健规范客观披露。",
        )
    )
    assert resumed["status"] == "completed"
    assert len(resumed["registeredResults"]) >= 1


@pytest.mark.parametrize("mode", ["uplift_only", "conjoint_only", "empty_default", "uplift_with_high_cost"])
def test_run_grand_finals_empirical_suite_partial_wave45_modes(mode: str) -> None:
    if mode == "uplift_only":
        sb = _make_uplift_sandbox(100, heterogeneous=True)
        out = run_grand_finals_empirical_suite(
            sb,
            uplift_outcome="y_repurchase",
            uplift_treatment="w_treat",
            uplift_features=["age_score", "freq_score"],
        )
        assert len(out["exhibits"]) == 26
        assert out["exhibits"]["honest_uplift_qini"] is not None
        assert out["exhibits"]["conjoint_partworth_wtp"] is None
    elif mode == "conjoint_only":
        sb = _make_conjoint_sandbox(n_reps=3)
        out = run_grand_finals_empirical_suite(
            sb,
            conjoint_pw_outcome="pref_score",
            conjoint_pw_attributes=["delivery_speed", "quality_trace"],
            conjoint_pw_price="price_yuan",
        )
        assert len(out["exhibits"]) == 26
        assert out["exhibits"]["honest_uplift_qini"] is None
        assert out["exhibits"]["conjoint_partworth_wtp"] is not None
    elif mode == "uplift_with_high_cost":
        sb = _make_uplift_sandbox(100, heterogeneous=True)
        out = run_grand_finals_empirical_suite(
            sb,
            uplift_outcome="y_repurchase",
            uplift_treatment="w_treat",
            uplift_features=["age_score", "freq_score"],
            uplift_cost_threshold=8.0,
        )
        assert out["exhibits"]["honest_uplift_qini"]["targeted_leaf_count"] == 0
    else:
        sb = _make_uplift_sandbox(60)
        out = run_grand_finals_empirical_suite(sb)
        assert len(out["exhibits"]) == 12


@pytest.mark.parametrize("seed_val,resp_n", [(20261127, 72), (20261128, 108), (20261129, 144)])
def test_live_node_compute_quick_conjoint_from_design_matches_python_partworth_engine(
    seed_val: int,
    resp_n: int,
) -> None:
    fe_q = _run_node_weaver(
        "const sim = weaver.computeQuickConjointWtpFromDesign(['配送时效', '溯源保障', '专属售后'], "
        "{ seed: payload.seed, respondents: payload.n });\n"
        "process.stdout.write(JSON.stringify(sim));",
        {"seed": seed_val, "n": resp_n},
    )
    assert fe_q["simulated"] is True
    assert fe_q["nProfiles"] == resp_n
    assert sum(x["riPct"] for x in fe_q["relativeImportance"]) == pytest.approx(100.0, abs=1e-9)
    _assert_wave45_prose_hygiene(fe_q["summaryText"])


@pytest.mark.parametrize(
    "method_kind",
    ["uplift_strong", "conjoint_strong", "conjoint_pos_strong", "uplift_zero_cost"],
)
def test_extreme_significance_never_formats_zero_p_value_in_wave45_outputs(
    method_kind: str,
) -> None:
    if method_kind.startswith("uplift"):
        cost = 0.0 if method_kind == "uplift_zero_cost" else 0.25
        res = compute_honest_policy_tree_uplift(
            _make_uplift_rows(200, heterogeneous=True, noise_scale=0.02),
            "y_repurchase",
            "w_treat",
            ["age_score", "freq_score"],
            cost_threshold=cost,
        )
    else:
        slope = 0.12 if "pos" in method_kind else -0.12
        res = compute_conjoint_part_worth_and_wtp(
            _make_conjoint_rows(n_reps=5, price_slope_true=slope, noise_scale=0.02),
            "pref_score",
            attribute_vars=["delivery_speed", "quality_trace", "service_support"],
            price_var="price_yuan",
        )
    assert ZERO_P_RE.search(res["non_causal_note"]) is None
    for row in res["rows"]:
        for cell in row:
            assert ZERO_P_RE.search(cell) is None
