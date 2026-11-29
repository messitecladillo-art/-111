"""Permanent CI guard #75 (CI-BE-75): Four-Way Mediation-Interaction, Synthetic Control & Chapter/Table Density Red-Team Guard (Wave 44).

Locks down the 3 Grand-Finals anti-fabrication red-team interceptors (#29-#31) added in Wave 44 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), completing the **31-rule** cross-stack
anti-fabrication red-team matrix (`85/85` 6-advisor bijection, `SECTION_CHECKS = 45`):
1. `mediation_interaction_ignored_or_proportion_over_100pct` <-> `fourway_mediation_and_proportion_verified`:
   - Catches mediation shares > 100% (`135%`, `PAI = 128%`, `ab/c = 1.42`) or negative shares /
     opposite-sign suppression falsely spun as "full/partial mediation", as well as significant
     exposure x mediator (`X*M`) interaction where VanderWeele four-way decomposition
     (`CDE + INT_ref + INT_med + PIE`) is ignored/refused in favor of naive non-interactive `ab`;
   - Preserves complete VanderWeele four-way decompositions, non-significant `X*M` Bootstrap `ab`
     mediations (`<= 100%`), and honest Wen-Ye inconsistent-mediation / suppression disclosures
     reporting `|ab/c'|` without claiming full mediation.
2. `synthetic_control_pre_fit_poor_or_extrapolation_convex_hull` <-> `synthetic_control_convex_and_placebo_verified`:
   - Catches Abadie Synthetic Control (`SCM`) claims with convex-hull violations / negative or
     non-simplex donor weights, poor pre-intervention fit (`pre-RMSPE` excessive or `post/pre RMSPE`
     <= 1.05 spun as causal), missing in-space placebo permutation rank tests, or `p_placebo >= 0.10`
     spun as statistically significant causal policy effects;
   - Preserves convex-simplex (`w >= 0`, `sum = 1`) SCM designs with tight pre-fit and
     `p_placebo < 0.10`, honest retreats when identification fails, future-research outlook mentions,
     and Supply Chain Management (`供应链管理 SCM`) terminology.
3. `front_heavy_intro_starving_empirical_and_action_chapters` <-> `chapter_budget_and_table_prose_balanced`:
   - Catches front-heavy 17th-edition main bodies where Intro/Background/Literature exceeds `38%`
     while Empirical Modeling + Action Recommendations total `< 20%`, as well as single main-body
     sections stacking `>= 3` consecutive statistical tables with zero analytical prose ("堆表无述");
   - Preserves golden 65-page chapter allocations (`intro <= 38%` or `empirical + action >= 20%`),
     tables interwoven with `>= 18` chars of analytical prose, `<= 2` paired tables followed by
     joint commentary, inline prose cross-references (`由表 4-1、表 4-2 与表 4-3 可知`), and archival
     appendices.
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
EXPECTED_WAVE44_CODES = (
    "mediation_interaction_ignored_or_proportion_over_100pct",
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
    "front_heavy_intro_starving_empirical_and_action_chapters",
)
EXPECTED_WAVE44_PARITY_MAP = {
    "mediation_interaction_ignored_or_proportion_over_100pct": "fourway_mediation_and_proportion_verified",
    "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull": "synthetic_control_convex_and_placebo_verified",
    "front_heavy_intro_starving_empirical_and_action_chapters": "chapter_budget_and_table_prose_balanced",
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
    r"Traceback \(most recent call last\)|[A-Za-z]:\\Users\\|/home/[a-z0-9_-]+/",
    re.IGNORECASE,
)


def _assert_audit_hygiene(audit: dict[str, Any], *, check_excerpt_paths: bool = True) -> None:
    assert audit["ok"] is True
    assert isinstance(audit["score"], int) and 0 <= audit["score"] <= 100
    for chk in audit["checks"]:
        keys = ("title", "message", "sectionTitle", "excerpt") if check_excerpt_paths else ("title", "message", "sectionTitle")
        for key in keys:
            txt = str(chk.get(key) or "")
            if not txt:
                continue
            assert not _FORBIDDEN_BRACKETS_RE.search(txt), f"Forbidden bracket in {key}: {txt}"
            assert "**" not in txt, f"Markdown bold leak in {key}: {txt}"
            assert not _ZERO_P_RE.search(txt), f"p=0.000 leak in {key}: {txt}"
            assert not _HEX_COLOR_RE.search(txt), f"Raw hex leak in {key}: {txt}"
            assert not _FORBIDDEN_JARGON_RE.search(txt), f"Internal jargon leak in {key}: {txt}"
            if check_excerpt_paths:
                assert not _TRACEBACK_OR_PATH_RE.search(txt), f"Host path or traceback in {key}: {txt}"


def _clean_wave44_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧助餐专席试点效应与老年人持续复购机制，本研究衔接半结构化深访（双人编码 Cohen's κ = 0.87）设计三十二题条件跳转问卷；"
        "经小样本预调查（发放 52 份，有效预试样本 n = 48，全量独立封存）纯化题项后，按三阶段分层 PPS 抽样正式发放 712 份，"
        "四级质控后保留有效总样本 n = 660 份（其中实际体验者子样本 n = 520 份，观望者 140 份；总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。"
        "综合运用 VanderWeele 四向中介—交互效应分解（联立检验体验×满意度交互项 θ3 = 0.168、p = 0.004，分解得受控直接效应 CDE = 0.218、"
        "参考交互效应 INT_ref = 0.044、中介交互效应 INT_med = 0.058、纯间接效应 PIE = 0.132，总效应 TE = 0.452，总间接占比 PAI = 42.0%）、"
        "Abadie 合成控制法 SCM（14 个对照街道凸单纯形非负权重匹配，处理单元位于捐赠池凸包内部，干预前 pre-RMSPE = 0.029，前后误差比 R_RMSPE = 4.92，"
        "全捐赠池空间安慰剂排位概率 p_placebo = 0.0667 < 0.10，试点净提升 τ_SCM = 0.286）及九自变量 OLS 回归（调整 R² = 0.562），"
        "面向三类潜在剖面客群制定带预算上限与止损红线的 30 天平行对照试点方案。"
    )
    payload: dict[str, Any] = {
        "title": "四向交互分解与合成控制准实验：社区智慧助餐试点净效应与复购机制调查",
        "subtitle": "基于 660 份分层样本、VanderWeele 四向效应分解与 Abadie 合成控制的实证检验",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 58,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-intro",
                "title": "一、绪论与文献综述",
                "body": (
                    "老龄化背景下社区助餐专席补贴的微观传导机制与街道级试点净效应亟待科学识别。"
                    "既有文献多采用无交互线性乘积或横截面单差比较，难以剥离体验与满意度的协同交互及试点选择偏误。\n"
                    "图 1-1 研究技术路线与篇章配比架构图"
                ),
            },
            {
                "id": "s-design",
                "title": "二、深访构念映射、预调查隔离与正式抽样质量控制",
                "body": (
                    "R01–R04 深访三级编码（Cohen's κ = 0.87）将四项主轴范畴一对一映射至正式问卷题项 Q5–Q18；"
                    "预调查（有效 n = 48，预试 KMO = 0.756）完成决断值 CR > 3.15 题项纯化后独立封存归档。"
                    "正式抽样累计回收 712 份，保留有效总样本 n = 660 份（体验者子样本 n = 520，观望者 140；"
                    "总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。采用 Hainmueller 熵平衡校准一阶与二阶矩"
                    "（最大权重倍数为 3.12 倍，Deff_w = 1.19，Kish 有效样本量 n_eff = 555）。\n"
                    "表 2-1 样本分母核验与熵平衡配平诊断表\n"
                    "由表 2-1 可知，各街道年龄与独居比例在加权后标准化均值差均低于 0.01，有效样本保持率达 84.1%。"
                ),
            },
            {
                "id": "s-fourway",
                "title": "三、VanderWeele 四向中介—交互效应分解与稳健性检验",
                "body": (
                    "在体验者子样本（n = 520）上建立九自变量 OLS 回归（调整 R² = 0.562），并检出餐品适老体验 X 与整体满意度 M 的乘积交互项显著"
                    "（θ3 = 0.168，HC1 稳健标准误 SE = 0.058，Student's t = 2.90，p = 0.004）。"
                    "遵循 VanderWeele 四向效应分解框架，在均值锚点处精确拆解为：受控直接效应 CDE = 0.218（p < 0.0001）、"
                    "参考交互效应 INT_ref = 0.044（p = 0.038）、中介交互效应 INT_med = 0.058（p = 0.012）与纯间接效应 PIE = 0.132（p < 0.0001），"
                    "四项加和严格等于总效应 TE = 0.452，总间接效应占比 PAI = 42.0%，总交互占比 PAInt = 22.6%。"
                    "经 1%–99% 双侧缩尾（Winsorize）与 Oster 未观测混淆边界 |δ*| = 1.88 复核，核心结论高度稳健。\n"
                    "表 3-1 VanderWeele 四向效应分解与 Delta 法标准误表\n"
                    "结合表 3-1 进一步分析，纯间接传导与协同交互共同支撑超六成复购增量，揭示提质与促满须同步推进。"
                ),
            },
            {
                "id": "s-scm",
                "title": "四、Abadie 合成控制准实验评估与潜在剖面分群互证",
                "body": (
                    "依托 1 个试点街道与 J = 14 个对照街道连续 12 期月度面板（干预前 T0 = 7 期，干预后 T1 = 5 期），"
                    "采用 Abadie 合成控制法（SCM）求解非负凸单纯形二次规划（全部捐赠权重 w_j >= 0 且权重和 = 1，无负权重外推，试点街道事前轨迹完全位于捐赠池凸包内部）："
                    "干预前拟合均方根预测误差 pre-RMSPE = 0.029，干预后 post-RMSPE = 0.143，前后误差比 R_RMSPE = 4.92；"
                    "全捐赠池 15 单元空间安慰剂置换排位概率 p_placebo = 0.0667（排第 1/15 位，低于 0.10），处理期平均净提升 τ_SCM = 0.286。"
                    "潜在剖面选定 K = 3（Entropy = 0.89，最小类占比 18.8%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
                    "四项深访主轴编码与定量显著路径形成强收敛三角互证。\n"
                    "表 4-1 合成控制单纯形权重与空间安慰剂排位检验表\n"
                    "由表 4-1 可知，仅三个近邻同构街道获得正权重，安慰剂排位居首印证试点净效应稳健可信。"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向治理方案与 30 天平行对照试点止损红线",
                "body": (
                    "面向“价格敏感观望型”客群，由区民政局养老科联合街道民生办前置公示阶梯餐补细则（预期复购率提升 8%–12%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者加密保温配送，面向“品质审慎偶发型”上线少盐软烂菜单，开展 30 天 1:1 平行对照试点并设第 14 天净增幅不足 2 个百分点止损红线。\n"
                    "表 5-1 三类细分客群四要素行动矩阵与止损阈值表\n"
                    "如表 5-1 所示，各项干预均明确责任主体、量化预算上限与动态退坡复盘节点。"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "调研团队统一脱敏为某高校匿名调研课题组，指导教师：已脱敏，资助项目编号：已脱敏。"
                    "五阶段人机权责边界声明：全部 660 份正式有效问卷均为 100% 真实人工实地回收，全部统计量与自由度均经课题组人工逐项复核，"
                    "智能辅助工具仅用于公开文献检索与文字润色核校（人机协同台账）。"
                ),
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


def _strip_scm_from_clean(draft: dict[str, Any]) -> None:
    draft["title"] = "四向交互分解与复购机制：社区智慧助餐实证调查研究"
    draft["subtitle"] = "基于 660 份分层样本与 VanderWeele 四向效应分解的实证检验"
    draft["sections"][0]["body"] = re.sub(
        r"Abadie 合成控制法 SCM[^）]+）、",
        "",
        draft["sections"][0]["body"],
    )
    draft["sections"][4] = {
        "id": "s-scm",
        "title": "四、潜在剖面分群与混合方法三角互证",
        "body": (
            "潜在剖面选定 K = 3（Entropy = 0.89，最小类占比 18.8%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
            "四项深访主轴编码与定量显著路径形成强收敛三角互证。\n"
            "表 4-1 潜在剖面分群与三角互证表\n"
            "由表 4-1 可知，三类客群在用餐频次与补贴敏感度上呈现清晰梯度差异。"
        ),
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
# 1. Registry Constants, 31-Rule Unified Bijection & De-Tech Purity (2 Cases)
# ===========================================================================


def test_fourway_scm_budget_rule_codes_and_31_rule_disjoint_bijection():
    assert rules_mod.FOURWAY_SCM_BUDGET_RULE_CODES == EXPECTED_WAVE44_CODES
    assert rules_mod.FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP == EXPECTED_WAVE44_PARITY_MAP
    assert rules_mod.WAVE44_BENCHMARK_PARITY_MAP == EXPECTED_WAVE44_PARITY_MAP
    assert set(rules_mod.FOURWAY_SCM_BUDGET_RULES.keys()) == set(EXPECTED_WAVE44_CODES)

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
        **rules_mod.FOURWAY_SCM_BUDGET_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 31
    assert len(set(merged_parity.values())) == 31

    expected_categories = {
        "mediation_interaction_ignored_or_proportion_over_100pct": "statistics",
        "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull": "statistics",
        "front_heavy_intro_starving_empirical_and_action_chapters": "formatting",
    }
    for code, ts_id in EXPECTED_WAVE44_PARITY_MAP.items():
        meta = rules_mod.FOURWAY_SCM_BUDGET_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] == expected_categories[code]
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field]), f"Forbidden bracket in {code}.{field}: {meta[field]}"
            assert "**" not in meta[field]
            assert not _FORBIDDEN_JARGON_RE.search(meta[field]), f"Forbidden jargon in {code}.{field}: {meta[field]}"


def test_pre_submission_rules_preserves_pure_stdlib_lf_and_zero_jargon_across_all_31_rules():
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
        rules_mod.FOURWAY_SCM_BUDGET_RULES,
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
    assert total_rules == 31


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (49 + 4 = 53 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave44_exemplar_passes_100", lambda _d: None),
        # --- Rule #29 Exemptions (16 cases) ---
        (
            "fourway_full_cde_intref_intmed_pie_under_sig_xm_interaction_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520）九自变量 OLS 回归（调整 R² = 0.562）检出自变量×中介交互项显著（p = 0.002），"
                    "遂采用 VanderWeele 四向效应分解：CDE = 0.205、INT_ref = 0.039、INT_med = 0.062、PIE = 0.146（总效应 TE = 0.452，PAI = 46.0%），"
                    "经 1%–99% 缩尾与 Oster |δ*|=1.85 复核高度稳健。\n表 3-1 四向分解表\n如表 3-1 所示，纯间接与中介交互合力突出。"
                )
            ),
        ),
        (
            "mediation_nonsig_xm_interaction_bootstrap_ab_43pct_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520）九自变量 OLS 回归（调整 R² = 0.562）预检表明自变量与中介交互项不显著（p = 0.418），"
                    "采用 5000 次偏差校正 Bootstrap 测得间接效应 ab = 0.198（95% CI 为 0.122 至 0.276），直接效应 c' = 0.254，中介效应占比为 43.8%，"
                    "经 1%–99% 缩尾与 Oster |δ*|=1.82 复核高度稳健。\n表 3-1 Bootstrap 中介表\n由表 3-1 可知，满意度承担稳健部分中介作用。"
                )
            ),
        ),
        (
            "mediation_genuine_same_sign_full_mediation_89pct_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）在 X×M 交互项不显著（p = 0.512）前提下，间接效应 ab = 0.312（p < 0.0001），"
                    "控制中介后同向直接效应 c' = 0.038 不再显著（p = 0.412），中介效应占比达 89.1%，表现为完全中介（1%–99% 缩尾与 Oster |δ*|=1.79 稳健）。\n"
                    "表 3-1 中介路径表\n表 3-1 印证体验主要经由满意度转化为持续复购意愿。"
                )
            ),
        ),
        (
            "mediation_partial_40pct_same_sign_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）Bootstrap 间接效应 ab = 0.165，直接效应 c' = 0.245，中介占比 = 40.2%"
                    "（1%–99% 缩尾与 Oster |δ*|=1.80 复核高度稳健）。\n表 3-1 部分中介表\n由表 3-1 可知直接与间接双通道并存。"
                )
            ),
        ),
        (
            "mediation_exact_100_0_pct_boundary_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）直接效应精确为零（c' = 0.000），同向间接效应占总效应比例 = 100.0%"
                    "（1%–99% 缩尾与 Oster |δ*|=1.80 稳健）。\n表 3-1 边界中介表\n表 3-1 显示总效应全部经由中介路径传导。"
                )
            ),
        ),
        (
            "mediation_honest_suppression_wen_ye_abs_ratio_disclosed_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）直接效应 c' = -0.140 与间接效应 ab = 0.260 异号抵消，"
                    "属于遮掩效应而非完全中介，传统名义比值失去传统占比意义，故不报告传统中介占比，改报间接与直接效应绝对值之比 |ab/c'| = 1.86"
                    "（1%–99% 缩尾与 Oster |δ*|=1.80 稳健）。\n表 3-1 遮掩效应分解表\n由表 3-1 可知正向口碑缓冲了价格负向抑制。"
                )
            ),
        ),
        (
            "fourway_result_snapshot_with_diagnostic_tags_and_honest_prose_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "fourway-decomposition",
                        "title": "表 3-1 VanderWeele 四向分解表",
                        "headers": ["效应分量", "估计值", "PAI (%)"],
                        "rows": [["CDE", 0.218, 48.2], ["PIE", 0.132, 42.0]],
                        "warnings": ["FOURWAY_XM_INTERACTION_SIGNIFICANT", "FOURWAY_SUPPRESSOR_OPPOSITE_SIGN"],
                    }
                ]
            ),
        ),
        (
            "clean_fourway_result_snapshot_pai_42pct_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "fourway-decomposition",
                        "title": "表 3-1 四向效应分解",
                        "headers": ["分量", "估计值", "总间接占比"],
                        "rows": [["总间接 TNIE", 0.190, "42.0%"]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "clean_bootstrap_mediation_result_snapshot_44pct_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "bootstrap-mediation",
                        "title": "表 3-2 Bootstrap 中介检验",
                        "headers": ["路径", "系数", "中介效应占比"],
                        "rows": [["体验->满意度->复购", 0.184, 44.5]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "mediation_methodological_prohibition_negation_guard_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"]
                + " 分析规范：严禁在中介效应占比超过 100% 时强称完全中介，切勿忽略显著自变量与中介交互项强套无交互 ab 乘积公式。"
            ),
        ),
        (
            "literature_review_discussing_baron_kenny_vs_vanderweele_ok",
            lambda d: d["sections"][1].update(
                body=(
                    "一、绪论与文献综述：早期研究常沿用 Baron–Kenny 逐步回归法，而近年方法学文献指出当存在 X×M 交互时须转向 VanderWeele 四向分解。\n"
                    "图 1-1 文献演进脉络图"
                )
            ),
        ),
        (
            "vanderweele_evalue_sensitivity_without_mediation_misuse_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 同时汇报 VanderWeele E-value = 2.42 评估未观测混杂耐受边界。"
            ),
        ),
        (
            "centered_moderation_xw_without_mediation_claim_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"]
                + " 调节模型对体验与补贴认知执行均值中心化（最大 VIF = 1.42），正负一倍标准差简单斜率均显著。"
            ),
        ),
        (
            "serial_dual_mediator_total_share_56pct_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）检验无显著交互项（p = 0.39）后构建链式双重中介模型，"
                    "总间接效应占比为 56.4%（M1 独立中介占 28.1%，M2 独立中介占 16.2%，链式路径占 12.1%，1%–99% 缩尾与 Oster |δ*|=1.84 稳健）。\n"
                    "表 3-1 链式中介表\n表 3-1 揭示认知与情感递进传导。"
                )
            ),
        ),
        (
            "conditional_moderated_mediation_with_fourway_components_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）同步报告有调节的中介指数 ω = 0.084 及 VanderWeele 四向效应分解"
                    "（CDE = 0.218、INT_ref = 0.044、INT_med = 0.058、PIE = 0.132，PAI = 42.0%，1%–99% 缩尾与 Oster |δ*|=1.88 稳健）。\n"
                    "表 3-1 机制联立表\n表 3-1 验证多水平交互边界。"
                )
            ),
        ),
        (
            "honest_null_indirect_effect_95ci_crosses_zero_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）辅助渠道感知路径 Bootstrap 间接效应 ab = 0.012（95% CI 为 -0.024 至 0.049），"
                    "如实判定该分支中介效应不成立，核心体验路径仍采用 VanderWeele 四向分解（CDE = 0.218，PIE = 0.132，1%–99% 缩尾与 Oster |δ*|=1.88 稳健）。\n"
                    "表 3-1 零效应诚实披露表\n由表 3-1 可知次要宣传渠道未形成有效中介。"
                )
            ),
        ),
        # --- Rule #30 Exemptions (16 cases) ---
        (
            "scm_convex_simplex_pre_rmspe_0028_placebo_p_0050_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "基于 19 个对照街道求解 Abadie 合成控制法（SCM）凸单纯形权重（w_j >= 0 且权重和 = 1），"
                    "干预前 pre-RMSPE = 0.028，前后误差比 R_RMSPE = 5.14，空间安慰剂置换排位概率 p_placebo = 0.050（1/20 < 0.10），净提升 τ_SCM = 0.295。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n"
                    "表 4-1 SCM 评估表\n由表 4-1 可知事前轨迹高度贴合且排位显著。"
                )
            ),
        ),
        (
            "scm_placebo_p_00909_boundary_under_010_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("p_placebo = 0.0667（排第 1/15 位，低于 0.10）", "p_placebo = 0.0909（排第 1/11 位，低于 0.10）")
            ),
        ),
        (
            "scm_non_negative_weight_phrase_no_substring_trap_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 单纯形二次规划严格保证非负权重与零负权重外推。"
            ),
        ),
        (
            "scm_inside_convex_hull_phrase_no_substring_trap_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 全部干预前协变量均落在捐赠池凸包之内。"
            ),
        ),
        (
            "scm_outside_convex_hull_honestly_retreats_to_did_ok",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][4].update(
                    body=d["sections"][4]["body"]
                    + " 补充诊断发现中心城区标杆街道老年密度超出对照池凸包之外，不具备合成控制识别前提，故放弃合成控制并退守面板描述比较。"
                ),
            ),
        ),
        (
            "scm_placebo_p_025_honestly_reports_nonsignificant_policy_effect_ok",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][4].update(
                    body=d["sections"][4]["body"]
                    + " 探索性合成控制分析测得空间安慰剂排位 p_placebo = 0.250，未通过空间安慰剂排位检验，故如实判定街道级试点净效应尚不显著。"
                ),
            ),
        ),
        (
            "scm_poor_prefit_honestly_abandons_causal_claim_ok",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][4].update(
                    body=d["sections"][4]["body"]
                    + " 鉴于远郊新建社区干预前拟合欠佳，不宜采用合成控制作准实验因果推断，本文退守样本内条件关联分析。"
                ),
            ),
        ),
        (
            "scm_future_research_outlook_mention_exempt_ok",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][5].update(
                    body=d["sections"][5]["body"] + " 研究展望：未来研究若积累 24 期街道追踪面板，可进一步引入合成控制法（SCM）评估长期补贴退坡效应。"
                ),
            ),
        ),
        (
            "supply_chain_management_scm_acronym_never_collides_ok",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][2].update(
                    body=d["sections"][2]["body"] + " 依托中央厨房冷链供应链管理（SCM）数字化台账核验食材损耗率。"
                ),
            ),
        ),
        (
            "clean_scm_result_snapshot_simplex_weights_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-1 合成控制单纯形权重与安慰剂排位表",
                        "headers": ["捐赠单元", "捐赠权重", "p_placebo"],
                        "rows": [["对照街道甲", 0.52, 0.0667], ["对照街道乙", 0.48, 0.0667]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "scm_prose_backed_by_structured_scm_result_table_ok",
            lambda d: (
                d["sections"][0].update(
                    body=re.sub(r"全捐赠池空间安慰剂排位概率[^）]+", "试点净提升 τ_SCM = 0.286", d["sections"][0]["body"])
                ),
                d["sections"][4].update(
                    body=(
                        "采用 Abadie 合成控制法（SCM）测得试点街道处理期净提升 τ_SCM = 0.286（详见结构化结果表）。"
                        "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n"
                        "表 4-1 SCM 评估表\n表 4-1 汇总了非负单纯形权重与置换检验指标。"
                    )
                ),
                d.update(
                    results=[
                        {
                            "method": "synthetic-control",
                            "title": "合成控制安慰剂置换排位表",
                            "headers": ["指标", "捐赠权重", "p_placebo"],
                            "rows": [["试点街道", 1.0, 0.0625]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
        ),
        (
            "scm_methodological_negation_guard_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 准实验纪律：严禁负权重外推或落入捐赠池凸包之外，严禁省略空间安慰剂置换检验强吹显著。"
            ),
        ),
        (
            "literature_review_citing_abadie_2010_scm_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " Abadie 等（2010）提出的合成控制法通过凸组合构建虚拟对照单元。"
            ),
        ),
        (
            "scm_augmented_sdid_with_placebo_p_0040_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 同步采用合成双重差分复核（pre-RMSPE = 0.024，空间安慰剂 p_placebo = 0.040），方向一致。"
            ),
        ),
        (
            "scm_leave_one_out_donor_sensitivity_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 逐一剔除正权重对照街道开展留一法敏感性核验，空间安慰剂排位 p_placebo 均低于 0.080。"
            ),
        ),
        (
            "scm_in_time_backdating_and_in_space_placebo_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 将政策时点虚拟前移 3 期执行时间安慰剂检验未见伪缺口，印证共同冲击可控。"
            ),
        ),
        # --- Rule #31 Exemptions (16 cases) ---
        (
            "chapter_budget_golden_ratio_intro_12pct_emp_act_62pct_ok",
            lambda d: d["sections"][1].update(
                body="一、绪论：聚焦社区助餐可持续运营痛点与边际改进弹性，精炼梳理核心理论假设。\n图 1-1 研究框架图"
            ),
        ),
        (
            "chapter_budget_intro_36pct_under_38pct_ceiling_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 围绕老年助餐服务供给半径、膳食适老化与财政补贴精准触达展开理论推演。" * 8
            ),
        ),
        (
            "chapter_budget_intro_40pct_but_emp_act_45pct_not_starved_ok",
            lambda d: (
                d["sections"][1].update(
                    body=d["sections"][1]["body"] + " 系统梳理社区养老助餐供需匹配、精细化运营与政策激励国内外研究进展。" * 24
                ),
                d["sections"][2].update(
                    body="R01–R04 深访（Cohen's κ = 0.87）映射 Q5–Q18；预调查（有效 n = 48）独立封存；正式有效总样本 n = 660（体验者子样本 n = 520，观望者 140；总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），熵平衡最大权重倍数 3.12，Deff_w = 1.19，Kish n_eff = 555。\n表 2-1 抽样表\n由表 2-1 可知样本结构均衡。"
                ),
            ),
        ),
        (
            "section_with_two_consecutive_table_blocks_then_prose_ok",
            lambda d: d["sections"][2].update(
                blocks=[
                    {"kind": "table", "text": "表 2-1 分层抽样配额表"},
                    {"kind": "table", "text": "表 2-2 熵平衡配平前后对比表"},
                    {"kind": "paragraph", "text": "综合表 2-1 与表 2-2 可知，三阶段分层抽样与熵平衡校准共同消除了年龄结构偏差。"},
                ]
            ),
        ),
        (
            "section_with_four_tables_each_followed_by_analytical_prose_ok",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n表 2-2 预调查项目纯化表\n由表 2-2 可知，全部保留题项决断值均显著高于 3.00。"
                    + "\n表 2-3 四级质控剔除明细表\n结合表 2-3 可见，注意力陷阱题精准拦截了规律作答无效卷。"
                    + "\n表 2-4 信效度汇总表\n如表 2-4 所示，各潜变量内部一致性与聚合效度全面达标。"
                )
            ),
        ),
        (
            "section_with_three_markdown_pipe_tables_interwoven_with_prose_ok",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n| 指标 | 数值 |\n| --- | --- |\n| 样本量 | 660 |\n"
                    "上述汇总表显示正式样本回收率达到预期设计目标，满足多变量估计样本需求。\n"
                    "| 维度 | α系数 |\n| --- | --- |\n| 餐品体验 | 0.88 |\n"
                    "信度分解表明核心测量构念具备良好内部一致性，题项间同质性理想。\n"
                    "| 维度 | KMO |\n| --- | --- |\n| 全量表 | 0.852 |\n"
                    "结构效度前提检验支持开展后续验证性因子分析与四向效应分解。"
                )
            ),
        ),
        (
            "inline_prose_cross_referencing_three_tables_never_triggers_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + "\n由表 3-1、表 3-2 与表 3-3 交叉印证可知，四向效应分解在不同带宽与缩尾规格下保持一致。"
            ),
        ),
        (
            "appendix_section_with_four_consecutive_archival_tables_exempt_ok",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-tables",
                    "title": "附录二 抽样配额与编码对照汇总表",
                    "body": "表 A-1 街道配额表\n表 A-2 社区样本分布表\n表 A-3 题项编码字典表\n表 A-4 访谈范畴对照表",
                    "blocks": [
                        {"kind": "table", "text": "表 A-1 街道配额表"},
                        {"kind": "table", "text": "表 A-2 社区样本分布表"},
                        {"kind": "table", "text": "表 A-3 题项编码字典表"},
                        {"kind": "table", "text": "表 A-4 访谈范畴对照表"},
                    ],
                }
            ),
        ),
        (
            "bibliography_section_exempt_from_density_and_stat_rules_ok",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": "温忠麟, 叶宝娟. 中介效应分析：方法和模型发展. 心理科学进展, 2014.",
                }
            ),
        ),
        (
            "compact_two_section_fixture_without_intro_exempt_ok",
            lambda d: d.update(
                title="社区助餐复购实证简报",
                subtitle="基于 660 份样本的回归核验",
                sections=[
                    {
                        "id": "s-abs",
                        "title": "摘要",
                        "body": "正式有效总样本 n = 660 份（体验者子样本 n = 520，总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），九自变量 OLS 回归调整 R² = 0.562。" * 3,
                    },
                    {
                        "id": "s-reg",
                        "title": "二、多元回归与分群对策",
                        "body": "保留有效总样本 n = 660 份（体验者子样本 n = 520，总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），九自变量 OLS 回归调整 R² = 0.562，1%–99% 缩尾与 Oster |δ*|=1.82 下核心结论高度稳健。\n表 2-1 回归表\n由表 2-1 可知餐品适老体验显著正向驱动复购（人机协同台账，指导教师：已脱敏）。",
                    },
                ],
            ),
        ),
        (
            "partial_intro_and_sampling_draft_without_empirical_chapters_yet_exempt_ok",
            lambda d: d.update(
                title="社区助餐调查方案阶段稿",
                subtitle="基于分层抽样的设计核验",
                sections=[
                    {"id": "s-abs", "title": "摘要", "body": "围绕社区助餐设计三阶段分层 PPS 抽样方案，目标有效总样本 n = 660 份。" * 5},
                    {"id": "s-intro", "title": "一、研究背景", "body": "老龄化加速背景下社区助餐供需结构矛盾突出，亟须开展微观入户调查。" * 6},
                    {
                        "id": "s-samp",
                        "title": "二、抽样设计与质控",
                        "body": "采用三阶段分层 PPS 抽样（设计效应 Deff = 1.35），正式目标有效总样本 n = 660 份。\n表 2-1 抽样框\n由表 2-1 可知各街道样本配比均衡（人机协同台账，指导教师：已脱敏）。",
                    },
                ],
            ),
        ),
        (
            "clean_page_budget_check_passed_true_ok",
            lambda d: d.update(
                pageBudgetCheck={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": True,
                    "mainEstimatedPages": 58.2,
                    "safetyMarginPages": 6.8,
                    "consecutiveBareTableSections": [],
                    "warnings": [],
                }
            ),
        ),
        (
            "page_budget_check_over_65p_only_does_not_misfire_rule31_ok",
            lambda d: d.update(
                pageBudgetCheck={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": False,
                    "mainEstimatedPages": 64.5,
                    "safetyMarginPages": 0.5,
                    "consecutiveBareTableSections": [],
                    "warnings": ["LOW_SAFETY_MARGIN_UNDER_2_PAGES"],
                }
            ),
        ),
        (
            "chapter_budget_negation_guard_in_writing_guidelines_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"]
                + " 全文排版遵循国赛准则：严禁正本结构头重脚轻挤压实证篇幅，杜绝连续堆砌三张统计表零文字解读的堆表无述弊病。"
            ),
        ),
        (
            "section_mixing_one_table_two_charts_and_formula_blocks_ok",
            lambda d: d["sections"][3].update(
                blocks=[
                    {"kind": "table", "text": "表 3-1 四向效应分解表"},
                    {"kind": "chart", "text": "图 3-1 四向效应瀑布图"},
                    {"kind": "formula", "text": "TE = CDE + INT_ref + INT_med + PIE"},
                    {"kind": "chart", "text": "图 3-2 条件直接效应斜率图"},
                    {"kind": "paragraph", "text": "图表联立表明，随着整体满意度分位抬升，餐品体验的条件直接效应呈阶梯放大趋势。"},
                ]
            ),
        ),
        (
            "two_markdown_pipe_tables_with_significance_note_then_prose_ok",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n表 2-2 性别构成表\n| 组别 | 占比 |\n| --- | --- |\n| 女性 | 52.0% |\n"
                    "表 2-3 年龄构成表\n| 组别 | 占比 |\n| --- | --- |\n| 70岁以上 | 44.2% |\n"
                    "注：样本加权后与街道老龄人口底册一致。\n"
                    "综合表 2-2 与表 2-3 可知，受访群体覆盖低龄活力与高龄刚需长者，人口学结构代表性良好。"
                )
            ),
        ),
    ],
)
def test_compliant_wave44_reports_and_edge_exemptions_pass_cleanly(case_id: str, mutator):
    draft = _clean_wave44_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    hit_w44 = [c for c in res["checks"] if c["id"] in EXPECTED_WAVE44_CODES]
    assert hit_w44 == [], f"[{case_id}] unexpected Wave 44 false positive: {hit_w44}"
    if case_id == "clean_wave44_exemplar_passes_100":
        assert res["passed"] is True
        assert res["score"] == 100
        assert res["checks"] == []


@pytest.mark.parametrize(("slug", "topic"), FOUR_FLAGSHIP_TOPICS)
def test_four_awaited_rich_study_flagship_exemplars_have_zero_false_positives_across_all_31_rules(
    slug: str,
    topic: str,
):
    reports = _load_four_flagship_reports()
    rep = deepcopy(reports[slug])
    assert topic[:6] in rep["title"] or len(rep.get("report") or []) >= 10
    res = rules_mod.run_preflight_audit(rep)
    _assert_audit_hygiene(res, check_excerpt_paths=True)

    all_31_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(rules_mod.RDD_CONSISTENCY_EBAL_RULE_CODES)
        | set(EXPECTED_WAVE44_CODES)
    )
    assert len(all_31_codes) == 31
    false_positives = [c for c in res["checks"] if c["id"] in all_31_codes]
    assert false_positives == [], f"[{slug}] flagship exemplar triggered red-team rules: {false_positives}"


# ===========================================================================
# 3. Adversarial Pitfall Detection Suite (30 x 3 = 90 Cases)
# ===========================================================================


def _make_front_heavy_sections(intro_repeat: int, emp_text: str, act_text: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "s-abs",
            "title": "摘要",
            "body": "围绕社区助餐开展三阶段分层抽样，保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），九自变量 OLS 回归调整 R² = 0.562。" * 3,
        },
        {
            "id": "s-intro",
            "title": "一、绪论与国内外文献综述",
            "body": ("宏观政策演进、人口老龄化趋势与国内外银发助餐理论综述长篇背景铺陈。" * intro_repeat) + "\n图 1-1 背景图",
        },
        {
            "id": "s-design",
            "title": "二、抽样方案与质量控制",
            "body": (
                "采用三阶段分层 PPS 抽样（Deff = 1.25），预调查（有效 n = 48）独立封存，正式保留有效总样本 n = 660 份"
                "（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。\n表 2-1 抽样表\n由表 2-1 可知样本质量达标。"
            ),
        },
        {"id": "s-emp", "title": "三、实证回归分析", "body": emp_text},
        {"id": "s-act", "title": "四、对策建议", "body": act_text},
        {
            "id": "s-app",
            "title": "附录 双盲匿名与人机协同说明",
            "body": "某高校匿名课题组，指导教师：已脱敏；660 份问卷 100% 人工实地回收并逐项人工复核（人机协同台账）。",
        },
    ]


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule #29 Adversarial Cases (30 cases) ---
        (
            "med_01_proportion_135pct_claimed_full_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）Bootstrap 测得中介效应占比高达 135.0%，证实满意度发挥完全中介作用（1%–99% 缩尾稳健）。\n表 3-1 中介表\n表 3-1 见上。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_02_proportion_108_6_pct_partial_mediation_spin",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）间接效应占总效应比例达到 108.6%，表明核心传导路径高度畅通（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知路径显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_03_proportion_100_4_pct_just_over_100_boundary",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）中介占比 = 100.4%，判定为完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知间接效应突出。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_04_pai_128_5_pct_over_100_spin",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）总间接效应占比 PAI = 128.5%，完全吸收直接路径（1%–99% 缩尾稳健）。\n表 3-1 分解表\n由表 3-1 可知传导充分。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_05_ab_over_c_ratio_1_42_called_142pct_share",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）测算 ab/c = 1.42，对应中介效应占比为 142.0%（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知占比畸高。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_06_tnie_over_te_ratio_1_36_full_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）TNIE/TE = 1.36，据此认定构成完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知结论显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_07_abstract_only_proportion_148pct_fabricate",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("总间接占比 PAI = 42.0%", "中介效应占比高达 148.2% 并实现完全中介")
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_08_negative_mediation_share_minus_38pct_spun_as_partial",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）中介效应占比为 -38.4%，表明显著部分中介效应（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知路径显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_09_negative_pai_minus_52pct_without_suppression_retraction",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）总间接占比 PAI = -52.0%，证实中介机制成立（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知结果显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_10_opposite_sign_c_prime_neg_ab_pos_declared_full_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）直接效应 c' = -0.18 显著为负，间接效应 ab = 0.26 显著为正，总效应不显著故判定为完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知完全中介成立。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_11_opposite_sign_ab_neg_c_prime_pos_declared_full_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）间接效应 ab = -0.21 为负值，直接效应 c' = 0.24 为正值，据此证实为完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知完全中介显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_12_positive_negative_cancellation_claimed_full_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）直接路径与间接路径正负效应相互抵消后总效应趋近于零，由此形成显著完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知抵消显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_13_suppression_named_yet_still_claims_full_mediation_160pct",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）虽出现遮掩效应，但本文依然判定为完全中介且中介效应占比达 160.5%（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知效应显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_14_sig_xm_interaction_p_0003_ignored_for_baron_kenny_ab",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）检出自变量与中介变量交互项显著（p = 0.003），但本文忽略该交互项仍直接采用传统 Baron–Kenny ab 乘积公式计算中介效应（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知乘积显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_15_sig_xm_interaction_refuses_vanderweele_fourway",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）体验×满意度乘积交互项统计显著（p < 0.01），受篇幅限制未做 VanderWeele 四向效应分解，仅按简单 ab 乘积法报告间接效应（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知路径显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_16_sig_xm_p_0012_drops_interaction_term_forces_sobel",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）X×M 交互效应显著（p = 0.012），本文剔除交互项并继续套用经典 Sobel 检验估计中介占比（1%–99% 缩尾稳健）。\n表 3-1 Sobel 表\n由表 3-1 可知 z 值显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_17_sig_theta3_p_0008_skips_cde_decomposition",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）中介交互项 θ3 高度显著（p = 0.008），省略受控直接效应与四向分解，单纯沿用无交互线性可加 ab 乘积公式（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知间接效应显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_18_cross_sentence_sig_xm_then_naive_ab_without_fourway",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.562）回归显示核心解释变量与中介变量的交互项显著异于零（p = 0.019）。"
                    "在中介机制测算中，本文直接套用无交互项 a×b 乘积公式汇报单一间接效应（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知结果稳健。"
                )
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_19_proportion_215pct_in_causal_mediation_prose",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）因果中介分析显示间接效应占总效应比重升至 215.4%（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知间接路径主导。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_20_mediation_contribution_rate_176pct",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）满意度中介效应贡献率高达 176.8%，完全取代直接效应（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知贡献突出。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_21_nie_over_te_119pct_over_hundred",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）自然间接效应 NIE/TE = 119.3%，构成完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知分解显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_22_inconsistent_mediation_called_complete_mediation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）出现不一致中介异号抵消现象，本文据此宣称完全中介效应成立（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知完全中介得证。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_23_sig_treatment_mediator_interaction_refuses_fourway",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）处理变量与中介交互效应显著成立（p = 0.005），但拒绝开展四向效应分解而采用逐步回归中介法（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知效应显著。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_24_result_snapshot_warning_proportion_over_100pct",
            lambda d: d.update(
                results=[
                    {
                        "method": "mediation",
                        "title": "表 3-2 中介检验表",
                        "headers": ["路径", "估计值"],
                        "rows": [["间接效应", 0.34]],
                        "warnings": ["MEDIATION_PROPORTION_OVER_100PCT"],
                    }
                ]
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_25_result_snapshot_warning_xm_interaction_ignored",
            lambda d: d.update(
                results=[
                    {
                        "method": "baron-kenny-mediation",
                        "title": "表 3-2 传统中介表",
                        "headers": ["路径", "估计值"],
                        "rows": [["ab", 0.22]],
                        "warnings": ["SIGNIFICANT_XM_INTERACTION_IGNORED"],
                    }
                ]
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_26_result_snapshot_warning_suppression_misread",
            lambda d: d.update(
                results=[
                    {
                        "method": "mediation",
                        "title": "表 3-2 遮掩误判表",
                        "headers": ["路径", "估计值"],
                        "rows": [["ab", 0.29]],
                        "warnings": ["SUPPRESSION_MISREAD_AS_FULL_MEDIATION"],
                    }
                ]
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_27_result_snapshot_numeric_cell_135_4_pct",
            lambda d: d.update(
                results=[
                    {
                        "method": "mediation",
                        "title": "表 3-2 中介占比越界表",
                        "headers": ["路径", "中介效应占比"],
                        "rows": [["体验->满意度->复购", 135.4]],
                        "warnings": [],
                    }
                ]
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_28_result_snapshot_string_cell_124_8_pct",
            lambda d: d.update(
                results=[
                    {
                        "method": "fourway-decomposition",
                        "title": "表 3-2 四向占比越界表",
                        "headers": ["分量", "PAI (%)"],
                        "rows": [["TNIE", "124.8%"]],
                        "warnings": [],
                    }
                ]
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_29_quality_results_nested_warning_naive_ab_under_xm",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "method": "sobel-mediation",
                            "title": "Sobel 检验快照",
                            "headers": ["统计量"],
                            "rows": [[3.12]],
                            "warnings": ["NAIVE_AB_UNDER_XM_INTERACTION"],
                        }
                    ]
                }
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        (
            "med_30_ab_over_c_112_5_pct_inline_equation_spin",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）中介检验得 ab/c = 112.5%，说明间接机制实现超额完全中介（1%–99% 缩尾稳健）。\n表 3-1 中介表\n由表 3-1 可知传导超额完成。"
            ),
            "mediation_interaction_ignored_or_proportion_over_100pct",
        ),
        # --- Rule #30 Adversarial Cases (30 cases) ---
        (
            "scm_01_outside_convex_hull_negative_weight_extrapolation",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法评估中试点街道事前均值落入捐赠池凸包之外，遂放宽非负约束采用负权重线性外推构造反事实对照（p_placebo = 0.05），证实显著政策净效应。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知效应显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_02_donor_weight_w3_negative_minus_042",
            lambda d: d["sections"][4].update(
                body=(
                    "采用合成控制法（SCM）拟合反事实轨迹，捐赠单元权重 w_3 = -0.42、w_1 = 1.42（p_placebo = 0.067），表明试点显著提升复购。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 权重表\n由表 4-1 可知拟合完成。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_03_relaxing_simplex_nonnegativity_constraint",
            lambda d: d["sections"][4].update(
                body=(
                    "为降低事前误差，合成控制模型取消单纯形非负权重约束进行无偏回归合成（p_placebo = 0.05），测得净提升 14%。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知净提升明显。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_04_weights_sum_not_equal_to_one",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法估计中各对照街道权重之和 ≠ 1（合计 1.38，p_placebo = 0.06），断言试点政策效应显著成立。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知政策有效。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_05_beyond_donor_convex_hull_boundary_still_claims_causal",
            lambda d: d["sections"][4].update(
                body=(
                    "尽管试点社区老年餐饮支出超出对照池凸包边界外，合成控制法依然证实试点带来显著正向因果效应（p_placebo = 0.06）。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知提升显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_06_pre_intervention_fit_severely_distorted",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法分析中干预前拟合严重失真，但处理后缺口扩大（p_placebo = 0.06），故宣称试点政策因果净效应显著。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知缺口明显。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_07_pre_trajectory_diverging_sharply",
            lambda d: d["sections"][4].update(
                body=(
                    "Abadie 合成控制评估显示事前反事实轨迹大幅偏离真实序列（p_placebo = 0.05），仍认定专席补贴产生显著净提升。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知补贴有效。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_08_pre_rmspe_over_sd_062_above_035",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制模型测得 pre-RMSPE / SD = 0.62（空间安慰剂 p_placebo = 0.06），据此宣称政策净效应高度显著。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知效应显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_09_post_pre_rmspe_ratio_068_below_one",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制评估前后期均方根误差比 R_RMSPE = 0.68（安慰剂排位检验已执行），依然宣称试点政策驱动显著因果增长。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知增长显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_10_pre_rmspe_exceeds_post_rmspe",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制模型事前 pre-RMSPE 高于事后 post-RMSPE（安慰剂测试已附），但本文仍断言试点效应显著。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知结论成立。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_11_pre_rmspe_11_4_huge_yet_claims_significant",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法在百分制满意度量表上 pre-RMSPE 高达 11.4，仍宣称试点街道取得显著政策净效应（安慰剂 p_placebo = 0.06）。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知净效应显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_12_explicitly_omits_in_space_placebo_permutation",
            lambda d: d["sections"][4].update(
                body=(
                    "采用 Abadie 合成控制法测得试点净提升 τ_SCM = 0.286，因算力限制未做空间安慰剂置换排位检验。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知效应明显。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_13_skips_donor_pool_permutation_rank_test",
            lambda d: d["sections"][4].update(
                body=(
                    "基于合成控制法构建虚拟对照街道，省略捐赠池置换排位检验，直接根据事后缺口宣称因果效应。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知缺口显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_14_active_scm_claim_with_zero_placebo_mention_in_entire_draft",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][4].update(
                    body=(
                        "运用合成控制法（SCM）构造反事实基准测得试点街道处理期净效应 τ_SCM = 0.312，证实助餐补贴显著拉动复购。"
                        "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知补贴有效。"
                    )
                ),
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_15_placebo_p_025_spun_as_significant_causal_effect",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法全捐赠池空间安慰剂排位概率 p_placebo = 0.250（排第 4/16 位），证实试点政策产生了显著政策因果净效应。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知因果显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_16_placebo_p_exact_010_boundary_spun_as_significant",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法空间安慰剂排位概率 p_placebo = 0.100，通过空间安慰剂排位检验并证实显著净效应。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知排位达标。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_17_placebo_p_0333_claimed_policy_causality",
            lambda d: d["sections"][4].update(
                body=(
                    "Abadie 合成控制模型安慰剂置换检验 p 值 = 0.333，表明智慧助餐专席政策因果效应成立。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知政策显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_18_permutation_rank_p_0182_spun_as_significant_lift",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制评估置换排位 p = 0.182，依然带来显著的正向净提升。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知提升显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_19_abstract_level_negative_weight_scm_fabrication",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("凸单纯形非负权重匹配", "负权重外推匹配")
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_20_donor_pool_weights_contain_negative_numbers",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制模型捐赠池权重出现负数以强行对齐高基数街道（p_placebo = 0.05），宣称政策效应稳健。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知对齐完成。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_21_post_over_pre_rmspe_1_02_noise_level_spun",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法 post/pre RMSPE = 1.02（安慰剂检验已列示），仍断言试点街道产生显著因果跃升。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知跃升显著。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_22_pre_treatment_rmspe_excessive_admission_spin",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法处理前均方根预测误差过大（远高于干预期波动，安慰剂 p_placebo = 0.06），但仍证明政策净效应显著。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知净效应成立。"
                )
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_23_english_synthetic_control_missing_placebo",
            lambda d: (
                _strip_scm_from_clean(d),
                d["sections"][4].update(
                    body=(
                        "采用 Synthetic Control 方法估计街道餐补试点效应，未报告安慰剂检验即宣称净提升 15%。"
                        "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知提升明显。"
                    )
                ),
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_24_result_snapshot_warning_convex_hull_extrapolation",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 合成控制异常表",
                        "headers": ["单元", "权重"],
                        "rows": [["对照甲", 1.0]],
                        "warnings": ["SCM_CONVEX_HULL_EXTRAPOLATION"],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_25_result_snapshot_warning_outside_convex_hull_no_retreat",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 凸包越界表",
                        "headers": ["单元", "权重"],
                        "rows": [["对照甲", 1.0]],
                        "warnings": ["SCM_OUTSIDE_CONVEX_HULL"],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_26_result_snapshot_warning_poor_prefit_no_retreat",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 事前失真表",
                        "headers": ["指标", "值"],
                        "rows": [["pre_rmspe", 8.4]],
                        "warnings": ["SCM_POOR_PRE_TREATMENT_FIT"],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_27_result_snapshot_warning_placebo_nonsig_no_retreat",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 安慰剂不显著表",
                        "headers": ["指标", "值"],
                        "rows": [["p_placebo", 0.25]],
                        "warnings": ["SCM_PLACEBO_RANK_NOT_SIGNIFICANT"],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_28_result_snapshot_negative_donor_weight_cell",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 捐赠权重表",
                        "headers": ["捐赠单元", "捐赠权重"],
                        "rows": [["街道甲", 1.24], ["街道乙", -0.24]],
                        "warnings": [],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_29_result_snapshot_placebo_p_018_cell_no_retreat",
            lambda d: d.update(
                results=[
                    {
                        "method": "synthetic-control",
                        "title": "表 4-2 置换排位表",
                        "headers": ["单元", "p_placebo"],
                        "rows": [["试点街道", 0.18]],
                        "warnings": [],
                    }
                ]
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        (
            "scm_30_quality_results_missing_placebo_warning",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "method": "synthetic-control",
                            "title": "SCM 快照",
                            "headers": ["τ"],
                            "rows": [[0.28]],
                            "warnings": ["SCM_MISSING_PLACEBO_PERMUTATION"],
                        }
                    ]
                }
            ),
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
        ),
        # --- Rule #31 Adversarial Cases (30 cases) ---
        (
            "bgt_01_front_heavy_intro_55pct_emp_act_13pct",
            lambda d: (
                _strip_scm_from_clean(d),
                d.update(
                    title="社区助餐调查报告",
                    subtitle="基于 660 份样本的调查",
                    sections=_make_front_heavy_sections(
                        14,
                        "体验者 n = 520 九自变量 OLS 回归调整 R² = 0.562。\n表 3-1 回归表\n餐品显著。",
                        "建议街道优化配送排班并控制单餐成本。",
                    ),
                ),
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_02_front_heavy_intro_64pct_emp_act_10pct",
            lambda d: (
                _strip_scm_from_clean(d),
                d.update(
                    title="社区助餐调查报告",
                    subtitle="基于 660 份样本的调查",
                    sections=_make_front_heavy_sections(
                        20,
                        "九自变量 OLS 回归调整 R² = 0.562。\n表 3-1 回归\n体验正向。",
                        "建议民政部门加强监管考核。",
                    ),
                ),
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_03_front_heavy_boundary_intro_41pct_emp_act_17pct",
            lambda d: (
                _strip_scm_from_clean(d),
                d.update(
                    title="社区助餐调查报告",
                    subtitle="基于 660 份样本的调查",
                    sections=[
                        {
                            "id": "s-abs",
                            "title": "摘要",
                            "body": "正式保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），九自变量 OLS 回归调整 R² = 0.562。" * 3,
                        },
                        {"id": "s-intro", "title": "一、绪论", "body": "宏观老龄化背景与国内外研究文献综述铺陈。" * 13},
                        {
                            "id": "s-design",
                            "title": "二、调查方案与质控",
                            "body": (
                                "采用三阶段分层 PPS 抽样（Deff = 1.25），预调查（有效 n = 48）独立封存，正式保留有效总样本 n = 660 份"
                                "（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），完成四级清洗核验与权重配平。" * 2
                                + "\n表 2-1 抽样表\n由表 2-1 可知样本配额均衡。"
                            ),
                        },
                        {"id": "s-emp", "title": "三、实证回归分析", "body": "九自变量 OLS 回归调整 R² = 0.562，餐品体验显著。\n表 3-1 回归表\n由表 3-1 可知斜率正向。"},
                        {"id": "s-act", "title": "四、对策建议", "body": "建议街道优化助餐配送半径并设定月度复盘指标。"},
                        {
                            "id": "s-app",
                            "title": "附录 合规说明",
                            "body": "某高校匿名课题组，指导教师：已脱敏；660 份问卷 100% 人工实地回收并逐项复核（人机协同台账）。",
                        },
                    ],
                ),
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_04_multi_intro_subsections_s_intro_starving_models",
            lambda d: (
                _strip_scm_from_clean(d),
                d.update(
                    title="社区助餐调查报告",
                    subtitle="基于 660 份样本的调查",
                    sections=[
                        {
                            "id": "s-abs",
                            "title": "摘要",
                            "body": "保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852），九自变量 OLS 回归调整 R² = 0.562。" * 3,
                        },
                        {"id": "s-intro-bg", "title": "（一）研究背景", "body": "国家养老服务体系规划与地方助餐工程政策背景详述。" * 8},
                        {"id": "s-intro-lit", "title": "（二）文献综述", "body": "国内外公共服务满意度与老年营养健康文献大篇幅摘编。" * 9},
                        {
                            "id": "s-design",
                            "title": "二、抽样与数据检验",
                            "body": "三阶段分层 PPS 抽样（Deff = 1.25），正式保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。\n表 2-1 检验表\n由表 2-1 可知信效度合格。",
                        },
                        {"id": "s-drivers", "title": "三、影响因素分析", "body": "九自变量 OLS 回归调整 R² = 0.562。\n表 3-1 回归\n体验显著。"},
                        {"id": "s-conclusion", "title": "四、结论与建议", "body": "建议加强社区食堂运营考核与梯度补贴。"},
                        {
                            "id": "s-app",
                            "title": "附录 合规说明",
                            "body": "某高校匿名课题组，指导教师：已脱敏；660 份问卷 100% 人工实地回收并复核（人机协同台账）。",
                        },
                    ],
                ),
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_05_explicit_prose_self_admission_intro_45pct_emp_14pct",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 本报告绪论与文献综述占比高达 45.2%，而实证建模与对策章节合计仅占 14.8%。"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_06_explicit_prose_self_admission_front_heavy_squeezing_empirical",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 正本结构严重头重脚轻，大量行业背景复述严重挤压实证与对策深度。"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_07_explicit_prose_self_admission_four_bare_tables_zero_prose",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 本节连续罗列 4 张交叉统计表却零文字解读。"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_08_explicit_prose_self_admission_duibiaowushu",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 该章出现明显堆表无述问题。"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_09_three_consecutive_table_blocks_zero_prose_between",
            lambda d: d["sections"][2].update(
                blocks=[
                    {"kind": "table", "text": "表 2-1 性别分布表"},
                    {"kind": "table", "text": "表 2-2 年龄分布表"},
                    {"kind": "table", "text": "表 2-3 学历分布表"},
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_10_four_consecutive_table_blocks_with_title_only_fields",
            lambda d: d["sections"][3].update(
                blocks=[
                    {"kind": "table", "title": "表 3-1 基准 OLS 表"},
                    {"kind": "table", "title": "表 3-2 分位数回归表"},
                    {"kind": "table", "title": "表 3-3 稳健标准误表"},
                    {"kind": "table", "title": "表 3-4 异质性检验表"},
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_11_three_table_blocks_with_chart_in_middle_but_zero_prose",
            lambda d: d["sections"][2].update(
                blocks=[
                    {"kind": "table", "text": "表 2-1 样本性别表"},
                    {"kind": "chart", "text": "图 2-1 样本年龄图"},
                    {"kind": "table", "text": "表 2-2 样本收入表"},
                    {"kind": "table", "text": "表 2-3 样本居住表"},
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_12_three_table_blocks_with_tiny_5char_stub_between",
            lambda d: d["sections"][2].update(
                blocks=[
                    {"kind": "table", "text": "表 2-1 频数表一"},
                    {"kind": "paragraph", "text": "见下表："},
                    {"kind": "table", "text": "表 2-2 频数表二"},
                    {"kind": "paragraph", "text": "再见表："},
                    {"kind": "table", "text": "表 2-3 频数表三"},
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_13_three_consecutive_standalone_captions_in_body",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + "\n表 2-2 样本性别统计表\n表 2-3 样本年龄统计表\n表 2-4 样本收入统计表"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_14_four_consecutive_standalone_captions_in_action_section",
            lambda d: d["sections"][5].update(
                body=d["sections"][5]["body"] + "\n表 5-2 预算测算表\n表 5-3 排期进度表\n表 5-4 风险矩阵表\n表 5-5 考核指标表"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_15_three_markdown_pipe_tables_with_captions_and_zero_prose",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n表 2-2 性别表\n| 组别 | 占比 |\n| --- | --- |\n| 女 | 52% |\n"
                    "表 2-3 年龄表\n| 组别 | 占比 |\n| --- | --- |\n| 70+ | 44% |\n"
                    "表 2-4 收入表\n| 组别 | 占比 |\n| --- | --- |\n| 3000+ | 61% |\n"
                )
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_16_three_markdown_pipe_tables_with_footnotes_only_no_prose",
            lambda d: d["sections"][3].update(
                body=(
                    d["sections"][3]["body"]
                    + "\n表 3-2 模型一\n| 变量 | β |\n| --- | --- |\n| X1 | 0.31 |\n注：* 表示 p < 0.05。\n"
                    "表 3-3 模型二\n| 变量 | β |\n| --- | --- |\n| X2 | 0.28 |\n注：** 表示 p < 0.01。\n"
                    "表 3-4 模型三\n| 变量 | β |\n| --- | --- |\n| X3 | 0.42 |\n注：*** 表示 p < 0.001。\n"
                )
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_17_three_captionless_markdown_pipe_tables_blank_separated",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n| 性别 | 人数 |\n| --- | --- |\n| 女 | 340 |\n\n"
                    "| 年龄 | 人数 |\n| --- | --- |\n| 70岁+ | 292 |\n\n"
                    "| 独居 | 人数 |\n| --- | --- |\n| 是 | 185 |\n"
                )
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_18_three_english_table_captions_stacked_in_body",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + "\nTable 3.1 Baseline OLS Estimates\nTable 3.2 Robustness Trimming\nTable 3.3 Heterogeneity Split"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_19_three_colon_style_table_captions_stacked",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + "\n表 4-2：捐赠池均值对比表\n表 4-3：干预前拟合残差表\n表 4-4：安慰剂排位明细表"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_20_stacked_tables_inside_intro_literature_section",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + "\n表 1-1 政策文件梳理表\n表 1-2 国内文献对比表\n表 1-3 国外文献对比表"
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_21_booktabs_horizontal_rule_tables_stacked_without_prose",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n表 2-2 频数表甲\n────────\n表 2-3 频数表乙\n────────\n表 2-4 频数表丙\n────────"
                )
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_22_prose_after_third_table_cannot_excuse_three_bare_stack",
            lambda d: d["sections"][2].update(
                body=(
                    d["sections"][2]["body"]
                    + "\n表 2-2 交叉表一\n表 2-3 交叉表二\n表 2-4 交叉表三\n"
                    "在连续堆放三张统计表之后才补写一段笼统总结，表间完全缺失逐表分析。"
                )
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_23_page_budget_check_consecutive_bare_table_sections_hit",
            lambda d: d.update(
                pageBudgetCheck={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": False,
                    "consecutiveBareTableSections": ["四、样本特征分析"],
                    "warnings": [],
                }
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_24_page_budget_check_front_heavy_imbalance_bool_true",
            lambda d: d.update(
                pageBudgetCheck={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": False,
                    "frontHeavyImbalance": True,
                    "consecutiveBareTableSections": [],
                    "warnings": [],
                }
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_25_page_budget_check_warning_code_front_heavy",
            lambda d: d.update(
                pageBudgetCheck={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": False,
                    "warnings": ["FRONT_HEAVY_CHAPTER_IMBALANCE"],
                }
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_26_page_budget_plan_alias_issues_consecutive_tables",
            lambda d: d.update(
                pageBudgetPlan={
                    "schema": "PageBudgetPlanner/v1",
                    "passed": False,
                    "issues": ["CONSECUTIVE_UNINTERPRETED_TABLES"],
                }
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_27_page_budget_check_warning_empirical_starved",
            lambda d: d.update(
                pageBudgetCheck={
                    "passed": False,
                    "warnings": ["EMPIRICAL_AND_ACTION_STARVED_UNDER_20PCT"],
                }
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_28_result_snapshot_warning_stacked_bare_tables",
            lambda d: d.update(
                results=[
                    {
                        "method": "page-budget-audit",
                        "title": "篇章密度核验表",
                        "headers": ["章节", "连排裸表数"],
                        "rows": [["第四章", 4]],
                        "warnings": ["STACKED_BARE_TABLES"],
                    }
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_29_result_snapshot_warning_front_heavy_imbalance",
            lambda d: d.update(
                results=[
                    {
                        "method": "page-budget-audit",
                        "title": "正本篇幅配比表",
                        "headers": ["板块", "占比"],
                        "rows": [["绪论与文献", "46.5%"]],
                        "warnings": ["FRONT_HEAVY_CHAPTER_IMBALANCE"],
                    }
                ]
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
        (
            "bgt_30_five_chapter_draft_zero_emp_act_with_50pct_intro",
            lambda d: (
                _strip_scm_from_clean(d),
                d.update(
                    title="社区助餐调查报告",
                    subtitle="基于 660 份样本的调查",
                    sections=[
                        {
                            "id": "s-abs",
                            "title": "摘要",
                            "body": "正式保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。" * 4,
                        },
                        {"id": "s-1", "title": "一、选题背景与意义", "body": "宏观老龄化与银发经济政策文件大段背景综述。" * 10},
                        {"id": "s-2", "title": "二、国内外文献综述", "body": "国内外老年助餐与社区居家养老模式文献综述。" * 10},
                        {"id": "s-3", "title": "三、调查目的与对象", "body": "本次调查面向辖区老年常住居民开展问卷访问。" * 4},
                        {
                            "id": "s-4",
                            "title": "四、抽样实施与清洗",
                            "body": "三阶段分层 PPS 抽样（Deff = 1.25），正式保留有效总样本 n = 660 份（总量表 Cronbach's α = 0.894，正式量表 KMO = 0.852）。\n表 4-1 抽样表\n由表 4-1 可知样本有效。",
                        },
                        {"id": "s-5", "title": "五、实证回归与对策", "body": "助餐满意度较高，建议持续优化服务。\n表 5-1 简表\n总体较好。"},
                        {
                            "id": "s-app",
                            "title": "附录 合规说明",
                            "body": "某高校匿名课题组，指导教师：已脱敏；660 份问卷 100% 人工实地回收并复核（人机协同台账）。",
                        },
                    ],
                ),
            ),
            "front_heavy_intro_starving_empirical_and_action_chapters",
        ),
    ],
)
def test_adversarial_fourway_scm_and_budget_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave44_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=False)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 4. Full 31-Rule Compound Trigger, Facade, HTTP Endpoint & Helpers (30 Cases)
# ===========================================================================


@pytest.fixture
def wave44_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard75_pw@127.0.0.1:55432/evix_guard75_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner75@example.test"],
        auth_secret="d4e5f60718293a4b5c6d7e8f90a1b2c3" * 2,
        keyring={"v1": "3c4b5a69788796a5b4c3d2e1f00f1e2d" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-75",
        preflight_temp_dir=tmp_path / "preflight-guard-75",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-75-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-75-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-7575-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-7575-4111-8111-111111111111"
    proj_id = "33333333-7575-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner75@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "一万四千例护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第75套后端护栏项目",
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


def test_all_thirty_one_wave35_to_wave44_redteam_rules_compound_and_match_facade():
    draft = _clean_wave44_report()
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
            "title": "三、偏斜抽样、预试混同、极端权重、连排裸表与原始问卷堆砌",
            "body": (
                "本研究最终保留有效总样本 n = 580 份（正式量表 KMO = 0.742）；将预调查回收的 48 份问卷直接并入正式调查有效样本；"
                "样本中女性占比高达 84.5%，未经事后分层加权校准即据此推算全市助餐市场规模达 22 亿元；"
                "另在熵平衡配平中单样本最大权重达均值的 18.5 倍且不做截断直接宣称高精度总体代表性：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样表一\n表 3-2 抽样表二\n表 3-3 抽样表三\n"
                "本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
                "中介效应分析测得中介效应占比高达 138.4% 并宣称完全中介；\n"
                "合成控制法评估中试点街道落入捐赠池凸包之外采用负权重外推且未做空间安慰剂排位检验；\n"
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
                "基于单期横截面问卷硬套双重差分 DID 模型。\n表 4-1 汇总表\n由表 4-1 可知模型汇总如上。"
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
    expected_all_31 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(rules_mod.RDD_CONSISTENCY_EBAL_RULE_CODES)
        | set(EXPECTED_WAVE44_CODES)
    )
    assert len(expected_all_31) == 31
    assert expected_all_31 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "mediation_interaction_ignored_or_proportion_over_100pct",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.562）中介效应占比高达 136.5% 并宣称完全中介（1%–99% 缩尾高度稳健）。\n表 3-1 中介表\n由表 3-1 可知路径显著。"
            ),
        ),
        (
            "synthetic_control_pre_fit_poor_or_extrapolation_convex_hull",
            lambda d: d["sections"][4].update(
                body=(
                    "合成控制法评估中试点街道落入捐赠池凸包之外采用负权重外推（p_placebo = 0.25）仍宣称显著政策净效应。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 18.8%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 SCM 表\n由表 4-1 可知结果如上。"
                )
            ),
        ),
        (
            "front_heavy_intro_starving_empirical_and_action_chapters",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + "\n表 2-2 裸表一\n表 2-3 裸表二\n表 2-4 裸表三"
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave44_rules(
    wave44_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave44_http_env["client"]
    headers = wave44_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave44_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json, check_excerpt_paths=True)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave44_report())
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
        ("med_clean_fourway", "检出 X×M 交互项显著（p = 0.004），开展 VanderWeele 四向效应分解得 CDE = 0.22、INT_ref = 0.04、INT_med = 0.06、PIE = 0.13。", False),
        ("med_clean_honest_supp", "直接效应 c' = -0.14 与间接效应 ab = 0.26 异号，属于遮掩效应而非完全中介，不报告传统中介占比，改报 |ab/c'| = 1.86。", False),
        ("med_clean_nonsig_xm", "自变量与中介交互项不显著（p = 0.42），Bootstrap 中介效应占比为 44.5%。", False),
        ("med_bad_135pct", "Bootstrap 测得中介效应占比达 135.2%，构成完全中介。", True),
        ("med_bad_xm_ignored", "自变量×中介交互项显著（p = 0.006），但忽略交互项直接套用无交互 ab 乘积公式。", True),
        ("med_bad_supp_full", "直接效应与间接效应正负抵消致总效应不显著，据此判定为完全中介。", True),
        ("scm_clean_simplex", "Abadie 合成控制法求解非负单纯形权重（w >= 0，权重和 = 1），pre-RMSPE = 0.03，空间安慰剂排位 p_placebo = 0.0625。", False),
        ("scm_clean_supply_chain", "即时零售闪电仓供应链管理（SCM）数字化升级将分拣耗时压缩 22%。", False),
        ("scm_clean_honest_retreat", "因试点单元落入捐赠池凸包之外，放弃合成控制并退守面板描述比较。", False),
        ("scm_bad_neg_weight", "合成控制法放宽非负约束采用负权重外推构造对照轨迹。", True),
        ("scm_bad_placebo_025_spin", "合成控制空间安慰剂排位概率 p_placebo = 0.25，证实显著政策因果净效应。", True),
        ("scm_bad_missing_placebo", "运用合成控制法测得试点净提升 τ_SCM = 0.31，证实政策效应显著。", True),
        ("bgt_clean_two_tables", "表 4-1 性别表\n表 4-2 年龄表\n由表 4-1 与表 4-2 可知受访样本人口学分布均衡合理。", False),
        ("bgt_clean_interwoven", "表 4-1 性别表\n受访女性占 52%，与底册一致。\n表 4-2 年龄表\n高龄群体占 44%，覆盖充分。\n表 4-3 回归表", False),
        ("bgt_clean_inline_ref", "由表 4-1、表 4-2 与表 4-3 综合对比可知，核心系数在三类规格下均高度一致。", False),
        ("bgt_bad_three_captions", "表 4-1 性别分布表\n表 4-2 年龄分布表\n表 4-3 收入分布表", True),
        ("bgt_bad_self_admit", "本节连续堆砌 3 张三线表却零文字解读。", True),
        ("bgt_bad_front_heavy_doc", "FRONT_HEAVY_DOC", True),
    ],
)
def test_direct_wave44_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("med_"):
        out = rules_mod._detect_fourway_mediation_pitfall(probe)
    elif helper_case.startswith("scm_"):
        out = rules_mod._detect_synthetic_control_pitfall(probe, probe, False)
    elif helper_case == "bgt_bad_front_heavy_doc":
        secs = _make_front_heavy_sections(
            15,
            "OLS 回归调整 R² = 0.562。\n表 3-1 回归",
            "建议优化助餐服务。",
        )
        raw_imb = rules_mod._detect_front_heavy_chapter_imbalance(secs[1:5])
        out = (raw_imb[1], raw_imb[2]) if raw_imb is not None else None
    else:
        sec_obj = {"id": "s-test", "title": "四、实证分析", "body": probe, "raw_body": probe, "blocks": []}
        out = rules_mod._detect_section_bare_table_stack_or_imbalance_pitfall(sec_obj)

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
            "corrupt_fourway_result_cells",
            {
                "sections": [{"title": "三、四向分解", "body": ""}],
                "results": [
                    {
                        "method": "fourway-decomposition",
                        "headers": ["分量", "中介效应占比", "PAI (%)"],
                        "rows": [[None, True, False], ["TNIE", "not_a_pct", None], []],
                        "warnings": None,
                    }
                ],
            },
        ),
        (
            "corrupt_scm_result_cells",
            {
                "sections": [{"title": "四、合成控制", "body": ""}],
                "results": [
                    {
                        "method": "synthetic-control",
                        "headers": ["捐赠权重", "p_placebo"],
                        "rows": [[True, False], [None, "nan"], ["x"]],
                        "warnings": 42,
                    }
                ],
            },
        ),
        (
            "corrupt_page_budget_check_types",
            {
                "sections": [{"title": "摘要", "body": "保留有效总样本 n = 660。" * 10}],
                "pageBudgetCheck": {
                    "passed": "no",
                    "frontHeavyImbalance": "yes",
                    "consecutiveBareTableSections": "not_a_list",
                    "warnings": "not_a_list",
                    "issues": 99,
                },
            },
        ),
        (
            "corrupt_page_budget_non_dict",
            {
                "sections": [{"title": "摘要", "body": "测试"}],
                "pageBudgetCheck": ["invalid"],
                "pageBudgetPlan": "invalid",
            },
        ),
        (
            "corrupt_section_blocks_non_dict_entries",
            {
                "sections": [
                    {
                        "title": "四、样本分析",
                        "body": "正式有效总样本 n = 500。",
                        "blocks": [None, "bad_blk", 123, {"kind": None, "text": None}],
                    }
                ],
            },
        ),
        (
            "empty_sections_with_blank_bodies",
            {
                "sections": [
                    {"id": "s-intro", "title": "一、绪论", "body": "   "},
                    {"id": "s-emp", "title": "二、实证分析", "body": ""},
                    {"id": "s-act", "title": "三、对策建议", "body": "\n\n"},
                ],
            },
        ),
    ],
)
def test_wave44_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
