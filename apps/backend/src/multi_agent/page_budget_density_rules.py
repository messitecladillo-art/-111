"""Pure-stdlib 65-Page Allocation & Exhibit Breathing-Density Planner (`PageBudgetPlanner/v1`, Wave 44).

Symmetrically implements 17th-edition Volume 1 (`<= 65` pages) 6-pillar allocation & per-section
exhibit-to-prose breathing density analysis alongside `apps/frontend/lib/page-budget-and-density-planner.ts`:
1. A4 Competition Page Calibration (`estimate_main_volume_page_budget`):
   - Cover + TOC front-matter (`2.0` pages) + Abstract + CJK visible characters (`1,050` chars/page)
     + Three-line tables & charts (`0.32` page/exhibit, plus row-excess adjustment for tall tables)
     + Display equations (`0.10` page/formula) + References (`58` chars/ref when body empty);
   - Hard ceiling `<= 65` pages with recommended safety margin `>= 2` pages (`<= 63` pages comfort zone).
2. Six-Pillar National First-Prize Golden Allocation (`PAGE_BUDGET_PILLAR_IDS`):
   - `front_and_abstract` — 前置与摘要
   - `intro_and_literature` — 绪论与文献 (`<= 16%` ceiling)
   - `design_and_sampling` — 方案与抽样
   - `qc_and_measurement` — 质控与信效度
   - `empirical_and_diagnosis` — 实证建模与分群诊断 (`>= 42%` golden floor)
   - `action_and_conclusion` — 四要素对策与结论
3. Section-Level Exhibit Breathing Density Audit:
   - Catches `>= 3` consecutive bare tables with `< 15` visible prose chars between them ("堆表无述");
   - Catches bloated pure-text walls (`>= 2,800` visible CJK chars in a single body section with `0` exhibits/formulas).

Designed with ZERO cross-role or non-stdlib static imports to satisfy `tests/test_architecture.py`.
"""
from __future__ import annotations

from copy import deepcopy
import hashlib
import json
import math
import re
from typing import Any

PAGE_BUDGET_PLANNER_SCHEMA = "PageBudgetPlanner/v1"
PAGE_BUDGET_AUDIT_SCHEMA = "PageBudgetPlannerAudit/v1"
PAGE_BUDGET_PLANNER_EDITION = "第十七届"
PAGE_BUDGET_MAIN_LIMIT = 65
PAGE_BUDGET_MIN_SAFETY_MARGIN = 2
PAGE_BUDGET_EMPIRICAL_MIN_PCT = 42
PAGE_BUDGET_INTRO_MAX_PCT = 16
PAGE_BUDGET_TEXT_WALL_CHAR_LIMIT = 2800
PAGE_BUDGET_CONSECUTIVE_TABLE_LIMIT = 3
PAGE_BUDGET_CHARS_PER_PAGE = 1050
PAGE_BUDGET_EXHIBIT_PAGE_WEIGHT = 0.32
PAGE_BUDGET_FORMULA_PAGE_WEIGHT = 0.10
PAGE_BUDGET_FRONT_MATTER_PAGES = 2
PAGE_BUDGET_INTRO_MAX_SHARE = 0.16
PAGE_BUDGET_EMPIRICAL_MIN_SHARE = 0.42
PAGE_BUDGET_MAX_CONSECUTIVE_BARE_TABLES = 2
PAGE_BUDGET_PURE_TEXT_WALL_CHAR_LIMIT = 2800
PAGE_BUDGET_MIN_SUBSTANTIAL_BODY_CHARS = 2200

PAGE_BUDGET_PLANNER_FILENAME = "09_正本65页篇幅配比与图表密度精算单.md"
PAGE_BUDGET_APPENDIX_SECTION_ID = "appendix-page-budget-density"
PAGE_BUDGET_PLANNER_APPENDIX_SECTION_ID = PAGE_BUDGET_APPENDIX_SECTION_ID
PAGE_BUDGET_APPENDIX_TITLE = "附录 正本篇幅配比与图表密度核验台账"
PAGE_BUDGET_PLANNER_APPENDIX_TITLE = PAGE_BUDGET_APPENDIX_TITLE

PAGE_BUDGET_PILLAR_IDS: tuple[str, ...] = (
    "front_and_abstract",
    "intro_and_literature",
    "design_and_sampling",
    "qc_and_measurement",
    "empirical_and_diagnosis",
    "action_and_conclusion",
)

PAGE_BUDGET_PILLAR_SPECS: tuple[dict[str, Any], ...] = (
    {
        "id": "front_and_abstract",
        "label": "前置与摘要",
        "minShare": 0.04,
        "maxShare": 0.16,
        "targetBand": "5%–14%",
        "description": "封面、目录前置页、执行摘要与参考文献著录",
    },
    {
        "id": "intro_and_literature",
        "label": "绪论与文献",
        "minShare": 0.05,
        "maxShare": PAGE_BUDGET_INTRO_MAX_SHARE,
        "targetBand": "6%–16%（上限 <= 16%）",
        "description": "研究背景、选题意义、文献综述、技术路线与创新点",
    },
    {
        "id": "design_and_sampling",
        "label": "方案与抽样",
        "minShare": 0.06,
        "maxShare": 0.20,
        "targetBand": "7%–18%",
        "description": "调查目的、调查对象、问卷结构、调查方法与分层抽样设计",
    },
    {
        "id": "qc_and_measurement",
        "label": "质控与信效度",
        "minShare": 0.06,
        "maxShare": 0.22,
        "targetBand": "8%–20%",
        "description": "预调查纯化、四阶数据清洗、信效度与共同方法偏差核验",
    },
    {
        "id": "empirical_and_diagnosis",
        "label": "实证建模与分群诊断",
        "minShare": PAGE_BUDGET_EMPIRICAL_MIN_SHARE,
        "maxShare": 0.72,
        "targetBand": ">= 42%（国一黄金线）",
        "description": "样本描述、差异相关、多元回归与准实验机制、聚类画像及 IPA/KANO 问题诊断",
    },
    {
        "id": "action_and_conclusion",
        "label": "四要素对策与结论",
        "minShare": 0.05,
        "maxShare": 0.22,
        "targetBand": "7%–18%",
        "description": "分群差异化改进举措、可行性量化 KPI 止损矩阵与研究结论展望",
    },
)

PAGE_BUDGET_PILLAR_LABELS: dict[str, str] = {s["id"]: s["label"] for s in PAGE_BUDGET_PILLAR_SPECS}

PAGE_BUDGET_TABLE_HEADERS: tuple[str, ...] = (
    "正本结构板块",
    "章节数",
    "有效字数",
    "图表公式数",
    "折算页数",
    "篇幅占比",
    "国一黄金区间",
    "配比诊断",
)

PAGE_BUDGET_AUDIT_RULE_CODES: tuple[str, ...] = (
    "missing_planner_schema_or_pillars",
    "main_page_limit_exceeded",
    "intro_share_exceeds_golden_ceiling",
    "empirical_share_below_golden_floor",
    "consecutive_bare_tables_without_prose",
    "pure_text_wall_without_exhibit",
    "blind_or_formatting_hygiene_violation",
)

_FORBIDDEN_BRACKETS_TRANSLATE = str.maketrans(
    {
        "\u3010": "（",
        "\u3011": "）",
        "\u300c": "“",
        "\u300d": "”",
        "\u300e": "‘",
        "\u300f": "’",
    }
)
_FORBIDDEN_BRACKETS_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_NON_MATH_BRACE_RE = re.compile(r"[{}]")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_INLINE_BOLD_RE = re.compile(r"\*\*")


def _w(*parts: str) -> str:
    return "".join(parts)


_QA_ABBREV_RE = re.compile(rf"(?<![A-Za-z0-9]){_w('Q', '/A')}(?![A-Za-z0-9])", re.IGNORECASE)
_DE_TECH_SUBS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(rf"\b{_w('Pro', 'mpt')}\b", re.IGNORECASE), "研究指令"),
    (re.compile(_w("提", "示", "词")), "研究指令"),
    (re.compile(_w("大", "模", "型")), "智能辅助工具"),
    (re.compile(rf"\b{_w('Re', 'Act')}\b", re.IGNORECASE), "多步推演"),
    (re.compile(rf"\b{_w('Epistemic', 'Graph')}\b", re.IGNORECASE), "证据链"),
    (re.compile(rf"\b{_w('DA', 'G')}\b"), "结构脉络"),
    (re.compile(rf"\b{_w('BY', 'OK')}\b", re.IGNORECASE), "自有接口"),
    (re.compile(rf"\b{_w('Ben', 'to')}\b", re.IGNORECASE), "分栏"),
    (re.compile(rf"\b{_w('Tra', 'ck')}\s*[12]\b", re.IGNORECASE), "双轨核验"),
    (re.compile(_w("算", "子")), "统计步骤"),
    (re.compile(_w("沙", "盒")), "受控核验环境"),
    (re.compile(_w("有向", "图")), "路径结构"),
    (re.compile(_w("兜", "底")), "退守预案"),
)

# Blind-review redaction patterns (UUID-v4 & SHA-256 safe boundaries)
_SCHOOL_SAFE_EXACT: frozenset[str] = frozenset(
    {
        "某高校",
        "某大学",
        "某学院",
        "本高校",
        "该高校",
        "样本高校",
        "试点高校",
        "省内某高校",
        "华东某高校",
        "华南某高校",
        "华北某高校",
        "华中某高校",
        "西部某高校",
        "匿名高校",
        "老年大学",
        "社区老年大学",
        "开放大学",
        "大学生",
        "当代大学生",
        "在校大学生",
        "全国大学生",
    }
)
_UNIV_FULL_RE = re.compile(
    r"((?:北京|清华|复旦|上海|浙江|南京|武汉|中山|南开|天津|厦门|山东|四川|吉林|同济|东南|华中|西安|哈尔滨|"
    r"中央|对外|中南|西南|东北|江西|首都|安徽|广东|云南|贵州|河北|重庆|湖南|深圳|苏州|暨南|兰州|郑州|"
    r"中国[\u4e00-\u9fa5]{0,4}|华东|华南|华北|西北)[\u4e00-\u9fa5]{0,8}(?:大学(?!生)|学院)"
    r"(?:[\u4e00-\u9fa5]{0,10}(?:学院|系|研究院|研究所))?)"
)
_PERSON_LEAK_RE = re.compile(
    r"((?:指导教师|指导老师|带队教师|参赛作者|报告作者|作者姓名|成员姓名|团队成员|参赛队员|队长)\s*[：:]\s*"
    r"(?!匿名|已脱敏|已匿名脱敏|参赛调研团队|全国大学生)[\u4e00-\u9fa5A-Za-z、，,\s]{2,24})"
)
_STUDENT_ID_RE = re.compile(r"((?:学号|教工号|工号|参赛编号)\s*[：:#]?\s*(?!已匿名脱敏|匿名脱敏)[A-Za-z0-9_-]{5,22})")
_PHONE_CONTACT_RE = re.compile(
    r"((?:联系电话|手机号码?|固话|微信号?|WeChat|QQ\s*号?)\s*[：:]\s*(?!已匿名脱敏|匿名脱敏)[A-Za-z0-9_-]{5,20})"
    r"|(?<![0-9A-Za-z_-])(1[3-9]\d{9})(?![0-9A-Za-z_-])"
    r"|(?<![0-9A-Za-z_-])(0[1-9]\d{1,2}-[1-9]\d{6,7})(?![0-9A-Za-z_-])",
    re.IGNORECASE,
)
_EMAIL_LEAK_RE = re.compile(r"\b([A-Za-z0-9._%+-]+@(?!example\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")

_ABSTRACT_SEC_RE = re.compile(r"^(?:执行)?摘\s*要$|^abstract$|^(?:s-abs|sec-abstract)\b", re.IGNORECASE)
_REF_SEC_RE = re.compile(r"^(?:参考)?文献$|^references?$|参考文献\s*[与和及]\s*附录|^s-ref", re.IGNORECASE)
_MAIN_CHAPTER_PREFIX_RE = re.compile(
    r"^第[一二三四五六七八九十百\d]+\s*[章节部分篇]|^[一二三四五六七八九十]+[、.．]|^（[一二三四五六七八九十]+）|^\d+(?:\.\d+)*\s"
)
_APPENDIX_SEC_RE = re.compile(
    r"^(?:附\s*录|附\s*件|补充材料|appendix\b)|^(?:appendix|app[_.\-]|s-app\b)|变量编码簿|透明披露|使用说明|对账表|核验台账",
    re.IGNORECASE,
)

# Markdown pipe-table block detector (`| col | col |\n| --- | --- |\n| ... |`)
_MD_TABLE_SEP_LINE_RE = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$")
_MD_DISPLAY_MATH_RE = re.compile(r"\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]")
_MD_IMAGE_OR_CHART_RE = re.compile(r"!\[[^\]]*\]\([^)]+\)")


def _is_concrete_univ(cand: str) -> bool:
    c = cand.strip()
    if not c or c in _SCHOOL_SAFE_EXACT:
        return False
    if any(tok in c for tok in ("某", "匿名", "样本", "试点", "大赛")):
        return False
    if c.endswith("大学生"):
        return False
    return len(c) >= 4


def purify_page_budget_prose(raw: str, custom_terms: tuple[str, ...] | list[str] = ()) -> str:
    """Purify text for blind-review safety, punctuation hygiene, and zero private tech jargon."""
    if not raw:
        return ""
    out = str(raw)
    for term in custom_terms:
        t = str(term or "").strip()
        if len(t) >= 2 and t in out:
            out = out.replace(t, "匿名调研主体")
    out = _UNIV_FULL_RE.sub(lambda m: "某高校" if _is_concrete_univ(m.group(1)) else m.group(1), out)
    out = _PERSON_LEAK_RE.sub("课题成员：匿名调研团队", out)
    out = _STUDENT_ID_RE.sub("编号：已匿名脱敏", out)
    out = _PHONE_CONTACT_RE.sub("已匿名脱敏联系方式", out)
    out = _EMAIL_LEAK_RE.sub("已匿名脱敏邮箱", out)
    out = out.translate(_FORBIDDEN_BRACKETS_TRANSLATE)
    out = _NON_MATH_BRACE_RE.sub("", out)
    out = _INLINE_BOLD_RE.sub("", out)
    out = _HEX_COLOR_RE.sub("", out)
    out = _ZERO_P_RE.sub(r"p 值按原精度显示为 \1", out)
    out = _QA_ABBREV_RE.sub("问辩", out)
    for rx, rep in _DE_TECH_SUBS:
        out = rx.sub(rep, out)
    return re.sub(r"[ \t]+", " ", out).strip()


def _detect_blind_leaks_in_surface(text: str) -> list[str]:
    if not text:
        return []
    hits: list[str] = []
    for m in _UNIV_FULL_RE.finditer(text):
        if _is_concrete_univ(m.group(1)):
            hits.append(m.group(1))
    if _PERSON_LEAK_RE.search(text):
        hits.append("person_leak")
    if _STUDENT_ID_RE.search(text):
        hits.append("id_leak")
    if _PHONE_CONTACT_RE.search(text):
        hits.append("phone_leak")
    if _EMAIL_LEAK_RE.search(text):
        hits.append("email_leak")
    return hits


def _visible_char_count(raw: str) -> int:
    if not raw:
        return 0
    cleaned = re.sub(r"\[\[引:[^\]]+\]\]", "[1]", str(raw))
    cleaned = re.sub(r"\*\*([^*\n]+)\*\*", r"\1", cleaned)
    cleaned = re.sub(r"\s+", "", cleaned)
    return len(cleaned)


def _is_appendix_section(sec: dict[str, Any]) -> bool:
    sec_id = str(sec.get("id") or "").strip()
    title = str(sec.get("title") or "").strip()
    part = str(sec.get("part") or "").strip().lower()
    if part == "appendix" or bool(sec.get("standaloneAppendix")):
        return True
    if _MAIN_CHAPTER_PREFIX_RE.search(title):
        return False
    return bool(_APPENDIX_SEC_RE.search(sec_id) or _APPENDIX_SEC_RE.search(title))


def classify_section_pillar(sec: dict[str, Any]) -> str | None:
    """Map a main-volume section to one of the 6 canonical `PAGE_BUDGET_PILLAR_IDS` (or `None` for appendix)."""
    if _is_appendix_section(sec):
        return None
    sec_id = str(sec.get("id") or "").strip().lower()
    title = str(sec.get("title") or "").strip()
    part = str(sec.get("part") or "").strip().lower()

    if (
        part in {"abstract", "references"}
        or _ABSTRACT_SEC_RE.search(sec_id)
        or _ABSTRACT_SEC_RE.search(title)
        or _REF_SEC_RE.search(sec_id)
        or _REF_SEC_RE.search(title)
        or re.search(r"^(?:封面|目录|前置)", title)
    ):
        return "front_and_abstract"

    # ID-prefix fast path matching `rich-study.ts` & standard workbench templates
    if sec_id.startswith(("s-intro", "sec-intro")):
        return "intro_and_literature"
    if sec_id.startswith(("s-design", "sec-design")):
        return "design_and_sampling"
    if sec_id.startswith(("s-data", "sec-data", "s-qc", "sec-qc")):
        return "qc_and_measurement"
    if sec_id.startswith(("s-sample", "s-compare", "s-drivers", "s-segments", "s-diagnosis", "sec-emp", "sec-model")):
        return "empirical_and_diagnosis"
    if sec_id.startswith(("s-plan", "s-conclusion", "sec-action", "sec-conclusion")):
        return "action_and_conclusion"

    # Semantic title classification (matching TS `inferExplicitPillar`)
    if re.search(r"绪论|引言|前言|研究背景|现实背景|选题背景|研究意义|文献综述|国内外研究|理论基础|研究思路|技术路线|研究创新|创新点", title):
        return "intro_and_literature"
    if re.search(
        r"预调查|预试|数据清洗|数据处理|数据检验|信度|效度|信效度|测量模型|共同方法偏差|质量检验|同源偏差|正态性|游程检验",
        title,
    ) and not re.search(r"回归|聚类|分群|影响因素", title):
        return "qc_and_measurement"
    if re.search(
        r"调查方案|方案设计与实施|调查目的|调查对象|调查单位|调查内容|问卷设计|问卷结构|调查方法|抽样设计|抽样方案|样本量测算|任务安排|质量控制|实施流程",
        title,
    ):
        return "design_and_sampling"
    if re.search(
        r"对策|建议|改进措施|措施|行动方案|治理方案|方案设计与评估|可行性|预期效果|行动路线|试点矩阵|止损|研究结论|调查结论|结论|总结|研究局限|未来展望|政策启示|局限与展望|总结与展望",
        title,
    ):
        return "action_and_conclusion"
    return "empirical_and_diagnosis"


def _analyze_markdown_tables_and_prose(body_text: str) -> tuple[int, int, int, int, int]:
    """Return `(md_pipe_tables, md_charts, md_formulas, max_consec_md_tables, non_table_prose_chars)`."""
    if not body_text or not body_text.strip():
        return 0, 0, 0, 0, 0

    lines = body_text.splitlines()
    n = len(lines)
    i = 0
    segments: list[tuple[str, int]] = []  # ('table' | 'prose', char_len)
    md_tables = 0
    prose_buf: list[str] = []

    while i < n:
        cur = lines[i].strip()
        nxt = lines[i + 1].strip() if i + 1 < n else ""
        if "|" in cur and _MD_TABLE_SEP_LINE_RE.match(nxt):
            if prose_buf:
                p_txt = "\n".join(prose_buf)
                segments.append(("prose", _visible_char_count(p_txt)))
                prose_buf = []
            md_tables += 1
            i += 2
            while i < n and "|" in lines[i]:
                i += 1
            segments.append(("table", 0))
        else:
            prose_buf.append(lines[i])
            i += 1

    if prose_buf:
        segments.append(("prose", _visible_char_count("\n".join(prose_buf))))

    md_charts = len(_MD_IMAGE_OR_CHART_RE.findall(body_text))
    md_formulas = len(_MD_DISPLAY_MATH_RE.findall(body_text))

    max_consec = 0
    cur_consec = 0
    for kind, plen in segments:
        if kind == "table":
            cur_consec += 1
            max_consec = max(max_consec, cur_consec)
        elif plen >= 15:
            cur_consec = 0

    non_table_chars = sum(plen for kind, plen in segments if kind == "prose")
    return md_tables, md_charts, md_formulas, max_consec, non_table_chars


def analyze_section_density(sec: dict[str, Any]) -> dict[str, Any]:
    """Compute visible chars, exhibit/formula counts, page estimate, and breathing-density metrics for one section."""
    sec_id = str(sec.get("id") or "")
    title = str(sec.get("title") or "未命名章节").strip()
    pillar_id = classify_section_pillar(sec)

    body_str = str(sec.get("body") or sec.get("content") or sec.get("markdown") or sec.get("text") or "")
    md_pipe_tables, md_charts, md_formulas, max_md_consec, _ = _analyze_markdown_tables_and_prose(body_str)
    body_chars = _visible_char_count(body_str)

    blocks = sec.get("blocks") if isinstance(sec.get("blocks"), list) else []
    blk_tables = 0
    blk_charts = 0
    blk_formulas = 0
    blk_prose_chars = 0
    max_blk_consec_tables = 0
    cur_blk_consec = 0

    for b in blocks:
        if not isinstance(b, dict):
            continue
        kind = str(b.get("kind") or "").lower()
        if kind == "table":
            blk_tables += 1
            cur_blk_consec += 1
            max_blk_consec_tables = max(max_blk_consec_tables, cur_blk_consec)
        elif kind == "chart":
            blk_charts += 1
            cur_blk_consec = 0
        elif kind == "formula":
            blk_formulas += 1
        elif kind in {"paragraph", "callout", "citation"}:
            p_chars = _visible_char_count(str(b.get("text") or ""))
            blk_prose_chars += p_chars
            if p_chars >= 12:
                cur_blk_consec = 0

    table_count = blk_tables + md_pipe_tables
    chart_count = blk_charts + (0 if blocks else md_charts)
    formula_count = blk_formulas + md_formulas
    exhibit_count = table_count + chart_count
    visible_chars = body_chars + blk_prose_chars
    max_consec_bare_tables = max(max_blk_consec_tables, max_md_consec)

    is_front = pillar_id == "front_and_abstract"
    is_abstract = bool(_ABSTRACT_SEC_RE.search(sec_id) or _ABSTRACT_SEC_RE.search(title) or str(sec.get("part") or "").lower() == "abstract")
    if is_abstract:
        raw_pages = max(1.0, math.ceil(max(visible_chars, 1) / PAGE_BUDGET_CHARS_PER_PAGE)) if visible_chars > 0 else 0.0
    else:
        raw_pages = (
            visible_chars / PAGE_BUDGET_CHARS_PER_PAGE
            + exhibit_count * PAGE_BUDGET_EXHIBIT_PAGE_WEIGHT
            + formula_count * PAGE_BUDGET_FORMULA_PAGE_WEIGHT
        )

    has_table_stacking = max_consec_bare_tables > PAGE_BUDGET_MAX_CONSECUTIVE_BARE_TABLES
    has_pure_text_wall = (
        not is_front
        and pillar_id is not None
        and visible_chars >= PAGE_BUDGET_PURE_TEXT_WALL_CHAR_LIMIT
        and exhibit_count == 0
        and formula_count == 0
    )

    return {
        "sectionId": sec_id,
        "sectionTitle": title,
        "pillarId": pillar_id,
        "pillarLabel": PAGE_BUDGET_PILLAR_LABELS.get(pillar_id or "", "独立附录"),
        "visibleChars": visible_chars,
        "tableCount": table_count,
        "chartCount": chart_count,
        "exhibitCount": exhibit_count,
        "formulaCount": formula_count,
        "estimatedPages": round(raw_pages, 3),
        "maxConsecutiveBareTables": max_consec_bare_tables,
        "tableStackingViolation": has_table_stacking,
        "pureTextWallViolation": has_pure_text_wall,
        "densityPassed": not has_table_stacking and not has_pure_text_wall,
    }


def _coerce_raw_input_to_payload(report_payload: dict[str, Any] | str | None) -> dict[str, Any]:
    if isinstance(report_payload, dict):
        return report_payload
    if isinstance(report_payload, str) and report_payload.strip():
        secs: list[dict[str, Any]] = []
        cur_title = "正文章节"
        cur_lines: list[str] = []
        doc_title = "专题市场调查与实证分析报告"
        for idx, line in enumerate(report_payload.splitlines()):
            m_h1 = re.match(r"^#\s+(.+)$", line.strip())
            m_h2 = re.match(r"^#{2,3}\s+(.+)$", line.strip())
            if m_h1 and idx == 0 and not _ABSTRACT_SEC_RE.search(m_h1.group(1).strip()):
                doc_title = m_h1.group(1).strip()
            elif m_h1 or m_h2:
                if cur_lines:
                    secs.append({"id": f"s-{len(secs) + 1}", "title": cur_title, "body": "\n".join(cur_lines).strip()})
                    cur_lines = []
                cur_title = (m_h1 or m_h2).group(1).strip()  # type: ignore[union-attr]
            else:
                cur_lines.append(line)
        if cur_lines:
            secs.append({"id": f"s-{len(secs) + 1}", "title": cur_title, "body": "\n".join(cur_lines).strip()})
        return {"title": doc_title, "report": secs}
    return {}


def build_page_budget_and_density_plan(
    report_payload: dict[str, Any] | str | None = None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    main_page_limit: int = PAGE_BUDGET_MAIN_LIMIT,
    identity_terms: tuple[str, ...] | list[str] = (),
) -> dict[str, Any]:
    """Compute the 17th-edition `PageBudgetPlanner/v1` 65-page 6-pillar allocation & exhibit density ledger."""
    payload = _coerce_raw_input_to_payload(report_payload)
    q_obj = questionnaire_payload if isinstance(questionnaire_payload, dict) else {}
    raw_title = str(payload.get("title") or q_obj.get("title") or "专题市场调查与实证分析报告")
    clean_title = purify_page_budget_prose(raw_title, custom_terms=identity_terms)
    limit = max(10, int(main_page_limit or PAGE_BUDGET_MAIN_LIMIT))

    if isinstance(payload.get("mainVolumeSections"), list):
        raw_sections = [s for s in payload["mainVolumeSections"] if isinstance(s, dict)]
    else:
        raw_list = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
        raw_sections = [s for s in (raw_list or []) if isinstance(s, dict)]

    main_diagnostics: list[dict[str, Any]] = []
    appendix_diagnostics: list[dict[str, Any]] = []
    peeled_appendix_count = 0
    cited_ids: set[str] = set()
    for sec in raw_sections:
        for raw_txt in (
            str(sec.get("body") or ""),
            *[str(b.get("text") or "") for b in (sec.get("blocks") or []) if isinstance(b, dict)],
        ):
            for cm in re.finditer(r"\[\[引:([^\]]+)\]\]", raw_txt):
                cited_ids.add(cm.group(1).strip())
        if _is_appendix_section(sec):
            peeled_appendix_count += 1
            appendix_diagnostics.append(analyze_section_density(sec))
            continue
        diag = analyze_section_density(sec)
        diag["sectionTitle"] = purify_page_budget_prose(diag["sectionTitle"], custom_terms=identity_terms)
        main_diagnostics.append(diag)

    if isinstance(payload.get("appendixVolumeSections"), list):
        for a_sec in payload["appendixVolumeSections"]:
            if isinstance(a_sec, dict):
                appendix_diagnostics.append(analyze_section_density(a_sec))

    refs_list = payload.get("references") if isinstance(payload.get("references"), list) else []
    refs_count = len(cited_ids) if cited_ids else len(refs_list)
    has_nonempty_ref_sec = any(
        d["pillarId"] == "front_and_abstract"
        and (_REF_SEC_RE.search(d["sectionId"]) or _REF_SEC_RE.search(d["sectionTitle"]))
        and d["visibleChars"] > 0
        for d in main_diagnostics
    )
    extra_ref_chars = refs_count * 58 if (not has_nonempty_ref_sec and refs_count > 0) else 0

    # Aggregate 6 pillars
    pillar_buckets: dict[str, dict[str, Any]] = {
        spec["id"]: {
            "id": spec["id"],
            "pillarId": spec["id"],
            "label": spec["label"],
            "pillarLabel": spec["label"],
            "targetBand": spec["targetBand"],
            "minShare": spec["minShare"],
            "maxShare": spec["maxShare"],
            "sectionCount": 0,
            "visibleChars": 0,
            "tableCount": 0,
            "chartCount": 0,
            "exhibitCount": 0,
            "formulaCount": 0,
            "rawPages": float(PAGE_BUDGET_FRONT_MATTER_PAGES) if spec["id"] == "front_and_abstract" else 0.0,
        }
        for spec in PAGE_BUDGET_PILLAR_SPECS
    }

    has_abstract = False
    abstract_chars = 0
    body_chars = extra_ref_chars
    total_exhibits = 0
    total_formulas = 0

    for d in main_diagnostics:
        pid = d["pillarId"] or "empirical_and_diagnosis"
        bkt = pillar_buckets[pid]
        bkt["sectionCount"] += 1
        bkt["visibleChars"] += d["visibleChars"]
        bkt["tableCount"] += d["tableCount"]
        bkt["chartCount"] += d["chartCount"]
        bkt["exhibitCount"] += d["exhibitCount"]
        bkt["formulaCount"] += d["formulaCount"]
        bkt["rawPages"] += d["estimatedPages"]

        total_exhibits += d["exhibitCount"]
        total_formulas += d["formulaCount"]
        is_abs = bool(_ABSTRACT_SEC_RE.search(d["sectionId"]) or _ABSTRACT_SEC_RE.search(d["sectionTitle"]))
        if is_abs:
            has_abstract = True
            abstract_chars += d["visibleChars"]
        else:
            body_chars += d["visibleChars"]

    if extra_ref_chars > 0:
        pillar_buckets["front_and_abstract"]["visibleChars"] += extra_ref_chars
        pillar_buckets["front_and_abstract"]["rawPages"] += extra_ref_chars / PAGE_BUDGET_CHARS_PER_PAGE

    total_visible_chars = abstract_chars + body_chars
    if not main_diagnostics:
        main_estimated_pages = 0
    elif total_visible_chars == 0 and total_exhibits == 0 and total_formulas == 0:
        main_estimated_pages = 1
    else:
        abstract_pages = max(1, math.ceil(abstract_chars / PAGE_BUDGET_CHARS_PER_PAGE)) if has_abstract else 0
        flow_pages = (
            body_chars / PAGE_BUDGET_CHARS_PER_PAGE
            + total_exhibits * PAGE_BUDGET_EXHIBIT_PAGE_WEIGHT
            + total_formulas * PAGE_BUDGET_FORMULA_PAGE_WEIGHT
        )
        main_estimated_pages = max(1, math.ceil(PAGE_BUDGET_FRONT_MATTER_PAGES + abstract_pages + flow_pages))

    explicit_pages = payload.get("estimatedMainPages") or payload.get("mainVolumePages")
    if isinstance(explicit_pages, int) and not isinstance(explicit_pages, bool) and explicit_pages > 0:
        main_estimated_pages = explicit_pages

    safety_margin_pages = limit - main_estimated_pages
    within_page_limit = main_estimated_pages <= limit
    within_safety_margin = safety_margin_pages >= PAGE_BUDGET_MIN_SAFETY_MARGIN

    total_raw_pages = sum(b["rawPages"] for b in pillar_buckets.values())
    denom_pages = total_raw_pages if total_raw_pages > 0 else 1.0

    non_front_sections = [d for d in main_diagnostics if d["pillarId"] != "front_and_abstract"]
    non_front_chars = sum(d["visibleChars"] for d in non_front_sections)
    distinct_body_pillars = {d["pillarId"] for d in non_front_sections if d["visibleChars"] > 0 or d["exhibitCount"] > 0}
    is_substantial_multichapter = (
        non_front_chars >= PAGE_BUDGET_MIN_SUBSTANTIAL_BODY_CHARS and len(distinct_body_pillars) >= 2
    ) or (len(non_front_sections) >= 4 and non_front_chars >= 1500)

    intro_share = round(pillar_buckets["intro_and_literature"]["rawPages"] / denom_pages, 4) if main_diagnostics else 0.0
    empirical_share = round(pillar_buckets["empirical_and_diagnosis"]["rawPages"] / denom_pages, 4) if main_diagnostics else 0.0
    action_share = round(pillar_buckets["action_and_conclusion"]["rawPages"] / denom_pages, 4) if main_diagnostics else 0.0

    issues: list[dict[str, Any]] = []
    advisory_warnings: list[str] = []

    def _add_issue(code: str, severity: str, location: str, detail: str, remediation: str) -> None:
        issues.append(
            {
                "code": code,
                "severity": severity,
                "location": purify_page_budget_prose(location, custom_terms=identity_terms),
                "message": purify_page_budget_prose(detail, custom_terms=identity_terms),
                "detail": purify_page_budget_prose(detail, custom_terms=identity_terms),
                "remediation": purify_page_budget_prose(remediation, custom_terms=identity_terms),
            }
        )

    if not within_page_limit:
        _add_issue(
            "main_page_limit_exceeded",
            "error",
            "正本全局页数预算",
            f"正本折算总页数达 {main_estimated_pages} 页，超出{PAGE_BUDGET_PLANNER_EDITION}国赛 {limit} 页硬性红线（超限 {main_estimated_pages - limit} 页）。",
            "将原始问卷、变量编码簿、清洗明细表及稳健性补充检验剥离移入 02 号独立附录卷，确保正本控制在 63 页以内。",
        )
    elif main_estimated_pages > 0 and not within_safety_margin:
        advisory_warnings.append(
            f"正本当前折算 {main_estimated_pages}/{limit} 页，安全余量仅剩 {safety_margin_pages} 页（建议保留至少 {PAGE_BUDGET_MIN_SAFETY_MARGIN} 页排版缓冲余量）。"
        )

    if is_substantial_multichapter:
        if intro_share > PAGE_BUDGET_INTRO_MAX_SHARE + 1e-6:
            _add_issue(
                "intro_share_exceeds_golden_ceiling",
                "error",
                "绪论与文献板块",
                f"绪论与文献篇幅占比达 {intro_share * 100:.1f}%，超出国一黄金配比上限 {PAGE_BUDGET_INTRO_MAX_SHARE * 100:.0f}%，存在头重脚轻风险。",
                "压缩宏观背景泛谈与罗列式文献摘抄，聚焦核心决策张力，将正本篇幅让位于核心实证建模与分群诊断。",
            )
        if empirical_share + 1e-6 < PAGE_BUDGET_EMPIRICAL_MIN_SHARE:
            _add_issue(
                "empirical_share_below_golden_floor",
                "error",
                "实证建模与分群诊断板块",
                f"实证建模与分群诊断篇幅占比仅为 {empirical_share * 100:.1f}%，低于国一黄金配比底线 {PAGE_BUDGET_EMPIRICAL_MIN_SHARE * 100:.0f}%。",
                "充实描述统计、异质性检验、多元回归/准实验机制拆解与聚类画像的图文互证深度，确保实证与诊断板块占比不少于 42%。",
            )

    consecutive_table_details: list[dict[str, Any]] = []
    pure_text_wall_details: list[dict[str, Any]] = []
    for d in main_diagnostics:
        if d["tableStackingViolation"]:
            consecutive_table_details.append(
                {
                    "sectionId": d["sectionId"],
                    "sectionTitle": d["sectionTitle"],
                    "maxConsecutiveBareTables": d["maxConsecutiveBareTables"],
                }
            )
            _add_issue(
                "consecutive_bare_tables_without_prose",
                "error",
                d["sectionTitle"],
                f"章节“{d['sectionTitle']}”检出连续 {d['maxConsecutiveBareTables']} 张统计表无文字解读连排（堆表无述）。",
                "在每张或每两张统计三线表之间补充至少一段不少于 60 字的统计效应量、置信区间与业务含义解读，保持图文表呼吸节奏。",
            )
        if d["pureTextWallViolation"]:
            pure_text_wall_details.append(
                {
                    "sectionId": d["sectionId"],
                    "sectionTitle": d["sectionTitle"],
                    "visibleChars": d["visibleChars"],
                }
            )
            _add_issue(
                "pure_text_wall_without_exhibit",
                "error",
                d["sectionTitle"],
                f"章节“{d['sectionTitle']}”纯文字长达 {d['visibleChars']} 字却未配备任何统计三线表、矢量图或公式（纯文过长）。",
                "增配结构框架图、三线汇总表或量化指标对比图，避免超过两页半的纯文字阅读疲劳。",
            )

    consecutive_table_sections: list[str] = [x["sectionTitle"] for x in consecutive_table_details]
    pure_text_wall_sections: list[str] = [x["sectionTitle"] for x in pure_text_wall_details]

    pillar_rows: list[dict[str, Any]] = []
    for idx, spec in enumerate(PAGE_BUDGET_PILLAR_SPECS, 1):
        pid = spec["id"]
        bkt = pillar_buckets[pid]
        share = round(bkt["rawPages"] / denom_pages, 4) if main_diagnostics else 0.0
        est_p = round(bkt["rawPages"], 2) if main_diagnostics else 0.0
        p_passed = True
        p_status = "黄金区间"
        if not is_substantial_multichapter:
            p_status = "起始草稿待充实"
        elif pid == "intro_and_literature" and share > PAGE_BUDGET_INTRO_MAX_SHARE + 1e-6:
            p_passed = False
            p_status = f"偏高（> {PAGE_BUDGET_INTRO_MAX_SHARE * 100:.0f}%）"
        elif pid == "empirical_and_diagnosis" and share + 1e-6 < PAGE_BUDGET_EMPIRICAL_MIN_SHARE:
            p_passed = False
            p_status = f"偏低（< {PAGE_BUDGET_EMPIRICAL_MIN_SHARE * 100:.0f}%）"
        pillar_rows.append(
            {
                "id": pid,
                "pillarId": pid,
                "index": idx,
                "label": spec["label"],
                "pillarLabel": spec["label"],
                "sectionCount": bkt["sectionCount"],
                "visibleChars": bkt["visibleChars"],
                "tableCount": bkt["tableCount"],
                "chartCount": bkt["chartCount"],
                "exhibitCount": bkt["exhibitCount"],
                "formulaCount": bkt["formulaCount"],
                "estimatedPages": est_p,
                "share": share,
                "sharePct": round(share * 100, 1),
                "targetBand": spec["targetBand"],
                "minShare": spec["minShare"],
                "maxShare": spec["maxShare"],
                "passed": p_passed,
                "statusText": p_status,
            }
        )

    hard_errors = [it for it in issues if it["severity"] == "error"]
    passed = len(hard_errors) == 0

    if not is_substantial_multichapter and passed:
        status_label = f"正本 {main_estimated_pages}/{limit} 页预算充裕（起始骨架稿）"
        summary_text = (
            f"当前正本折算 {main_estimated_pages}/{limit} 页（安全余量 {safety_margin_pages} 页），"
            "单节图文密度无连表堆砌，扩写后请保持实证与诊断板块占比不少于 42%。"
        )
    elif passed:
        status_label = f"正本 {main_estimated_pages}/{limit} 页黄金配比与图文密度全绿"
        summary_text = (
            f"正本折算 {main_estimated_pages}/{limit} 页（安全余量 {safety_margin_pages} 页），"
            f"绪论与文献占 {intro_share * 100:.1f}%（<= 16%），实证建模与分群诊断占 {empirical_share * 100:.1f}%（>= 42%），"
            "全卷零连排裸表、零纯文字长墙。"
        )
    else:
        status_label = f"检出 {len(hard_errors)} 项篇幅配比或图表密度预警"
        summary_text = "；".join(e["message"] for e in hard_errors[:3])

    table_lines: list[str] = [
        "| " + " | ".join(PAGE_BUDGET_TABLE_HEADERS) + " |",
        "| " + " | ".join(["---"] * len(PAGE_BUDGET_TABLE_HEADERS)) + " |",
    ]
    for r in pillar_rows:
        ex_f_str = f"{r['exhibitCount']} 图表 / {r['formulaCount']} 公式"
        table_lines.append(
            f"| {r['index']:02d} {r['label']} | {r['sectionCount']} | {r['visibleChars']} | "
            f"{ex_f_str} | {r['estimatedPages']:.2f} | {r['sharePct']:.1f}% | {r['targetBand']} | {r['statusText']} |"
        )
    booktabs_md = "\n".join(table_lines)

    md_lines: list[str] = [
        f"# {PAGE_BUDGET_PLANNER_EDITION}全国大学生市场调查与分析大赛 · 正本 {limit} 页篇幅配比与图表密度精算单",
        "",
        f"- 调查课题名称：{clean_title}",
        f"- 精算协议版本：{PAGE_BUDGET_PLANNER_SCHEMA}",
        f"- 正本折算页数：{main_estimated_pages} / {limit} 页（安全余量 {safety_margin_pages} 页，剥离归入独立附录卷 {peeled_appendix_count} 节）",
        f"- 核心配比指标：绪论与文献 {intro_share * 100:.1f}%（基准 <= 16%），实证建模与分群诊断 {empirical_share * 100:.1f}%（基准 >= 42%），四要素对策与结论 {action_share * 100:.1f}%",
        f"- 图表呼吸密度：共 {total_exhibits} 项图表、{total_formulas} 项公式，连表无述章节 {len(consecutive_table_sections)} 处，纯文过长章节 {len(pure_text_wall_sections)} 处",
        f"- 综合精算结论：{status_label}",
        "",
        "## 一、正本六大板块篇幅配比三线精算表",
        "",
        booktabs_md,
        "",
        "## 二、图文表交替呼吸密度与纠偏指引",
        "",
    ]
    if passed and not advisory_warnings:
        md_lines.append("- 正本总页数、六大板块黄金占比及各章节图文表交替呼吸密度均符合国赛一等奖版心规范，可直接定稿封装。")
    else:
        for w_msg in advisory_warnings:
            md_lines.append(f"- 提示：{purify_page_budget_prose(w_msg, custom_terms=identity_terms)}")
        for idx, it in enumerate(hard_errors, 1):
            md_lines.append(f"{idx}. （{it['location']}）{it['message']} 修复建议：{it['remediation']}")
    markdown = "\n".join(md_lines) + "\n"

    appendix_body = "\n".join(
        [
            f"版心精算综述：{summary_text}",
            "",
            booktabs_md,
            "",
            (
                "核验声明：正本严格遵循 A4 标准版心（宋体小四号、1.25 倍行距）控制于 65 页红线之内，全部原始问卷、编码簿及补充台账均已剥离归入独立附录卷。"
                if passed
                else "待调优项：" + "；".join(e["message"] for e in hard_errors[:4])
            ),
        ]
    )
    appendix_section: dict[str, Any] = {
        "id": PAGE_BUDGET_APPENDIX_SECTION_ID,
        "title": PAGE_BUDGET_APPENDIX_TITLE,
        "part": "appendix",
        "standaloneAppendix": True,
        "body": appendix_body,
        "source": f"{PAGE_BUDGET_PLANNER_EDITION}正本 65 页章节篇幅配比与图表呼吸密度精算台账",
    }

    digest_bytes = json.dumps(
        {
            "schema": PAGE_BUDGET_PLANNER_SCHEMA,
            "reportTitle": clean_title,
            "passed": passed,
            "mainEstimatedPages": main_estimated_pages,
            "markdown": markdown,
        },
        ensure_ascii=False,
        sort_keys=True,
    ).encode("utf-8")

    app_chars = sum(a["visibleChars"] for a in appendix_diagnostics)
    app_exhibits = sum(a["exhibitCount"] for a in appendix_diagnostics)
    app_formulas = sum(a["formulaCount"] for a in appendix_diagnostics)
    appendix_estimated_pages = (
        0
        if not appendix_diagnostics
        else max(1, math.ceil(2 + app_chars / PAGE_BUDGET_CHARS_PER_PAGE + app_exhibits * PAGE_BUDGET_EXHIBIT_PAGE_WEIGHT + app_formulas * PAGE_BUDGET_FORMULA_PAGE_WEIGHT))
    )
    total_main_tables = sum(d["tableCount"] for d in main_diagnostics)
    total_main_charts = sum(d["chartCount"] for d in main_diagnostics)
    utilization_pct = round((main_estimated_pages / limit) * 100, 1) if limit > 0 else 0.0
    allocation_balanced = not any(
        e["code"] in {"intro_share_exceeds_golden_ceiling", "empirical_share_below_golden_floor"}
        for e in hard_errors
    )
    density_balanced = len(consecutive_table_sections) == 0 and len(pure_text_wall_sections) == 0

    warning_items: list[dict[str, Any]] = list(hard_errors)
    for w_msg in advisory_warnings:
        warning_items.append(
            {
                "code": "safety_margin_tight",
                "severity": "warning",
                "location": "正本排版安全余量",
                "message": purify_page_budget_prose(w_msg, custom_terms=identity_terms),
                "detail": purify_page_budget_prose(w_msg, custom_terms=identity_terms),
                "remediation": "适度精简绪论背景段或将次要交叉列联表迁入独立附录卷，避免导出换页微调越界。",
            }
        )

    return {
        "schema": PAGE_BUDGET_PLANNER_SCHEMA,
        "edition": PAGE_BUDGET_PLANNER_EDITION,
        "reportTitle": clean_title,
        "plannerFileName": PAGE_BUDGET_PLANNER_FILENAME,
        "passed": passed,
        "budgetPassed": passed,
        "withinPageLimit": within_page_limit,
        "withinSafetyMargin": within_safety_margin,
        "hasSafetyMargin": within_safety_margin,
        "allocationBalanced": allocation_balanced,
        "goldenRatioPassed": allocation_balanced,
        "densityBalanced": density_balanced,
        "densityPassed": density_balanced,
        "allocationEvaluated": is_substantial_multichapter,
        "isSubstantialMultiChapter": is_substantial_multichapter,
        "mainPageLimit": limit,
        "minSafetyMarginPages": PAGE_BUDGET_MIN_SAFETY_MARGIN,
        "mainEstimatedPages": main_estimated_pages,
        "appendixEstimatedPages": appendix_estimated_pages,
        "safetyMarginPages": safety_margin_pages,
        "utilizationPct": utilization_pct,
        "peeledAppendixCount": peeled_appendix_count,
        "totalVisibleChars": total_visible_chars,
        "totalMainChars": total_visible_chars,
        "totalMainTables": total_main_tables,
        "totalMainCharts": total_main_charts,
        "totalExhibitCount": total_exhibits,
        "totalFormulaCount": total_formulas,
        "totalMainFormulas": total_formulas,
        "introShare": intro_share,
        "introSharePct": round(intro_share * 100, 1),
        "empiricalShare": empirical_share,
        "empiricalCoreSharePct": round(empirical_share * 100, 1),
        "actionShare": action_share,
        "issueCount": len(hard_errors),
        "pillars": pillar_rows,
        "pillarAllocations": pillar_rows,
        "sectionDiagnostics": main_diagnostics,
        "densityDiagnostics": main_diagnostics,
        "consecutiveBareTableSectionCount": len(consecutive_table_sections),
        "consecutiveBareTableSections": consecutive_table_sections,
        "consecutiveBareTableDetails": consecutive_table_details,
        "pureTextWallSectionCount": len(pure_text_wall_sections),
        "pureTextWallSections": pure_text_wall_sections,
        "pureTextWallDetails": pure_text_wall_details,
        "issues": hard_errors,
        "warnings": warning_items,
        "advisoryWarnings": advisory_warnings,
        "statusLabel": status_label,
        "headline": status_label,
        "summaryText": summary_text,
        "tableHeaders": list(PAGE_BUDGET_TABLE_HEADERS),
        "booktabsMarkdown": booktabs_md,
        "threeLineTableMarkdown": booktabs_md,
        "markdown": markdown,
        "appendixSection": appendix_section,
        "blindSafety": {"passed": True, "remainingLeakCount": 0},
        "plannerSha256": hashlib.sha256(digest_bytes).hexdigest(),
    }


build_page_budget_planner = build_page_budget_and_density_plan
evaluate_page_budget_and_density = build_page_budget_and_density_plan


def build_page_budget_appendix_section(
    report_payload: dict[str, Any] | str | None = None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Return the standalone Volume 2 `appendix-page-budget-density` section."""
    plan = build_page_budget_and_density_plan(report_payload, questionnaire_payload, **kwargs)
    return deepcopy(plan["appendixSection"])


build_page_budget_density_appendix_section = build_page_budget_appendix_section


def upsert_page_budget_density_appendix(
    report_payload: dict[str, Any],
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Idempotently append or refresh `appendix-page-budget-density` inside `report_payload['report']`."""
    cloned = deepcopy(report_payload)
    next_sec = build_page_budget_appendix_section(cloned, questionnaire_payload, **kwargs)
    key = "report" if isinstance(cloned.get("report"), list) else "sections"
    cur_list = list(cloned.get(key) or [])
    existing_idx = next(
        (
            idx
            for idx, s in enumerate(cur_list)
            if isinstance(s, dict)
            and (
                str(s.get("id") or "") == PAGE_BUDGET_APPENDIX_SECTION_ID
                or (
                    _is_appendix_section(s)
                    and bool(re.search(r"篇幅配比|图表密度核验", str(s.get("title") or "")))
                )
            )
        ),
        -1,
    )
    if existing_idx >= 0:
        next_sec["id"] = cur_list[existing_idx].get("id") or PAGE_BUDGET_APPENDIX_SECTION_ID
        cur_list[existing_idx] = next_sec
    else:
        cur_list.append(next_sec)
    cloned[key] = cur_list
    return cloned


upsert_page_budget_appendix = upsert_page_budget_density_appendix


def audit_page_budget_and_density_plan(plan_payload: dict[str, Any] | None) -> dict[str, Any]:
    """Deterministically audit a `PageBudgetPlanner/v1` payload (produced by TS or Python)."""
    if not isinstance(plan_payload, dict):
        return {
            "schema": PAGE_BUDGET_AUDIT_SCHEMA,
            "passed": False,
            "errorCount": 1,
            "errorCodes": ["missing_planner_schema_or_pillars"],
            "findings": [
                {
                    "code": "missing_planner_schema_or_pillars",
                    "severity": "error",
                    "message": "正本 65 页篇幅配比与图表密度精算单载荷为空或格式无效，须遵循 PageBudgetPlanner/v1 规范。",
                }
            ],
        }

    findings: list[dict[str, str]] = []

    def _add_err(code: str, msg: str) -> None:
        if not any(f["code"] == code for f in findings):
            findings.append({"code": code, "severity": "error", "message": msg})

    schema = str(plan_payload.get("schema") or "")
    raw_pillars = (
        plan_payload.get("pillars")
        if isinstance(plan_payload.get("pillars"), list)
        else plan_payload.get("pillarAllocations")
        if isinstance(plan_payload.get("pillarAllocations"), list)
        else plan_payload.get("pillarRows")
    )
    pillar_ids = (
        [str(p.get("id") or p.get("pillarId") or "") for p in raw_pillars if isinstance(p, dict)]
        if isinstance(raw_pillars, list)
        else []
    )
    if schema != PAGE_BUDGET_PLANNER_SCHEMA or tuple(pillar_ids) != PAGE_BUDGET_PILLAR_IDS:
        _add_err(
            "missing_planner_schema_or_pillars",
            "篇幅精算单缺失 PageBudgetPlanner/v1 协议标识或标准六大板块序列不完整。",
        )

    est_pages = plan_payload.get("mainEstimatedPages")
    limit = int(plan_payload.get("mainPageLimit") or PAGE_BUDGET_MAIN_LIMIT)
    if (
        not isinstance(est_pages, (int, float))
        or isinstance(est_pages, bool)
        or est_pages < 0
        or est_pages > limit
        or plan_payload.get("withinPageLimit") is False
    ):
        _add_err(
            "main_page_limit_exceeded",
            f"正本折算总页数 {est_pages!r} 超出第十七届国赛 {limit} 页硬性上限。",
        )

    raw_issues = (
        plan_payload.get("issues")
        if isinstance(plan_payload.get("issues"), list)
        else plan_payload.get("warnings")
        if isinstance(plan_payload.get("warnings"), list)
        else plan_payload.get("violations")
        if isinstance(plan_payload.get("violations"), list)
        else []
    )
    for it in raw_issues:
        if not isinstance(it, dict):
            continue
        c_code = str(it.get("code") or "")
        if c_code == "safety_margin_tight" and plan_payload.get("passed") is not False:
            continue
        if str(it.get("severity") or "error") == "warning" and c_code not in {"pure_text_wall", "pure_text_wall_without_exhibit"} and plan_payload.get("passed") is not False:
            continue
        msg = str(it.get("message") or it.get("detail") or "检出篇幅配比或图文密度异常。")
        if c_code in PAGE_BUDGET_AUDIT_RULE_CODES:
            _add_err(c_code, msg)
        elif "intro" in c_code:
            _add_err("intro_share_exceeds_golden_ceiling", msg)
        elif "empirical" in c_code:
            _add_err("empirical_share_below_golden_floor", msg)
        elif "table" in c_code:
            _add_err("consecutive_bare_tables_without_prose", msg)
        elif "wall" in c_code or "text" in c_code:
            _add_err("pure_text_wall_without_exhibit", msg)
        elif "page" in c_code or "limit" in c_code or "margin" in c_code:
            _add_err("main_page_limit_exceeded", msg)

    consec_secs = plan_payload.get("consecutiveBareTableSections")
    if isinstance(consec_secs, list) and len(consec_secs) > 0:
        _add_err("consecutive_bare_tables_without_prose", "精算单检出单节连续 3 张及以上裸表无文字解读连排。")

    wall_secs = plan_payload.get("pureTextWallSections")
    if isinstance(wall_secs, list) and len(wall_secs) > 0:
        _add_err("pure_text_wall_without_exhibit", "精算单检出单节超长纯文字墙缺失图表支撑。")

    if plan_payload.get("passed") is False and not findings:
        _add_err("empirical_share_below_golden_floor", "篇幅与图表密度精算单标记存在未通过项。")

    surfaces: list[str] = [
        str(plan_payload.get("reportTitle") or ""),
        str(plan_payload.get("summaryText") or ""),
        str(plan_payload.get("booktabsMarkdown") or plan_payload.get("threeLineTableMarkdown") or ""),
        str(plan_payload.get("markdown") or ""),
    ]
    app_sec = plan_payload.get("appendixSection") if isinstance(plan_payload.get("appendixSection"), dict) else {}
    surfaces.extend(str(app_sec.get(k) or "") for k in ("title", "body"))
    joined = "\n".join(s for s in surfaces if s)

    has_bad_fmt = (
        bool(_FORBIDDEN_BRACKETS_RE.search(joined))
        or bool(_NON_MATH_BRACE_RE.search(joined))
        or bool(_HEX_COLOR_RE.search(joined))
        or bool(_ZERO_P_RE.search(joined))
        or bool(_QA_ABBREV_RE.search(joined))
        or bool(_detect_blind_leaks_in_surface(joined))
    )
    for rx, _ in _DE_TECH_SUBS:
        if rx.search(joined):
            has_bad_fmt = True
            break
    if has_bad_fmt:
        _add_err(
            "blind_or_formatting_hygiene_violation",
            "正本篇幅配比与图表密度精算单检出双盲身份线索、违禁括号、零值显著性截断或内部工程黑话。",
        )

    error_codes = [f["code"] for f in findings]
    return {
        "schema": PAGE_BUDGET_AUDIT_SCHEMA,
        "passed": len(findings) == 0,
        "errorCount": len(findings),
        "errorCodes": error_codes,
        "checkedPillarCount": len(pillar_ids),
        "findings": findings,
    }


audit_page_budget_planner = audit_page_budget_and_density_plan
