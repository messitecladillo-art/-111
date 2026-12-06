"""Permanent CI Guard #39 (CI-BE-39): National-Award Writing & Skill Guidance Guard.

Locks the backend 34-node full-report writing contracts (`full_report_section.py`)
and 7-skill + 15-model national-award corpus guidance (`skill_guidance.py`):
1. Exhaustive 34/34 canonical section node coverage (Wave 1 = 30, Wave 2 = 4):
   - Spec-A single-page locked abstract (`900–1,020` chars, banning `1,050–1,450`
     orphan spill dead zone, `10–14` paired `**...**` scan anchors, `4–6` semicolon
     keywords, zero slogan endings);
   - Chapters 2–3 pre-research NLP / grounded coding (`Cohen's κ > 0.80`) to formal
     questionnaire construct & item mapping (zero orphan word-cloud chapters);
   - Chapters 4–6 15-model minimum statistical reporting contracts (`M01`–`M15`)
     and statistical suspense transition bridges (banning mechanical chapter intros);
   - Chapter 7 & conclusion 4-element actionable closure (`断点参数 → 具名科室/事业部 →
     实体工程/制度举措 → 分期 KPI 与 ROI/止损红线`), banning recommendations on
     `p >= 0.05` non-significant variables and banning slogan endings.
2. `skill_guidance.py` canonical `M01`–`M15` model contract registry & 5-role mounting.
3. Outbound `_sanitize_section_paragraph_text` & `safe_content` preservation of paired
   `**...**` bold scan anchors and `*` / `**` / `***` statistical significance stars
   alongside bracket purification, preservation of reported p-value precision, spaced
   statistical test symbols, and end-to-end `/api/agent/report-sections` HTTP safety.
"""
from __future__ import annotations

import ast
from datetime import timedelta
import hashlib
import json
from pathlib import Path
import re
from uuid import uuid4

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from evix_api.app import create_app
from infrastructure.database.models import (
    Base,
    Member,
    Project,
    Service,
    Session as DbSessionModel,
    Team,
    User,
    now,
)
from infrastructure.llm import Completion
from infrastructure.security import encrypt, keyed
from infrastructure.settings import Settings
from multi_agent import skill_guidance, submission_bundle_rules as sbr
from multi_agent.agents.contracts import AgentRole
from multi_agent.agents.writing_agent.services import full_report_section as report
from multi_agent.prompt_registry import build_messages
from shared.errors import ApiError, ProviderFailure

FORBIDDEN_LITERAL_BRACKETS_RE = re.compile("[\u3010\u3011\u300c\u300d\u300e\u300f]")
PRIVATE_TECH_JARGON_RE = re.compile(
    r"(?:ReAct|EpistemicGraph|\bDAG\b|有向图|算子|沙盒|BYOK|Bento|Atypica|本地开发密钥|离线演示引擎|提示词|大模型)"
)
RAW_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*(?:0\.0+|\.00+)(?![0-9])")

ALL_34_NODES_SORTED: tuple[str, ...] = tuple(sorted(report.ALL_SECTION_NODES))


def _make_section_request(
    node_id: str,
    *,
    mode: str = "empirical",
    purpose: str = "draft",
    prompt: str = '资料 JSON：{"project":{"title":"数字赋能视角下城市社区智慧助餐服务满意度与优化路径调查"}}',
) -> dict[str, object]:
    wave = 1 if node_id in report.WAVE_1_NODES else 2
    return {
        "schemaVersion": 1,
        "runId": str(uuid4()),
        "projectId": str(uuid4()) if mode == "empirical" else None,
        "inputRevision": "w33-national-award-rev1",
        "serviceId": str(uuid4()),
        "serviceRevision": 1,
        "consent": True,
        "mode": mode,
        "idempotencyKey": str(uuid4()),
        "nodeId": node_id,
        "prompt": prompt,
        "wave": wave,
        "attempt": 1,
        "purpose": purpose,
    }


def test_canonical_34_node_partition_and_unmapped_node_rejection() -> None:
    assert len(report.WAVE_1_NODES) == 30
    assert len(report.WAVE_2_NODES) == 4
    assert len(report.ALL_SECTION_NODES) == 34
    assert report.WAVE_1_NODES.isdisjoint(report.WAVE_2_NODES)

    explicitly_mapped = (
        set(report.STATIC_SECTION_NODE_FOCUS)
        | {"abstract", "intro.literature", "sample.descriptive"}
        | set(report.ACTION_POLICY_NODES)
    )
    assert explicitly_mapped == set(report.ALL_SECTION_NODES)

    with pytest.raises(KeyError, match="Unmapped report section node"):
        report.section_node_stage_guidance("nonexistent.orphan_node")


@pytest.mark.parametrize("node_id", ALL_34_NODES_SORTED)
def test_all_34_section_nodes_inject_national_award_guidance_and_hygiene(node_id: str) -> None:
    req = _make_section_request(node_id)
    validated = report.request_input(req)
    assert validated == req

    guidance = report._section_skill_guidance(node_id, str(req["prompt"]))
    rhetoric = report._section_rhetorical_contract(node_id, str(req["prompt"]))
    full_prompt = report.section_prompt(req)

    assert "<corpus-skill-guidance package=\"survey-corpus-7pack@" in guidance
    assert guidance.endswith("</corpus-skill-guidance>")
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(guidance)
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(rhetoric)
    assert not PRIVATE_TECH_JARGON_RE.search(guidance)
    assert not PRIVATE_TECH_JARGON_RE.search(rhetoric)

    # Global national-award prose discipline present on every single node
    assert "<=65页" in guidance
    assert "单一母洞察" in guidance
    assert "12–25字冷峻判断短句" in guidance and "80–120字高密统计复句" in guidance
    assert "机械报幕" in guidance and "统计悬念过渡桥" in guidance
    assert "**概念加粗扫视锚点**" in guidance
    assert "*p < 0.05" in guidance and "**p < 0.01" in guidance and "***p < 0.001" in guidance
    assert "p < 0.0001" in guidance

    if node_id == "abstract":
        assert "900–1,020" in guidance and "920–1,030" in guidance
        assert "1,050–1,450" in guidance
        assert "10–14" in guidance and "**概念加粗扫视锚点**" in guidance
        assert "四段式五步高密结构" in guidance
        assert "关键词：" in guidance and ("3–5" in guidance or "4–6" in guidance)
        assert "禁喊空洞政治口号" in guidance
        assert "900–1,020" in rhetoric and "1,050–1,450" in rhetoric and "10–14" in rhetoric
    elif node_id.startswith("intro."):
        assert "第一章“一、绪论”" in guidance
        assert "统计悬念过渡桥" in guidance and "严禁" in guidance
        if node_id == "intro.literature":
            assert "VOSviewer" not in guidance
            assert "问卷构念" in guidance
    elif node_id.startswith("secondary."):
        assert "统计悬念过渡桥" in guidance
        if node_id == "secondary.analysis":
            assert "Cohen's κ > 0.80" in guidance and "LDA" in guidance
        if node_id == "secondary.implication":
            assert "前哨向问卷构念映射" in guidance and "孤岛" in guidance
    elif node_id.startswith("design."):
        assert "抽样与质控" in guidance and "统计悬念过渡桥" in guidance
        if node_id == "design.content":
            assert "前哨" in guidance and "问卷构念" in guidance
        if node_id == "design.sampling":
            assert "Deff" in guidance and "SRS" in guidance and "路径分母" in guidance
    elif node_id.startswith("data."):
        assert "抽样与质控" in guidance and "统计悬念过渡桥" in guidance
        if node_id == "data.pilot":
            assert "CR >= 3.0" in guidance and "CITC >= 0.40" in guidance
        if node_id == "data.cleaning":
            assert "李克特量表" in guidance and "均值插补" in guidance and "Runs Test" in guidance
        if node_id == "data.testing":
            assert "Cronbach's α >= 0.70" in guidance and "α > 0.95" in guidance
            assert "KMO >= 0.70" in guidance and "Harman" in guidance
    elif node_id in (
        "sample.profile",
        "sample.descriptive",
        "compare.tests",
        "segments.cluster",
        "demand.preference",
        "demand.willingness",
        "drivers.model",
        "diagnosis.evaluation",
        "diagnosis.problems",
    ):
        assert "实证织造" in guidance and "统计悬念过渡桥" in guidance
        if node_id == "sample.profile":
            assert "未加权便利样本" in guidance and "总体市场份额" in guidance
        elif node_id == "sample.descriptive":
            assert "互证关系" in guidance
        elif node_id == "compare.tests":
            assert "Cramér's V" in guidance and "期望频数 < 5" in guidance
            assert "Mann-Whitney U" in guidance and "Kruskal-Wallis H" in guidance
        elif node_id == "segments.cluster":
            assert "Silhouette" in guidance and "外生" in guidance
            assert "聚类类别_1" in guidance and "Cluster_0" in guidance
        elif node_id == "demand.preference":
            assert "cases" in guidance and "responses" in guidance
        elif node_id == "demand.willingness":
            assert "OR" in guidance and "概率倍数" in guidance
        elif node_id == "drivers.model":
            assert "McFadden R²" in guidance and "SE > 15" in guidance
            assert "RMSEA < 0.08" in guidance and "Heywood" in guidance
            assert "SHAP" in guidance and "PDP" in guidance
        elif node_id == "diagnosis.evaluation":
            assert "IPA" in guidance and "KANO" in guidance and "TOPSIS" in guidance
        elif node_id == "diagnosis.problems":
            assert "Cohen's κ > 0.80" in guidance and "VAR00001" in guidance
    elif node_id in report.ACTION_POLICY_NODES:
        for required_token in (
            "断点参数",
            "具名科室/事业部",
            "实体工程/制度举措",
            "分期 KPI 与 ROI/止损红线",
            "p >= 0.05",
            "口号",
            "监测阈值",
            "核验口径",
        ):
            assert required_token in guidance
            assert required_token in rhetoric
    else:
        assert node_id in ("conclusion.findings", "conclusion.limits")
        assert "口号" in guidance

    assert len(json.dumps(full_prompt, ensure_ascii=False).encode("utf-8")) < 12_000


def test_skill_guidance_national_award_constants_and_bounds() -> None:
    assert skill_guidance.NATIONAL_AWARD_ABSTRACT_SPEC_A_CHARS == (900, 1020)
    assert skill_guidance.NATIONAL_AWARD_ABSTRACT_ORPHAN_SPILL_ZONE == (1050, 1450)
    assert skill_guidance.NATIONAL_AWARD_ABSTRACT_SPEC_B_CHARS == (1500, 1850)
    assert skill_guidance.NATIONAL_AWARD_BOLD_SCAN_ANCHOR_RANGE == (10, 14)
    assert skill_guidance.NATIONAL_AWARD_KEYWORD_COUNT_RANGE == (4, 6)
    assert len(skill_guidance.NATIONAL_AWARD_ACTION_FOUR_ELEMENTS) == 4
    assert len(skill_guidance.NATIONAL_AWARD_15_MODEL_CONTRACTS) == 15
    assert [m["id"] for m in skill_guidance.NATIONAL_AWARD_15_MODEL_CONTRACTS] == [
        f"M{idx:02d}" for idx in range(1, 16)
    ]
    assert len({m["key"] for m in skill_guidance.NATIONAL_AWARD_15_MODEL_CONTRACTS}) == 15


@pytest.mark.parametrize(
    "model_contract",
    skill_guidance.NATIONAL_AWARD_15_MODEL_CONTRACTS,
    ids=[m["id"] for m in skill_guidance.NATIONAL_AWARD_15_MODEL_CONTRACTS],
)
def test_each_of_15_model_minimum_statistical_reporting_contracts_is_complete_and_clean(
    model_contract: dict[str, str],
) -> None:
    assert set(model_contract) == {"id", "key", "name", "minimum_contract", "redline"}
    for field_val in model_contract.values():
        assert isinstance(field_val, str) and len(field_val.strip()) >= 3
        assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(field_val)
        assert not PRIVATE_TECH_JARGON_RE.search(field_val)
    assert f"{model_contract['id']} {model_contract['name']}" in skill_guidance.NATIONAL_AWARD_15_MODEL_SUMMARY


@pytest.mark.parametrize("role", tuple(AgentRole))
def test_all_5_specialist_roles_mount_national_award_addendum_without_jargon_or_brackets(
    role: AgentRole,
) -> None:
    guidance = skill_guidance.role_corpus_guidance(role)
    messages = build_messages(role, {"task_id": "w33-guard", "requirements": {"goal": "国奖实证报告质控核验"}})
    system_text = messages[0]["content"]

    addendum = skill_guidance.ROLE_NATIONAL_AWARD_ADDENDUM[role]
    assert addendum in guidance
    assert addendum in system_text
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(addendum)
    assert not PRIVATE_TECH_JARGON_RE.search(addendum)

    if role is AgentRole.WRITING:
        assert "900–1,020" in guidance and "1,050–1,450" in guidance
        assert "10–14" in guidance and "**概念加粗扫视锚点**" in guidance
        assert "断点参数→具名科室/事业部→实体工程/制度举措→分期 KPI 与 ROI/止损红线" in guidance
        assert "p >= 0.05" in guidance
    elif role is AgentRole.DATA:
        for model_id in (f"M{idx:02d}" for idx in range(1, 16)):
            assert model_id in guidance
    elif role is AgentRole.REVIEWER:
        assert "<= 65 页" in guidance and "Heywood" in guidance and "VOSviewer" in guidance


@pytest.mark.parametrize(
    "case_id,raw_text,expected_in,expected_not_in",
    [
        (
            "spec_a_12_bold_scan_anchors_preserved",
            (
                "本研究聚焦**社区智慧助餐**与**代际数字鸿沟**，依托**三阶段 PPS 抽样**回收有效答卷 **992 份**（有效率 **88.57%**），"
                "通过**游程检验**与**Cronbach's α = 0.874**核验后，联立**LDA 主题模型**、**K-Means 聚类**、**有序 Logit 模型**、"
                "**XGBoost-SHAP**及**SEM 结构方程**凝练核心结论。"
            ),
            (
                "**社区智慧助餐**",
                "**代际数字鸿沟**",
                "**三阶段 PPS 抽样**",
                "**992 份**",
                "**88.57%**",
                "**游程检验**",
                "**Cronbach's α = 0.874**",
                "**LDA 主题模型**",
                "**K-Means 聚类**",
                "**有序 Logit 模型**",
                "**XGBoost-SHAP**",
                "**SEM 结构方程**",
            ),
            (),
        ),
        (
            "significance_stars_single_double_triple_leading_preserved",
            "模型在 *p < 0.05、**p < 0.01 与 ***p < 0.001 三个显著性层级均表现稳健。",
            ("*p < 0.05", "**p < 0.01", "***p < 0.001"),
            (),
        ),
        (
            "significance_stars_trailing_coefficients_preserved",
            "标准化系数分别为 β1 = 0.214*、β2 = 0.385**、β3 = 0.642***（OR = 2.410***）。",
            ("0.214*", "0.385**", "0.642***", "2.410***"),
            (),
        ),
        (
            "rounded_p_values_keep_original_precision_and_stars",
            "主效应显著（*p = 0.000，稳健标准误复核 **p = 0.0000，工具变量检验 ***P = 0.000）。",
            ("*p = 0.000", "**p = 0.0000", "***P = 0.000"),
            ("p < 0.0001", "P < 0.0001"),
        ),
        (
            "spss_dot_zero_p_preserved",
            "列联检验 χ² = 42.18（df = 4, p = .000；配对复核 P=.0000，非显著对照 p = 0.142）。",
            ("p = .000", "P=.0000", "p = 0.142"),
            ("p < 0.0001", "P < 0.0001"),
        ),
        (
            "lenticular_brackets_inside_and_around_bold_anchors_purged",
            "基于\u3010**三阶段 PPS 抽样**\u3011与**\u3010IPA 四象限诊断\u3011**锁定优先改进项。",
            ("**三阶段 PPS 抽样**", "**IPA 四象限诊断**"),
            ("\u3010", "\u3011"),
        ),
        (
            "corner_quotes_converted_to_chinese_curly_quotes_preserving_bold",
            "聚类识别出**\u300c控糖自律型\u300d**与\u300e价格敏感型\u300f两类核心客群。",
            ("**“控糖自律型”**", "‘价格敏感型’"),
            ("\u300c", "\u300d", "\u300e", "\u300f"),
        ),
        (
            "cjk_square_brackets_converted_while_numeric_ci_and_double_ref_kept",
            "优势比 OR = 1.850（95% CI [1.400, 2.444]），详见[[表:5-2]]与[未加权有效样本注记]。",
            ("95% CI [1.400, 2.444]", "[[表:5-2]]", "（未加权有效样本注记）"),
            ("[未加权有效样本注记]",),
        ),
        (
            "placeholders_and_math_braces_kept_while_stray_braces_stripped",
            "如图{G_ipa}与表{T_logit}及事实{F12}所示，{冗余花括号文本}已剥离，公式 $\\text{OR}_{i} = \\exp(\\beta_{0} + \\beta_{1} X_{i})$ 原样保留。",
            ("{G_ipa}", "{T_logit}", "{F12}", "冗余花括号文本", "$\\text{OR}_{i} = \\exp(\\beta_{0} + \\beta_{1} X_{i})$"),
            ("{冗余花括号文本}",),
        ),
        (
            "display_math_and_latex_delimiters_preserved_verbatim",
            "抽样方差定义为 $$V(\\hat{Y}_{\\text{PPS}}) = \\sum_{h=1}^{H} w_{h}^{2} s_{h}^{2}$$ 且行内 \\(p_{0} = 0.000\\) 与 \\[c_{k} = \\{1, 2\\}\\] 完整保留。",
            (
                "$$V(\\hat{Y}_{\\text{PPS}}) = \\sum_{h=1}^{H} w_{h}^{2} s_{h}^{2}$$",
                "\\(p_{0} = 0.000\\)",
                "\\[c_{k} = \\{1, 2\\}\\]",
            ),
            (),
        ),
        (
            "teaching_simulation_sentinel_preserved_while_body_cleaned",
            "\u3010教学模拟数据：本轮仅作课堂方法演练，不代表真实田野结论\u3011正文\u3010冗余方头括号\u3011与 **关键模型锚点**（p = 0.000）同步净化。",
            (
                "\u3010教学模拟数据：本轮仅作课堂方法演练，不代表真实田野结论\u3011",
                "正文冗余方头括号",
                "**关键模型锚点**",
                "p = 0.000",
            ),
            ("\u3010冗余方头括号\u3011", "p < 0.0001"),
        ),
        (
            "glued_statistical_symbols_spaced_cleanly",
            "偏态分布采用 Mann-WhitneyU 检验与 Kruskal-WallisH 检验，并报告列联效应量 Cramér'sV = 0.312。",
            ("Mann-Whitney U", "Kruskal-Wallis H", "Cramér's V = 0.312"),
            ("Mann-WhitneyU", "Kruskal-WallisH", "Cramér'sV"),
        ),
    ],
    ids=lambda val: val if isinstance(val, str) and "_" in val and len(val) < 70 else None,
)
def test_sanitize_section_paragraph_text_bold_star_bracket_and_p_fidelity(
    case_id: str,
    raw_text: str,
    expected_in: tuple[str, ...],
    expected_not_in: tuple[str, ...],
) -> None:
    assert case_id
    cleaned = report._sanitize_section_paragraph_text(raw_text)
    for expected in expected_in:
        assert expected in cleaned, f"Expected {expected!r} in {cleaned!r}"
    for forbidden in expected_not_in:
        assert forbidden not in cleaned, f"Expected {forbidden!r} absent from {cleaned!r}"
    without_sentinel = re.sub(r"\u3010教学模拟数据[^\u3011]*\u3011", "", cleaned)
    without_math = re.sub(r"\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]", "", without_sentinel)
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(without_math)
    assert RAW_ZERO_P_RE.findall(cleaned) == RAW_ZERO_P_RE.findall(raw_text)


def test_exhibit_method_hints_positive_detection_and_negative_rule_isolation() -> None:
    negative_prompt = (
        "章节写作说明\n"
        "\u3010规则三：严禁虚构未登记的 PPS 抽样、游程检验（Runs Test）、CFA/SEM、XGBoost-SHAP、雷达图或帕累托图\u3011\n"
        "\u3010本节完整登记证据三线表\u3011\n"
        "表 5-1 基础描述统计汇总表\n"
        "资料 JSON：non-json-head-fallback"
    )
    _, neg_probe = report._extract_topic_and_exhibits(negative_prompt)
    for target_node in ("design.sampling", "data.testing", "drivers.model", "diagnosis.problems", "abstract"):
        assert report._exhibit_method_hints(target_node, neg_probe) == ""

    positive_json_prompt = '资料 JSON：' + json.dumps(
        {
            "project": {"title": "\u3010杭州市\u3011社区长者食堂可持续运营与现场干预试验"},
            "exhibits": [
                {"text": "表3-1 三阶段 PPS 抽样框与游程检验（Runs Test）结果"},
                {"text": "图5-4 CFA/SEM 标准化路径与 XGBoost-SHAP 蜂群归因图"},
                {"text": "图6-2 客群轮廓雷达图与痛点帕累托累积曲线"},
            ],
        },
        ensure_ascii=False,
    )
    topic, pos_probe = report._extract_topic_and_exhibits(positive_json_prompt)
    assert "\u3010" not in topic and "杭州市社区长者食堂" in topic
    abs_hints = report._exhibit_method_hints("abstract", pos_probe)
    for cue in ("PPS", "游程检验", "CFA/SEM", "Harman", "Heywood", "SHAP", "雷达图", "帕累托图"):
        assert cue in abs_hints

    drv_guidance = report._section_skill_guidance("plan.feasibility", positive_json_prompt)
    assert "说明如何记录对照组基线" in drv_guidance
    assert "阈值以团队确认的试点方案为准" in drv_guidance


def test_prompt_byte_budget_headroom_and_oversized_input_chinese_error() -> None:
    for heavy_node in ("abstract", "drivers.model", "plan.feasibility", "segments.cluster"):
        ascii_req = _make_section_request(heavy_node, prompt="a" * 64_000)
        assert report.request_input(ascii_req) == ascii_req
        cjk_req = _make_section_request(heavy_node, prompt="研" * 21_000)
        assert report.request_input(cjk_req) == cjk_req

    with pytest.raises(ApiError) as exc_info:
        report.request_input(_make_section_request("drivers.model", prompt="研" * 33_000))
    assert exc_info.value.status == 422
    assert exc_info.value.code == "input_too_large"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(exc_info.value.message)


class _NationalAwardStubProvider:
    def __init__(self) -> None:
        self.captured_prompts: list[str] = []

    async def section_draft(self, config: dict[str, object], key: str, prompt: str) -> Completion:
        assert config["maxOutputTokens"] <= report.MAX_OUTPUT_TOKENS
        assert key == "sk-w33-national-award-test-secret"
        self.captured_prompts.append(prompt)
        paragraphs = [
            {
                "text": (
                    "老龄化加速下社区助餐网点快速铺开，但高补贴投入与日均助餐复购偏低形成尖锐剪刀差。"
                    "本研究聚焦**\u3010社区智慧助餐\u3011**、**老年支付敏感边界**与**可持续运营机制**三大核心问题。"
                )
            },
            {
                "text": (
                    "团队先期抓取本地政务与点评评论 **18,640 条**并完成双人独立编码（Cohen's κ = 0.86），"
                    "继而采用**三阶段 PPS 抽样**回收有效答卷 **986 份**（有效率 **89.64%**，Deff = 1.31），"
                    "通过单样本**游程检验**（p = 0.418）与信效度检验（**Cronbach's α = 0.882**，**KMO = 0.869**）。"
                )
            },
            {
                "text": (
                    "依次构建 **LDA 主题模型**、**K-Means 聚类**、**有序 Logit 模型**与 **XGBoost-SHAP** 归因，"
                    "并经 **SEM 结构方程**与 **IPA 四象限**锁定核心传导路径与优先改进项："
                    "出餐温控稳定性与复购意愿呈显著正相关（OR = 2.380***，95% CI [1.620, 3.496]，***p = 0.000；"
                    "组间非参数复核 Mann-WhitneyU 检验 **p < 0.01，年龄组差异 *p < 0.05）。"
                )
            },
            {
                "text": (
                    "针对 IPA 第四象限温控与配送断点，建议民政养老服务科协同街道助餐运营中心部署**恒温分餐签收台账**，"
                    "以季度复购率提升至 42.00% 及单餐损耗率低于 6.00% 为核验阈值。"
                )
            },
            {
                "text": "关键词：社区智慧助餐；三阶段PPS抽样；有序Logit；SHAP归因；结构方程模型"
            },
        ]
        raw = "```json\n" + json.dumps({"paragraphs": paragraphs}, ensure_ascii=False) + "\n```"
        done = Completion(raw)
        done.usage = {"inputTokens": 420, "outputTokens": 380}
        return done


def test_http_report_section_endpoint_preserves_bold_anchors_and_stars_end_to_end(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    def _on_connect(dbapi_conn, _rec) -> None:
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)

    trusted_origin = "http://127.0.0.1:3180"
    settings = Settings(
        mode="local_test",
        database_url="postgresql+psycopg://evix_user:w33_guard_pw@127.0.0.1:55432/evix_prod",
        allowed_origins=[trusted_origin],
        invited_emails=["w33-author@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        latex_compiler="",
        sav_temp_dir=tmp_path / "sav-w33-guard",
        preflight_temp_dir=tmp_path / "preflight-w33-guard",
    )

    ts_utc = now()
    ts = ts_utc.replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts)
    monkeypatch.setattr("application.services.full_report_section.now", lambda: ts_utc)
    monkeypatch.setattr("multi_agent.agents.writing_agent.services.full_report_section.now", lambda: ts_utc)

    user_id = str(uuid4())
    team_id = str(uuid4())
    project_id = str(uuid4())
    service_id = str(uuid4())
    raw_cookie = "w33-national-award-cookie-0123456789"
    csrf_token = "w33-national-award-csrf"

    with engine.begin() as conn:
        conn.execute(
            User.__table__.insert().values(id=user_id, email="w33-author@example.test", created_at=ts)
        )
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", raw_cookie),
                csrf=csrf_token,
                expires_at=ts + timedelta(days=30),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert().values(id=team_id, name="国奖写作门禁组"))
        conn.execute(Member.__table__.insert().values(team_id=team_id, user_id=user_id, role="owner"))
        conn.execute(
            Project.__table__.insert().values(
                id=project_id,
                team_id=team_id,
                title="社区智慧助餐实证调研",
                revision=1,
                questionnaire_revision=0,
                created_at=ts,
            )
        )

    with OrmSession(engine) as orm_session:
        svc = Service(
            id=service_id,
            user_id=user_id,
            label="报告生成专用服务",
            provider="deepseek",
            base_url="https://api.deepseek.com/v1",
            model="deepseek-chat",
            max_output_tokens=3600,
            capabilities=["report"],
            revision=1,
            key_id=settings.active_key_id,
            iv=b"\x00" * 12,
            ciphertext=b"",
            deleted=False,
        )
        encrypt(settings, svc, "sk-w33-national-award-test-secret")
        orm_session.add(svc)
        orm_session.commit()

    provider = _NationalAwardStubProvider()
    app = create_app(settings=settings, engine=engine, provider=provider)
    headers = {
        "Origin": trusted_origin,
        "Cookie": f"evix_session={raw_cookie}",
        "X-CSRF-Token": csrf_token,
    }
    run_id = str(uuid4())
    preflight_body = {
        "schemaVersion": 1,
        "runId": run_id,
        "projectId": project_id,
        "inputRevision": "rev-w33-abstract-01",
        "serviceId": service_id,
        "serviceRevision": 1,
        "consent": True,
        "mode": "empirical",
    }

    with TestClient(app, raise_server_exceptions=False) as client:
        pf_res = client.post("/api/agent/report-sections/preflight", headers=headers, json=preflight_body)
        assert pf_res.status_code == 200, pf_res.text
        assert pf_res.json()["status"] == "authorized"

        sec_res = client.post(
            "/api/agent/report-sections",
            headers=headers,
            json={
                **preflight_body,
                "idempotencyKey": str(uuid4()),
                "nodeId": "abstract",
                "prompt": '资料 JSON：{"project":{"title":"社区智慧助餐实证调研"},"exhibits":[{"text":"表3-1 三阶段 PPS 抽样与 Runs Test"}]}',
                "wave": 2,
                "attempt": 1,
                "purpose": "draft",
            },
        )
        assert sec_res.status_code == 201, sec_res.text
        body = sec_res.json()
        assert body["status"] == "ready"
        assert len(provider.captured_prompts) == 1
        dispatched_prompt = provider.captured_prompts[0]
        assert "900–1,020" in dispatched_prompt and "10–14" in dispatched_prompt
        assert "PPS" in dispatched_prompt and "游程检验" in dispatched_prompt

        fenced_content = body["content"]
        assert fenced_content.startswith("```json\n") and fenced_content.endswith("\n```")
        parsed = json.loads(fenced_content.strip().removeprefix("```json").removesuffix("```").strip())
        joined = "\n".join(p["text"] for p in parsed["paragraphs"])

        # Typography changes preserve the reported precision and significance markers.
        assert "**社区智慧助餐**" in joined
        assert "\u3010" not in joined and "\u3011" not in joined
        assert "2.380***" in joined and "***p = 0.000" in joined
        assert "**p < 0.01" in joined and "*p < 0.05" in joined
        assert "Mann-Whitney U" in joined and "Mann-WhitneyU" not in joined
        assert "95% CI [1.620, 3.496]" in joined
        assert parsed["paragraphs"][-1]["text"].startswith("关键词：")

        drv_res = client.post(
            "/api/agent/report-sections",
            headers=headers,
            json={
                **preflight_body,
                "idempotencyKey": str(uuid4()),
                "nodeId": "drivers.model",
                "prompt": '资料 JSON：{"project":{"title":"社区智慧助餐实证调研"},"exhibits":[{"text":"图5-3 XGBoost-SHAP 蜂群图与 SEM 结构方程"}]}',
                "wave": 1,
                "attempt": 1,
                "purpose": "draft",
            },
        )
        assert drv_res.status_code == 201, drv_res.text
        assert len(provider.captured_prompts) == 2
        assert "McFadden R²" in provider.captured_prompts[1]
        assert "SHAP" in provider.captured_prompts[1] and "Heywood" in provider.captured_prompts[1]

        plan_res = client.post(
            "/api/agent/report-sections",
            headers=headers,
            json={
                **preflight_body,
                "idempotencyKey": str(uuid4()),
                "nodeId": "plan.feasibility",
                "prompt": '资料 JSON：{"project":{"title":"社区智慧助餐实证调研"}}',
                "wave": 1,
                "attempt": 1,
                "purpose": "revision",
            },
        )
        assert plan_res.status_code == 201, plan_res.text
        assert len(provider.captured_prompts) == 3
        assert "断点参数" in provider.captured_prompts[2] and "具名科室/事业部" in provider.captured_prompts[2]
        assert "p >= 0.05" in provider.captured_prompts[2]


# ---------------------------------------------------------------------------
# Wave 35 (Pillar 3E): M09/M10/M14/M15 Champion Specialty Models & 38-Node Lock
# ---------------------------------------------------------------------------

ALL_38_NODES_SORTED: tuple[str, ...] = tuple(sorted(report.ALL_REPORT_AND_APPENDIX_NODES))


def test_champion_specialty_model_constants_and_error_guards() -> None:
    assert len(ALL_38_NODES_SORTED) == 38
    assert skill_guidance.NATIONAL_AWARD_KANO_QR_WARN_PCT == 15.0
    assert skill_guidance.NATIONAL_AWARD_FSQCA_CALIBRATION_ANCHORS == (0.95, 0.50, 0.05)
    assert skill_guidance.NATIONAL_AWARD_FSQCA_CROSSOVER_NUDGE == 0.501
    assert skill_guidance.NATIONAL_AWARD_FSQCA_NECESSITY_THRESHOLD == 0.90
    assert skill_guidance.NATIONAL_AWARD_FSQCA_RAW_CONSISTENCY_THRESHOLD == 0.80
    assert skill_guidance.NATIONAL_AWARD_FSQCA_PRI_THRESHOLD == 0.70
    assert skill_guidance.NATIONAL_AWARD_FSQCA_SYMBOLS == ("●", "•", "⊗", "⊙", "—")
    assert skill_guidance.NATIONAL_AWARD_CONJOINT_MAX_CARDS_PER_RESPONDENT == 15
    assert skill_guidance.NATIONAL_AWARD_PSM_CALIPER_SD_MULTIPLIER == 0.2
    assert skill_guidance.NATIONAL_AWARD_PSM_SMD_BALANCE_THRESHOLD == 0.10
    assert set(skill_guidance.CHAMPION_SPECIALTY_MODEL_CONTRACTS) == {"M09", "M10", "M14", "M15"}
    assert report.build_specialty_model_writing_prompt is skill_guidance.build_specialty_model_writing_prompt

    for bad_input in ("", "   ", None, 123):
        with pytest.raises(ValueError):
            skill_guidance.build_specialty_model_writing_prompt(bad_input)  # type: ignore[arg-type]
    for unknown_code in ("M99", "neural_ode", "ols_plain"):
        with pytest.raises(KeyError):
            skill_guidance.build_specialty_model_writing_prompt(unknown_code)


@pytest.mark.parametrize(
    "alias,canonical_code,required_tokens",
    [
        ("M09", "M09", ("5×5", "Better", "Worse", "Q + R < 15.0%", "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE")),
        ("m09_kano", "M09", ("5×5", "Better", "Worse", "单向李克特满意度均值")),
        ("m07_kano", "M09", ("5×5", "A + O + M + I")),
        ("kano", "M09", ("M(%)", "O(%)", "A(%)", "Better 系数", "Worse 系数")),
        ("kano-5x5", "M09", ("5×5", "Q + R < 15.0%")),
        ("M10", "M10", ("<= 15 张", "均不选择", "Opt-out", "100.0%", "WTP = -β_attr / β_price")),
        ("m10_conjoint", "M10", ("部分价值效用", "属性相对重要性(%)", "边际支付意愿 WTP")),
        ("conjoint", "M10", ("Opt-out", "绝对渗透率")),
        ("conjoint-wtp", "M10", ("WTP = -β_attr / β_price", "<= 15 张")),
        ("wtp", "M10", ("β_price >= 0", "边际支付意愿 WTP")),
        ("M14", "M14", ("0.95", "0.501", "0.05", ">= 0.90", ">= 0.80", "PRI >= 0.70", "●", "•", "⊗", "⊙", "—")),
        ("m14_fsqca", "M14", ("0.501", "原始覆盖度", "唯一覆盖度", "非对称")),
        ("fsqca", "M14", ("PRI < 0.50", "线性净因果效应")),
        ("QCA", "M14", ("●", "⊗", "总体解一致性")),
        ("M15", "M15", ("0.2 × SD", "|SMD| < 0.10", "Love Plot", "ATT", "未观测混杂")),
        ("m15_psm", "M15", ("共同支撑域", "|SMD| < 0.10", "彻底消除内生性")),
        ("psm", "M15", ("|SMD| > 0.20", "匹配后平均净差异 ATT")),
        ("propensity-score", "M15", ("0.2 × SD", "条件净关联")),
    ],
)
def test_build_specialty_model_writing_prompt_aliases_and_contracts(
    alias: str,
    canonical_code: str,
    required_tokens: tuple[str, ...],
) -> None:
    prompt = report.build_specialty_model_writing_prompt(alias)
    canonical_prompt = skill_guidance.build_specialty_model_writing_prompt(canonical_code)
    assert prompt == canonical_prompt
    assert f"（{canonical_code} · " in prompt
    for token in required_tokens:
        assert token in prompt, f"Missing {token!r} in {prompt!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(prompt)
    assert not PRIVATE_TECH_JARGON_RE.search(prompt)


@pytest.mark.parametrize(
    "node_id,expected_cues",
    [
        ("design.content", ("KANO", "5×5", "<= 15 张", "均不选择")),
        ("compare.tests", ("|SMD| < 0.10", "ATT")),
        ("demand.preference", ("5×5", "Better-Worse", "Q + R < 15.0%", "100.0%")),
        ("demand.willingness", ("WTP = -β_attr / β_price", "Opt-out")),
        ("drivers.model", ("0.501", "PRI >= 0.70", "●", "|SMD| < 0.10", "ATT", "WTP = -β_attr / β_price")),
        ("diagnosis.evaluation", ("5×5", "Better", "Worse", "Q + R < 15.0%")),
        ("diagnosis.problems", ("KANO", "0.501", "●")),
        ("plan.priority", ("WTP = -β_attr / β_price",)),
        ("plan.feasibility", ("|SMD| < 0.10", "ATT")),
        ("conclusion.findings", ("0.501", "●")),
        ("conclusion.limits", ("<= 65 页", "|SMD| < 0.10", "未观测混杂")),
        ("appendix.coding_and_ai_ledger", ("<= 65 页", "0.501", "Cohen's κ > 0.80")),
    ],
)
def test_38_node_grand_finals_guidance_embeds_specialty_models_cleanly(
    node_id: str,
    expected_cues: tuple[str, ...],
) -> None:
    gf = report.section_grand_finals_guidance(node_id)
    for cue in expected_cues:
        assert cue in gf, f"Expected {cue!r} in node {node_id!r} guidance: {gf!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(gf)
    assert not PRIVATE_TECH_JARGON_RE.search(gf)


def test_specialty_model_exhibit_hints_positive_triggers_and_negative_rule_isolation() -> None:
    neg_prompt = (
        "章节要求\n"
        "\u3010规则三：严禁虚构未登记的 KANO、Better-Worse、联合分析 Conjoint WTP、fsQCA 真值表或倾向得分匹配 PSM\u3011\n"
        "\u3010本节完整登记证据三线表\u3011\n"
        "表 4-1 样本基础频数分布\n"
        "资料 JSON：non-json-fallback"
    )
    _, neg_probe = report._extract_topic_and_exhibits(neg_prompt)
    for node_id in ("design.content", "demand.preference", "drivers.model", "diagnosis.evaluation", "abstract"):
        assert report._exhibit_method_hints(node_id, neg_probe) == ""

    pos_prompt = "资料 JSON：" + json.dumps(
        {
            "project": {"title": "社区智慧养老服务需求定级与定价组态调查"},
            "exhibits": [
                {"text": "表5-2 KANO 5×5 需求分类与 Better-Worse 矩阵"},
                {"text": "表5-4 联合分析 Conjoint 属性相对重要性与 WTP 估算表"},
                {"text": "表6-1 fsQCA 组态路径真值表与倾向得分匹配 PSM Love Plot"},
            ],
        },
        ensure_ascii=False,
    )
    _, pos_probe = report._extract_topic_and_exhibits(pos_prompt)
    abs_hints = report._exhibit_method_hints("abstract", pos_probe)
    for expected in ("KANO", "5×5", "Q + R < 15.0%", "WTP = -β_attr / β_price", "0.501", "●/•/⊗", "|SMD| < 0.10", "ATT"):
        assert expected in abs_hints


@pytest.mark.parametrize(
    "case_id,raw_text,must_contain,must_not_contain",
    [
        (
            "rounded_p_with_known_unrounded_value",
            "结果为 p = 0.004，显示为 p = 0.00。",
            ("p = 0.004", "p = 0.00。"),
            ("p < 0.0001",),
        ),
        (
            "draft_hypothesis_keeps_its_uncertainty",
            "假设：等候时间直接驱动了意愿变化，尚待检验。",
            ("直接驱动了", "尚待检验"),
            ("显著", "正向关联"),
        ),
        (
            "methodological_claim_preserved_for_review",
            "待复核的原话为“倾向得分匹配彻底消除了内生性偏误”（|SMD| = 0.042）。",
            ("彻底消除了内生性偏误", "|SMD| = 0.042"),
            ("有效控制了可观测协变量混杂",),
        ),
        (
            "reported_negative_direction_and_uncertainty",
            "系数 β = -0.24（p = 0.08），尚未证明因果关系。",
            ("β = -0.24", "p = 0.08", "尚未证明因果关系"),
            ("显著正向", "稳健的条件统计关联"),
        ),
        (
            "qa_english_abbreviation_purged_in_outbound_prose",
            "在终审答辩（Q/A）环节与现场 Q/A 问辩模拟中重点说明共同支撑域边界。",
            ("（问辩）", "现场 问辩 问辩模拟"),
            ("Q/A", "（Q/A）"),
        ),
        (
            "negated_methodological_limitation_preserved_untouched",
            "由于横截面观测数据不能彻底消除内生性，亦未证明因果效应，尚难直接驱动时序推论。",
            ("不能彻底消除内生性", "未证明因果效应"),
            (),
        ),
    ],
)
def test_outbound_prose_keeps_evidence_and_hypotheses_distinct(
    case_id: str,
    raw_text: str,
    must_contain: tuple[str, ...],
    must_not_contain: tuple[str, ...],
) -> None:
    assert case_id
    cleaned = report._sanitize_section_paragraph_text(raw_text)
    for token in must_contain:
        assert token in cleaned, f"Expected {token!r} in {cleaned!r}"
    for banned in must_not_contain:
        assert banned not in cleaned, f"Expected {banned!r} absent from {cleaned!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(cleaned)



# ---------------------------------------------------------------------------
# Wave 37 (Pillar 3A): Questionnaire Codebook, Dual-Volume 4-Piece Bundle & Mechanism Trio Guidance
# ---------------------------------------------------------------------------


def _make_sample_questionnaire(*, include_leak: bool = False, under_three_cfa: bool = False) -> dict[str, object]:
    title = "长三角高校旁社区助餐需求调查" if not include_leak else "浙江工商大学统计学院社区助餐调查（指导教师：陈海峰）"
    questions: list[dict[str, object]] = [
        {
            "id": "q-screen",
            "variable": "S1_age_group",
            "text": "请问受访长者常住本街道是否满六个月？",
            "type": "single",
            "required": True,
            "purpose": "screening",
            "researchQuestion": "",
            "construct": "",
            "analysis": "routing",
            "decisionUse": "甄别目标常住受访总体",
            "source": "自编甄别题",
            "choices": [{"code": "1", "label": "是，常住满半年"}, {"code": "2", "label": "否，临时探亲"}],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": None,
        },
        {
            "id": "q-channels",
            "variable": "B1_channels",
            "text": "您日常获取社区助餐菜单信息的渠道有哪些？",
            "type": "multi",
            "required": True,
            "purpose": "background",
            "researchQuestion": "",
            "construct": "",
            "analysis": "description",
            "decisionUse": "识别触达渠道结构",
            "source": "自编背景题",
            "choices": [
                {"code": "1", "label": "社区公告栏"},
                {"code": "2", "label": "网格微信群"},
                {"code": "3", "label": "子女代订小程序"},
            ],
            "min": None,
            "max": None,
            "minLabel": "",
            "maxLabel": "",
            "reverse": False,
            "condition": {"questionId": "q-screen", "codes": ["1"]},
        },
        {
            "id": "q-trust-1",
            "variable": "T1_hygiene",
            "text": "中央厨房明厨亮灶公示让我对餐品卫生感到放心。",
            "type": "likert",
            "required": True,
            "purpose": "research",
            "researchQuestion": "服务信任度测量",
            "construct": "服务信任度",
            "analysis": "measurement",
            "decisionUse": "评估卫生透明感知",
            "source": "改编成熟信任量表",
            "choices": [],
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": False,
            "condition": {"questionId": "q-screen", "codes": ["1"]},
        },
        {
            "id": "q-trust-2",
            "variable": "T2_delay_worry",
            "text": "我经常担心恶劣天气下送餐上门会出现严重延误或饭菜变凉。",
            "type": "likert",
            "required": True,
            "purpose": "research",
            "researchQuestion": "服务信任度反向核验",
            "construct": "服务信任度",
            "analysis": "measurement",
            "decisionUse": "反向测度履约顾虑",
            "source": "改编成熟信任量表",
            "choices": [],
            "min": 1,
            "max": 5,
            "minLabel": "非常不同意",
            "maxLabel": "非常同意",
            "reverse": True,
            "condition": {"questionId": "q-screen", "codes": ["1"]},
        },
    ]
    if not under_three_cfa:
        questions.append(
            {
                "id": "q-trust-3",
                "variable": "T3_traceability",
                "text": "食材留样与营养标签可追溯增强了我的长期订餐信心。",
                "type": "likert",
                "required": True,
                "purpose": "research",
                "researchQuestion": "服务信任度测量",
                "construct": "服务信任度",
                "analysis": "measurement",
                "decisionUse": "核验溯源机制信任增量",
                "source": "改编成熟信任量表",
                "choices": [],
                "min": 1,
                "max": 5,
                "minLabel": "非常不同意",
                "maxLabel": "非常同意",
                "reverse": False,
                "condition": {"questionId": "q-screen", "codes": ["1"]},
            }
        )
    questions.extend(
        [
            {
                "id": "q-wtp",
                "variable": "N1_max_price",
                "text": "您每餐最高愿意承担的自付金额（元）为多少？",
                "type": "number",
                "required": True,
                "purpose": "research",
                "researchQuestion": "支付意愿阈值",
                "construct": "价格承受阈值",
                "analysis": "association",
                "decisionUse": "测算阶梯补贴定价区间",
                "source": "自编连续数值题",
                "choices": [],
                "min": 0,
                "max": 50,
                "minLabel": "",
                "maxLabel": "",
                "reverse": False,
                "condition": {"questionId": "q-screen", "codes": ["1"]},
            },
            {
                "id": "q-open",
                "variable": "O1_suggestion",
                "text": (
                    "您对街道助餐点菜品口味还有哪些改进建议？"
                    if not include_leak
                    else "如有疑问请联系队长学号：2023310889 或邮箱 zhangsan@163.com。"
                ),
                "type": "text",
                "required": False,
                "purpose": "research",
                "researchQuestion": "开放痛点补充",
                "construct": "开放文本编码",
                "analysis": "coding",
                "decisionUse": "互证前哨词簇与对策清单",
                "source": "半开放结尾题",
                "choices": [],
                "min": None,
                "max": None,
                "minLabel": "",
                "maxLabel": "",
                "reverse": False,
                "condition": None,
            },
        ]
    )
    return {
        "schema": "questionnaire-design/v1",
        "classification": "proposed",
        "title": title,
        "objective": "识别社区助餐复购关键触点与阶梯定价区间",
        "population": "辖区 60 周岁及以上常住老年人",
        "geography": "六个样本城区",
        "period": "近六个月",
        "recruitment": "街道—社区—楼栋三阶段分层不等概率抽样",
        "introduction": "依据《中华人民共和国统计法》严格匿名保密。",
        "pilotNotes": "已完成 45 份预调查信效度纯化。",
        "questions": questions,
    }


def _make_compliant_manifest(**overrides: object) -> dict[str, object]:
    manifest = sbr.build_dual_volume_submission_manifest(
        title="“益普索杯”第十七届全国大学生市场调查与分析大赛参赛报告：城市社区老年助餐供需匹配研究",
        artifacts={
            "main_report_docx": b"PK\x03\x04-valid-main-docx-payload",
            "appendix_volume_docx": b"PK\x03\x04-valid-appendix-docx-payload",
            "roadshow_deck_pptx": b"PK\x03\x04-valid-10slide-pptx-payload",
            "defense_checklist_md": "# 评委追问防守手卡\n- 预判评委追问：样本代表性核验\n".encode("utf-8"),
        },
        main_volume_pages=58,
        appendix_volume_pages=16,
        roadshow_slide_count=10,
        has_four_part_defense_notes=True,
        has_simulated_data=False,
    )
    manifest.update(overrides)
    return manifest


def test_submission_bundle_rules_pure_stdlib_zero_cross_role_imports() -> None:
    src_path = Path(__file__).resolve().parents[1] / "src" / "multi_agent" / "submission_bundle_rules.py"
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
        assert mod.split(".")[0] not in forbidden_roots, f"Unexpected non-stdlib import: {mod}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(raw)


def test_dual_volume_bundle_slots_and_constants_contract() -> None:
    assert sbr.EDITION17_MAIN_VOLUME_MAX_PAGES == 65
    assert sbr.EDITION17_ROADSHOW_SLIDE_COUNT == 10
    assert sbr.CFA_MIN_INDICATORS_PER_CONSTRUCT == 3
    assert set(sbr.CODEBOOK_DEFAULT_MISSING_CODES) == {"-99", "-98"}
    assert [s["canonicalFileName"] for s in sbr.DUAL_VOLUME_BUNDLE_SLOTS] == [
        "01_参赛调查报告正本卷.docx",
        "02_独立附录与可复现材料卷.docx",
        "03_总决赛10页路演答辩稿.pptx",
        "04_评委追问防守手卡与合规自检清单.md",
    ]


@pytest.mark.parametrize(
    "case_id,q_spec,expected_scale,expected_domain_sub,expected_rev_formula",
    [
        (
            "single_nominal",
            {"id": "q1", "variable": "Q1", "text": "性别", "type": "single", "choices": [{"code": "1", "label": "男"}, {"code": "2", "label": "女"}], "reverse": False},
            "名义定类尺度",
            "1=男；2=女",
            None,
        ),
        (
            "multi_dichotomous",
            {"id": "q2", "variable": "Q2", "text": "渠道", "type": "multi", "choices": [{"code": "A", "label": "线下"}, {"code": "B", "label": "小程序"}], "reverse": False},
            "多重二分名义尺度（0/1 哑变量组）",
            "子项 0=未选，1=选中（A=线下；B=小程序）",
            None,
        ),
        (
            "likert_5_forward",
            {"id": "q3", "variable": "Q3", "text": "满意度", "type": "likert", "min": 1, "max": 5, "minLabel": "很不满意", "maxLabel": "非常满意", "construct": "整体满意", "reverse": False},
            "5级李克特定序量表",
            "1–5 连续整数（1=很不满意，5=非常满意）",
            None,
        ),
        (
            "likert_5_reverse_6_minus_x",
            {"id": "q4", "variable": "Q4", "text": "排队过久", "type": "likert", "min": 1, "max": 5, "minLabel": "完全不符", "maxLabel": "完全符合", "construct": "服务摩擦", "reverse": True},
            "5级李克特定序量表",
            "1–5 连续整数",
            "6 - x",
        ),
        (
            "likert_7_reverse_8_minus_x",
            {"id": "q5", "variable": "Q5", "text": "信息繁琐", "type": "likert", "min": 1, "max": 7, "minLabel": "极不同意", "maxLabel": "极同意", "construct": "认知负荷", "reverse": True},
            "7级李克特定序量表",
            "1–7 连续整数",
            "8 - x",
        ),
        (
            "likert_0_to_10_nps_reverse",
            {"id": "q6", "variable": "Q6", "text": "投诉倾向", "type": "likert", "min": 0, "max": 10, "minLabel": "绝不", "maxLabel": "必然", "construct": "流失倾向", "reverse": True},
            "11级李克特定序量表",
            "0–10 连续整数",
            "10 - x",
        ),
        (
            "number_bounded",
            {"id": "q7", "variable": "Q7", "text": "月消费额", "type": "number", "min": 0, "max": 2000, "construct": "消费支出", "reverse": False},
            "连续定距/定比尺度",
            "[0, 2000] 有限数值域",
            None,
        ),
        (
            "text_open_coding",
            {"id": "q8", "variable": "Q8", "text": "补充意见", "type": "text", "construct": "质性补充", "analysis": "coding", "reverse": False},
            "非结构化文本编码尺度",
            "自由文本作答",
            None,
        ),
    ],
)
def test_questionnaire_codebook_question_types_scales_and_reverse_formulas(
    case_id: str,
    q_spec: dict[str, object],
    expected_scale: str,
    expected_domain_sub: str,
    expected_rev_formula: str | None,
) -> None:
    assert case_id
    cb = sbr.build_questionnaire_codebook([q_spec])  # type: ignore[arg-type]
    assert cb["schema"] == "questionnaire-codebook/v1"
    assert len(cb["items"]) == 1
    row = cb["items"][0]
    assert row["measurementScale"] == expected_scale
    assert expected_domain_sub in row["validDomain"]
    assert row["reverseFormula"] == expected_rev_formula
    if expected_rev_formula:
        assert row["reverse"] is True
        assert f"x' = {expected_rev_formula}" in row["reverseScoring"]
    else:
        assert row["reverse"] is False
        assert row["reverseScoring"] == "正向计分（原值入模）"


@pytest.mark.parametrize(
    "scenario",
    [
        "full_valid_3_item_cfa",
        "under_3_item_cfa_warning",
        "blind_leak_auto_redaction",
        "broken_forward_skip_warning",
        "unmapped_research_item_warning",
        "optional_non_required_question",
        "dirty_brackets_and_zero_p_stem",
        "empty_questionnaire_graceful",
    ],
)
def test_questionnaire_codebook_skip_routing_cfa_readiness_and_blind_redaction(scenario: str) -> None:
    if scenario == "full_valid_3_item_cfa":
        cb = sbr.build_questionnaire_codebook(_make_sample_questionnaire())
        assert cb["summary"]["totalQuestions"] == 7
        assert cb["summary"]["reverseScoredCount"] == 1
        assert cb["summary"]["conditionalCount"] == 5
        assert cb["summary"]["allConstructsCfaReady"] is True
        assert "仅当 Q1（S1_age_group）选 1 时作答" in cb["items"][1]["skipCondition"]
        assert "-99=条件跳答未观测" in cb["items"][1]["missingValueRule"]
        return

    if scenario == "under_3_item_cfa_warning":
        cb = sbr.build_questionnaire_codebook(_make_sample_questionnaire(under_three_cfa=True))
        assert cb["summary"]["allConstructsCfaReady"] is False
        assert any(w["code"] == "construct_under_three_items" for w in cb["warnings"])
        return

    if scenario == "blind_leak_auto_redaction":
        cb = sbr.build_questionnaire_codebook(_make_sample_questionnaire(include_leak=True), blind_review_safe=True)
        assert cb["redactedIdentity"] is True
        assert any(w["code"] == "blind_identity_redacted" for w in cb["warnings"])
        assert "浙江工商大学" not in cb["appendixBlock"]
        assert "陈海峰" not in cb["appendixBlock"]
        assert "2023310889" not in cb["appendixBlock"]
        assert "zhangsan@163.com" not in cb["appendixBlock"]
        return

    if scenario == "broken_forward_skip_warning":
        bad_q = [
            {
                "id": "q-child",
                "variable": "Q1",
                "text": "后向引用题",
                "type": "single",
                "purpose": "research",
                "construct": "构念A",
                "choices": [{"code": "1", "label": "是"}, {"code": "2", "label": "否"}],
                "condition": {"questionId": "q-later", "codes": ["1"]},
            },
            {
                "id": "q-later",
                "variable": "Q2",
                "text": "排在后面的来源题",
                "type": "single",
                "purpose": "screening",
                "choices": [{"code": "1", "label": "是"}, {"code": "2", "label": "否"}],
                "condition": None,
            },
        ]
        cb = sbr.build_questionnaire_codebook(bad_q)
        assert any(w["code"] == "invalid_skip_condition" for w in cb["warnings"])
        return

    if scenario == "unmapped_research_item_warning":
        cb = sbr.build_questionnaire_codebook(
            [{"id": "q-u", "variable": "Q1", "text": "核心感知", "type": "likert", "purpose": "research", "construct": "", "min": 1, "max": 5}]
        )
        assert any(w["code"] == "unmapped_research_item" for w in cb["warnings"])
        return

    if scenario == "optional_non_required_question":
        cb = sbr.build_questionnaire_codebook(
            [{"id": "q-opt", "variable": "Q1", "text": "选填建议", "type": "text", "required": False, "purpose": "background"}]
        )
        assert cb["items"][0]["skipCondition"] == "全样本选答（无前置跳题）"
        return

    if scenario == "dirty_brackets_and_zero_p_stem":
        cb = sbr.build_questionnaire_codebook(
            [{"id": "q-d", "variable": "Q1", "text": "\u3010测试\u3011显著性 p=0.000 颜色 #FF00AA", "type": "single", "purpose": "background", "choices": [{"code": "1", "label": "\u300c满意\u300d"}]}]
        )
        stem = cb["items"][0]["questionText"]
        assert "p 值按原精度显示为 0.000" in stem and "#FF00AA" not in stem
        assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(cb["appendixBlock"])
        return

    cb_empty = sbr.build_questionnaire_codebook(None)
    assert cb_empty["summary"]["totalQuestions"] == 0
    assert len(cb_empty["codebookSha256"]) == 64


def test_questionnaire_codebook_booktabs_markdown_and_appendix_hygiene() -> None:
    cb = sbr.build_questionnaire_codebook(_make_sample_questionnaire())
    assert "| 题号 | 变量名 | 测量尺度 | 有效编码域 | 反向计分转换 | 缺失值编码 | 跳题前置条件 | 归属构念 | 拟配统计模型 |" in cb["markdownTable"]
    assert r"\toprule" in cb["latexBooktabs"] and r"\midrule" in cb["latexBooktabs"] and r"\bottomrule" in cb["latexBooktabs"]
    assert "6 - x" in cb["markdownTable"]
    assert "-99" in cb["appendixBlock"] and "-98" in cb["appendixBlock"]
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(cb["appendixBlock"])
    assert not PRIVATE_TECH_JARGON_RE.search(cb["appendixBlock"])


@pytest.mark.parametrize(
    "case_id,sections,expected_main_cnt,expected_app_cnt,expected_relocated",
    [
        (
            "clean_main_plus_explicit_appendix",
            [
                {"id": "s-abs", "title": "摘要", "body": "有效样本 618 份。"},
                {"id": "s-ch1", "title": "一、绪论", "body": "研究背景与意义。"},
                {"id": "s-app1", "title": "附录一 正式调查问卷", "body": "匿名问卷全文。"},
            ],
            2,
            1,
            0,
        ),
        (
            "appendix_id_prefix_routed",
            [
                {"id": "s-ch4", "title": "四、实证分析", "body": "回归结果稳健。"},
                {"id": "appendix.codebook", "title": "变量操作化对照表", "body": "Q1 至 Q20 编码说明。"},
            ],
            1,
            1,
            0,
        ),
        (
            "raw_questionnaire_stuffed_in_main_relocated",
            [
                {"id": "s-ch3", "title": "三、问卷设计正文", "body": "Q1. 您的年龄？\nQ2. 您的性别？\nQ3. 您的学历？\nQ4. 您的职业？\nQ5. 您的月收入？\nQ6. 您的就餐频次？"},
            ],
            0,
            1,
            1,
        ),
        (
            "raw_python_code_stuffed_in_main_relocated",
            [
                {"id": "s-ch5", "title": "五、模型代码清单", "body": "import pandas as pd\nimport numpy as np\nimport statsmodels.api as sm\ndef run_ols():\n    pass"},
            ],
            0,
            1,
            1,
        ),
        (
            "chinese_numbered_questions_relocated",
            [
                {"id": "s-ch3b", "title": "三、题本全文", "body": "第 1 题：甄别\n第 2 题：频次\n第 3 题：渠道\n第 4 题：满意度\n第 5 题：意愿"},
            ],
            0,
            1,
            1,
        ),
        (
            "normal_prose_mentioning_two_items_kept_in_main",
            [
                {"id": "s-ch3c", "title": "三、量表设计逻辑", "body": "前哨访谈提炼的痛点映射为服务信任度与配餐时效两个核心构念，每构念包含三道五级量表题。"},
            ],
            1,
            0,
            0,
        ),
        (
            "supplement_material_title_routed",
            [
                {"id": "s-sup", "title": "补充材料：四阶数据清洗剔除台账", "body": "剔除直线作答样本 14 份。"},
            ],
            0,
            1,
            0,
        ),
        (
            "empty_payload_safe",
            [],
            0,
            0,
            0,
        ),
    ],
)
def test_split_report_main_and_appendix_sections_matrix(
    case_id: str,
    sections: list[dict[str, object]],
    expected_main_cnt: int,
    expected_app_cnt: int,
    expected_relocated: int,
) -> None:
    assert case_id
    split_res = sbr.split_report_main_and_appendix_sections({"report": sections})
    assert len(split_res["mainVolumeSections"]) == expected_main_cnt
    assert len(split_res["appendixVolumeSections"]) == expected_app_cnt
    assert len(split_res["relocatedFromMainBody"]) == expected_relocated
    assert split_res["mainPageLimit"] == 65


@pytest.mark.parametrize(
    "case_id,mutator,expect_passed,expected_error_code",
    [
        ("compliant_empirical_58_pages", lambda m: None, True, None),
        (
            "compliant_boundary_exact_65_pages",
            lambda m: m["pageLedger"].update({"mainVolumePages": 65}),
            True,
            None,
        ),
        (
            "compliant_dict_keyed_artifacts",
            lambda m: m.update(
                {
                    "files": {
                        s["slotId"]: {
                            "fileName": s["canonicalFileName"],
                            "bytes": 1024,
                            "sha256": hashlib.sha256(s["slotId"].encode("utf-8")).hexdigest(),
                        }
                        for s in sbr.DUAL_VOLUME_BUNDLE_SLOTS
                    }
                }
            ),
            True,
            None,
        ),
        (
            "honest_simulated_practice_bundle",
            lambda m: m["dataProvenance"].update(
                {
                    "classification": "simulated",
                    "hasSimulatedData": True,
                    "simulatedDisclosed": True,
                    "officialSubmissionClaimed": False,
                    "statement": "当前包含教学模拟演练快照，仅作排版演练。",
                }
            ),
            True,
            None,
        ),
        (
            "missing_main_report_docx",
            lambda m: m.update({"files": [f for f in m["files"] if f["slotId"] != "main_report_docx"]}),
            False,
            "missing_required_bundle_artifact",
        ),
        (
            "missing_appendix_volume_docx",
            lambda m: m.update({"files": [f for f in m["files"] if f["slotId"] != "appendix_volume_docx"]}),
            False,
            "missing_required_bundle_artifact",
        ),
        (
            "missing_roadshow_pptx",
            lambda m: m.update({"files": [f for f in m["files"] if f["slotId"] != "roadshow_deck_pptx"]}),
            False,
            "missing_required_bundle_artifact",
        ),
        (
            "missing_defense_checklist_md",
            lambda m: m.update({"files": [f for f in m["files"] if f["slotId"] != "defense_checklist_md"]}),
            False,
            "missing_required_bundle_artifact",
        ),
        (
            "zero_byte_artifact",
            lambda m: m["files"][0].update({"bytes": 0}),
            False,
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "invalid_short_sha256",
            lambda m: m["files"][1].update({"sha256": "abc123"}),
            False,
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "uppercase_sha256_rejected",
            lambda m: m["files"][2].update({"sha256": "A" * 64}),
            False,
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "wrong_file_extension",
            lambda m: m["files"][0].update({"fileName": "01_参赛调查报告正本卷.pdf"}),
            False,
            "invalid_artifact_sha256_or_empty",
        ),
        (
            "main_pages_66_exceeds_budget",
            lambda m: m["pageLedger"].update({"mainVolumePages": 66}),
            False,
            "main_volume_page_budget_exceeded",
        ),
        (
            "main_pages_95_severe_overflow",
            lambda m: m["pageLedger"].update({"mainVolumePages": 95}),
            False,
            "main_volume_page_budget_exceeded",
        ),
        (
            "main_pages_zero_invalid",
            lambda m: m["pageLedger"].update({"mainVolumePages": 0}),
            False,
            "main_volume_page_budget_exceeded",
        ),
        (
            "unsplit_appendix_flag_true",
            lambda m: m["pageLedger"].update({"unsplitAppendixInMain": True}),
            False,
            "appendix_not_split_into_independent_volume",
        ),
        (
            "embedded_appendix_section_in_main_volume",
            lambda m: m.update({"mainVolumeSections": [{"id": "s-app", "title": "附录一 调查问卷", "body": "题本"}]}),
            False,
            "appendix_not_split_into_independent_volume",
        ),
        (
            "zero_page_appendix_volume",
            lambda m: m["pageLedger"].update({"appendixVolumePages": 0}),
            False,
            "appendix_not_split_into_independent_volume",
        ),
        (
            "roadshow_only_7_slides",
            lambda m: m["roadshow"].update({"slideCount": 7}),
            False,
            "roadshow_slide_or_defense_notes_incomplete",
        ),
        (
            "roadshow_missing_defense_notes",
            lambda m: m["roadshow"].update({"hasDefenseNotes": False}),
            False,
            "roadshow_slide_or_defense_notes_incomplete",
        ),
        (
            "blind_leak_concrete_university_in_title",
            lambda m: m.update({"title": "复旦大学经济学院社区养老助餐调查报告"}),
            False,
            "blind_review_anonymity_violation",
        ),
        (
            "blind_leak_advisor_name_in_metadata",
            lambda m: m.update({"author": "指导教师：刘建国"}),
            False,
            "blind_review_anonymity_violation",
        ),
        (
            "simulated_data_undisclosed",
            lambda m: m["dataProvenance"].update({"hasSimulatedData": True, "simulatedDisclosed": False}),
            False,
            "simulated_data_undisclosed_or_misrepresented",
        ),
        (
            "simulated_data_falsely_claimed_official_submission",
            lambda m: m["dataProvenance"].update(
                {"hasSimulatedData": True, "simulatedDisclosed": True, "officialSubmissionClaimed": True}
            ),
            False,
            "simulated_data_undisclosed_or_misrepresented",
        ),
    ],
)
def test_audit_dual_volume_submission_manifest_matrix(
    case_id: str,
    mutator,
    expect_passed: bool,
    expected_error_code: str | None,
) -> None:
    manifest = _make_compliant_manifest()
    mutator(manifest)
    audit = sbr.audit_dual_volume_submission_manifest(manifest)
    assert audit["schema"] == "dual-volume-manifest-audit/v1"
    assert audit["mainVolumeMaxPages"] == 65
    assert audit["passed"] is expect_passed, f"{case_id}: unexpected audit result {audit}"
    if expected_error_code is not None:
        assert expected_error_code in audit["errorCodes"], f"{case_id}: expected {expected_error_code} in {audit['errorCodes']}"
    else:
        assert audit["errorCodes"] == []
    for f in audit["findings"]:
        assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(f["message"])
        assert not PRIVATE_TECH_JARGON_RE.search(f["message"])


def test_wave37_mechanism_and_bundle_constants_and_error_guards() -> None:
    assert skill_guidance.NATIONAL_AWARD_MAIN_VOLUME_MAX_PAGES == 65
    assert skill_guidance.NATIONAL_AWARD_MODERATION_VIF_MAX == 10.0
    assert skill_guidance.NATIONAL_AWARD_SIMPLE_SLOPE_LEVELS == ("-1 SD", "Mean", "+1 SD")
    assert skill_guidance.NATIONAL_AWARD_SUBGROUP_MIN_N_WARN == 30
    assert skill_guidance.NATIONAL_AWARD_DID_PARALLEL_TREND_MIN_P == 0.05
    assert skill_guidance.NATIONAL_AWARD_CODEBOOK_MISSING_CODES == ("-99", "-98")
    assert len(skill_guidance.NATIONAL_AWARD_DUAL_VOLUME_FOUR_PIECES) == 4
    assert set(skill_guidance.CHAMPION_MECHANISM_AND_BUNDLE_CONTRACTS) == {
        "MODERATION_SLOPES",
        "SUBGROUP_FOREST",
        "DID_PARALLEL_TREND",
        "QUESTIONNAIRE_CODEBOOK",
        "DUAL_VOLUME_BUNDLE",
    }
    for bad in ("", "  ", None):
        with pytest.raises(ValueError):
            skill_guidance.build_mechanism_and_codebook_writing_prompt(bad)  # type: ignore[arg-type]
    with pytest.raises(KeyError):
        skill_guidance.build_mechanism_and_codebook_writing_prompt("unknown_mech_xyz")


@pytest.mark.parametrize(
    "alias,canonical_code,required_tokens",
    [
        ("MODERATION_SLOPES", "MODERATION_SLOPES", ("均值中心化", "VIF < 10", "-1 SD", "Mean", "+1 SD", "ΔR²")),
        ("moderation", "MODERATION_SLOPES", ("均值中心化", "VIF > 10", "简单斜率")),
        ("moderation-slopes", "MODERATION_SLOPES", ("X_c × W_c", "95% 置信区间")),
        ("simple_slopes", "MODERATION_SLOPES", ("-1 SD", "+1 SD", "置信带图")),
        ("SUBGROUP_FOREST", "SUBGROUP_FOREST", ("n_g < 30", "β_g", "p_interaction", "亚组森林图")),
        ("subgroup", "SUBGROUP_FOREST", ("p_interaction", "零效应参考虚线")),
        ("subgroup-forest", "SUBGROUP_FOREST", ("n_g", "p_interaction")),
        ("heterogeneity", "SUBGROUP_FOREST", ("异质性", "p_interaction")),
        ("DID_PARALLEL_TREND", "DID_PARALLEL_TREND", ("Treat × Post", "p_pre > 0.05", "平行趋势", "安慰剂")),
        ("did", "DID_PARALLEL_TREND", ("Treat × Post", "单期横截面")),
        ("did-parallel-trend", "DID_PARALLEL_TREND", ("p_pre > 0.05", "稳健标准误")),
        ("QUESTIONNAIRE_CODEBOOK", "QUESTIONNAIRE_CODEBOOK", ("6 - x", "-99", "-98", "跳题前置")),
        ("codebook", "QUESTIONNAIRE_CODEBOOK", ("变量编码簿", "-99", "-98")),
        ("DUAL_VOLUME_BUNDLE", "DUAL_VOLUME_BUNDLE", ("<= 65 页", "独立附录与可复现材料卷", "SHA-256")),
        ("dual-volume", "DUAL_VOLUME_BUNDLE", ("<= 65 页", "模拟演练数据")),
    ],
)
def test_build_mechanism_and_codebook_writing_prompt_all_aliases(
    alias: str,
    canonical_code: str,
    required_tokens: tuple[str, ...],
) -> None:
    via_mech = skill_guidance.build_mechanism_and_codebook_writing_prompt(alias)
    via_unified = skill_guidance.build_specialty_model_writing_prompt(alias)
    canonical = skill_guidance.build_mechanism_and_codebook_writing_prompt(canonical_code)
    assert via_mech == via_unified == canonical
    assert f"（{canonical_code} · " in via_mech
    for tok in required_tokens:
        assert tok in via_mech, f"Missing {tok!r} in {via_mech!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(via_mech)
    assert not PRIVATE_TECH_JARGON_RE.search(via_mech)


@pytest.mark.parametrize(
    "node_id,expected_cues",
    [
        ("design.content", ("变量编码簿", "6 - x", "-99", "-98")),
        ("design.sampling", ("Treat × Post", "p_pre > 0.05", "平行趋势")),
        ("compare.tests", ("n_g < 30", "p_interaction", "亚组森林图")),
        ("segments.cluster", ("p_interaction", "亚组森林图")),
        ("drivers.model", ("均值中心化", "VIF < 10", "-1 SD", "p_interaction", "Treat × Post", "p_pre > 0.05")),
        ("diagnosis.problems", ("均值中心化", "-1 SD", "+1 SD")),
        ("plan.priority", ("简单斜率", "p_interaction")),
        ("appendix.questionnaire", ("变量编码簿", "6 - x", "-99", "<= 65 页")),
        ("appendix.fieldwork_cleaning", ("变量编码簿", "-98", "<= 65 页")),
        ("conclusion.limits", ("<= 65 页", "Treat × Post", "独立附录与可复现材料卷")),
    ],
)
def test_wave37_grand_finals_guidance_nodes_embed_moderation_subgroup_did_and_codebook(
    node_id: str,
    expected_cues: tuple[str, ...],
) -> None:
    text = skill_guidance.section_grand_finals_guidance(node_id)
    for cue in expected_cues:
        assert cue in text, f"Node {node_id!r} missing {cue!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(text)
    assert not PRIVATE_TECH_JARGON_RE.search(text)


@pytest.mark.parametrize(
    "role,expected_cues",
    [
        (AgentRole.RESEARCH, ("前哨", "Cohen's κ > 0.80", "统计悬念过渡桥")),
        (AgentRole.SURVEY, ("调查问卷变量编码簿与构念操作化对照表", "6 - x", "-99", "-98")),
        (AgentRole.DATA, ("VIF < 10", "-1 SD / Mean / +1 SD", "p_interaction", "Treat × Post", "p_pre > 0.05")),
        (AgentRole.WRITING, ("均值中心化", "p_interaction", "p_pre > 0.05", "双卷四件套", "6 - x")),
        (AgentRole.REVIEWER, ("双卷四件套", "VIF > 10", "平行趋势", "p_interaction", "<= 65 页")),
    ],
)
def test_wave37_role_corpus_guidance_mounts_mechanism_codebook_and_dual_volume_rules(
    role: AgentRole,
    expected_cues: tuple[str, ...],
) -> None:
    rendered = skill_guidance.role_corpus_guidance(role)
    for cue in expected_cues:
        assert cue in rendered, f"Role {role} missing {cue!r}"
    assert not FORBIDDEN_LITERAL_BRACKETS_RE.search(rendered)


def test_audit_dual_volume_manifest_accepts_frontend_competition_manifest_v1_shape() -> None:
    fe_manifest = {
        "schema": "CompetitionSubmissionManifest/v1",
        "edition": "第十七届",
        "reportTitle": "城市社区老年助餐服务供需匹配研究",
        "compliant": True,
        "files": [
            {
                "slot": "main_report_docx",
                "filename": "01_参赛调查报告正本卷.docx",
                "bytes": 48120,
                "sha256": hashlib.sha256(b"fe-main").hexdigest(),
            },
            {
                "slot": "appendix_volume_docx",
                "filename": "02_独立附录与可复现材料卷.docx",
                "bytes": 24980,
                "sha256": hashlib.sha256(b"fe-app").hexdigest(),
            },
            {
                "slot": "roadshow_pptx",
                "filename": "03_总决赛10页路演答辩稿.pptx",
                "bytes": 61200,
                "sha256": hashlib.sha256(b"fe-pptx").hexdigest(),
            },
            {
                "slot": "defense_handcard_md",
                "filename": "04_评委追问防守手卡与合规自检清单.md",
                "bytes": 8420,
                "sha256": hashlib.sha256(b"fe-md").hexdigest(),
            },
        ],
        "pageLedger": {
            "edition": "第十七届",
            "mainPageLimit": 65,
            "mainEstimatedPages": 54,
            "mainWithinLimit": True,
            "appendixEstimatedPages": 14,
            "appendixStandaloneVolume": True,
            "roadshowSlideCount": 10,
            "defenseNotesCompleteCount": 10,
        },
        "blindReview": {
            "passed": True,
            "redactedCount": 0,
            "remainingLeakCount": 0,
            "findings": [],
        },
        "dataHonesty": {
            "hasSimulatedData": False,
            "honestSimulationDisclosure": True,
            "disclosureStatement": "全部结果基于实地抽样锁定数据。",
        },
        "checklist": {
            "mainVolumeWithin65Pages": True,
            "appendixSeparatedIntoStandaloneDocx": True,
            "roadshowTenSlidesReady": True,
            "defenseNotesAllFourSectionsReady": True,
            "blindReviewZeroLeaks": True,
            "dataProvenanceDeclared": True,
        },
    }
    audit = sbr.audit_dual_volume_submission_manifest(fe_manifest)
    assert audit["passed"] is True
    assert audit["readyForOfficialSubmission"] is True
    assert audit["errorCount"] == 0
    assert len(audit["matchedSlots"]) == 4
