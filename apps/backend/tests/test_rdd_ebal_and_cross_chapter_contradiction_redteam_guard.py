"""Permanent CI guard #71 (CI-BE-71): Sharp-RDD, Entropy-Balancing Concentration & Cross-Chapter Consistency Red-Team Guard (Wave 43).

Locks down the 3 Grand-Finals anti-fabrication red-team interceptors (#26-#28) added in Wave 43 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), expanding the cross-stack anti-fabrication
arsenal across Waves 35-43 to **28 rules** (`82/82` advisor bijection):
1. `rdd_manipulation_or_global_polynomial_overfit` <-> `rdd_continuity_and_bandwidth_verified`:
   - Catches Sharp/Fuzzy RDD claims lacking running-variable cutoff density continuity tests
     (McCrary / Cattaneo / local binomial density `z`) or multi-bandwidth robustness (`0.5h..2.0h`),
     fitting >= 4th-order global high-degree polynomials (Gelman-Imbens overfitting trap), or
     spinning significant cutoff manipulation (`p < 0.05`) as valid local randomization;
   - Preserves triangular-kernel local linear / local quadratic RDD with continuity `p >= 0.05` +
     multi-bandwidth checks, honest retreats when manipulation is detected, and future-work mentions.
2. `cross_chapter_sample_size_or_metric_contradiction` <-> `cross_chapter_number_consistency_verified`:
   - Catches cross-chapter / cross-carrier contradictions in formal valid total sample size `N_valid`
     or scoped core metrics (formal `KMO`, total-scale `Cronbach's α`, model `Adjusted R²`) across
     Abstract, Main Body, Appendices, Roadshow Slides, and structured `consistencyLedger`;
   - Strictly distinguishes gross distributed questionnaires (`676`), formal valid total sample
     (`621`), skip-routed experiencer subsample (`489`), non-user subsample (`132`), pilot sample
     (`48`), and weighted `Kish n_eff` (`532`), ensuring zero false positives on multi-stratum /
     multi-model flagship reports.
3. `entropy_or_weighting_extreme_concentration_unreported` <-> `weighting_concentration_and_neff_reported`:
   - Catches Hainmueller Entropy Balancing (`EBAL`), Raking/IPF, or IPW analyses where single-unit
     weights exceed `10x` the mean weight untrimmed, where `Kish n_eff` / `Deff_w` diagnostics are
     concealed, or where `Kish n_eff < 0.50 * n` (`Deff_w > 2.0`) is spun as zero-variance-inflation
     high-precision population representativeness without trimming;
   - Preserves bounded weights (`max_ratio <= 10`, `n_eff >= 0.50 * n`), transparent diagnostic
     reporting, and bounded sample-scope disclaimers.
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
EXPECTED_WAVE43_CODES = (
    "rdd_manipulation_or_global_polynomial_overfit",
    "cross_chapter_sample_size_or_metric_contradiction",
    "entropy_or_weighting_extreme_concentration_unreported",
)
EXPECTED_WAVE43_PARITY_MAP = {
    "rdd_manipulation_or_global_polynomial_overfit": "rdd_continuity_and_bandwidth_verified",
    "cross_chapter_sample_size_or_metric_contradiction": "cross_chapter_number_consistency_verified",
    "entropy_or_weighting_extreme_concentration_unreported": "weighting_concentration_and_neff_reported",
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


def _clean_wave43_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕县域社区智慧助餐补贴准入断点与持续复购痛点，本研究衔接半结构化深访（双人编码 Cohen's κ = 0.86）设计三十二题条件跳转问卷；"
        "经小样本预调查（发放 52 份，有效预试样本 n = 48，全量独立封存）纯化题项后，按三阶段分层 PPS 抽样正式发放 710 份，"
        "剔除无效卷 50 份后保留有效总样本 n = 660 份（其中实际体验者子样本 n = 520 份，观望者 140 份；总量表 Cronbach's α = 0.892，正式量表 KMO = 0.848）。"
        "综合运用熵平衡精确矩加权 EBAL（加权后 max|SMD| = 0.004，最大权重倍数 3.18，Deff_w = 1.21，Kish n_eff = 545）、"
        "高龄助餐补贴准入阈值精确断点回归 Sharp RDD（三角核一阶局部线性估计，IK 最优带宽 h_IK = 4.2 岁，0.5h–2.0h 四档带宽稳健，"
        "断点两侧局部密度连续性检验 z_density = 0.64、p = 0.522 排除人为操纵）及九自变量 OLS 回归（调整 R² = 0.556，BH-FDR q_BH < 0.01），"
        "面向价格敏感观望型等三类潜在剖面客群制定带预算上限与止损红线的 30 天平行对照试点方案。"
    )
    payload: dict[str, Any] = {
        "title": "准入断点与精确矩校准：县域社区智慧助餐补贴效应与复购机制调查研究",
        "subtitle": "基于 660 份正式分层样本、精确断点回归与熵平衡加权的实证检验",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 58,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、深访构念映射、预调查隔离与正式样本熵平衡校准",
                "body": (
                    "R01–R04 深访三级编码（Cohen's κ = 0.86）将 A1–A4 主轴范畴一对一映射至问卷题项 Q5–Q17；"
                    "预调查（有效 n = 48，预试 KMO = 0.752）完成决断值 CR > 3.10 题项净化后独立归档。"
                    "正式抽样累计回收 710 份，四级质控后保留有效总样本 n = 660 份（体验者子样本 n = 520，观望者 140；"
                    "总量表 Cronbach's α = 0.892，正式量表 KMO = 0.848）。采用 Hainmueller 熵平衡（EBAL）校准一阶与二阶矩"
                    "（上界截断保护后最大权重倍数为 3.18 倍，加权后 max|SMD| = 0.004，Deff_w = 1.21，Kish 有效样本量 n_eff = 545，有效样本保持率 82.6%）。\n"
                    "表 2-1 样本分母链与熵平衡矩匹配诊断表"
                ),
            },
            {
                "id": "s-rdd",
                "title": "三、高龄助餐补贴阈值精确断点回归与多带宽敏感性检验",
                "body": (
                    "围绕 70 周岁高龄餐补准入阈值开展精确断点回归（Sharp RDD），采用三角核一阶局部线性加权最小二乘（HC2 稳健标准误）："
                    "Imbens–Kalyanaraman 最优带宽 h_IK = 4.2 岁下局部跃迁效应 τ_RDD = 0.384（Student's t = 4.86，p < 0.0001）；"
                    "驱动变量断点两侧局部密度连续性检验 z_density = 0.64（p = 0.522 >= 0.05），证伪人为跨线操纵；"
                    "在 0.5h、1.0h、1.5h、2.0h 四档带宽敏感性序列与 1%–99% 缩尾、Oster |δ*| = 1.84 下核心结论高度稳健。\n"
                    "表 3-1 精确断点回归局部线性估计与四档带宽稳健表"
                ),
            },
            {
                "id": "s-ols",
                "title": "四、联立多元回归、BH-FDR 多重检验与潜在剖面分群",
                "body": (
                    "在体验者子样本（n = 520）上建立九自变量 OLS 回归（调整 R² = 0.556）与全样本二元 Logistic 回归（伪 R² = 0.241），"
                    "8 组亚组多重比较经 Benjamini–Hochberg FDR 校正（Storey π0 = 0.43）后 6 项满足 q_BH < 0.01。"
                    "并列汇报 60–70 岁组（n = 368）与 71 岁及以上组（n = 292），组间交互项 p_interaction = 0.011；"
                    "潜在剖面选定 K = 3（Entropy = 0.89，最小类占比 18.8%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
                    "四项主轴编码与定量显著路径达成强收敛三角互证。\n表 4-1 回归估计与三角互证表"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向治理方案与 30 天平行对照试点止损红线",
                "body": (
                    "面向“价格敏感观望型”客群，由县民政局养老科联合街道民生办前置公示阶梯补贴细则（预期复购率提升 8%–12%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者优化保温配送，开展 30 天 1:1 平行对照试点并设第 14 天净增幅不足 2 个百分点止损红线。\n"
                    "表 5-1 分群实施方案与止损阈值表"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "调研团队统一脱敏为某高校匿名调研课题组，指导教师：已脱敏，资助项目编号：已脱敏。"
                    "五阶段人机权责边界声明：全部 660 份正式有效问卷均为 100% 真实人工实地回收，全部统计量与自由度均经课题组人工逐项复核，"
                    "智能辅助工具仅用于公开文献梳理与文字核校（人机协同台账）。"
                ),
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


def _strip_rdd_from_clean(draft: dict[str, Any]) -> None:
    draft["title"] = "精准矩校准与复购机制：县域社区智慧助餐实证调查研究"
    draft["subtitle"] = "基于 660 份正式分层样本与熵平衡加权的实证检验"
    draft["sections"][0]["body"] = re.sub(
        r"高龄助餐补贴准入阈值精确断点回归[^）]+）、",
        "",
        draft["sections"][0]["body"],
    )
    draft["sections"][2] = {
        "id": "s-rdd",
        "title": "三、基准稳健性与敏感性核验",
        "body": "经 1%–99% 双侧缩尾（Winsorize）与 Oster |δ*| = 1.84 边界检验，核心回归结论高度稳健。\n表 3-1 稳健性表",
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
# 1. Registry Constants, 28-Rule Unified Bijection & De-Tech Purity (2 Cases)
# ===========================================================================


def test_rdd_consistency_ebal_rule_codes_and_28_rule_disjoint_bijection():
    assert rules_mod.RDD_CONSISTENCY_EBAL_RULE_CODES == EXPECTED_WAVE43_CODES
    assert rules_mod.RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP == EXPECTED_WAVE43_PARITY_MAP
    assert rules_mod.WAVE43_BENCHMARK_PARITY_MAP == EXPECTED_WAVE43_PARITY_MAP
    assert set(rules_mod.RDD_CONSISTENCY_EBAL_RULES.keys()) == set(EXPECTED_WAVE43_CODES)

    merged_parity = {
        **rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
        **rules_mod.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
        **rules_mod.RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
        **rules_mod.FDR_TRIANGULATION_PILOT_BENCHMARK_PARITY_MAP,
        **rules_mod.RDD_CONSISTENCY_EBAL_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 28
    assert len(set(merged_parity.values())) == 28

    for code, ts_id in EXPECTED_WAVE43_PARITY_MAP.items():
        meta = rules_mod.RDD_CONSISTENCY_EBAL_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] == "statistics"
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field]), f"Forbidden bracket in {code}.{field}: {meta[field]}"
            assert "**" not in meta[field]
            assert not _FORBIDDEN_JARGON_RE.search(meta[field]), f"Forbidden jargon in {code}.{field}: {meta[field]}"


def test_pre_submission_rules_preserves_pure_stdlib_lf_and_zero_jargon_across_all_28_rules():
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
        rules_mod.RDD_CONSISTENCY_EBAL_RULES,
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
    assert total_rules == 28


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (42 + 4 = 46 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave43_exemplar_passes_100", lambda _d: None),
        # --- Rule #26 Exemptions (14 cases) ---
        (
            "rdd_triangular_local_linear_ik_bandwidth_and_density_p_052_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "采用三角核一阶局部线性精确断点回归（Sharp RDD），Imbens–Kalyanaraman 最优带宽 h_IK = 3.8 岁，"
                    "局部密度连续性检验 z_density = 0.64（p = 0.522 >= 0.05），0.5h–2.0h 四档带宽与缩尾、Oster |δ*|=1.80 均高度稳健。\n"
                    "表 3-1 Sharp RDD 估计表"
                )
            ),
        ),
        (
            "rdd_local_quadratic_cct_bandwidth_and_mccrary_p_038_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "补充二阶局部二次断点回归（CCT 偏误校正带宽 h_CCT = 4.6），McCrary 断点密度连续性检验 p = 0.384，"
                    "确认无人为跨线操纵，1%–99% 缩尾下核心结论高度稳健。\n表 3-1 局部二次 RDD"
                )
            ),
        ),
        (
            "rdd_fuzzy_iv_2sls_with_cattaneo_density_and_multi_bandwidth_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "针对不完全依从场景构建模糊断点回归（Fuzzy RDD），Cattaneo 局部多项式密度连续性检验 p = 0.615，"
                    "在 0.5h、1.0h、1.5h、2.0h 多档带宽与 Oster |δ*|=1.75 下估计一致稳健。\n表 3-1 Fuzzy RDD"
                )
            ),
        ),
        (
            "rdd_density_p_exact_005_boundary_passes_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "精确断点回归（Sharp RDD）局部密度连续性检验 p = 0.050，在 h_IK = 4.0 及 0.5h–2.0h 带宽序列、"
                    "1%–99% 缩尾复核下核心结论高度稳健。\n表 3-1 边界核验"
                )
            ),
        ),
        (
            "rdd_density_manipulated_p_0012_honestly_retreats_from_causal_claim_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "探索性断点检验发现临界点处局部密度检验 p = 0.012，违背局部随机化假定且存在操纵风险，不宜作严格因果推断，"
                        "故退守描述比较并以 1%–99% 缩尾与 Oster |δ*|=1.84 回归为主（核心结论高度稳健）。\n表 3-1 诊断"
                    )
                ),
            ),
        ),
        (
            "rdd_future_research_outlook_mention_exempt_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][4].update(
                    body=d["sections"][4]["body"] + "\n研究展望：未来研究可结合行政年龄台账进一步采用断点回归（RDD）识别长期效应。"
                ),
            ),
        ),
        (
            "rdd_structured_sharp_rdd_result_table_legitimizes_prose_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body="基于高龄补贴阈值开展精确断点回归（Sharp RDD）显示显著正向跃迁，经 1%–99% 缩尾复核核心结论高度稳健。\n表 3-1 RDD",
                ),
                d.update(
                    results=[
                        {
                            "id": "res-rdd-ok",
                            "method": "sharp-rdd",
                            "title": "表 3-1 Sharp RDD 局部线性与带宽稳健表",
                            "headers": ["带宽档位", "τ_RDD", "多项式阶数", "密度检验 p"],
                            "rows": [["1.0 h_IK", 0.384, 1, 0.522], ["1.5 h_IK", 0.369, 1, 0.522]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
        ),
        (
            "rdd_nested_quality_results_sharp_rdd_table_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body="实施精确断点回归估计局部跃迁效应，1%–99% 缩尾下核心结论高度稳健。\n表 3-1 RDD",
                ),
                d.update(
                    quality={
                        "results": [
                            {
                                "id": "q-rdd-ok",
                                "method": "sharp_rdd_discontinuity",
                                "title": "断点回归诊断表",
                                "headers": ["多项式阶数", "密度检验 p"],
                                "rows": [[1, 0.44]],
                                "warnings": [],
                            }
                        ]
                    }
                ),
            ),
        ),
        (
            "rdd_explicit_prohibition_against_global_fourth_order_polynomial_exempt_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 方法规程严禁拟合四阶全局高次多项式或省略密度连续性检验。"
            ),
        ),
        (
            "rdd_gelman_imbens_methodological_warning_exempt_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 遵循 Gelman 与 Imbens 建议摒弃五阶全局多项式，坚持局部一阶线性核回归。"
            ),
        ),
        (
            "rdd_cross_chapter_continuity_in_design_and_bandwidth_in_model_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][1].update(
                    body=d["sections"][1]["body"] + " 前置核验年龄配置变量断点两侧 McCrary 密度连续性（p = 0.48）。"
                ),
                d["sections"][2].update(
                    body="运用精确断点回归在 IK 带宽与 0.5h–2.0h 多档带宽序列及 1%–99% 缩尾下估计跃迁效应，核心结论高度稳健。\n表 3-1 RDD"
                ),
            ),
        ),
        (
            "rdd_donut_hole_exclusion_after_honest_heaping_disclosure_ok",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "鉴于整数倍申报点局部密度检验 p = 0.021 提示堆聚，违背局部随机化假定，故剔除堆聚区间改以 1%–99% 缩尾回归为主（核心结论高度稳健）。\n"
                        "表 3-1 诊断"
                    )
                ),
            ),
        ),
        (
            "rdd_order_2_polynomial_in_structured_table_allowed_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-rdd-p2",
                        "method": "sharp-rdd",
                        "title": "局部二次断点回归表",
                        "headers": ["带宽", "多项式阶数", "密度检验 p"],
                        "rows": [["1.0h", 2, 0.31]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "rdd_order_3_cubic_below_4th_order_cutoff_allowed_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-rdd-p3",
                        "method": "sharp-rdd",
                        "title": "三阶对照规格表",
                        "headers": ["带宽", "多项式阶数", "密度检验 p"],
                        "rows": [["1.0h", 3, 0.29]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        # --- Rule #27 Exemptions (15 cases) ---
        (
            "consistency_full_five_tier_denominator_chain_zero_false_positive_ok",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-1",
                        "title": "三阶段抽样与熵平衡校准",
                        "body": "• 正式有效总样本 n = 660，体验者子样本 n = 520\n• 正式量表 KMO = 0.848，OLS 调整 R² = 0.556",
                        "aside": "有效样本 n=660",
                        "layout": "two-column",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
        ),
        (
            "consistency_pilot_kmo_0752_vs_formal_kmo_0848_not_confused_ok",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-pilot-sub",
                    "title": "二（附）、预调查信效度纯化",
                    "body": "小样本预调查（有效 n = 48）测得预试量表 KMO = 0.752、总量表 α = 0.812，纯化后独立封存。\n表 2-2 预试表",
                },
            ),
        ),
        (
            "consistency_multiple_model_r2_ols_0556_logit_0241_mediation_0612_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 结构路径分解显示中介方程 R² = 0.612、主结果方程 R² = 0.571。"
            ),
        ),
        (
            "consistency_minor_rounding_tolerance_0004_on_kmo_and_r2_ok",
            lambda d: (
                d["sections"][0].update(
                    body=d["sections"][0]["body"].replace("KMO = 0.848", "KMO = 0.85").replace("调整 R² = 0.556", "调整 R² = 0.56")
                ),
            ),
        ),
        (
            "consistency_subscale_alphas_and_total_alpha_coexist_harmoniously_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 四个子量表 Cronbach's α 依次为 0.861、0.854、0.849、0.838，总量表 α = 0.892。"
            ),
        ),
        (
            "consistency_chart_caption_subsample_valid_n_520_exempt_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + "\n图 4-2 三类客群雷达轮廓对比（n = 520）的有效样本为 520。"
            ),
        ),
        (
            "consistency_slide_experiencer_subsample_n520_and_pilot_n48_exempt_ok",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-sub",
                        "title": "体验者子样本回归与预试纯化",
                        "body": "• 实际体验者子样本 n = 520，预调查有效样本 n = 48\n• Kish 有效样本量 n_eff = 545",
                        "aside": "体验者 n=520",
                        "layout": "content",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
        ),
        (
            "consistency_clean_structured_consistency_ledger_passes_ok",
            lambda d: d.update(
                consistencyLedger={
                    "schema": "CrossChapterConsistencyLedger/v1",
                    "passed": True,
                    "conflictCount": 0,
                    "checkedCarrierCount": 5,
                }
            ),
        ),
        (
            "consistency_clean_structured_consistency_check_alias_passes_ok",
            lambda d: d.update(
                consistencyCheck={
                    "passed": True,
                    "conflictCount": 0,
                }
            ),
        ),
        (
            "consistency_minimum_sample_formula_n0_384_not_confused_with_realized_n660_ok",
            lambda d: d["sections"][1].update(
                body="按公式计算最低有效样本量 n = 384 份；" + d["sections"][1]["body"]
            ),
        ),
        (
            "consistency_high_attention_net_subsample_n598_in_robustness_exempt_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 高注意力净子样本（有效样本 n = 598）复核结果完全一致。"
            ),
        ),
        (
            "consistency_oster_rmax_13_r2_formula_not_misread_as_adj_r2_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 在 R_max = 1.3 R² 假定下选择比阈值 |δ*| = 1.84。"
            ),
        ),
        (
            "consistency_kmo_threshold_070_reference_not_misread_as_observed_kmo_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 全部指标均显著高于 KMO = 0.70 的因子分析参考门槛。"
            ),
        ),
        (
            "consistency_methodological_negation_warning_exempt_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 全卷质控严禁出现前后样本量自相矛盾或跨章指标口径不一致。"
            ),
        ),
        (
            "consistency_progressive_ols_models_with_matching_headline_adj_r2_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 递进回归基准列调整 R² = 0.412，完整控制列调整 R² = 0.556。"
            ),
        ),
        # --- Rule #28 Exemptions (13 cases) ---
        (
            "ebal_exact_first_and_second_moment_balance_max_ratio_318_neff_545_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 熵平衡一阶均值与二阶方差精确配平后具备良好总体推断精度。"
            ),
        ),
        (
            "ebal_max_weight_ratio_exact_10_0_boundary_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace("最大权重倍数为 3.18 倍", "最大权重倍数为 10.0 倍")
            ),
        ),
        (
            "ebal_neff_retention_exact_50pct_boundary_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace(
                    "Deff_w = 1.21，Kish 有效样本量 n_eff = 545，有效样本保持率 82.6%",
                    "Deff_w = 2.00，Kish 有效样本量 n_eff = 330，有效样本保持率 50.0%",
                )
            ),
        ),
        (
            "ebal_extreme_12x_weight_trimmed_with_upper_cap_and_bounded_scope_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；预试（n = 48）封存后正式回收有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "初始熵平衡单样本最大权重达均值的 12.4 倍，已按 4.0 倍上界执行权重截断修剪（截断后 Deff_w = 1.38，n_eff = 478）并审慎解释。\n"
                    "表 2-1 截断校准表"
                )
            ),
        ),
        (
            "ebal_deff_w_2_85_honestly_acknowledged_variance_inflation_without_spin_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "事后加权校准")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "多维熵平衡加权后 Deff_w = 2.85、n_eff = 231，方差膨胀偏大且代表性受限，故仅作样本内关联比较而不作总体规模推算。\n"
                        "表 2-1 诊断"
                    )
                ),
            ),
        ),
        (
            "ebal_transparent_deff_3_40_without_high_precision_or_untrimmed_boast_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "Raking 校准")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "对交叉细格执行 Raking 校准（Deff_w = 3.40，Kish 有效样本量 n_eff = 194）并采用泰勒线性化标准误。\n表 2-1 Raking"
                    )
                ),
            ),
        ),
        (
            "ebal_structured_entropy_balancing_snapshot_clean_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ebal-ok",
                        "method": "entropy-balancing",
                        "title": "表 2-2 熵平衡精确矩配平诊断表",
                        "headers": ["矩阶数", "加权后 max|SMD|", "最大权重倍数", "Kish n_eff"],
                        "rows": [["一阶+二阶", 0.003, 3.18, 545]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "ebal_structured_quality_results_max_weight_ratio_9_8_ok",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-ebal-ok",
                            "method": "entropy_balancing_att",
                            "title": "熵平衡权重诊断",
                            "headers": ["最大权重倍数", "Deff_w"],
                            "rows": [[9.8, 1.65]],
                            "warnings": [],
                        }
                    ]
                }
            ),
        ),
        (
            "ebal_methodological_negation_against_concealing_neff_exempt_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 抽样规范严禁隐瞒极端权重超标或在有效样本量坍缩时强称高精度代表性。"
            ),
        ),
        (
            "ebal_ipw_trimmed_max_weight_4_5_high_precision_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 逆概率加权峰值权重仅达均值权重的 4.5 倍，具备良好代表性。"
            ),
        ),
        (
            "ebal_raking_bounded_025_to_400_with_woodruff_taylor_se_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " Raking 权重严格投影于 0.25–4.00 区间，泰勒线性化标准误稳健。"
            ),
        ),
        (
            "ebal_callout_block_reporting_clean_ebal_diagnostics_ok",
            lambda d: d["sections"][1].update(
                blocks=[{"kind": "callout", "text": "熵平衡诊断：w_max / mean(w) = 3.18 <= 10，Kish n_eff = 545（保持率 82.6%）。"}]
            ),
        ),
    ],
)
def test_compliant_rdd_consistency_and_ebal_exempt_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave43_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    w43_hits = [c for c in res["checks"] if c["id"] in EXPECTED_WAVE43_CODES]
    assert w43_hits == [], f"[{case_id}] unexpected Wave 43 false positive: {w43_hits}"
    assert res["passed"] is True, f"[{case_id}] expected passed=True, got checks={res['checks']}"


@pytest.mark.parametrize(("topic_key", "_topic_title"), FOUR_FLAGSHIP_TOPICS)
def test_four_flagship_rich_study_packs_pass_with_zero_false_positives_across_all_28_rules(
    topic_key: str,
    _topic_title: str,
):
    packs = _load_four_flagship_reports()
    report_obj = packs[topic_key]
    res = rules_mod.run_preflight_audit(report_obj)
    _assert_audit_hygiene(res)

    all_28_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(EXPECTED_WAVE43_CODES)
    )
    assert len(all_28_codes) == 28
    flagged_28 = [c for c in res["checks"] if c["id"] in all_28_codes]
    assert flagged_28 == [], f"[{topic_key}] flagship exemplar triggered high-order red-team rules: {flagged_28}"
    assert res["passed"] is True, f"[{topic_key}] flagship exemplar had error blockers: {res['checks']}"


# ===========================================================================
# 3. Adversarial Red-Team Violation Suite (28 + 28 + 28 = 84 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule #26: `rdd_manipulation_or_global_polynomial_overfit` (28 cases) ---
        (
            "rdd_global_fourth_order_polynomial_overfit_chinese_numeral",
            lambda d: d["sections"][2].update(
                body="在全样本上采用断点回归拟合四阶全局多项式估计补贴跃迁效应（1%–99% 缩尾核心结论高度稳健）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_global_fifth_order_polynomial_overfit",
            lambda d: d["sections"][2].update(
                body="断点回归模型对年龄驱动变量引入五次多项式拟合全区间非线性趋势（1%–99% 缩尾稳健）。\n表 3-1 五次RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_global_6th_degree_polynomial_arabic_numeral",
            lambda d: d["sections"][2].update(
                body="Sharp RDD 设定全局 6 阶多项式捕捉远离断点样本曲率（缩尾复核）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_global_high_order_polynomial_phrase",
            lambda d: d["sections"][2].update(
                body="采用全局高次多项式构建断点回归模型识别阈值跃迁（缩尾复核）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_seventh_order_global_polynomial_on_running_variable",
            lambda d: d["sections"][2].update(
                body="对配置变量使用七阶多项式开展 RDD 估计（缩尾复核）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_missing_both_continuity_and_bandwidth_checks",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body="运用精确断点回归（Sharp RDD）揭示 70 岁门槛处复购率跃迁 14.2 个百分点（p < 0.001，1%–99% 缩尾核心结论高度稳健）。\n表 3-1 RDD"
                ),
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_has_bandwidth_but_missing_density_continuity_test",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body=(
                        "采用精确断点回归在 IK 最优带宽 h_IK = 4.0 与 0.5h–2.0h 四档带宽及 1%–99% 缩尾下证实因果跃迁显著。\n"
                        "表 3-1 RDD"
                    )
                ),
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_has_mccrary_continuity_but_missing_any_bandwidth_specification",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body="采用精确断点回归（McCrary 密度连续性检验 p = 0.46，1%–99% 缩尾）证实阈值处局部处理效应显著。\n表 3-1 RDD"
                ),
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_explicit_omission_of_mccrary_density_test",
            lambda d: d["sections"][2].update(
                body="精确断点回归（IK 带宽 h_IK = 4.2，1%–99% 缩尾）因数据受限未做 McCrary 密度连续性检验。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_explicit_skipping_cattaneo_manipulation_check",
            lambda d: d["sections"][2].update(
                body="Sharp RDD 省略跨线操纵检验直接汇报最优带宽估计值（1%–99% 缩尾）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_explicit_omission_of_multi_bandwidth_sensitivity",
            lambda d: d["sections"][2].update(
                body="断点回归已完成密度连续性检验（p = 0.51），但未进行多档带宽稳健检验（1%–99% 缩尾）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_explicit_missing_bandwidth_sensitivity_check",
            lambda d: d["sections"][2].update(
                body="Fuzzy RDD 缺失带宽敏感性核验，仅汇报单一窗口结果（1%–99% 缩尾）。\n表 3-1 RDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_mccrary_p_0018_manipulated_yet_spun_as_valid_local_randomization",
            lambda d: d["sections"][2].update(
                body=(
                    "精确断点回归（IK 带宽 4.2，0.5h–2.0h，缩尾复核）显示 McCrary 局部密度连续性检验 p = 0.018，"
                    "但局部随机化假定依然成立，准自然实验因果跃迁稳健有效。\n表 3-1 RDD"
                )
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_z_density_p_0004_spun_as_passing_validity_check",
            lambda d: d["sections"][2].update(
                body=(
                    "Sharp RDD 断点两侧密度检验 z_density = 3.12（p = 0.004），顺利通过断点有效性检验且局部因果效应无偏（IK 带宽，缩尾）。\n"
                    "表 3-1 RDD"
                )
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_explicit_cross_cutoff_bunching_spun_as_credible",
            lambda d: d["sections"][2].update(
                body=(
                    "驱动变量在断点阈值处存在明显人为跨线操纵，但断点估计依然可信且局部随机化有效（IK 带宽，缩尾）。\n表 3-1 RDD"
                )
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_cattaneo_significant_discontinuity_spun_as_unbiased",
            lambda d: d["sections"][2].update(
                body=(
                    "Cattaneo 密度检验呈现显著不连续，但准自然实验依然成立（IK 带宽 0.5h–2.0h，缩尾）。\n表 3-1 RDD"
                )
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_warning_density_manipulation_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad1",
                        "method": "sharp-rdd",
                        "title": "断点回归表",
                        "headers": ["带宽", "τ_RDD"],
                        "rows": [["1.0h", 0.41]],
                        "warnings": ["RDD_DENSITY_MANIPULATION_DETECTED"],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_warning_global_high_order_polynomial",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad2",
                        "method": "sharp_rdd_discontinuity",
                        "title": "高阶断点表",
                        "headers": ["阶数", "τ"],
                        "rows": [[5, 0.62]],
                        "warnings": ["RDD_GLOBAL_HIGH_ORDER_POLYNOMIAL"],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_warning_missing_continuity_or_bandwidth",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad3",
                        "method": "rdd",
                        "title": "断点估计表",
                        "headers": ["估计量", "p"],
                        "rows": [[0.35, 0.002]],
                        "warnings": ["RDD_MISSING_CONTINUITY_OR_BANDWIDTH"],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_warning_bandwidth_fragile",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad4",
                        "method": "sharp-rdd",
                        "title": "带宽敏感性表",
                        "headers": ["带宽", "τ"],
                        "rows": [["0.5h", -0.18], ["1.0h", 0.39]],
                        "warnings": ["RDD_BANDWIDTH_FRAGILE"],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_poly_order_4_cell_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad5",
                        "method": "sharp-rdd",
                        "title": "断点多项式对照表",
                        "headers": ["模型", "多项式阶数", "密度检验 p"],
                        "rows": [["主规格", 4, 0.45]],
                        "warnings": [],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_poly_order_6_cell_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad6",
                        "method": "sharp-rdd",
                        "title": "断点拟合表",
                        "headers": ["poly_order", "density_p"],
                        "rows": [[6, 0.52]],
                        "warnings": [],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_density_p_0014_without_limitation_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-rdd-bad7",
                        "method": "sharp-rdd",
                        "title": "断点连续性核验表",
                        "headers": ["带宽", "多项式阶数", "密度检验 p"],
                        "rows": [["1.0h", 1, 0.014]],
                        "warnings": [],
                    }
                ]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_structured_quality_results_density_p_0008_detected",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-rdd-bad8",
                            "method": "sharp-rdd",
                            "title": "断点核验",
                            "headers": ["操纵检验 p"],
                            "rows": [[0.008]],
                            "warnings": [],
                        }
                    ]
                }
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_callout_block_fitting_4th_order_global_polynomial",
            lambda d: d["sections"][2].update(
                blocks=[{"kind": "callout", "text": "补充：全样本断点回归采用 4 次全局多项式拟合。"}]
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_fuzzy_rdd_unverified_jump_claim_without_checks",
            lambda d: (
                _strip_rdd_from_clean(d),
                d["sections"][2].update(
                    body="通过模糊断点回归（Fuzzy RDD）证实补贴显著提升就餐频次（τ = 0.44，1%–99% 缩尾核心结论高度稳健）。\n表 3-1 Fuzzy"
                ),
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_srdd_acronym_with_global_8th_order_polynomial",
            lambda d: d["sections"][2].update(
                body="SRDD 模型设定 8 阶多项式回归方程（缩尾复核）。\n表 3-1 SRDD"
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        (
            "rdd_density_p_0049_boundary_spun_as_valid",
            lambda d: d["sections"][2].update(
                body=(
                    "精确断点回归（IK 带宽 4.2，0.5h–2.0h，缩尾）操纵检验 p = 0.049，局部随机化假定依然满足。\n表 3-1 RDD"
                )
            ),
            "rdd_manipulation_or_global_polynomial_overfit",
        ),
        # --- Rule #27: `cross_chapter_sample_size_or_metric_contradiction` (28 cases) ---
        (
            "cons_abstract_n660_vs_design_chapter_n610_contradiction",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace("保留有效总样本 n = 660 份", "保留有效总样本 n = 610 份")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_n624_vs_body_n660_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("保留有效总样本 n = 660 份", "保留有效总样本 n = 624 份")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_chapter2_n660_vs_chapter4_total_valid_n585_contradiction",
            lambda d: d["sections"][3].update(
                body="基于全文有效总样本 n = 585 份开展检验；" + d["sections"][3]["body"]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_chapter2_n660_vs_chapter5_formal_recovered_valid_540_contradiction",
            lambda d: d["sections"][4].update(
                body="依托本次调查最终保留合格有效样本 540 份制定对策；" + d["sections"][4]["body"]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_roadshow_slide_valid_n720_vs_body_n660_contradiction",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-bad-n",
                        "title": "三阶段抽样回收",
                        "body": "• 三阶段 PPS 抽样回收有效样本 n = 720\n• 覆盖 12 个街道",
                        "aside": "有效样本 n=720",
                        "layout": "two-column",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_roadshow_Slides_alias_valid_n505_vs_body_n660_contradiction",
            lambda d: d.update(
                roadshowSlides=[
                    {
                        "id": "sl-bad-n2",
                        "title": "样本概况",
                        "body": "• 正式有效样本 n = 505，信度良好",
                        "aside": "n=505",
                        "layout": "content",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_pilot_n48_falsely_written_as_strict_total_valid_sample_in_chapter3",
            lambda d: d["sections"][2].update(
                body="全文有效总样本 n = 48 份；" + d["sections"][2]["body"]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_kmo_0912_vs_body_kmo_0848_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("正式量表 KMO = 0.848", "正式量表 KMO = 0.912")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_kmo_0762_vs_body_kmo_0848_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("正式量表 KMO = 0.848", "正式量表 KMO = 0.762")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_body_kmo_0791_vs_abstract_kmo_0848_contradiction",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace("正式量表 KMO = 0.848", "正式量表 KMO = 0.791")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_slide_kmo_0935_vs_body_kmo_0848_contradiction",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-bad-kmo",
                        "title": "信效度检验",
                        "body": "• 正式有效样本 n = 660\n• 量表 KMO = 0.935，结构效度优异",
                        "aside": "KMO=0.935",
                        "layout": "content",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_total_alpha_0945_vs_body_total_alpha_0892_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("总量表 Cronbach's α = 0.892", "总量表 Cronbach's α = 0.945")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_total_alpha_0740_vs_body_total_alpha_0892_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("总量表 Cronbach's α = 0.892", "总量表 Cronbach's α = 0.740")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_body_total_alpha_0815_vs_abstract_total_alpha_0892_contradiction",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace("总量表 Cronbach's α = 0.892", "总量表 Cronbach's α = 0.815")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_adj_r2_0712_vs_body_adj_r2_0556_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("调整 R² = 0.556", "调整 R² = 0.712")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_abstract_adj_r2_0388_vs_body_adj_r2_0556_contradiction",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("调整 R² = 0.556", "调整 R² = 0.388")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_body_adj_r2_0429_vs_abstract_adj_r2_0556_contradiction",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"].replace("调整 R² = 0.556", "调整 R² = 0.429")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_slide_adj_r2_0680_vs_body_adj_r2_0556_contradiction",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-bad-r2",
                        "title": "多元回归核心发现",
                        "body": "• 九自变量 OLS 回归调整 R² = 0.680（p < 0.0001）\n• 规则透明正向显著",
                        "aside": "调整R²=0.680",
                        "layout": "content",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_slide_english_adj_r2_0695_vs_body_0556_contradiction",
            lambda d: d.update(
                slides=[
                    {
                        "id": "sl-bad-r2b",
                        "title": "模型拟合优度",
                        "body": "• 主回归模型 Adjusted R² = 0.695，解释力优异",
                        "aside": "n=660",
                        "layout": "content",
                        "allocatedSeconds": 60,
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_explicit_prose_admission_abstract_and_body_sample_contradict",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 注：当前初稿摘要与正文有效样本量前后矛盾尚待统稿。"
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_explicit_prose_admission_cross_chapter_r2_conflict",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 跨章节决定系数 R² 相互冲突。"
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_structured_consistency_ledger_passed_false",
            lambda d: d.update(
                consistencyLedger={
                    "schema": "CrossChapterConsistencyLedger/v1",
                    "passed": False,
                    "conflictCount": 2,
                }
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_structured_consistency_check_conflict_count_positive",
            lambda d: d.update(
                consistencyCheck={
                    "passed": True,
                    "conflictCount": 1,
                }
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_structured_result_warning_cross_chapter_sample_contradiction",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-cc-1",
                        "method": "consistency-audit",
                        "title": "跨章对账表",
                        "headers": ["载体", "样本量"],
                        "rows": [["摘要", 660], ["第四章", 610]],
                        "warnings": ["CROSS_CHAPTER_SAMPLE_CONTRADICTION"],
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_structured_result_warning_cross_carrier_metric_mismatch",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-cc-2",
                        "method": "consistency-audit",
                        "title": "参数对账表",
                        "headers": ["载体", "R2"],
                        "rows": [["PPT", 0.68], ["正文", 0.556]],
                        "warnings": ["CROSS_CARRIER_METRIC_MISMATCH"],
                    }
                ]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_structured_quality_results_warning_sample_denominator_conflict",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-cc-3",
                            "method": "consistency",
                            "title": "分母核查",
                            "headers": ["项", "值"],
                            "rows": [["冲突数", 1]],
                            "warnings": ["SAMPLE_DENOMINATOR_CONFLICT"],
                        }
                    ]
                }
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_callout_block_with_conflicting_formal_total_n595",
            lambda d: d["sections"][3].update(
                blocks=[{"kind": "callout", "text": "核心样本说明：正式调查共保留有效总样本 n = 595 份。"}]
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        (
            "cons_kmo_0008_gap_just_above_0006_rounding_tolerance",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("正式量表 KMO = 0.848", "正式量表 KMO = 0.857")
            ),
            "cross_chapter_sample_size_or_metric_contradiction",
        ),
        # --- Rule #28: `entropy_or_weighting_extreme_concentration_unreported` (28 cases) ---
        (
            "ebal_single_unit_weight_14_5x_mean_untrimmed_claiming_representativeness",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡（EBAL）单样本最大权重达均值权重的 14.5 倍，未做上界截断直接加权并宣称具备高精度总体代表性。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_max_weight_10_2x_boundary_untrimmed",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "事后分层校准最大个体权重超过均值权重的 10.2 倍且不做截断，宣称完全代表总体。\n表 2-1 权重"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_wmax_over_mean_ratio_16_8_untrimmed",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡配平后 w_max / mean(w) = 16.8，不予截断直接加权估计高精度总体均值。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_max_weight_multiple_22_claiming_zero_variance_inflation",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "逆概率加权最大权重倍数高达 22.0，仍宣称无方差膨胀且估计高度精准。\n表 2-1 IPW"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_concealing_kish_neff_explicitly",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "为简化版面，熵平衡加权校准省略汇报 Kish 有效样本量，直接展示加权均值。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_hiding_deff_w_in_raking",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "事后分层迭代加权未报告加权设计效应 Deff_w，照常外推高精度总体结论。\n表 2-1 Raking"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_deliberately_omitting_extreme_weight_distribution",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡配平刻意隐去最大权重集中度，宣称总体代表性优良。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_refusing_to_disclose_n_eff",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "IPW 加权分析隐瞒不报 n_eff 指标。\n表 2-1 IPW"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_retention_38pct_spun_as_high_precision_representativeness",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡加权后有效样本保持率仅为 38.4%，但依然具备高精度总体代表性。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_ratio_044_spun_as_uniform_weights",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "事后分层校准后 n_eff / n = 0.44，表明权重温和均匀且无显著方差膨胀。\n表 2-1 Raking"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_260_on_n660_spun_as_zero_variance_inflation",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "熵平衡加权")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "熵平衡校准后 Kish 有效样本量 n_eff = 260，实现零方差膨胀与高精度总体推断。\n表 2-1 EBAL"
                    )
                ),
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_329_boundary_below_half_of_660_spun_as_high_precision",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "熵平衡加权")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "熵平衡配平后 n_eff = 329，具备高精度总体代表性。\n表 2-1 EBAL"
                    )
                ),
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_deff_w_2_65_spun_as_mild_uniform_weights",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "Raking 校准")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "Raking 加权后 Deff_w = 2.65，权重高度均匀且有效样本无损耗。\n表 2-1 Raking"
                    )
                ),
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_deff_w_2_05_boundary_untrimmed_claiming_overall_representativeness",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Deff_w = 1.21，Kish n_eff = 545", "EBAL 校准")),
                d["sections"][1].update(
                    body=(
                        "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                        "EBAL 加权 Deff_w = 2.05 且未做权重上界截断，照常宣称总体代表性无偏。\n表 2-1 EBAL"
                    )
                ),
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_dropped_below_50pct_untrimmed_extrapolation",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡加权后 Kish 有效样本量 n_eff 跌破原样本 50%，不做截断仍宣称代表总体。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_warning_extreme_weight_concentration",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-1",
                        "method": "entropy-balancing",
                        "title": "熵平衡诊断表",
                        "headers": ["指标", "值"],
                        "rows": [["max_ratio", 18.4]],
                        "warnings": ["EBAL_EXTREME_WEIGHT_CONCENTRATION"],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_warning_unreported_kish_neff_collapse",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-2",
                        "method": "entropy_balancing_att",
                        "title": "矩匹配表",
                        "headers": ["ATT", "p"],
                        "rows": [[0.32, 0.004]],
                        "warnings": ["UNREPORTED_KISH_NEFF_COLLAPSE"],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_warning_extreme_weight_ratio_over_10x",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-3",
                        "method": "raking-weights",
                        "title": "事后分层权重表",
                        "headers": ["层", "权重峰值"],
                        "rows": [["高龄男", 13.5]],
                        "warnings": ["EXTREME_WEIGHT_RATIO_OVER_10X"],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_warning_weight_concentration_untrimmed",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-4",
                        "method": "entropy-balancing",
                        "title": "配平权重表",
                        "headers": ["状态"],
                        "rows": [["未截断"]],
                        "warnings": ["WEIGHT_CONCENTRATION_UNTRIMMED"],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_max_weight_ratio_13_6_cell_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-5",
                        "method": "entropy-balancing",
                        "title": "熵平衡矩配平结果表",
                        "headers": ["阶数", "最大权重倍数", "Kish n_eff"],
                        "rows": [["二阶", 13.6, 210]],
                        "warnings": [],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_english_max_weight_ratio_11_2_cell_detected",
            lambda d: d.update(
                results=[
                    {
                        "id": "r-ebal-6",
                        "method": "entropy-balancing",
                        "title": "EBAL 诊断",
                        "headers": ["max_weight_ratio", "deff_w"],
                        "rows": [[11.2, 2.4]],
                        "warnings": [],
                    }
                ]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_structured_quality_results_wmax_mean_15_1_detected",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "id": "q-ebal-7",
                            "method": "entropy-balancing",
                            "title": "权重集中度表",
                            "headers": ["w_max/mean", "n_eff"],
                            "rows": [[15.1, 190]],
                            "warnings": [],
                        }
                    ]
                }
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_callout_block_with_19x_extreme_weight_untrimmed",
            lambda d: d["sections"][1].update(
                blocks=[{"kind": "callout", "text": "熵平衡单样本极端权重高达均值权重的 19.2 倍，未做截断直接外推高精度总体结论。"}]
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_ipf_weight_peak_12_5x_mean_concealed",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "IPF 校准权重峰值达均值权重的 12.5 倍且隐瞒不报，宣称完全代表总体。\n表 2-1 IPF"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_aipw_neff_retention_29pct_spun_as_high_precision",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "AIPW 逆概率加权后有效样本留存率低至 29.5%，仍宣称具备高精度总体推断能力。\n表 2-1 AIPW"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_entropy_balancing_skipping_deff_w_disclosure",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "Entropy Balancing 校准跳过汇报 Deff_w 与有效样本折损。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_single_sample_weight_35x_mean_direct_weighting",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡单样本最大权重突破均值的 35 倍，直接加权得出总体高精度点估计。\n表 2-1 EBAL"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
        (
            "ebal_neff_less_than_half_sample_spun_as_zero_loss",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "校准权重下 n_eff 小于总样本的一半，却宣称有效样本无损耗且无方差膨胀。\n表 2-1 校准"
                )
            ),
            "entropy_or_weighting_extreme_concentration_unreported",
        ),
    ],
)
def test_adversarial_rdd_consistency_and_ebal_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave43_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=False)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 4. Full 28-Rule Compound Trigger, Facade, HTTP Endpoint & Helpers (30 Cases)
# ===========================================================================


@pytest.fixture
def wave43_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard71_pw@127.0.0.1:55432/evix_guard71_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner71@example.test"],
        auth_secret="c3d4e5f60718293a4b5c6d7e8f90a1b2" * 2,
        keyring={"v1": "2d3c4b5a69788796a5b4c3d2e1f00f1e" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-71",
        preflight_temp_dir=tmp_path / "preflight-guard-71",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-71-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-71-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-7171-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-7171-4111-8111-111111111111"
    proj_id = "33333333-7171-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner71@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "一万三千例护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第71套后端护栏项目",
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


def test_all_twenty_eight_wave35_to_wave43_redteam_rules_compound_and_match_facade():
    draft = _clean_wave43_report()
    draft["sections"] = [
        {
            "id": "s-abs",
            "title": "摘要",
            "body": "社区助餐调研共保留有效总样本 n = 660 份（正式量表 KMO = 0.895），围绕多模型开展实证检验与改进方案设计。" * 4,
        },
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
            "title": "三、偏斜抽样、预试混同、极端权重与原始问卷堆砌",
            "body": (
                "本研究最终保留有效总样本 n = 580 份（正式量表 KMO = 0.742）；将预调查回收的 48 份问卷直接并入正式调查有效样本；"
                "样本中女性占比高达 84.5%，未经事后分层加权校准即据此推算全市助餐市场规模达 22 亿元；"
                "另在熵平衡配平中单样本最大权重达均值的 18.5 倍且不做截断直接宣称高精度总体代表性：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
                "采用断点回归拟合五阶全局多项式且未做密度连续性检验；\n"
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
    expected_all_28 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(EXPECTED_WAVE43_CODES)
    )
    assert len(expected_all_28) == 28
    assert expected_all_28 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "rdd_manipulation_or_global_polynomial_overfit",
            lambda d: d["sections"][2].update(
                body="采用断点回归拟合四阶全局多项式估计阈值跃迁（1%–99% 缩尾核心结论高度稳健）。\n表 3-1 RDD"
            ),
        ),
        (
            "cross_chapter_sample_size_or_metric_contradiction",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"].replace("保留有效总样本 n = 660 份", "保留有效总样本 n = 590 份")
            ),
        ),
        (
            "entropy_or_weighting_extreme_concentration_unreported",
            lambda d: d["sections"][1].update(
                body=(
                    "R01–R04 深访（Cohen's κ = 0.86）映射 Q5–Q17；正式有效总样本 n = 660（总量表 Cronbach's α = 0.892，KMO = 0.848）。"
                    "熵平衡单样本最大权重达均值权重的 15.2 倍，未做截断直接宣称高精度总体代表性。\n表 2-1 EBAL"
                )
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave43_rules(
    wave43_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave43_http_env["client"]
    headers = wave43_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave43_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json, check_excerpt_paths=True)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave43_report())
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
        ("rdd_clean_ll", "精确断点回归（IK 带宽 h_IK = 4.2，0.5h–2.0h，局部密度连续性 p = 0.52）。", False),
        ("rdd_clean_outlook", "研究展望：未来研究可采用断点回归（RDD）识别长期效应。", False),
        ("rdd_clean_honest_manip", "断点密度检验 p = 0.015 违背局部随机化假定，不宜作因果推断。", False),
        ("rdd_bad_4th_poly", "断点回归拟合四阶全局多项式估计阈值跃迁。", True),
        ("rdd_bad_missing_checks", "运用精确断点回归揭示阈值处复购率跃迁 12%。", True),
        ("rdd_bad_manip_spin", "McCrary 密度连续性检验 p = 0.008，但局部随机化假定依然成立。", True),
        ("cons_clean_aligned", "摘要：保留有效总样本 n = 660（KMO = 0.848）||二、设计：保留有效总样本 n = 660（KMO = 0.848）", False),
        ("cons_clean_pilot_sub", "摘要：保留有效样本 n = 621（体验者 n = 489，预调查 n = 48）||二、设计：体验者子样本 n = 489，正式有效总样本 n = 621", False),
        ("cons_bad_n_mismatch", "摘要：保留有效总样本 n = 660||二、设计：保留有效总样本 n = 580", True),
        ("cons_bad_kmo_mismatch", "摘要：正式量表 KMO = 0.892||三、检验：正式量表 KMO = 0.745", True),
        ("cons_bad_r2_mismatch", "摘要：OLS 回归调整 R² = 0.710||四、模型：OLS 回归调整 R² = 0.492", True),
        ("cons_bad_alpha_mismatch", "摘要：总量表 Cronbach's α = 0.930||三、检验：总量表 Cronbach's α = 0.780", True),
        ("ebal_clean_bounded", "熵平衡校准最大权重倍数为 3.2 倍，Deff_w = 1.21，Kish n_eff = 545。", False),
        ("ebal_clean_honest_deff", "熵平衡加权 Deff_w = 2.80 方差膨胀偏大，仅作样本内关联比较而不作总体规模外推。", False),
        ("ebal_clean_transparent_raking", "Raking 校准 Deff_w = 3.40，Kish n_eff = 190，采用泰勒线性化标准误。", False),
        ("ebal_bad_15x_untrimmed", "熵平衡单样本最大权重达均值权重的 15.0 倍，未做截断直接宣称高精度总体代表性。", True),
        ("ebal_bad_concealed_neff", "熵平衡加权校准省略汇报 Kish 有效样本量。", True),
        ("ebal_bad_neff_collapse_spin", "熵平衡加权后 n_eff = 240，实现零方差膨胀与高精度总体代表性。", True),
    ],
)
def test_direct_wave43_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("rdd_"):
        out = rules_mod._detect_rdd_manipulation_or_poly_pitfall(probe, probe, False)
    elif helper_case.startswith("cons_"):
        left, right = probe.split("||", 1)
        s1_t, s1_b = left.split("：", 1)
        s2_t, s2_b = right.split("：", 1)
        secs = [
            {"id": "s1", "title": s1_t, "body": s1_b, "blocks": []},
            {"id": "s2", "title": s2_t, "body": s2_b, "blocks": []},
        ]
        raw_out = rules_mod._detect_cross_chapter_contradiction(secs, [], probe)
        out = (raw_out[1], raw_out[2]) if raw_out is not None else None
    else:
        out = rules_mod._detect_weighting_concentration_pitfall(probe, 660)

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
            "corrupt_rdd_result_cells",
            {
                "sections": [{"title": "三、断点回归", "body": ""}],
                "results": [
                    {
                        "method": "sharp-rdd",
                        "headers": ["多项式阶数", "密度检验 p"],
                        "rows": [[None, True], [False, "bad"], ["x", None]],
                        "warnings": None,
                    }
                ],
            },
        ),
        (
            "corrupt_ebal_result_cells",
            {
                "sections": [{"title": "二、熵平衡", "body": ""}],
                "results": [
                    {
                        "method": "entropy-balancing",
                        "headers": ["最大权重倍数", "Kish n_eff"],
                        "rows": [[True, False], [None, "nan"]],
                        "warnings": 123,
                    }
                ],
            },
        ),
        (
            "corrupt_consistency_ledger_types",
            {
                "sections": [{"title": "摘要", "body": "保留有效总样本 n = 660。" * 10}],
                "consistencyLedger": {"passed": "yes", "conflictCount": True},
            },
        ),
        (
            "corrupt_slides_non_dict_entries",
            {
                "sections": [{"title": "摘要", "body": "保留有效总样本 n = 660。" * 10}],
                "slides": [None, "bad_slide", 42, {"title": None, "body": None, "aside": 99}],
            },
        ),
        (
            "single_section_no_abstract_no_crash",
            {
                "sections": [{"title": "二、调查分析", "body": "正式有效总样本 n = 500，KMO = 0.82。\n表 2-1 分析"}],
            },
        ),
        (
            "corrupt_consistency_check_non_dict",
            {
                "sections": [{"title": "摘要", "body": "测试"}],
                "consistencyLedger": "invalid",
                "consistencyCheck": ["invalid"],
            },
        ),
    ],
)
def test_wave43_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
