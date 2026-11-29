"""CI-BE-78: Permanent guard for GB/T 7714—2015 citation provenance, 1:1 closure, sequential order & 10-piece bundle (`CitationProvenanceLedger/v1`).

Covers:
1. Schema constants, pure-stdlib zero-cross-role AST hygiene, 9 GB/T 7714 reference types, and 10-piece bundle slots.
2. 1:1 Citation-Bibliography closure (`orphan_uncited_reference` & `dangling_missing_reference`).
3. Sequential-coding monotonicity (`non_monotonic_citation_order`) and pure `reorder_references_by_first_appearance`.
4. GB/T 7714—2015 bibliographic completeness across `J/M/D/C/R/N/S/EB/OL/other` (`gbt7714_incomplete_entry`).
5. Anti-fabrication & placeholder citation screening (`fabricated_placeholder_citation`).
6. Blind-review anonymity, academic typography/de-tech purity, and idempotent Volume 2 appendix upsert.
7. Full `01..10` 10-piece `CompetitionSubmissionManifest` sealing & SHA-256 tamper rejection.
8. Live Node `--experimental-strip-types` cross-stack parity with `apps/frontend/lib/citation-provenance-ledger.ts`,
   `apps/frontend/lib/competition-submission-bundle.ts`, and all 4 `rich-study.ts` flagship studies.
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
import sys
from typing import Any

import pytest

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = REPO_ROOT / "apps" / "backend"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"
BACKEND_SRC = BACKEND_DIR / "src"
if str(BACKEND_SRC) not in sys.path:
    sys.path.insert(0, str(BACKEND_SRC))

from multi_agent import citation_provenance_rules as cpr  # noqa: E402
from multi_agent import submission_bundle_rules as sbr  # noqa: E402

CPR_FILE = BACKEND_SRC / "multi_agent" / "citation_provenance_rules.py"
SBR_FILE = BACKEND_SRC / "multi_agent" / "submission_bundle_rules.py"
THIS_TEST_FILE = Path(__file__).resolve()

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


def _make_ref(
    ref_id: str,
    rtype: str = "J",
    *,
    authors: list[str] | None = None,
    title: str = "社区养老助餐服务满意度实证研究",
    source: str = "中国行政管理",
    publisher: str = "",
    place: str = "",
    year: str = "2024",
    volume: str = "40",
    issue: str = "5",
    pages: str = "62-71",
    edition: str = "",
    date: str = "",
    accessed: str = "",
    url: str = "",
    doi: str = "",
    number: str = "",
    text: str = "",
) -> dict[str, Any]:
    return {
        "id": ref_id,
        "type": rtype,
        "authors": ["陈明华", "林志远"] if authors is None else authors,
        "title": title,
        "source": source,
        "publisher": publisher,
        "place": place,
        "year": year,
        "volume": volume,
        "issue": issue,
        "pages": pages,
        "edition": edition,
        "date": date,
        "accessed": accessed,
        "url": url,
        "doi": doi,
        "number": number,
        "text": text,
    }


def _make_clean_cited_report() -> dict[str, Any]:
    refs = [
        _make_ref(
            "ref-std",
            "S",
            authors=["国家市场监督管理总局", "国家标准化管理委员会"],
            title="信息与文献 参考文献著录规则",
            source="",
            publisher="中国标准出版社",
            place="北京",
            year="2015",
            number="GB/T 7714—2015",
        ),
        _make_ref(
            "ref-tam",
            "J",
            authors=["DAVIS F D"],
            title="Perceived usefulness, perceived ease of use, and user acceptance of information technology",
            source="MIS Quarterly",
            year="1989",
            volume="13",
            issue="3",
            pages="319-340",
        ),
        _make_ref(
            "ref-notice",
            "EB/OL",
            authors=["中国商业统计学会"],
            title="全国大学生市场调查与分析大赛竞赛规程",
            source="",
            year="",
            date="2026-09-21",
            accessed="2026-10-15",
            url="http://www.china-cssc.org/show-304-2179-1.html",
        ),
        _make_ref(
            "ref-book",
            "M",
            authors=["风笑天"],
            title="社会研究方法",
            source="",
            place="北京",
            publisher="中国人民大学出版社",
            year="2022",
            edition="6版",
            pages="118-145",
        ),
    ]
    return {
        "title": "城市社区老年助餐服务质量与持续使用意愿实证报告",
        "references": refs,
        "report": [
            {
                "id": "s-abs",
                "title": "摘要",
                "body": "本研究围绕社区助餐履约体验与持续意愿开展分层抽样调查（有效样本 n = 560）。",
            },
            {
                "id": "s-intro",
                "title": "一、绪论与文献综述",
                "body": "竞赛规范明确要求调查报告遵循学术引文准则[[引:ref-notice]]，经典技术接受框架指出感知有用性显著关联采纳意愿[[引:ref-tam]]。",
            },
            {
                "id": "s-design",
                "title": "二、抽样方案与量表设计",
                "body": "多阶段抽样设计与李克特量表操作化严格参照社会调查方法学教程[[引:ref-book]]。",
                "blocks": [
                    {
                        "kind": "paragraph",
                        "text": "文后著录格式统一执行国家顺序编码制标准[[引:ref-std]]，并在后续章节复引方法依据[[引:ref-tam]]。",
                    }
                ],
            },
            {
                "id": "s-ref",
                "title": "参考文献",
                "body": "",
            },
        ],
    }


def _make_four_piece_artifacts() -> dict[str, bytes]:
    return {
        "main_report_docx": b"PK\x03\x04main-volume-17th-docx-payload",
        "appendix_volume_docx": b"PK\x03\x04appendix-volume-17th-docx-payload",
        "roadshow_deck_pptx": b"PK\x03\x04roadshow-10-slides-pptx-payload",
        "defense_checklist_md": "# 评委追问防守手卡\n- 四段式应答齐备\n".encode("utf-8"),
    }


# ==============================================================================
# Suite 1: Schema, Pure-Stdlib AST Hygiene & 10-Piece Bundle Contract (`18` cases)
# ==============================================================================


def test_citation_provenance_schema_and_constants_contract() -> None:
    assert cpr.CITATION_PROVENANCE_LEDGER_SCHEMA == "CitationProvenanceLedger/v1"
    assert cpr.CITATION_PROVENANCE_SCHEMA == "CitationProvenanceLedger/v1"
    assert cpr.CITATION_PROVENANCE_EDITION == "第十七届"
    assert cpr.CITATION_PROVENANCE_STANDARD == "GB/T 7714—2015"
    assert cpr.CITATION_PROVENANCE_LEDGER_FILENAME == "10_参考文献GB7714著录与引文溯源核验台账.md"
    assert cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID == "appendix-citation-provenance"
    assert cpr.CITATION_PROVENANCE_APPENDIX_TITLE == "附录 参考文献著录规范与引文溯源核验台账"
    assert len(cpr.CITATION_PROVENANCE_TABLE_HEADERS) == 6
    assert len(cpr.CITATION_PROVENANCE_ISSUE_CODES) == 6


def test_ast_zero_cross_role_and_pure_stdlib_hygiene_across_wave45_files() -> None:
    for path in (CPR_FILE, SBR_FILE, THIS_TEST_FILE):
        raw_bytes = path.read_bytes()
        assert not raw_bytes.startswith(b"\xef\xbb\xbf"), f"BOM forbidden in {path.name}"
        assert b"\r\n" not in raw_bytes, f"CRLF forbidden in {path.name}"
        src = raw_bytes.decode("utf-8")
        assert not re.search(r"[\u3010\u3011\u300c\u300d\u300e\u300f]", src), f"Forbidden brackets in {path.name}"
        assert not re.search(rf"c:\\us{'ers'}\\|/ho{'me'}/user", src, re.IGNORECASE), f"Host path leak in {path.name}"

    tree = ast.parse(CPR_FILE.read_text(encoding="utf-8"), filename=str(CPR_FILE))
    imported_roots: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported_roots.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported_roots.add(node.module.split(".")[0])
    assert imported_roots <= {"__future__", "copy", "math", "re", "typing"}, (
        f"Non-stdlib or cross-role import found in citation_provenance_rules.py: {imported_roots}"
    )


@pytest.mark.parametrize(
    ("ref_type", "expected_required"),
    [
        ("J", ("authors", "title", "source", "year")),
        ("M", ("authors", "title", "place", "publisher", "year")),
        ("D", ("authors", "title", "place", "publisher", "year")),
        ("C", ("authors", "title", "source", "publisher", "year")),
        ("R", ("title", "publisher", "year")),
        ("N", ("title", "source", "date")),
        ("S", ("title", "number")),
        ("EB/OL", ("title", "accessed", "url")),
        ("other", ("text",)),
    ],
)
def test_gbt7714_all_9_reference_types_and_required_fields_contract(
    ref_type: str,
    expected_required: tuple[str, ...],
) -> None:
    assert ref_type in cpr.GBT7714_REFERENCE_TYPES
    assert cpr.GBT7714_REQUIRED_FIELDS[ref_type] == expected_required


@pytest.mark.parametrize(
    ("bundle_key", "expected_prefix"),
    [
        ("mainVolumeDocx", "01_"),
        ("appendixVolumeDocx", "02_"),
        ("defenseRehearsalMd", "05_"),
        ("complianceLedgerMd", "06_"),
        ("consistencyLedgerMd", "08_"),
        ("pageBudgetPlannerMd", "09_"),
        ("citationProvenanceMd", "10_"),
    ],
)
def test_submission_bundle_10_piece_files_dictionary_contract(bundle_key: str, expected_prefix: str) -> None:
    assert bundle_key in sbr.SUBMISSION_BUNDLE_FILES
    assert sbr.SUBMISSION_BUNDLE_FILES[bundle_key].startswith(expected_prefix)
    assert sbr.SUBMISSION_BUNDLE_FILES["citationProvenanceMd"] == cpr.CITATION_PROVENANCE_LEDGER_FILENAME
    assert len(sbr.SUBMISSION_BUNDLE_FILES) == 11


# ==============================================================================
# Suite 2: 1:1 Citation-Bibliography Closure (`28` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("dirty_case_id", "mutator", "expected_code"),
    [
        (
            "single_orphan_uncited_entry",
            lambda r: r["references"].append(_make_ref("ref-orphan-1", title="未被正文引用的冗余凑数文献")),
            "orphan_uncited_reference",
        ),
        (
            "three_orphan_padding_entries",
            lambda r: r["references"].extend(
                [_make_ref(f"ref-pad-{i}", title=f"凑数文献第{i}篇") for i in range(1, 4)]
            ),
            "orphan_uncited_reference",
        ),
        (
            "all_references_uncited_zero_inline_marks",
            lambda r: [s.update({"body": "全篇正文未标注任何文献引用。", "blocks": []}) for s in r["report"]],
            "orphan_uncited_reference",
        ),
        (
            "dangling_token_in_intro_body",
            lambda r: r["report"][1].update({"body": r["report"][1]["body"] + "[[引:ref-deleted-99]]"}),
            "dangling_missing_reference",
        ),
        (
            "dangling_token_in_paragraph_block",
            lambda r: r["report"][2]["blocks"].append({"kind": "paragraph", "text": "补充引证[[引:ref-missing-blk]]。"}),
            "dangling_missing_reference",
        ),
        (
            "dangling_token_in_callout_block",
            lambda r: r["report"][2]["blocks"].append({"kind": "callout", "text": "提示框失效引证[[引:ref-ghost-callout]]。"}),
            "dangling_missing_reference",
        ),
        (
            "dangling_token_when_references_empty",
            lambda r: (r.update({"references": []}), r["report"][1].update({"body": "孤立悬空引用[[引:ref-none]]。"})),
            "dangling_missing_reference",
        ),
        (
            "simultaneous_orphan_check",
            lambda r: (
                r["references"].append(_make_ref("ref-extra-orphan")),
                r["report"][1].update({"body": r["report"][1]["body"] + "[[引:ref-bad-id]]"}),
            ),
            "orphan_uncited_reference",
        ),
        (
            "simultaneous_dangling_check",
            lambda r: (
                r["references"].append(_make_ref("ref-extra-orphan")),
                r["report"][1].update({"body": r["report"][1]["body"] + "[[引:ref-bad-id]]"}),
            ),
            "dangling_missing_reference",
        ),
        (
            "citation_only_inside_references_section_ignored_so_still_orphan",
            lambda r: (
                r["references"].append(_make_ref("ref-self-only")),
                r["report"][3].update({"body": "[[引:ref-self-only]]"}),
            ),
            "orphan_uncited_reference",
        ),
        (
            "raw_markdown_numeric_dangling_index_5",
            lambda r: (
                r.update({"references": []}),
                r["report"].clear(),
                r["report"].extend(
                    [
                        {"id": "s-1", "title": "一、绪论", "body": "既有研究指出服务可靠性关键[1]，且履约弹性影响留存[5]。"},
                        {
                            "id": "s-ref",
                            "title": "参考文献",
                            "body": "[1] 陈明华. 社区助餐服务研究[J]. 中国行政管理, 2024, 40(5): 62-71.",
                        },
                    ]
                ),
            ),
            "dangling_missing_reference",
        ),
        (
            "raw_markdown_numeric_orphan_entry_2",
            lambda r: (
                r.update({"references": []}),
                r["report"].clear(),
                r["report"].extend(
                    [
                        {"id": "s-1", "title": "一、绪论", "body": "既有研究指出服务可靠性关键[1]。"},
                        {
                            "id": "s-ref",
                            "title": "参考文献",
                            "body": (
                                "[1] 陈明华. 社区助餐服务研究[J]. 中国行政管理, 2024, 40(5): 62-71.\n"
                                "[2] 林志远. 老年助餐供给机制[J]. 社会保障评论, 2023, 7(2): 44-58."
                            ),
                        },
                    ]
                ),
            ),
            "orphan_uncited_reference",
        ),
        (
            "raw_markdown_citation_with_no_bibliography_at_all",
            lambda r: (
                r.update({"references": []}),
                r["report"].clear(),
                r["report"].append({"id": "s-1", "title": "一、绪论", "body": "前人研究已证实该规律[1]。"}),
            ),
            "dangling_missing_reference",
        ),
        (
            "multiple_dangling_across_two_chapters",
            lambda r: (
                r["report"][1].update({"body": r["report"][1]["body"] + "[[引:missing-a]]"}),
                r["report"][2].update({"body": r["report"][2]["body"] + "[[引:missing-b]]"}),
            ),
            "dangling_missing_reference",
        ),
    ],
)
def test_citation_closure_flags_orphans_and_dangling_markers(
    dirty_case_id: str,
    mutator: Any,
    expected_code: str,
) -> None:
    assert dirty_case_id
    payload = _make_clean_cited_report()
    mutator(payload)
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is False
    assert any(w["code"] == expected_code for w in ledger["warnings"]), (
        f"Expected {expected_code} on {dirty_case_id}, got {ledger['warnings']}"
    )
    audit = cpr.audit_citation_provenance_ledger(ledger)
    assert audit["passed"] is False
    assert expected_code in audit["errorCodes"]


@pytest.mark.parametrize(
    ("clean_case_id", "builder"),
    [
        ("standard_four_entry_report", _make_clean_cited_report),
        ("none_payload_graceful", lambda: None),
        ("empty_string_graceful", lambda: ""),
        ("unreferenced_early_draft_graceful", lambda: "第一章 调查背景：本课题聚焦县域即时零售履约体验。"),
        (
            "blank_skeleton_report",
            lambda: {"title": "空白框架", "references": [], "report": [{"id": "s-1", "title": "一、绪论", "body": ""}]},
        ),
        (
            "single_journal_1_to_1_closure",
            lambda: {
                "title": "单文献闭环",
                "references": [_make_ref("r1")],
                "report": [{"id": "s-1", "title": "一、绪论", "body": "实证支撑[[引:r1]]。"}],
            },
        ),
        (
            "cited_inside_callout_block_counts_as_valid",
            lambda: {
                "title": "提示块引证闭环",
                "references": [_make_ref("r-call")],
                "report": [
                    {
                        "id": "s-1",
                        "title": "一、绪论",
                        "body": "正文引述。",
                        "blocks": [{"kind": "callout", "text": "方法学要点[[引:r-call]]。"}],
                    }
                ],
            },
        ),
        (
            "cited_inside_citation_block_counts_as_valid",
            lambda: {
                "title": "引文块闭环",
                "references": [_make_ref("r-cite")],
                "report": [
                    {
                        "id": "s-1",
                        "title": "一、绪论",
                        "body": "正文引述。",
                        "blocks": [{"kind": "citation", "text": "规范来源[[引:r-cite]]。"}],
                    }
                ],
            },
        ),
        (
            "cited_inside_appendix_section_counts_as_valid",
            lambda: {
                "title": "附录方法引证闭环",
                "references": [_make_ref("r-app")],
                "report": [
                    {"id": "s-1", "title": "一、绪论", "body": "正文概述。"},
                    {"id": "app-1", "title": "附录一 抽样推导", "part": "appendix", "body": "公式依据[[引:r-app]]。"},
                ],
            },
        ),
        (
            "repeated_citations_across_chapters_accumulate_frequency",
            lambda: {
                "title": "多章高频复引",
                "references": [_make_ref("r-core")],
                "report": [
                    {"id": "s-1", "title": "一、绪论", "body": "首引[[引:r-core]]。"},
                    {"id": "s-2", "title": "二、方法", "body": "二引[[引:r-core]]与三引[[引:r-core]]。"},
                ],
            },
        ),
        (
            "raw_markdown_range_1_to_3_and_comma_citations_valid",
            lambda: (
                "# 社区助餐调查\n"
                "## 一、绪论\n既有文献系统探讨了老年助餐模式[1-3]。\n"
                "## 二、方法\n抽样设计结合了经典问卷规范[1,4]。\n"
                "## 参考文献\n"
                "[1] 陈明华. 社区养老助餐研究[J]. 中国行政管理, 2024, 40(5): 62-71.\n"
                "[2] 林志远. 城市助餐补贴评估[J]. 社会保障评论, 2023, 7(2): 44-58.\n"
                "[3] 风笑天. 社会研究方法[M]. 北京: 中国人民大学出版社, 2022: 118-145.\n"
                "[4] 周晓虹. 文化反哺与代际协同[J]. 社会学研究, 2000(2): 51-66."
            ),
        ),
        (
            "pre_split_dual_volume_payload_valid",
            lambda: {
                "title": "双卷拆分输入",
                "references": [_make_ref("r-main"), _make_ref("r-app2")],
                "mainVolumeSections": [{"id": "s-1", "title": "一、正文", "body": "主卷引用[[引:r-main]]。"}],
                "appendixVolumeSections": [{"id": "app-1", "title": "附录一", "body": "附卷引用[[引:r-app2]]。"}],
            },
        ),
        (
            "adjacent_merged_structured_citations_valid",
            lambda: {
                "title": "相邻合并引用",
                "references": [_make_ref("r1"), _make_ref("r2"), _make_ref("r3")],
                "report": [{"id": "s-1", "title": "一、绪论", "body": "多项研究一致表明[[引:r1]][[引:r2]][[引:r3]]。"}],
            },
        ),
        (
            "existing_citation_provenance_appendix_ignored_during_rescan",
            lambda: cpr.upsert_citation_provenance_appendix(_make_clean_cited_report()),
        ),
    ],
)
def test_citation_closure_valid_and_exempt_inputs_pass_100pct(
    clean_case_id: str,
    builder: Any,
) -> None:
    assert clean_case_id
    ledger = cpr.build_citation_provenance_ledger(builder())
    assert ledger["passed"] is True, f"Unexpected failure on {clean_case_id}: {ledger['warnings']}"
    assert ledger["orphanCount"] == 0
    assert ledger["danglingCount"] == 0
    assert ledger["coveragePct"] == 100.0
    assert cpr.audit_citation_provenance_ledger(ledger)["passed"] is True


# ==============================================================================
# Suite 3: Sequential-Coding Monotonicity & Pure Reordering (`26` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("order_err_id", "prose_ch1", "prose_ch2"),
    [
        ("cite_3_before_1", "首章先引文献[3]后引文献[1]。", "次章补引文献[2]。"),
        ("cite_2_before_1", "首章先引文献[2]。", "次章才首次出现文献[1]与[3]。"),
        ("start_at_2_skipping_1", "首章直接从[2]开始编号。", "次章继续引[3]而无[1]。"),
        ("range_3_to_4_before_1_to_2", "综述先标引[3-4]。", "方法章再回头首次标引[1-2]。"),
        ("comma_group_4_1_inverted", "导论标引[4]阐述背景。", "设计章首次标引[1,2,3]。"),
        ("jump_5_then_back_to_2", "首段标引[1]与[5]。", "次段首次标引[2][3][4]。"),
        ("late_chapter_introduces_1", "首章标引[2,3]。", "末章首次标引[1,4]。"),
        ("inverted_descending_3_2_1", "背景[3]，综述[2]。", "方法[1]。"),
        ("first_seen_4_before_3", "前文已引[1,2,4]。", "后文才首引[3]。"),
        ("first_seen_6_before_5", "前文已引[1-4]及[6]。", "后文才首引[5]。"),
        ("start_at_3_only", "全文仅引[3]与[4]。", "无[1][2]首引。"),
        ("inverted_pair_in_same_sentence", "学者指出[2]优于传统方案，另有文献[1]佐证。", "后续标引[3]。"),
    ],
)
def test_non_monotonic_numeric_citation_order_flagged_accurately(
    order_err_id: str,
    prose_ch1: str,
    prose_ch2: str,
) -> None:
    assert order_err_id
    bib_lines = "\n".join(
        f"[{i}] 陈明华. 社区服务专题研究第{i}篇[J]. 中国行政管理, 2024, 40({i}): {10 * i}-{10 * i + 6}."
        for i in range(1, 7)
    )
    payload = {
        "title": "顺序编码乱序检测测试",
        "report": [
            {"id": "s-1", "title": "一、绪论", "body": f"{prose_ch1} 补充覆盖其余文献[1,2,3,4,5,6]。" if "仅引" not in prose_ch1 else prose_ch1},
            {"id": "s-2", "title": "二、方法", "body": prose_ch2},
            {"id": "s-ref", "title": "参考文献", "body": bib_lines},
        ],
    }
    # Construct exact minimal bibliography matching cited numbers so we isolate order violation
    cited_nums = sorted(set(cpr._parse_numeric_bracket_tokens(f"{prose_ch1} {prose_ch2}", 20)))
    max_n = max(cited_nums) if cited_nums else 4
    payload["report"][0]["body"] = prose_ch1
    payload["report"][2]["body"] = "\n".join(
        f"[{i}] 陈明华. 社区服务专题研究第{i}篇[J]. 中国行政管理, 2024, 40({i}): {10 * i}-{10 * i + 6}."
        for i in range(1, max_n + 1)
    )
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["orderCompliant"] is False
    assert ledger["orderViolationCount"] >= 1
    assert any(w["code"] == "non_monotonic_citation_order" for w in ledger["warnings"])
    assert "non_monotonic_citation_order" in cpr.audit_citation_provenance_ledger(ledger)["errorCodes"]


def test_manual_references_section_conflicting_with_structured_first_citation_flagged() -> None:
    payload = _make_clean_cited_report()
    # First inline citation in `s-intro` is `ref-notice`, NOT `ref-book` ("社会研究方法")
    payload["report"][3]["body"] = (
        "[1] 风笑天. 社会研究方法[M]. 北京: 中国人民大学出版社, 2022.\n"
        "[2] DAVIS F D. Perceived usefulness[J]. MIS Quarterly, 1989."
    )
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["orderCompliant"] is False
    assert any(w["code"] == "non_monotonic_citation_order" for w in ledger["warnings"])


def test_structured_tokens_auto_numbered_even_when_stored_array_is_unaligned() -> None:
    payload = _make_clean_cited_report()
    # In `_make_clean_cited_report`, stored order is [ref-std, ref-tam, ref-notice, ref-book],
    # whereas first appearance order is [ref-notice, ref-tam, ref-book, ref-std].
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is True
    assert ledger["orderCompliant"] is True
    assert ledger["storedOrderAligned"] is False
    assert [r["id"] for r in ledger["entryRows"]] == ["ref-notice", "ref-tam", "ref-book", "ref-std"]


@pytest.mark.parametrize(
    ("valid_seq_id", "ch1_text", "ch2_text"),
    [
        ("strict_1_2_3_4", "首引[1]与[2]。", "续引[3]与[4]。"),
        ("reciting_earlier_1_after_2_3_allowed", "首引[1]，次引[2]，复引[1]。", "三引[3]，再复引[1,2]，四引[4]。"),
        ("contiguous_range_1_to_3_then_4", "综述集中引用[1-3]。", "方法章引用[2,4]。"),
        ("math_interval_0_1_and_iso_date_ignored", "权重约束于 $[0, 1]$ 区间[1]，公告发布于[2026-10-15]且见文献[2]。", "模型检验见[3,4]。"),
        ("gbt_tags_in_prose_not_mistaken_for_numbers", "按照国家标准[S]与期刊[J]规范[1,2]。", "结合实证专著[M]框架[3,4]。"),
        ("dense_recitation_across_sections", "背景[1,2]，问题[1,3]。", "对策复引[2,3]并引新文献[4]。"),
    ],
)
def test_valid_monotonic_sequences_and_math_brackets_pass_cleanly(
    valid_seq_id: str,
    ch1_text: str,
    ch2_text: str,
) -> None:
    assert valid_seq_id
    bib = "\n".join(
        f"[{i}] 陈明华. 社区服务实证研究第{i}篇[J]. 中国行政管理, 2024, 40({i}): {12 * i}-{12 * i + 5}."
        for i in range(1, 5)
    )
    payload = {
        "title": "顺序编码合规测试",
        "report": [
            {"id": "s-1", "title": "一、绪论", "body": ch1_text},
            {"id": "s-2", "title": "二、实证", "body": ch2_text},
            {"id": "s-ref", "title": "参考文献", "body": bib},
        ],
    }
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is True, f"Failed on {valid_seq_id}: {ledger['warnings']}"
    assert ledger["orderCompliant"] is True


@pytest.mark.parametrize("mode", ["structured_refs", "structured_with_orphan_tail", "raw_markdown_renumber", "idempotent_double_call", "non_dict_empty", "camel_case_alias"])
def test_reorder_references_by_first_appearance_pure_and_idempotent(mode: str) -> None:
    if mode == "non_dict_empty":
        assert cpr.reorder_references_by_first_appearance(None) == {}  # type: ignore[arg-type]
        return

    if mode == "raw_markdown_renumber":
        dirty_raw = {
            "title": "手写标号重排测试",
            "report": [
                {"id": "s-1", "title": "一、绪论", "body": "首引文献[3]，次引文献[1]。"},
                {"id": "s-2", "title": "二、方法", "body": "三引文献[2]，复引[3]。"},
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "[1] 林志远. 文献甲[J]. 社会学研究, 2021(2): 10-20.\n"
                        "[2] 周晓虹. 文献乙[J]. 管理世界, 2022(4): 30-42.\n"
                        "[3] 陈明华. 文献丙[J]. 中国行政管理, 2024(5): 50-61."
                    ),
                },
            ],
        }
        assert cpr.build_citation_provenance_ledger(dirty_raw)["orderCompliant"] is False
        fixed = cpr.reorder_references_by_first_appearance(dirty_raw)
        # Original untouched
        assert "[3]" in dirty_raw["report"][0]["body"] and dirty_raw["report"][0]["body"].startswith("首引文献[3]")
        fixed_ledger = cpr.build_citation_provenance_ledger(fixed)
        assert fixed_ledger["passed"] is True
        assert fixed_ledger["orderCompliant"] is True
        assert fixed["report"][2]["body"].splitlines()[0].startswith("[1] 陈明华")
        return

    orig = _make_clean_cited_report()
    orig_snapshot = deepcopy(orig)
    if mode == "structured_with_orphan_tail":
        orig["references"].insert(0, _make_ref("ref-uncited-tail", title="暂未引用的备选文献"))

    fn = cpr.reorderReferencesByFirstAppearance if mode == "camel_case_alias" else cpr.reorder_references_by_first_appearance
    reordered = fn(orig)
    if mode == "idempotent_double_call":
        reordered = fn(reordered)

    # Zero mutation of original input
    if mode != "structured_with_orphan_tail":
        assert orig == orig_snapshot
        ledger_after = cpr.build_citation_provenance_ledger(reordered)
        assert ledger_after["passed"] is True
        assert ledger_after["storedOrderAligned"] is True
        assert [e["id"] for e in reordered["references"]] == ["ref-notice", "ref-tam", "ref-book", "ref-std"]
    else:
        assert [e["id"] for e in reordered["references"]] == [
            "ref-notice",
            "ref-tam",
            "ref-book",
            "ref-std",
            "ref-uncited-tail",
        ]


# ==============================================================================
# Suite 4: GB/T 7714—2015 Bibliographic Completeness & Formatting (`30` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("inc_case_id", "bad_entry"),
    [
        ("journal_missing_authors", _make_ref("b1", "J", authors=[])),
        ("journal_missing_title", _make_ref("b2", "J", title="")),
        ("journal_missing_source", _make_ref("b3", "J", source="")),
        ("journal_missing_year", _make_ref("b4", "J", year="")),
        ("monograph_missing_place", _make_ref("b5", "M", place="", publisher="商务印书馆", year="2021")),
        ("monograph_missing_publisher", _make_ref("b6", "M", place="北京", publisher="", year="2021")),
        ("dissertation_missing_publisher", _make_ref("b7", "D", place="上海", publisher="", year="2023")),
        ("proceedings_missing_source", _make_ref("b8", "C", source="", publisher="科学出版社", year="2022")),
        ("report_missing_publisher", _make_ref("b9", "R", publisher="", year="2024")),
        ("newspaper_missing_date", _make_ref("b10", "N", source="人民日报", date="")),
        ("standard_missing_number", _make_ref("b11", "S", number="")),
        ("ebol_missing_accessed", _make_ref("b12", "EB/OL", accessed="", url="https://www.stats.gov.cn/tjsj/")),
        ("ebol_missing_url", _make_ref("b13", "EB/OL", accessed="2026-10-12", url="")),
        ("ebol_non_http_url", _make_ref("b14", "EB/OL", accessed="2026-10-12", url="ftp://files.stats.gov.cn/a.pdf")),
        ("ebol_slash_date_format", _make_ref("b15", "EB/OL", date="2026/09/21", accessed="2026-10-12", url="https://www.stats.gov.cn/a")),
        ("other_missing_type_identifier_tag", _make_ref("b16", "other", text="陈明华. 社区助餐调查报告. 北京: 社会科学文献出版社, 2024.")),
        ("other_missing_4digit_year", _make_ref("b17", "other", text="陈明华. 社区助餐调查研究[J]. 中国行政管理.")),
        ("unsupported_reference_type_code", _make_ref("b18", "BLOG", title="非标类型条目")),
    ],
)
def test_gbt7714_incomplete_or_malformed_entries_flagged(
    inc_case_id: str,
    bad_entry: dict[str, Any],
) -> None:
    assert inc_case_id
    payload = {
        "title": "著录要素完备度测试",
        "references": [bad_entry],
        "report": [{"id": "s-1", "title": "一、绪论", "body": f"正文实引[[引:{bad_entry['id']}]]。"}],
    }
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is False
    assert ledger["incompleteCount"] == 1
    assert ledger["gbtCompletenessPct"] == 0.0
    assert any(w["code"] == "gbt7714_incomplete_entry" for w in ledger["warnings"])
    assert "gbt7714_incomplete_entry" in cpr.audit_citation_provenance_ledger(ledger)["errorCodes"]


@pytest.mark.parametrize(
    ("fmt_case_id", "good_entry", "expected_substr"),
    [
        (
            "journal_cn_more_than_3_authors_deng",
            _make_ref("g1", "J", authors=["张伟", "陈明华", "林志远", "黄文博"], doi="10.19735/j.issn.1006-0863"),
            "张伟, 陈明华, 林志远, 等.",
        ),
        (
            "journal_en_more_than_3_authors_et_al",
            _make_ref(
                "g2",
                "J",
                authors=["VENKATESH V", "MORRIS M G", "DAVIS G B", "DAVIS F D"],
                title="User acceptance of information technology",
                source="MIS Quarterly",
                year="2003",
            ),
            "VENKATESH V, MORRIS M G, DAVIS G B, et al.",
        ),
        (
            "journal_with_doi_suffix",
            _make_ref("g3", "J", doi="10.2307/249008"),
            "DOI: 10.2307/249008.",
        ),
        (
            "monograph_university_press_no_false_blind_leak",
            _make_ref("g4", "M", authors=["柯惠新"], title="调查研究中的统计分析法", place="北京", publisher="北京大学出版社", year="2019", edition="3版", pages="88-102"),
            "[M]. 3版. 北京: 北京大学出版社, 2019: 88-102.",
        ),
        (
            "dissertation_university_issuer_no_false_blind_leak",
            _make_ref("g5", "D", authors=["林晓敏"], title="城市社区养老助餐可持续运营机制研究", place="北京", publisher="清华大学", year="2023"),
            "[D]. 北京: 清华大学, 2023.",
        ),
        (
            "conference_proceedings_double_slash",
            _make_ref("g6", "C", authors=["陈明华"], title="智慧助餐调度算法评估", source="中国运筹学会学术年会论文集", place="上海", publisher="科学出版社", year="2024", pages="15-22"),
            "[C]//中国运筹学会学术年会论文集.",
        ),
        (
            "research_report_with_serial_number",
            _make_ref("g7", "R", authors=["国家统计局"], title="国民经济和社会发展统计公报", number="国统字2025-01", place="北京", publisher="国家统计局", year="2025"),
            ": 国统字2025-01[R].",
        ),
        (
            "newspaper_article_date_and_page",
            _make_ref("g8", "N", authors=["李华"], title="健全社区老年助餐服务网络", source="光明日报", date="2025-05-18", pages="03"),
            "[N]. 光明日报, 2025-05-18(03).",
        ),
        (
            "national_standard_gb7714",
            _make_ref("g9", "S", authors=["国家市场监督管理总局"], title="信息与文献 参考文献著录规则", number="GB/T 7714—2015", place="北京", publisher="中国标准出版社", year="2015"),
            ": GB/T 7714—2015[S].",
        ),
        (
            "electronic_resource_ebol_dates_and_url",
            _make_ref("g10", "EB/OL", authors=["民政部"], title="积极发展老年助餐服务行动方案", date="2024-10-20", accessed="2026-10-15", url="https://www.mca.gov.cn/n152/content.html"),
            "[EB/OL]. (2024-10-20)[2026-10-15]. https://www.mca.gov.cn/n152/content.html.",
        ),
        (
            "other_verbatim_complete_journal_line",
            _make_ref("g11", "other", text="周晓虹. 文化反哺：变迁社会中的亲子传承[J]. 社会学研究, 2000(2): 51-66."),
            "社会学研究, 2000(2): 51-66.",
        ),
        (
            "other_verbatim_complete_ebol_line",
            _make_ref("g12", "other", text="中国商业统计学会. 第十七届大赛通知[EB/OL]. [2026-10-15]. http://www.china-cssc.org/show.html."),
            "[EB/OL]. [2026-10-15].",
        ),
    ],
)
def test_gbt7714_all_complete_entry_types_format_and_pass_100pct(
    fmt_case_id: str,
    good_entry: dict[str, Any],
    expected_substr: str,
) -> None:
    assert fmt_case_id
    comp = cpr.inspect_gbt7714_entry_completeness(good_entry)
    assert comp["complete"] is True, f"Unexpected incomplete on {fmt_case_id}: {comp}"
    assert expected_substr in comp["formattedText"]

    payload = {
        "title": "标准著录全类型通过测试",
        "references": [good_entry],
        "report": [{"id": "s-1", "title": "一、绪论", "body": f"规范引证[[引:{good_entry['id']}]]。"}],
    }
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is True
    assert ledger["gbtCompletenessPct"] == 100.0


# ==============================================================================
# Suite 5: Anti-Fabrication & Placeholder Citation Screening (`24` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("ph_case_id", "in_prose", "dirty_entry_or_prose"),
    [
        ("anon_mou_xuezhe_in_entry", False, _make_ref("p1", authors=["某学者"], title="社区服务满意度分析")),
        ("anon_mou_zhuanjia_in_prose", True, "正如某专家（2023）在早期文献中指出的规律[[引:ref-tam]]。"),
        ("dummy_zhangsan_lisi_authors", False, _make_ref("p3", authors=["张三", "李四"], title="调查方法论研究")),
        ("dummy_wangwu_in_prose", True, "国内学者张三、王五（2022）曾对此开展问卷调查[[引:ref-tam]]。"),
        ("english_author_et_al_template", False, _make_ref("p5", authors=["Author et al."], title="Empirical Study")),
        ("english_author_a_template_in_prose", True, "According to Author A (2021), service reliability matters[[引:ref-tam]]."),
        ("placeholder_year_202X", False, _make_ref("p7", year="202X")),
        ("placeholder_year_20XX_in_prose", True, "近年实证结果（陈明华, 20XX）支持上述假设[[引:ref-tam]]。"),
        ("placeholder_year_19XX", False, _make_ref("p9", year="19XX")),
        ("placeholder_journal_of_xxx", False, _make_ref("p10", source="Journal of XXX")),
        ("placeholder_cn_xxx_qikan", False, _make_ref("p11", source="XXX期刊")),
        ("placeholder_mou_hexin_qikan", False, _make_ref("p12", source="某核心期刊")),
        ("placeholder_title_of_paper", False, _make_ref("p13", title="Title of the Paper")),
        ("placeholder_daibuchong_wenxian", False, _make_ref("p14", title="待补充文献")),
        ("fake_doi_10_0000", False, _make_ref("p15", doi="10.0000/fake.2024.001")),
        ("example_com_url_in_ebol", False, _make_ref("p16", "EB/OL", accessed="2026-10-10", url="https://example.com/fake-report.html")),
    ],
)
def test_fabricated_and_placeholder_citations_blocked_in_entries_and_prose(
    ph_case_id: str,
    in_prose: bool,
    dirty_entry_or_prose: Any,
) -> None:
    assert ph_case_id
    payload = _make_clean_cited_report()
    if in_prose:
        payload["report"][1]["body"] = payload["report"][1]["body"] + " " + str(dirty_entry_or_prose)
    else:
        entry = dirty_entry_or_prose
        payload["references"].append(entry)
        payload["report"][1]["body"] += f"[[引:{entry['id']}]]"

    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is False
    assert ledger["fabricatedPlaceholderCount"] >= 1
    assert any(w["code"] == "fabricated_placeholder_citation" for w in ledger["warnings"])
    assert "fabricated_placeholder_citation" in cpr.audit_citation_provenance_ledger(ledger)["errorCodes"]


@pytest.mark.parametrize(
    ("legit_id", "legit_entry"),
    [
        ("davis_1989_misq", _make_ref("l1", "J", authors=["DAVIS F D"], title="Perceived usefulness and ease of use", source="MIS Quarterly", year="1989", doi="10.2307/249008")),
        ("parasuraman_servqual", _make_ref("l2", "J", authors=["PARASURAMAN A", "ZEITHAML V A", "BERRY L L"], title="SERVQUAL multiple-item scale", source="Journal of Retailing", year="1988")),
        ("zhou_xiaohong_sociology", _make_ref("l3", "J", authors=["周晓虹"], title="文化反哺：变迁社会中的亲子传承", source="社会学研究", year="2000")),
        ("zhang_wei_real_scholar_not_zhangsan", _make_ref("l4", "J", authors=["张维迎", "李稻葵", "王一鸣"], title="数字经济与现代服务业治理", source="经济研究", year="2023")),
        ("gb7714_standard", _make_ref("l5", "S", authors=["国家市场监督管理总局"], title="信息与文献 参考文献著录规则", number="GB/T 7714—2015", year="2015")),
        ("cssc_official_notice", _make_ref("l6", "EB/OL", authors=["中国商业统计学会"], title="全国大学生市场调查与分析大赛通知", accessed="2026-10-15", url="http://www.china-cssc.org/show-304-2179-1.html")),
        ("podsakoff_cmb_2003", _make_ref("l7", "J", authors=["PODSAKOFF P M"], title="Common method biases in behavioral research", source="Journal of Applied Psychology", year="2003")),
        ("kano_1984_quality", _make_ref("l8", "J", authors=["KANO N", "SERAKU N"], title="Attractive quality and must-be quality", source="Journal of the Japanese Society for Quality Control", year="1984")),
    ],
)
def test_legitimate_academic_citations_produce_zero_false_positives(
    legit_id: str,
    legit_entry: dict[str, Any],
) -> None:
    assert legit_id
    assert cpr.detect_fabricated_citation_placeholders(cpr.format_gbt7714_reference_entry(legit_entry)) == []
    payload = {
        "title": "真实文献零误报核验",
        "references": [legit_entry],
        "report": [{"id": "s-1", "title": "一、综述", "body": f"实证理论依据[[引:{legit_entry['id']}]]。"}],
    }
    ledger = cpr.build_citation_provenance_ledger(payload)
    assert ledger["passed"] is True
    assert ledger["fabricatedPlaceholderCount"] == 0


# ==============================================================================
# Suite 6: Blind-Review Anonymity, De-Tech Purity & Appendix Upsert (`22` cases)
# ==============================================================================


@pytest.mark.parametrize(
    ("dirty_raw", "forbidden_check"),
    [
        ("\u3010参考文献核验\u3011台账", "\u3010"),
        ("\u300c顺序编码\u300d与\u300e引文溯源\u300f", "\u300c"),
        ("非数学花括号{冗余注释}清洗", "{"),
        ("色值泄漏 #2563EB 与 #FF5733 清理", "#2563EB"),
        ("显著性 p=0.000 自动规范化", "p=0.000"),
        ("答辩 Q" + "/A 缩写转写", "Q" + "/A"),
        ("通过 Pro" + "mpt 与提" + "示词检索文献", "提" + "示词"),
        ("借助大" + "模型与 Re" + "Act 算" + "子整理书目", "大" + "模型"),
        ("沙" + "盒环境与 BY" + "OK 接口及兜" + "底策略", "沙" + "盒"),
        ("浙江大学管理学院调研组（指导教师：王建国，学号：2023010889）", "浙江大学"),
        ("联系电话：13812345678，邮箱：team_lead@zju.edu.cn", "13812345678"),
        ("自定义敏感主体：星海街道智慧食堂运营中心", "星海街道智慧食堂运营中心"),
    ],
)
def test_purify_citation_provenance_prose_scrubs_all_forbidden_tokens_and_leaks(
    dirty_raw: str,
    forbidden_check: str,
) -> None:
    cleaned = cpr.purify_citation_provenance_prose(
        dirty_raw,
        custom_terms=("星海街道智慧食堂运营中心",),
        redact_univ=True,
    )
    assert forbidden_check not in cleaned
    assert not re.search(r"[\u3010\u3011\u300c\u300d\u300e\u300f]", cleaned)
    assert not re.search(r"#[0-9A-Fa-f]{3,8}\b", cleaned)
    assert not re.search(r"[pP]\s*=\s*0\.000\b", cleaned)


def test_unsanitized_blind_leak_in_report_metadata_rejected_by_auditor() -> None:
    payload = _make_clean_cited_report()
    payload["title"] = "复旦大学经济学院社区助餐调查（指导教师：刘志强）"
    ledger_unsanitized = cpr.build_citation_provenance_ledger(payload, sanitize_blind_leaks=False)
    assert ledger_unsanitized["passed"] is False
    audit = cpr.audit_citation_provenance_ledger(ledger_unsanitized)
    assert audit["passed"] is False
    assert "blind_or_formatting_hygiene_violation" in audit["errorCodes"]


def test_sanitized_default_mode_redacts_metadata_leak_cleanly() -> None:
    payload = _make_clean_cited_report()
    payload["title"] = "复旦大学经济学院社区助餐调查（指导教师：刘志强）"
    ledger = cpr.build_citation_provenance_ledger(payload, sanitize_blind_leaks=True)
    assert "复旦大学" not in ledger["reportTitle"]
    assert "刘志强" not in ledger["reportTitle"]
    assert "复旦大学" not in ledger["markdown"]
    assert ledger["passed"] is True


def test_upsert_citation_provenance_appendix_idempotent_and_non_mutating() -> None:
    base = _make_clean_cited_report()
    snap = deepcopy(base)

    once = cpr.upsert_citation_provenance_appendix(base)
    assert base == snap
    app_secs_1 = [s for s in once["report"] if s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID]
    assert len(app_secs_1) == 1
    assert app_secs_1[0]["title"] == cpr.CITATION_PROVENANCE_APPENDIX_TITLE
    assert app_secs_1[0]["part"] == "appendix"

    twice = cpr.upsertCitationProvenanceAppendix(once)
    thrice = cpr.upsert_citation_provenance_appendix(twice)
    assert twice == once
    assert thrice == once
    assert sum(1 for s in thrice["report"] if s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID) == 1


def test_upserted_appendix_routes_strictly_to_volume_2_in_bundle_split() -> None:
    upserted = cpr.upsert_citation_provenance_appendix(_make_clean_cited_report())
    split = sbr.split_report_main_and_appendix_sections(upserted)
    assert split["citationProvenanceCheck"]["passed"] is True
    assert any(s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID for s in split["appendixVolumeSections"])
    assert not any(s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID for s in split["mainVolumeSections"])


@pytest.mark.parametrize("col_header", list(cpr.CITATION_PROVENANCE_TABLE_HEADERS))
def test_booktabs_markdown_and_deliverable_10_contain_all_6_canonical_headers(col_header: str) -> None:
    ledger = cpr.build_citation_provenance_ledger(_make_clean_cited_report())
    assert col_header in ledger["booktabsMarkdown"]
    assert col_header in ledger["markdown"]
    assert col_header in ledger["appendixSection"]["body"]


# ==============================================================================
# Suite 7: Full `01..10` 10-Piece Flagship Bundle & SHA-256 Tamper Guard (`16` cases)
# ==============================================================================


def test_default_4_piece_manifest_preserves_backward_compatibility() -> None:
    manifest = sbr.build_dual_volume_submission_manifest(
        title="默认四件套兼容测试",
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=48,
    )
    assert len(manifest["files"]) == 4
    assert "citationProvenanceLedger" not in manifest
    assert sbr.audit_dual_volume_submission_manifest(manifest)["passed"] is True


def test_full_10_piece_submission_manifest_seals_01_through_10_cleanly() -> None:
    report = _make_clean_cited_report()
    manifest = sbr.build_dual_volume_submission_manifest(
        title=report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=52,
        include_defense_rehearsal=True,
        include_compliance_ledger=True,
        include_executive_policy_brief=True,
        include_consistency_ledger=True,
        include_page_budget_planner=True,
        include_citation_provenance_ledger=True,
        report_payload=report,
    )
    assert len(manifest["files"]) == 10
    prefixes = [f["fileName"][:3] for f in manifest["files"]]
    assert prefixes == ["01_", "02_", "03_", "04_", "05_", "06_", "07_", "08_", "09_", "10_"]

    tenth = manifest["files"][-1]
    assert tenth["slotId"] == "citation_provenance_md"
    assert tenth["fileName"] == "10_参考文献GB7714著录与引文溯源核验台账.md"
    assert tenth["bytes"] > 400
    assert len(tenth["sha256"]) == 64

    expected_sha = hashlib.sha256(manifest["citationProvenanceLedger"]["markdown"].encode("utf-8")).hexdigest()
    assert tenth["sha256"] == expected_sha

    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is True, f"Full 10-piece audit failed: {audit}"
    assert audit["citationProvenanceCheck"]["passed"] is True


@pytest.mark.parametrize(
    ("tamper_id", "tamper_fn", "expected_bundle_err"),
    [
        (
            "corrupt_10th_piece_sha256",
            lambda m: m["files"][-1].update({"sha256": "invalid-sha256"}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "zero_bytes_10th_piece",
            lambda m: m["files"][-1].update({"bytes": 0}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "wrong_extension_10th_piece",
            lambda m: m["files"][-1].update({"fileName": "10_参考文献GB7714著录与引文溯源核验台账.txt"}),
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "sealed_10th_piece_with_orphan_reference",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "orphanCount": 2}),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "sealed_10th_piece_with_dangling_citation",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "danglingCount": 1}),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "sealed_10th_piece_with_non_monotonic_order",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "orderCompliant": False, "orderViolationCount": 1}),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "sealed_10th_piece_with_gbt7714_incomplete_entry",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "incompleteCount": 1}),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "sealed_10th_piece_with_fabricated_placeholder",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "fabricatedPlaceholderCount": 1}),
            "appendix_not_split_into_independent_volume",
        ),
        (
            "sealed_10th_piece_with_blind_hygiene_leak",
            lambda m: m["citationProvenanceLedger"].update({"passed": False, "blindReviewClean": False}),
            "blind_review_anonymity_violation",
        ),
    ],
)
def test_10th_piece_manifest_tamper_and_provenance_failures_blocked(
    tamper_id: str,
    tamper_fn: Any,
    expected_bundle_err: str,
) -> None:
    assert tamper_id
    report = _make_clean_cited_report()
    manifest = sbr.build_dual_volume_submission_manifest(
        title=report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=52,
        include_citation_provenance_ledger=True,
        report_payload=report,
    )
    tamper_fn(manifest)
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is False
    assert expected_bundle_err in audit["errorCodes"]


@pytest.mark.parametrize("piece_count", [4, 5, 6, 7, 8, 9, 10])
def test_progressive_4_through_10_piece_manifests_all_pass_audit(piece_count: int) -> None:
    report = _make_clean_cited_report()
    # Add rich empirical chapters so 9th piece (PageBudgetPlanner/v1) also passes when enabled
    emp_filler = "社区老年助餐服务质量与持续意愿的多元回归与聚类分群实证结果表明履约准点率显著正向关联。" * 130
    report["report"].insert(
        3,
        {
            "id": "s-drivers",
            "title": "三、实证回归与聚类分群诊断",
            "body": emp_filler,
            "blocks": [{"kind": "table"}, {"kind": "chart"}],
        },
    )
    manifest = sbr.build_dual_volume_submission_manifest(
        title=report["title"],
        artifacts=_make_four_piece_artifacts(),
        main_volume_pages=48,
        include_defense_rehearsal=piece_count >= 5,
        include_compliance_ledger=piece_count >= 6,
        include_executive_policy_brief=piece_count >= 7,
        include_consistency_ledger=piece_count >= 8,
        include_page_budget_planner=piece_count >= 9,
        include_citation_provenance_ledger=piece_count >= 10,
        report_payload=report,
    )
    assert len(manifest["files"]) == piece_count
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is True, f"{piece_count}-piece audit failed: {audit}"


# ==============================================================================
# Suite 8: Live Node Cross-Stack Parity (`citation-provenance-ledger.ts` & `rich-study.ts`, `24` cases)
# ==============================================================================


@lru_cache(maxsize=1)
def _load_wave45_ts_citation_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin, "Node.js binary is required for Wave 45 cross-stack parity verification"
    node_script = """
import { buildRichDemoPack } from './lib/agent/rich-study.ts';
import * as cpl from './lib/citation-provenance-ledger.ts';
import {
  SUBMISSION_BUNDLE_FILES,
  splitReportMainAndAppendixVolumes,
} from './lib/competition-submission-bundle.ts';

const schema = cpl.CITATION_PROVENANCE_LEDGER_SCHEMA ?? cpl.CITATION_PROVENANCE_SCHEMA;
const filename = cpl.CITATION_PROVENANCE_LEDGER_FILENAME;
const appendixId = cpl.CITATION_PROVENANCE_APPENDIX_SECTION_ID;
const appendixTitle = cpl.CITATION_PROVENANCE_APPENDIX_TITLE;
const buildLedger = cpl.buildCitationProvenanceLedger;
const reorderFn = cpl.reorderReferencesByFirstAppearance;
const upsertFn = cpl.upsertCitationProvenanceAppendix;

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
  const tsLedger = buildLedger(reportInput);
  const reordered = reorderFn(reportInput);
  const tsReorderedLedger = buildLedger(reordered);
  const withApp = upsertFn(reportInput);
  const split = splitReportMainAndAppendixVolumes(withApp, pack.design);
  flagship[key] = {
    report: reportInput,
    design: pack.design,
    tsLedger,
    tsReorderedIds: (reordered.references ?? []).map(r => r.id),
    tsReorderedLedger,
    tsSplitCitationPassed: split.citationProvenanceCheck ? split.citationProvenanceCheck.passed : true,
    tsAppendixRoutedToVol2: split.appendixVolume.report.some(s => s.id === appendixId)
      && !split.mainVolume.report.some(s => s.id === appendixId),
  };
}

const baseMeal = flagship.elderly_meal.report;
const dirtyCases = {};
{
  const m = structuredClone(baseMeal);
  m.references.push({
    ...m.references[2],
    id: 'ref-orphan-extra',
    title: '未被正文引用的多余凑数文献',
  });
  dirtyCases.orphan_added = buildLedger(m);
}
{
  const m = structuredClone(baseMeal);
  m.report[1].body += '[[引:ref-nonexistent-999]]';
  dirtyCases.dangling_added = buildLedger(m);
}
{
  const m = structuredClone(baseMeal);
  m.references = [];
  m.report = [
    { id: 's-1', title: '一、绪论', body: '首章先引[3]再引[1]与[2]。', source: '' },
    {
      id: 's-ref',
      title: '参考文献',
      body: '[1] 陈明华. 助餐研究一[J]. 中国行政管理, 2024(1): 1-8.\\n[2] 林志远. 助餐研究二[J]. 社会学研究, 2023(2): 9-16.\\n[3] 周晓虹. 助餐研究三[J]. 管理世界, 2022(3): 17-25.',
      source: '',
    },
  ];
  dirtyCases.out_of_order_numeric = buildLedger(m);
}
{
  const m = structuredClone(baseMeal);
  m.references[2].source = '';
  dirtyCases.incomplete_j_missing_source = buildLedger(m);
}
{
  const m = structuredClone(baseMeal);
  m.references[2].authors = ['张三'];
  m.references[2].year = '202X';
  m.references[2].source = 'Journal of XXX';
  dirtyCases.fabricated_202x_journal_xxx = buildLedger(m);
}
{
  dirtyCases.reordered_flagship_clean = buildLedger(reorderFn(baseMeal));
}
{
  dirtyCases.upserted_appendix_clean = buildLedger(upsertFn(baseMeal));
}

process.stdout.write(JSON.stringify({
  constants: {
    schema,
    filename,
    appendixId,
    appendixTitle,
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
    assert proc.returncode == 0, f"Wave 45 Node TS citation parity bridge failed:\n{proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_wave45_constants_and_10_piece_bundle_files_exact_parity() -> None:
    snap = _load_wave45_ts_citation_parity_snapshot()
    c = snap["constants"]
    assert c["schema"] == cpr.CITATION_PROVENANCE_LEDGER_SCHEMA
    assert c["filename"] == cpr.CITATION_PROVENANCE_LEDGER_FILENAME == sbr.CITATION_PROVENANCE_LEDGER_FILENAME
    assert c["appendixId"] == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID == sbr.CITATION_PROVENANCE_APPENDIX_SECTION_ID
    assert c["appendixTitle"] == cpr.CITATION_PROVENANCE_APPENDIX_TITLE == sbr.CITATION_PROVENANCE_APPENDIX_TITLE
    assert c["bundleFiles"] == sbr.SUBMISSION_BUNDLE_FILES


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_citation_closure_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_flagship_studies_pass_100pct_gbt7714_closure_in_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave45_ts_citation_parity_snapshot()
    entry = snap["flagship"][pack_key]
    ts_ledger = entry["tsLedger"]
    py_ledger = cpr.build_citation_provenance_ledger(entry["report"], entry["design"])

    assert ts_ledger["passed"] is True, f"TS false positive on {pack_key}: {ts_ledger.get('warnings')}"
    assert py_ledger["passed"] is True, f"PY false positive on {pack_key}: {py_ledger['warnings']}"
    assert ts_ledger["referenceCount"] == py_ledger["referenceCount"] == 14
    assert ts_ledger["citedCount"] == py_ledger["citedCount"] == 14
    assert ts_ledger["coveragePct"] == py_ledger["coveragePct"] == 100.0
    assert len(ts_ledger["orphanReferences"]) == py_ledger["orphanCount"] == 0
    assert len(ts_ledger["danglingCitations"]) == py_ledger["danglingCount"] == 0
    assert ts_ledger["orderCompliant"] is True and py_ledger["orderCompliant"] is True
    assert ts_ledger["gbtCompletenessPct"] == py_ledger["gbtCompletenessPct"] == 100.0
    assert len(ts_ledger["fabricatedPlaceholders"]) == py_ledger["fabricatedPlaceholderCount"] == 0
    assert entry["tsSplitCitationPassed"] is True
    assert entry["tsAppendixRoutedToVol2"] is True


@pytest.mark.parametrize(
    ("pack_key", "e2e_mode"),
    [
        (pk, mode)
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("ten_piece_manifest_seal", "reorder_first_appearance_exact_parity", "volume2_appendix_split")
    ],
    ids=[
        f"flagship_w45_e2e_{pk}_{mode}"
        for pk, _ in FOUR_FLAGSHIP_TOPICS
        for mode in ("ten_piece_manifest_seal", "reorder_first_appearance_exact_parity", "volume2_appendix_split")
    ],
)
def test_all_four_flagship_studies_10_piece_seal_reorder_and_volume2_split(
    pack_key: str,
    e2e_mode: str,
) -> None:
    snap = _load_wave45_ts_citation_parity_snapshot()
    entry = snap["flagship"][pack_key]
    report = entry["report"]
    design = entry["design"]

    if e2e_mode == "ten_piece_manifest_seal":
        manifest = sbr.build_dual_volume_submission_manifest(
            title=report["title"],
            artifacts=_make_four_piece_artifacts(),
            main_volume_pages=53,
            include_defense_rehearsal=True,
            include_compliance_ledger=True,
            include_executive_policy_brief=True,
            include_consistency_ledger=True,
            include_page_budget_planner=True,
            include_citation_provenance_ledger=True,
            report_payload=report,
        )
        assert len(manifest["files"]) == 10
        audit = sbr.audit_dual_volume_submission_manifest(manifest)
        assert audit["passed"] is True, f"Flagship {pack_key} 10-piece audit failed: {audit}"
    elif e2e_mode == "reorder_first_appearance_exact_parity":
        py_reordered = cpr.reorder_references_by_first_appearance(report)
        py_reordered_ids = [r["id"] for r in py_reordered["references"]]
        assert py_reordered_ids == entry["tsReorderedIds"]
        py_reordered_ledger = cpr.build_citation_provenance_ledger(py_reordered, design)
        assert py_reordered_ledger["passed"] is True
        assert py_reordered_ledger["storedOrderAligned"] is True
    else:
        upserted = cpr.upsert_citation_provenance_appendix(report, design)
        split = sbr.split_report_main_and_appendix_sections(upserted)
        assert split["citationProvenanceCheck"]["passed"] is True
        assert any(s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID for s in split["appendixVolumeSections"])
        assert not any(s.get("id") == cpr.CITATION_PROVENANCE_APPENDIX_SECTION_ID for s in split["mainVolumeSections"])


@pytest.mark.parametrize(
    ("dirty_key", "expected_pass", "expected_py_code"),
    [
        ("orphan_added", False, "orphan_uncited_reference"),
        ("dangling_added", False, "dangling_missing_reference"),
        ("out_of_order_numeric", False, "non_monotonic_citation_order"),
        ("incomplete_j_missing_source", False, "gbt7714_incomplete_entry"),
        ("fabricated_202x_journal_xxx", False, "fabricated_placeholder_citation"),
        ("reordered_flagship_clean", True, ""),
        ("upserted_appendix_clean", True, ""),
    ],
)
def test_cross_stack_dirty_and_clean_citation_mutations_align_between_ts_and_py(
    dirty_key: str,
    expected_pass: bool,
    expected_py_code: str,
) -> None:
    snap = _load_wave45_ts_citation_parity_snapshot()
    ts_res = snap["dirtyCases"][dirty_key]
    assert ts_res["passed"] is expected_pass, f"TS unexpected passed={ts_res['passed']} on {dirty_key}: {ts_res.get('warnings')}"

    base_meal = deepcopy(snap["flagship"]["elderly_meal"]["report"])
    if dirty_key == "orphan_added":
        base_meal["references"].append({**base_meal["references"][2], "id": "ref-orphan-extra", "title": "未被正文引用的多余凑数文献"})
        py_input = base_meal
    elif dirty_key == "dangling_added":
        base_meal["report"][1]["body"] += "[[引:ref-nonexistent-999]]"
        py_input = base_meal
    elif dirty_key == "out_of_order_numeric":
        base_meal["references"] = []
        base_meal["report"] = [
            {"id": "s-1", "title": "一、绪论", "body": "首章先引[3]再引[1]与[2]。", "source": ""},
            {
                "id": "s-ref",
                "title": "参考文献",
                "body": (
                    "[1] 陈明华. 助餐研究一[J]. 中国行政管理, 2024(1): 1-8.\n"
                    "[2] 林志远. 助餐研究二[J]. 社会学研究, 2023(2): 9-16.\n"
                    "[3] 周晓虹. 助餐研究三[J]. 管理世界, 2022(3): 17-25."
                ),
                "source": "",
            },
        ]
        py_input = base_meal
    elif dirty_key == "incomplete_j_missing_source":
        base_meal["references"][2]["source"] = ""
        py_input = base_meal
    elif dirty_key == "fabricated_202x_journal_xxx":
        base_meal["references"][2]["authors"] = ["张三"]
        base_meal["references"][2]["year"] = "202X"
        base_meal["references"][2]["source"] = "Journal of XXX"
        py_input = base_meal
    elif dirty_key == "reordered_flagship_clean":
        py_input = cpr.reorder_references_by_first_appearance(base_meal)
    else:
        py_input = cpr.upsert_citation_provenance_appendix(base_meal)

    py_res = cpr.build_citation_provenance_ledger(py_input)
    assert py_res["passed"] is expected_pass, f"PY unexpected passed={py_res['passed']} on {dirty_key}: {py_res['warnings']}"
    py_audit = cpr.audit_citation_provenance_ledger(py_res)
    assert py_audit["passed"] is expected_pass
    if not expected_pass:
        assert expected_py_code in py_audit["errorCodes"]
