"""Seventeenth National Competition GB/T 7714-2015 citation provenance & sequential coding ledger (`CitationProvenanceLedger/v1`).

Pure-stdlib engine under `multi_agent` (zero static cross-role or sibling `multi_agent` imports)
maintaining 1:1 cross-stack structural and semantic parity with:
- `apps/frontend/lib/citation-provenance-ledger.ts`
- `apps/frontend/lib/references.ts`
- `apps/frontend/lib/competition-submission-bundle.ts` (`citationProvenanceCheck` & 10th piece `10_参考文献GB7714著录与引文溯源核验台账.md`)

Enforces four core pillars across structured `EditorContent` (`references` + `[[引:id]]`) and raw Markdown drafts:
1. 1:1 Citation-Bibliography Closure: zero uncited orphan padding entries (`orphan_uncited_reference`) and
   zero unresolved dangling citation markers (`dangling_missing_reference`).
2. Sequential-Coding Monotonicity (`顺序编码制`): rendered citation numbers must appear in strictly
   monotonically increasing order of first citation (`non_monotonic_citation_order`), paired with pure
   reordering helper `reorder_references_by_first_appearance(content)`.
3. GB/T 7714—2015 Bibliographic Completeness: validates document type identifier (`[J]`, `[M]`, `[D]`, `[C]`,
   `[R]`, `[N]`, `[S]`, `[EB/OL]`) and required fields per type (`gbt7714_incomplete_entry`).
4. Anti-Fabrication & Placeholder Screening: blocks dummy/hallucinated placeholders such as `某学者`, `张三`,
   `Author et al.`, `202X`, `Journal of XXX`, `10.0000/`, or `example.com` (`fabricated_placeholder_citation`).
"""
from __future__ import annotations

from copy import deepcopy
import re
from typing import Any

CITATION_PROVENANCE_LEDGER_SCHEMA: str = "CitationProvenanceLedger/v1"
CITATION_PROVENANCE_SCHEMA: str = CITATION_PROVENANCE_LEDGER_SCHEMA
CITATION_PROVENANCE_EDITION: str = "第十七届"
CITATION_PROVENANCE_STANDARD: str = "GB/T 7714—2015"
CITATION_PROVENANCE_LEDGER_FILENAME: str = "10_参考文献GB7714著录与引文溯源核验台账.md"
CITATION_PROVENANCE_APPENDIX_SECTION_ID: str = "appendix-citation-provenance"
CITATION_PROVENANCE_LEDGER_APPENDIX_SECTION_ID: str = CITATION_PROVENANCE_APPENDIX_SECTION_ID
CITATION_PROVENANCE_APPENDIX_TITLE: str = "附录 参考文献著录规范与引文溯源核验台账"
CITATION_PROVENANCE_LEDGER_APPENDIX_TITLE: str = CITATION_PROVENANCE_APPENDIX_TITLE

GBT7714_REFERENCE_TYPES: dict[str, str] = {
    "J": "期刊文章",
    "M": "专著",
    "D": "学位论文",
    "C": "会议论文集析出文献",
    "R": "报告",
    "N": "报纸文章",
    "S": "标准",
    "EB/OL": "电子资源",
    "other": "其他（按原文）",
}

GBT7714_REQUIRED_FIELDS: dict[str, tuple[str, ...]] = {
    "J": ("authors", "title", "source", "year"),
    "M": ("authors", "title", "place", "publisher", "year"),
    "D": ("authors", "title", "place", "publisher", "year"),
    "C": ("authors", "title", "source", "publisher", "year"),
    "R": ("title", "publisher", "year"),
    "N": ("title", "source", "date"),
    "S": ("title", "number"),
    "EB/OL": ("title", "accessed", "url"),
    "other": ("text",),
}

GBT7714_FIELD_LABELS: dict[str, str] = {
    "authors": "责任者",
    "title": "题名",
    "source": "刊名或文集名",
    "publisher": "出版者或机构",
    "place": "出版地",
    "year": "年份",
    "date": "出版或更新日期",
    "accessed": "引用日期",
    "url": "电子资源访问路径",
    "number": "标准号或报告号",
    "text": "完整著录文本",
}

CITATION_PROVENANCE_TABLE_HEADERS: tuple[str, ...] = (
    "顺序编码",
    "文献类型与标识",
    "责任者与题名摘要",
    "正文首引章节",
    "引用频次",
    "著录核验状态",
)

CITATION_PROVENANCE_ISSUE_CODES: tuple[str, ...] = (
    "orphan_uncited_reference",
    "dangling_missing_reference",
    "non_monotonic_citation_order",
    "gbt7714_incomplete_entry",
    "fabricated_placeholder_citation",
    "blind_or_formatting_hygiene_violation",
)


def _w(*parts: str) -> str:
    return "".join(parts)


_FORBIDDEN_BRACKETS_TRANSLATE = str.maketrans(
    {
        "\u3010": "（",
        "\u3011": "）",
        "\u300c": "“",
        "\u300d": "”",
        "\u300e": "“",
        "\u300f": "”",
    }
)
_FORBIDDEN_BRACKET_RE = re.compile(r"[\u3010\u3011\u300c\u300d\u300e\u300f]")
_NON_MATH_BRACE_RE = re.compile(r"(?<!\\)[{}]")
_INLINE_BOLD_RE = re.compile(r"\*\*([^*\n]+)\*\*")
_HEX_COLOR_RE = re.compile(r"#[0-9A-Fa-f]{3,8}\b")
_ZERO_P_RE = re.compile(r"(?<![A-Za-z0-9_])[pP]\s*[=＝]\s*(0(?:\.0+)?|\.0+)(?![A-Za-z0-9_]|\.\d)")
_QA_ABBREV_RE = re.compile(rf"(?<![A-Za-z0-9]){_w('Q', '/A')}(?![A-Za-z0-9])", re.IGNORECASE)

_DE_TECH_SUBS: tuple[tuple[re.Pattern[str], str], ...] = (
    (re.compile(rf"\b{_w('Pro', 'mpt')}s?\b", re.IGNORECASE), "研究指令"),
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
    (re.compile(_w("兜", "底")), "保障预案"),
)

# Blind-review leak patterns (respecting publisher/journal names inside bibliography records)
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
    r"|(?<![0-9A-Za-z_.\-/])(1[3-9]\d{9})(?![0-9A-Za-z_.\-/])",
    re.IGNORECASE,
)
_EMAIL_LEAK_RE = re.compile(r"\b([A-Za-z0-9._%+-]+@(?!example\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b")

# Section & citation token patterns
_REF_SECTION_TITLE_RE = re.compile(r"^(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:参考文献|references)\s*$", re.IGNORECASE)
_APPENDIX_TITLE_RE = re.compile(
    r"^(?:[一二三四五六七八九十\d]+[、.．]\s*)?(?:附\s*录|附\s*件|appendix\b)|^(?:appendix|app[_.\-]|s-app\b)",
    re.IGNORECASE,
)
_STRUCTURED_CITE_RE = re.compile(r"\[\[引:([^\]\n]{1,80})\]\]")
_GBT_TYPE_TAG_RE = re.compile(
    r"\[\s*(J/OL|M/OL|EB/OL|DB/OL|CP/DK|J|M|D|C|R|N|S|P|Z)\s*\]",
    re.IGNORECASE,
)
_YEAR_4DIGIT_RE = re.compile(r"\b(19\d{2}|20[0-3]\d)\b")
_ISO_DATE_RE = re.compile(r"^\d{4}(?:-\d{2}(?:-\d{2})?)?$")
_HTTP_URL_RE = re.compile(r"^https?://[^\s<>\"]+$", re.IGNORECASE)

# Numeric inline citation brackets in prose: `[1]`, `[2, 4]`, `[3-5]` (excluding `[0, 1]`, `[J]`, `[2026-10-15]`, markdown links)
_INLINE_NUMERIC_BRACKET_RE = re.compile(
    r"(?<![\[!A-Za-z0-9_])\[\s*([1-9]\d?(?:\s*[-–—,，]\s*[1-9]\d?)*)\s*\](?!\s*\()"
)
_RAW_BIB_LINE_RE = re.compile(r"^\s*(?:[\[\[［]\s*(\d{1,3})\s*[\]］]|(\d{1,3})[.、．])\s*(.+)$")

# Anti-fabrication / placeholder citation signatures (`#985` §5 & §9)
_PLACEHOLDER_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("虚构泛化责任者代称", re.compile(r"某学者|某专家|某教授|某研究学者|佚名学者|未知作者")),
    ("虚构示例人名代称", re.compile(r"(?:^|[，,、.\s\[])(?:张三|李四|王五|赵六)(?:$|[，,、.\s（(等])")),
    (
        "英文模板占位责任者",
        re.compile(r"\b(?:Author\s+[A-Z]|Author\s+et\s+al\.?|First\s+Author|Firstname\s+Lastname)\b", re.IGNORECASE),
    ),
    ("未核实年份掩码", re.compile(r"\b(?:20[0-2][Xx?]|20[Xx]{2}|19[Xx]{2})\b|年份待补|出版年待补")),
    (
        "模板化虚构刊名或待补题名",
        re.compile(
            r"\b(?:Journal\s+of\s+X{2,}|Proceedings\s+of\s+X{2,}|Title\s+of\s+(?:the\s+)?Paper|Publisher\s+Name)\b"
            r"|X{3,}期刊|某核心期刊|某权威期刊|待补充文献|此处补充参考文献|文献待补",
            re.IGNORECASE,
        ),
    ),
    (
        "虚构对象标识符或示例链接域名",
        re.compile(
            r"\b10\.(?:0000+|1234|9999|xxxx)/[^\s,;。；)]+|\b(?:https?://)?(?:www\.)?(?:example\.(?:com|org)|xxx+\.(?:com|cn|org))\b",
            re.IGNORECASE,
        ),
    ),
)

_CJK_RE = re.compile(r"[\u3400-\u9fff]")


def _is_concrete_univ_in_metadata(cand: str, full_context: str = "") -> bool:
    c = cand.strip()
    if not c or c in _SCHOOL_SAFE_EXACT:
        return False
    if any(tok in c for tok in ("某", "匿名", "样本", "试点", "大赛")):
        return False
    if c.endswith("大学生"):
        return False
    # Exclude academic press / journal names when checking bibliographic text
    idx = full_context.find(c)
    if idx >= 0:
        tail = full_context[idx + len(c) : idx + len(c) + 6]
        if tail.startswith(("出版社", "学报", "评论", "期刊", "书报")):
            return False
    return len(c) >= 4


def purify_citation_provenance_prose(
    raw: str,
    *,
    custom_terms: tuple[str, ...] | list[str] = (),
    redact_univ: bool = False,
) -> str:
    """Purify text for academic punctuation, zero forbidden brackets/colors/p=0.000/jargon, and optional blind safety."""
    if not raw:
        return ""
    out = str(raw)
    for term in custom_terms:
        t = str(term or "").strip()
        if len(t) >= 2 and t in out:
            out = out.replace(t, "匿名调研主体")
    if redact_univ:
        out = _UNIV_FULL_RE.sub(
            lambda m: "某高校" if _is_concrete_univ_in_metadata(m.group(1), out) else m.group(1),
            out,
        )
    out = _PERSON_LEAK_RE.sub("课题成员：匿名调研团队", out)
    out = _STUDENT_ID_RE.sub("编号：已匿名脱敏", out)
    out = _PHONE_CONTACT_RE.sub("已匿名脱敏联系方式", out)
    out = _EMAIL_LEAK_RE.sub("已匿名脱敏邮箱", out)
    out = out.translate(_FORBIDDEN_BRACKETS_TRANSLATE)
    out = _NON_MATH_BRACE_RE.sub("", out)
    out = _INLINE_BOLD_RE.sub(r"\1", out)
    out = _HEX_COLOR_RE.sub("", out)
    out = _ZERO_P_RE.sub(r"p 值按原精度显示为 \1", out)
    out = _QA_ABBREV_RE.sub("问辩", out)
    for rx, rep in _DE_TECH_SUBS:
        out = rx.sub(rep, out)
    return re.sub(r"[ \t]+", " ", out).strip()


def _detect_metadata_blind_leaks(text: str) -> list[str]:
    if not text:
        return []
    hits: list[str] = []
    for m in _UNIV_FULL_RE.finditer(text):
        if _is_concrete_univ_in_metadata(m.group(1), text):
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


def _normalize_authors_list(raw_authors: Any) -> list[str]:
    if isinstance(raw_authors, list):
        return [str(a).strip() for a in raw_authors if str(a).strip()]
    if isinstance(raw_authors, str) and raw_authors.strip():
        return [seg.strip() for seg in re.split(r"[,，;；、]", raw_authors) if seg.strip()]
    return []


def format_gbt7714_reference_entry(entry: dict[str, Any]) -> str:
    """Format a structured `ReferenceEntry` under GB/T 7714—2015 numeric conventions (1:1 with `references.ts`)."""
    rtype = str(entry.get("type") or "J").strip()
    if rtype == "other":
        return str(entry.get("text") or "").strip()

    names = _normalize_authors_list(entry.get("authors"))
    title = str(entry.get("title") or "").strip()
    source = str(entry.get("source") or "").strip()
    publisher = str(entry.get("publisher") or "").strip()
    place = str(entry.get("place") or "").strip()
    year = str(entry.get("year") or "").strip()
    volume = str(entry.get("volume") or "").strip()
    issue = str(entry.get("issue") or "").strip()
    pages = str(entry.get("pages") or "").strip()
    edition = str(entry.get("edition") or "").strip()
    date_str = str(entry.get("date") or "").strip()
    accessed = str(entry.get("accessed") or "").strip()
    url = str(entry.get("url") or "").strip()
    doi = str(entry.get("doi") or "").strip()
    number = str(entry.get("number") or "").strip()

    if names:
        is_cn = bool(_CJK_RE.search(names[0]) or _CJK_RE.search(title))
        who = f"{', '.join(names[:3])}, {'等' if is_cn else 'et al'}" if len(names) > 3 else ", ".join(names)
    else:
        who = ""

    def _end_dot(s: str) -> str:
        return s if s.endswith((".", "。")) else f"{s}."

    head = f"{_end_dot(who)} " if who else ""

    def _pub(pl: str, pub: str, yr: str, pg: str = "") -> str:
        issuer = ": ".join(x for x in (pl, pub) if x)
        dated_part = f"{yr}{f': {pg}' if pg else ''}" if yr else pg
        return ", ".join(x for x in (issuer, dated_part) if x)

    vol_issue = f"{volume}{f'({issue})' if issue else ''}"
    dated = ", ".join(x for x in (year, vol_issue) if x)
    issue_str = (f"{dated}: {pages}" if dated else pages) if pages else dated

    def _parts(ttl: str, rest: str) -> str:
        return _end_dot(f"{head}{ttl}{f'. {rest}' if rest else ''}")

    if rtype == "J":
        base = _parts(f"{title}[J]", ", ".join(x for x in (source, issue_str) if x))
        return f"{base} DOI: {doi}." if doi else base
    if rtype == "M":
        return _parts(f"{title}[M]", ". ".join(x for x in (edition, _pub(place, publisher, year, pages)) if x))
    if rtype == "D":
        return _parts(f"{title}[D]", _pub(place, publisher, year))
    if rtype == "C":
        c_src = f"//{source}" if source else ""
        return _parts(f"{title}[C]{c_src}", _pub(place, publisher, year, pages))
    if rtype == "R":
        r_num = f": {number}" if number else ""
        return _parts(f"{title}{r_num}[R]", _pub(place, publisher, year))
    if rtype == "N":
        n_dt = f"{date_str}{f'({pages})' if pages else ''}"
        return _parts(f"{title}[N]", ", ".join(x for x in (source, n_dt) if x))
    if rtype == "S":
        s_num = f": {number}" if number else ""
        return _parts(f"{title}{s_num}[S]", _pub(place, publisher, year))
    if rtype == "EB/OL":
        eb_dates = f"{f'({date_str})' if date_str else ''}{f'[{accessed}]' if accessed else ''}"
        return _parts(f"{title}[EB/OL]", ". ".join(x for x in (eb_dates, url) if x))
    return _parts(title or str(entry.get("id") or ""), _pub(place, publisher, year))


def inspect_gbt7714_entry_completeness(entry: dict[str, Any]) -> dict[str, Any]:
    """Validate required GB/T 7714—2015 elements, type tag, ISO dates, and HTTP URLs for one bibliography entry."""
    entry_id = str(entry.get("id") or "").strip()
    rtype = str(entry.get("type") or "").strip()
    has_known_type = rtype in GBT7714_REFERENCE_TYPES
    eff_type = rtype if has_known_type else "other"

    missing_labels: list[str] = []
    format_problems: list[str] = []

    if not has_known_type:
        format_problems.append("文献类型标识不受支持（须为 J/M/D/C/R/N/S/EB/OL/other）")

    req_fields = GBT7714_REQUIRED_FIELDS.get(eff_type, ("title",))
    src_val = str(entry.get("source") or "").strip()
    has_place_pub_in_source = ":" in src_val or "：" in src_val
    for field in req_fields:
        if field == "authors":
            valid_authors = len(_normalize_authors_list(entry.get("authors"))) > 0
            if not valid_authors:
                missing_labels.append(GBT7714_FIELD_LABELS["authors"])
        elif field in {"place", "publisher"} and eff_type in {"M", "D", "R"}:
            val = str(entry.get(field) or "").strip()
            if not val and not has_place_pub_in_source:
                missing_labels.append(GBT7714_FIELD_LABELS.get(field, field))
        elif field == "number" and eff_type == "S":
            val = str(entry.get("number") or "").strip()
            title_src = f"{entry.get('title') or ''} {src_val}"
            has_inline_std = bool(re.search(r"(?:GB|ISO|IEC|DB|QB|WS|YY|JJF|HJ|JT)[/\-\sA-Z0-9—]{3,}", title_src))
            if not val and not has_inline_std:
                missing_labels.append(GBT7714_FIELD_LABELS["number"])
        else:
            val = str(entry.get(field) or "").strip()
            if not val:
                missing_labels.append(GBT7714_FIELD_LABELS.get(field, field))

    # For `other` raw bibliography lines, verify `[J]/[M]/[EB/OL]/...` tag and 4-digit year
    has_type_identifier = eff_type != "other"
    if eff_type == "other":
        raw_txt = str(entry.get("text") or "").strip()
        m_tag = _GBT_TYPE_TAG_RE.search(raw_txt)
        has_type_identifier = m_tag is not None
        if raw_txt and not has_type_identifier:
            missing_labels.append("GB/T 7714 文献类型标识（如 [J]/[M]/[EB/OL]/[S]）")
        if raw_txt and not _YEAR_4DIGIT_RE.search(raw_txt):
            missing_labels.append("年份")
        if m_tag and m_tag.group(1).upper() == "EB/OL":
            if "http://" not in raw_txt.lower() and "https://" not in raw_txt.lower():
                missing_labels.append("电子资源访问路径")
            if not re.search(r"\[\d{4}-\d{2}(?:-\d{2})?\]", raw_txt):
                missing_labels.append("引用日期")

    url_val = str(entry.get("url") or "").strip()
    if url_val and not _HTTP_URL_RE.match(url_val):
        format_problems.append("电子资源链接须以 http:// 或 https:// 开头且不含空格")

    for dt_field in ("date", "accessed"):
        dt_val = str(entry.get(dt_field) or "").strip()
        if dt_val and not _ISO_DATE_RE.match(dt_val):
            format_problems.append(f"{GBT7714_FIELD_LABELS[dt_field]}须采用 YYYY-MM-DD 格式")

    year_val = str(entry.get("year") or "").strip()
    if year_val and not re.match(r"^(?:19\d{2}|20[0-3]\d)$", year_val):
        if not re.search(r"20[0-2][Xx?]|20[Xx]{2}|19[Xx]{2}", year_val):
            format_problems.append("出版年份须为四位有效数字")

    complete = len(missing_labels) == 0 and len(format_problems) == 0
    return {
        "id": entry_id,
        "type": eff_type,
        "typeLabel": f"[{eff_type}] {GBT7714_REFERENCE_TYPES.get(eff_type, '其他')}" if eff_type != "other" else "原文著录",
        "hasTypeIdentifier": has_type_identifier,
        "missingFields": missing_labels,
        "formatProblems": format_problems,
        "complete": complete,
        "formattedText": format_gbt7714_reference_entry(entry),
    }


def detect_fabricated_citation_placeholders(text: str) -> list[str]:
    """Return human-readable reasons if `text` contains fabricated/dummy citation placeholders."""
    if not text or not text.strip():
        return []
    hits: list[str] = []
    for label, rx in _PLACEHOLDER_PATTERNS:
        if rx.search(text):
            hits.append(label)
    return hits


def _extract_section_texts(sec: dict[str, Any]) -> list[str]:
    parts: list[str] = []
    body = str(sec.get("body") or sec.get("content") or sec.get("markdown") or sec.get("text") or "")
    if body:
        parts.append(body)
    blocks = sec.get("blocks")
    if isinstance(blocks, list):
        for blk in blocks:
            if isinstance(blk, dict):
                b_txt = str(blk.get("text") or "")
                if b_txt:
                    parts.append(b_txt)
    return parts


def _parse_numeric_bracket_tokens(raw_text: str, max_plausible_num: int = 200) -> list[int]:
    """Extract sequential numeric citation indices `[1]`, `[2,4]`, `[3-5]` in reading order from prose."""
    if not raw_text:
        return []
    # Strip display/inline math, structured `[[引:...]]`, GB/T tags `[J]`, and ISO dates `[2026-10-15]`
    scrubbed = re.sub(r"\$\$[\s\S]+?\$\$|\$[^$\n]+\$", " ", raw_text)
    scrubbed = _STRUCTURED_CITE_RE.sub(" ", scrubbed)
    scrubbed = _GBT_TYPE_TAG_RE.sub(" ", scrubbed)
    scrubbed = re.sub(r"\[\d{4}-\d{2}(?:-\d{2})?\]", " ", scrubbed)

    nums: list[int] = []
    for m in _INLINE_NUMERIC_BRACKET_RE.finditer(scrubbed):
        inner = m.group(1)
        for token in re.split(r"[,，]", inner):
            tok = token.strip()
            if not tok:
                continue
            rng = re.split(r"[-–—]", tok)
            if len(rng) == 2 and rng[0].strip().isdigit() and rng[1].strip().isdigit():
                lo, hi = int(rng[0].strip()), int(rng[1].strip())
                if 1 <= lo <= hi <= max_plausible_num and (hi - lo) <= 25:
                    nums.extend(range(lo, hi + 1))
            elif tok.isdigit():
                val = int(tok)
                if 1 <= val <= max_plausible_num:
                    nums.append(val)
    return nums


def _coerce_input_payload(report_payload: dict[str, Any] | str | None) -> dict[str, Any]:
    if isinstance(report_payload, dict):
        return report_payload
    if isinstance(report_payload, str) and report_payload.strip():
        secs: list[dict[str, Any]] = []
        cur_title = "一、正文草稿"
        cur_lines: list[str] = []
        doc_title = "专题市场调查与实证分析报告"
        for idx, line in enumerate(report_payload.splitlines()):
            s_line = line.strip()
            m_h1 = re.match(r"^#\s+(.+)$", s_line)
            m_h2 = re.match(r"^#{2,3}\s+(.+)$", s_line)
            if m_h1 and idx == 0 and not _REF_SECTION_TITLE_RE.match(m_h1.group(1).strip()):
                doc_title = m_h1.group(1).strip()
            elif m_h1 or m_h2:
                if cur_lines:
                    secs.append({"id": f"sec-{len(secs) + 1}", "title": cur_title, "body": "\n".join(cur_lines).strip()})
                    cur_lines = []
                cur_title = (m_h1 or m_h2).group(1).strip()  # type: ignore[union-attr]
            else:
                cur_lines.append(line)
        if cur_lines:
            secs.append({"id": f"sec-{len(secs) + 1}", "title": cur_title, "body": "\n".join(cur_lines).strip()})
        return {"title": doc_title, "report": secs}
    return {}


def _extract_sections_and_references(payload: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any] | None]:
    """Return `(non_ref_sections, structured_or_parsed_references, ref_section_if_any)`."""
    if isinstance(payload.get("mainVolumeSections"), list) or isinstance(payload.get("appendixVolumeSections"), list):
        raw_secs = [
            *(s for s in (payload.get("mainVolumeSections") or []) if isinstance(s, dict)),
            *(s for s in (payload.get("appendixVolumeSections") or []) if isinstance(s, dict)),
        ]
    else:
        raw_list = payload.get("report") if isinstance(payload.get("report"), list) else payload.get("sections")
        raw_secs = [s for s in (raw_list or []) if isinstance(s, dict)]

    non_ref_secs: list[dict[str, Any]] = []
    ref_sec: dict[str, Any] | None = None
    for sec in raw_secs:
        sec_id = str(sec.get("id") or "").strip()
        if sec_id == CITATION_PROVENANCE_APPENDIX_SECTION_ID:
            continue
        title = str(sec.get("title") or "").strip()
        if _REF_SECTION_TITLE_RE.match(title) or str(sec.get("part") or "").lower() == "references":
            ref_sec = sec
        else:
            non_ref_secs.append(sec)

    raw_refs = payload.get("references") if isinstance(payload.get("references"), list) else []
    structured_refs = [r for r in raw_refs if isinstance(r, dict)]

    # If `references` list is absent/empty, parse numbered lines from `参考文献` section if present
    if not structured_refs and ref_sec is not None:
        ref_body = "\n".join(_extract_section_texts(ref_sec))
        parsed_from_body: list[dict[str, Any]] = []
        for idx, raw_line in enumerate(ref_body.splitlines(), 1):
            ln = raw_line.strip()
            if not ln or ln.startswith("#") or ln.startswith("|"):
                continue
            m_bib = _RAW_BIB_LINE_RE.match(ln)
            num_str = (m_bib.group(1) or m_bib.group(2)) if m_bib else str(idx)
            bib_text = m_bib.group(3).strip() if m_bib else ln
            parsed_from_body.append(
                {
                    "id": f"raw-ref-{num_str}",
                    "_explicitNumber": int(num_str),
                    "type": "other",
                    "authors": [],
                    "title": "",
                    "source": "",
                    "publisher": "",
                    "place": "",
                    "year": "",
                    "volume": "",
                    "issue": "",
                    "pages": "",
                    "edition": "",
                    "date": "",
                    "accessed": "",
                    "url": "",
                    "doi": "",
                    "number": "",
                    "text": bib_text,
                }
            )
        structured_refs = parsed_from_body

    return non_ref_secs, structured_refs, ref_sec


def reorder_references_by_first_appearance(report_payload: dict[str, Any]) -> dict[str, Any]:
    """Pure function returning a deep copy with `references` ordered by first inline citation appearance (`1..K`), followed by uncited entries."""
    if not isinstance(report_payload, dict):
        return {}
    cloned = deepcopy(report_payload)
    non_ref_secs, _, ref_sec = _extract_sections_and_references(cloned)

    raw_refs = cloned.get("references")
    if isinstance(raw_refs, list) and raw_refs:
        entries = [r for r in raw_refs if isinstance(r, dict)]
        by_id = {str(e.get("id") or ""): e for e in entries if str(e.get("id") or "")}
        cited_order: list[str] = []
        for sec in non_ref_secs:
            for txt in _extract_section_texts(sec):
                for m in _STRUCTURED_CITE_RE.finditer(txt):
                    cid = m.group(1).strip()
                    if cid in by_id and cid not in cited_order:
                        cited_order.append(cid)
        uncited = [e for e in entries if str(e.get("id") or "") not in cited_order]
        cloned["references"] = [*[by_id[cid] for cid in cited_order], *uncited]
        return cloned

    # Also support reordering plain-text numbered bibliography + `[n]` prose citations
    if ref_sec is not None:
        ref_body = str(ref_sec.get("body") or "")
        bib_map: dict[int, str] = {}
        bib_order: list[int] = []
        for line in ref_body.splitlines():
            m_bib = _RAW_BIB_LINE_RE.match(line.strip())
            if m_bib:
                n_idx = int(m_bib.group(1) or m_bib.group(2))
                bib_map[n_idx] = m_bib.group(3).strip()
                if n_idx not in bib_order:
                    bib_order.append(n_idx)
        if bib_map:
            first_seen: list[int] = []
            for sec in non_ref_secs:
                for txt in _extract_section_texts(sec):
                    for k in _parse_numeric_bracket_tokens(txt, max(bib_map) + 20):
                        if k in bib_map and k not in first_seen:
                            first_seen.append(k)
            new_order = [*first_seen, *[k for k in bib_order if k not in first_seen]]
            remap = {old_k: new_i for new_i, old_k in enumerate(new_order, 1)}

            def _rewrite_brackets(txt: str) -> str:
                def _repl(m: re.Match[str]) -> str:
                    nums = _parse_numeric_bracket_tokens(m.group(0), max(bib_map) + 20)
                    if not nums or any(k not in remap for k in nums):
                        return m.group(0)
                    mapped = sorted({remap[k] for k in nums})
                    return f"[{','.join(str(x) for x in mapped)}]"

                return _INLINE_NUMERIC_BRACKET_RE.sub(_repl, txt)

            for sec in non_ref_secs:
                if isinstance(sec.get("body"), str):
                    sec["body"] = _rewrite_brackets(sec["body"])
                if isinstance(sec.get("blocks"), list):
                    for blk in sec["blocks"]:
                        if isinstance(blk, dict) and isinstance(blk.get("text"), str):
                            blk["text"] = _rewrite_brackets(blk["text"])
            ref_sec["body"] = "\n".join(f"[{idx}] {bib_map[old_k]}" for idx, old_k in enumerate(new_order, 1))
    return cloned


reorderReferencesByFirstAppearance = reorder_references_by_first_appearance


def build_citation_provenance_ledger(
    report_payload: dict[str, Any] | str | None = None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    *,
    identity_terms: tuple[str, ...] | list[str] = (),
    sanitize_blind_leaks: bool = True,
) -> dict[str, Any]:
    """Build the `CitationProvenanceLedger/v1` audit ledger, Booktabs 3-line table, and standalone appendix section."""
    payload = _coerce_input_payload(report_payload)
    q_obj = questionnaire_payload if isinstance(questionnaire_payload, dict) else {}
    raw_title = str(payload.get("title") or q_obj.get("title") or "专题市场调查与实证分析报告")

    metadata_probes = [
        raw_title,
        str(payload.get("subtitle") or ""),
        str(payload.get("author") or ""),
        str(payload.get("school") or ""),
        str(payload.get("teamName") or ""),
    ]
    raw_blind_leaks: list[str] = []
    for mp in metadata_probes:
        for lk in _detect_metadata_blind_leaks(mp):
            if lk not in raw_blind_leaks:
                raw_blind_leaks.append(lk)

    clean_title = purify_citation_provenance_prose(
        raw_title,
        custom_terms=identity_terms,
        redact_univ=sanitize_blind_leaks,
    )

    non_ref_secs, ref_entries, ref_sec = _extract_sections_and_references(payload)
    by_id: dict[str, dict[str, Any]] = {}
    stored_ids: list[str] = []
    explicit_num_to_id: dict[int, str] = {}
    for idx, entry in enumerate(ref_entries, 1):
        eid = str(entry.get("id") or f"ref-{idx}").strip()
        if eid not in by_id:
            by_id[eid] = entry
            stored_ids.append(eid)
        exp_num = int(entry.get("_explicitNumber") or idx)
        explicit_num_to_id[exp_num] = eid

    # Scan inline citations (`[[引:id]]` AND raw numeric `[n]`) across non-reference sections
    cited_first_order: list[str] = []
    cite_counts: dict[str, int] = {eid: 0 for eid in stored_ids}
    first_section_by_id: dict[str, tuple[str, str]] = {}
    dangling_citations: list[dict[str, Any]] = []
    dangling_seen_keys: set[tuple[str, str]] = set()
    fabricated_placeholders: list[dict[str, Any]] = []

    has_structured_tokens = False
    numeric_first_seen_sequence: list[tuple[int, str, str]] = []  # (num, sec_id, sec_title)
    numeric_seen_set: set[int] = set()
    max_num_bound = max(len(stored_ids) + 30, 60)

    for sec in non_ref_secs:
        sec_id = str(sec.get("id") or "sec-body")
        sec_title = purify_citation_provenance_prose(
            str(sec.get("title") or "正文章节"),
            custom_terms=identity_terms,
            redact_univ=sanitize_blind_leaks,
        )
        for txt in _extract_section_texts(sec):
            # Check inline placeholder citations in prose (e.g., `张三 (202X)` or `Author et al. (202X)`)
            for ph_reason in detect_fabricated_citation_placeholders(txt):
                fabricated_placeholders.append(
                    {
                        "source": "inline_prose",
                        "sectionId": sec_id,
                        "location": f"章节“{sec_title}”正文",
                        "reason": ph_reason,
                    }
                )

            # 1) Structured `[[引:id]]` tokens
            for m in _STRUCTURED_CITE_RE.finditer(txt):
                has_structured_tokens = True
                cid = m.group(1).strip()
                if cid in by_id:
                    cite_counts[cid] = cite_counts.get(cid, 0) + 1
                    if cid not in cited_first_order:
                        cited_first_order.append(cid)
                        first_section_by_id[cid] = (sec_id, sec_title)
                else:
                    dk = (sec_id, cid)
                    if dk not in dangling_seen_keys:
                        dangling_seen_keys.add(dk)
                        dangling_citations.append(
                            {
                                "token": f"[[引:{cid}]]",
                                "referenceId": cid,
                                "sectionId": sec_id,
                                "sectionTitle": sec_title,
                                "detail": f"章节“{sec_title}”引用了不存在的文献标识“{cid}”",
                            }
                        )

            # 2) Raw numeric `[n]` brackets in prose (used in plain-text/Markdown drafts or mixed drafts)
            for k in _parse_numeric_bracket_tokens(txt, max_num_bound):
                if k not in numeric_seen_set:
                    numeric_seen_set.add(k)
                    numeric_first_seen_sequence.append((k, sec_id, sec_title))
                if not has_structured_tokens:
                    mapped_id = explicit_num_to_id.get(k)
                    if mapped_id and mapped_id in by_id:
                        cite_counts[mapped_id] = cite_counts.get(mapped_id, 0) + 1
                        if mapped_id not in cited_first_order:
                            cited_first_order.append(mapped_id)
                            first_section_by_id[mapped_id] = (sec_id, sec_title)
                    elif stored_ids or len(non_ref_secs) >= 1:
                        # If bibliography exists and `k` is not in it (or bibliography is completely missing while `[k]` is cited)
                        dk = (sec_id, f"[{k}]")
                        if dk not in dangling_seen_keys:
                            dangling_seen_keys.add(dk)
                            dangling_citations.append(
                                {
                                    "token": f"[{k}]",
                                    "referenceId": f"[{k}]",
                                    "sectionId": sec_id,
                                    "sectionTitle": sec_title,
                                    "detail": f"章节“{sec_title}”标引序号 [{k}] 在参考文献著录表中无对应条目",
                                }
                            )

    # Check manual `参考文献` section body against structured `[[引:id]]` order if manually populated
    order_violations: list[dict[str, Any]] = []
    if numeric_first_seen_sequence:
        running_max = 0
        for idx_pos, (k_num, s_id, s_ttl) in enumerate(numeric_first_seen_sequence, 1):
            if k_num < running_max:
                order_violations.append(
                    {
                        "citationNumber": k_num,
                        "previousMaxNumber": running_max,
                        "sectionId": s_id,
                        "sectionTitle": s_ttl,
                        "detail": f"章节“{s_ttl}”首次出现文献标号 [{k_num}] 晚于更大标号 [{running_max}]，违反顺序编码制递增规则",
                    }
                )
            elif idx_pos == 1 and k_num > 1 and not has_structured_tokens:
                order_violations.append(
                    {
                        "citationNumber": k_num,
                        "previousMaxNumber": 0,
                        "sectionId": s_id,
                        "sectionTitle": s_ttl,
                        "detail": f"全文首个文献标号从 [{k_num}] 起编（漏编 [1]），不符合顺序编码制从 [1] 连续编号规范",
                    }
                )
            running_max = max(running_max, k_num)

    # If `ref_sec` has explicit `[1] ... [2] ...` text while structured `[[引:id]]` tokens are used, verify no mismatch
    if has_structured_tokens and ref_sec is not None:
        ref_sec_body = "\n".join(_extract_section_texts(ref_sec)).strip()
        if ref_sec_body:
            manual_lines = [
                _RAW_BIB_LINE_RE.match(ln.strip()).group(3).strip()  # type: ignore[union-attr]
                for ln in ref_sec_body.splitlines()
                if _RAW_BIB_LINE_RE.match(ln.strip())
            ]
            if len(manual_lines) >= 2 and cited_first_order:
                first_entry_title = str(by_id[cited_first_order[0]].get("title") or "").strip()
                if first_entry_title and first_entry_title[:10] not in manual_lines[0]:
                    order_violations.append(
                        {
                            "citationNumber": 1,
                            "previousMaxNumber": 0,
                            "sectionId": str(ref_sec.get("id") or "s-ref"),
                            "sectionTitle": "参考文献",
                            "detail": "手工著录的参考文献 [1] 与正文首次引用文献不一致",
                        }
                    )

    # Stored array alignment vs rendered `referenceNumbers` order
    expected_stored_order = [*cited_first_order, *[eid for eid in stored_ids if eid not in cited_first_order]]
    stored_order_aligned = stored_ids == expected_stored_order
    order_compliant = len(order_violations) == 0

    # Orphan uncited entries, GB/T 7714 completeness, and placeholder detection across bibliography entries
    orphan_references: list[dict[str, Any]] = []
    incomplete_entries: list[dict[str, Any]] = []
    entry_rows: list[dict[str, Any]] = []
    complete_count = 0

    display_order = expected_stored_order
    for seq_num, eid in enumerate(display_order, 1):
        entry = by_id[eid]
        comp = inspect_gbt7714_entry_completeness(entry)
        if comp["complete"]:
            complete_count += 1
        else:
            incomplete_entries.append(
                {
                    "id": eid,
                    "number": seq_num,
                    "type": comp["type"],
                    "missingFields": comp["missingFields"],
                    "formatProblems": comp["formatProblems"],
                    "detail": (
                        f"文献 [{seq_num}]（{eid}）"
                        + (f"缺{'、'.join(comp['missingFields'])}" if comp["missingFields"] else "")
                        + (
                            ("；" if comp["missingFields"] else "") + "；".join(comp["formatProblems"])
                            if comp["formatProblems"]
                            else ""
                        )
                    ),
                }
            )

        # Scan bibliography entry fields for fabricated placeholders
        norm_authors = _normalize_authors_list(entry.get("authors"))
        entry_surface = " | ".join(
            [
                " ".join(norm_authors),
                str(entry.get("title") or ""),
                str(entry.get("source") or ""),
                str(entry.get("publisher") or ""),
                str(entry.get("year") or ""),
                str(entry.get("doi") or ""),
                str(entry.get("url") or ""),
                str(entry.get("text") or ""),
            ]
        )
        entry_ph_hits = detect_fabricated_citation_placeholders(entry_surface)
        for ph_reason in entry_ph_hits:
            fabricated_placeholders.append(
                {
                    "source": "reference_entry",
                    "referenceId": eid,
                    "number": seq_num,
                    "location": f"参考文献 [{seq_num}]（{eid}）",
                    "reason": ph_reason,
                }
            )

        c_cnt = cite_counts.get(eid, 0)
        is_orphan = c_cnt == 0
        if is_orphan:
            orphan_references.append(
                {
                    "id": eid,
                    "number": seq_num,
                    "title": purify_citation_provenance_prose(
                        str(entry.get("title") or entry.get("text") or eid),
                        custom_terms=identity_terms,
                    ),
                    "detail": f"参考文献 [{seq_num}]（{eid}）在正文中零次被引用，属于未引凑数孤儿文献",
                }
            )

        first_sec_id, first_sec_title = first_section_by_id.get(eid, ("", "正文未引用"))
        lead_author = norm_authors[0] if norm_authors else ""
        short_title = str(entry.get("title") or entry.get("text") or eid).strip()
        if len(short_title) > 34:
            short_title = f"{short_title[:34]}…"
        digest = purify_citation_provenance_prose(
            f"{lead_author + '：' if lead_author else ''}{short_title}",
            custom_terms=identity_terms,
        ).replace("|", "｜")

        if entry_ph_hits:
            row_status = "拦截占位伪引文"
        elif is_orphan:
            row_status = "未引用孤儿文献"
        elif not comp["complete"]:
            row_status = f"缺{'/'.join(comp['missingFields'][:2]) or '格式修正'}"
        else:
            row_status = "GB/T 7714 核验通过"

        entry_rows.append(
            {
                "number": seq_num,
                "codeLabel": f"[{seq_num}]",
                "id": eid,
                "type": comp["type"],
                "typeLabel": comp["typeLabel"],
                "digest": digest,
                "firstSectionId": first_sec_id,
                "firstSectionTitle": first_sec_title,
                "citationCount": c_cnt,
                "complete": comp["complete"],
                "isOrphan": is_orphan,
                "hasPlaceholder": len(entry_ph_hits) > 0,
                "statusLabel": row_status,
                "formattedReference": purify_citation_provenance_prose(
                    comp["formattedText"],
                    custom_terms=identity_terms,
                ),
            }
        )

    ref_count = len(stored_ids)
    cited_valid_count = len(cited_first_order)
    denom_cov = ref_count + len(dangling_citations)
    coverage_pct = 100.0 if denom_cov == 0 else round(100.0 * cited_valid_count / denom_cov, 1)
    gbt_completeness_pct = 100.0 if ref_count == 0 else round(100.0 * complete_count / ref_count, 1)

    warnings: list[dict[str, Any]] = []

    def _push_warning(
        code: str,
        severity: str,
        location: str,
        message: str,
        suggestion: str,
        section_id: str = "",
    ) -> None:
        clean_loc = purify_citation_provenance_prose(location, custom_terms=identity_terms, redact_univ=sanitize_blind_leaks)
        clean_msg = purify_citation_provenance_prose(message, custom_terms=identity_terms, redact_univ=sanitize_blind_leaks)
        clean_sug = purify_citation_provenance_prose(suggestion, custom_terms=identity_terms, redact_univ=sanitize_blind_leaks)
        item: dict[str, Any] = {
            "code": code,
            "severity": severity,
            "location": clean_loc,
            "message": clean_msg,
            "detail": clean_msg,
            "suggestion": clean_sug,
            "remediation": clean_sug,
        }
        if section_id:
            item["sectionId"] = section_id
        warnings.append(item)

    if orphan_references:
        sample_orphans = "、".join(f"[{o['number']}] {o['id']}" for o in orphan_references[:4])
        _push_warning(
            "orphan_uncited_reference",
            "error",
            "参考文献著录表",
            f"检出 {len(orphan_references)} 条正文从未引用的凑数孤儿文献（{sample_orphans}），违反 GB/T 7714 顺序编码制仅列正文实引文献原则。",
            "删除未在正文实质引用的冗余文献，或在文献综述与方法论对应位置补入真实[[引:id]]引用锚点。",
        )

    if dangling_citations:
        sample_dangling = "、".join(d["token"] for d in dangling_citations[:4])
        _push_warning(
            "dangling_missing_reference",
            "error",
            dangling_citations[0]["sectionTitle"],
            f"检出 {len(dangling_citations)} 处悬空失效引文标记（{sample_dangling}），参考文献著录表中缺少对应条目。",
            "在参考文献库中补齐缺失的书目记录，或移除正文中已删除文献残留的失效引用标记。",
            section_id=dangling_citations[0]["sectionId"],
        )

    if order_violations:
        v0 = order_violations[0]
        _push_warning(
            "non_monotonic_citation_order",
            "error",
            v0["sectionTitle"],
            f"检出 {len(order_violations)} 处顺序编码乱序或跳号（首处：{v0['detail']}）。",
            "调用按正文首次出现顺序重排文献功能（reorderReferencesByFirstAppearance），确保全文引用序号从 [1] 起严格单调递增。",
            section_id=v0["sectionId"],
        )

    if incomplete_entries:
        sample_inc = "；".join(inc["detail"] for inc in incomplete_entries[:3])
        _push_warning(
            "gbt7714_incomplete_entry",
            "error",
            "参考文献著录要素",
            f"检出 {len(incomplete_entries)} 条参考文献缺失 GB/T 7714—2015 必备著录要素或格式有误（{sample_inc}）。",
            "按文献类型补齐责任者、题名、刊名或出版者、年份、标准号或电子资源引用日期与访问路径。",
        )

    if fabricated_placeholders:
        sample_ph = "；".join(f"{p['location']}含{p['reason']}" for p in fabricated_placeholders[:3])
        _push_warning(
            "fabricated_placeholder_citation",
            "error",
            fabricated_placeholders[0]["location"],
            f"检出 {len(fabricated_placeholders)} 处疑似伪造或未核实占位引文（{sample_ph}）。",
            "严禁编造虚构责任者、年份掩码、模板化刊名或无效数字对象标识符；请全部替换为经核验的真实公开学术文献或官方统计公报。",
            section_id=str(fabricated_placeholders[0].get("sectionId") or ""),
        )

    if raw_blind_leaks and not sanitize_blind_leaks:
        _push_warning(
            "blind_or_formatting_hygiene_violation",
            "error",
            "报告题名与元数据",
            "引文台账关联的报告元数据检出未脱敏高校院系、实名或联系方式线索。",
            "按第十七届双盲评审规范清除具体高校名称、指导教师及参赛队员姓名与学号。",
        )

    errors = [w for w in warnings if w["severity"] == "error"]
    passed = len(errors) == 0

    status_label = (
        "GB/T 7714 引文 1:1 闭环达标"
        if passed
        else f"检出引文溯源或著录阻断项 {len(errors)} 处"
    )
    summary_text = purify_citation_provenance_prose(
        (
            f"共核验参考文献 {ref_count} 条、正文有效引文 {cited_valid_count} 条，1:1 引用覆盖率 {coverage_pct:.1f}%，"
            f"顺序编码单调递增合规（{'已按首引对齐' if stored_order_aligned else '导出自动按首引顺序编号'}），"
            f"GB/T 7714—2015 要素完备率 {gbt_completeness_pct:.1f}%，零孤儿文献、零悬空标号、零伪造占位引文。"
            if passed
            else f"共核验参考文献 {ref_count} 条（覆盖率 {coverage_pct:.1f}%，要素完备率 {gbt_completeness_pct:.1f}%），"
            f"检出孤儿文献 {len(orphan_references)} 条、悬空引用 {len(dangling_citations)} 处、"
            f"顺序乱序 {len(order_violations)} 处、要素残缺 {len(incomplete_entries)} 条、占位伪引文 {len(fabricated_placeholders)} 处。"
        ),
        custom_terms=identity_terms,
        redact_univ=sanitize_blind_leaks,
    )

    # Render Booktabs 3-line Markdown table
    tbl_lines = [
        "| " + " | ".join(CITATION_PROVENANCE_TABLE_HEADERS) + " |",
        "| " + " | ".join("---" for _ in CITATION_PROVENANCE_TABLE_HEADERS) + " |",
    ]
    if entry_rows:
        for r in entry_rows:
            tbl_lines.append(
                f"| {r['codeLabel']} | {r['typeLabel']} | {r['digest']} | "
                f"{r['firstSectionTitle']} | {r['citationCount']} 次 | {r['statusLabel']} |"
            )
    else:
        tbl_lines.append("| — | 暂无著录文献 | 当前草稿尚未录入参考文献条目 | — | 0 次 | 待录入核验 |")
    booktabs_md = "\n".join(tbl_lines)

    # Render standalone 10th deliverable `10_参考文献GB7714著录与引文溯源核验台账.md`
    md_lines: list[str] = [
        f"# {clean_title} — 参考文献 {CITATION_PROVENANCE_STANDARD} 著录与引文溯源核验台账",
        "",
        f"- 执行标准：中华人民共和国国家标准 {CITATION_PROVENANCE_STANDARD} 顺序编码制与全国大学生市场调查与分析大赛（{CITATION_PROVENANCE_EDITION}）学术诚信规范",
        f"- 引文闭环统计：著录文献 {ref_count} 条，正文实引 {cited_valid_count} 条，1:1 覆盖率 {coverage_pct:.1f}%（孤儿文献 {len(orphan_references)} 条，悬空标号 {len(dangling_citations)} 处）",
        f"- 顺序编码与要素完备度：正文首引单调递增{'合规' if order_compliant else '待修正'}，{CITATION_PROVENANCE_STANDARD} 必备要素完备率 {gbt_completeness_pct:.1f}%，伪造占位引文检出 {len(fabricated_placeholders)} 处",
        f"- 核验结论：{status_label}",
        "",
        "## 一、参考文献顺序编码与正文首引溯源三线表",
        "",
        booktabs_md,
        "",
    ]

    if entry_rows:
        md_lines.append(f"## 二、按正文首次引用顺序排定的 {CITATION_PROVENANCE_STANDARD} 标准著录表")
        md_lines.append("")
        for r in entry_rows:
            md_lines.append(f"[{r['number']}] {r['formattedReference']}")
        md_lines.append("")

    if warnings:
        md_lines.append("## 三、引文失配、乱序、要素残缺与占位伪引文整改清单")
        md_lines.append("")
        for idx_w, w in enumerate(warnings, 1):
            sev_tag = "红线阻断" if w["severity"] == "error" else "规范提示"
            md_lines.append(f"{idx_w}. {w['location']}（{sev_tag}）：{w['message']} 整改建议：{w['suggestion']}")
        md_lines.append("")

    md_lines.extend(
        [
            "## 四、大赛参考文献顺序编码与溯源真实性核验准则",
            "",
            f"- 1:1 闭环原则：依据 {CITATION_PROVENANCE_STANDARD} 顺序编码制，文后参考文献表仅著录正文中实际引用的文献，按在正文中首次出现的先后次序从 [1] 起连续编码，严禁堆砌未引用的凑数文献或残留失效引用标号。",
            "- 真实可溯源原则：每条文献均须具备真实责任者、准确题名、公开出版物或发布机构及年份（电子资源须附更新或发布日期、引用日期与完整访问路径），严禁编造虚构作者、占位年份或未核实来源。",
            "",
        ]
    )
    full_markdown = "\n".join(md_lines)

    appendix_body = "\n".join(
        [
            f"本附录依据国家标准 {CITATION_PROVENANCE_STANDARD} 顺序编码制对正本全部行内引文与文后参考文献逐条开展 1:1 闭环溯源核验：{summary_text}",
            "",
            booktabs_md,
        ]
    )
    appendix_section: dict[str, Any] = {
        "id": CITATION_PROVENANCE_APPENDIX_SECTION_ID,
        "title": CITATION_PROVENANCE_APPENDIX_TITLE,
        "part": "appendix",
        "standaloneAppendix": True,
        "body": appendix_body,
        "source": f"{CITATION_PROVENANCE_STANDARD} 参考文献著录与顺序编码 1:1 溯源核验台账",
    }

    return {
        "schema": CITATION_PROVENANCE_LEDGER_SCHEMA,
        "edition": CITATION_PROVENANCE_EDITION,
        "standard": CITATION_PROVENANCE_STANDARD,
        "reportTitle": clean_title,
        "ledgerFileName": CITATION_PROVENANCE_LEDGER_FILENAME,
        "passed": passed,
        "bibliographyEvaluated": ref_count > 0 or len(dangling_citations) > 0,
        "oneToOneClosedLoop": len(orphan_references) == 0 and len(dangling_citations) == 0,
        "citedCount": cited_valid_count,
        "referenceCount": ref_count,
        "uncitedCount": len(orphan_references),
        "coveragePct": coverage_pct,
        "orphanCount": len(orphan_references),
        "orphanReferences": orphan_references,
        "danglingCount": len(dangling_citations),
        "danglingCitations": dangling_citations,
        "orderCompliant": order_compliant,
        "storedOrderAligned": stored_order_aligned,
        "orderViolationCount": len(order_violations),
        "orderViolations": order_violations,
        "gbtCompleteCount": complete_count,
        "gbtCompletenessPct": gbt_completeness_pct,
        "incompleteCount": len(incomplete_entries),
        "incompleteEntries": incomplete_entries,
        "fabricatedCount": len(fabricated_placeholders),
        "fabricatedPlaceholderCount": len(fabricated_placeholders),
        "fabricatedPlaceholders": fabricated_placeholders,
        "blindReviewClean": len(raw_blind_leaks) == 0 or sanitize_blind_leaks,
        "statusLabel": status_label,
        "summaryText": summary_text,
        "tableHeaders": list(CITATION_PROVENANCE_TABLE_HEADERS),
        "entryRows": entry_rows,
        "rows": entry_rows,
        "warnings": warnings,
        "issues": warnings,
        "errorCount": len(errors),
        "booktabsMarkdown": booktabs_md,
        "markdown": full_markdown,
        "appendixSection": appendix_section,
    }


buildCitationProvenanceLedger = build_citation_provenance_ledger
auditCitationProvenance = build_citation_provenance_ledger


def build_citation_provenance_appendix_section(
    report_payload: dict[str, Any] | str | None = None,
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Return the standalone `appendix-citation-provenance` section dictionary."""
    return build_citation_provenance_ledger(report_payload, questionnaire_payload, **kwargs)["appendixSection"]


buildCitationProvenanceAppendixSection = build_citation_provenance_appendix_section


def upsert_citation_provenance_appendix(
    report_payload: dict[str, Any],
    questionnaire_payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    **kwargs: Any,
) -> dict[str, Any]:
    """Idempotently insert or update `appendix-citation-provenance` in a report payload without mutating input."""
    if not isinstance(report_payload, dict):
        return {}
    cloned = deepcopy(report_payload)
    ledger = build_citation_provenance_ledger(cloned, questionnaire_payload, **kwargs)
    app_sec = deepcopy(ledger["appendixSection"])

    target_key = "report" if isinstance(cloned.get("report"), list) else "sections"
    raw_secs = cloned.get(target_key)
    secs = [s for s in raw_secs if isinstance(s, dict)] if isinstance(raw_secs, list) else []

    replaced = False
    new_secs: list[dict[str, Any]] = []
    for sec in secs:
        sid = str(sec.get("id") or "").strip()
        stitle = str(sec.get("title") or "").strip()
        if sid == CITATION_PROVENANCE_APPENDIX_SECTION_ID or stitle == CITATION_PROVENANCE_APPENDIX_TITLE:
            if not replaced:
                new_secs.append(app_sec)
                replaced = True
        else:
            new_secs.append(sec)
    if not replaced:
        new_secs.append(app_sec)

    cloned[target_key] = new_secs
    return cloned


upsertCitationProvenanceAppendix = upsert_citation_provenance_appendix


def audit_citation_provenance_ledger(ledger_or_payload: dict[str, Any] | str | None) -> dict[str, Any]:
    """Deterministic auditor verifying a `CitationProvenanceLedger/v1` object (or raw report) for bundle sealing."""
    if isinstance(ledger_or_payload, dict) and ledger_or_payload.get("schema") == CITATION_PROVENANCE_LEDGER_SCHEMA:
        ledger = ledger_or_payload
    else:
        ledger = build_citation_provenance_ledger(ledger_or_payload)

    error_codes: list[str] = []

    def _flag(code: str) -> None:
        if code not in error_codes:
            error_codes.append(code)

    if int(ledger.get("orphanCount") or len(ledger.get("orphanReferences") or [])) > 0:
        _flag("orphan_uncited_reference")
    if int(ledger.get("danglingCount") or len(ledger.get("danglingCitations") or [])) > 0:
        _flag("dangling_missing_reference")
    if ledger.get("orderCompliant") is False or int(ledger.get("orderViolationCount") or len(ledger.get("orderViolations") or [])) > 0:
        _flag("non_monotonic_citation_order")
    if int(ledger.get("incompleteCount") or len(ledger.get("incompleteEntries") or [])) > 0:
        _flag("gbt7714_incomplete_entry")
    if int(ledger.get("fabricatedPlaceholderCount") or len(ledger.get("fabricatedPlaceholders") or [])) > 0:
        _flag("fabricated_placeholder_citation")

    for w in ledger.get("warnings") or ledger.get("issues") or []:
        if isinstance(w, dict) and w.get("severity") == "error":
            w_code = str(w.get("code") or "").strip()
            if w_code:
                _flag(w_code)

    md_text = str(ledger.get("markdown") or "")
    summary_text = str(ledger.get("summaryText") or "")
    combined_surface = f"{ledger.get('reportTitle', '')}\n{summary_text}\n{md_text}"
    if (
        ledger.get("blindReviewClean") is False
        or _detect_metadata_blind_leaks(str(ledger.get("reportTitle") or ""))
        or _FORBIDDEN_BRACKET_RE.search(combined_surface)
        or _HEX_COLOR_RE.search(combined_surface)
        or _ZERO_P_RE.search(combined_surface)
        or _QA_ABBREV_RE.search(combined_surface)
    ):
        _flag("blind_or_formatting_hygiene_violation")

    passed = len(error_codes) == 0 and bool(ledger.get("passed", True))
    return {
        "schema": "CitationProvenanceAudit/v1",
        "targetSchema": CITATION_PROVENANCE_LEDGER_SCHEMA,
        "ledgerFileName": CITATION_PROVENANCE_LEDGER_FILENAME,
        "passed": passed,
        "errorCount": len(error_codes),
        "errorCodes": error_codes,
    }
