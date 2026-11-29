"""Permanent CI guard `CI-BE-70` (Wave 43): Cross-Chapter & Cross-Carrier Statistical Consistency Ledger.

Verifies `multi_agent/cross_chapter_consistency_rules.py`, upgraded `multi_agent/submission_bundle_rules.py`,
and live cross-stack parity with `apps/frontend/lib/cross-chapter-consistency-ledger.ts` +
`apps/frontend/lib/competition-submission-bundle.ts` + all 4 flagship `rich-study.ts` packs:
1. Pure-stdlib AST isolation (zero cross-role imports) and strict raw-source hygiene across all Wave 43 owned files;
2. Five-carrier (`abstract`, `main_body`, `standalone_appendix`, `roadshow_slides`, `executive_brief`) sample
   denominator funnel reconciliation (`raw_sample_n`, `formal_valid_n`, `conditional_sub_n`, `pilot_sample_n`)
   with zero false positives on pilot, skip-routed sub-samples, Kish `n_eff`, and MDE trial targets;
3. Core psychometric (`cronbach_alpha`, `kmo_measure`), model-fit (`adjusted_r2`, `roc_auc`, `cluster_count_k`),
   and conclusion polarity (`primary_polarity`) contradiction detection and multi-model exemptions;
4. Standalone Volume 2 appendix (`appendix-cross-chapter-consistency`), idempotent upsert, blind-review redaction
   (with UUID-v4 / SHA-256 safety), and adversarial `audit_cross_chapter_consistency_ledger` rule coverage;
5. `submission_bundle_rules.py` dual-volume split `consistencyCheck` and optional 8th piece (`08_...md`) sealing;
6. Live Node `--experimental-strip-types` parity across all 4 flagship studies (`0` false positives) + dirty mutations.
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

from multi_agent import cross_chapter_consistency_rules as ccr
from multi_agent import submission_bundle_rules as sbr

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parents[1]
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"
CONSISTENCY_RULES_PATH = BACKEND_ROOT / "src" / "multi_agent" / "cross_chapter_consistency_rules.py"
BUNDLE_RULES_PATH = BACKEND_ROOT / "src" / "multi_agent" / "submission_bundle_rules.py"
SELF_TEST_PATH = Path(__file__).resolve()

WAVE43_OWNED_FILES: tuple[tuple[str, Path], ...] = (
    ("cross_chapter_consistency_rules.py", CONSISTENCY_RULES_PATH),
    ("submission_bundle_rules.py", BUNDLE_RULES_PATH),
    ("test_cross_chapter_number_and_slide_consistency_guard.py", SELF_TEST_PATH),
)

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区老年助餐服务使用意愿与满意度调查"),
    ("ai_learning", "大学生生成式人工智能辅助专业学习的体验与学术规范认知调查"),
    ("heritage_tourism", "非遗古镇沉浸式夜游体验质量与游客重游意愿调查"),
    ("instant_retail", "县域青年即时零售消费习惯与履约满意度调查"),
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


def _make_clean_baseline_payload() -> dict[str, Any]:
    """Construct a clean 5-carrier report payload with realistic multi-layer survey statistics."""
    return {
        "title": "城市社区老年助餐服务使用意愿与满意度实证调查",
        "dataset": {"validN": 624},
        "quality": {
            "results": [
                {
                    "id": "res-pilot",
                    "method": "pilot",
                    "title": "小样本预调查信效度检验",
                    "n": 48,
                    "total": 52,
                    "classification": "user-provided",
                    "metrics": [{"label": "预试 Cronbach's α", "value": 0.854}],
                },
                {
                    "id": "res-efa",
                    "method": "factor",
                    "title": "正式综合量表信效度与探索性因子分析",
                    "n": 624,
                    "total": 668,
                    "classification": "user-provided",
                    "metrics": [
                        {"label": "综合量表 Cronbach's α", "value": 0.912},
                        {"label": "子量表 Cronbach's α", "value": 0.846},
                        {"label": "KMO", "value": 0.892},
                    ],
                },
                {
                    "id": "res-ols",
                    "method": "regression",
                    "title": "助餐满意度多元线性回归与二元留存判别",
                    "n": 514,
                    "total": 624,
                    "classification": "user-provided",
                    "metrics": [
                        {"label": "调整 R²", "value": 0.506},
                        {"label": "McFadden 伪 R²", "value": 0.284},
                        {"label": "ROC AUC", "value": 0.812},
                    ],
                },
                {
                    "id": "res-cluster",
                    "method": "cluster",
                    "title": "体验者六维 K-means 分群剖析",
                    "n": 514,
                    "total": 624,
                    "classification": "user-provided",
                    "metrics": [{"label": "聚类数", "value": 3}],
                },
            ]
        },
        "report": [
            {
                "id": "s-abs",
                "title": "摘要",
                "part": "abstract",
                "body": (
                    "本研究面向社区老年群体正式发放问卷 668 份，经四阶清洗后保留正式有效样本量 $n=624$（其中实际体验者子样本 $n=514$，正式调查前预调查有效 $n=48$）。"
                    "正式综合量表 $\\alpha=0.912$，$\\mathrm{KMO}=0.892$；多元回归调整 $R^2=0.506$，二元响应模型 AUC 为 0.812，"
                    "六维 K-means 聚类优选 $k=3$ 类人群；餐品营养与准点履约质量同总体满意度呈显著正向净关联。"
                ),
            },
            {
                "id": "s-sampling",
                "title": "第二章 抽样设计与四阶数据清洗",
                "body": (
                    "正式调查前开展独立小样本预调查，回收有效问卷 n = 48 份。正式阶段累计发放问卷 668 份，剔除注意力未过与直线作答无效卷 44 份，"
                    "最终锁定正式有效样本量 n = 624 份（事后分层加权有效样本量 n_eff = 596）；其中实际体验者子样本 n = 514，主动填写实质建议 n = 182。"
                ),
            },
            {
                "id": "s-measurement",
                "title": "第三章 量表信效度与测量模型检验",
                "body": (
                    "基于正式有效样本 n = 624（双侧显著性水准 α = 0.05），正式综合量表 Cronbach's α = 0.912，各维度子量表 Cronbach's α = 0.846；"
                    "探索性因子分析 KMO = 0.892，Bartlett 球形检验 p < 0.0001。"
                ),
            },
            {
                "id": "s-modeling",
                "title": "第四章 核心回归归因与异质性聚类分析",
                "body": (
                    "在体验者子样本 n = 514 中，OLS 多元回归调整 R² = 0.506，餐品营养与准点履约质量对总体满意度呈显著正向净关联（排队等待痛点呈显著负向关联）；"
                    "二元 Logistic 模型 McFadden 伪 R² = 0.284，ROC AUC = 0.812；内生潜变量解释率 R² = 0.618。"
                    "六维 K-means 聚类优选 k = 3 类客群：第1类（高频刚需养老群）、第2类（价格敏感观望群）、第3类（品质挑剔改善群）。"
                ),
            },
            {
                "id": "s-action",
                "title": "第五章 四类细分人群差异化治理与试点测算",
                "body": (
                    "结合三类已体验聚类客群与未使用潜在群构建四类细分人群治理路线图；后续整群随机对照扩面试验按把握度 80% 测算每组样本下限 n >= 433 例。"
                ),
            },
            {
                "id": "appendix-cleaning",
                "title": "附录 四阶数据清洗与分母核验台账",
                "part": "appendix",
                "standaloneAppendix": True,
                "body": (
                    "原始发放问卷 668 份，四阶质控保留正式有效样本 n = 624 份，条件跳答体验者子样本 n = 514，独立预调查有效样本 n = 48。"
                ),
            },
        ],
        "slides": [
            {
                "title": "抽样严谨性：发放 668 份锁定有效样本 n = 624",
                "body": "独立预调查有效 n = 48；正式有效样本 n = 624，体验者子样本 n = 514；综合量表 α = 0.912，KMO = 0.892。",
                "notes": "口播提示：交代 668 份至 624 份的四阶清洗漏斗。",
            },
            {
                "title": "实证主结论：准点履约呈显著正向净关联（调整 R² = 0.506）",
                "body": "多元线性回归调整 R² = 0.506，二元复购判别 AUC = 0.812；K-means 聚类优选 k = 3 类人群。",
                "notes": "防守备注：区分调整 R² = 0.506 与 Logistic 伪 R² = 0.284。",
            },
        ],
        "executiveBrief": {
            "sampleBoundary": "基于社区老年助餐正式调查有效样本底座（n = 624，初始发放问卷 668 份，体验者子样本 n = 514）。",
            "motherInsight": "准点履约与餐品营养对总体满意度呈显著正向净关联（调整 R² = 0.506，AUC = 0.812），K-means 聚类识别出 k = 3 类重点客群。",
            "keyFindings": [
                {
                    "title": "核心量表与模型稳健",
                    "evidence": "综合量表 Cronbach's α = 0.912，KMO = 0.892。",
                    "boundaryNote": "仅代表抽样框内受访老年群体。",
                }
            ],
        },
    }


def _make_four_piece_artifacts() -> dict[str, bytes]:
    return {
        "main_report_docx": b"PK\x03\x04wave43-main-volume-docx-payload",
        "appendix_volume_docx": b"PK\x03\x04wave43-appendix-volume-docx-payload",
        "roadshow_pptx": b"PK\x03\x04wave43-roadshow-ten-slides-pptx-payload",
        "defense_handcard_md": "# 评委追问防守手卡\n\n四段式应答口令齐全。\n".encode("utf-8"),
    }


# ==============================================================================
# Suite 1: Pure-Stdlib AST Isolation, Raw-Source Hygiene & Schema Invariants
# ==============================================================================


@pytest.mark.parametrize(
    ("mod_label", "mod_path"),
    [
        ("cross_chapter_consistency_rules", CONSISTENCY_RULES_PATH),
        ("submission_bundle_rules", BUNDLE_RULES_PATH),
    ],
)
def test_wave43_backend_modules_have_zero_cross_role_ast_imports(mod_label: str, mod_path: Path) -> None:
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


@pytest.mark.parametrize(("file_label", "file_path"), WAVE43_OWNED_FILES)
def test_wave43_owned_files_enforce_lf_and_source_hygiene(file_label: str, file_path: Path) -> None:
    raw_bytes = file_path.read_bytes()
    assert b"\r\n" not in raw_bytes, f"{file_label} contains CRLF line endings"
    text = raw_bytes.decode("utf-8")

    # Zero forbidden fullwidth brackets in source code
    assert re.search(r"[\u3010\u3011\u300c\u300d\u300e\u300f]", text) is None, f"{file_label} has forbidden brackets"
    # Zero hardcoded Windows/macOS/Linux user paths
    host_prefix = _glue("C:", "\\Users\\")
    unix_prefix = _glue("/home/", "user")
    assert host_prefix.lower() not in text.lower(), f"{file_label} leaks Windows host path"
    assert unix_prefix not in text.lower(), f"{file_label} leaks Unix host path"
    # Zero focused-test or skipped-test markers
    only_tok = _glue(".on", "ly(")
    skip_tok = _glue("pytest", ".skip(")
    assert only_tok not in text, f"{file_label} contains focused test marker"
    assert skip_tok not in text, f"{file_label} contains pytest skip marker"
    # Zero banned internal tech tokens
    for tok in BANNED_RAW_SOURCE_TOKENS:
        assert tok not in text, f"{file_label} leaks banned token {tok!r}"


@pytest.mark.parametrize("carrier_id", ccr.CONSISTENCY_CARRIER_IDS)
def test_five_canonical_carrier_ids_and_labels_registered(carrier_id: str) -> None:
    assert carrier_id in ccr.CONSISTENCY_CARRIER_LABELS
    assert len(ccr.CONSISTENCY_CARRIER_LABELS[carrier_id]) >= 4


@pytest.mark.parametrize("metric_key", ccr.CONSISTENCY_METRIC_KEYS)
def test_ten_canonical_metric_keys_and_specs_registered(metric_key: str) -> None:
    assert metric_key in ccr.CONSISTENCY_METRIC_IDS
    assert metric_key in ccr.CONSISTENCY_METRIC_LABELS
    spec = next((s for s in ccr.CONSISTENCY_METRIC_SPECS if s["key"] == metric_key), None)
    assert spec is not None
    assert spec["category"] in {"denominator", "psychometric", "model_fit", "polarity"}


@pytest.mark.parametrize("rule_code", ccr.CONSISTENCY_AUDIT_RULE_CODES)
def test_six_consistency_audit_rule_codes_are_snake_case(rule_code: str) -> None:
    assert re.fullmatch(r"[a-z][a-z0-9_]{8,60}", rule_code) is not None


def test_schema_edition_and_filename_constants_align_between_modules() -> None:
    assert ccr.CROSS_CHAPTER_CONSISTENCY_SCHEMA == "CrossChapterConsistencyLedger/v1"
    assert ccr.CONSISTENCY_LEDGER_EDITION == "第十七届"
    assert ccr.CONSISTENCY_LEDGER_FILENAME == "08_全卷跨章统计口径与图表数值一致性对账单.md"
    assert ccr.CONSISTENCY_APPENDIX_SECTION_ID == "appendix-cross-chapter-consistency"
    assert ccr.CONSISTENCY_APPENDIX_TITLE == "附录 全卷跨章统计口径与图表数值一致性对账表"
    assert sbr.CONSISTENCY_LEDGER_FILENAME == ccr.CONSISTENCY_LEDGER_FILENAME
    assert sbr.CONSISTENCY_APPENDIX_SECTION_ID == ccr.CONSISTENCY_APPENDIX_SECTION_ID
    assert sbr.CONSISTENCY_APPENDIX_TITLE == ccr.CONSISTENCY_APPENDIX_TITLE
    assert sbr.SUBMISSION_BUNDLE_FILES["consistencyLedgerMd"] == ccr.CONSISTENCY_LEDGER_FILENAME


# ==============================================================================
# Suite 2: Sample Denominator Funnel Contradictions & Multi-Layer Exemptions
# ==============================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_metric", "expected_carrier", "expected_code"),
    [
        (
            "abstract_formal_n_640_vs_body_624",
            lambda p: p["report"][0].update({"body": "本研究保留正式有效样本量 n = 640，调整 R² = 0.506。"}),
            "formal_valid_n",
            "abstract",
            "sample_denominator_contradiction",
        ),
        (
            "intra_body_chapter4_formal_n_580_vs_624",
            lambda p: p["report"][3].update({"body": "在全样本有效样本 n = 580 中，多元回归调整 R² = 0.506。"}),
            "formal_valid_n",
            "main_body",
            "sample_denominator_contradiction",
        ),
        (
            "appendix_formal_n_595_vs_624",
            lambda p: p["report"][5].update({"body": "四阶质控后保留正式有效样本 n = 595 份。"}),
            "formal_valid_n",
            "standalone_appendix",
            "sample_denominator_contradiction",
        ),
        (
            "slide_body_formal_n_700_drift",
            lambda p: p["slides"][0].update({"body": "正式有效样本 n = 700，综合量表 α = 0.912。"}),
            "formal_valid_n",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "slide_notes_formal_n_810_drift",
            lambda p: p["slides"][1].update({"notes": "口播强调全样本 n = 810 份支撑实证结论。"}),
            "formal_valid_n",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "executive_brief_formal_n_550_drift",
            lambda p: p["executiveBrief"].update({"sampleBoundary": "基于正式调查有效样本底座（n = 550）。"}),
            "formal_valid_n",
            "executive_brief",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_raw_sample_720_vs_668",
            lambda p: p["report"][0].update({"body": "本研究正式发放问卷 720 份，保留有效样本量 n = 624。"}),
            "raw_sample_n",
            "abstract",
            "sample_denominator_contradiction",
        ),
        (
            "slide_raw_sample_800_drift",
            lambda p: p["slides"][0].update({"title": "正式回收 800 份问卷锁定高质量数据"}),
            "raw_sample_n",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "brief_raw_sample_750_drift",
            lambda p: p["executiveBrief"].update({"sampleBoundary": "正式发放问卷 750 份，有效样本底座（n = 624）。"}),
            "raw_sample_n",
            "executive_brief",
            "slide_or_brief_number_drift",
        ),
        (
            "inverted_funnel_valid_680_gt_raw_600",
            lambda p: (
                p.update({"dataset": {"validN": 680}, "quality": {"results": [{"id": "r1", "method": "factor", "title": "正式量表", "n": 680, "total": 600}]}}),
                p["report"][1].update({"body": "正式发放问卷 600 份，最终保留有效样本 n = 680 份。"}),
            ),
            "formal_valid_n",
            "main_body",
            "sample_denominator_contradiction",
        ),
        (
            "subsample_660_exceeds_formal_624",
            lambda p: p["slides"][0].update({"body": "正式有效样本 n = 624，实际体验者子样本 n = 660。"}),
            "conditional_sub_n",
            "roadshow_slides",
            "sample_denominator_contradiction",
        ),
        (
            "slide_unregistered_subsample_490_vs_514",
            lambda p: p["slides"][0].update({"body": "正式有效样本 n = 624，体验者子样本 n = 490。"}),
            "conditional_sub_n",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_unregistered_subsample_475_vs_514",
            lambda p: p["report"][0].update({"body": "保留正式有效样本 n = 624（体验者子样本 n = 475）。"}),
            "conditional_sub_n",
            "abstract",
            "sample_denominator_contradiction",
        ),
        (
            "abstract_pilot_35_vs_48",
            lambda p: p["report"][0].update({"body": "预调查有效样本 n = 35，正式有效样本 n = 624。"}),
            "pilot_sample_n",
            "abstract",
            "sample_denominator_contradiction",
        ),
        (
            "slide_pilot_60_vs_48",
            lambda p: p["slides"][0].update({"body": "独立预调查有效 n = 60；正式有效样本 n = 624。"}),
            "pilot_sample_n",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "dataset_anchor_624_catches_all_text_605",
            lambda p: (
                p.update({"quality": {"results": []}}),
                p["report"][0].update({"body": "正式有效样本 n = 605。"}),
                p["report"][1].update({"body": "保留有效样本 n = 605。"}),
            ),
            "formal_valid_n",
            "abstract",
            "sample_denominator_contradiction",
        ),
    ],
)
def test_sample_denominator_contradiction_matrix_pinpoints_carrier_and_remediation(
    case_id: str,
    mutator: Any,
    expected_metric: str,
    expected_carrier: str,
    expected_code: str,
) -> None:
    assert case_id
    payload = _make_clean_baseline_payload()
    mutator(payload)
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)

    assert ledger["passed"] is False
    assert ledger["consistencyPassed"] is False
    assert ledger["conflictCount"] >= 1
    matched = [
        c
        for c in ledger["conflicts"]
        if c["metricKey"] == expected_metric and c["carrierId"] == expected_carrier
    ]
    assert matched, f"Expected ({expected_metric}, {expected_carrier}) in conflicts, got {ledger['conflicts']}"
    assert matched[0]["code"] == expected_code
    assert matched[0]["remediationValue"] != "—"

    audit = ccr.audit_cross_chapter_consistency_ledger(ledger)
    assert audit["passed"] is False
    assert expected_code in audit["errorCodes"]


@pytest.mark.parametrize(
    ("exemption_id", "extra_body_clause"),
    [
        ("baseline_all_five_carriers_aligned", ""),
        ("pilot_clause_in_same_sentence", "正式发放前预试调查回收有效问卷 n = 48 份，正式保留有效样本 n = 624 份。"),
        ("experienced_skip_subsample_clause", "条件跳答实际体验者子样本 n = 514 份纳入满意回归模型。"),
        ("open_text_active_respondent_clause", "开放题主动填写实质改进建议者 n = 182 份完成双人扎根编码。"),
        ("kish_weighted_neff_clause", "按年龄与街道事后分层加权校准后 Kish 加权有效样本量 n_eff = 596。"),
        ("mde_trial_per_arm_clause", "社区试点扩面试验按双侧 α = 0.05、把握度 80% 测算每组样本下限 n >= 433 例。"),
        ("single_arm_pilot_trial_clause", "30 天平行对照试运行单组最小观测规模设定为每组 n = 120 例。"),
        ("rejected_invalid_sheets_clause", "四阶质控累计剔除注意力陷阱未过与直线作答废卷 44 份。"),
        ("latex_wrapped_valid_n_clause", "全样本锁定量化基准 $n=624$ 份且体验者子样本 $n=514$ 份。"),
        ("parenthetical_valid_base_clause", "正式调查有效样本底座（n = 624）支撑后续结构参数推断。"),
    ],
)
def test_multi_layer_sample_mentions_produce_zero_false_positives(
    exemption_id: str,
    extra_body_clause: str,
) -> None:
    assert exemption_id
    payload = _make_clean_baseline_payload()
    if extra_body_clause:
        payload["report"][1]["body"] += " " + extra_body_clause
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)

    assert ledger["passed"] is True, f"Unexpected conflict on {exemption_id}: {ledger['conflicts']}"
    assert ledger["conflictCount"] == 0
    assert ledger["denominatorChain"]["formalValidN"] == 624
    assert ledger["denominatorChain"]["rawSampleN"] == 668
    assert ledger["denominatorChain"]["pilotSampleN"] == 48
    assert 514 in ledger["denominatorChain"]["conditionalSubSampleNs"]
    assert ledger["denominatorChain"]["hierarchyValid"] is True


def test_raw_markdown_string_input_supports_preflight_mode_clean_and_dirty() -> None:
    clean_md = (
        "# 智慧课堂学习行为实证调查报告\n"
        "## 摘要\n"
        "正式发放问卷 650 份，清洗后保留有效样本 n = 612，综合量表 Cronbach's α = 0.904，调整 R² = 0.488。\n"
        "## 第三章 抽样与实证结果\n"
        "累计发放问卷 650 份，保留正式有效样本 n = 612，综合量表 Cronbach's α = 0.904，多元回归调整 R² = 0.488。\n"
        "## 附录 数据清洗台账\n"
        "正式有效样本 n = 612。\n"
    )
    clean_ledger = ccr.build_cross_chapter_consistency_ledger(clean_md, synthesize_missing_brief=False)
    assert clean_ledger["passed"] is True
    assert clean_ledger["denominatorChain"]["formalValidN"] == 612

    dirty_md = clean_md.replace("保留有效样本 n = 612，综合量表", "保留有效样本 n = 638，综合量表")
    dirty_ledger = ccr.build_cross_chapter_consistency_ledger(dirty_md, synthesize_missing_brief=False)
    assert dirty_ledger["passed"] is False
    assert any(c["metricKey"] == "formal_valid_n" and c["carrierId"] == "abstract" for c in dirty_ledger["conflicts"])


# ==============================================================================
# Suite 3: Psychometric, Model-Fit & Primary Polarity Contradiction Matrix
# ==============================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_metric", "expected_carrier", "expected_code"),
    [
        (
            "slide_exaggerates_adjusted_r2_068_vs_0506",
            lambda p: p["slides"][1].update({"body": "多元线性回归调整 R² = 0.680，二元复购判别 AUC = 0.812。"}),
            "adjusted_r2",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_drifts_adjusted_r2_0612_vs_0506",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624，多元回归调整 R² = 0.612。"}),
            "adjusted_r2",
            "abstract",
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "brief_exaggerates_adjusted_r2_0740_vs_0506",
            lambda p: p["executiveBrief"].update({"motherInsight": "准点履约呈显著正向净关联（调整 R² = 0.740）。"}),
            "adjusted_r2",
            "executive_brief",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_overall_alpha_0955_vs_0912",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624，正式综合量表 Cronbach's α = 0.955。"}),
            "cronbach_alpha",
            "abstract",
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "slide_overall_alpha_0970_vs_0912",
            lambda p: p["slides"][0].update({"body": "正式有效样本 n = 624；综合量表 α = 0.970，KMO = 0.892。"}),
            "cronbach_alpha",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "brief_unmatched_alpha_0780",
            lambda p: p["executiveBrief"]["keyFindings"][0].update({"evidence": "量表信度 Cronbach's α = 0.780。"}),
            "cronbach_alpha",
            "executive_brief",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_kmo_0942_vs_0892",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624，KMO = 0.942。"}),
            "kmo_measure",
            "abstract",
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "slide_kmo_0795_vs_0892",
            lambda p: p["slides"][0].update({"body": "正式有效样本 n = 624；综合量表 α = 0.912，KMO = 0.795。"}),
            "kmo_measure",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_roc_auc_0935_vs_0812",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624，二元响应模型 AUC = 0.935。"}),
            "roc_auc",
            "abstract",
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "slide_roc_auc_0910_vs_0812",
            lambda p: p["slides"][1].update({"body": "多元线性回归调整 R² = 0.506，二元复购判别 AUC = 0.910。"}),
            "roc_auc",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_cluster_k_4_vs_3",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624，六维 K-means 聚类优选 k = 4 类人群。"}),
            "cluster_count_k",
            "abstract",
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "slide_cluster_k_5_vs_3",
            lambda p: p["slides"][1].update({"body": "调整 R² = 0.506；K-means 聚类划分出 5 类典型人群。"}),
            "cluster_count_k",
            "roadshow_slides",
            "slide_or_brief_number_drift",
        ),
        (
            "brief_cluster_k_4_vs_3",
            lambda p: p["executiveBrief"].update({"motherInsight": "K-means 聚类识别出 k = 4 类重点客群。"}),
            "cluster_count_k",
            "executive_brief",
            "slide_or_brief_number_drift",
        ),
        (
            "abstract_polarity_reversal_negative_vs_positive",
            lambda p: p["report"][0].update({"body": "有效样本 n = 624；餐品营养与准点履约质量同总体满意度呈显著负向关联。"}),
            "primary_polarity",
            "abstract",
            "primary_polarity_reversal",
        ),
        (
            "slide_polarity_reversal_inhibition_vs_positive",
            lambda p: p["slides"][1].update({"title": "实证主结论：准点履约对总体满意度具有显著抑制作用"}),
            "primary_polarity",
            "roadshow_slides",
            "primary_polarity_reversal",
        ),
        (
            "brief_polarity_reversal_negative_vs_positive",
            lambda p: p["executiveBrief"].update({"motherInsight": "准点履约与餐品营养同总体满意度呈显著负相关。"}),
            "primary_polarity",
            "executive_brief",
            "primary_polarity_reversal",
        ),
    ],
)
def test_psychometric_fit_and_polarity_contradiction_matrix(
    case_id: str,
    mutator: Any,
    expected_metric: str,
    expected_carrier: str,
    expected_code: str,
) -> None:
    assert case_id
    payload = _make_clean_baseline_payload()
    mutator(payload)
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)

    assert ledger["passed"] is False
    matched = [
        c
        for c in ledger["conflicts"]
        if c["metricKey"] == expected_metric and c["carrierId"] == expected_carrier
    ]
    assert matched, f"Expected ({expected_metric}, {expected_carrier}) in {ledger['conflicts']}"
    assert matched[0]["code"] == expected_code

    audit = ccr.audit_cross_chapter_consistency_ledger(ledger)
    assert audit["passed"] is False
    assert expected_code in audit["errorCodes"]


@pytest.mark.parametrize(
    ("nuance_id", "slide_patch"),
    [
        ("two_decimal_rounding_r2_051_matches_0506", "多元回归调整 R² = 0.51，二元判别 AUC = 0.81。"),
        ("subscale_alpha_0846_coexists_with_overall_0912", "综合量表 α = 0.912，各维度子量表 Cronbach's α = 0.846。"),
        ("type1_error_alpha_005_ignored_by_reliability", "在双侧检验 α = 0.05 下主效应显著，综合量表 α = 0.912。"),
        ("mcfadden_pseudo_r2_0284_coexists_with_adj_r2_0506", "OLS 调整 R² = 0.506，Logistic 伪 R² = 0.284。"),
        ("sem_endogenous_r2_0618_coexists_with_adj_r2_0506", "OLS 调整 R² = 0.506，结构方程内生潜变量解释率 R² = 0.618。"),
        ("four_segment_roadmap_with_non_users_coexists_with_kmeans_k3", "K-means 聚类优选 k = 3 类体验群，联动未用潜在群形成四类细分人群治理闭环。"),
        ("pain_point_negative_slope_coexists_with_positive_core_driver", "排队等待痛点对满意度呈显著负向关联，准点履约质量呈显著正向净关联。"),
        ("latex_math_tokens_on_slide_match_body", "有效样本 $n=624$，$\\mathrm{KMO}=0.892$，调整 $R^2=0.506$，优选 $k=3$ 类。"),
    ],
)
def test_psychometric_and_model_fit_nuances_zero_false_positives(nuance_id: str, slide_patch: str) -> None:
    assert nuance_id
    payload = _make_clean_baseline_payload()
    payload["slides"][1]["body"] = slide_patch
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)

    assert ledger["passed"] is True, f"False positive on {nuance_id}: {ledger['conflicts']}"
    assert ledger["conflictCount"] == 0


# ==============================================================================
# Suite 4: Standalone Appendix, Idempotent Upsert, Blind-Safety & Auditor Matrix
# ==============================================================================


def test_upsert_cross_chapter_consistency_appendix_is_idempotent_and_self_isolated() -> None:
    base = _make_clean_baseline_payload()
    orig_count = len(base["report"])

    once = ccr.upsert_cross_chapter_consistency_appendix(base)
    assert len(once["report"]) == orig_count + 1
    assert once["report"][-1]["id"] == ccr.CONSISTENCY_APPENDIX_SECTION_ID
    assert once["report"][-1]["title"] == ccr.CONSISTENCY_APPENDIX_TITLE

    twice = ccr.upsert_cross_chapter_consistency_appendix(once)
    thrice = ccr.upsert_consistency_ledger_appendix(twice)
    assert len(twice["report"]) == orig_count + 1
    assert len(thrice["report"]) == orig_count + 1

    # Re-evaluating consistency on an already-upserted report must NOT self-contaminate
    re_ledger = ccr.build_cross_chapter_consistency_ledger(thrice)
    assert re_ledger["passed"] is True
    assert re_ledger["conflictCount"] == 0


def test_storyboard_slide_consistency_helper_clean_vs_drifted_slide() -> None:
    clean_payload = _make_clean_baseline_payload()
    clean_sb = ccr.audit_storyboard_slide_consistency(clean_payload)
    assert clean_sb["passed"] is True
    assert clean_sb["slideConflictCount"] == 0
    assert "零漂移" in clean_sb["badgeLabel"]

    drifted_slides = deepcopy(clean_payload["slides"])
    drifted_slides[0]["body"] = "正式有效样本 n = 735；综合量表 α = 0.912。"
    dirty_sb = ccr.audit_storyboard_slide_consistency(clean_payload, slides_override=drifted_slides)
    assert dirty_sb["passed"] is False
    assert dirty_sb["slideConflictCount"] >= 1
    assert dirty_sb["slideConflicts"][0]["carrierId"] == "roadshow_slides"


@pytest.mark.parametrize(
    ("raw_dirty", "expected_clean_substr", "forbidden_substr"),
    [
        ("浙江大学管理学院课题组老年助餐调查", "某高校", "浙江大学"),
        ("指导教师：林建国 教授", "匿名调研团队", "林建国"),
        ("学号：202331098876", "已匿名脱敏", "202331098876"),
        ("联系电话：13812345678", "已匿名脱敏联系方式", "13812345678"),
        ("联系邮箱：survey_team@fudan.edu.cn", "已匿名脱敏邮箱", "fudan.edu.cn"),
        (_glue("\u3010核心结论\u3011显著性 p = 0.000"), "p 值按原精度显示为 0.000", "p = 0.000"),
        (_glue("配色 #1F4E79 与 ", "Q", "/A 手卡"), "问辩", "#1F4E79"),
        (_glue("依托", "大", "模", "型", "与", "提", "示", "词", "构建", "沙", "盒"), "智能辅助工具", _glue("大", "模", "型")),
    ],
)
def test_purify_consistency_prose_redacts_blind_leaks_and_banned_tokens(
    raw_dirty: str,
    expected_clean_substr: str,
    forbidden_substr: str,
) -> None:
    cleaned = ccr.purify_consistency_prose(raw_dirty)
    assert expected_clean_substr in cleaned
    assert forbidden_substr not in cleaned


@pytest.mark.parametrize(
    "uuid_or_hash_token",
    [
        "project-id-a071-07490912a3bc",
        "trace-0571-88239104f9e1-node",
        "sha256-13912345678abcdef0123456789abcdef",
        "当代大学生与社区老年大学课程学习体验调查",
    ],
)
def test_blind_leak_detector_exempts_uuid_v4_hex_digests_and_safe_terms(uuid_or_hash_token: str) -> None:
    payload = _make_clean_baseline_payload()
    payload["title"] = f"课题标识 {uuid_or_hash_token}"
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)
    audit = ccr.audit_cross_chapter_consistency_ledger(ledger)
    assert audit["passed"] is True, f"False blind-leak hit on {uuid_or_hash_token!r}: {audit}"
    assert uuid_or_hash_token in ledger["reportTitle"]


@pytest.mark.parametrize(
    ("tamper_id", "tamper_fn", "expected_err_code"),
    [
        ("none_payload", lambda _l: None, "missing_ledger_schema_or_carriers"),
        ("wrong_schema", lambda l: {**l, "schema": "WrongSchema/v0"}, "missing_ledger_schema_or_carriers"),
        ("dropped_carrier", lambda l: {**l, "carrierSummaries": l["carrierSummaries"][:4]}, "missing_ledger_schema_or_carriers"),
        ("too_few_metric_rows", lambda l: {**l, "metricRows": l["metricRows"][:3]}, "missing_ledger_schema_or_carriers"),
        ("hierarchy_inverted", lambda l: {**l, "denominatorChain": {**l["denominatorChain"], "hierarchyValid": False}}, "sample_denominator_contradiction"),
        (
            "injected_psychometric_conflict",
            lambda l: {
                **l,
                "passed": False,
                "conflictCount": 1,
                "conflicts": [{"metricId": "kmo_measure", "conflictingCarrier": "abstract", "detail": "KMO 冲突"}],
            },
            "psychometric_or_fit_metric_contradiction",
        ),
        (
            "injected_slide_drift_conflict",
            lambda l: {
                **l,
                "passed": False,
                "conflictCount": 1,
                "conflicts": [{"metricId": "adjusted_r2", "conflictingCarrier": "roadshow_slides", "detail": "路演 R² 夸大"}],
            },
            "slide_or_brief_number_drift",
        ),
        (
            "injected_polarity_conflict",
            lambda l: {
                **l,
                "passed": False,
                "conflictCount": 1,
                "conflicts": [{"metricId": "primary_polarity", "conflictingCarrier": "abstract", "detail": "极性反转"}],
            },
            "primary_polarity_reversal",
        ),
        (
            "unredacted_school_in_markdown",
            lambda l: {**l, "markdown": l["markdown"] + "\n署名：复旦大学经济学院课题组\n"},
            "blind_or_formatting_hygiene_violation",
        ),
        (
            "forbidden_bracket_in_markdown",
            lambda l: {**l, "markdown": l["markdown"] + "\n" + _glue("\u3010违规括号\u3011")},
            "blind_or_formatting_hygiene_violation",
        ),
    ],
)
def test_audit_cross_chapter_consistency_ledger_catches_all_adversarial_mutations(
    tamper_id: str,
    tamper_fn: Any,
    expected_err_code: str,
) -> None:
    assert tamper_id
    clean_ledger = ccr.build_cross_chapter_consistency_ledger(_make_clean_baseline_payload())
    assert ccr.audit_cross_chapter_consistency_ledger(clean_ledger)["passed"] is True

    tampered = tamper_fn(deepcopy(clean_ledger))
    audit = ccr.audit_cross_chapter_consistency_ledger(tampered)
    assert audit["passed"] is False
    assert expected_err_code in audit["errorCodes"]


# ==============================================================================
# Suite 5: `submission_bundle_rules.py` Split & Optional 8th Piece Sealing
# ==============================================================================


def test_split_report_attaches_consistency_check_and_routes_appendix_to_volume2() -> None:
    with_app = ccr.upsert_cross_chapter_consistency_appendix(_make_clean_baseline_payload())
    split_res = sbr.split_report_main_and_appendix_sections(with_app)

    assert "consistencyCheck" in split_res
    assert split_res["consistencyCheck"]["schema"] == ccr.CROSS_CHAPTER_CONSISTENCY_SCHEMA
    assert split_res["consistencyCheck"]["passed"] is True

    main_ids = [s.get("id") for s in split_res["mainVolumeSections"]]
    app_ids = [s.get("id") for s in split_res["appendixVolumeSections"]]
    assert ccr.CONSISTENCY_APPENDIX_SECTION_ID not in main_ids
    assert ccr.CONSISTENCY_APPENDIX_SECTION_ID in app_ids


def test_submission_manifest_preserves_default_4_piece_and_seals_optional_8_piece() -> None:
    assert len(sbr.BUNDLE_AUDIT_RULE_CODES) == 7
    clean_report = _make_clean_baseline_payload()

    default_manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=46,
        report_payload=clean_report,
    )
    assert len(default_manifest["files"]) == 4
    assert default_manifest["consistencyCheck"]["passed"] is True
    assert sbr.audit_dual_volume_submission_manifest(default_manifest)["passed"] is True

    eight_piece_manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=46,
        include_defense_rehearsal=True,
        include_compliance_ledger=True,
        include_executive_policy_brief=True,
        include_consistency_ledger=True,
        report_payload=clean_report,
    )
    assert len(eight_piece_manifest["files"]) == 8
    cons_entry = next(f for f in eight_piece_manifest["files"] if f["slotId"] == "consistency_ledger_md")
    assert cons_entry["fileName"] == ccr.CONSISTENCY_LEDGER_FILENAME
    assert cons_entry["bytes"] > 200
    assert len(cons_entry["sha256"]) == 64
    expected_sha = hashlib.sha256(eight_piece_manifest["consistencyLedger"]["markdown"].encode("utf-8")).hexdigest()
    assert cons_entry["sha256"] == expected_sha

    audit_8 = sbr.audit_dual_volume_submission_manifest(eight_piece_manifest)
    assert audit_8["passed"] is True
    assert audit_8["errorCount"] == 0
    assert audit_8["consistencyCheck"]["passed"] is True


@pytest.mark.parametrize(
    ("bundle_tamper_id", "mutator", "expected_bundle_err"),
    [
        (
            "corrupt_08_ledger_sha256",
            lambda m: next(f for f in m["files"] if f["slotId"] == "consistency_ledger_md").update({"sha256": "bad-sha"}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "zero_bytes_08_ledger",
            lambda m: next(f for f in m["files"] if f["slotId"] == "consistency_ledger_md").update({"bytes": 0}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "conflicted_consistency_ledger_blocks_bundle",
            lambda m: m["consistencyLedger"].update(
                {
                    "passed": False,
                    "conflictCount": 1,
                    "conflicts": [{"metricId": "formal_valid_n", "conflictingCarrier": "abstract", "detail": "样本量冲突"}],
                }
            ),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "blind_leak_in_consistency_ledger_blocks_bundle",
            lambda m: m["consistencyLedger"].update({"markdown": m["consistencyLedger"]["markdown"] + "\n厦门大学团队\n"}),
            "blind_review_anonymity_violation",
        ),
    ],
)
def test_submission_manifest_audit_rejects_tampered_or_conflicted_consistency_ledger(
    bundle_tamper_id: str,
    mutator: Any,
    expected_bundle_err: str,
) -> None:
    assert bundle_tamper_id
    clean_report = _make_clean_baseline_payload()
    manifest = sbr.build_dual_volume_submission_manifest(
        title=clean_report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=44,
        include_consistency_ledger=True,
        report_payload=clean_report,
    )
    mutator(manifest)
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is False
    assert expected_bundle_err in audit["errorCodes"]


# ==============================================================================
# Suite 6: Live Node Cross-Stack Parity (`cross-chapter-consistency-ledger.ts`
#          + `competition-submission-bundle.ts` + All 4 Flagship Studies)
# ==============================================================================


@lru_cache(maxsize=1)
def _load_wave43_ts_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node.js runtime is required for Wave 43 cross-stack parity verification"
    node_script = """
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import { extractFormalSampleSize } from './lib/executive-policy-brief.ts';
import {
  CROSS_CHAPTER_CONSISTENCY_SCHEMA,
  CONSISTENCY_LEDGER_EDITION,
  CONSISTENCY_LEDGER_FILENAME,
  CONSISTENCY_APPENDIX_SECTION_ID,
  CONSISTENCY_APPENDIX_TITLE,
  CONSISTENCY_CARRIER_IDS,
  CONSISTENCY_METRIC_IDS,
  buildCrossChapterConsistencyLedger,
  auditStoryboardSlideConsistency,
  upsertCrossChapterConsistencyAppendix,
} from './lib/cross-chapter-consistency-ledger.ts';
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
  const formalN = extractFormalSampleSize(reportInput);
  const tsLedger = buildCrossChapterConsistencyLedger(reportInput, pack.design);
  const tsStoryboard = auditStoryboardSlideConsistency(reportInput, undefined, pack.design);
  const withAppendix = upsertCrossChapterConsistencyAppendix(reportInput, pack.design);
  const split = splitReportMainAndAppendixVolumes(withAppendix, pack.design);
  flagship[key] = {
    report: reportInput,
    design: pack.design,
    datasetValidN: formalN,
    tsLedger,
    tsStoryboardPassed: tsStoryboard.passed,
    tsSplitConsistencyPassed: split.consistencyCheck.passed,
    tsAppendixRoutedToVol2: split.appendixVolume.report.some(s => s.id === CONSISTENCY_APPENDIX_SECTION_ID)
      && !split.mainVolume.report.some(s => s.id === CONSISTENCY_APPENDIX_SECTION_ID),
  };
}

// Build 6 dirty mutations on elderly_meal and evaluate in TS
const baseMeal = flagship.elderly_meal.report;
const baseDesign = flagship.elderly_meal.design;

function clone(x) { return structuredClone(x); }

const dirtyCases = {};
{
  const m = clone(baseMeal);
  m.report[0].body = '摘要：正式发放问卷 668 份，清洗后保留有效样本 n = 510 份。';
  dirtyCases.abstract_n_510 = buildCrossChapterConsistencyLedger(m, baseDesign);
}
{
  const m = clone(baseMeal);
  m.slides[0].body = '正式有效样本 n = 780 份，支撑核心结论。';
  dirtyCases.slide_n_780 = buildCrossChapterConsistencyLedger(m, baseDesign);
}
{
  const m = clone(baseMeal);
  m.slides[2].body = '多元线性回归调整 R² = 0.790，模型解释力极强。';
  dirtyCases.slide_r2_079 = buildCrossChapterConsistencyLedger(m, baseDesign);
}
{
  const m = clone(baseMeal);
  m.report[0].body = '摘要：保留有效样本 n = ' + flagship.elderly_meal.datasetValidN + '，综合量表 Cronbach\\'s α = 0.985。';
  dirtyCases.abstract_alpha_0985 = buildCrossChapterConsistencyLedger(m, baseDesign);
}
{
  const m = clone(baseMeal);
  m.slides[3].body = 'K-means 聚类优选 k = 6 类人群。';
  dirtyCases.slide_k_6 = buildCrossChapterConsistencyLedger(m, baseDesign);
}
{
  const m = clone(baseMeal);
  m.report[2].body += ' 核心服务触点对总体满意度呈显著正向关联。';
  m.slides[2].body = '核心服务触点对总体满意度呈显著负向抑制。';
  dirtyCases.slide_polarity_flip = buildCrossChapterConsistencyLedger(m, baseDesign);
}

console.log(JSON.stringify({
  constants: {
    schema: CROSS_CHAPTER_CONSISTENCY_SCHEMA,
    edition: CONSISTENCY_LEDGER_EDITION,
    filename: CONSISTENCY_LEDGER_FILENAME,
    appendixId: CONSISTENCY_APPENDIX_SECTION_ID,
    appendixTitle: CONSISTENCY_APPENDIX_TITLE,
    carrierIds: CONSISTENCY_CARRIER_IDS,
    metricIds: CONSISTENCY_METRIC_IDS,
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
    assert proc.returncode == 0, f"Wave 43 Node TS parity bridge failed:\n{proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_wave43_constants_and_bundle_files_exact_parity() -> None:
    snap = _load_wave43_ts_parity_snapshot()
    c = snap["constants"]
    assert c["schema"] == ccr.CROSS_CHAPTER_CONSISTENCY_SCHEMA
    assert c["edition"] == ccr.CONSISTENCY_LEDGER_EDITION
    assert c["filename"] == ccr.CONSISTENCY_LEDGER_FILENAME == sbr.CONSISTENCY_LEDGER_FILENAME
    assert c["appendixId"] == ccr.CONSISTENCY_APPENDIX_SECTION_ID == sbr.CONSISTENCY_APPENDIX_SECTION_ID
    assert c["appendixTitle"] == ccr.CONSISTENCY_APPENDIX_TITLE == sbr.CONSISTENCY_APPENDIX_TITLE
    assert tuple(c["carrierIds"]) == ccr.CONSISTENCY_CARRIER_IDS
    assert tuple(c["metricIds"]) == ccr.CONSISTENCY_METRIC_IDS
    assert c["bundleFiles"] == sbr.SUBMISSION_BUNDLE_FILES


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_zero_conflict_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_pass_5_carrier_consistency_in_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave43_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    ts_ledger = entry["tsLedger"]
    py_ledger = ccr.build_cross_chapter_consistency_ledger(entry["report"], entry["design"])

    assert ts_ledger["passed"] is True, f"TS false positive on {pack_key}: {ts_ledger['conflicts']}"
    assert py_ledger["passed"] is True, f"PY false positive on {pack_key}: {py_ledger['conflicts']}"
    assert ts_ledger["conflictCount"] == 0
    assert py_ledger["conflictCount"] == 0
    assert ts_ledger["checkedCarrierCount"] == py_ledger["checkedCarrierCount"] == 5
    assert ts_ledger["checkedMetricCount"] == py_ledger["checkedMetricCount"] == 10
    assert py_ledger["denominatorChain"]["formalValidN"] == entry["datasetValidN"]
    assert entry["tsStoryboardPassed"] is True
    assert entry["tsSplitConsistencyPassed"] is True
    assert entry["tsAppendixRoutedToVol2"] is True

    # TS-produced ledger must pass Python's deterministic auditor cleanly
    ts_audit = ccr.audit_cross_chapter_consistency_ledger(ts_ledger)
    py_audit = ccr.audit_cross_chapter_consistency_ledger(py_ledger)
    assert ts_audit["passed"] is True, f"TS ledger failed PY auditor on {pack_key}: {ts_audit}"
    assert py_audit["passed"] is True, f"PY ledger failed PY auditor on {pack_key}: {py_audit}"


@pytest.mark.parametrize(
    "metric_idx",
    list(range(10)),
    ids=[f"elderly_meal_metric_{i + 1:02d}_{ccr.CONSISTENCY_METRIC_KEYS[i]}" for i in range(10)],
)
def test_flagship_elderly_meal_all_10_metric_rows_align_between_ts_and_py(metric_idx: int) -> None:
    snap = _load_wave43_ts_parity_snapshot()
    entry = snap["flagship"]["elderly_meal"]
    ts_row = entry["tsLedger"]["metricRows"][metric_idx]
    py_ledger = ccr.build_cross_chapter_consistency_ledger(entry["report"], entry["design"])
    py_row = py_ledger["metricRows"][metric_idx]

    assert ts_row["id"] == py_row["id"] == ccr.CONSISTENCY_METRIC_KEYS[metric_idx]
    assert ts_row["passed"] is True
    assert py_row["passed"] is True


@pytest.mark.parametrize(
    ("dirty_key", "mutator", "expected_metric"),
    [
        (
            "abstract_n_510",
            lambda m, _n: m["report"][0].update({"body": "摘要：正式发放问卷 668 份，清洗后保留有效样本 n = 510 份。"}),
            "formal_valid_n",
        ),
        (
            "slide_n_780",
            lambda m, _n: m["slides"][0].update({"body": "正式有效样本 n = 780 份，支撑核心结论。"}),
            "formal_valid_n",
        ),
        (
            "slide_r2_079",
            lambda m, _n: m["slides"][2].update({"body": "多元线性回归调整 R² = 0.790，模型解释力极强。"}),
            "adjusted_r2",
        ),
        (
            "abstract_alpha_0985",
            lambda m, n: m["report"][0].update({"body": f"摘要：保留有效样本 n = {n}，综合量表 Cronbach's α = 0.985。"}),
            "cronbach_alpha",
        ),
        (
            "slide_k_6",
            lambda m, _n: m["slides"][3].update({"body": "K-means 聚类优选 k = 6 类人群。"}),
            "cluster_count_k",
        ),
        (
            "slide_polarity_flip",
            lambda m, _n: (
                m["report"][2].update({"body": m["report"][2]["body"] + " 核心服务触点对总体满意度呈显著正向关联。"}),
                m["slides"][2].update({"body": "核心服务触点对总体满意度呈显著负向抑制。"}),
            ),
            "primary_polarity",
        ),
    ],
)
def test_cross_stack_dirty_mutations_caught_by_both_ts_and_py(
    dirty_key: str,
    mutator: Any,
    expected_metric: str,
) -> None:
    snap = _load_wave43_ts_parity_snapshot()
    ts_dirty = snap["dirtyCases"][dirty_key]
    assert ts_dirty["passed"] is False, f"TS missed dirty mutation {dirty_key}"
    assert any(c["metricId"] == expected_metric for c in ts_dirty["conflicts"]), (
        f"TS conflicts on {dirty_key} missing {expected_metric}: {ts_dirty['conflicts']}"
    )

    py_meal = deepcopy(snap["flagship"]["elderly_meal"]["report"])
    mutator(py_meal, snap["flagship"]["elderly_meal"]["datasetValidN"])
    py_dirty = ccr.build_cross_chapter_consistency_ledger(py_meal, snap["flagship"]["elderly_meal"]["design"])
    assert py_dirty["passed"] is False, f"PY missed dirty mutation {dirty_key}"
    assert any(c["metricKey"] == expected_metric for c in py_dirty["conflicts"]), (
        f"PY conflicts on {dirty_key} missing {expected_metric}: {py_dirty['conflicts']}"
    )

    assert ccr.audit_cross_chapter_consistency_ledger(ts_dirty)["passed"] is False
    assert ccr.audit_cross_chapter_consistency_ledger(py_dirty)["passed"] is False


# ==============================================================================
# Suite 7: Per-Metric Booktabs Rendering, Flagship Bundle End-to-End & Hygiene
# ==============================================================================


@pytest.mark.parametrize(
    "metric_key",
    ccr.CONSISTENCY_METRIC_KEYS,
    ids=[f"booktabs_row_contract_{k}" for k in ccr.CONSISTENCY_METRIC_KEYS],
)
def test_each_of_10_metrics_populates_booktabs_markdown_and_appendix_row(metric_key: str) -> None:
    ledger = ccr.build_cross_chapter_consistency_ledger(_make_clean_baseline_payload())
    row = next((r for r in ledger["metricRows"] if r["metricKey"] == metric_key), None)
    assert row is not None
    assert row["consistent"] is True
    assert row["passed"] is True
    assert row["canonicalDisplay"] != "—"
    assert set(row["carrierValues"].keys()) == set(ccr.CONSISTENCY_CARRIER_IDS)
    assert row["metricLabel"] in ledger["booktabsMarkdown"]
    assert row["metricLabel"] in ledger["markdown"]
    assert row["metricLabel"] in ledger["appendixSection"]["body"]


@pytest.mark.parametrize(
    ("pack_key", "check_mode"),
    [
        (pk, mode)
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("manifest_8th_piece_seal", "volume2_appendix_routing", "storyboard_zero_drift")
    ],
    ids=[
        f"flagship_e2e_{pk}_{mode}"
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("manifest_8th_piece_seal", "volume2_appendix_routing", "storyboard_zero_drift")
    ],
)
def test_all_four_flagship_studies_bundle_seal_volume2_split_and_storyboard(
    pack_key: str,
    check_mode: str,
) -> None:
    snap = _load_wave43_ts_parity_snapshot()
    entry = snap["flagship"][pack_key]
    report = entry["report"]
    design = entry["design"]

    if check_mode == "manifest_8th_piece_seal":
        manifest = sbr.build_dual_volume_submission_manifest(
            title=report["title"],
            artifacts=_make_four_piece_artifacts(),
            main_volume_pages=48,
            include_consistency_ledger=True,
            report_payload=report,
        )
        audit = sbr.audit_dual_volume_submission_manifest(manifest)
        assert audit["passed"] is True, f"Flagship {pack_key} manifest audit failed: {audit}"
        assert any(f["slotId"] == "consistency_ledger_md" for f in manifest["files"])
    elif check_mode == "volume2_appendix_routing":
        upserted = ccr.upsert_cross_chapter_consistency_appendix(report, design)
        split = sbr.split_report_main_and_appendix_sections(upserted)
        assert split["consistencyCheck"]["passed"] is True
        assert any(s.get("id") == ccr.CONSISTENCY_APPENDIX_SECTION_ID for s in split["appendixVolumeSections"])
        assert not any(s.get("id") == ccr.CONSISTENCY_APPENDIX_SECTION_ID for s in split["mainVolumeSections"])
    else:
        sb = ccr.audit_storyboard_slide_consistency(report, questionnaire_payload=design)
        assert sb["passed"] is True
        assert sb["slideConflictCount"] == 0


@pytest.mark.parametrize(
    ("probe_label", "dirty_snippet"),
    [
        ("curly_braces_leak", "变量占位 {raw_var}"),
        ("hex_color_leak", _glue("主色 #", "2B579A")),
        ("zero_p_value_leak", _glue("检验显著 ", "p = 0.000")),
        ("qa_abbrev_leak", _glue("现场 ", "Q", "/A 问答")),
        ("en_prompt_leak", _glue("系统 ", "Pro", "mpt 设定")),
        ("cn_prompt_leak", _glue("输入", "提", "示", "词")),
        ("cn_llm_leak", _glue("调用", "大", "模", "型")),
        ("cn_operator_leak", _glue("执行统计", "算", "子")),
        ("cn_sandbox_leak", _glue("隔离", "沙", "盒", "运行")),
        ("cn_fallback_leak", _glue("触发异常", "兜", "底")),
    ],
)
def test_consistency_ledger_auditor_rejects_formatting_and_jargon_leaks(
    probe_label: str,
    dirty_snippet: str,
) -> None:
    assert probe_label
    ledger = ccr.build_cross_chapter_consistency_ledger(_make_clean_baseline_payload())
    ledger["appendixSection"]["body"] += f"\n补充说明：{dirty_snippet}\n"
    audit = ccr.audit_cross_chapter_consistency_ledger(ledger)
    assert audit["passed"] is False
    assert "blind_or_formatting_hygiene_violation" in audit["errorCodes"]


@pytest.mark.parametrize(
    ("ellipsis_case_id", "clipped_slide_text"),
    [
        ("unicode_ellipsis_valid_n_56", "四阶清洗后保留有效样本 n = 56…"),
        ("ascii_dots_valid_n_62", "四阶清洗后保留有效样本 n = 62..."),
        ("unicode_ellipsis_raw_n_66", "正式阶段累计发放问卷 66…"),
        ("unicode_ellipsis_adj_r2_050", "多元线性回归调整 R² = 0.50…"),
        ("ascii_dots_alpha_091", "正式综合量表 Cronbach's α = 0.91..."),
        ("unicode_ellipsis_kmo_089", "探索性因子分析适切性 KMO = 0.89…"),
    ],
)
def test_ellipsis_truncated_slide_snippets_do_not_trigger_false_positive_drift(
    ellipsis_case_id: str,
    clipped_slide_text: str,
) -> None:
    assert ellipsis_case_id
    payload = _make_clean_baseline_payload()
    payload["slides"].append(
        {
            "title": "第 3 页要点摘录",
            "body": clipped_slide_text,
            "notes": "",
        }
    )
    ledger = ccr.build_cross_chapter_consistency_ledger(payload)
    assert ledger["passed"] is True, f"Ellipsis-clipped fragment caused false positive: {ledger['conflicts']}"
    assert ledger["conflictCount"] == 0


