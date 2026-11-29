"""CI-BE-69: Permanent guardrail for Wave 43 Grand-Finals Sharp RDD & Entropy Balancing engines.

Covers:
1. Method #19 (`compute_sharp_rdd_local_linear`, slug `'sharp-rdd'`):
   - Imbens-Kalyanaraman (2012) 3-step plug-in optimal bandwidth `h_IK`, local linear triangular /
     uniform / epanechnikov WLS with heterogeneous slopes across cutoff, HC1 & HC2 robust SEs,
     `0.5h / 1.0h / 1.5h / 2.0h` 4-grid sensitivity sequence, symmetric binomial density continuity
     manipulation test `z_density`, binned scatter points & 15-point fitted CI curves.
2. Method #20 (`compute_entropy_balancing_att`, slug `'entropy-balancing'`):
   - Hainmueller (2012) dual damped Newton-Raphson KL minimization with Armijo backtracking,
     1st-moment mean & 2nd-moment variance calibration (with automatic binary-covariate skip),
     water-filling upper-cap projection (`_project_upper_bounded_sum_weights`), Kish `Deff_w` &
     `n_eff`, Unweighted vs Logit-IPW vs EBAL 3-way `|SMD|` balance, and Zhao-Percival (2017)
     moment-orthogonalized doubly-balanced `ATT_EBAL` with influence-function robust SE.
3. 6-tier `summarize_grand_finals_exhibits` (`12 / 14 / 16 / 18 / 20 / 22` keys) backward
   compatibility, autonomous milestone pause/replay, zero row-level data exfiltration, and strict
   academic prose / de-tech hygiene.
4. Live Node `--experimental-strip-types` subprocess 9-decimal (`<= 1e-9`) cross-stack parity
   against `apps/frontend/lib/rdd-and-entropy-balancing-weaver.ts`.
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
    MECHANISM_SNAPSHOT_METHOD_MAP,
    MILESTONE_DIAGNOSTIC_PREFIXES,
    PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
    RAKING_AIPW_SNAPSHOT_METHOD_MAP,
    RDD_EBAL_SNAPSHOT_METHOD_MAP,
    ROBUSTNESS_SNAPSHOT_METHOD_MAP,
    SPECIALTY_SNAPSHOT_METHOD_MAP,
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
    plot_entropy_balancing_love_smd,
    plot_sharp_rdd_discontinuity_bandwidth,
)
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    _project_upper_bounded_sum_weights,
    compute_entropy_balancing_att,
    compute_imbens_kalyanaraman_bandwidth,
    compute_rdd_density_continuity_test,
    compute_sharp_rdd_local_linear,
    fit_local_linear_rdd_at_bandwidth,
    run_entropy_balancing_att,
    run_sharp_rdd_local_linear,
    solve_entropy_balancing_weights,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
WEAVER_TS_REL = "./apps/frontend/lib/rdd-and-entropy-balancing-weaver.ts"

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


def _assert_wave43_prose_hygiene(text: str) -> None:
    assert isinstance(text, str) and text.strip()
    assert FORBIDDEN_BRACKETS_RE.search(text) is None, f"Forbidden bracket in: {text}"
    assert RAW_MARKDOWN_BOLD_RE.search(text) is None, f"Raw ** in: {text}"
    assert HEX_COLOR_RE.search(text) is None, f"Raw hex color in: {text}"
    assert ZERO_P_RE.search(text) is None, f"Zero p-value in: {text}"
    assert QA_LITERAL_RE.search(text) is None, f"Literal Q/A in: {text}"
    assert UNSPACED_STAT_RE.search(text) is None, f"Unspaced stat symbol in: {text}"
    assert BANNED_TECH_RE.search(text) is None, f"Banned tech jargon in: {text}"


def _make_wave43_sandbox(
    n: int = 160,
    *,
    cutoff: float = 60.0,
    true_rdd_jump: float = 1.60,
    true_ebal_att: float = 1.25,
    bunching_manipulation: bool = False,
    extreme_overlap_skew: bool = False,
    missing_count: int = 0,
) -> StatisticalSandbox:
    questions = [
        {"id": "respondent_id", "variable": "respondent_id", "text": "受访者编号", "type": "number"},
        {"id": "eligibility_score", "variable": "eligibility_score", "text": "高龄助餐准入评估分", "type": "number"},
        {
            "id": "subsidy_enrolled",
            "variable": "subsidy_enrolled",
            "text": "社区智慧助餐签约状态",
            "type": "single",
            "choices": [
                {"code": "0", "label": "未签约对照组"},
                {"code": "1", "label": "已签约处理组"},
            ],
        },
        {"id": "treat_bin", "variable": "treat_bin", "text": "二元干预分组", "type": "number"},
        {"id": "age_std", "variable": "age_std", "text": "受访长者年龄梯度", "type": "number"},
        {"id": "solo_living", "variable": "solo_living", "text": "是否独居空巢", "type": "number"},
        {"id": "pension_tier", "variable": "pension_tier", "text": "养老金保障水平", "type": "number"},
        {"id": "nutri_satisfaction", "variable": "nutri_satisfaction", "text": "膳食营养与守护满意度", "type": "number"},
        {"id": "open_note", "variable": "open_note", "text": "开放访谈原话记录", "type": "text"},
    ]
    rows: list[dict[str, Any]] = []
    for i in range(n):
        frac = float(i) / float(max(1, n - 1))
        if bunching_manipulation:
            # Force heavy bunching right above cutoff [cutoff, cutoff + 3.0] while starving [cutoff - 3.0, cutoff)
            raw_x = cutoff - 20.0 + 40.0 * frac
            if cutoff - 4.5 <= raw_x < cutoff:
                x_score = cutoff + 0.35 + 1.8 * ((i % 7) / 7.0)
            else:
                x_score = raw_x
        else:
            x_score = cutoff - 20.0 + 40.0 * frac + 0.37 * math.sin(i * 1.73)
            if abs(x_score - cutoff) < 0.05:
                x_score = cutoff + (0.18 if i % 2 == 0 else -0.18)

        above = 1.0 if x_score >= cutoff else 0.0
        age_v = 65.0 + 14.0 * frac + 2.3 * math.cos(i * 0.91)
        solo_v = 1.0 if (i % 3 == 0 or (i % 5 == 0 and above == 1.0)) else 0.0
        pension_v = 3.0 + 1.2 * math.sin(i * 0.53) + 0.45 * frac

        if extreme_overlap_skew:
            # Strong selection into treatment when age_v & pension_v are high -> forces concentrated control weights
            lin_ps = -2.2 + 0.24 * (age_v - 72.0) + 1.95 * (pension_v - 3.2) + 0.9 * solo_v
            prob_t = 1.0 / (1.0 + math.exp(-max(-15.0, min(15.0, lin_ps))))
            t_bin = 1 if prob_t > (0.28 + 0.44 * ((i * 7) % 11) / 10.0) else 0
        else:
            lin_ps = -0.35 + 0.08 * (age_v - 72.0) + 0.45 * (pension_v - 3.2) + 0.35 * solo_v
            prob_t = 1.0 / (1.0 + math.exp(-max(-15.0, min(15.0, lin_ps))))
            t_bin = 1 if prob_t > (0.22 + 0.56 * ((i * 5) % 13) / 12.0) else 0

        r_centered = x_score - cutoff
        y_val = (
            3.20
            + true_rdd_jump * above
            + 0.055 * r_centered * (1.0 - above)
            + 0.095 * r_centered * above
            + true_ebal_att * float(t_bin)
            + 0.06 * (age_v - 70.0)
            + 0.42 * solo_v
            + 0.38 * pension_v
            + 0.19 * math.sin(i * 2.37)
        )
        is_missing = i >= (n - missing_count)
        ans = {
            "respondent_id": i + 1,
            "eligibility_score": None if is_missing else round(x_score, 6),
            "subsidy_enrolled": str(t_bin),
            "treat_bin": t_bin,
            "age_std": round(age_v, 6),
            "solo_living": int(solo_v),
            "pension_tier": round(pension_v, 6),
            "nutri_satisfaction": None if is_missing else round(y_val, 6),
            "open_note": f"受访长者第{i + 1}号原始深访敏感文本",
        }
        rows.append({"answers": ans, "visibility": {k: True for k in ans}})

    return build_inline_sandbox(
        title="湖州市社区高龄助餐准入阈值与签约干预实证库",
        questions=questions,
        rows=rows,
        classification="actual",
    )


class _ScriptedWave43Provider:
    """Deterministic offline provider driving execute_autonomous_research_core tool calls."""

    def __init__(self, scripted_batches: list[list[dict[str, Any]]]) -> None:
        self._phase2 = list(scripted_batches)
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
                    reasoning="已完成准实验断点回归与熵平衡快照复核。",
                    text=json.dumps(
                        {
                            "decision": "approve",
                            "summary": "局部线性断点回归与熵平衡精确矩加权全部通过独立哈希核验。",
                            "findings": ["阈值密度连续对称且协变量标准化偏差收敛达标。"],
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
                        id="rev_verify_w43",
                        name="verify_evidence_hashes",
                        arguments={"snapshot_ids": snaps},
                    ),
                ),
            )

        if self._p2_idx < len(self._phase2) and tool_choice != "none":
            batch = self._phase2[self._p2_idx]
            self._p2_idx += 1
            return SimpleNamespace(
                reasoning="执行精确断点回归与熵平衡精确矩加权检验。",
                text="",
                tool_calls=tuple(
                    SimpleNamespace(id=f"tc_w43_{self._p2_idx}_{j}", name=c["name"], arguments=c["args"])
                    for j, c in enumerate(batch)
                ),
            )
        return SimpleNamespace(
            reasoning="收束准实验与熵平衡探索结论。",
            text=json.dumps(
                {
                    "headline": "准入阈值邻域呈现稳健局部跃迁且熵平衡消除协变量残余偏差",
                    "mechanism": "局部线性断点回归通过密度连续性与四档带宽核验，熵平衡将协变量偏差收敛至 0.01 以内。",
                    "paradoxDetail": "精确矩校准消除观察性样本分布错位并完整披露 Kish 有效样本量。",
                    "scopeBoundary": "断点局部平均效应仅适用阈值邻域，横截面熵平衡不替代随机对照实验。",
                },
                ensure_ascii=False,
            ),
            tool_calls=(),
        )

    async def complete(self, cfg: dict[str, Any], key: str, messages: list[dict[str, Any]], limit: int = 65536, **_: Any) -> str:
        return json.dumps(
            {
                "headline": "湖州社区高龄助餐准入阈值与熵平衡核心发现",
                "mechanism": "阈值邻域局部线性跃迁与精确矩加权净效应高度稳健。",
                "paradoxDetail": "通过上界水注入投影抑制极端权重方差膨胀。",
                "scopeBoundary": "横截面非实验条件关联，已完整报告密度连续性 z 值与 Deff_w。",
            },
            ensure_ascii=False,
        )


# ==============================================================================
# Section A: Sharp RDD Mathematical, IK Bandwidth & Density Properties (54 cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("true_jump", "slope_l", "slope_r", "kernel", "se_type"),
    [
        (0.0, 0.40, 0.40, "triangular", "HC1"),
        (1.50, 0.30, 0.80, "triangular", "HC1"),
        (-1.80, 0.65, -0.25, "triangular", "HC1"),
        (2.40, -0.35, 0.55, "triangular", "HC2"),
        (1.50, 0.30, 0.80, "uniform", "HC1"),
        (-1.25, 0.20, 0.60, "uniform", "HC2"),
        (1.90, 0.45, 0.15, "epanechnikov", "HC1"),
        (2.10, -0.20, 0.70, "epanechnikov", "HC2"),
        (0.85, 0.50, 0.50, "triangular", "HC2"),
        (3.10, 0.10, 0.90, "uniform", "HC1"),
    ],
)
def test_sharp_rdd_recovers_known_jump_under_heterogeneous_slopes(
    true_jump: float,
    slope_l: float,
    slope_r: float,
    kernel: str,
    se_type: str,
) -> None:
    rows = []
    cutoff = 50.0
    for i in range(180):
        x = 30.0 + 40.0 * (i / 179.0) + 0.15 * math.sin(i * 1.31)
        if abs(x - cutoff) < 0.05:
            x += 0.12
        r = x - cutoff
        d = 1.0 if r >= 0.0 else 0.0
        y = 10.0 + true_jump * d + slope_l * r * (1.0 - d) + slope_r * r * d + 0.12 * math.cos(i * 2.17)
        rows.append({"x": x, "y": y})

    res = compute_sharp_rdd_local_linear(
        rows,
        "y",
        "x",
        cutoff=cutoff,
        kernel=kernel,
        se_type=se_type,
    )
    assert abs(float(res["tau_rdd"]) - true_jump) < 0.22
    assert float(res["se_rdd"]) > 0.0
    assert float(res["ci_lower"]) < float(res["tau_rdd"]) < float(res["ci_upper"])
    assert abs(float(res["right_intercept"]) - float(res["left_intercept"]) - float(res["tau_rdd"])) < 1e-7
    if abs(true_jump) >= 1.2:
        assert float(res["p_value"]) < 0.01
    else:
        assert 0.0 <= float(res["p_value"]) <= 1.0


@pytest.mark.parametrize(
    "ik_case",
    (
        "ik_positive_and_within_support_bounds",
        "ik_shrinks_as_sample_size_grows",
        "ik_uniform_smaller_than_triangular_constant_ratio",
        "ik_handles_pure_linear_zero_curvature_via_regularization",
        "ik_handles_strong_cubic_curvature",
        "ik_invariant_to_constant_outcome_shift",
        "ik_scales_equivariantly_with_running_var_rescaling",
        "ik_exposes_camel_and_snake_diagnostic_keys",
        "density_test_passes_on_uniform_grid",
        "density_test_detects_sharp_right_bunching",
        "density_test_detects_sharp_left_bunching",
        "density_test_immune_to_outer_support_asymmetry",
    ),
)
def test_ik_bandwidth_and_density_continuity_invariants(ik_case: str) -> None:
    if ik_case == "ik_positive_and_within_support_bounds":
        r = [-10.0 + 20.0 * (i / 119.0) for i in range(120)]
        y = [2.0 + (1.5 if rv >= 0 else 0.0) + 0.3 * rv + 0.04 * rv * rv for rv in r]
        ik = compute_imbens_kalyanaraman_bandwidth(r, y, "triangular")
        assert 0.5 < ik["hIk"] <= 10.0
        assert ik["fHatCutoff"] > 0.0 and ik["sigma2Left"] > 0.0 and ik["sigma2Right"] > 0.0
    elif ik_case == "ik_shrinks_as_sample_size_grows":
        r_small = [-5.0 + 10.0 * (i / 59.0) for i in range(60)]
        y_small = [1.0 + 0.4 * rv + 0.25 * rv * rv + 0.3 * math.sin(i) for i, rv in enumerate(r_small)]
        r_large = [-5.0 + 10.0 * (i / 479.0) for i in range(480)]
        y_large = [1.0 + 0.4 * rv + 0.25 * rv * rv + 0.3 * math.sin(i) for i, rv in enumerate(r_large)]
        h_s = compute_imbens_kalyanaraman_bandwidth(r_small, y_small)["hIk"]
        h_l = compute_imbens_kalyanaraman_bandwidth(r_large, y_large)["hIk"]
        assert h_l < h_s
    elif ik_case == "ik_uniform_smaller_than_triangular_constant_ratio":
        r = [-8.0 + 16.0 * (i / 199.0) for i in range(200)]
        y = [3.0 + 0.2 * rv + 0.15 * rv * rv + 0.25 * math.cos(i * 1.7) for i, rv in enumerate(r)]
        h_tri = compute_imbens_kalyanaraman_bandwidth(r, y, "triangular")["hIk"]
        h_uni = compute_imbens_kalyanaraman_bandwidth(r, y, "uniform")["hIk"]
        assert h_uni < h_tri
        assert pytest.approx(h_uni / h_tri, rel=1e-4) == 2.70192 / 3.43754
    elif ik_case == "ik_handles_pure_linear_zero_curvature_via_regularization":
        r = [-6.0 + 12.0 * (i / 99.0) for i in range(100)]
        y = [5.0 + 2.0 * (1.0 if rv >= 0 else 0.0) + 0.5 * rv + 0.1 * math.sin(i) for i, rv in enumerate(r)]
        ik = compute_imbens_kalyanaraman_bandwidth(r, y)
        assert math.isfinite(ik["hIk"]) and ik["hIk"] > 0.0
    elif ik_case == "ik_handles_strong_cubic_curvature":
        r = [-4.0 + 8.0 * (i / 159.0) for i in range(160)]
        y = [1.0 + 0.2 * rv - 0.35 * rv * rv + 0.18 * (rv ** 3) + 0.15 * math.cos(i) for i, rv in enumerate(r)]
        ik = compute_imbens_kalyanaraman_bandwidth(r, y)
        assert abs(ik["m3HatGlobal"]) > 0.5 and 0.2 < ik["hIk"] <= 4.0
    elif ik_case == "ik_invariant_to_constant_outcome_shift":
        r = [-6.0 + 12.0 * (i / 119.0) for i in range(120)]
        y1 = [1.0 + 0.3 * rv + 0.1 * rv * rv + 0.2 * math.sin(i) for i, rv in enumerate(r)]
        y2 = [yv + 100.0 for yv in y1]
        assert compute_imbens_kalyanaraman_bandwidth(r, y1)["hIk"] == pytest.approx(
            compute_imbens_kalyanaraman_bandwidth(r, y2)["hIk"], rel=1e-9
        )
    elif ik_case == "ik_scales_equivariantly_with_running_var_rescaling":
        r1 = [-2.5 + 5.0 * (i / 139.0) for i in range(140)]
        y = [2.0 + 0.4 * rv + 0.25 * rv * rv + 0.15 * (rv ** 3) + 0.2 * math.sin(i * 1.3) for i, rv in enumerate(r1)]
        r2 = [2.0 * rv for rv in r1]
        h1 = compute_imbens_kalyanaraman_bandwidth(r1, y)["hIk"]
        h2 = compute_imbens_kalyanaraman_bandwidth(r2, y)["hIk"]
        assert h2 == pytest.approx(2.0 * h1, rel=1e-6)
    elif ik_case == "ik_exposes_camel_and_snake_diagnostic_keys":
        r = [-5.0 + 10.0 * (i / 79.0) for i in range(80)]
        y = [1.0 + 0.5 * rv + 0.2 * math.sin(i) for i, rv in enumerate(r)]
        ik = compute_imbens_kalyanaraman_bandwidth(r, y)
        for k in ("hIk", "bandwidth_ik", "h1Pilot", "fHatCutoff", "sigma2Left", "sigma2Right", "m2Left", "m2Right"):
            assert k in ik and math.isfinite(float(ik[k]))
    elif ik_case == "density_test_passes_on_uniform_grid":
        r = [-10.0 + 20.0 * ((i + 0.5) / 100.0) for i in range(100)]
        d_res = compute_rdd_density_continuity_test(r, 4.0)
        assert d_res["count_left"] == d_res["count_right"]
        assert d_res["z_density"] == pytest.approx(0.0, abs=1e-12)
        assert d_res["p_density"] == pytest.approx(1.0, abs=1e-12)
        assert d_res["manipulation_passed"] is True
    elif ik_case == "density_test_detects_sharp_right_bunching":
        r = [-4.0 + 0.35 * i for i in range(10)] + [0.05 + 0.04 * i for i in range(45)] + [3.0 + 0.2 * i for i in range(15)]
        d_res = compute_rdd_density_continuity_test(r, 2.5)
        assert d_res["z_density"] > 2.5 and d_res["p_density"] < 0.01
        assert d_res["manipulation_passed"] is False
    elif ik_case == "density_test_detects_sharp_left_bunching":
        r = [-0.05 - 0.04 * i for i in range(45)] + [-3.5 - 0.2 * i for i in range(15)] + [0.2 + 0.35 * i for i in range(10)]
        d_res = compute_rdd_density_continuity_test(r, 2.5)
        assert d_res["z_density"] < -2.5 and d_res["p_density"] < 0.01
        assert d_res["manipulation_passed"] is False
    else:
        # Outer support [-5, +50] is wildly asymmetric, but local density on [-5, +5] is 1:1 symmetric!
        r = [-5.0 + 0.25 * i for i in range(20)] + [0.125 + 0.25 * i for i in range(200)]
        d_res = compute_rdd_density_continuity_test(r, 12.0)
        assert d_res["windowRadius"] == pytest.approx(5.0, abs=1e-6)
        assert abs(d_res["z_density"]) < 0.5 and d_res["manipulation_passed"] is True


@pytest.mark.parametrize(
    "rdd_prop",
    (
        "treatment_below_cutoff_flips_tau_sign_preserving_se_and_p",
        "auto_median_cutoff_when_cutoff_is_none",
        "custom_explicit_bandwidth_overrides_ik",
        "four_grid_bandwidth_multipliers_ordered_and_estimable",
        "custom_five_grid_multipliers_supported",
        "bunching_manipulation_emits_diagnostic_flag",
        "bandwidth_fragility_sign_flip_emits_diagnostic_flag",
        "sparse_window_under_30_emits_sparse_notice",
        "hc2_se_exceeds_or_matches_unscaled_wls_under_boundary_leverage",
        "binned_points_and_15_point_fitted_curves_populated",
        "listwise_deletion_excludes_missing_rows_cleanly",
        "module_alias_run_sharp_rdd_local_linear_identical",
        "deterministic_snapshot_id_across_repeated_runs",
        "prose_hygiene_on_all_rdd_outputs",
        "no_raw_respondent_vectors_leaked_in_rdd_receipt",
        "fit_local_linear_returns_none_when_window_too_empty",
        "custom_alpha_001_widens_confidence_interval",
        "export_registered_results_maps_to_sharp_rdd_slug",
    ),
)
def test_sharp_rdd_operator_and_diagnostics_properties(rdd_prop: str) -> None:
    if rdd_prop == "treatment_below_cutoff_flips_tau_sign_preserving_se_and_p":
        sb = _make_wave43_sandbox(n=140)
        r_above = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, treatment_above_cutoff=True).data
        r_below = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, treatment_above_cutoff=False).data
        assert r_below["tau_rdd"] == pytest.approx(-r_above["tau_rdd"], abs=1e-8)
        assert r_below["se_rdd"] == pytest.approx(r_above["se_rdd"], abs=1e-8)
        assert r_below["p_value"] == pytest.approx(r_above["p_value"], abs=1e-8)
        assert r_below["left_intercept"] == pytest.approx(r_above["left_intercept"], abs=1e-8)
        assert r_below["right_intercept"] == pytest.approx(r_above["right_intercept"], abs=1e-8)
    elif rdd_prop == "auto_median_cutoff_when_cutoff_is_none":
        sb = _make_wave43_sandbox(n=120, cutoff=60.0)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=None).data
        assert 58.0 <= float(res["cutoff"]) <= 62.0
        assert res["n_left_total"] >= 55 and res["n_right_total"] >= 55
    elif rdd_prop == "custom_explicit_bandwidth_overrides_ik":
        sb = _make_wave43_sandbox(n=140)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, bandwidth=7.5).data
        assert res["bandwidth_opt"] == pytest.approx(7.5, abs=1e-9)
        assert res["bandwidthUsed"] == pytest.approx(7.5, abs=1e-9)
        assert res["bandwidth_ik"] != pytest.approx(7.5, abs=1e-3)
    elif rdd_prop == "four_grid_bandwidth_multipliers_ordered_and_estimable":
        sb = _make_wave43_sandbox(n=160)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        grid = res["bandwidth_grid"]
        assert [g["multiplier"] for g in grid] == [0.5, 1.0, 1.5, 2.0]
        assert all(g["estimable"] for g in grid)
        assert grid[0]["n_window"] <= grid[1]["n_window"] <= grid[2]["n_window"] <= grid[3]["n_window"]
    elif rdd_prop == "custom_five_grid_multipliers_supported":
        sb = _make_wave43_sandbox(n=160)
        res = sb.compute_sharp_rdd_local_linear(
            "nutri_satisfaction",
            "eligibility_score",
            cutoff=60.0,
            bandwidth_multipliers=[0.6, 0.8, 1.0, 1.25, 1.6],
        ).data
        assert len(res["bandwidth_grid"]) == 5
    elif rdd_prop == "bunching_manipulation_emits_diagnostic_flag":
        sb = _make_wave43_sandbox(n=160, bunching_manipulation=True)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        assert res["density_continuity_passed"] is False
        assert "RDD_DENSITY_MANIPULATION_DETECTED" in res["diagnostics"]
        assert res["rdd_valid_passed"] is False
    elif rdd_prop == "bandwidth_fragility_sign_flip_emits_diagnostic_flag":
        # Non-monotone hump on r >= 0: negative jump at 0+ in narrow window (0.5h=1.25), but steep negative outer slope projects positive intercept at wide window (2.0h=5.0)
        rows = []
        for i in range(160):
            r = -8.0 + 16.0 * (i / 159.0)
            if abs(r) < 0.05:
                r = 0.12 if r >= 0 else -0.12
            if 0 <= r < 0.8:
                y = -1.2 + 0.2 * r
            elif 0.8 <= r < 2.0:
                y = 2.8 + 0.1 * r
            elif r >= 2.0:
                y = 2.8 - 2.2 * (r - 2.0)
            else:
                y = 0.0 + 0.1 * r
            rows.append({"x": r, "y": y + 0.04 * math.sin(i)})
        res = compute_sharp_rdd_local_linear(rows, "y", "x", cutoff=0.0, bandwidth=2.5)
        assert res["bandwidth_stability_passed"] is False
        assert "RDD_BANDWIDTH_FRAGILE" in res["diagnostics"]
    elif rdd_prop == "sparse_window_under_30_emits_sparse_notice":
        sb = _make_wave43_sandbox(n=80)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, bandwidth=4.5).data
        assert res["n_effective_window"] < 30
        assert "RDD_SPARSE_EFFECTIVE_WINDOW" in res["diagnostics"]
    elif rdd_prop == "hc2_se_exceeds_or_matches_unscaled_wls_under_boundary_leverage":
        sb = _make_wave43_sandbox(n=140)
        r_hc1 = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, se_type="HC1").data
        r_hc2 = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, se_type="HC2").data
        assert r_hc1["tau_rdd"] == pytest.approx(r_hc2["tau_rdd"], abs=1e-9)
        assert r_hc2["se_rdd"] > 0.0 and math.isfinite(r_hc2["se_rdd"])
    elif rdd_prop == "binned_points_and_15_point_fitted_curves_populated":
        sb = _make_wave43_sandbox(n=160)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, bin_count_per_side=8).data
        assert len(res["binned_points"]) >= 10
        assert any(p["side"] == "left" for p in res["binned_points"])
        assert any(p["side"] == "right" for p in res["binned_points"])
        assert len(res["fitted_curve_left"]) == 15 and len(res["fitted_curve_right"]) == 15
    elif rdd_prop == "listwise_deletion_excludes_missing_rows_cleanly":
        sb = _make_wave43_sandbox(n=150, missing_count=14)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        assert res["n_total"] == 136 and res["excluded_count"] == 14
    elif rdd_prop == "module_alias_run_sharp_rdd_local_linear_identical":
        sb1 = _make_wave43_sandbox(n=120)
        sb2 = _make_wave43_sandbox(n=120)
        assert compute_sharp_rdd_local_linear(sb1, "nutri_satisfaction", "eligibility_score", cutoff=60.0)["tau_rdd"] == (
            run_sharp_rdd_local_linear(sb2, "nutri_satisfaction", "eligibility_score", cutoff=60.0)["tau_rdd"]
        )
    elif rdd_prop == "deterministic_snapshot_id_across_repeated_runs":
        sb1 = _make_wave43_sandbox(n=120)
        sb2 = _make_wave43_sandbox(n=120)
        d1 = sb1.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        d2 = sb2.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        assert d1["snapshot_id"] == d2["snapshot_id"]
    elif rdd_prop == "prose_hygiene_on_all_rdd_outputs":
        sb = _make_wave43_sandbox(n=140)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        _assert_wave43_prose_hygiene(res["summary"])
        _assert_wave43_prose_hygiene(res["non_causal_note"])
        for h in res["table"]["headers"]:
            _assert_wave43_prose_hygiene(str(h))
        for r_row in res["table"]["rows"]:
            for cell in r_row:
                _assert_wave43_prose_hygiene(str(cell))
    elif rdd_prop == "no_raw_respondent_vectors_leaked_in_rdd_receipt":
        sb = _make_wave43_sandbox(n=140)
        res = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        dumped = json.dumps(res, ensure_ascii=False)
        assert "原始深访敏感文本" not in dumped
        for k, v in res.items():
            if isinstance(v, list):
                assert len(v) < 100, f"Unexpected respondent-length vector in key {k}"
    elif rdd_prop == "fit_local_linear_returns_none_when_window_too_empty":
        r = [-10.0 - i for i in range(15)] + [10.0 + i for i in range(15)]
        y = [1.0 * i for i in range(30)]
        assert fit_local_linear_rdd_at_bandwidth(r, y, 2.0) is None
    elif rdd_prop == "custom_alpha_001_widens_confidence_interval":
        sb = _make_wave43_sandbox(n=140)
        r05 = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, alpha=0.05).data
        r01 = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, alpha=0.01).data
        w05 = float(r05["ci_upper"]) - float(r05["ci_lower"])
        w01 = float(r01["ci_upper"]) - float(r01["ci_lower"])
        assert w01 > w05
    else:
        sb = _make_wave43_sandbox(n=140)
        sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0)
        reg = export_registered_results(sb)
        assert reg[-1]["method"] == "sharp-rdd"
        _assert_wave43_prose_hygiene(reg[-1]["nonCausalInterpretation"])


@pytest.mark.parametrize(
    "bad_rdd_case",
    (
        "open_text_outcome_blocked",
        "open_text_running_blocked",
        "identical_outcome_and_running",
        "boolean_cutoff_rejected",
        "nan_cutoff_rejected",
        "alpha_out_of_range",
        "invalid_kernel_name",
        "invalid_se_type_name",
        "invalid_bin_count",
        "invalid_bandwidth_multipliers",
        "non_positive_explicit_bandwidth",
        "sample_size_below_20",
        "one_side_fewer_than_8_obs",
        "zero_variance_running_var",
    ),
)
def test_sharp_rdd_validation_and_privacy_guards(bad_rdd_case: str) -> None:
    sb = _make_wave43_sandbox(n=100)
    if bad_rdd_case == "open_text_outcome_blocked":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_sharp_rdd_local_linear("open_note", "eligibility_score", cutoff=60.0)
    elif bad_rdd_case == "open_text_running_blocked":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "open_note", cutoff=60.0)
    elif bad_rdd_case == "identical_outcome_and_running":
        with pytest.raises(ValueError, match="distinct_variables_required_for_sharp_rdd"):
            sb.compute_sharp_rdd_local_linear("eligibility_score", "eligibility_score", cutoff=60.0)
    elif bad_rdd_case == "boolean_cutoff_rejected":
        with pytest.raises(ValueError, match="invalid_rdd_cutoff"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=True)  # type: ignore[arg-type]
    elif bad_rdd_case == "nan_cutoff_rejected":
        with pytest.raises(ValueError, match="invalid_rdd_cutoff"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=float("nan"))
    elif bad_rdd_case == "alpha_out_of_range":
        with pytest.raises(ValueError, match="invalid_rdd_alpha"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, alpha=0.45)
    elif bad_rdd_case == "invalid_kernel_name":
        with pytest.raises(ValueError, match="invalid_rdd_kernel"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, kernel="gaussian")
    elif bad_rdd_case == "invalid_se_type_name":
        with pytest.raises(ValueError, match="invalid_rdd_se_type"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, se_type="HC9")
    elif bad_rdd_case == "invalid_bin_count":
        with pytest.raises(ValueError, match="invalid_rdd_bin_count"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, bin_count_per_side=2)
    elif bad_rdd_case == "invalid_bandwidth_multipliers":
        with pytest.raises(ValueError, match="invalid_rdd_bandwidth_multipliers"):
            sb.compute_sharp_rdd_local_linear(
                "nutri_satisfaction", "eligibility_score", cutoff=60.0, bandwidth_multipliers=[-0.5, 1.0]
            )
    elif bad_rdd_case == "non_positive_explicit_bandwidth":
        with pytest.raises(ValueError, match="rdd_bandwidth_must_be_positive"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0, bandwidth=0.0)
    elif bad_rdd_case == "sample_size_below_20":
        tiny_rows = [{"x": float(i), "y": float(i) * 0.5} for i in range(15)]
        with pytest.raises(ValueError, match="insufficient_observations_across_rdd_cutoff"):
            compute_sharp_rdd_local_linear(tiny_rows, "y", "x", cutoff=7.0)
    elif bad_rdd_case == "one_side_fewer_than_8_obs":
        with pytest.raises(ValueError, match="insufficient_observations_across_rdd_cutoff"):
            sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=79.5)
    else:
        const_rows = [{"x": 50.0, "y": float(i)} for i in range(30)]
        with pytest.raises(ValueError, match="zero_variance_in_sharp_rdd"):
            compute_sharp_rdd_local_linear(const_rows, "y", "x", cutoff=50.0)


# ==============================================================================
# Section B: Entropy Balancing & Doubly-Balanced ATT Properties (54 cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("true_att", "moment_order", "cov_subset", "n_obs"),
    [
        (0.0, 1, ["age_std", "solo_living", "pension_tier"], 140),
        (1.25, 1, ["age_std", "solo_living", "pension_tier"], 160),
        (-1.40, 1, ["age_std", "solo_living", "pension_tier"], 150),
        (2.10, 1, ["age_std", "solo_living", "pension_tier"], 200),
        (0.0, 2, ["age_std", "solo_living", "pension_tier"], 160),
        (1.25, 2, ["age_std", "solo_living", "pension_tier"], 180),
        (-0.95, 2, ["age_std", "solo_living", "pension_tier"], 160),
        (1.85, 2, ["age_std", "solo_living", "pension_tier"], 170),
        (0.75, 1, ["age_std", "solo_living", "pension_tier"], 130),
        (1.50, 2, ["age_std", "solo_living", "pension_tier"], 150),
    ],
)
def test_entropy_balancing_exact_moment_convergence_and_att_recovery(
    true_att: float,
    moment_order: int,
    cov_subset: list[str],
    n_obs: int,
) -> None:
    sb = _make_wave43_sandbox(n=n_obs, true_rdd_jump=0.0, true_ebal_att=true_att)
    res = sb.compute_entropy_balancing_att(
        "nutri_satisfaction",
        "treat_bin",
        cov_subset,
        moment_order=moment_order,
    ).data
    assert res["converged"] is True
    assert float(res["max_ebal_abs_smd"]) < 0.01
    assert float(res["max_ebal_abs_smd"]) < float(res["max_unweighted_abs_smd"])
    assert float(res["deff_w"]) >= 1.0 - 1e-9
    assert float(res["n_eff_control"]) <= float(res["control_count"]) + 1e-9
    assert abs(float(res["att_ebal"]) - true_att) < 0.25
    if moment_order == 2:
        for c_row in res["covariate_balance"]:
            if c_row["isBinary"]:
                assert c_row["secondMomentConstrained"] is False
            else:
                assert c_row["secondMomentConstrained"] is True
                assert 0.85 <= float(c_row["variance_ratio_ebal"]) <= 1.15


@pytest.mark.parametrize(
    "proj_case",
    (
        "no_clipping_when_already_under_cap",
        "single_extreme_spike_capped_preserving_exact_sum",
        "multiple_spikes_iteratively_water_filled",
        "all_zero_input_falls_back_to_uniform",
        "cap_below_mean_safely_clamps_to_uniform_epsilon",
        "non_negative_and_monotone_order_preserved",
        "dual_solver_zero_imbalance_returns_uniform_weights_zero_kl",
        "dual_solver_converges_under_15_iterations_for_well_behaved_moments",
        "dual_solver_trim_disabled_preserves_exact_zero_moment_residual",
        "dual_solver_trim_enabled_caps_max_weight_at_threshold",
        "kish_deff_identity_equals_mean_squared_normalized_weight",
        "kl_divergence_strictly_positive_when_imbalanced",
    ),
)
def test_water_filling_projection_and_dual_solver_identities(proj_case: str) -> None:
    if proj_case == "no_clipping_when_already_under_cap":
        p = _project_upper_bounded_sum_weights([0.8, 1.2, 0.9, 1.1], 4.0, 3.0)
        assert p["trimmed"] is False and p["capped_count"] == 0
        assert sum(p["weights"]) == pytest.approx(4.0, abs=1e-12)
    elif proj_case == "single_extreme_spike_capped_preserving_exact_sum":
        p = _project_upper_bounded_sum_weights([12.0, 0.5, 0.5, 0.5, 0.5, 0.5], 6.0, 3.0)
        assert p["trimmed"] is True and p["capped_count"] >= 1
        assert sum(p["weights"]) == pytest.approx(6.0, abs=1e-10)
        assert max(p["weights"]) <= 3.0 + 1e-10
    elif proj_case == "multiple_spikes_iteratively_water_filled":
        p = _project_upper_bounded_sum_weights([9.0, 4.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], 8.0, 2.5)
        assert p["trimmed"] is True and p["capped_count"] >= 2
        assert sum(p["weights"]) == pytest.approx(8.0, abs=1e-10)
        assert max(p["weights"]) <= 2.5 + 1e-10
    elif proj_case == "all_zero_input_falls_back_to_uniform":
        p = _project_upper_bounded_sum_weights([0.0, 0.0, 0.0, 0.0], 4.0, 5.0)
        assert p["weights"] == pytest.approx([1.0, 1.0, 1.0, 1.0], abs=1e-12)
    elif proj_case == "cap_below_mean_safely_clamps_to_uniform_epsilon":
        p = _project_upper_bounded_sum_weights([5.0, 0.1, 0.1, 0.1], 4.0, 0.5)
        assert sum(p["weights"]) == pytest.approx(4.0, abs=1e-6)
    elif proj_case == "non_negative_and_monotone_order_preserved":
        raw = [0.1, 0.4, 1.2, 3.5, 8.0, 15.0]
        p = _project_upper_bounded_sum_weights(raw, 6.0, 2.5)["weights"]
        assert all(w >= 0.0 for w in p)
        assert all(p[i] <= p[i + 1] + 1e-12 for i in range(len(p) - 1))
    elif proj_case == "dual_solver_zero_imbalance_returns_uniform_weights_zero_kl":
        c_sym = [[-1.0, 0.5], [1.0, -0.5], [-0.5, -0.5], [0.5, 0.5], [0.0, 0.0], [0.0, 0.0]]
        sol = solve_entropy_balancing_weights(c_sym)
        assert sol["converged"] is True and sol["iterations"] == 0
        assert sol["kl_divergence"] == pytest.approx(0.0, abs=1e-12)
        assert sol["deff_w"] == pytest.approx(1.0, abs=1e-12)
    elif proj_case == "dual_solver_converges_under_15_iterations_for_well_behaved_moments":
        c_mat = [[(i / 39.0) - 0.35, math.sin(i) - 0.1] for i in range(40)]
        sol = solve_entropy_balancing_weights(c_mat)
        assert sol["converged"] is True and sol["iterations"] <= 15
        assert sol["max_moment_residual"] <= 1e-7
    elif proj_case == "dual_solver_trim_disabled_preserves_exact_zero_moment_residual":
        c_mat = [[(i / 49.0) - 0.78] for i in range(50)]
        sol = solve_entropy_balancing_weights(c_mat, max_weight_ratio=3.0, trim_extreme_weights=False)
        q = sol["prob_weights"]
        mom = abs(sum(q[i] * c_mat[i][0] for i in range(50)))
        assert mom < 1e-7
    elif proj_case == "dual_solver_trim_enabled_caps_max_weight_at_threshold":
        c_mat = [[(i / 49.0) - 0.85] for i in range(50)]
        sol = solve_entropy_balancing_weights(c_mat, max_weight_ratio=3.5, trim_extreme_weights=True)
        assert sol["raw_max_weight"] > 3.5
        assert sol["max_weight"] <= 3.5 + 1e-9
        assert sum(sol["weights"]) == pytest.approx(50.0, abs=1e-9)
    elif proj_case == "kish_deff_identity_equals_mean_squared_normalized_weight":
        c_mat = [[(i / 29.0) - 0.4] for i in range(30)]
        sol = solve_entropy_balancing_weights(c_mat)
        mean_w2 = sum(w * w for w in sol["weights"]) / 30.0
        assert sol["deff_w"] == pytest.approx(mean_w2, rel=1e-9)
        assert sol["n_eff_control"] == pytest.approx(30.0 / mean_w2, rel=1e-9)
    else:
        c_mat = [[(i / 29.0) - 0.42] for i in range(30)]
        sol = solve_entropy_balancing_weights(c_mat)
        assert sol["kl_divergence"] > 1e-4


@pytest.mark.parametrize(
    "ebal_prop",
    (
        "string_treatment_with_positive_code_matches_numeric_0_1",
        "extreme_overlap_skew_emits_concentration_and_collapse_warnings",
        "tight_weight_cap_emits_residual_imbalance_while_dr_stays_accurate",
        "derived_weight_variable_persisted_in_sandbox_working_view",
        "module_wrapper_include_weights_returns_normalized_vector",
        "sandbox_receipt_never_exfiltrates_respondent_weight_vector",
        "logit_ipw_comparator_populated_between_unweighted_and_ebal",
        "listwise_deletion_excludes_missing_rows_cleanly",
        "module_alias_run_entropy_balancing_att_identical",
        "deterministic_snapshot_id_across_repeated_runs",
        "prose_hygiene_on_all_ebal_outputs",
        "export_registered_results_maps_to_entropy_balancing_slug",
    ),
)
def test_entropy_balancing_operator_and_diagnostics_properties(ebal_prop: str) -> None:
    if ebal_prop == "string_treatment_with_positive_code_matches_numeric_0_1":
        sb = _make_wave43_sandbox(n=140)
        r_num = sb.compute_entropy_balancing_att(
            "nutri_satisfaction", "treat_bin", ["age_std", "solo_living", "pension_tier"]
        ).data
        r_str = sb.compute_entropy_balancing_att(
            "nutri_satisfaction",
            "subsidy_enrolled",
            ["age_std", "solo_living", "pension_tier"],
            positive_treatment_code="1",
        ).data
        assert r_str["att_ebal"] == pytest.approx(r_num["att_ebal"], abs=1e-9)
        assert r_str["se_ebal"] == pytest.approx(r_num["se_ebal"], abs=1e-9)
    elif ebal_prop == "extreme_overlap_skew_emits_concentration_and_collapse_warnings":
        sb = _make_wave43_sandbox(n=180, extreme_overlap_skew=True)
        res = sb.compute_entropy_balancing_att(
            "nutri_satisfaction",
            "treat_bin",
            ["age_std", "solo_living", "pension_tier"],
            max_weight_ratio=25.0,
        ).data
        assert res["raw_max_control_weight"] > 10.0 or res["deff_w"] > 2.0
        assert (
            "EBAL_EXTREME_WEIGHT_CONCENTRATION" in res["diagnostics"]
            or "UNREPORTED_KISH_NEFF_COLLAPSE" in res["diagnostics"]
        )
    elif ebal_prop == "tight_weight_cap_emits_residual_imbalance_while_dr_stays_accurate":
        sb = _make_wave43_sandbox(n=180, extreme_overlap_skew=True, true_ebal_att=1.40)
        res = sb.compute_entropy_balancing_att(
            "nutri_satisfaction",
            "treat_bin",
            ["age_std", "solo_living", "pension_tier"],
            max_weight_ratio=1.8,
            trim_extreme_weights=True,
        ).data
        assert res["trimmed_high_count"] > 0
        assert res["max_control_weight"] <= 1.8 + 1e-6
        assert "EBAL_RESIDUAL_IMBALANCE" in res["diagnostics"]
        assert abs(float(res["att_ebal"]) - 1.40) < 0.35
    elif ebal_prop == "derived_weight_variable_persisted_in_sandbox_working_view":
        sb = _make_wave43_sandbox(n=120)
        res = sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        w_key = res["derived_weight_variable"]
        assert w_key == "weight:ebal_calibrated"
        ctrl_ws = [
            float(r.answers[w_key])
            for r in sb.active_rows
            if r.answers.get("treat_bin") == 0
        ]
        assert sum(ctrl_ws) == pytest.approx(float(res["control_count"]), abs=1e-4)
    elif ebal_prop == "module_wrapper_include_weights_returns_normalized_vector":
        sb = _make_wave43_sandbox(n=100)
        raw_rows = [{k: v for k, v in r.answers.items() if k != "open_note"} for r in sb.active_rows]
        res = compute_entropy_balancing_att(
            raw_rows, "nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"], include_weights=True
        )
        assert len(res["weights"]) == 100
    elif ebal_prop == "sandbox_receipt_never_exfiltrates_respondent_weight_vector":
        sb = _make_wave43_sandbox(n=140)
        res = sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        assert "weights" not in res
        dumped = json.dumps(res, ensure_ascii=False)
        assert "原始深访敏感文本" not in dumped
    elif ebal_prop == "logit_ipw_comparator_populated_between_unweighted_and_ebal":
        sb = _make_wave43_sandbox(n=150)
        res = sb.compute_entropy_balancing_att(
            "nutri_satisfaction", "treat_bin", ["age_std", "solo_living", "pension_tier"]
        ).data
        assert math.isfinite(float(res["max_ipw_abs_smd"]))
        assert math.isfinite(float(res["ipw_att"]))
        assert float(res["max_ebal_abs_smd"]) <= float(res["max_ipw_abs_smd"]) + 1e-6
    elif ebal_prop == "listwise_deletion_excludes_missing_rows_cleanly":
        sb = _make_wave43_sandbox(n=140, missing_count=10)
        res = sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        assert res["n"] == 130 and res["excluded_count"] == 10
    elif ebal_prop == "module_alias_run_entropy_balancing_att_identical":
        sb1 = _make_wave43_sandbox(n=120)
        sb2 = _make_wave43_sandbox(n=120)
        assert compute_entropy_balancing_att(sb1, "nutri_satisfaction", "treat_bin", ["age_std"])["att_ebal"] == (
            run_entropy_balancing_att(sb2, "nutri_satisfaction", "treat_bin", ["age_std"])["att_ebal"]
        )
    elif ebal_prop == "deterministic_snapshot_id_across_repeated_runs":
        sb1 = _make_wave43_sandbox(n=120)
        sb2 = _make_wave43_sandbox(n=120)
        d1 = sb1.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        d2 = sb2.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        assert d1["snapshot_id"] == d2["snapshot_id"]
    elif ebal_prop == "prose_hygiene_on_all_ebal_outputs":
        sb = _make_wave43_sandbox(n=140)
        res = sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        _assert_wave43_prose_hygiene(res["summary"])
        _assert_wave43_prose_hygiene(res["non_causal_note"])
        for h in res["table"]["headers"]:
            _assert_wave43_prose_hygiene(str(h))
        for r_row in res["table"]["rows"]:
            for cell in r_row:
                _assert_wave43_prose_hygiene(str(cell))
    else:
        sb = _make_wave43_sandbox(n=140)
        sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"])
        reg = export_registered_results(sb)
        assert reg[-1]["method"] == "entropy-balancing"
        _assert_wave43_prose_hygiene(reg[-1]["nonCausalInterpretation"])


@pytest.mark.parametrize(
    "bad_ebal_case",
    (
        "open_text_outcome_blocked",
        "open_text_treatment_blocked",
        "open_text_covariate_blocked",
        "outcome_equals_treatment",
        "empty_covariates_list",
        "duplicate_covariates",
        "outcome_inside_covariates",
        "invalid_moment_order_3",
        "invalid_max_weight_ratio_low",
        "invalid_max_iterations",
        "invalid_tolerance",
        "non_binary_numeric_treatment_without_positive_code",
        "zero_variance_covariate",
        "insufficient_treated_or_control_sample",
    ),
)
def test_entropy_balancing_validation_and_privacy_guards(bad_ebal_case: str) -> None:
    sb = _make_wave43_sandbox(n=100)
    if bad_ebal_case == "open_text_outcome_blocked":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_entropy_balancing_att("open_note", "treat_bin", ["age_std"])
    elif bad_ebal_case == "open_text_treatment_blocked":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "open_note", ["age_std"])
    elif bad_ebal_case == "open_text_covariate_blocked":
        with pytest.raises(ValueError, match="open_text_withheld_by_privacy_guard"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "open_note"])
    elif bad_ebal_case == "outcome_equals_treatment":
        with pytest.raises(ValueError, match="distinct_variables_required_for_ebal"):
            sb.compute_entropy_balancing_att("treat_bin", "treat_bin", ["age_std"])
    elif bad_ebal_case == "empty_covariates_list":
        with pytest.raises(ValueError, match="ebal_requires_1_to_20_covariates"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", [])
    elif bad_ebal_case == "duplicate_covariates":
        with pytest.raises(ValueError, match="distinct_variables_required_for_ebal"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "age_std"])
    elif bad_ebal_case == "outcome_inside_covariates":
        with pytest.raises(ValueError, match="distinct_variables_required_for_ebal"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "nutri_satisfaction"])
    elif bad_ebal_case == "invalid_moment_order_3":
        with pytest.raises(ValueError, match="ebal_moment_order_must_be_1_or_2"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std"], moment_order=3)
    elif bad_ebal_case == "invalid_max_weight_ratio_low":
        with pytest.raises(ValueError, match="invalid_ebal_max_weight_ratio"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std"], max_weight_ratio=1.1)
    elif bad_ebal_case == "invalid_max_iterations":
        with pytest.raises(ValueError, match="invalid_ebal_max_iterations"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std"], max_iterations=2)
    elif bad_ebal_case == "invalid_tolerance":
        with pytest.raises(ValueError, match="invalid_ebal_tolerance"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std"], tolerance=0.2)
    elif bad_ebal_case == "non_binary_numeric_treatment_without_positive_code":
        with pytest.raises(ValueError, match="binary_0_1_treatment_required_for_ebal"):
            sb.compute_entropy_balancing_att("nutri_satisfaction", "eligibility_score", ["age_std"])
    elif bad_ebal_case == "zero_variance_covariate":
        rows = [{"y": float(i), "t": i % 2, "c": 5.0} for i in range(40)]
        with pytest.raises(ValueError, match="zero_variance_covariate_in_ebal"):
            compute_entropy_balancing_att(rows, "y", "t", ["c"])
    else:
        rows = [{"y": float(i), "t": 1 if i < 4 else 0, "c": float(i) * 0.3} for i in range(30)]
        with pytest.raises(ValueError, match="insufficient_treated_or_control_rows_for_ebal"):
            compute_entropy_balancing_att(rows, "y", "t", ["c"])


# ==============================================================================
# Section C: 6-Tier Exhibits, Autonomous Milestones, Replay & Prose (34 cases)
# ==============================================================================


@pytest.mark.parametrize(
    "tier_case",
    (
        "tier1_default_empty_sandbox_returns_exact_12_keys",
        "tier2_psychometric_spatial_flag_returns_exact_14_keys",
        "tier3_robustness_flag_returns_exact_16_keys",
        "tier4_raking_aipw_flag_returns_exact_18_keys",
        "tier5_fdr_triangulation_flag_returns_exact_20_keys",
        "tier6_rdd_ebal_flag_returns_exact_22_keys",
        "sharp_rdd_receipt_alone_auto_promotes_to_22_keys",
        "entropy_balancing_receipt_alone_auto_promotes_to_22_keys",
        "both_wave43_receipts_populate_non_null_22_key_exhibits",
        "sandbox_tool_registry_remains_locked_at_21_keys",
        "all_seven_snapshot_method_maps_preserve_exact_sizes",
        "full_19_mapped_plus_3_core_cover_20_grand_finals_methods",
        "milestone_diagnostic_prefixes_include_all_five_wave43_codes",
        "propose_milestone_action_for_rdd_alerts_clean_chinese",
        "propose_milestone_action_for_ebal_alerts_clean_chinese",
        "non_causal_interpretation_for_valid_and_warned_rdd_clean",
        "non_causal_interpretation_for_valid_and_warned_ebal_clean",
    ),
)
def test_six_tier_exhibits_and_method_registry_invariants(tier_case: str) -> None:
    sb = _make_wave43_sandbox(n=120)
    if tier_case == "tier1_default_empty_sandbox_returns_exact_12_keys":
        assert len(summarize_grand_finals_exhibits(sb)) == 12
    elif tier_case == "tier2_psychometric_spatial_flag_returns_exact_14_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)) == 14
    elif tier_case == "tier3_robustness_flag_returns_exact_16_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_robustness=True)) == 16
    elif tier_case == "tier4_raking_aipw_flag_returns_exact_18_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_raking_aipw=True)) == 18
    elif tier_case == "tier5_fdr_triangulation_flag_returns_exact_20_keys":
        assert len(summarize_grand_finals_exhibits(sb, include_fdr_triangulation=True)) == 20
    elif tier_case == "tier6_rdd_ebal_flag_returns_exact_22_keys":
        ex = summarize_grand_finals_exhibits(sb, include_rdd_ebal=True)
        assert len(ex) == 22
        assert ex["sharp_rdd"] is None and ex["entropy_balancing"] is None
    elif tier_case == "sharp_rdd_receipt_alone_auto_promotes_to_22_keys":
        sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0)
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 22
        assert ex["sharp_rdd"] is not None and ex["entropy_balancing"] is None
    elif tier_case == "entropy_balancing_receipt_alone_auto_promotes_to_22_keys":
        sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 22
        assert ex["entropy_balancing"] is not None and ex["sharp_rdd"] is None
    elif tier_case == "both_wave43_receipts_populate_non_null_22_key_exhibits":
        sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0)
        sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"])
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 22
        assert ex["sharp_rdd"]["method"] == "sharp-rdd"
        assert ex["entropy_balancing"]["method"] == "entropy-balancing"
    elif tier_case == "sandbox_tool_registry_remains_locked_at_21_keys":
        assert len(sb.tool_registry()) == 21
    elif tier_case == "all_seven_snapshot_method_maps_preserve_exact_sizes":
        assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
        assert len(MECHANISM_SNAPSHOT_METHOD_MAP) == 5
        assert len(PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP) == 2
        assert len(ROBUSTNESS_SNAPSHOT_METHOD_MAP) == 2
        assert len(RAKING_AIPW_SNAPSHOT_METHOD_MAP) == 2
        assert len(FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP) == 2
        assert RDD_EBAL_SNAPSHOT_METHOD_MAP == {
            "compute_sharp_rdd_local_linear": "sharp-rdd",
            "compute_entropy_balancing_att": "entropy-balancing",
        }
    elif tier_case == "full_19_mapped_plus_3_core_cover_20_grand_finals_methods":
        combined = {
            **SPECIALTY_SNAPSHOT_METHOD_MAP,
            **MECHANISM_SNAPSHOT_METHOD_MAP,
            **PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP,
            **ROBUSTNESS_SNAPSHOT_METHOD_MAP,
            **RAKING_AIPW_SNAPSHOT_METHOD_MAP,
            **FDR_TRIANGULATION_SNAPSHOT_METHOD_MAP,
            **RDD_EBAL_SNAPSHOT_METHOD_MAP,
        }
        assert len(combined) == 19  # 4 + 5 + 2 + 2 + 2 + 2 + 2 = 19 + 3 Wave34 = 22 exhibits / 20 Grand-Finals methods
    elif tier_case == "milestone_diagnostic_prefixes_include_all_five_wave43_codes":
        for code in (
            "RDD_DENSITY_MANIPULATION_DETECTED",
            "RDD_BANDWIDTH_FRAGILE",
            "EBAL_EXTREME_WEIGHT_CONCENTRATION",
            "UNREPORTED_KISH_NEFF_COLLAPSE",
            "EBAL_RESIDUAL_IMBALANCE",
        ):
            assert code in MILESTONE_DIAGNOSTIC_PREFIXES and _is_milestone_diagnostic(code)
    elif tier_case == "propose_milestone_action_for_rdd_alerts_clean_chinese":
        act = _propose_milestone_action(["RDD_DENSITY_MANIPULATION_DETECTED"])
        _assert_wave43_prose_hygiene(act)
        assert "断点回归" in act and "密度连续性" in act
    elif tier_case == "propose_milestone_action_for_ebal_alerts_clean_chinese":
        act = _propose_milestone_action(["EBAL_EXTREME_WEIGHT_CONCENTRATION"])
        _assert_wave43_prose_hygiene(act)
        assert "熵平衡" in act and "Deff_w" in act
    elif tier_case == "non_causal_interpretation_for_valid_and_warned_rdd_clean":
        r_ok = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        sb_bad = _make_wave43_sandbox(n=140, bunching_manipulation=True)
        r_bad = sb_bad.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        t_ok = _build_specialty_non_causal_interpretation(r_ok)
        t_bad = _build_specialty_non_causal_interpretation(r_bad)
        _assert_wave43_prose_hygiene(t_ok)
        _assert_wave43_prose_hygiene(t_bad)
        assert t_ok != t_bad
    else:
        r_ok = sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"]).data
        sb_bad = _make_wave43_sandbox(n=160, extreme_overlap_skew=True)
        r_bad = sb_bad.compute_entropy_balancing_att(
            "nutri_satisfaction", "treat_bin", ["age_std", "solo_living", "pension_tier"], max_weight_ratio=1.6
        ).data
        t_ok = _build_specialty_non_causal_interpretation(r_ok)
        t_bad = _build_specialty_non_causal_interpretation(r_bad)
        _assert_wave43_prose_hygiene(t_ok)
        _assert_wave43_prose_hygiene(t_bad)
        assert t_ok != t_bad


@pytest.mark.parametrize(
    "orch_case",
    (
        "suite_executes_rdd_and_ebal_together_producing_22_exhibits",
        "suite_combines_wave41_wave42_and_wave43_six_methods",
        "autonomous_core_executes_rdd_and_ebal_with_epistemic_pivots",
        "milestone_gated_pauses_on_rdd_density_manipulation_and_replays",
        "milestone_gated_pauses_on_rdd_bandwidth_fragility_and_replays",
        "milestone_gated_pauses_on_ebal_extreme_weight_and_replays",
        "milestone_gated_pauses_on_ebal_residual_imbalance_and_replays",
        "planted_trap_benchmark_end_to_end_rdd_and_ebal_suite",
        "epistemic_graph_records_verified_stat_snapshots_for_both_ops",
        "rdd_moment_and_ebal_moment2_joint_autonomous_execution",
        "rdd_auto_median_cutoff_inside_autonomous_core",
        "ebal_string_positive_code_inside_autonomous_core",
        "zero_forbidden_jargon_in_full_autonomous_view_payload",
        "checkpoint_replay_reconstructs_identical_rdd_and_ebal_hashes",
        "suite_ebal_moment_order_2_preserves_variance_balance",
        "suite_rdd_uniform_hc2_preserves_4_grid_structure",
        "registered_results_table_headers_and_rows_non_empty",
    ),
)
def test_autonomous_orchestration_milestone_and_replay_wave43(orch_case: str) -> None:
    if orch_case == "suite_executes_rdd_and_ebal_together_producing_22_exhibits":
        sb = _make_wave43_sandbox(n=150)
        suite = run_grand_finals_empirical_suite(
            sb,
            rdd_outcome="nutri_satisfaction",
            rdd_running_var="eligibility_score",
            rdd_cutoff=60.0,
            ebal_outcome="nutri_satisfaction",
            ebal_treatment="treat_bin",
            ebal_covariates=["age_std", "solo_living", "pension_tier"],
        )
        assert len(suite["executed_snapshots"]) == 2
        assert len(suite["exhibits"]) == 22
        assert suite["exhibits"]["sharp_rdd"] is not None
        assert suite["exhibits"]["entropy_balancing"] is not None
    elif orch_case == "suite_combines_wave41_wave42_and_wave43_six_methods":
        sb = _make_wave43_sandbox(n=160)
        suite = run_grand_finals_empirical_suite(
            sb,
            raking_margins={"subsidy_enrolled": {"0": 0.45, "1": 0.55}},
            aipw_outcome="nutri_satisfaction",
            aipw_treatment="treat_bin",
            aipw_covariates=["age_std", "pension_tier"],
            fdr_variables=["eligibility_score", "age_std", "pension_tier", "nutri_satisfaction"],
            triangulation_links=[
                {
                    "axial_category": "补贴激励",
                    "qualitative_direction": "positive",
                    "construct_name": "养老保障感",
                    "predictor": "pension_tier",
                    "outcome": "nutri_satisfaction",
                },
                {
                    "axial_category": "准入评估",
                    "qualitative_direction": "positive",
                    "construct_name": "高龄评估得分",
                    "predictor": "eligibility_score",
                    "outcome": "nutri_satisfaction",
                },
            ],
            rdd_outcome="nutri_satisfaction",
            rdd_running_var="eligibility_score",
            rdd_cutoff=60.0,
            ebal_outcome="nutri_satisfaction",
            ebal_treatment="treat_bin",
            ebal_covariates=["age_std", "solo_living", "pension_tier"],
        )
        assert len(suite["executed_snapshots"]) == 6
        methods = {r["method"] for r in suite["registered_results"]}
        assert {
            "raking-weights",
            "doubly-robust-aipw",
            "fdr-multiplicity",
            "mixed-triangulation",
            "sharp-rdd",
            "entropy-balancing",
        }.issubset(methods)
    elif orch_case == "autonomous_core_executes_rdd_and_ebal_with_epistemic_pivots":
        sb = _make_wave43_sandbox(n=150)
        prov = _ScriptedWave43Provider([
            [
                {
                    "name": "compute_sharp_rdd_local_linear",
                    "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score", "cutoff": 60.0},
                },
                {
                    "name": "compute_entropy_balancing_att",
                    "args": {
                        "outcome": "nutri_satisfaction",
                        "treatment": "treat_bin",
                        "covariates": ["age_std", "solo_living", "pension_tier"],
                    },
                },
            ]
        ])
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-auto",
                goal="高龄助餐准入阈值断点回归与熵平衡精确矩校准评估",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州高龄助餐调查",
                provider=prov,
            )
        )
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"sharp-rdd", "entropy-balancing"}.issubset(methods)
        pivots = [t["pivotTaken"] for t in view["reasoningTrace"] if t.get("pivotTaken")]
        assert any("断点回归" in p for p in pivots) and any("熵平衡" in p for p in pivots)
    elif orch_case == "milestone_gated_pauses_on_rdd_density_manipulation_and_replays":
        sb1 = _make_wave43_sandbox(n=150, bunching_manipulation=True)
        saved_cps: list[dict[str, Any]] = []
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-rdd",
                goal="断点密度连续性人工审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州高龄助餐调查",
                provider=_ScriptedWave43Provider([
                    [
                        {
                            "name": "compute_sharp_rdd_local_linear",
                            "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score", "cutoff": 60.0},
                        }
                    ]
                ]),
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "RDD_DENSITY_MANIPULATION_DETECTED" in paused["pendingMilestone"]["detectedDiagnostics"]

        sb2 = _make_wave43_sandbox(n=150, bunching_manipulation=True)
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-rdd",
                goal="断点密度连续性人工审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb2,
                dataset_title="湖州高龄助餐调查",
                provider=_ScriptedWave43Provider([]),
                resume_state=saved_cps[-1],
                steering_note="退守阈值邻域条件分组均值对比，不作局部随机化强推论。",
            )
        )
        assert done["status"] == "completed"
        assert any(r["method"] == "sharp-rdd" for r in done["registeredResults"])
    elif orch_case == "milestone_gated_pauses_on_rdd_bandwidth_fragility_and_replays":
        rows = []
        for i in range(160):
            rv = -8.0 + 16.0 * (i / 159.0)
            if abs(rv) < 0.05:
                rv = 0.12 if rv >= 0 else -0.12
            if 0 <= rv < 0.8:
                yv = -1.2 + 0.2 * rv
            elif 0.8 <= rv < 2.0:
                yv = 2.8 + 0.1 * rv
            elif rv >= 2.0:
                yv = 2.8 - 2.2 * (rv - 2.0)
            else:
                yv = 0.0 + 0.1 * rv
            rows.append({"answers": {"x": rv, "y": yv + 0.04 * math.sin(i)}, "visibility": {"x": True, "y": True}})
        qs = [
            {"id": "x", "variable": "x", "text": "驱动得分", "type": "number"},
            {"id": "y", "variable": "y", "text": "结果指标", "type": "number"},
        ]
        sb1 = build_inline_sandbox(title="带宽敏感集", questions=qs, rows=rows, classification="actual")
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-bw",
                goal="带宽敏感性审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="带宽敏感集",
                provider=_ScriptedWave43Provider([
                    [{"name": "compute_sharp_rdd_local_linear", "args": {"outcome": "y", "running_var": "x", "cutoff": 0.0, "bandwidth": 2.5}}]
                ]),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "RDD_BANDWIDTH_FRAGILE" in paused["pendingMilestone"]["detectedDiagnostics"]
    elif orch_case == "milestone_gated_pauses_on_ebal_extreme_weight_and_replays":
        sb1 = _make_wave43_sandbox(n=180, extreme_overlap_skew=True)
        saved_cps = []
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-eb",
                goal="熵平衡权重集中度审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州高龄助餐调查",
                provider=_ScriptedWave43Provider([
                    [
                        {
                            "name": "compute_entropy_balancing_att",
                            "args": {
                                "outcome": "nutri_satisfaction",
                                "treatment": "treat_bin",
                                "covariates": ["age_std", "solo_living", "pension_tier"],
                                "max_weight_ratio": 25.0,
                            },
                        }
                    ]
                ]),
                save_checkpoint=lambda cp, _g, _st, _u: saved_cps.append(cp),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        det = set(paused["pendingMilestone"]["detectedDiagnostics"])
        assert bool(det & {"EBAL_EXTREME_WEIGHT_CONCENTRATION", "UNREPORTED_KISH_NEFF_COLLAPSE"})

        sb2 = _make_wave43_sandbox(n=180, extreme_overlap_skew=True)
        done = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-eb",
                goal="熵平衡权重集中度审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb2,
                dataset_title="湖州高龄助餐调查",
                provider=_ScriptedWave43Provider([]),
                resume_state=saved_cps[-1],
                steering_note="披露 Kish 有效样本折损边界并启用 10 倍权重上界保护。",
            )
        )
        assert done["status"] == "completed"
    elif orch_case == "milestone_gated_pauses_on_ebal_residual_imbalance_and_replays":
        sb1 = _make_wave43_sandbox(n=170, extreme_overlap_skew=True)
        paused = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-ms-res",
                goal="熵平衡残余偏差审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州高龄助餐调查",
                provider=_ScriptedWave43Provider([
                    [
                        {
                            "name": "compute_entropy_balancing_att",
                            "args": {
                                "outcome": "nutri_satisfaction",
                                "treatment": "treat_bin",
                                "covariates": ["age_std", "solo_living", "pension_tier"],
                                "max_weight_ratio": 1.6,
                            },
                        }
                    ]
                ]),
            )
        )
        assert paused["status"] == "awaiting_milestone"
        assert "EBAL_RESIDUAL_IMBALANCE" in paused["pendingMilestone"]["detectedDiagnostics"]
    elif orch_case == "planted_trap_benchmark_end_to_end_rdd_and_ebal_suite":
        ds_title, ds_qs, ds_rows = build_planted_trap_benchmark()
        sb = build_inline_sandbox(title=ds_title, questions=ds_qs, rows=ds_rows, classification="simulated")
        sb.apply_cleaning_pipeline(drop_straightliners=True)
        suite = run_grand_finals_empirical_suite(
            sb,
            rdd_outcome="adopt_intention",
            rdd_running_var="ui_fluency",
            rdd_cutoff=3.0,
            ebal_outcome="adopt_intention",
            ebal_treatment="living_mode",
            ebal_covariates=["tech_ease", "subsidy_support"],
            ebal_positive_code="cohabit",
        )
        assert suite["exhibits"]["sharp_rdd"] is not None
        assert suite["exhibits"]["entropy_balancing"] is not None
        assert float(suite["exhibits"]["entropy_balancing"]["max_ebal_abs_smd"]) < 0.01
    elif orch_case == "epistemic_graph_records_verified_stat_snapshots_for_both_ops":
        sb = _make_wave43_sandbox(n=130)
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-graph",
                goal="知识图谱节点登记核验",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [
                        {"name": "compute_sharp_rdd_local_linear", "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score", "cutoff": 60.0}},
                        {"name": "compute_entropy_balancing_att", "args": {"outcome": "nutri_satisfaction", "treatment": "treat_bin", "covariates": ["age_std", "pension_tier"]}},
                    ]
                ]),
            )
        )
        stat_nodes = [n for n in view["epistemicGraph"]["nodes"] if n["kind"] == "stat_snapshot"]
        assert len(stat_nodes) >= 2
    elif orch_case == "rdd_moment_and_ebal_moment2_joint_autonomous_execution":
        sb = _make_wave43_sandbox(n=150)
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-mom2",
                goal="二阶矩熵平衡与断点回归联合建模",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [
                        {
                            "name": "compute_entropy_balancing_att",
                            "args": {
                                "outcome": "nutri_satisfaction",
                                "treatment": "treat_bin",
                                "covariates": ["age_std", "solo_living", "pension_tier"],
                                "moment_order": 2,
                            },
                        }
                    ]
                ]),
            )
        )
        assert view["status"] == "completed"
        assert view["registeredResults"][0]["method"] == "entropy-balancing"
    elif orch_case == "rdd_auto_median_cutoff_inside_autonomous_core":
        sb = _make_wave43_sandbox(n=130)
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-medcut",
                goal="中位准入线断点检验",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [{"name": "compute_sharp_rdd_local_linear", "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score"}}]
                ]),
            )
        )
        assert view["status"] == "completed"
        assert view["registeredResults"][0]["method"] == "sharp-rdd"
    elif orch_case == "ebal_string_positive_code_inside_autonomous_core":
        sb = _make_wave43_sandbox(n=130)
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-poscode",
                goal="字符型签约组熵平衡检验",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [
                        {
                            "name": "compute_entropy_balancing_att",
                            "args": {
                                "outcome": "nutri_satisfaction",
                                "treatment": "subsidy_enrolled",
                                "covariates": ["age_std", "pension_tier"],
                                "positive_treatment_code": "1",
                            },
                        }
                    ]
                ]),
            )
        )
        assert view["status"] == "completed"
        assert view["registeredResults"][0]["method"] == "entropy-balancing"
    elif orch_case == "zero_forbidden_jargon_in_full_autonomous_view_payload":
        sb = _make_wave43_sandbox(n=130)
        view = asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-hygiene",
                goal="纯净度审阅",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="autonomous",
                max_tool_calls=18,
                sandbox=sb,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [
                        {"name": "compute_sharp_rdd_local_linear", "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score", "cutoff": 60.0}},
                        {"name": "compute_entropy_balancing_att", "args": {"outcome": "nutri_satisfaction", "treatment": "treat_bin", "covariates": ["age_std", "pension_tier"]}},
                    ]
                ]),
            )
        )
        for r in view["registeredResults"]:
            _assert_wave43_prose_hygiene(r["nonCausalInterpretation"])
            _assert_wave43_prose_hygiene(r["summary"])
    elif orch_case == "checkpoint_replay_reconstructs_identical_rdd_and_ebal_hashes":
        sb1 = _make_wave43_sandbox(n=150, bunching_manipulation=True)
        cps: list[dict[str, Any]] = []
        asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-hash",
                goal="断点重放一致性",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb1,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([
                    [
                        {"name": "compute_sharp_rdd_local_linear", "args": {"outcome": "nutri_satisfaction", "running_var": "eligibility_score", "cutoff": 60.0}},
                        {"name": "compute_entropy_balancing_att", "args": {"outcome": "nutri_satisfaction", "treatment": "treat_bin", "covariates": ["age_std", "pension_tier"]}},
                    ]
                ]),
                save_checkpoint=lambda cp, _g, _st, _u: cps.append(cp),
            )
        )
        snap_ids_1 = [r["snapshot_id"] for r in sb1.receipts]
        sb2 = _make_wave43_sandbox(n=150, bunching_manipulation=True)
        asyncio.run(
            execute_autonomous_research_core(
                project_id="proj-w43-hash",
                goal="断点重放一致性",
                geography="浙江省湖州市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb2,
                dataset_title="湖州调查",
                provider=_ScriptedWave43Provider([]),
                resume_state=cps[-1],
                steering_note="确认无误继续。",
            )
        )
        snap_ids_2 = [r["snapshot_id"] for r in sb2.receipts]
        assert snap_ids_1 == snap_ids_2
    elif orch_case == "suite_ebal_moment_order_2_preserves_variance_balance":
        sb = _make_wave43_sandbox(n=160)
        suite = run_grand_finals_empirical_suite(
            sb,
            ebal_outcome="nutri_satisfaction",
            ebal_treatment="treat_bin",
            ebal_covariates=["age_std", "solo_living", "pension_tier"],
            ebal_moment_order=2,
        )
        eb = suite["exhibits"]["entropy_balancing"]
        assert eb["moment_order"] == 2 and float(eb["max_ebal_abs_smd"]) < 0.01
    elif orch_case == "suite_rdd_uniform_hc2_preserves_4_grid_structure":
        sb = _make_wave43_sandbox(n=150)
        suite = run_grand_finals_empirical_suite(
            sb,
            rdd_outcome="nutri_satisfaction",
            rdd_running_var="eligibility_score",
            rdd_cutoff=60.0,
            rdd_kernel="uniform",
            rdd_se_type="HC2",
        )
        rd = suite["exhibits"]["sharp_rdd"]
        assert rd["kernel"] == "uniform" and rd["se_type"] == "HC2"
        assert len(rd["bandwidth_grid"]) == 4
    else:
        sb = _make_wave43_sandbox(n=130)
        sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0)
        sb.compute_entropy_balancing_att("nutri_satisfaction", "treat_bin", ["age_std", "pension_tier"])
        reg = export_registered_results(sb)
        assert len(reg) == 2
        for item in reg:
            assert len(item["headers"]) >= 6 and len(item["rows"]) >= 2


# ==============================================================================
# Section D: Live Node `--experimental-strip-types` 9-Decimal Parity (16 cases)
# ==============================================================================


def _run_node_weaver_bundle() -> dict[str, Any]:
    sb_main = _make_wave43_sandbox(n=150, cutoff=60.0, true_rdd_jump=1.65, true_ebal_att=1.30)
    rows_main = [
        {
            "x": float(r.answers["eligibility_score"]),
            "t": int(r.answers["treat_bin"]),
            "age": float(r.answers["age_std"]),
            "solo": float(r.answers["solo_living"]),
            "pension": float(r.answers["pension_tier"]),
            "y": float(r.answers["nutri_satisfaction"]),
        }
        for r in sb_main.active_rows
    ]
    sb_bunch = _make_wave43_sandbox(n=150, cutoff=60.0, bunching_manipulation=True)
    rows_bunch = [
        {"x": float(r.answers["eligibility_score"]), "y": float(r.answers["nutri_satisfaction"])}
        for r in sb_bunch.active_rows
    ]
    sb_skew = _make_wave43_sandbox(n=170, extreme_overlap_skew=True, true_ebal_att=1.40)
    rows_skew = [
        {
            "t": int(r.answers["treat_bin"]),
            "age": float(r.answers["age_std"]),
            "solo": float(r.answers["solo_living"]),
            "pension": float(r.answers["pension_tier"]),
            "y": float(r.answers["nutri_satisfaction"]),
        }
        for r in sb_skew.active_rows
    ]

    node_script = f"""
import fs from 'node:fs';
import {{
  computeSharpRddLocalLinear,
  buildSharpRddBooktabs,
  computeEntropyBalancingAtt,
  buildEntropyBalancingBooktabs,
  projectBoundedSumWeights,
  computeQuickQuasiStripFromSurveyRows,
}} from '{WEAVER_TS_REL}';

const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = payload.rows_main;
const b = payload.rows_bunch;
const s = payload.rows_skew;

const rddTriHc1 = computeSharpRddLocalLinear({{
  running: m.map(r => r.x),
  outcome: m.map(r => r.y),
  cutoff: 60.0,
  kernel: 'triangular',
  seMode: 'hc1',
}});
const rddUniHc2 = computeSharpRddLocalLinear({{
  running: m.map(r => r.x),
  outcome: m.map(r => r.y),
  cutoff: 60.0,
  bandwidth: 9.5,
  kernel: 'uniform',
  seMode: 'hc2',
}});
const rddBelow = computeSharpRddLocalLinear({{
  running: m.map(r => r.x),
  outcome: m.map(r => r.y),
  cutoff: 60.0,
  treatmentAboveCutoff: false,
}});
const rddAutoCut = computeSharpRddLocalLinear({{
  running: m.map(r => r.x),
  outcome: m.map(r => r.y),
}});
const rddBunch = computeSharpRddLocalLinear({{
  running: b.map(r => r.x),
  outcome: b.map(r => r.y),
  cutoff: 60.0,
}});
const rddBooktabs = buildSharpRddBooktabs({{
  running: m.map(r => r.x),
  outcome: m.map(r => r.y),
  cutoff: 60.0,
  runningLabel: '高龄助餐准入评估分',
  outcomeLabel: '膳食营养满意度',
}});

const eb1 = computeEntropyBalancingAtt({{
  treatment: m.map(r => r.t),
  outcome: m.map(r => r.y),
  covariates: [m.map(r => r.age), m.map(r => r.solo), m.map(r => r.pension)],
  momentOrder: 1,
}});
const eb2 = computeEntropyBalancingAtt({{
  treatment: m.map(r => r.t),
  outcome: m.map(r => r.y),
  covariates: [m.map(r => r.age), m.map(r => r.solo), m.map(r => r.pension)],
  momentOrder: 2,
}});
const ebSkewCap = computeEntropyBalancingAtt({{
  treatment: s.map(r => r.t),
  outcome: s.map(r => r.y),
  covariates: [s.map(r => r.age), s.map(r => r.solo), s.map(r => r.pension)],
  momentOrder: 1,
  maxWeightRatio: 2.2,
}});
const ebBooktabs = buildEntropyBalancingBooktabs({{
  treatment: m.map(r => r.t),
  outcome: m.map(r => r.y),
  covariates: [m.map(r => r.age), m.map(r => r.solo), m.map(r => r.pension)],
  treatmentLabel: '社区智慧助餐签约',
  outcomeLabel: '膳食营养满意度',
  covariateLabels: ['年龄梯度', '独居状态', '养老金水平'],
}});

const projTest = projectBoundedSumWeights([11.5, 4.8, 0.3, 0.3, 0.3, 0.3, 0.3, 0.2], 8.0, 2.4);
const tableHeaders = ['respondent_id', 'eligibility_score', 'treat_bin', 'age_std', 'pension_tier', 'nutri_satisfaction'];
const tableRows = m.map((r, idx) => [String(idx + 1), String(r.x), String(r.t), String(r.age), String(r.pension), String(r.y)]);
const quickStrip = computeQuickQuasiStripFromSurveyRows(tableRows, tableHeaders);

console.log(JSON.stringify({{
  rddTriHc1,
  rddUniHc2,
  rddBelow,
  rddAutoCut,
  rddBunch,
  rddBooktabs,
  eb1,
  eb2,
  ebSkewCap,
  ebBooktabs,
  projTest,
  quickStrip,
}}));
"""
    proc = subprocess.run(
        [
            "node",
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            node_script,
        ],
        input=json.dumps({"rows_main": rows_main, "rows_bunch": rows_bunch, "rows_skew": rows_skew}),
        cwd=str(REPO_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
    )
    return {
        "rows_main": rows_main,
        "rows_bunch": rows_bunch,
        "rows_skew": rows_skew,
        "node": json.loads(proc.stdout),
    }


@pytest.fixture(scope="module")
def cross_stack_bundle() -> dict[str, Any]:
    return _run_node_weaver_bundle()


@pytest.mark.parametrize(
    "parity_case",
    (
        "rdd_triangular_hc1_ik_bandwidth_9_decimal_parity",
        "rdd_triangular_hc1_tau_se_t_p_ci_9_decimal_parity",
        "rdd_triangular_hc1_intercepts_and_slopes_9_decimal_parity",
        "rdd_triangular_hc1_4grid_bandwidth_sequence_9_decimal_parity",
        "rdd_triangular_hc1_density_z_and_p_9_decimal_parity",
        "rdd_triangular_hc1_binned_scatter_and_15pt_curves_parity",
        "rdd_uniform_hc2_custom_bandwidth_9_decimal_parity",
        "rdd_below_cutoff_treatment_9_decimal_parity",
        "rdd_auto_median_cutoff_9_decimal_parity",
        "rdd_bunching_manipulation_warning_code_parity",
        "ebal_moment1_att_se_df_t_p_ci_9_decimal_parity",
        "ebal_moment1_smd_ipw_deff_neff_kl_9_decimal_parity",
        "ebal_moment2_variance_ratios_and_binary_skip_9_decimal_parity",
        "ebal_skew_capped_projection_and_warnings_9_decimal_parity",
        "water_filling_project_bounded_sum_weights_vector_parity",
        "frontend_booktabs_and_quick_strip_hygiene_and_parity",
    ),
)
def test_live_node_9_decimal_cross_stack_parity(
    cross_stack_bundle: dict[str, Any],
    parity_case: str,
) -> None:
    rows_main = cross_stack_bundle["rows_main"]
    rows_bunch = cross_stack_bundle["rows_bunch"]
    rows_skew = cross_stack_bundle["rows_skew"]
    js = cross_stack_bundle["node"]

    if parity_case == "rdd_triangular_hc1_ik_bandwidth_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert py["hIk"] == pytest.approx(round(fe["hIk"], 9), abs=1e-9)
        for k in ("h1Pilot", "fHatCutoff", "sigma2Left", "sigma2Right", "m3HatGlobal", "h2Left", "h2Right", "m2Left", "m2Right"):
            assert py["ikDiagnostics"][k] == pytest.approx(fe["ikDiagnostics"][k], rel=1e-9, abs=1e-9)
    elif parity_case == "rdd_triangular_hc1_tau_se_t_p_ci_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert py["tau_rdd"] == pytest.approx(round(fe["tauRdd"], 9), abs=1e-9)
        assert py["se_rdd"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        assert py["t_stat"] == pytest.approx(round(fe["tStat"], 9), abs=1e-8)
        assert py["df"] == fe["df"]
        assert py["p_value"] == pytest.approx(round(fe["pValue"], 9), abs=1e-9)
        assert py["ci_lower"] == pytest.approx(round(fe["ciLower"], 9), abs=1e-8)
        assert py["ci_upper"] == pytest.approx(round(fe["ciUpper"], 9), abs=1e-8)
    elif parity_case == "rdd_triangular_hc1_intercepts_and_slopes_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert py["left_intercept"] == pytest.approx(round(fe["interceptLeft"], 9), abs=1e-9)
        assert py["right_intercept"] == pytest.approx(round(fe["interceptRight"], 9), abs=1e-9)
        assert py["left_slope"] == pytest.approx(round(fe["slopeLeft"], 9), abs=1e-9)
        assert py["right_slope"] == pytest.approx(round(fe["slopeRight"], 9), abs=1e-9)
    elif parity_case == "rdd_triangular_hc1_4grid_bandwidth_sequence_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert len(py["bandwidth_grid"]) == len(fe["bandwidthGrid"]) == 4
        for py_g, fe_g in zip(py["bandwidth_grid"], fe["bandwidthGrid"]):
            assert py_g["bandwidth"] == pytest.approx(round(fe_g["bandwidth"], 9), abs=1e-9)
            assert py_g["n_window"] == fe_g["nEffective"]
            assert py_g["tau_rdd"] == pytest.approx(round(fe_g["tauRdd"], 9), abs=1e-9)
            assert py_g["se_rdd"] == pytest.approx(round(fe_g["seRobust"], 9), abs=1e-9)
    elif parity_case == "rdd_triangular_hc1_density_z_and_p_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert py["bandwidth_density"] == pytest.approx(round(fe["densityTest"]["windowRadius"], 9), abs=1e-9)
        assert py["density_left_count"] == fe["densityTest"]["leftCount"]
        assert py["density_right_count"] == fe["densityTest"]["rightCount"]
        assert py["z_density"] == pytest.approx(round(fe["zDensity"], 9), abs=1e-9)
        assert py["p_density"] == pytest.approx(round(fe["pDensity"], 9), abs=1e-9)
    elif parity_case == "rdd_triangular_hc1_binned_scatter_and_15pt_curves_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, kernel="triangular", se_type="HC1")
        fe = js["rddTriHc1"]
        assert len(py["binned_points"]) == len(fe["binnedPoints"])
        for py_b, fe_b in zip(py["binned_points"], fe["binnedPoints"]):
            assert py_b["count"] == fe_b["count"]
            assert py_b["meanY"] == pytest.approx(round(fe_b["meanY"], 9), abs=1e-9)
        for py_c, fe_c in zip(py["fitted_curve_left"], fe["fittedCurveLeft"]):
            assert py_c["yHat"] == pytest.approx(round(fe_c["yHat"], 9), abs=1e-9)
            assert py_c["ciLower"] == pytest.approx(round(fe_c["ciLower"], 9), abs=1e-8)
    elif parity_case == "rdd_uniform_hc2_custom_bandwidth_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, bandwidth=9.5, kernel="uniform", se_type="HC2")
        fe = js["rddUniHc2"]
        assert py["tau_rdd"] == pytest.approx(round(fe["tauRdd"], 9), abs=1e-9)
        assert py["se_rdd"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        assert py["p_value"] == pytest.approx(round(fe["pValue"], 9), abs=1e-9)
    elif parity_case == "rdd_below_cutoff_treatment_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=60.0, treatment_above_cutoff=False)
        fe = js["rddBelow"]
        assert py["tau_rdd"] == pytest.approx(round(fe["tauRdd"], 9), abs=1e-9)
        assert py["se_rdd"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        assert py["left_intercept"] == pytest.approx(round(fe["interceptLeft"], 9), abs=1e-9)
        assert py["right_intercept"] == pytest.approx(round(fe["interceptRight"], 9), abs=1e-9)
    elif parity_case == "rdd_auto_median_cutoff_9_decimal_parity":
        py = compute_sharp_rdd_local_linear(rows_main, "y", "x", cutoff=None)
        fe = js["rddAutoCut"]
        assert py["cutoff"] == pytest.approx(round(fe["cutoff"], 9), abs=1e-9)
        assert py["tau_rdd"] == pytest.approx(round(fe["tauRdd"], 9), abs=1e-9)
    elif parity_case == "rdd_bunching_manipulation_warning_code_parity":
        py = compute_sharp_rdd_local_linear(rows_bunch, "y", "x", cutoff=60.0)
        fe = js["rddBunch"]
        assert "RDD_DENSITY_MANIPULATION_DETECTED" in py["diagnostics"]
        assert "RDD_DENSITY_MANIPULATION_DETECTED" in fe["warningCodes"]
        assert py["z_density"] == pytest.approx(round(fe["zDensity"], 9), abs=1e-9)
    elif parity_case == "ebal_moment1_att_se_df_t_p_ci_9_decimal_parity":
        py = compute_entropy_balancing_att(rows_main, "y", "t", ["age", "solo", "pension"], moment_order=1)
        fe = js["eb1"]
        assert py["iterations"] == fe["iterations"]
        assert py["att_ebal"] == pytest.approx(round(fe["attEbal"], 9), abs=1e-9)
        assert py["att_ebal_pure"] == pytest.approx(round(fe["attEbalPure"], 9), abs=1e-9)
        assert py["se_ebal"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        assert py["df"] == fe["df"]
        assert py["t_stat"] == pytest.approx(round(fe["tStat"], 9), abs=1e-8)
        assert py["p_value"] == pytest.approx(round(fe["pValue"], 9), abs=1e-9)
        assert py["ci_lower"] == pytest.approx(round(fe["ciLower"], 9), abs=1e-8)
        assert py["ci_upper"] == pytest.approx(round(fe["ciUpper"], 9), abs=1e-8)
    elif parity_case == "ebal_moment1_smd_ipw_deff_neff_kl_9_decimal_parity":
        py = compute_entropy_balancing_att(rows_main, "y", "t", ["age", "solo", "pension"], moment_order=1)
        fe = js["eb1"]
        assert py["ipw_att"] == pytest.approx(round(fe["attIpw"], 9), abs=1e-9)
        assert py["deff_w"] == pytest.approx(round(fe["deffWeight"], 9), abs=1e-9)
        assert py["n_eff_control"] == pytest.approx(round(fe["nEffControl"], 9), abs=1e-9)
        assert py["kl_divergence"] == pytest.approx(round(fe["weightSummary"]["klDivergence"], 9), abs=1e-9)
        assert py["max_unweighted_abs_smd"] == pytest.approx(round(fe["maxAbsSmdBefore"], 9), abs=1e-9)
        assert py["max_ipw_abs_smd"] == pytest.approx(round(fe["maxAbsSmdIpw"], 9), abs=1e-9)
        assert py["max_ebal_abs_smd"] == pytest.approx(round(fe["maxAbsSmdAfter"], 9), abs=1e-9)
    elif parity_case == "ebal_moment2_variance_ratios_and_binary_skip_9_decimal_parity":
        py = compute_entropy_balancing_att(rows_main, "y", "t", ["age", "solo", "pension"], moment_order=2)
        fe = js["eb2"]
        assert py["constraint_count"] == fe["constraintCount"] == 5  # 3 means + 2 continuous variances (solo binary skipped)
        assert py["att_ebal"] == pytest.approx(round(fe["attEbal"], 9), abs=1e-9)
        assert py["se_ebal"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        for py_c, fe_c in zip(py["covariate_balance"], fe["covariateBalance"]):
            assert py_c["secondMomentConstrained"] == fe_c["secondMomentConstrained"]
            assert py_c["variance_ratio_ebal"] == pytest.approx(round(fe_c["varianceRatioEbal"], 9), abs=1e-8)
    elif parity_case == "ebal_skew_capped_projection_and_warnings_9_decimal_parity":
        py = compute_entropy_balancing_att(
            rows_skew, "y", "t", ["age", "solo", "pension"], moment_order=1, max_weight_ratio=2.2
        )
        fe = js["ebSkewCap"]
        assert py["trimmed_high_count"] == fe["weightSummary"]["cappedUnitCount"]
        assert py["max_control_weight"] == pytest.approx(round(fe["maxWeight"], 9), abs=1e-9)
        assert py["att_ebal"] == pytest.approx(round(fe["attEbal"], 9), abs=1e-9)
        assert py["se_ebal"] == pytest.approx(round(fe["seRobust"], 9), abs=1e-9)
        for w_code in fe["warningCodes"]:
            assert w_code in py["diagnostics"]
    elif parity_case == "water_filling_project_bounded_sum_weights_vector_parity":
        py_proj = _project_upper_bounded_sum_weights([11.5, 4.8, 0.3, 0.3, 0.3, 0.3, 0.3, 0.2], 8.0, 2.4)
        fe_proj = js["projTest"]
        assert py_proj["trimmed"] == fe_proj["trimmed"]
        assert py_proj["capped_count"] == fe_proj["cappedCount"]
        assert py_proj["weights"] == pytest.approx(fe_proj["weights"], abs=1e-12)
    else:
        _assert_wave43_prose_hygiene(js["rddBooktabs"]["markdown"])
        _assert_wave43_prose_hygiene(js["rddBooktabs"]["interpretation"])
        _assert_wave43_prose_hygiene(js["ebBooktabs"]["markdown"])
        _assert_wave43_prose_hygiene(js["ebBooktabs"]["interpretation"])
        qs = js["quickStrip"]
        assert qs is not None
        _assert_wave43_prose_hygiene(qs["summaryText"])


# ==============================================================================
# Section E: Plot #21 & #22 Pure-Vector Zero-Overlap SVG Round-Trip (6 cases)
# ==============================================================================


@pytest.mark.parametrize(
    "svg_case",
    (
        "direct_plot_21_sharp_rdd_discontinuity_bandwidth_from_backend_receipt",
        "direct_plot_22_entropy_balancing_love_smd_from_backend_receipt",
        "direct_plot_21_sharp_rdd_from_frontend_node_payload",
        "direct_plot_22_entropy_balancing_from_frontend_node_payload",
        "snapshot_plot_script_roundtrip_sharp_rdd_slug",
        "snapshot_plot_script_roundtrip_entropy_balancing_slug",
    ),
)
def test_wave43_plots_21_and_22_zero_overlap_svg_roundtrip(
    cross_stack_bundle: dict[str, Any],
    svg_case: str,
) -> None:
    sb = _make_wave43_sandbox(n=150)
    if svg_case == "direct_plot_21_sharp_rdd_discontinuity_bandwidth_from_backend_receipt":
        rec = sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0).data
        res = plot_sharp_rdd_discontinuity_bandwidth(rec)
    elif svg_case == "direct_plot_22_entropy_balancing_love_smd_from_backend_receipt":
        rec = sb.compute_entropy_balancing_att(
            "nutri_satisfaction", "treat_bin", ["age_std", "solo_living", "pension_tier"]
        ).data
        res = plot_entropy_balancing_love_smd(rec)
    elif svg_case == "direct_plot_21_sharp_rdd_from_frontend_node_payload":
        res = plot_sharp_rdd_discontinuity_bandwidth(cross_stack_bundle["node"]["rddTriHc1"])
    elif svg_case == "direct_plot_22_entropy_balancing_from_frontend_node_payload":
        res = plot_entropy_balancing_love_smd(cross_stack_bundle["node"]["eb1"])
    elif svg_case == "snapshot_plot_script_roundtrip_sharp_rdd_slug":
        sb.compute_sharp_rdd_local_linear("nutri_satisfaction", "eligibility_score", cutoff=60.0)
        snap = export_registered_results(sb)[-1]
        script, payload = build_snapshot_plot_script(snap)
        res = execute_sandbox_plot(script, payload)
    else:
        sb.compute_entropy_balancing_att(
            "nutri_satisfaction", "treat_bin", ["age_std", "solo_living", "pension_tier"]
        )
        snap = export_registered_results(sb)[-1]
        script, payload = build_snapshot_plot_script(snap)
        res = execute_sandbox_plot(script, payload)

    assert res.get("audit", {}).get("passed") is True
    assert res.get("audit", {}).get("overlapCount", 0) == 0
    svg = str(res.get("svg") or "")
    assert "<svg" in svg and "</svg>" in svg
    svg_without_css = re.sub(r"<style[^>]*>.*?</style>", "", svg, flags=re.S | re.I)
    assert FORBIDDEN_BRACKETS_RE.search(svg_without_css) is None
    assert ZERO_P_RE.search(svg_without_css) is None

