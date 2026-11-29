"""Permanent CI guard #54 (CI-BE-54) for Psychometric Convergent/Discriminant Validity & Spatial Moran's I / LISA.

Locks deterministic closed-form / Principal-Axis-Factoring (PAF) & Cliff-Ord randomization mathematics, listwise
missing-row deletion (zero mean imputation), diagnostic flags, autonomous research snapshot registration
(`psychometric-validity`, `spatial-moran`), pure-Chinese non-causal academic prose hygiene, and live Node-vs-Python
cross-stack numerical parity against `apps/frontend/lib/psychometric-and-spatial-weaver.ts`:
1. `compute_measurement_validity_fornell_larcker` (Fornell & Larcker 1981; Henseler, Ringle & Sarstedt 2015):
   - 2..10 multi-item latent constructs, PAF 1-factor standardized loadings (`1e-8` convergence), Cronbach's alpha,
     Composite Reliability (`CR >= 0.70`), Average Variance Extracted (`AVE >= 0.50`);
   - Fornell-Larcker criterion (`sqrt(AVE_c) > |r_{ab}|`) & Heterotrait-Monotrait ratio (`HTMT < 0.85`);
   - Low-loading item diagnostics with projected post-deletion `AVE` lift prescriptions.
2. `compute_spatial_morans_i` (Cliff & Ord 1981; Anselin 1995):
   - 2D coordinate K-Nearest-Neighbors (`knn`), inverse Euclidean distance (`inverse_distance`), precomputed `W`,
     and spatial group contiguity row-standardized weights (`w_{ii} = 0`, `sum_j w_{ij} = 1`);
   - Exact Cliff-Ord randomization variance (`S0, S1, S2`, sample kurtosis `b2`), normal `Z` / `p_normal`,
     bit-exact Mulberry32 Monte-Carlo permutation `p_permutation`, and Local LISA `HH / LL / HL / LH` quadrants.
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
    compute_measurement_validity_fornell_larcker,
    compute_spatial_morans_i,
)

PII_CANARY = "受访者加密身份证号330106199805059999_王某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"导致|直接驱动|证明因果|彻底消除内生性")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK)\b|沙盒|算子|有向图|有向无环图|大语言模型|大模型|Q/A",
    re.IGNORECASE,
)


def _assert_century_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden lenticular bracket in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into outbound prose"


# ==============================================================================
# 1. Psychometric Convergent & Discriminant Validity (CR / AVE / FL / HTMT) — 36 cases
# ==============================================================================


def _make_validity_sandbox(
    *,
    n: int = 180,
    construct_loadings: list[tuple[str, list[float]]],
    latent_corr: float = 0.35,
    missing_count: int = 0,
    use_choice_codes: bool = False,
    seed: int = 20263901,
    classification: str = "actual",
) -> tuple[StatisticalSandbox, list[dict[str, Any]]]:
    rng = random.Random(seed)
    questions: list[dict[str, Any]] = []
    construct_specs: list[dict[str, Any]] = []

    for c_idx, (c_name, loads) in enumerate(construct_loadings):
        c_vars: list[str] = []
        for k_idx, _lam in enumerate(loads):
            v_code = f"c{c_idx + 1}_q{k_idx + 1}"
            c_vars.append(v_code)
            if use_choice_codes:
                questions.append({
                    "id": v_code,
                    "variable": v_code,
                    "text": f"{c_name}测量项{k_idx + 1}",
                    "type": "single",
                    "choices": [{"code": f"S{s}", "label": f"{s}分"} for s in range(1, 6)],
                })
            else:
                questions.append({
                    "id": v_code,
                    "variable": v_code,
                    "text": f"{c_name}测量项{k_idx + 1}",
                    "type": "number",
                })
        construct_specs.append({"name": c_name, "items": c_vars})

    questions.append({"id": "open_note", "variable": "open_note", "text": "开放隐私访谈备注", "type": "text"})
    vis = {q["id"]: True for q in questions}

    # Equicorrelated latent factor generator: F_c = sqrt(rho) * G + sqrt(1 - rho) * U_c
    rho = max(0.0, min(0.98, latent_corr))
    rows: list[dict[str, Any]] = []
    for i in range(n):
        g_common = rng.gauss(0.0, 1.0)
        ans: dict[str, Any] = {"open_note": f"{PII_CANARY}_{i}"}
        for c_idx, (_c_name, loads) in enumerate(construct_loadings):
            f_c = math.sqrt(rho) * g_common + math.sqrt(1.0 - rho) * rng.gauss(0.0, 1.0)
            for k_idx, lam in enumerate(loads):
                v_code = f"c{c_idx + 1}_q{k_idx + 1}"
                err_sd = math.sqrt(max(0.02, 1.0 - min(0.98, lam * lam)))
                raw_x = 3.0 + lam * f_c + err_sd * rng.gauss(0.0, 1.0)
                if i < missing_count and c_idx == 0 and k_idx == 0:
                    ans[v_code] = None
                elif use_choice_codes:
                    disc = min(5, max(1, int(round(raw_x))))
                    ans[v_code] = f"S{disc}"
                else:
                    ans[v_code] = round(raw_x, 5)
        rows.append({"answers": ans, "visibility": dict(vis)})

    sb = build_inline_sandbox(
        title="多维潜变量信效度核验数据集",
        questions=questions,
        rows=rows,
        classification=classification,
    )
    return sb, construct_specs


@pytest.mark.parametrize(
    "scenario_id",
    (
        "two_constructs_3items_clean_pass",
        "three_constructs_4items_clean_pass",
        "four_constructs_mixed_2_to_5_items_pass",
        "two_constructs_2items_closed_form_paf",
        "low_loading_item_triggers_ave_below_050_and_projected_ave_lift",
        "weak_noisy_items_trigger_cr_below_070",
        "high_latent_corr_092_triggers_fornell_larcker_and_htmt_violation",
        "borderline_htmt_strict_vs_lenient",
        "reverse_worded_negative_loading_handled_cleanly",
        "missing_rows_listwise_deletion_zero_imputation",
        "dict_construct_spec_format_supported",
        "likert_single_choice_labels_supported",
    ),
)
def test_measurement_validity_convergent_and_discriminant_scenarios(scenario_id: str) -> None:
    if scenario_id == "two_constructs_3items_clean_pass":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[("服务信任", [0.84, 0.80, 0.78]), ("续订意愿", [0.86, 0.82, 0.79])],
            latent_corr=0.32,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["overall_validity_passed"] is True
        assert res["all_convergent_passed"] is True
        assert res["all_fornell_larcker_passed"] is True
        assert res["all_htmt_passed"] is True
        assert "PSYCHOMETRIC_VALIDITY_PASSED" in res["diagnostics"]
    elif scenario_id == "three_constructs_4items_clean_pass":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[
                ("制度保障", [0.82, 0.79, 0.77, 0.80]),
                ("履约体验", [0.85, 0.81, 0.78, 0.76]),
                ("口碑推荐", [0.83, 0.84, 0.79, 0.77]),
            ],
            latent_corr=0.28,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["overall_validity_passed"] is True
        assert len(res["construct_summaries"]) == 3
        assert len(res["construct_pairs"]) == 3
    elif scenario_id == "four_constructs_mixed_2_to_5_items_pass":
        sb, specs = _make_validity_sandbox(
            n=220,
            construct_loadings=[
                ("价格透明", [0.86, 0.84]),
                ("热链品质", [0.82, 0.79, 0.77]),
                ("响应速度", [0.81, 0.80, 0.78, 0.76]),
                ("持续复购", [0.83, 0.81, 0.79, 0.77, 0.75]),
            ],
            latent_corr=0.25,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["overall_validity_passed"] is True
        assert len(res["construct_pairs"]) == 6
    elif scenario_id == "two_constructs_2items_closed_form_paf":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[("便捷感知", [0.85, 0.83]), ("安全信任", [0.84, 0.82])],
            latent_corr=0.30,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        c0 = res["construct_summaries"][0]
        assert c0["loadings"][0] == pytest.approx(c0["loadings"][1], abs=1e-4)
        assert res["overall_validity_passed"] is True
    elif scenario_id == "low_loading_item_triggers_ave_below_050_and_projected_ave_lift":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[("服务信任", [0.82, 0.80, 0.15, 0.12]), ("续订意愿", [0.85, 0.82, 0.79])],
            latent_corr=0.25,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["all_convergent_passed"] is False
        assert "PSYCHOMETRIC_AVE_BELOW_050" in res["diagnostics"]
        c0 = res["construct_summaries"][0]
        assert c0["ave"] < 0.50
        assert len(c0["low_loading_items"]) >= 1
        assert c0["low_loading_items"][0]["projected_ave_if_dropped"] > c0["ave"]
        assert len(res["remediation_suggestions"]) >= 1
    elif scenario_id == "weak_noisy_items_trigger_cr_below_070":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[("模糊构念", [0.32, 0.28, 0.30]), ("清晰构念", [0.85, 0.83, 0.81])],
            latent_corr=0.15,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert "PSYCHOMETRIC_CR_BELOW_070" in res["diagnostics"]
        assert "PSYCHOMETRIC_AVE_BELOW_050" in res["diagnostics"]
    elif scenario_id == "high_latent_corr_092_triggers_fornell_larcker_and_htmt_violation":
        sb, specs = _make_validity_sandbox(
            n=220,
            construct_loadings=[("高度同质A", [0.74, 0.72, 0.71, 0.73]), ("高度同质B", [0.73, 0.72, 0.71, 0.74])],
            latent_corr=0.98,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["all_fornell_larcker_passed"] is False
        assert res["all_htmt_passed"] is False
        assert "PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED" in res["diagnostics"]
        assert "PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD" in res["diagnostics"]
    elif scenario_id == "borderline_htmt_strict_vs_lenient":
        sb, specs = _make_validity_sandbox(
            n=300,
            construct_loadings=[("感知价值A", [0.86, 0.85, 0.84]), ("感知价值B", [0.86, 0.85, 0.84])],
            latent_corr=0.87,
            seed=20263918,
        )
        res_strict = sb.compute_measurement_validity_fornell_larcker(specs, htmt_threshold=0.80).data
        res_lenient = sb.compute_measurement_validity_fornell_larcker(specs, htmt_threshold=0.95).data
        assert res_strict["all_htmt_passed"] is False
        assert res_lenient["all_htmt_passed"] is True
        return
    elif scenario_id == "reverse_worded_negative_loading_handled_cleanly":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[("价格感知", [0.85, 0.83, -0.81]), ("服务满意", [0.84, 0.82, 0.80])],
            latent_corr=0.30,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        c0 = res["construct_summaries"][0]
        assert any(l_v < -0.60 for l_v in c0["loadings"])
        assert c0["ave"] > 0.55 and c0["cr"] > 0.75
    elif scenario_id == "missing_rows_listwise_deletion_zero_imputation":
        sb, specs = _make_validity_sandbox(
            n=150,
            construct_loadings=[("服务信任", [0.84, 0.81, 0.79]), ("续订意愿", [0.85, 0.82, 0.80])],
            missing_count=7,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["n_effective"] == 143
        assert res["missing_rows_excluded"] == 7
    elif scenario_id == "dict_construct_spec_format_supported":
        sb, _ = _make_validity_sandbox(
            construct_loadings=[("服务信任", [0.84, 0.81, 0.79]), ("续订意愿", [0.85, 0.82, 0.80])],
        )
        res = sb.compute_measurement_validity_fornell_larcker(
            {"服务信任": ["c1_q1", "c1_q2", "c1_q3"], "续订意愿": ["c2_q1", "c2_q2", "c2_q3"]}
        ).data
        assert res["overall_validity_passed"] is True
    else:  # likert_single_choice_labels_supported
        sb, specs = _make_validity_sandbox(
            n=200,
            construct_loadings=[("服务信任", [0.88, 0.86, 0.84]), ("续订意愿", [0.88, 0.85, 0.83])],
            latent_corr=0.25,
            use_choice_codes=True,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert res["n_effective"] == 200
        assert res["all_fornell_larcker_passed"] is True

    _assert_century_prose_hygiene(res["summary"])
    _assert_century_prose_hygiene(res["non_causal_note"])


@pytest.mark.parametrize(
    "math_case",
    (
        "congeneric_3item_exact_lambda_recovery",
        "tau_equivalent_equal_variance_alpha_equals_cr",
        "fornell_larcker_htmt_hybrid_matrix_geometry",
        "module_level_raw_dicts_validity",
        "scale_shift_invariance_of_loadings_ave_cr_htmt",
        "deterministic_repeat_result_hash",
    ),
)
def test_measurement_validity_paf_exact_recovery_and_module_wrapper(math_case: str) -> None:
    if math_case == "congeneric_3item_exact_lambda_recovery":
        # Construct exact sample with correlation matrix R_kl = lambda_k * lambda_l using orthogonal basis vectors
        # Basis vectors u0, u1, u2, u3 in R^8 orthogonal to 1_8 and each other with unit variance:
        b0 = [1, 1, 1, 1, -1, -1, -1, -1]
        b1 = [1, 1, -1, -1, 1, 1, -1, -1]
        b2 = [1, -1, 1, -1, 1, -1, 1, -1]
        b3 = [1, -1, -1, 1, -1, 1, 1, -1]
        # Repeat 4 times -> n = 32
        lams = (0.85, 0.75, 0.65)
        raw_rows: list[dict[str, Any]] = []
        for rep in range(4):
            for idx in range(8):
                f = float(b0[idx])
                e1, e2, e3 = float(b1[idx]), float(b2[idx]), float(b3[idx])
                g2 = float(b1[(idx + 1) % 8]) if rep % 2 == 0 else float(b2[(idx + 1) % 8])
                raw_rows.append({
                    "a1": lams[0] * f + math.sqrt(1.0 - lams[0] ** 2) * e1,
                    "a2": lams[1] * f + math.sqrt(1.0 - lams[1] ** 2) * e2,
                    "a3": lams[2] * f + math.sqrt(1.0 - lams[2] ** 2) * e3,
                    "b1": 0.80 * g2 + 0.60 * e1,
                    "b2": 0.80 * g2 - 0.60 * e2,
                })
        res = compute_measurement_validity_fornell_larcker(
            raw_rows,
            [{"name": "精确构念A", "items": ["a1", "a2", "a3"]}, {"name": "对照构念B", "items": ["b1", "b2"]}],
        )
        c_a = res["construct_summaries"][0]
        for k_i in range(3):
            assert c_a["loadings"][k_i] == pytest.approx(lams[k_i], abs=1e-3)
        expected_ave = sum(l * l for l in lams) / 3.0
        assert c_a["ave"] == pytest.approx(expected_ave, abs=1e-3)
    elif math_case == "tau_equivalent_equal_variance_alpha_equals_cr":
        # Under strict tau-equivalence + equal item variances, Cronbach's alpha == Composite Reliability CR!
        b0 = [1, 1, 1, 1, -1, -1, -1, -1]
        b1 = [1, 1, -1, -1, 1, 1, -1, -1]
        b2 = [1, -1, 1, -1, 1, -1, 1, -1]
        b3 = [1, -1, -1, 1, -1, 1, 1, -1]
        lam = 0.80
        err = 0.60
        raw_rows = []
        for _ in range(4):
            for idx in range(8):
                f = float(b0[idx])
                raw_rows.append({
                    "t1": lam * f + err * float(b1[idx]),
                    "t2": lam * f + err * float(b2[idx]),
                    "t3": lam * f + err * float(b3[idx]),
                    "u1": float(b1[idx]) + 0.5 * float(b2[idx]),
                    "u2": float(b1[idx]) + 0.5 * float(b3[idx]),
                })
        res = compute_measurement_validity_fornell_larcker(
            raw_rows,
            {"等载荷构念": ["t1", "t2", "t3"], "辅助构念": ["u1", "u2"]},
        )
        c0 = res["construct_summaries"][0]
        assert c0["cronbach_alpha"] == pytest.approx(c0["cr"], abs=1e-3)
    elif math_case == "fornell_larcker_htmt_hybrid_matrix_geometry":
        sb, specs = _make_validity_sandbox(
            construct_loadings=[
                ("构念一", [0.84, 0.80, 0.78]),
                ("构念二", [0.82, 0.79, 0.77]),
                ("构念三", [0.85, 0.81, 0.76]),
            ],
            latent_corr=0.35,
        )
        res = sb.compute_measurement_validity_fornell_larcker(specs).data
        mat = res["fornell_larcker_htmt_matrix"]
        assert len(mat) == 3 and all(len(rw) == 3 for rw in mat)
        for idx_c in range(3):
            assert mat[idx_c][idx_c] == res["construct_summaries"][idx_c]["sqrt_ave"]
        pair_01 = res["construct_pairs"][0]
        assert mat[1][0] == pair_01["correlation"]
        assert mat[0][1] == pair_01["htmt"]
    elif math_case == "module_level_raw_dicts_validity":
        sb, specs = _make_validity_sandbox(
            n=90,
            construct_loadings=[("信任", [0.83, 0.80, 0.77]), ("满意", [0.84, 0.81, 0.79])],
        )
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        r_mod = compute_measurement_validity_fornell_larcker(raw_dicts, specs)
        r_sb = sb.compute_measurement_validity_fornell_larcker(specs).data
        assert r_mod["fornell_larcker_htmt_matrix"] == r_sb["fornell_larcker_htmt_matrix"]
    elif math_case == "scale_shift_invariance_of_loadings_ave_cr_htmt":
        sb1, specs = _make_validity_sandbox(
            n=100,
            construct_loadings=[("信任", [0.83, 0.80, 0.77]), ("满意", [0.84, 0.81, 0.79])],
        )
        r1 = sb1.compute_measurement_validity_fornell_larcker(specs).data
        scaled_dicts = [
            {
                k: (v * 12.5 + 100.0 if isinstance(v, (int, float)) else v)
                for k, v in r.answers.items()
            }
            for r in sb1.active_rows
        ]
        r2 = compute_measurement_validity_fornell_larcker(scaled_dicts, specs)
        for c_i in range(2):
            assert r1["construct_summaries"][c_i]["ave"] == pytest.approx(r2["construct_summaries"][c_i]["ave"], abs=1e-4)
            assert r1["construct_summaries"][c_i]["cr"] == pytest.approx(r2["construct_summaries"][c_i]["cr"], abs=1e-4)
        assert r1["construct_pairs"][0]["htmt"] == pytest.approx(r2["construct_pairs"][0]["htmt"], abs=1e-4)
    else:  # deterministic_repeat_result_hash
        sb1, specs1 = _make_validity_sandbox(
            construct_loadings=[("信任", [0.83, 0.80, 0.77]), ("满意", [0.84, 0.81, 0.79])],
            seed=20263950,
        )
        sb2, specs2 = _make_validity_sandbox(
            construct_loadings=[("信任", [0.83, 0.80, 0.77]), ("满意", [0.84, 0.81, 0.79])],
            seed=20263950,
        )
        assert (
            sb1.compute_measurement_validity_fornell_larcker(specs1).data["result_hash"]
            == sb2.compute_measurement_validity_fornell_larcker(specs2).data["result_hash"]
        )


@pytest.mark.parametrize(
    ("bad_case", "expected_err"),
    (
        ("single_construct_rejected", "need_at_least_2_constructs"),
        ("empty_constructs_rejected", "need_at_least_2_constructs"),
        ("duplicate_construct_name_rejected", "duplicate_construct_name"),
        ("single_item_construct_rejected", "construct_requires_2_to_20_items"),
        ("duplicate_item_within_construct_rejected", "duplicate_item_within_construct"),
        ("cross_construct_shared_item_rejected", "cross_construct_duplicate_item_forbidden"),
        ("open_text_item_privacy_blocked", "open_text_withheld_by_privacy_guard"),
        ("insufficient_rows_or_zero_variance_rejected", "zero_variance_item_in_validity"),
    ),
)
def test_measurement_validity_fast_fail_and_privacy_guards(bad_case: str, expected_err: str) -> None:
    sb, _ = _make_validity_sandbox(
        n=60,
        construct_loadings=[("服务信任", [0.84, 0.80, 0.78]), ("续订意愿", [0.85, 0.81, 0.79])],
    )
    if bad_case == "single_construct_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker([{"name": "唯一构念", "items": ["c1_q1", "c1_q2"]}])
    elif bad_case == "empty_constructs_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker([])
    elif bad_case == "duplicate_construct_name_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "同名构念", "items": ["c1_q1", "c1_q2"]}, {"name": "同名构念", "items": ["c2_q1", "c2_q2"]}]
            )
    elif bad_case == "single_item_construct_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "单题构念", "items": ["c1_q1"]}, {"name": "正常构念", "items": ["c2_q1", "c2_q2"]}]
            )
    elif bad_case == "duplicate_item_within_construct_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "重复题项", "items": ["c1_q1", "c1_q1"]}, {"name": "正常构念", "items": ["c2_q1", "c2_q2"]}]
            )
    elif bad_case == "cross_construct_shared_item_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "构念甲", "items": ["c1_q1", "c1_q2"]}, {"name": "构念乙", "items": ["c1_q2", "c2_q2"]}]
            )
    elif bad_case == "open_text_item_privacy_blocked":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "隐私探测", "items": ["c1_q1", "open_note"]}, {"name": "正常构念", "items": ["c2_q1", "c2_q2"]}]
            )
    else:
        for r in sb.active_rows:
            r.answers["c1_q2"] = 3.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_measurement_validity_fornell_larcker(
                [{"name": "常数题项", "items": ["c1_q1", "c1_q2"]}, {"name": "正常构念", "items": ["c2_q1", "c2_q2"]}]
            )


@pytest.mark.parametrize(
    "hygiene_check",
    (
        "method_slug_psychometric_validity",
        "simulated_classification_flag",
        "booktabs_headers_5_plus_c",
        "variables_extracted_capped_at_4",
        "evidence_ref_matches_snapshot_id",
        "metrics_six_items_complete",
        "chinese_non_causal_interpretation_clean",
        "remediation_suggestions_prose_clean",
        "custom_cr_and_ave_thresholds",
        "pii_canary_never_leaks_into_receipt",
    ),
)
def test_measurement_validity_snapshot_and_prose_hygiene(hygiene_check: str) -> None:
    cls_tag = "simulated" if hygiene_check == "simulated_classification_flag" else "actual"
    loads = (
        [("服务信任", [0.82, 0.80, 0.22]), ("续订意愿", [0.85, 0.82, 0.79])]
        if hygiene_check == "remediation_suggestions_prose_clean"
        else [("服务信任", [0.84, 0.81, 0.79]), ("续订意愿", [0.85, 0.82, 0.80])]
    )
    sb, specs = _make_validity_sandbox(n=120, construct_loadings=loads, classification=cls_tag)
    if hygiene_check == "custom_cr_and_ave_thresholds":
        tr = sb.compute_measurement_validity_fornell_larcker(specs, cr_threshold=0.99, ave_threshold=0.95)
        assert tr.data["overall_validity_passed"] is False
        return

    tr = sb.compute_measurement_validity_fornell_larcker(specs)
    snap = export_registered_results(sb)[0]
    if hygiene_check == "method_slug_psychometric_validity":
        assert snap["method"] == "psychometric-validity"
    elif hygiene_check == "simulated_classification_flag":
        assert snap["classification"] == "simulated"
    elif hygiene_check == "booktabs_headers_5_plus_c":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 2
    elif hygiene_check == "variables_extracted_capped_at_4":
        assert snap["variables"] == ["c1_q1", "c1_q2", "c1_q3", "c2_q1"]
    elif hygiene_check == "evidence_ref_matches_snapshot_id":
        assert tr.evidence_refs == [snap["id"]]
    elif hygiene_check == "metrics_six_items_complete":
        assert len(snap["metrics"]) == 6
    elif hygiene_check == "chinese_non_causal_interpretation_clean":
        _assert_century_prose_hygiene(snap["nonCausalInterpretation"])
    elif hygiene_check == "remediation_suggestions_prose_clean":
        assert len(tr.data["remediation_suggestions"]) >= 1
        for sug in tr.data["remediation_suggestions"]:
            _assert_century_prose_hygiene(sug)
    else:
        assert PII_CANARY not in json.dumps(tr.data, ensure_ascii=False)


# ==============================================================================
# 2. Global Spatial Moran's I & Local LISA Four Quadrants — 36 cases
# ==============================================================================


def _make_spatial_grid_sandbox(
    *,
    side: int = 7,
    pattern: str = "clustered",
    missing_count: int = 0,
    seed: int = 20263920,
    classification: str = "actual",
) -> tuple[StatisticalSandbox, list[list[float]]]:
    rng = random.Random(seed)
    n_total = side * side
    questions = [
        {"id": "sp_y", "variable": "sp_y", "text": "街道助餐覆盖指数", "type": "number"},
        {"id": "lon_x", "variable": "lon_x", "text": "经度网格坐标", "type": "number"},
        {"id": "lat_y", "variable": "lat_y", "text": "纬度网格坐标", "type": "number"},
        {"id": "zone_grp", "variable": "zone_grp", "text": "所属片区板块", "type": "single"},
        {"id": "unit_lbl", "variable": "unit_lbl", "text": "街道社区单元名", "type": "single"},
        {"id": "open_note", "variable": "open_note", "text": "开放隐私备注", "type": "text"},
    ]
    vis = {q["id"]: True for q in questions}

    rows: list[dict[str, Any]] = []
    coords: list[tuple[int, int]] = []
    for r_i in range(side):
        for c_i in range(side):
            idx = r_i * side + c_i
            coords.append((r_i, c_i))
            zone = f"Z{(0 if r_i < side // 2 else 1) * 2 + (0 if c_i < side // 2 else 1)}"
            if pattern == "clustered":
                # Smooth NW high -> SE low gradient with slight noise
                val = 80.0 - 5.5 * (r_i + c_i) + rng.gauss(0.0, 1.2)
            elif pattern == "checkerboard":
                # Strict alternating high/low checkerboard -> negative spatial autocorrelation!
                val = (75.0 if (r_i + c_i) % 2 == 0 else 25.0) + rng.gauss(0.0, 0.8)
            else:
                val = 50.0 + rng.gauss(0.0, 8.0)

            rows.append({
                "answers": {
                    "sp_y": None if idx < missing_count else round(val, 5),
                    "lon_x": float(c_i),
                    "lat_y": float(r_i),
                    "zone_grp": zone,
                    "unit_lbl": f"网格单元R{r_i + 1}C{c_i + 1}",
                    "open_note": f"{PII_CANARY}_{idx}",
                },
                "visibility": dict(vis),
            })

    # Rook contiguity matrix (4-connected grid neighbors: |dr| + |dc| == 1)
    rook_w = [
        [
            1.0 if (abs(coords[i][0] - coords[j][0]) + abs(coords[i][1] - coords[j][1]) == 1) else 0.0
            for j in range(n_total)
        ]
        for i in range(n_total)
    ]
    sb = build_inline_sandbox(
        title="县域街道空间自相关数据集",
        questions=questions,
        rows=rows,
        classification=classification,
    )
    return sb, rook_w


@pytest.mark.parametrize(
    "spatial_case",
    (
        "grid_knn4_strong_positive_clustering",
        "grid_knn6_positive_clustering",
        "grid_inverse_distance_positive_clustering",
        "grid_inverse_distance_power2_clustering",
        "checkerboard_rook_precomputed_negative_dispersion",
        "spatial_random_noise_nonsig_honesty",
        "spatial_group_contiguity_clustering",
        "missing_coords_or_values_listwise_deletion",
        "unit_var_labels_preserved_in_lisa_representatives",
        "expected_i_exact_minus_1_over_n_minus_1",
        "lisa_four_quadrants_partition_all_n_units",
        "module_level_raw_dicts_spatial_moran",
    ),
)
def test_spatial_morans_i_patterns_and_weight_modes(spatial_case: str) -> None:
    if spatial_case == "grid_knn4_strong_positive_clustering":
        sb, _ = _make_spatial_grid_sandbox(side=7, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="knn", k_neighbors=4).data
        assert res["morans_i"] > 0.55
        assert res["p_normal"] < 0.0001
        assert res["p_permutation"] < 0.01
        assert res["spatial_pattern"] == "positive_clustering"
        assert "SPATIAL_POSITIVE_CLUSTERING_DETECTED" in res["diagnostics"]
        assert res["lisa_quadrant_counts"]["HH"] + res["lisa_quadrant_counts"]["LL"] > 35
    elif spatial_case == "grid_knn6_positive_clustering":
        sb, _ = _make_spatial_grid_sandbox(side=7, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="knn", k_neighbors=6).data
        assert res["k_neighbors"] == 6 and res["morans_i"] > 0.45
    elif spatial_case == "grid_inverse_distance_positive_clustering":
        sb, _ = _make_spatial_grid_sandbox(side=7, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="inverse_distance").data
        assert res["weight_mode"] == "inverse_distance" and res["morans_i"] > 0.25 and res["p_normal"] < 0.001
    elif spatial_case == "grid_inverse_distance_power2_clustering":
        sb, _ = _make_spatial_grid_sandbox(side=7, pattern="clustered")
        r1 = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="inverse_distance", distance_power=1.0).data
        r2 = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="inverse_distance", distance_power=2.5).data
        # Steeper distance decay concentrates weight on immediate neighbors -> stronger local gradient Moran's I!
        assert r2["morans_i"] > r1["morans_i"] > 0.20
        return
    elif spatial_case == "checkerboard_rook_precomputed_negative_dispersion":
        sb, rook_w = _make_spatial_grid_sandbox(side=6, pattern="checkerboard")
        res = sb.compute_spatial_morans_i("sp_y", weight_matrix=rook_w).data
        assert res["morans_i"] < -0.75
        assert res["p_normal"] < 0.0001
        assert res["spatial_pattern"] == "negative_dispersion"
        assert "SPATIAL_NEGATIVE_DISPERSION_DETECTED" in res["diagnostics"]
        assert res["lisa_quadrant_counts"]["HL"] + res["lisa_quadrant_counts"]["LH"] == 36
    elif spatial_case == "spatial_random_noise_nonsig_honesty":
        sb, _ = _make_spatial_grid_sandbox(side=7, pattern="random", seed=20263977)
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="knn", k_neighbors=4).data
        assert res["p_normal"] >= 0.05
        assert res["spatial_pattern"] == "spatial_randomness"
        assert "SPATIAL_RANDOMNESS_NOT_REJECTED" in res["diagnostics"]
    elif spatial_case == "spatial_group_contiguity_clustering":
        sb, _ = _make_spatial_grid_sandbox(side=6, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", spatial_group="zone_grp").data
        assert res["weight_mode"] == "group_contiguity"
        assert res["morans_i"] > 0.30 and res["p_normal"] < 0.001
    elif spatial_case == "missing_coords_or_values_listwise_deletion":
        sb, rook_w = _make_spatial_grid_sandbox(side=6, pattern="clustered", missing_count=4)
        res = sb.compute_spatial_morans_i("sp_y", weight_matrix=rook_w).data
        assert res["n_effective"] == 32 and res["missing_rows_excluded"] == 4
    elif spatial_case == "unit_var_labels_preserved_in_lisa_representatives":
        sb, _ = _make_spatial_grid_sandbox(side=6, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", unit_var="unit_lbl").data
        hh_rep = res["quadrant_summaries"][0]["representative_units"]
        assert any(u.startswith("网格单元R") for u in hh_rep)
    elif spatial_case == "expected_i_exact_minus_1_over_n_minus_1":
        sb, _ = _make_spatial_grid_sandbox(side=5, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y").data
        assert res["expected_i"] == pytest.approx(-1.0 / 24.0, abs=1e-6)
    elif spatial_case == "lisa_four_quadrants_partition_all_n_units":
        sb, _ = _make_spatial_grid_sandbox(side=6, pattern="clustered")
        res = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y").data
        assert sum(res["lisa_quadrant_counts"].values()) == 36
    else:  # module_level_raw_dicts_spatial_moran
        sb, _ = _make_spatial_grid_sandbox(side=5, pattern="clustered")
        raw_dicts = [dict(r.answers) for r in sb.active_rows]
        r_mod = compute_spatial_morans_i(raw_dicts, "sp_y", x_coord="lon_x", y_coord="lat_y")
        r_sb = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y").data
        assert r_mod["morans_i"] == r_sb["morans_i"] and r_mod["p_permutation"] == r_sb["p_permutation"]

    _assert_century_prose_hygiene(res["summary"] if spatial_case != "module_level_raw_dicts_spatial_moran" else r_mod["summary"])


@pytest.mark.parametrize(
    "identity_case",
    (
        "affine_location_scale_invariance_of_morans_i_and_z",
        "negated_outcome_preserves_morans_i_swaps_hh_ll",
        "row_standardized_global_i_equals_mean_local_i",
        "cliff_ord_kurtosis_variance_positive_definite",
        "deterministic_mulberry32_permutation_reproducibility",
        "precomputed_unnormalized_weights_auto_row_standardized_zero_diag",
    ),
)
def test_spatial_morans_i_mathematical_identities(identity_case: str) -> None:
    sb, rook_w = _make_spatial_grid_sandbox(side=6, pattern="clustered", seed=20263940)
    r_base = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y").data

    if identity_case == "affine_location_scale_invariance_of_morans_i_and_z":
        scaled_rows = [
            {**r.answers, "sp_y": round(float(r.answers["sp_y"]) * 7.5 - 120.0, 5)}
            for r in sb.active_rows
        ]
        r_aff = compute_spatial_morans_i(scaled_rows, "sp_y", x_coord="lon_x", y_coord="lat_y")
        assert r_base["morans_i"] == pytest.approx(r_aff["morans_i"], abs=1e-5)
        assert r_base["z_score"] == pytest.approx(r_aff["z_score"], abs=1e-4)
        assert r_base["p_permutation"] == pytest.approx(r_aff["p_permutation"], abs=1e-6)
    elif identity_case == "negated_outcome_preserves_morans_i_swaps_hh_ll":
        neg_rows = [{**r.answers, "sp_y": -float(r.answers["sp_y"])} for r in sb.active_rows]
        r_neg = compute_spatial_morans_i(neg_rows, "sp_y", x_coord="lon_x", y_coord="lat_y")
        assert r_base["morans_i"] == pytest.approx(r_neg["morans_i"], abs=1e-5)
        assert r_base["lisa_quadrant_counts"]["HH"] == r_neg["lisa_quadrant_counts"]["LL"]
        assert r_base["lisa_quadrant_counts"]["LL"] == r_neg["lisa_quadrant_counts"]["HH"]
    elif identity_case == "row_standardized_global_i_equals_mean_local_i":
        mean_local = sum(u["local_i"] for u in r_base["local_observations"]) / len(r_base["local_observations"])
        assert mean_local == pytest.approx(r_base["morans_i"], abs=2e-4)
    elif identity_case == "cliff_ord_kurtosis_variance_positive_definite":
        assert r_base["variance_randomization"] > 0.0
        assert r_base["se_randomization"] == pytest.approx(math.sqrt(r_base["variance_randomization"]), abs=1e-5)
    elif identity_case == "deterministic_mulberry32_permutation_reproducibility":
        r_again = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y", seed=202639).data
        assert r_base["p_permutation"] == r_again["p_permutation"]
    else:  # precomputed_unnormalized_weights_auto_row_standardized_zero_diag
        # Put arbitrary positive diagonal noise & scale rows by constants; row-standardization + zero-diag leaves I unchanged!
        scaled_w = [
            [(99.0 if i == j else (i + 2.0) * rook_w[i][j]) for j in range(len(rook_w))]
            for i in range(len(rook_w))
        ]
        r_clean = sb.compute_spatial_morans_i("sp_y", weight_matrix=rook_w).data
        r_dirty = sb.compute_spatial_morans_i("sp_y", weight_matrix=scaled_w).data
        assert r_clean["morans_i"] == pytest.approx(r_dirty["morans_i"], abs=1e-6)


@pytest.mark.parametrize(
    ("bad_spatial", "expected_err"),
    (
        ("missing_coords_and_weights_rejected", "missing_spatial_coordinates_or_weights"),
        ("insufficient_units_lt_8_rejected", "insufficient_spatial_units_for_moran"),
        ("zero_variance_outcome_rejected", "zero_variance_outcome_in_moran"),
        ("identical_degenerate_coordinates_rejected", "degenerate_identical_coordinates_in_moran"),
        ("all_zero_weight_matrix_rejected", "empty_spatial_weights_in_moran"),
        ("negative_weight_matrix_entry_rejected", "negative_or_nonfinite_spatial_weight"),
        ("mismatched_weight_matrix_dim_rejected", "invalid_weight_matrix_dimensions"),
        ("open_text_outcome_or_coord_privacy_blocked", "open_text_withheld_by_privacy_guard"),
    ),
)
def test_spatial_morans_i_fast_fail_and_privacy_guards(bad_spatial: str, expected_err: str) -> None:
    if bad_spatial == "insufficient_units_lt_8_rejected":
        sb_small, _ = _make_spatial_grid_sandbox(side=2, pattern="clustered")
        with pytest.raises(ValueError, match=expected_err):
            sb_small.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
        return

    sb, _ = _make_spatial_grid_sandbox(side=4, pattern="clustered")
    if bad_spatial == "missing_coords_and_weights_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y")
    elif bad_spatial == "zero_variance_outcome_rejected":
        for r in sb.active_rows:
            r.answers["sp_y"] = 50.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
    elif bad_spatial == "identical_degenerate_coordinates_rejected":
        for r in sb.active_rows:
            r.answers["lon_x"] = 120.0
            r.answers["lat_y"] = 30.0
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
    elif bad_spatial == "all_zero_weight_matrix_rejected":
        zero_w = [[0.0] * 16 for _ in range(16)]
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y", weight_matrix=zero_w)
    elif bad_spatial == "negative_weight_matrix_entry_rejected":
        bad_w = [[-1.0 if j == (i + 1) % 16 else 0.0 for j in range(16)] for i in range(16)]
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y", weight_matrix=bad_w)
    elif bad_spatial == "mismatched_weight_matrix_dim_rejected":
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("sp_y", weight_matrix=[[0.0, 1.0], [1.0, 0.0]])
    else:
        with pytest.raises(ValueError, match=expected_err):
            sb.compute_spatial_morans_i("open_note", x_coord="lon_x", y_coord="lat_y")


@pytest.mark.parametrize(
    "spatial_hygiene",
    (
        "method_slug_spatial_moran",
        "simulated_classification_flag",
        "seven_column_six_row_booktabs_table",
        "variables_include_outcome_and_coords",
        "evidence_ref_matches_snapshot_id",
        "metrics_six_items_complete",
        "chinese_non_causal_interpretation_clean",
        "formatted_p_never_zero_truncated",
        "chart_four_lisa_quadrant_bars",
        "pii_canary_never_leaks_into_spatial_receipt",
    ),
)
def test_spatial_morans_i_snapshot_and_prose_hygiene(spatial_hygiene: str) -> None:
    cls_tag = "simulated" if spatial_hygiene == "simulated_classification_flag" else "actual"
    sb, _ = _make_spatial_grid_sandbox(side=7, pattern="clustered", classification=cls_tag)
    tr = sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
    snap = export_registered_results(sb)[0]

    if spatial_hygiene == "method_slug_spatial_moran":
        assert snap["method"] == "spatial-moran"
    elif spatial_hygiene == "simulated_classification_flag":
        assert snap["classification"] == "simulated"
    elif spatial_hygiene == "seven_column_six_row_booktabs_table":
        assert len(snap["headers"]) == 7 and len(snap["rows"]) == 6
    elif spatial_hygiene == "variables_include_outcome_and_coords":
        assert snap["variables"] == ["sp_y", "lon_x", "lat_y"]
    elif spatial_hygiene == "evidence_ref_matches_snapshot_id":
        assert tr.evidence_refs == [snap["id"]]
    elif spatial_hygiene == "metrics_six_items_complete":
        assert len(snap["metrics"]) == 6
    elif spatial_hygiene == "chinese_non_causal_interpretation_clean":
        _assert_century_prose_hygiene(snap["nonCausalInterpretation"])
    elif spatial_hygiene == "formatted_p_never_zero_truncated":
        assert tr.data["formatted_p_normal"] == "p < 0.0001"
    elif spatial_hygiene == "chart_four_lisa_quadrant_bars":
        assert len(tr.data["chart"]["categories"]) == 4
    else:
        assert PII_CANARY not in json.dumps(tr.data, ensure_ascii=False)


# ==============================================================================
# 3. Autonomous Suite, Milestones, Replay & Exhibit Contract — 18 cases
# ==============================================================================


@pytest.mark.parametrize(
    ("method_slug", "exhibit_key"),
    (
        ("psychometric-validity", "psychometric_validity"),
        ("spatial-moran", "spatial_moran"),
    ),
)
def test_grand_finals_empirical_suite_registers_wave39_snapshots(
    method_slug: str,
    exhibit_key: str,
) -> None:
    rng = random.Random(20263980)
    questions = [
        {"id": "t1", "variable": "t1", "text": "制度信任1", "type": "number"},
        {"id": "t2", "variable": "t2", "text": "制度信任2", "type": "number"},
        {"id": "t3", "variable": "t3", "text": "制度信任3", "type": "number"},
        {"id": "s1", "variable": "s1", "text": "续订意愿1", "type": "number"},
        {"id": "s2", "variable": "s2", "text": "续订意愿2", "type": "number"},
        {"id": "s3", "variable": "s3", "text": "续订意愿3", "type": "number"},
        {"id": "sp_y", "variable": "sp_y", "text": "社区覆盖率", "type": "number"},
        {"id": "lon_x", "variable": "lon_x", "text": "经度网格", "type": "number"},
        {"id": "lat_y", "variable": "lat_y", "text": "纬度网格", "type": "number"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    for r_i in range(6):
        for c_i in range(6):
            f_t = rng.gauss(0.0, 1.0)
            f_s = 0.3 * f_t + math.sqrt(1.0 - 0.09) * rng.gauss(0.0, 1.0)
            rows.append({
                "answers": {
                    "t1": round(3.0 + 0.85 * f_t + 0.45 * rng.gauss(0.0, 1.0), 5),
                    "t2": round(3.0 + 0.82 * f_t + 0.48 * rng.gauss(0.0, 1.0), 5),
                    "t3": round(3.0 + 0.80 * f_t + 0.50 * rng.gauss(0.0, 1.0), 5),
                    "s1": round(3.0 + 0.86 * f_s + 0.44 * rng.gauss(0.0, 1.0), 5),
                    "s2": round(3.0 + 0.83 * f_s + 0.47 * rng.gauss(0.0, 1.0), 5),
                    "s3": round(3.0 + 0.81 * f_s + 0.49 * rng.gauss(0.0, 1.0), 5),
                    "sp_y": round(80.0 - 6.0 * (r_i + c_i) + rng.gauss(0.0, 1.0), 5),
                    "lon_x": float(c_i),
                    "lat_y": float(r_i),
                },
                "visibility": dict(vis),
            })

    sb = build_inline_sandbox(title="十二全高阶方法综合集", questions=questions, rows=rows)
    suite = run_grand_finals_empirical_suite(
        sb,
        psychometric_constructs={"制度信任": ["t1", "t2", "t3"], "续订意愿": ["s1", "s2", "s3"]},
        spatial_outcome="sp_y",
        spatial_x_coord="lon_x",
        spatial_y_coord="lat_y",
    )
    assert len(suite["executed_snapshots"]) == 2
    ex = suite["exhibits"][exhibit_key]
    assert ex is not None and ex["method"] == method_slug
    _assert_century_prose_hygiene(ex["non_causal_interpretation"])

    reg_by_method = {r["method"]: r for r in suite["registered_results"]}
    assert method_slug in reg_by_method
    assert reg_by_method[method_slug]["id"] == ex["snapshot_id"]
    _assert_century_prose_hygiene(reg_by_method[method_slug]["nonCausalInterpretation"])

    # Backward-compatibility invariants across CI-BE-38 & CI-BE-12
    assert len(SPECIALTY_SNAPSHOT_METHOD_MAP) == 4
    assert len(MECHANISM_SNAPSHOT_METHOD_MAP) == 5
    assert PSYCHOMETRIC_SPATIAL_SNAPSHOT_METHOD_MAP == {
        "compute_measurement_validity_fornell_larcker": "psychometric-validity",
        "compute_spatial_morans_i": "spatial-moran",
    }


@pytest.mark.parametrize(
    ("diag_code", "expected_milestone", "expected_substr"),
    (
        ("PSYCHOMETRIC_AVE_BELOW_050", True, "AVE<0.50"),
        ("PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED", True, "Fornell–Larcker"),
        ("PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD", True, "HTMT≥0.85"),
        ("SPATIAL_POSITIVE_CLUSTERING_DETECTED", True, "LISA"),
        ("PSYCHOMETRIC_VALIDITY_PASSED", False, "基础分布审计"),
        ("SPATIAL_RANDOMNESS_NOT_REJECTED", False, "基础分布审计"),
    ),
)
def test_wave39_milestone_diagnostics_and_prescriptions(
    diag_code: str,
    expected_milestone: bool,
    expected_substr: str,
) -> None:
    assert _is_milestone_diagnostic(diag_code) is expected_milestone
    if expected_milestone:
        assert diag_code in MILESTONE_DIAGNOSTIC_PREFIXES
        msg = _propose_milestone_action([diag_code])
        assert expected_substr in msg
        _assert_century_prose_hygiene(msg)
    else:
        msg = _propose_milestone_action([])
        assert expected_substr in msg


@pytest.mark.parametrize(
    "loop_mode",
    (
        "full_autonomous_validity_and_moran",
        "milestone_pause_on_low_ave_and_resume_replay",
    ),
)
def test_autonomous_research_core_executes_and_replays_wave39_tools(loop_mode: str) -> None:
    low_ave = loop_mode == "milestone_pause_on_low_ave_and_resume_replay"
    rng = random.Random(20263985)
    questions = [
        {"id": "t1", "variable": "t1", "text": "服务信任1", "type": "number"},
        {"id": "t2", "variable": "t2", "text": "服务信任2", "type": "number"},
        {"id": "t3", "variable": "t3", "text": "服务信任3", "type": "number"},
        {"id": "s1", "variable": "s1", "text": "复购倾向1", "type": "number"},
        {"id": "s2", "variable": "s2", "text": "复购倾向2", "type": "number"},
        {"id": "sp_y", "variable": "sp_y", "text": "片区覆盖度", "type": "number"},
        {"id": "lon_x", "variable": "lon_x", "text": "横坐标", "type": "number"},
        {"id": "lat_y", "variable": "lat_y", "text": "纵坐标", "type": "number"},
    ]
    vis = {q["id"]: True for q in questions}
    rows: list[dict[str, Any]] = []
    for r_i in range(6):
        for c_i in range(6):
            ft = rng.gauss(0.0, 1.0)
            fs = 0.25 * ft + rng.gauss(0.0, 0.95)
            rows.append({
                "answers": {
                    "t1": round(3.0 + (0.20 if low_ave else 0.85) * ft + rng.gauss(0.0, 0.9), 5),
                    "t2": round(3.0 + (0.18 if low_ave else 0.83) * ft + rng.gauss(0.0, 0.9), 5),
                    "t3": round(3.0 + (0.15 if low_ave else 0.80) * ft + rng.gauss(0.0, 0.9), 5),
                    "s1": round(3.0 + 0.85 * fs + rng.gauss(0.0, 0.45), 5),
                    "s2": round(3.0 + 0.84 * fs + rng.gauss(0.0, 0.45), 5),
                    "sp_y": round(50.0 + rng.gauss(0.0, 6.0), 5),
                    "lon_x": float(c_i),
                    "lat_y": float(r_i),
                },
                "visibility": dict(vis),
            })
    sb = build_inline_sandbox(title="潜变量效度与空间自相关自治集", questions=questions, rows=rows)

    class _MockCenturyProvider:
        def __init__(self) -> None:
            self.calls = 0

        async def agent_step(self, _cfg: Any, _key: str, messages: list[dict[str, Any]], *, tools: Any, tool_choice: str, **_: Any) -> Any:
            self.calls += 1
            if self.calls == 1 and tool_choice != "none":
                return SimpleNamespace(
                    reasoning="执行潜变量聚合区分效度与空间自相关核验。",
                    text="",
                    tool_calls=[
                        SimpleNamespace(
                            id="tc_val",
                            name="compute_measurement_validity_fornell_larcker",
                            arguments={"constructs": {"服务信任": ["t1", "t2", "t3"], "复购倾向": ["s1", "s2"]}},
                        ),
                        SimpleNamespace(
                            id="tc_spa",
                            name="compute_spatial_morans_i",
                            arguments={"outcome": "sp_y", "x_coord": "lon_x", "y_coord": "lat_y"},
                        ),
                    ],
                )
            if any("独立方法学审稿人" in str(m.get("content") or "") or "falsification" in str(m.get("content") or "") for m in messages):
                return SimpleNamespace(
                    reasoning="审稿通过。",
                    text=json.dumps({"decision": "approve", "audit_summary": "信效度与空间核验一致。", "required_fixes": []}, ensure_ascii=False),
                    tool_calls=[],
                )
            return SimpleNamespace(
                reasoning="收束结论。",
                text=json.dumps({"final": {"mother_insight": "潜变量测量效度与空间分布核验完成。", "summary": "已完成全部检验。"}}, ensure_ascii=False),
                tool_calls=[],
            )

    saved_cps: list[dict[str, Any]] = []

    def _save_cp(cp: dict[str, Any], _graph: dict[str, Any], status: str, _used: int) -> None:
        if status == "awaiting_milestone":
            saved_cps.append(cp)

    view = asyncio.run(
        execute_autonomous_research_core(
            project_id="00000000-0000-4000-8000-000000000054",
            goal="社区助餐潜变量效度与空间分布研究",
            geography="浙江省绍兴市",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated" if low_ave else "full_autonomous",
            max_tool_calls=16,
            sandbox=sb,
            dataset_title="绍兴助餐调研集",
            provider=_MockCenturyProvider(),
            save_checkpoint=_save_cp,
        )
    )
    if not low_ave:
        assert view["status"] == "completed"
        methods = {r["method"] for r in view["registeredResults"]}
        assert {"psychometric-validity", "spatial-moran"}.issubset(methods)
    else:
        assert view["status"] == "awaiting_milestone"
        assert "PSYCHOMETRIC_AVE_BELOW_050" in view["pendingMilestone"]["detectedDiagnostics"]
        assert saved_cps
        sb_fresh = build_inline_sandbox(title="潜变量效度与空间自相关自治集", questions=questions, rows=rows)
        resumed = _MockCenturyProvider()
        resumed.calls = 1
        final_view = asyncio.run(
            execute_autonomous_research_core(
                project_id="00000000-0000-4000-8000-000000000054",
                goal="社区助餐潜变量效度与空间分布研究",
                geography="浙江省绍兴市",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=18,
                sandbox=sb_fresh,
                dataset_title="绍兴助餐调研集",
                provider=resumed,
                resume_state=saved_cps[-1],
                steering_note="标注低载荷题项净化边界后收束结论。",
            )
        )
        assert final_view["status"] == "completed"
        methods = {r["method"] for r in final_view["registeredResults"]}
        assert {"psychometric-validity", "spatial-moran"}.issubset(methods)


@pytest.mark.parametrize(
    "exhibit_check",
    (
        "default_empty_sandbox_preserves_12_keys",
        "opt_in_flag_exposes_14_keys_with_none",
        "executing_validity_auto_exposes_14_keys",
        "executing_spatial_auto_exposes_14_keys",
        "psychometric_validity_exhibit_fields_complete",
        "spatial_moran_exhibit_fields_complete",
        "ordinal_and_lpa_keys_preserved_alongside_wave39",
        "kano_fsqca_conjoint_psm_keys_preserved",
    ),
)
def test_summarize_grand_finals_exhibits_backward_compat_12_vs_14_keys(exhibit_check: str) -> None:
    sb, _ = _make_spatial_grid_sandbox(side=5, pattern="clustered")
    if exhibit_check == "default_empty_sandbox_preserves_12_keys":
        assert len(summarize_grand_finals_exhibits(sb)) == 12
    elif exhibit_check == "opt_in_flag_exposes_14_keys_with_none":
        ex14 = summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)
        assert len(ex14) == 14
        assert ex14["psychometric_validity"] is None and ex14["spatial_moran"] is None
    elif exhibit_check == "executing_validity_auto_exposes_14_keys":
        sb_v, specs_v = _make_validity_sandbox(
            n=60, construct_loadings=[("甲", [0.84, 0.81]), ("乙", [0.85, 0.82])]
        )
        sb_v.compute_measurement_validity_fornell_larcker(specs_v)
        ex = summarize_grand_finals_exhibits(sb_v)
        assert len(ex) == 14 and ex["psychometric_validity"] is not None
    elif exhibit_check == "executing_spatial_auto_exposes_14_keys":
        sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
        ex = summarize_grand_finals_exhibits(sb)
        assert len(ex) == 14 and ex["spatial_moran"] is not None
    elif exhibit_check == "psychometric_validity_exhibit_fields_complete":
        sb_v, specs_v = _make_validity_sandbox(
            n=60, construct_loadings=[("甲", [0.84, 0.81, 0.79]), ("乙", [0.85, 0.82, 0.80])]
        )
        sb_v.compute_measurement_validity_fornell_larcker(specs_v)
        pv = summarize_grand_finals_exhibits(sb_v)["psychometric_validity"]
        assert pv["overall_validity_passed"] is True and len(pv["construct_summaries"]) == 2
    elif exhibit_check == "spatial_moran_exhibit_fields_complete":
        sb.compute_spatial_morans_i("sp_y", x_coord="lon_x", y_coord="lat_y")
        sm = summarize_grand_finals_exhibits(sb)["spatial_moran"]
        assert sm["spatial_pattern"] == "positive_clustering" and len(sm["quadrant_summaries"]) == 4
    elif exhibit_check == "ordinal_and_lpa_keys_preserved_alongside_wave39":
        ex14 = summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)
        assert "ordinal_parallel" in ex14 and "latent_profile" in ex14
    else:
        ex14 = summarize_grand_finals_exhibits(sb, include_psychometric_spatial=True)
        assert {"kano_demand", "fsqca_config", "conjoint_wtp", "psm_balance"}.issubset(ex14.keys())


# ==============================================================================
# 4. Cross-Stack Numerical Parity with Frontend psychometric-and-spatial-weaver.ts — 6 cases
# ==============================================================================


def _run_frontend_century_ts(payload: dict[str, Any]) -> dict[str, Any]:
    repo_root = Path(__file__).resolve().parents[3]
    fe_mod = (repo_root / "apps" / "frontend" / "lib" / "psychometric-and-spatial-weaver.ts").as_uri()
    node_bin = shutil.which("node")
    assert node_bin is not None
    js_code = f"""
import {{ computeMeasurementValidityFornellLarcker, computeSpatialMoransI }} from {json.dumps(fe_mod)};
const payload = JSON.parse(process.argv[1]);
const out = payload.mode === 'validity'
  ? computeMeasurementValidityFornellLarcker(payload.input)
  : computeSpatialMoransI(payload.input);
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
        "validity_3constructs_convergent_and_discriminant_pass_parity",
        "validity_low_ave_and_high_htmt_violation_parity",
        "validity_2item_closed_form_and_missing_rows_parity",
        "spatial_knn4_positive_clustering_and_mulberry32_perm_parity",
        "spatial_inverse_distance_and_lisa_quadrants_parity",
        "spatial_precomputed_rook_negative_dispersion_parity",
    ),
)
def test_cross_stack_numerical_parity_with_frontend_weaver_ts(parity_case: str) -> None:
    if parity_case.startswith("validity_"):
        if parity_case == "validity_3constructs_convergent_and_discriminant_pass_parity":
            sb, specs = _make_validity_sandbox(
                n=160,
                construct_loadings=[
                    ("制度信任", [0.84, 0.81, 0.78]),
                    ("履约品质", [0.85, 0.80, 0.77, 0.76]),
                    ("续订意愿", [0.86, 0.83, 0.79]),
                ],
                latent_corr=0.30,
                seed=20263991,
            )
        elif parity_case == "validity_low_ave_and_high_htmt_violation_parity":
            sb, specs = _make_validity_sandbox(
                n=160,
                construct_loadings=[
                    ("弱收敛A", [0.82, 0.79, 0.18]),
                    ("重叠构念B", [0.76, 0.74, 0.72]),
                    ("重叠构念C", [0.75, 0.73, 0.71]),
                ],
                latent_corr=0.93,
                seed=20263992,
            )
        else:
            sb, specs = _make_validity_sandbox(
                n=140,
                construct_loadings=[("双题构念甲", [0.85, 0.83]), ("双题构念乙", [0.84, 0.82])],
                latent_corr=0.35,
                missing_count=5,
                seed=20263993,
            )

        py_res = sb.compute_measurement_validity_fornell_larcker(specs).data
        ts_constructs = [
            {
                "name": sp["name"],
                "items": [[r.answers.get(iv) for r in sb.active_rows] for iv in sp["items"]],
            }
            for sp in specs
        ]
        ts_res = _run_frontend_century_ts({"mode": "validity", "input": {"constructs": ts_constructs}})

        assert py_res["n_effective"] == ts_res["n"]
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"]
        assert py_res["all_convergent_passed"] is ts_res["allConvergentPassed"]
        assert py_res["all_fornell_larcker_passed"] is ts_res["allFornellLarckerPassed"]
        assert py_res["all_htmt_passed"] is ts_res["allHtmtPassed"]
        assert py_res["overall_validity_passed"] is ts_res["overallValidityPassed"]
        for c_i, py_c in enumerate(py_res["construct_summaries"]):
            ts_c = ts_res["constructSummaries"][c_i]
            assert py_c["cronbach_alpha"] == pytest.approx(ts_c["cronbachAlpha"], abs=2e-4)
            assert py_c["cr"] == pytest.approx(ts_c["cr"], abs=2e-4)
            assert py_c["ave"] == pytest.approx(ts_c["ave"], abs=2e-4)
            assert py_c["sqrt_ave"] == pytest.approx(ts_c["sqrtAve"], abs=2e-4)
        for p_i, py_p in enumerate(py_res["construct_pairs"]):
            ts_p = ts_res["constructPairs"][p_i]
            assert py_p["correlation"] == pytest.approx(ts_p["correlation"], abs=2e-4)
            assert py_p["htmt"] == pytest.approx(ts_p["htmt"], abs=2e-4)
    else:
        if parity_case == "spatial_knn4_positive_clustering_and_mulberry32_perm_parity":
            sb, _ = _make_spatial_grid_sandbox(side=6, pattern="clustered", missing_count=2, seed=20263994)
            py_res = sb.compute_spatial_morans_i(
                "sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="knn", k_neighbors=4, permutations=499, seed=202639
            ).data
            ts_res = _run_frontend_century_ts({
                "mode": "spatial",
                "input": {
                    "values": [r.answers.get("sp_y") for r in sb.active_rows],
                    "xCoords": [r.answers.get("lon_x") for r in sb.active_rows],
                    "yCoords": [r.answers.get("lat_y") for r in sb.active_rows],
                    "weightMode": "knn",
                    "kNeighbors": 4,
                    "permutations": 499,
                    "seed": 202639,
                },
            })
        elif parity_case == "spatial_inverse_distance_and_lisa_quadrants_parity":
            sb, _ = _make_spatial_grid_sandbox(side=6, pattern="clustered", seed=20263995)
            py_res = sb.compute_spatial_morans_i(
                "sp_y", x_coord="lon_x", y_coord="lat_y", weight_mode="inverse_distance", distance_power=1.5, permutations=299, seed=202639
            ).data
            ts_res = _run_frontend_century_ts({
                "mode": "spatial",
                "input": {
                    "values": [r.answers.get("sp_y") for r in sb.active_rows],
                    "xCoords": [r.answers.get("lon_x") for r in sb.active_rows],
                    "yCoords": [r.answers.get("lat_y") for r in sb.active_rows],
                    "weightMode": "inverse_distance",
                    "distancePower": 1.5,
                    "permutations": 299,
                    "seed": 202639,
                },
            })
        else:
            sb, rook_w = _make_spatial_grid_sandbox(side=6, pattern="checkerboard", seed=20263996)
            py_res = sb.compute_spatial_morans_i("sp_y", weight_matrix=rook_w, permutations=299, seed=202639).data
            ts_res = _run_frontend_century_ts({
                "mode": "spatial",
                "input": {
                    "values": [r.answers.get("sp_y") for r in sb.active_rows],
                    "weightMatrix": rook_w,
                    "permutations": 299,
                    "seed": 202639,
                },
            })

        assert py_res["n_effective"] == ts_res["n"]
        assert py_res["missing_rows_excluded"] == ts_res["excludedCount"]
        assert py_res["spatial_pattern"] == ts_res["spatialPattern"]
        assert py_res["morans_i"] == pytest.approx(ts_res["moransI"], abs=1e-5)
        assert py_res["expected_i"] == pytest.approx(ts_res["expectedI"], abs=1e-5)
        assert py_res["variance_randomization"] == pytest.approx(ts_res["varianceRandomization"], abs=1e-6)
        assert py_res["z_score"] == pytest.approx(ts_res["zScore"], abs=1e-4)
        assert py_res["p_normal"] == pytest.approx(ts_res["pNormal"], abs=1e-5)
        # Bit-exact Mulberry32 Monte-Carlo permutation parity!
        assert py_res["p_permutation"] == pytest.approx(ts_res["pPermutation"], abs=1e-6)
        ts_q_counts = {q["code"]: q["totalCount"] for q in ts_res["quadrantSummaries"]}
        assert py_res["lisa_quadrant_counts"] == ts_q_counts
