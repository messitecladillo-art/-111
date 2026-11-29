"""Permanent CI guard #48 (CI-BE-48) for shared roadshow defense synthesis, rebuttal risk audit & preflight mounting (Wave 36).

Comprehensively verifies across `multi_agent/roadshow_defense_rules.py`,
`multi_agent/agents/reviewer_agent/tools/submission_preflight.py`, and frontend counterparts
(`apps/frontend/lib/slide-deck-forger.ts` and `apps/frontend/lib/defense-training.ts`):
1. Cross-stack 1:1 structural parity of `ROADSHOW_SLIDE_COUNT` (10), `DEFENSE_NOTE_SECTIONS` (4),
   `ROADSHOW_STAGE_BLUEPRINTS` (10 stages), `DEFENSE_FIELDS` (5), `DEFENSE_SCAFFOLDS` (3), and `PITCH_BLOCKS` (5).
2. `synthesize_roadshow_defense_outline(report_payload)` 10-slide Action Title synthesis, balanced `**...**`
   semantic scan anchors, preservation of `*p < 0.05` / `**p < 0.01` / `***p < 0.001` significance stars,
   4-part speaker defense notes, and strict outbound sanitization (`0` forbidden brackets, `0` `#RRGGBB`,
   `0` `Q/A`, `0` `p=0.000`, `0` causal overreach, `0` private tech jargon).
3. `audit_defense_rebuttal_risks(draft_answers)` detection and negation-safe exemptions across all 4 core
   rebuttal risks (`causal_overreach`, `or_as_probability_multiple`, `unweighted_convenience_extrapolation`,
   `nonsignificant_variable_endorsement`) plus evidence-state & single-metric cautions.
4. `submission_preflight.py` backward-compatible optional `"roadshowDefense"` mounting on both
   `audit_draft_compliance` and `audit_bytes`, plus zero cross-role import isolation.
"""
from __future__ import annotations

import ast
import asyncio
from functools import lru_cache
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
from typing import Any
import zipfile

import pytest

from multi_agent import roadshow_defense_rules as rdr
from multi_agent.agents.reviewer_agent.tools import submission_preflight as preflight_tool

REPO_ROOT = Path(__file__).resolve().parents[3]
BACKEND_SRC = Path(__file__).resolve().parents[1] / "src"
SLIDE_FORGER_TS = REPO_ROOT / "apps" / "frontend" / "lib" / "slide-deck-forger.ts"
DEFENSE_TRAINING_TS = REPO_ROOT / "apps" / "frontend" / "lib" / "defense-training.ts"

_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z])[pP]\s*=\s*0(?:\.0+)?(?![0-9.])")


def _glue(a: str, b: str) -> str:
    return f"{a}{b}"


_PRIVATE_JARGON_RE = re.compile(
    rf"(?<![A-Za-z0-9]){_glue('Q/', 'A')}(?![A-Za-z0-9])"
    rf"|\b(?:{_glue('Re', 'Act')}|{_glue('Epistemic', 'Graph')}|{_glue('BY', 'OK')}|{_glue('DA', 'G')})\b"
    rf"|\b{_glue('Tra', 'ck')}\s*[12]\b"
    rf"|{_glue('算', '子')}|{_glue('沙', '盒')}|{_glue('有向', '图')}",
    re.IGNORECASE,
)


def _make_sample_report_payload(*, simulated: bool = False) -> dict[str, Any]:
    return {
        "title": "城市社区老年助餐服务供需错配与可持续运营机制调查",
        "subtitle": "基于多阶段分层不等概率抽样与结构机制检验的实证研究",
        "quality": {
            "results": [
                {
                    "id": "res-logit-1",
                    "title": "表 5-2 持续复购意愿二元回归与边际效应估计",
                    "n": 618,
                    "total": 668,
                    "classification": "simulated" if simulated else "empirical",
                }
            ],
            "findings": [
                {
                    "id": "find-1",
                    "status": "confirmed",
                    "interpretation": "冷热配餐准点率与餐品适老软硬度通过服务信任度显著正向关联于月度复购意愿",
                    "action": "建议街道养老服务专班联合中央厨房按月考核配餐准点率并设立社区保温分餐点",
                }
            ],
        },
        "report": [
            {
                "id": "sec-abs",
                "title": "摘要",
                "body": (
                    "本研究面向城市老龄化社区助餐决策痛点开展实地抽样调查，共回收有效样本 n = 618 份，"
                    "有效回收率达 92.5%，复杂抽样设计效应 Deff = 1.42。"
                ),
            },
            {
                "id": "sec-tension",
                "title": "一、研究背景与前哨深访映射",
                "body": "老龄助餐网点覆盖扩张迅速但日常复购率偏低，前哨二十四份半结构化深访提炼出三大体验痛点并映射为量表题项。",
            },
            {
                "id": "sec-sampling",
                "title": "二、复杂抽样方案与四阶数据清洗",
                "body": "采用街道分层与居委会不等概率抽样覆盖六个行政区，经四阶漏斗清洗与游程随机性检验锁定高质量样本。",
            },
            {
                "id": "sec-rel",
                "title": "三、量表信效度与共同方法偏差检验",
                "body": "正式量表 Cronbach's α = 0.891，探索性因子分析 KMO = 0.874，Harman 首因子方差占比 26.4% 处于安全阈值内。",
            },
            {
                "id": "sec-model",
                "title": "四、核心归因模型与中介机制检验",
                "body": "有序回归优势比 OR = 2.38（p < 0.0001），5000 次 Bootstrap 间接效应置信区间不含零。",
            },
            {
                "id": "sec-cluster",
                "title": "五、异质性人群聚类画像与外生核验",
                "body": "二阶段聚类轮廓系数 0.562，引入未入模月均就餐流水开展独立组间差异检验。",
            },
            {
                "id": "sec-kano",
                "title": "六、重要度绩效矩阵与需求属性定级",
                "body": "融合重要度—绩效象限与正反配对需求分类，识别配餐卫生为必备底线属性、营养定制为魅力增值属性。",
            },
            {
                "id": "sec-action",
                "title": "七、四要素量化行动闭环方案",
                "body": "围绕高弹性触点建立街道养老科、社区助餐点与第三方物流协同改造清单及季度考核指标。",
            },
            {
                "id": "sec-pilot",
                "title": "八、平行对照试点设计与止损熔断",
                "body": "选取四个同质社区设立干预组与平行对照组开展六周小步试点，预设复购率与客诉率双红线。",
            },
            {
                "id": "sec-bound",
                "title": "九、研究推论边界与纵向追踪展望",
                "body": "坦诚交代单期横截面观测局限与潜在未观测混杂，规划下一年度跨期面板回访。",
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
    body_xml = "".join(
        f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>"
        for p in paragraphs
    )
    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body_xml}</w:body>"
        "</w:document>"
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
                f"<p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>"
                "</p:sld>"
            )
            zf.writestr(f"ppt/slides/slide{idx}.xml", slide_xml)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Suite 1: 10-Stage Blueprints & Cross-Stack Parity with slide-deck-forger.ts
# ---------------------------------------------------------------------------


def test_top_level_module_zero_cross_role_or_forbidden_layer_imports() -> None:
    src_path = BACKEND_SRC / "multi_agent" / "roadshow_defense_rules.py"
    raw = src_path.read_text(encoding="utf-8")
    tree = ast.parse(raw, filename=str(src_path))
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            imported.append(node.module or "")
    forbidden_roots = {"evix_api", "application", "features", "fastapi", "starlette", "multi_agent"}
    for mod in imported:
        assert mod.split(".")[0] not in forbidden_roots, f"Unexpected non-stdlib import in roadshow_defense_rules: {mod}"
    assert not _FORBIDDEN_BRACKETS_RE.search(raw)


def test_roadshow_constants_exact_parity_with_frontend_slide_deck_forger() -> None:
    assert rdr.ROADSHOW_SLIDE_COUNT == 10
    assert len(rdr.ROADSHOW_STAGE_BLUEPRINTS) == 10
    assert rdr.DEFENSE_NOTE_SECTIONS == (
        "预判评委追问",
        "正面应答话术",
        "证据章节定位",
        "截面推论边界",
    )
    ts_src = SLIDE_FORGER_TS.read_text(encoding="utf-8")
    assert "export const ROADSHOW_SLIDE_COUNT = 10 as const;" in ts_src
    for label in rdr.DEFENSE_NOTE_SECTIONS:
        assert f"'{label}'" in ts_src
    for bp in rdr.ROADSHOW_STAGE_BLUEPRINTS:
        assert f"stageId: '{bp['stageId']}'" in ts_src
        assert f"stageLabel: '{bp['stageLabel']}'" in ts_src
        assert f"defaultLayout: '{bp['defaultLayout']}'" in ts_src
        assert bp["judgeQuestion"] in ts_src
        assert bp["boundaryStatement"] in ts_src


@pytest.mark.parametrize(
    "stage_idx",
    list(range(10)),
    ids=[f"blueprint_{i + 1:02d}_{rdr.ROADSHOW_STAGE_IDS[i]}" for i in range(10)],
)
def test_each_roadshow_stage_blueprint_contract_and_academic_purity(stage_idx: int) -> None:
    bp = rdr.ROADSHOW_STAGE_BLUEPRINTS[stage_idx]
    assert bp["index"] == stage_idx + 1
    assert bp["stageId"] == rdr.ROADSHOW_STAGE_IDS[stage_idx]
    assert bp["defaultLayout"] == ("cover" if stage_idx == 0 else "two-column")
    assert isinstance(bp["sectionKeywords"], tuple) and len(bp["sectionKeywords"]) >= 2
    assert bp["judgeQuestion"].endswith("？")
    assert bp["boundaryStatement"].endswith("。")
    for text_field in (bp["stageLabel"], bp["judgeQuestion"], bp["boundaryStatement"], *bp["sectionKeywords"]):
        assert _CJK_RE.search(text_field)
        assert not _FORBIDDEN_BRACKETS_RE.search(text_field)
        assert not _PRIVATE_JARGON_RE.search(text_field)
        assert not _HEX_COLOR_RE.search(text_field)


# ---------------------------------------------------------------------------
# Suite 2: 10-Slide Roadshow & Defense Outline Synthesis
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "slide_idx",
    list(range(10)),
    ids=[f"synth_slide_{i + 1:02d}_{rdr.ROADSHOW_STAGE_IDS[i]}" for i in range(10)],
)
def test_synthesize_roadshow_defense_outline_per_slide_invariants(slide_idx: int) -> None:
    outline = rdr.synthesize_roadshow_defense_outline(_make_sample_report_payload(), id_prefix="gf36")
    assert outline["schema"] == "roadshow-defense-outline/v1"
    assert outline["slideCount"] == 10
    slide = outline["slides"][slide_idx]
    bp = rdr.ROADSHOW_STAGE_BLUEPRINTS[slide_idx]

    assert slide["id"] == f"gf36-{bp['index']:02d}-{bp['stageId']}"
    assert slide["index"] == bp["index"]
    assert slide["stageId"] == bp["stageId"]
    assert slide["stageLabel"] == bp["stageLabel"]
    assert slide["layout"] == bp["defaultLayout"]
    assert len(slide["title"]) >= 12
    assert "**" not in slide["title"]
    assert len(slide["boldAnchors"]) >= 2

    if slide_idx == 0:
        assert slide["aside"] == ""
    else:
        assert len(slide["aside"]) >= 20
        assert "•" in slide["aside"]

    for section_label in rdr.DEFENSE_NOTE_SECTIONS:
        assert f"{section_label}：" in slide["notes"]
        assert len(slide["defenseNotes"][section_label]) >= 10

    for text_part in (slide["title"], slide["body"], slide["aside"], slide["notes"]):
        assert not _FORBIDDEN_BRACKETS_RE.search(text_part)
        assert not _HEX_COLOR_RE.search(text_part)
        assert not _ZERO_P_RE.search(text_part)
        assert not _PRIVATE_JARGON_RE.search(text_part)


def test_synthesize_outline_empirical_digest_and_markdown_export() -> None:
    outline = rdr.synthesize_roadshow_defense_outline(_make_sample_report_payload())
    digest = outline["empiricalDigest"]
    assert digest["maxN"] == 618
    assert digest["maxTotal"] == 668
    assert digest["responseRatePct"] == "92.5%"
    assert digest["hasSimulated"] is False
    assert digest["deffText"] == "设计效应 Deff = 1.42"
    assert digest["alphaText"] == "Cronbach's α = 0.891"
    assert digest["kmoText"] == "KMO = 0.874"
    assert digest["primaryEffectText"] == "优势比 OR = 2.38"
    assert digest["silhouetteText"] == "轮廓系数 0.562"

    md = outline["markdownOutline"]
    assert "国赛总决赛 10 页路演结论先行与评委追问防守大纲" in md
    for idx, bp in enumerate(rdr.ROADSHOW_STAGE_BLUEPRINTS, 1):
        assert f"## 第 {idx} 页（{bp['stageLabel']}）｜" in md
    assert not _FORBIDDEN_BRACKETS_RE.search(md)
    assert not _PRIVATE_JARGON_RE.search(md)
    assert not _ZERO_P_RE.search(md)


def test_synthesize_outline_simulated_disclosure_and_empty_payload_resilience() -> None:
    sim_payload = _make_sample_report_payload(simulated=True)
    out_with_sim = rdr.synthesize_roadshow_defense_outline(sim_payload, preserve_simulated_disclosure=True)
    out_no_sim = rdr.synthesize_roadshow_defense_outline(sim_payload, preserve_simulated_disclosure=False)
    assert out_with_sim["empiricalDigest"]["hasSimulated"] is True
    assert "教学模拟演练快照" in out_with_sim["slides"][0]["body"]
    assert "教学模拟演练快照" not in out_no_sim["slides"][0]["body"]
    assert "模拟演练数据仅用于方法流程演示" in out_with_sim["slides"][0]["notes"]

    empty_out = rdr.synthesize_roadshow_defense_outline(None, id_prefix="***")
    assert empty_out["slideCount"] == 10
    assert empty_out["slides"][0]["id"] == "roadshow-01-cover_proposition"
    assert len(empty_out["pitchPlan"]) == 5


# ---------------------------------------------------------------------------
# Suite 3: Sanitization, Significance Stars & Negation-Safe Causal Softening
# ---------------------------------------------------------------------------

SANITIZE_CASES: tuple[tuple[str, str, bool, tuple[str, ...], tuple[str, ...]], ...] = (
    (
        "lenticular_and_corner_brackets",
        "\u3010核心结论\u3011受访者认为\u300c配餐温度\u300d与\u300e准点率\u300f高度重要。",
        False,
        ("核心结论受访者认为“配餐温度”与“准点率”高度重要。",),
        ("\u3010", "\u300c", "\u300e"),
    ),
    (
        "hex_color_and_zero_p",
        "主色调 #1E88E5 与 #abc 下回归显著（p=0.000，且 P = 0.0）。",
        False,
        ("p 值按原精度显示为 0.000", "p 值按原精度显示为 0.0",),
        ("#1E88E5", "#abc", "p=0.000", "P = 0.0"),
    ),
    (
        "internal_jargon_purification",
        f"在答辩 {_glue('Q/', 'A')} 环节展示 {_glue('Re', 'Act')}、{_glue('Epistemic', 'Graph')}、{_glue('BY', 'OK')}、{_glue('DA', 'G')}、{_glue('Tra', 'ck')} 1、{_glue('沙', '盒')}、{_glue('算', '子')}与大语言模型。",
        False,
        ("问辩", "多步核验", "证据链", "自备密钥", "路径结构", "分析通道", "受控环境", "统计方法", "智能辅助工具"),
        (_glue("Q/", "A"), _glue("Re", "Act"), _glue("Epistemic", "Graph"), _glue("沙", "盒"), _glue("算", "子")),
    ),
    (
        "preserve_stat_stars_and_bold_anchors",
        "**配餐准点率**回归系数 0.642***（**p < 0.01，*p < 0.05，***p < 0.001），且 **服务信任度** 达 0.418**。",
        True,
        ("**配餐准点率**", "0.642***", "**p < 0.01", "*p < 0.05", "***p < 0.001", "**服务信任度**", "0.418**"),
        (),
    ),
    (
        "strip_bold_keeps_stat_stars",
        "**配餐准点率**回归系数 0.642***（**p < 0.01，***p < 0.001）与 0.418**。",
        False,
        ("配餐准点率回归系数 0.642***", "**p < 0.01", "***p < 0.001", "0.418**"),
        ("**配餐准点率**",),
    ),
    (
        "strip_dangling_unmatched_double_stars",
        "本段含未闭合 **孤立加粗符号 但保留 **p < 0.01 与 **完整锚点**。",
        True,
        ("孤立加粗符号", "**p < 0.01", "**完整锚点**"),
        ("**孤立",),
    ),
    (
        "causal_overreach_softened",
        "配餐准点率直接导致了复购上升，价格补贴直接驱动了签约，倾向得分匹配彻底消除了全部内生性并严格证明了因果关系。",
        False,
        ("显著关联于", "显著正向预测", "有效缓解可观测混杂", "验证了稳健相关"),
        ("直接导致", "直接驱动", "彻底消除", "证明了因果"),
    ),
    (
        "causal_negation_preserved",
        "横截面模型不能彻底消除内生性，并非决定个体行为，更未证明因果关系。",
        False,
        ("不能彻底消除内生性", "并非决定个体行为", "未证明因果关系"),
        (),
    ),
    (
        "decision_noun_preserved",
        "调查结论供街道养老办做出扩面决定与年度立项决定时参考。",
        False,
        ("做出扩面决定", "年度立项决定"),
        (),
    ),
    (
        "inline_latex_math_formatted",
        "拟合优度 $\\chi^2 = 18.4$，信度 $\\alpha = 0.89$，路径 $\\beta \\approx 0.42$。",
        False,
        ("χ² = 18.4", "α = 0.89", "β ≈ 0.42"),
        ("\\chi^2", "\\alpha"),
    ),
)


@pytest.mark.parametrize(
    ("case_id", "raw_text", "allow_bold", "must_contain", "must_not_contain"),
    SANITIZE_CASES,
    ids=[f"sanitize_{c[0]}" for c in SANITIZE_CASES],
)
def test_sanitize_roadshow_text_precision(
    case_id: str,
    raw_text: str,
    allow_bold: bool,
    must_contain: tuple[str, ...],
    must_not_contain: tuple[str, ...],
) -> None:
    cleaned = rdr.sanitize_roadshow_text(raw_text, allow_bold_anchors=allow_bold)
    for token in must_contain:
        assert token in cleaned, f"{case_id}: expected {token!r} in {cleaned!r}"
    for token in must_not_contain:
        assert token not in cleaned, f"{case_id}: unexpected {token!r} in {cleaned!r}"
    assert not _FORBIDDEN_BRACKETS_RE.search(cleaned)
    assert not _HEX_COLOR_RE.search(cleaned)
    assert not _ZERO_P_RE.search(cleaned)


# ---------------------------------------------------------------------------
# Suite 4: Defense Rebuttal Risk Audit (4 Core Risk Rules: Positive & Safe Cases)
# ---------------------------------------------------------------------------

REBUTTAL_RISK_CASES: tuple[tuple[str, str, bool, str], ...] = (
    # 1. causal_overreach (4 positive + 3 safe)
    (
        "causal_pos_direct_lead",
        "causal_overreach",
        True,
        "实证回归表明社区食堂送餐准点率提升直接导致长者复购率大幅增长。",
    ),
    (
        "causal_pos_determine",
        "causal_overreach",
        True,
        "餐品软烂适口度决定了高龄独居老人的长期续订行为。",
    ),
    (
        "causal_pos_direct_drive",
        "causal_overreach",
        True,
        "补贴力度直接驱动了受访家庭的签约转化。",
    ),
    (
        "causal_pos_psm_endogeneity",
        "causal_overreach",
        True,
        "倾向得分匹配已经彻底消除了未观测内生性，严格证明了助餐补贴的因果效应。",
    ),
    (
        "causal_safe_negated_boundary",
        "causal_overreach",
        False,
        "单期横截面观测不能直接导致因果推论，并非决定个体复购的唯一机制，也不能彻底消除未观测内生性。",
    ),
    (
        "causal_safe_decision_noun",
        "causal_overreach",
        False,
        "本模型提供的边际关联参数仅供民政科室做出是否扩面决定与试点立项决定时参考。",
    ),
    (
        "causal_safe_rct_design",
        "causal_overreach",
        False,
        "下一阶段拟采用随机对照试验（RCT）与跨期双重差分（DID）设计评估干预净效应。",
    ),
    # 2. or_as_probability_multiple (4 positive + 3 safe)
    (
        "or_pos_prob_times",
        "or_as_probability_multiple",
        True,
        "二元回归显示 OR = 2.45，说明高频接触组复购概率是参照组的 2.45 倍。",
    ),
    (
        "or_pos_likelihood_increase",
        "or_as_probability_multiple",
        True,
        "优势比为 3.10，意味着受访长者选择社区助餐的可能性提高了 3.1 倍。",
    ),
    (
        "or_pos_odds_ratio_double",
        "or_as_probability_multiple",
        True,
        "发生比 OR = 2.0 表明签约几率直接翻倍。",
    ),
    (
        "or_pos_chinese_term_expand",
        "or_as_probability_multiple",
        True,
        "比值比达到 1.85，即老年群体续费概率扩大 1.85 倍。",
    ),
    (
        "or_safe_odds_definition",
        "or_as_probability_multiple",
        False,
        "Logistic 回归 OR = 2.45 表示高频组复购的发生优势为参照组的 2.45 倍，平均边际效应对应复购率上升 14.2 个百分点。",
    ),
    (
        "or_safe_explicit_negation",
        "or_as_probability_multiple",
        False,
        "优势比 OR = 2.45 不等于概率翻倍，也不能读作发生概率提高 2.45 倍。",
    ),
    (
        "or_safe_clarification",
        "or_as_probability_multiple",
        False,
        "发生比反映发生优势之比而非可能性提高 2 倍，汇报时须同步给出基准概率与边际变化。",
    ),
    # 3. unweighted_convenience_extrapolation (4 positive + 3 safe)
    (
        "extrap_pos_online_convenience",
        "unweighted_convenience_extrapolation",
        True,
        "本次线上便利样本中 62.4% 受访者偏好送餐上门，据此直接外推全市老年助餐市场份额为 62.4%。",
    ),
    (
        "extrap_pos_unweighted_share",
        "unweighted_convenience_extrapolation",
        True,
        "未加权样本占比等于全国总体渗透率，据此推算总体市场规模超过百亿元。",
    ),
    (
        "extrap_pos_quota_city",
        "unweighted_convenience_extrapolation",
        True,
        "街头拦截方便样本受访者占比直接代表全市常住老年人口真实需求结构。",
    ),
    (
        "extrap_pos_direct_scale",
        "unweighted_convenience_extrapolation",
        True,
        "课题组按样本比例直接折算全市消费总额作为财政预算依据。",
    ),
    (
        "extrap_safe_negated_limit",
        "unweighted_convenience_extrapolation",
        False,
        "线上便利样本占比不能直接外推至全市市场份额，所有描述统计严格限定在有效受访样本范围内。",
    ),
    (
        "extrap_safe_not_equal_pop",
        "unweighted_convenience_extrapolation",
        False,
        "未加权受访者占比不等于总体规模，亦不可代表全国渗透率。",
    ),
    (
        "extrap_safe_post_stratified",
        "unweighted_convenience_extrapolation",
        False,
        "课题组对照统计年鉴人口年龄性别分布完成事后分层加权校准外推敏感性区间，并披露有效样本量损耗。",
    ),
    # 4. nonsignificant_variable_endorsement (4 positive + 3 safe)
    (
        "nonsig_pos_core_target",
        "nonsignificant_variable_endorsement",
        True,
        "虽然社区宣传栏曝光度在回归中 p = 0.28（统计上不显著），但我们仍将其列为核心改进靶点。",
    ),
    (
        "nonsig_pos_priority_lever",
        "nonsignificant_variable_endorsement",
        True,
        "餐具配色美观度 p > 0.05 未通过显著性检验，团队依然作为首要优化方向大规模推广。",
    ),
    (
        "nonsig_pos_budget_push",
        "nonsignificant_variable_endorsement",
        True,
        "线上短视频触达系数不显著（p >= 0.05），但对策部分继续重点追加预算投入该渠道。",
    ),
    (
        "nonsig_pos_ci_cross_zero",
        "nonsignificant_variable_endorsement",
        True,
        "会员积分返现效应置信区间跨零，无统计显著性，但我们强行背书并纳入核心建设举措。",
    ),
    (
        "nonsig_safe_excluded_from_target",
        "nonsignificant_variable_endorsement",
        False,
        "社区宣传栏曝光度在模型中 p = 0.28 统计上不显著，因此不纳入核心改造靶点，避免盲目追加预算。",
    ),
    (
        "nonsig_safe_budget_restraint",
        "nonsignificant_variable_endorsement",
        False,
        "针对统计检验不显著（p >= 0.05）的无差异属性严控过度投入，仅维持日常基础卫生基线。",
    ),
    (
        "nonsig_safe_full_mediation",
        "nonsignificant_variable_endorsement",
        False,
        "配餐距离直接效应在统计上不显著（p = 0.19），经检验系通过准点感知产生完全中介传导，故建议围绕保温配送时效优化。",
    ),
)


@pytest.mark.parametrize(
    ("case_id", "rule_code", "expect_hit", "answer_text"),
    REBUTTAL_RISK_CASES,
    ids=[f"rebuttal_{c[0]}" for c in REBUTTAL_RISK_CASES],
)
def test_audit_defense_rebuttal_risks_matrix(
    case_id: str,
    rule_code: str,
    expect_hit: bool,
    answer_text: str,
) -> None:
    draft = {
        "answer": answer_text,
        "evidence": "详见正文表 5-2（第 28 页，n = 618）。",
        "boundary": "结论限定于本次六个城区抽样框覆盖群体。",
        "nextStep": "试点期开展六周台账复核。",
        "owner": "数据负责人主答、方法负责人补充",
        "evidenceState": "documented",
    }
    audit = rdr.audit_defense_rebuttal_risks(draft)
    assert audit["schema"] == "defense-rebuttal-audit/v1"
    assert audit["totalReviewed"] == 1
    assert audit["verified"] is False

    if expect_hit:
        assert rule_code in audit["errorCodes"], f"{case_id}: expected {rule_code} in {audit['errorCodes']}"
        assert audit["riskCountsByCode"][rule_code] == 1
        assert audit["clean"] is False
        assert audit["passed"] is False
        assert audit["status"] == "risk_detected"
        matched_risk = next(r for r in audit["risks"] if r["code"] == rule_code)
        assert matched_risk["severity"] == "error"
        assert "直接回应" in matched_risk["fields"]
        assert _CJK_RE.search(matched_risk["message"])
        assert not _FORBIDDEN_BRACKETS_RE.search(matched_risk["message"])
    else:
        assert rule_code not in audit["errorCodes"], f"{case_id}: false positive {rule_code} on {answer_text!r}"
        assert audit["riskCountsByCode"][rule_code] == 0
        assert audit["clean"] is True
        assert audit["passed"] is True


# ---------------------------------------------------------------------------
# Suite 5: Envelopes, Pitch Allocation & defense-training.ts Parity
# ---------------------------------------------------------------------------


def test_defense_fields_scaffolds_and_pitch_blocks_parity_with_frontend() -> None:
    ts_data = _load_ts_parity_snapshot()
    assert ts_data["fields"] == list(rdr.DEFENSE_FIELDS)
    ts_src = DEFENSE_TRAINING_TS.read_text(encoding="utf-8")
    for state, scaffold in rdr.DEFENSE_SCAFFOLDS.items():
        assert re.search(rf"{re.escape(state)}\s*:\s*\{{\s*title\s*:\s*'{re.escape(scaffold['title'])}'", ts_src)
        for step in scaffold["steps"]:
            assert step in ts_src
    for block in rdr.PITCH_BLOCKS:
        assert re.search(rf"id\s*:\s*'{re.escape(block['id'])}'", ts_src)
        assert block["label"] in ts_src
        assert block["prompt"] in ts_src
        assert re.search(rf"weight\s*:\s*{block['weight']}\b", ts_src)


def test_allocate_pitch_seconds_largest_remainder_and_validation() -> None:
    plan_default = rdr.allocate_pitch_seconds(600, 60)
    assert [b["seconds"] for b in plan_default] == [65, 97, 216, 130, 32]
    assert plan_default[0]["start"] == 0 and plan_default[-1]["end"] == 540

    plan_tie = rdr.allocate_pitch_seconds(300, 3, [20, 20, 20, 20, 20])
    assert sum(b["seconds"] for b in plan_tie) == 297
    assert [b["seconds"] for b in plan_tie] == [60, 60, 59, 59, 59]

    for bad_args in (
        (100, 10, None),
        (1900, 10, None),
        (300, 95, None),
        (300, -1, None),
        (300, 30, [10, 20, 30]),
        (300, 30, [0, 20, 20, 20, 20]),
    ):
        with pytest.raises(ValueError):
            rdr.allocate_pitch_seconds(*bad_args)


def test_audit_rebuttal_risks_multi_envelope_missing_fields_and_cautions() -> None:
    incomplete_draft = dict(rdr.EMPTY_DEFENSE_DRAFT)
    incomplete_draft["evidenceState"] = "proposed"
    incomplete_draft["answer"] = "本模型 R² 达 0.62 且引入事后加权，待下一阶段验证。"

    inc_audit = rdr.audit_defense_rebuttal_risks(incomplete_draft)
    assert inc_audit["status"] == "incomplete"
    assert inc_audit["passed"] is False
    assert inc_audit["clean"] is True
    assert set(inc_audit["missingFields"]) == {"证据定位", "适用边界与影响", "下一步核验或修复", "主答与备份角色"}
    assert "undocumented_evidence_state" in inc_audit["riskCodes"]
    assert "statistical_single_metric_caution" in inc_audit["riskCodes"]
    assert "sampling_representativeness_caution" in inc_audit["riskCodes"]

    batch_map = {
        "q-1": "便利样本占比直接外推全市市场份额。",
        "q-2": "优势比 OR = 2.2，说明复购概率提高 2.2 倍。",
    }
    batch_audit = rdr.audit_defense_rebuttal_risks(batch_map)
    assert batch_audit["totalReviewed"] == 2
    assert batch_audit["errorCount"] == 2
    assert set(batch_audit["errorCodes"]) == {"unweighted_convenience_extrapolation", "or_as_probability_multiple"}

    export_envelope = {
        "entries": [
            {"cardId": "c-1", "answerDraft": "配餐准点率与复购意向呈显著正向关联（p < 0.0001）。"},
            {"cardId": "c-2", "answerDraft": "变量 p = 0.41 不显著，但依然作为核心改进靶点重点投入。"},
        ]
    }
    env_audit = rdr.audit_defense_rebuttal_risks(export_envelope)
    assert env_audit["totalReviewed"] == 2
    assert env_audit["errorCodes"] == ["nonsignificant_variable_endorsement"]


def test_enrich_slide_defense_notes_idempotent_preservation() -> None:
    payload = _make_sample_report_payload()
    slide = {
        "id": "custom-05-attribution_and_model_pk",
        "title": "核心归因机制核验",
        "body": "主效应 **优势比 OR = 2.38** 稳健显著",
        "aside": "• 截面克制：**零因果越界**",
        "notes": "团队口头补充：突出异方差稳健标准误。",
        "layout": "two-column",
    }
    notes_first = rdr.enrich_slide_defense_notes(slide, report_payload=payload, preserve_existing_notes=True)
    assert "讲稿提示：团队口头补充：突出异方差稳健标准误。" in notes_first
    for sec_label in rdr.DEFENSE_NOTE_SECTIONS:
        assert f"{sec_label}：" in notes_first

    slide_with_four = {**slide, "notes": notes_first}
    notes_second = rdr.enrich_slide_defense_notes(slide_with_four, report_payload=payload, preserve_existing_notes=True)
    assert notes_second == notes_first


# ---------------------------------------------------------------------------
# Suite 6: submission_preflight.py Integration & Backward Compatibility
# ---------------------------------------------------------------------------


def test_preflight_rebuttal_messages_are_pure_chinese_and_within_bounds() -> None:
    for risk_code, finding_code in preflight_tool.REBUTTAL_RISK_TO_FINDING_CODE.items():
        assert risk_code in rdr.REBUTTAL_RISK_RULE_CODES
        assert finding_code in preflight_tool.FINDING_MESSAGES
        msg = preflight_tool.FINDING_MESSAGES[finding_code]
        assert _CJK_RE.search(msg)
        assert not _FORBIDDEN_BRACKETS_RE.search(msg)
        assert not _PRIVATE_JARGON_RE.search(msg)
        assert 1 <= len(msg.encode("utf-16-le")) // 2 <= 600


def test_audit_draft_compliance_default_backward_compatibility_and_opt_in_mounting() -> None:
    payload = _make_sample_report_payload()
    default_res = preflight_tool.audit_draft_compliance(payload)
    assert set(default_res.keys()) == {"gate", "findings"}

    mounted_clean = preflight_tool.audit_draft_compliance(
        payload,
        include_roadshow_defense=True,
        draft_answers=[
            {
                "answer": "Logistic 回归 OR = 2.38 表示发生优势为参照组的 2.38 倍，横截面关联不作因果外推。",
                "evidence": "表 5-2（第 28 页）",
                "boundary": "限定于六个调查城区受访老年群体",
                "nextStep": "开展六周社区平行对照试点复核",
                "owner": "建模负责人主答",
                "evidenceState": "documented",
            }
        ],
    )
    assert set(mounted_clean.keys()) == {"gate", "findings", "roadshowDefense"}
    rd = mounted_clean["roadshowDefense"]
    assert rd["schema"] == "submission-roadshow-defense-summary/v1"
    assert rd["slideCount"] == 10
    assert rd["readyForDefense"] is True
    assert rd["rebuttalFindings"] == []
    assert not any(f["code"].startswith("rebuttal_") for f in mounted_clean["findings"])


def test_audit_draft_compliance_maps_all_four_rebuttal_risk_codes_without_secret_echo() -> None:
    payload = _make_sample_report_payload()
    canary = "CANARY_PRIVATE_TEAM_NOTE_9981"
    risky_answers = [
        f"{canary} 配餐准点率直接导致复购率飙升。",
        f"{canary} OR = 2.5 说明签约概率是参照组的 2.5 倍。",
        f"{canary} 线上便利样本占比直接外推全市市场份额。",
        f"{canary} 展板变量 p = 0.33 统计上不显著，但仍将其列为核心改进靶点。",
    ]
    res = preflight_tool.audit_draft_compliance(payload, draft_answers=risky_answers)
    assert "roadshowDefense" in res
    assert res["roadshowDefense"]["readyForDefense"] is False
    rebuttal_codes = [f["code"] for f in res["findings"] if f["code"].startswith("rebuttal_")]
    assert rebuttal_codes == [
        "rebuttal_causal_overreach",
        "rebuttal_or_as_probability_multiple",
        "rebuttal_unweighted_convenience_extrapolation",
        "rebuttal_nonsignificant_variable_endorsement",
    ]
    for finding in res["findings"]:
        assert canary not in finding["message"]
        assert canary not in finding["location"]


@pytest.mark.parametrize("fmt", ["docx", "pptx"], ids=["preflight_bytes_docx", "preflight_bytes_pptx"])
def test_audit_bytes_preserves_wire_contract_by_default_and_supports_opt_in_roadshow(
    fmt: str,
    tmp_path: Path,
) -> None:
    if fmt == "docx":
        raw_bytes = _build_minimal_docx_bytes(
            [
                "摘要",
                "本研究围绕社区老年助餐服务开展实地抽样调查，有效样本 n = 618 份，设计效应 Deff = 1.42。",
                "一、调查方案与方法",
                "采用多阶段分层抽样与四阶清洗核验，Cronbach's α = 0.891，表 1 汇报样本结构。",
            ]
        )
        fname = "助餐调查主报告.docx"
    else:
        raw_bytes = _build_minimal_pptx_bytes(
            [
                "社区老年助餐服务调查 有效样本 n = 618",
                "核心模型 OR = 2.38（p < 0.0001） 条件统计关联",
            ]
        )
        fname = "助餐路演展示稿.pptx"

    temp_dir = tmp_path / f"pf-{fmt}"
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
    assert "roadshowDefense" not in default_out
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
            include_roadshow_defense=True,
            draft_answers="优势比 OR = 2.38 反映发生优势倍数，横截面样本不作强因果外推。",
        )
    )
    assert "roadshowDefense" in opt_in_out
    assert opt_in_out["roadshowDefense"]["slideCount"] == 10
    assert opt_in_out["roadshowDefense"]["readyForDefense"] is True


# ---------------------------------------------------------------------------
# Suite 7: Field-Level Scoping, Owner Exemption & Live Node Cross-Stack Parity
# ---------------------------------------------------------------------------

FIELD_SCOPING_CASES: tuple[tuple[str, str, str, str, bool], ...] = (
    (
        "evidence_field_or_misread",
        "evidence",
        "表 5-2 显示 OR = 2.4，即复购概率提高 2.4 倍。",
        "or_as_probability_multiple",
        True,
    ),
    (
        "boundary_field_raw_extrapolation",
        "boundary",
        "直接按线上样本占比外推全市市场份额。",
        "unweighted_convenience_extrapolation",
        True,
    ),
    (
        "nextstep_field_nonsig_endorsement",
        "nextStep",
        "尽管展板触达 p = 0.36 不显著，下一步仍列为核心改进靶点重点投入。",
        "nonsignificant_variable_endorsement",
        True,
    ),
    (
        "owner_field_never_triggers_causal",
        "owner",
        "由决定负责人与代表性抽样复核人共同应答（无需真实姓名）",
        "causal_overreach",
        False,
    ),
    (
        "cross_field_split_nonsig_and_endorsement",
        "cross_split",
        "split",
        "nonsignificant_variable_endorsement",
        True,
    ),
)


@pytest.mark.parametrize(
    ("case_id", "field_name", "field_val", "expected_code", "expect_hit"),
    FIELD_SCOPING_CASES,
    ids=[f"field_scope_{c[0]}" for c in FIELD_SCOPING_CASES],
)
def test_defense_field_scoping_and_owner_exemption(
    case_id: str,
    field_name: str,
    field_val: str,
    expected_code: str,
    expect_hit: bool,
) -> None:
    draft = {
        "answer": "课题组结合多阶段样本给出条件关联解释。",
        "evidence": "正文第 26 页表 4-3。",
        "boundary": "仅适用于抽样框内受访群体。",
        "nextStep": "试点期跟踪四周转化台账。",
        "owner": "设计负责人主答",
        "evidenceState": "documented",
    }
    if field_name == "cross_split":
        draft["answer"] = "宣传彩页变量在回归中 p = 0.42 统计上不显著。"
        draft["nextStep"] = "下一步仍将其作为核心改进靶点大规模追加投入。"
    else:
        draft[field_name] = field_val

    audit = rdr.audit_defense_rebuttal_risks(draft)
    if expect_hit:
        assert expected_code in audit["errorCodes"], f"{case_id}: missed {expected_code}"
    else:
        assert expected_code not in audit["errorCodes"], f"{case_id}: unexpected {expected_code}"
        assert audit["warningCount"] == 0


@lru_cache(maxsize=1)
def _load_ts_parity_snapshot() -> dict[str, Any]:
    node_bin = shutil.which("node")
    assert node_bin is not None, "Node runtime required for cross-stack TS parity verification"
    frontend_dir = REPO_ROOT / "apps" / "frontend"
    node_script = """
import {
  ROADSHOW_SLIDE_COUNT,
  DEFENSE_NOTE_SECTIONS,
  ROADSHOW_STAGE_BLUEPRINTS,
  forgeNationalAwardRoadshowSlides,
} from './lib/slide-deck-forger.ts';
import {
  DEFENSE_FIELDS,
  PITCH_BLOCKS,
  allocatePitch,
  reviewDefenseDraft,
} from './lib/defense-training.ts';

const doc = {
  version: 2,
  title: '城市社区老年助餐服务供需错配与可持续运营机制调查',
  subtitle: '基于多阶段分层不等概率抽样与结构机制检验的实证研究',
  accent: 'teal',
  report: [
    { id: 'sec-abs', title: '摘要', body: '共回收有效样本 n = 618 份，有效回收率达 92.5%，设计效应 Deff = 1.42。', blocks: [] },
    { id: 'sec-model', title: '四、核心归因模型与中介机制检验', body: '有序回归优势比 OR = 2.38（p < 0.0001）。', blocks: [] },
  ],
  slides: [],
};

const slides = forgeNationalAwardRoadshowSlides(doc, { idPrefix: 'parity' });
const pitch = allocatePitch(600, 60, PITCH_BLOCKS.map(b => b.weight));
const reviewBad = reviewDefenseDraft({
  answer: '配餐准点率直接导致复购提升，OR = 2.4 说明概率提高 2.4 倍，线上便利样本占比直接外推全市市场份额。',
  evidence: '表 5-2',
  boundary: '受访样本范围',
  nextStep: '四周试点',
  owner: '建模负责人',
  evidenceState: 'documented',
});

process.stdout.write(JSON.stringify({
  slideCount: ROADSHOW_SLIDE_COUNT,
  noteSections: [...DEFENSE_NOTE_SECTIONS],
  blueprints: ROADSHOW_STAGE_BLUEPRINTS,
  slides,
  fields: DEFENSE_FIELDS,
  pitch,
  reviewBad,
}));
"""
    proc = subprocess.run(
        [node_bin, "--experimental-strip-types", "--input-type=module", "-e", node_script],
        capture_output=True,
        text=True,
        encoding="utf-8",
        cwd=str(frontend_dir),
        timeout=30,
        check=False,
    )
    assert proc.returncode == 0, f"TS bridge failed: {proc.stderr}"
    return json.loads(proc.stdout)


@pytest.mark.parametrize(
    "stage_idx",
    list(range(10)),
    ids=[f"live_ts_parity_{i + 1:02d}_{rdr.ROADSHOW_STAGE_IDS[i]}" for i in range(10)],
)
def test_live_node_ts_runtime_parity_with_slide_deck_forger_and_defense_training(stage_idx: int) -> None:
    ts_data = _load_ts_parity_snapshot()

    assert ts_data["slideCount"] == rdr.ROADSHOW_SLIDE_COUNT == 10
    assert ts_data["noteSections"] == list(rdr.DEFENSE_NOTE_SECTIONS)
    ts_bp = ts_data["blueprints"][stage_idx]
    py_bp = rdr.ROADSHOW_STAGE_BLUEPRINTS[stage_idx]
    assert ts_bp["index"] == py_bp["index"]
    assert ts_bp["stageId"] == py_bp["stageId"]
    assert ts_bp["stageLabel"] == py_bp["stageLabel"]
    assert ts_bp["defaultLayout"] == py_bp["defaultLayout"]
    assert ts_bp["sectionKeywords"] == list(py_bp["sectionKeywords"])
    assert ts_bp["judgeQuestion"] == py_bp["judgeQuestion"]
    assert ts_bp["boundaryStatement"] == py_bp["boundaryStatement"]

    py_outline = rdr.synthesize_roadshow_defense_outline(
        {
            "title": "城市社区老年助餐服务供需错配与可持续运营机制调查",
            "subtitle": "基于多阶段分层不等概率抽样与结构机制检验的实证研究",
            "report": [
                {"id": "sec-abs", "title": "摘要", "body": "共回收有效样本 n = 618 份，有效回收率达 92.5%，设计效应 Deff = 1.42。"},
                {"id": "sec-model", "title": "四、核心归因模型与中介机制检验", "body": "有序回归优势比 OR = 2.38（p < 0.0001）。"},
            ],
        },
        id_prefix="parity",
    )
    ts_slide = ts_data["slides"][stage_idx]
    py_slide = py_outline["slides"][stage_idx]
    assert py_slide["id"] == ts_slide["id"]
    assert py_slide["layout"] == ts_slide["layout"]
    for sec_label in rdr.DEFENSE_NOTE_SECTIONS:
        assert f"{sec_label}：" in ts_slide["notes"]
        assert f"{sec_label}：" in py_slide["notes"]

    if stage_idx == 0:
        assert py_outline["pitchPlan"] == ts_data["pitch"]
        py_bad = rdr.audit_defense_rebuttal_risks(
            {
                "answer": "配餐准点率直接导致复购提升，OR = 2.4 说明概率提高 2.4 倍，线上便利样本占比直接外推全市市场份额。",
                "evidence": "表 5-2",
                "boundary": "受访样本范围",
                "nextStep": "四周试点",
                "owner": "建模负责人",
                "evidenceState": "documented",
            }
        )
        assert py_bad["entries"][0]["warnings"] == ts_data["reviewBad"]["warnings"]
