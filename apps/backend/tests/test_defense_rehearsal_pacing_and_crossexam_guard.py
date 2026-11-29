"""Permanent CI Guard #58 (CI-BE-58): 10-Minute (600s) Defense Rehearsal Pacing & Two-Tier Cross-Examination Guard (Wave 40).

Comprehensively verifies across `multi_agent/defense_rehearsal_rules.py`,
`multi_agent/roadshow_defense_rules.py`, and frontend counterparts
(`apps/frontend/lib/defense-rehearsal-simulator.ts` & `apps/frontend/lib/agent/rich-study.ts`):
1. Pure-stdlib zero cross-role import isolation (`test_architecture.py` compliance) and 100% academic
   hygiene (`0` forbidden brackets, `0` non-math `{}`, `0` `#RRGGBB`, `0` `Q/A`, `0` `p=0.0`/`p=0.000`,
   spaced statistical symbols, `0` raw cluster codes, `0` private tech jargon).
2. 10-Slide `600s` Golden Pacing Allocator (`35+50+65+55+85+65+60+75+65+45 = 600s`), largest-remainder
   arbitrary-budget exact-sum invariants, and per-slide speech-rate diagnostics (`210–240` comfort band,
   `> 260` over-speed warning, `< 150` sparse warning).
3. Duplicate question-prefix stripper (`strip_duplicate_question_prefix`) preventing `评委高频追问 · 评委高频追问：`
   double headers, plus 6 two-tier judge cross-examination chains (`sampling_frame_bias`,
   `psychometric_discriminant_validity`, `oster_unobserved_confounding`, `cross_sectional_causal_restraint`,
   `thirty_day_pilot_stoploss`, `ai_transparency_and_provenance`).
4. Adversarial pack audit (`audit_defense_rehearsal_pack`) across all 6 rule codes, backward-compatible
   `roadshow_defense_rules.py` collaborative entry points, and live Node cross-stack parity across all 4
   flagship `rich-study.ts` studies (`>= 105` collected pytest cases).
"""
from __future__ import annotations

import ast
from copy import deepcopy
from functools import lru_cache
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any

import pytest

from multi_agent import defense_rehearsal_rules as drr, roadshow_defense_rules as rdr

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_NON_MATH_BRACE_RE = re.compile(r"[{}]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*(?:0(?:\.0+)?|\.00+)(?![0-9.])")


def _glue(a: str, b: str) -> str:
    return f"{a}{b}"


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')}|{_glue('Ben', 'to')})\b"
    rf"|\b{_glue('Tra', 'ck')}\s*[12]\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}|{_glue('提示', '词')}|{_glue('大模', '型')}|{_glue('兜', '底')}",
    re.IGNORECASE,
)


def _make_grand_finals_report_fixture(*, simulated: bool = False) -> dict[str, Any]:
    return {
        "title": "温饱之上更求暖心——城市社区老年助餐服务供需错配与复购机制调查研究",
        "subtitle": "基于六城区多阶段抽样、潜变量区分效度与 Oster 稳健性边界的实证分析",
        "quality": {
            "results": [
                {
                    "id": "r1",
                    "title": "表 4-1 样本人口特征与代表性检验",
                    "n": 618,
                    "total": 668,
                    "classification": "simulated" if simulated else "empirical",
                },
                {
                    "id": "r2",
                    "title": "表 5-2 回归归因与 Oster 未观测混淆稳健性检验",
                    "n": 618,
                    "total": 618,
                    "classification": "simulated" if simulated else "empirical",
                },
            ]
        },
        "report": [
            {
                "id": "s-abs",
                "title": "摘要",
                "body": (
                    "本研究采用多阶段分层不等概率抽样（设计效应 Deff = 1.38）回收有效样本 n = 618 份，"
                    "正式量表 Cronbach's α = 0.892，聚合效度 AVE = 0.64，异质单质比 HTMT = 0.71。"
                    + ("本轮含教学模拟演练数据说明。" if simulated else "")
                ),
            },
            {
                "id": "s-model",
                "title": "五、核心归因机制与稳健性检验",
                "body": (
                    "二元 Logistic 回归显示保温准点率优势比 OR = 2.41（p < 0.0001），"
                    "Oster 未观测混淆选择比阈值 |δ*| = 1.68，1%–99% 双侧缩尾四规格方向一致率达 100%。"
                ),
            },
        ],
    }


# ---------------------------------------------------------------------------
# Suite 1: Pure-Stdlib Isolation, Constants & 10-Slide `600s` Allocator (24 Cases)
# ---------------------------------------------------------------------------


def test_defense_rehearsal_rules_pure_stdlib_zero_cross_role_imports() -> None:
    src_path = BACKEND_SRC / "multi_agent" / "defense_rehearsal_rules.py"
    raw = src_path.read_text(encoding="utf-8")
    tree = ast.parse(raw, filename=str(src_path))
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            imported.append(node.module or "")
    forbidden_roots = {"evix_api", "application", "features", "fastapi", "starlette", "multi_agent", "shared"}
    for mod in imported:
        assert mod.split(".")[0] not in forbidden_roots, f"Unexpected non-stdlib import -> {mod}"
    assert not _FORBIDDEN_BRACKETS_RE.search(raw)


def test_rehearsal_schema_and_golden_600s_constants() -> None:
    assert drr.DEFENSE_REHEARSAL_SCHEMA == "DefenseRehearsalPack/v1"
    assert drr.DEFENSE_REHEARSAL_AUDIT_SCHEMA == "DefenseRehearsalAudit/v1"
    assert drr.DEFENSE_REHEARSAL_EDITION == "第十七届"
    assert drr.DEFENSE_REHEARSAL_TOTAL_SECONDS == 600
    assert drr.DEFENSE_REHEARSAL_SLIDE_COUNT == 10
    assert drr.DEFENSE_COMFORT_CPM_RANGE == (210, 240)
    assert drr.DEFENSE_MAX_CPM_WARN == 260
    assert drr.DEFENSE_MIN_CPM_WARN == 150
    assert drr.DEFENSE_SLIDE_BODY_WALL_MAX_VISIBLE_CHARS == 280
    assert drr.DEFENSE_REHEARSAL_HANDCARD_FILENAME == "05_总决赛10分钟陈述计时手卡与二阶追问预案.md"
    assert drr.REHEARSAL_SLIDE_BUDGET_SECONDS == (35, 50, 65, 55, 85, 65, 60, 75, 65, 45)
    assert sum(drr.REHEARSAL_SLIDE_BUDGET_SECONDS) == 600
    assert drr.REHEARSAL_SLIDE_STAGE_IDS == rdr.ROADSHOW_STAGE_IDS
    assert drr.DEFENSE_CROSSEXAM_DIMENSION_IDS == (
        "sampling_frame_bias",
        "psychometric_discriminant_validity",
        "oster_unobserved_confounding",
        "cross_sectional_causal_restraint",
        "thirty_day_pilot_stoploss",
        "ai_transparency_and_provenance",
    )
    assert len(drr.DEFENSE_REHEARSAL_AUDIT_RULE_CODES) == 6


@pytest.mark.parametrize(
    ("slide_idx", "expected_stage_id", "expected_sec"),
    [(i, drr.REHEARSAL_SLIDE_STAGE_IDS[i], drr.REHEARSAL_SLIDE_BUDGET_SECONDS[i]) for i in range(10)],
    ids=[f"slide_pacing_{i + 1:02d}_{drr.REHEARSAL_SLIDE_STAGE_IDS[i]}" for i in range(10)],
)
def test_default_rehearsal_pack_per_slide_comfort_zone_and_hygiene(
    slide_idx: int,
    expected_stage_id: str,
    expected_sec: int,
) -> None:
    pack = drr.build_defense_rehearsal_pack(_make_grand_finals_report_fixture())
    assert pack["totalAllocatedSeconds"] == 600
    assert pack["pacingSummary"]["pacingReady"] is True
    assert pack["pacingSummary"]["comfortSlideCount"] == 10
    assert pack["pacingSummary"]["overSpeedSlideCount"] == 0
    assert pack["pacingSummary"]["underSpeedSlideCount"] == 0

    st = pack["slideTimings"][slide_idx]
    assert st["slideIndex"] == slide_idx + 1
    assert st["stageId"] == expected_stage_id
    assert st["allocatedSeconds"] == expected_sec
    assert st["inComfortZone"] is True, f"Slide {slide_idx + 1} outside 210–240 comfort band -> {st}"
    assert 210 <= st["estimatedCpm"] <= 240
    assert st["pacingStatus"] == "optimal"
    assert st["wallOfTextWarning"] is False
    for txt in (st["stageLabel"], st["slideTitle"], st["oralScript"], st["coachingTip"]):
        assert _CJK_RE.search(txt)
        assert not _FORBIDDEN_BRACKETS_RE.search(txt)
        assert not _NON_MATH_BRACE_RE.search(txt)
        assert not _HEX_COLOR_RE.search(txt)
        assert not _ZERO_P_RE.search(txt)
        assert not _PRIVATE_JARGON_RE.search(txt)


@pytest.mark.parametrize(
    ("case_id", "total_sec", "weights", "expected_sum"),
    [
        ("default_600", 600, None, 600),
        ("uniform_600", 600, [1] * 10, 600),
        ("compact_480", 480, None, 480),
        ("nine_min_540", 540, None, 540),
        ("twelve_min_720", 720, None, 720),
        ("fifteen_min_900", 900, None, 900),
        ("five_min_300", 300, None, 300),
        ("prime_seconds_607", 607, [3, 4, 5, 4, 7, 5, 5, 6, 5, 3], 607),
        ("empirical_heavy", 600, [2, 3, 6, 6, 12, 8, 6, 7, 6, 4], 600),
        ("extreme_spike_center", 600, [1, 1, 1, 1, 40, 1, 1, 1, 1, 1], 600),
        ("zero_and_negative_weights_clamped", 600, [0, -5, 2, 3, 5, 4, 3, 4, 3, 2], 600),
        ("sub_minimum_total_clamped_to_100", 40, None, 100),
    ],
)
def test_allocate_ten_slide_pacing_exact_sum_invariants(
    case_id: str,
    total_sec: int,
    weights: list[int] | None,
    expected_sum: int,
) -> None:
    assert case_id
    alloc = drr.allocate_ten_slide_pacing(total_sec, weights)
    assert len(alloc) == 10
    assert sum(alloc) == expected_sum
    assert all(isinstance(x, int) and x >= 10 for x in alloc)


# ---------------------------------------------------------------------------
# Suite 2: Speech-Rate Diagnostics, Prefix Dedup & Prose Sanitizer (28 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("case_id", "char_count", "seconds", "expected_status", "expected_comfort"),
    [
        ("empty_script_sparse", 0, 60, "too_sparse", False),
        ("boundary_148_sparse", 148, 60, "too_sparse", False),
        ("boundary_150_safe_low", 150, 60, "optimal", False),
        ("boundary_185_safe_pre_comfort", 185, 60, "optimal", False),
        ("boundary_210_comfort_low", 210, 60, "optimal", True),
        ("center_225_comfort_mid", 225, 60, "optimal", True),
        ("boundary_240_comfort_high", 240, 60, "optimal", True),
        ("boundary_258_safe_high", 258, 60, "optimal", False),
        ("boundary_262_over_speed", 262, 60, "too_fast", False),
        ("extreme_420_over_speed_30s", 210, 30, "too_fast", False),
    ],
)
def test_diagnose_slide_speech_rate_zones(
    case_id: str,
    char_count: int,
    seconds: int,
    expected_status: str,
    expected_comfort: bool,
) -> None:
    assert case_id
    script = "实" * char_count
    diag = drr.diagnose_slide_speech_rate(script, seconds)
    assert diag["scriptChars"] == char_count
    assert diag["pacingStatus"] == expected_status
    assert diag["inComfortZone"] is expected_comfort
    assert _CJK_RE.search(diag["coachingTip"])
    assert not _FORBIDDEN_BRACKETS_RE.search(diag["coachingTip"])


@pytest.mark.parametrize(
    ("case_id", "raw_q", "expected_clean"),
    [
        (
            "double_dot_prefix_bug",
            "评委高频追问 · 评委高频追问：你们的对策如何落地采纳？",
            "你们的对策如何落地采纳？",
        ),
        (
            "single_colon_prefix",
            "评委高频追问：抽样框偏差如何校准？",
            "抽样框偏差如何校准？",
        ),
        (
            "predicted_and_first_order_nested",
            "预判评委追问 — 一阶质询：Oster 阈值具体是多少？",
            "Oster 阈值具体是多少？",
        ),
        (
            "second_order_prefix",
            "二阶深挖追问：触发哪条红线必须在 48 小时内熔断？",
            "触发哪条红线必须在 48 小时内熔断？",
        ),
        (
            "triple_stacked_prefixes",
            "评委追问 · 评委高频追问：一阶质询：同源偏差检验达标了吗？",
            "同源偏差检验达标了吗？",
        ),
        (
            "ascii_colon_prefix",
            "评委高频追问: 样本有效回收率是多少？",
            "样本有效回收率是多少？",
        ),
        (
            "clean_question_untouched",
            "复杂抽样设计效应 Deff 是如何测算校准的？",
            "复杂抽样设计效应 Deff 是如何测算校准的？",
        ),
        ("empty_input", "   ", ""),
    ],
)
def test_strip_duplicate_question_prefix_variants(
    case_id: str,
    raw_q: str,
    expected_clean: str,
) -> None:
    assert case_id
    cleaned = drr.strip_duplicate_question_prefix(raw_q)
    assert cleaned == expected_clean
    assert not cleaned.startswith("评委高频追问")


@pytest.mark.parametrize(
    ("case_id", "dirty_text", "must_contain", "must_not_contain"),
    [
        (
            "forbidden_brackets_and_braces",
            "\u3010核心结论\u3011\u300c保温准点\u300d与{冗余花括号}显著正相关。",
            ("（核心结论）", "“保温准点”", "冗余花括号"),
            ("\u3010", "\u300c", "{", "}"),
        ),
        (
            "zero_p_variants_normalized",
            "主效应 p = 0.000，稳健复核 P = .000，精确边界 p = 0.0000。",
            ("p 值按原精度显示为 0.000", "p 值按原精度显示为 .000", "p 值按原精度显示为 0.0000"),
            ("p = 0.000", "P = .000"),
        ),
        (
            "glued_stat_symbols_spaced",
            "采用 Student'st、Welch'st、Cohen'sd、Cramér'sV、Cronbach'sα 与 Moran'sI 检验。",
            ("Student's t", "Welch's t", "Cohen's d", "Cramér's V", "Cronbach's α", "Moran's I"),
            ("Student'st", "Welch'st", "Cohen'sd", "Cramér'sV", "Cronbach'sα", "Moran'sI"),
        ),
        (
            "private_jargon_purified",
            "通过 ReAct 与 DAG 算子在沙盒运行 Track 1 Bento 大模型提示词兜底方案（Q/A）。",
            ("多步推演", "结构脉络", "统计方法", "受控核验环境", "双轨核验", "分栏", "辅助分析工具", "访谈引导语", "退守预案", "问辩"),
            ("ReAct", "DAG", "算子", "沙盒", "Track 1", "Bento", "大模型", "提示词", "兜底", "Q/A"),
        ),
        (
            "raw_cluster_codes_purified",
            "分群输出 Cluster_0、Profile_2、聚类类别_1 与 VAR00012。",
            ("细分目标客群",),
            ("Cluster_0", "Profile_2", "聚类类别_1", "VAR00012"),
        ),
        (
            "hex_colors_and_inline_bold_stripped",
            "视觉色 **#2B5B84** 与 **核心锚点** 净化。",
            ("核心锚点",),
            ("#2B5B84", "**"),
        ),
        (
            "causal_direct_lead_softened",
            "冷链改造直接导致了月度复购率提升，并必然决定了用户留存。",
            ("显著关联于月度复购率提升", "显著关联于用户留存"),
            ("直接导致了", "必然决定了"),
        ),
        (
            "causal_endogeneity_claim_softened",
            "倾向得分匹配彻底消除了未观测内生性偏误，严格证明了因果效应。",
            ("有效控制了可观测协变量混杂", "印证了稳健的条件统计关联"),
            ("彻底消除了", "证明了因果效应"),
        ),
        (
            "negated_causal_boundary_preserved",
            "单期截面不能彻底消除未观测内生性，并非决定行为的唯一因素，未证明因果关系。",
            ("不能彻底消除未观测内生性", "并非决定行为", "未证明因果关系"),
            (),
        ),
        (
            "administrative_decision_noun_preserved",
            "评估结论供业务部门做出是否扩面决定与立项决定。",
            ("做出是否扩面决定", "立项决定"),
            (),
        ),
    ],
)
def test_sanitize_rehearsal_prose_academic_hygiene(
    case_id: str,
    dirty_text: str,
    must_contain: tuple[str, ...],
    must_not_contain: tuple[str, ...],
) -> None:
    assert case_id
    cleaned = drr.sanitize_rehearsal_prose(dirty_text)
    for tok in must_contain:
        assert tok in cleaned, f"{case_id} missing {tok!r} in {cleaned!r}"
    for bad in must_not_contain:
        assert bad not in cleaned, f"{case_id} unexpected {bad!r} in {cleaned!r}"
    assert not _FORBIDDEN_BRACKETS_RE.search(cleaned)
    assert not _NON_MATH_BRACE_RE.search(cleaned)
    assert not _HEX_COLOR_RE.search(cleaned)
    assert not _ZERO_P_RE.search(cleaned)
    assert not _PRIVATE_JARGON_RE.search(cleaned)


# ---------------------------------------------------------------------------
# Suite 3: 6 Two-Tier Judge Cross-Examination Pressure Chains (24 Cases)
# ---------------------------------------------------------------------------

CROSSEXAM_SPEC_MATRIX: tuple[tuple[int, str, int, tuple[str, ...]], ...] = (
    (0, "sampling_frame_bias", 3, ("n = 618", "Deff = 1.38", "事后分层加权", "抽样框")),
    (1, "psychometric_discriminant_validity", 4, ("Cronbach's α = 0.892", "AVE = 0.64", "HTMT = 0.71", "Harman")),
    (2, "oster_unobserved_confounding", 5, ("Oster", "|δ*| = 1.68", "1%–99%", "100%")),
    (3, "cross_sectional_causal_restraint", 5, ("OR = 2.41", "发生比", "条件统计关联")),
    (4, "thirty_day_pilot_stoploss", 9, ("第 1–7 天", "平行对照", "48 小时", "p >= 0.05")),
    (5, "ai_transparency_and_provenance", 10, ("-99", "-98", "四阶清洗", "独立附录卷")),
)


@pytest.mark.parametrize("simulated_flag", [False, True], ids=["empirical_mode", "simulated_mode"])
@pytest.mark.parametrize(
    ("chain_idx", "expected_id", "expected_slide", "empirical_cues"),
    CROSSEXAM_SPEC_MATRIX,
    ids=[c[1] for c in CROSSEXAM_SPEC_MATRIX],
)
def test_six_two_tier_crossexam_chains_structure_anchors_and_retreat(
    simulated_flag: bool,
    chain_idx: int,
    expected_id: str,
    expected_slide: int,
    empirical_cues: tuple[str, ...],
) -> None:
    pack = drr.build_defense_rehearsal_pack(_make_grand_finals_report_fixture(simulated=simulated_flag))
    chain = pack["crossExamChains"][chain_idx]
    assert chain["id"] == expected_id
    assert chain["index"] == chain_idx + 1
    assert chain["targetSlideIndex"] == expected_slide
    assert not chain["firstOrderPrompt"].startswith("评委高频追问")
    assert chain["firstOrderPrompt"].endswith(("？", "！"))
    assert chain["secondOrderFollowup"].endswith(("？", "！"))
    assert len(chain["evidenceAnchoredRebuttal"]) >= 40
    assert len(chain["fallbackRetreatScript"]) >= 35

    if not simulated_flag:
        for cue in empirical_cues:
            assert cue in chain["evidenceAnchoredRebuttal"] or cue in chain["fallbackRetreatScript"], (
                f"{expected_id} missing cue {cue!r}"
            )
    elif expected_id == "ai_transparency_and_provenance":
        assert "教学模拟演练数据" in chain["evidenceAnchoredRebuttal"]

    for field_key in ("dimensionLabel", "firstOrderPrompt", "secondOrderFollowup", "evidenceAnchoredRebuttal", "fallbackRetreatScript"):
        val = chain[field_key]
        assert not _FORBIDDEN_BRACKETS_RE.search(val)
        assert not _NON_MATH_BRACE_RE.search(val)
        assert not _ZERO_P_RE.search(val)
        assert not _PRIVATE_JARGON_RE.search(val)


@pytest.mark.parametrize(
    ("chain_idx", "chain_id"),
    list(enumerate(drr.DEFENSE_CROSSEXAM_DIMENSION_IDS)),
    ids=[f"md_section_{c}" for c in drr.DEFENSE_CROSSEXAM_DIMENSION_IDS],
)
def test_rehearsal_markdown_renders_all_six_crossexam_defenses_and_table(
    chain_idx: int,
    chain_id: str,
) -> None:
    assert chain_id
    pack = drr.build_defense_rehearsal_pack(_make_grand_finals_report_fixture())
    md = pack["markdown"]
    chain = pack["crossExamChains"][chain_idx]
    assert f"### 防线 {chain_idx + 1} · {chain['dimensionLabel']}" in md
    assert f"- 一阶质询：{chain['firstOrderPrompt']}" in md
    assert f"- 二阶深挖追问：{chain['secondOrderFollowup']}" in md
    assert f"- 证据锚点正面应答：{chain['evidenceAnchoredRebuttal']}" in md
    assert f"- 止损退守诚实话术：{chain['fallbackRetreatScript']}" in md
    assert not _FORBIDDEN_BRACKETS_RE.search(md)
    assert not _PRIVATE_JARGON_RE.search(md)


@pytest.mark.parametrize(
    "missing_report_case",
    ["none_payload", "empty_dict", "title_only", "empty_sections", "simulated_only", "custom_title_long"],
)
def test_rehearsal_pack_graceful_fallback_on_sparse_inputs(missing_report_case: str) -> None:
    inputs: dict[str, Any] = {
        "none_payload": None,
        "empty_dict": {},
        "title_only": {"title": "县域即时零售履约优化研究"},
        "empty_sections": {"title": "高校课堂调查", "report": []},
        "simulated_only": {"title": "社区养老模拟演练课题", "quality": {"results": [{"n": 320, "classification": "simulated"}]}},
        "custom_title_long": {"title": "多源数据融合视角下非遗街区夜游消费转化与分群施策调查研究"},
    }
    pack = drr.build_defense_rehearsal_pack(inputs[missing_report_case])
    audit = drr.audit_defense_rehearsal_pack(pack)
    assert audit["passed"] is True, f"{missing_report_case} failed audit -> {audit}"
    assert pack["totalAllocatedSeconds"] == 600
    assert pack["pacingSummary"]["pacingReady"] is True


# ---------------------------------------------------------------------------
# Suite 4: Adversarial Audit Matrix (`audit_defense_rehearsal_pack`) (25 Cases)
# ---------------------------------------------------------------------------

AUDIT_REHEARSAL_CASES: tuple[tuple[str, Any, bool, str | None], ...] = (
    ("clean_empirical_pack", lambda _p: None, True, None),
    (
        "clean_safe_160_cpm_slide",
        lambda p: p["slideTimings"][0].update({"estimatedCpm": 160, "inComfortZone": False, "pacingStatus": "optimal"}),
        True,
        None,
    ),
    (
        "clean_safe_255_cpm_slide",
        lambda p: p["slideTimings"][4].update({"estimatedCpm": 255, "inComfortZone": False, "pacingStatus": "optimal"}),
        True,
        None,
    ),
    (
        "clean_242_visible_chars_rich_study_slide10",
        lambda p: p["slideTimings"][9].update({"visibleSlideBodyChars": 242, "wallOfTextWarning": False}),
        True,
        None,
    ),
    (
        "clean_negated_causal_in_retreat",
        lambda p: p["crossExamChains"][3].update({"fallbackRetreatScript": "单期截面不能直接导致因果推论，也无法彻底消除未观测内生性。"}),
        True,
        None,
    ),
    ("wrong_schema_name", lambda p: p.update({"schema": "OldRehearsal/v0"}), False, "invalid_total_seconds_or_slide_count"),
    ("only_nine_slides", lambda p: p.update({"slideTimings": p["slideTimings"][:9]}), False, "invalid_total_seconds_or_slide_count"),
    (
        "sum_585_not_600",
        lambda p: p["slideTimings"][0].update({"allocatedSeconds": 20}),
        False,
        "invalid_total_seconds_or_slide_count",
    ),
    (
        "sum_620_not_600",
        lambda p: p["slideTimings"][4].update({"allocatedSeconds": 105}),
        False,
        "invalid_total_seconds_or_slide_count",
    ),
    (
        "non_positive_slide_seconds_with_compensated_sum",
        lambda p: (
            p["slideTimings"][0].update({"allocatedSeconds": 0}),
            p["slideTimings"][1].update({"allocatedSeconds": 85}),
        ),
        False,
        "invalid_total_seconds_or_slide_count",
    ),
    (
        "slide_over_speed_295_cpm",
        lambda p: p["slideTimings"][2].update({"estimatedCpm": 295, "pacingStatus": "too_fast"}),
        False,
        "pacing_rate_out_of_bounds",
    ),
    (
        "slide_too_sparse_110_cpm",
        lambda p: p["slideTimings"][7].update({"estimatedCpm": 110, "pacingStatus": "too_sparse"}),
        False,
        "pacing_rate_out_of_bounds",
    ),
    (
        "slide_wall_of_text_315_chars",
        lambda p: p["slideTimings"][5].update({"visibleSlideBodyChars": 315, "wallOfTextWarning": True}),
        False,
        "overstuffed_slide_wall_of_text",
    ),
    (
        "only_five_crossexam_chains",
        lambda p: p.update({"crossExamChains": p["crossExamChains"][:5]}),
        False,
        "missing_six_crossexam_chains",
    ),
    (
        "reversed_crossexam_chain_order",
        lambda p: p.update({"crossExamChains": list(reversed(p["crossExamChains"]))}),
        False,
        "missing_six_crossexam_chains",
    ),
    (
        "blank_second_order_followup",
        lambda p: p["crossExamChains"][2].update({"secondOrderFollowup": "   "}),
        False,
        "missing_six_crossexam_chains",
    ),
    (
        "blank_fallback_retreat_script",
        lambda p: p["crossExamChains"][4].update({"fallbackRetreatScript": ""}),
        False,
        "missing_six_crossexam_chains",
    ),
    (
        "double_prefix_bug_in_first_order",
        lambda p: p["crossExamChains"][0].update({"firstOrderPrompt": "评委高频追问 · 评委高频追问：抽样偏差如何控制？"}),
        False,
        "duplicate_question_prefix_artifact",
    ),
    (
        "leading_prefix_unstripped_in_first_order",
        lambda p: p["crossExamChains"][1].update({"firstOrderPrompt": "评委高频追问：潜变量区分效度达标了吗？"}),
        False,
        "duplicate_question_prefix_artifact",
    ),
    (
        "forbidden_brackets_in_oral_script",
        lambda p: p["slideTimings"][0].update({"oralScript": "\u3010开场破题\u3011各位评委好。"}),
        False,
        "hygiene_or_causal_overreach_violation",
    ),
    (
        "raw_zero_p_in_rebuttal",
        lambda p: p["crossExamChains"][3].update({"evidenceAnchoredRebuttal": "回归系数显著（p = 0.000）。"}),
        False,
        "hygiene_or_causal_overreach_violation",
    ),
    (
        "private_jargon_in_script",
        lambda p: p["slideTimings"][3].update({"oralScript": "我们在沙盒调用算子做兜底核验。"}),
        False,
        "hygiene_or_causal_overreach_violation",
    ),
    (
        "unhedged_causal_overreach_in_script",
        lambda p: p["slideTimings"][4].update({"oralScript": "准点率提升直接导致了复购率翻倍并彻底消除了内生性。"}),
        False,
        "hygiene_or_causal_overreach_violation",
    ),
)


@pytest.mark.parametrize(
    ("case_id", "mutator", "expect_passed", "expected_code"),
    AUDIT_REHEARSAL_CASES,
    ids=[f"rehearsal_audit_{c[0]}" for c in AUDIT_REHEARSAL_CASES],
)
def test_audit_defense_rehearsal_pack_matrix(
    case_id: str,
    mutator: Any,
    expect_passed: bool,
    expected_code: str | None,
) -> None:
    pack = drr.build_defense_rehearsal_pack(_make_grand_finals_report_fixture())
    mutator(pack)
    audit = drr.audit_defense_rehearsal_pack(pack)
    assert audit["schema"] == "DefenseRehearsalAudit/v1"
    assert audit["passed"] is expect_passed, f"{case_id} unexpected audit -> {audit}"
    if expected_code is not None:
        assert expected_code in audit["errorCodes"]
    else:
        assert audit["errorCodes"] == []
    for f in audit["findings"]:
        assert _CJK_RE.search(f["message"])
        assert not _FORBIDDEN_BRACKETS_RE.search(f["message"])
        assert not _PRIVATE_JARGON_RE.search(f["message"])


def test_audit_rejects_none_payload_cleanly() -> None:
    res = drr.audit_defense_rehearsal_pack(None)
    assert res["passed"] is False
    assert res["errorCodes"] == ["invalid_total_seconds_or_slide_count"]


def test_custom_slide_scripts_flag_overspeed_and_underspeed_accurately() -> None:
    pack = drr.build_defense_rehearsal_pack(
        _make_grand_finals_report_fixture(),
        custom_slide_scripts={
            1: "精" * 240,  # 240 chars in 35s -> ~411 cpm (too_fast)
            3: "简短八字口播。",  # 6 chars in 65s -> ~6 cpm (too_sparse)
        },
    )
    assert pack["slideTimings"][0]["pacingStatus"] == "too_fast"
    assert pack["slideTimings"][2]["pacingStatus"] == "too_sparse"
    assert pack["pacingSummary"]["overSpeedSlideCount"] == 1
    assert pack["pacingSummary"]["underSpeedSlideCount"] == 1
    assert pack["pacingSummary"]["pacingReady"] is False
    audit = drr.audit_defense_rehearsal_pack(pack)
    assert "pacing_rate_out_of_bounds" in audit["errorCodes"]


# ---------------------------------------------------------------------------
# Suite 5: `roadshow_defense_rules.py` Backward-Compatible Collaborative Entry (10 Cases)
# ---------------------------------------------------------------------------


def test_roadshow_outline_default_keys_unchanged_and_opt_in_rehearsal_mounted() -> None:
    payload = _make_grand_finals_report_fixture()
    default_out = rdr.synthesize_roadshow_defense_outline(payload)
    assert "rehearsalPack" not in default_out
    assert set(default_out.keys()) == {
        "schema",
        "title",
        "subtitle",
        "slideCount",
        "stageIds",
        "defenseNoteSections",
        "empiricalDigest",
        "slides",
        "pitchPlan",
        "markdownOutline",
    }

    opt_in_out = rdr.synthesize_roadshow_defense_outline(payload, include_rehearsal_pack=True)
    assert "rehearsalPack" in opt_in_out
    rp = opt_in_out["rehearsalPack"]
    assert rp["schema"] == "DefenseRehearsalPack/v1"
    assert rp["totalAllocatedSeconds"] == 600
    assert rp["pacingSummary"]["pacingReady"] is True
    assert drr.audit_defense_rehearsal_pack(rp)["passed"] is True


@pytest.mark.parametrize(
    ("case_id", "sim_flag", "total_sec"),
    [
        ("collab_emp_600", False, 600),
        ("collab_sim_600", True, 600),
        ("collab_emp_480", False, 480),
        ("collab_sim_480", True, 480),
        ("collab_emp_540", False, 540),
        ("collab_emp_720", False, 720),
        ("collab_none_600", False, 600),
        ("collab_list_script_override", False, 600),
        ("collab_wall_of_text_detection", False, 600),
    ],
)
def test_build_roadshow_rehearsal_pack_collaborative_entry_matrix(
    case_id: str,
    sim_flag: bool,
    total_sec: int,
) -> None:
    base: dict[str, Any] | None = None if case_id == "collab_none_600" else _make_grand_finals_report_fixture(simulated=sim_flag)
    scripts: list[str] | None = None
    if case_id == "collab_list_script_override":
        scripts = ["口播讲稿字数平稳适中，紧扣抽样框与显著效应参数展开论述。" * 5]
    if case_id == "collab_wall_of_text_detection" and isinstance(base, dict):
        base = deepcopy(base)
        base["slides"] = [{"id": "s1", "title": "超长页", "body": "堆砌正文" * 80}]

    pack = rdr.build_roadshow_rehearsal_pack(base, custom_slide_scripts=scripts, total_seconds=total_sec)
    assert pack["schema"] == "DefenseRehearsalPack/v1"
    assert pack["totalAllocatedSeconds"] == total_sec
    assert len(pack["slideTimings"]) == 10
    assert len(pack["crossExamChains"]) == 6
    if case_id == "collab_wall_of_text_detection":
        assert pack["slideTimings"][0]["wallOfTextWarning"] is True
        assert pack["pacingSummary"]["wallOfTextSlideCount"] == 1


# ---------------------------------------------------------------------------
# Suite 6: Live Node Cross-Stack Parity (`rich-study.ts` 4 Packs + `defense-rehearsal-simulator.ts`) (10 Cases)
# ---------------------------------------------------------------------------

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


@lru_cache(maxsize=1)
def _load_wave40_ts_rehearsal_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for Wave 40 cross-stack DefenseRehearsal parity check"
    node_script = """
import fs from 'node:fs';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';

const simExists = fs.existsSync('./lib/defense-rehearsal-simulator.ts');
const simMod = await import('./lib/defense-rehearsal-simulator.ts');

const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];

const packs = {};
for (const [key, topic] of topics) {
  const pack = await buildRichDemoPack(topic);
  const tsRehearsal = simMod.buildDefenseRehearsalPack(pack.report, pack.design);
  packs[key] = {
    report: pack.report,
    design: pack.design,
    tsRehearsal,
  };
}

process.stdout.write(JSON.stringify({
  simExists,
  schema: simMod.DEFENSE_REHEARSAL_SCHEMA,
  edition: simMod.DEFENSE_REHEARSAL_EDITION,
  totalSeconds: simMod.DEFENSE_REHEARSAL_TOTAL_SECONDS,
  slideCount: simMod.DEFENSE_REHEARSAL_SLIDE_COUNT,
  comfortCpmRange: [...simMod.DEFENSE_COMFORT_CPM_RANGE],
  maxCpmWarn: simMod.DEFENSE_MAX_CPM_WARN,
  minCpmWarn: simMod.DEFENSE_MIN_CPM_WARN,
  handcardFilename: simMod.DEFENSE_REHEARSAL_HANDCARD_FILENAME,
  stageSeconds: [...simMod.DEFENSE_STAGE_ALLOCATED_SECONDS],
  crossExamIds: [...simMod.DEFENSE_CROSSEXAM_DIMENSION_IDS],
  dedupCheck: simMod.stripDuplicateJudgePrefix('评委高频追问 · 评委高频追问：抽样框偏差怎么控？'),
  packs,
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", node_script],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, f"TS Wave 40 rehearsal bridge failed -> {proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_rehearsal_constants_and_prefix_dedup_exact_parity() -> None:
    snap = _load_wave40_ts_rehearsal_snapshot()
    assert snap["simExists"] is True
    assert snap["schema"] == drr.DEFENSE_REHEARSAL_SCHEMA == "DefenseRehearsalPack/v1"
    assert snap["edition"] == drr.DEFENSE_REHEARSAL_EDITION == "第十七届"
    assert snap["totalSeconds"] == drr.DEFENSE_REHEARSAL_TOTAL_SECONDS == 600
    assert snap["slideCount"] == drr.DEFENSE_REHEARSAL_SLIDE_COUNT == 10
    assert snap["comfortCpmRange"] == list(drr.DEFENSE_COMFORT_CPM_RANGE) == [210, 240]
    assert snap["maxCpmWarn"] == drr.DEFENSE_MAX_CPM_WARN == 260
    assert snap["minCpmWarn"] == drr.DEFENSE_MIN_CPM_WARN == 150
    assert snap["handcardFilename"] == drr.DEFENSE_REHEARSAL_HANDCARD_FILENAME
    assert snap["stageSeconds"] == list(drr.DEFENSE_STAGE_ALLOCATED_SECONDS)
    assert snap["crossExamIds"] == list(drr.DEFENSE_CROSSEXAM_DIMENSION_IDS)
    assert snap["dedupCheck"] == drr.strip_duplicate_judge_prefix("评委高频追问 · 评委高频追问：抽样框偏差怎么控？") == "抽样框偏差怎么控？"


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_rehearsal_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_packs_pass_600s_rehearsal_across_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave40_ts_rehearsal_snapshot()
    entry = snap["packs"][pack_key]
    ts_pack = entry["tsRehearsal"]
    py_pack = drr.build_defense_rehearsal_pack(entry["report"], entry["design"])

    ts_audit = drr.audit_defense_rehearsal_pack(ts_pack)
    py_audit = drr.audit_defense_rehearsal_pack(py_pack)
    assert ts_audit["passed"] is True, f"TS rehearsal pack failed audit on {pack_key} -> {ts_audit}"
    assert py_audit["passed"] is True, f"PY rehearsal pack failed audit on {pack_key} -> {py_audit}"

    assert ts_pack["totalAllocatedSeconds"] == py_pack["totalAllocatedSeconds"] == 600
    assert [t["stageId"] for t in ts_pack["slideTimings"]] == [t["stageId"] for t in py_pack["slideTimings"]]
    assert [t["allocatedSeconds"] for t in ts_pack["slideTimings"]] == [t["allocatedSeconds"] for t in py_pack["slideTimings"]]
    assert ts_pack["pacingSummary"]["pacingReady"] is True
    assert py_pack["pacingSummary"]["comfortSlideCount"] == 10
    assert py_pack["pacingSummary"]["wallOfTextSlideCount"] == 0
    assert py_pack["pacingSummary"]["pacingReady"] is True


@pytest.mark.parametrize(
    ("dim_idx", "dim_id"),
    list(enumerate(drr.DEFENSE_CROSSEXAM_DIMENSION_IDS)),
    ids=[f"flagship_crossexam_dim_{d}" for d in drr.DEFENSE_CROSSEXAM_DIMENSION_IDS],
)
def test_flagship_elderly_meal_crossexam_dimensions_and_ts_parity(dim_idx: int, dim_id: str) -> None:
    snap = _load_wave40_ts_rehearsal_snapshot()
    entry = snap["packs"]["elderly_meal"]
    ts_chain = entry["tsRehearsal"]["crossExamChains"][dim_idx]
    py_chain = drr.build_defense_rehearsal_pack(entry["report"], entry["design"])["crossExamChains"][dim_idx]
    assert ts_chain["id"] == py_chain["id"] == dim_id
    assert ts_chain["index"] == py_chain["index"] == dim_idx + 1
    assert not ts_chain["firstOrderPrompt"].startswith("评委高频追问")
    assert not py_chain["firstOrderPrompt"].startswith("评委高频追问")
