"""Permanent CI guard #53 (CI-BE-53): Ordinal Parallel-Lines, LPA Entropy/Spurious Class & IPA Ceiling Red-Team Guard (Wave 38).

Locks down the 3 high-order statistical anti-fabrication red-team interceptors in
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`):
1. `ordinal_logit_missing_parallel_test` <-> `ordinalMissingParallelTest`:
   - Catches Ordered Logit/Probit models on multi-level ordinal outcomes that omit the parallel-lines /
     proportional-odds / Brant test, or violate `p_parallel < 0.05` without switching to generalized
     ordered logit (`GOLOGIT`), multinomial logit, or threshold-specific binary robust models;
   - Preserves `p_parallel >= 0.05`, explicit fallback models when `p_parallel < 0.05`, cross-chapter
     methodology-to-empirical documentation, and methodological warnings.
2. `lpa_low_entropy_or_tiny_spurious_class` <-> `lpaLowEntropyOrTinyClass`:
   - Catches Latent Profile / Latent Class (`LPA/LCA`) models forced into hard cluster assignments when
     `Entropy < 0.80`, or retaining tiny spurious noise classes `< 5%` to fabricate marketing personas;
   - Preserves `Entropy >= 0.80` with `min class >= 5%`, and model-selection comparisons (`K = 2..5`)
     that explicitly discard candidate `K` values having `< 5%` or `Entropy < 0.80`.
3. `ipa_self_stated_ceiling_collapse` <-> `ipaCeilingCollapse`:
   - Catches Importance-Performance Analysis (`IPA`) matrices where self-stated subjective importance
     scores crowd above `> 4.3` (or use fixed `3.0` midpoints causing Quadrant I/II collapse) without
     implicit derived importance (regression / partial-correlation / SHAP) or grand-mean / Z-score
     axis calibration;
   - Preserves implicit derived IPA (`隐性 IPA`), mean-centered / Z-score calibrated crosshairs, and
     genuinely dispersed importance distributions.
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
EXPECTED_WAVE38_CODES = (
    "ordinal_logit_missing_parallel_test",
    "lpa_low_entropy_or_tiny_spurious_class",
    "ipa_self_stated_ceiling_collapse",
)
EXPECTED_WAVE38_PARITY_MAP = {
    "ordinal_logit_missing_parallel_test": "ordinalMissingParallelTest",
    "lpa_low_entropy_or_tiny_spurious_class": "lpaLowEntropyOrTinyClass",
    "ipa_self_stated_ceiling_collapse": "ipaCeilingCollapse",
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


def _clean_wave38_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧助餐供需衔接与持续复购痛点，本研究在某高校调研团队匿名规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.34 核算样本并回收有效问卷 652 份。综合运用累积优势有序回归、高斯对角潜在剖面模型与"
        "体验者衍生重要度四象限矩阵开展递进诊断，发现结算规则透明与热链准点同复购倾向显著正相关（p < 0.0001），"
        "并在横截面观测边界内审慎界定条件预测关联。据此面向价格敏感观望型等细分客群提出四要素可考核改进方案。"
    )
    payload: dict[str, Any] = {
        "title": "银龄餐桌的精准画像：城市社区智慧助餐定序响应与潜剖面分群调查研究",
        "subtitle": "基于 652 份三阶段分层抽样问卷的实证分析",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 55,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、抽样设计与数据质量核验",
                "body": "采用街道—社区—住户三阶段分层抽样（Deff = 1.34，有效样本 n=652），正文保留核心构念映射（Q5–Q16）。\n表 2-1 抽样配额表",
            },
            {
                "id": "s-ord",
                "title": "三、有序回归模型检验",
                "body": (
                    "针对五级定序复购意愿因变量构建累积优势有序 Logit 模型，Brant 平行线检验 p_parallel = 0.412（p >= 0.05，满足比例优势等斜率假定），"
                    "规则透明感知优势比 OR = 2.24（p < 0.0001）。\n表 3-1 有序 Logit 与平行线检验汇总"
                ),
            },
            {
                "id": "s-lpa",
                "title": "四、潜在剖面模型优选",
                "body": (
                    "在 K=2..5 候选集上拟合潜在剖面分析（LPA），K=4 时最小剖面占比仅 3.1% 且 Entropy 降至 0.74 故予舍弃；"
                    "最终按 BIC 最小优选 K=3（分类精确度 Entropy = 0.87，最小类别占比 16.4%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群。\n"
                    "表 4-1 潜在剖面拟合指标对比"
                ),
            },
            {
                "id": "s-ipa",
                "title": "五、重要性表现矩阵诊断",
                "body": (
                    "为避免受访者直接打分的天花板偏差，采用偏相关系数衍生重要度构建体验者隐性 IPA 四象限矩阵，"
                    "锁定菜单更新与错峰引导为重点改进象限。\n图 5-1 衍生重要度四象限图"
                ),
            },
            {
                "id": "s-act",
                "title": "六、分群靶向改进建议",
                "body": (
                    "针对“价格敏感观望型”客群，由街道民政科联合助餐运营方在窗口前置明示补贴抵扣金额；"
                    "面向“刚需高频依赖型”独居长者固化雨雪天气入户保温配餐专班，以 30 天复购提升 10 个百分点验收。"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 合规与辅助工具透明披露",
                "body": "调研团队统一脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


# ===========================================================================
# 1. Registry Constants, 13-Rule Unified Bijection & Zero Cross-Role Imports
# ===========================================================================


def test_ordinal_lpa_ipa_rule_codes_and_13_rule_disjoint_bijection():
    assert rules_mod.ORDINAL_LPA_IPA_RULE_CODES == EXPECTED_WAVE38_CODES
    assert rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP == EXPECTED_WAVE38_PARITY_MAP
    assert set(rules_mod.ORDINAL_LPA_IPA_RULES.keys()) == set(EXPECTED_WAVE38_CODES)

    all_13_py = (
        *rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES,
        *rules_mod.NARRATIVE_COHERENCE_RULE_CODES,
        *rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES,
        *rules_mod.ORDINAL_LPA_IPA_RULE_CODES,
    )
    all_13_ts = (
        *rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP.values(),
        *rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP.values(),
        *rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP.values(),
        *rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP.values(),
    )
    assert len(all_13_py) == len(set(all_13_py)) == 13
    assert len(all_13_ts) == len(set(all_13_ts)) == 13

    for code in EXPECTED_WAVE38_CODES:
        meta = rules_mod.ORDINAL_LPA_IPA_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == EXPECTED_WAVE38_PARITY_MAP[code]
        assert meta["category"] == "statistics"
        assert meta["severity"] == "error"
        for field in ("title", "remediation"):
            val = meta[field]
            assert _CHINESE_RE.search(val)
            assert not _FORBIDDEN_BRACKETS_RE.search(val)
            assert "**" not in val
            assert not _PRIVATE_JARGON_RE.search(val)


def test_pre_submission_rules_retains_zero_cross_role_and_zero_framework_imports():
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
# 2. Compliant Exemplars & Safe Methodological Exemptions (21 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave38_exemplar_passes_100", lambda _d: None),
        (
            "ordinal_probit_with_proportional_odds_parallel_test_ok",
            lambda d: d["sections"][2].update(
                body="针对四档定序采纳等级构建有序 Probit 模型，平行线检验 χ²=4.92，p = 0.296 > 0.05，满足等斜率假定。\n表 3-1 估计"
            ),
        ),
        (
            "ordinal_logit_parallel_violated_switched_to_gologit_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "五级定序意愿有序 Logit 平行线检验 p = 0.008 < 0.05 拒绝比例优势假定，"
                    "故切换为广义有序 Logit（GOLOGIT）放宽平行线约束稳健估计。\n表 3-1 GOLOGIT 结果"
                )
            ),
        ),
        (
            "ordinal_logit_brant_violated_switched_to_threshold_specific_binary_odds_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "累积优势有序回归 Brant 检验 p_parallel = 0.014 < 0.05 违反等斜率假定，"
                    "随即输出逐切点二元拆分稳健优势比三线表加以校准。\n表 3-1 分阈值稳健优势比"
                )
            ),
        ),
        (
            "ordinal_logit_parallel_violated_switched_to_multinomial_logit_ok",
            lambda d: d["sections"][2].update(
                body="针对三档定序结果检验发现违背平行线假定（p = 0.021），故改用多项 Logit 模型分别估计各档相对发生比。\n表 3-1 多项回归"
            ),
        ),
        (
            "ordinal_parallel_documented_in_methodology_chapter_cross_section_ok",
            lambda d: (
                d["sections"][1].update(
                    body="分层抽样（Deff=1.34，n=652），定序模型统一执行 Brant 平行线检验（p_parallel = 0.35）。\n表 2-1 方法"
                ),
                d["sections"][2].update(
                    body="针对五级定序复购因变量拟合有序 Logit 回归，规则透明度 OR = 2.19（p < 0.0001）。\n表 3-1 参数"
                ),
            ),
        ),
        (
            "ordinal_brief_summary_sentence_without_cutpoint_detail_exempt",
            lambda d: d["sections"][2].update(
                body="控制人口学协变量后，规则透明与复购倾向在有序 Logit 回归中呈显著正向统计关联（OR = 2.18，p < 0.0001）。\n表 3-1 汇总"
            ),
        ),
        (
            "ordinal_methodological_warning_against_omitting_parallel_test_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.34，n=652），建模质控严禁遗漏平行线检验即盲目解读有序回归系数。\n表 2-1 质控"
            ),
        ),
        (
            "lpa_exact_boundary_entropy_080_and_min_class_5_0_pct_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "潜在剖面分析（LPA）选定 K=3，分类精确度 Entropy = 0.80，最小类别占比为 5.0%，"
                    "划分为“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”。\n表 4-1 剖面拟合"
                )
            ),
        ),
        (
            "lca_discarding_k5_spurious_2pct_and_adopting_k3_valid_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "潜类别分析（LCA）对比显示 K=5 出现最小潜类别占比仅 2.1% 的噪声类故不予采纳；"
                    "选定 K=3（Entropy = 0.85，最小类占比 18.2%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”。\n表 4-1 LCA"
                )
            ),
        ),
        (
            "lpa_structured_k2_to_k5_comparison_table_with_selected_k3_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lpa-cmp-ok",
                        "title": "表 4-2 LPA 候选类别数拟合对比",
                        "method": "latent_profile",
                        "headers": ["类别数 K", "BIC", "Entropy", "最小类占比", "选定"],
                        "rows": [
                            [2, 4120.5, 0.82, "34.0%", "否"],
                            [3, 3985.2, 0.87, "16.4%", "是"],
                            [4, 4010.8, 0.73, "2.9%", "否"],
                        ],
                    }
                ]
            ),
        ),
        (
            "ipa_shap_derived_importance_overcoming_subjective_4_6_ceiling_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "鉴于受访者主观重要度普遍高于 4.6 分存在天花板堆积，本节改用 SHAP 衍生重要度替代主观打分构建 IPA 四象限矩阵。\n"
                    "图 5-1 SHAP-IPA 矩阵"
                )
            ),
        ),
        (
            "ipa_mean_centered_zscore_calibrated_axes_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "针对主观重要度集中偏高现象，采用 Z-score 标准化切分并以样本全局均值校准十字坐标轴构建 IPA 矩阵。\n"
                    "图 5-1 标准化 IPA 象限"
                )
            ),
        ),
        (
            "ipa_well_dispersed_subjective_importance_scores_3_1_to_4_5_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "构建重要性—表现四象限矩阵，各指标重要度均值=3.18、重要度均值=3.74、重要度均值=4.22、重要度均值=4.51，区分度良好。\n"
                    "图 5-1 IPA 图"
                )
            ),
        ),
        (
            "ipa_methodological_warning_against_ceiling_effect_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.34，n=652），问卷设计严禁主观重要度膨胀引发天花板效应导致全挤入第一象限。\n表 2-1 设计"
            ),
        ),
        (
            "bibliography_citing_brant_lpa_and_ipa_ceiling_papers_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "刘畅. 有序 Logit 未做平行线检验与 LPA Entropy=0.65 误用辨析. 统计研究, 2025.\n"
                        "赵敏. 主观 IPA 重要度均高于 4.5 分天花板效应修正研究. 旅游学刊, 2025."
                    ),
                }
            ),
        ),
        (
            "appendix_section_discussing_rejected_lpa_models_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-lpa",
                    "title": "附录二 补充拟合记录",
                    "body": "探索阶段 K=6 时 Entropy=0.61 且最小类占比 1.2%，仅留存归档备查。",
                }
            ),
        ),
        (
            "structured_ipa_snapshot_with_dispersed_importance_ok",
            lambda d: (
                d["sections"][4].update(body="表 5-2 给出了四象限坐标明细。\n表 5-2 IPA 坐标"),
                d.update(
                    results=[
                        {
                            "id": "res-ipa-ok",
                            "title": "表 5-2 重要性—表现坐标表",
                            "method": "ipa",
                            "headers": ["服务要素", "重要性均值", "表现均值"],
                            "rows": [["餐品温度", 4.58, 3.62], ["窗口秩序", 3.95, 3.48], ["装饰美观", 3.12, 4.10]],
                        }
                    ]
                ),
            ),
        ),
        (
            "structured_implicit_ipa_snapshot_with_high_values_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-imp-ipa-ok",
                        "title": "表 5-2 体验者隐性 IPA 矩阵",
                        "method": "ipa",
                        "headers": ["要素", "衍生重要度", "表现均值"],
                        "rows": [["A", 0.42, 3.5], ["B", 0.31, 3.8], ["C", 0.19, 4.2]],
                    }
                ]
            ),
        ),
        (
            "structured_ordinal_snapshot_clean_parallel_lines_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ord-ok",
                        "title": "表 3-2 有序回归参数",
                        "method": "ordinal_brant",
                        "headers": ["变量", "OR", "Brant p_parallel"],
                        "rows": [["规则透明", 2.24, 0.412]],
                    }
                ]
            ),
        ),
        (
            "lpa_unselected_k2_to_k5_table_without_selected_column_skips_ambiguous_multi_k_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lpa-multik",
                        "title": "表 4-2 LPA 候选 K=2..4 指标",
                        "method": "lpa",
                        "headers": ["K", "BIC", "Entropy", "最小类占比"],
                        "rows": [[2, 4100, 0.81, "40.0%"], [3, 3980, 0.87, "16.4%"], [4, 4020, 0.72, "3.1%"]],
                    }
                ]
            ),
        ),
    ],
)
def test_compliant_ordinal_lpa_and_ipa_reports_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave38_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_WAVE38_CODES)), f"[{case_id}] false positive: {res['checks']}"
    assert res["passed"] is True
    assert res["score"] == 100


# ===========================================================================
# 3. Adversarial Pitfall Matrix Across All 3 Wave 38 Rules (45 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule 1: ordinal_logit_missing_parallel_test (15 cases) ---
        (
            "ordinal_5_level_outcome_ologit_missing_parallel_test",
            lambda d: d["sections"][2].update(
                body="针对五级定序复购意愿因变量构建有序 Logit 模型，估计得出规则透明度优势比 OR=2.24（p < 0.0001）。\n表 3-1 有序回归"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_7_level_likert_oprobit_missing_proportional_odds_test",
            lambda d: d["sections"][2].update(
                body="以七级李克特满意度作为定序被解释变量拟合有序 Probit 回归，汇报各协变量边际概率变化。\n表 3-1 参数"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_1_to_5_grade_cumulative_odds_cutpoints_without_parallel_test",
            lambda d: d["sections"][2].update(
                body="针对 1-5 分定序因变量拟合累积优势 Ordered Logit 模型（切点阈值 τ1=-1.42，τ2=0.18，τ3=1.65），解释统一优势比。\n表 3-1 切点"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_4_tier_outcome_ologit_acronym_missing_parallel",
            lambda d: d["sections"][2].update(
                body="对四档定序就餐频次结果运行 OLOGIT 回归模型，检验可达性净关联效应。\n表 3-1 OLOGIT"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_explicitly_admitting_no_parallel_lines_test",
            lambda d: d["sections"][2].update(
                body="采用有序 Logistic 回归分析持续意愿影响因素，未进行平行线检验即直接解读各变量 OR 值。\n表 3-1 回归"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_explicitly_omitting_proportional_odds_test",
            lambda d: d["sections"][2].update(
                body="本节建立定序回归模型拟合多分类有序响应，省略比例优势检验直接报告回归斜率。\n表 3-1 定序模型"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_explicitly_skipping_brant_test",
            lambda d: d["sections"][2].update(
                body="构建 Ordered Logit 模型估计五档评分影响机制，跳过 Brant 检验直接汇总显著性。\n表 3-1 估计"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_parallel_violated_p_0004_without_robust_fallback",
            lambda d: d["sections"][2].update(
                body="有序 Logit 回归平行线检验 χ²=22.6，p = 0.004（拒绝等斜率假定），本文仍直接采用该有序 Logit 统一优势比解释效应。\n表 3-1 结果"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_brant_rejected_without_gologit_or_binary_splits",
            lambda d: d["sections"][2].update(
                body="Ordered Logistic 模型 Brant 检验显著拒绝原假设，以下继续沿用累积优势模型参数展开讨论。\n表 3-1 参数"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_proportional_odds_failed_p_parallel_0018_uncorrected",
            lambda d: d["sections"][2].update(
                body="比例优势检验未通过（p_parallel = 0.018），但模型整体似然比显著，故保留原有序回归系数。\n表 3-1 拟合"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_probit_violating_parallel_lines_assumption_uncorrected",
            lambda d: d["sections"][2].update(
                body="有序 Probit 估计结果违反平行线假定，仍按单一潜变量斜率计算边际效应。\n表 3-1 边际效应"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_missing_parallel_in_structured_blocks",
            lambda d: d["sections"][2].update(
                body="",
                blocks=[{"kind": "paragraph", "text": "针对五级定序结果构建有序 Logit 回归，未报告平行线核验直接列出 OR 值。\n表 3-1 回归"}],
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_structured_snapshot_parallel_violated_warning_uncorrected",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ord-warn1",
                        "title": "表 3-2 有序 Logit 估计表",
                        "method": "ordinal_logit",
                        "headers": ["变量", "OR", "p 值"],
                        "rows": [["可达性", 2.15, "p < 0.0001"]],
                        "warnings": ["ORDINAL_PARALLEL_LINES_VIOLATED"],
                    }
                ]
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_structured_snapshot_brant_rejected_warning_uncorrected",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ord-warn2",
                        "title": "表 3-2 累积优势回归结果",
                        "method": "ologit",
                        "headers": ["变量", "系数"],
                        "rows": [["价格透明", 0.78]],
                        "warnings": ["BRANT_REJECTED"],
                    }
                ]
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        (
            "ordinal_oprobit_missing_equal_slopes_admission",
            lambda d: d["sections"][2].update(
                body="OPROBIT 模型缺失等斜率检验，直接将回归系数用于政策排序。\n表 3-1 排序"
            ),
            "ordinal_logit_missing_parallel_test",
        ),
        # --- Rule 2: lpa_low_entropy_or_tiny_spurious_class (15 cases) ---
        (
            "lpa_low_entropy_068_forced_into_hard_personas",
            lambda d: d["sections"][3].update(
                body=(
                    "潜在剖面分析（LPA）选定 K=3，分类精确度 Entropy = 0.68，直接按最大后验概率硬分群为"
                    "“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”。\n表 4-1 剖面"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_borderline_entropy_079_adopted_as_optimal",
            lambda d: d["sections"][3].update(
                body=(
                    "潜在剖面模型最终确定 K=3（Entropy 为 0.79，最小类占比 15.0%），划分为"
                    "“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”。\n表 4-1 拟合"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lca_normalized_entropy_062_used_for_segmentation",
            lambda d: d["sections"][3].update(
                body=(
                    "潜类别分析（LCA）模型归一化分类熵仅为 0.62，据此将受访者归为"
                    "“刚需高频依赖型”与“价格敏感观望型”两类群体。\n表 4-1 潜类别"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_classification_entropy_071_claimed_clear",
            lambda d: d["sections"][3].update(
                body=(
                    "LPA 拟合显示分类熵低至 0.71，表明三类客群“刚需高频依赖型”、“价格敏感观望型”、“品质审慎偶发型”边界清晰。\n"
                    "图 4-1 剖面图"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_retaining_tiny_spurious_class_2_4_pct",
            lambda d: d["sections"][3].update(
                body=(
                    "潜在剖面分析（LPA，Entropy=0.86）选定 K=4，其中最小剖面占比仅为 2.4%，"
                    "命名为“刚需高频依赖型”、“价格敏感观望型”、“品质审慎偶发型”与“极端排斥孤立型”。\n表 4-1 四剖面"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lca_borderline_tiny_class_4_8_pct_retained",
            lambda d: d["sections"][3].update(
                body=(
                    "潜类别模型（LCA，Entropy=0.84）保留四类解，最小潜类别占比为 4.8%，"
                    "包含“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 占比"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_named_persona_with_1_9_pct_share_fabricated",
            lambda d: d["sections"][3].update(
                body=(
                    "基于 LPA（Entropy=0.88）提取出“刚需高频依赖型”、“价格敏感观望型”以及“高奢定制狂热型”（占比 1.9%）并设计专属套餐。\n"
                    "表 4-1 客群"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lca_fourth_class_3_5_pct_retained_in_typology",
            lambda d: d["sections"][3].update(
                body=(
                    "潜类别分析（Entropy=0.83）确定四类别方案，第 4 潜类别样本占比仅 3.5%，与“价格敏感观望型”并列分析。\n"
                    "表 4-1 方案"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_both_low_entropy_074_and_tiny_2_8_pct_retained",
            lambda d: d["sections"][3].update(
                body=(
                    "Latent Profile Analysis 选取 K=5（Entropy=0.74，最小类别占比 2.8%），涵盖“刚需高频依赖型”与“价格敏感观望型”。\n"
                    "表 4-1 五剖面"
                )
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_low_entropy_in_structured_blocks",
            lambda d: d["sections"][3].update(
                body="识别出“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 剖面",
                blocks=[{"kind": "callout", "text": "LPA 选定模型 Entropy = 0.66，直接用于硬分群方差检验。"}],
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_structured_snapshot_low_entropy_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lpa-w1",
                        "title": "表 4-2 潜在剖面优选表",
                        "method": "lpa",
                        "headers": ["指标", "数值"],
                        "rows": [["BIC", 3990.1]],
                        "warnings": ["LPA_LOW_ENTROPY"],
                    }
                ]
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_structured_snapshot_spurious_tiny_class_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lpa-w2",
                        "title": "表 4-2 潜在剖面结果",
                        "method": "latent_profile",
                        "headers": ["剖面", "比例"],
                        "rows": [["剖面一", "96.8%"], ["剖面二", "3.2%"]],
                        "warnings": ["LPA_SPURIOUS_TINY_CLASS"],
                    }
                ]
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lpa_structured_single_row_entropy_072_table",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lpa-s1",
                        "title": "表 4-2 选定三剖面模型拟合度",
                        "method": "lpa",
                        "headers": ["模型", "BIC", "Entropy", "最小类占比"],
                        "rows": [["三剖面模型", 4012.4, 0.72, "18.5%"]],
                    }
                ]
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lca_structured_selected_row_tiny_3_6_pct_table",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-lca-sel",
                        "title": "表 4-2 LCA 候选模型优选",
                        "method": "lca",
                        "headers": ["类别数 K", "BIC", "Entropy", "最小类占比", "选定"],
                        "rows": [
                            [3, 3890.0, 0.85, "15.2%", "否"],
                            [4, 3875.0, 0.83, "3.6%", "是"],
                        ],
                    }
                ]
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        (
            "lca_fifth_class_0_9_pct_noise_cluster",
            lambda d: d["sections"][3].update(
                body="潜类别分群（Entropy=0.82）中第 5 类占比为 0.9%，连同“价格敏感观望型”一并纳入营销矩阵。\n表 4-1 分群"
            ),
            "lpa_low_entropy_or_tiny_spurious_class",
        ),
        # --- Rule 3: ipa_self_stated_ceiling_collapse (15 cases) ---
        (
            "ipa_subjective_importance_all_above_4_5_uncalibrated",
            lambda d: d["sections"][4].update(
                body="基于受访者直接打分构建 IPA 四象限图，结果显示全部 12 项服务指标主观重要度均值均高于 4.5 分。\n图 5-1 IPA 图"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_all_importance_crowded_above_4_4_quadrant_distortion",
            lambda d: d["sections"][4].update(
                body="重要性—表现分析显示各项重要性得分全部集中在 4.4 分以上，以中值切分后落入上半区。\n图 5-1 四象限"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_borderline_minimum_importance_above_4_35_uncalibrated",
            lambda d: d["sections"][4].update(
                body="在 IPA 矩阵中，受访者评价重要度最低亦超过 4.35 分，直接按原始均值绘图。\n图 5-1 矩阵"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_explicit_ceiling_effect_admission_without_remedy",
            lambda d: d["sections"][4].update(
                body="问卷主观重要性呈现严重天花板效应，本节仍直接以原始自陈均值绘制 IPA 四象限图。\n图 5-1 象限"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_fixed_midpoint_3_0_causing_all_items_in_quadrants_1_and_2",
            lambda d: d["sections"][4].update(
                body="IPA 四象限分析以量表中点 3.0 分作为象限分割线，导致全部指标落入第一二象限。\n图 5-1 分布"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_fixed_3_point_crosshair_crowding_quadrant_1",
            lambda d: d["sections"][4].update(
                body="重要性—满意度分析采用固定中值 3 分作为十字线，结果指标悉数挤入第 1 象限。\n图 5-1 象限"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_four_inline_importance_means_all_gt_4_30",
            lambda d: d["sections"][4].update(
                body=(
                    "IPA 测度结果：食品安全重要度均值=4.72、价格实惠重要度均值=4.61、送餐准时重要度均值=4.53、菜单丰富重要度均值=4.41。\n"
                    "表 5-1 得分表"
                )
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_three_inline_importance_scores_4_36_to_4_82",
            lambda d: d["sections"][4].update(
                body="重要性—绩效矩阵中三项核心维度分别为重要性得分=4.36、重要性得分=4.54、重要性得分=4.82。\n表 5-1 矩阵"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_english_importance_performance_universally_above_4_6",
            lambda d: d["sections"][4].update(
                body="Importance-Performance 分析中受访者自陈重要性普遍高于 4.6，直接划分四象限优先级。\n图 5-1 IPA"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_direct_rating_all_greater_than_4_4",
            lambda d: d["sections"][4].update(
                body="IPA 评价中直接打分重要度皆大于 4.4，据此将低表现项全部列为重点改进。\n图 5-1 诊断"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_all_squeezed_at_4_5_ceiling",
            lambda d: d["sections"][4].update(
                body="受访者评价重要度全挤在 4.5 附近，直接输出传统 IPA 象限图。\n图 5-1 传统 IPA"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_ceiling_in_structured_blocks",
            lambda d: d["sections"][4].update(
                body="",
                blocks=[{"kind": "paragraph", "text": "IPA 分析中各维度主观重要性均值均高于 4.45，直接绘制原始散点。\n图 5-1 散点"}],
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_structured_snapshot_all_rows_gt_4_30_uncalibrated",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("衍生重要度", "四象限")),
                d["sections"][4].update(body="表 5-2 展示了各属性坐标值。\n表 5-2 IPA 表"),
                d.update(
                    results=[
                        {
                            "id": "res-ipa-bad1",
                            "title": "表 5-2 IPA 属性得分表",
                            "method": "ipa",
                            "headers": ["属性", "重要性均值", "满意度均值"],
                            "rows": [
                                ["食品安全", 4.78, 3.85],
                                ["计价透明", 4.62, 3.31],
                                ["送餐速度", 4.49, 3.44],
                                ["保温效果", 4.38, 3.52],
                            ],
                        }
                    ]
                ),
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_structured_snapshot_subjective_header_3_rows_gt_4_30",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("衍生重要度", "四象限")),
                d["sections"][4].update(body="结合表 5-2 识别改进象限。\n表 5-2 矩阵"),
                d.update(
                    results=[
                        {
                            "id": "res-ipa-bad2",
                            "title": "表 5-2 重要性—绩效汇总",
                            "method": " analysis",
                            "headers": ["维度", "主观重要度", "表现得分"],
                            "rows": [["维度甲", 4.41, 3.2], ["维度乙", 4.55, 3.6], ["维度丙", 4.69, 4.0]],
                        }
                    ]
                ),
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
        (
            "ipa_importance_satisfaction_slash_overall_above_4_38",
            lambda d: d["sections"][4].update(
                body="重要度/满意度矩阵测算表明各题项重要度均值整体超过 4.38，直接按原始分切分象限。\n图 5-1 象限"
            ),
            "ipa_self_stated_ceiling_collapse",
        ),
    ],
)
def test_adversarial_ordinal_lpa_and_ipa_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave38_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["category"] == "statistics"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 4. Full 13-Rule Mega Compounding, Facade Parity, Helpers & HTTP Endpoint
# ===========================================================================


@pytest.fixture
def wave38_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard53_pw@127.0.0.1:55432/evix_guard53_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner53@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-53",
        preflight_temp_dir=tmp_path / "preflight-guard-53",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-53-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-53-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-5353-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-5353-4111-8111-111111111111"
    proj_id = "33333333-5353-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner53@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "世纪双破红队核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第53套后端护栏项目",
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


def test_all_thirteen_wave35_to_wave38_redteam_rules_compound_and_match_facade():
    draft = _clean_wave38_report()
    draft["sections"] = [
        {"id": "s-abs", "title": "摘要", "body": "社区助餐调研共回收有效问卷 652 份，围绕多模型开展实证检验与改进方案设计。" * 5},
        {
            "id": "s-orphan",
            "title": "二、微博爬虫与高频词云",
            "body": "爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。",
        },
        {
            "id": "s-stuff",
            "title": "三、抽样与原始问卷堆砌",
            "body": (
                "分层抽样（Deff=1.34，n=652）：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
                "潜在剖面分析（LPA）选定 K=4，Entropy=0.69 且最小剖面占比仅为 2.2%，划分为“刚需高频依赖型”与“价格敏感观望型”。\n"
                "针对五级定序复购因变量构建有序 Logit 模型，未进行平行线检验。\n"
                "IPA 四象限中各项主观重要度均值均高于 4.55 分，未采用衍生重要度。\n"
                "fsQCA 组态 S1 原始一致性为 0.65、PRI=0.38，构成充分组态；"
                "倾向得分匹配（PSM）彻底消除了全部内生性；"
                "KANO 模型仅凭李克特满意度均值直接划分魅力属性与必备属性；"
                "联合分析要求每位受访者连续评估 22 张正交轮廓卡；"
                "调节效应未做均值中心化且 VIF=20.8；"
                "基于单期横截面问卷硬套双重差分 DID 模型。\n表 4-1 汇总"
            ),
        },
        {
            "id": "s-act",
            "title": "五、宏观对策建议",
            "body": "建议政府加大财政补贴、企业提升餐品质量、社区加强政策宣传。",
        },
        draft["sections"][-1],
    ]

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    expected_all_13 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(EXPECTED_WAVE38_CODES)
    )
    assert expected_all_13 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "ordinal_logit_missing_parallel_test",
            lambda d: d["sections"][2].update(body="针对五级定序因变量构建有序 Logit 回归，未进行平行线检验。\n表 3-1 回归"),
        ),
        (
            "lpa_low_entropy_or_tiny_spurious_class",
            lambda d: d["sections"][3].update(
                body="潜在剖面分析（LPA）选定 K=3，Entropy=0.67，划分为“刚需高频依赖型”与“价格敏感观望型”。\n表 4-1 剖面"
            ),
        ),
        (
            "ipa_self_stated_ceiling_collapse",
            lambda d: d["sections"][4].update(body="IPA 四象限中各指标主观重要度均值均高于 4.5 分，直接按原始分绘图。\n图 5-1 IPA"),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave38_rules(
    wave38_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave38_http_env["client"]
    headers = wave38_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave38_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave38_report())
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
        ("ord_clean", "针对五级定序结果拟合有序 Logit，平行线检验 p_parallel=0.42 > 0.05。", False),
        ("ord_bad", "针对五级定序结果拟合有序 Logit，未进行平行线检验。", True),
        ("lpa_clean", "潜在剖面 LPA 选定 K=3，Entropy=0.86，最小类占比 14.2%。", False),
        ("lpa_bad", "潜在剖面 LPA 选定 K=4，Entropy=0.71，最小剖面占比仅为 2.3%。", True),
        ("ipa_clean", "采用偏相关衍生重要度构建隐性 IPA 四象限矩阵。", False),
        ("ipa_bad", "IPA 四象限分析中各维度主观重要度均值均高于 4.5 分。", True),
    ],
)
def test_direct_wave38_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("ord_"):
        out = rules_mod._detect_ordinal_parallel_pitfall(probe, probe)
    elif helper_case.startswith("lpa_"):
        out = rules_mod._detect_lpa_entropy_or_tiny_class_pitfall(probe)
    else:
        out = rules_mod._detect_ipa_ceiling_pitfall(probe)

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
            "corrupt_lpa_and_ipa_results",
            {
                "sections": [{"title": "四、LPA 与 IPA", "body": ""}],
                "results": [
                    {"method": "lpa", "headers": ["Entropy", "最小类占比"], "rows": [["not-num", "bad%"]]},
                    {"method": "ipa", "headers": ["重要性均值"], "rows": [[None], ["x"], [True]]},
                ],
            },
        ),
    ],
)
def test_wave38_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res)
