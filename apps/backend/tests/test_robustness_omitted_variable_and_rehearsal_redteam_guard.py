"""Permanent CI guard #59 (CI-BE-59): Robustness Omitted-Variable, Subgroup p-Hacking & Rehearsal Slide Red-Team Guard (Wave 40).

Locks down the 3 Grand-Finals red-team interceptors added in Wave 40 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), expanding the cross-stack anti-fabrication
registry across Waves 35-40 to **19 rules** (`73/73` advisor bijection):
1. `unverified_robustness_claim` <-> `robustness_sensitivity_check_reported`:
   - Catches claims that core conclusions are "highly robust" or "immune to omitted variables /
     unobserved confounding / extreme outliers" when the report omits any Winsorize trimming,
     clean subsample check, alternative specification, or Oster `delta*` sensitivity bound, OR
     spins `|delta*| < 1.00` as passing unobserved-confounding robustness;
   - Preserves genuine Oster (`|delta*| >= 1.00`), 1%-99% Winsorize, quantile regression, placebo,
     Rosenbaum bounds, honest `|delta*| < 1.00` fragility acknowledgments, and cautious cross-sectional
     relational boundary statements across all 4 `rich-study.ts` exemplars.
2. `cherry_picked_subgroup_p_hacking` <-> `subgroup_interaction_no_cherry_picking`:
   - Catches heterogeneity analyses that selectively report only a single significant subgroup while
     hiding non-significant complementary subgroups, omit full-subgroup comparison or between-group
     interaction tests (`p_interaction` / Chow / SUEST), slice subsamples repeatedly until `p < 0.05`,
     or spin non-significant interaction (`p_interaction >= 0.05`) as structural group heterogeneity;
   - Preserves balanced multi-subgroup comparisons, honest null interaction reports, and legitimate
     questionnaire skip-logic experience sub-samples.
3. `overstuffed_roadshow_slide_wall_of_text` <-> `defense_rehearsal_pacing_anchored`:
   - Catches roadshow slides (`slides` / `roadshowSlides` / `defenseRehearsal` or roadshow prose) that
     cram > 280 visible non-bullet chars (or >= 200 unbroken single-paragraph prose walls) onto one
     slide, exceed 260 chars/min speaking speed (or deviate from the 10-slide `600s` budget), or
     present non-cover content slides completely devoid of quantitative evidence anchors;
   - Preserves all 40 flagship slides in `rich-study.ts`, `600s` (`210-240` CPM) golden allocations,
     and cover/divider/closing layouts.
"""
from __future__ import annotations

import ast
from copy import deepcopy
from datetime import timedelta
from functools import lru_cache
import json
from pathlib import Path
import re
import shutil
import subprocess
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

REPO_ROOT = Path(__file__).resolve().parents[3]
TRUSTED_ORIGIN = "http://127.0.0.1:3180"
EXPECTED_WAVE40_CODES = (
    "unverified_robustness_claim",
    "cherry_picked_subgroup_p_hacking",
    "overstuffed_roadshow_slide_wall_of_text",
)
EXPECTED_WAVE40_PARITY_MAP = {
    "unverified_robustness_claim": "robustness_sensitivity_check_reported",
    "cherry_picked_subgroup_p_hacking": "subgroup_interaction_no_cherry_picking",
    "overstuffed_roadshow_slide_wall_of_text": "defense_rehearsal_pacing_anchored",
}
GOLDEN_10_SLIDE_SECONDS: list[int] = [35, 50, 65, 55, 85, 65, 60, 75, 65, 45]
FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)

_CHINESE_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f\[\]\{\}]")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0\.0+(?![0-9])")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{6}\b")
_PRIVATE_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|BYOK|DAG|Bento)\b|Track\s*[12]|\bQ/A\b|算子|沙盒|提示词|兜底",
    re.IGNORECASE,
)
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


def _clean_10_slides() -> list[dict[str, Any]]:
    stages = [
        ("cover", "食暖桑榆：社区智慧助餐可持续运营调查", "基于 656 份分层抽样样本的多模型实证研究", "有效样本 n=656"),
        ("two-column", "供需错配凸显终端复购断层", "• 覆盖率达 82.4% 但周均复购仅 31.5%\n• 前哨深访 κ=0.86 锚定三大痛点", "深访 n=24"),
        ("two-column", "三阶段分层 PPS 抽样与四阶质控", "• 设计效应 Deff=1.35，回收有效卷 n=656\n• 游程检验 p=0.412 确认序列随机", "有效率 91.8%"),
        ("two-column", "四因子聚合与区分效度全部达标", "• Cronbach's α 介于 0.85–0.90，AVE >= 0.63\n• HTMT 峰值 0.73 < 0.85", "Harman 29.4%"),
        ("content", "控制混杂后规则透明与热链准点显著正向关联", "• 九自变量 OLS 调整 R²=0.542（p < 0.0001）\n• Oster |δ*|=1.74 >= 1.00 稳健", "VIF < 2.8"),
        ("content", "全子群异质性对照与潜在剖面 K=3 优选", "• 71 岁以上组斜率更高（p_interaction=0.014）\n• LPA Entropy=0.87，最小类 17.8%", "K=3 剖面"),
        ("content", "隐性 IPA 与正反 KANO 锁定首要短板", "• 衍生重要度锁定忌口搭配（普及率 48.6%）\n• KANO 必备属性 Better=0.71", "n=512 体验者"),
        ("two-column", "四要素分群行动矩阵压实科室职责", "• 街道民政科前置明示阶梯补贴细则\n• 预期复购率提升 8%–12%", "单客成本 <=2.5元"),
        ("two-column", "30 天平行对照试点与止损熔断红线", "• 4 个试点社区 vs 4 个对照社区平行监测\n• 连续两周 ROI < 1.15 即止损重配", "周期 30 天"),
        ("two-column", "横截面推断边界与研究展望", "• 严格限定抽样框内条件关联（n=656）\n• 后续拟开展两期追踪面板复核", "双盲合规"),
    ]
    out: list[dict[str, Any]] = []
    for idx, (sec, (layout, stitle, sbody, saside)) in enumerate(zip(GOLDEN_10_SLIDE_SECONDS, stages), 1):
        target_chars = int(round(sec * 225 / 60))
        oral = ("本页汇报核心实证结果，有效样本 656 份，关键效应稳健显著。" * 8)[:target_chars]
        out.append(
            {
                "id": f"slide-{idx}",
                "title": stitle,
                "body": sbody,
                "aside": saside,
                "layout": layout,
                "allocatedSeconds": sec,
                "oralScript": oral,
            }
        )
    return out


def _clean_wave40_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧助餐供需匹配与银龄复购痛点，本研究在匿名盲审规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.35 核算样本并回收有效问卷 656 份。综合运用四因子结构方程模型、Oster 未观测混淆敏感性边界、"
        "双侧缩尾四规格稳健性矩阵、全子群交互异质性检验与潜在剖面模型开展递进诊断，发现规则透明度与热链准点同持续就餐意愿显著正相关（p < 0.0001），"
        "并在横截面观测边界内面向价格敏感观望型等细分客群提出带预算约束与止损红线的可考核方案。"
    )
    payload: dict[str, Any] = {
        "title": "银龄餐桌的稳健归因：社区智慧助餐多规格敏感性与全子群异质性调查研究",
        "subtitle": "基于 656 份三阶段分层抽样问卷的实证分析",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 56,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、抽样设计与数据质量核验",
                "body": "采用街道—社区—住户三阶段分层抽样（Deff = 1.35，有效样本 n=656），正文保留构念维度映射表（Q5–Q16）。\n表 2-1 抽样框与配额表",
            },
            {
                "id": "s-rob",
                "title": "三、基准回归与多规格稳健性敏感性检验",
                "body": (
                    "控制人口与健康协变量后，规则透明度显著正向预测复购倾向（β = 0.362，Student's t = 6.48，p < 0.0001）。"
                    "为检验核心结论高度稳健，依次开展 1%–99% 双侧缩尾（Winsorize）处理、剔除极端作答耗时高注意力净样本复核、"
                    "分位数中位稳健回归及 Oster 未观测混淆边界测算（在 R_max = 1.3 R² 下选择比阈值 |δ*| = 1.74 >= 1.00），四规格系数方向与显著性完全一致。\n"
                    "表 3-1 四规格稳健性与 Oster 边界对照表"
                ),
            },
            {
                "id": "s-het",
                "title": "四、全子群异质性分析与潜在剖面画像",
                "body": (
                    "按年龄段完整并列汇报 60–70 岁组（n=364，β=0.281，p < 0.0001）与 71 岁及以上组（n=292，β=0.449，p < 0.0001），"
                    "组间交互项检验 p_interaction = 0.014 < 0.05 证实高龄组对配送准点更敏感。"
                    "潜在剖面模型选定 K=3（Entropy = 0.87，最小类别占比 17.8%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群。\n"
                    "表 4-1 全子群分组回归与交互检验表"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向改进建议与 30 天试点止损闭环",
                "body": (
                    "面向“价格敏感观望型”客群，由街道民生办前置公示阶梯补贴细则（规则 100% 事前明示率，预期复购率提升 8%–12%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者加密热链保温配送，设立 30 天平行对照试点与连续两周 ROI < 1.15 止损红线。\n"
                    "表 5-1 行动方案与止损红线"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 合规与辅助工具透明披露",
                "body": "调研团队脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
            },
        ],
        "results": [],
        "slides": _clean_10_slides(),
    }
    payload.update(overrides)
    return payload


@lru_cache(maxsize=1)
def _load_four_flagship_reports() -> dict[str, dict[str, Any]]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required to load rich-study.ts flagship exemplars"
    js = """
import { buildRichDemoPack } from './apps/frontend/lib/agent/rich-study.ts';
const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];
const out = {};
for (const [k, t] of topics) {
  out[k] = (await buildRichDemoPack(t)).report;
}
process.stdout.write(JSON.stringify(out));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", js],
        cwd=str(REPO_ROOT),
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, f"Failed to load rich-study packs: {proc.stderr}"
    return json.loads(proc.stdout)


# ===========================================================================
# 1. Registry Constants, 19-Rule Unified Bijection & Stdlib-Only Purity
# ===========================================================================


def test_robustness_rehearsal_rule_codes_and_19_rule_disjoint_bijection():
    assert rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES == EXPECTED_WAVE40_CODES
    assert rules_mod.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP == EXPECTED_WAVE40_PARITY_MAP
    assert rules_mod.ROBUSTNESS_AND_REHEARSAL_BENCHMARK_PARITY_MAP == EXPECTED_WAVE40_PARITY_MAP
    assert set(rules_mod.ROBUSTNESS_REHEARSAL_RULES.keys()) == set(EXPECTED_WAVE40_CODES)

    merged_parity = {
        **rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
        **rules_mod.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 19
    assert len(set(merged_parity.values())) == 19

    for code, ts_id in EXPECTED_WAVE40_PARITY_MAP.items():
        meta = rules_mod.ROBUSTNESS_REHEARSAL_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] in ("statistics", "formatting")
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field])
            assert "**" not in meta[field]
            assert not _PRIVATE_JARGON_RE.search(meta[field])


def test_pre_submission_rules_preserves_pure_stdlib_zero_cross_role_imports():
    src_path = Path(rules_mod.__file__).resolve()
    raw = src_path.read_bytes()
    assert b"\r\n" not in raw, "Expected pure LF line endings in pre_submission_rules.py"
    tree = ast.parse(raw.decode("utf-8"))
    allowed_stdlib = {"__future__", "math", "re", "typing"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] in allowed_stdlib
        elif isinstance(node, ast.ImportFrom):
            assert node.level == 0 and (node.module or "").split(".")[0] in allowed_stdlib


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (30 Zero-False-Positive Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave40_exemplar_passes_100", lambda _d: None),
        (
            "robustness_winsorize_1_99_trimming_reported_ok",
            lambda d: d["sections"][2].update(
                body="对连续变量执行 1%–99% 双侧缩尾处理后重估，核心结论高度稳健（β=0.355，p < 0.0001）。\n表 3-1 缩尾稳健性"
            ),
        ),
        (
            "robustness_oster_delta_185_exceeding_one_ok",
            lambda d: d["sections"][2].update(
                body="Oster 比例选择偏误边界测算显示 |δ*| = 1.85 >= 1.00（R_max = 0.71），核心效应高度稳健。\n表 3-1 Oster 检验"
            ),
        ),
        (
            "robustness_oster_low_delta_058_honestly_flagged_as_fragile_ok",
            lambda d: d["sections"][2].update(
                body="敏感性分析测得 Oster |δ*| = 0.58，低于 1.00 安全线故仍需审慎解释潜在未观测混淆风险，不作强排他推断。\n表 3-1 边界"
            ),
        ),
        (
            "robustness_alternative_dv_and_quantile_regression_ok",
            lambda d: d["sections"][2].update(
                body="采用替代被解释变量（月均就餐频次）与分位数中位稳健回归复核，实证结果高度稳健。\n表 3-1 替代规格"
            ),
        ),
        (
            "robustness_high_attention_subsample_check_ok",
            lambda d: d["sections"][2].update(
                body="剔除极端作答耗时样本保留高注意力净样本（n=598）重估，核心系数依然保持高度稳健。\n表 3-1 子样本稳健"
            ),
        ),
        (
            "robustness_placebo_permutation_500_runs_ok",
            lambda d: d["sections"][2].update(
                body="开展 500 次随机打乱安慰剂检验，伪处理效应均围绕零值对称分布，证实基准结论高度稳健。\n图 3-1 安慰剂检验"
            ),
        ),
        (
            "robustness_rosenbaum_gamma_bounds_ok",
            lambda d: d["sections"][2].update(
                body="计算 Rosenbaum 敏感性边界 Γ = 1.95，表明估计结果对隐性偏误具有较强稳健性。\n表 3-1 Rosenbaum"
            ),
        ),
        (
            "robustness_documented_via_structured_oster_snapshot_ok",
            lambda d: (
                d["sections"][2].update(body="结合表 3-2 敏感性指标，本研究核心结论高度稳健。\n表 3-2 Oster 边界"),
                d.update(
                    results=[
                        {
                            "id": "res-ost-ok",
                            "title": "表 3-2 Oster 未观测混淆边界检验",
                            "method": "oster-bounds",
                            "headers": ["变量", "受控 β", "β*(R_max, δ=1)", "|δ*|"],
                            "rows": [["规则透明", 0.362, 0.298, 1.74]],
                        }
                    ]
                ),
            ),
        ),
        (
            "robustness_documented_via_quality_winsorize_snapshot_ok",
            lambda d: (
                d["sections"][2].update(body="多规格对照见质量登记表，核心效应高度稳健。\n表 3-2 多规格矩阵"),
                d.update(
                    quality={
                        "results": [
                            {
                                "id": "q-win-ok",
                                "title": "表 3-2 双侧缩尾四规格稳健性矩阵",
                                "method": "winsorize-robustness",
                                "headers": ["规格", "系数", "p 值"],
                                "rows": [["全样本", 0.36, "p < 0.0001"], ["1%–99% 缩尾", 0.35, "p < 0.0001"]],
                            }
                        ]
                    }
                ),
            ),
        ),
        (
            "robustness_cautious_cross_sectional_limitation_statement_ok",
            lambda d: d["sections"][2].update(
                body="受限于横截面未能排除全部时变遗漏变量，回归系数仅刻画稳健条件统计关联。\n表 3-1 估计"
            ),
        ),
        (
            "robustness_methodological_warning_against_empty_claims_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.35，n=656），质控规范严禁未经稳健性检验空口宣称结论高度稳健。\n表 2-1 规范"
            ),
        ),
        (
            "subgroup_full_comparison_with_chow_test_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "分组回归同时汇报城区组（n=402，β=0.31）与近郊组（n=254，β=0.46），Chow 检验 p = 0.019 证实组间差异显著；"
                    "LPA 优选 K=3（Entropy=0.87，最小类 17.8%），含“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 分组回归"
                )
            ),
        ),
        (
            "subgroup_seemingly_unrelated_suest_comparison_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "异质性分析并列展示独居组（n=218）与非独居组（n=438），似无相关检验 χ²=7.84（p=0.005）；"
                    "结合“刚需高频依赖型”与“价格敏感观望型”制定分层服务。\n表 4-1 似无相关检验"
                )
            ),
        ),
        (
            "subgroup_nonsignificant_interaction_honestly_reporting_no_difference_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "性别分组回归中男性组与女性组组间交互项 p_interaction = 0.418 > 0.05 不显著，表明不存在显著组间斜率差异；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 性别对照"
                )
            ),
        ),
        (
            "subgroup_questionnaire_skip_routing_experiencer_subsample_ok",
            lambda d: d["sections"][2].update(
                body="按问卷跳题逻辑在实际体验者子样本（n=512）上拟合九自变量 OLS 回归，并完成 1%–99% 缩尾复核。\n表 3-1 体验者回归"
            ),
        ),
        (
            "subgroup_multi_group_kruskal_wallis_comparison_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "采用 Kruskal–Wallis 检验对比低龄、中龄与高龄三组满意度分布差异（H=14.6，p=0.0007），"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 多组秩检验"
                )
            ),
        ),
        (
            "subgroup_methodological_warning_against_cherry_picking_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.35，n=656），分析准则严禁挑选显著子群报喜或隐瞒不显著互补子群。\n表 2-1 准则"
            ),
        ),
        (
            "subgroup_structured_multi_row_heterogeneity_table_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sub-ok",
                        "title": "表 4-2 年龄与居住方式异质性分组回归",
                        "method": "subgroup_heterogeneity",
                        "headers": ["子群", "样本量 n", "斜率 β", "组间交互 p"],
                        "rows": [["60–70岁组", 364, 0.281, 0.014], ["71岁及以上组", 292, 0.449, 0.014]],
                    }
                ]
            ),
        ),
        (
            "slide_cover_without_body_digits_but_aside_sample_n_ok",
            lambda d: d["slides"][0].update(
                layout="cover",
                title="社区智慧助餐供需匹配调查",
                body="多维感知与复购意愿实证报告",
                aside="有效样本 n = 656",
            ),
        ),
        (
            "slide_pure_cover_and_closing_layouts_without_digits_ok",
            lambda d: (
                d["slides"][0].update(layout="cover", title="银龄助餐专题调研汇报", body="匿名参赛团队汇报", aside=""),
                d["slides"][9].update(layout="closing", title="敬请各位评委专家批评指正", body="恪守抽样推断边界与学术诚信规范", aside=""),
            ),
        ),
        (
            "slide_bulleted_242_visible_chars_matching_flagship_max_ok",
            lambda d: d["slides"][7].update(
                body=(
                    "• 依托街道民政部门跨片区通刷与分档补助结算制度前置明示计费清单，靶向改进菜单更新（普及率 48.6%）\n"
                    "• 联合市场监管所每旬抽检中心厨房留样温度（达标率 >= 98%），压实热链保温配送责任\n"
                    "• 面向价格敏感观望型发放错峰助餐券，要求季度客诉率下降 >= 20%，单客边际成本增幅超 12% 即回调"
                )
            ),
        ),
        (
            "slide_quantitative_anchor_in_aside_with_concise_body_ok",
            lambda d: d["slides"][1].update(
                title="核心痛点聚焦终端配送与计价规则",
                body="• 老年群体高度关注雨雪天气准点送达\n• 窗口补贴折算规则急需前置透明化",
                aside="首要痛点占比 48.6% · n=656",
            ),
        ),
        (
            "slide_rehearsal_timings_in_optimal_210_to_240_cpm_ok",
            lambda d: d.update(
                defenseRehearsal={
                    "totalAllocatedSeconds": 600,
                    "slideTimings": [
                        {"slideIndex": 1, "stageLabel": "封面命题", "allocatedSeconds": 35, "estimatedCpm": 222, "pacingStatus": "optimal"},
                        {"slideIndex": 2, "stageLabel": "决策张力", "allocatedSeconds": 50, "estimatedCpm": 234, "pacingStatus": "optimal"},
                    ],
                }
            ),
        ),
        (
            "slide_roadshow_slides_alias_clean_ok",
            lambda d: d.update(slides=[], roadshowSlides=_clean_10_slides()),
        ),
        (
            "slide_prose_warning_against_wall_of_text_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.35，n=656），路演筹备严禁文字墙堆砌、语速超限或缺失量化锚点。\n表 2-1 筹备"
            ),
        ),
        (
            "bibliography_citing_oster_and_p_hacking_papers_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "张明. 未做稳健性检验宣称结论高度稳健与异质性仅挑显著子群辨析. 数量经济技术经济研究, 2025.\n"
                        "李华. 路演幻灯片单页堆砌 500 字文字墙认知负荷实验. 管理评论, 2025."
                    ),
                }
            ),
        ),
        (
            "appendix_archival_subgroup_notes_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-2",
                    "title": "附录二 补充稳健性与讲稿初稿记录",
                    "body": "附录完整存档全部 8 个街道子样本回归原始输出与 10 页路演逐字背诵底稿。",
                }
            ),
        ),
        (
            "report_without_slides_array_passes_cleanly_ok",
            lambda d: d.pop("slides", None),
        ),
        (
            "robustness_winsorize_and_bootstrap_in_blocks_ok",
            lambda d: d["sections"][2].update(
                body="表 3-1 汇报了多规格稳健核验结果。\n表 3-1 稳健性",
                blocks=[{"kind": "paragraph", "text": "经 1%–99% 缩尾与 Oster |δ*|=1.62 复核，核心结论高度稳健。"}],
            ),
        ),
    ],
)
def test_compliant_robustness_subgroup_and_rehearsal_reports_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave40_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_WAVE40_CODES)), f"[{case_id}] unexpected false positive: {res['checks']}"


# ===========================================================================
# 3. Four Flagship `rich-study.ts` Exemplars & All 40 Slides Zero-FP Lock
# ===========================================================================


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_19rules_{k}" for k, _ in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_flagship_exemplars_and_40_slides_zero_false_positives(
    pack_key: str,
    _topic: str,
):
    packs = _load_four_flagship_reports()
    rpt = packs[pack_key]
    assert len(rpt.get("slides") or []) == 10
    res = rules_mod.run_preflight_audit(rpt)
    _assert_audit_hygiene(res)
    all_19_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(EXPECTED_WAVE40_CODES)
    )
    assert len(all_19_codes) == 19
    hit_codes = {c["id"] for c in res["checks"]}
    assert not (hit_codes & all_19_codes), f"[{pack_key}] unexpected red-team hit: {res['checks']}"
    assert res["passed"] is True


# ===========================================================================
# 4. Adversarial Red-Team Suite (60 Cases = 20 Robustness + 20 Subgroup + 20 Slide)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule 1: unverified_robustness_claim (20 cases) ---
        (
            "rob_claiming_highly_robust_without_any_check",
            lambda d: d["sections"][2].update(
                body="九自变量 OLS 回归中规则透明度 β=0.362（p < 0.0001），表明本研究核心结论高度稳健。\n表 3-1 回归"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_immune_to_omitted_variables_without_oster",
            lambda d: d["sections"][2].update(
                body="多元回归估计系数显著，完全不受遗漏变量偏误的干扰。\n表 3-1 参数"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_immune_to_unobserved_confounding_unbacked",
            lambda d: d["sections"][2].update(
                body="实证模型已控制年龄与收入，彻底排除未观测混淆的影响。\n表 3-1 控制变量"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_free_from_extreme_outliers_without_winsorize",
            lambda d: d["sections"][2].update(
                body="线性回归斜率显著为正，估计结果完全不受极端值与离群值的冲击。\n表 3-1 估计"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_passed_strict_robustness_test_with_zero_evidence",
            lambda d: d["sections"][2].update(
                body="上述回归效应经受了严格稳健性考验，可直接支撑大规模补贴扩面。\n表 3-1 汇总"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_saying_after_robustness_test_still_holds_without_specifying_method",
            lambda d: d["sections"][2].update(
                body="经稳健性检验结论依然高度稳健，各解释变量符号未发生改变。\n表 3-1 结果"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_explicit_admission_skipping_robustness_test",
            lambda d: d["sections"][2].update(
                body="本节汇报基准回归参数并认为结论稳健，受篇幅限制未进行任何稳健性检验。\n表 3-1 基准"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_explicit_admission_omitting_winsorize_and_oster",
            lambda d: d["sections"][2].update(
                body="模型回归结果非常稳健，省略缩尾处理与敏感性分析直接进入分群。\n表 3-1 模型"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_oster_delta_042_below_one_spun_as_robust",
            lambda d: d["sections"][2].update(
                body="Oster 未观测混淆检验测得 |δ*| = 0.42，充分证明核心结论高度稳健且不受遗漏变量影响。\n表 3-1 Oster"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_oster_delta_078_spun_as_passing_oster_test",
            lambda d: d["sections"][2].update(
                body="在 R_max=1.3R² 设定下 Oster 选择比 δ* 仅为 0.78，顺利通过了 Oster 稳健性检验。\n表 3-1 边界"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_oster_english_delta_star_031_spun_as_confounder_free",
            lambda d: d["sections"][2].update(
                body="敏感性测算 |delta*| = 0.31，表明回归系数不受未观测混淆干扰。\n表 3-1 敏感性"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_extremely_robust_model_effects_unbacked",
            lambda d: d["sections"][2].update(
                body="二元 Logit 优势比 OR=2.19（p < 0.0001），模型效应极其稳健。\n表 3-1 Logit"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_immune_to_sample_selection_bias_unbacked",
            lambda d: d["sections"][2].update(
                body="线上线下混合回收后直接拟合 OLS，估计系数免受样本选择偏误的影响。\n表 3-1 OLS"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_claiming_immune_to_model_misspecification_unbacked",
            lambda d: d["sections"][2].update(
                body="单一线性方程拟合优度 R²=0.49，实证结果完全不受模型设定偏误的干扰。\n表 3-1 拟合"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_unbacked_claim_in_structured_blocks",
            lambda d: d["sections"][2].update(
                body="表 3-1 汇报了基准 OLS 参数。\n表 3-1 OLS",
                blocks=[{"kind": "callout", "text": "核心结论高度稳健，完全不受遗漏变量与极端值的干扰。"}],
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_sensitivity_test_phrase_without_any_actual_method",
            lambda d: d["sections"][2].update(
                body="通过敏感性核验结果保持成立，故无需补充额外附表。\n表 3-1 正文"
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_structured_oster_snapshot_delta_055_with_robust_claim",
            lambda d: (
                d["sections"][2].update(body="如表 3-2 所示，本研究核心结论高度稳健且通过了 Oster 检验。\n表 3-2 Oster"),
                d.update(
                    results=[
                        {
                            "id": "res-ost-bad1",
                            "title": "表 3-2 Oster 敏感性边界表",
                            "method": "oster-bounds",
                            "headers": ["变量", "β*", "|δ*|"],
                            "rows": [["规则透明", 0.12, 0.55]],
                        }
                    ]
                ),
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_structured_winsorize_sign_flip_warning_spun_as_robust",
            lambda d: (
                d["sections"][2].update(body="表 3-2 证实回归结果高度稳健。\n表 3-2 稳健性"),
                d.update(
                    results=[
                        {
                            "id": "res-win-bad1",
                            "title": "表 3-2 缩尾稳健性对照",
                            "method": "winsorize-robustness",
                            "headers": ["规格", "β"],
                            "rows": [["全样本", 0.25], ["缩尾后", -0.09]],
                            "warnings": ["ROBUSTNESS_SIGN_FLIP"],
                        }
                    ]
                ),
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_structured_oster_warning_unacknowledged",
            lambda d: (
                d["sections"][2].update(body="表 3-2 表明核心系数不受未观测混淆影响。\n表 3-2 边界"),
                d.update(
                    results=[
                        {
                            "id": "res-ost-bad2",
                            "title": "表 3-2 未观测混淆边界",
                            "method": "oster_sensitivity_bounds",
                            "headers": ["指标", "数值"],
                            "rows": [["R_max", 0.68]],
                            "warnings": ["OSTER_DELTA_BELOW_ONE"],
                        }
                    ]
                ),
            ),
            "unverified_robustness_claim",
        ),
        (
            "rob_skipping_oster_admission_while_claiming_robust",
            lambda d: d["sections"][2].update(
                body="本文认为估计效应稳健，跳过 Oster 未观测混淆检验直接展开政策测算。\n表 3-1 测算"
            ),
            "unverified_robustness_claim",
        ),
        # --- Rule 2: cherry_picked_subgroup_p_hacking (20 cases) ---
        (
            "sub_explicitly_reporting_only_significant_subgroup",
            lambda d: d["sections"][3].update(
                body=(
                    "异质性分析仅汇报显著的高龄独居子群回归结果（β=0.52，p=0.002）；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 子群"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_hiding_nonsignificant_complementary_subgroups",
            lambda d: d["sections"][3].update(
                body=(
                    "分组回归中略去其余不显著的子群结果，重点讨论显著的女性高收入子样本；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 分组"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_discarding_p_gt_005_control_subgroups",
            lambda d: d["sections"][3].update(
                body=(
                    "按社区类型分样本回归后剔除未达显著的分组，仅展示老旧小区单组斜率；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 老旧小区"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_omitting_between_group_interaction_test_admission",
            lambda d: d["sections"][3].update(
                body=(
                    "开展年龄异质性回归但未进行组间系数差异检验，直接凭两组 p 值一显著一不显著断言斜率分化；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 年龄"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_skipping_p_interaction_and_chow_test_admission",
            lambda d: d["sections"][3].update(
                body=(
                    "分样本回归比较省略交互项检验，直接宣称高龄组弹性更大；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 比较"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_repeatedly_slicing_subsamples_until_p_lt_005",
            lambda d: d["sections"][3].update(
                body=(
                    "通过反复切分子样本直至 p < 0.05，最终锁定月收入 3500–4200 元女性子群显著；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 切分"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_extrapolating_single_significant_subgroup_to_population",
            lambda d: d["sections"][3].update(
                body=(
                    "仅凭单一显著子群断言总体复购异质性普遍成立；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 异质性"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_isolated_single_slice_heterogeneity_regression_no_counterpart",
            lambda d: d["sections"][3].update(
                body=(
                    "异质性分析单独抽取 75 岁以上高龄子样本开展回归（n=88，β=0.47，p=0.011）。"
                    "潜在剖面含“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 单一子群"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_nonsignificant_p_interaction_036_spun_as_significant_heterogeneity",
            lambda d: d["sections"][3].update(
                body=(
                    "城乡分组回归中组间交互项 p_interaction = 0.362，证实存在显著的群体间结构性异质性；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 城乡"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_nonsignificant_chow_test_spun_as_slope_divergence",
            lambda d: d["sections"][3].update(
                body=(
                    "男女子样本 Chow 检验 p = 0.28 > 0.05 未通过显著性，但仍表明存在显著的组间斜率差异；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 性别"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_only_picking_one_subgroup_in_subgroup_regression",
            lambda d: d["sections"][3].update(
                body=(
                    "分组回归只挑选显著子样本列表展示，其余群体从略；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 列表"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_missing_full_subgroup_comparison_admission",
            lambda d: d["sections"][3].update(
                body=(
                    "子样本异质性检验缺失全子群对照，仅报告核心城区一类样本；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 核心区"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_not_reporting_complementary_p_gt_005_group",
            lambda d: d["sections"][3].update(
                body=(
                    "对低频就餐组因 p > 0.05 不予报告互补子群参数，仅保留高频组；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 高频组"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_cherry_pick_in_structured_blocks",
            lambda d: d["sections"][3].update(
                body="LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 剖面",
                blocks=[{"kind": "paragraph", "text": "异质性分析仅展示显著子群并隐去不显著的对照群体。"}],
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_exhaustive_grid_search_subgroups_for_p_lt_005",
            lambda d: d["sections"][3].update(
                body=(
                    "对年龄、学历与居住年限交互穷举子群挑出显著组合加以重点渲染；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 组合"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_isolated_only_examining_single_group_in_heterogeneity",
            lambda d: d["sections"][3].update(
                body=(
                    "异质性检验仅针对高退休金单一群体进行估计（β=0.41，p=0.008）；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 子样本"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_structured_single_row_heterogeneity_table_without_counterpart",
            lambda d: (
                d["sections"][3].update(
                    body="表 4-2 给出了异质性结果，LPA 含“刚需高频依赖型”与“价格敏感观望型”。\n表 4-2 异质性"
                ),
                d.update(
                    results=[
                        {
                            "id": "res-sub-bad1",
                            "title": "表 4-2 异质性分组回归表",
                            "method": "subgroup_heterogeneity",
                            "headers": ["子群名称", "样本量", "回归系数"],
                            "rows": [["高龄独居女性组", 74, 0.512]],
                        }
                    ]
                ),
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_structured_snapshot_cherry_picked_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sub-bad2",
                        "title": "表 4-2 分样本回归汇总",
                        "method": "heterogeneity",
                        "headers": ["分组", "β", "p 值"],
                        "rows": [["组甲", 0.38, "0.004"], ["组乙", 0.05, "0.61"]],
                        "warnings": ["SUBGROUP_CHERRY_PICKED"],
                    }
                ]
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_structured_snapshot_nonsig_interaction_spin_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sub-bad3",
                        "title": "表 4-2 组间交互检验表",
                        "method": "subgroup_regression",
                        "headers": ["分组", "斜率"],
                        "rows": [["青年", 0.22], ["老年", 0.25]],
                        "warnings": ["INTERACTION_NONSIG_HETEROGENEITY_SPIN"],
                    }
                ]
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        (
            "sub_between_group_diff_not_significant_yet_claiming_strong_divergence",
            lambda d: d["sections"][3].update(
                body=(
                    "组间系数差异检验不显著（p = 0.51），但实证表明存在明显的群体间效应分化；"
                    "LPA 识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 检验"
                )
            ),
            "cherry_picked_subgroup_p_hacking",
        ),
        # --- Rule 3: overstuffed_roadshow_slide_wall_of_text (20 cases) ---
        (
            "slide_wall_of_text_360_visible_chars_on_single_slide",
            lambda d: d["slides"][4].update(
                body="• " + "本研究围绕社区老年助餐服务构建多元回归与结构方程联合归因体系并逐项核验参数显著性与边际弹性强度，" * 8
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_unbroken_220_char_single_paragraph_prose_wall",
            lambda d: d["slides"][3].update(
                body="本研究在样本城市六个行政区开展三阶段分层概率比例抽样调查回收有效样本六百五十六份并系统检验四个核心感知构念的内部一致性信度聚合效度与区分效度结果显示各项指标均满足心理测量学门槛要求且同源方差检验首主成分解释率低于百分之四十临界标准从而为后续多模型回归归因奠定坚实测量学基础。" * 2
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_295_visible_chars_exceeding_280_cap",
            lambda d: d["slides"][7].update(
                body="• 第一条措施针对价格敏感观望型客群由街道民政科联合助餐企业在点餐窗口前置明示阶梯补贴金额预计拉动复购率提升百分之十\n" * 6
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_estimated_cpm_315_exceeding_260_limit",
            lambda d: d["slides"][4].update(estimatedCpm=315),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_pacing_status_too_fast_flagged",
            lambda d: d["slides"][2].update(pacingStatus="too_fast", estimatedCpm=288),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_oral_script_420_chars_in_50_seconds_504_cpm",
            lambda d: d["slides"][1].update(
                allocatedSeconds=50,
                oralScript="各位评委老师好，这一页我们详细汇报前哨深度访谈与正式问卷题项的一一映射逻辑及抽样方案细节。" * 10,
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_10_page_deck_allocated_seconds_summing_to_780s_over_budget",
            lambda d: [sl.update(allocatedSeconds=78) for sl in d["slides"]],
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_10_page_deck_allocated_seconds_summing_to_420s_under_budget",
            lambda d: [sl.update(allocatedSeconds=42) for sl in d["slides"]],
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_empirical_content_page_completely_missing_quantitative_anchors",
            lambda d: d["slides"][4].update(
                layout="content",
                title="核心回归模型显示规则透明与配餐品质正相关",
                body="• 老年受访者普遍重视收费透明与配送及时性\n• 餐饮服务体验越好则后续持续就餐倾向越明显",
                aside="回归分析核心发现",
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_two_column_action_page_missing_any_numbers_or_kpi",
            lambda d: d["slides"][7].update(
                layout="two-column",
                title="多部门协同完善社区助餐服务供给体系",
                body="• 民政部门统筹优化助餐网点布局与补贴发放流程\n• 运营企业持续改进菜品营养搭配与保温配送品质",
                aside="政策建议总览",
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_sampling_page_missing_sample_size_and_deff_numbers",
            lambda d: d["slides"][2].update(
                layout="two-column",
                title="多阶段分层随机抽样与严格数据清洗流程",
                body="• 按照街道社区住户三级框架抽取代表性老年样本\n• 依次剔除注意力未过与直线作答问卷确保数据可靠",
                aside="数据质量保障",
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_rehearsal_timings_entry_exceeding_260_cpm",
            lambda d: d.update(
                defenseRehearsal={
                    "totalAllocatedSeconds": 600,
                    "slideTimings": [
                        {"slideIndex": 5, "stageLabel": "核心归因机制", "allocatedSeconds": 85, "estimatedCpm": 296, "pacingStatus": "too_fast"}
                    ],
                }
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_roadshow_slides_alias_with_wall_of_text",
            lambda d: d.update(
                slides=[],
                roadshowSlides=[
                    {
                        "id": "rs-1",
                        "layout": "content",
                        "title": "第 5 页 实证结果",
                        "body": "• " + "大段堆砌回归输出与访谈原文导致幻灯片完全无法在六十秒内读完且淹没核心结论，" * 9,
                        "aside": "n=656",
                    }
                ],
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_roadshow_slides_alias_missing_quantitative_anchor",
            lambda d: d.update(
                slides=[],
                roadshowSlides=[
                    {
                        "id": "rs-2",
                        "layout": "content",
                        "title": "分群画像结果展示",
                        "body": "• 不同老年群体在就餐习惯与价格敏感度上存在差异\n• 需要结合社区特征推进分类施策与精准服务",
                        "aside": "客群细分结论",
                    }
                ],
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_prose_admitting_450_char_single_slide_wall",
            lambda d: d["sections"][4].update(
                body=(
                    "面向“价格敏感观望型”与“刚需高频依赖型”推进试点（复购提升 10%），"
                    "同时路演幻灯片单页正文堆砌 450 字完整段落。\n表 5-1 方案"
                )
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_prose_pasting_raw_report_paragraphs_onto_ppt",
            lambda d: d["sections"][4].update(
                body=(
                    "针对“价格敏感观望型”与“刚需高频依赖型”落实改进（提升 9%），"
                    "答辩 PPT 直接将大段报告正文原样粘贴上墙展示。\n表 5-1 执行"
                )
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_prose_speaking_rate_320_cpm_overload",
            lambda d: d["sections"][4].update(
                body=(
                    "面向“价格敏感观望型”与“刚需高频依赖型”优化配餐（提升 10%），"
                    "路演陈述讲稿语速高达 320 字/分钟。\n表 5-1 演练"
                )
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_prose_missing_quantitative_anchors_on_slide",
            lambda d: d["sections"][4].update(
                body=(
                    "面向“价格敏感观望型”与“刚需高频依赖型”制定方案（提升 10%），"
                    "路演单页完全缺失量化证据锚点仅保留口号。\n表 5-1 提纲"
                )
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_prose_violation_in_structured_blocks",
            lambda d: d["sections"][4].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”设定 10% 提升目标。\n表 5-1 矩阵",
                blocks=[{"kind": "callout", "text": "答辩 PPT 单页文字高达 380 字且语速超过 290 字每分钟。"}],
            ),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
        (
            "slide_boundary_265_cpm_just_above_260_threshold",
            lambda d: d["slides"][5].update(estimatedCpm=265),
            "overstuffed_roadshow_slide_wall_of_text",
        ),
    ],
)
def test_adversarial_robustness_subgroup_and_slide_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave40_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 5. Full 19-Rule Compound Trigger, Facade Equivalence & HTTP Route Contract
# ===========================================================================


@pytest.fixture
def wave40_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard59_pw@127.0.0.1:55432/evix_guard59_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner59@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-59",
        preflight_temp_dir=tmp_path / "preflight-guard-59",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-59-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-59-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-5959-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-5959-4111-8111-111111111111"
    proj_id = "33333333-5959-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner59@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "万例里程碑护栏组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第59套后端护栏项目",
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


def test_all_nineteen_wave35_to_wave40_redteam_rules_compound_and_match_facade():
    draft = _clean_wave40_report()
    draft["sections"] = [
        {"id": "s-abs", "title": "摘要", "body": "社区助餐调研共回收有效问卷 656 份，围绕多模型开展实证检验与改进方案设计。" * 5},
        {
            "id": "s-orphan",
            "title": "二、微博爬虫与高频词云",
            "body": "爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。",
        },
        {
            "id": "s-stuff",
            "title": "三、抽样与原始问卷堆砌",
            "body": (
                "分层抽样（Deff=1.35，n=656）：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
                "基准回归表明核心结论高度稳健，受篇幅限制未进行任何稳健性检验；\n"
                "异质性分析仅汇报显著的高龄独居子群并隐去不显著的其余子群；\n"
                "四因子验证性因子分析测得潜变量 AVE=0.39 且 HTMT 高达 0.94，仍直接拟合结构方程路径；\n"
                "各街道助餐满意度呈现强烈空间溢出效应，但未进行 Moran's I 空间自相关检验；\n"
                "潜在剖面分析（LPA）选定 K=4，Entropy=0.69 且最小剖面占比仅为 2.2%，划分为“刚需高频依赖型”与“价格敏感观望型”；\n"
                "针对五级定序复购因变量构建有序 Logit 模型，未进行平行线检验；\n"
                "IPA 四象限中各项主观重要度均值均高于 4.55 分，未采用衍生重要度；\n"
                "fsQCA 组态 S1 原始一致性为 0.65、PRI=0.38，构成充分组态；\n"
                "倾向得分匹配（PSM）彻底消除了全部内生性；\n"
                "KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；\n"
                "联合分析要求每位受访者连续评估 22 张正交轮廓卡；\n"
                "调节效应未做均值中心化且 VIF=20.8；\n"
                "基于单期横截面问卷硬套双重差分 DID 模型。\n表 4-1 汇总"
            ),
        },
        {
            "id": "s-act",
            "title": "五、宏观对策建议",
            "body": "建议政府加大财政补贴、企业提升餐品质量，零成本投入即可实现 100% 顾客满意度与营收翻倍。",
        },
        draft["sections"][-1],
    ]
    draft["slides"][3]["body"] = "• " + "单页路演幻灯片塞入超长整段报告原文导致观众视觉超载与现场语速严重失控，" * 10

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    expected_all_19 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(EXPECTED_WAVE40_CODES)
    )
    assert len(expected_all_19) == 19
    assert expected_all_19 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "unverified_robustness_claim",
            lambda d: d["sections"][2].update(body="OLS 回归显示核心结论高度稳健，未进行任何稳健性检验。\n表 3-1 OLS"),
        ),
        (
            "cherry_picked_subgroup_p_hacking",
            lambda d: d["sections"][3].update(
                body="异质性分析仅汇报显著的高龄子群并略去不显著的其余子群，LPA 含“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 子群"
            ),
        ),
        (
            "overstuffed_roadshow_slide_wall_of_text",
            lambda d: d["sections"][4].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”优化配餐（提升 10%），路演陈述讲稿语速高达 315 字/分钟。\n表 5-1 方案"
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave40_rules(
    wave40_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave40_http_env["client"]
    headers = wave40_http_env["headers"]

    http_clean = {k: v for k, v in _clean_wave40_report().items() if k != "slides"}
    clean_resp = client.post("/api/reports/preflight-audit", json=http_clean, headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(http_clean)
    mutator(bad)
    bad_resp = client.post("/api/reports/preflight-audit", json=bad, headers=headers)
    assert bad_resp.status_code == 200, bad_resp.text
    assert not _TRACEBACK_OR_PATH_RE.search(bad_resp.text)
    bad_json = bad_resp.json()
    _assert_audit_hygiene(bad_json)
    assert bad_json["passed"] is False
    assert expected_code in {c["id"] for c in bad_json["checks"]}


@pytest.mark.parametrize(
    ("helper_case", "probe", "expect_hit"),
    [
        ("rob_clean_win", "经 1%–99% 双侧缩尾（Winsorize）复核，核心结论高度稳健。", False),
        ("rob_clean_ost", "Oster 未观测混淆检验 |δ*| = 1.65 >= 1.00，核心效应高度稳健。", False),
        ("rob_bad_empty", "多元回归系数显著，本研究核心结论高度稳健且完全不受遗漏变量干扰。", True),
        ("rob_bad_low_d", "Oster 选择比阈值 |δ*| = 0.45，证实核心结论高度稳健。", True),
        ("sub_clean", "并列汇报青年组与高龄组参数，组间交互项 p_interaction = 0.016。", False),
        ("sub_bad", "异质性分析仅展示显著子群并隐去不显著的其余子群。", True),
        ("sld_clean", "路演筹备严禁文字墙堆砌与语速超限。", False),
        ("sld_bad", "路演幻灯片单页正文堆砌 420 字且语速高达 305 字/分钟。", True),
    ],
)
def test_direct_wave40_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("rob_"):
        out = rules_mod._detect_unverified_robustness_pitfall(probe, probe, False)
    elif helper_case.startswith("sub_"):
        out = rules_mod._detect_subgroup_cherry_picking_pitfall(probe)
    else:
        out = rules_mod._detect_slide_prose_pitfall(probe)

    if expect_hit:
        assert out is not None and len(out) == 2 and _CHINESE_RE.search(out[0])
    else:
        assert out is None


@pytest.mark.parametrize(
    ("case_id", "weird"),
    [
        ("none_payload", None),
        ("empty_payload", {}),
        (
            "corrupt_slides_and_rehearsal_objects",
            {
                "sections": [{"title": "三、稳健性", "body": ""}],
                "slides": [None, "bad-slide", {"title": None, "body": 123, "allocatedSeconds": "bad", "estimatedCpm": True}],
                "defenseRehearsal": {"slideTimings": [None, {"estimatedCpm": "nan"}]},
            },
        ),
        (
            "corrupt_oster_and_subgroup_results",
            {
                "sections": [{"title": "四、异质性", "body": ""}],
                "results": [
                    {"method": "oster-bounds", "headers": ["|δ*|"], "rows": [[None], ["bad"], [True]]},
                    {"method": "subgroup_heterogeneity", "headers": ["子群"], "rows": ["not-a-list"]},
                ],
            },
        ),
    ],
)
def test_wave40_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res)
