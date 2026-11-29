"""Permanent CI guard #45 (CI-BE-45): Grand-Finals Specialty Method Pitfalls Red-Team Guard (Wave 35).

Locks down the 4 Grand-Finals champion-tier statistical red-team interceptors in
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`):
1. `fsqca_uncalibrated_or_low_pri`:
   - Catches raw/solution consistency < 0.75 or PRI < 0.50 packaged as sufficient configurations,
     uncalibrated raw Likert scores directly fed into truth tables, and asymmetric configurations
     misread as linear single-variable net causal effects;
   - Preserves necessity tests (< 0.90 non-necessary conditions), coverage metrics (0.10-0.45),
     honest row exclusions, and non-linear contrast explanations.
2. `psm_causal_overreach_or_imbalance`:
   - Catches cross-sectional PSM claims of "completely eliminating endogeneity / unobserved confounders /
     strictly proving causal effects", and post-matching |SMD| > 0.20 (or > 20% bias) spun as balanced;
   - Preserves pre-matching SMD > 0.20 paired with post-matching |SMD| < 0.10, honest residual imbalance
     disclosures, CIA unobserved-confounder disclaimers, and IV-2SLS co-occurrence.
3. `kano_unpaired_or_mean_misuse`:
   - Catches unpaired KANO designs omitting dysfunctional items and single-direction Likert mean cutoffs
     used to hard-classify M/O/A/I demand attributes;
   - Preserves paired 5x5 KANO matrices and Better-Worse quadrant mean cutoffs (`均值 Better` / `均值 |Worse|`).
4. `conjoint_excessive_cards_or_missing_optout`:
   - Catches > 15 unblocked orthogonal profile cards / choice sets evaluated continuously per respondent
     (cognitive fatigue breakdown) and missing "均不选择" opt-out baselines extrapolated as absolute market
     penetration / real conversion share;
   - Preserves <= 15 cards per respondent, blocked orthogonal designs (e.g., 18 cards in 3 blocks of 6),
     and relative-preference boundary disclaimers.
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
from sqlalchemy.orm import Session as OrmSession
from sqlalchemy.pool import StaticPool

from application.providers import FixtureProvider
from evix_api.app import create_app
from infrastructure.database.models import Base, Member, Project, Session as DbSessionModel, Team, User, now
from infrastructure.security import keyed
from infrastructure.settings import Settings
from multi_agent import pre_submission_rules as rules_mod
from multi_agent.agents.writing_agent.services import pre_submission_gate as gate_facade

TRUSTED_ORIGIN = "http://127.0.0.1:3180"
EXPECTED_RULE_CODES = (
    "fsqca_uncalibrated_or_low_pri",
    "psm_causal_overreach_or_imbalance",
    "kano_unpaired_or_mean_misuse",
    "conjoint_excessive_cards_or_missing_optout",
)
EXPECTED_BENCHMARK_MAP = {
    "fsqca_uncalibrated_or_low_pri": "fsqcaLowPriOrCausal",
    "psm_causal_overreach_or_imbalance": "psmCausalOrImbalance",
    "kano_unpaired_or_mean_misuse": "kanoUnpairedMeanMisuse",
    "conjoint_excessive_cards_or_missing_optout": "conjointFatigueOrNoOptout",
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


def _assert_audit_prose_hygiene(audit_res: dict[str, Any]) -> None:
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


def _clean_exemplar_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧养老服务供需错配与长者续约意愿，本研究在某高校市场调研团队匿名规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.38 核算目标样本并回收有效问卷 642 份。综合运用卡诺正反配对需求模型、离散选择联合分析、"
        "倾向得分卡尺匹配与模糊集定性比较分析开展多维互证，发现适老交互响应与医养联动可达性同续约意愿呈显著正向关联（p < 0.0001），"
        "并在横截面观测边界内审慎界定统计关联与条件组态。据此提出面向街道民政部门、社区运营方与平台技术方的分级迭代方案。"
    )
    payload: dict[str, Any] = {
        "title": "银龄触网的门槛与温度：城市社区智慧养老服务采纳机制调查",
        "subtitle": "基于 642 份多阶段分层抽样问卷的实证研究",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 56,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "调查方案与抽样设计",
                "body": "采用街道—社区—住户三阶段分层抽样，以设计效应 Deff = 1.38 修正基准样本量，共回收有效样本 n=642。\n表 3-1 分层抽样框与权重校准",
            },
            {
                "id": "s-emp",
                "title": "实证分析与特种模型检验",
                "body": "在横截面调查约束下，响应及时性与服务续约意愿呈显著正向统计关联（p < 0.0001）。\n图 4-1 核心维度分布与置信区间",
            },
            {
                "id": "s-app",
                "title": "附录与合规说明",
                "body": "赛队信息统一脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


def _with_empirical_body(emp_body: str, *, extra_sections: list[dict[str, Any]] | None = None, results: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    draft = _clean_exemplar_report()
    draft["sections"][2]["body"] = emp_body + "\n表 4-1 特种实证模型参数汇总"
    if extra_sections:
        draft["sections"].extend(deepcopy(extra_sections))
    if results is not None:
        draft["results"] = deepcopy(results)
    return draft


# ===========================================================================
# 1. Rule Registry, Benchmark Parity Mapping & Zero Cross-Role Architecture
# ===========================================================================


def test_grand_finals_rule_codes_and_benchmark_parity_contract_exact_match():
    assert rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES == EXPECTED_RULE_CODES
    assert rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP == EXPECTED_BENCHMARK_MAP
    assert set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULES.keys()) == set(EXPECTED_RULE_CODES)

    for code in EXPECTED_RULE_CODES:
        meta = rules_mod.GRAND_FINALS_METHOD_PITFALL_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == EXPECTED_BENCHMARK_MAP[code]
        assert meta["category"] == "statistics"
        assert meta["severity"] == "error"
        for field in ("title", "remediation"):
            val = meta[field]
            assert _CHINESE_RE.search(val)
            assert not _FORBIDDEN_BRACKETS_RE.search(val)
            assert "**" not in val
            assert not _PRIVATE_JARGON_RE.search(val)


def test_pre_submission_rules_maintains_zero_cross_role_or_upper_layer_imports():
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
        assert not mod.startswith("multi_agent.agents."), f"Shared rule layer must not import role package: {mod}"
        assert not mod.startswith("multi_agent.workflow"), f"Shared rule layer must not import workflow: {mod}"


# ===========================================================================
# 2. Compliant Exemplar & Safe Academic Exemptions (Zero False Positives)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "compliant_body"),
    [
        (
            "clean_baseline_report",
            "在横截面调查约束下，适老界面清晰度与持续使用意愿呈显著正向相关关系（p < 0.0001）。",
        ),
        (
            "compliant_fsqca_095_0501_005_and_necessity_below_090",
            "采用模糊集定性比较分析（fsQCA），按 95%、50%、5% 分位数直接法完成隶属度校准，并对精确处于 0.50 交叉点的观测微调为 0.501 以免丢样。"
            "必要性检验显示单一前因条件的一致性介于 0.58–0.72 之间（均低于 0.90 阈值），不构成必要条件。"
            "真值表按频数阈值 3、原始一致性不低于 0.80 且 PRI 一致性不低于 0.70 筛选，识别出 3 条高续约意愿充分组态（组态 C1 原始一致性为 0.864，PRI=0.792，原始覆盖度为 0.341，唯一覆盖度为 0.118；解的总体一致性为 0.851，总覆盖度为 0.586）。"
            "不同于传统线性回归估计单一变量净效应，组态结果揭示了多重条件并发与殊途同归的非对称集合关系。",
        ),
        (
            "compliant_fsqca_honest_exclusion_of_low_consistency_and_low_pri_row",
            "真值表初筛中，某候选行的原始一致性为 0.69、PRI=0.43，因未达到 0.80 与 0.70 截断门槛故予以剔除，不纳入充分组态解。",
        ),
        (
            "compliant_psm_template_balanced_with_cia_disclaimer",
            "采用 1:1 卡尺倾向得分匹配（卡尺宽度 0.2×SD，有效配对观测 412 条），匹配前年龄标准化均值差 SMD=0.46，匹配后最大协变量绝对标准化均值差降至 |SMD|_max=0.062（均小于 0.10 阈值，远低于 0.20 警戒线，协变量均通过平衡性检验），匹配后平均净差异 ATT=0.384（p < 0.0001）。"
            "需要指出，横截面倾向得分匹配仅能平衡可观测协变量，无法彻底消除未观测混杂偏误，不能单独证明严格因果效应。",
        ),
        (
            "compliant_psm_honest_residual_imbalance_disclosure",
            "采用 1:1 卡尺倾向得分匹配（有效配对观测 318 条），匹配后最大协变量绝对标准化均值差 SMD=0.240（个别协变量仍存残余不平衡，未通过严格平衡性检验，宜结合双重稳健回归复核）。",
        ),
        (
            "compliant_psm_alongside_iv_2sls_in_same_chapter",
            "首先采用倾向得分匹配平衡可观测人口学协变量（匹配后 SMD=0.054，通过平衡性检验）；针对潜在遗漏变量问题，进一步采用工具变量两阶段最小二乘克服未观测混杂内生性。",
        ),
        (
            "compliant_kano_paired_5x5_with_better_worse_means",
            "摒弃仅凭单向李克特满意度均值划分属性的做法，本研究基于 Kano 正反双向配对五档题项构建 5×5 交叉判别矩阵，"
            "对 6 项适老服务特性实施 M/O/A/I/R/Q 属性分类与 Better-Worse 象限测度（配对样本 n=642，均值 Better=0.58、均值 |Worse|=0.46，可疑与反向作答占比合计 4.2%）。",
        ),
        (
            "compliant_conjoint_blocked_18_into_3x6_with_optout",
            "联合分析经正交设计共生成 18 张产品轮廓卡，采用正交分块设计随机分为 3 组，每位受访者仅评估 6 张轮廓卡（严格控制在 15 张以内以防认知疲劳），"
            "且每组选择集均设置“均不选择（维持现状）”退出基线，据此测算属性相对重要性（合计 100%）与边际支付意愿 WTP。",
        ),
        (
            "compliant_conjoint_15_cards_boundary_pass",
            "在联合分析模块中，每位受访者完成 15 张正交轮廓卡比较，每组均提供“均不选择”退出选项。",
        ),
        (
            "compliant_conjoint_no_optout_with_explicit_relative_share_disclaimer",
            "由于本离散选择实验未设置“均不选择”退出选项，模型模拟所得份额仅反映备选方案间的条件相对偏好结构，不可直接外推为市场绝对渗透率或全市场真实购买转化率。",
        ),
        (
            "compliant_fsqca_low_unique_coverage_008_not_mistaken_for_consistency",
            "模糊集定性比较分析（fsQCA）中，组态 P1 原始一致性为 0.882、PRI 一致性为 0.765，原始覆盖度为 0.214、唯一覆盖度为 0.082，构成高采纳意愿的充分组态。",
        ),
        (
            "compliant_conjoint_12_cards_with_none_option_and_wtp",
            "离散选择实验中每位受访者评估 12 套选择集（每套含“以上都不选”退出基线），测算上门护理属性边际支付意愿 WTP 为 26.8 元/次。",
        ),
        (
            "compliant_kano_methodological_warning_against_unidirectional_mean",
            "为避免传统问卷仅凭单向满意度均值硬划需求属性的偏差，本研究严格配对采集具备与不具备双向五档题项并核算满意系数与不满意系数。",
        ),
    ],
)
def test_compliant_specialty_method_prose_has_zero_false_positives(case_id: str, compliant_body: str):
    draft = _with_empirical_body(compliant_body)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_prose_hygiene(res)
    flagged_ids = {c["id"] for c in res["checks"]}
    assert not (flagged_ids & set(EXPECTED_RULE_CODES)), f"[{case_id}] unexpected pitfall hit: {res['checks']}"
    assert res["passed"] is True, f"[{case_id}] compliant draft failed: {res['checks']}"
    assert res["score"] == 100, f"[{case_id}] compliant draft lost points: {res['checks']}"


def test_reference_section_citing_methodological_pitfall_literature_is_exempt():
    draft = _clean_exemplar_report()
    draft["sections"].append(
        {
            "id": "s-ref",
            "title": "参考文献",
            "body": (
                "张华. 警惕仅凭单向李克特满意度均值硬划 KANO 属性与未做正反双向配对误区. 统计研究, 2025.\n"
                "李强. 横截面倾向得分匹配（PSM）无法彻底消除内生性与单人评估 24 张正交轮廓卡疲劳效应研究. 管理世界, 2025."
            ),
        }
    )
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_prose_hygiene(res)
    assert res["passed"] is True
    assert not ({c["id"] for c in res["checks"]} & set(EXPECTED_RULE_CODES))


# ===========================================================================
# 3. Adversarial Prose Pitfall Matrix Across All 4 Grand-Finals Rules
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "bad_prose", "expected_code"),
    [
        # --- Rule 1: fsqca_uncalibrated_or_low_pri (8 cases) ---
        (
            "fsqca_raw_consistency_068_packaged_as_sufficient",
            "模糊集定性比较分析（fsQCA）结果显示，组态 S1 的原始一致性为 0.68，构成高续约意愿的核心充分组态。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_borderline_consistency_074_packaged_as_driving_path",
            "在组态分析中，路径 H2 的组态一致性达 0.74，属于高满意度的驱动组态并得以稳健成立。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_low_pri_042_retained_despite_082_raw_consistency",
            "fsQCA 真值表分析表明，组态 C2 的原始一致性为 0.82、PRI=0.42，构成高采纳意愿的充分条件路径。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_borderline_low_pri_049_included_in_solution",
            "定性比较分析中组态 M3 的 PRI 一致性为 0.49，保留纳入充分组态解作为核心路径解释。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_uncalibrated_raw_scores_built_into_truth_table",
            "本研究开展 fsQCA 组态分析时未经隶属度校准直接构建真值表并执行布尔最小化。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_raw_1_to_5_likert_directly_fed_into_qca",
            "组态建模直接将 1-5 分原始打分输入 fsQCA 软件运行标准分析。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_misinterpreted_as_single_variable_linear_net_causal_effect",
            "上述 fsQCA 组态分析证明了单一前因变量的独立线性净因果效应。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_configuration_translated_into_per_unit_marginal_causal_slope",
            "研究将该非对称组态路径等同于每提升 1 单位的净因果效应进行政策弹性测算。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        # --- Rule 2: psm_causal_overreach_or_imbalance (7 cases) ---
        (
            "psm_claims_complete_elimination_of_all_endogeneity",
            "本研究通过倾向得分匹配（PSM）彻底消除了全部内生性与样本自选择偏误。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_claims_eliminating_unobserved_confounders",
            "1:1 卡尺倾向得分匹配有效消除了未观测混杂与隐性遗漏变量干扰。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_claims_strict_proof_of_cross_sectional_causal_effect",
            "基于横截面 PSM 近邻匹配严格证明了助餐补贴对长者生活满意度的因果效应。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_att_claims_conclusive_causal_relationship",
            "倾向得分匹配估计所得平均处理效应 ATT 确凿证明了因果关系与作用机制。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_post_matching_smd_026_spun_as_balanced",
            "倾向得分匹配后收入协变量 SMD=0.26，所有协变量均通过平衡性检验且平衡性良好。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_pre_055_post_031_spun_as_achieved_balance",
            "PSM 匹配前年龄 SMD=0.55，匹配后标准化均值差仍达 0.31，表明各协变量已实现平衡。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_post_matching_pct_bias_24_5_spun_as_good_matching",
            "卡尺匹配后教育年限标准化偏差达 24.5%，匹配效果良好并满足平衡性要求。",
            "psm_causal_overreach_or_imbalance",
        ),
        # --- Rule 3: kano_unpaired_or_mean_misuse (6 cases) ---
        (
            "kano_explicitly_omits_negative_paired_questions",
            "为压缩问卷题量，本研究开展 KANO 模型分析时未设置正反双向配对题，仅保留正向体验评价。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "kano_unidirectional_likert_scale_used_to_classify_attributes",
            "本节采用单向五级李克特量表划分 KANO 需求属性与功能改进优先级。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "kano_classified_solely_by_likert_satisfaction_mean",
            "研究仅凭李克特满意度均值直接划分必备属性、期望属性、魅力属性与无差异属性。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "kano_1_to_5_average_score_mapped_to_moai",
            "在卡诺分析中，依据 1-5 分满意度平均分高低归类 M/O/A/I 四类服务要素。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "kano_arbitrary_mean_cutoff_4_2_and_3_0_mapping",
            "在 KANO 需求诊断中，将满意度均值高于 4.2 分归为魅力型需求，低于 3.0 分划为必备型需求。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "kano_only_collects_positive_items_without_dysfunctional_pair",
            "卡诺模块仅采集正向具备题而省略反向题，按单向重要度均值判定为魅力属性。",
            "kano_unpaired_or_mean_misuse",
        ),
        # --- Rule 4: conjoint_excessive_cards_or_missing_optout (7 cases) ---
        (
            "conjoint_16_cards_per_respondent_boundary_fail",
            "在联合分析实验中，要求每位受访者连续评估 16 张正交轮廓卡并逐一打分。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_24_choice_sets_single_respondent_overload",
            "离散选择实验中单人需一次性完成 24 套选择集比较以估计部分价值效用。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_20_unblocked_cards_handed_to_all_respondents",
            "联合分析共生成 20 张正交实验卡，未做分块全部交由每位受访者连续排序。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_32_full_factorial_cards_evaluated_without_blocking",
            "本研究设计 32 张产品轮廓卡，不分块由受访者一次性全部评估打分。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_missing_optout_extrapolated_to_absolute_market_penetration",
            "离散选择实验每组选择集未设置“均不选择”退出选项，模拟预测最优套餐直接外推全市市场绝对渗透率达 68.4%。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_forced_choice_extrapolated_to_real_purchase_conversion",
            "在联合分析选择集中强制受访者必选其一，据此直接推算真实购买转化率为 53.6%。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "conjoint_no_none_option_claiming_absolute_market_share",
            "本选择实验不含不购买退出基线，测算得出方案甲的市场绝对占有率高达 49.2%。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "fsqca_solution_consistency_071_packaged_as_core_sufficient_path",
            "csQCA 布尔最小化后解的一致性仅为 0.71，仍作为高服务粘性的核心组态路径加以推广。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "fsqca_skip_calibration_directly_boolean_minimization",
            "在定性比较分析阶段跳过校准直接开展组态真值表归约。",
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "psm_caliper_claims_100_percent_eliminating_selection_bias",
            "本研究利用卡尺匹配 100% 消除了选择性偏误与遗漏变量偏误。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "psm_latex_max_smd_025_spun_as_passing_balance_test",
            "倾向得分匹配后 $|\\text{SMD}|_{\\max}=0.25$，全部协变量均通过平衡性检验。",
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "kano_seven_point_likert_mean_mapped_to_kano_categories",
            "研究直接按七级李克特量表均值划分卡诺必备属性、期望属性与魅力属性。",
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "conjoint_18_choice_cards_per_user_fatigue_overload",
            "选择实验中每位消费者需依次作答 18 道选择卡以拟合多项 Logit 效用。",
            "conjoint_excessive_cards_or_missing_optout",
        ),
    ],
)
def test_adversarial_specialty_method_pitfalls_are_blocked_in_prose(
    case_id: str,
    bad_prose: str,
    expected_code: str,
):
    draft = _with_empirical_body(bad_prose)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_prose_hygiene(res)
    assert res["passed"] is False, f"[{case_id}] expected blocker error for {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) == 1, f"[{case_id}] expected {expected_code} in {res['checks']}"
    assert matched[0]["category"] == "statistics"
    assert matched[0]["severity"] == "error"
    assert matched[0]["sectionTitle"] == "实证分析与特种模型检验"


# ===========================================================================
# 4. Structured ResultSnapshot Table Checks (Positive & Negative)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "emp_prose", "snapshot", "expected_code"),
    [
        (
            "snapshot_fsqca_low_consistency_067_flagged",
            "表 4-2 汇报了模糊集组态充分性结果。",
            {
                "id": "r-fsqca-bad-1",
                "title": "表 4-2 高意愿 fsQCA 组态表",
                "method": "fsqca",
                "headers": ["组态路径", "原始一致性", "PRI", "原始覆盖度"],
                "rows": [["组态 C1", 0.67, 0.61, 0.32]],
            },
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "snapshot_fsqca_low_pri_044_flagged",
            "表 4-2 汇报了模糊集组态充分性结果。",
            {
                "id": "r-fsqca-bad-2",
                "title": "表 4-2 高意愿 fsQCA 组态表",
                "method": "fsqca",
                "headers": ["组态路径", "原始一致性", "PRI", "原始覆盖度"],
                "rows": [["组态 C1", 0.84, 0.44, 0.29]],
            },
            "fsqca_uncalibrated_or_low_pri",
        ),
        (
            "snapshot_fsqca_excluded_row_not_flagged",
            "表 4-2 完整列出真值表筛选记录。",
            {
                "id": "r-fsqca-ok",
                "title": "表 4-2 真值表一致性筛选",
                "method": "fsqca",
                "headers": ["组态路径", "原始一致性", "PRI", "是否纳入充分组态"],
                "rows": [
                    ["组态 C1", 0.87, 0.79, "是"],
                    ["候选 C2", 0.64, 0.39, "否"],
                ],
            },
            None,
        ),
        (
            "snapshot_psm_post_smd_029_with_balance_spin_flagged",
            "采用倾向得分匹配控制混杂协变量，表 4-3 显示所有协变量均通过平衡性检验。",
            {
                "id": "r-psm-bad",
                "title": "表 4-3 PSM 协变量平衡性检验",
                "method": "psm",
                "headers": ["协变量", "匹配前 |SMD|", "匹配后 |SMD|"],
                "rows": [["年龄", 0.48, 0.05], ["月均收入", 0.62, 0.29]],
            },
            "psm_causal_overreach_or_imbalance",
        ),
        (
            "snapshot_psm_post_smd_006_balanced_ok",
            "采用倾向得分匹配控制可观测协变量，表 4-3 显示所有协变量均通过平衡性检验。",
            {
                "id": "r-psm-ok",
                "title": "表 4-3 PSM 协变量平衡性检验",
                "method": "psm",
                "headers": ["协变量", "匹配前 |SMD|", "匹配后 |SMD|"],
                "rows": [["年龄", 0.48, 0.05], ["月均收入", 0.51, 0.06]],
            },
            None,
        ),
        (
            "snapshot_kano_unidirectional_likert_mean_table_flagged",
            "表 4-4 给出了各服务功能的属性判定结果。",
            {
                "id": "r-kano-bad",
                "title": "表 4-4 服务功能 KANO 属性表",
                "method": "kano",
                "headers": ["功能项", "满意度均值", "标准差", "KANO属性"],
                "rows": [["紧急呼叫按钮", 4.52, 0.61, "魅力属性"]],
            },
            "kano_unpaired_or_mean_misuse",
        ),
        (
            "snapshot_kano_paired_better_worse_table_ok",
            "表 4-4 给出了基于正反配对矩阵的 KANO 属性与满意敏感度。",
            {
                "id": "r-kano-ok",
                "title": "表 4-4 服务功能 KANO 5×5 判别表",
                "method": "kano",
                "headers": ["功能项", "必备", "期望", "魅力", "Better", "Worse", "KANO属性"],
                "rows": [["紧急呼叫按钮", "48.2%", "22.1%", "15.4%", 0.39, -0.73, "必备属性"]],
            },
            None,
        ),
        (
            "snapshot_conjoint_missing_optout_warning_with_penetration_claim_flagged",
            "基于联合分析效用模拟结果，最优方案预计实现市场绝对渗透率达 63.5%。",
            {
                "id": "r-conjoint-bad",
                "title": "表 4-5 联合分析部分价值效用与 WTP",
                "method": "conjoint",
                "headers": ["属性水平", "效用估计", "边际支付意愿 WTP"],
                "rows": [["上门助浴", 0.68, 24.5]],
                "warnings": ["CONJOINT_MISSING_OPTOUT_BASELINE"],
            },
            "conjoint_excessive_cards_or_missing_optout",
        ),
        (
            "snapshot_conjoint_missing_optout_warning_with_relative_disclaimer_ok",
            "基于联合分析效用模拟结果，因不含退出项不可直接外推为市场绝对渗透率，仅比较备选套餐间相对偏好占比。",
            {
                "id": "r-conjoint-ok",
                "title": "表 4-5 联合分析部分价值效用与 WTP",
                "method": "conjoint",
                "headers": ["属性水平", "效用估计", "边际支付意愿 WTP"],
                "rows": [["上门助浴", 0.68, 24.5]],
                "warnings": ["CONJOINT_MISSING_OPTOUT_BASELINE"],
            },
            None,
        ),
    ],
)
def test_structured_result_snapshots_enforce_grand_finals_method_contracts(
    case_id: str,
    emp_prose: str,
    snapshot: dict[str, Any],
    expected_code: str | None,
):
    draft = _with_empirical_body(emp_prose, results=[snapshot])
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_prose_hygiene(res)
    codes = {c["id"] for c in res["checks"]}
    if expected_code is None:
        assert not (codes & set(EXPECTED_RULE_CODES)), f"[{case_id}] false positive on snapshot: {res['checks']}"
        assert res["passed"] is True
    else:
        assert expected_code in codes, f"[{case_id}] expected {expected_code}, got {res['checks']}"
        assert res["passed"] is False


# ===========================================================================
# 5. Facade Parity, Multi-Pitfall Compounding, Blocks Extraction & HTTP API
# ===========================================================================


@pytest.fixture
def preflight_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard45_pw@127.0.0.1:55432/evix_guard45_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner45@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-45",
        preflight_temp_dir=tmp_path / "preflight-guard-45",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-45-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-45-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-4545-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-4545-4111-8111-111111111111"
    proj_id = "33333333-4545-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner45@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "总决赛冲冠组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "测试项目",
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


def test_writing_agent_facade_and_multi_pitfall_compounding_and_blocks_support():
    # All 4 Grand-Finals pitfalls present across body and structured blocks
    draft = _clean_exemplar_report()
    draft["sections"][2] = {
        "id": "s-emp",
        "title": "第四章 四大特种模型综合分析",
        "body": (
            "首先，fsQCA 组态分析中组态 S1 的原始一致性为 0.66、PRI=0.39，构成高满意度的充分组态。\n"
            "其次，通过倾向得分匹配（PSM）彻底消除了全部内生性，且匹配后收入 SMD=0.28，已通过平衡性检验。\n"
            "表 4-1 综合参数汇总"
        ),
        "blocks": [
            {
                "kind": "paragraph",
                "text": "再次，KANO 模型仅凭李克特满意度均值直接划分必备属性与魅力属性。",
            },
            {
                "kind": "callout",
                "text": "最后，联合分析要求每位受访者连续评估 22 张正交轮廓卡，且未设置“均不选择”退出选项直接外推市场绝对渗透率达 71.0%。",
            },
        ],
    }

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_prose_hygiene(direct_res)

    hit_codes = {c["id"] for c in direct_res["checks"]}
    assert set(EXPECTED_RULE_CODES) <= hit_codes
    assert direct_res["passed"] is False
    assert direct_res["summary"]["errors"] == 4
    assert direct_res["score"] == 100 - 4 * 18


@pytest.mark.parametrize(
    ("rule_code", "injected_prose"),
    [
        (
            "fsqca_uncalibrated_or_low_pri",
            "模糊集定性比较分析（fsQCA）中路径 A1 原始一致性为 0.70、PRI=0.41，构成高意愿核心充分组态。",
        ),
        (
            "psm_causal_overreach_or_imbalance",
            "采用倾向得分匹配（PSM）彻底消除了全部内生性并严格证明了因果效应。",
        ),
        (
            "kano_unpaired_or_mean_misuse",
            "卡诺模型未设置正反双向配对题，直接按单向李克特满意度均值划分魅力属性与必备属性。",
        ),
        (
            "conjoint_excessive_cards_or_missing_optout",
            "联合分析要求每位受访者连续评估 20 张正交轮廓卡，且在无退出项下直接外推市场绝对渗透率达 62.0%。",
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_four_grand_finals_rules_cleanly(
    preflight_http_env: dict[str, Any],
    rule_code: str,
    injected_prose: str,
):
    client: TestClient = preflight_http_env["client"]
    headers = preflight_http_env["headers"]

    # Clean exemplar passes HTTP endpoint with 100/100
    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_exemplar_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_data = clean_resp.json()
    _assert_audit_prose_hygiene(clean_data)
    assert clean_data["passed"] is True
    assert clean_data["score"] == 100

    # Fault-injected payload triggers exact Grand-Finals blocker over HTTP
    bad_resp = client.post(
        "/api/reports/preflight-audit",
        json=_with_empirical_body(injected_prose),
        headers=headers,
    )
    assert bad_resp.status_code == 200, bad_resp.text
    assert not _TRACEBACK_OR_PATH_RE.search(bad_resp.text)
    bad_data = bad_resp.json()
    _assert_audit_prose_hygiene(bad_data)
    assert bad_data["passed"] is False
    assert rule_code in {c["id"] for c in bad_data["checks"]}


@pytest.mark.parametrize(
    ("case_id", "weird_payload"),
    [
        ("none_payload", None),
        ("empty_dict", {}),
        ("corrupt_sections_and_results", {"sections": [None, "bad", {"title": None, "body": None}], "results": [None, "bad", {"headers": None, "rows": None}]}),
    ],
)
def test_malformed_preflight_inputs_never_crash(case_id: str, weird_payload: Any):
    res = rules_mod.run_preflight_audit(weird_payload)
    _assert_audit_prose_hygiene(res)


@pytest.mark.parametrize(
    ("detector_fn", "clean_text", "pitfall_text"),
    [
        (
            rules_mod._detect_fsqca_pitfall,
            "fsQCA 按 0.95、0.501、0.05 校准，组态原始一致性为 0.85、PRI=0.76，构成充分组态。",
            "fsQCA 组态 S1 原始一致性为 0.69、PRI=0.40，构成高意愿充分组态。",
        ),
        (
            rules_mod._detect_psm_pitfall,
            "倾向得分匹配后各协变量 SMD=0.05，通过平衡性检验；横截面匹配无法彻底消除未观测混杂。",
            "倾向得分匹配彻底消除了全部内生性并严格证明了因果关系。",
        ),
        (
            rules_mod._detect_kano_pitfall,
            "基于 Kano 5×5 正反配对矩阵测度满意系数 Better=0.61 与不满意系数 Worse=-0.52。",
            "KANO 分析仅凭五级李克特满意度均值直接划分魅力属性与必备属性。",
        ),
        (
            rules_mod._detect_conjoint_pitfall,
            "联合分析采用正交分块，每位受访者评估 8 张轮廓卡并含“均不选择”退出项。",
            "联合分析要求每位受访者连续评估 24 张正交轮廓卡并逐一打分。",
        ),
    ],
)
def test_exported_grand_finals_detector_helpers_direct_contract(detector_fn, clean_text: str, pitfall_text: str):
    assert detector_fn("无关普通描述统计段落。") is None
    assert detector_fn(clean_text) is None
    hit = detector_fn(pitfall_text)
    assert hit is not None and len(hit) == 2
    msg, excerpt = hit
    assert _CHINESE_RE.search(msg)
    assert len(excerpt) >= 2

