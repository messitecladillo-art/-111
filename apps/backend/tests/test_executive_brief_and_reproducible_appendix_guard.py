"""Permanent CI Guard #55 (CI-BE-55): Executive Policy Brief (`ExecutivePolicyBrief/v1`), Reproducible Appendix & Wave 39 Guidance Guard.

Comprehensively verifies across `multi_agent/executive_policy_brief_rules.py`,
`multi_agent/skill_guidance.py`, and frontend counterparts
(`apps/frontend/lib/executive-policy-brief.ts` & `apps/frontend/lib/agent/rich-study.ts`):
1. Pure-stdlib zero cross-role import isolation (`test_architecture.py` compliance) and 100% academic
   hygiene (`0` forbidden brackets, `0` `#RRGGBB`, `0` `Q/A`, `0` `p=0.000`, `0` raw cluster codes,
   `0` private engineering jargon).
2. Deterministic `ExecutivePolicyBrief/v1` 6-module synthesis (`recipient_and_hook`,
   `three_empirical_findings`, `segment_targeting_matrix`, `thirty_day_parallel_pilot`,
   `budget_and_stoploss_redline`, `blind_safe_signoff_and_provenance`), domain recipient inference,
   idempotent standalone appendix mounting (`appendix-executive-policy-brief`), and defense adoption card.
3. Blind-review redaction & safe anonymization exemptions, honest simulation provenance disclosure,
   30-day parallel control pilot & stop-loss redline verification, and unrealistic zero-cost ROI audit.
4. `skill_guidance.py` Wave 39 psychometric (`CR >= 0.70`, `AVE >= 0.50`, `Fornell-Larcker`, `HTMT < 0.85`),
   spatial (`Moran's I`, `LISA` 4 quadrants), and one-page executive brief guidance across roles & section nodes.
5. Live Node cross-stack runtime parity with `apps/frontend/lib/executive-policy-brief.ts` and all 4
   flagship `rich-study.ts` packs (`elderly_meal`, `ai_learning`, `heritage_tourism`, `instant_retail`).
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

from multi_agent import (
    executive_policy_brief_rules as epb,
    jury_rubric_rules as jrr,
    skill_guidance,
)
from multi_agent.agents.contracts import AgentRole

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0\.0+(?![0-9])")


def _glue(a: str, b: str) -> str:
    return f"{a}{b}"


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')})\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}|{_glue('提示', '词')}|{_glue('大模', '型')}",
    re.IGNORECASE,
)


def _make_empirical_report_fixture() -> dict[str, Any]:
    return {
        "title": "温饱之上更求暖心——城市社区老年助餐服务供需错配与复购机制调查研究",
        "subtitle": "基于六城区多阶段分层抽样与多模型交叉印证的实证分析",
        "geography": "长三角六个样本城区",
        "quality": {
            "results": [
                {"id": "r1", "title": "表 4-1 样本人口特征与年鉴代表性检验", "n": 618, "total": 668, "classification": "empirical"},
                {"id": "r2", "title": "表 4-2 潜变量聚合效度 CR/AVE 与 HTMT 区分效度", "n": 618, "total": 618, "classification": "empirical"},
                {"id": "r3", "title": "表 5-1 二元回归与 Bootstrap 中介检验", "n": 618, "total": 618, "classification": "empirical"},
            ]
        },
        "report": [
            {
                "id": "s-abs",
                "title": "摘要",
                "body": (
                    "社区老年助餐网点虽实现快速覆盖，但微观履约体验摩擦与分群需求错配制约了日常持续复购意愿。"
                    "本研究采用街道分层与社区不等概率多阶段抽样（设计效应 Deff = 1.38）回收有效样本 n = 618 份（有效回收率 92.5%），"
                    "潜变量组合信度 CR = 0.88、平均方差萃取出量 AVE = 0.64、异质单质比 HTMT = 0.71，测量信效度稳健达标。"
                ),
            },
            {
                "id": "s-model",
                "title": "五、核心驱动机制与空间自相关检验",
                "body": (
                    "二元 Logistic 回归显示冷链保温准点率同复购意愿呈稳健正向条件统计关联（OR = 2.41，95% CI [1.76, 3.30]，p < 0.0001），"
                    "全局空间自相关 Moran's I = 0.318（p < 0.0001）揭示老旧街区呈高-高集聚格局。"
                ),
            },
            {
                "id": "s-seg",
                "title": "六、潜在剖面异质性分群",
                "body": (
                    "潜在剖面优选（BIC 最小且 Entropy = 0.86）划分出“高龄刚需保障群”“品质营养共鸣群”与“价格敏感观望群”，"
                    "经未入模外生月均刷卡频次交叉核验组间差异显著（p < 0.0001）。"
                ),
            },
            {
                "id": "s-action",
                "title": "七、分群精准对策与平行对照试点",
                "body": (
                    "由街道养老服务科室联合中央厨房按单餐增量 1.2 元专项预算上限推进恒温配餐改造，"
                    "选取同质社区开展 30 天平行对照试点并设定转化率止损熔断红线。"
                ),
            },
        ],
    }


# ---------------------------------------------------------------------------
# Suite 1: Pure-Stdlib Isolation, Constants & 6-Module Structure (10 Cases)
# ---------------------------------------------------------------------------


def test_executive_policy_brief_rules_pure_stdlib_zero_cross_role_imports() -> None:
    src_path = BACKEND_SRC / "multi_agent" / "executive_policy_brief_rules.py"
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


def test_executive_brief_constants_and_six_module_order() -> None:
    assert epb.EXECUTIVE_POLICY_BRIEF_SCHEMA == "ExecutivePolicyBrief/v1"
    assert epb.EXECUTIVE_BRIEF_AUDIT_SCHEMA == "ExecutivePolicyBriefAudit/v1"
    assert epb.EXECUTIVE_BRIEF_EDITION == "第十七届"
    assert epb.EXECUTIVE_BRIEF_PILOT_DAYS == 30
    assert epb.EXECUTIVE_BRIEF_FINDING_COUNT == 3
    assert epb.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID == "appendix-executive-policy-brief"
    assert epb.EXECUTIVE_BRIEF_APPENDIX_TITLE == "附录 致决策部门一页纸实证政策内参专报"
    assert epb.EXECUTIVE_BRIEF_SIGNOFF_UNIT == "全国大学生市场调查与分析大赛匿名调研课题组"
    assert epb.EXECUTIVE_BRIEF_MODULE_IDS == (
        "recipient_and_hook",
        "three_empirical_findings",
        "segment_targeting_matrix",
        "thirty_day_parallel_pilot",
        "budget_and_stoploss_redline",
        "blind_safe_signoff_and_provenance",
    )
    assert len(epb.EXECUTIVE_BRIEF_AUDIT_RULE_CODES) == 6


@pytest.mark.parametrize(
    ("mod_idx", "expected_mod_id"),
    list(enumerate(epb.EXECUTIVE_BRIEF_MODULE_IDS)),
    ids=[f"brief_module_{i + 1}_{m}" for i, m in enumerate(epb.EXECUTIVE_BRIEF_MODULE_IDS)],
)
def test_each_synthesized_brief_module_metadata_and_academic_hygiene(
    mod_idx: int,
    expected_mod_id: str,
) -> None:
    brief = epb.build_executive_policy_brief(_make_empirical_report_fixture())
    mod = brief["modules"][mod_idx]
    assert mod["id"] == expected_mod_id
    assert mod["index"] == mod_idx + 1
    for field_name in ("title", "summary", "content"):
        txt = mod[field_name]
        assert isinstance(txt, str) and len(txt.strip()) >= 4
        assert _CJK_RE.search(txt)
        assert not _FORBIDDEN_BRACKETS_RE.search(txt)
        assert not _HEX_COLOR_RE.search(txt)
        assert not _ZERO_P_RE.search(txt)
        assert not _PRIVATE_JARGON_RE.search(txt)


def test_empty_and_none_payload_deterministic_synthesis_and_idempotent_upsert() -> None:
    b_none = epb.build_executive_policy_brief(None)
    b_empty = epb.build_executive_policy_brief({})
    assert b_none["schema"] == b_empty["schema"] == "ExecutivePolicyBrief/v1"
    assert b_none["briefSha256"] == b_empty["briefSha256"]
    assert len(b_none["briefSha256"]) == 64
    assert b_none["withinOnePageBudget"] is True
    assert epb.audit_executive_policy_brief(b_none)["passed"] is True

    base = _make_empirical_report_fixture()
    once = epb.upsert_executive_policy_brief_appendix(base)
    twice = epb.upsert_executive_policy_brief_appendix(once)
    assert len(once["report"]) == len(base["report"]) + 1
    assert len(twice["report"]) == len(once["report"])
    assert twice["report"][-1]["id"] == "appendix-executive-policy-brief"
    assert twice["report"][-1]["standaloneAppendix"] is True


def test_appendix_upsert_preserves_65_page_main_volume_jury_rubric_budget() -> None:
    base = _make_empirical_report_fixture()
    before_score = jrr.score_national_jury_rubric(base)
    after_payload = epb.upsert_executive_policy_brief_appendix(base)
    after_score = jrr.score_national_jury_rubric(after_payload)
    assert after_score["estimatedMainPages"] == before_score["estimatedMainPages"]
    assert after_score["estimatedMainPages"] <= 65


# ---------------------------------------------------------------------------
# Suite 2: Domain Recipient Inference & Blind-Review Redaction Matrix (18 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("domain_id", "topic_title", "expected_dept_token"),
    [
        ("elderly_meal", "城市社区老年助餐服务供需错配与复购意愿调查", "民政养老"),
        ("ai_learning", "大学生使用 AI 学习工具规范认知与课程学习成效调查", "高等教育"),
        ("heritage_tourism", "宋韵非遗历史街区夜游体验与二次消费意愿调查", "文化广电旅游"),
        ("instant_retail", "县域即时零售闪电仓履约损耗与骑手协同调查", "商务流通"),
        ("community_health", "社区卫生服务中心家庭医生慢病签约续约调查", "卫生健康"),
        ("green_ev", "城市老旧小区新能源汽车共享充电桩布局调查", "发改能源"),
    ],
)
def test_domain_recipient_department_and_segment_inference(
    domain_id: str,
    topic_title: str,
    expected_dept_token: str,
) -> None:
    assert domain_id
    brief = epb.build_executive_policy_brief({"title": topic_title, "report": []})
    assert expected_dept_token in brief["recipientDepartment"]
    assert len(brief["targetSegments"]) == 3
    for seg in brief["targetSegments"]:
        assert _CJK_RE.search(seg["segmentName"])
        assert "Cluster" not in seg["segmentName"]
        assert seg["priority"] in {"优先攻坚", "稳态提质", "观察培育"}


@pytest.mark.parametrize(
    ("case_id", "raw_probe", "expect_redacted", "forbidden_token", "preserved_token"),
    [
        ("concrete_university_tsinghua", "清华大学公共管理学院老年助餐调研", True, "清华大学", "某高校"),
        ("concrete_university_zjgsu", "浙江工商大学统计与数学学院专项调查", True, "浙江工商大学", "某高校"),
        ("concrete_college_standalone", "上海立信会计金融学院课题组", True, "上海立信会计金融学院", "某学院"),
        ("advisor_real_name", "指导教师：刘建国、王海峰", True, "刘建国", "匿名课题组成员"),
        ("team_leader_and_members", "队长：张伟；参赛队员：李娜、陈晨", True, "张伟", "匿名课题组成员"),
        ("student_id_leak", "负责人学号：2023310889", True, "2023310889", "已匿名脱敏"),
        ("staff_id_leak", "指导老师工号：T2018099", True, "T2018099", "已匿名脱敏"),
        ("labeled_phone_leak", "联系电话：13812345678", True, "13812345678", "已匿名脱敏"),
        ("bare_mobile_leak", "试点网格联络人手机 13987654321 备查", True, "13987654321", "已脱敏电话"),
        ("email_address_leak", "联系邮箱 survey_team@fudan.edu.cn", True, "fudan.edu.cn", "已匿名脱敏邮箱"),
        ("safe_anonymized_placeholder", "基于华东某高校与省内某大学样本高校抽样", False, None, "华东某高校"),
        ("safe_demographic_and_competition", "全国大学生市场调查与分析大赛当代大学生与社区老年大学调研", False, None, "当代大学生"),
    ],
)
def test_blind_review_redaction_and_safe_exemption_matrix(
    case_id: str,
    raw_probe: str,
    expect_redacted: bool,
    forbidden_token: str | None,
    preserved_token: str,
) -> None:
    assert case_id
    redacted_txt, leaks = epb.redact_blind_review_leaks(raw_probe)
    if expect_redacted:
        assert len(leaks) >= 1
        assert forbidden_token is not None and forbidden_token not in redacted_txt
    else:
        assert leaks == []
    assert preserved_token in redacted_txt

    payload = _make_empirical_report_fixture()
    payload["subtitle"] = raw_probe
    brief = epb.build_executive_policy_brief(payload)
    assert brief["blindSafety"]["passed"] is True
    if forbidden_token is not None:
        assert forbidden_token not in brief["markdown"]
    assert epb.audit_executive_policy_brief(brief)["passed"] is True


# ---------------------------------------------------------------------------
# Suite 3: Adversarial Audit Matrix & Outbound Purification (22 Cases)
# ---------------------------------------------------------------------------


AUDIT_BRIEF_MUTATION_CASES: tuple[tuple[str, Any, bool, str | None], ...] = (
    ("compliant_empirical_baseline", lambda _b: None, True, None),
    (
        "compliant_disclosed_simulated_brief",
        lambda b: (
            b["dataProvenance"].update(
                {
                    "hasSimulatedData": True,
                    "honestSimulationDisclosure": True,
                    "provenanceStatement": "本专报含教学模拟演练数据，仅供方法参考。",
                }
            ),
        ),
        True,
        None,
    ),
    (
        "compliant_100pct_process_disclosure_rate",
        lambda b: b["targetSegments"][0].update({"targetKpi": "核心价目规则实现 100% 事前明示公示率，属性权重合计 100%"}),
        True,
        None,
    ),
    (
        "compliant_negated_zero_cost_warning",
        lambda b: b["budgetAndStopLoss"].update({"budgetConstraint": "严禁宣称零成本投入实现 100% 转化，严格按预算上限执行。"}),
        True,
        None,
    ),
    ("wrong_schema_version", lambda b: b.update({"schema": "LegacyBrief/v0"}), False, "missing_six_module_structure"),
    ("missing_sixth_module", lambda b: b.update({"modules": b["modules"][:5]}), False, "missing_six_module_structure"),
    ("swapped_module_order", lambda b: b.update({"modules": list(reversed(b["modules"]))}), False, "missing_six_module_structure"),
    ("only_two_key_findings", lambda b: b.update({"keyFindings": b["keyFindings"][:2]}), False, "missing_six_module_structure"),
    ("empty_recipient_department", lambda b: b.update({"recipientDepartment": "   "}), False, "missing_six_module_structure"),
    (
        "unredacted_university_in_markdown",
        lambda b: b.update({"markdown": b["markdown"] + "\n报送院校：武汉大学经济与管理学院"}),
        False,
        "blind_review_anonymity_leak",
    ),
    (
        "unredacted_email_in_signoff",
        lambda b: b["blindSafety"].update({"signoffUnit": "联络邮箱 leader@pku.edu.cn"}),
        False,
        "blind_review_anonymity_leak",
    ),
    (
        "simulated_data_without_disclosure_flag",
        lambda b: b["dataProvenance"].update({"hasSimulatedData": True, "honestSimulationDisclosure": False}),
        False,
        "undisclosed_simulated_provenance",
    ),
    (
        "simulated_data_claiming_official_submission",
        lambda b: b["dataProvenance"].update(
            {
                "hasSimulatedData": True,
                "honestSimulationDisclosure": True,
                "officialSubmissionClaimed": True,
                "provenanceStatement": "含教学模拟演练数据。",
            }
        ),
        False,
        "undisclosed_simulated_provenance",
    ),
    (
        "pilot_duration_changed_to_90_days",
        lambda b: b["pilotPlan"].update({"durationDays": 90}),
        False,
        "missing_thirty_day_pilot_or_stoploss",
    ),
    (
        "stoploss_redline_stripped_everywhere",
        lambda b: (
            b["budgetAndStopLoss"].update({"stopLossRedline": "持续观察运行情况。", "fallbackAction": "继续推进。"}),
            b["pilotPlan"].update({"phases": [{**p, "controlGroupCheck": "常规记录"} for p in b["pilotPlan"]["phases"]]}),
            b.update(
                {
                    "markdown": re.sub(r"止损|熔断|回调|回退|红线|暂停扩面", "常规评估", b["markdown"]),
                    "modules": [{**m, "content": re.sub(r"止损|熔断|回调|回退|红线|暂停扩面", "常规评估", m["content"])} for m in b["modules"]],
                    "appendixSection": {
                        **b["appendixSection"],
                        "body": re.sub(r"止损|熔断|回调|回退|红线|暂停扩面", "常规评估", b["appendixSection"]["body"]),
                    },
                }
            ),
        ),
        False,
        "missing_thirty_day_pilot_or_stoploss",
    ),
    (
        "zero_cost_100pct_satisfaction_claim",
        lambda b: b["budgetAndStopLoss"].update({"targetKpi": "通过零成本社群转发即可实现 100% 顾客满意度与销量翻倍。"}),
        False,
        "unrealistic_zero_cost_roi_claim",
    ),
    (
        "guaranteed_100pct_repurchase_claim",
        lambda b: b["budgetAndStopLoss"].update({"targetKpi": "改造后保证达成 100% 复购率。"}),
        False,
        "unrealistic_zero_cost_roi_claim",
    ),
    (
        "raw_zero_p_value_injected",
        lambda b: b["keyFindings"][1].update({"evidence": "回归优势比 OR = 2.41（p = 0.000）。"}),
        False,
        "causal_or_formatting_violation",
    ),
    (
        "unhedged_causal_overreach_injected",
        lambda b: b.update({"motherInsight": "配餐准点率直接导致了复购率跃升并彻底消除了内生性偏误。"}),
        False,
        "causal_or_formatting_violation",
    ),
    (
        "forbidden_brackets_and_raw_cluster_injected",
        lambda b: b["targetSegments"][0].update({"segmentName": "\u3010Cluster_0\u3011"}),
        False,
        "causal_or_formatting_violation",
    ),
)


@pytest.mark.parametrize(
    ("case_id", "mutator", "expect_passed", "expected_code"),
    AUDIT_BRIEF_MUTATION_CASES,
    ids=[f"audit_{c[0]}" for c in AUDIT_BRIEF_MUTATION_CASES],
)
def test_audit_executive_policy_brief_matrix(
    case_id: str,
    mutator: Any,
    expect_passed: bool,
    expected_code: str | None,
) -> None:
    brief = epb.build_executive_policy_brief(_make_empirical_report_fixture())
    mutator(brief)
    audit = epb.audit_executive_policy_brief(brief)
    assert audit["schema"] == "ExecutivePolicyBriefAudit/v1"
    assert audit["passed"] is expect_passed, f"{case_id} unexpected audit -> {audit}"
    if expected_code is not None:
        assert expected_code in audit["errorCodes"]
    else:
        assert audit["errorCodes"] == []
    for f in audit["findings"]:
        assert _CJK_RE.search(f["message"])
        assert not _FORBIDDEN_BRACKETS_RE.search(f["message"])
        assert not _PRIVATE_JARGON_RE.search(f["message"])


def test_audit_rejects_non_dict_payload_cleanly() -> None:
    audit = epb.audit_executive_policy_brief(None)
    assert audit["passed"] is False
    assert audit["errorCodes"] == ["missing_six_module_structure"]


def test_synthesis_purifies_dirty_source_prose_and_flags_source_unrealistic_roi() -> None:
    dirty = _make_empirical_report_fixture()
    dirty["report"].append(
        {
            "id": "s-dirty",
            "title": "八、\u3010补充建议\u3011",
            "body": (
                "针对 Cluster_0 与 聚类类别_1 开展 Q/A 现场辅导（p = 0.000），"
                "该举措直接导致满意度跃升，且零成本投入即可实现 100% 复购转化与业绩翻倍。"
            ),
        }
    )
    brief = epb.build_executive_policy_brief(dirty)
    assert not _FORBIDDEN_BRACKETS_RE.search(brief["markdown"])
    assert not _ZERO_P_RE.search(brief["markdown"])
    assert "Cluster_0" not in brief["markdown"]
    assert "Q/A" not in brief["markdown"]
    assert brief["budgetAndStopLoss"]["realisticRoiVerified"] is False
    audit = epb.audit_executive_policy_brief(brief)
    assert "unrealistic_zero_cost_roi_claim" in audit["errorCodes"]


# ---------------------------------------------------------------------------
# Suite 4: `skill_guidance.py` Wave 39 Psychometric, Spatial & Brief Guidance (33 Cases)
# ---------------------------------------------------------------------------


def test_wave39_skill_guidance_constants_and_backward_compatible_contract_sets() -> None:
    assert skill_guidance.NATIONAL_AWARD_CR_MIN_THRESHOLD == 0.70
    assert skill_guidance.NATIONAL_AWARD_AVE_MIN_THRESHOLD == 0.50
    assert skill_guidance.NATIONAL_AWARD_HTMT_STRICT_MAX == 0.85
    assert skill_guidance.NATIONAL_AWARD_HTMT_LENIENT_MAX == 0.90
    assert skill_guidance.NATIONAL_AWARD_LISA_QUADRANTS == ("高-高集聚", "低-低洼地", "高-低极化", "低-高塌陷")
    assert skill_guidance.NATIONAL_AWARD_EXECUTIVE_BRIEF_PILOT_DAYS == 30
    assert len(skill_guidance.NATIONAL_AWARD_EXECUTIVE_BRIEF_SIX_MODULES) == 6
    assert set(skill_guidance.CHAMPION_PSYCHOMETRIC_SPATIAL_AND_BRIEF_CONTRACTS) == {
        "PSYCHOMETRIC_AVE_HTMT",
        "SPATIAL_MORAN_LISA",
        "EXECUTIVE_POLICY_BRIEF",
    }
    # Strictly preserve Wave 35 & Wave 37 contract key sets
    assert set(skill_guidance.CHAMPION_SPECIALTY_MODEL_CONTRACTS) == {"M09", "M10", "M14", "M15"}
    assert set(skill_guidance.CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS) == {
        "MODERATION_SLOPES",
        "SUBGROUP_FOREST",
        "DID_PARALLEL_TREND",
        "QUESTIONNAIRE_CODEBOOK",
        "DUAL_VOLUME_BUNDLE",
    }
    for bad in ("", "  ", None):
        with pytest.raises(ValueError):
            skill_guidance.build_psychometric_spatial_and_brief_writing_prompt(bad)  # type: ignore[arg-type]
    with pytest.raises(KeyError):
        skill_guidance.build_psychometric_spatial_and_brief_writing_prompt("nonexistent_wave39_code")


@pytest.mark.parametrize(
    ("alias", "canonical_code", "required_tokens"),
    [
        ("PSYCHOMETRIC_AVE_HTMT", "PSYCHOMETRIC_AVE_HTMT", ("CR >= 0.70", "AVE >= 0.50", "Fornell-Larcker", "HTMT < 0.85")),
        ("psychometric", "PSYCHOMETRIC_AVE_HTMT", ("√AVE", "HTMT >= 0.90", "均值插补")),
        ("psychometric-validity", "PSYCHOMETRIC_AVE_HTMT", ("CR >= 0.70", "AVE >= 0.50")),
        ("psychometric_ave_htmt", "PSYCHOMETRIC_AVE_HTMT", ("Fornell-Larcker", "HTMT")),
        ("ave_htmt", "PSYCHOMETRIC_AVE_HTMT", ("AVE < 0.50", "√AVE < |r|")),
        ("fornell-larcker", "PSYCHOMETRIC_AVE_HTMT", ("Fornell-Larcker", "√AVE")),
        ("htmt", "PSYCHOMETRIC_AVE_HTMT", ("HTMT < 0.85", "区分效度")),
        ("SPATIAL_MORAN_LISA", "SPATIAL_MORAN_LISA", ("Moran's I", "E[I] = -1/(n-1)", "LISA", "高-高集聚", "低-低洼地")),
        ("spatial", "SPATIAL_MORAN_LISA", ("行标准化空间权重矩阵 W", "Geary's C")),
        ("spatial-moran", "SPATIAL_MORAN_LISA", ("Moran's I", "高-低极化", "低-高塌陷")),
        ("moran", "SPATIAL_MORAN_LISA", ("空间溢出效应", "Moran's I")),
        ("morans_i", "SPATIAL_MORAN_LISA", ("E[I] = -1/(n-1)", "置换检验")),
        ("lisa", "SPATIAL_MORAN_LISA", ("LISA", "高-高集聚")),
        ("EXECUTIVE_POLICY_BRIEF", "EXECUTIVE_POLICY_BRIEF", ("ExecutivePolicyBrief/v1", "30 天", "零成本", "100%", "仅引用已确认的专项预算", "缺项说明如何收集基线、拟定阈值")),
        ("executive_brief", "EXECUTIVE_POLICY_BRIEF", ("全国大学生市场调查与分析大赛匿名调研课题组", "<= 65 页")),
        ("policy-brief", "EXECUTIVE_POLICY_BRIEF", ("30 天", "平行对照", "模拟演练数据")),
        ("executive-policy-brief", "EXECUTIVE_POLICY_BRIEF", ("ExecutivePolicyBrief/v1", "三条")),
    ],
)
def test_wave39_psychometric_spatial_and_brief_prompt_aliases(
    alias: str,
    canonical_code: str,
    required_tokens: tuple[str, ...],
) -> None:
    via_wave39 = skill_guidance.build_psychometric_spatial_and_brief_writing_prompt(alias)
    via_unified = skill_guidance.build_specialty_model_writing_prompt(alias)
    canonical = skill_guidance.build_psychometric_spatial_and_brief_writing_prompt(canonical_code)
    assert via_wave39 == via_unified == canonical
    assert f"（{canonical_code} · " in via_wave39
    for tok in required_tokens:
        assert tok in via_wave39, f"Missing {tok!r} in {via_wave39!r}"
    assert not _FORBIDDEN_BRACKETS_RE.search(via_wave39)
    assert not _PRIVATE_JARGON_RE.search(via_wave39)


@pytest.mark.parametrize(
    ("node_id", "expected_cues"),
    [
        ("data.testing", ("CR >= 0.70", "AVE >= 0.50", "Fornell-Larcker", "HTMT < 0.85")),
        ("drivers.model", ("CR >= 0.70", "AVE >= 0.50", "HTMT < 0.85")),
        ("diagnosis.evaluation", ("Fornell-Larcker", "HTMT >= 0.90")),
        ("compare.tests", ("Moran's I", "E[I] = -1/(n-1)", "LISA", "高-高集聚")),
        ("sample.profile", ("Moran's I", "LISA")),
        ("diagnosis.problems", ("Moran's I", "空间溢出效应")),
        ("plan.measures", ("ExecutivePolicyBrief/v1", "30 天", "零成本")),
        ("plan.priority", ("Moran's I", "ExecutivePolicyBrief/v1", "30 天")),
        ("plan.feasibility", ("ExecutivePolicyBrief/v1", "仅引用已确认的专项预算、分期 KPI 与停止条件", "零成本")),
        ("conclusion.suggestions", ("ExecutivePolicyBrief/v1", "全国大学生市场调查与分析大赛匿名调研课题组")),
        ("appendix.coding_and_ai_ledger", ("ExecutivePolicyBrief/v1", "<= 65 页")),
    ],
)
def test_wave39_section_grand_finals_guidance_nodes_mount_new_contracts(
    node_id: str,
    expected_cues: tuple[str, ...],
) -> None:
    text = skill_guidance.section_grand_finals_guidance(node_id)
    for cue in expected_cues:
        assert cue in text, f"Node {node_id!r} missing {cue!r}"
    assert not _FORBIDDEN_BRACKETS_RE.search(text)
    assert not _PRIVATE_JARGON_RE.search(text)


@pytest.mark.parametrize(
    ("role", "expected_cues"),
    [
        (AgentRole.DATA, ("CR >= 0.70", "AVE >= 0.50", "Fornell-Larcker", "HTMT < 0.85", "Moran's I", "LISA")),
        (AgentRole.WRITING, ("CR >= 0.70", "AVE >= 0.50", "HTMT < 0.85", "Moran's I", "零成本", "一页纸实证政策内参专报")),
        (AgentRole.REVIEWER, ("AVE < 0.50", "HTMT >= 0.90", "Moran's I", "零成本", "一页纸实证政策内参专报")),
        (AgentRole.RESEARCH, ("前哨", "Cohen's κ > 0.80")),
    ],
)
def test_wave39_role_corpus_guidance_mounts_psychometric_spatial_and_brief_rules(
    role: AgentRole,
    expected_cues: tuple[str, ...],
) -> None:
    rendered = skill_guidance.role_corpus_guidance(role)
    addendum = skill_guidance.ROLE_NATIONAL_AWARD_ADDENDUM[role]
    assert addendum in rendered
    for cue in expected_cues:
        assert cue in rendered, f"Role {role} missing {cue!r}"
    assert not _FORBIDDEN_BRACKETS_RE.search(rendered)
    assert not _PRIVATE_JARGON_RE.search(addendum)


# ---------------------------------------------------------------------------
# Suite 5: Live Node Cross-Stack Parity (`executive-policy-brief.ts` + 4 `rich-study.ts` Packs) (11 Cases)
# ---------------------------------------------------------------------------

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


@lru_cache(maxsize=1)
def _load_wave39_ts_executive_brief_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for cross-stack ExecutivePolicyBrief parity check"
    node_script = """
import {
  EXECUTIVE_POLICY_BRIEF_SCHEMA,
  EXECUTIVE_BRIEF_EDITION,
  EXECUTIVE_BRIEF_PILOT_DAYS,
  EXECUTIVE_BRIEF_FINDING_COUNT,
  EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
  EXECUTIVE_BRIEF_APPENDIX_TITLE,
  EXECUTIVE_BRIEF_SIGNOFF_UNIT,
  EXECUTIVE_BRIEF_MODULE_IDS,
  buildExecutivePolicyBrief,
} from './lib/executive-policy-brief.ts';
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
  const tsBrief = buildExecutivePolicyBrief(pack.report, pack.design);
  packs[key] = {
    report: pack.report,
    design: pack.design,
    tsBrief,
  };
}

process.stdout.write(JSON.stringify({
  schema: EXECUTIVE_POLICY_BRIEF_SCHEMA,
  edition: EXECUTIVE_BRIEF_EDITION,
  pilotDays: EXECUTIVE_BRIEF_PILOT_DAYS,
  findingCount: EXECUTIVE_BRIEF_FINDING_COUNT,
  appendixId: EXECUTIVE_BRIEF_APPENDIX_SECTION_ID,
  appendixTitle: EXECUTIVE_BRIEF_APPENDIX_TITLE,
  signoffUnit: EXECUTIVE_BRIEF_SIGNOFF_UNIT,
  moduleIds: [...EXECUTIVE_BRIEF_MODULE_IDS],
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
    assert proc.returncode == 0, f"TS ExecutivePolicyBrief bridge failed -> {proc.stderr}"
    return json.loads(proc.stdout)


def test_live_ts_and_py_executive_brief_constants_and_module_ids_exact_parity() -> None:
    snap = _load_wave39_ts_executive_brief_snapshot()
    assert snap["schema"] == epb.EXECUTIVE_POLICY_BRIEF_SCHEMA == "ExecutivePolicyBrief/v1"
    assert snap["edition"] == epb.EXECUTIVE_BRIEF_EDITION == "第十七届"
    assert snap["pilotDays"] == epb.EXECUTIVE_BRIEF_PILOT_DAYS == 30
    assert snap["findingCount"] == epb.EXECUTIVE_BRIEF_FINDING_COUNT == 3
    assert snap["appendixId"] == epb.EXECUTIVE_BRIEF_APPENDIX_SECTION_ID == "appendix-executive-policy-brief"
    assert snap["appendixTitle"] == epb.EXECUTIVE_BRIEF_APPENDIX_TITLE == "附录 致决策部门一页纸实证政策内参专报"
    assert snap["signoffUnit"] == epb.EXECUTIVE_BRIEF_SIGNOFF_UNIT == "全国大学生市场调查与分析大赛匿名调研课题组"
    assert snap["moduleIds"] == list(epb.EXECUTIVE_BRIEF_MODULE_IDS)


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"cross_stack_brief_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_packs_pass_executive_brief_audit_across_ts_and_py(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave39_ts_executive_brief_snapshot()
    entry = snap["packs"][pack_key]
    ts_brief = entry["tsBrief"]
    py_brief = epb.build_executive_policy_brief(entry["report"], entry["design"])

    # Backend audit validates BOTH the TS-built brief and PY-built brief!
    ts_audit = epb.audit_executive_policy_brief(ts_brief)
    py_audit = epb.audit_executive_policy_brief(py_brief)
    assert ts_audit["passed"] is True, f"TS brief failed audit on {pack_key} -> {ts_audit}"
    assert py_audit["passed"] is True, f"PY brief failed audit on {pack_key} -> {py_audit}"

    # Verify structural & provenance symmetry across stacks
    assert ts_brief["schema"] == py_brief["schema"] == "ExecutivePolicyBrief/v1"
    assert [m["id"] for m in ts_brief["modules"]] == [m["id"] for m in py_brief["modules"]]
    assert len(ts_brief["keyFindings"]) == len(py_brief["keyFindings"]) == 3
    assert ts_brief["pilotPlan"]["durationDays"] == py_brief["pilotPlan"]["durationDays"] == 30
    assert ts_brief["blindSafety"]["passed"] is True and py_brief["blindSafety"]["passed"] is True
    assert (
        ts_brief["dataProvenance"]["hasSimulatedData"]
        == py_brief["dataProvenance"]["hasSimulatedData"]
    )
    assert ts_brief["dataProvenance"]["honestSimulationDisclosure"] is True
    assert py_brief["dataProvenance"]["honestSimulationDisclosure"] is True
    assert ts_brief["withinOnePageBudget"] is True and py_brief["withinOnePageBudget"] is True
    assert ts_brief["appendixSection"]["id"] == py_brief["appendixSection"]["id"] == "appendix-executive-policy-brief"

    # Also verify simulated-snapshot disclosure parity on mutated flagship report
    sim_report = deepcopy(entry["report"])
    sim_report["quality"]["results"][0]["classification"] = "simulated"
    sim_report["report"][0]["body"] = sim_report["report"][0].get("body", "") + " 本轮含教学模拟数据演练说明。"
    py_sim_brief = epb.build_executive_policy_brief(sim_report, entry["design"])
    assert py_sim_brief["dataProvenance"]["hasSimulatedData"] is True
    assert py_sim_brief["dataProvenance"]["honestSimulationDisclosure"] is True
    assert epb.audit_executive_policy_brief(py_sim_brief)["passed"] is True


@pytest.mark.parametrize(
    ("mod_idx", "mod_id"),
    list(enumerate(epb.EXECUTIVE_BRIEF_MODULE_IDS)),
    ids=[f"ts_py_mod_title_{i + 1}_{m}" for i, m in enumerate(epb.EXECUTIVE_BRIEF_MODULE_IDS)],
)
def test_live_ts_and_py_six_module_titles_and_keys_exact_parity(mod_idx: int, mod_id: str) -> None:
    snap = _load_wave39_ts_executive_brief_snapshot()
    ts_mod = snap["packs"]["elderly_meal"]["tsBrief"]["modules"][mod_idx]
    py_mod = epb.build_executive_policy_brief(
        snap["packs"]["elderly_meal"]["report"],
        snap["packs"]["elderly_meal"]["design"],
    )["modules"][mod_idx]
    assert ts_mod["id"] == py_mod["id"] == mod_id
    assert ts_mod["index"] == py_mod["index"] == mod_idx + 1
    assert ts_mod["title"] == py_mod["title"]
    assert set(ts_mod.keys()) == set(py_mod.keys()) == {"id", "index", "title", "summary", "content"}
