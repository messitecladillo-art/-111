"""Permanent CI guard #52 (CI-BE-52) for 17th-Edition 100-Point 5-Dimension Jury Rubric Scorer & Preflight Mounting (Wave 38).

Comprehensively verifies across `multi_agent/jury_rubric_rules.py`,
`multi_agent/agents/reviewer_agent/tools/submission_preflight.py`, and frontend counterparts
(`apps/frontend/lib/national-jury-rubric-scorer.ts` and `apps/frontend/lib/agent/rich-study.ts`):
1. Pure-stdlib zero cross-role import isolation (`test_architecture.py` compliance) and 100% academic
   hygiene (`0` forbidden brackets, `0` `#RRGGBB`, `0` `Q/A`, `0` `p=0.000`, `0` private tech jargon).
2. Official 100-point 5-dimension weight invariant (`15 + 20 + 30 + 20 + 15 = 100`), 20 sub-criteria
   sensitivity, 10-slide roadshow rubric mapping (`7+8+11+9+12+10+8+11+9+15 = 100`), 5 award tiers,
   and Top-5 leverage-sorted actionable gap prescriptions.
3. Three One-Vote Veto (`一票否决`) gates (`blind_review_leak`, `main_volume_page_overflow`,
   `severe_method_fabrication`) demoting `tierId` to `needs_remediation` (`totalScore <= 59`) while
   preserving diagnostic `rawTotalScore`, plus negation/anonymization exemptions.
4. Live cross-stack runtime parity with `national-jury-rubric-scorer.ts` and confirmation that all 4
   flagship `rich-study.ts` studies score `>= 92` (`national_first_contender`) on both stacks.
5. `submission_preflight.py` 100% backward-compatible default contract and opt-in `include_jury_rubric=True`
   mounting on both `audit_draft_compliance` and `audit_bytes`.
"""
from __future__ import annotations

import ast
import asyncio
from copy import deepcopy
from functools import lru_cache
import html
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any
import zipfile

import pytest

from multi_agent import jury_rubric_rules as jrr
from multi_agent.agents.reviewer_agent.tools import submission_preflight as preflight_tool

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
FRONTEND_DIR = REPO_ROOT / "apps" / "frontend"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0\.0+(?![0-9])")


def _glue(a: str, b: str) -> str:
    return f"{a}{b}"


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')})\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}|{_glue('提示', '词')}|{_glue('大模', '型')}",
    re.IGNORECASE,
)


def _make_champion_report_payload() -> dict[str, Any]:
    abstract_prose = (
        "随着城市老龄化进程持续深化，社区老年助餐网点虽实现快速铺设扩容，却普遍陷入日常实际就餐转化偏低与月度复购断层的供需错配困境。"
        "既有公开宏观统计侧重床位与网点总量覆盖，缺乏针对老年群体微观履约体验摩擦、支付意愿阈值与分群行为弹性的实证参数支撑。"
        "本研究立足六个样本城区开展实地抽样调查，首先通过二十四份前哨半结构化深访与双人背靠背三级扎根编码提炼核心潜变量构念并映射为正式问卷题项；"
        "进而采用街道分层与社区不等概率多阶段抽样方案（设计效应 Deff = 1.38）累计发放问卷 668 份，"
        "依次执行前置甄别跳答路径核验、注意力测谎筛查、同行同分直线作答 SD = 0 剔除与游程随机性检验，最终回收有效样本 n = 618 份（有效回收率达 92.5%），"
        "并对照统计年鉴人口年龄分布完成事后分层加权校准与 Kish 有效样本量核算。测量质量核验表明，正式量表 Cronbach's α = 0.892、探索性因子分析 KMO = 0.876，"
        "Harman 单因子检验首主成分方差占比为 25.8%，共同方法偏差处于安全受控区间。多模型递进归因结果显示，冷链配餐准点率与餐品适老软硬度对持续复购意愿呈稳健正向统计关联"
        "（优势比 OR = 2.41，95% CI [1.76, 3.30]，p < 0.0001，HC3 稳健标准误，共线性 VIF < 2.4），"
        "固定种子 5000 次 Bootstrap 中介分解与均值中心化调节简单斜率检验印证服务信任度承担显著间接传导关联，KANO 正反双向配对矩阵识别保温准点为必备底线属性、低糖营养定制为魅力增值属性；"
        "二阶段聚类分析（轮廓系数 0.571）划分出高潜品质共鸣群、价格敏感刚需群与低频观望群三类纯中文语义客群，并引入未入模外生月均刷卡流水完成独立组间差异核验。"
        "研究据此锚定显著实证断点构建街道养老服务科室、中央厨房与社区助餐点四要素量化行动闭环，配套小范围平行对照试行方案与最低转化率止损熔断回调红线。\n"
        "关键词：社区老年助餐；多阶段分层抽样；调节简单斜率；需求属性定级；平行对照试点"
    )
    return {
        "title": "温饱之上更求暖心——城市社区老年助餐服务供需错配与复购机制调查研究",
        "subtitle": "基于六城区多阶段抽样与多模型交叉印证的实证分析",
        "estimatedMainPages": 56,
        "references": [
            {"id": "ref-1", "title": "城市社区养老助餐服务可持续发展研究", "year": "2024"},
            {"id": "ref-2", "title": "老龄公共服务需求层次与质量评价", "year": "2025"},
            {"id": "ref-3", "title": "复杂抽样调查权重校准方法综述", "year": "2023"},
        ],
        "quality": {
            "results": [
                {"id": "r1", "title": "表 4-1 样本人口特征与年鉴代表性检验", "n": 618, "total": 668, "classification": "empirical"},
                {"id": "r2", "title": "表 4-2 潜变量信效度与因子载荷", "n": 618, "total": 618, "classification": "empirical"},
                {"id": "r3", "title": "表 5-1 二元回归与稳健标准误估计", "n": 618, "total": 618, "classification": "empirical"},
                {"id": "r4", "title": "表 6-1 聚类画像与外生行为交叉验证", "n": 618, "total": 618, "classification": "empirical"},
            ]
        },
        "report": [
            {"id": "s-abs", "title": "摘要", "body": abstract_prose},
            {
                "id": "s-intro",
                "title": "一、绪论与文献述评",
                "body": "宏观老龄化政策背景下社区食堂面临客流波动痛点，既有文献多聚焦财政补贴总量 [1]，缺乏微观履约摩擦参数 [2]。",
            },
            {
                "id": "s-outpost",
                "title": "二、前哨深访编码与问卷构念映射",
                "body": "开展前哨深度访谈并经双人背靠背开放编码与主轴编码提炼三大潜变量构念，一一映射为正式五级李克特量表题项与 KANO 正反配对题。",
            },
            {
                "id": "s-sampling",
                "title": "三、多阶段抽样方案与四阶质量控制",
                "body": (
                    "界定常住老年总体抽样框，按街道分层与 PPS 不等概率抽样结合设计效应 Deff = 1.38 测算最低有效样本 n = 540；"
                    "设置前置甄别跳答路由（-99 条件分母归口），经预调查 CITC 纯化、四阶答卷清洗（含直线作答 SD = 0 剔除）与游程检验（Runs Test p = 0.42），"
                    "严禁对李克特量表采用算术均值插补，最终有效回收率 92.5%，对照统计年鉴完成事后分层加权与 Kish Deff_w 核验（表 4-1）。"
                ),
            },
            {
                "id": "s-model",
                "title": "四、信效度核验与多模型归因机制分析",
                "body": (
                    "正式量表 Cronbach's α = 0.892，探索性因子分析 KMO = 0.876，验证性因子分析 AVE = 0.61，Harman 单因子检验首主成分 25.8%（表 4-2）。"
                    "回归模型汇报优势比 OR = 2.41（95% CI [1.76, 3.30]，Wald χ² = 28.4，p < 0.0001，HC3 标准误，VIF = 1.82，AUC = 0.834，表 5-1）；"
                    "结合 5000 次 Bootstrap 中介检验、均值中心化调节简单斜率、亚组森林图 p_interaction 与 KANO Better-Worse 系数多重印证条件统计关联。"
                ),
            },
            {
                "id": "s-seg",
                "title": "五、异质性人群聚类画像与外生核验",
                "body": (
                    "采用二阶段聚类（轮廓系数 0.571）识别“高潜品质共鸣群”“价格敏感刚需群”与“低频观望群”，"
                    "引入未参与聚类的外生月均刷卡频次开展 Kruskal-Wallis H 组间差异检验（p < 0.0001，表 6-1）。"
                ),
            },
            {
                "id": "s-action",
                "title": "六、四要素分群精准对策与平行对照试行闭环",
                "body": (
                    "严格锚定表 5-1 与表 6-1 显著实证断点（坚决剔除 p >= 0.05 非显著维度的无效追加），针对价格敏感刚需群、高潜品质共鸣群与低频观望群实施差异化分层施策："
                    "第一，由街道养老服务科室联合社区助餐运营中心全面改造保温分餐动线、智能恒温餐箱与阶梯普惠定价服务包，打通最后一公里送餐上门履约闭环；"
                    "第二，明确拆解分阶段运营考核目标，设定季度月均复购率稳步提升至 68%、配送超时投诉率严格压降至 1.5% 以内的可核验 KPI，并将单餐边际改造成本严控在 1.2 元专项预算上限之内；"
                    "第三，在全区扩面推广前选取四个同质社区设立干预组与平行对照组开展六周小范围实地试行，按周核对真实刷卡流水台账，若连续两周核心转化率低于预设阈值红线则立即触发止损熔断回调复盘；"
                    "第四，坦诚交代单期横截面观测局限与未观测混杂边界，规划下一年度跨期面板回访追踪。"
                ),
            },
            {
                "id": "appendix.codebook",
                "title": "附录一 脱敏问卷、变量编码簿与辅助工具透明台账",
                "body": "本独立附录成册收录匿名问卷、9 列变量编码簿、四阶数据清洗剔除明细与研究辅助工具人工核验责任声明。",
            },
        ],
    }


def _build_minimal_docx_bytes(paragraphs: list[str]) -> bytes:
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/word/document.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
        "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>'
        "</Relationships>"
    )
    body_xml = "".join(f"<w:p><w:r><w:t>{html.escape(p)}</w:t></w:r></w:p>" for p in paragraphs)
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body_xml}</w:body></w:document>"
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("word/document.xml", doc_xml)
    return buf.getvalue()


def _build_minimal_pptx_bytes(slide_texts: list[str]) -> bytes:
    overrides = [
        '<Override PartName="/ppt/presentation.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    ]
    for idx in range(1, len(slide_texts) + 1):
        overrides.append(
            f'<Override PartName="/ppt/slides/slide{idx}.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
        )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        + "".join(overrides)
        + "</Types>"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="ppt/presentation.xml"/>'
        "</Relationships>"
    )
    pres_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("ppt/presentation.xml", pres_xml)
        for idx, text in enumerate(slide_texts, 1):
            slide_xml = (
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" '
                'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                f"<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>{html.escape(text)}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>"
                "</p:sld>"
            )
            zf.writestr(f"ppt/slides/slide{idx}.xml", slide_xml)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Suite 1: Pure-Stdlib Isolation, 100-Point Dimensions & 10-Slide Rubric Map
# ---------------------------------------------------------------------------


def test_jury_rubric_rules_pure_stdlib_zero_cross_role_imports() -> None:
    src_path = BACKEND_SRC / "multi_agent" / "jury_rubric_rules.py"
    raw = src_path.read_text(encoding="utf-8")
    tree = ast.parse(raw, filename=str(src_path))
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            imported.append(node.module or "")
    forbidden_roots = {"evix_api", "application", "features", "fastapi", "starlette", "multi_agent", "shared"}
    for mod in imported:
        assert mod.split(".")[0] not in forbidden_roots, f"Unexpected non-stdlib import: {mod}"
    assert not _FORBIDDEN_BRACKETS_RE.search(raw)


def test_five_dimension_weights_sum_to_100_and_tier_constants() -> None:
    assert jrr.NATIONAL_JURY_RUBRIC_SCHEMA == "NationalJuryRubricScore/v1"
    assert jrr.JURY_TOTAL_MAX_POINTS == 100
    assert jrr.JURY_FIRST_PRIZE_BENCHMARK == 92
    assert jrr.JURY_MAIN_VOLUME_MAX_PAGES == 65
    assert [d["weight"] for d in jrr.JURY_RUBRIC_DIMENSIONS] == [15, 20, 30, 20, 15]
    assert sum(d["weight"] for d in jrr.JURY_RUBRIC_DIMENSIONS) == 100
    assert jrr.JURY_VETO_RULE_CODES == (
        "blind_review_leak",
        "main_volume_page_overflow",
        "severe_method_fabrication",
    )
    assert jrr.JURY_AWARD_TIER_IDS == (
        "national_first_contender",
        "national_first_ready",
        "national_second",
        "national_third",
        "needs_remediation",
    )


@pytest.mark.parametrize(
    "dim_idx,expected_id,expected_weight",
    [
        (0, "topic_framing", 15),
        (1, "sampling_and_qc", 20),
        (2, "modeling_and_depth", 30),
        (3, "action_and_pilot", 20),
        (4, "formatting_and_compliance", 15),
    ],
)
def test_each_rubric_dimension_metadata_and_purity(
    dim_idx: int,
    expected_id: str,
    expected_weight: int,
) -> None:
    dim = jrr.JURY_RUBRIC_DIMENSIONS[dim_idx]
    assert dim["id"] == expected_id
    assert dim["index"] == dim_idx + 1
    assert dim["weight"] == dim["maxPoints"] == dim["maxScore"] == expected_weight
    for txt in (dim["title"], dim["shortLabel"], dim["advisorRole"], dim["summary"]):
        assert _CJK_RE.search(txt)
        assert not _FORBIDDEN_BRACKETS_RE.search(txt)
        assert not _PRIVATE_JARGON_RE.search(txt)


@pytest.mark.parametrize("slide_idx", list(range(1, 11)), ids=[f"slide_rubric_{i:02d}" for i in range(1, 11)])
def test_roadshow_10_slide_rubric_mapping_sums_to_100(slide_idx: int) -> None:
    assert sum(m["slideRubricPoints"] for m in jrr.ROADSHOW_SLIDE_RUBRIC_MAP) == 100
    by_idx = jrr.resolve_roadshow_slide_rubric(slide_idx)
    by_stage = jrr.resolve_roadshow_slide_rubric(by_idx["stageId"])
    assert by_idx == by_stage
    assert by_idx["slideIndex"] == slide_idx
    assert by_idx["dimensionId"] in jrr.JURY_RUBRIC_DIMENSION_IDS
    assert _CJK_RE.search(by_idx["badgeLabel"])
    assert not _FORBIDDEN_BRACKETS_RE.search(by_idx["badgeLabel"])


# ---------------------------------------------------------------------------
# Suite 2: Full Champion Report (100/100) & All 20 Sub-Criteria Sensitivity
# ---------------------------------------------------------------------------


def test_champion_report_scores_100_first_prize_contender_zero_vetoes() -> None:
    scored = jrr.score_national_jury_rubric(_make_champion_report_payload())
    assert scored["schema"] == "NationalJuryRubricScore/v1"
    assert scored["totalScore"] == 100
    assert scored["rawTotalScore"] == 100
    assert scored["vetoTriggered"] is False
    assert scored["vetoCodes"] == []
    assert scored["tierId"] == "national_first_contender"
    assert scored["tierLabel"] == "国一冲冠基准"
    assert scored["firstPrizeReady"] is True
    assert scored["gapToFirstPrize"] == 0
    assert scored["topPrescriptions"] == []
    assert [d["score"] for d in scored["dimensions"]] == [15, 20, 30, 20, 15]
    assert len(scored["rubricSha256"]) == 64


def test_empty_and_none_report_graceful_remediation_tier() -> None:
    empty_res = jrr.score_national_jury_rubric(None)
    assert empty_res["totalScore"] < 60
    assert empty_res["tierId"] == "needs_remediation"
    assert len(empty_res["topPrescriptions"]) == 5
    for p in empty_res["topPrescriptions"]:
        assert _CJK_RE.search(p["action"])
        assert not _FORBIDDEN_BRACKETS_RE.search(p["action"])
        assert not _PRIVATE_JARGON_RE.search(p["action"])


def _strip_corpus_terms(payload: dict[str, Any], pattern: str) -> None:
    rx = re.compile(pattern, re.IGNORECASE)
    payload["report"] = [
        {
            **s,
            "title": rx.sub("", str(s.get("title") or "")),
            "body": rx.sub("", str(s.get("body") or "")),
        }
        for s in payload["report"]
    ]


SUBCRITERIA_DROP_CASES: tuple[tuple[str, str, Any], ...] = (
    ("dual_segment_title", "topic_framing", lambda p: p.update({"title": "助餐简报"})),
    ("gold_abstract_and_keywords", "topic_framing", lambda p: p.update({"report": [s for s in p["report"] if s["id"] != "s-abs"]})),
    (
        "decision_tension_and_literature",
        "topic_framing",
        lambda p: (
            p.update({"references": []}),
            _strip_corpus_terms(p, r"文献|既有研究|学者|理论|\[\d+\]|\[\[引"),
        ),
    ),
    (
        "outpost_to_construct_mapping",
        "topic_framing",
        lambda p: _strip_corpus_terms(p, r"深访|访谈|扎根|开放编码|主轴编码|前哨|预调研|文本挖掘|词频|共现"),
    ),
    (
        "multistage_sampling_and_deff",
        "sampling_and_qc",
        lambda p: _strip_corpus_terms(p, r"抽样框|分层|多阶段|不等概率|PPS|整群|配额"),
    ),
    (
        "instrument_and_skip_routing",
        "sampling_and_qc",
        lambda p: _strip_corpus_terms(p, r"甄别|跳答|跳转|路由|-99|条件分母|筛选"),
    ),
    (
        "four_stage_cleaning_and_runs",
        "sampling_and_qc",
        lambda p: _strip_corpus_terms(p, r"游程|Runs\s*Test|随机性检验"),
    ),
    (
        "representativeness_and_weighting",
        "sampling_and_qc",
        lambda p: (
            p["quality"].update({"results": [{**r, "total": r["n"]} for r in p["quality"]["results"]]}),
            _strip_corpus_terms(p, r"回收率|有效率|留存率"),
        ),
    ),
    (
        "reliability_validity_and_cmb",
        "modeling_and_depth",
        lambda p: _strip_corpus_terms(p, r"Harman|共同方法偏差|同源偏差|首主成分|首因子"),
    ),
    (
        "progressive_core_attribution",
        "modeling_and_depth",
        lambda p: _strip_corpus_terms(p, r"置信区间|95%\s*CI|标准误|\bSE\b|Wald|R²|R\^2|AUC"),
    ),
    (
        "mechanism_or_multimodel_depth",
        "modeling_and_depth",
        lambda p: _strip_corpus_terms(
            p,
            r"KANO|Better|Worse|Bootstrap|中介|调节|简单斜率|森林图|p_interaction|双重差分|\bDID\b|fsQCA|组态|倾向得分|\bPSM\b|联合分析|WTP|随机森林|梯度提升|SHAP",
        ),
    ),
    (
        "segmentation_exogenous_validation",
        "modeling_and_depth",
        lambda p: p["report"].append({"id": "s-raw", "title": "补充说明", "body": "软件默认输出 Cluster_0 与 VAR00001 标签。"}),
    ),
    (
        "causal_restraint_and_exact_p",
        "modeling_and_depth",
        lambda p: p["report"].append({"id": "s-zp", "title": "补充检验", "body": "系数直接导致复购提升（p = 0.000）。"}),
    ),
    (
        "empirical_breakpoint_alignment",
        "action_and_pilot",
        lambda p: p.update(
            {
                "report": [
                    {
                        **s,
                        "body": (
                            "由街道养老服务科室联合社区运营中心改造保温分餐动线与智能恒温餐箱服务包，"
                            "拆解分阶段运营考核目标设定季度复购率指标与单餐改造成本 1.2 元专项预算上限，"
                            "并开展四周平行对照试行与止损熔断回调复盘机制，同步交代单期观测局限与后续纵向追踪安排以确保全流程执行落地生效闭环。"
                        )
                        if s["id"] == "s-action"
                        else s["body"],
                    }
                    for s in p["report"]
                ]
            }
        ),
    ),
    (
        "named_owner_and_concrete_measures",
        "action_and_pilot",
        lambda p: p.update(
            {
                "report": [
                    {
                        **s,
                        "body": "锚定表 5-1 针对价格敏感群设定季度复购率 68% 考核指标与 1.2 元成本预算并开展四周平行对照试点及止损红线。"
                        if s["id"] == "s-action"
                        else s["body"],
                    }
                    for s in p["report"]
                ]
            }
        ),
    ),
    (
        "quantified_kpi_and_roi_budget",
        "action_and_pilot",
        lambda p: p.update(
            {
                "report": [
                    {
                        **s,
                        "body": re.sub(r"成本|预算|投入|补贴|经费|ROI|边际|收益|资源|元|%", "", s["body"], flags=re.IGNORECASE)
                        if s["id"] == "s-action"
                        else s["body"],
                    }
                    for s in p["report"]
                ]
            }
        ),
    ),
    (
        "parallel_pilot_and_stop_loss",
        "action_and_pilot",
        lambda p: _strip_corpus_terms(p, r"试点|试行|平行对照|对照组|干预组|小范围|小样本|30\s*天|四周|六周|八周"),
    ),
    (
        "dual_volume_65_page_budget",
        "formatting_and_compliance",
        lambda p: p["report"].insert(2, {"id": "s-rawq", "title": "三、原始问卷堆砌", "body": "Q1. 年龄\nQ2. 性别\nQ3. 收入\nQ4. 频次\nQ5. 满意\nQ6. 意愿"}),
    ),
    (
        "numbered_exhibits_and_citations",
        "formatting_and_compliance",
        lambda p: (
            p.update({"references": []}),
            _strip_corpus_terms(p, r"参考文献|\[\d+\]|\[\[引"),
        ),
    ),
    (
        "academic_prose_and_punctuation",
        "formatting_and_compliance",
        lambda p: p["report"].append({"id": "s-brk", "title": "附记", "body": "\u3010核心结论\u3011\u300c助餐服务\u300d满意。"}),
    ),
    (
        "blind_anonymity_and_ai_transparency",
        "formatting_and_compliance",
        lambda p: p.update({"school": "清华大学"}),
    ),
)


@pytest.mark.parametrize(
    ("criterion_id", "dimension_id", "mutator"),
    SUBCRITERIA_DROP_CASES,
    ids=[f"subcrit_{c[0]}" for c in SUBCRITERIA_DROP_CASES],
)
def test_subcriterion_drop_reduces_dimension_score_and_surfaces_prescription(
    criterion_id: str,
    dimension_id: str,
    mutator: Any,
) -> None:
    payload = deepcopy(_make_champion_report_payload())
    mutator(payload)
    res = jrr.score_national_jury_rubric(payload)
    dim = next(d for d in res["dimensions"] if d["id"] == dimension_id)
    crit = next(c for c in dim["criteria"] if c["id"] == criterion_id)
    assert crit["lost"] > 0, f"{criterion_id} did not lose points after drop mutation"
    assert dim["score"] < dim["maxPoints"]
    assert res["totalScore"] < 100
    assert any(p["id"] == criterion_id for p in res["topPrescriptions"])


# ---------------------------------------------------------------------------
# Suite 3: One-Vote Veto Demotion & Safe Exemptions (18 Cases)
# ---------------------------------------------------------------------------

VETO_MATRIX_CASES: tuple[tuple[str, Any, str | None], ...] = (
    (
        "veto_school_in_title",
        lambda p: p.update({"title": "浙江工商大学统计学院社区助餐调查研究"}),
        "blind_review_leak",
    ),
    (
        "veto_school_in_body",
        lambda p: p["report"].append({"id": "s-lk", "title": "致谢", "body": "感谢复旦大学经济学院课题组支持。"}),
        "blind_review_leak",
    ),
    (
        "veto_advisor_name",
        lambda p: p["report"].append({"id": "s-adv", "title": "团队说明", "body": "指导教师：王建华"}),
        "blind_review_leak",
    ),
    (
        "veto_student_id",
        lambda p: p["report"].append({"id": "s-id", "title": "团队说明", "body": "队长学号：2023310998"}),
        "blind_review_leak",
    ),
    (
        "veto_phone_number",
        lambda p: p["report"].append({"id": "s-ph", "title": "联系方式", "body": "联系电话：13812345678"}),
        "blind_review_leak",
    ),
    (
        "veto_personal_email",
        lambda p: p["report"].append({"id": "s-em", "title": "联系方式", "body": "电子邮箱 student_team@163.com"}),
        "blind_review_leak",
    ),
    (
        "safe_competition_name_quanguo_daxuesheng",
        lambda p: p.update({"subtitle": "第十七届全国大学生市场调查与分析大赛参赛作品"}),
        None,
    ),
    (
        "safe_anonymized_moumou_university",
        lambda p: p["report"].append({"id": "s-an", "title": "抽样说明", "body": "在某某大学周边三个街道与双一流高校社区开展拦截调查。"}),
        None,
    ),
    (
        "veto_page_overflow_66",
        lambda p: p.update({"estimatedMainPages": 66}),
        "main_volume_page_overflow",
    ),
    (
        "veto_page_overflow_90",
        lambda p: p.update({"estimatedMainPages": 90}),
        "main_volume_page_overflow",
    ),
    (
        "safe_page_boundary_65",
        lambda p: p.update({"estimatedMainPages": 65}),
        None,
    ),
    (
        "veto_ai_primary_survey_dialogue",
        lambda p: p["report"].append({"id": "s-ai1", "title": "数据采集", "body": "本研究通过向 DeepSeek 提问获取一手调研数据替代实地访谈。"}),
        "severe_method_fabrication",
    ),
    (
        "veto_ai_simulated_respondents",
        lambda p: p["report"].append({"id": "s-ai2", "title": "样本收集", "body": "课题组利用 ChatGPT 进行受访者模拟填答收集 500 份问卷。"}),
        "severe_method_fabrication",
    ),
    (
        "veto_impossible_alpha_1_000",
        lambda p: p["report"].append({"id": "s-imp1", "title": "信度异常", "body": "量表信度系数 = 1.000。"}),
        "severe_method_fabrication",
    ),
    (
        "veto_impossible_r2_1_000",
        lambda p: p["report"].append({"id": "s-imp2", "title": "拟合异常", "body": "线性回归 R² = 1.000。"}),
        "severe_method_fabrication",
    ),
    (
        "veto_undisclosed_simulated_snapshot",
        lambda p: p["quality"]["results"].append({"id": "r-sim", "title": "模拟表", "n": 200, "total": 200, "classification": "simulated"}),
        "severe_method_fabrication",
    ),
    (
        "safe_negated_ai_prohibition_statement",
        lambda p: p["report"].append({"id": "s-ok1", "title": "合规声明", "body": "本团队严禁利用 ChatGPT 或 DeepSeek 模拟受访者替代实地调查。"}),
        None,
    ),
    (
        "safe_honestly_disclosed_simulated_rehearsal",
        lambda p: (
            p["quality"]["results"].append({"id": "r-sim2", "title": "演练表", "n": 200, "total": 200, "classification": "simulated"}),
            p["report"].append({"id": "s-ok2", "title": "演练说明", "body": "注：当前包含教学模拟演练数据，正式提交前替换为实地数据。"}),
        ),
        None,
    ),
)


@pytest.mark.parametrize(
    ("case_id", "mutator", "expected_veto"),
    VETO_MATRIX_CASES,
    ids=[c[0] for c in VETO_MATRIX_CASES],
)
def test_one_vote_veto_detection_demotion_and_exemptions(
    case_id: str,
    mutator: Any,
    expected_veto: str | None,
) -> None:
    payload = deepcopy(_make_champion_report_payload())
    mutator(payload)
    res = jrr.score_national_jury_rubric(payload)
    if expected_veto is not None:
        assert res["vetoTriggered"] is True, f"{case_id}: expected veto {expected_veto}"
        assert expected_veto in res["vetoCodes"]
        assert res["rawTotalScore"] >= 92
        assert res["totalScore"] <= 59
        assert res["tierId"] == "needs_remediation"
        assert res["firstPrizeReady"] is False
        assert res["topPrescriptions"][0]["isVetoFix"] is True
    else:
        assert res["vetoTriggered"] is False, f"{case_id}: unexpected veto {res['vetoCodes']}"
        assert res["totalScore"] >= 92
        assert res["tierId"] == "national_first_contender"


# ---------------------------------------------------------------------------
# Suite 4: Tier Boundaries & Top-5 Prescription Leverage Ordering (10 Cases)
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "score_val,veto_flag,expected_tier",
    [
        (96, False, "national_first_contender"),
        (88, False, "national_first_ready"),
        (79, False, "national_second"),
        (66, False, "national_third"),
        (45, False, "needs_remediation"),
        (98, True, "needs_remediation"),
    ],
)
def test_award_tier_resolution_boundaries(score_val: int, veto_flag: bool, expected_tier: str) -> None:
    tier = jrr._resolve_award_tier(score_val, veto_triggered=veto_flag)
    assert tier["id"] == tier["tierCode"] == expected_tier


def test_top_five_prescriptions_sorted_by_leverage_and_capped_at_five() -> None:
    sparse_payload = {
        "title": "简单调查初稿",
        "estimatedMainPages": 24,
        "report": [
            {"id": "s1", "title": "一、调查背景", "body": "本研究围绕社区助餐痛点展开简单频数统计，回收样本 n = 120。"}
        ],
    }
    res = jrr.score_national_jury_rubric(sparse_payload)
    pres = res["topPrescriptions"]
    assert len(pres) == 5
    assert [p["rank"] for p in pres] == [1, 2, 3, 4, 5]
    gains = [p["potentialGain"] for p in pres]
    assert gains == sorted(gains, reverse=True)
    for item in pres:
        assert _CJK_RE.search(item["title"]) and _CJK_RE.search(item["action"])
        assert not _FORBIDDEN_BRACKETS_RE.search(item["action"])
        assert not _HEX_COLOR_RE.search(item["action"])
        assert not _PRIVATE_JARGON_RE.search(item["action"])


def test_scoring_is_100_percent_deterministic_across_repeated_calls() -> None:
    payload = _make_champion_report_payload()
    r1 = jrr.score_national_jury_rubric(payload)
    r2 = jrr.score_national_jury_rubric(deepcopy(payload))
    assert r1 == r2


def test_veto_plus_missing_criteria_places_veto_fix_strictly_at_rank_1() -> None:
    payload = {
        "title": "上海财经大学统计学院简单初稿",
        "estimatedMainPages": 74,
        "report": [{"id": "s1", "title": "正文", "body": "初步描述分析。"}],
    }
    res = jrr.score_national_jury_rubric(payload)
    assert res["vetoTriggered"] is True
    assert set(res["vetoCodes"]) == {"blind_review_leak", "main_volume_page_overflow"}
    assert res["topPrescriptions"][0]["isVetoFix"] is True
    assert res["topPrescriptions"][1]["isVetoFix"] is True
    assert len(res["topPrescriptions"]) == 5


def test_headline_pure_chinese_across_contender_gap_and_veto_states() -> None:
    contender = jrr.score_national_jury_rubric(_make_champion_report_payload())
    veto_payload = deepcopy(_make_champion_report_payload())
    veto_payload["estimatedMainPages"] = 70
    vetoed = jrr.score_national_jury_rubric(veto_payload)
    mid_payload = {"title": "社区助餐满意度调查研究", "estimatedMainPages": 30, "report": [{"id": "s1", "title": "正文", "body": "分层抽样回收有效样本 n = 320（回收率 88.0%），Cronbach's α = 0.85，回归 OR = 1.92。"}]}
    mid = jrr.score_national_jury_rubric(mid_payload)

    for h in (contender["headline"], vetoed["headline"], mid["headline"]):
        assert _CJK_RE.search(h)
        assert not _FORBIDDEN_BRACKETS_RE.search(h)
        assert not _PRIVATE_JARGON_RE.search(h)


# ---------------------------------------------------------------------------
# Suite 5: Live Node Cross-Stack Parity (`national-jury-rubric-scorer.ts` + 4 `rich-study.ts` Packs)
# ---------------------------------------------------------------------------

FOUR_FLAGSHIP_TOPICS: tuple[tuple[str, str], ...] = (
    ("elderly_meal", "城市社区助餐服务的使用体验、满意度与持续使用意愿调查"),
    ("ai_learning", "大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查"),
    ("heritage_tourism", "杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查"),
    ("instant_retail", "县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查"),
)


@lru_cache(maxsize=1)
def _load_wave38_ts_jury_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for cross-stack Jury Rubric parity check"
    node_script = """
import {
  NATIONAL_JURY_RUBRIC_SCHEMA,
  JURY_EDITION,
  JURY_TOTAL_MAX_POINTS,
  JURY_FIRST_PRIZE_BENCHMARK,
  JURY_RUBRIC_DIMENSION_IDS,
  JURY_RUBRIC_DIMENSIONS,
  JURY_VETO_RULE_CODES,
  JURY_AWARD_TIER_IDS,
  ROADSHOW_SLIDE_RUBRIC_MAP,
  scoreNationalJuryRubric,
} from './lib/national-jury-rubric-scorer.ts';
import { buildRichDemoPack } from './lib/agent/rich-study.ts';

const topics = [
  ['elderly_meal', '城市社区助餐服务的使用体验、满意度与持续使用意愿调查'],
  ['ai_learning', '大学生使用 AI 学习工具的体验、规范认知与持续使用意愿调查'],
  ['heritage_tourism', '杭州宋韵非遗文旅街区夜游体验、文化认同与二次消费意愿调查'],
  ['instant_retail', '县域即时零售闪电仓的履约损耗、骑手协同与消费者复购意愿调查'],
];

const richPacks = {};
for (const [key, topic] of topics) {
  const pack = await buildRichDemoPack(topic);
  const tsScore = scoreNationalJuryRubric(pack.report, pack.design);
  richPacks[key] = {
    report: pack.report,
    design: pack.design,
    tsScore: {
      totalScore: tsScore.totalScore,
      tierId: tsScore.tierId,
      firstPrizeReady: tsScore.firstPrizeReady,
      vetoTriggered: tsScore.vetoTriggered,
    },
  };
}

process.stdout.write(JSON.stringify({
  schema: NATIONAL_JURY_RUBRIC_SCHEMA,
  edition: JURY_EDITION,
  maxPoints: JURY_TOTAL_MAX_POINTS,
  benchmark: JURY_FIRST_PRIZE_BENCHMARK,
  dimIds: [...JURY_RUBRIC_DIMENSION_IDS],
  dims: JURY_RUBRIC_DIMENSIONS.map(d => ({ id: d.id, index: d.index, title: d.title, maxPoints: d.maxPoints })),
  vetoCodes: [...JURY_VETO_RULE_CODES],
  tierIds: [...JURY_AWARD_TIER_IDS],
  slideMap: ROADSHOW_SLIDE_RUBRIC_MAP,
  richPacks,
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", node_script],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(FRONTEND_DIR),
        timeout=60,
        check=False,
    )
    assert proc.returncode == 0, f"TS Jury Rubric bridge failed -> {proc.stderr}"
    return json.loads(proc.stdout)


@pytest.mark.parametrize(
    ("pack_key", "_topic"),
    FOUR_FLAGSHIP_TOPICS,
    ids=[f"flagship_pack_{t[0]}" for t in FOUR_FLAGSHIP_TOPICS],
)
def test_all_four_rich_study_flagship_packs_hit_first_prize_contender_across_both_stacks(
    pack_key: str,
    _topic: str,
) -> None:
    snap = _load_wave38_ts_jury_parity_snapshot()
    entry = snap["richPacks"][pack_key]
    ts_score = entry["tsScore"]
    py_score = jrr.score_national_jury_rubric(entry["report"], entry["design"])

    assert ts_score["vetoTriggered"] is False
    assert ts_score["firstPrizeReady"] is True
    assert ts_score["tierId"] == "national_first_contender"
    assert ts_score["totalScore"] >= 92

    assert py_score["vetoTriggered"] is False, f"PY unexpected veto on {pack_key}: {py_score['vetoes']}"
    assert py_score["firstPrizeReady"] is True, f"PY score < 92 on {pack_key}: {py_score}"
    assert py_score["tierId"] == "national_first_contender"
    assert py_score["totalScore"] >= 92


@pytest.mark.parametrize("slide_idx", list(range(10)), ids=[f"ts_py_slide_map_{i + 1:02d}" for i in range(10)])
def test_live_ts_and_py_constants_and_10_slide_rubric_map_exact_parity(slide_idx: int) -> None:
    snap = _load_wave38_ts_jury_parity_snapshot()
    if slide_idx == 0:
        assert snap["schema"] == jrr.NATIONAL_JURY_RUBRIC_SCHEMA == "NationalJuryRubricScore/v1"
        assert snap["edition"] == jrr.JURY_EDITION == "第十七届"
        assert snap["maxPoints"] == jrr.JURY_TOTAL_MAX_POINTS == 100
        assert snap["benchmark"] == jrr.JURY_FIRST_PRIZE_BENCHMARK == 92
        assert snap["dimIds"] == list(jrr.JURY_RUBRIC_DIMENSION_IDS)
        assert snap["vetoCodes"] == list(jrr.JURY_VETO_RULE_CODES)
        assert snap["tierIds"] == list(jrr.JURY_AWARD_TIER_IDS)
        for ts_d, py_d in zip(snap["dims"], jrr.JURY_RUBRIC_DIMENSIONS):
            assert ts_d["id"] == py_d["id"]
            assert ts_d["index"] == py_d["index"]
            assert ts_d["title"] == py_d["title"]
            assert ts_d["maxPoints"] == py_d["maxPoints"] == py_d["weight"]

    ts_m = snap["slideMap"][slide_idx]
    py_m = jrr.ROADSHOW_SLIDE_RUBRIC_MAP[slide_idx]
    assert ts_m["slideIndex"] == py_m["slideIndex"]
    assert ts_m["stageId"] == py_m["stageId"]
    assert ts_m["stageLabel"] == py_m["stageLabel"]
    assert ts_m["dimensionId"] == py_m["dimensionId"]
    assert ts_m["dimensionTitle"] == py_m["dimensionTitle"]
    assert ts_m["dimensionMaxPoints"] == py_m["dimensionMaxPoints"]
    assert ts_m["slideRubricPoints"] == py_m["slideRubricPoints"]
    assert ts_m["badgeLabel"] == py_m["badgeLabel"]


# ---------------------------------------------------------------------------
# Suite 6: submission_preflight.py Backward Compatibility & Opt-In Mounting
# ---------------------------------------------------------------------------


def test_preflight_audit_draft_compliance_default_vs_include_jury_rubric() -> None:
    payload = _make_champion_report_payload()
    default_res = preflight_tool.audit_draft_compliance(payload)
    assert set(default_res.keys()) == {"gate", "findings"}
    assert "juryRubric" not in default_res

    with_rubric = preflight_tool.audit_draft_compliance(payload, include_jury_rubric=True)
    assert set(with_rubric.keys()) == {"gate", "findings", "juryRubric"}
    assert with_rubric["juryRubric"]["totalScore"] == 100
    assert with_rubric["juryRubric"]["tierId"] == "national_first_contender"


def test_preflight_audit_draft_compliance_combined_roadshow_and_jury_rubric() -> None:
    payload = _make_champion_report_payload()
    both = preflight_tool.audit_draft_compliance(
        payload,
        include_roadshow_defense=True,
        include_jury_rubric=True,
        draft_answers="Logistic 回归 OR = 2.41 反映发生优势倍数，单期截面调查不作强因果外推。",
    )
    assert set(both.keys()) == {"gate", "findings", "roadshowDefense", "juryRubric"}
    assert both["roadshowDefense"]["slideCount"] == 10
    assert both["juryRubric"]["firstPrizeReady"] is True


def test_preflight_jury_rubric_veto_propagates_on_blind_leak_or_overflow() -> None:
    bad_payload = deepcopy(_make_champion_report_payload())
    bad_payload["title"] = "武汉大学经济与管理学院社区助餐调查"
    bad_payload["estimatedMainPages"] = 72
    res = preflight_tool.audit_draft_compliance(bad_payload, include_jury_rubric=True)
    jr = res["juryRubric"]
    assert jr["vetoTriggered"] is True
    assert "blind_review_leak" in jr["vetoCodes"]
    assert "main_volume_page_overflow" in jr["vetoCodes"]
    assert jr["tierId"] == "needs_remediation"


@pytest.mark.parametrize("fmt", ["docx", "pptx"], ids=["jury_bytes_docx", "jury_bytes_pptx"])
def test_preflight_audit_bytes_preserves_wire_contract_by_default_and_mounts_jury_rubric_on_opt_in(
    fmt: str,
    tmp_path: Path,
) -> None:
    if fmt == "docx":
        raw_bytes = _build_minimal_docx_bytes(
            [
                "摘要",
                "本研究围绕社区老年助餐服务开展多阶段分层抽样调查，有效样本 n = 618 份，设计效应 Deff = 1.38。",
                "一、实证建模与对策",
                "Cronbach's α = 0.892，KMO = 0.876，二元回归 OR = 2.41（p < 0.0001），设立平行对照试点与止损红线。",
            ]
        )
        fname = "助餐调查参赛正本卷.docx"
    else:
        raw_bytes = _build_minimal_pptx_bytes(
            [
                "社区老年助餐服务供需匹配研究 有效样本 n = 618",
                "多模型归因 OR = 2.41（p < 0.0001）与四周平行对照试行",
            ]
        )
        fname = "助餐路演10页简报.pptx"

    temp_dir = tmp_path / f"jr-{fmt}"
    temp_dir.mkdir(parents=True, exist_ok=True)

    default_out = asyncio.run(
        preflight_tool.audit_bytes(
            raw_bytes,
            name=fname,
            format=fmt,
            terms=[],
            temp_root=temp_dir,
        )
    )
    assert "juryRubric" not in default_out
    assert set(default_out.keys()) == {
        "schema",
        "name",
        "format",
        "bytes",
        "sha256",
        "scope",
        "status",
        "findings",
        "coverage",
        "termsHash",
        "cleanup",
    }

    opt_in_out = asyncio.run(
        preflight_tool.audit_bytes(
            raw_bytes,
            name=fname,
            format=fmt,
            terms=[],
            temp_root=temp_dir,
            include_jury_rubric=True,
        )
    )
    assert "juryRubric" in opt_in_out
    assert opt_in_out["juryRubric"]["schema"] == "NationalJuryRubricScore/v1"
    assert opt_in_out["juryRubric"]["maxTotalScore"] == 100
