"""Permanent CI guard #38 (CI-BE-38 — THE HISTORIC 60TH PERMANENT CI GUARD!) for StatisticalSandbox (ISA), EpistemicGraph, ReAct loop, and ToolRegistry (Wave 32 / Phase 51).

Verifies:
1. Automatic statistical assumption healing & paradox detection (`multi_agent.statistical_isa`):
   - Breusch-Pagan heteroscedasticity (`bp_p < 0.05`) -> automatic `HC3` leverage-adjusted robust SE (`HETEROSCEDASTICITY_BP_DETECTED:HC3_APPLIED`).
   - High VIF multicollinearity (`VIF > 5`) -> `HIGH_VIF_COLLINEARITY` warning & `ridge_lambda > 0` `RIDGE_STABILIZED` shrinkage.
   - Heavy skewness (`|skewness| > 1.5`) -> automatic nonparametric fallback (`Mann-Whitney U` + rank-biserial / Cliff's δ equivalence for 2 groups; `Kruskal-Wallis H` + `ε²` for 3+ groups; `NONPARAMETRIC_AUTO_FALLBACK:SKEWED_OUTCOME`).
   - Contingency tables & sparse micro-strata (`n < 5`) -> `χ²` + `Cramér's V` with `SMALL_CELL_SUPPRESSED` k-anonymity / cell-floor protection.
   - Binary Logistic quasi-complete separation -> `SEPARATION_DETECTED:UNPENALIZED_LOGIT_UNSTABLE` & `l2_penalty > 0` `PENALIZED_LOGIT_L2` stabilization.
   - Negative/low CITC trap item in multi-item scale -> `purify_scale_reliability` automatic item purification & `construct:*` synthesis.
   - Simpson's paradox subgroup direction reversal -> `scan_subgroup_heterogeneity` `SUBGROUP_SIGN_REVERSAL` + promotion into `EpistemicGraph` as a verified `mother_insight`.
2. Full 21-operator deterministic SHA-256 signing, open-text PII stripping, `p < 0.0001` formatting (`0` `p=0.0` / `p=0.000`), spaced statistical symbols (`Mann-Whitney U`, `Cliff's δ`, `Cramér's V`, `Cronbach's α`), and input boundary guards.
3. `EpistemicGraph` belief lifecycle (`upsert_node`, `add_edge`, BFS `mark_dirty`, `record_pivot`, `audit_completeness`, lossless `to_dict`/`from_dict` hash parity) & `react_loop` (`sanitize_trace_prose`, `_clip_observation`, native + JSON `run_react_step_loop` guards).
4. All 47 canonical `ToolSpec`s in `tool_registry.py` across 6 groups (`isa=21`, `epistemic=1`, `reviewer=2`, `orchestrator=19`, `sandbox=2`, `grounding=2`) and OpenAI/Anthropic/Gemini/public catalog parity with `0` `[【】「」『』]` and `0` internal tech jargon.
"""
from __future__ import annotations

import asyncio
import json
import math
import random
import re
from types import SimpleNamespace
from typing import Any

import pytest

from application.providers import AuthoredProvider
from application.services.autonomous_research import (
    SPECIALTY_SNAPSHOT_METHOD_MAP,
    _is_milestone_diagnostic,
    _propose_milestone_action,
    build_planted_trap_benchmark,
    execute_autonomous_research_core,
    export_registered_results,
    run_grand_finals_empirical_suite,
    summarize_grand_finals_exhibits,
    synthesize_national_award_recommendations,
)
from application.workflow_data_tools import build_inline_sandbox
from multi_agent.agents.contracts import ToolResult
from multi_agent.epistemic_graph import EpistemicGraph, EpistemicNode
from multi_agent.react_loop import (
    MAX_TOOL_OBSERVATION_BYTES,
    _clip_observation,
    run_react_step_loop,
    sanitize_trace_prose,
)
from multi_agent.statistical_isa import (
    StatisticalSandbox,
    _fisher_exact_2x2_p,
    _fmt_p,
    compute_kish_summary,
    sanitize_cluster_label,
    trim_post_stratification_weights,
)
from multi_agent.tool_registry import (
    ToolSpec,
    all_tool_specs,
    isa_tool_specs,
    public_tool_catalog,
    to_agent_tools,
    to_anthropic_tools,
    to_gemini_function_declarations,
    to_openai_tools,
)

PII_CANARY = "受访者机密身份证330106196001018888_张某"

_CHINESE_CHAR_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[【】「」『』]")
_ZERO_P_LEAK_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_GLUED_SYMBOL_RE = re.compile(r"Mann-WhitneyU|Cliff'sδ|Cramér'sV|Cronbach'sα|Kruskal-WallisH")
_PRIVATE_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK)\b|沙盒|算子|有向图|有向无环图|大语言模型|大模型",
    re.IGNORECASE,
)


def _assert_clean_academic_prose(text: str) -> None:
    assert _CHINESE_CHAR_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden bracket in: {text!r}"
    assert not _ZERO_P_LEAK_RE.search(text), f"Zero p-value formatting leak in: {text!r}"
    assert not _GLUED_SYMBOL_RE.search(text), f"Glued statistical symbol in: {text!r}"
    assert not _PRIVATE_JARGON_RE.search(text), f"Private engineering jargon in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into statistical summary"


def _build_multi_paradigm_dataset(n: int = 60) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    questions = [
        {"id": "q_y", "variable": "SAT", "type": "number", "text": "综合满意度得分"},
        {"id": "q_x1", "variable": "X1", "type": "number", "text": "服务响应速度"},
        {"id": "q_x2", "variable": "X2", "type": "number", "text": "餐品营养评分"},
        {"id": "q_med", "variable": "MED", "type": "number", "text": "社区信任中介分"},
        {"id": "q_s1", "variable": "S1", "type": "likert", "text": "量表题1"},
        {"id": "q_s2", "variable": "S2", "type": "likert", "text": "量表题2"},
        {"id": "q_s3", "variable": "S3", "type": "likert", "text": "量表题3"},
        {"id": "q_s4", "variable": "S4", "type": "likert", "text": "量表题4"},
        {
            "id": "q_grp",
            "variable": "GRP",
            "type": "single",
            "text": "居住片区",
            "choices": [{"code": "urban", "label": "主城社区"}, {"code": "suburb", "label": "近郊镇街"}],
        },
        {
            "id": "q_cat",
            "variable": "PREF",
            "type": "single",
            "text": "取餐方式偏好",
            "choices": [{"code": "dine", "label": "堂食"}, {"code": "delivery", "label": "送餐上门"}],
        },
        {"id": "q_bin", "variable": "ADOPT", "type": "number", "text": "长期续订意愿(0/1)"},
        {"id": "q_time", "variable": "PERIOD", "type": "number", "text": "调研期次"},
        {"id": "q_cohort", "variable": "COHORT", "type": "number", "text": "首次试点期次"},
        {"id": "q_run", "variable": "SCORE_RUN", "type": "number", "text": "适老补贴准入分"},
        {"id": "q_trt", "variable": "TREAT", "type": "number", "text": "补贴干预组(0/1)"},
        {"id": "q_iv", "variable": "DIST_IV", "type": "number", "text": "距助餐点步行距离工具变量"},
        {"id": "q_guard", "variable": "WAIT_GUARD", "type": "number", "text": "排队等待护栏指标"},
        {"id": "q_dur", "variable": "MONTHS", "type": "number", "text": "持续留存月数"},
        {"id": "q_ev", "variable": "EVENT", "type": "number", "text": "流失终点事件(0/1)"},
        {"id": "q_ent", "variable": "STREET", "type": "single", "text": "街道单元", "choices": []},
        {"id": "q_kf", "variable": "KANO_F", "type": "likert", "text": "提供热汤保温正向评价"},
        {"id": "q_kd", "variable": "KANO_D", "type": "likert", "text": "缺少热汤保温反向评价"},
        {"id": "q_study", "variable": "STUDY_ID", "type": "single", "text": "独立子研究编号", "choices": []},
        {"id": "q_eff", "variable": "EFFECT_YI", "type": "number", "text": "子研究效应量"},
        {"id": "q_se", "variable": "EFFECT_SE", "type": "number", "text": "子研究标准误"},
        {"id": "q_open", "variable": "OPEN_NOTE", "type": "text", "text": "受访者姓名与联系方式备注"},
    ]

    rows: list[dict[str, Any]] = []
    cohorts = [0.0, 2.0, 3.0]
    periods = [1.0, 2.0, 3.0, 4.0]
    streets = ["城东街道", "城西街道", "南湖镇", "北山镇"]
    for i in range(n):
        latent = ((i % 10) - 4.5) * 0.42 + (0.25 if i % 3 == 0 else -0.15)
        x1 = round(3.2 + 0.75 * latent + 0.11 * ((i % 5) - 2), 4)
        x2 = round(3.0 + 0.55 * latent + 0.17 * ((i % 7) - 3), 4)
        med = round(2.8 + 0.65 * x1 + 0.09 * ((i % 4) - 1.5), 4)
        treat = 1.0 if (i % 2 == 0) else 0.0
        run_score = round(-4.5 + 9.0 * (i / float(n - 1)), 4)
        rdd_jump = 1.4 if run_score >= 0.0 else 0.0
        cohort = cohorts[i % 3]
        period = periods[(i // 3) % 4]
        did_lift = 1.15 if (cohort > 0 and period >= cohort) else 0.0
        sat = round(1.5 + 0.52 * x1 + 0.44 * med + 0.65 * treat + 0.3 * rdd_jump + 0.25 * did_lift + 0.08 * ((i % 6) - 2.5), 4)

        s1 = max(1, min(5, int(round(3.0 + 0.9 * latent))))
        s2 = max(1, min(5, int(round(3.1 + 0.85 * latent + (0.4 if i % 2 == 0 else -0.3)))))
        s3 = max(1, min(5, int(round(2.9 + 0.8 * latent + (0.3 if i % 3 == 0 else -0.2)))))
        s4 = max(1, min(5, int(round(3.0 + 0.75 * latent + (0.35 if i % 4 == 0 else -0.25)))))
        if i == 0:
            s1, s2, s3, s4 = 5, 5, 5, 5  # One straightliner for cleaning pipeline coverage

        z_iv = round(1.0 + (i % 8) * 0.45, 4)
        adopt = 1.0 if (x1 + 0.5 * treat + 0.1 * ((i % 5) - 2)) > 3.35 else 0.0
        dur = round(4.0 + (8.0 if treat == 1.0 else 3.0) + (i % 9) * 1.1, 2)
        ev = 1.0 if (i % 3 != 0) else 0.0
        kano_f = 5 if i % 3 != 0 else 4
        kano_d = 1 if i % 2 == 0 else 2

        ans = {
            "q_y": sat,
            "q_x1": x1,
            "q_x2": x2,
            "q_med": med,
            "q_s1": s1,
            "q_s2": s2,
            "q_s3": s3,
            "q_s4": s4,
            "q_grp": "urban" if i % 2 == 0 else "suburb",
            "q_cat": "dine" if (i % 3 != 0) else "delivery",
            "q_bin": adopt,
            "q_time": period,
            "q_cohort": cohort,
            "q_run": run_score,
            "q_trt": treat,
            "q_iv": z_iv if treat == 1.0 else round(z_iv - 0.6, 4),
            "q_guard": round(10.0 + 0.2 * (i % 5), 3),
            "q_dur": dur,
            "q_ev": ev,
            "q_ent": streets[i % 4],
            "q_kf": kano_f,
            "q_kd": kano_d,
            "q_study": f"Study_{i + 1:02d}" if i < 8 else None,
            "q_eff": round(0.32 + 0.06 * (i - 3), 4) if i < 8 else None,
            "q_se": round(0.08 + 0.01 * (i % 4), 4) if i < 8 else None,
            "q_open": PII_CANARY,
        }
        vis = {k: True for k in ans}
        rows.append({"answers": ans, "visibility": vis})
    return questions, rows


@pytest.mark.parametrize(
    ("raw_p", "digits", "expected"),
    [
        (0.0, 4, "p < 0.0001"),
        (1e-12, 4, "p < 0.0001"),
        (0.00004, 4, "p < 0.0001"),
        (0.000099, 4, "p < 0.0001"),
        (0.00004, 3, "p < 0.0001"),
        (0.0001, 4, "p=0.0001"),
        (0.0015, 4, "p=0.0015"),
        (0.0499, 4, "p=0.0499"),
        (0.25, 4, "p=0.25"),
        (1.0, 4, "p=1.0"),
        (None, 4, "p=NA"),
        (float("nan"), 4, "p=NA"),
        (float("inf"), 4, "p=NA"),
        (float("-inf"), 4, "p=NA"),
    ],
)
def test_fmt_p_enforces_strict_academic_p_value_floor_and_nan_safety(
    raw_p: float | None,
    digits: int,
    expected: str,
) -> None:
    formatted = _fmt_p(raw_p, digits=digits)
    assert formatted == expected
    assert not _ZERO_P_LEAK_RE.search(formatted)


def test_hc1_confidence_interval_matches_two_sided_small_sample_t_test() -> None:
    sb = build_inline_sandbox(
        title="synthetic small-sample regression",
        questions=[{"id": v, "variable": v, "type": "number"} for v in ("x", "y")],
        rows=[{"answers": {"x": i, "y": y}} for i, y in enumerate([-2, 1, 3, 0, 2, 0, 2, 4])],
        classification="simulated",
    )
    result = sb.fit_linear_regression("y", ["x"], cov_type="hc1").data
    slope = result["table"]["rows"][1]
    assert slope[5] == pytest.approx(0.0916)
    # HC1 slope = 10/21, with t_(0.975, 6) = 2.44691185.
    assert slope[6] == "[-0.104, 1.057]"


@pytest.mark.parametrize("scale", [1.0, 1e-8])
def test_anova_preserves_sums_of_squares_across_measurement_units(scale: float) -> None:
    questions = [{"id": "g", "variable": "g", "type": "single"}, {"id": "y", "variable": "y", "type": "number"}]
    rows = [
        {"answers": {"g": group, "y": (3 * group + offset) * scale}}
        for group in range(3) for offset in [-2, -1, 0, 1, 2]
    ]
    sb = build_inline_sandbox(title="synthetic ANOVA", questions=questions, rows=rows, classification="simulated")
    result = sb.test_group_difference("y", "g", method="anova").data
    # In the original units, SS_between=90 and SS_within=30, with df=(2, 12).
    assert [m["value"] for m in result["metrics"]] == pytest.approx([18.0, 0.0002, 0.75])
    assert result["n_effective"] == 15

    for row in rows:
        row["answers"]["y"] = row["answers"]["g"]
    constant = build_inline_sandbox(title="constant groups", questions=questions, rows=rows, classification="simulated")
    with pytest.raises(ValueError, match="anova_requires_positive_within_group_variance"):
        constant.test_group_difference("y", "g", method="anova")


def test_assumption_healing_breusch_pagan_heteroscedasticity_auto_switches_to_hc3() -> None:
    questions = [
        {"id": "q_y", "variable": "Y", "type": "number", "text": "因变量"},
        {"id": "q_x", "variable": "X", "type": "number", "text": "自变量"},
    ]
    rows = []
    for i in range(80):
        x = 0.5 + i * 0.12
        noise = (1.0 if i % 2 == 0 else -1.0) * (0.05 + 0.55 * (x ** 2))
        y = 1.2 + 2.5 * x + noise
        rows.append({"answers": {"q_y": y, "q_x": x}, "visibility": {"q_y": True, "q_x": True}})

    sb = StatisticalSandbox(questions=questions, raw_responses=rows, dataset_ref="ds_bp", dataset_sha256="a" * 64)
    res = sb.fit_linear_regression(outcome="Y", predictors=["X"], ridge_lambda=0.0, cov_type="auto")
    assert "HETEROSCEDASTICITY_BP_DETECTED:HC3_APPLIED" in res.data["diagnostics"]
    assert res.data["cov_estimator"] == "HC3"
    assert "HC3" in res.data["summary"]
    _assert_clean_academic_prose(res.data["summary"])


def test_assumption_healing_vif_multicollinearity_triggers_warning_and_ridge_stabilization() -> None:
    questions = [
        {"id": "q_y", "variable": "Y", "type": "number", "text": "因变量"},
        {"id": "q_x1", "variable": "X1", "type": "number", "text": "特征1"},
        {"id": "q_x2", "variable": "X2", "type": "number", "text": "共线特征2"},
    ]
    rows = []
    for i in range(50):
        x1 = 1.0 + i * 0.2
        x2 = x1 + (0.002 if i % 2 == 0 else -0.002)
        y = 3.0 + 1.8 * x1 + (0.3 if i % 3 == 0 else -0.2)
        rows.append(
            {
                "answers": {"q_y": y, "q_x1": x1, "q_x2": x2},
                "visibility": {"q_y": True, "q_x1": True, "q_x2": True},
            }
        )

    sb = StatisticalSandbox(questions=questions, raw_responses=rows, dataset_ref="ds_vif", dataset_sha256="b" * 64)
    ols_res = sb.fit_linear_regression(outcome="Y", predictors=["X1", "X2"], ridge_lambda=0.0)
    assert any(d.startswith("HIGH_VIF_COLLINEARITY:") for d in ols_res.data["diagnostics"])
    _assert_clean_academic_prose(ols_res.data["summary"])

    ridge_res = sb.fit_linear_regression(outcome="Y", predictors=["X1", "X2"], ridge_lambda=1.5)
    assert "RIDGE_STABILIZED:lambda=1.5" in ridge_res.data["diagnostics"]
    assert not any(d.startswith("HIGH_VIF_COLLINEARITY:") for d in ridge_res.data["diagnostics"])
    assert ridge_res.data["coefficients"]["X1"]["SE"] < ols_res.data["coefficients"]["X1"]["SE"]
    _assert_clean_academic_prose(ridge_res.data["summary"])


def test_assumption_healing_skewed_outcomes_auto_fallback_to_mann_whitney_and_kruskal_wallis() -> None:
    questions = [
        {"id": "q_spend", "variable": "SPEND", "type": "number", "text": "偏态支出"},
        {
            "id": "q_g2",
            "variable": "GRP2",
            "type": "single",
            "text": "二分组",
            "choices": [{"code": "A", "label": "城区组"}, {"code": "B", "label": "乡镇组"}, {"code": "C", "label": "极小样本组"}],
        },
        {
            "id": "q_g3",
            "variable": "GRP3",
            "type": "single",
            "text": "三分组",
            "choices": [{"code": "G1", "label": "甲组"}, {"code": "G2", "label": "乙组"}, {"code": "G3", "label": "丙组"}],
        },
    ]
    skewed_a = [10.0, 11.0, 12.0, 10.5, 11.5, 12.5, 13.0, 14.0, 95.0, 180.0]
    skewed_b = [4.0, 4.5, 5.0, 5.2, 5.5, 6.0, 6.2, 6.5, 7.0, 8.0]
    skewed_c = [2.0, 2.2, 2.5, 2.8, 3.0, 3.1, 3.2, 3.5, 4.0, 4.2]
    rows = []
    for v in skewed_a:
        rows.append({"answers": {"q_spend": v, "q_g2": "A", "q_g3": "G1"}, "visibility": {"q_spend": True, "q_g2": True, "q_g3": True}})
    for v in skewed_b:
        rows.append({"answers": {"q_spend": v, "q_g2": "B", "q_g3": "G2"}, "visibility": {"q_spend": True, "q_g2": True, "q_g3": True}})
    for idx, v in enumerate(skewed_c):
        g2_code = "C" if idx < 3 else "B"  # "C" has n=3 < MIN_CELL_N=5 -> suppressed!
        rows.append({"answers": {"q_spend": v, "q_g2": g2_code, "q_g3": "G3"}, "visibility": {"q_spend": True, "q_g2": True, "q_g3": True}})

    sb = StatisticalSandbox(questions=questions, raw_responses=rows, dataset_ref="ds_skew", dataset_sha256="c" * 64)
    mw_res = sb.test_group_difference(outcome="SPEND", group_var="GRP2", method="auto")
    assert "NONPARAMETRIC_AUTO_FALLBACK:SKEWED_OUTCOME" in mw_res.data["diagnostics"]
    assert "SMALL_CELL_SUPPRESSED:极小样本组" in mw_res.data["diagnostics"]
    assert mw_res.data["method"] == "mann_whitney"
    assert "Mann-Whitney U=" in mw_res.data["summary"]
    _assert_clean_academic_prose(mw_res.data["summary"])

    kw_res = sb.test_group_difference(outcome="SPEND", group_var="GRP3", method="auto")
    assert "NONPARAMETRIC_AUTO_FALLBACK:SKEWED_OUTCOME" in kw_res.data["diagnostics"]
    assert kw_res.data["method"] == "kruskal_wallis"
    assert "Kruskal-Wallis H=" in kw_res.data["summary"]
    _assert_clean_academic_prose(kw_res.data["summary"])


def test_assumption_healing_logistic_separation_and_scale_citc_purification() -> None:
    questions = [
        {"id": "q_bin", "variable": "RENEW", "type": "number", "text": "续费结局"},
        {"id": "q_sep", "variable": "X_SEP", "type": "number", "text": "准完全分离预测因子"},
        {"id": "q_i1", "variable": "I1", "type": "likert", "text": "正向题1"},
        {"id": "q_i2", "variable": "I2", "type": "likert", "text": "正向题2"},
        {"id": "q_i3", "variable": "I3", "type": "likert", "text": "正向题3"},
        {"id": "q_trap", "variable": "Q_TRAP", "type": "likert", "text": "未反转反向陷阱题"},
    ]
    rows = []
    for i in range(30):
        high = i >= 15
        score = 4 + (i % 2) if high else 1 + (i % 2)
        trap = 6 - score
        rows.append(
            {
                "answers": {
                    "q_bin": 1.0 if high else 0.0,
                    "q_sep": 1.0 if high else 0.0,
                    "q_i1": score,
                    "q_i2": score,
                    "q_i3": max(1, min(5, score + (1 if i % 3 == 0 else 0))),
                    "q_trap": trap,
                },
                "visibility": {k: True for k in ("q_bin", "q_sep", "q_i1", "q_i2", "q_i3", "q_trap")},
            }
        )

    sb = StatisticalSandbox(questions=questions, raw_responses=rows, dataset_ref="ds_sep", dataset_sha256="d" * 64)
    unpen = sb.fit_logistic_regression(outcome="RENEW", predictors=["X_SEP"], l2_penalty=0.0)
    assert "SEPARATION_DETECTED:UNPENALIZED_LOGIT_UNSTABLE" in unpen.data["diagnostics"]
    _assert_clean_academic_prose(unpen.data["summary"])

    pen = sb.fit_logistic_regression(outcome="RENEW", predictors=["X_SEP"], l2_penalty=0.5)
    assert "PENALIZED_LOGIT_L2:0.5" in pen.data["diagnostics"]
    _assert_clean_academic_prose(pen.data["summary"])

    raw_scale = sb.purify_scale_reliability("service_perception", ["I1", "I2", "I3", "Q_TRAP"], drop_negative_or_low_citc=False)
    assert any(d.startswith("NEGATIVE_CITC_ITEM:") or d.startswith("LOW_CITC_ITEM:") for d in raw_scale.data["diagnostics"])

    purified = sb.purify_scale_reliability("service_perception", ["I1", "I2", "I3", "Q_TRAP"], drop_negative_or_low_citc=True)
    assert any(d.startswith("SCALE_PURIFIED_DROPPED:") for d in purified.data["diagnostics"])
    assert "construct:service_perception" in sb.derived_variables
    assert purified.data["metrics"][0]["value"] < 0.0
    assert purified.data["metrics"][1]["value"] > 0.85
    _assert_clean_academic_prose(purified.data["summary"])


def test_simpsons_paradox_subgroup_sign_reversal_and_mother_insight_epistemic_promotion() -> None:
    questions = [
        {"id": "q_sat", "variable": "SAT", "type": "number", "text": "助餐满意度"},
        {"id": "q_price", "variable": "PRICE", "type": "number", "text": "单餐定价"},
        {
            "id": "q_tier",
            "variable": "TIER",
            "type": "single",
            "text": "社区类型",
            "choices": [{"code": "elder_subsidized", "label": "高补贴高龄社区"}, {"code": "self_pay", "label": "纯自费普通社区"}],
        },
    ]
    rows = []
    # Stratum 1: positive slope (higher price = premium nutritious set with subsidy -> higher satisfaction)
    for i in range(20):
        x = 8.0 + i * 0.25
        y = 2.0 + 0.28 * (x - 8.0) + (0.05 if i % 2 == 0 else -0.05)
        rows.append({"answers": {"q_sat": y, "q_price": x, "q_tier": "elder_subsidized"}, "visibility": {"q_sat": True, "q_price": True, "q_tier": True}})
    # Stratum 2: negative slope (higher price = out-of-pocket burden -> lower satisfaction)
    for i in range(20):
        x = 14.0 + i * 0.25
        y = 4.6 - 0.30 * (x - 14.0) + (0.05 if i % 2 == 0 else -0.05)
        rows.append({"answers": {"q_sat": y, "q_price": x, "q_tier": "self_pay"}, "visibility": {"q_sat": True, "q_price": True, "q_tier": True}})

    sb = StatisticalSandbox(questions=questions, raw_responses=rows, dataset_ref="ds_simpson", dataset_sha256="e" * 64)
    scan_res = sb.scan_subgroup_heterogeneity(outcome="SAT", predictor="PRICE", moderators=["TIER"])
    assert "SUBGROUP_SIGN_REVERSAL:TIER" in scan_res.data["diagnostics"]
    reversals = scan_res.data["reversals"]
    assert len(reversals) == 1
    assert reversals[0]["positive_stratum"]["slope"] > 0.2
    assert reversals[0]["negative_stratum"]["slope"] < -0.2
    _assert_clean_academic_prose(scan_res.data["summary"])

    graph = EpistemicGraph(project_id="proj_simpson_guard38")
    graph.upsert_node(node_id="hyp_naive", kind="hypothesis", label="【初始假设】定价与满意度呈单一线性关系", status="proposed")
    snap_id = scan_res.data["snapshot_id"]
    graph.upsert_node(node_id=snap_id, kind="stat_snapshot", label="子群异质性检验快照", status="verified", summary=scan_res.data["summary"], snapshot_ids=[snap_id])
    mother_node = EpistemicNode(
        id="mi_simpson_core",
        kind="mother_insight",
        label="「核心母洞察」补贴机制调节下的定价满意度双向分化（ReAct 统计算子验证）",
        status="verified",
        summary=scan_res.data["summary"],
        snapshot_ids=[snap_id],
    )
    graph.record_pivot(
        old_node_id="hyp_naive",
        new_node=mother_node,
        reason="统计算子沙盒检出 TIER 分层斜率正负反转",
        evidence_snapshot_id=snap_id,
        refute_old=True,
    )
    graph.upsert_node(node_id="fals_check_1", kind="falsification_check", label="证伪稳健性复核", status="verified", snapshot_ids=[snap_id])

    audit = graph.audit_completeness()
    assert audit["passed"] is True
    assert audit["hasVerifiedMotherInsight"] is True
    assert audit["hasFalsificationCheck"] is True
    assert graph.nodes["hyp_naive"].status == "refuted"
    _assert_clean_academic_prose(graph.nodes["mi_simpson_core"].label)
    _assert_clean_academic_prose(graph.pivot_log[0]["reason"])


@pytest.mark.parametrize(
    ("op_name", "op_kwargs"),
    [
        ("inspect_distribution", {}),
        ("apply_cleaning_pipeline", {"min_valid_ratio": 0.7, "drop_straightliners": True, "min_likert_for_straightline": 4}),
        ("purify_scale_reliability", {"construct_name": "care_quality", "variables": ["S1", "S2", "S3", "S4"], "drop_negative_or_low_citc": True}),
        ("factor_suitability_kmo", {"variables": ["S1", "S2", "S3", "S4"]}),
        ("test_group_difference", {"outcome": "SAT", "group_var": "GRP", "method": "welch_t"}),
        ("fit_linear_regression", {"outcome": "SAT", "predictors": ["X1", "X2"], "ridge_lambda": 0.0}),
        ("fit_logistic_regression", {"outcome": "ADOPT", "predictors": ["X1", "X2"], "l2_penalty": 0.1}),
        ("test_mediation_effect", {"predictor": "X1", "mediator": "MED", "outcome": "SAT", "bootstrap_samples": 80, "seed": 42}),
        ("scan_subgroup_heterogeneity", {"outcome": "SAT", "predictor": "X1", "moderators": ["GRP"]}),
        ("check_common_method_bias", {"variables": ["S1", "S2", "S3", "S4"], "sequence_var": "X1"}),
        ("compute_correlation_matrix", {"variables": ["SAT", "X1", "X2", "MED"], "method": "spearman"}),
        ("estimate_staggered_did_att", {"outcome": "SAT", "time_var": "PERIOD", "cohort_var": "COHORT", "never_treated_value": 0.0}),
        ("compute_conformal_prediction_band", {"outcome": "SAT", "predictors": ["X1", "MED"], "alpha": 0.1, "calibration_ratio": 0.35}),
        ("run_kano_better_worse", {"pairs": [{"feature": "热汤保温服务", "functional_var": "KANO_F", "dysfunctional_var": "KANO_D"}], "scale_max": 5}),
        ("estimate_rdd_sharp_local", {"outcome": "SAT", "running_var": "SCORE_RUN", "cutoff": 0.0}),
        ("run_psm_balance_att", {"outcome": "SAT", "treatment": "TREAT", "covariates": ["X1", "X2"], "caliper": 0.5}),
        ("compute_entropy_topsis_rank", {"entity_var": "STREET", "indicators": ["SAT", "X1", "X2"], "negative_indicators": ["X2"]}),
        ("estimate_iv_2sls", {"outcome": "SAT", "treatment": "X1", "instrument": "DIST_IV", "controls": ["X2"]}),
        ("run_ab_sequential_test", {"treatment": "TREAT", "outcome": "SAT", "guardrail": "WAIT_GUARD", "expected_ratio": 0.5, "info_fraction": 1.0}),
        ("estimate_kaplan_meier_logrank", {"time_var": "MONTHS", "event_var": "EVENT", "group_var": "GRP"}),
        ("run_meta_random_effects", {"study_var": "STUDY_ID", "effect_var": "EFFECT_YI", "se_var": "EFFECT_SE"}),
    ],
    ids=lambda val: val if isinstance(val, str) else "",
)
def test_all_21_isa_operators_execute_deterministically_strip_open_text_and_emit_pure_chinese_summaries(
    op_name: str,
    op_kwargs: dict[str, Any],
) -> None:
    qs, rows = _build_multi_paradigm_dataset(60)
    sb1 = StatisticalSandbox(questions=qs, raw_responses=rows, dataset_ref="ds_bench60", dataset_sha256="1" * 64)
    sb2 = StatisticalSandbox(questions=qs, raw_responses=rows, dataset_ref="ds_bench60", dataset_sha256="1" * 64)

    reg1 = sb1.tool_registry()
    reg2 = sb2.tool_registry()
    assert set(reg1.keys()) == {spec.name for spec in isa_tool_specs()}

    r1 = reg1[op_name](**op_kwargs)
    r2 = reg2[op_name](**op_kwargs)

    assert r1.data["snapshot_id"].startswith("snap_")
    assert len(r1.data["result_hash"]) == 64
    assert r1.data["snapshot_id"] == r2.data["snapshot_id"]
    assert r1.data["result_hash"] == r2.data["result_hash"]
    _assert_clean_academic_prose(r1.data["summary"])

    serialized = json.dumps(
        {
            "receipt": r1.data,
            "deliverable": sb1.build_deliverable(),
            "exported": sb1.export_registered_results(),
        },
        ensure_ascii=False,
    )
    assert PII_CANARY not in serialized
    assert not _FORBIDDEN_BRACKET_RE.search(serialized)


@pytest.mark.parametrize(
    ("err_case", "op_name", "bad_kwargs", "expected_err_substr"),
    [
        ("unknown_var", "inspect_distribution", {"variables": ["NON_EXISTENT_VAR"]}, "unknown_variable"),
        ("scale_lt_2_items", "purify_scale_reliability", {"construct_name": "c1", "variables": ["S1"]}, "at_least_2_items"),
        ("ols_empty_predictors", "fit_linear_regression", {"outcome": "SAT", "predictors": []}, "predictors_required"),
        ("corr_bad_method", "compute_correlation_matrix", {"variables": ["SAT", "X1"], "method": "kendall"}, "spearman_or_pearson"),
        ("corr_lt_2_vars", "compute_correlation_matrix", {"variables": ["SAT"]}, "at_least_2_variables"),
        ("conformal_bad_alpha", "compute_conformal_prediction_band", {"outcome": "SAT", "predictors": ["X1"], "alpha": 0.85}, "conformal_alpha_out_of_range"),
        ("conformal_bad_cal_ratio", "compute_conformal_prediction_band", {"outcome": "SAT", "predictors": ["X1"], "calibration_ratio": 0.9}, "calibration_ratio_out_of_range"),
        ("rdd_non_positive_bw", "estimate_rdd_sharp_local", {"outcome": "SAT", "running_var": "SCORE_RUN", "bandwidth": -0.5}, "rdd_bandwidth_must_be_positive"),
        ("psm_non_positive_caliper", "run_psm_balance_att", {"outcome": "SAT", "treatment": "TREAT", "covariates": ["X1"], "caliper": 0.0}, "caliper_must_be_positive"),
        ("topsis_lt_2_indicators", "compute_entropy_topsis_rank", {"entity_var": "STREET", "indicators": ["SAT"]}, "at_least_2_indicators"),
        ("ab_non_binary_treatment", "run_ab_sequential_test", {"treatment": "X1", "outcome": "SAT"}, "binary_0_1"),
        ("survival_open_text_group", "estimate_kaplan_meier_logrank", {"time_var": "MONTHS", "event_var": "EVENT", "group_var": "OPEN_NOTE"}, "cannot_be_open_text"),
    ],
    ids=lambda val: val if isinstance(val, str) else "",
)
def test_statistical_isa_input_guards_reject_invalid_parameters(
    err_case: str,
    op_name: str,
    bad_kwargs: dict[str, Any],
    expected_err_substr: str,
) -> None:
    qs, rows = _build_multi_paradigm_dataset(60)
    sb = StatisticalSandbox(questions=qs, raw_responses=rows, dataset_ref="ds_err", dataset_sha256="2" * 64)
    with pytest.raises(ValueError) as exc_info:
        sb.tool_registry()[op_name](**bad_kwargs)
    assert expected_err_substr in str(exc_info.value), err_case


@pytest.mark.parametrize(
    ("raw_prose", "expected_clean_substr"),
    [
        ("【核心发现】社区助餐准时度显著提升", "（核心发现）社区助餐准时度显著提升"),
        ("「高龄组」与『独居组』存在显著分化", "“高龄组”与“独居组”存在显著分化"),
        ("启动 ReAct 循环进行验证", "启动 多步实证推演 循环进行验证"),
        ("基于 react 轨迹更新节点", "基于 多步实证推演 轨迹更新节点"),
        ("更新 DAG 依赖边", "更新 研究论证脉络 依赖边"),
        ("在统计算子沙盒中运行回归", "在受控统计检验环境中运行回归"),
        ("调用绘图沙盒渲染矢量图", "调用统计图表绘制环境渲染矢量图"),
        ("进入只读统计沙盒核验均值", "进入只读受控统计检验环境核验均值"),
        ("记录算子实证回执编号", "记录统计检验实证结果编号"),
        ("核对算子快照哈希", "核对统计检验快照哈希"),
        ("调用统计算子完成检验", "调用统计分析步骤完成检验"),
        ("遍历有向无环图与有向图节点", "遍历研究论证脉络与研究论证脉络节点"),
        ("由大语言模型与大模型辅助归纳", "由智能分析引擎与智能分析引擎辅助归纳"),
    ],
)
def test_sanitize_trace_prose_eliminates_all_brackets_and_engineering_jargon(
    raw_prose: str,
    expected_clean_substr: str,
) -> None:
    cleaned = sanitize_trace_prose(raw_prose, max_len=200)
    assert expected_clean_substr in cleaned
    _assert_clean_academic_prose(cleaned)


def test_epistemic_graph_bfs_dirty_propagation_unsupported_claims_and_serialization_roundtrip() -> None:
    g = EpistemicGraph(project_id="proj_epistemic_guard")
    g.upsert_node(node_id="q1", kind="question", label="【研究问题】社区助餐复购影响机制")
    g.upsert_node(node_id="c_qual", kind="construct", label="「服务感知构念」", status="verified")
    g.upsert_node(node_id="h1", kind="hypothesis", label="假设 H1：服务感知正向预测复购", status="verified")
    g.upsert_node(node_id="mi1", kind="mother_insight", label="母洞察：高龄独居群体边际效应倍增", status="verified")
    g.upsert_node(node_id="pol1", kind="policy_lever", label="政策抓手：网格员错峰送餐", status="proposed")

    g.add_edge("q1", "c_qual", "measured_by")
    g.add_edge("c_qual", "h1", "supports")
    g.add_edge("h1", "mi1", "synthesizes")
    g.add_edge("mi1", "pol1", "mitigated_by")

    with pytest.raises(ValueError, match="missing_graph_endpoint"):
        g.add_edge("c_qual", "missing_target", "supports")

    # Verified mother_insight without snapshot_ids or incoming supports edge is flagged unsupported
    audit_unsupported = g.audit_completeness()
    assert audit_unsupported["passed"] is False
    assert "mi1" in audit_unsupported["unsupportedClaims"]

    # BFS dirty propagation from c_qual marks downstream h1, mi1, pol1 dirty while keeping q1 untouched
    dirty_ids = g.mark_dirty("c_qual", reason="【信度重算】剔除反向陷阱题后构念重估")
    assert set(dirty_ids) == {"h1", "mi1", "pol1"}
    assert g.nodes["q1"].status == "proposed"
    assert all(g.nodes[nid].status == "dirty" for nid in dirty_ids)
    _assert_clean_academic_prose(g.nodes["mi1"].dirty_reason)

    roundtrip = EpistemicGraph.from_dict(g.to_dict())
    assert roundtrip.audit_completeness()["graphHash"] == g.audit_completeness()["graphHash"]


def test_react_step_loop_native_and_json_modes_observation_clipping_and_security_guards() -> None:
    huge_obs = {
        "snapshot_id": "snap_huge0001",
        "summary": "【探索沙盒】ReAct 统计算子已完成全变量扫描",
        "columns": [{"var": f"V{i}", "blob": "X" * 600} for i in range(40)],
        "chart": {"kind": "bar", "values": list(range(30))},
        "table": {"headers": ["序号", "值"], "rows": [[i, i * 2] for i in range(30)]},
    }
    clipped = _clip_observation(huge_obs)
    assert "columns" not in clipped and "chart" not in clipped
    assert len(clipped["table"]["rows"]) == 16 and clipped["table"]["truncated"] is True
    assert len(json.dumps(clipped, ensure_ascii=False).encode("utf-8")) <= MAX_TOOL_OBSERVATION_BYTES

    # Native tool-calling mode
    native_turns = [
        SimpleNamespace(
            reasoning="【第一轮】在统计算子沙盒中调用分布检查（ReAct 推演）",
            text="",
            tool_calls=[SimpleNamespace(id="tc_1", name="inspect_distribution", arguments={})],
        ),
        SimpleNamespace(
            reasoning="「综合收束」完成 DAG 证据链核对",
            text='{"final":{"summary":"【阶段结论】已完成分布检验并锁定核心变量。","deliverable":{"ok":true}}}',
            tool_calls=[],
        ),
    ]
    idx_holder = {"i": 0}

    def _agent_step(_label: str, _msgs: list[dict], *, tools=None, tool_choice="auto"):
        turn = native_turns[idx_holder["i"]]
        idx_holder["i"] += 1
        return turn

    def _call_tool(name: str, **_kwargs) -> ToolResult:
        return ToolResult(classification="actual", data=huge_obs)

    final_out, trace = run_react_step_loop(
        step_name="data_explore",
        base_messages=[{"role": "user", "content": "开始分析"}],
        call_tool_fn=_call_tool,
        allowed_tools={"inspect_distribution"},
        max_iterations=4,
        agent_step_fn=_agent_step,
    )
    assert final_out["deliverable"] == {"ok": True}
    assert len(trace) == 2
    for entry in trace:
        _assert_clean_academic_prose(entry["thought"])
        _assert_clean_academic_prose(entry["summary"])

    # Disallowed tool must raise immediately
    with pytest.raises(ValueError, match="disallowed_tool:exec_shell"):
        run_react_step_loop(
            step_name="sec_probe",
            base_messages=[{"role": "user", "content": "测试越权工具"}],
            invoke_fn=lambda _s, _m: '{"thought":"尝试越权","tool_calls":[{"name":"exec_shell","args":{}}]}',
            call_tool_fn=_call_tool,
            allowed_tools={"inspect_distribution"},
        )

    with pytest.raises(ValueError, match="missing_react_invoker"):
        run_react_step_loop(
            step_name="no_invoker",
            base_messages=[],
            call_tool_fn=_call_tool,
            allowed_tools={"inspect_distribution"},
        )


@pytest.mark.parametrize("spec", all_tool_specs(), ids=lambda s: s.name)
def test_every_canonical_tool_spec_has_strict_closed_schema_and_pure_chinese_prose(spec: ToolSpec) -> None:
    assert spec.parameters.get("type") == "object"
    assert spec.parameters.get("additionalProperties") is False
    assert isinstance(spec.parameters.get("properties"), dict)
    _assert_clean_academic_prose(spec.zh_label)
    _assert_clean_academic_prose(spec.description)


def test_tool_registry_group_counts_and_multi_provider_adapter_parity() -> None:
    specs = all_tool_specs()
    catalog = public_tool_catalog()
    assert len(specs) == 47
    assert catalog["totalCount"] == 47
    assert catalog["groups"] == {
        "isa": 21,
        "epistemic": 1,
        "reviewer": 2,
        "orchestrator": 19,
        "sandbox": 2,
        "grounding": 2,
    }
    names = [s.name for s in specs]
    assert len(set(names)) == 47

    openai_defs = to_openai_tools(specs)
    anthropic_defs = to_anthropic_tools(specs)
    gemini_defs = to_gemini_function_declarations(specs)
    neutral_defs = to_agent_tools(specs)

    assert len(openai_defs) == len(anthropic_defs) == len(gemini_defs) == len(neutral_defs) == 47
    for idx, spec in enumerate(specs):
        assert openai_defs[idx]["type"] == "function"
        assert openai_defs[idx]["function"]["name"] == spec.name
        assert anthropic_defs[idx]["name"] == spec.name
        assert anthropic_defs[idx]["input_schema"] == spec.parameters
        assert gemini_defs[idx]["name"] == spec.name
        assert neutral_defs[idx]["name"] == spec.name

    with pytest.raises(ValueError, match="invalid_tool_group"):
        ToolSpec(name="bad", zh_label="测试", group="unknown", mutates=False, risk_tier="readonly", description="测试", parameters={})
    with pytest.raises(ValueError, match="invalid_risk_tier"):
        ToolSpec(name="bad", zh_label="测试", group="isa", mutates=False, risk_tier="root", description="测试", parameters={})


# ==============================================================================
# Wave 33 (Phase 52 · Section 100): National-Award Statistical Rigor & Action Guard
# ==============================================================================


@pytest.mark.parametrize(
    ("case_id", "matrix", "expect_sparse", "expect_fisher"),
    [
        ("dense_2x2_balanced", [[28, 12], [14, 26]], False, True),
        ("sparse_2x2_lt5_50pct", [[9, 1], [8, 2]], True, True),
        ("sparse_2x2_min_exp_lt1", [[19, 0], [10, 1]], True, True),
        ("sparse_3x3_lt5_gt20pct", [[18, 8, 1], [12, 14, 1], [5, 3, 1]], True, False),
        ("dense_3x3_clean", [[18, 12, 10], [11, 19, 10], [10, 11, 19]], False, False),
        ("boundary_2x3_lt5_16pct_not_sparse", [[20, 15, 5], [15, 11, 4]], False, False),
    ],
)
def test_wave33_contingency_chi_square_cramers_v_expected_lt5_and_fisher_exact(
    case_id: str,
    matrix: list[list[int]],
    expect_sparse: bool,
    expect_fisher: bool,
) -> None:
    n_rows = len(matrix)
    n_cols = len(matrix[0])
    grp_choices = [{"code": f"G{i}", "label": f"组别{i + 1}"} for i in range(n_rows)]
    out_choices = [{"code": f"C{j}", "label": f"类别{j + 1}"} for j in range(n_cols)]
    questions = [
        {"id": "q_grp", "variable": "GRP_CAT", "text": "受访分群", "type": "single", "choices": grp_choices},
        {"id": "q_out", "variable": "OUT_CAT", "text": "选择偏好", "type": "single", "choices": out_choices},
    ]
    rows: list[dict[str, Any]] = []
    for i, r_counts in enumerate(matrix):
        for j, cnt in enumerate(r_counts):
            for _ in range(cnt):
                rows.append({
                    "answers": {"q_grp": f"G{i}", "q_out": f"C{j}"},
                    "visibility": {"q_grp": True, "q_out": True},
                })
    sb = build_inline_sandbox(
        title=f"w33-chi2-{case_id}",
        questions=questions,
        rows=rows,
        classification="actual",
        ref=f"guard:w33-chi2-{case_id}",
    )
    res = sb.test_group_difference("OUT_CAT", "GRP_CAT", method="chi_square").data
    _assert_clean_academic_prose(res["summary"])
    assert "Cramér's V=" in res["summary"]
    assert isinstance(res["cramers_v"], float) and 0.0 <= res["cramers_v"] <= 1.0
    assert isinstance(res["expected_lt5_pct"], float) and 0.0 <= res["expected_lt5_pct"] <= 100.0
    assert isinstance(res["min_expected"], float) and res["min_expected"] >= 0.0
    metric_labels = [m["label"] for m in res["metrics"]]
    assert "Cramér's V" in metric_labels
    assert "期望频数<5占比(%)" in metric_labels
    assert "最小期望频数" in metric_labels

    if expect_sparse:
        assert "SPARSE_EXPECTED_CELLS" in res["diagnostics"]
        assert res["expected_lt5_pct"] > 20.0 or res["min_expected"] < 1.0
        assert "稀疏期望频数" in res["summary"]
    else:
        assert "SPARSE_EXPECTED_CELLS" not in res["diagnostics"]
        assert res["expected_lt5_pct"] <= 20.0 and res["min_expected"] >= 1.0

    if expect_fisher:
        expected_fp = _fisher_exact_2x2_p(matrix[0][0], matrix[0][1], matrix[1][0], matrix[1][1])
        assert res["fisher_exact_p"] == pytest.approx(expected_fp, abs=1e-5)
        assert "Fisher 精确 p 值" in metric_labels
        if case_id == "sparse_2x2_min_exp_lt1":
            # Exact hypergeometric probability when marginal column sum is 1: 11 / 30 = 0.366667
            assert res["fisher_exact_p"] == pytest.approx(11.0 / 30.0, abs=1e-4)
    else:
        assert res["fisher_exact_p"] is None


@pytest.mark.parametrize(
    ("mode", "expect_redundancy", "expect_purified"),
    [
        ("healthy_moderate_alpha", False, False),
        ("synonymous_near_duplicate_alpha_gt_095", True, False),
        ("toxic_item_plus_redundant_items", True, True),
        ("noisy_low_alpha", False, False),
    ],
)
def test_wave33_scale_reliability_high_alpha_redundancy_and_boundaries(
    mode: str,
    expect_redundancy: bool,
    expect_purified: bool,
) -> None:
    rng = random.Random(20261127)
    questions = [
        {"id": f"q_{k}", "variable": f"S_{k}", "text": f"服务质量评价题项{k}", "type": "likert", "min": 1, "max": 7}
        for k in range(1, 5)
    ]
    rows: list[dict[str, Any]] = []
    for i in range(80):
        latent = 1.5 + (i % 10) * 0.52
        if mode == "healthy_moderate_alpha":
            ans = {
                "q_1": round(latent + rng.gauss(0.0, 0.85), 2),
                "q_2": round(latent + rng.gauss(0.0, 0.90), 2),
                "q_3": round(latent + rng.gauss(0.0, 0.88), 2),
                "q_4": round(latent + rng.gauss(0.0, 0.92), 2),
            }
        elif mode == "synonymous_near_duplicate_alpha_gt_095":
            ans = {
                "q_1": round(latent + rng.gauss(0.0, 0.08), 3),
                "q_2": round(latent + rng.gauss(0.0, 0.08), 3),
                "q_3": round(latent + rng.gauss(0.0, 0.09), 3),
                "q_4": round(latent + rng.gauss(0.0, 0.08), 3),
            }
        elif mode == "toxic_item_plus_redundant_items":
            ans = {
                "q_1": round(latent + rng.gauss(0.0, 0.07), 3),
                "q_2": round(latent + rng.gauss(0.0, 0.08), 3),
                "q_3": round(latent + rng.gauss(0.0, 0.07), 3),
                "q_4": round(8.0 - latent + rng.gauss(0.0, 0.15), 3),
            }
        else:
            ans = {f"q_{k}": round(rng.uniform(1.0, 7.0), 2) for k in range(1, 5)}
        rows.append({"answers": ans, "visibility": {f"q_{k}": True for k in range(1, 5)}})

    sb = build_inline_sandbox(
        title=f"w33-alpha-{mode}",
        questions=questions,
        rows=rows,
        classification="actual",
        ref=f"guard:w33-alpha-{mode}",
    )
    res = sb.purify_scale_reliability(
        construct_name="service_quality",
        variables=["S_1", "S_2", "S_3", "S_4"],
        drop_negative_or_low_citc=expect_purified,
    ).data
    _assert_clean_academic_prose(res["summary"])
    final_alpha = res["metrics"][1]["value"]
    if expect_redundancy:
        assert final_alpha is not None and final_alpha > 0.95
        assert "HIGH_ALPHA_REDUNDANCY" in res["diagnostics"]
        assert res["high_alpha_redundancy"] is True
        assert len(res["redundant_items"]) >= 2
        assert "同义复述冗余" in res["summary"]
    else:
        assert "HIGH_ALPHA_REDUNDANCY" not in res["diagnostics"]
        assert res["high_alpha_redundancy"] is False
    if expect_purified:
        assert any(d.startswith("SCALE_PURIFIED_DROPPED:S_4") for d in res["diagnostics"])


@pytest.mark.parametrize(
    "raw_cluster_token",
    [
        "Cluster_0",
        "Cluster 1",
        "cluster-2",
        "GROUP_0",
        "聚类类别_1",
        "聚类簇2",
        "类别_0",
        "VAR00001",
    ],
)
def test_wave33_cluster_label_sanitizer_and_custom_receipt_forbid_raw_tokens(raw_cluster_token: str) -> None:
    cleaned, was_bare = sanitize_cluster_label(
        raw_cluster_token,
        cluster_idx=0,
        dominant_feature="服务响应满意度",
        weak_feature="价格敏感度",
        mean_z=0.65,
    )
    assert was_bare is True
    _assert_clean_academic_prose(cleaned)
    assert not re.search(r"cluster|group|var0|聚类类别|聚类簇|类别_\d", cleaned, re.IGNORECASE)

    mp_qs, mp_rows = _build_multi_paradigm_dataset(60)
    sb = build_inline_sandbox(title="w33-custom-cluster", questions=mp_qs, rows=mp_rows, classification="actual")
    receipt = sb.register_custom_stat_receipt({
        "n_effective": 90,
        "summary": f"K-Means 聚类识别出 {raw_cluster_token} 样本占比最高。",
        "metrics": {raw_cluster_token: 42.5},
        "table": {
            "headers": ["分群编号", "占比(%)"],
            "rows": [[raw_cluster_token, 42.5], ["Cluster_1", 57.5]],
        },
        "script_sha256": "ef" * 32,
    }).data
    _assert_clean_academic_prose(receipt["summary"])
    serialized = json.dumps(receipt, ensure_ascii=False)
    assert raw_cluster_token not in serialized
    assert "Cluster_1" not in serialized
    assert "RAW_CLUSTER_TOKEN_SANITIZED" in receipt["diagnostics"]
    assert "EXOGENOUS_VALIDATION_REQUIRED" in receipt["diagnostics"]


def test_wave33_kmeans_clustering_zscore_chinese_profiles_and_exogenous_validation() -> None:
    rng = random.Random(20261128)
    questions = [
        {"id": "q_d1", "variable": "D_trust", "text": "平台信任评分", "type": "likert", "min": 1, "max": 5},
        {"id": "q_d2", "variable": "D_value", "text": "性价比感知评分", "type": "likert", "min": 1, "max": 5},
        {"id": "q_d3", "variable": "D_freq", "text": "月均使用频次", "type": "number", "min": 0, "max": 30},
        {"id": "q_exo_wtp", "variable": "EXO_wtp", "text": "外生月度付费意愿金额", "type": "number"},
        {
            "id": "q_exo_tier",
            "variable": "EXO_region",
            "text": "外生城乡居住类型",
            "type": "single",
            "choices": [{"code": "urban", "label": "城区"}, {"code": "rural", "label": "乡镇"}],
        },
        {"id": "q_open", "variable": "OPEN_txt", "text": "开放意见", "type": "text"},
    ]
    centers = [
        (4.6, 4.5, 24.0, 68.0, "urban"),
        (3.1, 3.0, 12.0, 36.0, "urban"),
        (1.5, 1.6, 3.0, 12.0, "rural"),
    ]
    rows: list[dict[str, Any]] = []
    for idx in range(90):
        c_t, c_v, c_f, c_wtp, pref_reg = centers[idx % 3]
        reg_val = pref_reg if idx % 5 != 0 else ("rural" if pref_reg == "urban" else "urban")
        rows.append({
            "answers": {
                "q_d1": round(c_t + rng.gauss(0.0, 0.22), 2),
                "q_d2": round(c_v + rng.gauss(0.0, 0.22), 2),
                "q_d3": round(max(0.5, c_f + rng.gauss(0.0, 1.4)), 2),
                "q_exo_wtp": round(max(1.0, c_wtp + rng.gauss(0.0, 4.5)), 2),
                "q_exo_tier": reg_val,
                "q_open": PII_CANARY,
            },
            "visibility": {q["id"]: True for q in questions},
        })

    sb = build_inline_sandbox(
        title="w33-kmeans",
        questions=questions,
        rows=rows,
        classification="actual",
        ref="guard:w33-kmeans",
    )
    # Canonical 21 ISA tool registry invariant remains untouched
    assert len(sb.tool_registry()) == 21

    # 1. Without exogenous variables -> emits EXOGENOUS_VALIDATION_REQUIRED + clean Chinese profile names
    r_no_exo = sb.run_kmeans_clustering(["D_trust", "D_value", "D_freq"], k_range=(2, 5), seed=42).data
    _assert_clean_academic_prose(r_no_exo["summary"])
    assert r_no_exo["chosen_k"] == 3
    assert r_no_exo["silhouette"] > 0.50
    assert "ZSCORE_STANDARDIZED" in r_no_exo["diagnostics"]
    assert "EXOGENOUS_VALIDATION_REQUIRED" in r_no_exo["diagnostics"]
    assert r_no_exo["exogenous_validation_prompt"] != ""
    for prof in r_no_exo["cluster_profiles"]:
        _assert_clean_academic_prose(prof["name"])
        assert not re.search(r"cluster|聚类类别|类别_\d", prof["name"], re.IGNORECASE)

    # 2. Circular validation attempt (passing clustering input D_trust as exogenous) is caught & rejected
    r_circ = sb.run_kmeans_clustering(
        ["D_trust", "D_value", "D_freq"],
        k=3,
        exogenous_vars=["D_trust"],
        group_labels=["Cluster_0", "Cluster_1", "聚类类别_3"],
        seed=42,
    ).data
    assert "CIRCULAR_CLUSTER_VALIDATION:D_trust" in r_circ["diagnostics"]
    assert "RAW_CLUSTER_TOKEN_SANITIZED" in r_circ["diagnostics"]
    assert "EXOGENOUS_VALIDATION_REQUIRED" in r_circ["diagnostics"]
    assert "Cluster_0" not in json.dumps(r_circ, ensure_ascii=False)
    assert "聚类类别_3" not in json.dumps(r_circ, ensure_ascii=False)

    # 3. Genuine non-clustering exogenous variables (numeric + categorical) -> EXOGENOUS_CROSS_VALIDATED
    r_exo = sb.run_kmeans_clustering(
        ["D_trust", "D_value", "D_freq"],
        k=3,
        exogenous_vars=["EXO_wtp", "EXO_region"],
        seed=42,
    ).data
    _assert_clean_academic_prose(r_exo["summary"])
    assert "EXOGENOUS_CROSS_VALIDATED" in r_exo["diagnostics"]
    assert "EXOGENOUS_VALIDATION_REQUIRED" not in r_exo["diagnostics"]
    assert len(r_exo["exogenous_validation"]) == 2
    assert {item["method"] for item in r_exo["exogenous_validation"]} == {"anova", "chi_square"}
    assert r_exo["exogenous_validation"][0]["p"] < 0.001

    exported = sb.export_registered_results()
    assert any(item["method"] == "kmeans" for item in exported)

    # 4. Nominal or open-text variables are strictly barred from Euclidean K-Means
    with pytest.raises(ValueError, match="nominal_or_text_variable_invalid_for_kmeans"):
        sb.run_kmeans_clustering(["D_trust", "EXO_region"])
    with pytest.raises(ValueError, match="kmeans_requires_at_least_2_variables"):
        sb.run_kmeans_clustering(["D_trust"])


def test_wave33_autonomous_action_synthesis_4_element_closure_and_p_ge_005_isolation(tmp_path, monkeypatch) -> None:
    rng = random.Random(20261129)
    questions = [
        {"id": "q_pos", "variable": "X_service_speed", "text": "助餐配送准点响应度", "type": "likert", "min": 1, "max": 5},
        {"id": "q_neg", "variable": "X_fee_burden", "text": "自付费用负担感", "type": "likert", "min": 1, "max": 5},
        {"id": "q_ns1", "variable": "X_weather_noise", "text": "当日天气随机波动感", "type": "number", "min": 1, "max": 5},
        {"id": "q_ns2", "variable": "X_poster_color", "text": "宣传海报配色偏好分", "type": "number", "min": 1, "max": 5},
        {"id": "q_y", "variable": "Y_adopt_score", "text": "持续订餐采纳意愿", "type": "number", "min": 1, "max": 5},
        {
            "id": "q_bin",
            "variable": "Y_renew_flag",
            "text": "季度续订转化结果",
            "type": "single",
            "choices": [{"code": "0", "label": "未续订"}, {"code": "1", "label": "已续订"}],
        },
    ]
    # Construct orthogonal zero-slope noise columns to guarantee p >= 0.30 alongside p < 0.0001 true drivers
    rows: list[dict[str, Any]] = []
    for idx in range(120):
        speed = 1.0 + (idx % 5) * 1.0 + rng.gauss(0.0, 0.18)
        burden = 1.0 + ((idx // 5) % 5) * 1.0 + rng.gauss(0.0, 0.18)
        noise_weather = 3.0 + (0.6 if idx % 2 == 0 else -0.6) * (1.0 if (idx // 2) % 2 == 0 else -1.0)
        noise_poster = 3.0 + (0.5 if (idx % 3 == 0) else (-0.25 if idx % 3 == 1 else -0.25))
        y_score = 2.4 + 0.62 * speed - 0.44 * burden + rng.gauss(0.0, 0.22)
        renew = "1" if (0.85 * speed - 0.55 * burden + rng.gauss(0.0, 0.35)) > 1.15 else "0"
        rows.append({
            "answers": {
                "q_pos": round(speed, 3),
                "q_neg": round(burden, 3),
                "q_ns1": round(noise_weather, 3),
                "q_ns2": round(noise_poster, 3),
                "q_y": round(y_score, 3),
                "q_bin": renew,
            },
            "visibility": {q["id"]: True for q in questions},
        })

    sb = build_inline_sandbox(
        title="w33-actions",
        questions=questions,
        rows=rows,
        classification="actual",
        ref="guard:w33-actions",
    )
    sb.fit_linear_regression(
        "Y_adopt_score",
        ["X_service_speed", "X_fee_burden", "X_weather_noise", "X_poster_color"],
    )
    sb.fit_logistic_regression(
        "Y_renew_flag",
        ["X_service_speed", "X_fee_burden", "X_weather_noise", "X_poster_color"],
        positive_code="1",
        l2_penalty=0.5,
    )

    pack = synthesize_national_award_recommendations(
        sb,
        geography="浙江省安吉县",
        goal="县域长者社区助餐服务采纳与季度续订转化研究",
        is_small_sample_null=False,
    )
    recs = pack["actionable_recommendations"]
    isolated = pack["isolated_nonsignificant_predictors"]
    assert len(recs) >= 2
    isolated_vars = {item["variable"] for item in isolated}
    assert {"X_weather_noise", "X_poster_color"}.issubset(isolated_vars)
    for iso_item in isolated:
        assert iso_item["p_value"] >= 0.05
        assert iso_item["decision"] == "isolated_no_action_lever"
        _assert_clean_academic_prose(iso_item["isolation_reason"])

    banned_cliches = ("赋能", "抓手", "闭环", "全方位", "多措并举", "组合拳")
    for rec in recs:
        assert rec["p_value"] < 0.05
        assert rec["target_variable"] in {"X_service_speed", "X_fee_burden"}
        assert rec["target_variable"] not in {"X_weather_noise", "X_poster_color"}
        assert "X_weather_noise" not in rec["full_statement"]
        assert "当日天气随机波动感" not in rec["full_statement"]
        assert "X_poster_color" not in rec["full_statement"]
        assert "宣传海报配色偏好分" not in rec["full_statement"]
        # 4-element closure verification
        assert rec["snapshot_id"].startswith("snap_")
        assert rec["snapshot_id"] in rec["empirical_anchor"]
        assert any(unit in rec["target_entity"] for unit in ("科", "中心", "专班", "组"))
        assert "基线" in rec["kpi_target"] and "%" not in rec["kpi_target"]
        assert rec["status"] == "proposed"
        assert "ROI" in rec["roi_constraint"]
        assert "止损熔断阈值" in rec["stoploss_threshold"]
        for cliche in banned_cliches:
            assert cliche not in rec["full_statement"]
        _assert_clean_academic_prose(rec["full_statement"])

    # Small-sample / all-null guardrail returns strictly empty recommendations
    null_pack = synthesize_national_award_recommendations(
        sb,
        geography="浙江省安吉县",
        goal="小样本探索基线",
        is_small_sample_null=True,
    )
    assert null_pack["actionable_recommendations"] == []
    _assert_clean_academic_prose(null_pack["guardrail_notice"])

    # End-to-end autonomous run attaches 4-element recommendations + verified policy_lever node
    monkeypatch.setenv("EVIXLOCAL_AUTHORED_SLEEP", "0")
    title, trap_qs, trap_rows = build_planted_trap_benchmark()
    trap_sb = build_inline_sandbox(title=title, questions=trap_qs, rows=trap_rows, classification="simulated")
    run_view = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w33-guard",
            goal="县域老年智慧助餐及守护采纳分化研究",
            geography="县域",
            dataset_mode="planted_trap_benchmark",
            lease_mode="pi_autonomous",
            max_tool_calls=28,
            sandbox=trap_sb,
            dataset_title=title,
            provider=AuthoredProvider(tmp_path),
        )
    )
    assert run_view["epistemicGraph"]["completeness"]["passed"] is True
    assert any(
        n["id"] == "policy-lever-pack" and n["kind"] == "policy_lever" and n["status"] == "proposed"
        for n in run_view["epistemicGraph"]["nodes"]
    )
    e2e_recs = run_view["deliverable"]["actionable_recommendations"]
    assert len(e2e_recs) >= 1
    for rec in e2e_recs:
        assert rec["p_value"] < 0.05
        assert "止损熔断阈值" in rec["quantified_kpi_and_stoploss"]
        _assert_clean_academic_prose(rec["full_statement"])


# ==============================================================================
# Wave 34 (Phase 53 · Section 101): Grand-Finals Post-Stratification, Bootstrap
# Mediation Decomposition & Multi-Model Stratified CV PK Benchmark
# ==============================================================================

_CAUSAL_OVERREACH_RE = re.compile(r"导致|直接驱动|决定")


def _assert_grand_finals_non_causal_prose(text: str) -> None:
    _assert_clean_academic_prose(text)
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach word in: {text!r}"
    assert "**" not in text, f"Raw markdown asterisks leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"


@pytest.mark.parametrize(
    ("case_id", "weights", "cap", "expected_error"),
    [
        ("uniform_unit_weights", [1.0, 1.0, 1.0, 1.0, 1.0], 2.5, ""),
        ("closed_form_1_1_2_4", [1.0, 1.0, 2.0, 4.0], 3.0, ""),
        ("scale_invariant_10_10_20_40", [10.0, 10.0, 20.0, 40.0], 30.0, ""),
        ("skewed_outlier_trim_lowers_deff", [1.0, 1.0, 1.0, 1.0, 1.0, 15.0], 4.5, ""),
        ("cascading_multi_iteration_trim", [1.0, 1.0, 1.0, 4.0, 9.0], 4.1, ""),
        ("zero_weight_rejected", [1.0, 0.0, 2.0], 2.0, "weights_must_be_positive"),
        ("nan_weight_rejected", [1.0, float("nan"), 2.0], 2.0, "weights_must_be_positive"),
        ("cap_below_mean_rejected", [1.0, 2.0, 3.0], 1.5, "weight_cap_too_low_for_total_preservation"),
    ],
)
def test_wave34_kish_and_weight_trimming_exact_mathematical_parity(
    case_id: str,
    weights: list[float],
    cap: float,
    expected_error: str,
) -> None:
    if expected_error:
        if expected_error == "weights_must_be_positive":
            with pytest.raises(ValueError, match="weights_must_be_positive"):
                compute_kish_summary(weights)
        else:
            with pytest.raises(ValueError, match=expected_error):
                trim_post_stratification_weights(weights, cap)
        return

    k_before = compute_kish_summary(weights)
    assert k_before["n"] == len(weights)
    assert k_before["deff_w"] == pytest.approx(1.0 + k_before["cv"] ** 2, abs=1e-3)
    assert k_before["n_eff"] == pytest.approx(len(weights) / k_before["deff_w"], abs=1e-2)

    if case_id in ("closed_form_1_1_2_4", "scale_invariant_10_10_20_40"):
        assert k_before["n_eff"] == pytest.approx(64.0 / 22.0, abs=1e-3)
        assert k_before["deff_w"] == pytest.approx(1.375, abs=1e-4)

    trimmed = trim_post_stratification_weights(weights, cap)
    assert sum(trimmed["weights"]) == pytest.approx(sum(weights), abs=1e-6)
    assert max(trimmed["weights"]) <= cap + 1e-8
    k_after = compute_kish_summary(trimmed["weights"])
    assert k_after["deff_w"] <= k_before["deff_w"] + 1e-9
    assert k_after["n_eff"] >= k_before["n_eff"] - 1e-9
    if case_id == "cascading_multi_iteration_trim":
        assert trimmed["iterations"] >= 2
        assert trimmed["trimmed"] >= 1


@pytest.mark.parametrize(
    ("case_id", "sample_counts", "yearbook_targets", "weight_cap", "expect_high_dev", "expect_err"),
    [
        ("balanced_within_15pct", {"youth": 36, "middle": 38, "senior": 26}, {"youth": 32.0, "middle": 40.0, "senior": 28.0}, 3.5, False, ""),
        ("exact_15pct_boundary", {"youth": 65, "senior": 35}, {"youth": 50.0, "senior": 50.0}, 3.5, True, ""),
        ("severe_youth_oversample_trimmed", {"youth": 80, "middle": 15, "senior": 5}, {"youth": 30.0, "middle": 40.0, "senior": 30.0}, 3.5, True, ""),
        ("uncapped_exact_margin_recovery", {"youth": 60, "middle": 25, "senior": 15}, {"youth": 35.0, "middle": 40.0, "senior": 25.0}, None, True, ""),
        ("error_open_text_strata", {"youth": 20, "senior": 20}, {"youth": 50.0, "senior": 50.0}, 3.5, False, "post_stratification_cannot_use_open_text"),
        ("error_missing_target_key", {"youth": 20, "middle": 20, "senior": 20}, {"youth": 50.0, "senior": 50.0}, 3.5, False, "missing_yearbook_target_for_category"),
        ("error_empty_sample_cell", {"youth": 25, "middle": 25}, {"youth": 30.0, "middle": 40.0, "senior": 30.0}, 3.5, False, "empty_sample_cell_for_post_stratification"),
        ("error_too_few_rows", {"youth": 4, "senior": 4}, {"youth": 50.0, "senior": 50.0}, 3.5, False, "insufficient_rows_for_post_stratification"),
    ],
)
def test_wave34_post_stratification_audit_yearbook_deviation_and_kish_deff(
    case_id: str,
    sample_counts: dict[str, int],
    yearbook_targets: dict[str, float],
    weight_cap: float | None,
    expect_high_dev: bool,
    expect_err: str,
) -> None:
    is_text = case_id == "error_open_text_strata"
    questions = [
        {
            "id": "q_age",
            "variable": "AGE_TIER",
            "text": "受访年龄分层",
            "type": "text" if is_text else "single",
            "choices": [
                {"code": "youth", "label": "青年群体"},
                {"code": "middle", "label": "中年群体"},
                {"code": "senior", "label": "老年群体"},
            ],
        }
    ]
    rows: list[dict[str, Any]] = []
    for code, cnt in sample_counts.items():
        for _ in range(cnt):
            rows.append({"answers": {"q_age": code}, "visibility": {"q_age": True}})

    sb = build_inline_sandbox(
        title=f"w34-poststrat-{case_id}",
        questions=questions,
        rows=rows,
        classification="actual",
    )
    if expect_err:
        with pytest.raises(ValueError, match=expect_err):
            sb.run_post_stratification_audit("AGE_TIER", yearbook_targets, weight_cap=weight_cap)
        return

    res = sb.run_post_stratification_audit(
        "AGE_TIER",
        yearbook_targets,
        weight_cap=weight_cap,
        yearbook_source="中国统计年鉴县域人口构成",
    ).data
    _assert_grand_finals_non_causal_prose(res["summary"])
    assert res["n_eff"] <= res["n_effective"] + 1e-6
    assert res["deff_w"] >= 1.0 - 1e-6
    assert "weight:post_stratified" in sb.derived_variables

    if expect_high_dev:
        assert "SAMPLE_YEARBOOK_DEVIATION_HIGH" in res["diagnostics"]
        assert res["max_abs_deviation_pct"] >= 15.0
    else:
        assert "YEARBOOK_REPRESENTATIVENESS_BALANCED" in res["diagnostics"]
        assert "SAMPLE_YEARBOOK_DEVIATION_HIGH" not in res["diagnostics"]

    if case_id == "severe_youth_oversample_trimmed":
        assert "EXTREME_WEIGHTS_TRIMMED" in res["diagnostics"]
        assert res["trimmed_count"] == 5
        assert res["weight_max"] <= 3.5 + 1e-6
        assert res["kish_after_trim"]["n_eff"] > res["kish_before_trim"]["n_eff"]
    elif case_id == "uncapped_exact_margin_recovery":
        assert res["trimmed_count"] == 0
        for row_info in res["strata_breakdown"]:
            assert row_info["after_pct"] == pytest.approx(row_info["yearbook_pct"], abs=0.02)


@pytest.mark.parametrize(
    ("scenario", "expected_diag", "expected_err"),
    [
        ("full_mediation", "BOOTSTRAP_MEDIATION:FULL", ""),
        ("partial_complementary", "BOOTSTRAP_MEDIATION:PARTIAL", ""),
        ("competitive_suppressor", "BOOTSTRAP_MEDIATION:SUPPRESSOR", ""),
        ("null_indirect", "BOOTSTRAP_MEDIATION:NONE", ""),
        ("covariate_5000_draws_reproducible", "BOOTSTRAP_MEDIATION:PARTIAL", ""),
        ("err_duplicate_vars", "", "mediation_requires_distinct_predictor_mediator_outcome"),
        ("err_invalid_ci", "", "invalid_ci_level"),
        ("err_small_n", "", "insufficient_rows_for_bootstrap_mediation"),
    ],
)
def test_wave34_bootstrap_mediation_decomposition_reproducibility_and_suppressor(
    scenario: str,
    expected_diag: str,
    expected_err: str,
) -> None:
    rng = random.Random(20261130)
    n_rows = 12 if scenario == "err_small_n" else 140
    questions = [
        {"id": "qx", "variable": "X_serv", "text": "触点响应体验", "type": "number"},
        {"id": "qm", "variable": "M_trust", "text": "机构制度信任", "type": "number"},
        {"id": "qy", "variable": "Y_will", "text": "持续参与意愿", "type": "number"},
        {"id": "qc1", "variable": "C_age", "text": "受访年龄控制项", "type": "number"},
        {"id": "qc2", "variable": "C_inc", "text": "月均收入控制项", "type": "number"},
    ]
    rows: list[dict[str, Any]] = []
    for i in range(n_rows):
        c1 = (i % 7) * 0.4 + rng.gauss(0.0, 0.2)
        c2 = ((i // 7) % 5) * 0.5 + rng.gauss(0.0, 0.2)
        x = (i % 10) * 0.45 + 0.2 * c1 + rng.gauss(0.0, 0.25)
        if scenario == "full_mediation":
            m = 0.85 * x + rng.gauss(0.0, 0.22)
            y = 0.90 * m + rng.gauss(0.0, 0.22)
        elif scenario in ("partial_complementary", "covariate_5000_draws_reproducible"):
            m = 0.72 * x + 0.18 * c1 + rng.gauss(0.0, 0.25)
            y = 0.48 * x + 0.65 * m + 0.15 * c2 + rng.gauss(0.0, 0.25)
        elif scenario == "competitive_suppressor":
            # Positive a (x -> m > 0), negative b (m -> y < 0), strong positive direct c' > 0 => ab * c' < 0
            m = 0.80 * x + rng.gauss(0.0, 0.22)
            y = 1.05 * x - 0.75 * m + rng.gauss(0.0, 0.22)
        else:
            m = rng.gauss(3.0, 0.8)
            y = 0.65 * x + rng.gauss(0.0, 0.35)
        rows.append({
            "answers": {
                "qx": round(x, 4),
                "qm": round(m, 4),
                "qy": round(y, 4),
                "qc1": round(c1, 4),
                "qc2": round(c2, 4),
            },
            "visibility": {q["id"]: True for q in questions},
        })

    sb = build_inline_sandbox(title=f"w34-med-{scenario}", questions=questions, rows=rows, classification="actual")
    if expected_err:
        with pytest.raises(ValueError, match=expected_err):
            if scenario == "err_duplicate_vars":
                sb.run_bootstrap_mediation_analysis("X_serv", "X_serv", "Y_will")
            elif scenario == "err_invalid_ci":
                sb.run_bootstrap_mediation_analysis("X_serv", "M_trust", "Y_will", ci_level=1.05)
            else:
                sb.run_bootstrap_mediation_analysis("X_serv", "M_trust", "Y_will")
        return

    boots = 5000 if scenario == "covariate_5000_draws_reproducible" else 800
    covs = ["C_age", "C_inc"] if scenario == "covariate_5000_draws_reproducible" else None
    r1 = sb.run_bootstrap_mediation_analysis(
        "X_serv",
        "M_trust",
        "Y_will",
        covariates=covs,
        bootstrap_samples=boots,
        seed=2026,
    ).data
    _assert_grand_finals_non_causal_prose(r1["summary"])
    assert expected_diag in r1["diagnostics"]
    assert len(r1["table"]["rows"]) == 5
    paths = r1["paths"]
    # Algebraic identity c = c' + a*b holds on linear OLS decomposition
    assert paths["c_total"]["estimate"] == pytest.approx(
        paths["c_direct"]["estimate"] + paths["ab_indirect"]["estimate"],
        abs=2e-3,
    )
    if scenario == "competitive_suppressor":
        assert r1["mediation_kind"] == "suppressor"
        assert r1["suppressor_ratio_pct"] is not None and r1["suppressor_ratio_pct"] > 10.0
        assert r1["proportion_mediated_pct"] is None
    elif scenario == "covariate_5000_draws_reproducible":
        r2 = sb.run_bootstrap_mediation_analysis(
            "X_serv",
            "M_trust",
            "Y_will",
            covariates=covs,
            bootstrap_samples=boots,
            seed=2026,
        ).data
        assert r1["result_hash"] == r2["result_hash"]
        assert r1["paths"]["ab_indirect"] == r2["paths"]["ab_indirect"]


@pytest.mark.parametrize(
    ("dgp_mode", "expected_diag", "expected_err"),
    [
        ("linear_additive_logit_competitive", "PARSIMONIOUS_LOGIT_COMPETITIVE", ""),
        ("xor_nonlinear_interaction_trees_win", "NONLINEAR_GAIN_OVER_LOGIT", ""),
        ("near_deterministic_leakage_flag", "OVERFITTING_OR_LEAKAGE_AUDIT_RECOMMENDED", ""),
        ("seed_reproducibility_check", "MULTIMODEL_STRATIFIED_CV_COMPLETED", ""),
        ("err_empty_predictors", "", "predictors_required"),
        ("err_insufficient_rows", "", "insufficient_rows_for_multimodel_pk"),
        ("err_rare_positive_class", "", "insufficient_class_counts_for_stratified_cv"),
        ("err_open_text_predictor", "", "open_text_withheld_by_privacy_guard"),
    ],
)
def test_wave34_multimodel_pk_benchmark_stratified_cv_and_nonlinear_gain(
    dgp_mode: str,
    expected_diag: str,
    expected_err: str,
) -> None:
    rng = random.Random(20261201)
    n_rows = 16 if dgp_mode == "err_insufficient_rows" else 150
    questions = [
        {"id": "qx1", "variable": "F_ease", "text": "界面易用评分", "type": "number"},
        {"id": "qx2", "variable": "F_sub", "text": "补贴感知评分", "type": "number"},
        {"id": "qx3", "variable": "F_peer", "text": "邻里示范评分", "type": "number"},
        {"id": "qtxt", "variable": "F_open", "text": "开放文本回答", "type": "text"},
        {
            "id": "qy",
            "variable": "Y_adopt_bin",
            "text": "采纳二元结果",
            "type": "single",
            "choices": [{"code": "0", "label": "未采纳"}, {"code": "1", "label": "已采纳"}],
        },
    ]
    rows: list[dict[str, Any]] = []
    for i in range(n_rows):
        x1 = rng.uniform(-2.0, 2.0)
        x2 = rng.uniform(-2.0, 2.0)
        x3 = rng.uniform(-2.0, 2.0)
        if dgp_mode == "xor_nonlinear_interaction_trees_win":
            # Symmetric XOR interaction: linear marginals have 0 slope, tree splits capture quadrants cleanly
            y_val = "1" if (x1 * x2 > 0.0) else "0"
        elif dgp_mode == "near_deterministic_leakage_flag":
            y_val = "1" if x1 > 0.0 else "0"
        elif dgp_mode == "err_rare_positive_class":
            y_val = "1" if i < 2 else "0"
        else:
            logit = 1.15 * x1 + 0.85 * x2 - 0.55 * x3 + rng.gauss(0.0, 1.1)
            y_val = "1" if logit > 0.0 else "0"
        rows.append({
            "answers": {
                "qx1": round(x1, 4),
                "qx2": round(x2, 4),
                "qx3": round(x3, 4),
                "qtxt": PII_CANARY,
                "qy": y_val,
            },
            "visibility": {q["id"]: True for q in questions},
        })

    sb = build_inline_sandbox(title=f"w34-pk-{dgp_mode}", questions=questions, rows=rows, classification="actual")
    if expected_err:
        with pytest.raises(ValueError, match=expected_err):
            if dgp_mode == "err_empty_predictors":
                sb.run_multimodel_pk_benchmark("Y_adopt_bin", [])
            elif dgp_mode == "err_open_text_predictor":
                sb.run_multimodel_pk_benchmark("Y_adopt_bin", ["F_ease", "F_open"])
            else:
                sb.run_multimodel_pk_benchmark("Y_adopt_bin", ["F_ease", "F_sub", "F_peer"], positive_code="1", cv_folds=5)
        return

    res = sb.run_multimodel_pk_benchmark(
        "Y_adopt_bin",
        ["F_ease", "F_sub", "F_peer"],
        positive_code="1",
        cv_folds=5,
        n_estimators=24,
        seed=88,
    ).data
    _assert_grand_finals_non_causal_prose(res["summary"])
    _assert_grand_finals_non_causal_prose(res["non_causal_interpretation"])
    assert expected_diag in res["diagnostics"]
    assert len(res["models"]) == 3
    total_imp = sum(float(item["importance_share_pct"]) for item in res["feature_contributions"])
    assert total_imp == pytest.approx(100.0, abs=0.2)

    for m in res["models"]:
        assert 0.0 <= m["auc_mean"] <= 1.0
        assert 0.0 <= m["macro_f1_mean"] <= 1.0
        assert 0.0 <= m["accuracy_mean"] <= 1.0
        assert 0.0 <= m["brier_mean"] <= 1.0
        assert m["roc_curve"][0] == {"fpr": 0.0, "tpr": 0.0}
        assert m["roc_curve"][-1] == {"fpr": 1.0, "tpr": 1.0}

    if dgp_mode == "xor_nonlinear_interaction_trees_win":
        assert res["baseline_vs_best_tree_auc_gap"] >= 0.20
        assert res["winner_model_id"] in {"random_forest", "gradient_boosting"}
    elif dgp_mode == "seed_reproducibility_check":
        res2 = sb.run_multimodel_pk_benchmark(
            "Y_adopt_bin",
            ["F_ease", "F_sub", "F_peer"],
            positive_code="1",
            cv_folds=5,
            n_estimators=24,
            seed=88,
        ).data
        assert res["result_hash"] == res2["result_hash"]


@pytest.mark.parametrize(
    ("alert_code", "expect_milestone"),
    [
        ("SAMPLE_YEARBOOK_DEVIATION_HIGH", True),
        ("BOOTSTRAP_MEDIATION:SUPPRESSOR", True),
        ("OVERFITTING_OR_LEAKAGE_AUDIT_RECOMMENDED", True),
        ("SUBGROUP_SIGN_REVERSAL:living_mode", True),
        ("HIGH_VIF_COLLINEARITY:ui_fluency", True),
        ("YEARBOOK_REPRESENTATIVENESS_BALANCED", False),
        ("PARSIMONIOUS_LOGIT_COMPETITIVE", False),
    ],
)
def test_wave34_milestone_alert_routing_and_non_causal_action_text(
    alert_code: str,
    expect_milestone: bool,
) -> None:
    assert _is_milestone_diagnostic(alert_code) is expect_milestone
    advice = _propose_milestone_action([alert_code] if expect_milestone else [])
    _assert_grand_finals_non_causal_prose(advice)


def test_wave34_grand_finals_empirical_suite_and_autonomous_core_integration() -> None:
    title, qs, rows = build_planted_trap_benchmark()
    sb = build_inline_sandbox(title=title, questions=qs, rows=rows, classification="simulated")
    sb.apply_cleaning_pipeline()
    sb.purify_scale_reliability("service_perception", ["trust_1", "trust_2", "trust_3", "Q_trap"], drop_negative_or_low_citc=True)

    suite_out = run_grand_finals_empirical_suite(
        sb,
        strata_var="region_tier",
        yearbook_targets={"county_center": 52.0, "township": 48.0},
        predictor="tech_ease",
        mediator="construct:service_perception",
        outcome="adopt_intention",
        binary_outcome="renew_tier",
        predictors=["construct:service_perception", "tech_ease", "subsidy_support"],
        positive_code="1",
        bootstrap_samples=600,
        cv_folds=5,
        seed=42,
    )
    assert len(suite_out["executed_snapshots"]) == 3
    exhibits = suite_out["exhibits"]
    assert exhibits["post_stratification"] is not None
    assert "SAMPLE_YEARBOOK_DEVIATION_HIGH" in exhibits["post_stratification"]["diagnostics"]
    assert exhibits["bootstrap_mediation"] is not None
    assert exhibits["multimodel_pk"] is not None
    _assert_grand_finals_non_causal_prose(exhibits["post_stratification"]["summary"])
    _assert_grand_finals_non_causal_prose(exhibits["bootstrap_mediation"]["summary"])
    _assert_grand_finals_non_causal_prose(exhibits["multimodel_pk"]["summary"])

    reg_methods = {item["method"] for item in sb.export_registered_results()}
    assert {"weighting", "mediation-bootstrap", "model-pk"}.issubset(reg_methods)

    # Verify execute_autonomous_research_core can invoke all 3 Wave 34 operators cleanly inside Phase 2 ReAct
    class _GrandFinalsMockProvider:
        def __init__(self) -> None:
            self._p2_step = 0
            self._p3_step = 0

        async def workflow_step(self, _cfg, _key, messages, _limit):
            sys_txt = str(messages[0].get("content") or "")
            if "Adversarial Reviewer" in sys_txt:
                self._p3_step += 1
                if self._p3_step == 1:
                    ctx_raw = str(messages[1]["content"]).split("<reviewer-context>\n", 1)[1].split("\n</reviewer-context>", 1)[0]
                    snaps = json.loads(ctx_raw)["snapshots"]
                    return json.dumps({
                        "thought": "核验全部统计快照哈希一致性。",
                        "tool_calls": [{"name": "verify_evidence_hashes", "args": {"snapshot_ids": snaps}}],
                    }, ensure_ascii=False)
                return json.dumps({
                    "final": {
                        "summary": "全部统计快照数字指纹核验通过，加权与交叉验证口径一致。",
                        "deliverable": {
                            "decision": "approve",
                            "findings": [],
                            "consistency_checks": [{"check": "hash", "result": "pass", "details": "一致"}],
                            "ethics_and_privacy": ["全程零读取受访者原始文本。"],
                        },
                    }
                }, ensure_ascii=False)

            self._p2_step += 1
            if self._p2_step == 1:
                return json.dumps({
                    "thought": "先执行清洗与统计年鉴事后分层代表性核验。",
                    "tool_calls": [
                        {"name": "apply_cleaning_pipeline", "args": {}},
                        {
                            "name": "run_post_stratification_audit",
                            "args": {
                                "strata_var": "region_tier",
                                "yearbook_targets": {"county_center": 52.0, "township": 48.0},
                            },
                        },
                    ],
                }, ensure_ascii=False)
            if self._p2_step == 2:
                return json.dumps({
                    "thought": "执行量表净化、Bootstrap 中介分解与多模型分层交叉验证对比。",
                    "tool_calls": [
                        {
                            "name": "purify_scale_reliability",
                            "args": {
                                "construct_name": "service_perception",
                                "variables": ["trust_1", "trust_2", "trust_3", "Q_trap"],
                                "drop_negative_or_low_citc": True,
                            },
                        },
                        {
                            "name": "run_bootstrap_mediation_analysis",
                            "args": {
                                "predictor": "tech_ease",
                                "mediator": "construct:service_perception",
                                "outcome": "adopt_intention",
                                "bootstrap_samples": 400,
                                "seed": 42,
                            },
                        },
                        {
                            "name": "run_multimodel_pk_benchmark",
                            "args": {
                                "outcome": "renew_tier",
                                "predictors": ["construct:service_perception", "tech_ease", "subsidy_support"],
                                "positive_code": "1",
                                "cv_folds": 5,
                                "seed": 42,
                            },
                        },
                        {
                            "name": "scan_subgroup_heterogeneity",
                            "args": {
                                "outcome": "adopt_intention",
                                "predictor": "construct:service_perception",
                                "moderators": ["living_mode"],
                            },
                        },
                    ],
                }, ensure_ascii=False)
            return json.dumps({
                "final": {
                    "summary": "已完成事后分层加权校准、Bootstrap 中介路径分解、多模型交叉验证对比与子群分化检验。"
                }
            }, ensure_ascii=False)

    sb_loop = build_inline_sandbox(title=title, questions=qs, rows=rows, classification="simulated")
    view = asyncio.run(
        execute_autonomous_research_core(
            project_id="proj-w34-gf",
            goal="县域老年智慧助餐采纳机制与代表性加权研究",
            geography="县域",
            dataset_mode="planted_trap_benchmark",
            lease_mode="pi_autonomous",
            max_tool_calls=24,
            sandbox=sb_loop,
            dataset_title=title,
            provider=_GrandFinalsMockProvider(),
        )
    )
    assert view["status"] == "completed"
    assert view["epistemicGraph"]["completeness"]["passed"] is True
    gf_ex = view["deliverable"]["grand_finals_exhibits"]
    assert gf_ex["post_stratification"]["deff_w"] > 1.0
    assert gf_ex["bootstrap_mediation"]["bootstrap_samples"] == 400
    assert len(gf_ex["multimodel_pk"]["models"]) == 3
    assert any("统计年鉴基准偏离达 15%" in step["pivotTaken"] for step in view["reasoningTrace"])


# ==============================================================================
# Wave 36 (Phase 55 · Section 103): Autonomous Orchestration & Snapshot Registration
# of the Four Grand-Finals Champion Specialty Models (kano-demand / fsqca-config /
# conjoint-wtp / psm-balance) — Expanding CI-BE-38 to 215 pytest cases (>= 205)
# ==============================================================================

_WAVE36_STRICT_CAUSAL_BAN_RE = re.compile(r"导致|直接驱动|决定|证明因果|彻底消除内生性|Q/A")


def _assert_wave36_specialty_prose(text: str) -> None:
    _assert_grand_finals_non_causal_prose(text)
    assert not _WAVE36_STRICT_CAUSAL_BAN_RE.search(text), f"Forbidden causal/Q-A phrase in: {text!r}"


def _build_wave36_unified_specialty_sandbox(
    *,
    high_kano_rq: bool = False,
    low_fsqca_pri: bool = False,
    positive_price_anomaly: bool = False,
    psm_null_effect: bool = False,
    psm_severe_imbalance: bool = False,
) -> StatisticalSandbox:
    rng = random.Random(20261210)
    questions: list[dict[str, Any]] = [
        {
            "id": "STRATA",
            "variable": "STRATA",
            "text": "城乡片区分层",
            "type": "single",
            "choices": [{"code": "urban", "label": "县城社区"}, {"code": "town", "label": "建制乡镇"}],
        },
        {"id": "K_POS", "variable": "K_POS", "text": "热链保温正向评价", "type": "likert", "min": 1, "max": 5, "minLabel": "很满意"},
        {"id": "K_NEG", "variable": "K_NEG", "text": "热链保温反向评价", "type": "likert", "min": 1, "max": 5, "minLabel": "很满意"},
        {"id": "FS_C1", "variable": "FS_C1", "text": "社区补贴充足度", "type": "number"},
        {"id": "FS_C2", "variable": "FS_C2", "text": "站点步行可达度", "type": "number"},
        {"id": "FS_C3", "variable": "FS_C3", "text": "亲属协同支持度", "type": "number"},
        {"id": "FS_Y", "variable": "FS_Y", "text": "高频持续参餐隶属度", "type": "number"},
        {
            "id": "CJ_SPEED",
            "variable": "CJ_SPEED",
            "text": "配送时效属性",
            "type": "single",
            "choices": [{"code": "std", "label": "常规配送"}, {"code": "fast", "label": "准点热链"}],
        },
        {
            "id": "CJ_MENU",
            "variable": "CJ_MENU",
            "text": "低糖菜单属性",
            "type": "single",
            "choices": [{"code": "base", "label": "标准餐"}, {"code": "custom", "label": "慢病定制餐"}],
        },
        {"id": "CJ_PRICE", "variable": "CJ_PRICE", "text": "单餐自付价格", "type": "number"},
        {"id": "CJ_SCORE", "variable": "CJ_SCORE", "text": "套餐偏好评分", "type": "number"},
        {"id": "PSM_T", "variable": "PSM_T", "text": "助餐券试点参与", "type": "number"},
        {"id": "PSM_COV1", "variable": "PSM_COV1", "text": "高龄独居指数", "type": "number"},
        {"id": "PSM_COV2", "variable": "PSM_COV2", "text": "日常起居自理分", "type": "number"},
        {"id": "PSM_Y", "variable": "PSM_Y", "text": "营养膳食改善分", "type": "number"},
        {
            "id": "BIN_RENEW",
            "variable": "BIN_RENEW",
            "text": "下季度续订意愿",
            "type": "single",
            "choices": [{"code": "0", "label": "不续订"}, {"code": "1", "label": "续订"}],
        },
        {"id": "OPEN_PII", "variable": "OPEN_PII", "text": "开放隐私备注", "type": "text"},
    ]

    rows: list[dict[str, Any]] = []
    n_total = 160
    for idx in range(n_total):
        strata = "urban" if idx < 112 else "town"  # 70% vs 30%
        # KANO pair
        if high_kano_rq and idx < 32:
            k_pos, k_neg = (1, 1) if idx % 2 == 0 else (5, 2)
        else:
            k_pos, k_neg = ((1, 3) if idx % 2 == 0 else (1, 5)) if idx < 128 else (2, 5)

        # fsQCA precalibrated [0..1] with exact 0.50 crossovers to verify 0.501 nudging
        if low_fsqca_pri:
            fc1 = 0.60 if idx % 2 == 0 else 0.40
            fc2 = 0.58 if idx % 3 == 0 else 0.42
            fc3 = 0.55
            fy = 0.51 if idx % 2 == 0 else 0.49
        else:
            high_cfg = idx < 80
            fc1 = 0.50 if idx == 0 else (0.92 if high_cfg else 0.14)
            fc2 = 0.89 if (high_cfg and idx % 2 == 0) else (0.18 if not high_cfg else 0.85)
            fc3 = 0.87 if (high_cfg and idx % 2 == 1) else 0.16
            fy = 0.91 if high_cfg else 0.12

        # Conjoint rating
        cj_sp = "fast" if idx % 2 == 1 else "std"
        cj_mn = "custom" if (idx // 2) % 2 == 1 else "base"
        cj_pr = float(10 + (idx % 4) * 5)
        slope_p = 0.12 if positive_price_anomaly else -0.15
        cj_sc = (
            5.0
            + (1.5 if cj_sp == "fast" else 0.0)
            + (0.9 if cj_mn == "custom" else 0.0)
            + slope_p * cj_pr
            + rng.gauss(0.0, 0.08)
        )

        # PSM observational block (~45 treated vs ~115 controls for rich 1:1 common support & |SMD| < 0.05)
        if psm_severe_imbalance:
            is_t = idx < 48
            cov1 = (1.35 if is_t else 0.0) + (idx % 6) * 0.25 + rng.gauss(0.0, 0.10)
            cov2 = (1.10 if is_t else 0.0) + ((idx // 3) % 5) * 0.25 + rng.gauss(0.0, 0.10)
        else:
            cov1 = rng.gauss(0.0, 0.85)
            cov2 = rng.gauss(0.0, 0.85)
            ps_prob = 1.0 / (1.0 + math.exp(-(-0.95 + 0.65 * cov1 + 0.55 * cov2)))
            is_t = rng.random() < ps_prob
        true_att = 0.0 if psm_null_effect else 1.15
        psm_y = 3.2 + true_att * (1.0 if is_t else 0.0) + 0.95 * cov1 + 0.75 * cov2 + rng.gauss(0.0, 0.22)
        bin_ren = "1" if (0.9 * cov1 + (1.1 if cj_sp == "fast" else -0.4) + rng.gauss(0.0, 0.6)) > 0.2 else "0"

        ans = {
            "STRATA": strata,
            "K_POS": k_pos,
            "K_NEG": k_neg,
            "FS_C1": round(fc1, 4),
            "FS_C2": round(fc2, 4),
            "FS_C3": round(fc3, 4),
            "FS_Y": round(fy, 4),
            "CJ_SPEED": cj_sp,
            "CJ_MENU": cj_mn,
            "CJ_PRICE": cj_pr,
            "CJ_SCORE": round(cj_sc, 4),
            "PSM_T": 1 if is_t else 0,
            "PSM_COV1": round(cov1, 4),
            "PSM_COV2": round(cov2, 4),
            "PSM_Y": round(psm_y, 4),
            "BIN_RENEW": bin_ren,
            "OPEN_PII": PII_CANARY,
        }
        rows.append({"answers": ans, "visibility": {q["id"]: True for q in questions}})

    return build_inline_sandbox(
        title="w36-unified-specialty-benchmark",
        questions=questions,
        rows=rows,
        classification="actual",
        ref="guard:w36-specialty",
    )


@pytest.mark.parametrize(
    ("diag_code", "expected_milestone", "expected_keyword"),
    [
        ("KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE", True, "KANO"),
        ("FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED", True, "PRI"),
        ("CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY", True, "联合分析"),
        ("CONJOINT_MISSING_OPTOUT_BASELINE", True, "退出基线"),
        ("PSM_RESIDUAL_IMBALANCE_SMD_GE_010", True, "SMD"),
        ("PSM_SEVERE_IMBALANCE_SMD_GT_020", True, "SMD"),
        ("KANO_DEMAND_MATRIX_VALID", False, "基础分布审计"),
        ("FSQCA_SUFFICIENT_CONFIGURATIONS_FOUND", False, "基础分布审计"),
        ("CONJOINT_UTILITY_WTP_VALID", False, "基础分布审计"),
        ("PSM_COVARIATE_BALANCE_ACHIEVED", False, "基础分布审计"),
    ],
)
def test_wave36_specialty_snapshot_method_map_and_milestone_alerts(
    diag_code: str,
    expected_milestone: bool,
    expected_keyword: str,
) -> None:
    assert SPECIALTY_SNAPSHOT_METHOD_MAP == {
        "run_kano_demand_analysis": "kano-demand",
        "run_fsqca_configuration_analysis": "fsqca-config",
        "run_conjoint_wtp_analysis": "conjoint-wtp",
        "run_psm_balance_analysis": "psm-balance",
    }
    assert _is_milestone_diagnostic(diag_code) is expected_milestone
    action_txt = _propose_milestone_action([diag_code] if expected_milestone else [])
    assert expected_keyword in action_txt
    _assert_wave36_specialty_prose(action_txt)


@pytest.mark.parametrize(
    ("variant", "expected_method_slug", "expected_diag"),
    [
        ("kano_clean", "kano-demand", "KANO_DEMAND_MATRIX_VALID"),
        ("kano_high_rq_warn", "kano-demand", "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE"),
        ("fsqca_equifinal_with_nec", "fsqca-config", "FSQCA_SUFFICIENT_CONFIGURATIONS_FOUND"),
        ("fsqca_low_pri_empty_solution", "fsqca-config", "FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED"),
        ("conjoint_ols_valid_wtp", "conjoint-wtp", "CONJOINT_UTILITY_WTP_VALID"),
        ("conjoint_positive_price_no_optout", "conjoint-wtp", "CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY"),
        ("psm_balanced_att", "psm-balance", "PSM_COVARIATE_BALANCE_ACHIEVED"),
        ("psm_residual_imbalance", "psm-balance", "PSM_RESIDUAL_IMBALANCE_SMD_GE_010"),
    ],
)
def test_wave36_export_registered_results_and_non_causal_interpretations(
    variant: str,
    expected_method_slug: str,
    expected_diag: str,
) -> None:
    sb = _build_wave36_unified_specialty_sandbox(
        high_kano_rq=(variant == "kano_high_rq_warn"),
        low_fsqca_pri=(variant == "fsqca_low_pri_empty_solution"),
        positive_price_anomaly=(variant == "conjoint_positive_price_no_optout"),
        psm_severe_imbalance=(variant == "psm_residual_imbalance"),
    )
    if variant.startswith("kano_"):
        sb.run_kano_demand_analysis(
            [{"feature": "热链保温配送", "functional_var": "K_POS", "dysfunctional_var": "K_NEG"}],
            coding="kano_1_like",
        )
        exhibit_key = "kano_demand"
        raw_isa_slug = "kano"
    elif variant.startswith("fsqca_"):
        sb.run_fsqca_configuration_analysis("FS_Y", ["FS_C1", "FS_C2", "FS_C3"], precalibrated=True)
        exhibit_key = "fsqca_config"
        raw_isa_slug = "fsqca"
    elif variant.startswith("conjoint_"):
        sb.run_conjoint_wtp_analysis(
            "CJ_SCORE",
            ["CJ_SPEED", "CJ_MENU"],
            "CJ_PRICE",
            has_optout=(variant != "conjoint_positive_price_no_optout"),
        )
        exhibit_key = "conjoint_wtp"
        raw_isa_slug = "conjoint"
    else:
        sb.run_psm_balance_analysis(
            "PSM_Y",
            "PSM_T",
            ["PSM_COV1", "PSM_COV2"],
            caliper_sd_mult=3.0 if variant == "psm_residual_imbalance" else 0.20,
        )
        exhibit_key = "psm_balance"
        raw_isa_slug = "psm"

    # Raw StatisticalSandbox.export_registered_results() preserves Wave 35 slugs (`kano`/`fsqca`/`conjoint`/`psm`)
    assert sb.export_registered_results()[0]["method"] == raw_isa_slug

    # Autonomous export_registered_results(sb) maps to Wave 36 slugs & attaches Chinese nonCausalInterpretation
    exported = export_registered_results(sb)
    assert len(exported) == 1
    snap_item = exported[0]
    assert snap_item["method"] == expected_method_slug
    assert expected_diag in snap_item["warnings"]
    assert isinstance(snap_item.get("nonCausalInterpretation"), str) and len(snap_item["nonCausalInterpretation"]) >= 20
    _assert_wave36_specialty_prose(snap_item["nonCausalInterpretation"])
    _assert_wave36_specialty_prose(snap_item["summary"])

    exhibits = summarize_grand_finals_exhibits(sb)
    ex_obj = exhibits[exhibit_key]
    assert ex_obj is not None
    assert ex_obj["method"] == expected_method_slug
    assert ex_obj["snapshot_id"] == snap_item["id"]
    assert expected_diag in ex_obj["diagnostics"]
    _assert_wave36_specialty_prose(ex_obj["non_causal_interpretation"])


@pytest.mark.parametrize(
    ("combo_name", "expected_methods"),
    [
        ("only_kano", {"kano-demand"}),
        ("only_fsqca", {"fsqca-config"}),
        ("only_conjoint", {"conjoint-wtp"}),
        ("only_psm", {"psm-balance"}),
        ("kano_and_conjoint_pair", {"kano-demand", "conjoint-wtp"}),
        ("fsqca_and_psm_pair", {"fsqca-config", "psm-balance"}),
        ("wave34_core_three", {"weighting", "mediation-bootstrap", "model-pk"}),
        (
            "all_seven_grand_finals_and_champion_models",
            {"weighting", "mediation-bootstrap", "model-pk", "kano-demand", "fsqca-config", "conjoint-wtp", "psm-balance"},
        ),
    ],
)
def test_wave36_run_grand_finals_empirical_suite_7_model_full_matrix(
    combo_name: str,
    expected_methods: set[str],
) -> None:
    sb = _build_wave36_unified_specialty_sandbox()
    kwargs: dict[str, Any] = {"seed": 42, "bootstrap_samples": 300, "cv_folds": 4}
    if "weighting" in expected_methods:
        kwargs["strata_var"] = "STRATA"
        kwargs["yearbook_targets"] = {"urban": 50.0, "town": 50.0}
    if "mediation-bootstrap" in expected_methods:
        kwargs.update({"predictor": "PSM_COV1", "mediator": "PSM_COV2", "outcome": "PSM_Y"})
    if "model-pk" in expected_methods:
        kwargs.update({"binary_outcome": "BIN_RENEW", "predictors": ["PSM_COV1", "PSM_COV2", "CJ_PRICE"], "positive_code": "1"})
    if "kano-demand" in expected_methods:
        kwargs["kano_pairs"] = [{"feature": "热链保温配送", "functional_var": "K_POS", "dysfunctional_var": "K_NEG"}]
        kwargs["kano_coding"] = "kano_1_like"
    if "fsqca-config" in expected_methods:
        kwargs["fsqca_outcome"] = "FS_Y"
        kwargs["fsqca_conditions"] = ["FS_C1", "FS_C2", "FS_C3"]
        kwargs["fsqca_precalibrated"] = True
    if "conjoint-wtp" in expected_methods:
        kwargs["conjoint_outcome"] = "CJ_SCORE"
        kwargs["conjoint_attributes"] = ["CJ_SPEED", "CJ_MENU"]
        kwargs["conjoint_price_var"] = "CJ_PRICE"
    if "psm-balance" in expected_methods:
        kwargs["psm_outcome"] = "PSM_Y"
        kwargs["psm_treatment"] = "PSM_T"
        kwargs["psm_covariates"] = ["PSM_COV1", "PSM_COV2"]

    suite_res = run_grand_finals_empirical_suite(sb, **kwargs)
    assert len(suite_res["executed_snapshots"]) == len(expected_methods)
    reg_methods = {item["method"] for item in suite_res["registered_results"]}
    assert reg_methods == expected_methods
    assert PII_CANARY not in json.dumps(suite_res, ensure_ascii=False)

    if combo_name == "all_seven_grand_finals_and_champion_models":
        ex = suite_res["exhibits"]
        for key in (
            "post_stratification",
            "bootstrap_mediation",
            "multimodel_pk",
            "kano_demand",
            "fsqca_config",
            "conjoint_wtp",
            "psm_balance",
        ):
            assert ex[key] is not None


@pytest.mark.parametrize(
    "psm_rec_mode",
    [
        "balanced_significant_psm_generates_4_element_action",
        "balanced_null_psm_isolates_treatment_as_nonsignificant",
        "severely_imbalanced_psm_quarantined_zero_recommendations",
        "psm_combined_with_linear_regression_isolates_noise",
        "small_sample_null_guard_overrides_psm",
        "psm_recommendation_prose_strictly_non_causal",
    ],
)
def test_wave36_psm_recommendation_integration_and_severe_imbalance_isolation(psm_rec_mode: str) -> None:
    sb = _build_wave36_unified_specialty_sandbox(
        psm_null_effect=(psm_rec_mode == "balanced_null_psm_isolates_treatment_as_nonsignificant"),
        psm_severe_imbalance=(psm_rec_mode == "severely_imbalanced_psm_quarantined_zero_recommendations"),
    )
    cal = 3.0 if psm_rec_mode == "severely_imbalanced_psm_quarantined_zero_recommendations" else 0.20
    sb.run_psm_balance_analysis("PSM_Y", "PSM_T", ["PSM_COV1", "PSM_COV2"], caliper_sd_mult=cal)
    if psm_rec_mode == "psm_combined_with_linear_regression_isolates_noise":
        sb.fit_linear_regression("PSM_Y", ["PSM_COV1", "CJ_PRICE"])

    pack = synthesize_national_award_recommendations(
        sb,
        geography="浙江省德清县",
        goal="县域老年社区助餐券政策评估与营养改善研究",
        is_small_sample_null=(psm_rec_mode == "small_sample_null_guard_overrides_psm"),
    )
    recs = pack["actionable_recommendations"]
    isolated = pack["isolated_nonsignificant_predictors"]

    if psm_rec_mode in ("balanced_significant_psm_generates_4_element_action", "psm_recommendation_prose_strictly_non_causal"):
        assert len(recs) == 1
        assert recs[0]["target_variable"] == "PSM_T"
        assert "止损熔断阈值" in recs[0]["quantified_kpi_and_stoploss"]
        _assert_wave36_specialty_prose(recs[0]["full_statement"])
    elif psm_rec_mode == "balanced_null_psm_isolates_treatment_as_nonsignificant":
        assert recs == []
        assert any(item["variable"] == "PSM_T" and item["p_value"] >= 0.05 for item in isolated)
    elif psm_rec_mode == "severely_imbalanced_psm_quarantined_zero_recommendations":
        assert recs == []
    elif psm_rec_mode == "psm_combined_with_linear_regression_isolates_noise":
        assert any(r["target_variable"] == "PSM_COV1" for r in recs)
        assert all(r["target_variable"] != "CJ_PRICE" for r in recs)
    else:
        assert recs == []


@pytest.mark.parametrize(
    ("loop_case", "op_to_invoke", "expected_slug"),
    [
        ("react_kano_demand", "run_kano_demand_analysis", "kano-demand"),
        ("react_fsqca_config", "run_fsqca_configuration_analysis", "fsqca-config"),
        ("react_conjoint_wtp", "run_conjoint_wtp_analysis", "conjoint-wtp"),
        ("react_psm_balance", "run_psm_balance_analysis", "psm-balance"),
        ("milestone_pause_and_resume_kano_warn", "run_kano_demand_analysis", "kano-demand"),
        ("milestone_pause_and_resume_conjoint_warn", "run_conjoint_wtp_analysis", "conjoint-wtp"),
        ("milestone_pause_and_resume_psm_imbalance", "run_psm_balance_analysis", "psm-balance"),
        ("all_four_specialty_models_in_single_autonomous_run", "ALL_FOUR", "ALL_FOUR"),
    ],
)
def test_wave36_autonomous_core_phase2_and_milestone_resume_with_4_specialty_models(
    loop_case: str,
    op_to_invoke: str,
    expected_slug: str,
) -> None:
    is_milestone = loop_case.startswith("milestone_pause_and_resume_")
    sb = _build_wave36_unified_specialty_sandbox(
        high_kano_rq=(loop_case == "milestone_pause_and_resume_kano_warn"),
        positive_price_anomaly=(loop_case == "milestone_pause_and_resume_conjoint_warn"),
        psm_severe_imbalance=(loop_case == "milestone_pause_and_resume_psm_imbalance"),
    )

    call_lookup: dict[str, dict[str, Any]] = {
        "run_kano_demand_analysis": {
            "name": "run_kano_demand_analysis",
            "args": {
                "pairs": [{"feature": "热链保温配送", "functional_var": "K_POS", "dysfunctional_var": "K_NEG"}],
                "coding": "kano_1_like",
            },
        },
        "run_fsqca_configuration_analysis": {
            "name": "run_fsqca_configuration_analysis",
            "args": {"outcome": "FS_Y", "conditions": ["FS_C1", "FS_C2", "FS_C3"], "precalibrated": True},
        },
        "run_conjoint_wtp_analysis": {
            "name": "run_conjoint_wtp_analysis",
            "args": {
                "outcome": "CJ_SCORE",
                "attributes": ["CJ_SPEED", "CJ_MENU"],
                "price_var": "CJ_PRICE",
                "has_optout": (loop_case != "milestone_pause_and_resume_conjoint_warn"),
            },
        },
        "run_psm_balance_analysis": {
            "name": "run_psm_balance_analysis",
            "args": {
                "outcome": "PSM_Y",
                "treatment": "PSM_T",
                "covariates": ["PSM_COV1", "PSM_COV2"],
                "caliper_sd_mult": 3.0 if loop_case == "milestone_pause_and_resume_psm_imbalance" else 0.20,
            },
        },
    }
    p2_calls = list(call_lookup.values()) if op_to_invoke == "ALL_FOUR" else [call_lookup[op_to_invoke]]

    class _SpecialtyProvider:
        def __init__(self) -> None:
            self.p2 = 0
            self.p3 = 0

        async def workflow_step(self, _cfg, _key, messages, _limit):
            sys_txt = str(messages[0].get("content") or "")
            if "Adversarial Reviewer" in sys_txt:
                self.p3 += 1
                if self.p3 == 1:
                    ctx_raw = str(messages[1]["content"]).split("<reviewer-context>\n", 1)[1].split("\n</reviewer-context>", 1)[0]
                    snaps = json.loads(ctx_raw)["snapshots"]
                    return json.dumps({
                        "thought": "独立复核特种模型快照指纹一致性。",
                        "tool_calls": [{"name": "verify_evidence_hashes", "args": {"snapshot_ids": snaps}}],
                    }, ensure_ascii=False)
                return json.dumps({
                    "final": {
                        "summary": "全部特种实证快照哈希一致，非因果口径核验通过。",
                        "deliverable": {
                            "decision": "approve",
                            "findings": [],
                            "consistency_checks": [{"check": "hash", "result": "pass", "details": "一致"}],
                            "ethics_and_privacy": ["零读取开放题隐私字段。"],
                        },
                    }
                }, ensure_ascii=False)
            self.p2 += 1
            if self.p2 == 1:
                return json.dumps({"thought": "执行总决赛特种实证模型诊断。", "tool_calls": p2_calls}, ensure_ascii=False)
            return json.dumps({"final": {"summary": "已完成特种实证模型检验与非因果边界收束。"}}, ensure_ascii=False)

    prov = _SpecialtyProvider()
    first_view = asyncio.run(
        execute_autonomous_research_core(
            project_id=f"proj-{loop_case}",
            goal="县域智慧助餐特种实证机制研究",
            geography="县域",
            dataset_mode="inline_dataset",
            lease_mode="milestone_gated" if is_milestone else "pi_autonomous",
            max_tool_calls=20,
            sandbox=sb,
            dataset_title="w36-specialty",
            provider=prov,
        )
    )

    if is_milestone:
        assert first_view["status"] == "awaiting_milestone"
        assert first_view["registeredResults"][0]["method"] == expected_slug
        _assert_wave36_specialty_prose(first_view["pendingMilestone"]["proposedAction"])
        sb_resumed = _build_wave36_unified_specialty_sandbox(
            high_kano_rq=(loop_case == "milestone_pause_and_resume_kano_warn"),
            positive_price_anomaly=(loop_case == "milestone_pause_and_resume_conjoint_warn"),
            psm_severe_imbalance=(loop_case == "milestone_pause_and_resume_psm_imbalance"),
        )
        final_view = asyncio.run(
            execute_autonomous_research_core(
                project_id=f"proj-{loop_case}",
                goal="县域智慧助餐特种实证机制研究",
                geography="县域",
                dataset_mode="inline_dataset",
                lease_mode="milestone_gated",
                max_tool_calls=24,
                sandbox=sb_resumed,
                dataset_title="w36-specialty",
                provider=prov,
                resume_state=first_view["checkpoint"],
                steering_note="已核实特种模型边界告警，请完成审阅收口。",
            )
        )
    else:
        final_view = first_view

    assert final_view["status"] == "completed"
    assert final_view["epistemicGraph"]["completeness"]["passed"] is True
    reg_slugs = {r["method"] for r in final_view["registeredResults"]}
    if expected_slug == "ALL_FOUR":
        assert {"kano-demand", "fsqca-config", "conjoint-wtp", "psm-balance"}.issubset(reg_slugs)
        gf = final_view["deliverable"]["grand_finals_exhibits"]
        for k_ex in ("kano_demand", "fsqca_config", "conjoint_wtp", "psm_balance"):
            assert gf[k_ex] is not None
            _assert_wave36_specialty_prose(gf[k_ex]["non_causal_interpretation"])
    else:
        assert expected_slug in reg_slugs
        snap_rec = next(r for r in final_view["registeredResults"] if r["method"] == expected_slug)
        _assert_wave36_specialty_prose(snap_rec["nonCausalInterpretation"])
