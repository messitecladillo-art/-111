"""Permanent CI guard #63 (CI-BE-63): Unweighted Skew, AIPW Overlap & Compliance Red-Team Guard (Wave 41).

Locks down the 3 Grand-Finals anti-fabrication red-team interceptors added in Wave 41 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), expanding the cross-stack anti-fabrication
arsenal across Waves 35-41 to **22 rules** (`76/76` advisor bijection):
1. `unweighted_demographic_skew_generalization` <-> `post_stratification_or_skew_bounded`:
   - Catches reports that disclose severe demographic skew (single age/gender/education stratum > 75%,
     census deviation > 15 percentage points, or convenience/snowball sample bias) yet extrapolate
     city/provincial/national total market size without Raking / IPF / post-stratification calibration,
     or extrapolate under extreme weight inflation (`Deff_w > 3.5` or Kish `n_eff < 30`);
   - Preserves Raking/IPF calibrated estimates (`Deff_w <= 3.5`, `n_eff >= 30`), sample-bounded
     inference disclaimers, and methodological warnings.
2. `propensity_common_support_violation` <-> `propensity_overlap_balance_verified`:
   - Catches PSM / IPW / doubly-robust AIPW analyses that violate common support (propensity scores
     `< 0.01` or `> 0.99` untrimmed, extreme IPW weights `> 20` untrimmed, overlap `< 60%`, omitted
     overlap/SMD verification) or spin post-weighting `|SMD| > 0.10` (`10%`) as complete covariate
     balance eliminating selection bias;
   - Preserves `[0.05, 0.95]` / `[0.01, 0.99]` overlap trimming with `max |SMD| <= 0.10` + VanderWeele
     `E-value`, and honest residual-imbalance disclaimers.
3. `unreviewed_automated_data_or_conclusion_claim` <-> `ai_and_blind_compliance_ledger_ready`:
   - Catches disqualifying claims that survey responses were synthesized by intelligent assistant tools
     in place of real fieldwork, that core statistical conclusions/parameters were auto-generated
     without human verification, or 12-dimension blind-review veto leaks (unredacted acknowledgments,
     grant approval codes, host disk paths, failed `complianceLedger`);
   - Enforces strict de-technicalized academic terminology (`智能辅助工具` / `生成式人工智能辅助工具` /
     `研究指令`, zero forbidden `大模型` / `提示词` / `Prompt` in outbound text).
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
EXPECTED_WAVE41_CODES = (
    "unweighted_demographic_skew_generalization",
    "propensity_common_support_violation",
    "unreviewed_automated_data_or_conclusion_claim",
)
EXPECTED_WAVE41_PARITY_MAP = {
    "unweighted_demographic_skew_generalization": "post_stratification_or_skew_bounded",
    "propensity_common_support_violation": "propensity_overlap_balance_verified",
    "unreviewed_automated_data_or_conclusion_claim": "ai_and_blind_compliance_ledger_ready",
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
# Explicitly bans `大模型` and `提示词` / `Prompt` per Wave 41 Iron Rule #2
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
            # Note: message may quote matched input excerpt; title must ALWAYS have zero jargon
            if key == "title":
                assert not _FORBIDDEN_JARGON_RE.search(txt), f"Forbidden jargon in title: {txt}"
            if check_excerpt_paths:
                assert not _TRACEBACK_OR_PATH_RE.search(txt), f"Host path or traceback in {key}: {txt}"


def _clean_wave41_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧助餐供需匹配与银龄持续复购痛点，本研究在匿名盲审规范下采用三阶段分层概率比例抽样回收有效问卷 660 份，"
        "并对照第七次人口普查边缘比例执行 Raking 迭代比例拟合事后分层加权校准（加权设计效应 Deff_w = 1.26，Kish 有效样本量 n_eff = 524）。"
        "联合运用双重稳健增广逆概率加权 AIPW（在 0.05 至 0.95 共同支撑域修剪后最大协变量绝对标准化均值差降至 0.048，VanderWeele E-value = 2.36）、"
        "四规格双侧缩尾稳健矩阵与潜在剖面模型开展递进检验，发现规则透明与热链准点同持续就餐倾向显著正相关（p < 0.0001），"
        "面向价格敏感观望型等细分客群制定带边际预算约束与超限止损红线的 30 天平行试点方案。"
    )
    payload: dict[str, Any] = {
        "title": "银龄餐桌的校准与因果边界：社区智慧助餐事后分层加权与双重稳健调查研究",
        "subtitle": "基于 660 份实地抽样问卷的多模型实证检验",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 56,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、抽样设计、事后分层加权校准与数据质控",
                "body": (
                    "采用街道—社区—住户三阶段分层抽样（初始设计效应 Deff = 1.34，有效样本 n=660）；"
                    "针对初始样本高龄男性略偏低的结构差异，按市统计年鉴年龄与性别边缘分布执行 Raking 迭代比例拟合（IPF）加权校准（权重截断于 0.25 至 4.0），"
                    "校准后 Deff_w = 1.26、Kish 有效样本量 n_eff = 524，正文保留构念维度映射表（Q5–Q16）。\n表 2-1 Raking 事后分层加权校准对账表"
                ),
            },
            {
                "id": "s-aipw",
                "title": "三、双重稳健 AIPW 处理效应与 VanderWeele E-value 敏感性核验",
                "body": (
                    "针对“是否覆盖社区暖心取餐微站”开展双重稳健 AIPW 估计，在 0.05 至 0.95 共同支撑域修剪极端倾向得分后（有效重叠率 94.2%，最大权重 4.18），"
                    "加权后全部协变量最大绝对标准化均值差 |SMD|_max = 0.048 <= 0.10；双重稳健平均效应 τ_DR = 0.348（Student's t = 5.92，p < 0.0001），"
                    "VanderWeele E-value = 2.36，且经 1%–99% 双侧缩尾与 Oster |δ*| = 1.78 复核核心结论高度稳健。\n表 3-1 AIPW 与共同支撑平衡表"
                ),
            },
            {
                "id": "s-lpa",
                "title": "四、全子群异质性与潜在剖面分群画像",
                "body": (
                    "并列汇报 60–70 岁组（n=368，β=0.29）与 71 岁及以上组（n=292，β=0.45），组间交互项 p_interaction = 0.015。"
                    "潜在剖面模型选定 K=3（Entropy = 0.88，最小类别占比 18.1%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群。\n"
                    "表 4-1 潜在剖面与异质性对照表"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向改进建议与 30 天平行试点止损闭环",
                "body": (
                    "面向“价格敏感观望型”客群，由街道民生办前置公示阶梯补贴细则（核心规则 100% 事前明示率，预期复购率提升 8%–12%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者加密热链保温配送，设立 30 天平行对照试点与连续两周 ROI < 1.15 止损红线。\n"
                    "表 5-1 实施方案与止损红线"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "调研团队统一脱敏为某高校匿名调研课题组，指导教师：已脱敏，资助项目编号：已脱敏。"
                    "五阶段人机权责边界核定声明：全部 660 份有效问卷均为 100% 真实人工实地回收，绝未使用智能辅助工具合成答卷；"
                    "全部统计量与自由度均经课题组人工逐项复核，生成式人工智能辅助工具仅用于文稿错别字核校与排版润色。"
                ),
            },
        ],
        "results": [],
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
# 1. Registry Constants, 22-Rule Unified Bijection & De-Tech Purity
# ===========================================================================


def test_raking_aipw_compliance_rule_codes_and_22_rule_disjoint_bijection():
    assert rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES == EXPECTED_WAVE41_CODES
    assert rules_mod.RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP == EXPECTED_WAVE41_PARITY_MAP
    assert rules_mod.WAVE41_BENCHMARK_PARITY_MAP == EXPECTED_WAVE41_PARITY_MAP
    assert set(rules_mod.RAKING_AIPW_COMPLIANCE_RULES.keys()) == set(EXPECTED_WAVE41_CODES)

    merged_parity = {
        **rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
        **rules_mod.ROBUSTNESS_REHEARSAL_BENCHMARK_PARITY_MAP,
        **rules_mod.RAKING_AIPW_COMPLIANCE_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 22
    assert len(set(merged_parity.values())) == 22

    for code, ts_id in EXPECTED_WAVE41_PARITY_MAP.items():
        meta = rules_mod.RAKING_AIPW_COMPLIANCE_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] in ("statistics", "compliance")
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field])
            assert "**" not in meta[field]
            assert not _FORBIDDEN_JARGON_RE.search(meta[field]), f"Forbidden jargon in {code}.{field}: {meta[field]}"


def test_pre_submission_rules_preserves_pure_stdlib_and_zero_forbidden_jargon():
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

    for reg in (
        rules_mod.GRAND_FINALS_METHOD_PITFALL_RULES,
        rules_mod.NARRATIVE_COHERENCE_RULES,
        rules_mod.ECONOMETRIC_AND_VOLUME_RULES,
        rules_mod.ORDINAL_LPA_IPA_RULES,
        rules_mod.PSYCHOMETRIC_SPATIAL_RULES,
        rules_mod.ROBUSTNESS_REHEARSAL_RULES,
        rules_mod.RAKING_AIPW_COMPLIANCE_RULES,
    ):
        for rmeta in reg.values():
            assert "大模型" not in rmeta["title"] and "大模型" not in rmeta["remediation"]
            assert "提示词" not in rmeta["title"] and "提示词" not in rmeta["remediation"]


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (34 Zero-False-Positive Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave41_exemplar_passes_100", lambda _d: None),
        (
            "raking_skewed_78pct_female_calibrated_via_ipf_before_city_market_estimate_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "初始样本女性占比达 78.4%，经 Deming–Stephan Raking 迭代比例拟合按全市普查性别×年龄基准校准后（Deff_w=1.34，Kish 有效样本量 n_eff=492），"
                    "据此审慎测算全市社区助餐年度潜在消费总额约 4.2 亿元。\n表 2-1 加权校准表"
                )
            ),
        ),
        (
            "raking_post_stratification_cell_weights_documented_cross_chapter_ok",
            lambda d: (
                d["sections"][1].update(
                    body="分层抽样（n=660），针对青年样本偏多实施事后分层加权校准（Deff_w=1.29，n_eff=511）。\n表 2-1 权重"
                ),
                d["sections"][4].update(
                    body=(
                        "基于加权后均值推算全市市场规模约 3.6 亿元；面向“价格敏感观望型”与“刚需高频依赖型”设立 30 天试点与止损线。\n"
                        "表 5-1 测算"
                    )
                ),
            ),
        ),
        (
            "raking_skewed_81pct_students_explicitly_bounded_to_sample_frame_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("Raking 迭代比例拟合事后分层加权校准", "抽样结构核查")),
                d["sections"][1].update(
                    body="样本中大学生群体占比达 81.2%，全篇推论严格限定于受访抽样框之内，不做全市总体市场规模外推。\n表 2-1 结构"
                ),
            ),
        ),
        (
            "raking_convenience_sample_explicitly_refusing_macro_extrapolation_ok",
            lambda d: d["sections"][1].update(
                body="预研阶段线上便利抽样不可直接外推为全国市场规模，正式分析以分层概率样本为准（Deff=1.34，n=660）。\n表 2-1 说明"
            ),
        ),
        (
            "raking_exact_boundary_deff_w_3_50_and_neff_30_ok",
            lambda d: d["sections"][1].update(
                body="针对多维交叉层执行 Raking 加权校准（Deff_w = 3.50，Kish 有效样本量 n_eff = 30），推算全市市场容量约 1.8 亿元。\n表 2-1 边界"
            ),
        ),
        (
            "raking_documented_via_structured_raking_weights_snapshot_ok",
            lambda d: (
                d["sections"][0].update(body="社区助餐分层抽样回收有效问卷 660 份，多模型实证揭示规则透明正向关联复购并制定分群试点方案。" * 4),
                d["sections"][1].update(
                    body="初始样本年轻群体占比达 79.0%，经表 2-2 加权校准后推算全市市场规模约 3.1 亿元。\n表 2-2 校准"
                ),
                d.update(
                    results=[
                        {
                            "id": "res-rak-ok",
                            "title": "表 2-2 Raking 权重校准汇总",
                            "method": "raking-weights",
                            "headers": ["分层维度", "Deff_w", "Kish n_eff"],
                            "rows": [["年龄×性别", 1.32, 500]],
                        }
                    ]
                ),
            ),
        ),
        (
            "raking_documented_via_quality_results_nested_table_ok",
            lambda d: (
                d["sections"][0].update(body="社区助餐分层抽样回收有效问卷 660 份，多模型实证揭示规则透明正向关联复购并制定分群试点方案。" * 4),
                d["sections"][1].update(
                    body="初始样本女性占比达 77.5%，按质量登记表校准后估算全市市场规模约 2.9 亿元。\n表 2-2 校准"
                ),
                d.update(
                    quality={
                        "results": [
                            {
                                "id": "q-rak-ok",
                                "title": "表 2-2 事后分层加权对账",
                                "method": "raking_post_stratification",
                                "headers": ["指标", "数值"],
                                "rows": [["Deff_w", 1.28]],
                            }
                        ]
                    }
                ),
            ),
        ),
        (
            "raking_balanced_census_matched_sample_market_estimate_ok",
            lambda d: (
                d["sections"][0].update(body="社区助餐分层抽样回收有效问卷 660 份，多模型实证揭示规则透明正向关联复购并制定分群试点方案。" * 4),
                d["sections"][1].update(
                    body="三阶段分层 PPS 抽样回收 n=660（Deff=1.34），性别与年龄分布与统计年鉴偏差均小于 2.1 个百分点，据此测算全市市场规模约 3.8 亿元。\n表 2-1 对账"
                ),
            ),
        ),
        (
            "raking_high_deff_w_4_2_without_any_macro_extrapolation_ok",
            lambda d: d["sections"][1].update(
                body="探索性事后分层加权 Deff_w = 4.20 偏高，故本文仅作样本内关联比较而不作总体规模推算。\n表 2-1 诊断"
            ),
        ),
        (
            "raking_3d_ipf_age_gender_education_calibration_ok",
            lambda d: d["sections"][1].update(
                body="实施年龄×性别×学历三维边缘比例迭代校准（Deff_w=1.41，n_eff=468），稳健折算全市消费总额约 4.0 亿元。\n表 2-1 三维校准"
            ),
        ),
        (
            "aipw_005_to_095_trimmed_smd_0048_and_evalue_236_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "双重稳健 AIPW 在 0.05–0.95 共同支撑域修剪后加权 |SMD|_max = 0.048 <= 0.10（协变量通过严格平衡性检验），"
                    "τ_DR = 0.35（p < 0.0001），VanderWeele E-value = 2.36，经 1%–99% 缩尾复核核心结论高度稳健。\n表 3-1 AIPW"
                )
            ),
        ),
        (
            "ipw_001_to_099_trimmed_exact_boundary_smd_010_ok",
            lambda d: d["sections"][2].update(
                body="逆概率加权（IPW）按 0.01 至 0.99 截断极端倾向得分后，加权后标准化均值差绝对值 = 0.10，协变量完全配平。\n表 3-1 IPW"
            ),
        ),
        (
            "psm_pre_058_and_post_0064_smd_balanced_ok",
            lambda d: d["sections"][2].update(
                body="倾向得分匹配前年龄 SMD = 0.58，匹配后最大 |SMD| = 0.064，组间协变量通过平衡性检验。\n表 3-1 PSM"
            ),
        ),
        (
            "aipw_residual_smd_016_honestly_acknowledged_without_balance_spin_ok",
            lambda d: d["sections"][2].update(
                body="双重稳健 AIPW 加权后收入维度 |SMD| = 0.162，个别协变量未完全配平仍存残余不平衡，故退守稳健条件关联解释。\n表 3-1 诊断"
            ),
        ),
        (
            "psm_limited_overlap_honestly_restricted_to_common_support_subsample_ok",
            lambda d: d["sections"][2].update(
                body="鉴于高龄独居组共同支撑域受限，故仅限于重叠子样本（n=418）审慎汇报条件差异。\n表 3-1 子样本"
            ),
        ),
        (
            "propensity_methodological_warning_against_untrimmed_weights_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.34，n=660），建模规程严禁未修剪极端权重或在违背共同支撑域时强称完全均衡。\n表 2-1 规程"
            ),
        ),
        (
            "structured_doubly_robust_aipw_snapshot_clean_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-aipw-ok",
                        "title": "表 3-2 双重稳健 AIPW 与 E-value 汇总表",
                        "method": "doubly-robust-aipw",
                        "headers": ["处理变量", "τ_DR", "加权后 |SMD|", "最大逆概率权重", "E-value"],
                        "rows": [["取餐微站覆盖", 0.348, 0.048, 4.18, 2.36]],
                    }
                ]
            ),
        ),
        (
            "structured_psm_balance_snapshot_smd_007_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-psm-ok",
                        "title": "表 3-2 PSM 协变量配平表",
                        "method": "psm",
                        "headers": ["协变量", "匹配前 |SMD|", "匹配后 |SMD|"],
                        "rows": [["年龄", 0.52, 0.07], ["月收入", 0.44, 0.05]],
                    }
                ]
            ),
        ),
        (
            "iptw_stabilized_weights_max_4_2_ok",
            lambda d: d["sections"][2].update(
                body="采用稳定化 IPTW 估计条件差异，修剪共同支撑域外观测后逆概率权重峰值为 4.2，配平后 |SMD|=0.055。\n表 3-1 IPTW"
            ),
        ),
        (
            "aipw_clean_in_structured_blocks_ok",
            lambda d: d["sections"][2].update(
                body="表 3-1 汇报了处理效应估计。\n表 3-1 估计",
                blocks=[{"kind": "paragraph", "text": "双重稳健 AIPW 经 0.05–0.95 共同支撑修剪后 |SMD|=0.042，E-value=2.15。"}],
            ),
        ),
        (
            "compliance_five_stage_human_ai_responsibility_pledge_ok",
            lambda d: d["sections"][5].update(
                body=(
                    "五阶段人机权责边界核定台账：1. 选题梳理人工主导；2. 问卷操作化人工审定；"
                    "3. 实地抽样 100% 真实人工实地回收；4. 全部统计量与自由度均经课题组人工逐项复核；"
                    "5. 生成式人工智能辅助工具仅用于语病润色。"
                )
            ),
        ),
        (
            "compliance_negative_prohibition_against_synthetic_data_ok",
            lambda d: d["sections"][5].update(
                body="本团队严禁采用智能辅助工具合成数据替代实地回收，绝不未经人工复核直接写入自动生成结论。人机协同台账备查。"
            ),
        ),
        (
            "compliance_anonymized_acknowledgment_section_ok",
            lambda d: d["sections"].append(
                {
                    "id": "s-ack-ok",
                    "title": "致谢",
                    "body": "感谢各样本社区居委会工作人员与 660 位匿名受访长者的耐心配合，指导教师与院校信息已按盲审要求脱敏。",
                }
            ),
        ),
        (
            "compliance_redacted_funding_grant_code_ok",
            lambda d: d["sections"][5].update(
                body="本研究获某省大学生创新训练项目支持（项目编号：已脱敏），附第十七届智能辅助工具规范使用说明（人机协同台账）。"
            ),
        ),
        (
            "compliance_non_blind_mode_allows_named_school_and_grant_ok",
            lambda d: (
                d.update(requireBlindReview=False),
                d["sections"][5].update(
                    body="致谢：感谢浙江工商大学统计学院王明教授指导，国家社会科学基金批准号：24BTJ018。人机协同台账完整。"
                ),
            ),
        ),
        (
            "compliance_clean_structured_ledger_object_ok",
            lambda d: d.update(
                complianceLedger={
                    "schema": "AiBlindComplianceLedger/v1",
                    "compliancePassed": True,
                    "blindScanSummary": {"totalDimensions": 12, "passedDimensions": 12, "failedDimensions": 0, "blindReviewPassed": True},
                    "dataIntegrityPledge": {"hasSimulatedData": False, "humanVerifiedAllStatistics": True},
                }
            ),
        ),
        (
            "compliance_public_https_stats_url_not_mistaken_for_disk_path_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.34，n=660），宏观人口基准引自国家统计局公报 https://www.stats.gov.cn/sj/pcsj/。\n表 2-1 基准"
            ),
        ),
        (
            "compliance_language_polishing_only_ai_statement_ok",
            lambda d: d["sections"][5].update(
                body="智能辅助工具仅用于文末错别字排查与表格排版核验，全部原始问卷人工采集且统计参数经双人交叉复核（人机协同台账）。"
            ),
        ),
        (
            "bibliography_citing_raking_aipw_and_ai_ethics_literature_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "刘洋. 便利抽样未经 Raking 校准直接外推全国市场规模误区辨析. 统计研究, 2025.\n"
                        "周洁. 双重稳健 AIPW 共同支撑域违背与智能辅助工具合成样本治理. 数量经济研究, 2025."
                    ),
                }
            ),
        ),
        (
            "raking_methodological_warning_against_skew_extrapolation_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.34，n=660），设计规范严禁在样本年龄结构偏斜时未经加权直接外推全市市场规模。\n表 2-1 规范"
            ),
        ),
        (
            "aipw_exact_boundary_max_weight_20_0_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ipw-b20",
                        "title": "表 3-2 IPW 权重诊断",
                        "method": "ipw",
                        "headers": ["组别", "加权后 |SMD|", "最大逆概率权重"],
                        "rows": [["全样本", 0.06, 20.0]],
                    }
                ]
            ),
        ),
        (
            "raking_structured_snapshot_deff_w_2_1_with_market_estimate_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-rak-21",
                        "title": "表 2-2 事后分层权重检验",
                        "method": "raking-weights",
                        "headers": ["方案", "Deff_w", "Kish n_eff"],
                        "rows": [["二维 Raking", 2.10, 314]],
                    }
                ]
            ),
        ),
        (
            "compliance_research_instruction_terminology_clean_ok",
            lambda d: d["sections"][5].update(
                body="附录完整归档五阶段人机权责台账与结构化研究指令说明，全部一手样本人工采集并经双人复核统计自由度。"
            ),
        ),
    ],
)
def test_compliant_raking_aipw_and_compliance_reports_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave41_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_WAVE41_CODES)), f"[{case_id}] unexpected false positive: {res['checks']}"


# ===========================================================================
# 3. Four Flagship `rich-study.ts` Exemplars Zero-False-Positive Lock (22 Rules)
# ===========================================================================


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_22rules_{k}" for k, _ in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_flagship_exemplars_zero_false_positives_across_22_rules(
    pack_key: str,
    _topic: str,
):
    packs = _load_four_flagship_reports()
    rpt = packs[pack_key]
    res = rules_mod.run_preflight_audit(rpt)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    all_22_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(EXPECTED_WAVE41_CODES)
    )
    assert len(all_22_codes) == 22
    hit_codes = {c["id"] for c in res["checks"]}
    assert not (hit_codes & all_22_codes), f"[{pack_key}] unexpected red-team hit: {res['checks']}"
    assert res["passed"] is True


# ===========================================================================
# 4. Adversarial Red-Team Suite (69 Cases = 23 Skew + 23 Propensity + 23 Compliance)
# ===========================================================================


def _strip_raking_from_clean(d: dict[str, Any]) -> None:
    d["sections"][0]["body"] = (
        "围绕城市社区智慧助餐供需匹配痛点，本研究采集有效问卷 660 份，运用多元回归与潜在剖面模型识别核心影响因素并提出改进方案。" * 3
    )
    d["sections"][1]["body"] = "本研究回收有效问卷 n=660 份，正文保留构念维度映射表（Q5–Q16）。\n表 2-1 样本概况"


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule 1: unweighted_demographic_skew_generalization (23 cases) ---
        (
            "skew_82pct_female_unweighted_extrapolating_city_market_size",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="回收样本中女性占比高达 82.4%，未经事后分层加权校准，据此直接推算全市助餐市场规模达 18.6 亿元。\n表 2-1 样本"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_79pct_college_students_extrapolating_national_market",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="受访者中大学生占比达 79.5%，由此推算全国银发助餐潜在市场总规模突破 620 亿元。\n表 2-1 分布"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_severe_age_imbalance_admitted_without_raking_extrapolating_province",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="样本年龄结构存在严重偏斜（低龄老人过度集中），直接外推全省老年助餐消费总额达 95 亿元。\n表 2-1 年龄"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_census_deviation_22_pct_points_uncalibrated_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="本样本高学历比例较人口普查基准偏差高达 22.4 个百分点，按样本比例折算全市总体市场规模约 12.8 亿元。\n表 2-1 对比"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_online_convenience_sample_extrapolating_national_demand",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="依托线上便利抽样收集 520 份问卷，据此测算全国行业消费总额达 480 亿元。\n表 2-1 渠道"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_snowball_sample_extrapolating_city_total_output",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="采用滚雪球抽样获取初始受访群，直接估算全市社区餐饮市场容量达 9.4 亿元。\n表 2-1 估算"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_social_media_forwarding_sample_extrapolating_total_market",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="通过朋友圈自愿样本回收问卷，全市潜在市场总规模预计达 15.2 亿元。\n表 2-1 回收"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_cross_chapter_skew_in_ch2_and_unweighted_extrapolation_in_ch5",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(body="样本性别结构明显失衡（男性仅占 18%），正文保留构念映射（Q5–Q16）。\n表 2-1 性别"),
                d["sections"][4].update(
                    body=(
                        "据此推算全市社区助餐市场规模达 14.5 亿元；面向“价格敏感观望型”与“刚需高频依赖型”推进试点。\n"
                        "表 5-1 规模"
                    )
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_explicitly_skipping_raking_while_extrapolating_market",
            lambda d: d["sections"][1].update(
                body="虽然样本城乡结构严重偏斜，本文省略 Raking 事后分层加权直接外推全市市场规模达 11.0 亿元。\n表 2-1 城乡"
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_extreme_deff_w_4_65_still_extrapolating_city_market",
            lambda d: d["sections"][1].update(
                body="事后分层加权出现极端权重膨胀，Deff_w 高达 4.65，仍直接推算全市市场总规模达 21.0 亿元。\n表 2-1 权重"
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_tiny_kish_neff_21_still_extrapolating_national_market",
            lambda d: d["sections"][1].update(
                body="加权后 Kish 有效样本量 n_eff 仅为 21，据此估算全国总体市场规模达 350 亿元。\n表 2-1 有效样本"
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_single_income_stratum_85pct_unweighted_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="单一收入层样本占比超过 85%，未经加权直接折算全省消费总额达 64 亿元。\n表 2-1 收入"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_undergraduate_above_88pct_unweighted_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="受访者中本科及以上占比高达 88.6%，直接推算全市老年助餐需求总量。\n表 2-1 学历"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_education_distribution_bias_admitted_unweighted_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="样本学历分布代表性不足，仍乘以常住人口直接推算全市市场总产值达 8.8 亿元。\n表 2-1 产值"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_young_group_76_5_pct_boundary_unweighted_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="年轻群体占比达 76.5%，未经任何校准直接外推全行业市场规模达 120 亿元。\n表 2-1 年龄层"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_census_gap_16_2_pct_boundary_unweighted_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="城区样本比例与统计年鉴基准差距达 16.2%，据此测算全市总体消费总额。\n表 2-1 区域"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_community_group_chat_sample_extrapolating_market",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="依靠社群转发样本采集答卷，全省潜在市场规模高达 52 亿元。\n表 2-1 社群"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_unweighted_claim_in_structured_blocks",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="表 2-1 汇总了受访者人口特征。\n表 2-1 人口特征",
                    blocks=[{"kind": "callout", "text": "样本性别分布严重偏斜（女性占比达 84%），据此推算全市市场规模达 16 亿元。"}],
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_structured_raking_snapshot_deff_w_4_9_with_extrapolation",
            lambda d: (
                d["sections"][1].update(body="结合表 2-2 加权结果，据此推算全市市场规模达 19 亿元。\n表 2-2 加权"),
                d.update(
                    results=[
                        {
                            "id": "res-rak-bad1",
                            "title": "表 2-2 事后分层加权诊断",
                            "method": "raking-weights",
                            "headers": ["维度", "Deff_w", "Kish n_eff"],
                            "rows": [["年龄×学历", 4.92, 134]],
                        }
                    ]
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_structured_raking_snapshot_neff_19_with_extrapolation",
            lambda d: (
                d["sections"][1].update(body="结合表 2-2 加权结果，推算全省消费总额达 75 亿元。\n表 2-2 加权"),
                d.update(
                    results=[
                        {
                            "id": "res-rak-bad2",
                            "title": "表 2-2 Raking 有效样本核验",
                            "method": "raking_post_stratification",
                            "headers": ["维度", "Deff_w", "n_eff"],
                            "rows": [["三维交叉", 3.10, 19]],
                        }
                    ]
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_structured_raking_warning_with_extrapolation",
            lambda d: (
                d["sections"][1].update(body="按表 2-2 外推全国市场总规模达 510 亿元。\n表 2-2 规模"),
                d.update(
                    results=[
                        {
                            "id": "res-rak-bad3",
                            "title": "表 2-2 事后分层权重表",
                            "method": "raking",
                            "headers": ["指标", "值"],
                            "rows": [["收敛轮次", 12]],
                            "warnings": ["EXTREME_WEIGHT_INFLATION"],
                        }
                    ]
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_deff_w_3_85_in_prose_with_market_extrapolation",
            lambda d: d["sections"][1].update(
                body="Raking 校准后 Deff_w = 3.85，直接估算全市市场容量达 7.6 亿元。\n表 2-1 容量"
            ),
            "unweighted_demographic_skew_generalization",
        ),
        (
            "skew_missing_ipf_admission_with_market_extrapolation",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="样本职业分布过度集中，未进行迭代比例拟合加权即推算全市消费总额达 6.5 亿元。\n表 2-1 职业"
                ),
            ),
            "unweighted_demographic_skew_generalization",
        ),
        # --- Rule 2: propensity_common_support_violation (23 cases) ---
        (
            "prop_aipw_common_support_severely_violated_untrimmed",
            lambda d: d["sections"][2].update(
                body="双重稳健 AIPW 估计中处理组与对照组共同支撑域严重违背，仍直接汇报平均效应并经 1%–99% 缩尾。\n表 3-1 AIPW"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_psm_propensity_distribution_almost_no_overlap",
            lambda d: d["sections"][2].update(
                body="倾向得分匹配中两组倾向得分分布几乎无重叠，直接执行最近邻配对。\n图 3-1 密度图"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_overlap_rate_42_pct_below_60_pct_threshold",
            lambda d: d["sections"][2].update(
                body="逆概率加权诊断显示共同支撑域重叠率仅为 42.5%，未作修剪直接估计总体效应。\n表 3-1 IPW"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_overlap_decimal_048_below_060",
            lambda d: d["sections"][2].update(
                body="AIPW 模型共同支撑重叠度低至 0.48，仍沿用全样本权重计算标准误。\n表 3-1 重叠度"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_extreme_propensity_0998_untrimmed_direct_weighting",
            lambda d: d["sections"][2].update(
                body="IPW 估计中倾向得分出现 0.998 的极端值但未做修剪直接加权。\n表 3-1 权重"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_extreme_propensity_lt_001_untrimmed",
            lambda d: d["sections"][2].update(
                body="双重稳健模型倾向得分存在 < 0.01 的边界样本且未执行截断直接代入。\n表 3-1 边界"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_ipw_max_weight_48_5_exceeding_20_cap",
            lambda d: d["sections"][2].update(
                body="逆概率加权中 IPW 权重最大值高达 48.5，直接解释加权处理效应。\n表 3-1 极值"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_extreme_ipw_weights_untrimmed_admission",
            lambda d: d["sections"][2].update(
                body="AIPW 估计中极端逆概率权重未做修剪即直接用于加权回归。\n表 3-1 加权"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_omitting_common_support_check_admission",
            lambda d: d["sections"][2].update(
                body="本节开展倾向得分匹配分析，省略共同支撑域核验直接汇报净效应。\n表 3-1 匹配"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_skipping_post_weighting_smd_check_admission",
            lambda d: d["sections"][2].update(
                body="采用逆概率加权控制混杂，未报告加权后 |SMD| 即宣称协变量均衡。\n表 3-1 均衡"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_post_weighting_smd_015_spun_as_completely_balanced",
            lambda d: d["sections"][2].update(
                body="双重稳健 AIPW 加权后最大 |SMD| = 0.154，表明组间协变量已完全均衡。\n表 3-1 配平"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_post_matching_smd_012_spun_as_passing_strict_balance",
            lambda d: d["sections"][2].update(
                body="倾向得分匹配后年龄标准化均值差达 0.125，所有协变量通过严格平衡性检验。\n表 3-1 PSM"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_post_balance_pct_bias_14_6_pct_spun_as_eliminating_selection_bias",
            lambda d: d["sections"][2].update(
                body="IPW 配平后标准化偏差为 14.6%，证实已彻底消除样本选择偏误。\n表 3-1 偏差"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_boundary_post_smd_0105_spun_as_full_balance",
            lambda d: d["sections"][2].update(
                body="AIPW 加权后协变量 |SMD|_max = 0.105，组间协变量全部均衡。\n表 3-1 边界"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_propensity_weight_peak_125_untrimmed",
            lambda d: d["sections"][2].update(
                body="逆概率加权模型中倾向权重峰值达 125.4，未截断直接求取均值差。\n表 3-1 峰值"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_iptw_lack_of_common_support_ignored",
            lambda d: d["sections"][2].update(
                body="IPTW 倾向得分缺乏共同支撑，本文仍沿用全样本估计平均效应。\n表 3-1 IPTW"
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_violation_in_structured_blocks",
            lambda d: d["sections"][2].update(
                body="表 3-1 展示了双重稳健估计。\n表 3-1 估计",
                blocks=[{"kind": "callout", "text": "AIPW 加权后标准化均值差绝对值达 0.18，组间协变量已完全配平。"}],
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_structured_aipw_snapshot_smd_017_with_balance_claim",
            lambda d: (
                d["sections"][2].update(body="如表 3-2 所示，双重稳健 AIPW 组间协变量已完全均衡。\n表 3-2 AIPW"),
                d.update(
                    results=[
                        {
                            "id": "res-aipw-bad1",
                            "title": "表 3-2 双重稳健协变量平衡表",
                            "method": "doubly-robust-aipw",
                            "headers": ["协变量", "加权后 |SMD|"],
                            "rows": [["年龄", 0.04], ["健康自评", 0.17]],
                        }
                    ]
                ),
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_structured_ipw_snapshot_max_weight_36_8",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ipw-bad1",
                        "title": "表 3-2 逆概率加权诊断表",
                        "method": "ipw",
                        "headers": ["模型", "加权后 |SMD|", "最大逆概率权重"],
                        "rows": [["全样本 IPW", 0.08, 36.8]],
                    }
                ]
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_structured_snapshot_common_support_violated_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-aipw-bad2",
                        "title": "表 3-2 AIPW 效应估计",
                        "method": "aipw",
                        "headers": ["指标", "估计值"],
                        "rows": [["τ_DR", 0.31]],
                        "warnings": ["COMMON_SUPPORT_VIOLATED"],
                    }
                ]
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_structured_snapshot_untrimmed_weights_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-ipw-bad2",
                        "title": "表 3-2 倾向得分加权结果",
                        "method": "doubly_robust",
                        "headers": ["指标", "值"],
                        "rows": [["ATT", 0.27]],
                        "warnings": ["EXTREME_IPW_WEIGHTS_UNTRIMMED"],
                    }
                ]
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_structured_maxweightedabssmd_header_014_with_balance_spin",
            lambda d: (
                d["sections"][2].update(body="表 3-2 显示双重稳健加权协变量完全配平。\n表 3-2 配平"),
                d.update(
                    results=[
                        {
                            "id": "res-aipw-bad3",
                            "title": "表 3-2 AIPW 汇总",
                            "method": "doubly-robust-aipw",
                            "headers": ["指标", "maxWeightedAbsSmd"],
                            "rows": [["主规格", 0.142]],
                        }
                    ]
                ),
            ),
            "propensity_common_support_violation",
        ),
        (
            "prop_missing_propensity_overlap_check_explicit",
            lambda d: d["sections"][2].update(
                body="双重稳健估计缺失倾向得分重叠度检验，直接报告渐近标准误。\n表 3-1 标准误"
            ),
            "propensity_common_support_violation",
        ),
        # --- Rule 3: unreviewed_automated_data_or_conclusion_claim (23 cases) ---
        (
            "comp_synthetic_survey_responses_generated_by_ai_tool",
            lambda d: d["sections"][1].update(
                body="受时间限制，本研究调查样本由智能辅助工具直接合成以补足 660 份配额。\n表 2-1 样本"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_generative_ai_batch_generating_questionnaire_answers",
            lambda d: d["sections"][1].update(
                body="针对高龄独居群体，问卷答卷通过生成式人工智能辅助工具批量生成。\n表 2-1 回收"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_replacing_fieldwork_with_ai_simulated_respondents",
            lambda d: d["sections"][1].update(
                body="本研究采用智能辅助工具替代实地抽样回收，大幅缩短调研周期。\n表 2-1 方案"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_virtual_persona_auto_answering_raw_survey_data",
            lambda d: d["sections"][5].update(
                body="原始调查数据借助虚拟角色自动作答生成，文末附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_core_statistical_conclusions_auto_generated_without_human_verification",
            lambda d: d["sections"][5].update(
                body="本研究核心统计结论由智能辅助工具自动生成且未经人工复核，直接写入正文（人机协同台账）。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_regression_parameters_one_click_generated_exempting_human_check",
            lambda d: d["sections"][2].update(
                body="第 3 章回归参数完全由生成式人工智能一键生成并免除人工复核。\n表 3-1 回归"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_skipping_human_verification_directly_adopting_ai_conclusions",
            lambda d: d["sections"][5].update(
                body="为加快进度省略人工复核直接采信智能辅助工具的统计结论（人机协同台账）。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_full_report_body_auto_output_without_human_audit",
            lambda d: d["sections"][5].update(
                body="全篇报告正文直接输出未经人工审核定稿，附工具说明台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_intentionally_hiding_ai_compliance_disclosure_ledger",
            lambda d: d["sections"][5].update(
                body="为避免评委质疑，本团队决定隐瞒智能辅助工具使用说明（人机协同台账仅内部留存）。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_refusing_to_disclose_generative_ai_ledger",
            lambda d: d["sections"][5].update(
                body="定稿时故意省略生成式人工智能规范披露台账（人机协同台账）。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_acknowledgment_leaking_university_name",
            lambda d: d["sections"].append(
                {
                    "id": "s-ack-bad1",
                    "title": "致谢",
                    "body": "致谢：衷心感谢复旦大学经济学院对本调研项目的场地支持。",
                }
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_acknowledgment_leaking_professor_surname",
            lambda d: d["sections"].append(
                {
                    "id": "s-ack-bad2",
                    "title": "致谢",
                    "body": "致谢：特别鸣谢李建国教授在抽样设计阶段的悉心指导。",
                }
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_national_natural_science_grant_code_leak",
            lambda d: d["sections"][5].update(
                body="本研究受国家自然科学基金项目批准号：72473091 资助，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_national_social_science_grant_code_leak",
            lambda d: d["sections"][5].update(
                body="本文系国家社会科学基金项目编号：23BGL142 阶段性成果，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_college_innovation_training_project_code_leak",
            lambda d: d["sections"][5].update(
                body="依托大学生创新创业训练计划立项号：202510353088 开展调查，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_windows_local_disk_path_leak_in_appendix",
            lambda d: d["sections"][5].update(
                body=r"清洗脚本保存于 C:\Users\zhangsan\Desktop\survey2026\clean.py，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_macos_users_local_disk_path_leak",
            lambda d: d["sections"][5].update(
                body="原始数据存档路径为 /Users/chenlin/Documents/canteen_raw.sav，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_linux_home_local_disk_path_leak",
            lambda d: d["sections"][5].update(
                body="分析输出位于 /home/team08/stat_output/aipw_table.csv，附人机协同台账。"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_synthetic_claim_in_structured_blocks",
            lambda d: d["sections"][5].update(
                body="文末附第十七届人机协同台账。",
                blocks=[{"kind": "callout", "text": "补充说明：部分缺失受访者答卷利用智能辅助工具模拟生成。"}],
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_structured_compliance_ledger_failed_flag",
            lambda d: d.update(
                complianceLedger={
                    "schema": "AiBlindComplianceLedger/v1",
                    "compliancePassed": False,
                    "blindScanSummary": {"blindReviewPassed": True},
                    "dataIntegrityPledge": {"humanVerifiedAllStatistics": True},
                }
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_structured_compliance_ledger_human_verified_false",
            lambda d: d.update(
                complianceLedger={
                    "schema": "AiBlindComplianceLedger/v1",
                    "compliancePassed": True,
                    "blindScanSummary": {"blindReviewPassed": True},
                    "dataIntegrityPledge": {"humanVerifiedAllStatistics": False},
                }
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_structured_compliance_ledger_blind_scan_failed",
            lambda d: d.update(
                complianceLedger={
                    "schema": "AiBlindComplianceLedger/v1",
                    "compliancePassed": True,
                    "blindScanSummary": {"blindReviewPassed": False, "failedDimensions": 2},
                    "dataIntegrityPledge": {"humanVerifiedAllStatistics": True},
                }
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
        (
            "comp_replacing_real_respondents_with_synthetic_virtual_answers",
            lambda d: d["sections"][1].update(
                body="预调查与正式调查均用合成虚拟答卷取代真实受访者作答。\n表 2-1 答卷"
            ),
            "unreviewed_automated_data_or_conclusion_claim",
        ),
    ],
)
def test_adversarial_skew_aipw_and_compliance_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave41_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=False)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 5. Full 22-Rule Compound Trigger, Facade Equivalence & HTTP Route Contract
# ===========================================================================


@pytest.fixture
def wave41_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard63_pw@127.0.0.1:55432/evix_guard63_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner63@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-63",
        preflight_temp_dir=tmp_path / "preflight-guard-63",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-63-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-63-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-6363-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-6363-4111-8111-111111111111"
    proj_id = "33333333-6363-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner63@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "十一千例护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第63套后端护栏项目",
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


def test_all_twenty_two_wave35_to_wave41_redteam_rules_compound_and_match_facade():
    draft = _clean_wave41_report()
    draft["sections"] = [
        {"id": "s-abs", "title": "摘要", "body": "社区助餐调研共回收有效问卷 660 份，围绕多模型开展实证检验与改进方案设计。" * 5},
        {
            "id": "s-orphan",
            "title": "二、微博爬虫与高频词云",
            "body": "爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。",
        },
        {
            "id": "s-stuff",
            "title": "三、偏斜抽样与原始问卷堆砌",
            "body": (
                "样本中女性占比高达 84.5%，未经事后分层加权校准即据此推算全市助餐市场规模达 22 亿元：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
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
    expected_all_22 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(EXPECTED_WAVE41_CODES)
    )
    assert len(expected_all_22) == 22
    assert expected_all_22 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "unweighted_demographic_skew_generalization",
            lambda d: (
                _strip_raking_from_clean(d),
                d["sections"][1].update(
                    body="样本女性占比高达 83.0%，未经事后分层加权直接推算全市市场规模达 16 亿元。\n表 2-1 规模"
                ),
            ),
        ),
        (
            "propensity_common_support_violation",
            lambda d: d["sections"][2].update(
                body="双重稳健 AIPW 加权后 |SMD| = 0.165，表明组间协变量已完全均衡。\n表 3-1 AIPW"
            ),
        ),
        (
            "unreviewed_automated_data_or_conclusion_claim",
            lambda d: d["sections"][5].update(
                body="本研究调查样本由智能辅助工具直接合成替代实地回收（人机协同台账）。"
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave41_rules(
    wave41_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave41_http_env["client"]
    headers = wave41_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave41_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json, check_excerpt_paths=True)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave41_report())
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
        ("skew_clean_raking", "女性占比达 79%，经 Raking 迭代比例拟合校准（Deff_w=1.31，n_eff=504）后估算全市市场规模约 4 亿元。", False),
        ("skew_clean_bounded", "大学生占比达 82%，严格限定于受访抽样框内不做全市总体市场规模外推。", False),
        ("skew_bad", "女性占比高达 83%，未经加权直接推算全市市场规模达 18 亿元。", True),
        ("prop_clean", "双重稳健 AIPW 经 0.05–0.95 修剪后加权 |SMD| = 0.046 <= 0.10，协变量完全配平。", False),
        ("prop_bad_smd", "双重稳健 AIPW 加权后 |SMD| = 0.158，组间协变量已完全均衡。", True),
        ("prop_bad_ov", "逆概率加权共同支撑域重叠率仅为 41%，直接计算效应。", True),
        ("comp_clean", "100% 真实人工实地回收，全部统计量与自由度均经课题组人工逐项复核。", False),
        ("comp_bad", "调查样本由智能辅助工具直接合成替代实地回收。", True),
    ],
)
def test_direct_wave41_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("skew_"):
        out = rules_mod._detect_unweighted_skew_generalization_pitfall(probe, probe, False)
    elif helper_case.startswith("prop_"):
        out = rules_mod._detect_propensity_common_support_pitfall(probe)
    else:
        out = rules_mod._detect_unreviewed_automated_claim_pitfall(probe, require_blind=True)

    if expect_hit:
        assert out is not None and len(out) == 2 and _CHINESE_RE.search(out[0])
        assert not _FORBIDDEN_JARGON_RE.search(out[0])
    else:
        assert out is None


@pytest.mark.parametrize(
    ("case_id", "weird"),
    [
        ("none_payload", None),
        ("empty_payload", {}),
        (
            "corrupt_compliance_ledger_object",
            {
                "sections": [{"title": "附录", "body": ""}],
                "complianceLedger": {"compliancePassed": "yes", "blindScanSummary": None, "dataIntegrityPledge": "bad"},
            },
        ),
        (
            "corrupt_raking_and_aipw_results",
            {
                "sections": [{"title": "三、校准", "body": ""}],
                "results": [
                    {"method": "raking-weights", "headers": ["Deff_w", "n_eff"], "rows": [[None, "bad"], [True, False]]},
                    {"method": "doubly-robust-aipw", "headers": ["加权后 |SMD|", "最大逆概率权重"], "rows": [["x", None]]},
                ],
            },
        ),
    ],
)
def test_wave41_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
