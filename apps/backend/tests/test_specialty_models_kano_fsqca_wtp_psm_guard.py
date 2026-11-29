"""Permanent CI guard #44 (CI-BE-44) for Grand-Finals Champion Specialty Empirical Models (Wave 35 / Phase 54).

Locks mathematical accuracy, diagnostic warning codes, and strict non-causal Chinese academic prose hygiene
across the four Grand-Finals Champion specialty models in `multi_agent.statistical_isa`:
1. M09 KANO 5x5 Demand Analysis (`run_kano_demand_analysis` + `classify_kano_5x5_cell`):
   - Exhaustive 25-cell 5x5 matrix classification across `kano_1_like`, `likert_5_like`, and semantic Chinese labels;
   - `Better = (A + O) / (A + O + M + I)`, `Worse = -(O + M) / (A + O + M + I)`;
   - `Q + R >= 15.0%` triggers `KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE`.
2. M14 fsQCA Configuration Analysis (`run_fsqca_configuration_analysis` + `calibrate_fuzzy_set_direct`):
   - Ragin (2008) `0.95 / 0.50 / 0.05` direct log-odds calibration with `0.50 -> 0.501` anti-case-drop adjustment;
   - Single-condition necessity `consistency >= 0.90` -> `FSQCA_NECESSARY_CONDITION_DETECTED`;
   - Truth table sufficiency filtering (`frequency_cutoff`, `consistency >= 0.80`, `PRI >= 0.70`);
   - Quine-McCluskey minimization & Fiss (2011) `● / • / ⊗ / ⊙ / —` core/peripheral symbol table + coverage metrics.
3. M10 Conjoint Utilities & Marginal WTP (`run_conjoint_wtp_analysis`):
   - Zero-centered part-worth utilities, attribute relative importance summing to `100.0%`, `WTP = -beta_attr / beta_price`;
   - `beta_price >= 0` -> `CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY`;
   - `has_optout=False` -> `CONJOINT_MISSING_OPTOUT_BASELINE`; `cards_per_respondent > 15` -> `CONJOINT_RESPONDENT_FATIGUE_RISK`.
4. M15 Observational Propensity Score Matching (`run_psm_balance_analysis`):
   - Logit propensity score, `0.2 * SD(logit_ps)` caliper matching, pre/post `|SMD| < 0.10` balance verification;
   - Common support proportion, bias reduction rate, and strictly non-causal `匹配后平均净差异 ATT` with unobserved confounding note.
"""
from __future__ import annotations

import json
import math
import random
import re
from typing import Any

import pytest

from application.workflow_data_tools import build_inline_sandbox
from multi_agent.statistical_isa import (
    KANO_5X5_TABLE,
    StatisticalSandbox,
    calibrate_fuzzy_set_direct,
    classify_kano_5x5_cell,
    run_conjoint_wtp_analysis,
    run_fsqca_configuration_analysis,
    run_kano_demand_analysis,
    run_psm_balance_analysis,
)

PII_CANARY = "受访者机密手机号13800138000_王某"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKET_RE = re.compile(r"[【】「」『』]")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?(?![0-9.])", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"导致|直接驱动|证明因果|彻底消除内生性")
_TECH_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|DAG|BYOK)\b|沙盒|算子|有向图|有向无环图|大语言模型|大模型|Q/A",
    re.IGNORECASE,
)


def _assert_champion_prose_hygiene(text: str) -> None:
    assert _CJK_RE.search(text), f"Expected Chinese academic prose, got: {text!r}"
    assert not _FORBIDDEN_BRACKET_RE.search(text), f"Forbidden bracket in: {text!r}"
    assert not _ZERO_P_RE.search(text), f"Zero-truncated p-value in: {text!r}"
    assert not _CAUSAL_OVERREACH_RE.search(text), f"Cross-sectional causal overreach in: {text!r}"
    assert not _TECH_JARGON_RE.search(text), f"Internal tech jargon or Q/A leaked in: {text!r}"
    assert "**" not in text, f"Raw markdown bold leaked in: {text!r}"
    assert not re.search(r"#[0-9a-fA-F]{6}\b", text), f"Raw hex color leaked in: {text!r}"
    assert PII_CANARY not in text, "Open-text PII canary leaked into summary"


# ==============================================================================
# 1. M09 KANO 5x5 Matrix, Dual Coding Polarity & Q+R >= 15% Guard (35 cases)
# ==============================================================================

_EXPECTED_KANO_CELLS: list[tuple[int, int, str]] = [
    (1, 1, "Q"), (1, 2, "A"), (1, 3, "A"), (1, 4, "A"), (1, 5, "O"),
    (2, 1, "R"), (2, 2, "I"), (2, 3, "I"), (2, 4, "I"), (2, 5, "M"),
    (3, 1, "R"), (3, 2, "I"), (3, 3, "I"), (3, 4, "I"), (3, 5, "M"),
    (4, 1, "R"), (4, 2, "I"), (4, 3, "I"), (4, 4, "I"), (4, 5, "M"),
    (5, 1, "R"), (5, 2, "R"), (5, 3, "R"), (5, 4, "R"), (5, 5, "Q"),
]

_SEMANTIC_LABELS_1_TO_5 = ("很满意", "理应如此", "无所谓", "可以忍受", "很不满意")


@pytest.mark.parametrize(("pos_lv", "neg_lv", "expected_cat"), _EXPECTED_KANO_CELLS)
def test_kano_5x5_exhaustive_25_cells_across_numeric_and_semantic_codings(
    pos_lv: int,
    neg_lv: int,
    expected_cat: str,
) -> None:
    assert KANO_5X5_TABLE[pos_lv - 1][neg_lv - 1] == expected_cat
    assert classify_kano_5x5_cell(pos_lv, neg_lv, coding="kano_1_like") == expected_cat
    assert classify_kano_5x5_cell(6 - pos_lv, 6 - neg_lv, coding="likert_5_like") == expected_cat
    assert classify_kano_5x5_cell(
        _SEMANTIC_LABELS_1_TO_5[pos_lv - 1],
        _SEMANTIC_LABELS_1_TO_5[neg_lv - 1],
        coding="kano_1_like",
    ) == expected_cat


@pytest.mark.parametrize(
    ("scenario", "coding_mode", "expect_rq_warn"),
    [
        ("dominant_attractive_and_must_be", "kano_1_like", False),
        ("likert_5_like_polarity_symmetry", "likert_5_like", False),
        ("semantic_labels_auto_detection", "auto", False),
        ("exact_15pct_rq_threshold_triggers_warning", "kano_1_like", True),
        ("module_level_rows_dispatcher_parity", "kano_1_like", False),
    ],
)
def test_kano_demand_analysis_better_worse_and_rq_warning_thresholds(
    scenario: str,
    coding_mode: str,
    expect_rq_warn: bool,
) -> None:
    # Build 40 respondents:
    # Feature 1 (冷链温控溯源): 18 A (1,3), 10 O (1,5), 6 M (2,5), 6 I (3,3) => Better=28/40=0.70, Worse=-16/40=-0.40
    # Feature 2 (适老语音播报): either clean M-dominant or 6/40 = 15.0% Q+R when expect_rq_warn
    f1_pairs = [(1, 3)] * 18 + [(1, 5)] * 10 + [(2, 5)] * 6 + [(3, 3)] * 6
    if expect_rq_warn:
        # 4 Q (1,1) + 2 R (5,2) = 6 / 40 = 15.0% exact boundary!
        f2_pairs = [(2, 5)] * 20 + [(1, 5)] * 8 + [(3, 3)] * 6 + [(1, 1)] * 4 + [(5, 2)] * 2
    else:
        f2_pairs = [(2, 5)] * 22 + [(1, 5)] * 10 + [(3, 3)] * 6 + [(1, 1)] * 2

    def _encode(lv: int) -> Any:
        if scenario == "semantic_labels_auto_detection":
            return _SEMANTIC_LABELS_1_TO_5[lv - 1]
        if coding_mode == "likert_5_like":
            return 6 - lv
        return lv

    raw_rows_for_fn: list[dict[str, Any]] = []
    sb_rows: list[dict[str, Any]] = []
    for idx in range(40):
        p1, n1 = f1_pairs[idx]
        p2, n2 = f2_pairs[idx]
        rec = {
            "K1_pos": _encode(p1),
            "K1_neg": _encode(n1),
            "K2_pos": _encode(p2),
            "K2_neg": _encode(n2),
        }
        raw_rows_for_fn.append(rec)
        sb_rows.append({
            "answers": {**rec, "OPEN_note": PII_CANARY},
            "visibility": {"K1_pos": True, "K1_neg": True, "K2_pos": True, "K2_neg": True, "OPEN_note": True},
        })

    pair_spec = [
        {"feature": "冷链温控溯源", "functional_var": "K1_pos", "dysfunctional_var": "K1_neg"},
        {"feature": "适老语音播报", "functional_var": "K2_pos", "dysfunctional_var": "K2_neg"},
    ]
    if scenario == "module_level_rows_dispatcher_parity":
        res = run_kano_demand_analysis(raw_rows_for_fn, pair_spec, coding=coding_mode)
    else:
        q_type = "single" if scenario == "semantic_labels_auto_detection" else "likert"
        min_lbl = "很不满意" if coding_mode == "likert_5_like" else "很满意"
        questions = [
            {"id": k, "variable": k, "text": k, "type": q_type, "min": 1, "max": 5, "minLabel": min_lbl}
            for k in ("K1_pos", "K1_neg", "K2_pos", "K2_neg")
        ] + [{"id": "OPEN_note", "variable": "OPEN_note", "text": "备注", "type": "text"}]
        sb = build_inline_sandbox(title=f"kano-{scenario}", questions=questions, rows=sb_rows, classification="actual")
        res = sb.run_kano_demand_analysis(pair_spec, coding=coding_mode).data
        assert any(r["method"] == "kano" for r in sb.export_registered_results())

    _assert_champion_prose_hygiene(res["summary"])
    f1 = res["features"][0]
    f2 = res["features"][1]
    assert f1["dominant_category"] == "A"
    assert f1["better"] == pytest.approx(0.70, abs=1e-4)
    assert f1["worse"] == pytest.approx(-0.40, abs=1e-4)
    assert sum(sum(r) for r in f1["matrix_5x5"]) == 40
    assert f2["dominant_category"] == "M"

    if expect_rq_warn:
        assert f2["rq_rate_pct"] == pytest.approx(15.0, abs=1e-4)
        assert "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" in res["diagnostics"]
    else:
        assert "KANO_DEMAND_MATRIX_VALID" in res["diagnostics"]
        assert "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" not in res["diagnostics"]


@pytest.mark.parametrize(
    ("bad_case", "err_pattern"),
    [
        ("empty_pairs", "need_at_least_1_kano_pair"),
        ("same_pos_neg_var", "incomplete_or_unpaired_kano_definition"),
        ("bad_coding_name", "invalid_kano_coding"),
        ("open_text_blocked", "open_text_withheld_by_privacy_guard"),
        ("invalid_cell_level", "invalid_kano_response_level"),
    ],
)
def test_kano_demand_analysis_error_boundaries(bad_case: str, err_pattern: str) -> None:
    if bad_case == "invalid_cell_level":
        with pytest.raises(ValueError, match=err_pattern):
            classify_kano_5x5_cell(9, 1, coding="kano_1_like")
        return

    questions = [
        {"id": "k1", "variable": "K_pos", "text": "正向题", "type": "likert"},
        {"id": "k2", "variable": "K_neg", "text": "反向题", "type": "likert"},
        {"id": "kt", "variable": "K_txt", "text": "开放题", "type": "text"},
    ]
    rows = [{"answers": {"k1": 1, "k2": 5, "kt": PII_CANARY}, "visibility": {"k1": True, "k2": True, "kt": True}} for _ in range(25)]
    sb = build_inline_sandbox(title="kano-err", questions=questions, rows=rows, classification="actual")
    with pytest.raises(ValueError, match=err_pattern):
        if bad_case == "empty_pairs":
            sb.run_kano_demand_analysis([])
        elif bad_case == "same_pos_neg_var":
            sb.run_kano_demand_analysis([{"feature": "功能", "functional_var": "K_pos", "dysfunctional_var": "K_pos"}])
        elif bad_case == "bad_coding_name":
            sb.run_kano_demand_analysis(
                [{"feature": "功能", "functional_var": "K_pos", "dysfunctional_var": "K_neg"}],
                coding="unknown_mode",
            )
        else:
            sb.run_kano_demand_analysis([{"feature": "功能", "functional_var": "K_pos", "dysfunctional_var": "K_txt"}])


# ==============================================================================
# 2. M14 fsQCA Direct Calibration (0.50 -> 0.501), Necessity & Truth Table (20 cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("cal_case", "vals", "anchors", "expect_err"),
    [
        ("exact_anchor_membership_and_0501_nudge", [1.0, 3.0, 5.0, 7.0, 9.0], (9.0, 5.0, 1.0), ""),
        ("empirical_quantile_default_anchors", [float(i) for i in range(1, 22)], None, ""),
        ("strict_monotonicity_preserved", [10.0, 20.0, 35.0, 50.0, 80.0, 95.0], (90.0, 45.0, 15.0), ""),
        ("multiple_exact_crossovers_all_nudged", [2.0, 4.0, 4.0, 4.0, 6.0], (6.0, 4.0, 2.0), ""),
        ("err_inverted_anchors", [1.0, 2.0, 3.0, 4.0], (2.0, 3.0, 1.0), "fsqca_anchors_must_satisfy_full_in_gt_crossover_gt_full_out"),
        ("err_zero_variance", [3.0, 3.0, 3.0, 3.0], None, "fsqca_zero_variance_cannot_calibrate"),
        ("err_nan_value", [1.0, float("nan"), 5.0], (5.0, 3.0, 1.0), "fsqca_calibration_requires_finite_numeric_values"),
        ("err_boolean_value", [True, False, True], (1.0, 0.5, 0.0), "fsqca_calibration_requires_finite_numeric_values"),
    ],
)
def test_fsqca_direct_calibration_and_0501_crossover_protection(
    cal_case: str,
    vals: list[Any],
    anchors: tuple[float, float, float] | None,
    expect_err: str,
) -> None:
    if expect_err:
        with pytest.raises(ValueError, match=expect_err):
            if anchors is not None:
                calibrate_fuzzy_set_direct(vals, full_in=anchors[0], crossover=anchors[1], full_out=anchors[2])
            else:
                calibrate_fuzzy_set_direct(vals)
        return

    res = (
        calibrate_fuzzy_set_direct(vals, full_in=anchors[0], crossover=anchors[1], full_out=anchors[2])
        if anchors is not None
        else calibrate_fuzzy_set_direct(vals)
    )
    mems = res["memberships"]
    assert all(0.0 < m < 1.0 and abs(m - 0.50) > 1e-5 for m in mems)
    for idx in range(len(vals) - 1):
        if vals[idx] < vals[idx + 1]:
            assert mems[idx] <= mems[idx + 1]

    if cal_case == "exact_anchor_membership_and_0501_nudge":
        assert mems[0] == pytest.approx(0.05, abs=1e-4)
        assert mems[2] == pytest.approx(0.501, abs=1e-6)
        assert mems[4] == pytest.approx(0.95, abs=1e-4)
        assert res["crossover_nudged_count"] == 1
    elif cal_case == "multiple_exact_crossovers_all_nudged":
        assert res["crossover_nudged_count"] == 3
        assert mems[1] == mems[2] == mems[3] == pytest.approx(0.501, abs=1e-6)


@pytest.mark.parametrize(
    "fsqca_scenario",
    [
        "equifinal_two_paths_and_symbol_table",
        "necessary_condition_ge_090_detected",
        "precalibrated_050_nudge_zero_case_drop",
        "simultaneous_subset_low_pri_rejected",
        "logical_remainders_core_vs_peripheral",
        "module_level_rows_dispatcher_parity",
        "raw_continuous_direct_calibration_pipeline",
    ],
)
def test_fsqca_configuration_analysis_necessity_pri_and_fiss_symbols(fsqca_scenario: str) -> None:
    rows_raw: list[dict[str, Any]] = []
    precal = True
    freq_cut = 1

    if fsqca_scenario in ("equifinal_two_paths_and_symbol_table", "module_level_rows_dispatcher_parity"):
        # Two distinct sufficient configurations: (C1 * C2) OR (~C1 * C3) -> Y high
        pattern = [
            (0.90, 0.88, 0.15, 0.92),
            (0.86, 0.91, 0.82, 0.93),
            (0.12, 0.18, 0.89, 0.90),
            (0.14, 0.84, 0.91, 0.91),
            (0.88, 0.14, 0.16, 0.12),
            (0.15, 0.14, 0.12, 0.10),
            (0.16, 0.82, 0.15, 0.14),
            (0.85, 0.15, 0.84, 0.18),
        ]
        for idx in range(32):
            c1, c2, c3, yv = pattern[idx % len(pattern)]
            rows_raw.append({"C1": c1, "C2": c2, "C3": c3, "Y": yv})
    elif fsqca_scenario == "necessary_condition_ge_090_detected":
        # C1 is always >= 0.92 whenever Y is high (necessary condition consistency >= 0.95)
        for idx in range(30):
            if idx < 18:
                rows_raw.append({"C1": 0.94, "C2": 0.88 if idx % 2 == 0 else 0.20, "C3": 0.85, "Y": 0.90})
            else:
                rows_raw.append({"C1": 0.15, "C2": 0.20, "C3": 0.18, "Y": 0.10})
    elif fsqca_scenario == "precalibrated_050_nudge_zero_case_drop":
        for idx in range(24):
            rows_raw.append({
                "C1": 0.50 if idx < 6 else (0.88 if idx < 16 else 0.15),
                "C2": 0.86 if idx < 16 else 0.14,
                "C3": 0.50 if idx % 4 == 0 else 0.82,
                "Y": 0.91 if idx < 16 else 0.12,
            })
    elif fsqca_scenario == "simultaneous_subset_low_pri_rejected":
        # Outcome hovers near 0.49..0.52 while condition membership is ~0.40 => raw_consistency >= 0.85 but PRI < 0.30!
        for idx in range(24):
            rows_raw.append({
                "C1": 0.62 if idx % 2 == 0 else 0.38,
                "C2": 0.60 if idx % 3 == 0 else 0.39,
                "C3": 0.58,
                "Y": 0.51 if idx % 2 == 0 else 0.49,
            })
    elif fsqca_scenario == "logical_remainders_core_vs_peripheral":
        freq_cut = 3
        # Only populate 3 corners with >= 3 cases so unobserved corners act as logical remainders:
        # Observed sufficient: (1, 1, 1) x 10 -> Y=0.92; Observed non-sufficient: (0, 0, 0) x 10 -> Y=0.10, (0, 1, 0) x 6 -> Y=0.12
        # Remainder (1, 1, 0) has 0 cases => Parsimonious reduces C1*C2*C3 with remainder to C1 (core ●), making C2/C3 peripheral •!
        for _ in range(10):
            rows_raw.append({"C1": 0.90, "C2": 0.88, "C3": 0.86, "Y": 0.93})
        for _ in range(10):
            rows_raw.append({"C1": 0.12, "C2": 0.14, "C3": 0.15, "Y": 0.10})
        for _ in range(6):
            rows_raw.append({"C1": 0.14, "C2": 0.85, "C3": 0.12, "Y": 0.12})
    else:
        precal = False
        for idx in range(40):
            high = idx < 20
            rows_raw.append({
                "C1": 6.5 + (idx % 3) * 0.2 if high else 1.5 + (idx % 3) * 0.2,
                "C2": 6.2 + (idx % 4) * 0.2 if high else 1.8 + (idx % 4) * 0.2,
                "C3": 3.0 + (idx % 5) * 0.8,
                "Y": 6.6 + (idx % 3) * 0.15 if high else 1.4 + (idx % 3) * 0.15,
            })

    if fsqca_scenario == "module_level_rows_dispatcher_parity":
        res = run_fsqca_configuration_analysis(
            rows_raw,
            "Y",
            ["C1", "C2", "C3"],
            precalibrated=precal,
            frequency_cutoff=freq_cut,
        )
    else:
        questions = [
            {"id": k, "variable": k, "text": f"条件{k}", "type": "number"}
            for k in ("C1", "C2", "C3", "Y")
        ]
        sb_rows = [{"answers": r, "visibility": {k: True for k in r}} for r in rows_raw]
        sb = build_inline_sandbox(title=f"fsqca-{fsqca_scenario}", questions=questions, rows=sb_rows, classification="actual")
        res = sb.run_fsqca_configuration_analysis(
            "Y",
            ["C1", "C2", "C3"],
            precalibrated=precal,
            frequency_cutoff=freq_cut,
        ).data
        assert any(r["method"] == "fsqca" for r in sb.export_registered_results())

    _assert_champion_prose_hygiene(res["summary"])
    _assert_champion_prose_hygiene(res["non_causal_note"])
    # Every respondent belongs uniquely to 1 truth-table corner thanks to 0.50 -> 0.501 calibration
    assert sum(row["frequency"] for row in res["truth_table"]) == len(rows_raw)

    if fsqca_scenario in ("equifinal_two_paths_and_symbol_table", "module_level_rows_dispatcher_parity"):
        assert "FSQCA_SUFFICIENT_CONFIGURATIONS_FOUND" in res["diagnostics"]
        assert len(res["configurations"]) >= 2
        assert res["solution_consistency"] >= 0.85
        assert res["solution_coverage"] >= 0.75
        allowed_syms = {"●", "•", "⊗", "⊙", "—"}
        for cfg in res["configurations"]:
            assert set(cfg["symbols"].values()).issubset(allowed_syms)
            assert cfg["consistency"] >= 0.80
            assert cfg["pri"] >= 0.70
            assert cfg["raw_coverage"] >= cfg["unique_coverage"] >= 0.0
    elif fsqca_scenario == "necessary_condition_ge_090_detected":
        assert "FSQCA_NECESSARY_CONDITION_DETECTED" in res["diagnostics"]
        assert "C1" in res["necessary_conditions"]
    elif fsqca_scenario == "precalibrated_050_nudge_zero_case_drop":
        assert "FSQCA_CROSSOVER_0501_ADJUSTED" in res["diagnostics"]
        assert res["crossover_nudged_total"] >= 6
    elif fsqca_scenario == "simultaneous_subset_low_pri_rejected":
        assert "FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED" in res["diagnostics"]
        assert "FSQCA_NO_SUFFICIENT_CONFIGURATION" in res["diagnostics"]
        assert res["configurations"] == []
    elif fsqca_scenario == "logical_remainders_core_vs_peripheral":
        assert len(res["configurations"]) == 1
        syms = set(res["configurations"][0]["symbol_vector"])
        assert "●" in syms and "•" in syms


@pytest.mark.parametrize(
    ("err_case", "err_match"),
    [
        ("too_few_conditions", "fsqca_requires_between_2_and_7_conditions"),
        ("too_many_conditions", "fsqca_requires_between_2_and_7_conditions"),
        ("outcome_in_conditions", "fsqca_requires_distinct_outcome_and_conditions"),
        ("precalibrated_out_of_bounds", "precalibrated_values_out_of_unit_interval"),
        ("open_text_condition", "open_text_withheld_by_privacy_guard"),
    ],
)
def test_fsqca_configuration_analysis_error_boundaries(err_case: str, err_match: str) -> None:
    cond_names = [f"C{i}" for i in range(1, 9)]
    questions = [{"id": c, "variable": c, "text": c, "type": "number"} for c in [*cond_names, "Y"]] + [
        {"id": "TXT", "variable": "TXT", "text": "开放文本", "type": "text"}
    ]
    rows = [
        {
            "answers": {
                **{c: (2.5 if err_case == "precalibrated_out_of_bounds" else 0.7) for c in cond_names},
                "Y": 0.8,
                "TXT": PII_CANARY,
            },
            "visibility": {q["id"]: True for q in questions},
        }
        for _ in range(20)
    ]
    sb = build_inline_sandbox(title="fsqca-err", questions=questions, rows=rows, classification="actual")
    with pytest.raises(ValueError, match=err_match):
        if err_case == "too_few_conditions":
            sb.run_fsqca_configuration_analysis("Y", ["C1"], precalibrated=True)
        elif err_case == "too_many_conditions":
            sb.run_fsqca_configuration_analysis("Y", cond_names, precalibrated=True)
        elif err_case == "outcome_in_conditions":
            sb.run_fsqca_configuration_analysis("Y", ["C1", "Y"], precalibrated=True)
        elif err_case == "precalibrated_out_of_bounds":
            sb.run_fsqca_configuration_analysis("Y", ["C1", "C2"], precalibrated=True)
        else:
            sb.run_fsqca_configuration_analysis("Y", ["C1", "TXT"], precalibrated=True)


# ==============================================================================
# 3. M10 Conjoint Part-Worth Utilities, 100% Importance & Marginal WTP (18 cases)
# ==============================================================================


@pytest.mark.parametrize(
    "cj_scenario",
    [
        "ols_rating_exact_wtp_recovery",
        "logit_binary_choice_wtp_recovery",
        "positive_price_slope_anomaly_blocks_wtp",
        "missing_optout_baseline_warning",
        "respondent_card_fatigue_gt_15_warning",
        "combined_no_optout_and_fatigue_warnings",
        "module_level_rows_dispatcher_parity",
        "three_attributes_importance_sums_to_100",
    ],
)
def test_conjoint_utilities_importance_sum_and_marginal_wtp_contracts(cj_scenario: str) -> None:
    rng = random.Random(20261205)
    # Orthogonal-like profile grid: Speed in {std, fast}, Trace in {none, qr}, Pack in {basic, eco}, Price in {15, 25, 35, 45}
    # True utility: +1.6 for fast (WTP = +16.0 when beta_price = -0.10), +0.9 for qr (WTP = +9.0), +0.4 for eco (WTP = +4.0)
    beta_p_true = 0.08 if cj_scenario == "positive_price_slope_anomaly_blocks_wtp" else -0.10
    use_binary = cj_scenario == "logit_binary_choice_wtp_recovery"
    raw_rows: list[dict[str, Any]] = []
    sb_rows: list[dict[str, Any]] = []

    grid = [
        (sp, tr, pk, pr)
        for sp in ("std", "fast")
        for tr in ("none", "qr")
        for pk in ("basic", "eco")
        for pr in (15.0, 25.0, 35.0, 45.0)
    ]
    for rep in range(5):
        for sp, tr, pk, pr in grid:
            u = (
                4.2
                + (1.6 if sp == "fast" else 0.0)
                + (0.9 if tr == "qr" else 0.0)
                + (0.4 if pk == "eco" else 0.0)
                + beta_p_true * pr
                + rng.gauss(0.0, 0.08 if not use_binary else 0.35)
            )
            y_out: Any = ("1" if u > 2.6 else "0") if use_binary else round(u, 4)
            rec = {"A_speed": sp, "A_trace": tr, "A_pack": pk, "P_fee": pr, "Y_pref": y_out}
            raw_rows.append(rec)
            sb_rows.append({
                "answers": {**rec, "OPEN_c": PII_CANARY},
                "visibility": {k: True for k in (*rec.keys(), "OPEN_c")},
            })

    has_opt = cj_scenario not in ("missing_optout_baseline_warning", "combined_no_optout_and_fatigue_warnings")
    cards_n = 20 if cj_scenario in ("respondent_card_fatigue_gt_15_warning", "combined_no_optout_and_fatigue_warnings") else 8
    attrs = ["A_speed", "A_trace", "A_pack"] if cj_scenario == "three_attributes_importance_sums_to_100" else ["A_speed", "A_trace"]

    if cj_scenario == "module_level_rows_dispatcher_parity":
        res = run_conjoint_wtp_analysis(raw_rows, "Y_pref", attrs, "P_fee", has_optout=has_opt, cards_per_respondent=cards_n)
    else:
        questions = [
            {
                "id": "A_speed",
                "variable": "A_speed",
                "text": "配送时效",
                "type": "single",
                "choices": [{"code": "std", "label": "次日达"}, {"code": "fast", "label": "半小时热链达"}],
            },
            {
                "id": "A_trace",
                "variable": "A_trace",
                "text": "营养溯源",
                "type": "single",
                "choices": [{"code": "none", "label": "无溯源"}, {"code": "qr", "label": "扫码溯源"}],
            },
            {
                "id": "A_pack",
                "variable": "A_pack",
                "text": "餐盒材质",
                "type": "single",
                "choices": [{"code": "basic", "label": "常规盒"}, {"code": "eco", "label": "可降解保温盒"}],
            },
            {"id": "P_fee", "variable": "P_fee", "text": "套餐单价", "type": "number"},
            {
                "id": "Y_pref",
                "variable": "Y_pref",
                "text": "选择偏好",
                "type": "single" if use_binary else "number",
                "choices": [{"code": "0", "label": "不选"}, {"code": "1", "label": "选择"}] if use_binary else [],
            },
            {"id": "OPEN_c", "variable": "OPEN_c", "text": "开放题", "type": "text"},
        ]
        sb = build_inline_sandbox(title=f"cj-{cj_scenario}", questions=questions, rows=sb_rows, classification="actual")
        res = sb.run_conjoint_wtp_analysis(
            "Y_pref",
            attrs,
            "P_fee",
            has_optout=has_opt,
            cards_per_respondent=cards_n,
        ).data
        assert any(r["method"] == "conjoint" for r in sb.export_registered_results())

    _assert_champion_prose_hygiene(res["summary"])
    assert res["importance_sum_pct"] == pytest.approx(100.0, abs=0.05)
    assert sum(item["importance_pct"] for item in res["attribute_importance"]) == pytest.approx(100.0, abs=0.05)

    # Zero-centered part-worths within every attribute sum to 0.0
    for a_code in attrs:
        centered_vals = [pw["part_worth_centered"] for pw in res["part_worths"] if pw["attribute"] == a_code]
        assert sum(centered_vals) == pytest.approx(0.0, abs=1e-3)

    if cj_scenario == "ols_rating_exact_wtp_recovery":
        assert "CONJOINT_UTILITY_WTP_VALID" in res["diagnostics"]
        fast_pw = next(pw for pw in res["part_worths"] if pw["attribute"] == "A_speed" and pw["level"] == "fast")
        qr_pw = next(pw for pw in res["part_worths"] if pw["attribute"] == "A_trace" and pw["level"] == "qr")
        assert fast_pw["wtp_vs_ref"] == pytest.approx(16.0, abs=0.8)
        assert qr_pw["wtp_vs_ref"] == pytest.approx(9.0, abs=0.8)
    elif cj_scenario == "logit_binary_choice_wtp_recovery":
        assert res["estimator"] == "logit"
        fast_pw = next(pw for pw in res["part_worths"] if pw["attribute"] == "A_speed" and pw["level"] == "fast")
        assert fast_pw["wtp_vs_ref"] is not None and fast_pw["wtp_vs_ref"] > 10.0
    elif cj_scenario == "positive_price_slope_anomaly_blocks_wtp":
        assert "CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY" in res["diagnostics"]
        assert all(pw["wtp_vs_ref"] is None and pw["wtp_centered"] is None for pw in res["part_worths"])
    elif cj_scenario == "missing_optout_baseline_warning":
        assert "CONJOINT_MISSING_OPTOUT_BASELINE" in res["diagnostics"]
    elif cj_scenario == "respondent_card_fatigue_gt_15_warning":
        assert "CONJOINT_RESPONDENT_FATIGUE_RISK" in res["diagnostics"]
    elif cj_scenario == "combined_no_optout_and_fatigue_warnings":
        assert "CONJOINT_MISSING_OPTOUT_BASELINE" in res["diagnostics"]
        assert "CONJOINT_RESPONDENT_FATIGUE_RISK" in res["diagnostics"]


@pytest.mark.parametrize("seed_offset", [1, 2, 3, 4, 5])
def test_conjoint_wtp_algebraic_identity_across_seeds(seed_offset: int) -> None:
    rng = random.Random(9000 + seed_offset)
    rows = [
        {
            "AttrA": "high" if i % 2 == 1 else "low",
            "AttrB": "pro" if (i // 2) % 2 == 1 else "base",
            "Price": float(10 + (i % 4) * 10),
            "Rating": round(
                5.0
                + (1.2 + 0.1 * seed_offset) * (1.0 if i % 2 == 1 else 0.0)
                + 0.7 * (1.0 if (i // 2) % 2 == 1 else 0.0)
                - 0.08 * float(10 + (i % 4) * 10)
                + rng.gauss(0.0, 0.05),
                4,
            ),
        }
        for i in range(48)
    ]
    res = run_conjoint_wtp_analysis(rows, "Rating", ["AttrA", "AttrB"], "Price")
    bp = res["beta_price"]
    assert bp < 0.0
    for pw in res["part_worths"]:
        expected_wtp = -pw["beta_vs_ref"] / bp
        assert pw["wtp_vs_ref"] == pytest.approx(expected_wtp, abs=0.02)


@pytest.mark.parametrize(
    ("cj_err", "match_re"),
    [
        ("empty_attrs", "conjoint_requires_attributes_and_price_var"),
        ("overlapping_price_attr", "conjoint_variables_must_be_distinct"),
        ("constant_price", "zero_variance_price_in_conjoint"),
        ("single_level_attr", "conjoint_attribute_requires_at_least_2_levels"),
        ("open_text_attr", "open_text_withheld_by_privacy_guard"),
    ],
)
def test_conjoint_wtp_error_boundaries(cj_err: str, match_re: str) -> None:
    questions = [
        {"id": "A1", "variable": "A1", "text": "属性1", "type": "single", "choices": []},
        {"id": "P", "variable": "P", "text": "价格", "type": "number"},
        {"id": "Y", "variable": "Y", "text": "评分", "type": "number"},
        {"id": "TXT", "variable": "TXT", "text": "开放题", "type": "text"},
    ]
    rows = [
        {
            "answers": {
                "A1": "only_one" if cj_err == "single_level_attr" else ("L1" if i % 2 == 0 else "L2"),
                "P": 20.0 if cj_err == "constant_price" else (15.0 + (i % 3) * 10.0),
                "Y": 3.5 + (i % 4) * 0.4,
                "TXT": PII_CANARY,
            },
            "visibility": {"A1": True, "P": True, "Y": True, "TXT": True},
        }
        for i in range(24)
    ]
    sb = build_inline_sandbox(title="cj-err", questions=questions, rows=rows, classification="actual")
    with pytest.raises(ValueError, match=match_re):
        if cj_err == "empty_attrs":
            sb.run_conjoint_wtp_analysis("Y", [], "P")
        elif cj_err == "overlapping_price_attr":
            sb.run_conjoint_wtp_analysis("Y", ["P"], "P")
        elif cj_err == "open_text_attr":
            sb.run_conjoint_wtp_analysis("Y", ["TXT"], "P")
        else:
            sb.run_conjoint_wtp_analysis("Y", ["A1"], "P")


# ==============================================================================
# 4. M15 Observational PSM (0.2*SD Caliper, |SMD| < 0.10 & Non-Causal ATT) (17 cases)
# ==============================================================================


@pytest.mark.parametrize(
    "psm_scenario",
    [
        "confounded_dgp_achieves_smd_lt_010_and_recovers_att",
        "string_treatment_codes_supported",
        "tight_caliper_triggers_limited_common_support",
        "with_replacement_matching_supported",
        "null_true_att_eliminates_spurious_selection_bias",
        "severe_imbalance_gt_020_flagged_when_unmatched_tail",
        "mild_imbalance_between_010_and_020_flagged",
        "module_level_rows_dispatcher_parity",
        "tool_registry_21_canonical_keys_preserved",
    ],
)
def test_psm_balance_analysis_caliper_smd_and_non_causal_att(psm_scenario: str) -> None:
    rng = random.Random(20261206)
    true_att = 0.0 if psm_scenario == "null_true_att_eliminates_spurious_selection_bias" else 1.10
    use_str_trt = psm_scenario == "string_treatment_codes_supported"
    raw_rows: list[dict[str, Any]] = []
    sb_rows: list[dict[str, Any]] = []

    if psm_scenario in ("severe_imbalance_gt_020_flagged_when_unmatched_tail", "mild_imbalance_between_010_and_020_flagged"):
        # Construct shifted treatment vs control covariate distributions under wide caliper so post-match |SMD| lands in target band
        shift = 0.85 if psm_scenario == "severe_imbalance_gt_020_flagged_when_unmatched_tail" else 0.34
        for idx in range(60):
            is_t = idx < 22
            c1 = (shift if is_t else 0.0) + (idx % 7) * 0.28 + rng.gauss(0.0, 0.12)
            c2 = (shift * 0.8 if is_t else 0.0) + ((idx // 3) % 5) * 0.25 + rng.gauss(0.0, 0.12)
            yv = 2.0 + 1.0 * (1.0 if is_t else 0.0) + 0.6 * c1 + 0.4 * c2 + rng.gauss(0.0, 0.15)
            rec = {"T": 1 if is_t else 0, "C1": round(c1, 4), "C2": round(c2, 4), "Y": round(yv, 4)}
            raw_rows.append(rec)
            sb_rows.append({"answers": rec, "visibility": {k: True for k in rec}})
        caliper_mult = 2.50
    else:
        # Realistic overlapping observational survey (n = 180: ~55 treated, ~125 controls for rich 1:1 common support)
        for idx in range(180):
            c1 = rng.gauss(0.0, 1.0)
            c2 = rng.gauss(0.0, 1.0)
            ps = 1.0 / (1.0 + math.exp(-(-0.85 + 0.95 * c1 + 0.75 * c2)))
            is_t = rng.random() < ps
            t_val: Any = ("treated" if is_t else "control") if use_str_trt else (1 if is_t else 0)
            yv = 3.0 + true_att * (1.0 if is_t else 0.0) + 1.25 * c1 + 0.95 * c2 + rng.gauss(0.0, 0.25)
            rec = {"T": t_val, "C1": round(c1, 4), "C2": round(c2, 4), "Y": round(yv, 4)}
            raw_rows.append(rec)
            sb_rows.append({
                "answers": {**rec, "OPEN_p": PII_CANARY},
                "visibility": {"T": True, "C1": True, "C2": True, "Y": True, "OPEN_p": True},
            })
        caliper_mult = 0.03 if psm_scenario == "tight_caliper_triggers_limited_common_support" else 0.20

    if psm_scenario == "module_level_rows_dispatcher_parity":
        res = run_psm_balance_analysis(raw_rows, "Y", "T", ["C1", "C2"], caliper_sd_mult=caliper_mult)
    else:
        questions = [
            {
                "id": "T",
                "variable": "T",
                "text": "助餐补贴参与状态",
                "type": "single" if use_str_trt else "number",
                "choices": [{"code": "control", "label": "对照组"}, {"code": "treated", "label": "处理组"}] if use_str_trt else [],
            },
            {"id": "C1", "variable": "C1", "text": "受访年龄标准化分", "type": "number"},
            {"id": "C2", "variable": "C2", "text": "独居慢病负担分", "type": "number"},
            {"id": "Y", "variable": "Y", "text": "营养改善评分", "type": "number"},
            {"id": "OPEN_p", "variable": "OPEN_p", "text": "开放隐私备注", "type": "text"},
        ]
        sb = build_inline_sandbox(title=f"psm-{psm_scenario}", questions=questions, rows=sb_rows, classification="actual")
        if psm_scenario == "tool_registry_21_canonical_keys_preserved":
            assert len(sb.tool_registry()) == 21
        res = sb.run_psm_balance_analysis(
            "Y",
            "T",
            ["C1", "C2"],
            positive_treatment_code="treated" if use_str_trt else None,
            caliper_sd_mult=caliper_mult,
            with_replacement=(psm_scenario == "with_replacement_matching_supported"),
        ).data
        assert any(r["method"] == "psm" for r in sb.export_registered_results())

    _assert_champion_prose_hygiene(res["summary"])
    _assert_champion_prose_hygiene(res["unobserved_confounding_note"])
    assert 0.0 <= res["common_support_pct"] <= 100.0
    assert res["matched_pairs"] >= 4

    if psm_scenario == "confounded_dgp_achieves_smd_lt_010_and_recovers_att":
        assert res["max_abs_smd_before"] > 0.40
        assert res["max_abs_smd_after"] < 0.10
        assert res["all_covariates_balanced_lt_010"] is True
        assert "PSM_COVARIATE_BALANCE_ACHIEVED" in res["diagnostics"]
        # Raw difference is heavily upward-biased (> 2.0), matched ATT recovers ~1.10
        assert res["raw_difference"] > 1.80
        assert res["att"] == pytest.approx(1.10, abs=0.25)
    elif psm_scenario == "null_true_att_eliminates_spurious_selection_bias":
        assert res["raw_difference"] > 0.80
        assert abs(res["att"]) < 0.30
    elif psm_scenario == "tight_caliper_triggers_limited_common_support":
        assert "PSM_LIMITED_COMMON_SUPPORT" in res["diagnostics"]
    elif psm_scenario == "severe_imbalance_gt_020_flagged_when_unmatched_tail":
        assert res["max_abs_smd_after"] > 0.20
        assert "PSM_SEVERE_IMBALANCE_SMD_GT_020" in res["diagnostics"]
    elif psm_scenario == "mild_imbalance_between_010_and_020_flagged":
        assert res["max_abs_smd_after"] >= 0.10
        assert "PSM_RESIDUAL_IMBALANCE_SMD_GE_010" in res["diagnostics"]


@pytest.mark.parametrize(
    ("psm_err", "err_regex"),
    [
        ("empty_covariates", "need_at_least_1_covariate_for_psm"),
        ("negative_caliper", "caliper_must_be_positive"),
        ("non_binary_treatment", "psm_requires_binary_treatment"),
        ("duplicate_var", "psm_variables_must_be_distinct"),
        ("too_few_rows", "insufficient_rows_for_psm"),
        ("too_few_treated", "insufficient_group_rows_for_psm"),
        ("disjoint_no_support", "no_common_support_matches_found"),
        ("open_text_covariate", "open_text_withheld_by_privacy_guard"),
    ],
)
def test_psm_balance_analysis_error_boundaries(psm_err: str, err_regex: str) -> None:
    n_rows = 10 if psm_err == "too_few_rows" else 30
    questions = [
        {"id": "T", "variable": "T", "text": "处理组", "type": "number"},
        {"id": "C1", "variable": "C1", "text": "协变量1", "type": "number"},
        {"id": "Y", "variable": "Y", "text": "结果", "type": "number"},
        {"id": "TXT", "variable": "TXT", "text": "开放文本", "type": "text"},
    ]
    rows: list[dict[str, Any]] = []
    for i in range(n_rows):
        if psm_err == "non_binary_treatment":
            t_v = 2
        elif psm_err == "too_few_treated":
            t_v = 1 if i < 3 else 0
        else:
            t_v = 1 if i < n_rows // 2 else 0
        c1_v = (100.0 + i if t_v == 1 else -100.0 - i) if psm_err == "disjoint_no_support" else float(i % 7)
        rows.append({
            "answers": {"T": t_v, "C1": c1_v, "Y": float(i) * 0.2, "TXT": PII_CANARY},
            "visibility": {"T": True, "C1": True, "Y": True, "TXT": True},
        })
    sb = build_inline_sandbox(title=f"psm-err-{psm_err}", questions=questions, rows=rows, classification="actual")
    with pytest.raises(ValueError, match=err_regex):
        if psm_err == "empty_covariates":
            sb.run_psm_balance_analysis("Y", "T", [])
        elif psm_err == "negative_caliper":
            sb.run_psm_balance_analysis("Y", "T", ["C1"], caliper_sd_mult=-0.1)
        elif psm_err == "duplicate_var":
            sb.run_psm_balance_analysis("Y", "T", ["T"])
        elif psm_err == "open_text_covariate":
            sb.run_psm_balance_analysis("Y", "T", ["TXT"])
        elif psm_err == "disjoint_no_support":
            sb.run_psm_balance_analysis("Y", "T", ["C1"], caliper_sd_mult=0.05)
        else:
            sb.run_psm_balance_analysis("Y", "T", ["C1"])
