"""Permanent CI Guard #43 (CI-BE-43): Fieldwork Cleaning, SAV Handoff & Grand-Finals Guidance Guard.

Verifies Wave 34 Pillar 4B backend guarantees across `survey_import.py` and `skill_guidance.py`:
1. Wire-schema preservation on default `parse_sav_bytes(...)` (`survey-import/sav-v1` exact 11 keys)
   plus opt-in disposable-worker `parse_sav_with_fieldwork_qc(...)` (`survey-import-qc/v1`).
2. Automatic row-level straight-lining (`SD = 0`) detection across Likert/attitude scale columns
   while excluding `None`, discrete `userMissingValues`, and ranged `userMissingRanges`.
3. Latent construct `>= 3` indicator CFA identification readiness, reverse-coding (`k + 1 - X`)
   and inverted-polarity detection, and explicit anti-mean-imputation warning on ordinal Likert data.
4. Smart fieldwork column handoff across SPSS `.sav`, Wenjuanxing, and Credamo export headers.
5. `skill_guidance.py` Grand-Finals Chapter 4–6 & Appendix writing contracts across all 38 nodes
   (`34` report nodes + `4` independent appendix volume nodes): `>= 15.0%` Yearbook post-stratification
   with Kish `n_eff` & `Deff_w = 1 + CV^2`, `Bootstrap 5000` mediation (`c / c' / a×b` & masking),
   and multi-model PK benchmark (`二元 Logistic 回归（解释基线）` vs `随机森林` / `梯度提升树`).
"""
from __future__ import annotations

import json
from pathlib import Path
import re

import pandas as pd
import pyreadstat
import pytest

from multi_agent import skill_guidance
from multi_agent.agents.contracts import AgentRole
from multi_agent.agents.survey_agent.tools import survey_import as sav
from multi_agent.agents.writing_agent.services import full_report_section as report

FORBIDDEN_BRACKETS_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
PRIVATE_TECH_JARGON_RE = re.compile(
    r"(?:ReAct|EpistemicGraph|\bDAG\b|有向图|算子|沙盒|BYOK|Bento|Atypica|本地开发密钥|离线演示引擎|提示词|大模型)"
)
RAW_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*(?:0\.0+|\.00+)(?![0-9])")

EXACT_SAV_V1_WIRE_KEYS = frozenset(
    {
        "schema",
        "format",
        "parser",
        "sourceSha256",
        "bytes",
        "rowCount",
        "columnCount",
        "fileEncoding",
        "columns",
        "rows",
        "cleanup",
    }
)

ALL_38_REPORT_AND_APPENDIX_NODES: tuple[str, ...] = tuple(
    sorted(set(report.ALL_SECTION_NODES) | set(skill_guidance.APPENDIX_SECTION_NODES))
)


def _write_sav_bytes(tmp_path: Path, frame: pd.DataFrame, **kwargs) -> bytes:
    sav_path = tmp_path / "fieldwork-sample.sav"
    pyreadstat.write_sav(frame, str(sav_path), **kwargs)
    raw = sav_path.read_bytes()
    sav_path.unlink(missing_ok=True)
    return raw


def _likert_5_labels(*, inverted: bool = False) -> dict[int, str]:
    if inverted:
        return {1: "非常满意", 2: "比较满意", 3: "一般", 4: "不太满意", 5: "非常不满意", 99: "拒答"}
    return {1: "非常不满意", 2: "不太满意", 3: "一般", 4: "比较满意", 5: "非常满意", 99: "拒答"}


@pytest.mark.asyncio
async def test_default_parse_sav_bytes_preserves_exact_11_wire_keys_and_qc_opt_in_attaches_summary(
    tmp_path: Path,
) -> None:
    frame = pd.DataFrame(
        {
            "gender": [1.0, 2.0, 1.0, 2.0, 1.0],
            "SQ_1": [5.0, 4.0, 3.0, 2.0, 5.0],
            "SQ_2": [5.0, 5.0, 3.0, 4.0, 4.0],
            "SQ_3_R": [5.0, 2.0, 3.0, 4.0, float("nan")],
            "TR_1": [5.0, 4.0, 99.0, 3.0, 4.0],
            "TR_2": [5.0, 3.0, 99.0, 5.0, 2.0],
        }
    )
    raw = _write_sav_bytes(
        tmp_path,
        frame,
        column_labels={
            "gender": "1.您的性别",
            "SQ_1": "服务感知_出餐速度满意度",
            "SQ_2": "服务感知_餐品温控满意度",
            "SQ_3_R": "服务感知_取餐流程繁琐复杂（反向题）",
            "TR_1": "数字信任_信息公开透明度",
            "TR_2": "数字信任_补贴结算准确度",
        },
        variable_value_labels={
            "gender": {1: "男", 2: "女"},
            "SQ_1": _likert_5_labels(),
            "SQ_2": _likert_5_labels(),
            "SQ_3_R": _likert_5_labels(),
            "TR_1": _likert_5_labels(),
            "TR_2": _likert_5_labels(),
        },
        missing_ranges={"TR_1": [99], "TR_2": [99]},
        variable_measure={
            "gender": "nominal",
            "SQ_1": "ordinal",
            "SQ_2": "ordinal",
            "SQ_3_R": "ordinal",
            "TR_1": "ordinal",
            "TR_2": "ordinal",
        },
    )
    scratch = tmp_path / "sav-scratch"

    wire_only = await sav.parse_sav_bytes(raw, temp_root=scratch)
    assert set(wire_only.keys()) == EXACT_SAV_V1_WIRE_KEYS
    assert not list(scratch.glob("sav-*"))

    with_qc = await sav.parse_sav_with_fieldwork_qc(raw, temp_root=scratch)
    assert set(with_qc.keys()) == EXACT_SAV_V1_WIRE_KEYS | {"qualitySummary"}
    assert not list(scratch.glob("sav-*"))

    qc = with_qc["qualitySummary"]
    assert qc["schema"] == "survey-import-qc/v1"
    assert qc["rowCount"] == 5 and qc["columnCount"] == 6
    assert qc["scaleColumnCount"] == 5
    assert qc["ordinalColumnCount"] == 5
    # Row 0 answered [5,5,5,5,5]; Row 2 answered [3,3,3] with TR_1=99 & TR_2=99 excluded as user-missing!
    assert qc["straightlining"]["straightliningRowIndices"] == [0, 2]
    assert qc["straightlining"]["straightliningRowCount"] == 2
    assert qc["straightlining"]["straightliningRatePct"] == 40.0

    readiness = qc["constructReadiness"]
    by_construct = {c["construct"]: c for c in readiness["constructs"]}
    assert by_construct["服务感知"]["itemCount"] == 3
    assert by_construct["服务感知"]["cfaIdentifiable"] is True
    assert by_construct["服务感知"]["reverseCodingItems"] == ["SQ_3_R"]
    assert by_construct["数字信任"]["itemCount"] == 2
    assert by_construct["数字信任"]["cfaIdentifiable"] is False
    assert readiness["underidentifiedConstructs"] == ["数字信任"]
    assert readiness["allConstructsCfaReady"] is False

    miss = qc["missingnessAndImputation"]
    assert miss["forbidMeanImputationOnOrdinal"] is True
    assert set(miss["ordinalColumnsWithMissing"]) == {"SQ_3_R", "TR_1", "TR_2"}
    assert any("严禁采用邻近行均值或算术均值插补" in w for w in qc["warnings"])
    for warning_text in qc["warnings"]:
        assert not FORBIDDEN_BRACKETS_RE.search(warning_text)
        assert not PRIVATE_TECH_JARGON_RE.search(warning_text)


@pytest.mark.parametrize(
    "case_id,rows,expected_flagged,expected_uniform",
    [
        (
            "all_fives_and_all_ones_flagged",
            [[5, 5, 5, 5], [1, 1, 1, 1], [4, 5, 3, 4]],
            [0, 1],
            {0: 5, 1: 1},
        ),
        (
            "user_missing_99_and_ranged_missing_95_99_excluded_before_sd",
            [[4, 4, 4, 99], [2, 2, 2, 97], [2, 3, 2, 99]],
            [0, 1],
            {0: 4, 1: 2},
        ),
        (
            "fewer_than_three_substantive_answers_not_falsely_flagged",
            [[5, 5, None, 99], [3, None, None, 98], [3, 3, 3, None]],
            [2],
            {2: 3},
        ),
        (
            "subtle_variance_not_flagged",
            [[3, 3, 3, 4], [2, 2, 1, 2], [5, 4, 5, 5]],
            [],
            {},
        ),
        (
            "float_midpoint_straightlining_flagged",
            [[3.5, 3.5, 3.5, 3.5], [3.5, 4.0, 3.5, 3.5]],
            [0],
            {0: 3.5},
        ),
        (
            "empty_rows_safe_zero_rate",
            [],
            [],
            {},
        ),
    ],
)
def test_detect_straightlining_rows_precision_and_missing_exclusion(
    case_id: str,
    rows: list[list[float | int | None]],
    expected_flagged: list[int],
    expected_uniform: dict[int, float | int],
) -> None:
    assert case_id
    columns = [
        {
            "name": f"Q6_{idx}",
            "label": f"满意度题项{idx}",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"等级{k}"} for k in range(1, 6)],
            "userMissingValues": [99.0],
            "userMissingRanges": [{"lo": 95.0, "hi": 98.0}],
            "dateEncoding": None,
            "systemMissingCount": 0,
        }
        for idx in range(1, 5)
    ]
    res = sav.detect_straightlining_rows(rows, columns)
    assert res["straightliningRowIndices"] == expected_flagged
    assert res["straightliningRowCount"] == len(expected_flagged)
    assert res["uniformValuesByRow"] == expected_uniform


@pytest.mark.parametrize("bad_min", [True, False, 0, 1, -3, 2.5, "3"])
def test_detect_straightlining_and_cfa_reject_invalid_thresholds(bad_min: object) -> None:
    with pytest.raises(ValueError):
        sav.detect_straightlining_rows([], [], min_answered_items=bad_min)  # type: ignore[arg-type]
    with pytest.raises(ValueError):
        sav.diagnose_construct_cfa_readiness([], min_items=bad_min)  # type: ignore[arg-type]


@pytest.mark.parametrize(
    "construct_map,expected_ready,expected_under,expected_single",
    [
        (
            {"感知有用性": ["PU1", "PU2", "PU3"], "感知易用性": ["PEOU1", "PEOU2", "PEOU3", "PEOU4_R"]},
            True,
            [],
            [],
        ),
        (
            {"感知有用性": ["PU1", "PU2", "PU3"], "主观规范": ["SN1", "SN2"]},
            False,
            ["主观规范"],
            [],
        ),
        (
            {"总体复购": ["RI1"]},
            False,
            ["总体复购"],
            ["总体复购"],
        ),
        (
            {"缺失列构念": ["PU1", "PU2", "NON_EXISTENT_COL"]},
            False,
            ["缺失列构念"],
            [],
        ),
    ],
)
def test_diagnose_construct_cfa_readiness_three_indicator_rule_and_reverse_items(
    construct_map: dict[str, list[str]],
    expected_ready: bool,
    expected_under: list[str],
    expected_single: list[str],
) -> None:
    cols = [
        {
            "name": code,
            "label": "易用性反向测项（感到困难）" if code.endswith("_R") else f"量表题_{code}",
            "measurement": "ordinal",
            "valueLabels": [
                {"value": float(v), "label": lbl}
                for v, lbl in _likert_5_labels(inverted=(code == "PU2")).items()
                if v != 99
            ],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        }
        for code in ("PU1", "PU2", "PU3", "PEOU1", "PEOU2", "PEOU3", "PEOU4_R", "SN1", "SN2", "RI1")
    ]
    report_out = sav.diagnose_construct_cfa_readiness(cols, construct_map=construct_map)
    assert report_out["cfaMinItemsRequired"] == 3
    assert report_out["allConstructsCfaReady"] is expected_ready
    assert report_out["underidentifiedConstructs"] == expected_under
    assert report_out["singleItemConstructs"] == expected_single
    for item in report_out["constructs"]:
        assert not FORBIDDEN_BRACKETS_RE.search(item["recommendation"])
        assert not PRIVATE_TECH_JARGON_RE.search(item["recommendation"])
        if item["construct"] == "感知易用性":
            assert item["reverseCodingItems"] == ["PEOU4_R"]
        if item["construct"] == "感知有用性" and "PU2" in item["items"]:
            assert "PU2" in item["reverseCodingItems"]


def test_polarity_inversion_recode_formula_and_demographic_date_exclusion() -> None:
    columns = [
        {
            "name": "respondent_id",
            "label": "受访者编号",
            "measurement": "scale",
            "valueLabels": [],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        },
        {
            "name": "submit_time",
            "label": "提交时间",
            "measurement": "scale",
            "valueLabels": [],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": {"kind": "date-time", "unit": "seconds", "epoch": "1582-10-14T00:00:00", "timezone": None},
            "systemMissingCount": 0,
        },
        {
            "name": "SAT_INV",
            "label": "整体助餐体验评价",
            "measurement": "ordinal",
            "valueLabels": [
                {"value": 1.0, "label": "非常满意"},
                {"value": 2.0, "label": "比较满意"},
                {"value": 3.0, "label": "一般"},
                {"value": 4.0, "label": "不太满意"},
                {"value": 5.0, "label": "非常不满意"},
            ],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        },
        {
            "name": "TRUST_7_REV",
            "label": "平台隐私条款难以理解",
            "measurement": "ordinal",
            "valueLabels": [
                {"value": float(k), "label": lbl}
                for k, lbl in zip(
                    range(1, 8),
                    ("完全不同意", "不同意", "较不同意", "中立", "较同意", "同意", "完全同意"),
                )
            ],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        },
    ]
    rows = [[1001, 13980000000.0, 2.0, 6.0], [1002, 13980000100.0, 4.0, 2.0]]
    inferred = sav.infer_likert_and_scale_columns(columns, rows)
    assert [c["name"] for c in inferred] == ["SAT_INV", "TRUST_7_REV"]
    assert inferred[0]["polarityInverted"] is True
    assert inferred[0]["reverseRecodeFormula"] == "X_rev = 6 - X"
    assert inferred[1]["needsReverseCoding"] is True
    assert inferred[1]["reverseRecodeFormula"] == "X_rev = 8 - X"


def test_four_stage_cleaning_funnel_and_smart_column_handoff_across_platforms() -> None:
    columns = [
        {
            "name": "v1",
            "label": "1.您的年龄段",
            "measurement": "ordinal",
            "valueLabels": [{"value": 1.0, "label": "18-29岁"}, {"value": 2.0, "label": "30-49岁"}],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        },
        {
            "name": "Q5_1",
            "label": "Q5_1：智慧助餐餐品口味满意度",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"{k}分"} for k in range(1, 6)],
            "userMissingValues": [99.0],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 1,
        },
        {
            "name": "Q5_2",
            "label": "5.2 配送准时性评价",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"{k}分"} for k in range(1, 6)],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 1,
        },
        {
            "name": "Q5_3",
            "label": "Q5_3 助餐价格合理性感知",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"{k}分"} for k in range(1, 6)],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 1,
        },
        {
            "name": "custom_unmapped",
            "label": "设备蓝牙固件号",
            "measurement": "nominal",
            "valueLabels": [],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 1,
        },
    ]
    rows = [
        [1.0, 4.0, 5.0, 4.0, "v2.1"],       # clean row
        [2.0, 3.0, 3.0, 3.0, "v2.1"],       # stage 2: straight-lining SD = 0 across Q5_1..Q5_3
        [1.0, 8.0, 4.0, 5.0, "v2.1"],       # stage 3: out-of-scale cell 8.0 > 5.0
        [None, None, None, None, ""],       # stage 1: > 50% missing row
        [2.0, 99.0, 4.0, 5.0, "v2.2"],      # clean row with declared user-missing on Q5_1
    ]
    questionnaire_items = [
        {"id": "q1", "title": "您的年龄段"},
        {"id": "Q5_1", "title": "智慧助餐餐品口味满意度"},
        {"id": "q5_2", "title": "智慧助餐配送准时性评价"},
        {"id": "item_price", "title": "助餐价格合理性感知"},
    ]
    decoded = {"columns": columns, "rows": rows}
    qc = sav.build_fieldwork_import_quality_summary(
        decoded,
        construct_map={"助餐服务质量": ["Q5_1", "Q5_2", "Q5_3"]},
        questionnaire_items=questionnaire_items,
    )

    funnel = qc["fourStageCleaningFunnel"]
    assert funnel["stage1HighMissingRows"] == 1
    assert funnel["stage2StraightliningSdZeroRows"] == 1
    assert funnel["stage3OutOfScaleRows"] == 1
    assert funnel["stage3OutOfScaleCells"] == 1
    assert funnel["stage4CleanRetainedRows"] == 2
    assert funnel["effectiveRetentionPct"] == 40.0

    handoff = {item["column"]: item for item in qc["columnHandoffSuggestions"]}
    assert handoff["v1"]["suggestedQuestionId"] == "q1"
    assert handoff["v1"]["confidence"] in {"high", "medium"}
    assert handoff["Q5_1"]["suggestedQuestionId"] == "Q5_1"
    assert handoff["Q5_1"]["confidence"] == "high"
    assert handoff["Q5_2"]["suggestedQuestionId"] == "q5_2"
    assert handoff["Q5_3"]["suggestedQuestionId"] == "item_price"
    assert handoff["custom_unmapped"]["suggestedQuestionId"] is None
    assert handoff["custom_unmapped"]["confidence"] == "unmatched"
    assert all(item["requiresHumanConfirmation"] is True for item in handoff.values())


def test_skill_guidance_grand_finals_constants_and_role_addenda() -> None:
    assert skill_guidance.NATIONAL_AWARD_YEARBOOK_DEVIATION_WARN_PCT == 15.0
    assert skill_guidance.NATIONAL_AWARD_KISH_DEFF_W_FORMULA == "Deff_w = 1 + CV^2"
    assert skill_guidance.NATIONAL_AWARD_CFA_MIN_INDICATORS == 3
    assert skill_guidance.NATIONAL_AWARD_BOOTSTRAP_RESAMPLES == 5000
    assert skill_guidance.NATIONAL_AWARD_MULTIMODEL_PK_MODELS == (
        "二元 Logistic 回归（解释基线）",
        "随机森林",
        "梯度提升树",
    )
    assert set(skill_guidance.NATIONAL_AWARD_MULTIMODEL_PK_METRICS) == {
        "AUC",
        "宏平均 F1",
        "准确率",
        "Brier 误差",
        "五折交叉验证均值±SD",
    }

    for role in (AgentRole.SURVEY, AgentRole.DATA, AgentRole.WRITING, AgentRole.REVIEWER):
        rendered = skill_guidance.role_corpus_guidance(role)
        assert "15.0%" in rendered and "Deff_w" in rendered
        assert not FORBIDDEN_BRACKETS_RE.search(skill_guidance.ROLE_NATIONAL_AWARD_ADDENDUM[role])
        assert not PRIVATE_TECH_JARGON_RE.search(skill_guidance.ROLE_NATIONAL_AWARD_ADDENDUM[role])

    for role in (AgentRole.DATA, AgentRole.WRITING):
        rendered = skill_guidance.role_corpus_guidance(role)
        assert "Bootstrap 5000" in rendered
        assert "a×b" in rendered and "遮掩效应" in rendered
        assert "二元 Logistic 回归（解释基线）" in rendered
        assert "随机森林" in rendered and "梯度提升树" in rendered
        assert "Brier 误差" in rendered

    with pytest.raises(ValueError):
        skill_guidance.section_grand_finals_guidance("   ")
    with pytest.raises(KeyError):
        skill_guidance.section_grand_finals_guidance("unknown.nonexistent_node")


@pytest.mark.parametrize("node_id", ALL_38_REPORT_AND_APPENDIX_NODES)
def test_all_38_report_and_appendix_nodes_have_clean_grand_finals_guidance(node_id: str) -> None:
    assert len(ALL_38_REPORT_AND_APPENDIX_NODES) == 38
    guidance = skill_guidance.section_grand_finals_guidance(node_id)
    assert isinstance(guidance, str) and len(guidance) >= 40
    assert not FORBIDDEN_BRACKETS_RE.search(guidance)
    assert not PRIVATE_TECH_JARGON_RE.search(guidance)
    assert not RAW_ZERO_P_RE.search(guidance)

    if node_id in ("data.pilot", "data.cleaning", "data.testing", "sample.profile"):
        assert "15.0%" in guidance and "Deff_w = 1 + CV^2" in guidance and "SD = 0" in guidance
    if node_id == "drivers.model":
        assert "Bootstrap 5000" in guidance and "a×b" in guidance and "遮掩效应" in guidance
        assert "二元 Logistic 回归（解释基线）" in guidance and "Brier 误差" in guidance
    if node_id in skill_guidance.APPENDIX_SECTION_NODES:
        assert "<= 65 页" in guidance and "独立附录分卷" in guidance
        assert "Deff_w = 1 + CV^2" in guidance and "Cohen's κ > 0.80" in guidance


@pytest.mark.parametrize(
    "value,expected_missing",
    [
        (None, False),
        (True, False),
        (False, False),
        (99, True),
        (99.0, True),
        (-9.0, True),
        (95.0, True),
        (96.5, True),
        (98.0, True),
        (5.0, False),
        ("NA", True),
        ("正常作答", False),
    ],
)
def test_is_user_missing_value_handles_discrete_ranged_string_and_boolean_types(
    value: object,
    expected_missing: bool,
) -> None:
    col_spec = {
        "userMissingValues": [99.0, -9.0, "NA"],
        "userMissingRanges": [{"lo": 95.0, "hi": 98.0}],
    }
    assert sav.is_user_missing_value(value, col_spec) is expected_missing


def test_auto_construct_grouping_without_explicit_map_supports_label_and_variable_prefixes() -> None:
    cols = [
        {
            "name": f"PU{idx}",
            "label": f"感知有用性题{idx}",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"{k}分"} for k in range(1, 6)],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        }
        for idx in (1, 2, 3)
    ] + [
        {
            "name": f"Q8_{idx}",
            "label": f"8.{idx} 社区嵌入：邻里互助信任度{idx}",
            "measurement": "ordinal",
            "valueLabels": [{"value": float(k), "label": f"{k}分"} for k in range(1, 6)],
            "userMissingValues": [],
            "userMissingRanges": [],
            "dateEncoding": None,
            "systemMissingCount": 0,
        }
        for idx in (1, 2)
    ]
    auto_diag = sav.diagnose_construct_cfa_readiness(cols)
    by_name = {c["construct"]: c for c in auto_diag["constructs"]}
    assert by_name["PU"]["itemCount"] == 3 and by_name["PU"]["cfaIdentifiable"] is True
    assert by_name["社区嵌入"]["itemCount"] == 2 and by_name["社区嵌入"]["cfaIdentifiable"] is False
    assert auto_diag["underidentifiedConstructs"] == ["社区嵌入"]


@pytest.mark.parametrize(
    "raw_col_name,raw_col_label,expected_qid,expected_conf",
    [
        ("Ｑ０５_１", "５.１ 社区助餐餐品营养均衡度", "q5_1", "high"),
        ("v_price", "第6题：每餐自付定价可接受度", "item_price_accept", "high"),
        ("Q12", "12. 数字化终端字体清晰度", "Q12", "high"),
        ("Q09", "9. 完全变更后的无关题干文案", "q9", "low"),
        ("misc_device_tag", "浏览器内核标识", None, "unmatched"),
    ],
)
def test_suggest_fieldwork_column_handoff_nfkc_and_confidence_tiers(
    raw_col_name: str,
    raw_col_label: str,
    expected_qid: str | None,
    expected_conf: str,
) -> None:
    questionnaire = [
        {"id": "q5_1", "title": "社区助餐餐品营养均衡度"},
        {"id": "item_price_accept", "title": "每餐自付定价可接受度"},
        {"id": "Q12", "title": "数字化终端字体清晰度"},
        {"id": "q9", "title": "补贴申领便捷性评价"},
    ]
    out = sav.suggest_fieldwork_column_handoff(
        [{"name": raw_col_name, "label": raw_col_label}],
        questionnaire,
    )
    assert len(out) == 1
    assert out[0]["suggestedQuestionId"] == expected_qid
    assert out[0]["confidence"] == expected_conf
    assert out[0]["requiresHumanConfirmation"] is True
    assert not FORBIDDEN_BRACKETS_RE.search(out[0]["reason"])

