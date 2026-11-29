"""Permanent CI guard #56 (CI-BE-56): Psychometric AVE/HTMT/Fornell-Larcker, Spatial Moran & Zero-Cost ROI Red-Team Guard (Wave 39).

Locks down the 3 high-order anti-fabrication red-team interceptors in
`apps/backend/src/multi_agent/pre_submission_rules.py` (re-exported via `pre_submission_gate.py`
and served on `POST /api/reports/preflight-audit`), completing the 16-rule cross-stack red-team
arsenal across Waves 35-39:
1. `sem_missing_ave_or_fornell_larcker` <-> `semMissingAveOrDiscriminant`:
   - Catches multi-latent `CFA/SEM` models that omit convergent validity (`AVE/CR`) across the entire
     report, or force structural path modeling when `AVE < 0.50`, `CR < 0.70`, `sqrt(AVE) < |r|`
     (Fornell-Larcker failure), or `HTMT >= 0.90` without item purification or construct merging;
   - Preserves `AVE >= 0.50` & `CR >= 0.70` (including LaTeX `\\mathrm{AVE}=0.69/0.70...` and
     cross-section chapter introductions in `rich-study.ts`), item-deletion / construct-consolidation
     remediation notes, and brief 1-sentence generic summary mentions.
2. `spatial_spillover_without_moran_test` <-> `spatialClaimWithoutMoran`:
   - Catches claims of spatial spillover (`空间溢出效应`), spatial autocorrelation (`空间自相关`),
     spatial lag/Durbin/error effects, or regional spatial clustering (`区域空间集聚`) without any
     `Moran's I`, `Geary's C`, `LISA`, or spatial weight matrix test, or spinning non-significant
     `Moran's I` (`p >= 0.05`) as significant spatial clustering;
   - Preserves genuine `Moran's I / Geary's C / LISA` analyses, honest null spatial results,
     limitation/future-research outlooks, and physical indoor space descriptions.
3. `unrealistic_zero_cost_roi_claim` <-> `unrealisticZeroCostRoi`:
   - Catches implausible action-chapter promises such as zero-cost / zero-budget inputs achieving
     `100%` satisfaction/conversion or doubling revenue/sales (`零成本实现 100% 满意度 / 业绩翻倍`),
     standalone `100%` customer satisfaction / retention guarantees, and astronomical `ROI` multiples;
   - Preserves legitimate `100%` operational compliance indicators (`核心规则 100% 事前明示率`) and
     compositional weight totals (`相对重要性合计 100%`).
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
EXPECTED_WAVE39_CODES = (
    "sem_missing_ave_or_fornell_larcker",
    "spatial_spillover_without_moran_test",
    "unrealistic_zero_cost_roi_claim",
)
EXPECTED_WAVE39_PARITY_MAP = {
    "sem_missing_ave_or_fornell_larcker": "semMissingAveOrDiscriminant",
    "spatial_spillover_without_moran_test": "spatialClaimWithoutMoran",
    "unrealistic_zero_cost_roi_claim": "unrealisticZeroCostRoi",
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


def _clean_wave39_report(**overrides: Any) -> dict[str, Any]:
    abstract_body = (
        "围绕县域社区智慧助餐供需匹配、空间可达性与银龄复购意愿张力，本研究在匿名盲审规范下采用三阶段分层概率比例抽样，"
        "结合设计效应 Deff = 1.36 核算样本并回收有效问卷 648 份。综合运用四因子验证性因子与结构方程模型、全局与局部空间自相关检验、"
        "潜在剖面分群开展递进诊断，发现餐品适老性与规则透明度同持续就餐意愿呈显著正向关联（p < 0.0001），"
        "并在横截面观测边界内面向价格敏感观望型等细分客群制定带边际预算约束与超限止损红线的可考核改进方案。"
    )
    payload: dict[str, Any] = {
        "title": "银龄餐桌的效度与空间图谱：社区智慧助餐潜变量机制与空间集聚调查研究",
        "subtitle": "基于 648 份三阶段分层抽样问卷的实证检验",
        "competitionName": rules_mod.DEFAULT_COMPETITION_17,
        "expectedEdition": 17,
        "requireBlindReview": True,
        "estimatedPages": 56,
        "sections": [
            {"id": "s-abs", "title": "摘要", "body": abstract_body},
            {
                "id": "s-design",
                "title": "二、抽样设计与数据质量核验",
                "body": "采用街道—社区—住户三阶段分层抽样（Deff = 1.36，有效样本 n=648），正文保留构念维度映射表（Q5–Q16）。\n表 2-1 抽样框与配额表",
            },
            {
                "id": "s-sem",
                "title": "三、潜变量聚合与区分效度及结构方程检验",
                "body": (
                    "建立四因子验证性因子分析与结构方程模型，各潜变量组合信度 CR 介于 0.84 至 0.90，平均方差萃取量 AVE 依次为 0.63/0.67/0.65/0.71（均高于 0.50），"
                    "Fornell-Larcker 对角线 AVE 平方根均大于构念间最大相关系数，异质单质比率 HTMT 峰值 0.74 < 0.85；"
                    "整体适配度 RMSEA = 0.044，CFI = 0.958，TLI = 0.949。\n表 3-1 潜变量聚合效度与区分效度矩阵"
                ),
            },
            {
                "id": "s-spatial",
                "title": "四、社区助餐满意度空间自相关与局部集聚诊断",
                "body": (
                    "基于样本街道空间反距离行标准化权重矩阵开展空间检验，全局 Moran's I = 0.318（Z = 4.12，p < 0.0001），"
                    "局部 LISA 散点识别出老城核心片区呈高—高集聚、远郊新建社区呈低—低洼地格局，表现出正向空间集聚特征。\n图 4-1 莫兰散点图"
                ),
            },
            {
                "id": "s-lpa",
                "title": "五、潜在剖面分群画像",
                "body": (
                    "潜在剖面模型选定 K=3（BIC 最小，Entropy = 0.87，最小类别占比 17.6%），识别出“刚需高频依赖型”、“价格敏感观望型”与“品质审慎偶发型”三类客群。\n"
                    "表 5-1 潜在剖面优选表"
                ),
            },
            {
                "id": "s-act",
                "title": "六、分群靶向改进建议与预算止损闭环",
                "body": (
                    "面向“价格敏感观望型”客群，由街道民生办联合助餐运营方推行阶梯错峰补贴券，以核心规则 100% 事前明示率及 30 天试点复购率提升 8%–12% 验收，"
                    "单客边际补贴成本控制在 2.5 元以内，若连续两周推广 ROI < 1.15 则触发止损重配；"
                    "针对“刚需高频依赖型”高龄长者优化热链保温配送频次。\n表 6-1 实施方案与止损红线"
                ),
            },
            {
                "id": "s-app",
                "title": "附录 合规与辅助工具透明披露",
                "body": "调研团队脱敏为某高校调研小组，指导教师：已脱敏。文末附第十七届辅助工具使用说明（人机协同台账）。",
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
# 1. Registry Constants, 16-Rule Unified Bijection & Stdlib-Only Purity
# ===========================================================================


def test_psychometric_spatial_rule_codes_and_16_rule_disjoint_bijection():
    assert rules_mod.PSYCHOMETRIC_SPATIAL_RULE_CODES == EXPECTED_WAVE39_CODES
    assert rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP == EXPECTED_WAVE39_PARITY_MAP
    assert set(rules_mod.PSYCHOMETRIC_SPATIAL_RULES.keys()) == set(EXPECTED_WAVE39_CODES)

    # Full 16-rule cross-stack anti-fabrication registry across Waves 35-39
    merged_parity = {
        **rules_mod.GRAND_FINALS_BENCHMARK_PARITY_MAP,
        **rules_mod.NARRATIVE_COHERENCE_BENCHMARK_PARITY_MAP,
        **rules_mod.ECONOMETRIC_AND_VOLUME_BENCHMARK_PARITY_MAP,
        **rules_mod.ORDINAL_LPA_IPA_BENCHMARK_PARITY_MAP,
        **rules_mod.PSYCHOMETRIC_SPATIAL_BENCHMARK_PARITY_MAP,
    }
    assert len(merged_parity) == 16
    assert len(set(merged_parity.values())) == 16

    for code, ts_id in EXPECTED_WAVE39_PARITY_MAP.items():
        meta = rules_mod.PSYCHOMETRIC_SPATIAL_RULES[code]
        assert meta["id"] == code
        assert meta["benchmarkId"] == ts_id
        assert meta["category"] == "statistics"
        assert meta["severity"] == "error"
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
# 2. Compliant Exemplar & Edge-Case Exemption Suite (22 Zero-False-Positive Cases)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator"),
    [
        ("clean_wave39_exemplar_passes_100", lambda _d: None),
        (
            "sem_latex_mathrm_ave_and_cr_slash_separated_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "本节建立包含 12 项观测题项的四因子验证性测量（各潜变量聚敛效度 $\\mathrm{AVE}=0.69/0.70/0.70/0.71$，"
                    "组合信度 $\\mathrm{CR}=0.87/0.87/0.87/0.88$）与局部中介结构方程模型。\n表 3-1 结构方程"
                )
            ),
        ),
        (
            "sem_chapter_intro_previewing_cfa_sem_while_subsection_reports_ave_cr_ok",
            lambda d: d["sections"].insert(
                2,
                {
                    "id": "s-ch-intro",
                    "title": "三、影响因素多模型总览",
                    "body": "本节联合九自变量 OLS 回归与多潜变量验证性结构方程模型（CFA/SEM）剥离净效应。",
                },
            ),
        ),
        (
            "sem_exact_boundary_ave_050_cr_070_htmt_085_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "三因子验证性因子分析显示最低 AVE = 0.50，组合信度 CR = 0.70，"
                    "异质单质比率 HTMT = 0.85 < 0.90，满足聚敛与区分效度底线。\n表 3-1 效度表"
                )
            ),
        ),
        (
            "sem_low_ave_remediated_by_item_purification_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "初始测量中服务响应维度 AVE=0.44 偏低，剔除低载荷题项后重估 AVE = 0.61、组合信度 CR = 0.83，"
                    "全部满足区分效度要求。\n表 3-1 净化前后对比"
                )
            ),
        ),
        (
            "sem_high_htmt_remediated_by_merging_collinear_constructs_ok",
            lambda d: d["sections"][2].update(
                body=(
                    "鉴于环境整洁与餐具卫生初始 HTMT 达 0.92，合并共线潜变量重构测量模型后各维度 AVE = 0.64、HTMT 峰值降至 0.76。\n"
                    "表 3-1 构念重构"
                )
            ),
        ),
        (
            "sem_brief_generic_fit_sentence_without_multi_factor_claim_exempt",
            lambda d: d["sections"][2].update(
                body="结构方程拟合 RMSEA = 0.048，CFI = 0.942，TLI = 0.928，模型适配良好。\n图 3-1 路径图"
            ),
        ),
        (
            "sem_methodological_warning_against_missing_ave_ok",
            lambda d: d["sections"][1].update(
                body="分层抽样（Deff=1.36，n=648），质控规程严禁漏报聚合效度 AVE 或在区分效度失效时强行建模。\n表 2-1 规范"
            ),
        ),
        (
            "spatial_gearys_c_and_knn_weight_matrix_ok",
            lambda d: d["sections"][3].update(
                body=(
                    "构建 K=4 近邻空间权重矩阵检验区域空间集聚效应，全局 Geary's C = 0.64（p = 0.003），"
                    "印证相邻街镇复购水平存在正向空间自相关。\n表 4-1 空间检验"
                )
            ),
        ),
        (
            "spatial_moran_documented_in_methodology_section_cross_chapter_ok",
            lambda d: (
                d["sections"][1].update(
                    body="分层抽样（Deff=1.36，n=648），空间分异采用反距离权重矩阵与全局 Moran's I 指数检验（I=0.29，p=0.002）。\n表 2-1 设计"
                ),
                d["sections"][3].update(
                    body="实证结果显示城区助餐满意度呈现正向空间溢出效应与街镇空间集聚格局。\n图 4-1 空间分布"
                ),
            ),
        ),
        (
            "spatial_nonsignificant_moran_honestly_reporting_no_clustering_ok",
            lambda d: d["sections"][3].update(
                body="全局莫兰指数 Moran's I = 0.031（p = 0.462 > 0.05）不显著，表明各社区满意度呈随机分布、不存在显著空间集聚效应。\n表 4-1 莫兰检验"
            ),
        ),
        (
            "spatial_limitation_and_future_outlook_exempt",
            lambda d: d["sections"][3].update(
                body=(
                    "受限于匿名问卷未采集精确地理经纬度坐标，本研究不作空间溢出效应推断；"
                    "未来研究可结合 GIS 路网开展空间杜宾模型与空间自相关检验。\n表 4-1 展望"
                )
            ),
        ),
        (
            "spatial_physical_indoor_dining_space_phrase_exempt",
            lambda d: d["sections"][3].update(
                title="四、社区助餐点室内无障碍空间设施核查",
                body="实地踏勘显示 78.4% 的社区助餐点室内无障碍通行空间充足，候餐座位空间布局合理。\n表 4-1 设施核查",
            ),
        ),
        (
            "roi_legitimate_100_pct_rule_disclosure_and_conjoint_sum_ok",
            lambda d: d["sections"][5].update(
                body=(
                    "面向“价格敏感观望型”客群落实收费细则 100% 事前明示率（属性相对重要性合计 100%），"
                    "预期首单转化率提升 8.5%–12.0%，单客获客预算上限 3.0 元，针对“刚需高频依赖型”固化保温配送。\n表 6-1 方案"
                )
            ),
        ),
        (
            "roi_methodological_warning_against_zero_cost_fantasy_ok",
            lambda d: d["sections"][5].update(
                body=(
                    "对策设计严禁宣称零成本投入实现 100% 满意度或销量翻倍等拍脑袋口号；"
                    "面向“价格敏感观望型”与“刚需高频依赖型”设定 6%–10% 保守提升区间与 ROI < 1.2 止损线。\n表 6-1 预算"
                )
            ),
        ),
        (
            "roi_odds_ratio_not_probability_doubling_disclaimer_ok",
            lambda d: d["sections"][2].update(
                body="二元回归优势比 OR = 2.15 并非发生概率翻倍，且多潜变量 CFA 模型 AVE = 0.64、CR = 0.86。\n表 3-1 对账"
            ),
        ),
        (
            "bibliography_citing_fornell_larcker_moran_and_roi_papers_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-ref",
                    "title": "参考文献",
                    "body": (
                        "陈伟. 多潜变量 SEM 漏报 AVE=0.35 与空间溢出未做 Moran's I 检验误用评析. 统计与信息论坛, 2025.\n"
                        "林芳. 调研对策零成本实现 100% 满意度失真承诺纠偏. 市场研究, 2025."
                    ),
                }
            ),
        ),
        (
            "appendix_archival_exploratory_notes_exempt",
            lambda d: d["sections"].append(
                {
                    "id": "s-app-extra",
                    "title": "附录二 预调查探索题项净化底稿",
                    "body": "预调查小样本探索阶段某废弃维度 AVE=0.39，正式施测前已整组重构。",
                }
            ),
        ),
        (
            "structured_psychometric_validity_snapshot_clean_ok",
            lambda d: (
                d["sections"][2].update(body="构建三因子验证性因子模型，具体聚合与区分效度见表 3-2。\n表 3-2 效度汇总"),
                d.update(
                    results=[
                        {
                            "id": "res-psy-ok",
                            "title": "表 3-2 潜变量聚合与区分效度核验表",
                            "method": "psychometric-validity",
                            "headers": ["潜变量", "CR", "AVE", "AVE平方根", "最大相关", "HTMT"],
                            "rows": [
                                ["餐品适老性", 0.88, 0.66, 0.812, 0.54, 0.68],
                                ["规则透明度", 0.85, 0.61, 0.781, 0.54, 0.71],
                                ["配送准点性", 0.86, 0.64, 0.800, 0.49, 0.64],
                            ],
                        }
                    ]
                ),
            ),
        ),
        (
            "structured_spatial_moran_snapshot_clean_ok",
            lambda d: (
                d["sections"][3].update(body="各街道满意度呈现显著空间溢出效应，统计结果见表 4-2。\n表 4-2 莫兰检验"),
                d.update(
                    results=[
                        {
                            "id": "res-sp-ok",
                            "title": "表 4-2 全局 Moran's I 与局部 LISA 统计表",
                            "method": "spatial-moran",
                            "headers": ["指标", "Moran's I", "Z 值", "p 值"],
                            "rows": [["助餐满意度", 0.318, 4.12, "p < 0.0001"]],
                        }
                    ]
                ),
            ),
        ),
        (
            "structured_action_budget_table_realistic_cost_and_kpi_ok",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-roi-ok",
                        "title": "表 6-2 分群干预预算与预期收益测算",
                        "method": "action_plan_roi",
                        "headers": ["举措", "月度预算", "预期提升", "止损红线"],
                        "rows": [["错峰助餐券", "1.8 万元", "复购率提升 8%–11%", "ROI < 1.15 暂停"]],
                    }
                ]
            ),
        ),
        (
            "quality_nested_results_table_satisfies_multi_latent_ave_ok",
            lambda d: (
                d["sections"][2].update(body="构建三潜变量 CFA 测量模型，结果登记于质量核验表。\n表 3-2 测量模型"),
                d.update(
                    quality={
                        "results": [
                            {
                                "id": "q-ave-ok",
                                "title": "表 3-2 聚合效度 AVE 与 CR 核验",
                                "method": "psychometric_validity",
                                "headers": ["构念", "CR", "AVE"],
                                "rows": [["构念甲", 0.84, 0.59], ["构念乙", 0.87, 0.65]],
                            }
                        ]
                    }
                ),
            ),
        ),
    ],
)
def test_compliant_psychometric_spatial_and_roi_reports_zero_false_positives(case_id: str, mutator):
    draft = _clean_wave39_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    flagged = {c["id"] for c in res["checks"]}
    assert not (flagged & set(EXPECTED_WAVE39_CODES)), f"[{case_id}] unexpected false positive: {res['checks']}"


# ===========================================================================
# 3. Four Flagship 43-Section `rich-study.ts` Exemplars Zero-False-Positive Lock
# ===========================================================================


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_zero_fp_{k}" for k, _ in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_flagship_exemplars_have_zero_false_positives_across_all_16_rules(
    pack_key: str,
    _topic: str,
):
    packs = _load_four_flagship_reports()
    res = rules_mod.run_preflight_audit(packs[pack_key])
    _assert_audit_hygiene(res)
    all_16_codes = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(EXPECTED_WAVE39_CODES)
    )
    hit_codes = {c["id"] for c in res["checks"]}
    assert not (hit_codes & all_16_codes), f"[{pack_key}] hit red-team rule: {res['checks']}"
    assert res["passed"] is True, f"[{pack_key}] preflight errors: {[c for c in res['checks'] if c['severity'] == 'error']}"


# ===========================================================================
# 4. Adversarial Red-Team Detection Suite (45 Cases = 15 SEM + 15 Spatial + 15 ROI)
# ===========================================================================


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_code"),
    [
        # --- Rule 1: sem_missing_ave_or_fornell_larcker (15 cases) ---
        (
            "sem_4_factor_cfa_missing_ave_and_cr_entirely",
            lambda d: d["sections"][2].update(
                body="本节构建四因子验证性因子分析与结构方程模型，拟合指数 RMSEA=0.049、CFI=0.951，直接检验潜变量路径。\n表 3-1 路径结果"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_multi_latent_construct_model_omitting_validity_metrics",
            lambda d: d["sections"][2].update(
                body="围绕三个潜变量构建结构方程模型分析复购传导机制，标准化路径系数均显著。\n图 3-1 结构路径"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_explicit_admission_omitting_ave_and_cr",
            lambda d: d["sections"][2].update(
                body="本研究建立验证性因子分析模型，未报告聚合效度 AVE 与组合信度，直接进入中介效应检验。\n表 3-1 中介"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_explicit_admission_skipping_fornell_larcker_discriminant_test",
            lambda d: d["sections"][2].update(
                body="潜变量结构方程估计中省略 Fornell-Larcker 区分效度检验，直接汇报标准化效应。\n表 3-1 参数"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_ave_038_below_050_forced_into_path_modeling",
            lambda d: d["sections"][2].update(
                body="验证性因子分析显示服务响应维度 AVE = 0.38、组合信度 CR = 0.76，仍直接纳入结构方程路径回归。\n表 3-1 载荷"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_slash_separated_ave_with_one_042_below_threshold",
            lambda d: d["sections"][2].update(
                body="四因子 CFA 测得各潜变量聚敛效度 AVE 分别为 0.64/0.42/0.59/0.68，据此开展全路径假设检验。\n表 3-1 测量"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_composite_reliability_cr_061_below_070_threshold",
            lambda d: d["sections"][2].update(
                body="结构方程测量模型中规则感知潜变量组合信度 CR = 0.61（AVE = 0.51），继续保留原题项估计路径系数。\n表 3-1 信效度"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_htmt_094_exceeding_090_collinearity_redline",
            lambda d: d["sections"][2].update(
                body="潜变量信效度检验中 AVE 均高于 0.55，但感知价值与总体满意度异质单质比率 HTMT 高达 0.94，仍作为两个独立潜变量建模。\n表 3-1 HTMT"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_htmt_exact_090_boundary_violation",
            lambda d: d["sections"][2].update(
                body="验证性因子分析汇报 AVE=0.58、CR=0.82，两核心构念 HTMT = 0.90，直接估计双中介效应。\n表 3-1 矩阵"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_fornell_larcker_sqrt_ave_smaller_than_inter_construct_correlation",
            lambda d: d["sections"][2].update(
                body="测量模型 AVE=0.52，但餐品感知的 AVE 平方根（0.721）小于潜变量间相关系数（0.835），仍沿用原四因子结构方程。\n表 3-1 相关矩阵"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_explicit_discriminant_validity_failed_admission_unremediated",
            lambda d: d["sections"][2].update(
                body="CFA 模型聚敛效度达标（AVE=0.56），虽然区分效度检验未通过，本文仍直接解读结构路径斜率。\n表 3-1 路径"
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_low_ave_in_structured_blocks",
            lambda d: d["sections"][2].update(
                body="",
                blocks=[{"kind": "paragraph", "text": "验证性因子分析测得潜变量平均方差萃取量仅为 0.41，直接拟合结构方程模型。\n表 3-1 CFA"}],
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_structured_snapshot_ave_043_table",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sem-bad-ave",
                        "title": "表 3-2 潜变量聚合效度汇总表",
                        "method": "psychometric-validity",
                        "headers": ["构念", "CR", "AVE"],
                        "rows": [["适老餐品", 0.84, 0.62], ["配送响应", 0.75, 0.43]],
                    }
                ]
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_structured_snapshot_htmt_093_table",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sem-bad-htmt",
                        "title": "表 3-2 构念区分效度 HTMT 矩阵",
                        "method": "cfa_validity",
                        "headers": ["构念配对", "相关系数", "HTMT"],
                        "rows": [["餐品×服务", 0.84, 0.93]],
                    }
                ]
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        (
            "sem_structured_snapshot_sqrt_ave_lt_corr_and_warning",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-sem-bad-fl",
                        "title": "表 3-2 Fornell-Larcker 核验表",
                        "method": "sem",
                        "headers": ["构念", "AVE平方根", "最大相关"],
                        "rows": [["规则感知", 0.71, 0.82]],
                        "warnings": ["FORNELL_LARCKER_VIOLATED"],
                    }
                ]
            ),
            "sem_missing_ave_or_fornell_larcker",
        ),
        # --- Rule 2: spatial_spillover_without_moran_test (15 cases) ---
        (
            "spatial_spillover_effect_claimed_without_any_moran_test",
            lambda d: d["sections"][3].update(
                body="分片区对比表明核心街道助餐示范点对周边社区产生了显著正向空间溢出效应，带动邻近片区复购率同步上升。\n图 4-1 片区对比"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_autocorrelation_claimed_without_moran_or_geary",
            lambda d: d["sections"][3].update(
                body="县域各乡镇样本的助餐支付意愿呈现出强烈的空间自相关特征，高意愿村落连片分布。\n图 4-1 分布图"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_regional_clustering_claimed_from_choropleth_eye_balling",
            lambda d: d["sections"][3].update(
                body="由分街道均值热力图可见，老年助餐满意度呈现显著的区域空间集聚格局与跨区域空间扩散效应。\n图 4-1 热力图"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_durbin_model_named_without_weight_matrix_or_moran",
            lambda d: d["sections"][3].update(
                body="本节引入空间杜宾模型估计街镇助餐补贴的直接效应与间接传导效应，回归系数显著为正。\n表 4-1 空间杜宾"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_lag_model_claimed_without_moran_diagnostic",
            lambda d: d["sections"][3].update(
                body="拟合空间滞后模型检验邻近街道服务口碑的辐射拉动，空间自回归系数 ρ = 0.28。\n表 4-1 空间滞后"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_error_model_without_moran_test",
            lambda d: d["sections"][3].update(
                body="采用空间误差模型控制区域不可观测冲击，证实跨街镇存在空间依赖效应。\n表 4-1 误差模型"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_explicit_admission_omitting_morans_i",
            lambda d: d["sections"][3].update(
                body="在分析各城区消费热度空间溢出效应时，未进行全局 Moran's I 检验即直接按行政区均值归纳集聚圈。\n图 4-1 集聚圈"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_explicit_admission_missing_spatial_weight_matrix",
            lambda d: d["sections"][3].update(
                body="本节探讨省域非遗夜游的空间自相关性，缺失空间权重矩阵构建与莫兰检验，直接对比东中西均值。\n表 4-1 区域表"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_nonsignificant_moran_p_038_spun_as_significant_clustering",
            lambda d: d["sections"][3].update(
                body="全局 Moran's I = 0.042（p = 0.385），但整体仍存在显著正向空间集聚与空间溢出效应。\n表 4-1 莫兰结果"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_nonsignificant_chinese_moran_spun_as_spillover",
            lambda d: d["sections"][3].update(
                body="经测算莫兰指数为 -0.019 且未通过显著性检验，证实核心商圈对周边社区具有显著空间溢出效应。\n图 4-1 空间图"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_neighboring_street_clustering_without_lisa_or_moran",
            lambda d: d["sections"][3].update(
                body="调查显示邻近社区空间集聚效应突出，示范助餐点向周边辐射明显。\n图 4-1 街道分布"
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_claim_in_structured_blocks_without_moran",
            lambda d: d["sections"][3].update(
                body="",
                blocks=[{"kind": "callout", "text": "各调查街区复购意愿具有强烈空间溢出效应与跨区域空间传染特征。\n图 4-1 分布"}],
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_section_title_claiming_spillover_with_anova_only_body",
            lambda d: d["sections"][3].update(
                title="四、助餐满意度空间溢出效应分析",
                body="单因素方差分析显示东城区、西城区与南城区满意度均值存在统计差异（F = 6.42，p = 0.002）。\n表 4-1 方差分析",
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_structured_snapshot_missing_moran_warning",
            lambda d: (
                d["sections"][3].update(body="表 4-2 展示了区域回归估计。\n表 4-2 估计"),
                d.update(
                    results=[
                        {
                            "id": "res-sp-bad1",
                            "title": "表 4-2 空间溢出回归表",
                            "method": "spatial_spillover",
                            "headers": ["变量", "系数", "p 值"],
                            "rows": [["邻近密度", 0.24, "0.012"]],
                            "warnings": ["MISSING_MORAN_TEST"],
                        }
                    ]
                ),
            ),
            "spatial_spillover_without_moran_test",
        ),
        (
            "spatial_structured_snapshot_no_moran_anywhere_in_report",
            lambda d: (
                d["sections"][3].update(body="结合表 4-2 分析区域关联。\n表 4-2 空间表"),
                d.update(
                    results=[
                        {
                            "id": "res-sp-bad2",
                            "title": "表 4-2 空间滞后效应汇总",
                            "method": "spatial_lag",
                            "headers": ["解释变量", "回归系数"],
                            "rows": [["网点可达性", 0.31]],
                        }
                    ]
                ),
            ),
            "spatial_spillover_without_moran_test",
        ),
        # --- Rule 3: unrealistic_zero_cost_roi_claim (15 cases) ---
        (
            "roi_zero_cost_achieving_100_pct_satisfaction",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”推出社群互助转发方案，零成本投入即可实现 100% 顾客满意度。\n表 6-1 对策"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_zero_budget_doubling_revenue_and_sales",
            lambda d: d["sections"][5].update(
                body="针对“价格敏感观望型”与“刚需高频依赖型”客群优化话术引导，在零预算前提下直接拉动门店营收翻倍。\n表 6-1 收益"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_no_extra_funding_100_pct_conversion",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”改造菜单排版，无需任何资金投入便能达成 100% 首单转化率。\n表 6-1 预期"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_not_spending_a_penny_footfall_surge_300_pct",
            lambda d: d["sections"][5].update(
                body="依托口碑裂变针对“价格敏感观望型”与“刚需高频依赖型”宣传，不花一分钱促使客流增长 300%。\n表 6-1 裂变"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_zero_input_zero_complaints_miracle",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”建立志愿者轮值群，零投入实现全年零投诉。\n表 6-1 服务"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_reverse_order_sales_doubling_with_zero_cost",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”在三十天内实现销量翻倍，且全程零成本落地。\n表 6-1 计划"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_standalone_guarantee_100_pct_customer_satisfaction",
            lambda d: d["sections"][5].update(
                body="针对“价格敏感观望型”与“刚需高频依赖型”重构配餐标准，确保实现 100% 的老年用户满意度。\n表 6-1 指标"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_standalone_promise_100_pct_repurchase_rate",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”发放月卡，保证达到百分之百复购率。\n表 6-1 月卡"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_standalone_promise_100_pct_retention_rate",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”升级会员体系，承诺达成 100% 留存率。\n表 6-1 会员"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_astronomical_roi_multiple_80x",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”投放短视频矩阵，预计投入产出比高达 80 倍。\n表 6-1 测算"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_astronomical_roi_percentage_5000_pct",
            lambda d: d["sections"][5].update(
                body="针对“价格敏感观望型”与“刚需高频依赖型”开展社群团购，测算推广 ROI 超过 5000%。\n表 6-1 团购"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_zero_funding_quadrupling_orders",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”联动网格员口头通知，零经费驱动订单量翻两番。\n表 6-1 联动"
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_zero_cost_claim_in_structured_blocks",
            lambda d: d["sections"][5].update(
                body="针对“价格敏感观望型”与“刚需高频依赖型”制定改进矩阵。\n表 6-1 矩阵",
                blocks=[{"kind": "callout", "text": "核心亮点：零成本撬动复购率翻倍与 100% 满意体验。"}],
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_structured_snapshot_zero_budget_100_pct_satisfaction",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-roi-bad1",
                        "title": "表 6-2 对策预算与预期收益表",
                        "method": "action_roi_matrix",
                        "headers": ["方案", "投入预算", "预期效果"],
                        "rows": [["社群裂变", "零预算", "100% 满意度"]],
                    }
                ]
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
        (
            "roi_structured_snapshot_0_yuan_cost_sales_doubling",
            lambda d: d.update(
                results=[
                    {
                        "id": "res-roi-bad2",
                        "title": "表 6-2 政策投入产出表",
                        "method": "policy_roi",
                        "headers": ["举措", "新增成本", "预期收益"],
                        "rows": [["窗口提示牌", "0 元", "销量翻倍"]],
                    }
                ]
            ),
            "unrealistic_zero_cost_roi_claim",
        ),
    ],
)
def test_adversarial_psychometric_spatial_and_roi_pitfalls_blocked_accurately(
    case_id: str,
    mutator,
    expected_code: str,
):
    draft = _clean_wave39_report()
    mutator(draft)
    res = rules_mod.run_preflight_audit(draft)
    _assert_audit_hygiene(res)
    assert res["passed"] is False, f"[{case_id}] expected blocker {expected_code}, got {res['checks']}"
    matched = [c for c in res["checks"] if c["id"] == expected_code]
    assert len(matched) >= 1, f"[{case_id}] expected {expected_code}, got {res['checks']}"
    assert matched[0]["severity"] == "error"
    assert matched[0]["category"] == "statistics"


# ===========================================================================
# 5. Full 16-Rule Compound Trigger, Facade Equivalence & HTTP Route Contract
# ===========================================================================


@pytest.fixture
def wave39_http_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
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
        database_url="postgresql+psycopg://evix_user:guard56_pw@127.0.0.1:55432/evix_guard56_test",
        allowed_origins=[TRUSTED_ORIGIN],
        invited_emails=["owner56@example.test"],
        auth_secret="a1b2c3d4e5f60718293a4b5c6d7e8f90" * 2,
        keyring={"v1": "0f1e2d3c4b5a69788796a5b4c3d2e1f0" * 2},
        mail_mode="fixture",
        provider_mode="fixture",
        sav_temp_dir=tmp_path / "sav-guard-56",
        preflight_temp_dir=tmp_path / "preflight-guard-56",
    )
    ts_naive = now().replace(tzinfo=None)
    monkeypatch.setattr("evix_api.dependencies.now", lambda: ts_naive)

    cookie_raw = "ci-be-56-owner-cookie-token-abcdef0123456789"
    csrf_tok = "ci-be-56-owner-csrf-token-abcdef0123456789"
    user_id = "aaaaaaaa-5656-4aaa-8aaa-aaaaaaaaaaaa"
    team_id = "11111111-5656-4111-8111-111111111111"
    proj_id = "33333333-5656-4333-8333-333333333333"

    with engine.begin() as conn:
        conn.execute(User.__table__.insert(), [{"id": user_id, "email": "owner56@example.test", "created_at": ts_naive}])
        conn.execute(
            DbSessionModel.__table__.insert().values(
                user_id=user_id,
                token_hash=keyed(settings, "session/v1", cookie_raw),
                csrf=csrf_tok,
                expires_at=ts_naive + timedelta(days=7),
                revoked_at=None,
            )
        )
        conn.execute(Team.__table__.insert(), [{"id": team_id, "name": "破百世纪护栏核验组"}])
        conn.execute(Member.__table__.insert(), [{"team_id": team_id, "user_id": user_id, "role": "owner"}])
        conn.execute(
            Project.__table__.insert(),
            [
                {
                    "id": proj_id,
                    "team_id": team_id,
                    "title": "第56套后端护栏项目",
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


def test_all_sixteen_wave35_to_wave39_redteam_rules_compound_and_match_facade():
    draft = _clean_wave39_report()
    draft["sections"] = [
        {"id": "s-abs", "title": "摘要", "body": "社区助餐调研共回收有效问卷 648 份，围绕多模型开展实证检验与改进方案设计。" * 5},
        {
            "id": "s-orphan",
            "title": "二、微博爬虫与高频词云",
            "body": "爬取微博评论 8,500 条绘制高频词云（图 2-1）。\n本章主要分析了微博词云，下一章将介绍问卷题项。",
        },
        {
            "id": "s-stuff",
            "title": "三、抽样与原始问卷堆砌",
            "body": (
                "分层抽样（Deff=1.36，n=648）：\n"
                "Q1. 年龄？\nQ2. 性别？\nQ3. 收入？\nQ4. 频次？\nQ5. 满意度？\n"
                "表 3-1 抽样\n本章重点介绍了问卷题目，下一章将继续探讨全部模型。"
            ),
        },
        {
            "id": "s-models",
            "title": "四、综合模型分析",
            "body": (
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

    direct_res = rules_mod.run_preflight_audit(draft)
    facade_res = gate_facade.run_preflight_audit(draft)
    assert direct_res == facade_res
    _assert_audit_hygiene(direct_res)

    hit_ids = {c["id"] for c in direct_res["checks"]}
    expected_all_16 = (
        set(rules_mod.GRAND_FINALS_METHOD_PITFALL_RULE_CODES)
        | set(rules_mod.NARRATIVE_COHERENCE_RULE_CODES)
        | set(rules_mod.ECONOMETRIC_AND_VOLUME_RULE_CODES)
        | set(rules_mod.ORDINAL_LPA_IPA_RULE_CODES)
        | set(EXPECTED_WAVE39_CODES)
    )
    assert len(expected_all_16) == 16
    assert expected_all_16 <= hit_ids
    assert direct_res["passed"] is False


@pytest.mark.parametrize(
    ("expected_code", "mutator"),
    [
        (
            "sem_missing_ave_or_fornell_larcker",
            lambda d: d["sections"][2].update(body="四因子验证性因子分析显示服务维度 AVE = 0.37，仍直接拟合结构方程模型。\n表 3-1 CFA"),
        ),
        (
            "spatial_spillover_without_moran_test",
            lambda d: d["sections"][3].update(body="各街道满意度表现出显著正向空间溢出效应，但未开展莫兰指数检验。\n图 4-1 分布"),
        ),
        (
            "unrealistic_zero_cost_roi_claim",
            lambda d: d["sections"][5].update(
                body="面向“价格敏感观望型”与“刚需高频依赖型”推行零预算裂变，零成本实现 100% 满意度。\n表 6-1 对策"
            ),
        ),
    ],
)
def test_http_preflight_audit_endpoint_surfaces_all_three_wave39_rules(
    wave39_http_env: dict[str, Any],
    expected_code: str,
    mutator,
):
    client: TestClient = wave39_http_env["client"]
    headers = wave39_http_env["headers"]

    clean_resp = client.post("/api/reports/preflight-audit", json=_clean_wave39_report(), headers=headers)
    assert clean_resp.status_code == 200, clean_resp.text
    clean_json = clean_resp.json()
    _assert_audit_hygiene(clean_json)
    assert clean_json["passed"] is True
    assert clean_json["score"] == 100

    bad = deepcopy(_clean_wave39_report())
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
        ("sem_clean", "四因子验证性因子分析 AVE=0.64、组合信度 CR=0.86、HTMT=0.72。", False),
        ("sem_bad", "四因子验证性因子分析测得潜变量 AVE=0.39 且 HTMT 高达 0.93。", True),
        ("sp_clean", "基于反距离空间权重矩阵计算全局 Moran's I = 0.31（p < 0.0001），证实正向空间集聚。", False),
        ("sp_bad", "各片区消费意愿呈现显著正向空间溢出效应与区域空间集聚。", True),
        ("roi_clean", "以核心规则 100% 事前明示率及复购率提升 8%–11% 验收，ROI < 1.15 即止损。", False),
        ("roi_bad", "通过口头倡议零成本投入即可实现 100% 顾客满意度与销量翻倍。", True),
    ],
)
def test_direct_wave39_detector_helpers_contract(helper_case: str, probe: str, expect_hit: bool):
    if helper_case.startswith("sem_"):
        out = rules_mod._detect_sem_validity_pitfall(probe, probe, False)
    elif helper_case.startswith("sp_"):
        out = rules_mod._detect_spatial_moran_pitfall(probe, probe, False)
    else:
        out = rules_mod._detect_unrealistic_roi_pitfall(probe)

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
            "corrupt_psychometric_spatial_and_roi_results",
            {
                "sections": [{"title": "三、效度与空间分析", "body": ""}],
                "results": [
                    {"method": "psychometric-validity", "headers": ["AVE", "CR", "HTMT"], "rows": [["bad", None, True]]},
                    {"method": "spatial", "headers": ["Moran's I"], "rows": [["n/a"]]},
                    {"method": "action_plan_roi", "headers": ["预算", "预期收益"], "rows": [[None, 123]]},
                ],
            },
        ),
    ],
)
def test_wave39_rules_never_crash_on_malformed_inputs(case_id: str, weird: Any):
    res = rules_mod.run_preflight_audit(weird)
    _assert_audit_hygiene(res)
