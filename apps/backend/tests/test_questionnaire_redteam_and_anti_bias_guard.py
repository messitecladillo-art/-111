"""Permanent CI guard #42 (CI-BE-42) for the 12-dimension national-award questionnaire anti-bias & red-team engine (Wave 34).

Comprehensively verifies across `multi_agent/questionnaire_rules.py`, `multi_agent/agents/survey_agent/survey_agent.py`,
and `multi_agent/agents/survey_agent/prompts/design_questionnaire.md`:
1. Exact 12 canonical rule codes (`QUESTIONNAIRE_REDTEAM_RULE_CODES`) aligned 1:1 with the frontend red-team engine:
   `blind_review_preamble_leak`, `pii_overcollection`, `double_barreled_stem`, `academic_jargon_in_stem`,
   `numeric_bracket_overlap`, `option_code_sequence_gap`, `scale_polarity_inversion`, `exposed_attention_trap_label`,
   `missing_attention_check`, `missing_or_late_screening`, `multi_choice_routing_or_exclusive_conflict`, `unpaired_kano_item`.
2. Zero false blockers/reviews on compliant `exampleQuestionnaire()` (`questionnaire-design/v1`) and full national-award
   compliant instruments (both `questions[]` and `SurveyAgent` `sections[]` shapes).
3. Exhaustive positive detection across 36 corpus-grounded flawed questionnaire patterns + 16 safe exemption controls.
4. End-to-end `SurveyAgent` tool & state integration (`check_questionnaire`, `audit_questionnaire_redteam`,
   `redteam_findings` attachment, deduplicated `sampling.bias_risks` fusion without input aliasing), prompt hygiene,
   malformed-input resilience, and strict `test_architecture.py` zero-cross-role-import compliance.
"""
from __future__ import annotations

import ast
from copy import deepcopy
from importlib.resources import files
from pathlib import Path
import re
from typing import Any

import pytest

from multi_agent.agents.contracts import RunStatus
from multi_agent.agents.survey_agent import SurveyAgent
from multi_agent.prompt_registry import build_messages, load_system_prompt
from multi_agent.questionnaire_rules import (
    QUESTIONNAIRE_REDTEAM_RULE_CODES,
    QUESTIONNAIRE_REDTEAM_SCHEMA,
    RULE_METADATA,
    audit_questionnaire_redteam,
)
from multi_agent.roles import AgentRole

EXPECTED_12_CODES = (
    "blind_review_preamble_leak",
    "pii_overcollection",
    "double_barreled_stem",
    "academic_jargon_in_stem",
    "numeric_bracket_overlap",
    "option_code_sequence_gap",
    "scale_polarity_inversion",
    "exposed_attention_trap_label",
    "missing_attention_check",
    "missing_or_late_screening",
    "multi_choice_routing_or_exclusive_conflict",
    "unpaired_kano_item",
)

_CHINESE_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_RAW_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
_ZERO_P_RE = re.compile(r"\bp\s*=\s*0(?:\.0+)?\b", re.IGNORECASE)
_CAUSAL_OVERREACH_RE = re.compile(r"直接导致|直接驱动|决定了")
_PRIVATE_JARGON_RE = re.compile(r"\b(?:ReAct|EpistemicGraph|BYOK)\b|Track\s*[12]", re.IGNORECASE)


def _make_question(
    qid: str,
    variable: str,
    text: str,
    *,
    qtype: str = "single",
    purpose: str = "research",
    analysis: str = "description",
    construct: str = "",
    source: str = "",
    choices: list[dict[str, str]] | None = None,
    min_val: int | None = None,
    max_val: int | None = None,
    min_label: str = "",
    max_label: str = "",
    reverse: bool = False,
    condition: dict[str, Any] | None = None,
) -> dict[str, Any]:
    return {
        "id": qid,
        "variable": variable,
        "text": text,
        "type": qtype,
        "required": False,
        "purpose": purpose,
        "researchQuestion": "核心研究子问题",
        "construct": construct,
        "analysis": analysis,
        "decisionUse": "支撑运营资源配置判断",
        "source": source,
        "choices": choices if choices is not None else ([{"code": "1", "label": "是"}, {"code": "2", "label": "否"}] if qtype in {"single", "multi"} else []),
        "min": min_val if min_val is not None else (1 if qtype == "likert" else None),
        "max": max_val if max_val is not None else (5 if qtype == "likert" else None),
        "minLabel": min_label or ("非常不满意" if qtype == "likert" else ""),
        "maxLabel": max_label or ("非常满意" if qtype == "likert" else ""),
        "reverse": reverse,
        "condition": condition,
    }


def _example_questionnaire_v1() -> dict[str, Any]:
    """Exact mirror of `exampleQuestionnaire()` in frozen `apps/frontend/lib/questionnaire.ts`."""
    return {
        "schema": "questionnaire-design/v1",
        "classification": "proposed",
        "title": "校园服务体验 · 教学问卷草稿",
        "objective": "了解使用环节的困难，为服务改进选择优先事项。",
        "population": "拟调查本校在校学生；具体校区与纳入条件待补充。",
        "geography": "",
        "period": "过去 30 天",
        "recruitment": "尚未确定招募渠道与抽样方案，不声称代表全体学生。",
        "introduction": (
            "【教学示例，发放前请改写】本调查拟了解校园服务使用体验。参与自愿，可跳过不愿回答的问题或随时退出。"
            "预计时长、数据用途、保存期限及咨询渠道待研究团队补充。请勿填写姓名、学号和联系方式。"
        ),
        "pilotNotes": "",
        "questions": [
            _make_question(
                "demo-screen",
                "USED",
                "过去 30 天，您是否使用过本项目所研究的校园服务？",
                qtype="single",
                purpose="screening",
                analysis="routing",
                choices=[{"code": "1", "label": "使用过"}, {"code": "0", "label": "未使用过"}],
            ),
            _make_question(
                "demo-experience",
                "CLARITY",
                "回想过去 30 天最近一次使用，办理步骤对您来说有多清楚？",
                qtype="likert",
                purpose="research",
                construct="流程清晰度",
                source="自编教学题，尚未经认知访谈、预试或效度验证。",
                min_label="完全不清楚",
                max_label="非常清楚",
                condition={"questionId": "demo-screen", "codes": ["1"]},
            ),
            _make_question(
                "demo-open",
                "SUGGESTION",
                "若愿意，请描述您最近一次办理时遇到的一个具体困难。",
                qtype="text",
                purpose="research",
                analysis="coding",
                condition={"questionId": "demo-screen", "codes": ["1"]},
            ),
        ],
    }


def _national_award_gold_questionnaire() -> dict[str, Any]:
    kano_choices = [
        {"code": "1", "label": "很满意"},
        {"code": "2", "label": "理应如此"},
        {"code": "3", "label": "无所谓"},
        {"code": "4", "label": "可以忍受"},
        {"code": "5", "label": "很不满意"},
    ]
    likert_items = [
        _make_question(
            f"q-likert-{i}",
            f"SAT_{i}",
            stem,
            qtype="likert",
            purpose="research",
            analysis="measurement",
            construct="适老服务感知",
            source="改编自社区养老服务评价研究并经预调研净化",
            condition={"questionId": "q-screen-1", "codes": ["1"]},
        )
        for i, stem in enumerate(
            [
                "从住处步行前往最近助餐点的路程耗时在可接受范围内。",
                "助餐点取餐窗口的无障碍坡道与扶手设置方便长者通行。",
                "每日公示的菜品低盐低糖营养搭配符合我的饮食习惯。",
                "热链保温餐盒送达时的餐食温度稳定适口。",
                "助餐点工作人员在点餐结算时的讲解清晰耐心。",
                "刷卡或人脸核验补贴金额的结算明细公开透明。",
                "雨雪天气下社区移动送餐接驳服务的响应较为及时。",
                "未来三个月我愿意继续在该社区助餐点规律就餐。",
            ],
            start=1,
        )
    ]
    return {
        "schema": "questionnaire-design/v1",
        "classification": "proposed",
        "title": "县域社区老年助餐服务体验与需求调查问卷",
        "objective": "识别影响长者持续使用社区助餐服务的可达性与菜品关键约束",
        "population": "县城建成区 60 周岁及以上常住居民",
        "geography": "样本县主城街道",
        "period": "过去 6 个月",
        "recruitment": "三阶段分层抽样拦截与入户辅助访问",
        "introduction": (
            "您好！我们是某高校市场调研团队，正在开展社区老年助餐服务现状调查。"
            "本问卷所说的社区助餐，是指街道长者食堂堂食及社区集中配送助餐点服务。"
            "调查严格遵循统计保密原则，全程匿名，无需填写您的姓名、手机号码或门牌房号，"
            "答案无对错之分，预计耗时 4 分钟，感谢您的支持！"
        ),
        "pilotNotes": "拟开展 50 份预调查核验题干理解度与信度。",
        "questions": [
            _make_question(
                "q-screen-1",
                "S1_USED",
                "过去半年内，您本人是否了解或体验过所在街道的社区老年助餐服务？",
                qtype="single",
                purpose="screening",
                analysis="routing",
                choices=[
                    {"code": "1", "label": "使用过助餐堂食或送餐"},
                    {"code": "2", "label": "听说过但尚未使用"},
                    {"code": "3", "label": "完全不了解"},
                ],
            ),
            *likert_items[:4],
            _make_question(
                "q-attn",
                "ATTN_1",
                "为核验答卷认真程度，本题为注意力检测，请直接选择“4”。",
                qtype="likert",
                purpose="research",
                analysis="measurement",
                construct="注意力质控",
                source="调研质控规范项",
            ),
            *likert_items[4:],
            _make_question(
                "q-kano-1a",
                "K1A",
                "如果社区助餐点提供每日菜品盐油含量智能屏显功能，您的感受是？",
                qtype="single",
                purpose="research",
                construct="KANO功能需求",
                choices=deepcopy(kano_choices),
            ),
            _make_question(
                "q-kano-1b",
                "K1B",
                "如果社区助餐点不提供每日菜品盐油含量智能屏显功能，您的感受是？",
                qtype="single",
                purpose="research",
                construct="KANO功能需求",
                choices=deepcopy(kano_choices),
            ),
            _make_question(
                "q-multi-barrier",
                "BARRIER",
                "您在选择助餐点时最关注哪些因素？（最多选 3 项，末项与其他选项互斥）",
                qtype="multi",
                purpose="research",
                choices=[
                    {"code": "1", "label": "步行距离远近"},
                    {"code": "2", "label": "单餐自付价格"},
                    {"code": "3", "label": "菜品软烂少盐"},
                    {"code": "4", "label": "以上均无（与其他选项互斥）"},
                ],
            ),
            _make_question("q-height", "HEIGHT_CM", "您的身高约为多少厘米？", qtype="number", purpose="background", min_val=120, max_val=210),
            _make_question("q-weight", "WEIGHT_KG", "您的体重约为多少千克？", qtype="number", purpose="background", min_val=30, max_val=150),
            _make_question(
                "q-age",
                "DEMO_AGE",
                "您的周岁年龄属于以下哪个区间？",
                qtype="single",
                purpose="background",
                choices=[
                    {"code": "1", "label": "60-69岁"},
                    {"code": "2", "label": "70-74岁"},
                    {"code": "3", "label": "75-79岁"},
                    {"code": "4", "label": "80岁及以上"},
                ],
            ),
            _make_question(
                "q-income",
                "DEMO_INCOME",
                "您个人月均可支配收入属于以下哪个区间？",
                qtype="single",
                purpose="background",
                choices=[
                    {"code": "1", "label": "2000元及以下"},
                    {"code": "2", "label": "2001-4000元"},
                    {"code": "3", "label": "4001-6000元"},
                    {"code": "4", "label": "6001元及以上"},
                ],
            ),
        ],
    }


def _assert_report_prose_hygiene(report: dict[str, Any]) -> None:
    assert report["schema"] == QUESTIONNAIRE_REDTEAM_SCHEMA
    assert report["ok"] is True
    assert tuple(report["ruleCodes"]) == EXPECTED_12_CODES
    for item in report["findings"]:
        assert item["code"] in EXPECTED_12_CODES
        assert item["level"] in {"blocker", "warning"}
        assert item["severity"] in {"error", "warn"}
        for key in ("title", "message", "remediation", "suggestion"):
            val = item[key]
            assert isinstance(val, str) and _CHINESE_RE.search(val), f"{item['code']}.{key} must be Chinese"
            assert not _FORBIDDEN_BRACKETS_RE.search(val), f"Forbidden brackets in {item['code']}.{key}: {val}"
            assert "**" not in val, f"Raw markdown bold in {item['code']}.{key}: {val}"
            assert not _RAW_HEX_COLOR_RE.search(val), f"Raw hex color in {item['code']}.{key}: {val}"
            assert not _ZERO_P_RE.search(val), f"Zero p-value in {item['code']}.{key}: {val}"
            assert not _CAUSAL_OVERREACH_RE.search(val), f"Causal overreach in {item['code']}.{key}: {val}"
            assert not _PRIVATE_JARGON_RE.search(val), f"Private jargon in {item['code']}.{key}: {val}"


# ===========================================================================
# 1. Canonical 12-Rule Registry & Compliant Zero-Blocker Baselines (4 cases)
# ===========================================================================


def test_canonical_12_rule_codes_and_metadata_purity():
    assert QUESTIONNAIRE_REDTEAM_RULE_CODES == EXPECTED_12_CODES
    assert len(QUESTIONNAIRE_REDTEAM_RULE_CODES) == 12
    assert set(RULE_METADATA.keys()) == set(EXPECTED_12_CODES)
    for code, meta in RULE_METADATA.items():
        assert meta["level"] in {"blocker", "warning"}
        assert meta["severity"] == ("error" if meta["level"] == "blocker" else "warn")
        for field in ("title", "remediation"):
            txt = meta[field]
            assert _CHINESE_RE.search(txt), f"{code}.{field} must be pure Chinese"
            assert not _FORBIDDEN_BRACKETS_RE.search(txt)
            assert "**" not in txt
            assert not _CAUSAL_OVERREACH_RE.search(txt)


@pytest.mark.parametrize(
    ("case_id", "factory"),
    [
        ("frontend_example_questionnaire_zero_blocker", _example_questionnaire_v1),
        ("national_award_gold_full_questionnaire_zero_findings", _national_award_gold_questionnaire),
        (
            "survey_agent_sections_proposal_shape_zero_findings",
            lambda: {
                "title": "社区生鲜自提柜消费体验调查问卷",
                "introduction": "您好！我们是大学生调研团队，开展匿名学术统计调查，无需填写姓名与手机号，预计耗时 3 分钟。",
                "sections": [
                    {
                        "title": "第一部分：前置甄别",
                        "questions": [
                            {
                                "id": "Q1",
                                "text": "过去三个月您是否使用过社区生鲜冷链自提柜？",
                                "type": "single",
                                "purpose": "甄别目标受访者",
                                "options": ["A. 使用过", "B. 未使用过"],
                            }
                        ],
                    },
                    {
                        "title": "第二部分：使用评价与人口背景",
                        "questions": [
                            {
                                "id": "Q2",
                                "text": "自提柜扫码开箱响应速度能满足我的取件需求。",
                                "type": "likert",
                                "purpose": "核心构念测量",
                                "minLabel": "非常不同意",
                                "maxLabel": "非常同意",
                            },
                            {
                                "id": "Q3",
                                "text": "您的最高受教育程度是？",
                                "type": "single",
                                "purpose": "人口统计背景",
                                "options": ["A. 高中及以下", "B. 大专", "C. 本科", "D. 硕士及以上"],
                            },
                        ],
                    },
                ],
            },
        ),
    ],
)
def test_compliant_questionnaires_pass_with_perfect_score_and_zero_blockers(case_id: str, factory):
    report = audit_questionnaire_redteam(factory())
    _assert_report_prose_hygiene(report)
    assert report["passed"] is True, f"[{case_id}] unexpected blockers: {report['findings']}"
    assert report["summary"]["blockers"] == 0
    assert report["findings"] == [], f"[{case_id}] unexpected findings: {report['findings']}"
    assert report["score"] == 100


# ===========================================================================
# 2. All 12 Red-Team Rules — Positive Corpus Flaw Detection Matrix (36 cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code", "expected_level"),
    [
        # Rule 1: blind_review_preamble_leak (4)
        (
            "r01_preamble_concrete_university_leak",
            lambda d: d.update(introduction="您好！我们是浙江工商大学统计与数学学院调研团队，感谢参与匿名调查。"),
            "blind_review_preamble_leak",
            "blocker",
        ),
        (
            "r01_preamble_graduate_cohort_leak",
            lambda d: d.update(introduction="您好！我们是2023级硕士研究生调研团队，正在开展社区服务研究。"),
            "blind_review_preamble_leak",
            "blocker",
        ),
        (
            "r01_title_stale_competition_cup_leak",
            lambda d: d.update(title="正大杯第十六届全国大学生市场调查参赛问卷"),
            "blind_review_preamble_leak",
            "blocker",
        ),
        (
            "r01_question_asks_respondent_school_blank",
            lambda d: d["questions"].append(
                _make_question("q-sch", "SCHOOL_NAME", "请问您所在高校或学院名称：________", qtype="text", purpose="background")
            ),
            "blind_review_preamble_leak",
            "blocker",
        ),
        # Rule 2: pii_overcollection (4)
        (
            "r02_question_solicits_real_name",
            lambda d: d["questions"].append(
                _make_question("q-name", "RESP_NAME", "请问您的真实姓名是？", qtype="text", purpose="background")
            ),
            "pii_overcollection",
            "blocker",
        ),
        (
            "r02_question_solicits_phone_and_id_card",
            lambda d: d["questions"].append(
                _make_question("q-phone", "PHONE_ID", "请填写您的手机号码与身份证号码以便回访核对：", qtype="text", purpose="background")
            ),
            "pii_overcollection",
            "blocker",
        ),
        (
            "r02_question_solicits_exact_room_and_door_number",
            lambda d: d["questions"].append(
                _make_question("q-room", "ROOM_NO", "请填写您所居住的社区楼栋房间号与详细家庭住址：", qtype="text", purpose="background")
            ),
            "pii_overcollection",
            "blocker",
        ),
        (
            "r02_question_solicits_proxy_staff_signature",
            lambda d: d["questions"].append(
                _make_question("q-proxy", "STAFF_SIGN", "若由护工协助作答，请填写代填员工姓名与工号：", qtype="text", purpose="background")
            ),
            "pii_overcollection",
            "blocker",
        ),
        # Rule 3: double_barreled_stem (3)
        (
            "r03_likert_price_and_packaging_bundled",
            lambda d: d["questions"][1].update(text="您对社区食堂餐食价格和外带包装的满意度如何？"),
            "double_barreled_stem",
            "warning",
        ),
        (
            "r03_likert_curriculum_and_faculty_bundled",
            lambda d: d["questions"][1].update(text="您对本实训课程设置与授课师资水平的同意程度如何？"),
            "double_barreled_stem",
            "warning",
        ),
        (
            "r03_likert_ji_you_two_constructs_bundled",
            lambda d: d["questions"][1].update(text="小程序界面既美观清晰又售后退款到账迅速。"),
            "double_barreled_stem",
            "warning",
        ),
        # Rule 4: academic_jargon_in_stem (4)
        (
            "r04_utaut_pu_peou_in_respondent_stem",
            lambda d: d["questions"][1].update(text="基于 UTAUT 框架，请给该小程序的 PU 与 PEOU 水平打分。"),
            "academic_jargon_in_stem",
            "warning",
        ),
        (
            "r04_servperf_fsqca_shap_rmsea_in_stem",
            lambda d: d["questions"][1].update(text="在 SERVPERF 维度下，您认为该指标是否构成 fsQCA 核心条件？"),
            "academic_jargon_in_stem",
            "warning",
        ),
        (
            "r04_untranslated_chinese_psychometric_jargon_in_stem",
            lambda d: d["questions"][1].update(text="使用该服务显著增强了我的感知行为控制并降低共同方法偏差。"),
            "academic_jargon_in_stem",
            "warning",
        ),
        (
            "r04_direct_bmi_bracket_without_height_weight_items",
            lambda d: d["questions"].append(
                _make_question(
                    "q-bmi",
                    "BMI_GROUP",
                    "请问您的身体质量指数 BMI 属于以下哪一档？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "18.4及以下"},
                        {"code": "2", "label": "18.5-23.9"},
                        {"code": "3", "label": "24.0及以上"},
                    ],
                )
            ),
            "academic_jargon_in_stem",
            "warning",
        ),
        # Rule 5: numeric_bracket_overlap (3)
        (
            "r05_closed_endpoint_age_overlap_20_30_and_30_40",
            lambda d: d["questions"].append(
                _make_question(
                    "q-age-bad",
                    "AGE_BAD",
                    "您的年龄区间是？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "20-30岁"},
                        {"code": "2", "label": "30-40岁"},
                        {"code": "3", "label": "41岁及以上"},
                    ],
                )
            ),
            "numeric_bracket_overlap",
            "blocker",
        ),
        (
            "r05_income_4001_8000_vs_4000_and_above_containment_clash",
            lambda d: d["questions"].append(
                _make_question(
                    "q-inc-bad",
                    "INC_BAD",
                    "您的月可支配收入是？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "2000元及以下"},
                        {"code": "2", "label": "2001-4000元"},
                        {"code": "3", "label": "4001-8000元"},
                        {"code": "4", "label": "4000元及以上"},
                    ],
                )
            ),
            "numeric_bracket_overlap",
            "blocker",
        ),
        (
            "r05_duration_3_months_under_vs_1_year_under_overlap",
            lambda d: d["questions"].append(
                _make_question(
                    "q-tenure-bad",
                    "TENURE_BAD",
                    "您使用该服务的时间长度是？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "3个月以下"},
                        {"code": "2", "label": "1年以下"},
                        {"code": "3", "label": "1年及以上"},
                    ],
                )
            ),
            "numeric_bracket_overlap",
            "blocker",
        ),
        # Rule 6: option_code_sequence_gap (3)
        (
            "r06_letter_choice_codes_skip_c",
            lambda d: d["questions"].append(
                _make_question(
                    "q-gap-letter",
                    "CHANNEL",
                    "您常通过哪种渠道了解社区通知？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "A", "label": "社区公告栏"},
                        {"code": "B", "label": "业主微信群"},
                        {"code": "D", "label": "网格员上门"},
                    ],
                )
            ),
            "option_code_sequence_gap",
            "warning",
        ),
        (
            "r06_numeric_choice_codes_skip_3",
            lambda d: d["questions"].append(
                _make_question(
                    "q-gap-num",
                    "FREQ",
                    "您每周堂食次数是？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "1-2次"},
                        {"code": "2", "label": "3-4次"},
                        {"code": "4", "label": "5次及以上"},
                    ],
                )
            ),
            "option_code_sequence_gap",
            "warning",
        ),
        (
            "r06_label_embedded_letter_prefix_gap_in_options",
            lambda d: d["questions"].append(
                _make_question(
                    "q-gap-lbl",
                    "PAY_MODE",
                    "您常用的结算方式是？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "A. 社保卡刷卡"},
                        {"code": "2", "label": "B. 手机扫码"},
                        {"code": "3", "label": "E. 现金支付"},
                    ],
                )
            ),
            "option_code_sequence_gap",
            "warning",
        ),
        # Rule 7: scale_polarity_inversion (3)
        (
            "r07_likert_min_positive_max_negative_inverted",
            lambda d: d["questions"][1].update(minLabel="非常满意", maxLabel="非常不满意"),
            "scale_polarity_inversion",
            "blocker",
        ),
        (
            "r07_single_choice_comparative_before_positive_misordered",
            lambda d: d["questions"].append(
                _make_question(
                    "q-sat-order",
                    "SAT_ORDER",
                    "您对社区环境卫生的总体评价是？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "较满意"},
                        {"code": "2", "label": "满意"},
                        {"code": "3", "label": "不太满意"},
                        {"code": "4", "label": "不满意"},
                    ],
                )
            ),
            "scale_polarity_inversion",
            "blocker",
        ),
        (
            "r07_likert_unipolar_both_anchors_positive",
            lambda d: d["questions"][1].update(minLabel="比较满意", maxLabel="非常满意"),
            "scale_polarity_inversion",
            "blocker",
        ),
        # Rule 8: exposed_attention_trap_label (2)
        (
            "r08_stem_explicitly_prints_trap_item_label",
            lambda d: d["questions"].append(
                _make_question(
                    "q-trap-1",
                    "TRAP_FINGER",
                    "（陷阱题）正常情况下成年人一共有多少根手指？",
                    qtype="single",
                    purpose="research",
                    choices=[{"code": "1", "label": "5根"}, {"code": "2", "label": "10根"}],
                )
            ),
            "exposed_attention_trap_label",
            "blocker",
        ),
        (
            "r08_stem_explicitly_prints_lie_detector_label",
            lambda d: d["questions"].append(
                _make_question("q-trap-2", "LIE_1", "测谎题：本题请直接选择非常清楚。", qtype="likert", purpose="research")
            ),
            "exposed_attention_trap_label",
            "blocker",
        ),
        # Rule 9: missing_attention_check (2)
        (
            "r09_eight_likert_items_without_any_attention_check",
            lambda d: d["questions"].extend(
                [
                    _make_question(f"q-lk-{k}", f"LK_{k}", f"服务环节第 {k} 项体验顺畅清晰。", qtype="likert", purpose="research")
                    for k in range(2, 9)
                ]
            ),
            "missing_attention_check",
            "warning",
        ),
        (
            "r09_ten_likert_items_without_attention_check",
            lambda d: d["questions"].extend(
                [
                    _make_question(f"q-lk10-{k}", f"LK10_{k}", f"社区助餐第 {k} 项菜品分量充足。", qtype="likert", purpose="research")
                    for k in range(2, 11)
                ]
            ),
            "missing_attention_check",
            "warning",
        ),
        # Rule 10: missing_or_late_screening (2)
        (
            "r10_five_research_items_with_zero_screening_questions",
            lambda d: d.update(
                questions=[
                    _make_question(f"q-res-{k}", f"RES_{k}", f"过去一个月第 {k} 项体验评价如何？", qtype="likert", purpose="research")
                    for k in range(1, 6)
                ]
            ),
            "missing_or_late_screening",
            "warning",
        ),
        (
            "r10_screening_question_placed_after_research_scale_items",
            lambda d: d.update(
                questions=[
                    d["questions"][1],
                    d["questions"][2],
                    d["questions"][0],
                ]
            ),
            "missing_or_late_screening",
            "warning",
        ),
        # Rule 11: multi_choice_routing_or_exclusive_conflict (3)
        (
            "r11_condition_points_to_multi_choice_parent",
            lambda d: (
                d["questions"].insert(
                    1,
                    _make_question(
                        "q-multi-parent",
                        "MULTI_SRC",
                        "您使用过哪些窗口？（可多选）",
                        qtype="multi",
                        purpose="research",
                        choices=[{"code": "1", "label": "一号窗口"}, {"code": "2", "label": "二号窗口"}],
                    ),
                ),
                d["questions"][2].update(condition={"questionId": "q-multi-parent", "codes": ["1"]}),
            ),
            "multi_choice_routing_or_exclusive_conflict",
            "blocker",
        ),
        (
            "r11_multi_choice_mixes_unmarked_none_of_above_option",
            lambda d: d["questions"].append(
                _make_question(
                    "q-multi-none",
                    "OBSTACLE",
                    "您目前面临哪些就餐困难？（限选 3 项）",
                    qtype="multi",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "路途较远"},
                        {"code": "2", "label": "菜价偏高"},
                        {"code": "3", "label": "以上均无"},
                    ],
                )
            ),
            "multi_choice_routing_or_exclusive_conflict",
            "blocker",
        ),
        (
            "r11_multi_choice_options_carry_conflicting_jump_targets",
            lambda d: d["questions"].append(
                _make_question(
                    "q-multi-jump",
                    "JUMP_CONFLICT",
                    "您购买过以下哪些品类？（可多选）",
                    qtype="multi",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "堂食套餐（跳至第5题）"},
                        {"code": "2", "label": "上门送餐（跳至第8题）"},
                    ],
                )
            ),
            "multi_choice_routing_or_exclusive_conflict",
            "blocker",
        ),
        # Rule 12: unpaired_kano_item (3)
        (
            "r12_single_positive_kano_item_missing_negative_pair",
            lambda d: d["questions"].append(
                _make_question(
                    "q-kano-lone",
                    "KANO_1A",
                    "如果食堂提供无糖粗粮专窗，您的感受是？",
                    qtype="single",
                    purpose="research",
                    construct="KANO属性",
                    choices=[
                        {"code": "1", "label": "很满意"},
                        {"code": "2", "label": "理应如此"},
                        {"code": "3", "label": "无所谓"},
                        {"code": "4", "label": "可以忍受"},
                        {"code": "5", "label": "很不满意"},
                    ],
                )
            ),
            "unpaired_kano_item",
            "blocker",
        ),
        (
            "r12_paired_kano_items_using_wrong_agreement_anchors",
            lambda d: d["questions"].extend(
                [
                    _make_question(
                        "q-kano-bad-a",
                        "K2A",
                        "如果具备送餐保温追踪，您的态度是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO模型",
                        choices=[
                            {"code": "1", "label": "非常不同意"},
                            {"code": "2", "label": "不同意"},
                            {"code": "3", "label": "一般"},
                            {"code": "4", "label": "同意"},
                            {"code": "5", "label": "非常同意"},
                        ],
                    ),
                    _make_question(
                        "q-kano-bad-b",
                        "K2B",
                        "如果不具备送餐保温追踪，您的态度是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO模型",
                        choices=[
                            {"code": "1", "label": "非常不同意"},
                            {"code": "2", "label": "不同意"},
                            {"code": "3", "label": "一般"},
                            {"code": "4", "label": "同意"},
                            {"code": "5", "label": "非常同意"},
                        ],
                    ),
                ]
            ),
            "unpaired_kano_item",
            "blocker",
        ),
        (
            "r12_kano_two_positive_and_one_negative_unbalanced",
            lambda d: d["questions"].extend(
                [
                    _make_question(
                        "q-k3a",
                        "K3A",
                        "如果提供语音播报菜单，您的感受是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO需求",
                        choices=[
                            {"code": "1", "label": "我很喜欢"},
                            {"code": "2", "label": "理应如此"},
                            {"code": "3", "label": "无所谓"},
                            {"code": "4", "label": "可以忍受"},
                            {"code": "5", "label": "我很不喜欢"},
                        ],
                    ),
                    _make_question(
                        "q-k3b",
                        "K3B",
                        "如果不提供语音播报菜单，您的感受是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO需求",
                        choices=[
                            {"code": "1", "label": "我很喜欢"},
                            {"code": "2", "label": "理应如此"},
                            {"code": "3", "label": "无所谓"},
                            {"code": "4", "label": "可以忍受"},
                            {"code": "5", "label": "我很不喜欢"},
                        ],
                    ),
                    _make_question(
                        "q-k4a",
                        "K4A",
                        "如果提供节气药膳汤品，您的感受是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO需求",
                        choices=[
                            {"code": "1", "label": "我很喜欢"},
                            {"code": "2", "label": "理应如此"},
                            {"code": "3", "label": "无所谓"},
                            {"code": "4", "label": "可以忍受"},
                            {"code": "5", "label": "我很不喜欢"},
                        ],
                    ),
                ]
            ),
            "unpaired_kano_item",
            "blocker",
        ),
    ],
)
def test_all_12_redteam_rules_detect_corpus_flaws(
    case_id: str,
    mutator,
    expected_code: str,
    expected_level: str,
):
    draft = _example_questionnaire_v1()
    # Clear condition when reordering in r10_screening_question_placed_after_research_scale_items
    mutator(draft)
    report = audit_questionnaire_redteam(draft)
    _assert_report_prose_hygiene(report)
    by_code = {f["code"]: f for f in report["findings"]}
    assert expected_code in by_code, f"[{case_id}] expected {expected_code}, got {list(by_code)}"
    assert by_code[expected_code]["level"] == expected_level
    if expected_level == "blocker":
        assert report["passed"] is False
        assert report["summary"]["blockers"] >= 1


# ===========================================================================
# 3. Safe Academic Exemption & Precision Boundary Matrix (15 cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "absent_codes"),
    [
        (
            "safe_anonymized_school_labels_allowed",
            lambda d: d.update(
                introduction="您好！我们是某高校大学生调研团队，面向某某大学及武汉市大学生开展匿名问卷，无需填写学校名称。"
            ),
            {"blind_review_preamble_leak", "pii_overcollection"},
        ),
        (
            "safe_education_degree_choices_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-edu",
                    "EDU",
                    "您的最高学历层次是？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "高中及以下"},
                        {"code": "2", "label": "大专"},
                        {"code": "3", "label": "本科"},
                        {"code": "4", "label": "硕士及以上"},
                    ],
                )
            ),
            {"blind_review_preamble_leak"},
        ),
        (
            "safe_privacy_reassurance_in_preamble_and_stem_allowed",
            lambda d: d.update(
                introduction="本问卷严格匿名，无需填写您的真实姓名、身份证号、手机号码、学号或详细家庭住址。"
            ),
            {"pii_overcollection", "blind_review_preamble_leak"},
        ),
        (
            "safe_standard_nps_friends_colleagues_family_stem_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-nps",
                    "NPS_SCORE",
                    "基于您的真实体验，您有多大可能性向身边的朋友、同事或家人推荐该校园服务？",
                    qtype="likert",
                    purpose="research",
                    min_val=0,
                    max_val=10,
                    min_label="完全不可能",
                    max_label="极有可能",
                )
            ),
            {"double_barreled_stem", "scale_polarity_inversion"},
        ),
        (
            "safe_online_offline_seamless_switch_single_concept_allowed",
            lambda d: d["questions"][1].update(text="线上与线下预约凭证核验衔接顺畅清晰。"),
            {"double_barreled_stem"},
        ),
        (
            "safe_researcher_construct_and_source_metadata_with_plain_stem_allowed",
            lambda d: d["questions"][1].update(
                construct="UTAUT 绩效期望 PU",
                source="改编自 Venkatesh UTAUT2 与 SERVPERF 量表",
                text="使用该自助终端办理业务能够缩短我的排队等待时间。",
            ),
            {"academic_jargon_in_stem"},
        ),
        (
            "safe_bmi_reference_when_raw_height_and_weight_collected_allowed",
            lambda d: d["questions"].extend(
                [
                    _make_question("q-h", "HEIGHT", "您的身高（厘米）是？", qtype="number", purpose="background"),
                    _make_question("q-w", "WEIGHT", "您的体重（千克）是？", qtype="number", purpose="background"),
                    _make_question("q-b", "BMI_NOTE", "您是否关注自身体质指数健康管理？", qtype="single", purpose="research"),
                ]
            ),
            {"academic_jargon_in_stem"},
        ),
        (
            "safe_explicit_half_open_exclusion_brackets_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-inc-halfopen",
                    "INC_HALF",
                    "您的月生活费区间是？",
                    qtype="single",
                    purpose="background",
                    choices=[
                        {"code": "1", "label": "1500元以下（不包含1500）"},
                        {"code": "2", "label": "1500-2500元（不包含2500）"},
                        {"code": "3", "label": "2500元及以上"},
                    ],
                )
            ),
            {"numeric_bracket_overlap"},
        ),
        (
            "safe_math_half_open_interval_notation_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-math-iv",
                    "WAIT_MIN",
                    "单次排队分钟数区间：",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "[0, 10)"},
                        {"code": "2", "label": "[10, 20)"},
                        {"code": "3", "label": "[20, 60]"},
                    ],
                )
            ),
            {"numeric_bracket_overlap"},
        ),
        (
            "safe_sentinel_99_refusal_code_after_sequential_codes_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-sentinel",
                    "AWARE",
                    "您通过何种方式获知补贴标准？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "街道宣传栏"},
                        {"code": "2", "label": "社区网格群"},
                        {"code": "3", "label": "亲友告知"},
                        {"code": "99", "label": "记不清楚"},
                    ],
                )
            ),
            {"option_code_sequence_gap"},
        ),
        (
            "safe_seven_point_strictly_increasing_attitude_choices_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-7pt",
                    "SAT_7PT",
                    "您对窗口办理效率的整体态度是？",
                    qtype="single",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "非常不满意"},
                        {"code": "2", "label": "不满意"},
                        {"code": "3", "label": "比较不满意"},
                        {"code": "4", "label": "一般"},
                        {"code": "5", "label": "比较满意"},
                        {"code": "6", "label": "满意"},
                        {"code": "7", "label": "非常满意"},
                    ],
                )
            ),
            {"scale_polarity_inversion"},
        ),
        (
            "safe_eight_likerts_with_stealth_instruction_attention_check_allowed",
            lambda d: d["questions"].extend(
                [
                    *[
                        _make_question(f"q-ok-lk-{k}", f"OK_LK_{k}", f"办理流程第 {k} 步指引清晰明确。", qtype="likert", purpose="research")
                        for k in range(2, 8)
                    ],
                    _make_question(
                        "q-ok-attn",
                        "ATTN_OK",
                        "为核实答卷认真程度，本题为注意力检测，请直接选择“4”。",
                        qtype="likert",
                        purpose="research",
                    ),
                ]
            ),
            {"missing_attention_check", "exposed_attention_trap_label"},
        ),
        (
            "safe_multi_choice_with_explicit_mutual_exclusion_note_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-multi-safe",
                    "SAFE_NONE",
                    "您遇到过哪些预约障碍？（可多选）",
                    qtype="multi",
                    purpose="research",
                    choices=[
                        {"code": "1", "label": "验证码延迟"},
                        {"code": "2", "label": "页面字号偏小"},
                        {"code": "3", "label": "以上均无（与其他选项互斥）"},
                    ],
                )
            ),
            {"multi_choice_routing_or_exclusive_conflict"},
        ),
        (
            "safe_paired_kano_five_level_items_allowed",
            lambda d: d["questions"].extend(
                [
                    _make_question(
                        "q-kano-ok-pos",
                        "K_OK_A",
                        "如果平台具备预约名额余量实时提醒功能，您的感受是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO功能",
                        choices=[
                            {"code": "1", "label": "很满意"},
                            {"code": "2", "label": "理应如此"},
                            {"code": "3", "label": "无所谓"},
                            {"code": "4", "label": "可以忍受"},
                            {"code": "5", "label": "很不满意"},
                        ],
                    ),
                    _make_question(
                        "q-kano-ok-neg",
                        "K_OK_B",
                        "如果平台不具备预约名额余量实时提醒功能，您的感受是？",
                        qtype="single",
                        purpose="research",
                        construct="KANO功能",
                        choices=[
                            {"code": "1", "label": "很满意"},
                            {"code": "2", "label": "理应如此"},
                            {"code": "3", "label": "无所谓"},
                            {"code": "4", "label": "可以忍受"},
                            {"code": "5", "label": "很不满意"},
                        ],
                    ),
                ]
            ),
            {"unpaired_kano_item", "scale_polarity_inversion"},
        ),
        (
            "safe_background_before_screening_before_research_allowed",
            lambda d: d.update(
                questions=[
                    _make_question("q-bg-1", "GENDER", "您的性别是？", qtype="single", purpose="background"),
                    *d["questions"],
                    *[
                        _make_question(f"q-r-extra-{k}", f"RE_{k}", f"使用环节第 {k} 项便利程度如何？", qtype="likert", purpose="research")
                        for k in range(1, 5)
                    ],
                ]
            ),
            {"missing_or_late_screening"},
        ),
        (
            "safe_community_senior_college_activity_item_allowed",
            lambda d: d["questions"].append(
                _make_question(
                    "q-senior-college",
                    "SENIOR_EDU",
                    "您过去半年是否参加过社区老年大学或街道社区学院组织的兴趣课程？",
                    qtype="single",
                    purpose="research",
                )
            ),
            {"blind_review_preamble_leak"},
        ),
    ],
)
def test_redteam_engine_honors_safe_academic_exemptions(
    case_id: str,
    mutator,
    absent_codes: set[str],
):
    draft = _example_questionnaire_v1()
    mutator(draft)
    report = audit_questionnaire_redteam(draft)
    _assert_report_prose_hygiene(report)
    flagged_codes = {f["code"] for f in report["findings"]}
    assert not (absent_codes & flagged_codes), f"[{case_id}] false positive {absent_codes & flagged_codes}: {report['findings']}"


def test_redteam_engine_accepts_json_backup_string_identical_to_dict_input():
    import json

    clean_json = json.dumps(_example_questionnaire_v1(), ensure_ascii=False)
    clean_rep = audit_questionnaire_redteam(clean_json)
    _assert_report_prose_hygiene(clean_rep)
    assert clean_rep["passed"] is True
    assert clean_rep["summary"]["total"] == 0

    leaky = _example_questionnaire_v1()
    leaky["introduction"] = "我们是浙江工商大学统计与数学学院正大杯调研组，请填写您的身份证号码。"
    leaky_rep = audit_questionnaire_redteam("\ufeff" + json.dumps(leaky, ensure_ascii=False))
    _assert_report_prose_hygiene(leaky_rep)
    assert leaky_rep["passed"] is False
    assert {"blind_review_preamble_leak", "pii_overcollection"} <= {f["code"] for f in leaky_rep["findings"]}


# ===========================================================================
# 4. SurveyAgent Integration, Prompt Mandates, Malformed Inputs & Architecture
# ===========================================================================


def test_survey_agent_check_questionnaire_and_redteam_tools_enrich_findings_and_bias_risks():
    flawed_agent_q = {
        "title": "社区助餐满意度调查（浙江工商大学2023级课题组）",
        "introduction": "请如实填写您的真实姓名与以下问题。",
        "sections": [
            {
                "title": "第一部分：基本信息与评价",
                "questions": [
                    {"id": "Q1", "text": "请问您的真实姓名与手机号码是？", "type": "text", "purpose": "背景"},
                    {
                        "id": "Q2",
                        "text": "您对餐食价格和送餐包装的满意度如何？",
                        "type": "likert",
                        "purpose": "核心研究",
                        "minLabel": "非常满意",
                        "maxLabel": "非常不满意",
                    },
                    {
                        "id": "Q3",
                        "text": "（陷阱题）您的年龄所属档位是？",
                        "type": "single",
                        "purpose": "背景",
                        "options": ["A. 20-30岁", "B. 30-40岁", "D. 41岁及以上"],
                    },
                ],
            }
        ],
    }
    caller_snapshot = deepcopy(flawed_agent_q)

    def step_design_questionnaire(req):
        checked = req.call_tool("check_questionnaire", questionnaire=flawed_agent_q).data
        direct = req.call_tool("audit_questionnaire_redteam", questionnaire=flawed_agent_q).data
        assert checked["valid_structure"] is True
        assert checked["question_count"] == 3
        assert checked["redteam_passed"] is False
        assert direct["passed"] is False
        return {
            "questionnaire": flawed_agent_q,
            "coverage": ["价格感知", "服务体验"],
            "bias_risks": ["线下拦截可能存在时段选择偏差"],
        }

    def step_design_sampling(_req):
        return {
            "summary": "拟定问卷与分层抽样预案",
            "deliverable": {
                "variables": [{"name": "SAT", "definition": "满意度", "measurement": "5级量表", "research_question": "RQ1"}],
                "questionnaire": flawed_agent_q,
                "sampling": {
                    "target_population": "社区常住长者",
                    "method": "多阶段分层抽样",
                    "bias_risks": ["线下拦截可能存在时段选择偏差"],
                },
                "pilot_plan": {"status": "planned", "checks": ["认知访谈"]},
                "privacy_and_ethics": ["匿名采集"],
            },
        }

    agent = SurveyAgent(
        executors={
            "design_variables": lambda _r: {"variables": ["SAT"]},
            "design_questionnaire": step_design_questionnaire,
            "design_sampling": step_design_sampling,
        }
    )
    assert agent.redteam_rule_codes == EXPECTED_12_CODES

    state = agent.run_with_state(
        {
            "task_id": "t-survey-w34",
            "project_id": "p-survey-w34",
            "task_type": "questionnaire",
            "requirements": {"goal": "核验问卷红队接入"},
        }
    )
    assert state.status is RunStatus.COMPLETED
    assert state.output is not None
    # Caller input dictionary must never be mutated in place
    assert flawed_agent_q == caller_snapshot

    out_q = state.output.deliverable.questionnaire
    out_sampling = state.output.deliverable.sampling
    codes = {f["code"] for f in out_q["redteam_findings"]}
    assert {
        "blind_review_preamble_leak",
        "pii_overcollection",
        "double_barreled_stem",
        "scale_polarity_inversion",
        "exposed_attention_trap_label",
        "numeric_bracket_overlap",
        "option_code_sequence_gap",
    } <= codes
    assert out_q["redteam_summary"]["blockers"] >= 5
    assert out_q["redteam_summary"]["warnings"] >= 2

    # Existing bias_risks preserved first, followed by deduplicated Chinese red-team risks
    assert out_sampling["bias_risks"][0] == "线下拦截可能存在时段选择偏差"
    assert len(out_sampling["bias_risks"]) >= 8
    assert len(out_sampling["bias_risks"]) == len(set(out_sampling["bias_risks"]))

    # Intermediate step result also enriched without losing caller keys
    dq_res = state.step_results["design_questionnaire"]
    assert len(dq_res["redteam_findings"]) == len(out_q["redteam_findings"])
    assert "线下拦截可能存在时段选择偏差" in dq_res["bias_risks"]


def test_survey_agent_clean_minimal_stub_preserves_empty_sampling_without_spurious_risks():
    clean_stub = {
        "title": "匿名体验预查问卷",
        "sections": [{"questions": [{"id": "Q1", "text": "过去一个月您是否使用过社区图书角？"}]}],
    }
    agent = SurveyAgent(
        executors={
            "design_variables": lambda _r: {"variables": ["Q1"]},
            "design_questionnaire": lambda req: req.call_tool("check_questionnaire", questionnaire=clean_stub).data,
            "design_sampling": lambda _r: {
                "summary": "最小合规问卷",
                "deliverable": {
                    "questionnaire": clean_stub,
                    "sampling": {},
                    "pilot_plan": {"status": "planned"},
                },
            },
        }
    )
    output = agent.run(
        {
            "task_id": "t-clean-stub",
            "project_id": "p-clean-stub",
            "task_type": "questionnaire",
            "requirements": {},
        }
    )
    assert output.deliverable.questionnaire["redteam_findings"] == []
    assert output.deliverable.questionnaire["redteam_summary"]["total"] == 0
    assert output.deliverable.sampling == {}


@pytest.mark.parametrize(
    ("case_id", "malformed_input"),
    [
        ("none_input", None),
        ("empty_dict", {}),
        ("list_input", ["not-a-dict"]),
        ("string_input", "raw-string"),
        ("numeric_input", 42),
        (
            "corrupt_nested_questions_and_choices",
            {
                "title": None,
                "introduction": 12345,
                "questions": [
                    None,
                    "bad-entry",
                    {"id": "", "text": None, "type": "UNKNOWN", "choices": [None, "A. 选项一", {"code": None, "label": None}]},
                ],
            },
        ),
        (
            "corrupt_sections_shape",
            {
                "title": "异常分节测试",
                "sections": [None, {"title": 99, "questions": "not-a-list"}, {"title": "节一", "questions": [{}]}],
            },
        ),
    ],
)
def test_malformed_questionnaire_inputs_never_crash_and_return_valid_schema(case_id: str, malformed_input: Any):
    agent = SurveyAgent()
    res = agent.audit_questionnaire(malformed_input)
    _assert_report_prose_hygiene(res)
    assert isinstance(res["questionCount"], int)
    assert isinstance(res["biasRisks"], list)


@pytest.mark.parametrize(
    ("required_phrase",),
    [
        ("check_questionnaire",),
        ("audit_questionnaire_redteam",),
        ("redteam_findings",),
        ("bias_risks",),
        ("某高校市场调研团队",),
        ("screening",),
        ("18岁及以下",),
        ("单一具体维度",),
        ("理应如此",),
        ("可以忍受",),
        ("注意力检测",),
        ("拟议方案，不是已回收答卷",),
    ],
)
def test_design_questionnaire_prompt_encodes_all_national_award_mandates_and_hygiene(required_phrase: str):
    step_prompt = (
        files("multi_agent.agents.survey_agent.prompts")
        .joinpath("design_questionnaire.md")
        .read_text(encoding="utf-8")
        .strip()
    )
    sys_prompt = load_system_prompt(AgentRole.SURVEY)
    rendered = build_messages(AgentRole.SURVEY, {"goal": "测试问卷设计提示词组装"}, step="design_questionnaire")
    assert required_phrase in step_prompt
    assert required_phrase in rendered[0]["content"]
    assert not _FORBIDDEN_BRACKETS_RE.search(step_prompt)
    assert "**" not in step_prompt
    assert not _ZERO_P_RE.search(step_prompt)
    assert not _CAUSAL_OVERREACH_RE.search(step_prompt)
    assert _CHINESE_RE.search(sys_prompt)


def test_questionnaire_rules_module_has_zero_cross_role_or_upper_layer_imports():
    rules_path = Path(__file__).resolve().parents[1] / "src" / "multi_agent" / "questionnaire_rules.py"
    parsed = ast.parse(rules_path.read_text(encoding="utf-8"))
    imported: set[str] = set()
    for node in ast.walk(parsed):
        if isinstance(node, ast.Import):
            imported.update(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module)
    for mod in imported:
        top = mod.split(".")[0]
        assert top not in {"evix_api", "application", "infrastructure", "features", "fastapi", "starlette", "sqlalchemy"}
        assert not mod.startswith("multi_agent.agents."), f"Shared rule layer must not import role package: {mod}"
        assert not mod.startswith("multi_agent.workflow"), f"Shared rule layer must not import workflow: {mod}"
