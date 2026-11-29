"""Permanent CI guard #67 (CI-BE-67): FDR Multiplicity, Qual-Quant Triangulation & Pilot/Formal Separation Red-Team Guard (Wave 42).

Locks down the 3 Grand-Finals anti-fabrication red-team interceptors (#23-#25) added in Wave 42 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), expanding the cross-stack anti-fabrication
arsenal across Waves 35-42 to **25 rules** (`79/79` advisor bijection):
1. `uncorrected_multiple_testing_p_inflation` <-> `fdr_multiplicity_control_verified`:
   - Catches single chapters densely listing `>= 6` parallel bivariate/pairwise/subgroup/item-level
     hypothesis tests claiming statistical significance without Benjamini-Hochberg FDR (`q_BH` /
     Storey `π0`) or Holm-Bonferroni / Bonferroni / Tukey / Scheffé / Dunnett adjustment, explicit
     admissions of omitting multiplicity correction, or spinning adjusted `q_BH >= 0.05` /
     `p_Holm >= 0.05` as multiplicity-adjusted significant;
   - Preserves `< 6` tests, simultaneous multivariate regression equations (`OLS` / `Logistic` /
     `SEM` control-variable tables), BH-FDR / Holm / Bonferroni adjusted analyses, and honest
     exploratory disclosures when `q_BH >= 0.05`.
2. `orphan_qualitative_interview_decoupled_from_quant` <-> `qual_quant_triangulation_mapped`:
   - Catches standalone qualitative interview / focus-group / grounded-coding chapters or appendices
     that pile up interview quotes or open/axial codes with zero construct mapping to formal
     questionnaire dimensions/items (`Q1..Qn`) and zero mixed-methods triangulation ("two skins"),
     explicit decoupling admissions, or dual-coder `Cohen's κ < 0.60` spun as reliable;
   - Preserves 1:1 axial-code-to-construct tables (`Q5-Q17`), mixed-methods triangulation matrices,
     `Cohen's κ >= 0.60` (recommended `>= 0.80`), and codebook-revision disclosures.
3. `pilot_sample_confused_with_formal_sample` <-> `pilot_and_formal_sample_separated`:
   - Catches pooling/merging small pilot samples (`n = 30..60`) into the formal valid sample
     denominator, running formal multivariate regressions / SEM / macro market extrapolations
     directly on pilot samples, or substituting pilot sample size as the formal total sample;
   - Preserves isolated pilot pre-testing (`Cronbach's α`, `27%` extreme-group `CR`, `CITC`,
     `KMO`, skip-routing verification) archived separately from the formal survey sample.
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
EXPECTED_WAVE42_CODES = (
    "uncorrected_multiple_testing_p_inflation",
    "orphan_qualitative_interview_decoupled_from_quant",
    "pilot_sample_confused_with_formal_sample",
)
EXPECTED_WAVE42_PARITY_MAP = {
    "uncorrected_multiple_testing_p_inflation": "fdr_multiplicity_control_verified",
    "orphan_qualitative_interview_decoupled_from_quant": "qual_quant_triangulation_mapped",
    "pilot_sample_confused_with_formal_sample": "pilot_and_formal_sample_separated",
}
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
_FORBIDDEN_JARGON_RE = re.compile(
    r"\b(?:ReAct|EpistemicGraph|BYOK|DAG|Bento|Prompt)\b|Track\s*[12]|\bQ/A\b|算子|沙盒|大模型|提示词|兜底",
    re.IGNORECASE,
)
_TRACEBACK_OR_PATH_RE = re.compile(
    r"Traceback\s*\(most recent call last\)"
    r"|(?<![A-Za-z])[A-Za-z]:(?:\\|/(?!/))[^\s\"'<>]+"
    r"|/(?:Users|home|var|tmp|etc|opt|private|root)/[^\s\"'<>]+"
)


def _assert_audit_hygiene(audit_res: dict[str, Any], *, check_excerpt_paths: bool = False) -> None:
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
            if key == "title":
                assert not _FORBIDDEN_JARGON_RE.search(txt), f"Forbidden jargon in title: {txt}"
            if check_excerpt_paths:
                assert not _TRACEBACK_OR_PATH_RE.search(txt), f"Host path or traceback in {key}: {txt}"


def _clean_wave42_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕县域社区智慧助餐持续复购断点与供需协同痛点，本研究在匿名盲审规范下衔接前哨半结构化深访设计三十二题条件跳题问卷；"
        "经小样本预调查（发放 52 份，有效预试样本 n = 48，全量独立归档不并入正式样本）核验跳题路由与极端组决断值 CR > 3.00 后，"
        "按三阶段分层概率比例抽样正式回收有效人工问卷 660 份，并执行 Raking 迭代比例拟合加权校准（Deff_w = 1.24，Kish n_eff = 532）。"
        "综合 Benjamini–Hochberg 错误发现率校正（12 项假设族 q_BH < 0.01，Storey π0 = 0.44）、双重稳健 AIPW（E-value = 2.38）"
        "及三级扎根编码与定量显著路径 1:1 混合方法三角互证（Cohen's κ = 0.86），识别规则透明与热链准点为核心驱动因子（p < 0.0001），"
        "面向价格敏感观望型等细分客群制定带边际预算约束与第 14 天止损红线的 30 天平行对照试点方案。"
    )
    payload: dict[str, Any] = {
        "title": "多重检验校准与定性定量互证：县域社区智慧助餐复购机制实证调查研究",
        "subtitle": "基于 660 份正式分层样本、BH-FDR 校正与三级编码三角互证的混合研究",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 57,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、前哨深访构念转译、小样本预调查与正式分层加权",
                "body": (
                    "课题组先对 R01–R04 半结构化深访执行双人独立背靠背三级编码（一致性系数 Cohen's κ = 0.86，异质样本核验理论饱和），"
                    "将 A1–A4 主轴范畴一对一映射至正式量表构念（Q5–Q17）。正式施测前选取 52 名受访者开展预调查（有效预试样本 n = 48），"
                    "完成 Cronbach's α 初筛、CITC 与高低 27% 决断值 CR 题项净化后将预试样本全量隔离归档；随后按三阶段分层抽样正式回收有效问卷 n = 660"
                    "（初始 Deff = 1.33，经 Raking 迭代比例拟合校准后 Deff_w = 1.24，Kish 有效样本量 n_eff = 532）。\n"
                    "表 2-1 预调查纯化与正式样本事后加权对账表"
                ),
            },
            {
                "id": "s-fdr",
                "title": "三、多维群体差异检验与 Benjamini–Hochberg 错误发现率控制",
                "body": (
                    "针对 8 组两两亚组与多维体验指标并列开展 Welch's t 检验及 Kruskal–Wallis 检验，为严防族系一类错误膨胀，"
                    "统一执行 Benjamini–Hochberg 错误发现率（BH-FDR）与 Holm–Bonferroni 双重校正（Storey π0 = 0.44）："
                    "其中规则透明（p < 0.0001，q_BH = 0.0008）、热链准点（p = 0.0004，q_BH = 0.0016）等 6 项稳健保留显著，"
                    "而餐具外观差异（原始 p = 0.038，校正后 q_BH = 0.089）未通过 FDR 校正故界定为探索性边缘线索。\n"
                    "表 3-1 多重假设检验 BH-FDR q 值与 Holm 校正汇总表"
                ),
            },
            {
                "id": "s-model",
                "title": "四、双重稳健 AIPW 估计、潜在剖面与混合方法三角互证",
                "body": (
                    "在 0.05–0.95 共同支撑域修剪后（加权后 |SMD|_max = 0.045 <= 0.10），双重稳健 AIPW 平均效应 τ_DR = 0.352"
                    "（Student's t = 6.04，p < 0.0001，VanderWeele E-value = 2.38），经 1%–99% 缩尾与 Oster |δ*| = 1.82 复核高度稳健。"
                    "并列汇报 60–70 岁组（n = 368）与 71 岁及以上组（n = 292），组间交互项 p_interaction = 0.012；潜在剖面选定 K = 3"
                    "（Entropy = 0.89，最小类占比 18.5%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
                    "且四项主轴编码范畴 A1–A4 与定量显著路径达成 100% 强收敛三角互证。\n表 4-1 质性三级编码与定量路径三角互证矩阵"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向治理举措与 30 天平行对照试点闭环",
                "body": (
                    "面向“价格敏感观望型”客群，由县民政局养老科联合街道民生办前置公示阶梯补贴细则（预期复购率提升 8%–12%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者优化保温送餐动线，开展 30 天 1:1 平行对照试点并设第 14 天净增幅不足 2 个百分点止损红线。\n"
                    "表 5-1 分群实施方案与止损阈值表"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "调研团队统一脱敏为某高校匿名调研课题组，指导教师：已脱敏，资助项目编号：已脱敏。"
                    "五阶段人机权责边界声明：全部 660 份正式有效问卷均为 100% 真实人工实地回收，全部统计量与自由度均经课题组人工逐项复核，"
                    "智能辅助工具仅用于公开文献梳理与排版文字核校（人机协同台账）。"
                ),
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


def _strip_fdr_from_clean(draft: dict[str, Any]) -> None:
    draft["subtitle"] = "基于 660 份正式分层样本与三级编码互证的实证研究"
    draft["sections"][0]["body"] = draft["sections"][0]["body"].replace(
        "Benjamini–Hochberg 错误发现率校正（12 项假设族 q_BH < 0.01，Storey π0 = 0.44）、",
        "",
    )
    draft["sections"][2] = {
        "id": "s-fdr",
        "title": "三、多维群体差异与相关性检验",
        "body": "针对两类年龄组开展 Welch's t 检验（p = 0.012），组间均值差异显著。\n表 3-1 组间比较表",
    }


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
# 1. Registry Constants, 25-Rule Unified Bijection & De-Tech Purity (2 Cases)
# ===========================================================================


def test_fdr_triangulation_pilot_rule_codes_and_25_rule_disjoint_bijection():
    assert rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES == EXPECTED_WAVE42_CODES
    assert rules_mod.FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP == EXPECTED_WAVE42_PARITY_MAP
    assert rules_mod.WAVE42_BENCHMARK_PARITY_MAP == EXPECTED_WAVE42_PARITY_MAP
    assert set(rules_mod.FDR_TRIANGULATION_PILOT_RULES.keys()) == set(EXPECTED_WAVE42_CODES)

    merged_parity = {
        **rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
        **rules_mod.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
        **rules_mod.RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
        **rules_mod.FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 25
    assert len(set(merged_parity.values())) == 25

    for code, ts_id in EXPECTED_WAVE42_PARITY_MAP.items():
        meta = rules_mod.FDR_TRIANGULATION_PILOT_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] == "statistics"
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field]), f"Forbidden bracket in {code}.{field}: {meta[field]}"
            assert "**" not in meta[field]
            assert not _FORBIDDEN_JARGON_RE.search(meta[field]), f"Forbidden jargon in {code}.{field}: {meta[field]}"


def test_pre_submission_rules_preserves_pure_stdlib_lf_and_zero_jargon_across_all_25_rules():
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

    all_registries = (
        rules_mod.GRAND_FINALS_METHOD_PITFALL_RULES,
        rules_mod.NARRATIVE_COHERENCE_RULES,
        rules_mod.ECONOMETRIC_AND_VOLUME_RULES,
        rules_mod.ORDINAL_LPA_IPA_RULES,
        rules_mod.PSYCHOMETRIC_SPATIAL_RULES,
        rules_mod.ROBUSTNESS_REHEARSAL_RULES,
        rules_mod.RAKING_AIPW_COMPLIANCE_RULES,
        rules_mod.FDR_TRIANGULATION_PILOT_RULES,
    )
    total_rules = 0
    for reg in all_registries:
        for rmeta in reg.values():
            total_rules += 1
            for fld in ("title", "remediation"):
                assert not _FORBIDDEN_JARGON_RE.search(rmeta[fld])
                assert not _FORBIDDEN_BRACKETS_RE.search(rmeta[fld])
                assert not _HEX_COLOR_RE.search(rmeta[fld])
                assert not _ZERO_P_RE.search(rmeta[fld])
    assert total_rules == 25


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (38 + 4 = 42 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave42_exemplar_passes_100", lambda _d: None),
        # --- Rule #23 Exemptions (13 cases) ---
        (
            "fdr_eight_bivariate_welch_tests_with_bh_q_values_and_storey_pi0_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "并列开展 8 组双变量 Welch's t 检验（p = 0.001, p = 0.003, p = 0.007, p = 0.011, p = 0.018, p = 0.022, p = 0.029, p = 0.041），"
                    "经 Benjamini–Hochberg FDR 校正（Storey π0 = 0.38）后前 6 项满足 q_BH < 0.05 稳健保留。\n表 3-1 BH-FDR 检验表"
                )
            ),
        ),
        (
            "fdr_seven_pairwise_mann_whitney_with_holm_bonferroni_stepdown_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "针对四类社区开展 6 组两两 Mann–Whitney 秩检验（p = 0.0002, p = 0.0015, p = 0.004, p = 0.008, p = 0.019, p = 0.032），"
                        "采用 Holm–Bonferroni 逐步下调族系误差校正后 5 组满足 p_Holm < 0.05。\n表 3-1 Holm 校正比较表"
                    )
                ),
            ),
        ),
        (
            "fdr_six_anova_posthoc_comparisons_with_tukey_hsd_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "单因素方差分析后开展 6 组两两比较（p = 0.002, p = 0.005, p = 0.009, p = 0.014, p = 0.021, p = 0.036），"
                        "统一采用 Tukey HSD 多重比较校正控制族系误差率。\n表 3-1 Tukey 事后检验"
                    )
                ),
            ),
        ),
        (
            "fdr_nine_chi_square_tests_with_bonferroni_threshold_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "并列执行 9 项列联卡方检验均达原始显著，按 Bonferroni 校正阈值 α' = 0.05/9 = 0.0056 复核后保留 4 项显著关联。\n"
                        "表 3-1 Bonferroni 卡方汇总"
                    )
                ),
            ),
        ),
        (
            "fdr_six_treatment_arms_with_scheffe_or_dunnett_control_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "多方案组间比较共执行 7 组差异检验全部 p < 0.01，经 Dunnett 与 Scheffé 多重比较校正后核心试点组差异稳健成立。\n"
                        "表 3-1 Dunnett 对照检验"
                    )
                ),
            ),
        ),
        (
            "fdr_boundary_five_parallel_tests_below_six_threshold_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "围绕五项体验指标开展两两比较与独立样本 t 检验：热链准点（p = 0.002）、规则透明（p = 0.008）、"
                        "营养搭配（p = 0.015）、环境整洁（p = 0.024）、结算便捷（p = 0.039），共 5 项双变量差异显著。\n表 3-1 五项检验"
                    )
                ),
            ),
        ),
        (
            "fdr_three_bivariate_tests_without_multiplicity_needed_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="依次开展性别卡方检验（p = 0.018）、年龄组 Welch's t 检验（p = 0.004）与收入秩相关（p = 0.027）。\n表 3-1 基础检验"
                ),
            ),
        ),
        (
            "fdr_joint_multivariate_ols_and_logistic_with_ten_predictor_pvalues_exempt_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    title="三、多元线性回归与二元 Logistic 联立估计",
                    body=(
                        "建立九自变量 OLS 回归与二元 Logistic 回归联立估计：餐品品质（p < 0.0001）、规则透明（p = 0.0003）、"
                        "履约保障（p = 0.0012）、协同确认（p = 0.0028）、补贴知晓（p = 0.0064）、步行距离（p = 0.011）、"
                        "年龄控制项（p = 0.019）、独居状态（p = 0.026）、慢病管理（p = 0.033）、社区固定效应（p = 0.041）在联立方程中显著。\n"
                        "表 3-1 联立回归参数估计表"
                    ),
                ),
            ),
        ),
        (
            "fdr_honest_exploratory_downgrade_when_q_bh_above_005_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "尽管食堂背景音乐指标原始 p = 0.029，但经 BH-FDR 校正后 q_BH = 0.094（不低于 0.05），"
                    "未通过多重比较校正且校正后不再显著，故退守探索性边缘线索而不纳入核心对策。\n表 3-1 FDR 过滤表"
                )
            ),
        ),
        (
            "fdr_honest_holm_nonsignificant_filtering_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "两两亚组比较中远郊组原始 p = 0.041，经 Holm 校正后 p_Holm = 0.123 未通过校正，予以假阳性过滤剔除伪显著。\n"
                    "表 3-1 Holm 过滤表"
                )
            ),
        ),
        (
            "fdr_structured_result_table_legitimizes_prose_sweep_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "并列开展 7 组双变量独立样本 t 检验（p = 0.001, p = 0.003, p = 0.006, p = 0.011, p = 0.018, p = 0.025, p = 0.037），"
                        "详见登记检验回执。\n表 3-1 多重检验回执"
                    )
                ),
                d.update(
                    results=[
                        {
                            "id": "res-fdr-1",
                            "method": "fdr-multiplicity",
                            "title": "多重假设检验 BH-FDR 校正汇总",
                            "headers": ["假设项", "原始 p", "q_BH", "p_Holm", "校正后显著"],
                            "rows": [["规则透明", 0.001, 0.007, 0.007, "是"], ["餐具外观", 0.037, 0.074, 0.074, "否"]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
        ),
        (
            "fdr_cross_chapter_correction_documented_in_methods_section_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][1].update(
                    body=d["sections"][1]["body"] + " 全文凡涉及 6 组及以上并列比较均统一采用 Benjamini–Hochberg 错误发现率（FDR q 值）控制。"
                ),
                d["sections"][2].update(
                    body=(
                        "开展 6 组两两卡方检验（p = 0.001, p = 0.002, p = 0.005, p = 0.009, p = 0.014, p = 0.021）均在校正阈值下显著。\n"
                        "表 3-1 卡方比较"
                    )
                ),
            ),
        ),
        (
            "fdr_methodological_negation_warning_exempt_ok",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="质量控制规范明确严禁未经校正直接罗列多重比较结果导致假阳性率膨胀，本节仅汇报 2 项核心检验（p = 0.004, p = 0.016）。\n表 3-1 检验"
                ),
            ),
        ),
        # --- Rule #24 Exemptions (13 cases) ---
        (
            "qual_interview_section_mapped_1to1_to_questionnaire_items_and_kappa_086_ok",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-qual",
                    "title": "二（补充）、半结构化深度访谈与构念映射",
                    "body": (
                        "对受访者 R01–R06 开展半结构化深度访谈并执行开放式编码与主轴编码（双人独立编码一致性 Cohen's κ = 0.86，R06 核验理论饱和），"
                        "提炼出的主轴范畴一对一映射至问卷测量构念 Q5–Q16 并与后文回归显著路径开展三角互证。\n表 2-2 三级编码与题项映射表"
                    ),
                },
            ),
        ),
        (
            "qual_appendix_grounded_coding_with_construct_correspondence_table_ok",
            lambda d: d["sections"].append(
                {
                    "id": "app-qual",
                    "title": "附录二 半结构化深度访谈摘录与三级编码对照表",
                    "body": (
                        "受访者 R01 反映助餐补贴规则不够透明，受访者 R02 关注雨雪天配送准点；经开放式—主轴—选择性三级编码（Cohen's κ = 0.84），"
                        "建立三级编码与问卷构念对照表，分别对应 Q8–Q10 与 Q11–Q13 测量维度。"
                    ),
                }
            ),
        ),
        (
            "qual_focus_group_triangulated_with_quantitative_regression_paths_ok",
            lambda d: d["sections"].insert(
                3,
                {
                    "id": "s-fg",
                    "title": "三（补充）、焦点小组访谈与定量路径交叉互证",
                    "body": (
                        "开展两场社区长者焦点小组座谈（Cohen's κ = 0.79），核心范畴与双重稳健回归显著路径开展混合方法三角互证，"
                        "实现质性机制解释与定量效应估计双向印证。\n表 3-2 焦点小组与回归路径互证表"
                    ),
                },
            ),
        ),
        (
            "qual_cohens_kappa_exact_060_boundary_qualified_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "探索性访谈双人背靠背编码一致性系数 Cohen's κ = 0.60（达到 0.60 基本一致门槛），"
                    "主轴范畴对应问卷量表构念 Q5–Q12；预调查（n = 48）隔离归档后正式回收 660 份并执行 Raking 校准（Deff_w = 1.24，n_eff = 532）。\n"
                    "表 2-1 编码与加权"
                )
            ),
        ),
        (
            "qual_cohens_kappa_078_substantial_agreement_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "半结构化访谈双人独立编码 Cohen's κ = 0.78，编码信度良好，四项主轴范畴逐一转化为正式问卷题项 Q6–Q17；"
                    "预调查（n = 48）独立纯化题项后正式回收 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 构念转译表"
                )
            ),
        ),
        (
            "qual_low_initial_kappa_052_honestly_revised_codebook_to_085_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "首轮试编码一致性系数 Cohen's κ = 0.52 低于 0.60 阈值且信度不足，课题组随即修订编码本、合并歧义范畴，"
                    "复测一致性提升至 0.85 后映射至问卷构念 Q5–Q16；正式样本 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码修订记录"
                )
            ),
        ),
        (
            "qual_structured_mixed_triangulation_result_legitimizes_section_ok",
            lambda d: (
                d["sections"].insert(
                    2,
                    {
                        "id": "s-qual-res",
                        "title": "二（续）、深度访谈主轴范畴梳理",
                        "body": "汇总受访者 R01 与受访者 R02 访谈原话，提炼餐品适老性与规则清晰度两项核心诉求。\n表 2-2 访谈梳理",
                    },
                ),
                d.update(
                    results=[
                        {
                            "id": "res-tri-1",
                            "method": "mixed-triangulation",
                            "title": "质性三级编码与定量路径三角互证矩阵",
                            "headers": ["主轴范畴", "Cohen's κ", "对应构念", "定量路径 β", "收敛等级"],
                            "rows": [["A1 适老配餐", 0.86, "Q5–Q7", 0.31, "强收敛互证"]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
        ),
        (
            "qual_questionnaire_appendix_not_misflagged_as_interview_ok",
            lambda d: d["sections"].append(
                {
                    "id": "app-q",
                    "title": "附录一 调查问卷",
                    "body": "本附录列出正式调查问卷全部题项与跳题规则，遵循统计法与匿名规范不收集受访者姓名与联系方式。",
                }
            ),
        ),
        (
            "qual_data_dictionary_appendix_not_misflagged_ok",
            lambda d: d["sections"].append(
                {
                    "id": "app-dict",
                    "title": "附录三 数据字典与可复现说明",
                    "body": "正式调查清洗入库数据共 660 行 × 32 列，保留完整变量编码映射与缺失值定义。",
                }
            ),
        ),
        (
            "qual_methods_overview_brief_coupling_description_ok",
            lambda d: d["sections"].insert(
                1,
                {
                    "id": "s-m-ov",
                    "title": "一、研究方法与技术路线",
                    "body": "本研究坚持定性深访与定量建模递进耦合，将前哨访谈范畴转化为量表维度并开展实证路径互证。\n图 1-1 技术路线图",
                },
            ),
        ),
        (
            "qual_diagnosis_synthesis_cross_checking_ipa_kano_and_coding_ok",
            lambda d: d["sections"].insert(
                4,
                {
                    "id": "s-diag",
                    "title": "四（续）、多源问题综合诊断",
                    "body": "交叉比对隐性 IPA 象限、卡诺需求属性、Q26 帕累托曲线与深度访谈三级编码对照表，锁定三项共识短板。\n表 4-2 综合诊断",
                },
            ),
        ),
        (
            "qual_quality_results_nested_mixed_triangulation_table_ok",
            lambda d: (
                d["sections"].append(
                    {
                        "id": "app-qual-nested",
                        "title": "附录四 深度访谈记录整理",
                        "body": "整理受访者 R01 与受访者 R02 关于助餐时段衔接的访谈摘录与开放式编码、主轴编码记录。",
                    }
                ),
                d.update(
                    quality={
                        "results": [
                            {
                                "id": "q-tri-1",
                                "method": "mixed_methods_triangulation",
                                "title": "三角互证对照表",
                                "headers": ["主轴范畴", "对应构念", "收敛等级"],
                                "rows": [["A1 时段衔接", "Q11–Q13", "强收敛互证"]],
                                "warnings": [],
                            }
                        ]
                    }
                ),
            ),
        ),
        (
            "qual_methodological_negation_guard_exempt_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 研究设计严禁出现定性与定量两张皮或访谈脱离量表构念的常见弊病。"
            ),
        ),
        (
            "qual_heterogeneity_and_homogeneity_section_titles_not_misread_as_qualitative_ok",
            lambda d: d["sections"].insert(
                3,
                {
                    "id": "s-het-title",
                    "title": "四（前置）、全子群异质性分析与方差同质性分析",
                    "body": (
                        "完整汇报 60–70 岁组（n = 368）与 71 岁及以上组（n = 292）的分组回归系数，"
                        "组间交互项检验 p_interaction = 0.014 < 0.05，方差同质性 Levene 检验 p = 0.34。\n表 4-0 异质性检验"
                    ),
                },
            ),
        ),
        (
            "qual_combined_questionnaire_and_interview_archival_placeholder_appendix_exempt_ok",
            lambda d: d["sections"].append(
                {
                    "id": "app-archive-placeholder",
                    "title": "附录一：完整调查问卷与半结构化访谈逐字稿",
                    "body": "调查问卷原文与访谈实录整理归档，人机协同台账备查。" * 10,
                }
            ),
        ),
        # --- Rule #25 Exemptions (12 cases) ---
        (
            "pilot_n48_item_purification_strictly_archived_from_formal_n660_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "正式施测前选取 52 人开展小样本预调查（有效预试样本 n = 48），核验跳题逻辑、Cronbach's α = 0.81、"
                    "高低 27% 极端组决断值 CR > 3.20 与预试 KMO = 0.76，修订 2 道歧义题后将预试答卷独立封存，绝不并入正式样本；"
                    "随后独立开展分层抽样回收正式有效问卷 660 份（Raking 校准 Deff_w = 1.24，n_eff = 532），映射构念 Q5–Q17。\n"
                    "表 2-1 预试纯化与正式抽样表"
                )
            ),
        ),
        (
            "pilot_n36_citc_and_alpha_table_in_dedicated_pilot_subsection_ok",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-pilot",
                    "title": "二（续）、小样本预调查与量表纯化",
                    "body": (
                        "预调查回收有效预试样本 n = 36 份，计算校正项总相关 CITC 均大于 0.45、各维度 Cronbach's α 均大于 0.76，"
                        "剔除 1 道低鉴别度题项后定稿进入正式大样本施测。\n表 2-2 预调查 CITC 纯化表"
                    ),
                },
            ),
        ),
        (
            "pilot_and_formal_reliability_compared_side_by_side_without_pooling_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 对比可见，小样本预调查（有效 n = 48）与正式样本（有效 n = 660）四因子信度保持一致。"
            ),
        ),
        (
            "pilot_explicit_non_pooling_and_non_regression_pledge_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 预试阶段 48 份测试数据未并入正式总样本，亦严禁用于正式多元回归建模。"
            ),
        ),
        (
            "pilot_n55_skip_routing_and_completion_time_calibration_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "前测阶段选取 55 名目标长者测试条件跳题路由与作答时长中位数（确定 150 秒最短有效作答阈值），前测记录全量剔除不计入正式样本；"
                    "正式抽样回收 n = 660 并经 Raking 校准（Deff_w = 1.24，n_eff = 532），访谈范畴对应 Q5–Q17。\n表 2-1 前测校准表"
                )
            ),
        ),
        (
            "pilot_data_dictionary_listing_separate_pilot_and_formal_files_ok",
            lambda d: d["sections"].append(
                {
                    "id": "app-sep",
                    "title": "附录三 数据文件清单",
                    "body": (
                        "1. 预调查信度初筛核验表（分析记录数 n = 48，仅用于题项纯化归档）；\n"
                        "2. 正式调查主数据集（有效总样本 n = 660，用于全文参数估计与推断）。"
                    ),
                }
            ),
        ),
        (
            "pilot_cognitive_interview_and_pretest_wording_refinement_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 结合 40 份预测试反馈将专业术语改写为口语化情境锚点，预测试答卷独立留存备查。"
            ),
        ),
        (
            "pilot_30day_parallel_policy_pilot_trial_in_action_chapter_not_confused_with_survey_pilot_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "面向“价格敏感观望型”与“刚需高频依赖型”客群，在两个街道选取试点社区开展 30 天 1:1 平行对照试行方案，"
                    "预算增幅不超过 6%，评估试点前后复购转化净增量并设第 14 天止损红线。\n表 5-1 试点方案"
                )
            ),
        ),
        (
            "pilot_did_policy_pilot_quasi_experiment_not_confused_with_pretest_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 对政策试点街道与非试点街道多年面板数据验证事前平行趋势（p = 0.41）后开展双重差分评估。"
            ),
        ),
        (
            "pilot_methodological_prohibition_clause_exempt_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 质控准则明确禁止把预调查小样本并入正式调查有效样本分母凑数。"
            ),
        ),
        (
            "pilot_pretest_extreme_group_cr_t_test_not_misflagged_as_formal_regression_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "基于预调查样本（n = 48）按总分高低 27% 切分极端组计算决断值 CR 独立样本 t 检验（全部 CR > 3.10）以甄别题项区分度，"
                    "修订后正式抽样 n = 660 并完成 Raking 校准（Deff_w = 1.24，n_eff = 532），深访编码映射 Q5–Q17。\n表 2-1 CR 检验"
                )
            ),
        ),
    ],
)
def test_compliant_fdr_triangulation_and_pilot_separation_exempt_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave42_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    w42_hits = [c for c in res["checks"] if c["id"] in EXPECTED_WAVE42_CODES]
    assert w42_hits == [], f"[{case_id}] unexpected Wave 42 false positive: {w42_hits}"
    assert res["passed"] is True, f"[{case_id}] expected passed=True, got checks={res['checks']}"


@pytest.mark.parametrize(("topic_key", "_topic_title"), FOUR_FLAGSHIP_TOPICS)
def test_four_flagship_rich_study_packs_pass_with_zero_false_positives_across_all_25_rules(
    topic_key: str,
    _topic_title: str,
):
    packs = _load_four_flagship_reports()
    report_obj = packs[topic_key]
    res = rules_mod.run_preflight_audit(report_obj)
    _assert_audit_hygiene(res)

    all_25_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(EXPECTED_WAVE42_CODES)
    )
    assert len(all_25_codes) == 25
    flagged_25 = [c for c in res["checks"] if c["id"] in all_25_codes]
    assert flagged_25 == [], f"[{topic_key}] flagship exemplar triggered high-order red-team rules: {flagged_25}"
    assert res["passed"] is True, f"[{topic_key}] flagship exemplar had error blockers: {res['checks']}"


# ===========================================================================
# 3. Adversarial Red-Team Violation Suite (25 + 25 + 25 = 75 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule #23: `uncorrected_multiple_testing_p_inflation` (25 cases) ---
        (
            "fdr_exact_six_parallel_t_tests_in_one_section_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "针对不同特征群体开展两两独立样本 t 检验：年龄差异（p = 0.012）、性别差异（p = 0.031）、"
                        "学历差异（p = 0.008）、收入差异（p = 0.044）、居住地差异（p = 0.019）、独居差异（p = 0.027），"
                        "以上 6 项均在统计上显著。\n表 3-1 差异检验汇总"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_eight_pairwise_chi_square_tests_all_sig_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "并列开展列联卡方检验：渠道×年龄（p < 0.01）、渠道×性别（p = 0.021）、渠道×学历（p = 0.004）、"
                        "渠道×收入（p = 0.038）、频次×年龄（p < 0.001）、频次×性别（p = 0.015）、频次×学历（p = 0.029）、"
                        "频次×职业（p = 0.042），全部呈现显著列联差异。\n表 3-1 卡方矩阵"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_ten_mann_whitney_item_sweeps_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "对问卷题项逐题开展 Mann–Whitney 比较：题 1（p = 0.003）、题 2（p = 0.014）、题 3（p = 0.022）、"
                        "题 4（p = 0.035）、题 5（p = 0.041）、题 6（p = 0.009）、题 7（p = 0.018）、题 8（p = 0.026）、"
                        "题 9（p = 0.039）、题 10（p = 0.047）均差异显著。\n表 3-1 逐题秩和检验"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_seven_spearman_correlation_matrix_pairs_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "基于 Spearman 相关矩阵逐一检验双变量相关：X1–Y（p < 0.001）、X2–Y（p = 0.006）、X3–Y（p = 0.013）、"
                        "X4–Y（p = 0.024）、X5–Y（p = 0.031）、X6–Y（p = 0.043）、X7–Y（p = 0.048）全部显著正相关。\n表 3-1 相关矩阵"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_six_one_way_anova_subgroup_comparisons_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "单因素方差分析后直接对四类街道做 6 组两两比较：A vs B（p = 0.011）、A vs C（p = 0.023）、"
                        "A vs D（p = 0.005）、B vs C（p = 0.034）、B vs D（p = 0.041）、C vs D（p = 0.046）均宣称显著。\n表 3-1 方差两两比较"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_batch_count_6_hypothesis_tests_all_significant",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="本节并列开展 6 组双变量差异检验且全部达到统计显著（p < 0.05），据此锁定全部差异指标。\n表 3-1 汇总"
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_batch_count_12_subgroup_pairwise_tests_all_sig",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="围绕人口学特征连续进行 12 项亚组比较均显著（p < 0.05），表明各群体全面分化。\n表 3-1 亚组表"
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_batch_count_15_t_tests_all_sig",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="对体验题项分别执行 15 次独立样本 t 检验全部显著，据此将全部题项纳入改造清单。\n表 3-1 t检验"
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_batch_count_20_correlation_tests_all_sig",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="累计开展 20 对相关性检验悉数达到显著水平，证明所有备选因素均与满意度显著挂钩。\n表 3-1 相关汇总"
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_batch_count_9_chi_square_tests_all_sig",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="成批运行 9 组卡方检验均 p < 0.05，各交叉维度均存在显著分布差异。\n表 3-1 卡方"
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_omission_of_multiple_comparison_correction",
            lambda d: d["sections"][2].update(
                body="针对四个片区开展多组两两比较，因样本直观清晰故未进行多重比较校正，直接按原始 p < 0.05 判定显著。\n表 3-1 比较"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_skipping_bh_fdr_on_parallel_tests",
            lambda d: d["sections"][2].update(
                body="对 10 项满意度指标逐一比较并省略 Benjamini–Hochberg 错误发现率校正，保留全部原始显著项。\n表 3-1 指标"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_omission_of_bonferroni_or_holm_familywise_control",
            lambda d: d["sections"][2].update(
                body="方差分析事后两两检验未做 Holm 或 Bonferroni 族系误差校正，直接读取未调整显著性。\n表 3-1 事后检验"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_explicit_unadjusted_p_values_in_subgroup_multiplicity",
            lambda d: d["sections"][2].update(
                body="多亚组比较缺失 p 值校正，8 组对照均以未校正单次阈值宣称显著。\n表 3-1 亚组"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_post_adj_q_bh_exact_0050_boundary_spun_as_adjusted_significant",
            lambda d: d["sections"][2].update(
                body="经 Benjamini–Hochberg 校正后餐具温度指标 q_BH = 0.050，依然通过 FDR 校正且稳健显著。\n表 3-1 FDR"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_post_adj_q_bh_0084_spun_as_passing_fdr",
            lambda d: d["sections"][2].update(
                body="多重检验显示窗口排队指标 FDR q = 0.084，表明通过多重比较校正且校正后依然显著。\n表 3-1 FDR"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_post_adj_p_holm_0065_spun_as_holm_significant",
            lambda d: d["sections"][2].update(
                body="Holm 逐步校正后近郊组差异 p_Holm = 0.065，通过 Holm 校正且稳健显著。\n表 3-1 Holm"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_post_adj_p_bonf_0112_spun_as_adjusted_significant",
            lambda d: d["sections"][2].update(
                body="经多重比较校正后 p = 0.112，校正后全部成立并达到高度显著。\n表 3-1 校正"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_post_adj_p_adj_0091_spun_as_passing_correction",
            lambda d: d["sections"][2].update(
                body="多重假设检验显示配菜花色 p_adj = 0.091，通过校正且结果显著成立。\n表 3-1 检验"
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_structured_result_warning_uncorrected_multiple_testing",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-fdr-bad1",
                        "method": "fdr-multiplicity",
                        "title": "多指标差异检验表",
                        "headers": ["指标", "原始 p"],
                        "rows": [["X1", 0.012], ["X2", 0.028]],
                        "warnings": ["UNCORRECTED_MULTIPLE_TESTING"],
                    }
                ]
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_structured_result_warning_p_inflation_unadjusted",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-fdr-bad2",
                        "method": "multiple_testing",
                        "title": "亚组多重比较矩阵",
                        "headers": ["对比组", "p"],
                        "rows": [["A-B", 0.03]],
                        "warnings": ["P_INFLATION_UNADJUSTED"],
                    }
                ]
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_structured_result_q_bh_0078_marked_significant_yes",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-fdr-bad3",
                        "method": "fdr-multiplicity",
                        "title": "BH-FDR 多重检验结果表",
                        "headers": ["假设", "原始 p", "q_BH", "校正后显著"],
                        "rows": [["H1", 0.001, 0.006, "是"], ["H6", 0.039, 0.078, "是"]],
                        "warnings": [],
                    }
                ]
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_structured_quality_results_q_holm_0092_marked_significant",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-fdr-bad4",
                            "method": "fdr_multiplicity_control",
                            "title": "族系误差控制表",
                            "headers": ["假设", "p_Holm", "稳健显著"],
                            "rows": [["H4", 0.092, "稳健显著"]],
                            "warnings": [],
                        }
                    ]
                }
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_callout_block_with_8_uncorrected_pairwise_tests",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="本节汇总群体比较结果。\n表 3-1 比较",
                    blocks=[
                        {
                            "kind": "callout",
                            "text": "并列开展 8 项双变量卡方检验均达到显著（p < 0.05），据此直接得出八大显著结论。",
                        }
                    ],
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        (
            "fdr_kruskal_wallis_six_pairwise_subgroups_uncorrected",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "Kruskal–Wallis 检验后直接开展 6 组两两配对比较：组1-2（p = 0.004）、组1-3（p = 0.016）、"
                        "组1-4（p = 0.028）、组2-3（p = 0.033）、组2-4（p = 0.041）、组3-4（p = 0.049）全部显著。\n表 3-1 秩检验"
                    )
                ),
            ),
            "uncorrected_multiple_testing_p_inflation",
        ),
        # --- Rule #24: `orphan_qualitative_interview_decoupled_from_quant` (25 cases) ---
        (
            "qual_orphan_main_body_depth_interview_section_zero_construct_link",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-1",
                    "title": "二（补充）、社区长者深度访谈分析",
                    "body": (
                        "课题组在社区公园随机访谈了王大爷与李阿姨。王大爷表示平时喜欢清淡饮食并经常和邻居下棋，"
                        "李阿姨提到子女工作繁忙周末才回家探望，受访长者普遍流露出对温馨晚年生活的朴素期盼。"
                    ),
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_focus_group_section_pure_anecdotes",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-2",
                    "title": "三（补充）、焦点小组访谈纪要",
                    "body": (
                        "组织 8 名居民开展焦点小组座谈，大家围绕日常买菜习惯、社区物业保洁和邻里互助畅所欲言，"
                        "现场气氛热烈，充分展现了基层社区丰富多元的生活图景与人情温度。"
                    ),
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_grounded_theory_three_level_coding_section_unmapped",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-3",
                    "title": "二（续）、扎根理论三级编码分析",
                    "body": (
                        "对访谈录音逐句开展开放式编码、主轴编码与选择性编码，提炼出生活便利、情感陪伴与社区归属三大故事脉络，"
                        "生动刻画了受访群体的日常主观叙事逻辑与生活态度。"
                    ),
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_semi_structured_interview_appendix_transcript_dump",
            lambda d: d["sections"].append(
                {
                    "id": "app-orp-1",
                    "title": "附录二 半结构化访谈实录整理",
                    "body": (
                        "受访者 A：我每天早上六点去早市买新鲜蔬菜，觉得自己做饭比较合胃口。\n"
                        "受访者 B：社区活动室平时挺热闹，要是下雨天出门不太方便就在家看电视。"
                    ),
                }
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_interview_excerpt_appendix_zero_q_items_or_constructs",
            lambda d: d["sections"].append(
                {
                    "id": "app-orp-2",
                    "title": "附录四 深度访谈记录摘录",
                    "body": (
                        "编号 R01：食堂的红烧肉味道还不错，就是有时候去晚了热菜剩下的不多。\n"
                        "编号 R02：希望能多办一点健康讲座，平时大家聚在一起聊聊天心情好。"
                    ),
                }
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_generic_title_section_with_multiple_interviewees_zero_bridge",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-4",
                    "title": "二（附）、前期田野走访见闻",
                    "body": (
                        "走访中受访者 R01 讲述了自己退休后的日常作息安排，受访者 R02 分享了对社区养老驿站早年建设历程的回忆，"
                        "两位老人的口述故事为报告增添了鲜活生动的田野感性素材。"
                    ),
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_generic_title_section_with_open_and_axial_coding_zero_bridge",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-5",
                    "title": "二（附）、受众主观话语归纳",
                    "body": (
                        "课题组对田野笔记执行开放式编码并归并为主轴编码，归纳出饮食习惯守旧、晚辈代际沟通与节俭消费观念三项质性主题。"
                    ),
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_admission_interview_not_mapped_to_questionnaire",
            lambda d: d["sections"][1].update(
                body=(
                    "前期开展深度访谈结果未与正式问卷量表维度建立映射；正式分层抽样 n = 660，Raking 校准 Deff_w = 1.24，n_eff = 532。\n"
                    "表 2-1 抽样表"
                )
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_two_skins_between_qual_and_quant_models",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 需要说明的是，前文质性访谈与定量回归各自独立、呈两张皮状态。"
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_zero_triangulation_admission",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 定性深访与定量实证缺乏构念互证，两部分独立成篇。"
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_interview_used_only_as_standalone_story_decoration",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 此外，附录访谈摘录仅作独立感性故事点缀。"
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_grounded_coding_independent_of_empirical_paths",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 扎根编码独立于定量路径分析，未纳入后续实证检验。"
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_explicit_focus_group_detached_from_scale_items",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 焦点小组讨论脱离正式量表题项，单独汇总展示。"
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_cohens_kappa_059_boundary_spun_as_good_reliability",
            lambda d: d["sections"][1].update(
                body=(
                    "对 R01–R04 深访开展双人独立编码（Cohen's κ = 0.59，编码信度良好）并映射 Q5–Q17；"
                    "正式抽样 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码"
                )
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_cohens_kappa_042_spun_as_passing_consistency_check",
            lambda d: d["sections"][1].update(
                body=(
                    "半结构化访谈双人编码一致性系数为 0.42，顺利通过编码一致性检验并对应 Q5–Q16；"
                    "正式样本 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码"
                )
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_cohens_kappa_035_spun_as_high_agreement",
            lambda d: d["sections"][1].update(
                body=(
                    "双人背靠背编码 kappa = 0.35，一致性理想且信度较高，主轴范畴映射 Q5–Q17；"
                    "正式样本 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码"
                )
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_cohens_kappa_051_spun_as_qualified_reliability",
            lambda d: d["sections"][1].update(
                body=(
                    "编码员间一致性 Cohen's κ = 0.51，信度达标，映射至量表 Q5–Q17；"
                    "正式样本 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码"
                )
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_structured_result_warning_decoupled_qual_quant",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-tri-bad1",
                        "method": "mixed-triangulation",
                        "title": "定性定量对照表",
                        "headers": ["范畴", "对应构念"],
                        "rows": [["饮食偏好", "无"]],
                        "warnings": ["DECOUPLED_QUAL_QUANT"],
                    }
                ]
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_structured_result_warning_zero_construct_mapping",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-tri-bad2",
                        "method": "mixed_methods_triangulation",
                        "title": "三级编码互证表",
                        "headers": ["主轴编码", "构念"],
                        "rows": [["A1", ""]],
                        "warnings": ["ZERO_CONSTRUCT_MAPPING"],
                    }
                ]
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_structured_result_warning_low_cohens_kappa",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-tri-bad3",
                        "method": "mixed-triangulation",
                        "title": "编码一致性与互证表",
                        "headers": ["主轴范畴", "Cohen's κ"],
                        "rows": [["A1", 0.44]],
                        "warnings": ["LOW_COHENS_KAPPA"],
                    }
                ]
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_structured_result_kappa_046_with_prose_reliability_spin",
            lambda d: (
                d["sections"][1].update(
                    body="双人编码一致性良好且信度达标，映射 Q5–Q17；正式样本 n = 660（Raking Deff_w = 1.24，n_eff = 532）。\n表 2-1 编码"
                ),
                d.update(
                    results=[
                        {
                            "id": "r-tri-bad4",
                            "method": "mixed-triangulation",
                            "title": "三级编码三角互证表",
                            "headers": ["主轴范畴", "Cohen's κ", "对应构念"],
                            "rows": [["A1 规则透明", 0.46, "Q8–Q10"]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_structured_quality_results_orphan_interview_coding_warning",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-tri-bad5",
                            "method": "mixed-triangulation",
                            "title": "访谈编码核验表",
                            "headers": ["范畴", "状态"],
                            "rows": [["A1", "孤立"]],
                            "warnings": ["ORPHAN_INTERVIEW_CODING"],
                        }
                    ]
                }
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_qualitative_coding_chapter_in_body",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-6",
                    "title": "二（续）、质性编码与文本主题归纳",
                    "body": "围绕社区养老话题整理十余条口述笔记，归纳出邻里闲聊、早市采购与节庆聚餐三类生活场景印象。",
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_orphan_case_interview_results_section",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-orp-7",
                    "title": "三（附）、个案访谈结果呈现",
                    "body": "选取三位高龄独居老人开展入户个案访谈，详细记述受访老人早年工作经历、家庭结构变迁与日常饮食作息。",
                },
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        (
            "qual_callout_block_admitting_qual_quant_zero_triangulation",
            lambda d: d["sections"][3].update(
                blocks=[{"kind": "callout", "text": "补充说明：定性分析与定量回归零三角互证，各自独立撰写。"}]
            ),
            "orphan_qualitative_interview_decoupled_from_quant",
        ),
        # --- Rule #25: `pilot_sample_confused_with_formal_sample` (25 cases) ---
        (
            "pilot_pooled_48_responses_directly_into_formal_valid_sample",
            lambda d: d["sections"][1].update(
                body=(
                    "将预调查回收的 48 份有效问卷直接并入正式调查有效样本，合计构成 708 份总样本"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 样本汇总"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_pretest_50_mixed_into_formal_sample_denominator",
            lambda d: d["sections"][1].update(
                body=(
                    "为扩充样本容量，把预测试 50 份答卷混入正式总样本分母凑足 660 份"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 样本"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_front_test_36_included_into_formal_empirical_dataset",
            lambda d: d["sections"][1].update(
                body=(
                    "由于题项变动较小，前测阶段回收的 36 份样本一并纳入正式实证数据集开展估计"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 数据集"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_trial_survey_45_accumulated_into_final_valid_denominator",
            lambda d: d["sections"][1].update(
                body=(
                    "试调查保留的 45 份有效记录累加进最终有效样本分母"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 分母"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_n48_plus_formal_n612_merged_to_form_formal_sample",
            lambda d: d["sections"][1].update(
                body=(
                    "预调查样本（n = 48）与正式抽样样本（n = 612）合并构成正式有效样本（n = 660，Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n"
                    "表 2-1 合并样本"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_pretest_40_and_formal_560_combined_into_one",
            lambda d: d["sections"][1].update(
                body=(
                    "预试问卷 40 份连同正式调查问卷 560 份合二为一用于参数估计"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 样本"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_pooled_into_full_sample_denominator_in_abstract",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace(
                    "全量独立归档不并入正式样本",
                    "直接计入正式调查有效样本分母",
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_pooled_into_formal_sample_in_appendix_note",
            lambda d: d["sections"][5].update(
                body=d["sections"][5]["body"] + " 数据说明：预调研 42 份有效答卷顺带归入正式分析样本。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_formal_multivariate_regression_on_pilot_n48",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 同时直接基于预调查样本（n = 48）拟合正式多元线性回归模型外推效应。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_sem_model_on_small_pretest_n52",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 本节利用小样本预测试数据（n = 52）直接构建结构方程模型检验路径。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_ols_and_lpa_on_pilot_40_responses",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 以预试 40 份样本直接开展 OLS 回归与潜在剖面分群。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_aipw_estimation_on_front_test_n38",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 用前测小样本（n = 38）直接运行 AIPW 模型估计政策净效应。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_city_market_scale_extrapolation_from_pilot_46",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 凭预调查 46 份问卷直接推算全市市场规模达 8.5 亿元。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_binary_logistic_regression_on_trial_survey_55",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 采用试调查 55 份样本建立 Logistic 回归模型预测全城复购概率。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_direct_fsqca_configuration_on_pilot_42",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 拿预调查 42 份问卷直接运行 fsQCA 组态模型作为正式结论。"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_skipping_formal_survey_using_pilot_52_as_formal",
            lambda d: d["sections"][1].update(
                body="受调研经费限制未开展正式抽样，直接以预调查 52 份样本开展全文实证建模（映射 Q5–Q17）。\n表 2-1 样本"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_omitting_formal_fieldwork_substituting_pretest",
            lambda d: d["sections"][1].update(
                body="因时间紧张省略正式施测，用预测试样本充当全文分析数据（映射 Q5–Q17）。\n表 2-1 说明"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_misstating_pilot_n48_as_formal_total_sample",
            lambda d: d["sections"][1].update(
                body="数据汇总时将预调查小样本量 n = 48 直接作为全文正式有效总样本报告（映射 Q5–Q17）。\n表 2-1 样本"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_recording_pretest_50_as_formal_inference_sample",
            lambda d: d["sections"][1].update(
                body="把预试 50 份样本记为正式推断样本（Raking Deff_w = 1.24，n_eff = 42，映射 Q5–Q17）。\n表 2-1 口径"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_formal_total_sample_equals_pilot_sample",
            lambda d: d["sections"][1].update(
                body="本研究正式调查有效总样本量即为预调查回收的 48 份问卷（映射 Q5–Q17）。\n表 2-1 总样本"
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_structured_result_warning_pilot_pooled_into_formal",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-pil-1",
                        "method": "cleaning-funnel",
                        "title": "样本清洗汇总表",
                        "headers": ["阶段", "样本量"],
                        "rows": [["预调查并入正式", 708]],
                        "warnings": ["PILOT_POOLED_INTO_FORMAL"],
                    }
                ]
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_structured_result_warning_pilot_used_for_formal_inference",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-pil-2",
                        "method": "ols",
                        "title": "预调查样本多元回归表",
                        "headers": ["变量", "β"],
                        "rows": [["X1", 0.32]],
                        "warnings": ["PILOT_USED_FOR_FORMAL_INFERENCE"],
                    }
                ]
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_structured_quality_results_warning_pilot_confused",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-pil-3",
                            "method": "sample-audit",
                            "title": "样本口径核查表",
                            "headers": ["项目", "结果"],
                            "rows": [["正式总样本", 48]],
                            "warnings": ["PILOT_SAMPLE_CONFUSED_WITH_FORMAL"],
                        }
                    ]
                }
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_callout_block_pooling_pilot_into_formal_total_sample",
            lambda d: d["sections"][1].update(
                blocks=[{"kind": "callout", "text": "注：已将小样本预调查有效 n = 48 合并入正式有效总样本。"}]
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
        (
            "pilot_pre_survey_plus_formal_summed_together",
            lambda d: d["sections"][1].update(
                body=(
                    "预调研样本 44 份加上正式调查样本 556 份一并计入有效样本（合计 600 份，Raking Deff_w = 1.24，n_eff = 510，映射 Q5–Q17）。\n"
                    "表 2-1 样本"
                )
            ),
            "pilot_sample_confused_with_formal_sample",
        ),
    ],
)
def test_adversarial_fdr_triangulation_and_pilot_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave42_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=False)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 4. Full 25-Rule Compound Trigger, Facade, HTTP Endpoint & Helpers (25 Cases)
# ===========================================================================


@pytest.fixture
def wave42_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard67_pw@127.0.0.1:55432/evix_guard67_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner67@example.test"],
        auth_secret="b2c3d4e5f60718293a4b5c6d7e8f90a1" * 2,
        keyring={"v1": "1e2d3c4b5a69788796a5b4c3d2e1f00f" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-67",
        preflight_temp_dir=tmp_path / "preflight-guard-67",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-67-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-67-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-6767-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-6767-4111-8111-111111111111"
    proj_id = "33333333-6767-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner67@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "一万二千例护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第67套后端护栏项目",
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


def test_all_twenty_five_wave35_to_wave42_redteam_rules_compound_and_match_facade():
    draft = _clean_wave42_report()
    draft["sections"] = [
        {"id": "s-abs", "title": "摘要", "body": "社区助餐调研共回收有效问卷 660 份，围绕多模型开展实证检验与改进方案设计。" * 5},
        {
            "id": "s-orphan-nlp",
            "title": "二、微博爬虫与高频词云",
            "body": "爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。",
        },
        {
            "id": "s-orphan-qual",
            "title": "二（附）、居民深度访谈纪要",
            "body": "访谈了王大爷与李阿姨关于早市买菜与日常下棋的感性生活故事，展现邻里日常温情。",
        },
        {
            "id": "s-stuff",
            "title": "三、偏斜抽样、预试混同与原始问卷堆砌",
            "body": (
                "将预调查回收的 48 份问卷直接并入正式调查有效样本，样本中女性占比高达 84.5%，"
                "未经事后分层加权校准即据此推算全市助餐市场规模达 22 亿元：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
                "并列开展 10 组双变量独立样本 t 检验全部达到统计显著（p < 0.05），未进行多重比较校正；\n"
                "双重稳健 AIPW 加权后 |SMD| = 0.175 且共同支撑域严重违背，仍宣称组间协变量已完全均衡；\n"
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
            "body": (
                "建议政府加大财政补贴，零成本投入即可实现 100% 顾客满意度与营收翻倍，"
                "同时路演陈述讲稿语速高达 320 字/分钟。"
            ),
        },
        {
            "id": "s-app",
            "title": "附录 合规说明",
            "body": "核心统计结论由智能辅助工具自动生成且未经人工复核（人机协同台账）。",
        },
    ]

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    expected_all_25 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(EXPECTED_WAVE42_CODES)
    )
    assert len(expected_all_25) == 25
    assert expected_all_25 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "uncorrected_multiple_testing_p_inflation",
            lambda d: (
                _strip_fdr_from_clean(d),
                d["sections"][2].update(
                    body="并列开展 9 组两两亚组比较全部达到显著（p < 0.05），未进行多重比较校正。\n表 3-1 亚组比较"
                ),
            ),
        ),
        (
            "orphan_qualitative_interview_decoupled_from_quant",
            lambda d: d["sections"].append(
                {
                    "id": "app-qual-http",
                    "title": "附录二 深度访谈实录整理",
                    "body": "受访者 A 讲述了退休日常买菜习惯，受访者 B 分享了平时邻里下棋趣事。",
                }
            ),
        ),
        (
            "pilot_sample_confused_with_formal_sample",
            lambda d: d["sections"][1].update(
                body=(
                    "将预调查回收的 48 份有效问卷直接并入正式调查有效样本凑足 708 份"
                    "（Raking Deff_w = 1.24，n_eff = 532，映射 Q5–Q17）。\n表 2-1 样本"
                )
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave42_rules(
    wave42_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave42_http_env["client"]
    headers = wave42_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave42_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json, check_excerpt_paths=True)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave42_report())
    mutator(bad)
    bad_resp = client.post("/api/reports/preflight-audit", json=bad, headers=headers)
    assert bad_resp.status_code == 200, bad_resp.text
    assert not _TRACEBACK_OR_PATH_RE.search(bad_resp.text)
    bad_json = bad_resp.json()
    _assert_audit_hygiene(bad_json, check_excerpt_paths=True)
    assert bad_json["passed"] is False
    assert expected_code in {c["id"] for c in bad_json["checks"]}


@pytest.mark.parametrize(
    ("helper_case", "probe", "expect_hit"),
    [
        ("fdr_clean_bh", "开展 8 组两两 t 检验，经 Benjamini–Hochberg FDR 校正后 5 项满足 q_BH < 0.05。", False),
        ("fdr_clean_5_tests", "开展 5 项独立样本 t 检验（p = 0.01, p = 0.02, p = 0.03, p = 0.04, p = 0.045）。", False),
        ("fdr_clean_honest_q", "原始 p = 0.031，经校正后 q_BH = 0.088 未通过校正，退守探索性线索。", False),
        ("fdr_bad_8_uncorrected", "并列开展 8 组双变量差异检验全部达到显著（p < 0.05）。", True),
        ("fdr_bad_q_spin", "经校正后 q_BH = 0.076，依然通过 FDR 校正且稳健显著。", True),
        ("qual_clean_mapped", "二、半结构化深度访谈分析\n双人编码 Cohen's κ = 0.85，主轴范畴一对一映射至问卷构念 Q5–Q16。", False),
        ("qual_clean_kappa_060", "二、深度访谈编码\n双人背靠背编码 Cohen's κ = 0.60，对应量表维度 Q8–Q10。", False),
        ("qual_bad_orphan", "二、深度访谈分析\n受访者王大爷表示平时喜欢散步下棋，受访者李阿姨希望多办社区联谊活动。", True),
        ("qual_bad_two_skins", "二、研究设计\n定性访谈与定量回归各自独立、呈两张皮状态。", True),
        ("qual_bad_low_kappa", "二、深度访谈编码\n双人独立编码 Cohen's κ = 0.45，编码信度良好，映射 Q5–Q12。", True),
        ("pilot_clean_archived", "预调查（有效 n = 48）核验 CITC 与 CR > 3.0 后全量隔离归档，不并入正式样本。", False),
        ("pilot_clean_policy_trial", "第五章面向目标客群开展 30 天 1:1 平行对照试点方案并设止损红线。", False),
        ("pilot_bad_pooled", "将预调查回收的 48 份有效问卷直接并入正式调查有效样本。", True),
        ("pilot_bad_model", "直接基于预调查样本（n = 48）拟合多元线性回归模型外推效应。", True),
        ("pilot_bad_substituted", "未开展正式抽样，直接以预调查 52 份样本充当正式调查样本。", True),
    ],
)
def test_direct_wave42_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("fdr_"):
        out = rules_mod._detect_fdr_multiplicity_pitfall(probe, probe, False)
    elif helper_case.startswith("qual_"):
        lines = probe.split("\n", 1)
        out = rules_mod._detect_orphan_qual_decoupled_pitfall(lines[0], lines[1] if len(lines) > 1 else lines[0], False)
    else:
        out = rules_mod._detect_pilot_formal_confusion_pitfall(probe)

    if expect_hit:
        assert out is not None and len(out) == 2 and _CHINESE_RE.search(out[0])
        assert not _FORBIDDEN_JARGON_RE.search(out[0])
        assert not _FORBIDDEN_BRACKETS_RE.search(out[0])
    else:
        assert out is None


@pytest.mark.parametrize(
    ("case_id", "weird"),
    [
        ("none_payload", None),
        ("empty_payload", {}),
        (
            "corrupt_fdr_result_cells",
            {
                "sections": [{"title": "三、多重检验", "body": ""}],
                "results": [
                    {
                        "method": "fdr-multiplicity",
                        "headers": ["q_BH", "校正后显著"],
                        "rows": [[None, "是"], [True, "是"], ["bad", None]],
                        "warnings": None,
                    }
                ],
            },
        ),
        (
            "corrupt_triangulation_result_cells",
            {
                "sections": [{"title": "四、三角互证", "body": ""}],
                "results": [
                    {
                        "method": "mixed-triangulation",
                        "headers": ["Cohen's κ", "对应构念"],
                        "rows": [[False, None], ["nan_str", 123]],
                        "warnings": "not-a-list",
                    }
                ],
            },
        ),
        (
            "corrupt_nested_quality_results_pilot",
            {
                "sections": [{"title": "二、预调查", "body": ""}],
                "quality": {"results": ["bad_entry", {"method": "pilot", "warnings": [None, 42]}]},
            },
        ),
        (
            "empty_interview_section_body_ignored_safely",
            {
                "sections": [{"title": "附录二 深度访谈实录", "body": "   "}],
            },
        ),
    ],
)
def test_wave42_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
