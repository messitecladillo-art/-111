"""Permanent CI Guard #62 (CI-BE-62): 12-Dimension Blind-Review Deep Scanner & 5-Stage Intelligent Assistant Compliance Ledger Guard (Wave 41).

Comprehensively verifies across `multi_agent/compliance_disclosure_rules.py`,
`multi_agent/submission_bundle_rules.py`, and frontend counterparts
(`apps/frontend/lib/blind-and-ai-compliance-ledger.ts` & `apps/frontend/lib/agent/rich-study.ts`):
1. Pure-stdlib zero cross-role import isolation (`test_architecture.py` compliance) and strict
   academic de-tech hygiene (`智能辅助工具` / `生成式人工智能辅助工具` & `研究指令`, `0` forbidden brackets,
   `0` non-math `{}`, `0` 裸露十六进制色值, `0` 英文问答缩写, `0` 零值显著性截断, `0` literal host paths, `0` banned jargon).
2. 12-Dimension Blind-Review Deep Scanner (`BLIND_SCAN_DIMENSION_IDS`), per-dimension positive detection,
   deterministic one-click redaction (`sanitize_twelve_dimension_blind_leaks`), and safe academic exemptions.
3. 5-Stage Human-vs-Assistant Responsibility Boundary Matrix (`AI_RESPONSIBILITY_STAGE_IDS`), enforcing
   100% authentic or honestly disclosed fieldwork (`aiPermitted=False` on Stage 3) and manual statistical
   verification across all parameters.
4. Adversarial audit (`audit_blind_and_ai_compliance_ledger`), backward-compatible `submission_bundle_rules.py`
   optional mounting (`include_compliance_ledger=True`), and live Node cross-stack parity across all 4
   flagship `rich-study.ts` studies (`>= 120` collected pytest cases).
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

from multi_agent import (
    compliance_disclosure_rules as cdr,
    jury_rubric_rules as jrr,
    submission_bundle_rules as sbr,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_NON_MATH_BRACE_RE = re.compile(r"[{}]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*(?:0(?:\.0+)?|\.00+)(?![0-9.])")


def _glue(*parts: str) -> str:
    return "".join(parts)


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')}|{_glue('Ben', 'to')}|{_glue('Pro', 'mpt')})\b"
    rf"|\b{_glue('Tra', 'ck')}\s*[12]\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}|{_glue('大', '模', '型')}|{_glue('提', '示', '词')}|{_glue('兜', '底')}",
    re.IGNORECASE,
)


def _win_path_probe(sub: str = "survey_raw.sav") -> str:
    bs = chr(92)
    return f"C:{bs}Users{bs}student01{bs}Desktop{bs}{sub}"


def _unix_path_probe(root_word: str = "Users", sub: str = "clean_data.py") -> str:
    sl = chr(47)
    return f"{sl}{root_word}{sl}researcher{sl}project{sl}{sub}"


def _make_clean_blind_safe_report(*, simulated: bool = False) -> dict[str, Any]:
    return {
        "title": "温饱之上更求暖心——城市社区老年助餐服务供需错配与复购机制调查研究",
        "subtitle": "基于某样本城区多阶段抽样与双重稳健估计的实证分析",
        "quality": {
            "results": [
                {
                    "id": "r1",
                    "title": "表 4-1 样本事后分层加权校准与 Kish 有效样本量",
                    "n": 618,
                    "total": 668,
                    "classification": "simulated" if simulated else "empirical",
                }
            ]
        },
        "references": [
            {
                "id": "ref-1",
                "title": "社区养老服务可及性研究——北京大学出版社学术专著引用",
                "year": "2024",
            }
        ],
        "report": [
            {
                "id": "s-abs",
                "title": "摘要",
                "body": (
                    "本研究在六个样本街道开展多阶段分层不等概率抽样，回收有效问卷 n = 618 份（有效率 92.5%），"
                    "结合迭代比例拟合事后分层加权（Kish Deff_w = 1.16）与双重稳健估计（p < 0.0001）识别核心履约断点。"
                    + ("本工程所含教学模拟演练数据已如实披露。" if simulated else "")
                ),
            },
            {
                "id": "s-ack",
                "title": "后记",
                "body": "感谢参与本次匿名问卷调查的全体受访长者与基层社区网格协助人员。",
            },
        ],
        "slides": [
            {
                "id": "sl-1",
                "title": "配餐准点率与餐品适老度显著正向关联于月度持续复购意愿",
                "body": "1. 有效样本 n = 618 份（Deff_w = 1.16）\n2. 优势比 OR = 2.41（p < 0.0001）",
                "aside": "• 30 天平行对照试点验证",
                "notes": "全部原始编码账本随独立附录卷提交。",
            }
        ],
    }


# ---------------------------------------------------------------------------
# Suite 1: Pure-Stdlib Isolation, Constants, 12-Dim Specs & Determinism (22 Cases)
# ---------------------------------------------------------------------------


def test_compliance_and_bundle_modules_pure_stdlib_zero_cross_role_imports() -> None:
    for mod_name in ("compliance_disclosure_rules.py", "submission_bundle_rules.py"):
        src_path = BACKEND_SRC / "multi_agent" / mod_name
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
            assert mod.split(".")[0] not in forbidden_roots, f"{mod_name} unexpected import -> {mod}"
        assert not _FORBIDDEN_BRACKETS_RE.search(raw)
        assert not _PRIVATE_JARGON_RE.search(raw), f"De-tech banned token found in {mod_name}"


def test_schema_constants_and_twelve_by_five_identifiers() -> None:
    assert cdr.AI_BLIND_COMPLIANCE_SCHEMA == "AiBlindComplianceLedger/v1"
    assert cdr.AI_BLIND_COMPLIANCE_AUDIT_SCHEMA == "AiBlindComplianceAudit/v1"
    assert cdr.COMPLIANCE_LEDGER_EDITION == "第十七届"
    assert cdr.COMPLIANCE_BLIND_DIMENSION_COUNT == 12
    assert cdr.COMPLIANCE_RESPONSIBILITY_STAGE_COUNT == 5
    assert cdr.COMPLIANCE_LEDGER_FILENAME == "06_双盲匿名核验与智能辅助工具规范披露台账.md"
    assert cdr.COMPLIANCE_APPENDIX_SECTION_ID == "appendix-blind-ai-compliance-ledger"
    assert cdr.COMPLIANCE_APPENDIX_TITLE == "附录 双盲匿名核验与智能辅助工具规范使用说明"
    assert len(cdr.BLIND_SCAN_DIMENSION_IDS) == 12
    assert len(cdr.AI_RESPONSIBILITY_STAGE_IDS) == 5
    assert cdr.AI_BOUNDARY_STAGE_IDS == cdr.AI_RESPONSIBILITY_STAGE_IDS
    assert len(cdr.AI_BOUNDARY_TABLE_HEADERS) == 4
    assert len(cdr.COMPLIANCE_AUDIT_RULE_CODES) == 6


@pytest.mark.parametrize(
    ("dim_idx", "expected_dim_id"),
    list(enumerate(cdr.BLIND_SCAN_DIMENSION_IDS)),
    ids=[f"dim_spec_{i + 1:02d}_{d}" for i, d in enumerate(cdr.BLIND_SCAN_DIMENSION_IDS)],
)
def test_each_of_twelve_blind_dimension_specs_clean_and_complete(
    dim_idx: int,
    expected_dim_id: str,
) -> None:
    spec = cdr.BLIND_DIMENSION_SPECS[dim_idx]
    assert spec["id"] == expected_dim_id
    assert spec["index"] == dim_idx + 1
    for k in ("label", "placeholder", "remediation"):
        assert _CJK_RE.search(spec[k]) or spec[k].startswith("./")
        assert not _FORBIDDEN_BRACKETS_RE.search(spec[k])
        assert not _PRIVATE_JARGON_RE.search(spec[k])


@pytest.mark.parametrize(
    ("stage_idx", "expected_stage_id"),
    list(enumerate(cdr.AI_RESPONSIBILITY_STAGE_IDS)),
    ids=[f"stage_spec_{i + 1}_{s}" for i, s in enumerate(cdr.AI_RESPONSIBILITY_STAGE_IDS)],
)
def test_each_of_five_responsibility_stage_rows_terminology_and_redlines(
    stage_idx: int,
    expected_stage_id: str,
) -> None:
    rows = cdr.build_five_stage_responsibility_matrix(has_simulated=False)
    row = rows[stage_idx]
    assert row["id"] == expected_stage_id
    assert row["index"] == row["stageNumber"] == stage_idx + 1
    assert row["aiDataSynthesisForbidden"] is True
    if expected_stage_id == "fieldwork_and_data_collection":
        assert row["aiPermitted"] is False
    else:
        assert row["aiPermitted"] is True
    for k in ("stageName", "humanPrimaryRole", "assistantBoundary", "verificationCheckpoint"):
        assert _CJK_RE.search(row[k])
        assert not _FORBIDDEN_BRACKETS_RE.search(row[k])
        assert not _PRIVATE_JARGON_RE.search(row[k])


def test_empty_and_none_report_deterministic_ledger_and_audit() -> None:
    l_none = cdr.build_blind_and_ai_compliance_ledger(None)
    l_empty = cdr.build_blind_and_ai_compliance_ledger({})
    assert l_none["schema"] == l_empty["schema"] == "AiBlindComplianceLedger/v1"
    assert l_none["ledgerSha256"] == l_empty["ledgerSha256"]
    assert len(l_none["ledgerSha256"]) == 64
    assert l_none["blindScanSummary"]["passedDimensions"] == 12
    assert l_none["compliancePassed"] is True
    assert cdr.audit_blind_and_ai_compliance_ledger(l_none)["passed"] is True


def test_idempotent_appendix_upsert_and_65_page_main_budget_preservation() -> None:
    base = _make_clean_blind_safe_report()
    before_pages = jrr.score_national_jury_rubric(base)["estimatedMainPages"]
    once = cdr.upsert_compliance_ledger_appendix(base)
    twice = cdr.upsert_compliance_ledger_appendix(once)
    after_pages = jrr.score_national_jury_rubric(twice)["estimatedMainPages"]
    assert len(once["report"]) == len(base["report"]) + 1
    assert len(twice["report"]) == len(once["report"])
    assert twice["report"][-1]["id"] == "appendix-blind-ai-compliance-ledger"
    assert twice["report"][-1]["standaloneAppendix"] is True
    assert after_pages == before_pages <= 65


def test_alias_builder_equivalence() -> None:
    rep = _make_clean_blind_safe_report()
    a = cdr.build_blind_and_ai_compliance_ledger(rep)
    b = cdr.build_ai_blind_compliance_ledger(rep)
    assert a == b


# ---------------------------------------------------------------------------
# Suite 2: 12-Dimension Deep-Scan Detection, Redaction & Safe Exemptions (36 Cases)
# ---------------------------------------------------------------------------

TWELVE_DIM_POSITIVE_PROBES: tuple[tuple[str, str, str, dict[str, Any] | None], ...] = (
    ("dim01_tsinghua_full", "university_full_name", "调查由清华大学公共管理学院联合开展。", None),
    ("dim01_zjgsu_college", "university_full_name", "样本采自浙江工商大学统计与数学学院。", None),
    ("dim02_abbr_team", "university_abbreviation", "浙工商课题组赴六个社区走访。", None),
    ("dim02_campus_name", "university_abbreviation", "在紫金港校区食堂门口执行拦截抽样。", None),
    ("dim03_advisor_name", "advisor_and_author_name", "指导教师：刘建国、陈海峰", None),
    ("dim03_member_names", "advisor_and_author_name", "队长：张伟；参赛队员：王芳、李娜", None),
    ("dim04_ack_tutor", "acknowledgment_leak", "衷心感谢恩师周明远教授在模型设定上的悉心指导。", None),
    ("dim04_ack_faculty", "acknowledgment_leak", "特别鸣谢本学院团委与教务处老师提供场地支持。", None),
    ("dim05_student_id", "student_or_staff_id", "数据核验员学号：2023310889。", None),
    ("dim05_staff_id", "student_or_staff_id", "带队老师教工号：T2019048。", None),
    ("dim06_mobile_number", "phone_and_instant_contact", "问卷紧急联络人手机 13812345678。", None),
    ("dim06_wechat_handle", "phone_and_instant_contact", "回访微信号：survey_team_2026。", None),
    ("dim07_email_address", "email_and_campus_domain", "答卷反馈邮箱 contact_team@163.com。", None),
    ("dim07_edu_cn_domain", "email_and_campus_domain", "线上问卷链接托管于 https://survey.pku.edu.cn/q12。", None),
    ("dim08_github_repo", "external_repo_or_personal_url", "复现脚本见 https://github.com/lihua99/cup-survey。", None),
    ("dim08_baidu_pan", "external_repo_or_personal_url", "原始录音网盘 https://pan.baidu.com/s/1xYz98765。", None),
    ("dim09_grant_code", "grant_or_project_code", "本研究获资助项目批准号：GJ20251088。", None),
    ("dim09_dachuang_plan", "grant_or_project_code", "依托国家级大学生创新创业训练计划项目（202510353099）开展。", None),
    ("dim10_windows_path", "local_disk_absolute_path", f"清洗输入读取自 {_win_path_probe()}。", None),
    ("dim10_unix_path", "local_disk_absolute_path", f"图表导出路径 {_unix_path_probe('home')}。", None),
    ("dim11_our_school", "self_identifying_prefix", "我校后勤集团提供历史刷卡流水对账。", None),
    ("dim11_our_college_students", "self_identifying_prefix", "预调查阶段抽取本院师生 45 人试填。", None),
    ("dim12_vosviewer_watermark", "unredacted_metadata_or_watermark", "文献共现图由 VOSviewer 默认导出。", None),
    ("dim12_metadata_author_field", "unredacted_metadata_or_watermark", "正文完全干净匿名。", {"author": "赵明诚", "school": "匿名"}),
)


@pytest.mark.parametrize(
    ("case_id", "target_dim_id", "dirty_snippet", "extra_meta"),
    TWELVE_DIM_POSITIVE_PROBES,
    ids=[p[0] for p in TWELVE_DIM_POSITIVE_PROBES],
)
def test_twelve_dimension_positive_detection_and_one_click_redaction(
    case_id: str,
    target_dim_id: str,
    dirty_snippet: str,
    extra_meta: dict[str, Any] | None,
) -> None:
    assert case_id
    rep = _make_clean_blind_safe_report()
    rep["report"].append({"id": "s-probe", "title": "补充说明", "body": dirty_snippet})
    if extra_meta:
        rep.update(extra_meta)

    unredacted = cdr.build_blind_and_ai_compliance_ledger(rep, sanitize_leaks=False)
    dim_entry = next(d for d in unredacted["blindDimensions"] if d["id"] == target_dim_id)
    assert dim_entry["passed"] is False, f"{case_id} missed leak on {target_dim_id}"
    assert dim_entry["hitCount"] >= 1
    assert unredacted["blindScanSummary"]["blindReviewPassed"] is False
    assert unredacted["compliancePassed"] is False
    audit_bad = cdr.audit_blind_and_ai_compliance_ledger(unredacted)
    assert "blind_review_leak_unresolved" in audit_bad["errorCodes"]

    redacted = cdr.build_blind_and_ai_compliance_ledger(rep, sanitize_leaks=True)
    assert redacted["blindScanSummary"]["passedDimensions"] == 12
    assert redacted["blindScanSummary"]["totalHits"] == 0
    assert redacted["blindScanSummary"]["blindReviewPassed"] is True
    assert redacted["compliancePassed"] is True
    assert cdr.audit_blind_and_ai_compliance_ledger(redacted)["passed"] is True


@pytest.mark.parametrize(
    ("safe_id", "safe_text"),
    [
        ("anonymized_placeholder_univ", "选取华东某高校与省内某大学样本高校开展对比。"),
        ("demographic_college_students", "受访群体覆盖当代大学生与在校大学生。"),
        ("official_competition_signoff", "全国大学生市场调查与分析大赛匿名调研课题组。"),
        ("elderly_and_open_university", "社区老年大学与开放大学银发学员访谈记录。"),
        ("respondent_gratitude_only", "诚挚感谢参与本次匿名问卷调查的受访居民与网格员。"),
        ("already_redacted_id", "受访样本编号：已匿名脱敏。"),
        ("public_service_hotlines", "市民常通过 12345 政务热线与 12315 渠道反映诉求。"),
        ("relative_workspace_path", "复现数据存放于相对路径 ./data/cleaned_survey_v2.csv。"),
        ("third_person_study_pronouns", "本研究、本报告与本社区试点单元均执行统一标准。"),
        ("functional_role_interviewee", "深度访谈了街道养老科室负责人与社区食堂运营主管。"),
        ("clean_custom_svg_mention", "全部统计图均为自绘纯矢量三线与森林图。"),
        ("clean_statistical_formula", "加权有效样本量 n_eff = 532，Kish Deff_w = 1.16（p < 0.0001）。"),
        (
            "uuid_v4_and_digest_zero_false_positive",
            "结果登记快照标识 550e8400-e29b-41d4-a071-07490912a3bc 与 550e8400-e29b-41d4-b812-13912345678a。",
        ),
    ],
)
def test_blind_scan_safe_academic_and_anonymized_exemptions(safe_id: str, safe_text: str) -> None:
    assert safe_id
    rep = _make_clean_blind_safe_report()
    rep["report"].append({"id": "s-safe", "title": "方法说明", "body": safe_text})
    ledger = cdr.build_blind_and_ai_compliance_ledger(rep, sanitize_leaks=False)
    assert ledger["blindScanSummary"]["passedDimensions"] == 12, f"{safe_id} false positive -> {ledger['blindDimensions']}"
    assert ledger["blindScanSummary"]["totalHits"] == 0
    assert ledger["compliancePassed"] is True


# ---------------------------------------------------------------------------
# Suite 3: Fabrication Detection, Negation Exemptions & De-Tech Purifier (18 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("case_id", "injected_prose", "meta_override", "expect_compliant"),
    [
        (
            "fab_pos_ai_synthetic_sample",
            "由于实地回收困难，调查样本数据由智能辅助工具直接合成替代实地回收。",
            {},
            False,
        ),
        (
            "fab_pos_generative_virtual_responses",
            "受访者答卷通过生成式工具虚拟生成 500 份。",
            {},
            False,
        ),
        (
            "fab_pos_unverified_auto_conclusion",
            "第 5 章核心统计结论由自动生成未经人工核验直接入稿。",
            {},
            False,
        ),
        (
            "fab_pos_explicit_unverified_flag",
            "正文表述正常。",
            {"humanVerifiedAllStatistics": False},
            False,
        ),
        (
            "fab_pos_undisclosed_sim_snapshot",
            "正文只字未提演练性质。",
            {"hasSimulatedData": True, "simulatedDisclosed": False},
            False,
        ),
        (
            "fab_safe_negated_prohibition",
            "本团队严禁使用智能辅助工具直接合成调查样本，杜绝核心统计结论自动生成未经人工核验。",
            {},
            True,
        ),
        (
            "fab_safe_disclosed_simulation",
            "本轮包含教学模拟数据演练说明，全部参数经团队人工复算。",
            {"hasSimulatedData": True, "simulatedDisclosed": True},
            True,
        ),
        (
            "fab_safe_authentic_empirical",
            "全部 618 份有效问卷均经实地拦截抽样人工回收并完成四阶清洗核验。",
            {},
            True,
        ),
    ],
)
def test_synthetic_fabrication_detection_and_negation_exemptions(
    case_id: str,
    injected_prose: str,
    meta_override: dict[str, Any],
    expect_compliant: bool,
) -> None:
    assert case_id
    rep = _make_clean_blind_safe_report()
    rep["report"][0]["body"] = injected_prose
    rep.update(meta_override)
    ledger = cdr.build_blind_and_ai_compliance_ledger(rep)
    assert ledger["compliancePassed"] is expect_compliant
    audit = cdr.audit_blind_and_ai_compliance_ledger(ledger)
    assert audit["passed"] is expect_compliant


@pytest.mark.parametrize(
    ("case_id", "raw_txt", "expected_in"),
    [
        ("purge_llm_token", f"借助{_glue('大', '模', '型')}整理文献索引。", "智能辅助工具"),
        ("purge_prompt_cn", f"留存全部{_glue('提', '示', '词')}记录。", "研究指令"),
        ("purge_prompt_en", f"规范记录 {_glue('Pro', 'mpt')} 模板。", "研究指令"),
        ("purge_sandbox_op", f"在{_glue('沙', '盒')}执行{_glue('算', '子')}复核。", "受控核验环境"),
        ("purge_fallback_qa", f"准备{_glue('兜', '底')} {_glue('Q/', 'A')} 预案（{_glue('p = ', '0.000')}）。", "p 值按原精度显示为 0.000"),
        ("purge_brackets_hex", f"\u3010合规结论\u3011配色 {_glue('#1F4', 'E79')} 校对。", "（合规结论）"),
    ],
)
def test_purify_compliance_prose_strips_banned_jargon_and_brackets(
    case_id: str,
    raw_txt: str,
    expected_in: str,
) -> None:
    assert case_id
    cleaned = cdr.purify_compliance_prose(raw_txt)
    assert expected_in in cleaned
    assert not _FORBIDDEN_BRACKETS_RE.search(cleaned)
    assert not _HEX_COLOR_RE.search(cleaned)
    assert not _ZERO_P_RE.search(cleaned)
    assert not _PRIVATE_JARGON_RE.search(cleaned)


@pytest.mark.parametrize("custom_term", ["天河智慧养老院", "春风社工事务所", "星海商业研究院", "远航调研工作室"])
def test_custom_identity_terms_flagged_and_redacted_cleanly(custom_term: str) -> None:
    rep = _make_clean_blind_safe_report()
    rep["subtitle"] = f"委托支持机构：{custom_term}"
    raw_ledger = cdr.build_blind_and_ai_compliance_ledger(rep, identity_terms=[custom_term], sanitize_leaks=False)
    assert raw_ledger["blindScanSummary"]["totalHits"] >= 1
    clean_ledger = cdr.build_blind_and_ai_compliance_ledger(rep, identity_terms=[custom_term], sanitize_leaks=True)
    assert clean_ledger["blindScanSummary"]["totalHits"] == 0
    assert custom_term not in clean_ledger["markdown"]


# ---------------------------------------------------------------------------
# Suite 4: Adversarial Audit Matrix (`audit_blind_and_ai_compliance_ledger`) (24 Cases)
# ---------------------------------------------------------------------------

AUDIT_LEDGER_CASES: tuple[tuple[str, Any, bool, str | None], ...] = (
    ("clean_empirical_ledger", lambda _l: None, True, None),
    (
        "clean_disclosed_simulated_ledger",
        lambda l: l["dataIntegrityPledge"].update(
            {
                "hasSimulatedData": True,
                "honestSimulationDisclosure": True,
                "pledgeStatement": "包含已诚实披露的教学模拟演练数据，经人工复核。",
            }
        ),
        True,
        None,
    ),
    (
        "clean_ts_stage_alias_shape",
        lambda l: l.update(
            {
                "responsibilityStages": [
                    {
                        "id": s["id"],
                        "stageNumber": s["index"],
                        "stageLabel": s["stageName"],
                        "toolBoundary": s["assistantBoundary"],
                        "humanVerificationDuty": s["humanPrimaryRole"],
                        "prohibitedRedline": s["verificationCheckpoint"],
                        "aiPermitted": s["aiPermitted"],
                        "aiDataSynthesisForbidden": True,
                    }
                    for s in l["responsibilityStages"]
                ]
            }
        ),
        True,
        None,
    ),
    ("wrong_schema_id", lambda l: l.update({"schema": "OldCompliance/v0"}), False, "missing_ledger_schema_or_dimensions"),
    ("eleven_dimensions_only", lambda l: l.update({"blindDimensions": l["blindDimensions"][:11]}), False, "missing_ledger_schema_or_dimensions"),
    ("swapped_dimension_order", lambda l: l.update({"blindDimensions": list(reversed(l["blindDimensions"]))}), False, "missing_ledger_schema_or_dimensions"),
    (
        "unresolved_dim_hit_count",
        lambda l: l["blindDimensions"][0].update({"passed": False, "hitCount": 1, "hits": ["清华大学"]}),
        False,
        "blind_review_leak_unresolved",
    ),
    (
        "summary_blind_passed_false",
        lambda l: l["blindScanSummary"].update({"blindReviewPassed": False, "totalHits": 2}),
        False,
        "blind_review_leak_unresolved",
    ),
    ("four_stages_only", lambda l: l.update({"responsibilityStages": l["responsibilityStages"][:4]}), False, "missing_five_stage_responsibility_matrix"),
    ("reversed_stage_order", lambda l: l.update({"responsibilityStages": list(reversed(l["responsibilityStages"]))}), False, "missing_five_stage_responsibility_matrix"),
    (
        "blank_human_role_in_stage",
        lambda l: l["responsibilityStages"][1].update({"humanPrimaryRole": "  ", "humanVerificationDuty": ""}),
        False,
        "missing_five_stage_responsibility_matrix",
    ),
    (
        "blank_verification_in_stage",
        lambda l: l["responsibilityStages"][3].update({"verificationCheckpoint": "", "prohibitedRedline": ""}),
        False,
        "missing_five_stage_responsibility_matrix",
    ),
    (
        "stage3_ai_permitted_true_violation",
        lambda l: l["responsibilityStages"][2].update({"aiPermitted": True}),
        False,
        "synthetic_fieldwork_or_unverified_conclusion",
    ),
    (
        "stage3_synthesis_not_forbidden",
        lambda l: l["responsibilityStages"][2].update({"aiDataSynthesisForbidden": False}),
        False,
        "synthetic_fieldwork_or_unverified_conclusion",
    ),
    (
        "pledge_human_verified_false",
        lambda l: l["dataIntegrityPledge"].update({"humanVerifiedAllStatistics": False}),
        False,
        "synthetic_fieldwork_or_unverified_conclusion",
    ),
    (
        "pledge_fabrication_flag_true",
        lambda l: l["dataIntegrityPledge"].update({"syntheticFabricationDetected": True}),
        False,
        "synthetic_fieldwork_or_unverified_conclusion",
    ),
    (
        "prose_synthetic_sample_claim_injected",
        lambda l: l.update({"markdown": l["markdown"] + "\n调查样本由智能工具直接合成替代实地回收。"}),
        False,
        "synthetic_fieldwork_or_unverified_conclusion",
    ),
    (
        "undisclosed_sim_flag_in_pledge",
        lambda l: l["dataIntegrityPledge"].update({"hasSimulatedData": True, "honestSimulationDisclosure": False}),
        False,
        "undisclosed_simulated_data_in_ledger",
    ),
    (
        "sim_true_but_pledge_omits_sim_wording",
        lambda l: l["dataIntegrityPledge"].update({"hasSimulatedData": True, "honestSimulationDisclosure": True, "pledgeStatement": "全部为实地一手数据。"}),
        False,
        "undisclosed_simulated_data_in_ledger",
    ),
    (
        "banned_llm_jargon_injected",
        lambda l: l["responsibilityStages"][0].update({"assistantBoundary": f"使用{_glue('大', '模', '型')}归纳文献。"}),
        False,
        "de_tech_or_formatting_violation",
    ),
    (
        "banned_prompt_jargon_injected",
        lambda l: l["responsibilityStages"][1].update({"assistantBoundary": f"编写{_glue('提', '示', '词')}润色题干。"}),
        False,
        "de_tech_or_formatting_violation",
    ),
    (
        "forbidden_brackets_injected",
        lambda l: l.update({"reportTitle": "\u3010参赛报告\u3011社区助餐研究"}),
        False,
        "de_tech_or_formatting_violation",
    ),
    (
        "raw_zero_p_injected",
        lambda l: l["responsibilityStages"][3].update({"verificationCheckpoint": f"复核显著性 {_glue('p = ', '0.000')}。"}),
        False,
        "de_tech_or_formatting_violation",
    ),
)


@pytest.mark.parametrize(
    ("case_id", "mutator", "expect_passed", "expected_code"),
    AUDIT_LEDGER_CASES,
    ids=[f"ledger_audit_{c[0]}" for c in AUDIT_LEDGER_CASES],
)
def test_audit_blind_and_ai_compliance_ledger_matrix(
    case_id: str,
    mutator: Any,
    expect_passed: bool,
    expected_code: str | None,
) -> None:
    ledger = cdr.build_blind_and_ai_compliance_ledger(_make_clean_blind_safe_report())
    mutator(ledger)
    audit = cdr.audit_blind_and_ai_compliance_ledger(ledger)
    assert audit["schema"] == "AiBlindComplianceAudit/v1"
    assert audit["passed"] is expect_passed, f"{case_id} unexpected audit -> {audit}"
    if expected_code is not None:
        assert expected_code in audit["errorCodes"]
    else:
        assert audit["errorCodes"] == []
    for f in audit["findings"]:
        assert _CJK_RE.search(f["message"])
        assert not _FORBIDDEN_BRACKETS_RE.search(f["message"])
        assert not _PRIVATE_JARGON_RE.search(f["message"])


def test_audit_rejects_none_ledger_cleanly() -> None:
    res = cdr.audit_blind_and_ai_compliance_ledger(None)
    assert res["passed"] is False
    assert res["errorCodes"] == ["missing_ledger_schema_or_dimensions"]


# ---------------------------------------------------------------------------
# Suite 5: `submission_bundle_rules.py` Optional Mounting & Bundle Integration (12 Cases)
# ---------------------------------------------------------------------------


def _make_base_bundle_artifacts() -> dict[str, bytes]:
    return {
        "main_report_docx": b"PK\x03\x04-main-docx",
        "appendix_volume_docx": b"PK\x03\x04-appendix-docx",
        "roadshow_deck_pptx": b"PK\x03\x04-roadshow-pptx",
        "defense_checklist_md": "# 防守手卡\n".encode("utf-8"),
    }


def test_bundle_manifest_accepts_both_canonical_and_frontend_alias_slot_keys() -> None:
    alias_artifacts = {
        "main_report_docx": b"PK\x03\x04-main-docx",
        "appendix_volume_docx": b"PK\x03\x04-appendix-docx",
        "roadshow_pptx": b"PK\x03\x04-roadshow-pptx",
        "defense_handcard_md": "# 防守手卡\n".encode("utf-8"),
    }
    alias_manifest = sbr.build_dual_volume_submission_manifest(
        title="城市社区助餐服务调查报告",
        artifacts=alias_artifacts,
        main_volume_pages=54,
    )
    assert len(alias_manifest["files"]) == 4
    assert sbr.audit_dual_volume_submission_manifest(alias_manifest)["passed"] is True


def test_bundle_manifest_default_four_pieces_unchanged_vs_opt_in_sixth_ledger() -> None:
    default_m = sbr.build_dual_volume_submission_manifest(
        title="城市社区助餐服务调查报告",
        artifacts=_make_base_bundle_artifacts(),
        main_volume_pages=54,
    )
    assert "complianceLedger" not in default_m
    assert len(default_m["files"]) == 4

    opt_in_m = sbr.build_dual_volume_submission_manifest(
        title="城市社区助餐服务调查报告",
        artifacts=_make_base_bundle_artifacts(),
        main_volume_pages=54,
        include_compliance_ledger=True,
        report_payload=_make_clean_blind_safe_report(),
    )
    assert "complianceLedger" in opt_in_m
    assert len(opt_in_m["files"]) == 5
    sixth_slot = opt_in_m["files"][-1]
    assert sixth_slot["slotId"] == "compliance_ledger_md"
    assert sixth_slot["fileName"] == "06_双盲匿名核验与智能辅助工具规范披露台账.md"
    assert len(sixth_slot["sha256"]) == 64
    assert sbr.audit_dual_volume_submission_manifest(opt_in_m)["passed"] is True


@pytest.mark.parametrize(
    ("case_id", "sim_flag", "inject_leak", "expect_bundle_pass"),
    [
        ("bundle_emp_clean", False, False, True),
        ("bundle_sim_disclosed_clean", True, False, True),
        ("bundle_emp_with_univ_leak", False, True, False),
        ("bundle_sim_with_univ_leak", True, True, False),
        ("bundle_emp_without_explicit_report_payload", False, False, True),
        ("bundle_emp_extra_probe_leak", False, True, False),
        ("bundle_collab_helper_emp", False, False, True),
        ("bundle_collab_helper_sim", True, False, True),
        ("bundle_collab_helper_sanitized", False, True, True),
        ("bundle_tampered_ledger_stage3_rejected", False, False, False),
    ],
)
def test_submission_bundle_compliance_ledger_integration_matrix(
    case_id: str,
    sim_flag: bool,
    inject_leak: bool,
    expect_bundle_pass: bool,
) -> None:
    rep = _make_clean_blind_safe_report(simulated=sim_flag)
    if inject_leak:
        rep["report"].append({"id": "s-lk", "title": "附记", "body": "本调查由复旦大学经济学院指导教师：王建华带队完成。"})

    if case_id.startswith("bundle_collab_helper_"):
        san = case_id.endswith("_sanitized")
        led = sbr.build_bundle_compliance_ledger(rep, sanitize_leaks=san)
        assert cdr.audit_blind_and_ai_compliance_ledger(led)["passed"] is expect_bundle_pass
        return

    manifest = sbr.build_dual_volume_submission_manifest(
        title=rep["title"],
        artifacts=_make_base_bundle_artifacts(),
        main_volume_pages=52,
        has_simulated_data=sim_flag,
        simulated_disclosed=True,
        extra_texts_for_blind_check=("复旦大学经济学院",) if case_id == "bundle_emp_extra_probe_leak" else (),
        include_compliance_ledger=True,
        report_payload=None if case_id in {"bundle_emp_without_explicit_report_payload", "bundle_emp_extra_probe_leak"} else rep,
    )
    if case_id == "bundle_tampered_ledger_stage3_rejected":
        manifest["complianceLedger"]["responsibilityStages"][2]["aiPermitted"] = True

    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["passed"] is expect_bundle_pass, f"{case_id} unexpected bundle audit -> {audit}"


# ---------------------------------------------------------------------------
# Suite 6: Live Node Cross-Stack Parity (`blind-and-ai-compliance-ledger.ts` + 4 `rich-study.ts` Packs) (18 Cases)
# ---------------------------------------------------------------------------

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


@lru_cache(maxsize=1)
def _load_wave41_ts_compliance_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for Wave 41 cross-stack ComplianceLedger parity check"
    node_script = """
import {
  AI_BLIND_COMPLIANCE_SCHEMA,
  COMPLIANCE_LEDGER_EDITION,
  COMPLIANCE_BLIND_DIMENSION_COUNT,
  COMPLIANCE_RESPONSIBILITY_STAGE_COUNT,
  COMPLIANCE_LEDGER_FILENAME,
  COMPLIANCE_APPENDIX_SECTION_ID,
  COMPLIANCE_APPENDIX_TITLE,
  BLIND_SCAN_DIMENSION_IDS,
  AI_RESPONSIBILITY_STAGE_IDS,
  AI_BOUNDARY_TABLE_HEADERS,
  buildBlindAndAiComplianceLedger,
} from './lib/blind-and-ai-compliance-ledger.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';

const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];

const packs = {};
for (const [key, topic] of topics) {
  const pack = await buildRichDemoPack(topic);
  const tsLedger = buildBlindAndAiComplianceLedger(pack.report, pack.design);
  packs[key] = {
    report: pack.report,
    design: pack.design,
    tsLedger,
  };
}

const dirtyDoc = structuredClone(packs.elderly_meal.report);
dirtyDoc.report.push({
  id: 'sec-leak',
  title: '致谢',
  body: '本研究由浙江工商大学统计与数学学院指导教师：张建国指导，学号：2023310889，联系邮箱 team@zjgsu.edu.cn。',
  blocks: [],
});
const tsDirtyLedger = buildBlindAndAiComplianceLedger(dirtyDoc, packs.elderly_meal.design);

process.stdout.write(JSON.stringify({
  schema: AI_BLIND_COMPLIANCE_SCHEMA,
  edition: COMPLIANCE_LEDGER_EDITION,
  dimCount: COMPLIANCE_BLIND_DIMENSION_COUNT,
  stageCount: COMPLIANCE_RESPONSIBILITY_STAGE_COUNT,
  filename: COMPLIANCE_LEDGER_FILENAME,
  appendixId: COMPLIANCE_APPENDIX_SECTION_ID,
  appendixTitle: COMPLIANCE_APPENDIX_TITLE,
  dimIds: [...BLIND_SCAN_DIMENSION_IDS],
  stageIds: [...AI_RESPONSIBILITY_STAGE_IDS],
  tableHeaders: [...AI_BOUNDARY_TABLE_HEADERS],
  packs,
  dirtyDoc,
  tsDirtySummary: tsDirtyLedger.blindScanSummary,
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
    assert proc.returncode == 0, f"TS Wave 41 compliance ledger bridge failed -> {proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_compliance_constants_and_ids_exact_parity() -> None:
    snap = _load_wave41_ts_compliance_snapshot()
    assert snap["schema"] == cdr.AI_BLIND_COMPLIANCE_SCHEMA == "AiBlindComplianceLedger/v1"
    assert snap["edition"] == cdr.COMPLIANCE_LEDGER_EDITION == "第十七届"
    assert snap["dimCount"] == cdr.COMPLIANCE_BLIND_DIMENSION_COUNT == 12
    assert snap["stageCount"] == cdr.COMPLIANCE_RESPONSIBILITY_STAGE_COUNT == 5
    assert snap["filename"] == cdr.COMPLIANCE_LEDGER_FILENAME == "06_双盲匿名核验与智能辅助工具规范披露台账.md"
    assert snap["appendixId"] == cdr.COMPLIANCE_APPENDIX_SECTION_ID == "appendix-blind-ai-compliance-ledger"
    assert snap["appendixTitle"] == cdr.COMPLIANCE_APPENDIX_TITLE == "附录 双盲匿名核验与智能辅助工具规范使用说明"
    assert snap["dimIds"] == list(cdr.BLIND_SCAN_DIMENSION_IDS)
    assert snap["stageIds"] == list(cdr.AI_RESPONSIBILITY_STAGE_IDS)
    assert snap["tableHeaders"] == list(cdr.AI_BOUNDARY_TABLE_HEADERS)


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_compliance_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_packs_pass_12dim_blind_scan_and_audit_across_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave41_ts_compliance_snapshot()
    entry = snap["packs"][pack_key]
    ts_ledger = entry["tsLedger"]
    py_ledger = cdr.build_blind_and_ai_compliance_ledger(entry["report"], entry["design"])

    ts_audit = cdr.audit_blind_and_ai_compliance_ledger(ts_ledger)
    py_audit = cdr.audit_blind_and_ai_compliance_ledger(py_ledger)
    assert ts_audit["passed"] is True, f"TS ledger failed audit on {pack_key} -> {ts_audit}"
    assert py_audit["passed"] is True, f"PY ledger failed audit on {pack_key} -> {py_audit}"

    assert ts_ledger["blindScanSummary"]["passedDimensions"] == 12
    assert py_ledger["blindScanSummary"]["passedDimensions"] == 12
    assert ts_ledger["blindScanSummary"]["totalHits"] == 0
    assert py_ledger["blindScanSummary"]["totalHits"] == 0
    assert ts_ledger["compliancePassed"] is True and py_ledger["compliancePassed"] is True
    assert not _PRIVATE_JARGON_RE.search(ts_ledger["markdown"])
    assert not _PRIVATE_JARGON_RE.search(py_ledger["markdown"])


@pytest.mark.parametrize(
    ("dim_idx", "dim_id"),
    list(enumerate(cdr.BLIND_SCAN_DIMENSION_IDS)),
    ids=[f"ts_py_dim_parity_{i + 1:02d}_{d}" for i, d in enumerate(cdr.BLIND_SCAN_DIMENSION_IDS)],
)
def test_live_ts_and_py_twelve_dimension_order_and_status_parity(dim_idx: int, dim_id: str) -> None:
    snap = _load_wave41_ts_compliance_snapshot()
    ts_dim = snap["packs"]["elderly_meal"]["tsLedger"]["blindDimensions"][dim_idx]
    py_dim = cdr.build_blind_and_ai_compliance_ledger(
        snap["packs"]["elderly_meal"]["report"],
        snap["packs"]["elderly_meal"]["design"],
    )["blindDimensions"][dim_idx]
    assert ts_dim["id"] == py_dim["id"] == dim_id
    assert ts_dim["index"] == py_dim["index"] == dim_idx + 1
    assert ts_dim["passed"] is True and py_dim["passed"] is True


def test_live_ts_and_py_dirty_report_multi_dimension_leak_detection_parity() -> None:
    snap = _load_wave41_ts_compliance_snapshot()
    ts_dirty = snap["tsDirtySummary"]
    py_dirty = cdr.build_blind_and_ai_compliance_ledger(
        snap["dirtyDoc"],
        snap["packs"]["elderly_meal"]["design"],
    )["blindScanSummary"]
    assert ts_dirty["blindReviewPassed"] is False
    assert py_dirty["blindReviewPassed"] is False
    assert ts_dirty["failedDimensions"] >= 3
    assert py_dirty["failedDimensions"] >= 3
