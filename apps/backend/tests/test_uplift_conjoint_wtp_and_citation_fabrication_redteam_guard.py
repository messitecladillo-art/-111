r"""Permanent CI guard #79 (CI-BE-79): Honest Uplift / Qini Targeting, Conjoint Price-Slope WTP & GB/T 7714 Citation Provenance Red-Team Guard (Wave 45).

Locks down the 3 Grand-Finals anti-fabrication red-team interceptors (#32-#34) added in Wave 45 to
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), completing the **34-rule** cross-stack
anti-fabrication red-team matrix (`88/88` 6-advisor bijection, `SECTION_CHECKS = 48`):
1. `uplift_in_sample_overfit_or_negative_qini_targeting` <-> `honest_uplift_and_qini_targeting_verified`:
   - Catches Uplift / Causal Tree claims that search splits and estimate leaf effects on the same
     in-sample dataset (omitting Athey-Imbens honest sample splitting or cross-fitting), or push
     broad high-subsidy rollouts when `Qini AUUC <= 0` or net leaf gains fall below marginal
     intervention cost;
   - Preserves 50%/50% exploration/honest-estimation splits, K-fold cross-fitting, positive-net-value
     selective targeting, future-work outlook mentions, and honest halts when `AUUC <= 0`.
2. `conjoint_wtp_price_sign_positive_or_utility_extrapolation` <-> `conjoint_wtp_price_slope_verified`:
   - Catches Conjoint / Discrete Choice marginal willingness-to-pay (`WTP`) monetization when the
     estimated price utility slope is non-negative (`beta_price >= 0`), near-zero division blow-ups
     producing astronomical pseudo-WTP, or unnormalized cross-unit raw coefficient magnitude
     comparisons / relative importance `RI%` failing to sum to `100%`;
   - Preserves downward-sloping `beta_price < 0` with Delta-method 95% CIs, zero-sum effect-coded
     utility range shares (`RI%` summing to `100%`), standardized beta comparisons, and honest
     slope-abnormality circuit-breaker aborts.
3. `fabricated_placeholder_citation_or_uncited_bibliography_padding` <-> `citation_provenance_and_no_placeholder_verified`:
   - Catches fabricated placeholder citations (`张三, 李四`, `某学者`, `202X`, `Journal of XXX`,
     `DOI: 10.0000/...`, `[此处补充文献]`, `[文献引用失效]`), dangling inline citation IDs / out-of-bounds
     indices, and padded bibliographies (`>= 3` uncited orphan references with `>= 40%` orphan share);
   - Preserves verified GB/T 7714-2015 `[[引:id]]` and sequential `[1]..[k]` citations, LaTeX math /
     Likert / confidence intervals (`\in[0,1]`, `[1, 5]`), official DOI test prefix `10.1000/...`,
     and university press / university journal names inside bibliography sections.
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
EXPECTED_WAVE45_CODES = (
    "uplift_in_sample_overfit_or_negative_qini_targeting",
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
    "fabricated_placeholder_citation_or_uncited_bibliography_padding",
)
EXPECTED_WAVE45_PARITY_MAP = {
    "uplift_in_sample_overfit_or_negative_qini_targeting": "honest_uplift_and_qini_targeting_verified",
    "conjoint_wtp_price_sign_positive_or_utility_extrapolation": "conjoint_wtp_price_slope_verified",
    "fabricated_placeholder_citation_or_uncited_bibliography_padding": "citation_provenance_and_no_placeholder_verified",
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


def _clean_wave45_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕城市社区智慧助餐专席补贴的异质性响应与套餐定价优化，本研究衔接半结构化深访（双人编码 Cohen's κ = 0.88）设计三十二题条件跳转问卷[1]；"
        "经小样本预调查（发放 52 份，有效预试样本 n = 48，全量独立封存）纯化题项后，按三阶段分层 PPS 抽样正式发放 715 份，"
        "四级质控后保留有效总样本 n = 660 份（其中实际体验者子样本 n = 520 份，观望者 140 份；总量表 Cronbach's α = 0.896，正式量表 KMO = 0.858）。"
        "综合运用 Athey–Imbens 诚实样本分割异质性增益树 Uplift（50%/50% 独立划分探索建树集与诚实估计集，诚实集 Qini 累积净增益面积 AUUC = 0.084 > 0，"
        "Top-30% 优先靶向增益倍数达 1.92 倍，最优叶条件净增益 0.168 显著高于单客边际投放成本 0.045）、"
        "正交联合分析零和效应编码分值效用与边际支付意愿模型（每组 12 张正交卡含均不选择退出基线，属性相对重要度 RI% 合计 100.0%，"
        "价格效用斜率 β_price = -0.142 < 0，低盐适老升级边际支付意愿 WTP = 4.65 元/餐，多项 Logit 模拟偏好份额由 34.2% 升至 51.8%）"
        "及九自变量 OLS 回归（调整 R² = 0.568），面向三类潜在剖面客群制定带预算上限与止损红线的 30 天平行对照试点方案。"
    )
    payload: dict[str, Any] = {
        "title": "诚实增益靶向与分值效用定价：社区智慧助餐精准补贴与套餐优化调查",
        "subtitle": "基于 660 份分层样本、诚实样本分割 Uplift 树与正交联合分析 WTP 的实证检验",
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
                    "社区老年助餐财政补贴普遍面临普惠漫灌效率递减与套餐定价错配双重瓶颈[1,2]。"
                    "近年统计学习文献提出诚实样本分割因果树以消除样本内重代入偏误[3]，"
                    "而离散选择与联合分析则为测算公共服务适老属性边际支付意愿提供了严谨效用框架[4,5]。\n"
                    "图 1-1 研究技术路线图"
                ),
            },
            {
                "id": "s-design",
                "title": "二、深访构念映射、预调查隔离与正式抽样质量控制",
                "body": (
                    "R01–R04 深访三级编码（Cohen's κ = 0.88）将四项主轴范畴一对一映射至正式问卷题项 Q5–Q18；"
                    "预调查（有效 n = 48，预试 KMO = 0.758）完成决断值 CR > 3.20 题项纯化后独立封存归档。"
                    "正式抽样累计回收 715 份，保留有效总样本 n = 660 份（体验者子样本 n = 520，观望者 140；"
                    "总量表 Cronbach's α = 0.896，正式量表 KMO = 0.858）。采用 Hainmueller 熵平衡校准一阶与二阶矩"
                    "（最大权重倍数为 3.08 倍，Deff_w = 1.18，Kish 有效样本量 n_eff = 559）[2]。\n"
                    "表 2-1 样本分母核验与熵平衡配平诊断表\n"
                    "由表 2-1 可知，加权后各街道人口学协变量标准化均值差全部低于 0.01，有效样本保持率达 84.7%。"
                ),
            },
            {
                "id": "s-uplift",
                "title": "三、诚实样本分割异质性增益树与 Qini 靶向收益评估",
                "body": (
                    "在体验者子样本（n = 520）上建立九自变量 OLS 回归（调整 R² = 0.568），并按处理状态分层确定性执行 50%/50% 诚实样本分割[3]："
                    "在探索建树集（n_tr = 260）上受最小叶样本约束构建三叶异质性增益树，冻结切点后仅在独立诚实估计集（n_est = 260）上采用 Welch's t 估计各叶效应。"
                    "诚实估计集 Qini 累积净增益面积 AUUC = 0.084（95% CI 为 0.036 至 0.132），Top-30% 优先预算靶向增益倍数达 1.92 倍；"
                    "独居慢病高龄叶条件净增益 τ_1 = 0.168（Welch's t = 3.84，p = 0.0002），显著高于单客边际补贴成本阈值 c = 0.045。"
                    "经 1%–99% 双侧缩尾（Winsorize）与 Oster 未观测混淆边界 |δ*| = 1.91 复核，核心结论高度稳健。\n"
                    "表 3-1 诚实样本分割异质增益树分叶估计与 Qini 指标表\n"
                    "由表 3-1 可知，仅针对净增益超越成本线的高响应叶定向发券即可节约四成冗余预算。"
                ),
            },
            {
                "id": "s-conjoint",
                "title": "四、正交联合分析分值效用、边际支付意愿与潜在剖面互证",
                "body": (
                    "采用正交分块设计控制每位受访者评估 12 张套餐轮廓卡（每组均含“均不选择”退出基线）[4]，"
                    "执行零和效应编码（各属性水平分值效用之和严格等于 0）：低盐慢病配餐、保温准点配送与单餐价格三项属性极差相对重要度 RI% 依次为 44.2%、31.8% 与 24.0%（合计 100.0%）。"
                    "连续价格效用斜率 β_price = -0.142（HC1 稳健标准误 SE = 0.022，Student's t = -6.45，p < 0.0001），符合向下倾斜需求定律；"
                    "据此推导低盐慢病配餐升级边际支付意愿 WTP = 4.65 元/餐（Delta 法 95% CI 为 3.42 至 5.88 元），保温准点配送 WTP = 3.35 元/餐，"
                    "多项 Logit 份额模拟显示优化套餐相对偏好份额由基准 34.2% 提升至 51.8%[5]。"
                    "潜在剖面选定 K = 3（Entropy = 0.89，最小类占比 19.1%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群，"
                    "深访主轴编码与定量显著路径形成强收敛三角互证。\n"
                    "表 4-1 正交联合分析零和分值效用与边际支付意愿表\n"
                    "结合表 4-1 可见，慢病适老改良具备充足支付溢价支撑，可覆盖食堂食材升级边际成本。"
                ),
            },
            {
                "id": "s-act",
                "title": "五、分群靶向治理方案与 30 天平行对照试点止损红线",
                "body": (
                    "面向“价格敏感观望型”客群，依据诚实增益树最优规则 π*(x) = I(τ(x) > c) 定向发放阶梯助餐券（预期复购率提升 9%–13%，单客边际补贴 <= 2.5 元）；"
                    "面向“刚需高频依赖型”独居长者加密保温配送，面向“品质审慎偶发型”上线低盐软烂周卡（定价溢价控制在 3.0 元内，低于 WTP 下限），"
                    "开展 30 天 1:1 平行对照试点并设第 14 天净增幅不足 2 个百分点止损红线。\n"
                    "表 5-1 三类细分客群靶向干预矩阵与止损阈值表\n"
                    "如表 5-1 所示，各项措施均绑定明确责任主体、量化预算上限与动态退坡复盘节点。"
                ),
            },
            {
                "id": "s-ref",
                "title": "参考文献",
                "body": (
                    "[1] 国家市场监督管理总局, 国家标准化管理委员会. 信息与文献 参考文献著录规则: GB/T 7714—2015[S]. 北京: 中国标准出版社, 2015.\n"
                    "[2] 陆杰华, 汪斌. 中国城乡老年人社区助餐服务需求及其影响因素研究[J]. 人口学刊, 2023, 45(4): 72-86.\n"
                    "[3] Athey S, Imbens G. Recursive partitioning for heterogeneous causal effects[J]. Proceedings of the National Academy of Sciences, 2016, 113(27): 7353-7360. DOI: 10.1073/pnas.1510489113.\n"
                    "[4] 温忠麟, 叶宝娟. 中介效应分析：方法和模型发展[J]. 心理科学进展, 2014, 22(5): 731-745.\n"
                    "[5] Train K E. Discrete choice methods with simulation[M]. 2nd ed. Cambridge: Cambridge University Press, 2009."
                ),
            },
            {
                "id": "s-app",
                "title": "附录 双盲匿名核验与智能辅助工具规范使用说明",
                "body": (
                    "调研团队统一脱敏为某高校匿名调研课题组，指导教师：已脱敏，资助项目编号：已脱敏。"
                    "五阶段人机权责边界声明：全部 660 份正式有效问卷均为 100% 真实人工实地回收，全部统计量与自由度均经课题组人工逐项复核，"
                    "智能辅助工具仅用于公开文献格式核校与文字润色（人机协同台账）。"
                ),
            },
        ],
        "results": [],
    }
    payload.update(overrides)
    return payload


def _strip_uplift_from_clean(draft: dict[str, Any]) -> None:
    draft["title"] = "分值效用定价与复购机制：社区智慧助餐实证调查研究"
    draft["subtitle"] = "基于 660 份分层样本与正交联合分析 WTP 的实证检验"
    draft["sections"][0]["body"] = re.sub(
        r"综合运用 Athey–Imbens 诚实样本分割异质性增益树 Uplift[^）]+）、",
        "综合运用",
        draft["sections"][0]["body"],
    )
    draft["sections"][3] = {
        "id": "s-uplift",
        "title": "三、多元回归与双侧缩尾稳健性核验",
        "body": (
            "在体验者子样本（n = 520）上建立九自变量 OLS 回归（调整 R² = 0.568）[3]，"
            "经 1%–99% 双侧缩尾（Winsorize）与 Oster 未观测混淆边界 |δ*| = 1.91 复核，核心结论高度稳健。\n"
            "表 3-1 多元回归与稳健性检验表\n"
            "由表 3-1 可知，适老餐品体验与配送准点率均呈显著正向关联。"
        ),
    }
    draft["sections"][5]["body"] = draft["sections"][5]["body"].replace(
        "依据诚实增益树最优规则 π*(x) = I(τ(x) > c) ",
        "",
    )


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
# 1. Registry Constants, 34-Rule Unified Bijection & De-Tech Purity (2 Cases)
# ===========================================================================


def test_uplift_conjoint_citation_rule_codes_and_34_rule_disjoint_bijection():
    assert rules_mod.UPLIFT_CONJOINT_CITATION_RULE_CODES == EXPECTED_WAVE45_CODES
    assert rules_mod.UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP == EXPECTED_WAVE45_PARITY_MAP
    assert rules_mod.WAVE45_BENCHMARK_PARITY_MAP == EXPECTED_WAVE45_PARITY_MAP
    assert set(rules_mod.UPLIFT_CONJOINT_CITATION_RULES.keys()) == set(EXPECTED_WAVE45_CODES)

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
        **rules_mod.UPLIFT_CONJOINT_CITATION_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 34
    assert len(set(merged_parity.values())) == 34

    expected_categories = {
        "uplift_in_sample_overfit_or_negative_qini_targeting": "statistics",
        "conjoint_wtp_price_sign_positive_or_utility_extrapolation": "statistics",
        "fabricated_placeholder_citation_or_uncited_bibliography_padding": "compliance",
    }
    for code, ts_id in EXPECTED_WAVE45_PARITY_MAP.items():
        meta = rules_mod.UPLIFT_CONJOINT_CITATION_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["severity"] == "error"
        assert meta["category"] == expected_categories[code]
        for field in ("title", "remediation"):
            assert _CHINESE_RE.search(meta[field])
            assert not _FORBIDDEN_BRACKETS_RE.search(meta[field]), f"Forbidden bracket in {code}.{field}: {meta[field]}"
            assert "**" not in meta[field]
            assert not _FORBIDDEN_JARGON_RE.search(meta[field]), f"Forbidden jargon in {code}.{field}: {meta[field]}"


def test_pre_submission_rules_preserves_pure_stdlib_lf_and_zero_jargon_across_all_34_rules():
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
        rules_mod.UPLIFT_CONJOINT_CITATION_RULES,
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
    assert total_rules == 34


# ===========================================================================
# 2. Compliant Exemplar & Edge-Case Exemption Suite (52 + 4 = 56 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave45_exemplar_passes_100", lambda _d: None),
        # --- Rule #32 Exemptions (17 cases) ---
        (
            "uplift_50_50_athey_imbens_honest_split_auuc_0092_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]按 50%/50% 诚实样本分割划分探索集与独立估计集，"
                    "诚实估计集 Qini AUUC = 0.092 > 0，Top-30% 增益倍数 2.04 倍，最优叶净增益 0.182 高于边际成本 0.045"
                    "（1%–99% 缩尾与 Oster |δ*|=1.91 高度稳健）。\n表 3-1 诚实增益表\n由表 3-1 可知靶向效率显著提升。"
                )
            ),
        ),
        (
            "uplift_5fold_out_of_sample_cross_fitting_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]采用五折样本外交叉拟合（Cross-Fitting）因果森林估计异质处理关联，"
                    "样本外 Qini 净面积 AUUC = 0.068，Top-30% 靶向增益倍数 1.74 倍（1%–99% 缩尾与 Oster |δ*|=1.86 稳健）。\n"
                    "表 3-1 交叉拟合增益表\n由表 3-1 可知样本外排序稳定。"
                )
            ),
        ),
        (
            "uplift_independent_holdout_validation_set_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]在训练子集建树、在独立留出验证集测算叶节点 Welch's t 净增益，"
                    "留出集 AUUC = 0.075 > 0（1%–99% 缩尾与 Oster |δ*|=1.88 稳健）。\n表 3-1 留出集评估表\n由表 3-1 可知无过拟合。"
                )
            ),
        ),
        (
            "uplift_negative_auuc_honestly_halts_subsidy_rollout_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=d["sections"][3]["body"]
                    + " 补充诚实样本分割 Uplift 评估显示 Qini AUUC = -0.015，表明无显著异质靶向收益，故叫停盲目高补贴扩面。"
                ),
            ),
        ),
        (
            "uplift_gain_below_cost_honestly_cancels_expansion_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=d["sections"][3]["body"]
                    + " 诚实估计集显示各叶节点条件净增益均低于单客边际投放成本，不具备正净值靶向空间，因此不建议大规模补贴扩面。"
                ),
            ),
        ),
        (
            "clean_honest_uplift_result_snapshot_verified_tag_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "honest-uplift-qini",
                        "title": "表 3-1 诚实增益树评估表",
                        "headers": ["叶节点", "净增益", "AUUC"],
                        "rows": [["高龄独居叶", 0.168, 0.084]],
                        "warnings": ["UPLIFT_HONEST_SPLIT_VERIFIED"],
                    }
                ]
            ),
        ),
        (
            "uplift_prose_backed_by_structured_uplift_result_table_ok",
            lambda d: (
                d["sections"][0].update(
                    body=d["sections"][0]["body"].replace("50%/50% 独立划分探索建树集与诚实估计集，", "")
                ),
                d["sections"][3].update(
                    body=(
                        "体验者子样本（n = 520，调整 R² = 0.568）[3]采用异质性增益决策树识别出高龄独居高响应叶（净增益 0.168，1%–99% 缩尾与 Oster |δ*|=1.91 稳健）。\n"
                        "表 3-1 Uplift 评估表\n由表 3-1 可知优先靶向叶收益突出。"
                    )
                ),
                d.update(
                    results=[
                        {
                            "method": "honest-uplift-qini",
                            "title": "诚实样本分割 Uplift 结果表",
                            "headers": ["叶节点", "AUUC"],
                            "rows": [["叶1", 0.084]],
                            "warnings": [],
                        }
                    ]
                ),
            ),
        ),
        (
            "uplift_result_snapshot_nonpositive_auuc_with_honest_halt_in_prose_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=d["sections"][3]["body"] + " 异质增益核验提示靶向策略无效，故暂停大规模补贴扩面。"
                ),
                d.update(
                    results=[
                        {
                            "method": "honest-uplift-qini",
                            "title": "增益诊断表",
                            "headers": ["指标", "AUUC"],
                            "rows": [["全样本", -0.012]],
                            "warnings": ["UPLIFT_QINI_AUUC_NONPOSITIVE"],
                        }
                    ]
                ),
            ),
        ),
        (
            "uplift_result_snapshot_no_leaf_exceeds_cost_with_honest_halt_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=d["sections"][3]["body"] + " 鉴于净增益未超过投放成本线，取消普惠补贴并转向精细流程改造。"
                ),
                d.update(
                    results=[
                        {
                            "method": "honest-uplift-qini",
                            "title": "成本阈值核验表",
                            "headers": ["叶节点", "AUUC"],
                            "rows": [["叶1", 0.021]],
                            "warnings": ["UPLIFT_NO_LEAF_EXCEEDS_COST"],
                        }
                    ]
                ),
            ),
        ),
        (
            "uplift_future_research_outlook_mention_exempt_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][5].update(
                    body=d["sections"][5]["body"] + " 研究展望：未来研究若获取万级电子餐卡流水，可进一步引入 Uplift 异质增益树与 Qini 曲线优化发券。"
                ),
            ),
        ),
        (
            "uplift_methodological_negation_guard_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 建模纪律：严禁在同一批样本内既建树又重代入估计，严禁在 AUUC 不大于零时强推高补贴扩面。"
            ),
        ),
        (
            "literature_review_citing_athey_imbens_2016_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " Athey 与 Imbens 证明诚实样本分割可保证叶节点渐近正态置信区间有效覆盖。"
            ),
        ),
        (
            "ordinary_welfare_gain_word_never_triggers_uplift_topic_ok",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][2].update(body=d["sections"][2]["body"] + " 社区助餐网点加密带来了显著的老年营养健康增益。"),
            ),
        ),
        (
            "subgroup_forest_interaction_without_uplift_tree_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 分组异质性森林图并列展示独居组（n = 198）与非独居组（n = 322），组间交互项 p_interaction = 0.014。"
            ),
        ),
        (
            "uplift_small_positive_auuc_0006_selective_top20_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"].replace("AUUC = 0.084", "AUUC = 0.006")
            ),
        ),
        (
            "uplift_selective_targeting_canceling_low_leaf_subsidy_ok",
            lambda d: d["sections"][5].update(
                body=d["sections"][5]["body"] + " 仅对高响应叶定向发券，取消低响应叶无差别普惠补贴。"
            ),
        ),
        (
            "uplift_policy_rule_pi_star_honest_est_set_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 最优干预规则 π*(x) = I(τ(x) > 0.045) 在独立诚实估计集上净现值为正。"
            ),
        ),
        # --- Rule #33 Exemptions (17 cases) ---
        (
            "conjoint_negative_price_slope_minus_0142_delta_ci_wtp_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 价格敏感度检验确认不同收入层价格斜率均显著为负。"
            ),
        ),
        (
            "conjoint_negative_price_coef_minus_0085_ri_sum_100_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("β_price = -0.142", "价格效用系数 = -0.085")
            ),
        ),
        (
            "conjoint_abs_value_price_slope_notation_exempt_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 价格效用斜率绝对值为 0.142，用于分母换算单位效用货币价值。"
            ),
        ),
        (
            "conjoint_nonneg_price_slope_honestly_triggers_circuit_breaker_abort_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "探索性高档节令礼盒分支出现价格效用斜率 β_price = +0.018 非负（疑似炫耀性信号干扰），"
                    "随即触发需求斜率异常熔断，停止换算边际支付意愿 WTP，仅汇报零和效应编码相对重要度（合计 100.0%）[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n"
                    "表 4-1 分值效用表\n由表 4-1 可知主套餐需求斜率正常而礼盒分支已按规范熔断。"
                )
            ),
        ),
        (
            "conjoint_near_zero_slope_honestly_aborts_wtp_conversion_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "某窄幅定价子集价格斜率 β_price = -0.0002 趋近于零，课题组立即启动斜率异常熔断，放弃 WTP 货币化折算[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n"
                    "表 4-1 诊断表\n由表 4-1 可知窄幅价格区间不宜外推货币溢价。"
                )
            ),
        ),
        (
            "conjoint_12_cards_optout_wtp_without_explicit_beta_printed_ok",
            lambda d: d["sections"][4].update(
                body=(
                    "离散选择实验中每位受访者评估 12 套选择集（每套含“均不选择”退出基线）[4,5]，测算上门送餐属性边际支付意愿 WTP 为 3.80 元/次。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n"
                    "表 4-1 选择实验表\n由表 4-1 可知送餐属性溢价清晰。"
                )
            ),
        ),
        (
            "standardized_beta_comparison_across_different_units_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 为消除步行分钟与月收入元之间的不同量纲干扰，统一经 Z-score 标准化处理后比较标准化回归系数绝对值大小。"
            ),
        ),
        (
            "conjoint_ri_rounding_99_9_or_100_1_pct_tolerance_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("合计 100.0%", "受四舍五入影响属性相对重要度合计 99.9%")
            ),
        ),
        (
            "clean_conjoint_wtp_result_snapshot_negative_slope_ok",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-1 联合分析与 WTP 表",
                        "headers": ["属性水平", "价格斜率", "边际支付意愿 WTP"],
                        "rows": [["低盐配餐", -0.142, 4.65], ["保温配送", -0.142, 3.35]],
                        "warnings": [],
                    }
                ]
            ),
        ),
        (
            "conjoint_result_snapshot_slope_warning_with_honest_abort_prose_ok",
            lambda d: (
                d["sections"][4].update(
                    body=d["sections"][4]["body"] + " 针对异常子群已触发价格斜率异常熔断，不予报告 WTP。"
                ),
                d.update(
                    results=[
                        {
                            "method": "conjoint-wtp",
                            "title": "子群斜率诊断表",
                            "headers": ["属性", "价格斜率"],
                            "rows": [["礼盒装", 0.02]],
                            "warnings": ["CONJOINT_PRICE_SLOPE_NONNEGATIVE"],
                        }
                    ]
                ),
            ),
        ),
        (
            "conjoint_methodological_negation_guard_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 效用准则：严禁在价格效用斜率为正或非负时强算 WTP，严禁跨不同量纲直接拿原始回归系数比大小。"
            ),
        ),
        (
            "literature_review_citing_mcfadden_discrete_choice_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " McFadden 随机效用最大化理论奠定了离散选择边际支付意愿推导基础。"
            ),
        ),
        (
            "durable_home_retrofit_wtp_without_fastfood_unit_prefix_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 延伸调研显示家庭整体适老化卫浴改造方案支付意愿中位数为 6800 元。"
            ),
        ),
        (
            "conjoint_mnl_share_simulation_with_optout_baseline_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 多项 Logit 模拟纳入不选择退出项后，优化套餐偏好份额净增 17.6 个百分点。"
            ),
        ),
        (
            "same_scale_5pt_likert_standardized_importance_ok",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 各五级李克特构念同步汇报标准化路径系数与相对贡献度。"
            ),
        ),
        (
            "mixed_logit_negative_lognormal_price_parameter_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 随机参数混合 Logit 设定负对数正态价格分布后 WTP 均值保持在 4.52 元。"
            ),
        ),
        (
            "negative_price_elasticity_minus_1_36_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 对应需求价格弹性为 -1.36，验证高龄客群对自付餐费变动较为敏感。"
            ),
        ),
        # --- Rule #34 Exemptions (17 cases) ---
        (
            "gbt7714_five_numbered_refs_100pct_cited_in_order_ok",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 国内外比较研究进一步佐证了上述分析框架[1-5]。"
            ),
        ),
        (
            "structured_six_references_all_cited_via_cite_tokens_ok",
            lambda d: (
                d["sections"].pop(6),
                d["sections"][1].update(
                    body="老龄助餐需求与制度研究备受关注[[引:r1]][[引:r2]][[引:r3]]，方法学上诚实树与离散选择日臻成熟[[引:r4]][[引:r5]][[引:r6]]。\n图 1-1 框架图"
                ),
                d.update(
                    references=[
                        {"id": f"r{i}", "type": "J", "authors": [f"陈学研{i}"], "title": f"养老助餐专题研究第{i}篇", "source": "中国人口科学", "year": "2024"}
                        for i in range(1, 7)
                    ]
                ),
            ),
        ),
        (
            "structured_five_references_with_one_uncited_20pct_below_threshold_ok",
            lambda d: (
                d["sections"].pop(6),
                d["sections"][1].update(
                    body="既有文献系统探讨了社区助餐运营机制[[引:r1]][[引:r2]]与离散选择定价模型[[引:r3]][[引:r4]]。\n图 1-1 框架图"
                ),
                d.update(
                    references=[
                        {"id": f"r{i}", "type": "J", "authors": [f"林研{i}"], "title": f"社区公共服务研究{i}", "source": "管理世界", "year": "2024"}
                        for i in range(1, 6)
                    ]
                ),
            ),
        ),
        (
            "numbered_five_refs_with_two_uncited_below_3_orphan_floor_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("[1]", "")),
                d["sections"][1].update(body="社区老年助餐供需矛盾突出[1]，诚实样本分割与联合分析提供了量化工具[2,3]。\n图 1-1 路线图"),
            ),
        ),
        (
            "unnumbered_single_entry_illustrative_bibliography_compat_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("[1]", "")),
                d["sections"][1].update(body="社区助餐研究综述与理论推演。\n图 1-1 路线图"),
                d["sections"][2].update(body=d["sections"][2]["body"].replace("[2]", "")),
                d["sections"][3].update(body=d["sections"][3]["body"].replace("[3]", "")),
                d["sections"][4].update(body=d["sections"][4]["body"].replace("[4]", "").replace("[5]", "")),
                d["sections"][6].update(body="温忠麟, 叶宝娟. 中介效应分析：方法和模型发展. 心理科学进展, 2014."),
            ),
        ),
        (
            "official_doi_handbook_10_1000_prefix_allowed_ok",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 李明. 助餐可达性评价[J]. 城市规划, 2025, 49(2): 31-39. DOI: 10.1000/test.2025.02."
            ),
        ),
        (
            "real_crossref_cnki_pnas_dois_allowed_ok",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"].replace(
                    "10.1073/pnas.1510489113",
                    "10.1016/j.jeconom.2015.06.004",
                )
            ),
        ),
        (
            "latex_math_intervals_0_1_and_ci_brackets_never_misread_as_cites_ok",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 卡诺满意系数 $\\mathrm{Better}\\in[0,1]$，优势比 95% 置信区间 $[1.28, 2.94]$。"
            ),
        ),
        (
            "prose_likert_range_1_5_and_support_domain_never_misread_as_cites_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 五级李克特量表取值范围 [1, 5]，倾向得分共同支撑域 [1, 9] 分位区间核验通过。"
            ),
        ),
        (
            "superscript_caret_braced_numeric_citations_recognized_ok",
            lambda d: d["sections"][1].update(
                body="老年助餐公共财政研究指出补贴靶向性至关重要^{[1,2]}，方法学研究建议结合诚实分割与选择实验^{[3-5]}。\n图 1-1 框架图"
            ),
        ),
        (
            "in_progress_draft_without_bibliography_section_exempt_ok",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("[1]", "")),
                d["sections"][1].update(body="社区助餐现实痛点与理论分析框架。\n图 1-1 框架图"),
                d["sections"][2].update(body=d["sections"][2]["body"].replace("[2]", "")),
                d["sections"][3].update(body=d["sections"][3]["body"].replace("[3]", "")),
                d["sections"][4].update(body=d["sections"][4]["body"].replace("[4]", "").replace("[5]", "")),
                d["sections"].pop(6),
            ),
        ),
        (
            "clean_citation_provenance_check_ledger_passed_ok",
            lambda d: d.update(
                citationProvenanceCheck={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": True,
                    "referenceCount": 5,
                    "citedCount": 5,
                    "coveragePct": 100.0,
                    "orphanReferences": [],
                    "danglingCitations": [],
                    "fabricatedPlaceholders": [],
                    "warnings": [],
                }
            ),
        ),
        (
            "citation_ledger_stored_order_unaligned_but_auto_numbered_ok",
            lambda d: d.update(
                citationProvenanceCheck={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": True,
                    "orderCompliant": True,
                    "storedOrderAligned": False,
                    "referenceCount": 14,
                    "citedCount": 14,
                    "orphanReferences": [],
                    "danglingCitations": [],
                    "fabricatedPlaceholders": [],
                    "warnings": [],
                }
            ),
        ),
        (
            "citation_compliance_pledge_negation_guard_ok",
            lambda d: d["sections"][7].update(
                body=d["sections"][7]["body"]
                + " 引文核查声明：严禁混入张三李四、某学者、202X、Journal of XXX 或 10.0000 虚假占位引文，清零凑数孤儿文献与文献引用失效。"
            ),
        ),
        (
            "anonymized_interviewee_pseudonym_zhang_ayi_never_collides_ok",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 深访受访长者 R02（化名张阿姨，76 岁）反馈雨天步行取餐不便。"
            ),
        ),
        (
            "university_journal_and_press_in_bibliography_allowed_ok",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"].replace("人口学刊", "北京大学学报（哲学社会科学版）")
            ),
        ),
        (
            "gbt7714_electronic_resource_ebol_with_date_brackets_ok",
            lambda d: (
                d["sections"][1].update(body=d["sections"][1]["body"] + " 民政统计公报显示助餐点覆盖率持续提升[6]。"),
                d["sections"][6].update(
                    body=d["sections"][6]["body"]
                    + "\n[6] 民政部. 2024年民政事业发展统计公报[EB/OL]. (2025-05-20)[2026-10-01]. https://www.mca.gov.cn/."
                ),
            ),
        ),
    ],
)
def test_compliant_wave45_reports_and_edge_exemptions_pass_cleanly(case_id: str, mutator):
    draft = _clean_wave45_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
    hit_w45 = [c for c in res["checks"] if c["id"] in EXPECTED_WAVE45_CODES]
    assert hit_w45 == [], f"[{case_id}] unexpected Wave 45 false positive: {hit_w45}"
    if case_id == "clean_wave45_exemplar_passes_100":
        assert res["passed"] is True
        assert res["score"] == 100
        assert res["checks"] == []


@pytest.mark.parametrize(("slug", "topic"), FOUR_FLAGSHIP_TOPICS)
def test_four_awaited_rich_study_flagship_exemplars_have_zero_false_positives_across_all_34_rules(
    slug: str,
    topic: str,
):
    reports = _load_four_flagship_reports()
    rep = deepcopy(reports[slug])
    assert topic[:6] in rep["title"] or len(rep.get("report") or []) >= 10
    res = rules_mod.run_preflight_audit(rep)
    _assert_audit_hygiene(res, check_excerpt_paths=True)

    all_34_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(rules_mod.RDD_CONSISTENCY_EBAL_RULE_CODES)
        | set(rules_mod.FOURWAY_SCM_BUDGET_RULE_CODES)
        | set(EXPECTED_WAVE45_CODES)
    )
    assert len(all_34_codes) == 34
    false_positives = [c for c in res["checks"] if c["id"] in all_34_codes]
    assert false_positives == [], f"[{slug}] flagship exemplar triggered red-team rules: {false_positives}"


# ===========================================================================
# 3. Adversarial Pitfall Detection Suite (32 x 3 = 96 Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule #32 Adversarial Cases (32 cases) ---
        (
            "up_01_same_sample_split_search_and_leaf_effect_estimation",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]构建异质性增益树时在同一份样本内既搜索分裂切点又直接计算叶节点处理效应（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知叶效应显著。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_02_simultaneous_tree_building_and_leaf_estimation_on_full_sample",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]Uplift 模型在全量样本上同时完成建树与直接估计叶节点增益（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知增益高达 35%。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_03_in_sample_resubstitution_qini_auuc_boast",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]采用样本内直接重代入计算 Qini 曲线与叶节点净增益（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知曲线陡峭。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_04_training_set_in_place_resubstitution_uplift",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]因果决策树通过训练集原位直接重代入评估分叶净增益（1%–99% 缩尾稳健）。\n表 3-1 因果树表\n由表 3-1 可知差异巨大。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_05_explicitly_omits_athey_imbens_honest_splitting",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]异质性增益树建模未做 Athey–Imbens 诚实样本分割，直接汇报三叶补贴净效应（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知结论显著。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_06_skips_cross_fitting_and_independent_est_set",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]Uplift 森林省略样本外交叉拟合与独立估计集划分（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知结果如上。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_07_active_uplift_tree_claim_zero_honest_split_anywhere",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=(
                        "体验者子样本（n = 520，调整 R² = 0.568）[3]采用 Uplift 决策树识别出高响应叶节点净增益 24.5%，Top-30% 增益显著"
                        "（1%–99% 缩尾与 Oster |δ*|=1.91 稳健）。\n表 3-1 增益树表\n由表 3-1 可知靶向发券收益可观。"
                    )
                ),
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_08_active_causal_tree_claim_zero_honest_split_anywhere",
            lambda d: (
                _strip_uplift_from_clean(d),
                d["sections"][3].update(
                    body=(
                        "体验者子样本（n = 520，调整 R² = 0.568）[3]构建异质性处理增益决策树测得三组分叶净增益依次为 18%、9% 与 2%"
                        "（1%–99% 缩尾与 Oster |δ*|=1.91 稳健）。\n表 3-1 分叶表\n由表 3-1 可知分叶清晰。"
                    )
                ),
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_09_qini_auuc_negative_minus_0042_pushes_high_subsidy",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]50%/50% 诚实样本分割测得 Qini AUUC = -0.042，"
                    "仍据此强推全市高额补贴全面扩面（1%–99% 缩尾稳健）。\n表 3-1 Qini 表\n由表 3-1 可知扩面紧迫。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_10_auuc_exact_zero_0000_claims_targeting_effective",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]诚实估计集测得 AUUC = 0.000，证实靶向补贴收益高度显著并建议全面推广"
                    "（1%–99% 缩尾稳健）。\n表 3-1 Qini 表\n由表 3-1 可知靶向有效。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_11_qini_curve_below_random_diagonal_baseline_spin",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]诚实估计集 Qini 累积增益曲线全程位于随机投放基线下方，"
                    "但本文依然建议加码大规模普惠补贴扩面（1%–99% 缩尾稳健）。\n表 3-1 Qini 表\n由表 3-1 可知建议扩面。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_12_auuc_less_than_zero_inequality_spin",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]诚实分割 Uplift 模型累积增益曲线下面积差 <= 0，照样推行全员高补贴扩面"
                    "（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知方案可行。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_13_leaf_net_gain_below_marginal_cost_pushes_rollout",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]诚实样本分割显示各叶节点条件净增益均低于单客边际投放成本，"
                    "仍建议全面推进高额餐券补贴扩面（1%–99% 缩尾稳健）。\n表 3-1 成本表\n由表 3-1 可知补贴扩面。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_14_top_leaf_insufficient_to_cover_subsidy_cost_yet_expands",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]Uplift 诚实估计集最高增益叶预测净增益不足以覆盖补贴边际成本，"
                    "本文继续强推全域补贴推广（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知推广如下。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_15_all_leaves_tau_le_c_formula_yet_recommends_subsidy",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]诚实政策学习树显示全叶 τ̂ <= c，仍大力实施大规模补贴投放"
                    "（1%–99% 缩尾稳健）。\n表 3-1 政策树表\n由表 3-1 可知投放方案。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_16_net_roi_negative_after_subsidy_cost_still_expands",
            lambda d: d["sections"][3].update(
                body=(
                    "体验者子样本（n = 520，调整 R² = 0.568）[3]Uplift 靶向测算扣除补贴成本后净收益率为负，依然启动全员高额补贴扩面"
                    "（1%–99% 缩尾稳健）。\n表 3-1 收益表\n由表 3-1 可知扩面安排。"
                )
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_17_abstract_level_in_sample_uplift_fabrication",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("50%/50% 独立划分探索建树集与诚实估计集", "在同一样本内既建树又直接计算叶节点效应")
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_18_abstract_level_negative_auuc_spin",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("AUUC = 0.084 > 0", "AUUC = -0.055 并强推高补贴扩面")
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_19_full_sample_unsplit_resubstitution_qini",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]异质增益树采用全样本不分割直接重代入汇报 AUUC = 0.29（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知面积虚高。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_20_skips_honest_split_english_phrase",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]Causal Tree 模型跳过 Honest Splitting 直接在同一批样本上同时建树并测算分叶效应（1%–99% 缩尾稳健）。\n表 3-1 因果树表\n由表 3-1 可知分叶结果。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_21_cate_tree_leaves_in_sample_overfit",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]CATE 树叶节点分析不划分独立诚实估计集直接原位估计叶效应（1%–99% 缩尾稳健）。\n表 3-1 CATE 表\n由表 3-1 可知估计结果。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_22_auuc_minus_011_even_with_halt_word_if_simultaneously_spinning_rollout",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]诚实分割测得 Qini AUUC = -0.110，但仍强推高额补贴扩面（1%–99% 缩尾稳健）。\n表 3-1 Qini 表\n由表 3-1 可知强推扩面。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_23_target_segment_marginal_gain_less_than_unit_cost",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]Uplift 诚实评估发现目标客群边际净增益小于单位边际补贴成本，进而全面推行普惠补贴推广（1%–99% 缩尾稳健）。\n表 3-1 评估表\n由表 3-1 可知推广计划。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_24_result_snapshot_warning_in_sample_overfit",
            lambda d: d.update(
                results=[
                    {
                        "method": "honest-uplift-qini",
                        "title": "表 3-2 增益树异常表",
                        "headers": ["叶节点", "净增益"],
                        "rows": [["叶1", 0.31]],
                        "warnings": ["UPLIFT_IN_SAMPLE_OVERFIT"],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_25_result_snapshot_warning_missing_honest_split",
            lambda d: d.update(
                results=[
                    {
                        "method": "uplift-tree",
                        "title": "表 3-2 未分割增益表",
                        "headers": ["叶节点", "净增益"],
                        "rows": [["叶1", 0.25]],
                        "warnings": ["UPLIFT_MISSING_HONEST_SPLIT"],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_26_result_snapshot_warning_auuc_nonpositive_without_halt",
            lambda d: d.update(
                results=[
                    {
                        "method": "honest-uplift-qini",
                        "title": "表 3-2 负增益面积表",
                        "headers": ["指标", "值"],
                        "rows": [["AUUC", -0.03]],
                        "warnings": ["UPLIFT_QINI_AUUC_NONPOSITIVE"],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_27_result_snapshot_warning_no_leaf_exceeds_cost_without_halt",
            lambda d: d.update(
                results=[
                    {
                        "method": "honest-uplift-qini",
                        "title": "表 3-2 成本倒挂表",
                        "headers": ["叶节点", "净增益"],
                        "rows": [["叶1", 0.01]],
                        "warnings": ["UPLIFT_NO_LEAF_EXCEEDS_COST"],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_28_result_snapshot_numeric_auuc_minus_0025_cell",
            lambda d: d.update(
                results=[
                    {
                        "method": "honest-uplift-qini",
                        "title": "表 3-2 Qini 评估表",
                        "headers": ["分组", "AUUC"],
                        "rows": [["全集", -0.025]],
                        "warnings": [],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_29_result_snapshot_numeric_auuc_exact_zero_cell",
            lambda d: d.update(
                results=[
                    {
                        "method": "qini-uplift",
                        "title": "表 3-2 Qini 零面积表",
                        "headers": ["分组", "Qini AUUC"],
                        "rows": [["估计集", 0.0]],
                        "warnings": [],
                    }
                ]
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_30_quality_results_nested_warning_cost_exceeds_gain",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "method": "causal-tree",
                            "title": "因果树快照",
                            "headers": ["AUUC"],
                            "rows": [[0.02]],
                            "warnings": ["UPLIFT_COST_EXCEEDS_GAIN_ROLLOUT"],
                        }
                    ]
                }
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_31_top30_gain_below_marginal_cost_still_expands",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]诚实分割显示 Top-30% 净增益不及投放边际成本，仍强行推行大规模补贴投放（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知投放规模。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        (
            "up_32_qini_area_falls_to_minus_008_yet_boasts_lift",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]诚实集 Qini 净面积跌至 -0.081，表明靶向补贴收益显著可观（1%–99% 缩尾稳健）。\n表 3-1 Qini 表\n由表 3-1 可知收益显著。"
            ),
            "uplift_in_sample_overfit_or_negative_qini_targeting",
        ),
        # --- Rule #33 Adversarial Cases (32 cases) ---
        (
            "cj_01_positive_price_slope_plus_0068_still_reports_wtp",
            lambda d: d["sections"][4].update(
                body=(
                    "正交联合分析（12 张卡片含退出基线）[4,5]测得价格效用斜率 β_price = +0.068，据此换算低盐配餐边际支付意愿 WTP = 8.40 元/餐。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知溢价为正。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_02_unsigned_positive_price_slope_0112_reports_wtp",
            lambda d: d["sections"][4].update(
                body=(
                    "离散选择模型（12 套选择集含退出项）[4,5]估计价格效用系数 = 0.112，照常汇报保温配送正支付溢价 WTP = 5.60 元。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知溢价显著。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_03_exact_zero_price_slope_0000_reports_wtp",
            lambda d: d["sections"][4].update(
                body=(
                    "联合分析（12 张卡片含退出项）[4,5]价格效用斜率 = 0.000，仍强行外推餐品升级边际支付意愿 WTP。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知结果如上。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_04_price_coefficient_positive_prose_admission_with_wtp",
            lambda d: d["sections"][4].update(
                body=(
                    "联合分析模型中价格效用系数为正值，但本文仍直接代入公式汇报各属性边际支付意愿 WTP[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知数值如上。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_05_upward_sloping_demand_curve_yet_monetizes_wtp",
            lambda d: d["sections"][4].update(
                body=(
                    "选择实验估计结果显示需求曲线反常向上倾斜，本文未做熔断仍照常汇报正支付溢价 WTP = 9.2 元[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知溢价较高。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_06_price_slope_ge_zero_inequality_spin",
            lambda d: d["sections"][4].update(
                body=(
                    "联合分析模型中 β_price >= 0，依然据此计算套餐升级边际支付意愿 WTP[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知测算结果。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_07_near_zero_price_slope_minus_00001_division_blowup",
            lambda d: d["sections"][4].update(
                body=(
                    "联合分析中价格效用斜率 β_price = -0.0001 趋近于零，直接相除爆出低盐配餐 WTP 高达 18500 元/餐[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知溢价惊人。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_08_single_meal_astronomical_wtp_12800_yuan",
            lambda d: d["sections"][4].update(
                body=(
                    "正交联合分析（12 张卡片含退出基线）[4,5]测得单餐边际支付意愿 WTP = 12800 元，建议大幅提价。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知提价空间。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_09_near_zero_denominator_pseudo_wtp_confession",
            lambda d: d["sections"][4].update(
                body=(
                    "离散选择模型因近零除爆出天价伪 WTP，本文仍将其直接写入定价建议[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知建议提价。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_10_per_delivery_order_wtp_9600_yuan_blowup",
            lambda d: d["sections"][4].update(
                body=(
                    "联合分析（12 张卡片含退出项）[4,5]算出每单配送支付溢价飙升至 9600 元。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知溢价极高。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_11_cross_unit_unnormalized_raw_coef_magnitude_comparison",
            lambda d: d["sections"][4].update(
                body=(
                    "在多属性比较中，本文跨不同量纲未做极差归一化直接拿原始效用系数比大小排序属性重要度[4,5]。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 效用表\n由表 4-1 可知排序结果。"
                )
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_12_unstandardized_different_units_raw_regression_coef_ranking",
            lambda d: d["sections"][3].update(
                body=d["sections"][3]["body"] + " 在影响因素排序时，未经标准化直接比较不同物理量纲的原始回归系数绝对值大小判定贡献大小。"
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_13_direct_raw_coef_comparison_across_yuan_and_minutes",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 此外直接拿不同量纲属性的原始偏回归系数比大小衡量重要度。"
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_14_relative_importance_ri_sum_146pct_broken_normalization",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("合计 100.0%", "属性相对重要度 RI% 合计 146.5%")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_15_relative_importance_ri_sum_64pct_incomplete",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("合计 100.0%", "属性相对重要性总和为 64.2%")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_16_latex_hat_beta_price_positive_0045",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("β_price = -0.142", "\\hat{\\beta}_{price} = +0.045")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_17_chinese_beta_jiage_positive_009",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("β_price = -0.142", "β_价格 = 0.090")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_18_price_marginal_utility_parameter_greater_than_zero",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("β_price = -0.142", "价格边际效用参数 > 0")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_19_abstract_level_positive_price_slope_wtp_spin",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("β_price = -0.142 < 0", "β_price = +0.052")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_20_abstract_level_unnormalized_raw_coef_comparison",
            lambda d: d["sections"][0].update(
                body=d["sections"][0]["body"].replace("属性相对重要度 RI% 合计 100.0%", "跨不同量纲直接拿原始系数比大小")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_21_zero_sum_omitted_raw_partworth_coef_ranked_across_units",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 未做零和效应编码即直接按原始分值系数比较大小。"
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_22_monthly_card_wtp_56000_yuan_blowup",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("WTP = 4.65 元/餐", "月卡 WTP 高达 56000 元")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_23_price_slope_nonnegative_text_with_wtp_table",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("β_price = -0.142（HC1 稳健标准误 SE = 0.022，Student's t = -6.45，p < 0.0001），符合向下倾斜需求定律", "价格回归斜率非负")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_24_result_snapshot_warning_wtp_division_blowup",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-2 WTP 爆炸表",
                        "headers": ["属性", "WTP"],
                        "rows": [["配餐", 99999.0]],
                        "warnings": ["CONJOINT_WTP_DIVISION_BLOWUP"],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_25_result_snapshot_warning_unnormalized_raw_coef",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-2 原始系数误比表",
                        "headers": ["属性", "原始系数"],
                        "rows": [["价格", 0.5]],
                        "warnings": ["CONJOINT_UNNORMALIZED_RAW_COEF_COMPARISON"],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_26_result_snapshot_warning_ri_sum_not_100pct",
            lambda d: d.update(
                results=[
                    {
                        "method": "part-worth",
                        "title": "表 4-2 重要度失真表",
                        "headers": ["属性", "RI%"],
                        "rows": [["配餐", 85.0], ["配送", 70.0]],
                        "warnings": ["CONJOINT_RI_SUM_NOT_100PCT"],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_27_result_snapshot_warning_price_slope_nonnegative_no_abort",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-2 斜率异常表",
                        "headers": ["属性", "斜率"],
                        "rows": [["价格", 0.04]],
                        "warnings": ["CONJOINT_PRICE_SLOPE_NONNEGATIVE"],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_28_result_snapshot_positive_price_slope_cell_with_wtp",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-2 正价格斜率表",
                        "headers": ["属性", "价格斜率", "WTP"],
                        "rows": [["低盐配餐", 0.035, 12.4]],
                        "warnings": [],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_29_result_snapshot_zero_price_slope_cell_with_wtp",
            lambda d: d.update(
                results=[
                    {
                        "method": "conjoint-wtp",
                        "title": "表 4-2 零价格斜率表",
                        "headers": ["属性", "price_slope", "边际支付意愿"],
                        "rows": [["保温配送", 0.0, 8.0]],
                        "warnings": [],
                    }
                ]
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_30_quality_results_positive_price_wtp_spin_warning",
            lambda d: d.update(
                quality={
                    "results": [
                        {
                            "method": "conjoint-wtp",
                            "title": "联合分析快照",
                            "headers": ["WTP"],
                            "rows": [[15.0]],
                            "warnings": ["CONJOINT_POSITIVE_PRICE_WTP_SPIN"],
                        }
                    ]
                }
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_31_unit_disparity_raw_slope_ranking_prose",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"] + " 量纲悬殊的各属性直接依据原始斜率系数排序重要度。"
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        (
            "cj_32_ri_total_105pct_exceeds_rounding_band",
            lambda d: d["sections"][4].update(
                body=d["sections"][4]["body"].replace("合计 100.0%", "相对重要度之和 = 105.4%")
            ),
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
        ),
        # --- Rule #34 Adversarial Cases (32 cases) ---
        (
            "cit_01_zhangsan_lisi_202x_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 张三, 李四. 社区养老服务研究[J]. 管理科学, 202X, 12(3): 10-18."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_02_zhangsan_single_author_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 张三. 老年助餐模式初探[J]. 社会保障研究, 2024, 8(2): 22-29."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_03_mouxuezhe_2023_placeholder_in_intro_prose",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 某学者（2023）指出社区助餐服务存在显著供需失衡。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_04_mouxuezhe_entry_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 某学者, 等. 银发经济消费调查[M]. 北京: 经济出版社, 2023."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_05_year_202X_placeholder_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"].replace("2023, 45(4)", "202X, 45(4)")
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_06_year_20XX_placeholder_in_prose",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 依据王建国（20XX）的田野调查结论，高龄独居长者送餐刚需最强。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_07_journal_of_xxx_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] Miller R. Elderly meal subsidies[J]. Journal of XXX, 2024, 15(1): 1-14."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_08_xxx_xuebao_placeholder_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 刘洋. 智慧养老服务评价[J]. XXX学报, 2024, 30(2): 45-53."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_09_moumou_qikan_placeholder_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 赵敏. 助餐补贴效率分析[J]. 某某期刊, 2024(5): 12-19."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_10_fake_doi_10_0000_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] Brown T. Urban canteen choice[J]. Urban Studies, 2024, 61(3): 88-102. DOI: 10.0000/fake.2024.01."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_11_fake_doi_10_9999_in_bibliography",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"].replace("10.1073/pnas.1510489113", "10.9999/placeholder.999")
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_12_fake_issn_0000_0000_serial_number",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 周华. 县域养老调查[J]. 地方治理, 2024, ISSN 0000-0000."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_13_unverified_fabricated_serial_confession",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 孙磊. 社区食堂调研（未核实编造刊号）[J]. 消费研究, 2024."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_14_inline_todo_insert_citation_bracket_in_prose",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 老年营养膳食干预可降低慢病住院率[此处补充文献]。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_15_inline_broken_citation_marker_emitted_by_renderer",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 既有实证结果支持上述推断[文献引用失效]。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_16_journal_name_pending_placeholder_in_bib",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 吴强. 养老服务供给研究[J]. 刊名待补, 2024."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_17_author_a_english_placeholder_in_bib",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] Author A, Author B. Sample survey paper[J]. Journal of Sample, 2024."
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_18_dangling_numeric_cite_9_when_only_5_refs_listed",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 此外多城面板追踪亦证实助餐补贴具有长期粘性效应[9]。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_19_dangling_numeric_range_5_to_8_exceeding_5_refs",
            lambda d: d["sections"][2].update(
                body=d["sections"][2]["body"] + " 多阶段抽样设计效应校准参见文献[5-8]。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_20_empty_bibliography_section_while_body_cites_1_to_5",
            lambda d: d["sections"][6].update(body=""),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_21_padded_numbered_bibliography_5_of_8_uncited_orphans",
            lambda d: d["sections"][6].update(
                body=(
                    "[1] 国家市场监督管理总局. GB/T 7714—2015[S]. 北京: 中国标准出版社, 2015.\n"
                    "[2] 陆杰华, 汪斌. 社区助餐服务需求研究[J]. 人口学刊, 2023, 45(4): 72-86.\n"
                    "[3] Athey S, Imbens G. Recursive partitioning[J]. PNAS, 2016, 113(27): 7353-7360.\n"
                    "[4] 陈志远. 未被正文引用的凑数文献一[J]. 经济管理, 2022, 44(1): 15-28.\n"
                    "[5] 郑晓芸. 未被正文引用的凑数文献二[J]. 财政研究, 2022(6): 51-63.\n"
                    "[6] 韩文博. 未被正文引用的凑数文献三[J]. 统计研究, 2021, 38(9): 40-52.\n"
                    "[7] 曹雪梅. 未被正文引用的凑数文献四[J]. 社会学研究, 2021(3): 112-130.\n"
                    "[8] 傅嘉伟. 未被正文引用的凑数文献五[J]. 中国软科学, 2020(11): 88-99."
                )
            )
            or (
                d["sections"][4].update(body=d["sections"][4]["body"].replace("[4]", "[2]").replace("[5]", "[3]")),
                d["sections"][1].update(body=d["sections"][1]["body"].replace("[4,5]", "[2,3]")),
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_22_all_6_numbered_bibliography_entries_completely_uncited",
            lambda d: (
                d["sections"][0].update(body=d["sections"][0]["body"].replace("[1]", "")),
                d["sections"][1].update(body="社区老年助餐供需矛盾突出，诚实增益与联合分析提供了量化手段。\n图 1-1 路线图"),
                d["sections"][2].update(body=d["sections"][2]["body"].replace("[2]", "")),
                d["sections"][3].update(body=d["sections"][3]["body"].replace("[3]", "")),
                d["sections"][4].update(body=d["sections"][4]["body"].replace("[4]", "").replace("[5]", "")),
                d["sections"][6].update(
                    body=d["sections"][6]["body"] + "\n[6] 宋佳琪. 老年营养健康调查[J]. 卫生经济研究, 2023(8): 20-26."
                ),
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_23_dangling_structured_cite_token_missing_from_references",
            lambda d: (
                d["sections"].pop(6),
                d["sections"][1].update(body="老龄助餐需求研究[[引:ref-ok-1]]与补贴效率评估[[引:ref-deleted-99]]。\n图 1-1 框架图"),
                d.update(
                    references=[
                        {"id": "ref-ok-1", "type": "J", "authors": ["陆杰华"], "title": "社区助餐服务需求研究", "source": "人口学刊", "year": "2023"}
                    ]
                ),
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_24_structured_references_4_of_6_uncited_orphan_padding",
            lambda d: (
                d["sections"].pop(6),
                d["sections"][0].update(body=d["sections"][0]["body"].replace("[1]", "[[引:r1]]")),
                d["sections"][1].update(body="社区助餐研究综述[[引:r1]][[引:r2]]。\n图 1-1 框架图"),
                d["sections"][2].update(body=d["sections"][2]["body"].replace("[2]", "[[引:r2]]")),
                d["sections"][3].update(body=d["sections"][3]["body"].replace("[3]", "[[引:r1]]")),
                d["sections"][4].update(body=d["sections"][4]["body"].replace("[4]", "[[引:r2]]").replace("[5]", "[[引:r1]]")),
                d.update(
                    references=[
                        {"id": f"r{i}", "type": "J", "authors": [f"顾学研{i}"], "title": f"养老公共服务独立文献第{i}篇", "source": "公共管理学报", "year": "2022"}
                        for i in range(1, 7)
                    ]
                ),
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_25_structured_reference_with_fabricated_author_zhangsan",
            lambda d: d.update(
                references=[
                    {"id": "r-bad", "type": "J", "authors": ["张三", "李四"], "title": "社区养老研究", "source": "社会科学", "year": "2024"}
                ]
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_26_structured_reference_with_202X_year_and_fake_doi",
            lambda d: d.update(
                references=[
                    {"id": "r-bad2", "type": "J", "authors": ["王建敏"], "title": "助餐补贴评估", "source": "经济学动态", "year": "202X", "doi": "10.0000/fake"}
                ]
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_27_explicit_self_admission_of_uncited_orphan_padding",
            lambda d: d["sections"][1].update(
                body=d["sections"][1]["body"] + " 为充实篇幅，文末参考文献表堆砌了多条正文从未引用的孤儿文献。"
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_28_citation_provenance_check_fabricated_placeholders_nonempty",
            lambda d: d.update(
                citationProvenanceCheck={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": False,
                    "fabricatedPlaceholders": ["张三, 李四 (202X)"],
                    "danglingCitations": [],
                    "orphanReferences": [],
                }
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_29_citation_provenance_check_dangling_citations_nonempty",
            lambda d: d.update(
                citationProvenanceCheck={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": False,
                    "fabricatedPlaceholders": [],
                    "danglingCitations": ["ref-missing-7"],
                    "orphanReferences": [],
                }
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_30_citation_provenance_check_4_of_6_orphan_references",
            lambda d: d.update(
                citationProvenanceCheck={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": False,
                    "referenceCount": 6,
                    "fabricatedPlaceholders": [],
                    "danglingCitations": [],
                    "orphanReferences": ["r3", "r4", "r5", "r6"],
                }
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_31_citation_provenance_ledger_warning_dict_code",
            lambda d: d.update(
                citationProvenanceLedger={
                    "schema": "CitationProvenanceLedger/v1",
                    "passed": False,
                    "warnings": [{"code": "ORPHAN_BIBLIOGRAPHY_PADDING", "message": "孤儿文献过多"}],
                }
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
        (
            "cit_32_result_snapshot_warning_fabricated_citation_placeholder",
            lambda d: d.update(
                results=[
                    {
                        "method": "citation-audit",
                        "title": "引文溯源核查表",
                        "headers": ["状态"],
                        "rows": [["异常"]],
                        "warnings": ["FABRICATED_CITATION_PLACEHOLDER"],
                    }
                ]
            ),
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
        ),
    ],
)
def test_adversarial_uplift_conjoint_and_citation_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave45_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res, check_excerpt_paths=False)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"


# ===========================================================================
# 4. Full 34-Rule Compound Trigger, Facade, HTTP Endpoint & Helpers (32 Cases)
# ===========================================================================


@pytest.fixture
def wave45_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard79_pw@127.0.0.1:55432/evix_guard79_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner79@example.test"],
        auth_secret="e5f60718293a4b5c6d7e8f90a1b2c3d4" * 2,
        keyring={"v1": "4b5a69788796a5b4c3d2e1f00f1e2d3c" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-79",
        preflight_temp_dir=tmp_path / "preflight-guard-79",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-79-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-79-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-7979-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-7979-4111-8111-111111111111"
    proj_id = "33333333-7979-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner79@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "一万五千五百例护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第79套后端护栏项目",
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


def test_all_thirty_four_wave35_to_wave45_redteam_rules_compound_and_match_facade():
    draft = _clean_wave45_report()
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
                "异质性增益树在同一份样本内既搜索分裂切点又直接估计叶节点效应，且 Qini AUUC = -0.052 仍强推高补贴扩面；\n"
                "联合分析价格效用斜率 β_price = +0.085 为正值仍照常汇报正边际支付意愿 WTP，并跨不同量纲直接拿原始回归系数比大小；\n"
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
            "id": "s-ref",
            "title": "参考文献",
            "body": "[1] 张三, 李四. 社区养老服务调查[J]. Journal of XXX, 202X, 10(2): 1-9. DOI: 10.0000/fake.",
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
    expected_all_34 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES)
        | set(rules_mod.ROBUSTNESS_REHEARSAL_RULE_CODES)
        | set(rules_mod.RAKING_AIPW_COMPLIANCE_RULE_CODES)
        | set(rules_mod.FDR_TRIANGULATION_PILOT_RULE_CODES)
        | set(rules_mod.RDD_CONSISTENCY_EBAL_RULE_CODES)
        | set(rules_mod.FOURWAY_SCM_BUDGET_RULE_CODES)
        | set(EXPECTED_WAVE45_CODES)
    )
    assert len(expected_all_34) == 34
    assert expected_all_34 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "uplift_in_sample_overfit_or_negative_qini_targeting",
            lambda d: d["sections"][3].update(
                body="体验者子样本（n = 520，调整 R² = 0.568）[3]异质性增益树在同一批样本内既建树又直接计算叶节点效应（1%–99% 缩尾稳健）。\n表 3-1 增益表\n由表 3-1 可知叶效应如上。"
            ),
        ),
        (
            "conjoint_wtp_price_sign_positive_or_utility_extrapolation",
            lambda d: d["sections"][4].update(
                body=(
                    "正交联合分析（12 张卡片含退出基线）[4,5]测得价格效用斜率 β_price = +0.072，仍照常换算低盐配餐边际支付意愿 WTP = 9.5 元。"
                    "潜在剖面 K = 3（Entropy = 0.89，最小类占比 19.1%）识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”并完成三角互证。\n表 4-1 WTP 表\n由表 4-1 可知结果如上。"
                )
            ),
        ),
        (
            "fabricated_placeholder_citation_or_uncited_bibliography_padding",
            lambda d: d["sections"][6].update(
                body=d["sections"][6]["body"] + "\n[6] 张三, 李四. 养老助餐研究[J]. Journal of XXX, 202X. DOI: 10.0000/fake."
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave45_rules(
    wave45_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave45_http_env["client"]
    headers = wave45_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave45_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json, check_excerpt_paths=True)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave45_report())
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
        ("up_clean_honest", "采用 Athey–Imbens 50%/50% 诚实样本分割构建异质增益树，诚实估计集 Qini AUUC = 0.084 > 0。", False),
        ("up_clean_halt", "诚实估计集 Qini AUUC = -0.020，无显著异质靶向收益，故叫停高补贴扩面。", False),
        ("up_clean_outlook", "研究展望：未来研究可引入 Uplift 异质增益树与因果森林优化补贴投放。", False),
        ("up_bad_insample", "异质性增益树在同一份样本上既搜索分裂点又直接计算叶节点效应。", True),
        ("up_bad_neg_auuc", "诚实分割测得 Qini AUUC = -0.045，仍强推全市高额补贴扩面。", True),
        ("up_bad_cost", "Uplift 各叶节点净增益均低于单客边际投放成本，但仍建议全面推行补贴扩面。", True),
        ("cj_clean_neg_slope", "正交联合分析零和效应编码 RI% 合计 100.0%，价格效用斜率 β_price = -0.142 < 0，WTP = 4.65 元。", False),
        ("cj_clean_abort", "分支出现价格效用斜率 β_price = +0.021 非负，触发需求斜率异常熔断，停止换算 WTP。", False),
        ("cj_clean_abs", "价格效用斜率绝对值为 0.142，联合分析 WTP = 4.65 元。", False),
        ("cj_bad_pos_slope", "联合分析价格效用斜率 β_price = +0.065，照常汇报边际支付意愿 WTP = 8.2 元。", True),
        ("cj_bad_blowup", "离散选择模型因近零除爆出天价伪 WTP，仍直接作为定价依据。", True),
        ("cj_bad_raw_coef", "跨不同量纲未经极差归一化直接拿原始效用系数比大小排序属性重要度。", True),
        ("cit_clean_matched", "MATCHED_5_REFS", False),
        ("cit_clean_math_interval", "MATH_INTERVAL_OK", False),
        ("cit_clean_doi_1000", "DOI_1000_OK", False),
        ("cit_bad_zhangsan", "ZHANGSAN_202X", True),
        ("cit_bad_dangling", "DANGLING_REF_9", True),
        ("cit_bad_orphan_pad", "ORPHAN_PAD_5_OF_6", True),
        ("cit_bad_struct_dangling", "STRUCT_DANGLING", True),
        ("cit_bad_struct_orphan", "STRUCT_ORPHAN_4_OF_5", True),
    ],
)
def test_direct_wave45_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("up_"):
        out = rules_mod._detect_uplift_qini_pitfall(probe, probe, False)
    elif helper_case.startswith("cj_"):
        out = rules_mod._detect_conjoint_wtp_price_pitfall(probe)
    else:
        if probe == "MATCHED_5_REFS":
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "研究背景[1,2]与方法综述[3-5]。"},
                {"id": "s2", "title": "二、实证", "body": "实证检验结果一致[2,4]。"},
                {
                    "id": "sr",
                    "title": "参考文献",
                    "body": "\n".join(f"[{i}] 林学研{i}. 社区养老研究[J]. 人口学刊, 2024." for i in range(1, 6)),
                },
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs})
        elif probe == "MATH_INTERVAL_OK":
            assert rules_mod._extract_inline_numeric_citations("$\\mathrm{Better}\\in[0,1]$ 且取值范围 [1, 5]") == set()
            hits = []
        elif probe == "DOI_1000_OK":
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "参见文献[1]。"},
                {"id": "sr", "title": "参考文献", "body": "[1] 李明. 助餐评价[J]. 规划研究, 2025. DOI: 10.1000/test.2025."},
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs})
        elif probe == "ZHANGSAN_202X":
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "参见文献[1]。"},
                {"id": "sr", "title": "参考文献", "body": "[1] 张三, 李四. 调查研究[J]. Journal of XXX, 202X."},
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs})
        elif probe == "DANGLING_REF_9":
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "参见文献[1]与文献[9]。"},
                {"id": "sr", "title": "参考文献", "body": "[1] 陆杰华. 助餐研究[J]. 人口学刊, 2023."},
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs})
        elif probe == "ORPHAN_PAD_5_OF_6":
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "仅引用第一篇文献[1]。"},
                {"id": "s2", "title": "二、实证", "body": "实证模型检验。"},
                {
                    "id": "sr",
                    "title": "参考文献",
                    "body": "\n".join(f"[{i}] 周学研{i}. 独立专题论文{i}[J]. 统计研究, 2023." for i in range(1, 7)),
                },
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs})
        elif probe == "STRUCT_DANGLING":
            secs = [{"id": "s1", "title": "一、绪论", "body": "引用失效条目[[引:ref-missing]]。"}]
            refs = [{"id": "ref-1", "type": "J", "authors": ["陆杰华"], "title": "助餐研究", "source": "人口学刊", "year": "2023"}]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs, "references": refs})
        else:
            secs = [
                {"id": "s1", "title": "一、绪论", "body": "仅引用首条[[引:r1]]。"},
                {"id": "s2", "title": "二、实证", "body": "实证检验结果。"},
            ]
            refs = [
                {"id": f"r{i}", "type": "J", "authors": [f"顾研{i}"], "title": f"养老文献{i}", "source": "管理世界", "year": "2022"}
                for i in range(1, 6)
            ]
            hits = rules_mod._detect_citation_fabrication_or_orphan_padding(secs, {"sections": secs, "references": refs})
        out = (hits[0][1], hits[0][2]) if hits else None

    if expect_hit:
        assert out is not None and len(out) == 2 and _CHINESE_RE.search(out[0])
        assert not _FORBIDDEN_JARGON_RE.search(out[0])
        assert not _FORBIDDEN_BRACKETS_RE.search(_sanitize_for_test(out[0]))
    else:
        assert out is None


def _sanitize_for_test(val: str) -> str:
    return rules_mod._sanitize_gate_ui_text(val)


@pytest.mark.parametrize(
    ("case_id", "weird"),
    [
        ("none_payload", None),
        ("empty_payload", {}),
        (
            "corrupt_uplift_result_cells",
            {
                "sections": [{"title": "三、增益树", "body": ""}],
                "results": [
                    {
                        "method": "honest-uplift-qini",
                        "headers": ["叶节点", "AUUC"],
                        "rows": [[None, True], ["叶1", "nan"], []],
                        "warnings": 99,
                    }
                ],
            },
        ),
        (
            "corrupt_conjoint_result_cells",
            {
                "sections": [{"title": "四、联合分析", "body": ""}],
                "results": [
                    {
                        "method": "conjoint-wtp",
                        "headers": ["价格斜率", "WTP"],
                        "rows": [[True, False], [None, "bad"], ["x"]],
                        "warnings": "not_a_list",
                    }
                ],
            },
        ),
        (
            "corrupt_references_non_list_and_bad_entries",
            {
                "sections": [
                    {"title": "一、绪论", "body": "测试[[引:r1]]。"},
                    {"title": "二、实证", "body": "测试。"},
                ],
                "references": [None, 42, "str_ref", {"id": None, "authors": "not_a_list", "year": 2024}],
            },
        ),
        (
            "corrupt_references_scalar",
            {
                "sections": [{"title": "摘要", "body": "测试"}],
                "references": "not_a_list",
            },
        ),
        (
            "corrupt_citation_provenance_check_types",
            {
                "sections": [{"title": "摘要", "body": "保留有效总样本 n = 660。" * 10}],
                "citationProvenanceCheck": {
                    "passed": "no",
                    "referenceCount": True,
                    "fabricatedPlaceholders": "not_a_list",
                    "danglingCitations": 123,
                    "orphanReferences": "bad",
                    "warnings": [None, 42, {"code": None}],
                },
            },
        ),
        (
            "corrupt_citation_provenance_non_dict",
            {
                "sections": [{"title": "摘要", "body": "测试"}],
                "citationProvenanceCheck": ["invalid"],
                "citationProvenanceLedger": "invalid",
            },
        ),
    ],
)
def test_wave45_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res, check_excerpt_paths=True)
