"""Permanent CI guard `CI-BE-74` (Wave 44): 65-Page Allocation & Exhibit Breathing-Density Planner.

Verifies `multi_agent/page_budget_density_rules.py`, upgraded `multi_agent/submission_bundle_rules.py`,
and live cross-stack parity with `apps/frontend/lib/page-budget-and-density-planner.ts` +
`apps/frontend/lib/competition-submission-bundle.ts` + all 4 flagship `rich-study.ts` packs:
1. Pure-stdlib AST isolation (zero cross-role imports) and strict raw-source hygiene across all Wave 44 owned files;
2. Six-pillar (`PAGE_BUDGET_PILLAR_IDS`) section routing and A4 competition page calibration (`<= 65` pages,
   `>= 2` pages safety margin, automatic Volume 2 appendix peeling, and cited-reference accounting);
3. National First-Prize golden allocation checks (`intro <= 16%`, `empirical >= 42%`) with starter-skeleton exemptions;
4. Per-section visual-prose breathing density (`>= 3` consecutive bare tables "堆表无述" & `>= 2,800`-char pure-text walls);
5. Standalone Volume 2 appendix (`appendix-page-budget-density`), idempotent upsert, blind-review redaction
   (with UUID-v4 / SHA-256 safety), and adversarial `audit_page_budget_and_density_plan` rule matrix;
6. `submission_bundle_rules.py` dual-volume split `pageBudgetCheck` and optional 9th piece (`09_...md`) sealing;
7. Live Node `--experimental-strip-types` parity across all 4 flagship studies (`0` false positives) + dirty mutations.
"""
from __future__ import annotations

import ast
from copy import deepcopy
from functools import lru_cache
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any

import pytest

from multi_agent import page_budget_density_rules as pbr
from multi_agent import submission_bundle_rules as sbr

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parents[1]
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"
PAGE_BUDGET_RULES_PATH = BACKEND_ROOT / "src" / "multi_agent" / "page_budget_density_rules.py"
BUNDLE_RULES_PATH = BACKEND_ROOT / "src" / "multi_agent" / "submission_bundle_rules.py"
SELF_TEST_PATH = Path(__file__).resolve()

WAVE44_OWNED_FILES: tuple[tuple[str, Path], ...] = (
    ("page_budget_density_rules.py", PAGE_BUDGET_RULES_PATH),
    ("submission_bundle_rules.py", BUNDLE_RULES_PATH),
    ("test_page_budget_allocation_and_exhibit_density_guard.py", SELF_TEST_PATH),
)

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)

FORBIDDEN_ROLE_MODULES: frozenset[str] = frozenset(
    {
        "agents",
        "api",
        "config",
        "core",
        "domains",
        "ExportAgent",
        "AnalysisAgent",
        "ReportAgent",
        "ReviewAgent",
        "SurveyDesignAgent",
        "TopicAdvisorAgent",
    }
)


def _glue(*parts: str) -> str:
    return "".join(parts)


BANNED_RAW_SOURCE_TOKENS: tuple[str, ...] = (
    _glue("Re", "Act"),
    _glue("Epistemic", "Graph"),
    _glue("BY", "OK"),
    _glue("Ben", "to"),
)


def _cjk_prose(units: int, seed: str = "社区老年助餐服务质量与持续复购意愿实证分析表明流程透明与准点履约显著提升满意度。") -> str:
    """Generate deterministic Chinese academic prose with approximately `units` visible characters."""
    clean_seed = re.sub(r"\s+", "", seed)
    reps = max(1, (units // len(clean_seed)) + 1)
    return (clean_seed * reps)[:units]


def _make_balanced_golden_report() -> dict[str, Any]:
    """Construct a clean 48-page balanced 6-pillar report (`intro ~9%`, `empirical ~56%`, `0` density violations)."""
    return {
        "title": "城市社区老年助餐服务体验与复购机制实证调查报告",
        "references": [f"参考文献条目 {i}" for i in range(12)],
        "report": [
            {
                "id": "s-abstract",
                "title": "摘要",
                "part": "abstract",
                "body": _cjk_prose(920),
                "blocks": [],
            },
            {
                "id": "s-intro-background",
                "title": "一、绪论与文献综述",
                "body": _cjk_prose(1450),
                "blocks": [
                    {"kind": "chart", "caption": "图 1-1 技术路线与文献演进图"},
                    {"kind": "paragraph", "text": _cjk_prose(320)},
                ],
            },
            {
                "id": "s-design-sampling",
                "title": "二、调查方案与分层抽样设计",
                "body": _cjk_prose(1700),
                "blocks": [
                    {"kind": "formula", "text": "n = z^2 p(1-p)/e^2"},
                    {"kind": "paragraph", "text": _cjk_prose(240)},
                    {"kind": "table", "caption": "表 2-1 各街道分层配额分配表"},
                    {"kind": "paragraph", "text": _cjk_prose(240)},
                ],
            },
            {
                "id": "s-data-testing",
                "title": "三、四阶数据清洗与信效度检验",
                "body": _cjk_prose(1800),
                "blocks": [
                    {"kind": "table", "caption": "表 3-1 预调查题项纯化表"},
                    {"kind": "table", "caption": "表 3-2 四阶数据清洗台账"},
                    {"kind": "paragraph", "text": _cjk_prose(360)},
                    {"kind": "table", "caption": "表 3-3 正式量表信度与收敛效度表"},
                    {"kind": "chart", "caption": "图 3-1 碎石图与载荷结构"},
                    {"kind": "paragraph", "text": _cjk_prose(320)},
                ],
            },
            {
                "id": "s-sample-descriptive",
                "title": "四、样本特征与描述性统计分析",
                "body": _cjk_prose(2600),
                "blocks": [
                    {"kind": "chart", "caption": "图 4-1 受访者人口学分布"},
                    {"kind": "paragraph", "text": _cjk_prose(420)},
                    {"kind": "table", "caption": "表 4-1 核心维度描述统计表"},
                    {"kind": "paragraph", "text": _cjk_prose(420)},
                    {"kind": "chart", "caption": "图 4-2 多重响应痛点帕累托图"},
                    {"kind": "paragraph", "text": _cjk_prose(380)},
                ],
            },
            {
                "id": "s-drivers-model",
                "title": "五、多元回归、四向中介与异质性机制分析",
                "body": _cjk_prose(3600),
                "blocks": [
                    {"kind": "formula", "text": "Y = \\theta_0 + \\theta_1 X + \\theta_2 M + \\theta_3 XM"},
                    {"kind": "paragraph", "text": _cjk_prose(480)},
                    {"kind": "table", "caption": "表 5-1 OLS 与二元 Logit 回归结果"},
                    {"kind": "chart", "caption": "图 5-1 回归系数森林图"},
                    {"kind": "paragraph", "text": _cjk_prose(520)},
                    {"kind": "table", "caption": "表 5-2 VanderWeele 四向效应分解表"},
                    {"kind": "chart", "caption": "图 5-2 四向中介交互瀑布图"},
                    {"kind": "paragraph", "text": _cjk_prose(480)},
                ],
            },
            {
                "id": "s-segments-cluster",
                "title": "六、人群聚类画像与 IPA-KANO 问题诊断",
                "body": _cjk_prose(3200),
                "blocks": [
                    {"kind": "table", "caption": "表 6-1 K-means 三类客群中心均值表"},
                    {"kind": "chart", "caption": "图 6-1 聚类雷达画像"},
                    {"kind": "paragraph", "text": _cjk_prose(460)},
                    {"kind": "table", "caption": "表 6-2 KANO 属性分类与 Better-Worse 矩阵"},
                    {"kind": "chart", "caption": "图 6-2 隐性 IPA 四象限散点图"},
                    {"kind": "paragraph", "text": _cjk_prose(460)},
                ],
            },
            {
                "id": "s-plan-measures",
                "title": "七、四要素差异化对策矩阵与研究结论",
                "body": _cjk_prose(1950),
                "blocks": [
                    {"kind": "table", "caption": "表 7-1 多主体协同治理与止损阈值矩阵"},
                    {"kind": "paragraph", "text": _cjk_prose(360)},
                    {"kind": "chart", "caption": "图 7-1 30 天平行对照试点路径图"},
                    {"kind": "paragraph", "text": _cjk_prose(320)},
                ],
            },
            {
                "id": "s-references",
                "title": "参考文献",
                "part": "references",
                "body": "",
                "blocks": [],
            },
            {
                "id": "s-appendix-1",
                "title": "附录一 正式调查问卷与变量编码簿",
                "part": "appendix",
                "standaloneAppendix": True,
                "body": _cjk_prose(4200),
                "blocks": [],
            },
        ],
    }


def _make_md_pipe_table(idx: int) -> str:
    return (
        f"| 指标项 {idx} | 样本均值 | 标准差 | 显著性 |\n"
        "| --- | --- | --- | --- |\n"
        f"| 核心构念 A{idx} | 4.12 | 0.68 | p < 0.0001 |\n"
        f"| 核心构念 B{idx} | 3.89 | 0.74 | p = 0.004 |\n"
    )


def _make_four_piece_artifacts() -> dict[str, bytes]:
    return {
        "main_report_docx": b"PK\x03\x04wave44-main-volume-docx-payload",
        "appendix_volume_docx": b"PK\x03\x04wave44-appendix-volume-docx-payload",
        "roadshow_pptx": b"PK\x03\x04wave44-roadshow-ten-slides-pptx-payload",
        "defense_handcard_md": "# 评委追问防守手卡\n\n四段式应答口令齐全。\n".encode("utf-8"),
    }


# ==============================================================================
# Suite 1: Pure-Stdlib AST Isolation, Raw-Source Hygiene & Schema Invariants
# ==============================================================================


@pytest.mark.parametrize(
    ("mod_label", "mod_path"),
    [
        ("page_budget_density_rules", PAGE_BUDGET_RULES_PATH),
        ("submission_bundle_rules", BUNDLE_RULES_PATH),
    ],
)
def test_wave44_backend_modules_have_zero_cross_role_ast_imports(mod_label: str, mod_path: Path) -> None:
    assert mod_label
    tree = ast.parse(mod_path.read_text(encoding="utf-8"), filename=str(mod_path))
    offenders: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                root = alias.name.split(".")[0]
                if root in FORBIDDEN_ROLE_MODULES or root == "multi_agent":
                    offenders.append(alias.name)
        elif isinstance(node, ast.ImportFrom):
            if node.level and node.level > 0:
                offenders.append(f"relative:{node.module or ''}")
            elif node.module:
                root = node.module.split(".")[0]
                if root in FORBIDDEN_ROLE_MODULES or root == "multi_agent":
                    offenders.append(node.module)
    assert offenders == [], f"Forbidden static imports in {mod_path.name}: {offenders}"


@pytest.mark.parametrize(("file_label", "file_path"), WAVE44_OWNED_FILES)
def test_wave44_owned_files_enforce_lf_and_source_hygiene(file_label: str, file_path: Path) -> None:
    raw_bytes = file_path.read_bytes()
    assert not raw_bytes.startswith(b"\xef\xbb\xbf"), f"{file_label} contains UTF-8 BOM"
    assert b"\r\n" not in raw_bytes, f"{file_label} contains CRLF line endings"
    text = raw_bytes.decode("utf-8")

    assert re.search(r"[\u3010\u3011\u300c\u300d\u300e\u300f]", text) is None, f"{file_label} has forbidden brackets"
    host_prefix = _glue("C:", "\\Users\\")
    unix_prefix = _glue("/home/", "user")
    assert host_prefix.lower() not in text.lower(), f"{file_label} leaks Windows host path"
    assert unix_prefix not in text.lower(), f"{file_label} leaks Unix host path"
    # Zero focused-test or skipped-test markers
    only_tok = _glue(".on", "ly(")
    skip_tok = _glue("pytest", ".skip(")
    assert only_tok not in text, f"{file_label} contains focused test marker"
    assert skip_tok not in text, f"{file_label} contains skipped test marker"
    for tok in BANNED_RAW_SOURCE_TOKENS:
        assert tok not in text, f"{file_label} leaks banned token {tok!r}"


@pytest.mark.parametrize("pillar_id", pbr.PAGE_BUDGET_PILLAR_IDS)
def test_six_canonical_pillar_ids_and_specs_registered(pillar_id: str) -> None:
    assert pillar_id in pbr.PAGE_BUDGET_PILLAR_LABELS
    spec = next((s for s in pbr.PAGE_BUDGET_PILLAR_SPECS if s["id"] == pillar_id), None)
    assert spec is not None
    assert 0.0 < spec["minShare"] < spec["maxShare"] <= 1.0


@pytest.mark.parametrize("rule_code", pbr.PAGE_BUDGET_AUDIT_RULE_CODES)
def test_seven_page_budget_audit_rule_codes_are_snake_case(rule_code: str) -> None:
    assert re.fullmatch(r"[a-z][a-z0-9_]{8,60}", rule_code) is not None


@pytest.mark.parametrize("col_header", pbr.PAGE_BUDGET_TABLE_HEADERS)
def test_eight_page_budget_table_headers_are_clean_chinese(col_header: str) -> None:
    assert len(col_header) >= 3
    assert re.search(r"[\u4e00-\u9fa5]", col_header) is not None


def test_schema_edition_and_filename_constants_align_between_modules() -> None:
    assert pbr.PAGE_BUDGET_PLANNER_SCHEMA == "PageBudgetPlanner/v1"
    assert pbr.PAGE_BUDGET_PLANNER_EDITION == "第十七届"
    assert pbr.PAGE_BUDGET_MAIN_LIMIT == 65
    assert pbr.PAGE_BUDGET_MIN_SAFETY_MARGIN == 2
    assert pbr.PAGE_BUDGET_EMPIRICAL_MIN_PCT == 42
    assert pbr.PAGE_BUDGET_INTRO_MAX_PCT == 16
    assert pbr.PAGE_BUDGET_PLANNER_FILENAME == "09_正本65页篇幅配比与图表密度精算单.md"
    assert pbr.PAGE_BUDGET_APPENDIX_SECTION_ID == "appendix-page-budget-density"
    assert pbr.PAGE_BUDGET_APPENDIX_TITLE == "附录 正本篇幅配比与图表密度核验台账"
    assert sbr.PAGE_BUDGET_PLANNER_FILENAME == pbr.PAGE_BUDGET_PLANNER_FILENAME
    assert sbr.PAGE_BUDGET_APPENDIX_SECTION_ID == pbr.PAGE_BUDGET_APPENDIX_SECTION_ID
    assert sbr.PAGE_BUDGET_APPENDIX_TITLE == pbr.PAGE_BUDGET_APPENDIX_TITLE
    assert sbr.SUBMISSION_BUNDLE_FILES["pageBudgetPlannerMd"] == pbr.PAGE_BUDGET_PLANNER_FILENAME


# ==============================================================================
# Suite 2: Six-Pillar Classification & A4 65-Page Calibration Matrix
# ==============================================================================


@pytest.mark.parametrize(
    ("sec_dict", "expected_pillar"),
    [
        ({"id": "s-abstract", "title": "摘要"}, "front_and_abstract"),
        ({"id": "s-references", "title": "参考文献"}, "front_and_abstract"),
        ({"id": "sec-cover", "title": "目录与前置说明"}, "front_and_abstract"),
        ({"id": "s-intro-background", "title": "（一）研究背景"}, "intro_and_literature"),
        ({"id": "c1", "title": "第一章 绪论与文献综述"}, "intro_and_literature"),
        ({"id": "c1b", "title": "1.3 技术路线与研究创新点"}, "intro_and_literature"),
        ({"id": "s-design-sampling", "title": "（五）抽样设计"}, "design_and_sampling"),
        ({"id": "c2", "title": "第二章 调查方案设计与实施流程"}, "design_and_sampling"),
        ({"id": "c2q", "title": "2.7 田野实施与质量控制"}, "design_and_sampling"),
        ({"id": "s-data-cleaning", "title": "（二）正式调查数据处理"}, "qc_and_measurement"),
        ({"id": "c3", "title": "第三章 小样本预调查与信效度检验"}, "qc_and_measurement"),
        ({"id": "s-sample-profile", "title": "（一）样本特征分析"}, "empirical_and_diagnosis"),
        ({"id": "s-compare-tests", "title": "（一）差异检验与相关分析"}, "empirical_and_diagnosis"),
        ({"id": "s-drivers-model", "title": "（一）回归模型分析"}, "empirical_and_diagnosis"),
        ({"id": "s-segments-cluster", "title": "（一）聚类与人群画像"}, "empirical_and_diagnosis"),
        ({"id": "s-diagnosis-evaluation", "title": "（一）满意度与绩效评价"}, "empirical_and_diagnosis"),
        ({"id": "s-plan-measures", "title": "（一）分层面改进措施"}, "action_and_conclusion"),
        ({"id": "s-appendix-1", "title": "附录一 正式调查问卷"}, None),
    ],
)
def test_classify_section_pillar_routes_all_18_canonical_section_archetypes(
    sec_dict: dict[str, Any],
    expected_pillar: str | None,
) -> None:
    assert pbr.classify_section_pillar(sec_dict) == expected_pillar


@pytest.mark.parametrize(
    ("case_id", "override_pages", "expected_within_limit", "expected_has_margin", "expected_pass"),
    [
        ("empty_sections_zero_pages", 0, True, True, True),
        ("comfort_zone_48_pages", 48, True, True, True),
        ("comfort_zone_58_pages", 58, True, True, True),
        ("exact_margin_boundary_63_pages", 63, True, True, True),
        ("tight_margin_64_pages_advisory", 64, True, False, True),
        ("exact_hard_limit_65_pages_advisory", 65, True, False, True),
        ("over_limit_by_1_page_66", 66, False, False, False),
        ("over_limit_by_5_pages_70", 70, False, False, False),
        ("severe_overflow_82_pages", 82, False, False, False),
        ("custom_limit_overlap_120_pages", 120, False, False, False),
    ],
)
def test_a4_page_limit_and_safety_margin_boundaries(
    case_id: str,
    override_pages: int,
    expected_within_limit: bool,
    expected_has_margin: bool,
    expected_pass: bool,
) -> None:
    if case_id == "empty_sections_zero_pages":
        plan = pbr.build_page_budget_and_density_plan({"title": "空白报告", "report": []})
    else:
        payload = _make_balanced_golden_report()
        payload["estimatedMainPages"] = override_pages
        plan = pbr.build_page_budget_and_density_plan(payload)

    assert plan["withinPageLimit"] is expected_within_limit
    assert plan["withinSafetyMargin"] is expected_has_margin
    assert plan["hasSafetyMargin"] is expected_has_margin
    assert plan["passed"] is expected_pass
    if not expected_within_limit:
        assert any(i["code"] == "main_page_limit_exceeded" for i in plan["issues"])


# ==============================================================================
# Suite 3: Golden Allocation Ratio (`intro <= 16%`, `empirical >= 42%`) Matrix
# ==============================================================================


@pytest.mark.parametrize(
    ("imbalance_id", "intro_chars", "design_chars", "emp_chars", "action_chars", "expected_code"),
    [
        ("front_heavy_intro_24pct", 6500, 2000, 12500, 2000, "intro_share_exceeds_golden_ceiling"),
        ("front_heavy_intro_32pct", 9500, 1800, 13000, 1800, "intro_share_exceeds_golden_ceiling"),
        ("extreme_lit_review_45pct", 12000, 2000, 5000, 2000, "intro_share_exceeds_golden_ceiling"),
        ("starved_empirical_25pct_heavy_design", 1500, 11000, 5200, 2500, "empirical_share_below_golden_floor"),
        ("starved_empirical_30pct_heavy_action", 1400, 2500, 6200, 10500, "empirical_share_below_golden_floor"),
        ("starved_empirical_35pct_heavy_qc", 1200, 9500, 7200, 3000, "empirical_share_below_golden_floor"),
        ("starved_empirical_18pct_minimal", 1500, 8000, 3200, 5500, "empirical_share_below_golden_floor"),
        ("both_front_heavy_and_emp_starved_a", 8500, 4500, 4500, 3500, "intro_share_exceeds_golden_ceiling"),
        ("both_front_heavy_and_emp_starved_b", 8500, 4500, 4500, 3500, "empirical_share_below_golden_floor"),
        ("borderline_intro_19pct_over_16pct", 4600, 2000, 11500, 2000, "intro_share_exceeds_golden_ceiling"),
        ("borderline_emp_38pct_under_42pct", 1600, 6200, 7600, 4200, "empirical_share_below_golden_floor"),
        ("bloated_68_pages_empirical_report", 3000, 4000, 55000, 6000, "main_page_limit_exceeded"),
    ],
)
def test_golden_allocation_imbalance_matrix_flags_exact_violation_codes(
    imbalance_id: str,
    intro_chars: int,
    design_chars: int,
    emp_chars: int,
    action_chars: int,
    expected_code: str,
) -> None:
    assert imbalance_id
    payload = {
        "title": "篇幅配比失衡压力测试",
        "report": [
            {"id": "s-abs", "title": "摘要", "body": _cjk_prose(600)},
            {
                "id": "s-intro",
                "title": "一、绪论与文献综述",
                "body": _cjk_prose(intro_chars),
                "blocks": [{"kind": "chart", "caption": "图1"}],
            },
            {
                "id": "s-design",
                "title": "二、调查方案与抽样设计",
                "body": _cjk_prose(design_chars),
                "blocks": [{"kind": "table", "caption": "表2"}],
            },
            {
                "id": "s-drivers",
                "title": "三、实证建模与分群诊断",
                "body": _cjk_prose(emp_chars),
                "blocks": [{"kind": "table", "caption": "表3"}, {"kind": "chart", "caption": "图3"}],
            },
            {
                "id": "s-plan",
                "title": "四、对策建议与结论",
                "body": _cjk_prose(action_chars),
                "blocks": [{"kind": "table", "caption": "表4"}],
            },
        ],
    }
    plan = pbr.build_page_budget_and_density_plan(payload)
    assert plan["passed"] is False
    assert any(i["code"] == expected_code for i in plan["issues"]), (
        f"Expected {expected_code} on {imbalance_id}, got {plan['issues']}"
    )
    audit = pbr.audit_page_budget_and_density_plan(plan)
    assert audit["passed"] is False
    assert expected_code in audit["errorCodes"]


@pytest.mark.parametrize(
    ("valid_case_id", "payload_builder"),
    [
        ("balanced_golden_report_default", _make_balanced_golden_report),
        ("none_input_graceful", lambda: None),
        ("empty_string_graceful", lambda: ""),
        ("short_preflight_string_excerpt", lambda: "第三章 实证分析：基于有效样本 n = 624，多元回归调整 R² = 0.512。"),
        (
            "starter_blank_editor_skeleton",
            lambda: {
                "title": "未命名调查报告",
                "report": [
                    {"id": "s-1", "title": "摘要", "body": ""},
                    {"id": "s-2", "title": "一、绪论", "body": ""},
                    {"id": "s-3", "title": "二、实证分析", "body": ""},
                ],
            },
        ),
        (
            "single_chapter_partial_draft_exempt",
            lambda: {
                "title": "单章阶段稿",
                "report": [
                    {
                        "id": "s-intro",
                        "title": "第一章 研究背景",
                        "body": _cjk_prose(1800),
                        "blocks": [{"kind": "chart", "caption": "图1"}],
                    }
                ],
            },
        ),
        (
            "tight_golden_intro_15pct_emp_45pct",
            lambda: {
                "title": "紧凑黄金配比稿",
                "report": [
                    {"id": "s-abs", "title": "摘要", "body": _cjk_prose(700)},
                    {"id": "s-intro", "title": "一、绪论", "body": _cjk_prose(2200), "blocks": [{"kind": "chart"}]},
                    {"id": "s-design", "title": "二、抽样方案", "body": _cjk_prose(2100), "blocks": [{"kind": "table"}]},
                    {"id": "s-data", "title": "三、信效度检验", "body": _cjk_prose(2100), "blocks": [{"kind": "table"}]},
                    {"id": "s-drivers", "title": "四、回归与聚类诊断", "body": _cjk_prose(9200), "blocks": [{"kind": "table"}, {"kind": "chart"}]},
                    {"id": "s-plan", "title": "五、四要素对策", "body": _cjk_prose(2200), "blocks": [{"kind": "table"}]},
                ],
            },
        ),
        (
            "high_empirical_64pct_deep_modeling",
            lambda: {
                "title": "深度计量实证稿",
                "report": [
                    {"id": "s-abs", "title": "摘要", "body": _cjk_prose(800)},
                    {"id": "s-intro", "title": "一、绪论", "body": _cjk_prose(1500), "blocks": [{"kind": "chart"}]},
                    {"id": "s-design", "title": "二、抽样方案", "body": _cjk_prose(1800), "blocks": [{"kind": "table"}]},
                    {"id": "s-drivers", "title": "三、准实验与机制分析", "body": _cjk_prose(14000), "blocks": [{"kind": "table"}, {"kind": "chart"}, {"kind": "paragraph", "text": _cjk_prose(500)}, {"kind": "table"}]},
                    {"id": "s-plan", "title": "四、对策结论", "body": _cjk_prose(2000), "blocks": [{"kind": "table"}]},
                ],
            },
        ),
        (
            "massive_appendix_peeled_zero_main_bloat",
            lambda: {
                **_make_balanced_golden_report(),
                "report": [
                    *_make_balanced_golden_report()["report"],
                    {"id": "app-huge", "title": "附录五 补充稳健性长表汇编", "part": "appendix", "body": _cjk_prose(45000)},
                ],
            },
        ),
        (
            "markdown_string_balanced_multichapter",
            lambda: (
                "# 社区助餐调查\n## 摘要\n" + _cjk_prose(600)
                + "\n## 一、绪论\n" + _cjk_prose(1200) + "\n\n" + _make_md_pipe_table(1)
                + "\n## 二、抽样与信效度\n" + _cjk_prose(1800) + "\n\n" + _make_md_pipe_table(2)
                + "\n## 三、实证回归与聚类诊断\n" + _cjk_prose(4200) + "\n\n" + _make_md_pipe_table(3) + "\n" + _cjk_prose(4200) + "\n\n" + _make_md_pipe_table(4)
                + "\n## 四、对策建议\n" + _cjk_prose(1500) + "\n\n" + _make_md_pipe_table(5)
            ),
        ),
        (
            "cited_references_in_prose_counted",
            lambda: {
                **_make_balanced_golden_report(),
                "report": [
                    {**_make_balanced_golden_report()["report"][0], "body": _cjk_prose(800) + "[[引:ref-1]][[引:ref-2]]"},
                    *_make_balanced_golden_report()["report"][1:],
                ],
            },
        ),
        (
            "pre_split_main_and_appendix_volumes_dict",
            lambda: {
                "title": "双卷已拆分结构",
                "mainVolumeSections": _make_balanced_golden_report()["report"][:-1],
                "appendixVolumeSections": [_make_balanced_golden_report()["report"][-1]],
            },
        ),
    ],
)
def test_golden_allocation_valid_and_exempt_archetypes_pass_cleanly(
    valid_case_id: str,
    payload_builder: Any,
) -> None:
    assert valid_case_id
    plan = pbr.build_page_budget_and_density_plan(payload_builder())
    assert plan["passed"] is True, f"Unexpected failure on {valid_case_id}: {plan['issues']}"
    assert pbr.audit_page_budget_and_density_plan(plan)["passed"] is True


# ==============================================================================
# Suite 4: Visual-Prose Breathing Density ("堆表无述" & Pure-Text Wall) Matrix
# ==============================================================================


@pytest.mark.parametrize(
    ("density_err_id", "bad_section", "expected_code"),
    [
        (
            "three_consecutive_block_tables",
            {
                "id": "s-drivers-model",
                "title": "五、回归分析",
                "body": _cjk_prose(400),
                "blocks": [{"kind": "table"}, {"kind": "table"}, {"kind": "table"}],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "four_consecutive_block_tables_in_qc",
            {
                "id": "s-data-testing",
                "title": "三、信效度检验",
                "body": _cjk_prose(300),
                "blocks": [{"kind": "table"}, {"kind": "table"}, {"kind": "table"}, {"kind": "table"}],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "three_tables_with_tiny_stub_paragraph_under_12_chars",
            {
                "id": "s-sample-profile",
                "title": "四、描述统计",
                "body": _cjk_prose(300),
                "blocks": [
                    {"kind": "table"},
                    {"kind": "paragraph", "text": "见下表："},
                    {"kind": "table"},
                    {"kind": "table"},
                ],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "three_tables_with_formula_between_still_bare_tables",
            {
                "id": "s-drivers-model",
                "title": "五、模型估计",
                "body": _cjk_prose(300),
                "blocks": [
                    {"kind": "table"},
                    {"kind": "formula", "text": "y = ax + b"},
                    {"kind": "table"},
                    {"kind": "table"},
                ],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "three_consecutive_markdown_pipe_tables",
            {
                "id": "s-compare-tests",
                "title": "五、交叉列联检验",
                "body": _cjk_prose(300) + "\n\n" + _make_md_pipe_table(1) + "\n" + _make_md_pipe_table(2) + "\n" + _make_md_pipe_table(3),
                "blocks": [],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "three_markdown_pipe_tables_with_short_stub_between",
            {
                "id": "s-compare-tests",
                "title": "五、差异检验",
                "body": _make_md_pipe_table(1) + "\n续表：\n" + _make_md_pipe_table(2) + "\n再续：\n" + _make_md_pipe_table(3),
                "blocks": [],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "five_consecutive_block_tables",
            {
                "id": "s-segments-cluster",
                "title": "六、聚类检验",
                "body": _cjk_prose(200),
                "blocks": [{"kind": "table"} for _ in range(5)],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "pure_text_wall_2850_chars_in_intro",
            {
                "id": "s-intro-literature",
                "title": "（三）文献综述",
                "body": _cjk_prose(2850),
                "blocks": [],
            },
            "pure_text_wall_without_exhibit",
        ),
        (
            "pure_text_wall_3400_chars_in_design",
            {
                "id": "s-design-methods",
                "title": "（四）调查方法",
                "body": _cjk_prose(3400),
                "blocks": [],
            },
            "pure_text_wall_without_exhibit",
        ),
        (
            "pure_text_wall_3100_chars_in_empirical",
            {
                "id": "s-drivers-model",
                "title": "六、实证讨论",
                "body": _cjk_prose(3100),
                "blocks": [],
            },
            "pure_text_wall_without_exhibit",
        ),
        (
            "pure_text_wall_3600_chars_in_action",
            {
                "id": "s-conclusion-suggestions",
                "title": "（二）对策建议",
                "body": _cjk_prose(3600),
                "blocks": [],
            },
            "pure_text_wall_without_exhibit",
        ),
        (
            "pure_text_wall_via_paragraph_blocks_only",
            {
                "id": "s-plan-measures",
                "title": "七、治理举措",
                "body": "",
                "blocks": [{"kind": "paragraph", "text": _cjk_prose(1500)}, {"kind": "paragraph", "text": _cjk_prose(1500)}],
            },
            "pure_text_wall_without_exhibit",
        ),
        (
            "markdown_tables_stacked_even_when_chart_block_exists",
            {
                "id": "s-drivers-model",
                "title": "六、稳健性表格堆砌",
                "body": _make_md_pipe_table(1) + "\n" + _make_md_pipe_table(2) + "\n" + _make_md_pipe_table(3),
                "blocks": [{"kind": "chart", "caption": "图6-1"}],
            },
            "consecutive_bare_tables_without_prose",
        ),
        (
            "exact_threshold_2800_chars_pure_text_wall",
            {
                "id": "s-diagnosis-problems",
                "title": "（二）现存问题诊断",
                "body": _cjk_prose(2800),
                "blocks": [],
            },
            "pure_text_wall_without_exhibit",
        ),
    ],
)
def test_breathing_density_violations_pinpoint_section_and_remediation(
    density_err_id: str,
    bad_section: dict[str, Any],
    expected_code: str,
) -> None:
    assert density_err_id
    payload = _make_balanced_golden_report()
    payload["report"].insert(-2, bad_section)
    plan = pbr.build_page_budget_and_density_plan(payload)

    assert plan["passed"] is False
    assert plan["densityPassed"] is False
    assert plan["densityBalanced"] is False
    assert any(i["code"] == expected_code for i in plan["issues"])
    if expected_code == "consecutive_bare_tables_without_prose":
        assert bad_section["title"] in plan["consecutiveBareTableSections"]
    else:
        assert bad_section["title"] in plan["pureTextWallSections"]


@pytest.mark.parametrize(
    ("clean_density_id", "ok_section"),
    [
        (
            "two_consecutive_tables_with_prose_allowed",
            {
                "id": "s-data-pilot",
                "title": "（一）预调查检验",
                "body": _cjk_prose(220),
                "blocks": [{"kind": "table"}, {"kind": "table"}, {"kind": "paragraph", "text": _cjk_prose(180)}],
            },
        ),
        (
            "six_tables_properly_interleaved_with_prose",
            {
                "id": "s-data-testing",
                "title": "（三）正式检验",
                "body": _cjk_prose(200),
                "blocks": [
                    item
                    for _ in range(6)
                    for item in ({"kind": "table"}, {"kind": "paragraph", "text": _cjk_prose(90)})
                ],
            },
        ),
        (
            "tables_interleaved_with_charts_break_bare_table_streak",
            {
                "id": "s-sample-descriptive",
                "title": "（二）描述统计",
                "body": _cjk_prose(300),
                "blocks": [{"kind": "table"}, {"kind": "chart"}, {"kind": "table"}, {"kind": "chart"}, {"kind": "table"}],
            },
        ),
        (
            "three_md_pipe_tables_interleaved_with_prose",
            {
                "id": "s-compare-tests",
                "title": "（一）差异分析",
                "body": (
                    _make_md_pipe_table(1) + "\n" + _cjk_prose(80) + "\n\n"
                    + _make_md_pipe_table(2) + "\n" + _cjk_prose(80) + "\n\n"
                    + _make_md_pipe_table(3)
                ),
                "blocks": [],
            },
        ),
        (
            "long_3200_chars_with_one_table_not_text_wall",
            {
                "id": "s-drivers-model",
                "title": "（一）深入回归讨论",
                "body": _cjk_prose(3200),
                "blocks": [{"kind": "table", "caption": "表 5-1"}],
            },
        ),
        (
            "long_3200_chars_with_one_chart_not_text_wall",
            {
                "id": "s-segments-cluster",
                "title": "（一）深入分群讨论",
                "body": _cjk_prose(3200),
                "blocks": [{"kind": "chart", "caption": "图 6-1"}],
            },
        ),
        (
            "long_3200_chars_with_one_formula_not_text_wall",
            {
                "id": "s-design-sampling",
                "title": "（五）抽样推导",
                "body": _cjk_prose(3200),
                "blocks": [{"kind": "formula", "text": "Deff = 1 + (m-1)\\rho"}],
            },
        ),
        (
            "long_3200_chars_with_inline_display_math_not_text_wall",
            {
                "id": "s-drivers-model",
                "title": "（二）机制方程推导",
                "body": _cjk_prose(3100) + "\n\n$$\\mathrm{TE} = \\mathrm{CDE} + \\mathrm{INT}_{ref} + \\mathrm{INT}_{med} + \\mathrm{PIE}$$\n",
                "blocks": [],
            },
        ),
        (
            "just_below_wall_threshold_2750_chars_allowed",
            {
                "id": "s-conclusion-suggestions",
                "title": "（二）对策建议详述",
                "body": _cjk_prose(2750),
                "blocks": [],
            },
        ),
        (
            "long_3500_chars_references_exempt_from_text_wall",
            {
                "id": "s-references",
                "title": "参考文献",
                "part": "references",
                "body": _cjk_prose(3500),
                "blocks": [],
            },
        ),
        (
            "long_5000_chars_appendix_questionnaire_exempt",
            {
                "id": "s-appendix-q",
                "title": "附录二 完整访谈记录",
                "part": "appendix",
                "body": _cjk_prose(5000),
                "blocks": [],
            },
        ),
        (
            "two_md_pipe_tables_back_to_back_under_limit_3",
            {
                "id": "s-data-cleaning",
                "title": "（二）清洗双表",
                "body": _cjk_prose(250) + "\n\n" + _make_md_pipe_table(1) + "\n" + _make_md_pipe_table(2),
                "blocks": [],
            },
        ),
    ],
)
def test_breathing_density_clean_patterns_have_zero_false_positives(
    clean_density_id: str,
    ok_section: dict[str, Any],
) -> None:
    assert clean_density_id
    diag = pbr.analyze_section_density(ok_section)
    assert diag["densityPassed"] is True, f"False density hit on {clean_density_id}: {diag}"


# ==============================================================================
# Suite 5: Standalone Appendix, Idempotent Upsert, Blind-Safety & Auditor Matrix
# ==============================================================================


def test_upsert_page_budget_density_appendix_is_idempotent_and_self_isolated() -> None:
    base = _make_balanced_golden_report()
    orig_len = len(base["report"])

    once = pbr.upsert_page_budget_density_appendix(base)
    assert len(once["report"]) == orig_len + 1
    assert once["report"][-1]["id"] == pbr.PAGE_BUDGET_APPENDIX_SECTION_ID
    assert once["report"][-1]["title"] == pbr.PAGE_BUDGET_APPENDIX_TITLE

    twice = pbr.upsert_page_budget_density_appendix(once)
    thrice = pbr.upsert_page_budget_appendix(twice)
    assert len(twice["report"]) == orig_len + 1
    assert len(thrice["report"]) == orig_len + 1

    # Re-evaluating page budget after mounting the appendix must NOT alter mainEstimatedPages
    plan_before = pbr.build_page_budget_and_density_plan(base)
    plan_after = pbr.build_page_budget_and_density_plan(thrice)
    assert plan_before["mainEstimatedPages"] == plan_after["mainEstimatedPages"]
    assert plan_after["passed"] is True


@pytest.mark.parametrize(
    ("raw_dirty", "expected_clean_substr", "forbidden_substr"),
    [
        ("上海交通大学安泰经管学院助餐调查", "某高校", "上海交通大学"),
        ("指导教师：周明华 副教授", "匿名调研团队", "周明华"),
        ("参赛编号：2026ZDB00981", "已匿名脱敏", "2026ZDB00981"),
        ("联系电话：13987654321", "已匿名脱敏联系方式", "13987654321"),
        ("联系邮箱：team_lead@sjtu.edu.cn", "已匿名脱敏邮箱", "sjtu.edu.cn"),
        (_glue("\u3010篇幅诊断\u3011显著性 p = 0.000"), "p 值按原精度显示为 0.000", "p = 0.000"),
        (_glue("主色 #2B579A 与 ", "Q", "/A 问答"), "问辩", "#2B579A"),
        (_glue("依托", "大", "模", "型", "与", "提", "示", "词", "运行", "沙", "盒"), "智能辅助工具", _glue("大", "模", "型")),
    ],
)
def test_purify_page_budget_prose_redacts_blind_leaks_and_banned_tokens(
    raw_dirty: str,
    expected_clean_substr: str,
    forbidden_substr: str,
) -> None:
    cleaned = pbr.purify_page_budget_prose(raw_dirty)
    assert expected_clean_substr in cleaned
    assert forbidden_substr not in cleaned


@pytest.mark.parametrize(
    "safe_token",
    [
        "project-uuid-a071-07490912a3bc",
        "trace-021-88991122abcdef",
        "sha256-13812345678abcdef9876543210",
        "全国大学生与社区老年大学学习满意度调查",
    ],
)
def test_page_budget_blind_detector_exempts_uuid_v4_hashes_and_safe_nouns(safe_token: str) -> None:
    payload = _make_balanced_golden_report()
    payload["title"] = f"课题编号 {safe_token}"
    plan = pbr.build_page_budget_and_density_plan(payload)
    audit = pbr.audit_page_budget_and_density_plan(plan)
    assert audit["passed"] is True, f"False blind hit on {safe_token!r}: {audit}"
    assert safe_token in plan["reportTitle"]


@pytest.mark.parametrize(
    ("tamper_id", "tamper_fn", "expected_err_code"),
    [
        ("none_payload", lambda _p: None, "missing_planner_schema_or_pillars"),
        ("wrong_schema", lambda p: {**p, "schema": "WrongBudget/v0"}, "missing_planner_schema_or_pillars"),
        ("missing_sixth_pillar", lambda p: {**p, "pillars": p["pillars"][:5]}, "missing_planner_schema_or_pillars"),
        ("reordered_pillars", lambda p: {**p, "pillars": list(reversed(p["pillars"]))}, "missing_planner_schema_or_pillars"),
        ("over_65_pages_flag", lambda p: {**p, "mainEstimatedPages": 69, "withinPageLimit": False}, "main_page_limit_exceeded"),
        (
            "injected_intro_front_heavy_warning",
            lambda p: {
                **p,
                "passed": False,
                "issues": [{"code": "intro_front_heavy", "severity": "error", "detail": "绪论超限"}],
            },
            "intro_share_exceeds_golden_ceiling",
        ),
        (
            "injected_empirical_starved_warning",
            lambda p: {
                **p,
                "passed": False,
                "issues": [{"code": "empirical_core_starved", "severity": "error", "detail": "实证不足"}],
            },
            "empirical_share_below_golden_floor",
        ),
        (
            "injected_consecutive_tables_section",
            lambda p: {**p, "passed": False, "consecutiveBareTableSections": ["五、回归分析"]},
            "consecutive_bare_tables_without_prose",
        ),
        (
            "injected_pure_text_wall_section",
            lambda p: {**p, "passed": False, "pureTextWallSections": ["一、绪论"]},
            "pure_text_wall_without_exhibit",
        ),
        (
            "school_leak_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + "\n南京大学商学院调研组\n"},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "forbidden_bracket_in_summary",
            lambda p: {**p, "summaryText": _glue("\u3010违规括号\u3011")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "curly_braces_in_appendix",
            lambda p: {**p, "appendixSection": {**p["appendixSection"], "body": "模板残留 {page_num}"}},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "hex_color_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n配色 #", "1F4E79\n")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "zero_p_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n显著性 ", "p = 0.000\n")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "qa_slash_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n答辩 ", "Q", "/A\n")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "prompt_jargon_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n系统 ", "Pro", "mpt\n")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "llm_jargon_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n调用", "大", "模", "型\n")},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "sandbox_jargon_in_markdown",
            lambda p: {**p, "markdown": p["markdown"] + _glue("\n隔离", "沙", "盒\n")},
            "blind_or_formatting_hygiene_violation",
        ),
    ],
)
def test_audit_page_budget_and_density_plan_catches_all_18_adversarial_mutations(
    tamper_id: str,
    tamper_fn: Any,
    expected_err_code: str,
) -> None:
    assert tamper_id
    clean_plan = pbr.build_page_budget_and_density_plan(_make_balanced_golden_report())
    assert pbr.audit_page_budget_and_density_plan(clean_plan)["passed"] is True

    tampered = tamper_fn(deepcopy(clean_plan))
    audit = pbr.audit_page_budget_and_density_plan(tampered)
    assert audit["passed"] is False
    assert expected_err_code in audit["errorCodes"]


# ==============================================================================
# Suite 6: `submission_bundle_rules.py` Split & Optional 9th Piece Sealing
# ==============================================================================


def test_split_report_attaches_page_budget_check_and_routes_appendix_to_volume2() -> None:
    with_app = pbr.upsert_page_budget_density_appendix(_make_balanced_golden_report())
    split_res = sbr.split_report_main_and_appendix_sections(with_app)

    assert "pageBudgetCheck" in split_res
    assert split_res["pageBudgetCheck"]["schema"] == pbr.PAGE_BUDGET_PLANNER_SCHEMA
    assert split_res["pageBudgetCheck"]["passed"] is True

    main_ids = [s.get("id") for s in split_res["mainVolumeSections"]]
    app_ids = [s.get("id") for s in split_res["appendixVolumeSections"]]
    assert pbr.PAGE_BUDGET_APPENDIX_SECTION_ID not in main_ids
    assert pbr.PAGE_BUDGET_APPENDIX_SECTION_ID in app_ids


def test_submission_manifest_preserves_default_4_piece_and_seals_full_9_piece_bundle() -> None:
    assert len(sbr.BUNDLE_AUDIT_RULE_CODES) == 7
    clean_report = _make_balanced_golden_report()

    default_manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=48,
        report_payload=clean_report,
    )
    assert len(default_manifest["files"]) == 4
    assert default_manifest["pageBudgetCheck"]["passed"] is True
    assert sbr.audit_dual_volume_submission_manifest(default_manifest)["passed"] is True

    nine_piece_manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=48,
        include_defense_rehearsal=True,
        include_compliance_ledger=True,
        include_executive_policy_brief=True,
        include_consistency_ledger=True,
        include_page_budget_planner=True,
        report_payload=clean_report,
    )
    assert len(nine_piece_manifest["files"]) == 9
    pb_entry = next(f for f in nine_piece_manifest["files"] if f["slotId"] == "page_budget_planner_md")
    assert pb_entry["fileName"] == pbr.PAGE_BUDGET_PLANNER_FILENAME
    assert pb_entry["bytes"] > 200
    assert len(pb_entry["sha256"]) == 64
    expected_sha = hashlib.sha256(nine_piece_manifest["pageBudgetPlanner"]["markdown"].encode("utf-8")).hexdigest()
    assert pb_entry["sha256"] == expected_sha

    audit_9 = sbr.audit_dual_volume_submission_manifest(nine_piece_manifest)
    assert audit_9["passed"] is True
    assert audit_9["errorCount"] == 0
    assert audit_9["pageBudgetCheck"]["passed"] is True


@pytest.mark.parametrize(
    ("bundle_tamper_id", "mutator", "expected_bundle_err"),
    [
        (
            "corrupt_09_planner_sha256",
            lambda m: next(f for f in m["files"] if f["slotId"] == "page_budget_planner_md").update({"sha256": "invalid"}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "zero_bytes_09_planner",
            lambda m: next(f for f in m["files"] if f["slotId"] == "page_budget_planner_md").update({"bytes": 0}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "wrong_extension_09_planner",
            lambda m: next(f for f in m["files"] if f["slotId"] == "page_budget_planner_md").update({"fileName": "09_plan.txt"}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "over_65_pages_in_planner_blocks_bundle",
            lambda m: m["pageBudgetPlanner"].update({"mainEstimatedPages": 71, "withinPageLimit": False, "passed": False}),
            "main_volume_page_budget_exceeded",
        ),
        (
            "stacked_bare_tables_in_sealed_planner_blocks_bundle",
            lambda m: m["pageBudgetPlanner"].update(
                {"passed": False, "consecutiveBareTableSections": ["五、回归分析"]}
            ),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "blind_leak_in_planner_blocks_bundle",
            lambda m: m["pageBudgetPlanner"].update(
                {"markdown": m["pageBudgetPlanner"]["markdown"] + "\n中山大学岭南学院团队\n"}
            ),
            "blind_review_anonymity_violation",
        ),
    ],
)
def test_submission_manifest_audit_rejects_tampered_or_violated_09_page_budget_planner(
    bundle_tamper_id: str,
    mutator: Any,
    expected_bundle_err: str,
) -> None:
    assert bundle_tamper_id
    clean_report = _make_balanced_golden_report()
    manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=48,
        include_page_budget_planner=True,
        report_payload=clean_report,
    )
    mutator(manifest)
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is False
    assert expected_bundle_err in audit["errorCodes"]


# ==============================================================================
# Suite 7: Live Node Cross-Stack Parity (`page-budget-and-density-planner.ts`
#          + `competition-submission-bundle.ts` + All 4 Flagship Studies)
# ==============================================================================


@lru_cache(maxsize=1)
def _load_wave44_ts_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js runtime is required for Wave 44 cross-stack parity verification"
    node_script = """
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import {
  PAGE_BUDGET_PLANNER_SCHEMA,
  PAGE_BUDGET_PLANNER_EDITION,
  PAGE_BUDGET_MAIN_LIMIT,
  PAGE_BUDGET_MIN_SAFETY_MARGIN,
  PAGE_BUDGET_EMPIRICAL_MIN_PCT,
  PAGE_BUDGET_INTRO_MAX_PCT,
  PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT,
  PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT,
  PAGE_BUDGET_PLANNER_FILENAME,
  PAGE_BUDGET_APPENDIX_SECTION_ID,
  PAGE_BUDGET_APPENDIX_TITLE,
  PAGE_BUDGET_PILLAR_IDS,
  buildPageBudgetAndDensityPlan,
  upsertPageBudgetDensityAppendix,
} from './lib/page-budget-and-density-planner.ts';
import {
  SUBMISSION_BUNDLE_FILES,
  splitReportMainAndAppendixVolumes,
} from './lib/competition-submission-bundle.ts';

const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];

const flagship = {};
for (const [key, topic] of topics) {
  const pack = await buildRichDemoPack(topic);
  const reportInput = pack.report;
  const tsPlan = buildPageBudgetAndDensityPlan(reportInput, pack.design);
  const withAppendix = upsertPageBudgetDensityAppendix(reportInput, pack.design);
  const split = splitReportMainAndAppendixVolumes(withAppendix, pack.design);
  flagship[key] = {
    report: reportInput,
    design: pack.design,
    tsPlan,
    tsSplitBudgetPassed: split.pageBudgetCheck.passed,
    tsAppendixRoutedToVol2: split.appendixVolume.report.some(s => s.id === PAGE_BUDGET_APPENDIX_SECTION_ID)
      && !split.mainVolume.report.some(s => s.id === PAGE_BUDGET_APPENDIX_SECTION_ID),
  };
}

// Build 6 cross-stack dirty/boundary mutations on elderly_meal
const baseMeal = flagship.elderly_meal.report;
const baseDesign = flagship.elderly_meal.design;
const filler1k = '社区老年助餐服务质量与持续复购意愿实证分析表明流程透明与准点履约显著提升满意度。'.repeat(28);
const mdTable = '| 指标 | 均值 |\\n| --- | --- |\\n| A | 4.1 |\\n| B | 3.9 |\\n';

const dirtyCases = {};
{
  const m = structuredClone(baseMeal);
  m.report[1].body = filler1k.repeat(30);
  dirtyCases.over_65_pages = buildPageBudgetAndDensityPlan(m, baseDesign);
}
{
  const m = structuredClone(baseMeal);
  m.report[2].body = filler1k.repeat(12);
  dirtyCases.front_heavy_intro = buildPageBudgetAndDensityPlan(m, baseDesign);
}
{
  const m = structuredClone(baseMeal);
  m.report = m.report.filter(s => !/^s-(?:sample|compare|drivers|segments|diagnosis)/u.test(s.id));
  m.report[8].body = filler1k.repeat(4);
  dirtyCases.starved_empirical = buildPageBudgetAndDensityPlan(m, baseDesign);
}
{
  const m = structuredClone(baseMeal);
  m.report.splice(5, 0, {
    id: 's-stack-tables',
    title: '四、堆表无述异常节',
    body: mdTable + '\\n' + mdTable + '\\n' + mdTable,
    source: '',
  });
  dirtyCases.three_bare_tables = buildPageBudgetAndDensityPlan(m, baseDesign);
}
{
  const m = structuredClone(baseMeal);
  m.report.splice(5, 0, {
    id: 's-wall-text',
    title: '四、超长纯文字疲劳墙',
    body: filler1k.repeat(4),
    source: '',
  });
  dirtyCases.pure_text_wall = buildPageBudgetAndDensityPlan(m, baseDesign);
}
{
  const m = structuredClone(baseMeal);
  m.report.push({
    id: 's-app-extra',
    title: '附录六 补充超长原始数据字典',
    body: filler1k.repeat(25),
    source: '',
  });
  dirtyCases.appendix_isolated_clean = buildPageBudgetAndDensityPlan(m, baseDesign);
}

console.log(JSON.stringify({
  constants: {
    schema: PAGE_BUDGET_PLANNER_SCHEMA,
    edition: PAGE_BUDGET_PLANNER_EDITION,
    mainLimit: PAGE_BUDGET_MAIN_LIMIT,
    minSafetyMargin: PAGE_BUDGET_MIN_SAFETY_MARGIN,
    empiricalMinPct: PAGE_BUDGET_EMPIRICAL_MIN_PCT,
    introMaxPct: PAGE_BUDGET_INTRO_MAX_PCT,
    textWallLimit: PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT,
    consecTableLimit: PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT,
    filename: PAGE_BUDGET_PLANNER_FILENAME,
    appendixId: PAGE_BUDGET_APPENDIX_SECTION_ID,
    appendixTitle: PAGE_BUDGET_APPENDIX_TITLE,
    pillarIds: PAGE_BUDGET_PILLAR_IDS,
    bundleFiles: SUBMISSION_BUNDLE_FILES,
  },
  flagship,
  dirtyCases,
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", node_script],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=90,
        check=False,
    )
    assert proc.returncode == 0, f"Wave 44 Node TS parity bridge failed:\n{proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_wave44_constants_and_bundle_files_exact_parity() -> None:
    snap = _load_wave44_ts_parity_snapshot()
    c = snap["constants"]
    assert c["schema"] == pbr.PAGE_BUDGET_PLANNER_SCHEMA
    assert c["edition"] == pbr.PAGE_BUDGET_PLANNER_EDITION
    assert c["mainLimit"] == pbr.PAGE_BUDGET_MAIN_LIMIT == 65
    assert c["minSafetyMargin"] == pbr.PAGE_BUDGET_MIN_SAFETY_MARGIN == 2
    assert c["empiricalMinPct"] == pbr.PAGE_BUDGET_EMPIRICAL_MIN_PCT == 42
    assert c["introMaxPct"] == pbr.PAGE_BUDGET_INTRO_MAX_PCT == 16
    assert c["textWallLimit"] == pbr.PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT == 2800
    assert c["consecTableLimit"] == pbr.PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT == 3
    assert c["filename"] == pbr.PAGE_BUDGET_PLANNER_FILENAME == sbr.PAGE_BUDGET_PLANNER_FILENAME
    assert c["appendixId"] == pbr.PAGE_BUDGET_APPENDIX_SECTION_ID == sbr.PAGE_BUDGET_APPENDIX_SECTION_ID
    assert c["appendixTitle"] == pbr.PAGE_BUDGET_APPENDIX_TITLE == sbr.PAGE_BUDGET_APPENDIX_TITLE
    assert tuple(c["pillarIds"]) == pbr.PAGE_BUDGET_PILLAR_IDS
    assert c["bundleFiles"] == sbr.SUBMISSION_BUNDLE_FILES


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_golden_budget_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_pass_65_page_golden_budget_in_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave44_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    ts_plan = entry["tsPlan"]
    py_plan = pbr.build_page_budget_and_density_plan(entry["report"], entry["design"])

    assert ts_plan["passed"] is True, f"TS false positive on {pack_key}: {ts_plan['warnings']}"
    assert py_plan["passed"] is True, f"PY false positive on {pack_key}: {py_plan['issues']}"
    assert ts_plan["mainEstimatedPages"] == py_plan["mainEstimatedPages"]
    assert 40 <= py_plan["mainEstimatedPages"] <= 63
    assert py_plan["safetyMarginPages"] >= 2
    assert ts_plan["empiricalCoreSharePct"] >= 42.0
    assert py_plan["empiricalCoreSharePct"] >= 42.0
    assert abs(ts_plan["empiricalCoreSharePct"] - py_plan["empiricalCoreSharePct"]) <= 1.5
    assert ts_plan["introSharePct"] <= 16.0
    assert py_plan["introSharePct"] <= 16.0
    assert abs(ts_plan["introSharePct"] - py_plan["introSharePct"]) <= 1.5
    assert ts_plan["consecutiveBareTableSections"] == py_plan["consecutiveBareTableSections"] == []
    assert ts_plan["pureTextWallSections"] == py_plan["pureTextWallSections"] == []
    assert entry["tsSplitBudgetPassed"] is True
    assert entry["tsAppendixRoutedToVol2"] is True

    # Both TS and PY outputs pass Python's deterministic auditor cleanly
    assert pbr.audit_page_budget_and_density_plan(ts_plan)["passed"] is True
    assert pbr.audit_page_budget_and_density_plan(py_plan)["passed"] is True


@pytest.mark.parametrize(
    "pillar_idx",
    list(range(6)),
    ids=[f"elderly_meal_pillar_{i + 1:02d}_{pbr.PAGE_BUDGET_PILLAR_IDS[i]}" for i in range(6)],
)
def test_flagship_elderly_meal_all_6_pillars_align_between_ts_and_py(pillar_idx: int) -> None:
    snap = _load_wave44_ts_parity_snapshot()
    entry = snap["flagship"]["elderly_meal"]
    ts_row = entry["tsPlan"]["pillars"][pillar_idx]
    py_plan = pbr.build_page_budget_and_density_plan(entry["report"], entry["design"])
    py_row = py_plan["pillars"][pillar_idx]

    assert ts_row["id"] == py_row["id"] == pbr.PAGE_BUDGET_PILLAR_IDS[pillar_idx]
    assert abs(ts_row["sectionCount"] - py_row["sectionCount"]) <= 1
    assert abs(ts_row["sharePct"] - py_row["sharePct"]) <= 1.0


@pytest.mark.parametrize(
    ("pack_key", "e2e_mode"),
    [
        (pk, mode)
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("manifest_9th_piece_seal", "volume2_appendix_routing", "booktabs_6_pillar_rows")
    ],
    ids=[
        f"flagship_w44_e2e_{pk}_{mode}"
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("manifest_9th_piece_seal", "volume2_appendix_routing", "booktabs_6_pillar_rows")
    ],
)
def test_all_four_flagship_studies_9th_piece_seal_volume2_split_and_booktabs(
    pack_key: str,
    e2e_mode: str,
) -> None:
    snap = _load_wave44_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    report = entry["report"]
    design = entry["design"]

    if e2e_mode == "manifest_9th_piece_seal":
        manifest = sbr.build_dual_volume_submission_manifest(
            title=report["title"],
            artifacts=_make_four_piece_artifacts(),
            main_volume_pages=entry["tsPlan"]["mainEstimatedPages"],
            include_defense_rehearsal=True,
            include_compliance_ledger=True,
            include_executive_policy_brief=True,
            include_consistency_ledger=True,
            include_page_budget_planner=True,
            report_payload=report,
        )
        assert len(manifest["files"]) == 9
        audit = sbr.audit_dual_volume_submission_manifest(manifest)
        assert audit["passed"] is True, f"Flagship {pack_key} 9-piece audit failed: {audit}"
    elif e2e_mode == "volume2_appendix_routing":
        upserted = pbr.upsert_page_budget_density_appendix(report, design)
        split = sbr.split_report_main_and_appendix_sections(upserted)
        assert split["pageBudgetCheck"]["passed"] is True
        assert any(s.get("id") == pbr.PAGE_BUDGET_APPENDIX_SECTION_ID for s in split["appendixVolumeSections"])
        assert not any(s.get("id") == pbr.PAGE_BUDGET_APPENDIX_SECTION_ID for s in split["mainVolumeSections"])
    else:
        py_plan = pbr.build_page_budget_and_density_plan(report, design)
        for spec in pbr.PAGE_BUDGET_PILLAR_SPECS:
            assert spec["label"] in py_plan["booktabsMarkdown"]
            assert spec["label"] in py_plan["appendixSection"]["body"]


@pytest.mark.parametrize(
    ("dirty_key", "expected_pass", "expected_audit_code"),
    [
        ("over_65_pages", False, "main_page_limit_exceeded"),
        ("front_heavy_intro", False, "intro_share_exceeds_golden_ceiling"),
        ("starved_empirical", False, "empirical_share_below_golden_floor"),
        ("three_bare_tables", False, "consecutive_bare_tables_without_prose"),
        ("pure_text_wall", False, "pure_text_wall_without_exhibit"),
        ("appendix_isolated_clean", True, ""),
    ],
)
def test_cross_stack_dirty_and_appendix_mutations_align_between_ts_and_py(
    dirty_key: str,
    expected_pass: bool,
    expected_audit_code: str,
) -> None:
    snap = _load_wave44_ts_parity_snapshot()
    ts_res = snap["dirtyCases"][dirty_key]
    assert ts_res["passed"] is expected_pass, f"TS unexpected passed={ts_res['passed']} on {dirty_key}"

    base_meal = deepcopy(snap["flagship"]["elderly_meal"]["report"])
    design = snap["flagship"]["elderly_meal"]["design"]
    filler1k = "社区老年助餐服务质量与持续复购意愿实证分析表明流程透明与准点履约显著提升满意度。" * 28
    md_tbl = "| 指标 | 均值 |\n| --- | --- |\n| A | 4.1 |\n| B | 3.9 |\n"

    if dirty_key == "over_65_pages":
        base_meal["report"][1]["body"] = filler1k * 30
    elif dirty_key == "front_heavy_intro":
        base_meal["report"][2]["body"] = filler1k * 12
    elif dirty_key == "starved_empirical":
        base_meal["report"] = [
            s for s in base_meal["report"] if not re.match(r"^s-(?:sample|compare|drivers|segments|diagnosis)", s["id"])
        ]
        base_meal["report"][8]["body"] = filler1k * 4
    elif dirty_key == "three_bare_tables":
        base_meal["report"].insert(
            5,
            {"id": "s-stack-tables", "title": "四、堆表无述异常节", "body": f"{md_tbl}\n{md_tbl}\n{md_tbl}", "source": ""},
        )
    elif dirty_key == "pure_text_wall":
        base_meal["report"].insert(
            5,
            {"id": "s-wall-text", "title": "四、超长纯文字疲劳墙", "body": filler1k * 4, "source": ""},
        )
    else:
        base_meal["report"].append(
            {"id": "s-app-extra", "title": "附录六 补充超长原始数据字典", "body": filler1k * 25, "source": ""}
        )

    py_res = pbr.build_page_budget_and_density_plan(base_meal, design)
    assert py_res["passed"] is expected_pass, f"PY unexpected passed={py_res['passed']} on {dirty_key}"

    ts_audit = pbr.audit_page_budget_and_density_plan(ts_res)
    py_audit = pbr.audit_page_budget_and_density_plan(py_res)
    assert ts_audit["passed"] is expected_pass
    assert py_audit["passed"] is expected_pass
    if not expected_pass:
        assert expected_audit_code in ts_audit["errorCodes"]
        assert expected_audit_code in py_audit["errorCodes"]
