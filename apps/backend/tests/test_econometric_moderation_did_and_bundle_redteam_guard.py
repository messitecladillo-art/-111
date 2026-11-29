"""Permanent CI guard #50 (CI-BE-50): Econometric Moderation, DID Parallel-Trend & Main-Body Bundle Red-Team Guard (Wave 37).

Milestone 50th backend permanent CI guard locking down the 3 Econometric Mechanism &
17th-Edition Dual-Volume Main-Body red-team interceptors in `apps/backend/src/multi_agent/pre_submission_rules.py`
(re-exported via `pre_submission_gate.py` and served on `POST /api/reports/preflight-audit`):
1. `uncentered_moderation_or_high_vif` <-> `moderationUncenteredVif`:
   - Catches multiplicative interaction / moderation models built on uncentered raw variables,
     observed post-estimation VIF > 10 multicollinearity distortion, or moderation significance
     claims missing both centering and -1 SD / +1 SD simple slopes decomposition;
   - Preserves mean-centered / Z-score standardized interactions (including pre-centering VIF > 10
     contrasted with post-centering VIF < 10), Johnson-Neyman / +/-1 SD simple slopes, non-significant
     honest reporting, and methodological warnings.
2. `did_without_parallel_trend` <-> `didMissingParallelTrend`:
   - Catches Difference-in-Differences (DID) claims completely omitting pre-treatment parallel-trend /
     event-study verification, explicitly failing parallel trends, or forcing DID onto pure single-wave
     cross-sectional surveys lacking pre/post time or cohort dimensions;
   - Preserves multi-period DID with `p_pre > 0.05` / event-study parallel trends, cross-chapter
     methodology-to-empirical parallel-trend documentation, future research outlooks, and prohibitions.
3. `raw_appendix_stuffed_in_main_body` <-> `rawAppendixInMainBody`:
   - Catches non-appendix main-body sections stuffing full raw questionnaire item lists (`>= 5` `Q1..Q5` /
     `第1题..第5题` items or multi-choice checkbox blocks) or raw Python / R / Stata source code listings
     that crowd out the <= 65-page main-body budget;
   - Preserves independent appendix sections (`附录一..四`), inline item references (`Q4`, `Q26`),
     compact construct mapping tables, and prose software citations.
"""
from __future__ import annotations

import ast
from copy import deepcopy
from datetime import timedelta
from pathlib import Path
import re
from typing import Any

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import Base, Member, Project, Session as DbSessionModel, Team, User, now
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent import pre_submission_rules as rules_mod
from multi_agent.agents.writing_agent.services import pre_submission_gate as gate_facade

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
EXPECTED_ECONOMETRIC_VOLUME_CODES = (
    "uncentered_moderation_or_high_vif",
    "did_without_parallel_trend",
    "raw_appendix_stuffed_in_main_body",
)
EXPECTED_ECONOMETRIC_VOLUME_PARITY_MAP = {
    "uncentered_moderation_or_high_vif": "moderationUncenteredVif",
    "did_without_parallel_trend": "didMissingParallelTrend",
    "raw_appendix_stuffed_in_main_body": "rawAppendixInMainBody",
}

_CHINESE_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}]")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0\.0+(?![0-9])")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
_PRIVATE_JARGON_RE = re.compile(r"\b(?:ReAct|EpistemicGraph|BYOK)\b|Track\s*[12]|\bQ/A\b", re.IGNORECASE)
_TRACEBACK_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|(?<![A-Za-z])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>]+"
    r"|/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+"
)


def _assert_audit_hygiene(audit_res: dict[str, Any]) -> None:
    assert audit_res["ok"] is True
    assert isinstance(audit_res["passed"], bool)
    assert isinstance(audit_res["score"], int) and 0 <= audit_res["score"] <= 100
    for chk in audit_res["checks"]:
        for key in ("title", "message"):
            txt = chk[key]
            assert isinstance(txt, str) and len(txt) >= 4
            assert _CHINESE_RE.search(txt), f"Expected Chinese prose in {key}: {txt}"
            assert not _FORBIDDEN_BRACKETS_RE.search(txt), f"Forbidden bracket in {key}: {txt}"
            assert "**" not in txt, f"Bare markdown bold in {key}: {txt}"
            assert not _ZERO_P_RE.search(txt), f"Zero p-value notation in {key}: {txt}"
            assert not _HEX_COLOR_RE.search(txt), f"Raw hex color in {key}: {txt}"
            assert not _PRIVATE_JARGON_RE.search(txt), f"Private jargon or Q/A in {key}: {txt}"
            assert not _TRACEBACK_OR_PATH_RE.search(txt), f"Host path or traceback in {key}: {txt}"


def _clean_dual_volume_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "聚焦城市社区智慧助餐服务供需错配与复购转化机制，本研究在某高校调研团队匿名规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.35 核算样本并回收有效问卷 648 份。综合运用均值中心化调节简单斜率模型、多亚组异质性森林图与"
        "多期准自然实验双重差分模型（通过事前平行趋势检验）开展递进检验，发现计价透明与送餐准点同持续复购意愿显著正相关（p < 0.0001），"
        "数字协同支持在正负一倍标准差水平上呈现稳健正向调节作用。据此按第十七届双卷规范构建四要素靶向改进方案。"
    )
    payload: dict[str, Any] = {
        "title": "餐桌上的数字信任：城市社区智慧助餐复购机制与双卷合规调查研究",
        "subtitle": "基于 648 份分层抽样问卷与试点追踪的实证分析",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 56,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、调查方案与构念操作化设计",
                "body": (
                    "采用街道—社区—住户三阶段分层抽样（Deff = 1.35，有效样本 n=648），正文仅保留核心构念与题项映射汇总（对应 Q5–Q16），"
                    "完整问卷题本与变量编码簿统一置于独立附录分卷。\n表 2-1 核心构念操作化映射表"
                ),
            },
            {
                "id": "s-mod",
                "title": "三、均值中心化调节效应与简单斜率检验",
                "body": (
                    "对自变量服务可达性与调节变量数字协同支持执行均值中心化处理（中心化前乘积项 VIF=23.6，中心化后最大 VIF=1.31），"
                    "交互项 X_c × W_c 显著为正（β=0.192，ΔR²=0.034，p < 0.0001）；进一步在调节变量 -1 SD、Mean、+1 SD 三档水平下开展简单斜率分解，"
                    "高调节水平组简单斜率为 0.48（95% 置信区间 0.33 至 0.63），低调节水平组简单斜率为 0.11。\n图 3-1 高低调节水平简单斜率交互图"
                ),
            },
            {
                "id": "s-did",
                "title": "四、试点街道准自然实验双重差分估计",
                "body": (
                    "依托试点前后两期追踪面板构建双重差分（DID）模型，Treat × Post 净关联估计值为 0.138（稳健标准误 0.029，p < 0.0001）；"
                    "事前平行趋势前置检验显示政策实施前各前导期系数联合不显著（p_pre = 0.462 > 0.05），虚拟冲击期安慰剂核验未见伪效应。\n"
                    "表 4-1 双重差分与平行趋势检验汇总"
                ),
            },
            {
                "id": "s-act",
                "title": "五、靶向改进建议与研究局限",
                "body": "建议街道民政科与助餐运营方前置公示阶梯补贴明细，以 30 天复购提升 10 个百分点为验收红线；研究局限方面谨守样本外推边界。",
            },
            {
                "id": "s-app",
                "title": "附录 合规与辅助工具使用声明",
                "body": "赛队院校脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


# ===========================================================================
# 1. Registry Constants, 10-Rule Unified Bijection & Architectural Purity
# ===========================================================================


def test_econometric_and_volume_rule_codes_and_benchmark_parity_exact_contract():
    assert rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES == EXPECTED_ECONOMETRIC_VOLUME_CODES
    assert rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP == EXPECTED_ECONOMETRIC_VOLUME_PARITY_MAP
    assert set(rules_mod.ECONOMETRIC_AND_VOLUME_RULES.keys()) == set(EXPECTED_ECONOMETRIC_VOLUME_CODES)

    # Verify all 10 Wave 35 + Wave 36 + Wave 37 backend red-team codes & frontend benchmark IDs are mutually disjoint
    all_10_py = (
        *rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
        *rules_mod.NARRATIVE_COHERENCE_RULE_CODES,
        *rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES,
    )
    all_10_ts = (
        *rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP.values(),
        *rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP.values(),
        *rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP.values(),
    )
    assert len(all_10_py) == len(set(all_10_py)) == 10
    assert len(all_10_ts) == len(set(all_10_ts)) == 10

    for code in EXPECTED_ECONOMETRIC_VOLUME_CODES:
        meta = rules_mod.ECONOMETRIC_AND_VOLUME_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == EXPECTED_ECONOMETRIC_VOLUME_PARITY_MAP[code]
        assert meta["category"] in {"statistics", "formatting"}
        assert meta["severity"] in {"error", "warn"}
        for field in ("title", "remediation"):
            val = meta[field]
            assert _CHINESE_RE.search(val)
            assert not _FORBIDDEN_BRACKETS_RE.search(val)
            assert "**" not in val
            assert not _PRIVATE_JARGON_RE.search(val)


def test_pre_submission_rules_retains_zero_cross_role_or_framework_imports():
    rules_path = Path(__file__).resolve().parents[1] / "src" / "multi_agent" / "pre_submission_rules.py"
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
        assert not mod.startswith("multi_agent.agents."), f"Cross-role import forbidden: {mod}"
        assert not mod.startswith("multi_agent.workflow"), f"Workflow import forbidden: {mod}"


# ===========================================================================
# 2. Compliant Econometric & Dual-Volume Reports (Zero False Positives)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_dual_volume_exemplar_100", lambda _d: None),
        (
            "moderation_zscore_standardized_with_johnson_neyman_region_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "对连续自变量与调节变量实施 Z-score 标准化处理后（VIF=1.42），乘积交互项显著（p < 0.01），"
                    "采用 Johnson-Neyman 检验划定调节效应显著区间。\n图 3-1 J-N 显著域"
                )
            ),
        ),
        (
            "moderation_centered_with_high_low_group_slopes_and_vif_9_8_boundary_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "经均值中心化处理后最大 VIF=9.8，交互项显著正向调节主路径，高调节组斜率为 0.51，低调节组斜率为 0.14。\n"
                    "表 3-1 调节回归结果"
                )
            ),
        ),
        (
            "moderation_nonsignificant_interaction_honestly_reported_ok",
            lambda d: d["sections"][2].update(
                body="经均值中心化处理后（VIF=1.18），交互项系数 p = 0.384 不显著，样本内未检出显著调节作用。\n表 3-1 检验表"
            ),
        ),
        (
            "moderation_methodological_warning_against_uncentered_high_vif_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "采用分层抽样（Deff=1.35，n=648）；建模规范严禁未做均值中心化直接构造乘积项以免引发高 VIF 共线性失真。\n"
                    "表 2-1 规范说明"
                )
            ),
        ),
        (
            "did_event_study_dynamic_leads_parallel_trend_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "基于三期追踪数据构建多期双重差分模型（Treat × Post 系数 0.152，p < 0.0001），"
                    "事件研究法动态效应前导期系数均围绕零轴波动且不显著，支持共同趋势假定。\n图 4-1 事件研究法动态系谱"
                )
            ),
        ),
        (
            "did_parallel_trend_documented_in_earlier_methodology_section_ok",
            lambda d: (
                d["sections"][1].update(
                    body=(
                        "采用分层抽样（Deff=1.35，n=648），对试点街道前后两期数据已完成事前平行趋势检验（p_pre=0.52）。\n"
                        "表 2-1 方案"
                    )
                ),
                d["sections"][3].update(
                    body="双重差分 DID 回归估计显示政策净效应为 0.141（稳健标准误 0.032，p < 0.0001）。\n表 4-1 DID 估计"
                ),
            ),
        ),
        (
            "did_mentioned_only_in_future_research_outlook_on_cross_sectional_study_ok",
            lambda d: (
                d["sections"].pop(3),
                d["sections"][3].update(
                    body=(
                        "建议民政部门前置公示补贴细则；研究局限与展望：本调查属单期横截面问卷，未采用双重差分 DID 模型，"
                        "未来研究可结合多波次面板追踪引入双重差分进一步识别政策净效应。"
                    )
                ),
            ),
        ),
        (
            "did_methodological_prohibition_on_single_wave_survey_ok",
            lambda d: (
                d["sections"].pop(3),
                d["sections"][1].update(
                    body="采用分层抽样（Deff=1.35，n=648），单期横截面数据严禁硬套双重差分 DID 模型。\n表 2-1 边界"
                ),
            ),
        ),
        (
            "main_body_4_bare_q_lines_below_threshold_of_5_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648）重点核对四道代表性题干：\n"
                    "Q1. 您近一个月助餐就餐频次？\n"
                    "Q2. 您步行至助餐点所需分钟数？\n"
                    "Q3. 您对菜品低盐适老程度评分？\n"
                    "Q4. 您下月继续订餐意愿？\n"
                    "表 2-1 代表题项说明"
                )
            ),
        ),
        (
            "main_body_prose_software_package_citation_without_code_dump_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "采用分层抽样（Deff=1.35，n=648），统计计算依托 Python 3.11 环境下的 statsmodels、scipy 与 scikit-learn 软件包完成。\n"
                    "表 2-1 工具环境"
                )
            ),
        ),
        (
            "raw_questionnaire_inside_appendix_section_exempt_from_main_body_rule",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-q",
                    "title": "附录一 正式调查问卷题本",
                    "body": (
                        "Q1. 您的年龄区间？\nQ2. 您的居住方式？\nQ3. 您的就餐频次？\n"
                        "Q4. 您的步行耗时？\nQ5. 您的菜品评分？\nQ6. 您的复购意愿？"
                    ),
                }
            ),
        ),
        (
            "raw_python_code_inside_appendix_section_exempt_from_main_body_rule",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-code",
                    "title": "附录二 可复现分析脚本",
                    "body": "```python\nimport pandas as pd\nimport statsmodels.api as sm\ndf = pd.read_csv('clean.csv')\n```",
                }
            ),
        ),
        (
            "bibliography_citing_moderation_and_did_papers_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "温忠麟. 调节效应未做均值中心化与 VIF 共线性研究. 心理学报, 2025.\n"
                        "陈强. 双重差分 DID 平行趋势检验方法演进. 经济研究, 2025."
                    ),
                }
            ),
        ),
        (
            "structured_moderation_snapshot_low_vif_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-mod-ok",
                        "title": "表 3-2 均值中心化调节回归表",
                        "method": "moderation",
                        "headers": ["变量", "回归系数", "中心化后 VIF"],
                        "rows": [["可达性_c", 0.31, 1.24], ["协同支持_c", 0.27, 1.19], ["可达性_c×协同支持_c", 0.19, 1.31]],
                    }
                ]
            ),
        ),
        (
            "structured_did_snapshot_with_parallel_trend_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-did-ok",
                        "title": "表 4-2 双重差分估计与平行趋势",
                        "method": "did",
                        "headers": ["估计项", "系数", "事前平行趋势 p_pre"],
                        "rows": [["Treat × Post", 0.138, 0.462]],
                    }
                ]
            ),
        ),
        (
            "moderation_mean_centered_english_term_and_pm_1sd_slopes_ok",
            lambda d: d["sections"][2].update(
                body="自变量与调节变量完成 mean-centered 处理（VIF=1.15），交互项显著并汇报 ±1 SD 简单斜率。\n表 3-1 斜率表"
            ),
        ),
        (
            "did_common_trends_and_placebo_test_verified_ok",
            lambda d: d["sections"][3].update(
                body="多期双重差分 Treat × Post 显著为正（p < 0.001），共同趋势检验与虚拟期安慰剂核验均稳健通过。\n图 4-1 平行趋势"
            ),
        ),
        (
            "main_body_construct_table_referencing_item_ranges_q1_to_q32_ok",
            lambda d: d["sections"][1].update(
                body="采用分层抽样（Deff=1.35，n=648），正式问卷共 32 题（Q1–Q4 为人口背景，Q5–Q16 为核心量表，Q17–Q32 为行为意向）。\n表 2-1 结构"
            ),
        ),
    ],
)
def test_compliant_econometric_and_dual_volume_reports_zero_false_positives(case_id: str, mutator):
    draft = _clean_dual_volume_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_ECONOMETRIC_VOLUME_CODES)), f"[{case_id}] false positive: {res['checks']}"
    assert res["passed"] is True


# ===========================================================================
# 3. Adversarial Pitfall Matrix Across All 3 Wave 37 Rules (39 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code", "expected_severity"),
    [
        # --- Rule 1: uncentered_moderation_or_high_vif (13 cases) ---
        (
            "moderation_uncentered_raw_product_plus_vif_19_4",
            lambda d: d["sections"][2].update(
                body="检验调节效应时未做均值中心化处理，直接引入乘积交互项，模型方差膨胀因子 VIF 高达 19.4。\n表 3-1 调节模型"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_raw_uncentered_variables_multiplied_directly",
            lambda d: d["sections"][2].update(
                body="在交互调节回归中直接将原始未中心化变量相乘构造交互项，估计结果显示交互项显著。\n表 3-1 调节表"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_observed_vif_14_8_multicollinearity_distortion",
            lambda d: d["sections"][2].update(
                body="构建乘积交互项检验调节作用，回归诊断显示交互项 VIF=14.8，表明存在显著正向调节效应。\n表 3-1 结果"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_borderline_vif_10_5_exceeds_10_cutoff",
            lambda d: d["sections"][2].update(
                body="调节效应模型经均值中心化与简单斜率检验后，交互项 VIF 最大值为 10.5。\n表 3-1 诊断"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_explicitly_uncentered_without_vif_reported",
            lambda d: d["sections"][2].update(
                body="本研究构建调节效应模型时不做中心化，直接拟合自变量与调节变量乘积项。\n表 3-1 回归"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_significant_claim_explicitly_missing_simple_slopes",
            lambda d: d["sections"][2].update(
                body="经均值中心化后交互项调节效应显著（p < 0.01），但本研究未报告简单斜率分解图与条件斜率。\n表 3-1 回归"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_significant_positive_claim_missing_both_centering_and_slopes",
            lambda d: d["sections"][2].update(
                body="引入交互项检验调节模型，结果显示交互项 X×W 显著（β=0.26，p < 0.01），发挥显著正向调节作用。\n表 3-1 交互"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_buffering_negative_claim_missing_centering_and_slopes",
            lambda d: d["sections"][2].update(
                body="调节机制检验发现社区支持对步行距离与复购关系具有显著负向调节效应（p < 0.001）。\n表 3-1 调节"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_unstandardized_and_uncentered_admission",
            lambda d: d["sections"][2].update(
                body="在调节作用分析中，未经标准化且未中心化即计算乘积交互项纳入多元回归。\n表 3-1 模型"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_vif_spiked_to_32_1",
            lambda d: d["sections"][2].update(
                body="加入乘积交互项开展调节效应估计后，模型 VIF 飙升至 32.1，标准误明显扩大。\n表 3-1 共线性"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_omitted_simple_slopes_admission",
            lambda d: d["sections"][2].update(
                body="均值中心化后交互项显著成立（p < 0.01），因篇幅限制省略简单斜率分解。\n表 3-1 模型"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_high_vif_in_structured_section_blocks",
            lambda d: d["sections"][2].update(
                body="",
                blocks=[{"kind": "paragraph", "text": "调节效应回归未做均值中心化，交互项 VIF 达到 17.3。\n表 3-1 交互表"}],
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_high_vif_in_structured_result_snapshot",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-mod-bad",
                        "title": "表 3-2 调节效应回归估计",
                        "method": "moderation",
                        "headers": ["变量", "系数", "VIF"],
                        "rows": [["X×W", 0.28, 16.4]],
                    }
                ]
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        # --- Rule 2: did_without_parallel_trend (13 cases) ---
        (
            "did_treat_post_reported_without_any_parallel_trend_check",
            lambda d: d["sections"][3].update(
                body="采用双重差分（DID）模型评估助餐补贴政策效应，Treat × Post 系数为 0.164（p < 0.0001），表明补贴显著促进签约。\n表 4-1 DID"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_chinese_shuangchongchafen_model_missing_pre_trend",
            lambda d: d["sections"][3].update(
                body="基于试点与非试点街道面板构建双重差分模型，估计政策净效应达 12.8 个百分点（p < 0.01）。\n表 4-1 估计"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_forced_on_single_wave_cross_sectional_questionnaire",
            lambda d: d["sections"][3].update(
                body="本研究基于单期横截面问卷构建双重差分 DID 模型，比较补贴街道与非补贴街道差异。\n表 4-1 截面 DID"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_forced_on_pure_cross_section_without_time_dimension",
            lambda d: d["sections"][3].update(
                body="在无政策前后期时间维度的纯横截面样本上硬套双重差分法估计处理效应。\n表 4-1 估计"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_treating_awareness_groups_as_pre_post_on_single_cross_section",
            lambda d: d["sections"][3].update(
                body="双重差分分析仅有一期截面，把知晓与否直接当作前后期构造交互项。\n表 4-1 交互"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_explicitly_skipping_parallel_trend_test",
            lambda d: d["sections"][3].update(
                body="依托两期面板运行双重差分 DID 回归（系数 0.15，p < 0.01），因期数受限未进行事前平行趋势检验。\n表 4-1 结果"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_failing_parallel_trend_yet_claiming_effect",
            lambda d: d["sections"][3].update(
                body="构建双重差分模型估计补贴效应，尽管样本未通过平行趋势检验，但交互项依然显著为正。\n表 4-1 回归"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_violating_common_trend_assumption",
            lambda d: d["sections"][3].update(
                body="采用双重差分法测算政策冲击，动态前导期显示违背共同趋势假定，但仍直接采用 DID 净效应结论。\n图 4-1 趋势"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_omitting_common_trend_verification",
            lambda d: d["sections"][3].update(
                body="运用 DID 回归估计试点干预影响，省略共同趋势核验直接汇报核心交互项参数。\n表 4-1 参数"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_single_timepoint_survey_misuse",
            lambda d: d["sections"][3].update(
                body="针对单一时点调查套用双重差分模型识别社区改造效应（平行趋势无法定义）。\n表 4-1 模型"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_in_structured_blocks_without_parallel_trend",
            lambda d: d["sections"][3].update(
                body="",
                blocks=[{"kind": "callout", "text": "通过双重差分（DID）估计得出 Treat × Post 净效应为 0.21（p < 0.001）。\n表 4-1 效应"}],
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_structured_snapshot_parallel_trend_violated_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-did-warn",
                        "title": "表 4-2 DID 政策评估表",
                        "method": "did",
                        "headers": ["变量", "估计值", "标准误"],
                        "rows": [["Treat × Post", 0.19, 0.04]],
                        "warnings": ["DID_PARALLEL_TREND_VIOLATED"],
                    }
                ]
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_structured_snapshot_without_parallel_trend_anywhere",
            lambda d: (
                d["sections"][0].update(
                    body=d["sections"][0]["body"].replace("（通过事前平行趋势检验）", "")
                ),
                d["sections"][3].update(body="表 4-2 汇报了试点街道冲击估计参数。\n表 4-2 估计表"),
                d.update(
                    results=[
                        {
                            "id": "res-did-nopt",
                            "title": "表 4-2 双重差分回归结果",
                            "method": "did",
                            "headers": ["项目", "系数", "p 值"],
                            "rows": [["Treat × Post", 0.17, "p < 0.0001"]],
                        }
                    ]
                ),
            ),
            "did_without_parallel_trend",
            "error",
        ),
        # --- Rule 3: raw_appendix_stuffed_in_main_body (13 cases) ---
        (
            "main_body_6_raw_q_items_dumped_in_design_chapter",
            lambda d: d["sections"][1].update(
                body=(
                    "采用三阶段分层抽样（Deff=1.35，n=648），正式问卷全部题项直接列于本章正文：\n"
                    "Q1. 您的年龄所属区间？\n"
                    "Q2. 您的日常居住形态？\n"
                    "Q3. 您近 30 天社区助餐频次？\n"
                    "Q4. 您步行前往助餐点时间？\n"
                    "Q5. 您对菜品低盐软烂度评分？\n"
                    "Q6. 您对补贴结算透明度的评价？\n"
                    "表 2-1 抽样配额"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_5_chinese_numbered_di_x_ti_items_dumped",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648），问卷题目如下：\n"
                    "第1题：请问您的周岁年龄是？\n"
                    "第2题：请问您的月均退休金范围？\n"
                    "第3题：请问您是否知晓长者食堂？\n"
                    "第4题：请问您最看重的助餐属性？\n"
                    "第5题：请问您下月是否愿意续订？\n"
                    "表 2-1 样本"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_3_items_with_abcd_option_blocks_dumped",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648），正文附问卷节选：\n"
                    "Q1. 您的年龄段？\nA. 60-65岁  B. 66-70岁  C. 71-75岁  D. 76岁及以上\n"
                    "Q2. 您的就餐方式？\nA. 窗口堂食  B. 志愿者送餐  C. 家属代取  D. 尚未使用\n"
                    "Q3. 您的单餐预算？\nA. 8元及以下  B. 9-12元  C. 13-16元  D. 17元及以上\n"
                    "表 2-1 分布"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_checkbox_questionnaire_form_dumped",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648），问卷原件：\n"
                    "Q1. 您的身体状况：\n□ 完全自理\n□ 半自理\n"
                    "Q2. 您的饮食忌口：\n□ 低盐\n□ 低糖\n"
                    "Q3. 您的通知偏好：\n□ 微信群\n□ 电话\n"
                    "表 2-1 编码"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_fenced_python_script_block_stuffed",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n```python\nimport pandas as pd\nimport statsmodels.formula.api as smf\n"
                    "df = pd.read_csv('survey_648.csv')\nfit = smf.ols('y ~ x_c * w_c', data=df).fit()\n```"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_fenced_r_lavaan_script_block_stuffed",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n```r\nlibrary(lavaan)\nlibrary(psych)\nmodel <- 'F1 =~ q5 + q6 + q7'\nfit <- sem(model, data = dat)\n```"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_fenced_stata_do_file_block_stuffed",
            lambda d: d["sections"][3].update(
                body=(
                    d["sections"][3]["body"]
                    + "\n```stata\nreghdfe renewal treat##post age income, absorb(street wave) vce(cluster street)\n```"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_unfenced_raw_python_statements_stuffed",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\nimport numpy as np\nfrom statsmodels.api import OLS\ndf['xc'] = df['x'] - df['x'].mean()\nplt.savefig('slopes.svg')"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_unfenced_raw_r_library_calls_stuffed",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\nlibrary(tidyverse)\nlibrary(interactions)\ndata['z_x'] = scale(data['x'])"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_unfenced_raw_stata_commands_stuffed",
            lambda d: d["sections"][3].update(
                body=(
                    d["sections"][3]["body"]
                    + "\nxtreg adopt treat_post age edu, fe\nreghdfe adopt treat_post, absorb(id t)\nprobit adopt age income"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_python_function_definition_and_read_csv_stuffed",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648）。\n表 2-1 清洗\n"
                    "def clean_survey_records(raw_path: str):\n"
                    "import pandas as pd\n"
                    "df = pd.read_csv(raw_path)"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_fenced_code_inside_structured_blocks_stuffed",
            lambda d: d["sections"][2].update(
                blocks=[
                    {
                        "kind": "paragraph",
                        "text": "```python\nimport pandas as pd\ndf = pd.read_spss('fieldwork.sav')\nprint(df.describe())\n```",
                    }
                ]
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "main_body_exact_5_q_items_boundary_triggers",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648）：\n"
                    "Q1. 您的年龄？\nQ2. 您的性别？\nQ3. 您的街道？\nQ4. 您的频次？\nQ5. 您的满意度？\n"
                    "表 2-1 题项"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
        (
            "moderation_uncentered_quzhongxinhua_negated_caught",
            lambda d: d["sections"][2].update(
                body="调节模型未去中心化直接计算乘积交互项，交互项系数显著（p < 0.01）。\n表 3-1 调节"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "moderation_missing_simple_slopes_queshi_admission_caught",
            lambda d: d["sections"][2].update(
                body="均值中心化调节回归交互项显著正向调节主效应，但缺失简单斜率条件检验。\n表 3-1 模型"
            ),
            "uncentered_moderation_or_high_vif",
            "error",
        ),
        (
            "did_difference_in_differences_english_without_pre_trend_caught",
            lambda d: d["sections"][3].update(
                body="采用 Difference-in-Differences 模型估计试点补贴效应为 0.149（p < 0.01）。\n表 4-1 估计"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "did_one_shot_cross_section_yicixing_hengjiemian_caught",
            lambda d: d["sections"][3].update(
                body="依托一次性横截面数据运用双重差分模型比较两类社区差异。\n表 4-1 对比"
            ),
            "did_without_parallel_trend",
            "error",
        ),
        (
            "main_body_sql_script_fenced_block_stuffed_caught",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648）：\n"
                    "```sql\nSELECT user_id, AVG(score) FROM survey_responses WHERE valid = 1 GROUP BY user_id;\n```\n表 2-1 抽样"
                )
            ),
            "raw_appendix_stuffed_in_main_body",
            "warn",
        ),
    ],
)
def test_adversarial_econometric_and_volume_pitfalls_caught_accurately(
    case_id: str,
    mutator,
    expected_code: str,
    expected_severity: str,
):
    draft = _clean_dual_volume_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == expected_severity
    if expected_severity == "error":
        assert res["passed"] is False


# ===========================================================================
# 4. Full 10-Rule Coexistence, Facade Parity, Direct Helpers & HTTP Endpoint
# ===========================================================================


@pytest.fixture
def econometric_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("EVIX_ENABLE_LIVE_SCHOLAR_API", "0")
    monkeypatch.setenv("OPENAI_API_KEY", "")
    monkeypatch.setenv("DEEPSEEK_API_KEY", "")

    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    def _on_connect(dbapi_conn, _rec):
        dbapi_conn.create_function("set_config", 3, lambda _k, val, _l: val)
        dbapi_conn.create_function("pg_advisory_xact_lock", 1, lambda _lock_id: 1)

    event.listen(engine, "connect", _on_connect)
    Base.metadata.create_all(engine)

    settings = Settings(
        mode="local_test",
        database_url="postgresql+psycopg://evix_user:guard50_pw@127.0.0.1:55432/evix_guard50_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner50@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-50",
        preflight_temp_dir=tmp_path / "preflight-guard-50",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-50-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-50-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-5050-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-5050-4111-8111-111111111111"
    proj_id = "33333333-5050-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner50@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "双卷计量红队核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第50套后端护栏里程碑项目",
                    "revision": 1,
                    "questionnaire_revision": 1,
                    "created_at": ts_naive,
                    "updated_at": ts_naive,
                }
            ],
        )

    app = create_app(settings, provider=FixtureProvider(), engine=engine)
    headers = {
        "Origin": TRUSTED_ORIGIN,
        "Cookie": f"evix_session={cookie_raw}",
        "X-CSRF-Token": csrf_tok,
    }
    with TestClient(app) as client:
        yield {"client": client, "headers": headers}
    engine.dispose()


def test_all_ten_wave35_wave36_wave37_rules_compound_and_match_facade():
    draft = _clean_dual_volume_report()
    draft["sections"] = [
        draft["sections"][0],
        {
            "id": "s-orphan",
            "title": "二、微博评论爬虫与高频词云",
            "body": (
                "爬取微博评论 9,000 条生成高频词云（图 2-1）。\n"
                "本章主要分析了微博词云特征，下一章将介绍调查问卷。"
            ),
        },
        {
            "id": "s-stuff",
            "title": "三、抽样与原始问卷堆砌",
            "body": (
                "采用分层抽样（Deff=1.35，n=648）：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨聚类分群。"
            ),
        },
        {
            "id": "s-clus",
            "title": "四、客群聚类与特种模型",
            "body": (
                "K-Means 聚类将受访者分为“刚需高频依赖型”与“价格敏感观望型”两类客群。\n"
                "fsQCA 组态 S1 原始一致性为 0.66、PRI=0.39，构成充分组态；"
                "倾向得分匹配（PSM）彻底消除了全部内生性；"
                "KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；"
                "联合分析要求每位受访者连续评估 22 张正交轮廓卡；"
                "调节效应未做均值中心化且 VIF=21.4；"
                "基于单期横截面问卷硬套双重差分 DID 模型。\n表 4-1 汇总"
            ),
        },
        {
            "id": "s-act",
            "title": "五、宏观对策建议",
            "body": "建议政府加强监管、企业提升质量、社区扩大宣传。",
        },
        draft["sections"][-1],
    ]

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    expected_all_10 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(EXPECTED_ECONOMETRIC_VOLUME_CODES)
    )
    assert expected_all_10 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator", "expect_passed"),
    [
        (
            "uncentered_moderation_or_high_vif",
            lambda d: d["sections"][2].update(body="调节效应未做均值中心化处理，交互项 VIF 高达 18.2。\n表 3-1 调节"),
            False,
        ),
        (
            "did_without_parallel_trend",
            lambda d: d["sections"][3].update(body="在单期横截面调查上硬套双重差分 DID 模型估计净效应。\n表 4-1 DID"),
            False,
        ),
        (
            "raw_appendix_stuffed_in_main_body",
            lambda d: d["sections"][1].update(
                body=(
                    "分层抽样（Deff=1.35，n=648）：\n"
                    "```python\nimport pandas as pd\ndf = pd.read_csv('raw.csv')\nprint(df.head())\n```\n表 2-1 抽样"
                )
            ),
            True,
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave37_rules(
    econometric_http_env: dict[str, Any],
    expected_code: str,
    mutator,
    expect_passed: bool,
):
    client: TestClient = econometric_http_env["client"]
    headers = econometric_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_dual_volume_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_dual_volume_report())
    mutator(bad)
    bad_resp = client.post("/api/reports/preflight-audit", json=bad, headers=headers)
    assert bad_resp.status_code == 200, bad_resp.text
    assert not _TRACEBACK_OR_PATH_RE.search(bad_resp.text)
    bad_json = bad_resp.json()
    _assert_audit_hygiene(bad_json)
    assert expected_code in {c["id"] for c in bad_json["checks"]}
    assert bad_json["passed"] is expect_passed


@pytest.mark.parametrize(
    ("helper_case", "probe", "expect_hit"),
    [
        ("mod_clean", "均值中心化后 VIF=1.22，正负一倍标准差简单斜率显著。", False),
        ("mod_bad", "调节效应未做均值中心化，VIF=24.1。", True),
        ("did_clean", "双重差分 Treat × Post 显著，事前平行趋势 p_pre=0.44 > 0.05。", False),
        ("did_bad", "基于单期横截面问卷套用双重差分 DID 模型。", True),
        ("vol_clean", "正文保留核心构念映射（对应 Q5–Q8）。", False),
        ("vol_bad", "Q1. 题一\nQ2. 题二\nQ3. 题三\nQ4. 题四\nQ5. 题五", True),
    ],
)
def test_direct_wave37_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("mod_"):
        out = rules_mod._detect_moderation_pitfall(probe)
    elif helper_case.startswith("did_"):
        out = rules_mod._detect_did_pitfall(probe, probe)
    else:
        out = rules_mod._detect_raw_appendix_in_main_body({"id": "s-test", "title": "三、正文测试节", "body": probe})

    if expect_hit:
        assert out is not None and len(out) == 2 and _CHINESE_RE.search(out[0])
    else:
        assert out is None


@pytest.mark.parametrize(
    ("case_id", "weird"),
    [
        ("none_payload", None),
        ("empty_payload", {}),
        ("malformed_results_and_blocks", {"sections": [{"title": "三、调节效应", "body": "", "blocks": [None, 123]}], "results": [{"method": "did", "headers": [None], "rows": "bad"}]}),
    ],
)
def test_wave37_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res)
