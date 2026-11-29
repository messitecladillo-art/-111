"""Shared 17th-Edition National Competition 100-Point 5-Dimension Jury Rubric Scorer & Gap Prescription Engine.

Top-level pure-stdlib module under `multi_agent` (zero cross-role imports) maintaining
cross-stack structural and semantic parity with `apps/frontend/lib/national-jury-rubric-scorer.ts`:
1. Official 5 evaluation dimensions (`15 + 20 + 30 + 20 + 15 = 100` points):
   - `topic_framing` (`选题价值与问题界定`, 15 pts)
   - `sampling_and_qc` (`方案设计与抽样质控`, 20 pts)
   - `modeling_and_depth` (`统计建模与实证深度`, 30 pts)
   - `action_and_pilot` (`对策落地与试行闭环`, 20 pts)
   - `formatting_and_compliance` (`学术排版与双卷合规`, 15 pts)
2. One-vote veto detection & tier demotion (`JURY_VETO_RULE_CODES`):
   - `blind_review_leak` (concrete university/department, advisor/member name, student ID/phone/email)
   - `main_volume_page_overflow` (Volume 1 main report `> 65` pages)
   - `severe_method_fabrication` (claiming generative dialogue/vision as primary survey fieldwork or
     undisclosed synthetic sample fabrication)
3. Deterministic tier prediction (`>= 92` National First-Prize Contender benchmark) and
   Top-5 leverage-sorted actionable gap prescriptions (`topPrescriptions`).
"""
from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

NATIONAL_JURY_RUBRIC_SCHEMA: str = "NationalJuryRubricScore/v1"
JURY_RUBRIC_SCHEMA: str = NATIONAL_JURY_RUBRIC_SCHEMA
JURY_RUBRIC_EDITION: str = "第十七届"
JURY_EDITION: str = JURY_RUBRIC_EDITION
JURY_RUBRIC_TOTAL_POINTS: int = 100
JURY_TOTAL_MAX_POINTS: int = 100
JURY_MAIN_VOLUME_MAX_PAGES: int = 65
JURY_FIRST_PRIZE_CONTENDER_MIN_SCORE: int = 92
JURY_FIRST_PRIZE_BENCHMARK: int = 92

JURY_RUBRIC_DIMENSION_IDS: tuple[str, ...] = (
    "topic_framing",
    "sampling_and_qc",
    "modeling_and_depth",
    "action_and_pilot",
    "formatting_and_compliance",
)

JURY_RUBRIC_DIMENSIONS: tuple[dict[str, Any], ...] = (
    {
        "id": "topic_framing",
        "index": 1,
        "title": "选题价值与问题界定",
        "shortLabel": "选题与界定",
        "weight": 15,
        "maxPoints": 15,
        "maxScore": 15,
        "advisorId": "design",
        "advisorRole": "选题与文献顾问",
        "summary": "核验双段式规范标题、单页黄金摘要、宏观与微观现实张力及前哨深访向正式问卷构念的映射闭环。",
    },
    {
        "id": "sampling_and_qc",
        "index": 2,
        "title": "方案设计与抽样质控",
        "shortLabel": "抽样与质控",
        "weight": 20,
        "maxPoints": 20,
        "maxScore": 20,
        "advisorId": "evidence",
        "advisorRole": "抽样与问卷设计顾问",
        "summary": "核验多阶段抽样框与设计效应 Deff、跳题路径条件分母、预调查纯化、四阶清洗游程检验及事后分层加权校准。",
    },
    {
        "id": "modeling_and_depth",
        "index": 3,
        "title": "统计建模与实证深度",
        "shortLabel": "建模与实证",
        "weight": 30,
        "maxPoints": 30,
        "maxScore": 30,
        "advisorId": "modeling",
        "advisorRole": "计量建模与实证顾问",
        "summary": "核验量表信效度与同源偏差、递进参数解释模型、高阶机制与多模型交叉印证、外生核验分群画像及横截面因果克制。",
    },
    {
        "id": "action_and_pilot",
        "index": 4,
        "title": "对策落地与试行闭环",
        "shortLabel": "对策与闭环",
        "weight": 20,
        "maxPoints": 20,
        "maxScore": 20,
        "advisorId": "writing",
        "advisorRole": "商业与公共治理顾问",
        "summary": "核验实证断点与细分人群靶向对齐、具名执行科室与去套话实体方案、分阶段量化指标预算及平行对照试点止损红线。",
    },
    {
        "id": "formatting_and_compliance",
        "index": 5,
        "title": "学术排版与双卷合规",
        "shortLabel": "排版与合规",
        "weight": 15,
        "maxPoints": 15,
        "maxScore": 15,
        "advisorId": "delivery",
        "advisorRole": "排版与盲审终审顾问",
        "summary": "核验正本 65 页红线与独立附录分卷、规范编号三线表与参考文献、学术文风标点纯度及双盲匿名与辅助工具透明边界。",
    },
)

JURY_DIMENSION_WEIGHT_MAP: dict[str, int] = {d["id"]: d["weight"] for d in JURY_RUBRIC_DIMENSIONS}

JURY_VETO_RULE_CODES: tuple[str, ...] = (
    "blind_review_leak",
    "main_volume_page_overflow",
    "severe_method_fabrication",
)

JURY_AWARD_TIER_IDS: tuple[str, ...] = (
    "national_first_contender",
    "national_first_ready",
    "national_second",
    "national_third",
    "needs_remediation",
)

JURY_VETO_CATALOG: dict[str, dict[str, str]] = {
    "blind_review_leak": {
        "code": "blind_review_leak",
        "title": "双盲匿名评审身份泄露",
        "description": "标题、正文或附件元数据出现未脱敏高校院系、指导教师或参赛队员姓名、学号手机号或个人邮箱。",
        "prescription": "立即清零全文与文档属性中的具体学校院系、师生姓名、学号电话及个人邮箱，统一替换为双盲匿名代称。",
    },
    "main_volume_page_overflow": {
        "code": "main_volume_page_overflow",
        "title": "正本卷超出第十七届 65 页硬上限",
        "description": "封面、摘要、目录与正文（含参考文献）合并超过 65 页，或将整份原始问卷与代码硬塞入正本卷导致超限。",
        "prescription": "严格按第十七届双卷四件套规范将完整问卷、变量编码簿、清洗台账与补充检验剥离至独立附录卷，将正本压入 65 页以内。",
    },
    "severe_method_fabrication": {
        "code": "severe_method_fabrication",
        "title": "严重调查方法伪造或合成样本冒充实测",
        "description": "将向智能工具提问对话或视觉生成冒充一手实地抽样调查方法，或故意隐瞒合成模拟样本冒充正式参赛实测数据。",
        "prescription": "严禁以智能工具对话替代真人受访抽样；须基于真实抽样采集一手数据并如实披露研究辅助工具使用边界。",
    },
}

JURY_AWARD_TIERS: tuple[dict[str, Any], ...] = (
    {
        "id": "national_first_contender",
        "tierCode": "national_first_contender",
        "label": "国一冲冠基准",
        "tierLabel": "国一冲冠基准",
        "minScore": 92,
        "maxScore": 100,
        "summary": "五维证据链闭环严密、统计深度与治理落地兼具，达到全国总决赛一等奖冲冠水准。",
    },
    {
        "id": "national_first_ready",
        "tierCode": "national_first_ready",
        "label": "国一稳健区间",
        "tierLabel": "国一稳健区间",
        "minScore": 85,
        "maxScore": 91.99,
        "summary": "核心抽样、建模与对策框架扎实，补齐局部细节短板即可稳健冲击全国一等奖。",
    },
    {
        "id": "national_second",
        "tierCode": "national_second",
        "label": "国二竞争力区间",
        "tierLabel": "国二竞争力区间",
        "minScore": 75,
        "maxScore": 84.99,
        "summary": "整体结构完整，但在高阶机制检验、外生分群核验或试点止损量化闭环上仍有明显提分空间。",
    },
    {
        "id": "national_third",
        "tierCode": "national_third",
        "label": "国三达标区间",
        "tierLabel": "国三达标区间",
        "minScore": 60,
        "maxScore": 74.99,
        "summary": "具备基础描述与简单检验，亟需补强复杂抽样校准、多模型深度归因与四要素量化对策。",
    },
    {
        "id": "needs_remediation",
        "tierCode": "needs_remediation",
        "label": "待整改补强",
        "tierLabel": "待整改补强",
        "minScore": 0,
        "maxScore": 59.99,
        "summary": "存在一票否决合规硬伤或核心章节严重缺漏，须优先消除硬伤并补齐实证主线后再提交。",
    },
)

ROADSHOW_SLIDE_RUBRIC_MAP: tuple[dict[str, Any], ...] = (
    {"slideIndex": 1, "stageId": "cover_proposition", "stageLabel": "封面命题与核心价值主张", "dimensionId": "topic_framing", "dimensionTitle": "选题价值与问题界定", "dimensionMaxPoints": 15, "dimensionWeight": 15, "slideRubricPoints": 7, "badgeLabel": "选题价值与问题界定 · 7/15 分"},
    {"slideIndex": 2, "stageId": "decision_tension", "stageLabel": "现实决策张力与前哨映射", "dimensionId": "topic_framing", "dimensionTitle": "选题价值与问题界定", "dimensionMaxPoints": 15, "dimensionWeight": 15, "slideRubricPoints": 8, "badgeLabel": "选题价值与问题界定 · 8/15 分"},
    {"slideIndex": 3, "stageId": "sampling_and_cleaning", "stageLabel": "抽样设计与四阶清洗漏斗", "dimensionId": "sampling_and_qc", "dimensionTitle": "方案设计与抽样质控", "dimensionMaxPoints": 20, "dimensionWeight": 20, "slideRubricPoints": 11, "badgeLabel": "方案设计与抽样质控 · 11/20 分"},
    {"slideIndex": 4, "stageId": "reliability_and_cmb", "stageLabel": "构念信效度与同源偏差核验", "dimensionId": "sampling_and_qc", "dimensionTitle": "方案设计与抽样质控", "dimensionMaxPoints": 20, "dimensionWeight": 20, "slideRubricPoints": 9, "badgeLabel": "方案设计与抽样质控 · 9/20 分"},
    {"slideIndex": 5, "stageId": "attribution_and_model_pk", "stageLabel": "核心归因机制与多模型对比", "dimensionId": "modeling_and_depth", "dimensionTitle": "统计建模与实证深度", "dimensionMaxPoints": 30, "dimensionWeight": 30, "slideRubricPoints": 12, "badgeLabel": "统计建模与实证深度 · 12/30 分"},
    {"slideIndex": 6, "stageId": "heterogeneity_segments", "stageLabel": "异质性分群画像与外生核验", "dimensionId": "modeling_and_depth", "dimensionTitle": "统计建模与实证深度", "dimensionMaxPoints": 30, "dimensionWeight": 30, "slideRubricPoints": 10, "badgeLabel": "统计建模与实证深度 · 10/30 分"},
    {"slideIndex": 7, "stageId": "ipa_kano_priority", "stageLabel": "重要度绩效与需求属性定级", "dimensionId": "modeling_and_depth", "dimensionTitle": "统计建模与实证深度", "dimensionMaxPoints": 30, "dimensionWeight": 30, "slideRubricPoints": 8, "badgeLabel": "统计建模与实证深度 · 8/30 分"},
    {"slideIndex": 8, "stageId": "four_element_action_matrix", "stageLabel": "四要素量化行动闭环矩阵", "dimensionId": "action_and_pilot", "dimensionTitle": "对策落地与试行闭环", "dimensionMaxPoints": 20, "dimensionWeight": 20, "slideRubricPoints": 11, "badgeLabel": "对策落地与试行闭环 · 11/20 分"},
    {"slideIndex": 9, "stageId": "pilot_and_stop_loss", "stageLabel": "平行对照试点与止损熔断红线", "dimensionId": "action_and_pilot", "dimensionTitle": "对策落地与试行闭环", "dimensionMaxPoints": 20, "dimensionWeight": 20, "slideRubricPoints": 9, "badgeLabel": "对策落地与试行闭环 · 9/20 分"},
    {"slideIndex": 10, "stageId": "inference_boundaries", "stageLabel": "研究推论边界与纵向追踪展望", "dimensionId": "formatting_and_compliance", "dimensionTitle": "学术排版与双卷合规", "dimensionMaxPoints": 15, "dimensionWeight": 15, "slideRubricPoints": 15, "badgeLabel": "学术排版与双卷合规 · 15/15 分"},
)


def resolve_roadshow_slide_rubric(slide_index_or_stage_id: int | str) -> dict[str, Any]:
    """Resolve the 10-slide competition rubric mapping by 1-based slide index (`1..10`) or `stageId`."""
    if isinstance(slide_index_or_stage_id, str):
        for item in ROADSHOW_SLIDE_RUBRIC_MAP:
            if item["stageId"] == slide_index_or_stage_id:
                return dict(item)
    if isinstance(slide_index_or_stage_id, int) and not isinstance(slide_index_or_stage_id, bool):
        clamped = min(len(ROADSHOW_SLIDE_RUBRIC_MAP), max(1, slide_index_or_stage_id))
        return dict(ROADSHOW_SLIDE_RUBRIC_MAP[clamped - 1])
    return dict(ROADSHOW_SLIDE_RUBRIC_MAP[0])


def _glue(left: str, right: str) -> str:
    return f"{left}{right}"


_SCHOOL_STOP_PREFIX_RE = re.compile(
    r"^(?:在|对|于|向|到|从|由|把|将|给|和|与|及|等|各|多所|许多|不少|很多|部分|各类|各级|"
    r"所在|属地|重点|公办|民办|地方|本科|职业|衔接|结合|联合|依托|面向|覆盖|进入|来自|位于|"
    r"针对|围绕|通过|开展|包括|涉及|比如|例如|如|已|的|了)+"
)
_SCHOOL_GENERIC_TAIL_RE = re.compile(
    r"(?:许多|多所|不少|很多|部分|各类|各级|所在|属地|重点|公办|民办|地方|本科|衔接|结合|联合|"
    r"依托|面向|覆盖|进入|独立|普通|高等|知名|各大|各所|各|某+|哪[所家个]?|本|该|其|全市|全省|全国|该市|本市)$"
)
_BLIND_SCHOOL_RE = re.compile(
    r"(?!某某大学|某某学院|某某职业技术学校|某某理工学院|某高校|某大学|某学院|某职业技术学校|双一流高校|重点高校|公办高校|民办高校|独立学院)"
    r"[\u4e00-\u9fa5]{2,12}(?:大学|学院|职业技术学校|理工学院)(?!生|子|城|园|堂|科|习|教|里|中|内)"
)
_BLIND_PERSON_RE = re.compile(
    r"(?:指导教师|指导老师|队长|组员|第一作者|作者姓名|参赛队员)\s*[:：]\s*(?!已脱敏|匿名|某某|队内成员)([\u4e00-\u9fa5]{2,4})"
)
_BLIND_ID_RE = re.compile(r"(?:学号|手机号|联系电话|QQ|微信号)\s*[:：]?\s*\d{6,}")
_BLIND_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@(?!example\.com|sample\.org)[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_AI_METHOD_NEG_RE = re.compile(
    rf"(?:严禁|禁止|不得|未将|不将|不存在|杜绝|拒绝|避免|不把|未用|不用|不能作为|绝非|而非|不可将)[^。！？\n]{{0,44}}"
    rf"(?:AI|人工智能|{_glue('大模', '型')}|大语言模型|DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|视觉洞察|模拟受访者|调查方法|调研方法)",
    re.IGNORECASE,
)
_AI_FABRICATION_RE = re.compile(
    rf"(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|生成式\s*AI)\s*(?:人工交互(?:对话)?|交互访谈|问答调研)"
    rf"|(?:通过|利用|借助|采用|使用)\s*(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|{_glue('大模', '型')}|生成式\s*AI)"
    r"\s*(?:进行|开展|实施)?\s*(?:AI\s*视觉洞察|视觉洞察|一手(?:数据|样本|问卷)(?:采集|收集|获取)|实地调研|田野调查|受访者模拟填答)"
    r"|\bAI\s*视觉洞察\b"
    rf"|(?:向|对|问询)\s*(?:DeepSeek|ChatGPT|Kimi|豆包|文心一言|通义千问|Claude|GPT-?4\w*|大语言模型|{_glue('大模', '型')})"
    r"\s*(?:提问|对话|访谈|问询)[^。；\n]{0,24}(?:获取(?:一手|调研|调查|样本)?数据|充当(?:一手)?(?:受访者|样本|调查方法)|替代(?:实地|田野|真人)(?:调研|调查|访谈))",
    re.IGNORECASE,
)

_APPENDIX_TITLE_RE = re.compile(r"(?:^|[\s：:、—\-])(?:附\s*录|附\s*件|补充材料|变量编码簿|Appendix\b)", re.IGNORECASE)
_APPENDIX_ID_RE = re.compile(r"^(?:appendix|app[_.\-]|s-app\b)", re.IGNORECASE)
_REF_TITLE_RE = re.compile(r"^(?:参\s*考\s*文\s*献|References?)$", re.IGNORECASE)
_INLINE_RAW_Q_RE = re.compile(r"(?:^|\n)\s*(?:Q\s*\d{1,2}|第\s*\d{1,2}\s*题)[\s.、：:]")
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_RAW_CLUSTER_RE = re.compile(r"(?:聚类类别_\d+|\bCluster_\d+\b|\bVAR\d{4,6}\b|\bVOSviewer\b|\bSPSSAU\b)", re.IGNORECASE)
_RAW_CLUSTER_NEG_RE = re.compile(r"(?:严禁|禁止|杜绝|避免|剔除|清除|不保留)[^。；\n]{0,24}(?:聚类类别_\d+|\bCluster_\d+\b|\bVAR\d{4,6}\b|\bVOSviewer\b|\bSPSSAU\b)", re.IGNORECASE)
_ROBOTIC_BRIDGE_RE = re.compile(r"(?:本章|本节|上文)(?:主要|重点)?(?:分析|探讨|介绍|阐述)了[^。\n]{2,40}(?:下一章|下节|下文)将(?:进一步|继续)?(?:分析|探讨|介绍|阐述)")
_CAUSAL_UNHEDGED_RE = re.compile(r"直接导致|必然导致|决定性引发|彻底消除(?:了)?(?:全部|所有)?内生性|严格证明(?:了)?因果")
_CAUSAL_NEG_RE = re.compile(r"(?:不|未|并非|而非|不能|不得|不可|无法|难以|切勿|严禁|杜绝)[^。；，,\n]{0,16}(?:直接导致|必然导致|决定性引发|彻底消除|证明(?:了)?因果)")


def _find_concrete_school(text: str) -> str | None:
    for match in _BLIND_SCHOOL_RE.finditer(text):
        cand = match.group(0)
        suffix_m = re.search(r"(职业技术学校|理工学院|大学|学院)$", cand)
        if not suffix_m:
            continue
        suffix = suffix_m.group(1)
        stem = cand[: suffix_m.start()]
        stem = re.sub(r"^.*?(?:大学生|研究生|本科生|许多大学|多所大学|高校)", "", stem)
        stem = _SCHOOL_STOP_PREFIX_RE.sub("", stem)
        if not stem or len(stem) < 2:
            continue
        if (
            stem.startswith("某")
            or "某某" in stem
            or re.match(r"^(?:双一流|重点|公办|民办|独立|职业|本科|地方|普通|高等)", stem)
        ):
            continue
        if suffix in ("大学", "学院") and re.search(r"[\u4e00-\u9fa5]市$", stem):
            continue
        if _SCHOOL_GENERIC_TAIL_RE.search(stem):
            continue
        return stem + suffix
    return None


def _extract_section_text(section: dict[str, Any]) -> str:
    parts: list[str] = []
    body = section.get("body")
    if isinstance(body, str) and body.strip():
        parts.append(body.strip())
    blocks = section.get("blocks")
    if isinstance(blocks, list):
        for blk in blocks:
            if not isinstance(blk, dict):
                continue
            for key in ("text", "body", "caption", "note", "title"):
                val = blk.get(key)
                if isinstance(val, str) and val.strip():
                    parts.append(val.strip())
    paragraphs = section.get("paragraphs")
    if isinstance(paragraphs, list):
        for para in paragraphs:
            if isinstance(para, str) and para.strip():
                parts.append(para.strip())
    return "\n".join(parts)


def _count_exhibit_blocks_and_captions(sections: list[dict[str, Any]], results: list[dict[str, Any]]) -> int:
    block_cnt = 0
    caption_cnt = 0
    for sec in sections:
        for blk in (sec.get("blocks") or []):
            if isinstance(blk, dict) and blk.get("type") in {"table", "figure", "chart", "result", "exhibit"}:
                block_cnt += 1
        txt = _extract_section_text(sec)
        caption_cnt += len(re.findall(r"(?:^|\n|\[\[)\s*(?:表|图)\s*\d+(?:[-—–.]\d+)?", txt))
    return max(block_cnt + len(results), caption_cnt)


def _is_appendix_section(sec: dict[str, Any]) -> bool:
    sid = str(sec.get("id") or "").strip()
    title = str(sec.get("title") or "").strip()
    return bool(_APPENDIX_ID_RE.search(sid) or _APPENDIX_TITLE_RE.search(title))


def _estimate_main_pages(payload: dict[str, Any], main_sections: list[dict[str, Any]]) -> int:
    for explicit_key in ("estimatedMainPages", "mainVolumePages", "estimatedPages"):
        val = payload.get(explicit_key)
        if isinstance(val, int) and not isinstance(val, bool) and val > 0:
            return val
    ledger = payload.get("pageLedger")
    if isinstance(ledger, dict):
        for l_key in ("mainEstimatedPages", "mainVolumePages", "mainPages"):
            val = ledger.get(l_key)
            if isinstance(val, int) and not isinstance(val, bool) and val > 0:
                return val
    if not main_sections:
        return 0
    chars = sum(len(re.sub(r"\s+", "", _extract_section_text(s))) for s in main_sections)
    exhibits = sum(
        sum(1 for b in (s.get("blocks") or []) if isinstance(b, dict) and b.get("type") in {"table", "figure", "chart"})
        for s in main_sections
    )
    return 3 + max(1, math.ceil(chars / 850)) + math.ceil(exhibits * 0.35)


def _detect_ai_fabrication(corpus: str) -> bool:
    for sentence in re.split(r"[。！？\n]+", corpus):
        s = sentence.strip()
        if not s:
            continue
        if _AI_METHOD_NEG_RE.search(s):
            continue
        if _AI_FABRICATION_RE.search(s):
            return True
    return False


def _detect_blind_leaks_in_report(title: str, subtitle: str, non_ref_sections: list[dict[str, Any]], payload: dict[str, Any]) -> list[str]:
    leaks: list[str] = []
    probes = [
        title,
        subtitle,
        str(payload.get("author") or ""),
        str(payload.get("teamName") or ""),
        str(payload.get("school") or ""),
    ]
    for sec in non_ref_sections:
        probes.append(str(sec.get("title") or ""))
        probes.append(_extract_section_text(sec))
    for txt in probes:
        if not txt:
            continue
        school = _find_concrete_school(txt)
        if school and f"school:{school}" not in leaks:
            leaks.append(f"school:{school}")
        pm = _BLIND_PERSON_RE.search(txt)
        if pm and f"person:{pm.group(1)}" not in leaks:
            leaks.append(f"person:{pm.group(1)}")
        if _BLIND_ID_RE.search(txt) and "contact_id" not in leaks:
            leaks.append("contact_id")
        if _BLIND_EMAIL_RE.search(txt) and "email" not in leaks:
            leaks.append("email")
    return leaks


def _resolve_award_tier(score: int, *, veto_triggered: bool) -> dict[str, Any]:
    if veto_triggered:
        return dict(JURY_AWARD_TIERS[-1])
    for tier in JURY_AWARD_TIERS:
        if tier["minScore"] <= score <= tier["maxScore"]:
            return dict(tier)
    return dict(JURY_AWARD_TIERS[-1])


def score_national_jury_rubric(
    report_payload: dict[str, Any] | None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Deterministically score a survey report against the 17th-Edition 100-Point 5-Dimension Jury Rubric."""
    payload = report_payload if isinstance(report_payload, dict) else {}
    raw_sections = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
    sections = [s for s in (raw_sections or []) if isinstance(s, dict)]

    quality = payload.get("quality") if isinstance(payload.get("quality"), dict) else {}
    raw_results = quality.get("results") if isinstance(quality.get("results"), list) else payload.get("results")
    results = [r for r in (raw_results or []) if isinstance(r, dict)]
    raw_refs = payload.get("references") if isinstance(payload.get("references"), list) else []

    if questionnaire_payload is None and isinstance(payload.get("questionnaire"), (dict, list)):
        questionnaire_payload = payload.get("questionnaire")
    q_questions: list[dict[str, Any]] = []
    if isinstance(questionnaire_payload, dict) and isinstance(questionnaire_payload.get("questions"), list):
        q_questions = [q for q in questionnaire_payload["questions"] if isinstance(q, dict)]
    elif isinstance(questionnaire_payload, list):
        q_questions = [q for q in questionnaire_payload if isinstance(q, dict)]

    title = str(payload.get("title") or "").strip()
    subtitle = str(payload.get("subtitle") or "").strip()

    main_sections = [s for s in sections if not _is_appendix_section(s)]
    appendix_sections = [s for s in sections if _is_appendix_section(s)]
    non_ref_sections = [s for s in sections if not _REF_TITLE_RE.match(str(s.get("title") or "").strip())]

    main_corpus = "\n".join(f"{s.get('title', '')}\n{_extract_section_text(s)}" for s in main_sections)
    full_corpus = "\n".join(f"{s.get('title', '')}\n{_extract_section_text(s)}" for s in sections)
    non_ref_corpus = "\n".join(f"{s.get('title', '')}\n{_extract_section_text(s)}" for s in non_ref_sections)

    abstract_sec = next(
        (s for s in main_sections if re.search(r"摘\s*要", str(s.get("title") or ""))),
        None,
    )
    abstract_text = _extract_section_text(abstract_sec) if abstract_sec else ""
    abstract_chars = len(re.sub(r"\s+", "", re.sub(r"\*\*", "", abstract_text)))

    estimated_main_pages = _estimate_main_pages(payload, main_sections)
    has_sim_snapshot = any(r.get("classification") == "simulated" for r in results)
    has_sim_prose = bool(re.search(r"模拟数据|合成数据|教学模拟|模拟演练", full_corpus))
    has_simulated = has_sim_snapshot or has_sim_prose
    impossible_metric = bool(
        re.search(
            r"(?:(?:Cronbach['’]?s?\s*(?:α|\\alpha|alpha)|信度系数)\s*[=＝]\s*(?:1(?:\.0+)?|0\.99[6-9])\b|\bR\s*(?:\^2|²)\s*[=＝]\s*1\.0+\b)",
            non_ref_corpus,
            re.IGNORECASE,
        )
    )
    undisclosed_fabrication = (
        bool(payload.get("undisclosedSyntheticFabrication", False))
        or impossible_metric
        or (has_sim_snapshot and not has_sim_prose and payload.get("simulatedDisclosed") is not True)
        or (has_simulated and payload.get("officialSubmissionClaimed") is True and payload.get("simulatedDisclosed") is False)
    )

    # ------------------------------------------------------------------
    # One-Vote Veto Evaluation (3 official hard redlines)
    # ------------------------------------------------------------------
    blind_leaks = _detect_blind_leaks_in_report(title, subtitle, non_ref_sections, payload)
    vetoes: list[dict[str, Any]] = []
    if blind_leaks:
        spec = JURY_VETO_CATALOG["blind_review_leak"]
        vetoes.append({**spec, "evidenceCount": len(blind_leaks)})
    if estimated_main_pages > JURY_MAIN_VOLUME_MAX_PAGES:
        spec = JURY_VETO_CATALOG["main_volume_page_overflow"]
        vetoes.append({**spec, "estimatedMainPages": estimated_main_pages})
    if _detect_ai_fabrication(non_ref_corpus) or undisclosed_fabrication:
        spec = JURY_VETO_CATALOG["severe_method_fabrication"]
        vetoes.append({**spec})

    veto_codes = [v["code"] for v in vetoes]
    veto_triggered = len(vetoes) > 0

    # ------------------------------------------------------------------
    # Dimension 1: 选题价值与问题界定 (15 pts = 3 + 4 + 4 + 4)
    # ------------------------------------------------------------------
    d1_items: list[dict[str, Any]] = []

    has_dual_hook = bool(re.search(r"——|：", title)) and bool(re.search(r"(?:研究|调查|分析)$", title))
    title_pts = 3 if has_dual_hook else (2 if len(title) >= 12 and re.search(r"(?:研究|调查|分析)", title) else (1 if title else 0))
    d1_items.append(
        {
            "id": "dual_segment_title",
            "label": "双段式钩子与学术研究后缀标题",
            "earned": title_pts,
            "max": 3,
            "targetSectionHint": "报告主标题与副标题",
            "prescription": "将标题升级为“凝练现实钩子——基于某群体/场域构念机制的实证调查研究”双段式规范标题。",
        }
    )

    in_dead_zone = 1051 <= abstract_chars <= 1450
    has_kw = bool(re.search(r"关键词\s*[：:]", abstract_text))
    if 650 <= abstract_chars <= 1050 and has_kw:
        abs_pts = 4
    elif abstract_chars >= 400 and not in_dead_zone and has_kw:
        abs_pts = 3
    elif abstract_chars >= 250:
        abs_pts = 2
    elif abstract_chars > 0:
        abs_pts = 1
    else:
        abs_pts = 0
    d1_items.append(
        {
            "id": "gold_abstract_and_keywords",
            "label": "单页黄金摘要结构与分号关键词",
            "earned": abs_pts,
            "max": 4,
            "targetSectionHint": "摘要",
            "prescription": "将摘要控制在 900–1,020 字单页黄金带（避开 1,051–1,450 字悬空死区），补齐抽样与核心效应参数及 4–6 个分号关键词。",
        }
    )

    has_macro_micro = bool(re.search(r"背景|政策|痛点|供需|错配|困境|现状|规模", full_corpus))
    has_lit = bool(raw_refs) or bool(re.search(r"文献|既有研究|学者|理论|\[\d+\]|\[\[引", full_corpus))
    tension_pts = (2 if has_macro_micro else 0) + (2 if has_lit else 0)
    d1_items.append(
        {
            "id": "decision_tension_and_literature",
            "label": "宏观行业背景、微观决策痛点与文献述评",
            "earned": tension_pts,
            "max": 4,
            "targetSectionHint": "一、绪论 / 文献综述",
            "prescription": "补充权威统计年鉴或行业数据界定现实决策张力，并梳理国内外核心文献缺口以锚定一手调查增量价值。",
        }
    )

    has_outpost = bool(re.search(r"深访|访谈|扎根|开放编码|主轴编码|前哨|预调研|文本挖掘|词频|共现", full_corpus))
    has_mapping = bool(re.search(r"构念|维度|题项|量表|映射|操作化", full_corpus)) or len(q_questions) >= 5
    outpost_pts = 4 if (has_outpost and has_mapping) else (2 if (has_outpost or has_mapping) else 0)
    d1_items.append(
        {
            "id": "outpost_to_construct_mapping",
            "label": "前哨探索发现向正式问卷构念显式映射",
            "earned": outpost_pts,
            "max": 4,
            "targetSectionHint": "二、前哨探索与问卷构念设计",
            "prescription": "建立前哨半结构化深访或文本编码向正式问卷潜变量构念与测量题项的一一映射表，杜绝词云凑页孤岛。",
        }
    )

    # ------------------------------------------------------------------
    # Dimension 2: 方案设计与抽样质控 (20 pts = 5 + 5 + 5 + 5)
    # ------------------------------------------------------------------
    d2_items: list[dict[str, Any]] = []

    has_frame = bool(re.search(r"抽样框|分层|多阶段|不等概率|PPS|整群|配额", full_corpus))
    has_deff_or_n = bool(re.search(r"Deff|设计效应|样本量(?:测算|计算|公式)|有效样本|n\s*=\s*\d{2,5}", full_corpus, re.IGNORECASE))
    samp_pts = (3 if has_frame else 0) + (2 if has_deff_or_n else 0)
    d2_items.append(
        {
            "id": "multistage_sampling_and_deff",
            "label": "级联抽样框、多阶段抽样方案与设计效应校准",
            "earned": samp_pts,
            "max": 5,
            "targetSectionHint": "三、抽样设计与样本量测算",
            "prescription": "明确界定目标总体抽样框与多阶段分层抽样步骤，补充设计效应 Deff 校准公式与最低有效样本量推导。",
        }
    )

    has_skip = bool(re.search(r"甄别|跳答|跳转|路由|-99|条件分母|筛选", full_corpus)) or any(q.get("condition") for q in q_questions)
    has_construct_design = bool(re.search(r"李克特|Likert|五级|七级|量表|正反配对|KANO|编码簿", full_corpus, re.IGNORECASE)) or len(q_questions) >= 8
    inst_pts = (2 if has_skip else 0) + (3 if has_construct_design else 0)
    d2_items.append(
        {
            "id": "instrument_and_skip_routing",
            "label": "甄别跳答路由、量表结构与编码簿规范",
            "earned": inst_pts,
            "max": 5,
            "targetSectionHint": "三、问卷设计与变量操作化",
            "prescription": "补齐前置甄别题与跳答路径条件分母（-99 结构性缺失），确保每潜变量不少于 3 道测量题并编制独立附录变量编码簿。",
        }
    )

    has_clean = bool(re.search(r"清洗|剔除|注意力|测谎|时长|直线作答|SD\s*=\s*0|预调查|CITC", full_corpus, re.IGNORECASE))
    has_runs = bool(re.search(r"游程检验|Runs\s*Test|随机性检验", full_corpus, re.IGNORECASE))
    has_bad_impute = bool(re.search(r"(?:邻近点均值|算术均值)(?:填补|插补)[^。；\n]{0,12}(?:李克特|量表)", full_corpus)) and not bool(
        re.search(r"(?:严禁|禁止|不采用|避免)[^。；\n]{0,16}均值(?:填补|插补)", full_corpus)
    )
    clean_pts = max(0, (3 if has_clean else 0) + (2 if has_runs else 0) - (3 if has_bad_impute else 0))
    d2_items.append(
        {
            "id": "four_stage_cleaning_and_runs",
            "label": "预调查纯化、四阶清洗漏斗与游程随机性检验",
            "earned": clean_pts,
            "max": 5,
            "targetSectionHint": "四、数据核验与质量控制",
            "prescription": "披露预调查题项纯化（CR 与 CITC）、四阶答卷清洗剔除漏斗（含同行同分 SD = 0 筛查）及游程随机性检验结果，严禁定序量表均值插补。",
        }
    )

    has_rate = bool(re.search(r"回收率|有效率|留存率", full_corpus)) or any(
        isinstance(r.get("total"), int) and isinstance(r.get("n"), int) and r["total"] > r["n"] > 0 for r in results
    )
    has_rep = bool(re.search(r"代表性|统计年鉴|拟合优度|事后分层|加权|Kish|Deff_w|人口结构|分布特征", full_corpus, re.IGNORECASE))
    rep_pts = (2 if has_rate else 0) + (3 if has_rep else 0)
    d2_items.append(
        {
            "id": "representativeness_and_weighting",
            "label": "有效回收率披露与样本结构代表性校准",
            "earned": rep_pts,
            "max": 5,
            "targetSectionHint": "四、样本人口特征与代表性检验",
            "prescription": "完整报告发放与有效回收率，对照统计年鉴基准核验样本人口结构代表性（偏离超 15% 时补充事后分层加权与 Kish 有效样本量）。",
        }
    )

    # ------------------------------------------------------------------
    # Dimension 3: 统计建模与实证深度 (30 pts = 6 + 8 + 6 + 5 + 5)
    # ------------------------------------------------------------------
    d3_items: list[dict[str, Any]] = []

    has_alpha = bool(re.search(r"Cronbach|信度|α\s*[=≈>≥]", full_corpus, re.IGNORECASE))
    has_kmo_cfa = bool(re.search(r"KMO|Bartlett|因子载荷|探索性因子|验证性因子|AVE|组合信度", full_corpus, re.IGNORECASE))
    has_cmb = bool(re.search(r"Harman|共同方法偏差|同源偏差|首主成分|首因子", full_corpus, re.IGNORECASE))
    rel_pts = (2 if has_alpha else 0) + (2 if has_kmo_cfa else 0) + (2 if has_cmb else 0)
    d3_items.append(
        {
            "id": "reliability_validity_and_cmb",
            "label": "信度 Cronbach's α、构念效度与共同方法偏差核验",
            "earned": rel_pts,
            "max": 6,
            "targetSectionHint": "四、量表信效度与同源偏差检验",
            "prescription": "补齐各潜变量 Cronbach's α、KMO 与因子载荷（或 CFA 聚合区分效度）及 Harman 单因子共同方法偏差核验。",
        }
    )

    has_reg = bool(re.search(r"回归|OLS|Logistic|Logit|有序回归|结构方程|路径系数|\bOR\b|HC3|VIF", full_corpus, re.IGNORECASE))
    has_inference_detail = bool(re.search(r"置信区间|95%\s*CI|标准误|\bSE\b|Wald|R²|R\^2|AUC", full_corpus, re.IGNORECASE))
    reg_pts = (5 if has_reg else 0) + (3 if has_inference_detail else 0)
    d3_items.append(
        {
            "id": "progressive_core_attribution",
            "label": "递进参数归因模型、稳健标准误与置信区间",
            "earned": reg_pts,
            "max": 8,
            "targetSectionHint": "五、核心驱动机制与回归建模",
            "prescription": "构建含控制变量的解释性回归或结构路径模型，完整报告系数、稳健标准误、95% 置信区间、共线性 VIF（或有序回归平行线检验）与拟合优度。",
        }
    )

    has_adv_mech = bool(
        re.search(
            r"KANO|Better|Worse|Bootstrap|中介|调节|简单斜率|森林图|p_interaction|双重差分|\bDID\b|fsQCA|组态|倾向得分|\bPSM\b|联合分析|WTP|随机森林|梯度提升|SHAP",
            full_corpus,
            re.IGNORECASE,
        )
    )
    has_multi_method = len(results) >= 4 or len(re.findall(r"(?:回归|聚类|因子|KANO|中介|调节|列联|方差分析)", full_corpus)) >= 4
    mech_pts = (4 if has_adv_mech else 0) + (2 if has_multi_method else 0)
    d3_items.append(
        {
            "id": "mechanism_or_multimodel_depth",
            "label": "进阶机制检验与多模型交叉印证深度",
            "earned": mech_pts,
            "max": 6,
            "targetSectionHint": "五至六章、机制分析与需求定级",
            "prescription": "在基础回归之上引入 Bootstrap 中介、均值中心化调节简单斜率、亚组森林图、KANO 需求定级、fsQCA 组态或参数基线与树模型交叉验证对比。",
        }
    )

    has_seg = bool(re.search(r"聚类|分群|潜在剖面|LPA|轮廓系数|Entropy|客群画像|人群细分", full_corpus, re.IGNORECASE))
    has_exog = bool(re.search(r"外生|交叉核验|组间差异|列联|方差分析|Kruskal|Mann-Whitney|特征画像", full_corpus, re.IGNORECASE))
    cleaned_cluster_probe = _RAW_CLUSTER_NEG_RE.sub("", non_ref_corpus)
    has_raw_cluster = bool(_RAW_CLUSTER_RE.search(cleaned_cluster_probe))
    seg_pts = max(0, (3 if has_seg else 0) + (2 if has_exog else 0) - (2 if has_raw_cluster else 0))
    d3_items.append(
        {
            "id": "segmentation_exogenous_validation",
            "label": "异质性人群细分、轮廓/熵值依据与外生指标核验",
            "earned": seg_pts,
            "max": 5,
            "targetSectionHint": "六、异质性人群聚类画像",
            "prescription": "补充基于轮廓系数或 BIC/Entropy 的人群分群分析，引入未参与聚类的外生行为指标做独立组间差异检验，并使用纯中文学术群组命名。",
        }
    )

    has_zero_p = bool(_ZERO_P_RE.search(non_ref_corpus))
    cleaned_causal_probe = _CAUSAL_NEG_RE.sub("", non_ref_corpus)
    has_causal_overreach = bool(_CAUSAL_UNHEDGED_RE.search(cleaned_causal_probe))
    exhibit_cnt = _count_exhibit_blocks_and_captions(sections, results)
    restraint_pts = (
        (2 if not has_zero_p else 0)
        + (2 if not has_causal_overreach else 0)
        + (1 if exhibit_cnt >= 3 else 0)
    )
    d3_items.append(
        {
            "id": "causal_restraint_and_exact_p",
            "label": "横截面非强因果克制与精确显著性规范",
            "earned": restraint_pts,
            "max": 5,
            "targetSectionHint": "实证分析全章",
            "prescription": "保留原表中 p 值的显示精度，需给出显著性界限时核对未舍入结果，并将横截面观测中的“直接导致/彻底消除内生性”改写为审慎条件统计关联表述。",
        }
    )

    # ------------------------------------------------------------------
    # Dimension 4: 对策落地与试行闭环 (20 pts = 6 + 5 + 5 + 4)
    # ------------------------------------------------------------------
    d4_items: list[dict[str, Any]] = []

    action_sections = [
        s
        for s in main_sections
        if re.search(r"对策|建议|行动|施策|落地|优化|试行|治理|结论|结语", str(s.get("title") or ""))
    ]
    action_corpus = "\n".join(_extract_section_text(s) for s in action_sections) or main_corpus

    has_breakpoint_link = bool(re.search(r"表\s*\d|图\s*\d|OR|β|系数|显著|象限|必备|痛点|断点|弹性", action_corpus, re.IGNORECASE))
    has_segment_target = bool(re.search(r"群|分层|分群|差异化|针对|高潜|敏感|观望|长者|细分", action_corpus))
    align_pts = (3 if has_breakpoint_link else 0) + (3 if has_segment_target else 0)
    d4_items.append(
        {
            "id": "empirical_breakpoint_alignment",
            "label": "显著实证断点追溯与分群差异化靶向施策",
            "earned": align_pts,
            "max": 6,
            "targetSectionHint": "七、分群精准对策建议",
            "prescription": "确保每条对策显式回溯前文显著统计断点与图表编号，并按聚类细分人群制定差异化干预策略，剔除非显著变量的无效投入。",
        }
    )

    has_owner = bool(re.search(r"部门|科室|专班|委员会|街道|社区|中心|运营|平台|事业部|协会|机构|责任", action_corpus))
    has_concrete = len(re.sub(r"\s+", "", action_corpus)) >= 220
    owner_pts = (3 if has_owner else 0) + (2 if has_concrete else 0)
    d4_items.append(
        {
            "id": "named_owner_and_concrete_measures",
            "label": "具名执行责任主体与实体化工程制度方案",
            "earned": owner_pts,
            "max": 5,
            "targetSectionHint": "七、四要素行动落地矩阵",
            "prescription": "为每项建议明确具体执行业务科室或运营专班，替换空泛口号，给出可操作的流程改造、渠道触达或服务包配置细则。",
        }
    )

    has_kpi = bool(re.search(r"指标|KPI|考核|转化率|复购率|留存|满意度|投诉率|周|月|季度|阶段", action_corpus, re.IGNORECASE))
    has_cost = bool(re.search(r"成本|预算|投入|补贴|经费|ROI|边际|收益|资源|元|%", action_corpus, re.IGNORECASE))
    kpi_pts = (3 if has_kpi else 0) + (2 if has_cost else 0)
    d4_items.append(
        {
            "id": "quantified_kpi_and_roi_budget",
            "label": "分阶段量化考核指标与成本预算约束",
            "earned": kpi_pts,
            "max": 5,
            "targetSectionHint": "七、分期考核与预算测算",
            "prescription": "补充分阶段可核验量化考核指标（如月度复购率、履约准点率阈值）及单位改造成本与预算效益边界。",
        }
    )

    has_pilot = bool(re.search(r"试点|试行|平行对照|对照组|干预组|小范围|小样本|30\s*天|四周|六周|八周", full_corpus))
    has_stoploss = bool(re.search(r"止损|熔断|回调|红线|预警|阈值|退出|复盘|局限|纵向追踪", full_corpus))
    pilot_pts = (2 if has_pilot else 0) + (2 if has_stoploss else 0)
    d4_items.append(
        {
            "id": "parallel_pilot_and_stop_loss",
            "label": "小范围平行对照试行与量化止损熔断红线",
            "earned": pilot_pts,
            "max": 4,
            "targetSectionHint": "八、试行评估与止损风控机制",
            "prescription": "增设四至八周小范围平行对照试点方案，并预设最低核验转化率与客诉率止损熔断回调红线。",
        }
    )

    # ------------------------------------------------------------------
    # Dimension 5: 学术排版与双卷合规 (15 pts = 4 + 4 + 4 + 3)
    # ------------------------------------------------------------------
    d5_items: list[dict[str, Any]] = []

    raw_q_in_main = any(len(_INLINE_RAW_Q_RE.findall(_extract_section_text(s))) >= 5 for s in main_sections)
    if 0 < estimated_main_pages <= JURY_MAIN_VOLUME_MAX_PAGES and not raw_q_in_main:
        vol_pts = 4
    elif 0 < estimated_main_pages <= JURY_MAIN_VOLUME_MAX_PAGES:
        vol_pts = 2
    else:
        vol_pts = 0
    d5_items.append(
        {
            "id": "dual_volume_65_page_budget",
            "label": "正本 65 页上限与独立附录分卷合规",
            "earned": vol_pts,
            "max": 4,
            "targetSectionHint": "正本与独立附录双卷结构",
            "prescription": "确保正本卷控制在 65 页以内，将完整问卷题本、变量编码簿与清洗台账全部移入独立附录与可复现材料卷。",
        }
    )

    has_refs_clean = len(raw_refs) >= 3 or bool(re.search(r"参考文献|\[\d+\]|\[\[引", full_corpus))
    ex_cite_pts = (2 if exhibit_cnt >= 4 else (1 if exhibit_cnt >= 1 else 0)) + (2 if has_refs_clean else 0)
    d5_items.append(
        {
            "id": "numbered_exhibits_and_citations",
            "label": "规范编号三线表统计图与参考文献完备度",
            "earned": ex_cite_pts,
            "max": 4,
            "targetSectionHint": "图表题注与参考文献",
            "prescription": "核对全文表上题注与图下题注连续编号，并按国家标准体例补齐已核验学术参考文献与政策年鉴来源。",
        }
    )

    has_brackets = bool(_FORBIDDEN_BRACKETS_RE.search(non_ref_corpus))
    robotic_cnt = len(_ROBOTIC_BRIDGE_RE.findall(non_ref_corpus))
    prose_pts = max(0, 4 - (2 if has_brackets else 0) - (2 if robotic_cnt >= 2 else 0))
    if not sections:
        prose_pts = 0
    d5_items.append(
        {
            "id": "academic_prose_and_punctuation",
            "label": "纯正学术标点与统计悬念章节过渡",
            "earned": prose_pts,
            "max": 4,
            "targetSectionHint": "全篇行文与章节衔接",
            "prescription": "清理方头括号与直角引号等非学术标点，并以统计局限悬念过渡桥替换“本章分析了…下一章将分析…”机械报幕句。",
        }
    )

    blind_pts = 3 if not blind_leaks and sections else 0
    d5_items.append(
        {
            "id": "blind_anonymity_and_ai_transparency",
            "label": "双盲匿名零泄露与数据来源诚实透明披露",
            "earned": blind_pts,
            "max": 3,
            "targetSectionHint": "全套参赛文档属性与独立附录",
            "prescription": "全面复核双盲匿名脱敏要求，并在独立附录附上研究辅助工具透明使用台账与一手数据人工核验责任声明。",
        }
    )

    all_dim_criteria = (
        ("topic_framing", d1_items),
        ("sampling_and_qc", d2_items),
        ("modeling_and_depth", d3_items),
        ("action_and_pilot", d4_items),
        ("formatting_and_compliance", d5_items),
    )

    dimensions_out: list[dict[str, Any]] = []
    candidate_prescriptions: list[tuple[tuple[int, float, float, int, int], dict[str, Any]]] = []

    for v_idx, veto in enumerate(vetoes):
        candidate_prescriptions.append(
            (
                (-1, -30.0, -15.0, 0, v_idx),
                {
                    "id": f"veto_{veto['code']}",
                    "dimensionId": "formatting_and_compliance",
                    "dimensionTitle": "一票否决红线修复",
                    "advisorId": "delivery",
                    "potentialGain": 15,
                    "effortCost": 0.5,
                    "leverageRate": 30.0,
                    "isVetoFix": True,
                    "priority": "veto",
                    "targetSectionHint": "全案双盲与双卷红线",
                    "title": veto["title"],
                    "gapDetail": veto["description"],
                    "action": veto["prescription"],
                },
            )
        )

    raw_total = 0
    for dim_idx, (dim_id, crit_list) in enumerate(all_dim_criteria):
        dim_meta = JURY_RUBRIC_DIMENSIONS[dim_idx]
        dim_score = sum(int(c["earned"]) for c in crit_list)
        dim_max = int(dim_meta["weight"])
        raw_total += dim_score
        dimensions_out.append(
            {
                "id": dim_id,
                "index": dim_meta["index"],
                "title": dim_meta["title"],
                "shortLabel": dim_meta["shortLabel"],
                "weight": dim_max,
                "maxPoints": dim_max,
                "maxScore": dim_max,
                "score": dim_score,
                "fulfillmentPct": round((dim_score / dim_max) * 100.0, 1),
                "advisorId": dim_meta["advisorId"],
                "advisorRole": dim_meta["advisorRole"],
                "summary": dim_meta["summary"],
                "criteria": [
                    {
                        "id": c["id"],
                        "label": c["label"],
                        "earned": c["earned"],
                        "max": c["max"],
                        "lost": c["max"] - c["earned"],
                    }
                    for c in crit_list
                ],
            }
        )
        for c_idx, c in enumerate(crit_list):
            lost = int(c["max"]) - int(c["earned"])
            if lost > 0:
                effort = 1.0
                leverage = round(lost / effort, 2)
                candidate_prescriptions.append(
                    (
                        (0, -leverage, -float(lost), dim_idx, c_idx),
                        {
                            "id": c["id"],
                            "dimensionId": dim_id,
                            "dimensionTitle": dim_meta["title"],
                            "advisorId": dim_meta["advisorId"],
                            "potentialGain": lost,
                            "effortCost": effort,
                            "leverageRate": leverage,
                            "isVetoFix": False,
                            "priority": "high" if lost >= 3 else "medium",
                            "targetSectionHint": c["targetSectionHint"],
                            "title": f"补强{c['label']}（可提分 +{lost} 分）",
                            "gapDetail": f"该子项当前得分 {c['earned']}/{c['max']} 分，尚有 {lost} 分提升空间。",
                            "action": c["prescription"],
                        },
                    )
                )

    candidate_prescriptions.sort(key=lambda pair: pair[0])
    top_prescriptions: list[dict[str, Any]] = []
    for rank_idx, (_, item) in enumerate(candidate_prescriptions[:5], 1):
        top_prescriptions.append({"rank": rank_idx, **item})

    effective_score = min(raw_total, 59) if veto_triggered else raw_total
    tier_info = _resolve_award_tier(effective_score, veto_triggered=veto_triggered)
    gap_to_first_contender = max(0, JURY_FIRST_PRIZE_CONTENDER_MIN_SCORE - effective_score)
    first_prize_ready = (not veto_triggered) and effective_score >= JURY_FIRST_PRIZE_CONTENDER_MIN_SCORE

    headline = (
        f"第十七届五维评审仿真：原始实力 {raw_total} 分，因触发 {len(vetoes)} 项一票否决硬伤降档为“{tier_info['tierLabel']}”（{effective_score}/100 分），请优先执行第 1 条清零处方。"
        if veto_triggered
        else f"第十七届五维评审仿真：{effective_score}/100 分（达“{tier_info['tierLabel']}” >= {JURY_FIRST_PRIZE_CONTENDER_MIN_SCORE} 分基准），五维证据链与双卷合规齐备。"
        if first_prize_ready
        else f"第十七届五维评审仿真：{effective_score}/100 分（拟评“{tier_info['tierLabel']}”，距国一冲冠基准 {JURY_FIRST_PRIZE_CONTENDER_MIN_SCORE} 分尚差 {gap_to_first_contender} 分），优先落实前 {len(top_prescriptions)} 项高杠杆处方。"
    )

    score_digest = hashlib.sha256(
        json.dumps(
            {
                "raw": raw_total,
                "effective": effective_score,
                "vetoes": veto_codes,
                "dims": [(d["id"], d["score"]) for d in dimensions_out],
            },
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8")
    ).hexdigest()

    slide_map = [dict(m) for m in ROADSHOW_SLIDE_RUBRIC_MAP]

    return {
        "schema": NATIONAL_JURY_RUBRIC_SCHEMA,
        "edition": JURY_RUBRIC_EDITION,
        "maxTotalScore": JURY_RUBRIC_TOTAL_POINTS,
        "firstPrizeBenchmark": JURY_FIRST_PRIZE_BENCHMARK,
        "totalScore": effective_score,
        "rawTotalScore": raw_total,
        "vetoTriggered": veto_triggered,
        "vetoCodes": veto_codes,
        "vetoFlags": vetoes,
        "vetoes": vetoes,
        "tierId": tier_info["id"],
        "tierCode": tier_info["tierCode"],
        "tierLabel": tier_info["tierLabel"],
        "tierSummary": tier_info["summary"],
        "firstPrizeReady": first_prize_ready,
        "isFirstPrizeContender": first_prize_ready,
        "gapToFirstPrize": gap_to_first_contender,
        "gapToFirstPrizeContender": gap_to_first_contender,
        "estimatedMainPages": estimated_main_pages,
        "appendixSectionCount": len(appendix_sections),
        "hasSimulatedData": has_simulated,
        "dimensions": dimensions_out,
        "topPrescriptions": top_prescriptions,
        "prescriptions": top_prescriptions,
        "slideRubricMap": slide_map,
        "roadshowSlideRubricMap": slide_map,
        "headline": headline,
        "rubricSha256": score_digest,
    }
